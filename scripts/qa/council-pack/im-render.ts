/**
 * @file scripts/qa/council-pack/im-render.ts
 * @description Renders the 5 Fictionalized Posture IM Decks (`income`, `owner_occupied`, `development`,
 *   `operating`, `trading`) offline to PPTX -> PDF (LibreOffice) -> 960px PNGs (PyMuPDF),
 *   maps slide indices to `A01..A27` archetypes, and extracts deterministic `[사실표]` entries.
 */

import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadSnapshot, rerenderSnapshot } from '../../golden-snapshot/lib';
import {
  IM_POSTURES,
  scrubCouncilTextPreservingDates,
  type CouncilFactEntry,
  type CouncilGroundTruthEntry,
  type ImPosture,
} from '../../../src/lib/qa/frontier-council';
import { generateFictionalizedCouncilSnapshots } from '../council-fixtures/fictionalize-golden';
import { mapSlidesToArchetypes } from './slide-archetype-map';

export interface RenderedImSlideArtifact {
  posture: ImPosture;
  slideIndex: number;
  archetype: string;
  surfaceKey: string;
  pngPath: string;
}

export interface ImRenderPackResult {
  slideArtifacts: RenderedImSlideArtifact[];
  catalogEntries: CouncilGroundTruthEntry[];
}

function findSoffice(): string {
  const cands = [
    process.env.SOFFICE_PATH,
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
    '/usr/bin/soffice',
    '/usr/local/bin/soffice',
    '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  ].filter(Boolean) as string[];
  for (const c of cands) {
    if (fs.existsSync(c)) return c;
  }
  return 'soffice';
}

function extractFactsFromFictionalSnap(
  posture: ImPosture,
  snap: Record<string, any>,
): CouncilFactEntry[] {
  const facts: CouncilFactEntry[] = [];
  const body = snap.doc?.body ?? {};
  const prefix = `IM-${posture.slice(0, 3).toUpperCase()}`;

  const priceManwon = Number(body.asking_price_manwon || body.askingPrice || 0);
  if (Number.isFinite(priceManwon) && priceManwon > 0) {
    const eok = priceManwon >= 10_000 ? `${(priceManwon / 10_000).toFixed(priceManwon % 10_000 === 0 ? 0 : 1)}억` : `${priceManwon}만`;
    facts.push({ factId: `${prefix}-PRICE`, labelKo: '매매 희망가', value: eok });
  }

  const ssot = body.ssot_summary ?? {};
  if (ssot.landAreaSqm) {
    facts.push({
      factId: `${prefix}-LAND`,
      labelKo: '대지면적',
      value: `${Number(ssot.landAreaSqm).toLocaleString('ko-KR')}㎡`,
    });
  }
  if (ssot.totalFloorAreaSqm) {
    facts.push({
      factId: `${prefix}-GFA`,
      labelKo: '연면적',
      value: `${Number(ssot.totalFloorAreaSqm).toLocaleString('ko-KR')}㎡`,
    });
  }

  if (Array.isArray(body.floor_leases) && body.floor_leases.length > 0) {
    const occupiedRentSum = body.floor_leases
      .filter((l: Record<string, any>) => l?.lease_state === '임대중' || (!l?.is_vacant && Number(l?.rent_manwon) > 0))
      .reduce((s: number, l: Record<string, any>) => s + (Number(l?.rent_manwon) || 0), 0);
    if (occupiedRentSum > 0) {
      facts.push({
        factId: `${prefix}-RENT-SUM`,
        labelKo: '임대중 월 임대료 합계',
        value: `${occupiedRentSum.toLocaleString('ko-KR')}만`,
      });
    }
  }

  return facts;
}

export async function renderCouncilImPostureSlides(params: {
  rootDir: string;
  workDir: string;
  postures?: readonly ImPosture[];
}): Promise<ImRenderPackResult> {
  const postures = params.postures ?? IM_POSTURES;
  const fictionalSnapDir = path.join(params.rootDir, 'e2e', 'golden-snapshots', 'council-fictional');

  const missingAny = postures.some(
    (p) => !fs.existsSync(path.join(fictionalSnapDir, `${p}.json`)),
  );
  if (missingAny) {
    await generateFictionalizedCouncilSnapshots(params.rootDir);
  }

  const pptxOutDir = path.join(params.workDir, 'im-pptx');
  const pdfOutDir = path.join(params.workDir, 'im-pdf');
  const pngBaseDir = path.join(params.workDir, 'im-png');
  const loProfileDir = path.join(params.workDir, 'lo-profile');
  fs.mkdirSync(pptxOutDir, { recursive: true });
  fs.mkdirSync(pdfOutDir, { recursive: true });
  fs.mkdirSync(pngBaseDir, { recursive: true });
  fs.mkdirSync(loProfileDir, { recursive: true });

  const rerenderedByPosture = new Map<
    ImPosture,
    { pptxPath: string; slides: string[]; mapped: Awaited<ReturnType<typeof mapSlidesToArchetypes>>; facts: CouncilFactEntry[] }
  >();

  for (const posture of postures) {
    const snap = loadSnapshot(posture, { snapDir: fictionalSnapDir });
    const res = await rerenderSnapshot(posture, {
      snapDir: fictionalSnapDir,
      outDir: pptxOutDir,
      writeFiles: true,
    });
    const mapped = await mapSlidesToArchetypes(snap, res.slides);
    const facts = extractFactsFromFictionalSnap(posture, snap);
    rerenderedByPosture.set(posture, {
      pptxPath: res.pptxPath,
      slides: res.slides,
      mapped,
      facts,
    });
  }

  // Convert PPTX -> PDF via headless LibreOffice with isolated UserInstallation (Rule 79)
  const soffice = findSoffice();
  const profileArg = `-env:UserInstallation=file:///${loProfileDir.replace(/\\/g, '/').replace(/^\//, '')}`;
  const pptxPaths = postures.map((p) => rerenderedByPosture.get(p)!.pptxPath);
  const convRes = spawnSync(
    soffice,
    [profileArg, '--headless', '--convert-to', 'pdf', '--outdir', pdfOutDir, ...pptxPaths],
    { encoding: 'utf8', timeout: 300_000 },
  );
  for (const posture of postures) {
    const pdfFile = path.join(pdfOutDir, `${posture}.pdf`);
    if (!fs.existsSync(pdfFile)) {
      throw new Error(
        `[council-pack/im-render] LibreOffice failed to generate PDF for ${posture}: ${convRes.stderr || convRes.error?.message || ''}`,
      );
    }
  }

  // Convert PDF -> 960px PNGs via `scripts/visual-regression-render.py`
  const pyScript = path.join(params.rootDir, 'scripts', 'visual-regression-render.py');
  const pythonBin = process.env.VISUAL_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
  const pyJobs = postures.map(
    (p) => `${path.join(pdfOutDir, `${p}.pdf`)}=${path.join(pngBaseDir, p)}`,
  );
  const pyRes = spawnSync(pythonBin, ['-X', 'utf8', pyScript, '--width', '960', ...pyJobs], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (pyRes.status !== 0) {
    throw new Error(
      `[council-pack/im-render] PyMuPDF render failed: ${pyRes.stderr || pyRes.error?.message || ''}`,
    );
  }

  const slideArtifacts: RenderedImSlideArtifact[] = [];
  const catalogMap = new Map<string, CouncilGroundTruthEntry>();

  for (const posture of postures) {
    const data = rerenderedByPosture.get(posture)!;
    const deckPngDir = path.join(pngBaseDir, posture);

    for (let i = 0; i < data.mapped.length; i += 1) {
      const m = data.mapped[i];
      const slideText = scrubCouncilTextPreservingDates(data.slides[i] || '', 1800);
      const surfaceKey = `im:${posture}:${m.archetype}`;
      const pngName = `slide-${String(m.slideIndex).padStart(2, '0')}.png`;
      const pngPath = path.join(deckPngDir, pngName);

      // Select representative slides (Cover/Summary/RentRoll/Stacking/Location/Yield) for contact sheet
      const isKeySlide =
        m.slideIndex <= 2 || ['A06', 'A22', 'A23', 'A24', 'A27'].includes(m.archetype);
      if (isKeySlide && fs.existsSync(pngPath)) {
        slideArtifacts.push({
          posture,
          slideIndex: m.slideIndex,
          archetype: m.archetype,
          surfaceKey,
          pngPath,
        });
      }

      const existing = catalogMap.get(surfaceKey);
      const mergedText = existing
        ? `${existing.visibleTextExcerpt} ${slideText}`.slice(0, 2800)
        : slideText;
      catalogMap.set(surfaceKey, {
        surfaceKey,
        surfaceKind: 'im_slide',
        knownAnchors: [m.archetype, m.dataKey, `slide-${m.slideIndex}`],
        visibleTextExcerpt: mergedText,
        facts: data.facts,
      });
    }
  }

  return {
    slideArtifacts,
    catalogEntries: [...catalogMap.values()],
  };
}
