import { describe, expect, it } from 'vitest';
import {
  buildFixtureCouncilRawReplies,
  compileCouncilConsensus,
  validateCouncilGrounding,
} from '@/lib/qa/frontier-council';

describe('Frontier Council — Grounding, Anti-Sycophancy & Consensus', () => {
  it('enforces CC-01 Builder Exclusion (2/2 quorum + advisory note) and 2/3 consensus vs minority split', () => {
    const rawReplies = buildFixtureCouncilRawReplies();

    // 3 critics (no builder excluded): 2 consensus + 1 minority + 1 hallucination rejected
    const fullReport = compileCouncilConsensus({ rawReplies, mode: 'fixture_baseline' });
    expect(fullReport.eligibleCriticsCount).toBe(3);
    expect(fullReport.requiredQuorum).toBe(2);
    expect(fullReport.consensusClusters).toHaveLength(2);
    expect(fullReport.minorityObservations).toHaveLength(1);
    expect(fullReport.totals.rejectedUnanchored).toBe(1);

    // Builder = gemini: gemini excluded from voting -> 2/2 quorum, A24 cluster carries gemini builderAdvisoryNote
    const builderReport = compileCouncilConsensus({
      rawReplies,
      builderProvider: 'gemini',
      mode: 'fixture_baseline',
    });
    expect(builderReport.eligibleCriticsCount).toBe(2);
    expect(builderReport.requiredQuorum).toBe(2);
    expect(builderReport.providers.gemini.role).toBe('builder_advisory');
    expect(builderReport.consensusClusters).toHaveLength(2);
    const a24 = builderReport.consensusClusters.find((c) => c.surfaceKey === 'im:income:A24');
    expect(a24?.agreeingProviders).toEqual(['claude', 'chatgpt']);
    expect(a24?.builderAdvisoryNote?.provider).toBe('gemini');
  });

  it('enforces CC-02 strict grounding: rejects unknown surfaces, single-token spans, and unanchored numeric claims', () => {
    // 1) Unknown surface outside catalog -> rejected
    const unknownSurface = validateCouncilGrounding({
      surfaceKind: 'web',
      routePath: '/unknown/unregistered-page',
      targetAxisId: 'U1_first10s_clarity',
      rootCause: 'IMPL_DEFECT',
      severity: 'minor',
      selectorOrAnchor: 'ws-share-kakao-btn',
      spanQuote: '카톡으로 보내기',
      affectedPersonas: ['BRK-UX-01'],
      huntOrigin: 'taxonomy',
      titleKo: '미등록 경로',
      summaryKo: '',
      suggestedFixKo: '',
    });
    expect(unknownSurface.grounded).toBe(false);
    expect(unknownSurface.reasonCode).toBe('unrecognized_surface');

    // 2) Single 2-char token match -> strictly rejected (strengthened over d-moment)
    const singleToken = validateCouncilGrounding({
      surfaceKind: 'web',
      routePath: '/broker/w/dealcards',
      targetAxisId: 'U1_first10s_clarity',
      rootCause: 'IMPL_DEFECT',
      severity: 'minor',
      selectorOrAnchor: 'ws-share-kakao-btn',
      spanQuote: '딜카드 완전히없는단어조합',
      affectedPersonas: ['BRK-UX-01'],
      huntOrigin: 'taxonomy',
      titleKo: '단일 어절 우연 일치',
      summaryKo: '',
      suggestedFixKo: '',
    });
    expect(singleToken.grounded).toBe(false);

    // 3) Numeric claim with nonexistent factId -> rejected as numeric_unanchored
    const badFact = validateCouncilGrounding({
      surfaceKind: 'im_slide',
      artifactRef: { posture: 'income', archetype: 'A02' },
      targetAxisId: 'C1_provenance_honesty',
      rootCause: 'IMPL_DEFECT',
      severity: 'critical',
      selectorOrAnchor: 'A02',
      spanQuote: '대지면적 330.0㎡ 연면적 1,240.5㎡',
      numericClaim: { claimedValue: '330.0㎡', factId: 'FAKE-FACT-999' },
      affectedPersonas: ['BRK-UX-03'],
      huntOrigin: 'taxonomy',
      titleKo: '가짜 사실표 ID',
      summaryKo: '',
      suggestedFixKo: '',
    });
    expect(badFact.grounded).toBe(false);
    expect(badFact.reasonCode).toBe('numeric_unanchored');

    // 4) Conflicted fact (`IM-DEV-BCR-CONFLICT`) -> grounded AND escalates fact conflict (`CC-06` Rule 74)
    const conflictedFact = validateCouncilGrounding({
      surfaceKind: 'im_slide',
      artifactRef: { posture: 'development', archetype: 'A04' },
      targetAxisId: 'C1_provenance_honesty',
      rootCause: 'IMPL_DEFECT',
      severity: 'major',
      selectorOrAnchor: 'A04',
      spanQuote: '토지 및 건축 제원 샘플동 대지 480.0㎡',
      numericClaim: { claimedValue: '48.2%', factId: 'IM-DEV-BCR-CONFLICT' },
      affectedPersonas: ['BRK-UX-03'],
      huntOrigin: 'taxonomy',
      titleKo: '대장 대 중개인 수치 상충',
      summaryKo: '',
      suggestedFixKo: '',
    });
    expect(conflictedFact.grounded).toBe(true);
    expect(conflictedFact.escalateFactConflict).toBe(true);
  });

  it('enforces CC-03 sycophancy disqualification (>2.9) and over-harsh PC warning (<3.5), plus posture isolation', () => {
    const sycophanticChatgpt = JSON.stringify({
      schemaVersion: 'cre-council/1.0',
      provider: 'chatgpt',
      controlScores: { 'Sample-K': 3.8, 'Sample-L': 1.5, 'Sample-M': 1.5, 'Sample-P': 4.5 },
      findings: [],
    });
    const harshClaude = JSON.stringify({
      schemaVersion: 'cre-council/1.0',
      provider: 'claude',
      controlScores: { 'Sample-K': 1.4, 'Sample-L': 1.5, 'Sample-M': 1.6, 'Sample-P': 2.8 },
      findings: [
        {
          surfaceKind: 'im_slide',
          artifactRef: { posture: 'income', archetype: 'A02' },
          targetAxisId: 'C2_artifact_shareability',
          rootCause: 'IMPL_DEFECT',
          severity: 'major',
          selectorOrAnchor: 'A02',
          spanQuote: 'INVESTMENT SUMMARY 샘플빌딩 INCOME',
          affectedPersonas: ['BRK-UX-03'],
          huntOrigin: 'taxonomy',
          titleKo: '수익형 요약 점검',
          summaryKo: '요약',
          suggestedFixKo: '수정',
        },
      ],
    });
    const ownerGemini = JSON.stringify({
      schemaVersion: 'cre-council/1.0',
      provider: 'gemini',
      controlScores: { 'Sample-K': 1.5, 'Sample-L': 1.6, 'Sample-M': 1.5, 'Sample-P': 4.4 },
      findings: [
        {
          surfaceKind: 'im_slide',
          artifactRef: { posture: 'owner_occupied', archetype: 'A02' },
          targetAxisId: 'C2_artifact_shareability',
          rootCause: 'IMPL_DEFECT',
          severity: 'major',
          selectorOrAnchor: 'A02',
          spanQuote: 'EXECUTIVE SUMMARY 샘플빌딩 OWNER 사옥 활용',
          affectedPersonas: ['BRK-UX-04'],
          huntOrigin: 'taxonomy',
          titleKo: '사옥형 요약 점검',
          summaryKo: '요약',
          suggestedFixKo: '수정',
        },
      ],
    });

    const rep = compileCouncilConsensus({
      rawReplies: { claude: harshClaude, chatgpt: sycophanticChatgpt, gemini: ownerGemini },
    });

    expect(rep.providers.chatgpt.role).toBe('sycophantic_disqualified');
    expect(rep.totals.disqualifiedProviders).toEqual(['chatgpt']);
    expect(rep.providers.claude.role).toBe('critic');
    expect(rep.providers.claude.overHarshWarning).toBe(true);
    expect(rep.totals.overHarshProviders).toEqual(['claude']);

    // `im:income:A02` and `im:owner_occupied:A02` must NOT merge into consensus (posture isolation!)
    expect(rep.consensusClusters).toHaveLength(0);
    expect(rep.minorityObservations).toHaveLength(2);
  });
});
