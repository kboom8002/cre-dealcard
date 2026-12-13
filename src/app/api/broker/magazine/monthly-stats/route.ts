import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { requireBrokerContext, jsonError } from "@/lib/magazine/authz";
import { toKstDate } from "@/lib/magazine/kst";
import { fetchBokMonthlyLoanRates } from "@/lib/external/bok-ecos-api";
import {
  fetchMonthlyWholeBuildingTransactions,
  type WholeBuildingMonthlyTxFetchMeta,
} from "@/lib/external/real-transaction-api";
import { normalizeMonthlyRegionKey } from "@/domain/magazine/monthly-stats-charts";
import {
  buildDefaultMonthlyGraphicPair,
  hydrateMonthlyChartsFromDbRows,
  hydrateMonthlyChartsFromRpcRows,
  REGION_DISTRICT_KEYWORDS,
  REGION_SIGUNGU_CODES,
  resolveMonthlyGraphicPair,
  type DbCommercialDistrictRow,
  type DbRentalTrendRow,
  type DbTransactionRow,
  type RpcMonthlyTxStatRow,
} from "@/domain/magazine/monthly-stats-hydration";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function safeSupabaseRows<T>(query: PromiseLike<{ data: T[] | null }>): Promise<{ data: T[] | null }> {
  try {
    return await query;
  } catch {
    return { data: null };
  }
}

export async function GET(request: NextRequest) {
  const { ctx, error } = await requireBrokerContext(request);
  if (error || !ctx) {
    return error ?? jsonError("UNAUTHORIZED", "로그인이 필요합니다.", 401);
  }

  const sp = request.nextUrl.searchParams;
  const regionKey = normalizeMonthlyRegionKey(sp.get("region") ?? "gbd");
  const { pairId, pair } = resolveMonthlyGraphicPair(sp.get("pair") ?? "molit_bok");
  const yearMonth = sp.get("ym") ?? sp.get("yearMonth") ?? undefined;

  try {
    const supabase = createServiceClient();
    const keywords = REGION_DISTRICT_KEYWORDS[regionKey] ?? REGION_DISTRICT_KEYWORDS.gbd;
    const sigunguCodes = REGION_SIGUNGU_CODES[regionKey] ?? REGION_SIGUNGU_CODES.gbd;

    const sixMonthsAgo = toKstDate(new Date(Date.now() - 185 * 86_400_000));

    // 1. 서버 측 권역별 월별 실거래 집계 RPC 우선 호출 (표본 < 3건 중앙값 억제, 빈 월 표본 없음 포함)
    let rpcMonthlyRows: RpcMonthlyTxStatRow[] | null = null;
    try {
      if (typeof (supabase as { rpc?: unknown }).rpc === "function") {
        const rpcRes = await (
          supabase as {
            rpc: (fn: string, params: Record<string, unknown>) => PromiseLike<{ data?: unknown; error?: unknown }>;
          }
        ).rpc("get_monthly_regional_tx_stats", {
          p_sigungu_codes: [...sigunguCodes],
          p_district_keywords: [...keywords],
          p_months: 6,
          p_anchor_ym: yearMonth ?? null,
        });
        if (!rpcRes?.error && Array.isArray(rpcRes?.data)) {
          rpcMonthlyRows = rpcRes.data as RpcMonthlyTxStatRow[];
        }
      }
    } catch {
      rpcMonthlyRows = null;
    }

    const districtOrExpr = keywords
      .flatMap((kw) => [`district.ilike.%${kw}%`, `dong.ilike.%${kw}%`, `address.ilike.%${kw}%`])
      .join(",");

    let txQuery = supabase
      .from("external_transactions")
      .select("transaction_date, transaction_price, building_area, land_area, district, dong, address, raw_data")
      .gte("transaction_date", sixMonthsAgo)
      .order("transaction_date", { ascending: false })
      .limit(500);
    if (districtOrExpr && typeof (txQuery as { or?: (expr: string) => unknown }).or === "function") {
      txQuery = (txQuery as { or: (expr: string) => typeof txQuery }).or(districtOrExpr);
    }

    const [txRes, rentalRes, commRes, macroRes, bokRes] = await Promise.all([
      safeSupabaseRows<DbTransactionRow>(txQuery),
      safeSupabaseRows<DbRentalTrendRow>(
        supabase
          .from("rental_trend_data")
          .select("region, quarter, vacancy_rate, rental_index")
          .eq("region", regionKey)
          .order("quarter", { ascending: true })
          .limit(8),
      ),
      safeSupabaseRows<DbCommercialDistrictRow>(
        supabase
          .from("commercial_district")
          .select("district_name, sales_volume_index, footfall_index")
          .limit(30),
      ),
      safeSupabaseRows<{ period_label: string; value: number }>(
        supabase
          .from("market_macro_series")
          .select("period_label, value")
          .eq("provider", "bok_ecos")
          .eq("series_code", "BOK_CORP_LOAN_NEW")
          .order("period_label", { ascending: false })
          .limit(6),
      ),
      fetchBokMonthlyLoanRates(6).catch(() => []),
    ]);

    const rawTxs = Array.isArray(txRes?.data) ? (txRes.data as DbTransactionRow[]) : [];
    const dbPageLimitReached = rawTxs.length >= 500;
    let txCompletenessStatus: "complete" | "partial" | "confirmed_zero" | "missing" =
      dbPageLimitReached ? "partial" : "complete";
    let txTotalCount = rawTxs.length;
    let txPageLimitReached = dbPageLimitReached;

    let matchedTxs = rawTxs.filter((r) => {
      const hay = `${r.district ?? ""} ${r.dong ?? ""} ${r.address ?? ""}`;
      return keywords.some((kw) => hay.includes(kw)) || sigunguCodes.includes(String(r.district ?? ""));
    });

    const hasRpcLiveTx =
      Array.isArray(rpcMonthlyRows) &&
      rpcMonthlyRows.length > 0 &&
      rpcMonthlyRows.some((r) => Number(r.tx_count ?? 0) > 0);

    // DB 적재가 아직 부족한 권역이면 국토부 실거래가 API 직접 조회로 보충 (통건물 필터링 · 연면적/대지면적 분리 유지)
    if (!hasRpcLiveTx && matchedTxs.length < 2) {
      let liveApiError = false;
      const liveMolit = await fetchMonthlyWholeBuildingTransactions(sigunguCodes, 6).catch(() => {
        liveApiError = true;
        return [];
      });
      const meta = (liveMolit as unknown as { __fetchMeta?: WholeBuildingMonthlyTxFetchMeta })
        .__fetchMeta;
      if (meta) {
        txTotalCount = meta.totalCount;
        txPageLimitReached = meta.pageLimitReached;
        txCompletenessStatus = meta.completenessStatus;
      } else if (liveApiError) {
        txCompletenessStatus = "missing";
      } else if (liveMolit.length === 0 && matchedTxs.length === 0) {
        txCompletenessStatus = "confirmed_zero";
      }
      if (liveMolit.length > 0) {
        matchedTxs = liveMolit.map((m) => ({
          transaction_date: `${m.ym}-01`,
          transaction_price: m.dealAmountKrw,
          building_area: m.buildingAreaM2 > 0 ? m.buildingAreaM2 : null,
          land_area: m.landAreaM2 > 0 ? m.landAreaM2 : null,
          district: m.sigunguCode,
          dong: m.dong,
          address: m.dong,
          building_type: m.buildingType,
        }));
      }
    } else if (!hasRpcLiveTx && matchedTxs.length === 0 && !dbPageLimitReached) {
      txCompletenessStatus = "confirmed_zero";
    }

    const rentalRows = Array.isArray(rentalRes?.data)
      ? (rentalRes.data as DbRentalTrendRow[])
      : [];

    const rawComm = Array.isArray(commRes?.data)
      ? (commRes.data as DbCommercialDistrictRow[])
      : [];
    const matchedComm = rawComm.filter((r) =>
      keywords.some((kw) => String(r.district_name ?? "").includes(kw)),
    );

    const dbBokRates = Array.isArray(macroRes?.data)
      ? macroRes.data
          .filter((r) => /^\d{4}-\d{2}$/.test(String(r.period_label ?? "")) && Number.isFinite(Number(r.value)))
          .map((r) => {
            const ymStr = String(r.period_label);
            return {
              ym: ymStr,
              periodLabel: `${ymStr.slice(2, 4)}.${ymStr.slice(5, 7)}`,
              corporateLoanRatePct: Number(r.value),
            };
          })
          .reverse()
      : [];
    const bokLoanRates = dbBokRates.length > 0 ? dbBokRates : Array.isArray(bokRes) ? bokRes : [];

    const charts = hasRpcLiveTx
      ? hydrateMonthlyChartsFromRpcRows({
          regionKey,
          yearMonth,
          pair,
          rpcRows: rpcMonthlyRows!,
          transactions: matchedTxs,
          rentalRows,
          commercialRows: matchedComm,
          bokLoanRates,
          txCompletenessStatus,
        })
      : hydrateMonthlyChartsFromDbRows({
          regionKey,
          yearMonth,
          pair,
          transactions: matchedTxs,
          rentalRows,
          commercialRows: matchedComm,
          bokLoanRates,
          txCompletenessStatus,
        });

    const liveDbAvailable = charts.some((c) => c.sourceMode === "public_db");

    return NextResponse.json({
      ok: true,
      regionKey,
      pairId,
      liveDbAvailable,
      txCompletenessStatus,
      txTotalCount,
      txPageLimitReached,
      charts,
    });
  } catch {
    return NextResponse.json({
      ok: true,
      regionKey,
      pairId,
      liveDbAvailable: false,
      charts: buildDefaultMonthlyGraphicPair(regionKey, pair),
    });
  }
}
