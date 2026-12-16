/**
 * @file hq-cost-compare-vm.ts
 * @description 사옥형(owner_occupied) 조건부 자가 vs 임차 연 비용 비교 뷰모델 (v2.5 전용).
 *
 * 원칙:
 * - 동일 범위의 기준 임차료가 입력됐을 때만 생성한다(미입력 시 null → 슬라이드 자체 생략).
 * - 자가 보유 측 반복비용(대출이자·재산세·관리비)이 명시 입력될 때만 연 비용 차액을 계산한다.
 * - 10년 NPV, 임의 LTV, 임의 금리 가정은 절대 생성하지 않는다.
 */

import { sqmToPyeong } from '@/lib/utils/area-conversion';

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
  legalNotice: string;
}

function pos(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function fmtKrw(krw: number): string {
  const man = Math.round(krw / 10_000);
  if (Math.abs(man) >= 10_000) return `${(man / 10_000).toFixed(2)}억 원`;
  return `${man.toLocaleString('ko-KR')}만 원`;
}

export function buildHqCostCompareVm(params: {
  askingPriceKrw: number;
  usableAreaSqm?: number | null;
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

  let monthlyLeaseKrw = 0;
  let basisLine = '';
  if (explicitMonthlyMan != null) {
    monthlyLeaseKrw = Math.round(explicitMonthlyMan * 10_000);
    basisLine = areaPy > 0
      ? `입력 월임대료 기준 (동일 비교 면적 ${areaPy.toFixed(1)}평)`
      : '입력 월임대료 기준 (동일 사용 범위)';
  } else if (perPyMan != null && areaPy > 0) {
    monthlyLeaseKrw = Math.round(perPyMan * areaPy * 10_000);
    basisLine = `평당 월 ${perPyMan.toLocaleString('ko-KR')}만 원 × ${areaPy.toFixed(1)}평 (${Math.round(areaSqm).toLocaleString('ko-KR')}㎡)`;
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
    ownershipCard = {
      mode: 'verification',
      title: '자가 사옥 매입·보유 (금융·세무 조건 확정 후 비교)',
      annualCostLabel: '대출이자·세무 조건 확인 후 산정',
      askingPriceLabel: `매매가 ${askLabel}`,
      diffLine: '보유 측 연 반복비 미입력 — 임의 금리·LTV 차액 미산출',
      noteLine: '금융기관 대출 한도·금리, 재산세·유지관리비 확정 시 임차료와 직접 비교',
    };
  }

  const mode = ownershipCard.mode === 'numeric' ? 'numeric' : 'verification';

  const legalNotice =
    mode === 'numeric'
      ? '※ 자가 보유 반복비(이자·재산세·관리비)와 임차료 비교는 입력 기준이며 취득세·원금 상환 및 향후 자산가치 변동은 별도 검토합니다.'
      : '※ 제시된 임차료는 비교 참고 기준이며 대출 한도·금리, 취득세·유지관리비 확인 후 자가 매입 총비용을 산정합니다.';

  return {
    mode,
    scopeLabel: areaPy > 0 ? `비교 기준 범위: ${areaPy.toFixed(1)}평 (${Math.round(areaSqm).toLocaleString('ko-KR')}㎡)` : '비교 기준 범위: 동일 사옥 전체',
    leaseCard: {
      title: '동일 공간 외부 임차 기준',
      annualRentLabel: `연 ${fmtKrw(annualLeaseKrw)}`,
      monthlyRentLabel: `월 ${fmtKrw(monthlyLeaseKrw)} (관리비·보증금 기회비용 별도)`,
      basisLine,
      sourceLine: `출처: ${srcText}${asOfText}`,
    },
    ownershipCard,
    legalNotice,
  };
}
