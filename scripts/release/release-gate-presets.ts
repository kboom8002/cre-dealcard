/**
 * scripts/release/release-gate-presets.ts — 2-layer Cycle Release Gate SSOT
 * (approved by representative under Domain Constitution §8)
 *
 * Layer 1 — Track Inner-Loop (`--cycle=c1|c2|c3`):
 *   Fast pre-push & post-deploy verification scoped to the active cycle's tracks,
 *   always preserving the 4 Domain Constitution / Editorial vitest suites.
 * Layer 2 — Cycle Graduation / Core Gate (`--cycle=full`, default):
 *   Unchanged full 3-tier release gate (11/11) + full 5-stage E2E oracles.
 */

export type Tier = "offline" | "live" | "prod";
export type CyclePreset = "full" | "c1" | "c2" | "c3";

export interface Step {
  id: string;
  label: string;
  command: string;
}

export const VALID_CYCLE_PRESETS: readonly CyclePreset[] = ["full", "c1", "c2", "c3"];

export const CONSTITUTION_VITEST_FILES = [
  "src/tests/qa/domain-constitution.test.ts",
  "src/tests/qa/korean-cre-editorial-standard.test.ts",
  "src/tests/qa/editorial-ssot-consistency.test.ts",
  "src/tests/qa/editorial-craft-gate.test.ts",
] as const;

export const CORE_VITEST_FILES = [
  "src/domain/magazine/v11/__tests__/copyright-cluster-firewall.test.ts",
  ...CONSTITUTION_VITEST_FILES,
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
  "src/tests/qa/cycle1-wave6-t2-claude-r2.test.ts",
  "src/tests/qa/cycle1-wave7-r3-closure.test.ts",
  "src/tests/qa/cycle1-wave8-r4-closure.test.ts",
  "src/tests/qa/cycle1-wave9-r5-closure.test.ts",
  "src/tests/qa/cycle1-canonical-ledger-invariants.test.ts",
  "src/tests/qa/cycle1-wave10-r6-closure.test.ts",
  "src/tests/qa/cycle1-wave11-r7-closure.test.ts",
  "src/tests/qa/dealcard-golden5-positive-benefit-reframing.test.ts",
  "src/tests/qa/dealcard-4party-sales-pitch-upgrade.test.ts",
  "src/tests/qa/im-copy-3wave-upgrade.test.ts",
  "src/tests/qa/cycle1-wave115-seam-closure.test.ts",
  "src/tests/qa/cycle1-wave12-r8-closure.test.ts",
  "src/tests/qa/cycle1-wave13-14-r9-closure.test.ts",
  "src/tests/qa/cycle1-wave15-16-r10-closure.test.ts",
  "src/tests/qa/release-gate-cycle-presets.test.ts",
] as const;

export const C1_VITEST_FILES = [
  ...CONSTITUTION_VITEST_FILES,
  "src/tests/qa/wave-e8-im-full-disclosure-policy.test.tsx",
  "src/tests/qa/phase1-confidence-and-revision-diff.test.ts",
  "src/tests/qa/phase2-inline-preview-edit.test.tsx",
  "src/tests/qa/phase3-flywheel-digest.test.ts",
  "src/tests/qa/dual-p01-p07-audit-closure.test.tsx",
  "src/tests/qa/uat-sangdeok-261229-remediation.test.tsx",
  "src/tests/qa/uat-gyoseok-261230-remediation.test.ts",
  "src/tests/qa/dealcard-gyoseok-copy-quality.test.ts",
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
  "src/tests/qa/cycle1-wave6-t2-claude-r2.test.ts",
  "src/tests/qa/cycle1-wave7-r3-closure.test.ts",
  "src/tests/qa/cycle1-wave8-r4-closure.test.ts",
  "src/tests/qa/cycle1-wave9-r5-closure.test.ts",
  "src/tests/qa/cycle1-canonical-ledger-invariants.test.ts",
  "src/tests/qa/cycle1-wave10-r6-closure.test.ts",
  "src/tests/qa/cycle1-wave11-r7-closure.test.ts",
  "src/tests/qa/dealcard-golden5-positive-benefit-reframing.test.ts",
  "src/tests/qa/dealcard-4party-sales-pitch-upgrade.test.ts",
  "src/tests/qa/im-copy-3wave-upgrade.test.ts",
  "src/tests/qa/cycle1-wave115-seam-closure.test.ts",
  "src/tests/qa/cycle1-wave12-r8-closure.test.ts",
  "src/tests/qa/cycle1-wave13-14-r9-closure.test.ts",
  "src/tests/qa/cycle1-wave15-16-r10-closure.test.ts",
  "src/tests/qa/release-gate-cycle-presets.test.ts",
] as const;

export const C2_VITEST_FILES = [
  ...CONSTITUTION_VITEST_FILES,
  "src/tests/qa/wave-e3-newsletter-im-trends-drawer.test.tsx",
  "src/tests/qa/wave-e8-im-full-disclosure-policy.test.tsx",
  "src/tests/qa/phase0-newsletter-wysiwyg-and-no-truncation.test.tsx",
  "src/tests/qa/phase2-inline-preview-edit.test.tsx",
  "src/tests/qa/claude-clickthrough-24findings.test.tsx",
  "src/tests/qa/chatgpt-p03-clickthrough-24findings.test.tsx",
  "src/tests/qa/dual-p01-p07-audit-closure.test.tsx",
  "src/tests/r22/r22-trends-ui-u01-u12.test.tsx",
  "src/tests/qa/uat-sangdeok-261229-remediation.test.tsx",
  "src/tests/qa/release-gate-cycle-presets.test.ts",
] as const;

export const C3_VITEST_FILES = [
  ...CONSTITUTION_VITEST_FILES,
  "src/domain/magazine/v11/__tests__/copyright-cluster-firewall.test.ts",
  "src/tests/qa/pipeline-whitebox-consensus.test.ts",
  "src/tests/qa/trends-v2-unified-synergy.test.ts",
  "src/tests/qa/track1-trends-and-newsletter-v12.test.ts",
  "src/tests/qa/wave-e3-newsletter-im-trends-drawer.test.tsx",
  "src/tests/qa/phase0-newsletter-wysiwyg-and-no-truncation.test.tsx",
  "src/tests/qa/phase1-confidence-and-revision-diff.test.ts",
  "src/tests/qa/phase3-flywheel-digest.test.ts",
  "src/tests/r22/r22-trends-ui-u01-u12.test.tsx",
  "src/tests/magazine/wave2a-skip-locked-idempotency-and-cron.test.ts",
  "src/tests/qa/cron-runtime-class-binding-smoke.test.ts",
  "src/tests/qa/chatgpt-reaudit-r01-r30-closure.test.tsx",
  "src/tests/qa/release-gate-cycle-presets.test.ts",
] as const;

const SHARED_STEPS = {
  tsc: { id: "tsc", label: "타입 검사", command: "npx tsc --noEmit" },
  essentialism: { id: "essentialism", label: "초에센셜리즘 정적 감사", command: "npm run qa:essentialism:audit" },
  newsletterEditorial: { id: "newsletter-editorial", label: "뉴스레터 편집 게이트", command: "npm run qa:newsletter:editorial" },
  build: { id: "build", label: "프로덕션 빌드", command: "npm run build" },
  marketFreshness: { id: "market-freshness", label: "시장 데이터 신선도", command: "npm run qa:market:freshness" },
  trendsLive: { id: "trends-live", label: "8권역 시장동향 실물 감사", command: "npm run qa:trends:live-audit" },
  newsletterLive: { id: "newsletter-live", label: "뉴스레터 실물 감사(조회 전용)", command: "npm run qa:newsletter:live-audit" },
  imParityDb: { id: "im-parity-db", label: "IM 실계정 파리티(DB·렌더, HTTP 제외)", command: "npm run qa:im:live-parity -- --skip-live-http" },
  imParityHttp: { id: "im-parity-http", label: "IM 실서버 HTTP 파리티", command: "npm run qa:im:live-parity" },
  live0to1Full: { id: "live-0to1", label: "무샌드박스 0→1 4-Door E2E", command: "npm run qa:live:0to1" },
  essentialismPack: { id: "essentialism-pack", label: "T5 24셀 실화면 시각 계측", command: "npm run qa:essentialism:pack" },
} as const;

export function buildCycleSteps(
  tier: Tier,
  cycle: CyclePreset,
  opts?: { withBuild?: boolean },
): Step[] {
  const withBuild = Boolean(opts?.withBuild);

  if (cycle === "full") {
    if (tier === "offline") {
      return [
        SHARED_STEPS.tsc,
        SHARED_STEPS.essentialism,
        SHARED_STEPS.newsletterEditorial,
        { id: "core-vitest", label: "헌법·핵심 회귀 테스트", command: `npx vitest run ${CORE_VITEST_FILES.join(" ")}` },
        SHARED_STEPS.build,
      ];
    }
    if (tier === "live") {
      return [
        SHARED_STEPS.marketFreshness,
        SHARED_STEPS.trendsLive,
        SHARED_STEPS.newsletterLive,
        SHARED_STEPS.imParityDb,
      ];
    }
    return [SHARED_STEPS.imParityHttp, SHARED_STEPS.live0to1Full];
  }

  if (cycle === "c1") {
    if (tier === "offline") {
      return [
        SHARED_STEPS.tsc,
        SHARED_STEPS.essentialism,
        { id: "core-vitest-c1", label: "헌법·C1(T1/T2) 회귀 테스트", command: `npx vitest run ${C1_VITEST_FILES.join(" ")}` },
        ...(withBuild ? [SHARED_STEPS.build] : []),
      ];
    }
    if (tier === "live") {
      return [SHARED_STEPS.imParityDb];
    }
    return [
      SHARED_STEPS.imParityHttp,
      {
        id: "exact-replay-c1",
        label: "C1 5면 오라클(Stage 0,1,2,3 · 뉴스레터 제외)",
        command: "npm run qa:uat:exact-replay -- --only=stage0,stage1,stage2,stage3",
      },
    ];
  }

  if (cycle === "c2") {
    if (tier === "offline") {
      return [
        SHARED_STEPS.tsc,
        SHARED_STEPS.essentialism,
        { id: "core-vitest-c2", label: "헌법·C2(T5/T6) 회귀 테스트", command: `npx vitest run ${C2_VITEST_FILES.join(" ")}` },
        SHARED_STEPS.build,
      ];
    }
    if (tier === "live") {
      return [SHARED_STEPS.imParityDb];
    }
    return [SHARED_STEPS.essentialismPack];
  }

  // cycle === "c3"
  if (tier === "offline") {
    return [
      SHARED_STEPS.tsc,
      SHARED_STEPS.essentialism,
      SHARED_STEPS.newsletterEditorial,
      { id: "core-vitest-c3", label: "헌법·C3(T3/T4) 회귀 테스트", command: `npx vitest run ${C3_VITEST_FILES.join(" ")}` },
      ...(withBuild ? [SHARED_STEPS.build] : []),
    ];
  }
  if (tier === "live") {
    return [
      SHARED_STEPS.marketFreshness,
      SHARED_STEPS.trendsLive,
      SHARED_STEPS.newsletterLive,
    ];
  }
  return [
    {
      id: "live-0to1-c3",
      label: "C3 0→1 소통·뉴스레터 E2E(Stage A,B,D,E)",
      command: "npm run qa:live:0to1 -- --only=stage_a,stage_b,stage_d,stage_e",
    },
    {
      id: "exact-replay-c3",
      label: "C3 뉴스레터 3연속 편집·무충돌 검증(Stage 0,1,4)",
      command: "npm run qa:uat:exact-replay -- --only=stage0,stage1,stage4",
    },
  ];
}

const CORE_PATH_PATTERNS: readonly RegExp[] = [
  /^src\/lib\/workspace\//,
  /^src\/domain\/editorial\//,
  /^src\/middleware\.ts$/,
  /^src\/proxy\.ts$/,
  /^supabase\/migrations\//,
  /^scripts\/release\//,
  /^package\.json$/,
  /^next\.config\./,
  /^\.agents\/rules\/00-domain-constitution\.md$/,
];

export function detectCorePathsRequiringFullGate(changedFiles: readonly string[]): string[] {
  const matched = new Set<string>();
  for (const raw of changedFiles) {
    const norm = String(raw || "").trim().replace(/\\/g, "/");
    if (!norm) continue;
    if (CORE_PATH_PATTERNS.some((re) => re.test(norm))) {
      matched.add(norm);
    }
  }
  return [...matched].sort();
}

export type ExactReplayStage = "stage0" | "stage1" | "stage2" | "stage3" | "stage4";
const ALL_EXACT_REPLAY_STAGES: readonly ExactReplayStage[] = [
  "stage0",
  "stage1",
  "stage2",
  "stage3",
  "stage4",
];

export function resolveExactReplayStages(
  rawOnly?: string | null,
):
  | { ok: true; stages: Set<ExactReplayStage>; autoAdded: ExactReplayStage[] }
  | { ok: false; error: string } {
  const trimmed = String(rawOnly ?? "").trim();
  if (!trimmed) {
    return { ok: true, stages: new Set(ALL_EXACT_REPLAY_STAGES), autoAdded: [] };
  }
  const tokens = trimmed
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) {
    return { ok: true, stages: new Set(ALL_EXACT_REPLAY_STAGES), autoAdded: [] };
  }
  const validSet = new Set<string>(ALL_EXACT_REPLAY_STAGES);
  const unknown = tokens.filter((t) => !validSet.has(t));
  if (unknown.length > 0) {
    return {
      ok: false,
      error: `알 수 없는 exact-replay 단계: ${unknown.join(", ")} (가능: ${ALL_EXACT_REPLAY_STAGES.join(", ")})`,
    };
  }
  const stages = new Set<ExactReplayStage>(tokens as ExactReplayStage[]);
  const autoAdded: ExactReplayStage[] = [];
  const ensure = (req: ExactReplayStage) => {
    if (!stages.has(req)) {
      stages.add(req);
      autoAdded.push(req);
    }
  };
  if (stages.has("stage3")) ensure("stage2");
  if (stages.has("stage2") || stages.has("stage3") || stages.has("stage4")) ensure("stage1");
  if (stages.size > 0) ensure("stage0");
  return { ok: true, stages, autoAdded };
}

export type Live0to1Stage = "stage_a" | "stage_b" | "stage_c" | "stage_d" | "stage_e";
const ALL_LIVE_0TO1_STAGES: readonly Live0to1Stage[] = [
  "stage_a",
  "stage_b",
  "stage_c",
  "stage_d",
  "stage_e",
];

export function resolveLive0to1Stages(
  rawOnly?: string | null,
):
  | { ok: true; stages: Set<Live0to1Stage>; autoAdded: Live0to1Stage[] }
  | { ok: false; error: string } {
  const trimmed = String(rawOnly ?? "").trim();
  if (!trimmed) {
    return { ok: true, stages: new Set(ALL_LIVE_0TO1_STAGES), autoAdded: [] };
  }
  const tokens = trimmed
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) {
    return { ok: true, stages: new Set(ALL_LIVE_0TO1_STAGES), autoAdded: [] };
  }
  const validSet = new Set<string>(ALL_LIVE_0TO1_STAGES);
  const unknown = tokens.filter((t) => !validSet.has(t));
  if (unknown.length > 0) {
    return {
      ok: false,
      error: `알 수 없는 live-0to1 단계: ${unknown.join(", ")} (가능: ${ALL_LIVE_0TO1_STAGES.join(", ")})`,
    };
  }
  const stages = new Set<Live0to1Stage>(tokens as Live0to1Stage[]);
  const autoAdded: Live0to1Stage[] = [];
  const ensure = (req: Live0to1Stage) => {
    if (!stages.has(req)) {
      stages.add(req);
      autoAdded.push(req);
    }
  };
  if (stages.has("stage_c") || stages.has("stage_d")) ensure("stage_b");
  if (
    stages.has("stage_b") ||
    stages.has("stage_c") ||
    stages.has("stage_d") ||
    stages.has("stage_e")
  ) {
    ensure("stage_a");
  }
  return { ok: true, stages, autoAdded };
}
