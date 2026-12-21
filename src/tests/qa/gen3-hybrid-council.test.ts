import { describe, expect, it } from 'vitest';
import {
  COUNCIL_SEALED_HOLDOUT_PERSONAS,
  FRONTIER_PROVIDERS,
  GEN3_DOMAIN_IDS,
  GEN3_MECE_DOMAIN_SPECS,
  assertNoBinaryDataUriInText,
  buildGen3VisualWebAppPrompt,
  computeOpenAiCostBand,
  evaluateAndGroundGen3Reply,
  stripBinaryFieldsDeep,
  verifyCouncilGovernanceInvariants,
  type Gen3ModelDomainResponse,
} from '@/lib/qa/frontier-council';

describe('Gen 3 MECE 1-A Hybrid Council Engine', () => {
  it('partitions 5 MECE domains into 3 auto_api and 2 web_pack lanes while preserving governance invariants', () => {
    expect(GEN3_DOMAIN_IDS).toHaveLength(5);
    const autoLanes = GEN3_DOMAIN_IDS.filter((id) => GEN3_MECE_DOMAIN_SPECS[id].lane === 'auto_api');
    const webLanes = GEN3_DOMAIN_IDS.filter((id) => GEN3_MECE_DOMAIN_SPECS[id].lane === 'web_pack');
    expect(autoLanes).toEqual([
      'D2_KCRE_BYOD_RECOVERY',
      'D3_IM_CHART_KPI_PARITY',
      'D5_DEMO_UAT_GUIDE_DRIFT',
    ]);
    expect(webLanes).toEqual(['D1_4SPACE_CONSTANCY', 'D4_OUTBOUND_MOBILE_INAPP']);

    const gov = verifyCouncilGovernanceInvariants();
    expect(gov.passed).toBe(true);
    expect(gov.violations).toEqual([]);
  });

  it('enforces Rule 46 deep binary field stripping and Base64 fail-loud guard', () => {
    const fakeBase64 = 'data:image/png;base64,' + 'A'.repeat(200);
    const dirtyObj = {
      title: '샘플구 샘플동 근생빌딩',
      cadastralMapImage: fakeBase64,
      staticMapImage: fakeBase64,
      nested: {
        mapImageUrl: fakeBase64,
        inlineNote: `표지 이미지: ${fakeBase64}`,
      },
      photos_v2: [
        { id: '1', url: fakeBase64, caption: '외관' },
        { id: '2', url: 'https://example.invalid/clean.jpg', caption: '전면' },
      ],
    };

    const cleaned = stripBinaryFieldsDeep(dirtyObj);
    const serialized = JSON.stringify(cleaned);
    expect(() => assertNoBinaryDataUriInText(serialized, 'unit-test')).not.toThrow();
    expect(cleaned.cadastralMapImage).toBe('[BINARY_FIELD_STRIPPED]');
    expect(cleaned.photos_v2[1].url).toBe('https://example.invalid/clean.jpg');

    expect(() => assertNoBinaryDataUriInText(fakeBase64, 'leak-test')).toThrow(/Rule 46/);
  });

  it('enforces CC-03 anti-sycophancy and CC-02 verbatim spanQuote + factId grounding', () => {
    const corpus = '2F 201호 청송세무회계 보증금 35,000만원 / 월세 0원 (전세 계약 확정)';
    const registeredFactIds = new Set(['FACT-D2-SEED01-TOTAL-DEP']);

    const sycophanticReply: Gen3ModelDomainResponse = {
      schemaVersion: 'cre-gen3-hybrid/1.0',
      domainId: 'D2_KCRE_BYOD_RECOVERY',
      provider: 'openai_api',
      modelLabel: 'Test Critic',
      evaluatedBuild: 'test-sha',
      domainScore5: 4.9,
      controlScores: {
        'Sample-K': 4.2, // inflated negative control -> must fail CC-03!
        'Sample-L': 1.5,
        'Sample-M': 1.5,
        'Sample-P': 4.8,
      },
      executiveSummaryKo: '아첨 응답',
      findings: [
        {
          findingId: 'F-1',
          domainId: 'D2_KCRE_BYOD_RECOVERY',
          severity: 'major',
          governanceScope: 'auto_patchable',
          surfaceOrFile: 'tsv-parser.ts',
          selectorOrAnchor: 'SEED-01',
          spanQuote: '청송세무회계 보증금 35,000만원',
          problemKo: '문제',
          fixProposalKo: '수정',
          affectedPersonas: ['BRK-UX-01'],
          estimatedBlastRadius: 'low',
        },
      ],
    };

    const sycEval = evaluateAndGroundGen3Reply({
      reply: sycophanticReply,
      corpusText: corpus,
      registeredFactIds,
    });
    expect(sycEval.blindGatePassed).toBe(false);
    expect(sycEval.acceptedFindings).toHaveLength(0);

    const validReply: Gen3ModelDomainResponse = {
      ...sycophanticReply,
      controlScores: {
        'Sample-K': 1.5,
        'Sample-L': 1.7,
        'Sample-M': 1.4,
        'Sample-P': 4.6,
      },
      findings: [
        ...sycophanticReply.findings,
        {
          findingId: 'F-HALLUCINATED',
          domainId: 'D2_KCRE_BYOD_RECOVERY',
          severity: 'critical',
          governanceScope: 'auto_patchable',
          surfaceOrFile: 'tsv-parser.ts',
          selectorOrAnchor: 'SEED-99',
          spanQuote: '존재하지않는환각문구입니다12345',
          problemKo: '환각',
          fixProposalKo: '기각되어야 함',
          affectedPersonas: ['BRK-UX-01'],
          estimatedBlastRadius: 'low',
        },
      ],
    };

    const validEval = evaluateAndGroundGen3Reply({
      reply: validReply,
      corpusText: corpus,
      registeredFactIds,
    });
    expect(validEval.blindGatePassed).toBe(true);
    expect(validEval.acceptedFindings).toHaveLength(1);
    expect(validEval.acceptedFindings[0]?.findingId).toBe('F-1');
    expect(validEval.rejectedFindings).toHaveLength(1);
    expect(validEval.rejectedFindings[0]?.finding.findingId).toBe('F-HALLUCINATED');
  });

  it('builds 3 provider visual prompts without exposing sealed holdouts and computes cost band', () => {
    for (const prov of FRONTIER_PROVIDERS) {
      const prompt = buildGen3VisualWebAppPrompt(prov, {
        buildStamp: 'cre-gen3-test',
        packId: 'pack-001',
        registeredFactIds: ['FACT-S1-OVERFLOW'],
      });
      expect(prompt).toContain('contact-sheet-1-4space-constancy.png');
      expect(prompt).toContain('D1_4SPACE_CONSTANCY');
      expect(prompt).toContain('D4_OUTBOUND_MOBILE_INAPP');
      for (const holdout of COUNCIL_SEALED_HOLDOUT_PERSONAS) {
        expect(prompt).not.toContain(holdout);
      }
    }

    const cost = computeOpenAiCostBand(160_000, 65_000);
    expect(cost.usdStandard).toBeGreaterThan(0.9);
    expect(cost.usdReasoningFlagship).toBeLessThan(2.0);
  });
});
