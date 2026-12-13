/**
 * Price Prediction ETL + Feature Engineering — P-D
 * Fetches data from 국토부 실거래가 API and stores in external_transactions.
 */
import { createServiceClient } from '@/lib/supabase/service';
import {
  MOLIT_NRG_TRADE_URL,
  normalizeMolitWholeBuildingItem,
  parseMolitPagePayload,
  syncMolitTransactionsRolling,
} from '@/domain/external/molit-tx-etl';

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('price-prediction');


const MOLIT_API_KEY = process.env.MOLIT_API_KEY || process.env.DATA_GO_KR_API_KEY || '';

// 서울 25개 구 코드 (법정동 코드 앞 5자리)
const SEOUL_DISTRICT_CODES: Record<string, string> = {
  '강남구': '11680', '서초구': '11650', '송파구': '11710', '강동구': '11740',
  '용산구': '11170', '마포구': '11440', '성동구': '11200', '광진구': '11215',
  '종로구': '11110', '중구': '11140', '동대문구': '11230', '성북구': '11290',
  '강북구': '11305', '도봉구': '11320', '노원구': '11350', '은평구': '11380',
  '서대문구': '11410', '양천구': '11470', '강서구': '11500', '구로구': '11530',
  '금천구': '11545', '영등포구': '11560', '동작구': '11590', '관악구': '11620',
  '중랑구': '11260',
};

export interface MolitTransaction {
  address: string;
  district: string;
  dong: string;
  transactionPrice: number;
  buildingArea: number;
  floors: number;
  builtYear: number;
  usageType: string;
  transactionDate: string;
  rawData: Record<string, unknown>;
}

// ─── Fetch from 국토부 API ─────────────────────────────────────────────

function parseXmlTag(xml: string, tag: string): string {
  const cdataRegex = new RegExp(`<${tag}>\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*</${tag}>`, 'i');
  const cdataMatch = xml.match(cdataRegex);
  if (cdataMatch) return cdataMatch[1].trim();

  const standardRegex = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i');
  const standardMatch = xml.match(standardRegex);
  if (standardMatch) return standardMatch[1].trim();

  return '';
}

export async function fetchMolitTransactions(
  districtCode: string,
  yearMonth: string, // YYYYMM
): Promise<MolitTransaction[]> {
  const apiKey = process.env.DATA_GO_KR_API_KEY || process.env.MOLIT_API_KEY || MOLIT_API_KEY;
  if (!apiKey) return [];

  const url = `${MOLIT_NRG_TRADE_URL}?ServiceKey=${encodeURIComponent(apiKey)}&LAWD_CD=${encodeURIComponent(districtCode)}&DEAL_YMD=${encodeURIComponent(yearMonth)}&numOfRows=500&pageNo=1&_type=json`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!resp.ok) throw new Error(`MOLIT API error: ${resp.status}`);

  const text = await resp.text();
  const parsed = parseMolitPagePayload(text);
  if (!parsed) return [];

  const items: MolitTransaction[] = [];
  for (const raw of parsed.items) {
    const norm = normalizeMolitWholeBuildingItem(raw, districtCode, yearMonth, {
      minPriceKrw: 500_000_000,
      maxPriceKrw: 300_000_000_000,
    });
    if (!norm.tx) continue;
    items.push({
      address: norm.tx.address,
      district: norm.tx.district,
      dong: norm.tx.dong,
      transactionPrice: norm.tx.transactionPrice,
      buildingArea: norm.tx.buildingArea,
      floors: norm.tx.floors ?? 0,
      builtYear: norm.tx.builtYear ?? 0,
      usageType: norm.tx.usageType,
      transactionDate: norm.tx.transactionDate,
      rawData: norm.tx.rawItem,
    });
  }

  return items;
}

// ─── Batch ETL for all Seoul districts + Bundang (통합 RTMSDataSvcNrgTrade ETL 위임) ──

export async function runMolitETL(months = 12): Promise<{ fetched: number; stored: number }> {
  const supabase = createServiceClient();
  const res = await syncMolitTransactionsRolling(supabase, {
    sigunguCodes: Object.values(SEOUL_DISTRICT_CODES),
    months,
    delayMs: 60,
  });
  if (res.errors.length > 0) {
    log.warn(`[ETL] completed with ${res.errors.length} warnings`, { sample: res.errors[0] });
  }
  return { fetched: res.filteredWholeBuilding, stored: res.upserted };
}

// ─── Heuristic price estimator (no ML model yet) ──────────────────────
// Used until 200+ external_transactions are loaded and model trained

export async function estimatePriceRange(params: {
  areaSignal:   string;
  assetType:    string;
  buildingArea: number;  // 평 단위
  builtYear?:   number;
}): Promise<{
  lower80: number | null;
  median:  number | null;
  upper80: number | null;
  sampleCount: number;
  confidence: 'data_based' | 'insufficient';
  boundaryNote: string;
} | null> {
  const supabase = createServiceClient();

  // Map area_signal → district name
  const districtKeyword = params.areaSignal.split(' ')[0]; // "성수동" → "성수"

  const { data: comparables } = await supabase
    .from('external_transactions')
    .select('transaction_price, building_area')
    .ilike('district', `%${districtKeyword}%`)
    .gte('transaction_price', 1_000_000_000) // 10억+
    .gte('transaction_date', new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10))
    .limit(100);

  if (!comparables?.length || comparables.length < 5) {
    return {
      lower80: null, median: null, upper80: null,
      sampleCount: comparables?.length ?? 0,
      confidence: 'insufficient',
      boundaryNote: '비교 사례가 부족하여 가격 추정이 어렵습니다. 더 많은 실거래 데이터 수집 후 재시도해주세요.',
    };
  }

  // Per-평 price
  const perPyeongPrices = comparables
    .filter((c) => c.building_area > 0)
    .map((c) => c.transaction_price / (c.building_area / 3.306)); // ㎡ → 평 변환

  perPyeongPrices.sort((a, b) => a - b);
  const p10 = perPyeongPrices[Math.floor(perPyeongPrices.length * 0.10)];
  const p50 = perPyeongPrices[Math.floor(perPyeongPrices.length * 0.50)];
  const p90 = perPyeongPrices[Math.floor(perPyeongPrices.length * 0.90)];

  return {
    lower80: Math.round(p10 * params.buildingArea / 100_000_000) * 100_000_000, // 억 단위
    median:  Math.round(p50 * params.buildingArea / 100_000_000) * 100_000_000,
    upper80: Math.round(p90 * params.buildingArea / 100_000_000) * 100_000_000,
    sampleCount: comparables.length,
    confidence: 'data_based',
    boundaryNote: '가격 추정은 국토부 실거래가 통계 기반 참고치입니다. 실제 거래가와 다를 수 있으며 감정평가 또는 감정인 의견을 대체하지 않습니다.',
  };
}
