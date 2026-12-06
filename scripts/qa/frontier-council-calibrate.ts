/**
 * @file scripts/qa/frontier-council-calibrate.ts
 * @description Stage 3 CLI Meta-Calibration & `$0` Immunity Stub Generator (`npm run qa:council:calibrate`).
 *   Evaluates 3-Frontier Council predictions against CRE Human-Truth sources (including `VERIFIED_AUDIT_261204_TRUTH`),
 *   enforces Small-N cell lock (`n < 5` -> `PRIOR_LOCKED`) & global lock (`truth < 20` -> `PROPOSE_ONLY`),
 *   and outputs `.data/qa-council/META_CALIBRATION_REPORT.md` + `weights-proposal.json`.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';
import {
  FRONTIER_COUNCIL_WEIGHTS,
  buildCouncilImmunityStub,
  buildCouncilTruthSet,
  buildFixtureCouncilRawReplies,
  compileCouncilConsensus,
  evaluateCouncilAgainstHumanTruth,
  updateCouncilWeightsBounded,
  type CompactCouncilVerdict,
  type FrontierCouncilReport,
} from '../../src/lib/qa/frontier-council';
import type { QaFlywheelActivityEvent } from '../../src/lib/qa/redpen-flywheel-analyzer';

interface CalibrateArgs {
  fixtureOnly: boolean;
  allowReadDb: boolean;
  cohort: string;
  visualReportPath: string | null;
  applyWeights: boolean;
  rationaleNote: string;
  outPath: string;
}

function parseCalibrateArgs(argv: string[]): CalibrateArgs {
  let fixtureOnly = false;
  let allowReadDb = false;
  let cohort = 'beta-1';
  let visualReportPath: string | null = null;
  let applyWeights = false;
  let rationaleNote = '';
  let outPath = '.data/qa-council/META_CALIBRATION_REPORT.md';

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--fixture-only') fixtureOnly = true;
    else if (a === '--allow-read-db') allowReadDb = true;
    else if (a === '--apply') applyWeights = true;
    else if (a.startsWith('--cohort=')) cohort = a.slice('--cohort='.length).trim() || 'beta-1';
    else if (a.startsWith('--visual-report=')) visualReportPath = a.slice('--visual-report='.length).trim();
    else if (a.startsWith('--rationale=')) rationaleNote = a.slice('--rationale='.length).trim();
    else if (a.startsWith('--out=')) outPath = a.slice('--out='.length).trim();
  }

  return { fixtureOnly, allowReadDb, cohort, visualReportPath, applyWeights, rationaleNote, outPath };
}

function loadLatestReport(cwd: string, fixtureOnly: boolean): FrontierCouncilReport {
  if (!fixtureOnly) {
    const candidates = [
      path.join(cwd, '.data', 'qa-council', 'council-latest.v1.json'),
      path.join(cwd, 'credeal', 'ssot', 'council', 'council-latest.v1.json'),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as FrontierCouncilReport;
        if (parsed?.schemaVersion === 'cre-council-report/1.0') return parsed;
      }
    }
  }
  return compileCouncilConsensus({
    rawReplies: buildFixtureCouncilRawReplies(),
    mode: 'fixture_baseline',
    nowIso: '2026-12-06T00:00:00.000Z',
  });
}

async function loadOptionalDbEvents(cwd: string, allowReadDb: boolean): Promise<QaFlywheelActivityEvent[]> {
  if (!allowReadDb) return [];
  dotenv.config({ path: path.resolve(cwd, '.env.local') });
  const sbUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const sbKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!sbUrl || !sbKey) return [];

  const supabase = createClient(sbUrl, sbKey, { auth: { persistSession: false } });
  const { data } = await supabase
    .from('activity_events')
    .select('id, event_type, entity_type, entity_id, actor_id, actor_role, created_at, metadata')
    .in('event_type', [
      'qa_zero_hint_telemetry',
      'qa_pin_created',
      'qa_byod_anonymized_diff',
      'qa_hitl_arbiter_decision',
      'qa_council_verdict',
      'client_error_reported',
      'system_error',
    ])
    .order('created_at', { ascending: false })
    .limit(500);

  return Array.isArray(data) ? ([...(data as QaFlywheelActivityEvent[])].reverse()) : [];
}

async function main(): Promise<void> {
  const cwd = process.cwd();
  const args = parseCalibrateArgs(process.argv.slice(2));
  const report = loadLatestReport(cwd, args.fixtureOnly);
  const events = args.fixtureOnly
    ? [
        {
          id: 'pin-fixture-a24',
          event_type: 'qa_pin_created',
          metadata: {
            id: 'pin-fixture-a24',
            sessionId: 'fixture-s1',
            surface: 'im:income:A24',
            axis: 'C1_provenance_honesty',
            note: '렌트롤 비임대 기계실 제외 합계 기준 명시 필요',
          },
        },
      ]
    : await loadOptionalDbEvents(cwd, args.allowReadDb);

  const verdicts: CompactCouncilVerdict[] = events
    .filter((e) => e.event_type === 'qa_council_verdict' && e.metadata)
    .map((e) => e.metadata as unknown as CompactCouncilVerdict);

  const truth = buildCouncilTruthSet({
    events,
    cohort: args.cohort,
    includeVerifiedAudit261204: true,
  });

  const evaluation = evaluateCouncilAgainstHumanTruth({
    reports: [report],
    verdicts,
    truth,
    nowIso: args.fixtureOnly ? '2026-12-06T00:00:00.000Z' : new Date().toISOString(),
  });

  const weightUpdate = updateCouncilWeightsBounded(
    FRONTIER_COUNCIL_WEIGHTS,
    evaluation,
    args.rationaleNote || 'CLI meta-calibration proposal',
  );

  const stubs = report.consensusClusters.map((c) => buildCouncilImmunityStub(c));

  const absOut = path.resolve(cwd, args.outPath);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });

  const fullMd = [
    `# CRE Frontier Council — Stage 3 메타 보정 & $0 면역 증류 리포트`,
    '',
    weightUpdate.summaryMd,
    '',
    `## $0 영구 면역 증류 스텁 (${stubs.length}건)`,
    '',
    '```ts',
    stubs.join('\n\n'),
    '```',
    '',
  ].join('\n');

  fs.writeFileSync(absOut, fullMd, 'utf8');
  const proposalPath = path.join(path.dirname(absOut), 'weights-proposal.json');
  fs.writeFileSync(proposalPath, JSON.stringify(weightUpdate.nextSpec, null, 2), 'utf8');

  if (args.applyWeights) {
    if (weightUpdate.mode !== 'APPLICABLE') {
      throw new Error(
        `[frontier-council-calibrate] Cannot --apply while mode is PROPOSE_ONLY (truth=${evaluation.groundTruthCount} < ${FRONTIER_COUNCIL_WEIGHTS.bounds.globalMinMatchedTruth}).`,
      );
    }
    if (args.rationaleNote.length < 4) {
      throw new Error(
        `[frontier-council-calibrate] --apply requires --rationale="<master reason>" (>=4 chars).`,
      );
    }
    const ssotWeightsPath = path.join(cwd, 'credeal', 'ssot', 'frontier-council-weights.json');
    fs.writeFileSync(ssotWeightsPath, JSON.stringify(weightUpdate.nextSpec, null, 2), 'utf8');
    console.log(`   - Applied SSOT Weights: ${ssotWeightsPath}`);
  }

  console.log(`✅ [frontier-council-calibrate] Mode=${weightUpdate.mode} TruthCount=${evaluation.groundTruthCount}`);
  console.log(`   - Prior-Locked Cells: ${weightUpdate.priorLockedCells}/18 · Changed: ${weightUpdate.changedCells.length}`);
  console.log(`   - Report Written:     ${absOut}`);
}

main().catch((err) => {
  console.error('❌ [frontier-council-calibrate] Failed:', err);
  process.exitCode = 1;
});
