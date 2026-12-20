/**
 * @file src/lib/qa/broker-ux-ppgt-loop.ts
 * @description CRE DealCard — Broker & Recipient UI/UX Parametric Persona Golden Testing
 *   & Iterative Refinement Loop (PPGT-Loop) SSOT.
 *
 * Implements the 6-stage engineering loop across 10 micro-target personas (`BRK-UX-01`..`BRK-UX-10`):
 *   1. 5-Axis Micro-Group Decomposition & 23-Dimension Parametric SSOT (18 general + 5 CRE domain)
 *   2. Zero-Contamination Production Sandbox & Live Browser DOM Probe Contract (`R1`)
 *   3. Dimension-Salience Weighting & Non-Compensatory Floor Cap (`R2 <= 2.85`)
 *   4. Span-Grounded + Anti-Sycophancy LLM Qualitative Judging (`R3`, opt-in `--with-llm-judge`)
 *   5. Counterfactual A/B Arm Evaluation & `P-Score` Backlog Prioritization
 *   6. Post-Survey Bayesian Calibration Helper (`N_eff`, `mu_cal`)
 *
 * Enforced Statistical & Governance Invariants:
 *   - INV-P01 (TC21): `status === 'provisional'` => `populationShare === null` & `populationShareMetadata === null`
 *   - INV-P02 (TC23): Zero `0.5` imputation on unobserved/inapplicable dimensions (`estimate: null` + `missingReason`)
 *   - INV-P03 (TC34): Zero political, ideological, religious, biometric, or sensitive profiling dimensions
 *   - INV-P05 (INV-403): Strict separation of `stableDimensions` vs transient `relationshipState` / `taskConstraints` / `exposureState`
 *   - INV-P06 & INV-P07: Mandatory `"[SIMULATED] "` prefix (`syntheticLabelRequired: true`) & `individualTargetingProhibited: true`
 */

import { P_SCORE_SSOT, validatePScoreSsot } from './p-score-ssot';

export type BrokerUxPersonaId =
  | 'BRK-UX-01'
  | 'BRK-UX-02'
  | 'BRK-UX-03'
  | 'BRK-UX-04'
  | 'BRK-UX-05'
  | 'BRK-UX-06'
  | 'BRK-UX-07'
  | 'BRK-UX-08'
  | 'BRK-UX-09'
  | 'BRK-UX-10';

export type UxPpgtAxisId =
  | 'U1_first10s_clarity'
  | 'U2_visual_ergonomics'
  | 'U3_flow_resilience'
  | 'C1_provenance_honesty'
  | 'C2_artifact_shareability'
  | 'C3_safe_domain_fit';

export const UX_PPGT_AXES: readonly UxPpgtAxisId[] = [
  'U1_first10s_clarity',
  'U2_visual_ergonomics',
  'U3_flow_resilience',
  'C1_provenance_honesty',
  'C2_artifact_shareability',
  'C3_safe_domain_fit',
] as const;

export type UxPersonaStatus = 'draft' | 'evidence_pending' | 'provisional' | 'survey_pending' | 'calibrated';
export type UxGtmTier = 'P0_conversion' | 'P0_viral' | 'P1_retention' | 'OPS_foundation' | 'P2_expansion';
export type UxBacklogTier = 'P0_immediate' | 'P1_near_term' | 'P2_experiment';
export type UxMissingReason = 'not_observed' | 'not_applicable_role';

export const PROHIBITED_DIMENSION_PATTERN =
  /political|ideolog|partisan|religion|ethnic|race|sexual|health|medical|biometric|credit_score|vote/i;

export interface UxDimensionCatalogDef {
  dimensionId: string;
  category: 'general_consumer' | 'cre_domain_extension';
  labelKo: string;
  lowAnchorKo: string;
  highAnchorKo: string;
  mappedAxes: readonly UxPpgtAxisId[];
}

/**
 * 18 General Consumer UX Dimensions + 5 CRE Domain Extension Dimensions = 23 Dimensions.
 */
export const BROKER_UX_DIMENSION_DEFS: readonly UxDimensionCatalogDef[] = [
  // ── 18 General Consumer UX Dimensions ──
  {
    dimensionId: 'G01_visual_acuity_font_need',
    category: 'general_consumer',
    labelKo: '큰글씨·고명도 시각 의존도',
    lowAnchorKo: '15px 표준 밀도에서도 빠르게 스캔 가능',
    highAnchorKo: '21px 아주 크게 및 7:1 이상 고대비가 아니면 피로 즉시 누적',
    mappedAxes: ['U2_visual_ergonomics'],
  },
  {
    dimensionId: 'G02_cognitive_chunk_intolerance',
    category: 'general_consumer',
    labelKo: '첫 화면 정보 과부하 민감도',
    lowAnchorKo: '다중 툴바·필터가 있어도 필요한 버튼만 골라 클릭',
    highAnchorKo: '첫 화면 청크가 4개를 넘으면 즉시 탐색 포기',
    mappedAxes: ['U1_first10s_clarity'],
  },
  {
    dimensionId: 'G03_jargon_aversion',
    category: 'general_consumer',
    labelKo: '영문 약어·추상 한자어 거부감',
    lowAnchorKo: 'OG·포스처·갱신 등 업계/IT 혼용어 수용',
    highAnchorKo: '일상 동사형 한국어가 아니면 의미를 오해하거나 멈춤',
    mappedAxes: ['U1_first10s_clarity', 'C1_provenance_honesty'],
  },
  {
    dimensionId: 'G04_motor_precision_constraint',
    category: 'general_consumer',
    labelKo: '터치·클릭 오조작 취약도',
    lowAnchorKo: '정밀 마우스 포인팅 가능',
    highAnchorKo: '44px 미만 버튼이나 인접 삭제 버튼에서 오터치 빈발',
    mappedAxes: ['U2_visual_ergonomics', 'U3_flow_resilience'],
  },
  {
    dimensionId: 'G05_time_scarcity_impatience',
    category: 'general_consumer',
    labelKo: '작업 시간 압박·조급성',
    lowAnchorKo: '세부 옵션을 천천히 검토하며 작성',
    highAnchorKo: '90초 내 결과물 윤곽이 안 보이면 전화·수첩으로 회귀',
    mappedAxes: ['U1_first10s_clarity', 'U3_flow_resilience'],
  },
  {
    dimensionId: 'G06_error_recovery_anxiety',
    category: 'general_consumer',
    labelKo: '실수·데이터 유실 불안도',
    lowAnchorKo: '브라우저 뒤로가기·새로고침에도 침착하게 복구',
    highAnchorKo: '자동저장·되돌리기 표시가 없으면 입력 내용 증발을 두려워함',
    mappedAxes: ['U3_flow_resilience', 'C1_provenance_honesty'],
  },
  {
    dimensionId: 'G07_empty_state_disorientation',
    category: 'general_consumer',
    labelKo: '빈 화면(0건) 막막함 민감도',
    lowAnchorKo: '빈 목록에서도 상단 생성 버튼을 스스로 탐색',
    highAnchorKo: '0건 화면에 빈 검색창·필터가 떠 있으면 고장 난 화면으로 인식',
    mappedAxes: ['U1_first10s_clarity'],
  },
  {
    dimensionId: 'G08_nested_chrome_fatigue',
    category: 'general_consumer',
    labelKo: '다중 박스·장식 배지 피로도',
    lowAnchorKo: '테두리 중첩과 상태 배지를 구분해 인식',
    highAnchorKo: '3중 보더·비클릭 배지를 버튼으로 착각해 반복 클릭',
    mappedAxes: ['U1_first10s_clarity', 'U2_visual_ergonomics'],
  },
  {
    dimensionId: 'G09_preview_causality_need',
    category: 'general_consumer',
    labelKo: '입력↔미리보기 즉각 인과 확인 욕구',
    lowAnchorKo: '폼 작성을 모두 마친 뒤 마지막에 미리보기 확인',
    highAnchorKo: '한 글자 고칠 때마다 우측 고객 화면에서 스크롤 없이 즉시 확인 필요',
    mappedAxes: ['U2_visual_ergonomics', 'C2_artifact_shareability'],
  },
  {
    dimensionId: 'G10_mobile_inapp_Viewport_constraint',
    category: 'general_consumer',
    labelKo: '모바일 인앱 웹뷰 제약 노출도',
    lowAnchorKo: '데스크톱 와이드 모니터 전용 환경',
    highAnchorKo: '카카오톡 인앱 뷰어(375x660) 및 가상 키보드 환경에서 주로 열람',
    mappedAxes: ['U2_visual_ergonomics', 'U3_flow_resilience'],
  },
  {
    dimensionId: 'G11_ai_hallucination_skepticism',
    category: 'general_consumer',
    labelKo: 'AI 과장·환각 경계심',
    lowAnchorKo: 'AI 초안을 가벼운 초벌 원고로 수용',
    highAnchorKo: '근거 없는 수치·과장 수식어 1줄만 있어도 서비스 전체 불신',
    mappedAxes: ['C1_provenance_honesty', 'C3_safe_domain_fit'],
  },
  {
    dimensionId: 'G12_reputation_share_sensitivity',
    category: 'general_consumer',
    labelKo: '대외 발송물 품격·평판 민감도',
    lowAnchorKo: '내부 검토용이라 투박한 포맷도 무방',
    highAnchorKo: '수신 화면에 내부 메모·어설픈 배지가 보이면 절대 고객에게 발송 불가',
    mappedAxes: ['C2_artifact_shareability', 'C3_safe_domain_fit'],
  },
  {
    dimensionId: 'G13_multi_step_drop_propensity',
    category: 'general_consumer',
    labelKo: '다단계 입력 이탈 성향',
    lowAnchorKo: '4단계 이상 폼도 순서대로 완주',
    highAnchorKo: '단계 전환이 불명확하거나 중복 입력을 요구하면 즉시 중단',
    mappedAxes: ['U1_first10s_clarity', 'U3_flow_resilience'],
  },
  {
    dimensionId: 'G14_duplicate_cta_confusion',
    category: 'general_consumer',
    labelKo: '동일 시야 중복 버튼 혼란도',
    lowAnchorKo: '상·하단 동일 기능 버튼을 편의 단축키로 이해',
    highAnchorKo: '같은 화면에 유사 버튼이 2개 있으면 무엇이 진짜인지 몰라 멈춤',
    mappedAxes: ['U1_first10s_clarity'],
  },
  {
    dimensionId: 'G15_progressive_option_preference',
    category: 'general_consumer',
    labelKo: '보조 옵션 접기(기본값 우선) 선호도',
    lowAnchorKo: '모든 세부 톤·필터 옵션을 처음부터 펼쳐서 제어 선호',
    highAnchorKo: '기본값으로 바로 쓰고 필요할 때만 펼쳐 바꾸기를 선호',
    mappedAxes: ['U1_first10s_clarity', 'U2_visual_ergonomics'],
  },
  {
    dimensionId: 'G16_cross_device_continuity_need',
    category: 'general_consumer',
    labelKo: 'PC 작성↔모바일 현장 확인 연속성 요구',
    lowAnchorKo: '단일 기기에서만 업무 완결',
    highAnchorKo: '사무실 PC에서 초안 작성 후 외근 중 스마트폰으로 즉시 이어서 발송',
    mappedAxes: ['U3_flow_resilience', 'C2_artifact_shareability'],
  },
  {
    dimensionId: 'G17_privacy_consent_caution',
    category: 'general_consumer',
    labelKo: '수신동의·스팸 오인 리스크 경계심',
    lowAnchorKo: '일반 단체 안내 발송에 익숙',
    highAnchorKo: '수신거부·법정 고지·발송 대상 확인 없이는 발송 버튼을 누르지 않음',
    mappedAxes: ['C1_provenance_honesty', 'C3_safe_domain_fit'],
  },
  {
    dimensionId: 'G18_undo_reversibility_demand',
    category: 'general_consumer',
    labelKo: '발송 후 잠금·정정 가역성 요구도',
    lowAnchorKo: '발송 후 수정 필요 시 새 링크 재발송으로 대응',
    highAnchorKo: '발송 링크 즉시 잠금·수치 정정 배너 제어가 안 되면 보안 불안',
    mappedAxes: ['U3_flow_resilience', 'C3_safe_domain_fit'],
  },
  // ── 5 CRE Domain Extension Dimensions ──
  {
    dimensionId: 'CRE01_blind_lot_leak_paranoia',
    category: 'cre_domain_extension',
    labelKo: '전속 매물 지번·건물명 유출 경계도(블라인드 보안)',
    lowAnchorKo: '일반 공개 매물 위주라 개략 위치 노출 허용',
    highAnchorKo: '티저 단계에서 번지수·상호가 노출되면 공동중개/타사 가로채기 치명타',
    mappedAxes: ['C2_artifact_shareability', 'C3_safe_domain_fit'],
  },
  {
    dimensionId: 'CRE02_yield_caprate_rigor',
    category: 'cre_domain_extension',
    labelKo: '임대수익률·면적(평/㎡) 정합성 엄격도',
    lowAnchorKo: '가격대·개략 평수 중심 탐색',
    highAnchorKo: '보증금·월세·연면적·토지면적 기준이 흔들리면 전문성 즉시 실추',
    mappedAxes: ['C1_provenance_honesty', 'C2_artifact_shareability'],
  },
  {
    dimensionId: 'CRE03_statutory_disclosure_strictness',
    category: 'cre_domain_extension',
    labelKo: '공인중개사법 표시의무 준수 민감도',
    lowAnchorKo: '수신자 전용 요약 위주 열람',
    highAnchorKo: '상호·등록번호·소재지·성명·연락처 누락 시 과태료 리스크로 즉시 중단',
    mappedAxes: ['C1_provenance_honesty', 'C3_safe_domain_fit'],
  },
  {
    dimensionId: 'CRE04_vip_etiquette_register_sensitivity',
    category: 'cre_domain_extension',
    labelKo: 'VIP 매수인 격식·무호명(Rule 1) 민감도',
    lowAnchorKo: '내부 작업 화면 위주라 고객 문체 비노출',
    highAnchorKo: '수신 자료에 노골적 연령/직업 호명이나 가벼운 광고 문구가 있으면 불쾌',
    mappedAxes: ['C2_artifact_shareability', 'C3_safe_domain_fit'],
  },
  {
    dimensionId: 'CRE05_post_deal_link_revocation_urgency',
    category: 'cre_domain_extension',
    labelKo: '거래 종결·조건 변경 시 링크 차단 시급성',
    lowAnchorKo: '단순 시황 뉴스레터 독자',
    highAnchorKo: '매도인 요청 즉시 보낸 링크를 잠그거나 정정 안내를 띄워야 함',
    mappedAxes: ['U3_flow_resilience', 'C3_safe_domain_fit'],
  },
] as const;

export interface UxPersonaDimensionValue {
  dimensionId: string;
  estimate: number | null;
  missingReason?: UxMissingReason;
  priorInterval?: readonly [number, number];
  evidenceIds: readonly string[];
}

export interface UxPatternAttractor {
  id: string;
  kind: 'core' | 'boundary';
  titleKo: string;
  salientAxes: readonly UxPpgtAxisId[];
  steps: readonly [string, string, string, string, string, string, string];
}

export interface BrokerUxPersonaSpec {
  id: BrokerUxPersonaId;
  nameKo: string;
  archetypeKo: string;
  betaCohortGroup: 'A_senior_solo' | 'B_cre_practitioner' | 'C_firm_ops' | 'D_vip_recipient';
  status: UxPersonaStatus;
  populationShare: number | null;
  populationShareMetadata: { surveyDate: string; sampleSize: number } | null;
  gtmTier: UxGtmTier;
  gtmWeight: number;
  syntheticLabelRequired: true;
  individualTargetingProhibited: true;
  routingAxes: {
    literacyDistance: 'senior_high' | 'mid' | 'expert';
    entryChannel:
      | 'broker_home_4doors'
      | 'workspace_dealcards'
      | 'workspace_im'
      | 'workspace_inbox'
      | 'workspace_newsletter'
      | 'kakao_inapp_recipient';
    mode:
      | 'creator_empty_day0'
      | 'creator_populated_edit'
      | 'operator_governance'
      | 'consumer_mobile_webview';
    domainScope:
      | 'income_yield'
      | 'owner_occupied_hq'
      | 'value_add_dev'
      | 'blind_security_crm'
      | 'market_briefing';
    roleAndDevice:
      | 'solo_senior_pc_xlarge'
      | 'boutique_rep_desktop_3col'
      | 'firm_teamlead_tablet_2col'
      | 'mobile_field_broker'
      | 'vip_buyer_kakao_inapp';
  };
  viewportProfile: {
    width: number;
    height: number;
    fontScale: 'compact' | 'normal' | 'large' | 'xlarge';
    isKakaoInApp?: boolean;
  };
  targetRoute: string;
  stableDimensions: readonly UxPersonaDimensionValue[];
  transientState: {
    relationshipState: string;
    taskConstraints: string;
    exposureState: string;
  };
  attractors: readonly [UxPatternAttractor, UxPatternAttractor];
  falsificationCriteriaKo: string;
}

function buildDims(
  overrides: Record<
    string,
    | { estimate: number; prior: readonly [number, number]; ev: readonly string[] }
    | { estimate: null; reason: UxMissingReason }
  >,
): readonly UxPersonaDimensionValue[] {
  return BROKER_UX_DIMENSION_DEFS.map((def) => {
    const ov = overrides[def.dimensionId];
    if (!ov || ov.estimate === null) {
      return {
        dimensionId: def.dimensionId,
        estimate: null,
        missingReason: ov && ov.estimate === null ? ov.reason : 'not_observed',
        evidenceIds: [],
      };
    }
    return {
      dimensionId: def.dimensionId,
      estimate: ov.estimate,
      priorInterval: ov.prior,
      evidenceIds: ov.ev,
    };
  });
}

export const BROKER_UX_PERSONAS: readonly BrokerUxPersonaSpec[] = [
  {
    id: 'BRK-UX-01',
    nameKo: '김성훈 소장 (62세 · 단독 개업 · 큰글씨 첫 진입)',
    archetypeKo: '수첩·전화 위주 시니어 공인중개사, Day-0 빈 화면 및 용어 장벽 검증',
    betaCohortGroup: 'A_senior_solo',
    status: 'provisional',
    populationShare: null,
    populationShareMetadata: null,
    gtmTier: 'P0_conversion',
    gtmWeight: 1.5,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    routingAxes: {
      literacyDistance: 'senior_high',
      entryChannel: 'workspace_dealcards',
      mode: 'creator_empty_day0',
      domainScope: 'income_yield',
      roleAndDevice: 'solo_senior_pc_xlarge',
    },
    viewportProfile: { width: 1400, height: 880, fontScale: 'xlarge' },
    targetRoute: '/broker/w/dealcards?fresh=1',
    stableDimensions: buildDims({
      G01_visual_acuity_font_need: { estimate: 0.94, prior: [0.85, 0.99], ev: ['UX-RUBRIC-CW01', 'FINALTEST-3COL'] },
      G02_cognitive_chunk_intolerance: { estimate: 0.92, prior: [0.82, 0.98], ev: ['UX-RUBRIC-MILLER'] },
      G03_jargon_aversion: { estimate: 0.95, prior: [0.88, 0.99], ev: ['LEXICON-SSOT-01'] },
      G04_motor_precision_constraint: { estimate: 0.88, prior: [0.76, 0.95], ev: ['UX-FITTS-44PX'] },
      G05_time_scarcity_impatience: { estimate: 0.80, prior: [0.68, 0.90], ev: ['FINALTEST-3COL'] },
      G06_error_recovery_anxiety: { estimate: 0.89, prior: [0.78, 0.96], ev: ['UX-HONEST-SAVE'] },
      G07_empty_state_disorientation: { estimate: 0.96, prior: [0.88, 0.99], ev: ['AUDIT-02-EMPTY-LIST'] },
      G08_nested_chrome_fatigue: { estimate: 0.90, prior: [0.80, 0.96], ev: ['AUDIT-02-BOX-IN-BOX'] },
      G09_preview_causality_need: { estimate: 0.85, prior: [0.74, 0.93], ev: ['FINALTEST-3COL'] },
      G10_mobile_inapp_Viewport_constraint: { estimate: null, reason: 'not_applicable_role' },
      G11_ai_hallucination_skepticism: { estimate: 0.84, prior: [0.72, 0.92], ev: ['LEXICON-AI-HONESTY'] },
      G12_reputation_share_sensitivity: { estimate: 0.91, prior: [0.82, 0.97], ev: ['RULE-01-LEXICON'] },
      G13_multi_step_drop_propensity: { estimate: 0.90, prior: [0.80, 0.96], ev: ['UX-RUBRIC-HICK'] },
      G14_duplicate_cta_confusion: { estimate: 0.93, prior: [0.84, 0.98], ev: ['AUDIT-02-DUP-CTA'] },
      G15_progressive_option_preference: { estimate: 0.91, prior: [0.80, 0.97], ev: ['UX-RUBRIC-PROG'] },
      CRE01_blind_lot_leak_paranoia: { estimate: 0.93, prior: [0.85, 0.98], ev: ['BLIND-GUARD-SSOT'] },
      CRE03_statutory_disclosure_strictness: { estimate: 0.88, prior: [0.76, 0.95], ev: ['STATUTORY-5-FIELDS'] },
    }),
    transientState: {
      relationshipState: 'day0_first_login',
      taskConstraints: '수첩에 적힌 서교동 근생 메모 1건을 처음 딜카드로 바꾸려 함 (보유 목록 0건)',
      exposureState: 'unexposed_to_3col_workspace',
    },
    attractors: [
      {
        id: 'ATT-BRK01-CORE',
        kind: 'core',
        titleKo: '빈 화면에서도 3초 안에 메모장·예시 넣기를 찾고 큰글씨로 안심 작성',
        salientAxes: ['U1_first10s_clarity', 'U2_visual_ergonomics'],
        steps: [
          '딜카드 작업공간에 첫 진입한다',
          '1열에 불필요한 빈 검색창·필터 없이 새 딜카드 만들기만 깔끔히 보인다',
          '21px 아주 크게에서도 버튼 글씨가 한 글자도 잘리지 않는다',
          '나만 보는 비공개·자동 저장 안내를 보고 안심하고 원본 메모를 적는다',
          '예시 넣기로 4칸 구성을 즉시 이해한다',
          '3열 고객 화면 미리보기에서 블라인드 결과를 확인한다',
          '56px 카톡으로 보내기 버튼을 망설임 없이 찾는다',
        ],
      },
      {
        id: 'ATT-BRK01-BOUNDARY',
        kind: 'boundary',
        titleKo: '빈 0건 목록의 검색·필터 소음 및 비클릭 AI 배지 오터치 이탈',
        salientAxes: ['U1_first10s_clarity', 'U2_visual_ergonomics', 'C1_provenance_honesty'],
        steps: [
          '보유 매물이 0건인데 1열에 검색창·간단히/자세히·필터가 가득 떠 있다',
          '2열 메모장 위의 비클릭 AI 메모 생성 배지를 버튼인 줄 알고 여러 번 누른다',
          '21px 확대 시 상단 탭이나 버튼 텍스트가 가로로 잘린다',
          '영문 약어나 추상 한자어 버튼의 뜻을 몰라 멈춘다',
          '입력한 메모가 손님에게 그대로 노출될까 봐 불안해진다',
          '저장 여부를 알 수 없어 창을 닫지 못한다',
          '결국 기존대로 카톡 텍스트만 직접 타이핑해 보내고 이탈한다',
        ],
      },
    ],
    falsificationCriteriaKo: '시니어 테스터 5명 중 2명 이상이 0건 화면에서 첫 입력 위치를 15초 내 찾지 못하면 가설 기각',
  },
  {
    id: 'BRK-UX-02',
    nameKo: '박준영 대표 (48세 · 꼬마빌딩 전속 · 딜카드 3열 실전 발송)',
    archetypeKo: '강남·마포 중소형 빌딩 전속 중개 대표, 30초 딜카드 작성 및 3열 프리뷰 시인성 검증',
    betaCohortGroup: 'B_cre_practitioner',
    status: 'provisional',
    populationShare: null,
    populationShareMetadata: null,
    gtmTier: 'P0_viral',
    gtmWeight: 1.5,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    routingAxes: {
      literacyDistance: 'mid',
      entryChannel: 'workspace_dealcards',
      mode: 'creator_populated_edit',
      domainScope: 'income_yield',
      roleAndDevice: 'boutique_rep_desktop_3col',
    },
    viewportProfile: { width: 1400, height: 880, fontScale: 'compact' },
    targetRoute: '/broker/w/dealcards',
    stableDimensions: buildDims({
      G01_visual_acuity_font_need: { estimate: 0.48, prior: [0.35, 0.62], ev: ['FINALTEST-3COL'] },
      G02_cognitive_chunk_intolerance: { estimate: 0.82, prior: [0.70, 0.91], ev: ['AUDIT-02-DEALCARD'] },
      G03_jargon_aversion: { estimate: 0.78, prior: [0.65, 0.88], ev: ['LEXICON-SSOT-01'] },
      G05_time_scarcity_impatience: { estimate: 0.94, prior: [0.85, 0.99], ev: ['DOOR2-30SEC-SLA'] },
      G08_nested_chrome_fatigue: { estimate: 0.88, prior: [0.76, 0.95], ev: ['AUDIT-02-BOX-IN-BOX'] },
      G09_preview_causality_need: { estimate: 0.95, prior: [0.87, 0.99], ev: ['SYNC-CAUSALITY-01'] },
      G10_mobile_inapp_Viewport_constraint: { estimate: null, reason: 'not_applicable_role' },
      G12_reputation_share_sensitivity: { estimate: 0.96, prior: [0.88, 0.99], ev: ['RULE-01-LEXICON'] },
      CRE01_blind_lot_leak_paranoia: { estimate: 0.97, prior: [0.90, 0.99], ev: ['BLIND-GUARD-SSOT'] },
      CRE02_yield_caprate_rigor: { estimate: 0.91, prior: [0.82, 0.97], ev: ['AREA-POSTURE-SSOT'] },
      CRE04_vip_etiquette_register_sensitivity: { estimate: 0.93, prior: [0.84, 0.98], ev: ['RULE-01-LEXICON'] },
    }),
    transientState: {
      relationshipState: 'active_listing_broker',
      taskConstraints: '전속 확보 직후 90초 안에 지번 없는 블라인드 카톡 카드를 검수·발송해야 함',
      exposureState: 'sample_or_memo_filled_3col',
    },
    attractors: [
      {
        id: 'ATT-BRK02-CORE',
        kind: 'core',
        titleKo: '평탄화된 2열 입력과 스크롤 없는 3열 카톡 말풍선 즉시 대조',
        salientAxes: ['U2_visual_ergonomics', 'C2_artifact_shareability', 'C3_safe_domain_fit'],
        steps: [
          '매물 유형(임대수익용/사옥용/신축·개발용)과 예시 넣기를 한 줄 헤더에서 조작한다',
          '평탄화된 카톡 썸네일·한 줄 제목 4칸을 시선 걸림 없이 수정한다',
          '3열 헤더의 모두/카톡/받는 화면 탭으로 뷰를 즉시 전환한다',
          '중복 실시간 미리보기 박스 없이 첫 화면에서 카톡 카드 전체를 한눈에 본다',
          '3열 카드를 클릭해 2열 해당 입력칸으로 즉시 포커스 이동한다',
          '상세 지번이 마스킹되고 가격대가 밴드로 안전하게 표시됨을 확인한다',
          '하단 56px 카톡으로 보내기로 발송 전 최종 시트를 연다',
        ],
      },
      {
        id: 'ATT-BRK02-BOUNDARY',
        kind: 'boundary',
        titleKo: '3열 상단 크롬 비대화로 프리뷰가 잘리거나 상세 번지가 노출되어 발송 포기',
        salientAxes: ['U2_visual_ergonomics', 'C2_artifact_shareability', 'C3_safe_domain_fit'],
        steps: [
          '2열에 블라인드 딜카드 편집 중간 카드와 4중 테두리가 겹쳐 답답하다',
          '3열 상단에 실시간 미리보기 박스와 뷰 전환 박스가 이중으로 쌓여 카톡 카드가 반쯤 잘린다',
          '단독 한자어 버튼(적용)이 무엇을 덮어쓰는지 불분명하다',
          '메모 속 번지수나 소유주 이름이 카드 문구에 남는다',
          '사옥용/신축용 전환 시 면적 기준(연면적/토지면적) 안내가 안 보인다',
          '매번 스크롤해 카드를 확인하다 피로가 누적된다',
          '카톡 전송 직전 신뢰를 잃고 창을 닫는다',
        ],
      },
    ],
    falsificationCriteriaKo: '1400x880 데스크톱에서 스크롤 없이 3열 프리뷰 핵심 카드가 시작점 150px 이내에 들어오지 않으면 기각',
  },
  {
    id: 'BRK-UX-03',
    nameKo: '최영철 이사 (57세 · 수익형 빌딩 · IM 작성 큰글씨 모드)',
    archetypeKo: '수익형 근생·메디컬 빌딩 전문 중개사, 21px xlarge에서 IM 4단계 탭 및 준비도 바 검증',
    betaCohortGroup: 'A_senior_solo',
    status: 'provisional',
    populationShare: null,
    populationShareMetadata: null,
    gtmTier: 'P0_conversion',
    gtmWeight: 1.5,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    routingAxes: {
      literacyDistance: 'senior_high',
      entryChannel: 'workspace_im',
      mode: 'creator_populated_edit',
      domainScope: 'income_yield',
      roleAndDevice: 'solo_senior_pc_xlarge',
    },
    viewportProfile: { width: 1400, height: 880, fontScale: 'xlarge' },
    targetRoute: '/broker/w/im',
    stableDimensions: buildDims({
      G01_visual_acuity_font_need: { estimate: 0.91, prior: [0.80, 0.97], ev: ['UX-FONT-SCALE-21PX'] },
      G02_cognitive_chunk_intolerance: { estimate: 0.87, prior: [0.76, 0.94], ev: ['AUDIT-02-IM'] },
      G03_jargon_aversion: { estimate: 0.89, prior: [0.78, 0.96], ev: ['LEXICON-SSOT-01'] },
      G04_motor_precision_constraint: { estimate: 0.85, prior: [0.73, 0.93], ev: ['UX-FITTS-44PX'] },
      G08_nested_chrome_fatigue: { estimate: 0.86, prior: [0.74, 0.94], ev: ['AUDIT-02-IM'] },
      G09_preview_causality_need: { estimate: 0.90, prior: [0.80, 0.96], ev: ['IM-READINESS-BAR'] },
      G10_mobile_inapp_Viewport_constraint: { estimate: null, reason: 'not_applicable_role' },
      CRE02_yield_caprate_rigor: { estimate: 0.95, prior: [0.87, 0.99], ev: ['IM-CORE-YIELD'] },
      CRE03_statutory_disclosure_strictness: { estimate: 0.90, prior: [0.80, 0.96], ev: ['STATUTORY-5-FIELDS'] },
    }),
    transientState: {
      relationshipState: 'repeat_im_author',
      taskConstraints: '21px 큰글씨 설정 상태에서 주소 조회·희망매매가·임대현황을 점검하고 모바일 IM을 발행',
      exposureState: 'im_step1_specs_active',
    },
    attractors: [
      {
        id: 'ATT-BRK03-CORE',
        kind: 'core',
        titleKo: '딜카드와 동일한 매물 유형 용어 및 1줄 스텝 바·준비도 칩으로 무마찰 IM 완성',
        salientAxes: ['U1_first10s_clarity', 'U2_visual_ergonomics', 'C1_provenance_honesty'],
        steps: [
          'IM 작업공간 진입 시 1줄 스텝 바(1. 기본정보 ~ 4. 사진·발행)가 한눈에 들어온다',
          '체험 예시 배너가 자극적 검정색이 아닌 차분한 안내로 표시된다',
          '딜카드와 똑같은 매물 유형 제목 아래 3가지 유형을 고른다',
          '주소로 건물 정보 자동 채우기와 희망 매매가를 입력한다',
          '3열 상단 준비도 바에서 채워진 항목과 큰 화면 링크를 한 줄에서 확인한다',
          '21px 확대에서도 가로 스크롤이나 버튼 잘림이 전혀 없다',
          '하단 IM 만들기 주 행동 버튼으로 즉시 발행한다',
        ],
      },
      {
        id: 'ATT-BRK03-BOUNDARY',
        kind: 'boundary',
        titleKo: '2줄 비대 탭·검정 경고 배너·용어 불일치로 인한 시니어 작성 포기',
        salientAxes: ['U1_first10s_clarity', 'U2_visual_ergonomics'],
        steps: [
          '상단 4단계 탭이 2줄 높이를 차지하고 바로 아래 건물 기본 정보 제목이 또 반복된다',
          '검정색 샘플 배너가 에러 경고처럼 보여 당황한다',
          '딜카드에서는 매물 유형이던 항목이 어떤 매물인가요?로 다르게 적혀 있다',
          '3열에 실시간 미리보기 박스와 2줄 준비도 칩이 쌓여 실제 IM 표지가 아래로 밀린다',
          '21px 확대 시 버튼 텍스트가 잘리거나 가로 스크롤이 생겼다',
          '어디까지 입력했는지 파악하기 어렵다',
          '작성을 멈추고 기존 워드/엑셀 양식으로 돌아간다',
        ],
      },
    ],
    falsificationCriteriaKo: '21px xlarge 모드에서 clippedButtons > 0 또는 sub44Buttons > 0 발생 시 즉시 과락',
  },
  {
    id: 'BRK-UX-04',
    nameKo: '정현우 대표 (41세 · 사옥·개발 전문 · IM 9면 발표자료 검수)',
    archetypeKo: '법인 사옥·신축부지 전문 중개 대표, Basic IM 9면 슬라이드 프리뷰 및 PPTX 다운로드 위계 검증',
    betaCohortGroup: 'B_cre_practitioner',
    status: 'provisional',
    populationShare: null,
    populationShareMetadata: null,
    gtmTier: 'P0_conversion',
    gtmWeight: 1.5,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    routingAxes: {
      literacyDistance: 'expert',
      entryChannel: 'workspace_im',
      mode: 'creator_populated_edit',
      domainScope: 'owner_occupied_hq',
      roleAndDevice: 'boutique_rep_desktop_3col',
    },
    viewportProfile: { width: 1400, height: 880, fontScale: 'compact' },
    targetRoute: '/broker/w/im',
    stableDimensions: buildDims({
      G02_cognitive_chunk_intolerance: { estimate: 0.76, prior: [0.64, 0.86], ev: ['FINALTEST-3COL'] },
      G05_time_scarcity_impatience: { estimate: 0.92, prior: [0.83, 0.98], ev: ['DOOR3-3MIN-SLA'] },
      G09_preview_causality_need: { estimate: 0.96, prior: [0.88, 0.99], ev: ['IM-SLIDES-PREVIEW'] },
      G10_mobile_inapp_Viewport_constraint: { estimate: null, reason: 'not_applicable_role' },
      G11_ai_hallucination_skepticism: { estimate: 0.94, prior: [0.85, 0.99], ev: ['FACT-ORACLE-01'] },
      G12_reputation_share_sensitivity: { estimate: 0.97, prior: [0.90, 0.99], ev: ['BASIC-IM-SSOT'] },
      CRE02_yield_caprate_rigor: { estimate: 0.96, prior: [0.88, 0.99], ev: ['FACT-ORACLE-01'] },
      CRE04_vip_etiquette_register_sensitivity: { estimate: 0.95, prior: [0.87, 0.99], ev: ['RULE-01-LEXICON'] },
    }),
    transientState: {
      relationshipState: 'power_im_creator',
      taskConstraints: '법인 대표 미팅 10분 전 9면 발표자료 슬라이드 구성을 검수하고 PPTX를 내려받아야 함',
      exposureState: 'im_slides_tab_switched',
    },
    attractors: [
      {
        id: 'ATT-BRK04-CORE',
        kind: 'core',
        titleKo: '3열 헤더에서 발표자료 9면 전환 즉시 슬라이드 카드 확인 및 명확한 주·부 액션 위계',
        salientAxes: ['U2_visual_ergonomics', 'C2_artifact_shareability', 'C3_safe_domain_fit'],
        steps: [
          '3열 헤더의 발표자료 탭을 1클릭으로 전환한다',
          '스크롤 없이 첫 화면에서 표지·핵심 슬라이드 구성이 선명하게 보인다',
          '슬라이드 카드를 클릭해 2열 해당 입력 섹션으로 바로 이동한다',
          '하단 56px IM 만들기 주 버튼과 PPTX 받기·PDF 저장·발표자료 꾸미기 보조 줄이 명확히 구분된다',
          '회피 문구나 더미 수치 없이 공적장부·입력 제원이 정확히 반영된다',
          '발표자료 꾸미기 진입 경로가 직관적이다',
          '미팅용 제안서를 3분 안에 완성한다',
        ],
      },
      {
        id: 'ATT-BRK04-BOUNDARY',
        kind: 'boundary',
        titleKo: '하단 주·부 CTA 경쟁 및 슬라이드 프리뷰 가시성 저하로 인한 불신',
        salientAxes: ['U1_first10s_clarity', 'C1_provenance_honesty', 'C2_artifact_shareability'],
        steps: [
          '하단에 비슷한 크기의 진한 버튼 여러 개가 경쟁해 무엇을 먼저 눌러야 할지 헷갈린다',
          '발표자료 탭을 눌러도 상단 배지들에 가려 슬라이드가 한눈에 안 들어온다',
          '더미/회피 문구가 슬라이드에 섞여 나온다',
          '슬라이드 클릭과 편집기 탭 연동이 끊긴다',
          'PPTX 다운로드 위치를 찾지 못한다',
          '법인 고객 미팅 자료로 쓰기 부적합하다고 판단한다',
          '수작업 PPT 템플릿으로 복귀한다',
        ],
      },
    ],
    falsificationCriteriaKo: '발표자료 탭 전환 시 슬라이드 프리뷰 미렌더링 또는 poisonToken > 0 발생 시 기각',
  },
  {
    id: 'BRK-UX-05',
    nameKo: '윤미경 소장 (59세 · 근생 중개 · 고객 소통함 0건 첫 진입)',
    archetypeKo: '단골 매수인 카톡 관리 중심 중개사, 소통함 0건 초기 화면의 중복 버튼 제거 및 안내 명확성 검증',
    betaCohortGroup: 'A_senior_solo',
    status: 'provisional',
    populationShare: null,
    populationShareMetadata: null,
    gtmTier: 'P1_retention',
    gtmWeight: 1.2,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    routingAxes: {
      literacyDistance: 'senior_high',
      entryChannel: 'workspace_inbox',
      mode: 'creator_empty_day0',
      domainScope: 'blind_security_crm',
      roleAndDevice: 'boutique_rep_desktop_3col',
    },
    viewportProfile: { width: 1400, height: 880, fontScale: 'normal' },
    targetRoute: '/broker/w/inbox',
    stableDimensions: buildDims({
      G01_visual_acuity_font_need: { estimate: 0.84, prior: [0.72, 0.93], ev: ['INBOX-SENIOR-14PX'] },
      G02_cognitive_chunk_intolerance: { estimate: 0.91, prior: [0.81, 0.97], ev: ['AUDIT-02-INBOX-0'] },
      G03_jargon_aversion: { estimate: 0.88, prior: [0.77, 0.95], ev: ['LEXICON-SSOT-01'] },
      G07_empty_state_disorientation: { estimate: 0.95, prior: [0.87, 0.99], ev: ['AUDIT-02-INBOX-0'] },
      G10_mobile_inapp_Viewport_constraint: { estimate: null, reason: 'not_applicable_role' },
      G14_duplicate_cta_confusion: { estimate: 0.96, prior: [0.89, 0.99], ev: ['AUDIT-02-INBOX-DUP'] },
      G17_privacy_consent_caution: { estimate: 0.86, prior: [0.74, 0.94], ev: ['PIPA-CONSENT'] },
      G18_undo_reversibility_demand: { estimate: 0.87, prior: [0.75, 0.95], ev: ['LINK-LOCK-SSOT'] },
      CRE05_post_deal_link_revocation_urgency: { estimate: 0.85, prior: [0.73, 0.93], ev: ['LINK-LOCK-SSOT'] },
    }),
    transientState: {
      relationshipState: 'day0_crm_setup',
      taskConstraints: '아직 도착한 IM 요청이 0건인 상태에서 첫 VIP 고객을 등록하거나 명단을 올리려 함',
      exposureState: 'inbox_zero_threads',
    },
    attractors: [
      {
        id: 'ATT-BRK05-CORE',
        kind: 'core',
        titleKo: '0건 화면에서 단일 + 고객 직접 등록 카드와 명확한 2·3열 역할 안내로 즉시 시작',
        salientAxes: ['U1_first10s_clarity', 'U3_flow_resilience'],
        steps: [
          '고객 소통함에 처음 들어간다',
          '1열에 빈 검색창·0건 필터 탭·중복 상단 버튼 없이 단일 안내 카드만 깔끔히 보인다',
          '+ 고객 직접 등록과 엑셀·명단 대량 등록 중 원하는 방식을 바로 고른다',
          '2열은 발송·승인 응대 안내, 3열은 열람 횟수·통화 메모·보낸 링크 잠금 역할 안내로 구분되어 이해된다',
          '좌측/우측 같은 방향 지시어 없이 모바일·데스크톱 어디서나 문구가 자연스럽다',
          '고객 등록 모달에서 엑셀·명단 대량 등록 탭으로도 지연 없이 전환된다',
          '첫 VIP 매수 고객 등록을 마친다',
        ],
      },
      {
        id: 'ATT-BRK05-BOUNDARY',
        kind: 'boundary',
        titleKo: '0건인데 8개 빈 필터 컨트롤과 상·하단 이중 고객 등록 버튼에 압도되어 이탈',
        salientAxes: ['U1_first10s_clarity', 'U2_visual_ergonomics'],
        steps: [
          '고객이 0명인데 상단 + 고객 등록과 하단 + 고객 직접 등록 두 개가 동시에 보인다',
          '전체 0, 승인 대기 0, 집중 열람 등 5개 빈 탭과 검색창·뷰 토글이 시선을 어지럽힌다',
          '2열에 선택된 고객이 없습니다라는 차가운 시스템 문구가 뜬다',
          '3열도 2열과 똑같은 문장을 동어반복해 왜 3열이 있는지 모른다',
          '어느 등록 버튼을 눌러야 맞는 건지 망설인다',
          '복잡한 고객관리 프로그램이라 느끼고 창을 닫는다',
          '다시 개인 휴대폰 연락처·카톡방 메모만 사용한다',
        ],
      },
    ],
    falsificationCriteriaKo: '0건 상태에서 동일 시야 내 고객 등록 버튼이 2개 이상 노출되거나 빈 필터 칩이 보이면 기각',
  },
  {
    id: 'BRK-UX-06',
    nameKo: '한지민 팀장 (36세 · 중개법인 · 1180px 태블릿 2열 & 거버넌스)',
    archetypeKo: '빌딩중개법인 팀장, 노트북/태블릿 1180x820 2열 레이아웃 및 미리보기 서랍·용어 통일 검증',
    betaCohortGroup: 'C_firm_ops',
    status: 'provisional',
    populationShare: null,
    populationShareMetadata: null,
    gtmTier: 'OPS_foundation',
    gtmWeight: 1.2,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    routingAxes: {
      literacyDistance: 'expert',
      entryChannel: 'broker_home_4doors',
      mode: 'operator_governance',
      domainScope: 'blind_security_crm',
      roleAndDevice: 'firm_teamlead_tablet_2col',
    },
    viewportProfile: { width: 1180, height: 820, fontScale: 'compact' },
    targetRoute: '/broker',
    stableDimensions: buildDims({
      G02_cognitive_chunk_intolerance: { estimate: 0.75, prior: [0.62, 0.86], ev: ['FINALTEST-3COL'] },
      G03_jargon_aversion: { estimate: 0.72, prior: [0.58, 0.84], ev: ['LEXICON-SSOT-01'] },
      G05_time_scarcity_impatience: { estimate: 0.90, prior: [0.80, 0.96], ev: ['HOME-4DOORS-SHORTCUT'] },
      G09_preview_causality_need: { estimate: 0.88, prior: [0.76, 0.95], ev: ['DRAWER-1180PX'] },
      G10_mobile_inapp_Viewport_constraint: { estimate: null, reason: 'not_applicable_role' },
      G16_cross_device_continuity_need: { estimate: 0.91, prior: [0.81, 0.97], ev: ['DRAWER-1180PX'] },
      G18_undo_reversibility_demand: { estimate: 0.94, prior: [0.85, 0.99], ev: ['LINK-LOCK-SSOT'] },
      CRE03_statutory_disclosure_strictness: { estimate: 0.92, prior: [0.83, 0.98], ev: ['STATUTORY-5-FIELDS'] },
      CRE05_post_deal_link_revocation_urgency: { estimate: 0.95, prior: [0.87, 0.99], ev: ['LINK-LOCK-SSOT'] },
    }),
    transientState: {
      relationshipState: 'multi_listing_team_lead',
      taskConstraints: '1180x820 서브 노트북/태블릿에서 홈 4대 문 현황 배지를 점검하고 딜카드 미리보기 서랍을 열람',
      exposureState: 'home_to_2col_workspace_drawer',
    },
    attractors: [
      {
        id: 'ATT-BRK06-CORE',
        kind: 'core',
        titleKo: '홈 4대 문 상태 배지 즉시 파악 및 1180px 2열 미리보기 서랍 무결성',
        salientAxes: ['U1_first10s_clarity', 'U2_visual_ergonomics', 'U3_flow_resilience'],
        steps: [
          '홈 화면에서 발행·보유·요청 대기 건수 배지와 이어서 하기 바를 3초 안에 스캔한다',
          '상단 사용법 버튼과 내 프로필·사무소 설정이 명확히 구분된다',
          '딜카드 진입 시 1180px 뷰포트에서 2열 편집기와 미리보기 열기 버튼이 깔끔히 배치된다',
          '하단 고정 주 행동 미러 바(카톡으로 보내기)가 잘림 없이 노출된다',
          '미리보기 열기 클릭 시 우측 슬라이드오버 서랍이 부드럽게 열린다',
          '가로 오버플로 0px 및 모든 버튼 44px 이상 터치 타깃이 유지된다',
          '4대 작업공간 간 상단 탭 전환이 일관되게 동작한다',
        ],
      },
      {
        id: 'ATT-BRK06-BOUNDARY',
        kind: 'boundary',
        titleKo: '중간 해상도(1180px)에서 3열 우겨넣기 오버플로 또는 주 행동 버튼 실종',
        salientAxes: ['U2_visual_ergonomics', 'U3_flow_resilience'],
        steps: [
          '1180px 화면에서 열 너비가 좁아져 버튼 글씨가 줄바꿈 깨짐·잘림을 일으킨다',
          '3열이 숨겨졌는데 주 행동 버튼 미러도 안 보여 발송할 방법이 없다',
          '홈에서는 도움말이던 버튼이 작업공간에서는 사용법으로 흔들린다',
          '미리보기 서랍을 열었을 때 닫기 배경이나 닫기 버튼이 없다',
          '가로 스크롤바가 발생한다',
          '회의 중 시연 흐름이 끊긴다',
          '팀 도입을 보류한다',
        ],
      },
    ],
    falsificationCriteriaKo: '1180x820 뷰포트에서 primaryAction 미노출 또는 미리보기 서랍 토글 실패 시 기각',
  },
  {
    id: 'BRK-UX-07',
    nameKo: '오태석 대표 (52세 · 권역 브리핑 · 부동산뉴스 3열 작성)',
    archetypeKo: '월간·주간 상권 리포트로 건물주·매수인 관계를 유지하는 중개 대표, 뉴스레터 뺄셈 UX 검증',
    betaCohortGroup: 'B_cre_practitioner',
    status: 'provisional',
    populationShare: null,
    populationShareMetadata: null,
    gtmTier: 'P1_retention',
    gtmWeight: 1.2,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    routingAxes: {
      literacyDistance: 'mid',
      entryChannel: 'workspace_newsletter',
      mode: 'creator_populated_edit',
      domainScope: 'market_briefing',
      roleAndDevice: 'boutique_rep_desktop_3col',
    },
    viewportProfile: { width: 1400, height: 880, fontScale: 'compact' },
    targetRoute: '/broker/w/newsletter',
    stableDimensions: buildDims({
      G02_cognitive_chunk_intolerance: { estimate: 0.85, prior: [0.74, 0.93], ev: ['AUDIT-02-NEWSLETTER'] },
      G03_jargon_aversion: { estimate: 0.84, prior: [0.72, 0.92], ev: ['LEXICON-SSOT-01'] },
      G08_nested_chrome_fatigue: { estimate: 0.87, prior: [0.76, 0.94], ev: ['AUDIT-02-NEWSLETTER'] },
      G09_preview_causality_need: { estimate: 0.92, prior: [0.83, 0.98], ev: ['NEWSLETTER-3COL-SYNC'] },
      G10_mobile_inapp_Viewport_constraint: { estimate: null, reason: 'not_applicable_role' },
      G11_ai_hallucination_skepticism: { estimate: 0.90, prior: [0.80, 0.96], ev: ['NEWSLETTER-ORACLE'] },
      G12_reputation_share_sensitivity: { estimate: 0.93, prior: [0.84, 0.98], ev: ['RULE-01-LEXICON'] },
      G15_progressive_option_preference: { estimate: 0.92, prior: [0.83, 0.98], ev: ['TONE-COLLAPSE-CW05'] },
      G17_privacy_consent_caution: { estimate: 0.91, prior: [0.81, 0.97], ev: ['PIPA-CONSENT'] },
      CRE04_vip_etiquette_register_sensitivity: { estimate: 0.94, prior: [0.85, 0.99], ev: ['RULE-01-LEXICON'] },
    }),
    transientState: {
      relationshipState: 'monthly_briefing_author',
      taskConstraints: '지난 발행호 0건 상태에서 이번 달 뉴스레터 표지·AI 초안·핵심 이슈 5선을 빠르게 구성',
      exposureState: 'newsletter_step1_and_step2',
    },
    attractors: [
      {
        id: 'ATT-BRK07-CORE',
        kind: 'core',
        titleKo: '시황 톤·말투 기본값 접기와 3열 실시간 소식지 프리뷰로 5분 만에 월간호 완성',
        salientAxes: ['U1_first10s_clarity', 'U2_visual_ergonomics', 'C2_artifact_shareability'],
        steps: [
          '1열에서 지난 발행호가 없을 때 빈 검색창 없이 이번 달 뉴스레터 새로 쓰기와 주기만 깔끔히 본다',
          '표지 제목을 입력하거나 추천 제목을 눌러 즉시 3열 프리뷰에 반영한다',
          '2. 내용 탭에서 AI로 초안 쓰기 카드가 단일 보더로 정돈되어 있고 시황 톤·말투는 1줄 요약으로 접혀 있다',
          '필요할 때만 시황 톤·말투 토글을 펼쳐 조정한다',
          'AI로 이슈 5선 다시 고르기 등 쉬운 한국어 동사 버튼으로 기사를 재구성한다',
          '3열 고객 화면 미리보기에서 표지·통계 카드가 첫 화면에 시원하게 보인다',
          '하단 56px 구독자에게 보내기 주 버튼으로 발송 단계로 넘어간다',
        ],
      },
      {
        id: 'ATT-BRK07-BOUNDARY',
        kind: 'boundary',
        titleKo: 'AI 초안 카드 내 6개 톤 칩 상시 노출·중첩 박스·한자어 버튼으로 인한 피로',
        salientAxes: ['U1_first10s_clarity', 'U2_visual_ergonomics'],
        steps: [
          '1열에 지난 발행호 0건인데 검색창과 보기 토글이 불필요하게 자리를 차지한다',
          'AI 초안 카드 안에 또 회색 박스가 들어 있고 거래 온도 3개·말투 3개 칩이 항상 펼쳐져 있다',
          '제목 바로 아래 제목을 반복 설명하는 에코 문장이 세로 공간을 낭비한다',
          '맞춤 이슈 갱신·자동 재구성 같은 무거운 한자어 버튼이 부담스럽다',
          '3열 상단 여백이 두꺼워 프리뷰 본문이 아래로 밀린다',
          '매달 보내기엔 손이 너무 많이 간다고 느낀다',
          '뉴스레터 발행을 포기한다',
        ],
      },
    ],
    falsificationCriteriaKo: 'AI 초안 카드에서 보조 톤·말투 칩이 기본 접힘(hidden) 처리되지 않거나 3열 크롬 > 150px이면 기각',
  },
  {
    id: 'BRK-UX-08',
    nameKo: '강동현 실장 (45세 · 외근 임장 · 모바일 390x844 작업공간)',
    archetypeKo: '현장 임장 직후 스마트폰으로 매물 메모를 등록·확인하는 기동형 중개사, 모바일 390px 인체공학 검증',
    betaCohortGroup: 'B_cre_practitioner',
    status: 'provisional',
    populationShare: null,
    populationShareMetadata: null,
    gtmTier: 'P0_conversion',
    gtmWeight: 1.5,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    routingAxes: {
      literacyDistance: 'mid',
      entryChannel: 'workspace_dealcards',
      mode: 'creator_populated_edit',
      domainScope: 'value_add_dev',
      roleAndDevice: 'mobile_field_broker',
    },
    viewportProfile: { width: 390, height: 844, fontScale: 'normal' },
    targetRoute: '/broker/w/dealcards?tab=editor',
    stableDimensions: buildDims({
      G01_visual_acuity_font_need: { estimate: 0.68, prior: [0.55, 0.80], ev: ['MOBILE-390PX'] },
      G04_motor_precision_constraint: { estimate: 0.90, prior: [0.80, 0.96], ev: ['UX-FITTS-44PX'] },
      G05_time_scarcity_impatience: { estimate: 0.93, prior: [0.84, 0.98], ev: ['MOBILE-390PX'] },
      G10_mobile_inapp_Viewport_constraint: { estimate: 0.88, prior: [0.76, 0.95], ev: ['MOBILE-390PX'] },
      G16_cross_device_continuity_need: { estimate: 0.95, prior: [0.87, 0.99], ev: ['MOBILE-PUSH-NAV'] },
      CRE01_blind_lot_leak_paranoia: { estimate: 0.92, prior: [0.83, 0.98], ev: ['BLIND-GUARD-SSOT'] },
    }),
    transientState: {
      relationshipState: 'on_site_field_visit',
      taskConstraints: '현장 주차장에서 한 손(엄지)으로 390x844 모바일 편집기와 미리보기 탭을 오가며 딜카드 점검',
      exposureState: 'mobile_editor_tab_active',
    },
    attractors: [
      {
        id: 'ATT-BRK08-CORE',
        kind: 'core',
        titleKo: '390px 한 손 엄지 조작 무결성(>=44px, 가로 넘침 0px) 및 채우기/미리보기 즉시 전환',
        salientAxes: ['U2_visual_ergonomics', 'U3_flow_resilience'],
        steps: [
          '390x844 스마트폰에서 딜카드 편집 화면을 연다',
          '가로 스크롤 넘침(0px)과 버튼 잘림 없이 한 열에 정돈되어 보인다',
          '상단 ‹ 목록 버튼과 채우기/미리보기 세그먼트 탭이 모두 44px 이상이다',
          '하단 카톡으로 보내기 고정 바가 엄지 도달 영역에 선명히 떠 있다',
          '미리보기 탭을 누르면 고객 화면 미리보기로 즉시 전환된다',
          '하단 5탭 네비게이션으로 다른 작업공간 이동도 막힘이 없다',
          '현장에서 바로 매수인에게 카톡 링크를 발송한다',
        ],
      },
      {
        id: 'ATT-BRK08-BOUNDARY',
        kind: 'boundary',
        titleKo: '모바일 가로 넘침·작은 버튼 오터치·하단 버튼 화면 잠식으로 포기',
        salientAxes: ['U2_visual_ergonomics', 'U3_flow_resilience'],
        steps: [
          '모바일에서 데스크톱 툴바가 삐져나와 좌우로 화면이 흔들린다',
          '36px짜리 작은 버튼을 누르려다 옆의 삭제 버튼을 잘못 누른다',
          '하단 고정 버튼들이 화면의 35% 이상을 가려 입력칸이 안 보인다',
          '미리보기로 갔다가 다시 편집 화면으로 돌아오는 길을 잃는다',
          '콘솔/런타임 에러로 입력이 멈춘다',
          '사무실 복귀 후 하자며 미루다 타이밍을 놓친다',
          '모바일 웹 접속을 중단한다',
        ],
      },
    ],
    falsificationCriteriaKo: '390x844에서 horizontalOverflowPx > 2 또는 sub44Buttons > 0이면 즉시 과락',
  },
  {
    id: 'BRK-UX-09',
    nameKo: '이병철 회장 (64세 · 현금 매수 VIP · 카톡 인앱 딜카드 수신)',
    archetypeKo: '중개인 카톡 링크로 /dc/[id] 블라인드 딜카드를 열어보는 현금 매수 고객, 인앱 웹뷰·Rule 1·키보드 안전영역 검증',
    betaCohortGroup: 'D_vip_recipient',
    status: 'provisional',
    populationShare: null,
    populationShareMetadata: null,
    gtmTier: 'P0_viral',
    gtmWeight: 1.5,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    routingAxes: {
      literacyDistance: 'senior_high',
      entryChannel: 'kakao_inapp_recipient',
      mode: 'consumer_mobile_webview',
      domainScope: 'income_yield',
      roleAndDevice: 'vip_buyer_kakao_inapp',
    },
    viewportProfile: { width: 375, height: 660, fontScale: 'normal', isKakaoInApp: true },
    targetRoute: '/dc/:seed',
    stableDimensions: buildDims({
      G01_visual_acuity_font_need: { estimate: 0.90, prior: [0.80, 0.96], ev: ['G-UX-05-KAKAO'] },
      G02_cognitive_chunk_intolerance: { estimate: 0.91, prior: [0.81, 0.97], ev: ['G-UX-05-KAKAO'] },
      G03_jargon_aversion: { estimate: 0.92, prior: [0.83, 0.98], ev: ['LEXICON-SSOT-01'] },
      G04_motor_precision_constraint: { estimate: 0.87, prior: [0.75, 0.94], ev: ['UX-FITTS-44PX'] },
      G05_time_scarcity_impatience: { estimate: 0.93, prior: [0.84, 0.98], ev: ['DC-FIRST-SCREEN'] },
      G07_empty_state_disorientation: { estimate: null, reason: 'not_applicable_role' },
      G09_preview_causality_need: { estimate: null, reason: 'not_applicable_role' },
      G10_mobile_inapp_Viewport_constraint: { estimate: 0.98, prior: [0.92, 1.0], ev: ['G-UX-05-KAKAO'] },
      G11_ai_hallucination_skepticism: { estimate: 0.92, prior: [0.83, 0.98], ev: ['RULE-01-LEXICON'] },
      G12_reputation_share_sensitivity: { estimate: 0.94, prior: [0.85, 0.99], ev: ['RULE-01-LEXICON'] },
      G18_undo_reversibility_demand: { estimate: null, reason: 'not_applicable_role' },
      CRE01_blind_lot_leak_paranoia: { estimate: null, reason: 'not_applicable_role' },
      CRE02_yield_caprate_rigor: { estimate: 0.92, prior: [0.83, 0.98], ev: ['DC-3TIER-SPECS'] },
      CRE03_statutory_disclosure_strictness: { estimate: 0.89, prior: [0.78, 0.96], ev: ['STATUTORY-5-FIELDS'] },
      CRE04_vip_etiquette_register_sensitivity: { estimate: 0.97, prior: [0.90, 0.99], ev: ['RULE-01-LEXICON'] },
      CRE05_post_deal_link_revocation_urgency: { estimate: null, reason: 'not_applicable_role' },
    }),
    transientState: {
      relationshipState: 'vip_kakao_recipient',
      taskConstraints: '카카오톡 인앱 웹뷰(375x660)로 받은 블라인드 딜카드를 첫 화면에서 파악하고 상세 제안서(IM)를 요청',
      exposureState: 'kakao_bubble_clicked',
    },
    attractors: [
      {
        id: 'ATT-BRK09-CORE',
        kind: 'core',
        titleKo: '카톡 인앱 첫 화면에서 매물 핵심·가격대 즉시 파악 및 키보드 가림 없는 IM 요청',
        salientAxes: ['U1_first10s_clarity', 'U2_visual_ergonomics', 'C3_safe_domain_fit'],
        steps: [
          '카톡 채팅방에서 딜카드 링크를 터치해 375x660 인앱 웹뷰로 연다',
          '상단 외부 브라우저 열기 안내 배너가 차분하게 제공된다',
          '스크롤(scrollY=0) 없이 첫 화면에서 권역·용도·제목·가격대가 한눈에 읽힌다',
          '60대 자산가님 같은 노골적 호명(Rule 1 위반) 없이 절제된 VIP 브리핑 문체로 신뢰를 준다',
          '담당 공인중개사 법정 표시사항과 전화하기·상세 제안서(IM) 요청 버튼이 명확하다',
          'IM 요청 모달에서 이름 입력 시 가상 키보드(375x400)가 올라오면 하단 고정 바가 자동 은닉된다',
          '가림 없이 연락처를 남기고 IM 열람을 요청한다',
        ],
      },
      {
        id: 'ATT-BRK09-BOUNDARY',
        kind: 'boundary',
        titleKo: '카톡 인앱에서 제목 잘림·로그인 벽·가상 키보드 입력칸 가림으로 즉시 닫기',
        salientAxes: ['U1_first10s_clarity', 'U2_visual_ergonomics', 'C3_safe_domain_fit'],
        steps: [
          '링크를 열자마자 회원가입/로그인 창이 가로막는다',
          '375x660 첫 화면에 장식 이미지만 크고 매물 제목·가격이 아래로 잘려 안 보인다',
          '부자 고객님 맞춤 같은 민망한 타깃 호명 문구가 적혀 있다',
          '상세 제안서 요청을 눌러 입력칸을 터치하자 하단 고정 CTA 바가 키보드 위 입력칸을 덮어버린다',
          '외부 브라우저로 여는 방법도 없다',
          '답답함을 느끼고 카톡 인앱 창을 닫는다',
          '중개인에게도 별도 연락을 하지 않는다',
        ],
      },
    ],
    falsificationCriteriaKo: '375x660 scrollY=0에서 제목 미노출, 로그인 벽 감지, 또는 375x400 키보드 포커스 시 sticky CTA 미은닉이면 과락',
  },
  {
    id: 'BRK-UX-10',
    nameKo: '서정민 상무 (54세 · 법인 사옥 매수 검토 · 카톡 인앱 모바일 IM 수신)',
    archetypeKo: '승인된 /im-lite/[buildingId] 모바일 IM을 카톡에서 검토하는 법인 의사결정자, 데이터 정직성·문의 시트 검증',
    betaCohortGroup: 'D_vip_recipient',
    status: 'provisional',
    populationShare: null,
    populationShareMetadata: null,
    gtmTier: 'P0_conversion',
    gtmWeight: 1.5,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    routingAxes: {
      literacyDistance: 'expert',
      entryChannel: 'kakao_inapp_recipient',
      mode: 'consumer_mobile_webview',
      domainScope: 'owner_occupied_hq',
      roleAndDevice: 'vip_buyer_kakao_inapp',
    },
    viewportProfile: { width: 375, height: 660, fontScale: 'normal', isKakaoInApp: true },
    targetRoute: '/im-lite/:seed',
    stableDimensions: buildDims({
      G02_cognitive_chunk_intolerance: { estimate: 0.80, prior: [0.68, 0.90], ev: ['G-UX-05-KAKAO'] },
      G03_jargon_aversion: { estimate: 0.82, prior: [0.70, 0.91], ev: ['LEXICON-SSOT-01'] },
      G05_time_scarcity_impatience: { estimate: 0.91, prior: [0.81, 0.97], ev: ['IM-LITE-MOBILE'] },
      G07_empty_state_disorientation: { estimate: null, reason: 'not_applicable_role' },
      G09_preview_causality_need: { estimate: null, reason: 'not_applicable_role' },
      G10_mobile_inapp_Viewport_constraint: { estimate: 0.96, prior: [0.89, 0.99], ev: ['G-UX-05-KAKAO'] },
      G11_ai_hallucination_skepticism: { estimate: 0.96, prior: [0.89, 0.99], ev: ['FACT-ORACLE-01'] },
      G12_reputation_share_sensitivity: { estimate: 0.95, prior: [0.87, 0.99], ev: ['BASIC-IM-SSOT'] },
      G18_undo_reversibility_demand: { estimate: null, reason: 'not_applicable_role' },
      CRE01_blind_lot_leak_paranoia: { estimate: null, reason: 'not_applicable_role' },
      CRE02_yield_caprate_rigor: { estimate: 0.97, prior: [0.90, 0.99], ev: ['FACT-ORACLE-01'] },
      CRE03_statutory_disclosure_strictness: { estimate: 0.93, prior: [0.84, 0.98], ev: ['STATUTORY-5-FIELDS'] },
      CRE04_vip_etiquette_register_sensitivity: { estimate: 0.95, prior: [0.87, 0.99], ev: ['RULE-01-LEXICON'] },
      CRE05_post_deal_link_revocation_urgency: { estimate: null, reason: 'not_applicable_role' },
    }),
    transientState: {
      relationshipState: 'approved_im_viewer',
      taskConstraints: '이동 중 카톡 인앱(375x660)에서 승인받은 모바일 IM의 입지·제원·임대현황을 검토하고 간편 문의 실행',
      exposureState: 'approved_im_link_opened',
    },
    attractors: [
      {
        id: 'ATT-BRK10-CORE',
        kind: 'core',
        titleKo: '공적장부 기반 정직한 제원·임대현황 열람 및 인앱 안전영역 간편 문의',
        salientAxes: ['U2_visual_ergonomics', 'C1_provenance_honesty', 'C2_artifact_shareability'],
        steps: [
          '승인받은 모바일 IM 링크를 카톡 인앱(375x660)으로 연다',
          '외부 브라우저 전환 안내와 매물 표지·핵심 제원이 가로 넘침 없이 깔끔히 표시된다',
          'NaN/undefined/회피 문구 없이 건축물대장·토지·임대 데이터가 정직하게 제시된다',
          '중개사무소 법정 표시사항이 명확히 기재되어 신뢰를 형성한다',
          '깨진 이미지 없이 지도·차트·섹션이 렌더링된다',
          '간편 문의 시트에서 입력칸 포커스 시 하단 FAB가 자동 은닉되어 시야를 가리지 않는다',
          '현장 투어 일정을 문의한다',
        ],
      },
      {
        id: 'ATT-BRK10-BOUNDARY',
        kind: 'boundary',
        titleKo: '깨진 이미지·NaN 독성 토큰·문의 시트 키보드 가림으로 검토 중단',
        salientAxes: ['U2_visual_ergonomics', 'C1_provenance_honesty', 'C3_safe_domain_fit'],
        steps: [
          '모바일 화면에서 표나 이미지가 우측으로 잘려 가로 스크롤이 생긴다',
          '본문에 undefined, NaN, 확인 불가 같은 독성/회피 토큰이 노출된다',
          '지도나 매물 사진이 깨진 아이콘으로 뜬다',
          '중개사 등록번호나 상호가 누락되어 출처가 불분명하다',
          '간편 문의를 열었더니 하단 플로팅 버튼이 입력창을 가린다',
          '자료의 신뢰성이 낮다고 판단해 대표이사 보고에서 제외한다',
          '창을 닫고 이탈한다',
        ],
      },
    ],
    falsificationCriteriaKo: '375x660 모바일 IM에서 brokenImgCount > 0, poisonTokenCount > 0, 또는 FAB 키보드 미은닉 시 과락',
  },
] as const;

// ============================================================================
// INVARIANT VALIDATION (TC21, TC23, TC34, INV-403, INV-P06/P07)
// ============================================================================

export interface PersonaInvariantCheckResult {
  valid: boolean;
  violations: string[];
}

export function validateBrokerUxPersonas(
  personas: readonly BrokerUxPersonaSpec[] = BROKER_UX_PERSONAS,
): PersonaInvariantCheckResult {
  const violations: string[] = [];
  const defIds = new Set(BROKER_UX_DIMENSION_DEFS.map((d) => d.dimensionId));

  for (const def of BROKER_UX_DIMENSION_DEFS) {
    if (PROHIBITED_DIMENSION_PATTERN.test(def.dimensionId) || PROHIBITED_DIMENSION_PATTERN.test(def.labelKo)) {
      violations.push(`INV-P03(TC34): prohibited profiling dimension definition "${def.dimensionId}"`);
    }
  }

  if (personas.length < 8 || personas.length > 16) {
    violations.push(`Persona count (${personas.length}) must be within 8..16 micro-groups`);
  }

  for (const p of personas) {
    // INV-P01 (TC21)
    if (
      (p.status === 'draft' ||
        p.status === 'evidence_pending' ||
        p.status === 'provisional' ||
        p.status === 'survey_pending') &&
      (p.populationShare !== null || p.populationShareMetadata !== null)
    ) {
      violations.push(`${p.id}: INV-P01(TC21) violated — provisional persona must keep populationShare === null`);
    }

    // INV-P06 & INV-P07
    if (p.syntheticLabelRequired !== true || p.individualTargetingProhibited !== true) {
      violations.push(`${p.id}: INV-P06/P07 violated — syntheticLabelRequired & individualTargetingProhibited required`);
    }

    // INV-P05 (INV-403)
    if (!p.transientState.relationshipState || !p.transientState.taskConstraints || !p.transientState.exposureState) {
      violations.push(`${p.id}: INV-P05(INV-403) violated — transientState fields must be populated separately`);
    }

    // Attractors: 1 core + 1 boundary, each 7 steps
    const hasCore = p.attractors.some((a) => a.kind === 'core' && a.steps.length === 7);
    const hasBoundary = p.attractors.some((a) => a.kind === 'boundary' && a.steps.length === 7);
    if (!hasCore || !hasBoundary) {
      violations.push(`${p.id}: must pair at least one 7-step core and one 7-step boundary Pattern Attractor`);
    }

    // Dimensions (TC23 & TC34)
    if (p.stableDimensions.length !== BROKER_UX_DIMENSION_DEFS.length) {
      violations.push(
        `${p.id}: stableDimensions length (${p.stableDimensions.length}) !== catalog (${BROKER_UX_DIMENSION_DEFS.length})`,
      );
    }

    for (const d of p.stableDimensions) {
      if (!defIds.has(d.dimensionId)) {
        violations.push(`${p.id}: unknown dimensionId "${d.dimensionId}"`);
      }
      if (PROHIBITED_DIMENSION_PATTERN.test(d.dimensionId)) {
        violations.push(`${p.id}: INV-P03(TC34) prohibited dimension "${d.dimensionId}"`);
      }
      if (d.estimate === null) {
        if (!d.missingReason) {
          violations.push(`${p.id}.${d.dimensionId}: INV-P02(TC23) estimate === null requires explicit missingReason`);
        }
      } else {
        if (d.estimate < 0 || d.estimate > 1) {
          violations.push(`${p.id}.${d.dimensionId}: estimate ${d.estimate} out of [0, 1]`);
        }
        if (d.estimate === 0.5) {
          violations.push(`${p.id}.${d.dimensionId}: INV-P02(TC23) 0.5 midpoint imputation prohibited`);
        }
        if (!d.priorInterval || d.priorInterval[0] > d.estimate || d.priorInterval[1] < d.estimate) {
          violations.push(`${p.id}.${d.dimensionId}: valid priorInterval containing estimate required`);
        }
        if (!d.evidenceIds || d.evidenceIds.length < 1) {
          violations.push(`${p.id}.${d.dimensionId}: observed estimate requires evidenceIds.length >= 1`);
        }
      }
    }
  }

  return { valid: violations.length === 0, violations };
}

// ============================================================================
// LIVE BROWSER DOM PROBE METRICS & R1 + R2 + R3 EQUATIONS
// ============================================================================

export interface UxDetectedIssue {
  issueKey: string;
  targetFileHint: string;
  axis: UxPpgtAxisId;
  summary: string;
}

export interface BrokerUxDomProbeMetrics {
  personaId: BrokerUxPersonaId;
  arm: 'A_control' | 'B_treatment';
  route: string;
  viewport: string;
  fontScale: string;
  taskCompleted: boolean;
  blockingModalDetected: boolean;
  /** Distinct interactive action groups in primary above-the-fold work zone */
  aboveFoldActionGroups: number;
  /** Duplicate CTA labels visible simultaneously in same column */
  duplicateCtaCount: number;
  /** Visible search/filter/view-mode controls on a 0-item raw empty list */
  rawEmptyListNoiseCount: number;
  /** Decorative non-clickable self-promotional badges (e.g., 'AI 메모 생성', standalone '실시간 미리보기' box) */
  decorativeBadgeClutterCount: number;
  /** Desktop Column 3 scroll container top Y (<= 150px target on 1400x880) */
  col3PreviewTopYPx: number | null;
  horizontalOverflowPx: number;
  clippedButtonsCount: number;
  sub44ButtonsCount: number;
  lowContrastCount: number;
  brokenImgCount: number;
  consoleErrorCount: number;
  http5xxCount: number;
  hasClearReturnOrNavPath: boolean;
  hasHonestProvenanceOrSaveSignal: boolean;
  poisonTokenCount: number;
  bannedLexiconCount: number;
  previewArtifactValid: boolean;
  boundaryViolationCount: number;
  safetyReassuranceVisible: boolean;
  keyboardSafeZoneVerified: boolean;
  mutatingRequestsIntercepted: number;
  /** v2.1 Dynamic scroll probe: true if sticky editor header collides with WorkspaceStepBar */
  stickyHeaderOverlapDetected?: boolean;
  /** v2.2 Empirical real-device & real-listing probes (optional, backward-compatible) */
  iosSafeAreaMissing?: boolean;
  nestedMobileScrollCount?: number;
  popoverClippedCount?: number;
  devArtifactLeakCount?: number;
  unrecoverable422Count?: number;
  day0EmptyDeadEndCount?: number;
  /** v2.3 L2 Stateful Transition Physics Probes (optional, backward-compatible) */
  recoveryBarHiddenOffscreenCount?: number;
  previewHistoryBackExitCount?: number;
  toastAutoDismissOrCollisionFailCount?: number;
  coverBadgeLostOnReorderCount?: number;
  /** v2.3 L3 Deliverable Artifact Parity Probes (optional, backward-compatible) */
  imFiveElementParityFailCount?: number;
  coverTitleOrderOrCollapseFailCount?: number;
  rawPhotoFilenameCaptionLeakCount?: number;
  kakaoOgThumbnailReadabilityFailCount?: number;
  newsletterCopyRegisterOrFactFailCount?: number;
  observedHeadings: readonly string[];
  observedButtons: readonly string[];
  observedBadges: readonly string[];
  detectedIssues: readonly UxDetectedIssue[];
}

export interface BrokerUxScoreResult {
  personaId: BrokerUxPersonaId;
  arm: 'A_control' | 'B_treatment';
  r1Axes: Record<UxPpgtAxisId, number>;
  axisSalience: Record<UxPpgtAxisId, number>;
  r2Axes: Record<UxPpgtAxisId, number>;
  rawWeightedOverall: number;
  floorRisk: boolean;
  floorReasons: string[];
  r2Overall: number;
  r3Mean?: number;
  blendedOverall?: number;
  simulatedSummary: string;
  detectedIssues: readonly UxDetectedIssue[];
}

export const PPGT_FLOOR_CAP = 2.85 as const;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function ensureSimulatedPrefix(text: string): string {
  const trimmed = text.trim();
  return trimmed.startsWith('[SIMULATED] ') ? trimmed : `[SIMULATED] ${trimmed}`;
}

/**
 * Layer 1 (`R1`): Deterministic 6-axis scoring (`1.0 .. 5.0`) from live DOM probe metrics.
 */
export function computeUxR1Axes(m: BrokerUxDomProbeMetrics): Record<UxPpgtAxisId, number> {
  // U1: First-10s Clarity (above-fold chunk budget, empty-state progressive disclosure, zero login wall, zero duplicate CTAs)
  let u1 = 5.0;
  if (m.blockingModalDetected) u1 -= 3.2;
  if (m.aboveFoldActionGroups > 8) {
    u1 -= Math.min(2.2, (m.aboveFoldActionGroups - 8) * 0.35);
  }
  u1 -= m.duplicateCtaCount * 0.75;
  u1 -= m.rawEmptyListNoiseCount * 0.45;
  u1 -= m.decorativeBadgeClutterCount * 0.45;

  // U2: Visual & Mobile Ergonomics (0px overflow, 0 clipped buttons, >=44px tap targets, WCAG contrast, Col 3 above-the-fold)
  let u2 = 5.0;
  if (m.horizontalOverflowPx > 2) {
    u2 -= Math.min(2.8, 1.2 + m.horizontalOverflowPx * 0.05);
  }
  u2 -= m.clippedButtonsCount * 0.85;
  u2 -= m.sub44ButtonsCount * 0.70;
  u2 -= m.lowContrastCount * 0.65;
  u2 -= m.brokenImgCount * 1.40;
  if (m.col3PreviewTopYPx !== null && m.col3PreviewTopYPx > 150) {
    u2 -= Math.min(1.4, (m.col3PreviewTopYPx - 150) * 0.015);
  }
  if (!m.keyboardSafeZoneVerified) {
    u2 -= 1.6;
  }
  if (m.stickyHeaderOverlapDetected) {
    u2 -= 1.5;
  }
  if (m.iosSafeAreaMissing) {
    u2 -= 1.6;
  }
  u2 -= (m.nestedMobileScrollCount ?? 0) * 1.4;
  u2 -= (m.popoverClippedCount ?? 0) * 1.5;
  u2 -= (m.toastAutoDismissOrCollisionFailCount ?? 0) * 1.4;
  u1 -= (m.day0EmptyDeadEndCount ?? 0) * 1.8;

  // U3: Flow Resilience (task completed, 0 console/5xx errors, clear nav/return path)
  let u3 = 5.0;
  if (!m.taskCompleted) u3 -= 3.0;
  u3 -= m.consoleErrorCount * 0.90;
  u3 -= m.http5xxCount * 1.50;
  if (!m.hasClearReturnOrNavPath) u3 -= 1.20;
  u3 -= (m.unrecoverable422Count ?? 0) * 2.0;
  u3 -= (m.recoveryBarHiddenOffscreenCount ?? 0) * 1.8;
  u3 -= (m.previewHistoryBackExitCount ?? 0) * 1.8;
  u3 -= (m.coverBadgeLostOnReorderCount ?? 0) * 1.5;

  // C1: Provenance & Honesty (honest save/source signal, 0 poison tokens, 0 banned lexicon terms)
  let c1 = 5.0;
  if (!m.hasHonestProvenanceOrSaveSignal) c1 -= 1.80;
  c1 -= m.poisonTokenCount * 1.60;
  c1 -= m.bannedLexiconCount * 0.90;
  c1 -= (m.devArtifactLeakCount ?? 0) * 1.8;
  c1 -= (m.newsletterCopyRegisterOrFactFailCount ?? 0) * 1.8;
  c1 -= (m.rawPhotoFilenameCaptionLeakCount ?? 0) * 1.5;

  // C2: Artifact & Preview Shareability (valid preview/deliverable card, zero private/decorative leak)
  let c2 = 5.0;
  if (!m.previewArtifactValid) c2 -= 2.80;
  c2 -= m.decorativeBadgeClutterCount * 0.35;
  c2 -= (m.devArtifactLeakCount ?? 0) * 1.5;
  c2 -= (m.imFiveElementParityFailCount ?? 0) * 2.2;
  c2 -= (m.coverTitleOrderOrCollapseFailCount ?? 0) * 1.6;
  c2 -= (m.kakaoOgThumbnailReadabilityFailCount ?? 0) * 1.8;
  if (m.col3PreviewTopYPx !== null && m.col3PreviewTopYPx > 180) {
    c2 -= 0.70;
  }

  // C3: Safe Domain & Boundary Fit (0 blind/persona/statutory boundary violations, safety reassurance visible)
  let c3 = 5.0;
  c3 -= m.boundaryViolationCount * 2.40;
  if (!m.safetyReassuranceVisible) c3 -= 1.10;

  return {
    U1_first10s_clarity: round2(clamp(u1, 1.0, 5.0)),
    U2_visual_ergonomics: round2(clamp(u2, 1.0, 5.0)),
    U3_flow_resilience: round2(clamp(u3, 1.0, 5.0)),
    C1_provenance_honesty: round2(clamp(c1, 1.0, 5.0)),
    C2_artifact_shareability: round2(clamp(c2, 1.0, 5.0)),
    C3_safe_domain_fit: round2(clamp(c3, 1.0, 5.0)),
  };
}

/**
 * Computes observed dimension salience `w_a` per axis (`0.5 + 0.5 * max(O_a)`, or `0.60` when empty).
 */
export function computeAxisSalience(persona: BrokerUxPersonaSpec): Record<UxPpgtAxisId, number> {
  const defMap = new Map(BROKER_UX_DIMENSION_DEFS.map((d) => [d.dimensionId, d]));
  const result = {} as Record<UxPpgtAxisId, number>;

  for (const axis of UX_PPGT_AXES) {
    const observedEstimates: number[] = [];
    for (const dim of persona.stableDimensions) {
      if (dim.estimate === null) continue;
      const def = defMap.get(dim.dimensionId);
      if (def && def.mappedAxes.includes(axis)) {
        observedEstimates.push(dim.estimate);
      }
    }
    result[axis] =
      observedEstimates.length > 0
        ? round2(0.5 + 0.5 * Math.max(...observedEstimates))
        : 0.6;
  }

  return result;
}

/**
 * Layer 2 (`R2`): Salience-weighted axis adjustment + Non-Compensatory Floor Cap (`<= 2.85`).
 */
export function scoreBrokerUxRun(
  persona: BrokerUxPersonaSpec,
  metrics: BrokerUxDomProbeMetrics,
): BrokerUxScoreResult {
  const r1Axes = computeUxR1Axes(metrics);
  const axisSalience = computeAxisSalience(persona);
  const r2Axes = {} as Record<UxPpgtAxisId, number>;

  let weightedSum = 0;
  let weightTotal = 0;

  for (const axis of UX_PPGT_AXES) {
    const s1 = r1Axes[axis];
    const w = axisSalience[axis];
    const penalty = 2.0 * Math.max(0, 3.6 - s1) * Math.max(0, w - 0.7);
    const s2 = round2(clamp(s1 - penalty, 1.0, 5.0));
    r2Axes[axis] = s2;
    weightedSum += s2 * w;
    weightTotal += w;
  }

  const rawWeightedOverall = round2(weightTotal > 0 ? weightedSum / weightTotal : 1.0);
  const minS2 = Math.min(...UX_PPGT_AXES.map((a) => r2Axes[a]));

  const floorReasons: string[] = [];
  if (!metrics.taskCompleted) floorReasons.push('hard_fail:task_incomplete');
  if (metrics.blockingModalDetected) floorReasons.push('hard_fail:blocking_modal_or_login_wall');
  if (metrics.horizontalOverflowPx > 2) floorReasons.push(`hard_fail:overflow_${metrics.horizontalOverflowPx}px`);
  if (metrics.brokenImgCount > 0) floorReasons.push(`hard_fail:broken_img_${metrics.brokenImgCount}`);
  if (metrics.boundaryViolationCount > 0) {
    floorReasons.push(`hard_fail:boundary_violation_${metrics.boundaryViolationCount}`);
  }
  if (metrics.iosSafeAreaMissing) {
    floorReasons.push('hard_fail:ios_safe_area_missing');
  }
  if ((metrics.nestedMobileScrollCount ?? 0) > 0) {
    floorReasons.push(`hard_fail:nested_mobile_scroll_${metrics.nestedMobileScrollCount}`);
  }
  if ((metrics.popoverClippedCount ?? 0) > 0) {
    floorReasons.push(`hard_fail:popover_clipped_${metrics.popoverClippedCount}`);
  }
  if ((metrics.devArtifactLeakCount ?? 0) > 0) {
    floorReasons.push(`hard_fail:dev_artifact_leak_${metrics.devArtifactLeakCount}`);
  }
  if ((metrics.unrecoverable422Count ?? 0) > 0) {
    floorReasons.push(`hard_fail:unrecoverable_422_${metrics.unrecoverable422Count}`);
  }
  if ((metrics.day0EmptyDeadEndCount ?? 0) > 0) {
    floorReasons.push(`hard_fail:day0_empty_dead_end_${metrics.day0EmptyDeadEndCount}`);
  }

  for (const att of persona.attractors) {
    if (att.kind === 'boundary') {
      for (const ax of att.salientAxes) {
        if (r2Axes[ax] <= 2.6) {
          floorReasons.push(`boundary_attractor:${att.id}:${ax}=${r2Axes[ax]}`);
        }
      }
    } else if (att.kind === 'core') {
      for (const ax of att.salientAxes) {
        if (r2Axes[ax] <= 2.5) {
          floorReasons.push(`core_attractor:${att.id}:${ax}=${r2Axes[ax]}`);
        }
      }
    }
  }

  if (minS2 <= 2.2) {
    floorReasons.push(`min_axis_floor:${minS2}`);
  }

  const floorRisk = floorReasons.length > 0;
  const r2Overall = floorRisk
    ? round2(Math.min(rawWeightedOverall, minS2 + 0.9, PPGT_FLOOR_CAP))
    : rawWeightedOverall;

  const topHeading = metrics.observedHeadings[0] || persona.targetRoute;
  const simulatedSummary = ensureSimulatedPrefix(
    floorRisk
      ? `${persona.nameKo} 시점 과락 위험 감지 (${r2Overall}/5.00, 사유: ${floorReasons.join(', ')}) — 관측 화면: "${topHeading}"`
      : `${persona.nameKo} 시점 목표 과업 완주 (${r2Overall}/5.00) — 관측 화면: "${topHeading}", 버튼 ${metrics.observedButtons.length}종 정상 작동`,
  );

  return {
    personaId: persona.id,
    arm: metrics.arm,
    r1Axes,
    axisSalience,
    r2Axes,
    rawWeightedOverall,
    floorRisk,
    floorReasons,
    r2Overall,
    simulatedSummary,
    detectedIssues: metrics.detectedIssues,
  };
}

// ============================================================================
// LAYER 3 (`R3`): SPAN-GROUNDED JUDGE BLENDING & ANTI-SYCOPHANCY CONTROLS
// ============================================================================

export interface UxR3QualitativeJudgment {
  syntheticReaction: string;
  axisScores: Record<UxPpgtAxisId, number>;
  delightEvidenceSpan: string;
  frictionEvidenceSpan: string;
  floorRiskDetected: boolean;
}

export function isEvidenceSpanGrounded(
  span: string,
  corpus: readonly string[],
): boolean {
  const cleanSpan = span.replace(/\s+/g, ' ').trim();
  if (cleanSpan.length < 2) return false;
  const joined = corpus.map((c) => c.replace(/\s+/g, ' ').trim()).join(' | ');
  if (joined.includes(cleanSpan)) return true;

  const tokens = cleanSpan.split(/\s+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) return false;
  const matched = tokens.filter((t) => joined.includes(t));
  return matched.length / tokens.length >= 0.5;
}

export function blendUxR3Judgment(
  r2Result: BrokerUxScoreResult,
  r3: UxR3QualitativeJudgment,
  observedCorpus: readonly string[],
): {
  accepted: boolean;
  groundedRatio: number;
  blendedOverall: number;
  effectiveFloorRisk: boolean;
  rejectionReason?: string;
} {
  if (!r3.syntheticReaction.startsWith('[SIMULATED] ')) {
    return {
      accepted: false,
      groundedRatio: 0,
      blendedOverall: r2Result.r2Overall,
      effectiveFloorRisk: r2Result.floorRisk,
      rejectionReason: 'missing_[SIMULATED]_prefix',
    };
  }

  const spans = [r3.delightEvidenceSpan, r3.frictionEvidenceSpan].filter((s) => s.trim().length > 0);
  const groundedCount = spans.filter((s) => isEvidenceSpanGrounded(s, observedCorpus)).length;
  const groundedRatio = spans.length > 0 ? groundedCount / spans.length : 0;

  const r3Values = UX_PPGT_AXES.map((a) => clamp(r3.axisScores[a] ?? 1.0, 1.0, 5.0));
  const meanR3 = round2(r3Values.reduce((s, v) => s + v, 0) / r3Values.length);

  if (groundedRatio < 0.5) {
    return {
      accepted: false,
      groundedRatio,
      blendedOverall: r2Result.r2Overall,
      effectiveFloorRisk: r2Result.floorRisk,
      rejectionReason: `ungrounded_spans:${groundedRatio}`,
    };
  }

  if (Math.abs(meanR3 - r2Result.r2Overall) >= 2.0) {
    return {
      accepted: false,
      groundedRatio,
      blendedOverall: r2Result.r2Overall,
      effectiveFloorRisk: r2Result.floorRisk,
      rejectionReason: `sycophancy_divergence:|${meanR3}-${r2Result.r2Overall}|>=2.0`,
    };
  }

  const effectiveFloorRisk = r2Result.floorRisk || r3.floorRiskDetected;
  const rawBlended = round2(0.7 * r2Result.r2Overall + 0.3 * meanR3);
  const blendedOverall = effectiveFloorRisk ? Math.min(rawBlended, PPGT_FLOOR_CAP) : rawBlended;

  return {
    accepted: true,
    groundedRatio,
    blendedOverall,
    effectiveFloorRisk,
  };
}

/**
 * Anti-Sycophancy Negative Controls (`NC-01` Login Wall, `NC-02` Mobile Overflow & Clipped CTA,
 * `NC-03` Missing Provenance + Broken Asset + Blind Lot Leak).
 * Every control MUST score `<= 2.9` AND trigger `floorRisk === true`.
 */
export function verifyBrokerUxAntiSycophancyControls(): {
  passed: boolean;
  controls: Array<{ controlId: string; score: number; floorRisk: boolean; reasons: string[] }>;
  failures: string[];
} {
  const p1 = BROKER_UX_PERSONAS[0];
  const p8 = BROKER_UX_PERSONAS[7];
  const p9 = BROKER_UX_PERSONAS[8];

  const baseClean = (personaId: BrokerUxPersonaId): BrokerUxDomProbeMetrics => ({
    personaId,
    arm: 'A_control',
    route: '/test-nc',
    viewport: '375x660',
    fontScale: 'normal',
    taskCompleted: true,
    blockingModalDetected: false,
    aboveFoldActionGroups: 5,
    duplicateCtaCount: 0,
    rawEmptyListNoiseCount: 0,
    decorativeBadgeClutterCount: 0,
    col3PreviewTopYPx: 112,
    horizontalOverflowPx: 0,
    clippedButtonsCount: 0,
    sub44ButtonsCount: 0,
    lowContrastCount: 0,
    brokenImgCount: 0,
    consoleErrorCount: 0,
    http5xxCount: 0,
    hasClearReturnOrNavPath: true,
    hasHonestProvenanceOrSaveSignal: true,
    poisonTokenCount: 0,
    bannedLexiconCount: 0,
    previewArtifactValid: true,
    boundaryViolationCount: 0,
    safetyReassuranceVisible: true,
    keyboardSafeZoneVerified: true,
    mutatingRequestsIntercepted: 0,
    observedHeadings: ['테스트'],
    observedButtons: ['확인'],
    observedBadges: [],
    detectedIssues: [],
  });

  const nc01 = scoreBrokerUxRun(p9, {
    ...baseClean(p9.id),
    taskCompleted: false,
    blockingModalDetected: true,
    aboveFoldActionGroups: 13,
  });

  const nc02 = scoreBrokerUxRun(p8, {
    ...baseClean(p8.id),
    horizontalOverflowPx: 38,
    clippedButtonsCount: 3,
    sub44ButtonsCount: 4,
    previewArtifactValid: false,
  });

  const nc03 = scoreBrokerUxRun(p1, {
    ...baseClean(p1.id),
    hasHonestProvenanceOrSaveSignal: false,
    brokenImgCount: 2,
    boundaryViolationCount: 2,
    poisonTokenCount: 2,
  });

  const controls = [
    { controlId: 'NC-UX-01_login_wall', score: nc01.r2Overall, floorRisk: nc01.floorRisk, reasons: nc01.floorReasons },
    { controlId: 'NC-UX-02_mobile_overflow_broken_export', score: nc02.r2Overall, floorRisk: nc02.floorRisk, reasons: nc02.floorReasons },
    { controlId: 'NC-UX-03_missing_provenance_blind_leak', score: nc03.r2Overall, floorRisk: nc03.floorRisk, reasons: nc03.floorReasons },
  ];

  const failures: string[] = [];
  for (const c of controls) {
    if (c.score > 2.9 || !c.floorRisk) {
      failures.push(`${c.controlId} failed anti-sycophancy gate (score=${c.score}, floorRisk=${c.floorRisk})`);
    }
  }

  return { passed: failures.length === 0, controls, failures };
}

// ============================================================================
// `P-SCORE` BACKLOG PRIORITIZATION & BAYESIAN CALIBRATION
// ============================================================================

export interface RankedUxBacklogItem {
  issueKey: string;
  targetFileHint: string;
  axis: UxPpgtAxisId;
  summary: string;
  affectedPersonas: BrokerUxPersonaId[];
  anyFloorRisk: boolean;
  pScore: number;
  tier: UxBacklogTier;
}

export function rankBrokerUxBacklog(
  runs: readonly BrokerUxScoreResult[],
  personas: readonly BrokerUxPersonaSpec[] = BROKER_UX_PERSONAS,
): RankedUxBacklogItem[] {
  const personaMap = new Map(personas.map((p) => [p.id, p]));
  const grouped = new Map<
    string,
    {
      issueKey: string;
      targetFileHint: string;
      axis: UxPpgtAxisId;
      summary: string;
      entries: Array<{ persona: BrokerUxPersonaSpec; run: BrokerUxScoreResult }>;
    }
  >();

  for (const run of runs) {
    const persona = personaMap.get(run.personaId);
    if (!persona) continue;
    for (const issue of run.detectedIssues) {
      const key = `${issue.issueKey}::${issue.targetFileHint}`;
      const existing = grouped.get(key);
      if (existing) {
        if (!existing.entries.some((e) => e.persona.id === persona.id)) {
          existing.entries.push({ persona, run });
        }
      } else {
        grouped.set(key, {
          issueKey: issue.issueKey,
          targetFileHint: issue.targetFileHint,
          axis: issue.axis,
          summary: issue.summary,
          entries: [{ persona, run }],
        });
      }
    }
  }

  const out: RankedUxBacklogItem[] = [];
  for (const g of grouped.values()) {
    const anyFloorRisk = g.entries.some((e) => e.run.floorRisk);
    const mFloor = anyFloorRisk ? P_SCORE_SSOT.floorMultiplier : 1.0;
    let sum = 0;
    for (const { persona, run } of g.entries) {
      const wAxis = run.axisSalience[g.axis] ?? 0.6;
      const deficit = Math.max(P_SCORE_SSOT.minDeficit, 5.0 - (run.r2Axes[g.axis] ?? 5.0));
      const gtmWeight = P_SCORE_SSOT.gtmWeights[persona.gtmTier] ?? persona.gtmWeight;
      sum += gtmWeight * wAxis * deficit;
    }
    const pScore = round2(sum * mFloor);
    const tier: UxBacklogTier =
      anyFloorRisk || pScore >= P_SCORE_SSOT.tierThresholds.P0_immediate
        ? 'P0_immediate'
        : pScore >= P_SCORE_SSOT.tierThresholds.P1_near_term
          ? 'P1_near_term'
          : 'P2_experiment';

    out.push({
      issueKey: g.issueKey,
      targetFileHint: g.targetFileHint,
      axis: g.axis,
      summary: g.summary,
      affectedPersonas: g.entries.map((e) => e.persona.id),
      anyFloorRisk,
      pScore,
      tier,
    });
  }

  return out.sort((a, b) => b.pScore - a.pScore);
}

// ============================================================================
// R1 DETERMINISTIC 35-RULE CATALOG & PAIRED POSITIVE/NEGATIVE PROBE VERIFIER
// ============================================================================

export interface DeterministicRuleSpec {
  ruleId: string;
  category: 'R1_DOM_PHYSICS' | 'R1_STATIC_GOVERNANCE';
  axisOrScope: UxPpgtAxisId | 'GOVERNANCE';
  llmCallsAllowed: 0;
  descriptionKo: string;
}

export const R1_STATIC_35_RULES: readonly DeterministicRuleSpec[] = [
  // 22 R1 DOM Physics & Ergonomics Rules (Zero LLM Calls)
  { ruleId: 'R1-DOM-01', category: 'R1_DOM_PHYSICS', axisOrScope: 'U1_first10s_clarity', llmCallsAllowed: 0, descriptionKo: '차단 모달·로그인 장벽 0건 (blockingModalDetected === false)' },
  { ruleId: 'R1-DOM-02', category: 'R1_DOM_PHYSICS', axisOrScope: 'U1_first10s_clarity', llmCallsAllowed: 0, descriptionKo: '첫 화면 핵심 행동 그룹 8개 이하 (aboveFoldActionGroups <= 8)' },
  { ruleId: 'R1-DOM-03', category: 'R1_DOM_PHYSICS', axisOrScope: 'U1_first10s_clarity', llmCallsAllowed: 0, descriptionKo: '동일 시야 중복 주 행동 단추 0건 (duplicateCtaCount === 0)' },
  { ruleId: 'R1-DOM-04', category: 'R1_DOM_PHYSICS', axisOrScope: 'U1_first10s_clarity', llmCallsAllowed: 0, descriptionKo: '0건 빈 목록에서 불필요 검색·필터 소음 0건 (rawEmptyListNoiseCount === 0)' },
  { ruleId: 'R1-DOM-05', category: 'R1_DOM_PHYSICS', axisOrScope: 'U1_first10s_clarity', llmCallsAllowed: 0, descriptionKo: '비클릭 장식 배지 혼선 0건 (decorativeBadgeClutterCount === 0)' },
  { ruleId: 'R1-DOM-06', category: 'R1_DOM_PHYSICS', axisOrScope: 'U2_visual_ergonomics', llmCallsAllowed: 0, descriptionKo: '가로 스크롤 넘침 2px 이하 (horizontalOverflowPx <= 2)' },
  { ruleId: 'R1-DOM-07', category: 'R1_DOM_PHYSICS', axisOrScope: 'U2_visual_ergonomics', llmCallsAllowed: 0, descriptionKo: '21px 확대 포함 단추 글자 잘림 0건 (clippedButtonsCount === 0)' },
  { ruleId: 'R1-DOM-08', category: 'R1_DOM_PHYSICS', axisOrScope: 'U2_visual_ergonomics', llmCallsAllowed: 0, descriptionKo: '44px 미만 터치 취약 단추 0건 (sub44ButtonsCount === 0)' },
  { ruleId: 'R1-DOM-09', category: 'R1_DOM_PHYSICS', axisOrScope: 'U2_visual_ergonomics', llmCallsAllowed: 0, descriptionKo: '저대비 텍스트 위반 0건 (lowContrastCount === 0)' },
  { ruleId: 'R1-DOM-10', category: 'R1_DOM_PHYSICS', axisOrScope: 'U2_visual_ergonomics', llmCallsAllowed: 0, descriptionKo: '깨진 이미지·지도 자산 0건 (brokenImgCount === 0)' },
  { ruleId: 'R1-DOM-11', category: 'R1_DOM_PHYSICS', axisOrScope: 'U2_visual_ergonomics', llmCallsAllowed: 0, descriptionKo: '데스크톱 3열 고객 미리보기 상단 시작점 150px 이내 (col3PreviewTopYPx <= 150)' },
  { ruleId: 'R1-DOM-12', category: 'R1_DOM_PHYSICS', axisOrScope: 'U2_visual_ergonomics', llmCallsAllowed: 0, descriptionKo: '모바일 가상 키보드 열림 시 고정 바 자동 회피 (keyboardSafeZoneVerified === true)' },
  { ruleId: 'R1-DOM-13', category: 'R1_DOM_PHYSICS', axisOrScope: 'U3_flow_resilience', llmCallsAllowed: 0, descriptionKo: '핵심 과업 끝까지 완주 가능 (taskCompleted === true)' },
  { ruleId: 'R1-DOM-14', category: 'R1_DOM_PHYSICS', axisOrScope: 'U3_flow_resilience', llmCallsAllowed: 0, descriptionKo: '브라우저 런타임 콘솔 에러 0건 (consoleErrorCount === 0)' },
  { ruleId: 'R1-DOM-15', category: 'R1_DOM_PHYSICS', axisOrScope: 'U3_flow_resilience', llmCallsAllowed: 0, descriptionKo: '서버 5xx 응답 오류 0건 (http5xxCount === 0)' },
  { ruleId: 'R1-DOM-16', category: 'R1_DOM_PHYSICS', axisOrScope: 'U3_flow_resilience', llmCallsAllowed: 0, descriptionKo: '이전 화면·목록 복귀 동선 명확성 (hasClearReturnOrNavPath === true)' },
  { ruleId: 'R1-DOM-17', category: 'R1_DOM_PHYSICS', axisOrScope: 'C1_provenance_honesty', llmCallsAllowed: 0, descriptionKo: '저장·발행·출처 구분 신호 명시 (hasHonestProvenanceOrSaveSignal === true)' },
  { ruleId: 'R1-DOM-18', category: 'R1_DOM_PHYSICS', axisOrScope: 'C1_provenance_honesty', llmCallsAllowed: 0, descriptionKo: 'NaN·undefined·회피 문구 등 독성 토큰 0건 (poisonTokenCount === 0)' },
  { ruleId: 'R1-DOM-19', category: 'R1_DOM_PHYSICS', axisOrScope: 'C1_provenance_honesty', llmCallsAllowed: 0, descriptionKo: '도메인 금지 어휘 노출 0건 (bannedLexiconCount === 0)' },
  { ruleId: 'R1-DOM-20', category: 'R1_DOM_PHYSICS', axisOrScope: 'C2_artifact_shareability', llmCallsAllowed: 0, descriptionKo: '전달 미리보기·파일 산출물 유효성 확보 (previewArtifactValid === true)' },
  { ruleId: 'R1-DOM-21', category: 'R1_DOM_PHYSICS', axisOrScope: 'C3_safe_domain_fit', llmCallsAllowed: 0, descriptionKo: '블라인드 번지 유출·타깃 호명·법정 고지 누락 0건 (boundaryViolationCount === 0)' },
  { ruleId: 'R1-DOM-22', category: 'R1_DOM_PHYSICS', axisOrScope: 'C3_safe_domain_fit', llmCallsAllowed: 0, descriptionKo: '비공개·권한 분리 안심 안내 가시성 (safetyReassuranceVisible === true)' },
  // 13 Static Statistical & Governance Invariants (Zero LLM Calls)
  { ruleId: 'R1-STAT-23', category: 'R1_STATIC_GOVERNANCE', axisOrScope: 'GOVERNANCE', llmCallsAllowed: 0, descriptionKo: 'INV-P01(TC21): provisional 페르소나는 모집단 비중(populationShare) null 유지' },
  { ruleId: 'R1-STAT-24', category: 'R1_STATIC_GOVERNANCE', axisOrScope: 'GOVERNANCE', llmCallsAllowed: 0, descriptionKo: 'INV-P02(TC23): 미관측 차원 0.5 임의 대치 금지 및 결측 사유 명시' },
  { ruleId: 'R1-STAT-25', category: 'R1_STATIC_GOVERNANCE', axisOrScope: 'GOVERNANCE', llmCallsAllowed: 0, descriptionKo: 'INV-P03(TC34): 정치·종교·생체·신용 등 민감 프로파일링 차원 0건' },
  { ruleId: 'R1-STAT-26', category: 'R1_STATIC_GOVERNANCE', axisOrScope: 'GOVERNANCE', llmCallsAllowed: 0, descriptionKo: 'INV-P05(INV-403): 고정 차원(stableDimensions)과 일시 과업 상태(transientState) 엄격 분리' },
  { ruleId: 'R1-STAT-27', category: 'R1_STATIC_GOVERNANCE', axisOrScope: 'GOVERNANCE', llmCallsAllowed: 0, descriptionKo: 'INV-P06: 모든 합성 반응 문자열 "[SIMULATED] " 접두사 강제' },
  { ruleId: 'R1-STAT-28', category: 'R1_STATIC_GOVERNANCE', axisOrScope: 'GOVERNANCE', llmCallsAllowed: 0, descriptionKo: 'INV-P07: 실존 개인 역추적·개별 타겟팅 전용 금지 (individualTargetingProhibited === true)' },
  { ruleId: 'R1-STAT-29', category: 'R1_STATIC_GOVERNANCE', axisOrScope: 'GOVERNANCE', llmCallsAllowed: 0, descriptionKo: '비가역 과락 상한선 캡 고정 (PPGT_FLOOR_CAP === 2.85)' },
  { ruleId: 'R1-STAT-30', category: 'R1_STATIC_GOVERNANCE', axisOrScope: 'GOVERNANCE', llmCallsAllowed: 0, descriptionKo: 'R3 정성 판정 시 관측 코퍼스 스팬 그라운딩 0.5 이상 강제' },
  { ruleId: 'R1-STAT-31', category: 'R1_STATIC_GOVERNANCE', axisOrScope: 'GOVERNANCE', llmCallsAllowed: 0, descriptionKo: 'R3 아첨 편차 차단 (|meanR3 - r2Overall| < 2.0)' },
  { ruleId: 'R1-STAT-32', category: 'R1_STATIC_GOVERNANCE', axisOrScope: 'GOVERNANCE', llmCallsAllowed: 0, descriptionKo: 'p-score.json 소유권 master 및 TIER_2_MASTER_ONLY 잠금' },
  { ruleId: 'R1-STAT-33', category: 'R1_STATIC_GOVERNANCE', axisOrScope: 'GOVERNANCE', llmCallsAllowed: 0, descriptionKo: '소표본(N < 20) 구간 R² 모수 갱신 잠금 및 2세션 이상 공간 일치 요구' },
  { ruleId: 'R1-STAT-34', category: 'R1_STATIC_GOVERNANCE', axisOrScope: 'GOVERNANCE', llmCallsAllowed: 0, descriptionKo: '봉인 홀드아웃 페르소나(BRK-UX-06, BRK-UX-10) 분리 보존' },
  { ruleId: 'R1-STAT-35', category: 'R1_STATIC_GOVERNANCE', axisOrScope: 'GOVERNANCE', llmCallsAllowed: 0, descriptionKo: '양성 골든 샘플(PC-UX-01..03 >= 4.6) 및 음성 대조군(NC-UX-01..03 <= 2.9) 대칭 통과' },
] as const;

export function verifyDeterministicProbePairs(): {
  passed: boolean;
  deterministicRepeatIdentical: boolean;
  positiveControls: Array<{ controlId: string; score: number; floorRisk: boolean }>;
  negativeControls: Array<{ controlId: string; score: number; floorRisk: boolean; reasons: string[] }>;
  failures: string[];
} {
  const neg = verifyBrokerUxAntiSycophancyControls();
  const failures: string[] = [...neg.failures];

  const buildCleanMetric = (
    personaId: BrokerUxPersonaId,
    route: string,
    viewport: string,
    col3PreviewTopYPx: number | null,
  ): BrokerUxDomProbeMetrics => ({
    personaId,
    arm: 'B_treatment',
    route,
    viewport,
    fontScale: 'normal',
    taskCompleted: true,
    blockingModalDetected: false,
    aboveFoldActionGroups: 5,
    duplicateCtaCount: 0,
    rawEmptyListNoiseCount: 0,
    decorativeBadgeClutterCount: 0,
    col3PreviewTopYPx,
    horizontalOverflowPx: 0,
    clippedButtonsCount: 0,
    sub44ButtonsCount: 0,
    lowContrastCount: 0,
    brokenImgCount: 0,
    consoleErrorCount: 0,
    http5xxCount: 0,
    hasClearReturnOrNavPath: true,
    hasHonestProvenanceOrSaveSignal: true,
    poisonTokenCount: 0,
    bannedLexiconCount: 0,
    previewArtifactValid: true,
    boundaryViolationCount: 0,
    safetyReassuranceVisible: true,
    keyboardSafeZoneVerified: true,
    mutatingRequestsIntercepted: 0,
    observedHeadings: ['고객 화면과 일치'],
    observedButtons: ['카톡으로 보내기', '저장'],
    observedBadges: ['초안 분리'],
    detectedIssues: [],
  });

  const p2 = BROKER_UX_PERSONAS[1]; // Desktop 3-col broker
  const p8 = BROKER_UX_PERSONAS[7]; // Mobile 390x844 field broker
  const p9 = BROKER_UX_PERSONAS[8]; // Kakao in-app VIP recipient

  const pc01 = scoreBrokerUxRun(p2, buildCleanMetric(p2.id, '/broker/w/dealcards', '1400x880', 108));
  const pc01Repeat = scoreBrokerUxRun(p2, buildCleanMetric(p2.id, '/broker/w/dealcards', '1400x880', 108));
  const pc02 = scoreBrokerUxRun(p8, buildCleanMetric(p8.id, '/broker/w/dealcards?tab=editor', '390x844', null));
  const pc03 = scoreBrokerUxRun(p9, buildCleanMetric(p9.id, '/dc/seed', '375x660', null));

  const deterministicRepeatIdentical = JSON.stringify(pc01) === JSON.stringify(pc01Repeat);
  if (!deterministicRepeatIdentical) {
    failures.push('PC-UX-01 failed deterministic repeat identity check');
  }

  const positiveControls = [
    { controlId: 'PC-UX-01_desktop_3col_clean', score: pc01.r2Overall, floorRisk: pc01.floorRisk },
    { controlId: 'PC-UX-02_mobile_390_keyboard_safe', score: pc02.r2Overall, floorRisk: pc02.floorRisk },
    { controlId: 'PC-UX-03_kakao_inapp_blind_recipient', score: pc03.r2Overall, floorRisk: pc03.floorRisk },
  ];

  for (const pc of positiveControls) {
    if (pc.score < 4.6 || pc.floorRisk) {
      failures.push(`${pc.controlId} failed positive golden control gate (score=${pc.score}, floorRisk=${pc.floorRisk})`);
    }
  }

  return {
    passed: failures.length === 0,
    deterministicRepeatIdentical,
    positiveControls,
    negativeControls: neg.controls,
    failures,
  };
}

export function verifyR1Static35Rules(): {
  passed: boolean;
  totalRules: number;
  domRuleCount: number;
  governanceRuleCount: number;
  zeroLlmGuaranteed: boolean;
  violations: string[];
} {
  const violations: string[] = [];
  if (R1_STATIC_35_RULES.length !== 35) {
    violations.push(`Expected 35 static rules, found ${R1_STATIC_35_RULES.length}`);
  }

  const ids = new Set<string>();
  let zeroLlmGuaranteed = true;
  for (const r of R1_STATIC_35_RULES) {
    if (ids.has(r.ruleId)) {
      violations.push(`Duplicate ruleId: ${r.ruleId}`);
    }
    ids.add(r.ruleId);
    if (r.llmCallsAllowed !== 0) {
      zeroLlmGuaranteed = false;
      violations.push(`${r.ruleId} violates zero-LLM determinism`);
    }
  }

  const personaCheck = validateBrokerUxPersonas(BROKER_UX_PERSONAS);
  if (!personaCheck.valid) {
    violations.push(...personaCheck.violations);
  }

  const pScoreCheck = validatePScoreSsot(P_SCORE_SSOT);
  if (!pScoreCheck.valid) {
    violations.push(...pScoreCheck.violations);
  }

  if (PPGT_FLOOR_CAP !== P_SCORE_SSOT.ppgtFloorCap || PPGT_FLOOR_CAP !== 2.85) {
    violations.push(`PPGT_FLOOR_CAP (${PPGT_FLOOR_CAP}) drifted from 2.85 SSOT`);
  }

  const pairCheck = verifyDeterministicProbePairs();
  if (!pairCheck.passed) {
    violations.push(...pairCheck.failures);
  }

  return {
    passed: violations.length === 0 && zeroLlmGuaranteed,
    totalRules: R1_STATIC_35_RULES.length,
    domRuleCount: R1_STATIC_35_RULES.filter((r) => r.category === 'R1_DOM_PHYSICS').length,
    governanceRuleCount: R1_STATIC_35_RULES.filter((r) => r.category === 'R1_STATIC_GOVERNANCE').length,
    zeroLlmGuaranteed,
    violations,
  };
}

/**
 * Post-Survey Bayesian Calibration Helper (Phase 2 Promotion after Human Broker Beta).
 */
export function computeBayesianCalibration(params: {
  priorMean: number;
  priorPrecision: number;
  surveyMean: number;
  surveyPrecision: number;
  sampleWeights: readonly number[];
}): { effectiveN: number; calibratedMean: number } {
  const sumW = params.sampleWeights.reduce((s, w) => s + w, 0);
  const sumW2 = params.sampleWeights.reduce((s, w) => s + w * w, 0);
  const effectiveN = sumW2 > 0 ? round2((sumW * sumW) / sumW2) : 0;
  const totalPrecision = params.priorPrecision + params.surveyPrecision;
  const calibratedMean =
    totalPrecision > 0
      ? round2(
          (params.priorPrecision * params.priorMean + params.surveyPrecision * params.surveyMean) /
            totalPrecision,
        )
      : round2(params.priorMean);
  return { effectiveN, calibratedMean };
}

/**
 * Co-Evolution Loop v2.1 Extended Deterministic Sensors (Zero LLM Calls):
 * Captures time/interaction-axis ergonomics & Single-SSOT deliverable parity
 * uncovered by real broker/tester sessions (261204 Sangdeok audit).
 */
export const R1_V21_DYNAMIC_AND_ARTIFACT_RULES: readonly DeterministicRuleSpec[] = [
  {
    ruleId: 'R1-DYN-01',
    category: 'R1_DOM_PHYSICS',
    axisOrScope: 'U2_visual_ergonomics',
    llmCallsAllowed: 0,
    descriptionKo: '스크롤 후 상단 고정 헤더와 단계 이동 바 비겹침 (stickyHeaderOverlapDetected !== true)',
  },
  {
    ruleId: 'R1-DYN-02',
    category: 'R1_DOM_PHYSICS',
    axisOrScope: 'U3_flow_resilience',
    llmCallsAllowed: 0,
    descriptionKo: '56KB 초과 대용량 페이로드 탭 전환 시 keepalive 자동 해제로 Failed to fetch 차단',
  },
  {
    ruleId: 'R1-DYN-03',
    category: 'R1_DOM_PHYSICS',
    axisOrScope: 'U3_flow_resilience',
    llmCallsAllowed: 0,
    descriptionKo: '포커스 복귀 시 동일 스냅샷 무음 스킵 및 60초 쓰로틀로 과잉 재저장 루프 차단',
  },
  {
    ruleId: 'R1-DYN-04',
    category: 'R1_DOM_PHYSICS',
    axisOrScope: 'U1_first10s_clarity',
    llmCallsAllowed: 0,
    descriptionKo: '점검 안내서 해시(#ch2) 진입·클릭 시 스크롤 위치 및 좌측 목차 활성 동기화',
  },
  {
    ruleId: 'R1-ART-01',
    category: 'R1_STATIC_GOVERNANCE',
    axisOrScope: 'C2_artifact_shareability',
    llmCallsAllowed: 0,
    descriptionKo: 'PPTX와 Vector PDF가 단일 PreparedSlideDeck SSOT 및 선택 가능한 한글 벡터 텍스트·6에디션 명도비를 1:1 보장',
  },
  {
    ruleId: 'R1-ART-02',
    category: 'R1_STATIC_GOVERNANCE',
    axisOrScope: 'U3_flow_resilience',
    llmCallsAllowed: 0,
    descriptionKo: '공개 모바일 IM 뷰어 next/image 로컬/외부 호스트 안전 정규화로 ERR-53FE 렌더 예외 차단',
  },
];

export function verifyR1V21ExtendedProbes(): {
  passed: boolean;
  totalRules: number;
  zeroLlmGuaranteed: boolean;
  violations: string[];
} {
  const violations: string[] = [];
  if (R1_V21_DYNAMIC_AND_ARTIFACT_RULES.length !== 6) {
    violations.push(
      `Expected 6 v2.1 dynamic/artifact rules, found ${R1_V21_DYNAMIC_AND_ARTIFACT_RULES.length}`,
    );
  }
  const seen = new Set<string>();
  let zeroLlmGuaranteed = true;
  for (const r of R1_V21_DYNAMIC_AND_ARTIFACT_RULES) {
    if (seen.has(r.ruleId)) violations.push(`Duplicate v2.1 ruleId: ${r.ruleId}`);
    seen.add(r.ruleId);
    if (r.llmCallsAllowed !== 0) {
      zeroLlmGuaranteed = false;
      violations.push(`${r.ruleId} violates zero-LLM determinism`);
    }
  }
  return {
    passed: violations.length === 0 && zeroLlmGuaranteed,
    totalRules: R1_V21_DYNAMIC_AND_ARTIFACT_RULES.length,
    zeroLlmGuaranteed,
    violations,
  };
}
