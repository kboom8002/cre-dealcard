import { NextRequest, NextResponse } from "next/server";
import { reportCronError } from "@/lib/observability/cron-error-report";
import { createServiceClient } from "@/lib/supabase/service";
import {
  buildMonthlyMarketSnapshot,
  recordCollectorHealth,
} from "@/domain/external/cadence-rollup";
import type { StandardCollectorRegionKey } from "@/domain/external/collector-regions";
import { acquireCronIdempotencySlot, verifyCronRequest } from "@/lib/security/cron-auth";
import { previousMonthKst, todayKst } from "@/lib/magazine/kst";
import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("cron-monthly-snapshot-rollup");

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const SNAPSHOT_REGIONS: readonly (StandardCollectorRegionKey | "seoul_all")[] = [
  "seoul_all",
  "gbd",
  "seongsu",
  "mapo_yongsan",
  "cbd",
  "ybd",
  "songpa_gangdong",
  "bundang_pangyo",
];

/**
 * GET /api/cron/monthly-snapshot-rollup
 * Vercel Cron: 매월 1일·15일·28일 09:00 KST (`0 0 1,15,28 * *` UTC)
 * M-1 마감 + 6개월 통건물 실거래·거시금리·R-ONE 임대·30일 Top 이슈를 `monthly_market_snapshots`에 적재한다.
 */
export async function GET(request: NextRequest) {
  const authFailure = verifyCronRequest(request);
  if (authFailure) return authFailure;

  const supabase = createServiceClient();
  const startedAt = Date.now();
  const today = todayKst();
  const targetYm = request.nextUrl.searchParams.get("ym") || previousMonthKst();
  const bucketKey = `${targetYm}:${today}`;

  try {
    const slot = await acquireCronIdempotencySlot(supabase, "monthly-snapshot-rollup", bucketKey);
    if (!slot.acquired) {
      return NextResponse.json({ ok: true, skipped: "DUPLICATE_SLOT", bucketKey });
    }

    const summaries = [];
    for (const regionKey of SNAPSHOT_REGIONS) {
      const res = await buildMonthlyMarketSnapshot(supabase, regionKey, targetYm);
      summaries.push(res);
    }

    const durationMs = Date.now() - startedAt;
    await recordCollectorHealth(supabase, {
      collectorName: "monthly-snapshot-rollup",
      status: summaries.some((s) => s.migrationPending) ? "warn" : "ok",
      metrics: { targetYm, summaries },
      warnings: summaries.some((s) => s.migrationPending) ? ["MIGRATION_PENDING:monthly_market_snapshots"] : [],
      durationMs,
    });

    log.info("[cron/monthly-snapshot-rollup] Completed", { targetYm, regions: summaries.length, durationMs });
    return NextResponse.json({ ok: true, targetYm, summaries, durationMs });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    await recordCollectorHealth(supabase, {
      collectorName: "monthly-snapshot-rollup",
      status: "error",
      metrics: { targetYm },
      warnings: [message.slice(0, 200)],
      durationMs: Date.now() - startedAt,
    });
    log.error({ err }, "[cron/monthly-snapshot-rollup] Failed");
    await reportCronError("monthly-snapshot-rollup", err, request);
    return NextResponse.json({ ok: false, error: "MONTHLY_ROLLUP_FAILED" }, { status: 500 });
  }
}
