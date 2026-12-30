import { NextRequest, NextResponse } from "next/server";
import { reportCronError } from "@/lib/observability/cron-error-report";
import { createServiceClient } from "@/lib/supabase/service";
import { crawlCreNews, ingestGlobalReports } from "@/domain/external/market-crawlers";
import { collectOnbidCreAuctionEvents } from "@/domain/external/onbid-collector";
import { collectOpenDartCreEvents } from "@/domain/external/opendart-cre-collector";
import { collectBuildingPermitCreEvents } from "@/domain/external/permit-collector";
import { collectSeoulUrbanPlanEvents } from "@/domain/external/seoul-urban-plan-collector";
import { persistPrimaryEventsToExternalNews } from "@/domain/external/primary-events-persister";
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

    const endDe = now.toISOString().slice(0, 10).replace(/-/g, "");
    const bgnDe = new Date(now.getTime() - 3 * 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");

    const [news, reports, dartRes, seoulPlanRes, permitRes, onbidRes] = await Promise.all([
      crawlCreNews(supabase),
      ingestGlobalReports(supabase),
      collectOpenDartCreEvents({ bgnDe, endDe }).catch((e) => ({
        status: "error" as const,
        events: [],
        diagnostics: [e instanceof Error ? e.message : String(e)],
      })),
      collectSeoulUrbanPlanEvents({ maxRows: 20 }).catch((e) => ({
        status: "error" as const,
        events: [],
        diagnostics: [e instanceof Error ? e.message : String(e)],
      })),
      collectBuildingPermitCreEvents({ lookbackDays: 14 }).catch((e) => ({
        status: "error" as const,
        events: [],
        diagnostics: [e instanceof Error ? e.message : String(e)],
      })),
      collectOnbidCreAuctionEvents({ numOfRows: 30 }).catch((e) => ({
        status: "error" as const,
        events: [],
        diagnostics: [e instanceof Error ? e.message : String(e)],
      })),
    ]);

    const primaryPersist = await persistPrimaryEventsToExternalNews(supabase, {
      openDartEvents: dartRes.events,
      seoulPlanEvents: seoulPlanRes.events,
      permitEvents: permitRes.events,
      onbidEvents: onbidRes.events,
    });

    const durationMs = Date.now() - startedAt;
    const warnings: string[] = [];
    if (news.length < 10) warnings.push(`LOW_DAILY_INGEST: news=${news.length}`);
    if (dartRes.status === "skipped_no_key") warnings.push(`OPENDART_MISSING_KEY: ${dartRes.diagnostics[0] ?? ""}`);
    if (dartRes.status === "error") warnings.push(`OPENDART_ERROR: ${dartRes.diagnostics[0] ?? ""}`);
    if (seoulPlanRes.status === "skipped_no_key") warnings.push(`SEOUL_PLAN_MISSING_KEY: ${seoulPlanRes.diagnostics[0] ?? ""}`);
    if (seoulPlanRes.status === "error") warnings.push(`SEOUL_PLAN_ERROR: ${seoulPlanRes.diagnostics[0] ?? ""}`);
    if (permitRes.status !== "ok") warnings.push(`PERMIT_${permitRes.status.toUpperCase()}: ${permitRes.diagnostics[0] ?? ""}`);
    if (onbidRes.status !== "ok") warnings.push(`ONBID_${onbidRes.status.toUpperCase()}: ${onbidRes.diagnostics[0] ?? ""}`);
    if (primaryPersist.error) warnings.push(`PRIMARY_PERSIST_ERROR: ${primaryPersist.error.slice(0, 120)}`);

    await recordCollectorHealth(supabase, {
      collectorName: "news-ingest",
      status: warnings.length > 0 ? "warn" : "ok",
      metrics: {
        newsCount: news.length,
        reportsCount: reports.length,
        openDartStatus: dartRes.status,
        openDartCount: dartRes.events.length,
        seoulPlanStatus: seoulPlanRes.status,
        seoulPlanCount: seoulPlanRes.events.length,
        permitStatus: permitRes.status,
        permitCount: permitRes.events.length,
        onbidStatus: onbidRes.status,
        onbidCount: onbidRes.events.length,
        persistedPrimaryCount: primaryPersist.inserted,
        slotBucket,
      },
      warnings,
      durationMs,
    });

    log.info("[cron/news-ingest] Completed", {
      news: news.length,
      reports: reports.length,
      openDartCount: dartRes.events.length,
      seoulPlanCount: seoulPlanRes.events.length,
      permitCount: permitRes.events.length,
      onbidCount: onbidRes.events.length,
      persistedPrimaryCount: primaryPersist.inserted,
      durationMs,
    });
    return NextResponse.json({
      ok: true,
      slotBucket,
      newsCount: news.length,
      reportsCount: reports.length,
      openDartStatus: dartRes.status,
      openDartCount: dartRes.events.length,
      seoulPlanStatus: seoulPlanRes.status,
      seoulPlanCount: seoulPlanRes.events.length,
      permitStatus: permitRes.status,
      permitCount: permitRes.events.length,
      onbidStatus: onbidRes.status,
      onbidCount: onbidRes.events.length,
      persistedPrimaryCount: primaryPersist.inserted,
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
    await reportCronError("news-ingest", err, request);
    return NextResponse.json({ ok: false, error: "NEWS_INGEST_FAILED" }, { status: 500 });
  }
}
