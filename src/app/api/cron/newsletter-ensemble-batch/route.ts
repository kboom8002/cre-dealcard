import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { acquireCronIdempotencySlot, verifyCronRequest } from "@/lib/security/cron-auth";
import { isV10EnsembleBatchEnabled, isV11NewsroomEnabled } from "@/lib/magazine/send-flags";
import { runV10EnsembleBatchPipeline } from "@/domain/magazine/v10-ensemble-batch";
import { recordCollectorHealth } from "@/domain/external/cadence-rollup";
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
    if (v11Enabled && cadence !== "special") {
      if (phase === "atoms") {
        return NextResponse.json({
          ok: true,
          skipped: "V11_NO_SEPARATE_ATOMS_PHASE",
          v11NewsroomEnabled: true,
          cadence,
          periodKey,
        });
      }

      const startedAt = Date.now();
      const v11Targets: V10EnsembleRegionKey[] =
        regionKeys && regionKeys.length > 0 ? regionKeys.slice(0, 3) : ["gbd", "seongsu"];
      const audiences: Array<"buyer" | "owner"> = ["buyer", "owner"];
      const v11Results: Array<{
        regionKey: string;
        audience: "buyer" | "owner";
        status: string;
        totalTokens: number;
        repaired: boolean;
        g16Blocks: number;
        g710Blocks: number;
        g11Blocks: number;
        error?: string;
      }> = [];
      const warnings: string[] = [];
      let totalTokens = 0;
      let verifiedCount = 0;
      let rejectedCount = 0;

      const tasks: Array<{ rk: V10EnsembleRegionKey; audience: "buyer" | "owner" }> = [];
      for (const rk of v11Targets) {
        for (const audience of audiences) {
          tasks.push({ rk, audience });
        }
      }

      // 한 번에 모두 병렬 실행해 300초 한도 안에 끝낸다(슬롯당 2~3권역 × 2독자 = 4~6건).
      // 각 생성은 마감 시각(시작 +285초) 안에서만 LLM을 기다리며, 교정 호출은 남은 예산이 있을 때만 한다.
      const CONCURRENCY = Math.max(1, tasks.length);
      const deadlineAtMs = startedAt + 285_000;
      for (let i = 0; i < tasks.length; i += CONCURRENCY) {
        if (Date.now() - startedAt > 230_000) {
          const next = tasks[i];
          warnings.push(`TIME_BUDGET_GUARD_STOPPED_BEFORE:${next.rk}:${next.audience}`);
          break;
        }
        const chunk = tasks.slice(i, i + CONCURRENCY);
        await Promise.all(
          chunk.map(async ({ rk, audience }) => {
            try {
              const v11Res = await runV11LiveEditionGeneration({
                supabase,
                cadence,
                regionKey: rk,
                audience,
                periodKey,
                deadlineAtMs,
              });
              const s0Violations =
                v11Res.g01To06.blockCount + v11Res.g07To10.blockCount + v11Res.g11.blockCount;
              totalTokens += v11Res.totalTokens;
              v11Results.push({
                regionKey: rk,
                audience,
                status: v11Res.status,
                totalTokens: v11Res.totalTokens,
                repaired: v11Res.repaired,
                g16Blocks: v11Res.g01To06.blockCount,
                g710Blocks: v11Res.g07To10.blockCount,
                g11Blocks: v11Res.g11.blockCount,
              });

              const unitIssuesSnapshot = Array.isArray(v11Res.editionContentPatch.unitIssues)
                ? v11Res.editionContentPatch.unitIssues
                : [];
              const monthlyCharts =
                cadence === "monthly" && Array.isArray(v11Res.editionContentPatch.monthlyCharts)
                  ? v11Res.editionContentPatch.monthlyCharts
                  : null;
              const briefingLines = v11Res.artifact.draft.briefing.map((b) => b.text);
              const g11BlockCodes = v11Res.g11.findings
                .filter((f) => f.severity === "BLOCK")
                .map((f) => f.code);
              const qualityStatus = v11Res.status === "verified" ? "verified" : "rejected";

              if (qualityStatus === "verified") {
                verifiedCount += 1;
              } else {
                rejectedCount += 1;
                warnings.push(
                  `V11_HELD:${rk}:${audience}:G16=${v11Res.g01To06.blockCount},G710=${v11Res.g07To10.blockCount},G11=${v11Res.g11.blockCount}`,
                );
              }

              // Protect existing verified row from being overwritten by a newly held/rejected attempt
              if (qualityStatus === "rejected") {
                const { data: existing } = await supabase
                  .from("newsletter_master_ensembles")
                  .select("quality_status")
                  .eq("cadence", cadence)
                  .eq("period_key", periodKey)
                  .eq("region_key", rk)
                  .eq("audience_role", audience)
                  .eq("tone_stance", "neutral")
                  .maybeSingle();
                if (existing?.quality_status === "verified") {
                  return;
                }
              }

              await supabase
                .from("newsletter_master_ensembles")
                .upsert(
                  {
                    cadence,
                    period_key: periodKey,
                    region_key: rk,
                    audience_role: audience,
                    tone_stance: "neutral",
                    headline: v11Res.artifact.draft.cover.title.text,
                    alternative_headlines: [],
                    briefing_bullets: briefingLines,
                    default_atom_ids: [],
                    unit_issues_snapshot: unitIssuesSnapshot,
                    monthly_charts: monthlyCharts,
                    grounding_context: JSON.stringify({
                      ...(v11Res.editionContentPatch.v11ArtifactMeta &&
                      typeof v11Res.editionContentPatch.v11ArtifactMeta === "object"
                        ? (v11Res.editionContentPatch.v11ArtifactMeta as Record<string, unknown>)
                        : {}),
                      engine: "v11.5",
                      g11BlockCodes,
                    }),
                    quality_status: qualityStatus,
                    s0_violations: s0Violations,
                    s1_violations: 0,
                    verified_at: qualityStatus === "verified" ? new Date().toISOString() : null,
                  },
                  { onConflict: "cadence,period_key,region_key,audience_role,tone_stance" },
                );
            } catch (v11Err) {
              const errMsg = v11Err instanceof Error ? v11Err.message : String(v11Err);
              rejectedCount += 1;
              warnings.push(`V11_ERR:${rk}:${audience}:${errMsg.slice(0, 120)}`);
              log.warn("[cron/newsletter-ensemble-batch] v11.5 generation error", {
                regionKey: rk,
                audience,
                error: errMsg,
              });
              v11Results.push({
                regionKey: rk,
                audience,
                status: "error",
                totalTokens: 0,
                repaired: false,
                g16Blocks: 0,
                g710Blocks: 0,
                g11Blocks: 0,
                error: errMsg.slice(0, 180),
              });
            }
          }),
        );
      }

      const durationMs = Date.now() - startedAt;
      const healthStatus: "ok" | "warn" | "error" =
        verifiedCount === 0 && rejectedCount > 0
          ? "error"
          : rejectedCount > 0 || warnings.length > 0
            ? "warn"
            : "ok";

      await recordCollectorHealth(supabase, {
        collectorName: `v11-ensemble-batch-${cadence}`,
        status: healthStatus,
        metrics: {
          cadence,
          periodKey,
          regions: v11Targets,
          verifiedCount,
          rejectedCount,
          repairedCount: v11Results.filter((r) => r.repaired).length,
          totalTokens,
        },
        warnings,
        durationMs,
      });

      log.info("[cron/newsletter-ensemble-batch] v11.5 Completed", {
        cadence,
        phase,
        regions: v11Targets,
        periodKey,
        verifiedCount,
        rejectedCount,
        totalTokens,
        durationMs,
      });

      return NextResponse.json({
        ok: true,
        engine: "v11.5",
        phase,
        cadence,
        periodKey,
        v11NewsroomEnabled: true,
        verifiedCount,
        rejectedCount,
        totalTokens,
        durationMs,
        warnings,
        v11Results,
      });
    }

    // Emergency rollback path ONLY (V11_NEWSROOM_ENABLED=false or cadence=special)
    const result = await runV10EnsembleBatchPipeline(supabase, {
      cadence,
      periodKey,
      cycleId,
      phase,
      force,
      ...(regionKeys && regionKeys.length > 0 ? { regionKeys } : {}),
    });

    log.info("[cron/newsletter-ensemble-batch] v10 fallback Completed", {
      cadence,
      phase,
      regionKeys,
      periodKey,
      v11Enabled,
      atomsVerified: result.atomsVerified,
      ensemblesVerified: result.ensemblesVerified,
      totalTokens: result.totalTokens,
      durationMs: result.durationMs,
    });

    return NextResponse.json({
      ok: true,
      engine: "v10",
      phase,
      v11NewsroomEnabled: v11Enabled,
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
