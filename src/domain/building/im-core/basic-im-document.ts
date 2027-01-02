/**
 * @file src/domain/building/im-core/basic-im-document.ts
 * @description WP-P4a2-02: Canonical buildBasicImDocument() implementation
 * Single Source of Truth (SSOT) document model shared by PPTX Basic IM generator
 * and Mobile IM continuous scroll viewer.
 *
 * Authoritative Sources:
 * - docs/CREDEAL_무마찰UX_4대작업공간_개편_설계서.md §4.4 (Table of 10 Sections), §5.7.4
 * - PROJECT.md (buildBasicImDocument SSOT builder)
 */

import { PureBuildingFacts, InvestmentPosture } from './facts';
import { computeContentHash, computeDocHash } from './hashes';

export interface BasicImSection {
  id: string;
  order: number;
  sectionType:
    | 'cover'
    | 'summary'
    | 'overview'
    | 'location'
    | 'land'
    | 'rentroll'
    | 'yield'
    | 'comps'
    | 'photos'
    | 'contact';
  archetype: string;
  title: string;
  subtitle?: string;
  data: Record<string, any>;
  narrative?: string;
}

export interface BasicImDocument {
  schemaVersion: '3.0';
  builderVersion: '2026.10';
  inputHash: string;
  docHash: string;
  posture: InvestmentPosture;
  releaseTier: string;
  facts: PureBuildingFacts;
  sections: BasicImSection[];
  metadata: {
    title: string;
    address: string;
    generatedAt: string;
    brokerOffice?: PureBuildingFacts['brokerOffice'];
  };
}

export interface ImBuildOptions {
  releaseTier?: 'internal_only' | 'fact_om' | 'full_om' | 'pro_financial';
  theme?: string;
  studioOverrides?: Record<string, any>;
}

export function buildBasicImDocument(
  factsOrInput:
    | PureBuildingFacts
    | {
        facts: PureBuildingFacts;
        buildingId?: string;
        documentId?: string;
        versionNo?: number;
        releaseTier?: ImBuildOptions['releaseTier'];
        theme?: string;
        studioOverrides?: Record<string, any>;
      },
  options?: ImBuildOptions
): BasicImDocument {
  const isWrapped =
    factsOrInput &&
    typeof factsOrInput === 'object' &&
    'facts' in factsOrInput &&
    Boolean((factsOrInput as any).facts?.transaction);
  const facts: PureBuildingFacts = isWrapped
    ? (factsOrInput as any).facts
    : (factsOrInput as PureBuildingFacts);
  const releaseTier =
    options?.releaseTier ??
    (isWrapped ? (factsOrInput as any).releaseTier : undefined) ??
    'fact_om';
  const inputHash = computeContentHash(facts);

  // 1. Cover (A01)
  const coverSection: BasicImSection = {
    id: '01_cover',
    order: 1,
    sectionType: 'cover',
    archetype: 'A01',
    title: facts.title,
    subtitle: facts.title && facts.address && facts.title.startsWith(facts.address)
      ? '투자 검토 보고서'
      : `${facts.address} 투자 검토 보고서`,
    data: {
      title: facts.title,
      address: facts.address,
      posture: facts.posture,
      askingPriceManwon: facts.transaction.askingPriceManwon,
      grossYieldPct: facts.valuation.grossYieldPct,
      capRatePct: facts.valuation.capRatePct,
      netAnnualOperatingIncomeKrw: facts.valuation.netAnnualOperatingIncomeKrw,
      occupancyRatePct: facts.rent.occupancyRatePct,
      totalGrossAreaPyeong: facts.building.totalGrossAreaPyeong,
      primaryPhotoUrl: facts.photos?.[0]?.url,
      brokerOffice: facts.brokerOffice,
      ...(facts.land.pnu && /\d+(?:-\d+)?/.test(facts.address || '') ? { pnu: facts.land.pnu } : {}),
    },
  };

  // 2. Executive Summary (A02)
  const snapDisplayPyeong = (py: number): number =>
    Math.abs(py - Math.round(py)) < 0.05 ? Math.round(py) : Math.round(py * 10) / 10;
  const formatUnitPriceManwonPerPy = (manwon: number): string => {
    const v = Math.round(manwon);
    if (!Number.isFinite(v) || v <= 0) return '확인 중';
    if (v >= 10_000) {
      const eok = Math.floor(v / 10_000);
      const rem = v % 10_000;
      return rem > 0
        ? `${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}만 원/평`
        : `${eok.toLocaleString('ko-KR')}억 원/평`;
    }
    return `${v.toLocaleString('ko-KR')}만 원/평`;
  };
  const formatManwonAmountKo = (manwon: number): string => {
    const v = Math.round(manwon);
    if (!Number.isFinite(v) || v <= 0) return '0원';
    if (v >= 10_000) {
      const eok = Math.floor(v / 10_000);
      const rem = v % 10_000;
      return rem > 0
        ? `${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}만 원`
        : `${eok.toLocaleString('ko-KR')}억 원`;
    }
    return `${v.toLocaleString('ko-KR')}만 원`;
  };
  const formatFloorsKo = (above: number, below: number): string => {
    if ((!Number.isFinite(above) || above <= 0) && (!Number.isFinite(below) || below <= 0)) {
      return '확인 중';
    }
    if (above <= 0 && below > 0) return `지하 ${below}층`;
    return below > 0 ? `지상 ${above}층 / 지하 ${below}층` : `지상 ${above}층`;
  };

  const hasRentIncome = facts.rent.monthlyRentTotalManwon > 0 && facts.valuation.grossYieldPct > 0;
  const grossOnPriceYieldPct =
    facts.transaction.askingPriceKrw > 0 && facts.rent.annualRentKrw > 0
      ? Math.round(((facts.rent.annualRentKrw / facts.transaction.askingPriceKrw) * 100) * 100) / 100
      : 0;
  const landPricePerPyeongManwon = Math.round(facts.transaction.pricePerPyeongLandWon / 10000);
  const gfaPricePerPyeongManwon = Math.round(facts.transaction.pricePerPyeongGfaWon / 10000);
  const hasVerifiedLandArea = facts.land.landAreaSqm > 0;
  const hasVerifiedGfa = facts.building.totalGrossAreaSqm > 0;
  const hasVerifiedDensity =
    facts.building.buildingCoverageRatioPct > 0 || facts.building.floorAreaRatioPct > 0;
  const cleanGfaPy = snapDisplayPyeong(facts.building.totalGrossAreaPyeong);
  const cleanLandPy = snapDisplayPyeong(facts.land.landAreaPyeong);
  const formattedGfaLabel = hasVerifiedGfa
    ? `${facts.building.totalGrossAreaSqm.toLocaleString('ko-KR')}㎡ (${cleanGfaPy.toLocaleString('ko-KR')}평)`
    : '확인 중';
  const formattedLandLabel = hasVerifiedLandArea
    ? `${facts.land.landAreaSqm.toLocaleString('ko-KR')}㎡ (${cleanLandPy.toLocaleString('ko-KR')}평)`
    : '확인 중';
  const formattedDensityLabel = hasVerifiedDensity
    ? `${facts.building.buildingCoverageRatioPct > 0 ? `${facts.building.buildingCoverageRatioPct}%` : '-'} / ${facts.building.floorAreaRatioPct > 0 ? `${facts.building.floorAreaRatioPct}%` : '-'}`
    : '공적장부 대조';
  const hasVerifiedZoning =
    Boolean(facts.land.zoning) &&
    facts.land.zoning !== '공적장부 확인 필요' &&
    facts.land.zoning !== '-';
  const hasVerifiedFloors =
    facts.building.floorsAbove > 0 || facts.building.floorsBelow > 0;
  const postureStr = String(facts.posture || '').toLowerCase();
  const isDevPosture = postureStr.includes('development');
  const isOwnerPosture = postureStr.includes('owner');
  const summaryMetrics = hasRentIncome
    ? [
        { label: '매매 희망가', value: formatManwonAmountKo(facts.transaction.askingPriceManwon), unit: '원', raw: facts.transaction.askingPriceKrw },
        { label: '실투자 수익률', value: `${facts.valuation.grossYieldPct.toFixed(2)}%`, unit: '%', raw: facts.valuation.grossYieldPct },
        {
          label: '보증금 합계',
          value: facts.rent.depositTotalManwon > 0 ? formatManwonAmountKo(facts.rent.depositTotalManwon) : '없음',
          unit: '원',
          raw: facts.rent.depositTotalKrw,
        },
        { label: '월 임대수익', value: formatManwonAmountKo(facts.rent.monthlyRentTotalManwon), unit: '만원', raw: facts.rent.monthlyRentTotalKrw },
        { label: '대지면적', value: formattedLandLabel, unit: '평', raw: cleanLandPy },
        { label: '연면적', value: formattedGfaLabel, unit: '평', raw: cleanGfaPy },
      ]
    : isDevPosture
      ? [
          { label: '매매 희망가', value: formatManwonAmountKo(facts.transaction.askingPriceManwon), unit: '원', raw: facts.transaction.askingPriceKrw },
          {
            label: '대지 평당가',
            value: hasVerifiedLandArea && landPricePerPyeongManwon > 0 ? formatUnitPriceManwonPerPy(landPricePerPyeongManwon) : '확인 중',
            unit: '만 원/평',
            raw: facts.transaction.pricePerPyeongLandWon,
          },
          { label: '대지면적', value: formattedLandLabel, unit: '평', raw: cleanLandPy },
          { label: '용도지역', value: hasVerifiedZoning ? facts.land.zoning : '토지이용계획 대조', unit: '', raw: 0 },
          { label: '법정 건폐율 / 용적률', value: formattedDensityLabel, unit: '%', raw: facts.building.floorAreaRatioPct },
          {
            label: '기존 건물 현황',
            value: hasVerifiedGfa
              ? `${hasVerifiedFloors ? `지상 ${facts.building.floorsAbove}층 · ` : ''}${cleanGfaPy.toLocaleString('ko-KR')}평`
              : '현황 확인',
            unit: '평',
            raw: cleanGfaPy,
          },
        ]
      : isOwnerPosture
        ? [
            { label: '매매 희망가', value: formatManwonAmountKo(facts.transaction.askingPriceManwon), unit: '원', raw: facts.transaction.askingPriceKrw },
            {
              label: '대지 평당가',
              value: hasVerifiedLandArea && landPricePerPyeongManwon > 0 ? formatUnitPriceManwonPerPy(landPricePerPyeongManwon) : '확인 중',
              unit: '만 원/평',
              raw: facts.transaction.pricePerPyeongLandWon,
            },
            { label: '연면적', value: formattedGfaLabel, unit: '평', raw: cleanGfaPy },
            { label: '대지면적', value: formattedLandLabel, unit: '평', raw: cleanLandPy },
            {
              label: '건물 규모',
              value: hasVerifiedFloors ? formatFloorsKo(facts.building.floorsAbove, facts.building.floorsBelow) : '규모 확인',
              unit: '층',
              raw: facts.building.floorsAbove,
            },
            facts.building.parkingSpaces > 0
              ? { label: '주차 및 인도', value: `주차 ${facts.building.parkingSpaces}대 · ${facts.handoverNote || '전층 명도'}`, unit: '대', raw: facts.building.parkingSpaces }
              : { label: '인도 조건', value: facts.handoverNote || '전층 명도 협의', unit: '', raw: 0 },
          ]
        : [
            { label: '매매 희망가', value: formatManwonAmountKo(facts.transaction.askingPriceManwon), unit: '원', raw: facts.transaction.askingPriceKrw },
            {
              label: '대지 평당가',
              value: hasVerifiedLandArea && landPricePerPyeongManwon > 0 ? formatUnitPriceManwonPerPy(landPricePerPyeongManwon) : '확인 중',
              unit: '만 원/평',
              raw: facts.transaction.pricePerPyeongLandWon,
            },
            {
              label: '연면적 평당가',
              value: hasVerifiedGfa && gfaPricePerPyeongManwon > 0 ? formatUnitPriceManwonPerPy(gfaPricePerPyeongManwon) : '확인 중',
              unit: '만 원/평',
              raw: facts.transaction.pricePerPyeongGfaWon,
            },
            { label: '연면적', value: formattedGfaLabel, unit: '평', raw: cleanGfaPy },
            { label: '대지면적', value: formattedLandLabel, unit: '평', raw: cleanLandPy },
            ...(hasVerifiedDensity
              ? [{ label: '건폐율 / 용적률', value: formattedDensityLabel, unit: '%', raw: facts.building.floorAreaRatioPct }]
              : hasVerifiedZoning
                ? [{ label: '용도지역', value: facts.land.zoning, unit: '', raw: 0 }]
                : [{ label: '건물 규모', value: hasVerifiedFloors ? formatFloorsKo(facts.building.floorsAbove, facts.building.floorsBelow) : '규모 확인', unit: '층', raw: facts.building.floorsAbove }]),
          ];
  const summarySection: BasicImSection = {
    id: '02_summary',
    order: 2,
    sectionType: 'summary',
    archetype: 'A02',
    title: '투자 하이라이트 및 핵심 지표',
    subtitle: 'Executive Summary',
    data: {
      askingPriceManwon: facts.transaction.askingPriceManwon,
      grossYieldPct: facts.valuation.grossYieldPct,
      capRatePct: facts.valuation.capRatePct,
      netAnnualOperatingIncomeKrw: facts.valuation.netAnnualOperatingIncomeKrw,
      estimatedEquityKrw: facts.transaction.estimatedEquityKrw,
      depositTotalManwon: facts.rent.depositTotalManwon,
      monthlyRentTotalManwon: facts.rent.monthlyRentTotalManwon,
      occupancyRatePct: facts.rent.occupancyRatePct,
      metrics: summaryMetrics,
      investmentPoints: facts.points && facts.points.length > 0
        ? facts.points
        : [
            hasVerifiedLandArea
              ? hasVerifiedZoning
                ? `${facts.land.zoning} 대지 ${facts.land.landAreaSqm.toLocaleString('ko-KR')}㎡(${facts.land.landAreaPyeong.toLocaleString('ko-KR')}평) 기반 토지 하방 가치 확보`
                : `대지 ${facts.land.landAreaSqm.toLocaleString('ko-KR')}㎡(${facts.land.landAreaPyeong.toLocaleString('ko-KR')}평) 기반 물리적 토지 가치 확보`
              : hasVerifiedGfa
              ? `연면적 ${facts.building.totalGrossAreaSqm.toLocaleString('ko-KR')}㎡(${facts.building.totalGrossAreaPyeong.toLocaleString('ko-KR')}평) 규모 상업·업무 자산`
              : `${facts.address} 핵심 상권 내 입지 가치 및 실물 자산 기반 확보`,
            hasRentIncome
              ? `현행 연 임대수익 ${(facts.rent.annualRentKrw / 10000).toLocaleString('ko-KR')}만원${
                  (facts.rent.unconfirmedCount ?? 0) > 0
                    ? ' (일부 호실 확인 중)'
                    : `(임대율 ${facts.rent.occupancyRatePct.toFixed(0)}%)`
                } 기반 현금흐름 시현${facts.rent.rentFreeSummary ? ` · ${facts.rent.rentFreeSummary}` : ''}`
              : postureStr.includes('operating')
              ? '숙박·운영 특화 공간 구성 및 위탁·직영 운영 수익 구조 개선 여력'
              : postureStr.includes('income')
              ? '층별 임차 업종 다변화 및 임대차 재구성을 통한 현금흐름 안정화 여력'
              : hasVerifiedFloors
              ? `지상 ${facts.building.floorsAbove}층·지하 ${facts.building.floorsBelow}층 규모로 사옥 실사용 및 층별 업종 재편 용이`
              : '단독 건물 구조로 층별 공간 활용 및 임차 구성 개편 용이',
            facts.building.floorAreaRatioPct > 0
              ? `현황 용적률 ${facts.building.floorAreaRatioPct}% 및 임대차 만기 도래 시점 활용한 단계적 임대조건 현실화 여력`
              : '임대차 재구성 및 내외관 정비를 통한 단계적 수익 개선 여력',
          ],
    },
  };

  // 3. Building Overview (A04)
  const overviewSection: BasicImSection = {
    id: '03_overview',
    order: 3,
    sectionType: 'overview',
    archetype: 'A04',
    title: '부동산 개요 및 물리적 현황',
    subtitle: 'Property Overview',
    data: {
      address: facts.address,
      roadAddress: facts.roadAddress,
      landAreaSqm: facts.land.landAreaSqm,
      landAreaPyeong: cleanLandPy,
      totalGrossAreaSqm: facts.building.totalGrossAreaSqm,
      totalGrossAreaPyeong: cleanGfaPy,
      structure: facts.building.structure,
      mainUsage: isDevPosture && facts.building.mainUsage === '신축부지' ? '기존 건물 (신축 검토 대상)' : facts.building.mainUsage,
      floors: hasVerifiedFloors
        ? formatFloorsKo(facts.building.floorsAbove, facts.building.floorsBelow)
        : '공적장부 확인 필요',
      buildingCoverageRatioPct: facts.building.buildingCoverageRatioPct,
      floorAreaRatioPct: facts.building.floorAreaRatioPct,
      parkingSpaces: facts.building.parkingSpaces,
      elevators: facts.building.elevators,
      completionDate: facts.building.completionDate,
    },
  };

  // 4. Location & Transport (A06)
  const locationPoiByPosture = (() => {
    const concrete = [
      ...(facts.stationWalkNote ? [facts.stationWalkNote] : []),
      ...(isOwnerPosture && facts.building.parkingSpaces > 0
        ? [`주차 ${facts.building.parkingSpaces}대 설비 보유`]
        : []),
      ...(!isOwnerPosture && facts.land.zoning && facts.land.zoning !== '공적장부 확인 필요'
        ? [facts.land.zoning]
        : []),
    ];
    return concrete;
  })();
  const locationSection: BasicImSection = {
    id: '04_location',
    order: 4,
    sectionType: 'location',
    archetype: 'A06',
    title: '입지 여건 및 교통 환경',
    subtitle: 'Location & Accessibility',
    data: {
      roadConditions: facts.land.roadConditions,
      transportAccessibility: facts.stationWalkNote
        ? `${facts.stationWalkNote} 역세권 입지`
        : '대중교통 확인 전 · 현장 실사 시 확인',
      poiList: locationPoiByPosture,
    },
  };

  // 5. Land Characteristics & Zoning (A27)
  const landSection: BasicImSection = {
    id: '05_land',
    order: 5,
    sectionType: 'land',
    archetype: 'A27',
    title: '토지 특성 및 공적 규제 현황',
    subtitle: 'Land & Zoning Regulation',
    data: {
      landAreaSqm: facts.land.landAreaSqm,
      landAreaPyeong: facts.land.landAreaPyeong,
      zoning: facts.land.zoning,
      terrainShape: facts.land.terrainShape,
      officialLandPriceWonSqm: facts.land.officialLandPriceWonSqm,
      officialLandPricePyeong: facts.land.officialLandPricePyeong,
      officialTotalLandPriceWon: facts.land.officialTotalLandPriceWon,
      usageRegulation: facts.land.usageRegulation,
      ...(facts.land.pnu && /\d+(?:-\d+)?/.test(facts.address || '') ? { pnu: facts.land.pnu } : {}),
    },
  };

  // 6. Rent Roll & Tenancy (A24)
  const rentrollSection: BasicImSection = {
    id: '06_rentroll',
    order: 6,
    sectionType: 'rentroll',
    archetype: 'A24',
    title: '임대차 현황 및 렌트롤',
    subtitle: 'Rent Roll & Tenancy Profile',
    data: {
      depositTotalKrw: facts.rent.depositTotalKrw,
      depositTotalManwon: facts.rent.depositTotalManwon,
      monthlyRentTotalKrw: facts.rent.monthlyRentTotalKrw,
      monthlyRentTotalManwon: facts.rent.monthlyRentTotalManwon,
      annualRentKrw: facts.rent.annualRentKrw,
      unitCount: facts.rent.unitCount,
      occupiedCount: facts.rent.occupiedCount,
      vacantCount: facts.rent.vacantCount,
      ...(facts.rent.unconfirmedCount ? { unconfirmedCount: facts.rent.unconfirmedCount } : {}),
      ...(facts.rent.rentFreeSummary ? { rentFreeSummary: facts.rent.rentFreeSummary } : {}),
      occupancyRatePct: facts.rent.occupancyRatePct,
      units: facts.rent.units,
      rows: facts.rent.units.map((u) => ({
        floor: u.floor,
        tenantName: u.tenantName,
        use: u.use || u.tenantName,
        ...(u.contractScope ? { contract_scope: u.contractScope } : {}),
        ...(typeof u.areaSqm === 'number' && u.areaSqm > 0 ? { areaSqm: u.areaSqm } : {}),
        ...(typeof u.areaPyeong === 'number' && u.areaPyeong > 0 ? { areaPyeong: u.areaPyeong } : {}),
        depositKrw: u.status === 'unconfirmed' ? null : u.depositKrw,
        depositManwon: u.status === 'unconfirmed' ? null : Math.round(u.depositKrw / 10000),
        rentKrw: u.status === 'unconfirmed' ? null : u.rentKrw,
        monthlyRentManwon: u.status === 'unconfirmed' ? null : Math.round(u.rentKrw / 10000),
        maintenanceFeeKrw: u.maintenanceFeeKrw,
        status: u.status,
        expiryDate: u.expiryDate,
        leaseExpiry: u.expiryDate || '-',
        ...(u.rentFreeMonths ? { rentFreeMonths: u.rentFreeMonths } : {}),
        ...(u.note ? { note: u.note } : {}),
      })),
    },
  };

  // 7. Investment Yield & Return (A23)
  const yieldSection: BasicImSection = {
    id: '07_yield',
    order: 7,
    sectionType: 'yield',
    archetype: 'A23',
    title: '투자 수익률 및 수지 분석',
    subtitle: 'Financial Returns & Yield Analysis',
    data: {
      askingPriceKrw: facts.transaction.askingPriceKrw,
      askingPriceManwon: facts.transaction.askingPriceManwon,
      depositTotalKrw: facts.rent.depositTotalKrw,
      depositTotalManwon: facts.rent.depositTotalManwon,
      netInvestmentKrw: Math.max(0, facts.transaction.askingPriceKrw - facts.rent.depositTotalKrw),
      annualRentKrw: facts.rent.annualRentKrw,
      monthlyRentKrw: facts.rent.monthlyRentTotalKrw,
      netAnnualOperatingIncomeKrw: facts.valuation.netAnnualOperatingIncomeKrw,
      grossYieldPct: facts.valuation.grossYieldPct,
      grossYieldOnPricePct: facts.valuation.grossYieldOnPricePct,
      capRatePct: facts.valuation.capRatePct,
      netYieldPct: facts.valuation.netYieldPct,
      pricePerPyeongLandWon: facts.transaction.pricePerPyeongLandWon,
      pricePerPyeongGfaWon: facts.transaction.pricePerPyeongGfaWon,
      expectedLoanKrw: facts.transaction.expectedLoanKrw,
      estimatedEquityKrw: facts.transaction.estimatedEquityKrw,
      acquisitionTaxEstimateKrw: facts.transaction.acquisitionTaxEstimateKrw,
      cashOnCashPct: facts.valuation.cashOnCashPct,
      occupancyRatePct: facts.rent.occupancyRatePct,
    },
  };

  // 8. Comparable Market Transactions (A26)
  const compsSection: BasicImSection = {
    id: '08_comps',
    order: 8,
    sectionType: 'comps',
    archetype: 'A26',
    title: '인근 거래 사례 및 실거래가 비교',
    subtitle: 'Comparable Transactions',
    data: {
      subjectLandPricePerPyeongWon: facts.transaction.pricePerPyeongLandWon,
      subjectGfaPricePerPyeongWon: facts.transaction.pricePerPyeongGfaWon,
      comparableTransactions: Array.isArray(facts.comps) && facts.comps.length > 0 ? facts.comps : [],
    },
  };

  // 9. Photo Gallery (A14)
  const photosSection: BasicImSection = {
    id: '09_photos',
    order: 9,
    sectionType: 'photos',
    archetype: 'A14',
    title: '현장 사진 및 외관 현황',
    subtitle: 'Photo Gallery',
    data: {
      photos: facts.photos || [],
      photoCount: facts.photos?.length || 0,
    },
  };

  // 10. Contact & Legal Disclaimer (A10)
  const contactSection: BasicImSection = {
    id: '10_contact',
    order: 10,
    sectionType: 'contact',
    archetype: 'A10',
    title: '담당자 문의 및 법적 유의사항',
    subtitle: 'Contact & Legal Disclaimer',
    data: {
      brokerOffice: facts.brokerOffice,
      disclaimer:
        '본 투자 검토 보고서는 공적장부 및 매도인 제공 자료·중개법인 확인 내역을 기초로 작성되었으며, 매매 계약 체결 전 현장 실사 및 법적·세무적 세부 검토가 수반되어야 합니다.',
    },
  };

  const sections: BasicImSection[] = [
    coverSection,
    summarySection,
    overviewSection,
    locationSection,
    landSection,
    rentrollSection,
    yieldSection,
    compsSection,
    photosSection,
    contactSection,
  ];

  // Base doc without docHash
  const draftDoc: Omit<BasicImDocument, 'docHash'> = {
    schemaVersion: '3.0',
    builderVersion: '2026.10',
    inputHash,
    posture: facts.posture,
    releaseTier,
    facts,
    sections,
    metadata: {
      title: facts.title,
      address: facts.address,
      generatedAt: '2026-10-27T00:00:00Z', // Canonicalized build timestamp for deterministic hashing
      brokerOffice: facts.brokerOffice,
    },
  };

  const docHash = computeDocHash(draftDoc);

  return {
    ...draftDoc,
    docHash,
  };
}
