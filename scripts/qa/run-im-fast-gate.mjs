#!/usr/bin/env node
/**
 * @file scripts/qa/run-im-fast-gate.mjs
 * @description Phase O4 — Unified fast verification gate for IM v2.5 / Studio AI / Guardrails.
 *
 * Default checks:
 *   1. Boundary guard (`npm run test:guard`)
 *   2. Focused Vitest suites (C1/C2a/C2b/C3, L0 Linter, Copy Lexicon, Studio AI L0 Guard)
 *   3. `npm run qa:im-v25:generate`
 *   4. `npm run qa:im-v25:l0`
 *
 * Optional flags:
 *   --with-v20     Also run `qa:im-v2:generate` & `qa:im-v2:l0`
 *   --with-oracle  Also run `npx tsx --env-file=.env.local scripts/golden-snapshot/oracle.ts core`
 *   --with-dual    Also run `npm run qa:im-v25:dual-audit`
 *   --with-baseline  Also verify W0 characterization baselines (v2.5, and v2.0 when --with-v20).
 *                    리팩토링 중에만 사용. 의도된 카피/레이아웃 변경 후에는
 *                    `node scripts/qa/im-characterization-baseline.mjs --profile <v25|v20> --snapshot` 로 갱신.
 *   --no-tsc         Skip the leading `tsc --noEmit` stage (W6, default ON).
 */

import { spawnSync } from 'node:child_process';

const args = new Set(process.argv.slice(2));
const withV20 = args.has('--with-v20');
const withOracle = args.has('--with-oracle');
const withDual = args.has('--with-dual');
const withBaseline = args.has('--with-baseline');
const skipTsc = args.has('--no-tsc');

const stages = [
  ...(skipTsc ? [] : [{ name: 'TypeScript Typecheck (tsc --noEmit)', cmd: 'npx tsc --noEmit' }]),
  {
    name: 'Boundary Guard',
    cmd: 'npm run test:guard',
  },
  {
    name: 'Focused IM & Studio AI Vitest Suites',
    cmd: [
      'npx vitest run',
      'src/tests/unit/phase-c-c1-guards-and-compat.test.ts',
      'src/tests/unit/phase-c-c2a-posture-v25.test.ts',
      'src/tests/unit/phase-c-c2b-posture-v25.test.ts',
      'src/tests/unit/phase-c-c3-studio-and-egress.test.ts',
      'src/tests/qa/im-coevolution-l0-linter.test.ts',
      'src/tests/unit/pptx/im-copy-lexicon-ssot.test.ts',
      'src/tests/unit/studio-ai-l0-guard.test.ts',
    ].join(' '),
  },
  {
    name: 'IM v2.5 Holdout Dual-Channel Generate',
    cmd: 'npm run qa:im-v25:generate',
  },
  ...(withBaseline
    ? [
        {
          name: 'IM v2.5 Characterization Baseline (W0)',
          cmd: 'node scripts/qa/im-characterization-baseline.mjs --profile v25 --check',
        },
        {
          name: 'IM Pro-Deck prepareDeck Characterization (W4 S0)',
          cmd: 'npx vitest run src/tests/unit/prepare-deck-pro-characterization.test.ts',
        },
      ]
    : []),
  {
    name: 'IM v2.5 Layer 0 Linter',
    cmd: 'npm run qa:im-v25:l0',
  },
];

if (withV20) {
  stages.push(
    { name: 'IM v2.0 Holdout Generate', cmd: 'npm run qa:im-v2:generate' },
    ...(withBaseline
      ? [
          {
            name: 'IM v2.0 Characterization Baseline (W0)',
            cmd: 'node scripts/qa/im-characterization-baseline.mjs --profile v20 --check',
          },
        ]
      : []),
    { name: 'IM v2.0 Layer 0 Linter', cmd: 'npm run qa:im-v2:l0' },
  );
}

if (withOracle) {
  stages.push({
    name: 'Core Golden Fact Oracle (288 checks)',
    cmd: 'npx tsx --env-file=.env.local scripts/golden-snapshot/oracle.ts core',
  });
}

if (withDual) {
  stages.push({
    name: 'IM v2.5 Dual-Channel Render Audit',
    cmd: 'npm run qa:im-v25:dual-audit',
  });
}

const totalStart = Date.now();
console.log(`\n=== IM Fast Gate (${stages.length} stages) ===`);

for (let i = 0; i < stages.length; i++) {
  const stage = stages[i];
  const t0 = Date.now();
  console.log(`\n[${i + 1}/${stages.length}] ${stage.name}...`);
  const res = spawnSync(stage.cmd, {
    stdio: 'inherit',
    shell: true,
    env: process.env,
  });
  const sec = ((Date.now() - t0) / 1000).toFixed(1);
  if (res.status !== 0) {
    console.error(`\n❌ Fast Gate failed at stage "${stage.name}" (${sec}s, exit=${res.status ?? 1})`);
    process.exit(res.status ?? 1);
  }
  console.log(`✅ Completed "${stage.name}" in ${sec}s`);
}

const totalSec = ((Date.now() - totalStart) / 1000).toFixed(1);
console.log(`\n🎉 IM Fast Gate PASSED (${stages.length}/${stages.length} stages, total=${totalSec}s)`);
