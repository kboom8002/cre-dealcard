import { describe, expect, it } from 'vitest';
import {
  COUNCIL_SEALED_HOLDOUT_PERSONAS,
  COUNCIL_WAVE_IDS,
  CRE_PROVIDER_LENS_META,
  FRONTIER_PROVIDERS,
  auditEgressText,
  buildCouncilCriticPrompt,
  parseCouncilReply,
  validateCouncilGrounding,
  verifyCouncilBlindControls,
  verifyCouncilGovernanceInvariants,
} from '@/lib/qa/frontier-council';

describe('Frontier Council — Prompt Self-Consistency & Governance Invariants', () => {
  it('verifies all 3 provider prompts have 5 hunt targets, zero holdout leaks, and self-consistent sample JSON', () => {
    for (const provider of FRONTIER_PROVIDERS) {
      expect(CRE_PROVIDER_LENS_META[provider].huntTargetsKo).toHaveLength(5);

      const prompt = buildCouncilCriticPrompt(provider);
      for (const holdout of COUNCIL_SEALED_HOLDOUT_PERSONAS) {
        expect(prompt).not.toContain(holdout);
      }

      const parsed = parseCouncilReply(prompt, provider);
      expect(parsed.ok).toBe(true);
      expect(parsed.reply?.findings).toHaveLength(1);

      const blind = verifyCouncilBlindControls(parsed.reply!.controlScores);
      expect(blind.passed).toBe(true);
      expect(blind.overHarshWarning).toBe(false);

      const g = validateCouncilGrounding(parsed.reply!.findings[0]);
      expect(g.grounded).toBe(true);

      const egress = auditEgressText(prompt, `prompt-${provider}`);
      expect(egress).toEqual([]);

      for (const wave of COUNCIL_WAVE_IDS) {
        const wavePrompt = buildCouncilCriticPrompt(provider, { wave });
        expect(wavePrompt).toContain('v2.0');
        expect(auditEgressText(wavePrompt, `prompt-${provider}-${wave}`)).toEqual([]);
        const waveParsed = parseCouncilReply(wavePrompt, provider);
        expect(waveParsed.ok).toBe(true);
      }
    }

    const gov = verifyCouncilGovernanceInvariants();
    expect(gov.violations).toEqual([]);
    expect(gov.passed).toBe(true);
  });
});
