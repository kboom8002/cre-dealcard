/**
 * @file scripts/qa/run-im-v2-l0.ts
 * @description Layer 0 IM Co-Evolution Deterministic Linter CLI (`npm run qa:im-v2:l0`).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  lintImV2Dataset,
  renderImV2L0Markdown,
  type ImV2CaseInputForL0,
} from '@/lib/qa/im-coevolution-l0-linter';
import {
  IM_V2_COLD_HOLDOUT_SEEDS,
  R12_PRIVATE_MEMO_CANARY,
} from '@/lib/qa/im-v2-cold-holdout-seeds';
import type { ImV2ShowcaseDataset } from './generate-im-v2-holdout-showcase';

async function main(): Promise<void> {
  const isV25 = process.argv.includes('--v25') || process.argv.includes('--profile=v2.5');
  const rootDir = process.cwd();
  const baseDir = path.join(rootDir, '.data', isV25 ? 'qa-im-v25' : 'qa-im-v2');
  const datasetPath = path.join(baseDir, 'im-v2-dataset.json');
  if (!fs.existsSync(datasetPath)) {
    throw new Error(`${datasetPath} 없음 — 먼저 npm run qa:im-v2:generate 실행 필요`);
  }

  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as ImV2ShowcaseDataset;
  const seedById = new Map(IM_V2_COLD_HOLDOUT_SEEDS.map((s) => [s.caseId, s]));

  const allRecords = [...dataset.cases, ...dataset.editionVariants];
  const inputs: ImV2CaseInputForL0[] = allRecords.map((rec) => {
    const pptxAbs = path.resolve(rootDir, rec.pptxPath);
    const htmlAbs = path.resolve(rootDir, rec.htmlPath);
    const seed = seedById.get(rec.caseId);
    return {
      caseId: rec.caseId,
      variantKey: rec.variantKey,
      layoutProfile: dataset.layoutProfile ?? (isV25 ? 'v2.5' : 'v2.0'),
      posture: rec.posture,
      editorialEdition: rec.editorialEdition,
      pptxBuffer: fs.readFileSync(pptxAbs),
      htmlText: fs.readFileSync(htmlAbs, 'utf8'),
      pptxSlideCount: rec.pptxSlideCount,
      htmlSlideCount: rec.htmlSlideCount,
      expectedFacts: rec.expectedFacts,
      blindRawBuildingName: seed?.isBlind ? seed.buildingMeta.name : undefined,
      ...(isV25 && rec.caseId === 'IM-LIVE-02' ? { privateBrokerMemo: R12_PRIVATE_MEMO_CANARY } : {}),
      channelCopySamples: rec.channelCopySamples,
    };
  });

  const report = await lintImV2Dataset(inputs);
  const outJson = path.join(baseDir, 'IM_V2_L0_REPORT.json');
  const outMd = path.join(baseDir, 'IM_V2_L0_REPORT.md');
  fs.writeFileSync(outJson, JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(outMd, renderImV2L0Markdown(report), 'utf8');

  console.log(`✅ IM-${isV25 ? 'V25' : 'V2'} L0 Audit 완료: cases=${report.totalCases}, P0=${report.p0Count}, P1=${report.p1Count}`);
  if (report.p1Count > 0) {
    for (const c of report.cases) {
      for (const f of c.findings.filter((x) => x.severity === 'P1')) {
        console.warn(`  [P1] [${f.ruleId}] ${f.caseId}: ${f.message}`);
      }
    }
  }
  if (!report.passed) {
    for (const c of report.cases) {
      for (const f of c.findings.filter((x) => x.severity === 'P0')) {
        console.error(`  [P0] [${f.ruleId}] ${f.caseId}: ${f.message}`);
      }
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('❌ run-im-v2-l0 failed:', err);
  process.exit(1);
});
