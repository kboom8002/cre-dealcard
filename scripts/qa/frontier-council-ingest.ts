/**
 * @file scripts/qa/frontier-council-ingest.ts
 * @description Stage 1-B CLI Ingest & Consensus Compiler (`npm run qa:council:ingest`).
 *   Reads `.data/qa-council/inbox/{claude,chatgpt,gemini}.{md,txt,json}` (or `--fixture-only`),
 *   runs 3-way grounding + anti-sycophancy + consensus + Stage 2 loop preview, and writes:
 *     - `.data/qa-council/council-latest.v1.json`
 *     - `.data/qa-council/COUNCIL_REPORT.md`
 *     - (when `--write-snapshot`) `credeal/ssot/council/council-latest.v1.json`
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  DEFAULT_COUNCIL_GROUNDING_CATALOG,
  FRONTIER_PROVIDERS,
  buildFixtureCouncilRawReplies,
  compileCouncilConsensus,
  formatCouncilMarkdown,
  type CompactCouncilVerdict,
  type CouncilGroundTruthEntry,
  type FrontierProvider,
} from '../../src/lib/qa/frontier-council';
import {
  buildBuiltInEvolutionSeedEvents,
  renderEvolutionBriefMarkdown,
  synthesizeSelfEvolvingLoopReport,
} from '../../src/lib/qa/self-evolving-loop';

interface IngestArgs {
  fixtureOnly: boolean;
  builder: FrontierProvider | 'none';
  cohort: string;
  writeSnapshot: boolean;
  paths: Partial<Record<FrontierProvider, string>>;
}

function parseIngestArgs(argv: string[]): IngestArgs {
  let fixtureOnly = false;
  let builder: FrontierProvider | 'none' = 'none';
  let cohort = 'beta-1';
  let writeSnapshot = false;
  const paths: Partial<Record<FrontierProvider, string>> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--fixture-only') fixtureOnly = true;
    else if (a === '--write-snapshot') writeSnapshot = true;
    else if (a.startsWith('--cohort=')) cohort = a.slice('--cohort='.length).trim() || 'beta-1';
    else if (a.startsWith('--builder=')) {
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

  return { fixtureOnly, builder, cohort, writeSnapshot, paths };
}

function loadInboxRawReplies(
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
  const exts = ['md', 'txt', 'json'];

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

async function main(): Promise<void> {
  const cwd = process.cwd();
  const args = parseIngestArgs(process.argv.slice(2));
  const councilDir = path.join(cwd, '.data', 'qa-council');
  const inboxDir = path.join(councilDir, 'inbox');
  const packCatalogPath = path.join(councilDir, 'latest-pack', 'grounding-catalog.json');
  fs.mkdirSync(councilDir, { recursive: true });
  fs.mkdirSync(inboxDir, { recursive: true });

  let rawReplies: Partial<Record<FrontierProvider, string>>;
  if (args.fixtureOnly) {
    rawReplies = buildFixtureCouncilRawReplies();
  } else {
    rawReplies = loadInboxRawReplies(inboxDir, args.paths, cwd);
    const hasAny = FRONTIER_PROVIDERS.some((p) => Boolean(rawReplies[p]?.trim()));
    if (!hasAny) {
      throw new Error(
        `[frontier-council-ingest] No reply files found in ${inboxDir}. Save {claude,chatgpt,gemini}.md or pass --fixture-only.`,
      );
    }
  }

  let catalog: readonly CouncilGroundTruthEntry[] = DEFAULT_COUNCIL_GROUNDING_CATALOG;
  let packId = 'default-synthetic-pack';
  let buildStamp = 'cre-workspace-local';
  const packManifestPath = path.join(councilDir, 'latest-pack', 'pack-manifest.json');
  if (!args.fixtureOnly && fs.existsSync(packCatalogPath)) {
    const parsed = JSON.parse(fs.readFileSync(packCatalogPath, 'utf8'));
    if (Array.isArray(parsed) && parsed.length > 0) {
      catalog = parsed as CouncilGroundTruthEntry[];
    }
    if (fs.existsSync(packManifestPath)) {
      try {
        const mf = JSON.parse(fs.readFileSync(packManifestPath, 'utf8')) as Record<string, unknown>;
        if (typeof mf.packId === 'string' && mf.packId) packId = mf.packId;
        if (typeof mf.buildStamp === 'string' && mf.buildStamp) buildStamp = mf.buildStamp;
      } catch {
        // ignore manifest parse error
      }
    }
  }

  const nowIso = args.fixtureOnly ? '2026-12-06T00:00:00.000Z' : new Date().toISOString();
  const report = compileCouncilConsensus({
    rawReplies,
    builderProvider: args.builder,
    groundingCatalog: catalog,
    packId,
    buildStamp,
    mode: args.fixtureOnly ? 'fixture_baseline' : 'webapp_feed',
    nowIso,
  });

  const previewVerdict: CompactCouncilVerdict = {
    schemaVersion: 'cre-council-verdict/1.0',
    verdictId: `preview-${report.packId}`,
    cohort: args.cohort,
    committedAt: nowIso,
    committedByRole: 'master',
    rationaleNote: 'CLI ingest preview',
    packId: report.packId,
    policySha256: report.policySha256,
    weightsSha256: report.weightsSha256,
    builderExcluded: report.builderExcluded,
    eligibleCriticsCount: report.eligibleCriticsCount,
    requiredQuorum: report.requiredQuorum,
    disqualifiedProviders: report.totals.disqualifiedProviders,
    rejectedUnanchored: report.totals.rejectedUnanchored,
    rejectedNumeric: report.totals.rejectedNumeric,
    minorityCount: report.totals.minorityCount,
    consensusClusters: report.consensusClusters,
  };

  const loopPreview = synthesizeSelfEvolvingLoopReport({
    cohort: args.cohort,
    dataSource: 'seed_fixture',
    events: [
      ...buildBuiltInEvolutionSeedEvents(args.cohort),
      {
        id: previewVerdict.verdictId,
        event_type: 'qa_council_verdict',
        created_at: nowIso,
        metadata: previewVerdict as unknown as Record<string, unknown>,
      },
    ],
  });

  const latestJsonPath = path.join(councilDir, 'council-latest.v1.json');
  const reportMdPath = path.join(councilDir, 'COUNCIL_REPORT.md');
  fs.writeFileSync(latestJsonPath, JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(
    reportMdPath,
    `${formatCouncilMarkdown(report)}\n\n---\n\n${renderEvolutionBriefMarkdown(loopPreview)}\n`,
    'utf8',
  );

  if (args.writeSnapshot) {
    const ssotSnapPath = path.join(cwd, 'credeal', 'ssot', 'council', 'council-latest.v1.json');
    fs.mkdirSync(path.dirname(ssotSnapPath), { recursive: true });
    fs.writeFileSync(ssotSnapPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(`   - Committed Snapshot: ${ssotSnapPath}`);
  }

  console.log(`✅ [frontier-council-ingest] Mode=${report.mode} Builder=${report.builderExcluded ?? 'none'}`);
  console.log(`   - Eligible Critics / Quorum: ${report.eligibleCriticsCount} / ${report.requiredQuorum}`);
  console.log(`   - Consensus / Minority:      ${report.totals.consensusCount} / ${report.totals.minorityCount}`);
  console.log(`   - Rejected (DOM / Numeric):  ${report.totals.rejectedUnanchored} / ${report.totals.rejectedNumeric}`);
  console.log(`   - Report Markdown:           ${reportMdPath}`);
}

main().catch((err) => {
  console.error('❌ [frontier-council-ingest] Failed:', err);
  process.exitCode = 1;
});
