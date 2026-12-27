/**
 * scripts/qa/flywheel-evolution-digest.mts
 *
 * Reads PII-scrubbed `public.ai_revision_diffs` rows (excluding disposable `@credeal.test` QA profiles)
 * and outputs `.data/flywheel/digest-latest.json` + `.data/flywheel/digest-latest.md`.
 *
 * Usage:
 *   npm run qa:flywheel:digest
 */

import * as fs from "node:fs";
import * as path from "node:path";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import {
  analyzeFlywheelEvolution,
  formatFlywheelDigestMarkdown,
  type FlywheelDiffRecord,
} from "../../src/domain/editorial/flywheel-analyzer";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

async function main(): Promise<void> {
  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!sbUrl || !sbKey) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    process.exit(1);
  }

  const sb = createClient(sbUrl, sbKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Identify any disposable test profile IDs via profiles table (never listUsers per GoTrue safety rule)
  const { data: testProfiles } = await sb
    .from("profiles")
    .select("id, email")
    .ilike("email", "%@credeal.test");
  const excludedIds = new Set(
    (testProfiles ?? [])
      .map((p: { id?: string }) => String(p.id ?? "").trim())
      .filter(Boolean),
  );

  const { data: rows, error } = await sb
    .from("ai_revision_diffs")
    .select("*")
    .order("updated_at", { ascending: false })
    .limit(2000);

  if (error) {
    console.error(`[qa:flywheel:digest] Failed to query ai_revision_diffs: ${error.message}`);
    process.exit(1);
  }

  const realRecords = ((rows ?? []) as FlywheelDiffRecord[]).filter(
    (r) => !excludedIds.has(r.broker_user_id),
  );

  const digest = analyzeFlywheelEvolution(realRecords);
  const md = formatFlywheelDigestMarkdown(digest);

  const outDir = path.resolve(process.cwd(), ".data/flywheel");
  fs.mkdirSync(outDir, { recursive: true });
  const jsonPath = path.join(outDir, "digest-latest.json");
  const mdPath = path.join(outDir, "digest-latest.md");
  fs.writeFileSync(jsonPath, JSON.stringify(digest, null, 2), "utf8");
  fs.writeFileSync(mdPath, md, "utf8");

  console.log(
    `[qa:flywheel:digest] PASS — records=${digest.totalRecords} below80=${digest.calibration.belowThresholdTotal} precision=${digest.calibration.belowThresholdPrecisionPct}% candidates=${digest.goldenPromotionCandidates.length}`,
  );
  console.log(`  JSON: ${path.relative(process.cwd(), jsonPath)}`);
  console.log(`  MD:   ${path.relative(process.cwd(), mdPath)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
