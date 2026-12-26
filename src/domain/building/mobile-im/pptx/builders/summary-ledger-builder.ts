import { sqmToPyeong } from '@/lib/utils/area-conversion';
import { isNonLeasableLeaseRow, resolveLeaseOccupancy, summarizeLeaseOccupancy, sumLeasedRentRoll } from '../../lease-vacancy';
import { buildYieldSetFromBody } from '../../yield-set';
import { resolveBasicImLayoutProfile } from '../basic-im-layout-profile';

export interface SummaryLedgerBuilderParams {
  posture: string;
  body: Record<string, any> | null | undefined;
  building: Record<string, any> | null | undefined;
  brokerCompsSummaryCards?: Array<{ label?: string; value?: unknown }> | null;
}

/**
 * Builds the 6-row right-hand Complementary Ledger for `deal_sheet_compact` summary slides.
 * Uses only normalized snake_case SSOT keys (no raw building register camelCase keys).
 */
export function buildSummaryComplementaryLedgerRows(
  params: SummaryLedgerBuilderParams,
): Array<[string, string]> {
  const { posture, body, building, brokerCompsSummaryCards } = params;
  const isV25 = resolveBasicImLayoutProfile(body) === 'v2.5';
  const ssotL = (body?.ssot_summary ?? {}) as Record<string, any>;
  const bldgL = (building ?? {}) as Record<string, any>;
  const askL = Number(ssotL.asking_price_manwon ?? bldgL.asking_price_manwon ?? body?.asking_price_manwon ?? 0);
  const landL = Number(ssotL.land_area_sqm ?? ssotL.plat_area_sqm ?? bldgL.land_area_sqm ?? 0);
  const gfaL = Number(ssotL.total_gross_area_sqm ?? bldgL.total_gross_area_sqm ?? bldgL.total_area_sqm ?? 0);
  const compRows: Array<[string, string]> = [];

  const fmtLedgerMoney = (manwon: number): string => {
    if (manwon >= 100_000) {
      const eok = Math.floor(manwon / 10_000);
      const rem = Math.round(manwon % 10_000);
      return rem > 0
        ? `${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}만 원`
        : `${eok.toLocaleString('ko-KR')}억 원`;
    }
    if (manwon >= 10_000) {
      return `${Number((manwon / 10_000).toFixed(1)).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}억 원`;
    }
    return `${Math.round(manwon).toLocaleString('ko-KR')}만 원`;
  };
  const fmtLedgerUnitPerPy = (askManwon: number, areaSqm: number): string => {
    const canonPy = Math.round(sqmToPyeong(areaSqm) * 100) / 100;
    const uMan = canonPy > 0 ? Math.round(Math.round((askManwon * 10_000) / canonPy) / 10_000) : 0;
    if (uMan >= 10_000) {
      const eok = Math.floor(uMan / 10_000);
      const rem = uMan % 10_000;
      return rem > 0
        ? `${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}만 원/평`
        : `${eok.toLocaleString('ko-KR')}억 원/평`;
    }
    return `${uMan.toLocaleString('ko-KR')}만 원/평`;
  };

  if (posture === 'trading') {
    const autoYsComp = buildYieldSetFromBody((body ?? {}) as Record<string, any>);
    const depManComp = Math.round(autoYsComp.assumptions.depositKrw / 10_000);
    if (askL > 0 && depManComp > 0 && askL > depManComp) {
      const eqManComp = askL - depManComp;
      compRows.push([
        isV25 ? '보증금 승계 후 실투입액' : '보증금 차감 매입가',
        fmtLedgerMoney(eqManComp),
      ]);
    }
    if (askL > 0 && gfaL > 0) {
      compRows.push(['연면적 평당 매매가', fmtLedgerUnitPerPy(askL, gfaL)]);
    }
    const bcrVal = Number(ssotL.bcr_pct ?? bldgL.bcr_pct ?? 0);
    const farVal = Number(ssotL.far_pct ?? bldgL.far_pct ?? 0);
    if (bcrVal > 0 && farVal > 0) {
      compRows.push(['건폐율 / 용적률', `${bcrVal}% / ${farVal}%`]);
    }
    const yr = Number(ssotL.built_year ?? bldgL.built_year ?? 0);
    const flA = Number(ssotL.floors_above ?? bldgL.floors_above ?? 0);
    const flB = Number(ssotL.floors_below ?? bldgL.floors_below ?? 0);
    if (yr > 0 || flA > 0) {
      const scalePart = flA > 0 ? (flB > 0 ? `지하 ${flB}층 · 지상 ${flA}층` : `지상 ${flA}층`) : '';
      compRows.push(['준공 · 규모', [yr > 0 ? `${yr}년` : '', scalePart].filter(Boolean).join(' · ')]);
    }
    const leaseArrTr = Array.isArray(body?.floor_leases) ? body.floor_leases : [];
    if (leaseArrTr.length > 0) {
      const activeTrRows = leaseArrTr.filter((r: any) => r && !isNonLeasableLeaseRow(r) && resolveLeaseOccupancy(r) === '임대중');
      const occTr = summarizeLeaseOccupancy(leaseArrTr.filter(Boolean));
      if (occTr.leased > 0) {
        const summed = sumLeasedRentRoll(leaseArrTr.filter(Boolean));
        const leasedSqmTr = activeTrRows.reduce((s: number, r: any) => s + (Number(r.area_sqm) || 0), 0);
        const leasableSqmTr = leaseArrTr
          .filter((r: any) => r && !isNonLeasableLeaseRow(r))
          .reduce((s: number, r: any) => s + (Number(r.area_sqm) || 0), 0);
        const occPctTr = leasableSqmTr > 0 ? (leasedSqmTr / leasableSqmTr) * 100 : 0;
        const partialPctTr = gfaL > 0 && leasedSqmTr > 0 && leasedSqmTr < gfaL * 0.85
          ? Math.round((leasedSqmTr / gfaL) * 100)
          : 0;
        const leaseScopeStr = isV25 && leasableSqmTr > 0 && leasedSqmTr < leasableSqmTr * 0.99
          ? `(임대 ${Math.round(leasedSqmTr).toLocaleString('ko-KR')}㎡ · 임대율 ${occPctTr.toFixed(1)}%)`
          : partialPctTr > 0
            ? `(임대 ${Math.round(leasedSqmTr).toLocaleString('ko-KR')}㎡·${partialPctTr}%)`
            : '';
        const depEokStr = fmtLedgerMoney(summed.depositManwon);
        compRows.push([
          '현행 임대차',
          `${occTr.leased}개 호실${leaseScopeStr} · 보증금 ${depEokStr} · 월 ${summed.monthlyRentManwon.toLocaleString('ko-KR')}만 원`,
        ]);
      }
    }
    const parkN = Number(bldgL.parking_spaces ?? ssotL.parking_spaces ?? 0);
    const elevN = Number(bldgL.elevators ?? ssotL.elevators ?? bldgL.elevator_count ?? ssotL.elevator_count ?? 0);
    if (parkN > 0 || elevN > 0) {
      const peVal = parkN > 0 && elevN > 0 ? `${parkN}대 / ${elevN}대` : parkN > 0 ? `${parkN}대` : `${elevN}대`;
      compRows.push(['주차 / 승강기', peVal]);
    }
  } else {
    if (askL > 0 && landL > 0) {
      compRows.push(['토지 평당 매매가', fmtLedgerUnitPerPy(askL, landL)]);
    }
    if (askL > 0 && gfaL > 0) {
      compRows.push(['연면적 평당 매매가', fmtLedgerUnitPerPy(askL, gfaL)]);
    }
    const bcrVal = Number(ssotL.bcr_pct ?? bldgL.bcr_pct ?? 0);
    const farVal = Number(ssotL.far_pct ?? bldgL.far_pct ?? 0);
    if (bcrVal > 0 && farVal > 0) {
      compRows.push(['건폐율 / 용적률', `${bcrVal}% / ${farVal}%`]);
    }
    const yr = Number(ssotL.built_year ?? bldgL.built_year ?? 0);
    const flA = Number(ssotL.floors_above ?? bldgL.floors_above ?? 0);
    const flB = Number(ssotL.floors_below ?? bldgL.floors_below ?? 0);
    if (yr > 0 || flA > 0) {
      const scalePart = flA > 0 ? (flB > 0 ? `지하 ${flB}층 · 지상 ${flA}층` : `지상 ${flA}층`) : '';
      compRows.push(['준공 · 규모', [yr > 0 ? `${yr}년` : '', scalePart].filter(Boolean).join(' · ')]);
    }
    const leaseArr = Array.isArray(body?.floor_leases) ? body.floor_leases : [];
    if (leaseArr.length > 0) {
      const occS = summarizeLeaseOccupancy(leaseArr.filter(Boolean));
      if (occS.leased > 0) {
        const summed = sumLeasedRentRoll(leaseArr.filter(Boolean));
        const depEokStr = fmtLedgerMoney(summed.depositManwon);
        compRows.push([
          '현행 임대차',
          `${occS.leased}개 호실 · 보증금 ${depEokStr} · 월 ${summed.monthlyRentManwon.toLocaleString('ko-KR')}만 원`,
        ]);
      } else {
        compRows.push(['임대차 구성', `임차 ${occS.leased} / 공실 ${occS.vacant}개 호실`]);
      }
    }
    const compsGap = brokerCompsSummaryCards?.find?.((c) => c.label === '괴리율')?.value;
    if (compsGap) {
      compRows.push(['인근 실거래 대비', `${String(compsGap)} (중개인·미검증)`]);
    } else if (bldgL.parking_spaces != null && Number(bldgL.parking_spaces) > 0) {
      compRows.push(['주차 대수', `${bldgL.parking_spaces}대`]);
    }
  }

  return compRows.slice(0, 6);
}
