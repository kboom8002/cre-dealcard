/**
 * @file scripts/qa/frontier-council-pack.ts
 * @description Stage 1-A Deep-Evidence Pack Extractor (`npm run qa:council:pack`).
 *   Builds `contact-sheet-web.png`, `contact-sheet-artifacts.png`, `evidence-bundle.md`,
 *   `grounding-catalog.json`, `prompt-{claude,chatgpt,gemini}.md`, and `pack-manifest.json`
 *   under `.data/qa-council/latest-pack/` with mandatory `CC-05` zero-PII egress enforcement.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as dotenv from 'dotenv';
import { chromium } from '@playwright/test';

// Bootstrap `.env.local` or hermetic offline public env BEFORE importing domain modules that evaluate `src/lib/env.ts`
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://offline-council-pack.supabase.co';
}
if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'offline-council-pack-anon-key';
}

import {
  DEFAULT_COUNCIL_GROUNDING_CATALOG,
  IM_POSTURES,
  resolveCouncilWaveSpec,
  type CouncilGroundTruthEntry,
  type CouncilWaveSpec,
  type ImPosture,
} from '../../src/lib/qa/frontier-council';

interface PackCliArgs {
  skipCapture: boolean;
  waveSpec: CouncilWaveSpec | null;
  webRoutes: readonly string[] | undefined;
  surfaces: Set<'web' | 'im' | 'newsletter'>;
  baseUrl: string | null;
  port: number;
  postures: ImPosture[];
  injectTestNeedle: string | null;
}

function parsePackArgs(argv: string[]): PackCliArgs {
  let skipCapture = false;
  let waveRaw: string | null = null;
  let surfacesExplicit = false;
  let surfacesRaw = 'web,im,newsletter';
  let baseUrl: string | null = null;
  let port = 3271;
  let posturesExplicit = false;
  let postures: ImPosture[] = [...IM_POSTURES];
  let injectTestNeedle: string | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--skip-capture') skipCapture = true;
    else if (a.startsWith('--wave=')) waveRaw = a.slice('--wave='.length).trim();
    else if (a === '--wave' && argv[i + 1]) waveRaw = argv[++i].trim();
    else if (a.startsWith('--surfaces=')) {
      surfacesRaw = a.slice('--surfaces='.length);
      surfacesExplicit = true;
    } else if (a === '--surfaces' && argv[i + 1]) {
      surfacesRaw = argv[++i];
      surfacesExplicit = true;
    } else if (a.startsWith('--base-url=')) baseUrl = a.slice('--base-url='.length).trim();
    else if (a.startsWith('--port=')) port = Number(a.slice('--port='.length)) || 3271;
    else if (a.startsWith('--postures=')) {
      const list = a
        .slice('--postures='.length)
        .split(',')
        .map((s) => s.trim())
        .filter((s): s is ImPosture => (IM_POSTURES as readonly string[]).includes(s));
      if (list.length > 0) {
        postures = list;
        posturesExplicit = true;
      }
    } else if (a.startsWith('--inject-test-needle=')) {
      injectTestNeedle = a.slice('--inject-test-needle='.length);
    }
  }

  const waveSpec = resolveCouncilWaveSpec(waveRaw);
  const surfaces = new Set<'web' | 'im' | 'newsletter'>();
  if (waveSpec && !surfacesExplicit) {
    for (const s of waveSpec.surfaces) surfaces.add(s);
  } else {
    for (const tok of surfacesRaw.split(',').map((s) => s.trim().toLowerCase())) {
      if (tok === 'web' || tok === 'im' || tok === 'newsletter') surfaces.add(tok);
    }
  }
  if (surfaces.size === 0) {
    surfaces.add('web');
    surfaces.add('im');
    surfaces.add('newsletter');
  }
  if (waveSpec && !posturesExplicit && waveSpec.postures.length > 0) {
    postures = [...waveSpec.postures];
  }

  return {
    skipCapture,
    waveSpec,
    webRoutes: waveSpec ? waveSpec.webRoutes : undefined,
    surfaces,
    baseUrl,
    port,
    postures,
    injectTestNeedle,
  };
}

async function main(): Promise<void> {
  const { renderBlindControlImages } = await import('./council-fixtures/blind-controls');
  const { writeCouncilEvidenceBundleFiles } = await import('./council-pack/bundle');
  const { composeContactSheetPng } = await import('./council-pack/contact-sheet');
  const { runFinalPackEgressAudit } = await import('./council-pack/egress');
  const { renderCouncilImPostureSlides } = await import('./council-pack/im-render');
  const { renderCouncilNewsletterSurfaces } = await import('./council-pack/newsletter-render');
  const { startIsolatedCouncilServer } = await import('./council-pack/server');
  const { captureCouncilWebSurfaces } = await import('./council-pack/web-capture');

  const rootDir = process.cwd();
  const args = parsePackArgs(process.argv.slice(2));
  const baseCouncilDir = path.join(rootDir, '.data', 'qa-council');
  const packDir = path.join(baseCouncilDir, 'latest-pack');
  const inboxDir = path.join(baseCouncilDir, 'inbox');
  const workDir = path.join(baseCouncilDir, 'work');

  fs.mkdirSync(packDir, { recursive: true });
  fs.mkdirSync(inboxDir, { recursive: true });
  fs.mkdirSync(workDir, { recursive: true });

  const now = new Date();
  const compactIso = now.toISOString().replace(/[-:.TZ]/g, '');
  const packId = `pack-${compactIso.slice(0, 8)}-t${compactIso.slice(8, 14)}`;
  const buildStamp = `cre-council-${now.toISOString().slice(0, 10)}`;

  let catalog: CouncilGroundTruthEntry[] = [];
  let webSheetWritten = false;
  let artifactSheetWritten = false;

  if (args.skipCapture) {
    catalog = [...DEFAULT_COUNCIL_GROUNDING_CATALOG];
  } else {
    let serverStop: (() => void) | null = null;
    const browser = await chromium.launch({ headless: true });

    try {
      const webCells: Array<{ pngPath: string }> = [];
      const artifactCells: Array<{ pngPath: string }> = [];

      if (args.surfaces.has('web')) {
        let activeBaseUrl = args.baseUrl;
        if (!activeBaseUrl) {
          const srv = await startIsolatedCouncilServer(rootDir, args.port);
          activeBaseUrl = srv.baseUrl;
          serverStop = srv.stop;
        }
        const webShotsDir = path.join(workDir, 'web-shots');
        fs.mkdirSync(webShotsDir, { recursive: true });
        const webRes = await captureCouncilWebSurfaces({
          browser,
          baseUrl: activeBaseUrl,
          rootDir,
          shotsDir: webShotsDir,
          routes: args.webRoutes,
        });
        for (const s of webRes.shots) webCells.push({ pngPath: s.pngPath });
        catalog.push(...webRes.catalogEntries);
      }

      if (args.surfaces.has('im')) {
        const imRes = await renderCouncilImPostureSlides({
          rootDir,
          workDir,
          postures: args.postures,
        });
        for (const s of imRes.slideArtifacts) artifactCells.push({ pngPath: s.pngPath });
        catalog.push(...imRes.catalogEntries);
      }

      if (args.surfaces.has('newsletter')) {
        const nlOutDir = path.join(workDir, 'newsletter');
        const nlRes = await renderCouncilNewsletterSurfaces({
          browser,
          outDir: nlOutDir,
        });
        for (const s of nlRes.shots) artifactCells.push({ pngPath: s.pngPath });
        catalog.push(...nlRes.catalogEntries);
      }

      const blindControlsDir = path.join(workDir, 'blind-controls');
      const blindCards = await renderBlindControlImages(browser, blindControlsDir);
      for (const c of blindCards) artifactCells.push({ pngPath: c.pngPath });

      if (webCells.length > 0) {
        const webSheetRes = await composeContactSheetPng({
          cells: webCells,
          outFile: path.join(packDir, 'contact-sheet-web.png'),
          columns: 2,
          cellWidth: 390,
          cellHeight: 844,
        });
        webSheetWritten = webSheetRes.written;
      }

      if (artifactCells.length > 0) {
        const artSheetRes = await composeContactSheetPng({
          cells: artifactCells,
          outFile: path.join(packDir, 'contact-sheet-artifacts.png'),
          columns: 4,
          cellWidth: 640,
          cellHeight: 420,
        });
        artifactSheetWritten = artSheetRes.written;
      }
    } finally {
      await browser.close();
      serverStop?.();
    }
  }

  if (args.injectTestNeedle) {
    catalog.push({
      surfaceKey: '/test-poison',
      surfaceKind: 'web',
      knownAnchors: ['poison'],
      visibleTextExcerpt: args.injectTestNeedle,
    });
  }

  const { writtenFiles } = writeCouncilEvidenceBundleFiles({
    packDir,
    packId,
    generatedAtIso: now.toISOString(),
    buildStamp,
    captureMode: args.skipCapture ? 'skip_capture' : 'live_isolated',
    waveId: args.waveSpec?.waveId ?? null,
    surfacesIncluded: [...args.surfaces],
    catalog,
    webSheetWritten,
    artifactSheetWritten,
  });

  const egressRes = runFinalPackEgressAudit({
    rootDir,
    packDir,
    writtenFiles,
  });

  if (!egressRes.passed) {
    console.error(
      `❌ [frontier-council-pack] CC-05 Egress Gate BLOCKED pack (${egressRes.hits.length} PII/location leaks). Prompts deleted; see ${path.join(packDir, 'EGRESS_AUDIT.md')}`,
    );
    process.exitCode = 1;
    return;
  }

  console.log(`✅ [frontier-council-pack] Pack=${packId} (${args.skipCapture ? 'skip_capture' : 'live_isolated'}${args.waveSpec ? ` · ${args.waveSpec.waveId}` : ''})`);
  console.log(`   - Surfaces (${args.surfaces.size}):   ${[...args.surfaces].join(', ')} (${catalog.length} catalog entries)`);
  console.log(`   - Contact Sheets:     web=${webSheetWritten}, artifacts=${artifactSheetWritten}`);
  console.log(`   - CC-05 Egress Gate:  PASS (0 hits)`);
  console.log(`   - Output Directory:   ${packDir}`);
}

main().catch((err) => {
  console.error('❌ [frontier-council-pack] Failed:', err);
  process.exitCode = 1;
});
