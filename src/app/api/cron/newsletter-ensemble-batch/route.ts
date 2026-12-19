import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { acquireCronIdempotencySlot, verifyCronRequest } from "@/lib/security/cron-auth";
import { isV10EnsembleBatchEnabled, isV11NewsroomEnabled } from "@/lib/magazine/send-flags";
import { runV10EnsembleBatchPipeline } from "@/domain/magazine/v10-ensemble-batch";
import {
  normalizeV10Cadence,
  resolveCycleIdForCadence,
  resolvePeriodKeyForCadence,
  type V10EnsembleRegionKey,
} from "@/domain/magazine/v10-ensemble-types";
import { todayKst } from "@/lib/magazine/kst";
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
  if (phaseRaw !== "all" && phaseRaw !== "atoms" && phaseRaw !== "ensembles") {
    return NextResponse.json(
      { ok: false, error: "INVALID_PHASE", message: `지원하지 않는 phase입니다: ${phaseRaw}` },
      { status: 400 },
    );
  }
  const phase: "all" | "atoms" | "ensembles" = phaseRaw;
  const regionsParam = (request.nextUrl.searchParams.get("regions") ?? "").trim();
  let regionKeys: V10EnsembleRegionKey[] | undefined;
  if (request.nextUrl.searchParams.has("regions")) {
    const rawList = regionsParam
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const invalidRegions = rawList.filter(
      (s) => !ALLOWED_V10_REGION_KEYS.has(s as V10EnsembleRegionKey),
    );
    if (rawList.length === 0 || invalidRegions.length > 0) {
      return NextResponse.json(
        {
          ok: false,
          error: "UNSUPPORTED_OR_EMPTY_REGIONS",
          invalidRegions,
        },
        { status: 422 },
      );
    }
    regionKeys = Array.from(new Set(rawList)).sort() as V10EnsembleRegionKey[];
  }
  const force = request.nextUrl.searchParams.get("force") === "1";
  const periodKey = resolvePeriodKeyForCadence(cadence);
  const scheduledDateKst = (request.nextUrl.searchParams.get("scheduledDate") ?? todayKst()).trim();
  const cycleId = resolveCycleIdForCadence(cadence, periodKey, scheduledDateKst);
  const supabase = createServiceClient();

  try {
    if (!force) {
      const normalizedRegionsSlug = regionKeys ? regionKeys.join(",") : "active";
      const slotKey = `newsletter-ensemble-batch:${phase}:${normalizedRegionsSlug}`;
      const slot = await acquireCronIdempotencySlot(
        supabase,
        slotKey,
        cycleId,
      );
      if (!slot.acquired) {
        return NextResponse.json({
          ok: true,
          skipped: "DUPLICATE_SLOT",
          cadence,
          phase,
          periodKey,
          cycleId,
        });
      }
    }

    const result = await runV10EnsembleBatchPipeline(supabase, {
      cadence,
      periodKey,
      cycleId,
      phase,
      force,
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
      v11NewsroomEnabled: isV11NewsroomEnabled(),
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
