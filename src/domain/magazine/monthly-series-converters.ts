/**
 * @file src/domain/magazine/monthly-series-converters.ts
 * @description P06 공용 변환기 — `market_macro_series` / `monthly_market_snapshots` 원시 행을
 *   수동 API(`/api/broker/magazine/monthly-stats`)와 배치(`v10-ensemble-batch`)가 동일한 계약으로 정규화한다.
 */

import type { BokMonthlyLoanRatePoint } from "@/lib/external/bok-ecos-api";
import type {
  BokBaseRateHistoryPoint,
  DbRentalTrendRow,
} from "./monthly-stats-hydration";

export interface RawMacroSeriesRow {
  provider?: string | null;
  series_code?: string | null;
  region_key?: string | null;
  period_type?: string | null;
  period_label?: string | null;
  value?: number | string | null;
  unit?: string | null;
  source_citation?: string | null;
}

function normalizeYmDigits(raw: unknown): string {
  const digits = String(raw ?? "").replace(/[^0-9]/g, "");
  if (digits.length === 6) return digits;
  if (digits.length === 4) return `20${digits}`;
  return "";
}

/**
 * 원시 `market_macro_series` / `macro_series` 배열에서 유효한 전국 신규 기업대출금리(BOK_CORP_LOAN_NEW)와
 * 한국은행 기준금리(BOK_BASE_RATE) 시계열을 각각 추출·정렬한다.
 */
export function convertMacroSeriesToBokRates(
  rows: readonly RawMacroSeriesRow[] | null | undefined,
): {
  bokLoanRates: BokMonthlyLoanRatePoint[];
  bokBaseRates: BokBaseRateHistoryPoint[];
} {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { bokLoanRates: [], bokBaseRates: [] };
  }

  const loanByYm = new Map<string, BokMonthlyLoanRatePoint>();
  const baseByYm = new Map<string, BokBaseRateHistoryPoint>();

  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const code = String(r.series_code ?? "").trim().toUpperCase();
    const val = Number(r.value);
    if (!Number.isFinite(val)) continue;
    const ym = normalizeYmDigits(r.period_label);
    if (!ym) continue;

    if (code === "BOK_CORP_LOAN_NEW" || (!code && typeof (r as { corporateLoanRatePct?: unknown }).corporateLoanRatePct === "number")) {
      loanByYm.set(ym, {
        ym,
        periodLabel: `${ym.slice(2, 4)}.${ym.slice(4, 6)}`,
        corporateLoanRatePct: val,
      });
    } else if (code === "BOK_BASE_RATE") {
      baseByYm.set(ym, { ym, ratePct: val });
    }
  }

  // 이미 변환된 BokMonthlyLoanRatePoint 배열이 들어온 경우도 손실 없이 통과
  for (const r of rows as Array<Record<string, unknown>>) {
    if (
      typeof r?.corporateLoanRatePct === "number" &&
      Number.isFinite(r.corporateLoanRatePct) &&
      typeof r?.ym === "string"
    ) {
      const ym = normalizeYmDigits(r.ym);
      if (ym && !loanByYm.has(ym)) {
        loanByYm.set(ym, {
          ym,
          periodLabel: typeof r.periodLabel === "string" && r.periodLabel ? r.periodLabel : `${ym.slice(2, 4)}.${ym.slice(4, 6)}`,
          corporateLoanRatePct: r.corporateLoanRatePct,
        });
      }
    }
  }

  const bokLoanRates = Array.from(loanByYm.values()).sort((a, b) => a.ym.localeCompare(b.ym));
  const bokBaseRates = Array.from(baseByYm.values()).sort((a, b) => a.ym.localeCompare(b.ym));
  return { bokLoanRates, bokBaseRates };
}

/**
 * 원시 `market_macro_series` / `rental_series` 배열을 `DbRentalTrendRow[]` 규격으로 정규화한다.
 */
export function convertRentalSeriesRows(
  rows: readonly RawMacroSeriesRow[] | null | undefined,
): DbRentalTrendRow[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const out: DbRentalTrendRow[] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const rawAny = r as Record<string, unknown>;
    if (typeof rawAny.quarter === "string" && typeof rawAny.vacancy_rate === "number") {
      out.push({
        quarter: rawAny.quarter,
        region: typeof rawAny.region === "string" ? rawAny.region : undefined,
        vacancy_rate: rawAny.vacancy_rate,
        rental_index:
          typeof rawAny.rental_index === "number"
            ? rawAny.rental_index
            : typeof rawAny.rent_index === "number"
              ? rawAny.rent_index
              : null,
      });
      continue;
    }
    const val = Number(r.value);
    const quarter = String(r.period_label ?? "").trim();
    if (!quarter || !Number.isFinite(val)) continue;
    const code = String(r.series_code ?? "").toUpperCase();
    const isRentIndex = code.includes("RENT_INDEX");
    out.push({
      quarter,
      region: r.region_key ?? undefined,
      vacancy_rate: isRentIndex ? null : val,
      rental_index: isRentIndex ? val : null,
    });
  }
  return out.sort((a, b) => (a.quarter ?? "").localeCompare(b.quarter ?? ""));
}
