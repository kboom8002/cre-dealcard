export interface YieldSharedLabelsVm {
  rightBadgeText: string;
  askingLandUnitLabel: string;
  bottomLeftTitle: string;
  bottomRightTitle: string;
  vacantCashSub: string;
  vacantFallbackHeadline: string;
}

/**
 * Dual-channel Yield & Valuation shared labels and empty-income copy SSOT.
 */
export function buildYieldSharedLabels(opts: {
  hasRoneSeries: boolean;
  isFullyVacant: boolean;
  isSyntheticSample?: boolean;
}): YieldSharedLabelsVm {
  return {
    rightBadgeText: opts.hasRoneSeries
      ? '한국부동산원 R-ONE'
      : opts.isSyntheticSample
        ? '공시지가: 예시(가상)'
        : '공시지가: 공공통계',
    askingLandUnitLabel: '대지 평당 매매가 (희망가)',
    bottomLeftTitle: opts.isFullyVacant ? '공실 보유비용 · 신규 임대 검토' : '월간 현금흐름 · 임대 운용 핵심',
    bottomRightTitle: opts.isFullyVacant ? '신규 임대 검토 핵심' : '초기 투입 자금 · 보증금 승계 구조',
    vacantCashSub: '신규 임대 검토: 층별 적정 임대료·소요기간·렌트프리·시설비 지원 조건 검토',
    vacantFallbackHeadline: '임대 개시 시점·공실 유지비 부담 및 인근 임대 시세 비교',
  };
}
