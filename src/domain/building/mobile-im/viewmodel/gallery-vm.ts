export interface GalleryChecklistCardVm {
  no: string;
  head: string;
  body: string;
  accentKind: 'brass' | 'ink';
}

export interface GalleryFallbackVm {
  eyebrow: string;
  headline: string;
  subtitle: string;
  cards: GalleryChecklistCardVm[];
}

/**
 * Dual-channel site inspection checklist SSOT when property photos are withheld (blind mode) or unavailable.
 */
export function buildGalleryFallbackViewModel(opts: {
  isBlind?: boolean;
}): GalleryFallbackVm {
  const isBlind = Boolean(opts.isBlind);
  return {
    eyebrow: 'SITE INSPECTION CHECKLIST · 4대 실사 점검 항목',
    headline: isBlind
      ? '비공개 매각 원칙에 따라 현장 사진은 NDA 체결 후 별도 제공됩니다'
      : '현장 사진은 실사 단계에서 확인하며, 아래 4대 핵심 항목을 우선 점검합니다',
    subtitle: '내·외관 마감 및 주요 설비 사양은 현장 방문 실사를 통해 직접 확인하시기 바랍니다.',
    cards: [
      {
        no: '01 · 외벽 · 진입 동선',
        head: '전면 도로 접면 및 외벽 마감 상태',
        body: '외벽 마감재 상태, 균열·누수 흔적 및 차량 진출입 동선 정밀 점검',
        accentKind: 'brass',
      },
      {
        no: '02 · 승강기 · 기계설비',
        head: '설비 내구연한 및 정기검사 이력',
        body: '승강기·기계식 주차설비·수배전반·냉난방 설비 유지관리 이력 및 교체 주기 확인',
        accentKind: 'ink',
      },
      {
        no: '03 · 방수 · 공용부',
        head: '옥상·지하층 결로 및 공용부 관리',
        body: '옥상 방수층 상태, 지하층 결로·누수 여부 및 로비·계단실·화장실 관리 수준 확인',
        accentKind: 'ink',
      },
      {
        no: '04 · 주차 · 층고 실측',
        head: '법정 주차대수 및 유효 층고 검증',
        body: '주차대수·회전반경·층별 유효 층고 실측 검증 및 주요 설비 운영 상태 점검',
        accentKind: 'brass',
      },
    ],
  };
}
