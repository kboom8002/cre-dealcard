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
  /** 크론 등 시간 예산이 있는 호출의 절대 마감 시각(ms). LLM 타임아웃을 남은 예산에 맞춘다. */
  deadlineAtMs?: number;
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

const OFF_TOPIC_NEWS_RE = /(카드사|무이자\s*할부|가스라이팅|민법\s*개정|나랏빚|세종\s*이전|반도체\s*호황|원\/달러\s*환율|증시|코스피|비트코인|노사\s*합의|노사.*임금|임금.*인상|파업\s*철회|열차\s*운행)/;
const HARD_OFF_TOPIC_LABOR_RE = /(?:노사.*(?:합의|임금|협상|파업|교섭)|임금\s*(?:\d+(?:\.\d+)?%\s*)?인상|단체협약|호봉\s*인상|파업\s*철회|열차\s*운행)/;
const HARD_OFF_TOPIC_PERSONAL_CREDIT_RE =
  /(?:저축은행\s*중금리|중금리\s*대출\s*상한|서민\s*금리|서민\s*금융|햇살론|사잇돌|카드론|현금서비스|가계\s*신용대출|소액\s*생계비\s*대출|법정\s*최고금리)/;
const HARD_OFF_TOPIC_HOUSING_TAX_ONLY_RE =
  /(?:비거주\s*1주택|실거주\s*1주택|1주택자?\s*종부세|다주택자?\s*(?:종부세|양도세|중과)|아파트\s*(?:종부세|양도세|보유세)|주택분\s*종부세)/;
const HARD_OFF_TOPIC_UNLINKED_FOREIGN_INFLATION_RE =
  /(?:미\s*PCE|미국\s*PCE|미국\s*개인소비지출|미\s*소비자물가|미국\s*소비자물가|미\s*근원\s*물가|RP\s*매각|환매조건부채권\s*매각)/;
const EXPLICIT_CRE_OVERRIDE_RE =
  /(?:상업용\s*부동산|상업용\s*빌딩|꼬마빌딩|근생빌딩|오피스\s*(?:빌딩|매매|거래|공실|시장)|별도합산|기업\s*담보대출|사옥\s*(?:매각|매입|인수|신축|임대|거래|개발))/;
const EXPLICIT_HQ_DEAL_RE = /사옥\s*(?:매각|매입|인수|신축|임대|거래|개발)/;
const CRE_HIGH_SIGNAL_RE = /(빌딩|상가|오피스|호텔|공실|임대|리모델링|재건축|지구단위|매각|통건물|국고채|기준금리|일본은행|대출금리|종부세|별도합산|감정평가|상속|증여|토지|개발|복합시설|터미널|사옥|경매|공매|유찰)/;

export function isHighValueCreNews(row: RawNewsRow): boolean {
  const title = String(row.title ?? "").trim();
  const text = `${title} ${row.summary ?? ""}`.trim();
  if (!text) return false;
  // 1) 순수 노사·임금 합의 기사는 '서울사옥'·'부동산' 부속 키워드가 있어도 무조건 차단
  if (HARD_OFF_TOPIC_LABOR_RE.test(text) && !EXPLICIT_HQ_DEAL_RE.test(title)) {
    return false;
  }
  // 2) 서민·개인 중금리 신용대출(예: 저축은행 중금리 대출 상한 15.97%) 하드 차단
  if (HARD_OFF_TOPIC_PERSONAL_CREDIT_RE.test(text) && !EXPLICIT_CRE_OVERRIDE_RE.test(title)) {
    return false;
  }
  // 3) 상업용 부속토지 별도합산과 무관한 순수 주택(1주택·아파트) 종부세·양도세 기사 하드 차단
  if (HARD_OFF_TOPIC_HOUSING_TAX_ONLY_RE.test(text) && !EXPLICIT_CRE_OVERRIDE_RE.test(text)) {
    return false;
  }
  // 4) 국내 상업용 빌딩 자금조달·수익률 직접 고리가 없는 해외 일반 물가(미 PCE 등) 단신 차단
  if (HARD_OFF_TOPIC_UNLINKED_FOREIGN_INFLATION_RE.test(text) && !EXPLICIT_CRE_OVERRIDE_RE.test(text)) {
    return false;
  }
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
      const isLeadAnchor = isAnchor && f.comparisonMode === "lead";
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
                ? 0.78
                : 0.35;
      const inferredChannel: TopicCandidate["channel"] =
        f.asset === "regional_anchor_tx" || isTx
          ? "real_estate"
          : f.asset === "regional_anchor_finance" || f.structure === "financing"
            ? "economy_finance"
            : f.asset === "regional_anchor_rone" || f.structure === "lease"
              ? "commercial_trend"
              : /(금리|국고채|은행채|대출|한국은행|일본은행|채권|리츠|PF|회사채|금융)/.test(f.metric)
                ? "economy_finance"
                : /(종부세|별도합산|상속|증여|감정평가|세법|세무|분납|세수)/.test(f.metric)
                  ? "tax_wealth"
                  : /(호텔|상권|백화점|서촌|한옥|공실|임대|리테일)/.test(f.metric)
                    ? "commercial_trend"
                    : "real_estate";
      const hasBigPrice =
        isTx && f.amountKrw && BigInt(f.amountKrw) >= BigInt(5_000_000_000);
      const hasConcreteNews = !isTx && /(\d+%|조|억|bp|기준금리|공실률|유찰|객실료|인상|매입|매각|신사옥|착공|심의|공시)/.test(f.metric);
      const isSecondary = !isAnchor && !isTx && SECONDARY_INDIRECT_CRE_RE.test(f.metric);

      let decisionImpact = isAnchor
        ? isLeadAnchor
          ? 0.84
          : 0.64
        : !isTx
          ? hasConcreteNews
            ? regionMatch >= 1.0
              ? 0.96
              : 0.91
            : regionMatch >= 1.0
              ? 0.86
              : 0.76
          : hasBigPrice
            ? 0.88
            : 0.72;
      let expectationGap = isAnchor
        ? isLeadAnchor
          ? 0.78
          : 0.52
        : !isTx
          ? hasConcreteNews
            ? 0.90
            : 0.74
          : hasBigPrice
            ? 0.76
            : 0.6;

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
        freshness: isAnchor ? (isLeadAnchor ? Math.max(0.7, freshness) : 0.55) : freshness,
        evidenceQuality: isAnchor ? 0.88 : f.sourceIds.length > 0 ? 0.94 : 0.5,
        novelty: isAnchor ? (isLeadAnchor ? 0.65 : 0.35) : Math.max(0.55, freshness),
        visualValue: isAnchor || isTx ? 0.82 : 0.78,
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

  const isAnchorCand = (c: (typeof rankedSelected)[number]): boolean =>
    String(c.leadFact.asset ?? "").startsWith("regional_anchor_");
  const isProvCand = (c: (typeof rankedSelected)[number]): boolean =>
    normalizeV11RegionKey(c.leadFact.region) === "provincial";
  // 수도권 7대 권역뿐 아니라 서울 전체(seoul_all -> all) 호에서도 비수도권 지엽 상가(세종 한솔동 등) 기사를 편성하지 않음
  const isNewsCand = (c: (typeof rankedSelected)[number]): boolean =>
    !isAnchorCand(c) && !(targetNorm !== "other" && isProvCand(c));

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
    // Slot 1: Regional/Core breaking real news lead (prefer fresh local news before broad metro news)
    takeFirst((c) => isNewsCand(c) && isRegionalMatch(c, targetNorm)) ||
      takeFirst((c) => isNewsCand(c) && c.channel === "real_estate") ||
      takeFirst((c) => isNewsCand(c));
    // Slot 2: 2nd distinct real news story (distinct channel preferred)
    takeFirst((c) => isNewsCand(c) && !chosen.some((x) => x.channel === c.channel)) ||
      takeFirst((c) => isNewsCand(c));
    // Slot 3: 3rd diverse real news OR 1 triggered 'lead' anchor (가변 카드 원칙: 적격 뉴스가 1~2장뿐이면 억지 패딩 금지)
    if (chosen.filter(isNewsCand).length >= 2) {
      takeFirst((c) => isAnchorCand(c) && c.leadFact.comparisonMode === "lead") ||
        takeFirst((c) => isNewsCand(c) && !chosen.some((x) => x.channel === c.channel)) ||
        takeFirst((c) => isNewsCand(c));
    } else {
      takeFirst((c) => isNewsCand(c)) ||
        takeFirst((c) => isAnchorCand(c) && c.leadFact.comparisonMode === "lead");
    }
  } else if (cadence === "weekly") {
    // Weekly: 2~3 real CRE news stories (distinct channels preferred) + max 1 regional data anchor (가변 2~4장)
    takeFirst((c) => isNewsCand(c) && isRegionalMatch(c, targetNorm)) ||
      takeFirst((c) => isNewsCand(c) && c.channel === "real_estate") ||
      takeFirst((c) => isNewsCand(c));
    takeFirst((c) => isNewsCand(c) && !chosen.some((x) => x.channel === c.channel)) ||
      takeFirst((c) => isNewsCand(c));
    takeFirst((c) => isNewsCand(c) && !chosen.some((x) => x.channel === c.channel)) ||
      takeFirst((c) => isNewsCand(c));
    if (chosen.filter(isAnchorCand).length === 0) {
      takeFirst((c) => isAnchorCand(c) && c.leadFact.comparisonMode === "lead") ||
        takeFirst((c) => isNewsCand(c) && !chosen.some((x) => x.channel === c.channel)) ||
        takeFirst((c) => isNewsCand(c)) ||
        takeFirst((c) => isAnchorCand(c) && c.leadFact.asset === "regional_anchor_tx");
    }
  } else {
    // Monthly: 2–3 key real CRE news stories + 1–2 chart-paired regional anchors (가변 2~4장)
    takeFirst((c) => isNewsCand(c) && isRegionalMatch(c, targetNorm)) ||
      takeFirst((c) => isNewsCand(c) && c.channel === "real_estate") ||
      takeFirst((c) => isNewsCand(c));
    takeFirst((c) => isNewsCand(c) && !chosen.some((x) => x.channel === c.channel)) ||
      takeFirst((c) => isNewsCand(c));
    takeFirst((c) => isNewsCand(c) && !chosen.some((x) => x.channel === c.channel)) ||
      takeFirst((c) => isAnchorCand(c) && c.leadFact.asset === "regional_anchor_tx");
    takeFirst((c) => isAnchorCand(c) && c.leadFact.asset === "regional_anchor_tx") ||
      takeFirst((c) => isAnchorCand(c) && c.leadFact.asset === "regional_anchor_finance") ||
      takeFirst((c) => isNewsCand(c));
  }

  // 적격 뉴스가 0건인 비상 저뉴스 상황에서만 비지방(non-provincial) 확정 공공통계 앵커 1~2장으로 방어(비수도권 지엽 기사 억지 채움 금지)
  if (chosen.length === 0) {
    for (const c of rankedSelected) {
      if (chosen.length >= 2) break;
      if (usedEventIds.has(c.eventId)) continue;
      if (targetNorm !== "other" && isProvCand(c)) continue;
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
  const sourceCadences =
    cadence === "daily"
      ? ["daily"]
      : cadence === "weekly"
        ? ["daily", "weekly"]
        : ["daily", "weekly", "monthly"];
  const lookbackDays = cadence === "daily" ? 5 : cadence === "weekly" ? 14 : 30;
  const sinceIso = new Date(Date.now() - lookbackDays * 86_400_000).toISOString();
  try {
    const { data } = await supabase
      .from("newsletter_master_ensembles")
      .select("unit_issues_snapshot")
      .in("cadence", sourceCadences)
      .eq("region_key", regionKey)
      .eq("quality_status", "verified")
      .gte("verified_at", sinceIso)
      .limit(24);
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
  const poolMap = new Map<string, (typeof ranked.selected)[number]>();
  for (const item of [...freshRanked, ...ranked.selected]) {
    if (!poolMap.has(item.eventId)) poolMap.set(item.eventId, item);
  }
  const balanced = selectCadenceBlueprintFacts([...poolMap.values()], input.cadence, input.regionKey);
  const selectedEventIds = new Set(balanced.map((s) => s.eventId));
  const focusedFacts = fullPack.facts.filter((f) => selectedEventIds.has(f.eventId));
  // Keep regional public-data anchors available as comparative benchmark context (even when NOT lead cards)
  const supportingAnchorFacts = anchors.facts
    .filter((f) => !selectedEventIds.has(f.eventId))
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
  const focusedPack: FactPackV11 = {
    ...focusedPackBase,
    packHash: computeCanonicalSha256(focusedPackBase),
  };

  // Build real 0-origin monthly charts for monthly editions (passing full macro history for same-month base rate lookup)
  const monthlyCharts: PlotV11[] =
    input.cadence === "monthly"
      ? buildMonthlyChartsFromRows(mergedTxRows, macroSnapshot.historyRows ?? macroRows, input.regionKey)
      : [];

  // Enrich news summaries with multi-hop SSRF-safe full-article extraction + same-event cluster dossier fusion
  const selectedNewsRows = filteredNews.filter((r) =>
    selectedEventIds.has(String(r.event_cluster_id || `ev-news-${r.id}`)),
  );
  const fetchedSnippets = await enrichTopNewsSummaries(selectedNewsRows, {
    maxFetch: 8,
    timeoutMs: 4000,
    maxChars: 1100,
  });
  const clusterSnippets = new Map<string, string[]>();
  for (const r of selectedNewsRows) {
    const idKey = `fact-news-${String(r.id)}`;
    const clusterKey = String(r.event_cluster_id || `ev-news-${r.id}`);
    const body =
      fetchedSnippets.get(idKey) ??
      String(r.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
    if (!body) continue;
    const list = clusterSnippets.get(clusterKey) ?? [];
    // 본문 내 언론사명('조선비즈는 보도했습니다' 등) 유입을 막기 위해 취재 요지에는 매체명 접두사를 붙이지 않음(출처는 하단 sourceRefs로 자동 분리)
    if (!list.some((existing) => existing.includes(body.slice(0, 45)))) {
      list.push(body);
    }
    clusterSnippets.set(clusterKey, list);
  }
  const enrichedFacts = focusedPack.facts.map((f) => {
    const idKey = f.id;
    const directSnippet = fetchedSnippets.get(idKey);
    const siblings = clusterSnippets.get(f.eventId) ?? [];
    const dossier = siblings.join(" / ").slice(0, 1100).trim();
    if (dossier.length >= 60) {
      return { ...f, metric: `${f.metric}\n[원문 취재 요지] ${dossier}` };
    }
    if (directSnippet) {
      return { ...f, metric: `${f.metric}\n[원문 취재 요지] ${directSnippet}` };
    }
    return f;
  });
  const promptPackBase = { ...focusedPackBase, facts: enrichedFacts };
  const promptPack: FactPackV11 = { ...promptPackBase, packHash: focusedPack.packHash };

  // 3) 2-Stage Desk Plan + Reverse-order whole-edition LLM generation (reasoningEffort=medium for editorial craft)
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
      // reasoningEffort=medium 응답은 60~130초가 걸린다(2026-12-25 일간 크론 115초 타임아웃 전량 실패).
      // 기본 165초, 마감 시각이 주어지면 남은 예산 안으로만 기다린다.
      const DEFAULT_TIMEOUT_MS = 165_000;
      const timeoutMs = input.deadlineAtMs
        ? Math.min(DEFAULT_TIMEOUT_MS, input.deadlineAtMs - Date.now() - 3_000)
        : DEFAULT_TIMEOUT_MS;
      if (timeoutMs < 20_000) {
        throw new Error("TIME_BUDGET_EXHAUSTED: 남은 시간 예산이 부족해 LLM 호출을 건너뜁니다.");
      }
      const { data, response } = await callMagazineJson(
        {
          label: `v11.5-whole-edition-${input.cadence}-${input.regionKey}`,
          tier: "terra",
          reasoningEffort: "medium",
          systemPrompt,
          userPrompt,
          temperature: 0.4,
          maxTokens: 4000,
          timeoutMs,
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
