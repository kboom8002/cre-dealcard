/**
 * scripts/release/release-gate.mts — 크리딜 2계층 릴리즈 게이트 (헌법 §8)
 *
 * 사용법:
 *   npm run release:gate                  # full offline (기본값): 졸업/공통코어 전수 게이트
 *   npm run release:gate:live             # full live: 운영 DB 읽기 전용 전수 게이트
 *   npm run release:verify:prod           # full prod: 배포 직후 실서버 전수 검증
 *   npm run release:gate:c1               # C1 Inner-Loop offline (T1/T2 + 헌법 4종, 로컬 build 생략)
 *   npm run release:gate:c1:live          # C1 Inner-Loop live (im-parity-db)
 *   npm run release:verify:c1             # C1 Inner-Loop prod (im-parity-http + exact-replay stage0..3)
 *
 * 옵션:
 *   --tier=offline|live|prod              (필수)
 *   --cycle=full|c1|c2|c3                 (기본: full)
 *   --with-build                          c1/c3 offline 시 로컬 next build 강제 포함
 *   --strict-core                         비-full 사이클에서 공통 코어 파일 수정 감지 시 즉시 중단
 *   --from=<stepId>                       지정 단계부터 재개
 *   --only=<stepId[,stepId]>              지정 단계만 실행
 *   --list                                단계 목록만 출력
 *
 * 원칙: 첫 실패에서 멈춘다. 게이트가 실패하면 게이트가 아니라 산출물을 고친다.
 * 결과는 .data/release-gate/<tier>-<cycle>-<timestamp>.json 에 남긴다.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  VALID_CYCLE_PRESETS,
  buildCycleSteps,
  detectCorePathsRequiringFullGate,
  type CyclePreset,
  type Tier,
} from "./release-gate-presets";

function parseArgs(argv: string[]) {
  let tier: Tier | null = null;
  let cycle: CyclePreset = "full";
  let withBuild = false;
  let strictCore = false;
  let from: string | null = null;
  let only: string[] | null = null;
  let list = false;
  for (const a of argv) {
    if (a.startsWith("--tier=")) tier = a.slice(7) as Tier;
    else if (a.startsWith("--cycle=")) cycle = a.slice(8).trim().toLowerCase() as CyclePreset;
    else if (a === "--with-build") withBuild = true;
    else if (a === "--strict-core") strictCore = true;
    else if (a.startsWith("--from=")) from = a.slice(7);
    else if (a.startsWith("--only=")) only = a.slice(7).split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--list") list = true;
  }
  return { tier, cycle, withBuild, strictCore, from, only, list };
}

function listChangedFilesBestEffort(): string[] {
  try {
    const r1 = spawnSync("git diff --name-only HEAD", { shell: true, encoding: "utf8" });
    const r2 = spawnSync("git diff --cached --name-only", { shell: true, encoding: "utf8" });
    return [
      ...String(r1.stdout || "").split(/\r?\n/),
      ...String(r2.stdout || "").split(/\r?\n/),
    ]
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function fmtSec(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

function main(): void {
  const { tier, cycle, withBuild, strictCore, from, only, list } = parseArgs(process.argv.slice(2));
  if (!tier || (tier !== "offline" && tier !== "live" && tier !== "prod")) {
    console.error("사용법: release-gate.mts --tier=offline|live|prod [--cycle=full|c1|c2|c3] [--with-build] [--from=<id>] [--only=<id,...>] [--list]");
    process.exit(2);
  }
  if (!VALID_CYCLE_PRESETS.includes(cycle)) {
    console.error(`알 수 없는 사이클 프리셋: ${cycle} (가능: ${VALID_CYCLE_PRESETS.join(", ")})`);
    process.exit(2);
  }

  let steps = buildCycleSteps(tier, cycle, { withBuild });
  if (list) {
    console.log(`# tier=${tier} cycle=${cycle}${withBuild ? " (with-build)" : ""}`);
    for (const s of steps) console.log(`${s.id.padEnd(22)} ${s.label}  ::  ${s.command}`);
    process.exit(0);
  }

  if (cycle !== "full") {
    const coreHits = detectCorePathsRequiringFullGate(listChangedFilesBestEffort());
    if (coreHits.length > 0) {
      const msg = `⚠ [core-path guard] 공통 코어 변경 감지 (${coreHits.join(", ")}) — 졸업/배포 전 --cycle=full 전수 게이트 실행을 권장합니다.`;
      if (strictCore) {
        console.error(msg);
        process.exit(2);
      }
      console.warn(msg);
    }
  }

  if (from) {
    const idx = steps.findIndex((s) => s.id === from);
    if (idx < 0) {
      console.error(`알 수 없는 단계: ${from}`);
      process.exit(2);
    }
    steps = steps.slice(idx);
  }
  if (only) {
    const unknown = only.filter((id) => !steps.some((s) => s.id === id));
    if (unknown.length > 0) {
      console.error(`알 수 없는 단계: ${unknown.join(", ")}`);
      process.exit(2);
    }
    steps = steps.filter((s) => only.includes(s.id));
  }

  const startedAt = new Date();
  const results: Array<{ id: string; label: string; command: string; status: "PASS" | "FAIL" | "SKIP"; exitCode: number | null; durationMs: number }> = [];
  let failed: string | null = null;

  console.log(`\n=== release gate [${tier} / cycle=${cycle}] — ${steps.length}단계 ===`);
  for (const step of steps) {
    if (failed) {
      results.push({ ...step, status: "SKIP", exitCode: null, durationMs: 0 });
      continue;
    }
    console.log(`\n▶ [${step.id}] ${step.label}\n  $ ${step.command}`);
    const t0 = Date.now();
    const r = spawnSync(step.command, {
      shell: true,
      stdio: "inherit",
      env: { ...process.env, NODE_OPTIONS: [process.env.NODE_OPTIONS, "--use-system-ca"].filter(Boolean).join(" ") },
    });
    const durationMs = Date.now() - t0;
    const exitCode = typeof r.status === "number" ? r.status : 1;
    const status = exitCode === 0 ? "PASS" : "FAIL";
    results.push({ ...step, status, exitCode, durationMs });
    console.log(`  ${status === "PASS" ? "✓" : "✗"} ${step.id} ${status} (${fmtSec(durationMs)})`);
    if (status === "FAIL") failed = step.id;
  }

  console.log(`\n=== release gate [${tier} / cycle=${cycle}] 결과 ===`);
  for (const r of results) {
    console.log(`${r.status.padEnd(4)}  ${r.id.padEnd(22)} ${r.status === "SKIP" ? "-" : fmtSec(r.durationMs)}  ${r.label}`);
  }

  const outDir = path.resolve(process.cwd(), ".data/release-gate");
  try {
    fs.mkdirSync(outDir, { recursive: true });
    const stamp = startedAt.toISOString().replace(/[:.]/g, "-");
    const outFile = path.join(outDir, `${tier}-${cycle}-${stamp}.json`);
    fs.writeFileSync(
      outFile,
      JSON.stringify({ tier, cycle, startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), pass: !failed, failedStep: failed, results }, null, 2),
    );
    console.log(`\n기록: ${path.relative(process.cwd(), outFile)}`);
  } catch {
    // 기록 실패는 게이트 판정에 영향 주지 않음
  }

  if (failed) {
    console.error(`\nRELEASE_GATE_FAIL [${tier} / cycle=${cycle}] — 실패 단계: ${failed}. 게이트를 약하게 고치지 말고 산출물을 고치세요. 재개: --from=${failed}`);
    process.exit(1);
  }
  console.log(`\nRELEASE_GATE_PASS [${tier} / cycle=${cycle}] — ${results.length}/${results.length}`);
  process.exit(0);
}

main();
