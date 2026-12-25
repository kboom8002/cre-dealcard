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
  WHOLE_EDITION_SYSTEM_PROMPT_V115,
  buildWholeEditionUserPromptV115,
  type V115MarketTemp,
  type V115VoicePreset,
} from "@/ai/prompts/v11/whole-edition-prompt-v115";
import { formatKoreanWonShort } from "./fact-pack-builder";
import { evaluateGateG11 } from "./gate-g11-editorial-honesty";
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
  briefing: z.array(z.string().min(1)).min(1).max(3),
  teaser: z.object({
    title: z.string().min(1),
    bullets: z.array(z.string().min(1)).min(1).max(3),
  }),
  deskPrompt: deskPromptSchema.optional(),
});
export type LlmWholeEditionOutput = z.infer<typeof llmWholeEditionOutputSchema>;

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
  llmCall: (args: {
    systemPrompt: string;
    userPrompt: string;
  }) => Promise<unknown>;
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
 * Pure presentation helper:
 *  1) Converts awkward sub-1억 decimal Korean money tokens (`0.54억 원` -> `5,400만 원`, `0.5억` -> `5,000만`).
 *  2) Adds thousand commas inside Korean 4+ digit `억/만/조 원` values including decimals
 *     (e.g. `3066억 원` -> `3,066억 원`, `2250.9억 원` -> `2,250.9억 원`) without touching years (`2026년`).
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
  return subEokFixed.replace(
    /(?<![\d,.])(\d{4,6})((?:\.\d+)?)(?=\s*(?:억|만|조)(?:\s*원)?(?:\s*\/\s*평)?)/g,
    (_full, intPart: string, decPart: string) =>
      `${Number(intPart).toLocaleString("ko-KR")}${decPart}`,
  );
}

export function materializeDraftFromLlmOutput(
  output: LlmWholeEditionOutput,
  input: Pick<WriteWholeEditionInput, "cadence" | "audience" | "region" | "period" | "pack" | "charts">,
): DraftV115 {
  const factMap = new Map(input.pack.facts.map((f) => [f.id, f]));
  const allRefs = buildSourceRefsForPack(input.pack);
  const refBySourceId = new Map(input.pack.sources.map((s, i) => [s.id, allRefs[i]]));
  const defaultPointLabel = input.audience === "owner" ? "보유 포인트" : "매수 포인트";

  const cards: CardV115[] = output.cards.map((raw) => {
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
  repaired: boolean;
}> {
  const factPackSummaryJson = JSON.stringify(
    {
      cutoff: input.pack.cutoff,
      facts: input.pack.facts.map((f) => {
        const displayAmount = f.amountKrw ? formatKoreanWonShort(BigInt(f.amountKrw)) : undefined;
        const displayWonPerPy =
          f.quantity?.unit === "KRW/land-py" || f.quantity?.unit === "KRW/gfa-py"
            ? `${formatKoreanWonShort(BigInt(Math.round(Number(f.quantity.decimal))))}/평`
            : undefined;
        const displayArea = f.rawAreaSqm
          ? `${f.rawAreaSqm.toFixed(1)}㎡ (약 ${Math.round(f.rawAreaSqm / 3.305785)}평)`
          : undefined;
        const src = input.pack.sources.find((s) => f.sourceIds.includes(s.id));
        return {
          id: f.id,
          eventId: f.eventId,
          region: f.region,
          place: f.place,
          asset: f.asset,
          publishedDate: src?.publishedAt.slice(0, 10),
          metric: f.metric,
          denominator: f.denominator,
          stage: f.stage,
          structure: f.structure,
          status: f.status,
          eventDate: f.eventAt.slice(0, 10),
          sample: f.sample,
          displayAmount,
          displayWonPerPy,
          displayArea,
          displayMacroValue:
            f.quantity?.unit === "pct"
              ? `${Number(f.quantity.decimal).toFixed(2)}%`
              : f.quantity?.unit === "bp"
                ? `${f.quantity.decimal}bp`
                : undefined,
          comparisonMode: f.comparisonMode,
        };
      }),
    },
    null,
    2,
  );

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
    myMoneySummary: input.myMoneySummary,
    publishedIndexSummary: input.publishedIndexSummary,
  });

  const firstRaw = await input.llmCall({
    systemPrompt: WHOLE_EDITION_SYSTEM_PROMPT_V115,
    userPrompt,
  });
  const firstParsed = llmWholeEditionOutputSchema.parse(firstRaw);
  let draft = materializeDraftFromLlmOutput(firstParsed, input);
  let gateReport = mergeGateReports(
    evaluateGatesG01ToG06(draft, input.pack),
    evaluateGateG11(draft, input.pack),
  );
  let repaired = false;

  if (gateReport.status === "BLOCK") {
    const repairPrompt = `${userPrompt}\n\n[G01~G06·G11 차단 사유 — 위반 항목만 정확히 교정해 전체 JSON을 다시 출력하세요]\n${gateReport.findings
      .filter((f) => f.severity === "BLOCK")
      .map((f) => `- [${f.gate}/${f.code}] (${f.location ?? "root"}) ${f.message}`)
      .join("\n")}`;
    try {
      const secondRaw = await input.llmCall({
        systemPrompt: WHOLE_EDITION_SYSTEM_PROMPT_V115,
        userPrompt: repairPrompt,
      });
      const secondParsed = llmWholeEditionOutputSchema.parse(secondRaw);
      draft = materializeDraftFromLlmOutput(secondParsed, input);
      gateReport = mergeGateReports(
        evaluateGatesG01ToG06(draft, input.pack),
        evaluateGateG11(draft, input.pack),
      );
      repaired = true;
    } catch {
      // 교정 호출이 시간 예산 초과·응답 실패로 끝나면 첫 초안과 차단 보고를 그대로 반환한다(결과는 보류 처리).
    }
  }

  return { draft, gateReport, repaired };
}
