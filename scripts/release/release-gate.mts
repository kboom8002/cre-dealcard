/**
 * scripts/release/release-gate.mts — 크리딜 단일 릴리즈 게이트 (헌법 §8)
 *
 * 사용법:
 *   npm run release:gate          # offline: CI와 동일, 시크릿 불필요
 *   npm run release:gate:live     # live:    운영 DB 읽기 전용, 배포 전
 *   npm run release:verify:prod   # prod:    배포 직후 실서버 검증(일회용 @credeal.test 계정)
 *
 * 옵션:
 *   --tier=offline|live|prod   (필수)
 *   --from=<stepId>            지정 단계부터 재개
 *   --only=<stepId[,stepId]>   지정 단계만 실행
 *   --list                     단계 목록만 출력
 *
 * 원칙: 첫 실패에서 멈춘다. 게이트가 실패하면 게이트가 아니라 산출물을 고친다.
 * 결과는 .data/release-gate/<tier>-<timestamp>.json 에 남긴다.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

type Tier = "offline" | "live" | "prod";

interface Step {
  id: string;
  label: string;
  command: string;
}

const CORE_VITEST_FILES = [
  "src/domain/magazine/v11/__tests__/copyright-cluster-firewall.test.ts",
  "src/tests/qa/domain-constitution.test.ts",
  "src/tests/qa/korean-cre-editorial-standard.test.ts",
  "src/tests/qa/editorial-ssot-consistency.test.ts",
  "src/tests/qa/editorial-craft-gate.test.ts",
  "src/tests/qa/pipeline-whitebox-consensus.test.ts",
  "src/tests/qa/trends-v2-unified-synergy.test.ts",
  "src/tests/qa/track1-trends-and-newsletter-v12.test.ts",
  "src/tests/qa/wave-e3-newsletter-im-trends-drawer.test.tsx",
  "src/tests/qa/wave-e8-im-full-disclosure-policy.test.tsx",
  "src/tests/qa/phase0-newsletter-wysiwyg-and-no-truncation.test.tsx",
  "src/tests/qa/phase1-confidence-and-revision-diff.test.ts",
  "src/tests/qa/phase2-inline-preview-edit.test.tsx",
  "src/tests/qa/phase3-flywheel-digest.test.ts",
  "src/tests/qa/claude-clickthrough-24findings.test.tsx",
  "src/tests/qa/chatgpt-p03-clickthrough-24findings.test.tsx",
  "src/tests/qa/dual-p01-p07-audit-closure.test.tsx",
  "src/tests/r22/r22-trends-ui-u01-u12.test.tsx",
  "src/tests/qa/uat-sangdeok-261229-remediation.test.tsx",
  "src/tests/qa/uat-gyoseok-261230-remediation.test.ts",
  "src/tests/qa/dealcard-gyoseok-copy-quality.test.ts",
  "src/tests/magazine/wave2a-skip-locked-idempotency-and-cron.test.ts",
  "src/tests/qa/cron-runtime-class-binding-smoke.test.ts",
  "src/tests/qa/im-6combo-posture-disclosure-matrix.test.ts",
  "src/tests/qa/chatgpt-uat-v2-30findings.test.tsx",
  "src/tests/qa/predictive-audit-pred01-pred09-and-roundtrip.test.tsx",
  "src/tests/qa/chatgpt-reaudit-r01-r30-closure.test.tsx",
  "src/tests/qa/dealcard-ref-council-kit-and-ingest.test.ts",
  "src/tests/qa/im-copy-ref-council-kit-and-ingest.test.ts",
  "src/tests/qa/cycle1-t2-parity-closure.test.tsx",
  "src/tests/qa/cycle1-wave1a-t1-p0-gate.test.ts",
  "src/tests/qa/cycle1-wave1b-t1-p0-bands.test.ts",
  "src/tests/qa/cycle1-wave2-t2-p0-closure.test.ts",
  "src/tests/qa/cycle1-wave3a-t1-p1-craft-parity.test.ts",
  "src/tests/qa/cycle1-wave3b1-t2-p1-handoff.test.ts",
  "src/tests/qa/cycle1-wave3b2-t2-blind-studio.test.ts",
  "src/tests/qa/cycle1-wave4a-tri-state-specs.test.ts",
  "src/tests/qa/cycle1-wave4b1-t1-surface-projector.test.ts",
  "src/tests/qa/cycle1-wave4b2-t2-snapshot-projector.test.ts",
  "src/tests/qa/cycle1-wave4c-entity-extraction-gate.test.ts",
  "src/tests/qa/cycle1-adversarial-matrix.test.ts",
  "src/tests/qa/cycle1-wave5a-t1-r2-p0.test.ts",
  "src/tests/qa/cycle1-wave5b-t1-r2-craft.test.ts",
  "src/tests/qa/cycle1-wave5c-t2-r2-closure.test.ts",
];

const TIERS: Record<Tier, Step[]> = {
  offline: [
    { id: "tsc", label: "타입 검사", command: "npx tsc --noEmit" },
    { id: "essentialism", label: "초에센셜리즘 정적 감사", command: "npm run qa:essentialism:audit" },
    { id: "newsletter-editorial", label: "뉴스레터 편집 게이트", command: "npm run qa:newsletter:editorial" },
    { id: "core-vitest", label: "헌법·핵심 회귀 테스트", command: `npx vitest run ${CORE_VITEST_FILES.join(" ")}` },
    { id: "build", label: "프로덕션 빌드", command: "npm run build" },
  ],
  live: [
    { id: "market-freshness", label: "시장 데이터 신선도", command: "npm run qa:market:freshness" },
    { id: "trends-live", label: "8권역 시장동향 실물 감사", command: "npm run qa:trends:live-audit" },
    { id: "newsletter-live", label: "뉴스레터 실물 감사(조회 전용)", command: "npm run qa:newsletter:live-audit" },
    { id: "im-parity-db", label: "IM 실계정 파리티(DB·렌더, HTTP 제외)", command: "npm run qa:im:live-parity -- --skip-live-http" },
  ],
  prod: [
    { id: "im-parity-http", label: "IM 실서버 HTTP 파리티", command: "npm run qa:im:live-parity" },
    { id: "live-0to1", label: "무샌드박스 0→1 4-Door E2E", command: "npm run qa:live:0to1" },
  ],
};

function parseArgs(argv: string[]) {
  let tier: Tier | null = null;
  let from: string | null = null;
  let only: string[] | null = null;
  let list = false;
  for (const a of argv) {
    if (a.startsWith("--tier=")) tier = a.slice(7) as Tier;
    else if (a.startsWith("--from=")) from = a.slice(7);
    else if (a.startsWith("--only=")) only = a.slice(7).split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--list") list = true;
  }
  return { tier, from, only, list };
}

function fmtSec(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

function main(): void {
  const { tier, from, only, list } = parseArgs(process.argv.slice(2));
  if (!tier || !(tier in TIERS)) {
    console.error("사용법: release-gate.mts --tier=offline|live|prod [--from=<id>] [--only=<id,...>] [--list]");
    process.exit(2);
  }

  let steps = TIERS[tier];
  if (list) {
    for (const s of steps) console.log(`${s.id.padEnd(22)} ${s.label}  ::  ${s.command}`);
    process.exit(0);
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

  console.log(`\n=== release gate [${tier}] — ${steps.length}단계 ===`);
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

  console.log(`\n=== release gate [${tier}] 결과 ===`);
  for (const r of results) {
    console.log(`${r.status.padEnd(4)}  ${r.id.padEnd(22)} ${r.status === "SKIP" ? "-" : fmtSec(r.durationMs)}  ${r.label}`);
  }

  const outDir = path.resolve(process.cwd(), ".data/release-gate");
  try {
    fs.mkdirSync(outDir, { recursive: true });
    const stamp = startedAt.toISOString().replace(/[:.]/g, "-");
    const outFile = path.join(outDir, `${tier}-${stamp}.json`);
    fs.writeFileSync(
      outFile,
      JSON.stringify({ tier, startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), pass: !failed, failedStep: failed, results }, null, 2),
    );
    console.log(`\n기록: ${path.relative(process.cwd(), outFile)}`);
  } catch {
    // 기록 실패는 게이트 판정에 영향 주지 않음
  }

  if (failed) {
    console.error(`\nRELEASE_GATE_FAIL [${tier}] — 실패 단계: ${failed}. 게이트를 약하게 고치지 말고 산출물을 고치세요. 재개: --from=${failed}`);
    process.exit(1);
  }
  console.log(`\nRELEASE_GATE_PASS [${tier}] — ${results.length}/${results.length}`);
  process.exit(0);
}

main();
