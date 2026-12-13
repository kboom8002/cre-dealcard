/**
 * @file scripts/qa/live-14-council-ingest.ts
 * @description 실파이프라인 14종 × 3대 프론티어 LLM 감사 응답 수거 및 3-Tier 합의 컴파일러
 *   (`npm run qa:live14:council-ingest`).
 *
 * 입력 경로: `.data/qa-council/live-14-inbox/{claude,chatgpt,gemini}.{json,md,txt}`
 *   또는 `--claude=... --chatgpt=... --gemini=...` (`--builder=gemini` 기본값, Rule 81 준수)
 * 출력 경로:
 *   - `.data/qa-council/LIVE_14_COUNCIL_REPORT.md`
 *   - `.data/qa-council/live-14-council-latest.json`
 */

import * as fs from "node:fs";
import * as path from "node:path";
import * as dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });
if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL =
    "https://offline-council-ingest.supabase.co";
}
if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "offline-council-ingest-anon-key";
}

import {
  FRONTIER_PROVIDERS,
  type FrontierProvider,
} from "../../src/lib/qa/frontier-council/vocab";
import {
  buildLive14GroundingCatalog,
  compileLive14CouncilReport,
  renderLive14CouncilMarkdown,
} from "../../src/lib/qa/live-14-council";
import { LIVE_14CASE_SHOWCASE_DATASET } from "../../src/lib/qa/live-14case-showcase-snapshot";

interface IngestCliArgs {
  builder: FrontierProvider | "none";
  paths: Partial<Record<FrontierProvider, string>>;
}

function parseArgs(argv: string[]): IngestCliArgs {
  let builder: FrontierProvider | "none" = "gemini";
  const paths: Partial<Record<FrontierProvider, string>> = {};
  for (const a of argv) {
    if (a.startsWith("--builder=")) {
      const b = a.slice("--builder=".length).trim().toLowerCase();
      if (b === "claude" || b === "chatgpt" || b === "gemini") builder = b;
      else if (b === "openai") builder = "chatgpt";
      else if (b === "none") builder = "none";
    } else if (a.startsWith("--claude=")) {
      paths.claude = a.slice("--claude=".length).trim();
    } else if (a.startsWith("--chatgpt=") || a.startsWith("--openai=")) {
      paths.chatgpt = a.slice(a.indexOf("=") + 1).trim();
    } else if (a.startsWith("--gemini=")) {
      paths.gemini = a.slice("--gemini=".length).trim();
    }
  }
  return { builder, paths };
}

function loadInboxReplies(
  inboxDir: string,
  explicitPaths: Partial<Record<FrontierProvider, string>>,
  cwd: string,
): Partial<Record<FrontierProvider, string>> {
  const out: Partial<Record<FrontierProvider, string>> = {};
  const aliases: Record<FrontierProvider, string[]> = {
    claude: ["claude"],
    chatgpt: ["chatgpt", "openai"],
    gemini: ["gemini"],
  };
  const exts = ["json", "md", "txt"];

  for (const prov of FRONTIER_PROVIDERS) {
    const exp = explicitPaths[prov];
    if (exp) {
      const abs = path.resolve(cwd, exp);
      if (fs.existsSync(abs)) {
        out[prov] = fs.readFileSync(abs, "utf8");
        continue;
      }
    }
    for (const stem of aliases[prov]) {
      let found = false;
      for (const ext of exts) {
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
  const args = parseArgs(process.argv.slice(2));
  const councilDir = path.join(cwd, ".data", "qa-council");
  const inboxDir = path.join(councilDir, "live-14-inbox");
  const manifestPath = path.join(
    councilDir,
    "live-14-pack",
    "pack-manifest.json",
  );
  fs.mkdirSync(inboxDir, { recursive: true });

  let evaluatedBuild = "cre-live14-latest";
  if (fs.existsSync(manifestPath)) {
    try {
      const mf = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
        evaluatedBuild?: string;
      };
      if (mf.evaluatedBuild) evaluatedBuild = mf.evaluatedBuild;
    } catch {
      // ignore
    }
  }

  const rawReplies = loadInboxReplies(inboxDir, args.paths, cwd);
  const loadedProviders = Object.keys(rawReplies);
  if (loadedProviders.length === 0) {
    console.error(
      `수거된 응답이 없습니다. .data/qa-council/live-14-inbox/{claude,chatgpt,gemini}.json 에 응답을 저장한 뒤 실행하세요.`,
    );
    process.exit(1);
  }

  const catalog = buildLive14GroundingCatalog(LIVE_14CASE_SHOWCASE_DATASET);
  const report = compileLive14CouncilReport({
    rawReplies,
    catalog,
    evaluatedBuild,
    builderProvider: args.builder,
  });

  const reportJsonPath = path.join(councilDir, "live-14-council-latest.json");
  const reportMdPath = path.join(councilDir, "LIVE_14_COUNCIL_REPORT.md");
  fs.writeFileSync(reportJsonPath, JSON.stringify(report, null, 2), "utf8");
  fs.writeFileSync(reportMdPath, renderLive14CouncilMarkdown(report), "utf8");

  console.log(`✅ Live-14 위원회 합의 리포트 생성 완료!`);
  console.log(`  - 수신 응답: ${loadedProviders.join(", ")}`);
  console.log(`  - 정족수 평균: ${report.overallQuorumMean ?? "N/A"} / 5.00`);
  console.log(
    `  - 액션 분류: Tier A(P0)=${report.tierAActions.length}건, Tier B(P1)=${report.tierBActions.length}건, Tier C(기획선택)=${report.tierCHumanChoices.length}건`,
  );
  console.log(`  - 리포트 경로: ${reportMdPath}`);
}

main().catch((err) => {
  console.error("live-14-council-ingest 실패:", err);
  process.exit(1);
});
