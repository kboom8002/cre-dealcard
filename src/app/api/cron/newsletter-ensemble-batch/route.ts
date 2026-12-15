import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { acquireCronIdempotencySlot, verifyCronRequest } from "@/lib/security/cron-auth";
import { isV10EnsembleBatchEnabled } from "@/lib/magazine/send-flags";
import { runV10EnsembleBatchPipeline } from "@/domain/magazine/v10-ensemble-batch";
import {
  normalizeV10Cadence,
  resolvePeriodKeyForCadence,
  type V10EnsembleRegionKey,
} from "@/domain/magazine/v10-ensemble-types";
import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("cron-newsletter-ensemble-batch");

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ALLOWED_V10_REGION_KEYS = new Set<V10EnsembleRegionKey>([
  "gbd",
  "seongsu",
  "mapo",
  "cbd",
  "ybd",
  "songpa",
  "bundang",
  "west_gyeonggi",
  "seoul_all",
]);

/**
 * GET /api/cron/newsletter-ensemble-batch?cadence=daily|weekly|monthly&phase=all|atoms|ensembles&regions=gbd,seongsu
 * 공용 이슈 원자(Layer A) + 활성 권역 마스터 앙상블 6조합(Layer B)을 사전 검증('verified') 적재한다.
 */
export async function GET(request: NextRequest) {
  const authFailure = verifyCronRequest(request);
  if (authFailure) return authFailure;

  if (!isV10EnsembleBatchEnabled()) {
    return NextResponse.json({ ok: true, skipped: "DISABLED" });
  }

  const cadence = normalizeV10Cadence(request.nextUrl.searchParams.get("cadence") ?? "daily");
  const phaseRaw = (request.nextUrl.searchParams.get("phase") ?? "all").trim().toLowerCase();
  const phase: "all" | "atoms" | "ensembles" =
    phaseRaw === "atoms" || phaseRaw === "ensembles" ? phaseRaw : "all";
  const regionsParam = (request.nextUrl.searchParams.get("regions") ?? "").trim();
  const regionKeys = regionsParam
    ? regionsParam
        .split(",")
        .map((s) => s.trim())
        .filter((s): s is V10EnsembleRegionKey => ALLOWED_V10_REGION_KEYS.has(s as V10EnsembleRegionKey))
    : undefined;
  const force = request.nextUrl.searchParams.get("force") === "1";
  const periodKey = resolvePeriodKeyForCadence(cadence);
  const supabase = createServiceClient();

  try {
    if (!force) {
      const slotKey = `newsletter-ensemble-batch:${cadence}:${phase}:${regionsParam || "active"}`;
      const slot = await acquireCronIdempotencySlot(
        supabase,
        slotKey,
        periodKey,
      );
      if (!slot.acquired) {
        return NextResponse.json({
          ok: true,
          skipped: "DUPLICATE_SLOT",
          cadence,
          phase,
          periodKey,
        });
      }
    }

    const result = await runV10EnsembleBatchPipeline(supabase, {
      cadence,
      periodKey,
      phase,
      ...(regionKeys && regionKeys.length > 0 ? { regionKeys } : {}),
    });

    log.info("[cron/newsletter-ensemble-batch] Completed", {
      cadence,
      phase,
      regionKeys,
      periodKey,
      atomsVerified: result.atomsVerified,
      ensemblesVerified: result.ensemblesVerified,
      totalTokens: result.totalTokens,
      durationMs: result.durationMs,
    });

    return NextResponse.json({
      ok: true,
      phase,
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
