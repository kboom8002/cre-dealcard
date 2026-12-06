import { describe, expect, it } from 'vitest';
import { P_SCORE_SSOT, validatePScoreSsot } from '@/lib/qa/p-score-ssot';
import {
  applyHybridBoostToExistingPScore,
  computeCouncilOnlyPScore,
  computeHybridPinPScore,
} from '@/lib/qa/frontier-council';

describe('Frontier Council — Authority-Capped P-Score & SSOT Bounds (CC-04)', () => {
  it('caps standalone LLM council P-Score strictly below P0_immediate (<= 3.49 < 3.5)', () => {
    const maxedScore = computeCouncilOnlyPScore({
      criticalVotes: 3,
      majorVotes: 0,
      agreeingCount: 3,
      eligibleCriticsCount: 3,
      weightedScore: 4.5, // max possible 3 * 1.5
    });
    expect(maxedScore).toBeLessThanOrEqual(P_SCORE_SSOT.frontierCouncil.councilOnlyMaxScore);
    expect(maxedScore).toBeLessThan(P_SCORE_SSOT.tierThresholds.P0_immediate);

    const moderateScore = computeCouncilOnlyPScore({
      criticalVotes: 0,
      majorVotes: 2,
      agreeingCount: 2,
      eligibleCriticsCount: 3,
      weightedScore: 2.0,
    });
    // (2.6 + 1.0 + 0 + 0.5) * 0.7 = 2.87
    expect(moderateScore).toBe(2.87);
  });

  it('applies +1.15 Hybrid corroboration boost to human signals', () => {
    expect(applyHybridBoostToExistingPScore(3.7)).toBe(4.85);
    expect(computeHybridPinPScore(1)).toBe(4.85); // 2.8 + 0.9*1 + 1.15
  });

  it('rejects out-of-bounds council authority cap, P0 ceiling breach, or sycophancy cap > 2.9', () => {
    expect(
      validatePScoreSsot({
        ...P_SCORE_SSOT,
        frontierCouncil: { ...P_SCORE_SSOT.frontierCouncil, councilAuthorityCap: 0.9 },
      }).valid,
    ).toBe(false);

    expect(
      validatePScoreSsot({
        ...P_SCORE_SSOT,
        frontierCouncil: { ...P_SCORE_SSOT.frontierCouncil, councilOnlyMaxScore: 3.6 },
      }).valid,
    ).toBe(false);

    expect(
      validatePScoreSsot({
        ...P_SCORE_SSOT,
        frontierCouncil: { ...P_SCORE_SSOT.frontierCouncil, ncMaxScore: 3.2 },
      }).valid,
    ).toBe(false);

    expect(
      validatePScoreSsot({
        ...P_SCORE_SSOT,
        frontierCouncil: { ...P_SCORE_SSOT.frontierCouncil, requiredQuorum: 1 },
      }).valid,
    ).toBe(false);
  });
});
