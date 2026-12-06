import { describe, expect, it } from 'vitest';
import {
  buildBuiltInEvolutionSeedEvents,
  synthesizeSelfEvolvingLoopReport,
} from '@/lib/qa/self-evolving-loop';
import {
  buildFixtureCouncilRawReplies,
  compileCouncilConsensus,
  type CompactCouncilVerdict,
} from '@/lib/qa/frontier-council';
import { P_SCORE_SSOT } from '@/lib/qa/p-score-ssot';

function toVerdict(
  report: ReturnType<typeof compileCouncilConsensus>,
  cohort = 'beta-1',
): CompactCouncilVerdict {
  return {
    schemaVersion: 'cre-council-verdict/1.0',
    verdictId: 'verdict-test-01',
    cohort,
    committedAt: '2026-12-06T02:00:00.000Z',
    committedByRole: 'master',
    rationaleNote: 'unit test verdict',
    packId: report.packId,
    policySha256: report.policySha256,
    weightsSha256: report.weightsSha256,
    builderExcluded: report.builderExcluded,
    eligibleCriticsCount: report.eligibleCriticsCount,
    requiredQuorum: report.requiredQuorum,
    disqualifiedProviders: report.totals.disqualifiedProviders,
    rejectedUnanchored: report.totals.rejectedUnanchored,
    rejectedNumeric: report.totals.rejectedNumeric,
    minorityCount: report.totals.minorityCount,
    consensusClusters: report.consensusClusters,
  };
}

describe('Frontier Council — Stage 2 Integration with self-evolving-loop', () => {
  it('leaves baseline report 100% identical when no qa_council_verdict event is present', () => {
    const seed = buildBuiltInEvolutionSeedEvents('beta-1');
    const rep = synthesizeSelfEvolvingLoopReport({ events: seed, cohort: 'beta-1' });
    expect(rep.councilSummary).toBeNull();
    expect(rep.agendas.every((a) => !a.agendaId.startsWith('EVO-COUNCIL-'))).toBe(true);
  });

  it('promotes 1-session human pin + council consensus to Hybrid, defers standalone CONTRACT_CHOICE out of active Tier 1 slots, and routes leaf IMPL_DEFECT to Tier 0', () => {
    const councilRep = compileCouncilConsensus({
      rawReplies: buildFixtureCouncilRawReplies(),
    });
    const verdict = toVerdict(councilRep);

    // 1) Standalone council: `/broker/w/dealcards` CONTRACT_CHOICE -> DEFERRED_BACKLOG (copyOnlyScope=true, activeTier1Count === 0!)
    //    `im:income:A24` IMPL_DEFECT on leaf `lease-vacancy.ts` -> TIER_0_PR_DRAFT (`pScore <= 3.49`)
    const standaloneLoop = synthesizeSelfEvolvingLoopReport({
      cohort: 'beta-1',
      events: [
        {
          id: 'v1',
          event_type: 'qa_council_verdict',
          created_at: verdict.committedAt,
          metadata: verdict as unknown as Record<string, unknown>,
        },
      ],
    });

    expect(standaloneLoop.councilSummary?.attached).toBe(true);
    expect(standaloneLoop.awaitingHitlQueue).toHaveLength(0); // 3 active Tier 1 human slots completely untouched!

    const deferredContract = standaloneLoop.deferredBacklogQueue.find(
      (a) => a.surfaceKey === '/broker/w/dealcards',
    );
    expect(deferredContract).toBeDefined();
    expect(deferredContract?.signalSource).toBe('llm_council');
    expect(deferredContract?.copyOnlyScope).toBe(true);
    expect(deferredContract!.pScore).toBeLessThan(P_SCORE_SSOT.tierThresholds.P0_immediate);

    const tier0Leaf = standaloneLoop.readyForBuildQueue.find(
      (a) => a.surfaceKey === 'im:income:A24',
    );
    expect(tier0Leaf).toBeDefined();
    expect(tier0Leaf?.governanceTier).toBe('TIER_0_PR_DRAFT');
    expect(tier0Leaf!.pScore).toBeLessThanOrEqual(P_SCORE_SSOT.frontierCouncil.councilOnlyMaxScore);

    // 2) Add a 1-session human pin on `/broker/w/dealcards` (`U1`) -> promoted to `EVO-COUNCIL-HYB-*` (`signalSource === 'hybrid'`) in active Tier 1!
    const hybridLoop = synthesizeSelfEvolvingLoopReport({
      cohort: 'beta-1',
      events: [
        {
          id: 'pin-u1-1',
          event_type: 'qa_pin_created',
          created_at: '2026-12-06T01:00:00.000Z',
          metadata: {
            id: 'pin-u1-1',
            sessionId: 'human-sess-1',
            routePath: '/broker/w/dealcards',
            targetSelector: '[data-testid="ws-share-kakao-btn"]',
            note: '카톡 공유 버튼 처음 진입 시 블라인드 범위가 헷갈립니다',
            severity: 'major',
          },
        },
        {
          id: 'v1',
          event_type: 'qa_council_verdict',
          created_at: verdict.committedAt,
          metadata: verdict as unknown as Record<string, unknown>,
        },
      ],
    });

    const hybItem = hybridLoop.awaitingHitlQueue.find((a) =>
      a.agendaId.startsWith('EVO-COUNCIL-HYB-'),
    );
    expect(hybItem).toBeDefined();
    expect(hybItem?.signalSource).toBe('hybrid');
    expect(hybItem?.coLocatedSessions).toBe(2); // 1 human session + council quorum
    expect(hybItem!.pScore).toBeGreaterThan(P_SCORE_SSOT.tierThresholds.P0_immediate);
  });

  it('upgrades an existing 2-session human agenda in-place with +1.15 Hybrid boost, escalates SPEC_DEFICIT to Tier 2, and trips circuit breaker on forbidden weakening text', () => {
    // Existing `EVO-STEP-FAIL-P3-04` (`/dc/[seed]`, U2) + council cluster on `/dc/[seed]` U2
    const customVerdict: CompactCouncilVerdict = {
      schemaVersion: 'cre-council-verdict/1.0',
      verdictId: 'verdict-hyb-spec',
      cohort: 'beta-1',
      committedAt: '2026-12-06T03:00:00.000Z',
      committedByRole: 'master',
      rationaleNote: 'hybrid + spec test',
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
      consensusClusters: [
        {
          clusterId: 'COUNCIL-DC-SEED-U2-IMPL-111111',
          surfaceKey: '/dc/[seed]',
          surfaceKind: 'web',
          targetAxisId: 'U2_visual_ergonomics',
          rootCause: 'IMPL_DEFECT',
          severity: 'major',
          criticalVotes: 0,
          majorVotes: 2,
          agreeingProviders: ['claude', 'gemini'],
          eligibleCriticsCount: 3,
          requiredQuorum: 2,
          weightedScore: 2,
          factConflictDetected: false,
          titleKo: '공개 딜카드 하단 문의 단추 여백 보강',
          affectedPersonas: ['BRK-UX-09'],
          anchoredSelectors: ['public-dc-contact-cta'],
          spanQuotes: ['상세 자료 요청하기'],
          providerNotes: [
            {
              provider: 'claude',
              severity: 'major',
              titleKo: '여백 보강',
              summaryKo: '요약',
              suggestedFixKo: '하단 패딩 보강',
              weightApplied: 1,
            },
          ],
        },
        {
          clusterId: 'COUNCIL-IM-DEV-A04-SPEC-222222',
          surfaceKey: 'im:development:A04',
          surfaceKind: 'im_slide',
          targetAxisId: 'C1_provenance_honesty',
          rootCause: 'SPEC_DEFICIT',
          severity: 'critical',
          criticalVotes: 2,
          majorVotes: 0,
          agreeingProviders: ['claude', 'chatgpt'],
          eligibleCriticsCount: 3,
          requiredQuorum: 2,
          weightedScore: 2,
          factConflictDetected: true,
          titleKo: '대장 대 중개인 건폐율 상충 정책 검토',
          affectedPersonas: ['BRK-UX-03'],
          anchoredSelectors: ['A04'],
          spanQuotes: ['토지 및 건축 제원'],
          providerNotes: [],
        },
      ],
    };

    const rep = synthesizeSelfEvolvingLoopReport({
      cohort: 'beta-1',
      events: [
        {
          event_type: 'qa_zero_hint_telemetry',
          metadata: { sessionId: 's1', cohort: 'beta-1', stepVerdicts: { 'P3-04': 'FAIL' } },
        },
        {
          event_type: 'qa_zero_hint_telemetry',
          metadata: { sessionId: 's2', cohort: 'beta-1', stepVerdicts: { 'P3-04': 'FAIL' } },
        },
        {
          event_type: 'qa_council_verdict',
          metadata: customVerdict as unknown as Record<string, unknown>,
        },
      ],
    });

    const upgraded = rep.readyForBuildQueue.find((a) => a.agendaId === 'EVO-STEP-FAIL-P3-04');
    expect(upgraded?.signalSource).toBe('hybrid');
    expect(upgraded?.pScore).toBe(5.75); // base (2.8 + 2*0.9 = 4.6) + 1.15
    expect(upgraded?.valueSpecChain?.contractInterfaces).toContain('anchor:public-dc-contact-cta');

    const tier2Spec = rep.tier2SpecQueue.find((a) => a.surfaceKey === 'im:development:A04');
    expect(tier2Spec).toBeDefined();
    expect(tier2Spec?.governanceTier).toBe('TIER_2_SPEC_DISCOVERY');
    expect(tier2Spec?.valueSpecChain).toBeNull();

    // Forbidden oracle-weakening phrase in council cluster must trip safetyGuards and empty readyForBuildQueue
    const poisonedVerdict: CompactCouncilVerdict = {
      ...customVerdict,
      consensusClusters: [
        {
          ...customVerdict.consensusClusters[0],
          clusterId: 'COUNCIL-POISON-111111',
          surfaceKey: 'im:income:A24',
          titleKo: 'weaken expected_facts to pass test',
        },
      ],
    };
    const poisonedRep = synthesizeSelfEvolvingLoopReport({
      cohort: 'beta-1',
      events: [
        {
          event_type: 'qa_council_verdict',
          metadata: poisonedVerdict as unknown as Record<string, unknown>,
        },
      ],
    });
    expect(poisonedRep.safetyGuards.passed).toBe(false);
    expect(poisonedRep.readyForBuildQueue).toHaveLength(0);
  });
});
