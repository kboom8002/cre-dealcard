import { NextRequest, NextResponse } from "next/server";
import { reportCronError } from "@/lib/observability/cron-error-report";
import { createServiceClient } from "@/lib/supabase/service";
import { syncMolitTransactionsRolling } from "@/domain/external/molit-tx-etl";
import { recordCollectorHealth } from "@/domain/external/cadence-rollup";
import { acquireCronIdempotencySlot, verifyCronRequest } from "@/lib/security/cron-auth";
import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("cron-molit-tx-sync");

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/molit-tx-sync
 * Vercel Cron: 매일 04:00 KST (`0 19 * * *` UTC)
 * 국토부 RTMSDataSvcNrgTrade 통건물 실거래 최근 3개월(`t-0, t-1, t-2`) 롤링 동기화.
 * (`?months=6` 쿼리로 관리 백필 범위 지정 가능, 최대 12개월)
 */
export async function GET(request: NextRequest) {
  const authFailure = verifyCronRequest(request);
  if (authFailure) return authFailure;

  const supabase = createServiceClient();
  const startedAt = Date.now();
  const bucketKey = new Date().toISOString().slice(0, 10);

  const monthsRaw = Number(request.nextUrl.searchParams.get("months") ?? "3");
  const months = Number.isFinite(monthsRaw) ? Math.max(1, Math.min(12, Math.floor(monthsRaw))) : 3;
  const force = request.nextUrl.searchParams.get("force") === "1";

  try {
    if (!force) {
      const slot = await acquireCronIdempotencySlot(supabase, "molit-tx-sync", bucketKey);
      if (!slot.acquired) {
        return NextResponse.json({ ok: true, skipped: "DUPLICATE_SLOT", bucketKey });
      }
    }

    const res = await syncMolitTransactionsRolling(supabase, {
      months,
      delayMs: 50,
      maxPages: 4,
    });

    const durationMs = Date.now() - startedAt;
    const warnings = [...res.errors.slice(0, 5)];
    if (res.filteredWholeBuilding === 0) {
      warnings.push("ZERO_WHOLE_BUILDING_TRANSACTIONS");
    }

    await recordCollectorHealth(supabase, {
      collectorName: "molit-tx-sync",
      status: res.filteredWholeBuilding === 0 ? "error" : warnings.length > 0 ? "warn" : "ok",
      metrics: {
        months,
        fetchedRaw: res.fetchedRaw,
        filteredWholeBuilding: res.filteredWholeBuilding,
        excludedCancelled: res.excludedCancelled,
        excludedStrata: res.excludedStrata,
        excludedShareDealing: res.excludedShareDealing,
        upserted: res.upserted,
        skippedExisting: res.skippedExisting,
      },
      warnings,
      durationMs,
    });

    log.info("[cron/molit-tx-sync] Completed", {
      months,
      wholeBuilding: res.filteredWholeBuilding,
      upserted: res.upserted,
      durationMs,
    });

    return NextResponse.json({ ok: true, ...res, durationMs });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    await recordCollectorHealth(supabase, {
      collectorName: "molit-tx-sync",
      status: "error",
      metrics: { months },
      warnings: [message.slice(0, 200)],
      durationMs: Date.now() - startedAt,
    });
    log.error({ err }, "[cron/molit-tx-sync] Failed");
    await reportCronError("molit-tx-sync", err, request);
    return NextResponse.json({ ok: false, error: "MOLIT_TX_SYNC_FAILED" }, { status: 500 });
  }
}
