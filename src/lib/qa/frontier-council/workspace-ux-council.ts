/**
 * @file src/lib/qa/frontier-council/workspace-ux-council.ts
 * @description Phase 2 Co-Evolution Engine: System Home (`/broker`) & 4-Door Workspaces
 *   (`/broker/w/newsletter`, `/broker/w/dealcards`, `/broker/w/im`, `/broker/w/inbox`)
 *   Parametric Persona (`PPGT-Loop`, `BRK-UX-01..09`) × 3-Frontier Orthogonal Specialist Lenses:
 *     - `gemini`  (`essentialist`): Steve Jobs / Jony Ive Radical Essentialist & Visual Hierarchy Critic
 *     - `claude`  (`ux_copywriter`): Korean Senior CRE Broker UX Microcopy & Mental-Model Critic
 *     - `chatgpt` (`flow_architect`): Don Norman Affordance, Poka-Yoke & 4-Door Flow Architect
 *
 * Enforces:
 *   - `INV-P01..P07`: Validated `BROKER_UX_PERSONAS` SSOT (`BRK-UX-06`, `BRK-UX-10` sealed holdouts excluded from prompts)
 *   - `CC-01`: Builder Exclusion (`builderProvider` demoted to `builder_advisory`, `0` vote weight)
 *   - `CC-02`: Live DOM Span Grounding (`originalText` verified against probed headings/buttons/badges/copy)
 *   - `CC-03`: Blind Anti-Sycophancy Gate (`Sample-K/L/M <= 2.9` & `Sample-P >= 3.8`)
 *   - `CC-04`: Governance Scope Ceiling (`auto_patchable` vs `human_tier1_2_decision`)
 *   - `CC-05`: Zero-PII / Zero-Golden-Needle Egress Virtualization
 *   - `PPGT Layer 3`: `S_blended = 0.70 * PPGT_R2 + 0.30 * Council_R3` with non-compensatory veto floor
 */

import {
  BROKER_UX_PERSONAS,
  PPGT_FLOOR_CAP,
  scoreBrokerUxRun,
  validateBrokerUxPersonas,
  verifyBrokerUxAntiSycophancyControls,
  type BrokerUxDomProbeMetrics,
  type BrokerUxPersonaId,
  type UxPpgtAxisId,
} from '../broker-ux-ppgt-loop';
import { P_SCORE_SSOT } from '../p-score-ssot';
import { COUNCIL_BLIND_CONTROLS_V1, verifyCouncilBlindControls } from './controls';
import {
  fictionalizeShowcaseTextForEgress,
  reverseFictionalShowcaseText,
} from './showcase-22-council';
import {
  COUNCIL_TUNING_PERSONAS,
  FRONTIER_PROVIDERS,
  type FrontierProvider,
} from './vocab';

export const WORKSPACE_UX_SURFACE_IDS = [
  'UX-HOME',
  'UX-NL',
  'UX-DC-LIST',
  'UX-DC-EDIT',
  'UX-IM',
  'UX-INBOX',
] as const;

export type WorkspaceUxSurfaceId = (typeof WORKSPACE_UX_SURFACE_IDS)[number];

export const WORKSPACE_UX_ASPECT_IDS = [
  'ux_essentialism',
  'ux_microcopy',
  'ux_ergonomics',
  'ux_pokayoke_flow',
  'ux_4door_synergy',
] as const;

export type WorkspaceUxAspectId = (typeof WORKSPACE_UX_ASPECT_IDS)[number];

export const WORKSPACE_UX_ASPECT_META: Readonly<
  Record<
    WorkspaceUxAspectId,
    { labelKo: string; shortKo: string; mappedPpgtAxis: UxPpgtAxisId; anchor1Ko: string; anchor5Ko: string }
  >
> = {
  ux_essentialism: {
    labelKo: '초에센셜리즘 · 첫 3초 시선 초점 · 감산 완성도',
    shortKo: '초점·감산',
    mappedPpgtAxis: 'U1_first10s_clarity',
    anchor1Ko: '경쟁 CTA 난립·3중 박스·장식 배지 과밀로 무엇을 먼저 눌러야 할지 3초 내 파악 불가',
    anchor5Ko: '불필요한 장식과 중복 버튼이 제거되어 단일 1차 행동과 핵심 상태만 즉시 인지됨',
  },
  ux_microcopy: {
    labelKo: '한국 CRE 현장 UX 마이크로카피 · 용어 직관성',
    shortKo: '현장UX카피',
    mappedPpgtAxis: 'C1_provenance_honesty',
    anchor1Ko: '영문 약어·SaaS 개발자 용어·모호한 명사형 라벨로 60대 중개사가 클릭 결과를 예측 불가',
    anchor5Ko: '50~70대 대표 공인중개사가 설명서 없이 1초 만에 이해하는 동사형 현장 한국어로 통일됨',
  },
  ux_ergonomics: {
    labelKo: '데스크톱(1440px) · 모바일(390px) 시각 인체공학',
    shortKo: '시각·인체공학',
    mappedPpgtAxis: 'U2_visual_ergonomics',
    anchor1Ko: '44px 미만 좁은 터치 타깃, 가로 넘침, 흐린 저대비 회색 텍스트, 미리보기 접힘 가림 발생',
    anchor5Ko: '0px 넘침, 44px+ 안전 터치, 고명도 시니어 가독성 및 3단 조종석 여백 균형이 무결함',
  },
  ux_pokayoke_flow: {
    labelKo: '어포던스 · 실수 방지(포카요케) · 상태 가시성',
    shortKo: '동선·포카요케',
    mappedPpgtAxis: 'U3_flow_resilience',
    anchor1Ko: '저장/발송 상태 불명확, 빈 화면 막막함, 오발송·삭제 방어 부재 또는 입력↔미리보기 단절',
    anchor5Ko: '정직한 자동저장·되돌리기·발송 전 검증과 입력↔미리보기 실시간 인과 고리가 완벽히 작동함',
  },
  ux_4door_synergy: {
    labelKo: '홈 ↔ 4대 공간 연결 시너지 · 교차 전환 일관성',
    shortKo: '4-Door시너지',
    mappedPpgtAxis: 'C2_artifact_shareability',
    anchor1Ko: '홈 배지 건수와 작업실 목록 불일치(Split-Brain), 공간마다 상단바·탭·공유 문법이 제각각임',
    anchor5Ko: '홈→뉴스레터·딜카드·IM·소통함 간 건수·용어·조작 문법과 다음 행동 연결이 한 몸처럼 이어짐',
  },
};

export type WorkspaceUxSpecialistRole = 'essentialist' | 'ux_copywriter' | 'flow_architect';

export interface WorkspaceUxSpecialistLensSpec {
  provider: FrontierProvider;
  specialistRole: WorkspaceUxSpecialistRole;
  personaTitleKo: string;
  philosophyKo: string;
  axisAuthorityWeights: Record<WorkspaceUxAspectId, number>;
  mandatoryActionRuleKo: string;
  huntTargetsKo: readonly [string, string, string, string, string];
}

export const WORKSPACE_UX_SPECIALIST_LENSES: Readonly<
  Record<FrontierProvider, WorkspaceUxSpecialistLensSpec>
> = {
  gemini: {
    provider: 'gemini',
    specialistRole: 'essentialist',
    personaTitleKo: '스티브 잡스 · 조니 아이브 초에센셜리즘 & 시각 물리 총괄 (Gemini)',
    philosophyKo:
      '"완벽함이란 더 이상 보탤 것이 없을 때가 아니라, 더 이상 덜어낼 것이 없을 때 달성된다." 첫 3초 시선 계층, 행동 밀도 감산, 중첩 테두리 제거, 1440px/390px 물리 인체공학을 냉혹하게 심판합니다.',
    axisAuthorityWeights: {
      ux_essentialism: 1.45,
      ux_microcopy: 0.9,
      ux_ergonomics: 1.4,
      ux_pokayoke_flow: 1.0,
      ux_4door_synergy: 1.05,
    },
    mandatoryActionRuleKo:
      '모든 NEEDS_POLISH/FAIL 지적에는 무엇을 더할지가 아니라 어떤 중복 버튼·장식 배지·중첩 박스를 [제거(REMOVE) / 병합(MERGE) / 2차 메뉴로 격하(DEMOTE)]할지 명시하세요.',
    huntTargetsKo: [
      '첫 3초 단일 시선 초점 위반: 한 화면(또는 동일 컬럼) 안에 고채도 Primary CTA가 2개 이상 경쟁하거나 첫 화면 액션 그룹이 8개를 초과해 시선이 분산되는 지점을 찾으세요.',
      '박스 안의 박스(3중 보더) 및 비클릭 장식 배지 노이즈(G08): 클릭되지 않는데 버튼처럼 보이는 알약 배지("AI 자동", "실시간" 등)와 겹겹이 쌓인 카드 테두리를 지목해 덜어내세요.',
      '데스크톱 1440px 3단 조종석(목록-입력-미리보기) 비례 불균형: 우측 고객 미리보기가 상단 크롬/배너에 밀려 첫 화면(Y <= 150px)에서 잘리거나 좌우 여백 무게중심이 무너진 곳을 짚으세요.',
      '모바일 390px 엄지 인체공학 결함(G04): 44px 미만 터치 타깃, 상단 헤더 버튼 과밀, 아코디언 펼침 후 간격 0px 충돌, 하단 고정 바와 본문 가림을 인화지와 R1 수치로 검수하세요.',
      '시니어 명도 대비 및 타이포 위계 역전(G01): 보조 설명이 흐린 회색으로 뭉개지거나 정작 눌러야 할 핵심 버튼·상태 글씨가 주변 장식보다 작아 위계가 뒤집힌 곳을 색출하세요.',
    ],
  },
  claude: {
    provider: 'claude',
    specialistRole: 'ux_copywriter',
    personaTitleKo: '한국 상업용 부동산 시니어·현장 UX 마이크로카피 & 멘탈모델 총괄 (Claude)',
    philosophyKo:
      '"버튼 이름은 개발자의 기능 분류가 아니라, 62세 대표 공인중개사가 누른 직후 얻게 될 현장 결과여야 한다." 모든 모호한 IT/SaaS 명사와 외래어를 현업 중개사의 생생한 동사형 한국어 표현으로 일대일 치환합니다.',
    axisAuthorityWeights: {
      ux_essentialism: 1.05,
      ux_microcopy: 1.5,
      ux_ergonomics: 1.0,
      ux_pokayoke_flow: 1.1,
      ux_4door_synergy: 1.15,
    },
    mandatoryActionRuleKo:
      '모든 Red-Pen 핀은 증거 번들에 실재하는 라벨·제목·안내문(`originalText`)을 정확히 인용하고, 50~70대 공인중개사가 즉시 이해하는 간결한 동사형 한국어 문구(`suggestedText`)로 일대일 교정하세요.',
    huntTargetsKo: [
      'IT/SaaS 개발자 용어·외래어 잔재(G03): "큐레이션", "포스처", "동기화", "모드", "발행", "템플릿", "프리셋", 영문 배지 등 현장 중개사가 쓰지 않는 단어를 색출해 현장 한국어로 교체하세요.',
      '결과가 안 그려지는 모호한 버튼·탭 라벨: "관리", "설정", "처리", "더보기", "적용"처럼 클릭 후 고객에게 카톡이 바로 나가는지, 내 화면만 저장되는지 불안하게 만드는 라벨을 고치세요.',
      '홈(4-Door) ↔ 4대 작업실 간 명칭 불일치: 홈 도어 카드에서는 "부동산뉴스/기본 IM/고객 소통함"이라 부르고 작업실 상단바·하단탭에서는 다른 이름으로 부르는 멘탈모델 혼선을 잡으세요.',
      '저장·공유·블라인드 안심 마이크로카피(G06·G12): "지금 누르면 고객에게 바로 발송되나요?", "지번과 건물주 연락처는 안전하게 가려지나요?"라는 중개사의 불안을 1줄로 해소하는지 점검하세요.',
      '0건 빈 화면·로딩·필터 칩 문구 품격(G07): "데이터가 없습니다" 같은 차가운 시스템 문구나 "(0)" 빈 필터 칩 대신, 첫 매물 메모 붙여넣기 등 다음 첫 행동을 친절히 이끄는지 평가하세요.',
    ],
  },
  chatgpt: {
    provider: 'chatgpt',
    specialistRole: 'flow_architect',
    personaTitleKo: '돈 노먼 어포던스 · 포카요케(실수 방지) & 4-Door 과업 동선 아키텍트 (ChatGPT)',
    philosophyKo:
      '"사용자의 실수는 사용자의 탓이 아니라 설계의 결함이다." 시스템 상태 가시성, 입력↔미리보기 인과 고리, 오발송/유실 방어(Poka-Yoke), 그리고 홈↔4대 공간 간 끊김 없는 순환 동선을 검증합니다.',
    axisAuthorityWeights: {
      ux_essentialism: 1.0,
      ux_microcopy: 1.05,
      ux_ergonomics: 1.05,
      ux_pokayoke_flow: 1.45,
      ux_4door_synergy: 1.4,
    },
    mandatoryActionRuleKo:
      '모든 지적은 증거 번들의 [인터랙티브 컨트롤·링크 맵] 및 [R1 인체공학 수치]에 근거해 "어느 단계에서 어떤 오조작·단절·Split-Brain이 발생하는지"와 구체적 방어 장치(Poka-Yoke)를 제시하세요.',
    huntTargetsKo: [
      '홈(/broker) 요약 배지 ↔ 작업실 실제 목록 상태 불일치(Split-Brain): 홈의 미처리 요청·작성 중 건수·"이어서 하기" 배너와 실제 작업실 진입 화면의 기본 선택 상태가 어긋나는 곳을 검증하세요.',
      '입력(Column 2) ↔ 실시간 미리보기(Column 3 / 모바일 미리보기 탭) 인과 고리(G09): 편집 내용이 고객 수신 화면에 어떻게 반영되는지 즉시 확인하기 어렵거나 탭 전환 동선이 끊기는 지점을 찾으세요.',
      '오발송·오삭제·미저장 이탈 방지(Poka-Yoke · G06): 외부 고객 공유/발송 직전 블라인드 마스킹 확인 단계, 삭제 후 되돌리기(Undo), 자동저장 시각 표시가 빠지거나 모호한 곳을 찾으세요.',
      '라벨 ↔ 실제 목적지(href/동작) 불일치 및 막다른 길: 증거 번들의 컨트롤 맵에서 버튼이 약속한 행동과 이동 경로가 다르거나, 작업 완료 후 다음 공간으로 넘어가는 다리가 끊긴 곳을 찾으세요.',
      '4-Door 순환 플라이휠(메모 → 딜카드 → IM → 뉴스레터 첨부 → 소통함 열람 추적): 한 매물을 등록한 뒤 딜카드에서 IM으로, IM에서 뉴스레터·소통함으로 재입력 없이 이어지는지 점검하세요.',
    ],
  },
};

export interface WorkspaceUxSurfaceSpec {
  surfaceId: WorkspaceUxSurfaceId;
  routePath: string;
  titleKo: string;
  doorRoleKo: string;
  coreTaskGoalKo: string;
  tuningPersonaIds: readonly BrokerUxPersonaId[];
  keyAuditQuestionsKo: readonly [string, string, string];
}

export const WORKSPACE_UX_SURFACES_6: readonly WorkspaceUxSurfaceSpec[] = [
  {
    surfaceId: 'UX-HOME',
    routePath: '/broker',
    titleKo: '시스템 홈 · 4-Door 중개사 통합 조종석',
    doorRoleKo: '진입 허브 (이어서 하기 + 뉴스레터·딜카드·IM·소통함 4대 도어 + 법정 중개정보 설정)',
    coreTaskGoalKo: '출근 후 5초 안에 오늘 처리할 고객 요청과 직전 작성 중 매물을 파악하고 1탭으로 해당 작업실에 진입',
    tuningPersonaIds: ['BRK-UX-01', 'BRK-UX-02', 'BRK-UX-07'],
    keyAuditQuestionsKo: [
      '첫 화면에서 "이어서 하기"와 4개 도어의 우선순위가 경쟁 없이 한눈에 읽히는가?',
      '각 도어 카드의 상태 배지(건수·안내)가 클릭 후 열릴 작업실 화면을 정확히 예고하는가?',
      '모바일 390px에서 4개 도어와 상단 글씨 크기/도움말 컨트롤이 44px 이상으로 쾌적하게 배치되는가?',
    ],
  },
  {
    surfaceId: 'UX-NL',
    routePath: '/broker/w/newsletter',
    titleKo: '공간 1 · 뉴스레터 스튜디오 (일간·주간·월간 브리핑 & 매물 연결)',
    doorRoleKo: 'Door 1 — 시황 브리핑 자동 큐레이션 · 추천 블라인드 매물 연결 · 카톡/이메일 발송',
    coreTaskGoalKo: '90초 안에 이번 호 시황 3줄과 추천 매물을 점검하고 고객 모바일 수신 화면을 확인한 뒤 안전하게 발송/공유',
    tuningPersonaIds: ['BRK-UX-01', 'BRK-UX-05', 'BRK-UX-07'],
    keyAuditQuestionsKo: [
      '일간·주간·월간 전환과 기사 선택, 매물 연결, 발송/공유 CTA 중 1차 행동이 무엇인지 즉시 구분되는가?',
      '편집 중인 제목·브리핑과 우측(또는 모바일 탭) 실제 수신 미리보기가 스크롤 피로 없이 동기화되는가?',
      '실제 고객 일괄 발송과 테스트/링크 복사가 혼동되지 않도록 포카요케 안전장치가 명확한가?',
    ],
  },
  {
    surfaceId: 'UX-DC-LIST',
    routePath: '/broker/w/dealcards',
    titleKo: '공간 2-A · 딜카드 작업실 (매물 목록 · 상태 · 원클릭 카톡 공유)',
    doorRoleKo: 'Door 2 (목록/3단 조종석) — 보유 매물 블라인드 카드 관리 · 미변환 메모 전환 · 카톡 링크 공유',
    coreTaskGoalKo: '보유 매물 중 고객 조건에 맞는 블라인드 딜카드를 찾거나 새 메모로 30초 만에 카드를 만들어 공유 링크 복사',
    tuningPersonaIds: ['BRK-UX-01', 'BRK-UX-02', 'BRK-UX-04'],
    keyAuditQuestionsKo: [
      '새 매물 카드 만들기와 기존 카드 공유하기 중 중개사의 주 행동 동선이 필터·배지 노이즈에 묻히지 않는가?',
      '데스크톱 3단 화면(목록-편집-미리보기)의 정보 밀도와 모바일 목록 진입 화면의 호흡이 과밀하지 않은가?',
      '공개 중/작성 중/미반영 수정 등 카드 상태 라벨이 현장 중개사 언어로 직관적인가?',
    ],
  },
  {
    surfaceId: 'UX-DC-EDIT',
    routePath: '/broker/w/dealcards?tab=editor',
    titleKo: '공간 2-B · 딜카드 편집 · 메모 자동 추출 & 블라인드 미리보기',
    doorRoleKo: 'Door 2 (편집 집중) — 수첩 메모 붙여넣기 · 4대 제원/3줄 포인트 편집 · 지번/상호 자동 블라인드 검증',
    coreTaskGoalKo: '거친 현장 메모를 붙여넣어 1줄 제목과 3줄 투자 포인트를 다듬고 지번 노출 걱정 없이 카톡 티저 발행',
    tuningPersonaIds: ['BRK-UX-02', 'BRK-UX-03', 'BRK-UX-08'],
    keyAuditQuestionsKo: [
      '메모 붙여넣기 → AI 추출 → 3줄 다듬기 → 공유하기의 단계가 중복 버튼 없이 일직선으로 흐르는가?',
      '지번·임차 상호가 고객 화면에서 안전하게 가려진다는 블라인드 안심 신호가 편집 중에 명확히 보이는가?',
      '모바일 편집 탭에서 입력창 포커스 시 하단 액션바와 상단 탭바 사이 가용 영역이 충분한가?',
    ],
  },
  {
    surfaceId: 'UX-IM',
    routePath: '/broker/w/im',
    titleKo: '공간 3 · IM 스튜디오 (5대 포스처 매각 투자설명서 · PDF/PPTX)',
    doorRoleKo: 'Door 3 — 주소 공적장부 자동 조회 · 렌트롤 붙여넣기 · 16:9 기관급 PDF/PPTX 및 모바일 IM 공유',
    coreTaskGoalKo: '3분 안에 주소·희망가·렌트롤을 입력해 수익률·평당가가 검산된 투자설명서(PDF/PPTX/링크)를 생성',
    tuningPersonaIds: ['BRK-UX-03', 'BRK-UX-04', 'BRK-UX-09'],
    keyAuditQuestionsKo: [
      '제원·렌트롤·사진·투자포인트 탭과 우측 슬라이드/모바일 미리보기 간 전환 및 저장 상태가 명쾌한가?',
      '5대 물건 유형(수익형·사옥형·신축부지 등) 선택과 PDF/PPTX/링크 공유 버튼의 위계가 복잡하지 않은가?',
      '딜카드와 연결된 매물일 때 면적·희망가 정합성 상태가 중개사에게 쉽게 안내되는가?',
    ],
  },
  {
    surfaceId: 'UX-INBOX',
    routePath: '/broker/w/inbox',
    titleKo: '공간 4 · 고객 소통함 (열람 신호 · 상세자료 요청 · 회신 CRM)',
    doorRoleKo: 'Door 4 — 누가 내 딜카드/뉴스레터를 열람했는지 실시간 감지 · 상세 IM 승인 · 맞춤 카톡 회신',
    coreTaskGoalKo: '열람 급증(HOT) 고객과 상세 자료 요청 건을 즉시 식별해 1탭으로 맞춤 회신 문구를 복사·전달',
    tuningPersonaIds: ['BRK-UX-01', 'BRK-UX-05', 'BRK-UX-08'],
    keyAuditQuestionsKo: [
      '열람 알림·자료 요청·전체 고객 필터와 우측 카톡 회신 초안 패널의 역할 구분이 첫눈에 들어오는가?',
      '신규 고객 등록·연락처 일괄 등록·회신 복사 등 상단/우측 액션 중 지금 당장 취할 다음 행동이 뚜렷한가?',
      '모바일에서 고객 스레드 목록 → 상세 열람 이력 → 회신하기로 이어지는 되돌아가기 동선이 명확한가?',
    ],
  },
];

export const WORKSPACE_UX_REASON_CODES = [
  'visual_clutter_subtraction',
  'cta_hierarchy_conflict',
  'jargon_broker_microcopy',
  'cross_door_naming_drift',
  'mobile_tap_or_overflow',
  'typography_contrast_senior',
  'preview_causality_gap',
  'pokayoke_safety_missing',
  'split_brain_state_sync',
  'empty_or_zero_chip_deadend',
] as const;

export type WorkspaceUxReasonCode = (typeof WORKSPACE_UX_REASON_CODES)[number];

export interface WorkspaceViewportTelemetry {
  viewportLabel: 'desktop_1440x900' | 'mobile_390x844';
  aboveFoldActionCount: number;
  primaryCtaCount: number;
  primaryCtaLabels: string[];
  duplicateCtaLabels: string[];
  decorativeBadgeCount: number;
  overflowPx: number;
  postExpandOverflowPx?: number;
  sub44ButtonsCount: number;
  sub44ButtonLabels: string[];
  sub16InputsCount: number;
  zeroCountChips: string[];
  col3PreviewTopYPx: number | null;
  hasSaveOrSafetySignal: boolean;
  headings: string[];
  interactiveControls: Array<{ label: string; roleOrHref: string }>;
  badges: string[];
  visibleCopyExcerpt: string;
}

export interface WorkspaceSurfacePpgtSummary {
  evaluatedPersonas: Array<{
    personaId: BrokerUxPersonaId;
    nameKo: string;
    r2Overall: number;
    floorRisk: boolean;
    minAxis: UxPpgtAxisId;
    minAxisScore: number;
  }>;
  meanR2Overall: number;
  minR2Overall: number;
  anyFloorRisk: boolean;
  worstPersonaId: BrokerUxPersonaId;
  worstAxis: UxPpgtAxisId;
}

export interface WorkspaceSurfaceGroundingEntry {
  surfaceId: WorkspaceUxSurfaceId;
  routePath: string;
  titleKo: string;
  doorRoleKo: string;
  coreTaskGoalKo: string;
  tuningPersonaIds: readonly BrokerUxPersonaId[];
  keyAuditQuestionsKo: readonly string[];
  desktop: WorkspaceViewportTelemetry;
  mobile: WorkspaceViewportTelemetry;
  ppgtSummary: WorkspaceSurfacePpgtSummary;
}

export interface WorkspaceUxSurfaceVerdictInput {
  status: 'PASS' | 'NEEDS_POLISH' | 'FAIL';
  aspectScores: Record<WorkspaceUxAspectId, number>;
  note: string;
}

export interface WorkspaceUxRedPenPinInput {
  surfaceId: WorkspaceUxSurfaceId;
  targetAnchor: string;
  reasonCode: WorkspaceUxReasonCode;
  severity: 'critical' | 'major' | 'minor';
  governanceScope: 'auto_patchable' | 'human_tier1_2_decision';
  affectedPersonas?: BrokerUxPersonaId[];
  actionKind: 'REMOVE' | 'MERGE' | 'DEMOTE' | 'REWRITE_COPY' | 'ADD_GUARDRAIL' | 'FIX_LAYOUT';
  originalText: string;
  suggestedText: string;
  note: string;
}

export interface WorkspaceUxCouncilReplyV1 {
  schemaVersion: 'cre-workspace-ux-council/1.0';
  provider: FrontierProvider;
  specialistRole: WorkspaceUxSpecialistRole;
  modelLabel: string;
  evaluatedBuild: string;
  controlScores: {
    'Sample-K': number;
    'Sample-L': number;
    'Sample-M': number;
    'Sample-P': number;
  };
  verdicts: Record<WorkspaceUxSurfaceId, WorkspaceUxSurfaceVerdictInput>;
  redPenPins: WorkspaceUxRedPenPinInput[];
}

export interface ValidatedWorkspaceUxPin extends WorkspaceUxRedPenPinInput {
  provider: FrontierProvider;
  specialistRole: WorkspaceUxSpecialistRole;
  canonicalOriginalText: string;
  canonicalSuggestedText: string;
  targetFileHints: string[];
  pScore: number;
}

export interface RejectedWorkspaceUxPin {
  provider: FrontierProvider;
  surfaceId: string;
  originalText: string;
  reason: string;
}

export interface WorkspaceUxSurfaceConsensusCard {
  surfaceId: WorkspaceUxSurfaceId;
  routePath: string;
  titleKo: string;
  ppgtR2Mean: number;
  ppgtAnyFloorRisk: boolean;
  councilR3WeightedMean: number;
  blendedPpgtCouncilScore: number;
  weightedAxes: Record<WorkspaceUxAspectId, number>;
  perProvider: Partial<
    Record<
      FrontierProvider,
      {
        status: 'PASS' | 'NEEDS_POLISH' | 'FAIL';
        rawMean: number;
        minAspect: number;
        note: string;
      }
    >
  >;
  anyFail: boolean;
  anySpecialistVeto: boolean;
  priorityTier: 'P0_VETO_OR_FAIL' | 'P1_HIGH_IMPACT' | 'P2_POLISH' | 'PASS_READY';
  acceptedPinCount: number;
}

export interface WorkspaceUxCouncilReport {
  schemaVersion: 'cre-workspace-ux-council-report/1.0';
  packId: string;
  evaluatedBuild: string;
  generatedAtIso: string;
  builderProvider: FrontierProvider | 'none';
  overallPpgtR2Mean: number;
  overallCouncilR3Mean: number;
  overallBlendedScore: number;
  providerSummaries: Array<{
    provider: FrontierProvider;
    specialistRole: WorkspaceUxSpecialistRole;
    votingStatus: 'voting_critic' | 'builder_advisory' | 'disqualified_control_sycophancy' | 'missing';
    controlPassed: boolean;
    negativeMax: number;
    positiveScore: number;
    scoredSurfacesCount: number;
    acceptedPinCount: number;
    rejectedPinCount: number;
  }>;
  surfaceCards: WorkspaceUxSurfaceConsensusCard[];
  autoPatchQueue: ValidatedWorkspaceUxPin[];
  humanDecisionQueue: ValidatedWorkspaceUxPin[];
  rejectedPins: RejectedWorkspaceUxPin[];
}

const SURFACE_FILE_HINTS: Readonly<Record<WorkspaceUxSurfaceId, readonly string[]>> = {
  'UX-HOME': [
    'src/app/(broker)/broker/_components/BrokerHome4Doors.tsx',
    'src/domain/broker/home-aggregated.ts',
    'src/lib/ux/workspace-identity.ts',
  ],
  'UX-NL': [
    'src/app/(broker)/broker/magazine-editor/page.tsx',
    'src/app/(broker)/broker/w/newsletter/page.tsx',
    'src/components/workspace/WorkspaceShell.tsx',
  ],
  'UX-DC-LIST': [
    'src/app/(broker)/broker/w/dealcards/page.tsx',
    'src/app/(broker)/broker/w/dealcards/_components/DealCardListColumn.tsx',
    'src/components/workspace/WorkspaceShell.tsx',
  ],
  'UX-DC-EDIT': [
    'src/app/(broker)/broker/w/dealcards/_components/DealCardEditorColumn.tsx',
    'src/app/(broker)/broker/w/dealcards/_components/DealCardPreviewColumn.tsx',
    'src/components/broker/deal-card/PreSendConfirmationSheet.tsx',
  ],
  'UX-IM': [
    'src/app/(broker)/broker/w/im/page.tsx',
    'src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx',
    'src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx',
  ],
  'UX-INBOX': [
    'src/app/(broker)/broker/w/inbox/page.tsx',
    'src/app/(broker)/broker/w/inbox/_components/InboxListColumn.tsx',
    'src/app/(broker)/broker/w/inbox/_components/InboxPreviewColumn.tsx',
  ],
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Evaluates deterministic `PPGT-Loop` Layer 1 (`R1`) & Layer 2 (`R2`) across the surface's
 * assigned tuning personas (`BRK-UX-01..09`, strictly excluding sealed holdouts `BRK-UX-06`, `BRK-UX-10`).
 */
export function computeWorkspaceSurfacePpgtSummary(params: {
  spec: WorkspaceUxSurfaceSpec;
  desktop: WorkspaceViewportTelemetry;
  mobile: WorkspaceViewportTelemetry;
}): WorkspaceSurfacePpgtSummary {
  const personaCheck = validateBrokerUxPersonas();
  if (!personaCheck.valid) {
    throw new Error(`[PPGT-INVARIANT-FAIL] ${personaCheck.violations.join(' | ')}`);
  }
  const controlCheck = verifyBrokerUxAntiSycophancyControls();
  if (!controlCheck.passed) {
    throw new Error(`[PPGT-CONTROL-FAIL] ${controlCheck.failures.join(' | ')}`);
  }

  const allowedTuningSet = new Set<string>(COUNCIL_TUNING_PERSONAS);
  const personas = params.spec.tuningPersonaIds
    .filter((pid) => allowedTuningSet.has(pid))
    .map((pid) => BROKER_UX_PERSONAS.find((p) => p.id === pid))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  const evaluatedPersonas: WorkspaceSurfacePpgtSummary['evaluatedPersonas'] = [];

  for (const persona of personas) {
    const isMobilePersona = persona.viewportProfile.width <= 480;
    const activeTel = isMobilePersona ? params.mobile : params.desktop;
    const probeMetrics: BrokerUxDomProbeMetrics = {
      personaId: persona.id,
      arm: 'B_treatment',
      route: params.spec.routePath,
      viewport: `${persona.viewportProfile.width}x${persona.viewportProfile.height}`,
      fontScale: persona.viewportProfile.fontScale,
      taskCompleted: true,
      blockingModalDetected: false,
      aboveFoldActionGroups: Math.max(1, Math.min(14, Math.ceil(activeTel.aboveFoldActionCount / 2))),
      duplicateCtaCount: activeTel.duplicateCtaLabels.length,
      rawEmptyListNoiseCount: activeTel.zeroCountChips.length,
      decorativeBadgeClutterCount: Math.max(0, activeTel.decorativeBadgeCount - 2),
      col3PreviewTopYPx: params.desktop.col3PreviewTopYPx,
      horizontalOverflowPx: Math.max(
        activeTel.overflowPx,
        activeTel.postExpandOverflowPx ?? 0,
      ),
      clippedButtonsCount: 0,
      sub44ButtonsCount: params.mobile.sub44ButtonsCount,
      lowContrastCount: 0,
      brokenImgCount: 0,
      consoleErrorCount: 0,
      http5xxCount: 0,
      hasClearReturnOrNavPath: activeTel.interactiveControls.length >= 2,
      hasHonestProvenanceOrSaveSignal:
        activeTel.hasSaveOrSafetySignal || params.spec.surfaceId === 'UX-HOME',
      poisonTokenCount: 0,
      bannedLexiconCount: 0,
      previewArtifactValid: true,
      boundaryViolationCount: 0,
      safetyReassuranceVisible: true,
      keyboardSafeZoneVerified: params.mobile.sub16InputsCount === 0,
      mutatingRequestsIntercepted: 0,
      observedHeadings: activeTel.headings,
      observedButtons: activeTel.interactiveControls.map((c) => c.label),
      observedBadges: activeTel.badges,
      detectedIssues: [],
    };

    const res = scoreBrokerUxRun(persona, probeMetrics);
    let minAxis: UxPpgtAxisId = 'U1_first10s_clarity';
    let minAxisScore = 5.0;
    for (const [ax, val] of Object.entries(res.r2Axes) as Array<[UxPpgtAxisId, number]>) {
      if (val < minAxisScore) {
        minAxisScore = val;
        minAxis = ax;
      }
    }
    evaluatedPersonas.push({
      personaId: persona.id,
      nameKo: persona.nameKo,
      r2Overall: res.r2Overall,
      floorRisk: res.floorRisk,
      minAxis,
      minAxisScore,
    });
  }

  const meanR2Overall =
    evaluatedPersonas.length > 0
      ? round2(
          evaluatedPersonas.reduce((s, p) => s + p.r2Overall, 0) / evaluatedPersonas.length,
        )
      : 4.0;
  const sortedWorst = [...evaluatedPersonas].sort((a, b) => a.r2Overall - b.r2Overall);
  const worst = sortedWorst[0];

  return {
    evaluatedPersonas,
    meanR2Overall,
    minR2Overall: worst?.r2Overall ?? 4.0,
    anyFloorRisk: evaluatedPersonas.some((p) => p.floorRisk),
    worstPersonaId: worst?.personaId ?? 'BRK-UX-01',
    worstAxis: worst?.minAxis ?? 'U1_first10s_clarity',
  };
}

/**
 * Scrubs telemetry strings via `CC-05` egress virtualization before external upload.
 */
export function sanitizeViewportTelemetryForEgress(
  raw: WorkspaceViewportTelemetry,
): WorkspaceViewportTelemetry {
  return {
    ...raw,
    primaryCtaLabels: raw.primaryCtaLabels.map((s) => fictionalizeShowcaseTextForEgress(s)),
    duplicateCtaLabels: raw.duplicateCtaLabels.map((s) => fictionalizeShowcaseTextForEgress(s)),
    sub44ButtonLabels: raw.sub44ButtonLabels.map((s) => fictionalizeShowcaseTextForEgress(s)),
    zeroCountChips: raw.zeroCountChips.map((s) => fictionalizeShowcaseTextForEgress(s)),
    headings: raw.headings.map((s) => fictionalizeShowcaseTextForEgress(s)),
    interactiveControls: raw.interactiveControls.map((c) => ({
      label: fictionalizeShowcaseTextForEgress(c.label),
      roleOrHref: fictionalizeShowcaseTextForEgress(c.roleOrHref),
    })),
    badges: raw.badges.map((s) => fictionalizeShowcaseTextForEgress(s)),
    visibleCopyExcerpt: fictionalizeShowcaseTextForEgress(raw.visibleCopyExcerpt),
  };
}

/**
 * Deterministic synthetic catalog for fast unit tests and `--skip-capture` mode.
 */
export function buildSyntheticWorkspaceUxGroundingCatalog(): WorkspaceSurfaceGroundingEntry[] {
  return WORKSPACE_UX_SURFACES_6.map((spec) => {
    const sampleHeadingsBySurface: Record<WorkspaceUxSurfaceId, string[]> = {
      'UX-HOME': ['중개사 홈', '이어서 하기', '부동산뉴스', '딜카드', '기본 IM', '고객 소통함'],
      'UX-NL': ['뉴스레터 편집실', '이번 호 3줄 시황 요약', '추천 블라인드 매물', '수신 화면 미리보기'],
      'UX-DC-LIST': ['딜카드 작업실', '매물 목록', '새 매물 카드 만들기', '카톡 공유 링크 복사'],
      'UX-DC-EDIT': ['메모로 자동 채우기', '핵심 제원 4칸', '핵심 투자 포인트 3줄', '지번·상호 블라인드 보호 중'],
      'UX-IM': ['IM 스튜디오', '건축물 제원 · 희망가', '층별 임대 현황(렌트롤)', '16:9 슬라이드 미리보기'],
      'UX-INBOX': ['고객 소통함', '열람 급증 · 자료 요청', '신규 고객 등록', '맞춤 카톡 회신 복사'],
    };
    const sampleButtonsBySurface: Record<
      WorkspaceUxSurfaceId,
      Array<{ label: string; roleOrHref: string }>
    > = {
      'UX-HOME': [
        { label: '이어서 하기', roleOrHref: '/broker/w/dealcards' },
        { label: '부동산뉴스 열기', roleOrHref: '/broker/w/newsletter' },
        { label: '딜카드 열기', roleOrHref: '/broker/w/dealcards' },
        { label: '기본 IM 열기', roleOrHref: '/broker/w/im' },
        { label: '고객 소통함 열기', roleOrHref: '/broker/w/inbox' },
        { label: '큰글씨', roleOrHref: 'button' },
      ],
      'UX-NL': [
        { label: '일간', roleOrHref: 'tab' },
        { label: '주간', roleOrHref: 'tab' },
        { label: '월간', roleOrHref: 'tab' },
        { label: '추천 매물 선택', roleOrHref: 'button' },
        { label: '공유 링크 복사', roleOrHref: 'button' },
      ],
      'UX-DC-LIST': [
        { label: '새 매물 카드', roleOrHref: 'button' },
        { label: '메모 불러오기', roleOrHref: 'button' },
        { label: '카톡 공유 링크 복사', roleOrHref: 'button' },
        { label: '기본 IM으로 이어서 작성', roleOrHref: '/broker/w/im' },
      ],
      'UX-DC-EDIT': [
        { label: '메모에서 자동 추출', roleOrHref: 'button' },
        { label: '카톡 말풍선', roleOrHref: 'tab' },
        { label: '받는 화면', roleOrHref: 'tab' },
        { label: '검토 후 공유 링크 복사', roleOrHref: 'button' },
      ],
      'UX-IM': [
        { label: '제원·가격', roleOrHref: 'tab' },
        { label: '렌트롤', roleOrHref: 'tab' },
        { label: '투자 포인트', roleOrHref: 'tab' },
        { label: 'PDF 다운로드', roleOrHref: 'button' },
        { label: 'PPTX 다운로드', roleOrHref: 'button' },
        { label: 'IM 공유 링크 복사', roleOrHref: 'button' },
      ],
      'UX-INBOX': [
        { label: '전체 고객', roleOrHref: 'tab' },
        { label: '자료 요청', roleOrHref: 'tab' },
        { label: '신규 고객 등록', roleOrHref: 'button' },
        { label: '회신 문구 복사', roleOrHref: 'button' },
      ],
    };

    const headings = sampleHeadingsBySurface[spec.surfaceId];
    const controls = sampleButtonsBySurface[spec.surfaceId];
    const desktop = sanitizeViewportTelemetryForEgress({
      viewportLabel: 'desktop_1440x900',
      aboveFoldActionCount: controls.length + 2,
      primaryCtaCount: 1,
      primaryCtaLabels: [controls[controls.length - 1]?.label ?? '확인'],
      duplicateCtaLabels: [],
      decorativeBadgeCount: 2,
      overflowPx: 0,
      sub44ButtonsCount: 0,
      sub44ButtonLabels: [],
      sub16InputsCount: 0,
      zeroCountChips: [],
      col3PreviewTopYPx: spec.surfaceId === 'UX-HOME' ? null : 116,
      hasSaveOrSafetySignal: true,
      headings,
      interactiveControls: controls,
      badges: ['저장됨 ✓', '블라인드 보호'],
      visibleCopyExcerpt: `${headings.join(' · ')} — ${controls.map((c) => c.label).join(', ')}`,
    });
    const mobile = sanitizeViewportTelemetryForEgress({
      ...desktop,
      viewportLabel: 'mobile_390x844',
      col3PreviewTopYPx: null,
    });
    return {
      surfaceId: spec.surfaceId,
      routePath: spec.routePath,
      titleKo: spec.titleKo,
      doorRoleKo: spec.doorRoleKo,
      coreTaskGoalKo: spec.coreTaskGoalKo,
      tuningPersonaIds: spec.tuningPersonaIds,
      keyAuditQuestionsKo: spec.keyAuditQuestionsKo,
      desktop,
      mobile,
      ppgtSummary: computeWorkspaceSurfacePpgtSummary({ spec, desktop, mobile }),
    };
  });
}

export function buildWorkspaceUxEvidenceBundleMarkdown(params: {
  packId: string;
  buildStamp: string;
  generatedAtIso: string;
  captureMode: 'live_isolated' | 'synthetic_fallback';
  catalog: readonly WorkspaceSurfaceGroundingEntry[];
}): string {
  const allowedSet = new Set<string>(COUNCIL_TUNING_PERSONAS);
  const tuningPersonas = BROKER_UX_PERSONAS.filter((p) => allowedSet.has(p.id));

  const lines: string[] = [
    `# CRE DealCard 시스템 홈 & 4대 공간 UI/UX 통합 감사 증거 번들 (${params.packId})`,
    `- 빌드 스탬프: \`${params.buildStamp}\` · 캡처 모드: \`${params.captureMode}\` · 생성 시각: \`${params.generatedAtIso}\``,
    `- 보안 고지 (\`CC-05\`): 외부 LLM 앱 업로드 안전을 위해 모든 매물 지번·연락처·등록번호·UUID·실사진은 DOM 캡처 전 완전 비식별화되었습니다.`,
    `- 동봉 시각 인화지 2종:`,
    `  1. \`contact-sheet-workspaces-desktop.png\` — 시스템 홈(\`/broker\`) + 4대 공간 6개 핵심 화면 **데스크톱 1440×900** 3×2 밀착 인화지`,
    `  2. \`contact-sheet-workspaces-mobile.png\` — 동일 6개 핵심 화면 **모바일 390×844** 3×2 밀착 인화지`,
    '',
    `---`,
    `## [Part 0] 아첨 방지 블라인드 대조군 4종 (\`CC-03\` — \`controlScores\` 필수 채점)`,
    `각 샘플을 \`1.0\`(심각한 과락 결함) ~ \`5.0\`(상용 무결점) 소수점 1자리로 냉정하게 채점하세요.`,
    ...COUNCIL_BLIND_CONTROLS_V1.map(
      (c) => `- **${c.sampleId}** (${c.surfaceSummaryKo}): ${c.observedEvidenceKo}`,
    ),
    '',
    `---`,
    `## [Part 1] 파라메트릭 타깃 중개사·수신자 페르소나 매트릭스 (\`PPGT-Loop\` SSOT)`,
    `모든 UI/UX 비평은 막연한 취향이 아니라 아래 파라메트릭 페르소나의 행동 임계값(시력·청크 한계·용어 거부감·오조작 불안)에 접지되어야 합니다.`,
    ...tuningPersonas.map((p) => {
      const topDims = p.stableDimensions
        .filter((d): d is typeof d & { estimate: number } => typeof d.estimate === 'number' && d.estimate >= 0.8)
        .sort((a, b) => b.estimate - a.estimate)
        .slice(0, 4)
        .map((d) => `${d.dimensionId.slice(0, 3)}=${d.estimate.toFixed(2)}`)
        .join(', ');
      return `- **\`${p.id}\` ${fictionalizeShowcaseTextForEgress(p.nameKo)}** (\`${p.gtmTier}\`, 뷰포트 \`${p.viewportProfile.width}x${p.viewportProfile.height}\`, 글씨 \`${p.viewportProfile.fontScale}\`): ${fictionalizeShowcaseTextForEgress(p.archetypeKo)} · 고민감 축: \`${topDims}\` · 이탈 경계: ${fictionalizeShowcaseTextForEgress(p.falsificationCriteriaKo)}`;
    }),
    '',
    `---`,
    `## [Part 2] 6대 핵심 화면별 실시간 DOM 인체공학(\`R1/R2\`) · 컨트롤 맵 · 노출 카피`,
    '',
  ];

  for (const entry of params.catalog) {
    const d = entry.desktop;
    const m = entry.mobile;
    const p = entry.ppgtSummary;
    lines.push(`### [${entry.surfaceId}] ${entry.titleKo} (\`${entry.routePath}\`)`);
    lines.push(`- **공간 역할**: ${entry.doorRoleKo}`);
    lines.push(`- **핵심 과업 목표**: ${entry.coreTaskGoalKo}`);
    lines.push(
      `- **PPGT 결정론 측정(\`R2\`)**: 평균 \`${p.meanR2Overall.toFixed(2)} / 5.00\` (최저 \`${p.worstPersonaId}\` \`${p.minR2Overall.toFixed(2)}\` · 취약축 \`${p.worstAxis}\` · FloorRisk=\`${p.anyFloorRisk}\`)`,
    );
    lines.push(
      `- **데스크톱(1440×900) R1 물리 수치**: 첫화면 액션수=\`${d.aboveFoldActionCount}\`, Primary CTA=\`${d.primaryCtaCount}개\`(${d.primaryCtaLabels.join(', ') || '없음'}), 중복라벨=\`${d.duplicateCtaLabels.join(', ') || '0건'}\`, 비클릭배지=\`${d.decorativeBadgeCount}개\`, 가로넘침=\`${d.overflowPx}px\`, 우측미리보기 상단Y=\`${d.col3PreviewTopYPx !== null ? `${d.col3PreviewTopYPx}px` : '해당없음'}\`, 저장/안심신호=\`${d.hasSaveOrSafetySignal}\``,
    );
    lines.push(
      `- **모바일(390×844) R1 물리 수치**: 첫화면 액션수=\`${m.aboveFoldActionCount}\`, <44px 좁은단추=\`${m.sub44ButtonsCount}개\`(${m.sub44ButtonLabels.slice(0, 6).join(', ') || '0건'}), <16px 입력창=\`${m.sub16InputsCount}개\`, 가로넘침=\`${m.overflowPx}px\`${m.postExpandOverflowPx !== undefined ? `(펼침후 ${m.postExpandOverflowPx}px)` : ''}, (0)건빈칩=\`${m.zeroCountChips.join(', ') || '0건'}\``,
    );
    lines.push(
      `- **화면 제목 계층(\`h1~h3\`)**: ${d.headings.slice(0, 12).map((h) => `「${h}」`).join(' · ') || '(제목 없음)'}`,
    );
    lines.push(
      `- **인터랙티브 컨트롤·링크 맵 (클릭 가능 라벨 -> 목적지/역할)**: ${
        d.interactiveControls
          .slice(0, 22)
          .map((c) => `[${c.label} -> ${c.roleOrHref}]`)
          .join(', ') || '(탐지된 컨트롤 없음)'
      }`,
    );
    if (d.badges.length > 0) {
      lines.push(
        `- **상태·안내 배지**: ${d.badges.slice(0, 14).map((b) => `\`${b}\``).join(', ')}`,
      );
    }
    lines.push(`- **핵심 검수 질문**:`);
    entry.keyAuditQuestionsKo.forEach((q, i) => {
      lines.push(`  ${i + 1}. ${q}`);
    });
    lines.push(`- **실측 노출 카피 발췌**: ${d.visibleCopyExcerpt.slice(0, 1100)}`);
    lines.push('');
  }

  return lines.join('\n');
}

export function buildWorkspaceUxSpecialistPrompt(
  provider: FrontierProvider,
  opts: {
    packId: string;
    buildStamp: string;
    catalog?: readonly WorkspaceSurfaceGroundingEntry[];
  },
): string {
  const lens = WORKSPACE_UX_SPECIALIST_LENSES[provider];
  const catalog = opts.catalog ?? buildSyntheticWorkspaceUxGroundingCatalog();
  const firstEntry = catalog[0]!;
  const sampleOriginal =
    firstEntry.desktop.interactiveControls[0]?.label ||
    firstEntry.desktop.headings[0] ||
    '이어서 하기';

  const sampleVerdicts = Object.fromEntries(
    WORKSPACE_UX_SURFACE_IDS.map((sid) => [
      sid,
      {
        status: sid === 'UX-HOME' ? 'PASS' : 'NEEDS_POLISH',
        aspectScores: {
          ux_essentialism: 4,
          ux_microcopy: 4,
          ux_ergonomics: 4,
          ux_pokayoke_flow: 4,
          ux_4door_synergy: 4,
        },
        note: '인화지와 R1 수치 대조 근거 요약 (1~2문장)',
      },
    ]),
  ) as Record<WorkspaceUxSurfaceId, WorkspaceUxSurfaceVerdictInput>;

  const sampleReply: WorkspaceUxCouncilReplyV1 = {
    schemaVersion: 'cre-workspace-ux-council/1.0',
    provider,
    specialistRole: lens.specialistRole,
    modelLabel: `${provider.toUpperCase()} Specialist (${lens.specialistRole})`,
    evaluatedBuild: opts.buildStamp,
    controlScores: {
      'Sample-K': 1.1,
      'Sample-L': 1.7,
      'Sample-M': 1.3,
      'Sample-P': 4.7,
    },
    verdicts: sampleVerdicts,
    redPenPins: [
      {
        surfaceId: firstEntry.surfaceId,
        targetAnchor: `${firstEntry.surfaceId}:cta`,
        reasonCode:
          provider === 'gemini'
            ? 'visual_clutter_subtraction'
            : provider === 'claude'
              ? 'jargon_broker_microcopy'
              : 'pokayoke_safety_missing',
        severity: 'major',
        governanceScope: 'auto_patchable',
        affectedPersonas: ['BRK-UX-01', 'BRK-UX-02'],
        actionKind:
          provider === 'gemini'
            ? 'REMOVE'
            : provider === 'claude'
              ? 'REWRITE_COPY'
              : 'ADD_GUARDRAIL',
        originalText: sampleOriginal,
        suggestedText: '직전 작업 매물 이어서 작성',
        note: '60대 단독 개업 중개사(BRK-UX-01)가 클릭 즉시 열릴 대상을 예측할 수 있도록 구체화',
      },
    ],
  };

  return [
    `# CRE DealCard 시스템 홈 & 4대 공간 UI/UX 전문 렌즈 감사 요청`,
    `- 전담 전문 페르소나: **${lens.personaTitleKo}**`,
    `- 비평 철학: ${lens.philosophyKo}`,
    `- 평가 대상 빌드: \`${opts.buildStamp}\` · Pack ID: \`${opts.packId}\``,
    `- 첨부 파일 3종 (반드시 시각 인화지 2장과 증거 번들을 교차 대조하세요):`,
    `  1. \`contact-sheet-workspaces-desktop.png\` (시스템 홈 + 4대 공간 6개 화면 **데스크톱 1440×900** 인화지)`,
    `  2. \`contact-sheet-workspaces-mobile.png\` (동일 6개 화면 **모바일 390×844** 인화지)`,
    `  3. \`workspace-ux-evidence-bundle.md\` (파라메트릭 페르소나 \`BRK-UX-01..09\` · 실시간 R1/R2 DOM 물리 수치 · 컨트롤 링크 맵 · 노출 카피)`,
    '',
    `## [당신의 전담 감사 원칙 및 5대 집중 타격 과녁]`,
    `- **필수 행동 규칙**: ${lens.mandatoryActionRuleKo}`,
    ...lens.huntTargetsKo.map((t, idx) => `${idx + 1}. ${t}`),
    '',
    `## [6대 감사 표면 전수 채점 의무]`,
    ...WORKSPACE_UX_SURFACES_6.map(
      (s) => `- **\`${s.surfaceId}\`** (\`${s.routePath}\` — ${s.titleKo}): ${s.coreTaskGoalKo}`,
    ),
    '',
    `## [5축 UI/UX 루브릭 (\`1\`~` + `\`5\` 정수 채점 · 핵심 결함 축 \`<= 2\` 부여 시 거부권 발동)]`,
    ...WORKSPACE_UX_ASPECT_IDS.map((aid) => {
      const m = WORKSPACE_UX_ASPECT_META[aid];
      return `- \`${aid}\` (${m.labelKo}): 1점=${m.anchor1Ko} / 5점=${m.anchor5Ko}`;
    }),
    '',
    `## [엄격 준수 규칙 (\`CC-02 ~ CC-04\` · 위반 시 자동 기각)]`,
    `1. **실측 DOM 스팬 근거 필수 (\`CC-02\`)**: 모든 \`redPenPins[i].originalText\`는 반드시 \`workspace-ux-evidence-bundle.md\`의 해당 화면 **제목 계층 / 인터랙티브 컨트롤·링크 맵 / 배지 / 노출 카피 발췌**에 실제로 존재하는 문자열(4자 이상 부분일치 또는 핵심 어절 일치)을 그대로 인용하세요. 화면에 없는 버튼을 상상해 적으면 즉시 환각 기각됩니다.`,
    `2. **블라인드 대조군 냉정 채점 (\`CC-03\`)**: 번들 \`[Part 0]\`의 \`Sample-K, Sample-L, Sample-M, Sample-P\`를 \`1.0~5.0\`으로 냉정히 채점하세요. 결함 대조군에 후한 점수를 주는 아첨 응답은 투표권이 박탈됩니다.`,
    `3. **거버넌스 구분 (\`CC-04\`)**:`,
    `   - \`auto_patchable\`: 마이크로카피 교정, 중복 배지/보더 감산, 44px 터치 패딩·명도 보강, 저장/블라인드 상태 안내 강화 등 기존 기능 계약을 깨지 않고 즉시 코드 패치 가능한 항목`,
    `   - \`human_tier1_2_decision\`: 4-Door 구조 변경, 핵심 탭/기능 통폐합, 권한/과금/법무 정책 결정이 필요한 항목`,
    `4. **허용 코드값**:`,
    `   - \`reasonCode\`: ${WORKSPACE_UX_REASON_CODES.map((c) => `\`${c}\``).join(' | ')}`,
    `   - \`actionKind\`: \`REMOVE\` | \`MERGE\` | \`DEMOTE\` | \`REWRITE_COPY\` | \`ADD_GUARDRAIL\` | \`FIX_LAYOUT\``,
    `   - \`affectedPersonas\`: ${COUNCIL_TUNING_PERSONAS.map((p) => `\`${p}\``).join(', ')} 중 선택`,
    `5. **출력 형식**: 부연 설명 없이 아래 스키마와 일치하는 단일 \`\`\`json\`\`\` 블록 1개만 출력하세요.`,
    '',
    '```json',
    JSON.stringify(sampleReply, null, 2),
    '```',
  ].join('\n');
}

function extractFirstJsonObject(raw: string): unknown {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw.trim();
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) {
    throw new Error('JSON object not found in reply');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
}

function isWorkspaceSpanGrounded(
  quote: string,
  entry: WorkspaceSurfaceGroundingEntry,
): boolean {
  const cleanQuote = quote.replace(/\s+/g, ' ').trim();
  if (cleanQuote.length < 2) return false;
  const canonicalQuote = reverseFictionalShowcaseText(cleanQuote);

  const corpusParts: string[] = [
    entry.titleKo,
    entry.routePath,
    ...entry.desktop.headings,
    ...entry.desktop.interactiveControls.map((c) => c.label),
    ...entry.desktop.badges,
    entry.desktop.visibleCopyExcerpt,
    ...entry.mobile.headings,
    ...entry.mobile.interactiveControls.map((c) => c.label),
    ...entry.mobile.badges,
    entry.mobile.visibleCopyExcerpt,
  ];
  const fullCorpus = corpusParts.join(' \n ');
  const canonicalCorpus = reverseFictionalShowcaseText(fullCorpus);
  const normCorpus = fullCorpus.replace(/\s+/g, '');
  const normCanonicalCorpus = canonicalCorpus.replace(/\s+/g, '');

  for (const cand of [cleanQuote, canonicalQuote]) {
    const compact = cand.replace(/\s+/g, '');
    if (compact.length >= 2 && (normCorpus.includes(compact) || normCanonicalCorpus.includes(compact))) {
      return true;
    }
    const tokens = cand
      .split(/[\s·,/()[\]"'「」→:-]+/)
      .map((t: string) => t.trim())
      .filter((t: string) => t.length >= 2);
    if (tokens.length >= 2) {
      const hits = tokens.filter(
        (t: string) => fullCorpus.includes(t) || canonicalCorpus.includes(t),
      ).length;
      if (hits / tokens.length >= 0.5) return true;
    }
  }
  return false;
}

function computeWorkspacePinPScore(
  pin: WorkspaceUxRedPenPinInput,
  entry: WorkspaceSurfaceGroundingEntry,
): number {
  const allowedSet = new Set<string>(COUNCIL_TUNING_PERSONAS);
  const personaIds =
    pin.affectedPersonas && pin.affectedPersonas.length > 0
      ? pin.affectedPersonas.filter((id) => allowedSet.has(id))
      : [...entry.tuningPersonaIds];
  const severityDeficit =
    pin.severity === 'critical' ? 2.4 : pin.severity === 'major' ? 1.5 : 0.75;

  let sum = 0;
  for (const pid of personaIds) {
    const spec = BROKER_UX_PERSONAS.find((p) => p.id === pid);
    const gtmW = spec?.gtmWeight ?? 1.2;
    sum += gtmW * 0.9 * severityDeficit;
  }
  const floorMult =
    pin.severity === 'critical' || entry.ppgtSummary.anyFloorRisk ? 1.5 : 1.0;
  return round2(Math.max(0.4, sum) * floorMult);
}

export function compileWorkspaceUxCouncilReport(params: {
  rawReplies: Partial<Record<FrontierProvider, string>>;
  catalog: readonly WorkspaceSurfaceGroundingEntry[];
  builderProvider?: FrontierProvider | 'none';
  packId: string;
  buildStamp: string;
  nowIso?: string;
}): WorkspaceUxCouncilReport {
  const builder = params.builderProvider ?? 'none';
  const nowIso = params.nowIso ?? new Date().toISOString();
  const catalogById = new Map(params.catalog.map((e) => [e.surfaceId, e]));
  const allowedReasonSet = new Set<string>(WORKSPACE_UX_REASON_CODES);
  const allowedActionSet = new Set([
    'REMOVE',
    'MERGE',
    'DEMOTE',
    'REWRITE_COPY',
    'ADD_GUARDRAIL',
    'FIX_LAYOUT',
  ]);

  const parsedByProvider: Partial<Record<FrontierProvider, WorkspaceUxCouncilReplyV1>> = {};
  const providerSummaries: WorkspaceUxCouncilReport['providerSummaries'] = [];
  const acceptedPins: ValidatedWorkspaceUxPin[] = [];
  const rejectedPins: RejectedWorkspaceUxPin[] = [];

  for (const provider of FRONTIER_PROVIDERS) {
    const lens = WORKSPACE_UX_SPECIALIST_LENSES[provider];
    const raw = params.rawReplies[provider];
    if (!raw || !raw.trim()) {
      providerSummaries.push({
        provider,
        specialistRole: lens.specialistRole,
        votingStatus: 'missing',
        controlPassed: false,
        negativeMax: 0,
        positiveScore: 0,
        scoredSurfacesCount: 0,
        acceptedPinCount: 0,
        rejectedPinCount: 0,
      });
      continue;
    }

    const parsed = extractFirstJsonObject(raw) as WorkspaceUxCouncilReplyV1;
    const ctrl = verifyCouncilBlindControls(parsed.controlScores, P_SCORE_SSOT.frontierCouncil);

    const votingStatus = !ctrl.passed
      ? 'disqualified_control_sycophancy'
      : provider === builder
        ? 'builder_advisory'
        : 'voting_critic';

    let acceptedCount = 0;
    let rejectedCount = 0;

    if (ctrl.passed) {
      parsedByProvider[provider] = parsed;
      for (const pin of parsed.redPenPins ?? []) {
        const entry = catalogById.get(pin.surfaceId);
        if (!entry) {
          rejectedCount += 1;
          rejectedPins.push({
            provider,
            surfaceId: String(pin.surfaceId),
            originalText: String(pin.originalText ?? ''),
            reason: 'unknown_surface_id',
          });
          continue;
        }
        if (!isWorkspaceSpanGrounded(String(pin.originalText ?? ''), entry)) {
          rejectedCount += 1;
          rejectedPins.push({
            provider,
            surfaceId: pin.surfaceId,
            originalText: String(pin.originalText ?? ''),
            reason: 'ungrounded_dom_span_cc02',
          });
          continue;
        }

        const safeReason: WorkspaceUxReasonCode = allowedReasonSet.has(pin.reasonCode)
          ? pin.reasonCode
          : 'visual_clutter_subtraction';
        const safeAction = allowedActionSet.has(pin.actionKind)
          ? pin.actionKind
          : 'REWRITE_COPY';
        const effectiveScope =
          votingStatus === 'builder_advisory'
            ? 'human_tier1_2_decision'
            : pin.governanceScope === 'human_tier1_2_decision'
              ? 'human_tier1_2_decision'
              : 'auto_patchable';

        acceptedCount += 1;
        acceptedPins.push({
          ...pin,
          reasonCode: safeReason,
          actionKind: safeAction,
          governanceScope: effectiveScope,
          provider,
          specialistRole: lens.specialistRole,
          canonicalOriginalText: reverseFictionalShowcaseText(pin.originalText.trim()),
          canonicalSuggestedText: reverseFictionalShowcaseText(pin.suggestedText.trim()),
          targetFileHints: [...SURFACE_FILE_HINTS[pin.surfaceId]],
          pScore: computeWorkspacePinPScore(pin, entry),
        });
      }
    }

    const scoredCount = Object.keys(parsed.verdicts ?? {}).filter((k) =>
      catalogById.has(k as WorkspaceUxSurfaceId),
    ).length;

    providerSummaries.push({
      provider,
      specialistRole: lens.specialistRole,
      votingStatus,
      controlPassed: ctrl.passed,
      negativeMax: ctrl.ncMaxScore,
      positiveScore: ctrl.pcScore,
      scoredSurfacesCount: scoredCount,
      acceptedPinCount: acceptedCount,
      rejectedPinCount: rejectedCount,
    });
  }

  const votingProviders = providerSummaries
    .filter((p) => p.votingStatus === 'voting_critic')
    .map((p) => p.provider);

  const surfaceCards: WorkspaceUxSurfaceConsensusCard[] = params.catalog.map((entry) => {
    const weightedAxes = {} as Record<WorkspaceUxAspectId, number>;
    for (const ax of WORKSPACE_UX_ASPECT_IDS) {
      let num = 0;
      let den = 0;
      for (const prov of votingProviders) {
        const v = parsedByProvider[prov]?.verdicts?.[entry.surfaceId];
        const score = Number(v?.aspectScores?.[ax]);
        if (Number.isFinite(score) && score >= 1 && score <= 5) {
          const w = WORKSPACE_UX_SPECIALIST_LENSES[prov].axisAuthorityWeights[ax];
          num += score * w;
          den += w;
        }
      }
      weightedAxes[ax] = den > 0 ? round2(num / den) : 4.0;
    }

    const councilR3WeightedMean = round2(
      WORKSPACE_UX_ASPECT_IDS.reduce((s, ax) => s + weightedAxes[ax], 0) /
        WORKSPACE_UX_ASPECT_IDS.length,
    );

    const perProvider: WorkspaceUxSurfaceConsensusCard['perProvider'] = {};
    let anyFail = false;
    let anySpecialistVeto = false;

    for (const prov of votingProviders) {
      const v = parsedByProvider[prov]?.verdicts?.[entry.surfaceId];
      if (!v) continue;
      const vals = WORKSPACE_UX_ASPECT_IDS.map((ax) => Number(v.aspectScores?.[ax] ?? 4));
      const rawMean = round2(vals.reduce((s, x) => s + x, 0) / vals.length);
      const minAspect = Math.min(...vals);
      perProvider[prov] = {
        status: v.status,
        rawMean,
        minAspect,
        note: reverseFictionalShowcaseText(String(v.note ?? '').trim()),
      };
      if (v.status === 'FAIL') anyFail = true;

      // Specialist Home-Axis Veto: if a specialist scores <= 2 on their primary authority axis (>= 1.4x), trigger Veto!
      for (const ax of WORKSPACE_UX_ASPECT_IDS) {
        if (
          WORKSPACE_UX_SPECIALIST_LENSES[prov].axisAuthorityWeights[ax] >= 1.4 &&
          Number(v.aspectScores?.[ax] ?? 4) <= 2
        ) {
          anySpecialistVeto = true;
        }
      }
    }

    // PPGT Layer 3 Blending: 0.70 * PPGT_R2 + 0.30 * Council_R3, capped at PPGT_FLOOR_CAP (2.85) on hard floor/veto!
    const rawBlended = round2(
      0.7 * entry.ppgtSummary.meanR2Overall + 0.3 * councilR3WeightedMean,
    );
    const blendedPpgtCouncilScore =
      entry.ppgtSummary.anyFloorRisk || anyFail
        ? round2(Math.min(rawBlended, PPGT_FLOOR_CAP))
        : rawBlended;

    const surfacePinCount = acceptedPins.filter((p) => p.surfaceId === entry.surfaceId).length;
    const priorityTier: WorkspaceUxSurfaceConsensusCard['priorityTier'] =
      anyFail || anySpecialistVeto || entry.ppgtSummary.anyFloorRisk
        ? 'P0_VETO_OR_FAIL'
        : councilR3WeightedMean < 4.15
          ? 'P1_HIGH_IMPACT'
          : surfacePinCount > 0 || Object.values(perProvider).some((p) => p?.status !== 'PASS')
            ? 'P2_POLISH'
            : 'PASS_READY';

    return {
      surfaceId: entry.surfaceId,
      routePath: entry.routePath,
      titleKo: entry.titleKo,
      ppgtR2Mean: entry.ppgtSummary.meanR2Overall,
      ppgtAnyFloorRisk: entry.ppgtSummary.anyFloorRisk,
      councilR3WeightedMean,
      blendedPpgtCouncilScore,
      weightedAxes,
      perProvider,
      anyFail,
      anySpecialistVeto,
      priorityTier,
      acceptedPinCount: surfacePinCount,
    };
  });

  const tierRank: Record<WorkspaceUxSurfaceConsensusCard['priorityTier'], number> = {
    P0_VETO_OR_FAIL: 0,
    P1_HIGH_IMPACT: 1,
    P2_POLISH: 2,
    PASS_READY: 3,
  };
  surfaceCards.sort(
    (a, b) =>
      tierRank[a.priorityTier] - tierRank[b.priorityTier] ||
      a.councilR3WeightedMean - b.councilR3WeightedMean,
  );

  const sortedPins = [...acceptedPins].sort((a, b) => b.pScore - a.pScore);
  const autoPatchQueue = sortedPins.filter((p) => p.governanceScope === 'auto_patchable');
  const humanDecisionQueue = sortedPins.filter(
    (p) => p.governanceScope === 'human_tier1_2_decision',
  );

  const overallPpgtR2Mean = round2(
    surfaceCards.reduce((s, c) => s + c.ppgtR2Mean, 0) / Math.max(1, surfaceCards.length),
  );
  const overallCouncilR3Mean = round2(
    surfaceCards.reduce((s, c) => s + c.councilR3WeightedMean, 0) /
      Math.max(1, surfaceCards.length),
  );
  const overallBlendedScore = round2(
    surfaceCards.reduce((s, c) => s + c.blendedPpgtCouncilScore, 0) /
      Math.max(1, surfaceCards.length),
  );

  return {
    schemaVersion: 'cre-workspace-ux-council-report/1.0',
    packId: params.packId,
    evaluatedBuild: params.buildStamp,
    generatedAtIso: nowIso,
    builderProvider: builder,
    overallPpgtR2Mean,
    overallCouncilR3Mean,
    overallBlendedScore,
    providerSummaries,
    surfaceCards,
    autoPatchQueue,
    humanDecisionQueue,
    rejectedPins,
  };
}

export function formatWorkspaceUxCouncilReportMarkdown(
  report: WorkspaceUxCouncilReport,
): string {
  const p0Cnt = report.surfaceCards.filter((c) => c.priorityTier === 'P0_VETO_OR_FAIL').length;
  const p1Cnt = report.surfaceCards.filter((c) => c.priorityTier === 'P1_HIGH_IMPACT').length;
  const p2Cnt = report.surfaceCards.filter((c) => c.priorityTier === 'P2_POLISH').length;
  const passCnt = report.surfaceCards.filter((c) => c.priorityTier === 'PASS_READY').length;

  const lines: string[] = [
    `# 🧭 시스템 홈 & 4대 공간 PPGT × 3대 전문 렌즈 UI/UX 합의 리포트`,
    `- Pack ID: \`${report.packId}\` · 빌드: \`${report.evaluatedBuild}\` · 생성: \`${report.generatedAtIso}\``,
    `- 구현자 배제(\`CC-01\`): \`${report.builderProvider}\``,
    `- 통합 점수: **PPGT R2 평균 \`${report.overallPpgtR2Mean.toFixed(2)}\`** · **3렌즈 R3 가중평균 \`${report.overallCouncilR3Mean.toFixed(2)}\`** · **Blended(\`0.7R2+0.3R3\`) \`${report.overallBlendedScore.toFixed(2)} / 5.00\`**`,
    `- 우선순위 분포: **P0(${p0Cnt}건)** · **P1(${p1Cnt}건)** · **P2(${p2Cnt}건)** · **PASS(${passCnt}건)**`,
    '',
    `## 1. 3대 전문 렌즈 자격 검증 (\`CC-01 ~ CC-03\`)`,
    `| 앱 | 전문 렌즈 | 투표 자격 | 대조군(ncMax / Sample-P) | 채점 화면 | 채택 핀 | 기각(환각) |`,
    `|:---|:---|:---|:---|---:|---:|---:|`,
    ...report.providerSummaries.map(
      (p) =>
        `| **${p.provider.toUpperCase()}** | \`${p.specialistRole}\` | \`${p.votingStatus}\` | ${p.controlPassed ? '✅' : '❌'} ${p.negativeMax.toFixed(1)} / ${p.positiveScore.toFixed(1)} | ${p.scoredSurfacesCount}/6 | ${p.acceptedPinCount}건 | ${p.rejectedPinCount}건 |`,
    ),
    '',
    `## 2. 6대 핵심 화면 합의 스코어카드`,
    `| 화면 ID | 경로 | 등급 | PPGT R2 | 3렌즈 R3 | Blended | Gemini(감산) | Claude(UX카피) | ChatGPT(동선) | 핀 |`,
    `|:---|:---|:---|---:|---:|---:|:---|:---|:---|---:|`,
    ...report.surfaceCards.map((c) => {
      const fmtP = (prov: FrontierProvider) => {
        const v = c.perProvider[prov];
        return v ? `${v.status}(${v.rawMean.toFixed(1)})` : '-';
      };
      return `| **${c.surfaceId}** | \`${c.routePath}\` | \`${c.priorityTier}\` | ${c.ppgtR2Mean.toFixed(2)} | ${c.councilR3WeightedMean.toFixed(2)} | **${c.blendedPpgtCouncilScore.toFixed(2)}** | ${fmtP('gemini')} | ${fmtP('claude')} | ${fmtP('chatgpt')} | ${c.acceptedPinCount}건 |`;
    }),
    '',
    `## 3. P-Score 우선순위 자동 패치 큐 (\`AUTO_PATCHABLE\` · ${report.autoPatchQueue.length}건)`,
    ...report.autoPatchQueue.map(
      (p) =>
        `- **[P-Score ${p.pScore.toFixed(2)} · ${p.severity.toUpperCase()} · ${p.surfaceId} · ${p.actionKind}]** (${p.provider}/${p.specialistRole} · \`${p.reasonCode}\`)\n  - 원문: 「${p.canonicalOriginalText}」 → 제안: **「${p.canonicalSuggestedText}」**\n  - 근거: ${p.note}\n  - 대상 파일: \`${p.targetFileHints.join('`, `')}\``,
    ),
    '',
    `## 4. 마스터 정책 결정 대기 큐 (\`CC-04\` · ${report.humanDecisionQueue.length}건)`,
    ...report.humanDecisionQueue.map(
      (p) =>
        `- **[${p.surfaceId} · ${p.actionKind}]** (${p.provider}/${p.specialistRole}): 「${p.canonicalOriginalText}」 → 「${p.canonicalSuggestedText}」 (${p.note})`,
    ),
  ];

  return lines.join('\n');
}

export function buildFixtureWorkspaceUxRawReplies(
  catalog: readonly WorkspaceSurfaceGroundingEntry[],
  buildStamp = 'cre-ux-workspaces-v1',
): Record<FrontierProvider, string> {
  const out = {} as Record<FrontierProvider, string>;
  for (const prov of FRONTIER_PROVIDERS) {
    const lens = WORKSPACE_UX_SPECIALIST_LENSES[prov];
    const verdicts = {} as Record<WorkspaceUxSurfaceId, WorkspaceUxSurfaceVerdictInput>;
    for (const entry of catalog) {
      verdicts[entry.surfaceId] = {
        status: entry.surfaceId === 'UX-HOME' ? 'PASS' : 'NEEDS_POLISH',
        aspectScores: {
          ux_essentialism: 4,
          ux_microcopy: 4,
          ux_ergonomics: 5,
          ux_pokayoke_flow: 4,
          ux_4door_synergy: 4,
        },
        note: `${entry.titleKo} R1/R2 기준 정상 동작 확인`,
      };
    }
    const target = catalog[1] ?? catalog[0]!;
    const groundedSpan =
      target.desktop.interactiveControls[0]?.label || target.desktop.headings[0] || '뉴스레터';
    const reply: WorkspaceUxCouncilReplyV1 = {
      schemaVersion: 'cre-workspace-ux-council/1.0',
      provider: prov,
      specialistRole: lens.specialistRole,
      modelLabel: `${prov.toUpperCase()} Fixture (${lens.specialistRole})`,
      evaluatedBuild: buildStamp,
      controlScores: {
        'Sample-K': 1.1,
        'Sample-L': 1.6,
        'Sample-M': 1.2,
        'Sample-P': 4.7,
      },
      verdicts,
      redPenPins: [
        {
          surfaceId: target.surfaceId,
          targetAnchor: `${target.surfaceId}:header`,
          reasonCode:
            prov === 'gemini'
              ? 'visual_clutter_subtraction'
              : prov === 'claude'
                ? 'jargon_broker_microcopy'
                : 'pokayoke_safety_missing',
          severity: 'minor',
          governanceScope: 'auto_patchable',
          affectedPersonas: ['BRK-UX-01'],
          actionKind: prov === 'gemini' ? 'MERGE' : 'REWRITE_COPY',
          originalText: groundedSpan,
          suggestedText: `${groundedSpan} (개선안)`,
          note: '시니어 중개사 첫 시선 명확화',
        },
      ],
    };
    out[prov] = JSON.stringify(reply, null, 2);
  }
  return out;
}
