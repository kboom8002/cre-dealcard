/**
 * src/domain/qa/market-freshness-evaluator.ts
 *
 * Pure deterministic evaluator for `qa:market:freshness` (5 live DB health checks).
 * Zero network or Node-only imports so unit tests run cleanly offline.
 */

import { isCreRelevantArticle } from "@/domain/magazine/news-channels";

export interface FreshnessCheckResult {
  id:
    | "CHECK_1_NEWS_QUALITY"
    | "CHECK_2_TX_FRESHNESS"
    | "CHECK_3_MACRO_INTEGRITY"
    | "CHECK_4_RENTAL_CLEANLINESS"
    | "CHECK_5_ENSEMBLE_V11_HEALTH";
  pass: boolean;
  summary: string;
  details?: string[];
}

export interface FreshnessReport {
  overallPass: boolean;
  passedCount: number;
  totalChecks: number;
  checks: FreshnessCheckResult[];
}

export interface MarketFreshnessInput {
  nowIso: string;
  news72hCount: number;
  recentNews30: Array<{ title?: string | null; summary?: string | null; topic?: string | null; url?: string | null }>;
  latestTxDate: string | null;
  recent30dValidWholeTxCount: number;
  macroRows: Array<{
    series_code?: string | null;
    region_key?: string | null;
    period_type?: string | null;
    period_label?: string | null;
    value?: number | string | null;
    fetched_at?: string | null;
  }>;
  recentRentals50: Array<{ id?: string | null; region?: string | null; source?: string | null }>;
  recentEnsembles7d: Array<{
    cadence?: string | null;
    region_key?: string | null;
    quality_status?: string | null;
    grounding_context?: string | null;
  }>;
  recentHealthLogs48h: Array<{
    collector_name?: string | null;
    status?: string | null;
    ran_at?: string | null;
  }>;
  requiredRegions?: readonly string[];
}

const DEFAULT_REQUIRED_REGIONS = [
  "gbd",
  "seongsu",
  "mapo",
  "cbd",
  "ybd",
  "songpa",
  "bundang",
  "seoul_all",
] as const;

const MONITORED_MONTHLY_SERIES = new Set([
  "BOK_BASE_RATE",
  "BOK_CORP_LOAN_NEW",
  "BOK_KTB_3Y",
]);

const POLLUTED_RENTAL_SOURCE_RE = /(?:\.\.\.|…|%|^\[|투표지|오늘의\s*신문|먼데이\s*시그널|삼성전자\s*반도체)/;

function isPollutedRentalSource(raw: string | null | undefined): boolean {
  const clean = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return true;
  if (clean.length > 28) return true;
  return POLLUTED_RENTAL_SOURCE_RE.test(clean);
}

function diffDaysUtc(nowMs: number, dateStr: string | null | undefined): number {
  if (!dateStr) return Number.POSITIVE_INFINITY;
  const ms = Date.parse(dateStr.length === 10 ? `${dateStr}T00:00:00Z` : dateStr);
  if (!Number.isFinite(ms)) return Number.POSITIVE_INFINITY;
  return (nowMs - ms) / 86_400_000;
}

export function evaluateMarketFreshness(input: MarketFreshnessInput): FreshnessReport {
  const nowMs = Date.parse(input.nowIso);
  const requiredRegions = input.requiredRegions ?? DEFAULT_REQUIRED_REGIONS;
  const checks: FreshnessCheckResult[] = [];

  // ── CHECK 1: external_news freshness & CRE relevance >= 85% ──
  const newsSample = input.recentNews30;
  const creRelevantCount = newsSample.filter((n) => isCreRelevantArticle(n)).length;
  const relevanceRatio = newsSample.length > 0 ? creRelevantCount / newsSample.length : 0;
  const c1Pass = input.news72hCount >= 10 && newsSample.length > 0 && relevanceRatio >= 0.85;
  const irrelevantTitles = newsSample
    .filter((n) => !isCreRelevantArticle(n))
    .slice(0, 5)
    .map((n) => String(n.title ?? "").slice(0, 60));
  checks.push({
    id: "CHECK_1_NEWS_QUALITY",
    pass: c1Pass,
    summary: `72h=${input.news72hCount}건 (기준≥10), CRE적합=${creRelevantCount}/${newsSample.length} (${(relevanceRatio * 100).toFixed(1)}%, 기준≥85%)`,
    ...(c1Pass ? {} : { details: irrelevantTitles }),
  });

  // ── CHECK 2: external_transactions freshness <= 14d & 30d valid count >= 10 ──
  const txLagDays = diffDaysUtc(nowMs, input.latestTxDate);
  const c2Pass = txLagDays <= 14 && input.recent30dValidWholeTxCount >= 10;
  checks.push({
    id: "CHECK_2_TX_FRESHNESS",
    pass: c2Pass,
    summary: `최신거래일=${input.latestTxDate ?? "없음"} (지연 ${Number.isFinite(txLagDays) ? txLagDays.toFixed(1) : "∞"}일, 기준≤14일), 최근30일 통건물=${input.recent30dValidWholeTxCount}건 (기준≥10)`,
  });

  // ── CHECK 3: market_macro_series format, daily lag, jump outliers, fetched_at ──
  const c3Details: string[] = [];
  const legacyYmRows = input.macroRows.filter(
    (r) =>
      MONITORED_MONTHLY_SERIES.has(String(r.series_code ?? "")) &&
      /^\d{6}$/.test(String(r.period_label ?? "").trim()),
  );
  if (legacyYmRows.length > 0) {
    c3Details.push(`레거시 YYYYMM 월별 행 ${legacyYmRows.length}건 잔존`);
  }

  const dailyKtbDates = input.macroRows
    .filter((r) => String(r.series_code ?? "") === "BOK_KTB_3Y_DAILY")
    .map((r) => String(r.period_label ?? "").trim())
    .sort()
    .reverse();
  const ktbLag = diffDaysUtc(nowMs, dailyKtbDates[0] ?? null);
  if (ktbLag > 10) {
    c3Details.push(`BOK_KTB_3Y_DAILY 최신일 지연=${dailyKtbDates[0] ?? "없음"} (${Number.isFinite(ktbLag) ? ktbLag.toFixed(1) : "∞"}일 > 10일)`);
  }

  for (const code of ["BOK_BASE_RATE", "BOK_CORP_LOAN_NEW"] as const) {
    const series = input.macroRows
      .filter((r) => String(r.series_code ?? "") === code)
      .map((r) => {
        const raw = String(r.period_label ?? "").trim();
        const norm = /^\d{6}$/.test(raw) ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}` : raw;
        return { norm, value: Number(r.value), fetchedAt: String(r.fetched_at ?? "") };
      })
      .filter((r) => /^\d{4}-\d{2}$/.test(r.norm) && Number.isFinite(r.value))
      .sort((a, b) => a.norm.localeCompare(b.norm));

    if (series.length === 0) {
      c3Details.push(`${code} 시계열 없음`);
      continue;
    }

    for (let i = 1; i < series.length; i += 1) {
      const prev = series[i - 1];
      const cur = series[i];
      const monthDiff =
        (Number(cur.norm.slice(0, 4)) - Number(prev.norm.slice(0, 4))) * 12 +
        (Number(cur.norm.slice(5, 7)) - Number(prev.norm.slice(5, 7)));
      if (monthDiff === 1 && Math.abs(cur.value - prev.value) > 1.0) {
        c3Details.push(`${code} 급변 이상치: ${prev.norm}(${prev.value}) -> ${cur.norm}(${cur.value})`);
      }
    }

    const latestFetched = series
      .map((s) => s.fetchedAt)
      .filter(Boolean)
      .sort()
      .reverse()[0] ?? null;
    const fetchedLag = diffDaysUtc(nowMs, latestFetched);
    if (fetchedLag > 10) {
      c3Details.push(`${code} 최신 fetched_at 지연 (${latestFetched ?? "없음"}, ${Number.isFinite(fetchedLag) ? fetchedLag.toFixed(1) : "∞"}일 > 10일)`);
    }
  }

  checks.push({
    id: "CHECK_3_MACRO_INTEGRITY",
    pass: c3Details.length === 0,
    summary:
      c3Details.length === 0
        ? `YYYYMM 0건 · KTB3Y 지연 ${ktbLag.toFixed(1)}일 · 이상치 0건 · fetched_at 정상`
        : `위반 ${c3Details.length}건`,
    ...(c3Details.length > 0 ? { details: c3Details } : {}),
  });

  // ── CHECK 4: rental_market_data source cleanliness (0 polluted) ──
  const pollutedRentals = input.recentRentals50.filter((r) => isPollutedRentalSource(r.source));
  const c4Pass = pollutedRentals.length === 0;
  checks.push({
    id: "CHECK_4_RENTAL_CLEANLINESS",
    pass: c4Pass,
    summary: `최근 ${input.recentRentals50.length}건 중 source 오염=${pollutedRentals.length}건 (기준=0건)`,
    ...(c4Pass
      ? {}
      : {
          details: pollutedRentals
            .slice(0, 5)
            .map((r) => `${r.region ?? "?"}: ${String(r.source ?? "").slice(0, 60)}`),
        }),
  });

  // ── CHECK 5: newsletter_master_ensembles v11.5 verified >= 90%, >=16 rows, 8-region coverage, v11 health ok ──
  const c5Details: string[] = [];
  const totalEns = input.recentEnsembles7d.length;
  const verifiedEnsAll = input.recentEnsembles7d.filter((e) => e.quality_status === "verified");
  const isV115Row = (e: { grounding_context?: string | null }): boolean => {
    const ctx = String(e.grounding_context ?? "");
    return ctx.includes("cre-edition/11.5") || ctx.includes('"v11.5"');
  };
  const v115Rows = input.recentEnsembles7d.filter(isV115Row);
  const v115Verified = v115Rows.filter((e) => e.quality_status === "verified");
  const v115Ratio = v115Rows.length > 0 ? v115Verified.length / v115Rows.length : 0;
  if (v115Rows.length < 16) {
    c5Details.push(`최근7일 v11.5 앙상블 건수 부족=${v115Rows.length}건 (< 16건)`);
  }
  if (v115Rows.length === 0 || v115Ratio < 0.9) {
    c5Details.push(`최근7일 v11.5 verified 비율=${v115Verified.length}/${v115Rows.length} (${(v115Ratio * 100).toFixed(1)}% < 90%)`);
  }

  for (const cadence of ["daily", "weekly"] as const) {
    const covered = new Set(
      verifiedEnsAll.filter((e) => e.cadence === cadence).map((e) => String(e.region_key ?? "")),
    );
    const missing = requiredRegions.filter((rk) => !covered.has(rk));
    if (missing.length > 0) {
      c5Details.push(`${cadence} verified 권역 누락(${covered.size}/${requiredRegions.length}): ${missing.join(",")}`);
    }
  }

  const v11OkLogs = input.recentHealthLogs48h.filter(
    (l) =>
      String(l.collector_name ?? "").startsWith("v11-ensemble-batch-") &&
      l.status === "ok",
  );
  if (v11OkLogs.length === 0) {
    c5Details.push("최근48h collector_health_logs 내 v11-ensemble-batch-* ok 기록 0건");
  }

  checks.push({
    id: "CHECK_5_ENSEMBLE_V11_HEALTH",
    pass: c5Details.length === 0,
    summary: `v11.5 verified=${v115Verified.length}/${v115Rows.length} (${(v115Ratio * 100).toFixed(1)}%), 전체7d=${verifiedEnsAll.length}/${totalEns}, v11 ok로그=${v11OkLogs.length}건`,
    ...(c5Details.length > 0 ? { details: c5Details } : {}),
  });

  const passedCount = checks.filter((c) => c.pass).length;
  return {
    overallPass: passedCount === checks.length,
    passedCount,
    totalChecks: checks.length,
    checks,
  };
}
