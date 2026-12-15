import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { acquireCronIdempotencySlot, verifyCronRequest } from "@/lib/security/cron-auth";
import { isV10EnsembleBatchEnabled } from "@/lib/magazine/send-flags";
import { runV10EnsembleBatchPipeline } from "@/domain/magazine/v10-ensemble-batch";
import {
  normalizeV10Cadence,
  resolvePeriodKeyForCadence,
} from "@/domain/magazine/v10-ensemble-types";
import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("cron-newsletter-ensemble-batch");

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/newsletter-ensemble-batch?cadence=daily|weekly|monthly
 * 공용 이슈 원자(Layer A) + 활성 권역 마스터 앙상블 6조합(Layer B)을 사전 검증('verified') 적재한다.
 */
export async function GET(request: NextRequest) {
  const authFailure = verifyCronRequest(request);
  if (authFailure) return authFailure;

  if (!isV10EnsembleBatchEnabled()) {
    return NextResponse.json({ ok: true, skipped: "DISABLED" });
  }

  const cadence = normalizeV10Cadence(request.nextUrl.searchParams.get("cadence") ?? "daily");
  const force = request.nextUrl.searchParams.get("force") === "1";
  const periodKey = resolvePeriodKeyForCadence(cadence);
  const supabase = createServiceClient();

  try {
    if (!force) {
      const slot = await acquireCronIdempotencySlot(
        supabase,
        `newsletter-ensemble-batch:${cadence}`,
        periodKey,
      );
      if (!slot.acquired) {
        return NextResponse.json({
          ok: true,
          skipped: "DUPLICATE_SLOT",
          cadence,
          periodKey,
        });
      }
    }

    const result = await runV10EnsembleBatchPipeline(supabase, {
      cadence,
      periodKey,
    });

    log.info("[cron/newsletter-ensemble-batch] Completed", {
      cadence,
      periodKey,
      atomsVerified: result.atomsVerified,
      ensemblesVerified: result.ensemblesVerified,
      totalTokens: result.totalTokens,
      durationMs: result.durationMs,
    });

    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error({ err }, "[cron/newsletter-ensemble-batch] Failed");
    return NextResponse.json(
      { ok: false, error: "V10_ENSEMBLE_BATCH_FAILED", detail: message },
      { status: 500 },
    );
  }
}
