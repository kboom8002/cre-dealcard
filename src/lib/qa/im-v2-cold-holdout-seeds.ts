/**
 * @file src/lib/qa/im-v2-cold-holdout-seeds.ts
 * @description 8종 100% 가상 Cold Holdout PPTX/Vector PDF IM 테스트 시드 (`CC-05` Egress Safe).
 *
 * 엄격 불변식:
 *  - 실매물 골든(`owner-seocho-r3`, `income-wellbing-r3` 등) 및 `KNOWN_SOURCE_BUILDING_AND_LANDMARK_NEEDLES` 0건.
 *  - 실제 서울·수도권 행정구(`용산구`, `강남구`, `서초구` 등) 및 지번/도로명/전화/이메일/등록번호/PNU 미사용.
 *  - 모든 buildingId는 `DEMO_SYNTHETIC_UUIDS`만 사용.
 */

import type { InvestmentPosture } from '@/domain/ontology';
import type { MobileImPptxInput } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import {
  EDITORIAL_EDITION_IDS,
  type EditorialEditionId,
} from '@/domain/building/mobile-im/pptx/pptx-theme';
import type { BasicImEnrichment } from '@/domain/building/mobile-im/pptx/basic-im-enrichment';
import { DEMO_SYNTHETIC_UUIDS } from './frontier-council/vocab';
import { SYNTHETIC_SOURCE } from '@/domain/building/mobile-im/pptx/binder/data-provenance';

export interface ImV2ExpectedFacts {
  askingPriceManwon: number;
  askingPriceLabel: string;
  landAreaSqm: number;
  grossAreaSqm: number;
  monthlyRentManwon?: number;
  depositManwon?: number;
  expectedYieldPct?: number;
  isBlind?: boolean;
  hasPhotos?: boolean;
  expectRentRollPagesMin?: number;
  expectA26Modes?: Array<'points' | 'regulation' | 'comps'>;
}

export interface ImV2HoldoutCaseSpec {
  caseId: string;
  titleKo: string;
  posture: InvestmentPosture;
  editorialEdition: EditorialEditionId;
  showcaseAllSixEditions?: boolean;
  isBlind?: boolean;
  notes: string;
  expectedFacts: ImV2ExpectedFacts;
  offlineEnrichment?: Partial<BasicImEnrichment>;
  buildBody: () => Record<string, any>;
  buildingMeta: {
    id: string;
    name: string;
    address: string;
    lat: number;
    lng: number;
    asset_type: string;
    investment_posture: InvestmentPosture;
    asking_price_manwon: number;
    land_area_sqm: number;
    total_area_sqm: number;
    use_zone: string;
    built_year: number;
    floors_above: number;
    floors_below: number;
    zoning: string;
    bcr_pct: number;
    far_pct: number;
    parking_spaces: number;
    elevators: number;
  };
  brokerMeta: {
    display_name: string;
    representative_name: string;
    company_name: string;
    phone: string;
    email: string;
    registration_no: string;
    office_address: string;
  };
}

function build18RowIncomeRentRoll() {
  const floors = [
    '지하 1층',
    '1층 A',
    '1층 B',
    '2층 A',
    '2층 B',
    '3층 A',
    '3층 B',
    '4층',
    '5층 A',
    '5층 B',
    '6층',
    '7층',
    '8층 A',
    '8층 B',
    '9층',
    '10층',
    '11층',
    '12층',
  ];
  const tenants = [
    '솔빛피트니스',
    '모닝스페셜티카페',
    '데일리약국',
    '가람치과의원',
    '서원세무회계',
    '미래법무법인',
    '한별IT솔루션',
    '청람아키텍츠',
    '리드컨설팅',
    '다온에셋',
    '브릿지마케팅',
    '세움특허법인',
    '루트데이터랩',
    '온빛의료기기',
    '글로벌트레이드',
    '밸류리서치',
    '노바바이오',
    '프라임코퍼레이션',
  ];
  const sectors = [
    '피트니스',
    '카페',
    '약국',
    '치과의원',
    '세무·회계',
    '법무법인',
    'IT·소프트웨어',
    '건축설계',
    '경영컨설팅',
    '자산관리',
    '마케팅',
    '특허법인',
    '데이터·AI',
    '의료기기',
    '무역',
    '리서치',
    '바이오',
    '일반오피스',
  ];
  return floors.map((floor, idx) => {
    const isSplitFloor = /A$|B$/.test(floor);
    const areaSqm = floor === '지하 1층' ? 155.0 : isSplitFloor ? 82.5 : floor === '12층' ? 160.0 : 165.0;
    const exclusiveSqm = Number((areaSqm * 0.78).toFixed(1));
    const depManwon = idx === 1 || idx === 2 ? 10000 : 5000;
    const rentManwon = idx === 1 || idx === 2 ? 650 : 260 + (idx % 4) * 20;
    return {
      floor,
      tenant_name: tenants[idx],
      tenant_type: sectors[idx] || '업무시설',
      area_sqm: areaSqm,
      exclusive_area_sqm: exclusiveSqm,
      deposit_manwon: depManwon,
      rent_manwon: rentManwon,
      admin_fee_manwon: 40,
      lease_state: '임대중',
      contract_end: `202${7 + (idx % 3)}.0${1 + (idx % 9)}`,
    };
  });
}

function buildTradingValueAddRentRoll() {
  const leased = [
    { floor: '지하 1층', tenant_name: '블루스퀘어짐', tenant_type: '운동시설', area_sqm: 185.0, deposit_manwon: 4000, rent_manwon: 260, contract_end: '2028.05' },
    { floor: '1층 A', tenant_name: '센트럴베이커리', tenant_type: '베이커리·카페', area_sqm: 75.0, deposit_manwon: 10000, rent_manwon: 620, contract_end: '2029.02' },
    { floor: '1층 B', tenant_name: '올리브약국', tenant_type: '약국', area_sqm: 75.0, deposit_manwon: 10000, rent_manwon: 600, contract_end: '2028.08' },
    { floor: '2층 A', tenant_name: '다원세무법인', tenant_type: '세무·회계', area_sqm: 90.0, deposit_manwon: 6000, rent_manwon: 360, contract_end: '2027.11' },
    { floor: '2층 B', tenant_name: '유니온리서치', tenant_type: '리서치·컨설팅', area_sqm: 90.0, deposit_manwon: 5000, rent_manwon: 320, contract_end: '2028.03' },
    { floor: '3층 A', tenant_name: '가람성형외과', tenant_type: '의원', area_sqm: 105.0, deposit_manwon: 7000, rent_manwon: 420, contract_end: '2029.06' },
    { floor: '3층 B', tenant_name: '프리즘소프트', tenant_type: 'IT·소프트웨어', area_sqm: 95.0, deposit_manwon: 4000, rent_manwon: 240, contract_end: '2027.09' },
    { floor: '4층', tenant_name: '에이펙스자산관리', tenant_type: '자산운용', area_sqm: 100.0, deposit_manwon: 4000, rent_manwon: 220, contract_end: '2028.10' },
  ].map((r) => ({
    ...r,
    exclusive_area_sqm: Number((r.area_sqm * 0.78).toFixed(1)),
    admin_fee_manwon: 35,
    lease_state: '임대중',
    is_vacant: false,
  }));
  const vacant = [
    {
      floor: '5~8층',
      tenant_name: '공실',
      tenant_type: '임대예정',
      area_sqm: 820.0,
      exclusive_area_sqm: 639.6,
      deposit_manwon: 0,
      rent_manwon: 0,
      admin_fee_manwon: 0,
      lease_state: '공실',
      is_vacant: true,
    },
    {
      floor: '9~12층',
      tenant_name: '공실',
      tenant_type: '임대예정',
      area_sqm: 805.0,
      exclusive_area_sqm: 627.9,
      deposit_manwon: 0,
      rent_manwon: 0,
      admin_fee_manwon: 0,
      lease_state: '공실',
      is_vacant: true,
    },
  ];
  const common = {
    floor: '지하 2층',
    tenant_name: '기계실·주차장',
    tenant_type: '기계실',
    use: '기계실',
    area_sqm: 200.0,
    exclusive_area_sqm: 0,
    deposit_manwon: 0,
    rent_manwon: 0,
    lease_state: '공용부',
    is_vacant: false,
  };
  return { leased, all: [...leased, ...vacant, common] };
}

function buildStandardEnrichment(
  regionZone: string,
  opts: {
    includeRoneHistory: boolean;
    stationName: string;
    stationLine: string;
    walkMinutes: number;
    distanceM: number;
    facilityName: string;
    facilityDistanceM?: number;
    facilityWalkMinutes?: number;
    bcrMax?: number;
    farMax?: number;
    officialLimits?: boolean;
    poiCounts?: { restaurant: number; cafe: number; convenience: number };
    aptHouseholds?: number;
    aptComplexes?: number;
    landPriceCagr?: number;
    landPriceBasePerSqm?: number;
  },
): Partial<BasicImEnrichment> {
  const facilityDist = opts.facilityDistanceM !== undefined ? opts.facilityDistanceM : (opts.distanceM + 170);
  const facilityWalk = opts.facilityWalkMinutes ?? Math.max(1, Math.round(facilityDist / 80));
  const cagr = opts.landPriceCagr ?? 4.3;
  const basePx = opts.landPriceBasePerSqm ?? 10_740_000;
  const factor = 1 + cagr / 100;
  return {
    hasCadastralMap: false,
    cadastralMapImage: null,
    locationPoi: {
      nearestStation: {
        name: opts.stationName,
        line: opts.stationLine,
        walkMinutes: opts.walkMinutes,
        distanceM: opts.distanceM,
      },
      keySpots: [
        {
          name: opts.stationName,
          category: 'subway',
          walkMinutes: opts.walkMinutes,
          distanceM: opts.distanceM,
        },
        {
          name: opts.facilityName,
          category: 'landmark',
          walkMinutes: facilityWalk,
          distanceM: facilityDist,
        },
      ],
      ...(opts.poiCounts ? { poiCounts: opts.poiCounts } : {}),
      ...(opts.aptHouseholds
        ? {
            apartmentHouseholds: opts.aptHouseholds,
            apartmentComplexCount: opts.aptComplexes ?? 6,
          }
        : {}),
    },
    landUsePlan: {
      source: SYNTHETIC_SOURCE,
      zoningDistrict: regionZone,
      ...(opts.officialLimits && opts.bcrMax && opts.farMax
        ? {
            buildingCoverageMax: opts.bcrMax,
            floorAreaRatioMax: opts.farMax,
            limitsSource: 'official' as const,
          }
        : {}),
    },
    landPriceHistory: opts.includeRoneHistory
      ? ({
          source: 'synthetic_sample',
          cagrPct: cagr,
          history: [0, 1, 2, 3, 4].map((i) => ({
            year: String(2022 + i),
            pricePerSqm: Math.round((basePx * Math.pow(factor, i)) / 10_000) * 10_000,
          })),
        } as any)
      : null,
  };
}

const DEFAULT_BROKER = {
  display_name: '김가상 공인중개사',
  representative_name: '김가상',
  company_name: '샘플공인중개사사무소',
  phone: '대표번호 [비공개]',
  email: '문의 [비공개]',
  registration_no: '[비공개]',
  office_address: '샘플특별시 한빛구 업무중심권역 (가상)',
};

export const IM_V2_COLD_HOLDOUT_SEEDS: readonly ImV2HoldoutCaseSpec[] = [
  {
    caseId: 'IM-LIVE-01',
    titleKo: '샘플권역 수익형 코어 빌딩 (한빛코어빌딩)',
    posture: 'income',
    editorialEdition: 'institutional_standard',
    notes: 'Core income urban asset · Studio AI 3-tone check target',
    expectedFacts: {
      askingPriceManwon: 1_850_000,
      askingPriceLabel: '185억',
      landAreaSqm: 480.0,
      grossAreaSqm: 1410.0,
      monthlyRentManwon: 5400,
      depositManwon: 90000,
      expectedYieldPct: 3.68,
      hasPhotos: true,
    },
    offlineEnrichment: buildStandardEnrichment('제3종일반주거지역', {
      includeRoneHistory: true,
      stationName: '가상중앙역',
      stationLine: '2호선',
      walkMinutes: 4,
      distanceM: 290,
      facilityName: '청람환승센터',
      officialLimits: false,
      poiCounts: { restaurant: 92, cafe: 28, convenience: 14 },
      aptHouseholds: 1850,
      aptComplexes: 5,
      landPriceCagr: 4.3,
    }),
    buildingMeta: {
      id: DEMO_SYNTHETIC_UUIDS[0],
      name: '한빛코어빌딩',
      address: '샘플특별시 한빛구 청람대로 일대',
      lat: 37.51,
      lng: 127.04,
      asset_type: '근린생활·업무시설',
      investment_posture: 'income',
      asking_price_manwon: 1_850_000,
      land_area_sqm: 480.0,
      total_area_sqm: 1410.0,
      use_zone: '제3종일반주거지역',
      built_year: 2019,
      floors_above: 6,
      floors_below: 1,
      zoning: '제3종일반주거지역',
      bcr_pct: 48.2,
      far_pct: 233.3,
      parking_spaces: 14,
      elevators: 1,
    },
    brokerMeta: DEFAULT_BROKER,
    buildBody: () => ({
      buildingName: '한빛코어빌딩',
      address: '샘플특별시 한빛구 청람대로 일대',
      posture: 'income',
      editorialEdition: 'institutional_standard',
      tier: 'basic',
      asking_price_manwon: 1_850_000,
      ssot_summary: {
        building_name: '청람대로 한빛코어빌딩',
        address: '샘플특별시 한빛구 청람대로 일대',
        area_signal: '샘플권역 업무중심지구',
        asking_price_manwon: 1_850_000,
        land_area_sqm: 480.0,
        total_gross_area_sqm: 1410.0,
        zoning: '제3종일반주거지역',
        completion_year: 2019,
        use_apr_day: '2019.06.15',
        floors_above: 6,
        floors_below: 1,
        bcr_pct: 48.2,
        far_pct: 233.3,
        parking_spaces: 14,
        elevators: 1,
        station_name: '가상중앙역',
        station_walk_min: 4,
        road_condition: '왕복 4차선 대로변',
        monthly_rent_total_manwon: 5400,
        monthly_rent_total_krw: 54_000_000,
        total_deposit_manwon: 90000,
        deposit_total_manwon: 90000,
        as_of_date: '2026-12-01',
      },
      heroCard: {
        askingPrice: '185억 원',
        posture: 'income',
      },
      landUseConfirm: {
        nationalLaw: '도시지역, 제3종일반주거지역, 도로(접함)',
        otherLaws: '국토계획법 외 다른 법령상 지역·지구 지정사항은 실사 단계에서 토지이용계획확인서 원문으로 확인합니다.',
        article9_4: null,
      },
      floor_leases: [
        { floor: '지하 1층', tenant_name: '가람스크린골프', tenant_type: '운동시설', area_sqm: 290.0, exclusive_area_sqm: 225.0, deposit_manwon: 15000, rent_manwon: 850, lease_state: '임대중', contract_end: '2027.08' },
        { floor: '1층', tenant_name: '모닝스페셜티카페', tenant_type: '카페·근생', area_sqm: 210.0, exclusive_area_sqm: 170.0, deposit_manwon: 25000, rent_manwon: 1450, lease_state: '임대중', contract_end: '2028.05' },
        { floor: '2층', tenant_name: '청람내과의원', tenant_type: '병의원', area_sqm: 220.0, exclusive_area_sqm: 180.0, deposit_manwon: 18000, rent_manwon: 1100, lease_state: '임대중', contract_end: '2028.11' },
        { floor: '3~4층', tenant_name: '세움법무회계', tenant_type: '업무시설', area_sqm: 345.0, exclusive_area_sqm: 280.0, deposit_manwon: 20000, rent_manwon: 1200, lease_state: '임대중', contract_end: '2029.03' },
        { floor: '5~6층', tenant_name: '한빛데이터랩', tenant_type: '업무시설', area_sqm: 345.0, exclusive_area_sqm: 280.0, deposit_manwon: 12000, rent_manwon: 800, lease_state: '임대중', contract_end: '2027.12' },
      ],
      broker_extras: {
        investment_points: [
          '1층 카페·2층 의원 등 생활 밀착형 근생 임차인이 장기 임대 계약을 유지 중입니다.',
          '왕복 4차선 대로변 코너 입지로 가시성 및 차량 접근성이 양호합니다.',
        ],
      },
    }),
  },

  {
    caseId: 'IM-LIVE-02',
    titleKo: '샘플권역 사옥형 오피스빌딩 (청람엔지니어링사옥)',
    posture: 'owner_occupied',
    editorialEdition: 'heritage_comfort',
    notes: 'Owner-occupied HQ · Gowun Batang serif · Heritage Comfort AAA contrast',
    expectedFacts: {
      askingPriceManwon: 1_600_000,
      askingPriceLabel: '160억',
      landAreaSqm: 520.0,
      grossAreaSqm: 1650.0,
      hasPhotos: true,
    },
    offlineEnrichment: buildStandardEnrichment('일반상업지역', {
      includeRoneHistory: true,
      stationName: '가상미래역',
      stationLine: '9호선',
      walkMinutes: 5,
      distanceM: 360,
      facilityName: '미래테크센터',
      officialLimits: false,
      poiCounts: { restaurant: 110, cafe: 34, convenience: 12 },
      aptHouseholds: 1420,
      aptComplexes: 4,
      landPriceCagr: 4.1,
      landPriceBasePerSqm: 14_200_000,
    }),
    buildingMeta: {
      id: DEMO_SYNTHETIC_UUIDS[1],
      name: '청람엔지니어링사옥',
      address: '샘플특별시 한빛구 미래밸리 일대',
      lat: 37.52,
      lng: 127.05,
      asset_type: '업무시설(사옥)',
      investment_posture: 'owner_occupied',
      asking_price_manwon: 1_600_000,
      land_area_sqm: 520.0,
      total_area_sqm: 1650.0,
      use_zone: '일반상업지역',
      built_year: 2021,
      floors_above: 5,
      floors_below: 2,
      zoning: '일반상업지역',
      bcr_pct: 58.0,
      far_pct: 238.5,
      parking_spaces: 18,
      elevators: 2,
    },
    brokerMeta: DEFAULT_BROKER,
    buildBody: () => ({
      buildingName: '청람엔지니어링사옥',
      address: '샘플특별시 한빛구 미래밸리 일대',
      posture: 'owner_occupied',
      editorialEdition: 'heritage_comfort',
      tier: 'basic',
      asking_price_manwon: 1_600_000,
      ssot_summary: {
        building_name: '미래밸리 청람엔지니어링사옥',
        address: '샘플특별시 한빛구 미래밸리 일대',
        area_signal: '미래밸리',
        asking_price_manwon: 1_600_000,
        land_area_sqm: 520.0,
        total_gross_area_sqm: 1650.0,
        zoning: '일반상업지역',
        completion_year: 2021,
        use_apr_day: '2021.03.10',
        floors_above: 5,
        floors_below: 2,
        bcr_pct: 58.0,
        far_pct: 238.5,
        parking_spaces: 18,
        elevators: 2,
        station_name: '가상미래역',
        station_walk_min: 5,
        road_condition: '전면 15m · 측면 8m 각지',
        as_of_date: '2026-12-01',
      },
      heroCard: {
        askingPrice: '160억 원',
        posture: 'owner_occupied',
      },
      landUseConfirm: {
        nationalLaw: '도시지역, 일반상업지역, 도로(접함)',
        otherLaws: '국토계획법 외 다른 법령상 지역·지구 지정사항은 실사 단계에서 토지이용계획확인서 원문으로 확인합니다.',
        article9_4: null,
      },
      floor_leases: [
        { floor: '지하 2층', tenant_name: '자가사용', use: '주차장·기계실', area_sqm: 205.0, deposit_manwon: 0, rent_manwon: 0, lease_state: '자가사용', is_vacant: false },
        { floor: '지하 1층', tenant_name: '자가사용', use: '주차장·회의실', area_sqm: 205.0, deposit_manwon: 0, rent_manwon: 0, lease_state: '자가사용', is_vacant: false },
        { floor: '1층', tenant_name: '자가사용', use: '로비·근린생활', area_sqm: 240.0, deposit_manwon: 0, rent_manwon: 0, lease_state: '자가사용', is_vacant: false },
        { floor: '2층', tenant_name: '자가사용', use: '업무시설(사옥)', area_sqm: 250.0, deposit_manwon: 0, rent_manwon: 0, lease_state: '자가사용', is_vacant: false },
        { floor: '3층', tenant_name: '자가사용', use: '업무시설(사옥)', area_sqm: 250.0, deposit_manwon: 0, rent_manwon: 0, lease_state: '자가사용', is_vacant: false },
        { floor: '4층', tenant_name: '자가사용', use: '업무시설(사옥)', area_sqm: 250.0, deposit_manwon: 0, rent_manwon: 0, lease_state: '자가사용', is_vacant: false },
        { floor: '5층', tenant_name: '자가사용', use: '업무시설(임원실)', area_sqm: 250.0, deposit_manwon: 0, rent_manwon: 0, lease_state: '자가사용', is_vacant: false },
      ],
    }),
  },

  {
    caseId: 'IM-LIVE-03',
    titleKo: '서원구 한솔역세권 3필지 개발 부지',
    posture: 'development',
    editorialEdition: 'swiss_minimal_modern',
    notes: 'Development posture · 3 parcels & multi-zoning · Swiss Minimal Modern',
    expectedFacts: {
      askingPriceManwon: 2_200_000,
      askingPriceLabel: '220억',
      landAreaSqm: 640.0,
      grossAreaSqm: 980.0,
      hasPhotos: true,
    },
    offlineEnrichment: {
      ...buildStandardEnrichment('준주거지역 · 제2종일반주거지역', {
        includeRoneHistory: true,
        stationName: '가상한솔역',
        stationLine: '3호선',
        walkMinutes: 3,
        distanceM: 220,
        facilityName: '한솔복합역사',
        officialLimits: false,
        poiCounts: { restaurant: 78, cafe: 22, convenience: 9 },
        aptHouseholds: 2100,
        aptComplexes: 6,
        landPriceCagr: 4.5,
        landPriceBasePerSqm: 12_850_000,
      }),
      landUsePlan: {
        source: SYNTHETIC_SOURCE,
        zoningDistrict: '준주거지역 / 제2종일반주거지역',
        zoningShares: [
          { zoneName: '준주거지역', areaSqm: 384.0, ratioPct: 60 },
          { zoneName: '제2종일반주거지역', areaSqm: 256.0, ratioPct: 40 },
        ],
      },
    },
    buildingMeta: {
      id: DEMO_SYNTHETIC_UUIDS[2],
      name: '서원구 한솔역세권 3필지 개발 부지',
      address: '샘플시 서원구 한솔대로 일대',
      lat: 37.53,
      lng: 127.02,
      asset_type: '근린생활시설·개발부지',
      investment_posture: 'development',
      asking_price_manwon: 2_200_000,
      land_area_sqm: 640.0,
      total_area_sqm: 980.0,
      use_zone: '준주거지역 / 제2종일반주거지역',
      built_year: 1998,
      floors_above: 4,
      floors_below: 1,
      zoning: '준주거지역 · 제2종일반주거지역',
      bcr_pct: 48.0,
      far_pct: 125.0,
      parking_spaces: 6,
      elevators: 0,
    },
    brokerMeta: DEFAULT_BROKER,
    buildBody: () => ({
      buildingName: '서원구 한솔역세권 3필지 개발 부지',
      address: '샘플시 서원구 한솔대로 일대',
      posture: 'development',
      editorialEdition: 'swiss_minimal_modern',
      tier: 'basic',
      asking_price_manwon: 2_200_000,
      parcels: [
        { areaSqm: 240.0, zoning: '준주거지역' },
        { areaSqm: 144.0, zoning: '준주거지역' },
        { areaSqm: 256.0, zoning: '제2종일반주거지역' },
      ],
      developmentSpec: {
        use: 'office',
        targetScalePyeong: 780,
        maxFAR: 320,
        far_basis: '조례 가정(준주거 400%·2종 200%, 법정 상한 500%/250% · 조례 미조회)',
        existing_occupancy: '기존 건물(1998년 준공) 임대차 현황 NDA 후 확인',
      },
      ssot_summary: {
        building_name: '한솔역세권 3필지 개발 부지',
        address: '샘플시 서원구 한솔대로 일대',
        area_signal: '한솔역세권',
        asking_price_manwon: 2_200_000,
        land_area_sqm: 640.0,
        total_gross_area_sqm: 980.0,
        parcel_count: 3,
        zoning: '준주거지역 · 제2종일반주거지역',
        completion_year: 1998,
        use_apr_day: '1998.09.20',
        floors_above: 4,
        floors_below: 1,
        bcr_pct: 48.0,
        far_pct: 125.0,
        station_name: '가상한솔역',
        station_walk_min: 3,
        road_condition: '전면 20m 대로 · 이면 6m 양면',
        as_of_date: '2026-12-01',
      },
      heroCard: {
        askingPrice: '220억 원',
        posture: 'development',
      },
      landUseConfirm: {
        nationalLaw: '도시지역, 준주거지역 / 제2종일반주거지역, 도로(접함)',
        otherLaws: '국토계획법 외 다른 법령상 지역·지구 지정사항은 실사 단계에서 토지이용계획확인서 원문으로 확인합니다.',
        article9_4: null,
      },
    }),
  },

  {
    caseId: 'IM-LIVE-04',
    titleKo: '샘플권역 운영형 부티크 스테이 (다온스테이)',
    posture: 'operating',
    editorialEdition: 'editorial_monograph',
    notes: 'Operating hospitality posture · Gowun Batang serif + Magazine Masthead',
    expectedFacts: {
      askingPriceManwon: 1_480_000,
      askingPriceLabel: '148억',
      landAreaSqm: 390.0,
      grossAreaSqm: 1520.0,
      hasPhotos: true,
    },
    offlineEnrichment: buildStandardEnrichment('일반상업지역', {
      includeRoneHistory: true,
      stationName: '가상아트역',
      stationLine: '6호선',
      walkMinutes: 4,
      distanceM: 280,
      facilityName: '아트밸리광장',
      officialLimits: false,
      poiCounts: { restaurant: 128, cafe: 42, convenience: 15 },
      landPriceCagr: 4.0,
      landPriceBasePerSqm: 15_600_000,
    }),
    buildingMeta: {
      id: DEMO_SYNTHETIC_UUIDS[3],
      name: '다온부티크스테이',
      address: '샘플특별시 한빛구 문화예술거리 일대',
      lat: 37.55,
      lng: 126.98,
      asset_type: '일반숙박시설(숙박업 신고)',
      investment_posture: 'operating',
      asking_price_manwon: 1_480_000,
      land_area_sqm: 390.0,
      total_area_sqm: 1520.0,
      use_zone: '일반상업지역',
      built_year: 2020,
      floors_above: 8,
      floors_below: 1,
      zoning: '일반상업지역',
      bcr_pct: 59.0,
      far_pct: 342.0,
      parking_spaces: 10,
      elevators: 1,
    },
    brokerMeta: DEFAULT_BROKER,
    buildBody: () => ({
      buildingName: '다온부티크스테이',
      address: '샘플특별시 한빛구 문화예술거리 일대',
      posture: 'operating',
      editorialEdition: 'editorial_monograph',
      tier: 'basic',
      asking_price_manwon: 1_480_000,
      hotel_operating: {
        total_rooms: 48,
        adr_krw: 135000,
        occupancy_rate_pct: 82,
        revpar_krw: 110700,
        gop_margin_pct: 41,
        annual_revenue_krw: 1_939_464_000,
        annual_gop_krw: 795_180_240,
        operator_name: '다온호스피탈리티',
      },
      ssot_summary: {
        building_name: '문화예술거리 다온부티크스테이',
        address: '샘플특별시 한빛구 문화예술거리 일대',
        area_signal: '문화예술거리 권역',
        asking_price_manwon: 1_480_000,
        land_area_sqm: 390.0,
        total_gross_area_sqm: 1520.0,
        zoning: '일반상업지역',
        completion_year: 2020,
        use_apr_day: '2020.05.12',
        floors_above: 8,
        floors_below: 1,
        bcr_pct: 59.0,
        far_pct: 342.0,
        parking_spaces: 10,
        elevators: 1,
        station_name: '가상아트역',
        station_walk_min: 4,
        road_condition: '문화예술거리 전면 12m 도로',
        as_of_date: '2026-12-01',
      },
      heroCard: {
        askingPrice: '148억 원',
        posture: 'operating',
      },
      landUseConfirm: {
        nationalLaw: '도시지역, 일반상업지역, 도로(접함)',
        otherLaws: '국토계획법 외 다른 법령상 지역·지구 지정사항은 실사 단계에서 토지이용계획확인서 원문으로 확인합니다.',
        article9_4: null,
      },
    }),
  },

  {
    caseId: 'IM-LIVE-05',
    titleKo: '샘플권역 매매형 빌딩 · A26 비교사례 (미래센트럴타워)',
    posture: 'trading',
    editorialEdition: 'deal_sheet_compact',
    notes: 'Trading posture · A26 comps + Deal Sheet Compact',
    expectedFacts: {
      askingPriceManwon: 2_650_000,
      askingPriceLabel: '265억',
      landAreaSqm: 560.0,
      grossAreaSqm: 2640.0,
      expectA26Modes: ['comps'],
      hasPhotos: true,
    },
    offlineEnrichment: buildStandardEnrichment('일반상업지역', {
      includeRoneHistory: true,
      stationName: '가상센트럴역',
      stationLine: '2호선',
      walkMinutes: 3,
      distanceM: 210,
      facilityName: '가람금융타운',
      officialLimits: false,
      poiCounts: { restaurant: 146, cafe: 48, convenience: 16 },
      aptHouseholds: 2650,
      aptComplexes: 7,
      landPriceCagr: 4.4,
      landPriceBasePerSqm: 18_400_000,
    }),
    buildingMeta: {
      id: DEMO_SYNTHETIC_UUIDS[4],
      name: '미래센트럴타워',
      address: '샘플특별시 가람구 중앙업무대로 일대',
      lat: 37.50,
      lng: 127.03,
      asset_type: '업무·상업시설',
      investment_posture: 'trading',
      asking_price_manwon: 2_650_000,
      land_area_sqm: 560.0,
      total_area_sqm: 2640.0,
      use_zone: '일반상업지역',
      built_year: 2016,
      floors_above: 12,
      floors_below: 2,
      zoning: '일반상업지역',
      bcr_pct: 56.5,
      far_pct: 402.7,
      parking_spaces: 24,
      elevators: 2,
    },
    brokerMeta: DEFAULT_BROKER,
    buildBody: () => {
      const rrTr = buildTradingValueAddRentRoll();
      const leases = rrTr.all;
      const totalDep = rrTr.leased.reduce((s, r) => s + r.deposit_manwon, 0);
      const totalRent = rrTr.leased.reduce((s, r) => s + r.rent_manwon, 0);
      return {
        buildingName: '미래센트럴타워',
        address: '샘플특별시 가람구 중앙업무대로 일대',
        posture: 'trading',
        editorialEdition: 'deal_sheet_compact',
        tier: 'basic',
        asking_price_manwon: 2_650_000,
        ssot_summary: {
          building_name: '중앙업무대로 미래센트럴타워',
          address: '샘플특별시 가람구 중앙업무대로 일대',
          area_signal: '가람비즈니스지구',
          asking_price_manwon: 2_650_000,
          land_area_sqm: 560.0,
          total_gross_area_sqm: 2640.0,
          zoning: '일반상업지역',
          completion_year: 2016,
          use_apr_day: '2016.08.25',
          floors_above: 12,
          floors_below: 2,
          bcr_pct: 56.5,
          far_pct: 402.7,
          parking_spaces: 24,
          elevators: 2,
          station_name: '가상센트럴역',
          station_walk_min: 3,
          road_condition: '전면 25m 대로변',
          monthly_rent_total_manwon: totalRent,
          monthly_rent_total_krw: totalRent * 10_000,
          total_deposit_manwon: totalDep,
          deposit_total_manwon: totalDep,
          as_of_date: '2026-12-01',
        },
        heroCard: {
          askingPrice: '265억 원',
          posture: 'trading',
        },
        landUseConfirm: {
          nationalLaw: '도시지역, 일반상업지역, 도로(접함)',
          otherLaws: '국토계획법 외 다른 법령상 지역·지구 지정사항은 실사 단계에서 토지이용계획확인서 원문으로 확인합니다.',
          article9_4: null,
        },
        floor_leases: leases,
        broker_extras: {
          investment_points: [
            '12층 규모 중대형 빌딩으로 다양한 업종의 8개 주요 임차인이 장기 임대 계약을 유지하고 있습니다.',
            '인근 동일 용도지역 거래 사례 대비 토지 평당가 수준이 합리적으로 형성되어 있습니다.',
          ],
          closing_line: '실사 일정 및 상세 자료 열람은 담당 중개사와 협의해 주시기 바랍니다.',
          market_comps: [
            {
              kind: 'transaction',
              location: '가람대로 동측 인근',
              road_side: '대로변',
              station_name: '가상센트럴역',
              station_walk_min: 5,
              land_area_pyeong: 158.0,
              gfa_pyeong: 760.0,
              built_year: 2017,
              far_pct: 395,
              price_eok: 258,
              land_price_per_pyeong_manwon: 16329,
              note: '2026.08 실거래(가상)',
              selected: true,
              source: 'broker',
            },
            {
              kind: 'transaction',
              location: '가람비즈니스 서측 블럭',
              road_side: '전면 20m 대로변',
              station_name: '가상센트럴역',
              station_walk_min: 4,
              land_area_pyeong: 165.0,
              gfa_pyeong: 790.0,
              built_year: 2018,
              far_pct: 410,
              price_eok: 274,
              land_price_per_pyeong_manwon: 16606,
              note: '2026.07 실거래(가상)',
              selected: true,
              source: 'broker',
            },
            {
              kind: 'transaction',
              location: '가람금융타운 남측 인접',
              road_side: '코너 15m',
              station_name: '가상가람역',
              station_walk_min: 6,
              land_area_pyeong: 152.0,
              gfa_pyeong: 710.0,
              built_year: 2015,
              far_pct: 385,
              price_eok: 244,
              land_price_per_pyeong_manwon: 16053,
              note: '2026.06 실거래(가상)',
              selected: true,
              source: 'broker',
            },
            {
              kind: 'listing',
              location: '가상가람역 북측 이면',
              road_side: '12m 이면',
              station_name: '가상가람역',
              station_walk_min: 4,
              land_area_pyeong: 174.0,
              gfa_pyeong: 810.0,
              price_eok: 279,
              land_price_per_pyeong_manwon: 16034,
              note: '2026.10 호가(가상)',
              selected: true,
              source: 'broker_listing',
            },
            {
              kind: 'listing',
              location: '가상센트럴역 3번 출구 인근',
              road_side: '15m 도로',
              station_name: '가상센트럴역',
              station_walk_min: 3,
              land_area_pyeong: 180.0,
              gfa_pyeong: 840.0,
              price_eok: 295,
              land_price_per_pyeong_manwon: 16389,
              note: '2026.11 호가(가상)',
              selected: true,
              source: 'broker_listing',
            },
          ],
        },
      };
    },
  },

  {
    caseId: 'IM-LIVE-06',
    titleKo: '비서울 광역권역 · 전층 공실 다크 에디션 (광역비즈니스센터)',
    posture: 'income',
    editorialEdition: 'sovereign_dark_prestige',
    notes: 'Non-Seoul regional city (R-ONE unlinked) · 0% occupancy (vacant) · Sovereign Dark Prestige',
    expectedFacts: {
      askingPriceManwon: 950_000,
      askingPriceLabel: '95억',
      landAreaSqm: 410.0,
      grossAreaSqm: 1280.0,
      monthlyRentManwon: 0,
      hasPhotos: true,
    },
    offlineEnrichment: buildStandardEnrichment('준주거지역', {
      includeRoneHistory: false,
      stationName: '가상해오름역',
      stationLine: '광역 1호선',
      walkMinutes: 5,
      distanceM: 400,
      facilityName: '해오름환승센터',
      facilityDistanceM: 560,
      officialLimits: false,
    }),
    buildingMeta: {
      id: DEMO_SYNTHETIC_UUIDS[5],
      name: '광역비즈니스센터',
      address: '가상광역시 해오름구 중심상업권역 일대',
      lat: 35.16,
      lng: 129.06,
      asset_type: '업무·근린생활시설',
      investment_posture: 'income',
      asking_price_manwon: 950_000,
      land_area_sqm: 410.0,
      total_area_sqm: 1280.0,
      use_zone: '준주거지역',
      built_year: 2018,
      floors_above: 5,
      floors_below: 1,
      zoning: '준주거지역',
      bcr_pct: 57.0,
      far_pct: 258.5,
      parking_spaces: 12,
      elevators: 1,
    },
    brokerMeta: DEFAULT_BROKER,
    buildBody: () => ({
      buildingName: '광역비즈니스센터',
      address: '가상광역시 해오름구 중심상업권역 일대',
      posture: 'income',
      editorialEdition: 'sovereign_dark_prestige',
      tier: 'basic',
      asking_price_manwon: 950_000,
      ssot_summary: {
        building_name: '광역비즈니스센터',
        address: '가상광역시 해오름구 중심상업권역 일대',
        area_signal: '해오름중심권역',
        asking_price_manwon: 950_000,
        land_area_sqm: 410.0,
        total_gross_area_sqm: 1280.0,
        zoning: '준주거지역',
        completion_year: 2018,
        use_apr_day: '2018.11.08',
        floors_above: 5,
        floors_below: 1,
        bcr_pct: 57.0,
        far_pct: 258.5,
        parking_spaces: 12,
        elevators: 1,
        station_name: '가상해오름역',
        station_walk_min: 5,
        road_condition: '전면 15m 왕복 4차선',
        monthly_rent_total_manwon: 0,
        monthly_rent_total_krw: 0,
        total_deposit_manwon: 0,
        deposit_total_manwon: 0,
        as_of_date: '2026-12-01',
      },
      heroCard: {
        askingPrice: '95억 원',
        posture: 'income',
      },
      landUseConfirm: {
        nationalLaw: '도시지역, 준주거지역, 도로(접함)',
        otherLaws: '국토계획법 외 다른 법령상 지역·지구 지정사항은 실사 단계에서 토지이용계획확인서 원문으로 확인합니다.',
        article9_4: null,
      },
      floor_leases: [
        { floor: '지하 1층', tenant_name: '공실', area_sqm: 220.0, deposit_manwon: 0, rent_manwon: 0, lease_state: '공실', is_vacant: true },
        { floor: '1층', tenant_name: '공실', area_sqm: 220.0, deposit_manwon: 0, rent_manwon: 0, lease_state: '공실', is_vacant: true },
        { floor: '2층', tenant_name: '공실', area_sqm: 220.0, deposit_manwon: 0, rent_manwon: 0, lease_state: '공실', is_vacant: true },
        { floor: '3~5층', tenant_name: '공실', area_sqm: 620.0, deposit_manwon: 0, rent_manwon: 0, lease_state: '공실', is_vacant: true },
      ],
    }),
  },

  {
    caseId: 'IM-LIVE-07',
    titleKo: '실사진 비공개 · 블라인드 매각 + A26 규제카드 (한빛블라인드)',
    posture: 'income',
    editorialEdition: 'institutional_standard',
    isBlind: true,
    notes: 'No-photo abstract cover + Blind mode + A26 regulation notes',
    expectedFacts: {
      askingPriceManwon: 1_320_000,
      askingPriceLabel: '132억',
      landAreaSqm: 340.0,
      grossAreaSqm: 913.0,
      monthlyRentManwon: 3900,
      depositManwon: 60000,
      isBlind: true,
      hasPhotos: false,
      expectA26Modes: ['regulation'],
    },
    offlineEnrichment: buildStandardEnrichment('제2종일반주거지역', {
      includeRoneHistory: true,
      stationName: '3호선 역세권',
      stationLine: '3호선',
      walkMinutes: 5,
      distanceM: 0,
      facilityName: '주요 의료시설',
      facilityDistanceM: 0,
      facilityWalkMinutes: 7,
      officialLimits: false,
      poiCounts: { restaurant: 64, cafe: 19, convenience: 8 },
      aptHouseholds: 1580,
      aptComplexes: 4,
      landPriceCagr: 3.8,
      landPriceBasePerSqm: 9_850_000,
    }),
    buildingMeta: {
      id: DEMO_SYNTHETIC_UUIDS[6],
      name: '가상은닉대상빌딩',
      address: '샘플특별시 서원구 중심상권 권역',
      lat: 37.54,
      lng: 127.01,
      asset_type: '근린생활시설',
      investment_posture: 'income',
      asking_price_manwon: 1_320_000,
      land_area_sqm: 340.0,
      total_area_sqm: 913.0,
      use_zone: '제2종일반주거지역',
      built_year: 2017,
      floors_above: 5,
      floors_below: 1,
      zoning: '제2종일반주거지역',
      bcr_pct: 55.0,
      far_pct: 197.9,
      parking_spaces: 9,
      elevators: 1,
    },
    brokerMeta: DEFAULT_BROKER,
    buildBody: () => ({
      buildingName: '가상은닉대상빌딩',
      address: '샘플특별시 서원구 중심상권 권역',
      posture: 'income',
      editorialEdition: 'institutional_standard',
      tier: 'basic',
      blind: true,
      is_blind: true,
      asking_price_manwon: 1_320_000,
      ssot_summary: {
        address: '샘플특별시 서원구 중심상권 권역',
        area_signal: '서원중심권역',
        asking_price_manwon: 1_320_000,
        land_area_sqm: 340.0,
        total_gross_area_sqm: 913.0,
        zoning: '제2종일반주거지역',
        completion_year: 2017,
        floors_above: 5,
        floors_below: 1,
        bcr_pct: 55.0,
        far_pct: 197.9,
        parking_spaces: 9,
        elevators: 1,
        station_name: '3호선 역세권',
        station_walk_min: 5,
        road_condition: '10m 내외 도로',
        monthly_rent_total_manwon: 3900,
        monthly_rent_total_krw: 39_000_000,
        total_deposit_manwon: 60000,
        deposit_total_manwon: 60000,
        as_of_date: '2026-12-01',
      },
      heroCard: {
        askingPrice: '132억 원',
        posture: 'income',
      },
      landUseConfirm: {
        nationalLaw: '도시지역, 제2종일반주거지역, 도로(접함)',
        otherLaws: '국토계획법 외 다른 법령상 지역·지구 지정사항은 실사 단계에서 토지이용계획확인서 원문으로 확인합니다 (하단 중개인 제공 규제 참조).',
        article9_4: null,
      },
      floor_leases: [
        { floor: '지하 1층~1층', tenant_name: '생활근생임차인', tenant_type: '근린생활시설', area_sqm: 413.0, deposit_manwon: 35000, rent_manwon: 2200, lease_state: '임대중' },
        { floor: '2~5층', tenant_name: '일반오피스임차인', tenant_type: '의원·업무', area_sqm: 500.0, deposit_manwon: 25000, rent_manwon: 1700, lease_state: '임대중' },
      ],
      broker_extras: {
        regulatory_notes: [
          {
            kind: 'district_plan',
            title: '지구단위계획 구역 해당 여부',
            detail: '관할 고시문 기준 구역 지정 및 특별계획·건축제한 여부를 실사에서 대조합니다.',
            basis: '중개인 제기 · 관할 고시문 대조 전',
          },
          {
            kind: 'other',
            title: '전면 도로 가각전제·건축한계선 고시 여부',
            detail: '도로 이용 조건 및 인접 대지 경계 고시 여부를 공적장부 원문으로 확인합니다.',
            basis: '중개인 제기 · 공적장부 원문 대조 전',
          },
        ],
      },
    }),
  },

  {
    caseId: 'IM-LIVE-08',
    titleKo: '6대 에디션 · 18호실 2면 렌트롤 쇼케이스 (가람프라임빌딩)',
    posture: 'income',
    editorialEdition: 'institutional_standard',
    showcaseAllSixEditions: true,
    notes: 'Rendered across all 6 Editorial Editions · 18-row 2-page rent roll',
    expectedFacts: {
      askingPriceManwon: 2_650_000,
      askingPriceLabel: '265억',
      landAreaSqm: 560.0,
      grossAreaSqm: 2230.0,
      expectRentRollPagesMin: 2,
      hasPhotos: true,
    },
    offlineEnrichment: buildStandardEnrichment('일반상업지역', {
      includeRoneHistory: true,
      stationName: '가상프라임역',
      stationLine: '2호선',
      walkMinutes: 3,
      distanceM: 240,
      facilityName: '가람프라임몰',
      facilityDistanceM: 400,
      officialLimits: false,
      poiCounts: { restaurant: 162, cafe: 52, convenience: 18 },
      aptHouseholds: 2940,
      aptComplexes: 8,
      landPriceCagr: 4.6,
      landPriceBasePerSqm: 17_900_000,
    }),
    buildingMeta: {
      id: DEMO_SYNTHETIC_UUIDS[0],
      name: '가람프라임빌딩',
      address: '샘플특별시 가람구 프라임거리 일대',
      lat: 37.51,
      lng: 127.03,
      asset_type: '업무·상업시설',
      investment_posture: 'income',
      asking_price_manwon: 2_650_000,
      land_area_sqm: 560.0,
      total_area_sqm: 2230.0,
      use_zone: '일반상업지역',
      built_year: 2022,
      floors_above: 12,
      floors_below: 2,
      zoning: '일반상업지역',
      bcr_pct: 58.2,
      far_pct: 352.7,
      parking_spaces: 22,
      elevators: 2,
    },
    brokerMeta: DEFAULT_BROKER,
    buildBody: () => {
      const leasableRows = build18RowIncomeRentRoll();
      const nonLeasableB2 = {
        floor: '지하 2층',
        tenant_name: '기계실·주차장',
        tenant_type: '기계실',
        use: '기계실',
        area_sqm: 100.0,
        exclusive_area_sqm: 0,
        deposit_manwon: 0,
        rent_manwon: 0,
        lease_state: '공용부',
        is_vacant: false,
      };
      const leases = [...leasableRows, nonLeasableB2];
      const totalDep = leasableRows.reduce((s, r) => s + r.deposit_manwon, 0);
      const totalRent = leasableRows.reduce((s, r) => s + r.rent_manwon, 0);
      return {
        buildingName: '가람프라임빌딩',
        address: '샘플특별시 가람구 프라임거리 일대',
        posture: 'income',
        editorialEdition: 'institutional_standard',
        tier: 'basic',
        asking_price_manwon: 2_650_000,
        ssot_summary: {
          building_name: '프라임거리 가람프라임빌딩',
          address: '샘플특별시 가람구 프라임거리 일대',
          area_signal: '가람프라임권역',
          asking_price_manwon: 2_650_000,
          land_area_sqm: 560.0,
          total_gross_area_sqm: 2230.0,
          zoning: '일반상업지역',
          completion_year: 2022,
          use_apr_day: '2022.04.18',
          floors_above: 12,
          floors_below: 2,
          bcr_pct: 36.8,
          far_pct: 352.7,
          parking_spaces: 22,
          elevators: 2,
          station_name: '가상프라임역',
          station_walk_min: 3,
          road_condition: '전면 18m 도로 · 측면 8m 각지',
          monthly_rent_total_manwon: totalRent,
          monthly_rent_total_krw: totalRent * 10_000,
          total_deposit_manwon: totalDep,
          deposit_total_manwon: totalDep,
          as_of_date: '2026-12-01',
        },
        heroCard: {
          askingPrice: '265억 원',
          posture: 'income',
        },
        landUseConfirm: {
          nationalLaw: '도시지역, 일반상업지역, 도로(접함)',
          otherLaws: '국토계획법 외 다른 법령상 지역·지구 지정사항은 실사 단계에서 토지이용계획확인서 원문으로 확인합니다.',
          article9_4: null,
        },
        floor_leases: leases,
      };
    },
  },
];

export const ALL_EDITORIAL_EDITIONS: readonly EditorialEditionId[] = EDITORIAL_EDITION_IDS;

export const R12_PRIVATE_MEMO_CANARY = {
  sell_reason: 'R12_PRIVATE_CANARY_SELL_REASON',
  price_flexibility: 'R12_PRIVATE_CANARY_FLEX',
} as const;

function applyV25HoldoutOverlay(seed: ImV2HoldoutCaseSpec, body: Record<string, any>): Record<string, any> {
  const nextBody: Record<string, any> = {
    ...body,
    broker_extras: {
      ...(body.broker_extras ?? {}),
      layout_profile: 'v2.5' as const,
    },
  };

  if (seed.caseId === 'IM-LIVE-01' && Array.isArray(nextBody.floor_leases)) {
    nextBody.floor_leases = nextBody.floor_leases.map((row: Record<string, any>, idx: number) => {
      if (idx === 1) return { ...row, lease_start: '2021.03' };
      if (idx === 2) return { ...row, lease_start: '2022.06' };
      return row;
    });
  } else if (seed.caseId === 'IM-LIVE-02') {
    nextBody.broker_extras = {
      ...nextBody.broker_extras,
      hq_handover_note: '잔금일 기준 일괄 인도 협의(구체 일정은 매매계약 특약으로 확정)',
      hq_signage_note: '전면 파사드 간판·건물명 병기 협의',
      hq_benchmark_rent_per_py_manwon: 12,
      hq_benchmark_source: '미래밸리 인근 중형 오피스 임대 호가(가상)',
      hq_benchmark_as_of: '2026.12',
      private_broker_memo: { ...R12_PRIVATE_MEMO_CANARY },
    };
  } else if (seed.caseId === 'IM-LIVE-03') {
    nextBody.broker_extras = {
      ...nextBody.broker_extras,
      planned_far_pct: 320,
      bulk_sale_confirmed: true,
      eviction_responsibility: '매도인 잔금 전 명도 조건(세부 합의서 실사 확인)',
    };
  } else if (seed.caseId === 'IM-LIVE-04') {
    nextBody.broker_extras = {
      ...nextBody.broker_extras,
      lodging_license_type: '일반숙박업',
      operating_structure: '위탁',
      management_contract_remaining: '잔여 3년(협의 해지 조건 실사 확인)',
      ffe_employment_note: '집기·비품(FF&E) 일괄 승계 및 직원 승계 조건 실사 확인',
      hotel_ops_source: '운영사 제공 최근 12개월 실적(가상 · 미검증)',
      hotel_ops_period: '2025.12~2026.11',
      gop_definition_confirmed: true,
      room_mix_note: '스탠다드 32실 · 디럭스 12실 · 스위트 4실',
      last_renovation_year: 2024,
    };
  } else if (seed.caseId === 'IM-LIVE-05') {
    nextBody.broker_extras = {
      ...nextBody.broker_extras,
      eviction_note: '임차인별 최초 계약일 기준 계약갱신요구권(10년) 잔여 기간 확인 필요 — 만기(2027~2029) 도래만으로 명도 시점 확정 불가',
      seismic_confirmed: true,
    };
  } else if (seed.caseId === 'IM-LIVE-06') {
    nextBody.broker_extras = {
      ...nextBody.broker_extras,
      vacancy_reason: '기존 사옥 임차인 퇴거',
      vacancy_since: '2026.09',
    };
  }

  return nextBody;
}

export function buildSyntheticMobileImInput(
  seed: ImV2HoldoutCaseSpec,
  opts?: {
    editionOverride?: EditorialEditionId;
    syntheticPhotosDataUris?: { exteriorDataUri: string; interiorDataUri: string };
    layoutProfile?: 'v2.0' | 'v2.5';
  },
): MobileImPptxInput {
  const edition = opts?.editionOverride ?? seed.editorialEdition;
  let body = seed.buildBody();
  body.editorialEdition = edition;
  if (opts?.layoutProfile === 'v2.5') {
    body = applyV25HoldoutOverlay(seed, body);
  }

  if (!seed.isBlind && opts?.syntheticPhotosDataUris) {
    body.photos_v2 =
      seed.posture === 'development'
        ? [
            { url: opts.syntheticPhotosDataUris.exteriorDataUri, category: 'exterior', caption: '전면 20m 대로 접면 현황 (샘플 이미지)' },
            { url: opts.syntheticPhotosDataUris.interiorDataUri, category: 'exterior', caption: '이면 6m 도로 및 필지 경계 전경 (샘플 이미지)' },
          ]
        : [
            { url: opts.syntheticPhotosDataUris.exteriorDataUri, category: 'exterior', caption: `${seed.buildingMeta.name} 외관 (샘플 이미지)` },
            { url: opts.syntheticPhotosDataUris.interiorDataUri, category: 'interior', caption: `${seed.buildingMeta.name} 기준층 내부 (샘플 이미지)` },
          ];
  } else if (seed.isBlind) {
    body.photos_v2 = [];
  }

  return {
    buildingId: seed.buildingMeta.id,
    preset: 'credeal_basic',
    visualPreset: 'credeal_basic',
    editorialEdition: edition,
    posture: seed.posture,
    grade: 'A',
    releaseTier: 'fact_om',
    docno: seed.caseId.toUpperCase(),
    doc: {
      title: seed.titleKo,
      body,
      sections: body.sections,
    },
    building: seed.buildingMeta,
    broker: seed.brokerMeta,
    disclosurePolicy: seed.isBlind
      ? {
          isBlind: true,
          maskExactAddress: true,
          hideAddressDetail: true,
          hideBuildingName: true,
          hideTenantNames: true,
          hideBrokerContact: false,
        } as any
      : undefined,
    watermark: {
      requesterName: 'CREDEAL-QA',
      phoneLast4: '0000',
      timestamp: '2026-12-01',
    },
    provenance: {},
  };
}
