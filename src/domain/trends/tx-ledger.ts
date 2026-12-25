/**
 * @file src/domain/trends/tx-ledger.ts
 * @description CREDEAL R2.2 시장동향 실거래 원장 계산기 (`p1.tx.v1`).
 *
 * 불변 원칙:
 * 1) `R22_REGION_SCOPE_MAP`의 5자리 시군구 코드(`codeSet`)로만 집계하며 타 권역·미지원 권역을 대체하지 않는다.
 * 2) 계약일 기준(`contract`), 통건물(`일반`) 한정, 해제(`cdeal_type`) 건 제외, 정정 반전을 결정론 반영한다.
 * 3) `whole_ge5`(>=5억)와 `whole_30_500`(30~500억) 모집단을 엄격 분리한다.
 * 4) 유효 연면적 표본 `n < 3`이면 평당가 산출을 보류(`withheld`)하고, `3 <= n <= 6`은 주의 문구를 명시한다.
 */

import {
  R22_REGION_SCOPE_MAP,
  type R22CanonicalRegionKey,
} from "@/domain/magazine/r22-contracts";
import type {
  P1TxAnalysisContract,
  TrendPopulation,
  TrendSourceRef,
} from "./types";

export interface TrendRawTransaction {
  id?: string;
  sigungu_code?: string | null;
  district?: string | null;
  dong?: string | null;
  usage_type?: string | null;
  transaction_date: string; // YYYY-MM-DD
  transaction_price: number; // KRW (원)
  building_area?: number | null; // ㎡
  land_area?: number | null;
  building_type?: string | null;
  cdeal_type?: string | null;
  cancel_date?: string | null;
  share_dealing_type?: string | null;
  correction_state?: "original" | "amended" | "cancelled";
  raw_data?: Record<string, unknown> | null;
}

export const DISTRICT_TO_SIGUNGU_MAP: Readonly<Record<string, string>> = {
  강남구: "11680",
  서초구: "11650",
  성동구: "11200",
  광진구: "11215",
  마포구: "11440",
  용산구: "11170",
  종로구: "11110",
  중구: "11140",
  영등포구: "11560",
  송파구: "11710",
  강동구: "11740",
  분당구: "41135",
  "성남시 분당구": "41135",
  성남시: "41135",
  수정구: "41131",
  중원구: "41133",
  동작구: "11590",
  관악구: "11620",
  구로구: "11530",
  금천구: "11545",
  강서구: "11500",
  양천구: "11470",
  서대문구: "11410",
  은평구: "11380",
  성북구: "11290",
  동대문구: "11230",
  중랑구: "11260",
  강북구: "11305",
  도봉구: "11320",
  노원구: "11350",
};

/**
 * 3단계 시군구 코드 해석기:
 * 1) `row.sigungu_code` (5자리 숫자)
 * 2) `row.raw_data.sigunguCode` (5자리 숫자)
 * 3) `DISTRICT_TO_SIGUNGU_MAP` 정확/부분 매칭
 */
export function resolveTxSigunguCode(row: {
  sigungu_code?: string | null;
  district?: string | null;
  raw_data?: Record<string, unknown> | null;
}): string {
  const direct = String(row.sigungu_code ?? "").trim();
  if (/^\d{5}$/.test(direct)) return direct;

  const rawCode = String(
    (row.raw_data as { sigunguCode?: unknown; sigungu_code?: unknown } | null | undefined)?.sigunguCode ??
      (row.raw_data as { sigunguCode?: unknown; sigungu_code?: unknown } | null | undefined)?.sigungu_code ??
      "",
  ).trim();
  if (/^\d{5}$/.test(rawCode)) return rawCode;

  const dist = String(row.district ?? "").trim();
  if (!dist) return "";
  if (DISTRICT_TO_SIGUNGU_MAP[dist]) return DISTRICT_TO_SIGUNGU_MAP[dist]!;
  for (const [label, code] of Object.entries(DISTRICT_TO_SIGUNGU_MAP)) {
    if (dist.includes(label)) return code;
  }
  return "";
}

export interface TxWindowAggregate {
  start: string;
  endExclusive: string;
  count: number;
  totalKrw: number;
  largestKrw: number;
  exLargestTotalKrw: number;
  areaValidCount: number;
  medianPricePerPyungKrw: number | null;
  minPricePerPyungKrw: number | null;
  maxPricePerPyungKrw: number | null;
  landAreaValidCount: number;
  medianLandPricePerPyungKrw: number | null;
  minLandPricePerPyungKrw: number | null;
  maxLandPricePerPyungKrw: number | null;
  corpBuyerCount: number;
  buyerKnownCount: number;
  corpBuyerRatioPct: number | null;
  topDealDong: string | null;
  topDealDate: string | null;
  cancelledExcludedCount: number;
  completeness: "complete" | "partial" | "missing" | "provisional";
}

const SQM_PER_PYEONG = 3.3058;

export function isWholeBuildingLedgerRow(row: TrendRawTransaction): boolean {
  const bType = String(row.building_type ?? "일반").trim();
  if (/집합|구분|오피스텔|아파트/.test(bType)) return false;
  if (row.share_dealing_type && /지분/.test(String(row.share_dealing_type))) return false;
  return true;
}

export function isCancelledLedgerRow(row: TrendRawTransaction): boolean {
  if (row.correction_state === "cancelled") return true;
  if (row.cancel_date && String(row.cancel_date).trim().length > 0) return true;
  const cd = String(row.cdeal_type ?? "").trim().toUpperCase();
  return cd === "O" || cd === "Y" || cd.includes("해제");
}

export function matchesPopulationFilter(
  priceKrw: number,
  population: TrendPopulation,
): boolean {
  if (!Number.isFinite(priceKrw) || priceKrw <= 0) return false;
  if (population === "whole_30_500") {
    return priceKrw >= 3_000_000_000 && priceKrw <= 50_000_000_000;
  }
  return priceKrw >= 500_000_000;
}

function medianNumber(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

export function aggregateLedgerWindow(params: {
  rows: readonly TrendRawTransaction[];
  codeSet: readonly string[];
  population: TrendPopulation;
  start: string;
  endExclusive: string;
  completeness?: "complete" | "partial" | "missing" | "provisional";
}): TxWindowAggregate {
  const allowedCodes = new Set(params.codeSet);
  const prices: number[] = [];
  const pricePerPyungList: number[] = [];
  const landPricePerPyungList: number[] = [];
  let corpBuyerCount = 0;
  let buyerKnownCount = 0;
  let largestKrwSeen = 0;
  let topDealDong: string | null = null;
  let topDealDate: string | null = null;
  let cancelledExcludedCount = 0;

  for (const row of params.rows) {
    if (!row || typeof row.transaction_date !== "string") continue;
    const resolvedCode = resolveTxSigunguCode(row);
    if (resolvedCode && !allowedCodes.has(resolvedCode)) {
      continue;
    }
    const d = row.transaction_date.slice(0, 10);
    if (d < params.start || d >= params.endExclusive) continue;
    if (!isWholeBuildingLedgerRow(row)) continue;

    if (isCancelledLedgerRow(row)) {
      cancelledExcludedCount += 1;
      continue;
    }

    const priceKrw = Number(row.transaction_price);
    if (!matchesPopulationFilter(priceKrw, params.population)) continue;

    const roundedPrice = Math.round(priceKrw);
    prices.push(roundedPrice);
    if (roundedPrice >= largestKrwSeen) {
      largestKrwSeen = roundedPrice;
      topDealDong = row.dong ? String(row.dong).trim() : null;
      topDealDate = d;
    }

    const areaSqm = Number(row.building_area ?? 0);
    if (Number.isFinite(areaSqm) && areaSqm > 10) {
      const pyeong = areaSqm / SQM_PER_PYEONG;
      pricePerPyungList.push(Math.round(priceKrw / pyeong));
    }

    const landSqm = Number(row.land_area ?? 0);
    if (Number.isFinite(landSqm) && landSqm > 10) {
      const landPyeong = landSqm / SQM_PER_PYEONG;
      landPricePerPyungList.push(Math.round(priceKrw / landPyeong));
    }

    const buyerGbn = String(
      (row.raw_data as { buyerGbn?: unknown } | null | undefined)?.buyerGbn ?? "",
    ).trim();
    if (buyerGbn === "법인" || buyerGbn === "개인") {
      buyerKnownCount += 1;
      if (buyerGbn === "법인") corpBuyerCount += 1;
    }
  }

  const totalKrw = prices.reduce((acc, v) => acc + v, 0);
  const largestKrw = prices.length > 0 ? Math.max(...prices) : 0;
  const exLargestTotalKrw = prices.length > 1 ? totalKrw - largestKrw : 0;
  const sortedGfaPy = [...pricePerPyungList].sort((a, b) => a - b);
  const medianPricePerPyungKrw =
    sortedGfaPy.length >= 3 ? medianNumber(sortedGfaPy) : null;
  const minPricePerPyungKrw = sortedGfaPy.length > 0 ? sortedGfaPy[0]! : null;
  const maxPricePerPyungKrw =
    sortedGfaPy.length > 0 ? sortedGfaPy[sortedGfaPy.length - 1]! : null;
  const sortedLandPy = [...landPricePerPyungList].sort((a, b) => a - b);
  const medianLandPricePerPyungKrw =
    sortedLandPy.length >= 1 ? medianNumber(sortedLandPy) : null;
  const minLandPricePerPyungKrw = sortedLandPy.length > 0 ? sortedLandPy[0]! : null;
  const maxLandPricePerPyungKrw =
    sortedLandPy.length > 0 ? sortedLandPy[sortedLandPy.length - 1]! : null;
  const corpBuyerRatioPct =
    buyerKnownCount >= 1 ? Math.round((corpBuyerCount / buyerKnownCount) * 100) : null;

  return {
    start: params.start,
    endExclusive: params.endExclusive,
    count: prices.length,
    totalKrw,
    largestKrw,
    exLargestTotalKrw,
    areaValidCount: pricePerPyungList.length,
    medianPricePerPyungKrw,
    minPricePerPyungKrw,
    maxPricePerPyungKrw,
    landAreaValidCount: sortedLandPy.length,
    medianLandPricePerPyungKrw,
    minLandPricePerPyungKrw,
    maxLandPricePerPyungKrw,
    corpBuyerCount,
    buyerKnownCount,
    corpBuyerRatioPct,
    topDealDong,
    topDealDate,
    cancelledExcludedCount,
    completeness: params.completeness ?? "complete",
  };
}

export function buildP1TxContractFromLedger(params: {
  analysisId: string;
  revision: number;
  regionKey: R22CanonicalRegionKey;
  population: TrendPopulation;
  asOf: string;
  reviewAfter: string;
  synthetic: boolean;
  sourceRefs: TrendSourceRef[];
  rows: readonly TrendRawTransaction[];
  currentWindow: { start: string; endExclusive: string; completeness?: "complete" | "partial" | "missing" | "provisional" };
  previousWindow: { start: string; endExclusive: string; completeness?: "complete" | "partial" | "missing" | "provisional" };
  mode?: "tx_concentration" | "price_per_pyeong" | "correction_provisional";
  question: string;
}): {
  contract: P1TxAnalysisContract;
  currentAgg: TxWindowAggregate;
  previousAgg: TxWindowAggregate;
} {
  const scopeSpec = R22_REGION_SCOPE_MAP[params.regionKey];
  if (!scopeSpec || scopeSpec.regionKey === "unsupported") {
    throw new Error(`UNSUPPORTED_REGION_SCOPE:${params.regionKey}`);
  }

  const currentAgg = aggregateLedgerWindow({
    rows: params.rows,
    codeSet: scopeSpec.codeSet,
    population: params.population,
    ...params.currentWindow,
  });
  const previousAgg = aggregateLedgerWindow({
    rows: params.rows,
    codeSet: scopeSpec.codeSet,
    population: params.population,
    ...params.previousWindow,
  });

  const reasonCodes: string[] = [];
  const mode = params.mode ?? "tx_concentration";

  if (currentAgg.completeness === "missing" || previousAgg.completeness === "missing") {
    reasonCodes.push("DATA_DELAYED_OR_MISSING");
  } else if (currentAgg.completeness !== "complete" || previousAgg.completeness !== "complete") {
    reasonCodes.push("PROVISIONAL_REPORTING_WINDOW");
  }

  if (mode === "price_per_pyeong" && currentAgg.areaValidCount < 3) {
    reasonCodes.push("INSUFFICIENT_AREA_SAMPLE");
  }

  const hasBlockedRight = params.sourceRefs.some((s) => s.rights !== "derived_allowed");
  if (hasBlockedRight) {
    reasonCodes.push("SOURCE_RIGHTS_UNVERIFIED");
  }

  const isWithheld =
    reasonCodes.includes("DATA_DELAYED_OR_MISSING") ||
    reasonCodes.includes("INSUFFICIENT_AREA_SAMPLE") ||
    reasonCodes.includes("SOURCE_RIGHTS_UNVERIFIED");

  const state: P1TxAnalysisContract["state"] = isWithheld
    ? "withheld"
    : reasonCodes.length === 0
      ? "verified"
      : "candidate";

  const countDelta =
    currentAgg.completeness === "missing" || previousAgg.completeness === "missing"
      ? null
      : currentAgg.count - previousAgg.count;
  const totalDeltaKrw =
    currentAgg.completeness === "missing" || previousAgg.completeness === "missing"
      ? null
      : currentAgg.totalKrw - previousAgg.totalKrw;
  const totalDeltaBp =
    totalDeltaKrw !== null && previousAgg.totalKrw > 0
      ? Math.round((totalDeltaKrw / previousAgg.totalKrw) * 10_000)
      : null;
  const exLargestDeltaKrw =
    currentAgg.completeness === "missing" || previousAgg.completeness === "missing"
      ? null
      : currentAgg.exLargestTotalKrw - previousAgg.exLargestTotalKrw;

  const popLabel =
    params.population === "whole_30_500"
      ? "일반 통건물 · 30억~500억 원 구간"
      : "일반 통건물 · 5억 원 이상 전수";

  const caveatParts = [
    popLabel,
    "계약일 기준(계약 후 30일 이내 실거래 신고 기한으로 최근 1개월 수치는 잠정치일 수 있음)",
  ];
  if (mode === "price_per_pyeong" && currentAgg.areaValidCount < 3) {
    caveatParts.push(
      `연면적 확인 표본이 ${currentAgg.areaValidCount}건(3건 미만)이어서 평당가 산출을 보류했습니다.`,
    );
  } else if (
    mode === "price_per_pyeong" &&
    currentAgg.areaValidCount >= 3 &&
    currentAgg.areaValidCount <= 6
  ) {
    caveatParts.push(
      `유효 표본이 ${currentAgg.areaValidCount}건(3~6건 소표본)으로 개별 건물 입지·규모에 따른 편차에 유의하세요.`,
    );
  }
  if (currentAgg.cancelledExcludedCount > 0 || previousAgg.cancelledExcludedCount > 0) {
    caveatParts.push(
      `해제 거래 ${currentAgg.cancelledExcludedCount + previousAgg.cancelledExcludedCount}건은 집계에서 제외했습니다.`,
    );
  }

  const contract: P1TxAnalysisContract = {
    contractVersion: "p1.tx.v1",
    synthetic: params.synthetic,
    analysisId: params.analysisId,
    revision: params.revision,
    asOf: params.asOf,
    reviewAfter: params.reviewAfter,
    scope: {
      regionKey: params.regionKey,
      codeSet: [...scopeSpec.codeSet],
      label: scopeSpec.scopeLabel,
      regionVersion: scopeSpec.scopeVersion,
      population: params.population,
      asset: "whole_building",
      dateBasis: "contract",
    },
    sourceRefs: params.sourceRefs,
    current: {
      start: currentAgg.start,
      endExclusive: currentAgg.endExclusive,
      count: currentAgg.completeness === "missing" ? null : currentAgg.count,
      totalKrw: currentAgg.completeness === "missing" ? null : currentAgg.totalKrw,
      largestKrw: currentAgg.completeness === "missing" ? null : currentAgg.largestKrw,
      completeness: currentAgg.completeness,
    },
    previous: {
      start: previousAgg.start,
      endExclusive: previousAgg.endExclusive,
      count: previousAgg.completeness === "missing" ? null : previousAgg.count,
      totalKrw: previousAgg.completeness === "missing" ? null : previousAgg.totalKrw,
      largestKrw: previousAgg.completeness === "missing" ? null : previousAgg.largestKrw,
      completeness: previousAgg.completeness,
    },
    result: {
      countDelta,
      totalDeltaKrw,
      totalDeltaBp,
      exLargestDeltaKrw,
    },
    state,
    reasonCodes: Array.from(new Set(reasonCodes)),
    question: params.question,
    caveat: caveatParts.join(" · "),
  };

  return { contract, currentAgg, previousAgg };
}
