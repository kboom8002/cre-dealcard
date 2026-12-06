/**
 * @file src/lib/qa/frontier-council/types.ts
 * @description Core contracts & static weights SSOT loader for the 3-Frontier LLM Council.
 *   Pure TypeScript — zero Node/Next/React imports.
 */

import rawWeightsJson from '../../../../credeal/ssot/frontier-council-weights.json';
import { UX_PPGT_AXES, type BrokerUxPersonaId, type UxPpgtAxisId } from '../broker-ux-ppgt-loop';
import { canonicalizeJson, computeDeterministicSha256Hex } from '../p-score-ssot';
import {
  FRONTIER_PROVIDERS,
  type CouncilBlindSampleId,
  type CouncilHuntOrigin,
  type CouncilProviderRole,
  type CouncilRootCause,
  type CouncilSeverity,
  type CouncilSignalSource,
  type CouncilSurfaceKind,
  type FrontierProvider,
  type ImPosture,
  type NewsletterEdition,
  type NewsletterSection,
  type ProviderAxisWeightMatrix,
} from './vocab';

export interface CouncilArtifactRef {
  posture?: ImPosture;
  archetype?: string;
  slideIndex?: number;
  edition?: NewsletterEdition;
  section?: NewsletterSection;
}

export interface CouncilNumericClaim {
  claimedValue: string;
  factId: string;
  expectedValue?: string;
}

export interface CouncilFindingInput {
  surfaceKind: CouncilSurfaceKind;
  routePath?: string;
  artifactRef?: CouncilArtifactRef;
  targetAxisId: UxPpgtAxisId;
  rootCause: CouncilRootCause;
  severity: CouncilSeverity;
  selectorOrAnchor: string;
  spanQuote: string;
  numericClaim?: CouncilNumericClaim;
  affectedPersonas: BrokerUxPersonaId[];
  huntOrigin: CouncilHuntOrigin;
  titleKo: string;
  summaryKo: string;
  suggestedFixKo: string;
}

export type CouncilControlScores = Record<CouncilBlindSampleId, number>;

export interface CouncilReplyV1 {
  schemaVersion: 'cre-council/1.0';
  provider: FrontierProvider;
  modelLabel?: string;
  evaluatedBuild?: string;
  controlScores: CouncilControlScores;
  findings: CouncilFindingInput[];
}

export interface CouncilInteractiveLink {
  label: string;
  hrefOrRole: string;
}

export interface CouncilErgonomicsSnapshot {
  overflowPx: number;
  postExpandOverflowPx?: number;
  sub44ButtonsCount: number;
  clippedButtonsCount?: number;
  sub16PxInputs: readonly string[];
  zeroCountChips: readonly string[];
  lowContrastCount: number;
  postExpandZeroGapDetails?: readonly string[];
  stickyHeaderOverlap?: boolean;
  keyboardSafeZoneVerified?: boolean;
}

export interface CouncilFactEntry {
  factId: string;
  labelKo: string;
  value: string;
  unit?: string;
  conflict?: boolean;
}

export interface CouncilGroundTruthEntry {
  surfaceKey: string;
  surfaceKind: CouncilSurfaceKind;
  routePath?: string;
  knownAnchors: readonly string[];
  visibleTextExcerpt: string;
  interactiveLinks?: readonly CouncilInteractiveLink[];
  ergonomics?: CouncilErgonomicsSnapshot;
  facts?: readonly CouncilFactEntry[];
}

export interface RejectedCouncilFinding {
  finding: CouncilFindingInput;
  reasonCode:
    | 'unrecognized_surface'
    | 'empty_evidence'
    | 'anchor_and_span_mismatch'
    | 'numeric_unanchored';
  reasonKo: string;
}

export interface CouncilProviderAuditStatus {
  provider: FrontierProvider;
  role: CouncilProviderRole;
  modelLabel: string | null;
  parseOk: boolean;
  parseErrorKo?: string;
  parseWarnings: string[];
  antiSycophancyPassed: boolean | null;
  overHarshWarning: boolean;
  ncMaxScore: number | null;
  pcScore: number | null;
  ncFailedIds: CouncilBlindSampleId[];
  submittedCount: number;
  groundedFindings: CouncilFindingInput[];
  rejectedFindings: RejectedCouncilFinding[];
}

export interface CouncilProviderClusterNote {
  provider: FrontierProvider;
  severity: CouncilSeverity;
  titleKo: string;
  summaryKo: string;
  suggestedFixKo: string;
  weightApplied: number;
}

export interface CouncilConsensusCluster {
  clusterId: string;
  surfaceKey: string;
  surfaceKind: CouncilSurfaceKind;
  targetAxisId: UxPpgtAxisId;
  rootCause: CouncilRootCause;
  severity: CouncilSeverity;
  criticalVotes: number;
  majorVotes: number;
  agreeingProviders: FrontierProvider[];
  eligibleCriticsCount: number;
  requiredQuorum: number;
  weightedScore: number;
  factConflictDetected: boolean;
  titleKo: string;
  affectedPersonas: BrokerUxPersonaId[];
  anchoredSelectors: string[];
  spanQuotes: string[];
  providerNotes: CouncilProviderClusterNote[];
  builderAdvisoryNote?: {
    provider: FrontierProvider;
    summaryKo: string;
  };
}

export interface FrontierCouncilReport {
  schemaVersion: 'cre-council-report/1.0';
  mode: 'webapp_feed' | 'fixture_baseline';
  generatedAtIso: string;
  buildStamp: string;
  packId: string;
  policySha256: string;
  weightsSha256: string;
  builderExcluded: FrontierProvider | null;
  eligibleCriticsCount: number;
  requiredQuorum: number;
  providers: Record<FrontierProvider, CouncilProviderAuditStatus>;
  consensusClusters: CouncilConsensusCluster[];
  minorityObservations: CouncilConsensusCluster[];
  totals: {
    submittedFindings: number;
    groundedFindings: number;
    rejectedUnanchored: number;
    rejectedNumeric: number;
    disqualifiedProviders: FrontierProvider[];
    overHarshProviders: FrontierProvider[];
    consensusCount: number;
    minorityCount: number;
  };
}

export interface CouncilAgendaEvidence {
  clusterId: string;
  surfaceKey: string;
  agreeingProviders: FrontierProvider[];
  eligibleCriticsCount: number;
  builderExcluded: FrontierProvider | null;
  weightedScore: number;
  anchoredSelectors: string[];
  spanQuotes: string[];
  suggestedFixes: Array<{ provider: FrontierProvider; suggestedFixKo: string }>;
}

/**
 * Compact persisted payload inside `activity_events` (`event_type = 'qa_council_verdict'`).
 */
export interface CompactCouncilVerdict {
  schemaVersion: 'cre-council-verdict/1.0';
  verdictId: string;
  cohort: string;
  committedAt: string;
  committedByRole: 'master';
  rationaleNote: string;
  packId: string;
  policySha256: string;
  weightsSha256: string;
  builderExcluded: FrontierProvider | null;
  eligibleCriticsCount: number;
  requiredQuorum: number;
  disqualifiedProviders: FrontierProvider[];
  rejectedUnanchored: number;
  rejectedNumeric: number;
  minorityCount: number;
  consensusClusters: CouncilConsensusCluster[];
  /** Grounded surfaceKey::axis pairs per non-disqualified provider for Stage 3 calibration */
  providerGroundedPairs?: Partial<Record<FrontierProvider, string[]>>;
}

export interface CouncilLoopSummary {
  attached: boolean;
  verdictId: string | null;
  committedAt: string | null;
  policySha256: string;
  weightsSha256: string;
  builderExcluded: FrontierProvider | null;
  eligibleCriticsCount: number;
  consensusClusterCount: number;
  minorityCount: number;
  hybridUpgradedExistingCount: number;
  hybridNewPinAgendaCount: number;
  councilOnlyAgendaCount: number;
  rejectedUnanchoredTotal: number;
  rejectedNumericTotal: number;
  disqualifiedProviders: FrontierProvider[];
}

export interface FrontierCouncilWeightsSpecV1 {
  schemaVersion: 'cre-council-weights/v1';
  version: string;
  ownerRole: 'master';
  mutationTier: 'TIER_2_MASTER_ONLY';
  bounds: {
    minWeight: number;
    maxWeight: number;
    emaAlpha: number;
    minMatchedObservations: number;
    globalMinMatchedTruth: number;
  };
  priorWeights: ProviderAxisWeightMatrix;
  activeWeights: ProviderAxisWeightMatrix;
  calibrationLog: Array<{
    updatedAtIso: string;
    previousSha256: string;
    matchedObservations: number;
    rationaleNote: string;
  }>;
}

export function validateCouncilWeightsSpec(raw: unknown): {
  valid: boolean;
  violations: string[];
} {
  const violations: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { valid: false, violations: ['weights root must be an object'] };
  }
  const spec = raw as Partial<FrontierCouncilWeightsSpecV1>;
  if (spec.schemaVersion !== 'cre-council-weights/v1') {
    violations.push(`Invalid schemaVersion: ${String(spec.schemaVersion)}`);
  }
  if (spec.ownerRole !== 'master' || spec.mutationTier !== 'TIER_2_MASTER_ONLY') {
    violations.push('Council weights must remain ownerRole=master & mutationTier=TIER_2_MASTER_ONLY');
  }
  const b = spec.bounds;
  if (
    !b ||
    b.minWeight < 0.3 ||
    b.maxWeight > 2.0 ||
    b.minWeight >= b.maxWeight ||
    b.emaAlpha <= 0 ||
    b.emaAlpha > 0.5 ||
    b.minMatchedObservations < 5 ||
    b.globalMinMatchedTruth < 20
  ) {
    violations.push('Invalid bounds in frontier-council-weights.json (min>=0.3, max<=2.0, alpha<=0.5, minCell>=5, globalMin>=20)');
  }
  for (const matrixKey of ['priorWeights', 'activeWeights'] as const) {
    const mat = spec[matrixKey];
    if (!mat || typeof mat !== 'object') {
      violations.push(`Missing ${matrixKey}`);
      continue;
    }
    for (const prov of FRONTIER_PROVIDERS) {
      const row = mat[prov];
      if (!row || typeof row !== 'object') {
        violations.push(`${matrixKey}.${prov} missing`);
        continue;
      }
      for (const axis of UX_PPGT_AXES) {
        const w = row[axis];
        if (typeof w !== 'number' || !Number.isFinite(w)) {
          violations.push(`${matrixKey}.${prov}.${axis} is not finite`);
        } else if (matrixKey === 'priorWeights' && w !== 1) {
          violations.push(`priorWeights.${prov}.${axis} (${w}) must remain 1.0`);
        } else if (b && (w < b.minWeight || w > b.maxWeight)) {
          violations.push(`${matrixKey}.${prov}.${axis} (${w}) outside [${b.minWeight}, ${b.maxWeight}]`);
        }
      }
    }
  }
  return { valid: violations.length === 0, violations };
}

const initialWeightsCheck = validateCouncilWeightsSpec(rawWeightsJson);
if (!initialWeightsCheck.valid) {
  throw new Error(
    `[frontier-council] Invalid frontier-council-weights.json: ${initialWeightsCheck.violations.join('; ')}`,
  );
}

export const FRONTIER_COUNCIL_WEIGHTS: Readonly<FrontierCouncilWeightsSpecV1> = Object.freeze(
  rawWeightsJson as FrontierCouncilWeightsSpecV1,
);

export const COUNCIL_WEIGHTS_SHA256: string = computeDeterministicSha256Hex(
  canonicalizeJson(FRONTIER_COUNCIL_WEIGHTS),
);

export type { CouncilSignalSource };
