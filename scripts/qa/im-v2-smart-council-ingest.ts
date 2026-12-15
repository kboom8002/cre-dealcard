/**
 * @file scripts/qa/im-v2-smart-council-ingest.ts
 * @description Layer 3 (L3) 3사 위원회 응답 수거 및 3-Tier 합의 리포트 컴파일러 (`npm run qa:im-v2:council-ingest`).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import { FRONTIER_PROVIDERS, type FrontierProvider } from '@/lib/qa/frontier-council/vocab';
import {
  buildImV2GroundingCatalog,
  compileImV2CouncilReport,
  renderImV2CouncilMarkdown,
} from '@/lib/qa/im-v2-council';
import type { ImV2ShowcaseDataset } from './generate-im-v2-holdout-showcase';

function loadInboxReplies(inboxDir: string): Partial<Record<FrontierProvider, string>> {
  const out: Partial<Record<FrontierProvider, string>> = {};
  const aliases: Record<FrontierProvider, string[]> = {
    claude: ['claude'],
    chatgpt: ['chatgpt', 'openai'],
    gemini: ['gemini'],
  };
  for (const prov of FRONTIER_PROVIDERS) {
    for (const stem of aliases[prov]) {
      let found = false;
      for (const ext of ['json', 'md', 'txt']) {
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
  const councilDir = path.join(cwd, '.data', 'qa-council');
  const inboxDir = path.join(councilDir, 'im-v2-inbox');
  const manifestPath = path.join(councilDir, 'im-v2-pack', 'pack-manifest.json');
  const datasetPath = path.join(cwd, '.data', 'qa-im-v2', 'im-v2-dataset.json');
  fs.mkdirSync(inboxDir, { recursive: true });

  if (!fs.existsSync(datasetPath)) {
    throw new Error(`${datasetPath} 없음 — 먼저 npm run qa:im-v2:generate 실행 필요`);
  }

  let evaluatedBuild = 'cre-im-v2-latest';
  if (fs.existsSync(manifestPath)) {
    try {
      const mf = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { evaluatedBuild?: string };
      if (mf.evaluatedBuild) evaluatedBuild = mf.evaluatedBuild;
    } catch {
      // ignore
    }
  }

  const rawReplies = loadInboxReplies(inboxDir);
  if (Object.keys(rawReplies).length === 0) {
    console.error(
      `수거된 응답이 없습니다. .data/qa-council/im-v2-inbox/{claude,chatgpt,gemini}.json 에 응답을 저장한 뒤 실행하세요.`,
    );
    process.exit(1);
  }

  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as ImV2ShowcaseDataset;
  const catalog = buildImV2GroundingCatalog(dataset.cases);
  const report = compileImV2CouncilReport({
    rawReplies,
    catalog,
    evaluatedBuild,
    builderProvider: 'gemini',
  });

  const outJson = path.join(councilDir, 'im-v2-council-latest.json');
  const outMd = path.join(councilDir, 'IM_V2_COUNCIL_REPORT.md');
  fs.writeFileSync(outJson, JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(outMd, renderImV2CouncilMarkdown(report), 'utf8');

  console.log(`✅ IM-V2 Smart Council 합의 리포트 완료!`);
  console.log(`  - 정족수 평균: ${report.overallQuorumMean ?? 'N/A'} / 5.00`);
  console.log(
    `  - Tier A=${report.tierAActions.length}건 · Tier B=${report.tierBActions.length}건 · Tier C=${report.tierCHumanChoices.length}건`,
  );
}

main().catch((err) => {
  console.error('❌ im-v2-smart-council-ingest failed:', err);
  process.exit(1);
});
