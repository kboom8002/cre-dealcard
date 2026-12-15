/**
 * @file scripts/qa/generate-live-v2-holdout-showcase.ts
 * @description Live Pipeline 테스트 고도화 v2 — Layer 1 Cold Holdout (미지 14종) 실시간 생성 & L0+L1 자가감사 러너.
 *
 * 원칙:
 *   1) 시드별 하드코딩 분기(`if (seed.id === ...)`) ZERO — 100% 프로덕션 SSOT 모듈만 호출.
 *   2) 적대적 경품/비부동산 기사 4종(`ADV-PROMO-01~04`)을 실시간 필터에 통과시켜 4/4 차단 입증.
 *   3) `--only=DC-GEN2-04,NL-GEN2-M2` 옵션 지원: 실패 케이스만 재생성 후 전체 L0·L1 재판정 가능.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import * as dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import { callLLM } from "@/ai/llm-client";
import { getModel } from "@/ai/model-selector";
import {
  buildDealCardCopyPrompt,
  buildDealCardCopyRepairPrompt,
  rewriteDealCardBlindPlaceholders,
} from "@/ai/prompts/broker-deal-card";
import {
  buildTf8CommentPrompt,
  repairCommentOutputBlock,
} from "@/ai/prompts/magazine-taskflow";
import {
  buildV7HolisticEditionPrompt,
  buildV7PinpointRepairPrompt,
  finalizeV7HolisticEdition,
  type V7HolisticEditionOutput,
} from "@/ai/prompts/magazine-newsroom-v7";
import { buildPublicDataCreStories } from "@/domain/magazine/public-data-stories";
import { runUnifiedNewsroomEdition } from "@/domain/magazine/newsroom-engine";
import { formatReferenceLineLegend, sanitizeBlindDealTitleV9 } from "@/domain/magazine/visual-budget-v9";
import { enrichPoolWithEventDossiers } from "@/domain/magazine/event-dossier";
import {
  DealCardCopyLLMOutputSchema,
  type DealCardCopyLLMOutput,
} from "@/ai/schemas/broker-deal-card";
import {
  AxiosClusterOutputSchema,
  AxiosIssueItemSchema,
} from "@/ai/schemas/magazine-taskflow";
import { safeParseAIResponse } from "@/ai/utils/ai-response-parser";
import type { AssignableDealItem } from "@/components/magazine-editor/DealSlotAssigner";
import { parseRSSItems } from "@/domain/external/market-crawlers";
import { cleanNewsText, computeNewsImportance } from "@/domain/external/naver-search";
import { expandRegionKeywords, normalizePreferredChannels, normalizePreferredRegions } from "@/domain/magazine/broker-preferences";
import {
  CHANNEL_FIXED_TONE,
  POST_IT_TONES,
  charLength,
  clusterArticlesIntoFiveIssues,
  condenseKoreanParagraph,
  extractArticleNumericEvidence,
  formatAxiosCardTitle,
  formatAxiosTwoLineBrief,
  formatMarketBriefingThreeBullets,
  formatShortIssueSource,
  formatSingleLineTitle,
  humanizeBuyerCopy,
  isBodylessNewsStub,
  parseMarketBriefingBullets,
} from "@/domain/magazine/issue-clustering";
import {
  MONTHLY_REGION_PRESETS,
  type MonthlyRegionKey,
} from "@/domain/magazine/monthly-stats-charts";
import {
  REGION_DISTRICT_KEYWORDS,
  REGION_SIGUNGU_CODES,
  buildDefaultMonthlyGraphicPair,
  hydrateMonthlyChartsFromDbRows,
  hydrateMonthlyChartsFromRpcRows,
  resolveMonthlyGraphicPair,
  resolveMonthlyTxWindowEndDateExclusive,
  resolveMonthlyTxWindowStartDate,
  type BokBaseRateHistoryPoint,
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
  isArticleFreshForCadence,
  isCreRelevantArticle,
  isFactlessOrUnderSpecifiedStub,
  resolveNewsChannel,
  type NewsChannelId,
  type NewsPoolItem,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import {
  finalizeNewsletterDealCommentSSOT,
  normalizeNewsletterDealAreaLabel,
} from "@/domain/magazine/deal-bridge-composer";
import {
  finalizeAndSelfCriticDraftCoverV3,
  finalizeAndSelfCriticIssueCardsV3,
} from "@/domain/magazine/edition-pipeline-v3";
import type { AxiosUnitIssue, MonthlyRegionalChart } from "@/domain/magazine/types";
import { getCapRateBenchmark } from "@/domain/ontology/market-defaults";
import {
  finalizeDealCardCopyLine,
  selectNonRedundantDealCardPoints,
} from "@/lib/deal-card/ai-copy-finalize";
import { DEAL_CARD_POINT_AXES, type DealCardPointAxis } from "@/lib/deal-card/ai-copy-schema";
import { cleanBlindPoints } from "@/lib/deal-card/blind-guard";
import { resolveCanonicalDealSummary } from "@/lib/deal-card/canonical-summary";
import type { Card4Data } from "@/lib/deal-card/card4-schema";
import {
  DEAL_CARD_HEADLINE_MAX,
  GENERIC_POINT_FALLBACKS,
  countDealCardChars,
  deriveDealCardHeadline,
  repairDealCardPoints,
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
  loadCadenceDigestContext,
  loadStratifiedExternalNewsPool,
} from "@/lib/magazine/external-news-service";
import { filterPoolForExternalLlmInput } from "@/domain/magazine/publish-rights-gate";
import {
  classifyNewsLicenseKind,
  detectCompetitorPrArticle,
  extractStructuredFactAtoms,
} from "@/domain/magazine/fact-atoms";
import { previousMonthKst, toKstDate } from "@/lib/magazine/kst";
import {
  buildEventClusterId,
  isTruncatedHeadline,
} from "@/domain/external/fact-card-extractor";
import type {
  Live14CaseShowcaseDataset,
  LiveDealCardCaseRecord,
  LiveNewsletterCaseRecord,
  LiveOracleCheck,
  LiveSourceArticleProvenance,
} from "@/lib/qa/live-14case-showcase-types";
import {
  lintDealCardRecordV2,
  lintLiveDatasetV2,
  lintNewsletterRecordV2,
  selectSmartCouncilSubset,
} from "@/lib/qa/live-pipeline-v2-linter";
import {
  loadVerifiedIssueAtoms,
  loadVerifiedMasterEnsemble,
} from "@/domain/magazine/v10-ensemble-repository";
import { assembleBrokerEditionFromEnsemble } from "@/domain/magazine/v10-realtime-assembler";
import {
  normalizeV10EnsembleRegionKey,
  resolvePeriodKeyForCadence,
} from "@/domain/magazine/v10-ensemble-types";
import { createServiceClient } from "@/lib/supabase/service";
import { POSTURE_LABELS } from "@/lib/ux/lexicon";
import {
  ADVERSARIAL_PROMO_SAMPLES,
  GEN2_DEAL_CARD_SEEDS,
  GEN2_NEWSLETTER_SEEDS,
  type Gen2DealCardSeed,
  type Gen2NewsletterSeed,
} from "./live-v2-cold-holdout-seeds";

const ROOT = path.resolve(__dirname, "..", "..");
const DATA_OUT_DIR = path.join(ROOT, ".data", "qa-live-showcase");
const DATASET_JSON_PATH = path.join(DATA_OUT_DIR, "live-v2-gen2-dataset.json");
const REPORT_MD_PATH = path.join(DATA_OUT_DIR, "LIVE_V2_L0_L1_REPORT.md");
const SNAPSHOT_TS_PATH = path.join(ROOT, "src", "lib", "qa", "live-v2-gen2-snapshot.ts");

const AXIS_SET = new Set<string>(DEAL_CARD_POINT_AXES);

function parseOnlyIds(argv: string[]): Set<string> | null {
  for (const arg of argv) {
    if (arg.startsWith("--only=")) {
      const ids = arg
        .slice("--only=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (ids.length > 0) return new Set(ids);
    }
  }
  return null;
}

function stableUrlId(prefix: string, link: string): string {
  return `${prefix}-${createHash("sha256").update(link).digest("base64url").slice(0, 16)}`;
}

function normalizePointAxis(raw: unknown, fallbackIdx: number): DealCardPointAxis {
  if (typeof raw === "string" && AXIS_SET.has(raw.trim())) {
    return raw.trim() as DealCardPointAxis;
  }
  return DEAL_CARD_POINT_AXES[fallbackIdx % DEAL_CARD_POINT_AXES.length];
}

function inferAxisFromText(text: string, fallbackIdx: number): DealCardPointAxis {
  if (/수익률|월세|임대수익|평균\s*상회|수지/.test(text)) return "yield";
  if (/만실|임차|입주|명도|카페|은행|병원|의원|약국|매장|세입자/.test(text)) return "tenant";
  if (/역\s*도보|역세권|상권|배후|접근성|유동/.test(text)) return "location";
  if (/코너|각지|대로변|접면|가시성|간판|m\s|양면/.test(text)) return "scarcity";
  if (/신축|준공|리모델링|올수리|승강기|주차|층고|테라스|자주식/.test(text)) return "building";
  if (/사옥|용적률|증축|토지|평당|개발|전환|활용/.test(text)) return "value";
  return DEAL_CARD_POINT_AXES[fallbackIdx % DEAL_CARD_POINT_AXES.length];
}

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

interface HarvestedArticle extends NewsPoolItem {
  fetchOrigin: LiveSourceArticleProvenance["fetchOrigin"];
}

async function harvestLiveExternalNewsPool(): Promise<{
  pool: HarvestedArticle[];
  naverApiCount: number;
  rssCount: number;
  dbPoolCount: number;
  adversarialBlockedCount: number;
  adversarialTotalCount: number;
}> {
  const collected: HarvestedArticle[] = [];
  const seenUrls = new Set<string>();
  let naverApiCount = 0;
  let rssCount = 0;
  let dbPoolCount = 0;

  let adversarialBlockedCount = 0;
  for (const adv of ADVERSARIAL_PROMO_SAMPLES) {
    if (!isCreRelevantArticle({ title: adv.title, summary: adv.summary })) {
      adversarialBlockedCount += 1;
    }
  }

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
              const pubMs =
                typeof item.pubDate === "string" ? Date.parse(item.pubDate) : NaN;
              const publishedAt = Number.isFinite(pubMs)
                ? new Date(pubMs).toISOString()
                : undefined;
              if (!isArticleFreshForCadence(publishedAt, "monthly")) continue;
              if (!desc || isBodylessNewsStub({ title, summary: desc })) continue;
              if (/(?:\.\.\.|…)\s*$/.test(title) || isFactlessOrUnderSpecifiedStub(title, desc)) continue;
              if (!isCreRelevantArticle({ title, summary: desc, url: link })) continue;
              seenUrls.add(link);
              const ch = resolveNewsChannel({
                channel: target.channel,
                topic: target.topic,
                title,
                summary: desc,
              });
              naverApiCount += 1;
              collected.push({
                id: stableUrlId("live", link),
                title,
                summary: desc,
                source: inferPublisherFromUrl(link) || "경제·업계 보도",
                url: link,
                ...(publishedAt ? { publishedAt } : {}),
                sentiment: inferCreArticleSentiment({ title, summary: desc }),
                importance_score: computeNewsImportance(title, desc, target.score),
                topic: target.topic,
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
          `${target.query} when:35d`,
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
            const publishedAt = Number.isFinite(pubMs)
              ? new Date(pubMs).toISOString()
              : undefined;
            if (!isArticleFreshForCadence(publishedAt, "monthly")) continue;
            const parts = item.title.split(/\s+-\s+/);
            const press = parts.length > 1 ? parts.pop()!.trim() : "경제·업계 보도";
            const cleanTitle = parts.join(" - ").trim() || item.title;
            const rawDesc =
              item.description && item.description !== item.title
                ? item.description.slice(0, 240)
                : "";
            if (!rawDesc || isBodylessNewsStub({ title: cleanTitle, summary: rawDesc })) continue;
            if (/(?:\.\.\.|…)\s*$/.test(cleanTitle)) continue;
            if (!hasStrongCreOrChannelSignal({ title: cleanTitle, summary: rawDesc, topic: target.topic, url: item.link })) {
              continue;
            }
            if (!isCreRelevantArticle({ title: cleanTitle, summary: rawDesc, url: item.link })) continue;
            seenUrls.add(item.link);
            const ch = resolveNewsChannel({
              channel: target.channel,
              topic: target.topic,
              title: cleanTitle,
              summary: rawDesc,
              source: press,
            });
            rssCount += 1;
            collected.push({
              id: stableUrlId("rss", item.link),
              title: cleanTitle,
              summary: rawDesc,
              source: inferPublisherFromUrl(item.link) || press,
              url: item.link,
              ...(publishedAt ? { publishedAt } : {}),
              sentiment: inferCreArticleSentiment({ title: cleanTitle, summary: rawDesc }),
              importance_score: target.score,
              topic: target.topic,
              channel: ch,
              fetchOrigin: "google_rss",
            });
          }
        }
      } catch {
        // ignore RSS timeout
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
          const publishedAt = Number.isFinite(pubMs)
            ? new Date(pubMs).toISOString()
            : undefined;
          if (!isArticleFreshForCadence(publishedAt, "monthly")) continue;
          if (isBodylessNewsStub({ title: item.title, summary: item.description })) {
            continue;
          }
          if (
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
    const dbArticles = await loadStratifiedExternalNewsPool({
      cadence: "monthly",
      preferredRegions: [
        "강남구",
        "서초구",
        "용산구",
        "성수·서울숲",
        "마포구",
        "강동구",
        "여의도",
        "송파구",
      ],
      limit: 100,
    });
    for (const dbItem of dbArticles) {
      if (!isNonCuratedLiveArticle(dbItem)) continue;
      const key = String(dbItem.url || dbItem.id || dbItem.title).trim();
      if (!key || seenUrls.has(key)) continue;
      if (!isCreRelevantArticle(dbItem)) continue;
      if (isBodylessNewsStub(dbItem)) continue;
      if (!isArticleFreshForCadence(dbItem.publishedAt, "monthly")) continue;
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

  return {
    pool: collected,
    naverApiCount,
    rssCount,
    dbPoolCount,
    adversarialBlockedCount,
    adversarialTotalCount: ADVERSARIAL_PROMO_SAMPLES.length,
  };
}

async function fetchLiveMonthlyChartsForRegion(
  regionKey: MonthlyRegionKey,
  yearMonth: string,
  audienceRole: "owner" | "buyer" = "buyer",
  includeConstructionCostChart = true,
): Promise<MonthlyRegionalChart[]> {
  const { pair } = resolveMonthlyGraphicPair("molit_bok");
  try {
    const supabase = createServiceClient();
    const keywords = REGION_DISTRICT_KEYWORDS[regionKey] ?? REGION_DISTRICT_KEYWORDS.gbd;
    const sigunguCodes = REGION_SIGUNGU_CODES[regionKey] ?? REGION_SIGUNGU_CODES.gbd;
    const windowStartDate = resolveMonthlyTxWindowStartDate(yearMonth, 6);
    const windowEndDateExcl = resolveMonthlyTxWindowEndDateExclusive(yearMonth);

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

    const [txRes, rentalRes, commRes, bokBaseRes, bokRes] = await Promise.all([
      supabase
        .from("external_transactions")
        .select(
          "transaction_date, transaction_price, building_area, land_area, sigungu_code, district, dong, address, usage_type, building_type, cdeal_type, share_dealing_type, raw_data",
        )
        .gte("transaction_date", windowStartDate)
        .lt("transaction_date", windowEndDateExcl)
        .order("transaction_date", { ascending: false })
        .limit(4000),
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
      supabase
        .from("market_macro_series")
        .select("period_label, value")
        .eq("series_code", "BOK_BASE_RATE")
        .order("period_label", { ascending: false })
        .limit(18),
      fetchBokMonthlyLoanRates(6).catch(() => []),
    ]);

    const rawTxs = Array.isArray(txRes.data) ? (txRes.data as DbTransactionRow[]) : [];
    const matchedTxs = rawTxs.filter((r) => {
      const rd = (r.raw_data && typeof r.raw_data === "object" ? r.raw_data : {}) as Record<string, unknown>;
      const sc = String(r.sigungu_code ?? "");
      const rdSc = String(rd.sigunguCode ?? "");
      const dist = String(r.district ?? "");
      const hay = `${dist} ${r.dong ?? ""} ${r.address ?? ""}`;
      const matchedSc = sigunguCodes.some((c) => sc === c || dist === c || rdSc === c);
      const matchedKw = keywords.some((kw) => kw && hay.includes(kw));
      return matchedSc || matchedKw;
    });
    const rentalRows = Array.isArray(rentalRes.data)
      ? (rentalRes.data as DbRentalTrendRow[])
      : [];
    const matchedComm = (Array.isArray(commRes.data)
      ? (commRes.data as DbCommercialDistrictRow[])
      : []
    ).filter((r) => keywords.some((kw) => String(r.district_name ?? "").includes(kw)));
    const bokLoanRates = Array.isArray(bokRes) ? bokRes : [];
    const bokBaseRates: BokBaseRateHistoryPoint[] = Array.isArray(bokBaseRes.data)
      ? (bokBaseRes.data as Array<{ period_label?: string; value?: number }>)
          .filter((r) => r.period_label && Number.isFinite(Number(r.value)))
          .map((r) => ({ ym: String(r.period_label), ratePct: Number(r.value) }))
      : [];

    // v8 R5: 월초 경계(YYYY-MM-01) 완전 조회 + 60일 동일물건 재신고 중복 제거 + 동월 한은 기준금리 정합 비교 SSOT
    if (matchedTxs.length >= 2) {
      return hydrateMonthlyChartsFromDbRows({
        regionKey,
        yearMonth,
        pair,
        transactions: matchedTxs,
        rentalRows,
        commercialRows: matchedComm,
        bokLoanRates,
        bokBaseRates,
        audienceRole,
        includeConstructionCostChart,
      });
    }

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
          bokBaseRates,
          audienceRole,
          includeConstructionCostChart,
        })
      : hydrateMonthlyChartsFromDbRows({
          regionKey,
          yearMonth,
          pair,
          transactions: matchedTxs,
          rentalRows,
          commercialRows: matchedComm,
          bokLoanRates,
          bokBaseRates,
          audienceRole,
          includeConstructionCostChart,
        });
  } catch (err) {
    console.error(`[fetchLiveMonthlyChartsForRegion] ${regionKey} fallback:`, err);
    return buildDefaultMonthlyGraphicPair(regionKey, pair, audienceRole, {
      includeConstructionCostChart,
    });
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
    /신축부지|개발부지/.test(dc.rawWildMemo);

  // Policy 1-A: 번호형 동(성수동1가 등) + 코너 신축부지는 공개 뉴스레터 타일에서도 생활권('서울숲권')으로 격상
  const elevatedRegion =
    isDevSite && /성수동\d가/.test(c.region)
      ? "서울숲권"
      : isDevSite && /[가-힣]+동\d가/.test(c.region)
        ? c.region.replace(/[가-힣]+동\d가/, "핵심 권역")
        : c.region;
  const elevatedTitle = sanitizeBlindDealTitleV9(
    (c.headline || summary.headline)
      .replace(/성수동\d가/g, "서울숲권")
      .replace(/(?:매매가|매가|가격)\s*협의(?:가)?\s*(?:가능)?\s*/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );

  return {
    id: dc.id,
    title: elevatedTitle,
    address: elevatedRegion,
    areaSignal: elevatedRegion,
    assetType: summary.use,
    areaLabel: normalizeNewsletterDealAreaLabel(summary.areaLabel || c.area),
    price: c.priceBand,
    priceBand: c.priceBand,
    photoUrl: null,
    yield: !isDevSite && typeof facts.yieldPct === "number" && facts.yieldPct >= 2 ? `${facts.yieldPct}%` : "-",
    hasIm: true,
  };
}

function formatDealSummaryForDraftPrompt(dc: LiveDealCardCaseRecord): string {
  const c = dc.finalCard4;
  return `${c.region} ${c.use} (${c.area || "규모 협의"}, 희망가 ${c.priceBand}, ${c.points.join(" · ")})`;
}

async function runV2DealCardCase(
  seed: Gen2DealCardSeed,
  modelSlug: string,
): Promise<LiveDealCardCaseRecord> {
  const startedAt = Date.now();
  const parsedBaselineCard4 = parseMemoIntoCard4(seed.rawWildMemo);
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
    userPrompt = `${prompt.userPrompt}\n\n${buildDealCardCopyRepairPrompt(content, reqViolations)}`;
  }

  if (!llmOut) {
    aiSource = "fallback";
    warnings.add("LLM 응답 파싱 실패로 결정적 폴백 사용");
  }

  const isCaPrimeAsset =
    /CA|기밀/.test(seed.rawWildMemo) || (parsedBaselineCard4.gfaPyung ?? 0) >= 1000;
  const finalizeLine = (rawLine: string | undefined, isHeadline: boolean): string => {
    const res = finalizeDealCardCopyLine(rawLine, {
      isHeadline,
      region: effectiveRegion,
      use: effectiveUse,
      factContext: prompt.factContext,
      posture,
      isDevSite: isDevPosture,
      isCaGatedPrimeAsset: isCaPrimeAsset,
    });
    for (const num of res.strippedNumbers) {
      warnings.add(`근거 없는 숫자 제외: ${num}`);
    }
    return res.line;
  };

  const usedKeys = new Set<string>();
  const candidatePool: Array<{
    text: string;
    axis: DealCardPointAxis;
    preferredRec: boolean;
  }> = [];

  const pushCandidate = (rawText: string | undefined, rawAxis: unknown, preferredRec: boolean) => {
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
  // 일반 포스처별 고신호 결정적 후보 보강 (특정 시드 분기 없음 — 야생메모 실측 스펙 기반, 중복 월세 밴드 없을 때만 추가)
  const alreadyHasRentCandidate = candidatePool.some((c) => /월(?:\s*임대료)?\s*[\d,]+(?:만원대|억원대)/.test(c.text));
  if (
    posture === "income" &&
    !isDevPosture &&
    !alreadyHasRentCandidate &&
    /공실/.test(seed.rawWildMemo) &&
    !/월세\s*0원/.test(seed.rawWildMemo)
  ) {
    const rentM = seed.rawWildMemo.match(/월(?:세|\s*임대료)?\s*([\d,]+)\s*만/);
    const vacFloorM = seed.rawWildMemo.match(/([1-9]\d?층)(?:\([^)]*\))?\s*공실/);
    if (rentM) {
      const rawMan = parseInt(rentM[1].replace(/,/g, ""), 10);
      if (Number.isFinite(rawMan) && rawMan >= 500) {
        const banded = Math.floor(rawMan / 100) * 100;
        const vacTag = vacFloorM ? `${vacFloorM[1]} 공실` : "부분 공실";
        pushCandidate(`월 ${banded.toLocaleString("ko-KR")}만원대 임대 중, ${vacTag}`, "yield", true);
      }
    }
  }
  if (posture === "owner_occupied" && /자주식\s*주차\s*(\d+)\s*대/.test(seed.rawWildMemo)) {
    const pkM = seed.rawWildMemo.match(/자주식\s*주차\s*(\d+)\s*대/);
    const pk = pkM ? parseInt(pkM[1], 10) : 0;
    if (pk >= 5) {
      const step = pk >= 20 ? Math.floor(pk / 10) * 10 : pk >= 10 ? 10 : 5;
      pushCandidate(`도로변 단독 사옥, 자주식 주차 ${step}대 이상`, "building", true);
    }
  }
  if (isCaPrimeAsset && /1층[^.\n]{0,16}은행/.test(seed.rawWildMemo)) {
    const zM = seed.rawWildMemo.match(/(일반상업지역|중심상업지역|준주거지역)/)?.[1];
    const hasMain = /대로변|대로|(?<![0-9])(?:2[0-9]|[3-9]\d)\s*m/.test(seed.rawWildMemo);
    if (zM) {
      pushCandidate(`1층 시중은행, ${zM}${hasMain ? " 대로변" : ""}`, "location", true);
    }
  }
  for (const basePt of parsedBaselineCard4.points) {
    if (candidatePool.length >= 7) break;
    pushCandidate(basePt, undefined, false);
  }
  for (const fb of GENERIC_POINT_FALLBACKS) {
    if (candidatePool.length >= 6) break;
    pushCandidate(fb, undefined, false);
  }

  const finalizedHeadline = finalizeLine(llmOut?.headline, true);
  const { recommendedList, reserveList } = selectNonRedundantDealCardPoints(
    candidatePool,
    finalizedHeadline || parsedBaselineCard4.headline || "",
  );

  const pts = recommendedList.map((c) => c.text);
  while (pts.length < 3) {
    pts.push(GENERIC_POINT_FALLBACKS[pts.length] ?? "접근성 좋은 입지");
  }

  const finalHeadline =
    finalizedHeadline ||
    deriveDealCardHeadline({
      posture,
      points: pts,
      region: effectiveRegion,
      use: effectiveUse,
    });

  const finalPoints = repairDealCardPoints([pts[0], pts[1], pts[2]], { fillEmpty: true });

  const finalCard4: Card4Data = {
    ...parsedBaselineCard4,
    headline: finalHeadline.slice(0, DEAL_CARD_HEADLINE_MAX) === finalHeadline
      ? finalHeadline
      : finalHeadline,
    points: [finalPoints[0], finalPoints[1], finalPoints[2]],
  };

  const draftRecord: LiveDealCardCaseRecord = {
    id: seed.id,
    category: "dealcard",
    title: seed.title,
    subtitle: seed.subtitle,
    auditFocus: seed.auditFocus,
    rawWildMemo: seed.rawWildMemo,
    forbiddenBlindTokens: [...seed.forbiddenBlindTokens],
    parsedBaselineCard4,
    finalCard4,
    pointCandidates: [
      ...recommendedList.map((c) => ({
        text: c.text,
        axis: c.axis,
        recommended: true,
      })),
      ...reserveList.slice(0, 5).map((c) => ({
        text: c.text,
        axis: c.axis,
        recommended: false,
      })),
    ],
    aiSource,
    modelSlug,
    latencyMs: Date.now() - startedAt,
    warnings: Array.from(warnings),
    oracles: [],
  };

  const l0Violations = lintDealCardRecordV2(draftRecord);
  const p0Violations = l0Violations.filter((v) => v.severity === "P0");
  const oracles: LiveOracleCheck[] = [
    {
      id: "DC-OR-01",
      label: "실제 LLM 카피 파이프라인 직출",
      passed: aiSource === "llm",
      detail: aiSource === "llm" ? `${modelSlug} 실시간 생성 (${draftRecord.latencyMs}ms)` : "폴백 사용됨",
      severity: "S1",
    },
    {
      id: "DC-OR-02",
      label: "L0 블라인드/보안/한도 전건 통과",
      passed: p0Violations.length === 0,
      detail:
        p0Violations.length === 0
          ? `L0 P0 위반 0건 (P1 ${l0Violations.length - p0Violations.length}건)`
          : p0Violations.map((v) => `[${v.ruleId}] ${v.message}`).join(" | "),
      severity: "S0",
    },
    {
      id: "DC-OR-03",
      label: "제목 24자 · 장점 28자 이내 완결 체언형",
      passed:
        countDealCardChars(finalCard4.headline) <= DEAL_CARD_HEADLINE_MAX &&
        finalCard4.points.length === 3 &&
        p0Violations.every((v) => v.ruleId !== "L0-DC-02"),
      detail: `제목 ${countDealCardChars(finalCard4.headline)}자 · 장점 최대 ${Math.max(...finalCard4.points.map((p) => countDealCardChars(p)))}자`,
      severity: "S0",
    },
  ];
  draftRecord.oracles = oracles;
  return draftRecord;
}

async function runV2NewsletterCase(
  seed: Gen2NewsletterSeed,
  harvestedPool: HarvestedArticle[],
  dealCardMap: Map<string, LiveDealCardCaseRecord>,
  modelSlug: string,
  usedHeadlines: string[],
  usedEventClusterIds: Set<string>,
  usedIssueTitles: string[],
  useV10Engine = false,
): Promise<LiveNewsletterCaseRecord> {
  const startedAt = Date.now();
  const preferredRegions = normalizePreferredRegions(seed.preferredRegions);
  const preferredChannels = normalizePreferredChannels(seed.preferredChannels);

  const attachedDeals = seed.dealIds
    .map((id) => dealCardMap.get(id))
    .filter((d): d is LiveDealCardCaseRecord => Boolean(d));
  const selectedDeals = attachedDeals.map(buildAssignableDealFromRecord);
  const dealTitles = attachedDeals.map(
    (d) => d.finalCard4.headline || `${d.finalCard4.region} ${d.finalCard4.use}`,
  );
  const dealSummaries = attachedDeals.map(formatDealSummaryForDraftPrompt);

  const hasDevDealInEdition = attachedDeals.some(
    (d) => d.finalCard4.posture === "value_add" && /신축부지|개발부지/.test(d.rawWildMemo),
  );
  const includeConstructionCostChart = seed.audienceRole === "owner" || hasDevDealInEdition;
  const monthlyCharts: MonthlyRegionalChart[] =
    seed.cadence === "monthly"
      ? await fetchLiveMonthlyChartsForRegion(
          seed.monthlyRegion,
          previousMonthKst(),
          seed.audienceRole,
          includeConstructionCostChart,
        )
      : [];

  const monthlyStatsSummary =
    monthlyCharts.length > 0
      ? monthlyCharts
          .slice(0, 2)
          .map((ch) => {
            const closedSeries = (ch.series || []).filter((pt) => !/잠정/.test(pt.label));
            const provSeries = (ch.series || []).filter((pt) => /잠정/.test(pt.label));
            const lastClosed = closedSeries[closedSeries.length - 1];
            const prevClosed = closedSeries[closedSeries.length - 2];
            const lastProv = provSeries[provSeries.length - 1];
            const summaryLine =
              ch.chartType === "molit_tx_price_trend"
                ? [
                    `마감월 공식 대표값=${ch.highlightMetric?.label ?? ""}: ${ch.highlightMetric?.value ?? ""} (${ch.highlightMetric?.deltaText ?? ""})`,
                    prevClosed ? `직전 마감월=${prevClosed.label} ${prevClosed.displayPrimary || prevClosed.primaryValue}` : "",
                    lastClosed ? `최신 마감월=${lastClosed.label} ${lastClosed.displayPrimary || lastClosed.primaryValue}${lastClosed.displaySecondary ? ` (${lastClosed.displaySecondary})` : ""}` : "",
                    lastProv ? `신고 집계 중 잠정월(표지 단독 확정 금지)=${lastProv.label} ${lastProv.displayPrimary || lastProv.primaryValue}` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : `대표값=${ch.highlightMetric?.value ?? ""} (${ch.highlightMetric?.deltaText ?? ""})${
                    ch.referenceLine
                      ? ` · 기준선=${formatReferenceLineLegend(ch.referenceLine.label, ch.referenceLine.displayValue)}`
                      : ""
                  }`;
            return `- [${ch.regionLabel}] ${ch.title}: ${summaryLine} (출처: ${ch.authorityLabel})`;
          })
          .join("\n")
      : undefined;

  const isLowSampleMonthlyTx =
    seed.cadence === "monthly" &&
    monthlyCharts.some((ch) => {
      if (ch.chartType !== "molit_tx_price_trend") return false;
      const closedSeries = (ch.series || []).filter((pt) => !/잠정/.test(pt.label));
      const lastClosed = closedSeries[closedSeries.length - 1];
      return Boolean(lastClosed && lastClosed.primaryValue < 3);
    });

  const todayKst = toKstDate(new Date());
  const issueRefNowMs = Math.max(Date.parse(seed.issueDate) || 0, Date.now());
  // v7 Layer A: 공식 공공데이터(한국부동산원 R-ONE 2026 3Q 상권·오피스 공실률 + 한국은행 ECOS 금리 커브) 오리지널 카드 원천 주입
  let publicDataStories: HarvestedArticle[] = [];
  try {
    const supabase = createServiceClient();
    const rawPubStories = await buildPublicDataCreStories(supabase, {
      preferredRegions,
      audienceRole: seed.audienceRole,
      cadence: seed.cadence,
      toneStance: seed.toneStance,
      issueDateIso: `${todayKst}T09:00:00+09:00`,
    });
    publicDataStories = rawPubStories.map((st) => ({
      ...st,
      fetchOrigin: "supabase_db" as const,
    }));
  } catch {
    publicDataStories = [];
  }

  // v8 Production-Direct: 실 Supabase 최신 롤업(주간 30일 누적 거래 · 월간 rental_series & SEMAS 7권역) + 라운드로빈 RPC 풀 로드
  const cadenceDigest = await loadCadenceDigestContext({
    cadence: seed.cadence,
    preferredRegions,
  }).catch(() => ({ summaryLines: [] as string[] }));

  // 에디션별 주기×권역×채널 층화 풀(라운드 로빈 DB RPC + 정화 리서치 + 직전 호 사건 제외 + 공공 1차 카드)
  let perSeedStratified: HarvestedArticle[] = [];
  try {
    const dbSeedPool = await loadStratifiedExternalNewsPool({
      cadence: seed.cadence,
      preferredRegions,
      preferredChannels,
      excludeEventClusterIds: Array.from(usedEventClusterIds),
      includePublicDataStories: true,
      audienceRole: seed.audienceRole,
      limit: 60,
    });
    perSeedStratified = dbSeedPool
      .filter((item) => isNonCuratedLiveArticle(item) && !isTruncatedHeadline(item.title))
      .map((item) => ({
        ...item,
        fetchOrigin: "supabase_db" as const,
      }));
  } catch {
    perSeedStratified = [];
  }
  const mergedSeedPool: HarvestedArticle[] = [];
  const seedSeenUrls = new Set<string>();
  for (const item of [...publicDataStories, ...perSeedStratified, ...harvestedPool]) {
    if (isTruncatedHeadline(item.title)) continue;
    if (item.isCompetitorPr || detectCompetitorPrArticle({ title: item.title, summary: item.summary, source: item.source })) {
      continue;
    }
    const k = String(item.url || item.id || item.title).trim();
    if (!k || seedSeenUrls.has(k)) continue;
    const cid = item.eventClusterId || buildEventClusterId(item.title, item.publishedAt);
    if (usedEventClusterIds.has(cid)) continue;
    if (usedIssueTitles.some((ut) => areArticlesSameEvent(ut, item.title))) continue;
    const licenseKind =
      item.licenseKind ??
      classifyNewsLicenseKind({
        source: item.source,
        url: item.url,
        title: item.title,
        summary: item.summary,
        sourceTier: item.sourceTier,
      });
    if (licenseKind === "kogl_type4_restricted") continue;
    const factAtoms =
      item.summary && item.summary.trim().length > 0
        ? extractStructuredFactAtoms({
            title: item.title,
            summary: item.summary,
            source: item.source,
            url: item.url,
            channel: item.channel,
            publishedAt: item.publishedAt,
            sourceTier: item.sourceTier,
            explicitLicenseKind: licenseKind,
          })
        : item.factAtoms && item.factAtoms.version === 1
          ? item.factAtoms
          : extractStructuredFactAtoms({
              title: item.title,
              summary: item.summary,
              source: item.source,
              url: item.url,
              channel: item.channel,
              publishedAt: item.publishedAt,
              sourceTier: item.sourceTier,
              explicitLicenseKind: licenseKind,
            });
    seedSeenUrls.add(k);
    mergedSeedPool.push({ ...item, licenseKind, factAtoms, isCompetitorPr: false });
  }
  const candidateBasePool =
    mergedSeedPool.length >= 6
      ? mergedSeedPool
      : [...publicDataStories, ...harvestedPool].filter(
          (a) =>
            !isTruncatedHeadline(a.title) &&
            !detectCompetitorPrArticle({ title: a.title, summary: a.summary, source: a.source }),
        );
  const cadenceFreshPool = candidateBasePool.filter(
    (art) =>
      art.licenseKind === "public_stat_open" ||
      isArticleFreshForCadence(art.publishedAt, seed.cadence, issueRefNowMs),
  );
  const effectiveCadencePool = enrichPoolWithEventDossiers(
    cadenceFreshPool.length >= 3 ? cadenceFreshPool : candidateBasePool,
  ) as HarvestedArticle[];

  // 발행일(KST) >= 수록 기사 최신 발행일(KST) 불변량 동기화 (미래 기사 수록 시간 역전 원천 차단)
  const articleKstDates = effectiveCadencePool
    .map((a) => {
      if (!a.publishedAt) return "";
      const ms = Date.parse(a.publishedAt);
      return Number.isFinite(ms) ? toKstDate(new Date(ms)) : "";
    })
    .filter(Boolean);
  const effectiveIssueDate =
    [seed.issueDate, todayKst, ...articleKstDates].sort().slice(-1)[0] || todayKst;

  const minExpectedIssueCount = seed.cadence === "daily" ? 2 : 3;
  const expectedIssueCount = seed.cadence === "daily" ? 3 : 5;

  // ── v8 Production-Direct: 실제 프로덕션 단일 통합 뉴스룸 엔진(`runUnifiedNewsroomEdition`) 직출 호출 ──
  // (EventDossier 다중출처 합성 + Newsworthiness Gate 68/58점 + Fail-Closed 저작권 방화벽 +
  //  Holistic Desk + L0 14규칙 + 10어절 직복제 차단 + 최대 2회 Pinpoint 교정)
  const dealPostureHints = attachedDeals.map((d) => {
    const region = d.finalCard4.region;
    const isVacantOwnerOcc = /전\s*층\s*명도\s*완료|월세\s*0원/.test(d.rawWildMemo);
    const isDev = d.finalCard4.posture === "value_add" && /신축부지|개발부지/.test(d.rawWildMemo);
    if (isVacantOwnerOcc) {
      return `${region}(전 층 명도 완료·잔금 후 즉시 입주 사옥형 — 임차인 없으므로 재계약 의사 확인·원문에 없는 '입주 전 공사비' 창작 금지, 즉시 입주 장점과 입주 전 이자·관리비 예산 점검)`;
    }
    if (isDev) {
      return `${region}(명도 협의 완료 신축부지 — 임대차 만기 언급 금지, 신축 인허가·명도 이행 여건)`;
    }
    if (/학원/.test(d.rawWildMemo)) {
      return `${region}(준공 근생 빌딩·학원/의원 임대 중 — '후보지' 표현 금지, 학원가 임차 수요·계약 만기)`;
    }
    return `${region}(준공 ${d.finalCard4.use} — '후보지' 표현 금지)`;
  });
  const dealRegionHint =
    attachedDeals.length > 0
      ? [
          `이번 호 추천 매물 성격: ${dealPostureHints.join(" / ")}. ('연결 매물'·'동봉 빌딩' 같은 시스템어 대신 구체 지역명 매물/빌딩으로 자연스럽게 지칭하십시오.)`,
          seed.audienceRole === "owner"
            ? `건물주(owner) 호이므로 브리핑 3줄차에서 추천 매물의 임대차를 실사하라고 쓰지 말고, 독자가 보유한 건물의 임대차 만기·대출 만기 대응을 안내하십시오.`
            : `브리핑 3줄차와 이슈 해설은 위 추천 매물의 실제 성격(명도 완료 공실 여부·신축부지 여부·준공 건물 여부)과 절대 모순되지 않게 작성하십시오.`,
        ].join(" ")
      : undefined;

  const warnings: string[] = [];
  let headline = "";
  let briefingBody = "";
  let unitIssues: AxiosUnitIssue[] = [];
  let effectiveMonthlyCharts: MonthlyRegionalChart[] = monthlyCharts;
  let clusterUsedFallback = false;
  let effectiveModelSlug = modelSlug;
  let effectiveLatencyMs: number | null = null;

  const v10MatchedAtoms: Array<{
    id: string;
    title: string;
    factLine: string;
    channel: string;
    licenseKind: string;
    source: string;
    url?: string;
    publishedAt?: string;
  }> = [];

  if (useV10Engine) {
    const supabase = createServiceClient();
    const regionKey = normalizeV10EnsembleRegionKey(preferredRegions);
    const ensemble = await loadVerifiedMasterEnsemble(supabase, {
      cadence: seed.cadence,
      regionKey,
      audienceRole: seed.audienceRole,
      toneStance: seed.toneStance,
      preferredPeriodKey: resolvePeriodKeyForCadence(seed.cadence),
    });
    if (!ensemble) {
      throw new Error(
        `[v10 showcase] verified 마스터 앙상블 없음 (${seed.id}: ${seed.cadence}/${regionKey}/${seed.audienceRole}/${seed.toneStance})`,
      );
    }
    const atomPool = await loadVerifiedIssueAtoms(supabase, {
      cadence: seed.cadence,
      periodKey: ensemble.periodKey,
      limit: 50,
    });
    const v10Deals = attachedDeals.map((dc) => {
      const c = dc.finalCard4;
      const isDevSite = c.posture === "value_add" && /신축부지|개발부지/.test(dc.rawWildMemo);
      const isCaGatedPrimeAsset = /CA|기밀/.test(dc.rawWildMemo) || (c.gfaPyung ?? 0) >= 1000;
      const hasSelfParking = /자주식/.test(dc.rawWildMemo);
      const hasCreditEvidence = /신용등급|연체\s*없|지급보증|신용\s*우수/.test(dc.rawWildMemo);
      return {
        id: dc.id,
        title: c.headline,
        region: c.region,
        gfaPyung: c.gfaPyung,
        isCaGatedPrimeAsset,
        isDevSite,
        hasSelfParking,
        hasCreditEvidence,
        sourceContext: dc.rawWildMemo,
        comment: `${c.region} ${c.use}, ${c.points.slice(0, 2).join(", ")}`,
      };
    });
    const assembled = assembleBrokerEditionFromEnsemble({
      ensemble,
      atomPool,
      preferredRegions,
      preferredChannels,
      voicePreset: seed.voicePreset,
      deals: v10Deals,
      isXlarge: seed.defaultFontScale === "xlarge",
      maxIssues: expectedIssueCount,
    });
    headline = assembled.headline;
    briefingBody = assembled.briefingBody;
    unitIssues = assembled.unitIssues;
    effectiveMonthlyCharts =
      seed.cadence === "monthly"
        ? assembled.monthlyCharts.length > 0
          ? assembled.monthlyCharts
          : monthlyCharts
        : [];
    clusterUsedFallback = false;
    effectiveModelSlug = "v10-ensemble-assembler";
    effectiveLatencyMs = assembled.meta.latencyMs;
    if (assembled.meta.fallbackToDefaultIssues) {
      warnings.push("v10 Layer C 기본 스냅샷 이슈 폴백 사용");
    }
    for (const iss of unitIssues) {
      const atom = atomPool.find(
        (a) =>
          a.id === iss.id ||
          (iss.eventClusterId && a.eventClusterId === iss.eventClusterId) ||
          a.title === iss.title,
      );
      if (atom) {
        v10MatchedAtoms.push({
          id: atom.id,
          title: atom.title,
          factLine: atom.factLine,
          channel: atom.channel,
          licenseKind: atom.licenseKind,
          source: atom.sources[0]?.source || iss.sources[0] || "업계 보도",
          url: atom.sources[0]?.url ?? iss.url ?? undefined,
          publishedAt: atom.sourcePublishedAt ?? iss.publishedAtYmd ?? undefined,
        });
      }
    }
  } else {
    const unified = await runUnifiedNewsroomEdition({
      cadence: seed.cadence,
      monthLabel: seed.yearMonthLabel,
      issueDate: effectiveIssueDate,
      audienceRole: seed.audienceRole,
      toneStance: seed.toneStance,
      voicePreset: seed.voicePreset,
      preferredRegions,
      preferredChannels,
      sourcePool: effectiveCadencePool,
      excludeEventClusterIds: Array.from(usedEventClusterIds),
      monthlyChartSummary: seed.cadence === "monthly" ? monthlyStatsSummary : undefined,
      monthlyCharts: seed.cadence === "monthly" ? monthlyCharts : undefined,
      isLowSampleMonthlyTx,
      cadenceDigestSummary: cadenceDigest.summaryLines.join("\n") || undefined,
      brokerStyleGuidelines: dealRegionHint,
      usedHeadlines,
      isXlarge: seed.defaultFontScale === "xlarge",
      selectedDeals,
      maxRepairAttempts: 2,
      enableLocalCritic: true,
    });

    if (unified.localCriticReport) {
      console.log(
        `  [v9-critic] ${seed.id}: avg=${unified.localCriticReport.averageScore.toFixed(2)} (ed=${unified.localCriticReport.editorialScore}, fo=${unified.localCriticReport.forensicScore}, vi=${unified.localCriticReport.visualScore}) | patched=${unified.slotFreezePatchedSlots?.length ?? 0} | invRemain=${unified.v9Invariants?.length ?? 0}`,
      );
    }

    clusterUsedFallback = !unified.usedHolisticDesk;
    if (clusterUsedFallback) {
      warnings.push("runUnifiedNewsroomEdition Holistic Desk 폴백 발생");
    }
    if (unified.verbatimCleanedCount > 0) {
      warnings.push(`저작권 10어절 직복제 안전 치환 ${unified.verbatimCleanedCount}건`);
    }

    headline = unified.headline;
    briefingBody = unified.briefingBody;
    unitIssues = unified.unitIssues;
  }

  // 최종 출력 이슈(unitIssues)와 1:1 원문 근거 매핑 (ChatGPT Forensic Auditor 추적성 보장)
  const matchedRawArticles: LiveSourceArticleProvenance[] = [];
  const pushedRawIds = new Set<string>();
  const pushRawProvenance = (art: HarvestedArticle) => {
    const artKey = String(art.id ?? art.title);
    if (!artKey || pushedRawIds.has(artKey)) return;
    pushedRawIds.add(artKey);
    matchedRawArticles.push({
      id: artKey,
      title: art.title,
      summary: art.summary ?? "",
      source: art.source ?? "언론 보도",
      url: art.url,
      publishedAt: art.publishedAt,
      channel: art.channel || "real_estate",
      fetchOrigin: art.fetchOrigin ?? "supabase_db",
      ...(Array.isArray(art.clusterSources) && art.clusterSources.length > 0
        ? {
            clusterSources: art.clusterSources.map((cs) => ({
              source: cs.source,
              ...(cs.url ? { url: cs.url } : {}),
            })),
          }
        : {}),
    });
  };
  for (const iss of unitIssues) {
    const matchedList = effectiveCadencePool.filter(
      (a) =>
        String(a.id ?? "") === String(iss.id ?? "") ||
        (iss.url && a.url && a.url === iss.url) ||
        areArticlesSameEvent(a.title, iss.title),
    );
    for (const m of matchedList.slice(0, 2)) pushRawProvenance(m);
    if (matchedList.length === 0 && useV10Engine) {
      const atomMatch = v10MatchedAtoms.find(
        (a) => a.id === iss.id || a.title === iss.title,
      );
      if (atomMatch) {
        pushRawProvenance({
          id: atomMatch.id,
          title: atomMatch.title,
          summary:
            atomMatch.licenseKind === "public_stat_open" || atomMatch.licenseKind === "gov_notice_fact"
              ? atomMatch.factLine
              : "",
          source: atomMatch.source,
          url: atomMatch.url,
          publishedAt: atomMatch.publishedAt,
          channel: atomMatch.channel as SpecificNewsChannelId,
          fetchOrigin: "supabase_db",
        });
      }
    }
  }
  for (const art of effectiveCadencePool) {
    if (matchedRawArticles.length >= (seed.cadence === "daily" ? 6 : 9)) break;
    if (art.channel && seed.preferredChannels.includes(art.channel as SpecificNewsChannelId)) {
      pushRawProvenance(art);
    }
  }

  // Per-deal recommendation comments via unified DealBridge SSOT (finalizeNewsletterDealCommentSSOT)
  const dealComments: Record<string, string> = {};
  for (let idx = 0; idx < attachedDeals.length; idx += 1) {
    const dc = attachedDeals[idx];
    const c = dc.finalCard4;
    const facts = extractMemoStructuredFacts(dc.rawWildMemo);
    const hasSelfParking = /자주식/.test(dc.rawWildMemo);
    const hasCreditEvidence = /신용등급|연체\s*없|지급보증|신용\s*우수/.test(dc.rawWildMemo);
    const isCaPrime = /CA|기밀/.test(dc.rawWildMemo) || (c.gfaPyung ?? 0) >= 1000;
    const isDevDeal = c.posture === "value_add" && /신축부지|개발부지/.test(dc.rawWildMemo);
    const baseComment = finalizeNewsletterDealCommentSSOT(
      `${c.region} ${c.use}, ${c.points.slice(0, 2).join(", ")}`,
      {
        region: c.region,
        gfaPyung: c.gfaPyung,
        isCaGatedPrimeAsset: isCaPrime,
        isDevSite: isDevDeal,
        hasSelfParking,
        hasCreditEvidence,
        audienceRole: seed.audienceRole,
        sourceContext: dc.rawWildMemo,
        maxChars: seed.defaultFontScale === "xlarge" ? 104 : 124,
      },
    );
    const rentMatchForPrompt =
      !isDevDeal && !/월세\s*0원/.test(dc.rawWildMemo)
        ? dc.rawWildMemo.match(/월(?:세|\s*임대료)?\s*([\d,]+)\s*만/)
        : null;
    const bandedRentHint = rentMatchForPrompt
      ? `현행 월 임대료 ${(Math.floor(parseInt(rentMatchForPrompt[1].replace(/,/g, ""), 10) / 100) * 100).toLocaleString("ko-KR")}만원대 (반드시 코멘트에 포함)`
      : "";
    const effectiveOccupancyNote = [facts.occupancyStatus, bandedRentHint].filter(Boolean).join(" · ") || undefined;
    const commentTf8 = buildTf8CommentPrompt({
      comment: baseComment,
      dealTitle: c.headline,
      regionFocus: c.region,
      posture: c.posture,
      priceBand: c.priceBand,
      area: normalizeNewsletterDealAreaLabel(c.area),
      points: c.points,
      attemptSeed: idx,
      toneStance: seed.toneStance,
      audienceRole: seed.audienceRole,
      occupancyNote: effectiveOccupancyNote,
      landUnitPriceHint: isDevDeal ? undefined : facts.landUnitPriceHint,
      parkingHint:
        facts.parkingCount && facts.parkingCount >= 5
          ? `${hasSelfParking ? "자주식 주차" : "주차"} ${
              isCaPrime || facts.parkingCount >= 10
                ? `${Math.floor(facts.parkingCount / 5) * 5}대 이상`
                : `${facts.parkingCount}대`
            }${hasSelfParking ? "" : " (주차 방식 미확인 — '자주식' 표기 금지)"}`
          : undefined,
    });
    try {
      const cRes = await callLLM(
        {
          systemPrompt: commentTf8.systemPrompt,
          userPrompt: commentTf8.userPrompt,
          model: modelSlug,
          temperature: 0.35,
          maxTokens: 512,
        },
        { allowMock: false },
      );
      const repairedC = repairCommentOutputBlock(
        (cRes.content || "").trim(),
        `${commentTf8.factBookContext}${hasSelfParking ? "" : " 자주식 표기 금지"}`,
      );
      dealComments[dc.id] = finalizeNewsletterDealCommentSSOT(
        repairedC.comment || baseComment,
        {
          region: c.region,
          gfaPyung: c.gfaPyung,
          isCaGatedPrimeAsset: isCaPrime,
          isDevSite: isDevDeal,
          hasSelfParking,
          hasCreditEvidence,
          audienceRole: seed.audienceRole,
          sourceContext: dc.rawWildMemo,
          maxChars: seed.defaultFontScale === "xlarge" ? 104 : 124,
        },
      );
    } catch {
      dealComments[dc.id] = baseComment;
    }
  }

  const record: LiveNewsletterCaseRecord = {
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
    issueDate: effectiveIssueDate,
    monthlyRegion: seed.monthlyRegion,
    preferredRegions: seed.preferredRegions,
    preferredChannels: seed.preferredChannels,
    brokerName: seed.brokerName,
    brokerOffice: seed.brokerOffice,
    brokerPhone: seed.brokerPhone,
    rawCandidateArticles: matchedRawArticles,
    monthlyCharts: effectiveMonthlyCharts,
    headline,
    briefingBody,
    unitIssues,
    selectedDeals,
    dealComments,
    clusterUsedFallback,
    modelSlug: effectiveModelSlug,
    latencyMs: effectiveLatencyMs ?? Date.now() - startedAt,
    warnings: Array.from(new Set(warnings)),
    oracles: [],
  };

  const l0Violations = lintNewsletterRecordV2(record, dealCardMap);
  const p0Violations = l0Violations.filter((v) => v.severity === "P0");
  const parsedBullets = parseMarketBriefingBullets(briefingBody);

  record.oracles = [
    {
      id: "NL-OR-01",
      label: useV10Engine
        ? "v10 공용 앙상블 1초 실시간 조합 · 채널 비중복"
        : "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
      passed:
        !clusterUsedFallback &&
        unitIssues.length >= minExpectedIssueCount &&
        unitIssues.length <= expectedIssueCount &&
        new Set(unitIssues.map((u) => u.channel)).size === unitIssues.length,
      detail: `${effectiveModelSlug} ${useV10Engine ? "1초 조합" : "실시간 생성"} · 이슈 ${unitIssues.length}건(${minExpectedIssueCount}~${expectedIssueCount}건 가변허용) (${record.latencyMs}ms)`,
      severity: "S0",
    },
    {
      id: "NL-OR-02",
      label: "L0-NL 전 규칙(경품차단·법령·차트·고정톤·매물브릿지) 무결",
      passed: p0Violations.length === 0,
      detail:
        p0Violations.length === 0
          ? `L0 P0 위반 0건 · 브리핑 ${parsedBullets.items.length}줄`
          : p0Violations.map((v) => `[${v.ruleId}] ${v.message}`).join(" | "),
      severity: "S0",
    },
  ];
  return record;
}

function buildL0L1ReportMarkdown(
  dataset: Live14CaseShowcaseDataset,
  advInfo: { blocked: number; total: number },
): string {
  const lint = lintLiveDatasetV2(dataset);
  const subset = selectSmartCouncilSubset(dataset, { maxCases: 12 });
  const lines: string[] = [
    `# Live Pipeline v2 Cold Holdout (Gen-2) L0 + L1 실행 리포트`,
    ``,
    `- 생성 시각: \`${dataset.generatedAt}\``,
    `- 생성 모델: \`${dataset.modelSlug}\` (\`allowMock: false\`)`,
    `- 실시간 수집 뉴스: **${dataset.liveNewsFetchedCount}건** (Naver ${dataset.naverApiCount} · RSS ${dataset.rssCount} · DB ${dataset.dbPoolCount})`,
    `- 적대적 경품/축제 필터링 검증: **${advInfo.blocked} / ${advInfo.total}건 차단** (\`isCreRelevantArticle\`)`,
    `- L0 린터 판정: **${lint.passed ? "✅ PASS" : "❌ FAIL"}** (P0=${lint.p0Count}건, P1=${lint.p1Count}건)`,
    `- L3 스마트 위원회 자동 선별: **${subset.selectedAllIds.length}건** (${subset.selectedAllIds.join(", ")})`,
    ``,
    `## 1. 케이스별 L0 + 오라클 요약`,
    `| Case ID | 분류 | 오라클 통과 | L0 P0 | L0 P1 | 핵심 비고 |`,
    `|:---|:---:|:---:|:---:|:---:|:---|`,
  ];

  const allCases = [...dataset.dealCardCases, ...dataset.newsletterCases];
  for (const item of allCases) {
    const p0 = lint.violations.filter((v) => v.caseId === item.id && v.severity === "P0").length;
    const p1 = lint.violations.filter((v) => v.caseId === item.id && v.severity === "P1").length;
    const passedOr = item.oracles.filter((o) => o.passed).length;
    lines.push(
      `| **${item.id}** | ${item.category} | ${passedOr}/${item.oracles.length} | ${p0} | ${p1} | ${item.category === "dealcard" ? item.finalCard4.headline : item.headline} |`,
    );
  }
  lines.push(``);

  if (lint.violations.length > 0) {
    lines.push(`## 2. 검출된 L0 위반 상세 (${lint.violations.length}건)`);
    for (const v of lint.violations) {
      lines.push(`- **[${v.severity}] ${v.caseId} · \`${v.ruleId}\` (\`${v.slotId}\`)**: ${v.message} *(발췌: "${v.excerpt}")*`);
    }
    lines.push(``);
  } else {
    lines.push(`## 2. 검출된 L0 위반 상세`, `- 위반 없음 (0건).`, ``);
  }

  return lines.join("\n");
}

async function main(): Promise<void> {
  const onlyIds = parseOnlyIds(process.argv.slice(2));
  const newslettersOnly =
    process.argv.includes("--newsletters-only") || process.argv.includes("--newsletter-only");
  const useV10Engine = process.argv.some((a) => a === "--engine=v10");
  const modelSlug = getModel("terra");
  fs.mkdirSync(DATA_OUT_DIR, { recursive: true });

  let existingDataset: Live14CaseShowcaseDataset | null = null;
  if ((onlyIds || newslettersOnly) && fs.existsSync(DATASET_JSON_PATH)) {
    existingDataset = JSON.parse(
      fs.readFileSync(DATASET_JSON_PATH, "utf8"),
    ) as Live14CaseShowcaseDataset;
  }

  console.log(`[1/4] 실시간 뉴스 수집 + 적대적 경품 4종 필터 검증 중...`);
  const harvested = await harvestLiveExternalNewsPool();
  console.log(
    `  -> 수집 완료: ${harvested.pool.length}건 (Naver=${harvested.naverApiCount}, RSS=${harvested.rssCount}, DB=${harvested.dbPoolCount}) · 경품 차단 ${harvested.adversarialBlockedCount}/${harvested.adversarialTotalCount}`,
  );
  if (harvested.adversarialBlockedCount < harvested.adversarialTotalCount) {
    throw new Error(
      `적대적 경품 필터 검증 실패 (${harvested.adversarialBlockedCount}/${harvested.adversarialTotalCount})`,
    );
  }
  if (harvested.pool.length < 5) {
    throw new Error(`실수집 뉴스 풀 부족 (${harvested.pool.length}건)`);
  }

  console.log(`[2/4] Gen-2 Cold Holdout 딜카드 8종 생성 중 (model=${modelSlug})...`);
  const dealCardCases: LiveDealCardCaseRecord[] = [];
  const saveCheckpoint = (curDc: LiveDealCardCaseRecord[], curNl: LiveNewsletterCaseRecord[]) => {
    const partial: Live14CaseShowcaseDataset = {
      generatedAt: new Date().toISOString(),
      generatorCommand: "npx tsx scripts/qa/generate-live-v2-holdout-showcase.ts",
      modelSlug,
      liveNewsFetchedCount: harvested.pool.length,
      naverApiCount: harvested.naverApiCount,
      rssCount: harvested.rssCount,
      dbPoolCount: harvested.dbPoolCount,
      newsletterCases: curNl,
      dealCardCases: curDc,
    };
    fs.writeFileSync(DATASET_JSON_PATH, JSON.stringify(partial, null, 2), "utf8");
  };

  for (const seed of GEN2_DEAL_CARD_SEEDS) {
    const prev = existingDataset?.dealCardCases.find((d) => d.id === seed.id);
    if ((newslettersOnly || (onlyIds && !onlyIds.has(seed.id))) && prev) {
      dealCardCases.push(prev);
      continue;
    }
    const rec = await runV2DealCardCase(seed, modelSlug);
    dealCardCases.push(rec);
    saveCheckpoint(dealCardCases, existingDataset?.newsletterCases ?? []);
    console.log(
      `  - ${rec.id}: "${rec.finalCard4.headline}" [${rec.oracles.every((o) => o.passed) ? "PASS" : "FAIL"}]`,
    );
  }

  const dealCardMap = new Map(dealCardCases.map((d) => [d.id, d]));

  console.log(
    `[3/4] ${useV10Engine ? "v10 공용 앙상블 1초 실시간 조합" : "v8 Production-Direct"} Cold Holdout 뉴스레터 ${GEN2_NEWSLETTER_SEEDS.length}종 생성 중...`,
  );
  const newsletterCases: LiveNewsletterCaseRecord[] = [];
  const usedHeadlines: string[] = [];
  // v6: 동일 발행 주기 + 동일 발행인(브로커) 교차 호 사건 중복 동시 차단 (W1≠M1, D1/D2≠M2 보장)
  const usedEventClusterIdsByCadence: Record<string, Set<string>> = {
    daily: new Set<string>(),
    weekly: new Set<string>(),
    monthly: new Set<string>(),
  };
  const usedIssueTitlesByCadence: Record<string, string[]> = {
    daily: [],
    weekly: [],
    monthly: [],
  };
  const usedEventClusterIdsByBroker: Record<string, Set<string>> = {};
  const usedIssueTitlesByBroker: Record<string, string[]> = {};
  const registerUsedEditionClusters = (rec: LiveNewsletterCaseRecord) => {
    const cKey = rec.cadence || "monthly";
    const bKey = rec.brokerName || "default";
    const cSet = usedEventClusterIdsByCadence[cKey] ?? (usedEventClusterIdsByCadence[cKey] = new Set<string>());
    const cTitles = usedIssueTitlesByCadence[cKey] ?? (usedIssueTitlesByCadence[cKey] = []);
    const bSet = usedEventClusterIdsByBroker[bKey] ?? (usedEventClusterIdsByBroker[bKey] = new Set<string>());
    const bTitles = usedIssueTitlesByBroker[bKey] ?? (usedIssueTitlesByBroker[bKey] = []);
    for (const u of rec.unitIssues) {
      const cid = buildEventClusterId(u.title, u.publishedAt);
      cSet.add(cid);
      // 공식 공공 통계(R-ONE/ECOS/국토부)는 동일 주기 내 중복만 차단하고 일간→월간 교차 기아화를 방지한다.
      const isPublicStat = (u.sources || []).some((s) => /한국부동산원|R-ONE|한국은행|ECOS|국토교통부|국세청|통계청/.test(String(s)));
      if (!isPublicStat) {
        bSet.add(cid);
        bTitles.push(u.title);
      }
      cTitles.push(u.title);
    }
    for (const rawArt of rec.rawCandidateArticles ?? []) {
      const matched = rec.unitIssues.some((u) => {
        if (u.url && rawArt.url && u.url === rawArt.url) return true;
        const rawToks = (rawArt.title.match(/[가-힣A-Za-z0-9]{2,}/g) ?? []).slice(0, 6);
        const hits = rawToks.filter((t) => `${u.title} ${u.brief}`.includes(t)).length;
        return hits >= 2;
      });
      if (matched) {
        const rCid = buildEventClusterId(rawArt.title, rawArt.publishedAt);
        const isPublicStat = /한국부동산원|R-ONE|한국은행|ECOS|국토교통부|국세청|통계청/.test(String(rawArt.source ?? ""));
        cSet.add(rCid);
        cTitles.push(rawArt.title);
        if (!isPublicStat) {
          bSet.add(rCid);
          bTitles.push(rawArt.title);
        }
      }
    }
  };
  // 주기 그룹별(daily → weekly → monthly) 병렬 생성으로 주기 간 중복 차단을 유지하면서 실행 시간을 4배 단축한다.
  const cadenceGroups: Array<readonly Gen2NewsletterSeed[]> = [
    GEN2_NEWSLETTER_SEEDS.filter((s) => s.cadence === "daily"),
    GEN2_NEWSLETTER_SEEDS.filter((s) => s.cadence === "weekly"),
    GEN2_NEWSLETTER_SEEDS.filter((s) => s.cadence === "monthly"),
  ];
  const byIdResult = new Map<string, LiveNewsletterCaseRecord>();
  for (const group of cadenceGroups) {
    const groupResults = await Promise.all(
      group.map(async (seed) => {
        const prev = existingDataset?.newsletterCases.find((n) => n.id === seed.id);
        if (onlyIds && prev && !onlyIds.has(seed.id)) {
          return prev;
        }
        const cKey = seed.cadence || "monthly";
        const bKey = seed.brokerName || "default";
        const applyCadenceDedup = (usedEventClusterIdsByCadence[cKey]?.size ?? 0) < 10;
        const mergedExcludeIds = new Set<string>([
          ...(applyCadenceDedup ? (usedEventClusterIdsByCadence[cKey] ?? []) : []),
          ...(usedEventClusterIdsByBroker[bKey] ?? []),
        ]);
        const mergedExcludeTitles = [
          ...(applyCadenceDedup ? (usedIssueTitlesByCadence[cKey] ?? []) : []),
          ...(usedIssueTitlesByBroker[bKey] ?? []),
        ];
        return runV2NewsletterCase(
          seed,
          harvested.pool,
          dealCardMap,
          modelSlug,
          [...usedHeadlines],
          mergedExcludeIds,
          mergedExcludeTitles,
          useV10Engine,
        );
      }),
    );
    for (const rec of groupResults) {
      byIdResult.set(rec.id, rec);
      usedHeadlines.push(rec.headline);
      registerUsedEditionClusters(rec);
      console.log(
        `  - ${rec.id}: "${rec.headline}" [${rec.oracles.every((o) => o.passed) ? "PASS" : "FAIL"}]`,
      );
    }
    const orderedSoFar = GEN2_NEWSLETTER_SEEDS.map((s) => byIdResult.get(s.id)).filter(
      (r): r is LiveNewsletterCaseRecord => Boolean(r),
    );
    saveCheckpoint(dealCardCases, orderedSoFar);
  }
  for (const seed of GEN2_NEWSLETTER_SEEDS) {
    const rec = byIdResult.get(seed.id);
    if (rec) newsletterCases.push(rec);
  }

  const dataset: Live14CaseShowcaseDataset = {
    generatedAt: new Date().toISOString(),
    generatorCommand: "npx tsx scripts/qa/generate-live-v2-holdout-showcase.ts",
    modelSlug,
    liveNewsFetchedCount: harvested.pool.length,
    naverApiCount: harvested.naverApiCount,
    rssCount: harvested.rssCount,
    dbPoolCount: harvested.dbPoolCount,
    newsletterCases,
    dealCardCases,
  };

  console.log(`[4/4] 스냅샷 TS + JSON + L0/L1 리포트 저장 중...`);
  fs.writeFileSync(DATASET_JSON_PATH, JSON.stringify(dataset, null, 2), "utf8");

  const snapshotTs = [
    `/**`,
    ` * @file src/lib/qa/live-v2-gen2-snapshot.ts`,
    ` * @description Live Pipeline v2 Cold Holdout(미지 14종) 정식 스냅샷 SSOT (자동 생성 — 수동 편집 금지).`,
    ` */`,
    `import type { Live14CaseShowcaseDataset } from "./live-14case-showcase-types";`,
    ``,
    `export const LIVE_V2_GEN2_SHOWCASE_DATASET: Live14CaseShowcaseDataset = ${JSON.stringify(dataset, null, 2)};`,
    ``,
  ].join("\n");
  fs.writeFileSync(SNAPSHOT_TS_PATH, snapshotTs, "utf8");

  const reportMd = buildL0L1ReportMarkdown(dataset, {
    blocked: harvested.adversarialBlockedCount,
    total: harvested.adversarialTotalCount,
  });
  fs.writeFileSync(REPORT_MD_PATH, reportMd, "utf8");

  const lint = lintLiveDatasetV2(dataset);
  console.log(`✅ Gen-2 Cold Holdout 완료: L0 P0=${lint.p0Count}건, P1=${lint.p1Count}건`);
  console.log(`  - 리포트: ${REPORT_MD_PATH}`);
  if (!lint.passed) {
    console.error(`⚠️ L0 P0 위반이 ${lint.p0Count}건 검출되었습니다. LIVE_V2_L0_L1_REPORT.md를 확인하십시오.`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("generate-live-v2-holdout-showcase 실패:", err);
  process.exit(1);
});
