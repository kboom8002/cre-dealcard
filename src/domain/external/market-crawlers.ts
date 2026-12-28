import type { SupabaseClient } from "@supabase/supabase-js";
import { callLLM } from "@/ai/llm-client";
import { getModel } from "@/ai/model-selector";
import {
  CHANNEL_SEARCH_QUERIES,
  MULTI_CHANNEL_RSS_FEEDS,
  OFFICIAL_GOV_GOOGLE_QUERIES,
  OFFICIAL_PUBLIC_RSS_FEEDS,
  areArticlesSameEvent,
  hasStrongCreOrChannelSignal,
  inferPublisherFromUrl,
  isArticleFreshForCadence,
  isCreRelevantArticle,
  resolveNewsChannel,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import { decodeEntities, safeHttpUrl } from "@/lib/magazine/escape";
import { todayKst, toKstDate, addDays, parseIssueDate } from "@/lib/magazine/kst";
import {
  trackNaverCommunity,
  fetchNaverCRENewsRaw,
  cleanNewsText,
  detectRegions,
  computeNewsImportance,
  NEWS_SUMMARY_SYSTEM_PROMPT,
} from "./naver-search";
import { STANDARD_REGION_SPECS } from "./collector-regions";
import {
  detectCompetitorPrArticle,
  evaluateArticleFactCard,
  isCleanCreResearchReport,
  isTruncatedHeadline,
  normalizePublisherSource,
  type ClusterSourceEntry,
  type StructuredFactAtoms,
} from "./fact-card-extractor";
import {
  extractFullArticleBodyFromUrls,
  isAllowedFullBodyFetchUrl,
} from "@/domain/magazine/v11/article-fact-enricher";
import { crawlYoutubeTrends } from "./youtube-crawler";

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('market-crawlers');


// ─── BigKinds API 설정 ─────────────────────────────────────────────────────────
const BIGKINDS_API_URL = "https://tools.kinds.or.kr:8443/search/news";
const BIGKINDS_ACCESS_KEY = process.env.BIGKINDS_ACCESS_KEY || "";
const BIGKINDS_KEYWORDS = [
  "\uAF2C\uB9C8\uBE4C\uB529",             // 꼬마빌딩
  "\uC0C1\uC5C5\uC6A9 \uBD80\uB3D9\uC0B0", // 상업용 부동산
  "\uBE4C\uB529 \uB9E4\uB9E4",             // 빌딩 매매
  "\uC624\uD53C\uC2A4 \uACF5\uC2E4\uB960", // 오피스 공실률
  "\uADFC\uC0DD \uAC74\uBB3C",             // 근생 건물
];

// ─── RSS XML 파싱 헬퍼 ──────────────────────────────────────────────────────────
/** KOGL-1 공식 보도자료 HTML 본문에서 제목 복붙·내비게이션을 제거하고 수치·의결 핵심 1~2문단을 추출한다. */
export function extractOfficialLeadFromHtml(html: string, title: string): string {
  const raw = String(html ?? "");
  if (!raw) return "";
  const stripped = raw
    .replace(/<(script|style|noscript|nav|header|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, "\n");
  const decoded = decodeEntities(stripped)
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ");
  const cleanTitle = String(title ?? "").replace(/\s+/g, " ").trim();
  const candidates = decoded
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => {
      if (s.length < 22 || s.length > 260) return false;
      if (!/[가-힣]/.test(s)) return false;
      if (/copyright|무단\s*전재|개인정보|전체메뉴|본문\s*바로가기|로그인|공유하기|첨부파일|담당부서/i.test(s)) {
        return false;
      }
      if (cleanTitle && (s === cleanTitle || (s.startsWith(cleanTitle) && s.length < cleanTitle.length + 20))) {
        return false;
      }
      return true;
    });

  const numericSentences = candidates.filter((s) =>
    /\d+(?:\.\d+)?(?:%|%p|억|조|만|건|층|위|㎡|평)|수정가결|조건부\s*가결|고시|시행|개정|인상|인하|공표/.test(
      s,
    ),
  );
  const chosen = (numericSentences.length > 0 ? numericSentences : candidates).slice(0, 2);
  return chosen.join(" ").slice(0, 450).trim();
}

const OFFICIAL_KOGL1_DOMAIN_RE =
  /(?:\.go\.kr|bok\.or\.kr|reb\.or\.kr|korea\.kr|nabo\.go\.kr|scourt\.go\.kr)(?:\/|$)/i;

async function resolveOfficialNoticeDescription(
  item: RssItem,
  feedName: string,
  cleanTitle: string,
  isGoogleWrappedOfficial: boolean,
): Promise<string> {
  const rawDesc = String(item.description ?? "").replace(/\s+/g, " ").trim();
  const remainderAfterTitle = rawDesc.replace(cleanTitle, "").trim();
  const descHasSubstance =
    rawDesc.length >= 40 &&
    remainderAfterTitle.length >= 20 &&
    /\d|가결|고시|공표|개정|인상|인하|공급|거래/.test(remainderAfterTitle);

  if (descHasSubstance) {
    return rawDesc.slice(0, 480);
  }

  const targetUrl = item.link;
  if (
    safeHttpUrl(targetUrl) &&
    OFFICIAL_KOGL1_DOMAIN_RE.test(targetUrl) &&
    !/news\.google\.com/i.test(targetUrl)
  ) {
    try {
      const fullOfficialBody = await extractFullArticleBodyFromUrls([targetUrl], {
        timeoutMs: 4200,
        maxChars: 2300,
        minSatisfiedChars: 450,
      });
      if (fullOfficialBody.length >= 60) {
        return fullOfficialBody;
      }
      const res = await fetch(targetUrl, {
        headers: { "User-Agent": "CREDealCard-Bot/1.0" },
        signal: AbortSignal.timeout(3500),
      });
      if (res.ok) {
        const html = await res.text();
        const lead = extractOfficialLeadFromHtml(html, cleanTitle);
        if (lead.length >= 28) return lead;
      }
    } catch {
      // fall through cleanly
    }
  }

  if (rawDesc.length >= 40 && !isGoogleWrappedOfficial) {
    return rawDesc.slice(0, 480);
  }
  // 본문 추출이 불가능한 공식 발표는 제목만 복붙한 빈 스텁을 적재하지 않는다 (3-LLM 합의 RC-02/UP-08)
  return "";
}

/** `<tag ...>inner</tag>` 의 inner 원문. 없으면 ''. (개행 포함 매칭) */
function innerTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  return m ? m[1] : "";
}

/** `<![CDATA[...]]>` 래퍼를 모두 벗긴다 (M2-17: URL에 CDATA가 그대로 저장되던 문제). */
export function unwrapCdata(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

export interface RssItem {
  title: string;
  link: string;
  description: string;
  pubDate?: string;
  sourceUrl?: string;
  sourceName?: string;
}

/**
 * RSS/Atom 아이템 파싱. title/description 은 CDATA 제거 + 태그 제거 + 엔티티 디코드,
 * link 는 CDATA 제거 + 엔티티 디코드 후 http(s) 검증을 통과한 것만 반환한다.
 * Google News RSS의 `<source url="...">언론사</source>` 메타도 함께 복원한다.
 */
export function parseRSSItems(xml: string, limit = 5): RssItem[] {
  const items: RssItem[] = [];
  const itemRegex = /<item[\s>]([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const title = cleanNewsText(unwrapCdata(innerTag(block, "title")));
    const rawLink =
      innerTag(block, "link") || (block.match(/<link\s[^>]*href="([^"]+)"/i)?.[1] ?? "");
    const link = decodeEntities(unwrapCdata(rawLink)).trim();
    const desc = cleanNewsText(unwrapCdata(innerTag(block, "description"))).slice(0, 500);
    const pubDate = cleanNewsText(unwrapCdata(innerTag(block, "pubDate"))) || undefined;
    const rawSourceUrl = block.match(/<source\s[^>]*url="([^"]+)"/i)?.[1] ?? "";
    const sourceUrl = decodeEntities(unwrapCdata(rawSourceUrl)).trim() || undefined;
    const sourceName = cleanNewsText(unwrapCdata(innerTag(block, "source"))) || undefined;
    if (title && link && safeHttpUrl(link)) {
      items.push({
        title,
        link,
        description: desc,
        ...(pubDate ? { pubDate } : {}),
        ...(sourceUrl && safeHttpUrl(sourceUrl) ? { sourceUrl } : {}),
        ...(sourceName ? { sourceName } : {}),
      });
    }
  }
  return items.slice(0, limit);
}

// ─── BigKinds API 호출 ─────────────────────────────────────────────────────────
async function fetchBigKindsNews(): Promise<Array<RssItem & { provider?: string }>> {
  if (!BIGKINDS_ACCESS_KEY) return [];
  const endDate = todayKst();
  const startDate = addDays(endDate, -3);
  const results: Array<RssItem & { provider?: string }> = [];

  for (const keyword of BIGKINDS_KEYWORDS.slice(0, 3)) {
    try {
      const res = await fetch(BIGKINDS_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "access-key": BIGKINDS_ACCESS_KEY },
        body: JSON.stringify({
          access_key: BIGKINDS_ACCESS_KEY,
          argument: {
            query: keyword,
            published_at: { from: startDate, until: endDate },
            sort: { date: "desc" },
            hilight: 200,
            return_from: 0,
            return_size: 3,
            fields: ["title", "content", "published_at", "provider", "news_url"],
          },
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const data = await res.json();
        const docs = data?.return_object?.documents || [];
        for (const doc of docs) {
          // 실제 기사 URL 이 없으면 저장하지 않는다 (검색 페이지 URL로 대체 금지)
          const link = typeof doc.news_url === "string" ? doc.news_url.trim() : "";
          const title = cleanNewsText(doc.title);
          if (!title || !safeHttpUrl(link)) continue;
          const pubDate =
            typeof doc.published_at === "string" && doc.published_at.trim()
              ? doc.published_at.trim()
              : undefined;
          const provider =
            typeof doc.provider === "string" && doc.provider.trim()
              ? doc.provider.trim()
              : undefined;
          results.push({
            title,
            link,
            description: cleanNewsText(doc.content).slice(0, 300),
            ...(pubDate ? { pubDate } : {}),
            ...(provider ? { provider } : {}),
          });
        }
      }
    } catch (err) {
      log.warn(`[BigKinds] keyword failed:`, err);
    }
  }
  return results;
}

// ─── E2: 다채널 RSS + 정부 공식 RSS + Google News 5채널 + BigKinds + 네이버뉴스 통합 크롤러 ──
interface RawNewsItem {
  title: string;
  link: string;
  naverLink?: string;
  fullBody?: string;
  queryRegionHint?: string;
  description: string;
  feedSource: string;
  pubDate?: string;
  publishedAt?: string;
  defaultTopic?: string;
  defaultChannel?: SpecificNewsChannelId;
  topicPrior?: number;
  coverageCount?: number;
  clusterSources?: ClusterSourceEntry[];
  mergedFactAtoms?: StructuredFactAtoms;
}

export interface ScoredNews {
  title: string;
  link: string;
  naverLink?: string;
  fullBody?: string;
  queryRegionHint?: string;
  description: string;
  feedSource: string;
  publishedAt?: string;
  score: number;
  regions: string[];
  topic: string;
  channel: SpecificNewsChannelId;
  sentiment: string;
  summary: string;
  coverageCount?: number;
  clusterSources?: ClusterSourceEntry[];
  mergedFactAtoms?: StructuredFactAtoms;
}

function toIsoPublishedAt(raw?: string): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const ms = Date.parse(raw.trim());
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

/** LLM 점수를 얻지 못했을 때의 규칙 기반 폴백 (고정 5점 금지 — 기사 텍스트 근거로 산정). */
function ruleBasedScore(item: RawNewsItem): ScoredNews {
  const topic = item.defaultTopic || "market_trend";
  const channel = resolveNewsChannel({
    channel: item.defaultChannel,
    topic,
    title: item.title,
    summary: item.description,
    source: item.feedSource,
  });
  const publishedAt = item.publishedAt ?? toIsoPublishedAt(item.pubDate);
  const detRegions = detectRegions(`${item.title} ${item.description}`);
  const hintedRegions =
    detRegions.includes("all") && item.queryRegionHint
      ? [item.queryRegionHint]
      : detRegions;
  return {
    title: item.title,
    link: item.link,
    ...(item.naverLink ? { naverLink: item.naverLink } : {}),
    ...(item.fullBody ? { fullBody: item.fullBody } : {}),
    ...(item.queryRegionHint ? { queryRegionHint: item.queryRegionHint } : {}),
    description: item.description,
    feedSource: item.feedSource,
    ...(publishedAt ? { publishedAt } : {}),
    score: computeNewsImportance(item.title, item.description, item.topicPrior ?? 6),
    regions: hintedRegions,
    topic,
    channel,
    sentiment: "neutral",
    summary: item.description.slice(0, 180),
    coverageCount: item.coverageCount ?? 1,
    clusterSources: item.clusterSources,
    ...(item.mergedFactAtoms ? { mergedFactAtoms: item.mergedFactAtoms } : {}),
  };
}

/**
 * R6 5대 채널 × 8대 권역 균형 선별기 (최대 maxTotal건 — 기본 160건, 상한 240건)
 * - 절단 제목(`...`)·경쟁사 PR·불투명 Google News 스텁 차단 + 8대 권역 쿼터 우선 확보 + 다중보도 우선
 */
export function selectBalancedTopNews(
  scored: readonly ScoredNews[],
  maxTotal = 160,
): ScoredNews[] {
  const effectiveMax = Math.min(240, Math.max(1, Math.floor(maxTotal)));
  const relevant = scored
    .filter((item) => {
      const isOfficial =
        /(?:\.go\.kr|bok\.or\.kr|reb\.or\.kr|korea\.kr|nabo\.go\.kr|scourt\.go\.kr)(?:\/|$)/i.test(
          item.link,
        );
      const minScore = isOfficial ? 5 : 6;
      return (
        item.score >= minScore &&
        !isTruncatedHeadline(item.title) &&
        !detectCompetitorPrArticle({ title: item.title, summary: item.description, source: item.feedSource }) &&
        isCreRelevantArticle({
          title: item.title,
          summary: item.description,
          topic: item.topic,
          url: item.link,
        })
      );
    })
    .sort((a, b) => {
      const covDiff = (b.coverageCount ?? 1) - (a.coverageCount ?? 1);
      if (covDiff !== 0 && Math.abs(b.score - a.score) <= 1) return covDiff;
      const scoreDiff = b.score - a.score;
      if (scoreDiff !== 0) return scoreDiff;
      return covDiff;
    });

  const channels: SpecificNewsChannelId[] = [
    "real_estate",
    "economy_finance",
    "tax_wealth",
    "commercial_trend",
    "culture_lifestyle",
  ];
  const minQuota: Record<SpecificNewsChannelId, number> = {
    real_estate: Math.max(7, Math.round(effectiveMax * 0.26)),
    economy_finance: Math.max(4, Math.round(effectiveMax * 0.18)),
    tax_wealth: Math.max(5, Math.round(effectiveMax * 0.20)),
    commercial_trend: Math.max(5, Math.round(effectiveMax * 0.20)),
    culture_lifestyle: Math.max(2, Math.round(effectiveMax * 0.08)),
  };

  const picked: ScoredNews[] = [];
  const pickedUrls = new Set<string>();
  const tryAdd = (item: ScoredNews): boolean => {
    if (picked.length >= effectiveMax) return false;
    if (pickedUrls.has(item.link)) return false;
    if (picked.some((prev) => areArticlesSameEvent(prev.title, item.title))) return false;
    pickedUrls.add(item.link);
    picked.push(item);
    return true;
  };

  // 1단계: 핵심 7대 권역별 균형 쿼터 우선 확보 (강남 편중·타 권역 기아 영구 해소)
  const regionQuota = effectiveMax >= 120 ? 14 : effectiveMax >= 50 ? 4 : 2;
  const priorityRegions = [
    "gbd",
    "seongsu",
    "mapo_yongsan",
    "cbd",
    "ybd",
    "songpa_gangdong",
    "bundang_pangyo",
  ];
  for (const reg of priorityRegions) {
    let regAdded = 0;
    for (const item of relevant) {
      if (regAdded >= regionQuota || picked.length >= effectiveMax) break;
      if (!item.regions.includes(reg)) continue;
      if (tryAdd(item)) regAdded += 1;
    }
  }

  // 2단계: 5대 채널별 최소 쿼터 확보
  for (const ch of channels) {
    let added = picked.filter((p) => p.channel === ch).length;
    for (const item of relevant) {
      if (added >= minQuota[ch] || picked.length >= effectiveMax) break;
      if (item.channel !== ch) continue;
      if (tryAdd(item)) added += 1;
    }
  }

  // 3단계: 잔여 슬롯을 전체 점수·다중보도 순으로 채움
  for (const item of relevant) {
    if (picked.length >= effectiveMax) break;
    tryAdd(item);
  }

  return picked;
}

async function scoreNewsChunk(items: RawNewsItem[]): Promise<ScoredNews[]> {
  if (items.length === 0) return [];

  const newsListText = items
    .map((item, i) => `[${i}] (${item.feedSource}) ${item.title}\n    ${item.description.slice(0, 180)}`)
    .join("\n");

  try {
    const aiRes = await callLLM(
      {
        systemPrompt: `당신은 한국 상업용 부동산(CRE) 꼬마빌딩·건물주·자산가 대상 뉴스레터의 수석 에디터입니다.
아래 뉴스 목록을 분석하여, 각 뉴스의 5대 채널 적합성과 중요도를 엄격히 평가하세요.

■ 채점 기준 (1~10점):
- 8~10점: 직접 CRE(꼬마빌딩·오피스·상가·근생 매매/임대/공실/경매/개발/리츠/CBRE·JLL 등 리서치), 빌딩 증여·상속·감정평가·가족법인 세무, 핵심 상권(성수·한남·강남 등) 리테일·우량임차 트렌드, 국토부·서울시·한국은행·국세청 공식 정책
- 6~7점: 상업용 대출금리·기준금리·채권·거시금융, 건축·공간 리모델링·미술품 전시 등 건물주·자산가 품격 교양
- 4~5점: 간접 관련 건설·경기 지표
- 1~3점 (반드시 탈락): 순수 아파트 청약·국평·재초환·전세·시공사 수주, 책 출간·세미나·강의 홍보 PR, 개별 주식 종목 리포트(목표가/자본비율), 연예·정치·가십

■ 권역 판단 (복수 선택 가능): gbd(강남/서초), seongsu(성수/성동/광진), mapo_yongsan(마포/홍대/용산/한남), cbd(종로/중구/광화문/을지로/명동/북촌), ybd(여의도/영등포/문래), songpa_gangdong(송파/잠실/문정/강동), bundang_pangyo(분당/판교), seoul_other(마곡/가산/청량리/서울기타), 해당 없으면 all
■ 토픽 분류 (반드시 1개): transaction, rental, market_trend, development, policy, auction, finance, economy, tax, commercial_trend, culture
■ 감성 판단: bullish, bearish, neutral

반드시 아래 JSON 배열만 출력 (설명 없이):
[{"idx":0,"score":8,"regions":["gbd"],"topic":"transaction","sentiment":"bullish"}]`,
        userPrompt: newsListText,
        model: getModel("luna"),
        temperature: 0.15,
        maxTokens: 2500,
      },
      { allowMock: false },
    );

    const arrMatch = aiRes.content.match(/\[[\s\S]*\]/);
    if (!arrMatch) return items.map(ruleBasedScore);

    const scored: { idx: number; score: number; regions: string[]; topic: string; sentiment: string }[] =
      JSON.parse(arrMatch[0]);
    const scoredMap = new Map(scored.map((s) => [s.idx, s]));

    return items.map((item, i) => {
      const s = scoredMap.get(i);
      if (!s || typeof s.score !== "number" || !Number.isFinite(s.score)) return ruleBasedScore(item);
      const topic = s.topic || item.defaultTopic || "market_trend";
      const channel = resolveNewsChannel({
        channel: item.defaultChannel,
        topic,
        title: item.title,
        summary: item.description,
        source: item.feedSource,
      });
      const publishedAt = item.publishedAt ?? toIsoPublishedAt(item.pubDate);
      const detRegions = detectRegions(`${item.title} ${item.description}`);
      const llmRegions = Array.isArray(s.regions)
        ? s.regions.filter((r): r is string => typeof r === "string" && r.trim().length > 0)
        : [];
      const mergedRegions = Array.from(
        new Set(
          [
            ...detRegions,
            ...llmRegions,
            ...(detRegions.includes("all") && item.queryRegionHint ? [item.queryRegionHint] : []),
          ].filter((r) => r !== "all"),
        ),
      );
      return {
        title: item.title,
        link: item.link,
        ...(item.naverLink ? { naverLink: item.naverLink } : {}),
        ...(item.fullBody ? { fullBody: item.fullBody } : {}),
        ...(item.queryRegionHint ? { queryRegionHint: item.queryRegionHint } : {}),
        description: item.description,
        feedSource: item.feedSource,
        ...(publishedAt ? { publishedAt } : {}),
        score: Math.max(1, Math.min(10, s.score)),
        regions: mergedRegions.length > 0 ? mergedRegions : ["all"],
        topic,
        channel,
        sentiment: s.sentiment || "neutral",
        summary: item.description.slice(0, 180),
        ...(item.mergedFactAtoms ? { mergedFactAtoms: item.mergedFactAtoms } : {}),
        coverageCount: item.coverageCount ?? 1,
        clusterSources: item.clusterSources,
      };
    });
  } catch (err) {
    log.warn("[scoreNewsBatch] LLM scoring failed, using rule-based scoring:", err);
    return items.map(ruleBasedScore);
  }
}

// LLM 배치: 30건 단위 청크로 분할해 JSON 잘림 없이 전체 후보 채점
async function scoreNewsBatch(items: RawNewsItem[]): Promise<ScoredNews[]> {
  if (items.length === 0) return [];
  const CHUNK_SIZE = 30;
  const out: ScoredNews[] = [];
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE);
    const scoredChunk = await scoreNewsChunk(chunk);
    out.push(...scoredChunk);
  }
  return out;
}

// LLM 강화 요약: 원문 수치·발표 주체 중심 객관 팩트 요약 (원문에 없는 수치 및 브로커 설교 문구 생성 금지)
async function enhancedSummarize(title: string, content: string): Promise<string> {
  try {
    const aiRes = await callLLM(
      {
        systemPrompt: NEWS_SUMMARY_SYSTEM_PROMPT,
        userPrompt: `제목: ${title}\n내용: ${content}`,
        model: getModel("luna"),
        temperature: 0.2,
        maxTokens: 1200,
      },
      { allowMock: false },
    );
    const cleaned = cleanNewsText(aiRes.content)
      .replace(/(?:핵심\s*팩트|브로커\s*임플리케이션|추천\s*액션)\s*[:：]\s*/gi, "")
      .replace(/\s*\|\s*/g, " ")
      .trim();
    return cleaned || content.slice(0, 240);
  } catch {
    return content.slice(0, 240);
  }
}

async function fetchGoogleNewsRssQuery(query: string, limit = 5, windowDays = 21): Promise<RssItem[]> {
  try {
    const qWithWindow = /\bwhen:\d+d\b/i.test(query) ? query : `${query} when:${windowDays}d`;
    const gUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(qWithWindow)}&hl=ko&gl=KR&ceid=KR:ko`;
    const res = await fetch(gUrl, {
      headers: { "User-Agent": "CREDealCard-Bot/1.0" },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseRSSItems(xml, limit);
  } catch {
    return [];
  }
}

function isMissingNewNewsColError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42703" ||
    err.code === "PGRST204" ||
    /column .* does not exist|schema cache/i.test(String(err.message ?? ""))
  );
}

export async function crawlCreNews(supabase: SupabaseClient): Promise<any[]> {
  const results: any[] = [];
  const rawItems: RawNewsItem[] = [];
  const seenUrls = new Set<string>();

  const pushCandidate = (cand: RawNewsItem & { allowOfficialTitleStub?: boolean }) => {
    if (!cand.title || !cand.link || seenUrls.has(cand.link)) return;
    // R6 3-LLM 합의: news.google.com 불투명 리디렉션 스텁은 본문 추출이 불가능하므로 저장 원천 차단
    if (/news\.google\.com/i.test(cand.link)) return;
    // 입수 하드 게이트: 절단 제목(`...`), 35자 미만 빈 스텁, 35일 초과 구기사 차단
    if (isTruncatedHeadline(cand.title)) return;
    const trimmedDesc = String(cand.description ?? "").trim();
    if (!cand.allowOfficialTitleStub && trimmedDesc.length < 35) return;
    const normT = cand.title.replace(/\s+/g, "");
    const normD = trimmedDesc.replace(/\s+/g, "");
    if (
      !cand.allowOfficialTitleStub &&
      normT.length >= 8 &&
      normD.length <= normT.length + 14 &&
      normD.startsWith(normT.slice(0, 12))
    ) {
      return;
    }
    const pubIso = cand.publishedAt ?? toIsoPublishedAt(cand.pubDate);
    if (pubIso && !isArticleFreshForCadence(pubIso, "monthly")) return;
    if (!isCreRelevantArticle({ title: cand.title, summary: trimmedDesc, topic: cand.defaultTopic, url: cand.link })) {
      return;
    }

    // 동일 사건 중복 보도 병합: coverageCount와 clusterSources를 누적하고 본문이 더 충실한 기사를 대표로 유지
    const candSources: ClusterSourceEntry[] =
      cand.clusterSources && cand.clusterSources.length > 0
        ? cand.clusterSources
        : [{ source: cand.feedSource, url: cand.link, publishedAt: pubIso ?? null }];
    const existingIdx = rawItems.findIndex((prev) => areArticlesSameEvent(prev.title, cand.title));
    if (existingIdx >= 0) {
      const prev = rawItems[existingIdx];
      const mergedSources: ClusterSourceEntry[] = [...(prev.clusterSources ?? [{ source: prev.feedSource, url: prev.link, publishedAt: prev.publishedAt ?? null }])];
      for (const cs of candSources) {
        if (!mergedSources.some((s) => s.url === cs.url)) {
          mergedSources.push(cs);
        }
      }
      const nextCoverage = Math.max((prev.coverageCount ?? 1) + 1, mergedSources.length);
      const candRich = trimmedDesc.length > (prev.description?.length ?? 0) + 25;
      rawItems[existingIdx] = candRich
        ? {
            ...cand,
            naverLink: cand.naverLink ?? prev.naverLink,
            queryRegionHint: cand.queryRegionHint ?? prev.queryRegionHint,
            publishedAt: pubIso ?? prev.publishedAt,
            coverageCount: nextCoverage,
            clusterSources: mergedSources,
          }
        : {
            ...prev,
            naverLink: prev.naverLink ?? cand.naverLink,
            queryRegionHint: prev.queryRegionHint ?? cand.queryRegionHint,
            coverageCount: nextCoverage,
            clusterSources: mergedSources,
          };
      seenUrls.add(cand.link);
      return;
    }

    seenUrls.add(cand.link);
    rawItems.push({
      ...cand,
      publishedAt: pubIso,
      coverageCount: Math.max(cand.coverageCount ?? 1, candSources.length),
      clusterSources: candSources,
    });
  };

  // Phase 1-A: 실측 검증된 경제지 13종 + 정부·지자체 1차 공식 RSS 2종
  // - 일반 종합 피드는 앞 5건 절단 대신 최대 50건을 전수 스캔해 CRE/5채널 고신호 기사만 추출
  const allRssFeeds = [...OFFICIAL_PUBLIC_RSS_FEEDS, ...MULTI_CHANNEL_RSS_FEEDS];
  await Promise.allSettled(
    allRssFeeds.map(async (feed) => {
      try {
        const res = await fetch(feed.url, {
          headers: { "User-Agent": "CREDealCard-Bot/1.0" },
          signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) return;
        const xml = await res.text();
        const items = parseRSSItems(xml, 50);
        let pickedForFeed = 0;
        const isGoogleWrappedOfficial =
          Boolean(feed.isOfficialPublic) && feed.url.includes("news.google.com/rss/");
        for (const item of items) {
          if (pickedForFeed >= 5) break;
          // Google News 경유 중앙부처 공식 피드(`site:korea.kr`, `site:bok.or.kr`)는 제목 끝 `- 기관명`·`| 브레드크럼` 제거 및 공식 도메인·한국어 검증
          const rawTitleParts = isGoogleWrappedOfficial ? item.title.split(/\s+-\s+/) : [item.title];
          const strippedDashTitle =
            isGoogleWrappedOfficial && rawTitleParts.length > 1
              ? rawTitleParts.slice(0, -1).join(" - ").trim()
              : item.title;
          const cleanTitle = isGoogleWrappedOfficial
            ? strippedDashTitle.split(/\s*\|\s*/)[0].replace(/\s*-\s*(?:영상|카드뉴스|포토)$/, "").trim()
            : strippedDashTitle;
          if (isGoogleWrappedOfficial && (cleanTitle.length < 6 || !/[가-힣]/.test(cleanTitle))) {
            continue;
          }
          const officialDomainOk =
            !isGoogleWrappedOfficial ||
            /(?:\.go\.kr|bok\.or\.kr|reb\.or\.kr|korea\.kr|nabo\.go\.kr|scourt\.go\.kr)(?:\/|$)/i.test(
              item.sourceUrl || item.link,
            );
          if (!officialDomainOk) continue;

          const effectiveDesc = isGoogleWrappedOfficial || feed.isOfficialPublic
            ? await resolveOfficialNoticeDescription(item, feed.name, cleanTitle, isGoogleWrappedOfficial)
            : item.description;

          if (!effectiveDesc || effectiveDesc.trim().length < 28) {
            continue;
          }
          if (!hasStrongCreOrChannelSignal({ title: cleanTitle, summary: effectiveDesc })) {
            continue;
          }
          const beforeLen = rawItems.length;
          pushCandidate({
            ...item,
            title: cleanTitle,
            description: effectiveDesc,
            feedSource: normalizePublisherSource({
              source: feed.name,
              url: item.sourceUrl || item.link,
              title: cleanTitle,
              summary: effectiveDesc,
            }),
            defaultTopic: feed.defaultTopic,
            defaultChannel: feed.channel,
            topicPrior: feed.baseScore,
            allowOfficialTitleStub: false,
          });
          if (rawItems.length > beforeLen) pickedForFeed += 1;
        }
      } catch (err) {
        log.warn(`[crawlCreNews] Feed ${feed.name} failed:`, err);
      }
    }),
  );

  // Phase 1-B: Google News 한국어 정밀 RSS (공공·리서치 + 5대 채널 최대 4쿼리 + 권역 특화 + 72시간 고속 트랙)
  const googleTargets: Array<{
    query: string;
    channel: SpecificNewsChannelId;
    topic: string;
    score: number;
    fallbackSource: string;
    windowDays?: number;
  }> = [
    ...OFFICIAL_GOV_GOOGLE_QUERIES.map((q) => ({
      query: q.query,
      channel: q.channel,
      topic: q.topic,
      score: q.score,
      fallbackSource: q.label,
      windowDays: 21,
    })),
    ...(Object.keys(CHANNEL_SEARCH_QUERIES) as SpecificNewsChannelId[]).flatMap((ch) =>
      CHANNEL_SEARCH_QUERIES[ch].slice(0, 4).map((q) => ({
        query: q.query,
        channel: ch,
        topic: q.topic,
        score: q.score,
        fallbackSource: "구글뉴스",
        windowDays: 21,
      })),
    ),
    ...STANDARD_REGION_SPECS.slice(0, 7).map((spec) => ({
      query: spec.newsSearchQuery,
      channel: (spec.key === "seongsu" || spec.key === "mapo_yongsan" ? "commercial_trend" : "real_estate") as SpecificNewsChannelId,
      topic: spec.key === "seongsu" || spec.key === "mapo_yongsan" ? "commercial_trend" : "transaction",
      score: 9,
      fallbackSource: `${spec.label} 시황`,
      windowDays: 21,
    })),
    // 72시간 일간 신선 트랙 (`when:3d`) — 당일~3일 내 빌딩 매각·심의·세제·상권 기사가 21일 검색에 밀리지 않도록 병행
    ...OFFICIAL_GOV_GOOGLE_QUERIES.slice(0, 5).map((q) => ({
      query: q.query,
      channel: q.channel,
      topic: q.topic,
      score: Math.min(10, q.score + 1),
      fallbackSource: q.label,
      windowDays: 3,
    })),
    ...(["real_estate", "tax_wealth", "commercial_trend"] as const).flatMap((ch) =>
      CHANNEL_SEARCH_QUERIES[ch].slice(0, 2).map((q) => ({
        query: q.query,
        channel: ch,
        topic: q.topic,
        score: Math.min(10, q.score + 1),
        fallbackSource: "구글뉴스",
        windowDays: 3,
      })),
    ),
    ...STANDARD_REGION_SPECS.slice(0, 7).map((spec) => ({
      query: spec.newsSearchQuery,
      channel: "real_estate" as SpecificNewsChannelId,
      topic: "transaction",
      score: 10,
      fallbackSource: `${spec.label} 속보`,
      windowDays: 3,
    })),
  ];

  // Phase 1-B: Google News RSS는 불투명 protobuf URL(65자 스텁)만 반환하므로 네이버 OpenAPI 키가 없을 때만 비상 실행
  if (!process.env.NAVER_CLIENT_ID) {
    await Promise.allSettled(
      googleTargets.map(async (target) => {
      const items = await fetchGoogleNewsRssQuery(target.query, 4, target.windowDays ?? 21);
      for (const item of items) {
        const parts = item.title.split(/\s+-\s+/);
        // 저작권 방화벽: 구글뉴스 제목 끝 언론사 표기가 없을 때 정부·공공 쿼리 라벨을 그대로 source에 주입하면
        // 언론 기사가 `gov_notice_fact`로 오승격되므로, 실제 공공 도메인 URL이 아니면 중립 출처로 고정한다.
        const isGovQuery = OFFICIAL_GOV_GOOGLE_QUERIES.some((gq) => gq.label === target.fallbackSource);
        const domainCheckUrl = item.sourceUrl || item.link;
        const isOfficialDomainUrl = /(?:\.go\.kr|bok\.or\.kr|reb\.or\.kr|korea\.kr|nabo\.go\.kr|scourt\.go\.kr)(?:\/|$)/i.test(
          domainCheckUrl,
        );
        const safeFallbackSource =
          item.sourceName ||
          inferPublisherFromUrl(domainCheckUrl) ||
          (isGovQuery && !isOfficialDomainUrl ? "공공·정책 보도" : target.fallbackSource);
        const press = parts.length > 1 ? parts.pop()!.trim() : safeFallbackSource;
        const cleanTitle = parts.join(" - ").trim() || item.title;
        if (
          !isGovQuery &&
          !hasStrongCreOrChannelSignal({
            title: cleanTitle,
            summary: item.description || cleanTitle,
            topic: target.topic,
            url: item.link,
          })
        ) {
          continue;
        }
        const normalizedPress = normalizePublisherSource({
          source: press,
          url: domainCheckUrl,
          title: cleanTitle,
          summary: item.description,
        });
        pushCandidate({
          title: cleanTitle,
          link: item.link,
          description: item.description || cleanTitle,
          feedSource: normalizedPress,
          pubDate: item.pubDate,
          defaultTopic: target.topic,
          defaultChannel: target.channel,
          topicPrior: target.score,
        });
      }
    }),
    );
  }

  // Phase 2: BigKinds API (키 보유 시)
  if (BIGKINDS_ACCESS_KEY) {
    try {
      const bkNews = await fetchBigKindsNews();
      for (const item of bkNews) {
        pushCandidate({
          ...item,
          feedSource: item.provider || "BigKinds",
          topicPrior: 8,
        });
      }
    } catch (err) {
      log.warn("[crawlCreNews] BigKinds failed:", err);
    }
  }

  // Phase 3: 네이버 뉴스 (R6 90개 2어절 정밀 매트릭스 — 선별 후 원문 2,400자 일괄 직수집)
  try {
    const naverCandidates = await fetchNaverCRENewsRaw(10, { enrichBodies: false });
    for (const item of naverCandidates) {
      pushCandidate(item);
    }
  } catch (err) {
    log.warn("[crawlCreNews] Naver news failed:", err);
  }

  // ── LLM 배치 적합성 판단 (전 소스 통합 게이트) ───────────────────────────────
  const scoredItems = await scoreNewsBatch(rawItems);

  // ── R6 5대 채널 × 8대 권역 균형 상위 160건 선별 + 동일 사건·경쟁사 PR 배제 ──────
  const topItems = selectBalancedTopNews(scoredItems, 160);

  // ── V-CR-01 / V-CR-02: 공공누리 제1유형(KOGL-1)만 본문 직수집 허용, 민간 언론 기사는 content = null 무보관 ──
  const newsMap = new Map<string, { full: Record<string, unknown>; base: Record<string, unknown> }>();
  const SUMMARIZE_CONCURRENCY = 8;
  for (let i = 0; i < topItems.length; i += SUMMARIZE_CONCURRENCY) {
    const batch = topItems.slice(i, i + SUMMARIZE_CONCURRENCY);
    const enrichedBatch = await Promise.all(
      batch.map(async (item) => {
        if (!item.link) return null;
        const publishedAt = item.publishedAt ?? null;
        const title = item.feedSource === "BigKinds" ? `[BigKinds] ${item.title}` : item.title;
        const allowOfficialFullBody = isAllowedFullBodyFetchUrl(item.link);
        const extractedFullBody = allowOfficialFullBody
          ? item.fullBody && item.fullBody.length >= 450
            ? item.fullBody
            : await extractFullArticleBodyFromUrls([item.link], {
                timeoutMs: 4500,
                maxChars: 2400,
                minSatisfiedChars: 450,
              })
          : "";
        const workingText = (
          allowOfficialFullBody && extractedFullBody.length > item.description.length
            ? extractedFullBody
            : item.description
        ).slice(0, 2500);
        if (!isCreRelevantArticle({ title, summary: workingText, topic: item.topic, url: item.link })) {
          return null;
        }
        const canonicalSource = normalizePublisherSource({
          source: item.feedSource,
          url: item.link,
          title,
          summary: workingText.slice(0, 300),
        });
        const preFactCard = evaluateArticleFactCard({
          title,
          summary: item.description,
          content: allowOfficialFullBody ? workingText : undefined,
          source: canonicalSource,
          url: item.link,
          topic: item.topic,
          channel: item.channel,
          publishedAt,
        });
        if (preFactCard.licenseKind === "kogl_type4_restricted" || preFactCard.isCompetitorPr) {
          return null;
        }
        const isOfficialNotice =
          preFactCard.licenseKind === "gov_notice_fact" ||
          preFactCard.licenseKind === "public_stat_open";
        // 저작권 준법(V-CR-02): 공공 1차(KOGL-1)만 원문 저장·요약 허용, 민간 언론 기사는 content = null + 200자 이내 단문 메타만 단기 유지
        const summary =
          isOfficialNotice && item.score >= 7
            ? await enhancedSummarize(item.title, workingText.slice(0, 1800))
            : item.description.slice(0, 200);
        const persistedContent: string | null = isOfficialNotice ? workingText : null;
        const factCard = evaluateArticleFactCard({
          title,
          summary,
          content: persistedContent ?? undefined,
          source: canonicalSource,
          url: item.link,
          topic: item.topic,
          channel: item.channel,
          publishedAt,
        });
        const mergedFactAtoms =
          "mergedFactAtoms" in item && item.mergedFactAtoms
            ? {
                ...factCard.factAtoms,
                actor: factCard.factAtoms.actor ?? item.mergedFactAtoms.actor ?? null,
                legalStage: factCard.factAtoms.legalStage ?? item.mergedFactAtoms.legalStage ?? null,
                regionTokens: Array.from(
                  new Set([
                    ...(factCard.factAtoms.regionTokens ?? []),
                    ...(item.mergedFactAtoms.regionTokens ?? []),
                  ]),
                ).slice(0, 8),
                metrics: Array.from(
                  new Map(
                    [
                      ...(factCard.factAtoms.metrics ?? []),
                      ...(item.mergedFactAtoms.metrics ?? []),
                    ].map((m) => [`${m.raw}:${m.unit}`, m]),
                  ).values(),
                ).slice(0, 12),
                roleBindings: Array.from(
                  new Set([
                    ...(factCard.factAtoms.roleBindings ?? []),
                    ...(item.mergedFactAtoms.roleBindings ?? []),
                  ]),
                ).slice(0, 6),
                scopeNotes: Array.from(
                  new Set([
                    ...(factCard.factAtoms.scopeNotes ?? []),
                    ...(item.mergedFactAtoms.scopeNotes ?? []),
                  ]),
                ).slice(0, 6),
              }
            : factCard.factAtoms;
        const bodyDetectedRegions = detectRegions(`${title} ${workingText}`).filter((r) => r !== "all");
        const mergedRegions =
          bodyDetectedRegions.length > 0
            ? Array.from(new Set([...bodyDetectedRegions, ...factCard.regions].filter((r) => r !== "all")))
            : Array.from(new Set([...item.regions, ...factCard.regions].filter((r) => r !== "all")));
        const finalRegions = mergedRegions.length > 0 ? mergedRegions : ["all"];
        const clusterSources: ClusterSourceEntry[] = (
          item.clusterSources && item.clusterSources.length > 0
            ? item.clusterSources
            : [{ source: canonicalSource, url: item.link, publishedAt }]
        ).map((s) => ({
          ...s,
          source: normalizePublisherSource({ source: s.source, url: s.url, title }),
          licenseKind: s.licenseKind ?? factCard.licenseKind,
        }));
        const distinctPublisherCount = new Set(clusterSources.map((s) => s.source)).size;
        const base = {
          url: item.link,
          title,
          source: canonicalSource,
          summary,
          content: persistedContent,
          sentiment: item.sentiment,
          importance_score: item.score,
          regions: finalRegions,
          topic: item.topic,
          published_at: publishedAt,
        };
        const full = {
          ...base,
          is_truncated_title: factCard.isTruncatedTitle,
          event_cluster_id: factCard.eventClusterId,
          coverage_count: Math.max(item.coverageCount ?? 1, distinctPublisherCount, clusterSources.length),
          source_tier: factCard.sourceTier,
          completeness_score: factCard.completenessScore,
          channel: factCard.channel,
          fact_card: factCard,
          license_kind: factCard.licenseKind,
          fact_atoms: mergedFactAtoms,
          cluster_sources: clusterSources,
          is_competitor_pr: factCard.isCompetitorPr,
        };
        return { url: item.link, full, base };
      }),
    );
    for (const row of enrichedBatch) {
      if (row) newsMap.set(row.url, { full: row.full, base: row.base });
    }
  }

  const newsEntries = Array.from(newsMap.values());
  if (newsEntries.length > 0) {
    const fullRows = newsEntries.map((e) => e.full);
    const fullRes = await supabase
      .from("external_news")
      .upsert(fullRows, { onConflict: "url" })
      .select();

    if (!fullRes.error && fullRes.data) {
      results.push(...fullRes.data);
    } else if (isMissingNewNewsColError(fullRes.error)) {
      const baseRows = newsEntries.map((e) => e.base);
      const baseRes = await supabase
        .from("external_news")
        .upsert(baseRows, { onConflict: "url" })
        .select();
      if (!baseRes.error && baseRes.data) {
        results.push(...baseRes.data);
      } else if (baseRes.error) {
        log.warn("[crawlCreNews] Base fallback upsert failed:", baseRes.error);
      }
    } else if (fullRes.error) {
      log.warn("[crawlCreNews] Bulk upsert failed:", fullRes.error);
    }
  }

  if (results.length === 0) {
    log.warn("[crawlCreNews] All news sources returned empty — no dummy fallback");
  }

  // R6.2 SSoT 위생 동기화 + V-CR-02 저작권 단기 휘발(14일 경과 민간 스니펫 비움)
  await purgeIneligibleRecentExternalNews(supabase);
  await purgeExpiredPublisherSnippets(supabase, 14);

  return results;
}

/**
 * V-CR-02 저작권 DB 무보관 위생 루틴:
 * - 민간 기사(`publisher_link_only`)에 혹시 남아 있는 `content`를 즉시 `NULL`로 비운다.
 * - `retentionDays`(기본 14일)가 지난 민간 기사의 `summary` 스니펫도 `NULL`로 휘발시켜
 *   서지 링크 메타(`title`, `source`, `url`, `published_at`)와 비저작성 `fact_atoms`만 남긴다.
 */
export async function purgeExpiredPublisherSnippets(
  supabase: SupabaseClient,
  retentionDays = 14,
): Promise<number> {
  try {
    const cutoffIso = new Date(Date.now() - Math.max(7, retentionDays) * 86_400_000).toISOString();
    const clearContentRes = await supabase
      .from("external_news")
      .update({ content: null })
      .eq("license_kind", "publisher_link_only")
      .not("content", "is", null);
    if (clearContentRes.error && !isMissingNewNewsColError(clearContentRes.error)) {
      log.warn("[purgeExpiredPublisherSnippets] content clear failed:", clearContentRes.error);
    }

    const expireSummaryRes = await supabase
      .from("external_news")
      .update({ summary: null, content: null })
      .eq("license_kind", "publisher_link_only")
      .lt("published_at", cutoffIso)
      .not("summary", "is", null)
      .select("id");
    if (expireSummaryRes.error) {
      if (!isMissingNewNewsColError(expireSummaryRes.error)) {
        log.warn("[purgeExpiredPublisherSnippets] summary TTL clear failed:", expireSummaryRes.error);
      }
      return 0;
    }
    return expireSummaryRes.data?.length ?? 0;
  } catch (err) {
    log.warn("[purgeExpiredPublisherSnippets] unexpected error:", err);
    return 0;
  }
}

export async function purgeIneligibleRecentExternalNews(
  supabase: SupabaseClient,
  limit = 100,
): Promise<number> {
  try {
    const { data, error } = await supabase
      .from("external_news")
      .select("id, title, summary, content, topic, url")
      .order("published_at", { ascending: false })
      .limit(limit);
    if (error || !data || data.length === 0) return 0;
    const badIds = data
      .filter(
        (r) =>
          r.id &&
          !isCreRelevantArticle({
            title: r.title,
            summary: r.summary || r.content,
            topic: r.topic,
            url: r.url,
          }),
      )
      .map((r) => r.id);
    if (badIds.length === 0) return 0;
    const delRes = await supabase.from("external_news").delete().in("id", badIds);
    if (delRes.error) {
      log.warn("[purgeIneligibleRecentExternalNews] delete failed:", delRes.error);
      return 0;
    }
    return badIds.length;
  } catch (err) {
    log.warn("[purgeIneligibleRecentExternalNews] unexpected error:", err);
    return 0;
  }
}

export const CRE_RESEARCH_REPORT_RE =
  /오피스|빌딩|상업용|리포트|보고서|공실률|거래량|거래액|임대료|상권|물류|리테일|매매|투자\s*시장|수익률|캡레이트|Cap\s*Rate/i;

const RESEARCH_REPORT_TARGETS: ReadonlyArray<{ institution: string; query: string }> = [
  { institution: "CBRE Korea", query: "CBRE 오피스 리포트" },
  { institution: "Cushman & Wakefield", query: "쿠시먼 상업용 부동산 리포트" },
  { institution: "JLL Korea", query: "JLL 코리아 서울 오피스 시장" },
  { institution: "Savills Korea", query: "세빌스 코리아 오피스 리포트" },
  { institution: "부동산플래닛", query: "부동산플래닛 상업업무용 빌딩 거래" },
  { institution: "알스퀘어", query: "알스퀘어 서울 오피스 공실률" },
];

// ─── E3: 리서치 리포트 — 6대 글로벌·국내 CRE 리서치 (네이버 API + Google News RSS 병행 + 42P10 안전 적재) ──
export async function ingestGlobalReports(supabase: SupabaseClient): Promise<any[]> {
  const NAVER_ID = process.env.NAVER_CLIENT_ID || "";
  const NAVER_SECRET = process.env.NAVER_CLIENT_SECRET || "";
  const results: any[] = [];
  const reportsMap = new Map<
    string,
    { institution: string; title: string; url: string; summary: string; published_date: string }
  >();

  const considerCandidate = async (params: {
    institution: string;
    title: string;
    desc: string;
    reportUrl: string;
    rawPubDate?: string;
  }) => {
    const title = cleanNewsText(params.title);
    const desc = cleanNewsText(params.desc).slice(0, 300);
    const reportUrl = params.reportUrl.trim();
    const pubDate = params.rawPubDate ? new Date(params.rawPubDate) : null;
    if (!title || !safeHttpUrl(reportUrl) || !pubDate || Number.isNaN(pubDate.getTime())) return;
    if (reportsMap.has(reportUrl)) return;
    if (!isCleanCreResearchReport({ title, summary: desc })) return;
    if (!isCreRelevantArticle({ title, summary: desc })) return;
    if (!CRE_RESEARCH_REPORT_RE.test(`${title} ${desc}`)) return;
    for (const existing of reportsMap.values()) {
      if (areArticlesSameEvent(existing.title, title)) return;
    }

    let summary = desc.slice(0, 150) || title;
    try {
      const aiRes = await callLLM(
        {
          systemPrompt:
            "부동산 리포트 뉴스를 1줄(50자 이내)로 요약. 제목·내용에 있는 수치만 사용하고, 없는 수치는 만들지 마세요.",
          userPrompt: `${title}: ${desc}`,
          model: getModel("luna"),
          temperature: 0.2,
          maxTokens: 80,
        },
        { allowMock: false },
      );
      summary = cleanNewsText(aiRes.content) || summary;
    } catch {
      /* 원문 발췌 사용 */
    }

    reportsMap.set(reportUrl, {
      institution: params.institution,
      title,
      url: reportUrl,
      summary,
      published_date: toKstDate(pubDate),
    });
  };

  for (const target of RESEARCH_REPORT_TARGETS) {
    let foundForInstitution = 0;

    // 1) 네이버 뉴스 API 우선 조회 (키 보유 시)
    if (NAVER_ID && NAVER_SECRET) {
      try {
        const url = new URL("https://openapi.naver.com/v1/search/news.json");
        url.searchParams.set("query", target.query);
        url.searchParams.set("display", "4");
        url.searchParams.set("sort", "date");
        const res = await fetch(url.toString(), {
          headers: { "X-Naver-Client-Id": NAVER_ID, "X-Naver-Client-Secret": NAVER_SECRET },
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const json = await res.json();
          for (const item of json.items || []) {
            if (foundForInstitution >= 2) break;
            const before = reportsMap.size;
            await considerCandidate({
              institution: target.institution,
              title: String(item.title || ""),
              desc: String(item.description || ""),
              reportUrl: String(item.link || item.originallink || ""),
              rawPubDate: item.pubDate,
            });
            if (reportsMap.size > before) foundForInstitution += 1;
          }
        }
        await new Promise((r) => setTimeout(r, 120));
      } catch (err) {
        log.warn(`[ingestGlobalReports] Naver "${target.query}" failed:`, err);
      }
    }

    // 2) Google News KR RSS 보충 (네이버 키 없거나 관련 리포트 부족 시)
    if (foundForInstitution < 2) {
      const gItems = await fetchGoogleNewsRssQuery(target.query, 4);
      for (const item of gItems) {
        if (foundForInstitution >= 2) break;
        const parts = item.title.split(/\s+-\s+/);
        if (parts.length > 1) parts.pop();
        const cleanTitle = parts.join(" - ").trim() || item.title;
        const before = reportsMap.size;
        await considerCandidate({
          institution: target.institution,
          title: cleanTitle,
          desc: item.description || cleanTitle,
          reportUrl: item.link,
          rawPubDate: item.pubDate,
        });
        if (reportsMap.size > before) foundForInstitution += 1;
      }
    }
  }

  const candidateReports = Array.from(reportsMap.values());
  if (candidateReports.length === 0) return results;

  // external_reports.url 은 초기 마이그레이션(00034)에 UNIQUE 제약이 없었으므로
  // 기존 URL 조회로 앱 레벨 중복 제거 후 insert 수행 (42P10 ON CONFLICT 실패 영구 해결)
  const candidateUrls = candidateReports.map((r) => r.url);
  const existingUrlSet = new Set<string>();
  try {
    const { data: existingRows } = await supabase
      .from("external_reports")
      .select("url")
      .in("url", candidateUrls);
    for (const row of existingRows || []) {
      if (typeof (row as { url?: unknown }).url === "string") {
        existingUrlSet.add((row as { url: string }).url);
      }
    }
  } catch (lookupErr) {
    log.warn("[ingestGlobalReports] Existing URL lookup failed, proceeding with insert:", lookupErr);
  }

  const newReports = candidateReports.filter((r) => !existingUrlSet.has(r.url));
  if (newReports.length > 0) {
    const { data, error } = await supabase
      .from("external_reports")
      .insert(newReports)
      .select();
    if (!error && data) {
      results.push(...data);
    } else if (error) {
      log.warn("[ingestGlobalReports] Bulk insert failed:", error);
    }
  }

  return results;
}

// ─── E4: 네이버 카페 감성 트래커 (실제 API) ───────────────────────────────────────
export async function trackSocialSentiment(supabase: SupabaseClient): Promise<any[]> {
  // trackNaverCommunity 가 내부적으로 API 유무 자동 분기 (키 없으면 [] — 더미 적재 없음)
  return trackNaverCommunity(supabase);
}

// ─── E5: 유튜브 CRE 채널 트래커 (실제 API) ────────────────────────────────────────
export async function trackYoutubeTrends(supabase: SupabaseClient): Promise<any[]> {
  return crawlYoutubeTrends(supabase);
}

// ─── E6: 경매·공매 — 네이버뉴스 경매 검색 + AI 구조화 ─────────────────────────────
export async function crawlAuctions(supabase: SupabaseClient): Promise<any[]> {
  const NAVER_ID = process.env.NAVER_CLIENT_ID || "";
  const NAVER_SECRET = process.env.NAVER_CLIENT_SECRET || "";
  if (!NAVER_ID || !NAVER_SECRET) {
    log.warn("[crawlAuctions] Naver API credentials missing");
    return [];
  }

  const keywords = [
    "빌딩 경매 낙찰가율",
    "상업용 부동산 경매 낙찰",
    "꼬마빌딩 경공매",
    "상가 경매 유찰률",
  ];
  const results: any[] = [];
  const auctionsMap = new Map<string, any>();

  for (const keyword of keywords) {
    try {
      const url = new URL("https://openapi.naver.com/v1/search/news.json");
      url.searchParams.set("query", keyword);
      url.searchParams.set("display", "3");
      url.searchParams.set("sort", "date");
      const res = await fetch(url.toString(), {
        headers: { "X-Naver-Client-Id": NAVER_ID, "X-Naver-Client-Secret": NAVER_SECRET },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const json = await res.json();

      for (const item of (json.items || []).slice(0, 2)) {
        const title = cleanNewsText(item.title);
        const desc = cleanNewsText(item.description).slice(0, 500);

        // AI로 경매 구조화 데이터 추출
        try {
          const aiRes = await callLLM({
            systemPrompt: `경매 뉴스에서 다음 JSON을 추출하세요. 원문에 없는 값은 반드시 null (추측·생성 금지):
{"case_number":"사건번호","court":"법원명","address":"소재지","appraised_value":감정가(원),"minimum_bid":최저가(원),"status":"진행상태","auction_date":"YYYY-MM-DD"}`,
            userPrompt: `${title}\n${desc}`,
            model: getModel("luna"),
            temperature: 0.1,
            maxTokens: 200,
          }, { allowMock: false });
          const jsonMatch = aiRes.content.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            // 입찰일(유효한 날짜)·사건번호·소재지·금액 근거가 모두 있어야 저장 (오늘 날짜 대체·0원 대체 금지)
            const hasDate = typeof parsed.auction_date === "string"
              && /^\d{4}-\d{2}-\d{2}$/.test(parsed.auction_date)
              && parseIssueDate(parsed.auction_date) !== null;
            const hasAmount = Number(parsed.appraised_value) > 0 || Number(parsed.minimum_bid) > 0;
            if (parsed.case_number && parsed.address && hasDate && hasAmount) {
              auctionsMap.set(parsed.case_number, {
                case_number: parsed.case_number,
                court: parsed.court || "미확인",
                address: parsed.address,
                appraised_value: Number(parsed.appraised_value) || 0,
                minimum_bid: Number(parsed.minimum_bid) || 0,
                status: parsed.status || "미확인",
                auction_date: parsed.auction_date,
              });
            }
          }
        } catch { /* AI 파싱 실패 시 스킵 */ }
      }
      await new Promise(r => setTimeout(r, 120));
    } catch (err) {
      log.warn(`[crawlAuctions] "${keyword}" failed:`, err);
    }
  }

  const auctionsToUpsert = Array.from(auctionsMap.values());
  if (auctionsToUpsert.length > 0) {
    const { data, error } = await supabase
      .from("auction_listings")
      .upsert(auctionsToUpsert, { onConflict: "case_number" })
      .select();
    if (!error && data) {
      results.push(...data);
    } else if (error) {
      log.warn("[crawlAuctions] Bulk upsert failed:", error);
    }
  }

  return results;
}

const POLLUTED_RENTAL_SOURCE_RE = /(?:\.\.\.|…|%|^\[|투표지|오늘의\s*신문|먼데이\s*시그널|삼성전자\s*반도체)/;

/**
 * `rental_market_data.source` 컬럼이 기사 헤드라인·무분모 `%`·말줄임표로 오염되는 것을 차단한다.
 * 유효한 언론사/기관명(28자 이하)만 정규화해 반환하고, 헤드라인이면 `null`을 반환한다.
 */
export function sanitizeRentalSourceLabel(raw: unknown): string | null {
  const cleaned = cleanNewsText(String(raw ?? "")).replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  if (cleaned.length > 28) return null;
  if (POLLUTED_RENTAL_SOURCE_RE.test(cleaned)) return null;
  const normalized = normalizePublisherSource({ source: cleaned, title: "", summary: "" }).trim();
  if (!normalized || normalized.length > 28 || POLLUTED_RENTAL_SOURCE_RE.test(normalized)) {
    return null;
  }
  return normalized;
}

// ─── E7: 임대시장 — 네이버뉴스 임대 시세 크롤링 + AI 구조화 ──────────────────────
export async function computeRentalMarketRates(supabase: SupabaseClient): Promise<any[]> {
  const NAVER_ID = process.env.NAVER_CLIENT_ID || "";
  const NAVER_SECRET = process.env.NAVER_CLIENT_SECRET || "";
  if (!NAVER_ID || !NAVER_SECRET) {
    log.warn("[computeRentalMarketRates] Naver API credentials missing");
    return [];
  }

  const regionKeywords = [
    { region: "gbd", keyword: "강남 오피스 공실률 임대료" },
    { region: "seongsu", keyword: "성수 상가 임대 시세 공실" },
    { region: "ybd", keyword: "여의도 오피스 공실률 임대" },
    { region: "gbd", keyword: "서울 오피스 임대시장 동향 2026" },
    { region: "seongsu", keyword: "성동구 근생 임대료 월세" },
  ];
  const results: any[] = [];
  const rentalsToInsert: any[] = [];

  for (const rk of regionKeywords) {
    try {
      const url = new URL("https://openapi.naver.com/v1/search/news.json");
      url.searchParams.set("query", rk.keyword);
      url.searchParams.set("display", "5");
      url.searchParams.set("sort", "date");
      const res = await fetch(url.toString(), {
        headers: { "X-Naver-Client-Id": NAVER_ID, "X-Naver-Client-Secret": NAVER_SECRET },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const json = await res.json();
      const articles = (json.items || [])
        .map((a: any) => ({
          title: cleanNewsText(a.title),
          description: cleanNewsText(a.description),
          link: String(a.originallink || a.link || ""),
        }))
        .filter((a: { title: string; description: string; link: string }) =>
          isCreRelevantArticle({ title: a.title, summary: a.description, url: a.link }),
        )
        .slice(0, 3);
      const articleTexts = articles
        .map((a: { title: string; description: string }) => `${a.title}: ${a.description}`)
        .join("\n");

      if (!articleTexts.trim()) continue;

      // AI로 임대 시세 구조화
      try {
        const aiRes = await callLLM({
          systemPrompt: `부동산 뉴스에서 임대시장 데이터를 추출하세요. JSON 배열로 출력:
[{"building_type":"office_prime 또는 retail","deposit_avg":보증금(원/평),"monthly_rent_avg":월세(원/평),"vacancy_rate":공실률(%),"source":"출처기관명"}]
원문에 명시된 수치만 사용하고 없는 값은 null. source에는 기사 제목·%·말줄임표(...)를 절대 넣지 말고 언론사 또는 공식 기관명(15자 이내)만 적으세요. 정보가 부족하면 빈 배열 []을 출력하세요.`,
          userPrompt: `권역: ${rk.region}\n\n뉴스:\n${articleTexts}`,
          model: getModel("luna"),
          temperature: 0.1,
          maxTokens: 300,
        }, { allowMock: false });
        const arrMatch = aiRes.content.match(/\[[\s\S]*\]/);
        if (arrMatch) {
          const parsed = JSON.parse(arrMatch[0]);
          for (const rental of parsed) {
            if (!rental.building_type) continue;
            const deposit = Number(rental.deposit_avg) || 0;
            const rent = Number(rental.monthly_rent_avg) || 0;
            const vacancy = Number(rental.vacancy_rate) || 0;
            // 수치 근거가 하나도 없는 행은 저장하지 않는다
            if (deposit <= 0 && rent <= 0 && vacancy <= 0) continue;
            const cleanSource = sanitizeRentalSourceLabel(rental.source);
            if (!cleanSource) {
              // 기사 헤드라인이 source에 들어온 오염 출력은 드롭한다
              if (rental.source && String(rental.source).trim().length > 0) continue;
            }
            rentalsToInsert.push({
              region: rk.region,
              building_type: rental.building_type,
              deposit_avg: deposit,
              monthly_rent_avg: rent,
              vacancy_rate: vacancy,
              source: cleanSource ?? "네이버뉴스",
            });
          }
        }
      } catch { /* AI 파싱 실패 */ }
      await new Promise(r => setTimeout(r, 120));
    } catch (err) {
      log.warn(`[computeRentalMarketRates] ${rk.region} failed:`, err);
    }
  }

  if (rentalsToInsert.length > 0) {
    const { data, error } = await supabase
      .from("rental_market_data")
      .insert(rentalsToInsert)
      .select();
    if (!error && data) {
      results.push(...data);
    } else if (error) {
      log.warn("[computeRentalMarketRates] Bulk insert failed:", error);
    }
  }

  return results;
}

// ─── 소스별 가용성 플래그 (M2-18, C-01) ──────────────────────────────────────────
// 생성기가 "데이터 없는 소스의 섹션"을 가짜 기본값 대신 생략할 수 있도록 실측 가용성을 반환한다.

export type SourceKey =
  | "news" | "transactions" | "auctions" | "reports"
  | "rental" | "commercial" | "sentiment" | "pulse";

export interface SourceAvailabilityEntry {
  available: boolean;
  count: number;
  /** 최신 데이터 날짜(YYYY-MM-DD 또는 ISO). 날짜 컬럼이 없거나 조회 실패 시 null */
  latest: string | null;
  /** 가용하지 않거나 확인에 실패한 이유 (no_rows | stale | query_error:<code>) */
  reason?: string;
}

export type SourceAvailability = Record<SourceKey, SourceAvailabilityEntry>;

interface SourceSpec {
  key: SourceKey;
  table: string;
  /** 최신성 판정에 쓰는 날짜 컬럼 (없으면 최신성 검사 생략) */
  dateCol?: string;
  /** 이 일수보다 오래되면 가용하지 않음 */
  maxAgeDays?: number;
  /** count 쿼리 필터 (today = KST 오늘) */
  filter?: (q: any, today: string) => any;
}

const SOURCE_SPECS: SourceSpec[] = [
  {
    key: "news", table: "external_news", dateCol: "created_at", maxAgeDays: 14,
    // 더미 뉴스(news.cre-dummy.kr)는 가용 데이터로 세지 않는다 (M2-05)
    filter: (q) => q.not("url", "like", "https://news.cre-dummy.kr/%"),
  },
  { key: "transactions", table: "external_transactions", dateCol: "transaction_date", maxAgeDays: 90 },
  // 경매는 입찰일이 오늘(KST) 이상인 건만 가용 (D2-27)
  { key: "auctions", table: "auction_listings", filter: (q, today) => q.gte("auction_date", today) },
  { key: "reports", table: "external_reports" },
  { key: "rental", table: "rental_trend_data" },
  { key: "commercial", table: "commercial_district" },
  { key: "sentiment", table: "social_sentiment", dateCol: "analysis_date", maxAgeDays: 14 },
  {
    key: "pulse", table: "cre_pulses", dateCol: "created_at", maxAgeDays: 21,
    filter: (q) => q.eq("status", "published"),
  },
];

/** 순수 판정 함수 (테스트 대상): 건수·최신일·허용 경과일 → 가용 여부. */
export function evaluateAvailability(
  count: number,
  latest: string | null,
  maxAgeDays: number | undefined,
  today: string,
): SourceAvailabilityEntry {
  if (count <= 0) return { available: false, count: 0, latest, reason: "no_rows" };
  if (maxAgeDays !== undefined && latest) {
    const cutoff = addDays(today, -maxAgeDays);
    if (latest.slice(0, 10) < cutoff) return { available: false, count, latest, reason: "stale" };
  }
  return { available: true, count, latest };
}

async function probeSource(
  supabase: SupabaseClient,
  spec: SourceSpec,
  today: string,
): Promise<SourceAvailabilityEntry> {
  let q: any = supabase.from(spec.table).select("*", { count: "exact", head: true });
  if (spec.filter) q = spec.filter(q, today);
  const { count, error } = await q;
  if (error) {
    log.warn(`[getSourceAvailability] ${spec.table} count failed:`, error);
    return { available: false, count: 0, latest: null, reason: `query_error:${error.code ?? error.message}` };
  }
  const n = count ?? 0;
  if (n <= 0 || !spec.dateCol) return evaluateAvailability(n, null, spec.maxAgeDays, today);

  let lq: any = supabase.from(spec.table).select(spec.dateCol).order(spec.dateCol, { ascending: false }).limit(1);
  const { data, error: latestErr } = await lq;
  if (latestErr) {
    log.warn(`[getSourceAvailability] ${spec.table} latest failed:`, latestErr);
    // 최신성을 확인할 수 없으면 가용으로 보지 않는다 (fail-closed)
    return { available: false, count: n, latest: null, reason: `query_error:${latestErr.code ?? latestErr.message}` };
  }
  const latest = (data?.[0] as Record<string, unknown> | undefined)?.[spec.dateCol] as string | undefined;
  return evaluateAvailability(n, latest ?? null, spec.maxAgeDays, today);
}

/**
 * 소스별 가용성. 생성기는 `available:false` 소스의 섹션을 생략해야 한다(가짜 기본값 금지).
 * 쿼리 실패는 `reason: 'query_error:*'` 로 드러나며 가용 아님으로 취급한다.
 */
export async function getSourceAvailability(
  supabase: SupabaseClient,
  now: Date = new Date(),
): Promise<SourceAvailability> {
  const today = toKstDate(now);
  const entries = await Promise.all(SOURCE_SPECS.map(async (spec) => [spec.key, await probeSource(supabase, spec, today)] as const));
  return Object.fromEntries(entries) as SourceAvailability;
}
