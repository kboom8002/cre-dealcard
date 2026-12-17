import { splitFloorAndUnit } from '../../floor-unit-resolver';
import { sortRentRollTopDown } from '../archetypes/a24-rentroll-stacking';

export interface RentRollPaginationParams {
  baseRentRoll: Record<string, any>;
  floorLeases: any[];
  rentRollSlideCount: number;
  isV25?: boolean;
}

export interface RentRollPaginationResult {
  paginatedPrimary: Record<string, any>;
  continuationSlides: Array<{ dataKey: string; data: Record<string, any> }>;
}

/**
 * 다중 페이지 렌트롤 분할 시 1면 상한(11/14) 및 고아 행(1~3행) 방지 균등 분할을 적용해
 * `rentRoll` + `rentRoll_1..N` 슬라이드 데이터를 생성한다. 1면에 수용 가능하면 null 반환.
 */
export function paginateRentRollSlides(params: RentRollPaginationParams): RentRollPaginationResult | null {
  const { baseRentRoll: baseRr, floorLeases, rentRollSlideCount: rrSlideCnt, isV25 = false } = params;
  const subLbl = isV25 ? '본 면 소계' : '소계';
  const subDispLbl = isV25 ? '본 면 소계 (다음 면 계속)' : '소계 (다음 면 계속)';
  const totLbl = isV25 ? '전체 합계' : '합계';
  if (!Array.isArray(baseRr.tableRows)) return null;

  const allRrRows = sortRentRollTopDown(
    (baseRr.tableRows as any[][]).filter((r) => !/합계|총계|소계|Total|Summary/i.test(String(r?.[0] ?? '').trim())),
    () => false,
  );
  const physFlCnt = new Set(
    floorLeases.map((l: any) => splitFloorAndUnit(String(l?.floor ?? ''), l?.unit_label ?? l?.unit_number ?? l?.unit).floorKey),
  ).size;
  const hasPlan = Array.isArray(baseRr.brokerPostAcquisitionPlan) && baseRr.brokerPostAcquisitionPlan.length > 0;
  const p1Cap = physFlCnt >= 11 && allRrRows.length > physFlCnt && allRrRows.length > 11 ? 11 : hasPlan ? 11 : 14;
  if (allRrRows.length <= p1Cap) return null;

  const orphanTail = allRrRows.length - p1Cap;
  // Prevent 1~3 row orphan continuation slides on 2-page rent rolls by splitting evenly (e.g. 15 -> 8 + 7 instead of 14 + 1)
  const splitAt =
    rrSlideCnt === 2 && orphanTail >= 1 && orphanTail <= 3 && allRrRows.length >= 8
      ? Math.ceil(allRrRows.length / 2)
      : p1Cap;

  const p1Rows = allRrRows.slice(0, splitAt);
  const restRows = allRrRows.slice(splitAt);
  const savedPlan = baseRr.brokerPostAcquisitionPlan;
  const savedPlanTitle = baseRr.brokerPostAcquisitionTitle;

  const paginatedPrimary: Record<string, any> = {
    ...baseRr,
    title: `층별 임대차 현황 (1/${rrSlideCnt})`,
    tableRows: p1Rows,
    tables: [{ headers: baseRr.tableHead ?? [], rows: p1Rows }],
    fullTableRowsForStacking: allRrRows,
    fullTableRowsForColumns: allRrRows,
    summaryRowLabel: subLbl,
    summaryRowDisplayLabel: subDispLbl,
    brokerPostAcquisitionPlan: undefined,
    ...(baseRr.expiryDistributionNote
      ? {
          rentrollFactsNote:
            String(baseRr.rentrollFactsNote || '')
              .replace(
                new RegExp(
                  `(?:\\s*·\\s*)?${String(baseRr.expiryDistributionNote).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
                ),
                '',
              )
              .trim() || undefined,
        }
      : {}),
  };

  const continuationSlides: Array<{ dataKey: string; data: Record<string, any> }> = [];
  for (let p = 1; p < rrSlideCnt; p++) {
    const isLastPage = p === rrSlideCnt - 1;
    const sliceStart = (p - 1) * 18;
    const pageRows = isLastPage ? restRows.slice(sliceStart) : restRows.slice(sliceStart, sliceStart + 18);
    continuationSlides.push({
      dataKey: `rentRoll_${p}`,
      data: {
        ...baseRr,
        title: `층별 임대차 현황 (${p + 1}/${rrSlideCnt})`,
        tableRows: pageRows,
        tables: [{ headers: baseRr.tableHead ?? [], rows: pageRows }],
        hideStackingPlan: true,
        commonNote: undefined,
        fullTableRowsForColumns: allRrRows,
        fullTableRowsForSummary: isLastPage ? allRrRows : undefined,
        summaryRowLabel: isLastPage ? totLbl : subLbl,
        summaryRowDisplayLabel: isLastPage ? undefined : subDispLbl,
        brokerPostAcquisitionPlan: isLastPage ? savedPlan : undefined,
        brokerPostAcquisitionTitle: isLastPage ? savedPlanTitle : undefined,
      },
    });
  }

  return { paginatedPrimary, continuationSlides };
}
