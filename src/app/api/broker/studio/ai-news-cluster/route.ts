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
import { findVerbatimCopyOverlap } from "@/domain/magazine/fact-atoms";
import { evaluateCreNewsworthiness } from "@/domain/magazine/newsworthiness-gate";
import {
  buildSafeFactAtomFallbackBrief,
  ensureFactAtomsOnPool,
  loadBrokerRecentEventClusterIds,
} from "@/domain/magazine/newsroom-engine";
import { enrichPoolWithEventDossiers } from "@/domain/magazine/event-dossier";
import { createServiceClient } from "@/lib/supabase/service";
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
import { isV10EnsembleAssembleEnabled } from "@/lib/magazine/send-flags";
import {
  loadVerifiedIssueAtoms,
  loadVerifiedMasterEnsemble,
} from "@/domain/magazine/v10-ensemble-repository";
import { assembleBrokerEditionFromEnsemble } from "@/domain/magazine/v10-realtime-assembler";
import {
  normalizeV10Cadence,
  normalizeV10EnsembleRegionKey,
  resolvePeriodKeyForCadence,
} from "@/domain/magazine/v10-ensemble-types";

export const maxDuration = 120;

const log = createModuleLogger("ai-news-cluster");

const articleItemSchema = z.object({
  id: z.string().max(100).optional(),
  title: z.string().trim().min(1).max(300),
  summary: z.string().trim().max(2000).optional(),
  source: z.string().trim().max(120).optional(),
  url: z.string().trim().max(500).optional(),
  publishedAt: z.string().trim().max(64).optional(),
  sentiment: z.string().trim().max(40).optional(),
  importance_score: z.number().optional(),
  topic: z.string().trim().max(80).optional(),
  channel: z.string().trim().max(80).optional(),
  regions: z.array(z.string().max(40)).max(10).optional(),
  licenseKind: z.string().trim().max(60).optional(),
  sourceTier: z.string().trim().max(60).optional(),
  eventClusterId: z.string().trim().max(160).optional(),
  isCompetitorPr: z.boolean().optional(),
  completenessScore: z.number().optional(),
  factAtoms: z.record(z.string(), z.unknown()).optional(),
  clusterSources: z
    .array(
      z.object({
        source: z.string().max(120),
        url: z.string().max(500),
        publishedAt: z.string().max(64).nullable().optional(),
        licenseKind: z.string().max(60).optional(),
      }),
    )
    .max(10)
    .optional(),
});

export const aiNewsClusterRequestSchema = z.object({
  cadence: z.enum(["daily", "weekly", "monthly", "special"]).optional(),
  preferredRegions: z.array(z.string().trim().max(40)).max(8).optional(),
  preferredChannels: z.array(z.string().trim().max(40)).max(5).optional(),
  dealTitles: z.array(z.string().trim().max(200)).max(20).optional(),
  toneStance: z.enum(["positive", "neutral", "negative"]).optional().default("positive"),
  audienceRole: z.enum(["owner", "buyer"]).optional(),
  isXlarge: z.boolean().optional(),
  excludeEventClusterIds: z.array(z.string().trim().max(160)).max(30).optional(),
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
  const requestedCadence = parsed.data.cadence ?? "monthly";
  const toneStance = parsed.data.toneStance ?? "positive";
  const audienceRole = parsed.data.audienceRole ?? "buyer";

  // v10 Layer C: 사전 검증('verified') 공용 앙상블이 있으면 <1초 실시간 재선별 반환
  if (
    isV10EnsembleAssembleEnabled() &&
    (!parsed.data.excludeEventClusterIds || parsed.data.excludeEventClusterIds.length === 0) &&
    (!parsed.data.articles || parsed.data.articles.length === 0)
  ) {
    try {
      const v10Cadence = normalizeV10Cadence(requestedCadence);
      const v10RegionKey = normalizeV10EnsembleRegionKey(preferredRegions);
      const sb = createServiceClient();
      const ensemble = await loadVerifiedMasterEnsemble(sb, {
        cadence: v10Cadence,
        regionKey: v10RegionKey,
        audienceRole,
        toneStance,
        preferredPeriodKey: resolvePeriodKeyForCadence(v10Cadence),
      });
      if (ensemble) {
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
          isXlarge: parsed.data.isXlarge,
        });
        if (assembled.unitIssues.length > 0) {
          return NextResponse.json({
            ok: true,
            unitIssues: assembled.unitIssues,
            envelope: { v10EnsembleMeta: assembled.meta },
            usedFallback: false,
          });
        }
      }
    } catch {
      // v10 미가용 시 기존 실시간 클러스터링/LLM 경로로 무중단 폴백
    }
  }

  // 직전 3개 발행/초안 호에서 이미 사용한 사건 클러스터를 자동 조회해 호 간 중복 배제
  const recentClusterIds = new Set<string>(parsed.data.excludeEventClusterIds ?? []);
  if (auth.user?.id && process.env.NODE_ENV !== "test" && !process.env.VITEST) {
    try {
      const recent = await loadBrokerRecentEventClusterIds(createServiceClient(), [auth.user.id], 3);
      for (const cid of recent) recentClusterIds.add(cid);
    } catch {
      // non-blocking
    }
  }
  const excludeEventClusterIds = Array.from(recentClusterIds);

  // 클라이언트 입력 기사의 누락된 권원·Fact-Atom을 Fail-Closed 필터 전에 보강
  const rawClientArticles = ensureFactAtomsOnPool(
    (parsed.data.articles ?? []) as unknown as NewsPoolItem[],
  );
  const clientRealRaw = rawClientArticles.filter(isNonCuratedLiveArticle);

  // 클라이언트가 충분한 권역·채널 실수집 기사를 보내지 못한 경우 서버가 주기×권역×채널 층화 풀(공공데이터+리서치 포함)을 보강 적재한다
  const serverStratifiedArticles =
    clientRealRaw.length < 15
      ? await loadStratifiedExternalNewsPool({
          cadence: requestedCadence,
          preferredRegions,
          preferredChannels,
          excludeEventClusterIds,
          includePublicDataStories: true,
          audienceRole,
          limit: 60,
        })
      : [];

  const seenUrlsOrTitles = new Set<string>();
  const mergedRawPool: NewsPoolItem[] = [];
  for (const item of [...clientRealRaw, ...serverStratifiedArticles, ...rawClientArticles]) {
    if (item.eventClusterId && recentClusterIds.has(item.eventClusterId)) continue;
    if (item.isCompetitorPr || item.licenseKind === "kogl_type4_restricted") continue;
    const k = String(item.url || item.id || item.title).trim();
    if (!k || seenUrlsOrTitles.has(k)) continue;
    seenUrlsOrTitles.add(k);
    mergedRawPool.push(item);
  }

  // 다중 출처 사건 단위 EventDossier 합성 (교차확인 수치·매체별 고유 각도 보강)
  const dossierEnrichedPool = enrichPoolWithEventDossiers(mergedRawPool);

  // Editor-in-Chief Newsworthiness Gate: 저신호 가십/취미/지방단독 기사 선제 차단
  const nwScored = dossierEnrichedPool.map((item) => ({
    item,
    nw: evaluateCreNewsworthiness(item, {
      preferredRegions,
      audienceRole,
      cadence: requestedCadence,
    }),
  }));
  const nwStrict = nwScored.filter((s) => s.nw.passed).map((s) => s.item);
  const effectiveRawPool =
    nwStrict.length >= 2
      ? nwStrict
      : nwScored.filter((s) => s.nw.total >= 35).map((s) => s.item);
  const effectiveArticles = effectiveRawPool.length > 0 ? effectiveRawPool : mergedRawPool;

  // Fail-Closed 저작권 필터를 클러스터링 이전에 적용해 원문 본문이 폴백/LLM에 직통하지 않도록 봉쇄
  const rawSourcePool = effectiveArticles.filter(isNonCuratedLiveArticle);
  const filteredSourceArticles = filterPoolForExternalLlmInput(
    rawSourcePool as unknown as Array<Record<string, unknown>>,
  ) as unknown as NewsPoolItem[];
  const filteredAllArticles = filterPoolForExternalLlmInput(
    effectiveArticles as unknown as Array<Record<string, unknown>>,
  ) as unknown as NewsPoolItem[];

  // 1. 결정론적 단일 이벤트 클러스터링 베이스라인 (저작권 안전 풀 기반)
  const rawBaselineClusters = clusterArticlesIntoFiveIssues(filteredAllArticles, {
    cadence: requestedCadence,
    preferredRegions,
    preferredChannels,
    dealKeywords: dealTitles,
    toneStance,
    audienceRole,
    enforceLiveFreshness: true,
    allowVariableCount: true,
  });
  const baselineClusters: AxiosUnitIssue[] = rawBaselineClusters.map((issue) => {
    const rawMatch = effectiveArticles.find(
      (s) =>
        String(s.id ?? "") === String(issue.id ?? "") ||
        (issue.url && s.url && issue.url.trim() === s.url.trim()),
    );
    const isPressLinkOnly =
      rawMatch &&
      rawMatch.licenseKind !== "public_stat_open" &&
      rawMatch.licenseKind !== "gov_notice_fact" &&
      rawMatch.licenseKind !== "publisher_contracted";
    return {
      ...issue,
      ...(rawMatch?.eventClusterId ? { eventClusterId: rawMatch.eventClusterId } : {}),
      ...(isPressLinkOnly ? { brief: buildSafeFactAtomFallbackBrief(rawMatch, audienceRole) } : {}),
    };
  });

  // L0-NL-13 직복제 차단 헬퍼: LLM 결과·폴백 모두에서 언론 원문 10어절 이상 연속 복사 차단
  const pressRawPool = effectiveArticles.filter(
    (s) =>
      s.licenseKind !== "public_stat_open" &&
      s.licenseKind !== "gov_notice_fact" &&
      s.licenseKind !== "publisher_contracted",
  );
  const sanitizeVerbatimIssues = (issues: AxiosUnitIssue[]): AxiosUnitIssue[] =>
    issues.map((issue) => {
      const hit = pressRawPool.find(
        (s) => s.summary && findVerbatimCopyOverlap(s.summary, issue.brief, 10) !== null,
      );
      if (!hit) return issue;
      return {
        ...issue,
        brief: buildSafeFactAtomFallbackBrief(hit, audienceRole),
      };
    });

  // 2. TaskFlow TF8 프롬프트 생성 — 정적 큐레이션 예문은 고객용 클러스터에 절대 섞지 않는다
  const cadence = requestedCadence;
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
        unitIssues: sanitizeVerbatimIssues(fallbackRepaired.unitIssues),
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
    const { unitIssues: critiquedIssues } = await finalizeAndSelfCriticIssueCardsV3({
      unitIssues: rawRepairedIssues,
      visibleSourceContext,
      audienceRole,
      enableLlmPinpointRepair: true,
    });
    const unitIssues = sanitizeVerbatimIssues(critiquedIssues);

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
        unitIssues: sanitizeVerbatimIssues(fallbackRepaired.unitIssues),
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
