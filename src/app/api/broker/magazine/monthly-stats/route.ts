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
  resolveMonthlyTxWindowEndDateExclusive,
  resolveMonthlyTxWindowStartDate,
  type BokBaseRateHistoryPoint,
  type DbCommercialDistrictRow,
  type DbRentalTrendRow,
  type DbTransactionRow,
  type RpcMonthlyTxStatRow,
} from "@/domain/magazine/monthly-stats-hydration";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function safeSupabaseRows<T>(
  query: PromiseLike<{ data: T[] | null; error?: unknown }>,
): Promise<{ data: T[] | null; failed: boolean }> {
  try {
    const res = await query;
    if (res && res.error) return { data: null, failed: true };
    return { data: res?.data ?? null, failed: res?.data === null };
  } catch {
    return { data: null, failed: true };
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

    const windowStartDate = resolveMonthlyTxWindowStartDate(yearMonth, 6);
    const windowEndDateExcl = yearMonth ? resolveMonthlyTxWindowEndDateExclusive(yearMonth) : undefined;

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
      .select("transaction_date, transaction_price, building_area, land_area, sigungu_code, district, dong, address, usage_type, building_type, cdeal_type, share_dealing_type, raw_data")
      .gte("transaction_date", windowStartDate)
      .order("transaction_date", { ascending: false })
      .limit(1500);
    if (windowEndDateExcl && typeof (txQuery as { lt?: (col: string, val: string) => unknown }).lt === "function") {
      txQuery = (txQuery as { lt: (col: string, val: string) => typeof txQuery }).lt("transaction_date", windowEndDateExcl);
    }
    if (districtOrExpr && typeof (txQuery as { or?: (expr: string) => unknown }).or === "function") {
      txQuery = (txQuery as { or: (expr: string) => typeof txQuery }).or(districtOrExpr);
    }

    const [txRes, rentalRes, commRes, macroRes, bokBaseRes, bokRes] = await Promise.all([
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
      safeSupabaseRows<{ period_label: string; value: number }>(
        supabase
          .from("market_macro_series")
          .select("period_label, value")
          .eq("series_code", "BOK_BASE_RATE")
          .order("period_label", { ascending: false })
          .limit(18),
      ),
      fetchBokMonthlyLoanRates(6).catch(() => []),
    ]);

    const rawTxs = Array.isArray(txRes?.data) ? (txRes.data as DbTransactionRow[]) : [];
    const txFailed = txRes.failed;
    const dbPageLimitReached = rawTxs.length >= 500;
    let txCompletenessStatus: "complete" | "partial" | "confirmed_zero" | "missing" =
      dbPageLimitReached ? "partial" : txFailed ? "missing" : "complete";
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
      } else if (liveApiError || txFailed) {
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
      txCompletenessStatus = txFailed ? "missing" : "confirmed_zero";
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
          .filter((r) => /^\d{4}-?\d{2}$/.test(String(r.period_label ?? "")) && Number.isFinite(Number(r.value)))
          .map((r) => {
            const digits = String(r.period_label).replace(/[^0-9]/g, "");
            return {
              ym: digits,
              periodLabel: `${digits.slice(2, 4)}.${digits.slice(4, 6)}`,
              corporateLoanRatePct: Number(r.value),
            };
          })
          .reverse()
      : [];
    const bokLoanRates = dbBokRates.length > 0 ? dbBokRates : Array.isArray(bokRes) ? bokRes : [];
    const bokBaseRates: BokBaseRateHistoryPoint[] = Array.isArray(bokBaseRes?.data)
      ? bokBaseRes.data
          .filter((r) => r.period_label && Number.isFinite(Number(r.value)))
          .map((r) => ({ ym: String(r.period_label), ratePct: Number(r.value) }))
      : [];

    const rawCharts = hasRpcLiveTx
      ? hydrateMonthlyChartsFromRpcRows({
          regionKey,
          yearMonth,
          pair,
          rpcRows: rpcMonthlyRows!,
          transactions: matchedTxs,
          rentalRows,
          commercialRows: matchedComm,
          bokLoanRates,
          bokBaseRates,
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
          bokBaseRates,
          txCompletenessStatus,
        });

    const todayKstDay = toKstDate(new Date()).slice(8, 10).replace(/^0/, "");
    const charts = rawCharts.map((c, idx) => {
      const requestedType = pair[idx];
      const isTxSlot =
        String(c.chartType).startsWith("molit_") ||
        requestedType === "molit_tx_price_trend" ||
        requestedType === "molit_price_band_mix";
      if (!isTxSlot) {
        if (c.sourceMode === "reference_benchmark" && !c.subtitle.includes("참고 지표")) {
          return {
            ...c,
            subtitle: `${c.subtitle} · 참고 지표`,
          };
        }
        return c;
      }
      if (txCompletenessStatus === "missing") {
        return {
          ...c,
          completenessStatus: "missing" as const,
          isPlaceholder: true,
          series: [],
          placeholderNotice:
            "자료를 불러오지 못했습니다. 0건으로 단정하지 않고 미집계 상태로 표시합니다.",
          highlightMetric: {
            label: `${yearMonth ?? "최근 6개월"} 실거래 집계`,
            value: "자료를 불러오지 못했습니다",
            deltaText: "조회 실패 · 미집계",
            tone: "caution" as const,
          },
        };
      }
      if (txCompletenessStatus === "confirmed_zero" && matchedTxs.length === 0) {
        const periodLabel = yearMonth ? `${yearMonth} 기준` : "최근 6개월 기준";
        return {
          ...c,
          completenessStatus: "confirmed_zero" as const,
          sourceMode: "public_db" as const,
          isPlaceholder: false,
          unit: "건",
          asOf: `${periodLabel} · 단위: 건`,
          subtitle: `${periodLabel} 상업용 통건물 실거래 0건 (단위: 건)`,
          highlightMetric: {
            label: `${periodLabel} 실거래 건수`,
            value: "0건 (실측 확인)",
            deltaText: `${periodLabel} · 단위: 건`,
            tone: "neutral" as const,
          },
        };
      }
      if (txCompletenessStatus === "partial") {
        return {
          ...c,
          completenessStatus: "partial" as const,
          isProvisional: true,
          asOf: `${todayKstDay}일 기준 잠정치`,
          highlightMetric: {
            ...c.highlightMetric,
            deltaText: c.highlightMetric?.deltaText?.includes("잠정치")
              ? c.highlightMetric.deltaText
              : `${todayKstDay}일 기준 잠정치 · 일부 구간 수집`,
          },
        };
      }
      return {
        ...c,
        completenessStatus: c.completenessStatus ?? txCompletenessStatus,
      };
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
    return NextResponse.json(
      {
        ok: false,
        regionKey,
        pairId,
        liveDbAvailable: false,
        txCompletenessStatus: "missing",
        fetchError: true,
        errorMessage: "자료를 불러오지 못했습니다",
        charts: [],
      },
      { status: 500 },
    );
  }
}
