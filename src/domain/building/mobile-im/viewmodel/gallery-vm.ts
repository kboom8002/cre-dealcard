export interface GalleryChecklistCardVm {
  no: string;
  head: string;
  body: string;
  accentKind: 'brass' | 'ink';
}

export interface GalleryFallbackVm {
  slideTitle: string;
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
  hasUploadedPhotos?: boolean;
  elevatorCount?: number;
  posture?: string;
}): GalleryFallbackVm {
  const isBlind = Boolean(opts.isBlind);
  const hasUploadedPhotos = opts.hasUploadedPhotos !== false;
  const noElevator = opts.elevatorCount === 0;
  const isOwnerPosture = /^(?:owner_occupied|owner_use|self_use|owner|hq|사옥|사옥형)$/i.test(
    String(opts.posture ?? '').trim(),
  );
  if (isOwnerPosture) {
    return {
      slideTitle: '사옥 입주 실사 확인 항목',
      eyebrow: 'OWNER-OCCUPIED INSPECTION · 사옥 입주 4대 실사 항목',
      headline:
        isBlind && hasUploadedPhotos
          ? '현장 외관 사진은 비밀유지계약 체결 후 별도 제공하며, 사옥 입주 핵심 실사 항목을 안내합니다'
          : !hasUploadedPhotos
            ? '현장 사진이 등록되지 않았으며, 사옥 입주 전 아래 4대 핵심 항목을 우선 점검합니다'
            : '현장 사진은 실사 단계에서 확인하며, 사옥 입주 전 아래 4대 핵심 항목을 우선 점검합니다',
      subtitle: '사옥 입주 가능 여부, 층별 공간 사양 및 주요 설비 상태는 현장 방문 실사를 통해 직접 확인하시기 바랍니다.',
      cards: [
        {
          no: '01 · 잔금 · 명도 조건',
          head: '명도 일정 및 기존 계약 정산 확인',
          body: '잔금·인도 일정, 기존 임차인 보증금 정산 및 명도 완료 시점 사전 확인',
          accentKind: 'brass',
        },
        noElevator
          ? {
              no: '02 · 기계·전기 설비',
              head: '사옥 운영 설비 및 냉난방 사양 점검',
              body: '수배전반·냉난방·급배수 설비 유지관리 이력 및 전력 용량 확인 (승강기 미설치)',
              accentKind: 'ink',
            }
          : {
              no: '02 · 승강기 · 기계설비',
              head: '사옥 운영 설비 및 냉난방 사양 점검',
              body: '승강기·주차설비·냉난방·수배전반 유지관리 이력 및 사옥 운영 전력 용량 확인',
              accentKind: 'ink',
            },
        {
          no: '03 · 층별 공간 · 층고',
          head: '전용면적·천장고 및 오피스 레이아웃',
          body: '층별 실사용 면적, 유효 층고, 기둥 간격 및 코어·화장실·공용부 마감 상태 확인',
          accentKind: 'ink',
        },
        {
          no: '04 · 공부 · 권리관계',
          head: '건축물대장·등기부 및 위반건축물 점검',
          body: '건축물대장 용도·법정 주차대수, 등기부 권리관계 및 위반건축물 등재 여부 대조',
          accentKind: 'brass',
        },
      ],
    };
  }
  return {
    slideTitle: '현장 실사 안내',
    eyebrow: 'SITE INSPECTION CHECKLIST · 4대 실사 점검 항목',
    headline:
      isBlind && hasUploadedPhotos
        ? '현장 외관 사진은 비밀유지계약 체결 후 별도 제공합니다'
        : !hasUploadedPhotos
          ? '현장 사진이 등록되지 않았으며, 현장 실사 시 아래 4대 핵심 항목을 우선 확인합니다'
          : '현장 사진은 실사 단계에서 확인하며, 아래 4대 핵심 항목을 우선 점검합니다',
    subtitle: '내·외관 마감 및 주요 설비 사양은 현장 방문 실사를 통해 직접 확인하시기 바랍니다.',
    cards: [
      {
        no: '01 · 외벽 · 진입 동선',
        head: '전면 도로 접면 및 외벽 마감 상태',
        body: '외벽 마감재 상태, 균열·누수 흔적 및 차량 진출입 동선 정밀 점검',
        accentKind: 'brass',
      },
      noElevator
        ? {
            no: '02 · 기계·전기 설비',
            head: '기계·전기 설비 및 공용부 유지관리',
            body: '수배전반·냉난방·급배수 설비 유지관리 이력 및 교체 주기 확인 (승강기 미설치)',
            accentKind: 'ink',
          }
        : {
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
