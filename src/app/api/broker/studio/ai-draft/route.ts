import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callLLM, LLMMockNotAllowedError } from "@/ai/llm-client";
import { getModel } from "@/ai/model-selector";
import {
  buildTf8DraftPrompt,
  repairDraftOutputBlock,
} from "@/ai/prompts/magazine-taskflow";
import { finalizeAndSelfCriticDraftCoverV3 } from "@/domain/magazine/edition-pipeline-v3";
import {
  normalizePreferredChannels,
  normalizePreferredRegions,
} from "@/domain/magazine/broker-preferences";
import { extractArticleNumericEvidence } from "@/domain/magazine/issue-clustering";
import { filterPoolForExternalLlmInput } from "@/domain/magazine/publish-rights-gate";
import { loadBrokerStyleProfile } from "@/domain/magazine/broker-style-memory";
import {
  loadCadenceDigestContext,
  loadStratifiedExternalNewsPool,
} from "@/lib/magazine/external-news-service";
import { createServiceClient } from "@/lib/supabase/service";
import { requireBroker } from "@/lib/auth-guard";
import {
  charLength,
  condenseKoreanParagraph,
  formatMarketBriefingThreeBullets,
  formatSingleLineTitle,
  humanizeBuyerCopy,
} from "@/domain/magazine/issue-clustering";
import {
  AI_COMMENT_WARNING_INPUT_NOT_IN_CONTEXT,
  findNumbersNotInContext,
} from "@/lib/magazine/ai-comment-schema";
import { createModuleLogger } from "@/lib/logger";
import {
  AI_SERVER_UNAVAILABLE_KO,
  enforceBrokerAiQuota,
  isLLMMockNotAllowedError,
} from "@/lib/ai-quota-guard";
import { toApiError } from "@/lib/api-error";
import { isV10EnsembleAssembleEnabled } from "@/lib/magazine/send-flags";
import {
  listVerifiedEnsembleCombos,
  loadVerifiedIssueAtoms,
  loadVerifiedMasterEnsemble,
} from "@/domain/magazine/v10-ensemble-repository";
import { rankAlternativeEnsembleCombos } from "@/domain/magazine/v10-alternative-combos";
import { assembleBrokerEditionFromEnsemble } from "@/domain/magazine/v10-realtime-assembler";
import {
  normalizeV10Cadence,
  normalizeV10EnsembleRegionKey,
  resolvePeriodKeyForCadence,
} from "@/domain/magazine/v10-ensemble-types";

export const maxDuration = 120;

const log = createModuleLogger("route");

export const FORBIDDEN_INVESTMENT_PHRASES = [
  "100% 보장",
  "원금 보장",
  "수익 보장",
  "확정 수익",
  "무조건 상승",
  "반드시 오릅니다",
  "즉시 매수 권유",
] as const;

export function sanitizeInvestmentSolicitation(text: string): string {
  let out = text;
  for (const phrase of FORBIDDEN_INVESTMENT_PHRASES) {
    out = out.split(phrase).join("현장 확인");
  }
  return out;
}

export const AI_DRAFT_SYSTEM_PROMPT = [
  "# TaskFlow TF8 Prompt Contract (magazine_draft_tf8 v3.0)",
  "[T] Task: 공인중개사가 입력한 발행 연·월, 주력 권역, 관심 분야, 추천 매물, 기존 메모만을 바탕으로 일반 매수자·건물주도 쉽게 이해할 수 있는 한국어 뉴스레터 초안 JSON을 작성하세요.",
  "[A] Audience: 중소형 빌딩 매수자, 법인 사옥 실수요 대표, 건물주.",
  "[W] Warnings & Hard Constraints:",
  "1) [No-LLM-Numbers] 입력에 없는 구체 숫자(수익률, 매매가, 공실률, 거래건수, 변동률 등)를 임의로 추가하지 마세요.",
  "2) [No-Solicitation] 투자 권유·단정 표현(원금 보장, 확정 수익, 무조건 상승 등)을 사용하지 마세요.",
  "3) [70s-Buyer-Plain-Korean] '스프레드', '레버리지', '자기자본수익률', '밸류애드', '리파이낸싱' 대신 쉬운 일상 우리말을 쓰세요.",
  "4) [O] Output Contract: 반드시 아래 JSON 키만 포함하여 응답하세요:",
  '   { "headline": "45자 이내 뉴스레터 제목", "alternativeHeadlines": ["같은 뉴스 근거 대안 제목 1", "같은 뉴스 근거 대안 제목 2"], "summary": "", "briefingTitle": "", "briefingBody": "• 로 시작하고 명사로 끝나는 44자 이내 3줄 개조식 시장 브리핑 (줄바꿈 \\n 구분)" }',
].join("\n");

export const aiDraftRequestSchema = z.object({
  monthLabel: z.string().trim().min(1, "발행 연·월 정보가 필요합니다.").max(60),
  cadence: z.enum(["daily", "weekly", "monthly"]).optional(),
  regionFocus: z.string().trim().max(120).optional(),
  preferredRegions: z.array(z.string().trim().max(40)).max(8).optional(),
  preferredChannels: z.array(z.string().trim().max(40)).max(5).optional(),
  dealTitles: z.array(z.string().trim().max(200)).max(20).optional(),
  newsTitles: z.array(z.string().trim().max(240)).max(20).optional(),
  dealSummaries: z.array(z.string().trim().max(260)).max(10).optional(),
  newsEvidence: z.array(z.string().trim().max(320)).max(10).optional(),
  monthlyStatsSummary: z.string().trim().max(400).optional(),
  voicePreset: z.enum(["calm_advisor", "field_broker", "yield_focused"]).optional(),
  toneStance: z.enum(["positive", "neutral", "negative"]).optional().default("positive"),
  editorialFormatPreset: z.enum(["axios_5card", "pb_advisory_6070"]).optional(),
  audienceRole: z.enum(["owner", "buyer"]).optional(),
  isLowSampleMonthlyTx: z.boolean().optional(),
  isXlarge: z.boolean().optional(),
  selectedIssues: z
    .array(
      z.object({
        id: z.string().trim().max(120).optional(),
        title: z.string().trim().min(1).max(200),
        brief: z.string().trim().max(320).optional(),
        what: z.string().trim().max(400).optional(),
        source: z.string().trim().max(80).optional(),
      }),
    )
    .max(5)
    .optional(),
  currentHeadline: z.string().trim().max(300).optional(),
  currentBriefing: z.string().trim().max(5000).optional(),
  avoidHeadlines: z.array(z.string().trim().max(120)).max(8).optional(),
  attemptSeed: z.number().int().min(0).max(1000).optional(),
});

export const aiDraftResultSchema = z.object({
  headline: z.string().trim().min(1).max(45),
  alternativeHeadlines: z.array(z.string().trim().max(45)).max(2).optional().default([]),
  summary: z.string().trim().max(80).optional().default(""),
  briefingTitle: z.string().trim().max(30).optional().default(""),
  briefingBody: z.string().trim().min(1).max(500),
});

export const aiDraftResponseSchema = z.object({
  ok: z.literal(true),
  result: aiDraftResultSchema,
  warnings: z.array(z.string()).optional(),
  envelope: z.unknown().optional(),
});

export type AiDraftRequest = z.infer<typeof aiDraftRequestSchema>;
export type AiDraftResult = z.infer<typeof aiDraftResultSchema>;
export type AiDraftResponse = z.infer<typeof aiDraftResponseSchema>;

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

/**
 * 하드 슬라이스(cleaned.slice) 금지 — 제목류는 어절 경계 압축 + 매달린 조사 제거,
 * 문장류는 문장 단위 축약 + 완결 서술어 보강으로 "잘린 글"이 고객에게 노출되지 않게 한다.
 */
function clampText(raw: unknown, maxLen: number, kind: "title" | "text" = "text"): string {
  if (typeof raw !== "string") return "";
  const cleaned = sanitizeInvestmentSolicitation(raw.replace(/\s+/g, " ").trim());
  if (charLength(cleaned) <= maxLen) return cleaned;
  return kind === "title" ? formatSingleLineTitle(cleaned, maxLen) : condenseKoreanParagraph(cleaned, maxLen);
}

function clampMultilineText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  const cleaned = sanitizeInvestmentSolicitation(raw.trim());
  if (charLength(cleaned) <= maxLen) return cleaned;
  return condenseKoreanParagraph(cleaned, maxLen, { preserveParagraphs: true });
}

function extractJsonObject(rawContent: string): Record<string, unknown> | null {
  const trimmed = rawContent.trim();
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  try {
    const parsed = JSON.parse(withoutFence);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(withoutFence.slice(start, end + 1));
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * POST /api/broker/studio/ai-draft
 * 뉴스레터 전체 초안(표지 제목 · 한 줄 소개 · 브리핑 소제목 · 브리핑 본문) TaskFlow TF8 + M11 생성
 */
export async function POST(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error) return auth.error;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return fail(400, "BAD_REQUEST", "요청 형식이 올바르지 않습니다.");
  }

  const parsedReq = aiDraftRequestSchema.safeParse(raw);
  if (!parsedReq.success) {
    return fail(
      400,
      "BAD_REQUEST",
      parsedReq.error.issues[0]?.message ?? "발행 연·월 정보가 필요합니다.",
    );
  }

  const quotaErr = await enforceBrokerAiQuota(req, auth.user?.id ?? "", "studio_ai_draft");
  if (quotaErr) return quotaErr;

  const input = parsedReq.data;
  const effectiveCadence = input.cadence ?? "monthly";
  // 주기 격리(Cadence Isolation): 일간·주간 초안에는 월간 차트 요약을 서버 측에서도 원천 배제한다
  const safeMonthlyStatsSummary =
    effectiveCadence === "monthly" ? input.monthlyStatsSummary : undefined;

  const preferredRegions = normalizePreferredRegions([
    ...(input.preferredRegions ?? []),
    ...(input.regionFocus ? [input.regionFocus] : []),
  ]);
  const preferredChannels = normalizePreferredChannels(input.preferredChannels);

  // v10 Layer C: 사전 검증('verified') 공용 앙상블이 있으면 기존 제목 유무·재시도 여부와 무관하게 LLM 호출 0회(<1초)로 즉시 반환
  if (isV10EnsembleAssembleEnabled()) {
    const v10Cadence = normalizeV10Cadence(effectiveCadence);
    const v10RegionKey = normalizeV10EnsembleRegionKey(preferredRegions, input.regionFocus);
    const preferredPeriodKey = resolvePeriodKeyForCadence(v10Cadence);
    const audienceRole = input.audienceRole ?? "buyer";
    const toneStance = input.toneStance ?? "positive";
    const sb = createServiceClient();
    const ensemble = await loadVerifiedMasterEnsemble(sb, {
      cadence: v10Cadence,
      regionKey: v10RegionKey,
      audienceRole,
      toneStance,
      preferredPeriodKey,
      strictPeriod: true,
      strictRegion: true,
    });
    if (!ensemble) {
      const available = await listVerifiedEnsembleCombos(sb, {
        cadence: v10Cadence,
        regionKey: v10RegionKey,
        periodKey: preferredPeriodKey,
      });
      const alternatives = rankAlternativeEnsembleCombos(
        { audienceRole, toneStance },
        available,
      );
      return NextResponse.json({
        ok: true,
        assembled: false,
        reason: "NO_VERIFIED_ENSEMBLE",
        regionKey: v10RegionKey,
        cadence: v10Cadence,
        periodKey: preferredPeriodKey,
        requested: { audienceRole, toneStance },
        alternatives,
        result: null,
      });
    }
    const atoms = await loadVerifiedIssueAtoms(sb, {
      cadence: v10Cadence,
      periodKey: ensemble.periodKey,
      limit: 30,
    });
    const assembled = assembleBrokerEditionFromEnsemble({
      ensemble,
      atomPool: atoms,
      preferredRegions,
      preferredChannels,
      voicePreset: input.voicePreset ?? "calm_advisor",
      isXlarge: input.isXlarge,
    });
    const headlinePool = Array.from(
      new Set(
        [assembled.headline, ...assembled.alternativeHeadlines]
          .map((h) => h.trim())
          .filter(Boolean),
      ),
    );
    const seed = Math.max(0, Number(input.attemptSeed ?? 0));
    const chosenHeadline = headlinePool[seed % Math.max(1, headlinePool.length)] ?? assembled.headline;
    const restHeadlines = headlinePool.filter((h) => h !== chosenHeadline).slice(0, 2);
    return NextResponse.json({
      ok: true,
      assembled: true,
      result: {
        headline: clampText(chosenHeadline, 45, "title"),
        alternativeHeadlines: restHeadlines.map((h) => clampText(h, 45, "title")),
        summary: "",
        briefingTitle: "",
        briefingBody: assembled.briefingBody,
      },
      warnings: [],
      envelope: { v10EnsembleMeta: assembled.meta },
    });
  }

  // 주기별 영속 롤업(`weekly_market_digests` / `monthly_market_snapshots`) 근거 자동 소비
  const cadenceDigest = await loadCadenceDigestContext({
    cadence: effectiveCadence,
    preferredRegions,
  });

  // 클라이언트에서 뉴스 근거가 비어 넘어오면 최신 층화 풀(공공데이터 포함)에서 자동 보강해 공허한 상투적 표지 제목을 방지한다
  let effectiveNewsTitles = (input.newsTitles ?? []).filter(Boolean);
  let effectiveNewsEvidence = [
    ...(input.newsEvidence ?? []).filter(Boolean),
    ...cadenceDigest.summaryLines,
  ];
  if (effectiveNewsTitles.length === 0) {
    const liveNews = filterPoolForExternalLlmInput(
      (await loadStratifiedExternalNewsPool({
        cadence: effectiveCadence,
        preferredRegions,
        preferredChannels,
        includePublicDataStories: true,
        audienceRole: input.audienceRole ?? "buyer",
        limit: 12,
      })) as unknown as Array<Record<string, unknown>>,
    ) as unknown as Awaited<ReturnType<typeof loadStratifiedExternalNewsPool>>;
    if (liveNews.length > 0) {
      effectiveNewsTitles = liveNews.slice(0, 5).map((n) => n.title);
      if (effectiveNewsEvidence.length === 0) {
        effectiveNewsEvidence = liveNews
          .slice(0, 5)
          .flatMap((n) => extractArticleNumericEvidence({ title: n.title, summary: n.summary }))
          .slice(0, 6);
      }
    }
  }

  const contextParts = [
    input.monthLabel,
    input.regionFocus ?? "",
    ...preferredRegions,
    ...(input.dealTitles ?? []),
    ...(input.dealSummaries ?? []),
    ...effectiveNewsTitles,
    ...effectiveNewsEvidence,
    safeMonthlyStatsSummary ?? "",
    input.currentHeadline ?? "",
    input.currentBriefing ?? "",
  ].filter(Boolean);
  const inputContext = contextParts.join(" ");

  let styleProfile: Awaited<ReturnType<typeof loadBrokerStyleProfile>> = null;
  if (auth.user?.id) {
    try {
      styleProfile = await loadBrokerStyleProfile(createServiceClient(), auth.user.id);
    } catch {
      styleProfile = null;
    }
  }

  const effectiveVoicePreset =
    input.voicePreset ?? styleProfile?.preferredVoicePreset ?? undefined;
  const rawBodyObj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const explicitToneProvided = typeof rawBodyObj.toneStance === "string" && rawBodyObj.toneStance.trim().length > 0;
  const effectiveToneStance = explicitToneProvided
    ? input.toneStance
    : (styleProfile?.preferredToneStance ?? input.toneStance);

  const tf8 = buildTf8DraftPrompt({
    monthLabel: input.monthLabel,
    cadence: input.cadence,
    regionFocus: input.regionFocus,
    preferredRegions,
    preferredChannels,
    dealTitles: input.dealTitles,
    newsTitles: effectiveNewsTitles,
    dealSummaries: input.dealSummaries,
    newsEvidence: effectiveNewsEvidence,
    monthlyStatsSummary: safeMonthlyStatsSummary,
    voicePreset: effectiveVoicePreset,
    toneStance: effectiveToneStance,
    editorialFormatPreset: input.editorialFormatPreset,
    audienceRole: input.audienceRole,
    selectedIssues: input.selectedIssues,
    currentHeadline: input.currentHeadline,
    currentBriefing: input.currentBriefing,
  });

  const mergedAvoidCandidates = [
    ...(input.avoidHeadlines ?? []),
    ...(styleProfile?.recentHeadlines ?? []),
    ...(styleProfile?.avoidPhrases ?? []),
  ];
  const avoidList = Array.from(
    new Set(mergedAvoidCandidates.map((item) => item.trim()).filter(Boolean)),
  ).slice(0, 8);
  const clientProvidedAvoidCount = (input.avoidHeadlines ?? []).filter((x) => x.trim()).length;
  const temperature = clientProvidedAvoidCount === 0 ? 0.4 : clientProvidedAvoidCount === 1 ? 0.72 : 0.85;
  const userPromptWithAvoid =
    avoidList.length > 0
      ? `${tf8.userPrompt}\n\n[중복 표현 금지 — 아래 이전에 사용한 제목·표현과 겹치지 않는 새로운 어휘와 문장 구조로 작성하세요]\n${avoidList.map((item, idx) => `${idx + 1}. ${item}`).join("\n")}`
      : tf8.userPrompt;

  try {
    const llmResult = await callLLM(
      {
        systemPrompt: tf8.systemPrompt,
        userPrompt: userPromptWithAvoid,
        model: getModel("terra"),
        temperature,
        maxTokens: 1200,
        responseFormat: "json_object",
      },
      { allowMock: false, timeoutMs: 45_000 },
    );

    if ((llmResult as { isMock?: boolean }).isMock) {
      return fail(502, "LLM_UNAVAILABLE", "AI가 잠시 쉬고 있어요. 잠시 후 다시 눌러 주세요.");
    }

    const content = typeof llmResult.content === "string" ? llmResult.content.trim() : "";
    if (!content) {
      return fail(502, "LLM_EMPTY", "AI가 초안을 만들지 못했어요. 다시 한 번 눌러 주세요.");
    }

    const jsonObj = extractJsonObject(content);
    if (!jsonObj) {
      return fail(502, "LLM_INVALID_JSON", "AI 응답 형식을 읽지 못했어요. 다시 한 번 눌러 주세요.");
    }

    const rawAltList = Array.isArray(jsonObj.alternativeHeadlines)
      ? jsonObj.alternativeHeadlines
          .map((alt) => clampText(alt, 45, "title"))
          .filter((alt) => Boolean(alt) && alt !== clampText(jsonObj.headline, 45, "title"))
      : [];

    const rawCandidate = {
      headline: clampText(jsonObj.headline, 45, "title"),
      alternativeHeadlines: Array.from(new Set(rawAltList)).slice(0, 2),
      summary: typeof jsonObj.summary === "string" && jsonObj.summary.trim() ? clampText(jsonObj.summary, 80) : "",
      briefingTitle:
        typeof jsonObj.briefingTitle === "string" && jsonObj.briefingTitle.trim()
          ? clampText(jsonObj.briefingTitle, 30, "title")
          : "",
      briefingBody: formatMarketBriefingThreeBullets(
        clampMultilineText(jsonObj.briefingBody, 500),
      ),
    };

    const validatedRaw = aiDraftResultSchema.safeParse(rawCandidate);
    if (!validatedRaw.success) {
      return fail(502, "LLM_SCHEMA_MISMATCH", "AI 초안 항목이 부족해요. 다시 한 번 눌러 주세요.");
    }

    const combinedRawOutput = [
      validatedRaw.data.headline,
      validatedRaw.data.summary,
      validatedRaw.data.briefingTitle,
      validatedRaw.data.briefingBody,
    ].join(" ");

    const warnings: string[] = [];
    if (findNumbersNotInContext(combinedRawOutput, inputContext).length > 0) {
      warnings.push(AI_COMMENT_WARNING_INPUT_NOT_IN_CONTEXT);
    }

    // M11 핀포인트 블록 교정 및 AI Core Envelope 생성
    const repaired = repairDraftOutputBlock(validatedRaw.data, inputContext, {
      monthLabel: input.monthLabel,
      preferredRegions,
    });

    const criticDraft = await finalizeAndSelfCriticDraftCoverV3({
      headline: humanizeBuyerCopy(repaired.result.headline),
      briefingBody: repaired.result.briefingBody,
      inputContext,
      audienceRole: input.audienceRole,
      cadence: input.cadence,
      preferredRegions,
      maxHeadlineChars: input.cadence === "daily" ? 25 : 28,
      enableLlmPinpointRepair: true,
    });

    const mainHeadlineOut = clampText(criticDraft.headline, 45, "title");
    const llmAltCleaned = (validatedRaw.data.alternativeHeadlines ?? [])
      .map((alt) => clampText(humanizeBuyerCopy(alt), 45, "title"))
      .filter((alt) => Boolean(alt) && alt !== mainHeadlineOut && findNumbersNotInContext(alt, inputContext).length === 0);

    // LLM이 대안 제목 2개를 덜 돌려준 경우 동일 호의 확정 이슈/권역 근거에서 파생한 대안 제목 보충
    const newsFallbackAlts: string[] = [];
    const regionHead = preferredRegions[0] || input.regionFocus || "상업용 빌딩";
    const issueLead = input.selectedIssues?.[0]?.title || effectiveNewsTitles[0] || "";
    const issueSecond = input.selectedIssues?.[1]?.title || effectiveNewsTitles[1] || "";
    if (issueLead) {
      newsFallbackAlts.push(clampText(humanizeBuyerCopy(issueLead), 45, "title"));
    }
    if (issueSecond) {
      newsFallbackAlts.push(clampText(humanizeBuyerCopy(`${regionHead} · ${issueSecond}`), 45, "title"));
    }
    const mergedAltHeadlines = Array.from(
      new Set([...llmAltCleaned, ...newsFallbackAlts].filter((t) => Boolean(t) && t !== mainHeadlineOut)),
    ).slice(0, 2);

    const humanizedCandidate = {
      headline: mainHeadlineOut,
      alternativeHeadlines: mergedAltHeadlines,
      summary: repaired.result.summary ? clampText(humanizeBuyerCopy(repaired.result.summary), 80) : "",
      briefingTitle: repaired.result.briefingTitle
        ? clampText(humanizeBuyerCopy(repaired.result.briefingTitle), 30, "title")
        : "",
      briefingBody: formatMarketBriefingThreeBullets(criticDraft.briefingBody),
    };

    const finalValidated = aiDraftResultSchema.safeParse(humanizedCandidate);
    const finalResult = finalValidated.success
      ? finalValidated.data
      : { ...repaired.result, alternativeHeadlines: mergedAltHeadlines };

    const responseBody: AiDraftResponse = {
      ok: true,
      result: finalResult,
      ...(warnings.length > 0 ? { warnings } : {}),
      envelope: repaired.envelope,
    };

    return NextResponse.json(responseBody);
  } catch (error: unknown) {
    if (error instanceof LLMMockNotAllowedError || isLLMMockNotAllowedError(error)) {
      log.warn("[studio/ai-draft] Mock 응답 거부:", error instanceof Error ? error.message : error);
      return fail(503, "LLM_UNAVAILABLE", AI_SERVER_UNAVAILABLE_KO);
    }
    log.error("[studio/ai-draft] Error:", error);
    return toApiError(error);
  }
}
