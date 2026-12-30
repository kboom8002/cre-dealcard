import { NextRequest, NextResponse } from "next/server";
import { reportCronError } from "@/lib/observability/cron-error-report";
import { createServiceClient } from "@/lib/supabase/service";
import { syncMacroMarketSeries } from "@/domain/external/macro-stats-sync";
import { recordCollectorHealth } from "@/domain/external/cadence-rollup";
import { acquireCronIdempotencySlot, verifyCronRequest } from "@/lib/security/cron-auth";
import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("cron-macro-stats-sync");

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * GET /api/cron/macro-stats-sync
 * Vercel Cron: 매주 수요일 05:00 KST (`0 20 * * 2` UTC)
 * 한국은행 ECOS(기준금리·기업대출금리) · R-ONE · SEMAS 8대 권역 공식 지표 영속 적재.
 */
export async function GET(request: NextRequest) {
  const authFailure = verifyCronRequest(request);
  if (authFailure) return authFailure;

  const supabase = createServiceClient();
  const startedAt = Date.now();
  const bucketKey = new Date().toISOString().slice(0, 10);

  try {
    const slot = await acquireCronIdempotencySlot(supabase, "macro-stats-sync", bucketKey);
    if (!slot.acquired) {
      return NextResponse.json({ ok: true, skipped: "DUPLICATE_SLOT", bucketKey });
    }

    const res = await syncMacroMarketSeries(supabase);
    const durationMs = Date.now() - startedAt;

    await recordCollectorHealth(supabase, {
      collectorName: "macro-stats-sync",
      status: res.errors.length > 0 ? "warn" : "ok",
      metrics: { ...res },
      warnings: [...res.skippedProviders, ...res.errors].slice(0, 10),
      durationMs,
    });

    log.info("[cron/macro-stats-sync] Completed", { persisted: res.persisted, durationMs });
    return NextResponse.json({ ok: true, ...res, durationMs });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    await recordCollectorHealth(supabase, {
      collectorName: "macro-stats-sync",
      status: "error",
      metrics: {},
      warnings: [message.slice(0, 200)],
      durationMs: Date.now() - startedAt,
    });
    log.error({ err }, "[cron/macro-stats-sync] Failed");
    await reportCronError("macro-stats-sync", err, request);
    return NextResponse.json({ ok: false, error: "MACRO_STATS_SYNC_FAILED" }, { status: 500 });
  }
}
