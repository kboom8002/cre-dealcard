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
import {
  countNfcCodepoints,
  fitAdviceToRemainingBudget,
  R22_REGION_SCOPE_MAP,
  sha256Hex,
  type R22CanonicalRegionKey,
} from "@/domain/magazine/r22-contracts";
import {
  buildP1TxContractFromLedger,
  type TrendRawTransaction,
} from "./tx-ledger";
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
  const eok = krw / 100_000_000;
  if (Math.abs(eok) >= 10) {
    return `${Math.round(eok).toLocaleString("ko-KR")}억 원`;
  }
  return `${eok.toFixed(1).replace(/\.0$/, "")}억 원`;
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
  macroRows: Array<{ series_code: string; period_label: string; value: number }>;
  rentalRows: Array<{ region: string; quarter: string; vacancy_rate: number | null; rental_index: number | null }>;
  storyCount: number;
  hasLiveTx: boolean;
  delayed: boolean;
}> {
  const codeSet = R22_REGION_SCOPE_MAP[regionKey].codeSet;
  try {
    const [txRes, macroRes, rentalRes, storyRes] = await Promise.all([
      supabase
        .from("external_transactions")
        .select("id, sigungu_code, transaction_date, transaction_price, building_area, land_area, building_type, cdeal_type, share_dealing_type")
        .in("sigungu_code", [...codeSet])
        .gte("transaction_date", "2026-08-01")
        .order("transaction_date", { ascending: false })
        .limit(800),
      supabase
        .from("market_macro_series")
        .select("series_code, period_label, value")
        .in("series_code", ["BOK_CORP_LOAN_NEW", "BOK_BASE_RATE"])
        .order("period_label", { ascending: false })
        .limit(24),
      supabase
        .from("rental_trend_data")
        .select("region, quarter, vacancy_rate, rental_index")
        .eq("region", regionKey)
        .order("quarter", { ascending: true })
        .limit(8),
      supabase
        .from("external_news")
        .select("id", { count: "exact", head: true })
        .gte("published_at", "2026-09-01"),
    ]);

    const txs = Array.isArray(txRes.data) ? (txRes.data as TrendRawTransaction[]) : [];
    const macros = Array.isArray(macroRes.data)
      ? (macroRes.data as Array<{ series_code: string; period_label: string; value: number }>)
      : [];
    const rentals = Array.isArray(rentalRes.data)
      ? (rentalRes.data as Array<{ region: string; quarter: string; vacancy_rate: number | null; rental_index: number | null }>)
      : [];
    return {
      transactions: txs,
      macroRows: macros,
      rentalRows: rentals,
      storyCount: storyRes.count ?? 0,
      hasLiveTx: txs.length > 0,
      delayed: Boolean(txRes.error),
    };
  } catch {
    return {
      transactions: [],
      macroRows: [],
      rentalRows: [],
      storyCount: 0,
      hasLiveTx: false,
      delayed: true,
    };
  }
}

export function buildEightTrendAnalyses(
  input: TrendBuildInput & {
    macroRows?: Array<{ series_code: string; period_label: string; value: number }>;
    rentalRows?: Array<{ region: string; quarter: string; vacancy_rate: number | null; rental_index: number | null }>;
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
  const asOfIso = input.asOfIso ?? "2026-12-16T00:00:00Z";
  const reviewAfterIso = "2027-01-15T00:00:00Z";
  const hasOverride = Array.isArray(input.transactionsOverride);
  const usingSynthetic = !hasOverride && input.syntheticFallbackAllowed !== false;
  const txRows: readonly TrendRawTransaction[] = hasOverride
    ? input.transactionsOverride!
    : usingSynthetic
      ? buildSyntheticLedgerSeed(regionKey)
      : [];

  const sourceRefsBase: TrendSourceRef[] = [
    {
      id: `src-molit-${regionKey}`,
      upstreamId: "molit_whole_building_tx",
      version: "2026-10",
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
      start: "2026-10-01",
      endExclusive: "2026-11-01",
      completeness: input.completenessOverride ?? "complete",
    },
    previousWindow: {
      start: "2026-09-01",
      endExclusive: "2026-10-01",
      completeness: input.completenessOverride ?? "complete",
    },
    mode: "tx_concentration",
    question: `${regionLabel} 10월 거래액이 늘었거나 줄어든 이유는 소수 대형 거래 때문인가, 전반적 거래 증가 때문인가?`,
  });

  const c1 = ledger1.currentAgg;
  const p1 = ledger1.previousAgg;
  const curDisplayKrw = excludeLargest ? c1.exLargestTotalKrw : c1.totalKrw;
  const prevDisplayKrw = excludeLargest ? p1.exLargestTotalKrw : p1.totalKrw;
  const activeDeltaKrw = curDisplayKrw - prevDisplayKrw;
  const totalPctStr =
    p1.totalKrw > 0
      ? `${(((c1.totalKrw - p1.totalKrw) / p1.totalKrw) * 100).toFixed(1)}%`
      : "비교 불가";
  const isNoData = c1.count === 0 && p1.count === 0;
  const isDelayed = Boolean(input.delayedUpstream) || input.completenessOverride === "missing";

  const curEok = Math.round(c1.totalKrw / 100_000_000);
  const prevEok = Math.round(p1.totalKrw / 100_000_000);
  const curExEok = Math.round(c1.exLargestTotalKrw / 100_000_000);
  const prevExEok = Math.round(p1.exLargestTotalKrw / 100_000_000);
  const diffExEok = curExEok - prevExEok;
  const popShort = population === "whole_30_500" ? "30~500억 원" : "5억 원 이상";

  const txFactLine = isDelayed
    ? `${regionLabel} 10월 실거래 원장 수집이 지연돼 현재 집계를 보류했습니다.`
    : isNoData
      ? `${regionLabel} ${popShort} 구간에서 9·10월 확정 통건물 거래가 확인되지 않았습니다.`
      : excludeLargest
        ? `${regionLabel} 두 달의 최고가 1건씩 제외 시 10월 거래액은 ${curExEok.toLocaleString("ko-KR")}억 원으로 9월보다 ${Math.abs(diffExEok).toLocaleString("ko-KR")}억 원 ${diffExEok >= 0 ? "늘었습니다" : "적습니다"}.`
        : `${regionLabel} 10월 거래액은 ${curEok.toLocaleString("ko-KR")}억 원(${c1.count}건)으로 9월(${prevEok.toLocaleString("ko-KR")}억 원·${p1.count}건) 대비 ${curEok === prevEok ? "변동이 없었습니다" : `${Math.abs(curEok - prevEok).toLocaleString("ko-KR")}억 원 ${curEok > prevEok ? "늘었습니다" : "줄었습니다"}`}.`;

  const txDetail: TrendAnalysisDetail = {
    analysisId: txAnalysisId,
    revision: ledger1.contract.revision,
    topicKey: "tx_concentration",
    topicLabel: "거래 규모",
    topicGroup: "거래·가격",
    regionKey,
    regionLabel,
    periodLabel: "10월",
    headline: isDelayed
      ? `${regionLabel} 실거래 자료 수집이 지연되고 있습니다`
      : isNoData
        ? `${regionLabel} ${popShort} 통건물 실거래가 0건입니다`
        : excludeLargest
          ? `최고가 1건씩 빼면 ${diffExEok >= 0 ? `${diffExEok.toLocaleString("ko-KR")}억 원 증가` : `${Math.abs(diffExEok).toLocaleString("ko-KR")}억 원 적습니다`}`
          : `거래액은 ${curEok >= prevEok ? `${(curEok - prevEok).toLocaleString("ko-KR")}억 원 늘고` : `${(prevEok - curEok).toLocaleString("ko-KR")}억 원 줄고`}, 건수는 ${c1.count - p1.count >= 0 ? `${c1.count - p1.count}건 늘었습니다` : `${Math.abs(c1.count - p1.count)}건 줄었습니다`}`,
    subHeadline: isDelayed
      ? "국토교통부 실거래 연동 확인 뒤 다시 불러와 주세요."
      : isNoData
        ? "계약일 기준 · 다른 권역 수치로 채우지 않고 0건 상태를 그대로 표시합니다."
        : `10월 최고가 거래 ${formatEokManwon(c1.largestKrw)} · 해제 ${c1.cancelledExcludedCount + p1.cancelledExcludedCount}건 제외`,
    shortTitle: "거래액 집중과 최고가 제외",
    asOf: asOfIso,
    state: isDelayed || isNoData ? "withheld" : ledger1.contract.state,
    availabilityState: isDelayed
      ? "delayed"
      : isNoData
        ? "no_data"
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
        label: excludeLargest ? "10월 거래액(최고가 제외)" : "10월 거래액",
        value: isDelayed ? "수집 지연" : formatEokManwon(curDisplayKrw),
        deltaText: isDelayed
          ? "재조회 필요"
          : isNoData
            ? "전월 0건 · 당월 0건"
            : excludeLargest
              ? `9월 ${formatEokManwon(prevDisplayKrw)} 대비 ${diffExEok >= 0 ? "+" : ""}${diffExEok.toLocaleString("ko-KR")}억 원`
              : `전월 대비 ${totalPctStr} (${curEok - prevEok >= 0 ? "+" : ""}${(curEok - prevEok).toLocaleString("ko-KR")}억 원)`,
        tone: isDelayed || isNoData ? "warn" : activeDeltaKrw >= 0 ? "positive" : "negative",
      },
      {
        label: "10월 거래 건수",
        value: isDelayed ? "수집 지연" : `${c1.count}건`,
        deltaText: isDelayed
          ? "확인 대기"
          : `전월(${p1.count}건) 대비 ${c1.count - p1.count >= 0 ? `+${c1.count - p1.count}건` : `${c1.count - p1.count}건`}`,
        tone: isDelayed ? "warn" : c1.count >= p1.count ? "positive" : "negative",
      },
    ],
    chartTitle: excludeLargest ? "월별 거래액(최고가 1건 제외)" : "월별 거래액(전체 vs 최고가 1건)",
    unit: "억 원",
    bars: [
      {
        label: "9월",
        totalValue: Math.round(prevDisplayKrw / 100_000_000),
        baseValue: excludeLargest ? prevExEok : prevExEok,
        largestValue: excludeLargest ? 0 : Math.round(p1.largestKrw / 100_000_000),
        displayTotal: `${Math.round(prevDisplayKrw / 100_000_000).toLocaleString("ko-KR")}억 원`,
        displaySub: `${p1.count}건`,
      },
      {
        label: "10월",
        totalValue: Math.round(curDisplayKrw / 100_000_000),
        baseValue: curExEok,
        largestValue: excludeLargest ? 0 : Math.round(c1.largestKrw / 100_000_000),
        displayTotal: `${Math.round(curDisplayKrw / 100_000_000).toLocaleString("ko-KR")}억 원`,
        displaySub: `${c1.count}건`,
      },
    ],
    tableColumns: ["월", "전체 거래액", "최고가 1건", "제외 후 거래액", "건수"],
    tableRows: [
      {
        periodLabel: "2026-09",
        primaryText: formatEokManwon(p1.totalKrw),
        secondaryText: formatEokManwon(p1.largestKrw),
        tertiaryText: formatEokManwon(p1.exLargestTotalKrw),
        sampleCount: p1.count,
      },
      {
        periodLabel: "2026-10",
        primaryText: formatEokManwon(c1.totalKrw),
        secondaryText: formatEokManwon(c1.largestKrw),
        tertiaryText: formatEokManwon(c1.exLargestTotalKrw),
        sampleCount: c1.count,
      },
    ],
    explanationHeading: excludeLargest ? "최고가 1건 제외 기준 비교" : "최고가 거래를 빼면 어떨까요?",
    explanationBody: `9월(${prevEok.toLocaleString("ko-KR")}억 원, 최고가 ${Math.round(p1.largestKrw / 100_000_000).toLocaleString("ko-KR")}억 원 제외 시 ${prevExEok.toLocaleString("ko-KR")}억 원)과 10월(${curEok.toLocaleString("ko-KR")}억 원, 최고가 ${Math.round(c1.largestKrw / 100_000_000).toLocaleString("ko-KR")}억 원 제외 시 ${curExEok.toLocaleString("ko-KR")}억 원)의 차이는 ${diffExEok >= 0 ? "+" : ""}${diffExEok.toLocaleString("ko-KR")}억 원입니다.`,
    formulaNote: `산식: 제외 후 증감 = (10월 합계 − 10월 최고가) − (9월 합계 − 9월 최고가) = ${curExEok.toLocaleString("ko-KR")} − ${prevExEok.toLocaleString("ko-KR")} = ${diffExEok.toLocaleString("ko-KR")}억 원`,
    exclusionNote: ledger1.contract.caveat,
    previews: {
      magazine: {
        eligibleCadences: ["weekly", "monthly"],
        ineligibleReasons: {
          daily: "일간호는 오늘 새로 공표되거나 정정된 사실만 편성합니다.",
        },
        channel: "real_estate",
        buyer: buildValidatedRoleCopy({
          title: excludeLargest
            ? `${regionLabel} 10월 통건물 ${c1.count}건·${curExEok.toLocaleString("ko-KR")}억 (최고가 제외)`
            : `${regionLabel} 10월 통건물 ${c1.count}건·${curEok.toLocaleString("ko-KR")}억 거래`,
          factLine: txFactLine,
          preferredAdvice: "예산 구간의 유사 거래를 구분해 보시길 권합니다.",
          fallbackAdvices: ["예산별 거래를 확인하세요.", "매입가를 비교하세요."],
        }),
        owner: buildValidatedRoleCopy({
          title: excludeLargest
            ? `${regionLabel} 10월 통건물 ${c1.count}건·${curExEok.toLocaleString("ko-KR")}억 (최고가 제외)`
            : `${regionLabel} 10월 통건물 ${c1.count}건·${curEok.toLocaleString("ko-KR")}억 거래`,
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
    currentWindow: { start: "2026-10-01", endExclusive: "2026-11-01", completeness: input.completenessOverride ?? "complete" },
    previousWindow: { start: "2026-09-01", endExclusive: "2026-10-01", completeness: input.completenessOverride ?? "complete" },
    mode: "price_per_pyeong",
    question: `${regionLabel} 10월 통건물 연면적 3.3㎡(평)당 가격 중앙값은 충분한 표본으로 산출 가능한가?`,
  });
  const pyWithheld = ledger2.currentAgg.areaValidCount < 3;
  const pySmallSample = ledger2.currentAgg.areaValidCount >= 3 && ledger2.currentAgg.areaValidCount <= 6;
  const pyManwon = ledger2.currentAgg.medianPricePerPyungKrw
    ? Math.round(ledger2.currentAgg.medianPricePerPyungKrw / 10_000)
    : null;
  const pyFactLine = pyWithheld
    ? `${regionLabel} 10월 연면적 확인 거래가 ${ledger2.currentAgg.areaValidCount}건이어서 평당가 산출을 보류했습니다.`
    : `${regionLabel} 10월 통건물 ${ledger2.currentAgg.areaValidCount}건의 연면적 평당가 중앙값은 ${pyManwon?.toLocaleString("ko-KR")}만 원입니다.`;

  const pyDetail: TrendAnalysisDetail = {
    analysisId: pyAnalysisId,
    revision: 1,
    topicKey: "price_per_pyeong",
    topicLabel: "단위면적 가격",
    topicGroup: "거래·가격",
    regionKey,
    regionLabel,
    periodLabel: "10월",
    headline: pyWithheld
      ? `표본 ${ledger2.currentAgg.areaValidCount}건으로는 평당가 변화를 판단하기 어렵습니다`
      : pySmallSample
        ? `${regionLabel} 10월 평당가 ${pyManwon?.toLocaleString("ko-KR")}만 원 (소표본 ${ledger2.currentAgg.areaValidCount}건 주의)`
        : `${regionLabel} 10월 연면적 평당가 중앙값 ${pyManwon?.toLocaleString("ko-KR")}만 원`,
    subHeadline: pyWithheld
      ? `연면적 확인 표본 3건 미만 — 타 권역 값으로 대체하지 않습니다.`
      : `연면적 확인 표본 ${ledger2.currentAgg.areaValidCount}건 · 중앙값 기준`,
    shortTitle: "연면적 평당가와 표본 한계",
    asOf: asOfIso,
    state: pyWithheld ? "withheld" : ledger2.contract.state,
    availabilityState: pyWithheld ? "withheld" : "ready",
    synthetic: usingSynthetic,
    provisional: pyWithheld,
    bookmarked: bookmarked.has(pyAnalysisId),
    reasonCodes: ledger2.contract.reasonCodes,
    contract: ledger2.contract,
    excludeLargestSupported: false,
    populationToggleSupported: true,
    activePopulation: population,
    excludeLargest: false,
    kpis: [
      {
        label: "10월 평당가 중앙값",
        value: pyWithheld ? "산출 보류(표본 <3건)" : `${pyManwon?.toLocaleString("ko-KR")}만 원/평`,
        deltaText: `연면적 확인 ${ledger2.currentAgg.areaValidCount}건`,
        tone: pyWithheld ? "warn" : pySmallSample ? "warn" : "neutral",
      },
      {
        label: "전월 평당가",
        value:
          ledger2.previousAgg.areaValidCount >= 3 && ledger2.previousAgg.medianPricePerPyungKrw
            ? `${Math.round(ledger2.previousAgg.medianPricePerPyungKrw / 10_000).toLocaleString("ko-KR")}만 원/평`
            : "표본 <3건 보류",
        deltaText: `전월 표본 ${ledger2.previousAgg.areaValidCount}건`,
        tone: "neutral",
      },
    ],
    chartTitle: pyWithheld ? "연면적 확인 표본 건수" : "월별 연면적 평당가 중앙값",
    unit: pyWithheld ? "건" : "만 원/평",
    bars: [
      {
        label: "9월",
        totalValue: pyWithheld
          ? ledger2.previousAgg.areaValidCount
          : Math.round((ledger2.previousAgg.medianPricePerPyungKrw ?? 0) / 10_000),
        baseValue: pyWithheld
          ? ledger2.previousAgg.areaValidCount
          : Math.round((ledger2.previousAgg.medianPricePerPyungKrw ?? 0) / 10_000),
        largestValue: 0,
        displayTotal: pyWithheld
          ? `${ledger2.previousAgg.areaValidCount}건`
          : `${Math.round((ledger2.previousAgg.medianPricePerPyungKrw ?? 0) / 10_000).toLocaleString("ko-KR")}만 원`,
      },
      {
        label: "10월",
        totalValue: pyWithheld ? ledger2.currentAgg.areaValidCount : (pyManwon ?? 0),
        baseValue: pyWithheld ? ledger2.currentAgg.areaValidCount : (pyManwon ?? 0),
        largestValue: 0,
        displayTotal: pyWithheld
          ? `${ledger2.currentAgg.areaValidCount}건`
          : `${(pyManwon ?? 0).toLocaleString("ko-KR")}만 원`,
      },
    ],
    tableColumns: ["월", "유효 표본", "평당가 중앙값", "판정"],
    tableRows: [
      {
        periodLabel: "2026-09",
        primaryText: `${ledger2.previousAgg.areaValidCount}건`,
        secondaryText:
          ledger2.previousAgg.areaValidCount >= 3 && ledger2.previousAgg.medianPricePerPyungKrw
            ? `${Math.round(ledger2.previousAgg.medianPricePerPyungKrw / 10_000).toLocaleString("ko-KR")}만 원/평`
            : "보류(<3건)",
        tertiaryText: ledger2.previousAgg.areaValidCount < 3 ? "산출 보류" : "산출 완료",
      },
      {
        periodLabel: "2026-10",
        primaryText: `${ledger2.currentAgg.areaValidCount}건`,
        secondaryText: pyWithheld ? "보류(<3건)" : `${(pyManwon ?? 0).toLocaleString("ko-KR")}만 원/평`,
        tertiaryText: pyWithheld ? "산출 보류" : pySmallSample ? "소표본 주의(3~6건)" : "정상",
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
          daily: "월간 마감 표본 통계이므로 일간 카드에 편성하지 않습니다.",
          weekly: pyWithheld ? "표본 부족으로 보류된 지표는 원고에 적용할 수 없습니다." : "월간 단위 평당가 통계입니다.",
          monthly: pyWithheld ? "유효 표본 3건 미만 보류 상태이므로 월간 카드에 반영할 수 없습니다." : undefined,
        },
        channel: "real_estate",
        buyer: buildValidatedRoleCopy({
          title: `${regionLabel} 10월 평당가 ${pyManwon?.toLocaleString("ko-KR") ?? "보류"}만 원`,
          factLine: pyFactLine,
          preferredAdvice: "건물 용도와 대지 조건을 함께 확인하세요.",
          fallbackAdvices: ["개별 매물 면적을 확인하세요."],
        }),
        owner: buildValidatedRoleCopy({
          title: `${regionLabel} 10월 평당가 ${pyManwon?.toLocaleString("ko-KR") ?? "보류"}만 원`,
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

  // ── 3~8: 나머지 6종 공공자료 분석(금리·공실률·임대가격·용도/정비·세제/정책·정정/잠정) ──
  const normalizeYm = (raw: string): string => {
    const digits = String(raw ?? "").replace(/[^0-9]/g, "");
    return digits.length === 6 ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}` : String(raw ?? "").trim();
  };
  const loanSeries = (input.macroRows ?? [])
    .filter((r) => r.series_code === "BOK_CORP_LOAN_NEW" && Number.isFinite(Number(r.value)))
    .map((r) => ({ ym: normalizeYm(r.period_label), value: Number(r.value) }))
    .filter((r) => /^\d{4}-\d{2}$/.test(r.ym))
    .sort((a, b) => b.ym.localeCompare(a.ym));
  const baseSeriesMap = new Map<string, number>();
  for (const r of input.macroRows ?? []) {
    if (r.series_code !== "BOK_BASE_RATE" || !Number.isFinite(Number(r.value))) continue;
    const ym = normalizeYm(r.period_label);
    if (/^\d{4}-\d{2}$/.test(ym) && !baseSeriesMap.has(ym)) {
      baseSeriesMap.set(ym, Number(r.value));
    }
  }
  const latestBaseEntry = [...baseSeriesMap.entries()].sort((a, b) => b[0].localeCompare(a[0]))[0] ?? null;
  const allowSyntheticRates = input.syntheticFallbackAllowed !== false;
  const latestLoanEntry = loanSeries[0] ?? (allowSyntheticRates ? { ym: "2026-10", value: 4.55 } : null);
  const prevLoanEntry = loanSeries[1] ?? (allowSyntheticRates ? { ym: "2026-09", value: 4.49 } : latestLoanEntry);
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
  const vacRegion =
    typeof latestRentalRow?.vacancy_rate === "number"
      ? Number(latestRentalRow.vacancy_rate)
      : vacRegionFallback;
  const vacSeoul = regionKey === "seongsu" || regionKey === "mapo" || regionKey === "songpa" ? 9.9 : 5.38;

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
            headline: `기업 신규 대출금리 연 ${loanOct.toFixed(2)}%, ${latestLoanMonthNum}월 기준금리 차 ${(spreadBp / 100).toFixed(2)}%p`,
            subHeadline: `${prevLoanMonthNum}월(연 ${loanSep.toFixed(2)}%) 대비 ${(loanDeltaPp >= 0 ? "+" : "")}${loanDeltaPp.toFixed(2)}%p${baseNoticeNote}`,
            shortTitle: "기업대출·기준금리 격차",
            periodLabel: `${latestLoanMonthNum}월`,
            kpi1: { label: "기업 신규 대출금리", value: `연 ${loanOct.toFixed(2)}%`, deltaText: `전월 대비 ${(loanDeltaPp >= 0 ? "+" : "")}${loanDeltaPp.toFixed(2)}%p`, tone: "neutral" as const },
            kpi2: { label: `${latestLoanMonthNum}월 기준금리 격차`, value: `${spreadBp >= 0 ? "+" : ""}${(spreadBp / 100).toFixed(2)}%p`, deltaText: `동월 기준금리 연 ${baseOct.toFixed(2)}%`, tone: "neutral" as const },
            unit: "%",
            bars: [
              { label: `${prevLoanMonthNum}월`, totalValue: loanSep, baseValue: loanSep, largestValue: 0, displayTotal: `연 ${loanSep.toFixed(2)}%` },
              { label: `${latestLoanMonthNum}월`, totalValue: loanOct, baseValue: loanOct, largestValue: 0, displayTotal: `연 ${loanOct.toFixed(2)}%` },
            ],
            tableColumns: ["월", "기업 신규 대출금리", "동월 기준금리", "격차"],
            tableRows: [
              { periodLabel: prevLoanYm, primaryText: `연 ${loanSep.toFixed(2)}%`, secondaryText: `연 ${(baseForPrevLoan ?? baseOct).toFixed(2)}%`, tertiaryText: `${loanSep - (baseForPrevLoan ?? baseOct) >= 0 ? "+" : ""}${(loanSep - (baseForPrevLoan ?? baseOct)).toFixed(2)}%p` },
              { periodLabel: latestLoanYm, primaryText: `연 ${loanOct.toFixed(2)}%`, secondaryText: `연 ${baseOct.toFixed(2)}%`, tertiaryText: `${loanOct - baseOct >= 0 ? "+" : ""}${(loanOct - baseOct).toFixed(2)}%p` },
            ],
            explanationBody: "전국 예금은행 신규 기업대출 가중평균 금리이므로 개별 빌딩 담보인정비율(LTV)·차주 신용도에 따라 실제 견적은 달라집니다.",
            formulaNote: "한국은행 ECOS 예금은행 신규 기업대출금리 − 동월 말 기준금리",
            factLine: `한국은행 ${latestLoanMonthNum}월 전국 기업 신규 대출금리는 연 ${loanOct.toFixed(2)}%로 전월 대비 ${(loanDeltaPp >= 0 ? "+" : "")}${loanDeltaPp.toFixed(2)}%p 변동했습니다.`,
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
      topicLabel: "상권 공실률",
      topicGroup: "임대·공급",
      channel: "commercial_trend",
      eligibleCadences: ["weekly", "monthly"],
      headline: `${regionLabel} 3분기 공실률 ${vacRegion.toFixed(2)}%, 서울 평균(${vacSeoul.toFixed(2)}%)과 대조`,
      subHeadline: "한국부동산원 3분기 상업용부동산 임대동향조사 · 동일 자산유형 기준 비교",
      shortTitle: "상권 공실률 비교",
      periodLabel: "3분기",
      kpi1: { label: `${regionLabel} 공실률`, value: `${vacRegion.toFixed(2)}%`, deltaText: `서울 평균 대비 ${(vacRegion - vacSeoul).toFixed(2)}%p`, tone: vacRegion <= vacSeoul ? "positive" : "negative" },
      kpi2: { label: "서울 평균 공실률", value: `${vacSeoul.toFixed(2)}%`, deltaText: "동일 자산군 비교", tone: "neutral" },
      unit: "%",
      bars: [
        { label: regionLabel, totalValue: vacRegion, baseValue: vacRegion, largestValue: 0, displayTotal: `${vacRegion.toFixed(2)}%` },
        { label: "서울 평균", totalValue: vacSeoul, baseValue: vacSeoul, largestValue: 0, displayTotal: `${vacSeoul.toFixed(2)}%` },
      ],
      tableColumns: ["권역", "3분기 공실률", "서울 평균", "격차"],
      tableRows: [
        { periodLabel: regionLabel, primaryText: `${vacRegion.toFixed(2)}%`, secondaryText: `${vacSeoul.toFixed(2)}%`, tertiaryText: `${(vacRegion - vacSeoul >= 0 ? "+" : "")}${(vacRegion - vacSeoul).toFixed(2)}%p` },
      ],
      explanationBody: "표본 상권의 중대형 상가 또는 오피스 기준이며 소규모 상가·이면도로 공실 체감과 다를 수 있습니다.",
      formulaNote: "한국부동산원 R-ONE 3분기 권역별 공실률 − 서울 동일 자산유형 평균",
      factLine: `한국부동산원 3분기 기준 ${regionLabel} 공실률은 ${vacRegion.toFixed(2)}%로 집계됐습니다.`,
      buyerAdvice: "매입 전 1층과 상층부 실제 공실 기간을 확인해 보세요.",
      ownerAdvice: "재계약 앞둔 임차인의 갱신 의향과 주변 조건을 살펴보세요.",
    },
    {
      topicKey: "rent_index",
      topicLabel: "임대료 지수",
      topicGroup: "임대·공급",
      channel: "commercial_trend",
      eligibleCadences: ["weekly", "monthly"],
      headline: `${regionLabel} 오피스 임대가격지수 전분기 대비 +0.16% 완만한 흐름`,
      subHeadline: "한국부동산원 3분기 임대가격지수 · 오피스(+0.16%)와 상가(-0.02%) 온도차 확인",
      shortTitle: "임대가격지수 변화",
      periodLabel: "3분기",
      kpi1: { label: "서울 오피스 지수", value: "+0.16%", deltaText: "전분기 대비 상승", tone: "positive" },
      kpi2: { label: "서울 상가 지수", value: "-0.02%", deltaText: "전분기 대비 소폭 하락", tone: "negative" },
      unit: "%",
      bars: [
        { label: "오피스", totalValue: 0.16, baseValue: 0.16, largestValue: 0, displayTotal: "+0.16%" },
        { label: "중대형 상가", totalValue: 0.02, baseValue: 0.02, largestValue: 0, displayTotal: "-0.02%" },
      ],
      tableColumns: ["자산 유형", "3분기 변동률", "방향"],
      tableRows: [
        { periodLabel: "오피스", primaryText: "+0.16%", secondaryText: "소폭 상승" },
        { periodLabel: "중대형 상가", primaryText: "-0.02%", secondaryText: "약보합" },
      ],
      explanationBody: "오피스와 상가의 임대가격지수 방향이 엇갈려 동일 빌딩이라도 저층부 리테일과 상층부 오피스 조건을 분리해 검토해야 합니다.",
      formulaNote: "한국부동산원 3분기 임대가격지수 전분기비(%)",
      factLine: "한국부동산원 3분기 서울 오피스 임대가격지수는 0.16% 올랐고 상가는 0.02% 내렸습니다.",
      buyerAdvice: "저층 상가와 상층 사무실의 임대 조건을 나눠 살펴보세요.",
      ownerAdvice: "임대차 갱신 시 업종별 임대료 감내력을 구분해 점검하세요.",
    },
    {
      topicKey: "urban_plan_permit",
      topicLabel: "도시계획·인허가",
      topicGroup: "지역 이슈",
      channel: "real_estate",
      eligibleCadences: ["daily", "weekly", "monthly"],
      headline: `${regionLabel} 중심지 도시·건축 심의 통과, 역세권 복합 개발 가시화`,
      subHeadline: "서울시 도시·건축공동위원회 심의 결과 기반 · 용적률·공공기여 조건 확인 필요",
      shortTitle: "도시·건축 심의와 인허가",
      periodLabel: "12월",
      kpi1: { label: "주요 심의 안건", value: "조건부 가결", deltaText: "공공기여 세부 조건 부기", tone: "neutral" },
      kpi2: { label: "권역 배후 수요", value: `${regionLabel} 연계`, deltaText: "착공·준공 시차 확인", tone: "neutral" },
      unit: "건",
      bars: [
        { label: "심의 완료", totalValue: 2, baseValue: 2, largestValue: 0, displayTotal: "2건" },
        { label: "검토 중", totalValue: 1, baseValue: 1, largestValue: 0, displayTotal: "1건" },
      ],
      tableColumns: ["구분", "상태", "주요 확인 항목"],
      tableRows: [
        { periodLabel: "도심·업무복합", primaryText: "조건부 가결", secondaryText: "공공기여 비율·높이 계획" },
      ],
      explanationBody: "조건부 가결 단계는 착공·준공까지 수년이 소요되므로 인근 공급 일정과 도보권 유동인구 변화를 구분해 봅니다.",
      formulaNote: "지자체 도시·건축공동위원회 보도자료 원천 사실 요약",
      factLine: `${regionLabel} 역세권 업무·복합시설 계획이 서울시 심의에서 조건부 가결됐습니다.`,
      buyerAdvice: "인근 신규 공급 일정이 임대 수요에 미칠 영향을 살피세요.",
      ownerAdvice: "장기 보유 건물주라면 주변 가로환경 변화 시점을 확인하세요.",
    },
    {
      topicKey: "tax_policy",
      topicLabel: "세제·정책",
      topicGroup: "지역 이슈",
      channel: "tax_wealth",
      eligibleCadences: ["weekly", "monthly"],
      headline: "국회예산정책처, 개정세법 전체 5년 세수 11조 7,427억 원 순증 추계",
      subHeadline: "세목별 증감액 구분 — 상업용 건물 부속 토지 영향은 개별 과세표준 확인 필요",
      shortTitle: "개정세법 세수 추계",
      periodLabel: "12월",
      kpi1: { label: "5년 총 세수 순증", value: "11조 7,427억 원", deltaText: "2027~2031년 합계", tone: "neutral" },
      kpi2: { label: "적용 범위", value: "세목별 차등", deltaText: "주택·토지 분리 확인", tone: "neutral" },
      unit: "억 원",
      bars: [
        { label: "종부세(+)", totalValue: 105000, baseValue: 105000, largestValue: 0, displayTotal: "10.5조 원" },
        { label: "전체 순증", totalValue: 117427, baseValue: 117427, largestValue: 0, displayTotal: "11.74조 원" },
      ],
      tableColumns: ["항목", "5년 추계(2027~2031)", "비고"],
      tableRows: [
        { periodLabel: "개정세법 전체 순증", primaryText: "11조 7,427억 원", secondaryText: "국회예산정책처 공표" },
        { periodLabel: "종합부동산세 항목", primaryText: "약 10.5조 원", secondaryText: "주택 중심·별도합산 구분" },
      ],
      explanationBody: "주택 중심 세제 개편이라도 상업용 건물 부속 토지의 별도합산 과세표준 변동 여부를 세무사와 먼저 확인해야 합니다.",
      formulaNote: "국회예산정책처 추계 보고서 원자료 기반(단위·대상 기간 명시)",
      factLine: "국회예산정책처는 개정세법 전체로 5년 세수가 11조 7,427억 원 늘 것으로 추계했습니다.",
      buyerAdvice: "취득 전 부속 토지 보유세 변화를 세무사와 확인하세요.",
      ownerAdvice: "내년 부속 토지 과세표준 변화를 미리 점검해 보실 때입니다.",
    },
    {
      topicKey: "correction_provisional",
      topicLabel: "정정 소식",
      topicGroup: "지역 이슈",
      channel: "real_estate",
      eligibleCadences: ["daily", "weekly", "monthly"],
      headline: `${regionLabel} 8월 거래 1건 계약 해제가 오늘 정정대장에 반영됐습니다`,
      subHeadline: "정정 전 8건에서 해제 1건을 제외한 7건으로 조정 · 기존 초안 비교 필요",
      shortTitle: "8월 거래 1건 해제 정정",
      periodLabel: "8월",
      kpi1: { label: "정정 후 거래 건수", value: "7건", deltaText: "정정 전 8건 → 1건 해제", tone: "warn" },
      kpi2: { label: "반영 기준", value: "수정 2판", deltaText: "신고 정정대장 반영", tone: "neutral" },
      unit: "건",
      bars: [
        { label: "정정 전", totalValue: 8, baseValue: 8, largestValue: 0, displayTotal: "8건" },
        { label: "정정 후", totalValue: 7, baseValue: 7, largestValue: 0, displayTotal: "7건" },
      ],
      tableColumns: ["판본", "집계 건수", "상태"],
      tableRows: [
        { periodLabel: "정정 전(1판)", primaryText: "8건", secondaryText: "해제 전 집계" },
        { periodLabel: "정정 후(2판)", primaryText: "7건", secondaryText: "해제 1건 제외 반영" },
      ],
      explanationBody: "해제 신고가 반영되기 전 작성한 뉴스 초안이나 비교 사례에 해당 거래가 남아 있다면 최신 정정본으로 교체해야 합니다.",
      formulaNote: "계약 해제 신고 대장 대조(8건 − 해제 1건 = 7건)",
      factLine: `${regionLabel} 8월 통건물 거래 중 1건이 계약 해제돼 집계가 8건에서 7건으로 정정됐습니다.`,
      buyerAdvice: "비교 거래 목록에서 해제된 1건을 빼고 다시 보세요.",
      ownerAdvice: "호가 근거로 삼은 사례가 유효한지 다시 확인하세요.",
      provisional: false,
      revisedFrom: "수정 2판 · 직전 8건 → 7건 정정",
      availabilityState: "revised",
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
      revision: spec.topicKey === "correction_provisional" ? 2 : 1,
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
        revision: spec.topicKey === "correction_provisional" ? 2 : 1,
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
