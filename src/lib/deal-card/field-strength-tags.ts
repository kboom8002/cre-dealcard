/**
 * @file src/lib/deal-card/field-strength-tags.ts
 * @description 딜카드 현장 장점 원클릭 추천 태그칩 + 매물 3단 표준 제원 + 권역 평균 대비 수익률 팩트 비교 SSOT.
 *
 * - Q5-1/5-2: 숫자(수익률·면적)에 주관적 형용사 배제 + 외관·코너·올수리 등 현장 매력 태그 제공
 * - AQ2: 공통(금액·대지·용도지역) + 건물(연면적·층수·사용승인일) + 투자목적별 특화 3단 제원
 * - Note: BANNED_UI_TERMS 금지어 사용 절대 금지 (ux-lexicon-guard 준수)
 */
import type { DealCardPosture } from './card4-schema';

export interface FieldStrengthTag {
  id: string;
  label: string;
  axis: 'exterior' | 'location' | 'condition' | 'usage';
}

const COMMON_FIELD_TAGS: readonly FieldStrengthTag[] = [
  { id: 'ext_design', label: '전면 통창·석재 마감 외관', axis: 'exterior' },
  { id: 'loc_corner', label: '코너 접면 전 층 가시성 확보', axis: 'location' },
  { id: 'land_south', label: '정방형 남향 필지 설계 유리', axis: 'exterior' },
  { id: 'cond_remodel', label: '내외관 리모델링 수선비 절감', axis: 'condition' },
  { id: 'cond_elev', label: '승강기 운행 전 층 접근 편리', axis: 'condition' },
  { id: 'cond_parking', label: '자주식 주차 공간 확보 건물', axis: 'condition' },
] as const;

const POSTURE_FIELD_TAGS: Readonly<
  Record<DealCardPosture, readonly FieldStrengthTag[]>
> = {
  income: [
    { id: 'inc_subway', label: '역세권 도보권 상권 배후수요', axis: 'location' },
    { id: 'inc_1f_retail', label: '1층 근생 임차 운영 중', axis: 'usage' },
    { id: 'inc_full', label: '임대 안정적 월세 구조', axis: 'usage' },
    ...COMMON_FIELD_TAGS,
  ],
  owner_occupied: [
    { id: 'own_movein', label: '희망 층 명도·즉시 입주 협의', axis: 'usage' },
    { id: 'own_sign', label: '사옥 단독 명칭·간판 설치 가능', axis: 'exterior' },
    { id: 'own_road', label: '대로변 가시성·방문 동선 편리', axis: 'location' },
    ...COMMON_FIELD_TAGS,
  ],
  value_add: [
    { id: 'dev_road', label: '전면 도로폭 확보 차량 진출입', axis: 'location' },
    { id: 'dev_far', label: '잔여 용적률 활용 증축·신축', axis: 'usage' },
    { id: 'dev_evict', label: '전 층 명도 일정 협의 수월', axis: 'usage' },
    ...COMMON_FIELD_TAGS,
  ],
};

export function getFieldStrengthTagsForPosture(
  posture: DealCardPosture = 'income',
  memoText?: string | null,
  opts?: { elevatorCount?: number | null },
): readonly FieldStrengthTag[] {
  const base = POSTURE_FIELD_TAGS[posture] ?? POSTURE_FIELD_TAGS.income;
  const text = String(memoText ?? '').trim();
  const explicitNoElevator = opts?.elevatorCount === 0;
  if (!text && !explicitNoElevator) return base;
  const noElevator =
    explicitNoElevator ||
    /(?:승강기|엘리베이터|E\/V|EV)\s*(?:[:：]|\s|\()*?(?:0\s*대|없음|없다|미설치|무(?=\s|$|[,.)/·])|×|X)/i.test(
      text,
    );
  const noParking = /(?:주차|자주식)\s*[:：]?\s*(?:0\s*대|불가|없음|없다|미확보)/i.test(text);
  const hasVacancy = /공실/.test(text) && !/공실\s*(?:없|0|제로)/.test(text);
  const hasExteriorDesign = /통창|석재|커튼월|유리\s*외관/.test(text);
  const hasSouthLot = /남향|정방형/.test(text);
  const hasRemodel = /리모델링|올수리|대수선|신축급/.test(text);
  const hasCorner = /코너|각지|양면\s*도로/.test(text);
  const hasSubway = /(?:[가-힣0-9]{2,8}역|역세권|초역세권|도보\s*\d+\s*분)/.test(text);
  const hasElevator =
    !noElevator &&
    /(?:승강기|엘리베이터|엘베|E\/V|EV)\s*(?:[:：]?\s*(?:[1-9]\d*\s*대|있음|운행|설치|유))/i.test(
      text,
    );
  const hasParking =
    !noParking &&
    /(?:주차|자주식|기계식)\s*(?:[:：]?\s*)?(?:[1-9]\d*\s*대|가능|확보|있음)/i.test(text);
  const hasRoadWide = /(?:대로변|전면\s*도로|도로\s*(?:폭\s*)?\d+\s*m|\d+\s*m\s*도로)/i.test(text);
  const hasFarRoom = /용적률\s*(?:여유|잔여|미달|상향|완화|\d+\s*%)/.test(text);
  const hasDelayedOrUnagreedEvict =
    /잔금\s*후\s*\d+\s*개월|명도[^\n,.]{0,24}(?:미합의|합의(?:가|는|도)?\s*(?:아직\s*)?(?:안\s*(?:됨|됐|되었|된|끝)|전|미완료|불가)|미협의|협의(?:가|는|도)?\s*(?:아직\s*)?(?:안\s*(?:됨|됐|되었|된|끝)|전|미완료)|미확정|미정|협의\s*(?:중|필요)|미완료|소송|버티)|전\s*층\s*명도\s*(?:미합의|합의\s*전|미확정)|전체\s*입주\s*불가/.test(
      text,
    );
  const hasEvictPossible =
    !hasDelayedOrUnagreedEvict &&
    /명도\s*(?:가능|완료|합의|수월|예정)/.test(text) &&
    !/명도\s*(?:미합의|협의\s*필요|미완료)|잔여\s*임차|승계/.test(text);
  const hasRetainedLowFloorTenant =
    /1\s*층[^\n,.]{0,24}(?:베이커리|카페|상가|은행|약국|의원|식당|편의점|임차|임대)|임차\s*(?:승계|중)|전세\s*승계/.test(
      text,
    );
  const hasMoveIn =
    !hasDelayedOrUnagreedEvict &&
    /즉시\s*입주|공실|명도\s*(?:완료|협의|예정|가능)/.test(text);
  const hasSignage =
    !hasRetainedLowFloorTenant && /단독\s*사옥|사옥\s*(?:용|형|전용)|간판/.test(text);
  const has1fRetail = /1\s*층|지상\s*1\s*층|근생|카페|약국|음식점|편의점|상가/.test(text);
  const hasStableRent = /(?:만실|전\s*층\s*임대|월세\s*[\d,.]+|임대\s*수익|보증금\s*[\d,.]+)/.test(text);

  const out: FieldStrengthTag[] = [];
  for (const tag of base) {
    if (tag.id === 'ext_design' && !hasExteriorDesign) continue;
    if (tag.id === 'land_south' && !hasSouthLot) continue;
    if (tag.id === 'cond_remodel' && !hasRemodel) continue;
    if (tag.id === 'loc_corner' && !hasCorner) continue;
    if (tag.id === 'inc_subway' && !hasSubway) continue;
    if (tag.id === 'cond_elev' && !hasElevator) continue;
    if (tag.id === 'cond_parking' && !hasParking) continue;
    if (tag.id === 'own_road' && !hasRoadWide) continue;
    if (tag.id === 'dev_road' && !hasRoadWide) continue;
    if (tag.id === 'dev_far' && !hasFarRoom) continue;
    if (tag.id === 'dev_evict' && !hasEvictPossible) continue;
    if (tag.id === 'own_movein' && !hasMoveIn) continue;
    if (tag.id === 'own_sign' && !hasSignage) continue;
    if (noElevator && tag.id === 'cond_elev') continue;
    if (noParking && tag.id === 'cond_parking') continue;
    if (hasVacancy && tag.id === 'inc_full') continue;
    if (tag.id === 'inc_full' && !hasStableRent) continue;
    if (tag.id === 'inc_1f_retail' && !has1fRetail) continue;
    if (
      hasVacancy &&
      tag.id === 'inc_1f_retail' &&
      /1\s*층[^/\n]{0,36}공실|전\s*층\s*공실/.test(text)
    ) {
      continue;
    }
    out.push(tag);
  }
  return out;
}

/**
 * 권역 평균 임대수익률(한국부동산원·market_defaults 기준)과 본건 수익률의 객관적 수치 비교 문구 생성.
 * 평균 이하이거나 근거 숫자가 없으면 주관적 표현 없이 빈 문자열 반환 (Q5-1).
 */
export function formatObjectiveYieldComparison(params: {
  actualYieldPct?: number | null;
  benchmarkYieldPct?: number | null;
  regionLabel?: string | null;
}): string {
  const actual = Number(params.actualYieldPct);
  const benchmark = Number(params.benchmarkYieldPct);
  if (!Number.isFinite(actual) || actual <= 0) return '';
  if (!Number.isFinite(benchmark) || benchmark <= 0) return '';
  if (actual <= benchmark) return '';
  const region = (params.regionLabel || '권역').trim();
  const shortRegion = region.split(/\s+/)[0] || '권역';
  const candidate = `${shortRegion}평균(${benchmark.toFixed(1)}%)상회 연${actual.toFixed(1)}%`;
  if (candidate.length <= 18) return candidate;
  const compact = `권역평균(${benchmark.toFixed(1)}%)상회 ${actual.toFixed(1)}%`;
  return compact.length <= 18 ? compact : `연 수익률 ${actual.toFixed(2)}%`;
}

export interface Deal3TierSpecInput {
  posture: DealCardPosture;
  priceDisplay?: string | null;
  landAreaDisplay?: string | null;
  zoningDisplay?: string | null;
  gfaDisplay?: string | null;
  floorsDisplay?: string | null;
  completionDateDisplay?: string | null;
  depositDisplay?: string | null;
  monthlyRentDisplay?: string | null;
  yieldDisplay?: string | null;
  usableAreaDisplay?: string | null;
  parkingDisplay?: string | null;
  evictionDisplay?: string | null;
  landUnitPriceDisplay?: string | null;
  farPlanDisplay?: string | null;
  roadWidthDisplay?: string | null;
}

export interface Deal3TierSpecResult {
  commonSpecs: Array<{ label: string; value: string }>;
  buildingSpecs: Array<{ label: string; value: string }>;
  purposeSpecs: Array<{ label: string; value: string }>;
}

/**
 * AQ2 중개인 표준 3단 매물 제원 구조:
 *  1) 공통 필수: 금액 · 대지면적 · 용도지역
 *  2) 건물 내역: 연면적 · 층수 · 사용승인일
 *  3) 투자 목적: 수익형 / 사옥형 / 개발형 특화 지표
 */
export function buildDeal3TierSpecs(input: Deal3TierSpecInput): Deal3TierSpecResult {
  const clean = (v: string | null | undefined, fb = '확인 중') =>
    typeof v === 'string' && v.trim() ? v.trim() : fb;

  const commonSpecs = [
    { label: '매매금액', value: clean(input.priceDisplay, '가격 협의') },
    { label: '대지면적', value: clean(input.landAreaDisplay) },
    { label: '용도지역', value: clean(input.zoningDisplay) },
  ];

  const buildingSpecs = [
    { label: '연면적', value: clean(input.gfaDisplay) },
    { label: '층수', value: clean(input.floorsDisplay) },
    { label: '사용승인일', value: clean(input.completionDateDisplay) },
  ];

  let purposeSpecs: Array<{ label: string; value: string }>;
  if (input.posture === 'owner_occupied') {
    purposeSpecs = [
      { label: '실사용 가능 면적', value: clean(input.usableAreaDisplay ?? input.gfaDisplay) },
      { label: '주차 대수', value: clean(input.parkingDisplay) },
      { label: '명도 일정', value: clean(input.evictionDisplay, '즉시 입주 협의') },
    ];
  } else if (input.posture === 'value_add') {
    purposeSpecs = [
      { label: '대지 평당가', value: clean(input.landUnitPriceDisplay) },
      { label: '용적률 신축 규모', value: clean(input.farPlanDisplay) },
      { label: '전면 도로폭', value: clean(input.roadWidthDisplay) },
    ];
  } else {
    const dep = clean(input.depositDisplay, '');
    const rent = clean(input.monthlyRentDisplay, '');
    const isUndisclosed = (s: string) =>
      !s || s === '-' || /^(?:상세\s*(?:제안서\s*)?확인|확인\s*중|미정|비공개)$/.test(s);
    const depRentValue =
      isUndisclosed(dep) && isUndisclosed(rent)
        ? dep === '확인 중' && rent === '확인 중'
          ? '확인 중'
          : '상세 제안서 확인'
        : `${dep || '-'} / ${rent || '-'}`;
    purposeSpecs = [
      { label: '보증금 / 월세', value: depRentValue },
      { label: '현행 임대수익률', value: clean(input.yieldDisplay) },
    ];
  }

  return { commonSpecs, buildingSpecs, purposeSpecs };
}
