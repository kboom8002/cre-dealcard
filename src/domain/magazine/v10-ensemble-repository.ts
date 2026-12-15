/**
 * @file src/domain/magazine/v10-ensemble-repository.ts
 * @description CRE DealCard v10 공용 이슈 원자(`newsletter_issue_atoms`) 및 마스터 앙상블(`newsletter_master_ensembles`) DB 어댑터.
 *              Rule 12: SupabaseClient를 인자로 받아 도메인 순수성을 유지하며, 마이그레이션 전(42P01/PGRST205)에도 안전 폴백한다.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { AxiosUnitIssue, MonthlyRegionalChart, PostItTone } from "./types";
import type { SpecificNewsChannelId } from "./news-channels";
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
    invariantSummary:
      row.invariant_summary && typeof row.invariant_summary === "object"
        ? (row.invariant_summary as Record<string, unknown>)
        : {},
    sourcePublishedAt:
      typeof row.source_published_at === "string" ? row.source_published_at : null,
  };
}

function mapEnsembleRow(row: Record<string, unknown>): V10MasterEnsembleRecord {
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
    unitIssuesSnapshot: Array.isArray(row.unit_issues_snapshot)
      ? (row.unit_issues_snapshot as AxiosUnitIssue[])
      : [],
    monthlyCharts: Array.isArray(row.monthly_charts)
      ? (row.monthly_charts as MonthlyRegionalChart[])
      : null,
    monthlyDashboard:
      row.monthly_dashboard && typeof row.monthly_dashboard === "object"
        ? (row.monthly_dashboard as Record<string, unknown>)
        : null,
    groundingContext: String(row.grounding_context ?? ""),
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
): Promise<{ saved: V10MasterEnsembleRecord[]; migrationPending?: boolean; error?: string }> {
  if (ensembles.length === 0) return { saved: [] };
  const payload = ensembles.map((e) => ({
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
      return { saved: [], migrationPending: true, error: error.message };
    }
    return { saved: [], error: error.message };
  }

  return {
    saved: Array.isArray(data)
      ? data.map((r) => mapEnsembleRow(r as Record<string, unknown>))
      : [],
  };
}

/**
 * 최신 verified 마스터 앙상블 1건을 조회한다 (요청 regionKey 미존재 시 DB RPC가 seoul_all 폴백 보장).
 */
export async function loadVerifiedMasterEnsemble(
  supabase: SupabaseClient,
  params: {
    cadence: V10EnsembleCadence;
    regionKey: V10EnsembleRegionKey;
    audienceRole: V10AudienceRole;
    toneStance: V10ToneStance;
    preferredPeriodKey?: string | null;
  },
): Promise<V10MasterEnsembleRecord | null> {
  try {
    const { data, error } = await supabase.rpc("get_verified_master_ensemble", {
      p_cadence: params.cadence,
      p_region_key: params.regionKey,
      p_audience_role: params.audienceRole,
      p_tone_stance: params.toneStance,
      p_preferred_period_key: params.preferredPeriodKey ?? null,
    });

    if (error) {
      if (isMissingRelationErr(error)) return null;
      const fallback = await supabase
        .from("newsletter_master_ensembles")
        .select("*")
        .eq("cadence", params.cadence)
        .in("region_key", [params.regionKey, "seoul_all"])
        .eq("audience_role", params.audienceRole)
        .eq("tone_stance", params.toneStance)
        .eq("quality_status", "verified")
        .order("period_key", { ascending: false })
        .limit(4);
      if (fallback.error || !Array.isArray(fallback.data) || fallback.data.length === 0) {
        return null;
      }
      const exact = fallback.data.find(
        (r) => String((r as { region_key?: unknown }).region_key) === params.regionKey,
      );
      return mapEnsembleRow((exact ?? fallback.data[0]) as Record<string, unknown>);
    }

    const rows = Array.isArray(data) ? data : data ? [data] : [];
    if (rows.length === 0) return null;
    return mapEnsembleRow(rows[0] as Record<string, unknown>);
  } catch {
    return null;
  }
}

/**
 * 지정 주기의 verified 이슈 원자 풀을 조회한다 (지정 periodKey가 비어 있으면 해당 주기의 최신 verified periodKey 자동 조회).
 */
export async function loadVerifiedIssueAtoms(
  supabase: SupabaseClient,
  params: {
    cadence: V10EnsembleCadence;
    periodKey?: string | null;
    limit?: number;
  },
): Promise<V10IssueAtomRecord[]> {
  try {
    const limit = Math.max(5, Math.min(params.limit ?? 30, 50));
    if (params.periodKey) {
      const { data, error } = await supabase
        .from("newsletter_issue_atoms")
        .select("*")
        .eq("cadence", params.cadence)
        .eq("period_key", params.periodKey)
        .eq("quality_status", "verified")
        .order("source_published_at", { ascending: false, nullsFirst: false })
        .limit(limit);
      if (!error && Array.isArray(data) && data.length > 0) {
        return data.map((r) => mapAtomRow(r as Record<string, unknown>));
      }
      if (error && isMissingRelationErr(error)) return [];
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
