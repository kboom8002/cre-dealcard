/**
 * @file src/domain/editorial/cre-news-relevance-ssot.ts
 * @description 한국 상업용 부동산(30억~300억 중소형 빌딩) 뉴스 적합성·오프토픽 하드 차단 단일 코드 SSoT v2
 *              (헌법 §6 · Rule 117~118 · 3-LLM 화이트박스 감사 2차 방역 반영).
 *
 * 2차 방역 추가 차단 항목 (02-live-db-sample-pack.json 실증 결함 전량 커버):
 *  - 기업 정기 임원인사·승진 명단 PR (`코람코 임원인사` 5건 등 — 실제 빌딩 매입·매각 제목 동반 시만 예외)
 *  - 상업시설 변경 없는 순수 공동주택 공급 (`모아타운`, `모아주택`, `가로주택정비`, `공동주택 N가구` 등)
 *  - 소수점 앞자리 절단 스니펫(`557% 기록` 등) 및 본문 수치 없는 공식 발표 제목 되풀이 스텁
 *  - 통신사 발신지 바이라인(`(세종=연합뉴스)`) 선제거로 국고채·기준금리 기사의 지방 오차단 방지
 */

import {
  matchCanonicalRegionsInText,
  normalizeToExtendedRegionScope,
  stripNewsWireDateline,
} from "@/domain/market/region-keys";

export type CreNewsHardBlockReason =
  | "empty_text"
  | "labor_dispute"
  | "personal_credit"
  | "housing_tax_only"
  | "unlinked_macro_or_repo"
  | "corporate_hr_pr"
  | "pure_residential_supply"
  | "truncated_or_echo_stub"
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

/** 제목에 실제 사옥·빌딩 거래·개발이 명시된 예외 패턴 (헌법 §6) */
export const EXPLICIT_HQ_DEAL_TITLE_RE =
  /(?:사옥|빌딩|오피스)\s*(?:매각|매입|인수|신축|임대|거래|개발|취득|처분)/i;

/** 서민·개인 중금리 신용대출 및 소비자 금융 단신 (예: 저축은행 중금리 15.97%) */
export const HARD_OFF_TOPIC_PERSONAL_CREDIT_RE =
  /(?:저축은행.*적자|페퍼저축은행|카드사.*실적|저축은행\s*중금리|중금리\s*대출\s*상한|서민\s*금리|서민\s*금융|햇살론|사잇돌|카드론|현금서비스|가계\s*신용대출|소액\s*생계비\s*대출|법정\s*최고금리)/i;

/** 상업용 부속토지 별도합산과 무관한 순수 주택(1주택·다주택·아파트) 종부세·양도세 단신 */
export const HARD_OFF_TOPIC_HOUSING_TAX_ONLY_RE =
  /(?:비거주\s*1주택|실거주\s*1주택|1주택자?\s*종부세|다주택자?\s*(?:종부세|양도세|중과)|아파트\s*(?:종부세|양도세|보유세)|주택분\s*종부세)/i;

/** 국내 빌딩 조달금리·수익률 직접 고리가 없는 해외 물가 단신(미 PCE) 및 한은 단기 유동성 조절(RP매각) */
export const HARD_OFF_TOPIC_UNLINKED_MACRO_RE =
  /(?:미\s*PCE|미국\s*PCE|미국\s*개인소비지출|미\s*소비자물가|미국\s*소비자물가|미국?\s*물가\s*상승률|미\s*근원\s*물가|RP\s*매각|환매조건부채권\s*매각)/i;

/** 기업 정기 임원인사·승진·조직개편 보도자료 (예: 코람코자산신탁 임원인사 5건) */
export const HARD_OFF_TOPIC_CORP_HR_PR_RE =
  /(?:\[인사\]|임원\s*인사|정기\s*(?:임원\s*)?인사|승진\s*인사|인사\s*단행|보직\s*인사|조직\s*개편.*인사|신임\s*대표(?:이사)?\s*선임)/i;

/** 상업·업무시설 변경이 동반되지 않은 순수 소규모 주택·공동주택 공급 (모아타운·모아주택 등) */
export const HARD_OFF_TOPIC_PURE_RESIDENTIAL_SUPPLY_RE =
  /(?:모아타운|모아주택|가로주택\s*정비|신통기획\s*주택|공공임대주택|행복주택|청년안심주택|공동주택\s*[\d,]+\s*(?:가구|세대)\s*공급)/i;

/** 상업·업무·준주거·역세권 복합개발 동반 여부 확인용 오버라이드 */
export const COMMERCIAL_MIXED_USE_OVERRIDE_RE =
  /(?:상업용\s*부동산|상업용\s*빌딩|꼬마빌딩|근생빌딩|근린생활시설|상업시설|업무시설|오피스\s*(?:빌딩|매매|거래|공실|시장|공급)|준주거|상업지역|용도지역\s*상향|별도합산|기업\s*담보대출)/i;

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
  /(?:노사.*(?:합의|임금|협상)|임금\s*(?:\d+(?:\.\d+)?%\s*)?인상|저축은행\s*중금리|중금리\s*대출\s*상한|서민\s*금리\s*부담|비거주\s*1주택|미국?\s*(?:11월\s*)?(?:근원\s*)?(?:개인소비지출|PCE)|RP\s*매각|환매조건부채권\s*매각|모아주택|모아타운|임원\s*인사)/u;

/** 비수도권 지방 지명 (통신사 발신지 제거 후 적용) */
export const PROVINCIAL_NON_METRO_NEWS_RE =
  /(?:세종(?:시|특별자치시)|한솔동|부산(?:시|광역시)?|대구(?:시|광역시)?|광주광역시|대전(?:시|광역시)?|울산(?:시|광역시)?|제주(?:도|시)?|강원|충북|충남|전북|전남|경북|경남|나주(?:\s*혁신도시|시)?|청주시?|천안시?|전주시?|포항시?|창원시?|김해시?|(?<!여)여수(?:시|\s*산단)|순천시?)/;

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
 * 소수점 앞자리 절단 요약(`557% 기록`) 또는 본문 없이 제목만 되풀이한 공식 발표 스텁인지 검사한다.
 */
export function isTruncatedOrTitleEchoStub(title: string, summary: string): boolean {
  const cleanTitle = String(title ?? "").trim();
  const cleanSummary = String(summary ?? "").trim();
  if (!cleanSummary) return false;
  // 1) 소수점 앞자리가 잘려 비정상 백분율('557% 기록' 등)로 시작하는 깨진 발췌문
  if (/^\d{3,4}%\s*(?:기록|상승|하락|집계|수준)/.test(cleanSummary)) {
    return true;
  }
  // 2) '한국은행 공식 보도자료 공식 발표: [제목]'처럼 본문 추출에 실패해 제목만 복붙한 스텁
  if (/공식\s*발표:\s*/.test(cleanSummary)) {
    const afterColon = cleanSummary.split(/공식\s*발표:\s*/)[1]?.trim() ?? "";
    if (!afterColon || afterColon === cleanTitle || afterColon.length <= cleanTitle.length + 12) {
      return true;
    }
  }
  return false;
}

/**
 * 하드 오프토픽 버킷을 단일 기준으로 판정한다.
 */
export function evaluateCreNewsHardOffTopic(
  item: CreNewsCandidateLike,
): { blocked: boolean; reason: CreNewsHardBlockReason | null } {
  const title = stripNewsWireDateline(String(item.title ?? ""));
  const summary = stripNewsWireDateline(String(item.summary ?? ""));
  const combined = `${title} ${summary}`.trim();
  if (!combined) {
    return { blocked: true, reason: "empty_text" };
  }

  if (isTruncatedOrTitleEchoStub(title, summary)) {
    return { blocked: true, reason: "truncated_or_echo_stub" };
  }

  if (HARD_OFF_TOPIC_LABOR_RE.test(combined) && !EXPLICIT_HQ_DEAL_TITLE_RE.test(title)) {
    return { blocked: true, reason: "labor_dispute" };
  }

  if (HARD_OFF_TOPIC_CORP_HR_PR_RE.test(combined) && !EXPLICIT_HQ_DEAL_TITLE_RE.test(title)) {
    return { blocked: true, reason: "corporate_hr_pr" };
  }

  if (
    HARD_OFF_TOPIC_PURE_RESIDENTIAL_SUPPLY_RE.test(combined) &&
    !COMMERCIAL_MIXED_USE_OVERRIDE_RE.test(combined)
  ) {
    return { blocked: true, reason: "pure_residential_supply" };
  }

  if (HARD_OFF_TOPIC_PERSONAL_CREDIT_RE.test(combined) && !EXPLICIT_CRE_OVERRIDE_RE.test(title)) {
    return { blocked: true, reason: "personal_credit" };
  }

  if (HARD_OFF_TOPIC_HOUSING_TAX_ONLY_RE.test(combined) && !EXPLICIT_CRE_OVERRIDE_RE.test(combined)) {
    return { blocked: true, reason: "housing_tax_only" };
  }

  if (HARD_OFF_TOPIC_UNLINKED_MACRO_RE.test(combined) && !EXPLICIT_CRE_OVERRIDE_RE.test(title)) {
    return { blocked: true, reason: "unlinked_macro_or_repo" };
  }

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

  const title = stripNewsWireDateline(String(item.title ?? ""));
  const summary = stripNewsWireDateline(String(item.summary ?? ""));
  const combined = `${title} ${summary}`.trim();

  if (options.requireHighSignal && !CRE_HIGH_SIGNAL_RE.test(combined)) {
    return { eligible: false, reason: "missing_cre_signal" };
  }

  const normTarget = options.targetRegionKey
    ? normalizeToExtendedRegionScope(options.targetRegionKey)
    : null;

  if (options.blockProvincialForMetro && normTarget && METRO_REGION_KEYS.has(normTarget)) {
    const normalizedItemRegions = Array.isArray(item.regions)
      ? item.regions.map((r) => normalizeToExtendedRegionScope(r))
      : [];
    const taggedProvincialOnly =
      normalizedItemRegions.length > 0 &&
      normalizedItemRegions.every((r) => r === "provincial");
    const matchedTextRegions = matchCanonicalRegionsInText(title, summary);
    const textLooksProvincialOnly =
      matchedTextRegions.length === 1 && matchedTextRegions[0] === "provincial";
    if (taggedProvincialOnly || textLooksProvincialOnly) {
      return { eligible: false, reason: "provincial_non_metro" };
    }
  }

  return { eligible: true, reason: null };
}
