/**
 * @file src/domain/trends/analysis-engine.ts
 * @description CREDEAL R2.2 시장동향 8대 공공자료 사전 분석 엔진 (P04 / P07).
 *
 * - 뉴스레터 선별 상위 18건이나 생성 본문을 재입력하지 않고 수집 직후 원천 DB·공공자료를 직접 분석한다.
 * - `synthetic: true` 데모/테스트 표본과 실 DB 관측을 엄격히 구분하며 미수집과 0건을 혼동하지 않는다.
 * - 그래프(`bars`)와 수치 표(`tableRows`)는 동일한 산출 배열을 공유한다.
 * - 목적지(`magazine`, `im`, `dealcards`, `inbox`)별 미리보기는 `factLine` 불변 + 44/96자 계약을 따른다.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { formatCrePyUnitPriceFromKrw } from "@/domain/editorial";
import {
  countNfcCodepoints,
  fitAdviceToRemainingBudget,
  R22_REGION_SCOPE_MAP,
  sha256Hex,
  type R22CanonicalRegionKey,
} from "@/domain/magazine/r22-contracts";
import {
  aggregateLedgerWindow,
  buildP1TxContractFromLedger,
  type TrendRawTransaction,
} from "./tx-ledger";
import {
  loadUnifiedRegionalMarketSnapshot,
  type LiveMacroRow,
  type TrendMarketSignal,
  type UnifiedRelatedNewsItem,
  type UnifiedRoneSubmarketPoint,
} from "./unified-market-snapshot";
import {
  buildNaturalTrendCitation,
  composePbKakaoBrief,
  composeTrendBrokerComment,
  composeTrendV115Card,
} from "./asset-composer";
import { computeMyMoneyImpact } from "@/domain/magazine/v11/my-money-calculator";
import type { AxiosUnitIssue } from "@/domain/magazine/types";
import type {
  TrendAnalysisDetail,
  TrendAnalysisSummary,
  TrendAudienceRole,
  TrendCadence,
  TrendPopulation,
  TrendRoleCopy,
  TrendSourceRef,
  TrendTopicKey,
} from "./types";

function formatEokManwon(krw: number | null): string {
  if (krw === null || !Number.isFinite(krw)) return "산출 보류";
  const abs = Math.abs(krw);
  const sign = krw < 0 ? "-" : "";
  if (abs >= 1_000_000_000_000) {
    const jo = Math.floor(abs / 1_000_000_000_000);
    const remEok = Math.round((abs % 1_000_000_000_000) / 100_000_000);
    return remEok > 0
      ? `${sign}${jo.toLocaleString("ko-KR")}조 ${remEok.toLocaleString("ko-KR")}억 원`
      : `${sign}${jo.toLocaleString("ko-KR")}조 원`;
  }
  if (abs >= 100_000_000) {
    const eok = abs / 100_000_000;
    if (eok >= 10) {
      return `${sign}${Math.round(eok).toLocaleString("ko-KR")}억 원`;
    }
    const formatted = Number.isInteger(eok) || Math.abs(eok - Math.round(eok)) < 0.05
      ? Math.round(eok).toLocaleString("ko-KR")
      : eok.toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return `${sign}${formatted}억 원`;
  }
  if (abs >= 10_000) {
    return `${sign}${Math.round(abs / 10_000).toLocaleString("ko-KR")}만 원`;
  }
  if (abs === 0) return "0원";
  return `${sign}${Math.round(abs).toLocaleString("ko-KR")}원`;
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function toKstYmd(isoOrDate: string): string {
  const ms = Date.parse(isoOrDate);
  if (!Number.isFinite(ms)) {
    const nowKst = new Date(Date.now() + 9 * 3_600_000);
    return nowKst.toISOString().slice(0, 10);
  }
  return new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
}

function nextMonthStartYmd(ym: string): string {
  const [y, m] = ym.slice(0, 7).split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, m || 1, 1));
  return dt.toISOString().slice(0, 10);
}

function prevMonthYm(ym: string): string {
  const [y, m] = ym.slice(0, 7).split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 2, 1));
  return dt.toISOString().slice(0, 7);
}

export interface DynamicTxWindowPlan {
  mode: "settled_30d" | "rolling_30d" | "calendar_month";
  anchorYmd: string;
  current: {
    start: string;
    endExclusive: string;
    label: string;
    tablePeriodLabel: string;
    defaultCompleteness: "complete" | "provisional";
  };
  previous: {
    start: string;
    endExclusive: string;
    label: string;
    tablePeriodLabel: string;
    defaultCompleteness: "complete" | "provisional";
  };
  provisionalWindow?: {
    start: string;
    endExclusive: string;
    label: string;
    tablePeriodLabel: string;
  };
  sourceVersion: string;
  isMonthWindow: boolean;
}

export function resolveDynamicTxWindows(params: {
  windowMode?: "settled_30d" | "rolling_30d" | "calendar_month";
  asOfIso: string;
  txRows: readonly TrendRawTransaction[];
  hasExplicitAsOf: boolean;
}): DynamicTxWindowPlan {
  const anchorYmd = toKstYmd(params.asOfIso);
  if (params.windowMode === "settled_30d") {
    // ChatGPT P03 Audit F-22: 최근 30일 잠정 창(D-29~D-0)과 확정 30일 창(D-59~D-30)을 1일 공백 없이 연속 정렬
    const provStart = addDaysYmd(anchorYmd, -29);
    const provEndExclusive = addDaysYmd(anchorYmd, 1);
    const curStart = addDaysYmd(anchorYmd, -59);
    const curEndExclusive = addDaysYmd(anchorYmd, -29);
    const curEndInclusive = addDaysYmd(curEndExclusive, -1);
    const prevStart = addDaysYmd(anchorYmd, -89);
    const prevEndExclusive = curStart;
    const prevEndInclusive = addDaysYmd(prevEndExclusive, -1);
    return {
      mode: "settled_30d",
      anchorYmd,
      current: {
        start: curStart,
        endExclusive: curEndExclusive,
        label: "확정 30일",
        tablePeriodLabel: `${curStart.slice(5)}~${curEndInclusive.slice(5)}`,
        defaultCompleteness: "complete",
      },
      previous: {
        start: prevStart,
        endExclusive: prevEndExclusive,
        label: "직전 30일",
        tablePeriodLabel: `${prevStart.slice(5)}~${prevEndInclusive.slice(5)}`,
        defaultCompleteness: "complete",
      },
      provisionalWindow: {
        start: provStart,
        endExclusive: provEndExclusive,
        label: "최근 30일(속보)",
        tablePeriodLabel: `${provStart.slice(5)}~${anchorYmd.slice(5)}`,
      },
      sourceVersion: `settled30d:${anchorYmd}`,
      isMonthWindow: false,
    };
  }
  if (params.windowMode === "rolling_30d") {
    const curStart = addDaysYmd(anchorYmd, -29);
    const curEndExclusive = addDaysYmd(anchorYmd, 1);
    const prevStart = addDaysYmd(anchorYmd, -59);
    const prevEndExclusive = curStart;
    const prevEndInclusive = addDaysYmd(prevEndExclusive, -1);
    return {
      mode: "rolling_30d",
      anchorYmd,
      current: {
        start: curStart,
        endExclusive: curEndExclusive,
        label: "최근 30일",
        tablePeriodLabel: `${curStart.slice(5)}~${anchorYmd.slice(5)}`,
        defaultCompleteness: "provisional",
      },
      previous: {
        start: prevStart,
        endExclusive: prevEndExclusive,
        label: "직전 30일",
        tablePeriodLabel: `${prevStart.slice(5)}~${prevEndInclusive.slice(5)}`,
        defaultCompleteness: "complete",
      },
      sourceVersion: `rolling30d:${anchorYmd}`,
      isMonthWindow: false,
    };
  }

  let latestRowYm: string | null = null;
  for (const r of params.txRows) {
    const ym = typeof r?.transaction_date === "string" ? r.transaction_date.slice(0, 7) : "";
    if (/^\d{4}-\d{2}$/.test(ym) && (!latestRowYm || ym > latestRowYm)) {
      latestRowYm = ym;
    }
  }
  const curYm = params.hasExplicitAsOf
    ? anchorYmd.slice(0, 7)
    : latestRowYm ?? anchorYmd.slice(0, 7);
  const prevYm = prevMonthYm(curYm);
  const curMonthNum = Number(curYm.slice(5, 7));
  const prevMonthNum = Number(prevYm.slice(5, 7));

  return {
    mode: "calendar_month",
    anchorYmd,
    current: {
      start: `${curYm}-01`,
      endExclusive: nextMonthStartYmd(curYm),
      label: `${curMonthNum}월`,
      tablePeriodLabel: curYm,
      defaultCompleteness: "complete",
    },
    previous: {
      start: `${prevYm}-01`,
      endExclusive: `${curYm}-01`,
      label: `${prevMonthNum}월`,
      tablePeriodLabel: prevYm,
      defaultCompleteness: "complete",
    },
    sourceVersion: curYm,
    isMonthWindow: true,
  };
}

export interface TrendRentalRow {
  region: string;
  quarter: string;
  vacancy_rate: number | null;
  rental_index: number | null;
  submarket_label?: string;
  series_code?: string;
}

export interface CompactRegionalFactItem {
  topicKey: TrendTopicKey;
  label: string;
  scopeBadge?: string;
  headline: string;
  primaryMetric: string;
  deltaText: string;
  periodLabel: string;
  asOf: string;
  availabilityState: TrendAnalysisDetail["availabilityState"];
  factLine: string;
  provisional?: boolean;
  naturalCitation?: string;
  v115CardAsset?: AxiosUnitIssue;
  brokerCommentSnippet?: string;
  imBlockText?: string;
  dealcardMemoText?: string;
}

export interface CompactRegionalFactSheet {
  regionKey: string;
  regionLabel: string;
  asOf: string;
  synthetic: boolean;
  pbKakaoBrief?: string;
  items: CompactRegionalFactItem[];
}

export function buildCompactRegionalFactSheet(
  details: readonly TrendAnalysisDetail[],
): CompactRegionalFactSheet {
  const first = details[0];
  const regionLabel = first?.regionLabel ?? "강남·서초";
  return {
    regionKey: first?.regionKey ?? "gbd",
    regionLabel,
    asOf: first?.asOf ?? new Date().toISOString(),
    synthetic: details.some((d) => d.synthetic),
    pbKakaoBrief: composePbKakaoBrief(regionLabel, details),
    items: details.map((d) => {
      const latestTablePeriod =
        d.topicKey === "bok_rates" && d.tableRows.length > 0
          ? d.tableRows[d.tableRows.length - 1]?.periodLabel
          : null;
      const itemAsOf =
        latestTablePeriod && /^\d{4}-\d{2}$/.test(latestTablePeriod)
          ? latestTablePeriod
          : d.asOf;
      const scopeBadge = (() => {
        if (d.topicKey !== "vacancy_compare" && d.topicKey !== "rent_index") {
          return undefined;
        }
        const kpiLabel = String(d.kpis[0]?.label || "").trim();
        const assetMatch = kpiLabel.match(/(오피스|중대형\s*상가|소규모\s*상가)/);
        const assetTag = assetMatch ? assetMatch[1]!.replace(/\s+/g, " ") : "";
        const cleaned = String(d.subHeadline || "")
          .replace(/^한국부동산원(?:\s+R-ONE)?\s*/i, "")
          .replace(/^\d{4}(?:년|\.)\s*\d?\s*(?:분기|Q)\s*/i, "")
          .split(/\s+·\s+/)[0]
          .replace(/\s*(?:임대동향조사|기준)\s*$/g, "")
          .trim();
        if (cleaned) {
          const withAsset =
            assetTag && !cleaned.includes(assetTag) ? `${cleaned} · ${assetTag}` : cleaned;
          return `${withAsset} 표본`;
        }
        return kpiLabel ? `${kpiLabel} 표본` : undefined;
      })();
      return {
        topicKey: d.topicKey,
        label: d.topicLabel,
        ...(scopeBadge ? { scopeBadge } : {}),
        headline: d.headline,
        primaryMetric: d.kpis[0]?.value ?? "확인 중",
        deltaText: d.kpis[0]?.deltaText ?? "",
        periodLabel: d.periodLabel,
        asOf: itemAsOf,
        availabilityState: d.availabilityState,
        factLine: d.previews.magazine.buyer.factLine,
        provisional: d.provisional,
        naturalCitation: buildNaturalTrendCitation(d),
        v115CardAsset: composeTrendV115Card(d),
        brokerCommentSnippet: composeTrendBrokerComment(d),
        imBlockText: d.previews.im.marketNoteBody,
        dealcardMemoText: d.previews.dealcards.privateChecklistMemo,
      };
    }),
  };
}

function buildValidatedRoleCopy(params: {
  title: string;
  factLine: string;
  preferredAdvice: string;
  fallbackAdvices: readonly string[];
}): TrendRoleCopy {
  const safeTitle =
    countNfcCodepoints(params.title) <= 44
      ? params.title.trim()
      : Array.from(params.title.trim().normalize("NFC")).slice(0, 44).join("");
  const fitted = fitAdviceToRemainingBudget({
    factLine: params.factLine,
    preferredAdvice: params.preferredAdvice,
    fallbackAdvices: params.fallbackAdvices,
    maxTotalChars: 96,
  });
  return {
    title: safeTitle,
    factLine: fitted.factLine,
    actionLine: fitted.actionLine,
    brief: fitted.brief,
    charCount: fitted.totalChars,
  };
}

export interface TrendBuildInput {
  regionKey?: string;
  population?: TrendPopulation;
  excludeLargest?: boolean;
  topicFilter?: TrendTopicKey | null;
  bookmarkedIds?: ReadonlySet<string>;
  /** 명시적 거래 원장 주입(단위/인수 테스트 및 DB 직독 결과) */
  transactionsOverride?: readonly TrendRawTransaction[];
  completenessOverride?: "complete" | "partial" | "missing" | "provisional";
  /** 실 DB 조회 실패 시 지연 상태 표기 */
  delayedUpstream?: boolean;
  /** 외부에서 공식 정정 발생 시 revision 상향 및 직전 판 표기 */
  revisionOverride?: number;
  revisedFromLabel?: string | null;
  asOfIso?: string;
  /** 집계 기간 기준: 운영 API/배치는 `settled_30d`, 기존 회귀 테스트는 `rolling_30d`/`calendar_month` */
  windowMode?: "settled_30d" | "rolling_30d" | "calendar_month";
  /** 서울/경기 평균 공실률·임대지수 실DB 계산용 행 */
  seoulRentalRows?: readonly TrendRentalRow[];
  /** 서브마켓 격차 분석용 R-ONE 포인트 */
  ronePoints?: readonly UnifiedRoneSubmarketPoint[];
  syntheticFallbackAllowed?: boolean;
}

export function resolveSupportedTrendRegion(
  regionInput: string | null | undefined,
): { ok: true; regionKey: R22CanonicalRegionKey; label: string } | { ok: false; requested: string } {
  const clean = String(regionInput ?? "gbd").trim();
  if (!clean) return { ok: true, regionKey: "gbd", label: R22_REGION_SCOPE_MAP.gbd.interestRegionLabel };
  if (clean in R22_REGION_SCOPE_MAP) {
    const key = clean as R22CanonicalRegionKey;
    return { ok: true, regionKey: key, label: R22_REGION_SCOPE_MAP[key].interestRegionLabel };
  }
  const byLabel = (Object.entries(R22_REGION_SCOPE_MAP) as Array<[R22CanonicalRegionKey, typeof R22_REGION_SCOPE_MAP.gbd]>).find(
    ([, spec]) => spec.interestRegionLabel === clean || spec.scopeLabel.includes(clean),
  );
  if (byLabel) {
    return { ok: true, regionKey: byLabel[0], label: byLabel[1].interestRegionLabel };
  }
  return { ok: false, requested: clean };
}

/**
 * 사전 검증용 결정론 시드(실 DB 테이블 비어 있거나 오프라인 테스트일 때 `synthetic: true`로 명확히 표기).
 */
function buildSyntheticLedgerSeed(regionKey: R22CanonicalRegionKey): TrendRawTransaction[] {
  const code = R22_REGION_SCOPE_MAP[regionKey].codeSet[0] ?? "11680";
  const scale =
    regionKey === "gbd"
      ? 1
      : regionKey === "seongsu"
        ? 0.72
        : regionKey === "ybd"
          ? 0.85
          : regionKey === "mapo"
            ? 0.65
            : regionKey === "songpa"
              ? 0.68
              : regionKey === "bundang"
                ? 0.62
                : regionKey === "cbd"
                  ? 0.9
                  : 1.4;
  const krw = (eok: number) => Math.round(eok * scale * 100_000_000);
  // 9월 10건(800억 · 최고가 150억 · 제외 650억 기준), 10월 9건(1,100억 · 최고가 490억 · 제외 610억 기준) 비례 구조
  const sepPricesEok = [150, 95, 85, 80, 75, 70, 68, 65, 62, 50];
  const octPricesEok = [490, 95, 88, 82, 78, 72, 68, 64, 63];

  const rows: TrendRawTransaction[] = [];
  sepPricesEok.forEach((p, idx) => {
    rows.push({
      id: `syn-${regionKey}-sep-${idx}`,
      sigungu_code: code,
      transaction_date: `2026-09-${String(idx + 3).padStart(2, "0")}`,
      transaction_price: krw(p),
      building_area: 480 + idx * 35,
      building_type: "일반",
      cdeal_type: "",
    });
  });
  octPricesEok.forEach((p, idx) => {
    rows.push({
      id: `syn-${regionKey}-oct-${idx}`,
      sigungu_code: code,
      transaction_date: `2026-10-${String(idx + 2).padStart(2, "0")}`,
      transaction_price: krw(p),
      building_area: 510 + idx * 32,
      building_type: "일반",
      cdeal_type: "",
    });
  });
  // 해제 거래 1건 포함(집계 시 자동 제외 검증용)
  rows.push({
    id: `syn-${regionKey}-cancel`,
    sigungu_code: code,
    transaction_date: "2026-10-20",
    transaction_price: krw(180),
    building_area: 620,
    building_type: "일반",
    cdeal_type: "O",
    correction_state: "cancelled",
  });
  return rows;
}

export async function loadTrendDatasetsFromSupabase(
  supabase: SupabaseClient,
  regionKey: R22CanonicalRegionKey,
): Promise<{
  transactions: TrendRawTransaction[];
  macroRows: LiveMacroRow[];
  rentalRows: TrendRentalRow[];
  seoulRentalRows: TrendRentalRow[];
  ronePoints: UnifiedRoneSubmarketPoint[];
  relatedNews: UnifiedRelatedNewsItem[];
  signals: TrendMarketSignal[];
  semasStoreCount: number | null;
  storyCount: number;
  hasLiveTx: boolean;
  delayed: boolean;
}> {
  const snapshot = await loadUnifiedRegionalMarketSnapshot(supabase, regionKey);
  return {
    transactions: snapshot.transactions,
    macroRows: snapshot.macroRows,
    rentalRows: snapshot.rentalRows,
    seoulRentalRows: snapshot.seoulRentalRows,
    ronePoints: snapshot.ronePoints,
    relatedNews: snapshot.relatedNews,
    signals: snapshot.signals,
    semasStoreCount: snapshot.semasStoreCount,
    storyCount: snapshot.storyCount,
    hasLiveTx: snapshot.hasLiveTx,
    delayed: snapshot.delayed,
  };
}

export function buildLiveTrendAnalyses(
  input: TrendBuildInput & {
    macroRows?: Array<{ series_code: string; period_label: string; value: number }>;
    rentalRows?: readonly TrendRentalRow[];
    storyCount?: number;
  } = {},
): TrendAnalysisDetail[] {
  const regionRes = resolveSupportedTrendRegion(input.regionKey);
  if (!regionRes.ok) {
    throw new Error(`UNSUPPORTED_REGION_SCOPE:${regionRes.requested}`);
  }
  const regionKey = regionRes.regionKey;
  const regionLabel = regionRes.label;
  const population: TrendPopulation = input.population ?? "whole_ge5";
  const excludeLargest = Boolean(input.excludeLargest);
  const bookmarked = input.bookmarkedIds ?? new Set<string>();
  const hasExplicitAsOf = Boolean(input.asOfIso);
  const hasOverride = Array.isArray(input.transactionsOverride);
  const usingSynthetic = !hasOverride && input.syntheticFallbackAllowed !== false;
  const txRows: readonly TrendRawTransaction[] = hasOverride
    ? input.transactionsOverride!
    : usingSynthetic
      ? buildSyntheticLedgerSeed(regionKey)
      : [];
  const asOfIso = input.asOfIso ?? (usingSynthetic ? "2026-10-31T00:00:00Z" : new Date().toISOString());
  const reviewAfterMs = Date.parse(asOfIso);
  const reviewAfterIso = Number.isFinite(reviewAfterMs)
    ? new Date(reviewAfterMs + 30 * 86_400_000).toISOString()
    : new Date(Date.now() + 30 * 86_400_000).toISOString();

  const windowPlan = resolveDynamicTxWindows({
    windowMode: input.windowMode,
    asOfIso,
    txRows,
    hasExplicitAsOf,
  });
  const curLabel = windowPlan.current.label;
  const prevLabel = windowPlan.previous.label;
  const curTableLabel = windowPlan.current.tablePeriodLabel;
  const prevTableLabel = windowPlan.previous.tablePeriodLabel;
  const periodCompareText = windowPlan.isMonthWindow ? "전월" : prevLabel;
  const chartUnitPrefix = windowPlan.isMonthWindow ? "월별" : "기간별";

  const sourceRefsBase: TrendSourceRef[] = [
    {
      id: `src-molit-${regionKey}`,
      upstreamId: "molit_whole_building_tx",
      version: windowPlan.sourceVersion,
      knownAt: asOfIso,
      rights: "derived_allowed",
      agency: "국토교통부",
      datasetName: "상업·업무용 실거래가 공개시스템(계약일 기준)",
    },
  ];

  // ── 1. 거래액·건수 집중 및 최고가 제외 분석 (tx_concentration) ──
  const txAnalysisId = `trend:${regionKey}:tx_concentration:${population}`;
  const ledger1 = buildP1TxContractFromLedger({
    analysisId: txAnalysisId,
    revision: input.revisionOverride ?? 2,
    regionKey,
    population,
    asOf: asOfIso,
    reviewAfter: reviewAfterIso,
    synthetic: usingSynthetic,
    sourceRefs: sourceRefsBase,
    rows: txRows,
    currentWindow: {
      start: windowPlan.current.start,
      endExclusive: windowPlan.current.endExclusive,
      completeness: input.completenessOverride ?? windowPlan.current.defaultCompleteness,
    },
    previousWindow: {
      start: windowPlan.previous.start,
      endExclusive: windowPlan.previous.endExclusive,
      completeness: input.completenessOverride ?? windowPlan.previous.defaultCompleteness,
    },
    mode: "tx_concentration",
    question: `${regionLabel} ${curLabel} 거래액이 늘었거나 줄어든 이유는 소수 대형 거래 때문인가, 전반적 거래 증가 때문인가?`,
  });

  const c1 = ledger1.currentAgg;
  const p1 = ledger1.previousAgg;
  const provisionalAgg = windowPlan.provisionalWindow
    ? aggregateLedgerWindow({
        rows: txRows,
        codeSet: R22_REGION_SCOPE_MAP[regionKey].codeSet,
        population,
        start: windowPlan.provisionalWindow.start,
        endExclusive: windowPlan.provisionalWindow.endExclusive,
        completeness: "provisional",
      })
    : null;
  const provNote =
    provisionalAgg && provisionalAgg.count > 0
      ? ` · 최근 30일(속보) ${provisionalAgg.count}건·${formatEokManwon(provisionalAgg.totalKrw)} 추가 확인`
      : "";
  const corpShareNote =
    c1.buyerKnownCount >= 3 && c1.corpBuyerRatioPct !== null
      ? ` · 법인 매수 ${c1.corpBuyerRatioPct}%`
      : "";
  const curDisplayKrw = excludeLargest ? c1.exLargestTotalKrw : c1.totalKrw;
  const prevDisplayKrw = excludeLargest ? p1.exLargestTotalKrw : p1.totalKrw;
  const activeDeltaKrw = curDisplayKrw - prevDisplayKrw;
  const totalPctVal =
    p1.totalKrw > 0
      ? ((c1.totalKrw - p1.totalKrw) / p1.totalKrw) * 100
      : null;
  const totalPctStr =
    totalPctVal !== null
      ? `${totalPctVal > 0 ? "+" : ""}${totalPctVal.toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
      : "비교 불가";
  const isNoData =
    (c1.count === 0 && p1.count === 0) ||
    (windowPlan.mode === "settled_30d" && c1.count === 0);
  const isDelayed = Boolean(input.delayedUpstream) || input.completenessOverride === "missing";
  const isProvisionalIncompleteWindow =
    !isDelayed &&
    !isNoData &&
    c1.completeness === "provisional" &&
    p1.count > 0 &&
    (c1.count === 0 || (p1.totalKrw > 0 && (c1.totalKrw - p1.totalKrw) / p1.totalKrw <= -0.5));

  const curEok = Math.round(c1.totalKrw / 100_000_000);
  const prevEok = Math.round(p1.totalKrw / 100_000_000);
  const curExEok = Math.round(c1.exLargestTotalKrw / 100_000_000);
  const prevExEok = Math.round(p1.exLargestTotalKrw / 100_000_000);
  const diffExEok = curExEok - prevExEok;
  const popShort = population === "whole_30_500" ? "30~500억 원" : "5억 원 이상";
  const totalCancelledExcluded = c1.cancelledExcludedCount + p1.cancelledExcludedCount;
  const cancelledExclusionNote =
    c1.cancelledExcludedCount > 0
      ? `계약 해제 ${c1.cancelledExcludedCount}건 자동 제외`
      : totalCancelledExcluded > 0
        ? `해제 ${totalCancelledExcluded}건 자동 제외`
        : "해제 거래 없음";

  const curSettledLabel = curLabel.includes("확정") ? curLabel : `${curLabel} 확정`;
  const prevSettledLabel = prevLabel.includes("확정") ? prevLabel : `${prevLabel} 확정`;
  const txFactLine = isDelayed
    ? `${regionLabel} ${curLabel} 실거래 원장 수집이 지연돼 현재 집계를 보류했습니다.`
    : isNoData
      ? p1.count > 0
        ? `${regionLabel} ${popShort} 구간에서 ${curSettledLabel} 통건물 거래는 없었습니다(${prevLabel} ${p1.count}건·${formatEokManwon(prevDisplayKrw)}).`
        : `${regionLabel} ${popShort} 구간에서 ${prevLabel}·${curSettledLabel} 통건물 거래가 확인되지 않았습니다.`
      : isProvisionalIncompleteWindow
        ? `${regionLabel} ${curLabel}은 신고 기한(계약 후 30일) 내 잠정 집계 중(현재 확인 ${c1.count}건)이며, ${prevLabel} 확정 거래는 ${prevEok.toLocaleString("ko-KR")}억 원(${p1.count}건)입니다.`
        : excludeLargest
          ? `${regionLabel} 두 기간 최고가 1건씩 제외 시 ${curLabel} 거래액은 ${curExEok.toLocaleString("ko-KR")}억 원으로 ${prevLabel}과 ${diffExEok === 0 ? "동일했습니다" : `비교해 ${Math.abs(diffExEok).toLocaleString("ko-KR")}억 원 ${diffExEok > 0 ? "늘었습니다" : "적습니다"}`}.`
          : `${regionLabel} ${curLabel} 거래액은 ${curEok.toLocaleString("ko-KR")}억 원(${c1.count}건)으로 ${prevLabel}(${prevEok.toLocaleString("ko-KR")}억 원·${p1.count}건) 대비 ${curEok === prevEok ? "변동이 없었습니다" : `${Math.abs(curEok - prevEok).toLocaleString("ko-KR")}억 원 ${curEok > prevEok ? "늘었습니다" : "줄었습니다"}`}.`;

  const txDetail: TrendAnalysisDetail = {
    analysisId: txAnalysisId,
    revision: ledger1.contract.revision,
    topicKey: "tx_concentration",
    topicLabel: "거래 규모",
    topicGroup: "거래·가격",
    regionKey,
    regionLabel,
    periodLabel: curLabel,
    headline: isDelayed
      ? `${regionLabel} 실거래 자료 수집이 지연되고 있습니다`
      : isNoData
        ? `${regionLabel} ${curLabel} 통건물 거래 없음`
        : isProvisionalIncompleteWindow
          ? `${regionLabel} ${curLabel} 신고 집계 진행 중 (현재 ${c1.count}건 확인)`
          : excludeLargest
            ? `최고가 1건씩 빼면 ${diffExEok === 0 ? "전기와 동일합니다" : diffExEok > 0 ? `${diffExEok.toLocaleString("ko-KR")}억 원 증가` : `${Math.abs(diffExEok).toLocaleString("ko-KR")}억 원 적습니다`}`
            : `거래액은 ${curEok > prevEok ? `${(curEok - prevEok).toLocaleString("ko-KR")}억 원 늘고` : curEok < prevEok ? `${(prevEok - curEok).toLocaleString("ko-KR")}억 원 줄고` : `전기와 같은 ${curEok.toLocaleString("ko-KR")}억 원이며`}, 건수는 ${c1.count === p1.count ? `전기와 같은 ${c1.count}건입니다` : c1.count > p1.count ? `${c1.count - p1.count}건 늘었습니다` : `${Math.abs(c1.count - p1.count)}건 줄었습니다`}`,
    subHeadline: isDelayed
      ? "국토교통부 실거래 연동 확인 뒤 다시 불러와 주세요."
      : isNoData
        ? p1.count > 0
          ? `${prevLabel} 확정 ${p1.count}건(${formatEokManwon(prevDisplayKrw)}) · 최근 30일 계약분은 법정 신고 기한(30일) 시차 미반영${provNote}`
          : `최근 30일 계약분은 법정 신고 기한(30일) 시차 미반영 · 타 권역 수치로 대체하지 않음${provNote}`
        : isProvisionalIncompleteWindow
          ? `계약 후 30일 신고 기한 내 잠정 집계로 전월 대비 증감률 비교를 보류합니다 · ${prevLabel} 확정 ${p1.count}건(${formatEokManwon(prevDisplayKrw)})`
          : `${curLabel} 최고가 거래 ${formatEokManwon(c1.largestKrw)} · ${cancelledExclusionNote}${corpShareNote}${provNote}`,
    shortTitle: "거래액 집중과 최고가 제외",
    asOf: asOfIso,
    state: isDelayed || isNoData || isProvisionalIncompleteWindow ? "withheld" : ledger1.contract.state,
    availabilityState: isDelayed
      ? "delayed"
      : isNoData
        ? "no_data"
        : isProvisionalIncompleteWindow
          ? "withheld"
          : input.revisedFromLabel
            ? "revised"
            : "ready",
    synthetic: usingSynthetic,
    provisional: c1.completeness === "provisional",
    revisedFrom: input.revisedFromLabel ?? null,
    bookmarked: bookmarked.has(txAnalysisId),
    reasonCodes: ledger1.contract.reasonCodes,
    contract: ledger1.contract,
    excludeLargestSupported: true,
    populationToggleSupported: true,
    activePopulation: population,
    excludeLargest,
    kpis: [
      {
        label: excludeLargest ? `${curLabel} 거래액(최고가 제외)` : `${curLabel} 거래액`,
        value: isDelayed
          ? "수집 지연"
          : isNoData
            ? "거래 없음"
            : isProvisionalIncompleteWindow
              ? c1.count === 0
                ? "신고 집계 중"
                : `${formatEokManwon(curDisplayKrw)} (잠정)`
              : formatEokManwon(curDisplayKrw),
        deltaText: isDelayed
          ? "재조회 필요"
          : isNoData
            ? p1.count > 0
              ? `${prevSettledLabel} ${p1.count}건(${formatEokManwon(prevDisplayKrw)})${provisionalAgg && provisionalAgg.count > 0 ? ` · 최근 30일 잠정 신고 ${provisionalAgg.count}건(${formatEokManwon(provisionalAgg.totalKrw)})` : ""}`
              : `${prevLabel} 0건 · ${curLabel} 0건${provisionalAgg && provisionalAgg.count > 0 ? ` · 최근 30일 잠정 신고 ${provisionalAgg.count}건(${formatEokManwon(provisionalAgg.totalKrw)})` : ""}`
            : isProvisionalIncompleteWindow
              ? `30일 신고 기한 내 잠정치 (${prevLabel} 확정 ${formatEokManwon(prevDisplayKrw)})`
              : excludeLargest
                ? diffExEok === 0
                  ? `${prevLabel} ${formatEokManwon(prevDisplayKrw)} 대비 변동 없음`
                  : `${prevLabel} ${formatEokManwon(prevDisplayKrw)} 대비 ${diffExEok > 0 ? "+" : ""}${diffExEok.toLocaleString("ko-KR")}억 원`
                : curEok === prevEok
                  ? `${periodCompareText} 대비 보합 (변동 없음)`
                  : `${periodCompareText} 대비 ${totalPctStr} (${curEok - prevEok > 0 ? "+" : ""}${(curEok - prevEok).toLocaleString("ko-KR")}억 원)`,
        tone: isDelayed || isNoData || isProvisionalIncompleteWindow ? "warn" : activeDeltaKrw >= 0 ? "positive" : "negative",
      },
      {
        label: `${curLabel} 거래 건수`,
        value: isDelayed ? "수집 지연" : isProvisionalIncompleteWindow ? `확인 ${c1.count}건(잠정)` : `${c1.count}건`,
        deltaText: isDelayed
          ? "확인 대기"
          : isProvisionalIncompleteWindow
            ? `${prevLabel} 확정 ${p1.count}건`
            : c1.count === p1.count
              ? `${periodCompareText}(${p1.count}건)과 동일 (변동 없음)`
              : `${periodCompareText}(${p1.count}건) 대비 ${c1.count > p1.count ? `+${c1.count - p1.count}건` : `${c1.count - p1.count}건`}`,
        tone: isDelayed || isProvisionalIncompleteWindow ? "warn" : c1.count >= p1.count ? "positive" : "negative",
      },
    ],
    chartTitle: excludeLargest
      ? `${chartUnitPrefix} 거래액(최고가 1건 제외)`
      : `${chartUnitPrefix} 거래액(전체 vs 최고가 1건)`,
    unit: "억 원",
    bars: [
      {
        label: prevLabel,
        totalValue: Math.round(prevDisplayKrw / 100_000_000),
        baseValue: prevExEok,
        largestValue: excludeLargest ? 0 : Math.round(p1.largestKrw / 100_000_000),
        displayTotal: `${Math.round(prevDisplayKrw / 100_000_000).toLocaleString("ko-KR")}억 원`,
        displaySub: `${p1.count}건`,
      },
      {
        label: curLabel,
        totalValue: Math.round(curDisplayKrw / 100_000_000),
        baseValue: curExEok,
        largestValue: excludeLargest ? 0 : Math.round(c1.largestKrw / 100_000_000),
        displayTotal: `${Math.round(curDisplayKrw / 100_000_000).toLocaleString("ko-KR")}억 원`,
        displaySub: `${c1.count}건`,
      },
    ],
    tableColumns: ["기간", "전체 거래액", "최고가 1건", "제외 후 거래액", "건수"],
    tableRows: [
      {
        periodLabel: prevTableLabel,
        primaryText: formatEokManwon(p1.totalKrw),
        secondaryText: formatEokManwon(p1.largestKrw),
        tertiaryText: formatEokManwon(p1.exLargestTotalKrw),
        sampleCount: p1.count,
      },
      {
        periodLabel: curTableLabel,
        primaryText: formatEokManwon(c1.totalKrw),
        secondaryText: formatEokManwon(c1.largestKrw),
        tertiaryText: formatEokManwon(c1.exLargestTotalKrw),
        sampleCount: c1.count,
      },
      ...(provisionalAgg && windowPlan.provisionalWindow
        ? [
            {
              periodLabel: `${windowPlan.provisionalWindow.tablePeriodLabel} (속보)`,
              primaryText: provisionalAgg.count > 0 ? `${formatEokManwon(provisionalAgg.totalKrw)} (잠정)` : "신고 집계 중",
              secondaryText: provisionalAgg.largestKrw > 0 ? formatEokManwon(provisionalAgg.largestKrw) : "—",
              tertiaryText: provisionalAgg.exLargestTotalKrw > 0 ? formatEokManwon(provisionalAgg.exLargestTotalKrw) : "—",
              sampleCount: provisionalAgg.count,
            },
          ]
        : []),
    ],
    explanationHeading: excludeLargest ? "최고가 1건 제외 기준 비교" : "최고가 거래를 빼면 어떨까요?",
    explanationBody:
      c1.count <= 1 || p1.count <= 1
        ? `${prevLabel}(${prevEok.toLocaleString("ko-KR")}억 원, ${p1.count}건)과 ${curLabel}(${curEok.toLocaleString("ko-KR")}억 원, ${c1.count}건) 중 거래가 1건 이하인 기간이 있어 최고가 1건 제외 비교를 생략했습니다.`
        : `${prevLabel}(${prevEok.toLocaleString("ko-KR")}억 원, 최고가 ${Math.round(p1.largestKrw / 100_000_000).toLocaleString("ko-KR")}억 원 제외 시 ${prevExEok.toLocaleString("ko-KR")}억 원)과 ${curLabel}(${curEok.toLocaleString("ko-KR")}억 원, 최고가 ${Math.round(c1.largestKrw / 100_000_000).toLocaleString("ko-KR")}억 원 제외 시 ${curExEok.toLocaleString("ko-KR")}억 원)의 차이는 ${diffExEok >= 0 ? "+" : ""}${diffExEok.toLocaleString("ko-KR")}억 원입니다.`,
    formulaNote: `산식: 제외 후 증감 = (${curLabel} 합계 − ${curLabel} 최고가) − (${prevLabel} 합계 − ${prevLabel} 최고가) = ${curExEok.toLocaleString("ko-KR")} − ${prevExEok.toLocaleString("ko-KR")} = ${diffExEok.toLocaleString("ko-KR")}억 원`,
    exclusionNote: `${ledger1.contract.caveat}${totalCancelledExcluded > 0 ? ` · ${cancelledExclusionNote}` : ""}`,
    previews: {
      magazine: {
        eligibleCadences: ["weekly", "monthly"],
        ineligibleReasons: {
          daily: "일간호는 오늘 새로 공표되거나 정정된 사실만 편성합니다.",
        },
        channel: "real_estate",
        buyer: buildValidatedRoleCopy({
          title: excludeLargest
            ? `${regionLabel} ${curLabel} 통건물 ${c1.count}건·${curExEok.toLocaleString("ko-KR")}억 (최고가 제외)`
            : `${regionLabel} ${curLabel} 통건물 ${c1.count}건·${curEok.toLocaleString("ko-KR")}억 거래`,
          factLine: txFactLine,
          preferredAdvice: "예산 구간의 유사 거래를 구분해 보시길 권합니다.",
          fallbackAdvices: ["예산별 거래를 확인하세요.", "매입가를 비교하세요."],
        }),
        owner: buildValidatedRoleCopy({
          title: excludeLargest
            ? `${regionLabel} ${curLabel} 통건물 ${c1.count}건·${curExEok.toLocaleString("ko-KR")}억 (최고가 제외)`
            : `${regionLabel} ${curLabel} 통건물 ${c1.count}건·${curEok.toLocaleString("ko-KR")}억 거래`,
          factLine: txFactLine,
          preferredAdvice: "유사 규모 매각 사례를 먼저 확인하실 때입니다.",
          fallbackAdvices: ["매도 호가를 점검하세요.", "시세를 비교하세요."],
        }),
      },
      im: {
        marketNoteTitle: `${regionLabel} 권역 최근 실거래 집중도 참고`,
        marketNoteBody: `${txFactLine} 대상 매물의 가격·임대현황·수익성은 개별 실사 자료로 별도 판단합니다.`,
        scopeLine: `${R22_REGION_SCOPE_MAP[regionKey].scopeLabel} · ${popShort} · 기준일 ${asOfIso.slice(0, 10)}`,
      },
      dealcards: {
        privateChecklistTitle: "딜카드 내부 점검 메모(비공개)",
        privateChecklistMemo: `[내부 확인] ${regionLabel} ${popShort} 기준 비교 거래 면적·해제 여부를 확인하세요. 권역 평균을 개별 매물 수익률로 기재하지 마세요.`,
        publicLeakBlocked: true,
      },
      inbox: {
        buyer: `문의하신 ${regionLabel} 상업용 빌딩 시장 동향을 공유드립니다. ${txFactLine} 희망 예산 구간의 실제 거래와 함께 살펴보시면 좋습니다.`,
        owner: `${regionLabel} 최근 거래 동향을 정리해 안내드립니다. ${txFactLine} 보유 건물 평가 시 유사 면적대 사례를 함께 비교해 보시면 좋습니다.`,
        deliveryPolicy: "draft_only",
      },
    },
  };

  // ── 2. 권역별 연면적 평당가 & 표본 한계 (price_per_pyeong) ──
  const pyAnalysisId = `trend:${regionKey}:price_per_pyeong:${population}`;
  const ledger2 = buildP1TxContractFromLedger({
    analysisId: pyAnalysisId,
    revision: 1,
    regionKey,
    population,
    asOf: asOfIso,
    reviewAfter: reviewAfterIso,
    synthetic: usingSynthetic,
    sourceRefs: sourceRefsBase,
    rows: txRows,
    currentWindow: {
      start: windowPlan.current.start,
      endExclusive: windowPlan.current.endExclusive,
      completeness: input.completenessOverride ?? windowPlan.current.defaultCompleteness,
    },
    previousWindow: {
      start: windowPlan.previous.start,
      endExclusive: windowPlan.previous.endExclusive,
      completeness: input.completenessOverride ?? windowPlan.previous.defaultCompleteness,
    },
    mode: "price_per_pyeong",
    question: `${regionLabel} ${curLabel} 통건물 연면적 3.3㎡(평)당 가격 중앙값은 충분한 표본으로 산출 가능한가?`,
  });
  const pyCount = ledger2.currentAgg.areaValidCount;
  const pyWithheld = pyCount < 3;
  const pyUnderFiveRange = pyCount >= 3 && pyCount < 5;
  const pySmallSample = pyCount >= 3 && pyCount <= 6;
  const pyManwon = ledger2.currentAgg.medianPricePerPyungKrw
    ? Math.round(ledger2.currentAgg.medianPricePerPyungKrw / 10_000)
    : null;
  const pyMinManwon = ledger2.currentAgg.minPricePerPyungKrw
    ? Math.round(ledger2.currentAgg.minPricePerPyungKrw / 10_000)
    : pyManwon;
  const pyMaxManwon = ledger2.currentAgg.maxPricePerPyungKrw
    ? Math.round(ledger2.currentAgg.maxPricePerPyungKrw / 10_000)
    : pyManwon;
  const landPyCount = ledger2.currentAgg.landAreaValidCount;
  const hasLandPy =
    landPyCount >= 1 &&
    ledger2.currentAgg.medianLandPricePerPyungKrw !== null;
  const landPySmall = landPyCount < 5;
  const formatUnitPy = (krw: number | null): string => formatCrePyUnitPriceFromKrw(krw);
  const prevLandPyCount = ledger2.previousAgg.landAreaValidCount;
  const prevLandPyDisplay =
    prevLandPyCount >= 1 && ledger2.previousAgg.medianLandPricePerPyungKrw !== null
      ? prevLandPyCount === 1
        ? `${formatUnitPy(ledger2.previousAgg.medianLandPricePerPyungKrw)} (단일 1건)`
        : prevLandPyCount < 5 &&
            ledger2.previousAgg.minLandPricePerPyungKrw !== null &&
            ledger2.previousAgg.maxLandPricePerPyungKrw !== null
          ? formatUnitPy(ledger2.previousAgg.minLandPricePerPyungKrw) ===
            formatUnitPy(ledger2.previousAgg.maxLandPricePerPyungKrw)
            ? `${formatUnitPy(ledger2.previousAgg.minLandPricePerPyungKrw)} (${prevLandPyCount}건)`
            : `${formatUnitPy(ledger2.previousAgg.minLandPricePerPyungKrw).replace(/\/평$/, "")}~${formatUnitPy(ledger2.previousAgg.maxLandPricePerPyungKrw)} (${prevLandPyCount}건 범위)`
          : `중앙값 ${formatUnitPy(ledger2.previousAgg.medianLandPricePerPyungKrw)} (표본 ${prevLandPyCount}건)`
      : null;
  const landPyDisplay = hasLandPy
    ? landPyCount === 1
      ? `${formatUnitPy(ledger2.currentAgg.medianLandPricePerPyungKrw)} (단일 1건)`
      : landPySmall &&
          ledger2.currentAgg.minLandPricePerPyungKrw !== null &&
          ledger2.currentAgg.maxLandPricePerPyungKrw !== null
        ? formatUnitPy(ledger2.currentAgg.minLandPricePerPyungKrw) ===
          formatUnitPy(ledger2.currentAgg.maxLandPricePerPyungKrw)
          ? `${formatUnitPy(ledger2.currentAgg.minLandPricePerPyungKrw)} (${landPyCount}건)`
          : `${formatUnitPy(ledger2.currentAgg.minLandPricePerPyungKrw).replace(/\/평$/, "")}~${formatUnitPy(ledger2.currentAgg.maxLandPricePerPyungKrw)} (${landPyCount}건 범위)`
        : `중앙값 ${formatUnitPy(ledger2.currentAgg.medianLandPricePerPyungKrw)} (표본 ${landPyCount}건)`
    : null;
  const gfaPyRangeOrMedianDisplay = !pyWithheld
    ? pyUnderFiveRange && pyMinManwon !== null && pyMaxManwon !== null
      ? pyMinManwon === pyMaxManwon
        ? `${pyMinManwon.toLocaleString("ko-KR")}만 원/평 (${pyCount === 1 ? "단일 1건" : `${pyCount}건`})`
        : `${pyMinManwon.toLocaleString("ko-KR")}만~${pyMaxManwon.toLocaleString("ko-KR")}만 원/평 (${pyCount}건 범위)`
      : `중앙값 ${pyManwon?.toLocaleString("ko-KR")}만 원/평 (표본 ${pyCount}건)`
    : null;
  const useLandAsPrimary =
    windowPlan.mode === "settled_30d" && hasLandPy && landPyCount >= 1;
  const pyFactLine = useLandAsPrimary
    ? `${regionLabel} ${curLabel} 대지 평당가는 ${landPyDisplay}${!pyWithheld && gfaPyRangeOrMedianDisplay ? ` · 연면적 ${gfaPyRangeOrMedianDisplay}` : ""}입니다.`
    : pyWithheld
      ? pyCount === 0
        ? `${regionLabel} ${curLabel} 집계된 통건물 거래가 없어 단위면적 단가를 산출하지 않았습니다.`
        : `${regionLabel} ${curLabel} 연면적 확인 거래가 ${pyCount}건이어서 단가 추세 판단을 보류했습니다.`
      : `${regionLabel} ${curLabel} 통건물 연면적 평당가는 ${gfaPyRangeOrMedianDisplay}입니다.`;

  const pyDetail: TrendAnalysisDetail = {
    analysisId: pyAnalysisId,
    revision: 1,
    topicKey: "price_per_pyeong",
    topicLabel: "단위면적 가격",
    topicGroup: "거래·가격",
    regionKey,
    regionLabel,
    periodLabel: curLabel,
    headline: useLandAsPrimary
      ? `${regionLabel} ${curLabel} 대지 평당가 ${landPyDisplay}`
      : pyWithheld
        ? pyCount === 0
          ? `${regionLabel} ${curSettledLabel} 거래가 없어 평당가 산출 보류`
          : `${regionLabel} ${curLabel} 연면적 확인 ${pyCount}건(단가 비교 표본 부족)`
        : pySmallSample
          ? `${regionLabel} ${curLabel} 연면적 평당가 ${gfaPyRangeOrMedianDisplay} (소표본 ${pyCount}건 주의)`
          : `${regionLabel} ${curLabel} 연면적 평당가 ${gfaPyRangeOrMedianDisplay}`,
    subHeadline: useLandAsPrimary
      ? `대지 확인 ${landPyCount}건(${landPyCount === 1 ? "단일 관측" : landPySmall ? "5건 미만 범위 표기" : "중앙값 기준"})${!pyWithheld && pyManwon ? ` · 연면적 ${gfaPyRangeOrMedianDisplay}` : ""}`
      : pyWithheld
        ? pyCount === 0
          ? prevLandPyDisplay
            ? `해당 확정 구간 거래 없음 · ${prevSettledLabel} 대지 평당가 참고: ${prevLandPyDisplay}`
            : `해당 확정 구간 거래 없음 — 타 권역 수치로 대체하지 않습니다.`
          : `연면적 확인 표본 3건 미만 — 타 권역 값으로 대체하지 않습니다.`
        : `연면적 확인 표본 ${pyCount}건 · ${pyUnderFiveRange ? "5건 미만 범위 기준" : "중앙값 기준"}`,
    shortTitle: useLandAsPrimary ? "대지·연면적 평당가" : "연면적 평당가와 표본 기준",
    asOf: asOfIso,
    state: useLandAsPrimary ? "verified" : pyWithheld ? "withheld" : ledger2.contract.state,
    availabilityState: useLandAsPrimary ? "ready" : pyWithheld ? "withheld" : "ready",
    synthetic: usingSynthetic,
    provisional: useLandAsPrimary ? false : pyWithheld || ledger2.currentAgg.completeness === "provisional",
    bookmarked: bookmarked.has(pyAnalysisId),
    reasonCodes: useLandAsPrimary
      ? ledger2.contract.reasonCodes.filter((c) => c !== "INSUFFICIENT_AREA_SAMPLE")
      : ledger2.contract.reasonCodes,
    contract: ledger2.contract,
    excludeLargestSupported: false,
    populationToggleSupported: true,
    activePopulation: population,
    excludeLargest: false,
    kpis: useLandAsPrimary
      ? [
          {
            label: `${curLabel} 대지 평당가`,
            value: landPyDisplay!,
            deltaText: `대지 확인 ${landPyCount}건${landPyCount === 1 ? " (단일)" : landPySmall ? " (범위)" : " (중앙값)"}`,
            tone: landPySmall ? "warn" : "neutral",
          },
          {
            label: `${curLabel} 연면적 평당가`,
            value:
              !pyWithheld && gfaPyRangeOrMedianDisplay
                ? gfaPyRangeOrMedianDisplay
                : `표본 ${pyCount}건`,
            deltaText: `연면적 확인 ${pyCount}건`,
            tone: pyWithheld ? "warn" : "neutral",
          },
        ]
      : [
          {
            label: pyUnderFiveRange ? `${curLabel} 연면적 평당가(범위)` : `${curLabel} 연면적 평당가`,
            value: pyWithheld
              ? pyCount === 0
                ? "거래 없음"
                : `표본 ${pyCount}건(중앙값 보류)`
              : gfaPyRangeOrMedianDisplay!,
            deltaText: `연면적 확인 ${pyCount}건`,
            tone: pyWithheld ? "warn" : pySmallSample ? "warn" : "neutral",
          },
      {
        label: prevLandPyDisplay && pyCount === 0 ? `${prevSettledLabel} 대지 평당가` : `${prevLabel} 평당가`,
        value:
          prevLandPyDisplay && pyCount === 0
            ? prevLandPyDisplay
            : ledger2.previousAgg.areaValidCount >= 5 && ledger2.previousAgg.medianPricePerPyungKrw
              ? `${Math.round(ledger2.previousAgg.medianPricePerPyungKrw / 10_000).toLocaleString("ko-KR")}만 원/평`
              : ledger2.previousAgg.areaValidCount >= 1 &&
                  ledger2.previousAgg.minPricePerPyungKrw &&
                  ledger2.previousAgg.maxPricePerPyungKrw
                ? `${Math.round(ledger2.previousAgg.minPricePerPyungKrw / 10_000).toLocaleString("ko-KR")}만~${Math.round(ledger2.previousAgg.maxPricePerPyungKrw / 10_000).toLocaleString("ko-KR")}만 원/평 (${ledger2.previousAgg.areaValidCount}건 범위)`
                : "거래 없음",
        deltaText:
          prevLandPyDisplay && pyCount === 0
            ? `${prevLabel} 대지 확인 ${prevLandPyCount}건`
            : `${prevLabel} 표본 ${ledger2.previousAgg.areaValidCount}건`,
        tone: "neutral",
      },
    ],
    // ChatGPT P03 Audit F-11 / 헌법 §3: 표본 5건 미만이면 차트·표 어디에도 중앙값을 노출하지 않는다.
    chartTitle:
      pyWithheld || pyCount < 5 || ledger2.previousAgg.areaValidCount < 5
        ? "연면적 확인 표본 건수"
        : `${chartUnitPrefix} 연면적 평당가 중앙값`,
    unit: pyWithheld || pyCount < 5 || ledger2.previousAgg.areaValidCount < 5 ? "건" : "만 원/평",
    bars: (() => {
      const useCountBars = pyWithheld || pyCount < 5 || ledger2.previousAgg.areaValidCount < 5;
      return [
        {
          label: prevLabel,
          totalValue: useCountBars
            ? ledger2.previousAgg.areaValidCount
            : Math.round((ledger2.previousAgg.medianPricePerPyungKrw ?? 0) / 10_000),
          baseValue: useCountBars
            ? ledger2.previousAgg.areaValidCount
            : Math.round((ledger2.previousAgg.medianPricePerPyungKrw ?? 0) / 10_000),
          largestValue: 0,
          displayTotal: useCountBars
            ? `${ledger2.previousAgg.areaValidCount}건`
            : `${Math.round((ledger2.previousAgg.medianPricePerPyungKrw ?? 0) / 10_000).toLocaleString("ko-KR")}만 원`,
        },
        {
          label: curLabel,
          totalValue: useCountBars ? ledger2.currentAgg.areaValidCount : (pyManwon ?? 0),
          baseValue: useCountBars ? ledger2.currentAgg.areaValidCount : (pyManwon ?? 0),
          largestValue: 0,
          displayTotal: useCountBars
            ? `${ledger2.currentAgg.areaValidCount}건`
            : `${(pyManwon ?? 0).toLocaleString("ko-KR")}만 원`,
        },
      ];
    })(),
    tableColumns: [
      "기간",
      "유효 표본",
      pyCount < 5 || ledger2.previousAgg.areaValidCount < 5
        ? "평당가 (5건 미만 범위)"
        : "평당가 중앙값",
      "판정",
    ],
    tableRows: [
      {
        periodLabel: prevTableLabel,
        primaryText: `${ledger2.previousAgg.areaValidCount}건`,
        secondaryText:
          ledger2.previousAgg.areaValidCount >= 5 && ledger2.previousAgg.medianPricePerPyungKrw
            ? `${Math.round(ledger2.previousAgg.medianPricePerPyungKrw / 10_000).toLocaleString("ko-KR")}만 원/평`
            : ledger2.previousAgg.areaValidCount >= 1 &&
                ledger2.previousAgg.minPricePerPyungKrw &&
                ledger2.previousAgg.maxPricePerPyungKrw
              ? `${Math.round(ledger2.previousAgg.minPricePerPyungKrw / 10_000).toLocaleString("ko-KR")}만~${Math.round(ledger2.previousAgg.maxPricePerPyungKrw / 10_000).toLocaleString("ko-KR")}만 원/평 (${ledger2.previousAgg.areaValidCount}건 범위)`
              : "거래 없음",
        tertiaryText:
          ledger2.previousAgg.areaValidCount < 3
            ? "산출 보류"
            : ledger2.previousAgg.areaValidCount < 5
              ? "범위 표기(<5건)"
              : "산출 완료",
      },
      {
        periodLabel: curTableLabel,
        primaryText: `${ledger2.currentAgg.areaValidCount}건`,
        secondaryText: pyWithheld
          ? pyCount === 0
            ? "거래 없음"
            : "보류(<3건)"
          : pyCount < 5 && pyMinManwon && pyMaxManwon
            ? `${pyMinManwon.toLocaleString("ko-KR")}만~${pyMaxManwon.toLocaleString("ko-KR")}만 원/평 (${pyCount}건 범위)`
            : `${(pyManwon ?? 0).toLocaleString("ko-KR")}만 원/평`,
        tertiaryText: pyWithheld
          ? "산출 보류"
          : pyCount < 5
            ? "범위 표기(<5건)"
            : pySmallSample
              ? "소표본 주의(5~6건)"
              : "정상",
      },
    ],
    explanationHeading: pyWithheld ? "가격을 표시하지 않는 이유" : "평당가 해석 시 유의점",
    explanationBody: pyWithheld
      ? "연면적이 확인된 통건물 거래가 3건 미만이면 1~2건의 편향으로 평당가가 왜곡되므로 산출을 보류합니다. 타 권역 수치로 대신 채우지 않습니다."
      : pySmallSample
        ? `유효 표본이 ${ledger2.currentAgg.areaValidCount}건(3~6건)으로 적은 만큼 입지·연식 차이를 함께 확인해야 합니다.`
        : "통건물 연면적 기준 중앙값이므로 대지지분 비중·신축 여부에 따라 개별 건물 시세와 차이가 날 수 있습니다.",
    formulaNote: "산식: 거래금액 ÷ (연면적 ㎡ ÷ 3.3058) 배열의 중앙값 (유효 표본 >= 3건일 때만 산출)",
    exclusionNote: ledger2.contract.caveat,
    previews: {
      magazine: {
        eligibleCadences: pyWithheld ? [] : ["monthly"],
        ineligibleReasons: {
          daily: "기간 마감 표본 통계이므로 일간 카드에 편성하지 않습니다.",
          weekly: pyWithheld ? "표본 부족으로 보류된 지표는 원고에 적용할 수 없습니다." : "월·기간 단위 평당가 통계입니다.",
          monthly: pyWithheld ? "유효 표본 3건 미만 보류 상태이므로 월간 카드에 반영할 수 없습니다." : undefined,
        },
        channel: "real_estate",
        buyer: buildValidatedRoleCopy({
          title: `${regionLabel} ${curLabel} 평당가 ${pyManwon?.toLocaleString("ko-KR") ?? "보류"}만 원`,
          factLine: pyFactLine,
          preferredAdvice: "건물 용도와 대지 조건을 함께 확인하세요.",
          fallbackAdvices: ["개별 매물 면적을 확인하세요."],
        }),
        owner: buildValidatedRoleCopy({
          title: `${regionLabel} ${curLabel} 평당가 ${pyManwon?.toLocaleString("ko-KR") ?? "보류"}만 원`,
          factLine: pyFactLine,
          preferredAdvice: "유사 연식 건물의 호가와 비교해 보세요.",
          fallbackAdvices: ["매각 기준을 점검하세요."],
        }),
      },
      im: {
        marketNoteTitle: `${regionLabel} 권역 연면적 평당가 참고`,
        marketNoteBody: `${pyFactLine} 개별 건물의 적정 가치는 임대수익과 입지 특성으로 별도 검토합니다.`,
        scopeLine: `${R22_REGION_SCOPE_MAP[regionKey].scopeLabel} · 연면적 기준`,
      },
      dealcards: {
        privateChecklistTitle: "면적·평당가 내부 점검",
        privateChecklistMemo: `[내부 확인] ${pyWithheld ? "표본 부족(<3건) 권역이므로 권역 평당가 비교표 기재를 보류하세요." : "연면적 3.3㎡ 기준 단가와 대지 평당가를 혼용하지 않았는지 확인하세요."}`,
        publicLeakBlocked: true,
      },
      inbox: {
        buyer: `${regionLabel} 최근 평당가 동향을 전해드립니다. ${pyFactLine}`,
        owner: `${regionLabel} 단위면적 거래 동향 안내드립니다. ${pyFactLine}`,
        deliveryPolicy: "draft_only",
      },
    },
  };

  // ── 3~4: 실DB 기반 거시 금리(조달비용) & 상권 공실률·임대지수 ──
  const normalizeYm = (raw: string): string => {
    const digits = String(raw ?? "").replace(/[^0-9]/g, "");
    return digits.length === 6 ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}` : String(raw ?? "").trim();
  };
  const loanSeries = (input.macroRows ?? [])
    .filter((r) => ["BOK_CORP_LOAN_NEW", "CORP_LOAN_NEW"].includes(r.series_code) && Number.isFinite(Number(r.value)))
    .map((r) => ({ ym: normalizeYm(r.period_label), value: Number(r.value) }))
    .filter((r) => /^\d{4}-\d{2}$/.test(r.ym))
    .sort((a, b) => b.ym.localeCompare(a.ym));
  const ktb3ySeries = (input.macroRows ?? [])
    .filter((r) => ["BOK_KTB_3Y_DAILY", "BOK_KTB_3Y", "KTB_3Y"].includes(r.series_code) && Number.isFinite(Number(r.value)))
    .map((r) => ({ label: String(r.period_label ?? "").trim(), value: Number(r.value), code: r.series_code }))
    .filter((r) => Boolean(r.label))
    .sort((a, b) => b.label.localeCompare(a.label));
  const corpBondAaSeries = (input.macroRows ?? [])
    .filter((r) => ["BOK_CORP_BOND_AA3Y_DAILY", "BOK_CORP_BOND_AA3Y"].includes(r.series_code) && Number.isFinite(Number(r.value)))
    .map((r) => ({ label: String(r.period_label ?? "").trim(), value: Number(r.value) }))
    .filter((r) => Boolean(r.label))
    .sort((a, b) => b.label.localeCompare(a.label));
  const baseSeriesMap = new Map<string, number>();
  for (const r of input.macroRows ?? []) {
    if (!["BOK_BASE_RATE", "BASE_RATE"].includes(r.series_code) || !Number.isFinite(Number(r.value))) continue;
    const ym = normalizeYm(r.period_label);
    if (/^\d{4}-\d{2}$/.test(ym) && !baseSeriesMap.has(ym)) {
      baseSeriesMap.set(ym, Number(r.value));
    }
  }
  const latestBaseEntry = [...baseSeriesMap.entries()].sort((a, b) => b[0].localeCompare(a[0]))[0] ?? null;
  const allowSyntheticRates = input.syntheticFallbackAllowed !== false;
  const latestLoanEntry = loanSeries[0] ?? (allowSyntheticRates ? { ym: "2026-10", value: 4.55 } : null);
  const prevLoanEntry = loanSeries[1] ?? (allowSyntheticRates ? { ym: "2026-09", value: 4.49 } : latestLoanEntry);
  const latestKtb3y = ktb3ySeries[0] ?? null;
  const latestCorpBondAa = corpBondAaSeries[0] ?? null;
  const loanOct = latestLoanEntry?.value ?? 0;
  const loanSep = prevLoanEntry?.value ?? loanOct;
  const latestLoanYm = latestLoanEntry?.ym ?? "";
  const prevLoanYm = prevLoanEntry?.ym ?? latestLoanYm;
  const latestLoanMonthNum = latestLoanYm ? Number(latestLoanYm.slice(5, 7)) : 0;
  const prevLoanMonthNum = prevLoanYm ? Number(prevLoanYm.slice(5, 7)) : 0;
  const baseForLatestLoan =
    (latestLoanYm ? baseSeriesMap.get(latestLoanYm) : undefined) ??
    latestBaseEntry?.[1] ??
    (allowSyntheticRates ? 3.0 : null);
  const baseForPrevLoan =
    (prevLoanYm ? baseSeriesMap.get(prevLoanYm) : undefined) ?? baseForLatestLoan;
  const hasLiveBokRates = Boolean(latestLoanEntry) && baseForLatestLoan !== null;
  const baseOct = baseForLatestLoan ?? 0;
  const spreadBp = Math.round((loanOct - baseOct) * 100);
  const loanDeltaPp = loanOct - loanSep;
  const myMoney = hasLiveBokRates
    ? computeMyMoneyImpact({ annualRatePct: loanOct, ltvRatio: 0.6, rtiTarget: 1.5 })
    : null;
  const monthlyInterestManwon60Eok = Math.round((6_000_000_000 * (loanOct / 100)) / 12 / 10_000);
  const ktbNote = latestKtb3y ? ` · 국고채 3년 연 ${latestKtb3y.value.toFixed(2)}%` : "";
  const corpBondNote = latestCorpBondAa ? ` · 회사채(AA-) 연 ${latestCorpBondAa.value.toFixed(2)}%` : "";
  const rtiNote = myMoney
    ? ` · 월 이자의 1.5배(RTI 1.5배 기준) 필요 월 임대료 약 ${myMoney.rti15MinMonthlyRentPer100EokLabel}`
    : "";
  const baseNoticeNote =
    latestBaseEntry && latestLoanYm && latestBaseEntry[0] > latestLoanYm
      ? ` · ${Number(latestBaseEntry[0].slice(5, 7))}월 기준금리(연 ${latestBaseEntry[1].toFixed(2)}%) 반영 전 통계`
      : "";

  const latestRentalRow =
    input.rentalRows && input.rentalRows.length > 0
      ? [...input.rentalRows]
          .filter((r) => typeof r.vacancy_rate === "number" && Number.isFinite(r.vacancy_rate))
          .sort((a, b) => String(b.quarter ?? "").localeCompare(String(a.quarter ?? "")))[0]
      : undefined;
  const formatQuarterLabel = (q: string): string => {
    const clean = String(q ?? "").trim();
    const m = clean.match(/(\d{4})[-Q\s]*([1-4])/i);
    if (m) return `${m[1]}년 ${m[2]}분기`;
    return clean || "최신 분기";
  };
  const matchingSeoulRow = (() => {
    const rows = (input.seoulRentalRows ?? []).filter(
      (r) => typeof r.vacancy_rate === "number" && Number.isFinite(r.vacancy_rate),
    );
    if (rows.length === 0 || !latestRentalRow) return undefined;
    const regionSeries = String(latestRentalRow.series_code ?? "").trim().toUpperCase();
    const classifySeries = (code: string, sub?: string): "office" | "small_retail" | "medium_retail" | "unknown" => {
      const c = code.toUpperCase();
      const s = String(sub ?? "");
      if (c.includes("OFFICE") || /오피스/.test(s)) return "office";
      if (c.includes("SMALL") || /소규모/.test(s)) return "small_retail";
      if (c.includes("RETAIL") || c.includes("MEDIUM") || /중대형|상가/.test(s)) return "medium_retail";
      return "unknown";
    };
    const regionClass = classifySeries(regionSeries, latestRentalRow.submarket_label);
    const sameClassRows = rows.filter((r) => {
      const candSeries = String(r.series_code ?? "").trim().toUpperCase();
      if (regionSeries && candSeries) return candSeries === regionSeries;
      const candClass = classifySeries(candSeries, r.submarket_label);
      if (regionClass === "unknown" && candClass === "unknown") return true;
      return regionClass !== "unknown" && candClass === regionClass;
    });
    if (sameClassRows.length === 0) return undefined;
    if (latestRentalRow.quarter) {
      const exact = sameClassRows.find((r) => r.quarter === latestRentalRow.quarter);
      if (exact) return exact;
    }
    return [...sameClassRows].sort((a, b) => String(b.quarter ?? "").localeCompare(String(a.quarter ?? "")))[0];
  })();
  const hasLiveVacancy = typeof latestRentalRow?.vacancy_rate === "number";
  const vacRegionFallback =
    regionKey === "seongsu"
      ? 4.37
      : regionKey === "ybd"
        ? 1.19
        : regionKey === "songpa"
          ? 16.05
          : regionKey === "mapo"
            ? 8.39
            : 5.38;
  const vacRegion = hasLiveVacancy
    ? Number(latestRentalRow!.vacancy_rate)
    : allowSyntheticRates
      ? vacRegionFallback
      : null;
  const vacSeoulRaw =
    typeof matchingSeoulRow?.vacancy_rate === "number"
      ? Number(matchingSeoulRow.vacancy_rate)
      : !hasLiveVacancy && allowSyntheticRates
        ? regionKey === "seongsu" || regionKey === "mapo" || regionKey === "songpa"
          ? 9.9
          : 5.38
        : null;
  const liveRentIndex =
    typeof latestRentalRow?.rental_index === "number" && Number.isFinite(latestRentalRow.rental_index)
      ? Number(latestRentalRow.rental_index)
      : null;
  const rentalQuarterLabel = hasLiveVacancy
    ? formatQuarterLabel(latestRentalRow!.quarter)
    : allowSyntheticRates
      ? "참고 분기"
      : "집계 대기";
  const rawRentalSeries = String(latestRentalRow?.series_code ?? "").toUpperCase();
  const rawRentalSubLabel = String(latestRentalRow?.submarket_label ?? "");
  const vacancyAssetClassLabel =
    rawRentalSeries.includes("OFFICE") || /오피스/.test(rawRentalSubLabel)
      ? "오피스"
      : rawRentalSeries.includes("SMALL") || /소규모/.test(rawRentalSubLabel)
        ? "소규모 상가"
        : rawRentalSeries.includes("RETAIL") ||
            rawRentalSeries.includes("MEDIUM") ||
            /중대형|상가/.test(rawRentalSubLabel)
          ? "중대형 상가"
          : regionKey === "seongsu" || regionKey === "mapo" || regionKey === "songpa"
            ? "중대형 상가"
            : regionKey === "gbd" || regionKey === "cbd" || regionKey === "ybd" || regionKey === "bundang"
              ? "오피스"
              : "";
  const vacancyMetricNoun = vacancyAssetClassLabel ? `${vacancyAssetClassLabel} 공실률` : "공실률";
  const hasVacancyData = vacRegion !== null;
  const hasSeoulCompare =
    regionKey !== "seoul_all" && vacRegion !== null && vacSeoulRaw !== null;
  const vacDiffPp = hasSeoulCompare ? vacRegion - vacSeoulRaw : null;
  const vacDiffFormatted =
    vacDiffPp == null
      ? ""
      : Math.abs(vacDiffPp) < 0.005
        ? "동일(0.00%p)"
        : `${vacDiffPp > 0 ? "+" : ""}${vacDiffPp.toFixed(2)}%p`;
  const benchmarkRegionPrefix = regionKey === "bundang" ? "경기" : "서울";
  const benchmarkLabel = vacancyAssetClassLabel
    ? `${benchmarkRegionPrefix} ${vacancyAssetClassLabel} 평균`
    : `${benchmarkRegionPrefix} 평균`;
  const expectedVacancySeriesCode =
    rawRentalSeries && rawRentalSeries.endsWith("_VACANCY")
      ? rawRentalSeries
      : vacancyAssetClassLabel === "오피스"
        ? "RONE_OFFICE_VACANCY"
        : vacancyAssetClassLabel === "소규모 상가"
          ? "RONE_SMALL_RETAIL_VACANCY"
          : vacancyAssetClassLabel === "중대형 상가"
            ? "RONE_RETAIL_VACANCY"
            : "";
  const normalizeQKey = (q: string | null | undefined): string => {
    const m = String(q ?? "").match(/(\d{4})[-Q\s]*([1-4])/i);
    return m ? `${m[1]}-Q${m[2]}` : String(q ?? "").trim();
  };
  const targetVacQuarter = normalizeQKey(latestRentalRow?.quarter);
  const submarketContrastNote = (() => {
    const sameSeriesPts = (input.ronePoints ?? []).filter((p) =>
      expectedVacancySeriesCode
        ? p.seriesCode.toUpperCase() === expectedVacancySeriesCode
        : p.seriesCode.endsWith("_VACANCY"),
    );
    const quarterPts =
      targetVacQuarter && sameSeriesPts.some((p) => normalizeQKey(p.periodLabel) === targetVacQuarter)
        ? sameSeriesPts.filter((p) => normalizeQKey(p.periodLabel) === targetVacQuarter)
        : sameSeriesPts;
    const nonAggregatePts = quarterPts.filter((p) => p.regionKey !== regionKey);
    const pts = nonAggregatePts.length >= 2 ? nonAggregatePts : quarterPts;
    if (pts.length < 2) return "";
    const sorted = [...pts].sort((a, b) => b.value - a.value);
    const high = sorted[0]!;
    const low = sorted[sorted.length - 1]!;
    if (high.regionKey === low.regionKey) return "";
    const fmtSub = (pt: (typeof pts)[number]) =>
      regionKey === "songpa" && pt.regionKey === "gangdong_cheonho"
        ? `인접 ${pt.regionLabel}`
        : pt.regionLabel;
    return ` · 권역 내 ${vacancyAssetClassLabel ? `${vacancyAssetClassLabel} ` : ""}${fmtSub(high)} ${high.value.toFixed(1)}% vs ${fmtSub(low)} ${low.value.toFixed(1)}%`;
  })();

  const extraSpecs: Array<{
    topicKey: TrendTopicKey;
    topicLabel: string;
    topicGroup: TrendAnalysisDetail["topicGroup"];
    channel: TrendAnalysisDetail["previews"]["magazine"]["channel"];
    eligibleCadences: readonly TrendCadence[];
    headline: string;
    subHeadline: string;
    shortTitle: string;
    periodLabel: string;
    kpi1: { label: string; value: string; deltaText: string; tone: "positive" | "negative" | "neutral" | "warn" };
    kpi2: { label: string; value: string; deltaText: string; tone: "positive" | "negative" | "neutral" | "warn" };
    unit: string;
    bars: TrendAnalysisDetail["bars"];
    tableColumns: string[];
    tableRows: TrendAnalysisDetail["tableRows"];
    explanationBody: string;
    formulaNote: string;
    factLine: string;
    buyerAdvice: string;
    ownerAdvice: string;
    provisional?: boolean;
    revisedFrom?: string | null;
    availabilityState?: TrendAnalysisDetail["availabilityState"];
    state?: TrendAnalysisDetail["state"];
    reasonCodes?: string[];
  }> = [
    {
      topicKey: "bok_rates",
      topicLabel: "금리·조달",
      topicGroup: "금리",
      channel: "economy_finance",
      eligibleCadences: ["weekly", "monthly"],
      ...(hasLiveBokRates
        ? {
            headline: `${latestLoanMonthNum}월 기업 신규 대출금리 연 ${loanOct.toFixed(2)}% (당월 기준금리 ${baseOct.toFixed(2)}% 대비 ${spreadBp === 0 ? "0.00%p" : `${spreadBp > 0 ? "+" : ""}${(spreadBp / 100).toFixed(2)}%p`})`,
            subHeadline: `${prevLoanMonthNum}월(연 ${loanSep.toFixed(2)}%) 대비 ${Math.abs(loanDeltaPp) < 0.005 ? "변동 없음(0.00%p)" : `${loanDeltaPp > 0 ? "+" : ""}${loanDeltaPp.toFixed(2)}%p`} · 100억 원 매입(대출 60%) 월 이자 약 ${monthlyInterestManwon60Eok.toLocaleString("ko-KR")}만 원${ktbNote}${corpBondNote}${rtiNote}${baseNoticeNote}`,
            shortTitle: "기업대출·기준금리 격차",
            periodLabel: `${latestLoanMonthNum}월`,
            kpi1: { label: "기업 신규 대출금리", value: `연 ${loanOct.toFixed(2)}%`, deltaText: `전월 대비 ${Math.abs(loanDeltaPp) < 0.005 ? "보합(0.00%p)" : `${loanDeltaPp > 0 ? "+" : ""}${loanDeltaPp.toFixed(2)}%p`}`, tone: "neutral" as const },
            kpi2: { label: "100억 원 매입(대출 60%) 월 이자", value: `${monthlyInterestManwon60Eok.toLocaleString("ko-KR")}만 원`, deltaText: `${latestLoanMonthNum}월 기준금리(${baseOct.toFixed(2)}%) 차 ${spreadBp === 0 ? "0.00%p" : `${spreadBp > 0 ? "+" : ""}${(spreadBp / 100).toFixed(2)}%p`}`, tone: "neutral" as const },
            unit: "%",
            bars: [
              { label: `${prevLoanMonthNum}월`, totalValue: loanSep, baseValue: loanSep, largestValue: 0, displayTotal: `연 ${loanSep.toFixed(2)}%` },
              { label: `${latestLoanMonthNum}월`, totalValue: loanOct, baseValue: loanOct, largestValue: 0, displayTotal: `연 ${loanOct.toFixed(2)}%` },
            ],
            tableColumns: ["월", "기업 신규 대출금리", "동월 기준금리", "격차"],
            tableRows: [
              { periodLabel: prevLoanYm, primaryText: `연 ${loanSep.toFixed(2)}%`, secondaryText: `연 ${(baseForPrevLoan ?? baseOct).toFixed(2)}%`, tertiaryText: Math.abs(loanSep - (baseForPrevLoan ?? baseOct)) < 0.005 ? "0.00%p" : `${loanSep - (baseForPrevLoan ?? baseOct) > 0 ? "+" : ""}${(loanSep - (baseForPrevLoan ?? baseOct)).toFixed(2)}%p` },
              { periodLabel: latestLoanYm, primaryText: `연 ${loanOct.toFixed(2)}%`, secondaryText: `연 ${baseOct.toFixed(2)}%`, tertiaryText: Math.abs(loanOct - baseOct) < 0.005 ? "0.00%p" : `${loanOct - baseOct > 0 ? "+" : ""}${(loanOct - baseOct).toFixed(2)}%p` },
            ],
            explanationBody: `전국 예금은행 신규 기업대출 가중평균 금리 기준이며, 100억 원 매입(LTV 60%·대출 60억 원) 시 월 이자는 단순 계산 약 ${monthlyInterestManwon60Eok.toLocaleString("ko-KR")}만 원입니다. 개별 빌딩 실제 견적은 차주 신용도와 담보 조건에 따라 달라집니다.`,
            formulaNote: "한국은행 ECOS 예금은행 신규 기업대출금리 − 동월 말 기준금리 (월 이자 = 60억 원 × 연 금리 ÷ 12)",
            factLine: Math.abs(loanDeltaPp) < 0.005
              ? `한국은행 ${latestLoanMonthNum}월 전국 기업 신규 대출금리는 연 ${loanOct.toFixed(2)}%로 전월과 동일했습니다.`
              : `한국은행 ${latestLoanMonthNum}월 전국 기업 신규 대출금리는 연 ${loanOct.toFixed(2)}%로 전월 대비 ${loanDeltaPp > 0 ? "+" : ""}${loanDeltaPp.toFixed(2)}%p ${loanDeltaPp > 0 ? "올랐습니다" : "내렸습니다"}.`,
          }
        : {
            headline: "한국은행 금리 시계열 집계 대기 중",
            subHeadline: "최신 공식 대출금리·기준금리 수신 후 수치를 갱신합니다.",
            shortTitle: "기업대출·기준금리 격차",
            periodLabel: "집계 대기",
            kpi1: { label: "기업 신규 대출금리", value: "수신 대기", deltaText: "공식 API 동기화 필요", tone: "neutral" as const },
            kpi2: { label: "기준금리 격차", value: "보류", deltaText: "원천 시계열 미수신", tone: "neutral" as const },
            unit: "%",
            bars: [],
            tableColumns: ["월", "기업 신규 대출금리", "동월 기준금리", "격차"],
            tableRows: [],
            explanationBody: "한국은행 ECOS 원천 금리 시계열이 아직 도착하지 않아 추정 수치를 표시하지 않습니다.",
            formulaNote: "한국은행 ECOS 예금은행 신규 기업대출금리 − 동월 말 기준금리",
            factLine: "한국은행 공식 금리 시계열 수신 대기 중입니다.",
            availabilityState: "delayed" as const,
            state: "withheld" as const,
            reasonCodes: ["UPSTREAM_MACRO_MISSING"],
          }),
      buyerAdvice: "인수 전 은행 두 곳에서 실제 대출 견적을 비교해 보세요.",
      ownerAdvice: "만기 도래 전 고정·변동 대환 조건을 비교해 두실 때입니다.",
    },
    {
      topicKey: "vacancy_compare",
      topicLabel: "상권 공실·임대",
      topicGroup: "임대·공급",
      channel: "commercial_trend",
      eligibleCadences: ["weekly", "monthly"],
      ...(hasVacancyData
        ? {
            headline: hasSeoulCompare
              ? `${regionLabel} ${rentalQuarterLabel} ${vacancyMetricNoun} ${vacRegion!.toFixed(2)}%, ${benchmarkLabel} ${vacSeoulRaw!.toFixed(2)}% 대비 ${vacDiffFormatted}`
              : `${regionLabel} ${rentalQuarterLabel} ${vacancyMetricNoun} ${vacRegion!.toFixed(2)}%`,
            subHeadline: `한국부동산원 ${rentalQuarterLabel} ${latestRentalRow?.submarket_label ? `${latestRentalRow.submarket_label} 기준` : `${vacancyAssetClassLabel || "상업용부동산"} 임대동향조사`}${liveRentIndex !== null ? ` · 임대가격지수 ${liveRentIndex.toFixed(2)}` : ""}${submarketContrastNote}`,
            shortTitle: "상권 공실률·임대지수",
            periodLabel: rentalQuarterLabel,
            kpi1: {
              label: `${regionKey === "songpa" && latestRentalRow?.submarket_label ? latestRentalRow.submarket_label : regionLabel} ${vacancyMetricNoun}`,
              value: `${vacRegion!.toFixed(2)}%`,
              deltaText: hasSeoulCompare
                ? `${benchmarkLabel} ${vacSeoulRaw!.toFixed(2)}% 대비 ${vacDiffFormatted}`
                : `${rentalQuarterLabel} 실측`,
              tone: hasSeoulCompare ? (vacDiffPp! <= 0 ? ("positive" as const) : ("negative" as const)) : ("neutral" as const),
            },
            kpi2: liveRentIndex !== null
              ? { label: "임대가격지수", value: `${liveRentIndex.toFixed(2)}`, deltaText: `${rentalQuarterLabel} 기준`, tone: "neutral" as const }
              : {
                  label: "서울 평균 공실률",
                  value: hasSeoulCompare ? `${vacSeoulRaw!.toFixed(2)}%` : "수신 대기",
                  deltaText: "동일 자산군 비교",
                  tone: "neutral" as const,
                },
            unit: "%",
            bars: hasSeoulCompare
              ? [
                  { label: regionLabel, totalValue: vacRegion!, baseValue: vacRegion!, largestValue: 0, displayTotal: `${vacRegion!.toFixed(2)}%` },
                  { label: "서울 평균", totalValue: vacSeoulRaw!, baseValue: vacSeoulRaw!, largestValue: 0, displayTotal: `${vacSeoulRaw!.toFixed(2)}%` },
                ]
              : [{ label: regionLabel, totalValue: vacRegion!, baseValue: vacRegion!, largestValue: 0, displayTotal: `${vacRegion!.toFixed(2)}%` }],
            tableColumns: hasSeoulCompare
              ? ["권역", `${rentalQuarterLabel} ${vacancyMetricNoun}`, "서울 평균", "격차"]
              : ["권역", `${rentalQuarterLabel} ${vacancyMetricNoun}`, "임대가격지수"],
            tableRows: hasSeoulCompare
              ? [
                  {
                    periodLabel: regionLabel,
                    primaryText: `${vacRegion!.toFixed(2)}%`,
                    secondaryText: `${vacSeoulRaw!.toFixed(2)}%`,
                    tertiaryText: vacDiffFormatted,
                  },
                ]
              : [
                  {
                    periodLabel: regionLabel,
                    primaryText: `${vacRegion!.toFixed(2)}%`,
                    secondaryText: liveRentIndex !== null ? liveRentIndex.toFixed(2) : "미수신",
                  },
                ],
            explanationBody: `한국부동산원 ${vacancyAssetClassLabel || "표본 상권"} 계열 분기 통계이므로 개별 건물의 1층·상층부 실제 공실 및 임대가와 다를 수 있습니다.`,
            formulaNote: `한국부동산원 R-ONE ${rentalQuarterLabel} ${vacancyMetricNoun}${hasSeoulCompare ? " − 동일 계열 서울 평균" : ""}`,
            factLine: `한국부동산원 ${rentalQuarterLabel} 기준 ${regionLabel} ${vacancyMetricNoun}은 ${vacRegion!.toFixed(2)}%${liveRentIndex !== null ? `, 임대가격지수는 ${liveRentIndex.toFixed(2)}` : ""}로 집계됐습니다.`,
          }
        : {
            headline: `${regionLabel} 상권 공실률 시계열 집계 대기 중`,
            subHeadline: "한국부동산원 R-ONE 분기 임대동향 실측 데이터 수신 후 표시합니다.",
            shortTitle: "상권 공실률·임대지수",
            periodLabel: "집계 대기",
            kpi1: { label: `${regionLabel} 공실률`, value: "수신 대기", deltaText: "원천 통계 미수신", tone: "neutral" as const },
            kpi2: { label: "서울 평균 공실률", value: "보류", deltaText: "추정치 대체 금지", tone: "neutral" as const },
            unit: "%",
            bars: [],
            tableColumns: ["권역", "공실률", "서울 평균", "격차"],
            tableRows: [],
            explanationBody: "한국부동산원 R-ONE 권역 공실률 원천 시계열이 아직 도착하지 않아 추정·과거 수치를 표시하지 않습니다.",
            formulaNote: "한국부동산원 R-ONE 권역별 실측 공실률",
            factLine: `${regionLabel} 상권 공실률 공식 시계열 수신 대기 중입니다.`,
            availabilityState: "delayed" as const,
            state: "withheld" as const,
            reasonCodes: ["UPSTREAM_RONE_MISSING"],
          }),
      buyerAdvice: "매입 전 1층과 상층부 실제 공실 기간을 확인해 보세요.",
      ownerAdvice: "재계약 앞둔 임차인의 갱신 의향과 주변 조건을 살펴보세요.",
    },
  ];

  const restDetails: TrendAnalysisDetail[] = extraSpecs.map((spec) => {
    const id = `trend:${regionKey}:${spec.topicKey}:${population}`;
    const ineligibleReasons: Partial<Record<TrendCadence, string>> = {};
    for (const c of ["daily", "weekly", "monthly"] as const) {
      if (!spec.eligibleCadences.includes(c)) {
        ineligibleReasons[c] = "일간호는 오늘 새로 공표되거나 정정된 사실만 실을 수 있습니다.";
      }
    }
    return {
      analysisId: id,
      revision: 1,
      topicKey: spec.topicKey,
      topicLabel: spec.topicLabel,
      topicGroup: spec.topicGroup,
      regionKey,
      regionLabel,
      periodLabel: spec.periodLabel,
      headline: spec.headline,
      subHeadline: spec.subHeadline,
      shortTitle: spec.shortTitle,
      asOf: asOfIso,
      state: spec.state ?? "verified",
      availabilityState: spec.availabilityState ?? "ready",
      synthetic: usingSynthetic,
      provisional: Boolean(spec.provisional),
      revisedFrom: spec.revisedFrom ?? null,
      bookmarked: bookmarked.has(id),
      reasonCodes: spec.reasonCodes ?? [],
      contract: {
        contractVersion: "p1.tx.v1",
        synthetic: usingSynthetic,
        analysisId: id,
        revision: 1,
        asOf: asOfIso,
        reviewAfter: reviewAfterIso,
        scope: {
          regionKey,
          codeSet: [...R22_REGION_SCOPE_MAP[regionKey].codeSet],
          label: R22_REGION_SCOPE_MAP[regionKey].scopeLabel,
          regionVersion: R22_REGION_SCOPE_MAP[regionKey].scopeVersion,
          population,
          asset: "whole_building",
          dateBasis: "contract",
        },
        sourceRefs: sourceRefsBase,
        current: ledger1.contract.current,
        previous: ledger1.contract.previous,
        result: ledger1.contract.result,
        state: spec.state ?? "verified",
        reasonCodes: spec.reasonCodes ?? [],
        question: spec.headline,
        caveat: spec.explanationBody,
      },
      excludeLargestSupported: false,
      populationToggleSupported: false,
      activePopulation: population,
      excludeLargest: false,
      kpis: [spec.kpi1, spec.kpi2],
      chartTitle: `${spec.topicLabel} 비교`,
      unit: spec.unit,
      bars: spec.bars,
      tableColumns: spec.tableColumns,
      tableRows: spec.tableRows,
      explanationHeading: "고객에게 설명할 때",
      explanationBody: spec.explanationBody,
      formulaNote: spec.formulaNote,
      exclusionNote: `${R22_REGION_SCOPE_MAP[regionKey].scopeLabel} · 원천 공공통계 직접 분석`,
      previews: {
        magazine: {
          eligibleCadences: spec.eligibleCadences,
          ineligibleReasons,
          channel: spec.channel,
          buyer: buildValidatedRoleCopy({
            title: spec.shortTitle,
            factLine: spec.factLine,
            preferredAdvice: spec.buyerAdvice,
            fallbackAdvices: ["핵심 조건을 확인하세요."],
          }),
          owner: buildValidatedRoleCopy({
            title: spec.shortTitle,
            factLine: spec.factLine,
            preferredAdvice: spec.ownerAdvice,
            fallbackAdvices: ["보유 조건을 점검하세요."],
          }),
        },
        im: {
          marketNoteTitle: `${regionLabel} · ${spec.topicLabel} 시장 참고`,
          marketNoteBody: `${spec.factLine} 개별 건물 가격·임대수익은 현장 실사로 확인합니다.`,
          scopeLine: `${R22_REGION_SCOPE_MAP[regionKey].scopeLabel} · 기준일 ${asOfIso.slice(0, 10)}`,
        },
        dealcards: {
          privateChecklistTitle: "딜카드 내부 확인(비공개)",
          privateChecklistMemo: `[내부 확인] ${spec.factLine} 고객 공개 티저에 일반 통계를 확정 수익으로 기재하지 마세요.`,
          publicLeakBlocked: true,
        },
        inbox: {
          buyer: `${regionLabel} ${spec.topicLabel} 안내드립니다. ${spec.factLine} ${spec.buyerAdvice}`,
          owner: `${regionLabel} ${spec.topicLabel} 안내드립니다. ${spec.factLine} ${spec.ownerAdvice}`,
          deliveryPolicy: "draft_only",
        },
      },
    };
  });

  const all = [txDetail, pyDetail, ...restDetails];
  if (input.topicFilter) {
    return all.filter((item) => item.topicKey === input.topicFilter);
  }
  return all;
}

/** 하위 호환 별칭 — 모든 호출부가 4대 실DB 진실 축을 반환한다. */
export const buildEightTrendAnalyses = buildLiveTrendAnalyses;

export function summarizeTrendAnalysis(detail: TrendAnalysisDetail): TrendAnalysisSummary {
  return {
    analysisId: detail.analysisId,
    revision: detail.revision,
    topicKey: detail.topicKey,
    topicLabel: detail.topicLabel,
    topicGroup: detail.topicGroup,
    regionKey: detail.regionKey,
    regionLabel: detail.regionLabel,
    periodLabel: detail.periodLabel,
    headline: detail.headline,
    subHeadline: detail.subHeadline,
    shortTitle: detail.shortTitle,
    asOf: detail.asOf,
    state: detail.state,
    availabilityState: detail.availabilityState,
    synthetic: detail.synthetic,
    provisional: detail.provisional,
    revisedFrom: detail.revisedFrom ?? null,
    bookmarked: detail.bookmarked,
    reasonCodes: detail.reasonCodes,
  };
}

export function pickRolePreviewCopy(
  detail: TrendAnalysisDetail,
  role: TrendAudienceRole,
): TrendRoleCopy {
  return detail.previews.magazine[role];
}

/**
 * 결정론적 시장동향 분석 판본을 `trend_analysis_revisions`에 멱등하게 영속화한다(P04/P07).
 * - `synthetic === true` 표본은 운영 원장에 저장하지 않는다.
 * - 동일 `input_digest`면 중복 삽입하지 않고, 입력이 바뀐 경우에만 `revision + 1`을 적재한다.
 */
export async function persistTrendAnalysisRevisions(
  supabase: SupabaseClient,
  details: readonly TrendAnalysisDetail[],
): Promise<{ persisted: number; skippedUnchanged: number; error?: string }> {
  const realDetails = details.filter((d) => !d.synthetic);
  if (realDetails.length === 0) {
    return { persisted: 0, skippedUnchanged: 0 };
  }
  const analysisIds = realDetails.map((d) => d.analysisId);
  try {
    const { data: existingRows, error: fetchErr } = await supabase
      .from("trend_analysis_revisions")
      .select("analysis_id, revision, input_digest")
      .in("analysis_id", analysisIds)
      .order("revision", { ascending: false });

    if (fetchErr) {
      return { persisted: 0, skippedUnchanged: 0, error: fetchErr.message };
    }

    const latestByAnalysisId = new Map<string, { revision: number; inputDigest: string }>();
    for (const r of (existingRows ?? []) as Array<{
      analysis_id?: unknown;
      revision?: unknown;
      input_digest?: unknown;
    }>) {
      const aid = String(r.analysis_id ?? "");
      if (!aid || latestByAnalysisId.has(aid)) continue;
      latestByAnalysisId.set(aid, {
        revision: Number(r.revision ?? 0),
        inputDigest: String(r.input_digest ?? ""),
      });
    }

    const inserts: Array<Record<string, unknown>> = [];
    let skippedUnchanged = 0;

    for (const d of realDetails) {
      const inputDigest = sha256Hex(
        JSON.stringify({
          analysisId: d.analysisId,
          topicKey: d.topicKey,
          regionKey: d.regionKey,
          population: d.activePopulation,
          state: d.state,
          provisional: d.provisional,
          current: d.contract.current,
          previous: d.contract.previous,
          bars: d.bars,
          tableRows: d.tableRows,
        }),
      ).slice(0, 32);

      const prev = latestByAnalysisId.get(d.analysisId);
      if (prev && prev.inputDigest === inputDigest) {
        skippedUnchanged += 1;
        continue;
      }

      const nextRev = prev ? prev.revision + 1 : d.revision;
      const mappedState =
        d.state === "verified" || d.state === "withheld" || d.state === "superseded"
          ? d.state
          : "candidate";

      inserts.push({
        analysis_id: d.analysisId,
        revision: nextRev,
        contract_version: d.contract.contractVersion,
        analysis_kind: d.topicKey,
        region_key: d.regionKey,
        scope_version: d.contract.scope.regionVersion,
        population: d.activePopulation,
        as_of: d.asOf,
        review_after: d.contract.reviewAfter,
        input_digest: inputDigest,
        sample_count: d.contract.current.count ?? 0,
        is_provisional: Boolean(d.provisional),
        state: mappedState,
        reason_codes: d.reasonCodes ?? [],
        payload: d,
      });
    }

    if (inserts.length === 0) {
      return { persisted: 0, skippedUnchanged };
    }

    const { error: insertErr } = await supabase
      .from("trend_analysis_revisions")
      .insert(inserts);

    if (insertErr) {
      return { persisted: 0, skippedUnchanged, error: insertErr.message };
    }

    return { persisted: inserts.length, skippedUnchanged };
  } catch (err) {
    return {
      persisted: 0,
      skippedUnchanged: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
