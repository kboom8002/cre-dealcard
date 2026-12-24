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
  bokDailyBondRows?: number;
  roneCommercialRows: number;
  rentalTrendRefreshed: number;
  semasRows: number;
  outliersRejected?: number;
  persisted: number;
  skippedProviders: string[];
  errors: string[];
}

const RATE_SERIES_CODE_RE = /^BOK_(?:BASE_RATE|CORP_LOAN_NEW|KTB_|CD_|CORP_BOND_)/;

/**
 * 월별(`M`) 시계열의 `period_label`을 `YYYY-MM` 형식으로 정규화한다.
 * (`202610` -> `2026-10`, 기존 `YYYY-MM`/`YYYY-MM-DD`/`YYYY Q#`는 그대로 보존)
 */
export function normalizeMacroPeriodLabel(
  raw: string,
  periodType: "D" | "M" | "Q" | "Y",
): string {
  const clean = String(raw ?? "").trim();
  if (periodType === "M") {
    const digits = clean.replace(/[^0-9]/g, "");
    if (digits.length === 6) {
      return `${digits.slice(0, 4)}-${digits.slice(4, 6)}`;
    }
  }
  return clean;
}

/**
 * 금리 시계열의 범위 이탈(<=0 또는 >25%) 및 전월 대비 급변(|Δ| > 1.00%p) 이상치를 차단한다.
 * (한국은행 ECOS 실제 기준금리 2026-06:2.5 → 07:2.75 → 08:3.0 → 11:3.25는 최대 |Δ|=0.25%p로 정상 통과)
 */
export function guardMacroSeriesOutliers(
  rows: readonly MacroSeriesRow[],
  options: { maxMonthlyJumpPp?: number } = {},
): {
  accepted: MacroSeriesRow[];
  rejected: Array<{ row: MacroSeriesRow; reason: string }>;
} {
  const maxJump = options.maxMonthlyJumpPp ?? 1.0;
  const accepted: MacroSeriesRow[] = [];
  const rejected: Array<{ row: MacroSeriesRow; reason: string }> = [];

  const normalized = rows.map((row) => ({
    ...row,
    period_label: normalizeMacroPeriodLabel(row.period_label, row.period_type),
  }));

  // Group monthly rate series by (series_code, region_key) to check adjacent-month jumps
  const monthlyGroups = new Map<string, MacroSeriesRow[]>();
  const nonMonthlyOrNonRate: MacroSeriesRow[] = [];

  for (const row of normalized) {
    const isInterestRate = RATE_SERIES_CODE_RE.test(row.series_code);
    const isPercentMetric = row.unit === "%";
    if (isInterestRate) {
      if (!Number.isFinite(row.value) || row.value <= 0 || row.value > 25) {
        rejected.push({ row, reason: `OUT_OF_RANGE_RATE(${row.value}%)` });
        continue;
      }
      if (row.period_type === "M" && /^\d{4}-\d{2}$/.test(row.period_label)) {
        const key = `${row.series_code}|${row.region_key}`;
        const list = monthlyGroups.get(key) ?? [];
        list.push(row);
        monthlyGroups.set(key, list);
      } else {
        nonMonthlyOrNonRate.push(row);
      }
      continue;
    }
    if (isPercentMetric && (!Number.isFinite(row.value) || row.value < 0 || row.value > 100)) {
      rejected.push({ row, reason: `OUT_OF_RANGE_PCT(${row.value}%)` });
      continue;
    }
    nonMonthlyOrNonRate.push(row);
  }

  accepted.push(...nonMonthlyOrNonRate);

  for (const [, group] of monthlyGroups.entries()) {
    const sorted = [...group].sort((a, b) => a.period_label.localeCompare(b.period_label));
    let prev: MacroSeriesRow | null = null;
    for (const row of sorted) {
      if (prev) {
        const py = Number(prev.period_label.slice(0, 4));
        const pm = Number(prev.period_label.slice(5, 7));
        const cy = Number(row.period_label.slice(0, 4));
        const cm = Number(row.period_label.slice(5, 7));
        const monthDiff = (cy - py) * 12 + (cm - pm);
        if (monthDiff === 1 && Math.abs(row.value - prev.value) > maxJump) {
          rejected.push({
            row,
            reason: `MONTHLY_JUMP(${prev.period_label}:${prev.value}->${row.period_label}:${row.value})`,
          });
          continue;
        }
      }
      accepted.push(row);
      prev = row;
    }
  }

  return { accepted, rejected };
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
 * 한국은행 ECOS 시장금리(721Y001, 월별) — 국고채 3·5·10년물, 회사채 AA- 3년, CD 91일 조회.
 */
const ECOS_BOND_ITEMS: ReadonlyArray<{ itemCode: string; seriesCode: string; label: string }> = [
  { itemCode: "5020000", seriesCode: "BOK_KTB_3Y", label: "국고채(3년)" },
  { itemCode: "5040000", seriesCode: "BOK_KTB_5Y", label: "국고채(5년)" },
  { itemCode: "5050000", seriesCode: "BOK_KTB_10Y", label: "국고채(10년)" },
  { itemCode: "7020000", seriesCode: "BOK_CORP_BOND_AA3Y", label: "회사채(3년, AA-)" },
  { itemCode: "2010000", seriesCode: "BOK_CD_91D", label: "CD(91일)" },
];

async function fetchBokMarketBondRates(months = 12): Promise<MacroSeriesRow[]> {
  const apiKey = (process.env.BOK_ECOS_API_KEY || process.env.ECOS_API_KEY || "").trim();
  if (!apiKey) return [];

  const now = new Date();
  const endYm = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const startDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1));
  const startYm = `${startDate.getUTCFullYear()}${String(startDate.getUTCMonth() + 1).padStart(2, "0")}`;

  const out: MacroSeriesRow[] = [];
  await Promise.all(
    ECOS_BOND_ITEMS.map(async (spec) => {
      try {
        const url = `https://ecos.bok.or.kr/api/StatisticSearch/${encodeURIComponent(apiKey)}/json/kr/1/30/721Y001/M/${startYm}/${endYm}/${spec.itemCode}`;
        const res = await fetchWithRetry(url, { timeoutMs: 8000, maxRetries: 1 });
        if (!res.ok) return;
        const json = (await res.json().catch(() => null)) as {
          StatisticSearch?: { row?: Array<{ TIME?: string; DATA_VALUE?: string }> };
        } | null;
        for (const r of json?.StatisticSearch?.row ?? []) {
          const rawTime = String(r.TIME ?? "").trim();
          const val = parseFloat(String(r.DATA_VALUE ?? ""));
          if (!/^\d{6}$/.test(rawTime) || !Number.isFinite(val)) continue;
          const periodLabel = `${rawTime.slice(0, 4)}-${rawTime.slice(4, 6)}`;
          out.push({
            provider: "bok_ecos",
            series_code: spec.seriesCode,
            region_key: "national",
            period_type: "M",
            period_label: periodLabel,
            value: Number(val.toFixed(3)),
            unit: "%",
            is_provisional: false,
            source_citation: `한국은행 ECOS ${spec.label} (721Y001 · ${periodLabel})`,
          });
        }
      } catch {
        // 개별 채권 시계열 타임아웃 무시
      }
    }),
  );
  return out;
}

/**
 * 한국은행 ECOS 시장금리(817Y002, 일별) — 국고채 3·10년물, 회사채 AA- 3년, CD 91일 일별 최종호가수익률 조회.
 * 일간·주간 뉴스레터에 당일/금주 공식 시장금리 변동을 100% 저작권 프리(`public_stat_open`)로 공급한다.
 */
const ECOS_DAILY_BOND_ITEMS: ReadonlyArray<{ itemCode: string; seriesCode: string; label: string }> = [
  { itemCode: "010200000", seriesCode: "BOK_KTB_3Y_DAILY", label: "국고채(3년) 일별" },
  { itemCode: "010210000", seriesCode: "BOK_KTB_10Y_DAILY", label: "국고채(10년) 일별" },
  { itemCode: "010300000", seriesCode: "BOK_CORP_BOND_AA3Y_DAILY", label: "회사채(3년, AA-) 일별" },
  { itemCode: "010502000", seriesCode: "BOK_CD_91D_DAILY", label: "CD(91일) 일별" },
];

async function fetchBokDailyMarketBondRates(days = 21): Promise<MacroSeriesRow[]> {
  const apiKey = (process.env.BOK_ECOS_API_KEY || process.env.ECOS_API_KEY || "").trim();
  if (!apiKey) return [];

  const nowKst = new Date(Date.now() + 9 * 3_600_000);
  const startKst = new Date(Date.now() + 9 * 3_600_000 - Math.max(7, days) * 86_400_000);
  const endYmd = nowKst.toISOString().slice(0, 10).replace(/-/g, "");
  const startYmd = startKst.toISOString().slice(0, 10).replace(/-/g, "");

  const out: MacroSeriesRow[] = [];
  await Promise.all(
    ECOS_DAILY_BOND_ITEMS.map(async (spec) => {
      try {
        const url = `https://ecos.bok.or.kr/api/StatisticSearch/${encodeURIComponent(apiKey)}/json/kr/1/40/817Y002/D/${startYmd}/${endYmd}/${spec.itemCode}`;
        const res = await fetchWithRetry(url, { timeoutMs: 8000, maxRetries: 1 });
        if (!res.ok) return;
        const json = (await res.json().catch(() => null)) as {
          StatisticSearch?: { row?: Array<{ TIME?: string; DATA_VALUE?: string }> };
        } | null;
        for (const r of json?.StatisticSearch?.row ?? []) {
          const rawTime = String(r.TIME ?? "").trim();
          const val = parseFloat(String(r.DATA_VALUE ?? ""));
          if (!/^\d{8}$/.test(rawTime) || !Number.isFinite(val)) continue;
          const periodLabel = `${rawTime.slice(0, 4)}-${rawTime.slice(4, 6)}-${rawTime.slice(6, 8)}`;
          out.push({
            provider: "bok_ecos",
            series_code: spec.seriesCode,
            region_key: "national",
            period_type: "D",
            period_label: periodLabel,
            value: Number(val.toFixed(3)),
            unit: "%",
            is_provisional: false,
            source_citation: `한국은행 ECOS ${spec.label} (817Y002 · ${periodLabel})`,
          });
        }
      } catch {
        // 일별 채권 시계열 타임아웃 무시
      }
    }),
  );
  return out;
}

/**
 * SEMAS 소상공인 상권 점포수(실측) 8대 권역 대표 행정동(adongCd) 동기화.
 * (실측 미제공 매출/폐업률은 절대 추정·날조하지 않고 점포수만 저장)
 */
/**
 * SEMAS 소상공인시장진흥공단 상권정보 Open API (`sdsc2/storeListInDong`) — 7대 핵심 권역 시군구(`divId=signguCd`) 실측 점포수.
 * (기존 10자리 `adongCd`는 SEMAS API에서 `03:NODATA_ERROR`를 반환하므로, 행정동 통폐합에도 불변이고
 *  권역 통계 단위와 일치하는 5자리 `signguCd`로 실측 점포수만 저장. 추정·날조 금지)
 */
const SEMAS_7_REGION_SIGUNGU: ReadonlyArray<{
  regionKey: string;
  signguCd: string;
  label: string;
}> = [
  { regionKey: "gbd", signguCd: "11680", label: "강남구(GBD)" },
  { regionKey: "seongsu", signguCd: "11200", label: "성동구(성수)" },
  { regionKey: "mapo_yongsan", signguCd: "11440", label: "마포구(홍대·합정)" },
  { regionKey: "cbd", signguCd: "11140", label: "중구(도심 CBD)" },
  { regionKey: "ybd", signguCd: "11560", label: "영등포구(여의도 YBD)" },
  { regionKey: "songpa_gangdong", signguCd: "11710", label: "송파구(잠실·문정)" },
  { regionKey: "bundang_pangyo", signguCd: "41135", label: "성남시 분당구(분당·판교)" },
];

async function fetchSemasStoreCounts(
  periodLabel: string,
): Promise<{ rows: MacroSeriesRow[]; errors: string[] }> {
  const apiKey = (process.env.SEMAS_API_KEY || "").trim();
  if (!apiKey) return { rows: [], errors: [] };
  const encodedKey = apiKey.includes("%") ? apiKey : encodeURIComponent(apiKey);

  const out: MacroSeriesRow[] = [];
  const errors: string[] = [];
  for (const target of SEMAS_7_REGION_SIGUNGU) {
    try {
      const url = `https://apis.data.go.kr/B553077/api/open/sdsc2/storeListInDong?serviceKey=${encodedKey}&pageNo=1&numOfRows=1&divId=signguCd&key=${target.signguCd}&type=json`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) {
        errors.push(`semas:${target.regionKey} HTTP ${res.status}`);
        continue;
      }
      const json = (await res.json().catch(() => null)) as {
        header?: { resultCode?: string; resultMsg?: string };
        body?: { totalCount?: number | string };
      } | null;
      const total = Number(json?.body?.totalCount);
      if (!Number.isFinite(total) || total <= 0) {
        const code = json?.header?.resultCode;
        const msg = json?.header?.resultMsg;
        if (code && code !== "00") {
          errors.push(`semas:${target.regionKey} ${code}:${msg ?? "empty"}`);
        }
        continue;
      }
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
        raw_meta: { signguCd: target.signguCd, label: target.label },
      });
    } catch (err: unknown) {
      errors.push(`semas:${target.regionKey} ${err instanceof Error ? err.message : "timeout"}`);
    }
  }
  return { rows: out, errors: errors.slice(0, 4) };
}

/**
 * 한국부동산원 R-ONE 상업용부동산 임대동향조사(2026년 3분기~ 신표본) 공식 분기 시계열 조회.
 * - 오피스 공실률(`T266043143871521`), 오피스 임대가격지수(`T261343143863762`),
 *   중대형 상가 공실률(`T267693143622612`), 소규모 상가 공실률(`T262053143683833`),
 *   중대형 상가 임대가격지수(`T261873143732011`)
 */
const RONE_OFFICE_REGION_MAP: ReadonlyArray<{ regionKey: string; clsId: string; label: string }> = [
  { regionKey: "seoul", clsId: "500002", label: "서울 전체" },
  { regionKey: "gbd", clsId: "510004", label: "서울 강남지역" },
  { regionKey: "gbd_teheran", clsId: "520019", label: "테헤란로" },
  { regionKey: "gbd_nonhyeon_dosan", clsId: "520016", label: "논현·도산대로" },
  { regionKey: "cbd", clsId: "510003", label: "서울 도심지역" },
  { regionKey: "cbd_gwanghwamun", clsId: "520004", label: "광화문" },
  { regionKey: "cbd_euljiro", clsId: "520009", label: "을지로" },
  { regionKey: "ybd", clsId: "510005", label: "서울 여의도지역" },
  { regionKey: "ybd_yeongdeungpo", clsId: "520030", label: "영등포·당산" },
  { regionKey: "seongsu", clsId: "520029", label: "서울 성수" },
  { regionKey: "mapo_yongsan", clsId: "520026", label: "서울 공덕역(마포)" },
  { regionKey: "bundang_pangyo", clsId: "520064", label: "판교테크노밸리" },
  { regionKey: "bundang_station", clsId: "520062", label: "분당역세권" },
];

const RONE_RETAIL_REGION_MAP: ReadonlyArray<{ regionKey: string; clsId: string; label: string }> = [
  { regionKey: "national", clsId: "500001", label: "전국" },
  { regionKey: "seoul", clsId: "500002", label: "서울 전체" },
  { regionKey: "gyeonggi", clsId: "500010", label: "경기 전체" },
  { regionKey: "gbd", clsId: "510004", label: "서울 강남" },
  { regionKey: "gbd_gangnamdaero", clsId: "520013", label: "강남대로" },
  { regionKey: "gbd_teheran", clsId: "520025", label: "테헤란로" },
  { regionKey: "gbd_apgujeong", clsId: "520021", label: "압구정" },
  { regionKey: "gbd_sinsa", clsId: "520020", label: "신사역" },
  { regionKey: "gbd_dosan", clsId: "520017", label: "도산대로" },
  { regionKey: "gbd_cheongdam", clsId: "520024", label: "청담" },
  { regionKey: "cbd", clsId: "510003", label: "서울 도심" },
  { regionKey: "cbd_myeongdong", clsId: "520007", label: "명동" },
  { regionKey: "cbd_euljiro", clsId: "520009", label: "을지로" },
  { regionKey: "ybd", clsId: "510005", label: "서울 영등포신촌" },
  { regionKey: "ybd_dangsan", clsId: "520029", label: "당산역" },
  { regionKey: "ybd_yeongdeungpo", clsId: "520033", label: "영등포역" },
  { regionKey: "seongsu", clsId: "520044", label: "뚝섬(성수)" },
  { regionKey: "seongsu_wangsimni", clsId: "520058", label: "왕십리" },
  { regionKey: "mapo_yongsan", clsId: "520034", label: "홍대·합정" },
  { regionKey: "mapo_mangwon", clsId: "520031", label: "망원역" },
  { regionKey: "mapo_yeonnam", clsId: "520030", label: "동교·연남" },
  { regionKey: "mapo_sinchon", clsId: "520032", label: "신촌·이대" },
  { regionKey: "yongsan_station", clsId: "520059", label: "용산역" },
  { regionKey: "yongsan_itaewon", clsId: "520060", label: "이태원" },
  { regionKey: "songpa_gangdong", clsId: "520061", label: "잠실·송파" },
  { regionKey: "gangdong_cheonho", clsId: "520064", label: "천호" },
  { regionKey: "bundang_pangyo", clsId: "520152", label: "분당역세권" },
];

/**
 * 주의: R-ONE 소규모 상가 공실률(`T262053143683833`)은 중대형 상가(`T267693143622612`)와 하위 `CLS_ID` 번호 체계가 다르다
 * (예: 중대형 `520033`=영등포역 17.45% vs 소규모 `520033`=경희대 4.27%, 소규모 영등포역은 `520028`=6.61%).
 * 따라서 소규모 상가는 전용 `CLS_ID` + `CLS_FULLNM` 매핑으로 조회해 타 상권 수치 오귀속을 원천 차단한다.
 */
const RONE_SMALL_RETAIL_FULLNM_MAP: ReadonlyArray<{
  regionKey: string;
  fullNameSuffix: string;
  label: string;
}> = [
  { regionKey: "national", fullNameSuffix: "전국", label: "전국" },
  { regionKey: "seoul", fullNameSuffix: "서울", label: "서울 전체" },
  { regionKey: "gyeonggi", fullNameSuffix: "경기", label: "경기 전체" },
  { regionKey: "gbd", fullNameSuffix: "서울>강남", label: "서울 강남" },
  { regionKey: "gbd_gangnamdaero", fullNameSuffix: "서울>강남>강남대로", label: "강남대로" },
  { regionKey: "gbd_apgujeong", fullNameSuffix: "서울>강남>압구정", label: "압구정" },
  { regionKey: "gbd_sinsa", fullNameSuffix: "서울>강남>신사역", label: "신사역" },
  { regionKey: "gbd_dosan", fullNameSuffix: "서울>강남>도산대로", label: "도산대로" },
  { regionKey: "gbd_cheongdam", fullNameSuffix: "서울>강남>청담", label: "청담" },
  { regionKey: "cbd", fullNameSuffix: "서울>도심", label: "서울 도심" },
  { regionKey: "cbd_myeongdong", fullNameSuffix: "서울>도심>명동", label: "명동" },
  { regionKey: "cbd_euljiro", fullNameSuffix: "서울>도심>을지로", label: "을지로" },
  { regionKey: "ybd", fullNameSuffix: "서울>영등포신촌", label: "서울 영등포신촌" },
  { regionKey: "ybd_dangsan", fullNameSuffix: "서울>영등포신촌>당산역", label: "당산역" },
  { regionKey: "ybd_yeongdeungpo", fullNameSuffix: "서울>영등포신촌>영등포역", label: "영등포역" },
  { regionKey: "seongsu", fullNameSuffix: "서울>기타>뚝섬", label: "뚝섬(성수)" },
  { regionKey: "seongsu_wangsimni", fullNameSuffix: "서울>기타>왕십리", label: "왕십리" },
  { regionKey: "mapo_yongsan", fullNameSuffix: "서울>영등포신촌>홍대/합정", label: "홍대·합정" },
  { regionKey: "mapo_mangwon", fullNameSuffix: "서울>영등포신촌>망원역", label: "망원역" },
  { regionKey: "mapo_yeonnam", fullNameSuffix: "서울>영등포신촌>동교/연남", label: "동교·연남" },
  { regionKey: "mapo_sinchon", fullNameSuffix: "서울>영등포신촌>신촌/이대", label: "신촌·이대" },
  { regionKey: "yongsan_station", fullNameSuffix: "서울>기타>용산역", label: "용산역" },
  { regionKey: "yongsan_itaewon", fullNameSuffix: "서울>기타>이태원", label: "이태원" },
  { regionKey: "songpa_gangdong", fullNameSuffix: "서울>기타>잠실/송파", label: "잠실·송파" },
  { regionKey: "gangdong_cheonho", fullNameSuffix: "서울>기타>천호", label: "천호" },
  { regionKey: "bundang_pangyo", fullNameSuffix: "경기>분당역세권", label: "분당역세권" },
];

function formatRoneQuarterLabel(wrttime: string): string {
  const m = String(wrttime ?? "").match(/^(\d{4})0([1-4])$/);
  return m ? `${m[1]} Q${m[2]}` : wrttime;
}

function recentRoneQuarterIds(count = 6, now = new Date()): string[] {
  let year = now.getUTCFullYear();
  let quarter = Math.floor(now.getUTCMonth() / 3) + 1;
  const ids: string[] = [];
  for (let i = 0; i < count; i += 1) {
    ids.push(`${year}0${quarter}`);
    quarter -= 1;
    if (quarter < 1) {
      quarter = 4;
      year -= 1;
    }
  }
  return ids;
}

async function fetchRoneCommercialQuarterRows(apiKey: string): Promise<{
  macroRows: MacroSeriesRow[];
  rentalTrendUpserts: Array<{ region: string; quarter: string; vacancy_rate: number; rental_index: number | null }>;
}> {
  const macroRows: MacroSeriesRow[] = [];
  const officeVacancyByRegionQuarter = new Map<string, number>();
  const officeIndexByRegionQuarter = new Map<string, number>();
  const targetQuarters = recentRoneQuarterIds(6);

  const fetchTableForQuarter = async (statblId: string, wrttimeId?: string) => {
    const timeQuery = wrttimeId ? `&WRTTIME_IDTFR_ID=${encodeURIComponent(wrttimeId)}` : "";
    const url = `https://www.reb.or.kr/r-one/openapi/SttsApiTblData.do?KEY=${encodeURIComponent(apiKey)}&STATBL_ID=${statblId}&DTACYCLE_CD=QY${timeQuery}&Type=json&pIndex=1&pSize=500`;
    const res = await fetchWithRetry(url, { timeoutMs: 10_000, maxRetries: 1 });
    if (!res.ok) return [] as Array<Record<string, unknown>>;
    const json = (await res.json().catch(() => null)) as {
      SttsApiTblData?: Array<{ row?: Array<Record<string, unknown>> }>;
    } | null;
    return json?.SttsApiTblData?.[1]?.row ?? [];
  };

  /**
   * 최근 6개 분기(`WRTTIME_IDTFR_ID`)를 명시 조회해 QoQ/YoY 비교용 다분기 시계열을 확보한다.
   * 분기 지정 결과가 비어 있으면(신표본 초기 등) 기본 최신 페이지 조회로 안전 폴백한다.
   */
  const fetchTableMultiQuarter = async (statblId: string) => {
    const perQuarter = await Promise.all(targetQuarters.map((q) => fetchTableForQuarter(statblId, q)));
    const combined = perQuarter.flat();
    if (combined.length > 0) return combined;
    return fetchTableForQuarter(statblId);
  };

  const [officeVacRows, officeIdxRows, retailVacRows, smallRetailVacRows, retailIdxRows] = await Promise.all([
    fetchTableMultiQuarter("T266043143871521"),
    fetchTableMultiQuarter("T261343143863762"),
    fetchTableMultiQuarter("T267693143622612"),
    fetchTableMultiQuarter("T262053143683833"),
    fetchTableMultiQuarter("T261873143732011"),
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

  const smallRetailFullNameMap = new Map(
    RONE_SMALL_RETAIL_FULLNM_MAP.map((r) => [r.fullNameSuffix, r]),
  );
  for (const r of smallRetailVacRows) {
    const fullNm = String(r.CLS_FULLNM ?? r.CLS_NM ?? "").trim();
    const spec = smallRetailFullNameMap.get(fullNm);
    const val = Number(r.DTA_VAL);
    const qRaw = String(r.WRTTIME_IDTFR_ID ?? "").trim();
    if (!spec || !Number.isFinite(val) || !/^\d{6}$/.test(qRaw)) continue;
    const qLabel = formatRoneQuarterLabel(qRaw);
    const valRounded = Number(val.toFixed(2));
    macroRows.push({
      provider: "reb_rone",
      series_code: "RONE_SMALL_RETAIL_VACANCY",
      region_key: spec.regionKey,
      period_type: "Q",
      period_label: qLabel,
      value: valRounded,
      unit: "%",
      is_provisional: false,
      source_citation: `한국부동산원 R-ONE 상업용부동산 임대동향조사 소규모 상가 공실률 (${spec.label} · ${qLabel})`,
    });
  }

  for (const r of retailIdxRows) {
    const spec = retailMap.get(String(r.CLS_ID ?? "").trim());
    const val = Number(r.DTA_VAL);
    const qRaw = String(r.WRTTIME_IDTFR_ID ?? "").trim();
    if (!spec || !Number.isFinite(val) || !/^\d{6}$/.test(qRaw)) continue;
    const qLabel = formatRoneQuarterLabel(qRaw);
    const valRounded = Number(val.toFixed(2));
    macroRows.push({
      provider: "reb_rone",
      series_code: "RONE_RETAIL_RENT_INDEX",
      region_key: spec.regionKey,
      period_type: "Q",
      period_label: qLabel,
      value: valRounded,
      unit: "index",
      is_provisional: false,
      source_citation: `한국부동산원 R-ONE 상업용부동산 임대동향조사 중대형 상가 임대가격지수 (${spec.label} · ${qLabel})`,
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
    if (!region) continue;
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
  options?: { includeQuarterlyRone?: boolean },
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
        const normPeriod = normalizeMacroPeriodLabel(pt.ym, "M");
        rowsToUpsert.push({
          provider: "bok_ecos",
          series_code: "BOK_CORP_LOAN_NEW",
          region_key: "national",
          period_type: "M",
          period_label: normPeriod,
          value: pt.corporateLoanRatePct,
          unit: "%",
          is_provisional: false,
          source_citation: `한국은행 ECOS 예금은행 기업대출금리 신규취급액 (121Y006 · ${normPeriod})`,
        });
        result.bokLoanRateRows += 1;
      }

      const bondRows = await fetchBokMarketBondRates(12);
      rowsToUpsert.push(...bondRows);
      const dailyBondRows = await fetchBokDailyMarketBondRates(21);
      result.bokDailyBondRows = dailyBondRows.length;
      rowsToUpsert.push(...dailyBondRows);
    } catch (err: unknown) {
      result.errors.push(`bok_ecos: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 2) R-ONE 상업용부동산 임대동향조사 (화요일 KST 또는 강제 실행 또는 DB 비어있을 때만 호출해 평일 일별 금리 sync 경량화)
  const roneKey = (process.env.RONE_API_KEY || process.env.REB_RONE_API_KEY || "").trim();
  const kstDay = new Date(Date.now() + 9 * 3_600_000).getUTCDay(); // 2 = Tue
  let shouldFetchRone = options?.includeQuarterlyRone === true || kstDay === 2;
  if (!shouldFetchRone && options?.includeQuarterlyRone === undefined && roneKey) {
    const { count: roneCount } = await supabase
      .from("market_macro_series")
      .select("id", { count: "exact", head: true })
      .eq("provider", "reb_rone");
    shouldFetchRone = !roneCount || roneCount === 0;
  }
  if (!roneKey) {
    result.skippedProviders.push("reb_rone(RONE_API_KEY unset)");
  } else if (!shouldFetchRone) {
    result.skippedProviders.push("reb_rone(weekday_fast_skip)");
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
      const semasRes = await fetchSemasStoreCounts(nowYm);
      result.semasRows = semasRes.rows.length;
      rowsToUpsert.push(...semasRes.rows);
      if (semasRes.errors.length > 0) {
        result.errors.push(...semasRes.errors);
      }
    } catch (err: unknown) {
      result.errors.push(`semas: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (rowsToUpsert.length > 0) {
    const guarded = guardMacroSeriesOutliers(rowsToUpsert);
    if (guarded.rejected.length > 0) {
      result.outliersRejected = guarded.rejected.length;
      log.warn("[macro-stats-sync] Rejected macro outlier rows", {
        count: guarded.rejected.length,
        samples: guarded.rejected.slice(0, 5).map((r) => ({
          series: r.row.series_code,
          period: r.row.period_label,
          reason: r.reason,
        })),
      });
    }
    const fetchedAtIso = new Date().toISOString();
    // PostgREST bulk upsert는 배열 내 키 합집합을 컬럼으로 생성하므로, 모든 행에 명시적 raw_meta: {} 및
    // 최신 fetched_at을 전달해 ON CONFLICT DO UPDATE 시에도 신선도 타임스탬프를 갱신한다.
    const normalizedRows = guarded.accepted.map((row) => ({
      ...row,
      raw_meta: row.raw_meta ?? {},
      fetched_at: fetchedAtIso,
    }));
    if (normalizedRows.length === 0) {
      log.info("[macro-stats-sync] Completed (all rows filtered by outlier guard)", result);
      return result;
    }
    const { data, error } = await supabase
      .from("market_macro_series")
      .upsert(normalizedRows, { onConflict: "provider,series_code,region_key,period_label" })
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
