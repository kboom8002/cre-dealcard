/**
 * src/domain/magazine/v11/v11-live-batch.ts
 *
 * End-to-end live v11.5 Unified batch generator:
 *   Live DB (external_news / external_transactions / market_macro_series)
 *   -> buildFactPackFromRows (mode: 'live')
 *   -> rankAndSelectTopics (eventId dedupe + 05-render.md weights)
 *   -> writeWholeEditionV115 (real LLM via callMagazineJson + 1-shot targeted repair)
 *   -> evaluateGatesG01ToG06 -> stripIncompleteAdsAndReapprove -> evaluateGatesG07ToG10
 *   -> Returns verified EditionArtifactV115 + backward-compatible EditionContentV1 payload
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { callMagazineJson } from "@/lib/magazine/llm-guard";
import { todayKst } from "@/lib/magazine/kst";
import { buildFactPackFromRows, type RawMacroRow, type RawNewsRow, type RawTransactionRow } from "./fact-pack-builder";
import { evaluateGatesG01ToG06 } from "./gates-g01-g06";
import { evaluateGatesG07ToG10, stripIncompleteAdsAndReapprove } from "./gates-g07-g10";
import { computeCanonicalSha256 } from "./hash";
import { rankAndSelectTopics, type TopicCandidate } from "./topic-ranker";
import type { EditionArtifactV115, FactPackV11, GateEvaluationReport } from "./types";
import { attachV115FieldsToEditionContent } from "./v11-ensemble-runner";
import { llmWholeEditionOutputSchema, writeWholeEditionV115 } from "./whole-edition-writer";

export interface RunV11LiveEditionInput {
  supabase: SupabaseClient;
  cadence: "daily" | "weekly" | "monthly";
  regionKey: string;
  audience: "buyer" | "owner";
  periodKey: string;
  cutoffIso?: string;
}

export interface RunV11LiveEditionResult {
  status: "verified" | "held";
  artifact: EditionArtifactV115;
  pack: FactPackV11;
  editionContentPatch: Record<string, unknown>;
  g01To06: GateEvaluationReport;
  g07To10: GateEvaluationReport;
  repaired: boolean;
  totalTokens: number;
  selectedEventCount: number;
  rejectedEventCount: number;
  durationMs: number;
}

function resolvePeriodBounds(cadence: "daily" | "weekly" | "monthly", kstToday: string): [string, string] {
  const endMs = Date.parse(`${kstToday}T00:00:00.000Z`);
  const days = cadence === "daily" ? 3 : cadence === "weekly" ? 10 : 35;
  const start = new Date(endMs - days * 86_400_000).toISOString().slice(0, 10);
  return [start, kstToday];
}

function buildTopicCandidatesFromPack(pack: FactPackV11, regionKey: string): TopicCandidate[] {
  const cutoffMs = Date.parse(pack.cutoff);
  return pack.facts
    .filter((f) => f.structure !== "macro" && f.status !== "cancelled")
    .map((f) => {
      const ageDays = Math.max(0, (cutoffMs - Date.parse(f.firstPublicAt)) / 86_400_000);
      const freshness = Math.max(0.1, Math.min(1, 1 - ageDays / 30));
      const regionMatch = f.region === regionKey || f.region === "all" || regionKey === "seoul_all" ? 1 : 0.45;
      const isTx = f.structure === "assetDeal";
      return {
        eventId: f.eventId,
        title: f.metric,
        leadFact: f,
        channel: isTx ? "real_estate" : f.asset === "economy_finance" ? "economy_finance" : f.asset === "tax_wealth" ? "tax_wealth" : "commercial_trend",
        decisionImpact: isTx ? 0.9 : 0.78,
        regionAudienceFit: regionMatch,
        expectationGap: isTx ? 0.75 : 0.65,
        freshness,
        evidenceQuality: f.sourceIds.length > 0 ? 0.9 : 0.5,
        novelty: Math.max(0.3, freshness),
        visualValue: isTx ? 0.8 : 0.6,
        semanticTopicKey: `${f.structure ?? "other"}:${f.region}`,
      } satisfies TopicCandidate;
    });
}

export async function runV11LiveEditionGeneration(
  input: RunV11LiveEditionInput,
): Promise<RunV11LiveEditionResult> {
  const startedAt = Date.now();
  const cutoffIso = input.cutoffIso ?? new Date().toISOString();
  const kstToday = todayKst();
  const period = resolvePeriodBounds(input.cadence, kstToday);
  const targetCardCount = input.cadence === "daily" ? 3 : 4;

  // 1) Load live rows from DB (fail-closed on query error)
  const [newsRes, txRes, macroRes] = await Promise.all([
    input.supabase
      .from("external_news")
      .select("id, title, summary, url, source, published_at, created_at, regions, event_cluster_id, channel")
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(40),
    input.supabase
      .from("external_transactions")
      .select("id, district, dong, address, transaction_price, building_area, land_area, transaction_date, usage_type, building_type, cdeal_type, share_dealing_type, is_provisional, sigungu_code")
      .order("transaction_date", { ascending: false })
      .limit(40),
    input.supabase
      .from("market_macro_series")
      .select("id, provider, series_code, region_key, period_type, period_label, value, unit, is_provisional, source_citation, fetched_at")
      .order("period_label", { ascending: false })
      .limit(20),
  ]);
  if (newsRes.error) throw new Error(`external_news load failed: ${newsRes.error.message}`);
  if (txRes.error) throw new Error(`external_transactions load failed: ${txRes.error.message}`);
  if (macroRes.error) throw new Error(`market_macro_series load failed: ${macroRes.error.message}`);

  const fullPack = buildFactPackFromRows({
    id: `pack-v115-live-${input.cadence}-${input.regionKey}-${input.periodKey}`,
    mode: "live",
    cutoffIso,
    region: input.regionKey,
    newsRows: (newsRes.data ?? []) as RawNewsRow[],
    txRows: (txRes.data ?? []) as RawTransactionRow[],
    macroRows: (macroRes.data ?? []) as RawMacroRow[],
  });

  // 2) Rank & select top distinct events
  const candidates = buildTopicCandidatesFromPack(fullPack, input.regionKey);
  const ranked = rankAndSelectTopics(candidates, { targetCount: Math.max(targetCardCount + 4, 8) });
  const selectedEventIds = new Set(ranked.selected.map((s) => s.eventId));
  const focusedFacts = fullPack.facts.filter(
    (f) => selectedEventIds.has(f.eventId) || f.structure === "macro",
  );
  const focusedSourceIds = new Set(focusedFacts.flatMap((f) => f.sourceIds));
  const focusedPackBase = {
    id: fullPack.id,
    mode: fullPack.mode,
    cutoff: fullPack.cutoff,
    lowNews: fullPack.lowNews,
    sources: fullPack.sources.filter((s) => focusedSourceIds.has(s.id) || s.id === "src-nts-cret-2026"),
    facts: focusedFacts.slice(0, 12),
    rules: fullPack.rules,
  };
  const focusedPack: FactPackV11 = {
    ...focusedPackBase,
    packHash: computeCanonicalSha256(focusedPackBase),
  };

  // Enrich news summaries & tx context map for LLM grounding (server-owned facts stay intact)
  const newsSummaryById = new Map<string, string>();
  for (const r of (newsRes.data ?? []) as RawNewsRow[]) {
    const cleanSum = String(r.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 180);
    if (r.id !== undefined && cleanSum) {
      newsSummaryById.set(`fact-news-${String(r.id)}`, cleanSum);
    }
  }
  const enrichedFacts = focusedPack.facts.map((f) => ({
    ...f,
    metric: newsSummaryById.has(f.id) ? `${f.metric} — ${newsSummaryById.get(f.id)}` : f.metric,
  }));
  const promptPackBase = { ...focusedPackBase, facts: enrichedFacts };
  const promptPack: FactPackV11 = { ...promptPackBase, packHash: focusedPack.packHash };

  // 3) Reverse-order whole-edition LLM generation via callMagazineJson (zero mock in production)
  let totalTokens = 0;
  const { draft, gateReport: g01To06, repaired } = await writeWholeEditionV115({
    cadence: input.cadence,
    audience: input.audience,
    region: input.regionKey,
    period,
    pack: promptPack,
    llmCall: async ({ systemPrompt, userPrompt }) => {
      const { data, response } = await callMagazineJson(
        {
          label: `v11.5-whole-edition-${input.cadence}-${input.regionKey}`,
          tier: "terra",
          systemPrompt,
          userPrompt,
          temperature: 0.3,
          maxTokens: 3200,
          timeoutMs: 180_000,
        },
        llmWholeEditionOutputSchema,
      );
      totalTokens += response.tokens;
      return data;
    },
  });

  // 4) Build artifact, strip any incomplete statutory ads, verify G07~G10
  const rawArtifact: EditionArtifactV115 = {
    schemaVersion: "cre-edition/11.5",
    draft,
    pack: focusedPack,
    brokerNote: null,
    ads: [],
    sendAt: cutoffIso,
    channel: "web",
    renderHash: computeCanonicalSha256({ draft, packHash: focusedPack.packHash }),
    approvalRef: `v115-live-${input.cadence}-${input.regionKey}-${input.periodKey}`,
    targetEnvironment: "staging",
  };
  const cleaned = stripIncompleteAdsAndReapprove(rawArtifact);
  const finalG16 = evaluateGatesG01ToG06(cleaned.artifact.draft, focusedPack, { sendAt: cutoffIso });
  const g07To10 = evaluateGatesG07ToG10(cleaned.artifact);
  const status: "verified" | "held" =
    finalG16.status !== "BLOCK" && g07To10.status !== "BLOCK" ? "verified" : "held";

  const editionContentPatch = attachV115FieldsToEditionContent({}, cleaned.artifact, focusedPack);

  return {
    status,
    artifact: cleaned.artifact,
    pack: focusedPack,
    editionContentPatch,
    g01To06: finalG16,
    g07To10,
    repaired,
    totalTokens,
    selectedEventCount: ranked.selected.length,
    rejectedEventCount: ranked.rejected.length,
    durationMs: Date.now() - startedAt,
  };
}
