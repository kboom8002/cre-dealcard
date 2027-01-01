import { sqmToPyeong, formatPyeong } from '@/lib/utils/area-conversion';
import { normalizeBuildingRegister } from '@/lib/external/building-register-normalize';
import { isNonLeasableLeaseRow, resolveLeaseOccupancy, summarizeLeaseOccupancy, sumLeasedRentRoll } from '../../lease-vacancy';
import { buildYieldSetFromBody } from '../../yield-set';
import { resolveHotelOperating } from '../binder/broker-memo-facts';
import { resolveBasicImLayoutProfile } from '../basic-im-layout-profile';

export interface SummaryAutoStat {
  label: string;
  value: string;
  unit?: string;
  sub?: string;
}

export interface SummaryMetricsBuilderParams {
  posture: string;
  body: Record<string, any> | null | undefined;
  building: Record<string, any> | null | undefined;
  enrichment?: { buildingRegister?: unknown } | null;
  brokerCompsSummaryCards?: Array<{ label?: string; value?: unknown }> | null;
}

export interface SummaryMetricsBuilderResult {
  metrics: SummaryAutoStat[];
  hasBrokerInput?: boolean;
  brokerProvenanceNote?: string;
}

/**
 * SSoT / body / building / normalized buildingRegister에서 요약 슬라이드 6대 KPI를 자동 구성한다.
 */
export function buildSummaryAutoMetrics(params: SummaryMetricsBuilderParams): SummaryMetricsBuilderResult {
  const { posture, body, building, enrichment, brokerCompsSummaryCards } = params;
  const isV25 = resolveBasicImLayoutProfile(body) === 'v2.5';
  const ssot = (body?.ssot_summary ?? {}) as Record<string, any>;
  const bldg = (building ?? {}) as Record<string, any>;
  const normReg = normalizeBuildingRegister(enrichment?.buildingRegister);
  const autoStats: SummaryAutoStat[] = [];

  const fmtManwonSummary = (manwon: number): string => {
    const eokSuffix = isV25 ? '억 원' : '억원';
    const manSuffix = isV25 ? '만 원' : '만원';
    if (manwon >= 100_000) {
      const eok = Math.floor(manwon / 10_000);
      const rem = Math.round(manwon % 10_000);
      return rem > 0
        ? `${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}${manSuffix}`
        : `${eok.toLocaleString('ko-KR')}${eokSuffix}`;
    }
    if (manwon >= 10_000) {
      const isWhole = manwon % 10_000 === 0;
      return `${Number((manwon / 10_000).toFixed(isWhole ? 0 : 1)).toLocaleString('ko-KR', {
        maximumFractionDigits: isWhole ? 0 : 1,
      })}${eokSuffix}`;
    }
    return `${Math.round(manwon).toLocaleString('ko-KR')}${manSuffix}`;
  };
  const fmtUnitManwonPerPyeong = (askManwon: number, areaSqm: number): { unitMan: number; display: string } => {
    const canonPy = Math.round(sqmToPyeong(areaSqm) * 100) / 100;
    const unitMan = canonPy > 0 ? Math.round(Math.round((askManwon * 10_000) / canonPy) / 10_000) : 0;
    if (unitMan >= 10_000) {
      const eok = Math.floor(unitMan / 10_000);
      const rem = unitMan % 10_000;
      return {
        unitMan,
        display: rem > 0
          ? `${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}만 원/평`
          : `${eok.toLocaleString('ko-KR')}억 원/평`,
      };
    }
    return { unitMan, display: `${unitMan.toLocaleString('ko-KR')}만 원/평` };
  };

  if (ssot.price_band) {
    autoStats.push({ label: '매매 희망가', value: ssot.price_band });
  } else if (ssot.asking_price_manwon) {
    const val = Number(ssot.asking_price_manwon);
    autoStats.push({ label: '매매 희망가', value: fmtManwonSummary(val) });
  }

  const autoYs = buildYieldSetFromBody((body ?? {}) as Record<string, any>);
  const asIsPct = autoYs.grossYieldNetOfDeposit;
  const stabilizedSub =
    autoYs.stabilized && autoYs.stabilized.kind !== 'reserve_excluded' && autoYs.stabilized.value > 0
      ? `가정 기대 ${autoYs.stabilized.value.toFixed(2)}% (증빙 필요)`
      : undefined;

  const gfaNumForTr = Number(ssot.total_gross_area_sqm ?? bldg.total_gross_area_sqm ?? 0);
  const trLeasesAll = Array.isArray(body?.floor_leases) ? body.floor_leases : [];
  const trSummed = posture === 'trading' ? sumLeasedRentRoll(trLeasesAll.filter(Boolean)) : null;
  const trMonthlyRent = trSummed?.monthlyRentManwon ?? 0;
  const trActiveSqm = trLeasesAll
    .filter((r: any) => r && !isNonLeasableLeaseRow(r) && resolveLeaseOccupancy(r) === '임대중')
    .reduce((s: number, r: any) => s + (Number(r.area_sqm) || 0), 0);
  const trLeasableSqm = trLeasesAll
    .filter((r: any) => r && !isNonLeasableLeaseRow(r))
    .reduce((s: number, r: any) => s + (Number(r.area_sqm) || 0), 0);
  const trPartialPct =
    posture === 'trading' && gfaNumForTr > 0 && trActiveSqm > 0 && trActiveSqm < gfaNumForTr * 0.85
      ? Math.round((trActiveSqm / gfaNumForTr) * 1000) / 10
      : 0;
  const trAskManEarly = Number(ssot.asking_price_manwon ?? body?.asking_price_manwon ?? 0);
  const trDepManEarly = Math.round(autoYs.assumptions.depositKrw / 10_000);
  const trNetBuyManEarly = trAskManEarly > trDepManEarly ? trAskManEarly - trDepManEarly : trAskManEarly;

  if (asIsPct != null && asIsPct > 0) {
    autoStats.push({
      label: '실투자 수익률',
      value: `${asIsPct.toFixed(2)}%`,
      sub:
        stabilizedSub ??
        (posture === 'trading'
          ? isV25
            ? trMonthlyRent > 0 && trNetBuyManEarly > 0
              ? `연 ${Number(((trMonthlyRent * 12) / 10_000).toFixed(3)).toLocaleString('ko-KR')}억 ÷ 실투입액 ${Number((trNetBuyManEarly / 10_000).toFixed(1)).toLocaleString('ko-KR')}억 · 운영비 차감 전`
              : trMonthlyRent > 0
                ? `월 ${trMonthlyRent.toLocaleString('ko-KR')}만 · 운영비 차감 전`
                : '운영비 차감 전 · 보증금 승계'
            : trMonthlyRent > 0 && trPartialPct > 0
              ? `월 ${trMonthlyRent.toLocaleString('ko-KR')}만 · 면적임대 ${Math.round(trPartialPct)}% · 운영비 차감 전 · 미검증`
              : trMonthlyRent > 0
                ? `월 ${trMonthlyRent.toLocaleString('ko-KR')}만 · 운영비 차감 전 · 미검증`
                : trPartialPct > 0
                  ? `면적임대 약 ${Math.round(trPartialPct)}% 기준 · 운영비 차감 전 · 미검증`
                  : '운영비 차감 전 · 중개인·미검증'
          : '운영비 차감 전 · 보증금 승계'),
    });
  } else if (autoYs.stabilized && autoYs.stabilized.kind !== 'reserve_excluded' && autoYs.stabilized.value > 0) {
    autoStats.push({
      label: `${autoYs.stabilized.label || '기대수익률'} (참고)`,
      value: `${autoYs.stabilized.value.toFixed(2)}%`,
      sub: '추정치 · 증빙 필요',
    });
  } else if (posture === 'income' || posture === 'trading') {
    const vacCheck = Number(ssot.vacancy_pct ?? 0);
    if (vacCheck >= 100) {
      autoStats.push({ label: '현행 임대수입', value: '없음 (전층 공실)' });
    }
  }

  const gfaNum = Number(ssot.total_gross_area_sqm ?? bldg.total_gross_area_sqm ?? normReg.totalArea ?? 0);
  if (Number.isFinite(gfaNum) && gfaNum > 0 && posture !== 'development' && posture !== 'operating') {
    autoStats.push({ label: '연면적', value: `${Number(gfaNum.toFixed(1)).toLocaleString()}㎡` });
  } else if (posture !== 'development' && posture !== 'operating' && ssot.size_signal) {
    autoStats.push({ label: '연면적', value: ssot.size_signal });
  } else if (posture !== 'development' && posture !== 'operating' && bldg.total_area_pyeong) {
    autoStats.push({ label: '연면적', value: `${bldg.total_area_pyeong}평` });
  }

  const landNum = Number(ssot.land_area_sqm ?? ssot.plat_area_sqm ?? bldg.land_area_sqm ?? normReg.platArea ?? 0);
  if (Number.isFinite(landNum) && landNum > 0 && posture !== 'operating') {
    autoStats.push({ label: '대지면적', value: `${Number(landNum.toFixed(1)).toLocaleString()}㎡` });
  }

  if (posture === 'development') {
    const askForDev = Number(ssot.asking_price_manwon ?? body?.asking_price_manwon ?? 0);
    if (askForDev > 0 && landNum > 0) {
      const { display } = fmtUnitManwonPerPyeong(askForDev, landNum);
      autoStats.push({
        label: '토지 평당 매매가',
        value: display,
      });
    }
    const parcelsArr = Array.isArray(body?.parcels) ? body.parcels : [];
    const zoningStr = String(ssot.zoning ?? bldg.zoning ?? ssot.use_zone ?? bldg.use_zone ?? '').trim();
    if (parcelsArr.length > 1 || zoningStr) {
      autoStats.push({
        label: '필지 · 용도지역',
        value: parcelsArr.length > 1 ? `${parcelsArr.length}필지 통합` : zoningStr,
        ...(parcelsArr.length > 1 && zoningStr ? { sub: zoningStr } : {}),
      });
    }
    const devFeas = (body?.dev_feasibility ?? body?.developmentSpec ?? {}) as Record<string, any>;
    const farTarget = Number(devFeas.target_far_pct ?? devFeas.max_far_pct ?? devFeas.maxFAR ?? 0);
    const farAreaPy = landNum > 0 && farTarget > 0 ? sqmToPyeong(landNum) * (farTarget / 100) : 0;
    const farBasisStr = String(devFeas.far_basis ?? '').trim();
    if (farTarget > 0) {
      autoStats.push({
        label: isV25 ? '검토 용적률 (가정)' : '검토 용적률 (미확정)',
        value: isV25 ? `약 ${farTarget}%` : `약 ${farTarget}% (가정)`,
        sub: farBasisStr || (farAreaPy > 0 ? `용적률 산정 약 ${Math.round(farAreaPy)}평 · 인허가 미확정` : '사업성 가정 · 인허가 미확정'),
      });
    }
    const targetGfaPy = Number(devFeas.target_gfa_pyeong ?? devFeas.targetScalePyeong ?? 0);
    const excludedPy = targetGfaPy > farAreaPy && farAreaPy > 0 ? targetGfaPy - farAreaPy : 0;
    if (targetGfaPy > 0) {
      autoStats.push({
        label: '검토 신축 연면적',
        value: `약 ${Math.round(targetGfaPy).toLocaleString('ko-KR')}평`,
        sub:
          excludedPy > 0 && farAreaPy > 0
            ? isV25
              ? `지상(용적률 산입) 약 ${Math.round(farAreaPy)}평 + 지하 등 미산입 약 ${Math.round(excludedPy)}평`
              : `용적률 산정 약 ${Math.round(farAreaPy)}평 + 제외 약 ${Math.round(excludedPy)}평 (가정)`
            : '지하층 포함 검토안 (가정)',
      });
    } else if (Number.isFinite(gfaNum) && gfaNum > 0) {
      autoStats.push({ label: '현황 연면적', value: `${Number(gfaNum.toFixed(1)).toLocaleString()}㎡` });
    }
  }

  let hasBrokerInput: boolean | undefined;
  let brokerProvenanceNote: string | undefined;

  if (posture === 'operating') {
    const hotel = resolveHotelOperating(body, building);
    const scaleSubParts = [
      landNum > 0 ? `대지 ${formatPyeong(landNum, 1)}평` : '',
      gfaNum > 0 ? `연면적 ${formatPyeong(gfaNum, 1)}평` : '',
    ].filter(Boolean);
    if (Number(hotel.total_rooms) > 0) {
      autoStats.push({
        label: '총 객실 수',
        value: `${hotel.total_rooms}실`,
        ...(scaleSubParts.length > 0 ? { sub: scaleSubParts.join(' · ') } : {}),
      });
    }
    if (Number(hotel.adr_krw) > 0) {
      autoStats.push({
        label: 'ADR (판매객실 평균요금)',
        value: `${Number(hotel.adr_krw).toLocaleString('ko-KR')}원`,
        sub: '최근 12개월 평균 실적',
      });
    }
    if (hotel.occupancy_rate_pct != null && Number.isFinite(Number(hotel.occupancy_rate_pct))) {
      const occDisp = isV25
        ? `${Number(hotel.occupancy_rate_pct).toFixed(1)}%`
        : `${hotel.occupancy_rate_pct}%`;
      autoStats.push({
        label: 'OCC (가동률)',
        value: occDisp,
        sub:
          Number(hotel.revpar_krw) > 0
            ? `RevPAR ${Number(hotel.revpar_krw).toLocaleString('ko-KR')}원 (ADR × OCC)`
            : '최근 12개월 평균',
      });
    }
    if (Number(hotel.annual_revenue_krw) > 0) {
      autoStats.push({
        label: '연 객실 매출 (추정)',
        value: `약 ${(Number(hotel.annual_revenue_krw) / 1e8).toFixed(1)}${isV25 ? '억 원' : '억원'}`,
        sub: '365일 객실 매출 환산 기준',
      });
    }
    if (Number(hotel.annual_gop_krw) > 0) {
      if (isV25) {
        const gopEok = Number(hotel.annual_gop_krw) / 1e8;
        const gopStr = gopEok.toFixed(Math.abs(Math.round(gopEok * 100) % 10) > 0 ? 2 : 1);
        autoStats.push({
          label: '추정 영업총이익',
          value: `약 ${gopStr}억 원`,
          sub:
            hotel.gop_margin_pct != null && Number.isFinite(Number(hotel.gop_margin_pct))
              ? `영업총이익률 ${Number(hotel.gop_margin_pct).toFixed(1)}% · 수수료·적립금 차감 전`
              : '영업총이익률 적용 기준',
        });
      } else {
        autoStats.push({
          label: '추정 영업이익',
          value: `약 ${(Number(hotel.annual_gop_krw) / 1e8).toFixed(1)}억원`,
          sub:
            hotel.gop_margin_pct != null && Number.isFinite(Number(hotel.gop_margin_pct))
              ? `영업이익률 ${hotel.gop_margin_pct}% 적용 (수수료 확인 필요)`
              : '영업이익률 적용 기준',
        });
      }
    } else if (hotel.gop_margin_pct != null && Number.isFinite(Number(hotel.gop_margin_pct))) {
      autoStats.push({
        label: isV25 ? '영업총이익률' : '영업이익률',
        value: `${hotel.gop_margin_pct}%`,
        sub: isV25 ? '운영사 제시 기준 (미검증)' : '운영사 제시 기준',
      });
    } else if (hotel.operator_name) {
      autoStats.push({ label: '운영사', value: String(hotel.operator_name) });
    }
    hasBrokerInput = true;
    brokerProvenanceNote = isV25
      ? '※ 객실·수익 지표는 운영사 제공 최근 12개월 자료(미검증) 기준이며, 영업총이익은 위탁수수료·비품교체적립금 차감 전 수치로 실사 확인이 필요합니다.'
      : '※ 객실·수익 지표는 운영사 제공 최근 12개월 자료(미검증) 기준이며, 영업이익률(위탁수수료 차감 여부·산출 범위)은 실사 시 확인합니다.';
  }

  const askMan = Number(ssot.asking_price_manwon ?? body?.asking_price_manwon ?? 0);
  const depMan = Math.round(autoYs.assumptions.depositKrw / 10_000);
  if (posture !== 'owner_occupied' && Number.isFinite(askMan) && askMan > 0 && depMan > 0 && askMan > depMan) {
    const eqMan = askMan - depMan;
    autoStats.push({
      label: isV25 ? '보증금 승계 후 실투입액' : '보증금 차감 매입가',
      value: fmtManwonSummary(eqMan),
    });
  }

  if (posture === 'owner_occupied') {
    const vacVal = Number(ssot.vacancy_pct ?? 0);
    autoStats.push({ label: '점유 현황', value: vacVal === 0 ? '매도인 자가사용' : `${vacVal}%` });
  } else if (posture !== 'operating' && posture !== 'development') {
    const floorLeasesForVac = Array.isArray(body?.floor_leases) ? body.floor_leases.filter(Boolean) : [];
    const liveOccSummary = floorLeasesForVac.length > 0 ? summarizeLeaseOccupancy(floorLeasesForVac) : null;
    if (liveOccSummary && liveOccSummary.vacancyPct !== null) {
      const vacVal = liveOccSummary.vacancyPct;
      const confirmedLeasable = liveOccSummary.total - liveOccSummary.ownerUse;
      const basisSub =
        liveOccSummary.unconfirmed > 0
          ? `확인된 ${confirmedLeasable}개 호실 기준 (미확인 ${liveOccSummary.unconfirmed}호실 제외)`
          : undefined;
      if (vacVal >= 100 && !autoStats.some((s) => s.label === '현행 임대수입')) {
        autoStats.push({ label: '공실 현황', value: '100% 공실', ...(basisSub ? { sub: basisSub } : {}) });
      } else if (vacVal < 100) {
        autoStats.push({ label: '공실 현황', value: `${vacVal}%`, ...(basisSub ? { sub: basisSub } : {}) });
      }
    } else if (ssot.vacancy_signal) {
      autoStats.push({ label: '공실 현황', value: ssot.vacancy_signal });
    } else if (ssot.vacancy_pct != null) {
      const vacVal = Number(Number(ssot.vacancy_pct).toFixed(1));
      if (vacVal >= 100 && !autoStats.some((s) => s.label === '현행 임대수입')) {
        autoStats.push({ label: '공실 현황', value: '100% 공실' });
      } else if (vacVal < 100) {
        autoStats.push({ label: '공실 현황', value: `${vacVal}%` });
      }
    }
  }

  if (autoStats.length < 6 && posture === 'owner_occupied') {
    const parkSpaces = Number(bldg.parking_spaces ?? ssot.parking_spaces ?? bldg.parking_count ?? ssot.parking_count ?? 0);
    if (Number.isFinite(parkSpaces) && parkSpaces > 0) {
      autoStats.push({ label: '주차 대수', value: `${parkSpaces}대` });
    }
  }

  const askForLandUnit = Number(ssot.asking_price_manwon ?? body?.asking_price_manwon ?? 0);
  if (autoStats.length < 6 && posture !== 'trading' && askForLandUnit > 0 && landNum > 0 && !autoStats.some((s) => s.label.includes('평당'))) {
    const { display } = fmtUnitManwonPerPyeong(askForLandUnit, landNum);
    autoStats.push({
      label: '토지 평당 매매가',
      value: display,
    });
  }

  if (posture === 'trading' && askForLandUnit > 0 && landNum > 0) {
    const { unitMan: landPyManTr, display: landPyDisplayTr } = fmtUnitManwonPerPyeong(askForLandUnit, landNum);
    const compsGapTr = String(brokerCompsSummaryCards?.find?.((c) => c.label === '괴리율')?.value || '').trim();
    const trAskStat = autoStats.find((s) => s.label === '매매 희망가');
    const trLandAreaStat = autoStats.find((s) => s.label === '대지면적');
    const trGfaStat = autoStats.find((s) => s.label === '연면적');
    const trYieldStat = autoStats.find((s) => s.label.includes('수익률'));
    const trLandUnitStat: SummaryAutoStat = {
      label: '토지 평당 매매가',
      value: landPyDisplayTr,
      sub: `${landPyManTr.toLocaleString('ko-KR')}만 원/평`,
    };
    const trCompsStat: SummaryAutoStat | null = compsGapTr
      ? {
          label: isV25 ? '미검증 거래 3건 대비' : '인근 실거래 대비',
          value: isV25 ? compsGapTr.replace(/^-/, '−') : compsGapTr,
          sub: isV25 ? '중개인 제공 · 개별 특성 미조정' : '중개인·실거래 3건 평균(미검증)',
        }
      : null;
    const reorderedTr = [trAskStat, trLandUnitStat, trCompsStat, trLandAreaStat, trGfaStat, trYieldStat].filter(
      (s): s is SummaryAutoStat => Boolean(s),
    );
    if (reorderedTr.length >= 4) {
      autoStats.splice(0, autoStats.length, ...reorderedTr);
    }
  }

  const floorLeasesPost = Array.isArray(body?.floor_leases) ? body.floor_leases.filter(Boolean) : [];
  const leaseOccPost = floorLeasesPost.length > 0 ? summarizeLeaseOccupancy(floorLeasesPost) : null;
  const vacCheckPost = Number(ssot.vacancy_pct ?? 0);
  const isIncomeAllVacantPost =
    posture === 'income' &&
    (vacCheckPost >= 100 || (leaseOccPost !== null && leaseOccPost.leased === 0 && leaseOccPost.vacant > 0));
  if (isIncomeAllVacantPost && gfaNum > 0) {
    const filteredVac = autoStats.filter((s) => s.label !== '주차 대수' && s.label !== '임대 현황');
    while (filteredVac.length >= 6) filteredVac.pop();
    if (filteredVac.length < 5 && bldg.built_year && !filteredVac.some((s) => s.label === '준공연도')) {
      filteredVac.push({ label: '준공연도', value: `${bldg.built_year}년` });
    }
    if (isV25) {
      const vacSince = String(body?.broker_extras?.vacancy_since ?? '').trim();
      filteredVac.push({
        label: '임대 · 승계 현황',
        value: vacSince ? `공실 개시 ${vacSince} · 보증금 없음` : '임차인 없음 · 승계 보증금 없음',
      });
    } else {
      filteredVac.push({
        label: '임대 현황',
        value: `전 층 공실 · ${formatPyeong(gfaNum, 1)}평(${Math.round(gfaNum).toLocaleString('ko-KR')}㎡)`,
      });
    }
    autoStats.splice(0, autoStats.length, ...filteredVac);
  }

  if (autoStats.length < 6 && bldg.built_year && !autoStats.some((s) => s.label === '준공연도')) {
    autoStats.push({ label: '준공연도', value: `${bldg.built_year}년` });
  }
  if (autoStats.length < 6 && !autoStats.some((s) => s.label === '주차 대수')) {
    const parkSpaces = Number(bldg.parking_spaces ?? ssot.parking_spaces ?? bldg.parking_count ?? ssot.parking_count ?? 0);
    if (Number.isFinite(parkSpaces) && parkSpaces > 0) {
      autoStats.push({ label: '주차 대수', value: `${parkSpaces}대` });
    }
  }
  if (autoStats.length < 6 && ssot.area_signal && !autoStats.some((s) => s.label === '소재지')) {
    autoStats.push({ label: '소재지', value: ssot.area_signal });
  } else if (autoStats.length < 6 && bldg.area_signal && !autoStats.some((s) => s.label === '소재지')) {
    autoStats.push({ label: '소재지', value: bldg.area_signal });
  }

  if (autoStats.length < 4) {
    if (bldg.built_year && !autoStats.some((s) => s.label === '준공연도')) {
      autoStats.push({ label: '준공연도', value: `${bldg.built_year}년` });
    }
    if (bldg.floors_above && !autoStats.some((s) => s.label === '규모')) {
      const floorStr = bldg.floors_below ? `B${bldg.floors_below}/F${bldg.floors_above}` : `${bldg.floors_above}층`;
      autoStats.push({ label: '규모', value: floorStr });
    }
    if (bldg.asset_type && !autoStats.some((s) => s.label === '자산유형')) {
      autoStats.push({ label: '자산유형', value: bldg.asset_type });
    }
  }

  return {
    metrics: autoStats,
    ...(hasBrokerInput ? { hasBrokerInput: true } : {}),
    ...(brokerProvenanceNote ? { brokerProvenanceNote } : {}),
  };
}
