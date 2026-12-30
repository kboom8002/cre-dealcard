import { NextRequest, NextResponse } from "next/server";
import { reportCronError } from "@/lib/observability/cron-error-report";
import { createServiceClient } from "@/lib/supabase/service";
import {
  buildWeeklyMarketDigest,
  recordCollectorHealth,
} from "@/domain/external/cadence-rollup";
import type { StandardCollectorRegionKey } from "@/domain/external/collector-regions";
import { acquireCronIdempotencySlot, verifyCronRequest } from "@/lib/security/cron-auth";
import { isoWeekLabel, todayKst } from "@/lib/magazine/kst";
import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("cron-weekly-digest-rollup");

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const ROLLUP_REGIONS: readonly (StandardCollectorRegionKey | "seoul_all")[] = [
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
 * GET /api/cron/weekly-digest-rollup
 * Vercel Cron: 매주 일요일 22:00 KST (`0 13 * * 0` UTC)
 * 지난 7일 일간 수집 풀 + 14일 통건물 실거래 + 정화 리서치 + 경매를 권역별 `weekly_market_digests`로 사전 롤업.
 */
export async function GET(request: NextRequest) {
  const authFailure = verifyCronRequest(request);
  if (authFailure) return authFailure;

  const supabase = createServiceClient();
  const startedAt = Date.now();
  const today = todayKst();
  const weekLabel = isoWeekLabel(today);

  try {
    const slot = await acquireCronIdempotencySlot(supabase, "weekly-digest-rollup", weekLabel);
    if (!slot.acquired) {
      return NextResponse.json({ ok: true, skipped: "DUPLICATE_SLOT", weekLabel });
    }

    const summaries: Array<{
      regionKey: string;
      events: number;
      txCount14d: number;
      persisted: boolean;
      migrationPending?: boolean;
    }> = [];

    for (const regionKey of ROLLUP_REGIONS) {
      const res = await buildWeeklyMarketDigest(supabase, regionKey, today);
      summaries.push({
        regionKey,
        events: res.digest.topEvents.length,
        txCount14d: res.digest.txSummary.txCount14d,
        persisted: res.persisted,
        ...(res.migrationPending ? { migrationPending: true } : {}),
      });
    }

    const durationMs = Date.now() - startedAt;
    await recordCollectorHealth(supabase, {
      collectorName: "weekly-digest-rollup",
      status: summaries.some((s) => s.migrationPending) ? "warn" : "ok",
      metrics: { weekLabel, summaries },
      warnings: summaries.some((s) => s.migrationPending) ? ["MIGRATION_PENDING:weekly_market_digests"] : [],
      durationMs,
    });

    log.info("[cron/weekly-digest-rollup] Completed", { weekLabel, regions: summaries.length, durationMs });
    return NextResponse.json({ ok: true, weekLabel, summaries, durationMs });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    await recordCollectorHealth(supabase, {
      collectorName: "weekly-digest-rollup",
      status: "error",
      metrics: { weekLabel },
      warnings: [message.slice(0, 200)],
      durationMs: Date.now() - startedAt,
    });
    log.error({ err }, "[cron/weekly-digest-rollup] Failed");
    await reportCronError("weekly-digest-rollup", err, request);
    return NextResponse.json({ ok: false, error: "WEEKLY_ROLLUP_FAILED" }, { status: 500 });
  }
}
