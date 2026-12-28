/**
 * @file src/domain/magazine/v11/market-data-strip.ts
 * @description 권역 실거래·공실·조달 기준선 결정론 전광판(`MarketDataStripV12`) 빌더
 *              (R6 3-LLM 합의: 비기사 원장·산식 행을 독립 3문장 스토리 카드에서 분리해 서버 결정론 전광판으로 렌더링).
 *
 * 헌법 준수:
 *  - §3: 0.xx억 및 10억 이상 소수 금지, n < 5 범위+건수 표기, 대지 평당가 명시
 *  - §4: 확정 30일(D-60~D-31) 우선, 잠정(D-29~D)은 별도 건수 배지로만 병기, 확정 0건은 '확정 30일 통건물 거래 없음'
 *  - §5: 합성·타 권역 대체 금지 (syntheticFallbackAllowed: false), 기관명·기준 시점 자연어 명시
 */

import { z } from "zod";
import { resolveCanonicalStatPeriodMeta } from "@/domain/editorial";
import {
  CANONICAL_REGION_DISPLAY_LABEL,
  RONE_REGION_KO_LABEL_SSOT,
  RONE_SUBMARKET_KEYS_SSOT,
  isValidPositiveRoneVacancy,
  type CanonicalCreRegionKey,
} from "@/domain/market/region-keys";
import { resolveTxSigunguCode } from "@/domain/trends/tx-ledger";
import {
  formatKoreanWonShort,
  normalizeV11RegionKey,
  resolveDistrictRegionKey,
  type RawMacroRow,
  type RawTransactionRow,
} from "./fact-pack-builder";
import { wonPerPyFromSqm } from "./math-and-slots";
import type { MyMoneyImpact } from "./my-money-calculator";

export const marketDataStripRowSchema = z.object({
  kind: z.enum(["transactions", "vacancy", "financing"]),
  label: z.string().min(1),
  primaryValue: z.string().min(1),
  secondaryDetail: z.string().optional(),
  asOfBadge: z.string().min(1),
  provisionalBadge: z.string().optional(),
});
export type MarketDataStripRowV12 = z.infer<typeof marketDataStripRowSchema>;

export const marketDataStripSchema = z.object({
  regionKey: z.string().min(1),
  regionLabel: z.string().min(1),
  rows: z.array(marketDataStripRowSchema).min(1).max(4),
  sourceCaption: z.string().min(1),
});
export type MarketDataStripV12 = z.infer<typeof marketDataStripSchema>;

const CORE_MIN_KRW = 3_000_000_000;
const CORE_MAX_KRW = 30_000_000_000;

const SERIES_TYPE_KO: Readonly<Record<string, string>> = {
  RONE_OFFICE_VACANCY: "오피스",
  RONE_RETAIL_VACANCY: "중대형 상가",
  RONE_SMALL_RETAIL_VACANCY: "소규모 상가",
};

function toKstYmdFromIso(iso: string): string {
  const ms = Date.parse(iso);
  const safe = Number.isFinite(ms) ? ms : Date.now();
  return new Date(safe + 9 * 3_600_000).toISOString().slice(0, 10);
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function normalizeYmDot(raw: string): string {
  const digits = String(raw ?? "").replace(/[^0-9]/g, "");
  return digits.length >= 6 ? `${digits.slice(0, 4)}.${digits.slice(4, 6)}` : String(raw ?? "").trim();
}

function formatLandPySummary(rows: readonly RawTransactionRow[]): string | null {
  const wons: bigint[] = [];
  for (const r of rows) {
    const p = Number(r.transaction_price ?? 0);
    const landSqm = Number(r.land_area ?? 0);
    if (Number.isFinite(landSqm) && landSqm > 10 && p > 0) {
      wons.push(wonPerPyFromSqm(BigInt(Math.round(p)), landSqm));
    }
  }
  const sorted = [...wons].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (sorted.length === 0) return null;
  if (sorted.length === 1) {
    return `대지 평당가 ${formatKoreanWonShort(sorted[0]!)}/평 (1건)`;
  }
  if (sorted.length < 5) {
    return `대지 평당가 ${formatKoreanWonShort(sorted[0]!)}~${formatKoreanWonShort(sorted[sorted.length - 1]!)}/평 (${sorted.length}건 범위)`;
  }
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / BigInt(2);
  return `대지 평당 중앙값 ${formatKoreanWonShort(median)}/평 (${sorted.length}건)`;
}

export function buildMarketDataStripV12(input: {
  regionKey: string;
  cutoffIso: string;
  txRows: readonly RawTransactionRow[];
  macroRows: readonly RawMacroRow[];
  myMoneyImpact?: MyMoneyImpact | null;
}): MarketDataStripV12 | undefined {
  const targetNorm = normalizeV11RegionKey(input.regionKey);
  const lookupCanon: CanonicalCreRegionKey =
    targetNorm === "all" || targetNorm === "other"
      ? "seoul_all"
      : (targetNorm as CanonicalCreRegionKey);
  const regionLabel =
    targetNorm === "all"
      ? CANONICAL_REGION_DISPLAY_LABEL.seoul_all
      : CANONICAL_REGION_DISPLAY_LABEL[lookupCanon] ?? input.regionKey;

  const cutoffYmd = toKstYmdFromIso(input.cutoffIso);
  // P01 F-07: 시장동향 엔진(analysis-engine.ts)과 동일한 연속 30일 확정 창(D-59~D-30, 속보 D-29~D-0, 공백 0일) SSoT 사용
  const settledStartYmd = shiftYmd(cutoffYmd, -59);
  const settledEndYmd = shiftYmd(cutoffYmd, -30);
  const flashStartYmd = shiftYmd(cutoffYmd, -29);

  const rows: MarketDataStripRowV12[] = [];

  // ── 1) 확정 30일 통건물 실거래 행 (헌법 §3 · §4) ──
  const validTx = input.txRows.filter((tx) => {
    if (tx.cdeal_type === "O" || (tx.cdeal_type && String(tx.cdeal_type).trim() !== "")) return false;
    if (tx.share_dealing_type && /지분/.test(String(tx.share_dealing_type))) return false;
    if (/집합|구분|오피스텔|아파트/.test(`${tx.usage_type ?? ""} ${tx.building_type ?? ""}`)) return false;
    const price = Number(tx.transaction_price ?? 0);
    if (!Number.isFinite(price) || price <= 0) return false;
    const d = String(tx.transaction_date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > cutoffYmd) return false;
    if (targetNorm === "all") return true;
    const resolvedSigungu = resolveTxSigunguCode({
      sigungu_code: tx.sigungu_code,
      district: tx.district,
    });
    return resolveDistrictRegionKey(tx.district, resolvedSigungu || tx.sigungu_code, "other") === targetNorm;
  });

  const settledTx = validTx.filter((tx) => {
    const d = String(tx.transaction_date ?? "").slice(0, 10);
    return d >= settledStartYmd && d <= settledEndYmd;
  });
  const flashTx = validTx.filter((tx) => {
    const d = String(tx.transaction_date ?? "").slice(0, 10);
    return d >= flashStartYmd && d <= cutoffYmd;
  });

  if (settledTx.length > 0) {
    const totalWon = settledTx.reduce(
      (acc, r) => acc + BigInt(Math.round(Number(r.transaction_price ?? 0))),
      BigInt(0),
    );
    const landUnitText = formatLandPySummary(settledTx);
    const coreCandidates = settledTx.filter((r) => {
      const p = Number(r.transaction_price ?? 0);
      return p >= CORE_MIN_KRW && p <= CORE_MAX_KRW;
    });
    const repPool = coreCandidates.length > 0 ? coreCandidates : settledTx;
    const rep = [...repPool].sort(
      (a, b) => Number(b.transaction_price ?? 0) - Number(a.transaction_price ?? 0),
    )[0]!;
    const repWon = BigInt(Math.round(Number(rep.transaction_price ?? 0)));
    const repLandSqm = Number(rep.land_area ?? 0);
    const repWpp =
      Number.isFinite(repLandSqm) && repLandSqm > 10 ? wonPerPyFromSqm(repWon, repLandSqm) : null;
    const repDetail = `${String(rep.dong ?? rep.district ?? "").trim()} ${String(rep.usage_type ?? "통건물").trim()} ${formatKoreanWonShort(repWon)}${repWpp ? ` (대지 평당가 ${formatKoreanWonShort(repWpp)}/평)` : ""}`.trim();

    rows.push({
      kind: "transactions",
      label: "통건물 실거래",
      primaryValue: `${settledTx.length}건 · 총 ${formatKoreanWonShort(totalWon)}${landUnitText ? ` · ${landUnitText}` : ""}`,
      secondaryDetail: `대표 체결: ${repDetail}`,
      asOfBadge: `확정 30일 (${settledStartYmd.slice(5)}~${settledEndYmd.slice(5)} 신고 확정분)`,
      ...(flashTx.length > 0 ? { provisionalBadge: `최근 30일 잠정 신고 ${flashTx.length}건 별도` } : {}),
    });
  } else {
    rows.push({
      kind: "transactions",
      label: "통건물 실거래",
      primaryValue: "확정 30일 통건물 거래 없음",
      asOfBadge: `확정 30일 (${settledStartYmd.slice(5)}~${settledEndYmd.slice(5)} 신고 확정분)`,
      ...(flashTx.length > 0 ? { provisionalBadge: `최근 30일 잠정 신고 ${flashTx.length}건 별도` } : {}),
    });
  }

  // ── 2) R-ONE 권역 세부 상권 공실률 대비 행 ──
  const subKeys = RONE_SUBMARKET_KEYS_SSOT[lookupCanon] ?? RONE_SUBMARKET_KEYS_SSOT.seoul_all;
  const roneRows = input.macroRows.filter((m) => {
    const sc = String(m.series_code ?? "");
    const val = Number(m.value);
    return (
      String(m.provider ?? "") === "reb_rone" &&
      Boolean(SERIES_TYPE_KO[sc]) &&
      subKeys.includes(String(m.region_key ?? "")) &&
      isValidPositiveRoneVacancy(sc, val)
    );
  });

  if (roneRows.length > 0) {
    const latestBySeriesAndKey = new Map<string, RawMacroRow>();
    for (const r of roneRows) {
      const k = `${r.series_code}|${r.region_key}`;
      const cur = latestBySeriesAndKey.get(k);
      if (!cur || String(r.period_label ?? "").localeCompare(String(cur.period_label ?? "")) > 0) {
        latestBySeriesAndKey.set(k, r);
      }
    }
    const latestList = [...latestBySeriesAndKey.values()];
    const topPeriod = latestList
      .map((r) => String(r.period_label ?? "").trim())
      .sort()
      .reverse()[0]!;
    const sameQuarter = latestList.filter((r) => String(r.period_label ?? "").trim() === topPeriod);
    const statPeriod = resolveCanonicalStatPeriodMeta(topPeriod, input.cutoffIso);

    // Prefer series with >= 2 submarkets in the same quarter (excluding aggregate parent key when sub-districts exist)
    let chosenSeries = "";
    let chosenItems: RawMacroRow[] = [];
    for (const sc of ["RONE_OFFICE_VACANCY", "RONE_RETAIL_VACANCY", "RONE_SMALL_RETAIL_VACANCY"]) {
      const allForSeries = sameQuarter
        .filter((r) => r.series_code === sc)
        .sort((a, b) => Number(a.value) - Number(b.value));
      const subOnly = allForSeries.filter((r) => String(r.region_key ?? "") !== lookupCanon);
      const list = subOnly.length >= 2 ? subOnly : allForSeries;
      if (list.length >= 2) {
        chosenSeries = sc;
        chosenItems = list;
        break;
      }
      if (list.length === 1 && chosenItems.length === 0) {
        chosenSeries = sc;
        chosenItems = list;
      }
    }

    if (chosenItems.length >= 2) {
      const lo = chosenItems[0]!;
      const hi = chosenItems[chosenItems.length - 1]!;
      const loName = RONE_REGION_KO_LABEL_SSOT[String(lo.region_key ?? "")] ?? String(lo.region_key ?? "");
      const hiName = RONE_REGION_KO_LABEL_SSOT[String(hi.region_key ?? "")] ?? String(hi.region_key ?? "");
      rows.push({
        kind: "vacancy",
        label: `${SERIES_TYPE_KO[chosenSeries]} 공실률`,
        primaryValue: `${loName} ${Number(lo.value).toFixed(2)}% ~ ${hiName} ${Number(hi.value).toFixed(2)}%`,
        asOfBadge: `R-ONE ${statPeriod.naturalPeriodKo}`,
      });
    } else if (chosenItems.length === 1) {
      const item = chosenItems[0]!;
      const name = RONE_REGION_KO_LABEL_SSOT[String(item.region_key ?? "")] ?? regionLabel;
      rows.push({
        kind: "vacancy",
        label: `${SERIES_TYPE_KO[chosenSeries]} 공실률`,
        primaryValue: `${name} ${Number(item.value).toFixed(2)}%`,
        asOfBadge: `R-ONE ${statPeriod.naturalPeriodKo}`,
      });
    }
  }

  // ── 3) 한국은행 조달금리 및 100억 LTV 60% 월 이자 기준선 행 (마감월 상한 준수) ──
  const cutoffYmCompact = cutoffYmd.slice(0, 7).replace("-", "");
  const isAtOrBeforeCutoffYm = (rawPeriod: string): boolean => {
    const digits = String(rawPeriod ?? "").replace(/[^0-9]/g, "").slice(0, 6);
    return digits.length !== 6 || digits <= cutoffYmCompact;
  };
  const loanRows = input.macroRows
    .filter(
      (m) =>
        String(m.series_code ?? "") === "BOK_CORP_LOAN_NEW" &&
        Number.isFinite(Number(m.value)) &&
        isAtOrBeforeCutoffYm(String(m.period_label ?? "")),
    )
    .sort((a, b) => String(b.period_label ?? "").localeCompare(String(a.period_label ?? "")));
  const baseRows = input.macroRows
    .filter(
      (m) =>
        String(m.series_code ?? "") === "BOK_BASE_RATE" &&
        Number.isFinite(Number(m.value)) &&
        isAtOrBeforeCutoffYm(String(m.period_label ?? "")),
    )
    .sort((a, b) => String(b.period_label ?? "").localeCompare(String(a.period_label ?? "")));

  const latestLoan = loanRows[0];
  const latestBase = baseRows[0];
  if (latestLoan || latestBase) {
    const rateParts: string[] = [];
    if (latestLoan) {
      rateParts.push(
        `기업 신규대출 연 ${Number(latestLoan.value).toFixed(2)}% (${normalizeYmDot(String(latestLoan.period_label ?? ""))} 집계)`,
      );
    }
    if (latestBase) {
      rateParts.push(
        `기준금리 연 ${Number(latestBase.value).toFixed(2)}% (${normalizeYmDot(String(latestBase.period_label ?? ""))} 기준)`,
      );
    }
    const monthlyInterestLabel = input.myMoneyImpact?.per100EokMonthlyLabel;
    rows.push({
      kind: "financing",
      label: "조달금리 기준선",
      primaryValue: rateParts.join(" · "),
      ...(monthlyInterestLabel
        ? {
            secondaryDetail: `100억 매입·대출 60억 가정 시 월 이자 약 ${monthlyInterestLabel}`,
          }
        : {}),
      asOfBadge: "한국은행 ECOS",
    });
  }

  if (rows.length === 0) return undefined;

  return {
    regionKey: targetNorm,
    regionLabel,
    rows,
    sourceCaption:
      "출처: 국토교통부 실거래가 공개시스템(계약 후 30일 경과 확정 집계) · 한국부동산원 R-ONE · 한국은행 ECOS",
  };
}
