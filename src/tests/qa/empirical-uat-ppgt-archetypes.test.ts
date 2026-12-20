import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  EMP_DOMAIN_EXTENSION_DIMS,
  EMP_UAT_ARCHETYPES,
  scoreEmpiricalArchetypeRun,
  validateEmpiricalArchetypes,
  verifyEmpiricalNegativeControls,
} from "@/lib/qa/empirical-uat-ppgt-archetypes";
import {
  PPGT_FLOOR_CAP,
  type BrokerUxDomProbeMetrics,
} from "@/lib/qa/broker-ux-ppgt-loop";

function makeBaseMetrics(overrides: Partial<BrokerUxDomProbeMetrics> = {}): BrokerUxDomProbeMetrics {
  return {
    personaId: "BRK-UX-08",
    arm: "B_treatment",
    route: "/broker/w/newsletter?tab=list",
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
    observedHeadings: ["내 부동산뉴스"],
    observedButtons: ["복제·삭제"],
    observedBadges: ["저장됨 ✓"],
    detectedIssues: [],
    ...overrides,
  };
}

describe("Empirical UAT PPGT Archetypes & 6 New R1 Probes (Rule 84)", () => {
  it("satisfies TC21/TC23/TC34/INV-P06/P07 invariants and contains zero PII across 4 archetypes & 4 extension dims", () => {
    expect(EMP_DOMAIN_EXTENSION_DIMS).toHaveLength(4);
    expect(EMP_UAT_ARCHETYPES).toHaveLength(4);

    const check = validateEmpiricalArchetypes(EMP_UAT_ARCHETYPES);
    expect(check.violations).toEqual([]);
    expect(check.valid).toBe(true);
  });

  it("triggers non-compensatory floorRisk (<= 2.85) for each of the 6 new empirical R1 probes", () => {
    const iosArch = EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-QA-IOS")!;
    const clean = scoreEmpiricalArchetypeRun(iosArch, makeBaseMetrics());
    expect(clean.floorRisk).toBe(false);
    expect(clean.r2Overall).toBe(5);
    expect(clean.simulatedSummary.startsWith("[SIMULATED] ")).toBe(true);

    const probes: Array<Partial<BrokerUxDomProbeMetrics>> = [
      { iosSafeAreaMissing: true },
      { nestedMobileScrollCount: 1 },
      { popoverClippedCount: 1 },
      { devArtifactLeakCount: 1 },
      { unrecoverable422Count: 1 },
      { day0EmptyDeadEndCount: 1 },
    ];
    for (const p of probes) {
      const res = scoreEmpiricalArchetypeRun(iosArch, makeBaseMetrics(p));
      expect(res.floorRisk, JSON.stringify(p)).toBe(true);
      expect(res.r2Overall, JSON.stringify(p)).toBeLessThanOrEqual(PPGT_FLOOR_CAP);
    }
  });

  it("passes NC-EMP-01 and NC-EMP-02 negative controls (<= 2.9 with floorRisk)", () => {
    const nc = verifyEmpiricalNegativeControls();
    expect(nc.failures).toEqual([]);
    expect(nc.passed).toBe(true);
    expect(nc.controls).toHaveLength(2);
  });

  it("records partial_calibration with non-zero observations while locking populationShare null (TC21)", () => {
    const ledgerPath = path.join(process.cwd(), "docs", "qa", "ppgt-calibration-ledger.json");
    const ledger = JSON.parse(fs.readFileSync(ledgerPath, "utf8")) as {
      overallStatus: string;
      observationCount: number;
      effectiveSampleSizeNEff: number;
      personas: Array<{ populationShare: number | null; populationShareMetadata: unknown }>;
    };
    expect(ledger.overallStatus).toBe("partial_calibration");
    expect(ledger.observationCount).toBeGreaterThan(0);
    expect(ledger.effectiveSampleSizeNEff).toBeGreaterThan(0);
    for (const p of ledger.personas) {
      expect(p.populationShare).toBeNull();
      expect(p.populationShareMetadata).toBeNull();
    }
  });
});
