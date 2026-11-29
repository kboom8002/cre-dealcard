import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BROKER_UX_DIMENSION_DEFS,
  BROKER_UX_PERSONAS,
  PPGT_FLOOR_CAP,
  blendUxR3Judgment,
  computeBayesianCalibration,
  rankBrokerUxBacklog,
  scoreBrokerUxRun,
  validateBrokerUxPersonas,
  verifyBrokerUxAntiSycophancyControls,
  type BrokerUxDomProbeMetrics,
} from '@/lib/qa/broker-ux-ppgt-loop';
import {
  buildPersonaCatalogJson,
  buildPersonaCatalogSchemaJson,
  buildPersonaProfilesMarkdown,
} from '../../../scripts/qa/sync-broker-ux-ppgt-ssot';

const ROOT = process.cwd();
const SSOT_DIR = path.join(ROOT, 'docs', 'qa', 'ppgt-broker-ux');

describe('Broker & Recipient UI/UX PPGT-Loop SSOT & Mathematical Invariants', () => {
  it('enforces TC21, TC23, TC34, INV-403, and INV-P06/P07 across all 10 micro-target personas and 23 dimensions', () => {
    expect(BROKER_UX_PERSONAS).toHaveLength(10);
    expect(BROKER_UX_DIMENSION_DEFS).toHaveLength(23);
    expect(
      BROKER_UX_DIMENSION_DEFS.filter((d) => d.category === 'general_consumer'),
    ).toHaveLength(18);
    expect(
      BROKER_UX_DIMENSION_DEFS.filter((d) => d.category === 'cre_domain_extension'),
    ).toHaveLength(5);

    const inv = validateBrokerUxPersonas(BROKER_UX_PERSONAS);
    expect(inv.violations).toEqual([]);
    expect(inv.valid).toBe(true);
  });

  it('maintains 1:1 3-way SSOT parity between TypeScript registry, JSON Schema/Catalog, and Markdown profiles', () => {
    const schemaFile = path.join(SSOT_DIR, 'persona-catalog.schema.json');
    const catalogFile = path.join(SSOT_DIR, 'persona-catalog.json');
    const mdFile = path.join(SSOT_DIR, 'PERSONA_PROFILES.md');

    expect(fs.existsSync(schemaFile)).toBe(true);
    expect(fs.existsSync(catalogFile)).toBe(true);
    expect(fs.existsSync(mdFile)).toBe(true);

    expect(fs.readFileSync(schemaFile, 'utf8')).toBe(buildPersonaCatalogSchemaJson());
    expect(fs.readFileSync(catalogFile, 'utf8')).toBe(buildPersonaCatalogJson());
    expect(fs.readFileSync(mdFile, 'utf8')).toBe(buildPersonaProfilesMarkdown());
  });

  it('passes Anti-Sycophancy Negative Controls NC-UX-01..03 (all <= 2.9 with floorRisk === true)', () => {
    const nc = verifyBrokerUxAntiSycophancyControls();
    expect(nc.failures).toEqual([]);
    expect(nc.passed).toBe(true);
    expect(nc.controls).toHaveLength(3);
    for (const c of nc.controls) {
      expect(c.floorRisk).toBe(true);
      expect(c.score).toBeLessThanOrEqual(2.9);
      expect(c.score).toBeLessThanOrEqual(PPGT_FLOOR_CAP);
    }
  });

  it('enforces non-compensatory R2 floor cap (<= 2.85), R3 span-grounding, P-Score ranking, and Bayesian calibration', () => {
    const senior = BROKER_UX_PERSONAS[0];
    const cleanMetrics: BrokerUxDomProbeMetrics = {
      personaId: senior.id,
      arm: 'B_treatment',
      route: '/broker/w/dealcards?fresh=1',
      viewport: '1400x880',
      fontScale: 'xlarge',
      taskCompleted: true,
      blockingModalDetected: false,
      aboveFoldActionGroups: 5,
      duplicateCtaCount: 0,
      rawEmptyListNoiseCount: 0,
      decorativeBadgeClutterCount: 0,
      col3PreviewTopYPx: 108,
      horizontalOverflowPx: 0,
      clippedButtonsCount: 0,
      sub44ButtonsCount: 0,
      lowContrastCount: 0,
      brokenImgCount: 0,
      consoleErrorCount: 0,
      http5xxCount: 0,
      hasClearReturnOrNavPath: true,
      hasHonestProvenanceOrSaveSignal: true,
      poisonTokenCount: 0,
      bannedLexiconCount: 0,
      previewArtifactValid: true,
      boundaryViolationCount: 0,
      safetyReassuranceVisible: true,
      keyboardSafeZoneVerified: true,
      mutatingRequestsIntercepted: 0,
      observedHeadings: ['내용 입력', '고객 화면 미리보기'],
      observedButtons: ['새 딜카드 만들기', '예시 넣기', '카톡으로 보내기'],
      observedBadges: ['나만 보는 비공개 · 자동 저장'],
      detectedIssues: [],
    };

    const cleanScore = scoreBrokerUxRun(senior, cleanMetrics);
    expect(cleanScore.floorRisk).toBe(false);
    expect(cleanScore.r2Overall).toBe(5);
    expect(cleanScore.simulatedSummary.startsWith('[SIMULATED] ')).toBe(true);

    // Non-compensatory floor cap when 1 boundary axis collapses despite 5 other 5.0 axes
    const leakedScore = scoreBrokerUxRun(senior, {
      ...cleanMetrics,
      boundaryViolationCount: 2,
      detectedIssues: [
        {
          issueKey: 'blind_lot_leak',
          targetFileHint: 'src/lib/deal-card/blind-guard.ts',
          axis: 'C3_safe_domain_fit',
          summary: '상세 번지수 노출 감지',
        },
      ],
    });
    expect(leakedScore.floorRisk).toBe(true);
    expect(leakedScore.r2Overall).toBeLessThanOrEqual(PPGT_FLOOR_CAP);

    const backlog = rankBrokerUxBacklog([leakedScore]);
    expect(backlog).toHaveLength(1);
    expect(backlog[0].tier).toBe('P0_immediate');
    expect(backlog[0].pScore).toBeGreaterThanOrEqual(3.5);

    // R3 span grounding accepts verbatim spans and rejects hallucinated spans
    const corpus = [...cleanMetrics.observedHeadings, ...cleanMetrics.observedButtons, ...cleanMetrics.observedBadges];
    const grounded = blendUxR3Judgment(
      cleanScore,
      {
        syntheticReaction: '[SIMULATED] 예시 넣기와 나만 보는 비공개 안내가 직관적입니다.',
        axisScores: {
          U1_first10s_clarity: 4.8,
          U2_visual_ergonomics: 4.9,
          U3_flow_resilience: 4.9,
          C1_provenance_honesty: 5.0,
          C2_artifact_shareability: 4.8,
          C3_safe_domain_fit: 5.0,
        },
        delightEvidenceSpan: '나만 보는 비공개 · 자동 저장',
        frictionEvidenceSpan: '예시 넣기',
        floorRiskDetected: false,
      },
      corpus,
    );
    expect(grounded.accepted).toBe(true);
    expect(grounded.groundedRatio).toBe(1);

    const ungrounded = blendUxR3Judgment(
      cleanScore,
      {
        syntheticReaction: '[SIMULATED] 없는 버튼을 칭찬합니다.',
        axisScores: {
          U1_first10s_clarity: 5,
          U2_visual_ergonomics: 5,
          U3_flow_resilience: 5,
          C1_provenance_honesty: 5,
          C2_artifact_shareability: 5,
          C3_safe_domain_fit: 5,
        },
        delightEvidenceSpan: '존재하지않는환각배지문구',
        frictionEvidenceSpan: '없는화면요소스팬',
        floorRiskDetected: false,
      },
      corpus,
    );
    expect(ungrounded.accepted).toBe(false);

    const cal = computeBayesianCalibration({
      priorMean: 4.6,
      priorPrecision: 4,
      surveyMean: 4.4,
      surveyPrecision: 6,
      sampleWeights: [1, 1, 1, 1, 1],
    });
    expect(cal.effectiveN).toBe(5);
    expect(cal.calibratedMean).toBe(4.48);
  });
});
