import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { acquireCronIdempotencySlot, verifyCronRequest } from "@/lib/security/cron-auth";
import { isV10EnsembleBatchEnabled, isV11NewsroomEnabled } from "@/lib/magazine/send-flags";
import { runV10EnsembleBatchPipeline } from "@/domain/magazine/v10-ensemble-batch";
import { runV11LiveEditionGeneration } from "@/domain/magazine/v11/v11-live-batch";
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

    const v11Enabled = isV11NewsroomEnabled();
    const v11Results: Array<{
      regionKey: string;
      status: string;
      totalTokens: number;
      repaired: boolean;
      g16Blocks: number;
      g710Blocks: number;
      error?: string;
    }> = [];

    if (
      v11Enabled &&
      cadence !== "special" &&
      (phase === "all" || phase === "ensembles")
    ) {
      const v11Targets: V10EnsembleRegionKey[] =
        regionKeys && regionKeys.length > 0 ? regionKeys : ["gbd"];
      for (const rk of v11Targets.slice(0, 2)) {
        try {
          const v11Res = await runV11LiveEditionGeneration({
            supabase,
            cadence,
            regionKey: rk,
            audience: "buyer",
            periodKey,
          });
          v11Results.push({
            regionKey: rk,
            status: v11Res.status,
            totalTokens: v11Res.totalTokens,
            repaired: v11Res.repaired,
            g16Blocks: v11Res.g01To06.blockCount,
            g710Blocks: v11Res.g07To10.blockCount,
          });
          if (v11Res.status === "verified") {
            const unitIssuesSnapshot = Array.isArray(v11Res.editionContentPatch.unitIssues)
              ? v11Res.editionContentPatch.unitIssues
              : [];
            const briefingLines = v11Res.artifact.draft.briefing.map((b) => b.text);
            await supabase
              .from("newsletter_master_ensembles")
              .upsert(
                {
                  cadence,
                  period_key: periodKey,
                  region_key: rk,
                  audience_role: "buyer",
                  tone_stance: "neutral",
                  headline: v11Res.artifact.draft.cover.title.text,
                  alternative_headlines: [],
                  briefing_bullets: briefingLines,
                  default_atom_ids: [],
                  unit_issues_snapshot: unitIssuesSnapshot,
                  grounding_context: JSON.stringify(v11Res.editionContentPatch.v11ArtifactMeta ?? {}),
                  quality_status: "verified",
                  s0_violations: 0,
                  s1_violations: 0,
                  verified_at: new Date().toISOString(),
                },
                { onConflict: "cadence,period_key,region_key,audience_role,tone_stance" },
              );
          }
        } catch (v11Err) {
          const errMsg = v11Err instanceof Error ? v11Err.message : String(v11Err);
          log.warn("[cron/newsletter-ensemble-batch] v11.5 generation fell back to v10", { regionKey: rk, error: errMsg });
          v11Results.push({
            regionKey: rk,
            status: "fallback_v10",
            totalTokens: 0,
            repaired: false,
            g16Blocks: 0,
            g710Blocks: 0,
            error: errMsg.slice(0, 180),
          });
        }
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
      v11Enabled,
      v11Results,
      atomsVerified: result.atomsVerified,
      ensemblesVerified: result.ensemblesVerified,
      totalTokens: result.totalTokens,
      durationMs: result.durationMs,
    });

    return NextResponse.json({
      ok: true,
      phase,
      v11NewsroomEnabled: v11Enabled,
      v11Results,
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
