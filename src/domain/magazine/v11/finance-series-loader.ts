/**
 * src/domain/magazine/v11/finance-series-loader.ts
 *
 * Properly fetches the latest observation for every distinct series in `market_macro_series`
 * (avoiding the ASCII sort trap where `'202610' > '2026-12-17'` masked daily BOK rates!).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveCanonicalStatPeriodMeta } from "@/domain/editorial";
import type { RawMacroRow } from "./fact-pack-builder";

export interface LatestFinanceSnapshot {
  rows: RawMacroRow[];
  historyRows?: RawMacroRow[];
  corpLoanRate?: { value: number; periodLabel: string };
  baseRate?: { value: number; periodLabel: string };
  ktb3yDaily?: { value: number; periodLabel: string };
  ktb10yDaily?: { value: number; periodLabel: string };
  cd91dDaily?: { value: number; periodLabel: string };
  corpBondAa3yDaily?: { value: number; periodLabel: string };
}

function normalizeSortablePeriod(label: string): string {
  const clean = label.trim();
  if (/^\d{6}$/.test(clean)) return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-00`;
  if (/^\d{4}[-\s]*Q([1-4])$/i.test(clean)) {
    const m = clean.match(/^(\d{4})[-\s]*Q([1-4])$/i)!;
    const mm = String(Number(m[2]) * 3).padStart(2, "0");
    return `${m[1]}-${mm}-00`;
  }
  return clean;
}

export async function loadDiverseMacroSnapshot(
  supabase: SupabaseClient,
  options?: { maxPeriodYmd?: string },
): Promise<LatestFinanceSnapshot> {
  const { data, error } = await supabase
    .from("market_macro_series")
    .select("id, provider, series_code, region_key, period_type, period_label, value, unit, is_provisional, source_citation, fetched_at")
    .order("fetched_at", { ascending: false })
    .limit(500);

  if (error) throw new Error(`market_macro_series load failed: ${error.message}`);
  const rawAllRows = (data ?? []) as RawMacroRow[];
  const maxYmd = options?.maxPeriodYmd?.trim();
  const allRows = maxYmd
    ? rawAllRows.filter((r) => {
        const meta = resolveCanonicalStatPeriodMeta(String(r.period_label ?? ""), `${maxYmd}T00:00:00.000Z`);
        const asOfYmd = meta.periodAsOfIso.slice(0, 10);
        return asOfYmd <= maxYmd;
      })
    : rawAllRows;

  // Keep latest row per (series_code, region_key) using normalized sortable period
  const latestByKey = new Map<string, RawMacroRow>();
  for (const r of allRows) {
    const key = `${r.series_code ?? ""}|${r.region_key ?? "national"}`;
    const cur = latestByKey.get(key);
    if (!cur) {
      latestByKey.set(key, r);
      continue;
    }
    if (
      normalizeSortablePeriod(String(r.period_label ?? "")) >
      normalizeSortablePeriod(String(cur.period_label ?? ""))
    ) {
      latestByKey.set(key, r);
    }
  }

  const pick = (code: string): { value: number; periodLabel: string } | undefined => {
    const row = latestByKey.get(`${code}|national`);
    if (!row) return undefined;
    const val = Number(row.value);
    if (!Number.isFinite(val)) return undefined;
    return { value: val, periodLabel: String(row.period_label ?? "") };
  };

  return {
    rows: [...latestByKey.values()],
    historyRows: allRows,
    corpLoanRate: pick("BOK_CORP_LOAN_NEW"),
    baseRate: pick("BOK_BASE_RATE"),
    ktb3yDaily: pick("BOK_KTB_3Y_DAILY") ?? pick("BOK_KTB_3Y"),
    ktb10yDaily: pick("BOK_KTB_10Y_DAILY") ?? pick("BOK_KTB_10Y"),
    cd91dDaily: pick("BOK_CD_91D_DAILY") ?? pick("BOK_CD_91D"),
    corpBondAa3yDaily: pick("BOK_CORP_BOND_AA3Y_DAILY") ?? pick("BOK_CORP_BOND_AA3Y"),
  };
}
