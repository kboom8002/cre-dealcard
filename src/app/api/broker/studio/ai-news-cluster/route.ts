import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callLLM, LLMMockNotAllowedError } from "@/ai/llm-client";
import { getModel } from "@/ai/model-selector";
import {
  buildTf8AxiosClusterPrompt,
  repairAxiosClusterOutputBlock,
} from "@/ai/prompts/magazine-taskflow";
import {
  normalizePreferredChannels,
  normalizePreferredRegions,
} from "@/domain/magazine/broker-preferences";
import { clusterArticlesIntoFiveIssues } from "@/domain/magazine/issue-clustering";
import { finalizeAndSelfCriticIssueCardsV3 } from "@/domain/magazine/edition-pipeline-v3";
import { filterPoolForExternalLlmInput } from "@/domain/magazine/publish-rights-gate";
import {
  isNonCuratedLiveArticle,
  loadCadenceDigestContext,
  loadStratifiedExternalNewsPool,
} from "@/lib/magazine/external-news-service";
import { CURATED_CHANNEL_POOL, type NewsPoolItem } from "@/domain/magazine/news-channels";
import {
  AxiosClusterOutputSchema,
  AxiosIssueItemSchema,
} from "@/ai/schemas/magazine-taskflow";
import type { AxiosUnitIssue } from "@/domain/magazine/types";
import { requireBroker } from "@/lib/auth-guard";
import { createModuleLogger } from "@/lib/logger";
import {
  AI_SERVER_UNAVAILABLE_KO,
  buildAiUnavailable503Response,
  enforceBrokerAiQuota,
  isLLMMockNotAllowedError,
} from "@/lib/ai-quota-guard";
import { toApiError } from "@/lib/api-error";

export const maxDuration = 120;

const log = createModuleLogger("ai-news-cluster");

const articleItemSchema = z.object({
  id: z.string().max(100).optional(),
  title: z.string().trim().min(1).max(300),
  summary: z.string().trim().max(2000).optional(),
  source: z.string().trim().max(120).optional(),
  url: z.string().trim().max(500).optional(),
  sentiment: z.string().trim().max(40).optional(),
  importance_score: z.number().optional(),
  topic: z.string().trim().max(80).optional(),
  channel: z.string().trim().max(80).optional(),
});

export const aiNewsClusterRequestSchema = z.object({
  cadence: z.enum(["daily", "weekly", "monthly", "special"]).optional(),
  preferredRegions: z.array(z.string().trim().max(40)).max(8).optional(),
  preferredChannels: z.array(z.string().trim().max(40)).max(5).optional(),
  dealTitles: z.array(z.string().trim().max(200)).max(20).optional(),
  toneStance: z.enum(["positive", "neutral", "negative"]).optional().default("positive"),
  audienceRole: z.enum(["owner", "buyer"]).optional(),
  articles: z.array(articleItemSchema).max(60).optional(),
});

function extractJsonIssues(rawContent: string): Partial<AxiosUnitIssue>[] | null {
  const withoutFence = rawContent
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  const tryParse = (str: string): Partial<AxiosUnitIssue>[] | null => {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) return parsed as Partial<AxiosUnitIssue>[];
      if (parsed && typeof parsed === "object" && Array.isArray((parsed as Record<string, unknown>).unitIssues)) {
        return (parsed as { unitIssues: Partial<AxiosUnitIssue>[] }).unitIssues;
      }
      return null;
    } catch {
      return null;
    }
  };

  const direct = tryParse(withoutFence);
  if (direct) return direct;

  const start = withoutFence.indexOf("{");
  const end = withoutFence.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return tryParse(withoutFence.slice(start, end + 1));
  }
  return null;
}

/**
 * POST /api/broker/studio/ai-news-cluster
 * 중개인 개인 설정(권역 preferredRegions, 관심 분야 preferredChannels) 및 보유 매물 키워드를 바탕으로
 * 5대 핵심 이슈를 클러스터링하고, TaskFlow TF8 + M11 핀포인트 교정을 통해
 * AXIOS 카드뉴스형(2줄 제목 + 2줄 부제 해설) 포스트잇 5선을 생성한다.
 */
export async function POST(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error) return auth.error;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "BAD_REQUEST", message: "요청 형식이 올바르지 않습니다." } },
      { status: 400 },
    );
  }

  const parsed = aiNewsClusterRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "BAD_REQUEST",
          message: parsed.error.issues[0]?.message ?? "요청 항목이 올바르지 않습니다.",
        },
      },
      { status: 400 },
    );
  }

  const quotaErr = await enforceBrokerAiQuota(req, auth.user?.id ?? "", "studio_ai_news_cluster");
  if (quotaErr) return quotaErr;

  const preferredRegions = normalizePreferredRegions(parsed.data.preferredRegions);
  const preferredChannels = normalizePreferredChannels(parsed.data.preferredChannels);
  const dealTitles = parsed.data.dealTitles ?? [];
  const clientArticles: NewsPoolItem[] = filterPoolForExternalLlmInput(
    (parsed.data.articles ?? []) as unknown as Array<Record<string, unknown>>,
  ) as unknown as NewsPoolItem[];
  const clientRealArticles = clientArticles.filter(isNonCuratedLiveArticle);

  // 클라이언트가 충분한 권역·채널 실수집 기사를 보내지 못한 경우 서버가 주기×권역×채널 층화 풀(리서치 리포트 포함)을 보강 적재한다
  const requestedCadence = parsed.data.cadence ?? "monthly";
  const serverStratifiedArticles =
    clientRealArticles.length < 15
      ? await loadStratifiedExternalNewsPool({
          cadence: requestedCadence,
          preferredRegions,
          preferredChannels,
          limit: 60,
        })
      : [];
  const seenUrlsOrTitles = new Set<string>();
  const effectiveArticles: NewsPoolItem[] = [];
  for (const item of [...clientRealArticles, ...serverStratifiedArticles, ...clientArticles]) {
    const k = String(item.url || item.id || item.title).trim();
    if (!k || seenUrlsOrTitles.has(k)) continue;
    seenUrlsOrTitles.add(k);
    effectiveArticles.push(item);
  }

  const toneStance = parsed.data.toneStance ?? "positive";
  const audienceRole = parsed.data.audienceRole ?? "buyer";

  // 1. 결정론적 단일 이벤트 클러스터링 베이스라인 (가십 노이즈 제거 + 권역/채널/거래온도/독자역할/가변슬롯 적용)
  const baselineClusters = clusterArticlesIntoFiveIssues(effectiveArticles, {
    cadence: parsed.data.cadence ?? "monthly",
    preferredRegions,
    preferredChannels,
    dealKeywords: dealTitles,
    toneStance,
    audienceRole,
    enforceLiveFreshness: true,
    allowVariableCount: true,
  });

  // 2. TaskFlow TF8 프롬프트 생성 — 정적 큐레이션 예문은 고객용 클러스터에 절대 섞지 않는다
  const cadence = parsed.data.cadence ?? "monthly";
  const rawSourcePool = effectiveArticles.filter(isNonCuratedLiveArticle);
  const filteredSourceArticles = filterPoolForExternalLlmInput(
    rawSourcePool as unknown as Array<Record<string, unknown>>,
  ) as unknown as NewsPoolItem[];
  const cadenceDigest = await loadCadenceDigestContext({
    cadence,
    preferredRegions,
  });
  const { systemPrompt, userPrompt, factBookContext } = buildTf8AxiosClusterPrompt({
    cadence,
    cadenceLabel: cadence,
    sourceArticles: filteredSourceArticles,
    preferredRegions,
    preferredChannels,
    dealTitles,
    toneStance,
    audienceRole,
    candidateIssues: baselineClusters,
    cadenceDbContext: cadenceDigest.summaryLines,
  });

  try {
    const llmRes = await callLLM(
      {
        systemPrompt,
        userPrompt,
        model: getModel("terra"),
        temperature: 0.35,
        maxTokens: 2800,
        responseFormat: "json_object",
      },
      { allowMock: false, timeoutMs: 45_000 },
    );

    const content = typeof llmRes.content === "string" ? llmRes.content.trim() : "";
    const parsedIssues = content ? extractJsonIssues(content) : null;

    if (!parsedIssues || parsedIssues.length === 0 || (llmRes as { isMock?: boolean }).isMock) {
      const fallbackRepaired = repairAxiosClusterOutputBlock(
        baselineClusters,
        baselineClusters,
        factBookContext,
      );
      return NextResponse.json({
        ok: true,
        unitIssues: fallbackRepaired.unitIssues,
        warnings: fallbackRepaired.warnings,
        envelope: fallbackRepaired.envelope,
        usedFallback: true,
      });
    }

    const { unitIssues: rawRepairedIssues, warnings, envelope } = repairAxiosClusterOutputBlock(
      parsedIssues,
      baselineClusters,
      factBookContext,
      { audienceRole },
    );
    const visibleSourceContext = filteredSourceArticles
      .map((a) => `${a.title} ${a.summary ?? ""}`)
      .join(" ");
    const { unitIssues } = await finalizeAndSelfCriticIssueCardsV3({
      unitIssues: rawRepairedIssues,
      visibleSourceContext,
      audienceRole,
      enableLlmPinpointRepair: true,
    });

    // AI Core 출력 계약 검증: 개별 카드 단위로 검증해 정상 LLM 카드는 보존하고 위반 카드만 결정론 폴백으로 핀포인트 교체
    const contract = AxiosClusterOutputSchema.safeParse({ unitIssues });
    if (!contract.success) {
      log.warn("[ai-news-cluster] repaired output violated card contract, salvaging valid cards per slot", {
        issue: contract.error.issues[0]?.message,
      });
      const safe = repairAxiosClusterOutputBlock(baselineClusters, baselineClusters, factBookContext);
      const salvaged = unitIssues.map((card, idx) =>
        AxiosIssueItemSchema.safeParse(card).success
          ? card
          : (safe.unitIssues[idx] ?? card),
      );
      return NextResponse.json({
        ok: true,
        unitIssues: salvaged,
        warnings: [...warnings, ...safe.warnings],
        envelope: safe.envelope,
        usedFallback: salvaged.every((c, idx) => c === safe.unitIssues[idx]),
      });
    }

    return NextResponse.json({
      ok: true,
      unitIssues,
      ...(warnings.length > 0 ? { warnings } : {}),
      envelope,
      usedFallback: false,
    });
  } catch (err) {
    const isMockBlocked = err instanceof LLMMockNotAllowedError || isLLMMockNotAllowedError(err);
    if (isMockBlocked) {
      log.info("[ai-news-cluster] LLM mock blocked, returning TF8 deterministic AXIOS cluster");
    } else {
      log.warn("[ai-news-cluster] LLM call failed, returning TF8 deterministic AXIOS cluster:", err);
    }

    try {
      const fallbackRepaired = repairAxiosClusterOutputBlock(
        baselineClusters,
        baselineClusters,
        factBookContext,
      );

      return NextResponse.json({
        ok: true,
        unitIssues: fallbackRepaired.unitIssues,
        warnings: isMockBlocked
          ? [...fallbackRepaired.warnings, AI_SERVER_UNAVAILABLE_KO]
          : fallbackRepaired.warnings,
        envelope: fallbackRepaired.envelope,
        usedFallback: true,
      });
    } catch (fallbackErr) {
      if (isMockBlocked) {
        return buildAiUnavailable503Response();
      }
      return toApiError(fallbackErr);
    }
  }
}
