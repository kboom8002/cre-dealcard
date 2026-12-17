/**
 * @file scripts/qa/im-v2-smart-council-pack.ts
 * @description Layer 3 (L3) Smart Frontier Council 반출 팩 빌더 (`npm run qa:im-v2:council-pack`).
 *
 * 특징:
 *  - 최소 960x540px 가독 해상도 인화지 3종 합성:
 *    1) contact-sheet-im-story-deck.png (`IM-LIVE-01` 전 슬라이드 흐름)
 *    2) contact-sheet-im-posture-matrix.png (5대 포스처 + 특수 엣지 핵심 슬라이드)
 *    3) contact-sheet-im-dual-parity.png (PPTX COM ↔ Vector PDF 나란히 비교)
 *  - `runFinalPackEgressAudit` (`CC-05`) 강제 통과.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { execSync } from 'node:child_process';
import * as dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import { FRONTIER_PROVIDERS } from '@/lib/qa/frontier-council/vocab';
import {
  buildImV2EvidenceBundleMarkdown,
  buildImV2ProviderPrompt,
} from '@/lib/qa/im-v2-council';
import { KNOWN_REAL_GOLDEN_NEEDLES, type ImV2L0Report } from '@/lib/qa/im-coevolution-l0-linter';
import { R12_PRIVATE_MEMO_CANARY } from '@/lib/qa/im-v2-cold-holdout-seeds';
import type { ImV2GeneratedCaseRecord, ImV2ShowcaseDataset } from './generate-im-v2-holdout-showcase';
import type { ImV2DualAuditReport } from './run-im-v2-dual-render-audit';
import { composeContactSheetPng } from './council-pack/contact-sheet';
import { runFinalPackEgressAudit } from './council-pack/egress';

function resolveGitShortSha(): string {
  try {
    return execSync('git rev-parse --short=8 HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'local';
  }
}

function listSlidePngs(dir: string, prefix: 'pptx-s' | 'pdf-s'): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(prefix) && f.endsWith('.png'))
    .sort()
    .map((f) => path.join(dir, f));
}

function findSlideIndex(
  rec: ImV2GeneratedCaseRecord | undefined,
  dataKey: string,
  fallbackIdx: number,
): number {
  const keys = rec?.slideDataKeys;
  if (Array.isArray(keys)) {
    const idx = keys.indexOf(dataKey);
    if (idx >= 0) return idx;
  }
  return fallbackIdx;
}

async function main(): Promise<void> {
  const isV25 = process.argv.includes('--v25') || process.argv.includes('--profile=v2.5');
  const layoutProfile: 'v2.0' | 'v2.5' = isV25 ? 'v2.5' : 'v2.0';
  const rootDir = process.cwd();
  const baseDir = path.join(rootDir, '.data', isV25 ? 'qa-im-v25' : 'qa-im-v2');
  const datasetPath = path.join(baseDir, 'im-v2-dataset.json');
  const l0Path = path.join(baseDir, 'IM_V2_L0_REPORT.json');
  const l2Path = path.join(baseDir, 'IM_V2_L2_DUAL_REPORT.json');
  const rendersRoot = path.join(baseDir, 'renders');

  if (!fs.existsSync(datasetPath)) {
    throw new Error(`${datasetPath} 없음 — 먼저 npm run ${isV25 ? 'qa:im-v25:generate' : 'qa:im-v2:generate'} 실행 필요`);
  }

  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as ImV2ShowcaseDataset;
  const l0Report = fs.existsSync(l0Path)
    ? (JSON.parse(fs.readFileSync(l0Path, 'utf8')) as ImV2L0Report)
    : null;
  const dualReport = fs.existsSync(l2Path)
    ? (JSON.parse(fs.readFileSync(l2Path, 'utf8')) as ImV2DualAuditReport)
    : null;

  const packDir = path.join(rootDir, '.data', 'qa-council', isV25 ? 'im-v25-pack' : 'im-v2-pack');
  const promptsDir = path.join(packDir, 'prompts');
  const inboxDir = path.join(rootDir, '.data', 'qa-council', isV25 ? 'im-v25-inbox' : 'im-v2-inbox');
  fs.mkdirSync(promptsDir, { recursive: true });
  fs.mkdirSync(inboxDir, { recursive: true });

  const evaluatedBuild = isV25
    ? `cre-im-v25-w16-${resolveGitShortSha()}`
    : `cre-im-v2-w10-${resolveGitShortSha()}`;

  const recByVariant = new Map<string, ImV2GeneratedCaseRecord>(
    [...dataset.cases, ...dataset.editionVariants].map((r) => [r.variantKey, r]),
  );

  // 1) Contact Sheet 1: Full Story Deck (`IM-LIVE-01` PPTX slides, 960x540 cells)
  const im01Pngs = listSlidePngs(path.join(rendersRoot, 'IM-LIVE-01'), 'pptx-s');
  if (im01Pngs.length === 0) {
    throw new Error(`IM-LIVE-01 PPTX PNG 없음 — 먼저 npm run ${isV25 ? 'qa:im-v25:dual-audit' : 'qa:im-v2:dual-audit'} 실행 필요`);
  }
  const sheetStoryPath = path.join(packDir, 'contact-sheet-im-story-deck.png');
  const storyRes = await composeContactSheetPng({
    cells: im01Pngs.map((pngPath) => ({ pngPath })),
    outFile: sheetStoryPath,
    columns: 3,
    cellWidth: 960,
    cellHeight: 540,
    gapPx: 20,
  });

  // 2) Contact Sheet 2: Posture & Edge Matrix
  const matrixCells: Array<{ pngPath: string }> = [];
  if (isV25) {
    const matrixTargets: Array<[string, string[]]> = [
      ['IM-LIVE-02', ['summary', 'hqOccupancy', 'hqCostCompare']],
      ['IM-LIVE-03', ['cover', 'summary', 'devParcel']],
      ['IM-LIVE-04', ['summary', 'location', 'hotelOps']],
      ['IM-LIVE-05', ['summary', 'rentRoll', 'tradingValueAdd']],
      ['IM-LIVE-06', ['summary', 'rentRoll', 'yieldFormula']],
      ['IM-LIVE-07', ['cover', 'summary', 'rentRoll']],
    ];
    for (const [cid, keys] of matrixTargets) {
      const pngs = listSlidePngs(path.join(rendersRoot, cid), 'pptx-s');
      const rec = recByVariant.get(cid);
      for (let i = 0; i < keys.length; i++) {
        const idx = findSlideIndex(rec, keys[i], i);
        if (pngs[idx]) matrixCells.push({ pngPath: pngs[idx] });
      }
    }
  } else {
    for (const cid of ['IM-LIVE-02', 'IM-LIVE-03', 'IM-LIVE-04', 'IM-LIVE-05', 'IM-LIVE-06', 'IM-LIVE-07']) {
      const pngs = listSlidePngs(path.join(rendersRoot, cid), 'pptx-s');
      if (pngs[0]) matrixCells.push({ pngPath: pngs[0] });
      if (pngs[1]) matrixCells.push({ pngPath: pngs[1] });
      if ((cid === 'IM-LIVE-05' || cid === 'IM-LIVE-07') && pngs[pngs.length - 2]) {
        matrixCells.push({ pngPath: pngs[pngs.length - 2] });
      }
    }
  }
  const sheetMatrixPath = path.join(packDir, 'contact-sheet-im-posture-matrix.png');
  const matrixRes = await composeContactSheetPng({
    cells: matrixCells,
    outFile: sheetMatrixPath,
    columns: 3,
    cellWidth: 960,
    cellHeight: 540,
    gapPx: 20,
  });

  // 3) Contact Sheet 3: Dual-Channel Parity (PPTX COM left vs Vector PDF right)
  const parityCells: Array<{ pngPath: string }> = [];
  if (isV25) {
    const v25Pairs: Array<[string, string, number]> = [
      ['IM-LIVE-01', 'rentRoll', 5],
      ['IM-LIVE-02', 'hqOccupancy', 5],
      ['IM-LIVE-02', 'hqCostCompare', 6],
      ['IM-LIVE-03', 'devParcel', 5],
      ['IM-LIVE-04', 'hotelOps', 5],
      ['IM-LIVE-05', 'tradingValueAdd', 6],
      ['IM-LIVE-06', 'yieldFormula', 6],
      ['IM-LIVE-07', 'rentRoll', 5],
      ['IM-LIVE-08', 'rentRoll_1', 6],
      ['IM-LIVE-08__heritage_comfort', 'rentRoll_1', 6],
      ['IM-LIVE-01', 'yieldFormula', 6],
    ];
    for (const [vk, dataKey, fallbackIdx] of v25Pairs) {
      const rec = recByVariant.get(vk);
      const sIdx = findSlideIndex(rec, dataKey, fallbackIdx);
      const pptxPngs = listSlidePngs(path.join(rendersRoot, vk), 'pptx-s');
      const pdfPngs = listSlidePngs(path.join(rendersRoot, vk), 'pdf-s');
      const p = pptxPngs[sIdx] ?? pptxPngs[1] ?? pptxPngs[0];
      const h = pdfPngs[sIdx] ?? pdfPngs[1] ?? pdfPngs[0];
      if (p && h) {
        parityCells.push({ pngPath: p }, { pngPath: h });
      }
    }
  } else {
    const parityPairs: Array<[string, number]> = [
      ['IM-LIVE-02', 0], // heritage_comfort serif cover
      ['IM-LIVE-02', 1], // heritage_comfort serif summary
      ['IM-LIVE-06', 1], // sovereign_dark_prestige dark summary
      ['IM-LIVE-08__swiss_minimal_modern', 1], // swiss minimal hairline summary
      ['IM-LIVE-08__editorial_monograph', 0], // editorial monograph cover
      ['IM-LIVE-04', 1], // editorial monograph operating summary
      ['IM-LIVE-05', 5], // deal_sheet_compact A26 market comps
      ['IM-LIVE-08', 5], // 18-row rent roll page 1
      ['IM-LIVE-08', 6], // 18-row rent roll page 2
      ['IM-LIVE-01', 6], // yield formula & sensitivity
    ];
    for (const [vk, sIdx] of parityPairs) {
      const pptxPngs = listSlidePngs(path.join(rendersRoot, vk), 'pptx-s');
      const pdfPngs = listSlidePngs(path.join(rendersRoot, vk), 'pdf-s');
      const p = pptxPngs[sIdx] ?? pptxPngs[1] ?? pptxPngs[0];
      const h = pdfPngs[sIdx] ?? pdfPngs[1] ?? pdfPngs[0];
      if (p && h) {
        parityCells.push({ pngPath: p }, { pngPath: h });
      }
    }
  }
  const sheetParityPath = path.join(packDir, 'contact-sheet-im-dual-parity.png');
  const parityRes = await composeContactSheetPng({
    cells: parityCells,
    outFile: sheetParityPath,
    columns: 2,
    cellWidth: 960,
    cellHeight: 540,
    gapPx: 20,
  });

  // 4) Evidence Bundle, Prompts & Manifest
  const bundleMd = buildImV2EvidenceBundleMarkdown({
    evaluatedBuild,
    layoutProfile,
    cases: dataset.cases,
    l0Report,
  });
  const bundlePath = path.join(packDir, 'im-evidence-bundle.md');
  fs.writeFileSync(bundlePath, bundleMd, 'utf8');

  const writtenFiles: Array<{ where: string; absPath: string; text: string }> = [
    { where: 'im-evidence-bundle.md', absPath: bundlePath, text: bundleMd },
  ];

  for (const provider of FRONTIER_PROVIDERS) {
    const pText = buildImV2ProviderPrompt(provider, evaluatedBuild, layoutProfile);
    const pPath = path.join(promptsDir, `${provider}.md`);
    fs.writeFileSync(pPath, pText, 'utf8');
    writtenFiles.push({ where: `prompts/${provider}.md`, absPath: pPath, text: pText });
  }

  const manifest = {
    schemaVersion: 'cre-im-v2-council-pack/1.0',
    layoutProfile,
    evaluatedBuild,
    generatedAt: new Date().toISOString(),
    caseIds: dataset.cases.map((c) => c.caseId),
    contactSheets: [
      { file: 'contact-sheet-im-story-deck.png', cellCount: storyRes.cellCount, cellWidth: 960, cellHeight: 540 },
      { file: 'contact-sheet-im-posture-matrix.png', cellCount: matrixRes.cellCount, cellWidth: 960, cellHeight: 540 },
      { file: 'contact-sheet-im-dual-parity.png', cellCount: parityRes.cellCount, cellWidth: 960, cellHeight: 540 },
    ],
    l0Summary: l0Report ? { p0Count: l0Report.p0Count, p1Count: l0Report.p1Count } : null,
    l2Summary: dualReport
      ? { pptxEngine: dualReport.pptxEngine, p0DefectCount: dualReport.p0DefectCount, p1FindingCount: dualReport.p1FindingCount }
      : null,
  };
  const manifestText = JSON.stringify(manifest, null, 2);
  const manifestPath = path.join(packDir, 'pack-manifest.json');
  fs.writeFileSync(manifestPath, manifestText, 'utf8');
  writtenFiles.push({ where: 'pack-manifest.json', absPath: manifestPath, text: manifestText });

  // 5) Mandatory CC-05 Final Egress Gate
  const egressAudit = runFinalPackEgressAudit({
    rootDir,
    packDir,
    writtenFiles,
    extraNeedles: isV25
      ? [...KNOWN_REAL_GOLDEN_NEEDLES, ...Object.values(R12_PRIVATE_MEMO_CANARY)]
      : KNOWN_REAL_GOLDEN_NEEDLES,
  });
  if (!egressAudit.passed) {
    for (const h of egressAudit.hits) {
      console.error(`  [EGRESS_HIT] (${h.kind}) ${h.where}: ${h.sample}`);
    }
    throw new Error(`CC-05 Final Egress Audit FAILED (${egressAudit.hits.length} hits)`);
  }

  console.log(`✅ IM-${isV25 ? 'V25' : 'V2'} Smart Council Pack 생성 및 EGRESS_AUDIT PASS (0 hits)!`);
  console.log(`  - Pack Dir: ${packDir}`);
  console.log(`  - Story Sheet: ${storyRes.cellCount} cells (960x540)`);
  console.log(`  - Matrix Sheet: ${matrixRes.cellCount} cells (960x540)`);
  console.log(`  - Parity Sheet: ${parityRes.cellCount} cells (960x540)`);
}

main().catch((err) => {
  console.error('❌ im-v2-smart-council-pack failed:', err);
  process.exit(1);
});
