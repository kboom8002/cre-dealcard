/**
 * @file src/lib/qa/frontier-council/retrospective-60d.ts
 * @description PII-free 60-Day Retrospective Defect Taxonomy & Sequential Wave Presets (`wave1`~`wave4`).
 *   Distills 223 commits of feedback, MECE audits, Sangdeok v1~v3 QA, 261204 vector PDF parity,
 *   and Newsletter W0~W6 / WP-M1~M7 commercialization into high-signal context for Frontier LLM critics.
 */

import { DEMO_SYNTHETIC_UUIDS, IM_POSTURES, type ImPosture } from './vocab';

export const COUNCIL_WAVE_IDS = ['wave1', 'wave2', 'wave3', 'wave4'] as const;
export type CouncilWaveId = (typeof COUNCIL_WAVE_IDS)[number];

export interface CouncilWaveSpec {
  waveId: CouncilWaveId;
  shortLabelKo: string;
  titleKo: string;
  cliCommand: string;
  surfaces: readonly ('web' | 'im' | 'newsletter')[];
  webRoutes: readonly string[];
  postures: readonly ImPosture[];
  /** Already-hardened baseline so LLM critics avoid redundant low-value chatter */
  hardenedBaselineKo: readonly string[];
  /** High-value semantic/ergonomic blindspots prioritized in this Wave */
  waveFocusTargetsKo: readonly string[];
}

export const COUNCIL_WAVE_SPECS: Record<CouncilWaveId, CouncilWaveSpec> = {
  wave1: {
    waveId: 'wave1',
    shortLabelKo: 'Wave 1 · 공통 UI/딜카드/소통함',
    titleKo: '공통 4-Door UI/UX · 딜카드 작업실↔공개화면(/dc) · 소통함(Inbox)',
    cliCommand: 'npm run qa:council:pack -- --wave=1',
    surfaces: ['web'],
    webRoutes: [
      '/broker',
      '/broker/w/dealcards',
      '/broker/w/dealcards?tab=editor',
      '/broker/w/inbox',
      `/dc/${DEMO_SYNTHETIC_UUIDS[0]}`,
    ],
    postures: [],
    hardenedBaselineKo: [
      '삭제된 딜카드 좀비 부활 차단(이중 ID·클라이언트 캐시 동시 정화) 및 회수(revoked) 매물 공개 URL 즉시 404 차단 완료.',
      '4-Door 미니멀 에센셜 UX(원문자 제거, 4색 상단바 통일, Daylight 라이트 종이 고정, 본문 14px·입력 16px·터치 44px 하한) 1차 적용 완료.',
      '소통함(Inbox) 3단 CRM 조종석 재배치 및 열람 알림(view_*) 스레드 소유권·미처리 건수 합산 로직 보강 완료.',
    ],
    waveFocusTargetsKo: [
      '중개사 홈(/broker) 요약 배지 수치와 딜카드 작업실(/broker/w/dealcards)·소통함(/broker/w/inbox) 실제 목록/건수 간 상태 불일치(Split-Brain) 점검.',
      '딜카드 편집 탭(?tab=editor) 모바일 입력 포커스 시 하단 고정 액션바의 입력창 가림 및 아코디언(<details>) 펼침 후 간격 0px 충돌 점검.',
      '고객 수신용 블라인드 딜카드(/dc/[id]) 375x660 카톡 인앱 첫 화면에서 핵심 제원·가격대·상담 CTA 시인성 및 블라인드 경계 준수 여부 점검.',
      '소통함 열람 신호·상담 요청 스레드에서 다음 행동(회신·링크 재발송·매물 이동) 단추의 라벨↔실제 목적지(href/동작) 일치성 점검.',
    ],
  },
  wave2: {
    waveId: 'wave2',
    shortLabelKo: 'Wave 2 · IM 스튜디오/5대 포스처',
    titleKo: 'IM 스튜디오(/broker/w/im) · 공개 IM(/im-lite) · 5대 포스처 PPTX/벡터 PDF',
    cliCommand: 'npm run qa:council:pack -- --wave=2',
    surfaces: ['web', 'im'],
    webRoutes: ['/broker/w/im', `/im-lite/${DEMO_SYNTHETIC_UUIDS[0]}`],
    postures: [...IM_POSTURES],
    hardenedBaselineKo: [
      '단일 면적·점유·법정한도 해석기(Rule 75~77: 기계실·주차장 비임대 면적의 임대율 분모 혼입 금지, 미검증 용도지역 법정한도 단정 표기 금지) 구축 완료.',
      '10슬라이드 단일 SSOT 벡터 PDF 정합화, 결정론적 PPTX 해시 검증, 부속지번 자동 탐색 및 다필지 지적도 경계 보강 완료.',
    ],
    waveFocusTargetsKo: [
      '슬라이드 간 동일 문장 복붙([PPTX-H1] 투자 포인트 ↔ 입지/요약 중복 문장) 및 슬라이드 제목 32자 초과로 인한 2줄 줄바꿈·박스 넘침 집중 색출.',
      '5대 포스처(수익형·사옥형·개발형·운영형·매매형) 각각의 핵심 의사결정 지표가 타 포스처 상투어로 오염되거나 누락된 구간 점검.',
      '렌트롤(A24)·스태킹 플랜(A22)·수익률 민감도 표의 모바일 축소 열람 시 숫자 밀도, 합계 행 경계, Gross vs 보증금 차감 NOI 분모 표기 명확성 점검.',
      'IM 작업실(/broker/w/im) 미리보기와 공개 뷰어(/im-lite)·슬라이드 인화지 사이의 문구·수치·순서 불일치 점검.',
    ],
  },
  wave3: {
    waveId: 'wave3',
    shortLabelKo: 'Wave 3 · 뉴스레터 스튜디오/3종 에디션',
    titleKo: '뉴스레터 스튜디오(/broker/w/newsletter) · 이메일/카카오/웹뷰어 3종 에디션',
    cliCommand: 'npm run qa:council:pack -- --wave=3',
    surfaces: ['web', 'newsletter'],
    webRoutes: ['/broker/w/newsletter'],
    postures: [],
    hardenedBaselineKo: [
      '3줄 명사형/완결형 브리핑, 과장 은유 23종 하드 차단, CRE 영문 약어(Cap Rate·NOI·LTV·DSCR) 첫 등장 한글 병기, 반대 위험 신호(V-53) 보존 게이트 구축 완료.',
      '내부 시리즈 코드(BECBLA01/02) 노출 차단, 참고 금리 벤치마크의 공공통계 오표기 및 실거래 30일 신고기한 오부착 차단, 원클릭 수신거부·월1회 감축 링크 적용 완료.',
    ],
    waveFocusTargetsKo: [
      '뉴스레터 스튜디오 제목·미리보기 패널이 보여주는 이메일 제목 포맷과 실제 발송 이메일 템플릿 제목 포맷 간 불일치(Split-Brain) 점검.',
      '주간·월간·아티클 3종 에디션 본문에서 여전히 번역 투 조사 어색함, 중개사·건물주 눈높이에 맞지 않는 추상적 시황 상투어, 출처·기준월 모호성이 남은 문장 색출.',
      '추천 매물 브릿지 문구·세무/금융 시뮬레이션(RTI·법인 취득세 중과) 안내에서 투자·세무 고지 및 단위(억/만 원, ㎡/평) 일관성 점검.',
      '375px 모바일 이메일·카카오톡 인사말 뷰에서 첫 28자 제목·60자 훅 절단 여부 및 표·차트 대체 정보 가독성 점검.',
    ],
  },
  wave4: {
    waveId: 'wave4',
    shortLabelKo: 'Wave 4 · 전 표면 통합 교차감사',
    titleKo: '전 표면(4-Door 웹 · 5대 포스처 IM · 3종 뉴스레터) 사일로 간 교차 정합성 감사',
    cliCommand: 'npm run qa:council:pack -- --wave=4',
    surfaces: ['web', 'im', 'newsletter'],
    webRoutes: [
      '/broker/w/dealcards',
      '/broker/w/dealcards?tab=editor',
      '/broker/w/im',
      '/broker/w/inbox',
      '/broker/w/newsletter',
      '/broker',
      `/dc/${DEMO_SYNTHETIC_UUIDS[0]}`,
      `/im-lite/${DEMO_SYNTHETIC_UUIDS[0]}`,
    ],
    postures: [...IM_POSTURES],
    hardenedBaselineKo: [
      'Wave 1~3 개별 표면 결정론 게이트, 스키마 드리프트 0건, 공개 검색·뷰어 하이드레이션 방어 및 무-PII 반출 게이트(CC-05) 잠금 완료.',
    ],
    waveFocusTargetsKo: [
      '동일 매물·중개사 페르소나가 딜카드 → IM 슬라이드 → 뉴스레터 추천 매물 → 소통함 스레드로 이어질 때 면적·임대료·수익률·용어가 한 치의 어긋남 없이 일관되는지 교차 검증.',
      '4개 작업실 상단바·탭·저장 상태 배지·공유 모달의 조작 문법이 통일되어 중개사가 학습 없이 60초 내 과업을 완수할 수 있는지 점검.',
      '모바일 수신자 여정(카톡 알림톡/인사말 → 웹 뷰어 /dc·/im-lite → 상담 요청 → 중개사 소통함 도달)의 끊김 없는 전환 품질 최종 점검.',
    ],
  },
};

export function resolveCouncilWaveSpec(rawWave?: string | null): CouncilWaveSpec | null {
  if (!rawWave) return null;
  const cleaned = rawWave.trim().toLowerCase();
  if (cleaned === '1' || cleaned === 'wave1' || cleaned === 'w1') return COUNCIL_WAVE_SPECS.wave1;
  if (cleaned === '2' || cleaned === 'wave2' || cleaned === 'w2') return COUNCIL_WAVE_SPECS.wave2;
  if (cleaned === '3' || cleaned === 'wave3' || cleaned === 'w3') return COUNCIL_WAVE_SPECS.wave3;
  if (cleaned === '4' || cleaned === 'wave4' || cleaned === 'w4') return COUNCIL_WAVE_SPECS.wave4;
  return null;
}
