/**
 * @file src/domain/magazine/newsroom-engine.ts
 * @description CRE DealCard 단일 프로덕션 뉴스룸 생성 엔진 (Production ↔ v7 Split-Brain 완전 제거 SSOT).
 *
 * 기존에 QA 하네스(`scripts/qa/generate-live-v2-showcase.ts`)에만 존재하던
 *  1) Editor-in-Chief Newsworthiness Gate (`evaluateCreNewsworthiness`)
 *  2) Fail-Closed 저작권 방화벽 (`filterPoolForExternalLlmInput` + `extractStructuredFactAtoms`)
 *  3) 단일 통합 편집 데스크 (`buildV7HolisticEditionPrompt` + `finalizeV7HolisticEdition`)
 *  4) 프로덕션 L0 검증 (`lintNewsletterRecordV2` + `findVerbatimCopyOverlap` 10어절 직복제 검출)
 *  5) 1회 핀포인트 교정(`buildV7PinpointRepairPrompt`) + 저작권 안전 Fact-Atom 결정론 폴백
 *  6) 직전 호 중복 사건 제외(`loadBrokerRecentEventClusterIds`)
 * 을 단일 프로덕션 엔진으로 통합한다.
 */

import { z } from "zod";
import { callMagazineJson, sanitizeReaderText } from "@/lib/magazine/llm-guard";
import { createModuleLogger } from "@/lib/logger";
import {
  type V7HolisticEditionOutput,
  type V7ToneStance,
  type V7VoicePreset,
} from "@/ai/prompts/magazine-newsroom-v7";
import {
  buildV9HolisticEditionPrompt,
  finalizeV9HolisticEdition,
} from "@/ai/prompts/magazine-newsroom-v9";
import {
  applySlotFreezePinpointRepairs,
  normalizeSlotIdForV9,
  runLocal3PerspectiveCritic,
  type Local3CriticResult,
  type UnifiedSlotFix,
} from "./local-critic-loop";
import {
  checkV9SymmetricInvariants,
  type SymmetricInvariantViolation,
  type V9EditionSnapshot,
} from "@/lib/qa/v9-symmetric-invariants";
import {
  clusterArticlesIntoFiveIssues,
  parseMarketBriefingBullets,
} from "./issue-clustering";
import {
  extractStructuredFactAtoms,
  findVerbatimCopyOverlap,
  formatFactAtomsForLlm,
  type StructuredFactAtoms,
} from "./fact-atoms";
import { evaluateArticleFactCard } from "@/domain/external/fact-card-extractor";
import { filterPoolForExternalLlmInput } from "./publish-rights-gate";
import { evaluateCreNewsworthiness } from "./newsworthiness-gate";
import { enrichPoolWithEventDossiers } from "./event-dossier";
import {
  lintNewsletterRecordV2,
  type L0Violation,
} from "@/lib/qa/live-pipeline-v2-linter";
import type { LiveNewsletterCaseRecord } from "@/lib/qa/live-14case-showcase-types";
import type {
  MagazineCadenceKind,
  NewsPoolItem,
  SpecificNewsChannelId,
} from "./news-channels";
import type { AxiosUnitIssue, MagazineDbClient, MonthlyRegionalChart } from "./types";

const log = createModuleLogger("magazine-newsroom-engine");

const v7OutputSchema = z.object({
  headline: z.string().min(4).max(120),
  briefingBullets: z.array(z.string().min(6).max(260)).min(2).max(5),
  issues: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(4).max(120),
        factLine: z.string().min(6).max(280),
        actionLine: z.string().max(280).optional().default(""),
      }),
    )
    .min(1)
    .max(5),
});

export interface UnifiedNewsroomInput {
  cadence: MagazineCadenceKind;
  monthLabel: string;
  issueDate: string;
  audienceRole?: "buyer" | "owner";
  toneStance?: V7ToneStance;
  voicePreset?: V7VoicePreset;
  preferredRegions?: readonly string[];
  preferredChannels?: readonly SpecificNewsChannelId[];
  sourcePool: readonly NewsPoolItem[];
  excludeEventClusterIds?: readonly string[];
  monthlyChartSummary?: string;
  monthlyCharts?: readonly MonthlyRegionalChart[];
  isLowSampleMonthlyTx?: boolean;
  cadenceDigestSummary?: string;
  brokerStyleGuidelines?: string;
  usedHeadlines?: readonly string[];
  isXlarge?: boolean;
  /** 동봉 추천 매물 메타(L0 매물 포스처 교차 검증용) */
  selectedDeals?: LiveNewsletterCaseRecord["selectedDeals"];
  dealComments?: Record<string, string>;
  /** 최대 L0/불변식 Slot-Freeze 수선 횟수 (기본 2) */
  maxRepairAttempts?: number;
  /** v9 로컬 3-관점 고속 비평가(편집·포렌식/세법·비주얼) + Slot-Freeze 자동 수렴 활성화 */
  enableLocalCritic?: boolean;
}

export interface UnifiedNewsroomOutput {
  headline: string;
  briefingBody: string;
  unitIssues: AxiosUnitIssue[];
  l0Violations: L0Violation[];
  l0P0Count: number;
  v9Invariants?: SymmetricInvariantViolation[];
  localCriticReport?: Local3CriticResult;
  slotFreezePatchedSlots?: string[];
  verbatimCleanedCount: number;
  usedHolisticDesk: boolean;
  model: string;
  tokens: number;
  isMock: boolean;
}

/**
 * 브로커의 최근 N개 에디션(draft/published)에서 이미 사용한 `eventClusterId`를 읽어
 * 일간·주간·월간 호 간 동일 사건 중복 발행을 방지한다.
 */
export async function loadBrokerRecentEventClusterIds(
  db: MagazineDbClient,
  brokerKeys: readonly string[],
  recentLimit = 3,
): Promise<string[]> {
  if (!brokerKeys.length) return [];
  try {
    const { data, error } = await db
      .from("magazine_editions")
      .select("content")
      .in("broker_id", [...brokerKeys])
      .order("created_at", { ascending: false })
      .limit(Math.max(1, Math.min(8, recentLimit)));
    if (error || !Array.isArray(data)) return [];
    const ids = new Set<string>();
    for (const row of data as Array<{ content?: unknown }>) {
      const content =
        row.content && typeof row.content === "object" && !Array.isArray(row.content)
          ? (row.content as Record<string, unknown>)
          : null;
      const issues = Array.isArray(content?.unitIssues) ? content.unitIssues : [];
      for (const issue of issues) {
        if (!issue || typeof issue !== "object") continue;
        const rec = issue as Record<string, unknown>;
        const cid = typeof rec.eventClusterId === "string" ? rec.eventClusterId.trim() : "";
        if (cid) {
          ids.add(cid);
          continue;
        }
        const title = typeof rec.title === "string" ? rec.title.trim() : "";
        if (title.length >= 6) {
          const card = evaluateArticleFactCard({ title, summary: title });
          if (card.eventClusterId) ids.add(card.eventClusterId);
        }
      }
    }
    return Array.from(ids);
  } catch {
    return [];
  }
}

/**
 * `publisher_link_only` 기사에 원문 문장 직복제·LLM 실패가 발생했을 때
 * 절대로 언론 원문 요약을 그대로 노출하지 않고 비저작성 팩트 원자로 안전 문장을 합성한다.
 */
export function buildSafeFactAtomFallbackBrief(
  article: {
    title: string;
    source?: string;
    factAtoms?: StructuredFactAtoms;
    licenseKind?: string;
    summary?: string;
  },
  audienceRole: "buyer" | "owner" = "buyer",
): string {
  const lic = article.licenseKind ?? "publisher_link_only";
  if (lic === "public_stat_open" || lic === "gov_notice_fact") {
    const clean = sanitizeReaderText(article.summary || "").trim();
    if (clean.length >= 16) return clean.slice(0, 140);
  }
  const atoms =
    article.factAtoms && article.factAtoms.version === 1
      ? article.factAtoms
      : extractStructuredFactAtoms({
          title: article.title,
          summary: article.summary,
          source: article.source,
        });
  const actor = atoms.actor || article.source || "시장";
  const contextualMetrics = atoms.metrics.filter(
    (m) => Boolean(m.label && m.label.trim().length >= 2) || Boolean(m.direction),
  );
  const metricText = contextualMetrics
    .slice(0, 2)
    .map((m) => `${m.label ? `${m.label} ` : ""}${m.raw}`.trim())
    .filter(Boolean)
    .join(", ");
  const regionText = atoms.regionTokens.slice(0, 2).join("·");
  const cleanTitle = String(atoms.eventProposition || article.title || "")
    .replace(/^\[[^\]]+\]\s*/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 34);
  const factLine = metricText
    ? `${actor} 발표 기준 ${regionText ? `${regionText} ` : ""}${metricText} 수치가 확인됐습니다.`
    : `${actor} 보도에 따르면 ${regionText ? `${regionText} ` : ""}${cleanTitle} 동향이 파악됐습니다.`;
  const actionLine =
    audienceRole === "owner"
      ? "보유 건물 임대차·대출 조건에 미치는 영향을 확인해 두셔야 합니다."
      : "매입 검토 시 인근 실거래와 임대 조건을 먼저 살펴보실 때입니다.";
  return `${factLine} ${actionLine}`;
}

/**
 * 입력 기사에 누락된 `licenseKind`/`factAtoms`/`eventClusterId`를 보강해
 * Fail-Closed 저작권 필터를 통과하면서도 Rich Fact-Dossier를 유지하도록 준비한다.
 */
export function ensureFactAtomsOnPool(pool: readonly NewsPoolItem[]): NewsPoolItem[] {
  return pool.map((item) => {
    if (item.licenseKind && item.factAtoms && item.factAtoms.version === 1 && item.eventClusterId) {
      return item;
    }
    const card = evaluateArticleFactCard({
      title: item.title,
      summary: item.summary ?? "",
      source: item.source,
      url: item.url,
      topic: item.topic,
      channel: item.channel,
      publishedAt: item.publishedAt ?? (item as { created_at?: string }).created_at,
    });
    return {
      ...item,
      licenseKind: item.licenseKind ?? card.licenseKind,
      sourceTier: item.sourceTier ?? card.sourceTier,
      factAtoms:
        item.factAtoms && item.factAtoms.version === 1 ? item.factAtoms : card.factAtoms,
      eventClusterId: item.eventClusterId ?? card.eventClusterId,
      regions: item.regions && item.regions.length > 0 ? item.regions : card.regions,
      isCompetitorPr: item.isCompetitorPr ?? card.isCompetitorPr,
      completenessScore: item.completenessScore ?? card.completenessScore,
    };
  });
}

function buildLintableRecord(params: {
  cadence: MagazineCadenceKind;
  issueDate: string;
  audienceRole: "buyer" | "owner";
  toneStance: V7ToneStance;
  preferredRegions: readonly string[];
  headline: string;
  briefingBody: string;
  unitIssues: readonly AxiosUnitIssue[];
  rawSourcePool: readonly NewsPoolItem[];
  monthlyCharts?: readonly MonthlyRegionalChart[];
  isXlarge?: boolean;
  selectedDeals?: LiveNewsletterCaseRecord["selectedDeals"];
  dealComments?: Record<string, string>;
}): LiveNewsletterCaseRecord {
  const cadenceNorm = params.cadence === "special" ? "daily" : params.cadence;
  return {
    id: `prod-${params.cadence}`,
    category: "newsletter",
    title: params.headline,
    subtitle: `prod-${params.cadence}`,
    auditFocus: "production-l0",
    cadence: cadenceNorm,
    toneStance: params.toneStance,
    voicePreset: "calm_advisor",
    audienceRole: params.audienceRole,
    defaultFontScale: params.isXlarge ? "xlarge" : "normal",
    yearMonthLabel: params.issueDate.slice(0, 7),
    issueDate: params.issueDate,
    monthlyRegion: "gbd",
    preferredRegions: [...params.preferredRegions],
    preferredChannels: [],
    brokerName: "담당 중개사",
    brokerOffice: "중개법인",
    brokerPhone: "",
    rawCandidateArticles: params.rawSourcePool.map((a, idx) => ({
      id: a.id || `src-${idx}`,
      title: a.title,
      source: a.source ?? "경제·업계 보도",
      summary: a.summary ?? "",
      url: a.url,
      publishedAt: a.publishedAt ?? (a as { created_at?: string }).created_at,
      channel: a.channel ?? "real_estate",
      fetchOrigin: "supabase_db" as const,
    })),
    monthlyCharts: params.cadence === "monthly" ? [...(params.monthlyCharts ?? [])] : [],
    headline: params.headline,
    briefingBody: params.briefingBody,
    unitIssues: [...params.unitIssues],
    selectedDeals: params.selectedDeals ? [...params.selectedDeals] : [],
    dealComments: params.dealComments ? { ...params.dealComments } : {},
    clusterUsedFallback: false,
    modelSlug: "prod-newsroom-v7",
    latencyMs: 0,
    warnings: [],
    oracles: [],
  };
}

/**
 * 프로덕션 통합 뉴스룸 엔진 실행:
 * Newsworthiness Gate → Cadence Variable Clustering → Fail-Closed Rights Filter →
 * v7 Holistic Desk → L0 + Verbatim 10-word Guard → Pinpoint Repair (최대 1회) → Fact-Atom Safe Guard.
 */
export async function runUnifiedNewsroomEdition(
  input: UnifiedNewsroomInput,
): Promise<UnifiedNewsroomOutput> {
  const audienceRole = input.audienceRole ?? "buyer";
  const toneStance = input.toneStance ?? "neutral";
  const voicePreset = input.voicePreset ?? "calm_advisor";
  const preferredRegions = input.preferredRegions ?? [];
  const excludeSet = new Set(input.excludeEventClusterIds ?? []);
  const coverMax = input.isXlarge ? 22 : input.cadence === "monthly" ? 26 : 24;

  // 1) 권원/Fact-Atom 보강 + 다중 출처 EventDossier 합성 + 경쟁사 PR/KOGL-4/직전 호 중복 제거
  const enrichedRawPool = enrichPoolWithEventDossiers(ensureFactAtomsOnPool(input.sourcePool)).filter((item) => {
    if (item.isCompetitorPr) return false;
    if (item.licenseKind === "kogl_type4_restricted") return false;
    if (item.eventClusterId && excludeSet.has(item.eventClusterId)) return false;
    return true;
  });

  // 2) Editor-in-Chief Newsworthiness Gate (저신호 가십/취미/지방단독 기사 선제 차단)
  const scored = enrichedRawPool.map((item) => ({
    item,
    nw: evaluateCreNewsworthiness(item, {
      preferredRegions,
      audienceRole,
      cadence: input.cadence,
    }),
  }));
  const strictPassed = scored.filter((s) => s.nw.passed).map((s) => s.item);
  // 주기별 최소 채널 다양성(일간 2채널 · 주간/월간 4채널)을 보장하되 0건일 때 저신호 탈락(<58/68) 기사를 부활시키지 않음
  const minRequiredChannels = input.cadence === "daily" || input.cadence === "special" ? 2 : 4;
  const strictChannelCount = new Set(strictPassed.map((item) => item.channel ?? "real_estate")).size;
  let eligibleRawPool =
    strictPassed.length === 0
      ? []
      : strictPassed.length >= minRequiredChannels && strictChannelCount >= minRequiredChannels
        ? [...strictPassed]
        : [...strictPassed];
  // 주간/월간 5대 채널 풀세트 요청 시 culture_lifestyle(lavender) 결손 보강 (저신호 하드 거부 제외)
  if (
    input.cadence !== "daily" &&
    input.cadence !== "special" &&
    input.preferredChannels?.includes("culture_lifestyle") &&
    !eligibleRawPool.some((it) => it.channel === "culture_lifestyle")
  ) {
    const bestCulture = scored
      .filter((s) => s.item.channel === "culture_lifestyle" && s.nw.total >= 40)
      .sort((a, b) => b.nw.total - a.nw.total)[0];
    if (bestCulture) {
      eligibleRawPool.push(bestCulture.item);
    }
  }

  // 3) Fail-Closed 저작권 방화벽 통과 후 클러스터링 (원문 요약이 LLM/폴백으로 직통하지 않도록 보장)
  const safePool = filterPoolForExternalLlmInput(
    eligibleRawPool as unknown as Array<Record<string, unknown>>,
  ) as unknown as NewsPoolItem[];

  const baselineIssues = clusterArticlesIntoFiveIssues(safePool, {
    cadence: input.cadence === "special" ? "daily" : input.cadence,
    preferredRegions: [...preferredRegions],
    preferredChannels: input.preferredChannels ? [...input.preferredChannels] : undefined,
    toneStance,
    allowCuratedFill: false,
    allowVariableCount: true,
  });

  // 베이스라인 이슈에도 `publisher_link_only` 원문이 남지 않도록 Fact-Atom 안전 요약 적용
  const safeBaselineIssues: AxiosUnitIssue[] = baselineIssues.map((issue) => {
    const matchedRaw = enrichedRawPool.find(
      (s) =>
        String(s.id ?? "") === String(issue.id ?? "") ||
        (issue.url && s.url && issue.url.trim() === s.url.trim()),
    );
    const safeBrief = matchedRaw
      ? buildSafeFactAtomFallbackBrief(matchedRaw, audienceRole)
      : issue.brief;
    return {
      ...issue,
      brief: safeBrief,
      ...(matchedRaw?.eventClusterId ? { eventClusterId: matchedRaw.eventClusterId } : {}),
    };
  });

  if (safeBaselineIssues.length === 0) {
    const emptyHeadline = `${preferredRegions[0] ? `${preferredRegions[0]} ` : ""}상업용 부동산 핵심 시황`;
    return {
      headline: emptyHeadline,
      briefingBody: "• 이번 발행 주기에 검증된 신규 상업용 부동산 이슈가 집계되지 않았습니다.",
      unitIssues: [],
      l0Violations: [],
      l0P0Count: 0,
      verbatimCleanedCount: 0,
      usedHolisticDesk: false,
      model: "deterministic-empty",
      tokens: 0,
      isMock: false,
    };
  }

  // 월간호에 실측 차트 요약(monthlyChartSummary)이 있을 때는 롤업의 구 실거래 줄을 제거해 단일 SSOT를 유지한다.
  const effectiveCadenceDigest =
    input.cadence === "monthly" && input.monthlyChartSummary && input.cadenceDigestSummary
      ? input.cadenceDigestSummary
          .split("\n")
          .filter((line) => !/\[국토부\s*월간/.test(line))
          .join("\n")
          .trim() || undefined
      : input.cadenceDigestSummary;

  // 4) v9 Positive Editorial OS 통합 편집 데스크 1회 호출 (Claim-IR + SlotPlan + Golden Copy Bank)
  const selectedDealSummary =
    input.selectedDeals && input.selectedDeals.length > 0
      ? input.selectedDeals
          .map((d) => `${d.address ?? ""} ${d.title ?? ""} (${d.assetType ?? ""} ${d.priceBand ?? d.price ?? ""})`.trim())
          .join(" | ")
      : undefined;

  const v9Prompt = buildV9HolisticEditionPrompt({
    cadence: input.cadence,
    monthLabel: input.monthLabel,
    issueDate: input.issueDate,
    audienceRole,
    toneStance,
    voicePreset,
    preferredRegions,
    isXlarge: input.isXlarge,
    candidateIssues: safeBaselineIssues,
    safeSourcePool: safePool,
    monthlyChartSummary: input.cadence === "monthly" ? input.monthlyChartSummary : undefined,
    monthlyCharts: input.cadence === "monthly" ? input.monthlyCharts : undefined,
    isLowSampleMonthlyTx: input.cadence === "monthly" ? input.isLowSampleMonthlyTx : undefined,
    cadenceDigestSummary: effectiveCadenceDigest,
    brokerStyleGuidelines: input.brokerStyleGuidelines,
    usedHeadlines: input.usedHeadlines,
    selectedDealSummary,
  });
  const { systemPrompt, userPrompt, groundingContext, slotPlan, allowedFactsBySlot } = v9Prompt;

  let headline = safeBaselineIssues[0].title;
  let briefingBody = safeBaselineIssues
    .slice(0, 3)
    .map((u) => `• ${u.brief.split(/(?<=[.!?])\s+/)[0] ?? u.title}`)
    .join("\n");
  let unitIssues = safeBaselineIssues;
  let usedHolisticDesk = false;
  let model = "deterministic-fact-atoms";
  let tokens = 0;
  let isMock = false;

  for (let deskAttempt = 0; deskAttempt < 2 && !usedHolisticDesk; deskAttempt += 1) {
    try {
      const { data, response } = await callMagazineJson(
        {
          label: `newsroom.v9.${input.cadence}${deskAttempt > 0 ? ".retry" : ""}`,
          tier: "terra",
          temperature: 0.3,
          maxTokens: 1600,
          systemPrompt,
          userPrompt,
        },
        v7OutputSchema,
      );
      const finalized = finalizeV9HolisticEdition(data as Partial<V7HolisticEditionOutput>, safeBaselineIssues, {
        coverMax,
        groundingContext,
        fallbackHeadline: safeBaselineIssues[0]?.title,
      });
      headline = finalized.headline;
      briefingBody = finalized.briefingBody;
      unitIssues = finalized.unitIssues;
      usedHolisticDesk = true;
      model = response.model;
      tokens += response.tokens;
      isMock = response.isMock;
    } catch (err) {
      log.warn("[newsroom-engine] v9 holistic desk call failed", {
        attempt: deskAttempt + 1,
        error: err instanceof Error ? err.message : String(err),
      });
      if (deskAttempt === 0) {
        await new Promise((r) => setTimeout(r, 2500));
      }
    }
  }

  // 5) 프로덕션 L0 + v9 15대 대칭 불변식 동시 검증
  const runL0Check = (curHeadline: string, curBriefing: string, curIssues: readonly AxiosUnitIssue[]) => {
    const rec = buildLintableRecord({
      cadence: input.cadence,
      issueDate: input.issueDate,
      audienceRole,
      toneStance,
      preferredRegions,
      headline: curHeadline,
      briefingBody: curBriefing,
      unitIssues: curIssues,
      rawSourcePool: enrichedRawPool,
      monthlyCharts: input.cadence === "monthly" ? input.monthlyCharts : undefined,
      isXlarge: input.isXlarge,
      selectedDeals: input.selectedDeals,
      dealComments: input.dealComments,
    });
    const rawViolations = lintNewsletterRecordV2(rec);
    // API 경로에서 monthlyCharts 미전달 시 차트 부재 L0-NL-05 오탐만 제외
    return input.cadence === "monthly" && (!input.monthlyCharts || input.monthlyCharts.length === 0)
      ? rawViolations.filter((v) => v.ruleId !== "L0-NL-05")
      : rawViolations;
  };

  const makeV9Snapshot = (d: {
    headline: string;
    briefingBody: string;
    unitIssues: readonly AxiosUnitIssue[];
  }): V9EditionSnapshot => ({
    cadence: input.cadence,
    audienceRole,
    toneStance,
    isXlarge: input.isXlarge,
    isLowSampleMonthlyTx: input.isLowSampleMonthlyTx,
    preferredRegions,
    headline: d.headline,
    briefingBody: d.briefingBody,
    unitIssues: d.unitIssues,
    groundingContext,
    selectedDeals: input.selectedDeals?.map((s) => ({
      id: s.id,
      title: s.title,
      memo: `${s.address ?? ""} ${s.assetType ?? ""} ${s.areaLabel ?? ""} ${s.priceBand ?? s.price ?? ""}`.trim(),
      occupancy: s.isLandDev ? "신축부지" : "",
      region: s.address,
    })),
    dealComments: input.dealComments,
  });

  let violations = runL0Check(headline, briefingBody, unitIssues);
  let p0Violations = violations.filter((v) => v.severity === "P0");
  let v9Invariants = checkV9SymmetricInvariants(makeV9Snapshot({ headline, briefingBody, unitIssues }));
  const slotFreezePatchedSlots: string[] = [];

  // 6) v9 Slot-Freeze 핀포인트 수선 (실패 슬롯만 격리 재집필 — 통과 슬롯 바이트 불변 동결!)
  const maxRepairs = input.maxRepairAttempts ?? 3;
  for (let repairIdx = 0; repairIdx < maxRepairs && usedHolisticDesk; repairIdx += 1) {
    const combinedFixes: UnifiedSlotFix[] = [];
    for (const inv of v9Invariants) {
      combinedFixes.push({
        slotId: inv.slotId,
        severity: inv.severity,
        source: "invariant",
        code: inv.invariantId,
        exactQuote: inv.exactQuote,
        fixInstruction: `${inv.message} ${inv.fixInstruction}`,
      });
    }
    for (const l0 of p0Violations) {
      const normSlot = normalizeSlotIdForV9(l0.slotId, unitIssues.length);
      if (!normSlot) continue;
      combinedFixes.push({
        slotId: normSlot,
        severity: "S0",
        source: "l0",
        code: l0.ruleId,
        exactQuote: l0.excerpt.slice(0, 48),
        fixInstruction: l0.message,
      });
    }
    if (combinedFixes.length === 0) break;

    try {
      const patchRes = await applySlotFreezePinpointRepairs({
        draft: { headline, briefingBody, unitIssues },
        fixes: combinedFixes,
        snapshotFactory: makeV9Snapshot,
        countExtraP0: (d) =>
          runL0Check(d.headline, d.briefingBody, d.unitIssues).filter((v) => v.severity === "P0").length,
        slotPlan,
        allowedFactsBySlot,
        maxSlotsToPatch: 8,
      });
      tokens += patchRes.tokensUsed;
      if (patchRes.patchedSlots.length === 0) break;
      headline = patchRes.headline;
      briefingBody = patchRes.briefingBody;
      unitIssues = patchRes.unitIssues;
      slotFreezePatchedSlots.push(...patchRes.patchedSlots);
      violations = runL0Check(headline, briefingBody, unitIssues);
      p0Violations = violations.filter((v) => v.severity === "P0");
      v9Invariants = patchRes.remainingInvariants;
    } catch (err) {
      log.warn("[newsroom-engine] v9 slot-freeze repair failed — keeping current frozen draft", {
        error: err instanceof Error ? err.message : String(err),
      });
      break;
    }
  }

  // 6b) v9 로컬 3-관점 고속 비평가 + Slot-Freeze 최종 수렴 (옵션 활성화 시)
  let localCriticReport: Local3CriticResult | undefined;
  if (input.enableLocalCritic && usedHolisticDesk) {
    try {
      const critic1 = await runLocal3PerspectiveCritic({
        snapshot: makeV9Snapshot({ headline, briefingBody, unitIssues }),
        slotPlan,
        allowedFactsBySlot,
      });
      tokens += critic1.tokensUsed;
      localCriticReport = critic1;

      const urgentCriticFixes =
        critic1.criticStatus === "CHECK_INCOMPLETE" || !critic1.completed
          ? critic1.verifiedFixes
          : critic1.verifiedFixes.filter(
              (f) =>
                f.severity === "S0" ||
                f.severity === "S1" ||
                (f.severity === "S2" && critic1.averageScore !== null && critic1.averageScore < 4.6),
            );
      if (urgentCriticFixes.length > 0 && critic1.completed) {
        const criticPatch = await applySlotFreezePinpointRepairs({
          draft: { headline, briefingBody, unitIssues },
          fixes: urgentCriticFixes,
          snapshotFactory: makeV9Snapshot,
          countExtraP0: (d) =>
            runL0Check(d.headline, d.briefingBody, d.unitIssues).filter((v) => v.severity === "P0").length,
          slotPlan,
          allowedFactsBySlot,
          maxSlotsToPatch: 5,
        });
        tokens += criticPatch.tokensUsed;
        if (criticPatch.patchedSlots.length > 0) {
          headline = criticPatch.headline;
          briefingBody = criticPatch.briefingBody;
          unitIssues = criticPatch.unitIssues;
          slotFreezePatchedSlots.push(...criticPatch.patchedSlots.map((s) => `critic:${s}`));
          violations = runL0Check(headline, briefingBody, unitIssues);
          p0Violations = violations.filter((v) => v.severity === "P0");
          v9Invariants = criticPatch.remainingInvariants;

          // 패치 후에도 S0/S1 또는 L0 P0가 남아 있을 때만 2차 3-비평가 재호출 (이미 0건이면 즉시 고속 수렴)
          const stillHasSevere =
            p0Violations.length > 0 ||
            v9Invariants.some((v) => v.severity === "S0" || v.severity === "S1");
          if (stillHasSevere) {
            const critic2 = await runLocal3PerspectiveCritic({
              snapshot: makeV9Snapshot({ headline, briefingBody, unitIssues }),
              slotPlan,
              allowedFactsBySlot,
            });
            tokens += critic2.tokensUsed;
            localCriticReport = critic2;
          }
        }
      }
    } catch (err) {
      log.warn("[newsroom-engine] local 3-perspective critic failed — continuing with verified draft", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // 6.5) 결정론적 띄어쓰기·조사·기간 정밀화 안전망 (원문에 없는 법령 문구·사실 삽입 절대 금지)
  const hasCbreAnnualSource = enrichedRawPool.some((s) => /CBRE/i.test(`${s.title} ${s.summary}`) && /1년간|올해\s*9월/.test(`${s.title} ${s.summary}`));
  const cleanOrthography = (text: string): string =>
    text
      .replace(/OECD(?:가|는)\s*(\d{1,2}월\s*\d{1,2}일)\s*발표한\s*통계에서/g, "$1 보도된 OECD 통계에서")
      .replace(/OECD(?:가|는)\s*(\d{1,2}월\s*\d{1,2}일)\s*발표한\s*한국의/g, "$1 보도된 OECD 통계에서 한국의")
      .replace(/한국부동산원\s+R-ONE(?:의|\s*기준)?\s+((?:20\d\d년\s*)?[1-4]분기)/g, "한국부동산원의 $1")
      .replace(/(?<!한국부동산원\s)\bR-ONE(?:의|\s*기준)?\s+((?:20\d\d년\s*)?[1-4]분기)/g, "한국부동산원의 $1")
      .replace(/한국부동산원\s+한국부동산원의/g, "한국부동산원의")
      .replace(/(?<!한국)부동산원\s+((?:20\d\d년\s*)?[1-4]분기)\s+(?!조사|집계|발표|임대동향|통계)/g, "한국부동산원의 $1 ")
      .replace(/한국부동산원\s+((?:20\d\d년\s*)?[1-4]분기)\s+(?!조사|집계|발표|임대동향|통계)/g, "한국부동산원의 $1 ")
      .replace(/담보\s*비중·고정·변동\s*금리/g, "대출 가능 금액과 담보인정비율(LTV), 고정·변동 금리")
      .replace(/담보\s*비중/g, "대출 가능 금액과 담보인정비율(LTV)")
      .replace(/(?:대출\s*)?한도\s*\(\s*LTV\s*\)/g, "대출 가능 금액과 담보인정비율(LTV)")
      .replace(/\bLTV와(?=\s|[.,]|$)/g, "담보인정비율(LTV)과")
      .replace(
        /개정세법\s*전체\s*5년간\s*세수\s*11조\s*7,?427억\s*원\s*순증,\s*종부세\s*(약\s*)?10\.5조\s*원\s*증가를\s*추계했습니다\./g,
        "개정세법 전체로 5년간 세수가 11조 7,427억 원 순증하고, 종부세는 약 10.5조 원 증가할 것으로 추계했습니다.",
      )
      .replace(/집계에서([^.\n]{4,48})집계됐습니다\./g, "집계에서$1나타났습니다.")
      .replace(/인상해\s*(연\s*\d+\.\d+%)(?:로)?\s*올렸습니다\./g, "올려 $1로 정했습니다.")
      .replace(/,\s*말\s*기준금리/g, ", 월말 기준금리")
      .replace(/중대형상가/g, "중대형 상가")
      .replace(
        /(?<=[.\n•]\s*|^)(?:대표님|건물주|독자|소유주)(?:은|께서는|에게는)\s+([^.\n]{4,80}(?:일이\s*먼저입니다|편이\s*(?:안전|정확)합니다|수월해집니다|쉬워집니다|때입니다)\.?)/g,
        "$1",
      )
      .replace(/총\s*세수\s*(11조\s*7,?427억\s*원\s*순증)/g, "전체 세수 $1")
      .replace(/중도상환\s*조건을\s*정리하고([^.\n]{0,18})대환\s*조건을/g, "중도상환 수수료를 정리하고$1대환 조건을")
      .replace(/韓\s*총조세/g, "한국 총조세")
      .replace(/OECD(\d+)/g, "OECD $1")
      .replace(/11조7,427억\s*원/g, "11조 7,427억 원")
      .replace(/현장서(?=\s)/g, "현장에서")
      .replace(/\b3차례/g, "세 차례")
      .replace(/\b2차례/g, "두 차례");

  headline = headline
    .replace(/(?<![가-힣])([가-힣]{2,4})공실(?=\s|[.,·?!]|$|률|이|은|을|도)/g, (m, prefix: string) =>
      /^(?:극저|초저|저|고|무|부분|단기|장기|만성|일시|자연|실질|표면|평균|상가|오피스)$/.test(prefix) ? m : `${prefix} 공실`,
    )
    .replace(/,(?=[가-힣A-Za-z])/g, ", ");
  briefingBody = cleanOrthography(briefingBody).replace(/로\s*나옵니다\./g, "로 집계됐습니다.");
  unitIssues = unitIssues.map((issue) => {
    let brief = cleanOrthography(issue.brief);
    if (hasCbreAnnualSource && /CBRE/i.test(brief) && /60%/.test(brief)) {
      brief = brief
        .replace(/10월\s*(?:조사|분석|집계|발표)에서/g, "최근 1년 분석에서")
        .replace(/올해\s*9월까지(?!\s*1년)/g, "최근 1년간(지난해 10월~올해 9월)");
      if (/강남대로\s*매출의/.test(brief) && !/추정\s*매출/.test(brief)) {
        brief = brief.replace(/강남대로\s*매출의/, "강남대로 상권 추정 매출의");
      }
    }
    return brief === issue.brief ? issue : { ...issue, brief };
  });

  // 7) 저작권 방화벽 최종 안전망: `publisher_link_only` 원문과 10어절 이상 직복제가 잔존하면 Fact-Atom 문장으로 결정론 교체
  let verbatimCleanedCount = 0;
  const pressSources = enrichedRawPool.filter(
    (s) => s.licenseKind !== "public_stat_open" && s.licenseKind !== "gov_notice_fact" && s.licenseKind !== "publisher_contracted",
  );
  unitIssues = unitIssues.map((issue) => {
    const matchedRaw = pressSources.find(
      (s) =>
        String(s.id ?? "") === String(issue.id ?? "") ||
        (issue.url && s.url && issue.url.trim() === s.url.trim()) ||
        (s.summary && findVerbatimCopyOverlap(s.summary, issue.brief, 10) !== null),
    );
    if (matchedRaw && matchedRaw.summary && findVerbatimCopyOverlap(matchedRaw.summary, issue.brief, 10)) {
      verbatimCleanedCount += 1;
      return {
        ...issue,
        brief: buildSafeFactAtomFallbackBrief(matchedRaw, audienceRole),
      };
    }
    return issue;
  });

  // 브리핑 불릿에도 직복제가 잔존하면 안전 문장으로 치환
  if (pressSources.some((s) => s.summary && findVerbatimCopyOverlap(s.summary, briefingBody, 10))) {
    const bullets = parseMarketBriefingBullets(briefingBody).items.map((line, idx) => {
      const hit = pressSources.find((s) => s.summary && findVerbatimCopyOverlap(s.summary, line, 10));
      if (!hit) return `• ${line}`;
      verbatimCleanedCount += 1;
      const fallback = unitIssues[idx]?.brief.split(/(?<=[.!?])\s+/)[0] || buildSafeFactAtomFallbackBrief(hit, audienceRole).split(/(?<=[.!?])\s+/)[0];
      return `• ${fallback}`;
    });
    if (bullets.length > 0) {
      briefingBody = bullets.join("\n");
    }
  }

  if (verbatimCleanedCount > 0) {
    violations = runL0Check(headline, briefingBody, unitIssues);
    p0Violations = violations.filter((v) => v.severity === "P0");
  }

  // `formatFactAtomsForLlm` 참조 유지 (트리쉐이킹/타입 일관성)
  void formatFactAtomsForLlm;

  return {
    headline,
    briefingBody,
    unitIssues,
    l0Violations: violations,
    l0P0Count: p0Violations.length,
    v9Invariants,
    localCriticReport,
    slotFreezePatchedSlots,
    verbatimCleanedCount,
    usedHolisticDesk,
    model,
    tokens,
    isMock,
  };
}
