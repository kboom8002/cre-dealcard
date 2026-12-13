/**
 * @file src/domain/external/macro-stats-sync.ts
 * @description 한국은행 ECOS · 한국부동산원 R-ONE · SEMAS 공공 거시/임대/상권 영속 시계열 동기화기.
 *
 * 기존 인메모리 6h 캐시 / Q1 고착 결함을 해소하고 `market_macro_series` (+ `rental_trend_data`)에
 * 공식 시계열을 영속 적재한다. API 키 미설정 소스는 오류 없이 skip 처리해 부분 가동(Phase 1→2 점진 확장)을 지원한다.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchWithRetry } from "@/lib/external/fetch-with-retry";
import { fetchBokMonthlyLoanRates } from "@/lib/external/bok-ecos-api";
import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("macro-stats-sync");

export interface MacroSeriesRow {
  provider: "bok_ecos" | "reb_rone" | "semas" | "seoul_open";
  series_code: string;
  region_key: string;
  period_type: "D" | "M" | "Q" | "Y";
  period_label: string;
  value: number;
  unit: string;
  is_provisional: boolean;
  source_citation: string;
  raw_meta?: Record<string, unknown>;
}

export interface MacroSyncResult {
  bokBaseRateRows: number;
  bokLoanRateRows: number;
  roneCommercialRows: number;
  rentalTrendRefreshed: number;
  semasRows: number;
  persisted: number;
  skippedProviders: string[];
  errors: string[];
}

function isMissingTableOrColumn(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    err.code === "42703" ||
    /does not exist|schema cache/i.test(String(err.message ?? ""))
  );
}

/**
 * 한국은행 ECOS 기준금리(722Y001) 월별 시계열 조회.
 */
async function fetchBokMonthlyBaseRates(months = 24): Promise<MacroSeriesRow[]> {
  const apiKey = (process.env.BOK_ECOS_API_KEY || process.env.ECOS_API_KEY || "").trim();
  if (!apiKey) return [];

  const now = new Date();
  const endYm = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const startDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1));
  const startYm = `${startDate.getUTCFullYear()}${String(startDate.getUTCMonth() + 1).padStart(2, "0")}`;

  const url = `https://ecos.bok.or.kr/api/StatisticSearch/${encodeURIComponent(apiKey)}/json/kr/1/60/722Y001/M/${startYm}/${endYm}/0101000`;
  const res = await fetchWithRetry(url, { timeoutMs: 8000, maxRetries: 1 });
  if (!res.ok) return [];
  const json = (await res.json().catch(() => null)) as {
    StatisticSearch?: { row?: Array<{ TIME?: string; DATA_VALUE?: string }> };
  } | null;
  const rows = json?.StatisticSearch?.row ?? [];
  const out: MacroSeriesRow[] = [];

  for (const r of rows) {
    const rawTime = String(r.TIME ?? "").trim();
    const val = parseFloat(String(r.DATA_VALUE ?? ""));
    if (!/^\d{6}$/.test(rawTime) || !Number.isFinite(val)) continue;
    const periodLabel = `${rawTime.slice(0, 4)}-${rawTime.slice(4, 6)}`;
    out.push({
      provider: "bok_ecos",
      series_code: "BOK_BASE_RATE",
      region_key: "national",
      period_type: "M",
      period_label: periodLabel,
      value: val,
      unit: "%",
      is_provisional: false,
      source_citation: `한국은행 ECOS 기준금리 (722Y001 · ${periodLabel})`,
    });
  }
  return out;
}

/**
 * SEMAS 소상공인 상권 점포수(실측) 8대 권역 대표 행정동 동기화.
 * (실측 미제공 매출/폐업률은 절대 추정·날조하지 않고 점포수만 저장)
 */
const SEMAS_8_REGION_DONGS: ReadonlyArray<{
  regionKey: string;
  ldongCd: string;
  label: string;
}> = [
  { regionKey: "gbd", ldongCd: "1168010100", label: "역삼동(강남)" },
  { regionKey: "seongsu", ldongCd: "1120011400", label: "성수동1가(성동)" },
  { regionKey: "mapo_yongsan", ldongCd: "1144012000", label: "서교동(마포)" },
  { regionKey: "cbd", ldongCd: "1114012400", label: "명동/을지로(중구)" },
  { regionKey: "ybd", ldongCd: "1156011000", label: "여의도동(영등포)" },
  { regionKey: "songpa_gangdong", ldongCd: "1171010800", label: "문정동(송파)" },
  { regionKey: "bundang_pangyo", ldongCd: "4113510300", label: "정자동(분당)" },
];

async function fetchSemasStoreCounts(periodLabel: string): Promise<MacroSeriesRow[]> {
  const apiKey = (process.env.SEMAS_API_KEY || "").trim();
  if (!apiKey) return [];

  const out: MacroSeriesRow[] = [];
  for (const target of SEMAS_8_REGION_DONGS) {
    try {
      const url = `https://apis.data.go.kr/B553077/api/open/sdsc2/storeListInDong?serviceKey=${encodeURIComponent(apiKey)}&divId=ldongCd&key=${target.ldongCd}&type=json&pageIndex=1&pageSize=1`;
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) continue;
      const json = (await res.json().catch(() => null)) as { body?: { totalCount?: number | string } } | null;
      const total = Number(json?.body?.totalCount);
      if (!Number.isFinite(total) || total <= 0) continue;
      out.push({
        provider: "semas",
        series_code: "SEMAS_STORE_COUNT",
        region_key: target.regionKey,
        period_type: "M",
        period_label: periodLabel,
        value: total,
        unit: "개",
        is_provisional: false,
        source_citation: `소상공인시장진흥공단 상권정보 (${target.label} · ${periodLabel})`,
        raw_meta: { ldongCd: target.ldongCd, label: target.label },
      });
    } catch {
      // 개별 권역 타임아웃 무시
    }
  }
  return out;
}

/**
 * 한국부동산원 R-ONE 상업용부동산 임대동향조사(2026년 3분기~ 신표본) 공식 분기 시계열 조회.
 * - 오피스 공실률(`T266043143871521`), 오피스 임대가격지수(`T261343143863762`), 중대형 상가 공실률(`T267693143622612`)
 */
const RONE_OFFICE_REGION_MAP: ReadonlyArray<{ regionKey: string; clsId: string; label: string }> = [
  { regionKey: "seoul", clsId: "500002", label: "서울" },
  { regionKey: "gbd", clsId: "510004", label: "서울 강남지역" },
  { regionKey: "cbd", clsId: "510003", label: "서울 도심지역" },
  { regionKey: "ybd", clsId: "510005", label: "서울 여의도지역" },
  { regionKey: "seongsu", clsId: "520029", label: "서울 성수" },
  { regionKey: "mapo_yongsan", clsId: "520026", label: "서울 공덕역(마포)" },
  { regionKey: "bundang_pangyo", clsId: "520064", label: "판교테크노밸리" },
];

const RONE_RETAIL_REGION_MAP: ReadonlyArray<{ regionKey: string; clsId: string; label: string }> = [
  { regionKey: "seoul", clsId: "500002", label: "서울" },
  { regionKey: "gbd", clsId: "510004", label: "서울 강남" },
  { regionKey: "cbd", clsId: "510003", label: "서울 도심" },
  { regionKey: "ybd", clsId: "510005", label: "서울 영등포신촌" },
  { regionKey: "seongsu", clsId: "520044", label: "서울 뚝섬(성수)" },
  { regionKey: "mapo_yongsan", clsId: "520034", label: "서울 홍대/합정" },
  { regionKey: "songpa_gangdong", clsId: "520061", label: "서울 잠실/송파" },
  { regionKey: "bundang_pangyo", clsId: "520152", label: "분당역세권" },
];

function formatRoneQuarterLabel(wrttime: string): string {
  const m = String(wrttime ?? "").match(/^(\d{4})0([1-4])$/);
  return m ? `${m[1]} Q${m[2]}` : wrttime;
}

async function fetchRoneCommercialQuarterRows(apiKey: string): Promise<{
  macroRows: MacroSeriesRow[];
  rentalTrendUpserts: Array<{ region: string; quarter: string; vacancy_rate: number; rental_index: number | null }>;
}> {
  const macroRows: MacroSeriesRow[] = [];
  const officeVacancyByRegionQuarter = new Map<string, number>();
  const officeIndexByRegionQuarter = new Map<string, number>();

  const fetchTable = async (statblId: string) => {
    const url = `https://www.reb.or.kr/r-one/openapi/SttsApiTblData.do?KEY=${encodeURIComponent(apiKey)}&STATBL_ID=${statblId}&DTACYCLE_CD=QY&Type=json&pIndex=1&pSize=500`;
    const res = await fetchWithRetry(url, { timeoutMs: 10_000, maxRetries: 1 });
    if (!res.ok) return [] as Array<Record<string, unknown>>;
    const json = (await res.json().catch(() => null)) as {
      SttsApiTblData?: Array<{ row?: Array<Record<string, unknown>> }>;
    } | null;
    return json?.SttsApiTblData?.[1]?.row ?? [];
  };

  const [officeVacRows, officeIdxRows, retailVacRows] = await Promise.all([
    fetchTable("T266043143871521"),
    fetchTable("T261343143863762"),
    fetchTable("T267693143622612"),
  ]);

  const officeMap = new Map(RONE_OFFICE_REGION_MAP.map((r) => [r.clsId, r]));
  const retailMap = new Map(RONE_RETAIL_REGION_MAP.map((r) => [r.clsId, r]));

  for (const r of officeVacRows) {
    const spec = officeMap.get(String(r.CLS_ID ?? "").trim());
    const val = Number(r.DTA_VAL);
    const qRaw = String(r.WRTTIME_IDTFR_ID ?? "").trim();
    if (!spec || !Number.isFinite(val) || !/^\d{6}$/.test(qRaw)) continue;
    const qLabel = formatRoneQuarterLabel(qRaw);
    const valRounded = Number(val.toFixed(2));
    officeVacancyByRegionQuarter.set(`${spec.regionKey}|${qLabel}`, valRounded);
    macroRows.push({
      provider: "reb_rone",
      series_code: "RONE_OFFICE_VACANCY",
      region_key: spec.regionKey,
      period_type: "Q",
      period_label: qLabel,
      value: valRounded,
      unit: "%",
      is_provisional: false,
      source_citation: `한국부동산원 R-ONE 상업용부동산 임대동향조사 오피스 공실률 (${spec.label} · ${qLabel})`,
    });
  }

  for (const r of officeIdxRows) {
    const spec = officeMap.get(String(r.CLS_ID ?? "").trim());
    const val = Number(r.DTA_VAL);
    const qRaw = String(r.WRTTIME_IDTFR_ID ?? "").trim();
    if (!spec || !Number.isFinite(val) || !/^\d{6}$/.test(qRaw)) continue;
    const qLabel = formatRoneQuarterLabel(qRaw);
    const valRounded = Number(val.toFixed(2));
    officeIndexByRegionQuarter.set(`${spec.regionKey}|${qLabel}`, valRounded);
    macroRows.push({
      provider: "reb_rone",
      series_code: "RONE_OFFICE_RENT_INDEX",
      region_key: spec.regionKey,
      period_type: "Q",
      period_label: qLabel,
      value: valRounded,
      unit: "index",
      is_provisional: false,
      source_citation: `한국부동산원 R-ONE 상업용부동산 임대동향조사 오피스 임대가격지수 (${spec.label} · ${qLabel})`,
    });
  }

  for (const r of retailVacRows) {
    const spec = retailMap.get(String(r.CLS_ID ?? "").trim());
    const val = Number(r.DTA_VAL);
    const qRaw = String(r.WRTTIME_IDTFR_ID ?? "").trim();
    if (!spec || !Number.isFinite(val) || !/^\d{6}$/.test(qRaw)) continue;
    const qLabel = formatRoneQuarterLabel(qRaw);
    const valRounded = Number(val.toFixed(2));
    macroRows.push({
      provider: "reb_rone",
      series_code: "RONE_RETAIL_VACANCY",
      region_key: spec.regionKey,
      period_type: "Q",
      period_label: qLabel,
      value: valRounded,
      unit: "%",
      is_provisional: false,
      source_citation: `한국부동산원 R-ONE 상업용부동산 임대동향조사 중대형 상가 공실률 (${spec.label} · ${qLabel})`,
    });
  }

  const rentalTrendUpserts: Array<{
    region: string;
    quarter: string;
    vacancy_rate: number;
    rental_index: number | null;
  }> = [];
  for (const [key, vac] of officeVacancyByRegionQuarter.entries()) {
    const [region, quarter] = key.split("|");
    if (!region || region === "seoul") continue;
    rentalTrendUpserts.push({
      region,
      quarter,
      vacancy_rate: vac,
      rental_index: officeIndexByRegionQuarter.get(key) ?? null,
    });
  }

  return { macroRows, rentalTrendUpserts };
}

export async function syncMacroMarketSeries(
  supabase: SupabaseClient,
): Promise<MacroSyncResult> {
  const result: MacroSyncResult = {
    bokBaseRateRows: 0,
    bokLoanRateRows: 0,
    roneCommercialRows: 0,
    rentalTrendRefreshed: 0,
    semasRows: 0,
    persisted: 0,
    skippedProviders: [],
    errors: [],
  };

  const rowsToUpsert: MacroSeriesRow[] = [];
  const nowYm = new Date().toISOString().slice(0, 7);

  // 1) BOK ECOS (기준금리 + 기업대출금리 신규취급액)
  const hasBokKey = Boolean((process.env.BOK_ECOS_API_KEY || process.env.ECOS_API_KEY || "").trim());
  if (!hasBokKey) {
    result.skippedProviders.push("bok_ecos(BOK_ECOS_API_KEY unset)");
  } else {
    try {
      const baseRows = await fetchBokMonthlyBaseRates(24);
      result.bokBaseRateRows = baseRows.length;
      rowsToUpsert.push(...baseRows);

      const loanPts = await fetchBokMonthlyLoanRates(18);
      for (const pt of loanPts) {
        rowsToUpsert.push({
          provider: "bok_ecos",
          series_code: "BOK_CORP_LOAN_NEW",
          region_key: "national",
          period_type: "M",
          period_label: pt.ym,
          value: pt.corporateLoanRatePct,
          unit: "%",
          is_provisional: false,
          source_citation: `한국은행 ECOS 예금은행 기업대출금리 신규취급액 (121Y006 · ${pt.ym})`,
        });
        result.bokLoanRateRows += 1;
      }
    } catch (err: unknown) {
      result.errors.push(`bok_ecos: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 2) R-ONE 상업용부동산 임대동향조사 (오피스 공실률·임대가격지수 + 중대형상가 공실률)
  const roneKey = (process.env.RONE_API_KEY || process.env.REB_RONE_API_KEY || "").trim();
  if (!roneKey) {
    result.skippedProviders.push("reb_rone(RONE_API_KEY unset)");
  } else {
    try {
      const roneRes = await fetchRoneCommercialQuarterRows(roneKey);
      result.roneCommercialRows = roneRes.macroRows.length;
      rowsToUpsert.push(...roneRes.macroRows);

      // 기존 rental_trend_data 테이블(2026 Q1 고착 해소)에도 공식 분기 수치를 즉시 반영한다
      for (const rt of roneRes.rentalTrendUpserts) {
        await supabase
          .from("rental_trend_data")
          .delete()
          .eq("region", rt.region)
          .eq("quarter", rt.quarter);
        const { error: insErr } = await supabase.from("rental_trend_data").insert(rt);
        if (!insErr) result.rentalTrendRefreshed += 1;
      }
    } catch (err: unknown) {
      result.errors.push(`reb_rone: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 3) SEMAS 8대 권역 실측 점포수
  const hasSemasKey = Boolean((process.env.SEMAS_API_KEY || "").trim());
  if (!hasSemasKey) {
    result.skippedProviders.push("semas(SEMAS_API_KEY unset)");
  } else {
    try {
      const semasRows = await fetchSemasStoreCounts(nowYm);
      result.semasRows = semasRows.length;
      rowsToUpsert.push(...semasRows);
    } catch (err: unknown) {
      result.errors.push(`semas: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (rowsToUpsert.length > 0) {
    const { data, error } = await supabase
      .from("market_macro_series")
      .upsert(rowsToUpsert, { onConflict: "provider,series_code,region_key,period_label" })
      .select("id");

    if (error) {
      if (isMissingTableOrColumn(error)) {
        result.skippedProviders.push("market_macro_series(migration pending)");
      } else {
        result.errors.push(`upsert market_macro_series: ${error.message}`);
      }
    } else {
      result.persisted = data?.length ?? rowsToUpsert.length;
    }
  }

  log.info("[macro-stats-sync] Completed", result);
  return result;
}
