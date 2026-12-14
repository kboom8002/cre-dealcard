import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { requireBrokerContext, jsonError } from "@/lib/magazine/authz";
import { checkRateLimit } from "@/lib/rate-limiter";
import { safeHttpUrl } from "@/lib/magazine/escape";
import { cleanNewsText, computeNewsImportance, detectRegions } from "@/domain/external/naver-search";
import { parseRSSItems } from "@/domain/external/market-crawlers";
import {
  CHANNEL_SEARCH_QUERIES,
  CURATED_CHANNEL_POOL,
  MULTI_CHANNEL_RSS_FEEDS,
  NEWS_CHANNELS,
  OFFICIAL_GOV_GOOGLE_QUERIES,
  OFFICIAL_PUBLIC_RSS_FEEDS,
  areArticlesSameEvent,
  enrichNewsPoolWithChannels,
  hasStrongCreOrChannelSignal,
  inferCreArticleSentiment,
  inferPublisherFromUrl,
  isArticleFreshForCadence,
  isCreRelevantArticle,
  isSpecificNewsChannelId,
  normalizeNewsletterToneStance,
  resolveNewsChannel,
  type CuratedChannelNewsItem,
  type NewsChannelId,
  type NewsletterToneStance,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import { clusterArticlesIntoFiveIssues, isBodylessNewsStub } from "@/domain/magazine/issue-clustering";
import { normalizePreferredRegions } from "@/domain/magazine/broker-preferences";
import { loadStratifiedExternalNewsPoolFromDb } from "@/domain/magazine/external-news-loader";
import { evaluateArticleFactCard } from "@/domain/external/fact-card-extractor";
import { sanitizeReaderText } from "@/lib/magazine/llm-guard";

export const dynamic = "force-dynamic";

const CHANNEL_DEFAULT_TOPIC: Record<SpecificNewsChannelId, string> = {
  real_estate: "market_trend",
  economy_finance: "economy",
  tax_wealth: "tax",
  culture_lifestyle: "culture",
  commercial_trend: "commercial_trend",
};

function isSpecificChannel(v: string | null | undefined): v is SpecificNewsChannelId {
  return (
    v === "real_estate" ||
    v === "economy_finance" ||
    v === "tax_wealth" ||
    v === "culture_lifestyle" ||
    v === "commercial_trend"
  );
}

/**
 * 실시간 RSS + Google News Korea RSS + 네이버 뉴스 API(키 보유 시)에서
 * 선택된 채널 또는 키워드의 최신 뉴스를 수집한다.
 */
async function fetchLiveChannelNews(opts: {
  channel: NewsChannelId;
  query?: string;
  toneStance?: NewsletterToneStance;
  cadence?: "daily" | "weekly" | "monthly";
}): Promise<CuratedChannelNewsItem[]> {
  const effectiveCadence = opts.cadence ?? "monthly";
  const collected: CuratedChannelNewsItem[] = [];
  const seenUrls = new Set<string>();
  const targetChannel: SpecificNewsChannelId | null = isSpecificChannel(opts.channel)
    ? opts.channel
    : null;
  const trimmedQuery = (opts.query ?? "").trim();

  // 1. 키워드 검색이 있거나 특정 채널 새로고침 시 Google News RSS (무인증 공개 RSS) + Naver API 병행
  const searchTargets: { query: string; channel: SpecificNewsChannelId; topic: string; score: number }[] = [];
  if (trimmedQuery) {
    const inferredChannel =
      targetChannel ??
      resolveNewsChannel({ title: trimmedQuery, summary: trimmedQuery });
    searchTargets.push({
      query: trimmedQuery,
      channel: inferredChannel,
      topic: CHANNEL_DEFAULT_TOPIC[inferredChannel],
      score: 9,
    });
  } else if (targetChannel) {
    for (const q of CHANNEL_SEARCH_QUERIES[targetChannel].slice(0, 2)) {
      searchTargets.push({ ...q, channel: targetChannel });
    }
    for (const oq of OFFICIAL_GOV_GOOGLE_QUERIES.filter((x) => x.channel === targetChannel)) {
      searchTargets.push({ query: oq.query, channel: oq.channel, topic: oq.topic, score: oq.score });
    }
  } else {
    // 전체 채널 새로고침: 5대 채널 대표 키워드 각 1개씩 + 공공·리서치 공식 쿼리
    (Object.keys(CHANNEL_SEARCH_QUERIES) as SpecificNewsChannelId[]).forEach((ch) => {
      const first = CHANNEL_SEARCH_QUERIES[ch][0];
      if (first) searchTargets.push({ ...first, channel: ch });
    });
    for (const oq of OFFICIAL_GOV_GOOGLE_QUERIES) {
      searchTargets.push({ query: oq.query, channel: oq.channel, topic: oq.topic, score: oq.score });
    }
  }

  const naverId = process.env.NAVER_CLIENT_ID || "";
  const naverSecret = process.env.NAVER_CLIENT_SECRET || "";

  await Promise.allSettled(
    searchTargets.map(async (target) => {
      // 1-A. 네이버 뉴스 검색 API (키가 설정된 경우)
      if (naverId && naverSecret) {
        try {
          const url = new URL("https://openapi.naver.com/v1/search/news.json");
          url.searchParams.set("query", target.query);
          url.searchParams.set("display", "4");
          url.searchParams.set("sort", "date");
          const res = await fetch(url.toString(), {
            headers: {
              "X-Naver-Client-Id": naverId,
              "X-Naver-Client-Secret": naverSecret,
            },
            signal: AbortSignal.timeout(4000),
          });
          if (res.ok) {
            const json = await res.json();
            for (const item of (json.items || []).slice(0, 4)) {
              const title = cleanNewsText(item.title);
              const desc = cleanNewsText(item.description).slice(0, 220);
              const link = String(item.originallink || item.link || "").trim();
              if (!title || !safeHttpUrl(link) || seenUrls.has(link)) continue;
              if (!hasStrongCreOrChannelSignal({ title, summary: desc, topic: target.topic, url: link })) continue;
              const pubMs = typeof item.pubDate === "string" ? Date.parse(item.pubDate) : NaN;
              const publishedAt = Number.isFinite(pubMs) ? new Date(pubMs).toISOString() : undefined;
              if (!isArticleFreshForCadence(publishedAt, effectiveCadence)) continue;
              if (!desc || isBodylessNewsStub({ title, summary: desc })) continue;
              if (!isCreRelevantArticle({ title, summary: desc, url: link })) continue;
              const resolvedSource = inferPublisherFromUrl(link) || "경제·업계 보도";
              const card = evaluateArticleFactCard({
                title,
                summary: desc,
                source: resolvedSource,
                url: link,
                topic: target.topic,
                channel: target.channel,
                publishedAt,
              });
              if (card.licenseKind === "kogl_type4_restricted" || card.isCompetitorPr) continue;
              seenUrls.add(link);
              const ch = resolveNewsChannel({
                channel: target.channel,
                topic: target.topic,
                title,
                summary: desc,
              });
              collected.push({
                id: `live-${Buffer.from(link).toString("base64url").slice(0, 20)}`,
                title,
                summary: desc,
                source: resolvedSource,
                url: link,
                ...(publishedAt ? { publishedAt } : {}),
                sentiment: inferCreArticleSentiment({ title, summary: desc }),
                importance_score: computeNewsImportance(title, desc, target.score),
                topic: target.topic,
                channel: ch,
                licenseKind: card.licenseKind,
                factAtoms: card.factAtoms,
                sourceTier: card.sourceTier,
                eventClusterId: card.eventClusterId,
                regions: card.regions,
                isCompetitorPr: false,
                completenessScore: card.completenessScore,
              });
            }
          }
        } catch {
          // 폴백으로 진행
        }
      }

      // 1-B. Google News 한국어 RSS 검색 (키 불필요 — 신선도 35일·스텁·CRE 적합도 하드 게이트 적용)
      try {
        const gUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(`${target.query} when:35d`)}&hl=ko&gl=KR&ceid=KR:ko`;
        const res = await fetch(gUrl, {
          headers: { "User-Agent": "CREDealCard-Bot/1.0" },
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) {
          const xml = await res.text();
          const items = parseRSSItems(xml, 4);
          for (const item of items) {
            if (seenUrls.has(item.link)) continue;
            const pubMs = item.pubDate ? Date.parse(item.pubDate) : NaN;
            const publishedAt = Number.isFinite(pubMs) ? new Date(pubMs).toISOString() : undefined;
            if (!isArticleFreshForCadence(publishedAt, effectiveCadence)) continue;
            // Google News 제목 끝의 " - 언론사명" 분리
            const parts = item.title.split(/\s+-\s+/);
            const press = parts.length > 1 ? parts.pop()!.trim() : "경제·업계 보도";
            const cleanTitle = parts.join(" - ").trim() || item.title;
            if (/(?:\.\.\.|…)\s*$/.test(cleanTitle)) continue;
            const rawDesc =
              item.description && item.description !== item.title ? item.description.slice(0, 220) : "";
            if (!rawDesc || isBodylessNewsStub({ title: cleanTitle, summary: rawDesc })) continue;
            if (!hasStrongCreOrChannelSignal({ title: cleanTitle, summary: rawDesc, topic: target.topic, url: item.link })) {
              continue;
            }
            if (!isCreRelevantArticle({ title: cleanTitle, summary: rawDesc, url: item.link })) continue;
            const resolvedSource = inferPublisherFromUrl(item.link) || press;
            const card = evaluateArticleFactCard({
              title: cleanTitle,
              summary: rawDesc,
              source: resolvedSource,
              url: item.link,
              topic: target.topic,
              channel: target.channel,
              publishedAt,
            });
            if (card.licenseKind === "kogl_type4_restricted" || card.isCompetitorPr) continue;
            seenUrls.add(item.link);
            const ch = resolveNewsChannel({
              channel: target.channel,
              topic: target.topic,
              title: cleanTitle,
              summary: rawDesc,
              source: press,
            });
            collected.push({
              id: `rss-${Buffer.from(item.link).toString("base64url").slice(0, 20)}`,
              title: cleanTitle,
              summary: rawDesc,
              source: resolvedSource,
              url: item.link,
              ...(publishedAt ? { publishedAt } : {}),
              sentiment: inferCreArticleSentiment({ title: cleanTitle, summary: rawDesc }),
              importance_score: target.score,
              topic: target.topic,
              channel: ch,
              licenseKind: card.licenseKind,
              factAtoms: card.factAtoms,
              sourceTier: card.sourceTier,
              eventClusterId: card.eventClusterId,
              regions: card.regions,
              isCompetitorPr: false,
              completenessScore: card.completenessScore,
            });
          }
        }
      } catch {
        // 네트워크 제한 환경에서는 엄선 풀로 폴백
      }
    }),
  );

  // 2. 언론사 섹션별 직접 RSS 피드 + 정부·지자체 1차 공식 RSS (검색어가 없을 때)
  if (!trimmedQuery) {
    const allFeeds = [...OFFICIAL_PUBLIC_RSS_FEEDS, ...MULTI_CHANNEL_RSS_FEEDS];
    const feeds = targetChannel
      ? allFeeds.filter((f) => f.channel === targetChannel)
      : [...OFFICIAL_PUBLIC_RSS_FEEDS, ...MULTI_CHANNEL_RSS_FEEDS.slice(0, 6)];

    await Promise.allSettled(
      feeds.map(async (feed) => {
        try {
          const res = await fetch(feed.url, {
            headers: { "User-Agent": "CREDealCard-Bot/1.0" },
            signal: AbortSignal.timeout(4000),
          });
          if (!res.ok) return;
          const xml = await res.text();
          // 일반 종합 피드는 앞 3건 대신 최대 40건을 훑어 CRE/채널 고신호 기사 3건만 정밀 추출
          const items = parseRSSItems(xml, 40);
          let picked = 0;
          for (const item of items) {
            if (picked >= 3) break;
            if (seenUrls.has(item.link)) continue;
            const pubMs = item.pubDate ? Date.parse(item.pubDate) : NaN;
            const publishedAt = Number.isFinite(pubMs) ? new Date(pubMs).toISOString() : undefined;
            if (!isArticleFreshForCadence(publishedAt, effectiveCadence)) continue;
            if (isBodylessNewsStub({ title: item.title, summary: item.description })) {
              continue;
            }
            if (!hasStrongCreOrChannelSignal({ title: item.title, summary: item.description })) {
              continue;
            }
            if (!isCreRelevantArticle({ title: item.title, summary: item.description, url: item.link })) continue;
            if (collected.some((prev) => areArticlesSameEvent(prev.title, item.title))) continue;
            const feedSummary =
              item.description ||
              `${item.title} (${feed.name}) 발표 내용입니다.`;
            const card = evaluateArticleFactCard({
              title: item.title,
              summary: feedSummary,
              source: feed.name,
              url: item.link,
              topic: feed.defaultTopic,
              channel: feed.channel,
              publishedAt,
            });
            if (card.licenseKind === "kogl_type4_restricted" || card.isCompetitorPr) continue;
            seenUrls.add(item.link);
            const ch = resolveNewsChannel({
              channel: feed.channel,
              topic: feed.defaultTopic,
              title: item.title,
              summary: item.description,
              source: feed.name,
            });
            collected.push({
              id: `feed-${Buffer.from(item.link).toString("base64url").slice(0, 20)}`,
              title: item.title,
              summary: feedSummary,
              source: feed.name,
              url: item.link,
              ...(publishedAt ? { publishedAt } : {}),
              sentiment: inferCreArticleSentiment({ title: item.title, summary: feedSummary }),
              importance_score: feed.baseScore,
              topic: feed.defaultTopic,
              channel: ch,
              licenseKind: card.licenseKind,
              factAtoms: card.factAtoms,
              sourceTier: card.sourceTier,
              eventClusterId: card.eventClusterId,
              regions: card.regions,
              isCompetitorPr: false,
              completenessScore: card.completenessScore,
            });
            picked += 1;
          }
        } catch {
          // 개별 RSS 실패 무시
        }
      }),
    );
  }

  // 노이즈 차단 + 동일 사건 중복 제거
  const deduped: CuratedChannelNewsItem[] = [];
  for (const item of collected) {
    if (!isCreRelevantArticle(item)) continue;
    if (deduped.some((prev) => areArticlesSameEvent(prev.title, item.title))) continue;
    deduped.push(item);
  }
  return deduped;
}

export async function GET(req: NextRequest) {
  const { ctx, error: authError } = await requireBrokerContext(req);
  if (authError || !ctx) {
    return authError ?? jsonError("UNAUTHORIZED", "로그인이 필요합니다.", 401);
  }

  try {
    const { searchParams } = new URL(req.url);
    const channelParam = (searchParams.get("channel") ?? "all") as NewsChannelId;
    const query = (searchParams.get("q") ?? "").trim();
    const live = searchParams.get("live") === "1" || query.length > 0;
    if (live) {
      const allowed = await checkRateLimit(ctx.userId, "magazine_news_live_refresh", 10, 60_000);
      if (!allowed) {
        return jsonError("RATE_LIMITED", "뉴스 새로고침 요청이 너무 많습니다. 1분 후 다시 시도해 주세요.", 429);
      }
    }
    const regionsParam = (searchParams.get("regions") ?? "")
      .split(",")
      .map((r) => r.trim())
      .filter(Boolean);
    const channelsParam = (searchParams.get("channels") ?? "")
      .split(",")
      .map((c) => c.trim())
      .filter(isSpecificNewsChannelId);

    const toneParam = searchParams.get("tone");
    const toneStance = toneParam ? normalizeNewsletterToneStance(toneParam) : undefined;

    const cadenceParam = searchParams.get("cadence");
    const cadence =
      cadenceParam === "daily" || cadenceParam === "weekly" || cadenceParam === "monthly"
        ? cadenceParam
        : "monthly";

    const supabase = createServiceClient();
    const dbNews = await loadStratifiedExternalNewsPoolFromDb(supabase, {
      cadence,
      preferredRegions: normalizePreferredRegions(regionsParam),
      preferredChannels: channelsParam.length > 0 ? channelsParam : undefined,
      limit: 60,
    });

    const liveItems = live
      ? await fetchLiveChannelNews({ channel: channelParam, query, toneStance, cadence })
      : [];

    // 실시간 수집 기사가 있으면 external_news 에 비차단 캐시 적재 시도 (권원·fact_atoms 포함)
    if (liveItems.length > 0) {
      const validLive = liveItems
        .filter((item) => item.url && safeHttpUrl(item.url) && isCreRelevantArticle(item))
        .slice(0, 12);
      const upsertRowsFull = validLive.map((item) => ({
        url: item.url!,
        title: item.title,
        source: item.source,
        summary: item.summary,
        content: item.summary,
        sentiment: item.sentiment,
        importance_score: item.importance_score,
        regions: item.regions && item.regions.length > 0 ? item.regions : detectRegions(`${item.title} ${item.summary}`),
        topic: item.topic,
        published_at: item.publishedAt ?? item.created_at ?? null,
        channel: item.channel,
        license_kind: item.licenseKind ?? "publisher_link_only",
        source_tier: item.sourceTier ?? "media_meta",
        fact_atoms: item.factAtoms ?? null,
        event_cluster_id: item.eventClusterId ?? null,
        is_competitor_pr: item.isCompetitorPr === true,
      }));
      if (upsertRowsFull.length > 0) {
        const upRes = await supabase.from("external_news").upsert(upsertRowsFull, { onConflict: "url" });
        if (upRes.error && (upRes.error.code === "42703" || upRes.error.code === "PGRST204")) {
          const baseRows = validLive.map((item) => ({
            url: item.url!,
            title: item.title,
            source: item.source,
            summary: item.summary,
            content: item.summary,
            sentiment: item.sentiment,
            importance_score: item.importance_score,
            regions: detectRegions(`${item.title} ${item.summary}`),
            topic: item.topic,
            published_at: item.publishedAt ?? item.created_at ?? null,
          }));
          await supabase.from("external_news").upsert(baseRows, { onConflict: "url" });
        }
      }
    }

    const merged = enrichNewsPoolWithChannels([...liveItems, ...dbNews], false);

    const filtered = merged.filter((item) => {
      if (channelParam !== "all" && item.channel !== channelParam) return false;
      if (channelsParam.length > 0 && !channelsParam.includes(item.channel)) return false;
      if (query) {
        const qLower = query.toLowerCase();
        const hay = `${item.title} ${item.summary ?? ""} ${item.source ?? ""}`.toLowerCase();
        return hay.includes(qLower);
      }
      return true;
    });

    const unitIssues = clusterArticlesIntoFiveIssues(merged, {
      cadence,
      allowVariableCount: true,
      preferredRegions: normalizePreferredRegions(regionsParam),
      preferredChannels: channelsParam.length > 0 ? channelsParam : undefined,
      toneStance,
    });

    return NextResponse.json({
      ok: true,
      channels: NEWS_CHANNELS,
      items: filtered,
      unitIssues,
      totalPoolCount: merged.length,
      liveFetchedCount: liveItems.length,
    });
  } catch (err) {
    console.warn("[api/broker/magazine/news-channels] GET fallback:", err);
    return NextResponse.json({
      ok: true,
      channels: NEWS_CHANNELS,
      items: [...CURATED_CHANNEL_POOL],
      totalPoolCount: CURATED_CHANNEL_POOL.length,
      liveFetchedCount: 0,
    });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx, error: authError } = await requireBrokerContext(req);
    if (authError || !ctx) {
      return authError ?? jsonError("UNAUTHORIZED", "로그인이 필요합니다.", 401);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "custom";

    if (action === "refresh") {
      const allowed = await checkRateLimit(ctx.userId, "magazine_news_live_refresh", 10, 60_000);
      if (!allowed) {
        return jsonError("RATE_LIMITED", "뉴스 새로고침 요청이 너무 많습니다. 1분 후 다시 시도해 주세요.", 429);
      }
      const channel = (typeof body.channel === "string" ? body.channel : "all") as NewsChannelId;
      const query = typeof body.query === "string" ? body.query.trim() : "";
      const rawTone =
        typeof body.tone === "string"
          ? body.tone
          : typeof body.toneStance === "string"
            ? body.toneStance
            : undefined;
      const toneStance = rawTone ? normalizeNewsletterToneStance(rawTone) : undefined;
      const liveItems = await fetchLiveChannelNews({ channel, query, toneStance });
      const merged = enrichNewsPoolWithChannels(liveItems, false);
      return NextResponse.json({
        ok: true,
        items: merged,
        liveFetchedCount: liveItems.length,
      });
    }

    // action === 'custom': 중개인이 직접 추천 기사/칼럼 추가
    const title = cleanNewsText(typeof body.title === "string" ? body.title : "");
    if (!title || title.length < 4) {
      return jsonError("INVALID_TITLE", "기사 제목을 4자 이상 입력해 주세요.", 400);
    }
    const rawChannel = typeof body.channel === "string" ? body.channel : "";
    const rawSummary = sanitizeReaderText(cleanNewsText(typeof body.summary === "string" ? body.summary : ""));
    const rawSource = cleanNewsText(typeof body.source === "string" ? body.source : "") || "중개사 엄선 브리핑";
    const rawUrl = typeof body.url === "string" && safeHttpUrl(body.url.trim()) ? body.url.trim() : undefined;

    if (!isCreRelevantArticle({ title, summary: rawSummary })) {
      return jsonError(
        "IRRELEVANT_ARTICLE",
        "연예·가십·비부동산 소식은 뉴스레터 큐레이션에 추가할 수 없습니다.",
        400,
      );
    }

    const channel: SpecificNewsChannelId = isSpecificChannel(rawChannel)
      ? rawChannel
      : resolveNewsChannel({ title, summary: rawSummary, source: rawSource });
    const topic = CHANNEL_DEFAULT_TOPIC[channel];

    const item: CuratedChannelNewsItem = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      summary:
        rawSummary ||
        `${title} 관련 주요 상업용 부동산 시장 소식입니다. 매수 및 임대차 조건 점검 시 함께 참고하시기 바랍니다.`,
      source: rawSource,
      ...(rawUrl ? { url: rawUrl } : {}),
      sentiment:
        body.sentiment === "bullish" || body.sentiment === "bearish" ? body.sentiment : "neutral",
      importance_score: 9,
      topic,
      channel,
    };

    return NextResponse.json({ ok: true, item });
  } catch (err) {
    console.warn("[api/broker/magazine/news-channels] POST error:", err);
    return jsonError("SERVER_ERROR", "뉴스 처리 중 오류가 발생했습니다.", 500);
  }
}
