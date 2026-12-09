/**
 * @file scripts/qa/workspace-ux-council-ingest.ts
 * @description Phase 2 Consensus Compiler for System Home (`/broker`) & 4-Door Workspaces
 *   (`npm run qa:ux:council-ingest`).
 *
 * Reads `.data/qa-council/workspace-ux-inbox/{gemini,claude,chatgpt}.{json,md,txt}` (or `--fixture-only`),
 * verifies `CC-01..CC-04` (Builder Exclusion, Live DOM Span Grounding, Anti-Sycophancy Control Gate,
 * Human Policy Separation), computes `0.70 * PPGT_R2 + 0.30 * Council_R3` blended scores & `P-Score` queues,
 * and writes:
 *   - `.data/qa-council/WORKSPACE_UX_COUNCIL_REPORT.md`
 *   - `.data/qa-council/workspace-ux-council-latest.json`
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FRONTIER_PROVIDERS,
  buildFixtureWorkspaceUxRawReplies,
  buildSyntheticWorkspaceUxGroundingCatalog,
  compileWorkspaceUxCouncilReport,
  formatWorkspaceUxCouncilReportMarkdown,
  type FrontierProvider,
  type WorkspaceSurfaceGroundingEntry,
} from '../../src/lib/qa/frontier-council';

interface IngestCliArgs {
  fixtureOnly: boolean;
  builder: FrontierProvider | 'none';
}

function parseArgs(argv: string[]): IngestCliArgs {
  let fixtureOnly = false;
  let builder: FrontierProvider | 'none' = 'none';
  for (const a of argv) {
    if (a === '--fixture-only') fixtureOnly = true;
    else if (a.startsWith('--builder=')) {
      const b = a.slice('--builder='.length).trim().toLowerCase();
      if (b === 'gemini' || b === 'claude' || b === 'chatgpt') builder = b;
    }
  }
  return { fixtureOnly, builder };
}

function loadInboxReplies(inboxDir: string): Partial<Record<FrontierProvider, string>> {
  const out: Partial<Record<FrontierProvider, string>> = {};
  const aliases: Record<FrontierProvider, string[]> = {
    gemini: ['gemini'],
    claude: ['claude'],
    chatgpt: ['chatgpt', 'openai'],
  };
  for (const prov of FRONTIER_PROVIDERS) {
    for (const stem of aliases[prov]) {
      let found = false;
      for (const ext of ['json', 'md', 'txt']) {
        const p = path.join(inboxDir, `${stem}.${ext}`);
        if (fs.existsSync(p)) {
          out[prov] = fs.readFileSync(p, 'utf8');
          found = true;
          break;
        }
      }
      if (found) break;
    }
  }
  return out;
}

async function main(): Promise<void> {
  const rootDir = process.cwd();
  const args = parseArgs(process.argv.slice(2));
  const councilDir = path.join(rootDir, '.data', 'qa-council');
  const packDir = path.join(councilDir, 'workspace-ux-pack');
  const inboxDir = path.join(councilDir, 'workspace-ux-inbox');

  fs.mkdirSync(inboxDir, { recursive: true });

  let catalog: WorkspaceSurfaceGroundingEntry[] = buildSyntheticWorkspaceUxGroundingCatalog();
  let packId = 'uxpack-synthetic';
  let buildStamp = 'cre-ux-workspaces-local';

  const groundingPath = path.join(packDir, 'workspace-ux-grounding.json');
  const manifestPath = path.join(packDir, 'pack-manifest.json');
  if (!args.fixtureOnly && fs.existsSync(groundingPath)) {
    const parsed = JSON.parse(fs.readFileSync(groundingPath, 'utf8'));
    if (Array.isArray(parsed) && parsed.length > 0) {
      catalog = parsed as WorkspaceSurfaceGroundingEntry[];
    }
    if (fs.existsSync(manifestPath)) {
      const mf = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
      if (typeof mf.packId === 'string') packId = mf.packId;
      if (typeof mf.buildStamp === 'string') buildStamp = mf.buildStamp;
    }
  }

  const rawReplies = args.fixtureOnly
    ? buildFixtureWorkspaceUxRawReplies(catalog, buildStamp)
    : loadInboxReplies(inboxDir);

  const hasAny = FRONTIER_PROVIDERS.some((p) => Boolean(rawReplies[p]?.trim()));
  if (!hasAny) {
    throw new Error(
      `[workspace-ux-council-ingest] No replies found in ${inboxDir}. Save {gemini,claude,chatgpt}.json or pass --fixture-only.`,
    );
  }

  const report = compileWorkspaceUxCouncilReport({
    rawReplies,
    catalog,
    builderProvider: args.builder,
    packId,
    buildStamp,
  });

  const reportMdPath = path.join(councilDir, 'WORKSPACE_UX_COUNCIL_REPORT.md');
  const latestJsonPath = path.join(councilDir, 'workspace-ux-council-latest.json');
  fs.writeFileSync(reportMdPath, formatWorkspaceUxCouncilReportMarkdown(report), 'utf8');
  fs.writeFileSync(latestJsonPath, JSON.stringify(report, null, 2), 'utf8');

  const p0 = report.surfaceCards.filter((c) => c.priorityTier === 'P0_VETO_OR_FAIL').length;
  const p1 = report.surfaceCards.filter((c) => c.priorityTier === 'P1_HIGH_IMPACT').length;
  const p2 = report.surfaceCards.filter((c) => c.priorityTier === 'P2_POLISH').length;
  const pass = report.surfaceCards.filter((c) => c.priorityTier === 'PASS_READY').length;

  console.log(`✅ [workspace-ux-council-ingest] Pack=${packId} (${buildStamp})`);
  console.log(
    `   - Means:             PPGT_R2=${report.overallPpgtR2Mean.toFixed(2)}, Council_R3=${report.overallCouncilR3Mean.toFixed(2)}, Blended=${report.overallBlendedScore.toFixed(2)}`,
  );
  console.log(`   - Tiers:             P0=${p0}, P1=${p1}, P2=${p2}, PASS=${pass}`);
  console.log(`   - Auto-Patch Queue:  ${report.autoPatchQueue.length} items`);
  console.log(`   - Human CC-04 Queue: ${report.humanDecisionQueue.length} items`);
  console.log(`   - Rejected (CC-02):  ${report.rejectedPins.length} items`);
  console.log(`   - Report Markdown:   ${reportMdPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
