import { NextRequest, NextResponse } from "next/server";
import { reportCronError } from "@/lib/observability/cron-error-report";
import { createServiceClient } from "@/lib/supabase/service";
import { acquireCronIdempotencySlot, verifyCronRequest } from "@/lib/security/cron-auth";
import { isV10EnsembleBatchEnabled, isV11NewsroomEnabled } from "@/lib/magazine/send-flags";
import { runV10EnsembleBatchPipeline } from "@/domain/magazine/v10-ensemble-batch";
import { recordCollectorHealth } from "@/domain/external/cadence-rollup";
import {
  prepareSharedV12CycleContext,
  runV11LiveEditionGeneration,
} from "@/domain/magazine/v11/v11-live-batch";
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
    const v11Enabled = isV11NewsroomEnabled();
    const normalizedRegionsSlug = regionKeys ? regionKeys.join(",") : "active";
    const slotKey = `newsletter-ensemble-batch:${phase}:${normalizedRegionsSlug}`;

    // v10 폴백 경로에서만 선행 슬롯 점유; v12 경로는 기검증 행 단위로 부분 재시도를 허용하고 전체 성공 시에만 슬롯을 확정한다.
    if (!force && (!v11Enabled || cadence === "special")) {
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

      // 이미 verified된 (region_key, audience_role) 조합은 재실행 시 건너뛰어 타임아웃 부분 실패 후 안전한 복구를 보장한다.
      const alreadyVerifiedPairs = new Set<string>();
      if (!force) {
        const { data: existingVerified } = await supabase
          .from("newsletter_master_ensembles")
          .select("region_key, audience_role")
          .eq("cadence", cadence)
          .eq("period_key", periodKey)
          .in("region_key", v11Targets)
          .in("audience_role", audiences)
          .eq("tone_stance", "neutral")
          .eq("quality_status", "verified");
        for (const r of existingVerified ?? []) {
          alreadyVerifiedPairs.add(`${r.region_key}:${r.audience_role}`);
        }
      }

      const tasks: Array<{ rk: V10EnsembleRegionKey; audience: "buyer" | "owner" }> = [];
      for (const rk of v11Targets) {
        for (const audience of audiences) {
          if (!force && alreadyVerifiedPairs.has(`${rk}:${audience}`)) continue;
          tasks.push({ rk, audience });
        }
      }

      if (tasks.length === 0) {
        return NextResponse.json({
          ok: true,
          skipped: "ALREADY_VERIFIED_FOR_PERIOD",
          engine: "v12-3way-consensus",
          cadence,
          phase,
          periodKey,
          regions: v11Targets,
        });
      }

      // 8권역 EditionPlanner 공동 편성 + buyer/owner 단일 DB 스냅샷 & 단일 원문 보강 캐시 1회 준비
      const sharedCycleContext = await prepareSharedV12CycleContext({
        supabase,
        cadence,
        periodKey,
        regionKeys: v11Targets,
        ignoreCurrentPeriodHistory: force,
      });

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

      // 한 번에 모두 병렬 실행해 300초 한도 안에 끝낸다(슬롯당 2~3권역 × 2독자 = 4~6건).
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
                sharedCycleContext,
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
                      engine: "v12-3way-consensus",
                      g11BlockCodes,
                      marketDataStrip: v11Res.artifact.draft.marketDataStrip ?? null,
                      outlinkHeadlines: v11Res.artifact.draft.outlinkHeadlines ?? [],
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

      // 모든 대상 슬롯이 실패 없이 verified 완료된 경우에만 멱등 슬롯을 확정한다(부분 실패 시 재시도 허용).
      if (!force && rejectedCount === 0 && verifiedCount > 0) {
        await acquireCronIdempotencySlot(supabase, slotKey, cycleId);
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
    await reportCronError("newsletter-ensemble-batch", err, request);
    return NextResponse.json(
      { ok: false, error: "V10_ENSEMBLE_BATCH_FAILED", detail: message },
      { status: 500 },
    );
  }
}
