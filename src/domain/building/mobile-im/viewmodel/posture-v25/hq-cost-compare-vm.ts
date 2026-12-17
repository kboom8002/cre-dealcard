/**
 * @file hq-cost-compare-vm.ts
 * @description 사옥형(owner_occupied) 조건부 자가 vs 임차 연 비용 비교 뷰모델 (v2.5 전용).
 *
 * 원칙:
 * - 동일 범위의 기준 임차료가 입력됐을 때만 생성한다(미입력 시 null → 슬라이드 자체 생략).
 * - 자가 보유 측 반복비용(대출이자·재산세·관리비)이 명시 입력될 때만 연 비용 차액을 계산한다.
 * - 10년 NPV, 임의 LTV, 임의 금리 가정은 절대 생성하지 않는다.
 */

import { formatPyeong, sqmToPyeong } from '@/lib/utils/area-conversion';

export interface HqCostCompareVm {
  mode: 'numeric' | 'verification';
  scopeLabel: string;
  leaseCard: {
    title: string;
    annualRentLabel: string;
    monthlyRentLabel: string;
    basisLine: string;
    sourceLine: string;
  };
  ownershipCard: {
    mode: 'numeric' | 'verification';
    title: string;
    annualCostLabel: string;
    askingPriceLabel: string;
    diffLine: string;
    noteLine: string;
  };
  checklistItems: Array<{ label: string; value: string }>;
  legalNotice: string;
}

function pos(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function fmtKrw(krw: number): string {
  const man = Math.round(krw / 10_000);
  if (Math.abs(man) >= 10_000) {
    if (man % 10_000 === 0) return `${(man / 10_000).toLocaleString('ko-KR')}억 원`;
    return `${(man / 10_000).toFixed(2)}억 원`;
  }
  return `${man.toLocaleString('ko-KR')}만 원`;
}

export function buildHqCostCompareVm(params: {
  askingPriceKrw: number;
  usableAreaSqm?: number | null;
  officeOnlyAreaSqm?: number | null;
  areaScopeNote?: string | null;
  benchmarkRentPerPyManwon?: number | null;
  benchmarkMonthlyRentManwon?: number | null;
  benchmarkSource?: string | null;
  benchmarkAsOf?: string | null;
  annualOwnershipRecurringCostKrw?: number | null;
  ownershipCostNote?: string | null;
}): HqCostCompareVm | null {
  const perPyMan = pos(params.benchmarkRentPerPyManwon);
  const explicitMonthlyMan = pos(params.benchmarkMonthlyRentManwon);
  const areaSqm = pos(params.usableAreaSqm) ?? 0;
  const areaPy = areaSqm > 0 ? sqmToPyeong(areaSqm) : 0;
  const officeOnlySqm = pos(params.officeOnlyAreaSqm);
  const hasOfficeBreakdown =
    officeOnlySqm != null && areaSqm > officeOnlySqm + 1;
  const officeOnlyPy = hasOfficeBreakdown ? sqmToPyeong(officeOnlySqm) : 0;
  const scopeTag = typeof params.areaScopeNote === 'string' && params.areaScopeNote.trim()
    ? params.areaScopeNote.trim()
    : '';

  let monthlyLeaseKrw = 0;
  let basisLine = '';
  if (explicitMonthlyMan != null) {
    monthlyLeaseKrw = Math.round(explicitMonthlyMan * 10_000);
    basisLine = areaPy > 0
      ? `제시 월임대료 기준 (${scopeTag ? '지상 전체 ' : '비교 면적 '}${formatPyeong(areaSqm, 1)}평)`
      : '제시 월임대료 기준 (동일 사용 범위)';
  } else if (perPyMan != null && areaPy > 0) {
    monthlyLeaseKrw = Math.round(perPyMan * areaPy * 10_000);
    if (hasOfficeBreakdown) {
      const officeAnnualKrw = Math.round(perPyMan * officeOnlyPy * 10_000) * 12;
      basisLine = `지상 전체 ${formatPyeong(areaSqm, 1)}평 동일 단가(평당 월 ${perPyMan.toLocaleString('ko-KR')}만 원) 참고액 · 업무 2~5층(${Math.round(officeOnlySqm).toLocaleString('ko-KR')}㎡)만 적용 시 연 ${fmtKrw(officeAnnualKrw)}`;
    } else {
      basisLine = `평당 월 ${perPyMan.toLocaleString('ko-KR')}만 원 × ${scopeTag ? '지상 ' : ''}${formatPyeong(areaSqm, 1)}평 (${Math.round(areaSqm).toLocaleString('ko-KR')}㎡)`;
    }
  } else {
    return null;
  }

  const annualLeaseKrw = monthlyLeaseKrw * 12;
  const srcText = typeof params.benchmarkSource === 'string' && params.benchmarkSource.trim()
    ? params.benchmarkSource.trim()
    : '중개인 입력 인근 기준 임차료';
  const asOfText = typeof params.benchmarkAsOf === 'string' && params.benchmarkAsOf.trim()
    ? ` (${params.benchmarkAsOf.trim()})`
    : '';

  const confirmedOwnershipKrw = pos(params.annualOwnershipRecurringCostKrw);
  const askLabel = params.askingPriceKrw > 0 ? fmtKrw(params.askingPriceKrw) : '매매가 확인 필요';

  let ownershipCard: HqCostCompareVm['ownershipCard'];
  if (confirmedOwnershipKrw != null) {
    const diff = confirmedOwnershipKrw - annualLeaseKrw;
    const diffLine =
      diff === 0
        ? '연간 현금유출 동일 (자가 보유 vs 임차)'
        : diff > 0
          ? `자가 연 유출이 임차 대비 +${fmtKrw(diff)} 높음`
          : `임차 대비 자가 연 ${fmtKrw(Math.abs(diff))} 절감`;
    ownershipCard = {
      mode: 'numeric',
      title: '자가 사옥 매입·보유 (확인된 반복비 기준)',
      annualCostLabel: `연 ${fmtKrw(confirmedOwnershipKrw)}`,
      askingPriceLabel: `매매가 ${askLabel}`,
      diffLine,
      noteLine:
        typeof params.ownershipCostNote === 'string' && params.ownershipCostNote.trim()
          ? params.ownershipCostNote.trim()
          : '입력된 대출이자·재산세·관리비 합산 기준 (취득세·원금 상환 제외)',
    };
  } else {
    const breakEvenPctStr =
      params.askingPriceKrw > 0 && annualLeaseKrw > 0
        ? ((annualLeaseKrw / params.askingPriceKrw) * 100).toFixed(2)
        : null;
    ownershipCard = {
      mode: 'verification',
      title: '자가 사옥 매입·보유',
      annualCostLabel: '연간 보유비용: 금융·세무 조건 확정 후 산정',
      askingPriceLabel: breakEvenPctStr
        ? `매매가 ${askLabel} · 참고 임차료율 연 ${breakEvenPctStr}%`
        : `매매가 ${askLabel}`,
      diffLine:
        '대출 조건·취득세·재산세·유지관리비 확정 후 연간 보유비용을 산출해 임차 대비 차액을 비교합니다.',
      noteLine: breakEvenPctStr
        ? `※ 연 ${breakEvenPctStr}%는 수익률이 아닌 외부 참고 임차료 ÷ 매매가 비율이며, 임차 측 관리비·보증금 기회비용은 별도입니다.`
        : '※ 임차 측 관리비·보증금 기회비용은 별도 검토합니다.',
    };
  }

  const mode = ownershipCard.mode === 'numeric' ? 'numeric' : 'verification';

  const legalNotice =
    mode === 'numeric'
      ? '※ 자가 보유 반복비(이자·재산세·관리비)와 임차료 비교는 확인 기준이며 취득세·원금 상환 및 자산가치 변동은 별도 검토합니다.'
      : '※ 제시된 외부 임차료는 참고 기준이며 대출 조건·취득세·관리비 확인 후 자가 매입 총비용을 산정합니다.';

  const checklistItems: Array<{ label: string; value: string }> = [
    {
      label: '취득세 · 세무 조건',
      value: '취득세·법인 중과 제외 요건 및 건물분 부가세 별도 검토',
    },
    {
      label: '금융 조달 · 이자율',
      value: confirmedOwnershipKrw != null
        ? '확인된 대출이자·재산세·관리비 합산 기준 반영'
        : '금융기관 한도·금리 협의 후 연간 이자 부담 산정',
    },
    {
      label: '비교 면적 · 호가 조건',
      value: areaPy > 0
        ? hasOfficeBreakdown
          ? `업무 ${Math.round(officeOnlySqm!).toLocaleString('ko-KR')}㎡ + 1층 ${Math.round(areaSqm - officeOnlySqm!).toLocaleString('ko-KR')}㎡ 분리 · 호가 전용률 확인`
          : `${scopeTag ? '지상 업무공간 ' : ''}${formatPyeong(areaSqm, 1)}평 기준 · 인근 호가 전용률·관리비 확인`
        : '인근 임차 사례의 전용률·관리비 포함 여부 실사 대조',
    },
    {
      label: '초기 시설 · 장기 자산가치',
      value: '인테리어(TI)·원상복구 비용 및 향후 지가 변동 별도 검토',
    },
  ];

  return {
    mode,
    scopeLabel:
      areaPy > 0
        ? hasOfficeBreakdown
          ? `비교 기준: 지상 전체 ${formatPyeong(areaSqm, 1)}평 (${Math.round(areaSqm).toLocaleString('ko-KR')}㎡ = 지상 업무공간 ${Math.round(officeOnlySqm!).toLocaleString('ko-KR')}㎡ + 1층 로비·근생 ${Math.round(areaSqm - officeOnlySqm!).toLocaleString('ko-KR')}㎡ · 지하 제외)`
          : `비교 기준 범위: ${scopeTag ? '지상 업무공간 ' : ''}${formatPyeong(areaSqm, 1)}평 (${Math.round(areaSqm).toLocaleString('ko-KR')}㎡${scopeTag ? ' · 지하 주차·기계실 제외' : ''})`
        : '비교 기준 범위: 동일 사옥 업무공간 기준',
    leaseCard: {
      title: hasOfficeBreakdown ? '지상 전체 면적 동일 단가 참고 임차료' : '동일 업무공간 외부 임차 기준',
      annualRentLabel: `연 ${fmtKrw(annualLeaseKrw)}`,
      monthlyRentLabel: `월 ${fmtKrw(monthlyLeaseKrw)} (관리비·보증금 기회비용 별도)`,
      basisLine,
      sourceLine: `출처: ${srcText}${asOfText}`,
    },
    ownershipCard,
    checklistItems,
    legalNotice,
  };
}
