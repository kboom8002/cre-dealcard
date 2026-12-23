/**
 * @file src/domain/building/mobile-im/im-points-generator.ts
 * @description Shared Neuro-Symbolic IM 3-Point Generator (`ai-points` + `from-dealcard`).
 *
 * Supports `seedHeadlines` (e.g. from DealCard's 3 core points) so DealCard -> IM
 * generation keeps the broker's selected highlight themes as headlines while
 * enriching each point's 2~3 line SSOT-grounded body (`brief`).
 */

import { z } from "zod";
import { callLLM, LLMMockNotAllowedError } from "@/ai/llm-client";
import { isDeterministicLLMMode } from "@/ai/llm-determinism";
import { getModel } from "@/ai/model-selector";
import { findNumbersNotInContext } from "@/lib/magazine/ai-comment-schema";
import { createModuleLogger } from "@/lib/logger";
import {
  buildAuthoritativeImFactSheet,
  buildDeterministicImPointsFallback,
  buildImRepairFeedback,
  enforceNominalBulletStyle,
  fetchDynamicImReferenceBlock,
  polishImCopyWithLexicon,
  polishImCopyWithLexiconSync,
  stripLotNumberForPublicCopy,
  validateImGeneratedCopy,
  type WorkspaceImFactInput,
} from "@/domain/building/mobile-im/workspace-ai-enhancer";
import { normalizeTerminology } from "@/domain/building/mobile-im/terminology-normalizer";

const log = createModuleLogger("im-points-generator");

export const imAiPointsRequestSchema = z.object({
  address: z.string().trim().max(200).optional().default(""),
  title: z.string().trim().max(100).optional().default(""),
  posture: z.string().trim().max(40).optional().default("core_income"),
  askingPriceManwon: z.number().nonnegative().optional(),
  gfaSqm: z.union([z.number(), z.string().trim().max(60)]).optional(),
  landAreaSqm: z.union([z.number(), z.string().trim().max(60)]).optional(),
  zoning: z.string().trim().max(80).optional(),
  completionDate: z.string().trim().max(40).optional(),
  rentRollSummary: z.string().trim().max(1200).optional(),
  totalDepositManwon: z.number().nonnegative().optional(),
  totalRentManwon: z.number().nonnegative().optional(),
  calculatedYieldPct: z.number().nonnegative().optional(),
  floorsAbove: z.number().int().nonnegative().optional(),
  floorsBelow: z.number().int().nonnegative().optional(),
  bcrPct: z.number().nonnegative().optional(),
  farPct: z.number().nonnegative().optional(),
  parkingSpaces: z.number().int().nonnegative().optional(),
  elevators: z.number().int().nonnegative().optional(),
  officialLandPriceWonSqm: z.number().nonnegative().optional(),
  handoverNote: z.string().trim().max(300).optional(),
  parcelsCount: z.number().int().nonnegative().optional(),
  landCategoryLabel: z.string().trim().max(40).optional(),
  tenantNames: z.array(z.string().trim().max(80)).max(40).optional(),
  vacantCount: z.number().int().nonnegative().optional(),
  ownerUseCount: z.number().int().nonnegative().optional(),
  nearbyStationText: z.string().trim().max(120).optional(),
  seedHeadlines: z.array(z.string().trim().max(80)).max(3).optional(),
});

export type ImAiPointsInput = z.infer<typeof imAiPointsRequestSchema>;

export interface GeneratedImPoint {
  title: string;
  body: string;
}

export interface GenerateImPointsResult {
  source: "llm" | "deterministic_fallback";
  points: GeneratedImPoint[];
  warnings: string[];
}

const AI_PROMPT_ARTIFACT_RE =
  /(?:\s*·\s*)?(?:소제목\s*유지|앵커\s*유지|특성\s*부각|핵심\s*주제\s*유지|취지\s*유지|강조\s*유지)(?:\s*·\s*)?/g;

export function stripAiPromptArtifacts(text: string): string {
  return String(text ?? "")
    .replace(AI_PROMPT_ARTIFACT_RE, " · ")
    .replace(/(?:\s*·\s*){2,}/g, " · ")
    .replace(/^\s*·\s*|\s*·\s*$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function sanitizeGeneratedPointsForBlind(points: GeneratedImPoint[]): GeneratedImPoint[] {
  const scrubJargon = (t: string) =>
    stripAiPromptArtifacts(stripLotNumberForPublicCopy(t))
      .replace(/(?:인컴형|수익형)\s*투자\s*포스처(?:\s*부합)?/g, "안정적인 임대수익형 매물")
      .replace(/투자\s*포스처/g, "투자 유형")
      .replace(/포스처/g, "유형");
  return points.map((pt) => ({
    title: scrubJargon(pt.title),
    body: scrubJargon(pt.body),
  }));
}

function applySeedHeadlinesToFallback(
  fallback: GeneratedImPoint[],
  seedHeadlines: string[],
  tenantPoolObjects: Array<{ tenant_name: string }>,
): GeneratedImPoint[] {
  return fallback.map((pt, idx) => {
    const rawSeed = (seedHeadlines[idx] || "").trim();
    if (!rawSeed) return pt;
    const polishedSeed = enforceNominalBulletStyle(
      polishImCopyWithLexiconSync(rawSeed, {
        tenantPoolSource: tenantPoolObjects,
        isCompactHeadline: true,
      }),
    ).slice(0, 28);
    return {
      title: polishedSeed || pt.title,
      body: pt.body,
    };
  });
}

function buildImAiPointsSystemPrompt(params: {
  postureOverlay: string;
  fewShotBlock: string;
  ragStyleSnippet: string;
  seedHeadlines?: string[];
}): string {
  const seeds = (params.seedHeadlines ?? []).map((s) => s.trim()).filter(Boolean);
  return [
    `당신은 한국 상업용 부동산(CRE) 기관투자가·전담 중개법인 수준의 투자설명서(IM) 수석 애널리스트입니다.`,
    `제공된 [본건 사전 연산 SSOT 팩트 시트]만을 유일한 수치 근거로 삼아, 매수 검토자의 의사결정을 돕는 핵심 투자 포인트 3가지(입지·물리 제원 / 임대·운영 또는 공간 효율 / 재무 수익성·가치개선)를 상호 배타적(MECE)으로 작성하세요.`,
    ``,
    `[핵심 작성 규율 — 위반 시 즉시 폐기]`,
    `1. 응답은 정확히 3개 항목의 JSON 배열 "points"로 반환하세요:`,
    `   - "title": 공백 포함 24자 이내의 완결된 명사형 핵심 소제목 (마침표·말줄임표 금지)`,
    `   - "body": 공백 포함 115자 이내의 명사형 종결 개조식 핵심 설명 (예: "...역세권 핵심 입지 확보 · ...수익성 기대"). 서술형 경어("~입니다", "~합니다", "~됩니다", "~있습니다", "~제시됩니다") 사용을 절대 금지합니다.`,
    `2. [암산·날조 금지]: 평수, 수익률(%), 실투자금, 평당가, 거리, 연도 등 모든 숫자는 반드시 [본건 사전 연산 SSOT 팩트 시트]에 적힌 값만 그대로 인용하세요. 팩트 시트에 없는 숫자는 절대 추정하거나 계산하지 마세요.`,
    `3. [임차인 상호 정책(D1)]: 실제 렌트롤에 확인된 우량 임차인 상호는 적극 표기하되, 렌트롤에 없는 유명 브랜드(스타벅스, 올리브영 등)는 절대 창작하지 마세요.`,
    `4. [표준 CRE 금융 어휘 & 암묵적 페르소나]:`,
    `   - '60대 자산가', '은퇴 부부', '법인 대표 맞춤' 같은 노골적 독자 호명을 절대 쓰지 마세요.`,
    `   - '세입자' 대신 '임차인', '올수리' 대신 '전면 리모델링', '확실한 수익/원금 보장' 대신 '안정적인 임대 현금흐름/하방 안정성' 등 표준 CRE 용어를 사용하세요.`,
    `5. [블라인드 주소 원칙]: 상세 지번(예: 395-12, 산12-3, 번지)·도로명 건물번호는 절대 기재하지 말고 시·구·동/역세권 단위로만 표기하세요.`,
    seeds.length > 0
      ? `\n[참고 핵심 주제 (본문에 '유지'·'부각' 같은 지시문 표현을 절대 복사하지 말 것)]\n중개인이 딜카드에서 먼저 선택한 주제입니다. 아래 각 번호의 주제에 맞춰 팩트 시트에 근거한 2~3줄 설명("body")을 작성하세요:\n${seeds.map((s, i) => `${i + 1}. ${s}`).join("\n")}`
      : "",
    params.postureOverlay ? `\n[투자 포스처 특화 지침]\n${params.postureOverlay}` : "",
    params.fewShotBlock
      ? `\n[우수 IM 작성 예시 (문체·밀도만 참고하고 예시 속 수치·상호는 본건에 절대 복사 금지)]\n${params.fewShotBlock}`
      : "",
    params.ragStyleSnippet ? `\n${params.ragStyleSnippet}` : "",
    ``,
    `응답 JSON 형식:`,
    `{`,
    `  "points": [`,
    `    { "title": "...", "body": "..." },`,
    `    { "title": "...", "body": "..." },`,
    `    { "title": "...", "body": "..." }`,
    `  ]`,
    `}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function generateImPointsWithSsotFallback(
  input: ImAiPointsInput,
  options?: { timeoutMs?: number },
): Promise<GenerateImPointsResult> {
  const factInput: WorkspaceImFactInput = input;
  const factSheet = buildAuthoritativeImFactSheet(factInput);
  const rawFallback = buildDeterministicImPointsFallback(factInput, factSheet);
  const seedHeadlines = (input.seedHeadlines ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 3);
  const deterministicFallback =
    seedHeadlines.length > 0
      ? applySeedHeadlinesToFallback(rawFallback, seedHeadlines, factSheet.tenantPoolObjects)
      : rawFallback;

  const refBlock = await fetchDynamicImReferenceBlock({
    assetType: factSheet.inferredAssetType,
    priceBand: factSheet.goldenPriceBand,
    posture: factSheet.canonicalPosture,
    sectionType: "investment_thesis",
    address: input.address,
    buildingName: input.title,
  });

  const systemPrompt = buildImAiPointsSystemPrompt({
    ...refBlock,
    seedHeadlines,
  });
  const baseUserPrompt = [
    `[본건 사전 연산 SSOT 팩트 시트]`,
    factSheet.factSheetPromptBlock || `- 소재지: ${stripLotNumberForPublicCopy(input.address) || "미상"}`,
    seedHeadlines.length > 0
      ? `\n[승계 소제목 3선]\n${seedHeadlines.map((s, i) => `${i + 1}) ${s}`).join("\n")}`
      : "",
    ``,
    `위 본건 SSOT 팩트 시트에 근거하여 핵심 장점 3가지를 JSON으로 작성하세요.`,
  ]
    .filter(Boolean)
    .join("\n");

  const temperature = isDeterministicLLMMode() ? 0 : 0.35;

  try {
    let repairFeedback = "";
    let candidatePoints: GeneratedImPoint[] | null = null;

    for (let attempt = 1; attempt <= 2; attempt++) {
      const userPrompt = repairFeedback
        ? `${baseUserPrompt}\n\n${repairFeedback}`
        : baseUserPrompt;

      const llmResult = await callLLM(
        {
          systemPrompt,
          userPrompt,
          model: getModel("terra"),
          temperature,
          maxTokens: 1500,
          responseFormat: "json_object",
        },
        { allowMock: false, ...(options?.timeoutMs ? { timeoutMs: options.timeoutMs } : {}) },
      );

      if ((llmResult as { isMock?: boolean }).isMock) {
        return {
          source: "deterministic_fallback",
          points: sanitizeGeneratedPointsForBlind(deterministicFallback),
          warnings: [],
        };
      }

      const content = typeof llmResult.content === "string" ? llmResult.content.trim() : "";
      if (!content) {
        repairFeedback = "[자가 교정 지시] 직전 응답이 비어 있었습니다. 반드시 유효한 JSON 객체를 반환하세요.";
        continue;
      }

      let jsonObj: { points?: Array<{ title?: string; body?: string }> };
      try {
        jsonObj = JSON.parse(content);
      } catch {
        repairFeedback = "[자가 교정 지시] 직전 응답이 유효한 JSON이 아니었습니다. 순수 JSON만 반환하세요.";
        continue;
      }

      const rawPoints = Array.isArray(jsonObj.points) ? jsonObj.points : [];
      if (rawPoints.length < 3) {
        repairFeedback = "[자가 교정 지시] 반드시 정확히 3개의 points 배열 원소를 반환하세요.";
        continue;
      }

      const normalizedPoints = rawPoints.slice(0, 3).map((p, idx) => ({
        title: String(
          (seedHeadlines[idx] || "").trim() ||
            p?.title ||
            deterministicFallback[idx]?.title ||
            `핵심 장점 ${idx + 1}`,
        ).trim(),
        body: String(p?.body || deterministicFallback[idx]?.body || "").trim(),
      }));

      const allUngrounded: string[] = [];
      const allFabricated: string[] = [];
      const allForbidden: string[] = [];
      let lengthExceeded = false;

      for (const pt of normalizedPoints) {
        const titleVal = validateImGeneratedCopy(pt.title, {
          numberContext: factSheet.numberAllowlistContext,
          tenantPoolSource: factSheet.tenantPoolObjects,
          maxChars: 28,
        });
        const bodyVal = validateImGeneratedCopy(pt.body, {
          numberContext: factSheet.numberAllowlistContext,
          tenantPoolSource: factSheet.tenantPoolObjects,
          maxChars: 140,
        });
        allUngrounded.push(...titleVal.ungroundedNumbers, ...bodyVal.ungroundedNumbers);
        allFabricated.push(...titleVal.fabricatedBrands, ...bodyVal.fabricatedBrands);
        allForbidden.push(...titleVal.forbiddenHits, ...bodyVal.forbiddenHits);
        if (titleVal.exceedsLength || bodyVal.exceedsLength) {
          lengthExceeded = true;
        }
      }

      candidatePoints = normalizedPoints;

      const hasDefects =
        allUngrounded.length > 0 ||
        allFabricated.length > 0 ||
        allForbidden.length > 0 ||
        lengthExceeded;

      if (!hasDefects || attempt === 2) {
        break;
      }

      repairFeedback = buildImRepairFeedback({
        ungroundedNumbers: Array.from(new Set(allUngrounded)),
        fabricatedBrands: Array.from(new Set(allFabricated)),
        forbiddenHits: Array.from(new Set(allForbidden)),
        lengthNote: lengthExceeded
          ? "title은 24자 이내, body는 115자 이내로 간결하게 압축하세요."
          : undefined,
      });
    }

    if (!candidatePoints || candidatePoints.length < 3) {
      return {
        source: "deterministic_fallback",
        points: sanitizeGeneratedPointsForBlind(deterministicFallback),
        warnings: [],
      };
    }

    const expandedAllowlistContext = `${factSheet.numberAllowlistContext}\n${normalizeTerminology(factSheet.numberAllowlistContext).text}`;
    const warnings: string[] = [];
    const finalPoints = await Promise.all(
      candidatePoints.slice(0, 3).map(async (pt, idx) => {
        const prePolishUngrounded = findNumbersNotInContext(
          `${pt.title} ${pt.body}`,
          expandedAllowlistContext,
        );
        if (prePolishUngrounded.length > 0) {
          warnings.push(
            `미근거 수치(${prePolishUngrounded.join(", ")})가 감지되어 검증된 SSOT 수치 문구로 자동 보정되었습니다.`,
          );
          return deterministicFallback[idx];
        }

        const polishedTitle = enforceNominalBulletStyle(
          await polishImCopyWithLexicon(pt.title, {
            tenantPoolSource: factSheet.tenantPoolObjects,
            isCompactHeadline: true,
            maxChars: 28,
          }),
        );
        const polishedBody = enforceNominalBulletStyle(
          await polishImCopyWithLexicon(pt.body, {
            tenantPoolSource: factSheet.tenantPoolObjects,
            isCompactHeadline: false,
            maxChars: 140,
          }),
        );

        const strippedSqmConversions = `${polishedTitle} ${polishedBody}`.replace(
          /\(약\s*[\d,.]+\s*㎡\)/g,
          "",
        );
        const residualUngrounded = findNumbersNotInContext(
          strippedSqmConversions,
          expandedAllowlistContext,
        );
        if (residualUngrounded.length > 0) {
          warnings.push(
            `미근거 수치(${residualUngrounded.join(", ")})가 감지되어 검증된 SSOT 수치 문구로 자동 보정되었습니다.`,
          );
          return deterministicFallback[idx];
        }

        return {
          title: polishedTitle || deterministicFallback[idx].title,
          body: polishedBody || deterministicFallback[idx].body,
        };
      }),
    );

    return {
      source: "llm",
      points: sanitizeGeneratedPointsForBlind(finalPoints),
      warnings,
    };
  } catch (error: unknown) {
    if (error instanceof LLMMockNotAllowedError) {
      log.warn("[im/ai-points] Mock 응답 거부 — 결정론적 SSOT 폴백 전환:", error.message);
      return {
        source: "deterministic_fallback",
        points: sanitizeGeneratedPointsForBlind(deterministicFallback),
        warnings: [],
      };
    }
    log.error("[im/ai-points] LLM 오류 — 결정론적 SSOT 폴백 전환:", error);
    return {
      source: "deterministic_fallback",
      points: sanitizeGeneratedPointsForBlind(deterministicFallback),
      warnings: [],
    };
  }
}
