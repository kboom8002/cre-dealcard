export interface ClosingStepVm {
  num: string;
  title: string;
  desc: string;
}

/**
 * Dual-channel closing process step copy SSOT shared between PPTX (`a10-closing`) and Vector HTML (`renderClosingSlide`).
 */
export function buildClosingStepsViewModel(opts: {
  posture?: string;
  isBlind?: boolean;
  isAllVacant?: boolean;
  isV25?: boolean;
}): ClosingStepVm[] {
  const posture = String(opts.posture || '').trim().toLowerCase();
  const isBlind = Boolean(opts.isBlind);
  const isAllVacant = Boolean(opts.isAllVacant);
  const isV25 = Boolean(opts.isV25);

  const step1Desc = isBlind
    ? '담당 중개사에게 자료번호로 관심 표명 및 NDA 신청'
    : '담당 중개사에게 매수 관심을 표명하고 상담을 요청합니다';

  const step2Desc = isBlind
    ? '비밀유지계약 후 소재지·공부 사본 및 임대차 내역 수령'
    : posture === 'development'
      ? '비밀유지계약 후 필지 공부·신축 검토안 수령'
      : posture === 'owner_occupied'
        ? '비밀유지계약 후 층별 도면·설비 이력·점유 인도 자료 수령'
        : posture === 'operating'
          ? '비밀유지계약 후 운영계약서·최근 12개월 객실 실적 수령'
          : isAllVacant
            ? '비밀유지계약 후 도면·공실 유지관리 내역 수령'
            : isV25
              ? '비밀유지계약 후 임대차 계약서·재무 자료 수령'
              : '비밀유지계약 후 임대차 계약서 및 재무 자료를 수령합니다';

  const step3Desc = isBlind
    ? '현장 실사로 건물·설비 확인 후 매수의향서(LOI)를 제출합니다'
    : posture === 'development'
      ? '필지 경계·접도·명도 여건 실사 후 매수의향서(LOI)를 제출합니다'
      : posture === 'owner_occupied'
        ? '건물·설비 사양과 인도 조건 실사 후 매수의향서(LOI)를 제출합니다'
        : posture === 'operating'
          ? '객실·공용설비와 운영 현황 점검 후 매수의향서(LOI)를 제출합니다'
          : posture === 'trading'
            ? '물리 상태와 리모델링 여건 실사 후 매수의향서(LOI)를 제출합니다'
            : isAllVacant
              ? '전 층 공실 상태와 설비 확인 후 매수의향서(LOI)를 제출합니다'
              : isV25
                ? '건물 상태·주요 설비 실사 후 매수의향서(LOI)를 제출합니다'
                : '건물 상태·설비를 직접 확인한 뒤 매수의향서(LOI)를 제출합니다';

  return [
    { num: '01', title: '관심 표명', desc: step1Desc },
    { num: '02', title: 'NDA 체결', desc: step2Desc },
    { num: '03', title: '현장 실사', desc: step3Desc },
  ];
}
