/**
 * @file src/domain/external/fact-card-extractor.ts
 * @description 저작권 준법(비저작성 정형 팩트 추출) 입수 게이트 · 사건 클러스터 ID · 완성도 점수 SSOT.
 *
 * 원칙:
 *  - 언론사 기사 원문 전문을 크롤링·복제하지 않고, 제목·스니펫·공공 보도자료에서
 *    정형 사실(수치·단위·권역·발행주체·절단 여부)만 결정론적으로 구조화한다.
 *  - 말줄임(`...`/`…`)으로 잘린 제목은 `isTruncatedTitle = true`로 격리해 LLM 추론 환각을 원천 봉쇄한다.
 *  - 동일 사건의 복수 언론사 보도를 `eventClusterId`로 묶어 주간/월간 다중보도 화제성(`coverageCount`)을 계산한다.
 */

import { createHash } from "node:crypto";
import {
  extractEventTokens,
  inferPublisherFromTextByline,
  inferPublisherFromUrl,
  resolveNewsChannel,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import { detectStandardRegions } from "./collector-regions";
import {
  classifyNewsLicenseKind,
  detectCompetitorPrArticle,
  extractStructuredFactAtoms,
  type NewsLicenseKind,
  type StructuredFactAtoms,
} from "@/domain/magazine/fact-atoms";

export {
  classifyNewsLicenseKind,
  detectCompetitorPrArticle,
  extractStructuredFactAtoms,
  formatFactAtomsForLlm,
  type ClusterSourceEntry,
  type NewsLicenseKind,
  type StructuredFactAtoms,
} from "@/domain/magazine/fact-atoms";

export type NewsSourceTier = "official_kogl1" | "research_house" | "media_meta";
export type NewsSourceKind = "official_notice" | "press";
export type ParcelLegalStage = "공람" | "결정" | "착공" | "준공";

export interface ParcelLegalContext {
  scope: "parcel" | "district";
  pnu: string | null;
  legalStage: ParcelLegalStage | null;
}

export interface ExtractedNumericFact {
  raw: string;
  unit: string;
}

export interface ArticleFactCard {
  sourceTier: NewsSourceTier;
  sourceKind: NewsSourceKind;
  parcelLegalContext: ParcelLegalContext;
  isTruncatedTitle: boolean;
  eventClusterId: string;
  channel: SpecificNewsChannelId;
  regions: string[];
  verifiedNumbers: ExtractedNumericFact[];
  eventDate: string | null;
  completenessScore: number;
  rejectReasons: string[];
  licenseKind: NewsLicenseKind;
  isCompetitorPr: boolean;
  factAtoms: StructuredFactAtoms;
}

const OFFICIAL_KOGL1_SOURCE_RE =
  /서울시|국토교통부|국토부|기획재정부|기재부|국세청|금융위원회|금융위|한국은행|한국부동산원|행정안전부|중소벤처기업부|정책브리핑/;
const OFFICIAL_KOGL1_URL_RE =
  /(?:\.go\.kr|bok\.or\.kr|reb\.or\.kr|korea\.kr)(?:\/|$)/i;

const RESEARCH_HOUSE_RE =
  /CBRE|쿠시먼|Cushman|JLL|세빌스|Savills|알스퀘어|RSQUARE|부동산플래닛|젠스타메이트|교보리얼코|메이트플러스/i;

const TRUNCATED_TITLE_RE = /(?:\.\.\.|…|⋯)\s*$/;
const NUMERIC_FACT_RE =
  /(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(조\s*(?:\d{1,4}(?:,\d{3})*|\d+)\s*억\s*원?|억\s*(?:\d{1,4}(?:,\d{3})*|\d+)\s*만\s*원?|조\s*원|억\s*원|억|만\s*원|%포인트|%p|%|bp|㎡|평|층|가구|건|배|곳|년|개월)/g;

const GENERIC_PRESS_SOURCE_RE = /^(?:네이버뉴스|구글뉴스|경제·업계\s*보도|업계\s*보도|언론\s*보도|뉴스)$/;
const FEED_SOURCE_ALIASES: Readonly<Record<string, string>> = {
  SedailyRE: "서울경제",
  "Hankyung RE": "한국경제",
  "한국은행 공식 보도자료": "한국은행",
  "서울시 도시계획 공식": "서울시",
  "서울시 정비사업 정보몽땅": "서울시",
  "정책브리핑 세제·금융 공식": "대한민국 정책브리핑",
  "국토부 공공·보도자료": "국토교통부",
};

/** 실제 URL/제목의 서브브랜드 매체를 정확히 정규화하고 RSS 섹션 접미어('매일경제 경제', '아시아경제 부동산' 등)를 매체명으로 통일한다. */
export function normalizePublisherSource(params: {
  source?: string | null;
  url?: string | null;
  title?: string | null;
  summary?: string | null;
}): string {
  const rawSrc = String(params.source ?? "").trim();
  const url = String(params.url ?? "").toLowerCase();
  const title = String(params.title ?? "");
  if (url.includes("realty.chosun.com") || /땅집고/.test(title)) {
    return "땅집고";
  }
  let src = FEED_SOURCE_ALIASES[rawSrc] ?? rawSrc;
  if (!src || GENERIC_PRESS_SOURCE_RE.test(src)) {
    const recovered =
      inferPublisherFromUrl(params.url) ||
      inferPublisherFromTextByline(params.summary) ||
      inferPublisherFromTextByline(params.title);
    if (recovered) src = recovered;
  }
  if (!src) return "업계 보도";
  if (/^공공데이터/.test(src)) return src;
  if (/^정책브리핑\s+/.test(src)) return "대한민국 정책브리핑";
  if (/^서울시\s+.*공식$/.test(src)) return "서울시";
  const cleaned = src
    .replace(
      /^(한국경제|매일경제|서울경제|아시아경제|파이낸셜뉴스|머니투데이|이데일리|헤럴드경제|조선비즈|연합뉴스|뉴시스|뉴스1|동아일보|중앙일보|조선일보|문화일보|한국일보|세계일보|국민일보|경향신문|한겨레|대한경제|아주경제|브릿지경제|디지털타임스|조세일보)\s+(?:부동산|경제(?:·금융)?|금융|증권|산업|정책(?:·경제)?|문화(?:·라이프|·아르떼)?|라이프|사회|정치|국제|마켓|머니|기획|이슈)$/u,
      "$1",
    )
    .trim();
  return cleaned || "업계 보도";
}

export interface ClaimTupleIntegrityResult {
  valid: boolean;
  routeAsLinkCard: boolean;
  reason?: "THIN_SNIPPET_DROPPED" | "LINK_CARD_ONLY";
}

const CONTEXTUAL_METRIC_LABEL_RE =
  /[가-힣]{2,}/;

/**
 * 스니펫 빈약 기사의 숫자 토큰만 추출해 비문("3.3㎡와 1억 원, 5975만 원이 나옵니다")이 생성되는 것을
 * LLM 호출 전 단계에서 차단하고, 적격 링크 카드 라우팅 여부를 판별한다(F03/F04, EG-04).
 */
export function validateClaimTupleIntegrity(item: {
  title?: string | null;
  summary?: string | null;
  licenseKind?: string | null;
  factAtoms?: StructuredFactAtoms;
}): ClaimTupleIntegrityResult {
  const lic = item.licenseKind ?? "publisher_link_only";
  if (lic === "public_stat_open" || lic === "gov_notice_fact" || lic === "publisher_contracted") {
    return { valid: true, routeAsLinkCard: false };
  }
  const title = String(item.title ?? "").trim();
  const summary = String(item.summary ?? "").trim();
  const atoms = item.factAtoms;
  if (!title || title.length < 8) {
    return { valid: false, routeAsLinkCard: false, reason: "THIN_SNIPPET_DROPPED" };
  }
  const hasActorOrStage = Boolean(atoms?.actor || atoms?.legalStage);
  const meaningfulMetrics = (atoms?.metrics ?? []).filter(
    (m) => Boolean(m.label && CONTEXTUAL_METRIC_LABEL_RE.test(m.label)) || Boolean(m.direction),
  );
  const hasFragmentedCurrencyPair =
    /\d+(?:\.\d+)?\s*(?:㎡|평)[^\n다]{0,12}\d+(?:,\d{3})*\s*(?:억|만)\s*원?/.test(summary) &&
    !/[다요죠][.!?]/.test(summary);
  const hasRichSummary = summary.length >= 45 && !hasFragmentedCurrencyPair;

  if (hasFragmentedCurrencyPair || (!hasRichSummary && meaningfulMetrics.length === 0 && !hasActorOrStage)) {
    return { valid: true, routeAsLinkCard: true, reason: "LINK_CARD_ONLY" };
  }
  if ((atoms?.metrics?.length ?? 0) >= 2 && meaningfulMetrics.length <= 1 && summary.length < 36) {
    return { valid: true, routeAsLinkCard: true, reason: "LINK_CARD_ONLY" };
  }
  return { valid: true, routeAsLinkCard: false };
}

const CELEBRITY_REPORT_GOSSIP_RE =
  /서장훈|권유리|비·김태희|전지현|손예진|하정우|이병헌|유재석|송혜교|이효리|임영웅|입이\s*떡|놀라운\s*시세|연예인\s*빌딩|연세\s*\d+만원/;

export function isTruncatedHeadline(title: string | null | undefined): boolean {
  const t = String(title ?? "").trim();
  if (!t) return true;
  return TRUNCATED_TITLE_RE.test(t);
}

const OFFICIAL_NOTICE_HEADLINE_RE = /\[(?:공고|고시|열람공고|행정예고|보도자료)\]|(?:고시|열람공고|행정예고)\s*(?:제?\d+호)?/;
const PNU_19_RE = /\b(\d{19})\b/;
const PARCEL_LOT_RE = /(?:[가-힣]+동|[가-힣]+리)\s*\d+(?:-\d+)?번지/;
const LEGAL_STAGE_RULES: ReadonlyArray<{ stage: ParcelLegalStage; re: RegExp }> = [
  { stage: "공람", re: /열람공고|주민공람|공람\s*공고|공람/ },
  { stage: "결정", re: /결정\s*고시|구역\s*지정\s*결정|정비구역\s*결정|실시계획\s*인가|사업시행인가/ },
  { stage: "착공", re: /착공\s*신고|착공식|착공\s*돌입|착공/ },
  { stage: "준공", re: /준공\s*인가|사용승인|준공\s*완료|준공/ },
];

export function extractParcelLegalContext(text: string): ParcelLegalContext {
  const normalized = String(text ?? "");
  const pnuMatch = normalized.match(PNU_19_RE);
  const hasParcelLot = Boolean(pnuMatch || PARCEL_LOT_RE.test(normalized));
  let legalStage: ParcelLegalStage | null = null;
  for (const rule of LEGAL_STAGE_RULES) {
    if (rule.re.test(normalized)) {
      legalStage = rule.stage;
      break;
    }
  }
  return {
    scope: hasParcelLot || legalStage ? "parcel" : "district",
    pnu: pnuMatch ? pnuMatch[1] : null,
    legalStage,
  };
}

export function classifySourceTier(params: {
  source?: string | null;
  url?: string | null;
  title?: string | null;
}): NewsSourceTier {
  const src = String(params.source ?? "");
  const url = String(params.url ?? "");
  const title = String(params.title ?? "");
  if (OFFICIAL_KOGL1_URL_RE.test(url) || OFFICIAL_KOGL1_SOURCE_RE.test(src)) {
    return "official_kogl1";
  }
  if (RESEARCH_HOUSE_RE.test(src) || RESEARCH_HOUSE_RE.test(title)) {
    return "research_house";
  }
  return "media_meta";
}

/**
 * 제목의 핵심 어절 토큰을 정렬·해시해 결정론적 사건 클러스터 ID를 산출한다.
 * 동일 사건을 여러 언론사가 보도해도 상위 4개 핵심 토큰이 같으면 같은 클러스터로 수렴한다.
 */
export function buildEventClusterId(
  title: string,
  publishedIso?: string | null,
  options?: { stableStatKey?: string | null; observedPeriod?: string | null },
): string {
  if (options?.stableStatKey && options.stableStatKey.trim()) {
    return `evt_${createHash("sha256").update(options.stableStatKey.trim()).digest("hex").slice(0, 14)}`;
  }
  const tokens = Array.from(extractEventTokens(title)).sort().slice(0, 5);
  // 관측 기간(2026년 3분기, 2026년 10월 등)이 명시되어 있거나 통계 제목이면 수집일 7일 버킷으로 ID가 바뀌지 않게 고정한다.
  const periodAnchor =
    options?.observedPeriod?.trim() ||
    (() => {
      const mQ = String(title ?? "").match(/(20\d{2})\s*년\s*([1-4])\s*분기/);
      if (mQ) return `${mQ[1]}Q${mQ[2]}`;
      const mM = String(title ?? "").match(/(20\d{2})\s*년\s*(\d{1,2})\s*월/);
      if (mM) return `${mM[1]}-${mM[2].padStart(2, "0")}`;
      if (/(?:공실률|임대동향|임대가격지수|기준금리|기업대출금리|R-ONE|ECOS|세수\s*추계|OECD)/.test(title)) {
        return "stat_stable";
      }
      return null;
    })();
  const bucket =
    periodAnchor ??
    (() => {
      const ms = publishedIso ? Date.parse(publishedIso) : NaN;
      if (!Number.isFinite(ms)) return "w0";
      // 7일 단위 버킷으로 먼 과거 동일 키워드 충돌 방지
      return `w${Math.floor(ms / (7 * 86_400_000))}`;
    })();
  const basis = tokens.length >= 2 ? `${bucket}:${tokens.join("|")}` : `${bucket}:${title.trim().toLowerCase()}`;
  return `evt_${createHash("sha256").update(basis).digest("hex").slice(0, 14)}`;
}

export function extractVerifiedNumericFacts(text: string): ExtractedNumericFact[] {
  const found: ExtractedNumericFact[] = [];
  const seen = new Set<string>();
  const matches = String(text ?? "").matchAll(NUMERIC_FACT_RE);
  for (const m of matches) {
    let rawUnit = m[2].replace(/\s+/g, " ").trim();
    const compoundMatch = rawUnit.match(/^(조|억)\s*(\d{1,4}(?:,\d{3})*)\s*(억|만)\s*(원)?$/);
    const raw = compoundMatch
      ? `${m[1]}${compoundMatch[1]} ${compoundMatch[2]}${compoundMatch[3]}원`
      : `${m[1]}${rawUnit.replace(/\s+/g, "")}`;
    const unit = compoundMatch ? `${compoundMatch[1]}·${compoundMatch[3]}원` : rawUnit.replace(/\s+/g, "");
    if (seen.has(raw)) continue;
    seen.add(raw);
    found.push({ raw, unit });
    if (found.length >= 8) break;
  }
  return found;
}

const REPORT_GENERIC_STOPWORDS = new Set([
  "서울",
  "전국",
  "부동산",
  "상업용",
  "빌딩",
  "오피스",
  "시장",
  "거래",
  "올해",
  "내년",
  "분기",
  "대비",
  "전망",
]);

function extractReportTopicTokens(text: string): Set<string> {
  const tokens = new Set<string>();
  const matches = String(text ?? "").match(/[가-힣A-Za-z0-9]{2,}/g) ?? [];
  for (const m of matches) {
    const t = m.toLowerCase();
    if (REPORT_GENERIC_STOPWORDS.has(t)) continue;
    tokens.add(t);
  }
  return tokens;
}

/**
 * 리서치 리포트 테이블(`external_reports`) 입수 전용 강경 필터.
 * 연예인 빌딩 가십, 종합 브리핑 라운드업(`[먼데이 시그널]`/`[부동산브리핑]`/`[원빌딩 시선]`),
 * 절단 제목, 제목-요약 주제 불일치, 타 기관 명의 혼입을 원천 차단한다.
 */
export function isCleanCreResearchReport(params: {
  title: string;
  summary?: string | null;
  institution?: string | null;
}): boolean {
  const title = String(params.title ?? "").trim();
  const summary = String(params.summary ?? "").trim();
  const institution = String(params.institution ?? "").trim();
  const combined = `${title} ${summary}`;
  if (!title || title.length < 10) return false;
  if (isTruncatedHeadline(title)) return false;
  if (CELEBRITY_REPORT_GOSSIP_RE.test(combined)) return false;
  if (
    /^\[(?:부동산\s*먼데이\s*시그널|부동산\s*브리핑|부동산브리핑|부동산\s*현장탐방|원빌딩\s*시선|Invest&Law|Special|조간|석간|뉴스\s*브리핑)\]/i.test(
      title,
    )
  ) {
    return false;
  }
  if (/서울\s*아파트|아파트\s*거래액/.test(combined)) return false;
  if (
    institution &&
    /부동산플래닛/.test(institution) &&
    /(?:신영에셋|하나증권|원빌딩)/.test(title)
  ) {
    return false;
  }
  // 제목과 요약이 완전히 무관한 다른 문단(검색 스니펫 엇갈림)인 경우 차단
  if (summary.length >= 16) {
    const titleTokens = extractReportTopicTokens(title);
    const summaryTokens = extractReportTopicTokens(summary);
    if (titleTokens.size >= 2 && summaryTokens.size >= 2) {
      let overlap = 0;
      for (const t of titleTokens) {
        if (
          summaryTokens.has(t) ||
          Array.from(summaryTokens).some((s) => s.includes(t) || t.includes(s))
        ) {
          overlap += 1;
          break;
        }
      }
      if (overlap === 0) return false;
    }
  }
  return true;
}

/**
 * 뉴스 기사 1건에 대해 저작권 준법 정형 팩트 카드 + 완성도 점수(0~100)를 산출한다.
 */
export function evaluateArticleFactCard(params: {
  title: string;
  summary?: string | null;
  content?: string | null;
  source?: string | null;
  url?: string | null;
  topic?: string | null;
  channel?: string | null;
  publishedAt?: string | null;
}): ArticleFactCard {
  const title = String(params.title ?? "").trim();
  const body = String(params.summary || params.content || "").trim();
  const combined = `${title} ${body}`;
  const rejectReasons: string[] = [];

  const truncated = isTruncatedHeadline(title);
  if (truncated) rejectReasons.push("TRUNCATED_TITLE");

  const sourceTier = classifySourceTier({
    source: params.source,
    url: params.url,
    title,
  });
  const sourceKind: NewsSourceKind =
    sourceTier === "official_kogl1" || OFFICIAL_NOTICE_HEADLINE_RE.test(title)
      ? "official_notice"
      : "press";
  const parcelLegalContext = extractParcelLegalContext(combined);

  const regions = detectStandardRegions(combined);
  const channel = resolveNewsChannel({
    channel: params.channel ?? undefined,
    topic: params.topic ?? undefined,
    title,
    summary: body,
    source: params.source ?? undefined,
  });

  const verifiedNumbers = extractVerifiedNumericFacts(combined);
  const eventClusterId = buildEventClusterId(title, params.publishedAt);
  const eventDate =
    params.publishedAt && Number.isFinite(Date.parse(params.publishedAt))
      ? new Date(Date.parse(params.publishedAt)).toISOString().slice(0, 10)
      : null;

  // 완성도 점수 (0~100): 원문 길이 + 출처 등급 + 수치 근거 + 권역 특화 + 비절단 가산
  let score = 40;
  if (sourceTier === "official_kogl1") score += 22;
  else if (sourceTier === "research_house") score += 16;
  else score += 6;

  if (body.length >= 160) score += 18;
  else if (body.length >= 90) score += 12;
  else if (body.length >= 45) score += 5;
  else {
    score -= 22;
    rejectReasons.push("SHORT_SNIPPET");
  }

  if (verifiedNumbers.length >= 2) score += 12;
  else if (verifiedNumbers.length === 1) score += 7;

  if (!regions.includes("all")) score += 8;

  if (truncated) score -= 45;
  if (!eventDate) {
    score -= 10;
    rejectReasons.push("MISSING_PUBLISHED_AT");
  }

  // 제목과 본문이 사실상 동일(스텁)하거나 수치·결론 없는 단신 스텁이면 대폭 감점
  const normT = title.replace(/\s+/g, "");
  const normB = body.replace(/\s+/g, "");
  if (normT.length >= 8 && normB.length <= normT.length + 16 && normB.startsWith(normT.slice(0, 12))) {
    score -= 30;
    rejectReasons.push("BODYLESS_STUB");
  } else if (body.length > 0 && body.length < 70 && !/[다요][.!?]?$/.test(body)) {
    score -= 20;
    rejectReasons.push("NOMINAL_STUB");
  } else if (
    verifiedNumbers.length === 0 &&
    body.length < 100 &&
    /(?:다뤘습니다|발표했습니다|추진됩니다|우려하고\s*있습니다)\.?$/.test(body)
  ) {
    score -= 40;
    rejectReasons.push("FACTLESS_ANNOUNCEMENT_STUB");
  }

  const completenessScore = Math.max(0, Math.min(100, score));
  const licenseKind = classifyNewsLicenseKind({
    source: params.source,
    url: params.url,
    title,
    summary: body,
    sourceTier,
  });
  const isCompetitorPr = detectCompetitorPrArticle({
    title,
    summary: body,
    source: params.source,
  });
  if (isCompetitorPr) rejectReasons.push("COMPETITOR_PR");
  if (licenseKind === "kogl_type4_restricted") rejectReasons.push("KOGL4_RESTRICTED");

  const factAtoms = extractStructuredFactAtoms({
    title,
    summary: body,
    source: params.source,
    url: params.url,
    channel,
    publishedAt: params.publishedAt,
    sourceTier,
    explicitLicenseKind: licenseKind,
  });

  return {
    sourceTier,
    sourceKind,
    parcelLegalContext,
    isTruncatedTitle: truncated,
    eventClusterId,
    channel,
    regions,
    verifiedNumbers,
    eventDate,
    completenessScore,
    rejectReasons,
    licenseKind,
    isCompetitorPr,
    factAtoms,
  };
}
