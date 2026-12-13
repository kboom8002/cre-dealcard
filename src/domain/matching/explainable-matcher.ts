/**
 * CREDEAL v3 Explainable 3-Tier Buyer Matcher (S3-T10)
 * 
 * Pairs buyer intents with deal cards using 3 tiers:
 * Tier 1: Hard Filters (Budget, Region, Usage)
 * Tier 2: Archetype Alignment (STABLE_INCOME, VALUE_ADD, etc.)
 * Tier 3: Soft Similarity Scoring
 * 
 * Returns overall Match Score (0-100), Tier (S/A/B/C), and explicit Mismatch Reasons.
 */

export const MATCH_AUDIENCE_LABEL = '조건에 맞는 고객' as const;

export interface BuyerIntentData {
  maxBudgetKrw: number;
  minYieldPct?: number;
  targetRegions: string[];
  preferredArchetypes?: string[];
  requiresParking?: boolean;
  minParkingSpaces?: number;
}

export interface DealMatchInput {
  dealId: string;
  askingPriceKrw: number;
  capRatePct?: number;
  regionName: string;
  archetype: string;
  parkingSpaces?: number | null;
  hasParking?: boolean;
}

export interface MatchHoldReason {
  code: 'budget' | 'parking' | 'region' | 'yield';
  label: string;
}

export interface ExplainableMatchResult {
  dealId: string;
  outputLabel: typeof MATCH_AUDIENCE_LABEL;
  matchScore: number; // 0 to 100
  matchTier: 'S' | 'A' | 'B' | 'C' | 'DISQUALIFIED';
  isHardFilterPassed: boolean;
  withinConfirmedBudget: boolean;
  budgetFlexApplied: boolean;
  holdReasons: MatchHoldReason[];
  mismatchReasons: string[];
  matchHighlights: string[];
}

export function matchBuyerWithDeal(
  buyer: BuyerIntentData,
  deal: DealMatchInput
): ExplainableMatchResult {
  const mismatchReasons: string[] = [];
  const matchHighlights: string[] = [];
  const holdReasons: MatchHoldReason[] = [];

  // Tier 1: Hard Filter Checks
  let hardFilterPassed = true;

  // 1a. Budget Check: distinguish confirmed ceiling vs system 5% flex
  const withinConfirmedBudget = deal.askingPriceKrw <= buyer.maxBudgetKrw;
  const budgetFlexApplied =
    !withinConfirmedBudget && deal.askingPriceKrw <= buyer.maxBudgetKrw * 1.05;

  if (!withinConfirmedBudget && !budgetFlexApplied) {
    hardFilterPassed = false;
    const overPct = Math.round(((deal.askingPriceKrw - buyer.maxBudgetKrw) / buyer.maxBudgetKrw) * 100);
    const reason = `예산 초과: 희망 예산 대비 ${overPct}% 높음`;
    mismatchReasons.push(reason);
    holdReasons.push({ code: 'budget', label: reason });
  } else if (budgetFlexApplied) {
    const overPct = Math.round(((deal.askingPriceKrw - buyer.maxBudgetKrw) / buyer.maxBudgetKrw) * 100);
    const flexLabel = `확인 예산 상한 초과(시스템 5% 유연 적용, +${overPct}%)`;
    matchHighlights.push(flexLabel);
    holdReasons.push({ code: 'budget', label: flexLabel });
  } else {
    matchHighlights.push('예산 범위 부합');
  }

  // 1b. Region Check
  const regionMatched = buyer.targetRegions.some(
    (r) => deal.regionName.includes(r) || r.includes(deal.regionName)
  );
  if (!regionMatched && buyer.targetRegions.length > 0) {
    hardFilterPassed = false;
    const reason = `지역 불일치: 희망 지역(${buyer.targetRegions.join(', ')}) 미포함`;
    mismatchReasons.push(reason);
    holdReasons.push({ code: 'region', label: reason });
  } else if (regionMatched) {
    matchHighlights.push(`희망 권역(${deal.regionName}) 부합`);
  }

  // 1c. Parking Check (preserve distinct parking hold reason; never collapse into budget)
  const requiredSpaces = buyer.minParkingSpaces ?? (buyer.requiresParking ? 1 : 0);
  if (requiredSpaces > 0) {
    if (deal.hasParking === false) {
      hardFilterPassed = false;
      const reason = '주차 불가: 주차 가능 매물 아님';
      mismatchReasons.push(reason);
      holdReasons.push({ code: 'parking', label: reason });
    } else if (typeof deal.parkingSpaces === 'number' && deal.parkingSpaces < requiredSpaces) {
      hardFilterPassed = false;
      const reason = `주차 부족: 필요 ${requiredSpaces}대 대비 ${deal.parkingSpaces}대`;
      mismatchReasons.push(reason);
      holdReasons.push({ code: 'parking', label: reason });
    } else if (deal.parkingSpaces == null && deal.hasParking == null) {
      holdReasons.push({ code: 'parking', label: '주차 대수 미확인' });
    } else {
      matchHighlights.push('주차 조건 부합');
    }
  }

  if (!hardFilterPassed) {
    return {
      dealId: deal.dealId,
      outputLabel: MATCH_AUDIENCE_LABEL,
      matchScore: 30,
      matchTier: 'DISQUALIFIED',
      isHardFilterPassed: false,
      withinConfirmedBudget,
      budgetFlexApplied,
      holdReasons,
      mismatchReasons,
      matchHighlights,
    };
  }

  // Tier 2: Archetype Alignment (Weight 40%)
  let archetypeScore = 70;
  if (buyer.preferredArchetypes?.includes(deal.archetype)) {
    archetypeScore = 100;
    matchHighlights.push(`선호 아키타입(${deal.archetype}) 일치`);
  }

  // Tier 3: Yield / Soft Metrics (Weight 30%)
  let yieldScore = 80;
  if (buyer.minYieldPct && deal.capRatePct) {
    if (deal.capRatePct >= buyer.minYieldPct) {
      yieldScore = 100;
      matchHighlights.push(`목표 수익률(${buyer.minYieldPct}%) 달성 (현재 ${deal.capRatePct}%)`);
    } else {
      yieldScore = 50;
      const reason = `목표 수익률 미달 (목표 ${buyer.minYieldPct}% vs 현재 ${deal.capRatePct}%)`;
      mismatchReasons.push(reason);
      holdReasons.push({ code: 'yield', label: reason });
    }
  }

  const finalScore = Math.round(0.3 * 100 + 0.4 * archetypeScore + 0.3 * yieldScore);

  let matchTier: 'S' | 'A' | 'B' | 'C' = 'C';
  if (finalScore >= 90) matchTier = 'S';
  else if (finalScore >= 80) matchTier = 'A';
  else if (finalScore >= 70) matchTier = 'B';

  return {
    dealId: deal.dealId,
    outputLabel: MATCH_AUDIENCE_LABEL,
    matchScore: finalScore,
    matchTier,
    isHardFilterPassed: true,
    withinConfirmedBudget,
    budgetFlexApplied,
    holdReasons,
    mismatchReasons,
    matchHighlights,
  };
}
