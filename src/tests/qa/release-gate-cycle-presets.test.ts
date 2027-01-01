import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  CONSTITUTION_VITEST_FILES,
  CORE_VITEST_FILES,
  C1_VITEST_FILES,
  C2_VITEST_FILES,
  C3_VITEST_FILES,
  buildCycleSteps,
  detectCorePathsRequiringFullGate,
  resolveExactReplayStages,
  resolveLive0to1Stages,
} from "../../../scripts/release/release-gate-presets";

describe("2-layer cycle release gate presets & selective stage resolution", () => {
  it("always includes all 4 Domain Constitution / Editorial suites in every cycle and all listed files exist", () => {
    for (const list of [CORE_VITEST_FILES, C1_VITEST_FILES, C2_VITEST_FILES, C3_VITEST_FILES]) {
      for (const req of CONSTITUTION_VITEST_FILES) {
        expect(list).toContain(req);
      }
      for (const rel of list) {
        expect(fs.existsSync(path.resolve(process.cwd(), rel))).toBe(true);
      }
    }
  });

  it("keeps full cycle steps unchanged and scopes c1/c2/c3 inner-loop steps accurately", () => {
    expect(buildCycleSteps("offline", "full").map((s) => s.id)).toEqual([
      "tsc",
      "essentialism",
      "newsletter-editorial",
      "core-vitest",
      "build",
    ]);
    expect(buildCycleSteps("live", "full").map((s) => s.id)).toEqual([
      "market-freshness",
      "trends-live",
      "newsletter-live",
      "im-parity-db",
    ]);
    expect(buildCycleSteps("prod", "full").map((s) => s.id)).toEqual([
      "im-parity-http",
      "live-0to1",
    ]);

    expect(buildCycleSteps("offline", "c1").map((s) => s.id)).toEqual([
      "tsc",
      "essentialism",
      "core-vitest-c1",
    ]);
    expect(buildCycleSteps("offline", "c1", { withBuild: true }).map((s) => s.id)).toContain("build");
    expect(buildCycleSteps("live", "c1").map((s) => s.id)).toEqual(["im-parity-db"]);
    expect(buildCycleSteps("prod", "c1").map((s) => s.id)).toEqual([
      "im-parity-http",
      "exact-replay-c1",
    ]);

    expect(buildCycleSteps("offline", "c2").map((s) => s.id)).toEqual([
      "tsc",
      "essentialism",
      "core-vitest-c2",
      "build",
    ]);
    expect(buildCycleSteps("prod", "c2").map((s) => s.id)).toEqual(["essentialism-pack"]);

    expect(buildCycleSteps("live", "c3").map((s) => s.id)).toEqual([
      "market-freshness",
      "trends-live",
      "newsletter-live",
    ]);
    expect(buildCycleSteps("prod", "c3").map((s) => s.id)).toEqual([
      "live-0to1-c3",
      "exact-replay-c3",
    ]);
  });

  it("detects shared core paths requiring full graduation gate", () => {
    const hits = detectCorePathsRequiringFullGate([
      "src/lib/deal-card/memo-pairing.ts",
      "src/lib/workspace/workspace-repository.ts",
      "src\\domain\\editorial\\money.ts",
      "scripts/release/release-gate.mts",
      "package.json",
    ]);
    expect(hits).toEqual([
      "package.json",
      "scripts/release/release-gate.mts",
      "src/domain/editorial/money.ts",
      "src/lib/workspace/workspace-repository.ts",
    ]);
  });

  it("auto-adds prerequisite stages and rejects invalid stage tokens", () => {
    const r3 = resolveExactReplayStages("stage3");
    expect(r3.ok).toBe(true);
    if (r3.ok) {
      expect([...r3.stages].sort()).toEqual(["stage0", "stage1", "stage2", "stage3"]);
    }
    const r4 = resolveExactReplayStages("stage4");
    expect(r4.ok).toBe(true);
    if (r4.ok) {
      expect([...r4.stages].sort()).toEqual(["stage0", "stage1", "stage4"]);
    }
    expect(resolveExactReplayStages("stage99").ok).toBe(false);

    const lD = resolveLive0to1Stages("stage_d");
    expect(lD.ok).toBe(true);
    if (lD.ok) {
      expect([...lD.stages].sort()).toEqual(["stage_a", "stage_b", "stage_d"]);
    }
    const lE = resolveLive0to1Stages("stage_e");
    expect(lE.ok).toBe(true);
    if (lE.ok) {
      expect([...lE.stages].sort()).toEqual(["stage_a", "stage_e"]);
    }
    expect(resolveLive0to1Stages("stage_z").ok).toBe(false);
  });
});
