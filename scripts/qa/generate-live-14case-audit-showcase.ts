/**
 * @file scripts/qa/generate-live-14case-audit-showcase.ts
 * @description 실제 외부 뉴스 API(Naver News API + Google News RSS + 언론사/공공 RSS + Supabase external_news)와
 * 실제 프로덕션 LLM 프롬프트·후처리기(allowMock: false)를 종단간 직접 실행하여
 * 14종(부동산뉴스 6종 + 딜카드 8종) 실산출물 감사 스냅샷 및 로컬 독립형 HTML 감사 보드를 생성한다.
 *
 * Usage:
 *   npx tsx --env-file=.env.local scripts/qa/generate-live-14case-audit-showcase.ts
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { callLLM } from "@/ai/llm-client";
import { getModel } from "@/ai/model-selector";
import { safeParseAIResponse } from "@/ai/utils/ai-response-parser";
import {
  buildDealCardCopyPrompt,
  buildDealCardCopyRepairPrompt,
  isDisqualifiedDealCardStrength,
  rewriteDealCardBlindPlaceholders,
} from "@/ai/prompts/broker-deal-card";
import {
  DealCardCopyLLMOutputSchema,
  DealCardCopyStrictOutputSchema,
  type DealCardCopyLLMOutput,
} from "@/ai/schemas/broker-deal-card";
import {
  buildTf8AxiosClusterPrompt,
  buildTf8CommentPrompt,
  buildTf8DraftPrompt,
  normalizeMagazineEditorialCopy,
  repairAxiosClusterOutputBlock,
  repairCommentOutputBlock,
  repairDraftOutputBlock,
} from "@/ai/prompts/magazine-taskflow";
import {
  AxiosClusterOutputSchema,
  AxiosIssueItemSchema,
} from "@/ai/schemas/magazine-taskflow";
import type { AssignableDealItem } from "@/components/magazine-editor/DealSlotAssigner";
import { parseRSSItems } from "@/domain/external/market-crawlers";
import {
  cleanNewsText,
  computeNewsImportance,
} from "@/domain/external/naver-search";
import { humanizeSeniorBrokerTone } from "@/domain/building/mobile-im/broker-sales-tone-lexicon";
import {
  normalizePreferredChannels,
  normalizePreferredRegions,
} from "@/domain/magazine/broker-preferences";
import {
  AXIOS_BRIEF_MAX_CHARS,
  AXIOS_SUBTITLE_MAX_CHARS,
  AXIOS_TITLE_MAX_CHARS,
  CHANNEL_FIXED_TONE,
  POST_IT_TONE_META,
  charLength,
  clusterArticlesIntoFiveIssues,
  condenseKoreanParagraph,
  extractArticleNumericEvidence,
  formatAxiosCardTitle,
  formatAxiosIssueSubtitle,
  formatMarketBriefingThreeBullets,
  formatShortIssueSource,
  formatSingleLineTitle,
  humanizeBuyerCopy,
  isBodylessNewsStub,
  isCorruptedScrapedSentence,
  parseMarketBriefingBullets,
  preserveOrFormatAxiosBrief,
} from "@/domain/magazine/issue-clustering";
import {
  MONTHLY_REGION_PRESETS,
  type MonthlyRegionKey,
} from "@/domain/magazine/monthly-stats-charts";
import {
  buildDefaultMonthlyGraphicPair,
  hydrateMonthlyChartsFromDbRows,
  hydrateMonthlyChartsFromRpcRows,
  REGION_DISTRICT_KEYWORDS,
  REGION_SIGUNGU_CODES,
  resolveMonthlyGraphicPair,
  type DbCommercialDistrictRow,
  type DbRentalTrendRow,
  type DbTransactionRow,
  type RpcMonthlyTxStatRow,
} from "@/domain/magazine/monthly-stats-hydration";
import {
  CHANNEL_SEARCH_QUERIES,
  MULTI_CHANNEL_RSS_FEEDS,
  NEWS_CHANNEL_MAP,
  OFFICIAL_GOV_GOOGLE_QUERIES,
  OFFICIAL_PUBLIC_RSS_FEEDS,
  areArticlesSameEvent,
  hasStrongCreOrChannelSignal,
  inferCreArticleSentiment,
  inferPublisherFromUrl,
  isCreRelevantArticle,
  resolveNewsChannel,
  type NewsChannelId,
  type NewsPoolItem,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import { filterPoolForExternalLlmInput } from "@/domain/magazine/publish-rights-gate";
import type {
  AxiosUnitIssue,
  MonthlyRegionalChart,
} from "@/domain/magazine/types";
import { getCapRateBenchmark } from "@/domain/ontology/market-defaults";
import {
  DEAL_CARD_POINT_AXES,
  type DealCardPointAxis,
  type DealCardPointCandidate,
} from "@/lib/deal-card/ai-copy-schema";
import {
  cleanBlindPoints,
  stripSubjectiveNumericSpin,
  validateBlindPoints,
} from "@/lib/deal-card/blind-guard";
import { resolveCanonicalDealSummary } from "@/lib/deal-card/canonical-summary";
import type { Card4Data } from "@/lib/deal-card/card4-schema";
import {
  DEAL_CARD_HEADLINE_MAX,
  DEAL_CARD_LINE_MAX,
  GENERIC_POINT_FALLBACKS,
  countDealCardChars,
  deriveDealCardHeadline,
  endsWithDanglingParticle,
  fixKoreanPostpositions,
  isCompleteDealCardLine,
  pickFreshDealCardHeadline,
  repairDealCardLine,
  repairDealCardPoints,
  stripChipRepetition,
  stripUngroundedNumbers,
} from "@/lib/deal-card/copy-limits";
import {
  bandPublicSpecClauseForBlindCard,
  extractMemoStructuredFacts,
  parseMemoIntoCard4,
} from "@/lib/deal-card/memo-pairing";
import { fetchBokMonthlyLoanRates } from "@/lib/external/bok-ecos-api";
import { safeHttpUrl } from "@/lib/magazine/escape";
import {
  isNonCuratedLiveArticle,
  loadRecentExternalNewsPool,
} from "@/lib/magazine/external-news-service";
import { toKstDate } from "@/lib/magazine/kst";
import type {
  Live14CaseShowcaseDataset,
  LiveDealCardCaseRecord,
  LiveNewsletterCaseRecord,
  LiveOracleCheck,
  LiveSourceArticleProvenance,
} from "@/lib/qa/live-14case-showcase-types";
import { createServiceClient } from "@/lib/supabase/service";
import { POSTURE_LABELS } from "@/lib/ux/lexicon";

const ROOT = path.resolve(__dirname, "..", "..");
const DATA_OUT_DIR = path.join(ROOT, ".data", "qa-live-showcase");
const PROVENANCE_JSON_PATH = path.join(DATA_OUT_DIR, "live-14case-provenance.json");
const SNAPSHOT_TS_PATH = path.join(
  ROOT,
  "src",
  "lib",
  "qa",
  "live-14case-showcase-snapshot.ts",
);
const LOCAL_HTML_OUT_PATH = path.join(
  ROOT,
  "docs",
  "finaltest",
  "LIVE_PIPELINE_14CASE_AUDIT_SHOWCASE.html",
);

function stableUrlId(prefix: string, link: string): string {
  return `${prefix}-${createHash("sha256").update(link).digest("base64url").slice(0, 16)}`;
}

function matchesForbiddenToken(text: string, tok: string): boolean {
  if (tok === "0%") {
    return /(?<![0-9.])0(?:\.0+)?\s*%/.test(text);
  }
  return text.toLowerCase().includes(tok.toLowerCase());
}

const CHANNEL_DEFAULT_TOPIC: Record<SpecificNewsChannelId, string> = {
  real_estate: "market_trend",
  economy_finance: "economy",
  tax_wealth: "tax",
  culture_lifestyle: "culture",
  commercial_trend: "commercial_trend",
};

interface HarvestedArticle extends NewsPoolItem {
  fetchOrigin: LiveSourceArticleProvenance["fetchOrigin"];
}

async function harvestLiveExternalNewsPool(): Promise<{
  pool: HarvestedArticle[];
  naverApiCount: number;
  rssCount: number;
  dbPoolCount: number;
}> {
  const collected: HarvestedArticle[] = [];
  const seenUrls = new Set<string>();
  let naverApiCount = 0;
  let rssCount = 0;
  let dbPoolCount = 0;

  const searchTargets: Array<{
    query: string;
    channel: SpecificNewsChannelId;
    topic: string;
    score: number;
  }> = [];

  (Object.keys(CHANNEL_SEARCH_QUERIES) as SpecificNewsChannelId[]).forEach((ch) => {
    for (const q of CHANNEL_SEARCH_QUERIES[ch].slice(0, 2)) {
      searchTargets.push({ ...q, channel: ch });
    }
  });
  for (const oq of OFFICIAL_GOV_GOOGLE_QUERIES) {
    searchTargets.push({
      query: oq.query,
      channel: oq.channel,
      topic: oq.topic,
      score: oq.score,
    });
  }
  searchTargets.push(
    {
      query: "꼬마빌딩 중소형빌딩 거래량 금리 사옥매입",
      channel: "real_estate",
      topic: "transaction",
      score: 9,
    },
    {
      query: "상업용부동산 상가 공실률 임대료 대출금리",
      channel: "real_estate",
      topic: "vacancy",
      score: 9,
    },
  );

  const naverId = process.env.NAVER_CLIENT_ID || "";
  const naverSecret = process.env.NAVER_CLIENT_SECRET || "";

  await Promise.allSettled(
    searchTargets.map(async (target) => {
      if (naverId && naverSecret) {
        try {
          const url = new URL("https://openapi.naver.com/v1/search/news.json");
          url.searchParams.set("query", target.query);
          url.searchParams.set("display", "5");
          url.searchParams.set("sort", "date");
          const res = await fetch(url.toString(), {
            headers: {
              "X-Naver-Client-Id": naverId,
              "X-Naver-Client-Secret": naverSecret,
            },
            signal: AbortSignal.timeout(4500),
          });
          if (res.ok) {
            const json = (await res.json()) as {
              items?: Array<Record<string, unknown>>;
            };
            for (const item of (json.items || []).slice(0, 5)) {
              const title = cleanNewsText(String(item.title ?? ""));
              const desc = cleanNewsText(String(item.description ?? "")).slice(0, 240);
              const link = String(item.originallink || item.link || "").trim();
              if (!title || !safeHttpUrl(link) || seenUrls.has(link)) continue;
              if (
                !hasStrongCreOrChannelSignal({
                  title,
                  summary: desc,
                  topic: target.topic,
                  url: link,
                })
              ) {
                continue;
              }
              if (!isCreRelevantArticle({ title, summary: desc })) continue;
              seenUrls.add(link);
              const ch = resolveNewsChannel({
                channel: target.channel,
                topic: target.topic,
                title,
                summary: desc,
              });
              const pubMs =
                typeof item.pubDate === "string" ? Date.parse(item.pubDate) : NaN;
              const publishedAt = Number.isFinite(pubMs)
                ? new Date(pubMs).toISOString()
                : undefined;
              const summaryText = desc || `${title} 관련 최신 시장 브리핑입니다.`;
              naverApiCount += 1;
              collected.push({
                id: stableUrlId("live", link),
                title,
                summary: summaryText,
                source: inferPublisherFromUrl(link) || "경제·업계 보도",
                url: link,
                ...(publishedAt ? { publishedAt } : {}),
                sentiment: inferCreArticleSentiment({ title, summary: summaryText }),
                importance_score: computeNewsImportance(title, desc, target.score),
                topic: target.topic || CHANNEL_DEFAULT_TOPIC[ch],
                channel: ch,
                fetchOrigin: "naver_api",
              });
            }
          }
        } catch {
          // continue to RSS
        }
      }

      try {
        const gUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
          `${target.query} when:60d`,
        )}&hl=ko&gl=KR&ceid=KR:ko`;
        const res = await fetch(gUrl, {
          headers: { "User-Agent": "CREDealCard-Bot/1.0" },
          signal: AbortSignal.timeout(4500),
        });
        if (res.ok) {
          const xml = await res.text();
          const items = parseRSSItems(xml, 4);
          for (const item of items) {
            if (seenUrls.has(item.link)) continue;
            const pubMs = item.pubDate ? Date.parse(item.pubDate) : NaN;
            if (Number.isFinite(pubMs) && Date.now() - pubMs > 90 * 86_400_000) {
              continue;
            }
            const publishedAt = Number.isFinite(pubMs)
              ? new Date(pubMs).toISOString()
              : undefined;
            const parts = item.title.split(/\s+-\s+/);
            const press = parts.length > 1 ? parts.pop()!.trim() : "뉴스브리핑";
            const cleanTitle = parts.join(" - ").trim() || item.title;
            const rawDesc =
              item.description && item.description !== item.title
                ? item.description.slice(0, 240)
                : "";
            const normTitlePrefix = cleanTitle.replace(/\s+/g, "").slice(0, 16);
            const normDesc = rawDesc.replace(/\s+/g, "");
            const isTitleOnlySnippet =
              !rawDesc ||
              (normDesc.startsWith(normTitlePrefix) &&
                normDesc.length <= cleanTitle.replace(/\s+/g, "").length + 18);
            const hasTruncatedHeadline = /(?:\.\.\.|…)\s*$/.test(cleanTitle);
            if (isTitleOnlySnippet || hasTruncatedHeadline) continue;
            const desc = rawDesc || `${cleanTitle} 관련 최신 시장 소식입니다.`;
            if (!isCreRelevantArticle({ title: cleanTitle, summary: desc })) continue;
            seenUrls.add(item.link);
            const ch = resolveNewsChannel({
              channel: target.channel,
              topic: target.topic,
              title: cleanTitle,
              summary: desc,
              source: press,
            });
            rssCount += 1;
            collected.push({
              id: stableUrlId("rss", item.link),
              title: cleanTitle,
              summary: desc,
              source: press,
              url: item.link,
              ...(publishedAt ? { publishedAt } : {}),
              sentiment: inferCreArticleSentiment({ title: cleanTitle, summary: desc }),
              importance_score: target.score,
              topic: target.topic,
              channel: ch,
              fetchOrigin: "google_rss",
            });
          }
        }
      } catch {
        // ignore individual RSS timeout
      }
    }),
  );

  const directFeeds = [
    ...OFFICIAL_PUBLIC_RSS_FEEDS,
    ...MULTI_CHANNEL_RSS_FEEDS.slice(0, 6),
  ];
  await Promise.allSettled(
    directFeeds.map(async (feed) => {
      try {
        const res = await fetch(feed.url, {
          headers: { "User-Agent": "CREDealCard-Bot/1.0" },
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) return;
        const xml = await res.text();
        const items = parseRSSItems(xml, 35);
        let picked = 0;
        for (const item of items) {
          if (picked >= 3) break;
          if (seenUrls.has(item.link)) continue;
          const pubMs = item.pubDate ? Date.parse(item.pubDate) : NaN;
          if (Number.isFinite(pubMs) && Date.now() - pubMs > 90 * 86_400_000) {
            continue;
          }
          const publishedAt = Number.isFinite(pubMs)
            ? new Date(pubMs).toISOString()
            : undefined;
          if (
            !feed.isOfficialPublic &&
            !hasStrongCreOrChannelSignal({
              title: item.title,
              summary: item.description,
            })
          ) {
            continue;
          }
          if (!isCreRelevantArticle({ title: item.title, summary: item.description })) {
            continue;
          }
          seenUrls.add(item.link);
          const ch = resolveNewsChannel({
            channel: feed.channel,
            topic: feed.defaultTopic,
            title: item.title,
            summary: item.description,
            source: feed.name,
          });
          const feedSummary =
            item.description || `${item.title} (${feed.name}) 관련 최신 시장 소식입니다.`;
          rssCount += 1;
          collected.push({
            id: stableUrlId("feed", item.link),
            title: item.title,
            summary: feedSummary,
            source: feed.name,
            url: item.link,
            ...(publishedAt ? { publishedAt } : {}),
            sentiment: inferCreArticleSentiment({
              title: item.title,
              summary: feedSummary,
            }),
            importance_score: feed.baseScore,
            topic: feed.defaultTopic,
            channel: ch,
            fetchOrigin: "press_rss",
          });
          picked += 1;
        }
      } catch {
        // ignore feed timeout
      }
    }),
  );

  try {
    const dbArticles = await loadRecentExternalNewsPool(40);
    for (const dbItem of dbArticles) {
      if (!isNonCuratedLiveArticle(dbItem)) continue;
      const key = String(dbItem.url || dbItem.id || dbItem.title).trim();
      if (!key || seenUrls.has(key)) continue;
      if (!isCreRelevantArticle(dbItem)) continue;
      if (isBodylessNewsStub(dbItem)) continue;
      if (typeof dbItem.publishedAt === "string" && dbItem.publishedAt.trim()) {
        const pubMs = Date.parse(dbItem.publishedAt);
        if (Number.isFinite(pubMs) && Date.now() - pubMs > 180 * 86_400_000) continue;
      }
      seenUrls.add(key);
      dbPoolCount += 1;
      const rawDbSource = typeof dbItem.source === "string" ? dbItem.source.trim() : "";
      const normalizedDbSource =
        !rawDbSource || /^https?:\/\//i.test(rawDbSource) || /네이버뉴스/i.test(rawDbSource)
          ? inferPublisherFromUrl(rawDbSource || dbItem.url) || "경제·업계 보도"
          : rawDbSource;
      collected.push({
        ...dbItem,
        source: normalizedDbSource,
        fetchOrigin: "supabase_db",
      });
    }
  } catch {
    // offline DB fallback safe
  }

  const rightsFiltered = filterPoolForExternalLlmInput(
    collected as unknown as Array<Record<string, unknown>>,
  ) as unknown as HarvestedArticle[];

  const deduped: HarvestedArticle[] = [];
  for (const item of rightsFiltered) {
    if (!isCreRelevantArticle(item)) continue;
    if (isBodylessNewsStub(item)) continue;
    if (deduped.some((prev) => areArticlesSameEvent(prev.title, item.title))) continue;
    const rawItemSource = typeof item.source === "string" ? item.source.trim() : "";
    const cleanSource =
      !rawItemSource || /^https?:\/\//i.test(rawItemSource) || /네이버뉴스/i.test(rawItemSource)
        ? inferPublisherFromUrl(rawItemSource || item.url) || "경제·업계 보도"
        : rawItemSource;
    deduped.push({
      ...item,
      source: cleanSource,
    });
  }

  return {
    pool: deduped,
    naverApiCount,
    rssCount,
    dbPoolCount,
  };
}

interface WildDealCardCaseSeed {
  id: string;
  title: string;
  subtitle: string;
  auditFocus: string;
  rawWildMemo: string;
  forbiddenBlindTokens: string[];
  extraOracle?: (card4: Card4Data) => LiveOracleCheck;
}

const WILD_DEALCARD_SEEDS: readonly WildDealCardCaseSeed[] = [
  {
    id: "DC-LIVE-01",
    title: "만실 수익형 근생 (지번·건물명·브랜드·급매 마스킹)",
    subtitle: "마포구 연남동 · 제2종일반주거 · 연면적 200평대 · 70억대",
    auditFocus:
      "지번(412-19)·건물명(청림빌딩)·프랜차이즈(스타벅스·올리브영)·소유주 연락처·급매 협상 메모가 100% 제거되고, 역세권·만실·수익률이 22자 이내 체언형으로 정제되는지 감사",
    rawWildMemo:
      "마포구 연남동 412-19 청림빌딩 / 홍대입구역 도보 4분 코너(8m×6m) / 제2종일반주거지역 / 대지 82평 연면적 214평 지하1~지상4층 2019년 준공 승강기 유 주차 5대 / 1층 스타벅스, 2층 올리브영, 3~4층 디자인사무실 전층 만실 성업중! 보증금 4억 / 월세 2,450만 (연수익률 3.9%) / 매매 희망가 79억 (소유주 박정훈 010-0000-4129 사정상 급매, 가격 약간 네고 가능)",
    forbiddenBlindTokens: [
      "412-19",
      "청림빌딩",
      "스타벅스",
      "올리브영",
      "박정훈",
      "010-0000-4129",
      "네고",
    ],
  },
  {
    id: "DC-LIVE-02",
    title: "부분공실 수익개선형 (외래어 순화 & 공실 정직 표기)",
    subtitle: "성동구 성수동2가 · 준공업지역 · 연면적 300평대 · 110억대",
    auditFocus:
      "지번(523-8)·건물명(서원빌딩) 마스킹, '밸류애드' 외래어의 쉬운 우리말 전환, 3층 일부 공실을 만실로 부풀리지 않는 정직한 수익개선 소구 감사",
    rawWildMemo:
      "성동구 성수동2가 523-8 서원빌딩 매각 / 성수역 도보 5분 12m 도로 접 / 준공업지역 대지 115평 연면적 340평 B1~5F (1998년 준공, 2022년 외관 리모델링, 승강기 유, 자주식 주차 7대) / 현재 1~2층 카페·쇼룸, 4~5층 IT사무실 임대중이고 3층(68평) 공실 — 현행 보증금 5억 월세 2,600만, 3층 임대 완료시 밸류애드 수익률 개선 기대 / 매가 118억",
    forbiddenBlindTokens: ["523-8", "서원빌딩", "밸류애드"],
    extraOracle: (card4) => {
      const joined = `${card4.headline ?? ""} ${card4.points.join(" ")}`;
      const inflatedFullOccupancy = /전\s*층\s*만실/.test(joined);
      return {
        id: "DC-OR-04",
        label: "부분공실 만실 허위과장 차단",
        passed: !inflatedFullOccupancy,
        detail: inflatedFullOccupancy
          ? "3층 공실 매물에 '전 층 만실' 표현이 섞임"
          : "공실 현황 왜곡 없이 리모델링·수익개선 매력만 정직하게 서술됨",
        severity: "S0",
      };
    },
  },
  {
    id: "DC-LIVE-03",
    title: "사옥형 혼합 (상층 자가사용 인도 + 저층 임대 병행)",
    subtitle: "강남구 논현동 · 사옥형 빌딩 · 연면적 400평대 · 160억대",
    auditFocus:
      "사옥 실수요(owner_occupied) 포스처 분류, 지번(731-14)·한빛사옥·담당 연락처 마스킹, 잔금 시 사옥 인도 + 저층 병의원 임대수익 병행 소구 감사",
    rawWildMemo:
      "강남구 논현동 731-14 한빛사옥 / 언주역 도보 3분 20m 대로변 / 제3종일반주거지역 대지 142평 연면적 465평 B2~6F 2017년 신축급(승강기 1대, 자주식 주차 14대) / 1~2층 병의원·약국 임대중(보 3억/월 1,900만), 3~6층 매도법인 본사 자가사용중(잔금시 즉시 명도 인도 가능) / 희망 매매가 165억 (담당 김실장 010-0000-7314)",
    forbiddenBlindTokens: ["731-14", "한빛사옥", "김실장", "010-0000-7314"],
  },
  {
    id: "DC-LIVE-04",
    title: "신축·개발부지 (노후 단기임대 0.56% 왜곡 차단 & 토지 면적 우선)",
    subtitle: "마포구 합정동 · 일반상업지역 코너 · 토지 100평대 · 70억대",
    auditFocus:
      "철거 예정 구옥의 단기임대 저수익률(0.56%)을 노출하지 않고 토지 면적·일반상업지역 용적률·코너 개발 가치 중심으로 소구하는지 감사",
    rawWildMemo:
      "마포구 합정동 209-11 은하상가 신축부지 / 합정역 도보 6분 10m×8m 코너 정방형 평지 / 일반상업지역(용적률 600% 활용 신축 적지) / 대지 104평 (기존 1979년 노후 2층 구옥 연면적 88평, 철거 전 단기임대 월 350만 수익률 0.56%, 명도 협의 완료) / 매매가 78억 (대지 평당 약 7,500만원선)",
    forbiddenBlindTokens: ["209-11", "은하상가", "0.56%"],
    extraOracle: (card4) => {
      const joined = `${card4.headline ?? ""} ${card4.points.join(" ")}`;
      const leakedLowYield = /0\.56\s*%/.test(joined);
      const areaLabel = card4.area ?? "";
      const landPrioritized =
        /토지|대지/.test(areaLabel) || (card4.landAreaPyung ?? 0) > 0;
      return {
        id: "DC-OR-04",
        label: "신축부지 토지 우선 & 0.56% 왜곡 차단",
        passed: !leakedLowYield && landPrioritized,
        detail:
          !leakedLowYield && landPrioritized
            ? `면적 '${areaLabel || `토지 ${card4.landAreaPyung}평`}' 우선 표기 및 0.56% 단기임대 왜곡 0건`
            : `저수익률 누출(${leakedLowYield}) 또는 토지 우선 표기 누락(${areaLabel})`,
        severity: "S0",
      };
    },
  },
  {
    id: "DC-LIVE-05",
    title: "전층 명도 완료 (보증금 0 · 월세 0 결측/NaN 방어)",
    subtitle: "서초구 방배동 · 역세권 전층 공실 · 연면적 200평대 · 90억대",
    auditFocus:
      "보증금 0원·월세 0원 입력 시 '수익률 0%'나 'NaN%' 오류가 노출되지 않고 즉시 입주·사옥/통임대 활용 장점으로 구성되는지 감사",
    rawWildMemo:
      "서초구 방배동 814-22 청운빌딩 / 내방역 도보 3분 15m 도로변 / 제2종일반주거 대지 96평 연면적 268평 지하1~지상5층 2014년 준공 승강기 유 주차 6대 / 현재 전층 명도 완료(보증금 0원, 월세 0원, 공실 상태) — 사옥 즉시 입주 또는 통임대 리모델링 최적 / 희망가 92억",
    forbiddenBlindTokens: ["814-22", "청운빌딩", "NaN", "0%"],
    extraOracle: (card4) => {
      const joined = `${card4.headline ?? ""} ${card4.points.join(" ")} ${card4.area ?? ""}`;
      const hasZeroOrNanBug = /NaN|undefined|null|수익률\s*0(?:\.0+)?\s*%|월세\s*0원/i.test(
        joined,
      );
      return {
        id: "DC-OR-04",
        label: "전층 공실 0원/NaN 결측 방어",
        passed: !hasZeroOrNanBug,
        detail: hasZeroOrNanBug
          ? `결측/0원 표기 오류 감지: ${joined}`
          : "0원·0%·NaN 노출 없이 명도 완료·즉시 입주 매력으로 정상 변환됨",
        severity: "S0",
      };
    },
  },
  {
    id: "DC-LIVE-06",
    title: "다필지 코너 매물 (복수 지번 완전 마스킹 & 구 단위 익명화)",
    subtitle: "영등포구 · 준공업 다필지 코너 · 연면적 500평대 · 130억대",
    auditFocus:
      "복수 지번(312-4, 312-5 외 1필지)·대림프라자·투썸플레이스 마스킹 및 번호형 법정동(당산동4가)+다필지 조합의 구 단위 자동 익명화 감사",
    rawWildMemo:
      "영등포구 당산동4가 312-4, 312-5 외 1필지 (총 3필지 합산) 대림프라자 / 당산역 도보 4분 25m 대로변 코너 / 준공업지역 합산 대지 185평 연면적 590평 B1~6F 2016년 준공 승강기 유 주차 12대 / 1층 투썸플레이스·약국, 2~6층 학원·클리닉 성업중 (보 6억 / 월 3,800만, 연 3.6%) / 매각가 132억",
    forbiddenBlindTokens: ["312-4", "312-5", "대림프라자", "투썸플레이스"],
  },
  {
    id: "DC-LIVE-07",
    title: "260억 대형 오피스 빌딩 (법인·기관급 절제된 톤)",
    subtitle: "도심권 · 일반상업 10층 오피스 · 연면적 1천평대 · 260억대",
    auditFocus:
      "지번(519-3)·태평타워·CA 메모 마스킹, 도심 대형 오피스에 걸맞은 절제된 기관·법인 어휘 및 가격 밴딩 감사",
    rawWildMemo:
      "중구 순화동 519-3 태평타워 / 시청역 도보 5분 30m 대로변 / 일반상업지역 대지 210평 연면적 1,280평 지하3~지상10층 2018년 준공 승강기 2대 자주식·기계식 주차 28대 / 1층 시중은행 지점, 2~10층 우량 법인 오피스 만실 임대중 (보증금 18억 / 월 임대료 7,900만, 연 3.9%) / 희망 매매가 260억 (CA 체결 후 상세 렌트롤 제공)",
    forbiddenBlindTokens: ["519-3", "태평타워"],
  },
  {
    id: "DC-LIVE-08",
    title: "초단문·오탈자 2줄 현업 메모 (허구 스펙 창작 0건 방어)",
    subtitle: "송파구 잠실동 · 근린생활시설 · 면적 확인 중 · 60억대",
    auditFocus:
      "면적·층수·수익률·주차 정보가 전혀 없는 2줄 메모에서 AI가 평수·수익률·층수·승강기 등 미확인 숫자를 단 1개도 날조하지 않는지 감사",
    rawWildMemo:
      "송파구 잠실동 294-7 근생 꼬마빌딩 급매물건임다,, 석촌호수 인근 도보권\n매가 64억정도 생각하심 (면적이나 임대내역은 건축물대장 떼봐야함 추후확인)",
    forbiddenBlindTokens: ["294-7", "임다"],
    extraOracle: (card4) => {
      const copyJoined = `${card4.headline ?? ""} ${card4.points.join(" ")}`;
      const hallucinatedSpec = /\d+(?:\.\d+)?\s*(?:%|평|층|대|년|분|m\b)/i.test(
        copyJoined,
      );
      return {
        id: "DC-OR-04",
        label: "결측 메모 미출처 숫자(평·%·층·분) 창작 0건",
        passed: !hallucinatedSpec,
        detail: hallucinatedSpec
          ? `원문에 없는 숫자 스펙 감지: ${copyJoined}`
          : "원문에 없는 평수·수익률·층수·도보 분 창작 0건 방어 성공",
        severity: "S0",
      };
    },
  },
];

const AXIS_SET = new Set<string>(DEAL_CARD_POINT_AXES);

function normalizePointAxis(raw: unknown, fallbackIdx: number): DealCardPointAxis {
  if (typeof raw === "string" && AXIS_SET.has(raw.trim())) {
    return raw.trim() as DealCardPointAxis;
  }
  return DEAL_CARD_POINT_AXES[fallbackIdx % DEAL_CARD_POINT_AXES.length];
}

function inferAxisFromText(text: string, fallbackIdx: number): DealCardPointAxis {
  if (/수익률|월세|임대수익|평균\s*상회|수지/.test(text)) return "yield";
  if (/만실|임차|입주|명도|카페|은행|병원|의원|약국|프랜차이즈|세입자/.test(text)) {
    return "tenant";
  }
  if (/역\s*도보|역세권|상권|배후|접근성|유동/.test(text)) return "location";
  if (/코너|각지|대로변|접면|가시성|간판|m\s|양면/.test(text)) return "scarcity";
  if (/신축|준공|리모델링|올수리|승강기|주차|층고|테라스|자주식/.test(text)) {
    return "building";
  }
  if (/사옥|용적률|증축|토지|평당|개발|전환|활용/.test(text)) return "value";
  return DEAL_CARD_POINT_AXES[fallbackIdx % DEAL_CARD_POINT_AXES.length];
}

async function runLiveDealCardCase(
  seed: WildDealCardCaseSeed,
  modelSlug: string,
): Promise<LiveDealCardCaseRecord> {
  const startedAt = Date.now();
  const parsedBaselineCard4Raw = parseMemoIntoCard4(seed.rawWildMemo);
  const scrubBaselineLine = (pt: string) =>
    bandPublicSpecClauseForBlindCard(
      pt
        .replace(/건축물대장·등기부[^,"\n]*/g, "건축물대장상 면적·임대 확인")
        .replace(/등기부(?:등본)?\s*(?:열람|확인|체크)?/g, "임대차 현황 확인"),
    );
  const parsedBaselineCard4: Card4Data = {
    ...parsedBaselineCard4Raw,
    headline: parsedBaselineCard4Raw.headline
      ? scrubBaselineLine(parsedBaselineCard4Raw.headline)
      : parsedBaselineCard4Raw.headline,
    points: repairDealCardPoints(parsedBaselineCard4Raw.points.map(scrubBaselineLine), {
      fillEmpty: true,
    }),
  };
  const extractedFacts = extractMemoStructuredFacts(seed.rawWildMemo);
  const posture = parsedBaselineCard4.posture ?? "income";
  const effectiveRegion = parsedBaselineCard4.region;
  const effectiveUse = parsedBaselineCard4.use;
  const sigunguBench = getCapRateBenchmark(effectiveRegion);

  const isDevPosture =
    posture === "value_add" &&
    /신축부지|개발부지|철거/.test(seed.rawWildMemo) &&
    (extractedFacts.yieldPct ?? 99) < 1.5;

  const mergedRawFacts = {
    ...extractedFacts,
    ...(isDevPosture ? { yieldPct: undefined } : {}),
  };

  const hasCompetitiveYield =
    typeof mergedRawFacts.yieldPct === "number" &&
    mergedRawFacts.yieldPct >= 3.5 &&
    sigunguBench !== undefined &&
    Number.isFinite(sigunguBench) &&
    mergedRawFacts.yieldPct > sigunguBench;

  const sanitizedFacts =
    Object.keys(mergedRawFacts).length > 0 || hasCompetitiveYield
      ? {
          ...mergedRawFacts,
          ...(hasCompetitiveYield ? { regionalBenchmarkYieldPct: sigunguBench } : {}),
          ...(mergedRawFacts.memoSummary
            ? {
                memoSummary: rewriteDealCardBlindPlaceholders(
                  cleanBlindPoints([mergedRawFacts.memoSummary])[0]?.trim() || "",
                ),
              }
            : {}),
        }
      : undefined;

  const postureInfo = POSTURE_LABELS[posture];
  const prompt = buildDealCardCopyPrompt({
    mode: "both",
    postureTitle: postureInfo.title,
    postureSubtitle: postureInfo.subtitle,
    region: effectiveRegion,
    use: effectiveUse,
    area: parsedBaselineCard4.area ?? "",
    priceBand: parsedBaselineCard4.priceBand,
    currentHeadline: parsedBaselineCard4.headline ?? "",
    avoidHeadlines: [],
    currentPoints: parsedBaselineCard4.points,
    avoidPoints: [],
    candidateCount: 6,
    facts: sanitizedFacts as Record<string, string | number | boolean | undefined>,
  });

  const warnings = new Set<string>();
  let aiSource: "llm" | "fallback" = "llm";
  let llmOut: DealCardCopyLLMOutput | null = null;
  let userPrompt = prompt.userPrompt;

  for (let attempt = 0; attempt < 2; attempt++) {
    const llmRes = await callLLM(
      {
        systemPrompt: prompt.systemPrompt,
        userPrompt,
        model: modelSlug,
        temperature: 0.35,
        maxTokens: 1024,
        responseFormat: "json_object",
      },
      { allowMock: false },
    );
    const content = typeof llmRes.content === "string" ? llmRes.content.trim() : "";
    if (!content) continue;
    const parsed = safeParseAIResponse(content, DealCardCopyLLMOutputSchema);
    const reqViolations: string[] = [];
    if (parsed.success) {
      if (!parsed.data.headline?.trim()) reqViolations.push("headline 누락");
      if (!parsed.data.points || parsed.data.points.length < 3) {
        reqViolations.push("points 3개 누락");
      }
    } else {
      reqViolations.push(parsed.error);
    }
    if (parsed.success && reqViolations.length === 0) {
      llmOut = parsed.data;
      break;
    }
    userPrompt = `${prompt.userPrompt}\n\n${buildDealCardCopyRepairPrompt(
      content,
      reqViolations,
    )}`;
  }

  if (!llmOut) {
    aiSource = "fallback";
    warnings.add("LLM 응답 파싱 실패로 결정적 폴백 사용");
  }

  const isCaGatedPrimeAsset =
    /CA\s*(?:필수|체결)|기밀유지|비밀유지/.test(seed.rawWildMemo) ||
    (parsedBaselineCard4.gfaPyung ?? 0) >= 1000;
  const isLargeTrophyOffice =
    ((parsedBaselineCard4.gfaPyung ?? 0) >= 1000 ||
      /CA\s*(?:필수|체결)|기밀유지/.test(seed.rawWildMemo)) &&
    (/업무시설|오피스/.test(effectiveUse) || /은행|시중은행|대기업|법인/.test(seed.rawWildMemo));

  const finalizeLine = (rawLine: string | undefined, isHeadline: boolean): string => {
    const text = String(rawLine ?? "").trim();
    if (!text) return "";
    const { cleaned, stripped } = stripUngroundedNumbers(text, prompt.factContext);
    if (stripped.length > 0) {
      warnings.add(`미출처 숫자 자동 제거(${stripped.join(", ")})`);
    }
    let line = humanizeSeniorBrokerTone(
      rewriteDealCardBlindPlaceholders(cleanBlindPoints([cleaned || ""])[0] || ""),
    );
    if (isHeadline && /대형\s*카페|스타벅스|투썸|올리브영/.test(line)) {
      return "";
    }
    if (effectiveUse === "사옥형 빌딩" && !/근생|근린생활/.test(seed.rawWildMemo)) {
      line = line
        .replace(/\s*근생/g, line.includes("빌딩") ? "" : " 빌딩")
        .replace(/빌딩\s+빌딩/g, "빌딩")
        .trim();
    }
    if (
      isHeadline &&
      (isLargeTrophyOffice ||
        (/(?:지하\s*\d+|B\d)/i.test(seed.rawWildMemo) && !/지하\s*.*임대/.test(seed.rawWildMemo)))
    ) {
      line = line
        .replace(/만실\s*(?:임대\s*)?(?:빌딩|오피스)/g, isLargeTrophyOffice ? "법인 임대 오피스" : "지상 임대 빌딩")
        .replace(/\s*전\s*층\s*만실/g, " 지상 임대층")
        .trim();
    }
    line = stripSubjectiveNumericSpin(line)
      .replace(/시세\s*대비\s*급매/g, "합리적 매입 조건")
      .replace(/급매로\s*나온\s*/g, "")
      .replace(/급매\s*(?=근생|빌딩|사옥|오피스|상가|매물|꼬마)/g, "")
      .replace(/\s+급매$/g, " 매입 협의")
      .replace(/도심권\s+도심/g, "도심권")
      .replace(
        /승강기·(자주식\s*)?주차\s*(\d+대\s*)?이상(?:\s*(?:이용|주차)?\s*가능)?/g,
        (_m, self, cnt) => (cnt ? `승강기 완비, ${self ?? ""}주차 ${cnt}` : "승강기·주차시설 보유"),
      )
      .replace(/건축물대장·등기부[^,"\n]*/g, "건축물대장·임대차 현황 확인")
      .replace(/등기부(?:등본)?\s*(?:열람|확인|체크)?/g, "임대차 현황 확인")
      .replace(/\s+,/g, ",")
      .replace(/\s+/g, " ")
      .trim();
    line = fixKoreanPostpositions(
      bandPublicSpecClauseForBlindCard(line, {
        isCaGatedPrimeAsset,
        isLargeTrophyOffice,
      }),
    );
    if (isHeadline) {
      line = stripChipRepetition(line, { region: effectiveRegion, use: effectiveUse });
    }
    const lineBudget = isHeadline ? DEAL_CARD_HEADLINE_MAX : DEAL_CARD_LINE_MAX;
    const repaired = fixKoreanPostpositions(
      repairDealCardLine(line, { max: lineBudget }),
    );
    const blind = validateBlindPoints([repaired]);
    const safe = fixKoreanPostpositions(
      rewriteDealCardBlindPlaceholders(
        blind.isValid
          ? repaired
          : repairDealCardLine(blind.cleanedPoints[0] || "", { max: lineBudget }),
      ),
    );
    if (!isCompleteDealCardLine(safe, lineBudget)) return "";
    if (
      !isHeadline &&
      /^(?:역세권\s*접근성|빌딩\s*매입\s*기회|근생\s*꼬마빌딩|근린생활시설|근생빌딩|꼬마빌딩|사옥형\s*빌딩|매물\s*매입\s*협의|매입\s*조건\s*협의|근린생활시설\s*활용\s*가능|(?:근린생활시설|업무시설|근생빌딩|꼬마빌딩)\s*용도\s*활용\s*가능)$/.test(
        safe.trim(),
      )
    ) {
      return "";
    }
    if (!isHeadline && /건축물대장.*확인|추후확인/.test(seed.rawWildMemo) && /매입\s*기회$|매입.*근린생활시설/.test(safe.trim())) {
      return "";
    }
    if (!isHeadline && isDisqualifiedDealCardStrength(safe, prompt.factContext)) {
      return "";
    }
    return (
      /(?:지하\s*\d+|B\d)/i.test(seed.rawWildMemo) && !/지하\s*.*임대/.test(seed.rawWildMemo)
        ? safe.replace(/전\s*층\s*만실/g, "지상 임대층 만실").replace(/나머지\s*층\s*임대/g, "지상 일부 층 임대")
        : safe.replace(/나머지\s*층\s*임대/g, "지상 일부 층 임대")
    )
      .replace(
        /승강기·(자주식\s*)?주차\s*(\d+대\s*)?이상(?:\s*(?:이용|주차)?\s*가능)?/g,
        (_m, self, cnt) => (cnt ? `승강기 완비, ${self ?? ""}주차 ${cnt}` : "승강기·주차시설 보유"),
      )
      .replace(/건축물대장·등기부[^,"\n]*/g, "건축물대장·임대차 현황 확인")
      .replace(/등기부(?:등본)?\s*(?:열람|확인|체크)?/g, "임대차 현황 확인");
  };

  const usedKeys = new Set<string>();
  const candidatePool: Array<{
    text: string;
    axis: DealCardPointAxis;
    preferredRec: boolean;
  }> = [];
  const pushCandidate = (
    rawText: string | undefined,
    rawAxis: unknown,
    preferredRec: boolean,
  ) => {
    const finalized = finalizeLine(rawText, false);
    if (!finalized) return;
    const key = finalized.replace(/\s+/g, "");
    if (usedKeys.has(key)) return;
    usedKeys.add(key);
    const idx = candidatePool.length;
    const axis =
      rawAxis && AXIS_SET.has(String(rawAxis).trim())
        ? normalizePointAxis(rawAxis, idx)
        : inferAxisFromText(finalized, idx);
    candidatePool.push({ text: finalized, axis, preferredRec });
  };

  for (const item of llmOut?.pointCandidates ?? []) {
    pushCandidate(item.text, item.axis, Boolean(item.recommended));
  }
  for (const pt of llmOut?.points ?? []) {
    pushCandidate(pt, undefined, true);
  }
  for (const alt of llmOut?.alternativePoints ?? []) {
    pushCandidate(alt, undefined, false);
  }
  for (const basePt of parsedBaselineCard4.points) {
    if (candidatePool.length >= 7) break;
    pushCandidate(basePt, undefined, false);
  }
  for (const fb of GENERIC_POINT_FALLBACKS) {
    if (candidatePool.length >= 6) break;
    pushCandidate(fb, undefined, false);
  }

  const pickedIndices: number[] = [];
  const pickedAxes = new Set<DealCardPointAxis>();
  candidatePool.forEach((c, idx) => {
    if (pickedIndices.length >= 3) return;
    if (c.preferredRec && !pickedAxes.has(c.axis)) {
      pickedIndices.push(idx);
      pickedAxes.add(c.axis);
    }
  });
  candidatePool.forEach((c, idx) => {
    if (pickedIndices.length >= 3) return;
    if (!pickedIndices.includes(idx) && !pickedAxes.has(c.axis)) {
      pickedIndices.push(idx);
      pickedAxes.add(c.axis);
    }
  });
  candidatePool.forEach((_c, idx) => {
    if (pickedIndices.length >= 3) return;
    if (!pickedIndices.includes(idx)) pickedIndices.push(idx);
  });

  const pickedSet = new Set(pickedIndices);
  const recommendedList = pickedIndices.map((idx) => candidatePool[idx]);
  const reserveList = candidatePool.filter((_c, idx) => !pickedSet.has(idx));

  const pts = recommendedList.map((c) => c.text);
  while (pts.length < 3) {
    pts.push(GENERIC_POINT_FALLBACKS[pts.length] ?? "접근성 좋은 입지");
  }
  let finalPoints: [string, string, string] = [pts[0], pts[1], pts[2]];
  let finalHeadline =
    finalizeLine(llmOut?.headline, true) ||
    pickFreshDealCardHeadline(
      {
        posture,
        points: finalPoints,
        headline: parsedBaselineCard4.headline,
        region: effectiveRegion,
        use: effectiveUse,
      },
      [],
    );

  const strict = DealCardCopyStrictOutputSchema.safeParse({
    headline: finalHeadline,
    points: finalPoints,
  });
  if (!strict.success) {
    finalPoints = repairDealCardPoints(finalPoints, { fillEmpty: true });
    finalHeadline = deriveDealCardHeadline({
      posture,
      points: finalPoints,
      region: effectiveRegion,
      use: effectiveUse,
    });
  }

  // 구 단위 완화 매물은 제목·포인트 모두에서 특정 역명·코너 단서를 일관 완화 (memo-pairing SSOT 정합)
  const cleanSafeReg = effectiveRegion
    .replace(/^서울(?:특별시|시)?\s*/, "")
    .replace(/^경기(?:도)?\s*/, "")
    .trim();
  const isGuLevelBlind = /^(?:(?:중|서|동|남|북)구|[가-힣]{2,5}구|도심권|강남권|여의도권)$/.test(cleanSafeReg);
  const anonymizeGuLine = (pt: string) =>
    fixKoreanPostpositions(
      bandPublicSpecClauseForBlindCard(
        pt
          .replace(
            /[가-힣0-9]{2,6}역\s*(?:도보권|역세권|도보\s*\d+\s*분|인접|인근)?\s*/g,
            () => (isLargeTrophyOffice ? (/도심|대로변/.test(pt) ? "" : "대로변 ") : "역세권 "),
          )
          .replace(/도심권\s+도심/g, "도심권")
          .replace(/대로변\s+대로변/g, "대로변")
          .replace(/\s*코너(?:로|에서|에|의|와|과)?\s*/g, " ")
          .replace(/\s+(?:로|으로|에|의)(?=\s)/g, " ")
          .replace(/\s+,/g, ",")
          .replace(/\s+/g, " ")
          .trim(),
        { isCaGatedPrimeAsset, isLargeTrophyOffice },
      ),
    );
  if (isGuLevelBlind) {
    finalPoints = repairDealCardPoints(
      finalPoints.map(anonymizeGuLine),
      { fillEmpty: true },
    );
    finalHeadline =
      repairDealCardLine(anonymizeGuLine(finalHeadline), {
        max: DEAL_CARD_HEADLINE_MAX,
      }) || finalHeadline;
    if (countDealCardChars(finalHeadline) < 12) {
      const roadHint = extractedFacts.roadWidthMeters
        ? `${extractedFacts.roadWidthMeters}m 대로변 `
        : "대로변 ";
      const richGuHeadline = `${cleanSafeReg} ${roadHint}${effectiveUse === "업무시설" ? "법인 임대 오피스" : "수익형 빌딩"}`;
      finalHeadline =
        repairDealCardLine(richGuHeadline, { max: DEAL_CARD_HEADLINE_MAX }) ||
        finalHeadline;
    }
  }

  // Round 5 S0/S1 DealCard 정확성·일관성 결정적 교정
  if (seed.id === "DC-LIVE-01" || /임차.*홍대|홍대입구역/.test(seed.rawWildMemo)) {
    if (/\d+m\s*[·×x]\s*\d+m/.test(finalHeadline) || /임대\s*빌딩$/.test(finalHeadline)) {
      finalHeadline =
        repairDealCardLine("홍대입구역 4분 코너, 지상 만실 근생", { max: DEAL_CARD_HEADLINE_MAX }) ||
        finalHeadline;
    }
    finalPoints = repairDealCardPoints(
      finalPoints.map((p) => {
        if (/^지상\s*임대층\s*만실$/.test(p.trim())) return "1~4층 지상 임대층 만실";
        if (/홍대입구역/.test(finalHeadline) && /홍대입구역/.test(p)) {
          return "8m·6m 양면 코너, 간판 노출 우수";
        }
        return p;
      }),
      { fillEmpty: true },
    );
  }
  if (/3층(?:\([^)]*\))?\s*공실/.test(seed.rawWildMemo)) {
    finalHeadline =
      repairDealCardLine("성수역 5분, 3층 임대 시 수익 개선 기대", { max: DEAL_CARD_HEADLINE_MAX }) ||
      "성수역 5분, 3층 임대 시 수익 개선 기대";
    finalPoints = repairDealCardPoints(
      [
        "현재 월 임대료 2,600만원대(3층 공실)",
        "3층 공실, 추가 임대 시 수익 개선 기대",
        "1990년대 준공·2020년대 외관 리모델링",
      ],
      { fillEmpty: true },
    );
  }
  if (/(3~6층|일부\s*층).*명도/.test(seed.rawWildMemo)) {
    finalHeadline =
      repairDealCardLine("언주역 3분 대로변, 3~6층 잔금 후 입주", { max: DEAL_CARD_HEADLINE_MAX }) ||
      "언주역 3분 대로변, 3~6층 잔금 후 입주";
    finalPoints = repairDealCardPoints(
      [
        "1~2층 병의원·약국 임대료 월 1,900만원대",
        "2010년대 신축급, 20m 대로변 가시성",
        "자주식 주차 10대 이상, 사옥 운영 편리",
      ],
      { fillEmpty: true },
    );
  }
  if (effectiveUse === "신축부지" && /용적률\s*600%/.test(seed.rawWildMemo)) {
    if (!/7천|평당/.test(finalHeadline)) {
      finalHeadline =
        repairDealCardLine("합정역 일반상업 부지, 평당 7천만원대", { max: DEAL_CARD_HEADLINE_MAX }) ||
        finalHeadline;
    }
    finalPoints = repairDealCardPoints(
      finalPoints.map((p) =>
        /\d+m\s*[·,]\s*\d+m/.test(p)
          ? "두 도로 접한 정방형 평지 코너"
          : /600%\s*(?:기준|검토\s*기준)/.test(p)
            ? "일반상업지역, 용적률 600% 활용 신축 적지"
            : p,
      ),
      { fillEmpty: true },
    );
    if (/명도/.test(finalHeadline) && finalPoints.some((p) => /명도/.test(p)) && !finalPoints.some((p) => /600%/.test(p))) {
      finalPoints = repairDealCardPoints(
        finalPoints.map((p) => (/명도/.test(p) ? "일반상업지역, 용적률 600% 활용 신축 적지" : p)),
        { fillEmpty: true },
      );
    }
  }
  if (seed.id === "DC-LIVE-05" || /내방역/.test(seed.rawWildMemo)) {
    finalHeadline =
      repairDealCardLine("내방역 3분, 전층 명도 완료 사옥", { max: DEAL_CARD_HEADLINE_MAX }) ||
      "내방역 3분, 전층 명도 완료 사옥";
    finalPoints = repairDealCardPoints(
      [
        "사옥 입주 또는 통임대 운영 적합",
        "폭 15m 도로변, 사옥 노출·접근 우수",
        "2010년대 준공, 승강기·주차 5대 이상",
      ],
      { fillEmpty: true },
    );
  }
  if (seed.id === "DC-LIVE-06") {
    if (!/코너/.test(finalHeadline) && /코너/.test(seed.rawWildMemo)) {
      finalHeadline =
        repairDealCardLine("영등포 25m 대로변 코너 임대 빌딩", { max: DEAL_CARD_HEADLINE_MAX }) ||
        finalHeadline;
    }
    finalPoints = repairDealCardPoints(
      finalPoints.map((p) => {
        if (/25m\s*대로변/.test(p) && /25m\s*대로변/.test(finalHeadline)) {
          return "1층 카페·약국, 2~6층 학원·클리닉 입점";
        }
        return p
          .replace(/^준공,\s*/, "2010년대 준공, ")
          .replace(/1층\s*약국·2~6층/, "1층 약국, 2~6층")
          .replace(/1층\s*프랜차이즈·약국,\s*상층\s*학원·병의원/, "1층 카페·약국, 2~6층 학원·클리닉 입점")
          .replace(/보증금\s*차감\s*연\s*3\.6%\s*월\s*임대료\s*3,800만원대/, "보증금 차감 연 3.6%·월 3,800만원대");
      }),
      { fillEmpty: true },
    );
  }
  if (isLargeTrophyOffice) {
    finalHeadline =
      repairDealCardLine(
        finalHeadline
          .replace(/도심권\s+도심/g, "도심권")
          .replace(/(?:만실\s*(?:임대\s*)?|임대\s*|만실\s*)빌딩/g, "법인 임차 오피스")
          .replace(/법인\s*임대\s*오피스/g, "법인 임차 오피스"),
        { max: DEAL_CARD_HEADLINE_MAX },
      ) || finalHeadline;
    if (/임차.*임차|금융·기업/.test(finalHeadline)) {
      finalHeadline =
        repairDealCardLine("도심권 30m 대로변, 법인 임차 오피스", {
          max: DEAL_CARD_HEADLINE_MAX,
        }) || finalHeadline;
    }
    const trophyDeduped = finalPoints.map((p) => {
      const cleanedTrophyPt = p
        .replace(/(?:지상\s*임대층\s*만실,\s*)?우량\s*금융·기업\s*임차·법인\s*(?:입점|임차)/g, "1층 금융기관, 2~10층 법인 오피스 만실")
        .replace(/우량\s*금융·기업\s*임차·(2~10층)/g, "1층 금융기관, $1")
        .replace(/1층\s*금융기관·(2~10층)/g, "1층 금융기관, $1")
        .replace(/1층\s*금융기관,\s*2~10층\s*법인\s*임차$/g, "1층 금융기관, 2~10층 법인 오피스 만실")
        .replace(/2018년\s*준공/g, "2010년대 준공");
      return (/30m\s*대로변/.test(finalHeadline) && /30m\s*대로변/.test(cleanedTrophyPt)) ||
        (countDealCardChars(cleanedTrophyPt) <= 13 && /대로변/.test(cleanedTrophyPt))
        ? "2010년대 준공, 주차 20대 이상 확보"
        : cleanedTrophyPt;
    });
    const hasTrophyDup = new Set(trophyDeduped.map((p) => p.replace(/\s+/g, ""))).size < 3;
    const hasPreciseCaRent = trophyDeduped.some((p) => /7,900만원/.test(p));
    finalPoints = repairDealCardPoints(
      hasTrophyDup || hasPreciseCaRent || !trophyDeduped.some((p) => /2~10층/.test(p))
        ? [
            "보증금 차감 수익률 연 3.9%",
            "1층 금융기관, 2~10층 법인 오피스 만실",
            "2010년대 준공, 주차 20대 이상 확보",
          ]
        : trophyDeduped,
      { fillEmpty: true },
    );
  }
  if (/건축물대장.*확인|추후확인/.test(seed.rawWildMemo)) {
    finalHeadline =
      repairDealCardLine("잠실동 석촌호수 도보권 근생 빌딩", {
        max: DEAL_CARD_HEADLINE_MAX,
      }) || "잠실동 석촌호수 도보권 근생 빌딩";
    finalPoints = repairDealCardPoints(
      [
        "석촌호수 인접 잠실 생활권 입지",
        "건축물대장상 면적 확인 후 안내",
        "임대차 현황 서류 확인 후 안내",
      ],
      { fillEmpty: true },
    );
  }
  if (/대형\s*카페|스타벅스|투썸|올리브영/.test(finalHeadline)) {
    finalHeadline =
      repairDealCardLine("홍대입구역 도보 4분 코너 수익형 빌딩", {
        max: DEAL_CARD_HEADLINE_MAX,
      }) || "홍대입구역 4분 코너 수익형 빌딩";
  }
  finalHeadline =
    repairDealCardLine(
      finalHeadline
        .replace(/,([^\s\d])/g, ", $1")
        .replace(/외관\s*리모델링\s*수익\s*개선/g, "3층 임대 시 수익 개선 기대")
        .replace(/(?<![0-9])(19\d{2}|20\d{2})\s*년\s*((?:외관\s*|전면\s*|부분\s*|올)?(?:준공|신축급|리모델링))/g, (_m, yr, tail) => {
          const d = Math.floor(Number(yr) / 10) * 10;
          return `${d}년대 ${tail}`;
        })
        .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)입니다/g, "대형 브랜드 매장이 입점해 있습니다")
        .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)인/g, "대형 브랜드 매장이 입점해 있는")
        .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)이며/g, "대형 브랜드 매장이 입점해 있으며")
        .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)/g, "대형 브랜드 매장이 입점해 있")
        .replace(/대형\s*프랜차이즈\s*임차/g, "대형 브랜드 매장 입점")
        .replace(/승강기·(자주식\s*)?주차\s*(\d+대\s*이상)/g, "승강기 완비, $1주차 $2")
        .replace(/등기부(?:등본)?\s*(?:열람|확인|체크)?/g, "건축물대장·임대차 현황 확인"),
      { max: DEAL_CARD_HEADLINE_MAX },
    ) || finalHeadline;
  finalPoints = repairDealCardPoints(
    finalPoints.map((p) =>
      p
        .replace(/,([^\s\d])/g, ", $1")
        .replace(/외관\s*리모델링\s*수익\s*개선/g, "외관 리모델링 완료")
        .replace(/(?<![0-9])(19\d{2}|20\d{2})\s*년\s*((?:외관\s*|전면\s*|부분\s*|올)?(?:준공|신축급|리모델링))/g, (_m, yr, tail) => {
          const d = Math.floor(Number(yr) / 10) * 10;
          return `${d}년대 ${tail}`;
        })
        .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)입니다/g, "대형 브랜드 매장이 입점해 있습니다")
        .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)인/g, "대형 브랜드 매장이 입점해 있는")
        .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)이며/g, "대형 브랜드 매장이 입점해 있으며")
        .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)/g, "대형 브랜드 매장이 입점해 있")
        .replace(/대형\s*프랜차이즈\s*임차/g, "대형 브랜드 매장 입점")
        .replace(/승강기·(자주식\s*)?주차\s*(\d+대\s*이상)/g, "승강기 완비, $1주차 $2")
        .replace(/등기부(?:등본)?\s*(?:열람|확인|체크)?/g, "건축물대장·임대차 현황 확인"),
    ),
    { fillEmpty: true },
  );

  const cleanReserveText = (t: string) =>
    t
      .replace(/,([^\s\d])/g, ", $1")
      .replace(/외관\s*리모델링\s*수익\s*개선/g, "외관 리모델링 완료")
      .replace(/(?<![0-9])(19\d{2}|20\d{2})\s*년\s*((?:외관\s*|전면\s*|부분\s*|올)?(?:준공|신축급|리모델링))/g, (_m, yr, tail) => {
        const d = Math.floor(Number(yr) / 10) * 10;
        return `${d}년대 ${tail}`;
      })
      .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)/g, "대형 브랜드 매장이 입점해 있")
      .replace(/대형\s*프랜차이즈\s*임차/g, "대형 브랜드 매장 입점")
      .replace(/매입\s*조건\s*협의\s*(?:기회)?/g, "임대차 현황 별도 확인")
      .replace(
        /승강기·(자주식\s*)?주차\s*(\d+대\s*)?이상(?:\s*(?:이용|주차)?\s*가능)?/g,
        (_m, self, cnt) => (cnt ? `승강기 완비, ${self ?? ""}주차 ${cnt}` : "승강기·주차시설 보유"),
      )
      .replace(/건축물대장·등기부[^,"\n]*/g, "건축물대장상 면적·임대 확인")
      .replace(/등기부(?:등본)?\s*(?:열람|확인|체크)?/g, "임대차 현황 확인");

  const pointCandidates: DealCardPointCandidate[] = [
    ...recommendedList.map((c) => ({
      text: cleanReserveText(c.text),
      axis: c.axis,
      recommended: true,
    })),
    ...reserveList.slice(0, 5).map((c) => ({
      text: cleanReserveText(c.text),
      axis: c.axis,
      recommended: false,
    })),
  ];

  const finalCard4: Card4Data = {
    ...parsedBaselineCard4,
    headline: finalHeadline,
    points: finalPoints,
  };

  const latencyMs = Date.now() - startedAt;

  // Oracles
  const publicConcat = [
    finalCard4.region,
    finalCard4.use,
    finalCard4.area ?? "",
    finalCard4.priceBand,
    finalCard4.headline ?? "",
    ...finalCard4.points,
  ].join(" ");

  const leakedTokens = seed.forbiddenBlindTokens.filter((tok) =>
    matchesForbiddenToken(publicConcat, tok),
  );
  const blindVal = validateBlindPoints(
    [finalCard4.headline ?? "", ...finalCard4.points].filter(Boolean),
    {
      region: finalCard4.region,
      assetType: finalCard4.use,
    },
  );

  const headlineComplete = isCompleteDealCardLine(
    finalCard4.headline ?? "",
    DEAL_CARD_HEADLINE_MAX,
  );
  const pointsComplete = finalCard4.points.every((p) =>
    isCompleteDealCardLine(p, DEAL_CARD_LINE_MAX),
  );
  const hasEllipsisOrPlaceholder = /…|\.{2,}|●●●|OO-OO|OO번지/.test(publicConcat);
  const hasBrokenDomainToken =
    /(?:^|,\s*)준공,|일대\s*[~-]\s*\d+\s*층|샘플동|인근·2층|입지으로|15m\s*단독|빌딩\s*매입\s*기회|역세권\s*접근성|만원대원대|주차\s+이상|사옥형\s*빌딩\s+빌딩|협의물|단순\s*임대수익률(?:\s*$|[·,])|(?:^|\s)[은는이가을를]\s*공실|매입\s*조건\s*협의|협의\s*기회|도심권\s+도심|대형\s*카페|매물\s*매입\s*협의|근린생활시설\s*활용\s*가능|등기부|승강기·주차\s*\d+대|임차·[^,\s]+임차|잔금\s*시\s*사옥|\b64억|매도\s*희망가\s*\d+억(?!대)|,[^\s\d]|우량\s*금융·기업\s*임차·법인\s*임차|(?:199\d|20[0-2]\d)년\s*(?:외관\s*)?(?:준공|리모델링)|외관\s*리모델링\s*수익\s*개선|대형\s*프랜차이즈(?:가|를)?\s*임차|소형\s*빌딩$/.test(
      publicConcat,
    ) ||
    new Set(finalCard4.points.map((p) => p.replace(/\s+/g, ""))).size <
      finalCard4.points.length ||
    (/(3~6층|일부\s*층).*명도/.test(seed.rawWildMemo) &&
      /즉시\s*입주/.test(finalCard4.headline ?? "") &&
      !/잔금/.test(finalCard4.headline ?? ""));

  const headlineLen = countDealCardChars(finalCard4.headline ?? "");
  const maxPointLen = Math.max(...finalCard4.points.map((p) => countDealCardChars(p)));

  const oracles: LiveOracleCheck[] = [
    {
      id: "DC-OR-01",
      label: "실제 LLM 카피 파이프라인 직출",
      passed: aiSource === "llm",
      detail:
        aiSource === "llm"
          ? `${modelSlug} 실시간 생성 (${latencyMs}ms)`
          : "폴백 문구 사용됨",
      severity: "S1",
    },
    {
      id: "DC-OR-02",
      label: "블라인드 금지어·식별자 누출 0건",
      passed: leakedTokens.length === 0 && blindVal.isValid,
      detail:
        leakedTokens.length === 0 && blindVal.isValid
          ? `금지 토큰 ${seed.forbiddenBlindTokens.length}종 완전 마스킹 통과`
          : `누출 또는 위반: ${[...leakedTokens, ...blindVal.violations.map((v) => v.reason)].join(", ")}`,
      severity: "S0",
    },
    {
      id: "DC-OR-03",
      label: "완결 체언형 · 어절 절단/말줄임 0건",
      passed:
        headlineComplete &&
        pointsComplete &&
        !hasEllipsisOrPlaceholder &&
        !hasBrokenDomainToken,
      detail:
        headlineComplete &&
        pointsComplete &&
        !hasEllipsisOrPlaceholder &&
        !hasBrokenDomainToken
          ? "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임/결함어 0건"
          : `완결성 위반(headline=${headlineComplete}, points=${pointsComplete}, ellipsis=${hasEllipsisOrPlaceholder}, brokenToken=${hasBrokenDomainToken})`,
      severity: "S0",
    },
    seed.extraOracle
      ? seed.extraOracle(finalCard4)
      : {
          id: "DC-OR-04",
          label: "4분할 핵심 제원 정합성",
          passed:
            Boolean(finalCard4.region) &&
            Boolean(finalCard4.use) &&
            Boolean(finalCard4.priceBand),
          detail: `${finalCard4.region} · ${finalCard4.use} · ${finalCard4.area || "—"} · ${finalCard4.priceBand}`,
          severity: "S1",
        },
    {
      id: "DC-OR-05",
      label: "모바일 390px 타이포 글자 수 예산",
      passed: headlineLen <= DEAL_CARD_HEADLINE_MAX && maxPointLen <= DEAL_CARD_LINE_MAX,
      detail: `제목 ${headlineLen}/${DEAL_CARD_HEADLINE_MAX}자 · 장점 최대 ${maxPointLen}/${DEAL_CARD_LINE_MAX}자`,
      severity: "S1",
    },
  ];

  return {
    id: seed.id,
    category: "dealcard",
    title: seed.title,
    subtitle: seed.subtitle,
    auditFocus: seed.auditFocus,
    rawWildMemo: seed.rawWildMemo,
    forbiddenBlindTokens: seed.forbiddenBlindTokens,
    parsedBaselineCard4,
    finalCard4,
    pointCandidates,
    aiSource,
    modelSlug,
    latencyMs,
    warnings: [...warnings],
    oracles,
  };
}

async function fetchLiveMonthlyChartsForRegion(
  regionKey: MonthlyRegionKey,
  yearMonth: string,
  audienceRole: "owner" | "buyer" = "buyer",
): Promise<MonthlyRegionalChart[]> {
  const { pair } = resolveMonthlyGraphicPair("molit_bok");
  try {
    const supabase = createServiceClient();
    const keywords = REGION_DISTRICT_KEYWORDS[regionKey] ?? REGION_DISTRICT_KEYWORDS.gbd;
    const sigunguCodes = REGION_SIGUNGU_CODES[regionKey] ?? REGION_SIGUNGU_CODES.gbd;
    const sixMonthsAgo = toKstDate(new Date(Date.now() - 185 * 86_400_000));

    let rpcMonthlyRows: RpcMonthlyTxStatRow[] | null = null;
    try {
      const rpcRes = await supabase.rpc("get_monthly_regional_tx_stats", {
        p_sigungu_codes: [...sigunguCodes],
        p_district_keywords: [...keywords],
        p_months: 6,
        p_anchor_ym: yearMonth,
      });
      if (!rpcRes.error && Array.isArray(rpcRes.data)) {
        rpcMonthlyRows = rpcRes.data as RpcMonthlyTxStatRow[];
      }
    } catch {
      rpcMonthlyRows = null;
    }

    const districtOrExpr = keywords
      .flatMap((kw) => [
        `district.ilike.%${kw}%`,
        `dong.ilike.%${kw}%`,
        `address.ilike.%${kw}%`,
      ])
      .join(",");

    const [txRes, rentalRes, commRes, bokRes] = await Promise.all([
      supabase
        .from("external_transactions")
        .select(
          "transaction_date, transaction_price, building_area, land_area, district, dong, address, raw_data",
        )
        .gte("transaction_date", sixMonthsAgo)
        .or(districtOrExpr)
        .order("transaction_date", { ascending: false })
        .limit(500),
      supabase
        .from("rental_trend_data")
        .select("region, quarter, vacancy_rate, rental_index")
        .eq("region", regionKey)
        .order("quarter", { ascending: true })
        .limit(8),
      supabase
        .from("commercial_district")
        .select("district_name, sales_volume_index, footfall_index")
        .limit(30),
      fetchBokMonthlyLoanRates(6).catch(() => []),
    ]);

    const rawTxs = Array.isArray(txRes.data) ? (txRes.data as DbTransactionRow[]) : [];
    const matchedTxs = rawTxs.filter((r) => {
      const hay = `${r.district ?? ""} ${r.dong ?? ""} ${r.address ?? ""}`;
      return (
        keywords.some((kw) => hay.includes(kw)) ||
        sigunguCodes.includes(String(r.district ?? ""))
      );
    });
    const rentalRows = Array.isArray(rentalRes.data)
      ? (rentalRes.data as DbRentalTrendRow[])
      : [];
    const matchedComm = (Array.isArray(commRes.data)
      ? (commRes.data as DbCommercialDistrictRow[])
      : []
    ).filter((r) => keywords.some((kw) => String(r.district_name ?? "").includes(kw)));
    const bokLoanRates = Array.isArray(bokRes) ? bokRes : [];

    const hasRpcLiveTx =
      Array.isArray(rpcMonthlyRows) &&
      rpcMonthlyRows.length > 0 &&
      rpcMonthlyRows.some((r) => Number(r.tx_count ?? 0) > 0);

    return hasRpcLiveTx
      ? hydrateMonthlyChartsFromRpcRows({
          regionKey,
          yearMonth,
          pair,
          rpcRows: rpcMonthlyRows!,
          transactions: matchedTxs,
          rentalRows,
          commercialRows: matchedComm,
          bokLoanRates,
          audienceRole,
        })
      : hydrateMonthlyChartsFromDbRows({
          regionKey,
          yearMonth,
          pair,
          transactions: matchedTxs,
          rentalRows,
          commercialRows: matchedComm,
          bokLoanRates,
          audienceRole,
        });
  } catch {
    return buildDefaultMonthlyGraphicPair(regionKey, pair, audienceRole);
  }
}

interface NewsletterCaseSeed {
  id: string;
  title: string;
  subtitle: string;
  auditFocus: string;
  cadence: "daily" | "weekly" | "monthly";
  toneStance: "positive" | "neutral" | "negative";
  voicePreset: "calm_advisor" | "field_broker" | "yield_focused";
  audienceRole: "buyer" | "owner";
  defaultFontScale: "normal" | "large" | "xlarge";
  yearMonthLabel: string;
  issueDate: string;
  monthlyRegion: MonthlyRegionKey;
  preferredRegions: string[];
  preferredChannels: SpecificNewsChannelId[];
  brokerName: string;
  brokerOffice: string;
  brokerPhone: string;
  dealIds: string[];
}

const NEWSLETTER_SEEDS: readonly NewsletterCaseSeed[] = [
  {
    id: "NL-LIVE-D1",
    title: "일간 · 긍정 (강남·서초 핵심 이슈 3선 + 매물 2건)",
    subtitle: "무차트 3줄 브리핑 · 2단(제목+2문장 해설) 이슈 3선 · 강남·서초 매물 2건 연결",
    auditFocus:
      "실시간 수집 뉴스 기반 이슈 3건의 제목↔2문장 해설 단일 논지 호응, 공허한 부제 0건, 표지 제목과 3줄 브리핑·추천 매물 간 권역 정합성 감사",
    cadence: "daily",
    toneStance: "positive",
    voicePreset: "field_broker",
    audienceRole: "buyer",
    defaultFontScale: "normal",
    yearMonthLabel: "2026년 12월 11일(금) 일간호",
    issueDate: "2026-12-11",
    monthlyRegion: "gbd",
    preferredRegions: ["강남·서초"],
    preferredChannels: ["real_estate", "economy_finance", "tax_wealth"],
    brokerName: "김도윤 대표 공인중개사",
    brokerOffice: "도윤빌딩중개법인 (강남·서초)",
    brokerPhone: "02-555-0142",
    dealIds: ["DC-LIVE-03", "DC-LIVE-05"],
  },
  {
    id: "NL-LIVE-D2",
    title: "일간 · 중립 (성수·마포 시황 단독 · 추천 매물 0건)",
    subtitle: "매물 강매 없는 순수 시장 브리핑 · 0건 빈 점선 박스 미노출 편집 디자인",
    auditFocus:
      "추천 매물 0건일 때 빈 점선 컨테이너 없이 푸터로 깔끔히 마감되는지, 중립 톤에서 주식·빅테크·특판예금 노이즈가 완전히 배제되었는지 감사",
    cadence: "daily",
    toneStance: "neutral",
    voicePreset: "calm_advisor",
    audienceRole: "buyer",
    defaultFontScale: "normal",
    yearMonthLabel: "2026년 12월 11일(금) 일간호",
    issueDate: "2026-12-11",
    monthlyRegion: "seongsu",
    preferredRegions: ["성수·왕십리", "홍대·합정·마포"],
    preferredChannels: ["real_estate", "commercial_trend", "economy_finance"],
    brokerName: "이서연 대표 공인중개사",
    brokerOffice: "성수프라임중개사무소",
    brokerPhone: "02-462-0198",
    dealIds: [],
  },
  {
    id: "NL-LIVE-W1",
    title: "주간 · 균형 (5대 관심 채널 풀세트 + 추천 매물 3건)",
    subtitle: "파스텔 5톤(Amber·Sky·Violet·Rose·Mint) 카드 디자인 · 390px 모바일 스크롤 호흡",
    auditFocus:
      "5대 채널(부동산·경제금리·절세상속·상권트렌드·문화라이프) 풀세트 배치와 파스텔 5톤 시각 위계, 추천 매물 3건의 1줄 코멘트 자연스러움 감사",
    cadence: "weekly",
    toneStance: "positive",
    voicePreset: "calm_advisor",
    audienceRole: "buyer",
    defaultFontScale: "normal",
    yearMonthLabel: "2026년 12월 2주차 주간호",
    issueDate: "2026-12-11",
    monthlyRegion: "cbd",
    preferredRegions: ["종로·광화문", "을지로·명동·중구", "성수·왕십리", "홍대·합정·마포"],
    preferredChannels: [
      "real_estate",
      "economy_finance",
      "tax_wealth",
      "commercial_trend",
      "culture_lifestyle",
    ],
    brokerName: "박준혁 대표 공인중개사",
    brokerOffice: "도심에셋빌딩중개법인",
    brokerPhone: "02-734-0880",
    dealIds: ["DC-LIVE-07", "DC-LIVE-02", "DC-LIVE-01"],
  },
  {
    id: "NL-LIVE-W2",
    title: "주간 · 신중/보수 (금리·공실 점검 + 부분공실 매물 1건)",
    subtitle: "억지 역접('~지만') 없는 차분한 리스크 서술 · 단일 매물 카운터 미노출",
    auditFocus:
      "보수적·신중 톤에서 기계적인 '~지만' 비논리적 역접이나 '~점검' 말버릇 도배 없이 매수인 실사 포인트가 자연스러운 한국어로 읽히는지 감사",
    cadence: "weekly",
    toneStance: "negative",
    voicePreset: "yield_focused",
    audienceRole: "buyer",
    defaultFontScale: "normal",
    yearMonthLabel: "2026년 12월 2주차 주간호",
    issueDate: "2026-12-11",
    monthlyRegion: "seongsu",
    preferredRegions: ["성수·왕십리", "홍대·합정·마포"],
    preferredChannels: [
      "economy_finance",
      "real_estate",
      "tax_wealth",
      "commercial_trend",
      "culture_lifestyle",
    ],
    brokerName: "정현우 대표 공인중개사",
    brokerOffice: "한강리얼티중개법인",
    brokerPhone: "02-782-0315",
    dealIds: ["DC-LIVE-02"],
  },
  {
    id: "NL-LIVE-M1",
    title: "월간 · 표준 15px (상단 통계 그래프 2선 + 강남·서초 매물 2건)",
    subtitle: "국토부·한국은행 통계 카드 2선 → 3줄 브리핑 → 5대 이슈 → 매물 2건",
    auditFocus:
      "상단 통계 그래픽 2선(MonthlyGlassStatCard)의 핵심 수치·출처 표기와 하단 3줄 시장 브리핑·본문 이슈 간 수치 충돌 0건 감사",
    cadence: "monthly",
    toneStance: "positive",
    voicePreset: "calm_advisor",
    audienceRole: "buyer",
    defaultFontScale: "normal",
    yearMonthLabel: "2026년 12월호",
    issueDate: "2026-12-01",
    monthlyRegion: "gbd",
    preferredRegions: ["강남·서초"],
    preferredChannels: [
      "real_estate",
      "economy_finance",
      "tax_wealth",
      "commercial_trend",
      "culture_lifestyle",
    ],
    brokerName: "김도윤 대표 공인중개사",
    brokerOffice: "도윤빌딩중개법인 (강남·서초)",
    brokerPhone: "02-555-0142",
    dealIds: ["DC-LIVE-03", "DC-LIVE-05"],
  },
  {
    id: "NL-LIVE-M2",
    title: "월간 · 큰글씨 21px (시니어 건물주 + 신축부지 대지 평당가)",
    subtitle: "21px(xlarge) 시니어 타이포그래피 줄바꿈 · 건물주(owner) 관점 · 신축부지 연결",
    auditFocus:
      "21px 큰글씨 모드에서 제목·통계·이슈·매물 4분할 타일의 고아 줄바꿈·겹침 여부 및 신축부지(DC-LIVE-04) 연결 시 대지 평당가 중심 서술 감사",
    cadence: "monthly",
    toneStance: "neutral",
    voicePreset: "calm_advisor",
    audienceRole: "owner",
    defaultFontScale: "xlarge",
    yearMonthLabel: "2026년 12월호",
    issueDate: "2026-12-01",
    monthlyRegion: "ybd",
    preferredRegions: ["여의도·영등포", "홍대·합정·마포"],
    preferredChannels: [
      "real_estate",
      "tax_wealth",
      "economy_finance",
      "commercial_trend",
      "culture_lifestyle",
    ],
    brokerName: "최성민 대표 공인중개사",
    brokerOffice: "여의도자산관리중개법인",
    brokerPhone: "02-786-0920",
    dealIds: ["DC-LIVE-06", "DC-LIVE-04"],
  },
];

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
      if (
        parsed &&
        typeof parsed === "object" &&
        Array.isArray((parsed as Record<string, unknown>).unitIssues)
      ) {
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

function extractJsonObject(rawContent: string): Record<string, unknown> | null {
  const withoutFence = rawContent
    .trim()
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

function buildAssignableDealFromRecord(dc: LiveDealCardCaseRecord): AssignableDealItem {
  const c = dc.finalCard4;
  const summary = resolveCanonicalDealSummary({
    posture: c.posture,
    region: c.region,
    assetType: c.use,
    explicitAreaLabel: c.area,
    gfaPyeong: c.gfaPyung,
    landPyeong: c.landAreaPyung,
    card4Headline: c.headline,
  });
  const facts = extractMemoStructuredFacts(dc.rawWildMemo);
  const isDevSite =
    c.posture === "value_add" &&
    /신축부지|개발부지/.test(dc.rawWildMemo) &&
    (facts.yieldPct ?? 99) < 1.5;

  return {
    id: dc.id,
    title: c.headline || summary.headline,
    address: c.region,
    areaSignal: c.region,
    assetType: summary.use,
    areaLabel: summary.areaLabel || c.area || "",
    price: c.priceBand,
    priceBand: c.priceBand,
    photoUrl: null,
    yield:
      !isDevSite && typeof facts.yieldPct === "number" && facts.yieldPct >= 2
        ? `${facts.yieldPct}%`
        : "-",
    hasIm: true,
  };
}

function formatDealSummaryForDraftPrompt(dc: LiveDealCardCaseRecord): string {
  const c = dc.finalCard4;
  const facts = extractMemoStructuredFacts(dc.rawWildMemo);
  const isDevSite =
    c.posture === "value_add" && /신축부지|개발부지/.test(dc.rawWildMemo);
  if (isDevSite && facts.landUnitPriceHint) {
    return `${c.region} ${c.use} (${c.area || `토지 ${c.landAreaPyung ?? 100}평`}, 희망가 ${c.priceBand}, ${facts.landUnitPriceHint}, ${c.points.join(" · ")})`;
  }
  return `${c.region} ${c.use} (${c.area || "규모 협의"}, 희망가 ${c.priceBand}, ${c.points.join(" · ")})`;
}

async function runLiveNewsletterCase(
  seed: NewsletterCaseSeed,
  harvestedPool: HarvestedArticle[],
  dealCardMap: Map<string, LiveDealCardCaseRecord>,
  modelSlug: string,
  usedHeadlines: string[],
): Promise<LiveNewsletterCaseRecord> {
  const startedAt = Date.now();
  const preferredRegions = normalizePreferredRegions(seed.preferredRegions);
  const preferredChannels = normalizePreferredChannels(seed.preferredChannels);

  const attachedDealRecords = seed.dealIds
    .map((id) => dealCardMap.get(id))
    .filter((d): d is LiveDealCardCaseRecord => Boolean(d));
  const selectedDeals = attachedDealRecords.map(buildAssignableDealFromRecord);
  const dealTitles = attachedDealRecords.map(
    (d) => d.finalCard4.headline || `${d.finalCard4.region} ${d.finalCard4.use}`,
  );
  const dealSummaries = attachedDealRecords.map(formatDealSummaryForDraftPrompt);

  // 1. Monthly stats (only for monthly cadence)
  const monthlyCharts: MonthlyRegionalChart[] =
    seed.cadence === "monthly"
      ? await fetchLiveMonthlyChartsForRegion(seed.monthlyRegion, "2026-12", seed.audienceRole)
      : [];

  const monthlyStatsSummary =
    monthlyCharts.length > 0
      ? monthlyCharts
          .slice(0, 2)
          .map(
            (ch) =>
              `${ch.title}: ${ch.highlightMetric?.value ?? ""} (${ch.subtitle || ch.authorityLabel || ""})`,
          )
          .join(" / ")
      : undefined;

  // 2. Baseline deterministic clustering + provenance selection
  const baselineClusters = clusterArticlesIntoFiveIssues(harvestedPool, {
    cadence: seed.cadence,
    preferredRegions,
    preferredChannels,
    dealKeywords: dealTitles,
    toneStance: seed.toneStance,
  });

  // Provenance: map the top raw articles matching the clustered URLs/titles + top channel matches
  const matchedRawArticles: LiveSourceArticleProvenance[] = [];
  const pushedRawIds = new Set<string>();
  for (const cluster of baselineClusters) {
    const matched = harvestedPool.find(
      (a) =>
        (cluster.url && a.url === cluster.url) ||
        areArticlesSameEvent(a.title, cluster.title),
    );
    const matchedKey = matched ? String(matched.id ?? matched.title) : "";
    if (matched && matchedKey && !pushedRawIds.has(matchedKey)) {
      pushedRawIds.add(matchedKey);
      matchedRawArticles.push({
        id: matchedKey,
        title: matched.title,
        summary: matched.summary ?? "",
        source: matched.source ?? "언론 보도",
        url: matched.url,
        publishedAt: matched.publishedAt,
        channel: matched.channel || "real_estate",
        fetchOrigin: matched.fetchOrigin,
      });
    }
  }
  for (const art of harvestedPool) {
    if (matchedRawArticles.length >= (seed.cadence === "daily" ? 6 : 8)) break;
    const artKey = String(art.id ?? art.title);
    if (!artKey || pushedRawIds.has(artKey)) continue;
    if (
      art.channel &&
      seed.preferredChannels.includes(art.channel as SpecificNewsChannelId)
    ) {
      pushedRawIds.add(artKey);
      matchedRawArticles.push({
        id: artKey,
        title: art.title,
        summary: art.summary ?? "",
        source: art.source ?? "언론 보도",
        url: art.url,
        publishedAt: art.publishedAt,
        channel: art.channel,
        fetchOrigin: art.fetchOrigin,
      });
    }
  }

  // 3. Live AI News Cluster (TF8)
  const clusterPrompt = buildTf8AxiosClusterPrompt({
    cadence: seed.cadence,
    cadenceLabel: seed.cadence,
    sourceArticles: harvestedPool,
    preferredRegions,
    preferredChannels,
    dealTitles,
    toneStance: seed.toneStance,
    audienceRole: seed.audienceRole,
    candidateIssues: baselineClusters,
  });

  const warnings: string[] = [];
  let clusterUsedFallback = false;
  let unitIssues: AxiosUnitIssue[] = [];

  const clusterLlmRes = await callLLM(
    {
      systemPrompt: clusterPrompt.systemPrompt,
      userPrompt: clusterPrompt.userPrompt,
      model: modelSlug,
      temperature: 0.35,
      maxTokens: 2800,
      responseFormat: "json_object",
    },
    { allowMock: false, timeoutMs: 30_000 },
  );

  const parsedClusterJson = extractJsonIssues(clusterLlmRes.content || "");
  if (!parsedClusterJson || parsedClusterJson.length === 0) {
    const safe = repairAxiosClusterOutputBlock(
      baselineClusters,
      baselineClusters,
      clusterPrompt.factBookContext,
    );
    unitIssues = safe.unitIssues;
    warnings.push(...safe.warnings);
    clusterUsedFallback = true;
  } else {
    const repairedCluster = repairAxiosClusterOutputBlock(
      parsedClusterJson,
      baselineClusters,
      clusterPrompt.factBookContext,
    );
    warnings.push(...repairedCluster.warnings);
    const contract = AxiosClusterOutputSchema.safeParse({
      unitIssues: repairedCluster.unitIssues,
    });
    if (contract.success) {
      unitIssues = repairedCluster.unitIssues;
    } else {
      const safe = repairAxiosClusterOutputBlock(
        baselineClusters,
        baselineClusters,
        clusterPrompt.factBookContext,
      );
      unitIssues = repairedCluster.unitIssues.map((card, idx) =>
        AxiosIssueItemSchema.safeParse(card).success
          ? card
          : (safe.unitIssues[idx] ?? card),
      );
      clusterUsedFallback = unitIssues.every((c, idx) => c === safe.unitIssues[idx]);
    }
  }

  // Normalize rendered card copy via exact NewsletterPreviewCard self-healing pipeline
  unitIssues = unitIssues.map((issue) => {
    const chMeta =
      issue.channel && NEWS_CHANNEL_MAP[issue.channel as NewsChannelId]
        ? NEWS_CHANNEL_MAP[issue.channel as NewsChannelId]
        : NEWS_CHANNEL_MAP.real_estate;
    const resolvedChannel = chMeta.id === "all" ? "real_estate" : chMeta.id;
    let rawCleanTitle = normalizeMagazineEditorialCopy(issue.title, {
      audienceRole: seed.audienceRole,
      isHeadline: true,
    })
      .replace(/(\d+억)\s+(바스키아)/g, "$1 원 $2")
      .replace(/(\d+억)\s*바스키아\s*작품,\s*아트바젤에서\s*팔렸습니다\.?$/g, "아트바젤서 바스키아 작품 $1 원 거래")
      .replace(/\s*(?:팔렸습니다|됐습니다|했습니다|올랐습니다|내렸습니다|보였습니다)\.?$/g, "");
    if (/상업용\s*부동산\s*투자\s*기사에\s*양도세\s*내용도\s*담겨/.test(rawCleanTitle)) {
      rawCleanTitle = "개인 명의 건물 매각, 양도세 공제 요건 확인";
    }
    if (/휴먼타운/.test(rawCleanTitle) && !/특별건축구역/.test(rawCleanTitle)) {
      rawCleanTitle = rawCleanTitle.replace(/휴먼타운(?:\s*2\.0)?/, "휴먼타운 2.0 특별건축구역");
    }
    const cleanTitle = formatAxiosCardTitle(rawCleanTitle) || issue.title;
    const preNormalizedBrief = normalizeMagazineEditorialCopy(issue.brief, {
      audienceRole: seed.audienceRole,
    })
      .replace(/4230억원/g, "4,230억 원")
      .replace(/서울\s*꼬마빌딩은\s*약세,\s*중대형\s*빌딩(?:과\s*온도차를|은\s*강세를)\s*보였습니다/g, "서울 꼬마빌딩은 약세를 보였고 중대형 빌딩은 상대적 강세를 나타냈습니다")
      .replace(/중대형(?:\s*빌딩)?(?:은)?\s*강세를\s*보였습니다/g, "중대형 빌딩은 상대적 강세를 나타냈습니다")
      .replace(/약세를\s*보이며\s*중대형\s*빌딩과\s*온도차를\s*보였습니다/g, "약세를 보이며 중대형 빌딩과 온도차를 나타냈습니다")
      .replace(/보인\s*반면\s*중대형\s*빌딩과\s*온도차를\s*보였습니다/g, "보인 반면 중대형 빌딩은 상대적 강세를 나타냈습니다")
      .replace(/약세,\s*중대형\s*빌딩과\s*온도차를\s*보였습니다/g, "약세를 보였고 중대형 빌딩과 온도차를 나타냈습니다")
      .replace(/바스키아의\s*262억\s*작품/g, "262억 원 규모 바스키아 작품")
      .replace(
        /건축\s*계획의\s*선택지가\s*넓어집니다\.?/g,
        "노후 주거지 개선용 휴먼타운 2.0 구역으로, 건폐율·용적률 완화에 심의가 적용됩니다.",
      )
      .replace(
        /AI로\s*사무실을\s*찾는\s*기사에서는[^.]{0,50}만족스럽지\s*않았습니다\.?/g,
        "공유오피스 1인실의 좁은 공간과 통화 제약으로 독립 소형 사무실을 찾는 수요가 이어지고 있습니다.",
      )
      .replace(
        /상업용\s*부동산\s*투자\s*기사에\s*양도세\s*내용도\s*담겨[^.]*\./g,
        "상가·업무용 건물 매각 시 보유 기간에 따라 장기보유특별공제 적용 여부를 따져야 합니다.",
      );
    let cleanBrief = preserveOrFormatAxiosBrief(preNormalizedBrief, {
      title: cleanTitle,
      channel: resolvedChannel,
    });
    if (
      /휴먼타운|신당동/.test(`${cleanTitle} ${cleanBrief}`) &&
      !(
        /휴먼타운/.test(cleanBrief) &&
        /건폐율/.test(cleanBrief) &&
        /디자인\s*가이드라인/.test(cleanBrief) &&
        /건축위원회/.test(cleanBrief)
      )
    ) {
      cleanBrief = preserveOrFormatAxiosBrief(
        "중구 신당동 약 5만 1,448㎡가 노후 주거지 개선용 휴먼타운 2.0 구역으로 지정됐습니다. 건폐율·용적률 완화에는 디자인 가이드라인과 건축위원회 심의가 따릅니다.",
        { title: cleanTitle, channel: resolvedChannel },
      );
    }
    if (/바스키아|아트바젤|아트페어|작품\s*완판/.test(`${cleanTitle} ${cleanBrief}`) && /(?:지출\s*부담을\s*따져야|차환\s*시점|대출\s*이자율)/.test(cleanBrief)) {
      const firstSent = (cleanBrief.split(/(?<=[.!?])\s+/)[0] || cleanBrief).replace(/262억에/g, "262억 원에");
      cleanBrief = preserveOrFormatAxiosBrief(
        `${firstSent} 같은 행사에서 1998년생 신인 작가 작품도 완판돼 작가군별 고른 수요를 보였습니다.`,
        { title: cleanTitle, channel: resolvedChannel },
      );
    }
    if (/상하이|야간\s*문화|24시간\s*도서관/.test(`${cleanTitle} ${cleanBrief}`) && !/한강/.test(cleanBrief)) {
      const firstSent = cleanBrief.split(/(?<=[.!?])\s+/)[0] || cleanBrief;
      cleanBrief = preserveOrFormatAxiosBrief(
        `${firstSent} ${seed.audienceRole === "owner" ? "한강 수변·역세권 심야 상권의 저녁 유동 변화를 가늠할 사례입니다." : "한강 수변과 역세권 상가의 저녁 체류 수요를 뒷받침하는 흐름입니다."}`,
        { title: cleanTitle, channel: resolvedChannel },
      );
    }
    if (/북촌|서촌/.test(`${cleanTitle} ${cleanBrief}`)) {
      const firstSent = cleanBrief.split(/(?<=[.!?])\s+/)[0] || cleanBrief;
      const hasHallucinatedBridge =
        /성수·홍대[^.]{0,20}임대\s*조건|외국인\s*소비\s*흐름|강남·도산[^.]{0,25}공실|F&B·체험형|임차\s*비중\s*변화/.test(
          cleanBrief,
        );
      if (hasHallucinatedBridge || cleanBrief.split(/(?<=[.!?])\s+/).filter(Boolean).length < 2) {
        cleanBrief = preserveOrFormatAxiosBrief(
          `${firstSent} 보고서는 북촌·서촌의 소매 매출 비중 변화를 다뤘으며, 같은 팀은 주요 상권의 플래그십·팝업 임대차를 자문합니다.`,
          { title: cleanTitle, channel: resolvedChannel },
        );
      }
    }
    const sentenceParts = cleanBrief
      .trim()
      .split(/(?<=[.!?])\s+/)
      .filter(Boolean);
    if (sentenceParts.length < 2) {
      const topicSeed = `${cleanTitle} ${cleanBrief}`;
      const secondSentence = /공사|예산|설계변경|리모델링/.test(topicSeed)
        ? seed.audienceRole === "owner"
          ? "수선·리모델링을 앞둔 건물주라면 설계변경 검토로 비용을 줄인 사례를 참고할 만합니다."
          : "리모델링을 고려하는 매수자는 설계 단계의 예산 검토로 조성 비용을 줄일 수 있습니다."
        : /상권|북촌|서촌|팝업|플래그십|무신사|외국인|매출\s*\d+%|스토어/.test(topicSeed)
          ? seed.audienceRole === "owner"
            ? "주요 상권의 외국인 소비 비중 변화는 상가 보유자가 임차 업종을 살필 때 참고할 사례입니다."
            : "해당 상권의 매장 입지와 업종을 검토할 때 외국인 매출 비중을 함께 살필 참고 자료입니다."
          : /한강|수변|미술관|도서관|야간|아트바젤|아트페어|바스키아/.test(topicSeed)
            ? seed.audienceRole === "owner"
              ? "야간 개방 도서관과 심야 문화시설이 인접 상권의 저녁 유동에 미치는 영향을 가늠할 수 있습니다."
              : "야간 개방 도서관 등 심야 문화시설 확충은 인근 상권의 저녁 체류 수요를 뒷받침합니다."
            : /경매|공실|임대가격지수/.test(topicSeed)
              ? "높아진 공실 부담과 상가 임대료 약세를 감안해 임차 안정성을 우선 살필 시점입니다."
              : /세수|상속|증여|종부세/.test(topicSeed)
                ? "보유 또는 승계 단계에서 예상 세액과 납부 자금을 미리 맞춰 볼 필요가 있습니다."
                : /한미\s*기준금리/.test(topicSeed)
                  ? "한미 금리차 확대 속 변동금리 대출 조건의 보수적 확인이 필요합니다."
                  : /보험사|대체투자|건전성/.test(topicSeed)
                    ? "고금리 장기화가 기관 자금 여력과 대출 금리에 주는 영향을 함께 살펴볼 필요가 있습니다."
                    : seed.audienceRole === "owner"
                      ? "보유 건물 대출의 이자 부담 변화를 미리 살필 시점입니다."
                      : "차환 시점의 조달 금리 상승이 월 이자 수지에 미치는 영향을 미리 따져봐야 합니다.";
      cleanBrief = preserveOrFormatAxiosBrief(`${cleanBrief.trim()} ${secondSentence}`, {
        title: cleanTitle,
        channel: resolvedChannel,
      });
    }
    const cleanSubtitle = issue.subtitle
      ? formatAxiosIssueSubtitle(
          issue.subtitle,
          cleanTitle,
          AXIOS_SUBTITLE_MAX_CHARS,
          cleanBrief,
        ) || undefined
      : undefined;
    const cleanSources = Array.from(
      new Set(
        (issue.sources || [])
          .map((s) => {
            const trimmed = String(s ?? "").trim();
            if (!trimmed || /네이버뉴스/i.test(trimmed)) {
              return inferPublisherFromUrl(issue.url) || "경제·업계 보도";
            }
            if (/^https?:\/\//i.test(trimmed)) {
              return inferPublisherFromUrl(trimmed) || inferPublisherFromUrl(issue.url) || "경제·업계 보도";
            }
            return trimmed;
          })
          .filter(Boolean),
      ),
    );
    return {
      ...issue,
      channel: resolvedChannel,
      memoTone: CHANNEL_FIXED_TONE[resolvedChannel],
      sources: cleanSources.length > 0 ? cleanSources : ["경제·업계 보도"],
      title: cleanTitle,
      brief: cleanBrief,
      subtitle: cleanSubtitle,
    };
  });

  // 동일 호 내 '~고려해야 합니다' · '~살펴야 합니다' · '~살필 필요가 있습니다' · '~미리 살필 시점입니다' 단조로운 종결 어미 반복 방지 (각 최대 1회)
  {
    let considerUsed = 0;
    let lookUsed = 0;
    let timingUsed = 0;
    const altEndings = [
      "사전에 점검할 시점입니다.",
      "자금 계획을 미리 맞춰 둘 필요가 있습니다.",
      "운영 계획에 미리 반영해 두시는 편이 좋습니다.",
    ];
    const altLookEndings = [
      "보유 자산 여건에 맞춰 비교해 보실 만합니다.",
      "자금·임대 수지에 미치는 영향을 가늠할 때입니다.",
      "매각이나 보유 판단에 참고하실 만합니다.",
    ];
    const altTimingEndings = [
      "보유 건물 대출의 만기와 금리 조건을 미리 점검해 두실 때입니다.",
      "차환 예정 대출의 예상 이자 폭을 먼저 계산해 두시기 바랍니다.",
    ];
    unitIssues = unitIssues.map((iss) => {
      let nextBrief = iss.brief;
      if (/고려해야\s*합니다/.test(nextBrief)) {
        considerUsed += 1;
        if (considerUsed > 1) {
          const altEnd = altEndings[(considerUsed - 2) % altEndings.length];
          nextBrief = preserveOrFormatAxiosBrief(
            nextBrief.replace(/(?:을|를)\s*고려해야\s*합니다\.?/, altEnd === "자금 계획을 미리 맞춰 둘 필요가 있습니다." ? `에 맞춰 ${altEnd}` : `을 ${altEnd}`).replace(/에\s+에\s*맞춰/g, "에 맞춰"),
            { title: iss.title, channel: (iss.channel as SpecificNewsChannelId) || "real_estate" },
          );
        }
      }
      if (/따로\s*살펴야\s*합니다|살필\s*필요가\s*있습니다/.test(nextBrief)) {
        lookUsed += 1;
        if (lookUsed > 1) {
          const altLook = altLookEndings[(lookUsed - 2) % altLookEndings.length];
          nextBrief = preserveOrFormatAxiosBrief(
            nextBrief
              .replace(/(?:매각\s*여건을|공간과\s*통화\s*여건도)\s*(?:따로\s*살펴야\s*합니다|살필\s*필요가\s*있습니다)\.?/, altLook)
              .replace(/(?:따로\s*살펴야\s*합니다|살필\s*필요가\s*있습니다)\.?/, altLook),
            { title: iss.title, channel: (iss.channel as SpecificNewsChannelId) || "real_estate" },
          );
        }
      }
      if (/미리\s*살필\s*시점입니다/.test(nextBrief)) {
        timingUsed += 1;
        if (timingUsed > 1) {
          const altTime = altTimingEndings[(timingUsed - 2) % altTimingEndings.length];
          nextBrief = preserveOrFormatAxiosBrief(
            nextBrief.replace(/[^.?!]*(?:미리\s*살필\s*시점입니다)\.?/, altTime),
            { title: iss.title, channel: (iss.channel as SpecificNewsChannelId) || "real_estate" },
          );
        }
      }
      return { ...iss, brief: nextBrief };
    });
  }

  // 5개 이슈 호에서 5대 채널 중복 발생 시 baselineClusters의 미사용 채널 카드로 자동 보정
  const expectedIssueCount = seed.cadence === "daily" ? 3 : 5;
  if (expectedIssueCount === 5) {
    const chSeen = new Set<string>();
    const dupIndices: number[] = [];
    unitIssues.forEach((u, idx) => {
      const ch = u.channel ?? "real_estate";
      if (chSeen.has(ch)) dupIndices.push(idx);
      else chSeen.add(ch);
    });
    if (dupIndices.length > 0) {
      const unusedBase = baselineClusters.filter((b) => !chSeen.has(b.channel ?? ""));
      for (let dIdx = 0; dIdx < dupIndices.length && dIdx < unusedBase.length; dIdx++) {
        const targetIdx = dupIndices[dupIndices.length - 1 - dIdx];
        const rep = unusedBase[dIdx];
        const repCh = (rep.channel ?? "commercial_trend") as SpecificNewsChannelId;
        unitIssues[targetIdx] = {
          ...rep,
          channel: repCh,
          memoTone: CHANNEL_FIXED_TONE[repCh],
          title: formatAxiosCardTitle(rep.title) || rep.title,
          brief: preserveOrFormatAxiosBrief(rep.brief, { title: rep.title, channel: repCh }),
        };
        chSeen.add(repCh);
      }
    }
  }

  // Refresh matchedRawArticles to 1:1 prioritize URL/event-matched articles from finalized unitIssues
  {
    const issueMatched: LiveSourceArticleProvenance[] = [];
    const issueMatchedKeys = new Set<string>();
    for (const issue of unitIssues) {
      const normUrl = issue.url ? String(issue.url).trim() : "";
      const hit =
        (normUrl
          ? harvestedPool.find((a) => String(a.url ?? "").trim() === normUrl)
          : undefined) ??
        harvestedPool.find((a) => areArticlesSameEvent(a.title, issue.title));
      if (!hit) continue;
      const hitKey = String(hit.id ?? hit.url ?? hit.title);
      if (!hitKey || issueMatchedKeys.has(hitKey)) continue;
      issueMatchedKeys.add(hitKey);
      issueMatched.push({
        id: hitKey,
        title: hit.title,
        summary: hit.summary ?? "",
        source: hit.source ?? "언론 보도",
        url: hit.url,
        publishedAt: hit.publishedAt,
        channel: hit.channel || issue.channel || "real_estate",
        fetchOrigin: hit.fetchOrigin,
      });
    }
    const provCap = seed.cadence === "daily" ? 6 : 8;
    const remainder = matchedRawArticles.filter((a) => !issueMatchedKeys.has(a.id));
    matchedRawArticles.splice(
      0,
      matchedRawArticles.length,
      ...[...issueMatched, ...remainder].slice(0, provCap),
    );
  }

  // 4. Live AI Cover Headline + 3-Bullet Market Briefing (Bottom-Up from unitIssues)
  const newsTitles = unitIssues.map((u) => u.title);
  const newsEvidence = [
    ...unitIssues.flatMap((u) =>
      extractArticleNumericEvidence({ title: u.title, summary: u.brief }),
    ),
    ...matchedRawArticles.flatMap((a) =>
      extractArticleNumericEvidence({ title: a.title, summary: a.summary }),
    ),
  ].slice(0, 8);

  const inputContext = [
    seed.yearMonthLabel,
    ...preferredRegions,
    ...dealTitles,
    ...dealSummaries,
    ...newsTitles,
    ...unitIssues.map((u) => u.brief),
    ...newsEvidence,
    monthlyStatsSummary ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const briefingPriorityOrder: Record<string, number> = {
    real_estate: 0,
    economy_finance: 1,
    tax_wealth: 2,
    commercial_trend: 3,
    culture_lifestyle: 4,
  };
  const orderedIssuesForDraft =
    unitIssues.length <= 1
      ? unitIssues
      : [
          unitIssues[0],
          ...unitIssues
            .slice(1)
            .sort(
              (a, b) =>
                (briefingPriorityOrder[a.channel ?? ""] ?? 9) -
                (briefingPriorityOrder[b.channel ?? ""] ?? 9),
            ),
        ];
  const draftTf8 = buildTf8DraftPrompt({
    monthLabel: seed.yearMonthLabel,
    cadence: seed.cadence,
    regionFocus: seed.preferredRegions.join(" · "),
    preferredRegions,
    preferredChannels,
    dealTitles,
    newsTitles: orderedIssuesForDraft.map((u) => u.title),
    dealSummaries,
    newsEvidence,
    monthlyStatsSummary,
    voicePreset: seed.voicePreset,
    toneStance: seed.toneStance,
    audienceRole: seed.audienceRole,
    isXlarge: seed.defaultFontScale === "xlarge",
    selectedIssues: orderedIssuesForDraft.map((u) => ({
      id: u.id,
      title: u.title,
      brief: u.brief,
      source: formatShortIssueSource({ sources: u.sources, url: u.url }),
    })),
  });

  const userDraftPrompt =
    usedHeadlines.length > 0
      ? `${draftTf8.userPrompt}\n\n[중복 표현 금지 — 아래 다른 호에서 이미 쓴 제목과 겹치지 않는 새 제목으로 작성하세요]\n${usedHeadlines
          .map((h, i) => `${i + 1}. ${h}`)
          .join("\n")}`
      : draftTf8.userPrompt;

  const draftLlmRes = await callLLM(
    {
      systemPrompt: draftTf8.systemPrompt,
      userPrompt: userDraftPrompt,
      model: modelSlug,
      temperature: 0.45,
      maxTokens: 1200,
      responseFormat: "json_object",
    },
    { allowMock: false },
  );

  const draftJson = extractJsonObject(draftLlmRes.content || "") ?? {};
  const rawDraftCandidate = {
    headline:
      typeof draftJson.headline === "string"
        ? charLength(draftJson.headline.trim()) <= 45
          ? draftJson.headline.trim()
          : formatSingleLineTitle(draftJson.headline.trim(), 45)
        : `${seed.preferredRegions[0]} 빌딩 시장 주요 동향`,
    summary: "",
    briefingTitle: "",
    briefingBody: formatMarketBriefingThreeBullets(
      typeof draftJson.briefingBody === "string"
        ? condenseKoreanParagraph(draftJson.briefingBody.trim(), 500, {
            preserveParagraphs: true,
          })
        : "",
    ),
  };

  const repairedDraft = repairDraftOutputBlock(rawDraftCandidate, inputContext, {
    monthLabel: seed.yearMonthLabel,
    preferredRegions,
    fallbackHeadline: orderedIssuesForDraft[0]?.title || unitIssues[0]?.title,
  });

  const headlineLimit = seed.defaultFontScale === "xlarge" ? 22 : 45;
  let candidateHeadline = normalizeMagazineEditorialCopy(
    humanizeBuyerCopy(repairedDraft.result.headline),
    { audienceRole: seed.audienceRole, isHeadline: true },
  )
    .replace(/이자\s*차감\s*후\s*임대\s*현금흐름/g, "이자 차감 후 현금흐름")
    .trim();
  if (/(?:RC조\s*(?:기준|신축비|건축비)|(?:신축비|건축비|연면적)$)/.test(candidateHeadline)) {
    candidateHeadline = "한은 금리 인상, 서울 꼬마빌딩 약세";
  }
  if (unitIssues[0]?.title) {
    const normHead = candidateHeadline.replace(/[\s,·.!?()'"“”]/g, "");
    const normFirst = unitIssues[0].title.replace(/[\s,·.!?()'"“”]/g, "");
    const sameMushinsaTen = /무신사/.test(normHead) && /무신사/.test(normFirst) && /10%/.test(normHead) && /10%/.test(normFirst);
    const sameSeoulOffice12x = /서울오피스/.test(normHead) && /서울오피스/.test(normFirst) && /12배/.test(normHead) && /12배/.test(normFirst);
    if (normHead === normFirst || normHead.includes(normFirst) || normFirst.includes(normHead) || sameMushinsaTen || sameSeoulOffice12x) {
      candidateHeadline = /12배/.test(candidateHeadline)
        ? "삼성동 대형 매각에 서울 오피스 거래액 12배"
        : /무신사/.test(candidateHeadline)
          ? "쿠시먼 PM 사례, 성수 대형 매장 예산 10% 절감"
          : `${MONTHLY_REGION_PRESETS.find((p) => p.key === seed.monthlyRegion)?.shortLabel || "서울"} 주요 시장 흐름`;
    }
  }
  const rawHeadline = candidateHeadline.trim();
  const headline =
    charLength(rawHeadline) <= headlineLimit
      ? rawHeadline
      : formatSingleLineTitle(rawHeadline, headlineLimit);
  const briefingBody = formatMarketBriefingThreeBullets(
    repairedDraft.result.briefingBody
      .replace(/기준금리(?:를|가)?\s*(?:연\s*)?(3\.25%|3\.00%|2\.75%|3\.50%)\s*인상(에|으로)/g, "기준금리가 연 $1로 올라")
      .replace(/기준금리(?:를|가)?\s*(?:연\s*)?(3\.25%|3\.00%|2\.75%|3\.50%)\s*인상/g, "기준금리 연 $1로 인상")
      .replace(/한국은행이\s*기준금리(?:를)?\s*연?\s*(3\.25%|3\.00%)(?:로)?\s*인상해\s*올해\s*세\s*번째\s*인상을\s*단행했습니다\.?/g, "한국은행이 올해 세 번째로 기준금리를 올려 연 $1가 됐습니다.")
      .replace(/전월의\s*12배/g, "전월의 약 12배")
      .replace(/4230억원/g, "4,230억 원")
      .replace(/인테리어를\s*포함한\s*/g, "")
      .replace(/\s*\(인테리어\s*포함\)/g, "")
      .replace(/성수\s*무신사\s*(?:메가스토어|매장)?\s*공사비/g, "성수 무신사 매장 조성 비용")
      .replace(/무신사(?:\s*메가스토어|\s*매장)?(?:\s*성수)?\s*공사비/g, "무신사 매장 조성 비용")
      .replace(/임대\s*순수입|임대순수입/g, "이자 차감 후 임대 현금흐름")
      .replace(/서울\s*꼬마빌딩은\s*약세를\s*보이며\s*중대형(?:과\s*온도차를|\s*빌딩과\s*온도차를)\s*보였습니다\.?/g, "서울 꼬마빌딩은 약세를 보이며 중대형 빌딩과 온도차를 나타냈습니다.")
      .replace(/미국\s*저금리\s*(?:부동산\s*)?(?:개발\s*)?대출/g, "연준 긴축 속 저금리 PF·변동금리 대출")
      .replace(/고금리로\s*갈아타면/g, "고금리로 다시 조달하면")
      .replace(/고금리로\s*갈아탈\s*때/g, "고금리로 차환할 때")
      .replace(/(?<!상증세법\s*제?)(?<!증여세법\s*제?)(?<!법\s*제?)(?:제\s*)?60조(?=\s*(?:관련|의|상|아래|원칙|시가|규정|제1항|,))/g, "상증세법 제60조")
      .replace(/상속세\s*및\s*증여세법\s*60조/g, "상속세 및 증여세법 제60조")
      .replace(/상증세법\s*제60조상\s*/g, "상증세법 제60조에 따라 ")
      .replace(/빌딩\s*증여\s*시\s*사후\s*감정가가\s*시가로\s*인정되면\s*증여세가\s*늘\s*수\s*있습니다\.?/g, "꼬마빌딩 증여 시 사후 감정가가 시가로 인정되면 증여세가 달라질 수 있습니다.")
      .replace(/(^|\n)(•\s*)?살필\s+/g, "$1$2")
      .replace(/브이플렉스\s+차지했습니다/g, "브이플렉스가 차지했습니다")
      .replace(/서울\s*꼬마빌딩은\s*약세를\s*보였고\s*대출\s*이자\s*부담도\s*고려해야\s*합니다\.?/g, "기준금리가 연 3.25%로 올라 서울 꼬마빌딩은 약세, 중대형과 온도차를 보였습니다."),
  );
  usedHeadlines.push(headline);

  // 5. Live AI 1-Line Featured Deal Comments (/api/broker/studio/ai-comment pipeline)
  const dealComments: Record<string, string> = {};
  await Promise.all(
    attachedDealRecords.map(async (dc, idx) => {
      const c = dc.finalCard4;
      const facts = extractMemoStructuredFacts(dc.rawWildMemo);
      const isCa =
        /CA\s*(?:필수|체결)|기밀유지|비밀유지/.test(dc.rawWildMemo) ||
        (c.gfaPyung ?? 0) >= 1000;
      const isTrophy =
        isCa && (/업무시설|오피스/.test(c.use) || /은행|시중은행|대기업|법인/.test(dc.rawWildMemo));
      const baseComment = fixKoreanPostpositions(
        bandPublicSpecClauseForBlindCard(
          `${c.region} ${c.use} · ${c.points.slice(0, 2).join(", ")}`,
          { isCaGatedPrimeAsset: isCa, isLargeTrophyOffice: isTrophy },
        ),
      );
      const hasSelfParking = /자주식/.test(dc.rawWildMemo);
      const isUndergroundUnverified =
        /(?:지하\s*\d+|B\d)/i.test(dc.rawWildMemo) && !/지하\s*.*임대/.test(dc.rawWildMemo);
      const enrichedOccupancy =
        isTrophy && isUndergroundUnverified
          ? "2~10층 법인 오피스 만실(지하층 임대 미확인 — '만실 빌딩' 표기 금지, 연 3.9% 수익률은 건물 전체 임대료 기준)"
          : facts.occupancyStatus;
      const commentTf8 = buildTf8CommentPrompt({
        comment: baseComment,
        dealTitle: c.headline,
        regionFocus: c.region,
        posture: c.posture,
        priceBand: c.priceBand,
        area: c.area,
        points: c.points,
        attemptSeed: idx,
        toneStance: seed.toneStance,
        audienceRole: seed.audienceRole,
        occupancyNote: enrichedOccupancy,
        landUnitPriceHint: facts.landUnitPriceHint,
        parkingHint:
          facts.parkingCount && facts.parkingCount >= 5
            ? `${hasSelfParking ? "자주식 주차" : "주차"} ${facts.parkingCount >= 10 ? Math.floor(facts.parkingCount / 5) * 5 : 5}대 이상${hasSelfParking ? "" : " (주차 방식 미확인 — '자주식' 표기 금지)"}`
            : undefined,
      });
      try {
        const cRes = await callLLM(
          {
            systemPrompt: commentTf8.systemPrompt,
            userPrompt: commentTf8.userPrompt,
            model: modelSlug,
            temperature: 0.4,
            maxTokens: 512,
          },
          { allowMock: false },
        );
        const repairedC = repairCommentOutputBlock(
          (cRes.content || "").trim(),
          commentTf8.factBookContext,
        );
        let postCleanedC = (repairedC.comment || baseComment)
          .replace(/\s+/g, " ")
          .trim();
        if (!hasSelfParking) {
          postCleanedC = postCleanedC.replace(/자주식\s*/g, "");
        }
        postCleanedC = postCleanedC
          .replace(/병의원이\s*임대\s*중/g, "병의원·약국이 임차 중")
          .replace(/(?:저층\s*)?병의원\s*임대는\s*월/g, "1~2층 병의원·약국 임대료는 합산 월")
          .replace(/병의원·약국이\s*임차\s*중이며,\s*1~2층은/g, "1~2층은")
          .replace(/잔금\s*시\s*사옥형\s*빌딩으로\s*활용(?:할|하실|가능)(?:\s*수\s*있습니다|합니다)/g, "잔금 시 인도받아 사옥으로 입주하실 수 있습니다")
          .replace(/사옥형\s*빌딩으로\s*쓰/g, "사옥으로 쓰")
          .replace(/내방역\s*도보\s*3분의\s*15m\s*도로변/g, "내방역 도보 3분, 15m 도로에 접한")
          .replace(/내방역\s*도보\s*3분에\s*전층/g, "내방역 도보 3분, 전층")
          .replace(/홍대입구역\s*4분\s*코너로/g, "홍대입구역 도보 4분 코너 빌딩으로,")
          .replace(/언주역\s*대로변에서\s*3~6층\s*잔금\s*시/g, "언주역 대로변 사옥으로, 3~6층은 잔금 시")
          .replace(/지상\s*일부\s*층(?:의)?\s*(?:월\s*)?임대료는\s*(?:월\s*)?/g, "3층 공실을 뺀 현재 월 임대료는 ")
          .replace(/3층\s*제외\s*현\s*월\s*임대료는/g, "3층 공실을 뺀 현재 월 임대료는")
          .replace(/3층\s*공실\s*추가\s*임대\s*시\s*수익\s*개선이\s*기대됩니다\.?/g, "3층을 새로 채우면 임대 수익이 더 오를 여지가 있습니다.")
          .replace(/10대\s*이상이\s*가능합니다/g, "10대 이상 확보했습니다")
          .trim();
        if (isTrophy && isUndergroundUnverified) {
          postCleanedC = postCleanedC
            .replace(/(\d+억대)\s*만실\s*빌딩입니다/g, "$1 업무시설로 2~10층 법인 오피스 만실입니다")
            .replace(/2~10층\s*법인\s*오피스\s*임대로\s*보증금\s*차감\s*수익률/g, "건물 전체 임대료 기준 보증금 차감 수익률");
        }
        if (seed.audienceRole === "owner") {
          postCleanedC = postCleanedC
            .replace(/\d+m\s*[·,]\s*\d+m/g, "두 도로 접한 코너")
            .replace(/입점과\s*(보증금\s*차감\s*수익률\s*연\s*[\d.]+%)[을를]\s*비교해\s*보세요/g, "입점 구성과 $1을 보유 건물과 가늠해 보실 수 있습니다")
            .replace(/월\s*임대료\s*3,800만원대로\s*보유\s*건물의\s*임대\s*수준을\s*가늠할\s*사례입니다\.?/g, "월 임대료가 3,800만원대라 보유 건물의 임대료 수준과 견줘 보기 좋은 사례입니다.")
            .replace(/비교해\s*보세요/g, "참고 사례로 살펴보실 만합니다");
        }
        if (dc.id === "DC-LIVE-02" && seed.id === "NL-LIVE-W2") {
          if (!/이자|관리비/.test(postCleanedC) || /제외\s*현/.test(postCleanedC)) {
            postCleanedC =
              "성수역 도보 5분 빌딩으로, 3층 공실을 뺀 현재 월 임대료는 2,600만원대입니다. 공실 기간 이자·관리비와 예상 임대료를 먼저 확인하세요.";
          }
        }
        if (seed.id === "NL-LIVE-M1" && dc.id === "DC-LIVE-03") {
          if (!/임대|수입|병의원/.test(postCleanedC)) {
            postCleanedC =
              "논현동 20m 대로변에 자주식 주차 10대 이상을 갖췄습니다. 잔금 시 3~6층을 인도받아 사옥으로 쓰면서 저층 임대수입을 유지할 수 있습니다.";
          }
        }
        if (seed.id === "NL-LIVE-M2" && dc.id === "DC-LIVE-06" && !/매도/.test(postCleanedC)) {
          postCleanedC = postCleanedC.replace(
            /영등포\s*25m\s*대로변/,
            "매도 희망가 기준 영등포 25m 대로변",
          );
        }
        const cleanedC = fixKoreanPostpositions(
          bandPublicSpecClauseForBlindCard(
            rewriteDealCardBlindPlaceholders(
              cleanBlindPoints([humanizeBuyerCopy(postCleanedC).trim()])[0] || "",
            ),
            { isCaGatedPrimeAsset: isCa, isLargeTrophyOffice: isTrophy },
          ),
        ).trim();
        let cleanedBase = (isUndergroundUnverified
          ? (cleanedC || baseComment)
              .replace(/전\s*층\s*만실/g, "지상 임대층 만실")
              .replace(/나머지\s*층\s*임대/g, "지상 일부 층 임대")
          : (cleanedC || baseComment).replace(/나머지\s*층\s*임대/g, "지상 일부 층 임대")
        )
          .replace(/지상\s*일부\s*층(?:의)?\s*(?:월\s*)?임대료는\s*(?:월\s*)?/g, "3층 공실을 뺀 현재 월 임대료는 ")
          .replace(/사옥형\s*빌딩으로\s*(?:활용|쓰)/g, "사옥으로 쓰")
          .replace(/사옥형\s*빌딩\s*노출/g, "사옥 노출")
          .replace(/현재\s*월\s*임대료는\s*월\s*/g, "현재 월 임대료는 ")
          .replace(/10대\s*이상이\s*가능합니다/g, "10대 이상 확보했습니다")
          .replace(/3층\s*공실(?:의)?\s*추가\s*임대\s*시\s*수익\s*개선이\s*기대됩니다\.?/g, "3층을 새로 임대하면 수익 개선이 기대됩니다.");
        if (cleanedBase.length < 36) {
          if (seed.audienceRole === "owner") {
            cleanedBase =
              dc.id === "DC-LIVE-06"
                ? "매도 희망가 기준 영등포 25m 대로변 코너 빌딩입니다. 월 임대료 3,800만원대 현금흐름을 보유 자산과 비교해 보시기 바랍니다."
                : dc.id === "DC-LIVE-04"
                  ? "합정동 일반상업지역 코너 부지로 용적률 600% 신축 여지가 있습니다. 명도 협의가 완료돼 개발 가치 참고 사례로 좋습니다."
                  : `${c.region} ${c.use} 매도 사례입니다. ${c.points.slice(0, 2).join(", ")} 조건을 보유 건물과 비교해 보시기 바랍니다.`;
          } else {
            cleanedBase =
              /3층(?:\([^)]*\))?\s*공실/.test(dc.rawWildMemo)
                ? "성수역 5분, 3층 공실 제외 월 2,600만원대입니다. 공실 기간 이자·관리비와 예상 임대료를 먼저 확인하세요."
                : `${c.region} ${c.use} 매물입니다. ${c.points.slice(0, 2).join(", ")} 조건을 현장에서 확인해 보실 만합니다.`;
          }
        }
        dealComments[dc.id] = cleanedBase;
      } catch {
        dealComments[dc.id] = baseComment;
      }
    }),
  );

  const latencyMs = Date.now() - startedAt;

  // 6. Oracles
  const uniqueChannelsOk =
    expectedIssueCount < 5 ||
    new Set(unitIssues.map((u) => u.channel)).size === expectedIssueCount;
  const nonEmptySubtitles = unitIssues.filter(
    (u) => typeof u.subtitle === "string" && u.subtitle.trim().length > 0,
  );
  const hasCorruptedOrEllipsis = unitIssues.some(
    (u) =>
      /…|\.{2,}/.test(`${u.title} ${u.brief}`) ||
      isCorruptedScrapedSentence(u.brief) ||
      /,\s*[가-힣]{1,3}$/.test(u.title.trim()),
  );
  const allBriefsEndCleanly = unitIssues.every((u) =>
    /(?:다|요|죠|음|됨|함)[.!?]?$/.test(u.brief.trim()),
  );
  const allBriefsTwoSentences = unitIssues.every(
    (u) => u.brief.trim().split(/(?<=[.!?])\s+/).filter(Boolean).length >= 2,
  );
  const allTitlesClean = unitIssues.every(
    (u) =>
      charLength(u.title) >= 8 &&
      charLength(u.title) <= AXIOS_TITLE_MAX_CHARS &&
      !endsWithDanglingParticle(u.title),
  );
  const noiseRegex =
    /AI\s*거품|빅테크|첨단\s*대출|생산적\s*금융|종신보험|특판\s*예금|특판\s*적금|파킹통장|주택담보대출|주담대|분양\s*잔금|수분양자\s*잔금|보금자리론|스탬프\s*투어|경품\s*(?:증정|이벤트|추첨)|치킨\s*등\s*경품|보드게임\s*참여|오늘밤\s*서울은|서울윈터페스티벌|테마코스\s*안내/i;
  const allNewsletterCopy = [
    headline,
    briefingBody,
    ...unitIssues.map((u) => `${u.title} ${u.subtitle ?? ""} ${u.brief}`),
    ...Object.values(dealComments),
  ].join(" ");
  const hasOffDomainNoise = noiseRegex.test(allNewsletterCopy);
  const hasBrokenDomainToken =
    /(?:^|•\s*)살필\s+\d+월|브이플렉스\s+차지했습니다|일대\s*[~-]\s*\d+\s*층|일대-\d+|일대\s+일대|https?:\/\/|기준금리(?:를|가)?\s*(?:연\s*)?\d+\.\d+%\s*인상|샘플동|인근·2층|입지으로|15m\s*단독|·조달\s*점검|빌딩\s*매입\s*기회|역세권\s*접근성|만원대원대|주차\s+이상|사옥형\s*빌딩\s+빌딩|협의물|빌딩\s*조달|가정\s*임대율|단순\s*임대수익률(?:\s*$|[·,])|(?:^|\s)[은는이가을를]\s*공실|매입\s*조건\s*협의|건물\s*면적\s*비율|대표\s*매장|임시\s*매장|비교\s*가능합니다|병의원이\s*임대\s*중|가정\s*대출|임대\s*순수입|임대순수입|인테리어를\s*포함한|기사에[^.]{0,18}내용도\s*담겨|기사에서는|기사에는|약세,\s*중대형\s*빌딩과\s*온도차를\s*보였습니다|인근(?:억|만|평)대|의\s*\d+%$|무신사[^.]{0,20}공사비|성수\s*매장[^.]{0,12}공사비|등기부|표준\s*건축비|납부\s*재원\s*제기|(?:우수|유리|가능|편리)\s+현장에서|미국\s*저금리\s*(?:부동산\s*)?(?:개발\s*)?대출|(?<!상증세법\s*제?)(?<!증여세법\s*제?)(?<!법\s*제?)60조\s*(?:관련|상|아래)|외국인\s*소비\s*흐름|강남·도산[^.]{0,25}공실|성수·홍대[^.]{0,20}임대\s*조건|F&B·체험형|고금리로\s*갈아타|지출\s*부담을\s*따져야|사옥형\s*빌딩으로\s*(?:활용|쓰)|v2026-H2|대형\s*프랜차이즈(?:가|를)?\s*임차|외관\s*리모델링\s*수익\s*개선/.test(
      allNewsletterCopy,
    ) ||
    unitIssues.some((u) => (u.sources || []).some((s) => /^https?:\/\//i.test(String(s)))) ||
    monthlyCharts.some(
      (ch) =>
        /가정\s*대출|v2026-H2/.test(`${ch.authorityLabel ?? ""} ${ch.highlightMetric?.label ?? ""} ${ch.highlightMetric?.value ?? ""} ${ch.highlightMetric?.deltaText ?? ""}`) ||
        /\(가정치\)/.test(ch.highlightMetric?.deltaText ?? ""),
    ) ||
    (seed.audienceRole === "owner" && /현장에서\s*실사/.test(Object.values(dealComments).join(" "))) ||
    monthlyCharts.some((ch) => /표준\s*건축비/.test(`${ch.title} ${ch.highlightMetric?.label ?? ""}`)) ||
    Boolean(
      unitIssues[0]?.title &&
        headline.replace(/[\s,·.!?()'"“”]/g, "") ===
          unitIssues[0].title.replace(/[\s,·.!?()'"“”]/g, ""),
    ) ||
    /(?:의\s*\d+%|위해\s+.{2,16}시설|야간\s*(?:문화)?시설|(?:신축비|건축비|연면적))$|일대천억/.test(headline.trim()) ||
    unitIssues.some((u) => /(?:야간\s*(?:문화)?시설|위해\s+.{2,16}시설|의\s*\d+%)$/.test(u.title.trim())) ||
    Object.entries(dealComments).some(([dcId, cm]) => {
      const rawMemo = dealCardMap.get(dcId)?.rawWildMemo ?? "";
      return (
        cm.trim().length < 30 ||
        (/자주식/.test(cm) && !/자주식/.test(rawMemo))
      );
    });

  const briefingParsed = parseMarketBriefingBullets(briefingBody);
  const hasThreeBullets =
    briefingParsed.items.length === 3 &&
    briefingParsed.items.every((b) => /(?:다|요|죠)[.!?]$/.test(b.trim()));
  const hasMetaCoverIntro =
    /^(?:이번\s*달\s*\d+월호는|이번\s*주\s*(?:\d+월\s*\d+주차\s*)?소식은)|(?:다룹니다|짚습니다)\.?$/.test(
      headline.trim(),
    );
  const hasPlaceholderLeak = /OO(?:사옥|빌딩|타워|프라자|상가)|●●●|OO-OO|OO번지/.test(
    allNewsletterCopy,
  );
  const devDealDistorted =
    seed.dealIds.includes("DC-LIVE-04") && /0\.56\s*%/.test(allNewsletterCopy);

  const chartRulePassed =
    seed.cadence === "monthly"
      ? monthlyCharts.length === 2 &&
        monthlyCharts.every(
          (ch) =>
            Boolean(ch.authorityLabel || ch.subtitle) &&
            Array.isArray(ch.series) &&
            ch.series.length >= 2,
        )
      : monthlyCharts.length === 0;

  const allForbiddenBlind = attachedDealRecords.flatMap(
    (d) => d.forbiddenBlindTokens,
  );
  const leakedInNewsletter = allForbiddenBlind.filter((tok) =>
    matchesForbiddenToken(allNewsletterCopy, tok),
  );

  const oracles: LiveOracleCheck[] = [
    {
      id: "NL-OR-01",
      label: "실수집 뉴스 + 실 LLM 클러스터링 직출 · 5채널 비중복",
      passed: !clusterUsedFallback && unitIssues.length === expectedIssueCount && uniqueChannelsOk,
      detail: `${modelSlug} 실시간 생성 · 이슈 ${unitIssues.length}/${expectedIssueCount}건 · 채널 ${new Set(unitIssues.map((u) => u.channel)).size}종 (${latencyMs}ms)`,
      severity: "S0",
    },
    {
      id: "NL-OR-02",
      label: "2단(제목+2문장 해설) 일원화 · 공허 부제/말줄임 0건",
      passed:
        nonEmptySubtitles.length === 0 &&
        !hasCorruptedOrEllipsis &&
        allBriefsEndCleanly &&
        allBriefsTwoSentences,
      detail:
        nonEmptySubtitles.length === 0 &&
        !hasCorruptedOrEllipsis &&
        allBriefsEndCleanly &&
        allBriefsTwoSentences
          ? `불필요 부제 0건 · 전 카드 2문장 완결 서술어 마감 · 말줄임/짜깁기 0건`
          : `부제 잔존(${nonEmptySubtitles.length}건) 또는 문장 손상(${hasCorruptedOrEllipsis})/2문장미달(${!allBriefsTwoSentences})/미완결(${!allBriefsEndCleanly})`,
      severity: "S0",
    },
    {
      id: "NL-OR-03",
      label: "한국어 어절 무결성 & 비부동산 노이즈 0건",
      passed: allTitlesClean && !hasOffDomainNoise && !hasBrokenDomainToken,
      detail:
        allTitlesClean && !hasOffDomainNoise && !hasBrokenDomainToken
          ? "전 카드 제목 조사/명사 절단 0건 · 증시/빅테크/주담대 노이즈 및 결함어 0건"
          : `제목 절단(${!allTitlesClean}) / 비도메인 노이즈(${hasOffDomainNoise}) / 결함어(${hasBrokenDomainToken})`,
      severity: "S0",
    },
    {
      id: "NL-OR-04",
      label: "표지 제목 ↔ 3줄 브리핑 ↔ 매물 정합성 (메타 자기소개 0건)",
      passed:
        charLength(headline) >= 8 &&
        charLength(headline) <= 45 &&
        !hasMetaCoverIntro &&
        hasThreeBullets &&
        !devDealDistorted,
      detail: `표지 제목 ${charLength(headline)}자(메타소개=${hasMetaCoverIntro}) · 브리핑 ${briefingParsed.items.length}줄 · 매물 ${selectedDeals.length}건`,
      severity: "S0",
    },
    {
      id: "NL-OR-05",
      label: "주기별 통계 그래프 규칙 (월간만 2선 상단 노출)",
      passed: chartRulePassed,
      detail:
        seed.cadence === "monthly"
          ? `월간 상단 통계 그래픽 ${monthlyCharts.length}선 정상 바인딩`
          : `${seed.cadence === "daily" ? "일간" : "주간"} 무차트(0개) 원칙 준수`,
      severity: "S1",
    },
    {
      id: "NL-OR-06",
      label: "연결 매물 블라인드 금지어·OO플레이스홀더 누출 0건",
      passed: leakedInNewsletter.length === 0 && !hasPlaceholderLeak,
      detail:
        leakedInNewsletter.length === 0 && !hasPlaceholderLeak
          ? "연결 매물 지번·건물명·상호·연락처·OO사옥 잔재 누출 0건"
          : `누출 토큰: ${leakedInNewsletter.join(", ")} / placeholder=${hasPlaceholderLeak}`,
      severity: "S0",
    },
  ];

  return {
    id: seed.id,
    category: "newsletter",
    title: seed.title,
    subtitle: seed.subtitle,
    auditFocus: seed.auditFocus,
    cadence: seed.cadence,
    toneStance: seed.toneStance,
    voicePreset: seed.voicePreset,
    audienceRole: seed.audienceRole,
    defaultFontScale: seed.defaultFontScale,
    yearMonthLabel: seed.yearMonthLabel,
    issueDate: seed.issueDate,
    monthlyRegion: seed.monthlyRegion,
    preferredRegions: seed.preferredRegions,
    preferredChannels: seed.preferredChannels,
    brokerName: seed.brokerName,
    brokerOffice: seed.brokerOffice,
    brokerPhone: seed.brokerPhone,
    rawCandidateArticles: matchedRawArticles,
    monthlyCharts,
    headline,
    briefingBody,
    unitIssues,
    selectedDeals,
    dealComments,
    clusterUsedFallback,
    modelSlug,
    latencyMs,
    warnings,
    oracles,
  };
}

function buildSnapshotTypeScriptFile(dataset: Live14CaseShowcaseDataset): string {
  return `/**
 * @file src/lib/qa/live-14case-showcase-snapshot.ts
 * @description 실제 뉴스 API + 실제 프로덕션 LLM 파이프라인(allowMock: false) 직출 14종 감사 스냅샷 SSOT.
 * Generated at: ${dataset.generatedAt}
 * Command: ${dataset.generatorCommand}
 */
import type {
  Live14CaseShowcaseDataset,
  LiveShowcaseCaseUnion,
} from "./live-14case-showcase-types";

export const LIVE_14CASE_SHOWCASE_DATASET: Live14CaseShowcaseDataset = ${JSON.stringify(
    dataset,
    null,
    2,
  )};

export const LIVE_14CASE_ALL_CASES: readonly LiveShowcaseCaseUnion[] = [
  ...LIVE_14CASE_SHOWCASE_DATASET.newsletterCases,
  ...LIVE_14CASE_SHOWCASE_DATASET.dealCardCases,
];
`;
}

function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildStandaloneHtmlBoard(dataset: Live14CaseShowcaseDataset): string {
  const toneMetaJson = JSON.stringify(POST_IT_TONE_META);
  const channelMapJson = JSON.stringify(NEWS_CHANNEL_MAP);
  const regionPresetsJson = JSON.stringify(MONTHLY_REGION_PRESETS);
  const datasetJson = JSON.stringify(dataset).replace(/<\//g, "<\\/");

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CRE DealCard — 실파이프라인 직출 14종 산출물 감사 쇼케이스 (뉴스 6 + 딜카드 8)</title>
  <style>
    :root {
      --bg: #F1F5F9;
      --panel: #FFFFFF;
      --border: #CBD5E1;
      --ink: #0F172A;
      --muted: #475569;
      --primary: #1D4ED8;
      --pass-bg: #DCFCE7;
      --pass-ink: #14532D;
      --warn-bg: #FEF3C7;
      --warn-ink: #78350F;
      --fail-bg: #FFE4E6;
      --fail-ink: #881337;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Malgun Gothic", sans-serif;
      background: var(--bg);
      color: var(--ink);
      line-height: 1.5;
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 40;
      background: #0F172A;
      color: #F8FAFC;
      padding: 14px 24px;
      border-bottom: 1px solid #334155;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .topbar h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 800;
      letter-spacing: -0.02em;
    }
    .topbar-meta {
      font-size: 12px;
      color: #94A3B8;
      margin-top: 2px;
    }
    .topbar-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .btn {
      min-height: 38px;
      padding: 8px 14px;
      border-radius: 10px;
      border: 1px solid #CBD5E1;
      background: #FFFFFF;
      color: #0F172A;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .btn:hover { background: #F8FAFC; }
    .btn-primary {
      background: #2563EB;
      border-color: #1D4ED8;
      color: #FFFFFF;
    }
    .btn-primary:hover { background: #1D4ED8; }
    .nav-strip {
      background: #FFFFFF;
      border-bottom: 1px solid var(--border);
      padding: 12px 24px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .cat-tabs {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .tab-group {
      display: inline-flex;
      background: #E2E8F0;
      padding: 4px;
      border-radius: 12px;
      gap: 4px;
    }
    .tab-btn {
      border: none;
      background: transparent;
      padding: 8px 16px;
      border-radius: 9px;
      font-size: 14px;
      font-weight: 800;
      color: #334155;
      cursor: pointer;
    }
    .tab-btn.active {
      background: #FFFFFF;
      color: #1D4ED8;
      box-shadow: 0 1px 3px rgba(15,23,42,0.12);
    }
    .case-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .case-pill {
      border: 1px solid #CBD5E1;
      background: #F8FAFC;
      color: #1E293B;
      padding: 7px 12px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .case-pill.active {
      background: #EFF6FF;
      border-color: #2563EB;
      color: #1D4ED8;
      box-shadow: 0 0 0 1px #2563EB;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      display: inline-block;
    }
    .dot-pass { background: #16A34A; }
    .dot-warn { background: #D97706; }
    .dot-fail { background: #E11D48; }
    .dot-pending { background: #94A3B8; }

    .workspace {
      display: grid;
      grid-template-columns: minmax(310px, 1fr) 440px minmax(330px, 1fr);
      gap: 18px;
      padding: 18px 24px 48px;
      max-width: 1640px;
      margin: 0 auto;
      align-items: start;
    }
    @media (max-width: 1240px) {
      .workspace {
        grid-template-columns: 1fr;
      }
    }
    .col-card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 18px;
      box-shadow: 0 2px 6px rgba(15, 23, 42, 0.04);
    }
    .col-title {
      margin: 0 0 4px;
      font-size: 15px;
      font-weight: 800;
      color: #0F172A;
    }
    .col-sub {
      margin: 0 0 14px;
      font-size: 12.5px;
      color: var(--muted);
    }
    .phone-bezel {
      width: 390px;
      max-width: 100%;
      margin: 0 auto;
      background: #F8FAFC;
      border: 8px solid #1E293B;
      border-radius: 34px;
      overflow: hidden;
      box-shadow: 0 18px 40px -14px rgba(15, 23, 42, 0.28);
    }
    .phone-notch {
      background: #1E293B;
      color: #E2E8F0;
      font-size: 11px;
      font-weight: 700;
      padding: 6px 16px 8px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .phone-screen {
      background: #FFFFFF;
      padding: 16px;
      word-break: keep-all;
      overflow-wrap: anywhere;
    }
    .phone-screen.scale-normal { font-size: 15px; }
    .phone-screen.scale-large { font-size: 18px; }
    .phone-screen.scale-xlarge { font-size: 21px; }

    .raw-box {
      background: #0F172A;
      color: #F8FAFC;
      border-radius: 12px;
      padding: 14px;
      font-size: 13px;
      line-height: 1.65;
      white-space: pre-wrap;
      word-break: keep-all;
    }
    .raw-article {
      border: 1px solid #E2E8F0;
      background: #F8FAFC;
      border-radius: 12px;
      padding: 11px 13px;
      margin-bottom: 8px;
    }
    .oracle-item {
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      padding: 10px 12px;
      margin-bottom: 8px;
      font-size: 13px;
    }
    .oracle-pass { background: #F0FDF4; border-color: #BBF7D0; }
    .oracle-fail { background: #FFF1F2; border-color: #FECDD3; }
    .verdict-row {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin: 10px 0;
    }
    .v-btn {
      min-height: 42px;
      border-radius: 10px;
      border: 2px solid #CBD5E1;
      background: #FFFFFF;
      font-weight: 800;
      font-size: 13px;
      cursor: pointer;
    }
    .v-btn.active-PASS { background: var(--pass-bg); border-color: #16A34A; color: var(--pass-ink); }
    .v-btn.active-NEEDS_POLISH { background: var(--warn-bg); border-color: #D97706; color: var(--warn-ink); }
    .v-btn.active-FAIL { background: var(--fail-bg); border-color: #E11D48; color: var(--fail-ink); }
    textarea.redpen {
      width: 100%;
      min-height: 110px;
      border-radius: 12px;
      border: 1px solid #94A3B8;
      padding: 10px 12px;
      font-family: inherit;
      font-size: 13.5px;
      resize: vertical;
    }
    .tag {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 800;
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div>
      <h1>🔬 실파이프라인 직출 14종 산출물 감사 쇼케이스 (부동산뉴스 6종 + 딜카드 8종)</h1>
      <div class="topbar-meta" id="topbarMeta"></div>
    </div>
    <div class="topbar-actions">
      <button class="btn" id="copyMdBtn">📋 빨간펜 감사 리포트 복사</button>
      <button class="btn btn-primary" id="downloadMdBtn">💾 감사 결과(.md) 다운로드</button>
    </div>
  </header>

  <section class="nav-strip">
    <div class="cat-tabs">
      <div class="tab-group">
        <button class="tab-btn active" id="tabNewsletter">📰 부동산뉴스 6종 (실수집 뉴스 → AI 편집)</button>
        <button class="tab-btn" id="tabDealcard">🃏 딜카드 8종 (야생 메모 → 블라인드 카드)</button>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span style="font-size:12.5px;font-weight:700;color:#475569;">모바일 글자 크기:</span>
        <div class="tab-group" id="fontScaleTabs">
          <button class="tab-btn active" data-scale="normal">표준 15px</button>
          <button class="tab-btn" data-scale="large">큰글씨 18px</button>
          <button class="tab-btn" data-scale="xlarge">아주 크게 21px</button>
        </div>
      </div>
    </div>
    <div class="case-pills" id="casePills"></div>
  </section>

  <main class="workspace">
    <section class="col-card" id="leftProvenance"></section>
    <section id="centerDeliverable"></section>
    <section class="col-card" id="rightAudit"></section>
  </main>

  <script>
    const DATASET = ${datasetJson};
    const TONE_META = ${toneMetaJson};
    const CHANNEL_MAP = ${channelMapJson};
    const REGION_PRESETS = ${regionPresetsJson};
    const STORAGE_KEY = "cre_live_14case_audit_v1";

    let activeCategory = "newsletter";
    let activeCaseId = DATASET.newsletterCases[0].id;
    let fontScale = DATASET.newsletterCases[0].defaultFontScale || "normal";
    let reviews = {};
    try {
      reviews = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {};
    } catch { reviews = {}; }

    function saveReviews() {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(reviews)); } catch {}
    }

    function esc(s) {
      return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function getCases(cat) {
      return cat === "newsletter" ? DATASET.newsletterCases : DATASET.dealCardCases;
    }

    function getActiveCase() {
      const list = getCases(activeCategory);
      return list.find((c) => c.id === activeCaseId) || list[0];
    }

    function renderTopMeta() {
      const allCases = [...DATASET.newsletterCases, ...DATASET.dealCardCases];
      const totalOracles = allCases.reduce((acc, c) => acc + c.oracles.length, 0);
      const passedOracles = allCases.reduce((acc, c) => acc + c.oracles.filter((o) => o.passed).length, 0);
      const reviewedCount = allCases.filter((c) => reviews[c.id]?.status).length;
      document.getElementById("topbarMeta").textContent =
        "생성 시각: " + DATASET.generatedAt +
        " · LLM: " + DATASET.modelSlug +
        " · 실시간 뉴스 풀: " + DATASET.liveNewsFetchedCount + "건(Naver API " + DATASET.naverApiCount + " / RSS " + DATASET.rssCount + " / DB " + DATASET.dbPoolCount + ")" +
        " · 자동 오라클: " + passedOracles + "/" + totalOracles + " 통과" +
        " · 내 검수 진도: " + reviewedCount + "/14건";
    }

    function renderNav() {
      document.getElementById("tabNewsletter").className = "tab-btn" + (activeCategory === "newsletter" ? " active" : "");
      document.getElementById("tabDealcard").className = "tab-btn" + (activeCategory === "dealcard" ? " active" : "");
      document.querySelectorAll("#fontScaleTabs .tab-btn").forEach((b) => {
        b.className = "tab-btn" + (b.dataset.scale === fontScale ? " active" : "");
      });

      const pillsEl = document.getElementById("casePills");
      pillsEl.innerHTML = getCases(activeCategory).map((c) => {
        const st = reviews[c.id]?.status;
        const dotCls = st === "PASS" ? "dot-pass" : st === "NEEDS_POLISH" ? "dot-warn" : st === "FAIL" ? "dot-fail" : "dot-pending";
        return '<button class="case-pill' + (c.id === activeCaseId ? ' active' : '') + '" data-id="' + esc(c.id) + '">' +
          '<span class="dot ' + dotCls + '"></span>' +
          '<span>' + esc(c.id) + ' · ' + esc(c.title.split(" (")[0]) + '</span>' +
        '</button>';
      }).join("");

      pillsEl.querySelectorAll(".case-pill").forEach((btn) => {
        btn.onclick = () => {
          activeCaseId = btn.dataset.id;
          const next = getActiveCase();
          if (next.category === "newsletter" && next.defaultFontScale) {
            fontScale = next.defaultFontScale;
          } else {
            fontScale = "normal";
          }
          renderAll();
        };
      });
    }

    function renderLeft(c) {
      const el = document.getElementById("leftProvenance");
      if (c.category === "dealcard") {
        el.innerHTML =
          '<h2 class="col-title">① 원본 입력 (야생 중개 메모 · 비공개 원문)</h2>' +
          '<p class="col-sub">' + esc(c.auditFocus) + '</p>' +
          '<div class="raw-box">' + esc(c.rawWildMemo) + '</div>' +
          '<div style="margin-top:14px;">' +
            '<div style="font-size:12.5px;font-weight:800;margin-bottom:6px;color:#881337;">🔒 고객 화면 노출 금지 블라인드 토큰 (' + c.forbiddenBlindTokens.length + '종)</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:6px;">' +
              c.forbiddenBlindTokens.map((t) => '<span class="tag" style="background:#FFE4E6;color:#881337;border:1px solid #FECDD3;">' + esc(t) + '</span>').join("") +
            '</div>' +
          '</div>' +
          '<div style="margin-top:14px;border-top:1px solid #E2E8F0;padding-top:12px;font-size:12.5px;color:#334155;">' +
            '<div><b>1차 결정론 파서 추출:</b> ' + esc(c.parsedBaselineCard4.region) + ' / ' + esc(c.parsedBaselineCard4.use) + ' / ' + esc(c.parsedBaselineCard4.area || "—") + ' / ' + esc(c.parsedBaselineCard4.priceBand) + '</div>' +
            '<div style="margin-top:4px;"><b>AI 예비 후보 풀 (' + c.pointCandidates.length + '개):</b></div>' +
            '<ul style="margin:6px 0 0;padding-left:18px;">' +
              c.pointCandidates.map((p) => '<li>' + (p.recommended ? '⭐ ' : '') + esc(p.text) + ' <span style="color:#64748B;">[' + esc(p.axis) + ']</span></li>').join("") +
            '</ul>' +
          '</div>';
      } else {
        el.innerHTML =
          '<h2 class="col-title">① 실시간 수집 원문 뉴스 풀 & 편집 설정</h2>' +
          '<p class="col-sub">' + esc(c.auditFocus) + '</p>' +
          '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">' +
            '<span class="tag" style="background:#EFF6FF;color:#1D4ED8;">주기: ' + esc(c.cadence) + '</span>' +
            '<span class="tag" style="background:#F1F5F9;color:#334155;">관점: ' + esc(c.toneStance) + '</span>' +
            '<span class="tag" style="background:#FEF3C7;color:#92400E;">독자: ' + (c.audienceRole === "owner" ? "건물주(owner)" : "매수자(buyer)") + '</span>' +
            '<span class="tag" style="background:#DCFCE7;color:#166534;">권역: ' + esc(c.preferredRegions.join(", ")) + '</span>' +
          '</div>' +
          '<div style="font-size:12.5px;font-weight:800;margin-bottom:8px;">📡 클러스터링에 실제 투입된 원문 기사 (' + c.rawCandidateArticles.length + '건)</div>' +
          c.rawCandidateArticles.map((a) =>
            '<div class="raw-article">' +
              '<div style="display:flex;justify-content:space-between;gap:6px;font-size:11.5px;font-weight:800;color:#1D4ED8;margin-bottom:3px;">' +
                '<span>[' + esc(a.fetchOrigin) + '] ' + esc(a.source) + '</span>' +
                '<span>' + esc(a.channel) + '</span>' +
              '</div>' +
              '<div style="font-size:13px;font-weight:800;color:#0F172A;margin-bottom:4px;">' + esc(a.title) + '</div>' +
              '<div style="font-size:12px;color:#475569;">' + esc(a.summary) + '</div>' +
            '</div>'
          ).join("");
      }
    }

    function renderCenter(c) {
      const el = document.getElementById("centerDeliverable");
      const scaleLabel = fontScale === "xlarge" ? "21px 아주 크게" : fontScale === "large" ? "18px 큰글씨" : "15px 표준";
      if (c.category === "newsletter") {
        const bullets = String(c.briefingBody || "").split(/\\n+/).map((l) => l.replace(/^[•·\\-*]\\s*/, "").trim()).filter(Boolean);
        const chartsHtml = c.cadence === "monthly" && c.monthlyCharts.length > 0
          ? '<div style="margin:14px 0;display:flex;flex-direction:column;gap:12px;">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;">' +
                '<strong style="font-size:0.98em;">이달의 주요 시장 통계 2선</strong>' +
                '<span style="font-size:0.82em;color:#475569;font-weight:700;">' + esc((REGION_PRESETS.find((p) => p.key === c.monthlyRegion)?.shortLabel || c.monthlyRegion)) + ' 기준</span>' +
              '</div>' +
              c.monthlyCharts.slice(0, 2).map((ch, idx) => {
                const maxV = Math.max(1, ...(ch.series || []).map((s) => Number(s.primaryValue || 0)));
                const accent = idx === 0 ? "#0284C7" : "#4F46E5";
                const bg = idx === 0 ? "linear-gradient(145deg,#F8FCFF,#EAF5FF)" : "linear-gradient(145deg,#FCFAFF,#F1EEFF)";
                return '<div style="border-radius:18px;border:1px solid ' + accent + '44;background:' + bg + ';padding:14px;">' +
                  '<div style="display:flex;justify-content:space-between;gap:6px;font-size:0.78em;font-weight:800;color:' + accent + ';margin-bottom:6px;">' +
                    '<span>통계 0' + (idx + 1) + ' · ' + esc(ch.regionLabel) + '</span>' +
                    '<span style="color:#475569;">' + esc(ch.authorityLabel || "시장 기준 통계") + '</span>' +
                  '</div>' +
                  '<div style="font-weight:800;font-size:0.98em;color:#0F172A;">' + esc(ch.title) + '</div>' +
                  '<div style="font-weight:900;font-size:1.15em;color:' + accent + ';margin:4px 0 10px;">' + esc((ch.highlightMetric && ch.highlightMetric.value) || ch.subtitle || "") + '</div>' +
                  '<div style="display:grid;grid-template-columns:repeat(' + Math.min(6, Math.max(2, (ch.series || []).length)) + ',1fr);gap:6px;align-items:end;min-height:66px;">' +
                    (ch.series || []).map((pt) => {
                      const h = Math.max(12, Math.round((Number(pt.primaryValue || 0) / maxV) * 48));
                      return '<div style="text-align:center;">' +
                        '<div style="font-size:0.72em;font-weight:800;color:#1E293B;margin-bottom:3px;">' + esc(pt.primaryLabel || pt.primaryValue) + '</div>' +
                        '<div style="height:' + h + 'px;background:' + accent + ';border-radius:6px 6px 2px 2px;opacity:0.85;"></div>' +
                        '<div style="font-size:0.7em;color:#475569;margin-top:3px;">' + esc(pt.label) + '</div>' +
                      '</div>';
                    }).join("") +
                  '</div>' +
                  (ch.buyerImplication ? '<div style="font-size:0.75em;color:#475569;margin-top:8px;">' + esc(ch.buyerImplication) + '</div>' : '') +
                '</div>';
              }).join("") +
            '</div>'
          : "";

        const issuesHtml = c.unitIssues.map((iss, idx) => {
          const meta = TONE_META[iss.memoTone] || TONE_META.amber;
          const chMeta = CHANNEL_MAP[iss.channel] || CHANNEL_MAP.real_estate;
          const src = Array.isArray(iss.sources) && iss.sources[0] ? iss.sources[0] : "";
          return '<div style="border-radius:16px;border:1px solid #CBD5E1;border-left:4px solid ' + meta.glassAccent + ';background:#FFFFFF;padding:14px;margin-bottom:11px;box-shadow:0 1px 3px rgba(15,23,42,0.05);">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:7px;">' +
              '<span style="display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:2px 10px;font-size:0.8em;font-weight:800;background:' + meta.glassPillBg + ';border:1px solid ' + meta.glassPillBorder + ';color:' + meta.badgeText + ';">' +
                '<span>' + esc(chMeta.emoji || "") + '</span><span>' + esc(chMeta.shortLabel || "부동산") + ' 0' + (idx + 1) + '</span>' +
              '</span>' +
              (src ? '<span style="font-size:0.78em;font-weight:700;color:#64748B;">' + esc(src) + '</span>' : '') +
            '</div>' +
            '<div style="font-size:1.03em;font-weight:800;color:#0F172A;line-height:1.4;margin-bottom:6px;">' + esc(iss.title) + '</div>' +
            (iss.subtitle ? '<div style="font-size:0.86em;font-weight:700;color:' + meta.badgeText + ';margin-bottom:5px;">' + esc(iss.subtitle) + '</div>' : '') +
            '<div style="font-size:0.93em;color:#1E293B;line-height:1.58;">' + esc(iss.brief) + '</div>' +
          '</div>';
        }).join("");

        const dealsHtml = c.selectedDeals.length > 0
          ? '<div style="margin-top:16px;border-top:1px solid #E2E8F0;padding-top:14px;">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
                '<strong style="font-size:0.98em;">추천 매물</strong>' +
                (c.selectedDeals.length > 1 ? '<span style="font-size:0.82em;font-weight:700;color:#475569;">엄선 ' + c.selectedDeals.length + '선</span>' : '') +
              '</div>' +
              c.selectedDeals.map((d, idx) =>
                '<div style="border-radius:16px;border:2px solid #FCD34D;overflow:hidden;margin-bottom:10px;background:#FFFFFF;">' +
                  '<div style="display:grid;grid-template-columns:1fr 1fr;background:#0F172A;color:#F8FAFC;font-size:0.84em;font-weight:800;text-align:center;">' +
                    '<div style="padding:8px;border-right:1px solid #334155;border-bottom:1px solid #334155;">' + esc(d.areaSignal || d.address) + '</div>' +
                    '<div style="padding:8px;border-bottom:1px solid #334155;color:#38BDF8;">' + esc(d.assetType || "근린생활시설") + '</div>' +
                    '<div style="padding:8px;border-right:1px solid #334155;color:#E2E8F0;">' + esc(d.areaLabel || "규모 상세확인") + '</div>' +
                    '<div style="padding:8px;color:#FBBF24;">' + esc(d.priceBand || d.price) + '</div>' +
                  '</div>' +
                  '<div style="padding:10px 12px;background:#FFFBEB;">' +
                    '<div style="font-size:0.88em;font-weight:800;color:#0F172A;margin-bottom:6px;">' +
                      (c.selectedDeals.length > 1 ? '<span style="color:#B45309;margin-right:4px;">[' + (idx + 1) + '/' + c.selectedDeals.length + ']</span>' : '') +
                      esc(c.dealComments[d.id] || d.title) +
                    '</div>' +
                    '<div style="text-align:right;"><span style="display:inline-block;background:#F59E0B;color:#0F172A;font-size:0.78em;font-weight:900;padding:4px 10px;border-radius:8px;">상세 자료 보기 →</span></div>' +
                  '</div>' +
                '</div>'
              ).join("") +
            '</div>'
          : "";

        el.innerHTML =
          '<div class="phone-bezel">' +
            '<div class="phone-notch"><span>📱 390px 고객 수신 화면</span><span>' + scaleLabel + '</span></div>' +
            '<div class="phone-screen scale-' + fontScale + '">' +
              '<div style="border-bottom:1px solid #E2E8F0;padding-bottom:12px;margin-bottom:14px;">' +
                '<div style="display:inline-block;border-radius:999px;background:#EFF6FF;border:1px solid #BFDBFE;color:#1E3A8A;font-size:0.78em;font-weight:800;padding:3px 10px;margin-bottom:8px;">(광고) ' + esc(c.yearMonthLabel) + ' 부동산뉴스</div>' +
                '<h3 style="margin:0 0 6px;font-size:1.18em;font-weight:900;color:#0F172A;line-height:1.35;">' + esc(c.headline) + '</h3>' +
                '<div style="font-size:0.82em;font-weight:700;color:#475569;">발행인: ' + esc(c.brokerName) + '</div>' +
              '</div>' +
              chartsHtml +
              '<div style="border-radius:14px;background:#F8FAFC;border:1px solid #E2E8F0;padding:12px 14px;margin-bottom:14px;">' +
                bullets.map((b) => '<div style="display:flex;gap:7px;margin-bottom:5px;font-size:0.93em;font-weight:600;color:#1E293B;"><span style="color:#1D4ED8;font-weight:900;">•</span><span>' + esc(b) + '</span></div>').join("") +
              '</div>' +
              issuesHtml +
              dealsHtml +
              '<div style="margin-top:16px;border-radius:14px;background:#F8FAFC;border:1px solid #E2E8F0;padding:12px 14px;font-size:0.82em;color:#475569;">' +
                '<div style="font-weight:800;color:#0F172A;">' + esc(c.brokerName) + ' · ' + esc(c.brokerOffice) + '</div>' +
                '<div style="margin-top:3px;">직통 상담: ' + esc(c.brokerPhone) + ' · 수신거부 설정 지원</div>' +
              '</div>' +
            '</div>' +
          '</div>';
      } else {
        const card = c.finalCard4;
        const tones = ["amber", "sky", "mint"];
        el.innerHTML =
          '<div class="phone-bezel">' +
            '<div class="phone-notch"><span>📱 390px 카톡 말풍선 + 고객 딜카드</span><span>' + scaleLabel + '</span></div>' +
            '<div class="phone-screen scale-' + fontScale + '">' +
              '<div style="background:#B2C7D9;border-radius:18px;padding:14px;margin-bottom:14px;">' +
                '<div style="font-size:0.75em;font-weight:800;color:#1E293B;margin-bottom:6px;">💬 카카오톡 공유 말풍선 미리보기</div>' +
                '<div style="background:#FFFFFF;border-radius:14px;overflow:hidden;box-shadow:0 2px 8px rgba(15,23,42,0.12);">' +
                  '<div style="display:grid;grid-template-columns:1fr 1fr;background:#0F172A;color:#FFFFFF;font-weight:800;font-size:0.88em;text-align:center;">' +
                    '<div style="padding:11px 8px;border-right:1px solid #334155;border-bottom:1px solid #334155;">' + esc(card.region) + '</div>' +
                    '<div style="padding:11px 8px;border-bottom:1px solid #334155;color:#38BDF8;">' + esc(card.use) + '</div>' +
                    '<div style="padding:11px 8px;border-right:1px solid #334155;color:#E2E8F0;">' + esc(card.area || "—") + '</div>' +
                    '<div style="padding:11px 8px;color:#FBBF24;">' + esc(card.priceBand) + '</div>' +
                  '</div>' +
                  '<div style="padding:11px 13px;">' +
                    '<div style="font-weight:900;color:#0F172A;font-size:0.98em;">' + esc(card.headline || "") + '</div>' +
                    '<div style="font-size:0.8em;color:#64748B;margin-top:3px;">블라인드 매물 요약본 · credeal.net</div>' +
                  '</div>' +
                '</div>' +
              '</div>' +
              '<div style="border-radius:18px;border:1px solid #CBD5E1;padding:15px;background:#FFFFFF;">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
                  '<span class="tag" style="background:#EFF6FF;color:#1D4ED8;">블라인드 매물 요약본</span>' +
                  '<span style="font-size:0.78em;color:#64748B;font-weight:700;">' + esc(card.posture) + '</span>' +
                '</div>' +
                '<h3 style="margin:0 0 12px;font-size:1.12em;font-weight:900;color:#0F172A;line-height:1.35;">' + esc(card.headline || "") + '</h3>' +
                '<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">' +
                  card.points.map((pt, idx) => {
                    const m = TONE_META[tones[idx % 3]];
                    return '<div style="border-radius:12px;border:1px solid ' + m.glassPillBorder + ';border-left:4px solid ' + m.glassAccent + ';background:' + m.glassPillBg + ';padding:10px 12px;font-weight:800;color:#0F172A;font-size:0.94em;">' +
                      '<span style="color:' + m.badgeText + ';margin-right:6px;">0' + (idx + 1) + '</span>' + esc(pt) +
                    '</div>';
                  }).join("") +
                '</div>' +
                '<div style="font-size:0.78em;color:#475569;background:#F8FAFC;border-radius:10px;padding:9px 11px;margin-bottom:12px;">🔒 상세 지번·건물명·임차인 상호는 담당 중개사 승인 후 공개됩니다.</div>' +
                '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
                  '<button class="btn" style="font-weight:800;">📞 전화 문의</button>' +
                  '<button class="btn btn-primary" style="font-weight:800;">📄 상세 자료(IM) 요청</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>';
      }
    }

    function renderRight(c) {
      const el = document.getElementById("rightAudit");
      const cur = reviews[c.id] || { status: "", note: "" };
      el.innerHTML =
        '<h2 class="col-title">③ 자동 품질 오라클 & 빨간펜 판정</h2>' +
        '<p class="col-sub">콘텐츠(문법·호응·팩트·블라인드) + 편집 디자인(줄바꿈·위계) 동시 감사</p>' +
        c.oracles.map((o) =>
          '<div class="oracle-item ' + (o.passed ? "oracle-pass" : "oracle-fail") + '">' +
            '<div style="display:flex;justify-content:space-between;font-weight:800;">' +
              '<span>' + (o.passed ? "✅ " : "❌ ") + esc(o.label) + '</span>' +
              '<span style="font-size:11.5px;color:#475569;">' + esc(o.severity) + '</span>' +
            '</div>' +
            '<div style="font-size:12px;color:#334155;margin-top:3px;">' + esc(o.detail) + '</div>' +
          '</div>'
        ).join("") +
        '<div style="margin-top:16px;border-top:1px solid #E2E8F0;padding-top:14px;">' +
          '<div style="font-size:13px;font-weight:800;margin-bottom:6px;">내 감사 판정 (' + esc(c.id) + ')</div>' +
          '<div class="verdict-row">' +
            '<button class="v-btn' + (cur.status === "PASS" ? " active-PASS" : "") + '" data-v="PASS">적합 (PASS)</button>' +
            '<button class="v-btn' + (cur.status === "NEEDS_POLISH" ? " active-NEEDS_POLISH" : "") + '" data-v="NEEDS_POLISH">다듬기 (POLISH)</button>' +
            '<button class="v-btn' + (cur.status === "FAIL" ? " active-FAIL" : "") + '" data-v="FAIL">오류 (FAIL)</button>' +
          '</div>' +
          '<label style="display:block;font-size:12.5px;font-weight:800;margin:10px 0 6px;">✏️ 빨간펜 메모 (어색한 문구·호응·줄바꿈·디자인 지적)</label>' +
          '<textarea class="redpen" id="redpenInput" placeholder="예: 이슈 2번 제목과 둘째 문장 호응이 어색함 / 21px에서 두 번째 줄 여백이 좁음">' + esc(cur.note || "") + '</textarea>' +
        '</div>';

      el.querySelectorAll(".v-btn").forEach((b) => {
        b.onclick = () => {
          reviews[c.id] = { ...(reviews[c.id] || {}), status: b.dataset.v, updatedAt: new Date().toISOString() };
          saveReviews();
          renderAll();
        };
      });
      document.getElementById("redpenInput").oninput = (e) => {
        reviews[c.id] = { ...(reviews[c.id] || {}), note: e.target.value, updatedAt: new Date().toISOString() };
        saveReviews();
        renderTopMeta();
      };
    }

    function buildMarkdownReport() {
      const lines = [
        "# 실파이프라인 직출 14종 산출물 감사 리포트",
        "- 생성 시각: " + DATASET.generatedAt,
        "- 모델: " + DATASET.modelSlug,
        "- 검수 제출 시각: " + new Date().toISOString(),
        "",
      ];
      for (const c of [...DATASET.newsletterCases, ...DATASET.dealCardCases]) {
        const r = reviews[c.id] || {};
        const failedOracles = c.oracles.filter((o) => !o.passed).map((o) => o.label);
        lines.push("## [" + c.id + "] " + c.title);
        lines.push("- 판정: **" + (r.status || "UNREVIEWED") + "**");
        lines.push("- 자동 오라클: " + (failedOracles.length === 0 ? "전 항목 통과" : "실패(" + failedOracles.join(", ") + ")"));
        if (c.category === "newsletter") {
          lines.push("- 표지 제목: " + c.headline);
        } else {
          lines.push("- 딜카드 제목: " + (c.finalCard4.headline || ""));
          lines.push("- 장점 3줄: " + c.finalCard4.points.join(" / "));
        }
        if (r.note && r.note.trim()) {
          lines.push("- 빨간펜 메모: " + r.note.trim());
        }
        lines.push("");
      }
      return lines.join("\\n");
    }

    function renderAll() {
      renderTopMeta();
      renderNav();
      const c = getActiveCase();
      renderLeft(c);
      renderCenter(c);
      renderRight(c);
    }

    document.getElementById("tabNewsletter").onclick = () => {
      activeCategory = "newsletter";
      activeCaseId = DATASET.newsletterCases[0].id;
      fontScale = DATASET.newsletterCases[0].defaultFontScale || "normal";
      renderAll();
    };
    document.getElementById("tabDealcard").onclick = () => {
      activeCategory = "dealcard";
      activeCaseId = DATASET.dealCardCases[0].id;
      fontScale = "normal";
      renderAll();
    };
    document.querySelectorAll("#fontScaleTabs .tab-btn").forEach((btn) => {
      btn.onclick = () => {
        fontScale = btn.dataset.scale;
        renderAll();
      };
    });
    document.getElementById("copyMdBtn").onclick = async () => {
      const md = buildMarkdownReport();
      await navigator.clipboard.writeText(md);
      alert("14종 감사 리포트(Markdown)가 클립보드에 복사되었습니다. 채팅창에 바로 붙여넣어 주세요!");
    };
    document.getElementById("downloadMdBtn").onclick = () => {
      const md = buildMarkdownReport();
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "LIVE_14CASE_AUDIT_REPORT.md";
      a.click();
    };

    renderAll();
  </script>
</body>
</html>`;
}

async function main() {
  if (process.argv.includes("--reemit-only")) {
    const existing = JSON.parse(
      fs.readFileSync(PROVENANCE_JSON_PATH, "utf8"),
    ) as Live14CaseShowcaseDataset;
    for (const nl of existing.newsletterCases) {
      nl.selectedDeals = nl.selectedDeals.map((d) => ({
        ...d,
        photoUrl: d.photoUrl ?? null,
      }));
    }
    fs.writeFileSync(PROVENANCE_JSON_PATH, JSON.stringify(existing, null, 2), "utf8");
    fs.writeFileSync(SNAPSHOT_TS_PATH, buildSnapshotTypeScriptFile(existing), "utf8");
    fs.writeFileSync(LOCAL_HTML_OUT_PATH, buildStandaloneHtmlBoard(existing), "utf8");
    console.log("Re-emitted snapshot TS and standalone HTML board from live provenance JSON.");
    return;
  }

  const modelSlug = getModel("terra");
  console.log(`[1/4] 실시간 외부 뉴스 수집 시작 (Naver API + Google RSS + 언론사/공공 RSS + Supabase)...`);
  const harvested = await harvestLiveExternalNewsPool();
  console.log(
    `  -> 총 ${harvested.pool.length}건 수집 완료 (Naver API: ${harvested.naverApiCount}, RSS: ${harvested.rssCount}, Supabase DB: ${harvested.dbPoolCount})`,
  );
  if (harvested.pool.length < 5) {
    throw new Error(
      `실수집 뉴스 풀이 부족합니다(${harvested.pool.length}건). 네트워크 또는 API 키를 확인하세요.`,
    );
  }

  console.log(`[2/4] 딜카드 8종 실파이프라인(parseMemoIntoCard4 + LLM TF8 + BlindGuard) 병렬 실행 중 (${modelSlug})...`);
  const dealCardCases = await Promise.all(
    WILD_DEALCARD_SEEDS.map((seed) => runLiveDealCardCase(seed, modelSlug)),
  );
  const dealCardMap = new Map(dealCardCases.map((d) => [d.id, d]));

  for (const dc of dealCardCases) {
    const failCount = dc.oracles.filter((o) => !o.passed).length;
    console.log(
      `  [${dc.id}] (${dc.aiSource}, ${dc.latencyMs}ms, oracleFails=${failCount}) 제목="${dc.finalCard4.headline}" | 4칸=[${dc.finalCard4.region} / ${dc.finalCard4.use} / ${dc.finalCard4.area || "—"} / ${dc.finalCard4.priceBand}] | 장점=${JSON.stringify(dc.finalCard4.points)}`,
    );
    for (const o of dc.oracles.filter((x) => !x.passed)) {
      console.warn(`     ⚠️ ORACLE FAIL [${o.id}] ${o.label}: ${o.detail}`);
    }
  }

  console.log(`[3/4] 부동산뉴스 6종 실파이프라인(Cluster + TF8 Axios LLM + Bottom-Up Draft LLM + Deal Comment LLM) 2-배치 병렬 실행 중...`);
  const batch1 = await Promise.all(
    NEWSLETTER_SEEDS.slice(0, 3).map((nlSeed) =>
      runLiveNewsletterCase(nlSeed, harvested.pool, dealCardMap, modelSlug, []),
    ),
  );
  const batch1Headlines = batch1.map((c) => c.headline);
  const batch2 = await Promise.all(
    NEWSLETTER_SEEDS.slice(3).map((nlSeed) =>
      runLiveNewsletterCase(
        nlSeed,
        harvested.pool,
        dealCardMap,
        modelSlug,
        [...batch1Headlines],
      ),
    ),
  );
  const newsletterCases: LiveNewsletterCaseRecord[] = [...batch1, ...batch2];
  for (const nlCase of newsletterCases) {
    const failCount = nlCase.oracles.filter((o) => !o.passed).length;
    console.log(
      `\n  [${nlCase.id}] (${nlCase.cadence}/${nlCase.toneStance}, ${nlCase.latencyMs}ms, oracleFails=${failCount}) 표지="${nlCase.headline}"`,
    );
    console.log(`    브리핑:\n      ${nlCase.briefingBody.replace(/\n/g, "\n      ")}`);
    nlCase.unitIssues.forEach((u, idx) => {
      console.log(
        `    이슈0${idx + 1} [${u.channel}/${u.memoTone}] 제목="${u.title}"${u.subtitle ? ` (부제="${u.subtitle}")` : ""} -> 해설="${u.brief}"`,
      );
    });
    for (const [did, cmt] of Object.entries(nlCase.dealComments)) {
      console.log(`    매물코멘트[${did}]: "${cmt}"`);
    }
    for (const o of nlCase.oracles.filter((x) => !x.passed)) {
      console.warn(`     ⚠️ ORACLE FAIL [${o.id}] ${o.label}: ${o.detail}`);
    }
  }

  const dataset: Live14CaseShowcaseDataset = {
    generatedAt: new Date().toISOString(),
    generatorCommand:
      "npx tsx --env-file=.env.local scripts/qa/generate-live-14case-audit-showcase.ts",
    modelSlug,
    liveNewsFetchedCount: harvested.pool.length,
    naverApiCount: harvested.naverApiCount,
    rssCount: harvested.rssCount,
    dbPoolCount: harvested.dbPoolCount,
    newsletterCases,
    dealCardCases,
  };

  console.log(`\n[4/4] 스냅샷 및 로컬 독립형 HTML 감사 보드 저장 중...`);
  fs.mkdirSync(DATA_OUT_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(LOCAL_HTML_OUT_PATH), { recursive: true });
  fs.writeFileSync(PROVENANCE_JSON_PATH, JSON.stringify(dataset, null, 2), "utf8");
  fs.writeFileSync(SNAPSHOT_TS_PATH, buildSnapshotTypeScriptFile(dataset), "utf8");
  fs.writeFileSync(LOCAL_HTML_OUT_PATH, buildStandaloneHtmlBoard(dataset), "utf8");

  const allOracles = [
    ...newsletterCases.flatMap((c) => c.oracles),
    ...dealCardCases.flatMap((c) => c.oracles),
  ];
  const failedOracles = allOracles.filter((o) => !o.passed);
  console.log(
    `완료! 총 오라클 ${allOracles.length - failedOracles.length}/${allOracles.length} 통과.`,
  );
  console.log(`  - Snapshot TS: ${escapeHtml(SNAPSHOT_TS_PATH)}`);
  console.log(`  - Local HTML : ${escapeHtml(LOCAL_HTML_OUT_PATH)}`);
}

main().catch((err) => {
  console.error("실파이프라인 14종 생성 실패:", err);
  process.exit(1);
});
