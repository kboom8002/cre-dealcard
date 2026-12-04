// @vitest-environment jsdom
import React from "react";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextRequest } from "next/server";
import {
  P_SCORE_CONFIG_SHA256,
  P_SCORE_SSOT,
  computeDeterministicSha256Hex,
  isSharedBlastRadiusFile,
  validatePScoreSsot,
  verifyParetoNonDegradation,
} from "@/lib/qa/p-score-ssot";
import {
  verifyDeterministicProbePairs,
  verifyR1Static35Rules,
} from "@/lib/qa/broker-ux-ppgt-loop";
import {
  buildBaselineCleanRuns,
  sanitizeZeroHintTelemetry,
  synthesizeSelfEvolvingLoopReport,
  verifySelfEvolvingSafetyGuards,
} from "@/lib/qa/self-evolving-loop";
import { GET as getQaWorkbench, POST as postQaWorkbench } from "@/app/api/public/qa-workbench/route";
import TestGuidePage from "@/app/testguide/page";

describe("Co-Evolution Loop v2 (12-Point Peer Review Invariants)", () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    globalThis.__CRE_QA_EVOLUTION_EVENTS__ = [];
    process.env.CRE_ENFORCE_QA_GATE = "1";
    process.env.QA_ACCESS_KEY = "test_master_key_001";
    process.env.QA_TESTER_ACCESS_KEY = "test_tester_key_002";
    process.env.QA_BROKER_ACCESS_KEY = "test_broker_key_003";
  });

  afterEach(() => {
    process.env = { ...origEnv };
    globalThis.__CRE_QA_EVOLUTION_EVENTS__ = [];
    vi.restoreAllMocks();
  });

  it("1. [High #8] enforces Zero-Content data minimization (drops shortAnswers & deviceLabel) and honors consentGranted=false opt-out", async () => {
    const sanitized = sanitizeZeroHintTelemetry({
      sessionId: "zh-broker-test-01",
      cohort: "Beta-1",
      actorRole: "broker",
      guideKind: "broker_kit",
      viewportBucket: "mobile",
      hintsOpened: ["1단계(제목수정)"],
      stepVerdicts: { m1: "PASS", P3_04: "FAIL" },
      hesitationCount: 3,
      misclickCount: 1,
      shortAnswers: {
        ansM1: "마포구 동교동 189-6 문의자 010-1234-5678 민감 서술 텍스트",
      },
      deviceLabel: "아이폰 개인기기 문자열",
    });

    expect("shortAnswers" in sanitized).toBe(false);
    expect("deviceLabel" in sanitized).toBe(false);
    expect(sanitized.viewportBucket).toBe("mobile");
    expect(sanitized.consentGranted).toBe(true);

    // (a) Opt-out request (`consentGranted: false`) -> skipped without storage
    const optOutReq = new NextRequest(
      "http://localhost:3000/api/public/qa-workbench?qaKey=test_broker_key_003",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "zero_hint_telemetry",
          sessionId: "optout-session-1",
          cohort: "beta-1",
          consentGranted: false,
          hintsOpened: ["1단계(제목수정)"],
          shortAnswers: { ansM1: "전송되면 안 되는 문장" },
        }),
      }
    );
    const optOutRes = await postQaWorkbench(optOutReq);
    expect(optOutRes.status).toBe(200);
    const optOutJson = await optOutRes.json();
    expect(optOutJson.skippedByOptOut).toBe(true);
    expect(optOutJson.telemetry).toBeNull();
    expect(globalThis.__CRE_QA_EVOLUTION_EVENTS__?.length ?? 0).toBe(0);

    // (b) Opt-in request attempting to smuggle shortAnswers -> stripped at ingress
    const optInReq = new NextRequest(
      "http://localhost:3000/api/public/qa-workbench?qaKey=test_broker_key_003",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "zero_hint_telemetry",
          sessionId: "optin-session-1",
          cohort: "beta-1",
          consentGranted: true,
          viewportBucket: "mobile",
          hintsOpened: ["1단계(제목수정)"],
          shortAnswers: { ansM1: "동교동 189-6 서술 텍스트" },
          deviceLabel: "갤럭시 S24",
        }),
      }
    );
    const optInRes = await postQaWorkbench(optInReq);
    expect(optInRes.status).toBe(200);
    const optInJson = await optInRes.json();
    expect(optInJson.telemetry.shortAnswers).toBeUndefined();
    expect(optInJson.telemetry.deviceLabel).toBeUndefined();
    expect(optInJson.telemetry.viewportBucket).toBe("mobile");
  });

  it("2. [High #1] locks R² in Small-N (<20), filters n=1 single-session noise, and promotes >=2 co-located sessions", () => {
    const report = synthesizeSelfEvolvingLoopReport({
      cohort: "beta-1",
      events: [
        {
          event_type: "qa_zero_hint_telemetry",
          metadata: {
            sessionId: "s1",
            cohort: "beta-1",
            hintsOpened: ["1단계(제목수정)"],
            stepVerdicts: { "P3-04": "FAIL", "P3-06": "FAIL" }, // P3-06 fails only in s1 (noise!)
            hesitationCount: 2,
          },
        },
        {
          event_type: "qa_zero_hint_telemetry",
          metadata: {
            sessionId: "s2",
            cohort: "beta-1",
            hintsOpened: ["1단계(제목수정)"],
            stepVerdicts: { "P3-04": "FAIL", "P3-06": "PASS" }, // P3-04 fails in both s1 & s2!
            hesitationCount: 2,
          },
        },
        {
          event_type: "qa_zero_hint_telemetry",
          metadata: {
            sessionId: "s3",
            cohort: "beta-1",
            hintsOpened: ["1단계(제목수정)", "2단계(제안서수익률)"], // 2단계 opened only in s3 (noise!)
            stepVerdicts: { "P3-04": "PASS" },
            hesitationCount: 1,
          },
        },
        {
          event_type: "qa_zero_hint_telemetry",
          metadata: {
            sessionId: "s4",
            cohort: "beta-1",
            hintsOpened: [],
            stepVerdicts: { "P3-04": "PASS" },
            hesitationCount: 0,
          },
        },
      ],
    });

    // Small-N lock (`N=4 < 20`)
    expect(report.smallNConcordance.effectiveSampleSize).toBe(4);
    expect(report.smallNConcordance.calibrationRegime).toBe("SMALL_N_NONPARAMETRIC");
    expect(report.smallNConcordance.rSquared).toBeNull();
    expect(report.smallNConcordance.parametricWeightsLocked).toBe(true);
    expect(report.smallNConcordance.singleSessionNoiseFilteredCount).toBeGreaterThanOrEqual(2);

    // Single-session noise (`P3-06` n=1, `2단계` C1 n=1) must NOT generate agendas
    expect(report.agendas.find((a) => a.agendaId === "EVO-STEP-FAIL-P3-06")).toBeUndefined();
    expect(report.agendas.find((a) => a.agendaId === "EVO-CAL-C1_PROVENANCE_HONESTY")).toBeUndefined();

    // Co-located >=2 sessions (`P3-04` n=2 leaf component -> Tier 0 PR Draft; `U1` n=3 -> Tier 1 1-Tap)
    const tier0 = report.readyForBuildQueue.find((a) => a.agendaId === "EVO-STEP-FAIL-P3-04");
    expect(tier0).toBeDefined();
    expect(tier0?.rootCauseCategory).toBe("IMPL_DEFECT");
    expect(tier0?.governanceTier).toBe("TIER_0_PR_DRAFT");
    expect(tier0?.status).toBe("READY_FOR_PR_DRAFT");

    const tier1 = report.awaitingHitlQueue.find(
      (a) => a.agendaId === "EVO-CAL-U1_FIRST10S_CLARITY"
    );
    expect(tier1).toBeDefined();
    expect(tier1?.rootCauseCategory).toBe("CONTRACT_CHOICE");
    expect(tier1?.governanceTier).toBe("TIER_1_ONE_TAP");
  });

  it("3. [High #2, #3 & Low #1] validates p-score.json SHA-256 SSOT, escalates shared core files out of Tier 0, and enforces Pareto goldenHoldTolerance (0.05)", () => {
    // Pure TS SHA-256 matches Node crypto SHA-256
    const sample = '{"hello":"credeal-v2"}';
    expect(computeDeterministicSha256Hex(sample)).toBe(
      createHash("sha256").update(sample, "utf8").digest("hex")
    );
    expect(P_SCORE_CONFIG_SHA256).toMatch(/^[0-9a-f]{64}$/);
    expect(P_SCORE_SSOT.ownerRole).toBe("master");
    expect(P_SCORE_SSOT.mutationTier).toBe("TIER_2_MASTER_ONLY");

    // Rejects weakened floorCap or non-master owner
    expect(
      validatePScoreSsot({ ...P_SCORE_SSOT, ppgtFloorCap: 3.5 }).valid
    ).toBe(false);
    expect(
      validatePScoreSsot({ ...P_SCORE_SSOT, ownerRole: "tester" }).valid
    ).toBe(false);

    // Blast-radius detection
    expect(isSharedBlastRadiusFile("src/components/workspace/WorkspaceShell.tsx")).toBe(true);
    expect(isSharedBlastRadiusFile("src/domain/building/mobile-im/pptx/pptx-renderer.ts")).toBe(true);
    expect(isSharedBlastRadiusFile("src/components/teaser/ContactGateModal.tsx")).toBe(false);

    // Shared renderer step failure (`P3-02` -> `pptx-renderer.ts`) MUST escalate to Tier 2 (`SPEC_DEFICIT`), NOT Tier 0!
    const sharedReport = synthesizeSelfEvolvingLoopReport({
      cohort: "beta-1",
      events: [
        {
          event_type: "qa_zero_hint_telemetry",
          metadata: { sessionId: "sh1", cohort: "beta-1", stepVerdicts: { "P3-02": "FAIL" } },
        },
        {
          event_type: "qa_zero_hint_telemetry",
          metadata: { sessionId: "sh2", cohort: "beta-1", stepVerdicts: { "P3-02": "FAIL" } },
        },
      ],
    });
    expect(
      sharedReport.readyForBuildQueue.find((a) => a.agendaId === "EVO-STEP-FAIL-P3-02")
    ).toBeUndefined();
    const escalated = sharedReport.tier2SpecQueue.find(
      (a) => a.agendaId === "EVO-STEP-FAIL-P3-02"
    );
    expect(escalated).toBeDefined();
    expect(escalated?.governanceTier).toBe("TIER_2_SPEC_DISCOVERY");
    expect(escalated?.autoSpecAllowed).toBe(false);
    expect(escalated?.valueSpecChain).toBeNull();

    // Pareto `goldenHoldTolerance = 0.05` check
    const before = [
      { personaId: "BRK-UX-01", r2Overall: 4.8, floorRisk: false },
      { personaId: "BRK-UX-02", r2Overall: 4.9, floorRisk: false },
    ];
    expect(
      verifyParetoNonDegradation(before, [
        { personaId: "BRK-UX-01", r2Overall: 4.76, floorRisk: false }, // -0.04 within 0.05 tolerance
        { personaId: "BRK-UX-02", r2Overall: 4.95, floorRisk: false },
      ]).passed
    ).toBe(true);
    expect(
      verifyParetoNonDegradation(before, [
        { personaId: "BRK-UX-01", r2Overall: 4.71, floorRisk: false }, // -0.09 exceeds 0.05 tolerance
        { personaId: "BRK-UX-02", r2Overall: 4.95, floorRisk: false },
      ]).passed
    ).toBe(false);
    expect(
      verifyParetoNonDegradation(before, [
        { personaId: "BRK-UX-01", r2Overall: 4.78, floorRisk: true }, // new floorRisk -> zero tolerance
        { personaId: "BRK-UX-02", r2Overall: 4.95, floorRisk: false },
      ]).passed
    ).toBe(false);
  });

  it("4. [High #7 & Low #2] freezes auto-spec on SPEC_DEFICIT (valueSpecChain=null) and enforces Master-only Tier 2 audit trail", async () => {
    // Inject a spec-deficit pin
    globalThis.__CRE_QA_EVOLUTION_EVENTS__ = [
      {
        id: "pin-spec-01",
        event_type: "qa_pin_created",
        created_at: "2026-12-04T05:00:00.000Z",
        metadata: {
          id: "pin-spec-01",
          cohort: "beta-1",
          surface: "dealcards",
          reasonCategory: "spec_deficit",
          note: "공동중개 다중 사무소 수익 배분 권한 모델 미정의 정책",
        },
      },
    ];

    const getBefore = await getQaWorkbench(
      new NextRequest(
        "http://localhost:3000/api/public/qa-workbench?mode=evolution_loop&cohort=beta-1&qaKey=test_tester_key_002"
      )
    );
    const beforeJson = await getBefore.json();
    const specItem = beforeJson.report.tier2SpecQueue.find(
      (a: { agendaId: string }) => a.agendaId === "EVO-SPEC-PINSPEC01"
    );
    expect(specItem).toBeDefined();
    expect(specItem.rootCauseCategory).toBe("SPEC_DEFICIT");
    expect(specItem.autoSpecAllowed).toBe(false);
    expect(specItem.valueSpecChain).toBeNull();
    expect(beforeJson.canDecideTier2).toBe(false);

    // (a) Tester key (`QA_TESTER_ACCESS_KEY`) attempting Tier 2 approval -> 403 FORBIDDEN_TIER2_MASTER_ONLY
    const testerTier2Res = await postQaWorkbench(
      new NextRequest(
        "http://localhost:3000/api/public/qa-workbench?qaKey=test_tester_key_002",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            mode: "hitl_arbiter_decision",
            agendaId: "EVO-SPEC-PINSPEC01",
            governanceTier: "TIER_2_SPEC_DISCOVERY",
            cohort: "beta-1",
            choice: "TIER2_DIRECTION_APPROVED",
            rationaleNote: "테스터 승인 시도",
          }),
        }
      )
    );
    expect(testerTier2Res.status).toBe(403);
    const testerErr = await testerTier2Res.json();
    expect(testerErr.code).toBe("FORBIDDEN_TIER2_MASTER_ONLY");

    // (b) Master key without rationaleNote -> 400 TIER2_RATIONALE_REQUIRED
    const masterMissingNoteRes = await postQaWorkbench(
      new NextRequest(
        "http://localhost:3000/api/public/qa-workbench?qaKey=test_master_key_001",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            mode: "hitl_arbiter_decision",
            agendaId: "EVO-SPEC-PINSPEC01",
            governanceTier: "TIER_2_SPEC_DISCOVERY",
            cohort: "beta-1",
            choice: "TIER2_DIRECTION_APPROVED",
          }),
        }
      )
    );
    expect(masterMissingNoteRes.status).toBe(400);

    // (c) Master key WITH rationaleNote -> 200 OK + `qa_tier2_governance_audit` + `pScoreConfigSha256`
    const masterOkRes = await postQaWorkbench(
      new NextRequest(
        "http://localhost:3000/api/public/qa-workbench?qaKey=test_master_key_001",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            mode: "hitl_arbiter_decision",
            agendaId: "EVO-SPEC-PINSPEC01",
            governanceTier: "TIER_2_SPEC_DISCOVERY",
            cohort: "beta-1",
            choice: "TIER2_DIRECTION_APPROVED",
            decidedByName: "총괄 마스터",
            rationaleNote: "공동중개는 v2 별도 계약 기획서(/plan)로 분리 결정",
          }),
        }
      )
    );
    expect(masterOkRes.status).toBe(200);
    const masterOkJson = await masterOkRes.json();
    expect(masterOkJson.eventType).toBe("qa_tier2_governance_audit");
    expect(masterOkJson.decision.decidedByRole).toBe("master");
    expect(masterOkJson.decision.pScoreConfigSha256).toBe(P_SCORE_CONFIG_SHA256);
  });

  it("5. [High #6 & Med #1..#4] verifies 35 zero-LLM rules, 6/6 paired PC/NC controls, Tier 1 3-card cap, and Sealed Holdout drift guard", () => {
    const rules35 = verifyR1Static35Rules();
    expect(rules35.passed).toBe(true);
    expect(rules35.totalRules).toBe(35);
    expect(rules35.domRuleCount).toBe(22);
    expect(rules35.governanceRuleCount).toBe(13);
    expect(rules35.zeroLlmGuaranteed).toBe(true);

    const pairs = verifyDeterministicProbePairs();
    expect(pairs.passed).toBe(true);
    expect(pairs.deterministicRepeatIdentical).toBe(true);
    expect(pairs.positiveControls).toHaveLength(3);
    expect(pairs.negativeControls).toHaveLength(3);

    // Feed 5 distinct Red-Pen promotion pairs (>=2 sessions each) -> active Tier 1 capped at 3!
    const fivePairsEvents = ["용어1", "용어2", "용어3", "용어4", "용어5"].flatMap((term, i) => [
      {
        event_type: "qa_pin_created",
        metadata: {
          sessionId: `s-a-${i}`,
          cohort: "beta-1",
          surface: "dealcards",
          pinMode: "redpen",
          originalText: term,
          suggestedText: `${term}교정`,
        },
      },
      {
        event_type: "qa_pin_created",
        metadata: {
          sessionId: `s-b-${i}`,
          cohort: "beta-1",
          surface: "dealcards",
          pinMode: "redpen",
          originalText: term,
          suggestedText: `${term}교정`,
        },
      },
    ]);
    const cappedReport = synthesizeSelfEvolvingLoopReport({
      cohort: "beta-1",
      events: fivePairsEvents,
    });
    expect(cappedReport.awaitingHitlQueue).toHaveLength(3);
    expect(cappedReport.deferredBacklogQueue).toHaveLength(2);
    expect(cappedReport.loopMetaKpis.estimatedHumanMinutes).toBe(1.5);

    // Degrade sealed holdout `BRK-UX-06` -> triggers `holdoutDriftDetected` & fails safety guard
    const cleanRuns = buildBaselineCleanRuns();
    const driftedRuns = cleanRuns.map((r) =>
      r.personaId === "BRK-UX-06"
        ? { ...r, r2Overall: 2.75, floorRisk: true }
        : r
    );
    const driftedReport = synthesizeSelfEvolvingLoopReport({
      cohort: "beta-1",
      events: [],
      ppgtRuns: driftedRuns,
      baselinePpgtRuns: cleanRuns,
    });
    expect(driftedReport.sealedHoldout.holdoutDriftDetected).toBe(true);
    expect(driftedReport.safetyGuards.holdoutGuardIntact).toBe(false);
    expect(driftedReport.safetyGuards.passed).toBe(false);

    // Anti-Goodhart weakening check
    expect(
      verifySelfEvolvingSafetyGuards(["weaken expected_facts"]).passed
    ).toBe(false);
  });

  it("6. renders Consent Banner + Opt-out toggle + v2 3-Tier Board inside /testguide and promotes Tier 1 Option A", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const urlStr = typeof input === "string" ? input : input.toString();
      if (init?.method === "POST" && urlStr.includes("/api/public/qa-workbench")) {
        return new Response(
          JSON.stringify({
            ok: true,
            saved: true,
            decision: {
              agendaId: "EVO-CAL-U1_FIRST10S_CLARITY",
              cohort: "beta-1",
              governanceTier: "TIER_1_ONE_TAP",
              choice: "APPROVED_OPTION_A",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      const updatedReport = synthesizeSelfEvolvingLoopReport({
        cohort: "beta-1",
        events: [
          {
            event_type: "qa_zero_hint_telemetry",
            metadata: {
              sessionId: "u1",
              cohort: "beta-1",
              hintsOpened: ["1단계(제목수정)"],
              hesitationCount: 2,
            },
          },
          {
            event_type: "qa_zero_hint_telemetry",
            metadata: {
              sessionId: "u2",
              cohort: "beta-1",
              hintsOpened: ["1단계(제목수정)"],
              hesitationCount: 2,
            },
          },
          {
            event_type: "qa_hitl_arbiter_decision",
            metadata: {
              agendaId: "EVO-CAL-U1_FIRST10S_CLARITY",
              governanceTier: "TIER_1_ONE_TAP",
              cohort: "beta-1",
              choice: "APPROVED_OPTION_A",
              decidedByRole: "tester",
            },
          },
        ],
      });
      return new Response(
        JSON.stringify({
          ok: true,
          keyRole: "tester",
          canDecideHitl: true,
          canDecideTier2: false,
          report: updatedReport,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    render(<TestGuidePage />);
    const panel = screen.getByTestId("self-evolving-hitl-panel");
    expect(panel.textContent).toContain("최소 HITL 자동 진화 루프 v2");
    expect(panel.textContent).toContain("소표본 비모수 모드");

    const consentBanner = screen.getByTestId("zero-content-consent-banner");
    expect(consentBanner.textContent).toContain("서버로 자동 전송되지 않습니다");

    const consentToggle = screen.getByTestId("telemetry-consent-toggle");
    expect(consentToggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(consentToggle);
    expect(consentToggle.getAttribute("aria-pressed")).toBe("false");

    const approveBtn = screen.getByTestId("hitl-approve-a-EVO-CAL-U1_FIRST10S_CLARITY");
    fireEvent.click(approveBtn);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalled();
      expect(panel.textContent).toContain("안건 A 승인됨");
    });
  });
});
