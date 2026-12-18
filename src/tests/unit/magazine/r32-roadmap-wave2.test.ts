import { describe, expect, it } from "vitest";
import { mergeLiveBrokerIntoEditionContent } from "@/lib/magazine/sync-draft-broker-profile";
import { assembleBrokerEditionFromEnsemble } from "@/domain/magazine/v10-realtime-assembler";
import { checkV9SymmetricInvariants } from "@/lib/qa/v9-symmetric-invariants";
import {
  computeBayesianPosteriorMean,
  computeKishEffectiveSampleSize,
  computePScoreBacklog,
  DEFAULT_CRE_UAT_PRIOR_PERSONAS,
  DEFAULT_P_SCORE_DEFECT_CANDIDATES,
  runPpgtPhase2Calibration,
} from "@/domain/qa/ppgt-phase2-calibrator";
import type {
  V10IssueAtomRecord,
  V10MasterEnsembleRecord,
} from "@/domain/magazine/v10-ensemble-types";

describe("R32 Roadmap Wave 2 Regression Suite (Tracks 5-7)", () => {
  it("Track 5: mergeLiveBrokerIntoEditionContent updates draft/needs_review rows while keeping published rows 100% immutable", () => {
    const originalPublished = {
      headline: "발행된 원고",
      broker: {
        name: "서교석",
        company: "구 중개법인",
        phone: "010-1111-2222",
      },
    };

    const publishedResult = mergeLiveBrokerIntoEditionContent("published", originalPublished, {
      name: "서교석",
      company: "JS부동산중개법인",
      phone: "010-3212-4193",
      officeAddress: "서울특별시 강남구 역삼동",
    });
    expect(publishedResult).toBe(originalPublished);
    expect((publishedResult?.broker as Record<string, unknown>).company).toBe("구 중개법인");

    const draftContent = {
      headline: "작성 중 초안",
      broker: {
        name: "서교석",
        company: "",
        phone: "",
      },
    };
    const syncedDraft = mergeLiveBrokerIntoEditionContent("draft", draftContent, {
      name: "서교석",
      company: "JS부동산중개법인",
      phone: "010-3212-4193",
      officeAddress: "서울특별시 강남구 테헤란로",
      officeRegNumber: "11680-2024-00001",
      representativeName: "서교석",
      avatarUrl: "https://example.com/avatar.jpg",
    });
    expect(syncedDraft).not.toBe(draftContent);
    const brokerAfter = (syncedDraft?.broker ?? {}) as Record<string, unknown>;
    expect(brokerAfter.company).toBe("JS부동산중개법인");
    expect(brokerAfter.phone).toBe("010-3212-4193");
    expect(brokerAfter.officeAddress).toBe("서울특별시 강남구 테헤란로");
    expect(brokerAfter.officeRegNumber).toBe("11680-2024-00001");
    expect(brokerAfter.avatarUrl).toBe("https://example.com/avatar.jpg");
  });

  it("Track 6: v10 assembler applies styleProfile.avoidPhrases, recentHeadlines rotation, and recentEventClusterIds demotion with LLM=0 & S0=0", () => {
    const ensemble: V10MasterEnsembleRecord = {
      id: "ens-w2",
      cadence: "weekly",
      periodKey: "W51-2026",
      regionKey: "gbd",
      audienceRole: "buyer",
      toneStance: "positive",
      headline: "압구정 중대형 상가 공실 4.87%, 청담과 격차",
      alternativeHeadlines: ["압구정·청담 중대형 상가 공실 격차"],
      briefingBullets: [
        "청담 중대형 상가 공실률은 26.40%로 집계됐습니다.",
        "테헤란로 오피스 공실률은 3.90%로 서울 평균(5.38%)을 밑돕니다.",
        "한국은행은 11월 기준금리를 연 3.25%로 0.25%p 인상했습니다.",
      ],
      defaultAtomIds: ["atom-anchor"],
      unitIssuesSnapshot: [],
      monthlyCharts: null,
      monthlyDashboard: null,
      groundingContext: [
        "3분기 압구정 중대형 상가 공실률은 4.87%, 청담은 26.40%입니다.",
        "테헤란로 오피스 공실률은 3.90%(서울 평균 5.38%)입니다.",
        "한국은행은 11월 기준금리를 연 3.25%로 0.25%p 인상했습니다.",
        "국고채 3년물 금리는 12월 17일 연 3.510%로 내렸습니다.",
      ].join("\n"),
      qualityStatus: "verified",
      s0Violations: 0,
      s1Violations: 0,
      batchRunId: null,
      verifiedAt: "2026-12-18T00:00:00Z",
    };

    const makeAtom = (
      id: string,
      clusterId: string,
      channel: V10IssueAtomRecord["channel"],
      title: string,
      factLine: string,
      actionLine: string,
    ): V10IssueAtomRecord => ({
      id,
      cadence: "weekly",
      periodKey: "W51-2026",
      eventClusterId: clusterId,
      channel,
      memoTone: "sky",
      regions: ["gbd"],
      licenseKind: "public_stat_open",
      sources: [{ source: "한국부동산원", url: null, publishedAt: "2026-12-18", licenseKind: "public_stat_open" }],
      claimIr: { claims: [{ actorId: "REB" }] },
      title,
      factLine,
      factLineSha256: `sha-${id}`,
      actionVariants: {
        buyer: { positive: actionLine, neutral: actionLine, negative: actionLine },
        owner: { positive: actionLine, neutral: actionLine, negative: actionLine },
      },
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: { s0Count: 0, s1Count: 0 },
      sourcePublishedAt: "2026-12-18T00:00:00Z",
    });

    const anchorAtom = makeAtom(
      "atom-anchor",
      "cls-anchor",
      "real_estate",
      "압구정·청담 상가 공실 격차",
      "3분기 압구정 중대형 상가 공실률은 4.87%, 청담은 26.40%입니다.",
      "관심 건물의 관리비와 공실을 먼저 챙겨 두셔야 합니다.",
    );
    const oldFinAtom = makeAtom(
      "atom-fin-old",
      "cls-already-sent",
      "economy_finance",
      "11월 기준금리 연 3.25% 결정",
      "한국은행 11월 기준금리는 연 3.25%입니다.",
      "대출 금리 조건을 먼저 챙겨 두셔야 합니다.",
    );
    const freshFinAtom = makeAtom(
      "atom-fin-fresh",
      "cls-fresh-ktb",
      "economy_finance",
      "국고채 3년물 연 3.510% 하락",
      "국고채 3년물 금리는 12월 17일 연 3.510%로 내렸습니다.",
      "금융기관별 대출 조건을 미리 비교해 보시길 권합니다.",
    );

    const assembled = assembleBrokerEditionFromEnsemble({
      ensemble,
      atomPool: [anchorAtom, oldFinAtom, freshFinAtom],
      preferredRegions: ["강남·서초"],
      preferredChannels: ["real_estate", "economy_finance"],
      maxIssues: 2,
      recentEventClusterIds: ["cls-already-sent"],
      styleProfile: {
        preferredToneStance: "positive",
        preferredVoicePreset: "calm_advisor",
        avoidPhrases: ["먼저 챙겨 두셔야"],
        recentHeadlines: ["압구정 중대형 상가 공실 4.87%, 청담과 격차"],
        sampleCount: 3,
        updatedAt: "2026-12-18T00:00:00Z",
      },
    });

    expect(assembled.meta.llmCalls).toBe(0);
    if (assembled.meta.s0Violations > 0) {
      const diag = checkV9SymmetricInvariants({
        cadence: "weekly",
        audienceRole: "buyer",
        toneStance: "positive",
        preferredRegions: ["강남·서초"],
        headline: assembled.headline,
        briefingBody: assembled.briefingBody,
        unitIssues: assembled.unitIssues,
        groundingContext: ensemble.groundingContext,
      }).filter((v) => v.severity === "S0");
      expect(diag).toEqual([]);
    }
    expect(assembled.meta.s0Violations).toBe(0);
    // 직전 발송 표지 중복 시 S0=0인 alternativeHeadline으로 회전
    expect(assembled.headline).toBe("압구정·청담 중대형 상가 공실 격차");
    // 직전 발송 클러스터(cls-already-sent)는 비앵커 슬롯에서 감점되어 신선 원자가 우선 선택
    expect(assembled.unitIssues.some((u) => u.id === "atom-fin-fresh")).toBe(true);
    expect(assembled.unitIssues.some((u) => u.id === "atom-fin-old")).toBe(false);
    // factLine 불변 유지 + avoidPhrases("먼저 챙겨 두셔야") 회피 확인
    expect(assembled.unitIssues[0].brief.startsWith(anchorAtom.factLine)).toBe(true);
    expect(assembled.unitIssues[0].brief).not.toContain("먼저 챙겨 두셔야");
  });

  it("Track 7: PPGT Phase 2 calibrator computes exact Bayesian mu_cal, Kish N_eff, status transitions, INV-P01 null share, and P-Score ordering", () => {
    // 1) Kish N_eff = (sum w_i)^2 / sum(w_i^2)
    expect(computeKishEffectiveSampleSize([])).toBe(0);
    expect(computeKishEffectiveSampleSize([1, 1, 1, 1])).toBe(4);
    expect(computeKishEffectiveSampleSize([1, 0.5, 0.5])).toBeCloseTo((2 * 2) / (1 + 0.25 + 0.25), 4);

    // 2) Bayesian posterior mean mu_cal = (tau_d * mu_d + tau_s * mu_s) / (tau_d + tau_s)
    expect(
      computeBayesianPosteriorMean({ muS: 4.0, tauS: 10, muD: 4.8, tauD: 10 }),
    ).toBe(4.4);

    // 3) Zero observations => provisional & populationShare=null (INV-P01)
    const provisionalLedger = runPpgtPhase2Calibration({
      observations: [],
      brokerScope: ["gyoseok-18c8ba"],
    });
    expect(provisionalLedger.overallStatus).toBe("provisional");
    expect(provisionalLedger.effectiveSampleSizeNEff).toBe(0);
    for (const p of provisionalLedger.personas) {
      expect(p.status).toBe("provisional");
      expect(p.populationShare).toBeNull();
      expect(p.calibratedMeanMuCal).toBe(p.priorMeanMuS);
    }

    // 4) 5 observations => partial_calibration, 22 observations => calibrated
    const fiveObs = Array.from({ length: 5 }, (_, i) => ({
      observationId: `obs-${i}`,
      brokerSlug: "gyoseok-18c8ba",
      cadence: "weekly" as const,
      brokerRating1To5: 4.5,
      readerRating1To5: 4.6,
      sampleWeight: 1,
      observedAt: "2026-12-18T10:00:00Z",
    }));
    const partialLedger = runPpgtPhase2Calibration({ observations: fiveObs });
    expect(partialLedger.overallStatus).toBe("partial_calibration");
    expect(partialLedger.effectiveSampleSizeNEff).toBe(5);
    expect(partialLedger.personas[0].populationShare).toBeNull();

    const twentyTwoObs = Array.from({ length: 22 }, (_, i) => ({
      observationId: `obs22-${i}`,
      brokerSlug: "gyoseok-18c8ba",
      cadence: "weekly" as const,
      brokerRating1To5: 4.6,
      sampleWeight: 1,
      observedAt: "2026-12-18T10:00:00Z",
    }));
    const calibratedLedger = runPpgtPhase2Calibration({ observations: twentyTwoObs });
    expect(calibratedLedger.overallStatus).toBe("calibrated");
    expect(calibratedLedger.effectiveSampleSizeNEff).toBe(22);

    // 5) P-Score ordering descending
    const backlog = computePScoreBacklog(
      DEFAULT_P_SCORE_DEFECT_CANDIDATES,
      DEFAULT_CRE_UAT_PRIOR_PERSONAS,
    );
    expect(backlog.length).toBe(DEFAULT_P_SCORE_DEFECT_CANDIDATES.length);
    for (let i = 1; i < backlog.length; i += 1) {
      expect(backlog[i - 1].pScore).toBeGreaterThanOrEqual(backlog[i].pScore);
    }
  });
});
