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
import {
  assignCanonicalEventClusters,
  classifyRegionSovereignty,
  craftJudgeOutputSchema,
  evaluateCreArticleEligibility,
  evaluateCreStoryNewsworthiness,
  extractHomeRegionFragments,
  resolveEditionPeriodWindow,
  verifyArticleTemporalAndMacroIntegrity,
  type CraftGateVerdict,
} from "@/domain/editorial";
import { CANONICAL_METRO_REGIONS } from "@/domain/market/region-keys";
import { resolveTxSigunguCode } from "@/domain/trends/tx-ledger";
import { callMagazineJson } from "@/lib/magazine/llm-guard";
import { enrichTopNewsSummaries } from "./article-fact-enricher";
import { allocateEditionsAcrossRegions, type RankedCandidateItem } from "./edition-planner";
import {
  buildFactPackFromRows,
  normalizeV11RegionKey,
  resolveDistrictRegionKey,
  type RawMacroRow,
  type RawNewsRow,
  type RawTransactionRow,
} from "./fact-pack-builder";
import { loadDiverseMacroSnapshot, type LatestFinanceSnapshot } from "./finance-series-loader";
import { evaluateGateG11 } from "./gate-g11-editorial-honesty";
import { evaluateGatesG01ToG06 } from "./gates-g01-g06";
import { evaluateGatesG07ToG10, stripIncompleteAdsAndReapprove } from "./gates-g07-g10";
import { computeCanonicalSha256 } from "./hash";
import { widths } from "./math-and-slots";
import { buildMarketDataStripV12 } from "./market-data-strip";
import { computeMyMoneyImpact, type MyMoneyImpact } from "./my-money-calculator";
import { buildRegionalAnchorFacts } from "./regional-anchor-facts";
import { buildRegionalDataStoryAtoms } from "./story-atoms";
import { rankAndSelectTopics, type TopicCandidate } from "./topic-ranker";
import type { EditionArtifactV115, FactPackV11, FactV11, GateEvaluationReport, PlotV11, SourceV11 } from "./types";
import { attachV115FieldsToEditionContent } from "./v11-ensemble-runner";
import {
  llmWholeEditionOutputSchema,
  pass1TerraFactLockSchema,
  writeWholeEditionV115,
} from "./whole-edition-writer";

export interface SharedV12RegionPrep {
  fullPack: FactPackV11;
  anchors: { sources: SourceV11[]; facts: FactV11[] };
  storyAtoms: { sources: SourceV11[]; facts: FactV11[] };
  plannedItems: RankedCandidateItem[];
  recentUsedEventIds: Set<string>;
}

export interface SharedV12CycleContext {
  cadence: "daily" | "weekly" | "monthly";
  periodKey: string;
  cutoffIso: string;
  floorIso: string;
  period: [string, string];
  filteredNews: RawNewsRow[];
  mergedTxRows: RawTransactionRow[];
  macroSnapshot: LatestFinanceSnapshot;
  myMoneyImpact: MyMoneyImpact | null;
  regionPreps: Map<string, SharedV12RegionPrep>;
  snippetCache: Map<string, string>;
}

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
  /** 크론 등 시간 예산이 있는 호출의 절대 마감 시각(ms). LLM 타임아웃을 남은 예산에 맞춘다. */
  deadlineAtMs?: number;
  /** 8권역 공동 편성(`EditionPlanner`) 및 buyer/owner 단일 스냅샷·원문 보강 캐시 공유 컨텍스트 */
  sharedCycleContext?: SharedV12CycleContext;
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
  craftVerdict?: CraftGateVerdict;
  repaired: boolean;
  totalTokens: number;
  selectedEventCount: number;
  rejectedEventCount: number;
  durationMs: number;
}

function toKstYmd(iso: string): string {
  const ms = Date.parse(iso);
  const safe = Number.isFinite(ms) ? ms : Date.now();
  return new Date(safe + 9 * 3_600_000).toISOString().slice(0, 10);
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function isHighValueCreNews(row: RawNewsRow): boolean {
  return evaluateCreArticleEligibility(row, { requireHighSignal: true }).eligible;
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

function isNonStoryLedgerFact(f: FactV11): boolean {
  const asset = String(f.asset ?? "");
  return (
    f.structure === "macro" ||
    f.status === "cancelled" ||
    asset.startsWith("regional_anchor_") ||
    asset === "story_atom_tx_core" ||
    f.id.startsWith("fact-tx-") ||
    /^ev-(?:tx-|anchor-|story-tx-)/.test(f.eventId)
  );
}

function resolveCandidateSovereigntyWithSoloQuant(f: FactV11, targetNorm: string) {
  if (targetNorm === "all" || targetNorm === "other") {
    return { status: "home" as const, weight: 1.0, hasHomeMention: true, hasAdjacentMention: false };
  }
  const fullText = `${f.place ?? ""} ${f.metric ?? ""}`;
  const base = classifyRegionSovereignty({
    targetRegionKey: targetNorm,
    factRegionKey: f.region,
    text: fullText,
  });
  if (base.status === "home") {
    const firstLine = fullText.split("\n")[0] ?? "";
    if (/(?:서울\s*[·ㆍ,]\s*분당|수도권|전국|\d+대\s*(?:권역|상권))/.test(firstLine)) {
      const homeFrag = extractHomeRegionFragments(targetNorm, fullText, 500);
      if (!/\d+(?:[.,]\d+)?\s*(?:조|억|만|%|%p|평|㎡|건|층)/.test(homeFrag)) {
        return { ...base, status: "national" as const, weight: 0.52 };
      }
    }
  }
  return base;
}

export function buildTopicCandidatesFromPack(pack: FactPackV11, regionKey: string): TopicCandidate[] {
  const cutoffMs = Date.parse(pack.cutoff);
  const targetNorm = normalizeV11RegionKey(regionKey);
  const hasRealJournalismFact = pack.facts.some((f) => {
    if (isNonStoryLedgerFact(f) || String(f.asset ?? "").startsWith("story_atom_")) return false;
    const factNorm = normalizeV11RegionKey(f.region);
    if (targetNorm !== "other" && factNorm === "provincial") return false;
    if (targetNorm !== "all" && targetNorm !== "other") {
      if (factNorm !== "all" && factNorm !== targetNorm) return false;
      const sov = resolveCandidateSovereigntyWithSoloQuant(f, targetNorm);
      if (sov.status === "other") return false;
    }
    return true;
  });

  return pack.facts
    .filter((f) => {
      if (isNonStoryLedgerFact(f)) return false;
      const isStoryAtom = String(f.asset ?? "").startsWith("story_atom_");
      // R6 K8: 적격 취재·공시 기사가 1건 이상 있으면 분기 반복 R-ONE 공실 격차 아톰은 전광판·비교 근거로만 내린다
      if (isStoryAtom && hasRealJournalismFact) return false;
      const factNorm = normalizeV11RegionKey(f.region);
      if (targetNorm !== "other" && factNorm === "provincial") return false;
      if (targetNorm !== "all" && targetNorm !== "other" && !isStoryAtom) {
        if (factNorm !== "all" && factNorm !== targetNorm) return false;
        const sov = resolveCandidateSovereigntyWithSoloQuant(f, targetNorm);
        if (sov.status === "other") return false;
      }
      return true;
    })
    .map((f) => {
      const ageDays = Math.max(0, (cutoffMs - Date.parse(f.firstPublicAt)) / 86_400_000);
      const freshness = Math.max(0.2, Math.min(1, 1 - ageDays / 35));
      const isStoryAtom = String(f.asset ?? "").startsWith("story_atom_");
      const factNorm = normalizeV11RegionKey(f.region);
      const isProvincial = factNorm === "provincial";
      const sov =
        targetNorm !== "all" && targetNorm !== "other" && !isProvincial
          ? resolveCandidateSovereigntyWithSoloQuant(f, targetNorm)
          : null;
      const regionMatch =
        targetNorm !== "all" && factNorm === targetNorm
          ? sov
            ? sov.status === "home"
              ? 1.0
              : sov.status === "adjacent"
                ? 0.58
                : 0.52
            : 1.0
          : isProvincial && targetNorm !== "all"
            ? 0.15
            : targetNorm === "all" && factNorm === "all"
              ? 0.85
              : factNorm === "all"
                ? 0.68
                : 0.35;
      const inferredChannel: TopicCandidate["channel"] =
        f.asset === "story_atom_rone_spread" || f.structure === "lease"
          ? "commercial_trend"
          : f.structure === "financing"
            ? "economy_finance"
            : /(금리|국고채|은행채|대출|한국은행|일본은행|채권|리츠|PF|회사채|금융)/.test(f.metric)
              ? "economy_finance"
              : /(종부세|별도합산|상속|증여|감정평가|세법|세무|분납|세수)/.test(f.metric)
                ? "tax_wealth"
                : /(호텔|상권|백화점|서촌|한옥|공실|임대|리테일)/.test(f.metric)
                  ? "commercial_trend"
                  : "real_estate";
      const bodyLen = String(f.metric ?? "").length;
      const bodyDensityBoost = bodyLen >= 800 ? 0.04 : bodyLen >= 450 ? 0.02 : 0;
      const hasConcreteNews = /(\d+%|조|억|bp|기준금리|공실률|유찰|객실료|인상|매입|매각|신사옥|착공|심의|공시)/.test(f.metric);
      const isSecondary = !isStoryAtom && SECONDARY_INDIRECT_CRE_RE.test(f.metric);
      const firstLineMetric = String(f.metric ?? "").split("\n")[0] ?? "";
      const isSingleStoreOrTowerPr =
        !isStoryAtom &&
        !/(?:매각|매입|인수|낙찰|유찰|수정가결|종상향|지구단위)/.test(firstLineMetric) &&
        /(?:AK플라자|롯데월드타워|백화점|아울렛|쇼핑몰|굿즈\s*특화|무신사|이구홈|올리브영|킥스|전문매장|플래그십|1호점|편집숍|팝업\s*스토어)/.test(
          firstLineMetric,
        );

      let decisionImpact = isStoryAtom
        ? 0.78
        : Math.min(
            0.99,
            (hasConcreteNews ? (regionMatch >= 1.0 ? 0.96 : 0.90) : regionMatch >= 1.0 ? 0.86 : 0.76) +
              bodyDensityBoost -
              (isSingleStoreOrTowerPr ? 0.24 : 0),
          );
      let expectationGap = isStoryAtom
        ? 0.74
        : (hasConcreteNews ? 0.90 : 0.74) - (isSingleStoreOrTowerPr ? 0.20 : 0);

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
        freshness: isStoryAtom ? Math.max(0.65, freshness) : freshness,
        evidenceQuality: isStoryAtom ? 0.88 : bodyLen >= 700 ? 0.97 : f.sourceIds.length > 0 ? 0.93 : 0.5,
        novelty: isStoryAtom ? 0.55 : Math.max(0.55, freshness),
        visualValue: 0.80,
        semanticTopicKey: `${inferredChannel}:${f.region}`,
      } satisfies TopicCandidate;
    });
}

function isRegionalMatch(cand: TopicCandidate, targetNorm: string): boolean {
  const fn = normalizeV11RegionKey(cand.leadFact.region);
  if (targetNorm === "all" || targetNorm === "other") return fn !== "provincial";
  return fn === targetNorm;
}

function isHomeSovereignTopic(cand: TopicCandidate, targetNorm: string): boolean {
  if (targetNorm === "all" || targetNorm === "other") return isRegionalMatch(cand, targetNorm);
  if (!isRegionalMatch(cand, targetNorm)) return false;
  if (String(cand.leadFact.asset ?? "").startsWith("story_atom_")) return true;
  return (
    classifyRegionSovereignty({
      targetRegionKey: targetNorm,
      factRegionKey: cand.leadFact.region,
      text: `${cand.leadFact.place ?? ""} ${cand.leadFact.metric ?? ""}`,
    }).status === "home"
  );
}

/**
 * News-First 3주기 편집 데스크 편성기 (v11.5 Journalism Overhaul):
 *  - daily (3장): 실제 CRE 뉴스·공시·정책 2~3장 + 변동 트리거(`lead`) 충족 시에만 데이터 브리핑 최대 1장
 *  - weekly (4장): 실제 CRE 뉴스·대형 거래·개발/리츠/정책 3장 + 권역 데이터 브리핑 최대 1장
 *  - monthly (4장): 월간 핵심 CRE 사건·정책 2~3장 + 차트 연동 데이터 카드 1~2장
 *  - 공공통계 앵커는 평상시 단독 카드 자리를 뺏지 않고 supportingContext 비교 근거로 내려간다.
 *  - 수도권 7대 권역에서는 비-수도권(provincial) 기사를 절대 채택하지 않는다(저뉴스 시에만 권역 앵커로 방어).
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

  const isProvCand = (c: (typeof rankedSelected)[number]): boolean =>
    normalizeV11RegionKey(c.leadFact.region) === "provincial";
  const isStoryAtomCand = (c: (typeof rankedSelected)[number]): boolean =>
    String(c.leadFact.asset ?? "").startsWith("story_atom_");
  // R6: 비기사 원장 행(regional_anchor_*, ev-tx-*, story_atom_tx_core)은 스토리 카드에서 완전 배제하고 전광판으로 분리한다.
  const isNewsCand = (c: (typeof rankedSelected)[number]): boolean =>
    !isNonStoryLedgerFact(c.leadFact) &&
    !isStoryAtomCand(c) &&
    !(targetNorm !== "other" && isProvCand(c));

  const takeFirst = (
    predicate: (c: (typeof rankedSelected)[number]) => boolean,
  ): boolean => {
    const pick = rankedSelected.find((c) => !usedEventIds.has(c.eventId) && predicate(c));
    if (!pick) return false;
    chosen.push(pick);
    usedEventIds.add(pick.eventId);
    return true;
  };

  // Slot 1: 본권역(home) 취재·공시 기사 최우선 -> 인접 로컬 -> 전국 공통
  takeFirst((c) => isNewsCand(c) && isHomeSovereignTopic(c, targetNorm)) ||
    takeFirst((c) => isNewsCand(c) && isRegionalMatch(c, targetNorm)) ||
    takeFirst((c) => isNewsCand(c) && c.channel === "real_estate") ||
    takeFirst((c) => isNewsCand(c));

  // Slot 2..target: 검증된 스토리 수만큼만 정직하게 편성 (비기사 원장 행으로 장수 억지 채우기 영구 폐지)
  while (chosen.length < target) {
    const added =
      takeFirst((c) => isNewsCand(c) && isHomeSovereignTopic(c, targetNorm) && !chosen.some((x) => x.channel === c.channel)) ||
      takeFirst((c) => isNewsCand(c) && isHomeSovereignTopic(c, targetNorm)) ||
      takeFirst((c) => isNewsCand(c) && isRegionalMatch(c, targetNorm) && !chosen.some((x) => x.channel === c.channel)) ||
      takeFirst((c) => isNewsCand(c) && !chosen.some((x) => x.channel === c.channel)) ||
      takeFirst((c) => isNewsCand(c));
    if (!added) break;
  }

  // 적격 취재 기사가 0건인 극저뉴스 상황에서만 R-ONE 5%p+ 세부 상권 공실 격차 아톰 1장을 비상 허용
  if (chosen.length === 0) {
    takeFirst((c) => isStoryAtomCand(c) && !(targetNorm !== "other" && isProvCand(c)));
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
  excludeCurrentPeriodKey?: string,
): Promise<Set<string>> {
  const out = new Set<string>();
  // 각 주기(일간/주간/월간) 구독자는 해당 주기만 받아보므로 동일 주기 과거 호와만 중복 배제(현재 period_key 자기 자신은 제외하여 재발행 시 1면 대표 기사가 누락되지 않게 보호)
  const sourceCadences = [cadence];
  const lookbackDays = cadence === "daily" ? 5 : cadence === "weekly" ? 14 : 30;
  const sinceIso = new Date(Date.now() - lookbackDays * 86_400_000).toISOString();
  try {
    let q = supabase
      .from("newsletter_master_ensembles")
      .select("unit_issues_snapshot")
      .in("cadence", sourceCadences)
      .eq("region_key", regionKey)
      .eq("quality_status", "verified")
      .gte("verified_at", sinceIso);
    if (excludeCurrentPeriodKey) {
      q = q.neq("period_key", excludeCurrentPeriodKey);
    }
    const { data } = await q.limit(24);
    for (const row of data ?? []) {
      const issues = Array.isArray((row as { unit_issues_snapshot?: unknown }).unit_issues_snapshot)
        ? ((row as { unit_issues_snapshot: Array<{ eventClusterId?: unknown }> }).unit_issues_snapshot)
        : [];
      for (const iss of issues) {
        const eid = String(iss?.eventClusterId ?? "").trim();
        // Cooldown applies to BOTH external news clusters AND repeated ev-anchor-* stats
        if (eid) out.add(eid);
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
  // Chart 1: Real 6-month commercial whole-building tx counts (0-origin widths, NEVER silently substitute Seoul-wide rows for a sub-region!)
  const targetNorm = normalizeV11RegionKey(regionKey);
  const isSubRegion =
    targetNorm !== "all" && targetNorm !== "other" && Boolean(REGION_CHART_LABEL_MAP[targetNorm]);
  const wholeBuildingTx = txRows.filter((r) => {
    if (r.cdeal_type === "O" || (r.cdeal_type && String(r.cdeal_type).trim() !== "")) return false;
    if (r.share_dealing_type && /지분/.test(String(r.share_dealing_type))) return false;
    if (/집합|구분|오피스텔|아파트/.test(`${r.usage_type ?? ""} ${r.building_type ?? ""}`)) return false;
    return true;
  });
  const scopedTx = isSubRegion
    ? wholeBuildingTx.filter((r) => {
        const resolvedSigungu = resolveTxSigunguCode({
          sigungu_code: r.sigungu_code,
          district: r.district,
        });
        return resolveDistrictRegionKey(r.district, resolvedSigungu || r.sigungu_code, "other") === targetNorm;
      })
    : wholeBuildingTx;
  // 헌법 §5: 표본이 적다고 타 권역(서울 전체) 수치로 몰래 갈아끼우지 않고 해당 권역 통건물만 정직하게 집계
  const sourceTx = isSubRegion ? scopedTx : wholeBuildingTx;
  const scopeTitle = isSubRegion ? REGION_CHART_LABEL_MAP[targetNorm] : "서울 전체";
  const countByYm = new Map<string, number>();
  for (const r of sourceTx) {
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

/**
 * 8권역 공동 편성(`EditionPlanner`) 및 `buyer`/`owner` 공통 DB 스냅샷·원문 보강 캐시를 한 번에 준비한다.
 * - `periodKey` 기반 하드 시점 경계(`floorIso ~ cutoffIso`) 적용 (2026-11 월간호에 12월 기사·지표 유입 원천 차단)
 * - `verifyArticleTemporalAndMacroIntegrity`로 과거 금리 회고 및 현행 기준금리 불일치 기사 차단
 * - `assignCanonicalEventClusters`로 분열된 언론 기사 클러스터 병합
 * - `buildRegionalDataStoryAtoms`로 권역별 R-ONE `>= 5%p` 공실 격차 및 확정 30일 30억~300억 실거래 스토리 후보 주입
 * - `allocateEditionsAcrossRegions`로 전국 공통 거시 기사의 전 권역 도배 차단 (`<= 2` 권역, 리드 `<= 1` 권역)
 */
export async function prepareSharedV12CycleContext(input: {
  supabase: SupabaseClient;
  cadence: "daily" | "weekly" | "monthly";
  periodKey: string;
  cutoffIso?: string;
  regionKeys?: readonly string[];
  /** 재생성 시 기존 같은 periodKey 발행본과의 자기 배제를 피하고 싶을 때 true */
  ignoreCurrentPeriodHistory?: boolean;
}): Promise<SharedV12CycleContext> {
  const periodWindow = resolveEditionPeriodWindow(input.cadence, input.periodKey, input.cutoffIso);
  const cutoffIso = input.cutoffIso ?? periodWindow.cutoffIso;
  const floorIso = periodWindow.floorIso;
  const period: [string, string] = [periodWindow.periodStartYmd, periodWindow.periodEndYmd];
  const cutoffYmd = toKstYmd(cutoffIso);
  const txFloorYmd = shiftYmd(cutoffYmd, -195); // 최근 6개월+ 통건물 차트 및 확정 창 전수 커버

  const [newsRes, txRes, macroSnapshot] = await Promise.all([
    input.supabase
      .from("external_news")
      .select("id, title, summary, content, url, source, published_at, created_at, regions, event_cluster_id, channel")
      .lte("published_at", cutoffIso)
      .gte("published_at", floorIso)
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(500),
    input.supabase
      .from("external_transactions")
      .select("id, district, dong, address, transaction_price, building_area, land_area, transaction_date, usage_type, building_type, cdeal_type, share_dealing_type, is_provisional, sigungu_code")
      .lte("transaction_date", cutoffYmd)
      .gte("transaction_date", txFloorYmd)
      .order("transaction_date", { ascending: false })
      .limit(2500),
    loadDiverseMacroSnapshot(input.supabase, { maxPeriodYmd: cutoffYmd }),
  ]);

  if (newsRes.error) throw new Error(`external_news load failed: ${newsRes.error.message}`);
  if (txRes.error) throw new Error(`external_transactions load failed: ${txRes.error.message}`);

  const latestBokBaseRatePct = macroSnapshot.baseRate?.value ?? null;
  // R6: 수집 시점 external_news.content에 적재된 1,500~2,400자 장문 본문을 summary로 즉시 승격하고, news.google.com 불투명 65자 스텁을 제거한다.
  const hydratedNewsRows: RawNewsRow[] = ((newsRes.data ?? []) as RawNewsRow[]).map((r) => {
    const contentText = String(r.content ?? "").replace(/\s+/g, " ").trim();
    const summaryText = String(r.summary ?? "").replace(/\s+/g, " ").trim();
    return contentText.length > summaryText.length
      ? { ...r, summary: contentText, content: contentText }
      : r;
  });
  const eligibleNews = hydratedNewsRows.filter(
    (r) =>
      !(String(r.url ?? "").includes("news.google.com") && String(r.summary ?? "").length < 450) &&
      isHighValueCreNews(r) &&
      verifyArticleTemporalAndMacroIntegrity(r, {
        floorIso,
        cutoffIso,
        latestBokBaseRatePct,
      }).ok,
  );
  // 장문 본문 직수집이 완료된 기사가 충분히 있으면 400자 미만 단신 스텁을 스토리 후보에서 배제한다 (R6 K3)
  const fullBodyStoryNews = eligibleNews.filter(
    (r) => evaluateCreStoryNewsworthiness(r, { minStoryChars: 400 }).isStoryEligible,
  );
  const candidateNewsForClustering =
    fullBodyStoryNews.length >= 12 ? fullBodyStoryNews : eligibleNews;
  const rawClusteredNews = assignCanonicalEventClusters(candidateNewsForClustering) as RawNewsRow[];
  const preSnippetCache = new Map<string, string>();
  for (const r of rawClusteredNews) {
    const existingBody = String(r.content ?? r.summary ?? "").replace(/\s+/g, " ").trim();
    if (r.id !== undefined && existingBody.length >= 450) {
      preSnippetCache.set(`fact-news-${String(r.id)}`, existingBody.slice(0, 2300));
    }
  }
  const newlyEnrichedMap = await enrichTopNewsSummaries(rawClusteredNews, {
    maxFetch: 28,
    timeoutMs: 4500,
    maxChars: 2300,
  });
  for (const [k, v] of newlyEnrichedMap.entries()) {
    const prev = preSnippetCache.get(k) ?? "";
    if (v.length > prev.length) preSnippetCache.set(k, v);
  }
  const clusteredNews: RawNewsRow[] = rawClusteredNews.map((r) => {
    const enr = preSnippetCache.get(`fact-news-${String(r.id ?? "")}`);
    if (enr && enr.length > String(r.summary ?? "").length) {
      return { ...r, summary: enr, content: enr };
    }
    return r;
  });
  const mergedTxRows = (txRes.data ?? []) as RawTransactionRow[];
  const macroRows: RawMacroRow[] = macroSnapshot.rows;
  const macroHistoryRows: RawMacroRow[] = macroSnapshot.historyRows ?? macroRows;

  const myMoneyRatePct = macroSnapshot.corpLoanRate?.value ?? null;
  const myMoneyImpact: MyMoneyImpact | null =
    myMoneyRatePct !== null && Number.isFinite(myMoneyRatePct)
      ? computeMyMoneyImpact({
          annualRatePct: myMoneyRatePct,
          ltvRatio: 0.6,
          rtiTarget: 1.5,
        })
      : null;

  // 항상 8개 정본 권역 전체를 기준으로 공동 편성해 부분 크론 슬롯에서도 전국 거시 기사 독점을 일관되게 방지
  const planningRegions = Array.from(
    new Set([...CANONICAL_METRO_REGIONS, ...(input.regionKeys ?? [])]),
  );

  const recentEntries = await Promise.all(
    planningRegions.map(async (rk) => {
      const used = input.ignoreCurrentPeriodHistory
        ? new Set<string>()
        : await loadRecentUsedEventIdsForCadence(input.supabase, input.cadence, rk, input.periodKey);
      return [rk, used] as const;
    }),
  );
  const recentUsedByRegion: Record<string, ReadonlySet<string>> = Object.fromEntries(recentEntries);

  const rawPreps = new Map<
    string,
    Omit<SharedV12RegionPrep, "plannedItems"> & { rankedSelected: RankedCandidateItem[] }
  >();
  const candidatesByRegion: Record<string, RankedCandidateItem[]> = {};

  for (const rk of planningRegions) {
    const anchors = buildRegionalAnchorFacts({
      regionKey: rk,
      cadence: input.cadence,
      cutoffIso,
      txRows: mergedTxRows,
      macroRows: macroHistoryRows,
      myMoneyImpact,
    });
    const storyAtoms = buildRegionalDataStoryAtoms({
      regionKey: rk,
      cutoffIso,
      txRows: mergedTxRows,
      macroRows: macroHistoryRows,
    });
    const fullPack = buildFactPackFromRows({
      id: `pack-v12-live-${input.cadence}-${rk}-${input.periodKey}`,
      mode: "live",
      cutoffIso,
      region: rk,
      newsRows: clusteredNews,
      txRows: mergedTxRows,
      macroRows,
      extraSources: [...anchors.sources, ...storyAtoms.sources],
      extraFacts: [...anchors.facts, ...storyAtoms.facts],
    });
    const recentSet = recentUsedByRegion[rk] ?? new Set<string>();
    const candidates = buildTopicCandidatesFromPack(fullPack, rk);
    const ranked = rankAndSelectTopics(candidates, {
      targetCount: 48,
      recentSentEventIds: recentSet,
    });
    const freshOnly = ranked.selected.filter((s) => !recentSet.has(s.eventId));
    const effectivePool = freshOnly.length > 0 ? freshOnly : ranked.selected;
    candidatesByRegion[rk] = effectivePool;
    rawPreps.set(rk, {
      fullPack,
      anchors,
      storyAtoms,
      recentUsedEventIds: new Set(recentSet),
      rankedSelected: effectivePool,
    });
  }

  const { planByRegion } = allocateEditionsAcrossRegions({
    cadence: input.cadence,
    candidatesByRegion,
    recentUsedByRegion,
    maxRegionsPerNationalEvent: 2,
  });

  const regionPreps = new Map<string, SharedV12RegionPrep>();
  for (const [rk, prep] of rawPreps.entries()) {
    const planned = planByRegion[rk] ?? [];
    const fallbackIfEmpty =
      planned.length > 0
        ? planned
        : selectCadenceBlueprintFacts(prep.rankedSelected, input.cadence, rk);
    regionPreps.set(rk, {
      fullPack: prep.fullPack,
      anchors: prep.anchors,
      storyAtoms: prep.storyAtoms,
      plannedItems: fallbackIfEmpty,
      recentUsedEventIds: prep.recentUsedEventIds,
    });
  }

  return {
    cadence: input.cadence,
    periodKey: input.periodKey,
    cutoffIso,
    floorIso,
    period,
    filteredNews: clusteredNews,
    mergedTxRows,
    macroSnapshot,
    myMoneyImpact,
    regionPreps,
    snippetCache: preSnippetCache,
  };
}

export async function runV11LiveEditionGeneration(
  input: RunV11LiveEditionInput,
): Promise<RunV11LiveEditionResult> {
  const startedAt = Date.now();
  const shared =
    input.sharedCycleContext ??
    (await prepareSharedV12CycleContext({
      supabase: input.supabase,
      cadence: input.cadence,
      periodKey: input.periodKey,
      cutoffIso: input.cutoffIso,
      regionKeys: [input.regionKey],
    }));

  const cutoffIso = shared.cutoffIso;
  const period = shared.period;
  const targetCardCount = input.cadence === "daily" ? 3 : 4;
  const filteredNews = shared.filteredNews;
  const mergedTxRows = shared.mergedTxRows;
  const macroSnapshot = shared.macroSnapshot;
  const macroRows: RawMacroRow[] = macroSnapshot.rows;
  const myMoneyImpact = shared.myMoneyImpact;

  const prep = shared.regionPreps.get(input.regionKey);
  const anchors =
    prep?.anchors ??
    buildRegionalAnchorFacts({
      regionKey: input.regionKey,
      cadence: input.cadence,
      cutoffIso,
      txRows: mergedTxRows,
      macroRows: macroSnapshot.historyRows ?? macroRows,
      myMoneyImpact,
    });
  const storyAtoms =
    prep?.storyAtoms ??
    buildRegionalDataStoryAtoms({
      regionKey: input.regionKey,
      cutoffIso,
      txRows: mergedTxRows,
      macroRows: macroSnapshot.historyRows ?? macroRows,
    });
  const fullPack =
    prep?.fullPack ??
    buildFactPackFromRows({
      id: `pack-v12-live-${input.cadence}-${input.regionKey}-${input.periodKey}`,
      mode: "live",
      cutoffIso,
      region: input.regionKey,
      newsRows: filteredNews,
      txRows: mergedTxRows,
      macroRows,
      extraSources: [...anchors.sources, ...storyAtoms.sources],
      extraFacts: [...anchors.facts, ...storyAtoms.facts],
    });

  // 2) 8권역 공동 편성 결과(`prep.plannedItems`) 우선 사용, 명시적 excludeEventIds 지정 시에만 개별 재선별
  let balanced: RankedCandidateItem[];
  let selectedPoolCount = 0;
  let rejectedPoolCount = 0;
  if (prep && !input.excludeEventIds) {
    balanced = prep.plannedItems;
    selectedPoolCount = balanced.length;
  } else {
    const autoExcludeIds =
      input.excludeEventIds ??
      prep?.recentUsedEventIds ??
      (await loadRecentUsedEventIdsForCadence(
        input.supabase,
        input.cadence,
        input.regionKey,
        input.periodKey,
      ));
    const candidates = buildTopicCandidatesFromPack(fullPack, input.regionKey);
    const ranked = rankAndSelectTopics(candidates, {
      targetCount: Math.max(targetCardCount * 10, 40),
      recentSentEventIds: autoExcludeIds,
    });
    selectedPoolCount = ranked.selected.length;
    rejectedPoolCount = ranked.rejected.length;
    const freshRanked = ranked.selected.filter((s) => !autoExcludeIds.has(s.eventId));
    // 재합류 버그 수정: 신규 후보가 1건 이상 있으면 기노출 사건을 절대 다시 섞지 않는다
    const candidatePool = freshRanked.length > 0 ? freshRanked : ranked.selected;
    balanced = selectCadenceBlueprintFacts(candidatePool, input.cadence, input.regionKey);
  }
  const selectedEventIds = new Set(balanced.map((s) => s.eventId));
  const focusedFacts = fullPack.facts.filter((f) => selectedEventIds.has(f.eventId));
  // Keep regional public-data anchors & non-selected R-ONE spreads available ONLY as comparative benchmark context
  const supportingAnchorFacts = [...anchors.facts, ...storyAtoms.facts]
    .filter((f) => !selectedEventIds.has(f.eventId))
    .slice(0, 6)
    .map((f) => ({ ...f, comparisonMode: "context" as const }));
  // Include diverse macro facts as context (KTB 3Y daily, base rate, corp loan) without crowding out lead cards
  const preferredMacroCodes = new Set(["BOK_KTB_3Y_DAILY", "BOK_CORP_BOND_AA3Y_DAILY", "BOK_BASE_RATE", "BOK_CORP_LOAN_NEW"]);
  const contextMacroFacts = fullPack.facts
    .filter((f) => f.structure === "macro" && f.seriesId && preferredMacroCodes.has(f.seriesId))
    .slice(0, 4);
  const combinedFacts = [...focusedFacts, ...supportingAnchorFacts, ...contextMacroFacts];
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

  // Build real 0-origin monthly charts for monthly editions (passing cutoff-bounded macro history & full 6m TX)
  const monthlyCharts: PlotV11[] =
    input.cadence === "monthly"
      ? buildMonthlyChartsFromRows(mergedTxRows, macroSnapshot.historyRows ?? macroRows, input.regionKey)
      : [];

  // Enrich news summaries with multi-hop SSRF-safe full-article extraction + shared snippetCache across buyer/owner
  const selectedNewsRows = filteredNews.filter((r) =>
    selectedEventIds.has(String(r.event_cluster_id || `ev-news-${r.id}`)),
  );
  const uncachedNewsRows = selectedNewsRows.filter(
    (r) => !shared.snippetCache.has(`fact-news-${String(r.id)}`),
  );
  if (uncachedNewsRows.length > 0) {
    const newlyFetched = await enrichTopNewsSummaries(uncachedNewsRows, {
      maxFetch: 10,
      timeoutMs: 4200,
      maxChars: 2000,
    });
    for (const [k, v] of newlyFetched.entries()) {
      shared.snippetCache.set(k, v);
    }
  }
  const clusterSnippets = new Map<string, string[]>();
  for (const r of selectedNewsRows) {
    const idKey = `fact-news-${String(r.id)}`;
    const clusterKey = String(r.event_cluster_id || `ev-news-${r.id}`);
    const body =
      shared.snippetCache.get(idKey) ??
      String(r.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 1800);
    if (!body) continue;
    const list = clusterSnippets.get(clusterKey) ?? [];
    if (!list.some((existing) => existing.includes(body.slice(0, 45)))) {
      list.push(body);
    }
    clusterSnippets.set(clusterKey, list);
  }
  const enrichedFacts = combinedFacts.map((f) => {
    const idKey = f.id;
    const directSnippet = shared.snippetCache.get(idKey);
    const siblings = clusterSnippets.get(f.eventId) ?? [];
    const rawDossier = (siblings.length > 0 ? siblings.join(" / ") : directSnippet ?? "").slice(0, 1500).trim();
    if (rawDossier.length >= 60) {
      const baseTitleOnly = String(f.metric ?? "").split("\n")[0]?.trim() || f.metric;
      const homeFrag = extractHomeRegionFragments(input.regionKey, rawDossier, 380);
      const homeLine =
        homeFrag && homeFrag.length < rawDossier.length - 40
          ? `\n${homeFrag}`
          : "";
      // R6 Toxin-1 제거: '[본권역 핵심 발췌]' / '[원문 취재 요지]' 내부 라벨을 붙이지 않아 모델이 '제시된 발췌'를 에코하는 현상을 원천 차단
      return { ...f, metric: `${baseTitleOnly}${homeLine}\n${rawDossier}` };
    }
    return f;
  });

  // 3-LLM 합의 UP-04: 본문 보강 완료 후 단일 canonicalPack과 packHash를 확정해 Writer와 G01~G12 전 게이트에 동일하게 적용
  const canonicalPackBase = { ...focusedPackBase, facts: enrichedFacts };
  const canonicalPack: FactPackV11 = {
    ...canonicalPackBase,
    packHash: computeCanonicalSha256(canonicalPackBase),
  };

  // 3) 3-LLM 3/3 합의 2-Pass Architecture:
  //    Pass 1 (`terra`, temp 0) Money-Causality & Sovereignty Lock
  //    -> Pass 2 (`sol` / `gpt-6.2-sol`, temp 0.5) Chief Editor Desk Writing
  //    -> Non-Compensatory Craft 4.0 Judge (`sol`, temp 0) + 1-Shot Span Repair
  let totalTokens = 0;
  const remainingMs = () =>
    input.deadlineAtMs ? input.deadlineAtMs - Date.now() - 3_000 : 180_000;

  const { draft, gateReport: g01To06, craftVerdict, repaired } = await writeWholeEditionV115({
    cadence: input.cadence,
    audience: input.audience,
    tone: input.tone,
    marketTemp: input.marketTemp,
    voicePreset: input.voicePreset,
    region: input.regionKey,
    period,
    pack: canonicalPack,
    charts: monthlyCharts,
    myMoneySummary: myMoneyImpact?.summaryLine,
    factLockLlmCall: async ({ systemPrompt, userPrompt }) => {
      const budget = Math.min(35_000, remainingMs());
      if (budget < 15_000) return null;
      const { data, response } = await callMagazineJson(
        {
          label: `v12.1-pass1-lock-${input.cadence}-${input.regionKey}`,
          tier: "terra",
          reasoningEffort: "low",
          systemPrompt,
          userPrompt,
          temperature: 0,
          maxTokens: 2200,
          timeoutMs: budget,
        },
        pass1TerraFactLockSchema,
      );
      totalTokens += response.tokens;
      return data;
    },
    llmCall: async ({ systemPrompt, userPrompt }) => {
      const DEFAULT_TIMEOUT_MS = 140_000;
      const timeoutMs = Math.min(DEFAULT_TIMEOUT_MS, remainingMs());
      if (timeoutMs < 20_000) {
        throw new Error("TIME_BUDGET_EXHAUSTED: 남은 시간 예산이 부족해 LLM 호출을 건너뜁니다.");
      }
      const { data, response } = await callMagazineJson(
        {
          label: `v12.1-pass2-sol-editor-${input.cadence}-${input.regionKey}`,
          tier: "sol",
          reasoningEffort: "medium",
          systemPrompt,
          userPrompt,
          temperature: 0.5,
          maxTokens: 4800,
          timeoutMs,
        },
        llmWholeEditionOutputSchema,
      );
      totalTokens += response.tokens;
      return data;
    },
    craftJudgeLlmCall: async ({ systemPrompt, userPrompt }) => {
      const budget = Math.min(45_000, remainingMs());
      if (budget < 18_000) return null;
      const { data, response } = await callMagazineJson(
        {
          label: `v12.1-craft-judge-${input.cadence}-${input.regionKey}`,
          tier: "sol",
          reasoningEffort: "low",
          systemPrompt,
          userPrompt,
          temperature: 0,
          maxTokens: 1800,
          timeoutMs: budget,
        },
        craftJudgeOutputSchema,
      );
      totalTokens += response.tokens;
      return data;
    },
  });

  // 4) Attach server-owned MarketDataStripV12, build artifact, strip incomplete statutory ads, verify G01~G12
  const marketDataStrip = buildMarketDataStripV12({
    regionKey: input.regionKey,
    cutoffIso,
    txRows: mergedTxRows,
    macroRows: macroSnapshot.historyRows ?? macroRows,
    myMoneyImpact,
  });
  const draftWithStrip = marketDataStrip ? { ...draft, marketDataStrip } : draft;

  const rawArtifact: EditionArtifactV115 = {
    schemaVersion: "cre-edition/11.5",
    draft: draftWithStrip,
    pack: canonicalPack,
    brokerNote: null,
    ads: [],
    sendAt: cutoffIso,
    channel: "web",
    renderHash: computeCanonicalSha256({ draft: draftWithStrip, packHash: canonicalPack.packHash }),
    approvalRef: `v12-live-${input.cadence}-${input.regionKey}-${input.periodKey}`,
    targetEnvironment: "staging",
  };
  const cleaned = stripIncompleteAdsAndReapprove(rawArtifact);
  const finalG16 = evaluateGatesG01ToG06(cleaned.artifact.draft, canonicalPack, { sendAt: cutoffIso });
  const g07To10 = evaluateGatesG07ToG10(cleaned.artifact);
  const g11 = evaluateGateG11(cleaned.artifact.draft, canonicalPack);
  const deterministicCraftPassed =
    !craftVerdict ||
    craftVerdict.defects.every((d) => d.code.startsWith("JUDGE_") || d.code === "CRAFT_JUDGE_UNAVAILABLE");
  const status: "verified" | "held" =
    finalG16.status !== "BLOCK" &&
    g07To10.status !== "BLOCK" &&
    g11.status !== "BLOCK" &&
    deterministicCraftPassed
      ? "verified"
      : "held";

  const editionContentPatch = {
    ...attachV115FieldsToEditionContent({}, cleaned.artifact, canonicalPack),
    ...(myMoneyImpact ? { myMoneyImpact } : {}),
  };

  return {
    status,
    artifact: cleaned.artifact,
    pack: canonicalPack,
    myMoneyImpact,
    editionContentPatch,
    g01To06: finalG16,
    g07To10,
    g11,
    craftVerdict,
    repaired,
    totalTokens,
    selectedEventCount: selectedPoolCount,
    rejectedEventCount: rejectedPoolCount,
    durationMs: Date.now() - startedAt,
  };
}
