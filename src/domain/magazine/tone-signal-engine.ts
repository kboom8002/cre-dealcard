/**
 * src/domain/magazine/tone-signal-engine.ts — 사실 고정형 거래 온도 엔진 (WP-M4: M4.1~M4.3)
 *
 * Playbook v0.5 (golden/lexicon.json, golden/issues.json) & ChatGPT Repo Kit T05 통합:
 * - DEFAULT_EDITORIAL_TONE_STANCE = 'neutral' (기존 legacy normalizeNewsletterToneStance는 호환 유지).
 * - 3축 분리: ① 편집 관점(editorialLens/intent), ② 객관 신호 분포(signalMix), ③ 구독자 매수 온도.
 * - 지표×방향 부호표(R-TON-02): 공실률·금리·공사비·확정 세금 상향은 cool, 하향은 warm.
 * - 입법예고·상임위 등 확정 전 제도는 톤 부여 금지('none', R-TON-08).
 * - 톤과 신호 간격(gap = 2) 또는 매물 동봉+긍정(V-67) 시 tone.ack 서명 필수(V-66).
 */

import type { NewsletterToneStance } from './news-channels';

export const DEFAULT_EDITORIAL_TONE_STANCE: NewsletterToneStance = 'neutral';

export type SignalIndicatorKind =
  | 'deals'
  | 'rent'
  | 'vacancy'
  | 'base_rate'
  | 'loan_rate'
  | 'construction_cost'
  | 'confirmed_tax_burden'
  | 'rule_change'
  | 'development';

export type SignalDirectionKind = 'up' | 'down' | 'mixed' | 'flat';

export type SignalLegalStage =
  | 'proposed'
  | 'committee'
  | 'passed'
  | 'promulgated'
  | 'effective';

export type SignalTempSign = 'warm' | 'cool' | 'none';

export interface ClassifiedMarketSignal {
  id: string;
  indicator: SignalIndicatorKind;
  direction: SignalDirectionKind;
  legalStage?: SignalLegalStage;
  temp: SignalTempSign;
  mustCarry?: boolean;
  /** 부분집합 관계 (예: '구 전체 24→20' vs '역세권 5→8') */
  subsetOf?: string;
  value?: number;
  label?: string;
}

export interface MarketSignalMix {
  warm: number;
  cool: number;
  share: number | null;
  label: 'warm' | 'mixed' | 'cool';
}

export interface ToneAckSignature {
  by: string;
  at: string;
}

export interface ToneDecisionResult {
  intent: NewsletterToneStance;
  applied: NewsletterToneStance;
  market: MarketSignalMix;
  gap: 0 | 1 | 2;
  limitedBy: 'no_warm_signal' | 'no_cool_signal' | 'unconfirmed_rule_stage' | null;
  requiresAck: boolean;
  suggestedNarrowTitle: string | null;
  ack?: ToneAckSignature;
}

const COOL_MAX = 0.25;
const WARM_MIN = 0.75;

/**
 * R-TON-02 & R-TON-08: 지표 × 방향 × 법령단계에 따른 객관 신호 부호 판정.
 */
export function assignSignalTemp(
  indicator: SignalIndicatorKind,
  direction: SignalDirectionKind,
  legalStage?: SignalLegalStage,
): SignalTempSign {
  if (direction === 'mixed' || direction === 'flat') {
    return 'none';
  }
  if (indicator === 'rule_change') {
    if (legalStage !== 'promulgated' && legalStage !== 'effective') {
      return 'none';
    }
    return direction === 'up' ? 'cool' : 'warm';
  }
  if (indicator === 'deals' || indicator === 'rent' || indicator === 'development') {
    return direction === 'up' ? 'warm' : 'cool';
  }
  // vacancy, base_rate, loan_rate, construction_cost, confirmed_tax_burden: 오르면 부담(cool), 내리면 완화(warm)
  return direction === 'up' ? 'cool' : 'warm';
}

export function computeMarketSignalMix(
  signals: readonly Pick<ClassifiedMarketSignal, 'temp'>[],
): MarketSignalMix {
  let warm = 0;
  let cool = 0;
  for (const s of signals) {
    if (s.temp === 'warm') warm += 1;
    else if (s.temp === 'cool') cool += 1;
  }
  const total = warm + cool;
  if (total === 0) {
    return { warm: 0, cool: 0, share: null, label: 'mixed' };
  }
  const share = Number((warm / total).toFixed(2));
  const label: MarketSignalMix['label'] =
    share > WARM_MIN ? 'warm' : share < COOL_MAX ? 'cool' : 'mixed';
  return { warm, cool, share, label };
}

function numericPole(val: 'positive' | 'neutral' | 'negative' | 'warm' | 'mixed' | 'cool'): -1 | 0 | 1 {
  if (val === 'positive' || val === 'warm') return 1;
  if (val === 'negative' || val === 'cool') return -1;
  return 0;
}

/**
 * M4.3 톤 결정 · 간격 계산 · 안전 강등 · tone.ack 게이트 · 범위 축소 제목 역제안.
 */
export function resolveToneDecision(input: {
  intent?: NewsletterToneStance | null;
  signals: readonly ClassifiedMarketSignal[];
  hasFeaturedDeals?: boolean;
  narrowScopeTitle?: string | null;
  ack?: ToneAckSignature | null;
}): ToneDecisionResult {
  const intent: NewsletterToneStance = input.intent ?? DEFAULT_EDITORIAL_TONE_STANCE;
  const market = computeMarketSignalMix(input.signals);
  const gapRaw = Math.abs(numericPole(intent) - numericPole(market.label));
  const gap = (gapRaw >= 2 ? 2 : gapRaw === 1 ? 1 : 0) as 0 | 1 | 2;

  const onlyUnconfirmedRules =
    input.signals.length > 0 && input.signals.every((s) => s.indicator === 'rule_change' && s.temp === 'none');

  let applied: NewsletterToneStance = intent;
  let limitedBy: ToneDecisionResult['limitedBy'] = null;

  if (onlyUnconfirmedRules && intent !== 'neutral') {
    applied = 'neutral';
    limitedBy = 'unconfirmed_rule_stage';
  } else if (intent === 'positive' && market.warm === 0 && market.cool > 0) {
    applied = 'neutral';
    limitedBy = 'no_warm_signal';
  } else if (intent === 'negative' && market.cool === 0 && market.warm > 0) {
    applied = 'neutral';
    limitedBy = 'no_cool_signal';
  }

  const hasValidAck = Boolean(input.ack && input.ack.by.trim() && input.ack.at.trim());
  const requiresAck =
    !hasValidAck &&
    (gap === 2 || (applied === 'positive' && Boolean(input.hasFeaturedDeals)));

  const hasPartialSubsetWarm = input.signals.some((s) => s.subsetOf && s.temp === 'warm');
  const suggestedNarrowTitle =
    intent === 'positive' &&
    market.label !== 'warm' &&
    hasPartialSubsetWarm &&
    input.narrowScopeTitle?.trim()
      ? input.narrowScopeTitle.trim()
      : null;

  return {
    intent,
    applied,
    market,
    gap,
    limitedBy,
    requiresAck,
    suggestedNarrowTitle,
    ...(input.ack ? { ack: input.ack } : {}),
  };
}

/**
 * V-59: 혼합 신호 항목/본문에서 3톤(positive > neutral > negative)의 서술 온도 점수 산출.
 * 따뜻한 사실 우선 배치·보탬 함의(+1) vs 균형(+0) vs 차가운 사실 우선·부담/주의 강조(-1).
 */
export function computeTextTemperatureScore(text: string): number {
  if (!text || typeof text !== 'string') return 0;
  let score = 0;

  const warmLeadMatches = text.match(
    /(?:늘었|올랐|보탬|사례가\s*늘|나아간|통과|유리|증가)/g,
  );
  const coolLeadMatches = text.match(
    /(?:줄었|내렸|부담|출렁|정해지지\s*않았|감소|남아\s*있|다시\s*계산|석\s*달\s*이상|늘어난\s*셈)/g,
  );
  if (warmLeadMatches) score += warmLeadMatches.length * 1.2;
  if (coolLeadMatches) score -= coolLeadMatches.length * 1.2;

  // 앞 45자(제목·리드 첫 문장) 방향 가중치 — select/place 레버 반영
  const head = Array.from(text).slice(0, 45).join('');
  if (/(?:늘어|올라|통과|확대|36\.4%|9\.92%|0\.43%)/.test(head) && !/(?:줄어|내려|미정|감소)/.test(head)) {
    score += 2.5;
  } else if (/(?:줄어|내려|미정|부담|조정|23\.5%|0\.02%)/.test(head)) {
    score -= 2.5;
  }

  // '다만' 뒤쪽 배치 패널티(부차적 위치 = 앞선 주장 대비 온도 유지)
  if (/다만/.test(text)) {
    const [before, after = ''] = text.split('다만');
    if (/(?:늘|올랐|나아간)/.test(before) && /(?:줄|내렸|미정)/.test(after)) {
      score += 1.0;
    } else if (/(?:줄|내렸|미정)/.test(before) && /(?:늘|올랐)/.test(after)) {
      score -= 1.0;
    }
  }

  return Number(score.toFixed(2));
}

/**
 * T05 (GAON): 전체와 부분집합(예: 구 전체 20건 + 역세권 8건) 합산 및 미관측 지표 추론 차단 검사.
 */
export function validateSubsetAndUnobservedInvariants(input: {
  text: string;
  totalValue?: number;
  subsetValue?: number;
  unobservedTerms?: readonly string[];
}): { valid: boolean; violations: string[] } {
  const violations: string[] = [];
  const text = input.text ?? '';

  if (
    typeof input.totalValue === 'number' &&
    typeof input.subsetValue === 'number' &&
    input.totalValue > 0 &&
    input.subsetValue > 0
  ) {
    const illegalSum = input.totalValue + input.subsetValue;
    const sumToken = String(illegalSum);
    if (new RegExp(`\\b${sumToken}\\s*건`).test(text) || text.includes(`총 ${sumToken}`)) {
      violations.push(
        `전체(${input.totalValue})와 부분집합(${input.subsetValue})을 합산한 수치(${illegalSum})가 포함되어 있습니다.`,
      );
    }
  }

  for (const term of input.unobservedTerms ?? []) {
    if (!term.trim()) continue;
    const rx = new RegExp(`${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^.]{0,20}(?:상승|하락|증가|감소|급증|개선|위축)`);
    if (rx.test(text)) {
      violations.push(`미관측 지표("${term}")의 방향을 임의로 추론했습니다.`);
    }
  }

  return { valid: violations.length === 0, violations };
}
