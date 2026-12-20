/**
 * src/domain/qa/ppgt-phase2-calibrator.ts
 *
 * Wave 2 Track 7 — PPGT-Loop Phase 2 베이지안 사후 보정기
 * (scoring-and-invariants.md §1·§3 공식 엄격 준수, 순수 결정론 모듈)
 *
 * 공식:
 *   N_eff = (sum w_i)^2 / sum(w_i^2)
 *   mu_cal = (tau_d * mu_d + tau_s * mu_s) / (tau_d + tau_s)
 *   P-Score(b) = (sum_{p in Affected(b)} W_GTM(p) * w_{a(b)}(p) * max(0.25, 5.0 - S2_{p,a(b)})) * M_floor(b)
 */

export type PpgtStandardAxis =
  | "U1_first10s_clarity"
  | "U2_visual_ergonomics"
  | "U3_flow_resilience"
  | "C1_provenance_honesty"
  | "C2_artifact_shareability"
  | "C3_safe_domain_fit";

export type PpgtCalibrationStatus =
  | "provisional"
  | "partial_calibration"
  | "calibrated";

export type PpgtGtmTier =
  | "P0_conversion"
  | "P0_viral"
  | "P1_retention"
  | "OPS_foundation"
  | "P2_expansion";

export interface UatObservationRecord {
  observationId: string;
  brokerSlug: string;
  editionId?: string;
  cadence: "daily" | "weekly" | "monthly";
  /** Optional 5-space tag & explicit target personas for cross-space calibration */
  space?: "home" | "newsletter" | "dealcard" | "im" | "inbox" | "market";
  targetPersonaIds?: readonly string[];
  /** BYOD edit diff ratio in [0, 1] (lower edit = closer baseline fit) */
  editDiffRatio?: number | null;
  timeToReadySec?: number | null;
  /** Explicit broker Likert 1..5 */
  brokerRating1To5?: number | null;
  /** Explicit recipient Likert 1..5 */
  readerRating1To5?: number | null;
  opened?: boolean;
  replied?: boolean;
  /** Observation quality weight (default 1.0) */
  sampleWeight?: number;
  axisFeedback?: Partial<Record<PpgtStandardAxis, number>>;
  observedAt: string;
}

export interface PpgtAxisBaseline {
  score: number;
  weight: number;
  floorRisk?: boolean;
}

export interface PpgtPriorPersonaConfig {
  personaId: string;
  displayName: string;
  roleKind:
    | "broker_author"
    | "buyer_reader"
    | "cre_journalist"
    | "mobile_qa_auditor"
    | "day0_new_broker";
  gtmTier: PpgtGtmTier;
  priorMeanMuS: number;
  priorPrecisionTauS: number;
  populationShare: number | null;
  populationShareMetadata: Record<string, unknown> | null;
  axes: Record<PpgtStandardAxis, PpgtAxisBaseline>;
}

export interface PpgtPersonaCalibratedState {
  personaId: string;
  displayName: string;
  status: PpgtCalibrationStatus;
  /** INV-P01: provisional/partial_calibration 상태에서는 null 강제 */
  populationShare: number | null;
  populationShareMetadata: Record<string, unknown> | null;
  priorMeanMuS: number;
  priorPrecisionTauS: number;
  empiricalMeanMuD: number | null;
  empiricalPrecisionTauD: number;
  calibratedMeanMuCal: number;
  effectiveSampleSizeNEff: number;
  observedCount: number;
}

export interface PScoreDefectCandidate {
  backlogId: string;
  title: string;
  axis: PpgtStandardAxis;
  affectedPersonaIds: string[];
}

export interface PScoreBacklogItem extends PScoreDefectCandidate {
  pScore: number;
  tier: "P0_immediate" | "P1_near_term" | "P2_experiment";
  anyFloorRisk: boolean;
}

export interface PpgtCalibrationLedger {
  schemaVersion: "ppgt-phase2-ledger/1.0";
  generatedAt: string;
  brokerScope: string[];
  overallStatus: PpgtCalibrationStatus;
  effectiveSampleSizeNEff: number;
  observationCount: number;
  personas: PpgtPersonaCalibratedState[];
  prioritizedBacklog: PScoreBacklogItem[];
}

const GTM_WEIGHT_MAP: Record<PpgtGtmTier, number> = {
  P0_conversion: 1.5,
  P0_viral: 1.5,
  P1_retention: 1.2,
  OPS_foundation: 1.2,
  P2_expansion: 1.0,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round4(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}

/**
 * Kish 유효 표본 수: N_eff = (sum w_i)^2 / sum(w_i^2)
 */
export function computeKishEffectiveSampleSize(weights: readonly number[]): number {
  const valid = weights.filter((w) => Number.isFinite(w) && w > 0);
  if (valid.length === 0) return 0;
  const sumW = valid.reduce((acc, w) => acc + w, 0);
  const sumW2 = valid.reduce((acc, w) => acc + w * w, 0);
  if (sumW <= 0 || sumW2 <= 0) return 0;
  return round4((sumW * sumW) / sumW2);
}

/**
 * 베이지안 사후 평균: mu_cal = (tau_d * mu_d + tau_s * mu_s) / (tau_d + tau_s)
 */
export function computeBayesianPosteriorMean(params: {
  muS: number;
  tauS: number;
  muD: number | null;
  tauD: number;
}): number {
  const safeTauS = Math.max(0.0001, params.tauS);
  const safeTauD = Math.max(0, params.tauD);
  if (params.muD === null || safeTauD <= 0) {
    return round4(clamp(params.muS, 1.0, 5.0));
  }
  const num = safeTauD * params.muD + safeTauS * params.muS;
  const den = safeTauD + safeTauS;
  return round4(clamp(num / den, 1.0, 5.0));
}

export function resolveCalibrationStatus(nEff: number): PpgtCalibrationStatus {
  if (!Number.isFinite(nEff) || nEff <= 0) return "provisional";
  if (nEff < 20) return "partial_calibration";
  return "calibrated";
}

function extractObservationScoreForRole(
  obs: UatObservationRecord,
  roleKind: PpgtPriorPersonaConfig["roleKind"],
): number | null {
  if (roleKind === "broker_author") {
    if (typeof obs.brokerRating1To5 === "number" && Number.isFinite(obs.brokerRating1To5)) {
      return clamp(obs.brokerRating1To5, 1, 5);
    }
    if (typeof obs.editDiffRatio === "number" && Number.isFinite(obs.editDiffRatio)) {
      // 적은 수동 수정(<=10%)은 높은 초안 적합도, 과도한 전면 수정(>70%)은 감점
      const ratio = clamp(obs.editDiffRatio, 0, 1);
      return round4(clamp(4.6 - ratio * 2.2, 1.5, 4.9));
    }
    return null;
  }

  if (roleKind === "buyer_reader") {
    if (typeof obs.readerRating1To5 === "number" && Number.isFinite(obs.readerRating1To5)) {
      return clamp(obs.readerRating1To5, 1, 5);
    }
    if (obs.replied === true) return 4.6;
    if (obs.opened === true) return 4.1;
    return null;
  }

  if (roleKind === "mobile_qa_auditor" || roleKind === "day0_new_broker") {
    if (typeof obs.brokerRating1To5 === "number" && Number.isFinite(obs.brokerRating1To5)) {
      return clamp(obs.brokerRating1To5, 1, 5);
    }
    if (obs.axisFeedback) {
      const vals = Object.values(obs.axisFeedback).filter(
        (v): v is number => typeof v === "number" && Number.isFinite(v),
      );
      if (vals.length > 0) {
        return round4(clamp(vals.reduce((a, b) => a + b, 0) / vals.length, 1, 5));
      }
    }
    return null;
  }

  // cre_journalist
  if (obs.axisFeedback) {
    const vals = Object.values(obs.axisFeedback).filter(
      (v): v is number => typeof v === "number" && Number.isFinite(v),
    );
    if (vals.length > 0) {
      return round4(clamp(vals.reduce((a, b) => a + b, 0) / vals.length, 1, 5));
    }
  }
  return null;
}

/**
 * 기본 3대 CRE DealCard UAT 페르소나 사전 분포 (R2 실측 기준, status: provisional)
 */
export const DEFAULT_CRE_UAT_PRIOR_PERSONAS: readonly PpgtPriorPersonaConfig[] = [
  {
    personaId: "CRE-PRO-01",
    displayName: "50대 한국 상업용 부동산 중개인 (작성자)",
    roleKind: "broker_author",
    gtmTier: "P0_conversion",
    priorMeanMuS: 4.18,
    priorPrecisionTauS: 12,
    populationShare: null,
    populationShareMetadata: null,
    axes: {
      U1_first10s_clarity: { score: 4.3, weight: 0.9 },
      U2_visual_ergonomics: { score: 4.4, weight: 0.85 },
      U3_flow_resilience: { score: 4.2, weight: 0.85 },
      C1_provenance_honesty: { score: 4.5, weight: 0.9 },
      C2_artifact_shareability: { score: 4.1, weight: 0.85 },
      C3_safe_domain_fit: { score: 4.3, weight: 0.9 },
    },
  },
  {
    personaId: "CRE-BUY-01",
    displayName: "50대 빌딩 매수자 (뉴스레터 독자)",
    roleKind: "buyer_reader",
    gtmTier: "P1_retention",
    priorMeanMuS: 4.22,
    priorPrecisionTauS: 12,
    populationShare: null,
    populationShareMetadata: null,
    axes: {
      U1_first10s_clarity: { score: 4.3, weight: 0.85 },
      U2_visual_ergonomics: { score: 4.4, weight: 0.9 },
      U3_flow_resilience: { score: 4.2, weight: 0.8 },
      C1_provenance_honesty: { score: 4.5, weight: 0.9 },
      C2_artifact_shareability: { score: 4.2, weight: 0.8 },
      C3_safe_domain_fit: { score: 4.4, weight: 0.9 },
    },
  },
  {
    personaId: "CRE-JRN-01",
    displayName: "상업용 부동산 전문기자 (팩트·논리 검증)",
    roleKind: "cre_journalist",
    gtmTier: "OPS_foundation",
    priorMeanMuS: 4.28,
    priorPrecisionTauS: 15,
    populationShare: null,
    populationShareMetadata: null,
    axes: {
      U1_first10s_clarity: { score: 4.4, weight: 0.85 },
      U2_visual_ergonomics: { score: 4.4, weight: 0.8 },
      U3_flow_resilience: { score: 4.3, weight: 0.8 },
      C1_provenance_honesty: { score: 4.6, weight: 0.95 },
      C2_artifact_shareability: { score: 4.2, weight: 0.8 },
      C3_safe_domain_fit: { score: 4.5, weight: 0.95 },
    },
  },
];

/**
 * 5대 공간 통합 베이지안 사전 분포 (뉴스레터 3종 + 실측 4대 아키타입 `EMP-*` 동반 확장).
 * 기존 `DEFAULT_CRE_UAT_PRIOR_PERSONAS`는 하위 호환을 위해 그대로 유지한다.
 */
export const FIVE_SPACE_UAT_PRIOR_PERSONAS: readonly PpgtPriorPersonaConfig[] = [
  ...DEFAULT_CRE_UAT_PRIOR_PERSONAS,
  {
    personaId: "EMP-QA-IOS",
    displayName: "모바일 기획·QA 감사관 (390x844·21px·5대 공간)",
    roleKind: "mobile_qa_auditor",
    gtmTier: "OPS_foundation",
    priorMeanMuS: 3.65,
    priorPrecisionTauS: 10,
    populationShare: null,
    populationShareMetadata: null,
    axes: {
      U1_first10s_clarity: { score: 3.8, weight: 0.85 },
      U2_visual_ergonomics: { score: 3.4, weight: 0.95 },
      U3_flow_resilience: { score: 3.7, weight: 0.9 },
      C1_provenance_honesty: { score: 4.2, weight: 0.85 },
      C2_artifact_shareability: { score: 3.8, weight: 0.8 },
      C3_safe_domain_fit: { score: 4.1, weight: 0.85 },
    },
  },
  {
    personaId: "EMP-BRK-BYOD",
    displayName: "현업 중개인 실매물 입력 (비정형 BYOD·IM 5대 요소)",
    roleKind: "broker_author",
    gtmTier: "P0_conversion",
    priorMeanMuS: 3.9,
    priorPrecisionTauS: 10,
    populationShare: null,
    populationShareMetadata: null,
    axes: {
      U1_first10s_clarity: { score: 4.0, weight: 0.85 },
      U2_visual_ergonomics: { score: 3.9, weight: 0.8 },
      U3_flow_resilience: { score: 3.6, weight: 0.95 },
      C1_provenance_honesty: { score: 4.2, weight: 0.9 },
      C2_artifact_shareability: { score: 4.0, weight: 0.95 },
      C3_safe_domain_fit: { score: 4.3, weight: 0.9 },
    },
  },
  {
    personaId: "EMP-DAY0-NEW",
    displayName: "0건 신규 가입 중개인 (Day-0 첫 매물 완주)",
    roleKind: "day0_new_broker",
    gtmTier: "P0_conversion",
    priorMeanMuS: 3.85,
    priorPrecisionTauS: 8,
    populationShare: null,
    populationShareMetadata: null,
    axes: {
      U1_first10s_clarity: { score: 3.8, weight: 0.95 },
      U2_visual_ergonomics: { score: 4.0, weight: 0.8 },
      U3_flow_resilience: { score: 3.9, weight: 0.9 },
      C1_provenance_honesty: { score: 4.0, weight: 0.8 },
      C2_artifact_shareability: { score: 3.9, weight: 0.75 },
      C3_safe_domain_fit: { score: 4.2, weight: 0.85 },
    },
  },
  {
    personaId: "EMP-RCV-KAKAO",
    displayName: "카톡 인앱 매수자·건물주 수신자 (OG·딜카드·IM)",
    roleKind: "buyer_reader",
    gtmTier: "P0_viral",
    priorMeanMuS: 4.15,
    priorPrecisionTauS: 10,
    populationShare: null,
    populationShareMetadata: null,
    axes: {
      U1_first10s_clarity: { score: 4.2, weight: 0.85 },
      U2_visual_ergonomics: { score: 4.1, weight: 0.9 },
      U3_flow_resilience: { score: 4.2, weight: 0.8 },
      C1_provenance_honesty: { score: 4.4, weight: 0.95 },
      C2_artifact_shareability: { score: 4.1, weight: 0.95 },
      C3_safe_domain_fit: { score: 4.3, weight: 0.9 },
    },
  },
];

export const DEFAULT_P_SCORE_DEFECT_CANDIDATES: readonly PScoreDefectCandidate[] = [
  {
    backlogId: "BL-MULTI-REGION",
    title: "2순위 선호 권역(예: 종로·중구) 주간·월간 혼합 편성",
    axis: "C3_safe_domain_fit",
    affectedPersonaIds: ["CRE-PRO-01", "CRE-BUY-01"],
  },
  {
    backlogId: "BL-PENDING-DEALS",
    title: "IM 대기 매물 원클릭 추천 슬롯 연동",
    axis: "U1_first10s_clarity",
    affectedPersonaIds: ["CRE-PRO-01", "CRE-BUY-01"],
  },
  {
    backlogId: "BL-MONTHLY-C1-C8",
    title: "월간 대시보드 C1~C8 미분류 충전 및 평당가 기준 명시",
    axis: "C1_provenance_honesty",
    affectedPersonaIds: ["CRE-JRN-01", "CRE-BUY-01"],
  },
  {
    backlogId: "BL-STYLE-MEMORY",
    title: "브로커 회피 문구·직전 클러스터 중복 억제(v10 LLM=0)",
    axis: "C2_artifact_shareability",
    affectedPersonaIds: ["CRE-PRO-01", "CRE-BUY-01"],
  },
];

export function computePScoreBacklog(
  candidates: readonly PScoreDefectCandidate[],
  personas: readonly PpgtPriorPersonaConfig[],
): PScoreBacklogItem[] {
  const byId = new Map(personas.map((p) => [p.personaId, p]));
  const items: PScoreBacklogItem[] = candidates.map((cand) => {
    let sum = 0;
    let anyFloorRisk = false;
    for (const pid of cand.affectedPersonaIds) {
      const p = byId.get(pid);
      if (!p) continue;
      const gtmW = GTM_WEIGHT_MAP[p.gtmTier] ?? 1.0;
      const ax = p.axes[cand.axis];
      const axisW = ax?.weight ?? 0.6;
      const axisScore = ax?.score ?? p.priorMeanMuS;
      if (ax?.floorRisk) anyFloorRisk = true;
      const gap = Math.max(0.25, 5.0 - axisScore);
      sum += gtmW * axisW * gap;
    }
    const floorMul = anyFloorRisk ? 1.5 : 1.0;
    const pScore = round4(sum * floorMul);
    const tier: PScoreBacklogItem["tier"] =
      anyFloorRisk || pScore >= 3.5
        ? "P0_immediate"
        : pScore >= 1.6
          ? "P1_near_term"
          : "P2_experiment";
    return {
      ...cand,
      pScore,
      tier,
      anyFloorRisk,
    };
  });
  return items.sort((a, b) => b.pScore - a.pScore);
}

/**
 * UAT 실측 관측 레코드 목록으로 PPGT Phase 2 베이지안 사후 보정 원장을 생성한다.
 */
export function runPpgtPhase2Calibration(params: {
  observations: readonly UatObservationRecord[];
  priorPersonas?: readonly PpgtPriorPersonaConfig[];
  defectCandidates?: readonly PScoreDefectCandidate[];
  brokerScope?: readonly string[];
  nowIso?: string;
}): PpgtCalibrationLedger {
  const priorPersonas = params.priorPersonas ?? DEFAULT_CRE_UAT_PRIOR_PERSONAS;
  const defectCandidates = params.defectCandidates ?? DEFAULT_P_SCORE_DEFECT_CANDIDATES;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const brokerScope = Array.from(
    new Set(
      (params.brokerScope ?? params.observations.map((o) => o.brokerSlug))
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );

  const personas: PpgtPersonaCalibratedState[] = priorPersonas.map((p) => {
    const weightedScores: Array<{ score: number; weight: number }> = [];
    for (const obs of params.observations) {
      if (Array.isArray(obs.targetPersonaIds) && obs.targetPersonaIds.length > 0) {
        if (!obs.targetPersonaIds.includes(p.personaId)) continue;
      }
      const score = extractObservationScoreForRole(obs, p.roleKind);
      if (score === null) continue;
      const w =
        typeof obs.sampleWeight === "number" && Number.isFinite(obs.sampleWeight) && obs.sampleWeight > 0
          ? obs.sampleWeight
          : 1.0;
      weightedScores.push({ score, weight: w });
    }

    const weights = weightedScores.map((x) => x.weight);
    const nEff = computeKishEffectiveSampleSize(weights);
    const status = resolveCalibrationStatus(nEff);
    const sumW = weights.reduce((a, b) => a + b, 0);
    const muD =
      sumW > 0
        ? round4(weightedScores.reduce((acc, x) => acc + x.score * x.weight, 0) / sumW)
        : null;
    const tauD = round4(nEff);
    const calibratedMean = computeBayesianPosteriorMean({
      muS: p.priorMeanMuS,
      tauS: p.priorPrecisionTauS,
      muD,
      tauD,
    });

    // INV-P01: provisional 또는 partial_calibration 시 populationShare = null 강제
    const enforceNullShare = status !== "calibrated";

    return {
      personaId: p.personaId,
      displayName: p.displayName,
      status,
      populationShare: enforceNullShare ? null : p.populationShare,
      populationShareMetadata: enforceNullShare ? null : p.populationShareMetadata,
      priorMeanMuS: p.priorMeanMuS,
      priorPrecisionTauS: p.priorPrecisionTauS,
      empiricalMeanMuD: muD,
      empiricalPrecisionTauD: tauD,
      calibratedMeanMuCal: calibratedMean,
      effectiveSampleSizeNEff: nEff,
      observedCount: weightedScores.length,
    };
  });

  const overallWeights = params.observations.map((o) =>
    typeof o.sampleWeight === "number" && Number.isFinite(o.sampleWeight) && o.sampleWeight > 0
      ? o.sampleWeight
      : 1.0,
  );
  const overallNEff = computeKishEffectiveSampleSize(overallWeights);
  const overallStatus = resolveCalibrationStatus(overallNEff);

  return {
    schemaVersion: "ppgt-phase2-ledger/1.0",
    generatedAt: nowIso,
    brokerScope,
    overallStatus,
    effectiveSampleSizeNEff: overallNEff,
    observationCount: params.observations.length,
    personas,
    prioritizedBacklog: computePScoreBacklog(defectCandidates, priorPersonas),
  };
}

/**
 * Closed UAT 피드백 HTML(`POST /api/public/surveys`, step_index=91)에서 저장된
 * `poc_surveys` 행을 PPGT Phase 2 관측 레코드(`UatObservationRecord[]`)로 변환한다.
 */
export function mapClosedUatSurveyRowToObservations(
  row: Record<string, unknown>,
  fallbackBrokerSlug = "gyoseok-18c8ba",
): UatObservationRecord[] {
  if (!row || typeof row !== "object") return [];
  const stepIndex = Number(row.step_index ?? row.stepIndex ?? 0);
  const ans = (row.answers && typeof row.answers === "object"
    ? row.answers
    : {}) as Record<string, unknown>;
  if (stepIndex !== 91 && ans.surveyType !== "newsletter_closed_uat_r1") {
    return [];
  }

  const brokerSlug = String(ans.brokerSlug ?? fallbackBrokerSlug).trim() || fallbackBrokerSlug;
  const role = String(ans.testerRole ?? "broker_author").trim();
  const isReaderRole = role === "buyer_reader" || role === "owner_reader";
  const observedAt =
    typeof ans.submittedAt === "string" && ans.submittedAt
      ? ans.submittedAt
      : typeof row.completed_at === "string" && row.completed_at
        ? row.completed_at
        : typeof row.created_at === "string" && row.created_at
          ? row.created_at
          : new Date().toISOString();

  const rawAxes = (ans.axisScores && typeof ans.axisScores === "object"
    ? ans.axisScores
    : {}) as Record<string, unknown>;
  const axisFeedback: Partial<Record<PpgtStandardAxis, number>> = {};
  for (const key of [
    "U1_first10s_clarity",
    "U2_visual_ergonomics",
    "U3_flow_resilience",
    "C1_provenance_honesty",
    "C2_artifact_shareability",
    "C3_safe_domain_fit",
  ] as const) {
    const val = Number(rawAxes[key]);
    if (Number.isFinite(val) && val >= 1 && val <= 5) {
      axisFeedback[key] = val;
    }
  }

  const recId = String(row.id ?? "survey");
  const cadencePairs: Array<{ cadence: "daily" | "weekly" | "monthly"; score: number }> = [];
  for (const [cadence, field] of [
    ["daily", "dailyScore"],
    ["weekly", "weeklyScore"],
    ["monthly", "monthlyScore"],
  ] as const) {
    const s = Number(ans[field]);
    if (Number.isFinite(s) && s >= 1 && s <= 5) {
      cadencePairs.push({ cadence, score: s });
    }
  }

  if (cadencePairs.length === 0) {
    const overall = Number(ans.overallMean);
    if (!Number.isFinite(overall) || overall < 1 || overall > 5) return [];
    cadencePairs.push({ cadence: "weekly", score: overall });
  }

  return cadencePairs.map(({ cadence, score }) => ({
    observationId: `uat-survey-${recId}-${cadence}`,
    brokerSlug,
    cadence,
    ...(isReaderRole ? { readerRating1To5: score } : { brokerRating1To5: score }),
    ...(Object.keys(axisFeedback).length > 0 ? { axisFeedback } : {}),
    sampleWeight: 1.25,
    observedAt,
  }));
}
