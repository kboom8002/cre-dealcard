/**
 * @file scripts/qa/live-v2-smart-council-ingest.ts
 * @description Live Pipeline v2 Smart Frontier Council(<=12종) 응답 수거 및 3-Tier 합의 리포트 컴파일러 (`npm run qa:live-v2:council-ingest`).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import * as dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import { FRONTIER_PROVIDERS, type FrontierProvider } from "@/lib/qa/frontier-council/vocab";
import {
  buildLive14GroundingCatalog,
  compileLive14CouncilReport,
  renderLive14CouncilMarkdown,
} from "@/lib/qa/live-14-council";
import { LIVE_V2_GEN2_SHOWCASE_DATASET } from "@/lib/qa/live-v2-gen2-snapshot";
import { selectSmartCouncilSubset } from "@/lib/qa/live-pipeline-v2-linter";

function loadInboxReplies(inboxDir: string): Partial<Record<FrontierProvider, string>> {
  const out: Partial<Record<FrontierProvider, string>> = {};
  const aliases: Record<FrontierProvider, string[]> = {
    claude: ["claude"],
    chatgpt: ["chatgpt", "openai"],
    gemini: ["gemini"],
  };
  for (const prov of FRONTIER_PROVIDERS) {
    for (const stem of aliases[prov]) {
      let found = false;
      for (const ext of ["json", "md", "txt"]) {
        const cand = path.join(inboxDir, `${stem}.${ext}`);
        if (fs.existsSync(cand)) {
          out[prov] = fs.readFileSync(cand, "utf8");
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
  const councilDir = path.join(cwd, ".data", "qa-council");
  const inboxDir = path.join(councilDir, "live-v2-inbox");
  const manifestPath = path.join(councilDir, "live-v2-pack", "pack-manifest.json");
  fs.mkdirSync(inboxDir, { recursive: true });

  let evaluatedBuild = "cre-live-v2-latest";
  let selectedIds: string[] | null = null;
  if (fs.existsSync(manifestPath)) {
    try {
      const mf = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
        evaluatedBuild?: string;
        selectedCaseIds?: string[];
      };
      if (mf.evaluatedBuild) evaluatedBuild = mf.evaluatedBuild;
      if (Array.isArray(mf.selectedCaseIds) && mf.selectedCaseIds.length > 0) {
        selectedIds = mf.selectedCaseIds;
      }
    } catch {
      // ignore
    }
  }

  const rawReplies = loadInboxReplies(inboxDir);
  const loadedProviders = Object.keys(rawReplies);
  if (loadedProviders.length === 0) {
    console.error(
      `수거된 응답이 없습니다. .data/qa-council/live-v2-inbox/{claude,chatgpt,gemini}.json 에 응답을 저장한 뒤 실행하세요.`,
    );
    process.exit(1);
  }

  const effectiveIds = new Set(
    selectedIds ?? selectSmartCouncilSubset(LIVE_V2_GEN2_SHOWCASE_DATASET, { maxCases: 12 }).selectedAllIds,
  );
  const filteredDataset = {
    ...LIVE_V2_GEN2_SHOWCASE_DATASET,
    newsletterCases: LIVE_V2_GEN2_SHOWCASE_DATASET.newsletterCases.filter((n) => effectiveIds.has(n.id)),
    dealCardCases: LIVE_V2_GEN2_SHOWCASE_DATASET.dealCardCases.filter((d) => effectiveIds.has(d.id)),
  };

  const catalog = buildLive14GroundingCatalog(
    filteredDataset,
    LIVE_V2_GEN2_SHOWCASE_DATASET.dealCardCases,
  );
  const report = compileLive14CouncilReport({
    rawReplies,
    catalog,
    evaluatedBuild,
    builderProvider: "gemini",
  });

  const reportJsonPath = path.join(councilDir, "live-v2-council-latest.json");
  const reportMdPath = path.join(councilDir, "LIVE_V2_COUNCIL_REPORT.md");
  fs.writeFileSync(reportJsonPath, JSON.stringify(report, null, 2), "utf8");
  fs.writeFileSync(reportMdPath, renderLive14CouncilMarkdown(report), "utf8");

  console.log(`✅ Live-v2 Smart Council 합의 리포트 완료!`);
  console.log(`  - 정족수 평균: ${report.overallQuorumMean ?? "N/A"} / 5.00`);
  console.log(
    `  - Tier A=${report.tierAActions.length}건 · Tier B=${report.tierBActions.length}건 · Tier C=${report.tierCHumanChoices.length}건`,
  );
}

main().catch((err) => {
  console.error("live-v2-smart-council-ingest 실패:", err);
  process.exit(1);
});
