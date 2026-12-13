/**
 * @file scripts/etl/backfill-collector-phase1.ts
 * @description Phase 1 수집기 백필 & 8대 권역 뉴스·리서치·통건물 실거래 일괄 동기화 CLI.
 *
 * 사용법:
 *   npx tsx scripts/etl/backfill-collector-phase1.ts [--months=12] [--skip-molit] [--skip-news] [--dry-stats-only]
 */

import * as path from "node:path";
import * as dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import type { StandardCollectorRegionKey } from "@/domain/external/collector-regions";

async function main() {
  const { createServiceClient } = await import("@/lib/supabase/service");
  const { syncMolitTransactionsRolling } = await import("@/domain/external/molit-tx-etl");
  const { crawlCreNews, ingestGlobalReports } = await import("@/domain/external/market-crawlers");
  const { syncMacroMarketSeries } = await import("@/domain/external/macro-stats-sync");
  const {
    buildMonthlyMarketSnapshot,
    buildWeeklyMarketDigest,
    recordCollectorHealth,
  } = await import("@/domain/external/cadence-rollup");
  const { evaluateArticleFactCard, isCleanCreResearchReport, isTruncatedHeadline } = await import(
    "@/domain/external/fact-card-extractor"
  );
  const { isCreRelevantArticle, isFactlessOrUnderSpecifiedStub } = await import(
    "@/domain/magazine/news-channels"
  );
  const { addDays, todayKst } = await import("@/lib/magazine/kst");
  const args = process.argv.slice(2);
  const monthsArg = args.find((a) => a.startsWith("--months="));
  const months = monthsArg ? Math.max(1, Math.min(12, parseInt(monthsArg.split("=")[1], 10) || 6)) : 6;
  const yearMonthsArg = args.find((a) => a.startsWith("--year-months="));
  const yearMonths = yearMonthsArg
    ? yearMonthsArg
        .split("=")[1]
        .split(",")
        .map((s) => s.trim())
        .filter((s) => /^\d{6}$/.test(s))
    : undefined;
  const skipMolit = args.includes("--skip-molit");
  const skipNews = args.includes("--skip-news");
  const skipMacro = args.includes("--skip-macro");
  const cleanGossipReports = args.includes("--clean-gossip-reports");
  const purgeLegacyNews = args.includes("--purge-legacy-news");
  const retagRecentNews = args.includes("--retag-recent-news");

  const supabase = createServiceClient();
  const t0 = Date.now();

  console.log(`\n🚀 [Backfill Phase 1] 시작 (months=${months}, skipMolit=${skipMolit}, skipNews=${skipNews})`);

  // 1) 국토부 상업·업무용 통건물 실거래 백필 (서울 25구 + 분당)
  if (!skipMolit) {
    console.log(`\n📦 [1/5] 국토부 RTMSDataSvcNrgTrade 통건물 실거래 ${months}개월 백필...`);
    const molitRes = await syncMolitTransactionsRolling(supabase, {
      months,
      ...(yearMonths && yearMonths.length > 0 ? { yearMonths } : {}),
      delayMs: 50,
      maxPages: 4,
    });
    console.log("   ↳ MOLIT 결과:", {
      fetchedRaw: molitRes.fetchedRaw,
      wholeBuilding: molitRes.filteredWholeBuilding,
      excludedCancelled: molitRes.excludedCancelled,
      excludedStrata: molitRes.excludedStrata,
      excludedShareDealing: molitRes.excludedShareDealing,
      upserted: molitRes.upserted,
      skippedExisting: molitRes.skippedExisting,
      errors: molitRes.errors.length,
    });
    await recordCollectorHealth(supabase, {
      collectorName: "backfill-molit",
      status: molitRes.filteredWholeBuilding > 0 ? "ok" : "error",
      metrics: { ...molitRes, errors: molitRes.errors.slice(0, 5) },
      warnings: molitRes.errors.slice(0, 5),
      durationMs: Date.now() - t0,
    });
  }

  // 2) external_reports 기존 가십 행 정리 (옵션)
  if (cleanGossipReports) {
    console.log("\n🧹 [2/5] external_reports 연예인 가십·절단 제목 행 정리...");
    const { data: repRows } = await supabase
      .from("external_reports")
      .select("id, institution, title, summary")
      .limit(200);
    const dirtyIds = (
      (repRows ?? []) as Array<{ id: string; institution?: string; title: string; summary?: string }>
    )
      .filter((r) => !isCleanCreResearchReport({ title: r.title, summary: r.summary, institution: r.institution }))
      .map((r) => r.id);
    if (dirtyIds.length > 0) {
      await supabase.from("external_reports").delete().in("id", dirtyIds);
    }
    console.log(`   ↳ 오염 리포트 삭제: ${dirtyIds.length}건`);
  }

  // 2-A) external_news 레거시 오염·만료·저품질 행 전수 정리 (옵션)
  if (purgeLegacyNews) {
    console.log("\n🧹 [2-A/5] external_news 레거시 오염·만료·저품질 행 전수 정리...");
    const cutoffYmd = addDays(todayKst(), -45);
    const reasons: Record<string, number> = {
      expired_over_45d: 0,
      legacy_pipe_summary: 0,
      truncated_title: 0,
      truncated_or_thin_summary: 0,
      irrelevant_or_factless: 0,
      low_completeness: 0,
    };
    const deleteIds: string[] = [];
    let scanned = 0;
    let offset = 0;
    const pageSize = 500;
    while (true) {
      const { data: batch, error: qErr } = await supabase
        .from("external_news")
        .select("id, title, summary, content, source, url, topic, channel, published_at, created_at, completeness_score")
        .order("created_at", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (qErr) {
        console.error("   ↳ 조회 실패:", qErr.message);
        break;
      }
      const list = (batch ?? []) as Array<Record<string, any>>;
      if (list.length === 0) break;
      scanned += list.length;
      for (const r of list) {
        const title = String(r.title ?? "").trim();
        const rawSummary = String(r.summary ?? r.content ?? "").trim();
        const pubYmd = String(r.published_at ?? r.created_at ?? "").slice(0, 10);
        let reason: string | null = null;
        if (!pubYmd || pubYmd < cutoffYmd) {
          reason = "expired_over_45d";
        } else if (rawSummary.includes(" | ") || /\|\s*(?:지구단위계획|매각\s*조건|브로커\s*임플리케이션|추천\s*액션)/.test(rawSummary)) {
          reason = "legacy_pipe_summary";
        } else if (!title || isTruncatedHeadline(title)) {
          reason = "truncated_title";
        } else if (rawSummary.length < 70 || (/\.\.\.|…/.test(rawSummary) && rawSummary.length < 180)) {
          reason = "truncated_or_thin_summary";
        } else if (
          !isCreRelevantArticle({
            title,
            summary: rawSummary,
            topic: String(r.topic ?? ""),
            channel: typeof r.channel === "string" ? r.channel : undefined,
            url: typeof r.url === "string" ? r.url : undefined,
          }) ||
          isFactlessOrUnderSpecifiedStub(title, rawSummary)
        ) {
          reason = "irrelevant_or_factless";
        } else {
          const card = evaluateArticleFactCard({
            title,
            summary: rawSummary,
            content: typeof r.content === "string" ? r.content : undefined,
            source: typeof r.source === "string" ? r.source : undefined,
            url: typeof r.url === "string" ? r.url : undefined,
            topic: typeof r.topic === "string" ? r.topic : undefined,
            publishedAt: r.published_at || r.created_at,
          });
          if (card.completenessScore < 40) {
            reason = "low_completeness";
          }
        }
        if (reason) {
          reasons[reason] = (reasons[reason] ?? 0) + 1;
          deleteIds.push(String(r.id));
        }
      }
      if (list.length < pageSize) break;
      offset += pageSize;
    }
    let deleted = 0;
    for (let i = 0; i < deleteIds.length; i += 100) {
      const chunk = deleteIds.slice(i, i + 100);
      const { error: delErr } = await supabase.from("external_news").delete().in("id", chunk);
      if (!delErr) deleted += chunk.length;
    }
    console.log(
      `   ↳ 스캔 ${scanned}건 → 오염·만료 삭제 ${deleted}건 · 보존 ${scanned - deleted}건`,
      reasons,
    );
  }

  // 2-B) 최근 400건 external_news 8대 권역·채널·팩트카드 재태깅 (옵션)
  if (retagRecentNews) {
    console.log("\n🏷️ [2-B/5] 최근 400건 external_news 8대 권역 · 팩트카드 재태깅...");
    const { data: recentRows } = await supabase
      .from("external_news")
      .select("id, title, summary, content, source, url, topic, published_at, created_at")
      .order("created_at", { ascending: false })
      .limit(400);
    let updated = 0;
    const rowsList = (recentRows ?? []) as Array<Record<string, any>>;
    for (let i = 0; i < rowsList.length; i += 20) {
      const chunk = rowsList.slice(i, i + 20);
      await Promise.all(
        chunk.map(async (r) => {
          const card = evaluateArticleFactCard({
            title: String(r.title ?? ""),
            summary: r.summary,
            content: r.content,
            source: r.source,
            url: r.url,
            topic: r.topic,
            publishedAt: r.published_at || r.created_at,
          });
          const { error } = await supabase
            .from("external_news")
            .update({
              regions: card.regions,
              channel: card.channel,
              is_truncated_title: card.isTruncatedTitle,
              event_cluster_id: card.eventClusterId,
              source_tier: card.sourceTier,
              completeness_score: card.completenessScore,
              fact_card: card,
            })
            .eq("id", r.id);
          if (!error) updated += 1;
        }),
      );
    }
    console.log(`   ↳ 재태깅 완료: ${updated}/${rowsList.length}건`);
  }

  // 3) 8대 권역 × 5대 채널 뉴스 & 정화 리서치 수집
  if (!skipNews) {
    console.log("\n📰 [3/5] 8대 권역 × 5대 채널 뉴스 + 공공 RSS + 리서치 수집...");
    const [news, reports] = await Promise.all([
      crawlCreNews(supabase),
      ingestGlobalReports(supabase),
    ]);
    console.log(`   ↳ 뉴스 적재: ${news.length}건 · 리서치 적재: ${reports.length}건`);
  }

  // 4) 공공 거시·상권 지표 동기화 (ECOS/R-ONE/SEMAS — 키 있는 항목 자동 실행)
  if (!skipMacro) {
    console.log("\n📊 [4/5] 공공 거시·상권 지표 동기화...");
    const macroRes = await syncMacroMarketSeries(supabase);
    console.log("   ↳ Macro 결과:", macroRes);
  }

  // 5) 주간 결산 & 월간 스냅샷 롤업 검증
  console.log("\n🗓️ [5/5] 주간·월간 롤업 검증 (seoul_all, gbd, seongsu, mapo_yongsan, ybd)...");
  const regions: Array<StandardCollectorRegionKey | "seoul_all"> = [
    "seoul_all",
    "gbd",
    "seongsu",
    "mapo_yongsan",
    "cbd",
    "ybd",
    "songpa_gangdong",
  ];
  for (const reg of regions) {
    const w = await buildWeeklyMarketDigest(supabase, reg);
    const m = await buildMonthlyMarketSnapshot(supabase, reg);
    console.log(
      `   ↳ [${reg}] weeklyEvents=${w.digest.topEvents.length} (regHit=${w.digest.coverageStats.regionMatchedCount}, tx14d=${w.digest.txSummary.txCount14d}, persisted=${w.persisted}) | monthlyTxMonths=${m.txMonthCount} topEvents=${m.topEventCount} (persisted=${m.persisted})`,
    );
  }

  // 최종 DB 텔레메트리 요약
  const [txCnt, newsCnt, repCnt] = await Promise.all([
    supabase.from("external_transactions").select("id", { count: "exact", head: true }),
    supabase.from("external_news").select("id", { count: "exact", head: true }),
    supabase.from("external_reports").select("id", { count: "exact", head: true }),
  ]);

  console.log(
    `\n✅ [Backfill Phase 1] 완료 (${Math.round((Date.now() - t0) / 1000)}s) — external_transactions=${txCnt.count}, external_news=${newsCnt.count}, external_reports=${repCnt.count}\n`,
  );
}

main().catch((err) => {
  console.error("[Backfill Phase 1] 실패:", err);
  process.exit(1);
});
