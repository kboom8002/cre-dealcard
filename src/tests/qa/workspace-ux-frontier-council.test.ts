import { describe, expect, it } from 'vitest';
import {
  BROKER_UX_PERSONAS,
  PPGT_FLOOR_CAP,
  validateBrokerUxPersonas,
  verifyBrokerUxAntiSycophancyControls,
} from '../../lib/qa/broker-ux-ppgt-loop';
import {
  FRONTIER_PROVIDERS,
  WORKSPACE_UX_SPECIALIST_LENSES,
  WORKSPACE_UX_SURFACE_IDS,
  auditEgressPack,
  buildFixtureWorkspaceUxRawReplies,
  buildSyntheticWorkspaceUxGroundingCatalog,
  buildWorkspaceUxEvidenceBundleMarkdown,
  buildWorkspaceUxSpecialistPrompt,
  compileWorkspaceUxCouncilReport,
} from '../../lib/qa/frontier-council';
import { brokerExtrasToForm } from '../../domain/building/mobile-im/broker-extras';
import { fictionalizeShowcaseTextForEgress } from '../../lib/qa/frontier-council/showcase-22-council';
import {
  groupAnonymousInboxThreads,
  type InboxThreadItem,
} from '../../app/(broker)/broker/w/inbox/_components/inbox-types';

describe('Phase 2: System Home & 4-Door Workspaces PPGT × 3-Specialist Frontier Council', () => {
  it('enforces PPGT persona invariants (INV-P01..P07), anti-sycophancy controls, and sealed holdout isolation', () => {
    const inv = validateBrokerUxPersonas(BROKER_UX_PERSONAS);
    expect(inv.valid).toBe(true);
    expect(inv.violations).toHaveLength(0);

    const ctrl = verifyBrokerUxAntiSycophancyControls();
    expect(ctrl.passed).toBe(true);

    const catalog = buildSyntheticWorkspaceUxGroundingCatalog();
    expect(catalog.map((c) => c.surfaceId)).toEqual([...WORKSPACE_UX_SURFACE_IDS]);

    const bundleMd = buildWorkspaceUxEvidenceBundleMarkdown({
      packId: 'uxpack-test-01',
      buildStamp: 'cre-ux-workspaces-test',
      generatedAtIso: '2026-12-09T13:00:00.000Z',
      captureMode: 'synthetic_fallback',
      catalog,
    });

    // Sealed holdouts BRK-UX-06 and BRK-UX-10 must never be leaked to external LLM prompts/bundles
    expect(bundleMd).not.toContain('BRK-UX-06');
    expect(bundleMd).not.toContain('BRK-UX-10');
    expect(bundleMd).toContain('BRK-UX-01');
  });

  it('generates 3 orthogonal specialist prompts (Jobsian Essentialist, Korean CRE UX Copywriter, Norman Flow Architect) passing CC-05 egress', () => {
    const catalog = buildSyntheticWorkspaceUxGroundingCatalog();
    const packId = 'pack-20261209-t130000';
    const buildStamp = 'cre-ux-workspaces-test';

    const filesToAudit: Array<{ where: string; text: string }> = [
      {
        where: 'workspace-ux-evidence-bundle.md',
        text: buildWorkspaceUxEvidenceBundleMarkdown({
          packId,
          buildStamp,
          generatedAtIso: '2026-12-09T13:00:00.000Z',
          captureMode: 'synthetic_fallback',
          catalog,
        }),
      },
    ];

    for (const prov of FRONTIER_PROVIDERS) {
      const prompt = buildWorkspaceUxSpecialistPrompt(prov, { packId, buildStamp, catalog });
      expect(prompt).toContain(WORKSPACE_UX_SPECIALIST_LENSES[prov].personaTitleKo);
      expect(prompt).not.toContain('BRK-UX-06');
      expect(prompt).not.toContain('BRK-UX-10');
      filesToAudit.push({ where: `prompt-${prov}.md`, text: prompt });
    }

    // Confirm orthogonal lens differentiation
    expect(filesToAudit.find((f) => f.where === 'prompt-gemini.md')!.text).toContain('초에센셜리즘');
    expect(filesToAudit.find((f) => f.where === 'prompt-claude.md')!.text).toContain('마이크로카피');
    expect(filesToAudit.find((f) => f.where === 'prompt-chatgpt.md')!.text).toContain('포카요케');

    const egress = auditEgressPack(filesToAudit, { allowDemoSeedUuids: true });
    expect(egress.hits).toEqual([]);
    expect(egress.passed).toBe(true);
  });

  it('compiles weighted 3-specialist consensus, blends 0.70*PPGT_R2 + 0.30*Council_R3, rejects ungrounded spans (CC-02), and enforces sycophancy/veto gates (CC-03/04)', () => {
    const catalog = buildSyntheticWorkspaceUxGroundingCatalog();
    const rawReplies = buildFixtureWorkspaceUxRawReplies(catalog, 'cre-ux-workspaces-test');

    // Inject 1 hallucinated ungrounded button pin + 1 specialist home-axis veto + 1 CC-04 human policy pin
    const claudeParsed = JSON.parse(rawReplies.claude);
    claudeParsed.redPenPins.push({
      surfaceId: 'UX-HOME',
      targetAnchor: 'UX-HOME:ghost',
      reasonCode: 'jargon_broker_microcopy',
      severity: 'major',
      governanceScope: 'auto_patchable',
      actionKind: 'REWRITE_COPY',
      originalText: '존재하지않는가상우주선발사버튼',
      suggestedText: '매물 열기',
      note: '화면에 없는 환각 스팬',
    });
    claudeParsed.redPenPins.push({
      surfaceId: 'UX-HOME',
      targetAnchor: 'UX-HOME:door-policy',
      reasonCode: 'cross_door_naming_drift',
      severity: 'major',
      governanceScope: 'human_tier1_2_decision',
      actionKind: 'MERGE',
      originalText: '부동산뉴스',
      suggestedText: '뉴스레터',
      note: '4-Door 상단 명칭 통일 정책 안건',
    });
    // Claude (ux_copywriter, 1.5x authority on ux_microcopy) gives ux_microcopy=2 on UX-IM -> triggers Specialist Veto P0
    claudeParsed.verdicts['UX-IM'] = {
      status: 'NEEDS_POLISH',
      aspectScores: {
        ux_essentialism: 4,
        ux_microcopy: 2,
        ux_ergonomics: 4,
        ux_pokayoke_flow: 4,
        ux_4door_synergy: 4,
      },
      note: '전문 용어 노출로 시니어 중개사 오독 우려',
    };
    rawReplies.claude = JSON.stringify(claudeParsed);

    // Disqualify builder or sycophant check: test sycophantic control score on a separate run
    const report = compileWorkspaceUxCouncilReport({
      rawReplies,
      catalog,
      builderProvider: 'none',
      packId: 'uxpack-test-03',
      buildStamp: 'cre-ux-workspaces-test',
      nowIso: '2026-12-09T13:05:00.000Z',
    });

    expect(report.rejectedPins).toHaveLength(1);
    expect(report.rejectedPins[0]?.reason).toBe('ungrounded_dom_span_cc02');
    expect(report.humanDecisionQueue).toHaveLength(1);
    expect(report.autoPatchQueue.length).toBeGreaterThanOrEqual(3);

    const imCard = report.surfaceCards.find((c) => c.surfaceId === 'UX-IM')!;
    expect(imCard.anySpecialistVeto).toBe(true);
    expect(imCard.priorityTier).toBe('P0_VETO_OR_FAIL');

    // Verify FAIL floor cap <= 2.85 (PPGT_FLOOR_CAP)
    const geminiFailReplies = { ...rawReplies };
    const gemParsed = JSON.parse(geminiFailReplies.gemini);
    gemParsed.verdicts['UX-NL'].status = 'FAIL';
    geminiFailReplies.gemini = JSON.stringify(gemParsed);

    const failReport = compileWorkspaceUxCouncilReport({
      rawReplies: geminiFailReplies,
      catalog,
      packId: 'uxpack-test-04',
      buildStamp: 'cre-ux-workspaces-test',
    });
    const nlCard = failReport.surfaceCards.find((c) => c.surfaceId === 'UX-NL')!;
    expect(nlCard.blendedPpgtCouncilScore).toBeLessThanOrEqual(PPGT_FLOOR_CAP);
  });

  it('guards brokerExtrasToForm against non-array legacy DB values (post_acquisition_plan / investment_points)', () => {
    const form = brokerExtrasToForm({
      post_acquisition_plan: '리모델링 후 재임대' as unknown as string[],
      investment_points: '역세권 코너' as unknown as string[],
    });
    expect(form.postAcquisitionPlanText).toBe('리모델링 후 재임대');
    expect(form.investmentPointsText).toBe('역세권 코너');
  });

  it('groups same-day same-building anonymous viewer logs into one high_interest row while keeping pending_gate & named clients intact', () => {
    const baseThread = (overrides: Partial<InboxThreadItem>): InboxThreadItem => ({
      id: 'view_1',
      clientName: '익명 열람객',
      clientPhone: '',
      clientGrade: '일반',
      buildingTitle: '[합성시험] 서교동 코너 빌딩',
      buildingId: 'bld-1',
      latestEvent: '열람',
      updatedAt: '2026-12-09T02:00:00.000Z',
      openCount: 1,
      isRead: false,
      status: 'active',
      shareToken: 'tok',
      events: [],
      budget: '',
      preferredRegion: '',
      ...overrides,
    });

    const input: InboxThreadItem[] = [
      baseThread({ id: 'view_1', updatedAt: '2026-12-09T01:00:00.000Z' }),
      baseThread({ id: 'view_2', updatedAt: '2026-12-09T03:00:00.000Z' }),
      baseThread({ id: 'view_3', updatedAt: '2026-12-09T05:00:00.000Z' }),
      baseThread({
        id: 'view_pending',
        status: 'pending_gate',
        gateStatus: 'pending',
        updatedAt: '2026-12-09T06:00:00.000Z',
      }),
      baseThread({
        id: 'client_1',
        clientName: '홍길동 대표',
        clientPhone: '010-1234-5678',
        updatedAt: '2026-12-09T04:00:00.000Z',
      }),
    ];

    const grouped = groupAnonymousInboxThreads(input);
    expect(grouped).toHaveLength(3);
    const anonMerged = grouped.find((t) => t.buildingId === 'bld-1' && t.gateStatus !== 'pending');
    expect(anonMerged).toBeDefined();
    expect(anonMerged?.openCount).toBe(3);
    expect(anonMerged?.status).toBe('high_interest');
    expect(grouped.some((t) => t.id === 'view_pending')).toBe(true);
    expect(grouped.some((t) => t.id === 'client_1')).toBe(true);
  });

  it('preserves Korean "메모로 30초" during egress road-number scrubbing without turning 30초 into 일대초', () => {
    const res = fictionalizeShowcaseTextForEgress('매물 메모로 30초 만에 만들기');
    expect(res).toContain('30초');
    expect(res).not.toContain('일대초');
  });
});
