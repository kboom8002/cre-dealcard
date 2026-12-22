import { describe, expect, it } from 'vitest';
import {
  aggregateL9ReportsWithPScore,
  computeL9OrthogonalityMatrix,
  computeNonCompensatoryOverall5,
  L9_BROWSER_UAT_SCHEMA_VERSION,
  L9_ORTHOGONAL_PERSONAS,
  renderPersonaBrowserPromptMarkdown,
  validateL9AgentReport,
  type L9BrowserAgentReport,
} from '@/lib/qa/l9-orthogonal-browser-uat';

describe('L9(3^4) Orthogonal 9-Persona × 3 Frontier Browser Agents UAT Kit', () => {
  it('proves exact zero pairwise Pearson correlation (r = 0.0000) across all 6 factor pairs and balanced 3-LLM coverage', () => {
    const proof = computeL9OrthogonalityMatrix();
    expect(proof.personaCount).toBe(9);
    expect(proof.isStrictlyOrthogonal).toBe(true);
    expect(proof.maxAbsCorrelation).toBe(0);
    for (const [pairKey, rVal] of Object.entries(proof.factorCorrelations)) {
      expect(rVal, `Factor pair ${pairKey} must have r = 0`).toBe(0);
    }

    // Every provider (Claude, ChatGPT, Gemini) covers all 3 devices, all 3 dirty memo types, and all 3 postures
    for (const provider of ['claude', 'chatgpt', 'gemini'] as const) {
      const b = proof.providerBalance[provider];
      expect(b.count).toBe(3);
      expect(b.devices).toHaveLength(3);
      expect(b.memos).toHaveLength(3);
      expect(b.postures).toHaveLength(3);
    }

    // Exactly 1 zero-profile 0->1 onboarding persona and 1 fast-pilot persona per provider
    for (const provider of ['claude', 'chatgpt', 'gemini'] as const) {
      const sub = L9_ORTHOGONAL_PERSONAS.filter((p) => p.assignedProvider === provider);
      expect(sub.filter((p) => p.startsAtZeroProfile)).toHaveLength(1);
      expect(sub.filter((p) => p.pilotFastTrack)).toHaveLength(1);
    }
  });

  it('enforces strict @credeal.test isolation and synthetic 010-0000-010x non-PII contacts in every prompt', () => {
    for (const persona of L9_ORTHOGONAL_PERSONAS) {
      expect(persona.testEmail).toMatch(/^uat-l9-p0[1-9]@credeal\.test$/);
      expect(persona.dirtyByodMemo).toMatch(/010-0000-010[1-9]/);
      expect(persona.testEmail).not.toMatch(/gyoseok|xanova|yaky99|e2e-playwright/i);

      const md = renderPersonaBrowserPromptMarkdown(persona, {
        passwordPlaceholder: '<TEST_PW>',
      });
      expect(md).toContain('https://www.credeal.net/login?switch=1');
      expect(md).toContain(persona.personaId);
      expect(md).toContain(L9_BROWSER_UAT_SCHEMA_VERSION);
    }
  });

  it('applies non-compensatory floor cap on blind leaks (<= 2.0) and abandonment (<= 2.5) and ranks cross-model findings by P-Score', () => {
    const highScores = {
      U1_spatialConstancyAndHierarchy: 4.8,
      U2_koreanBrokerLexiconAndClarity: 4.7,
      U3_blindSecurityAndDataHonesty: 4.9,
      U4_deliverableEditorialAesthetics: 4.6,
      U5_fourDoorContinuityAndRecovery: 4.8,
    };
    expect(
      computeNonCompensatoryOverall5(highScores, { abandoned: false, blindLeakDetected: true }),
    ).toBeLessThanOrEqual(2.0);
    expect(
      computeNonCompensatoryOverall5(highScores, { abandoned: true, blindLeakDetected: false }),
    ).toBeLessThanOrEqual(2.5);

    const sampleReport1: L9BrowserAgentReport = {
      schemaVersion: L9_BROWSER_UAT_SCHEMA_VERSION,
      personaId: 'L9-P01',
      provider: 'claude',
      modelLabel: 'Claude Chrome Agent',
      evaluatedAtIso: '2026-12-22T12:00:00Z',
      viewportUsed: { width: 390, height: 844, fontScaleLabel: '아주크게 (21px, 가+ 2회)' },
      overallCompletedAll6Steps: true,
      abandonedAtStep: null,
      blindLeakDetected: false,
      leakedTokensObserved: [],
      expertScores5: {
        U1_spatialConstancyAndHierarchy: 4.3,
        U2_koreanBrokerLexiconAndClarity: 4.2,
        U3_blindSecurityAndDataHonesty: 4.8,
        U4_deliverableEditorialAesthetics: 4.4,
        U5_fourDoorContinuityAndRecovery: 4.1,
      },
      nonCompensatoryOverall5: 4.39,
      executiveSummaryKo: '모바일 21px에서도 블라인드 누출 0건으로 6단계 완주.',
      stepLogs: [
        {
          stepId: 'STEP_1_LOGIN_HOME',
          completed: true,
          abandoned: false,
          jargonStopWordsHit: [],
          elapsedFeel: 'fast',
          observedUrl: 'https://www.credeal.net/broker',
          brokerReactionKo: '큰글씨로 바꿔도 가로로 안 넘쳐서 편하네.',
        },
      ],
      findings: [
        {
          findingId: 'L9-P01-F01',
          severity: 'major',
          governanceScope: 'auto_patchable',
          stepId: 'STEP_4_DC_TO_IM_EXPORT',
          surfaceOrUrl: '/broker/w/im',
          spanQuote: '발표자료 내보내기 안내 문구 예시',
          brokerFrictionKo: '버튼 두 개가 비슷해 보임',
          expertAestheticAnalysisKo: '주행동 위계 강화 필요',
          fixProposalKo: '단일 56px 솔리드 블루 주행동 유지',
          blastRadius: 'low',
        },
      ],
    };

    const sampleReport2: L9BrowserAgentReport = {
      ...sampleReport1,
      personaId: 'L9-P05',
      provider: 'chatgpt',
      modelLabel: 'ChatGPT Operator',
      findings: [
        {
          ...sampleReport1.findings[0],
          findingId: 'L9-P05-F01',
        },
        {
          findingId: 'L9-P05-F02',
          severity: 'minor',
          governanceScope: 'auto_patchable',
          stepId: 'STEP_5_NEWSLETTER_DRAFT',
          surfaceOrUrl: '/broker/w/newsletter',
          spanQuote: '이번 주 소식 보조 라벨',
          brokerFrictionKo: '사소한 여백 차이',
          expertAestheticAnalysisKo: '하단 패딩 4px 보정 권장',
          fixProposalKo: '카드 간격 16px 통일',
          blastRadius: 'low',
        },
      ],
    };

    expect(validateL9AgentReport(sampleReport1).valid).toBe(true);
    const agg = aggregateL9ReportsWithPScore([sampleReport1, sampleReport2]);
    expect(agg.uat10GoNoGo).toBe('GO');
    expect(agg.rankedFindings).toHaveLength(2);
    expect(agg.rankedFindings[0].providersAgreeing).toEqual(['chatgpt', 'claude']);
    expect(agg.rankedFindings[0].pScore).toBeGreaterThan(agg.rankedFindings[1].pScore);
  });
});
