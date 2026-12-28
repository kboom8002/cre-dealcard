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
import {
  classifyClusterCopyrightClearance,
  formatClusterFactDossierForV11,
  synthesizeEventDossiers,
} from "@/domain/magazine/event-dossier";
import {
  classifyNewsLicenseKind,
  extractStructuredFactAtoms,
  type ClusterSourceEntry,
  type StructuredFactAtoms,
} from "@/domain/magazine/fact-atoms";
import type { NewsPoolItem, SpecificNewsChannelId } from "@/domain/magazine/news-channels";
import { resolveTxSigunguCode } from "@/domain/trends/tx-ledger";
import { callMagazineJson } from "@/lib/magazine/llm-guard";
import {
  enrichTopNewsSummaries,
  isAllowedFullBodyFetchUrl,
} from "./article-fact-enricher";
import { hydrateClusterWithPrimaryLedgers } from "./cluster-ledger-hydrator";
import { allocateEditionsAcrossRegions, type RankedCandidateItem } from "./edition-planner";
import {
  buildFactPackFromRows,
  normalizeKoreanPublisherDisplay,
  normalizeV11RegionKey,
  resolveDistrictRegionKey,
  resolveNewsFactRegion,
  type RawMacroRow,
  type RawNewsRow,
  type RawTransactionRow,
} from "./fact-pack-builder";
import { loadDiverseMacroSnapshot, type LatestFinanceSnapshot } from "./finance-series-loader";
import { evaluateGateG11 } from "./gate-g11-editorial-honesty";
import {
  evaluateGateG13CopyrightFirewall,
  type RawPublisherSnippetForG13,
} from "./gate-g13-copyright-firewall";
import { evaluateGatesG01ToG06 } from "./gates-g01-g06";
import { evaluateGatesG07ToG10, stripIncompleteAdsAndReapprove } from "./gates-g07-g10";
import { computeCanonicalSha256 } from "./hash";
import { widths } from "./math-and-slots";
import { buildMarketDataStripV12 } from "./market-data-strip";
import { computeMyMoneyImpact, type MyMoneyImpact } from "./my-money-calculator";
import { buildRegionalAnchorFacts } from "./regional-anchor-facts";
import { buildRegionalDataStoryAtoms } from "./story-atoms";
import { rankAndSelectTopics, type TopicCandidate } from "./topic-ranker";
import type {
  EditionArtifactV115,
  FactPackV11,
  FactV11,
  GateEvaluationReport,
  OutlinkHeadlineV115,
  PlotV11,
  SourceV11,
} from "./types";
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
  rawPublisherSnippets: RawPublisherSnippetForG13[];
  outlinkHeadlinesPool: OutlinkHeadlineV115[];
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
  g13?: GateEvaluationReport;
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
      text: `${scopeTitle} 월별 통건물 실거래 건수`,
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
    title: { text: "기업 대출금리와 기준금리", slots: [], claims: [] },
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

  const loadNewsWithFallback = async () => {
    const full = await input.supabase
      .from("external_news")
      .select(
        "id, title, summary, content, url, source, published_at, created_at, regions, event_cluster_id, channel, license_kind, coverage_count, fact_atoms, cluster_sources",
      )
      .lte("published_at", cutoffIso)
      .gte("published_at", floorIso)
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(500);
    if (!full.error) return full;
    return input.supabase
      .from("external_news")
      .select(
        "id, title, summary, content, url, source, published_at, created_at, regions, event_cluster_id, channel",
      )
      .lte("published_at", cutoffIso)
      .gte("published_at", floorIso)
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(500);
  };

  const [newsRes, txRes, macroSnapshot] = await Promise.all([
    loadNewsWithFallback(),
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
  // V-CR-01 / V-CR-02: 공공누리 1유형(KOGL-1)·법정 공시 행만 본문(content)을 허용하며, 민간 기사는 content를 절대 읽지 않고 단문 공식 메타만 사용한다.
  const sanitizedNewsRows: RawNewsRow[] = ((newsRes.data ?? []) as RawNewsRow[]).map((r) => {
    const urlStr = String(r.url ?? "").trim();
    const inferredLicense = classifyNewsLicenseKind({
      source: r.source,
      url: urlStr,
      title: r.title,
      summary: r.summary,
      explicitLicenseKind: r.license_kind,
    });
    const isOfficial =
      inferredLicense === "gov_notice_fact" ||
      inferredLicense === "public_stat_open" ||
      isAllowedFullBodyFetchUrl(urlStr);
    const contentText = isOfficial ? String(r.content ?? "").replace(/\s+/g, " ").trim() : "";
    const summaryText = String(r.summary ?? "").replace(/\s+/g, " ").trim();
    return {
      ...r,
      license_kind: inferredLicense,
      content: isOfficial && contentText ? contentText : null,
      summary: isOfficial && contentText.length > summaryText.length ? contentText : summaryText.slice(0, 320),
    };
  });

  const eligibleNews = sanitizedNewsRows.filter(
    (r) =>
      !(String(r.url ?? "").includes("news.google.com") && String(r.summary ?? "").length < 450) &&
      r.license_kind !== "kogl_type4_restricted" &&
      isHighValueCreNews(r) &&
      verifyArticleTemporalAndMacroIntegrity(r, {
        floorIso,
        cutoffIso,
        latestBokBaseRatePct,
      }).ok,
  );

  // Gate G13 직복제 검사용 민간 언론 원문 스니펫 수집 (LLM에는 절대 전달하지 않고 G13 검증기로만 전달)
  const rawPublisherSnippets: RawPublisherSnippetForG13[] = eligibleNews
    .filter((r) => (r.license_kind ?? "publisher_link_only") === "publisher_link_only")
    .map((r) => ({
      source: normalizeKoreanPublisherDisplay(r.source, String(r.url ?? "")),
      licenseKind: "publisher_link_only",
      text: `${String(r.title ?? "").trim()} ${String(r.summary ?? "").trim()}`.trim(),
    }))
    .filter((s) => s.text.length >= 24);

  const rawClusteredNews = assignCanonicalEventClusters(eligibleNews) as RawNewsRow[];
  const preSnippetCache = new Map<string, string>();
  // 공공누리 1유형(KOGL-1) 공식 발표문만 선택적으로 본문 보강 (민간 언론 크롤링 0건)
  const officialEnrichedMap = await enrichTopNewsSummaries(rawClusteredNews, {
    maxFetch: 16,
    timeoutMs: 4200,
    maxChars: 2200,
  });
  for (const [k, v] of officialEnrichedMap.entries()) {
    preSnippetCache.set(k, v);
  }
  const officialHydratedRows: RawNewsRow[] = rawClusteredNews.map((r) => {
    const enr = preSnippetCache.get(`fact-news-${String(r.id ?? "")}`);
    if (enr && isAllowedFullBodyFetchUrl(r.url) && enr.length > String(r.summary ?? "").length) {
      return { ...r, summary: enr, content: enr };
    }
    return r;
  });

  // V-CR-03: 동일 사건 N개 매체를 EventDossier로 합성하고 단일 매체·[단독] 민간 기사는 1줄 원문 아웃링크로 분리
  const rowById = new Map<string, RawNewsRow>();
  const poolItems: NewsPoolItem[] = officialHydratedRows.map((r, idx) => {
    const idStr = String(r.id ?? `row-${idx}`);
    rowById.set(idStr, r);
    const cachedAtoms =
      r.fact_atoms && typeof r.fact_atoms === "object" && "version" in r.fact_atoms
        ? (r.fact_atoms as unknown as StructuredFactAtoms)
        : undefined;
    const freshAtoms = extractStructuredFactAtoms({
      title: String(r.title ?? "").trim(),
      summary: String(r.summary ?? "").trim(),
      source: normalizeKoreanPublisherDisplay(r.source, String(r.url ?? "")),
      url: String(r.url ?? "").trim(),
      channel: r.channel ?? undefined,
      publishedAt: r.published_at ?? r.created_at ?? cutoffIso,
      explicitLicenseKind: (r.license_kind as StructuredFactAtoms["licenseKind"]) ?? undefined,
    });
    const parsedAtoms: StructuredFactAtoms = cachedAtoms
      ? {
          ...freshAtoms,
          legalStage: freshAtoms.legalStage ?? cachedAtoms.legalStage,
          regionTokens: Array.from(new Set([...freshAtoms.regionTokens, ...(cachedAtoms.regionTokens ?? [])])).slice(0, 6),
          roleBindings: Array.from(new Set([...freshAtoms.roleBindings, ...(cachedAtoms.roleBindings ?? [])])).slice(0, 6),
          scopeNotes: Array.from(new Set([...freshAtoms.scopeNotes, ...(cachedAtoms.scopeNotes ?? [])])).slice(0, 5),
        }
      : freshAtoms;
    const csList: ClusterSourceEntry[] | undefined = Array.isArray(r.cluster_sources)
      ? r.cluster_sources
          .filter((cs): cs is NonNullable<typeof cs> => Boolean(cs && cs.url))
          .map((cs) => ({
            source: normalizeKoreanPublisherDisplay(cs.source ?? null, String(cs.url ?? "")),
            url: String(cs.url ?? ""),
            publishedAt: cs.publishedAt ?? r.published_at ?? null,
            licenseKind: (cs.licenseKind as StructuredFactAtoms["licenseKind"]) ?? "publisher_link_only",
          }))
      : undefined;
    return {
      id: idStr,
      title: String(r.title ?? "").trim(),
      summary: String(r.summary ?? "").trim(),
      source: normalizeKoreanPublisherDisplay(r.source, String(r.url ?? "")),
      url: String(r.url ?? "").trim(),
      publishedAt: r.published_at ?? r.created_at ?? cutoffIso,
      regions: Array.isArray(r.regions) ? r.regions : ["all"],
      channel: (r.channel || "real_estate") as SpecificNewsChannelId,
      eventClusterId: String(r.event_cluster_id || `ev-news-${idStr}`),
      coverageCount: Math.max(1, Number(r.coverage_count) || (csList?.length ?? 1)),
      licenseKind: (r.license_kind as StructuredFactAtoms["licenseKind"]) ?? "publisher_link_only",
      ...(parsedAtoms ? { factAtoms: parsedAtoms } : {}),
      ...(csList && csList.length > 0 ? { clusterSources: csList } : {}),
    };
  });

  const synthesizedDossiers = synthesizeEventDossiers(poolItems);
  const clusteredNews: RawNewsRow[] = [];
  const outlinkHeadlinesPool: OutlinkHeadlineV115[] = [];
  const seenOutlinkUrls = new Set<string>();

  for (const dossier of synthesizedDossiers) {
    const repRow = rowById.get(dossier.representativeId) ?? officialHydratedRows[0];
    if (!repRow) continue;
    const clearance = classifyClusterCopyrightClearance(dossier);
    if (!clearance.cardLeadAllowed) {
      const cleanUrl = String(dossier.representativeUrl || repRow.url || "").trim();
      if (cleanUrl && /^https?:\/\//i.test(cleanUrl) && !seenOutlinkUrls.has(cleanUrl)) {
        seenOutlinkUrls.add(cleanUrl);
        outlinkHeadlinesPool.push({
          title: dossier.representativeTitle,
          publisher: dossier.sourceNames[0] ?? normalizeKoreanPublisherDisplay(repRow.source, cleanUrl),
          publishedAtYmd: String(dossier.publishedAtIso ?? repRow.published_at ?? cutoffIso).slice(0, 10),
          url: cleanUrl,
          region: resolveNewsFactRegion(repRow),
        });
      }
      continue;
    }

    const nonProseDossier = formatClusterFactDossierForV11(dossier);
    const worth = evaluateCreStoryNewsworthiness(
      {
        title: dossier.representativeTitle,
        summary: dossier.hasOfficialSource
          ? `${String(repRow.summary ?? "")}\n${nonProseDossier}`
          : nonProseDossier,
        url: dossier.representativeUrl || repRow.url,
      },
      {
        distinctPublisherCount: dossier.sourceCount,
        isPublicOrResearchDossier: Boolean(dossier.hasPublicRecordOrResearchFact),
      },
    );
    if (!worth.isStoryEligible) continue;

    clusteredNews.push({
      ...repRow,
      id: dossier.representativeId,
      event_cluster_id: dossier.clusterId,
      coverage_count: dossier.sourceCount,
      license_kind: dossier.licenseKind,
      cluster_sources: dossier.clusterSources,
      regions: dossier.regions,
      // 민간 다매체 클러스터는 원문 문장을 완전히 배제한 비문장 팩트 도시에만 주입한다
      content: dossier.hasOfficialSource ? repRow.content : null,
      dossier_override: dossier.hasOfficialSource
        ? `${String(repRow.summary ?? "").trim()}\n${nonProseDossier}`.trim()
        : nonProseDossier,
    });
  }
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
    rawPublisherSnippets,
    outlinkHeadlinesPool,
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

  // V-CR-04: 선택된 각 뉴스 클러스터에 해당 법정동 국토부 확정 실거래 · 상권 R-ONE 공실률 · 한은 대출금리 수지 팩트를 1:1 교차 결합
  const extraHydratedSources: SourceV11[] = [];
  const extraHydratedFacts: FactV11[] = [];
  const seenHydSourceIds = new Set(focusedPackBase.sources.map((s) => s.id));
  const seenHydFactIds = new Set(combinedFacts.map((f) => f.id));

  const enrichedFacts = combinedFacts.map((f) => {
    if (!selectedEventIds.has(f.eventId) || !f.id.startsWith("fact-news-")) {
      return f;
    }
    const hydrated = hydrateClusterWithPrimaryLedgers({
      clusterId: f.eventId,
      regionKey: input.regionKey,
      cutoffIso,
      textHint: f.metric,
      txRows: mergedTxRows,
      macroRows: macroSnapshot.historyRows ?? macroRows,
      corpLoanRatePct: macroSnapshot.corpLoanRate?.value ?? null,
    });
    for (const hs of hydrated.sources) {
      if (!seenHydSourceIds.has(hs.id)) {
        seenHydSourceIds.add(hs.id);
        extraHydratedSources.push(hs);
      }
    }
    for (const hf of hydrated.facts) {
      if (!seenHydFactIds.has(hf.id)) {
        seenHydFactIds.add(hf.id);
        extraHydratedFacts.push(hf);
      }
    }
    const homeFrag = extractHomeRegionFragments(input.regionKey, f.metric, 340);
    const homeLine =
      homeFrag && homeFrag.length < f.metric.length - 40 && !f.metric.startsWith(homeFrag)
        ? `\n${homeFrag}`
        : "";
    const ledgerLine = hydrated.summaryBlock ? `\n1차 원장 교차 지표: ${hydrated.summaryBlock}` : "";
    return {
      ...f,
      metric: `${f.metric}${homeLine}${ledgerLine}`.slice(0, 2200),
    };
  });

  // 3-LLM 합의 UP-04 + V-CR-04: 1차 원장 결합 완료 후 단일 canonicalPack과 packHash를 확정
  const canonicalPackBase = {
    ...focusedPackBase,
    sources: [...focusedPackBase.sources, ...extraHydratedSources],
    facts: [...enrichedFacts, ...extraHydratedFacts],
  };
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
    copyrightGuard: {
      rawPublisherSnippets: shared.rawPublisherSnippets,
      enforceMultiOutletLead: true,
    },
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

  // 4) Attach server-owned MarketDataStripV12 + quarantined single-outlet outlinkHeadlines, verify G01~G13
  const marketDataStrip = buildMarketDataStripV12({
    regionKey: input.regionKey,
    cutoffIso,
    txRows: mergedTxRows,
    macroRows: macroSnapshot.historyRows ?? macroRows,
    myMoneyImpact,
  });
  const normTargetRegion = normalizeV11RegionKey(input.regionKey);
  const usedUrlsInDraft = new Set(draft.sourceRefs.map((r) => r.url));
  const matchedOutlinks = shared.outlinkHeadlinesPool
    .filter((item) => !usedUrlsInDraft.has(item.url))
    .filter((item) => {
      if (normTargetRegion === "all") return true;
      return item.region === normTargetRegion || item.region === "all";
    })
    .sort((a, b) => {
      const aHome = a.region === normTargetRegion ? 1 : 0;
      const bHome = b.region === normTargetRegion ? 1 : 0;
      return bHome - aHome || b.publishedAtYmd.localeCompare(a.publishedAtYmd);
    })
    .slice(0, 3);

  const draftWithStrip = {
    ...draft,
    ...(marketDataStrip ? { marketDataStrip } : {}),
    ...(matchedOutlinks.length > 0 ? { outlinkHeadlines: matchedOutlinks } : {}),
  };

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
  const g13 = evaluateGateG13CopyrightFirewall(cleaned.artifact.draft, canonicalPack, {
    rawPublisherSnippets: shared.rawPublisherSnippets,
    enforceMultiOutletLead: true,
  });
  const deterministicCraftPassed =
    !craftVerdict ||
    craftVerdict.defects.every((d) => d.code.startsWith("JUDGE_") || d.code === "CRAFT_JUDGE_UNAVAILABLE");
  const status: "verified" | "held" =
    finalG16.status !== "BLOCK" &&
    g07To10.status !== "BLOCK" &&
    g11.status !== "BLOCK" &&
    g13.status !== "BLOCK" &&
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
    g13,
    craftVerdict,
    repaired,
    totalTokens,
    selectedEventCount: selectedPoolCount,
    rejectedEventCount: rejectedPoolCount,
    durationMs: Date.now() - startedAt,
  };
}
