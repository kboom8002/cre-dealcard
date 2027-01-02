/**
 * @file location-facts-builder.ts
 * @description R5: Basic IM 입지 및 교통 슬라이드(Slide 3) 우측 팩트 테이블 + 입지 요약 콜아웃 자동 합성기
 *
 * 중개인 수기 텍스트(`broker_extras.location_note`)에 의존하지 않고,
 * 카카오 로컬 POI / 랜드마크 후보 풀 / V-World 토지특성·건축물대장 원천 데이터로부터
 * 5행 구조화 테이블(소재지 · 대중교통 · 도로·접근성 · 배후·상권 · 주요시설)과
 * 하단 `입지 요약` 콜아웃을 결정론적으로 생성합니다.
 */

import {
  mergeSubwayLinesFromSpots,
  walkMinutesOf,
  type MergedSubwayStation,
} from './location-poi-selector';
import {
  computeLandPriceRateStats,
  getRegionalLandPriceRateSeries,
} from '@/lib/external/rone-api';
import {
  computeDisplayedLandPriceMetrics,
  fmtSignedPct,
} from '../land-price-metrics';

export interface BuildBasicLocationRightParams {
  ssot?: any;
  building?: any;
  externalPoi?: any;
  landmarkPool?: any;
  landUsePlan?: any;
  buildingRegister?: any;
  locationFacts?: any;
  landPriceHistory?: {
    cagrPct?: number | null;
    source?: string | null;
    history?: Array<{ year?: string; pricePerSqm?: number }>;
  } | null;
  apartmentHouseholds?: {
    totalHouseholds?: number;
    complexCount?: number;
    topComplexes?: Array<{ name: string; households: number; distanceM?: number }>;
  } | null;
  brokerExtras?: any;
  twoLineAddress?: string;
  existingRight?: any;
  hasPoiQueried?: boolean;
  fallbackTransportText?: string;
}

export type LocationGradeLevel = '우수' | '양호' | '보통' | '보완 필요' | '확인 필요';
export type LocationGradeKey = 'walk' | 'transit' | 'commercial' | 'amenity';

export interface LocationGradeItem {
  key: LocationGradeKey;
  label: string;
  grade: LocationGradeLevel;
  basis: string;
  isManual?: boolean;
}

const VALID_LOCATION_GRADE_LEVELS = new Set<LocationGradeLevel>(['우수', '양호', '보통', '보완 필요', '확인 필요']);

export function computeLocationFourGrades(params: {
  mergedStations: MergedSubwayStation[];
  roadSummaryShort?: string | null;
  arterialSummary?: string | null;
  icSpotName?: string | null;
  foodCount?: number;
  cafeCount?: number;
  convCount?: number;
  aptHouseholds?: number;
  facilityLabels?: string[];
  address?: string | null;
  pnu?: string | null;
  sigunguCode?: string | null;
  landPriceHistory?: {
    cagrPct?: number | null;
    source?: string | null;
    history?: Array<{ year?: string; pricePerSqm?: number }>;
  } | null;
  manualOverrides?: Partial<Record<LocationGradeKey, LocationGradeLevel>> | null;
  hasPoiQueried?: boolean;
  fallbackTransportText?: string;
}): LocationGradeItem[] {
  const {
    mergedStations,
    roadSummaryShort,
    arterialSummary,
    icSpotName,
    foodCount = 0,
    cafeCount = 0,
    convCount = 0,
    aptHouseholds = 0,
    facilityLabels = [],
    address,
    pnu,
    sigunguCode,
    landPriceHistory,
    manualOverrides,
    hasPoiQueried = true,
    fallbackTransportText,
  } = params;

  const primarySt = mergedStations[0];
  let walkAuto: LocationGradeLevel = '보통';
  let walkBasis = '역세권 도보 접근';
  if (primarySt) {
    walkBasis = `${primarySt.baseName} 도보 ${primarySt.walkMinutes}분`;
    if (primarySt.walkMinutes <= 5) walkAuto = '우수';
    else if (primarySt.walkMinutes <= 10) walkAuto = '양호';
    else if (primarySt.walkMinutes <= 15) walkAuto = '보통';
    else walkAuto = '보완 필요';
  } else {
    const fallbackMatch = String(fallbackTransportText || '').match(
      /([가-힣0-9]+역)[^\n]{0,24}?도보\s*(\d{1,2})\s*분/,
    );
    if (fallbackMatch) {
      const stName = fallbackMatch[1];
      const walkMin = Number(fallbackMatch[2]);
      walkBasis = `${stName} 도보 ${walkMin}분`;
      if (walkMin <= 5) walkAuto = '우수';
      else if (walkMin <= 10) walkAuto = '양호';
      else if (walkMin <= 15) walkAuto = '보통';
      else walkAuto = '보완 필요';
    } else if (!hasPoiQueried) {
      walkAuto = '확인 필요';
      walkBasis = '역세권 거리 확인 중';
    } else {
      walkAuto = '보완 필요';
      walkBasis = '버스 정류장 도보 이용';
    }
  }

  let transitAuto: LocationGradeLevel = '보통';
  const sameBaseLines = primarySt
    ? Array.from(
        new Set(
          mergedStations
            .filter((s) => s.baseName === primarySt.baseName)
            .flatMap((s) => s.lines),
        ),
      )
    : [];
  const lineCount = sameBaseLines.length;
  const walkableStations = mergedStations.filter((s) =>
    Number.isFinite(s.distanceM) && s.distanceM > 0 ? s.distanceM <= 1000 : s.walkMinutes <= 12,
  );
  const roadSafeRaw = String(roadSummaryShort || '');
  const roadSafeDisplay = roadSafeRaw
    .replace(/세로한면\s*\(\s*가\s*\)/g, '폭 8m 미만 소로(세로한면)')
    .replace(/세로한면\s*·\s*가/g, '폭 8m 미만 소로(세로한면)')
    .replace(/\(([^)]+)\)/g, ' · $1')
    .replace(/\s+·\s+/g, ' · ')
    .trim();
  const transitParts = [
    lineCount >= 2
      ? `${lineCount}개 노선 환승역`
      : walkableStations.length >= 2
        ? `${walkableStations.length}개 역세권`
        : '',
    roadSafeDisplay,
    arterialSummary ? arterialSummary.replace(/\s*진입\s*용이$/, '') : icSpotName || '',
  ].filter(Boolean);
  const transitBasis = transitParts.slice(0, 2).join(' · ') || '도로·교통 여건 현장 확인';
  const roadSafe = roadSafeRaw;
  const widthMatch = roadSafe.match(/(\d+(?:\.\d+)?)\s*m/i);
  const roadWidthM = widthMatch ? Number(widthMatch[1]) : 0;
  const isNarrowRoad = /(?:세로한면|소로한면|맹지)/.test(roadSafe);
  const hasHighGradeRoad =
    roadWidthM >= 20 || /각지|양면|왕복\s*[4-9]차선|대로변/.test(roadSafe);
  if (transitParts.length === 0 && !primarySt) {
    // ChatGPT T2-07 & Claude T2-01: Do not emit ungrounded "간선도로·버스 연계 보통(●●○○)" when zero transit/road facts exist.
    transitAuto = '확인 필요';
  } else if (isNarrowRoad && !hasHighGradeRoad) {
    // 좁은 소로·세로한면 접면 필지는 복수 역세권이라도 도로·광역망 등급을 '우수'로 과대 평가하지 않음
    transitAuto = lineCount >= 2 || walkableStations.length >= 2 ? '양호' : '보통';
  } else if (
    (lineCount >= 2 && (arterialSummary || icSpotName || roadSummaryShort)) ||
    walkableStations.length >= 2 ||
    hasHighGradeRoad
  ) {
    transitAuto = '우수';
  } else if (roadWidthM >= 12 || primarySt || roadSummaryShort || arterialSummary) {
    transitAuto = '양호';
  }

  const commercialPoiCount = foodCount + cafeCount + convCount;
  const safeAptHouseholds = aptHouseholds >= 100 ? aptHouseholds : 0;
  let commercialAuto: LocationGradeLevel = '보통';
  const commercialParts = [
    commercialPoiCount > 0 ? `주변 상가 ${commercialPoiCount.toLocaleString('ko-KR')}곳` : '',
    safeAptHouseholds > 0 ? `${safeAptHouseholds.toLocaleString('ko-KR')}세대 배후` : '',
  ].filter(Boolean);
  const commercialBasis =
    commercialParts.slice(0, 2).join(' · ') || '반경 500m 상권·배후 현장 실사 대상';
  if (commercialPoiCount >= 120 || safeAptHouseholds >= 2500) commercialAuto = '우수';
  else if (commercialPoiCount >= 35 || safeAptHouseholds >= 800) commercialAuto = '양호';
  else if (commercialPoiCount > 0 || safeAptHouseholds > 0) commercialAuto = '보통';
  else commercialAuto = '확인 필요';

  // 4번째 축: 권역 지가·시장 시그널 (한국부동산원 R-ONE 지가변동률 → V-World 개별공시지가 CAGR → 미조회 보수적 안내)
  let marketAuto: LocationGradeLevel = '보통';
  let marketBasis = '권역 공시지가·실거래 현장 대조 대상';
  const roneSeries =
    pnu || sigunguCode || address
      ? getRegionalLandPriceRateSeries({
          pnu: pnu || undefined,
          sigunguCode: sigunguCode || undefined,
          address: address || undefined,
        })
      : null;
  const lphMetrics = computeDisplayedLandPriceMetrics(landPriceHistory, { maxYears: 10 });
  const cagrVal = lphMetrics.fullSpanCagrPct;

  if (roneSeries && Array.isArray(roneSeries.points) && roneSeries.points.length >= 2) {
    const last5 = roneSeries.points.slice(-5);
    const stats = computeLandPriceRateStats(last5);
    const rate = stats.geometricMeanPct;
    const shortRegion = roneSeries.regionName.replace(/^서울(?:특별시)?\s+/, '');
    const firstPeriod = String(last5[0]?.year ?? '').trim();
    const lastPeriod = String(last5[last5.length - 1]?.year ?? '').trim();
    const periodHint =
      firstPeriod && lastPeriod
        ? `${firstPeriod}~${lastPeriod} 한국부동산원`
        : '한국부동산원 최근 5년';
    marketBasis = `${shortRegion} 지가 연 ${fmtSignedPct(rate, 2)} (${periodHint})`;
    // ChatGPT P03 Audit F-20: 각주 기준(우수: 연 +4.0% 이상)과 등급 임계값을 단일 기준으로 통일
    if (rate >= 4.0) marketAuto = '우수';
    else if (rate >= 2.0) marketAuto = '양호';
    else if (rate >= 0) marketAuto = '보통';
    else marketAuto = '보완 필요';
  } else if (cagrVal !== null) {
    const spanYrs =
      lphMetrics.spanYears > 0
        ? lphMetrics.spanYears
        : Array.isArray(landPriceHistory?.history) && landPriceHistory!.history!.length >= 2
          ? Math.max(1, landPriceHistory!.history!.length - 1)
          : 0;
    const yrs = spanYrs > 0 ? `${spanYrs}년 ` : '';
    const recent5Clause =
      lphMetrics.displayedPoints.length >= 7 &&
      lphMetrics.recent5CagrPct !== null &&
      lphMetrics.recent5CagrPct < 0 &&
      cagrVal >= 0
        ? ` (최근 5년 ${fmtSignedPct(lphMetrics.recent5CagrPct, 1)})`
        : '';
    if (landPriceHistory?.source === 'synthetic_sample') {
      marketBasis = `공시지가 예시 ${yrs}연 ${fmtSignedPct(cagrVal, 1)} (가상 · 조회 전)`;
      marketAuto = '확인 필요';
    } else {
      marketBasis = `개별공시지가 ${yrs}연 ${fmtSignedPct(cagrVal, 1)}${recent5Clause}`;
      const effectiveGradeRate =
        lphMetrics.recent5CagrPct !== null && lphMetrics.recent5CagrPct < 0
          ? Math.min(cagrVal, 1.0)
          : cagrVal;
      if (effectiveGradeRate >= 4.0) marketAuto = '우수';
      else if (effectiveGradeRate >= 2.0) marketAuto = '양호';
      else if (effectiveGradeRate >= 0) marketAuto = '보통';
      else marketAuto = '보완 필요';
    }
  } else {
    marketBasis = '권역 공시지가·실거래 현장 대조 대상';
    marketAuto = '확인 필요';
  }

  const defs: Array<{ key: LocationGradeKey; label: string; autoGrade: LocationGradeLevel; basis: string }> = [
    { key: 'walk', label: '역세권 · 도보', autoGrade: walkAuto, basis: walkBasis },
    { key: 'transit', label: '도로 · 광역망', autoGrade: transitAuto, basis: transitBasis },
    { key: 'commercial', label: '배후 · 상권수요', autoGrade: commercialAuto, basis: commercialBasis },
    { key: 'amenity', label: '권역 지가 · 시장', autoGrade: marketAuto, basis: marketBasis },
  ];

  return defs.map((d) => {
    const manual = manualOverrides?.[d.key];
    const hasManual = Boolean(manual && VALID_LOCATION_GRADE_LEVELS.has(manual));
    return {
      key: d.key,
      label: d.label,
      grade: hasManual ? manual! : d.autoGrade,
      basis: d.basis,
      ...(hasManual ? { isManual: true } : {}),
    };
  });
}

export interface BasicLocationRightResult {
  sub: string;
  rows: Array<[string, string]>;
  callout?: {
    kind: 'info';
    title: string;
    body: string;
  };
  source: string;
  warnings: string[];
  mergedStations: MergedSubwayStation[];
  locationGrades: LocationGradeItem[];
}

function cleanRoadNameFromAddress(address?: string | null): string | null {
  const raw = String(address || '').trim();
  if (!raw) return null;
  const firstLine = raw.split('\n')[0] || raw;
  const match = firstLine.match(/([가-힣0-9]+(?:대로|로|길))(?=\s|$|\d|,|\))/);
  return match ? match[1] : null;
}

const MAJOR_ARTERIAL_ROADS = [
  '올림픽대로',
  '국회대로',
  '강변북로',
  '서부간선도로',
  '동부간선도로',
  '내부순환로',
  '남부순환로',
  '북부간선도로',
  '경부고속도로',
  '수도권제1순환고속도로',
  '노들로',
  '경인로',
  '공항대로',
  '강남대로',
  '테헤란로',
  '영동대로',
  '도산대로',
  '논현로',
  '언주로',
  '봉은사로',
  '송파대로',
  '천호대로',
  '동작대로',
  '반포대로',
  '서초대로',
  '한강대로',
  '마포대로',
  '양화로',
  '여의대로',
  '시흥대로',
  '양화대교',
  '성산대교',
  '서강대교',
  '마포대교',
  '한남대교',
  '성수대교',
  '영동대교',
  '잠실대교',
];

function extractArterialRoads(
  frontingRoadName: string | null,
  brokerNote?: string | null,
  spots: any[] = [],
): string[] {
  const textPool = [
    String(brokerNote || ''),
    ...spots
      .filter((s) => s && Number(s.distanceM) > 0 && Number(s.distanceM) <= 800)
      .map((s) => String(s.name || '')),
  ].join(' ');

  const found: string[] = [];
  for (const road of MAJOR_ARTERIAL_ROADS) {
    if (frontingRoadName && road === frontingRoadName) continue;
    if (textPool.includes(road) && !found.includes(road)) {
      found.push(road);
      if (found.length >= 2) break;
    }
  }
  return found;
}

function formatRoadAccessRow(
  address?: string | null,
  roadSideRaw?: string | null,
  spots: any[] = [],
  brokerNote?: string | null,
): { rowText: string; roadSummaryShort: string; icSpotName?: string; arterialSummary?: string } {
  const roadName = cleanRoadNameFromAddress(address);
  const roadSide =
    roadSideRaw &&
    !['-', '지정되지않음', '미지정', '확인 필요', 'N/A'].includes(String(roadSideRaw).trim())
      ? String(roadSideRaw).trim()
      : null;

  let roadPart = '';
  let roadSummaryShort = '';

  if (roadName && roadSide) {
    if (/^광대/.test(roadSide)) {
      roadPart = `${roadName}(대로변·${roadSide}) 접면`;
      roadSummaryShort = `${roadName}(대로변·${roadSide})`;
    } else if (/^중로/.test(roadSide)) {
      const midLabel = roadSide === '중로각지' ? '중로에 접한 각지' : roadSide;
      roadPart = `${roadName}(${midLabel}) 접면`;
      roadSummaryShort = `${roadName}(${midLabel})`;
    } else if (/^(소로|세로)/.test(roadSide)) {
      roadPart = `${roadName}(이면·${roadSide}) 접면`;
      roadSummaryShort = `${roadName}(${roadSide})`;
    } else {
      roadPart = `${roadName}(${roadSide}) 접면`;
      roadSummaryShort = `${roadName}(${roadSide})`;
    }
  } else if (roadName) {
    const kind = roadName.endsWith('대로')
      ? '광역대로'
      : roadName.endsWith('로')
        ? '간선도로'
        : '생활도로';
    roadPart = `${roadName}(${kind}) 접면`;
    roadSummaryShort = roadName;
  } else if (roadSide) {
    if (/^광대/.test(roadSide)) {
      roadPart = `대로변(${roadSide}) 접면`;
      roadSummaryShort = `대로변(${roadSide})`;
    } else if (roadSide === '중로각지') {
      roadPart = '중로에 접한 각지 접면';
      roadSummaryShort = '중로에 접한 각지';
    } else {
      roadPart = `${roadSide} 접면`;
      roadSummaryShort = roadSide;
    }
  }

  // 최근접 IC / JC / 나들목 탐색 (보행 진출입로·고가차도진입로·주차장 제외)
  const icCandidates = spots
    .filter((s) => {
      if (!s || typeof s !== 'object') return false;
      const name = String(s.name || '').trim();
      const cn = String(s.categoryName || '');
      const cat = String(s.category || '');
      const dist = Number(s.distanceM);
      if (!Number.isFinite(dist) || dist <= 0 || dist > 3000) return false;
      if (
        /(진출입로|진입로|진출로|출입구|고가차도|지하차도|터널|교차로|사거리|삼거리|오거리|로터리|육교|계단|주차장|공원|휴게소|주유소|충전소)/.test(
          name,
        )
      ) {
        return false;
      }
      return (
        cat === 'road' ||
        /도로시설/.test(cn) ||
        /(IC|JC|나들목|톨게이트|분기점)$/.test(name)
      );
    })
    .sort((a, b) => Number(a.distanceM) - Number(b.distanceM));

  let icPart = '';
  let icSpotName: string | undefined;
  if (icCandidates.length > 0) {
    const ic = icCandidates[0];
    const dist = Math.round(Number(ic.distanceM));
    icSpotName = String(ic.name).trim();
    const distStr =
      dist >= 500 ? `약 ${(dist / 1000).toFixed(1)}km` : `약 ${dist}m`;
    icPart = `${icSpotName} ${distStr}`;
  }

  const arterials = extractArterialRoads(roadName, brokerNote, spots);
  const arterialSummary =
    arterials.length > 0 ? `${arterials.join('·')} 진입 용이` : undefined;

  const rowText = [roadPart, arterialSummary, icPart].filter(Boolean).join(' · ');
  return { rowText, roadSummaryShort, icSpotName, arterialSummary };
}

function extractApartmentComplexNames(spots: any[]): string[] {
  const APT_BRAND_RE =
    /(아파트|래미안|아이파크|IPARK|자이|푸르지오|아크로|힐스테이트|롯데캐슬|더샵|e편한세상|더힐|센트레빌|위브|스위첸|해모로|데시앙|벽산블루밍|한양수자인|호반써밋|꿈에그린|포레나)/i;
  const APT_NOISE_RE =
    /(상가|유치원|어린이집|노인정|경로당|관리사무소|관리실|주차장|정문|후문|북문|남문|동문|서문|입구|출입구|공인중개|부동산|세탁|택배|경비실|상점가|마트|약국|의원|치과|한의원|학원|교습소|빌라|오피스텔)/;

  const sorted = spots
    .filter((s) => {
      if (!s || typeof s !== 'object') return false;
      const dist = Number(s.distanceM);
      return Number.isFinite(dist) && dist > 0 && dist <= 1000;
    })
    .sort((a, b) => Number(a.distanceM) - Number(b.distanceM));

  const result: string[] = [];
  const seen = new Set<string>();

  for (const s of sorted) {
    const rawName = String(s.name || '').trim();
    if (!rawName || !APT_BRAND_RE.test(rawName)) continue;

    // "당산삼성래미안4차아파트 425동" → "당산삼성래미안4차"
    let cleaned = rawName
      .replace(/\s+\d+동.*$/, '')
      .replace(/\s+[A-Z]동.*$/i, '')
      .replace(/\s*(정문|후문|입구|상가동|상가|관리동)$/, '')
      .trim();

    if (!cleaned || APT_NOISE_RE.test(cleaned)) continue;

    // 너무 일반적인 이름("현대아파트", "삼성아파트" 등 4자 이하)보다는 고유 단지명 선호, 단 아파트 접미사는 간결화
    const display =
      cleaned.length > 6 && cleaned.endsWith('아파트')
        ? cleaned.replace(/아파트$/, '')
        : cleaned;

    const normKey = display.replace(/\s+/g, '');
    if (!normKey || seen.has(normKey)) continue;
    seen.add(normKey);
    result.push(display);
    if (result.length >= 2) break;
  }

  return result;
}

function selectMajorFacilityLabels(spots: any[]): string[] {
  const FACILITY_NOISE_RE =
    /(주차장|출입구|진출입로|입구|출구|모텔|오피스텔|빌라|아파트|래미안|아이파크|자이|푸르지오|힐스테이트|롯데캐슬|인터넷쇼핑몰|통신판매|중고차|밧데리|배터리|타이어|카센터|공업사|정비|세차|철물|건재|열쇠|축산|편의점|약국|의원|치과|한의원|내과|피부과|안과|소아과|성형외과|클리닉|동물병원|노인정|경로당|어린이집|유치원|공인중개|부동산|세탁|카페|커피|스타벅스|투썸|이디야|메가MGC|음식점|식당|베이커리|주유소|충전소|우체통|ATM|무인|사업부|본부|지사|지점|영업소|콜센터|경제지주|사무국)/i;

  const candidates = spots.filter((s) => {
    if (!s || typeof s !== 'object') return false;
    const name = String(s.name || '').trim();
    const cn = String(s.categoryName || '');
    const cat = String(s.category || '').toLowerCase();
    const dist = Number(s.distanceM);
    const hasWalkFallback = dist === 0 && Number(s.walkMinutes) > 0;
    if (!name || !Number.isFinite(dist) || (!hasWalkFallback && (dist <= 15 || dist > 1500))) return false;
    if (cat === 'subway' || /지하철,전철/.test(cn)) return false;
    if (cat === 'road' || /도로시설/.test(cn) || /(IC|JC|나들목|톨게이트)$/.test(name)) return false;
    if (
      FACILITY_NOISE_RE.test(name) ||
      /(음식점|카페|통신판매|인터넷쇼핑몰|중개|주거시설|자동차)/.test(cn) ||
      /(?:가발|안경|속옷|침구|이불|가구|타이어|중고차|열쇠|축산|수산|과일|청과|꽃|철물|공구|조명|전기|자재|문구|완구|장난감|애견|반려|골프|등산|낚시|자전거|오토바이|컴퓨터|핸드폰|휴대폰|카메라|시계|귀금속|보석|떡|반찬|식자재|주류|와인|화장품|건강식품|한복|정장|구두|신발|가방)백화점/.test(
        name,
      )
    ) {
      return false;
    }
    return true;
  });

  function facilityPriority(s: any): number {
    const name = String(s.name || '').trim();
    const cn = String(s.categoryName || '');
    const cat = String(s.category || '').toLowerCase();
    const isRealDept =
      /가정,생활\s*>\s*백화점(?:\s|$|>)/.test(cn) ||
      /(?:신세계|롯데|현대|갤러리아|AK플라자|NC|뉴코아|더현대|세이|동아|그랜드|행복한|마리오|태평|디큐브)[^,]*백화점/i.test(
        name,
      );
    if (
      isRealDept ||
      /(롯데마트|이마트(?!24|에브리데이)|홈플러스(?!익스프레스)|코스트코|타임스퀘어|스타필드|롯데아울렛|현대아울렛|신세계아울렛|프리미엄아울렛|패션아울렛|뉴코아아울렛|마리오아울렛|모다아울렛|W몰|대형마트)/.test(
        name,
      ) ||
      /(대형마트|복합쇼핑몰)/.test(cn)
    ) {
      return 100;
    }
    if (
      /(구청|시청|군청|도청|법원|검찰청|세무서|경찰서|우체국|국회의사당)/.test(name) &&
      !/(민원실|별관|부속|파출소|지구대)/.test(name)
    ) {
      return 90;
    }
    if (/(종합병원|대학병원|성모병원|세브란스|아산병원|삼성서울병원|의료원)/.test(name)) {
      return 85;
    }
    if (/(한강공원|선유도공원|생태공원|시민공원|숲공원|여의도공원)/.test(name)) {
      return 80;
    }
    if (cat === 'shopping' || cat === 'public' || cat === 'hospital') {
      return 60;
    }
    return 40;
  }

  candidates.sort((a, b) => {
    const pa = facilityPriority(a);
    const pb = facilityPriority(b);
    if (pa !== pb) return pb - pa;
    return Number(a.distanceM) - Number(b.distanceM);
  });

  const picked: string[] = [];
  const seenFamily = new Set<string>();

  for (const c of candidates) {
    const name = String(c.name || '').trim();
    const familyKey = name.split(/\s+/)[0].slice(0, 5);
    if (seenFamily.has(familyKey)) continue;
    seenFamily.add(familyKey);

    const rawDist = Number(c.distanceM);
    const dist = Number.isFinite(rawDist) ? Math.round(rawDist) : 0;
    const explicitWalk = Number(c.walkMinutes ?? 0);
    const walkMin = dist > 0 ? walkMinutesOf(dist) : Math.max(1, Math.round(explicitWalk));
    const label =
      dist <= 0
        ? (explicitWalk > 0 ? `${name} 도보 ${walkMin}분 이내` : name)
        : dist <= 1200
          ? `${name} 도보 ${walkMin}분 (약 ${dist}m)`
          : `${name} (약 ${(dist / 1000).toFixed(1)}km)`;
    picked.push(label);
    if (picked.length >= 2) break;
  }

  return picked;
}

/**
 * Basic IM Slide 3 (입지 및 교통) 우측 테이블 행과 하단 입지 요약 콜아웃을 생성합니다.
 */
export function buildBasicLocationRightData(
  params: BuildBasicLocationRightParams,
): BasicLocationRightResult {
  const {
    ssot = {},
    building = {},
    externalPoi = {},
    landmarkPool = null,
    landUsePlan = null,
    buildingRegister = null,
    locationFacts = null,
    landPriceHistory = null,
    apartmentHouseholds = null,
    brokerExtras = null,
    twoLineAddress,
    hasPoiQueried,
    fallbackTransportText,
  } = params;

  const warnings: string[] = [];
  const rawBrokerNote = String(brokerExtras?.location_note || '').trim();

  const keySpots: any[] = Array.isArray(externalPoi?.keySpots) ? externalPoi.keySpots : [];
  const candidateSpots: any[] = Array.isArray(externalPoi?.candidateSpots)
    ? externalPoi.candidateSpots
    : [];
  const poolCandidates: any[] = Array.isArray(landmarkPool?.candidates)
    ? landmarkPool.candidates
    : [];
  const allSpots = [...keySpots, ...candidateSpots, ...poolCandidates];

  // 1) 소재지
  const roadAddress = String(ssot?.address || building?.address || '').trim();
  const jibunAddress = String(
    landUsePlan?.jibunAddress ||
      buildingRegister?.platPlc ||
      ssot?.jibun_address ||
      building?.jibun_address ||
      '',
  ).trim();

  let locationVal = '';
  if (twoLineAddress && twoLineAddress.trim()) {
    locationVal = twoLineAddress.trim();
  } else if (roadAddress && jibunAddress && roadAddress !== jibunAddress) {
    const shortJibun = jibunAddress.replace(/^(서울특별시|서울|경기도|인천광역시|부산광역시)\s+\S+[구군시]\s+/, '');
    locationVal = `${roadAddress} (${shortJibun})`;
  } else {
    locationVal = roadAddress || jibunAddress;
  }

  // 2) 대중교통 (다중 호선 병합)
  const mergedStations = mergeSubwayLinesFromSpots(
    externalPoi?.nearestStation,
    keySpots,
    candidateSpots,
    poolCandidates,
  );

  let transitVal = '';
  const memoWalkNote = String(
    ssot?.station_walk_note ||
      brokerExtras?.location_note ||
      (building as any)?.transportNote ||
      '',
  ).trim();
  // Claude T2-08 (R10): Support both "역삼역 도보 5분" AND "역삼역 320m, 도보 약 6분 (중개사 제공)"
  const memoWalkMatch = memoWalkNote.match(
    /([가-힣0-9]+역)(?:\s*([\d,]+)\s*m)?[^.\n]{0,12}?도보\s*(?:약\s*)?(\d{1,2})\s*분/,
  );
  const memoDistOnlyMatch = !memoWalkMatch
    ? memoWalkNote.match(/([가-힣0-9]+역)\s*(?:약\s*)?(\d{2,4})\s*m/i)
    : null;
  const memoStName = String(
    ssot?.station_name || memoWalkMatch?.[1] || memoDistOnlyMatch?.[1] || '',
  ).trim();
  const memoStDistM = Number(
    memoWalkMatch?.[2]?.replace(/,/g, '') || memoDistOnlyMatch?.[2] || 0,
  );
  const memoStMin = Number(
    ssot?.station_walk_min ||
      memoWalkMatch?.[3] ||
      (memoStDistM > 0 ? Math.max(1, Math.ceil((memoStDistM * 1.3) / 80)) : 0),
  );
  if (mergedStations.length > 0) {
    const primary = mergedStations[0];
    const isSameMemoStation =
      Boolean(memoStName && memoStMin > 0) &&
      primary.baseName.replace(/역$/, '') === memoStName.replace(/역$/, '');
    // P01 F-23: 지도 범례(walkMinutesOf(distanceM))와 우측 표 도보 시간을 단일 산식으로 통일한다.
    // 실측 좌표 거리(distanceM > 0)가 있으면 메모 도보 분으로 덮어쓰지 않고, 거리 미상일 때만 메모를 사용한다.
    if (isSameMemoStation && !(primary.distanceM > 0)) {
      primary.walkMinutes = memoStMin;
      const lineTag = primary.lines.length > 0 ? `(${primary.lines.join('·')})` : '';
      primary.formattedLabel = `${primary.baseName}${lineTag} 도보 ${memoStMin}분`;
    }
    const parts = [primary.formattedLabel];
    if (mergedStations.length >= 2) {
      const secondary = mergedStations[1];
      if (secondary.distanceM > 0 && secondary.distanceM <= 1200) {
        parts.push(secondary.formattedLabel);
      }
    }
    transitVal = parts.join(' · ');
  } else if (memoStName && memoStMin > 0) {
    transitVal =
      memoStDistM > 0
        ? `${memoStName} ${memoStDistM.toLocaleString('ko-KR')}m, 도보 약 ${memoStMin}분 (중개사 제공)`
        : `${memoStName} 도보 약 ${memoStMin}분 (중개사 제공)`;
  }

  // 3) 도로·접근성 (ChatGPT T2-05 R10: Preserve explicit broker memo road widths/class like '12m·6m 도로(중로각지)' ahead of conflicting ledger '광대세각')
  const memoRoadNote = String(
    (brokerExtras as any)?.road_contact_note ||
      (ssot as any)?.memo_road_contact_note ||
      (building as any)?.memoRoadContactNote ||
      '',
  ).trim();
  const rawLedgerRoadSide =
    landUsePlan?.roadAccess ||
    landUsePlan?.roadSide ||
    ssot?.road_condition ||
    ssot?.road_side ||
    building?.road_condition ||
    null;
  const hasMemoVsLedgerRoadConflict =
    Boolean(memoRoadNote) &&
    Boolean(rawLedgerRoadSide) &&
    /중로|소로|\d+m/.test(memoRoadNote) &&
    /^광대/.test(String(rawLedgerRoadSide).trim());
  const roadSideRaw = hasMemoVsLedgerRoadConflict
    ? `${memoRoadNote} (중개사 제공 · 공부상 ${String(rawLedgerRoadSide).trim()} 대조 필요)`
    : memoRoadNote && !rawLedgerRoadSide
      ? memoRoadNote
      : rawLedgerRoadSide;
  const {
    rowText: roadAccessVal,
    roadSummaryShort,
    icSpotName,
    arterialSummary,
  } = formatRoadAccessRow(
    roadAddress || twoLineAddress,
    roadSideRaw,
    allSpots,
    rawBrokerNote,
  );

  // 4) 배후·상권 (모호한 "${area} 주요 상업·업무 권역" 문구 절대 금지)
  const catchmentParts: string[] = [];
  const rawPoiApt = externalPoi?.apartmentHouseholds;
  const aptHouseholds = Number(
    locationFacts?.apartments?.households ??
      apartmentHouseholds?.totalHouseholds ??
      (typeof rawPoiApt === 'number' ? rawPoiApt : rawPoiApt?.totalHouseholds) ??
      0,
  );
  const aptComplexes = Number(
    locationFacts?.apartments?.complexes ??
      apartmentHouseholds?.complexCount ??
      externalPoi?.apartmentComplexCount ??
      (typeof rawPoiApt === 'object' ? rawPoiApt?.complexCount : 0) ??
      0,
  );
  const topComplexes: Array<{ name: string; households: number }> = Array.isArray(
    apartmentHouseholds?.topComplexes,
  )
    ? apartmentHouseholds.topComplexes
    : Array.isArray(externalPoi?.apartmentTopComplexes)
      ? externalPoi.apartmentTopComplexes
      : Array.isArray(locationFacts?.apartments?.topComplexes)
        ? locationFacts.apartments.topComplexes
        : [];
  const aptNames = extractApartmentComplexNames(allSpots);

  const leadComplex = topComplexes.find(
    (c) => c && c.name && !c.name.endsWith('공동주택') && Number(c.households) > 0,
  );
  const leadComplexLabel = leadComplex
    ? `${leadComplex.name.replace(/\s+/g, '')}(${Number(leadComplex.households).toLocaleString('ko-KR')}세대)`
    : '';

  const hasTrustworthyAptCatchment =
    aptHouseholds >= 100 && (aptComplexes !== 1 || aptHouseholds >= 150);
  if (hasTrustworthyAptCatchment) {
    const complexTag = aptComplexes > 0 ? ` (${aptComplexes}개 단지)` : '';
    const leadPrefix = leadComplexLabel
      ? aptComplexes === 1
        ? `${leadComplexLabel} `
        : `${leadComplexLabel} 등 `
      : '';
    catchmentParts.push(
      `${leadPrefix}반경 1km 아파트 ${aptHouseholds.toLocaleString('ko-KR')}세대${complexTag}`,
    );
  } else if (aptHouseholds === 0 && aptNames.length > 0) {
    catchmentParts.push(`${aptNames.join('·')} 등 주거단지 인접`);
  }

  const poiCounts = externalPoi?.poiCounts || {};
  const foodCount = Number(poiCounts.restaurant ?? poiCounts.food ?? 0);
  const cafeCount = Number(poiCounts.cafe ?? 0);
  const convCount = Number(poiCounts.convenience ?? 0);

  if (foodCount > 0 || cafeCount > 0 || convCount > 0) {
    const baseTokens: string[] = [];
    if (foodCount > 0) baseTokens.push(`음식점 ${foodCount.toLocaleString('ko-KR')}`);
    if (cafeCount > 0) baseTokens.push(`카페 ${cafeCount.toLocaleString('ko-KR')}`);
    const basePart = baseTokens.length > 0 ? `${baseTokens.join('·')}곳` : '';
    const convPart = convCount > 0 ? `편의점 ${convCount.toLocaleString('ko-KR')}곳` : '';
    const totalCommercial = foodCount + cafeCount + convCount;
    const totalSuffix = totalCommercial > 0 ? ` (총 ${totalCommercial.toLocaleString('ko-KR')}곳)` : '';
    const joinedCounts = [basePart, convPart].filter(Boolean).join(' · ') + totalSuffix;
    catchmentParts.push(`반경 500m ${joinedCounts}`);
  }

  const catchmentVal = catchmentParts.join(' · ');

  // 5) 주요시설
  const facilityLabels = selectMajorFacilityLabels(allSpots);
  const majorFacilityVal = facilityLabels.join(' · ');

  const rows: Array<[string, string]> = [];
  if (locationVal) rows.push(['소재지', locationVal]);
  if (transitVal) rows.push(['대중교통', transitVal]);
  if (roadAccessVal) rows.push(['도로·접근성', roadAccessVal]);
  if (catchmentVal) rows.push(['배후·상권', catchmentVal]);
  if (majorFacilityVal) rows.push(['주요시설', majorFacilityVal]);

  // 중개인 수기 location_note 교차 검증 (호선 누락/불일치 시 [LOC-MISMATCH] 경고)
  if (rawBrokerNote && mergedStations.length > 0) {
    const primary = mergedStations[0];
    if (rawBrokerNote.includes(primary.baseName) && primary.lines.length >= 2) {
      const mentionedLines = primary.lines.filter((l) =>
        rawBrokerNote.includes(l) || rawBrokerNote.includes(l.replace(/호선$/, '')),
      );
      if (mentionedLines.length > 0 && mentionedLines.length < primary.lines.length) {
        warnings.push(
          `[LOC-MISMATCH] location_note 내 ${primary.baseName} 호선 일부 누락 감지 (${mentionedLines.join(',')} vs 실측 ${primary.lines.join('·')})`,
        );
      }
    }
  }

  // 하단 입지 요약 콜아웃 자동 합성 (테이블 행과 동일 문장 반복 없이 핵심 수치 요약)
  const bulletLines: string[] = [];
  if (mergedStations.length > 0) {
    const p = mergedStations[0];
    const sec =
      mergedStations.length >= 2 && mergedStations[1].distanceM > 0 && mergedStations[1].distanceM <= 1200
        ? ` 및 ${mergedStations[1].formattedName} 도보권(${mergedStations[1].distanceM}m)`
        : '';
    const transferTag = p.lines.length >= 2 ? ' 환승 역세권' : ' 역세권';
    bulletLines.push(
      `• 철도 교통망: ${p.formattedName}${p.distanceM > 0 ? ` 도보 ${p.walkMinutes}분(${p.distanceM}m)` : p.walkMinutes > 0 ? ` 도보 ${p.walkMinutes}분 이내` : ''}${sec}${transferTag}`,
    );
  }

  const roadAndFacilityTokens: string[] = [];
  if (roadSummaryShort) {
    const cleanRoadShort = roadSummaryShort
      .replace(/세로한면\s*\(\s*가\s*\)/g, '폭 8m 미만 소로(세로한면)')
      .replace(/세로한면\s*·\s*가/g, '폭 8m 미만 소로(세로한면)');
    roadAndFacilityTokens.push(`${cleanRoadShort} 접면`);
  }
  if (arterialSummary) roadAndFacilityTokens.push(arterialSummary);
  else if (icSpotName) roadAndFacilityTokens.push(`${icSpotName} 차량 진출입 용이`);
  if (facilityLabels.length > 0) {
    const topFacilityName = facilityLabels[0].replace(/\s+도보.*$/, '').replace(/\s+\(약.*$/, '');
    roadAndFacilityTokens.push(`${topFacilityName} 등 생활편의 인접`);
  }
  if (roadAndFacilityTokens.length > 0) {
    bulletLines.push(`• 가로·편의성: ${roadAndFacilityTokens.join(', ')}`);
  }

  if (hasTrustworthyAptCatchment || (aptHouseholds === 0 && aptNames.length > 0) || foodCount > 0) {
    const aptPart =
      hasTrustworthyAptCatchment
        ? `${leadComplexLabel ? (aptComplexes === 1 ? `${leadComplexLabel} ` : `${leadComplexLabel} 등 `) : ''}반경 1km ${aptHouseholds.toLocaleString('ko-KR')}세대 주거배후`
        : aptHouseholds === 0 && aptNames.length > 0
          ? `${aptNames.join('·')} 배후 주거수요`
          : '';
    const bizPart =
      foodCount > 0 || cafeCount > 0
        ? `음식점·카페 ${(foodCount + cafeCount).toLocaleString('ko-KR')}개소 상권 형성`
        : '';
    const combined = [aptPart, bizPart].filter(Boolean).join(' 및 ');
    if (combined) {
      bulletLines.push(`• 상권·배후지: ${combined}`);
    }
  }

  const callout =
    bulletLines.length > 0
      ? {
          kind: 'info' as const,
          title: '입지 요약',
          body: bulletLines.slice(0, 3).join('\n'),
        }
      : undefined;

  const resolvedPnu = String(
    ssot?.pnu ||
      building?.pnu ||
      buildingRegister?.mainPnu ||
      landUsePlan?.pnu ||
      '',
  ).trim();

  const locationGrades = computeLocationFourGrades({
    mergedStations,
    roadSummaryShort,
    arterialSummary,
    icSpotName,
    foodCount,
    cafeCount,
    convCount,
    aptHouseholds: hasTrustworthyAptCatchment ? aptHouseholds : 0,
    facilityLabels,
    address: roadAddress || jibunAddress || twoLineAddress || '',
    pnu: resolvedPnu || undefined,
    landPriceHistory: landPriceHistory ?? ssot?.landPriceHistory ?? null,
    manualOverrides: brokerExtras?.location_grades ?? null,
    hasPoiQueried: hasPoiQueried ?? (allSpots.length > 0 || Boolean(locationFacts)),
    fallbackTransportText:
      fallbackTransportText ||
      [ssot?.nearest_station, ssot?.subway, building?.subway, rawBrokerNote]
        .filter(Boolean)
        .join(' '),
  });

  return {
    sub: '입지 및 접근성 분석',
    rows,
    callout,
    source: '© 카카오맵 · V-World 국토교통부 공간정보',
    warnings,
    mergedStations,
    locationGrades,
  };
}
