import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireBroker } from '@/lib/auth-guard';
import { createServiceClient } from '@/lib/supabase/service';
import { assertBuildingOwner } from '@/lib/authz/assert-owner';
import { readBuilding } from '@/domain/building/im-core/read-building';
import { m2ToPyeong } from '@/domain/building/im-core/facts/area';
import {
  bandPublicSpecClauseForBlindCard,
  parseMemoIntoCard4,
  sumMemoMonthlyRentManwon,
} from '@/lib/deal-card/memo-pairing';
import { formatPriceRange, parseLegacyBand } from '@/lib/deal-card/price-band';
import { cleanBlindPoints, validateBlindPoints } from '@/lib/deal-card/blind-guard';
import {
  computeCard4Hash,
  resolveCard4AreaLabel,
  type Card4Data,
  type DealCardPosture,
} from '@/lib/deal-card/card4-schema';
import { deriveDealCardHeadline, repairDealCardLine } from '@/lib/deal-card/copy-limits';
import { isUuid, getQuickImRecord } from '@/lib/im-lite/quick-generate-store';
import {
  assertLegacyOrDbOwnership,
  WorkspaceRepositoryError,
} from '@/lib/workspace/workspace-repository';
import { LLMMockNotAllowedError } from '@/ai/llm-client';
import { createModuleLogger } from '@/lib/logger';

const log = createModuleLogger('deal-card-fast-fill');

export const NON_YIELD_POSITIONING_COPY = '사옥·실사용 및 밸류애드 검토 적합 자산';

const ZERO_OR_UNGROUNDED_YIELD_RE =
  /수익률\s*0(?:\.0+)?\s*%|연\s*0(?:\.0+)?\s*%|0(?:\.0+)?\s*%\s*수준|임대수익\s*기반\s*안정적\s*현금흐름/;

interface FastFillBuildingLayers {
  financial?: Record<string, unknown>;
  finance?: Record<string, unknown>;
  deal_terms?: Record<string, unknown>;
  building_register?: Record<string, unknown>;
  building?: Record<string, unknown>;
  land?: Record<string, unknown>;
  location?: Record<string, unknown>;
  asset_identity?: Record<string, unknown>;
  investment_posture?: unknown;
  land_area_pyung?: unknown;
  total_floor_area_pyung?: unknown;
  price_band?: unknown;
}

type FastFillBuildingRecord = Record<string, unknown> & {
  layers?: FastFillBuildingLayers | null;
};

function extractPositiveYieldState(building: FastFillBuildingRecord): {
  capRate: number | null;
  hasPositiveYield: boolean;
} {
  const rawCapRate =
    building.cap_rate ??
    building.layers?.financial?.cap_rate ??
    building.layers?.finance?.cap_rate ??
    building.layers?.deal_terms?.cap_rate;
  const parsedCap =
    rawCapRate !== undefined && rawCapRate !== null && rawCapRate !== ''
      ? Number(rawCapRate)
      : NaN;
  const capRate = Number.isFinite(parsedCap) ? parsedCap : null;

  const rawRent =
    building.monthly_rent ??
    building.monthly_rent_total_krw ??
    building.monthly_rent_manwon ??
    building.layers?.financial?.monthly_rent ??
    building.layers?.financial?.monthly_rent_krw ??
    building.layers?.finance?.monthly_rent ??
    building.layers?.finance?.monthly_rent_manwon ??
    building.layers?.deal_terms?.monthly_rent_manwon;
  const hasExplicitZeroRent =
    rawRent !== undefined && rawRent !== null && rawRent !== '' && Number(rawRent) <= 0;

  const hasPositiveYield = capRate !== null && capRate > 0 && !hasExplicitZeroRent;
  return { capRate, hasPositiveYield };
}

export function sanitizeZeroYieldLine(line: string, hasPositiveYield: boolean): string {
  const trimmed = String(line ?? '').trim();
  if (!trimmed) return '';
  if (ZERO_OR_UNGROUNDED_YIELD_RE.test(trimmed)) {
    return NON_YIELD_POSITIONING_COPY;
  }
  if (!hasPositiveYield && /(?:임대수익|안정적\s*현금흐름|안정\s*수익|수익형)/.test(trimmed)) {
    return NON_YIELD_POSITIONING_COPY;
  }
  return trimmed;
}

export function buildFastFillPositioningSummary(opts: {
  capRate?: number | null;
  hasPositiveYield: boolean;
}): string {
  if (opts.hasPositiveYield && typeof opts.capRate === 'number' && opts.capRate > 0) {
    return `연 ${opts.capRate.toFixed(1)}% 수준의 임대수익 검토 자산`;
  }
  return NON_YIELD_POSITIONING_COPY;
}

const FastFillInputSchema = z.object({
  buildingId: z.string().optional(),
  memo: z.string().optional(),
});

function extractRegionFromAddress(address?: string | null): string {
  if (!address || typeof address !== 'string') return '서울시';
  const trimmed = address.trim();

  // Pattern: "서울특별시 강남구 신사동" -> "강남구 신사동"
  const guDongMatch = trimmed.match(/([가-힣]+(?:구|군|시))\s+([가-힣0-9]+(?:동|읍|면|가))/);
  if (guDongMatch) {
    return `${guDongMatch[1]} ${guDongMatch[2]}`;
  }

  // Fallback to Gu level: "강남구"
  const guMatch = trimmed.match(/([가-힣]+(?:구|군|시))/);
  if (guMatch) {
    return guMatch[1];
  }

  return '서울시';
}

function extractUseFromBuilding(building: FastFillBuildingRecord): string {
  const purpose =
    building.main_purpose ||
    building.asset_type ||
    building.usage ||
    building.layers?.building_register?.main_purpose ||
    building.layers?.building?.main_purpose;
  if (!purpose || typeof purpose !== 'string') return '근린생활시설';

  if (purpose.includes('근린') || purpose.includes('근생')) return '근린생활시설';
  if (purpose.includes('업무') || purpose.includes('오피스')) return '업무시설';
  if (purpose.includes('주거') || purpose.includes('주택')) return '주거복합';
  if (purpose.includes('숙박') || purpose.includes('호텔')) return '숙박시설';
  if (purpose.includes('의료') || purpose.includes('병원') || purpose.includes('의원')) return '의료시설';
  if (purpose.includes('종교') || purpose.includes('교회') || purpose.includes('성당')) return '종교시설';
  if (purpose.includes('주유소')) return '주유소';
  if (purpose.includes('자동차')) return '자동차관련시설';
  return purpose;
}

function extractPostureFromBuilding(building: FastFillBuildingRecord): DealCardPosture {
  const raw = String(
    building.investment_posture ||
      building.posture ||
      building.layers?.deal_terms?.investment_posture ||
      building.layers?.investment_posture ||
      ''
  ).toLowerCase();
  if (raw.includes('value_add') || raw.includes('development') || raw.includes('신축') || raw.includes('나대지')) {
    return 'value_add';
  }
  if (raw.includes('owner') || raw.includes('사옥')) {
    return 'owner_occupied';
  }
  if (raw.includes('income') || raw.includes('수익')) {
    return 'income';
  }
  const { hasPositiveYield } = extractPositiveYieldState(building);
  if (hasPositiveYield) {
    return 'income';
  }
  const purposeStr = String(
    building.main_purpose || building.asset_type || building.usage || ''
  );
  if (/근린|근생|상가|오피스|업무|숙박|호텔|의료/.test(purposeStr)) {
    return 'income';
  }
  return 'owner_occupied';
}

function extractScaleFromBuilding(building: FastFillBuildingRecord): {
  landAreaPyung?: number;
  gfaPyung?: number;
} {
  const rawLandPyung =
    building.land_area_pyung ??
    building.layers?.land_area_pyung ??
    building.layers?.land?.land_area_pyung ??
    (building.layers?.building_register?.land_area_sqm
      ? m2ToPyeong(Number(building.layers.building_register.land_area_sqm))
      : undefined) ??
    (building.land_area_sqm ? m2ToPyeong(Number(building.land_area_sqm)) : undefined);

  const rawGfaPyung =
    building.total_floor_area_pyung ??
    building.gfa_pyung ??
    building.layers?.total_floor_area_pyung ??
    building.layers?.building?.total_floor_area_pyung ??
    (building.layers?.building_register?.gross_floor_area_sqm
      ? m2ToPyeong(Number(building.layers.building_register.gross_floor_area_sqm))
      : undefined) ??
    (building.gross_floor_area_sqm ? m2ToPyeong(Number(building.gross_floor_area_sqm)) : undefined);

  const landAreaPyung =
    typeof rawLandPyung === 'number' && Number.isFinite(rawLandPyung) && rawLandPyung > 0
      ? Math.round(rawLandPyung)
      : undefined;
  const gfaPyung =
    typeof rawGfaPyung === 'number' && Number.isFinite(rawGfaPyung) && rawGfaPyung > 0
      ? Math.round(rawGfaPyung)
      : undefined;

  return { landAreaPyung, gfaPyung };
}

function extractPriceBandFromBuilding(building: FastFillBuildingRecord): string {
  if (typeof building.asking_price_krw === 'number' && building.asking_price_krw > 0) {
    return formatPriceRange(building.asking_price_krw);
  }

  const layersPriceKrw =
    building.layers?.financial?.asking_price_krw ||
    building.layers?.financial?.asking_price ||
    building.layers?.finance?.asking_price_krw ||
    building.layers?.finance?.asking_price ||
    building.layers?.deal_terms?.asking_price_krw;
  if (typeof layersPriceKrw === 'number' && layersPriceKrw > 0) {
    return formatPriceRange(layersPriceKrw);
  }

  const askingManwon = Number(
    building.asking_price_manwon ??
      building.layers?.deal_terms?.asking_price_manwon ??
      building.layers?.finance?.asking_price_manwon ??
      building.layers?.financial?.asking_price_manwon ??
      0
  );
  if (Number.isFinite(askingManwon) && askingManwon > 0) {
    return formatPriceRange(askingManwon * 10_000);
  }

  const rawBand =
    building.price_band ||
    building.layers?.deal_terms?.price_band ||
    building.layers?.price_band;
  if (typeof rawBand === 'string' && rawBand) {
    const parsed = parseLegacyBand(rawBand);
    if (parsed.label) return parsed.label;
  }

  return '가격 협의';
}

function extractPointsFromBuilding(building: FastFillBuildingRecord): [string, string, string] {
  const points: string[] = [];
  const { capRate, hasPositiveYield } = extractPositiveYieldState(building);

  // Point 1: Location & Road contact
  const roadContact = building.layers?.location?.road_contact || building.road_contact;
  if (roadContact && typeof roadContact === 'string') {
    if (roadContact.includes('CORNER') || roadContact.includes('각지')) {
      points.push('대로변 코너 각지 시인성 우수');
    } else if (roadContact.includes('WIDE') || roadContact.includes('대로')) {
      points.push('광대로변 접근성 및 광고효과 우수');
    } else {
      points.push('접근성 우수한 상권 중심 입지');
    }
  } else {
    points.push('역세권 중심 상업지역 입지 우수');
  }

  // Point 2: Scale & Floor Area
  const { landAreaPyung: landArea, gfaPyung: totalArea } = extractScaleFromBuilding(building);

  if (landArea && totalArea) {
    points.push(`대지 약 ${Math.round(landArea)}평 연면적 약 ${Math.round(totalArea)}평`);
  } else if (totalArea) {
    points.push(`연면적 약 ${Math.round(totalArea)}평 규모의 알짜 매물`);
  } else if (landArea) {
    points.push(`대지 약 ${Math.round(landArea)}평 규모의 알짜 매물`);
  } else {
    points.push(hasPositiveYield ? '수익형 근생 최적화 건물 규모' : '사옥·실사용 활용도 높은 건물 규모');
  }

  // Point 3: Financial yield (ONLY when capRate > 0 and rent is not zero) or self-use/value-add framing
  const rawCompletionDate =
    building.layers?.building_register?.completion_date ||
    building.completion_date;
  const parsedCompletionYear =
    typeof rawCompletionDate === 'string' && /^\d{4}/.test(rawCompletionDate)
      ? parseInt(rawCompletionDate.slice(0, 4), 10)
      : undefined;
  const completionYear =
    building.completion_year ||
    building.layers?.building?.completion_year ||
    building.layers?.building_register?.completion_year ||
    parsedCompletionYear;

  if (hasPositiveYield && capRate !== null && capRate > 0) {
    points.push(`안정적 임대수익률 연 ${capRate.toFixed(1)}% 수준`);
  } else if (capRate === null && completionYear && typeof completionYear === 'number' && completionYear > 1900) {
    points.push(`${completionYear}년 준공 관리 상태 우수`);
  } else {
    points.push('사옥·실사용 밸류애드 적합 자산');
  }

  const sanitized = points.map((p) => sanitizeZeroYieldLine(p, hasPositiveYield));
  const cleaned = cleanBlindPoints(sanitized);
  const point3Fallback = hasPositiveYield ? '안정 수익' : '사옥·실사용 밸류애드 적합';
  return [cleaned[0] || '우수 입지', cleaned[1] || '근생 매물', cleaned[2] || point3Fallback];
}

export function parseMemoFast(memo: string): {
  region: string;
  use: string;
  posture: DealCardPosture;
  gfaPyung?: number;
  landAreaPyung?: number;
  priceBand: string;
  points: [string, string, string];
  capRate: number | null;
  hasPositiveYield: boolean;
} {
  // Extract region: Gu + Dong, or standalone Dong, or Gu
  let region = '서울시';
  const guDongMatch = memo.match(/([가-힣]+(?:구|시))\s+([가-힣0-9]+(?:동(?:\d+가)?|가|읍|면))/);
  if (guDongMatch) {
    region = `${guDongMatch[1]} ${guDongMatch[2]}`;
  } else {
    const dongMatch = memo.match(/([가-힣0-9]{2,6}(?:동(?:\d+가)?|가|읍|면))/);
    if (dongMatch) {
      region = dongMatch[1];
    } else {
      const guMatch = memo.match(/([가-힣]{2,4}(?:구|시))/);
      if (guMatch) region = guMatch[1];
    }
  }

  // Extract usage
  let use = '근린생활시설';
  if (/오피스|사옥|업무/.test(memo)) use = '업무시설';
  else if (/호텔|모텔|숙박/.test(memo)) use = '숙박시설';
  else if (/주거|주택|다가구/.test(memo)) use = '주거복합';
  else if (/메디컬|병원|의원|의료/.test(memo)) use = '의료시설';
  else if (/종교|교회|성당/.test(memo)) use = '종교시설';
  else if (/주유소/.test(memo)) use = '주유소';
  else if (/자동차관련|정비공장|세차장/.test(memo)) use = '자동차관련시설';

  // Detect yield / rent grounding in memo
  const yieldMatch = memo.match(/(?:수익률|연)\s*(\d+(?:\.\d+)?)\s*%/);
  const parsedCapRate = yieldMatch ? parseFloat(yieldMatch[1]) : null;
  const capRate = parsedCapRate !== null && Number.isFinite(parsedCapRate) ? parsedCapRate : null;
  const hasExplicitZeroRent =
    /월세\s*0\s*(?:원|만원|만)?|임대료\s*(?:없음|0)|전층\s*공실|공실\s*100\s*%/.test(memo) ||
    ZERO_OR_UNGROUNDED_YIELD_RE.test(memo);
  const hasExplicitPositiveRent =
    /(?:월세|임대료)\s*[1-9]\d*/.test(memo) || (capRate !== null && capRate > 0);
  const hasPositiveYield = !hasExplicitZeroRent && hasExplicitPositiveRent;

  // Extract posture — 수익률 미기재 오피스·근생·임차 매물이 강제로 '사옥용'으로 뒤집히지 않도록 의미 신호 우선 판별
  const hasIncomeTenantSignal =
    hasPositiveYield ||
    /임차|입점|마스터리스|만실|먹자골목|리스백|시세\s*차익|금융기관|공유오피스|우량\s*임차|근생\s*빌딩|근린생활시설|오피스\s*빌딩/.test(
      memo
    );
  let posture: DealCardPosture = hasIncomeTenantSignal ? 'income' : 'owner_occupied';
  if (
    /신축\s*부지|재건축|나대지|개발|리모델링|밸류애드|증축|100%\s*공실|전층\s*(?:100%\s*)?공실|전층\s*명도/.test(
      memo
    ) &&
    !/사옥용|자가\s*사옥|법인\s*사옥/.test(memo)
  ) {
    posture = 'value_add';
  } else if (
    /(?:자가|단독|법인)\s*사옥|사옥용|사옥\s*입주|실사용/.test(memo) &&
    !/마스터리스|금융기관/.test(memo)
  ) {
    posture = 'owner_occupied';
  }

  const parseNumericToken = (raw: string) => parseFloat(raw.replace(/,/g, ''));

  // Extract scale (평) — preserve thousands commas inside numeric values (e.g. "연 4,313평")
  const landMatch = memo.match(
    /(?:대지|토지)(?:면적)?\s*(?:약\s*)?(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*평/
  );
  const gfaMatch = memo.match(
    /(?:연면적|연)\s*(?:약\s*)?(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*평/
  );
  const landAreaPyung = landMatch ? Math.round(parseNumericToken(landMatch[1])) : undefined;
  const gfaPyung = gfaMatch ? Math.round(parseNumericToken(gfaMatch[1])) : undefined;

  // Extract price — support thousands commas (e.g. "2,000억") without truncating to "000억"
  let priceBand = '가격 협의';
  const priceMatch = memo.match(/(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*억/);
  if (priceMatch) {
    const eok = parseNumericToken(priceMatch[1]);
    priceBand = formatPriceRange(eok * 1_0000_0000);
  }

  // 단순 주소·가격·면적 헤더 조각("2,000억대", "대지 65평 연 175평", "가격 협의")은 장점 3줄에서 제외하고 진짜 셀링포인트만 추출
  const PURE_PRICE_OR_AREA_CHUNK_RE =
    /^(?:(?:매매가?\s*)?[\d,.]+\s*억(?:원|대)?|가격\s*협의(?:\s*\([^)]*\))?|(?:(?:대지|토지|연면적|연)\s*(?:약\s*)?[\d,.]+\s*평[\s·,/]*)+|현장\s*안내\s*01[0-9-\s]+)$/i;

  const isHeaderOnlyLocationChunk = (chunk: string): boolean => {
    // 역세권/코너/숲길/테헤란로 코어/다필지 등 입지 강점이 담겨 있으면 입지 셀링포인트로 정제해 활용
    if (/역세권|도보권|도보\s*\d+분|코너|각지|경의선숲길|테헤란로\s*코어|먹자골목|외\s*\d+\s*필지|다필지|접근성/.test(chunk)) {
      return false;
    }
    return /^(?:서울(?:특별시|시)?|경기(?:도)?)?\s*[가-힣]+(?:구|시)\s+[가-힣0-9]+(?:동|가|읍|면).*?(?:근생빌딩|근린생활시설|빌딩|건물|부지|오피스)$/.test(
      chunk
    );
  };

  const refineLocationChunkToSellingPoint = (chunk: string): string => {
    let s = chunk
      .replace(/^(?:서울특별시|서울시|경기도)\s+/g, '')
      .replace(/[가-힣0-9]+(?:동(?:\d+가)?|가|읍|면)\s+\d+(?:-\d+)?\s*(?=외\s*\d+\s*필지)/g, '')
      .replace(/[가-힣0-9]+(?:동(?:\d+가)?|가|읍|면)\s+\d+(?:-\d+)?/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (/^외\s*(\d+)\s*필지/.test(s)) {
      s = s.replace(/^외\s*(\d+)\s*필지/, '다필지($1+1필지) 통합 코너 입지');
    }
    if (/경의선숲길\s*전면\s*코너/.test(s)) return '경의선숲길 전면 코너 핵심 상권';
    if (/합정역\s*도보권/.test(s)) return '합정역 도보권 활성화된 번화가 상권';
    if (/이대역\s*도보권\s*일반상업지역\s*신축\s*부지/.test(s)) return '이대역 도보권 일반상업지역 개발 입지';
    if (/테헤란로\s*코어\s*대형\s*오피스/.test(s)) return '테헤란로 코어 역세권 프라임 입지';
    if (/보정역\s*도보권/.test(s)) return '보정역 도보권 배후 수요 탄탄한 상권';
    if (/심곡동\s*역세권/.test(s)) return '부천 심곡동 역세권 중심 상업지역 입지';
    return s;
  };

  const rawChunks = memo
    .split(/\n+|(?<!\d),(?!\d)|(?<!\d)\.(?!\d)/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4 && s.length <= 60)
    .filter((s) => !ZERO_OR_UNGROUNDED_YIELD_RE.test(s))
    .filter((s) => !PURE_PRICE_OR_AREA_CHUNK_RE.test(s))
    .filter((s) => !isHeaderOnlyLocationChunk(s));

  const extractedPoints: string[] = [];
  for (const chunk of rawChunks) {
    let pt = refineLocationChunkToSellingPoint(chunk);
    if (/1층\s*스타벅스\s*입점\s*협의/.test(chunk)) {
      pt = '1층 대로변 코너로 가시성·임차 수요 우수';
    } else if (/금융기관\s*및\s*공유오피스\s*마스터리스/.test(chunk)) {
      pt = '1층 주요 업종 임차 운영';
    } else if (/전층\s*명도\s*완료.*리모델링.*통사옥/.test(chunk)) {
      pt = '전층 명도 완료로 리모델링·통사옥 전환 유리';
    } else if (/2층\s*공실\s*즉시\s*리뉴얼/.test(chunk)) {
      pt = '2층 명도 완료로 신규 임차·사옥 활용 유리';
    } else if (/유명\s*향수\s*플래그십.*전층\s*만실/.test(chunk)) {
      pt = '1층 대표 매장 등 전층 100% 만실 운영';
    } else if (/대지\s*\d+평\s*정방형\s*코너/.test(chunk)) {
      pt = '정방형 코너 필지로 신축 설계·가시성 우수';
    } else if (/장기\s*우량\s*임차/.test(chunk)) {
      pt = '병의원·카페 등 장기 우량 임차인 안정 운영';
    }
    pt = sanitizeZeroYieldLine(pt, hasPositiveYield);
    if (pt && !extractedPoints.includes(pt)) {
      extractedPoints.push(pt);
    }
    if (extractedPoints.length >= 3) break;
  }

  // 메모 내 추가 사실로 현장형 장점 3줄 보충 (단순 면적·가격 숫자 복붙 금지)
  const contextualSupplements: string[] = [];
  if (/시세\s*대비|평당.*대비|가격\s*경쟁력|급매/.test(memo)) {
    contextualSupplements.push('주변 시세 대비 토지 매입 단가 경쟁력 우수');
  }
  if (/일반상업지역/.test(memo)) {
    contextualSupplements.push('일반상업지역 고밀도 용적률 활용 유리');
  } else if (/준주거지역|준공업지역/.test(memo)) {
    contextualSupplements.push('용적률·업종 확장성 우수한 용도지역 조건');
  } else if (/주거지역/.test(memo) && posture === 'value_add') {
    contextualSupplements.push('내외관 리뉴얼·임차 재구성 가치 상승 여력');
  }
  if (/자주식\s*주차\s*(\d+)\s*대/.test(memo)) {
    const pm = memo.match(/자주식\s*주차\s*(\d+)\s*대/);
    contextualSupplements.push(`자주식 주차 ${pm?.[1]}대 완비로 사옥 방문 편리`);
  }
  if (/리스백|직영/.test(memo)) {
    contextualSupplements.push('건물주 직영 관리 우수 및 리스백 협의 가능');
  }
  if (posture === 'owner_occupied') {
    contextualSupplements.push(
      '명도 부담 없이 계약 후 전층 사옥 사용 가능',
      '간선도로·지하철 인접해 임직원 출퇴근 편리',
    );
  } else if (posture === 'value_add') {
    contextualSupplements.push(
      '단기 임대수익 수취 후 신축·리모델링 추진 가능',
      '전면 도로 접면 우수해 신축 시 가시성 확보',
    );
  } else {
    contextualSupplements.push(
      '배후 유동인구 풍부해 공실 위험 낮은 상권',
      '우량 임차 업종 구성으로 안정적 임대수익 확보',
    );
  }

  for (const sup of contextualSupplements) {
    if (extractedPoints.length >= 3) break;
    if (!extractedPoints.some((existing) => existing.includes(sup.slice(0, 6)))) {
      extractedPoints.push(sup);
    }
  }

  const rawPoints = extractedPoints.slice(0, 3);
  while (rawPoints.length < 3) {
    rawPoints.push('역세권 핵심 상권 입지 및 건물 활용성 우수');
  }

  const parsedCard4 = parseMemoIntoCard4(memo);
  const rentSum = sumMemoMonthlyRentManwon(memo);
  const effectiveHasPositiveYield =
    hasPositiveYield || (!hasExplicitZeroRent && rentSum.totalMonthlyRentManwon > 0);
  return {
    region: parsedCard4.region || region,
    use: parsedCard4.use || use,
    posture: parsedCard4.posture || posture,
    gfaPyung: parsedCard4.gfaPyung ?? gfaPyung,
    landAreaPyung: parsedCard4.landAreaPyung ?? landAreaPyung,
    priceBand: parsedCard4.priceBand || priceBand,
    points: parsedCard4.points,
    capRate,
    hasPositiveYield: effectiveHasPositiveYield,
  };
}

export function buildDeterministicFastFillResponse(extracted: {
  region: string;
  use: string;
  posture: DealCardPosture;
  area?: string;
  gfaPyung?: number;
  landAreaPyung?: number;
  priceBand: string;
  points: [string, string, string];
  provenanceSource: 'public' | 'broker';
  capRate: number | null;
  hasPositiveYield: boolean;
  floorCount?: number;
}) {
  const sanitizedInputPoints = extracted.points.map((pt) =>
    sanitizeZeroYieldLine(pt, extracted.hasPositiveYield),
  );

  // Blind-guard check & auto-cleaning (generalizes Dong -> Gu for rare assets + scale)
  const validation = validateBlindPoints(sanitizedInputPoints, {
    region: extracted.region,
    assetType: extracted.use,
    floorCount: extracted.floorCount,
    areaPyung: extracted.gfaPyung ?? extracted.landAreaPyung,
  });

  const effectiveRegion =
    validation.requiresDongToGuFallback && validation.suggestedRegion
      ? validation.suggestedRegion
      : extracted.region;

  const point3Fallback = extracted.hasPositiveYield ? '안정 수익' : '사옥·실사용 밸류애드 적합';

  // 18자 SSOT: 블라인드 정리 후 어절 경계 교정 (하드 절단·말줄임 금지)
  const finalPoints: [string, string, string] = [
    repairDealCardLine(
      sanitizeZeroYieldLine(validation.cleanedPoints[0], extracted.hasPositiveYield),
      { fallback: '우수 입지' },
    ) || '우수 입지',
    repairDealCardLine(
      sanitizeZeroYieldLine(validation.cleanedPoints[1], extracted.hasPositiveYield),
      { fallback: '추천 매물' },
    ) || '추천 매물',
    repairDealCardLine(
      sanitizeZeroYieldLine(validation.cleanedPoints[2], extracted.hasPositiveYield),
      { fallback: point3Fallback },
    ) || point3Fallback,
  ];

  const posture: DealCardPosture = extracted.posture || 'income';

  const area = resolveCard4AreaLabel(
    {
      posture,
      area: extracted.area,
      gfaPyung: extracted.gfaPyung,
      landAreaPyung: extracted.landAreaPyung,
    },
    {
      gfaPyung: extracted.gfaPyung,
      landAreaPyung: extracted.landAreaPyung,
    },
  );

  const headline = deriveDealCardHeadline({
    posture,
    points: finalPoints,
    region: effectiveRegion,
    use: extracted.use,
  });
  const summary = buildFastFillPositioningSummary({
    capRate: extracted.capRate,
    hasPositiveYield: extracted.hasPositiveYield,
  });

  const card4: Card4Data = {
    headline,
    posture,
    region: effectiveRegion,
    use: extracted.use,
    ...(area ? { area } : {}),
    ...(extracted.gfaPyung ? { gfaPyung: extracted.gfaPyung } : {}),
    ...(extracted.landAreaPyung ? { landAreaPyung: extracted.landAreaPyung } : {}),
    priceBand: extracted.priceBand,
    points: finalPoints,
    provenance: {
      points: [
        extracted.provenanceSource,
        extracted.provenanceSource,
        extracted.provenanceSource,
      ],
    },
    card4_version: 1,
    card4_hash: computeCard4Hash({
      region: effectiveRegion,
      use: extracted.use,
      priceBand: extracted.priceBand,
      points: finalPoints,
      area,
      headline,
    }),
  };

  return {
    success: true,
    card4,
    summary,
    validation: {
      isValid: validation.isValid,
      violations: validation.violations,
      requiresDongToGuFallback: validation.requiresDongToGuFallback,
      fallbackRegionNotice: validation.fallbackRegionNotice,
      suggestedRegion: validation.suggestedRegion,
    },
  };
}

export async function POST(req: NextRequest) {
  let extracted: {
    region: string;
    use: string;
    posture: DealCardPosture;
    area?: string;
    gfaPyung?: number;
    landAreaPyung?: number;
    priceBand: string;
    points: [string, string, string];
    provenanceSource: 'public' | 'broker';
    capRate: number | null;
    hasPositiveYield: boolean;
    floorCount?: number;
  } | null = null;

  try {
    const guard = await requireBroker(req);
    if (guard.error) return guard.error;

    const body = await req.json();
    const input = FastFillInputSchema.parse(body);

    const supabase = createServiceClient();

    if (input.buildingId) {
      // 1. Verify ownership for both UUID buildings and non-UUID legacy/workspace IDs
      let existingWsCard4: Card4Data | null = null;
      if (isUuid(input.buildingId)) {
        const ownership = await assertBuildingOwner(supabase, input.buildingId, guard.user!.id, {
          allowAdmin: true,
          role: guard.role,
        });
        if (!ownership.ok) return ownership.response;
      } else {
        try {
          const ownCheck = await assertLegacyOrDbOwnership(supabase, {
            id: input.buildingId,
            userId: guard.user!.id,
            isAdmin: guard.role === 'admin',
            kind: 'dealcard',
            requireExisting: false,
          });
          const wsDraftCard4 = (ownCheck.existingItem?.draftPayload as Record<string, unknown> | undefined)?.card4;
          if (wsDraftCard4 && typeof wsDraftCard4 === 'object') {
            existingWsCard4 = wsDraftCard4 as Card4Data;
          }
        } catch (ownErr) {
          if (ownErr instanceof WorkspaceRepositoryError) {
            return NextResponse.json(
              { ok: false, error: ownErr.message, code: ownErr.code },
              { status: ownErr.status },
            );
          }
          throw ownErr;
        }
      }

      // 2. Pure read of building facts (or fallback to quick-generate store / workspace draft for non-UUID local drafts)
      const building = await readBuilding(input.buildingId);
      const quickRec = !building ? getQuickImRecord(input.buildingId) : null;
      if (
        !isUuid(input.buildingId) &&
        quickRec?.ownerId &&
        quickRec.ownerId !== guard.user!.id &&
        guard.role !== 'admin'
      ) {
        return NextResponse.json(
          { ok: false, error: '이 매물에 대한 권한이 없습니다.', code: 'FORBIDDEN' },
          { status: 403 },
        );
      }
      if (!building && !quickRec && !existingWsCard4) {
        return NextResponse.json({ error: 'Building not found' }, { status: 404 });
      }

      if (building) {
        const region =
          extractRegionFromAddress(
            building.address ||
              building.road_address ||
              building.layers?.asset_identity?.address ||
              building.area_signal
          );
        const use = extractUseFromBuilding(building);
        const posture = extractPostureFromBuilding(building);
        const { landAreaPyung, gfaPyung } = extractScaleFromBuilding(building);
        const priceBand = extractPriceBandFromBuilding(building);
        const points = extractPointsFromBuilding(building);
        const { capRate, hasPositiveYield } = extractPositiveYieldState(building);
        const rawFloors = Number(
          building.above_ground_floors ??
            building.floors ??
            building.layers?.building_register?.above_ground_floors ??
            0,
        );

        extracted = {
          region,
          use,
          posture,
          gfaPyung,
          landAreaPyung,
          priceBand,
          points,
          provenanceSource: 'public',
          capRate,
          hasPositiveYield,
          ...(Number.isFinite(rawFloors) && rawFloors > 0 ? { floorCount: rawFloors } : {}),
        };
      } else {
        const sourceCard4 = (quickRec?.card4 ?? existingWsCard4)!;
        const joinedQuick = (sourceCard4.points ?? []).join(' ');
        const quickYieldMatch = joinedQuick.match(/(\d+(?:\.\d+)?)\s*%/);
        const quickCapRate = quickYieldMatch ? parseFloat(quickYieldMatch[1]) : null;
        const quickHasPositiveYield =
          quickCapRate !== null && quickCapRate > 0 && !ZERO_OR_UNGROUNDED_YIELD_RE.test(joinedQuick);

        extracted = {
          region: sourceCard4.region,
          use: sourceCard4.use,
          posture: sourceCard4.posture || (quickHasPositiveYield ? 'income' : 'owner_occupied'),
          area: sourceCard4.area,
          gfaPyung: sourceCard4.gfaPyung,
          landAreaPyung: sourceCard4.landAreaPyung,
          priceBand: sourceCard4.priceBand,
          points: sourceCard4.points,
          provenanceSource: 'public',
          capRate: quickCapRate,
          hasPositiveYield: quickHasPositiveYield,
        };
      }
    } else if (input.memo) {
      const parsed = parseMemoFast(input.memo);
      extracted = {
        ...parsed,
        provenanceSource: 'broker',
      };
    } else {
      return NextResponse.json(
        { error: 'Either buildingId or memo must be provided' },
        { status: 400 },
      );
    }

    return NextResponse.json(buildDeterministicFastFillResponse(extracted));
  } catch (err: unknown) {
    const errMeta = err as { name?: string; message?: string } | null;
    const errMessage = err instanceof Error ? err.message : String(errMeta?.message || '');
    if (
      extracted &&
      (err instanceof LLMMockNotAllowedError || errMeta?.name === 'LLMMockNotAllowedError')
    ) {
      log.warn('[fast-fill] LLMMockNotAllowedError fallback to deterministic template:', errMessage);
      return NextResponse.json({
        ...buildDeterministicFastFillResponse(extracted),
        source: 'deterministic_fallback',
      });
    }
    log.error('Fast-fill failed:', err);
    return NextResponse.json({ error: errMessage || 'Fast-fill failed' }, { status: 400 });
  }
}
