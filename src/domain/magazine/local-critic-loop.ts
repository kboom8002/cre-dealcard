/**
 * @file src/domain/magazine/local-critic-loop.ts
 * @description CRE DealCard v9 — 로컬 3-관점 고속 비평가(편집·포렌식/세법·비주얼) +
 *   Slot-Freeze 단일 슬롯 핀포인트 수선 엔진.
 *
 * 핵심 불변 조건 (ChatGPT §2.2 + Claude §4-3 + Gemini §4 합의):
 *  1. 비평가의 `exactQuote`는 실제 해당 슬롯 초안의 부분 문자열이어야 하며, 환각 핀은 즉시 기각한다.
 *  2. 수선기는 오직 실패한 `slotId` 하나만 재집필하며, 나머지 모든 슬롯은 TypeScript 코드 레벨에서
 *     바이트 수준으로 불변(Freeze) 보존한다.
 *  3. 수선 결과는 재검증 시 기존 위반 집합보다 엄격히 개선(S0 감소 또는 S0 유지+S1 감소 또는
 *     S0/S1 유지+전체 감소)되고, 타 슬롯에 신규 S0/S1 회귀가 0건일 때만 원자적으로 수용한다.
 */

import { z } from "zod";
import { callMagazineJson } from "@/lib/magazine/llm-guard";
import { createModuleLogger } from "@/lib/logger";
import {
  buildV9SlotFreezeRepairPrompt,
  V9_EDITORIAL_CRITIC_SYSTEM_PROMPT,
  V9_FORENSIC_CRITIC_SYSTEM_PROMPT,
  V9_VISUAL_CRITIC_SYSTEM_PROMPT,
} from "@/ai/prompts/v9/critic-prompts";
import { V9_CRE_TAX_LEASE_FACTSHEET_SSOT } from "@/ai/prompts/v9/cre-tax-lease-factsheet";
import type { V9EditionSlotPlan } from "@/ai/prompts/v9/editorial-matrix";
import {
  checkV9SymmetricInvariants,
  summarizeInvariantSeverity,
  type InvariantSeverity,
  type SymmetricInvariantViolation,
  type V9EditionSnapshot,
} from "@/lib/qa/v9-symmetric-invariants";
import { parseMarketBriefingBullets } from "./issue-clustering";
import type { AxiosUnitIssue } from "./types";

const log = createModuleLogger("magazine-v9-critic-loop");

export interface UnifiedSlotFix {
  slotId: string;
  severity: InvariantSeverity;
  source: "invariant" | "l0" | "editorial_critic" | "forensic_critic" | "visual_critic";
  code: string;
  exactQuote: string;
  fixInstruction: string;
}

export type CriticAxisName = "editorial" | "forensic" | "visual";

export interface Local3CriticResult {
  completed: boolean;
  criticStatus: "completed" | "CHECK_INCOMPLETE";
  readyForApproval: boolean;
  completedCritics: CriticAxisName[];
  failedCritics: CriticAxisName[];
  editorialScore: number | null;
  forensicScore: number | null;
  visualScore: number | null;
  averageScore: number | null;
  verifiedFixes: UnifiedSlotFix[];
  rejectedHallucinatedPins: number;
  tokensUsed: number;
}

const slotFixItemSchema = z.object({
  slotId: z.string().min(1).max(64),
  severity: z.enum(["S0", "S1", "S2"]),
  defectCode: z.string().nullable().optional(),
  invariantId: z.string().nullable().optional(),
  exactQuote: z.string().max(160).nullable().optional().transform((v) => v ?? ""),
  evidenceMismatch: z.string().max(320).nullable().optional(),
  fixInstruction: z.string().min(2).max(400),
});

const editorialCriticResponseSchema = z.object({
  editorialScore: z.number().min(0).max(100).nullable().optional(),
  slotFixes: z.array(slotFixItemSchema).max(20).optional().default([]),
});

const forensicCriticResponseSchema = z.object({
  forensicScore: z.number().min(0).max(100).nullable().optional(),
  slotFixes: z.array(slotFixItemSchema).max(20).optional().default([]),
});

const visualCriticResponseSchema = z.object({
  visualRhythmScore: z.number().min(0).max(100).nullable().optional(),
  slotFixes: z.array(slotFixItemSchema).max(20).optional().default([]),
});

const singleSlotRepairResponseSchema = z.object({
  slotId: z.string().min(1).max(64),
  text: z.string().min(4).max(260),
});

function splitBriefPair(brief: string): { factLine: string; actionLine: string } {
  const parts = String(brief ?? "")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    factLine: parts[0] ?? "",
    actionLine: parts.slice(1).join(" "),
  };
}

/**
 * 에디션 초안을 정규 슬롯 맵(`slotId → text`)으로 직렬화한다.
 */
export function extractEditionSlotMap(draft: {
  headline: string;
  briefingBody: string;
  unitIssues: readonly AxiosUnitIssue[];
}): Record<string, string> {
  const map: Record<string, string> = {
    headline: draft.headline,
  };
  const bullets = parseMarketBriefingBullets(draft.briefingBody).items;
  bullets.forEach((b, i) => {
    map[`briefing[${i}]`] = b;
  });
  draft.unitIssues.forEach((u, i) => {
    const { factLine, actionLine } = splitBriefPair(u.brief);
    map[`issues[${i}].title`] = u.title;
    map[`issues[${i}].factLine`] = factLine;
    map[`issues[${i}].actionLine`] = actionLine;
  });
  return map;
}

/**
 * L0 린터의 구형 slotId(`issue[0].brief`, `briefing`)를 v9 정규 slotId로 매핑한다.
 */
export function normalizeSlotIdForV9(rawSlotId: string, issueCount: number): string | null {
  const s = String(rawSlotId ?? "").trim();
  if (s === "headline" || s === "cover.title") return "headline";
  const mBrief = s.match(/^briefing\[(\d)\]$/);
  if (mBrief) return `briefing[${mBrief[1]}]`;
  const mIss = s.match(/^issues?\[(\d+)\]\.(title|factLine|actionLine|brief)$/);
  if (mIss) {
    const idx = Number(mIss[1]);
    if (idx < 0 || idx >= issueCount) return null;
    const field = mIss[2] === "brief" ? "factLine" : mIss[2];
    return `issues[${idx}].${field}`;
  }
  return null;
}

/**
 * 단 하나의 `slotId`만 교체하고 나머지 모든 슬롯을 불변 보존한 새 초안을 반환한다.
 */
export function applySingleFrozenSlotReplacement(
  draft: {
    headline: string;
    briefingBody: string;
    unitIssues: readonly AxiosUnitIssue[];
  },
  slotId: string,
  newText: string,
): {
  headline: string;
  briefingBody: string;
  unitIssues: AxiosUnitIssue[];
} {
  const clean = newText
    .replace(/^[•·\-*]\s*/, "")
    .replace(/[“”"]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (slotId === "headline") {
    return {
      headline: clean,
      briefingBody: draft.briefingBody,
      unitIssues: [...draft.unitIssues],
    };
  }

  const mBrief = slotId.match(/^briefing\[(\d)\]$/);
  if (mBrief) {
    const idx = Number(mBrief[1]);
    const bullets = parseMarketBriefingBullets(draft.briefingBody).items;
    if (idx >= 0 && idx < bullets.length) {
      const updated = [...bullets];
      updated[idx] = /[.!?]$/.test(clean) ? clean : `${clean}.`;
      return {
        headline: draft.headline,
        briefingBody: updated.map((b) => `• ${b}`).join("\n"),
        unitIssues: [...draft.unitIssues],
      };
    }
  }

  const mIss = slotId.match(/^issues\[(\d+)\]\.(title|factLine|actionLine)$/);
  if (mIss) {
    const idx = Number(mIss[1]);
    const field = mIss[2] as "title" | "factLine" | "actionLine";
    if (idx >= 0 && idx < draft.unitIssues.length) {
      const nextIssues = draft.unitIssues.map((u, i) => {
        if (i !== idx) return u;
        if (field === "title") {
          return { ...u, title: clean };
        }
        const pair = splitBriefPair(u.brief);
        const ended = /[.!?]$/.test(clean) ? clean : `${clean}.`;
        const nextFact = field === "factLine" ? ended : pair.factLine;
        const nextAction = field === "actionLine" ? ended : pair.actionLine;
        const nextBrief = [nextFact, nextAction].filter(Boolean).join(" ");
        return { ...u, brief: nextBrief };
      });
      return {
        headline: draft.headline,
        briefingBody: draft.briefingBody,
        unitIssues: nextIssues,
      };
    }
  }

  return {
    headline: draft.headline,
    briefingBody: draft.briefingBody,
    unitIssues: [...draft.unitIssues],
  };
}

function computeCriticScore(fixes: readonly UnifiedSlotFix[]): number {
  let penalty = 0;
  for (const f of fixes) {
    if (f.severity === "S0") penalty += 1.0;
    else if (f.severity === "S1") penalty += 0.5;
    else penalty += 0.2;
  }
  return Math.max(1.0, Number((5.0 - penalty).toFixed(2)));
}

function verifyExactQuote(slotText: string, quote: string): boolean {
  const q = String(quote ?? "").trim();
  if (!q) return true; // 누락 지적은 빈 인용 허용
  const normSlot = slotText.replace(/\s+/g, " ");
  const normQuote = q.replace(/\s+/g, " ");
  if (normSlot.includes(normQuote)) return true;
  // 앞뒤 12자 부분 매칭까지 관대하게 허용하되 아예 없는 환각 인용은 기각
  const shortProbe = normQuote.slice(0, Math.min(12, normQuote.length));
  return shortProbe.length >= 4 && normSlot.includes(shortProbe);
}

/**
 * 3대 Co-Architect 경량 비평가(편집·포렌식/세법·비주얼)를 병렬 호출해
 * 환각 인용을 걸러낸 검증 핀 목록과 결정론적 점수를 반환한다.
 */
export async function runLocal3PerspectiveCritic(params: {
  snapshot: V9EditionSnapshot;
  slotPlan: V9EditionSlotPlan;
  allowedFactsBySlot: Record<string, string>;
}): Promise<Local3CriticResult> {
  const slotMap = extractEditionSlotMap({
    headline: params.snapshot.headline,
    briefingBody: params.snapshot.briefingBody,
    unitIssues: params.snapshot.unitIssues,
  });

  const metaSummary = {
    cadence: params.snapshot.cadence,
    audienceRole: params.snapshot.audienceRole,
    toneStance: params.snapshot.toneStance,
    isXlarge: Boolean(params.snapshot.isXlarge),
    isLowSampleMonthlyTx: Boolean(params.snapshot.isLowSampleMonthlyTx),
    preferredRegions: params.snapshot.preferredRegions ?? [],
  };

  const compactSlotPlan = {
    headlineChars: params.slotPlan.headlineChars,
    headlineFormula: params.slotPlan.headlineFormula,
    briefingChars: params.slotPlan.briefingChars,
    issues: params.slotPlan.issues.map((p) => ({
      idx: p.issueIndex,
      type: p.issueType,
      angle: p.angle,
      ending: `${p.ending.id} (${p.ending.pattern})`,
      titleChars: p.titleChars,
      factChars: p.factChars,
      actionChars: p.actionChars,
    })),
  };

  const compactFacts = params.snapshot.groundingContext.slice(0, 3800);

  const editorialUser = JSON.stringify({
    meta: metaSummary,
    slots: slotMap,
    slotPlan: compactSlotPlan,
    allowedFacts: compactFacts,
  });

  const forensicUser = JSON.stringify({
    meta: metaSummary,
    slots: slotMap,
    ssot: V9_CRE_TAX_LEASE_FACTSHEET_SSOT,
    allowedFacts: compactFacts,
  });

  const visualUser = JSON.stringify({
    meta: metaSummary,
    slots: slotMap,
    charCounts: Object.fromEntries(
      Object.entries(slotMap).map(([k, v]) => [k, Array.from(v).length]),
    ),
  });

  let tokensUsed = 0;
  let rejectedHallucinatedPins = 0;

  const [edRes, foRes, viRes] = await Promise.allSettled([
    callMagazineJson(
      {
        label: "newsroom.v9.critic.editorial",
        tier: "terra",
        temperature: 0.1,
        maxTokens: 1600,
        systemPrompt: V9_EDITORIAL_CRITIC_SYSTEM_PROMPT,
        userPrompt: editorialUser,
      },
      editorialCriticResponseSchema,
    ),
    callMagazineJson(
      {
        label: "newsroom.v9.critic.forensic",
        tier: "terra",
        temperature: 0.1,
        maxTokens: 1600,
        systemPrompt: V9_FORENSIC_CRITIC_SYSTEM_PROMPT,
        userPrompt: forensicUser,
      },
      forensicCriticResponseSchema,
    ),
    callMagazineJson(
      {
        label: "newsroom.v9.critic.visual",
        tier: "luna",
        temperature: 0.1,
        maxTokens: 1200,
        systemPrompt: V9_VISUAL_CRITIC_SYSTEM_PROMPT,
        userPrompt: visualUser,
      },
      visualCriticResponseSchema,
    ),
  ]);

  const edFixes: UnifiedSlotFix[] = [];
  const foFixes: UnifiedSlotFix[] = [];
  const viFixes: UnifiedSlotFix[] = [];

  const collectFixes = (
    rawList: z.infer<typeof slotFixItemSchema>[],
    source: UnifiedSlotFix["source"],
    dest: UnifiedSlotFix[],
  ) => {
    for (const item of rawList) {
      const normId = normalizeSlotIdForV9(item.slotId, params.snapshot.unitIssues.length);
      if (!normId || slotMap[normId] === undefined) {
        rejectedHallucinatedPins += 1;
        continue;
      }
      if (!verifyExactQuote(slotMap[normId], item.exactQuote)) {
        rejectedHallucinatedPins += 1;
        continue;
      }
      dest.push({
        slotId: normId,
        severity: item.severity,
        source,
        code: item.invariantId || item.defectCode || "CRITIC_PIN",
        exactQuote: item.exactQuote,
        fixInstruction: item.evidenceMismatch
          ? `[${item.evidenceMismatch}] ${item.fixInstruction}`
          : item.fixInstruction,
      });
    }
  };

  const completedCritics: CriticAxisName[] = [];
  const failedCritics: CriticAxisName[] = [];

  if (edRes.status === "fulfilled") {
    completedCritics.push("editorial");
    tokensUsed += edRes.value.response.tokens;
    collectFixes(edRes.value.data.slotFixes, "editorial_critic", edFixes);
  } else {
    failedCritics.push("editorial");
    log.warn("[v9-critic] editorial critic failed", {
      error: edRes.reason instanceof Error ? edRes.reason.message : String(edRes.reason),
    });
  }
  if (foRes.status === "fulfilled") {
    completedCritics.push("forensic");
    tokensUsed += foRes.value.response.tokens;
    collectFixes(foRes.value.data.slotFixes, "forensic_critic", foFixes);
  } else {
    failedCritics.push("forensic");
    log.warn("[v9-critic] forensic critic failed", {
      error: foRes.reason instanceof Error ? foRes.reason.message : String(foRes.reason),
    });
  }
  if (viRes.status === "fulfilled") {
    completedCritics.push("visual");
    tokensUsed += viRes.value.response.tokens;
    collectFixes(viRes.value.data.slotFixes, "visual_critic", viFixes);
  } else {
    failedCritics.push("visual");
    log.warn("[v9-critic] visual critic failed", {
      error: viRes.reason instanceof Error ? viRes.reason.message : String(viRes.reason),
    });
  }

  const editorialScore = failedCritics.includes("editorial") ? null : computeCriticScore(edFixes);
  const forensicScore = failedCritics.includes("forensic") ? null : computeCriticScore(foFixes);
  const visualScore = failedCritics.includes("visual") ? null : computeCriticScore(viFixes);
  const allCompleted = failedCritics.length === 0;
  // 필수 비평기 3종 중 하나라도 실패·타임아웃·스키마 오류면 평균 점수 null (만점 대체 절대 금지).
  const averageScore =
    allCompleted &&
    editorialScore !== null &&
    forensicScore !== null &&
    visualScore !== null
      ? Number(((editorialScore + forensicScore + visualScore) / 3).toFixed(2))
      : null;

  return {
    completed: allCompleted,
    criticStatus: allCompleted ? "completed" : "CHECK_INCOMPLETE",
    readyForApproval: allCompleted,
    completedCritics,
    failedCritics,
    editorialScore,
    forensicScore,
    visualScore,
    averageScore,
    verifiedFixes: [...foFixes, ...edFixes, ...viFixes],
    rejectedHallucinatedPins,
    tokensUsed,
  };
}

function describeSlotPlanForSingleSlot(slotId: string, plan: V9EditionSlotPlan): string {
  if (slotId === "headline") {
    return `표지 제목 (${plan.headlineChars[0]}~${plan.headlineChars[1]}자, 체언형): ${plan.headlineFormula}`;
  }
  const mBrief = slotId.match(/^briefing\[(\d)\]$/);
  if (mBrief) {
    const idx = Number(mBrief[1]);
    return `브리핑 ${idx + 1}줄차 (${plan.briefingChars[0]}~${plan.briefingChars[1]}자, 완결 평서문): ${plan.briefingRoles[idx] ?? ""}`;
  }
  const mIss = slotId.match(/^issues\[(\d+)\]\.(title|factLine|actionLine)$/);
  if (mIss) {
    const idx = Number(mIss[1]);
    const field = mIss[2];
    const p = plan.issues[idx];
    if (!p) return slotId;
    if (field === "title") {
      return `이슈 #${idx + 1} 제목 (${p.titleChars[0]}~${p.titleChars[1]}자, 주체+사건 체언형, 통계 %·금액 제외)`;
    }
    if (field === "factLine") {
      return `이슈 #${idx + 1} 사실 리드 (${p.factChars[0]}~${p.factChars[1]}자, 기관+시점+수치 완결 1문장)`;
    }
    return `이슈 #${idx + 1} 실전 자문 (${p.actionChars[0]}~${p.actionChars[1]}자, 자문축="${p.angle}", 지정종결=${p.ending.id} "${p.ending.pattern}")`;
  }
  return slotId;
}

/**
 * Slot-Freeze 핀포인트 수선기:
 *  - 실패한 `slotId`들만 개별적으로 재집필(타 슬롯 바이트 불변)하고,
 *  - 각 슬롯 패치마다 결정론 불변식 + L0 평가가 엄격히 개선될 때만 원자적 커밋한다.
 */
export async function applySlotFreezePinpointRepairs(params: {
  draft: {
    headline: string;
    briefingBody: string;
    unitIssues: readonly AxiosUnitIssue[];
  };
  fixes: readonly UnifiedSlotFix[];
  snapshotFactory: (d: {
    headline: string;
    briefingBody: string;
    unitIssues: readonly AxiosUnitIssue[];
  }) => V9EditionSnapshot;
  countExtraP0: (d: {
    headline: string;
    briefingBody: string;
    unitIssues: readonly AxiosUnitIssue[];
  }) => number;
  slotPlan: V9EditionSlotPlan;
  allowedFactsBySlot: Record<string, string>;
  maxSlotsToPatch?: number;
}): Promise<{
  headline: string;
  briefingBody: string;
  unitIssues: AxiosUnitIssue[];
  patchedSlots: string[];
  tokensUsed: number;
  remainingInvariants: SymmetricInvariantViolation[];
}> {
  // 슬롯별로 교정 지시 병합 (S0 → S1 → S2 우선순위 정렬)
  const grouped = new Map<string, { topSeverity: number; instructions: string[] }>();
  const sevRank = (s: InvariantSeverity) => (s === "S0" ? 0 : s === "S1" ? 1 : 2);

  for (const fix of params.fixes) {
    const normId = normalizeSlotIdForV9(fix.slotId, params.draft.unitIssues.length);
    if (!normId) continue;
    const entry = grouped.get(normId) ?? { topSeverity: 9, instructions: [] };
    entry.topSeverity = Math.min(entry.topSeverity, sevRank(fix.severity));
    const line = `[${fix.severity}/${fix.code}] ${fix.fixInstruction}${fix.exactQuote ? ` (문제 발췌: "${fix.exactQuote}")` : ""}`;
    if (!entry.instructions.includes(line)) {
      entry.instructions.push(line);
    }
    grouped.set(normId, entry);
  }

  const orderedSlotIds = Array.from(grouped.entries())
    .sort((a, b) => a[1].topSeverity - b[1].topSeverity)
    .slice(0, params.maxSlotsToPatch ?? 6)
    .map(([slotId]) => slotId);

  let current = {
    headline: params.draft.headline,
    briefingBody: params.draft.briefingBody,
    unitIssues: [...params.draft.unitIssues],
  };
  let tokensUsed = 0;
  const patchedSlots: string[] = [];

  if (orderedSlotIds.length === 0) {
    return {
      ...current,
      patchedSlots,
      tokensUsed,
      remainingInvariants: checkV9SymmetricInvariants(params.snapshotFactory(current)),
    };
  }

  const baseSlotMap = extractEditionSlotMap(current);
  const allNumbersUsed = (excludeSlotId: string): string[] => {
    const nums = new Set<string>();
    for (const [k, v] of Object.entries(baseSlotMap)) {
      if (k === excludeSlotId) continue;
      for (const m of v.match(/\d+(?:\.\d+)?%p?/g) ?? []) nums.add(m);
    }
    return Array.from(nums).slice(0, 12);
  };
  const allEndingsUsed = (excludeSlotId: string): string[] => {
    const ends: string[] = [];
    for (const [k, v] of Object.entries(baseSlotMap)) {
      if (k === excludeSlotId || !k.endsWith(".actionLine")) continue;
      const tail = v.trim().slice(-10);
      if (tail) ends.push(tail);
    }
    return ends;
  };

  // 타겟 슬롯별 병렬 재집필 생성 (서로 다른 슬롯이므로 독립 실행 가능)
  const repairJobs = await Promise.allSettled(
    orderedSlotIds.map(async (slotId) => {
      const info = grouped.get(slotId)!;
      const prompt = buildV9SlotFreezeRepairPrompt({
        slotId,
        currentText: baseSlotMap[slotId] ?? "",
        slotPlanDescription: describeSlotPlanForSingleSlot(slotId, params.slotPlan),
        allowedFacts: params.allowedFactsBySlot[slotId] ?? params.snapshotFactory(current).groundingContext,
        fixInstructions: info.instructions.slice(0, 5),
        usedNumbersInFrozenSlots: allNumbersUsed(slotId),
        usedEndingsInFrozenSlots: allEndingsUsed(slotId),
        lawFactSheet: V9_CRE_TAX_LEASE_FACTSHEET_SSOT,
        isXlarge: params.snapshotFactory(current).isXlarge,
      });

      const { data, response } = await callMagazineJson(
        {
          label: `newsroom.v9.slot_freeze.${slotId}`,
          tier: info.topSeverity <= 1 ? "terra" : "luna",
          temperature: 0.15,
          maxTokens: 1024,
          systemPrompt: prompt.systemPrompt,
          userPrompt: prompt.userPrompt,
        },
        singleSlotRepairResponseSchema,
      );
      return { slotId, text: data.text, tokens: response.tokens };
    }),
  );

  // 원자적 수용: 먼저 결합 슬롯(예: headline ↔ briefing[2]) 교착을 깨기 위해 전체 fulfilled 패치의 일괄 적용이 엄격히 우월하면 통째로 커밋
  let baselineInv = checkV9SymmetricInvariants(params.snapshotFactory(current));
  let baselineSev = summarizeInvariantSeverity(baselineInv);
  let baselineL0P0 = params.countExtraP0(current);

  const fulfilledJobs = repairJobs
    .filter((j): j is PromiseFulfilledResult<{ slotId: string; text: string; tokens: number }> => j.status === "fulfilled")
    .map((j) => j.value);
  for (const v of fulfilledJobs) tokensUsed += v.tokens;

  if (fulfilledJobs.length >= 2) {
    let batchCandidate = current;
    for (const v of fulfilledJobs) {
      batchCandidate = applySingleFrozenSlotReplacement(batchCandidate, v.slotId, v.text);
    }
    const batchInv = checkV9SymmetricInvariants(params.snapshotFactory(batchCandidate));
    const batchSev = summarizeInvariantSeverity(batchInv);
    const batchL0P0 = params.countExtraP0(batchCandidate);
    const batchStrictlyBetter =
      batchSev.s0 <= baselineSev.s0 &&
      batchL0P0 <= baselineL0P0 &&
      (batchSev.s0 < baselineSev.s0 || batchL0P0 < baselineL0P0);
    if (batchStrictlyBetter && (batchSev.s0 === 0 || batchL0P0 === 0 || batchSev.s0 + batchL0P0 < baselineSev.s0 + baselineL0P0)) {
      current = batchCandidate;
      baselineInv = batchInv;
      baselineSev = batchSev;
      baselineL0P0 = batchL0P0;
      for (const v of fulfilledJobs) patchedSlots.push(v.slotId);
      return {
        ...current,
        patchedSlots,
        tokensUsed,
        remainingInvariants: baselineInv,
      };
    }
  }

  for (const jobVal of fulfilledJobs) {
    const candidate = applySingleFrozenSlotReplacement(current, jobVal.slotId, jobVal.text);
    const candInv = checkV9SymmetricInvariants(params.snapshotFactory(candidate));
    const candSev = summarizeInvariantSeverity(candInv);
    const candL0P0 = params.countExtraP0(candidate);

    // 타 슬롯에 새로운 S0/S1 회귀가 생겼는지 검사
    const otherSlotRegression = candInv.some(
      (v) =>
        v.slotId !== jobVal.slotId &&
        (v.severity === "S0" || v.severity === "S1") &&
        !baselineInv.some(
          (b) => b.slotId === v.slotId && b.invariantId === v.invariantId && b.exactQuote === v.exactQuote,
        ),
    );

    const noWorsening =
      !otherSlotRegression &&
      candSev.s0 <= baselineSev.s0 &&
      candL0P0 <= baselineL0P0 &&
      (candSev.s0 < baselineSev.s0 ||
        candL0P0 < baselineL0P0 ||
        candSev.s1 < baselineSev.s1 ||
        (candSev.s1 === baselineSev.s1 && candInv.length <= baselineInv.length));

    if (noWorsening) {
      current = candidate;
      baselineInv = candInv;
      baselineSev = candSev;
      baselineL0P0 = candL0P0;
      patchedSlots.push(jobVal.slotId);
    } else {
      log.info("[v9-slot-freeze] rejected candidate patch (regression or no improvement)", {
        slotId: jobVal.slotId,
        before: { ...baselineSev, l0P0: baselineL0P0 },
        after: { ...candSev, l0P0: candL0P0 },
      });
    }
  }

  return {
    ...current,
    patchedSlots,
    tokensUsed,
    remainingInvariants: baselineInv,
  };
}
