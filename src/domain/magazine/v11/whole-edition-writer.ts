/**
 * src/domain/magazine/v11/whole-edition-writer.ts
 *
 * Orchestrates Claude v11.5 2-stage reverse-order whole-edition writing:
 *   1) LLM emits `factTable` (8 columns) + reverse-ordered copy (`zoneA -> kpi -> headline -> zoneB -> briefing -> cover -> teaser`)
 *   2) Server binds any `{{slot}}` tokens against FactPack and attaches source refs
 *   3) Server runs G01~G06 gates; if BLOCK, allows 1 targeted repair callback before returning final draft + report
 *
 * Pure and dependency-injected: `llmCall` is passed in so unit tests run offline deterministically.
 */

import { z } from "zod";
import {
  PASS1_TERRA_FACT_LOCK_SYSTEM_PROMPT,
  WHOLE_EDITION_SYSTEM_PROMPT_V115,
  buildWholeEditionUserPromptV115,
  type V115MarketTemp,
  type V115VoicePreset,
} from "@/ai/prompts/v11/whole-edition-prompt-v115";
import {
  CRAFT_JUDGE_SYSTEM_PROMPT,
  CRAFT_REPAIR_SYSTEM_PROMPT,
  buildEditorialCraftRepairUserPrompt,
  classifyRegionSovereignty,
  craftJudgeOutputSchema,
  evaluateCraftJudgeVerdict,
  evaluateEditorialCraftHardBlocks,
  type CraftGateVerdict,
  type CraftJudgeOutput,
} from "@/domain/editorial";
import {
  formatKoreanWonShort,
  normalizeV11RegionKey,
} from "./fact-pack-builder";
import { evaluateGateG11 } from "./gate-g11-editorial-honesty";
import {
  evaluateGateG13CopyrightFirewall,
  type EvaluateGateG13Options,
} from "./gate-g13-copyright-firewall";
import { evaluateGatesG01ToG06 } from "./gates-g01-g06";
import { bindNumericSlots } from "./math-and-slots";
import type {
  CardV115,
  DraftV115,
  FactPackV11,
  GateEvaluationReport,
  PlotV11,
  SourceRefLink,
} from "./types";
import { deskPromptSchema, factTableRowSchema, kpiItemSchema, memoToneSchema } from "./types";

const llmCardSchema = z.object({
  id: z.string().min(1),
  eventId: z.string().min(1),
  leadFactId: z.string().min(1),
  channel: z
    .enum([
      "real_estate",
      "economy_finance",
      "tax_wealth",
      "commercial_trend",
      "culture_lifestyle",
    ])
    .optional(),
  memoTone: memoToneSchema.default("sky"),
  headline: z.string().min(1),
  headlineChunks: z.array(z.string().min(1)).min(1).max(3).optional(),
  kpiItems: z.array(kpiItemSchema).default([]),
  zoneA: z.string().min(1),
  zoneB: z.string().min(1),
  pointLabel: z.enum(["매수 포인트", "보유 포인트"]).optional(),
  factIds: z.array(z.string().min(1)).default([]),
});

export const llmWholeEditionOutputSchema = z.object({
  editorialPlan: z
    .object({
      coverStoryEventId: z.string().optional(),
      coverAngle: z.string().optional(),
      crossCardNarrative: z.string().optional(),
      regionalBenchmarkLink: z.string().optional(),
    })
    .optional(),
  factTable: z
    .array(factTableRowSchema)
    .default([])
    .transform((rows) =>
      rows.map((r) => ({ ...r, factId: r.factId || r.id || "" })),
    ),
  cards: z.array(llmCardSchema).min(1).max(4),
  cover: z.object({
    title: z.string().min(1),
    titleChunks: z.array(z.string().min(1)).min(1).max(3).optional(),
    lead: z.string().min(1),
  }),
  briefing: z
    .array(z.string().min(1))
    .min(1)
    .max(6)
    .transform((arr) => arr.slice(0, 3)),
  teaser: z.object({
    title: z.string().min(1),
    bullets: z
      .array(z.string().min(1))
      .min(1)
      .max(6)
      .transform((arr) => arr.slice(0, 3)),
  }),
  deskPrompt: z.preprocess((v) => {
    if (!v || typeof v !== "object") return undefined;
    const rec = v as { question?: unknown; chips?: unknown };
    const q = String(rec.question ?? "").trim();
    const chips = Array.isArray(rec.chips)
      ? rec.chips.map((c) => String(c ?? "").trim()).filter(Boolean)
      : [];
    if (!q || chips.length < 3) return undefined;
    return { question: q, chips: [chips[0]!, chips[1]!, chips[2]!] as [string, string, string] };
  }, deskPromptSchema.optional()),
});
export type LlmWholeEditionOutput = z.infer<typeof llmWholeEditionOutputSchema>;

export const pass1TerraFactLockSchema = z.object({
  leadOrderEventIds: z.array(z.string()).default([]),
  lockedStories: z
    .array(
      z.object({
        eventId: z.string(),
        leadFactId: z.string().optional().default(""),
        verdict: z.string().optional(),
        archetype: z.string().optional(),
        sovereignty: z.enum(["home", "adjacent", "national"]).catch("home"),
        actualPlace: z.string().default(""),
        homeFocusFact: z.string().nullable().optional(),
        homeFocus: z.string().nullable().optional(),
        storyCore: z.string().optional(),
        hedge: z.string().optional().default("확정"),
        certainty: z.string().optional(),
        nextStep: z.string().nullable().optional(),
        moneyCausalityChain: z.array(z.string()).default([]),
        moneyChain: z.array(z.string()).optional(),
        pairedBenchmarkIds: z.array(z.string()).default([]),
        benchmarkFactId: z.string().nullable().optional(),
        targetDocumentAndCheck: z.string().optional().default(""),
        document: z.string().nullable().optional(),
      }),
    )
    .default([]),
  stripOnly: z.array(z.record(z.string(), z.unknown())).optional(),
  killed: z.array(z.record(z.string(), z.unknown())).optional(),
});
export type Pass1TerraFactLockOutput = z.infer<typeof pass1TerraFactLockSchema>;

export interface WriteWholeEditionInput {
  cadence: "daily" | "weekly" | "monthly";
  audience: "buyer" | "owner";
  tone?: "positive" | "neutral" | "negative";
  marketTemp?: V115MarketTemp | null;
  voicePreset?: V115VoicePreset;
  region: string;
  period: [string, string];
  pack: FactPackV11;
  charts?: PlotV11[];
  myMoneySummary?: string;
  publishedIndexSummary?: string;
  /** V-CR-05: 저작권 방화벽(G13 연속 6어절 직복제 차단 & 다매체 교차 검증) 옵션 */
  copyrightGuard?: EvaluateGateG13Options;
  llmCall: (args: {
    systemPrompt: string;
    userPrompt: string;
  }) => Promise<unknown>;
  /** Pass 1 (`gpt-6.1-terra`, temp 0) 돈의 인과 체인·본권역 주어 잠금 호출기 (선택 주입 — 미주입 시 단일 Pass 동작) */
  factLockLlmCall?: (args: {
    systemPrompt: string;
    userPrompt: string;
  }) => Promise<Pass1TerraFactLockOutput | null>;
  /** 독립 비보상 Craft 4.0 심사자 (`gpt-6.2-sol`, temp 0) 호출기 (선택 주입) */
  craftJudgeLlmCall?: (args: {
    systemPrompt: string;
    userPrompt: string;
  }) => Promise<CraftJudgeOutput | null>;
}

function buildSourceRefsForPack(pack: FactPackV11): SourceRefLink[] {
  return pack.sources.map((s, idx) => ({
    code: `S${String(idx + 1).padStart(2, "0")}`,
    publisher: s.publisher,
    publishedAtYmd: s.publishedAt.slice(0, 10),
    title: s.locator,
    url: s.url,
    rights: s.rights,
  }));
}

function splitHeadlineChunksFallback(headline: string): string[] {
  const parts = headline.split("…").map((p) => p.trim()).filter(Boolean);
  if (parts.length === 2) return [`${parts[0]}…`, parts[1]];
  return [headline.trim()];
}

/**
 * Pure presentation helper (Constitution §3):
 *  1) Converts awkward sub-1억 decimal Korean money tokens (`0.54억 원` -> `5,400만 원`, `0.53억/평` -> `5,300만 원/평`).
 *  2) Converts `>= 10,000억` into `조` + integer `억` (`10,500억 원` -> `1조 500억 원`, `12,264.6억 원` -> `1조 2,265억 원`).
 *  3) Converts `10억 ~ 9,999억` decimal `.x억` into `억 + 천만` (`91.9억 원` -> `91억 9,000만 원`, `411.3억 원` -> `411억 3,000만 원`),
 *     while keeping `< 10억` single decimal (`1.4억 원`, `6.1억 원`) and `조` decimals (`15.9조 원`) intact.
 *  4) Adds thousand commas inside Korean 4+ digit `억/만/조 원` values without touching years (`2026년`).
 */
export function normalizeKoreanNumberCommas(text: string): string {
  if (!text) return "";
  const subEokFixed = text.replace(
    /(?<![\d,.])0\.(\d{1,2})\s*억(\s*원)?(\s*\/\s*평)?/g,
    (_full, frac: string, wonSuffix?: string, perPySuffix?: string) => {
      const manwon = Math.round(Number(`0.${frac}`) * 10_000);
      if (!Number.isFinite(manwon) || manwon <= 0) return _full;
      const suffix = perPySuffix ? " 원/평" : (wonSuffix ?? "");
      return `${manwon.toLocaleString("ko-KR")}만${suffix}`;
    },
  );
  const tenThousandEokFixed = subEokFixed.replace(
    /(?<![\d,.])(\d{2,3},\d{3}|\d{5,})(?:\.(\d+))?\s*억(\s*원)?(\s*\/\s*평)?/g,
    (_full, intRaw: string, frac: string | undefined, wonSuffix?: string, perPySuffix?: string) => {
      const valEok = Math.round(Number(`${intRaw.replace(/,/g, "")}.${frac ?? "0"}`));
      if (!Number.isFinite(valEok) || valEok < 10_000) return _full;
      const jo = Math.floor(valEok / 10_000);
      const remEok = valEok % 10_000;
      const tail = perPySuffix ? " 원/평" : (wonSuffix ?? "");
      return remEok > 0
        ? `${jo.toLocaleString("ko-KR")}조 ${remEok.toLocaleString("ko-KR")}억${tail}`
        : `${jo.toLocaleString("ko-KR")}조${tail}`;
    },
  );
  const multiEokDecimalFixed = tenThousandEokFixed.replace(
    /(?<![\d,.])(\d,\d{3}|\d{2,4})\.(\d{1,2})\s*억(\s*원)?(\s*\/\s*평)?/g,
    (_full, intRaw: string, frac: string, wonSuffix?: string, perPySuffix?: string) => {
      let wholeEok = Number(intRaw.replace(/,/g, ""));
      if (!Number.isFinite(wholeEok) || wholeEok < 10) return _full;
      let remMan = Math.round(Number(`0.${frac}`) * 10) * 1_000;
      if (remMan >= 10_000) {
        wholeEok += 1;
        remMan = 0;
      }
      const tail = perPySuffix ? " 원/평" : (wonSuffix ?? "");
      if (wholeEok >= 10_000) {
        const jo = Math.floor(wholeEok / 10_000);
        const remEok = wholeEok % 10_000;
        return remEok > 0
          ? `${jo.toLocaleString("ko-KR")}조 ${remEok.toLocaleString("ko-KR")}억${tail}`
          : `${jo.toLocaleString("ko-KR")}조${tail}`;
      }
      return remMan > 0
        ? `${wholeEok.toLocaleString("ko-KR")}억 ${remMan.toLocaleString("ko-KR")}만${tail}`
        : `${wholeEok.toLocaleString("ko-KR")}억${tail}`;
    },
  );
  return multiEokDecimalFixed.replace(
    /(?<![\d,.])(\d{4,6})((?:\.\d+)?)(?=\s*(?:억|만|조)(?:\s*원)?(?:\s*\/\s*평)?)/g,
    (_full, intPart: string, decPart: string) =>
      `${Number(intPart).toLocaleString("ko-KR")}${decPart}`,
  );
}

function stripHydratedLedgerSuffix(metric: string | undefined): string {
  return String(metric ?? "").split("\n1차 원장 교차 지표:")[0] ?? "";
}

export function isPureJournalismLeadFact(
  f: FactPackV11["facts"][number],
  targetRegion: string,
): boolean {
  const asset = String(f.asset ?? "");
  if (
    f.structure === "macro" ||
    asset.startsWith("regional_anchor_") ||
    asset.startsWith("story_atom_") ||
    f.id.startsWith("fact-tx-") ||
    f.id.startsWith("fact-hyd-") ||
    /^ev-(?:tx-|anchor-|story-|hyd-)/.test(f.eventId)
  ) {
    return false;
  }
  const isProv =
    normalizeV11RegionKey(targetRegion) !== "all" &&
    normalizeV11RegionKey(f.region) === "provincial";
  return !isProv;
}

export function materializeDraftFromLlmOutput(
  output: LlmWholeEditionOutput,
  input: Pick<WriteWholeEditionInput, "cadence" | "audience" | "region" | "period" | "pack" | "charts">,
): DraftV115 {
  const factMap = new Map(input.pack.facts.map((f) => [f.id, f]));
  const packHasPureJournalismLead = input.pack.facts.some((f) =>
    isPureJournalismLeadFact(f, input.region),
  );
  const pureRawCards = packHasPureJournalismLead
    ? output.cards.filter((raw) => {
        const lf =
          factMap.get(raw.leadFactId) ??
          input.pack.facts.find((f) => f.eventId === raw.eventId);
        return lf ? isPureJournalismLeadFact(lf, input.region) : false;
      })
    : [];
  const selectedRawCards =
    packHasPureJournalismLead && pureRawCards.length > 0 ? pureRawCards : output.cards;
  const allRefs = buildSourceRefsForPack(input.pack);
  const refBySourceId = new Map(input.pack.sources.map((s, i) => [s.id, allRefs[i]]));
  const defaultPointLabel = input.audience === "owner" ? "보유 포인트" : "매수 포인트";

  const cards: CardV115[] = selectedRawCards.map((raw) => {
    const leadFact = factMap.get(raw.leadFactId);
    const linkedFactIds = Array.from(
      new Set([raw.leadFactId, ...raw.factIds].filter((id) => Boolean(id))),
    );
    const cardSourceIds = new Set<string>();
    for (const fid of linkedFactIds) {
      const f = factMap.get(fid);
      if (f) f.sourceIds.forEach((sid) => cardSourceIds.add(sid));
    }
    const cardRefs: SourceRefLink[] = [...cardSourceIds]
      .map((sid) => refBySourceId.get(sid))
      .filter((r): r is SourceRefLink => Boolean(r));

    const boundHeadline = bindNumericSlots(normalizeKoreanNumberCommas(raw.headline), [], factMap);
    const boundZoneA = bindNumericSlots(normalizeKoreanNumberCommas(raw.zoneA), [], factMap);
    const boundZoneB = bindNumericSlots(normalizeKoreanNumberCommas(raw.zoneB), [], factMap);
    const normKpiItems = raw.kpiItems.map((k) => ({ ...k, text: normalizeKoreanNumberCommas(k.text) }));
    const normChunks =
      raw.headlineChunks && raw.headlineChunks.length > 0
        ? raw.headlineChunks.map(normalizeKoreanNumberCommas)
        : splitHeadlineChunksFallback(boundHeadline.text);

    // L9-P06-F07 / P02-F10: R-ONE 공실률·임대료 비교나 오피스/상가 거래 카드를 'culture_lifestyle'로 오분류하지 않도록 결정론 보정
    const cardTextForChannel = `${raw.headline} ${raw.zoneA} ${leadFact?.metric ?? ""}`;
    const resolvedChannel =
      leadFact?.asset === "regional_anchor_rone" ||
      leadFact?.asset === "story_atom_rone_spread" ||
      /(?:공실률|중대형\s*상가|소규모\s*상가|임대료|상권|리테일)/.test(cardTextForChannel)
        ? "commercial_trend"
        : leadFact?.asset === "regional_anchor_finance" ||
            /(?:국고채|기업대출|기준금리|대출\s*금리|월\s*이자|대환|RTI)/.test(cardTextForChannel)
          ? "economy_finance"
          : /(?:종부세|별도합산|상속세|증여세|취득세|보유세|세법|감정평가)/.test(cardTextForChannel)
            ? "tax_wealth"
            : leadFact?.asset === "regional_anchor_tx" ||
                leadFact?.asset === "story_atom_tx_core" ||
                /(?:통건물|신축공사|공사\s*계약|업무시설|오피스\s*거래|대지\s*평당)/.test(cardTextForChannel)
              ? "real_estate"
              : raw.channel === "culture_lifestyle" &&
                  !/(?:전시|미술|갤러리|공연|카페|건축상|문화|디자인|라이프)/.test(cardTextForChannel)
                ? "real_estate"
                : raw.channel ?? "real_estate";

    return {
      id: raw.id,
      eventId: raw.eventId,
      leadFactId: raw.leadFactId,
      channel: resolvedChannel,
      memoTone: raw.memoTone,
      headline: {
        text: boundHeadline.text,
        slots: boundHeadline.boundSlots,
        claims: linkedFactIds.length
          ? [{ span: boundHeadline.text, role: "news", factIds: linkedFactIds }]
          : [],
      },
      headlineChunks: normChunks,
      strip: normKpiItems.map((k) => ({
        text: k.text,
        slots: [],
        claims: k.factIds.length
          ? [{ span: k.text, role: "news", factIds: k.factIds }]
          : [],
      })),
      kpiItems: normKpiItems,
      zoneA: {
        text: boundZoneA.text,
        slots: boundZoneA.boundSlots,
        claims: linkedFactIds.length
          ? [{ span: boundZoneA.text, role: "news", factIds: linkedFactIds }]
          : [],
      },
      zoneB: {
        text: boundZoneB.text,
        slots: boundZoneB.boundSlots,
        claims: leadFact
          ? [{ span: boundZoneB.text, role: "opinion", factIds: [leadFact.id] }]
          : [],
      },
      pointLabel: raw.pointLabel ?? defaultPointLabel,
      notes: [],
      sourceRefs: cardRefs,
    };
  });

  const leadIds = cards.map((c) => c.leadFactId).filter(Boolean);
  const coverTitle = normalizeKoreanNumberCommas(output.cover.title);

  return {
    cadence: input.cadence,
    packHash: input.pack.packHash,
    audience: input.audience,
    region: input.region,
    period: input.period,
    factTable: output.factTable,
    cover: {
      title: {
        text: coverTitle,
        slots: [],
        claims: leadIds.length ? [{ span: coverTitle, role: "news", factIds: [leadIds[0]] }] : [],
      },
      titleChunks:
        output.cover.titleChunks && output.cover.titleChunks.length > 0
          ? output.cover.titleChunks.map(normalizeKoreanNumberCommas)
          : splitHeadlineChunksFallback(coverTitle),
      lead: { text: normalizeKoreanNumberCommas(output.cover.lead), slots: [], claims: [] },
    },
    briefing: output.briefing.map((b) => ({
      text: normalizeKoreanNumberCommas(b),
      slots: [],
      claims: [],
    })),
    teaser: {
      title: { text: normalizeKoreanNumberCommas(output.teaser.title), slots: [], claims: [] },
      bullets: output.teaser.bullets.map((b) => ({ text: normalizeKoreanNumberCommas(b), slots: [], claims: [] })),
    },
    cards,
    charts: input.charts ?? [],
    l3: allRefs.map((r) => ({
      text: `${r.code} ${r.publisher} (${r.publishedAtYmd}) · ${r.title}`,
      slots: [],
      claims: [],
    })),
    sourceRefs: allRefs,
    deskPrompt: output.deskPrompt,
  };
}

function mergeGateReports(a: GateEvaluationReport, b: GateEvaluationReport): GateEvaluationReport {
  const findings = [...a.findings, ...b.findings];
  const cardStatuses: Record<string, GateEvaluationReport["status"]> = { ...a.cardStatuses };
  for (const [k, v] of Object.entries(b.cardStatuses)) {
    const prev = cardStatuses[k];
    if (v === "BLOCK" || prev === "BLOCK") cardStatuses[k] = "BLOCK";
    else if (v === "REVIEW" || prev === "REVIEW") cardStatuses[k] = "REVIEW";
    else cardStatuses[k] = "PASS";
  }
  const blockCount = findings.filter((f) => f.severity === "BLOCK").length;
  const reviewCount = findings.filter((f) => f.severity === "REVIEW").length;
  const status = blockCount > 0 ? "BLOCK" : reviewCount > 0 ? "REVIEW" : "PASS";
  return { status, blockCount, reviewCount, findings, cardStatuses };
}

export async function writeWholeEditionV115(
  input: WriteWholeEditionInput,
): Promise<{
  draft: DraftV115;
  gateReport: GateEvaluationReport;
  craftVerdict?: CraftGateVerdict;
  repaired: boolean;
}> {
  const pureLeadFacts = input.pack.facts.filter((f) =>
    isPureJournalismLeadFact(f, input.region),
  );
  const packHasPureJournalismLead = pureLeadFacts.length > 0;
  const pureJournalismEventIds = new Set(pureLeadFacts.map((f) => f.eventId));
  const pureJournalismFactIds = new Set(pureLeadFacts.map((f) => f.id));

  const hasHomeRegionCandidate = pureLeadFacts.some(
    (f) =>
      classifyRegionSovereignty({
        targetRegionKey: input.region,
        factRegionKey: f.region,
        text: `${f.place ?? ""} ${stripHydratedLedgerSuffix(f.metric)}`,
      }).status === "home",
  );

  // Deduplicate identical enriched dossiers across sibling facts sharing the same eventId,
  // and bound serialized size so systemPrompt + userPrompt (including 1st repair & Craft repair) never exceeds MAX_PROMPT_CHARS (30,000).
  const buildBoundedFactPackSummaryJson = (maxJsonChars: number): string => {
    const budgets = [1350, 1050, 820, 620, 440, 300];
    let serialized = "";
    for (const leadBudget of budgets) {
      const seenDossierEvents = new Set<string>();
      serialized = JSON.stringify({
        cutoff: input.pack.cutoff,
        targetRegion: input.region,
        facts: input.pack.facts.map((f) => {
          const cardLeadAllowed = packHasPureJournalismLead
            ? isPureJournalismLeadFact(f, input.region)
            : true;
          const displayAmount = f.amountKrw ? formatKoreanWonShort(BigInt(f.amountKrw)) : undefined;
          const displayWonPerPy =
            f.quantity?.unit === "KRW/land-py" || f.quantity?.unit === "KRW/gfa-py"
              ? `${formatKoreanWonShort(BigInt(Math.round(Number(f.quantity.decimal))))}/평`
              : undefined;
          const displayArea = f.rawAreaSqm
            ? `${f.rawAreaSqm.toFixed(1)}㎡ (약 ${Math.round(f.rawAreaSqm / 3.305785)}평)`
            : undefined;
          const src = input.pack.sources.find((s) => f.sourceIds.includes(s.id));
          const sov =
            f.structure === "macro"
              ? "national"
              : classifyRegionSovereignty({
                  targetRegionKey: input.region,
                  factRegionKey: f.region,
                  text: `${f.place ?? ""} ${stripHydratedLedgerSuffix(f.metric)}`,
                }).status;
          const rawMetric = String(f.metric ?? "");
          const metricBudget = cardLeadAllowed ? leadBudget : Math.min(280, leadBudget);
          const hasMultilineDossier = rawMetric.includes("\n");
          let compactMetric = rawMetric;
          if (hasMultilineDossier) {
            if (seenDossierEvents.has(f.eventId)) {
              compactMetric = (rawMetric.split("\n")[0]?.trim() || rawMetric).slice(0, 180);
            } else {
              seenDossierEvents.add(f.eventId);
              compactMetric = rawMetric.slice(0, metricBudget);
            }
          } else if (compactMetric.length > metricBudget) {
            compactMetric = compactMetric.slice(0, metricBudget);
          }
          const promptSample = f.sample
            ? {
                kind: f.sample.kind,
                ...("n" in f.sample && f.sample.n !== undefined ? { n: f.sample.n } : {}),
                ...("cohort" in f.sample && f.sample.cohort ? { cohort: f.sample.cohort } : {}),
              }
            : undefined;
          return {
            id: f.id,
            eventId: f.eventId,
            region: f.region,
            sovereignty: sov,
            place: f.place || undefined,
            asset: f.asset || undefined,
            publishedDate: src?.publishedAt.slice(0, 10),
            metric: compactMetric,
            denominator: f.denominator || undefined,
            stage: f.stage || undefined,
            structure: f.structure,
            status: f.status,
            eventDate: f.eventAt.slice(0, 10),
            sample: promptSample,
            displayAmount,
            displayWonPerPy,
            displayArea,
            displayMacroValue:
              f.quantity?.unit === "pct"
                ? `${Number(f.quantity.decimal).toFixed(2)}%`
                : f.quantity?.unit === "bp"
                  ? `${f.quantity.decimal}bp`
                  : undefined,
            comparisonMode: f.comparisonMode || undefined,
            cardLeadAllowed,
          };
        }),
      });
      if (serialized.length <= maxJsonChars) break;
    }
    return serialized;
  };
  const factPackSummaryJson = buildBoundedFactPackSummaryJson(10_200);

  // Pass 1: terra Fact & Money-Causality Lock (when injected in live pipeline)
  let pass1FactLockJson: string | undefined;
  if (input.factLockLlmCall) {
    try {
      const nationalFallbackNote =
        !hasHomeRegionCandidate && input.region !== "all" && input.region !== "seoul_all"
          ? `\n※ [헌법 §6 전국 기사 보충 모드] 본권역(${input.region}) 단독 신규 기사가 없는 회차입니다. 검증된 수도권·전국 CRE 시장·정책 기사는 단일 동/건물 지명이 없더라도 K2로 폐기하지 말고 sovereignty="national" STORY로 잠그십시오.`
          : "";
      const lockRes = await input.factLockLlmCall({
        systemPrompt: PASS1_TERRA_FACT_LOCK_SYSTEM_PROMPT,
        userPrompt: `권역: ${input.region} | 주기: ${input.cadence} | 독자: ${input.audience} | 기간: ${input.period[0]} ~ ${input.period[1]}${nationalFallbackNote}\n\n[FactPack]\n${factPackSummaryJson}`,
      });
      if (lockRes && lockRes.lockedStories.length > 0) {
        const filteredStories = packHasPureJournalismLead
          ? lockRes.lockedStories.filter(
              (s) =>
                pureJournalismEventIds.has(s.eventId) ||
                (Boolean(s.leadFactId) && pureJournalismFactIds.has(s.leadFactId)),
            )
          : lockRes.lockedStories;
        const filteredLeadOrder = packHasPureJournalismLead
          ? lockRes.leadOrderEventIds.filter((eid) => pureJournalismEventIds.has(eid))
          : lockRes.leadOrderEventIds;
        if (filteredStories.length > 0) {
          pass1FactLockJson = JSON.stringify({
            leadOrderEventIds: filteredLeadOrder,
            lockedStories: filteredStories.slice(0, 6),
          });
          if (pass1FactLockJson.length > 2600) {
            pass1FactLockJson = JSON.stringify({
              leadOrderEventIds: filteredLeadOrder,
              lockedStories: filteredStories.slice(0, 4),
            });
          }
        }
      }
    } catch {
      // Non-fatal: proceed directly to Pass 2 Chief Editor with canonical FactPack
    }
  }

  const userPrompt = buildWholeEditionUserPromptV115({
    audience: input.audience,
    tone: input.tone,
    marketTemp: input.marketTemp,
    voicePreset: input.voicePreset,
    region: input.region,
    cadence: input.cadence,
    periodFrom: input.period[0],
    periodTo: input.period[1],
    factPackSummaryJson,
    pass1FactLockJson,
    myMoneySummary: input.myMoneySummary?.slice(0, 360),
    publishedIndexSummary: input.publishedIndexSummary?.slice(0, 1100),
    hasHomeRegionCandidate,
  });

  const firstRaw = await input.llmCall({
    systemPrompt: WHOLE_EDITION_SYSTEM_PROMPT_V115,
    userPrompt,
  });
  const evaluateAllWriterGates = (d: DraftV115): GateEvaluationReport => {
    const base = mergeGateReports(
      evaluateGatesG01ToG06(d, input.pack),
      evaluateGateG11(d, input.pack),
    );
    if (!input.copyrightGuard) return base;
    return mergeGateReports(
      base,
      evaluateGateG13CopyrightFirewall(d, input.pack, input.copyrightGuard),
    );
  };

  let latestParsed = llmWholeEditionOutputSchema.parse(firstRaw);
  let draft = materializeDraftFromLlmOutput(latestParsed, input);
  let gateReport = evaluateAllWriterGates(draft);
  let repaired = false;

  const evalDraftCraftHardBlocks = (d: DraftV115) =>
    evaluateEditorialCraftHardBlocks({
      kind: "newsletter",
      regionKey: input.region,
      hasHomeRegionCandidate,
      coverTitle: d.cover.title.text,
      coverTitleChunks: d.cover.titleChunks,
      coverLead: d.cover.lead.text,
      briefing: d.briefing.map((b) => b.text),
      teaserTitle: d.teaser.title.text,
      teaserBullets: d.teaser.bullets.map((b) => b.text),
      cards: d.cards.map((c) => ({
        id: c.id,
        headline: c.headline.text,
        headlineChunks: c.headlineChunks,
        kpiItems: c.kpiItems.map((k) => k.text),
        zoneA: c.zoneA.text,
        zoneB: c.zoneB.text,
      })),
    });

  let hardCraft = evalDraftCraftHardBlocks(draft);

  // Accuracy Gate BLOCK OR Deterministic Craft Hard-Block -> 1st repair
  if (gateReport.status === "BLOCK" || !hardCraft.passed) {
    const blockLines = [
      ...gateReport.findings
        .filter((f) => f.severity === "BLOCK")
        .map((f) => `- [${f.gate}/${f.code}] (${f.location ?? "root"}) ${f.message}`),
      ...hardCraft.defects.map(
        (d) => `- [CRAFT/${d.code}] (${d.slot}) "${d.quote}" -> ${d.reason} (대안: ${d.suggestedPattern})`,
      ),
    ];
    const compactBlocks = blockLines.slice(0, 12).join("\n").slice(0, 1450);
    const repairPrompt = `${userPrompt}\n\n[정확성(G01~G11) 및 편집장 Craft 차단 사유 — 위반 슬롯만 정확히 개작해 전체 JSON을 다시 출력하세요]\n${compactBlocks}`;
    try {
      const secondRaw = await input.llmCall({
        systemPrompt: WHOLE_EDITION_SYSTEM_PROMPT_V115,
        userPrompt: repairPrompt,
      });
      latestParsed = llmWholeEditionOutputSchema.parse(secondRaw);
      draft = materializeDraftFromLlmOutput(latestParsed, input);
      gateReport = evaluateAllWriterGates(draft);
      hardCraft = evalDraftCraftHardBlocks(draft);
      repaired = true;
    } catch {
      // 교정 호출 실패 시 첫 초안과 보고 유지
    }
  }

  // Layer B + C: Independent Non-Compensatory Craft 4.0 Judge (`min(C1..C4) >= 4.0`) + 1-shot targeted repair if not yet repaired
  let craftVerdict = evaluateCraftJudgeVerdict({
    deterministicDefects: hardCraft.defects,
  });

  if (gateReport.status !== "BLOCK" && input.craftJudgeLlmCall) {
    const serializeForJudge = (d: DraftV115) =>
      JSON.stringify(
        {
          region: d.region,
          cadence: d.cadence,
          audience: d.audience,
          coverTitle: d.cover.title.text,
          coverLead: d.cover.lead.text,
          briefing: d.briefing.map((b) => b.text),
          cards: d.cards.map((c) => ({
            id: c.id,
            headline: c.headline.text,
            kpiItems: c.kpiItems.map((k) => k.text),
            zoneA: c.zoneA.text,
            zoneB: c.zoneB.text,
          })),
        },
        null,
        2,
      );

    try {
      const draftForJudge = serializeForJudge(draft);
      const judgeOut = await input.craftJudgeLlmCall({
        systemPrompt: CRAFT_JUDGE_SYSTEM_PROMPT,
        userPrompt: `[심사 대상 뉴스레터 원고]\n${draftForJudge}`,
      });
      craftVerdict = evaluateCraftJudgeVerdict({
        deterministicDefects: hardCraft.defects,
        judgeOutput: judgeOut,
        serializedDraftForQuoteCheck: draftForJudge,
        requireJudgeOutput: true,
      });

      if (!craftVerdict.passed && !repaired && craftVerdict.defects.length > 0) {
        const compactFactsForRepair = buildBoundedFactPackSummaryJson(9_500);
        const lockedFactsForRepair = (
          pass1FactLockJson
            ? `${pass1FactLockJson}\n${compactFactsForRepair}`
            : compactFactsForRepair
        ).slice(0, 10_500);
        const craftRepairUserPrompt = buildEditorialCraftRepairUserPrompt({
          kind: "newsletter",
          lockedFactsSummary: lockedFactsForRepair,
          draftJson: JSON.stringify(latestParsed),
          defects: craftVerdict.defects.slice(0, 6),
        });
        const repairedRaw = await input.llmCall({
          systemPrompt: `${WHOLE_EDITION_SYSTEM_PROMPT_V115}\n\n${CRAFT_REPAIR_SYSTEM_PROMPT}`,
          userPrompt: craftRepairUserPrompt,
        });
        const candidateParsed = llmWholeEditionOutputSchema.parse(repairedRaw);
        const candidateDraft = materializeDraftFromLlmOutput(candidateParsed, input);
        const candidateGate = evaluateAllWriterGates(candidateDraft);
        const candidateHardCraft = evalDraftCraftHardBlocks(candidateDraft);
        // 퇴고본이 정확성 게이트(G01~G11)를 통과하고 결정론 결함이 줄어들거나 0건일 때만 채택
        if (
          candidateGate.status !== "BLOCK" &&
          candidateHardCraft.defects.length <= hardCraft.defects.length
        ) {
          latestParsed = candidateParsed;
          draft = candidateDraft;
          gateReport = candidateGate;
          hardCraft = candidateHardCraft;
          repaired = true;
          const reDraftForJudge = serializeForJudge(draft);
          const reJudgeOut = await input.craftJudgeLlmCall({
            systemPrompt: CRAFT_JUDGE_SYSTEM_PROMPT,
            userPrompt: `[심사 대상 뉴스레터 원고 (1회 퇴고본)]\n${reDraftForJudge}`,
          });
          craftVerdict = evaluateCraftJudgeVerdict({
            deterministicDefects: hardCraft.defects,
            judgeOutput: reJudgeOut,
            serializedDraftForQuoteCheck: reDraftForJudge,
            requireJudgeOutput: true,
          });
        }
      }
    } catch {
      // Fail-Closed: Judge 호출 예외 발생 시 무심사 통과를 허용하지 않음
      craftVerdict = evaluateCraftJudgeVerdict({
        deterministicDefects: hardCraft.defects,
        judgeOutput: null,
        requireJudgeOutput: true,
      });
    }
  }

  return { draft, gateReport, craftVerdict, repaired };
}
