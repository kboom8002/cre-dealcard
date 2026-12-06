import { describe, expect, it } from 'vitest';
import {
  FRONTIER_COUNCIL_WEIGHTS,
  buildCouncilImmunityStub,
  buildFixtureCouncilRawReplies,
  compileCouncilConsensus,
  evaluateCouncilAgainstHumanTruth,
  updateCouncilWeightsBounded,
  type GroundTruthIssue,
} from '@/lib/qa/frontier-council';

describe('Frontier Council — Stage 3 Meta-Calibration & $0 Immunity Distillation', () => {
  it('computes Precision/Recall/F1/soloValidHits, excludes disqualified models, and locks small-N cells', () => {
    const baseReplies = buildFixtureCouncilRawReplies();
    const report = compileCouncilConsensus({
      rawReplies: baseReplies,
      builderProvider: 'gemini', // gemini is builder_advisory -> still evaluated for lens accuracy
      mode: 'fixture_baseline',
    });

    const truth: GroundTruthIssue[] = [
      {
        id: 'T-1',
        surfaceKey: 'im:income:A24',
        targetAxisId: 'C1_provenance_honesty',
        sourceKind: 'human_pin',
        labelKo: '렌트롤 비임대 모집단',
      },
      {
        id: 'T-2',
        surfaceKey: 'nl:monthly:deals',
        targetAxisId: 'U2_visual_ergonomics',
        sourceKind: 'human_pin',
        labelKo: '뉴스레터 매물 카드 여백 (gemini 단독 일치)',
      },
    ];

    const evalRes = evaluateCouncilAgainstHumanTruth({ reports: [report], truth });
    expect(evalRes.byProvider.claude.matchedTruePositives).toBe(1);
    expect(evalRes.byProvider.gemini.matchedTruePositives).toBe(2);
    expect(evalRes.byProvider.gemini.soloValidHits).toBe(1);

    // Small-N (<5 per cell, <20 global): all 18 cells PRIOR_LOCKED & mode PROPOSE_ONLY
    const smallUpdate = updateCouncilWeightsBounded(FRONTIER_COUNCIL_WEIGHTS, evalRes);
    expect(smallUpdate.mode).toBe('PROPOSE_ONLY');
    expect(smallUpdate.priorLockedCells).toBe(18);
    expect(smallUpdate.changedCells).toHaveLength(0);

    // Disqualified model predictions must be excluded from meta evaluation
    const disqReport = compileCouncilConsensus({
      rawReplies: {
        ...baseReplies,
        chatgpt: JSON.stringify({
          schemaVersion: 'cre-council/1.0',
          provider: 'chatgpt',
          controlScores: { 'Sample-K': 4.1, 'Sample-L': 1.5, 'Sample-M': 1.5, 'Sample-P': 4.5 },
          findings: [
            {
              surfaceKind: 'im_slide',
              artifactRef: { posture: 'income', archetype: 'A24' },
              targetAxisId: 'C1_provenance_honesty',
              rootCause: 'IMPL_DEFECT',
              severity: 'major',
              selectorOrAnchor: 'A24',
              spanQuote: 'RENT ROLL 층별 임대 현황',
              affectedPersonas: ['BRK-UX-03'],
              huntOrigin: 'taxonomy',
              titleKo: '아첨 실격 모델 예측',
              summaryKo: '',
              suggestedFixKo: '',
            },
          ],
        }),
      },
    });
    const disqEval = evaluateCouncilAgainstHumanTruth({ reports: [disqReport], truth });
    expect(disqEval.byProvider.chatgpt.totalPredicted).toBe(0);
  });

  it('unlocks APPLICABLE bounded EMA (1.0 -> 1.1) when global truth >= 20 and cell matched >= 5, and emits IMMUNITY_PAIR_ stub', () => {
    const syntheticTruth: GroundTruthIssue[] = [];
    for (let i = 1; i <= 6; i += 1) {
      syntheticTruth.push({
        id: `C1-${i}`,
        surfaceKey: `/route-c1-${i}`,
        targetAxisId: 'C1_provenance_honesty',
        sourceKind: 'human_pin',
        labelKo: `진실 ${i}`,
      });
    }
    for (let i = 1; i <= 15; i += 1) {
      syntheticTruth.push({
        id: `U1-${i}`,
        surfaceKey: `/route-u1-${i}`,
        targetAxisId: 'U1_first10s_clarity',
        sourceKind: 'step_fail',
        labelKo: `진실 U1 ${i}`,
      });
    }

    const evalRes = evaluateCouncilAgainstHumanTruth({
      verdicts: [
        {
          schemaVersion: 'cre-council-verdict/1.0',
          verdictId: 'v-1',
          cohort: 'beta-1',
          committedAt: '2026-12-06T00:00:00.000Z',
          committedByRole: 'master',
          rationaleNote: 'test',
          packId: 'p1',
          policySha256: 'a'.repeat(64),
          weightsSha256: 'b'.repeat(64),
          builderExcluded: null,
          eligibleCriticsCount: 3,
          requiredQuorum: 2,
          disqualifiedProviders: [],
          rejectedUnanchored: 0,
          rejectedNumeric: 0,
          minorityCount: 0,
          consensusClusters: [],
          providerGroundedPairs: {
            claude: Array.from({ length: 6 }, (_, i) => `/route-c1-${i + 1}::C1_provenance_honesty`),
          },
        },
      ],
      truth: syntheticTruth,
      nowIso: '2026-12-06T01:00:00.000Z',
    });

    // Claude C1: 6/6 precision=1.0, 6/6 recall=1.0 -> F1=1.0 -> target=1.5 -> 0.8*1.0 + 0.2*1.5 = 1.1
    const upd = updateCouncilWeightsBounded(FRONTIER_COUNCIL_WEIGHTS, evalRes);
    expect(upd.mode).toBe('APPLICABLE');
    expect(upd.changedCells).toHaveLength(1);
    expect(upd.changedCells[0]).toMatchObject({
      provider: 'claude',
      axisId: 'C1_provenance_honesty',
      before: 1,
      after: 1.1,
      matchedCount: 6,
      f1Score: 1,
    });

    const report = compileCouncilConsensus({ rawReplies: buildFixtureCouncilRawReplies() });
    const stub = buildCouncilImmunityStub(report.consensusClusters[0]);
    expect(stub).toContain('export const IMMUNITY_PAIR_COUNCIL_');
    expect(stub).toContain('positive:');
    expect(stub).toContain('negative:');
  });
});
