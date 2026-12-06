/**
 * @file src/lib/qa/frontier-council/p-score-council.ts
 * @description Authority-Capped Council P-Score & Hybrid Corroboration Calculator (`CC-04`).
 *   Guarantees standalone LLM consensus never reaches `P0_immediate` (`<= 3.49 < 3.50`),
 *   while human-corroborated Hybrid findings receive `+1.15` boost.
 */

import { P_SCORE_SSOT, type FrontierCouncilPolicy } from '../p-score-ssot';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface CouncilOnlyPScoreInput {
  criticalVotes: number;
  majorVotes: number;
  agreeingCount: number;
  eligibleCriticsCount: number;
  weightedScore: number;
}

export function computeCouncilOnlyPScore(
  input: CouncilOnlyPScoreInput,
  policy: FrontierCouncilPolicy = P_SCORE_SSOT.frontierCouncil,
): number {
  const unanimousBoost =
    input.eligibleCriticsCount >= 2 && input.agreeingCount >= input.eligibleCriticsCount
      ? policy.councilUnanimousBoost
      : 0;
  const agreementBonus = Math.min(
    policy.councilAgreementCap,
    Math.max(0, input.weightedScore) * policy.councilAgreementCoef,
  );
  const raw =
    policy.councilBase +
    Math.max(0, input.criticalVotes) * policy.councilCriticalWeight +
    Math.max(0, input.majorVotes) * policy.councilMajorWeight +
    unanimousBoost +
    agreementBonus;

  const authorityScaled = raw * policy.councilAuthorityCap;
  return round2(Math.min(policy.councilOnlyMaxScore, authorityScaled));
}

export function computeHybridPinPScore(
  distinctHumanSessions: number,
  policy: FrontierCouncilPolicy = P_SCORE_SSOT.frontierCouncil,
): number {
  const sessions = Math.max(1, distinctHumanSessions);
  return round2(
    policy.humanPinBase + sessions * policy.humanPinPerSession + policy.hybridCorroborationBoost,
  );
}

export function applyHybridBoostToExistingPScore(
  existingHumanPScore: number,
  policy: FrontierCouncilPolicy = P_SCORE_SSOT.frontierCouncil,
): number {
  return round2(existingHumanPScore + policy.hybridCorroborationBoost);
}
