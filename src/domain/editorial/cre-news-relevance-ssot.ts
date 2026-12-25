/**
 * @file src/domain/editorial/cre-news-relevance-ssot.ts
 * @description 한국 상업용 부동산(30억~300억 중소형 빌딩) 뉴스 적합성·오프토픽 하드 차단 단일 코드 SSoT (헌법 §6 · Rule 117~118).
 *
 * 소비자 (4대 경로 공용):
 *  1) 뉴스 수집·채널 분류 (`src/domain/magazine/news-channels.ts` -> `isCreRelevantArticle`)
 *  2) 뉴스레터 v12 라이브 배치 (`src/domain/magazine/v11/v11-live-batch.ts` -> `isHighValueCreNews`)
 *  3) 시장동향 우측 서랍 관련 뉴스 (`src/domain/trends/unified-market-snapshot.ts`)
 *  4) 실운영·골든 감사 게이트 (`scripts/qa/newsletter-live-audit.mts`, `scripts/qa/gold10-board.mts`)
 *
 * 순수 모듈 원칙: Node `fs`나 `env`에 의존하지 않아 서버·브라우저·오프라인 테스트에서 동일하게 동작한다.
 */

export type CreNewsHardBlockReason =
  | "empty_text"
  | "labor_dispute"
  | "personal_credit"
  | "housing_tax_only"
  | "unlinked_macro_or_repo"
  | "general_off_topic"
  | "provincial_non_metro"
  | "missing_cre_signal";

export interface CreNewsCandidateLike {
  title?: string | null;
  summary?: string | null;
  regions?: readonly string[] | null;
}

/** 순수 노사·임금 협상·파업 기사 ('서울사옥' 부속 키워드가 있어도 제목에 사옥 거래가 없으면 차단) */
export const HARD_OFF_TOPIC_LABOR_RE =
  /(?:노사.*(?:합의|임금|협상|파업|교섭)|임금\s*(?:\d+(?:\.\d+)?%\s*)?인상|단체협약|호봉\s*인상|파업\s*철회|열차\s*운행)/i;

/** 제목에 실제 사옥 거래·개발이 명시된 예외 패턴 (헌법 §6) */
export const EXPLICIT_HQ_DEAL_TITLE_RE = /사옥\s*(?:매각|매입|인수|신축|임대|거래|개발)/i;

/** 서민·개인 중금리 신용대출 및 소비자 금융 단신 (예: 저축은행 중금리 15.97%) */
export const HARD_OFF_TOPIC_PERSONAL_CREDIT_RE =
  /(?:저축은행.*적자|페퍼저축은행|카드사.*실적|저축은행\s*중금리|중금리\s*대출\s*상한|서민\s*금리|서민\s*금융|햇살론|사잇돌|카드론|현금서비스|가계\s*신용대출|소액\s*생계비\s*대출|법정\s*최고금리)/i;

/** 상업용 부속토지 별도합산과 무관한 순수 주택(1주택·다주택·아파트) 종부세·양도세 단신 */
export const HARD_OFF_TOPIC_HOUSING_TAX_ONLY_RE =
  /(?:비거주\s*1주택|실거주\s*1주택|1주택자?\s*종부세|다주택자?\s*(?:종부세|양도세|중과)|아파트\s*(?:종부세|양도세|보유세)|주택분\s*종부세)/i;

/** 국내 빌딩 조달금리·수익률 직접 고리가 없는 해외 물가 단신(미 PCE) 및 한은 단기 유동성 조절(RP매각) */
export const HARD_OFF_TOPIC_UNLINKED_MACRO_RE =
  /(?:미\s*PCE|미국\s*PCE|미국\s*개인소비지출|미\s*소비자물가|미국\s*소비자물가|미\s*근원\s*물가|RP\s*매각|환매조건부채권\s*매각)/i;

/** 상업용 빌딩·별도합산·기업 담보대출이 명시된 직접 CRE 오버라이드 */
export const EXPLICIT_CRE_OVERRIDE_RE =
  /(?:상업용\s*부동산|상업용\s*빌딩|꼬마빌딩|근생빌딩|부동산\s*PF|빌딩\s*매매|오피스\s*(?:빌딩|매매|거래|공실|시장)|별도합산|기업\s*담보대출|사옥\s*(?:매각|매입|인수|신축|임대|거래|개발))/i;

/** 일반 비부동산 노이즈 (CRE 핵심 시그널이 동반되지 않을 때 차단) */
export const GENERAL_OFF_TOPIC_NEWS_RE =
  /(?:카드사|무이자\s*할부|가스라이팅|민법\s*개정|나랏빚|세종\s*이전|반도체\s*호황|원\/달러\s*환율|증시|코스피|비트코인|노사\s*합의|노사.*임금|임금.*인상|파업\s*철회|열차\s*운행)/i;

/** 상업용 부동산 고신호 키워드 */
export const CRE_HIGH_SIGNAL_RE =
  /(?:꼬마빌딩|빌딩|상가|오피스|근생|근린|호텔|공실|임대|리모델링|재건축|지구단위|매각|통건물|국고채|기준금리|일본은행|대출금리|종부세|별도합산|감정평가|상속|증여|토지|개발|복합시설|터미널|사옥|경매|공매|유찰|지식산업센터)/i;

/** 산출물 본문 감사(Audit Blob Scan)에서 절대 검출되어서는 안 되는 하드 오프토픽 누출 정규식 */
export const PUBLISHED_COPY_OFF_TOPIC_LEAK_RE =
  /(?:노사.*(?:합의|임금|협상)|임금\s*(?:\d+(?:\.\d+)?%\s*)?인상|저축은행\s*중금리|중금리\s*대출\s*상한|서민\s*금리\s*부담|비거주\s*1주택|미국?\s*(?:11월\s*)?(?:근원\s*)?(?:개인소비지출|PCE)|RP\s*매각|환매조건부채권\s*매각)/u;

/** 비수도권 지방 지명 (수도권 권역 시장동향·뉴스에서 수도권 단서 없이 단독 등장 시 제외) */
export const PROVINCIAL_NON_METRO_NEWS_RE =
  /(?:세종시?|부산|대구|광주광역시|대전|울산|제주|강원|충북|충남|전북|전남|경북|경남|청주|천안|전주|포항|창원|김해|여수|순천)/;

/** 서울·수도권 핵심 권역 단서 */
export const METRO_SCOPE_CUE_RE =
  /(?:서울|수도권|강남|서초|역삼|청담|압구정|신사|테헤란|성수|뚝섬|성동|광진|마포|홍대|합정|서교|연남|망원|공덕|용산|한남|이태원|종로|중구|을지로|명동|광화문|여의도|영등포|당산|양평동|송파|잠실|문정|방이|강동|천호|분당|판교|성남)/;

const METRO_REGION_KEYS = new Set([
  "gbd",
  "seongsu",
  "mapo",
  "cbd",
  "ybd",
  "songpa",
  "bundang",
  "seoul_all",
  "all",
]);

/**
 * 4대 하드 오프토픽 버킷(노사·임금 / 서민 개인신용 / 순수 주택세제 / 무관 해외물가·RP매각) 및
 * 일반 비부동산 노이즈를 단일 기준으로 판정한다.
 */
export function evaluateCreNewsHardOffTopic(
  item: CreNewsCandidateLike,
): { blocked: boolean; reason: CreNewsHardBlockReason | null } {
  const title = String(item.title ?? "").trim();
  const summary = String(item.summary ?? "").trim();
  const combined = `${title} ${summary}`.trim();
  if (!combined) {
    return { blocked: true, reason: "empty_text" };
  }

  // 1) 순수 노사·임금 합의·파업 기사는 '서울사옥' 등 부속 단어가 있어도 제목에 사옥 거래가 없으면 차단
  if (HARD_OFF_TOPIC_LABOR_RE.test(combined) && !EXPLICIT_HQ_DEAL_TITLE_RE.test(title)) {
    return { blocked: true, reason: "labor_dispute" };
  }

  // 2) 서민·개인 중금리 신용대출(저축은행 중금리 15.97% 등) 차단
  if (HARD_OFF_TOPIC_PERSONAL_CREDIT_RE.test(combined) && !EXPLICIT_CRE_OVERRIDE_RE.test(title)) {
    return { blocked: true, reason: "personal_credit" };
  }

  // 3) 상업용 부속토지 별도합산과 무관한 순수 주택(1주택·다주택·아파트) 종부세·양도세 차단
  if (HARD_OFF_TOPIC_HOUSING_TAX_ONLY_RE.test(combined) && !EXPLICIT_CRE_OVERRIDE_RE.test(combined)) {
    return { blocked: true, reason: "housing_tax_only" };
  }

  // 4) 국내 빌딩 조달금리와 직접 연결되지 않은 해외 일반 물가(미 PCE) 및 한은 RP매각 단신 차단
  if (HARD_OFF_TOPIC_UNLINKED_MACRO_RE.test(combined) && !EXPLICIT_CRE_OVERRIDE_RE.test(combined)) {
    return { blocked: true, reason: "unlinked_macro_or_repo" };
  }

  // 5) 일반 비부동산 노이즈(증시·환율·비트코인·카드사 등)에서 부동산 핵심 단어가 없을 때 차단
  if (
    GENERAL_OFF_TOPIC_NEWS_RE.test(combined) &&
    !/(?:빌딩|상가|오피스|호텔|공실|통건물|부동산|재건축|종부세)/.test(combined)
  ) {
    return { blocked: true, reason: "general_off_topic" };
  }

  return { blocked: false, reason: null };
}

/**
 * 수집·뉴스레터·시장동향 표면별 통합 기사 적격 판정기.
 */
export function evaluateCreArticleEligibility(
  item: CreNewsCandidateLike,
  options: {
    targetRegionKey?: string | null;
    requireHighSignal?: boolean;
    blockProvincialForMetro?: boolean;
  } = {},
): { eligible: boolean; reason: CreNewsHardBlockReason | null } {
  const hard = evaluateCreNewsHardOffTopic(item);
  if (hard.blocked) {
    return { eligible: false, reason: hard.reason };
  }

  const title = String(item.title ?? "").trim();
  const summary = String(item.summary ?? "").trim();
  const combined = `${title} ${summary}`.trim();

  if (options.requireHighSignal && !CRE_HIGH_SIGNAL_RE.test(combined)) {
    return { eligible: false, reason: "missing_cre_signal" };
  }

  if (
    options.blockProvincialForMetro &&
    options.targetRegionKey &&
    METRO_REGION_KEYS.has(options.targetRegionKey)
  ) {
    const taggedProvincialOnly =
      Array.isArray(item.regions) &&
      item.regions.length > 0 &&
      item.regions.every((r) => r === "provincial");
    const textLooksProvincialOnly =
      PROVINCIAL_NON_METRO_NEWS_RE.test(combined) && !METRO_SCOPE_CUE_RE.test(combined);
    if (taggedProvincialOnly || textLooksProvincialOnly) {
      return { eligible: false, reason: "provincial_non_metro" };
    }
  }

  return { eligible: true, reason: null };
}
