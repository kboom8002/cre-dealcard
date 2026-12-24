/**
 * scripts/qa/trends-live-audit.mts
 *
 * Live Supabase audit & one-time sigungu_code backfill for Market Trends v2.0.
 * Usage:
 *   npx tsx --env-file=.env.local scripts/qa/trends-live-audit.mts --backfill-sigungu
 *   npm run qa:trends:live-audit
 */

import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { buildCompactRegionalFactSheet, buildLiveTrendAnalyses } from "@/domain/trends/analysis-engine";
import { composePbKakaoBrief, composeTrendV115Card } from "@/domain/trends/asset-composer";
import { resolveTxSigunguCode } from "@/domain/trends/tx-ledger";
import { loadUnifiedRegionalMarketSnapshot } from "@/domain/trends/unified-market-snapshot";

function loadEnvLocal(): void {
  if (!fs.existsSync(".env.local")) return;
  for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
    }
  }
}

const REGIONS = ["gbd", "seongsu", "mapo", "cbd", "ybd", "songpa", "bundang", "seoul_all"] as const;

async function runBackfill(sb: ReturnType<typeof createClient>) {
  const { data: nullRows, error } = await sb
    .from("external_transactions")
    .select("id, district, sigungu_code, building_type, raw_data")
    .is("sigungu_code", null)
    .limit(2000);

  if (error) {
    console.error("Failed to fetch sigungu_code IS NULL rows:", error.message);
    process.exit(1);
  }
  const rows = (nullRows ?? []) as Array<{
    id: string;
    district: string | null;
    sigungu_code: string | null;
    building_type: string | null;
    raw_data: Record<string, unknown> | null;
  }>;
  console.log(`[backfill] Found ${rows.length} rows with sigungu_code IS NULL`);

  let updated = 0;
  let skipped = 0;
  let errors = 0;

  for (const row of rows) {
    const sigunguCode = resolveTxSigunguCode(row);
    const rawBt =
      typeof row.raw_data?.buildingType === "string" && row.raw_data.buildingType.trim()
        ? row.raw_data.buildingType.trim()
        : null;
    if (!sigunguCode) {
      skipped += 1;
      continue;
    }
    const patch: Record<string, unknown> = { sigungu_code: sigunguCode };
    if (!row.building_type && rawBt) patch.building_type = rawBt;
    const { error: upErr } = await sb
      .from("external_transactions")
      .update(patch)
      .eq("id", row.id);
    if (upErr) {
      errors += 1;
      console.error(`  update error for ${row.id}: ${upErr.message}`);
      if (errors >= 5) {
        console.error("[backfill] Aborting after 5 update errors");
        process.exit(1);
      }
    } else {
      updated += 1;
    }
  }

  const { count: remaining } = await sb
    .from("external_transactions")
    .select("id", { count: "exact", head: true })
    .is("sigungu_code", null);

  console.log(`[backfill] updated=${updated}, skipped=${skipped}, errors=${errors}, remainingNull=${remaining ?? "unknown"}`);
  process.exit(errors === 0 ? 0 : 1);
}

async function runAudit(sb: ReturnType<typeof createClient>) {
  const since120d = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10);
  const { count: null120d } = await sb
    .from("external_transactions")
    .select("id", { count: "exact", head: true })
    .gte("transaction_date", since120d)
    .is("sigungu_code", null);

  let allPass = true;
  if ((null120d ?? 0) > 0) {
    console.log(`[FAIL] external_transactions(120d) sigungu_code IS NULL = ${null120d}`);
    allPass = false;
  } else {
    console.log(`[PASS] external_transactions(120d) sigungu_code IS NULL = 0`);
  }

  console.log("\n=== qa:trends:live-audit (8 Regions · settled_30d) ===");
  for (const region of REGIONS) {
    const snap = await loadUnifiedRegionalMarketSnapshot(sb, region);
    const details = buildLiveTrendAnalyses({
      regionKey: region,
      windowMode: "settled_30d",
      asOfIso: snap.asOfIso,
      transactionsOverride: snap.hasLiveTx ? snap.transactions : undefined,
      delayedUpstream: snap.delayed && !snap.hasLiveTx,
      macroRows: snap.macroRows,
      rentalRows: snap.rentalRows,
      seoulRentalRows: snap.seoulRentalRows,
      ronePoints: snap.ronePoints,
      storyCount: snap.storyCount,
      syntheticFallbackAllowed: false,
    });
    const sheet = buildCompactRegionalFactSheet(details);
    const brief = composePbKakaoBrief(sheet.regionLabel, details);

    const readyCount = details.filter((d) => d.availabilityState === "ready").length;
    const rateReady = details.find((d) => d.topicKey === "bok_rates")?.availabilityState === "ready";
    const vacReady = details.find((d) => d.topicKey === "vacancy_compare")?.availabilityState === "ready";
    const badDecimalEok = details.some((d) => /0\.\d+억/.test(`${d.headline} ${d.subHeadline} ${d.kpis.map((k) => k.value).join(" ")}`));
    const v115Ok = details
      .filter((d) => d.availabilityState === "ready")
      .every((d) => {
        const c = composeTrendV115Card(d);
        return (c.v115?.kpiItems.length ?? 0) >= 2 && (c.v115?.headlineChunks.length ?? 0) >= 1;
      });
    const briefOk = brief.length >= 50 && !/010-\d{4}-\d{4}/.test(brief);

    const pass = rateReady && vacReady && !badDecimalEok && v115Ok && briefOk;
    if (!pass) allPass = false;

    const statusLine = details
      .map((d) => `${d.topicKey.split("_")[0]}=${d.availabilityState}(${d.kpis[0]?.value ?? ""})`)
      .join(" | ");
    console.log(
      `[${pass ? "PASS" : "FAIL"}] ${region.padEnd(9)} ready=${readyCount}/4 news=${snap.relatedNews.length} sig=${snap.signals.length} :: ${statusLine}`,
    );
    if (!pass) {
      console.log(`       rateReady=${rateReady} vacReady=${vacReady} badDecimalEok=${badDecimalEok} v115Ok=${v115Ok} briefOk=${briefOk}`);
    }
  }
  console.log("");
  process.exit(allPass ? 0 : 1);
}

async function main() {
  loadEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    process.exit(1);
  }
  const sb = createClient(url, key);
  if (process.argv.includes("--backfill-sigungu")) {
    await runBackfill(sb);
  } else {
    await runAudit(sb);
  }
}

main().catch((err) => {
  console.error("trends-live-audit crashed:", err);
  process.exit(1);
});
