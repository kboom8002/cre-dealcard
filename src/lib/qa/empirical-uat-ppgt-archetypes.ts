/**
 * @file src/lib/qa/empirical-uat-ppgt-archetypes.ts
 * @description Empirical UAT-derived generalized parametric archetypes (`EMP-*`) and
 *   4 CRE field extension dimensions (`EMP_D06`..`EMP_D09`).
 *
 * Governance Invariants (Rule 84, INV-P01..P07, TC21/TC23/TC34):
 * - Strictly generalized, anonymous archetypes — zero real names, emails, phones, or lot addresses.
 * - Does NOT mutate existing `BROKER_UX_PERSONAS` (10), `BROKER_UX_DIMENSION_DEFS` (23), or `R1_STATIC_35_RULES` (35).
 * - Provisional status locks `populationShare: null` & `populationShareMetadata: null` (TC21).
 * - Unobserved dimensions use `estimate: null` + explicit `missingReason` (never 0.5 imputation, TC23).
 * - Enforces non-compensatory floor cap (`<= 2.85`) and `"[SIMULATED] "` prefix.
 */

import {
  PPGT_FLOOR_CAP,
  PROHIBITED_DIMENSION_PATTERN,
  UX_PPGT_AXES,
  computeUxR1Axes,
  ensureSimulatedPrefix,
  type BrokerUxDomProbeMetrics,
  type UxDetectedIssue,
  type UxGtmTier,
  type UxMissingReason,
  type UxPpgtAxisId,
} from "./broker-ux-ppgt-loop";
import { P_SCORE_SSOT } from "./p-score-ssot";

export type EmpiricalArchetypeId =
  | "EMP-QA-IOS"
  | "EMP-BRK-BYOD"
  | "EMP-DAY0-NEW"
  | "EMP-RCV-KAKAO";

export interface EmpiricalDimensionDef {
  dimensionId: string;
  labelKo: string;
  lowAnchorKo: string;
  highAnchorKo: string;
  mappedAxes: readonly UxPpgtAxisId[];
}

export const EMP_DOMAIN_EXTENSION_DIMS: readonly EmpiricalDimensionDef[] = [
  {
    dimensionId: "EMP_D06_ios_chrome_scroll_sensitivity",
    labelKo: "iOS 노치·반투명 비침·이중 스크롤·21px 잘림 민감도",
    lowAnchorKo: "표준 데스크톱 밀도에서도 스크롤·메뉴 조작 무리 없음",
    highAnchorKo: "390x844+아주크게에서 safe-area·불투명 크롬·팝오버 정렬이 깨지면 즉시 불신",
    mappedAxes: ["U2_visual_ergonomics"],
  },
  {
    dimensionId: "EMP_D07_dev_artifact_allergy",
    labelKo: "개발·검수용 표기(v11.5/테스트/중복 버튼) 거부감",
    lowAnchorKo: "내부 베타 문맥상 개발 표기를 용인",
    highAnchorKo: "개발자용 툴바·내부 ID·중복 CTA가 1건만 보여도 상용 완성도 실격 판정",
    mappedAxes: ["U1_first10s_clarity", "C1_provenance_honesty", "C2_artifact_shareability"],
  },
  {
    dimensionId: "EMP_D08_byod_partial_data_resilience",
    labelKo: "비정형 메모·부분 렌트롤·대장 면적 오차 자가 복구 요구도",
    lowAnchorKo: "수동으로 다른 화면을 왕복하며 정합을 맞출 의향 있음",
    highAnchorKo: "422 차단 시 현재 화면 원클릭 복구 버튼이 없으면 즉시 이탈",
    mappedAxes: ["U3_flow_resilience", "C1_provenance_honesty"],
  },
  {
    dimensionId: "EMP_D09_client_reputation_floor",
    labelKo: "고객 발송물 품격·블라인드·컴플라이언스 과락 민감도",
    lowAnchorKo: "내부 검토용 초안이라 경미한 표현 오류 수용",
    highAnchorKo: "번지 노출·수익률 오차·기계투 문구 1건으로 즉시 발송 불가 판정",
    mappedAxes: ["C2_artifact_shareability", "C3_safe_domain_fit"],
  },
] as const;

export interface EmpiricalDimensionEstimate {
  dimensionId: string;
  estimate: number | null;
  missingReason?: UxMissingReason;
}

export interface EmpiricalAttractorSpec {
  id: string;
  kind: "core" | "boundary";
  salientAxes: readonly UxPpgtAxisId[];
  summaryKo: string;
  steps7: readonly [string, string, string, string, string, string, string];
}

export interface EmpiricalUatArchetype {
  id: EmpiricalArchetypeId;
  nameKo: string;
  archetypeKo: string;
  status: "provisional";
  gtmTier: UxGtmTier;
  populationShare: null;
  populationShareMetadata: null;
  syntheticLabelRequired: true;
  individualTargetingProhibited: true;
  primaryViewport: string;
  targetRoute: string;
  stableDimensions: readonly EmpiricalDimensionEstimate[];
  transientState: {
    entryChannel: string;
    deviceClass: string;
    taskMode: string;
  };
  attractors: readonly [EmpiricalAttractorSpec, EmpiricalAttractorSpec];
}

export const EMP_UAT_ARCHETYPES: readonly EmpiricalUatArchetype[] = [
  {
    id: "EMP-QA-IOS",
    nameKo: "iOS 시니어·IA 엄격 검증형 아키타입",
    archetypeKo: "실제 iPhone 390x844 + 아주 크게 환경에서 크롬·스크롤·IA·무균실 기준을 엄격히 점검하는 기획/QA 원형",
    status: "provisional",
    gtmTier: "OPS_foundation",
    populationShare: null,
    populationShareMetadata: null,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    primaryViewport: "390x844",
    targetRoute: "/broker/w/newsletter?tab=list",
    stableDimensions: [
      { dimensionId: "EMP_D06_ios_chrome_scroll_sensitivity", estimate: 0.98 },
      { dimensionId: "EMP_D07_dev_artifact_allergy", estimate: 0.98 },
      { dimensionId: "EMP_D08_byod_partial_data_resilience", estimate: 0.72 },
      { dimensionId: "EMP_D09_client_reputation_floor", estimate: 0.9 },
    ],
    transientState: {
      entryChannel: "home_door_navigation",
      deviceClass: "ios_safari_xlarge",
      taskMode: "cross_space_qa_walkthrough",
    },
    attractors: [
      {
        id: "ATT-IOS-CORE",
        kind: "core",
        salientAxes: ["U2_visual_ergonomics", "U1_first10s_clarity"],
        summaryKo: "불투명 safe-area 크롬과 목록 우선 1->2->3 진입이 21px에서도 흔들리지 않으면 즉시 신뢰 상승",
        steps7: [
          "모바일 홈 진입",
          "노치·하단 바 비침 없음 확인",
          "보유 건수 확인 후 도어 탭",
          "저장된 목록 우선 노출 확인",
          "글자 크기 아주 크게 전환",
          "상단 라벨·팝오버 잘림 없음 확인",
          "단일 문서 스크롤로 끝까지 탐색",
        ],
      },
      {
        id: "ATT-IOS-BOUND",
        kind: "boundary",
        salientAxes: ["U2_visual_ergonomics", "C1_provenance_honesty"],
        summaryKo: "반투명 겹침·팝오버 좌측 잘림·개발자 토큰 1건이라도 발견 시 즉시 신뢰 중단",
        steps7: [
          "상단 바 스크롤 겹침 발생",
          "중첩 내부 스크롤 갇힘",
          "우측 팝오버 좌측 절단",
          "중복 버튼 의도 혼란",
          "개발 표기 노출 확인",
          "상용 완성도 실격 판정",
          "점검 중단 및 리포트 작성",
        ],
      },
    ],
  },
  {
    id: "EMP-BRK-BYOD",
    nameKo: "현업 실매물 투입·체면 최우선 중개 대표 아키타입",
    archetypeKo: "거친 카톡 메모와 부분 확인 렌트롤, 휴대폰 사진으로 실제 고객 발송 딜카드·IM을 작성하는 현업 중개 원형",
    status: "provisional",
    gtmTier: "P0_conversion",
    populationShare: null,
    populationShareMetadata: null,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    primaryViewport: "390x844",
    targetRoute: "/broker/w/dealcards",
    stableDimensions: [
      { dimensionId: "EMP_D06_ios_chrome_scroll_sensitivity", estimate: 0.78 },
      { dimensionId: "EMP_D07_dev_artifact_allergy", estimate: 0.9 },
      { dimensionId: "EMP_D08_byod_partial_data_resilience", estimate: 0.96 },
      { dimensionId: "EMP_D09_client_reputation_floor", estimate: 0.98 },
    ],
    transientState: {
      entryChannel: "broker_workspace_direct",
      deviceClass: "mobile_and_desktop_mixed",
      taskMode: "real_listing_memo_to_im_publish",
    },
    attractors: [
      {
        id: "ATT-BYOD-CORE",
        kind: "core",
        salientAxes: ["U3_flow_resilience", "C2_artifact_shareability"],
        summaryKo: "메모에서 딜카드·IM으로 두 번 입력 없이 이어지고 422 차단 시 원클릭 정합 복구되면 실무 정착",
        steps7: [
          "실매물 메모 붙여넣기",
          "블라인드 마스킹 자동 점검",
          "딜카드에서 IM 인계",
          "대장 면적 오차 1클릭 동기화",
          "빈 렌트롤 층 미확인 1클릭 전환",
          "HEIC 사진 변환 완료 확인",
          "본인 카톡 미리보기 최종 만족",
        ],
      },
      {
        id: "ATT-BYOD-BOUND",
        kind: "boundary",
        salientAxes: ["U3_flow_resilience", "C3_safe_domain_fit"],
        summaryKo: "422 막다른 길·번지 노출·수익률 오류·컴플라이언스 위험 문구 1건으로 즉시 발송 포기",
        steps7: [
          "발행 버튼 클릭",
          "설명 없는 422 차단 발생",
          "타 페이지 이동 요구로 흐름 단절",
          "부분 입력값 유실 불안",
          "고객 노출 번지/수치 불일치 의심",
          "내 이름으로 발송 불가 판단",
          "기존 PPT·수기 카톡으로 회귀",
        ],
      },
    ],
  },
  {
    id: "EMP-DAY0-NEW",
    nameKo: "10인 UAT 신규 빈 계정 중개인 아키타입",
    archetypeKo: "법정표시 0/5·매물 0건·뉴스 0건 상태로 처음 접속하는 외부 베타 중개인 원형",
    status: "provisional",
    gtmTier: "P0_conversion",
    populationShare: null,
    populationShareMetadata: null,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    primaryViewport: "390x844",
    targetRoute: "/broker",
    stableDimensions: [
      { dimensionId: "EMP_D06_ios_chrome_scroll_sensitivity", estimate: 0.85 },
      { dimensionId: "EMP_D07_dev_artifact_allergy", estimate: 0.92 },
      { dimensionId: "EMP_D08_byod_partial_data_resilience", estimate: 0.88 },
      { dimensionId: "EMP_D09_client_reputation_floor", estimate: null, missingReason: "not_observed" },
    ],
    transientState: {
      entryChannel: "beta_invite_link",
      deviceClass: "smartphone_unknown_os",
      taskMode: "day0_first_15min_onboarding",
    },
    attractors: [
      {
        id: "ATT-DAY0-CORE",
        kind: "core",
        salientAxes: ["U1_first10s_clarity", "U3_flow_resilience"],
        summaryKo: "빈 화면에서도 단일 행동 CTA와 인라인 30초 법정정보 입력으로 첫 15분 내 첫 발행을 완주",
        steps7: [
          "초대 링크로 첫 로그인",
          "빈 홈 단일 안내 확인",
          "첫 딜카드 메모 입력",
          "발행 시 인라인 법정정보 모달 오픈",
          "30초 입력 저장 후 자동 재발행",
          "첫 공개 링크 복사 성공",
          "다음 매물 투입 의향 확보",
        ],
      },
      {
        id: "ATT-DAY0-BOUND",
        kind: "boundary",
        salientAxes: ["U1_first10s_clarity", "U3_flow_resilience"],
        summaryKo: "빈 화면에서 무엇을 누를지 모호하거나 법정정보 입력을 위해 작업 화면 이탈을 강제받으면 3분 내 이탈",
        steps7: [
          "빈 목록 0건 화면 진입",
          "필터·검색 소음 노출",
          "첫 버튼 파악 실패",
          "우회 발행 시도 시 422 차단",
          "프로필 페이지 강제 이동",
          "돌아왔을 때 초안 상태 불명",
          "첫날 앱 종료 및 이탈",
        ],
      },
    ],
  },
  {
    id: "EMP-RCV-KAKAO",
    nameKo: "카톡 인앱 수신 5060 건물주·매수인 아키타입",
    archetypeKo: "중개인이 보낸 카톡 링크로 딜카드·웹 IM·부동산뉴스를 모바일 인앱에서 열람하는 의사결정자 원형",
    status: "provisional",
    gtmTier: "P0_viral",
    populationShare: null,
    populationShareMetadata: null,
    syntheticLabelRequired: true,
    individualTargetingProhibited: true,
    primaryViewport: "390x844",
    targetRoute: "/im-lite/bld-demo",
    stableDimensions: [
      { dimensionId: "EMP_D06_ios_chrome_scroll_sensitivity", estimate: 0.9 },
      { dimensionId: "EMP_D07_dev_artifact_allergy", estimate: 0.92 },
      { dimensionId: "EMP_D08_byod_partial_data_resilience", estimate: null, missingReason: "not_applicable_role" },
      { dimensionId: "EMP_D09_client_reputation_floor", estimate: 0.95 },
    ],
    transientState: {
      entryChannel: "kakao_inapp_webview",
      deviceClass: "ios_or_android_inapp",
      taskMode: "read_only_due_diligence_and_inquiry",
    },
    attractors: [
      {
        id: "ATT-RCV-CORE",
        kind: "core",
        salientAxes: ["C1_provenance_honesty", "C2_artifact_shareability"],
        summaryKo: "카톡 썸네일·출처·기준일·수치가 또렷하고 키보드에 안 가려지는 문의 시트로 즉시 회신 유도",
        steps7: [
          "카톡 채팅방 OG 카드 확인",
          "인앱 웹뷰 즉시 로딩",
          "핵심 가격·면적·수익률 확인",
          "출처·기준일·잠정치 구분 확인",
          "사진·지도 깨짐 없음 확인",
          "문의 버튼 터치",
          "키보드 안전 영역 내 연락처 제출",
        ],
      },
      {
        id: "ATT-RCV-BOUND",
        kind: "boundary",
        salientAxes: ["C1_provenance_honesty", "C2_artifact_shareability"],
        summaryKo: "출처 미표시·깨진 이미지·개발자 문구·과장 표현 발견 시 자료 신뢰도 즉시 하락",
        steps7: [
          "인앱 링크 열기",
          "개발자 테스트 문구 노출",
          "출처·기준일 미기재",
          "단위·수익률 불일치 의심",
          "문의 입력창 키보드 가림",
          "담당 중개인 신뢰 손상",
          "무회신 종료",
        ],
      },
    ],
  },
] as const;

const PII_PATTERN = /@hanmail\.|@naver\.com|@gmail\.com|010-\d{4}-\d{4}|서교석|이상덕|이상은|동교동\s*189-6/;

export function validateEmpiricalArchetypes(
  archetypes: readonly EmpiricalUatArchetype[] = EMP_UAT_ARCHETYPES,
): { valid: boolean; violations: string[] } {
  const violations: string[] = [];
  const allowedDims = new Set(EMP_DOMAIN_EXTENSION_DIMS.map((d) => d.dimensionId));

  for (const dim of EMP_DOMAIN_EXTENSION_DIMS) {
    if (PROHIBITED_DIMENSION_PATTERN.test(dim.dimensionId) || PROHIBITED_DIMENSION_PATTERN.test(dim.labelKo)) {
      violations.push(`TC34: prohibited dimension ${dim.dimensionId}`);
    }
  }

  for (const arch of archetypes) {
    const serialized = JSON.stringify(arch);
    if (PII_PATTERN.test(serialized)) {
      violations.push(`PII_DETECTED: ${arch.id} contains real name, email, phone, or lot address`);
    }
    if (arch.status === "provisional" && (arch.populationShare !== null || arch.populationShareMetadata !== null)) {
      violations.push(`TC21: ${arch.id} must keep populationShare and metadata null while provisional`);
    }
    if (!arch.syntheticLabelRequired || !arch.individualTargetingProhibited) {
      violations.push(`INV-P06/P07: ${arch.id} must require synthetic label and prohibit individual targeting`);
    }
    for (const dim of arch.stableDimensions) {
      if (!allowedDims.has(dim.dimensionId)) {
        violations.push(`UNKNOWN_DIM: ${arch.id} references ${dim.dimensionId}`);
      }
      if (dim.estimate === null && !dim.missingReason) {
        violations.push(`TC23: ${arch.id} null dimension ${dim.dimensionId} lacks missingReason`);
      }
      if (dim.estimate !== null && (dim.estimate < 0 || dim.estimate > 1)) {
        violations.push(`RANGE_ERR: ${arch.id} dimension ${dim.dimensionId} out of [0,1]`);
      }
    }
    const kinds = new Set(arch.attractors.map((a) => a.kind));
    if (!kinds.has("core") || !kinds.has("boundary")) {
      violations.push(`ATTRACTOR_PAIR: ${arch.id} requires both core and boundary attractors`);
    }
  }

  return { valid: violations.length === 0, violations };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export interface EmpiricalArchetypeScoreResult {
  archetypeId: EmpiricalArchetypeId;
  r1Axes: Record<UxPpgtAxisId, number>;
  r2Axes: Record<UxPpgtAxisId, number>;
  axisSalience: Record<UxPpgtAxisId, number>;
  rawWeightedOverall: number;
  floorRisk: boolean;
  floorReasons: string[];
  r2Overall: number;
  simulatedSummary: string;
}

export function scoreEmpiricalArchetypeRun(
  archetype: EmpiricalUatArchetype,
  metrics: BrokerUxDomProbeMetrics,
): EmpiricalArchetypeScoreResult {
  const r1Axes = computeUxR1Axes(metrics);
  const dimDefMap = new Map(EMP_DOMAIN_EXTENSION_DIMS.map((d) => [d.dimensionId, d]));
  const axisSalience = {} as Record<UxPpgtAxisId, number>;
  const r2Axes = {} as Record<UxPpgtAxisId, number>;

  let weightedSum = 0;
  let weightTotal = 0;
  for (const axis of UX_PPGT_AXES) {
    const vals: number[] = [];
    for (const d of archetype.stableDimensions) {
      if (d.estimate === null) continue;
      const def = dimDefMap.get(d.dimensionId);
      if (def && def.mappedAxes.includes(axis)) {
        vals.push(d.estimate);
      }
    }
    const w = vals.length > 0 ? round2(0.5 + 0.5 * Math.max(...vals)) : 0.65;
    axisSalience[axis] = w;
    const s1 = r1Axes[axis];
    const penalty = 2.0 * Math.max(0, 3.6 - s1) * Math.max(0, w - 0.7);
    const s2 = round2(clamp(s1 - penalty, 1.0, 5.0));
    r2Axes[axis] = s2;
    weightedSum += s2 * w;
    weightTotal += w;
  }

  const rawWeightedOverall = round2(weightTotal > 0 ? weightedSum / weightTotal : 1.0);
  const minS2 = Math.min(...UX_PPGT_AXES.map((a) => r2Axes[a]));
  const floorReasons: string[] = [];

  if (!metrics.taskCompleted) floorReasons.push("hard_fail:task_incomplete");
  if (metrics.horizontalOverflowPx > 2) floorReasons.push(`hard_fail:overflow_${metrics.horizontalOverflowPx}px`);
  if (metrics.boundaryViolationCount > 0) floorReasons.push(`hard_fail:boundary_${metrics.boundaryViolationCount}`);
  if (metrics.iosSafeAreaMissing) floorReasons.push("hard_fail:ios_safe_area_missing");
  if ((metrics.nestedMobileScrollCount ?? 0) > 0) floorReasons.push(`hard_fail:nested_mobile_scroll_${metrics.nestedMobileScrollCount}`);
  if ((metrics.popoverClippedCount ?? 0) > 0) floorReasons.push(`hard_fail:popover_clipped_${metrics.popoverClippedCount}`);
  if ((metrics.devArtifactLeakCount ?? 0) > 0) floorReasons.push(`hard_fail:dev_artifact_leak_${metrics.devArtifactLeakCount}`);
  if ((metrics.unrecoverable422Count ?? 0) > 0) floorReasons.push(`hard_fail:unrecoverable_422_${metrics.unrecoverable422Count}`);
  if ((metrics.day0EmptyDeadEndCount ?? 0) > 0) floorReasons.push(`hard_fail:day0_empty_dead_end_${metrics.day0EmptyDeadEndCount}`);
  // v2.3 L2 Stateful Transition Physics Hard Fails
  if ((metrics.recoveryBarHiddenOffscreenCount ?? 0) > 0) floorReasons.push(`hard_fail:recovery_bar_hidden_offscreen_${metrics.recoveryBarHiddenOffscreenCount}`);
  if ((metrics.previewHistoryBackExitCount ?? 0) > 0) floorReasons.push(`hard_fail:preview_history_back_exit_${metrics.previewHistoryBackExitCount}`);
  if ((metrics.toastAutoDismissOrCollisionFailCount ?? 0) > 0) floorReasons.push(`hard_fail:toast_lifecycle_or_collision_${metrics.toastAutoDismissOrCollisionFailCount}`);
  if ((metrics.coverBadgeLostOnReorderCount ?? 0) > 0) floorReasons.push(`hard_fail:cover_badge_lost_on_reorder_${metrics.coverBadgeLostOnReorderCount}`);
  // v2.3 L3 Deliverable Artifact Parity Hard Fails
  if ((metrics.imFiveElementParityFailCount ?? 0) > 0) floorReasons.push(`hard_fail:im_five_element_parity_${metrics.imFiveElementParityFailCount}`);
  if ((metrics.coverTitleOrderOrCollapseFailCount ?? 0) > 0) floorReasons.push(`hard_fail:cover_title_order_or_collapse_${metrics.coverTitleOrderOrCollapseFailCount}`);
  if ((metrics.rawPhotoFilenameCaptionLeakCount ?? 0) > 0) floorReasons.push(`hard_fail:raw_photo_caption_leak_${metrics.rawPhotoFilenameCaptionLeakCount}`);
  if ((metrics.kakaoOgThumbnailReadabilityFailCount ?? 0) > 0) floorReasons.push(`hard_fail:kakao_og_readability_${metrics.kakaoOgThumbnailReadabilityFailCount}`);
  if ((metrics.newsletterCopyRegisterOrFactFailCount ?? 0) > 0) floorReasons.push(`hard_fail:newsletter_copy_register_or_fact_${metrics.newsletterCopyRegisterOrFactFailCount}`);
  if (minS2 <= 2.2) floorReasons.push(`min_axis_floor:${minS2}`);

  const floorRisk = floorReasons.length > 0;
  const r2Overall = floorRisk
    ? round2(Math.min(rawWeightedOverall, minS2 + 0.9, PPGT_FLOOR_CAP))
    : rawWeightedOverall;

  const simulatedSummary = ensureSimulatedPrefix(
    floorRisk
      ? `${archetype.nameKo} 과락 위험 감지 (${r2Overall}/5.00, 사유: ${floorReasons.join(", ")})`
      : `${archetype.nameKo} 목표 과업 통과 (${r2Overall}/5.00)`,
  );

  return {
    archetypeId: archetype.id,
    r1Axes,
    r2Axes,
    axisSalience,
    rawWeightedOverall,
    floorRisk,
    floorReasons,
    r2Overall,
    simulatedSummary,
  };
}

export function verifyEmpiricalNegativeControls(): {
  passed: boolean;
  controls: Array<{ controlId: string; archetypeId: EmpiricalArchetypeId; score: number; floorRisk: boolean }>;
  failures: string[];
} {
  const baseClean: BrokerUxDomProbeMetrics = {
    personaId: "BRK-UX-08",
    arm: "A_control",
    route: "/broker/w/newsletter",
    viewport: "390x844",
    fontScale: "xlarge",
    taskCompleted: true,
    blockingModalDetected: false,
    aboveFoldActionGroups: 5,
    duplicateCtaCount: 0,
    rawEmptyListNoiseCount: 0,
    decorativeBadgeClutterCount: 0,
    col3PreviewTopYPx: null,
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
    observedHeadings: ["부동산뉴스"],
    observedButtons: ["복제·삭제"],
    observedBadges: ["저장됨 ✓"],
    detectedIssues: [],
  };

  const iosArch = EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-QA-IOS")!;
  const byodArch = EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-BRK-BYOD")!;

  const nc1 = scoreEmpiricalArchetypeRun(iosArch, {
    ...baseClean,
    iosSafeAreaMissing: true,
    nestedMobileScrollCount: 1,
    popoverClippedCount: 1,
    devArtifactLeakCount: 1,
  });
  const nc2 = scoreEmpiricalArchetypeRun(byodArch, {
    ...baseClean,
    route: "/broker/w/im",
    unrecoverable422Count: 1,
    boundaryViolationCount: 1,
  });

  const controls = [
    { controlId: "NC-EMP-01", archetypeId: nc1.archetypeId, score: nc1.r2Overall, floorRisk: nc1.floorRisk },
    { controlId: "NC-EMP-02", archetypeId: nc2.archetypeId, score: nc2.r2Overall, floorRisk: nc2.floorRisk },
  ];
  const failures: string[] = [];
  for (const c of controls) {
    if (!c.floorRisk) failures.push(`${c.controlId} failed to trigger floorRisk`);
    if (c.score > 2.9) failures.push(`${c.controlId} score ${c.score} exceeded 2.9 ceiling`);
  }

  return { passed: failures.length === 0, controls, failures };
}

/**
 * v2.3 Extended Negative Controls (`NC-EMP-01..05`) covering L1 iOS chrome,
 * L2 stateful transition physics, L3 deliverable parity, Day-0 dead-end,
 * and Kakao OG/recipient leak. Preserves `verifyEmpiricalNegativeControls()` unchanged.
 */
export function verifyEmpiricalExtendedNegativeControls(): {
  passed: boolean;
  controls: Array<{
    controlId: string;
    layer: "L1_chrome" | "L2_stateful" | "L3_deliverable" | "L1_day0" | "L3_kakao_og";
    archetypeId: EmpiricalArchetypeId;
    score: number;
    floorRisk: boolean;
    floorReasons: string[];
  }>;
  failures: string[];
} {
  const baseClean: BrokerUxDomProbeMetrics = {
    personaId: "BRK-UX-08",
    arm: "B_treatment",
    route: "/broker/w/newsletter",
    viewport: "390x844",
    fontScale: "xlarge",
    taskCompleted: true,
    blockingModalDetected: false,
    aboveFoldActionGroups: 5,
    duplicateCtaCount: 0,
    rawEmptyListNoiseCount: 0,
    decorativeBadgeClutterCount: 0,
    col3PreviewTopYPx: null,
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
    observedHeadings: ["부동산뉴스"],
    observedButtons: ["복제·삭제"],
    observedBadges: ["저장됨 ✓"],
    detectedIssues: [],
  };

  const iosArch = EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-QA-IOS")!;
  const byodArch = EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-BRK-BYOD")!;
  const day0Arch = EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-DAY0-NEW")!;
  const rcvArch = EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-RCV-KAKAO")!;

  const nc1 = scoreEmpiricalArchetypeRun(iosArch, {
    ...baseClean,
    iosSafeAreaMissing: true,
    nestedMobileScrollCount: 1,
    popoverClippedCount: 1,
    devArtifactLeakCount: 1,
  });
  const nc2 = scoreEmpiricalArchetypeRun(iosArch, {
    ...baseClean,
    route: "/broker/w/im",
    recoveryBarHiddenOffscreenCount: 1,
    previewHistoryBackExitCount: 1,
  });
  const nc3 = scoreEmpiricalArchetypeRun(byodArch, {
    ...baseClean,
    route: "/broker/w/im",
    imFiveElementParityFailCount: 1,
    rawPhotoFilenameCaptionLeakCount: 1,
  });
  const nc4 = scoreEmpiricalArchetypeRun(day0Arch, {
    ...baseClean,
    route: "/broker/w/dealcards?fresh=1",
    day0EmptyDeadEndCount: 1,
  });
  const nc5 = scoreEmpiricalArchetypeRun(rcvArch, {
    ...baseClean,
    route: "/dc/seed",
    viewport: "390x760",
    kakaoOgThumbnailReadabilityFailCount: 1,
    coverTitleOrderOrCollapseFailCount: 1,
  });

  const controls = [
    { controlId: "NC-EMP-01", layer: "L1_chrome" as const, archetypeId: nc1.archetypeId, score: nc1.r2Overall, floorRisk: nc1.floorRisk, floorReasons: nc1.floorReasons },
    { controlId: "NC-EMP-02", layer: "L2_stateful" as const, archetypeId: nc2.archetypeId, score: nc2.r2Overall, floorRisk: nc2.floorRisk, floorReasons: nc2.floorReasons },
    { controlId: "NC-EMP-03", layer: "L3_deliverable" as const, archetypeId: nc3.archetypeId, score: nc3.r2Overall, floorRisk: nc3.floorRisk, floorReasons: nc3.floorReasons },
    { controlId: "NC-EMP-04", layer: "L1_day0" as const, archetypeId: nc4.archetypeId, score: nc4.r2Overall, floorRisk: nc4.floorRisk, floorReasons: nc4.floorReasons },
    { controlId: "NC-EMP-05", layer: "L3_kakao_og" as const, archetypeId: nc5.archetypeId, score: nc5.r2Overall, floorRisk: nc5.floorRisk, floorReasons: nc5.floorReasons },
  ];

  const failures: string[] = [];
  for (const c of controls) {
    if (!c.floorRisk) failures.push(`${c.controlId} failed to trigger floorRisk`);
    if (c.score > 2.9) failures.push(`${c.controlId} score ${c.score} exceeded 2.9 ceiling`);
  }

  return { passed: failures.length === 0, controls, failures };
}

export interface EmpiricalRankedDefectItem {
  issueKey: string;
  axis: UxPpgtAxisId;
  targetFileHint: string;
  summary: string;
  affectedArchetypeIds: EmpiricalArchetypeId[];
  pScore: number;
  tier: "P0_immediate" | "P1_near_term" | "P2_experiment";
  anyFloorRisk: boolean;
}

/**
 * Ranks detected issues across empirical archetype runs using `P_SCORE_SSOT`.
 */
export function rankEmpiricalDefectBacklog(
  runs: readonly EmpiricalArchetypeScoreResult[],
  issuesByArchetype: ReadonlyArray<{ archetypeId: EmpiricalArchetypeId; issues: readonly UxDetectedIssue[] }>,
): EmpiricalRankedDefectItem[] {
  const runMap = new Map(runs.map((r) => [r.archetypeId, r]));
  const archMap = new Map(EMP_UAT_ARCHETYPES.map((a) => [a.id, a]));
  const grouped = new Map<string, {
    issueKey: string;
    axis: UxPpgtAxisId;
    targetFileHint: string;
    summary: string;
    affectedArchetypeIds: Set<EmpiricalArchetypeId>;
  }>();

  for (const entry of issuesByArchetype) {
    for (const issue of entry.issues) {
      const existing = grouped.get(issue.issueKey);
      if (existing) {
        existing.affectedArchetypeIds.add(entry.archetypeId);
      } else {
        grouped.set(issue.issueKey, {
          issueKey: issue.issueKey,
          axis: issue.axis,
          targetFileHint: issue.targetFileHint,
          summary: issue.summary,
          affectedArchetypeIds: new Set([entry.archetypeId]),
        });
      }
    }
  }

  const out: EmpiricalRankedDefectItem[] = [];
  for (const item of grouped.values()) {
    let sum = 0;
    let anyFloorRisk = false;
    const affected = Array.from(item.affectedArchetypeIds);
    for (const aid of affected) {
      const run = runMap.get(aid);
      const arch = archMap.get(aid);
      if (!run || !arch) continue;
      const gtmW = P_SCORE_SSOT.gtmWeights[arch.gtmTier] ?? 1.0;
      const axisW = run.axisSalience[item.axis] ?? 0.65;
      const s2 = run.r2Axes[item.axis] ?? 5.0;
      if (run.floorRisk) anyFloorRisk = true;
      const deficit = Math.max(P_SCORE_SSOT.minDeficit, 5.0 - s2);
      sum += gtmW * axisW * deficit;
    }
    const pScore = round2(sum * (anyFloorRisk ? P_SCORE_SSOT.floorMultiplier : 1.0));
    const tier: EmpiricalRankedDefectItem["tier"] =
      anyFloorRisk || pScore >= P_SCORE_SSOT.tierThresholds.P0_immediate
        ? "P0_immediate"
        : pScore >= P_SCORE_SSOT.tierThresholds.P1_near_term
          ? "P1_near_term"
          : "P2_experiment";

    out.push({
      issueKey: item.issueKey,
      axis: item.axis,
      targetFileHint: item.targetFileHint,
      summary: item.summary,
      affectedArchetypeIds: affected,
      pScore,
      tier,
      anyFloorRisk,
    });
  }

  return out.sort((a, b) => b.pScore - a.pScore);
}
