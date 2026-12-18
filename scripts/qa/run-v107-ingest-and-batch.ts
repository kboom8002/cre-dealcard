/**
 * scripts/qa/run-v107-ingest-and-batch.ts
 *
 * 1) 확장된 원천(서울시 심의 · 국세청 감정평가 · 상권 임대료 · 72h 트랙)으로 crawlCreNews 실행
 * 2) daily("2026-12-18") -> weekly("W51-2026") -> monthly("2026-11") 순서로
 *    runV10EnsembleBatchPipeline(force: true) 실행 (Wave 1 5권역 all -> Wave 2 3권역 ensembles)
 * 3) 전 권역 verified 현황 및 gbd/seoul_all 주기별 표지 차별화 결과 출력
 */
import { createClient } from "@supabase/supabase-js";
import { crawlCreNews } from "@/domain/external/market-crawlers";
import { runV10EnsembleBatchPipeline } from "@/domain/magazine/v10-ensemble-batch";
import type { V10EnsembleRegionKey } from "@/domain/magazine/v10-ensemble-types";

const WAVE1: readonly V10EnsembleRegionKey[] = ["gbd", "bundang", "mapo", "ybd", "seoul_all"];
const WAVE2: readonly V10EnsembleRegionKey[] = ["seongsu", "cbd", "songpa"];

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Missing Supabase env in .env.local");
  }
  const supabase = createClient(url, key);

  const onlyDailyEns = process.argv.includes("--only-daily-ens");
  if (!onlyDailyEns) {
    console.log("=== [1/4] crawlCreNews 실행 ===");
    const crawled = await crawlCreNews(supabase);
    const byCh: Record<string, number> = {};
    let fresh72h = 0;
    const nowMs = Date.now();
    for (const item of crawled) {
      const ch = String(item.channel || "unknown");
      byCh[ch] = (byCh[ch] || 0) + 1;
      const pMs = Date.parse(String(item.published_at || item.publishedAt || ""));
      if (Number.isFinite(pMs) && (nowMs - pMs) / 86_400_000 <= 3.5) {
        fresh72h += 1;
      }
    }
    console.log("CRAWL_RESULT:", JSON.stringify({ total: crawled.length, fresh72h, byChannel: byCh }));
  }

  const targets: ReadonlyArray<{ cadence: "daily" | "weekly" | "monthly"; periodKey: string }> = [
    { cadence: "daily", periodKey: "2026-12-19" },
    { cadence: "weekly", periodKey: "W51-2026" },
    { cadence: "monthly", periodKey: "2026-11" },
  ];

  for (const t of targets) {
    if (onlyDailyEns && t.cadence !== "daily") continue;
    if (!onlyDailyEns) {
      console.log(`\n=== [BATCH] ${t.cadence} (${t.periodKey}) Atoms (phase=atoms) ===`);
      const rAtoms = await runV10EnsembleBatchPipeline(supabase, {
        cadence: t.cadence,
        periodKey: t.periodKey,
        cycleId: `${t.cadence}/${t.periodKey}/v107-atoms-${Date.now()}`,
        regionKeys: WAVE1,
        phase: "atoms",
        force: true,
      });
      console.log("ATOMS_RES:", JSON.stringify({
        atomsVerified: rAtoms.atomsVerified,
        atomsRejected: rAtoms.atomsRejected,
        tokens: rAtoms.totalTokens,
        durationMs: rAtoms.durationMs,
        warnings: rAtoms.warnings.slice(0, 8),
      }));
    }

    console.log(`\n=== [BATCH] ${t.cadence} (${t.periodKey}) Wave 1 (phase=ensembles) ===`);
    const r1 = await runV10EnsembleBatchPipeline(supabase, {
      cadence: t.cadence,
      periodKey: t.periodKey,
      cycleId: `${t.cadence}/${t.periodKey}/v107-w1-${Date.now()}`,
      regionKeys: WAVE1,
      phase: "ensembles",
      force: true,
    });
    console.log("W1_RES:", JSON.stringify({
      atomsVerified: r1.atomsVerified,
      atomsRejected: r1.atomsRejected,
      ensemblesVerified: r1.ensemblesVerified,
      ensemblesRejected: r1.ensemblesRejected,
      tokens: r1.totalTokens,
      durationMs: r1.durationMs,
      warnings: r1.warnings.slice(0, 8),
    }));

    if (onlyDailyEns) continue;
    console.log(`=== [BATCH] ${t.cadence} (${t.periodKey}) Wave 2 (phase=ensembles) ===`);
    const r2 = await runV10EnsembleBatchPipeline(supabase, {
      cadence: t.cadence,
      periodKey: t.periodKey,
      cycleId: `${t.cadence}/${t.periodKey}/v107-w2-${Date.now()}`,
      regionKeys: WAVE2,
      phase: "ensembles",
      force: true,
    });
    console.log("W2_RES:", JSON.stringify({
      ensemblesVerified: r2.ensemblesVerified,
      ensemblesRejected: r2.ensemblesRejected,
      tokens: r2.totalTokens,
      durationMs: r2.durationMs,
      warnings: r2.warnings.slice(0, 8),
    }));
  }

  console.log("\n=== [4/4] 최종 검증 분포 & 표지 차별화 확인 ===");
  const coverage: Record<string, number> = {};
  for (const r of [...WAVE1, ...WAVE2]) coverage[r] = 0;

  for (const t of targets) {
    const { data, error } = await supabase
      .from("newsletter_master_ensembles")
      .select("region_key, audience_role, tone_stance, headline")
      .eq("cadence", t.cadence)
      .eq("period_key", t.periodKey)
      .eq("quality_status", "verified");
    if (error) throw new Error(error.message);
    const seen = new Set<string>();
    for (const row of (data ?? []) as Array<{ region_key: string; audience_role: string; tone_stance: string; headline: string }>) {
      const k = `${row.region_key}|${row.audience_role}|${row.tone_stance}`;
      if (seen.has(k)) continue;
      seen.add(k);
      if (coverage[row.region_key] !== undefined) coverage[row.region_key] += 1;
      if ((row.region_key === "gbd" || row.region_key === "seoul_all") && row.audience_role === "buyer" && row.tone_stance === "positive") {
        console.log(`COVER_CHECK [${row.region_key}][${t.cadence}]: ${row.headline}`);
      }
    }
  }
  const wave1Verified = WAVE1.reduce((acc, rk) => acc + coverage[rk], 0);
  const totalVerified = Object.values(coverage).reduce((acc, n) => acc + n, 0);
  console.log("COVERAGE_SUMMARY:", JSON.stringify({ wave1Verified, wave1Total: 90, totalVerified, totalCombos: 144, byRegion: coverage }));
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
