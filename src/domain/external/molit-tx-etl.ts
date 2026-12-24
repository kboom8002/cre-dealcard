/**
 * @file src/domain/external/molit-tx-etl.ts
 * @description 국토교통부 상업·업무용 부동산 매매 실거래가 통합 ETL (`RTMSDataSvcNrgTrade`).
 *
 * 기존 3중 파손 결함 해소:
 *  1. gov-premium-apis.ts의 단독·다가구 주택 API(`RTMSDataSvcSh`) 오호출 제거
 *  2. price-prediction.ts의 폐기 구 엔드포인트(`RTMSOBJSvc`) 제거
 *  3. real-transaction-api.ts의 인메모리 6h 캐시 전용 구조 → Supabase `external_transactions` 영속 적재
 *  4. 실측 검증된 `shareDealingType === '지분'`(지분 거래) + `buildingType === '집합'`(구분호실) + `cdealType === 'O'`(계약해제) 엄격 배제
 *  5. 30일 신고시차 대응: `t-0, t-1, t-2` 최근 3개월 롤링 동기화 + `is_provisional` 잠정 태깅
 */

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchWithRetry } from "@/lib/external/fetch-with-retry";
import { SQM_RATIO } from "@/lib/utils/area-conversion";
import { todayKst } from "@/lib/magazine/kst";
import { createModuleLogger } from "@/lib/logger";
import {
  SEOUL_METRO_SIGUNGU_MAP,
  SIGUNGU_TO_DISTRICT,
  SIGUNGU_TO_REGION_KEY,
  type StandardCollectorRegionKey,
} from "./collector-regions";

const log = createModuleLogger("molit-tx-etl");

export const MOLIT_NRG_TRADE_URL =
  "https://apis.data.go.kr/1613000/RTMSDataSvcNrgTrade/getRTMSDataSvcNrgTrade";

const VALID_RESULT_CODES = new Set(["00", "000", "0000"]);
const PROVISIONAL_LAG_DAYS = 35;

export interface ParsedWholeBuildingTx {
  sigunguCode: string;
  district: string;
  regionKey: StandardCollectorRegionKey;
  dong: string;
  jibun: string;
  address: string;
  transactionDate: string; // YYYY-MM-DD
  transactionPrice: number; // KRW
  buildingArea: number; // sqm
  landArea: number; // sqm
  floors: number | null;
  builtYear: number | null;
  usageType: string;
  zoning: string | null;
  buildingType: string;
  cdealType: string;
  shareDealingType: string;
  isProvisional: boolean;
  txFingerprint: string;
  rawItem: Record<string, unknown>;
}

export interface MolitSyncOptions {
  /** 조회할 시군구 코드 배열 (기본값: 서울 25구 + 분당구 26개 전체) */
  sigunguCodes?: readonly string[];
  /** 최근 N개월 롤링 조회 (기본 3개월: 신고시차 보정; 초기 백필 시 12) */
  months?: number;
  /** 특정 년월(YYYYMM) 배열 직접 지정 시 months 대신 사용 */
  yearMonths?: readonly string[];
  /** 요청 간 대기(ms) */
  delayMs?: number;
  /** 시군구×월별 최대 페이지 수 (기본 5페이지 = 최대 5,000건) */
  maxPages?: number;
  /** 최소 거래금액(KRW, 기본 5억 원) */
  minPriceKrw?: number;
  /** 최대 거래금액(KRW, 기본 3,000억 원 — 프라임 오피스 포함) */
  maxPriceKrw?: number;
  /** 페이지당 건수 (기본 500) */
  numOfRows?: number;
  /** 커스텀 fetch (테스트 주입용) */
  fetchImpl?: typeof fetch;
}

export interface MolitSyncResult {
  fetchedRaw: number;
  filteredWholeBuilding: number;
  excludedCancelled: number;
  excludedStrata: number;
  excludedShareDealing: number;
  upserted: number;
  skippedExisting: number;
  errors: string[];
  monthsQueried: string[];
  sigunguCount: number;
}

function parsePositiveFinite(raw: unknown): number {
  const n = parseFloat(String(raw ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function extractXmlTag(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}>(?:\\s*<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>\\s*)?<\\/${tag}>`, "i"));
  return m ? m[1].trim() : "";
}

export function parseMolitPagePayload(rawText: string): {
  items: Record<string, unknown>[];
  totalCount: number;
} | null {
  const trimmed = rawText.trim();
  if (!trimmed) return { items: [], totalCount: 0 };

  if (trimmed.startsWith("<")) {
    const code = extractXmlTag(trimmed, "resultCode") || extractXmlTag(trimmed, "returnReasonCode");
    if (code && !VALID_RESULT_CODES.has(code)) return null;
    if (/<cmmMsgHeader>/i.test(trimmed) && /<errMsg>/i.test(trimmed) && !code) return null;

    const totalCount = parseInt(extractXmlTag(trimmed, "totalCount") || "0", 10) || 0;
    const items: Record<string, unknown>[] = [];
    const itemRe = /<item>([\s\S]*?)<\/item>/gi;
    let match: RegExpExecArray | null;
    while ((match = itemRe.exec(trimmed)) !== null) {
      const obj: Record<string, unknown> = {};
      const tagRe = /<([A-Za-z0-9_]+)>([\s\S]*?)<\/\1>/g;
      let tagMatch: RegExpExecArray | null;
      while ((tagMatch = tagRe.exec(match[1])) !== null) {
        obj[tagMatch[1]] = tagMatch[2].trim();
      }
      items.push(obj);
    }
    return { items, totalCount: Math.max(totalCount, items.length) };
  }

  try {
    const data = JSON.parse(trimmed) as Record<string, any>;
    const headerCode = String(
      data?.response?.header?.resultCode ??
        data?.OpenAPI_ServiceResponse?.cmmMsgHeader?.returnReasonCode ??
        "",
    ).trim();
    if (headerCode && !VALID_RESULT_CODES.has(headerCode)) return null;

    const body = data?.response?.body ?? {};
    const totalCount = Number(body.totalCount) || 0;
    const rawItem = body?.items?.item;
    let items: Record<string, unknown>[] = [];
    if (Array.isArray(rawItem)) {
      items = rawItem.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"));
    } else if (rawItem && typeof rawItem === "object") {
      items = [rawItem as Record<string, unknown>];
    }
    return { items, totalCount: Math.max(totalCount, items.length) };
  } catch {
    return null;
  }
}

export function buildTxFingerprint(params: {
  sigunguCode: string;
  dong: string;
  jibun: string;
  transactionDate: string;
  transactionPrice: number;
  buildingArea: number;
  landArea: number;
  builtYear: number | null;
}): string {
  const key = [
    params.sigunguCode,
    params.dong.trim(),
    params.jibun.trim(),
    params.transactionDate,
    String(params.transactionPrice),
    params.buildingArea.toFixed(2),
    params.landArea.toFixed(2),
    String(params.builtYear ?? ""),
  ].join("|");
  return createHash("sha256").update(key).digest("hex").slice(0, 32);
}

/**
 * 국토부 RTMSDataSvcNrgTrade 원시 항목 1건을 검증·정규화한다.
 * - 계약해제(cdealType === 'O'), 구분소유 집합건물(buildingType === '집합'), 지분거래(shareDealingType === '지분') 배제
 */
export function normalizeMolitWholeBuildingItem(
  raw: Record<string, unknown>,
  sigunguCode: string,
  fallbackYm: string,
  opts: { minPriceKrw?: number; maxPriceKrw?: number; todayIso?: string } = {},
): { tx: ParsedWholeBuildingTx | null; rejectReason?: "cancelled" | "strata" | "share" | "invalid" } {
  const cdealType = String(raw.cdealType ?? "").trim();
  if (cdealType === "O") return { tx: null, rejectReason: "cancelled" };

  const buildingType = String(raw.buildingType ?? "").trim() || "일반";
  if (buildingType === "집합") return { tx: null, rejectReason: "strata" };

  const shareDealingType = String(raw.shareDealingType ?? "").trim();
  if (shareDealingType === "지분" || /지분/.test(shareDealingType)) {
    return { tx: null, rejectReason: "share" };
  }

  const dealAmtManwon = parseInt(String(raw.dealAmount ?? "0").replace(/,/g, "").trim(), 10) || 0;
  const transactionPrice = dealAmtManwon * 10_000;
  const minPrice = opts.minPriceKrw ?? 500_000_000;
  const maxPrice = opts.maxPriceKrw ?? 3_000_000_000_000;
  if (!Number.isFinite(transactionPrice) || transactionPrice < minPrice || transactionPrice > maxPrice) {
    return { tx: null, rejectReason: "invalid" };
  }

  const landArea = parsePositiveFinite(raw.plottageAr);
  const buildingArea = parsePositiveFinite(raw.buildingAr ?? raw.bldgArea ?? raw.totArea ?? raw.area);
  // 대지면적 없고 연면적 66㎡ 미만이면 구분호실 가능성 높으므로 배제
  if (landArea <= 0 && buildingArea < 66) return { tx: null, rejectReason: "strata" };
  if (buildingArea <= 0 && landArea <= 0) return { tx: null, rejectReason: "invalid" };

  // 평당 단가 이상치 방어 (연면적 또는 대지면적 기준)
  const refArea = buildingArea > 0 ? buildingArea : landArea;
  const pricePerPyeong = (transactionPrice / refArea) * SQM_RATIO;
  if (!Number.isFinite(pricePerPyeong) || pricePerPyeong < 500_000 || pricePerPyeong > 500_000_000) {
    return { tx: null, rejectReason: "invalid" };
  }

  const dealYear = parseInt(String(raw.dealYear ?? fallbackYm.slice(0, 4)), 10);
  const dealMonth = parseInt(String(raw.dealMonth ?? fallbackYm.slice(4, 6)), 10);
  const dealDay = Math.max(1, Math.min(31, parseInt(String(raw.dealDay ?? "1"), 10) || 1));
  if (!Number.isFinite(dealYear) || !Number.isFinite(dealMonth) || dealMonth < 1 || dealMonth > 12) {
    return { tx: null, rejectReason: "invalid" };
  }

  const transactionDate = `${dealYear}-${String(dealMonth).padStart(2, "0")}-${String(dealDay).padStart(2, "0")}`;
  const todayIso = opts.todayIso ?? todayKst();
  const txMs = Date.parse(`${transactionDate}T00:00:00Z`);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const isProvisional =
    Number.isFinite(txMs) && Number.isFinite(todayMs)
      ? todayMs - txMs <= PROVISIONAL_LAG_DAYS * 86_400_000
      : false;

  const district =
    String(raw.sggNm ?? "").trim() || SIGUNGU_TO_DISTRICT.get(sigunguCode) || sigunguCode;
  const dong = String(raw.umdNm ?? raw.dong ?? "").trim();
  const jibun = String(raw.jibun ?? "").trim();
  const address = [district, dong, jibun].filter(Boolean).join(" ") || `${district} 상업용 건물`;

  const builtYearNum = parseInt(String(raw.buildYear ?? "").trim(), 10);
  const builtYear =
    Number.isFinite(builtYearNum) && builtYearNum >= 1950 && builtYearNum <= 2035
      ? builtYearNum
      : null;

  const floorsNum = parseInt(String(raw.floor ?? raw.flr ?? "").trim(), 10);
  const floors = Number.isFinite(floorsNum) && floorsNum > 0 ? floorsNum : null;

  const usageType = String(raw.buildingUse ?? "상업·업무용").trim() || "상업·업무용";
  const zoning = String(raw.landUse ?? "").trim() || null;
  const regionKey = SIGUNGU_TO_REGION_KEY.get(sigunguCode) ?? "seoul_other";

  const txFingerprint = buildTxFingerprint({
    sigunguCode,
    dong,
    jibun,
    transactionDate,
    transactionPrice,
    buildingArea,
    landArea,
    builtYear,
  });

  return {
    tx: {
      sigunguCode,
      district,
      regionKey,
      dong,
      jibun,
      address,
      transactionDate,
      transactionPrice,
      buildingArea,
      landArea,
      floors,
      builtYear,
      usageType,
      zoning,
      buildingType,
      cdealType,
      shareDealingType,
      isProvisional,
      txFingerprint,
      rawItem: raw,
    },
  };
}

export function getRollingYearMonths(months: number, anchorIsoDate = todayKst()): string[] {
  const safeMonths = Math.max(1, Math.min(24, Math.floor(months)));
  const [yStr, mStr] = anchorIsoDate.split("-");
  const baseYear = parseInt(yStr, 10) || new Date().getUTCFullYear();
  const baseMonth = (parseInt(mStr, 10) || new Date().getUTCMonth() + 1) - 1;
  const result: string[] = [];
  for (let i = 0; i < safeMonths; i++) {
    const d = new Date(Date.UTC(baseYear, baseMonth - i, 1));
    result.push(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return result;
}

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42703" ||
    err.code === "PGRST204" ||
    err.code === "42P10" ||
    /column .* does not exist|schema cache|no unique or exclusion constraint/i.test(
      String(err.message ?? ""),
    )
  );
}

/**
 * Supabase `external_transactions`에 멱등 적재한다.
 * - 마이그레이션(20261213000001) 적용 후에는 `tx_fingerprint` UNIQUE upsert 사용
 * - 마이그레이션 적용 전에도 `raw_data.txFingerprint` 앱-레벨 중복 체크 후 base 컬럼으로 안전 insert (무중단 호환!)
 */
async function persistWholeBuildingTransactions(
  supabase: SupabaseClient,
  txs: ParsedWholeBuildingTx[],
): Promise<{ inserted: number; skipped: number; error?: string }> {
  if (txs.length === 0) return { inserted: 0, skipped: 0 };

  const deduped = new Map<string, ParsedWholeBuildingTx>();
  for (const tx of txs) {
    deduped.set(tx.txFingerprint, tx);
  }
  const uniqueTxs = Array.from(deduped.values());

  const makeRawData = (tx: ParsedWholeBuildingTx) => ({
    sigunguCode: tx.sigunguCode,
    regionKey: tx.regionKey,
    buildingType: tx.buildingType,
    cdeal_type: tx.cdealType,
    shareDealingType: tx.shareDealingType,
    isProvisional: tx.isProvisional,
    txFingerprint: tx.txFingerprint,
    dealingGbn: String(tx.rawItem.dealingGbn ?? "").trim() || undefined,
    buyerGbn: String(tx.rawItem.buyerGbn ?? "").trim() || undefined,
    slerGbn: String(tx.rawItem.slerGbn ?? "").trim() || undefined,
  });

  // 1) 신규 스키마(tx_fingerprint UNIQUE) 우선 시도
  const fullRows = uniqueTxs.map((tx) => ({
    source: "molit",
    address: tx.address,
    district: tx.district,
    dong: tx.dong,
    transaction_price: tx.transactionPrice,
    land_area: tx.landArea > 0 ? tx.landArea : null,
    building_area: tx.buildingArea > 0 ? tx.buildingArea : null,
    floors: tx.floors,
    built_year: tx.builtYear,
    usage_type: tx.usageType,
    zoning: tx.zoning,
    transaction_date: tx.transactionDate,
    sigungu_code: tx.sigunguCode,
    building_type: tx.buildingType,
    cdeal_type: tx.cdealType || null,
    share_dealing_type: tx.shareDealingType || null,
    is_provisional: tx.isProvisional,
    tx_fingerprint: tx.txFingerprint,
    raw_data: makeRawData(tx),
  }));

  const fullRes = await supabase
    .from("external_transactions")
    .upsert(fullRows, { onConflict: "tx_fingerprint" })
    .select("id");

  if (!fullRes.error) {
    return { inserted: fullRes.data?.length ?? fullRows.length, skipped: 0 };
  }

  if (!isMissingColumnError(fullRes.error)) {
    return { inserted: 0, skipped: 0, error: fullRes.error.message };
  }

  // 2) 마이그레이션 적용 전 베이스 스키마(00009_prediction_graph.sql) 무중단 폴백:
  //    같은 기간·구 데이터 중 raw_data->>'txFingerprint' 또는 (address, transaction_date, transaction_price) 기존 행을 조회해 중복 제외 후 insert
  const dates = uniqueTxs.map((t) => t.transactionDate).sort();
  const minDate = dates[0];
  const maxDate = dates[dates.length - 1];
  const districts = Array.from(new Set(uniqueTxs.map((t) => t.district)));

  const existingKeys = new Set<string>();
  const { data: existingRows } = await supabase
    .from("external_transactions")
    .select("address, transaction_date, transaction_price, raw_data")
    .in("district", districts)
    .gte("transaction_date", minDate)
    .lte("transaction_date", maxDate)
    .limit(5000);

  for (const r of (existingRows ?? []) as Array<Record<string, any>>) {
    const fp = r?.raw_data?.txFingerprint;
    if (typeof fp === "string" && fp) existingKeys.add(`fp:${fp}`);
    existingKeys.add(`k:${r.address}|${r.transaction_date}|${r.transaction_price}`);
  }

  const makeBaseRow = (tx: ParsedWholeBuildingTx, includeExtendedCols: boolean) => ({
    source: "molit",
    address: tx.address,
    district: tx.district,
    dong: tx.dong,
    transaction_price: tx.transactionPrice,
    land_area: tx.landArea > 0 ? tx.landArea : null,
    building_area: tx.buildingArea > 0 ? tx.buildingArea : null,
    floors: tx.floors,
    built_year: tx.builtYear,
    usage_type: tx.usageType,
    zoning: tx.zoning,
    transaction_date: tx.transactionDate,
    ...(includeExtendedCols
      ? {
          sigungu_code: tx.sigunguCode,
          building_type: tx.buildingType,
          cdeal_type: tx.cdealType || null,
          share_dealing_type: tx.shareDealingType || null,
          is_provisional: tx.isProvisional,
        }
      : {}),
    raw_data: makeRawData(tx),
  });

  const missingOnlyFingerprintConstraint =
    /no unique or exclusion constraint|tx_fingerprint/i.test(String(fullRes.error.message ?? "")) ||
    fullRes.error.code === "42P10";

  const candidateTxs = uniqueTxs.filter(
    (tx) =>
      !existingKeys.has(`fp:${tx.txFingerprint}`) &&
      !existingKeys.has(`k:${tx.address}|${tx.transactionDate}|${tx.transactionPrice}`),
  );

  const baseRows = candidateTxs.map((tx) => makeBaseRow(tx, missingOnlyFingerprintConstraint));

  const skipped = uniqueTxs.length - baseRows.length;
  if (baseRows.length === 0) return { inserted: 0, skipped };

  let insRes = await supabase.from("external_transactions").insert(baseRows).select("id");
  if (insRes.error && missingOnlyFingerprintConstraint && isMissingColumnError(insRes.error)) {
    // 확장 컬럼이 실제로 없는 구버전 스키마일 때만 최소 컬럼으로 재시도
    const minimalRows = candidateTxs.map((tx) => makeBaseRow(tx, false));
    insRes = await supabase.from("external_transactions").insert(minimalRows).select("id");
  }
  if (insRes.error) {
    return { inserted: 0, skipped, error: insRes.error.message };
  }
  return { inserted: insRes.data?.length ?? baseRows.length, skipped };
}

/**
 * 국토부 상업·업무용 통건물 실거래 롤링 동기화 및 백필 실행기.
 */
export async function syncMolitTransactionsRolling(
  supabase: SupabaseClient,
  opts: MolitSyncOptions = {},
): Promise<MolitSyncResult> {
  const apiKey = (process.env.DATA_GO_KR_API_KEY || process.env.MOLIT_API_KEY || "").trim();
  const sigunguCodes =
    opts.sigunguCodes && opts.sigunguCodes.length > 0
      ? Array.from(new Set(opts.sigunguCodes))
      : SEOUL_METRO_SIGUNGU_MAP.map((s) => s.code);
  const monthsQueried =
    opts.yearMonths && opts.yearMonths.length > 0
      ? Array.from(new Set(opts.yearMonths.filter((ym) => /^\d{6}$/.test(ym))))
      : getRollingYearMonths(opts.months ?? 3);

  const summary: MolitSyncResult = {
    fetchedRaw: 0,
    filteredWholeBuilding: 0,
    excludedCancelled: 0,
    excludedStrata: 0,
    excludedShareDealing: 0,
    upserted: 0,
    skippedExisting: 0,
    errors: [],
    monthsQueried,
    sigunguCount: sigunguCodes.length,
  };

  if (!apiKey) {
    summary.errors.push("DATA_GO_KR_API_KEY / MOLIT_API_KEY missing");
    return summary;
  }

  const maxPages = Math.max(1, Math.min(10, opts.maxPages ?? 5));
  const numOfRows = Math.max(50, Math.min(1000, opts.numOfRows ?? 500));
  const delayMs = opts.delayMs ?? 60;
  const todayIso = todayKst();

  for (const sigunguCode of sigunguCodes) {
    const batchTxs: ParsedWholeBuildingTx[] = [];

    for (const ym of monthsQueried) {
      let pageNo = 1;
      while (pageNo <= maxPages) {
        try {
          const url = `${MOLIT_NRG_TRADE_URL}?ServiceKey=${encodeURIComponent(apiKey)}&LAWD_CD=${encodeURIComponent(sigunguCode)}&DEAL_YMD=${ym}&numOfRows=${numOfRows}&pageNo=${pageNo}&_type=json`;
          const res = opts.fetchImpl
            ? await opts.fetchImpl(url)
            : await fetchWithRetry(url, { timeoutMs: 10_000, maxRetries: 1 });
          if (!res.ok) {
            summary.errors.push(`${sigunguCode}/${ym} p${pageNo}: HTTP ${res.status}`);
            break;
          }
          const rawText = await res.text();
          const parsed = parseMolitPagePayload(rawText);
          if (!parsed) {
            summary.errors.push(`${sigunguCode}/${ym} p${pageNo}: malformed payload`);
            break;
          }

          summary.fetchedRaw += parsed.items.length;

          for (const rawItem of parsed.items) {
            const norm = normalizeMolitWholeBuildingItem(rawItem, sigunguCode, ym, {
              minPriceKrw: opts.minPriceKrw,
              maxPriceKrw: opts.maxPriceKrw,
              todayIso,
            });
            if (norm.tx) {
              batchTxs.push(norm.tx);
              summary.filteredWholeBuilding += 1;
            } else if (norm.rejectReason === "cancelled") {
              summary.excludedCancelled += 1;
            } else if (norm.rejectReason === "strata") {
              summary.excludedStrata += 1;
            } else if (norm.rejectReason === "share") {
              summary.excludedShareDealing += 1;
            }
          }

          if (parsed.items.length < numOfRows || pageNo * numOfRows >= parsed.totalCount) {
            break;
          }
          pageNo += 1;
          if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          summary.errors.push(`${sigunguCode}/${ym} p${pageNo}: ${msg}`);
          break;
        }
      }
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    }

    if (batchTxs.length > 0) {
      const persisted = await persistWholeBuildingTransactions(supabase, batchTxs);
      summary.upserted += persisted.inserted;
      summary.skippedExisting += persisted.skipped;
      if (persisted.error) {
        summary.errors.push(`persist ${sigunguCode}: ${persisted.error}`);
      }
    }
  }

  log.info("[molit-tx-etl] Completed", {
    sigunguCount: summary.sigunguCount,
    months: summary.monthsQueried.length,
    fetchedRaw: summary.fetchedRaw,
    wholeBuilding: summary.filteredWholeBuilding,
    upserted: summary.upserted,
    skipped: summary.skippedExisting,
    errors: summary.errors.length,
  });

  return summary;
}
