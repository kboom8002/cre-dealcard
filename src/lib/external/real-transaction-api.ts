// src/lib/external/real-transaction-api.ts
// 국토교통부 상업업무용 부동산 매매 신고 조회 API — 주변 실거래 비교 사례
import { fetchWithRetry } from './fetch-with-retry';
import { SQM_RATIO } from '@/lib/utils/area-conversion';
import { createModuleLogger } from '@/lib/logger';

const logger = createModuleLogger('real-transaction-api');

export interface ComparableTransaction {
  address: string;               // 주소
  dealYear: number;
  dealMonth: number;
  dealDay: number;
  dealAmount: number;            // 거래금액 (KRW)
  area: number;                  // 연면적 (sqm)
  pricePerSqm: number;           // 평방미터당 가격 (KRW)
  pricePerPyeong: number;        // 평당 가격 (KRW)
  buildingUse: string;           // 용도
  floors: number;                // 층수
  buildingType?: string;         // 일반 / 집합
  landAreaSqm?: number;          // 대지면적 (plottageAr, sqm)
  landPricePerPyeongManwon?: number; // 토지평당가 (만원/평)
  transactionType?: string;      // 매매, 전세, 월세
  _isFallback?: boolean;
}

export interface FetchComparableTransactionsOptions {
  /** 집합건물(구분상가·오피스텔 호실 등) 제외 여부 (기본값 true) */
  excludeStrata?: boolean;
}

/**
 * 국토부 상업업무용 실거래 원시 항목이 일반(통건물) 거래인지 판별합니다.
 * - buildingType === '집합' 인 구분소유 호실 제외
 * - 대지면적(plottageAr)이 없고 건물면적(buildingAr)이 66㎡ 미만인 소형 구분호실 제외
 */
export function isWholeBuildingTransactionItem(t: Record<string, unknown>): boolean {
  const bldgType = String(t.buildingType ?? '').trim();
  if (bldgType === '집합') return false;
  const shareType = String(t.shareDealingType ?? '').trim();
  if (shareType === '지분' || /지분/.test(shareType)) return false;
  const plottage = parseFloat(String(t.plottageAr ?? '0')) || 0;
  const bldgAr = parseFloat(String(t.buildingAr ?? t.bldgArea ?? t.totArea ?? t.area ?? '0')) || 0;
  if (plottage <= 0 && bldgAr > 0 && bldgAr < 66) return false;
  return true;
}

export function filterWholeBuildingTransactions(items: readonly ComparableTransaction[]): ComparableTransaction[] {
  return items.filter((item) => {
    if (item.buildingType === '집합') return false;
    if ((item.landAreaSqm ?? 0) <= 0 && item.area > 0 && item.area < 66) return false;
    return true;
  });
}

const VALID_MOLIT_RESULT_CODES = new Set(['00', '000', '0000']);

function parsePositiveFinite(raw: unknown): number {
  const num = parseFloat(String(raw ?? '').replace(/,/g, '').trim());
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function extractXmlTag(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? m[1].trim() : '';
}

function parseXmlItems(xml: string): Record<string, unknown>[] | null {
  const resultCode = extractXmlTag(xml, 'resultCode') || extractXmlTag(xml, 'returnReasonCode');
  if (resultCode && !VALID_MOLIT_RESULT_CODES.has(resultCode)) {
    return null;
  }
  if (/<cmmMsgHeader>/i.test(xml) && /<errMsg>/i.test(xml) && !resultCode) {
    return null;
  }
  const items: Record<string, unknown>[] = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRe.exec(xml)) !== null) {
    const block = match[1];
    const obj: Record<string, unknown> = {};
    const tagRe = /<([A-Za-z0-9_]+)>([\s\S]*?)<\/\1>/g;
    let tagMatch: RegExpExecArray | null;
    while ((tagMatch = tagRe.exec(block)) !== null) {
      obj[tagMatch[1]] = tagMatch[2].trim();
    }
    items.push(obj);
  }
  return items;
}

async function parseMolitItemsWithMetaFromResponse(
  res: Response,
): Promise<{ items: Record<string, unknown>[]; totalCount: number | null } | null> {
  if (!res || !res.ok || (typeof res.status === 'number' && (res.status < 200 || res.status >= 300))) {
    return null;
  }

  let data: any = null;
  if (typeof res.text === 'function') {
    const rawText = (await res.text()).trim();
    if (!rawText) return { items: [], totalCount: 0 };
    if (rawText.startsWith('<')) {
      const items = parseXmlItems(rawText);
      if (!items) return null;
      const totalRaw = extractXmlTag(rawText, 'totalCount');
      const totalNum = totalRaw ? parseInt(totalRaw, 10) : NaN;
      return {
        items,
        totalCount: Number.isFinite(totalNum) && totalNum >= 0 ? totalNum : null,
      };
    }
    try {
      data = JSON.parse(rawText);
    } catch {
      return null;
    }
  } else if (typeof res.json === 'function') {
    data = await res.json().catch(() => null);
  }

  if (!data || typeof data !== 'object') return null;

  const headerCode = String(
    data?.response?.header?.resultCode ??
      data?.OpenAPI_ServiceResponse?.cmmMsgHeader?.returnReasonCode ??
      '',
  ).trim();
  if (headerCode && !VALID_MOLIT_RESULT_CODES.has(headerCode)) {
    return null;
  }

  const rawTotal = data?.response?.body?.totalCount;
  const parsedTotal = typeof rawTotal === 'number' ? rawTotal : parseInt(String(rawTotal ?? ''), 10);
  const totalCount = Number.isFinite(parsedTotal) && parsedTotal >= 0 ? parsedTotal : null;

  const rawItem = data?.response?.body?.items?.item;
  if (Array.isArray(rawItem)) {
    return {
      items: rawItem.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object')),
      totalCount,
    };
  }
  if (rawItem && typeof rawItem === 'object') {
    return { items: [rawItem as Record<string, unknown>], totalCount };
  }
  return { items: [], totalCount };
}

async function parseMolitItemsFromResponse(res: Response): Promise<Record<string, unknown>[] | null> {
  const parsed = await parseMolitItemsWithMetaFromResponse(res);
  return parsed ? parsed.items : null;
}

/**
 * 현재 월 기준 직전 3개월 실거래 데이터를 조회합니다.
 * 국토부 API는 특정 월만 조회 가능하므로, 최근 3개월을 병렬 조회 후 병합합니다.
 */
export async function fetchComparableTransactions(
  sigunguCd: string,
  yearMonth?: string,
  opts?: FetchComparableTransactionsOptions,
): Promise<ComparableTransaction[]> {
  const apiKey = process.env.DATA_GO_KR_API_KEY;
  const excludeStrata = opts?.excludeStrata !== false;

  if (apiKey && apiKey !== "") {
    const months = yearMonth ? [yearMonth] : getRecentMonths(3);
    const allResults: ComparableTransaction[] = [];

    await Promise.all(months.map(async (ym) => {
      try {
        const url = `https://apis.data.go.kr/1613000/RTMSDataSvcNrgTrade/getRTMSDataSvcNrgTrade?ServiceKey=${encodeURIComponent(apiKey)}&LAWD_CD=${sigunguCd}&DEAL_YMD=${ym}&numOfRows=10&pageNo=1&_type=json`;
        const res = await fetchWithRetry(url, { timeoutMs: 10_000, maxRetries: 1 });
        if (!res.ok) throw new Error(`API error ${res.status}: ${res.statusText}`);

        const itemsArray = await parseMolitItemsFromResponse(res);
        if (!itemsArray) {
          logger.warn(`MOLIT response rejected (invalid resultCode or malformed body) for ${ym}`);
          return;
        }

        if (itemsArray.length > 0) {
          const parsed: ComparableTransaction[] = itemsArray
            .map((t: any): ComparableTransaction | null => {
              // 해제된 거래 제외 (cdealType === 'O')
              if (String(t.cdealType || "").trim() === "O") return null;
              if (excludeStrata && !isWholeBuildingTransactionItem(t)) return null;

              const dealAmtTenThousand = parseInt(String(t.dealAmount || "0").replace(/,/g, "").trim(), 10) || 0;
              const dealAmount = dealAmtTenThousand * 10000;
              if (!Number.isFinite(dealAmount) || dealAmount <= 0) return null;

              const plottageSqm = parsePositiveFinite(t.plottageAr);
              const hasPlottage = plottageSqm > 0;

              // 연면적(buildingAr)과 대지면적(plottageAr) 엄격 분리: 연면적 단가는 buildingArea로만 산출
              const buildingAreaSqm = parsePositiveFinite(
                t.buildingAr ?? t.bldgArea ?? t.totArea ?? t.area,
              );
              if (buildingAreaSqm <= 0) return null;

              const area = buildingAreaSqm;
              const pricePerSqm = dealAmount / area;
              const pricePerPyeong = Math.round(pricePerSqm * SQM_RATIO);
              if (!Number.isFinite(pricePerSqm) || !Number.isFinite(pricePerPyeong)) return null;

              // 비정상 이상치(평당 50만원 미만 또는 평당 5억원 초과) 필터링
              if (pricePerPyeong < 500_000 || pricePerPyeong > 500_000_000) return null;

              const rawLandPricePerPyeongManwon = hasPlottage
                ? Math.round(dealAmtTenThousand / (plottageSqm / SQM_RATIO))
                : undefined;
              const landPricePerPyeongManwon =
                rawLandPricePerPyeongManwon !== undefined && Number.isFinite(rawLandPricePerPyeongManwon)
                  ? rawLandPricePerPyeongManwon
                  : undefined;

              const sgg = String(t.sggNm || t.sigungu || "").trim();
              const umd = String(t.umdNm || t.dong || "").trim();
              const jibun = String(t.jibun || "").trim();
              const address = [sgg, umd, jibun].filter(Boolean).join(" ");
              const bldgType = String(t.buildingType || "").trim();

              return {
                address: address || "서울시 인근 상업용 자산",
                dealYear: parseInt(String(t.dealYear || "2025"), 10) || 2025,
                dealMonth: parseInt(String(t.dealMonth || "1"), 10) || 1,
                dealDay: parseInt(String(t.dealDay || "1"), 10) || 1,
                dealAmount,
                area,
                pricePerSqm: Math.round(pricePerSqm),
                pricePerPyeong,
                buildingUse: String(t.buildingUse || "근린생활"),
                floors: parseInt(String(t.floor || t.flr || "0").trim(), 10) || 0,
                ...(bldgType ? { buildingType: bldgType } : {}),
                ...(hasPlottage ? { landAreaSqm: plottageSqm, ...(landPricePerPyeongManwon !== undefined ? { landPricePerPyeongManwon } : {}) } : {}),
                _isFallback: false
              };
            })
            .filter((item): item is ComparableTransaction => item !== null);

          allResults.push(...parsed);
        }
      } catch (err) {
        logger.warn(`API failed for ${ym}`, { err });
      }
    }));

    if (allResults.length > 0) {
      // 최신순 정렬, 최대 10건
      return allResults
        .sort((a, b) => (b.dealYear * 100 + b.dealMonth) - (a.dealYear * 100 + a.dealMonth))
        .slice(0, 10);
    }
  }

  // 실거래 데이터 없음
  return [];
}

/** 현재 월 기준 직전 N개월의 YYYYMM 배열 반환 */
function getRecentMonths(n: number): string[] {
  const result: string[] = [];
  const now = new Date();
  for (let i = 0; i < n; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    result.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return result;
}

export interface WholeBuildingMonthlyTxItem {
  ym: string; // YYYY-MM
  dealYear: number;
  dealMonth: number;
  sigunguCode: string;
  dong: string;
  dealAmountManwon: number;
  dealAmountKrw: number;
  buildingAreaM2: number;
  landAreaM2: number;
  buildingType: string;
}

export interface WholeBuildingMonthlyTxFetchMeta {
  totalCount: number;
  pageLimitReached: boolean;
  apiError: boolean;
  completenessStatus: 'complete' | 'partial' | 'confirmed_zero' | 'missing';
}

export interface WholeBuildingMonthlyTxFetchResult extends WholeBuildingMonthlyTxFetchMeta {
  items: WholeBuildingMonthlyTxItem[];
}

const MONTHLY_TX_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MONTHLY_TX_MAX_CACHE = 24;
const MONTHLY_TX_PAGE_SIZE = 200;
const MONTHLY_TX_MAX_PAGES = 5;
const monthlyTxCache = new Map<
  string,
  { expiresAt: number; result: WholeBuildingMonthlyTxFetchResult }
>();

/**
 * 월간 뉴스레터 상단 차트용 — 복수 시군구의 최근 N개월 통건물(일반) 실거래를 페이지네이션하여 완전 조회한다.
 * - 계약해제(cdealType === 'O') 및 구분상가·오피스텔 호실(buildingType === '집합') 제외
 * - 누락/페이지 상한 도달 시 completenessStatus='partial'|'missing' 으로 정직 보고
 */
export async function fetchMonthlyWholeBuildingTransactionsWithMeta(
  sigunguCodes: readonly string[],
  months = 6,
): Promise<WholeBuildingMonthlyTxFetchResult> {
  const apiKey = (process.env.DATA_GO_KR_API_KEY || process.env.MOLIT_API_KEY || '').trim();
  if (!apiKey || !Array.isArray(sigunguCodes) || sigunguCodes.length === 0) {
    return {
      items: [],
      totalCount: 0,
      pageLimitReached: false,
      apiError: true,
      completenessStatus: 'missing',
    };
  }

  const safeMonths = Math.max(2, Math.min(12, Math.floor(months)));
  const normalizedCodes = Array.from(new Set(sigunguCodes.map((c) => c.trim()).filter(Boolean))).sort();
  if (normalizedCodes.length === 0) {
    return {
      items: [],
      totalCount: 0,
      pageLimitReached: false,
      apiError: true,
      completenessStatus: 'missing',
    };
  }

  const cacheKey = `${normalizedCodes.join(',')}:${safeMonths}`;
  const nowMs = Date.now();
  const cached = monthlyTxCache.get(cacheKey);
  if (cached && cached.expiresAt > nowMs) {
    return cached.result;
  }

  const targetMonths = getRecentMonths(safeMonths);
  const collected: WholeBuildingMonthlyTxItem[] = [];
  let totalCountSum = 0;
  let pageLimitReached = false;
  let apiError = false;

  await Promise.all(
    normalizedCodes.flatMap((sigunguCode) =>
      targetMonths.map(async (ym) => {
        try {
          let monthTotalCount: number | null = null;
          let monthRawFetched = 0;
          for (let pageNo = 1; pageNo <= MONTHLY_TX_MAX_PAGES; pageNo++) {
            const url = `https://apis.data.go.kr/1613000/RTMSDataSvcNrgTrade/getRTMSDataSvcNrgTrade?ServiceKey=${encodeURIComponent(apiKey)}&LAWD_CD=${encodeURIComponent(sigunguCode)}&DEAL_YMD=${ym}&numOfRows=${MONTHLY_TX_PAGE_SIZE}&pageNo=${pageNo}&_type=json`;
            const res = await fetchWithRetry(url, { timeoutMs: 5000, maxRetries: 0 });
            if (!res.ok) {
              apiError = true;
              break;
            }
            const parsed = await parseMolitItemsWithMetaFromResponse(res);
            if (!parsed) {
              apiError = true;
              break;
            }
            if (pageNo === 1 && parsed.totalCount !== null) {
              monthTotalCount = parsed.totalCount;
            }
            const itemsArray = parsed.items;
            monthRawFetched += itemsArray.length;

            for (const t of itemsArray) {
              if (String(t.cdealType || '').trim() === 'O') continue;
              if (!isWholeBuildingTransactionItem(t)) continue;

              const dealAmtManwon =
                parseInt(String(t.dealAmount || '0').replace(/,/g, '').trim(), 10) || 0;
              if (dealAmtManwon <= 0) continue;
              const dealAmountKrw = dealAmtManwon * 10_000;
              if (!Number.isFinite(dealAmountKrw) || dealAmountKrw <= 0) continue;

              const landAreaM2 = parsePositiveFinite(t.plottageAr);
              const buildingAreaM2 = parsePositiveFinite(
                t.buildingAr ?? t.bldgArea ?? t.totArea ?? t.area,
              );
              if (landAreaM2 <= 0 && buildingAreaM2 <= 0) continue;

              const dealYear = parseInt(String(t.dealYear || ym.slice(0, 4)), 10);
              const dealMonth = parseInt(String(t.dealMonth || ym.slice(4, 6)), 10);
              if (!Number.isFinite(dealYear) || !Number.isFinite(dealMonth)) continue;

              collected.push({
                ym: `${dealYear}-${String(dealMonth).padStart(2, '0')}`,
                dealYear,
                dealMonth,
                sigunguCode,
                dong: String(t.umdNm || t.dong || '').trim(),
                dealAmountManwon: dealAmtManwon,
                dealAmountKrw,
                buildingAreaM2,
                landAreaM2,
                buildingType: String(t.buildingType || '일반').trim() || '일반',
              });
            }

            if (itemsArray.length < MONTHLY_TX_PAGE_SIZE) {
              break;
            }
            if (monthTotalCount !== null && monthRawFetched >= monthTotalCount) {
              break;
            }
            if (pageNo === MONTHLY_TX_MAX_PAGES) {
              pageLimitReached = true;
            }
          }
          totalCountSum += monthTotalCount ?? monthRawFetched;
        } catch (err) {
          apiError = true;
          logger.warn('Monthly MOLIT fetch failed', { sigunguCode, ym, err });
        }
      }),
    ),
  );

  const completenessStatus: WholeBuildingMonthlyTxFetchMeta['completenessStatus'] =
    apiError && collected.length === 0
      ? 'missing'
      : pageLimitReached || apiError
        ? 'partial'
        : collected.length === 0
          ? 'confirmed_zero'
          : 'complete';

  const result: WholeBuildingMonthlyTxFetchResult = {
    items: collected,
    totalCount: totalCountSum,
    pageLimitReached,
    apiError,
    completenessStatus,
  };

  if (monthlyTxCache.size >= MONTHLY_TX_MAX_CACHE) {
    const oldest = monthlyTxCache.keys().next().value;
    if (oldest) monthlyTxCache.delete(oldest);
  }
  monthlyTxCache.set(cacheKey, { expiresAt: nowMs + MONTHLY_TX_CACHE_TTL_MS, result });
  return result;
}

export async function fetchMonthlyWholeBuildingTransactions(
  sigunguCodes: readonly string[],
  months = 6,
): Promise<WholeBuildingMonthlyTxItem[]> {
  const res = await fetchMonthlyWholeBuildingTransactionsWithMeta(sigunguCodes, months);
  const out = [...res.items];
  Object.defineProperty(out, '__fetchMeta', {
    value: {
      totalCount: res.totalCount,
      pageLimitReached: res.pageLimitReached,
      apiError: res.apiError,
      completenessStatus: res.completenessStatus,
    } satisfies WholeBuildingMonthlyTxFetchMeta,
    enumerable: false,
  });
  return out;
}
