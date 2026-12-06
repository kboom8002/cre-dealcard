/**
 * @file scripts/qa/run-self-evolving-loop.ts
 * @description Minimum-HITL Self-Evolving Loop CLI Orchestrator.
 *   Synthesizes Zero-Survey Beta Telemetry + Red-Pen/BYOD diffs + 10-Persona PPGT runs
 *   into:
 *     - `artifacts/qa/self-evolving/evolution-queue.json`
 *     - `artifacts/qa/self-evolving/evolution-brief.md`
 *
 * Usage:
 *   npx tsx scripts/qa/run-self-evolving-loop.ts --dry-run
 *   npx tsx scripts/qa/run-self-evolving-loop.ts --cohort beta-1
 *   npx tsx scripts/qa/run-self-evolving-loop.ts --fixture path/to/events.json --dry-run
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';
import {
  buildBuiltInEvolutionSeedEvents,
  renderEvolutionBriefMarkdown,
  synthesizeSelfEvolvingLoopReport,
} from '../../src/lib/qa/self-evolving-loop';
import type { QaFlywheelActivityEvent } from '../../src/lib/qa/redpen-flywheel-analyzer';
import type { BrokerUxScoreResult } from '../../src/lib/qa/broker-ux-ppgt-loop';
import type {
  CompactCouncilVerdict,
  FrontierCouncilReport,
} from '../../src/lib/qa/frontier-council';

interface LoopCliArgs {
  dryRun: boolean;
  cohort: string;
  fixturePath: string | null;
  councilSnapshotPath: string | null;
  outDir: string;
}

function parseArgs(argv: string[]): LoopCliArgs {
  let dryRun = false;
  let cohort = 'beta-1';
  let fixturePath: string | null = null;
  let councilSnapshotPath: string | null = null;
  let outDir = 'artifacts/qa/self-evolving';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--cohort' && argv[i + 1]) {
      cohort = argv[i + 1].trim();
      i += 1;
    } else if (arg.startsWith('--cohort=')) {
      cohort = arg.slice('--cohort='.length).trim();
    } else if (arg === '--fixture' && argv[i + 1]) {
      fixturePath = argv[i + 1].trim();
      i += 1;
    } else if (arg.startsWith('--fixture=')) {
      fixturePath = arg.slice('--fixture='.length).trim();
    } else if (arg === '--council-snapshot' && argv[i + 1]) {
      councilSnapshotPath = argv[i + 1].trim();
      i += 1;
    } else if (arg.startsWith('--council-snapshot=')) {
      councilSnapshotPath = arg.slice('--council-snapshot='.length).trim();
    } else if (arg === '--out' && argv[i + 1]) {
      outDir = argv[i + 1].trim();
      i += 1;
    } else if (arg.startsWith('--out=')) {
      outDir = arg.slice('--out='.length).trim();
    }
  }

  return { dryRun, cohort, fixturePath, councilSnapshotPath, outDir };
}

function loadOptionalCachedPpgtRuns(cwd: string): BrokerUxScoreResult[] | undefined {
  const candidates = [
    path.resolve(cwd, 'artifacts/qa/ppgt-broker-ux/broker-ux-ppgt-report.json'),
    path.resolve(cwd, 'artifacts/qa/ppgt-broker-ux/ppgt-broker-ux-report.json'),
  ];
  const candidatePath = candidates.find((p) => fs.existsSync(p));
  if (!candidatePath) return undefined;
  try {
    const raw = JSON.parse(fs.readFileSync(candidatePath, 'utf8')) as {
      armBRuns?: Array<{ score?: BrokerUxScoreResult } | BrokerUxScoreResult>;
      treatmentRuns?: BrokerUxScoreResult[];
      runs?: BrokerUxScoreResult[];
    };
    if (Array.isArray(raw.armBRuns) && raw.armBRuns.length > 0) {
      return raw.armBRuns.map((entry) =>
        entry && typeof entry === 'object' && 'score' in entry && entry.score
          ? entry.score
          : (entry as BrokerUxScoreResult),
      );
    }
    if (Array.isArray(raw.treatmentRuns) && raw.treatmentRuns.length > 0) {
      return raw.treatmentRuns;
    }
    if (Array.isArray(raw.runs) && raw.runs.length > 0) {
      return raw.runs;
    }
  } catch {
    // Ignore stale/corrupt local artifact and fall back to baseline clean probe
  }
  return undefined;
}

async function loadEvents(args: LoopCliArgs, cwd: string): Promise<{
  events: QaFlywheelActivityEvent[];
  dataSource: 'live_activity_events' | 'seed_fixture';
}> {
  if (args.fixturePath) {
    const abs = path.resolve(cwd, args.fixturePath);
    const parsed = JSON.parse(fs.readFileSync(abs, 'utf8')) as QaFlywheelActivityEvent[];
    return {
      events: Array.isArray(parsed) ? parsed : [],
      dataSource: 'seed_fixture',
    };
  }

  if (args.dryRun) {
    return {
      events: buildBuiltInEvolutionSeedEvents(args.cohort),
      dataSource: 'seed_fixture',
    };
  }

  dotenv.config({ path: path.resolve(cwd, '.env.local') });
  const sbUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const sbKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!sbUrl || !sbKey) {
    console.warn(
      '⚠️ [self-evolving-loop] SUPABASE_SERVICE_ROLE_KEY 미설정 — 내장 시드 픽스처로 전환합니다.',
    );
    return {
      events: buildBuiltInEvolutionSeedEvents(args.cohort),
      dataSource: 'seed_fixture',
    };
  }

  const supabase = createClient(sbUrl, sbKey, { auth: { persistSession: false } });
  const { data, error } = await supabase
    .from('activity_events')
    .select('id, event_type, entity_type, entity_id, actor_id, actor_role, created_at, metadata')
    .in('event_type', [
      'qa_zero_hint_telemetry',
      'qa_pin_created',
      'qa_byod_anonymized_diff',
      'qa_hitl_arbiter_decision',
      'qa_tier2_governance_audit',
      'client_error_reported',
      'system_error',
      'im_upserted',
      'qa_council_verdict',
    ])
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) {
    throw new Error(`[self-evolving-loop] Supabase 조회 실패: ${error.message}`);
  }

  const rows = Array.isArray(data) ? ([...(data as QaFlywheelActivityEvent[])].reverse()) : [];
  if (rows.length === 0) {
    return {
      events: buildBuiltInEvolutionSeedEvents(args.cohort),
      dataSource: 'seed_fixture',
    };
  }

  return {
    events: rows,
    dataSource: 'live_activity_events',
  };
}

async function main(): Promise<void> {
  const cwd = process.cwd();
  const args = parseArgs(process.argv.slice(2));
  const { events, dataSource } = await loadEvents(args, cwd);
  if (args.councilSnapshotPath) {
    const snapAbs = path.resolve(cwd, args.councilSnapshotPath);
    const snapRaw = JSON.parse(fs.readFileSync(snapAbs, 'utf8')) as
      | FrontierCouncilReport
      | CompactCouncilVerdict;
    const verdict: CompactCouncilVerdict =
      snapRaw.schemaVersion === 'cre-council-verdict/1.0'
        ? snapRaw
        : {
            schemaVersion: 'cre-council-verdict/1.0',
            verdictId: `snap-${snapRaw.packId || 'local'}`,
            cohort: args.cohort,
            committedAt: snapRaw.generatedAtIso,
            committedByRole: 'master',
            rationaleNote: 'CLI --council-snapshot synthetic injection',
            packId: snapRaw.packId,
            policySha256: snapRaw.policySha256,
            weightsSha256: snapRaw.weightsSha256,
            builderExcluded: snapRaw.builderExcluded,
            eligibleCriticsCount: snapRaw.eligibleCriticsCount,
            requiredQuorum: snapRaw.requiredQuorum,
            disqualifiedProviders: snapRaw.totals.disqualifiedProviders,
            rejectedUnanchored: snapRaw.totals.rejectedUnanchored,
            rejectedNumeric: snapRaw.totals.rejectedNumeric,
            minorityCount: snapRaw.totals.minorityCount,
            consensusClusters: snapRaw.consensusClusters,
          };
    events.push({
      id: verdict.verdictId,
      event_type: 'qa_council_verdict',
      created_at: verdict.committedAt,
      metadata: verdict as unknown as Record<string, unknown>,
    });
  }
  const cachedPpgtRuns = loadOptionalCachedPpgtRuns(cwd);

  const report = synthesizeSelfEvolvingLoopReport({
    events,
    ppgtRuns: cachedPpgtRuns,
    cohort: args.cohort,
    dataSource,
  });

  if (!report.safetyGuards.passed) {
    console.error('❌ [self-evolving-loop] Safety / Anti-Goodhart Guard FAILED:');
    for (const v of report.safetyGuards.violations) {
      console.error(`   - ${v}`);
    }
    process.exitCode = 1;
    return;
  }

  const absOutDir = path.resolve(cwd, args.outDir);
  fs.mkdirSync(absOutDir, { recursive: true });

  const jsonPath = path.join(absOutDir, 'evolution-queue.json');
  const mdPath = path.join(absOutDir, 'evolution-brief.md');

  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(mdPath, renderEvolutionBriefMarkdown(report), 'utf8');

  console.log(`✅ [self-evolving-loop v2] Cohort=${report.cohort} (${report.dataSource})`);
  console.log(`   - P-Score SSOT SHA256:            ${report.loopMetaKpis.pScoreConfigSha256.slice(0, 16)}...`);
  console.log(`   - Calibration Regime:             ${report.smallNConcordance.calibrationRegime} (N=${report.smallNConcordance.effectiveSampleSize}, R2=${String(report.smallNConcordance.rSquared)})`);
  console.log(`   - Static 35 Rules & Paired PC/NC: ${report.loopMetaKpis.staticRulesPassCount}/${report.loopMetaKpis.staticRulesTotalCount} & ${Math.round(report.loopMetaKpis.pairedProbePassRate * 100)}%`);
  console.log(`   - Sealed Holdout Guard:           ${report.sealedHoldout.holdoutDriftDetected ? 'DRIFT' : 'INTACT'} (${report.sealedHoldout.holdoutMeanScore})`);
  console.log(`   - PR Draft Ready Queue (Tier 0+): ${report.readyForBuildQueue.length}`);
  console.log(`   - Active Tier 1 1-Tap (<=3):      ${report.awaitingHitlQueue.length} (Deferred: ${report.deferredBacklogQueue.length})`);
  console.log(`   - Tier 2 Spec Deficit Queue:      ${report.tier2SpecQueue.length}`);
  console.log(`   - Operational Anomalies Observed: ${report.operationalFriction.observedAnomalies.length} (Bursts=${report.operationalFriction.autosaveBurstCount}, ErrorRefs=${report.operationalFriction.uniqueErrorRefs.join(',') || 'none'})`);
  console.log(`   - JSON Queue: ${jsonPath}`);
  console.log(`   - MD Brief:   ${mdPath}`);
}

main().catch((err) => {
  console.error('❌ [self-evolving-loop] Unexpected error:', err);
  process.exitCode = 1;
});
