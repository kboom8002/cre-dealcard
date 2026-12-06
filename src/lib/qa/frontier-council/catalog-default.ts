/**
 * @file src/lib/qa/frontier-council/catalog-default.ts
 * @description Default Synthetic Grounding Catalog (`CC-02` + `CC-05` compliant — zero real addresses/PII).
 *   Covers tuning web routes, 5 IM postures, and 3 newsletter editions so client-side Feed-In,
 *   unit tests, and `--skip-capture` mode validate anchors, spans, and `factId` numeric claims deterministically.
 */

import type { CouncilGroundTruthEntry } from './types';

export const DEFAULT_COUNCIL_GROUNDING_CATALOG: readonly CouncilGroundTruthEntry[] = [
  {
    surfaceKey: '/broker/w/dealcards',
    surfaceKind: 'web',
    routePath: '/broker/w/dealcards',
    knownAnchors: [
      'ws-dealcard-create-btn',
      'ws-dealcard-list',
      'ws-share-kakao-btn',
      'ws-preview-sync-badge',
      'ws-blind-status-pill',
    ],
    visibleTextExcerpt:
      '딜카드 작업실 고객 화면과 일치 새 딜카드 만들기 카톡으로 보내기 블라인드 보호 적용 중 샘플동 역세권 수익형 빌딩 매매가 85억 원 예상 연 수익률 4.8%',
    interactiveLinks: [
      { label: '새 딜카드 만들기', hrefOrRole: 'button[data-testid=ws-dealcard-create-btn]' },
      { label: '카톡으로 보내기', hrefOrRole: 'button[data-testid=ws-share-kakao-btn]' },
      { label: 'IM 작업실로 이동', hrefOrRole: '/broker/w/im' },
    ],
    ergonomics: {
      overflowPx: 0,
      sub44ButtonsCount: 0,
      sub16PxInputs: [],
      zeroCountChips: [],
      lowContrastCount: 0,
    },
    facts: [
      { factId: 'DC-SAMPLE-PRICE', labelKo: '매매 희망가', value: '85억 원' },
      { factId: 'DC-SAMPLE-YIELD', labelKo: '예상 연 수익률', value: '4.8%' },
    ],
  },
  {
    surfaceKey: '/broker/w/dealcards?tab=editor',
    surfaceKind: 'web',
    routePath: '/broker/w/dealcards?tab=editor',
    knownAnchors: [
      'dc-editor-form',
      'dc-editor-save-btn',
      'dc-editor-blind-toggle',
      'dc-editor-bottom-bar',
    ],
    visibleTextExcerpt:
      '딜카드 편집 저장됨 상세 번지 비공개(동 단위 표기) 건축물대장 기준 연면적 1,240.5㎡ 임대 현황 입력',
    interactiveLinks: [
      { label: '저장', hrefOrRole: 'button[data-testid=dc-editor-save-btn]' },
      { label: '목록으로 돌아가기', hrefOrRole: '/broker/w/dealcards' },
    ],
    ergonomics: {
      overflowPx: 0,
      sub44ButtonsCount: 0,
      sub16PxInputs: [],
      zeroCountChips: [],
      lowContrastCount: 0,
      keyboardSafeZoneVerified: true,
    },
    facts: [
      { factId: 'DC-SAMPLE-GFA', labelKo: '건축물대장 연면적', value: '1,240.5㎡' },
    ],
  },
  {
    surfaceKey: '/broker/w/im',
    surfaceKind: 'web',
    routePath: '/broker/w/im',
    knownAnchors: [
      'im-posture-selector',
      'im-download-pptx-btn',
      'im-download-pdf-btn',
      'im-preview-deck',
      'im-autosave-indicator',
    ],
    visibleTextExcerpt:
      'IM 스튜디오 투자 포스처 수익형 사옥형 개발형 운영형 매매형 PPTX 내려받기 벡터 PDF 내려받기 고객 공유 링크 관리 변경사항 자동 저장됨',
    interactiveLinks: [
      { label: 'PPTX 내려받기', hrefOrRole: 'button[data-testid=im-download-pptx-btn]' },
      { label: '벡터 PDF 내려받기', hrefOrRole: 'button[data-testid=im-download-pdf-btn]' },
    ],
    ergonomics: {
      overflowPx: 0,
      sub44ButtonsCount: 0,
      sub16PxInputs: [],
      zeroCountChips: [],
      lowContrastCount: 0,
    },
  },
  {
    surfaceKey: '/broker/w/inbox',
    surfaceKind: 'web',
    routePath: '/broker/w/inbox',
    knownAnchors: ['inbox-inquiry-list', 'inbox-filter-tabs', 'inbox-empty-guide'],
    visibleTextExcerpt:
      '고객 문의함 열람 알림 및 매수 의향 회신 대기 중 공유 링크 회수 상태 확인',
    interactiveLinks: [{ label: '딜카드 작업실', hrefOrRole: '/broker/w/dealcards' }],
  },
  {
    surfaceKey: '/broker/w/newsletter',
    surfaceKind: 'web',
    routePath: '/broker/w/newsletter',
    knownAnchors: [
      'nl-edition-tabs',
      'nl-briefing-editor',
      'nl-preview-pane',
      'nl-dryrun-send-btn',
    ],
    visibleTextExcerpt:
      '맞춤 뉴스레터 스튜디오 월간 리포트 주간 브리핑 세무·법무 특집 3줄 시장 브리핑 추천 매물 브릿지 발송 미리보기',
    interactiveLinks: [
      { label: '발송 미리보기', hrefOrRole: 'button[data-testid=nl-dryrun-send-btn]' },
    ],
  },
  {
    surfaceKey: '/broker',
    surfaceKind: 'web',
    routePath: '/broker',
    knownAnchors: ['broker-home-four-doors', 'broker-nav-dealcards', 'broker-nav-im'],
    visibleTextExcerpt:
      '중개사 워크스페이스 오늘 확인할 딜카드 IM 투자설명서 맞춤 뉴스레터 고객 문의함',
    interactiveLinks: [
      { label: '딜카드 작업실', hrefOrRole: '/broker/w/dealcards' },
      { label: 'IM 작업실', hrefOrRole: '/broker/w/im' },
    ],
  },
  {
    surfaceKey: '/dc/[seed]',
    surfaceKind: 'web',
    routePath: '/dc/f1111111-1111-1111-1111-111111111111',
    knownAnchors: [
      'public-dc-hero',
      'public-dc-yield-card',
      'public-dc-blind-notice',
      'public-dc-contact-cta',
    ],
    visibleTextExcerpt:
      '샘플동 역세권 근생빌딩 상세 지번은 중개사 확인 후 공개됩니다 매매 희망가 85억 원 보증금 차감 순수익률 4.8% 상세 자료 요청하기 중개대상물 표시·광고 안내',
    interactiveLinks: [
      { label: '상세 자료 요청하기', hrefOrRole: 'button[data-testid=public-dc-contact-cta]' },
    ],
  },
  {
    surfaceKey: '/im-lite/[seed]',
    surfaceKind: 'web',
    routePath: '/im-lite/f1111111-1111-1111-1111-111111111111',
    knownAnchors: [
      'im-lite-deck-viewer',
      'im-lite-pdf-download',
      'im-lite-slide-nav',
      'im-lite-blind-badge',
    ],
    visibleTextExcerpt:
      '샘플빌딩 INCOME 투자설명서 요약 제원 대지면적 330.0㎡ 연면적 1,240.5㎡ 임대중 호실 기준 월 임대료 합계 3,200만 원 벡터 PDF 저장',
    interactiveLinks: [
      { label: '벡터 PDF 저장', hrefOrRole: 'button[data-testid=im-lite-pdf-download]' },
    ],
    facts: [
      { factId: 'IM-WEB-LAND', labelKo: '대지면적', value: '330.0㎡' },
      { factId: 'IM-WEB-GFA', labelKo: '연면적', value: '1,240.5㎡' },
      { factId: 'IM-WEB-RENT', labelKo: '월 임대료 합계', value: '3,200만 원' },
    ],
  },
  {
    surfaceKey: 'im:income:A02',
    surfaceKind: 'im_slide',
    knownAnchors: ['A02', 'summary-stats-grid', 'investment-highlights'],
    visibleTextExcerpt:
      'INVESTMENT SUMMARY 샘플빌딩 INCOME 대지면적 330.0㎡ 연면적 1,240.5㎡ 매매가 85억 원 보증금 4억 원 월 임대료 3,200만 원 순수익률(NOI Cap) 4.73% 건축물대장 기준 현황 용적률 298.4%',
    facts: [
      { factId: 'IM-INC-LAND', labelKo: '대지면적', value: '330.0㎡' },
      { factId: 'IM-INC-GFA', labelKo: '연면적', value: '1,240.5㎡' },
      { factId: 'IM-INC-PRICE', labelKo: '매매가', value: '85억 원' },
      { factId: 'IM-INC-RENT', labelKo: '월 임대료 합계', value: '3,200만 원' },
      { factId: 'IM-INC-CAP', labelKo: 'NOI Cap Rate', value: '4.73%' },
    ],
  },
  {
    surfaceKey: 'im:income:A24',
    surfaceKind: 'im_slide',
    knownAnchors: ['A24', 'rent-roll-table', 'rent-roll-total-row'],
    visibleTextExcerpt:
      'RENT ROLL 층별 임대 현황 1F 임차인 A 근린생활시설 임대중 보증금 1억 원 월임대료 950만 원 2F~4F 임차인 B 오피스 임대중 B1 기계실·주차장 비임대 임대중 합계 월 3,200만 원 점유율 100%',
    facts: [
      { factId: 'IM-INC-RENT-SUM', labelKo: '렌트롤 임대중 월임대료 합계', value: '3,200만 원' },
      { factId: 'IM-INC-OCCUPANCY', labelKo: '임대 점유율', value: '100%' },
    ],
  },
  {
    surfaceKey: 'im:income:A22',
    surfaceKind: 'im_slide',
    knownAnchors: ['A22', 'stacking-plan-diagram'],
    visibleTextExcerpt:
      'STACKING PLAN 층별 스태킹 플랜 지상 4층 지하 1층 오피스 및 근린생활시설 구성',
  },
  {
    surfaceKey: 'im:income:A06',
    surfaceKind: 'im_slide',
    knownAnchors: ['A06', 'location-poi-map'],
    visibleTextExcerpt:
      'LOCATION & ACCESS 입지 및 교통 여건 샘플역 도보 5분(420m) 역세권 상권',
  },
  {
    surfaceKey: 'im:owner_occupied:A02',
    surfaceKind: 'im_slide',
    knownAnchors: ['A02', 'owner-summary-grid'],
    visibleTextExcerpt:
      'EXECUTIVE SUMMARY 샘플빌딩 OWNER 사옥 활용 적합 즉시 입주 가능 면적 820.0㎡ 연면적 1,150.0㎡ 자주식 주차 12대',
    facts: [
      { factId: 'IM-OWN-GFA', labelKo: '연면적', value: '1,150.0㎡' },
    ],
  },
  {
    surfaceKey: 'im:development:A04',
    surfaceKind: 'im_slide',
    knownAnchors: ['A04', 'land-spec-table'],
    visibleTextExcerpt:
      'LAND & ZONING 토지 및 건축 제원 샘플동 대지 480.0㎡ 제3종일반주거지역 도로 접면 8m 현황 건폐율 48.2%',
    facts: [
      { factId: 'IM-DEV-LAND', labelKo: '대지면적', value: '480.0㎡' },
      { factId: 'IM-DEV-BCR-CONFLICT', labelKo: '대장 대 중개인 건폐율 상충 검증용', value: '48.2%', conflict: true },
    ],
  },
  {
    surfaceKey: 'im:operating:A02',
    surfaceKind: 'im_slide',
    knownAnchors: ['A02', 'operating-kpi-grid'],
    visibleTextExcerpt:
      'OPERATING ASSET SUMMARY 샘플 스테이 운영형 자산 객실 42실 평균 가동률(OCC) 81.5% 연면적 1,680.0㎡',
  },
  {
    surfaceKey: 'im:trading:A02',
    surfaceKind: 'im_slide',
    knownAnchors: ['A02', 'trading-summary-grid'],
    visibleTextExcerpt:
      'TRADING SUMMARY 샘플 프라자 매매형 자산 리모델링 밸류애드 검토 대지면적 390.0㎡ 연면적 1,320.0㎡',
  },
  {
    surfaceKey: 'nl:monthly:headline',
    surfaceKind: 'newsletter',
    knownAnchors: ['headline', 'nl-cover-banner'],
    visibleTextExcerpt:
      '월간 상업용 부동산 리포트 금리 동결기 오피스·근생 선별 매수세와 실사 체크포인트 가상 중개법인',
  },
  {
    surfaceKey: 'nl:monthly:briefing',
    surfaceKind: 'newsletter',
    knownAnchors: ['briefing', 'nl-three-line-summary'],
    visibleTextExcerpt:
      '3줄 시장 브리핑 한국은행 기준금리 동결 기조 속 역세권 중소형 근생 실수요 문의 지속 한국부동산원 권역 공실률 지표와 보증금 차감 실질 수익률 병기 점검 권장',
  },
  {
    surfaceKey: 'nl:monthly:deals',
    surfaceKind: 'newsletter',
    knownAnchors: ['deals', 'nl-featured-deals'],
    visibleTextExcerpt:
      '이번 호 주목 매물 샘플동 역세권 수익형 근생빌딩(상세 번지 비공개) 매매가 85억 원 임대수익률 4.8% 수신거부 및 광고 표기 준수',
  },
  {
    surfaceKey: 'nl:daily:top_news',
    surfaceKind: 'newsletter',
    knownAnchors: ['top_news', 'nl-daily-digest'],
    visibleTextExcerpt:
      '오늘의 주요 부동산 뉴스 요약 건물주·매수자 의사결정 실익 중심 핵심 브리핑',
  },
  {
    surfaceKey: 'nl:special:tax_clinic',
    surfaceKind: 'newsletter',
    knownAnchors: ['tax_clinic', 'nl-special-guide'],
    visibleTextExcerpt:
      '세무·법무 체크포인트 상업용 빌딩 취득·보유 시 부가가치세 포괄양수도 및 임대차 승계 유의사항',
  },
] as const;
