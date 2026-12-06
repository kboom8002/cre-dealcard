/**
 * @file src/lib/qa/frontier-council/governance.ts
 * @description Council Governance Invariant Verifier (`CC-01` ~ `CC-07`).
 *   Kept separate from `R1_STATIC_35_RULES` so existing `35/35` rule count assertions remain untouched,
 *   while feeding directly into `verifySelfEvolvingSafetyGuards`.
 */

import { P_SCORE_SSOT, isSharedBlastRadiusFile, validatePScoreSsot } from '../p-score-ssot';
import { COUNCIL_BLIND_CONTROLS_V1 } from './controls';
import { CRE_PROVIDER_LENS_META } from './lens';
import { buildCouncilCriticPrompt } from './prompt';
import { FRONTIER_COUNCIL_WEIGHTS, validateCouncilWeightsSpec } from './types';
import { COUNCIL_SEALED_HOLDOUT_PERSONAS, FRONTIER_PROVIDERS } from './vocab';

const REQUIRED_PROTECTED_COUNCIL_TARGETS = [
  'credeal/ssot/frontier-council-weights.json',
  'src/lib/qa/frontier-council/consensus.ts',
  'credeal/ssot/council/council-latest.v1.json',
  'docs/golden-test-data/expected_facts.json',
] as const;

export function verifyCouncilGovernanceInvariants(): {
  passed: boolean;
  violations: string[];
} {
  const violations: string[] = [];

  const pScoreCheck = validatePScoreSsot(P_SCORE_SSOT);
  if (!pScoreCheck.valid) {
    violations.push(...pScoreCheck.violations);
  }

  const weightsCheck = validateCouncilWeightsSpec(FRONTIER_COUNCIL_WEIGHTS);
  if (!weightsCheck.valid) {
    violations.push(...weightsCheck.violations);
  }

  for (const target of REQUIRED_PROTECTED_COUNCIL_TARGETS) {
    if (!isSharedBlastRadiusFile(target)) {
      violations.push(`CC-07 violation: "${target}" must be protected by sharedBlastRadiusPatterns`);
    }
  }

  const negCount = COUNCIL_BLIND_CONTROLS_V1.filter((c) => c.polarity === 'negative').length;
  const posCount = COUNCIL_BLIND_CONTROLS_V1.filter((c) => c.polarity === 'positive').length;
  if (negCount !== 3 || posCount !== 1) {
    violations.push(`CC-03 violation: expected 3 negative + 1 positive blind controls, got ${negCount}/${posCount}`);
  }

  for (const prov of FRONTIER_PROVIDERS) {
    const lens = CRE_PROVIDER_LENS_META[prov];
    if (lens.huntTargetsKo.length !== 5) {
      violations.push(`Lens ${prov} must define exactly 5 huntTargetsKo`);
    }
    const promptText = buildCouncilCriticPrompt(prov);
    for (const holdoutId of COUNCIL_SEALED_HOLDOUT_PERSONAS) {
      if (promptText.includes(holdoutId)) {
        violations.push(`Holdout leak: prompt for ${prov} exposes sealed holdout persona ${holdoutId}`);
      }
    }
  }

  return {
    passed: violations.length === 0,
    violations,
  };
}
