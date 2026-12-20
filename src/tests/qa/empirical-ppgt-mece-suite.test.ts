import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  PPGT_FLOOR_CAP,
  type BrokerUxDomProbeMetrics,
} from "@/lib/qa/broker-ux-ppgt-loop";
import {
  EMP_UAT_ARCHETYPES,
  rankEmpiricalDefectBacklog,
  scoreEmpiricalArchetypeRun,
  verifyEmpiricalExtendedNegativeControls,
} from "@/lib/qa/empirical-uat-ppgt-archetypes";
import {
  DIRTY_BYOD_SEEDS,
  validateDirtyByodCorpusNoPii,
} from "@/lib/qa/dirty-byod-adversarial-corpus";
import {
  lintNewsletterBriefCardCopy,
  probeKakaoOgThumbnailBuffer,
  runDirtyByodDomainProbes,
} from "@/lib/qa/ppgt-deliverable-l3-probes";
import {
  FIVE_SPACE_UAT_PRIOR_PERSONAS,
  runPpgtPhase2Calibration,
  type UatObservationRecord,
} from "@/domain/qa/ppgt-phase2-calibrator";

function makeCleanMetrics(overrides: Partial<BrokerUxDomProbeMetrics> = {}): BrokerUxDomProbeMetrics {
  return {
    personaId: "BRK-UX-08",
    arm: "B_treatment",
    route: "/broker/w/im",
    viewport: "390x844",
    fontScale: "xlarge",
    taskCompleted: true,
    blockingModalDetected: false,
    aboveFoldActionGroups: 5,
    duplicateCtaCount: 0,
    rawEmptyListNoiseCount: 0,
    decorativeBadgeClutterCount: 0,
    col3PreviewTopYPx: null,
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
    observedHeadings: ["제안서(IM)"],
    observedButtons: ["미리보기"],
    observedBadges: ["저장됨 ✓"],
    detectedIssues: [],
    ...overrides,
  };
}

describe("Evolutionary PPGT 5-Axis MECE Suite", () => {
  it("Axis 2: Dirty BYOD corpus has 8 seeds and zero PII", () => {
    expect(DIRTY_BYOD_SEEDS).toHaveLength(8);
    const check = validateDirtyByodCorpusNoPii();
    expect(check.violations).toEqual([]);
    expect(check.valid).toBe(true);
  });

  it("Axis 3-L3: all 8 Dirty BYOD domain probes pass against production SSOTs", () => {
    const res = runDirtyByodDomainProbes();
    expect(res.piiValid).toBe(true);
    expect(res.seedResults).toHaveLength(8);
    expect(res.issues).toEqual([]);
    for (const s of res.seedResults) {
      expect(s.ok, `${s.seedId}: ${s.detail}`).toBe(true);
    }
    expect(res.imFiveElementParityFailCount).toBe(0);
    expect(res.coverTitleOrderOrCollapseFailCount).toBe(0);
    expect(res.rawPhotoFilenameCaptionLeakCount).toBe(0);
    expect(res.newsletterCopyRegisterOrFactFailCount).toBe(0);
    expect(res.poisonTokenCount).toBe(0);
  });

  it("Axis 3-L2/L3: each of the 9 new sensors triggers non-compensatory floorRisk (<= 2.85)", () => {
    const iosArch = EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-QA-IOS")!;
    const clean = scoreEmpiricalArchetypeRun(iosArch, makeCleanMetrics());
    expect(clean.floorRisk).toBe(false);
    expect(clean.r2Overall).toBe(5);

    const sensors: Array<Partial<BrokerUxDomProbeMetrics>> = [
      { recoveryBarHiddenOffscreenCount: 1 },
      { previewHistoryBackExitCount: 1 },
      { toastAutoDismissOrCollisionFailCount: 1 },
      { coverBadgeLostOnReorderCount: 1 },
      { imFiveElementParityFailCount: 1 },
      { coverTitleOrderOrCollapseFailCount: 1 },
      { rawPhotoFilenameCaptionLeakCount: 1 },
      { kakaoOgThumbnailReadabilityFailCount: 1 },
      { newsletterCopyRegisterOrFactFailCount: 1 },
    ];
    for (const sensor of sensors) {
      const scored = scoreEmpiricalArchetypeRun(iosArch, makeCleanMetrics(sensor));
      expect(scored.floorRisk, JSON.stringify(sensor)).toBe(true);
      expect(scored.r2Overall, JSON.stringify(sensor)).toBeLessThanOrEqual(PPGT_FLOOR_CAP);
    }
  });

  it("Axis 4: extended negative controls NC-EMP-01..05 all fail loudly with floorRisk", () => {
    const nc = verifyEmpiricalExtendedNegativeControls();
    expect(nc.failures).toEqual([]);
    expect(nc.passed).toBe(true);
    expect(nc.controls).toHaveLength(5);
  });

  it("Axis 3-L3: Kakao OG thumbnail probe catches blank PNGs and passes high-contrast 1200x630 PNGs", async () => {
    const blankPng = await sharp({
      create: { width: 1200, height: 630, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const blankRes = await probeKakaoOgThumbnailBuffer(blankPng);
    expect(blankRes.ok).toBe(false);
    expect(blankRes.reasons.some((r) => r.startsWith("blank_or_low_contrast_thumbnail"))).toBe(true);

    const highContrastSvg = Buffer.from(
      `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
        <rect width="1200" height="630" fill="#0F172A"/>
        <rect x="60" y="60" width="1080" height="220" rx="24" fill="#F8FAFC"/>
        <rect x="60" y="340" width="520" height="230" rx="20" fill="#2563EB"/>
        <rect x="620" y="340" width="520" height="230" rx="20" fill="#E2E8F0"/>
      </svg>`,
    );
    const validPng = await sharp(highContrastSvg).png().toBuffer();
    const validRes = await probeKakaoOgThumbnailBuffer(validPng);
    expect(validRes.ok).toBe(true);
    expect(validRes.width).toBe(1200);
    expect(validRes.height).toBe(630);
    expect(validRes.thumbnailLumaStdDev).toBeGreaterThanOrEqual(12);
  });

  it("Axis 3-L3: newsletter register lint flags declarative headlines and mixed formal/informal body", () => {
    const badHeadline = lintNewsletterBriefCardCopy({
      headline: "서울 오피스 공실률이 3%대로 하락했습니다.",
      bodySentences: ["금리 변동성이 이어지고 있습니다."],
    });
    expect(badHeadline.declarativeHeadline).toBe(true);
    expect(badHeadline.mixedRegister).toBe(false);

    const badMix = lintNewsletterBriefCardCopy({
      headline: "방배 229억 유찰… 인근 38년식 통건물 119억",
      bodySentences: [
        "강남 오피스 공실률이 소폭 하락했다.",
        "매수 전 금리 조건을 다시 확인하는 편이 좋습니다.",
      ],
    });
    expect(badMix.declarativeHeadline).toBe(false);
    expect(badMix.mixedRegister).toBe(true);
  });

  it("Axis 4: 5-space Bayesian calibrator routes targetPersonaIds and keeps populationShare null (TC21)", () => {
    const obsPath = path.join(process.cwd(), "docs", "qa", "uat-observations-261220.json");
    const observations = JSON.parse(fs.readFileSync(obsPath, "utf8")) as UatObservationRecord[];
    const ledger = runPpgtPhase2Calibration({
      observations,
      priorPersonas: FIVE_SPACE_UAT_PRIOR_PERSONAS,
      brokerScope: ["gyoseok-18c8ba"],
    });
    expect(ledger.personas).toHaveLength(7);
    expect(ledger.overallStatus).toBe("partial_calibration");
    expect(ledger.observationCount).toBeGreaterThanOrEqual(6);
    for (const p of ledger.personas) {
      expect(p.populationShare).toBeNull();
      expect(p.populationShareMetadata).toBeNull();
    }
    const iosState = ledger.personas.find((p) => p.personaId === "EMP-QA-IOS")!;
    expect(iosState.observedCount).toBeGreaterThanOrEqual(1);
    const byodState = ledger.personas.find((p) => p.personaId === "EMP-BRK-BYOD")!;
    expect(byodState.observedCount).toBeGreaterThanOrEqual(2);
  });

  it("Axis 4: rankEmpiricalDefectBacklog orders floor-risk defects as P0_immediate", () => {
    const ios = scoreEmpiricalArchetypeRun(
      EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-QA-IOS")!,
      makeCleanMetrics({ recoveryBarHiddenOffscreenCount: 1 }),
    );
    const day0 = scoreEmpiricalArchetypeRun(
      EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-DAY0-NEW")!,
      makeCleanMetrics(),
    );
    const ranked = rankEmpiricalDefectBacklog(
      [ios, day0],
      [
        {
          archetypeId: "EMP-QA-IOS",
          issues: [
            {
              issueKey: "OFFSCREEN-422",
              axis: "U3_flow_resilience",
              targetFileHint: "src/components/im/ImPublishRecovery.tsx",
              summary: "422 복구바 스크롤 미복귀",
            },
          ],
        },
        {
          archetypeId: "EMP-DAY0-NEW",
          issues: [
            {
              issueKey: "MINOR-COPY",
              axis: "U1_first10s_clarity",
              targetFileHint: "src/components/workspace/EmptyState.tsx",
              summary: "보조 안내 문구 개선",
            },
          ],
        },
      ],
    );
    expect(ranked[0]?.issueKey).toBe("OFFSCREEN-422");
    expect(ranked[0]?.tier).toBe("P0_immediate");
    expect(ranked[0]?.anyFloorRisk).toBe(true);
    expect(ranked[0]?.pScore).toBeGreaterThan(ranked[1]?.pScore ?? 0);
  });
});
