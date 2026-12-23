/**
 * src/domain/magazine/v11/v11-live-batch.ts
 *
 * End-to-end live v11.5 Unified batch generator:
 *   Live DB (external_news / external_transactions / market_macro_series)
 *   -> buildFactPackFromRows (mode: 'live')
 *   -> rankAndSelectTopics (eventId dedupe + 05-render.md weights)
 *   -> writeWholeEditionV115 (real LLM via callMagazineJson + 1-shot targeted repair)
 *   -> evaluateGatesG01ToG06 -> stripIncompleteAdsAndReapprove -> evaluateGatesG07ToG10
 *   -> Returns verified EditionArtifactV115 + backward-compatible EditionContentV1 payload
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { callMagazineJson } from "@/lib/magazine/llm-guard";
import { todayKst } from "@/lib/magazine/kst";
import { enrichTopNewsSummaries } from "./article-fact-enricher";
import {
  buildFactPackFromRows,
  normalizeV11RegionKey,
  resolveDistrictRegionKey,
  type RawMacroRow,
  type RawNewsRow,
  type RawTransactionRow,
} from "./fact-pack-builder";
import { loadDiverseMacroSnapshot } from "./finance-series-loader";
import { evaluateGateG11 } from "./gate-g11-editorial-honesty";
import { evaluateGatesG01ToG06 } from "./gates-g01-g06";
import { evaluateGatesG07ToG10, stripIncompleteAdsAndReapprove } from "./gates-g07-g10";
import { computeCanonicalSha256 } from "./hash";
import { widths } from "./math-and-slots";
import { computeMyMoneyImpact, type MyMoneyImpact } from "./my-money-calculator";
import { buildRegionalAnchorFacts } from "./regional-anchor-facts";
import { rankAndSelectTopics, type TopicCandidate } from "./topic-ranker";
import type { EditionArtifactV115, FactPackV11, GateEvaluationReport, PlotV11 } from "./types";
import { attachV115FieldsToEditionContent } from "./v11-ensemble-runner";
import { llmWholeEditionOutputSchema, writeWholeEditionV115 } from "./whole-edition-writer";

export interface RunV11LiveEditionInput {
  supabase: SupabaseClient;
  cadence: "daily" | "weekly" | "monthly";
  regionKey: string;
  audience: "buyer" | "owner";
  tone?: "positive" | "neutral" | "negative";
  marketTemp?: import("@/ai/prompts/v11/whole-edition-prompt-v115").V115MarketTemp | null;
  voicePreset?: import("@/ai/prompts/v11/whole-edition-prompt-v115").V115VoicePreset;
  periodKey: string;
  cutoffIso?: string;
  /** 직전 주기(일간→주간→월간)에 이미 노출된 eventId 집합 — 가능하면 비중복 기사 우선 편성 */
  excludeEventIds?: ReadonlySet<string>;
}

export interface RunV11LiveEditionResult {
  status: "verified" | "held";
  artifact: EditionArtifactV115;
  pack: FactPackV11;
  myMoneyImpact: MyMoneyImpact | null;
  editionContentPatch: Record<string, unknown>;
  g01To06: GateEvaluationReport;
  g07To10: GateEvaluationReport;
  g11: GateEvaluationReport;
  repaired: boolean;
  totalTokens: number;
  selectedEventCount: number;
  rejectedEventCount: number;
  durationMs: number;
}

function resolvePeriodBounds(cadence: "daily" | "weekly" | "monthly", kstToday: string): [string, string] {
  const endMs = Date.parse(`${kstToday}T00:00:00.000Z`);
  const days = cadence === "daily" ? 3 : cadence === "weekly" ? 10 : 35;
  const start = new Date(endMs - days * 86_400_000).toISOString().slice(0, 10);
  return [start, kstToday];
}

const OFF_TOPIC_NEWS_RE = /(카드사|무이자\s*할부|가스라이팅|민법\s*개정|나랏빚|세종\s*이전|반도체\s*호황|원\/달러\s*환율|증시|코스피|비트코인)/;
const CRE_HIGH_SIGNAL_RE = /(빌딩|상가|오피스|호텔|공실|임대|리모델링|재건축|지구단위|매각|통건물|국고채|기준금리|일본은행|대출금리|종부세|별도합산|감정평가|상속|증여|토지|개발|복합시설|터미널|사옥|경매|공매|유찰)/;

export function isHighValueCreNews(row: RawNewsRow): boolean {
  const text = `${row.title ?? ""} ${row.summary ?? ""}`.trim();
  if (!text) return false;
  if (OFF_TOPIC_NEWS_RE.test(text) && !/(빌딩|상가|오피스|호텔|공실|통건물|부동산|재건축|종부세)/.test(text)) {
    return false;
  }
  return CRE_HIGH_SIGNAL_RE.test(text);
}

const REGION_DISTRICTS_MAP: Readonly<Record<string, readonly string[]>> = {
  gbd: ["강남구", "서초구"],
  cbd: ["종로구", "중구"],
  ybd: ["영등포구"],
  seongsu: ["성동구", "광진구"],
  mapo: ["마포구", "용산구"],
  songpa: ["송파구", "강동구"],
  bundang: ["분당구", "성남시 분당구"],
};

const REGION_CHART_LABEL_MAP: Readonly<Record<string, string>> = {
  gbd: "강남·서초",
  cbd: "종로·중구",
  ybd: "여의도·영등포",
  seongsu: "성수·광진",
  mapo: "마포·용산",
  songpa: "송파·강동",
  bundang: "분당·판교",
};

const SECONDARY_INDIRECT_CRE_RE =
  /(?:공사\s*계약|신축공사|도급\s*계약|시공사\s*매출|철거\s*\d+곳|영원폐업|폐업\s*사례|1주택자|실거주\s*1주택|주택분\s*종부세|주택\s*종부세)/;

export function buildTopicCandidatesFromPack(pack: FactPackV11, regionKey: string): TopicCandidate[] {
  const cutoffMs = Date.parse(pack.cutoff);
  const targetNorm = normalizeV11RegionKey(regionKey);
  return pack.facts
    .filter((f) => f.structure !== "macro" && f.status !== "cancelled")
    .map((f) => {
      const ageDays = Math.max(0, (cutoffMs - Date.parse(f.firstPublicAt)) / 86_400_000);
      const freshness = Math.max(0.2, Math.min(1, 1 - ageDays / 35));
      const isTx = f.structure === "assetDeal";
      const isAnchor =
        f.asset === "regional_anchor_tx" ||
        f.asset === "regional_anchor_rone" ||
        f.asset === "regional_anchor_finance";
      const factNorm = normalizeV11RegionKey(f.region);
      const isProvincial = factNorm === "provincial";
      const regionMatch =
        targetNorm !== "all" && factNorm === targetNorm
          ? 1.0
          : isProvincial && targetNorm !== "all"
            ? 0.15
            : targetNorm === "all" && factNorm === "all"
              ? 0.85
              : factNorm === "all"
                ? 0.65
                : 0.35;
      const inferredChannel: TopicCandidate["channel"] =
        f.asset === "regional_anchor_tx" || isTx
          ? "real_estate"
          : f.asset === "regional_anchor_finance" || f.structure === "financing"
            ? "economy_finance"
            : f.asset === "regional_anchor_rone" || f.structure === "lease"
              ? "commercial_trend"
              : /(금리|국고채|은행채|대출|한국은행|일본은행|채권)/.test(f.metric)
                ? "economy_finance"
                : /(종부세|별도합산|상속|증여|감정평가|세법|세무|분납)/.test(f.metric)
                  ? "tax_wealth"
                  : /(호텔|상권|백화점|서촌|한옥|공실|임대|리테일)/.test(f.metric)
                    ? "commercial_trend"
                    : "real_estate";
      const hasBigPrice =
        isTx && f.amountKrw && BigInt(f.amountKrw) >= BigInt(5_000_000_000);
      const hasConcreteNews = !isTx && /(\d+%|조|억|bp|기준금리|공실률|유찰|객실료|인상)/.test(f.metric);
      const isSecondary = !isAnchor && !isTx && SECONDARY_INDIRECT_CRE_RE.test(f.metric);

      let decisionImpact = isAnchor
        ? f.asset === "regional_anchor_tx"
          ? 0.96
          : f.asset === "regional_anchor_finance"
            ? 0.94
            : 0.92
        : hasBigPrice
          ? 0.94
          : hasConcreteNews
            ? 0.88
            : isTx
              ? 0.72
              : 0.62;
      let expectationGap = isAnchor ? 0.88 : hasConcreteNews ? 0.85 : hasBigPrice ? 0.78 : 0.6;

      if (isSecondary) {
        decisionImpact = Math.min(decisionImpact, 0.52);
        expectationGap = Math.min(expectationGap, 0.55);
      }
      if (isProvincial && targetNorm !== "all") {
        decisionImpact = Math.min(decisionImpact, 0.45);
      }

      return {
        eventId: f.eventId,
        title: f.metric,
        leadFact: f,
        channel: inferredChannel,
        decisionImpact,
        regionAudienceFit: regionMatch,
        expectationGap,
        freshness: isAnchor ? Math.max(0.75, freshness) : freshness,
        evidenceQuality: isAnchor ? 0.96 : f.sourceIds.length > 0 ? 0.92 : 0.5,
        novelty: isAnchor ? 0.85 : Math.max(0.35, freshness),
        visualValue: isAnchor || isTx ? 0.86 : 0.7,
        semanticTopicKey: `${inferredChannel}:${f.region}`,
      } satisfies TopicCandidate;
    });
}

function isRegionalMatch(cand: TopicCandidate, targetNorm: string): boolean {
  const fn = normalizeV11RegionKey(cand.leadFact.region);
  if (targetNorm === "all" || targetNorm === "other") return fn !== "provincial";
  return fn === targetNorm;
}

/**
 * P2 3주기 편집 공식 강제 편성기:
 *  - daily (3장): 권역 리드(최신 권역 뉴스·실거래·R-ONE) + 금융·내돈(Anchor C) + 수도권 CRE 속보
 *  - weekly (4장): 권역 실거래 앵커(A) + 금융·내돈(C) + 권역 R-ONE 대조(B) + 비-중복 정책·세무·리츠
 *  - monthly (4장): 권역 6개월 실거래 결산(A) + 대출·기준금리 결산(C) + 권역 오피스·상가 비교(B) + 전략 체크
 *  - 수도권 7대 권역 1번 카드는 절대 비-수도권(provincial) 기사에 내주지 않는다.
 */
export function selectCadenceBlueprintFacts(
  rankedSelected: ReturnType<typeof rankAndSelectTopics>["selected"],
  cadence: "daily" | "weekly" | "monthly",
  regionKey = "all",
): ReturnType<typeof rankAndSelectTopics>["selected"] {
  const target = cadence === "daily" ? 3 : 4;
  const targetNorm = normalizeV11RegionKey(regionKey);
  const chosen: typeof rankedSelected = [];
  const usedEventIds = new Set<string>();

  const takeFirst = (
    predicate: (c: (typeof rankedSelected)[number]) => boolean,
  ): boolean => {
    const pick = rankedSelected.find((c) => !usedEventIds.has(c.eventId) && predicate(c));
    if (!pick) return false;
    chosen.push(pick);
    usedEventIds.add(pick.eventId);
    return true;
  };

  if (cadence === "daily") {
    // Slot 1: Regional anchor/news lead (prefer local fresh news/TX, fallback Anchor B R-ONE)
    takeFirst(
      (c) =>
        isRegionalMatch(c, targetNorm) &&
        c.leadFact.asset !== "regional_anchor_finance" &&
        c.leadFact.asset !== "regional_anchor_rone",
    ) ||
      takeFirst((c) => isRegionalMatch(c, targetNorm) && c.leadFact.asset === "regional_anchor_rone") ||
      takeFirst((c) => normalizeV11RegionKey(c.leadFact.region) !== "provincial" && c.channel === "real_estate");
    // Slot 2: Daily finance + myMoney
    takeFirst((c) => c.leadFact.asset === "regional_anchor_finance") ||
      takeFirst((c) => c.channel === "economy_finance");
    // Slot 3: Regional R-ONE or metro commercial trend (never provincial when metro exists)
    takeFirst((c) => c.leadFact.asset === "regional_anchor_rone") ||
      takeFirst(
        (c) =>
          normalizeV11RegionKey(c.leadFact.region) !== "provincial" &&
          (c.channel === "commercial_trend" || c.channel === "real_estate"),
      );
  } else {
    // Weekly & Monthly: Anchor A (TX) -> Anchor C (Finance/MyMoney) -> Anchor B (R-ONE) -> Policy/Tax/CRE
    takeFirst((c) => c.leadFact.asset === "regional_anchor_tx") ||
      takeFirst((c) => isRegionalMatch(c, targetNorm) && c.channel === "real_estate");
    takeFirst((c) => c.leadFact.asset === "regional_anchor_finance") ||
      takeFirst((c) => c.channel === "economy_finance");
    takeFirst((c) => c.leadFact.asset === "regional_anchor_rone") ||
      takeFirst((c) => isRegionalMatch(c, targetNorm) && c.channel === "commercial_trend");
    takeFirst(
      (c) =>
        normalizeV11RegionKey(c.leadFact.region) !== "provincial" &&
        (c.channel === "tax_wealth" || c.channel === "real_estate" || c.channel === "commercial_trend"),
    );
  }

  // Fill remaining slots preferring non-provincial metro/'all' facts first.
  // For the 7 metro regions, NEVER pull provincial news (e.g. Sejong) into Card #3/#4
  // while non-provincial candidates exist; only allow provincial as an emergency floor when chosen < 2.
  for (const c of rankedSelected) {
    if (chosen.length >= target) break;
    if (usedEventIds.has(c.eventId)) continue;
    if (targetNorm !== "all" && normalizeV11RegionKey(c.leadFact.region) === "provincial") continue;
    chosen.push(c);
    usedEventIds.add(c.eventId);
  }
  if (chosen.length < 2) {
    for (const c of rankedSelected) {
      if (chosen.length >= target) break;
      if (usedEventIds.has(c.eventId)) continue;
      chosen.push(c);
      usedEventIds.add(c.eventId);
    }
  }
  return chosen.slice(0, target);
}

export function selectChannelBalancedFacts(
  rankedSelected: ReturnType<typeof rankAndSelectTopics>["selected"],
  cadence: "daily" | "weekly" | "monthly",
): ReturnType<typeof rankAndSelectTopics>["selected"] {
  return selectCadenceBlueprintFacts(rankedSelected, cadence, "all");
}

async function loadRecentUsedEventIdsForCadence(
  supabase: SupabaseClient,
  cadence: "daily" | "weekly" | "monthly",
  regionKey: string,
): Promise<Set<string>> {
  const out = new Set<string>();
  if (cadence === "daily") return out;
  const sourceCadences = cadence === "weekly" ? ["daily"] : ["daily", "weekly"];
  const lookbackDays = cadence === "weekly" ? 7 : 14;
  const sinceIso = new Date(Date.now() - lookbackDays * 86_400_000).toISOString();
  try {
    const { data } = await supabase
      .from("newsletter_master_ensembles")
      .select("unit_issues_snapshot")
      .in("cadence", sourceCadences)
      .eq("region_key", regionKey)
      .eq("quality_status", "verified")
      .gte("verified_at", sinceIso)
      .limit(20);
    for (const row of data ?? []) {
      const issues = Array.isArray((row as { unit_issues_snapshot?: unknown }).unit_issues_snapshot)
        ? ((row as { unit_issues_snapshot: Array<{ eventClusterId?: unknown }> }).unit_issues_snapshot)
        : [];
      for (const iss of issues) {
        const eid = String(iss?.eventClusterId ?? "").trim();
        // Exclude only external news/event IDs, not cadence-specific anchors
        if (eid && !eid.startsWith("ev-anchor-")) out.add(eid);
      }
    }
  } catch {
    // Non-fatal: proceed without cross-cadence exclusions
  }
  return out;
}

/**
 * `2026-10` 또는 `202610` 월별 기간 라벨을 모두 `2026.10` 표기로 안전 변환한다.
 */
export function formatYmDot(label: string): string {
  const digits = String(label ?? "").replace(/[^0-9]/g, "");
  if (digits.length >= 6) {
    return `${digits.slice(0, 4)}.${digits.slice(4, 6)}`;
  }
  return String(label ?? "").trim();
}

function normalizeYmDash(label: string): string {
  const digits = String(label ?? "").replace(/[^0-9]/g, "");
  if (digits.length >= 6) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}`;
  }
  return String(label ?? "").trim();
}

export function buildMonthlyChartsFromRows(
  txRows: readonly RawTransactionRow[],
  macroRows: readonly RawMacroRow[],
  regionKey: string,
): PlotV11[] {
  // Chart 1: Real 6-month commercial whole-building tx counts (0-origin widths, zero hardcoded mock counts)
  const targetNorm = normalizeV11RegionKey(regionKey);
  const scopedTx =
    targetNorm !== "all" && targetNorm !== "other" && REGION_CHART_LABEL_MAP[targetNorm]
      ? txRows.filter((r) => resolveDistrictRegionKey(r.district, r.sigungu_code, "other") === targetNorm)
      : txRows;
  const usedRegionScope =
    targetNorm !== "all" &&
    targetNorm !== "other" &&
    Boolean(REGION_CHART_LABEL_MAP[targetNorm]) &&
    scopedTx.length >= 6;
  const sourceTx = usedRegionScope ? scopedTx : txRows;
  const scopeTitle = usedRegionScope ? REGION_CHART_LABEL_MAP[targetNorm] : "서울 전체";
  const countByYm = new Map<string, number>();
  for (const r of sourceTx) {
    if (r.cdeal_type === "O" || r.share_dealing_type === "지분") continue;
    const ym = String(r.transaction_date ?? "").slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) {
      countByYm.set(ym, (countByYm.get(ym) ?? 0) + 1);
    }
  }
  const sortedYms = [...countByYm.keys()].sort().slice(-6);
  const hasRealTxSeries = sortedYms.length >= 2;
  const txVals = sortedYms.length > 0 ? sortedYms.map((ym) => countByYm.get(ym) ?? 0) : [0];
  const txPts = sortedYms.length > 0 ? sortedYms.map((ym) => `${Number(ym.slice(5, 7))}월`) : ["집계 대기"];
  const provFlags = txPts.map((_, idx) => idx === txPts.length - 1 || !hasRealTxSeries);

  const txChart: PlotV11 = {
    id: "v115-live-m-tx",
    kind: "bars",
    title: {
      text: `${scopeTitle} 월별 통건물 실거래 건수 (0-기점 비례축)`,
      slots: [],
      claims: [],
    },
    caption: {
      text: hasRealTxSeries
        ? "최근 월은 신고 기한(30일) 안의 잠정치로 향후 추가 신고나 정정이 반영될 수 있습니다."
        : "실측 거래 표본이 부족해 잠정 집계 대기 상태로 표시합니다.",
      slots: [],
      claims: [],
    },
    authorityLabel: "국토교통부 실거래가 공개시스템",
    asOfLabel: hasRealTxSeries ? `${sortedYms[0]}~${sortedYms[sortedYms.length - 1]}` : sortedYms[0] ?? "집계 대기",
    isProvisional: true,
    series: [
      {
        label: { text: "월별 거래건수", slots: [], claims: [] },
        points: txPts,
        values: txVals,
        displayValues: sortedYms.length > 0 ? txVals.map((v) => `${v}건`) : ["집계 대기"],
        widthsPct: sortedYms.length > 0 ? widths(txVals) : [0],
        isProvisional: provFlags,
      },
    ],
  };

  // Chart 2: Real BOK_CORP_LOAN_NEW latest rate vs base rate reference (0~5% axis, zero hardcoded rates)
  const loanRows = macroRows
    .filter((m) => String(m.series_code ?? "").includes("BOK_CORP_LOAN") && Number.isFinite(Number(m.value)))
    .map((m) => ({ ym: normalizeYmDash(String(m.period_label ?? "")), value: Number(m.value) }))
    .filter((m) => /^\d{4}-\d{2}$/.test(m.ym))
    .sort((a, b) => b.ym.localeCompare(a.ym));
  const baseRows = macroRows
    .filter((m) => String(m.series_code ?? "") === "BOK_BASE_RATE" && Number.isFinite(Number(m.value)))
    .map((m) => ({ ym: normalizeYmDash(String(m.period_label ?? "")), value: Number(m.value) }))
    .filter((m) => /^\d{4}-\d{2}$/.test(m.ym))
    .sort((a, b) => b.ym.localeCompare(a.ym));

  const latestLoan = loanRows[0];
  const latestBase = baseRows[0];
  if (!latestLoan && !latestBase) {
    return [txChart];
  }

  const ratePts: string[] = [];
  const rateVals: number[] = [];
  const asOfLabel = latestLoan ? formatYmDot(latestLoan.ym) : formatYmDot(latestBase!.ym);
  if (latestLoan) {
    ratePts.push(`기업 신규대출(${formatYmDot(latestLoan.ym)})`);
    rateVals.push(latestLoan.value);
    const sameMonthBase = baseRows.find((b) => b.ym === latestLoan.ym);
    if (sameMonthBase) {
      ratePts.push(`동월 기준금리(${formatYmDot(sameMonthBase.ym)})`);
      rateVals.push(sameMonthBase.value);
    }
  }
  if (latestBase && (!latestLoan || latestBase.ym !== latestLoan.ym)) {
    ratePts.push(`최신 기준금리(${formatYmDot(latestBase.ym)})`);
    rateVals.push(latestBase.value);
  } else if (latestBase && rateVals.length === 1) {
    ratePts.push(`기준금리(${formatYmDot(latestBase.ym)})`);
    rateVals.push(latestBase.value);
  }
  const axisCeiling = Math.max(5.0, Math.ceil(Math.max(...rateVals, 0) + 0.5));

  const rateChart: PlotV11 = {
    id: "v115-live-m-rate",
    kind: "bars",
    title: { text: `기업 신규 대출금리 vs 기준금리 비교 (0~${axisCeiling}% 축)`, slots: [], claims: [] },
    caption: {
      text: "낮은 과거 금리를 대입하면 이자가 적게 잡혀 흑자 착시가 생길 수 있으므로 최신 금리로 현금흐름을 점검하시기 바랍니다.",
      slots: [],
      claims: [],
    },
    authorityLabel: "한국은행 ECOS (공식 통계)",
    asOfLabel,
    series: [
      {
        label: { text: "금리 비교", slots: [], claims: [] },
        points: ratePts,
        values: rateVals,
        displayValues: rateVals.map((v) => `${v.toFixed(2)}%`),
        widthsPct: widths(rateVals, axisCeiling),
        axisCeiling,
        isProvisional: rateVals.map(() => false),
      },
    ],
    pairWithCardIndex: 2,
  };

  return [txChart, rateChart];
}

export async function runV11LiveEditionGeneration(
  input: RunV11LiveEditionInput,
): Promise<RunV11LiveEditionResult> {
  const startedAt = Date.now();
  const cutoffIso = input.cutoffIso ?? new Date().toISOString();
  const kstToday = todayKst();
  const period = resolvePeriodBounds(input.cadence, kstToday);
  const targetCardCount = input.cadence === "daily" ? 3 : 4;

  const normalizedRegionKey = normalizeV11RegionKey(input.regionKey);
  const regionDistricts = REGION_DISTRICTS_MAP[normalizedRegionKey] ?? [];

  // 1) Load live rows from DB (solving ASCII period_label trap via loadDiverseMacroSnapshot)
  const [newsRes, txRes, regionTxRes, macroSnapshot] = await Promise.all([
    input.supabase
      .from("external_news")
      .select("id, title, summary, url, source, published_at, created_at, regions, event_cluster_id, channel")
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(250),
    input.supabase
      .from("external_transactions")
      .select("id, district, dong, address, transaction_price, building_area, land_area, transaction_date, usage_type, building_type, cdeal_type, share_dealing_type, is_provisional, sigungu_code")
      .order("transaction_date", { ascending: false })
      .limit(120),
    regionDistricts.length > 0
      ? input.supabase
          .from("external_transactions")
          .select("id, district, dong, address, transaction_price, building_area, land_area, transaction_date, usage_type, building_type, cdeal_type, share_dealing_type, is_provisional, sigungu_code")
          .in("district", [...regionDistricts])
          .order("transaction_date", { ascending: false })
          .limit(60)
      : Promise.resolve({ data: [], error: null }),
    loadDiverseMacroSnapshot(input.supabase),
  ]);
  if (newsRes.error) throw new Error(`external_news load failed: ${newsRes.error.message}`);
  if (txRes.error) throw new Error(`external_transactions load failed: ${txRes.error.message}`);

  const filteredNews = ((newsRes.data ?? []) as RawNewsRow[]).filter(isHighValueCreNews);
  const rawTxMap = new Map<string, RawTransactionRow>();
  for (const r of [...((regionTxRes.data ?? []) as RawTransactionRow[]), ...((txRes.data ?? []) as RawTransactionRow[])]) {
    const k = String(r.id ?? `${r.district}-${r.dong}-${r.transaction_date}-${r.transaction_price}`);
    if (!rawTxMap.has(k)) rawTxMap.set(k, r);
  }
  const mergedTxRows = [...rawTxMap.values()];
  const macroRows: RawMacroRow[] = macroSnapshot.rows;

  const macroHistoryRows: RawMacroRow[] = macroSnapshot.historyRows ?? macroRows;

  // Deterministic "내 돈 환산" cashflow & RTI impact (zero LLM mental math, zero hardcoded fallback rate)
  const myMoneyRatePct = macroSnapshot.corpLoanRate?.value ?? null;
  const myMoneyImpact: MyMoneyImpact | null =
    myMoneyRatePct !== null && Number.isFinite(myMoneyRatePct)
      ? computeMyMoneyImpact({
          annualRatePct: myMoneyRatePct,
          ltvRatio: 0.6,
          rtiTarget: 1.5,
        })
      : null;

  // P2-2: Synthesize hyper-local public-data anchor facts (TX rollup + R-ONE submarket + Finance/MyMoney)
  const anchors = buildRegionalAnchorFacts({
    regionKey: input.regionKey,
    cadence: input.cadence,
    cutoffIso,
    txRows: mergedTxRows,
    macroRows: macroHistoryRows,
    myMoneyImpact,
  });

  const fullPack = buildFactPackFromRows({
    id: `pack-v115-live-${input.cadence}-${input.regionKey}-${input.periodKey}`,
    mode: "live",
    cutoffIso,
    region: input.regionKey,
    newsRows: filteredNews,
    txRows: mergedTxRows,
    macroRows,
    extraSources: anchors.sources,
    extraFacts: anchors.facts,
  });

  // 2) Cross-cadence dedupe + P2 3-cadence blueprint selection
  const autoExcludeIds =
    input.excludeEventIds ??
    (await loadRecentUsedEventIdsForCadence(input.supabase, input.cadence, input.regionKey));
  const candidates = buildTopicCandidatesFromPack(fullPack, input.regionKey);
  const ranked = rankAndSelectTopics(candidates, {
    targetCount: Math.max(targetCardCount * 10, 40),
    recentSentEventIds: autoExcludeIds,
  });
  const freshRanked = ranked.selected.filter((s) => !autoExcludeIds.has(s.eventId));
  const anchorRanked = ranked.selected.filter((s) =>
    String(s.leadFact.asset ?? "").startsWith("regional_anchor_"),
  );
  const poolMap = new Map<string, (typeof ranked.selected)[number]>();
  for (const item of [...anchorRanked, ...freshRanked, ...ranked.selected]) {
    if (!poolMap.has(item.eventId)) poolMap.set(item.eventId, item);
  }
  const balanced = selectCadenceBlueprintFacts([...poolMap.values()], input.cadence, input.regionKey);
  const selectedEventIds = new Set(balanced.map((s) => s.eventId));
  const focusedFacts = fullPack.facts.filter((f) => selectedEventIds.has(f.eventId));
  // Include diverse macro facts as context (KTB 3Y daily, base rate, corp loan) without crowding out lead cards
  const preferredMacroCodes = new Set(["BOK_KTB_3Y_DAILY", "BOK_CORP_BOND_AA3Y_DAILY", "BOK_BASE_RATE", "BOK_CORP_LOAN_NEW"]);
  const contextMacroFacts = fullPack.facts
    .filter((f) => f.structure === "macro" && f.seriesId && preferredMacroCodes.has(f.seriesId))
    .slice(0, 4);
  const combinedFacts = [...focusedFacts, ...contextMacroFacts];
  const focusedSourceIds = new Set(combinedFacts.flatMap((f) => f.sourceIds));
  const focusedPackBase = {
    id: fullPack.id,
    mode: fullPack.mode,
    cutoff: fullPack.cutoff,
    lowNews: fullPack.lowNews,
    sources: fullPack.sources.filter((s) => focusedSourceIds.has(s.id) || s.id === "src-nts-cret-2026"),
    facts: combinedFacts,
    rules: fullPack.rules,
  };
  const focusedPack: FactPackV11 = {
    ...focusedPackBase,
    packHash: computeCanonicalSha256(focusedPackBase),
  };

  // Build real 0-origin monthly charts for monthly editions (passing full macro history for same-month base rate lookup)
  const monthlyCharts: PlotV11[] =
    input.cadence === "monthly"
      ? buildMonthlyChartsFromRows(mergedTxRows, macroSnapshot.historyRows ?? macroRows, input.regionKey)
      : [];

  // Enrich news summaries (DB 420 chars + safe HTTPS full-snippet fetch for up to 3 top selected news rows)
  const selectedNewsRows = filteredNews.filter((r) => selectedEventIds.has(String(r.event_cluster_id || `ev-news-${r.id}`)));
  const fetchedSnippets = await enrichTopNewsSummaries(selectedNewsRows, { maxFetch: 3, timeoutMs: 3500 });
  const newsSummaryById = new Map<string, string>();
  for (const r of filteredNews) {
    const idKey = `fact-news-${String(r.id)}`;
    const cleanSum = fetchedSnippets.get(idKey) ?? String(r.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 420);
    if (r.id !== undefined && cleanSum) {
      newsSummaryById.set(idKey, cleanSum);
    }
  }
  const enrichedFacts = focusedPack.facts.map((f) => ({
    ...f,
    metric: newsSummaryById.has(f.id) ? `${f.metric} — ${newsSummaryById.get(f.id)}` : f.metric,
  }));
  const promptPackBase = { ...focusedPackBase, facts: enrichedFacts };
  const promptPack: FactPackV11 = { ...promptPackBase, packHash: focusedPack.packHash };

  // 3) Reverse-order whole-edition LLM generation via callMagazineJson (zero mock in production)
  let totalTokens = 0;
  const { draft, gateReport: g01To06, repaired } = await writeWholeEditionV115({
    cadence: input.cadence,
    audience: input.audience,
    tone: input.tone,
    marketTemp: input.marketTemp,
    voicePreset: input.voicePreset,
    region: input.regionKey,
    period,
    pack: promptPack,
    charts: monthlyCharts,
    myMoneySummary: myMoneyImpact?.summaryLine,
    llmCall: async ({ systemPrompt, userPrompt }) => {
      const { data, response } = await callMagazineJson(
        {
          label: `v11.5-whole-edition-${input.cadence}-${input.regionKey}`,
          tier: "terra",
          reasoningEffort: "low",
          systemPrompt,
          userPrompt,
          temperature: 0.3,
          maxTokens: 3200,
          timeoutMs: 90_000,
        },
        llmWholeEditionOutputSchema,
      );
      totalTokens += response.tokens;
      return data;
    },
  });

  // 4) Build artifact, strip any incomplete statutory ads, verify G07~G10
  const rawArtifact: EditionArtifactV115 = {
    schemaVersion: "cre-edition/11.5",
    draft,
    pack: focusedPack,
    brokerNote: null,
    ads: [],
    sendAt: cutoffIso,
    channel: "web",
    renderHash: computeCanonicalSha256({ draft, packHash: focusedPack.packHash }),
    approvalRef: `v115-live-${input.cadence}-${input.regionKey}-${input.periodKey}`,
    targetEnvironment: "staging",
  };
  const cleaned = stripIncompleteAdsAndReapprove(rawArtifact);
  const finalG16 = evaluateGatesG01ToG06(cleaned.artifact.draft, focusedPack, { sendAt: cutoffIso });
  const g07To10 = evaluateGatesG07ToG10(cleaned.artifact);
  const g11 = evaluateGateG11(cleaned.artifact.draft, focusedPack);
  const status: "verified" | "held" =
    finalG16.status !== "BLOCK" && g07To10.status !== "BLOCK" && g11.status !== "BLOCK"
      ? "verified"
      : "held";

  const editionContentPatch = {
    ...attachV115FieldsToEditionContent({}, cleaned.artifact, focusedPack),
    ...(myMoneyImpact ? { myMoneyImpact } : {}),
  };

  return {
    status,
    artifact: cleaned.artifact,
    pack: focusedPack,
    myMoneyImpact,
    editionContentPatch,
    g01To06: finalG16,
    g07To10,
    g11,
    repaired,
    totalTokens,
    selectedEventCount: ranked.selected.length,
    rejectedEventCount: ranked.rejected.length,
    durationMs: Date.now() - startedAt,
  };
}
