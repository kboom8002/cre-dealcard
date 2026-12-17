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
    ? '담당 중개사에게 자료번호를 알려 관심을 표명하고 NDA 체결을 신청합니다'
    : '담당 중개사에게 관심을 표명하고 상담을 요청합니다';

  const step2Desc = isBlind
    ? '비밀유지계약 체결 후 소재지·공부 사본과 임대차 세부 내역을 제공합니다'
    : posture === 'development'
      ? '비밀유지계약 체결 후 필지별 공부·토지이용계획확인서·신축 검토안·명도 현황 자료를 제공합니다'
      : posture === 'owner_occupied'
        ? '비밀유지계약 체결 후 층별 도면·설비 유지관리 이력·점유 인도 일정 자료를 제공합니다'
        : posture === 'operating'
          ? '비밀유지계약 체결 후 위탁운영계약서·최근 12개월 객실 실적·매출·비용 명세를 제공합니다'
          : isAllVacant
            ? '비밀유지계약 체결 후 층별 도면·설비 점검 이력·공실 유지관리 내역을 제공합니다'
            : isV25
              ? '비밀유지계약 체결 후 임대차 계약서·재무 자료를 제공합니다'
              : '비밀유지계약 체결 후 상세 임대차 계약서·재무 자료를 제공합니다';

  const step3Desc = isBlind
    ? '현장 실사로 건물 상태·설비를 확인한 뒤 의향서(LOI)를 제출합니다'
    : posture === 'development'
      ? '필지 경계·접도·명도 현황과 인허가 여건 확인 후 의향서(LOI)를 제출합니다'
      : posture === 'owner_occupied'
        ? '건물 상태·설비 사양과 인도 조건을 직접 확인한 뒤 의향서(LOI)를 제출합니다'
        : posture === 'operating'
          ? '객실·공용설비 상태와 운영 현황을 현장 점검한 뒤 의향서(LOI)를 제출합니다'
          : posture === 'trading'
            ? '건물 물리 상태와 리모델링·명도 여건을 현장 확인한 뒤 의향서(LOI)를 제출합니다'
            : isAllVacant
              ? '전 층 공실 상태와 주요 설비를 현장 확인한 뒤 의향서(LOI)를 제출합니다'
              : isV25
                ? '건물 상태와 주요 설비를 확인한 뒤 의향서(LOI)를 제출합니다'
                : '건물 상태와 주요 설비를 직접 확인한 뒤 의향서(LOI)를 제출합니다';

  return [
    { num: '01', title: '관심 표명', desc: step1Desc },
    { num: '02', title: 'NDA 체결', desc: step2Desc },
    { num: '03', title: '현장 실사', desc: step3Desc },
  ];
}
