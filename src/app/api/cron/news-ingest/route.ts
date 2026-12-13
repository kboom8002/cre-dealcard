import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { crawlCreNews, ingestGlobalReports } from "@/domain/external/market-crawlers";
import { recordCollectorHealth } from "@/domain/external/cadence-rollup";
import { acquireCronIdempotencySlot, verifyCronRequest } from "@/lib/security/cron-auth";
import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("cron-news-ingest");

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/**
 * GET /api/cron/news-ingest
 * Vercel Cron: 매일 06:30 / 12:30 / 18:30 KST (`30 21,3,9 * * *` UTC)
 * 8대 권역 × 5대 채널 매트릭스 증분 수집 + 공공 1차 RSS + 리서치 리포트(가십 하드필터) 적재.
 */
export async function GET(request: NextRequest) {
  const authFailure = verifyCronRequest(request);
  if (authFailure) return authFailure;

  const supabase = createServiceClient();
  const startedAt = Date.now();
  const now = new Date();
  const slotBucket = `${now.toISOString().slice(0, 13)}`; // 시간 단위 멱등 슬롯

  try {
    const slot = await acquireCronIdempotencySlot(supabase, "news-ingest", slotBucket);
    if (!slot.acquired) {
      return NextResponse.json({ ok: true, skipped: "DUPLICATE_SLOT", slotBucket });
    }

    const [news, reports] = await Promise.all([
      crawlCreNews(supabase),
      ingestGlobalReports(supabase),
    ]);

    const durationMs = Date.now() - startedAt;
    const warnings: string[] = [];
    if (news.length < 10) warnings.push(`LOW_DAILY_INGEST: news=${news.length}`);

    await recordCollectorHealth(supabase, {
      collectorName: "news-ingest",
      status: warnings.length > 0 ? "warn" : "ok",
      metrics: { newsCount: news.length, reportsCount: reports.length, slotBucket },
      warnings,
      durationMs,
    });

    log.info("[cron/news-ingest] Completed", { news: news.length, reports: reports.length, durationMs });
    return NextResponse.json({
      ok: true,
      slotBucket,
      newsCount: news.length,
      reportsCount: reports.length,
      warnings,
      durationMs,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    await recordCollectorHealth(supabase, {
      collectorName: "news-ingest",
      status: "error",
      metrics: { slotBucket },
      warnings: [message.slice(0, 200)],
      durationMs: Date.now() - startedAt,
    });
    log.error({ err }, "[cron/news-ingest] Failed");
    return NextResponse.json({ ok: false, error: "NEWS_INGEST_FAILED" }, { status: 500 });
  }
}
