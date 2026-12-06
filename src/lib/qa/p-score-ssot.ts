/**
 * @file src/lib/qa/p-score-ssot.ts
 * @description P-Score & Co-Evolution Governance SSOT Loader (v2).
 *   - Loads `credeal/ssot/p-score.json` statically (zero dynamic `fs` NFT bloat, universal Node + Browser safe).
 *   - Validates Anti-Goodhart, Ownership (`master` / `TIER_2_MASTER_ONLY`), Small-N lock, and Holdout invariants.
 *   - Computes a deterministic FIPS 180-4 SHA-256 fingerprint (`P_SCORE_CONFIG_SHA256`) for Tier 2 audit trails.
 *   - Provides Blast-Radius (`isSharedBlastRadiusFile`) and Pareto Non-Degradation (`verifyParetoNonDegradation`) gates.
 */

import rawPScoreJson from '../../../credeal/ssot/p-score.json';

export interface PScoreSsotConfig {
  schemaVersion: 'p-score-ssot/v1';
  version: string;
  ownerRole: 'master';
  mutationTier: 'TIER_2_MASTER_ONLY';
  formula: string;
  gtmWeights: {
    P0_conversion: number;
    P0_viral: number;
    P1_retention: number;
    OPS_foundation: number;
    P2_expansion: number;
  };
  minDeficit: number;
  floorMultiplier: number;
  ppgtFloorCap: number;
  tierThresholds: {
    P0_immediate: number;
    P1_near_term: number;
  };
  calibrationPolicy: {
    smallNThreshold: number;
    minSpatialCoLocationSessions: number;
    topKAxes: number;
    residualThreshold: number;
    sealedHoldoutPersonas: readonly string[];
  };
  hitlGovernance: {
    maxActiveTier1Cards: number;
    goldenHoldTolerance: number;
    tier1EstimatedMinutesPerCard: number;
  };
  sharedBlastRadiusPatterns: readonly string[];
  frontierCouncil: FrontierCouncilPolicy;
}

export interface FrontierCouncilPolicy {
  policyVersion: 'frontier-council-policy/v1';
  requiredQuorum: number;
  councilBase: number;
  councilCriticalWeight: number;
  councilMajorWeight: number;
  councilUnanimousBoost: number;
  councilAgreementCoef: number;
  councilAgreementCap: number;
  councilAuthorityCap: number;
  councilOnlyMaxScore: number;
  hybridCorroborationBoost: number;
  hybridSatisfiesCoLocation: boolean;
  humanPinBase: number;
  humanPinPerSession: number;
  ncMaxScore: number;
  pcWarnBelow: number;
  openEndedMaxFindings: number;
  maxClustersPerVerdict: number;
}

export interface ParetoPersonaSnapshot {
  personaId: string;
  r2Overall: number;
  floorRisk: boolean;
}

export interface ParetoVerificationResult {
  passed: boolean;
  toleranceUsed: number;
  worstDelta: number;
  degradedPersonas: Array<{
    personaId: string;
    beforeScore: number;
    afterScore: number;
    delta: number;
    newFloorRisk: boolean;
  }>;
}

// ============================================================================
// PURE DETERMINISTIC UTF-8 SHA-256 (Universal Browser + Node Synchronous)
// ============================================================================

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function computeDeterministicSha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLenHi = Math.floor((bytes.length * 8) / 0x100000000);
  const bitLenLo = (bytes.length * 8) >>> 0;

  const totalLen = (((bytes.length + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(totalLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, bitLenHi, false);
  view.setUint32(totalLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalizeJson(v)}`)
    .join(',')}}`;
}

// ============================================================================
// VALIDATION & GOVERNANCE HELPERS
// ============================================================================

export function validatePScoreSsot(raw: unknown): {
  valid: boolean;
  violations: string[];
} {
  const violations: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { valid: false, violations: ['p-score.json root must be an object'] };
  }
  const cfg = raw as Partial<PScoreSsotConfig>;

  if (cfg.schemaVersion !== 'p-score-ssot/v1') {
    violations.push(`Invalid schemaVersion: ${String(cfg.schemaVersion)}`);
  }
  if (cfg.ownerRole !== 'master' || cfg.mutationTier !== 'TIER_2_MASTER_ONLY') {
    violations.push('P-Score ownership must remain locked to ownerRole=master & mutationTier=TIER_2_MASTER_ONLY');
  }
  if (typeof cfg.ppgtFloorCap !== 'number' || cfg.ppgtFloorCap > 2.85 || cfg.ppgtFloorCap < 1.0) {
    violations.push(`Anti-Goodhart violation: ppgtFloorCap (${String(cfg.ppgtFloorCap)}) must be <= 2.85`);
  }
  if (typeof cfg.floorMultiplier !== 'number' || cfg.floorMultiplier < 1.0) {
    violations.push(`floorMultiplier (${String(cfg.floorMultiplier)}) must be >= 1.0`);
  }
  if (
    !cfg.calibrationPolicy ||
    cfg.calibrationPolicy.smallNThreshold < 20 ||
    cfg.calibrationPolicy.minSpatialCoLocationSessions < 2 ||
    !Array.isArray(cfg.calibrationPolicy.sealedHoldoutPersonas) ||
    cfg.calibrationPolicy.sealedHoldoutPersonas.length < 2
  ) {
    violations.push('calibrationPolicy must enforce smallNThreshold>=20, minSpatialCoLocationSessions>=2, and >=2 sealedHoldoutPersonas');
  }
  if (
    !cfg.hitlGovernance ||
    cfg.hitlGovernance.maxActiveTier1Cards < 1 ||
    cfg.hitlGovernance.maxActiveTier1Cards > 5 ||
    cfg.hitlGovernance.goldenHoldTolerance < 0 ||
    cfg.hitlGovernance.goldenHoldTolerance > 0.1
  ) {
    violations.push('hitlGovernance out of safe bounds (maxActiveTier1Cards in 1..5, goldenHoldTolerance in 0..0.1)');
  }
  if (!Array.isArray(cfg.sharedBlastRadiusPatterns) || cfg.sharedBlastRadiusPatterns.length < 3) {
    violations.push('sharedBlastRadiusPatterns must list core shared files');
  }
  const fc = cfg.frontierCouncil;
  if (!fc || typeof fc !== 'object' || fc.policyVersion !== 'frontier-council-policy/v1') {
    violations.push('frontierCouncil policy missing or invalid policyVersion');
  } else {
    if (typeof fc.councilAuthorityCap !== 'number' || fc.councilAuthorityCap <= 0 || fc.councilAuthorityCap > 0.8) {
      violations.push(`councilAuthorityCap (${String(fc.councilAuthorityCap)}) must be in (0, 0.8]`);
    }
    const p0Threshold = cfg.tierThresholds?.P0_immediate ?? 3.5;
    if (typeof fc.councilOnlyMaxScore !== 'number' || fc.councilOnlyMaxScore <= 0 || fc.councilOnlyMaxScore >= p0Threshold) {
      violations.push(`councilOnlyMaxScore (${String(fc.councilOnlyMaxScore)}) must stay strictly below P0_immediate (${p0Threshold})`);
    }
    if (typeof fc.hybridCorroborationBoost !== 'number' || fc.hybridCorroborationBoost < 0 || fc.hybridCorroborationBoost > 1.5) {
      violations.push(`hybridCorroborationBoost (${String(fc.hybridCorroborationBoost)}) must be in [0, 1.5]`);
    }
    if (typeof fc.requiredQuorum !== 'number' || fc.requiredQuorum < 2) {
      violations.push(`requiredQuorum (${String(fc.requiredQuorum)}) must be >= 2`);
    }
    if (typeof fc.ncMaxScore !== 'number' || fc.ncMaxScore <= 0 || fc.ncMaxScore > 2.9) {
      violations.push(`Anti-Sycophancy violation: ncMaxScore (${String(fc.ncMaxScore)}) must be <= 2.9`);
    }
    if (typeof fc.openEndedMaxFindings !== 'number' || fc.openEndedMaxFindings < 0 || fc.openEndedMaxFindings > 5) {
      violations.push(`openEndedMaxFindings (${String(fc.openEndedMaxFindings)}) out of [0, 5]`);
    }
    if (typeof fc.maxClustersPerVerdict !== 'number' || fc.maxClustersPerVerdict < 5 || fc.maxClustersPerVerdict > 100) {
      violations.push(`maxClustersPerVerdict (${String(fc.maxClustersPerVerdict)}) out of [5, 100]`);
    }
  }

  return { valid: violations.length === 0, violations };
}

const initialValidation = validatePScoreSsot(rawPScoreJson);
if (!initialValidation.valid) {
  throw new Error(
    `[p-score-ssot] Invalid credeal/ssot/p-score.json: ${initialValidation.violations.join('; ')}`,
  );
}

export const P_SCORE_SSOT: Readonly<PScoreSsotConfig> = Object.freeze(
  rawPScoreJson as PScoreSsotConfig,
);

export const P_SCORE_CONFIG_SHA256: string = computeDeterministicSha256Hex(
  canonicalizeJson(P_SCORE_SSOT),
);

/**
 * Checks whether any target file path touches a shared core layout/security/renderer module
 * that must NOT be auto-mutated in Tier 0 (`High #3`).
 */
export function isSharedBlastRadiusFile(
  targetPathOrList: string | readonly string[],
  patterns: readonly string[] = P_SCORE_SSOT.sharedBlastRadiusPatterns,
): boolean {
  const list = typeof targetPathOrList === 'string' ? [targetPathOrList] : targetPathOrList;
  for (const rawTarget of list) {
    const normalized = rawTarget.replace(/\\/g, '/').toLowerCase().trim();
    if (!normalized) continue;
    for (const pat of patterns) {
      const cleanPat = pat.replace(/\\/g, '/').toLowerCase().trim();
      if (!cleanPat) continue;
      if (normalized.endsWith(`/${cleanPat}`) || normalized === cleanPat || normalized.includes(cleanPat)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Verifies Pareto Non-Degradation across all personas (`High #3` & `Low #1`):
 *   - Every persona `p` must satisfy `after.r2Overall - before.r2Overall >= -goldenHoldTolerance` (default `0.05`).
 *   - Zero tolerance (`0`) for introducing a new `floorRisk` (`!before.floorRisk && after.floorRisk`).
 */
export function verifyParetoNonDegradation(
  beforeRuns: readonly ParetoPersonaSnapshot[],
  afterRuns: readonly ParetoPersonaSnapshot[],
  tolerance: number = P_SCORE_SSOT.hitlGovernance.goldenHoldTolerance,
): ParetoVerificationResult {
  const beforeMap = new Map(beforeRuns.map((r) => [r.personaId, r]));
  const degradedPersonas: ParetoVerificationResult['degradedPersonas'] = [];
  let worstDelta = 0;

  for (const after of afterRuns) {
    const before = beforeMap.get(after.personaId);
    if (!before) continue;
    const delta = Math.round((after.r2Overall - before.r2Overall) * 100) / 100;
    if (delta < worstDelta) {
      worstDelta = delta;
    }
    const newFloorRisk = !before.floorRisk && after.floorRisk;
    if (delta < -tolerance || newFloorRisk) {
      degradedPersonas.push({
        personaId: after.personaId,
        beforeScore: before.r2Overall,
        afterScore: after.r2Overall,
        delta,
        newFloorRisk,
      });
    }
  }

  return {
    passed: degradedPersonas.length === 0,
    toleranceUsed: tolerance,
    worstDelta,
    degradedPersonas,
  };
}
