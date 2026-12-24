/**
 * scripts/qa/market-freshness-gate.mts
 *
 * Read-only live Supabase gate verifying market trends & newsletter v11.5 health (5 checks).
 * Usage: npm run qa:market:freshness
 */

import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { evaluateMarketFreshness } from "@/domain/qa/market-freshness-evaluator";

function loadEnvLocal(): void {
  if (!fs.existsSync(".env.local")) return;
  for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
    }
  }
}

async function main() {
  loadEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    process.exit(1);
  }
  const sb = createClient(url, serviceKey);
  const now = new Date();
  const nowIso = now.toISOString();
  const since72hIso = new Date(now.getTime() - 72 * 3_600_000).toISOString();
  const since30dDate = new Date(now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
  const since7dIso = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const since48hIso = new Date(now.getTime() - 48 * 3_600_000).toISOString();

  const [
    news72hRes,
    recentNews30Res,
    latestTxRes,
    tx30dRes,
    nullSigunguRes,
    macroRes,
    roneRes,
    rentalsRes,
    ensemblesRes,
    healthRes,
  ] = await Promise.all([
    sb.from("external_news").select("id", { count: "exact", head: true }).gte("published_at", since72hIso),
    sb.from("external_news").select("title, summary, topic, url").order("published_at", { ascending: false }).limit(30),
    sb.from("external_transactions").select("transaction_date").order("transaction_date", { ascending: false }).limit(1),
    sb.from("external_transactions").select("id, cdeal_type, share_dealing_type").gte("transaction_date", since30dDate).limit(1000),
    sb.from("external_transactions").select("id", { count: "exact", head: true }).gte("transaction_date", since30dDate).is("sigungu_code", null),
    sb
      .from("market_macro_series")
      .select("series_code, region_key, period_type, period_label, value, fetched_at")
      .in("series_code", ["BOK_BASE_RATE", "BOK_CORP_LOAN_NEW", "BOK_KTB_3Y", "BOK_KTB_3Y_DAILY"])
      .order("period_label", { ascending: false })
      .limit(200),
    sb
      .from("market_macro_series")
      .select("series_code, region_key, period_label, value")
      .eq("provider", "reb_rone")
      .order("period_label", { ascending: false })
      .limit(50),
    sb.from("rental_market_data").select("id, region, source").order("updated_at", { ascending: false }).limit(50),
    sb.from("newsletter_master_ensembles").select("cadence, region_key, quality_status, grounding_context").gte("created_at", since7dIso),
    sb.from("collector_health_logs").select("collector_name, status, ran_at").gte("ran_at", since48hIso).order("ran_at", { ascending: false }).limit(100),
  ]);

  const validWholeTx30d = (tx30dRes.data ?? []).filter(
    (r) => r.cdeal_type !== "O" && r.share_dealing_type !== "지분",
  ).length;
  const nullSigunguCount = nullSigunguRes.count ?? 0;
  const roneRowCount = (roneRes.data ?? []).length;
  const latestRoneQuarter = (roneRes.data?.[0]?.period_label as string | undefined) ?? "없음";

  const report = evaluateMarketFreshness({
    nowIso,
    news72hCount: news72hRes.count ?? 0,
    recentNews30: recentNews30Res.data ?? [],
    latestTxDate: (latestTxRes.data?.[0]?.transaction_date as string | undefined) ?? null,
    recent30dValidWholeTxCount: validWholeTx30d,
    macroRows: macroRes.data ?? [],
    recentRentals50: rentalsRes.data ?? [],
    recentEnsembles7d: ensemblesRes.data ?? [],
    recentHealthLogs48h: healthRes.data ?? [],
  });

  console.log(`\n=== qa:market:freshness (${report.passedCount}/${report.totalChecks} PASS) ===`);
  for (const check of report.checks) {
    const tag = check.pass ? "PASS" : "FAIL";
    console.log(`[${tag}] ${check.id}: ${check.summary}`);
    if (check.details && check.details.length > 0) {
      for (const d of check.details) {
        console.log(`       - ${d}`);
      }
    }
  }
  console.log(`[${nullSigunguCount === 0 ? "PASS" : "WARN"}] EXTRA_SIGUNGU_BACKFILL: 최근30일 sigungu_code IS NULL = ${nullSigunguCount}건`);
  console.log(`[${roneRowCount > 0 ? "PASS" : "FAIL"}] EXTRA_RONE_SSOT: market_macro_series(reb_rone) = ${roneRowCount}건 (최신 ${latestRoneQuarter})`);
  console.log("");

  process.exit(report.overallPass && roneRowCount > 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("qa:market:freshness crashed:", err);
  process.exit(1);
});
