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
import { evaluateEditorialCraftHardBlocks } from "@/domain/editorial";
import { findNumbersNotInContext } from "@/lib/magazine/ai-comment-schema";
import { createModuleLogger } from "@/lib/logger";
import {
  buildAuthoritativeImFactSheet,
  buildDeterministicImPointsFallback,
  buildImRepairFeedback,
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
  rentFreeAnnualDeductionManwon: z.number().nonnegative().optional(),
  hasCornerRoad: z.boolean().optional(),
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
    const polishedSeed = polishImCopyWithLexiconSync(rawSeed, {
      tenantPoolSource: tenantPoolObjects,
      isCompactHeadline: true,
    })
      .replace(/[.。]+$/u, "")
      .slice(0, 28);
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
    `당신은 강남 대형 빌딩중개법인에서 30억~300억 원 상업용 빌딩 투자제안서(IM)를 총괄 집필하는 수석팀장(gpt-6.2-sol)입니다.`,
    `이 제안서는 열람 승인을 받은 매수 검토 고객에게 전달됩니다. 제공된 [본건 사전 연산 SSOT 팩트 시트]만을 유일한 수치 근거로 삼아, 고객이 고개를 끄덕이며 검토할 핵심 장점 3가지를 작성하십시오.`,
    ``,
    `[핵심 작성 규율 — 3/3 한국 CRE 수석 편집장 표준]`,
    `1. 응답은 정확히 3개 항목의 JSON 배열 "points"로 반환합니다:`,
    `   - "title": 공백 포함 12~25자 이내의 명료한 핵심 소제목 (마침표 '.'·말줄임표 '…'·줄표 '—' 금지, 핵심 수치나 조건을 앞쪽에 배치)`,
    `   - "body": 공백 포함 80~185자 이내, 2~3문장으로 구성된 **완결된 전문가 경어체 해설('~입니다 / ~습니다'로 종결)**. 명사 토막 개조식('~확보 · ~검토')이나 등기부·결재문서 말투('포괄 승계', '양면 접도 기반', '대지면적 기준으로 검토', '소재 —', '계약 보유 —', '이 자료입니다')를 절대 쓰지 마십시오.`,
    `2. [매물 유형별 3문답 구성]:`,
    `   - 임대수익용(income): ① 역 도보·규모·층별 비경합 임차 구성 ② 보증금(전세 포함) 차감 실투자금 기준 **'실투자 수익률 X%'** 및 무상임대 존재 시 **'렌트프리 반영 시 Y%'** 현금흐름 구조 ③ 호실별 만기 일정 또는 전세 층 만기 재계약 시 월세 전환과 보증금 반환 자금 검토`,
    `   - 사옥용(owner_occupied): ① 명도·인도 시점(원문이 '잔금 시 전층 명도'이면 절대 '명도 완료'로 시제를 앞당기지 말 것)과 사옥 이전 일정 ② 대지·연면적 규모와 한 회사 단독 사용 공간 배치 및 대지·연면적 평당가 ③ 역 도보 통근 입지와 주차 대수`,
    `   - 가치개선·개발용(development): 처음부터 끝까지 '신축부지'로 호칭 — ① 역세권·도로 접면(코너 부지인 경우 두 면이 도로에 접한 이점과 출입구 배치 여건) ② 대지면적과 대지 평당가 기준 가격 구성 ③ 부지 내 기존 노후 건물 철거 예산·착공 일정 검토(팩트 시트에 없는 용도지역·도로폭·용적률 숫자 창작 절대 금지)`,
    `3. [암산·날조 0% & 헌법 §2 수익률 명칭 엄수]:`,
    `   - 모든 숫자는 반드시 [본건 사전 연산 SSOT 팩트 시트]에 적힌 값만 그대로 인용하십시오.`,
    `   - 수익률 명칭은 오직 **'실투자 수익률'**과 무상임대 병기용 **'렌트프리 반영 시 X%'**(임대 미적용 시 **'산출 대기'**)만 쓰십시오. '명목 수익률', '실수령 수익률', '연 임대수익률', '보증금 차감 총수익률', 'Cap Rate' 표기는 본문에서 금지합니다.`,
    `   - 천 단위 쉼표를 반드시 찍고 '0.xx억' 표기 및 10억 원 이상의 소수점 억 표기(예: '91.9억 원' 금지 → '91억 9,000만 원')를 금지합니다.`,
    `   - 인접한 두 문장에서 똑같은 주어('이 신축부지는… 신축부지의…')를 기계적으로 반복하지 말고 자연스럽게 생략하거나 변주하십시오.`,
    `4. [서술문 지번 미반복(헌법 §1) & 상호 정직성]:`,
    `   - 상세 지번은 표지와 물건 개요 표에 이미 기재되므로, 핵심 장점 제목·본문 서술문 안에서는 지번 숫자(예: 72-1, 832-7, 12-41)를 반복하지 말고 구·동 이름과 역 이름까지만 자연스럽게 쓰십시오.`,
    `   - 실제 렌트롤에 적힌 업종·상호만 쓰고 없는 유명 브랜드를 창작하지 마십시오. '60대 자산가', '법인 대표 맞춤' 같은 노골적 독자 호명도 금지합니다.`,
    seeds.length > 0
      ? `\n[중개인이 딜카드에서 선택한 참고 주제 — 주제의 핵심 의도는 살리되 딜카드용 구간화 표현 대신 제안서 정밀 수치와 완결 문장으로 새로 집필할 것]\n${seeds.map((s, i) => `${i + 1}. ${s}`).join("\n")}`
      : "",
    params.postureOverlay ? `\n[투자 유형 참고]\n${params.postureOverlay}` : "",
    params.fewShotBlock
      ? `\n[참고 예시 (문장 호흡만 참고하고 예시 속 수치·상호는 본건에 절대 복사 금지)]\n${params.fewShotBlock}`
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
      ? `\n[딜카드 참고 주제 힌트 (문구는 정밀 제안서용으로 새로 작성)]\n${seedHeadlines.map((s, i) => `${i + 1}) ${s}`).join("\n")}`
      : "",
    ``,
    `위 본건 SSOT 팩트 시트에 근거하여 핵심 장점 3가지를 완결된 경어체 문장 JSON으로 작성하세요.`,
  ]
    .filter(Boolean)
    .join("\n");

  const temperature = isDeterministicLLMMode() ? 0 : 0.45;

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
          model: getModel("sol"),
          temperature,
          maxTokens: 1800,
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
          p?.title ||
            (seedHeadlines[idx] || "").trim() ||
            deterministicFallback[idx]?.title ||
            `핵심 장점 ${idx + 1}`,
        )
          .replace(/\s*[—–]\s*/g, " · ")
          .replace(/[.。]+$/u, "")
          .trim(),
        body: String(p?.body || deterministicFallback[idx]?.body || "")
          .replace(/\s+[—–]\s+/g, ", ")
          .trim(),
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
          maxChars: 220,
        });
        allUngrounded.push(...titleVal.ungroundedNumbers, ...bodyVal.ungroundedNumbers);
        allFabricated.push(...titleVal.fabricatedBrands, ...bodyVal.fabricatedBrands);
        allForbidden.push(...titleVal.forbiddenHits, ...bodyVal.forbiddenHits);
        if (titleVal.exceedsLength || bodyVal.exceedsLength) {
          lengthExceeded = true;
        }
      }

      const craftCheck = evaluateEditorialCraftHardBlocks({
        kind: "im",
        highlights: normalizedPoints,
      });
      for (const d of craftCheck.defects) {
        allForbidden.push(`${d.reason} ("${d.quote}")`);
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
          ? "title은 25자 이내 소제목으로, body는 80~185자 이내 '~입니다/~습니다' 완결 문장 2~3문장으로 작성하세요."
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

        const polishedTitle = (
          await polishImCopyWithLexicon(pt.title, {
            tenantPoolSource: factSheet.tenantPoolObjects,
            isCompactHeadline: true,
            maxChars: 28,
          })
        ).replace(/[.。]+$/u, "");
        const polishedBody = await polishImCopyWithLexicon(pt.body, {
          tenantPoolSource: factSheet.tenantPoolObjects,
          isCompactHeadline: false,
          maxChars: 225,
        });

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
