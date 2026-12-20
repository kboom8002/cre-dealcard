/**
 * scripts/newsletter/replay-v115-oracle.ts
 *
 * Offline Fact-Ledger replay oracle for Newsletter v11.5 (mirrors IM rerender -> oracle pattern).
 * - --capture: Read-Only DB snapshot capture -> .data/newsletter-v115-oracle/snapshots/<region>-<cadence>.json
 * - --replay:  Fast deterministic offline ranking/channel/chart verification (0 DB/LLM calls by default)
 * - --with-llm: Optional LLM whole-edition run over frozen snapshots + G01~G10 evaluation (no DB writes/sends)
 */

import fs from "node:fs";
import path from "node:path";
import { createServiceClient } from "@/lib/supabase/service";
import { callMagazineJson } from "@/lib/magazine/llm-guard";
import { todayKst } from "@/lib/magazine/kst";
import {
  buildFactPackFromRows,
  type RawMacroRow,
  type RawNewsRow,
  type RawTransactionRow,
} from "@/domain/magazine/v11/fact-pack-builder";
import { loadDiverseMacroSnapshot } from "@/domain/magazine/v11/finance-series-loader";
import { evaluateGatesG01ToG06 } from "@/domain/magazine/v11/gates-g01-g06";
import { evaluateGatesG07ToG10, stripIncompleteAdsAndReapprove } from "@/domain/magazine/v11/gates-g07-g10";
import { computeCanonicalSha256 } from "@/domain/magazine/v11/hash";
import { computeMyMoneyImpact } from "@/domain/magazine/v11/my-money-calculator";
import { rankAndSelectTopics } from "@/domain/magazine/v11/topic-ranker";
import type { EditionArtifactV115, FactPackV11 } from "@/domain/magazine/v11/types";
import {
  buildMonthlyChartsFromRows,
  buildTopicCandidatesFromPack,
  isHighValueCreNews,
  selectChannelBalancedFacts,
} from "@/domain/magazine/v11/v11-live-batch";
import { llmWholeEditionOutputSchema, writeWholeEditionV115 } from "@/domain/magazine/v11/whole-edition-writer";
import type { V115VoicePreset } from "@/ai/prompts/v11/whole-edition-prompt-v115";

type Cadence = "daily" | "weekly" | "monthly";
type Audience = "buyer" | "owner";
type Tone = "positive" | "neutral" | "negative";

interface OracleSnapshot {
  schemaVersion: "cre-newsletter-v115-oracle/1.0";
  capturedAt: string;
  kstToday: string;
  regionKey: string;
  cadence: Cadence;
  period: [string, string];
  corpLoanRatePct: number;
  pack: FactPackV11;
  rawTxRows: RawTransactionRow[];
  rawMacroRows: RawMacroRow[];
}

const ORACLE_DIR = path.join(process.cwd(), ".data", "newsletter-v115-oracle");
const SNAPSHOT_DIR = path.join(ORACLE_DIR, "snapshots");
const REPORT_PATH = path.join(ORACLE_DIR, "oracle-report.md");

function jsonBigIntReplacer(_key: string, value: unknown): unknown {
  return typeof value === "bigint" ? value.toString() : value;
}

function parseArg(args: string[], prefix: string): string | undefined {
  const hit = args.find((a) => a.startsWith(`${prefix}=`));
  return hit ? hit.slice(prefix.length + 1).trim() : undefined;
}

function resolvePeriodBounds(cadence: Cadence, kstToday: string): [string, string] {
  const endMs = Date.parse(`${kstToday}T00:00:00.000Z`);
  const days = cadence === "daily" ? 3 : cadence === "weekly" ? 10 : 35;
  const start = new Date(endMs - days * 86_400_000).toISOString().slice(0, 10);
  return [start, kstToday];
}

async function runCapture(regions: string[], cadences: Cadence[]): Promise<void> {
  if (process.env.MAGAZINE_SEND_ENABLED === "true") {
    console.log("[oracle] note: MAGAZINE_SEND_ENABLED=true detected, but oracle is strictly read-only (0 sends).");
  }
  fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
  const supabase = createServiceClient();
  const kstToday = todayKst();
  const cutoffIso = new Date().toISOString();

  const [newsRes, txRes, macroSnapshot] = await Promise.all([
    supabase
      .from("external_news")
      .select("id, title, summary, url, source, published_at, created_at, regions, event_cluster_id, channel")
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(100),
    supabase
      .from("external_transactions")
      .select("id, district, dong, address, transaction_price, building_area, land_area, transaction_date, usage_type, building_type, cdeal_type, share_dealing_type, is_provisional, sigungu_code")
      .order("transaction_date", { ascending: false })
      .limit(120),
    loadDiverseMacroSnapshot(supabase),
  ]);
  if (newsRes.error) throw new Error(`external_news load failed: ${newsRes.error.message}`);
  if (txRes.error) throw new Error(`external_transactions load failed: ${txRes.error.message}`);

  const filteredNews = ((newsRes.data ?? []) as RawNewsRow[]).filter(isHighValueCreNews);
  const baseTxRows = (txRes.data ?? []) as RawTransactionRow[];
  let gbdExtraTx: RawTransactionRow[] = [];
  if (regions.includes("gbd")) {
    const gbdRes = await supabase
      .from("external_transactions")
      .select("id, district, dong, address, transaction_price, building_area, land_area, transaction_date, usage_type, building_type, cdeal_type, share_dealing_type, is_provisional, sigungu_code")
      .in("district", ["강남구", "서초구"])
      .order("transaction_date", { ascending: false })
      .limit(40);
    if (!gbdRes.error && Array.isArray(gbdRes.data)) {
      gbdExtraTx = gbdRes.data as RawTransactionRow[];
    }
  }

  for (const regionKey of regions) {
    const rawTxMap = new Map<string, RawTransactionRow>();
    const combinedTx = regionKey === "gbd" ? [...gbdExtraTx, ...baseTxRows] : baseTxRows;
    for (const r of combinedTx) {
      const k = String(r.id ?? `${r.district}-${r.dong}-${r.transaction_date}-${r.transaction_price}`);
      if (!rawTxMap.has(k)) rawTxMap.set(k, r);
    }
    const mergedTxRows = [...rawTxMap.values()];

    for (const cadence of cadences) {
      const period = resolvePeriodBounds(cadence, kstToday);
      const pack = buildFactPackFromRows({
        id: `oracle-v115-${cadence}-${regionKey}-${kstToday}`,
        mode: "live",
        cutoffIso,
        region: regionKey,
        newsRows: filteredNews,
        txRows: mergedTxRows,
        macroRows: macroSnapshot.rows,
      });

      const snapshot: OracleSnapshot = {
        schemaVersion: "cre-newsletter-v115-oracle/1.0",
        capturedAt: cutoffIso,
        kstToday,
        regionKey,
        cadence,
        period,
        corpLoanRatePct: macroSnapshot.corpLoanRate?.value ?? 4.55,
        pack,
        rawTxRows: mergedTxRows,
        rawMacroRows: macroSnapshot.rows,
      };
      const outPath = path.join(SNAPSHOT_DIR, `${regionKey}-${cadence}.json`);
      fs.writeFileSync(outPath, JSON.stringify(snapshot, jsonBigIntReplacer, 2), "utf8");
      console.log(
        `[oracle:capture] ${regionKey}-${cadence} -> facts=${pack.facts.length}, sources=${pack.sources.length}, lowNews=${pack.lowNews}`,
      );
    }
  }
}

async function runReplay(options: {
  filter?: string;
  withLlm: boolean;
  audience: Audience;
  tone: Tone;
  voice: V115VoicePreset;
}): Promise<void> {
  if (!fs.existsSync(SNAPSHOT_DIR)) {
    throw new Error(`No snapshot directory found at ${SNAPSHOT_DIR}. Run with --capture first.`);
  }
  const files = fs
    .readdirSync(SNAPSHOT_DIR)
    .filter((f) => f.endsWith(".json"))
    .filter((f) => (!options.filter ? true : f.includes(options.filter)))
    .sort();
  if (files.length === 0) {
    throw new Error(`No matching snapshot JSON files in ${SNAPSHOT_DIR}.`);
  }

  const lines: string[] = [
    "# Newsletter v11.5 Offline Fact-Ledger Oracle Report",
    `- Generated At: ${new Date().toISOString()}`,
    `- Mode: ${options.withLlm ? "replay + live LLM (0 DB writes / 0 sends)" : "deterministic offline replay (0 DB / 0 LLM)"}`,
    `- Audience / Tone / Voice: ${options.audience} / ${options.tone} / ${options.voice}`,
    "",
    "| Snapshot | Facts | Selected | Lead Freshness (d) | Channels | Region Match | Provisional | Charts | Gates |",
    "| :--- | ---: | ---: | ---: | :--- | ---: | ---: | ---: | :--- |",
  ];

  const llmDetails: string[] = [];

  for (const file of files) {
    const snap = JSON.parse(fs.readFileSync(path.join(SNAPSHOT_DIR, file), "utf8")) as OracleSnapshot;
    const targetCardCount = snap.cadence === "daily" ? 3 : 4;
    const candidates = buildTopicCandidatesFromPack(snap.pack, snap.regionKey);
    const ranked = rankAndSelectTopics(candidates, {
      targetCount: Math.max(targetCardCount * 6, 24),
    });
    const balanced = selectChannelBalancedFacts(ranked.selected, snap.cadence);
    const cutoffMs = Date.parse(snap.pack.cutoff);
    const leadAgeDays =
      balanced.length > 0
        ? Math.max(0, (cutoffMs - Date.parse(balanced[0].leadFact.firstPublicAt)) / 86_400_000)
        : -1;
    const channelCounts = balanced.reduce<Record<string, number>>((acc, item) => {
      acc[item.channel] = (acc[item.channel] ?? 0) + 1;
      return acc;
    }, {});
    const regionMatches = balanced.filter(
      (item) => item.leadFact.region === snap.regionKey || item.leadFact.region === "all",
    ).length;
    const provisionalCount = balanced.filter((item) => item.leadFact.status === "provisional").length;
    const monthlyCharts =
      snap.cadence === "monthly"
        ? buildMonthlyChartsFromRows(snap.rawTxRows, snap.rawMacroRows, snap.regionKey)
        : [];
    const regionPct = balanced.length > 0 ? Math.round((regionMatches / balanced.length) * 100) : 0;
    const chLabel = Object.entries(channelCounts)
      .map(([k, v]) => `${k}:${v}`)
      .join(", ");

    let gateCell = "OFFLINE_OK";
    if (options.withLlm) {
      const selectedEventIds = new Set(balanced.map((b) => b.eventId));
      const focusedFacts = snap.pack.facts.filter((f) => selectedEventIds.has(f.eventId));
      const preferredMacroCodes = new Set(["BOK_KTB_3Y_DAILY", "BOK_CORP_BOND_AA3Y_DAILY", "BOK_BASE_RATE", "BOK_CORP_LOAN_NEW"]);
      const contextMacroFacts = snap.pack.facts
        .filter((f) => f.structure === "macro" && f.seriesId && preferredMacroCodes.has(f.seriesId))
        .slice(0, 4);
      const combinedFacts = [...focusedFacts, ...contextMacroFacts];
      const focusedSourceIds = new Set(combinedFacts.flatMap((f) => f.sourceIds));
      const focusedPackBase = {
        id: snap.pack.id,
        mode: snap.pack.mode,
        cutoff: snap.pack.cutoff,
        lowNews: snap.pack.lowNews,
        sources: snap.pack.sources.filter((s) => focusedSourceIds.has(s.id) || s.id === "src-nts-cret-2026"),
        facts: combinedFacts,
        rules: snap.pack.rules,
      };
      const focusedPack: FactPackV11 = {
        ...focusedPackBase,
        packHash: computeCanonicalSha256(focusedPackBase),
      };
      const myMoneyImpact = computeMyMoneyImpact({
        annualRatePct: snap.corpLoanRatePct,
        ltvRatio: 0.6,
        rtiTarget: 1.5,
      });
      const { draft, repaired } = await writeWholeEditionV115({
        cadence: snap.cadence,
        audience: options.audience,
        tone: options.tone,
        voicePreset: options.voice,
        region: snap.regionKey,
        period: snap.period,
        pack: focusedPack,
        charts: monthlyCharts,
        myMoneySummary: myMoneyImpact.summaryLine,
        llmCall: async ({ systemPrompt, userPrompt }) => {
          const { data } = await callMagazineJson(
            {
              label: `v11.5-oracle-${snap.regionKey}-${snap.cadence}`,
              tier: "terra",
              systemPrompt,
              userPrompt,
              temperature: 0.3,
              maxTokens: 3200,
              timeoutMs: 180_000,
            },
            llmWholeEditionOutputSchema,
          );
          return data;
        },
      });
      const artifact: EditionArtifactV115 = {
        schemaVersion: "cre-edition/11.5",
        draft,
        pack: focusedPack,
        brokerNote: null,
        ads: [],
        sendAt: snap.pack.cutoff,
        channel: "web",
        renderHash: computeCanonicalSha256({ draft, packHash: focusedPack.packHash }),
        approvalRef: `oracle-${snap.regionKey}-${snap.cadence}`,
        targetEnvironment: "staging",
      };
      const cleaned = stripIncompleteAdsAndReapprove(artifact);
      const g16 = evaluateGatesG01ToG06(cleaned.artifact.draft, focusedPack, { sendAt: snap.pack.cutoff });
      const g710 = evaluateGatesG07ToG10(cleaned.artifact);
      gateCell = `G16:${g16.status} / G710:${g710.status}${repaired ? " (repaired)" : ""}`;
      llmDetails.push(
        `## ${snap.regionKey}-${snap.cadence}`,
        `- Cover: ${cleaned.artifact.draft.coverHeadline}`,
        ...cleaned.artifact.draft.briefingLines.map((b, idx) => `- Briefing ${idx + 1}: ${b}`),
        "",
      );
    }

    const rowLabel = `${snap.regionKey}-${snap.cadence}`;
    lines.push(
      `| \`${rowLabel}\` | ${snap.pack.facts.length} | ${balanced.length}/${targetCardCount} | ${leadAgeDays >= 0 ? leadAgeDays.toFixed(1) : "n/a"} | ${chLabel || "-"} | ${regionPct}% | ${provisionalCount} | ${monthlyCharts.length} | ${gateCell} |`,
    );
    console.log(
      `[oracle:replay] ${rowLabel} -> selected=${balanced.length}/${targetCardCount}, leadAge=${leadAgeDays >= 0 ? leadAgeDays.toFixed(1) : "n/a"}d, regionMatch=${regionPct}%, provisional=${provisionalCount}, charts=${monthlyCharts.length}, gates=${gateCell}`,
    );
  }

  if (llmDetails.length > 0) {
    lines.push("", ...llmDetails);
  }

  fs.mkdirSync(ORACLE_DIR, { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${lines.join("\n")}\n`, "utf8");
  console.log(`[oracle] report saved -> ${REPORT_PATH}`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const doCapture = args.includes("--capture");
  const doReplay = args.includes("--replay");
  const withLlm = args.includes("--with-llm");

  if (!doCapture && !doReplay) {
    console.log("Usage: npx tsx --env-file=.env.local scripts/newsletter/replay-v115-oracle.ts [--capture] [--replay] [--regions=gbd,bundang] [--cadences=daily,weekly] [--filter=gbd-daily] [--with-llm] [--audience=buyer|owner] [--tone=positive|neutral|negative] [--voice=calm_advisor|field_broker|concise_brief]");
    process.exitCode = 1;
    return;
  }

  const regions = (parseArg(args, "--regions") || "gbd")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const cadences = (parseArg(args, "--cadences") || "daily,weekly")
    .split(",")
    .map((s) => s.trim())
    .filter((c): c is Cadence => c === "daily" || c === "weekly" || c === "monthly");
  const filter = parseArg(args, "--filter");
  const audience = (parseArg(args, "--audience") === "owner" ? "owner" : "buyer") as Audience;
  const rawTone = parseArg(args, "--tone");
  const tone: Tone = rawTone === "negative" || rawTone === "neutral" ? rawTone : "positive";
  const rawVoice = parseArg(args, "--voice");
  const voice: V115VoicePreset =
    rawVoice === "field_broker" || rawVoice === "concise_brief" ? rawVoice : "calm_advisor";

  if (doCapture) {
    await runCapture(regions, cadences);
  }
  if (doReplay) {
    await runReplay({ filter, withLlm, audience, tone, voice });
  }
}

main().catch((err) => {
  console.error("[oracle] failed:", err);
  process.exitCode = 1;
});
