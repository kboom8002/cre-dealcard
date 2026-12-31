/**
 * @file src/domain/magazine/v10-ensemble-repository.ts
 * @description CRE DealCard v10 공용 이슈 원자(`newsletter_issue_atoms`) 및 마스터 앙상블(`newsletter_master_ensembles`) DB 어댑터.
 *              Rule 12: SupabaseClient를 인자로 받아 도메인 순수성을 유지하며, 마이그레이션 전(42P01/PGRST205)에도 안전 폴백한다.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { AxiosUnitIssue, MonthlyRegionalChart, PostItTone } from "./types";
import {
  resolveCanonicalPublisherDisplay,
  type SpecificNewsChannelId,
} from "./news-channels";
import type {
  V10ActionVariantMap,
  V10AudienceRole,
  V10EndingTagMap,
  V10EnsembleCadence,
  V10EnsembleRegionKey,
  V10IssueAtomRecord,
  V10IssueAtomSource,
  V10MasterEnsembleRecord,
  V10QualityStatus,
  V10ToneStance,
} from "./v10-ensemble-types";

function isMissingRelationErr(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    err.code === "PGRST202" ||
    /does not exist|schema cache|Could not find/i.test(String(err.message ?? ""))
  );
}

function mapAtomRow(row: Record<string, unknown>): V10IssueAtomRecord {
  const invariantSummary =
    row.invariant_summary && typeof row.invariant_summary === "object"
      ? (row.invariant_summary as Record<string, unknown>)
      : {};
  const shaFromCol =
    typeof row.fact_line_sha256 === "string" ? row.fact_line_sha256.trim() : "";
  const shaFromSummary =
    typeof invariantSummary.factLineSha256 === "string"
      ? invariantSummary.factLineSha256.trim()
      : "";
  const factLineSha256 = shaFromCol || shaFromSummary || undefined;
  return {
    id: String(row.id ?? ""),
    cadence: String(row.cadence ?? "weekly") as V10EnsembleCadence,
    periodKey: String(row.period_key ?? ""),
    eventClusterId: String(row.event_cluster_id ?? ""),
    channel: String(row.channel ?? "real_estate") as SpecificNewsChannelId,
    memoTone: String(row.memo_tone ?? "sky") as PostItTone,
    regions: Array.isArray(row.regions) ? row.regions.map(String) : [],
    licenseKind: String(row.license_kind ?? "publisher_link_only"),
    sources: Array.isArray(row.sources) ? (row.sources as V10IssueAtomSource[]) : [],
    claimIr:
      row.claim_ir && typeof row.claim_ir === "object"
        ? (row.claim_ir as Record<string, unknown>)
        : {},
    title: String(row.title ?? ""),
    factLine: String(row.fact_line ?? ""),
    ...(factLineSha256 ? { factLineSha256 } : {}),
    actionVariants: (row.action_variants && typeof row.action_variants === "object"
      ? row.action_variants
      : {
          buyer: { positive: "", neutral: "", negative: "" },
          owner: { positive: "", neutral: "", negative: "" },
        }) as V10ActionVariantMap,
    endingTags: (row.ending_tags && typeof row.ending_tags === "object"
      ? row.ending_tags
      : {}) as V10EndingTagMap,
    qualityStatus: String(row.quality_status ?? "draft") as V10QualityStatus,
    invariantSummary,
    sourcePublishedAt:
      typeof row.source_published_at === "string" ? row.source_published_at : null,
  };
}

function extractMarketDataStripFromGrounding(raw: unknown): V10MasterEnsembleRecord["marketDataStrip"] {
  if (typeof raw !== "string" || !raw.trim().startsWith("{")) return null;
  try {
    const parsed = JSON.parse(raw) as { marketDataStrip?: V10MasterEnsembleRecord["marketDataStrip"] };
    if (
      parsed.marketDataStrip &&
      typeof parsed.marketDataStrip === "object" &&
      Array.isArray(parsed.marketDataStrip.rows) &&
      parsed.marketDataStrip.rows.length > 0
    ) {
      return parsed.marketDataStrip;
    }
  } catch {
    // ignore legacy non-JSON grounding strings
  }
  return null;
}

function extractOutlinkHeadlinesFromGrounding(raw: unknown): V10MasterEnsembleRecord["outlinkHeadlines"] {
  if (typeof raw !== "string" || !raw.trim().startsWith("{")) return [];
  try {
    const parsed = JSON.parse(raw) as { outlinkHeadlines?: unknown };
    if (!Array.isArray(parsed.outlinkHeadlines)) return [];
    return parsed.outlinkHeadlines
      .filter(
        (item): item is NonNullable<V10MasterEnsembleRecord["outlinkHeadlines"]>[number] =>
          Boolean(
            item &&
              typeof item === "object" &&
              typeof (item as Record<string, unknown>).title === "string" &&
              typeof (item as Record<string, unknown>).publisher === "string" &&
              /^https?:\/\//i.test(String((item as Record<string, unknown>).url ?? "")),
          ),
      )
      .map((item) => ({
        ...item,
        publisher: resolveCanonicalPublisherDisplay(item.publisher, item.url) || item.publisher,
      }));
  } catch {
    return [];
  }
}

function healUnitIssuePublishers(raw: unknown): AxiosUnitIssue[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    if (!item || typeof item !== "object") return item as AxiosUnitIssue;
    const rec = item as Record<string, unknown>;
    let next: Record<string, unknown> = rec;
    const urlStr = typeof rec.url === "string" ? rec.url : "";
    const srcStr = typeof rec.source === "string" ? rec.source : "";
    if (urlStr && srcStr) {
      const healed = resolveCanonicalPublisherDisplay(srcStr, urlStr);
      if (healed && healed !== srcStr) {
        next = { ...next, source: healed };
      }
    }
    const v115 = rec.v115 && typeof rec.v115 === "object" ? (rec.v115 as Record<string, unknown>) : null;
    if (v115 && Array.isArray(v115.sources)) {
      let changed = false;
      const healedSources = v115.sources.map((s) => {
        if (!s || typeof s !== "object") return s;
        const sr = s as Record<string, unknown>;
        const sUrl = typeof sr.url === "string" ? sr.url : "";
        const sPub = typeof sr.publisher === "string" ? sr.publisher : "";
        const healedPub = resolveCanonicalPublisherDisplay(sPub, sUrl);
        if (healedPub && healedPub !== sPub) {
          changed = true;
          return { ...sr, publisher: healedPub };
        }
        return s;
      });
      if (changed) {
        next = { ...next, v115: { ...v115, sources: healedSources } };
      }
    }
    return next as unknown as AxiosUnitIssue;
  });
}

function mapEnsembleRow(row: Record<string, unknown>): V10MasterEnsembleRecord {
  const groundingContext = String(row.grounding_context ?? "");
  return {
    id: String(row.id ?? ""),
    cadence: String(row.cadence ?? "weekly") as V10EnsembleCadence,
    periodKey: String(row.period_key ?? ""),
    regionKey: String(row.region_key ?? "seoul_all") as V10EnsembleRegionKey,
    audienceRole: String(row.audience_role ?? "buyer") as V10AudienceRole,
    toneStance: String(row.tone_stance ?? "positive") as V10ToneStance,
    headline: String(row.headline ?? ""),
    alternativeHeadlines: Array.isArray(row.alternative_headlines)
      ? row.alternative_headlines.map(String)
      : [],
    briefingBullets: Array.isArray(row.briefing_bullets)
      ? row.briefing_bullets.map(String)
      : [],
    defaultAtomIds: Array.isArray(row.default_atom_ids) ? row.default_atom_ids.map(String) : [],
    unitIssuesSnapshot: healUnitIssuePublishers(row.unit_issues_snapshot),
    monthlyCharts: Array.isArray(row.monthly_charts)
      ? (row.monthly_charts as MonthlyRegionalChart[])
      : null,
    monthlyDashboard:
      row.monthly_dashboard && typeof row.monthly_dashboard === "object"
        ? (row.monthly_dashboard as Record<string, unknown>)
        : null,
    marketDataStrip: extractMarketDataStripFromGrounding(groundingContext),
    outlinkHeadlines: extractOutlinkHeadlinesFromGrounding(groundingContext),
    groundingContext,
    qualityStatus: String(row.quality_status ?? "draft") as V10QualityStatus,
    s0Violations: Number(row.s0_violations ?? 0),
    s1Violations: Number(row.s1_violations ?? 0),
    batchRunId: typeof row.batch_run_id === "string" ? row.batch_run_id : null,
    verifiedAt: typeof row.verified_at === "string" ? row.verified_at : null,
  };
}

export async function startV10BatchRun(
  supabase: SupabaseClient,
  cadence: V10EnsembleCadence,
  periodKey: string,
): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from("newsletter_batch_runs")
      .insert({
        cadence,
        period_key: periodKey,
        status: "running",
      })
      .select("id")
      .single();
    if (error || !data) return null;
    return String((data as { id: string }).id);
  } catch {
    return null;
  }
}

export async function finishV10BatchRun(
  supabase: SupabaseClient,
  runId: string | null,
  patch: {
    status: "ok" | "partial" | "failed";
    atomsVerified: number;
    atomsRejected: number;
    ensemblesVerified: number;
    ensemblesRejected: number;
    totalTokens: number;
    durationMs: number;
    warnings: string[];
  },
): Promise<void> {
  if (!runId) return;
  try {
    await supabase
      .from("newsletter_batch_runs")
      .update({
        status: patch.status,
        atoms_verified: patch.atomsVerified,
        atoms_rejected: patch.atomsRejected,
        ensembles_verified: patch.ensemblesVerified,
        ensembles_rejected: patch.ensemblesRejected,
        total_tokens: patch.totalTokens,
        duration_ms: patch.durationMs,
        warnings: patch.warnings.slice(0, 30),
        finished_at: new Date().toISOString(),
      })
      .eq("id", runId);
  } catch {
    // ignore monitoring failure
  }
}

export async function upsertV10IssueAtoms(
  supabase: SupabaseClient,
  atoms: ReadonlyArray<Omit<V10IssueAtomRecord, "id">>,
): Promise<{ saved: V10IssueAtomRecord[]; migrationPending?: boolean; error?: string }> {
  if (atoms.length === 0) return { saved: [] };
  const payload = atoms.map((a) => ({
    cadence: a.cadence,
    period_key: a.periodKey,
    event_cluster_id: a.eventClusterId,
    channel: a.channel,
    memo_tone: a.memoTone,
    regions: a.regions,
    license_kind: a.licenseKind,
    sources: a.sources,
    claim_ir: a.claimIr,
    title: a.title,
    fact_line: a.factLine,
    action_variants: a.actionVariants,
    ending_tags: a.endingTags,
    quality_status: a.qualityStatus,
    invariant_summary: a.invariantSummary,
    source_published_at: a.sourcePublishedAt,
    updated_at: new Date().toISOString(),
  }));

  const { data, error } = await supabase
    .from("newsletter_issue_atoms")
    .upsert(payload, { onConflict: "cadence,period_key,event_cluster_id" })
    .select("*");

  if (error) {
    if (isMissingRelationErr(error)) {
      return { saved: [], migrationPending: true, error: error.message };
    }
    return { saved: [], error: error.message };
  }

  return {
    saved: Array.isArray(data)
      ? data.map((r) => mapAtomRow(r as Record<string, unknown>))
      : [],
  };
}

export async function upsertV10MasterEnsembles(
  supabase: SupabaseClient,
  ensembles: ReadonlyArray<Omit<V10MasterEnsembleRecord, "id">>,
): Promise<{
  saved: V10MasterEnsembleRecord[];
  verifiedSaved: number;
  rejectedLogged: number;
  skippedProtected: number;
  migrationPending?: boolean;
  error?: string;
}> {
  if (ensembles.length === 0) {
    return { saved: [], verifiedSaved: 0, rejectedLogged: 0, skippedProtected: 0 };
  }

  // 기존 verified 마스터가 존재할 때 신규 'rejected' 결과가 기존 verified를 덮어쓰지 않도록 보호한다.
  let filteredEnsembles = [...ensembles];
  let skippedProtected = 0;
  const rejectedOnes = filteredEnsembles.filter((e) => e.qualityStatus === "rejected");
  if (rejectedOnes.length > 0) {
    try {
      const periods = Array.from(new Set(rejectedOnes.map((r) => r.periodKey)));
      const cadences = Array.from(new Set(rejectedOnes.map((r) => r.cadence)));
      const { data: existingVerified } = await supabase
        .from("newsletter_master_ensembles")
        .select("cadence, period_key, region_key, audience_role, tone_stance, quality_status")
        .in("cadence", cadences)
        .in("period_key", periods)
        .eq("quality_status", "verified");
      if (Array.isArray(existingVerified) && existingVerified.length > 0) {
        const protectedKeys = new Set(
          existingVerified.map((r: Record<string, unknown>) =>
            `${r.cadence}|${r.period_key}|${r.region_key}|${r.audience_role}|${r.tone_stance}`,
          ),
        );
        const nextList: Array<Omit<V10MasterEnsembleRecord, "id">> = [];
        for (const e of filteredEnsembles) {
          const k = `${e.cadence}|${e.periodKey}|${e.regionKey}|${e.audienceRole}|${e.toneStance}`;
          if (e.qualityStatus === "rejected" && protectedKeys.has(k)) {
            skippedProtected += 1;
            continue;
          }
          nextList.push(e);
        }
        filteredEnsembles = nextList;
      }
    } catch {
      // ignore read guard failure on stripped mocks
    }
  }

  if (filteredEnsembles.length === 0) {
    return { saved: [], verifiedSaved: 0, rejectedLogged: 0, skippedProtected };
  }

  const payload = filteredEnsembles.map((e) => ({
    cadence: e.cadence,
    period_key: e.periodKey,
    region_key: e.regionKey,
    audience_role: e.audienceRole,
    tone_stance: e.toneStance,
    headline: e.headline,
    alternative_headlines: e.alternativeHeadlines,
    briefing_bullets: e.briefingBullets,
    default_atom_ids: e.defaultAtomIds,
    unit_issues_snapshot: e.unitIssuesSnapshot,
    monthly_charts: e.monthlyCharts,
    monthly_dashboard: e.monthlyDashboard,
    grounding_context: e.groundingContext,
    quality_status: e.qualityStatus,
    s0_violations: e.s0Violations,
    s1_violations: e.s1Violations,
    batch_run_id: e.batchRunId,
    verified_at: e.verifiedAt,
  }));

  const { data, error } = await supabase
    .from("newsletter_master_ensembles")
    .upsert(payload, {
      onConflict: "cadence,period_key,region_key,audience_role,tone_stance",
    })
    .select("*");

  if (error) {
    if (isMissingRelationErr(error)) {
      return {
        saved: [],
        verifiedSaved: 0,
        rejectedLogged: 0,
        skippedProtected,
        migrationPending: true,
        error: error.message,
      };
    }
    return {
      saved: [],
      verifiedSaved: 0,
      rejectedLogged: 0,
      skippedProtected,
      error: error.message,
    };
  }

  const savedRows = Array.isArray(data)
    ? data.map((r) => mapEnsembleRow(r as Record<string, unknown>))
    : [];
  const verifiedSaved = savedRows.filter((r) => r.qualityStatus === "verified").length;
  const rejectedLogged = savedRows.length - verifiedSaved;
  return {
    saved: savedRows,
    verifiedSaved,
    rejectedLogged,
    skippedProtected,
  };
}

function isV115EnsembleRecord(m: V10MasterEnsembleRecord): boolean {
  if (
    Array.isArray(m.unitIssuesSnapshot) &&
    m.unitIssuesSnapshot.some((u) => Boolean(u && (u as AxiosUnitIssue).v115))
  ) {
    return true;
  }
  return String(m.groundingContext ?? "").includes('"engine":"v11.5"');
}

function rankEnsembleCandidates(
  candidates: readonly V10MasterEnsembleRecord[],
  params: { regionKey: V10EnsembleRegionKey; toneStance: V10ToneStance },
): V10MasterEnsembleRecord | null {
  if (candidates.length === 0) return null;
  const sorted = [...candidates].sort((a, b) => {
    // 1) Always prefer v11.5 ensembles over legacy v10 rows
    const av = isV115EnsembleRecord(a) ? 1 : 0;
    const bv = isV115EnsembleRecord(b) ? 1 : 0;
    if (av !== bv) return bv - av;
    // 2) Exact region match
    const ar = a.regionKey === params.regionKey ? 1 : 0;
    const br = b.regionKey === params.regionKey ? 1 : 0;
    if (ar !== br) return br - ar;
    // 3) Exact tone match
    const at = a.toneStance === params.toneStance ? 1 : 0;
    const bt = b.toneStance === params.toneStance ? 1 : 0;
    if (at !== bt) return bt - at;
    // 4) Latest periodKey / verifiedAt
    const pkCmp = String(b.periodKey).localeCompare(String(a.periodKey));
    if (pkCmp !== 0) return pkCmp;
    return String(b.verifiedAt ?? "").localeCompare(String(a.verifiedAt ?? ""));
  });
  return sorted[0] ?? null;
}

/**
 * 최신 verified 마스터 앙상블 1건을 조회한다.
 * - strictScope/preferredPeriodKey 지정 시 해당 기간 일치 행만 반환하며 타 기간 자동 역류 금지.
 * - 동일 주기·권역·기간 내 v11.5 검증본과 레거시 v10 검증본이 공존할 때 v11.5 검증본을 최우선 반환한다.
 */
export async function loadVerifiedMasterEnsemble(
  supabase: SupabaseClient,
  params: {
    cadence: V10EnsembleCadence;
    regionKey: V10EnsembleRegionKey;
    audienceRole: V10AudienceRole;
    toneStance: V10ToneStance;
    preferredPeriodKey?: string | null;
    strictPeriod?: boolean;
    strictRegion?: boolean;
  },
): Promise<V10MasterEnsembleRecord | null> {
  const strictPeriod = params.strictPeriod ?? Boolean(params.preferredPeriodKey);
  const targetRegions = params.strictRegion ? [params.regionKey] : [params.regionKey, "seoul_all"];
  const targetTones =
    params.toneStance === "neutral" ? ["neutral"] : [params.toneStance, "neutral"];
  const filterScope = (rows: readonly V10MasterEnsembleRecord[]): V10MasterEnsembleRecord[] =>
    rows.filter((m) => {
      if (strictPeriod && params.preferredPeriodKey && m.periodKey !== params.preferredPeriodKey) {
        return false;
      }
      if (params.strictRegion && m.regionKey !== params.regionKey) {
        return false;
      }
      return true;
    });

  try {
    // Direct table query prefers v11.5 rows over legacy v10 rows regardless of requested tone_stance
    if (typeof supabase.from === "function") {
      let q = supabase
        .from("newsletter_master_ensembles")
        .select("*")
        .eq("cadence", params.cadence)
        .in("region_key", targetRegions)
        .eq("audience_role", params.audienceRole)
        .in("tone_stance", targetTones)
        .eq("quality_status", "verified");
      if (strictPeriod && params.preferredPeriodKey) {
        q = q.eq("period_key", params.preferredPeriodKey);
      }
      const directRes = await q.order("period_key", { ascending: false }).limit(8);
      if (!directRes.error && Array.isArray(directRes.data) && directRes.data.length > 0) {
        const mapped = filterScope(
          directRes.data.map((r) => mapEnsembleRow(r as Record<string, unknown>)),
        );
        const picked = rankEnsembleCandidates(mapped, {
          regionKey: params.regionKey,
          toneStance: params.toneStance,
        });
        if (picked) return picked;
      }
    }

    if (typeof supabase.rpc !== "function") return null;
    const { data, error } = await supabase.rpc("get_verified_master_ensemble", {
      p_cadence: params.cadence,
      p_region_key: params.regionKey,
      p_audience_role: params.audienceRole,
      p_tone_stance: params.toneStance,
      p_preferred_period_key: params.preferredPeriodKey ?? null,
    });
    if (error) {
      if (isMissingRelationErr(error)) return null;
      return null;
    }

    const rows = Array.isArray(data) ? data : data ? [data] : [];
    const filtered = filterScope(rows.map((r) => mapEnsembleRow(r as Record<string, unknown>)));
    const picked = rankEnsembleCandidates(filtered, {
      regionKey: params.regionKey,
      toneStance: params.toneStance,
    });
    if (picked) return picked;

    if (params.toneStance !== "neutral") {
      return loadVerifiedMasterEnsemble(supabase, {
        ...params,
        toneStance: "neutral",
      });
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 지정 주기의 verified 이슈 원자 풀을 조회한다.
 * strictPeriod=true(기본값: periodKey 명시 시)는 지정 기간의 원자만 반환하며 다른 기간 원자를 절대 대신 읽지 않는다.
 */
export async function loadVerifiedIssueAtoms(
  supabase: SupabaseClient,
  params: {
    cadence: V10EnsembleCadence;
    periodKey?: string | null;
    limit?: number;
    strictPeriod?: boolean;
  },
): Promise<V10IssueAtomRecord[]> {
  const strictPeriod = params.strictPeriod ?? Boolean(params.periodKey);
  try {
    const requestedLimit = params.limit ?? 30;
    const limit = Math.max(1, Math.min(requestedLimit, 500));
    if (params.periodKey) {
      const { data, error } = await supabase
        .from("newsletter_issue_atoms")
        .select("*")
        .eq("cadence", params.cadence)
        .eq("period_key", params.periodKey)
        .eq("quality_status", "verified")
        .order("source_published_at", { ascending: false, nullsFirst: false })
        .limit(limit);
      if (error) {
        if (isMissingRelationErr(error)) return [];
        if (strictPeriod) return [];
      } else if (Array.isArray(data)) {
        if (data.length > 0 || strictPeriod) {
          return data.map((r) => mapAtomRow(r as Record<string, unknown>));
        }
      }
      if (strictPeriod) return [];
    }

    const latestRes = await supabase
      .from("newsletter_issue_atoms")
      .select("period_key")
      .eq("cadence", params.cadence)
      .eq("quality_status", "verified")
      .order("period_key", { ascending: false })
      .limit(1);

    if (latestRes.error || !Array.isArray(latestRes.data) || latestRes.data.length === 0) {
      return [];
    }
    const latestPeriod = String((latestRes.data[0] as { period_key?: unknown }).period_key ?? "");
    if (!latestPeriod) return [];

    const { data, error } = await supabase
      .from("newsletter_issue_atoms")
      .select("*")
      .eq("cadence", params.cadence)
      .eq("period_key", latestPeriod)
      .eq("quality_status", "verified")
      .order("source_published_at", { ascending: false, nullsFirst: false })
      .limit(limit);

    if (error || !Array.isArray(data)) return [];
    return data.map((r) => mapAtomRow(r as Record<string, unknown>));
  } catch {
    return [];
  }
}

/**
 * 지정 기간의 모든 verified 원자를 끝까지 페이지네이션 조회한 뒤 조건부 강등 결과(대상·성공·실패 수)를 분리 반환한다 (W07).
 */
export async function loadAllVerifiedIssueAtomsForPeriod(
  supabase: SupabaseClient,
  cadence: V10EnsembleCadence,
  periodKey: string,
  pageSize = 50,
): Promise<V10IssueAtomRecord[]> {
  const out: V10IssueAtomRecord[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await supabase
      .from("newsletter_issue_atoms")
      .select("*")
      .eq("cadence", cadence)
      .eq("period_key", periodKey)
      .eq("quality_status", "verified")
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error || !Array.isArray(data) || data.length === 0) break;
    for (const r of data) {
      out.push(mapAtomRow(r as Record<string, unknown>));
    }
    if (data.length < pageSize) break;
    offset += pageSize;
    if (offset >= 1000) break;
  }
  return out;
}

export async function demoteStaleIssueAtoms(
  supabase: SupabaseClient,
  params: {
    cadence: V10EnsembleCadence;
    periodKey: string;
    ids: readonly string[];
    reasonsById?: Record<string, string>;
  },
): Promise<{ targetCount: number; purgedCount: number; failedCount: number }> {
  const ids = Array.from(new Set(params.ids.filter(Boolean)));
  if (ids.length === 0) return { targetCount: 0, purgedCount: 0, failedCount: 0 };
  let purgedCount = 0;
  let failedCount = 0;
  const nowIso = new Date().toISOString();
  const reasonsById = params.reasonsById ?? {};
  const hasExplicitReasons = Object.keys(reasonsById).length > 0;

  if (hasExplicitReasons) {
    const groups = new Map<string, string[]>();
    for (const id of ids) {
      const reason = reasonsById[id] || "STALE_PURGE";
      const list = groups.get(reason) ?? [];
      list.push(id);
      groups.set(reason, list);
    }
    for (const [reason, groupIds] of groups.entries()) {
      for (let i = 0; i < groupIds.length; i += 25) {
        const chunk = groupIds.slice(i, i + 25);
        try {
          const { data, error } = await supabase
            .from("newsletter_issue_atoms")
            .update({
              quality_status: "rejected",
              invariant_summary: {
                s0Count: 0,
                s1Count: 0,
                staleDemoted: true,
                messages: [reason],
              },
              updated_at: nowIso,
            })
            .eq("cadence", params.cadence)
            .eq("period_key", params.periodKey)
            .eq("quality_status", "verified")
            .in("id", chunk)
            .select("id");
          if (error || !Array.isArray(data)) {
            failedCount += chunk.length;
          } else {
            purgedCount += data.length;
            failedCount += Math.max(0, chunk.length - data.length);
          }
        } catch {
          failedCount += chunk.length;
        }
      }
    }
    return { targetCount: ids.length, purgedCount, failedCount };
  }

  for (let i = 0; i < ids.length; i += 25) {
    const chunk = ids.slice(i, i + 25);
    try {
      const { data, error } = await supabase
        .from("newsletter_issue_atoms")
        .update({ quality_status: "rejected", updated_at: nowIso })
        .eq("cadence", params.cadence)
        .eq("period_key", params.periodKey)
        .eq("quality_status", "verified")
        .in("id", chunk)
        .select("id");
      if (error || !Array.isArray(data)) {
        failedCount += chunk.length;
      } else {
        purgedCount += data.length;
        failedCount += Math.max(0, chunk.length - data.length);
      }
    } catch {
      failedCount += chunk.length;
    }
  }
  return { targetCount: ids.length, purgedCount, failedCount };
}

/**
 * 미검증 조합 정책(옵션 3)용: 같은 주기·권역·기간에 검증된 역할×관점 조합 목록을 반환한다.
 * 다른 권역(서울 공통 포함)·다른 기간 행은 절대 포함하지 않는다. 조회 실패 시 빈 배열.
 */
export async function listVerifiedEnsembleCombos(
  supabase: SupabaseClient,
  params: {
    cadence: V10EnsembleCadence;
    regionKey: V10EnsembleRegionKey;
    periodKey: string;
  },
): Promise<Array<{ audienceRole: V10AudienceRole; toneStance: V10ToneStance }>> {
  try {
    const { data, error } = await supabase
      .from("newsletter_master_ensembles")
      .select("audience_role, tone_stance")
      .eq("cadence", params.cadence)
      .eq("region_key", params.regionKey)
      .eq("period_key", params.periodKey)
      .eq("quality_status", "verified");
    if (error || !Array.isArray(data)) return [];
    const seen = new Set<string>();
    const out: Array<{ audienceRole: V10AudienceRole; toneStance: V10ToneStance }> = [];
    for (const row of data as Array<Record<string, unknown>>) {
      const role = String(row.audience_role ?? "");
      const tone = String(row.tone_stance ?? "");
      if ((role !== "buyer" && role !== "owner") || !["positive", "neutral", "negative"].includes(tone)) continue;
      const key = `${role}_${tone}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ audienceRole: role as V10AudienceRole, toneStance: tone as V10ToneStance });
    }
    return out;
  } catch {
    return [];
  }
}
