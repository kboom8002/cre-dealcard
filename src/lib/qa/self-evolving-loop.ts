/**
 * @file src/lib/qa/self-evolving-loop.ts
 * @description Co-Evolution Loop v2 SSOT:
 *   Bridges Consent-First Zero-Content Telemetry (`qa_zero_hint_telemetry`, `qa_pin_created`,
 *   `qa_byod_anonymized_diff`) <-> Small-N Non-Parametric Concordance & Sealed Holdout Guard
 *   <-> 3-Way Root-Cause Gate (`IMPL_DEFECT` / `CONTRACT_CHOICE` / `SPEC_DEFICIT`)
 *   <-> Minimum-HITL Tiered Governance (`Tier 0 PR Draft` / `Tier 1 Max-3 1-Tap` / `Tier 2 Master Spec`).
 *
 * Enforced v2 Invariants (12-Point Peer Review Applied):
 *   1. Data Minimization & Consent (`High #8`): Zero free-text (`shortAnswers` / `deviceLabel` dropped);
 *      explicit `consentGranted === false` opt-out honored.
 *   2. Small-N Non-Parametric Lock (`High #1`): When `N_eff < 20`, `rSquared = null` and parametric weight
 *      updates are locked; requires `>= 2` co-located sessions (`minSpatialCoLocationSessions`) to filter `n=1` noise.
 *   3. P-Score SSOT & Blast-Radius Escalation (`High #2, #3`, `Low #1`): Reads `credeal/ssot/p-score.json`;
 *      shared core files (`WorkspaceShell.tsx`, `pptx-renderer.ts`, etc.) never enter Tier 0; Pareto `goldenHoldTolerance = 0.05`.
 *   4. 3-Way Root-Cause Gate & Spec-Deficit Freeze (`High #7`, `Low #2`): `SPEC_DEFICIT` items enforce
 *      `autoSpecAllowed = false` and `valueSpecChain = null`, requiring `master` audit approval.
 *   5. Zero-LLM 35-Rule Determinism & Paired Controls (`High #6`, `Med #4`): Enforces `PC-UX-01..03` + `NC-UX-01..03`
 *      symmetry and all 35 static/DOM rules.
 *   6. Cognitive Budget & Drift Telemetry (`Med #1, #2, #3`): Caps active Tier 1 cards at `3`, monitors sealed
 *      holdouts (`BRK-UX-06`, `BRK-UX-10`), and emits `loopMetaKpis`.
 */

import {
  BROKER_UX_PERSONAS,
  UX_PPGT_AXES,
  computeBayesianCalibration,
  rankBrokerUxBacklog,
  scoreBrokerUxRun,
  verifyDeterministicProbePairs,
  verifyR1Static35Rules,
  verifyR1V21ExtendedProbes,
  type BrokerUxDomProbeMetrics,
  type BrokerUxPersonaId,
  type BrokerUxScoreResult,
  type RankedUxBacklogItem,
  type UxPpgtAxisId,
} from './broker-ux-ppgt-loop';
import {
  P_SCORE_CONFIG_SHA256,
  P_SCORE_SSOT,
  isSharedBlastRadiusFile,
  verifyParetoNonDegradation,
  type ParetoVerificationResult,
} from './p-score-ssot';
import {
  analyzeBetaRedpenFlywheel,
  type QaFlywheelActivityEvent,
} from './redpen-flywheel-analyzer';
import { verifyNewsletterCopyControlPairs } from './newsletter-ppgt-personas';
import {
  UNMASKED_JIBUN_DASH_RE,
  scrubTelemetryString,
} from './telemetry-scrubber';
import {
  OPS_BOUNDARY_SURFACE_MAP,
  STEP_SURFACE_MAP,
  buildCouncilAgendas,
  collectHumanCouncilSignals,
  normalizeSurfaceTokenToKey,
  normalizeWebRoutePattern,
  verifyCouncilGovernanceInvariants,
  type CompactCouncilVerdict,
  type CouncilAgendaEvidence,
  type CouncilLoopSummary,
  type CouncilSignalSource,
} from './frontier-council';

export { scrubTelemetryString };

// ============================================================================
// 1. TYPES & CONTRACTS (v2)
// ============================================================================

export type RootCauseCategory = 'IMPL_DEFECT' | 'CONTRACT_CHOICE' | 'SPEC_DEFICIT';

export type GovernanceTier =
  | 'TIER_0_PR_DRAFT'
  | 'TIER_1_ONE_TAP'
  | 'TIER_2_SPEC_DISCOVERY';

export type EvolutionTrack =
  | 'TRACK_A_GUARDED_AUTO'
  | 'TRACK_B_HITL_ARBITER'
  | 'TRACK_C_TIER2_SPEC_DISCOVERY';

export type HitlDecisionStatus =
  | 'READY_FOR_PR_DRAFT'
  | 'AWAITING_HITL_DECISION'
  | 'AWAITING_TIER2_MASTER'
  | 'APPROVED_OPTION_A'
  | 'APPROVED_OPTION_B'
  | 'TIER2_DIRECTION_APPROVED'
  | 'HOLD_DEFERRED'
  | 'DEFERRED_BACKLOG';

export type HitlDecisionChoice =
  | 'APPROVED_OPTION_A'
  | 'APPROVED_OPTION_B'
  | 'TIER2_DIRECTION_APPROVED'
  | 'HOLD_DEFERRED';

export type ViewportBucket = 'mobile' | 'tablet' | 'desktop' | 'unknown';

export type CalibrationRegime = 'SMALL_N_NONPARAMETRIC' | 'LARGE_N_PARAMETRIC_READY';

/**
 * Zero-Content Telemetry Schema (`High #8`):
 * Free-text fields (`shortAnswers`, `deviceLabel`) are strictly excluded.
 */
export interface ZeroHintTelemetryEventMeta {
  sessionId: string;
  cohort: string;
  actorRole: 'planner' | 'broker' | 'tester';
  guideKind: 'planner_kit' | 'broker_kit' | 'web_testguide';
  consentGranted: boolean;
  viewportBucket: ViewportBucket;
  hintsOpened: string[];
  stepVerdicts: Record<string, 'PASS' | 'FAIL' | 'HOLD'>;
  hesitationCount: number;
  misclickCount: number;
  submittedAt: string;
}

export interface HitlArbiterDecisionRecord {
  agendaId: string;
  cohort: string;
  governanceTier: GovernanceTier;
  choice: HitlDecisionChoice;
  decidedByRole: 'master' | 'tester';
  decidedByName?: string | null;
  rationaleNote?: string | null;
  pScoreConfigSha256: string;
  decidedAt: string;
}

export interface AxisCalibrationSummary {
  axis: UxPpgtAxisId;
  axisLabelKo: string;
  syntheticMeanR2: number;
  observedFrictionRate: number;
  humanEmpiricalScore: number | null;
  observedSampleCount: number;
  coLocatedFrictionSessions: number;
  calibrationResidual: number | null;
  calibrationBlindspot: boolean;
  bayesianEffectiveN: number;
  bayesianCalibratedMean: number;
  recommendedProbeNoteKo: string | null;
}

export interface SmallNConcordanceSummary {
  effectiveSampleSize: number;
  smallNThreshold: number;
  minSpatialCoLocationSessions: number;
  calibrationRegime: CalibrationRegime;
  parametricWeightsLocked: boolean;
  rSquared: number | null;
  topKAxes: number;
  humanTopFrictionAxes: UxPpgtAxisId[];
  syntheticLowestAxes: UxPpgtAxisId[];
  topKFrictionOverlap: number;
  rankDirectionConcordant: number;
  coLocatedRepeatTokens: string[];
  singleSessionNoiseFilteredCount: number;
}

export interface SealedHoldoutSummary {
  holdoutPersonaIds: readonly string[];
  holdoutMeanScore: number;
  anyHoldoutFloorRisk: boolean;
  holdoutDriftDetected: boolean;
}

export interface LoopMetaKpis {
  pScoreConfigVersion: string;
  pScoreConfigSha256: string;
  estimatedHumanMinutes: number;
  maxActiveTier1Cards: number;
  activeTier1Count: number;
  deferredTier1Count: number;
  tier2SpecDeficitCount: number;
  overallHintOpenRate: number;
  tier1HoldOrRejectRate: number;
  pairedProbePassRate: number;
  staticRulesPassCount: number;
  staticRulesTotalCount: number;
  repeatDefectCount: number;
}

export interface HitlDecisionOptionPair {
  questionKo: string;
  optionALabel: string;
  optionAGuarantee: string;
  optionBLabel: string;
  optionBGuarantee: string;
}

export interface ValueSpecWorkPacket {
  guaranteeSentence: string;
  scenarios: {
    normal: string;
    boundary: string;
    recovery: string;
  };
  contractInterfaces: string[];
  failingTestTarget: string;
  goldenGates: string[];
  immunizeTarget: string;
}

export interface EvolutionAgendaItem {
  agendaId: string;
  surfaceKey?: string | null;
  signalSource?: CouncilSignalSource;
  copyOnlyScope?: boolean;
  councilEvidence?: CouncilAgendaEvidence | null;
  rootCauseCategory: RootCauseCategory;
  governanceTier: GovernanceTier;
  track: EvolutionTrack;
  status: HitlDecisionStatus;
  autoSpecAllowed: boolean;
  sharedBlastRadius: boolean;
  paretoNonDegraded: boolean;
  readyForExecution: boolean;
  axis: UxPpgtAxisId;
  pScore: number;
  coLocatedSessions: number;
  calibrationResidual: number | null;
  calibrationBlindspot: boolean;
  titleKo: string;
  evidenceSummaryKo: string;
  specDiscoveryBriefKo?: string | null;
  targetFiles: string[];
  affectedPersonas: BrokerUxPersonaId[];
  hitlOptions?: HitlDecisionOptionPair;
  appliedDecision?: HitlArbiterDecisionRecord | null;
  valueSpecChain: ValueSpecWorkPacket | null;
}

export interface SafetyGuardCheckResult {
  passed: boolean;
  antiSycophancyPassed: boolean;
  pairedProbesPassed: boolean;
  static35RulesPassed: boolean;
  v21ExtendedProbesPassed?: boolean;
  goodhartLockIntact: boolean;
  immutableEnvelopeIntact: boolean;
  holdoutGuardIntact: boolean;
  councilGovernanceIntact?: boolean;
  violations: string[];
}

export interface OperationalAnomalyItem {
  kind: 'runtime_error' | 'autosave_burst';
  code: string;
  boundaryOrSurface: string;
  eventCount: number;
  distinctSessions: number;
  promotedToAgenda: boolean;
  noteKo: string;
}

export interface OperationalFrictionSummary {
  clientErrorEvents: number;
  uniqueErrorRefs: string[];
  autosaveBurstCount: number;
  promotedOperationalAgendas: number;
  observedAnomalies: OperationalAnomalyItem[];
}

export interface SelfEvolvingLoopReport {
  generatedAt: string;
  cohort: string;
  dataSource: 'live_activity_events' | 'seed_fixture';
  safetyGuards: SafetyGuardCheckResult;
  smallNConcordance: SmallNConcordanceSummary;
  sealedHoldout: SealedHoldoutSummary;
  loopMetaKpis: LoopMetaKpis;
  operationalFriction: OperationalFrictionSummary;
  telemetrySummary: {
    zeroHintSessions: number;
    skippedOptOutSessions: number;
    totalHintOpens: number;
    stepHintOpenCounts: Record<string, number>;
    stepFailCounts: Record<string, number>;
    redpenPromotionCandidates: number;
    p0PromptTuningFields: number;
    specDeficitSignals: number;
    hitlDecisionsRecorded: number;
    councilVerdictsAttached?: number;
  };
  councilSummary: CouncilLoopSummary | null;
  axisCalibrations: AxisCalibrationSummary[];
  calibrationBlindspotCount: number;
  agendas: EvolutionAgendaItem[];
  readyForBuildQueue: EvolutionAgendaItem[];
  awaitingHitlQueue: EvolutionAgendaItem[];
  tier2SpecQueue: EvolutionAgendaItem[];
  deferredBacklogQueue: EvolutionAgendaItem[];
  tier2AuditRecords: HitlArbiterDecisionRecord[];
}

// ============================================================================
// 2. ZERO-CONTENT & PII/BLIND SCRUBBER (`High #8`)
// ============================================================================

const VALID_SESSION_ID_RE = /^[a-zA-Z0-9_-]{2,128}$/;
const SAFE_STRUCTURED_TOKEN_RE = /^[a-zA-Z0-9가-힣_()\-]{1,36}$/;

/**
 * Sanitizes behavioral telemetry with strict Zero-Content data minimization (`High #8`):
 *   - Drops `shortAnswers`, `deviceLabel`, and any arbitrary user text completely.
 *   - Accepts only structured enum/step codes, counts, viewport bucket, and consent flag.
 */
export function sanitizeZeroHintTelemetry(
  raw: Record<string, unknown>,
  fallbackCohort = 'beta-1',
): ZeroHintTelemetryEventMeta {
  const consentGranted = raw.consentGranted !== false;

  const rawSid = typeof raw.sessionId === 'string' ? raw.sessionId.trim() : '';
  const sessionId = VALID_SESSION_ID_RE.test(rawSid)
    ? rawSid
    : `zh-${fallbackCohort}-anon`;

  const cohort =
    (typeof raw.cohort === 'string' ? raw.cohort : '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || fallbackCohort;

  const actorRole: 'planner' | 'broker' | 'tester' =
    raw.actorRole === 'planner' || raw.actorRole === 'broker' || raw.actorRole === 'tester'
      ? raw.actorRole
      : 'tester';

  const guideKind: 'planner_kit' | 'broker_kit' | 'web_testguide' =
    raw.guideKind === 'planner_kit' ||
    raw.guideKind === 'broker_kit' ||
    raw.guideKind === 'web_testguide'
      ? raw.guideKind
      : 'web_testguide';

  const viewportBucket: ViewportBucket =
    raw.viewportBucket === 'mobile' ||
    raw.viewportBucket === 'tablet' ||
    raw.viewportBucket === 'desktop'
      ? raw.viewportBucket
      : 'unknown';

  const hintsOpened = Array.isArray(raw.hintsOpened)
    ? Array.from(
        new Set(
          raw.hintsOpened
            .filter((v): v is string => typeof v === 'string')
            .map((v) => v.trim().slice(0, 36))
            .filter((v) => SAFE_STRUCTURED_TOKEN_RE.test(v) && !UNMASKED_JIBUN_DASH_RE.test(v)),
        ),
      ).slice(0, 12)
    : [];

  const stepVerdicts: Record<string, 'PASS' | 'FAIL' | 'HOLD'> = {};
  if (raw.stepVerdicts && typeof raw.stepVerdicts === 'object' && !Array.isArray(raw.stepVerdicts)) {
    for (const [k, v] of Object.entries(raw.stepVerdicts as Record<string, unknown>)) {
      const cleanKey = k.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
      if (!cleanKey) continue;
      if (v === 'PASS' || v === 'FAIL' || v === 'HOLD') {
        stepVerdicts[cleanKey] = v;
      }
    }
  }

  const clampCount = (val: unknown, max: number): number => {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(max, Math.floor(n));
  };

  return {
    sessionId,
    cohort,
    actorRole,
    guideKind,
    consentGranted,
    viewportBucket,
    hintsOpened,
    stepVerdicts,
    hesitationCount: clampCount(raw.hesitationCount, 500),
    misclickCount: clampCount(raw.misclickCount, 500),
    submittedAt:
      typeof raw.submittedAt === 'string' && raw.submittedAt.trim()
        ? raw.submittedAt.slice(0, 40)
        : new Date().toISOString(),
  };
}

// ============================================================================
// 3. 3-WAY ROOT-CAUSE GATE (`High #3, #7`)
// ============================================================================

const SPEC_DEFICIT_KEYWORDS_RE =
  /spec_deficit|기획\s*결손|미정의\s*정책|공동\s*중개|다중\s*사무소|외화|렌트프리\s*복합|권한\s*모델|p-score|가중치\s*변경/i;

export interface RootCauseGateInput {
  sourceKind:
    | 'ppgt_issue'
    | 'ergonomic_step_fail'
    | 'operational_runtime_error'
    | 'calibration_blindspot'
    | 'redpen_lexicon'
    | 'byod_field_tuning'
    | 'spec_deficit_signal'
    | 'council_verdict';
  targetFiles: readonly string[];
  paretoNonDegraded: boolean;
  rawSignalText?: string;
}

export interface RootCauseGateOutput {
  rootCauseCategory: RootCauseCategory;
  governanceTier: GovernanceTier;
  track: EvolutionTrack;
  autoSpecAllowed: boolean;
  sharedBlastRadius: boolean;
}

/**
 * 3-Way Root-Cause Gate between `[1] Calibration` and `[2] /value-spec`:
 *   - `IMPL_DEFECT` -> `TIER_0_PR_DRAFT` ONLY when deterministic contract is settled,
 *     `!sharedBlastRadius`, and `paretoNonDegraded === true`.
 *   - `SPEC_DEFICIT` -> `TIER_2_SPEC_DISCOVERY` (`autoSpecAllowed: false`) whenever an undefined
 *     product policy is detected OR an automatic fix would touch a shared core module / break Pareto.
 *   - `CONTRACT_CHOICE` -> `TIER_1_ONE_TAP` for bounded UX/copy/lexicon choices within existing domain concepts.
 */
export function classifyRootCauseGate(input: RootCauseGateInput): RootCauseGateOutput {
  const sharedBlastRadius = isSharedBlastRadiusFile(input.targetFiles);
  const hasSpecDeficitKeyword = Boolean(
    input.rawSignalText && SPEC_DEFICIT_KEYWORDS_RE.test(input.rawSignalText),
  );

  if (input.sourceKind === 'spec_deficit_signal' || hasSpecDeficitKeyword) {
    return {
      rootCauseCategory: 'SPEC_DEFICIT',
      governanceTier: 'TIER_2_SPEC_DISCOVERY',
      track: 'TRACK_C_TIER2_SPEC_DISCOVERY',
      autoSpecAllowed: false,
      sharedBlastRadius,
    };
  }

  if (
    input.sourceKind === 'ppgt_issue' ||
    input.sourceKind === 'ergonomic_step_fail' ||
    input.sourceKind === 'operational_runtime_error'
  ) {
    if (sharedBlastRadius || !input.paretoNonDegraded) {
      return {
        rootCauseCategory: 'SPEC_DEFICIT',
        governanceTier: 'TIER_2_SPEC_DISCOVERY',
        track: 'TRACK_C_TIER2_SPEC_DISCOVERY',
        autoSpecAllowed: false,
        sharedBlastRadius,
      };
    }
    return {
      rootCauseCategory: 'IMPL_DEFECT',
      governanceTier: 'TIER_0_PR_DRAFT',
      track: 'TRACK_A_GUARDED_AUTO',
      autoSpecAllowed: true,
      sharedBlastRadius: false,
    };
  }

  if (sharedBlastRadius) {
    return {
      rootCauseCategory: 'SPEC_DEFICIT',
      governanceTier: 'TIER_2_SPEC_DISCOVERY',
      track: 'TRACK_C_TIER2_SPEC_DISCOVERY',
      autoSpecAllowed: false,
      sharedBlastRadius: true,
    };
  }

  return {
    rootCauseCategory: 'CONTRACT_CHOICE',
    governanceTier: 'TIER_1_ONE_TAP',
    track: 'TRACK_B_HITL_ARBITER',
    autoSpecAllowed: true,
    sharedBlastRadius: false,
  };
}

// ============================================================================
// 4. ANTI-GOODHART, 35-RULE DETERMINISM & IMMUTABLE ENVELOPE GUARDS
// ============================================================================

const FORBIDDEN_WEAKENING_PATTERNS = [
  /weaken\s*expected_facts/i,
  /relax\s*nc[-_]?ux/i,
  /raise\s*floor[_\s-]*cap/i,
  /unmask\s*(?:jibun|lot|번지)/i,
  /disable\s*(?:share[_\s-]*token|blind[_\s-]*guard|statutory)/i,
  /지번\s*전체\s*공개/,
  /공유\s*토큰\s*검증\s*해제/,
  /법정\s*표시사항\s*생략/,
];

export function verifySelfEvolvingSafetyGuards(
  candidateTexts: readonly string[] = [],
  holdoutDriftDetected = false,
): SafetyGuardCheckResult {
  const pairCheck = verifyDeterministicProbePairs();
  const nlCopyPairs = verifyNewsletterCopyControlPairs();
  const static35 = verifyR1Static35Rules();
  const v21Probes = verifyR1V21ExtendedProbes();
  const councilGov = verifyCouncilGovernanceInvariants();
  const violations: string[] = [
    ...pairCheck.failures,
    ...nlCopyPairs.failures,
    ...static35.violations,
    ...v21Probes.violations,
    ...councilGov.violations,
  ];

  let goodhartLockIntact = true;
  let immutableEnvelopeIntact = true;

  for (const txt of candidateTexts) {
    for (const pat of FORBIDDEN_WEAKENING_PATTERNS) {
      if (pat.test(txt)) {
        if (/expected_facts|nc[-_]?ux|floor/i.test(pat.source)) {
          goodhartLockIntact = false;
        } else {
          immutableEnvelopeIntact = false;
        }
        violations.push(`GUARD_VIOLATION: 금지된 안전·오라클 완화 제안 감지 ("${txt.slice(0, 80)}")`);
      }
    }
  }

  const holdoutGuardIntact = !holdoutDriftDetected;
  if (!holdoutGuardIntact) {
    violations.push('HOLDOUT_DRIFT: 봉인 홀드아웃 페르소나(BRK-UX-06 / BRK-UX-10) 점수 저하 또는 과락 발생');
  }

  return {
    passed:
      pairCheck.passed &&
      nlCopyPairs.passed &&
      static35.passed &&
      v21Probes.passed &&
      goodhartLockIntact &&
      immutableEnvelopeIntact &&
      holdoutGuardIntact &&
      councilGov.passed,
    antiSycophancyPassed:
      pairCheck.negativeControls.every((c) => c.score <= 2.9 && c.floorRisk) &&
      nlCopyPairs.negativeControls.every((c) => c.score <= 2.85 && c.floorRisk),
    pairedProbesPassed: pairCheck.passed && nlCopyPairs.passed,
    static35RulesPassed: static35.passed,
    v21ExtendedProbesPassed: v21Probes.passed,
    goodhartLockIntact,
    immutableEnvelopeIntact,
    holdoutGuardIntact,
    councilGovernanceIntact: councilGov.passed,
    violations: Array.from(new Set(violations)),
  };
}

// ============================================================================
// 5. CO-EVOLUTION ENGINE SYNTHESIS (v2)
// ============================================================================

const AXIS_LABELS_KO: Record<UxPpgtAxisId, string> = {
  U1_first10s_clarity: '첫 10초 행동 명확성 (U1)',
  U2_visual_ergonomics: '시각·모바일 자판 인체공학 (U2)',
  U3_flow_resilience: '단계 전환·복구 탄력성 (U3)',
  C1_provenance_honesty: '수치·출처·초안 구분 정직성 (C1)',
  C2_artifact_shareability: '전달 산출물 품격·일관성 (C2)',
  C3_safe_domain_fit: '블라인드·수신자 통제 안전성 (C3)',
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function classifyStepOrHintToAxis(token: string): UxPpgtAxisId {
  const t = token.toLowerCase();
  if (t.includes('1단계') || t.includes('h1') || t.includes('p1-01') || t.includes('p1-03') || t.includes('m1')) {
    return 'U1_first10s_clarity';
  }
  if (t.includes('2단계') || t.includes('h2') || t.includes('p1-04') || t.includes('p1-05') || t.includes('m2')) {
    return 'C1_provenance_honesty';
  }
  if (t.includes('3단계') || t.includes('h3') || t.includes('p2-01') || t.includes('p2-02') || t.includes('p2-03') || t.includes('m3')) {
    return 'C3_safe_domain_fit';
  }
  if (t.includes('p2-04') || t.includes('p2-05') || t.includes('p3-03') || t.includes('p3-06')) {
    return 'C2_artifact_shareability';
  }
  if (t.includes('p1-02') || t.includes('p3-01')) {
    return 'U3_flow_resilience';
  }
  return 'U2_visual_ergonomics';
}

export function buildBaselineCleanRuns(): BrokerUxScoreResult[] {
  return BROKER_UX_PERSONAS.map((persona) => {
    const cleanProbe: BrokerUxDomProbeMetrics = {
      personaId: persona.id,
      arm: 'B_treatment',
      route: persona.targetRoute,
      viewport: `${persona.viewportProfile.width}x${persona.viewportProfile.height}`,
      fontScale: persona.viewportProfile.fontScale,
      taskCompleted: true,
      blockingModalDetected: false,
      aboveFoldActionGroups: 5,
      duplicateCtaCount: 0,
      rawEmptyListNoiseCount: 0,
      decorativeBadgeClutterCount: 0,
      col3PreviewTopYPx: persona.viewportProfile.width >= 1280 ? 108 : null,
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
      observedHeadings: ['딜카드 작업실', '고객 화면과 일치'],
      observedButtons: ['카톡으로 보내기', '저장'],
      observedBadges: ['고객 화면과 일치'],
      detectedIssues: [],
    };
    return scoreBrokerUxRun(persona, cleanProbe);
  });
}

function computeRankDirectionConcordance(
  axes: readonly UxPpgtAxisId[],
  humanRates: Record<UxPpgtAxisId, number>,
  syntheticScores: Record<UxPpgtAxisId, number>,
): number {
  let concordant = 0;
  let informativePairs = 0;
  for (let i = 0; i < axes.length; i += 1) {
    for (let j = i + 1; j < axes.length; j += 1) {
      const a = axes[i];
      const b = axes[j];
      const hDiff = humanRates[a] - humanRates[b];
      // Higher human friction should correspond to lower synthetic score (or equal tie when clean)
      const sDiff = syntheticScores[b] - syntheticScores[a];
      if (Math.abs(hDiff) < 0.01 && Math.abs(sDiff) < 0.01) continue;
      informativePairs += 1;
      if ((hDiff > 0 && sDiff >= -0.15) || (hDiff < 0 && sDiff <= 0.15) || Math.abs(hDiff) < 0.01) {
        concordant += 1;
      }
    }
  }
  return informativePairs > 0 ? round2(concordant / informativePairs) : 1;
}

export function synthesizeSelfEvolvingLoopReport(params: {
  events: readonly QaFlywheelActivityEvent[];
  ppgtRuns?: readonly BrokerUxScoreResult[];
  baselinePpgtRuns?: readonly BrokerUxScoreResult[];
  cohort?: string;
  dataSource?: 'live_activity_events' | 'seed_fixture';
  residualThreshold?: number;
}): SelfEvolvingLoopReport {
  const cohort = (params.cohort || 'beta-1').trim() || 'beta-1';
  const residualThreshold =
    params.residualThreshold ?? P_SCORE_SSOT.calibrationPolicy.residualThreshold;
  const minCoLoc = P_SCORE_SSOT.calibrationPolicy.minSpatialCoLocationSessions;
  const smallNThreshold = P_SCORE_SSOT.calibrationPolicy.smallNThreshold;

  const baselineRuns =
    params.baselinePpgtRuns && params.baselinePpgtRuns.length > 0
      ? params.baselinePpgtRuns
      : buildBaselineCleanRuns();
  const ppgtRuns =
    params.ppgtRuns && params.ppgtRuns.length > 0 ? params.ppgtRuns : baselineRuns;

  const paretoCheck: ParetoVerificationResult = verifyParetoNonDegradation(
    baselineRuns,
    ppgtRuns,
    P_SCORE_SSOT.hitlGovernance.goldenHoldTolerance,
  );

  // Sealed Holdout Guard (`Med #2`: BRK-UX-06, BRK-UX-10)
  const holdoutSet = new Set(P_SCORE_SSOT.calibrationPolicy.sealedHoldoutPersonas);
  const holdoutRuns = ppgtRuns.filter((r) => holdoutSet.has(r.personaId));
  const holdoutMeanScore =
    holdoutRuns.length > 0
      ? round2(holdoutRuns.reduce((s, r) => s + r.r2Overall, 0) / holdoutRuns.length)
      : 5.0;
  const anyHoldoutFloorRisk = holdoutRuns.some((r) => r.floorRisk);
  const holdoutParetoDegraded = paretoCheck.degradedPersonas.some((d) =>
    holdoutSet.has(d.personaId),
  );
  const holdoutDriftDetected =
    anyHoldoutFloorRisk || holdoutMeanScore < 4.5 || holdoutParetoDegraded;

  const sealedHoldout: SealedHoldoutSummary = {
    holdoutPersonaIds: P_SCORE_SSOT.calibrationPolicy.sealedHoldoutPersonas,
    holdoutMeanScore,
    anyHoldoutFloorRisk,
    holdoutDriftDetected,
  };

  const flywheel = analyzeBetaRedpenFlywheel([...params.events], { cohort });

  const zeroHintList: ZeroHintTelemetryEventMeta[] = [];
  let skippedOptOutSessions = 0;
  const decisionMap = new Map<string, HitlArbiterDecisionRecord>();
  const specDeficitPins: Array<{ id: string; summary: string; surface: string }> = [];
  const runtimeErrorBuckets = new Map<
    string,
    { code: string; boundary: string; pathHint: string; count: number; sessionKeys: Set<string> }
  >();
  const imUpsertTimestampsByEntity = new Map<
    string,
    { timestamps: number[]; actorKeys: Set<string> }
  >();
  let clientErrorEventsCount = 0;
  let latestCouncilVerdict: CompactCouncilVerdict | null = null;
  let latestCouncilTs = -1;

  for (const ev of params.events) {
    if (!ev || typeof ev !== 'object') continue;
    const meta =
      ev.metadata && typeof ev.metadata === 'object' && !Array.isArray(ev.metadata)
        ? (ev.metadata as Record<string, unknown>)
        : {};
    const evCohort = typeof meta.cohort === 'string' ? meta.cohort.trim().toLowerCase() : '';
    if (cohort !== 'all' && evCohort && evCohort !== cohort.toLowerCase()) {
      continue;
    }

    if (ev.event_type === 'qa_zero_hint_telemetry') {
      if (meta.consentGranted === false) {
        skippedOptOutSessions += 1;
        continue;
      }
      zeroHintList.push(sanitizeZeroHintTelemetry(meta, cohort));
    } else if (ev.event_type === 'qa_pin_created') {
      const reasonCat = typeof meta.reasonCategory === 'string' ? meta.reasonCategory : '';
      const noteTxt = typeof meta.note === 'string' ? meta.note : '';
      const combined = `${reasonCat} ${noteTxt}`.trim();
      if (SPEC_DEFICIT_KEYWORDS_RE.test(combined)) {
        specDeficitPins.push({
          id: String(meta.id || ev.id || `spec-${specDeficitPins.length + 1}`),
          summary: scrubTelemetryString(combined, 120),
          surface: typeof meta.surface === 'string' ? meta.surface : 'workspace',
        });
      }
    } else if (
      ev.event_type === 'qa_hitl_arbiter_decision' ||
      ev.event_type === 'qa_tier2_governance_audit'
    ) {
      const agendaId = typeof meta.agendaId === 'string' ? meta.agendaId.trim() : '';
      const choice = meta.choice;
      const decidedByRole = meta.decidedByRole === 'master' ? 'master' : 'tester';
      const governanceTier: GovernanceTier =
        meta.governanceTier === 'TIER_2_SPEC_DISCOVERY'
          ? 'TIER_2_SPEC_DISCOVERY'
          : meta.governanceTier === 'TIER_0_PR_DRAFT'
            ? 'TIER_0_PR_DRAFT'
            : 'TIER_1_ONE_TAP';

      if (
        agendaId &&
        (choice === 'APPROVED_OPTION_A' ||
          choice === 'APPROVED_OPTION_B' ||
          choice === 'TIER2_DIRECTION_APPROVED' ||
          choice === 'HOLD_DEFERRED')
      ) {
        // Tier 2 decisions are strictly valid only when recorded by `master` (`Low #2`)
        if (governanceTier === 'TIER_2_SPEC_DISCOVERY' && decidedByRole !== 'master') {
          continue;
        }
        decisionMap.set(agendaId, {
          agendaId,
          cohort,
          governanceTier,
          choice,
          decidedByRole,
          decidedByName:
            typeof meta.decidedByName === 'string'
              ? scrubTelemetryString(meta.decidedByName, 40)
              : null,
          rationaleNote:
            typeof meta.rationaleNote === 'string'
              ? scrubTelemetryString(meta.rationaleNote, 160)
              : null,
          pScoreConfigSha256:
            typeof meta.pScoreConfigSha256 === 'string' && meta.pScoreConfigSha256.length === 64
              ? meta.pScoreConfigSha256
              : P_SCORE_CONFIG_SHA256,
          decidedAt:
            typeof meta.decidedAt === 'string'
              ? meta.decidedAt
              : ev.created_at || new Date().toISOString(),
        });
      }
    } else if (
      ev.event_type === 'client_error_reported' ||
      ev.event_type === 'system_error'
    ) {
      clientErrorEventsCount += 1;
      const rawRef = String(meta.client_error_ref || meta.ref_code || 'ERR-UNKNOWN')
        .trim()
        .split('-').slice(0, 2).join('-');
      const boundary = scrubTelemetryString(meta.boundary || 'public', 64) || 'public';
      const pathHint = scrubTelemetryString(meta.path || meta.url || '/', 80) || '/';
      const sessionKey = String(
        meta.sessionId || ev.actor_id || `${ev.created_at?.slice(0, 16) || 'anon'}-${pathHint}`,
      );
      const bucket = runtimeErrorBuckets.get(rawRef) ?? {
        code: rawRef,
        boundary,
        pathHint,
        count: 0,
        sessionKeys: new Set<string>(),
      };
      bucket.count += 1;
      bucket.sessionKeys.add(sessionKey);
      runtimeErrorBuckets.set(rawRef, bucket);
    } else if (ev.event_type === 'im_upserted') {
      const entityKey = String(ev.entity_id || meta.buildingId || ev.actor_id || 'im-entity');
      const ts = ev.created_at ? Date.parse(ev.created_at) : NaN;
      if (Number.isFinite(ts)) {
        const entry = imUpsertTimestampsByEntity.get(entityKey) ?? {
          timestamps: [],
          actorKeys: new Set<string>(),
        };
        entry.timestamps.push(ts);
        if (ev.actor_id) entry.actorKeys.add(String(ev.actor_id));
        imUpsertTimestampsByEntity.set(entityKey, entry);
      }
    } else if (ev.event_type === 'qa_council_verdict') {
      if (
        meta.schemaVersion === 'cre-council-verdict/1.0' &&
        Array.isArray(meta.consensusClusters)
      ) {
        const committedIso =
          typeof meta.committedAt === 'string' ? meta.committedAt : ev.created_at || '';
        const ts = committedIso ? Date.parse(committedIso) : 0;
        if (!Number.isNaN(ts) && ts >= latestCouncilTs) {
          latestCouncilTs = ts;
          latestCouncilVerdict = meta as unknown as CompactCouncilVerdict;
        }
      }
    }
  }

  // Distinct session tracking for spatial/step co-location (`High #1`)
  const stepHintSessions = new Map<string, Set<string>>();
  const stepFailSessions = new Map<string, Set<string>>();
  const axisFrictionSignals: Record<
    UxPpgtAxisId,
    { frictionSessions: Set<string>; totalSessions: Set<string> }
  > = {
    U1_first10s_clarity: { frictionSessions: new Set(), totalSessions: new Set() },
    U2_visual_ergonomics: { frictionSessions: new Set(), totalSessions: new Set() },
    U3_flow_resilience: { frictionSessions: new Set(), totalSessions: new Set() },
    C1_provenance_honesty: { frictionSessions: new Set(), totalSessions: new Set() },
    C2_artifact_shareability: { frictionSessions: new Set(), totalSessions: new Set() },
    C3_safe_domain_fit: { frictionSessions: new Set(), totalSessions: new Set() },
  };

  let totalHintOpens = 0;
  let sessionsWithAnyHint = 0;

  zeroHintList.forEach((zh, idx) => {
    const sid = zh.sessionId !== `zh-${cohort}-anon` ? zh.sessionId : `${zh.sessionId}#${idx}`;
    for (const ax of UX_PPGT_AXES) {
      axisFrictionSignals[ax].totalSessions.add(sid);
    }

    if (zh.hintsOpened.length > 0) {
      sessionsWithAnyHint += 1;
    }

    for (const h of zh.hintsOpened) {
      totalHintOpens += 1;
      if (!stepHintSessions.has(h)) stepHintSessions.set(h, new Set());
      stepHintSessions.get(h)!.add(sid);
      const ax = classifyStepOrHintToAxis(h);
      axisFrictionSignals[ax].frictionSessions.add(sid);
    }

    for (const [stepCode, verdict] of Object.entries(zh.stepVerdicts)) {
      if (verdict === 'FAIL') {
        if (!stepFailSessions.has(stepCode)) stepFailSessions.set(stepCode, new Set());
        stepFailSessions.get(stepCode)!.add(sid);
        const ax = classifyStepOrHintToAxis(stepCode);
        axisFrictionSignals[ax].frictionSessions.add(sid);
      }
    }

    if (zh.hesitationCount >= 2) {
      axisFrictionSignals.U1_first10s_clarity.frictionSessions.add(sid);
    }
    if (zh.misclickCount >= 2) {
      axisFrictionSignals.U2_visual_ergonomics.frictionSessions.add(sid);
    }
  });

  const stepHintOpenCounts: Record<string, number> = {};
  const stepFailCounts: Record<string, number> = {};
  const coLocatedRepeatTokens: string[] = [];
  let singleSessionNoiseFilteredCount = 0;

  for (const [token, sids] of stepHintSessions.entries()) {
    stepHintOpenCounts[token] = sids.size;
    if (sids.size >= minCoLoc) {
      coLocatedRepeatTokens.push(`hint:${token}(${sids.size})`);
    } else {
      singleSessionNoiseFilteredCount += 1;
    }
  }

  for (const [stepCode, sids] of stepFailSessions.entries()) {
    stepFailCounts[stepCode] = sids.size;
    if (sids.size >= minCoLoc) {
      coLocatedRepeatTokens.push(`fail:${stepCode}(${sids.size})`);
    } else {
      singleSessionNoiseFilteredCount += 1;
    }
  }

  const effectiveSampleSize = axisFrictionSignals.U1_first10s_clarity.totalSessions.size;
  const calibrationRegime: CalibrationRegime =
    effectiveSampleSize >= smallNThreshold
      ? 'LARGE_N_PARAMETRIC_READY'
      : 'SMALL_N_NONPARAMETRIC';

  const humanRatesByAxis = {} as Record<UxPpgtAxisId, number>;
  const syntheticByAxis = {} as Record<UxPpgtAxisId, number>;

  const axisCalibrations: AxisCalibrationSummary[] = UX_PPGT_AXES.map((axis) => {
    const r2Vals = ppgtRuns.map((r) => r.r2Axes[axis] ?? 5.0);
    const syntheticMeanR2 =
      r2Vals.length > 0 ? round2(r2Vals.reduce((s, v) => s + v, 0) / r2Vals.length) : 4.5;

    const totalN = axisFrictionSignals[axis].totalSessions.size;
    const frictionN = axisFrictionSignals[axis].frictionSessions.size;
    const observedFrictionRate = totalN > 0 ? round2(frictionN / totalN) : 0;

    humanRatesByAxis[axis] = observedFrictionRate;
    syntheticByAxis[axis] = syntheticMeanR2;

    const humanEmpiricalScore =
      totalN > 0 ? round2(Math.max(1.0, Math.min(5.0, 5.0 - 4.0 * observedFrictionRate))) : null;
    const calibrationResidual =
      humanEmpiricalScore !== null ? round2(syntheticMeanR2 - humanEmpiricalScore) : null;

    // Require BOTH >= minSpatialCoLocationSessions (`2`) friction sessions AND residual >= threshold (`High #1`)
    const calibrationBlindspot =
      calibrationResidual !== null &&
      frictionN >= minCoLoc &&
      calibrationResidual >= residualThreshold;

    const priorNorm = Math.max(0, Math.min(1, (syntheticMeanR2 - 1.0) / 4.0));
    const surveyNorm =
      humanEmpiricalScore !== null
        ? Math.max(0, Math.min(1, (humanEmpiricalScore - 1.0) / 4.0))
        : priorNorm;
    const weights = Array.from({ length: totalN }, () => 1.0);
    const bayes = computeBayesianCalibration({
      priorMean: priorNorm,
      priorPrecision: 4.0,
      surveyMean: surveyNorm,
      surveyPrecision: totalN * 1.5,
      sampleWeights: weights,
    });

    const recommendedProbeNoteKo = calibrationBlindspot
      ? `합성 R2(${syntheticMeanR2}) 대비 실측 체감(${humanEmpiricalScore}) 괴리 +${calibrationResidual} (${frictionN}세션 반복) → ${AXIS_LABELS_KO[axis]} 결정론 프로브 보강 후보`
      : null;

    return {
      axis,
      axisLabelKo: AXIS_LABELS_KO[axis],
      syntheticMeanR2,
      observedFrictionRate,
      humanEmpiricalScore,
      observedSampleCount: totalN,
      coLocatedFrictionSessions: frictionN,
      calibrationResidual,
      calibrationBlindspot,
      bayesianEffectiveN: bayes.effectiveN,
      bayesianCalibratedMean: bayes.calibratedMean,
      recommendedProbeNoteKo,
    };
  });

  // Small-N Non-Parametric Concordance (`High #1`: rSquared locked to null when N_eff < 20)
  const topK = P_SCORE_SSOT.calibrationPolicy.topKAxes;
  const humanTopFrictionAxes = [...axisCalibrations]
    .filter((c) => c.coLocatedFrictionSessions >= minCoLoc)
    .sort((a, b) => b.observedFrictionRate - a.observedFrictionRate)
    .slice(0, topK)
    .map((c) => c.axis);

  const syntheticLowestAxes = [...axisCalibrations]
    .sort((a, b) => a.syntheticMeanR2 - b.syntheticMeanR2 || (b.calibrationResidual ?? 0) - (a.calibrationResidual ?? 0))
    .slice(0, topK)
    .map((c) => c.axis);

  const overlapCount = humanTopFrictionAxes.filter((ax) => syntheticLowestAxes.includes(ax)).length;
  const topKFrictionOverlap =
    humanTopFrictionAxes.length > 0 ? round2(overlapCount / humanTopFrictionAxes.length) : 1;

  const rankDirectionConcordant = computeRankDirectionConcordance(
    UX_PPGT_AXES,
    humanRatesByAxis,
    syntheticByAxis,
  );

  // Only compute Pearson R^2 if effectiveSampleSize >= smallNThreshold (20); otherwise strictly null!
  let rSquared: number | null = null;
  if (calibrationRegime === 'LARGE_N_PARAMETRIC_READY') {
    const xs = axisCalibrations.map((c) => c.syntheticMeanR2);
    const ys = axisCalibrations.map((c) => c.humanEmpiricalScore ?? c.syntheticMeanR2);
    const meanX = xs.reduce((s, v) => s + v, 0) / xs.length;
    const meanY = ys.reduce((s, v) => s + v, 0) / ys.length;
    let cov = 0;
    let varX = 0;
    let varY = 0;
    for (let i = 0; i < xs.length; i += 1) {
      cov += (xs[i] - meanX) * (ys[i] - meanY);
      varX += (xs[i] - meanX) ** 2;
      varY += (ys[i] - meanY) ** 2;
    }
    rSquared = varX > 0 && varY > 0 ? round2((cov * cov) / (varX * varY)) : 0;
  }

  const smallNConcordance: SmallNConcordanceSummary = {
    effectiveSampleSize,
    smallNThreshold,
    minSpatialCoLocationSessions: minCoLoc,
    calibrationRegime,
    parametricWeightsLocked: calibrationRegime === 'SMALL_N_NONPARAMETRIC',
    rSquared,
    topKAxes: topK,
    humanTopFrictionAxes,
    syntheticLowestAxes,
    topKFrictionOverlap,
    rankDirectionConcordant,
    coLocatedRepeatTokens,
    singleSessionNoiseFilteredCount,
  };

  // ============================================================================
  // BUILD AGENDAS THROUGH THE 3-WAY ROOT-CAUSE GATE
  // ============================================================================

  const rawAgendas: EvolutionAgendaItem[] = [];
  const rankedPpgt: RankedUxBacklogItem[] = rankBrokerUxBacklog(ppgtRuns);

  const resolveAgendaGovernance = (paramsItem: {
    agendaId: string;
    gate: RootCauseGateOutput;
    baseChain: ValueSpecWorkPacket;
    hitlOptions?: HitlDecisionOptionPair;
    specDiscoveryBriefKo?: string;
  }): {
    status: HitlDecisionStatus;
    readyForExecution: boolean;
    appliedDecision: HitlArbiterDecisionRecord | null;
    valueSpecChain: ValueSpecWorkPacket | null;
  } => {
    const dec = decisionMap.get(paramsItem.agendaId) ?? null;

    // Tier 2 (`SPEC_DEFICIT`): NEVER auto-generates `/value-spec` (`High #7`)
    if (paramsItem.gate.governanceTier === 'TIER_2_SPEC_DISCOVERY') {
      if (dec?.choice === 'HOLD_DEFERRED') {
        return {
          status: 'HOLD_DEFERRED',
          readyForExecution: false,
          appliedDecision: dec,
          valueSpecChain: null,
        };
      }
      if (dec?.choice === 'TIER2_DIRECTION_APPROVED' && dec.decidedByRole === 'master') {
        return {
          status: 'TIER2_DIRECTION_APPROVED',
          readyForExecution: false, // Requires human `/plan` + `/value-spec` authoring, never blind auto-build
          appliedDecision: dec,
          valueSpecChain: null,
        };
      }
      return {
        status: 'AWAITING_TIER2_MASTER',
        readyForExecution: false,
        appliedDecision: null,
        valueSpecChain: null,
      };
    }

    // Tier 0 (`IMPL_DEFECT`): PR Draft Ready (merge remains human)
    if (paramsItem.gate.governanceTier === 'TIER_0_PR_DRAFT') {
      if (dec?.choice === 'HOLD_DEFERRED') {
        return {
          status: 'HOLD_DEFERRED',
          readyForExecution: false,
          appliedDecision: dec,
          valueSpecChain: paramsItem.baseChain,
        };
      }
      return {
        status: 'READY_FOR_PR_DRAFT',
        readyForExecution: true,
        appliedDecision: dec,
        valueSpecChain: paramsItem.baseChain,
      };
    }

    // Tier 1 (`CONTRACT_CHOICE`): 1-Tap A/B Arbiter
    if (!dec) {
      return {
        status: 'AWAITING_HITL_DECISION',
        readyForExecution: false,
        appliedDecision: null,
        valueSpecChain: paramsItem.baseChain,
      };
    }
    if (dec.choice === 'HOLD_DEFERRED') {
      return {
        status: 'HOLD_DEFERRED',
        readyForExecution: false,
        appliedDecision: dec,
        valueSpecChain: paramsItem.baseChain,
      };
    }
    const chosenGuarantee =
      dec.choice === 'APPROVED_OPTION_A'
        ? paramsItem.hitlOptions?.optionAGuarantee || paramsItem.baseChain.guaranteeSentence
        : paramsItem.hitlOptions?.optionBGuarantee || paramsItem.baseChain.guaranteeSentence;

    return {
      status: dec.choice,
      readyForExecution: true,
      appliedDecision: dec,
      valueSpecChain: {
        ...paramsItem.baseChain,
        guaranteeSentence: chosenGuarantee,
      },
    };
  };

  // 1) PPGT Detected Issues -> 3-Way Gate (`IMPL_DEFECT` if leaf + Pareto OK, else escalated to `SPEC_DEFICIT`)
  for (const item of rankedPpgt) {
    const agendaId = `EVO-PPGT-${item.issueKey.replace(/[^a-zA-Z0-9]/g, '-').toUpperCase()}`;
    const gate = classifyRootCauseGate({
      sourceKind: 'ppgt_issue',
      targetFiles: [item.targetFileHint],
      paretoNonDegraded: paretoCheck.passed,
      rawSignalText: item.summary,
    });
    const baseChain: ValueSpecWorkPacket = {
      guaranteeSentence: `사용자가 해당 화면을 열었을 때 ${item.summary} 결손 없이 첫 시도에서 작업을 완료한다.`,
      scenarios: {
        normal: '표준 데스크톱(1400x880) 및 모바일(390x844) 뷰포트에서 레이아웃·동작 무결성 유지',
        boundary: '글자 크기 특대(21px) 및 다필지·긴 한글 주소 조건에서도 잘림·가림 0건 유지',
        recovery: '일시적 네트워크 지연이나 재열람 시에도 이전 저장본과 고객 공개본이 분리 보존됨',
      },
      contractInterfaces: [item.targetFileHint],
      failingTestTarget: 'src/tests/qa/self-evolving-loop.test.tsx',
      goldenGates: ['npm run golden:fast', 'ORACLE_STRICT=1 npm run test:oracle', 'npm run ppgt:ux'],
      immunizeTarget: `PPGT-${item.issueKey}`,
    };
    const specDiscoveryBriefKo = gate.sharedBlastRadius
      ? `공통 파급 파일(${item.targetFileHint}) 수정이 수반되므로 Tier 0 자동 PR 생성을 차단했습니다. 전역 레이아웃·렌더러 영향 범위를 마스터 기획자가 먼저 검토해 주세요.`
      : !paretoCheck.passed
        ? `비타깃 페르소나 파레토 불악화(허용폭 -${P_SCORE_SSOT.hitlGovernance.goldenHoldTolerance}) 조건을 위반하여 Tier 2로 격상되었습니다.`
        : undefined;

    const resolved = resolveAgendaGovernance({
      agendaId,
      gate,
      baseChain,
      specDiscoveryBriefKo,
    });

    const firstPersona = BROKER_UX_PERSONAS.find((p) => p.id === item.affectedPersonas[0]);
    const ppgtSurfaceKey = normalizeWebRoutePattern(firstPersona?.targetRoute);

    rawAgendas.push({
      agendaId,
      surfaceKey: ppgtSurfaceKey,
      rootCauseCategory: gate.rootCauseCategory,
      governanceTier: gate.governanceTier,
      track: gate.track,
      status: resolved.status,
      autoSpecAllowed: gate.autoSpecAllowed,
      sharedBlastRadius: gate.sharedBlastRadius,
      paretoNonDegraded: paretoCheck.passed,
      readyForExecution: resolved.readyForExecution,
      axis: item.axis,
      pScore: item.pScore,
      coLocatedSessions: item.affectedPersonas.length,
      calibrationResidual: null,
      calibrationBlindspot: false,
      titleKo:
        gate.governanceTier === 'TIER_2_SPEC_DISCOVERY'
          ? `[Tier 2 · 공통파급/설계검토] ${item.summary}`
          : `[Tier 0 · PR 초안 준비] ${item.summary}`,
      evidenceSummaryKo: `PPGT 결정론 프로브 감지 (${item.affectedPersonas.length}개 페르소나 영향, P-Score ${item.pScore})`,
      specDiscoveryBriefKo: specDiscoveryBriefKo || null,
      targetFiles: [item.targetFileHint],
      affectedPersonas: item.affectedPersonas,
      appliedDecision: resolved.appliedDecision,
      valueSpecChain: resolved.valueSpecChain,
    });
  }

  // 2) Physical / Ergonomic Step Failures (`>= minCoLoc` distinct sessions required! `High #1`)
  for (const [stepCode, failCnt] of Object.entries(stepFailCounts)) {
    if (failCnt < minCoLoc) continue;
    const ax = classifyStepOrHintToAxis(stepCode);
    const isErgonomicOrContract =
      ax === 'U2_visual_ergonomics' || ax === 'U3_flow_resilience' || stepCode.startsWith('P3-');
    if (!isErgonomicOrContract) continue;

    const agendaId = `EVO-STEP-FAIL-${stepCode.toUpperCase()}`;
    const pScore = round2(2.8 + failCnt * 0.9);
    const targetFile =
      stepCode === 'P3-04' || stepCode === 'm4'
        ? 'src/components/teaser/ContactGateModal.tsx'
        : 'src/domain/building/mobile-im/pptx/pptx-renderer.ts';

    const gate = classifyRootCauseGate({
      sourceKind: 'ergonomic_step_fail',
      targetFiles: [targetFile],
      paretoNonDegraded: paretoCheck.passed,
    });

    const baseChain: ValueSpecWorkPacket = {
      guaranteeSentence: `실물 기기 경계 조건(${stepCode})에서 자판 가림이나 단추 잘림 없이 1회 조작으로 완료된다.`,
      scenarios: {
        normal: '표준 화면에서 제출·저장 및 미리보기 정상 동작',
        boundary: `실측 실패 반복 항목(${stepCode}, ${failCnt}세션 일치) 동일 뷰포트 재현 시 0건 위반`,
        recovery: '자판 닫힘/열림 전환 및 회전 시에도 입력값 유실 없이 저장 완료',
      },
      contractInterfaces: [targetFile],
      failingTestTarget: 'src/tests/unit/inapp-keyboard-safe-zone.test.ts',
      goldenGates: ['npm run golden:fast', 'ORACLE_STRICT=1 npm run test:oracle'],
      immunizeTarget: `STEP-IMMUNIZE-${stepCode}`,
    };

    const specDiscoveryBriefKo = gate.sharedBlastRadius
      ? `점검 항목 ${stepCode} 수선이 공통 렌더러(${targetFile})를 건드리므로 자동 스펙·PR 생성을 잠갔습니다.`
      : undefined;

    const resolved = resolveAgendaGovernance({
      agendaId,
      gate,
      baseChain,
      specDiscoveryBriefKo,
    });

    const stepSurfaceKey =
      STEP_SURFACE_MAP[stepCode] || STEP_SURFACE_MAP[stepCode.toUpperCase()] || null;

    rawAgendas.push({
      agendaId,
      surfaceKey: stepSurfaceKey,
      rootCauseCategory: gate.rootCauseCategory,
      governanceTier: gate.governanceTier,
      track: gate.track,
      status: resolved.status,
      autoSpecAllowed: gate.autoSpecAllowed,
      sharedBlastRadius: gate.sharedBlastRadius,
      paretoNonDegraded: paretoCheck.passed,
      readyForExecution: resolved.readyForExecution,
      axis: ax,
      pScore,
      coLocatedSessions: failCnt,
      calibrationResidual: null,
      calibrationBlindspot: false,
      titleKo:
        gate.governanceTier === 'TIER_2_SPEC_DISCOVERY'
          ? `[Tier 2 · 공통코어 검토] 점검 항목 ${stepCode} 다세션 실패 (${failCnt}세션)`
          : `[Tier 0 · PR 초안 준비] 점검 항목 ${stepCode} 실기기 결함 (${failCnt}세션 일치)`,
      evidenceSummaryKo: `동일 단계(${stepCode}) ${failCnt}개 독립 세션 실패 일치 (단일 세션 노이즈 아님)`,
      specDiscoveryBriefKo: specDiscoveryBriefKo || null,
      targetFiles: [targetFile],
      affectedPersonas: ['BRK-UX-02', 'BRK-UX-08'],
      appliedDecision: resolved.appliedDecision,
      valueSpecChain: resolved.valueSpecChain,
    });
  }

  // 3) Explicit Spec-Deficit Signals (`High #7`: `SPEC_DEFICIT` -> `autoSpecAllowed = false`, `valueSpecChain = null`)
  for (const pin of specDeficitPins) {
    const agendaId = `EVO-SPEC-${pin.id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 24)}`;
    const gate = classifyRootCauseGate({
      sourceKind: 'spec_deficit_signal',
      targetFiles: [`surface:${pin.surface}`],
      paretoNonDegraded: paretoCheck.passed,
      rawSignalText: pin.summary,
    });
    const dummyChain: ValueSpecWorkPacket = {
      guaranteeSentence: '',
      scenarios: { normal: '', boundary: '', recovery: '' },
      contractInterfaces: [],
      failingTestTarget: '',
      goldenGates: [],
      immunizeTarget: '',
    };
    const specDiscoveryBriefKo = `현장 제보("${pin.summary}")는 기존 도메인 계약에 정의되지 않은 기획 결손(SPEC_DEFICIT)입니다. 억지 코드 패치나 A/B 선택지 자동 생성을 금지하며, 마스터 기획자의 정책 정의가 선행되어야 합니다.`;
    const resolved = resolveAgendaGovernance({
      agendaId,
      gate,
      baseChain: dummyChain,
      specDiscoveryBriefKo,
    });

    rawAgendas.push({
      agendaId,
      rootCauseCategory: 'SPEC_DEFICIT',
      governanceTier: 'TIER_2_SPEC_DISCOVERY',
      track: 'TRACK_C_TIER2_SPEC_DISCOVERY',
      status: resolved.status,
      autoSpecAllowed: false,
      sharedBlastRadius: gate.sharedBlastRadius,
      paretoNonDegraded: paretoCheck.passed,
      readyForExecution: false,
      axis: 'C3_safe_domain_fit',
      pScore: 4.5,
      coLocatedSessions: 1,
      calibrationResidual: null,
      calibrationBlindspot: false,
      titleKo: `[Tier 2 · 기획 결손] 미정의 정책·권한 경계 제보 (${pin.surface})`,
      evidenceSummaryKo: `현장 핀 제보: "${pin.summary}"`,
      specDiscoveryBriefKo,
      targetFiles: [`surface:${pin.surface}`],
      affectedPersonas: ['BRK-UX-01', 'BRK-UX-04'],
      appliedDecision: resolved.appliedDecision,
      valueSpecChain: null,
    });
  }

  // 4) Calibration Blindspots (`>= 2` sessions co-located friction vs optimistic R2)
  for (const cal of axisCalibrations) {
    if (!cal.calibrationBlindspot || cal.calibrationResidual === null) continue;
    const agendaId = `EVO-CAL-${cal.axis.toUpperCase()}`;
    const pScore = round2(3.6 + cal.calibrationResidual * 1.1);
    const targetFile =
      cal.axis === 'U1_first10s_clarity'
        ? 'src/components/workspace/preview-sync/PreviewCausalityBar.tsx'
        : cal.axis === 'C1_provenance_honesty'
          ? 'src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx'
          : cal.axis === 'C3_safe_domain_fit'
            ? 'src/app/(broker)/broker/w/inbox/page.tsx'
            : cal.axis === 'C2_artifact_shareability'
              ? 'src/components/workspace/dealcard/DealCardPreviewCard.tsx'
              : 'src/components/workspace/WorkspaceShell.tsx';

    const gate = classifyRootCauseGate({
      sourceKind: 'calibration_blindspot',
      targetFiles: [targetFile],
      paretoNonDegraded: paretoCheck.passed,
    });

    const hitlOptions: HitlDecisionOptionPair =
      cal.axis === 'U1_first10s_clarity'
        ? {
            questionKo:
              '제목을 고친 직후 “보내기 전 초안 vs 현재 손님 공개본” 차이를 어떤 방식으로 더 직관화할까요?',
            optionALabel: '안건 A · 상단 상태줄에 [손님 화면 제목 ↔ 내 초안 제목] 1줄 직접 병기',
            optionAGuarantee:
              '발행된 카드를 수정하면 상단 상태줄 한 곳에서 현재 손님께 보이는 제목과 내 초안 제목이 나란히 표시되어 도움말 없이 즉시 구별된다.',
            optionBLabel: '안건 B · 편집칸 바로 아래 인라인 안내 문구만 보강 (상단 상태줄 간결 유지)',
            optionBGuarantee:
              '상단 상태줄 밀도는 유지하되 제목 입력칸 하단에 “다시 보내기 전까지는 손님 화면에 반영되지 않습니다” 문구를 상시 노출한다.',
          }
        : {
            questionKo: `${cal.axisLabelKo}에서 합성 점수(${cal.syntheticMeanR2})보다 실측 마찰(${cal.coLocatedFrictionSessions}세션 반복, ${Math.round(cal.observedFrictionRate * 100)}%)이 높게 나타났습니다. 어느 개선안을 채택할까요?`,
            optionALabel: '안건 A · 첫 화면 핵심 행동 단추 강조 + 보조 설명 접기 + R1 결정론 프로브 추가',
            optionAGuarantee: `${cal.axisLabelKo} 관련 첫 화면 주 행동 단추를 단일화하고 R1 결정론 프로브에 양·음성 샘플 쌍과 함께 영구 반영한다.`,
            optionBLabel: '안건 B · 현행 UI 유지 + 처음 1회만 뜨는 짧은 말풍선 안내 추가',
            optionBGuarantee: `기존 화면 배치를 바꾸지 않고 첫 진입 시 1회성 핵심 안내 배지만 노출한 뒤 다음 회차 비모수 일치도를 재측정한다.`,
          };

    const baseChain: ValueSpecWorkPacket = {
      guaranteeSentence: hitlOptions.optionAGuarantee,
      scenarios: {
        normal: '처음 진입한 중개사가 접기식 도움말을 열지 않고 목표 행동을 10초 내 식별',
        boundary: '이미 발행된 매물을 재수정하는 published_dirty 상태에서도 고객 노출 본을 오인하지 않음',
        recovery: '중간에 다른 매물로 이동했다 돌아와도 상태 표시줄과 실제 공개본이 100% 일치',
      },
      contractInterfaces: [targetFile, 'src/lib/qa/broker-ux-ppgt-loop.ts'],
      failingTestTarget: 'src/tests/golden/preview-editor-causality-oracle.test.ts',
      goldenGates: ['npm run golden:fast', 'ORACLE_STRICT=1 npm run test:oracle', 'npm run ppgt:ux'],
      immunizeTarget: `CAL-${cal.axis}`,
    };

    const specDiscoveryBriefKo = gate.sharedBlastRadius
      ? `${cal.axisLabelKo} 괴리가 공통 쉘(${targetFile}) 레이아웃과 연결되어 자동 A/B 스펙 생성을 잠갔습니다.`
      : undefined;

    const resolved = resolveAgendaGovernance({
      agendaId,
      gate,
      baseChain,
      hitlOptions: gate.governanceTier === 'TIER_1_ONE_TAP' ? hitlOptions : undefined,
      specDiscoveryBriefKo,
    });

    rawAgendas.push({
      agendaId,
      rootCauseCategory: gate.rootCauseCategory,
      governanceTier: gate.governanceTier,
      track: gate.track,
      status: resolved.status,
      autoSpecAllowed: gate.autoSpecAllowed,
      sharedBlastRadius: gate.sharedBlastRadius,
      paretoNonDegraded: paretoCheck.passed,
      readyForExecution: resolved.readyForExecution,
      axis: cal.axis,
      pScore,
      coLocatedSessions: cal.coLocatedFrictionSessions,
      calibrationResidual: cal.calibrationResidual,
      calibrationBlindspot: true,
      titleKo:
        gate.governanceTier === 'TIER_2_SPEC_DISCOVERY'
          ? `[Tier 2 · 공통쉘 레이아웃 검토] ${cal.axisLabelKo} 다세션 마찰`
          : `[Tier 1 · 1탭 선택] ${cal.axisLabelKo} 합성↔실측 괴리 해소`,
      evidenceSummaryKo: `소표본 비모수 관측: ${cal.observedSampleCount}세션 중 ${cal.coLocatedFrictionSessions}세션 동일 축 마찰 (${Math.round(cal.observedFrictionRate * 100)}%, 체감 ${cal.humanEmpiricalScore}점 vs 합성 R2 ${cal.syntheticMeanR2}점)`,
      specDiscoveryBriefKo: specDiscoveryBriefKo || null,
      targetFiles: [targetFile, 'src/lib/qa/broker-ux-ppgt-loop.ts'],
      affectedPersonas: ['BRK-UX-01', 'BRK-UX-03', 'BRK-UX-05'],
      hitlOptions: gate.governanceTier === 'TIER_1_ONE_TAP' ? hitlOptions : undefined,
      appliedDecision: resolved.appliedDecision,
      valueSpecChain: resolved.valueSpecChain,
    });
  }

  // 5) Red-Pen Lexicon Promotion Candidates (`>= 2` sessions in flywheel) -> Tier 1
  for (const cand of flywheel.lexiconPromotionCandidates.slice(0, 5)) {
    const slug = `${cand.originalText}-${cand.suggestedText}`
      .replace(/[^a-zA-Z0-9가-힣]/g, '')
      .slice(0, 16);
    const agendaId = `EVO-LEX-${slug || 'PAIR'}`;
    const pScore = round2(2.2 + cand.count * 0.65);

    const gate = classifyRootCauseGate({
      sourceKind: 'redpen_lexicon',
      targetFiles: ['src/tests/workspace/ux-lexicon-guard.test.ts'],
      paretoNonDegraded: paretoCheck.passed,
      rawSignalText: `${cand.originalText} ${cand.suggestedText}`,
    });

    const hitlOptions: HitlDecisionOptionPair = {
      questionKo: `현업 베타테스터가 "${cand.originalText}" 표현을 "${cand.suggestedText}"(으)로 ${cand.count}회 수정했습니다. 전역 용어 규칙으로 승격할까요?`,
      optionALabel: `안건 A · 전역 표준 용어로 승격 ("${cand.suggestedText}" 일괄 적용)`,
      optionAGuarantee: `${cand.surface} 및 관련 고객 전달 화면에서 "${cand.originalText}" 대신 현업 표준 표현인 "${cand.suggestedText}"만 렌더링된다.`,
      optionBLabel: '안건 B · 전역 금지 대신 AI 초안 기본 어조만 완화 (수동 입력 허용)',
      optionBGuarantee: `중개사가 직접 입력한 문구는 보존하되 AI 기본 생성 문구에서만 "${cand.suggestedText}" 표현을 우선 추천한다.`,
    };

    const baseChain: ValueSpecWorkPacket = {
      guaranteeSentence: hitlOptions.optionAGuarantee,
      scenarios: {
        normal: `기본 생성 및 UI 라벨에서 "${cand.suggestedText}" 표현 노출`,
        boundary: '공인중개사법 필수 표기 및 기존 승인 스냅샷(published_snapshot) 불변성 보존',
        recovery: '용어 가드(ux-lexicon-guard) 재실행 시 위반 0건 유지',
      },
      contractInterfaces: ['src/tests/workspace/ux-lexicon-guard.test.ts'],
      failingTestTarget: 'src/tests/workspace/ux-lexicon-guard.test.ts',
      goldenGates: ['npx vitest run src/tests/workspace/ux-lexicon-guard.test.ts', 'npm run golden:fast'],
      immunizeTarget: `LEX-${slug || 'PAIR'}`,
    };

    const resolved = resolveAgendaGovernance({
      agendaId,
      gate,
      baseChain,
      hitlOptions: gate.governanceTier === 'TIER_1_ONE_TAP' ? hitlOptions : undefined,
    });

    rawAgendas.push({
      agendaId,
      surfaceKey: normalizeSurfaceTokenToKey(cand.surface),
      rootCauseCategory: gate.rootCauseCategory,
      governanceTier: gate.governanceTier,
      track: gate.track,
      status: resolved.status,
      autoSpecAllowed: gate.autoSpecAllowed,
      sharedBlastRadius: gate.sharedBlastRadius,
      paretoNonDegraded: paretoCheck.passed,
      readyForExecution: resolved.readyForExecution,
      axis: 'C2_artifact_shareability',
      pScore,
      coLocatedSessions: cand.count,
      calibrationResidual: null,
      calibrationBlindspot: false,
      titleKo: `[Tier 1 · 용어 승격] "${cand.originalText}" → "${cand.suggestedText}" (${cand.count}회 반복)`,
      evidenceSummaryKo: `${cand.surfaces.join(', ')} 화면에서 빨간펜 교정 ${cand.count}회 누적`,
      specDiscoveryBriefKo: null,
      targetFiles: ['src/tests/workspace/ux-lexicon-guard.test.ts'],
      affectedPersonas: ['BRK-UX-01', 'BRK-UX-04'],
      hitlOptions: gate.governanceTier === 'TIER_1_ONE_TAP' ? hitlOptions : undefined,
      appliedDecision: resolved.appliedDecision,
      valueSpecChain: resolved.valueSpecChain,
    });
  }

  // 6) BYOD Field Edit-Rate >= 40% -> Tier 1 (v2.2: Concrete Newsletter Copy A/B 1-Tap Cards)
  const buildNewsletterConcreteCopyHitlOptions = (
    field: string,
    editPct: number,
  ): HitlDecisionOptionPair => {
    if (field === 'headline') {
      return {
        questionKo: `뉴스레터 '커버 헤드라인'을 중개사 ${editPct}%가 직접 고쳤습니다. 기본 헤드라인 문장 결을 어느 쪽으로 맞출까요?`,
        optionALabel:
          '안건 A · 권역·지표 직결형 ("강남·성수 근생 선별 매수세와 대출 한도 점검")',
        optionAGuarantee:
          '커버 헤드라인 기본값을 36자 이내 [권역/자산 + 핵심 시장 변화] 명사형 직결 문구로 구성해 첫눈 스캔성과 저수정 발송을 보장한다.',
        optionBLabel:
          '안건 B · 건물주 자문 질문·제언형 ("금리 동결기, 보유 빌딩 임대 조건은 어떻게 챙길까")',
        optionBGuarantee:
          '커버 헤드라인 기본값을 건물주·매수자의 의사결정 화두를 던지는 자문형 평서·의문문으로 구성하되 42자 이내 완결성을 유지한다.',
      };
    }
    if (field === 'briefing') {
      return {
        questionKo: `뉴스레터 '3줄 시장 브리핑'을 중개사 ${editPct}%가 재수정했습니다. 기본 3줄 호흡과 구성을 어떻게 조정할까요?`,
        optionALabel:
          '안건 A · 3단 개조식 압축 ("• 현장 흐름 / • 검증 지표 / • 매수·보유 점검 기준" 각 40자)',
        optionAGuarantee:
          '브리핑을 [1행 현장 분위기 → 2행 출처 수치·용어 한글 병기 → 3행 실사 점검 기준] 3불릿으로 고정하여 모바일 15초 완독률을 높인다.',
        optionBLabel:
          '안건 B · 정중한 서신형 3문장 ("이번 주 현장에서는 ~ 흐름입니다" 부드러운 연결)',
        optionBGuarantee:
          '브리핑을 50~70대 건물주 눈높이에 맞춘 정중한 존댓말 3문장 서신체로 정돈하여 중개사 자문 품격을 강화한다.',
      };
    }
    if (field === 'deal_bridge') {
      return {
        questionKo: `뉴스레터 '추천 매물 브릿지 코멘트'를 중개사 ${editPct}%가 다시 작성했습니다. 공란 시 자동 보강 톤을 어떻게 설정할까요?`,
        optionALabel:
          '안건 A · 수익률·지표 대조형 ("선별 장세에서 보증금 차감 연 임대수익률 4.6%를 점검해 볼 자산")',
        optionAGuarantee:
          '수기 코멘트가 비어 있을 때 이번 호 시장 기조와 검증된 임대수익률(YieldSet)을 연결한 1문장 데이터 브릿지를 기본 채운다.',
        optionBLabel:
          '안건 B · 입지·임차 안정성 중심형 ("역세권 접근성과 우량 임차 구성을 실사 기준으로 살필 자산")',
        optionBGuarantee:
          '수익률 숫자 강조를 줄이고 역세권 입지·용도지역·임차 안정성을 이번 호 시장 흐름과 연결한 보수적 브릿지 문장을 기본 채운다.',
      };
    }
    return {
      questionKo: `뉴스레터 '${field}' 슬롯을 중개사 ${editPct}%가 직접 수정했습니다. 표시 포매터 기본값을 어떻게 조정할까요?`,
      optionALabel:
        '안건 A · [1문장 핵심 팩트 + 2문장 건물주·매수자 실익(So-What)] 밀도 강화 및 전문약어 한글 병기',
      optionAGuarantee: `프롬프트 해시를 흔들지 않고 결정론 포매터에서 '${field}' 슬롯의 제목 중복 구절을 제거하며 독자 실익 문장과 한글 용어 병기를 우선 배치한다.`,
      optionBLabel:
        '안건 B · 현행 문장 길이 유지 + 스튜디오 1클릭 문체 전환 칩 제공',
      optionBGuarantee: `기존 '${field}' 기본 출력을 유지하되 편집 화면에서 1클릭으로 간결형/자문형 교체 칩을 선택할 수 있게 한다.`,
    };
  };

  for (const fld of flywheel.p0PromptTuningFields.slice(0, 4)) {
    const agendaId = `EVO-BYOD-${fld.surface.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}-${fld.field.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}`;
    const pScore = round2(2.4 + fld.editRate * 2.2);
    const isNewsletterSurface = fld.surface.toLowerCase() === 'newsletter';
    const targetFiles = isNewsletterSurface
      ? fld.field === 'deal_bridge'
        ? ['src/domain/magazine/deal-bridge-composer.ts']
        : ['src/domain/magazine/issue-clustering.ts', 'src/domain/magazine/editorial-copy-contract.ts']
      : [`surface:${fld.surface}`];

    const gate = classifyRootCauseGate({
      sourceKind: 'byod_field_tuning',
      targetFiles,
      paretoNonDegraded: paretoCheck.passed,
    });

    const editPct = Math.round(fld.editRate * 100);
    const hitlOptions: HitlDecisionOptionPair = isNewsletterSurface
      ? buildNewsletterConcreteCopyHitlOptions(fld.field, editPct)
      : {
          questionKo: `${fld.surface}의 '${fld.field}' 항목을 중개사 ${editPct}%가 직접 다시 고쳤습니다. 기본 생성 방향을 어떻게 조정할까요?`,
          optionALabel: '안건 A · 더 담백한 사실·수치 요약형으로 기본 문구 축약 (수식어 축소)',
          optionAGuarantee: `'${fld.field}' 기본 초안이 수식어를 배제한 검증 사실(면적·입지·임대 조건) 중심으로 생성되어 재수정률을 낮춘다. (프롬프트 변경은 P2 배치로 묶음)`,
          optionBLabel: '안건 B · 생성 프롬프트는 유지하고 화면 표시 포맷·예시 칩만 개선',
          optionBGuarantee: `AI 프롬프트 해시(prompt-hash-guard)를 흔들지 않고 표시 계층 포맷팅과 1클릭 교체 칩만으로 '${fld.field}' 편집 피로를 줄인다.`,
        };

    const baseChain: ValueSpecWorkPacket = {
      guaranteeSentence: isNewsletterSurface ? hitlOptions.optionAGuarantee : hitlOptions.optionBGuarantee,
      scenarios: {
        normal: `'${fld.field}' 영역에서 독자 눈높이와 중개인 의도에 맞춘 정돈된 카피 즉시 제공`,
        boundary: 'prompt-hash-guard 매니페스트 무결성 유지 (표시·후처리 계층 우선 수정 원칙 Rule 73 준수)',
        recovery: '직접 수정한 사용자 문구는 자동 덮어쓰기 없이 100% 보존 (CRE-01 불변식)',
      },
      contractInterfaces: isNewsletterSurface ? targetFiles : [`surface:${fld.surface}`, `field:${fld.field}`],
      failingTestTarget: isNewsletterSurface
        ? 'src/tests/golden/newsletter-editorial-craft-oracle.test.ts'
        : 'src/tests/golden/cre01-headline-only-and-isolation.test.tsx',
      goldenGates: ['npm run golden:fast', 'ORACLE_STRICT=1 npm run test:oracle'],
      immunizeTarget: `BYOD-${fld.surface}-${fld.field}`,
    };

    const resolved = resolveAgendaGovernance({
      agendaId,
      gate,
      baseChain,
      hitlOptions,
    });

    const byodSurfaceKey = isNewsletterSurface
      ? fld.field === 'deal_bridge'
        ? 'nl:monthly:deals'
        : fld.field === 'headline'
          ? 'nl:monthly:headline'
          : 'nl:monthly:briefing'
      : normalizeSurfaceTokenToKey(fld.surface);

    rawAgendas.push({
      agendaId,
      surfaceKey: byodSurfaceKey,
      rootCauseCategory: gate.rootCauseCategory,
      governanceTier: gate.governanceTier,
      track: gate.track,
      status: resolved.status,
      autoSpecAllowed: gate.autoSpecAllowed,
      sharedBlastRadius: gate.sharedBlastRadius,
      paretoNonDegraded: paretoCheck.passed,
      readyForExecution: resolved.readyForExecution,
      axis: 'C1_provenance_honesty',
      pScore,
      coLocatedSessions: fld.editedSessions,
      calibrationResidual: null,
      calibrationBlindspot: false,
      titleKo: `[Tier 1 · 반복 재수정 필드] ${fld.surface} · ${fld.field} (수정률 ${Math.round(fld.editRate * 100)}%)`,
      evidenceSummaryKo: `실전 BYOD ${fld.totalSessions}세션 중 ${fld.editedSessions}세션(${Math.round(fld.editRate * 100)}%)에서 수동 재작성 감지`,
      specDiscoveryBriefKo: null,
      targetFiles,
      affectedPersonas: isNewsletterSurface ? ['BRK-UX-04', 'BRK-UX-06'] : ['BRK-UX-02', 'BRK-UX-06'],
      hitlOptions,
      appliedDecision: resolved.appliedDecision,
      valueSpecChain: resolved.valueSpecChain,
    });
  }

  // 7) Operational Friction Adapter (v2.1: Runtime Error Refs & IM Autosave Bursts)
  const observedAnomalies: OperationalAnomalyItem[] = [];
  let promotedOperationalAgendas = 0;
  let autosaveBurstCount = 0;

  for (const [entityKey, rec] of imUpsertTimestampsByEntity.entries()) {
    const sorted = [...rec.timestamps].sort((a, b) => a - b);
    let maxIn30Min = 0;
    let left = 0;
    for (let right = 0; right < sorted.length; right += 1) {
      while (sorted[right] - sorted[left] > 30 * 60 * 1000) {
        left += 1;
      }
      maxIn30Min = Math.max(maxIn30Min, right - left + 1);
    }
    if (maxIn30Min >= 8) {
      autosaveBurstCount += 1;
      const distinctSessions = Math.max(1, rec.actorKeys.size);
      const promoted = distinctSessions >= minCoLoc;
      observedAnomalies.push({
        kind: 'autosave_burst',
        code: `BURST-IM-${scrubTelemetryString(entityKey, 24)}`,
        boundaryOrSurface: 'workspace:im',
        eventCount: maxIn30Min,
        distinctSessions,
        promotedToAgenda: promoted,
        noteKo: `30분 내 im_upserted ${maxIn30Min}회 집중 발생 (${distinctSessions}세션) — 포커스 동기화·keepalive 점검 신호`,
      });
    }
  }

  for (const bucket of runtimeErrorBuckets.values()) {
    const distinctSessions = bucket.sessionKeys.size;
    const promoted = distinctSessions >= minCoLoc;
    observedAnomalies.push({
      kind: 'runtime_error',
      code: bucket.code,
      boundaryOrSurface: bucket.boundary,
      eventCount: bucket.count,
      distinctSessions,
      promotedToAgenda: promoted,
      noteKo: `${bucket.boundary} 경계 런타임 오류 ${bucket.code} (${bucket.count}회 / ${distinctSessions}세션)`,
    });

    if (promoted) {
      promotedOperationalAgendas += 1;
      const agendaId = `EVO-OPS-${bucket.code.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}`;
      const targetFile = bucket.boundary.includes('im-lite')
        ? 'src/app/(public)/im-lite/[buildingId]/components/photo-gallery.tsx'
        : `boundary:${bucket.boundary}`;
      const gate = classifyRootCauseGate({
        sourceKind: 'operational_runtime_error',
        targetFiles: [targetFile],
        paretoNonDegraded: paretoCheck.passed,
      });
      const baseChain: ValueSpecWorkPacket = {
        guaranteeSentence: `${bucket.boundary} 공개/작업 경계에서 ${bucket.code} 런타임 예외 없이 정상 화면이 렌더링된다.`,
        scenarios: {
          normal: `${bucket.boundary} 진입 시 이미지·데이터 경계가 안전하게 정규화되어 크래시 0건 보장`,
          boundary: '로컬 개발 시드 URL 또는 외부 미등록 이미지 호스트 포함 시에도 unoptimized 안전 폴백 동작',
          recovery: '예기치 않은 데이터 누락 시 빈 플레이스홀더로 우아하게 복구',
        },
        contractInterfaces: [targetFile],
        failingTestTarget: 'src/tests/unit/audit-261204-immunity.test.ts',
        goldenGates: ['npm run preflight', 'npm run golden:fast', 'npm run typecheck'],
        immunizeTarget: `OPS-${bucket.code}`,
      };
      const resolved = resolveAgendaGovernance({
        agendaId,
        gate,
        baseChain,
      });
      rawAgendas.push({
        agendaId,
        surfaceKey: OPS_BOUNDARY_SURFACE_MAP[bucket.boundary.toLowerCase()] ?? null,
        rootCauseCategory: gate.rootCauseCategory,
        governanceTier: gate.governanceTier,
        track: gate.track,
        status: resolved.status,
        autoSpecAllowed: gate.autoSpecAllowed,
        sharedBlastRadius: gate.sharedBlastRadius,
        paretoNonDegraded: paretoCheck.passed,
        readyForExecution: resolved.readyForExecution,
        axis: 'U3_flow_resilience',
        pScore: round2(3.6 + Math.min(1.4, distinctSessions * 0.3)),
        coLocatedSessions: distinctSessions,
        calibrationResidual: null,
        calibrationBlindspot: false,
        titleKo: `[실운영 런타임 방어] ${bucket.boundary} · ${bucket.code} (${distinctSessions}세션 반복)`,
        evidenceSummaryKo: `운영 로그에서 ${bucket.code} 예외가 ${distinctSessions}개 독립 세션(총 ${bucket.count}회)에서 반복 관측됨`,
        specDiscoveryBriefKo:
          gate.governanceTier === 'TIER_2_SPEC_DISCOVERY'
            ? '공통 코어 경계 파급 검토 후 수선 필요'
            : null,
        targetFiles: [targetFile],
        affectedPersonas: ['BRK-UX-09', 'BRK-UX-10'],
        appliedDecision: resolved.appliedDecision,
        valueSpecChain: resolved.valueSpecChain,
      });
    }
  }

  const operationalFriction: OperationalFrictionSummary = {
    clientErrorEvents: clientErrorEventsCount,
    uniqueErrorRefs: Array.from(runtimeErrorBuckets.keys()).sort(),
    autosaveBurstCount,
    promotedOperationalAgendas,
    observedAnomalies,
  };

  // 8) 3-Frontier LLM Council Adapter (Stage 2: Hybrid Corroboration & Authority-Capped Verdicts)
  const humanCouncilSignals = latestCouncilVerdict
    ? collectHumanCouncilSignals(params.events, {
        cohort,
        minCoLocSessions: minCoLoc,
      })
    : new Map();
  const councilAdapterRes = buildCouncilAgendas({
    verdict: latestCouncilVerdict,
    humanSignals: humanCouncilSignals,
    existingAgendas: rawAgendas,
    classifyRootCauseGate,
    resolveAgendaGovernance,
    paretoPassed: paretoCheck.passed,
  });
  if (councilAdapterRes.newAgendas.length > 0) {
    rawAgendas.push(...councilAdapterRes.newAgendas);
  }

  // Sort all agendas by P-Score descending
  rawAgendas.sort((a, b) => b.pScore - a.pScore || a.agendaId.localeCompare(b.agendaId));

  // Enforce Active Tier 1 Cognitive Cap (`Med #1`: max `maxActiveTier1Cards = 3`)
  const maxActiveTier1 = P_SCORE_SSOT.hitlGovernance.maxActiveTier1Cards;
  let activeTier1Seen = 0;
  const agendas: EvolutionAgendaItem[] = rawAgendas.map((item) => {
    if (
      item.governanceTier === 'TIER_1_ONE_TAP' &&
      item.status === 'AWAITING_HITL_DECISION'
    ) {
      activeTier1Seen += 1;
      if (activeTier1Seen > maxActiveTier1) {
        return {
          ...item,
          status: 'DEFERRED_BACKLOG',
          readyForExecution: false,
        };
      }
    }
    return item;
  });

  const candidateGuarantees = agendas
    .map((a) => a.valueSpecChain?.guaranteeSentence || '')
    .filter(Boolean);
  const safetyGuards = verifySelfEvolvingSafetyGuards(
    candidateGuarantees,
    holdoutDriftDetected,
  );

  const readyForBuildQueue = agendas.filter(
    (a) => a.readyForExecution && a.valueSpecChain !== null && safetyGuards.passed,
  );
  const awaitingHitlQueue = agendas.filter((a) => a.status === 'AWAITING_HITL_DECISION');
  const tier2SpecQueue = agendas.filter((a) => a.governanceTier === 'TIER_2_SPEC_DISCOVERY');
  const deferredBacklogQueue = agendas.filter((a) => a.status === 'DEFERRED_BACKLOG');
  const tier2AuditRecords = Array.from(decisionMap.values()).filter(
    (d) => d.governanceTier === 'TIER_2_SPEC_DISCOVERY',
  );

  // Compute Loop Meta-KPIs (`Med #3`)
  const pairCheck = verifyDeterministicProbePairs();
  const static35 = verifyR1Static35Rules();
  const tier1Decisions = Array.from(decisionMap.values()).filter(
    (d) => d.governanceTier === 'TIER_1_ONE_TAP',
  );
  const tier1Holds = tier1Decisions.filter((d) => d.choice === 'HOLD_DEFERRED').length;
  const totalProbeCount = pairCheck.positiveControls.length + pairCheck.negativeControls.length;
  const passedProbeCount = totalProbeCount - pairCheck.failures.length;

  const loopMetaKpis: LoopMetaKpis = {
    pScoreConfigVersion: P_SCORE_SSOT.version,
    pScoreConfigSha256: P_SCORE_CONFIG_SHA256,
    estimatedHumanMinutes: round2(
      awaitingHitlQueue.length * P_SCORE_SSOT.hitlGovernance.tier1EstimatedMinutesPerCard,
    ),
    maxActiveTier1Cards: maxActiveTier1,
    activeTier1Count: awaitingHitlQueue.length,
    deferredTier1Count: deferredBacklogQueue.length,
    tier2SpecDeficitCount: tier2SpecQueue.length,
    overallHintOpenRate:
      zeroHintList.length > 0 ? round2(sessionsWithAnyHint / zeroHintList.length) : 0,
    tier1HoldOrRejectRate:
      tier1Decisions.length > 0 ? round2(tier1Holds / tier1Decisions.length) : 0,
    pairedProbePassRate:
      totalProbeCount > 0 ? round2(Math.max(0, passedProbeCount) / totalProbeCount) : 1,
    staticRulesPassCount: static35.passed
      ? static35.totalRules
      : Math.max(0, static35.totalRules - static35.violations.length),
    staticRulesTotalCount: static35.totalRules,
    repeatDefectCount: 0,
  };

  return {
    generatedAt: new Date().toISOString(),
    cohort,
    dataSource: params.dataSource || 'live_activity_events',
    safetyGuards,
    smallNConcordance,
    sealedHoldout,
    loopMetaKpis,
    operationalFriction,
    telemetrySummary: {
      zeroHintSessions: zeroHintList.length,
      skippedOptOutSessions,
      totalHintOpens,
      stepHintOpenCounts,
      stepFailCounts,
      redpenPromotionCandidates: flywheel.lexiconPromotionCandidates.length,
      p0PromptTuningFields: flywheel.p0PromptTuningFields.length,
      specDeficitSignals: specDeficitPins.length,
      hitlDecisionsRecorded: decisionMap.size,
      councilVerdictsAttached: latestCouncilVerdict ? 1 : 0,
    },
    councilSummary: councilAdapterRes.summary,
    axisCalibrations,
    calibrationBlindspotCount: axisCalibrations.filter((c) => c.calibrationBlindspot).length,
    agendas,
    readyForBuildQueue,
    awaitingHitlQueue,
    tier2SpecQueue,
    deferredBacklogQueue,
    tier2AuditRecords,
  };
}

// ============================================================================
// 6. BUILT-IN SEED FIXTURE (Zero-Content Compliant) & MARKDOWN BRIEF RENDERER
// ============================================================================

export function buildBuiltInEvolutionSeedEvents(
  cohort = 'beta-1',
): QaFlywheelActivityEvent[] {
  return [
    {
      event_type: 'qa_zero_hint_telemetry',
      created_at: '2026-12-04T04:00:00.000Z',
      metadata: {
        sessionId: `zh-${cohort}-broker-01`,
        cohort,
        actorRole: 'broker',
        guideKind: 'broker_kit',
        consentGranted: true,
        viewportBucket: 'mobile',
        hintsOpened: ['1단계(제목수정)'],
        stepVerdicts: { m1: 'PASS', m2: 'PASS', m3: 'PASS', m4: 'PASS' },
        hesitationCount: 2,
        misclickCount: 0,
      },
    },
    {
      event_type: 'qa_zero_hint_telemetry',
      created_at: '2026-12-04T04:05:00.000Z',
      metadata: {
        sessionId: `zh-${cohort}-planner-01`,
        cohort,
        actorRole: 'planner',
        guideKind: 'planner_kit',
        consentGranted: true,
        viewportBucket: 'desktop',
        hintsOpened: ['1단계(제목수정)'],
        stepVerdicts: { 'P1-01': 'PASS', 'P1-03': 'PASS', 'P3-04': 'PASS' },
        hesitationCount: 2,
        misclickCount: 0,
      },
    },
    {
      event_type: 'qa_zero_hint_telemetry',
      created_at: '2026-12-04T04:10:00.000Z',
      metadata: {
        sessionId: `zh-${cohort}-broker-02`,
        cohort,
        actorRole: 'broker',
        guideKind: 'broker_kit',
        consentGranted: true,
        viewportBucket: 'desktop',
        hintsOpened: ['1단계(제목수정)'],
        stepVerdicts: { m1: 'PASS', m2: 'PASS', m3: 'PASS' },
        hesitationCount: 1,
        misclickCount: 0,
      },
    },
    {
      event_type: 'qa_pin_created',
      created_at: '2026-12-04T04:12:00.000Z',
      metadata: {
        sessionId: `pin-${cohort}-01`,
        cohort,
        surface: 'dealcards',
        pinMode: 'redpen',
        originalText: '발행 완료',
        suggestedText: '손님 화면에 반영됨',
        reasonCategory: '현업 중개사 직관 용어',
      },
    },
    {
      event_type: 'qa_pin_created',
      created_at: '2026-12-04T04:14:00.000Z',
      metadata: {
        sessionId: `pin-${cohort}-02`,
        cohort,
        surface: 'dealcards',
        pinMode: 'redpen',
        originalText: '발행 완료',
        suggestedText: '손님 화면에 반영됨',
        reasonCategory: '초안과 고객 화면 구분 명확화',
      },
    },
  ];
}

export function renderEvolutionBriefMarkdown(report: SelfEvolvingLoopReport): string {
  const lines: string[] = [];
  lines.push(`# 공진화 루프 v2 실행 브리프 (${report.cohort})`);
  lines.push('');
  lines.push(`- 생성 시각: \`${report.generatedAt}\``);
  lines.push(`- 데이터 출처: \`${report.dataSource}\``);
  lines.push(
    `- P-Score 정본 버전 / SHA-256: \`${report.loopMetaKpis.pScoreConfigVersion}\` / \`${report.loopMetaKpis.pScoreConfigSha256.slice(0, 16)}...\``,
  );
  lines.push(
    `- 보정 체제: \`${report.smallNConcordance.calibrationRegime}\` (유효 표본 \`N=${report.smallNConcordance.effectiveSampleSize}\`, R²=${report.smallNConcordance.rSquared === null ? '잠금(N<20)' : report.smallNConcordance.rSquared}, 순위부호 일치율=${Math.round(report.smallNConcordance.rankDirectionConcordant * 100)}%)`,
  );
  lines.push(
    `- 안전 가드 & 35규칙·양음성 프로브 쌍: **${report.safetyGuards.passed ? 'PASS' : 'FAIL'}** (\`${report.loopMetaKpis.staticRulesPassCount}/${report.loopMetaKpis.staticRulesTotalCount}\` 규칙, 양음성 쌍 \`${Math.round(report.loopMetaKpis.pairedProbePassRate * 100)}%\`)`,
  );
  lines.push(
    `- 봉인 홀드아웃(\`${report.sealedHoldout.holdoutPersonaIds.join(', ')}\`): 평균 \`${report.sealedHoldout.holdoutMeanScore}\` (${report.sealedHoldout.holdoutDriftDetected ? '⚠️ 표류 감지' : '정상 보존'})`,
  );
  lines.push(
    `- 큐 현황: PR 초안 실행 가능 **${report.readyForBuildQueue.length}건** / Tier 1 활성 결정 대기 **${report.awaitingHitlQueue.length}건**(예상 ${report.loopMetaKpis.estimatedHumanMinutes}분, 상한 ${report.loopMetaKpis.maxActiveTier1Cards}건) / Tier 2 기획 결손 **${report.tier2SpecQueue.length}건**`,
  );
  lines.push('');

  lines.push('## 1. 축별 합성 페르소나(R2) vs 소표본 비모수 실측 마찰');
  lines.push('');
  lines.push('| 평가 축 | 합성 R2 | 반복 마찰 세션 | 실측 마찰률 | 괴리(Δ_cal) | 사후 평균(μ_cal) | 판정 |');
  lines.push('|:---|---:|---:|---:|---:|---:|:---|');
  for (const c of report.axisCalibrations) {
    const resStr = c.calibrationResidual !== null ? `${c.calibrationResidual}` : '-';
    const flag = c.calibrationBlindspot ? '⚠️ 보정 대상(>=2세션)' : '정상';
      lines.push(
        `| ${c.axisLabelKo} | ${c.syntheticMeanR2} | ${c.coLocatedFrictionSessions}/${c.observedSampleCount} | ${Math.round(c.observedFrictionRate * 100)}% | ${resStr} | ${c.bayesianCalibratedMean} | ${flag} |`,
      );
    }
    lines.push('');

    if (report.operationalFriction.observedAnomalies.length > 0) {
      lines.push('### 1-B. 실운영 마찰·이상 징후 관측 (`Operational Friction` — 소표본 n=1 가드 준수)');
      lines.push('');
      for (const anom of report.operationalFriction.observedAnomalies) {
        lines.push(
          `- **\`${anom.code}\`** (\`${anom.boundaryOrSurface}\`): ${anom.noteKo} → ${anom.promotedToAgenda ? '**안건 자동 승격(>=2세션)**' : '_관측 기록 유지(단일 세션 n=1 가드)_'}`,
        );
      }
      lines.push('');
    }

    if (report.councilSummary?.attached) {
      const cs = report.councilSummary;
      lines.push('### 1-C. 3대 프론티어 웹앱 교차 비평 합의 (`Frontier Council` · CC-01~07 준수)');
      lines.push('');
      lines.push(
        `- 판정 ID / 가중치 SHA: \`${cs.verdictId}\` / \`${cs.weightsSha256.slice(0, 12)}...\``,
      );
      lines.push(
        `- 유효 비평자: \`${cs.eligibleCriticsCount}\` (구현자 배제: \`${cs.builderExcluded ?? 'none'}\`, 반동조 실격: \`${cs.disqualifiedProviders.join(',') || '없음'}\`)`,
      );
      lines.push(
        `- 정족수 합의: **${cs.consensusClusterCount}건** (⚡ Hybrid 승격 ${cs.hybridUpgradedExistingCount + cs.hybridNewPinAgendaCount}건 · 🤖 위원회 단독 ${cs.councilOnlyAgendaCount}건 · 미접지/수치 기각 ${cs.rejectedUnanchoredTotal + cs.rejectedNumericTotal}건)`,
      );
      lines.push('');
    }

  lines.push('## 2. PR 초안 준비 큐 (`READY_FOR_PR_DRAFT` / 승인 완료 — 머지는 사람)');
  lines.push('');
  if (report.readyForBuildQueue.length === 0) {
    lines.push('_현재 즉시 PR 초안을 생성할 수 있는 Tier 0 결함 또는 승인 완료된 Tier 1 안건이 없습니다._');
    lines.push('');
  } else {
    for (const item of report.readyForBuildQueue) {
      if (!item.valueSpecChain) continue;
      lines.push(`### [${item.agendaId}] ${item.titleKo} (P-Score ${item.pScore})`);
      lines.push(`- **분류**: \`${item.rootCauseCategory}\` · \`${item.governanceTier}\` (비공통 파일 검증 완료, 파레토 불악화 통과)`);
      lines.push(`- **근거**: ${item.evidenceSummaryKo}`);
      lines.push(`- **1. value-spec (1문장 보장)**: ${item.valueSpecChain.guaranteeSentence}`);
      lines.push(
        `- **2. contract-plan (대상 경계)**: \`${item.valueSpecChain.contractInterfaces.join('`, `')}\``,
      );
      lines.push(
        `- **3. invariant-build (선행 회귀 테스트)**: \`${item.valueSpecChain.failingTestTarget}\``,
      );
      lines.push(
        `- **4. golden-run (필수 게이트)**: \`${item.valueSpecChain.goldenGates.join(' && ')}\``,
      );
      lines.push(`- **5. gap-immunize (양·음성 쌍 박제 ID)**: \`${item.valueSpecChain.immunizeTarget}\``);
      lines.push('');
    }
  }

  lines.push('## 3. Tier 1 · 기획자 1탭 결정 대기 안건 (`CONTRACT_CHOICE`, 회차당 최대 3건)');
  lines.push('');
  if (report.awaitingHitlQueue.length === 0) {
    lines.push('_기획자 1탭 결정을 기다리는 활성 안건이 없습니다._');
    lines.push('');
  } else {
    for (const item of report.awaitingHitlQueue) {
      lines.push(`### [${item.agendaId}] ${item.titleKo} (P-Score ${item.pScore})`);
      lines.push(`- **근거**: ${item.evidenceSummaryKo}`);
      if (item.hitlOptions) {
        lines.push(`- **결정 질문**: ${item.hitlOptions.questionKo}`);
        lines.push(`  - **${item.hitlOptions.optionALabel}** → _"${item.hitlOptions.optionAGuarantee}"_`);
        lines.push(`  - **${item.hitlOptions.optionBLabel}** → _"${item.hitlOptions.optionBGuarantee}"_`);
      }
      lines.push('');
    }
  }

  if (report.tier2SpecQueue.length > 0) {
    lines.push('## 4. Tier 2 · 기획 결손 및 공통 코어 심층 의제 (`SPEC_DEFICIT` — 자동 스펙 생성 금지)');
    lines.push('');
    for (const item of report.tier2SpecQueue) {
      lines.push(`### [${item.agendaId}] ${item.titleKo} (P-Score ${item.pScore})`);
      lines.push(`- **근거**: ${item.evidenceSummaryKo}`);
      lines.push(`- **자동 스펙 금지 사유**: ${item.specDiscoveryBriefKo || '마스터 설계 확정 필요'}`);
      lines.push('');
    }
  }

  return lines.join('\n');
}
