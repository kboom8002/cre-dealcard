import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth-guard";
import { createServiceClient } from "@/lib/supabase/service";
import { STANDARD_REGION_SPECS } from "@/domain/external/collector-regions";
import { createModuleLogger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const log = createModuleLogger("admin-newsletter-health");

export interface NewsletterHealthAlert {
  severity: "critical" | "warning";
  code: string;
  message: string;
}

/**
 * GET /api/admin/newsletter-health
 *
 * 뉴스레터 파이프라인 자가관측(Self-Observability) 헬스 API (S-E4):
 * - 100% Write-Only였던 `collector_health_logs`를 관리자 관측 지표로 승격
 * - 최근 48h 권역별 기사 공급량·공공 KOGL-1 비중·거시 시계열(ECOS/R-ONE/SEMAS) 현황·발송 큐 적체 상태를 단일 JSON으로 집계
 * - Zero-PII (집계 수치·코드·타임스탬프만 반환)
 */
export async function GET(req: NextRequest) {
  const guard = await requireRole(req, ["admin"]);
  if (guard.error) return guard.error;

  const supabase = createServiceClient();
  const nowMs = Date.now();
  const cutoff48h = new Date(nowMs - 48 * 60 * 60 * 1000).toISOString();

  try {
    const [newsRes, macroRes, logsRes, queueRes] = await Promise.all([
      supabase
        .from("external_news")
        .select("regions, source_tier, created_at")
        .gte("created_at", cutoff48h)
        .limit(1000),
      supabase
        .from("market_macro_series")
        .select("provider, period_label")
        .order("period_label", { ascending: false })
        .limit(500),
      supabase
        .from("collector_health_logs")
        .select("collector_name, status, fetched_count, inserted_count, error_count, duration_ms, created_at")
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("magazine_dispatch_logs")
        .select("status, created_at")
        .in("status", ["pending_worker", "queued", "retryable"])
        .order("created_at", { ascending: true })
        .limit(500),
    ]);

    const alerts: NewsletterHealthAlert[] = [];

    // 1) 최근 48시간 뉴스 권역/티어 집계
    const newsRows = (newsRes.data ?? []) as Array<{
      regions?: string[] | null;
      source_tier?: string | null;
    }>;
    const byRegion: Record<string, number> = {};
    for (const spec of STANDARD_REGION_SPECS.slice(0, 7)) {
      byRegion[spec.key] = 0;
    }
    let officialKogl1Count = 0;
    for (const row of newsRows) {
      if (row.source_tier === "official_kogl1") officialKogl1Count += 1;
      const regs = Array.isArray(row.regions) ? row.regions : [];
      for (const r of regs) {
        if (r in byRegion) byRegion[r] += 1;
      }
    }
    const total48h = newsRows.length;
    const officialKogl1RatioPct =
      total48h > 0 ? Number(((officialKogl1Count / total48h) * 100).toFixed(1)) : 0;

    const starvedRegions = Object.entries(byRegion)
      .filter(([, cnt]) => cnt < 2)
      .map(([rk]) => rk);
    if (starvedRegions.length > 0) {
      alerts.push({
        severity: starvedRegions.length >= 4 ? "critical" : "warning",
        code: "REGION_48H_STARVATION",
        message: `최근 48시간 신규 기사 2건 미만 권역: ${starvedRegions.join(", ")}`,
      });
    }
    if (total48h >= 10 && officialKogl1RatioPct < 10) {
      alerts.push({
        severity: "warning",
        code: "KOGL1_LOW_RATIO",
        message: `최근 48시간 공공 1차(KOGL-1) 기사 비중이 ${officialKogl1RatioPct}%로 목표(10%+) 미만입니다.`,
      });
    }

    // 2) 거시 시계열(ECOS · R-ONE · SEMAS) 현황
    const macroRows = (macroRes.data ?? []) as Array<{
      provider?: string | null;
      period_label?: string | null;
    }>;
    const macroByProvider: Record<string, { count: number; latestPeriod: string | null }> = {
      bok_ecos: { count: 0, latestPeriod: null },
      reb_rone: { count: 0, latestPeriod: null },
      semas: { count: 0, latestPeriod: null },
    };
    for (const row of macroRows) {
      const p = String(row.provider ?? "").trim();
      if (!p) continue;
      if (!macroByProvider[p]) {
        macroByProvider[p] = { count: 0, latestPeriod: null };
      }
      macroByProvider[p].count += 1;
      const period = typeof row.period_label === "string" ? row.period_label : null;
      if (period && (!macroByProvider[p].latestPeriod || period > macroByProvider[p].latestPeriod!)) {
        macroByProvider[p].latestPeriod = period;
      }
    }
    if (macroByProvider.semas.count === 0) {
      alerts.push({
        severity: "warning",
        code: "SEMAS_ZERO_ROWS",
        message: "소상공인진흥공단(SEMAS) 시계열 적재 행이 0건입니다. API 키·응답 스키마를 확인하세요.",
      });
    }
    if (macroByProvider.reb_rone.count === 0 || macroByProvider.bok_ecos.count === 0) {
      alerts.push({
        severity: "critical",
        code: "MACRO_CORE_SERIES_EMPTY",
        message: "한국은행 ECOS 또는 한국부동산원 R-ONE 핵심 시계열이 비어 있습니다.",
      });
    }

    // 3) 발송 큐 적체 현황
    const queueRows = (queueRes.data ?? []) as Array<{
      status?: string | null;
      created_at?: string | null;
    }>;
    const pendingCount = queueRows.length;
    const oldestCreatedMs =
      queueRows.length > 0 && queueRows[0].created_at
        ? Date.parse(queueRows[0].created_at)
        : NaN;
    const oldestPendingMinutes = Number.isFinite(oldestCreatedMs)
      ? Math.max(0, Math.round((nowMs - oldestCreatedMs) / 60_000))
      : 0;
    if (pendingCount > 0 && oldestPendingMinutes >= 15) {
      alerts.push({
        severity: oldestPendingMinutes >= 60 ? "critical" : "warning",
        code: "DISPATCH_QUEUE_BACKLOG",
        message: `발송 대기 큐 ${pendingCount}건 중 최장 대기 ${oldestPendingMinutes}분 경과`,
      });
    }

    // 4) 최근 수집기 헬스 로그
    const recentCollectorLogs = (logsRes.data ?? []) as Array<{
      collector_name?: string;
      status?: string;
      fetched_count?: number;
      inserted_count?: number;
      error_count?: number;
      duration_ms?: number;
      created_at?: string;
    }>;
    const recentFailedCollectors = recentCollectorLogs.filter(
      (l) => l.status === "error" || (typeof l.error_count === "number" && l.error_count > 0),
    );
    if (recentFailedCollectors.length > 0) {
      alerts.push({
        severity: "warning",
        code: "COLLECTOR_ERRORS",
        message: `최근 수집기 실행 로그 중 오류 발생 ${recentFailedCollectors.length}건`,
      });
    }

    const overallStatus = alerts.some((a) => a.severity === "critical")
      ? "critical"
      : alerts.length > 0
        ? "degraded"
        : "healthy";

    return NextResponse.json({
      status: overallStatus,
      checkedAt: new Date(nowMs).toISOString(),
      alerts,
      news48h: {
        total: total48h,
        officialKogl1Count,
        officialKogl1RatioPct,
        byRegion,
      },
      macroSeries: macroByProvider,
      dispatchQueue: {
        pendingCount,
        oldestPendingMinutes,
      },
      recentCollectorLogs,
    });
  } catch (err) {
    log.error("[admin/newsletter-health] Failed to compute pipeline health:", err);
    return NextResponse.json(
      { error: "뉴스레터 헬스 집계 중 오류가 발생했습니다." },
      { status: 500 },
    );
  }
}
