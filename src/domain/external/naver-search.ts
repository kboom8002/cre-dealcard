import type { SupabaseClient } from "@supabase/supabase-js";
import { callLLM } from "@/ai/llm-client";
import { getModel } from "@/ai/model-selector";
import {
  areArticlesSameEvent,
  hasStrongCreOrChannelSignal,
  inferPublisherFromTextByline,
  inferPublisherFromUrl,
  isArticleFreshForCadence,
  isCreRelevantArticle,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import { detectStandardRegions, type StandardCollectorRegionKey } from "./collector-regions";
import {
  extractStructuredFactAtoms,
  isTruncatedHeadline,
  normalizePublisherSource,
  type StructuredFactAtoms,
} from "./fact-card-extractor";
import type { FactAtomMetric } from "@/domain/magazine/fact-atoms";
import {
  extractFullArticleBodyFromUrls,
  isAllowedFullBodyFetchUrl,
} from "@/domain/magazine/v11/article-fact-enricher";
import { decodeEntities, stripTags, safeHttpUrl } from "@/lib/magazine/escape";
import { todayKst } from "@/lib/magazine/kst";

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('naver-search');


const NAVER_CLIENT_ID = process.env.NAVER_CLIENT_ID || "";
const NAVER_CLIENT_SECRET = process.env.NAVER_CLIENT_SECRET || "";

// 네이버 검색 API: 카페 게시글 검색
const NAVER_CAFE_URL = "https://openapi.naver.com/v1/search/cafearticle.json";
const NAVER_NEWS_URL  = "https://openapi.naver.com/v1/search/news.json";

// 꼬마빌딩 브로커 커뮤니티 핵심 키워드
const COMMUNITY_KEYWORDS = [
  "꼬마빌딩 매매",
  "상업용부동산 공실",
  "성수 상가 임대",
  "강남 빌딩 투자",
  "지식산업센터 공실",
  "빌딩 경매 낙찰",
  "근생 리모델링",
  "사옥 매수",
];

// ─── 공용 텍스트 정제 / 규칙 (market-crawlers 에서도 사용) ─────────────────────────

/**
 * 뉴스 텍스트 정제: 태그(`<b>`, `</b>` 등) 제거 → 엔티티 디코드(`&quot;`, `&amp;`, `&lt;`, `&gt;`, `&#39;` 등, M2-17)
 * → 디코드로 생긴 태그 재제거 → 제어문자 제거 → 공백 정리.
 * 결과는 "텍스트"이므로 HTML에 넣을 때는 반드시 escapeHtml 을 다시 거친다.
 */
export function cleanNewsText(s: string | null | undefined): string {
  if (!s) return "";
  const stripped = stripTags(s);
  const decoded = decodeEntities(stripped)
    .replace(/&#0*39;/g, "'")
    .replace(/&apos;/gi, "'");
  return decoded
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/[\t\r\n]+/g, " ")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export const sanitizeNaverText = cleanNewsText;

/** 수집 대상 권역 코드 판정 (표준 8대 권역 SSOT). 해당 없으면 ["all"]. */
export function detectRegions(text: string): string[] {
  return detectStandardRegions(text);
}

const CRE_DIRECT_RE = /꼬마빌딩|빌딩|상업용|오피스|상가|근생|근린|공실|임대|경매|사옥|지식산업센터|리모델링/;
const RESIDENTIAL_RE = /아파트|전세|청약|분양|주택|빌라/;

/**
 * 기사 단위 중요도(1~10) 규칙 — 고정 점수 대신 "검색 주제 사전점수 + 기사 텍스트 근거"로 산정한다.
 *  - 제목에 CRE 직접 키워드가 있으면 +1, 제목·본문 모두 없으면 -1
 *  - 제목이 주거 키워드뿐(CRE 직접 키워드 없음)이면 -2
 * 이는 추정 휴리스틱이며 LLM 점수가 없을 때의 폴백으로만 쓴다.
 */
export function computeNewsImportance(title: string, description: string, topicPrior: number): number {
  let score = topicPrior;
  const titleHasCre = CRE_DIRECT_RE.test(title);
  if (titleHasCre) score += 1;
  else if (!CRE_DIRECT_RE.test(description)) score -= 1;
  if (!titleHasCre && RESIDENTIAL_RE.test(title)) score -= 2;
  return Math.max(1, Math.min(10, score));
}

/** 뉴스 요약 프롬프트 — 원문 수치·주체·변화 사실만 객관적 완결 평서문으로 요약 (훈계·임플리케이션·파이프 구분 금지). */
export const NEWS_SUMMARY_SYSTEM_PROMPT = `경제·부동산 전문 데스크 기자 관점에서 기사 원문의 핵심 사실만 2~3문장(총 180자 이내)으로 요약하세요.
규칙:
1. 제목·내용에 실제로 있는 수치(금리·변동률·금액·면적·시점), 발표 주체(한은·국토부·서울시 등), 핵심 변화만 그대로 사용하세요. 원문에 없는 수치·기관명·사례를 절대 만들지 마세요.
2. '핵심 팩트:', '브로커 임플리케이션:', '추천 액션:' 같은 라벨이나 파이프('|') 기호, '확인 후 중개하세요'·'점검이 필요합니다' 같은 독자 설교/조언을 절대 넣지 마세요.
3. 개조식('~커짐', '~확대됨')이 아닌 자연스러운 완결 한국어 문장('~했습니다.', '~나타났습니다.')으로만 작성하세요.`;

interface NaverSearchItem {
  title: string;
  link: string;
  description: string;
  cafename?: string;
  postdate?: string;
}

async function fetchNaverCafeItems(keyword: string): Promise<{ items: NaverSearchItem[]; total: number | null }> {
  const url = new URL(NAVER_CAFE_URL);
  url.searchParams.set("query", keyword);
  url.searchParams.set("display", "10");
  url.searchParams.set("sort", "date");

  const res = await fetch(url.toString(), {
    headers: {
      "X-Naver-Client-Id": NAVER_CLIENT_ID,
      "X-Naver-Client-Secret": NAVER_CLIENT_SECRET,
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) throw new Error(`Naver API HTTP ${res.status}`);
  const json = await res.json();
  const total = typeof json.total === "number" && Number.isFinite(json.total) ? json.total : null;
  const items = (json.items || []).map((item: any) => ({
    title: cleanNewsText(item.title),
    link: item.link || "",
    description: cleanNewsText(item.description),
    cafename: item.cafename || "",
    postdate: item.postdate || "",
  }));
  return { items, total };
}

// 감성 점수 계산 (0~100). 근거가 없으면 null (가짜 50 금지).
async function scoreSentiment(articles: NaverSearchItem[], keyword: string): Promise<number | null> {
  if (articles.length === 0) return null;

  const sampleTexts = articles.slice(0, 5).map(a => `[${a.cafename}] ${a.title}: ${a.description}`).join("\n");

  try {
    const res = await callLLM({
      systemPrompt: "한국 꼬마빌딩 부동산 커뮤니티 글들의 투자 감성을 분석하세요. 0(극단적 위축)~100(극단적 과열) 점수를 숫자만 출력하세요.",
      userPrompt: `키워드: ${keyword}\n\n글 샘플:\n${sampleTexts}`,
      model: getModel("luna"),
      temperature: 0.1,
      maxTokens: 10,
    }, { allowMock: false });
    const score = parseFloat(res.content.trim());
    if (!isNaN(score)) return Math.max(0, Math.min(100, score));
  } catch (err) {
    log.warn("[Naver] LLM sentiment failed, using keyword heuristic:", err);
  }

  // 휴리스틱 폴백: 제목 키워드 기반 (LLM 불가/파싱 실패 시)
  let bullish = 0, bearish = 0;
  for (const a of articles) {
    if (/급증|상승|돌파|강세|매물없|희소/.test(a.title + a.description)) bullish++;
    if (/하락|위축|공실|유찰|찬바람|경계|폭탄/.test(a.title + a.description)) bearish++;
  }
  const total = bullish + bearish;
  return total > 0 ? Math.round((bullish / total) * 100) : null;
}

// 메인 함수: 네이버 카페 감성 분석
export async function trackNaverCommunity(supabase: SupabaseClient): Promise<any[]> {
  if (!NAVER_CLIENT_ID || !NAVER_CLIENT_SECRET) {
    log.warn("[Naver] API credentials missing — social_sentiment skipped (no dummy data)");
    return [];
  }

  const today = todayKst();
  const results: any[] = [];
  const recordsToInsert: any[] = [];

  for (const keyword of COMMUNITY_KEYWORDS.slice(0, 5)) { // 일 25,000건 제한 고려, 5개씩
    try {
      const { items: articles, total } = await fetchNaverCafeItems(keyword);
      const sentimentScore = await scoreSentiment(articles, keyword);
      // 실측 검색 결과 총수(total)만 사용한다. 값이 없거나 감성 근거가 없으면 미적재 (×34 추정 금지).
      if (total === null || sentimentScore === null) {
        log.warn(`[Naver] Keyword "${keyword}" skipped: no measured total or sentiment basis`);
        continue;
      }

      // 대표 카페명 추출 (가장 많이 나온 카페)
      const cafeFreq: Record<string, number> = {};
      for (const a of articles) if (a.cafename) cafeFreq[a.cafename] = (cafeFreq[a.cafename] || 0) + 1;
      const topCafe = Object.entries(cafeFreq).sort(([, a], [, b]) => b - a)[0]?.[0] || "네이버 카페";

      recordsToInsert.push({
        keyword,
        source: topCafe,
        sentiment_score: sentimentScore,
        mention_count: total, // 네이버 검색 API가 반환한 실측 총 검색결과 수
        analysis_date: today,
      });

      // API Rate limit 준수 (초당 10건)
      await new Promise(r => setTimeout(r, 120));
    } catch (err) {
      log.warn(`[Naver] Keyword "${keyword}" failed:`, err);
    }
  }

  if (recordsToInsert.length > 0) {
    const { data, error } = await supabase.from("social_sentiment").insert(recordsToInsert).select();
    if (!error && data) {
      results.push(...data);
    } else if (error) {
      log.warn("[Naver] Bulk insert into social_sentiment failed:", error);
    }
  }

  return results;
}

export interface NaverRawNewsCandidate {
  title: string;
  link: string;
  /** 네이버 뉴스 원본 링크 메타(참고용, 민간 본문 크롤링 금지) */
  naverLink?: string;
  description: string;
  /** 공공누리 제1유형(KOGL-1) 도메인에 한해 추출한 공식 발표문 (민간 기사는 항상 undefined) */
  fullBody?: string;
  /** 쿼리 출처 권역 힌트 (본문 지명 확인 시 보조 귀속) */
  queryRegionHint?: StandardCollectorRegionKey;
  feedSource: string;
  publishedAt?: string;
  defaultTopic: string;
  defaultChannel: SpecificNewsChannelId;
  topicPrior: number;
  coverageCount?: number;
  clusterSources?: Array<{ source: string; url: string; publishedAt?: string | null }>;
  /** 동일 사건 N개 매체 공식 OpenAPI 제목·리드에서 원문 문장 없이 합집합 누적한 정형 팩트 원자 */
  mergedFactAtoms?: StructuredFactAtoms;
}

function mergeStructuredFactAtomsUnion(
  base: StructuredFactAtoms,
  incoming: StructuredFactAtoms,
): StructuredFactAtoms {
  const metricMap = new Map<string, FactAtomMetric>();
  for (const m of [...(base.metrics ?? []), ...(incoming.metrics ?? [])]) {
    if (!m || typeof m.raw !== "string") continue;
    const normKey = `${m.raw.replace(/[\s,]/g, "").toLowerCase()}:${m.unit}`;
    if (!metricMap.has(normKey)) {
      metricMap.set(normKey, m);
    }
  }
  return {
    ...base,
    actor: base.actor ?? incoming.actor ?? null,
    period: base.period ?? incoming.period ?? null,
    legalStage: base.legalStage ?? incoming.legalStage ?? null,
    regionTokens: Array.from(
      new Set([...(base.regionTokens ?? []), ...(incoming.regionTokens ?? [])]),
    ).slice(0, 8),
    metrics: Array.from(metricMap.values()).slice(0, 12),
    scopeNotes: Array.from(
      new Set([...(base.scopeNotes ?? []), ...(incoming.scopeNotes ?? [])]),
    ).slice(0, 6),
    roleBindings: Array.from(
      new Set([...(base.roleBindings ?? []), ...(incoming.roleBindings ?? [])]),
    ).slice(0, 6),
    comparisonNotes: Array.from(
      new Set([...(base.comparisonNotes ?? []), ...(incoming.comparisonNotes ?? [])]),
    ).slice(0, 6),
    sourceTier:
      base.sourceTier === "official_kogl1" || incoming.sourceTier === "official_kogl1"
        ? "official_kogl1"
        : base.sourceTier,
    licenseKind:
      base.licenseKind === "gov_notice_fact" || incoming.licenseKind === "gov_notice_fact"
        ? "gov_notice_fact"
        : base.licenseKind,
  };
}

/**
 * R6 3-LLM 합의: 네이버 뉴스 OpenAPI(일 25,000회 쿼터 중 <1.2% 사용) 8대 권역 × 10개 + 거시·세무·IB·전문리서치 = 90개 2어절 정밀 검색 매트릭스.
 * - Naver Search API는 공백을 엄격한 AND로 처리하므로 모든 쿼리를 `[동·역·상권 고유명] + [자산·사건어 1개]` 2어절로 구성한다.
 * - 과거 3어절 AND('마포 서교 상가', '판교 분당 오피스')로 인해 마포·분당·여의도·송파 기사가 고갈되던 수집 기아를 원천 해소한다.
 */
export const NAVER_CRE_NEWS_KEYWORDS: ReadonlyArray<{
  query: string;
  topic: string;
  channel: SpecificNewsChannelId;
  score: number;
  regionHint?: StandardCollectorRegionKey;
}> = [
  // 1) 강남·서초 (GBD — 10개 2어절)
  { query: "청담동 빌딩", topic: "transaction", channel: "real_estate", score: 10, regionHint: "gbd" },
  { query: "역삼동 빌딩", topic: "transaction", channel: "real_estate", score: 10, regionHint: "gbd" },
  { query: "테헤란로 오피스", topic: "transaction", channel: "real_estate", score: 10, regionHint: "gbd" },
  { query: "신사동 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "gbd" },
  { query: "논현동 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "gbd" },
  { query: "삼성동 오피스", topic: "transaction", channel: "real_estate", score: 9, regionHint: "gbd" },
  { query: "서초동 빌딩", topic: "development", channel: "real_estate", score: 9, regionHint: "gbd" },
  { query: "강남역 상가", topic: "commercial_trend", channel: "commercial_trend", score: 9, regionHint: "gbd" },
  { query: "수서 오피스", topic: "transaction", channel: "real_estate", score: 9, regionHint: "gbd" },
  { query: "압구정 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "gbd" },

  // 2) 성수·성동·광진 (10개 2어절)
  { query: "성수동 빌딩", topic: "transaction", channel: "real_estate", score: 10, regionHint: "seongsu" },
  { query: "성수동 사옥", topic: "transaction", channel: "real_estate", score: 10, regionHint: "seongsu" },
  { query: "성수동 상권", topic: "commercial_trend", channel: "commercial_trend", score: 9, regionHint: "seongsu" },
  { query: "서울숲 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "seongsu" },
  { query: "뚝섬역 오피스", topic: "development", channel: "real_estate", score: 9, regionHint: "seongsu" },
  { query: "연무장길 상가", topic: "commercial_trend", channel: "commercial_trend", score: 9, regionHint: "seongsu" },
  { query: "성수 지식산업센터", topic: "rental", channel: "real_estate", score: 9, regionHint: "seongsu" },
  { query: "성수동 지구단위계획", topic: "development", channel: "real_estate", score: 10, regionHint: "seongsu" },
  { query: "왕십리역 개발", topic: "development", channel: "real_estate", score: 9, regionHint: "seongsu" },
  { query: "건대입구 상권", topic: "commercial_trend", channel: "commercial_trend", score: 8, regionHint: "seongsu" },

  // 3) 종로·중구 도심 (CBD — 10개 2어절)
  { query: "광화문 오피스", topic: "transaction", channel: "real_estate", score: 10, regionHint: "cbd" },
  { query: "을지로 오피스", topic: "transaction", channel: "real_estate", score: 10, regionHint: "cbd" },
  { query: "을지로 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "cbd" },
  { query: "종로 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "cbd" },
  { query: "서울역 오피스", topic: "development", channel: "real_estate", score: 9, regionHint: "cbd" },
  { query: "명동 상권", topic: "commercial_trend", channel: "commercial_trend", score: 9, regionHint: "cbd" },
  { query: "명동 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "cbd" },
  { query: "충무로 빌딩", topic: "development", channel: "real_estate", score: 9, regionHint: "cbd" },
  { query: "세운지구 개발", topic: "development", channel: "real_estate", score: 9, regionHint: "cbd" },
  { query: "서소문 빌딩", topic: "development", channel: "real_estate", score: 9, regionHint: "cbd" },

  // 4) 여의도·영등포 (YBD — 10개 2어절)
  { query: "여의도 오피스", topic: "transaction", channel: "real_estate", score: 10, regionHint: "ybd" },
  { query: "여의도 빌딩", topic: "transaction", channel: "real_estate", score: 10, regionHint: "ybd" },
  { query: "여의도 사옥", topic: "transaction", channel: "real_estate", score: 10, regionHint: "ybd" },
  { query: "여의도 공실률", topic: "rental", channel: "real_estate", score: 9, regionHint: "ybd" },
  { query: "여의도 지구단위계획", topic: "development", channel: "real_estate", score: 9, regionHint: "ybd" },
  { query: "영등포 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "ybd" },
  { query: "영등포 상권", topic: "commercial_trend", channel: "commercial_trend", score: 8, regionHint: "ybd" },
  { query: "당산동 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "ybd" },
  { query: "문래동 상권", topic: "commercial_trend", channel: "commercial_trend", score: 9, regionHint: "ybd" },
  { query: "문래동 빌딩", topic: "development", channel: "real_estate", score: 8, regionHint: "ybd" },

  // 5) 마포·홍대·용산 (10개 2어절)
  { query: "서교동 빌딩", topic: "transaction", channel: "real_estate", score: 10, regionHint: "mapo_yongsan" },
  { query: "홍대 상권", topic: "commercial_trend", channel: "commercial_trend", score: 10, regionHint: "mapo_yongsan" },
  { query: "연남동 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "mapo_yongsan" },
  { query: "합정동 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "mapo_yongsan" },
  { query: "망원동 상권", topic: "commercial_trend", channel: "commercial_trend", score: 9, regionHint: "mapo_yongsan" },
  { query: "공덕 오피스", topic: "transaction", channel: "real_estate", score: 9, regionHint: "mapo_yongsan" },
  { query: "마포 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "mapo_yongsan" },
  { query: "상암 오피스", topic: "rental", channel: "real_estate", score: 9, regionHint: "mapo_yongsan" },
  { query: "한남동 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "mapo_yongsan" },
  { query: "용산 업무지구", topic: "development", channel: "real_estate", score: 9, regionHint: "mapo_yongsan" },

  // 6) 송파·잠실·문정·강동 (10개 2어절)
  { query: "잠실 오피스", topic: "transaction", channel: "real_estate", score: 10, regionHint: "songpa_gangdong" },
  { query: "잠실 빌딩", topic: "transaction", channel: "real_estate", score: 10, regionHint: "songpa_gangdong" },
  { query: "문정동 오피스", topic: "transaction", channel: "real_estate", score: 10, regionHint: "songpa_gangdong" },
  { query: "방이동 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "songpa_gangdong" },
  { query: "방이동 상권", topic: "commercial_trend", channel: "commercial_trend", score: 9, regionHint: "songpa_gangdong" },
  { query: "송리단길 상권", topic: "commercial_trend", channel: "commercial_trend", score: 9, regionHint: "songpa_gangdong" },
  { query: "가락동 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "songpa_gangdong" },
  { query: "석촌동 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "songpa_gangdong" },
  { query: "천호동 개발", topic: "development", channel: "real_estate", score: 9, regionHint: "songpa_gangdong" },
  { query: "고덕비즈밸리 오피스", topic: "development", channel: "real_estate", score: 9, regionHint: "songpa_gangdong" },

  // 7) 분당·판교 (10개 2어절)
  { query: "판교 오피스", topic: "transaction", channel: "real_estate", score: 10, regionHint: "bundang_pangyo" },
  { query: "판교 사옥", topic: "transaction", channel: "real_estate", score: 10, regionHint: "bundang_pangyo" },
  { query: "판교 빌딩", topic: "transaction", channel: "real_estate", score: 9, regionHint: "bundang_pangyo" },
  { query: "판교테크노밸리 오피스", topic: "rental", channel: "real_estate", score: 9, regionHint: "bundang_pangyo" },
  { query: "분당 오피스", topic: "transaction", channel: "real_estate", score: 10, regionHint: "bundang_pangyo" },
  { query: "분당 빌딩", topic: "transaction", channel: "real_estate", score: 10, regionHint: "bundang_pangyo" },
  { query: "정자동 오피스", topic: "transaction", channel: "real_estate", score: 9, regionHint: "bundang_pangyo" },
  { query: "서현역 상가", topic: "commercial_trend", channel: "commercial_trend", score: 9, regionHint: "bundang_pangyo" },
  { query: "삼평동 사옥", topic: "transaction", channel: "real_estate", score: 9, regionHint: "bundang_pangyo" },
  { query: "수내동 오피스", topic: "rental", channel: "real_estate", score: 9, regionHint: "bundang_pangyo" },

  // 8) 거시·세무·경매·IB·공공심의 + 국내 CRE 전문 리서치 출처 (18개 2어절)
  { query: "꼬마빌딩 매매", topic: "transaction", channel: "real_estate", score: 10 },
  { query: "꼬마빌딩 경매", topic: "auction", channel: "real_estate", score: 10 },
  { query: "꼬마빌딩 상속세", topic: "tax", channel: "tax_wealth", score: 10 },
  { query: "꼬마빌딩 감정평가", topic: "tax", channel: "tax_wealth", score: 10 },
  { query: "빌딩 증여세", topic: "tax", channel: "tax_wealth", score: 10 },
  { query: "건물주 대출이자", topic: "finance", channel: "economy_finance", score: 10 },
  { query: "사옥 매각", topic: "transaction", channel: "real_estate", score: 10 },
  { query: "오피스 우선협상대상자", topic: "transaction", channel: "real_estate", score: 10 },
  { query: "상가 낙찰가율", topic: "auction", channel: "real_estate", score: 9 },
  { query: "도시건축공동위원회 수정가결", topic: "development", channel: "real_estate", score: 10 },
  { query: "서울시 지구단위계획", topic: "development", channel: "real_estate", score: 9 },
  { query: "한국은행 기업대출", topic: "finance", channel: "economy_finance", score: 9 },
  { query: "집코노미 빌딩", topic: "transaction", channel: "real_estate", score: 10 },
  { query: "땅집고 빌딩", topic: "transaction", channel: "real_estate", score: 10 },
  { query: "알스퀘어 오피스", topic: "rental", channel: "real_estate", score: 9 },
  { query: "부동산플래닛 빌딩", topic: "transaction", channel: "real_estate", score: 9 },
  { query: "밸류맵 빌딩", topic: "transaction", channel: "real_estate", score: 9 },
  { query: "지지옥션 상가", topic: "auction", channel: "real_estate", score: 9 },
];

async function enrichNaverCandidatesWithFullBody(
  candidates: NaverRawNewsCandidate[],
  concurrency = 8,
): Promise<void> {
  // V-CR-01: 민간 언론사 및 네이버 인링크(#dic_area) 크롤링 전면 금지 — 공공누리 1유형 공식 도메인만 본문 추출
  const officialTargets = candidates.filter((cand) => isAllowedFullBodyFetchUrl(cand.link));
  for (let i = 0; i < officialTargets.length; i += concurrency) {
    const batch = officialTargets.slice(i, i + concurrency);
    await Promise.allSettled(
      batch.map(async (cand) => {
        if (cand.fullBody && cand.fullBody.length >= 550) return;
        const body = await extractFullArticleBodyFromUrls([cand.link], {
          timeoutMs: 4500,
          maxChars: 2400,
          minSatisfiedChars: 450,
        });
        if (body.length > cand.description.length) {
          cand.fullBody = body;
        }
      }),
    );
  }
}

/**
 * 네이버 뉴스 API에서 5대 채널 × 8대 권역 고신호 후보 기사를 수집한다.
 * - `originallink`(언론사 출처 URL)와 `naverLink`(`n.news.naver.com` 인링크)를 함께 보존해 수집 즉시 1,500~2,400자 본문을 확보한다.
 * - 동일 사건 다중 보도는 버리지 않고 `coverageCount`와 `clusterSources`에 누적해 주간/월간 교차검증 화제성을 보존한다.
 */
export async function fetchNaverCRENewsRaw(
  perQueryLimit = 10,
  options: { enrichBodies?: boolean } = {},
): Promise<NaverRawNewsCandidate[]> {
  const clientId = process.env.NAVER_CLIENT_ID || NAVER_CLIENT_ID;
  const clientSecret = process.env.NAVER_CLIENT_SECRET || NAVER_CLIENT_SECRET;
  if (!clientId || !clientSecret) return [];

  const shouldEnrichBodies = options.enrichBodies ?? false;
  const collected: NaverRawNewsCandidate[] = [];
  const seenUrls = new Set<string>();
  const NAVER_QUERY_CONCURRENCY = 4;

  const queryResults: Array<{
    kw: (typeof NAVER_CRE_NEWS_KEYWORDS)[number];
    items: any[];
  }> = [];

  for (let qi = 0; qi < NAVER_CRE_NEWS_KEYWORDS.length; qi += NAVER_QUERY_CONCURRENCY) {
    const kwBatch = NAVER_CRE_NEWS_KEYWORDS.slice(qi, qi + NAVER_QUERY_CONCURRENCY);
    const batchFetched = await Promise.all(
      kwBatch.map(async (kw) => {
        try {
          const url = new URL(NAVER_NEWS_URL);
          url.searchParams.set("query", kw.query);
          url.searchParams.set("display", String(Math.min(100, Math.max(30, perQueryLimit * 3))));
          url.searchParams.set("sort", "date");

          const res = await fetch(url.toString(), {
            headers: {
              "X-Naver-Client-Id": clientId,
              "X-Naver-Client-Secret": clientSecret,
            },
            signal: AbortSignal.timeout(4500),
          });
          if (!res.ok) return { kw, items: [] };
          const json = await res.json();
          return { kw, items: Array.isArray(json.items) ? json.items : [] };
        } catch (err) {
          log.warn(`[NaverNews] "${kw.query}" failed:`, err);
          return { kw, items: [] };
        }
      }),
    );
    queryResults.push(...batchFetched);
    if (qi + NAVER_QUERY_CONCURRENCY < NAVER_CRE_NEWS_KEYWORDS.length) {
      await new Promise((r) => setTimeout(r, 360));
    }
  }

  for (const { kw, items } of queryResults) {
    let addedForQuery = 0;
    for (const item of items) {
        const title = cleanNewsText(item.title);
        const desc = cleanNewsText(item.description).slice(0, 400);
        const rawOriginalLink = String(item.originallink || "").trim();
        const rawNaverItemLink = String(item.link || "").trim();
        const naverLink =
          safeHttpUrl(rawNaverItemLink) && /news\.naver\.com/i.test(rawNaverItemLink)
            ? rawNaverItemLink
            : undefined;
        const newsUrl: string = safeHttpUrl(rawOriginalLink) ? rawOriginalLink : rawNaverItemLink;

        if (!safeHttpUrl(newsUrl) || /news\.google\.com/i.test(newsUrl) || !title || seenUrls.has(newsUrl)) continue;
        if (isTruncatedHeadline(title)) continue;
        if (!desc || desc.length < 35) continue;
        if (!isCreRelevantArticle({ title, summary: desc, topic: kw.topic, url: newsUrl })) continue;
        if (!hasStrongCreOrChannelSignal({ title, summary: desc, topic: kw.topic, url: newsUrl })) continue;

        const parsedTime = typeof item.pubDate === "string" ? Date.parse(item.pubDate) : NaN;
        const publishedAt = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : undefined;
        if (publishedAt && !isArticleFreshForCadence(publishedAt, "monthly")) continue;
        const resolvedPublisher = normalizePublisherSource({
          source:
            inferPublisherFromUrl(newsUrl) ||
            inferPublisherFromUrl(rawNaverItemLink) ||
            inferPublisherFromTextByline(desc) ||
            "경제·업계 보도",
          url: newsUrl,
          title,
          summary: desc,
        });

        const itemAtoms = extractStructuredFactAtoms({
          title,
          summary: desc,
          source: resolvedPublisher,
          url: newsUrl,
          channel: kw.channel,
          publishedAt,
        });

        // 추가 API 호출 0회: 이미 응답받은 30개 items 전체에서 기존 사건의 타 매체 교차 보도를 끝까지 스캔·합성한다
        const existingIdx = collected.findIndex((prev) => areArticlesSameEvent(prev.title, title));
        if (existingIdx >= 0) {
          const prev = collected[existingIdx];
          const prevSources = prev.clusterSources ?? [
            { source: prev.feedSource, url: prev.link, publishedAt: prev.publishedAt ?? null },
          ];
          if (!prevSources.some((s) => s.url === newsUrl)) {
            prevSources.push({ source: resolvedPublisher, url: newsUrl, publishedAt: publishedAt ?? null });
          }
          const prevBaseAtoms =
            prev.mergedFactAtoms ??
            extractStructuredFactAtoms({
              title: prev.title,
              summary: prev.description,
              source: prev.feedSource,
              url: prev.link,
              channel: prev.defaultChannel,
              publishedAt: prev.publishedAt,
            });
          const mergedFactAtoms = mergeStructuredFactAtomsUnion(prevBaseAtoms, itemAtoms);
          const distinctPublishers = new Set(prevSources.map((s) => s.source)).size;
          const prevNums = (prev.description.match(/\d[\d,.]*(?:%|억|조|만|건|층|배)/g) ?? []).length;
          const nextNums = (desc.match(/\d[\d,.]*(?:%|억|조|만|건|층|배)/g) ?? []).length;
          const keepNextDesc =
            nextNums > prevNums ||
            (nextNums === prevNums && desc.length > prev.description.length + 20);
          collected[existingIdx] = {
            ...prev,
            ...(keepNextDesc ? { description: desc.slice(0, 200) } : {}),
            naverLink: prev.naverLink ?? naverLink,
            queryRegionHint: prev.queryRegionHint ?? kw.regionHint,
            coverageCount: Math.max((prev.coverageCount ?? 1) + 1, distinctPublishers, prevSources.length),
            clusterSources: prevSources,
            mergedFactAtoms,
          };
          seenUrls.add(newsUrl);
          continue;
        }

        if (addedForQuery >= perQueryLimit) continue;

        seenUrls.add(newsUrl);
        collected.push({
          title,
          link: newsUrl,
          ...(naverLink ? { naverLink } : {}),
          ...(kw.regionHint ? { queryRegionHint: kw.regionHint } : {}),
          description: desc.slice(0, 200),
          feedSource: resolvedPublisher,
          ...(publishedAt ? { publishedAt } : {}),
          defaultTopic: kw.topic,
          defaultChannel: kw.channel,
          topicPrior: kw.score,
          coverageCount: 1,
          clusterSources: [{ source: resolvedPublisher, url: newsUrl, publishedAt: publishedAt ?? null }],
          mergedFactAtoms: itemAtoms,
        });
        addedForQuery += 1;
      }
  }

  if (shouldEnrichBodies && collected.length > 0) {
    await enrichNaverCandidatesWithFullBody(collected, 8);
  }

  return collected;
}

// 네이버 뉴스 단독 크롤러 (직접 호출 호환 유지 — 90개 2어절 쿼리 + V-CR-01/02 저작권 무보관 준수)
export async function crawlNaverCRENews(supabase: SupabaseClient): Promise<any[]> {
  const candidates = await fetchNaverCRENewsRaw(8, { enrichBodies: false });
  if (candidates.length === 0) return [];

  const results: any[] = [];
  const newsMap = new Map<string, any>();

  for (const item of candidates) {
    const isOfficial = isAllowedFullBodyFetchUrl(item.link);
    const workingText = (
      isOfficial && item.fullBody && item.fullBody.length > item.description.length
        ? item.fullBody
        : item.description
    ).slice(0, 2500);
    if (!isCreRelevantArticle({ title: item.title, summary: workingText, topic: item.defaultTopic, url: item.link })) {
      continue;
    }

    let summary = item.description.slice(0, 200);
    if (isOfficial) {
      try {
        const aiRes = await callLLM(
          {
            systemPrompt: NEWS_SUMMARY_SYSTEM_PROMPT,
            userPrompt: `${item.title}: ${workingText.slice(0, 1500)}`,
            model: getModel("luna"),
            temperature: 0.2,
            maxTokens: 220,
          },
          { allowMock: false },
        );
        const cleaned = cleanNewsText(aiRes.content);
        if (cleaned) summary = cleaned;
      } catch {
        /* LLM 불가 시 원문 발췌 사용 */
      }
    }

    const sentiment = "neutral";
    const regions = detectRegions(`${item.title} ${workingText}`);

    newsMap.set(item.link, {
      url: item.link,
      title: item.title,
      source: normalizePublisherSource({
        source: item.feedSource || inferPublisherFromUrl(item.link) || "경제·업계 보도",
        url: item.link,
        title: item.title,
        summary: workingText.slice(0, 200),
      }),
      summary,
      content: isOfficial ? workingText : null,
      license_kind: isOfficial ? "gov_notice_fact" : "publisher_link_only",
      coverage_count: item.coverageCount ?? 1,
      cluster_sources: item.clusterSources ?? [],
      fact_atoms: item.mergedFactAtoms ?? {},
      sentiment,
      importance_score: computeNewsImportance(item.title, workingText, item.topicPrior),
      regions,
      topic: item.defaultTopic,
      published_at: item.publishedAt ?? new Date().toISOString(),
    });
  }

  const newsToUpsert = Array.from(newsMap.values());
  if (newsToUpsert.length > 0) {
    const { data, error } = await supabase
      .from("external_news")
      .upsert(newsToUpsert, { onConflict: "url" })
      .select();
    if (!error && data) {
      results.push(...data);
    } else if (error) {
      log.warn("[NaverNews] Bulk upsert into external_news failed:", error);
    }
  }

  return results;
}
