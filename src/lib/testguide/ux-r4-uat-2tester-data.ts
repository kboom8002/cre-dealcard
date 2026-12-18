/**
 * @file src/lib/testguide/ux-r4-uat-2tester-data.ts
 * @description CRE DealCard UI/UX R4 2인 베타테스터(1인 기획자 · 1인 중개인) 검수 UAT & 공진화 피드백 SSOT
 */

export const QA_UX_R4_UAT_2TESTER_WORKBENCH_ID = 'qa-ux-r4-uat-2tester-v1' as const;
export const QA_UX_R4_UAT_2TESTER_STORAGE_KEY = 'credeal-ux-r4-2tester-uat-v1' as const;
export const QA_UX_R4_UAT_2TESTER_COHORT = 'ux-r4-2tester' as const;

export type UxR4TesterRole = 'broker' | 'planner';

export interface UxR4Uat2TesterCheckItem {
  id:
    | 'B1'
    | 'B2'
    | 'B3'
    | 'B4'
    | 'B5'
    | 'B6'
    | 'P1'
    | 'P2'
    | 'P3'
    | 'P4'
    | 'P5'
    | 'P6';
  testerRole: UxR4TesterRole;
  gateIds: readonly string[];
  goldenTask: string;
  title: string;
  severityOnFail: 'S0' | 'S1';
}

export const UX_R4_UAT_2TESTER_CHECK_ITEMS: readonly UxR4Uat2TesterCheckItem[] = [
  {
    id: 'B1',
    testerRole: 'broker',
    gateIds: ['T35'],
    goldenTask: 'GT-01',
    title: '1.8초 홈 첫인상 회상 & 8초 내 첫 비공개 매물 메모 입력 진입 (모바일 21px)',
    severityOnFail: 'S1',
  },
  {
    id: 'B2',
    testerRole: 'broker',
    gateIds: ['T19', 'T09', 'T10', 'T11'],
    goldenTask: 'GT-02',
    title: '실기기 물리 소프트키보드·한글 IME 렌트롤 입력 (원 단위 함정 · 미입력 vs 명시적 0 · 3행 붙여넣기/실행취소)',
    severityOnFail: 'S0',
  },
  {
    id: 'B3',
    testerRole: 'broker',
    gateIds: ['T05', 'T25', 'T03', 'T04'],
    goldenTask: 'GT-03',
    title: '2→4단계 사진 이동 즉시 노출·표지 지정·삭제 복구 및 실기기 화면 회전·노치·OS 카메라 권한 거부/취소 복구',
    severityOnFail: 'S0',
  },
  {
    id: 'B4',
    testerRole: 'broker',
    gateIds: ['T06', 'T07', 'T08'],
    goldenTask: 'GT-04',
    title: '전화·카톡 중단 시뮬레이션 (과거 초안 열람·왕복 팬텀 저장 0건 & 1건 수정 시 정직한 저장·정렬 반영)',
    severityOnFail: 'S1',
  },
  {
    id: 'B5',
    testerRole: 'broker',
    gateIds: ['T20', 'T28', 'T32'],
    goldenTask: 'GT-06',
    title: '부동산뉴스 목록 직행(?tab=list)·제목 미입력 차단·구독자 0명 웹 공개 전용 준비 (이메일 실발송 0건)',
    severityOnFail: 'S0',
  },
  {
    id: 'B6',
    testerRole: 'broker',
    gateIds: ['T26', 'T27', 'T36'],
    goldenTask: 'GT-07',
    title: '고객 소통함 익명 열람 15회 해석(인원 오인/개별발송 차단) & 과업 직후 3대 구술 확신도 점검',
    severityOnFail: 'S1',
  },
  {
    id: 'P1',
    testerRole: 'planner',
    gateIds: ['T01', 'T02', 'T30'],
    goldenTask: 'GT-01',
    title: '홈↔작업실 매물·메모 건수 일치 및 유사 매물 3건(21px 가격·면적 2행 무잘림) 식별·IM 왕복 오대상 0건',
    severityOnFail: 'S1',
  },
  {
    id: 'P2',
    testerRole: 'planner',
    gateIds: ['T13', 'T14', 'T15', 'T17'],
    goldenTask: 'GT-05',
    title: '면적 불일치([300,400) vs 436평) 0-write 차단 및 비공개 경계·PPTX/PDF Slide 1/6/7 교차 대조',
    severityOnFail: 'S0',
  },
  {
    id: 'P3',
    testerRole: 'planner',
    gateIds: ['T18'],
    goldenTask: 'GT-05',
    title: '실제 모바일 카카오톡 인앱 웹뷰 격리 공유→상세자료 요청→중개인 승인→수신 확인→링크 회수 후 차단→홈 대기 건수 복귀 왕복',
    severityOnFail: 'S0',
  },
  {
    id: 'P4',
    testerRole: 'planner',
    gateIds: ['T31', 'T33'],
    goldenTask: 'GT-01/07',
    title: '21px 극한 가독성·OS 회색조(색약) 구분·키보드 Tab/Esc 초점 순서·<label> 클릭 연결 및 360/390/1440 가로 넘침 0건 검수',
    severityOnFail: 'S1',
  },
  {
    id: 'P5',
    testerRole: 'planner',
    gateIds: ['T35', 'T36'],
    goldenTask: 'GT-01~07',
    title: '중개인 무힌트 관찰(힌트 열람·망설임·오탭·뒤로가기), 3대 구술 질문 정오 판정 및 중대 오류 5종 0건 확인',
    severityOnFail: 'S0',
  },
  {
    id: 'P6',
    testerRole: 'planner',
    gateIds: ['T33', 'T35', 'T36'],
    goldenTask: 'COEVOLUTION',
    title: '2인 합동 7축(U1~U7 100점) 채점·빨간펜 공진화 핀 심각도 분류 및 개선 우선순위 확정·서버 환류',
    severityOnFail: 'S1',
  },
] as const;

export interface UxR4CoevolutionAxis {
  id:
    | 'u1_discovery'
    | 'u2_expression'
    | 'u3_legibility'
    | 'u4_ergonomics'
    | 'u5_cognitive_load'
    | 'u6_recovery'
    | 'u7_completion_confidence';
  code: 'U1' | 'U2' | 'U3' | 'U4' | 'U5' | 'U6' | 'U7';
  name: string;
  maxPoints: 15 | 10;
  description: string;
}

export const UX_R4_COEVOLUTION_AXES: readonly UxR4CoevolutionAxis[] = [
  {
    id: 'u1_discovery',
    code: 'U1',
    name: '발견 (첫 행동·찾기)',
    maxPoints: 15,
    description: '1.8초 내 첫 행동 인지, 8초 내 첫 입력칸 초점, 4개 업무 문·하단 동향 파악',
  },
  {
    id: 'u2_expression',
    code: 'U2',
    name: '표현 (숫자·상태·결과)',
    maxPoints: 15,
    description: '미입력(-) vs 0, 매매가 미정(협의), 익명 열람 vs 연락 가능 고객, 저장됨 vs 기기보관 정직 구분',
  },
  {
    id: 'u3_legibility',
    code: 'U3',
    name: '시인성 (21px·대비·모바일)',
    maxPoints: 15,
    description: '21px 큰 글씨·360/390px에서 버튼·단위·제목·가격/면적 잘림 및 가림 없음',
  },
  {
    id: 'u4_ergonomics',
    code: 'U4',
    name: '조작 (한 손·키패드·IME)',
    maxPoints: 15,
    description: '실기기 회전·노치·물리 소프트키보드·한글 IME·카메라 권한 취소에 의한 방해 없음',
  },
  {
    id: 'u5_cognitive_load',
    code: 'U5',
    name: '인지 부담 (중단·복귀)',
    maxPoints: 15,
    description: '전화·카톡 중단 후 복귀 시 현재 대상·저장 상태·다음 행동을 설명 없이 재파악 가능',
  },
  {
    id: 'u6_recovery',
    code: 'U6',
    name: '복구 (실수·실패 대응)',
    maxPoints: 15,
    description: '불일치 차단 후 수정 위치 이동, 붙여넣기·사진 삭제 실행취소, 오류 시 다시 시도 복구',
  },
  {
    id: 'u7_completion_confidence',
    code: 'U7',
    name: '완료 확신 (보낸 뒤 안심)',
    maxPoints: 10,
    description: '공개 경계·승인/회수 결과·산출물(PPTX/PDF/카톡) 일치 및 후속 행동 명확성',
  },
] as const;

export const UX_R4_COEVOLUTION_DEFECT_CODES = [
  'COPY_JARGON',
  'MOBILE_21PX_CLIP',
  'KEYBOARD_IME_OCCLUSION',
  'BLIND_OR_DISCLOSURE_RISK',
  'AMOUNT_OR_UNIT_CONFUSION',
  'NAVIGATION_OR_FOCUS_LOSS',
  'KAKAO_INAPP_WEBVIEW_ISSUE',
  'ACCESSIBILITY_CONTRAST_OR_A11Y',
  'WORKFLOW_COGNITIVE_LOAD',
  'PREFERENCE_OR_IDEATION',
] as const;
