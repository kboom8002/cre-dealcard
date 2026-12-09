/**
 * @file scripts/qa/showcase-22-council-ingest.ts
 * @description 22-Deliverable Showroom × 3-Frontier App Reply Ingest & Consensus Compiler
 *   (`npm run qa:showcase:council-ingest`).
 *
 * Reads `.data/qa-council/showcase-22-inbox/{claude,chatgpt,gemini}.{md,txt,json}` (or `--fixture-only`),
 * enforces CC-01 (builder exclusion), CC-02 (span grounding), CC-03 (anti-sycophancy controls),
 * and CC-04 (auto_patchable vs human_tier1_2_decision split), and writes:
 *   - `.data/qa-council/SHOWCASE_22_COUNCIL_REPORT.md`
 *   - `.data/qa-council/showcase-22-council-latest.json`
 *
 * Optional `--sync-cohort=ai-council-1`:
 *   Syncs the 3 Frontier App sessions (`claude`->`broker`, `chatgpt`->`planner1`, `gemini`->`planner2`)
 *   and their grounded Red-Pen pins into Supabase `activity_events` under an isolated `ai-*` / `council-*`
 *   cohort (strictly blocking human cohorts like `triad1`), enabling live visual comparison at:
 *   `https://www.credeal.net/qa-showcase?cohort=ai-council-1&view=summary`
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import {
  buildFixtureShowcase22RawReplies,
  buildGen2Showcase22GroundingCatalog,
  buildShowcase22GroundingCatalog,
  compileShowcase22CouncilReport,
  FRONTIER_PROVIDERS,
  renderShowcase22CouncilMarkdown,
  SHOWCASE_FRONTIER_ROLE_MAP,
  type FrontierProvider,
  type Showcase22CouncilReport,
} from '../../src/lib/qa/frontier-council';
import { QA_OUTPUT_SHOWCASE_WORKBENCH_ID } from '../../src/lib/qa/output-showcase-scenarios';
import {
  normalizeTriadCohort,
  resolveTriadReviewerMap,
} from '../../src/lib/qa/showcase-multi-critique-schema';

interface ShowcaseIngestArgs {
  fixtureOnly: boolean;
  builder: FrontierProvider | 'none';
  syncCohort: string | null;
  generation: 'auto' | 'gen1' | 'gen2';
  paths: Partial<Record<FrontierProvider, string>>;
}

const PROTECTED_HUMAN_COHORTS = new Set([
  '',
  'legacy',
  'triad1',
  'triad2',
  'beta-1',
  'general-1',
]);

function parseArgs(argv: string[]): ShowcaseIngestArgs {
  let fixtureOnly = false;
  let builder: FrontierProvider | 'none' = 'none';
  let syncCohort: string | null = null;
  let generation: 'auto' | 'gen1' | 'gen2' = 'auto';
  const paths: Partial<Record<FrontierProvider, string>> = {};

  for (const a of argv) {
    if (a === '--fixture-only') fixtureOnly = true;
    else if (a === '--gen2' || a === '--gen=2' || a === '--gen=gen2') generation = 'gen2';
    else if (a === '--gen1' || a === '--gen=1' || a === '--gen=gen1') generation = 'gen1';
    else if (a.startsWith('--sync-cohort=')) {
      syncCohort = normalizeTriadCohort(a.slice('--sync-cohort='.length));
    } else if (a.startsWith('--builder=')) {
      const b = a.slice('--builder='.length).trim().toLowerCase();
      if (b === 'claude') builder = 'claude';
      else if (b === 'chatgpt' || b === 'openai') builder = 'chatgpt';
      else if (b === 'gemini') builder = 'gemini';
      else builder = 'none';
    } else if (a.startsWith('--claude=')) paths.claude = a.slice('--claude='.length).trim();
    else if (a.startsWith('--chatgpt=')) paths.chatgpt = a.slice('--chatgpt='.length).trim();
    else if (a.startsWith('--openai=')) paths.chatgpt = a.slice('--openai='.length).trim();
    else if (a.startsWith('--gemini=')) paths.gemini = a.slice('--gemini='.length).trim();
  }

  return { fixtureOnly, builder, syncCohort, generation, paths };
}

function loadInboxReplies(
  inboxDir: string,
  explicitPaths: Partial<Record<FrontierProvider, string>>,
  cwd: string,
): Partial<Record<FrontierProvider, string>> {
  const out: Partial<Record<FrontierProvider, string>> = {};
  const aliases: Record<FrontierProvider, string[]> = {
    claude: ['claude'],
    chatgpt: ['chatgpt', 'openai'],
    gemini: ['gemini'],
  };
  const exts = ['json', 'md', 'txt'];

  for (const prov of FRONTIER_PROVIDERS) {
    const exp = explicitPaths[prov];
    if (exp) {
      const abs = path.resolve(cwd, exp);
      if (fs.existsSync(abs)) {
        out[prov] = fs.readFileSync(abs, 'utf8');
        continue;
      }
    }
    for (const stem of aliases[prov]) {
      let found = false;
      for (const ext of exts) {
        const cand = path.join(inboxDir, `${stem}.${ext}`);
        if (fs.existsSync(cand)) {
          out[prov] = fs.readFileSync(cand, 'utf8');
          found = true;
          break;
        }
      }
      if (found) break;
    }
  }
  return out;
}

async function syncReportToShowcaseCohort(
  report: Showcase22CouncilReport,
  cohortSlug: string,
): Promise<void> {
  if (
    PROTECTED_HUMAN_COHORTS.has(cohortSlug) ||
    !/^(?:ai|council)[-_a-z0-9]*$/i.test(cohortSlug)
  ) {
    throw new Error(
      `SAFETY ABORT: --sync-cohort must start with "ai-" or "council-" (got "${cohortSlug}") so human tester cohorts (e.g. triad1) are never touched.`,
    );
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY for --sync-cohort');
  }

  const sb = createClient(supabaseUrl, serviceKey);
  const triadMap = resolveTriadReviewerMap(cohortSlug);

  // 1) Sync 3 reviewer verdict sessions
  for (const prov of FRONTIER_PROVIDERS) {
    const roleSpec = SHOWCASE_FRONTIER_ROLE_MAP[prov];
    const records = report.recordsByReviewer[roleSpec.triadReviewerId];
    if (!records || Object.keys(records).length === 0) continue;

    const profile = triadMap[roleSpec.triadReviewerId];
    const testerName = report.providers[prov].modelLabel || roleSpec.appDisplayName;

    const { error: sessErr } = await sb.from('activity_events').insert({
      actor_id: null,
      actor_role: 'qa_tester',
      entity_type: 'qa_workbench',
      entity_id: null,
      event_type: 'qa_workbench_synced',
      metadata: {
        workbench_id: QA_OUTPUT_SHOWCASE_WORKBENCH_ID,
        session_id: profile.sessionId,
        tester_name: testerName,
        tester_org: `frontier-council-${cohortSlug}-${prov}`,
        overall_comment: `3-Frontier App Audit (${report.packId} · ${report.buildStamp})`,
        records,
      },
    });
    if (sessErr) {
      throw new Error(`Failed syncing ${prov} session (${profile.sessionId}): ${sessErr.message}`);
    }
  }

  // 2) Sync grounded Red-Pen pins into the isolated AI cohort session IDs
  for (const pin of report.triadPinsV6) {
    const reviewerId = (pin.reviewerId as 'planner1' | 'planner2' | 'broker') || 'planner1';
    const profile = triadMap[reviewerId];
    await sb.from('activity_events').insert({
      actor_id: null,
      actor_role: 'qa_tester',
      entity_type: 'qa_feedback_pin',
      entity_id: null,
      event_type: 'qa_pin_created',
      metadata: {
        pin_id: `${cohortSlug}-${pin.id}`,
        session_id: profile.sessionId,
        case_id: pin.caseId,
        route: '/qa-showcase',
        target_label: pin.targetLabel,
        note: pin.note,
        author_role: profile.pinAuthorRole,
        reviewer_id: reviewerId,
        reviewer_name: pin.reviewerName,
        pin_mode: pin.pinMode || 'redpen',
        reason_category: pin.reasonCategory,
        original_text: pin.originalText,
        suggested_text: pin.suggestedText,
      },
    });
  }
}

async function main(): Promise<void> {
  const cwd = process.cwd();
  const args = parseArgs(process.argv.slice(2));
  const councilDir = path.join(cwd, '.data', 'qa-council');
  const packDir = path.join(councilDir, 'showcase-22-pack');
  const inboxDir = path.join(councilDir, 'showcase-22-inbox');

  fs.mkdirSync(councilDir, { recursive: true });
  fs.mkdirSync(inboxDir, { recursive: true });

  let packId = 'showcase-22-pack';
  let buildStamp = 'cre-showcase-v3.1';
  let resolvedGen: 'gen1' | 'gen2' = args.generation === 'gen2' ? 'gen2' : 'gen1';
  const manifestPath = path.join(packDir, 'pack-manifest.json');
  if (!args.fixtureOnly && fs.existsSync(manifestPath)) {
    try {
      const mf = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
      if (typeof mf.packId === 'string' && mf.packId) packId = mf.packId;
      if (typeof mf.buildStamp === 'string' && mf.buildStamp) buildStamp = mf.buildStamp;
      if (args.generation === 'auto') {
        if (mf.generation === 'gen2' || String(mf.buildStamp || '').includes('gen2')) {
          resolvedGen = 'gen2';
        }
      }
    } catch {
      // ignore
    }
  }
  const catalog =
    resolvedGen === 'gen2'
      ? buildGen2Showcase22GroundingCatalog()
      : buildShowcase22GroundingCatalog();

  let rawReplies: Partial<Record<FrontierProvider, string>>;
  if (args.fixtureOnly) {
    rawReplies = buildFixtureShowcase22RawReplies(catalog);
  } else {
    rawReplies = loadInboxReplies(inboxDir, args.paths, cwd);
    const submittedCount = FRONTIER_PROVIDERS.filter((p) => Boolean(rawReplies[p]?.trim())).length;
    if (submittedCount === 0) {
      throw new Error(
        `[showcase-22-council-ingest] ${inboxDir} 에 응답 파일이 없습니다. {claude,chatgpt,gemini}.{md,json,txt} 파일을 저장하거나 --fixture-only 로 스모크 검증을 실행하세요.`,
      );
    }
  }

  const report = compileShowcase22CouncilReport({
    rawReplies,
    catalog,
    builderProvider: args.builder,
    packId,
    buildStamp,
    nowIso: args.fixtureOnly ? '2026-12-08T00:00:00.000Z' : new Date().toISOString(),
  });

  const outJsonPath = path.join(councilDir, 'showcase-22-council-latest.json');
  const outMdPath = path.join(councilDir, 'SHOWCASE_22_COUNCIL_REPORT.md');
  fs.writeFileSync(outJsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.writeFileSync(outMdPath, `${renderShowcase22CouncilMarkdown(report)}\n`, 'utf8');

  if (args.syncCohort) {
    await syncReportToShowcaseCohort(report, args.syncCohort);
  }

  console.log(`✅ [showcase-22-council-ingest] Pack=${report.packId} (${report.buildStamp})`);
  console.log(
    `   - Triad Tiers:        P0=${report.triadReport.countsByTier.P0_BROKER_VETO_OR_FAIL}, P1=${report.triadReport.countsByTier.P1_DISAGREEMENT_OR_LOW}, P2=${report.triadReport.countsByTier.P2_MINOR_POLISH}, PASS=${report.triadReport.countsByTier.PASS_READY}`,
  );
  console.log(`   - Auto-Patch Queue:   ${report.autoPatchableQueue.length} items`);
  console.log(`   - Human Tier 1/2:     ${report.humanDecisionQueue.length} items`);
  console.log(`   - Rejected (CC-02/03): ${report.rejectedPins.length} items`);
  console.log(`   - Report Markdown:    ${outMdPath}`);
  if (args.syncCohort) {
    console.log(
      `   - Synced Web Cohort:  /qa-showcase?cohort=${args.syncCohort}&view=summary`,
    );
  }
}

main().catch((err) => {
  console.error('❌ [showcase-22-council-ingest] Failed:', err);
  process.exitCode = 1;
});
