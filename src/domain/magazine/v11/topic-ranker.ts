/**
 * src/domain/magazine/v11/topic-ranker.ts
 *
 * Event-level deduplication & TopicRanker (05-render.md formula):
 *   base = 100 * (0.22 decisionImpact + 0.18 regionAudienceFit + 0.17 expectationGap
 *               + 0.15 freshness + 0.13 evidenceQuality + 0.10 novelty + 0.05 visualValue)
 *   score = base - 25*sameEventPenalty - 15*semanticPenalty - 10*recentSentPenalty + 8*extraDecisionValue
 */

import type { FactV11 } from "./types";

export interface TopicCandidate {
  eventId: string;
  title: string;
  leadFact: FactV11;
  channel: "real_estate" | "economy_finance" | "tax_wealth" | "commercial_trend" | "culture_lifestyle";
  /** 0~1 normalized factors */
  decisionImpact: number;
  regionAudienceFit: number;
  expectationGap: number;
  freshness: number;
  evidenceQuality: number;
  novelty: number;
  visualValue: number;
  extraDecisionValue?: number;
  /** Penalties (0 or 1) */
  recentSentOverlap?: boolean;
  semanticTopicKey?: string;
}

export interface RankedTopicSelection {
  selected: Array<TopicCandidate & { score: number; reason: string }>;
  rejected: Array<{ eventId: string; title: string; score: number; rejectReason: string }>;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export function computeTopicBaseScore(c: TopicCandidate): number {
  return (
    100 *
    (0.22 * clamp01(c.decisionImpact) +
      0.18 * clamp01(c.regionAudienceFit) +
      0.17 * clamp01(c.expectationGap) +
      0.15 * clamp01(c.freshness) +
      0.13 * clamp01(c.evidenceQuality) +
      0.1 * clamp01(c.novelty) +
      0.05 * clamp01(c.visualValue))
  );
}

/**
 * 사건 단위 중복 제거 및 주기별 상위 카드(daily 3 / weekly 4 / monthly 4) 선별.
 * 선택 사유와 탈락 사유를 감사 로그로 함께 반환한다.
 */
export function rankAndSelectTopics(
  candidates: readonly TopicCandidate[],
  options: {
    targetCount: number;
    recentSentEventIds?: ReadonlySet<string>;
  },
): RankedTopicSelection {
  const recent = options.recentSentEventIds ?? new Set<string>();
  // 1) Deduplicate identical eventId, keeping highest evidenceQuality * base score
  const byEvent = new Map<string, TopicCandidate>();
  const rejected: RankedTopicSelection["rejected"] = [];

  for (const c of candidates) {
    if (c.leadFact.status === "cancelled") {
      rejected.push({
        eventId: c.eventId,
        title: c.title,
        score: 0,
        rejectReason: "해제 거래(cancelled)로 후보에서 자동 제외",
      });
      continue;
    }
    const existing = byEvent.get(c.eventId);
    if (!existing) {
      byEvent.set(c.eventId, c);
      continue;
    }
    const keepNew = c.evidenceQuality > existing.evidenceQuality ||
      (c.evidenceQuality === existing.evidenceQuality && computeTopicBaseScore(c) > computeTopicBaseScore(existing));
    if (keepNew) {
      rejected.push({
        eventId: existing.eventId,
        title: existing.title,
        score: Math.round(computeTopicBaseScore(existing) * 10) / 10,
        rejectReason: "동일 사건(eventId) 내 더 높은 근거 품질 기사로 대체",
      });
      byEvent.set(c.eventId, c);
    } else {
      rejected.push({
        eventId: c.eventId,
        title: c.title,
        score: Math.round(computeTopicBaseScore(c) * 10) / 10,
        rejectReason: "동일 사건(eventId) 중복 병합",
      });
    }
  }

  // 2) Greedy selection with semantic overlap & recent-sent penalties
  const pool = [...byEvent.values()];
  const selected: RankedTopicSelection["selected"] = [];
  const usedSemanticKeys = new Set<string>();

  while (selected.length < options.targetCount && pool.length > 0) {
    let bestIdx = 0;
    let bestScore = -Infinity;

    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      const base = computeTopicBaseScore(c);
      const semanticPenalty = c.semanticTopicKey && usedSemanticKeys.has(c.semanticTopicKey) ? 15 : 0;
      const recentPenalty = c.recentSentOverlap || recent.has(c.eventId) ? 10 : 0;
      const extraBonus = c.extraDecisionValue ? 8 * clamp01(c.extraDecisionValue) : 0;
      const score = Math.round((base - semanticPenalty - recentPenalty + extraBonus) * 10) / 10;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    const [winner] = pool.splice(bestIdx, 1);
    if (winner.semanticTopicKey) usedSemanticKeys.add(winner.semanticTopicKey);
    selected.push({
      ...winner,
      score: bestScore,
      reason: `종합 ${bestScore}점 (영향 ${(winner.decisionImpact * 100).toFixed(0)}·적합 ${(winner.regionAudienceFit * 100).toFixed(0)}·신선 ${(winner.freshness * 100).toFixed(0)})`,
    });
  }

  for (const rem of pool) {
    rejected.push({
      eventId: rem.eventId,
      title: rem.title,
      score: Math.round(computeTopicBaseScore(rem) * 10) / 10,
      rejectReason: `상위 ${options.targetCount}건 편성 정원 초과`,
    });
  }

  return { selected, rejected };
}
