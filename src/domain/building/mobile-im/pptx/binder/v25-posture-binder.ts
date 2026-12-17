/**
 * @file v25-posture-binder.ts
 * @description W4 — Basic IM v2.5 전용 포스처 심화 ViewModel 바인딩 (pptx-renderer.prepareDeck 에서 분리).
 *
 * 입력(`input`·`enrichment`·`sequenceInput`)은 읽기만 하고, 결과는 `dataMap` 에만 쓴다(그 외 부수효과 없음).
 * 호출부: `if (layoutCtx.isV25) bindV25PostureViewModels(...)` — v2.0 덱에는 호출되지 않는다.
 *
 * 포스처별 바인딩:
 *  - income          : A24 임대 안정성 패널(rentRoll v25IncomePanel), A23 전층공실 좌우 분할(yieldFormula)
 *  - owner_occupied  : A28 점유·인도(hqOccupancy), A23 자가 vs 임차 비교(hqCostCompare)
 *  - development     : A29 개발 규모·필지(devParcel)
 *  - trading         : A26 가격 근거·가치개선(tradingValueAdd)
 *  - operating       : A30 운영 실적(hotelOps)
 */
import type { InvestmentPosture } from '@/domain/ontology';
import type { DeckSequenceInput } from '../deck-sequencer';
import type { MobileImPptxInput } from '../pptx-renderer-types';
import type { resolveDualLineAddress } from '../address-display';
import { readBrokerExtras } from '../broker-extras-slides';
import { resolveOverviewSpecs } from '../spec-resolver';
import { isNonLeasableLeaseRow } from '../../lease-vacancy';
import { hasVerifiedFullVacancy } from '../../viewmodel/posture-v25/fact-guards';
import { buildIncomeRentrollPanelVm } from '../../viewmodel/posture-v25/income-rentroll-panel-vm';
import { buildVacancySplitVm } from '../../viewmodel/posture-v25/vacancy-split-vm';
import { buildHqOccupancyVm } from '../../viewmodel/posture-v25/hq-occupancy-vm';
import { buildHqCostCompareVm } from '../../viewmodel/posture-v25/hq-cost-compare-vm';
import { buildDevLandParcelVm } from '../../viewmodel/posture-v25/dev-land-parcel-vm';
import { buildTradingValueAddVm } from '../../viewmodel/posture-v25/trading-valueadd-vm';
import { buildHotelOpsVm } from '../../viewmodel/posture-v25/hotel-ops-vm';
import {
  brokerMemoTextOf,
  parseV25PostureMemoFlags,
  resolveBrokerMemoFacts,
  resolveHotelOperating,
} from './broker-memo-facts';

export interface V25PostureBindContext {
  input: MobileImPptxInput;
  enrichment: Record<string, any>;
  posture: InvestmentPosture;
  sequenceInput: DeckSequenceInput;
  /** 결과가 기록되는 슬라이드 데이터 맵 (이 함수가 쓰는 유일한 출력) */
  dataMap: Record<string, any>;
  dualAddrForDeck: ReturnType<typeof resolveDualLineAddress>;
}

export function bindV25PostureViewModels(ctx: V25PostureBindContext): void {
  const { input, enrichment, posture, sequenceInput, dataMap, dualAddrForDeck } = ctx;
  const ssotC2 = input.doc.body?.ssot_summary ?? {};
  const brokerC2 = (readBrokerExtras(input.doc.body) ?? {}) as Record<string, any>;
  const rawLeasesC2 = input.doc.body?.floor_leases ?? input.doc.body?.rent_roll;
  const isBlindInputC2 = Boolean(
    (input.disclosurePolicy as any)?.isBlind || input.doc.body?.is_blind || input.doc.body?.blind,
  );
  const askManwonC2 = Number(ssotC2.asking_price_manwon ?? input.building?.asking_price_manwon ?? 0) || 0;
  const askKrwC2 = askManwonC2 * 10_000;
  const gfaSqmC2 =
    Number(ssotC2.total_gross_area_sqm ?? enrichment?.buildingRegister?.totArea ?? input.building?.total_area_sqm ?? 0) || 0;
  const exclSqmC2 =
    Number(ssotC2.exclusive_area_sqm ?? enrichment?.buildingRegister?.exclusiveAreaSqm ?? 0) || null;
  const fallbackParkingC2 = Number(ssotC2.parking_spaces ?? input.building?.parking_spaces ?? 0) || null;
  const fallbackElevatorsC2 = Number(ssotC2.elevators ?? input.building?.elevators ?? 0) || null;
  const regC2 = enrichment?.buildingRegister
    ? {
        ...enrichment.buildingRegister,
        parkingCount: enrichment.buildingRegister.parkingCount ?? fallbackParkingC2,
        elevatorCount: enrichment.buildingRegister.elevatorCount ?? fallbackElevatorsC2,
        mainPurpose: enrichment.buildingRegister.mainPurpose ?? (input.building?.asset_type || null),
        hasViolation: Boolean(input.hasViolation || enrichment.buildingRegister.hasViolation),
      }
    : {
        parkingCount: fallbackParkingC2,
        elevatorCount: fallbackElevatorsC2,
        mainPurpose: input.building?.asset_type || null,
        hasViolation: Boolean(input.hasViolation),
      };

  if (posture === 'income') {
    const rrCount = sequenceInput.rentRollSlideCount ?? 1;
    const lastRentRollKey = rrCount > 1 ? `rentRoll_${rrCount - 1}` : 'rentRoll';
    const lastRentRollData = dataMap[lastRentRollKey] as any;
    if (
      lastRentRollData &&
      !(Array.isArray(lastRentRollData.brokerPostAcquisitionPlan) &&
        lastRentRollData.brokerPostAcquisitionPlan.length > 0)
    ) {
      const panelVm = buildIncomeRentrollPanelVm({
        floorLeases: rawLeasesC2,
        isBlind: isBlindInputC2,
        allowMultiPageSummary: rrCount > 1,
      });
      if (panelVm) {
        lastRentRollData.v25IncomePanel = panelVm;
      }
    }
    if (dataMap['yieldFormula'] && hasVerifiedFullVacancy(rawLeasesC2)) {
      const vacSplitVm = buildVacancySplitVm({
        floorLeases: rawLeasesC2,
        askingPriceKrw: askKrwC2,
        landAreaSqm: Number(ssotC2.land_area_sqm ?? 0) || null,
        grossFloorAreaSqm: gfaSqmC2 || null,
        brokerExtras: brokerC2,
        expectedRentRoll: input.doc.body?.expected_rent_roll,
        rentRollMeta: input.doc.body?.rent_roll_meta ?? null,
        parkingSummary: regC2.parkingCount
          ? `총 ${regC2.parkingCount}대`
          : null,
        elevatorCount: regC2.elevatorCount ?? null,
        asOfDate: String(ssotC2.as_of_date ?? ''),
      });
      if (vacSplitVm) {
        (dataMap['yieldFormula'] as any).v25VacancySplit = vacSplitVm;
        (dataMap['yieldFormula'] as any).overrideHeaderTitle = true;
        (dataMap['yieldFormula'] as any).kicker = 'VACANCY & OCCUPANCY REVIEW';
        (dataMap['yieldFormula'] as any).title = '공실 현황 및 활용 검토';
      }
    }
  }

  if (posture === 'owner_occupied') {
    const hqVm = buildHqOccupancyVm({
      floorLeases: rawLeasesC2,
      grossFloorAreaSqm: gfaSqmC2 || null,
      exclusiveAreaSqm: exclSqmC2,
      buildingRegister: regC2,
      brokerExtras: brokerC2,
      isBlind: isBlindInputC2,
    });
    dataMap['hqOccupancy'] = {
      title: '점유·인도 및 공간 활용',
      kicker: 'HQ OCCUPANCY',
      content: '',
      tables: [],
      metrics: {},
      vm: hqVm,
    };
    if (sequenceInput.dataAvailability?.hasHqBenchmarkRent) {
      const officeLeasesSqmC2 = Array.isArray(rawLeasesC2)
        ? rawLeasesC2.reduce((sum: number, r: any) => {
            if (!r || typeof r !== 'object') return sum;
            const fl = String(r.floor ?? r.floor_label ?? '').trim();
            const useTxt = String(r.use ?? r.tenant_type ?? '').trim();
            if (/지하|^\s*B\d/i.test(fl)) return sum;
            if (/주차장|기계실|전기실|발전기실/.test(useTxt)) return sum;
            const a = !r.area_sqm_is_proxy ? Number(r.area_sqm ?? r.areaSqm ?? r.exclusive_area_sqm ?? 0) : 0;
            return Number.isFinite(a) && a > 0 ? sum + a : sum;
          }, 0)
        : 0;
      const pureOfficeSqmC2 = Array.isArray(rawLeasesC2)
        ? rawLeasesC2.reduce((sum: number, r: any) => {
            if (!r || typeof r !== 'object') return sum;
            const fl = String(r.floor ?? r.floor_label ?? '').trim();
            const useTxt = String(r.use ?? r.tenant_type ?? '').trim();
            if (/지하|^\s*B\d/i.test(fl)) return sum;
            if (/주차장|기계실|전기실|발전기실|로비|근린생활|근생|상가|리테일/.test(useTxt)) return sum;
            const a = !r.area_sqm_is_proxy ? Number(r.area_sqm ?? r.areaSqm ?? r.exclusive_area_sqm ?? 0) : 0;
            return Number.isFinite(a) && a > 0 ? sum + a : sum;
          }, 0)
        : 0;
      const cmpUsableSqmC2 = officeLeasesSqmC2 > 0 ? officeLeasesSqmC2 : (gfaSqmC2 || null);
      const cmpScopeNoteC2 =
        officeLeasesSqmC2 > 0 && gfaSqmC2 > officeLeasesSqmC2
          ? '지상 업무공간 기준 · 지하 주차·기계실 제외'
          : null;
      const cmpVm = buildHqCostCompareVm({
        askingPriceKrw: askKrwC2,
        usableAreaSqm: cmpUsableSqmC2,
        officeOnlyAreaSqm: pureOfficeSqmC2 > 0 && pureOfficeSqmC2 < officeLeasesSqmC2 ? pureOfficeSqmC2 : null,
        areaScopeNote: cmpScopeNoteC2,
        benchmarkRentPerPyManwon: brokerC2.hq_benchmark_rent_per_py_manwon ?? null,
        benchmarkMonthlyRentManwon: brokerC2.hq_benchmark_monthly_rent_manwon ?? null,
        benchmarkSource: brokerC2.hq_benchmark_source ?? null,
        benchmarkAsOf: brokerC2.hq_benchmark_as_of ?? null,
        annualOwnershipRecurringCostKrw: brokerC2.hq_annual_ownership_cost_krw ?? null,
        ownershipCostNote: brokerC2.hq_ownership_cost_note ?? null,
      });
      if (cmpVm) {
        dataMap['hqCostCompare'] = {
          title: cmpVm.mode === 'numeric' ? '사옥 매입·임차 비용 비교' : '사옥 매입 검토를 위한 임차 기준비용',
          kicker: 'HQ COST COMPARE',
          overrideHeaderTitle: true,
          content: '',
          tables: [],
          metrics: {},
          v25HqCostCompare: cmpVm,
        };
      }
    }
  }

  const memoTextC2 = brokerMemoTextOf(input.doc.body, input.building);
  const postureMemoFlagsC2 = parseV25PostureMemoFlags(memoTextC2);
  const memoFactsC2 = resolveBrokerMemoFacts(input.doc.body, input.building);
  const overviewC2 = resolveOverviewSpecs(
    enrichment,
    ssotC2,
    input.doc.body?.heroCard,
    input.doc.body?.parcels,
    { building: input.building, core: input.core?.physical },
  );

  if (posture === 'development') {
    const rawLandZoningShares = (dataMap['land'] as any)?.zoningShares;
    const rawEnrichZoningShares = enrichment?.landUsePlan?.zoningShares;
    const normalizedZoningSharesC2 =
      Array.isArray(rawEnrichZoningShares) && rawEnrichZoningShares.length > 0
        ? rawEnrichZoningShares.map((s: any) => ({
            zone: String(s.zoneName ?? s.zone ?? ''),
            areaSqm: s.areaSqm != null ? Number(s.areaSqm) : undefined,
            sharePct: Number(s.ratioPct ?? s.sharePct ?? 0) || 0,
          }))
        : Array.isArray(rawLandZoningShares)
          ? rawLandZoningShares
          : null;
    const devVm = buildDevLandParcelVm({
      landAreaSqm: Number(ssotC2.land_area_sqm ?? enrichment?.landUsePlan?.lndpclAr ?? 0) || null,
      roadShareSqm: Number(brokerC2.road_share_sqm ?? ssotC2.road_share_sqm ?? 0) || null,
      roadShareIncludedInPrice:
        brokerC2.road_share_included_in_price !== undefined
          ? Boolean(brokerC2.road_share_included_in_price)
          : null,
      askingPriceKrw: askKrwC2,
      pnu: String(ssotC2.pnu ?? input.doc.body?.pnu ?? input.building?.pnu ?? ''),
      address: String(dualAddrForDeck.singleLine || ssotC2.address || input.building?.address || ''),
      zoningDistrict: String(overviewC2.zoning || ssotC2.zoning_district || input.building?.use_zone || ''),
      zoningShares: normalizedZoningSharesC2,
      parcels: Array.isArray(input.doc.body?.parcels) ? input.doc.body.parcels : null,
      otherLawsText: String(input.doc.body?.landUseConfirm?.otherLaws || enrichment?.landUsePlan?.otherLaws || ''),
      plannedFarPct: Number(brokerC2.planned_far_pct ?? memoFactsC2.development.maxFarPct ?? 0) || null,
      plannedGfaSqm:
        Number(brokerC2.planned_gfa_sqm ?? 0) ||
        (memoFactsC2.development.plannedGfaPyung ? memoFactsC2.development.plannedGfaPyung * 3.305785 : null),
      targetTotalScalePyeong: Number(input.doc.body?.developmentSpec?.targetScalePyeong ?? 0) || null,
      prelimDesignAttached: Boolean(
        brokerC2.prelim_design_attached ||
          postureMemoFlagsC2.prelimDesignAttached ||
          sequenceInput.dataAvailability?.hasBrokerRegulationImages,
      ),
      bulkSaleConfirmed: Boolean(brokerC2.bulk_sale_confirmed || postureMemoFlagsC2.bulkSaleConfirmed),
      evictionResponsibility: brokerC2.eviction_responsibility ?? null,
      roadWidthMeters: (() => {
        const directW = Number(enrichment?.landUsePlan?.roadWidthMeters ?? brokerC2.road_width_m ?? 0);
        if (Number.isFinite(directW) && directW > 0) return directW;
        const matches = Array.from(String(ssotC2.road_condition ?? '').matchAll(/(\d+(?:\.\d+)?)\s*m/gi))
          .map((m) => Number(m[1]))
          .filter((n) => Number.isFinite(n) && n > 0);
        return matches.length > 0 ? Math.min(...matches) : null;
      })(),
      roadConditionText: String(ssotC2.road_condition ?? ''),
      existingOccupancyNote: String(input.doc.body?.developmentSpec?.existing_occupancy ?? ''),
      existingTenantCount: Array.isArray(rawLeasesC2)
        ? rawLeasesC2.filter((r: any) => r && !r.is_vacant && !isNonLeasableLeaseRow(r)).length
        : null,
      handoverAgreementConfirmed:
        postureMemoFlagsC2.handoverAgreementConfirmed || Boolean(brokerC2.handover_agreement_confirmed),
      isBlind: isBlindInputC2,
    });
    dataMap['devParcel'] = {
      title: '개발 규모·필지 및 명도 검토',
      kicker: 'DEVELOPMENT SCALE',
      content: '',
      tables: [],
      metrics: {},
      vm: devVm,
    };
  }

  if (posture === 'trading') {
    const allCompsC2 = [
      ...(Array.isArray(enrichment?.comparableTransactions) ? enrichment.comparableTransactions : []),
      ...(Array.isArray(input.doc.body?.manual_comps) ? input.doc.body.manual_comps : []),
      ...(Array.isArray(brokerC2.market_comps) ? brokerC2.market_comps : []),
    ];
    const trVm = buildTradingValueAddVm({
      askingPriceKrw: askKrwC2,
      landAreaSqm: Number(ssotC2.land_area_sqm ?? enrichment?.landUsePlan?.lndpclAr ?? 0) || null,
      currentFarPct: Number(overviewC2.farNow ?? ssotC2.far_pct ?? 0) || null,
      pnu: String(ssotC2.pnu ?? input.doc.body?.pnu ?? input.building?.pnu ?? ''),
      address: String(dualAddrForDeck.singleLine || ssotC2.address || input.building?.address || ''),
      zoningDistrict: String(overviewC2.zoning || ssotC2.zoning_district || input.building?.use_zone || ''),
      builtYear: Number(ssotC2.completion_year ?? input.building?.built_year ?? 0) || null,
      seismicConfirmed: brokerC2.seismic_confirmed ?? null,
      evictionNote: postureMemoFlagsC2.handoverAgreementConfirmed
        ? '명도 합의 완료 (서면 조건 확인)'
        : (brokerC2.eviction_note ?? null),
      comparables: allCompsC2,
      currentMonthlyRentManwon: Number(ssotC2.monthly_rent_total_manwon ?? 0) || null,
      targetRentPerPyManwon: Number(brokerC2.target_rent_per_pyeong_manwon ?? 0) || null,
      expectedMonthlyRentManwon: Array.isArray(input.doc.body?.expected_rent_roll)
        ? (input.doc.body.expected_rent_roll as any[]).reduce(
            (s, r) => s + (Number(r?.monthlyRentManwon ?? r?.rent_manwon ?? 0) || 0),
            0,
          ) || null
        : null,
      grossFloorAreaSqm: gfaSqmC2 || null,
      vacantAreaSqm: Array.isArray(rawLeasesC2)
        ? rawLeasesC2.reduce((sum: number, r: any) => {
            if (!r || isNonLeasableLeaseRow(r)) return sum;
            const isVac = Boolean(r.is_vacant) || String(r.lease_state ?? '').trim() === '공실' || String(r.tenant_name ?? '').trim() === '공실';
            const a = Number(r.area_sqm ?? r.areaSqm ?? 0);
            return isVac && Number.isFinite(a) && a > 0 ? sum + a : sum;
          }, 0) || null
        : null,
      isBlind: isBlindInputC2,
    });
    dataMap['tradingValueAdd'] = {
      title: '가격 근거 및 가치개선 실사',
      kicker: 'VALUE-ADD & COMPS',
      mode: 'value_add',
      content: '',
      tables: [],
      metrics: {},
      v25TradingValueAdd: trVm,
    };
  }

  if (posture === 'operating') {
    const hotelMeta = resolveHotelOperating(input.doc.body, input.building);
    const hotelVm = buildHotelOpsVm({
      askingPriceKrw: askKrwC2,
      totalRooms: hotelMeta.total_rooms ?? brokerC2.total_rooms ?? null,
      soldRooms: hotelMeta.sold_rooms ?? brokerC2.sold_rooms ?? null,
      occPct: hotelMeta.occupancy_rate_pct ?? null,
      adrKrw: hotelMeta.adr_krw ?? null,
      revparKrw: hotelMeta.revpar_krw ?? null,
      annualRevenueKrw: hotelMeta.annual_revenue_krw ?? null,
      annualGopKrw: hotelMeta.annual_gop_krw ?? null,
      gopMarginPct: hotelMeta.gop_margin_pct ?? null,
      gopDefinitionConfirmed: brokerC2.gop_definition_confirmed ?? null,
      opsSource: hotelMeta.source ?? brokerC2.hotel_ops_source ?? null,
      opsPeriod: hotelMeta.period ?? brokerC2.hotel_ops_period ?? null,
      licenseType:
        hotelMeta.license_type ??
        brokerC2.lodging_license_type ??
        postureMemoFlagsC2.lodgingLicenseType,
      roomMixNote: hotelMeta.room_mix ?? brokerC2.room_mix_note ?? null,
      lastRenovationYear: hotelMeta.last_renovation_year ?? brokerC2.last_renovation_year ?? null,
      operatingStructure:
        postureMemoFlagsC2.operatingStructure ??
        (hotelMeta.operating_model === 'direct'
          ? '직영'
          : hotelMeta.operating_model === 'management_contract'
            ? '위탁'
            : hotelMeta.operating_model === 'lease'
              ? '임대'
              : brokerC2.operating_structure ?? null),
      contractRemainingNote: brokerC2.management_contract_remaining ?? null,
      terminationTerms: brokerC2.management_termination_terms ?? null,
      ffeReserveNote: brokerC2.ffe_employment_note ?? null,
      brokerExtras: brokerC2,
    });
    dataMap['hotelOps'] = {
      title: '운영 실적 및 운영 구조',
      kicker: 'OPERATING PERFORMANCE',
      content: '',
      tables: [],
      metrics: {},
      vm: hotelVm,
    };
    if (dataMap['location']) {
      (dataMap['location'] as any).lodgingDemandNote =
        '숙박 수요·입지 점검: 공항·역세권 접근성, 관광·업무 배후 수요 및 인접 숙박시설 공급 현황 실사 확인';
    }
  }
}
