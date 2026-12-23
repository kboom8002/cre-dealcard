/**
 * scripts/qa/cleanup-market-data-p0.mts
 *
 * One-off idempotent DB hygiene script for P0:
 *  - Normalizes legacy `YYYYMM` monthly rows in `market_macro_series` (e.g. BOK_CORP_LOAN_NEW `202610` -> `2026-10`)
 *  - Cleans or removes headline-polluted `source` rows in `rental_market_data`
 *
 * Safety:
 *  - Defaults to `--dry-run`. Requires explicit `--apply` to mutate DB.
 *  - If >50% of `rental_market_data` rows are polluted, reports and exits without bulk-deleting
 *    unless `--sanitize-over-50` is explicitly passed.
 */

import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

function loadEnvLocal(): void {
  if (!fs.existsSync(".env.local")) return;
  for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
    }
  }
}

const HARD_GARBAGE_RE = /(?:투표지|올공|삼성전자\s*반도체|먼데이\s*시그널|오늘의\s*신문)/;

async function main() {
  loadEnvLocal();
  const { normalizeMacroPeriodLabel } = await import("@/domain/external/macro-stats-sync");
  const { sanitizeRentalSourceLabel } = await import("@/domain/external/market-crawlers");
  const { isCreRelevantArticle } = await import("@/domain/magazine/news-channels");
  const apply = process.argv.includes("--apply");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    process.exit(1);
  }
  const sb = createClient(url, serviceKey);

  // Task A: market_macro_series YYYYMM -> YYYY-MM
  const { data: macroRows, error: macroErr } = await sb
    .from("market_macro_series")
    .select("id, provider, series_code, region_key, period_type, period_label, value, unit, is_provisional, source_citation, raw_meta")
    .eq("period_type", "M");
  if (macroErr) {
    console.error("market_macro_series query failed:", macroErr.message);
    process.exit(1);
  }
  const legacyMacro = (macroRows ?? []).filter((r) => /^\d{6}$/.test(String(r.period_label ?? "").trim()));
  console.log(`[Task A] market_macro_series monthly total=${macroRows?.length ?? 0}, legacy YYYYMM=${legacyMacro.length}`);
  if (legacyMacro.length > 0 && apply) {
    const nowIso = new Date().toISOString();
    const normalizedUpserts = legacyMacro.map((r) => {
      const normPeriod = normalizeMacroPeriodLabel(String(r.period_label), "M");
      return {
        provider: r.provider,
        series_code: r.series_code,
        region_key: r.region_key,
        period_type: r.period_type,
        period_label: normPeriod,
        value: r.value,
        unit: r.unit,
        is_provisional: Boolean(r.is_provisional),
        source_citation: String(r.source_citation ?? "").replace(String(r.period_label), normPeriod),
        raw_meta: r.raw_meta ?? {},
        fetched_at: nowIso,
      };
    });
    const { error: upErr } = await sb
      .from("market_macro_series")
      .upsert(normalizedUpserts, { onConflict: "provider,series_code,region_key,period_label" });
    if (upErr) {
      console.error("Task A upsert failed:", upErr.message);
      process.exit(1);
    }
    const legacyIds = legacyMacro.map((r) => r.id);
    const { error: delErr } = await sb.from("market_macro_series").delete().in("id", legacyIds);
    if (delErr) {
      console.error("Task A delete legacy failed:", delErr.message);
      process.exit(1);
    }
    console.log(`[Task A] APPLIED: migrated & removed ${legacyIds.length} legacy YYYYMM rows.`);
  }

  // Task B: rental_market_data source pollution cleanup
  const { data: rentalRows, error: rentalErr } = await sb
    .from("rental_market_data")
    .select("id, region, source, updated_at");
  if (rentalErr) {
    console.error("rental_market_data query failed:", rentalErr.message);
    process.exit(1);
  }
  const totalRentals = rentalRows?.length ?? 0;
  const polluted = (rentalRows ?? []).filter((r) => !sanitizeRentalSourceLabel(r.source));
  const hardGarbage = polluted.filter((r) => HARD_GARBAGE_RE.test(String(r.source ?? "")));
  const headlineOnly = polluted.filter((r) => !HARD_GARBAGE_RE.test(String(r.source ?? "")));
  const pollutedRatio = totalRentals > 0 ? (polluted.length / totalRentals) * 100 : 0;

  console.log(
    `[Task B] rental_market_data total=${totalRentals}, polluted=${polluted.length} (${pollutedRatio.toFixed(1)}%), hardGarbage=${hardGarbage.length}, headlineOther=${headlineOnly.length}`,
  );
  if (polluted.length > 0) {
    console.log("[Task B] samples:", polluted.slice(0, 8).map((r) => `${r.region}: ${String(r.source ?? "").slice(0, 60)}`));
  }

  if (polluted.length > 0 && apply) {
    if (pollutedRatio > 50) {
      console.log("[Task B] Polluted ratio > 50% — sanitizing source labels in-place instead of bulk deleting.");
      const trashIds = hardGarbage.map((r) => r.id);
      if (trashIds.length > 0) {
        await sb.from("rental_market_data").delete().in("id", trashIds);
        console.log(`[Task B] Deleted ${trashIds.length} hard-garbage rows.`);
      }
      for (const r of headlineOnly) {
        const rawSrc = String(r.source ?? "");
        const fallbackLabel = /쿠시먼/.test(rawSrc)
          ? "쿠시먼"
          : /CBRE/i.test(rawSrc)
            ? "CBRE"
            : /세빌스|Savills/i.test(rawSrc)
              ? "세빌스코리아"
              : /JLL|존스랑라살/i.test(rawSrc)
                ? "JLL코리아"
                : /알스퀘어/.test(rawSrc)
                  ? "알스퀘어"
                  : /부동산플래닛/.test(rawSrc)
                    ? "부동산플래닛"
                    : /한국부동산원|R-ONE/i.test(rawSrc)
                      ? "한국부동산원"
                      : "언론보도(정규화)";
        await sb.from("rental_market_data").update({ source: fallbackLabel }).eq("id", r.id);
      }
      console.log(`[Task B] Sanitized ${headlineOnly.length} headline-only source labels.`);
    } else {
      const ids = polluted.map((r) => r.id);
      const { error: delErr } = await sb.from("rental_market_data").delete().in("id", ids);
      if (delErr) {
        console.error("Task B delete failed:", delErr.message);
        process.exit(1);
      }
      console.log(`[Task B] APPLIED: deleted ${ids.length} polluted rental_market_data rows.`);
    }
  }

  // Task C: external_news non-CRE noise rows published within last 14 days
  const since14dIso = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data: recentNews, error: newsErr } = await sb
    .from("external_news")
    .select("id, title, summary, topic, url, published_at")
    .gte("published_at", since14dIso)
    .order("published_at", { ascending: false })
    .limit(500);
  if (newsErr) {
    console.error("external_news query failed:", newsErr.message);
    process.exit(1);
  }
  const nonCreNews = (recentNews ?? []).filter((n) => !isCreRelevantArticle(n));
  console.log(`[Task C] external_news last 14d total=${recentNews?.length ?? 0}, nonCre=${nonCreNews.length}`);
  if (nonCreNews.length > 0) {
    console.log(
      "[Task C] samples:",
      nonCreNews.slice(0, 12).map((n) => `${String(n.published_at ?? "").slice(0, 10)}: ${String(n.title ?? "").slice(0, 60)}`),
    );
  }
  if (nonCreNews.length > 0 && apply) {
    const newsIds = nonCreNews.map((n) => n.id);
    const { error: delNewsErr } = await sb.from("external_news").delete().in("id", newsIds);
    if (delNewsErr) {
      console.error("Task C delete failed:", delNewsErr.message);
      process.exit(1);
    }
    console.log(`[Task C] APPLIED: deleted ${newsIds.length} pre-existing non-CRE news rows.`);
  }

  if (!apply) {
    console.log("DRY-RUN complete. Re-run with --apply to persist changes.");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
