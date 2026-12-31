/**
 * @file scripts/qa/newsletter-live-audit.mts
 * @description Live Supabase production audit & optional News-First v11.5 regeneration script.
 *
 * Usage:
 *   npm run qa:newsletter:live-audit                         # Audit current verified ensembles in live DB
 *   npx tsx --env-file=.env.local scripts/qa/newsletter-live-audit.mts --regenerate
 *   npx tsx --env-file=.env.local scripts/qa/newsletter-live-audit.mts --regenerate --regions=gbd,cbd,songpa,bundang --cadences=daily,weekly
 *
 * Safety: NEVER enables outbound sending (Rule 92). Only upserts `newsletter_master_ensembles`.
 * Always calls `process.exit(...)` so keep-alive sockets never hang PowerShell.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  AI_ABSTRACT_HEADLINE_ENDING_RE,
  BOILERPLATE_CAN_REFLECT_ANYWHERE_RE,
  INLINE_MEDIA_OR_REPORTED_PASSIVE_RE,
  SELF_NEGATING_DISCLAIMER_RE,
  SUB_EOK_FORBIDDEN_RE,
  UNCOMMA_4DIGIT_MONEY_RE,
  V10_ROBOTIC_BOILERPLATE_RE,
} from "../../src/domain/editorial/cre-editorial-lexicon-ssot";
import { evaluateEditorialCraftHardBlocks } from "../../src/domain/editorial/editorial-craft-gate";
import { PUBLISHED_COPY_OFF_TOPIC_LEAK_RE } from "../../src/domain/editorial/cre-news-relevance-ssot";
import { resolveCanonicalPublisherDisplay } from "../../src/domain/magazine/news-channels";
import {
  prepareSharedV12CycleContext,
  runV11LiveEditionGeneration,
  type SharedV12CycleContext,
} from "../../src/domain/magazine/v11/v11-live-batch";
import {
  resolvePeriodKeyForCadence,
  type V10EnsembleCadence,
  type V10EnsembleRegionKey,
} from "../../src/domain/magazine/v10-ensemble-types";
import { collectOnbidCreAuctionEvents } from "../../src/domain/external/onbid-collector";
import { collectOpenDartCreEvents } from "../../src/domain/external/opendart-cre-collector";
import { collectBuildingPermitCreEvents } from "../../src/domain/external/permit-collector";
import { collectSeoulUrbanPlanEvents } from "../../src/domain/external/seoul-urban-plan-collector";
import { persistPrimaryEventsToExternalNews } from "../../src/domain/external/primary-events-persister";
import { recordCollectorHealth } from "../../src/domain/external/cadence-rollup";
import { crawlCreNews } from "../../src/domain/external/market-crawlers";

const ALL_REGIONS: readonly V10EnsembleRegionKey[] = [
  "gbd",
  "seongsu",
  "cbd",
  "ybd",
  "mapo",
  "songpa",
  "bundang",
  "seoul_all",
] as const;

const SUB_EOK_RE = SUB_EOK_FORBIDDEN_RE;
const UNCOMMA_MONEY_RE = UNCOMMA_4DIGIT_MONEY_RE;
const V10_BOILERPLATE_RE = V10_ROBOTIC_BOILERPLATE_RE;
const AI_ABSTRACT_HEADLINE_RE = AI_ABSTRACT_HEADLINE_ENDING_RE;
const INLINE_MEDIA_OR_PASSIVE_RE = INLINE_MEDIA_OR_REPORTED_PASSIVE_RE;
const OFF_TOPIC_LEAK_RE = new RegExp(
  `(?:${PUBLISHED_COPY_OFF_TOPIC_LEAK_RE.source}|${SELF_NEGATING_DISCLAIMER_RE.source}|${BOILERPLATE_CAN_REFLECT_ANYWHERE_RE.source})`,
  "u",
);

function parseArg(name: string): string | null {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : null;
}

function isMonotonousZoneA(text: string): boolean {
  const sentences = text
    .split(/(?<=\.)\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8);
  return sentences.length >= 3 && sentences.every((s) => /였습니다\.$/.test(s));
}

interface LiveEnsembleAuditRow {
  cadence: string;
  period_key: string;
  region_key: string;
  audience_role: string;
  headline: string;
  briefing_bullets: string[];
  grounding_context?: string | null;
  unit_issues_snapshot: Array<{
    title?: string;
    url?: string;
    source?: string;
    eventClusterId?: string;
    channel?: string;
    brief?: string;
    sources?: string[];
    v115?: {
      headlineChunks?: string[];
      kpiItems?: Array<{ text?: string }>;
      zoneABody?: string;
      zoneBPoint?: string;
      sources?: Array<{ url?: string; publisher?: string }>;
    };
  }>;
  verified_at?: string;
}

function evaluateAuditRowIssues(r: LiveEnsembleAuditRow): {
  rowIssues: string[];
  newsCards: number;
  anchorCards: number;
  cards: LiveEnsembleAuditRow["unit_issues_snapshot"];
} {
  const cards = Array.isArray(r.unit_issues_snapshot) ? r.unit_issues_snapshot : [];
  const anchorCards = cards.filter((c) =>
    /^ev-(?:tx-|anchor-|story-)/.test(String(c.eventClusterId ?? "")),
  ).length;
  const newsCards = cards.length - anchorCards;
  // R6 §0-1: 비기사 원장·산식 행(ev-tx-*, ev-anchor-*, story_atom_tx_core)의 스토리 카드 승격 0건 강제
  const minNews = 1;
  const rowIssues: string[] = [];

  if (anchorCards > 0) {
    rowIssues.push(`NON_STORY_LEDGER_CARD(${anchorCards})`);
  }
  if (newsCards < minNews) {
    rowIssues.push(`LOW_NEWS_RATIO(${newsCards}/${cards.length}, min=${minNews})`);
  }
  if (AI_ABSTRACT_HEADLINE_RE.test(String(r.headline ?? "").trim())) {
    rowIssues.push(`AI_ABSTRACT_COVER_HEADLINE(${r.headline})`);
  }

  const textBlob = JSON.stringify({
    headline: r.headline,
    briefing: r.briefing_bullets,
    cards: cards.map((c) => ({
      title: c.title,
      brief: c.brief,
      kpi: c.v115?.kpiItems,
      zoneA: c.v115?.zoneABody,
      zoneB: c.v115?.zoneBPoint,
    })),
  });
  if (SUB_EOK_RE.test(textBlob)) rowIssues.push(`SUB_EOK_TOKEN(${textBlob.match(SUB_EOK_RE)?.[0]})`);
  if (UNCOMMA_MONEY_RE.test(textBlob)) rowIssues.push(`UNCOMMA_MONEY(${textBlob.match(UNCOMMA_MONEY_RE)?.[0]})`);
  if (V10_BOILERPLATE_RE.test(textBlob)) rowIssues.push("V10_BOILERPLATE");
  if (OFF_TOPIC_LEAK_RE.test(textBlob)) rowIssues.push(`OFF_TOPIC_OR_DISCLAIMER(${textBlob.match(OFF_TOPIC_LEAK_RE)?.[0]})`);

  for (const [idx, c] of cards.entries()) {
    if (!c.v115) {
      rowIssues.push(`MISSING_V115(c${idx + 1})`);
      continue;
    }
    const cardTitle = String(c.title ?? "").trim();
    if (AI_ABSTRACT_HEADLINE_RE.test(cardTitle)) {
      rowIssues.push(`AI_ABSTRACT_CARD_HEADLINE(c${idx + 1}:${cardTitle})`);
    }
    const zA = String(c.v115.zoneABody ?? "");
    const zB = String(c.v115.zoneBPoint ?? "");
    const kpis = Array.isArray(c.v115.kpiItems) ? c.v115.kpiItems : [];
    // R6 Silence-Over-Apology: 값 있는 KPI만 1~3개 허용('미기재'로 2개 억지 채움 금지), 2문장 완결 zoneA(>= 65자) 허용
    if (kpis.length < 1) rowIssues.push(`LOW_KPI(c${idx + 1}:${kpis.length})`);
    if (zA.length < 65) rowIssues.push(`SHORT_ZONE_A(c${idx + 1}:${zA.length})`);
    if (zB.length < 28) rowIssues.push(`SHORT_ZONE_B(c${idx + 1}:${zB.length})`);
    if (INLINE_MEDIA_OR_PASSIVE_RE.test(zA)) {
      rowIssues.push(`INLINE_MEDIA_OR_PASSIVE(c${idx + 1}:${zA.match(INLINE_MEDIA_OR_PASSIVE_RE)?.[0]})`);
    }
    if (isMonotonousZoneA(zA)) rowIssues.push(`MONOTONOUS_ZONE_A(c${idx + 1})`);
  }

  const craftRes = evaluateEditorialCraftHardBlocks({
    kind: "newsletter",
    regionKey: r.region_key,
    hasHomeRegionCandidate: false,
    coverTitle: String(r.headline ?? ""),
    coverLead: "",
    briefing: Array.isArray(r.briefing_bullets) ? r.briefing_bullets : [],
    cards: cards.map((c, idx) => ({
      id: `c${idx + 1}`,
      headline: String(c.title ?? ""),
      headlineChunks: c.v115?.headlineChunks,
      kpiItems: (c.v115?.kpiItems ?? []).map((k) => String(k.text ?? "")),
      zoneA: String(c.v115?.zoneABody ?? ""),
      zoneB: String(c.v115?.zoneBPoint ?? ""),
    })),
  });
  for (const defect of craftRes.defects) {
    rowIssues.push(`${defect.code}(${defect.slot})`);
  }

  // G05: Verify URL-authoritative publisher matches stored label across outlinkHeadlines & cards
  if (typeof r.grounding_context === "string" && r.grounding_context.trim().startsWith("{")) {
    try {
      const g = JSON.parse(r.grounding_context) as {
        outlinkHeadlines?: Array<{ url?: string; publisher?: string }>;
      };
      for (const item of Array.isArray(g.outlinkHeadlines) ? g.outlinkHeadlines : []) {
        const expected = resolveCanonicalPublisherDisplay("", String(item?.url ?? ""));
        const actual = String(item?.publisher ?? "").trim();
        if (expected && actual && actual !== expected) {
          rowIssues.push(`PUBLISHER_URL_MISMATCH(outlink:${actual}!=${expected})`);
        }
      }
    } catch {
      // ignore non-JSON grounding
    }
  }
  for (const [idx, c] of cards.entries()) {
    const cExpected = resolveCanonicalPublisherDisplay("", String(c.url ?? ""));
    const cActual = String(c.source ?? "").trim();
    if (cExpected && cActual && cActual !== cExpected) {
      rowIssues.push(`PUBLISHER_URL_MISMATCH(c${idx + 1}:${cActual}!=${cExpected})`);
    }
    for (const s of Array.isArray(c.v115?.sources) ? c.v115!.sources! : []) {
      const sExpected = resolveCanonicalPublisherDisplay("", String(s?.url ?? ""));
      const sActual = String(s?.publisher ?? "").trim();
      if (sExpected && sActual && sActual !== sExpected) {
        rowIssues.push(`PUBLISHER_URL_MISMATCH(c${idx + 1}.src:${sActual}!=${sExpected})`);
      }
    }
  }

  return { rowIssues, newsCards, anchorCards, cards };
}

async function main(): Promise<void> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    console.error("MISSING_ENV: NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const shouldRegen = process.argv.includes("--regenerate");
  const regionsArg = parseArg("regions");
  const cadencesArg = parseArg("cadences");
  const audiencesArg = parseArg("audiences");

  const targetRegions = (
    regionsArg ? regionsArg.split(",").map((s) => s.trim()).filter(Boolean) : [...ALL_REGIONS]
  ) as V10EnsembleRegionKey[];
  const targetCadences = (
    cadencesArg ? cadencesArg.split(",").map((s) => s.trim()).filter(Boolean) : ["daily", "weekly", "monthly"]
  ) as Array<"daily" | "weekly" | "monthly">;
  const targetAudiences = (
    audiencesArg ? audiencesArg.split(",").map((s) => s.trim()).filter(Boolean) : ["buyer", "owner"]
  ) as Array<"buyer" | "owner">;

  const regenSummary: Array<{
    cadence: string;
    regionKey: string;
    audience: string;
    status: string;
    newsCards: number;
    anchorCards: number;
    headline: string;
    g11Blocks: string[];
    g16Blocks: string[];
    tokens: number;
    durationMs: number;
    error?: string;
  }> = [];

  if (shouldRegen) {
    if (process.argv.includes("--crawl-news")) {
      console.log("=== Step 0: R6 90-Query 2-Word Naver + Direct RSS Full-Body Crawl (500~2,400 chars) ===");
      const crawled = await crawlCreNews(supabase);
      const bodyLens = crawled.map((r: { content?: string; summary?: string }) =>
        String(r.content || r.summary || "").length,
      );
      const avgBodyLen =
        bodyLens.length > 0
          ? Math.round(bodyLens.reduce((a: number, b: number) => a + b, 0) / bodyLens.length)
          : 0;
      console.log(`[CRAWL_NEWS] upserted=${crawled.length} avgContentChars=${avgBodyLen}`);
    }
    console.log("=== Step 1: Primary Collectors (OpenDART B+I/RSS / Seoul Plan+Gosi / Seumteo Permits / Onbid) ===");
    const now = new Date();
    const endDe = now.toISOString().slice(0, 10).replace(/-/g, "");
    const bgnDe = new Date(now.getTime() - 5 * 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");
    const [dartRes, seoulRes, permitRes, onbidRes] = await Promise.all([
      collectOpenDartCreEvents({ bgnDe, endDe }).catch((e) => ({ status: "error" as const, events: [], diagnostics: [String(e)] })),
      collectSeoulUrbanPlanEvents({ maxRows: 20 }).catch((e) => ({ status: "error" as const, events: [], diagnostics: [String(e)] })),
      collectBuildingPermitCreEvents({ lookbackDays: 14 }).catch((e) => ({ status: "error" as const, events: [], diagnostics: [String(e)] })),
      collectOnbidCreAuctionEvents({ numOfRows: 30 }).catch((e) => ({ status: "error" as const, events: [], diagnostics: [String(e)] })),
    ]);
    const persistRes = await persistPrimaryEventsToExternalNews(supabase, {
      openDartEvents: dartRes.events,
      seoulPlanEvents: seoulRes.events,
      permitEvents: permitRes.events,
      onbidEvents: onbidRes.events,
    });
    console.log(
      `[PRIMARY] dart=${dartRes.status}(${dartRes.events.length}) seoulPlan=${seoulRes.status}(${seoulRes.events.length}) permit=${permitRes.status}(${permitRes.events.length}) onbid=${onbidRes.status}(${onbidRes.events.length}) persisted=${persistRes.inserted}`,
    );

    const onlyFailing = process.argv.includes("--only-failing");
    const staleBeforeArg = parseArg("stale-before");
    const staleBeforeMs = staleBeforeArg ? Date.parse(staleBeforeArg) : NaN;
    const passingKeys = new Set<string>();
    if (onlyFailing || Number.isFinite(staleBeforeMs)) {
      for (const cadence of targetCadences) {
        const periodKey = resolvePeriodKeyForCadence(cadence as V10EnsembleCadence);
        const { data } = await supabase
          .from("newsletter_master_ensembles")
          .select("cadence, period_key, region_key, audience_role, headline, briefing_bullets, unit_issues_snapshot, verified_at")
          .eq("cadence", cadence)
          .eq("period_key", periodKey)
          .in("region_key", targetRegions)
          .in("audience_role", targetAudiences)
          .eq("tone_stance", "neutral")
          .eq("quality_status", "verified");
        for (const row of data ?? []) {
          const r = row as LiveEnsembleAuditRow;
          const isClean = evaluateAuditRowIssues(r).rowIssues.length === 0;
          const verifiedMs = r.verified_at ? Date.parse(r.verified_at) : 0;
          if (Number.isFinite(staleBeforeMs)) {
            if (isClean && verifiedMs >= staleBeforeMs) {
              passingKeys.add(`${r.cadence}/${r.region_key}/${r.audience_role}`);
            }
          } else if (onlyFailing && isClean) {
            passingKeys.add(`${r.cadence}/${r.region_key}/${r.audience_role}`);
          }
        }
      }
    }

    console.log(`=== Step 2: Regenerate News-First v12 Ensembles with 8-Region Joint Planner (cadences=${targetCadences.join(",")} regions=${targetRegions.join(",")} audiences=${targetAudiences.join(",")} skipClean=${passingKeys.size}) ===`);
    const sharedContextByCadence = new Map<string, SharedV12CycleContext>();
    for (const cadence of targetCadences) {
      const periodKey = resolvePeriodKeyForCadence(cadence as V10EnsembleCadence);
      const ctx = await prepareSharedV12CycleContext({
        supabase,
        cadence,
        periodKey,
        regionKeys: [...ALL_REGIONS],
        ignoreCurrentPeriodHistory: true,
      });
      sharedContextByCadence.set(cadence, ctx);
    }

    const tasks: Array<{ cadence: "daily" | "weekly" | "monthly"; regionKey: V10EnsembleRegionKey; audience: "buyer" | "owner" }> = [];
    for (const cadence of targetCadences) {
      for (const regionKey of targetRegions) {
        for (const audience of targetAudiences) {
          if ((onlyFailing || Number.isFinite(staleBeforeMs)) && passingKeys.has(`${cadence}/${regionKey}/${audience}`)) continue;
          tasks.push({ cadence, regionKey, audience });
        }
      }
    }

    const CONCURRENCY = 8;
    for (let i = 0; i < tasks.length; i += CONCURRENCY) {
      const chunk = tasks.slice(i, i + CONCURRENCY);
      await Promise.all(
        chunk.map(async ({ cadence, regionKey, audience }) => {
          const periodKey = resolvePeriodKeyForCadence(cadence as V10EnsembleCadence);
          const sharedCycleContext = sharedContextByCadence.get(cadence);
          try {
            let res = await runV11LiveEditionGeneration({
              supabase,
              cadence,
              regionKey,
              audience,
              periodKey,
              sharedCycleContext,
            });
            if (res.status !== "verified") {
              res = await runV11LiveEditionGeneration({
                supabase,
                cadence,
                regionKey,
                audience,
                periodKey,
                sharedCycleContext,
              });
            }
            const unitIssuesSnapshot = Array.isArray(res.editionContentPatch.unitIssues)
              ? (res.editionContentPatch.unitIssues as Array<{ eventClusterId?: string }>)
              : [];
            const anchorCards = unitIssuesSnapshot.filter((u) =>
              /^ev-(?:tx-|anchor-|story-)/.test(String(u.eventClusterId ?? "")),
            ).length;
            const newsCards = unitIssuesSnapshot.length - anchorCards;
            const g11BlockCodes = res.g11.findings.filter((f) => f.severity === "BLOCK").map((f) => f.code);
            const g16BlockCodes = res.g01To06.findings.filter((f) => f.severity === "BLOCK").map((f) => f.code);
            const briefingLines = res.artifact.draft.briefing.map((b) => b.text);
            const monthlyCharts =
              cadence === "monthly" && Array.isArray(res.editionContentPatch.monthlyCharts)
                ? res.editionContentPatch.monthlyCharts
                : null;
            const qualityStatus = res.status === "verified" ? "verified" : "rejected";

            if (qualityStatus === "verified") {
              await supabase.from("newsletter_master_ensembles").upsert(
                {
                  cadence,
                  period_key: periodKey,
                  region_key: regionKey,
                  audience_role: audience,
                  tone_stance: "neutral",
                  headline: res.artifact.draft.cover.title.text,
                  alternative_headlines: [],
                  briefing_bullets: briefingLines,
                  default_atom_ids: [],
                  unit_issues_snapshot: unitIssuesSnapshot,
                  monthly_charts: monthlyCharts,
                  grounding_context: JSON.stringify({
                    ...(res.editionContentPatch.v11ArtifactMeta && typeof res.editionContentPatch.v11ArtifactMeta === "object"
                      ? (res.editionContentPatch.v11ArtifactMeta as Record<string, unknown>)
                      : {}),
                    engine: "v12-3way-consensus",
                    g11BlockCodes,
                    g16BlockCodes,
                    marketDataStrip: res.artifact.draft.marketDataStrip ?? null,
                  }),
                  quality_status: "verified",
                  s0_violations: res.g01To06.blockCount + res.g07To10.blockCount + res.g11.blockCount,
                  s1_violations: res.g01To06.reviewCount + res.g07To10.reviewCount + res.g11.reviewCount,
                  verified_at: new Date().toISOString(),
                },
                { onConflict: "cadence,period_key,region_key,audience_role,tone_stance" },
              );
            }

            regenSummary.push({
              cadence,
              regionKey,
              audience,
              status: qualityStatus,
              newsCards,
              anchorCards,
              headline: res.artifact.draft.cover.title.text,
              g11Blocks: g11BlockCodes,
              g16Blocks: g16BlockCodes,
              tokens: res.totalTokens,
              durationMs: res.durationMs,
            });
            console.log(
              `[${qualityStatus.toUpperCase()}] ${cadence}/${regionKey}/${audience} news=${newsCards}/${unitIssuesSnapshot.length} tok=${res.totalTokens} ${Math.round(res.durationMs / 1000)}s | ${res.artifact.draft.cover.title.text}${g11BlockCodes.length ? ` | G11=${g11BlockCodes.join(",")}` : ""}${g16BlockCodes.length ? ` | G16=${g16BlockCodes.join(",")}` : ""}`,
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            regenSummary.push({
              cadence,
              regionKey,
              audience,
              status: "error",
              newsCards: 0,
              anchorCards: 0,
              headline: "",
              g11Blocks: [],
              g16Blocks: [],
              tokens: 0,
              durationMs: 0,
              error: msg,
            });
            console.error(`[ERROR] ${cadence}/${regionKey}/${audience}: ${msg}`);
          }
        }),
      );
    }
  }

  console.log("=== Step 3: Audit Live Verified Ensembles in Supabase ===");
  const auditFailures: string[] = [];
  const auditRows: Array<Record<string, unknown>> = [];
  const singleCardRows: string[] = [];
  const singleBulletRows: string[] = [];

  for (const cadence of targetCadences) {
    let periodKey = resolvePeriodKeyForCadence(cadence as V10EnsembleCadence);
    const queryEnsembles = async (pk: string) =>
      supabase
        .from("newsletter_master_ensembles")
        .select("cadence, period_key, region_key, audience_role, tone_stance, headline, briefing_bullets, unit_issues_snapshot, grounding_context, verified_at")
        .eq("cadence", cadence)
        .eq("period_key", pk)
        .in("region_key", targetRegions)
        .in("audience_role", targetAudiences)
        .eq("tone_stance", "neutral")
        .eq("quality_status", "verified")
        .order("region_key", { ascending: true });

    let { data, error } = await queryEnsembles(periodKey);

    // 일간 크론(22:00 UTC = 07:00~07:35 KST) 및 주간 크론(일 22:30 UTC = 월 07:30~07:55 KST)
    // 예정 실행 시각 이전(00:00~07:59 KST)에는 직전 예정 회차(어제/전주) 전량(16/16)을 엄격 감사한다.
    if (!error && (data ?? []).length === 0 && !shouldRegen) {
      const kstNow = new Date(Date.now() + 9 * 3_600_000);
      const kstHour = kstNow.getUTCHours();
      const kstDow = kstNow.getUTCDay(); // 0=Sun, 1=Mon
      if (cadence === "daily" && kstHour < 8) {
        const prevPeriodKey = resolvePeriodKeyForCadence("daily", new Date(Date.now() - 24 * 3_600_000));
        console.log(
          `[INFO] Pre-cron KST window (${String(kstHour).padStart(2, "0")}:xx KST < 08:00 KST daily batch): auditing latest scheduled cycle daily/${prevPeriodKey}`,
        );
        periodKey = prevPeriodKey;
        ({ data, error } = await queryEnsembles(periodKey));
      } else if (cadence === "weekly" && kstDow === 1 && kstHour < 8) {
        const prevPeriodKey = resolvePeriodKeyForCadence("weekly", new Date(Date.now() - 7 * 24 * 3_600_000));
        console.log(
          `[INFO] Pre-cron KST window (Mon ${String(kstHour).padStart(2, "0")}:xx KST < 08:00 KST weekly batch): auditing latest scheduled cycle weekly/${prevPeriodKey}`,
        );
        periodKey = prevPeriodKey;
        ({ data, error } = await queryEnsembles(periodKey));
      }
    }

    if (error) {
      auditFailures.push(`DB query error (${cadence}/${periodKey}): ${error.message}`);
      continue;
    }

    // 발행본이 없는 주기를 "통과"로 넘기지 않는다(2026-12-25 일간 크론 전량 실패를 감사가 놓친 사례).
    const expectedRows = targetRegions.length * targetAudiences.length;
    const foundRows = (data ?? []).length;
    if (foundRows === 0) {
      auditFailures.push(`${cadence}/${periodKey}: 검증된 발행본 0건 (기대 ${expectedRows}건) — 생성 크론 실패 여부 확인 필요`);
    } else if (foundRows < expectedRows) {
      const have = new Set((data ?? []).map((r: { region_key: string; audience_role: string }) => `${r.region_key}/${r.audience_role}`));
      const missing = targetRegions.flatMap((rg) => targetAudiences.map((a) => `${rg}/${a}`)).filter((k) => !have.has(k));
      auditFailures.push(`${cadence}/${periodKey}: 검증된 발행본 ${foundRows}/${expectedRows}건 — 누락 ${missing.join(", ")}`);
    }

    for (const row of data ?? []) {
      const r = row as LiveEnsembleAuditRow;
      const label = `${r.cadence}/${r.period_key}/${r.region_key}/${r.audience_role}`;
      const { rowIssues, newsCards, anchorCards, cards } = evaluateAuditRowIssues(r);

      if (rowIssues.length > 0) {
        auditFailures.push(`${label}: ${rowIssues.join(", ")}`);
      }
      const validBullets = (Array.isArray(r.briefing_bullets) ? r.briefing_bullets : []).filter(
        (b) => String(b ?? "").trim().length >= 2,
      );
      if (cards.length < 2) singleCardRows.push(label);
      if (validBullets.length < 2) singleBulletRows.push(label);
      auditRows.push({
        label,
        verifiedAt: r.verified_at,
        headline: r.headline,
        newsCards,
        anchorCards,
        totalCards: cards.length,
        bulletCount: validBullets.length,
        briefing: r.briefing_bullets,
        cards: cards.map((c) => ({
          ch: c.channel,
          ev: c.eventClusterId,
          title: c.title,
          src: c.sources,
          kpi: c.v115?.kpiItems?.map((k) => k.text),
          zoneA: c.v115?.zoneABody,
          zoneB: c.v115?.zoneBPoint,
        })),
        issues: rowIssues,
      });
    }
  }

  const reportDir = path.join(process.cwd(), ".data");
  if (!fs.existsSync(reportDir)) fs.mkdirSync(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, "newsletter-v115-live-audit.json");
  const densitySummary = {
    singleCardCount: singleCardRows.length,
    singleCardRows,
    singleBulletCount: singleBulletRows.length,
    singleBulletRows,
  };
  fs.writeFileSync(
    reportPath,
    JSON.stringify({ auditedAt: new Date().toISOString(), regenSummary, densitySummary, auditRows, auditFailures }, null, 2),
    "utf8",
  );

  console.log(`Audited ${auditRows.length} live verified ensembles. Report -> ${reportPath}`);
  if (singleCardRows.length > 0 || singleBulletRows.length > 0) {
    console.warn(
      `DENSITY_WARN: singleCardRows=${singleCardRows.length} [${singleCardRows.join(", ")}] singleBulletRows=${singleBulletRows.length} [${singleBulletRows.join(", ")}]`,
    );
  } else {
    console.log("DENSITY_OK: singleCardRows=0 singleBulletRows=0");
  }
  await new Promise((resolve) => setTimeout(resolve, 350));
  if (auditRows.length === 0) {
    console.error("LIVE_AUDIT_FAIL: 0 verified rows matched");
    process.exit(1);
  }
  if (auditFailures.length > 0) {
    console.error(`LIVE_AUDIT_FAIL: ${auditFailures.length} rows failed:`);
    for (const f of auditFailures) console.error(`  - ${f}`);
    process.exit(1);
  }
  if (shouldRegen) {
    for (const cadence of targetCadences) {
      const periodKey = resolvePeriodKeyForCadence(cadence as V10EnsembleCadence);
      const verifiedForCadence = auditRows.filter((r) =>
        String(r.label ?? "").startsWith(`${cadence}/${periodKey}/`),
      ).length;
      if (verifiedForCadence >= targetRegions.length * targetAudiences.length) {
        await recordCollectorHealth(supabase, {
          collectorName: `v11-ensemble-batch-${cadence}`,
          status: "ok",
          metrics: {
            cadence,
            periodKey,
            verifiedCount: verifiedForCadence,
            rejectedCount: 0,
            source: "newsletter-live-audit",
          },
          warnings: [],
          durationMs: 0,
        });
      }
    }
  }
  console.log(`LIVE_AUDIT_PASS: ${auditRows.length}/${auditRows.length} rows passed all journalism checks`);
  process.exit(0);
}

main().catch((err) => {
  console.error("LIVE_AUDIT_CRASH:", err);
  process.exit(1);
});
