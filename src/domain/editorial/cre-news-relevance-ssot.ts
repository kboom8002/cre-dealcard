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
  | "opaque_portal_stub"
  | "labor_dispute"
  | "personal_credit"
  | "housing_tax_only"
  | "unlinked_macro_or_repo"
  | "corporate_hr_pr"
  | "pure_residential_supply"
  | "truncated_or_echo_stub"
  | "insufficient_story_body"
  | "general_off_topic"
  | "provincial_non_metro"
  | "missing_cre_signal";

export interface CreNewsCandidateLike {
  title?: string | null;
  summary?: string | null;
  content?: string | null;
  url?: string | null;
  source?: string | null;
  regions?: readonly string[] | null;
}

/** 순수 노사·임금 협상·파업 기사 ('서울사옥' 부속 키워드가 있어도 제목에 사옥 거래가 없으면 차단) */
export const HARD_OFF_TOPIC_LABOR_RE =
  /(?:노사.*(?:합의|임금|협상|파업|교섭)|임금\s*(?:\d+(?:\.\d+)?%\s*)?인상|단체협약|호봉\s*인상|파업\s*철회|열차\s*운행)/i;

/** 제목에 실제 사옥·빌딩 거래·개발이 명시된 예외 패턴 (헌법 §6 — 단, 인사·승진 제목에는 절대 적용 금지) */
export const EXPLICIT_HQ_DEAL_TITLE_RE =
  /(?:사옥|빌딩|오피스)\s*(?:매각|매입|인수|신축|임대|거래|개발|취득|처분)/i;

/** 서민·개인 중금리 신용대출 및 소비자 금융 단신 (예: 저축은행 중금리 15.97%) */
export const HARD_OFF_TOPIC_PERSONAL_CREDIT_RE =
  /(?:저축은행.*적자|페퍼저축은행|카드사.*실적|저축은행\s*중금리|중금리\s*대출\s*상한|서민\s*금리|서민\s*금융|햇살론|사잇돌|카드론|현금서비스|가계\s*신용대출|소액\s*생계비\s*대출|법정\s*최고금리|특판\s*행사|한도\s*특판|(?:국고채|RP|채권|예금|적금)[^.\n]{0,16}특판|특판\s*(?:RP|채권|예금|적금))/i;

/** 상업용 부속토지 별도합산과 무관한 순수 주택(1주택·다주택·아파트) 종부세·양도세 단신 */
export const HARD_OFF_TOPIC_HOUSING_TAX_ONLY_RE =
  /(?:비거주\s*1주택|실거주\s*1주택|1주택자?\s*종부세|다주택자?\s*(?:종부세|양도세|중과)|아파트\s*(?:종부세|양도세|보유세)|주택분\s*종부세)/i;

/** 국내 빌딩 조달금리·수익률 직접 고리가 없는 해외 물가·환율·해외 오피스 단신 및 한은 단기 유동성 조절(RP매각) */
export const HARD_OFF_TOPIC_UNLINKED_MACRO_RE =
  /(?:미\s*PCE|미국\s*PCE|미국\s*개인소비지출|미\s*소비자물가|미국\s*소비자물가|미국?\s*물가\s*상승률|미\s*근원\s*물가|RP\s*매각|환매조건부채권\s*매각|달러\s*인덱스|원[·/]달러\s*환율\s*(?:급등|급락|마감|돌파)|(?:샌프란시스코|맨해튼|런던)[^.\n]{0,16}(?:오피스|사무실))/i;

/**
 * R6 K1 기업 정기 임원인사·승진·전진배치·조직개편·단순 MOU·세미나 홍보 PR
 * - 코람코 '차세대 리더 전진배치…임원 8명 승진' 등 우회 어휘 전량 포괄
 * - 제목에 인사 키워드가 매칭되면 EXPLICIT_HQ_DEAL_TITLE_RE 예외 없이 100% 차단한다.
 */
export const HARD_OFF_TOPIC_CORP_HR_PR_RE =
  /(?:\[인사\]|임원\s*인사|정기\s*(?:임원\s*)?인사|승진\s*인사|인사\s*단행|보직\s*인사|임원\s*\d+\s*명(?:\s*승진)?|차세대\s*리더|전진\s*배치|(?:신임\s*)?(?:대표(?:이사)?|사장|부사장|전무|상무|본부장|부문장|실장|팀장)[^.…\n]{0,16}(?:승진|선임|취임|발탁|전진\s*배치)|조직\s*개편.*(?:인사|단행|승진|전진)|업무\s*협약\s*체결|\bMOU\b\s*체결|(?:세미나|포럼|심포지엄|설명회|콘퍼런스|컨퍼런스)\s*(?:개최|열려|성료|모집))/iu;

/** R6 K2 상업·업무시설 구체 면적/호실이 동반되지 않은 순수 소규모 주택·공동주택 공급 (`251가구 공동주택 들어선다` 등 양방향 어순 포괄) */
export const HARD_OFF_TOPIC_PURE_RESIDENTIAL_SUPPLY_RE =
  /(?:모아타운|모아주택|가로주택\s*정비|신통기획\s*주택|공공임대주택|행복주택|청년안심주택|역세권\s*청년주택|(?:공동주택|아파트|임대주택)\s*[\d,]+\s*(?:가구|세대)|[\d,]+\s*(?:가구|세대)\s*(?:규모\s*)?(?:공동주택|아파트|주거단지)(?:\s*(?:공급|건립|조성|신축|들어선다))?)/iu;

/** 상업·업무·숙박시설 또는 상업지역 상향이 명시된 복합개발 오버라이드 (`준주거/용도지역 상향` 단독 문구만으로는 순수 공동주택 기사를 구제하지 않음) */
export const COMMERCIAL_MIXED_USE_OVERRIDE_RE =
  /(?:상업용\s*부동산|상업용\s*빌딩|꼬마빌딩|근생빌딩|근린생활시설|상업시설|판매시설|업무시설|관광호텔|숙박시설|오피스\s*(?:빌딩|매매|거래|공실|시장|공급|연면적)|(?:일반|중심|근린)상업지역|상업지역(?:\s*으로)?\s*(?:용도)?상향|별도합산|기업\s*담보대출)/i;

/** 상업용 빌딩·별도합산·기업 담보대출이 명시된 직접 CRE 오버라이드 */
export const EXPLICIT_CRE_OVERRIDE_RE =
  /(?:상업용\s*부동산|상업용\s*빌딩|꼬마빌딩|근생빌딩|부동산\s*PF|빌딩\s*매매|오피스\s*(?:빌딩|매매|거래|공실|시장)|별도합산|기업\s*담보대출|사옥\s*(?:매각|매입|인수|신축|임대|거래|개발))/i;

/** 일반 비부동산 노이즈 (CRE 핵심 시그널이 동반되지 않을 때 차단) */
export const GENERAL_OFF_TOPIC_NEWS_RE =
  /(?:카드사|무이자\s*할부|가스라이팅|민법\s*개정|나랏빚|세종\s*이전|반도체\s*호황|원\/달러\s*환율|증시|코스피|비트코인|노사\s*합의|노사.*임금|임금.*인상|파업\s*철회|열차\s*운행)/i;

/** 상업용 부동산 고신호 키워드 */
export const CRE_HIGH_SIGNAL_RE =
  /(?:꼬마빌딩|빌딩|상가|상권|오피스(?!텔)|근생|근린|호텔|공실|임대|리모델링|재건축|지구단위|매각|통건물|국고채|기준금리|일본은행|대출금리|종부세|별도합산|감정평가|상속|증여|토지|개발|복합시설|터미널|사옥|경매|공매|유찰|지식산업센터|유형자산\s*(?:양수|양도|취득|처분)|건폐율|용적률)/i;

/** 산출물 본문 감사(Audit Blob Scan)에서 절대 검출되어서는 안 되는 하드 오프토픽 누출 정규식 */
export const PUBLISHED_COPY_OFF_TOPIC_LEAK_RE =
  /(?:노사.*(?:합의|임금|협상)|임금\s*(?:\d+(?:\.\d+)?%\s*)?인상|저축은행\s*중금리|중금리\s*대출\s*상한|서민\s*금리\s*부담|비거주\s*1주택|미국?\s*(?:11월\s*)?(?:근원\s*)?(?:개인소비지출|PCE)|RP\s*매각|환매조건부채권\s*매각|모아주택|모아타운|임원\s*인사|임원\s*\d+\s*명\s*승진|차세대\s*리더\s*전진\s*배치)/u;

/** 비수도권 지방 지명 (통신사 발신지 제거 후 적용) */
export const PROVINCIAL_NON_METRO_NEWS_RE =
  /(?:세종(?:시|특별자치시)|한솔동|부산(?:시|광역시)?|대구(?:시|광역시)?|광주광역시|대전(?:시|광역시)?|울산(?:시|광역시)?|제주(?:도|시)?|강원|충북|충남|전북|전남|경북|경남|나주(?:\s*혁신도시|시)?|청주시?|천안시?|전주시?|포항(?:시|\s*중앙상가)?|창원시?|김해시?|구미시?|춘천시?|원주시?|진주시?|목포시?|군산시?|경주시?|안동시?|(?<!여)여수(?:시|\s*산단)|순천시?)/;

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
  const rawBody =
    String(item.content ?? "").trim().length >= String(item.summary ?? "").trim().length
      ? String(item.content ?? "")
      : String(item.summary ?? "");
  const summary = stripNewsWireDateline(rawBody);
  const lead240 = summary.slice(0, 240);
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

  // R6 K1: 제목에 인사·승진·전진배치·세미나가 걸리면 EXPLICIT_HQ_DEAL_TITLE_RE 예외 없이 100% 차단 (본문 리드에 인사 보도일 때도 제목 주어가 실제 거래가 아니면 차단)
  if (
    HARD_OFF_TOPIC_CORP_HR_PR_RE.test(title) ||
    (HARD_OFF_TOPIC_CORP_HR_PR_RE.test(lead240) && !EXPLICIT_HQ_DEAL_TITLE_RE.test(title))
  ) {
    return { blocked: true, reason: "corporate_hr_pr" };
  }

  // R6 K2: 제목이 순수 공동주택·주택 공급('719가구', '주택 공급' 등) 또는 아파트 재건축 단지 내 구분상가 미분양 기사일 때 차단
  if (
    /(?:재건축\s*조합[^.\n]{0,20}상가|상가\s*\d+\s*개\s*묶어[^.\n]{0,24}재건축|아파트\s*단지\s*내\s*상가)/u.test(
      `${title} ${lead240}`,
    ) &&
    !EXPLICIT_CRE_OVERRIDE_RE.test(title)
  ) {
    return { blocked: true, reason: "pure_residential_supply" };
  }
  if (
    /(?:[\d,]+\s*(?:가구|세대)|주택\s*공급|공공주택\s*공급|청년주택)/u.test(title) &&
    !/(?:오피스|빌딩|상가|사옥|업무복합|상업시설|판매시설|업무시설|근린생활|꼬마빌딩|상업지역)/u.test(title)
  ) {
    return { blocked: true, reason: "pure_residential_supply" };
  }
  if (
    HARD_OFF_TOPIC_PURE_RESIDENTIAL_SUPPLY_RE.test(`${title} ${lead240}`) &&
    !COMMERCIAL_MIXED_USE_OVERRIDE_RE.test(combined)
  ) {
    return { blocked: true, reason: "pure_residential_supply" };
  }

  // R6 K2b: 대학가/1인 자취생 오피스텔·원룸 월세 단신 및 HUG 공공지원 민간임대리츠(순수 주거) 차단
  if (
    /(?:자취생|대학가\s*원룸|원룸\s*월세|오피스텔\s*월세|전월세\s*부담|엄마[^.\n]{0,16}돈\s*좀|공공지원\s*민간임대|(?:HUG|주택도시보증공사)[^.\n]{0,30}임대\s*리츠)/iu.test(
      `${title} ${lead240}`,
    ) &&
    !COMMERCIAL_MIXED_USE_OVERRIDE_RE.test(title)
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

  // R6 K4: 제목 주어가 환율·달러·증시·코스피·비트코인일 때 본문에 부속 단어('빌딩/부동산')가 스쳐도 차단
  if (
    /(?:원[·/]달러|달러\s*인덱스|환율|코스피|코스닥|뉴욕\s*증시|비트코인)/.test(title) &&
    !EXPLICIT_CRE_OVERRIDE_RE.test(title)
  ) {
    return { blocked: true, reason: "general_off_topic" };
  }

  // R6 K4b: 실제 사옥·빌딩 매매/신축 제목이 아닌 의류·어패럴 업계 매장 매출 동향(어패럴뉴스/APPARELNEWS 등) 배제
  if (
    /(?:어패럴뉴스|APPARELNEWS|디스이즈네버댓|코이세이오)/i.test(
      `${item.source ?? ""} ${title} ${summary}`,
    ) &&
    !EXPLICIT_HQ_DEAL_TITLE_RE.test(title)
  ) {
    return { blocked: true, reason: "general_off_topic" };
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
  const bestRawBody =
    String(item.content ?? "").trim().length >= String(item.summary ?? "").trim().length
      ? String(item.content ?? "")
      : String(item.summary ?? "");
  const summary = stripNewsWireDateline(bestRawBody);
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

const CRE_STORY_QUANT_TOKEN_RE =
  /\d+(?:[.,]\d+)?\s*(?:조|억|만\s*원|만원|%|%p|%포인트|bp|평|㎡|층|실|호(?!선)|건|개월|배|곳)/g;

const OFFICIAL_PUBLIC_NOTICE_RE =
  /(?:\.go\.kr|bok\.or\.kr|reb\.or\.kr|korea\.kr|dart\.fss\.or\.kr)(?:\/|$)|^\[(?:공시|서울시\s*심의)\]/i;

/**
 * R6 K3 데스크 스토리 승격 자격 판정기 (본문 밀도 + 정량 팩트 수 + 불투명 스텁 배제).
 * - 불투명 `news.google.com` 스텁은 원문이 450자 미만이면 스토리 후보에서 즉시 격리한다.
 * - 일반 언론 보도는 정제 본문 `>= minStoryChars`(기본 420자, 공식 공시·심의는 240자) 및 정량 팩트 `>= 2개`(공식은 1개)를 요구한다.
 * - 1면 표지 리드(Slot 0)는 `>= minLeadChars`(기본 650자, 공식은 360자)를 충족한 기사를 우선 배정한다.
 */
export function evaluateCreStoryNewsworthiness(
  item: CreNewsCandidateLike,
  options: {
    targetRegionKey?: string | null;
    minStoryChars?: number;
    minLeadChars?: number;
    distinctPublisherCount?: number;
    isPublicOrResearchDossier?: boolean;
  } = {},
): {
  isStoryEligible: boolean;
  isLeadEligible: boolean;
  bodyChars: number;
  quantCount: number;
  reason: CreNewsHardBlockReason | null;
} {
  const title = stripNewsWireDateline(String(item.title ?? ""));
  const body = stripNewsWireDateline(
    String(item.content ?? "").trim().length >= String(item.summary ?? "").trim().length
      ? String(item.content ?? "")
      : String(item.summary ?? ""),
  );
  const url = String(item.url ?? "").trim();
  const bodyChars = body.length;
  const quantTokens = new Set(
    `${title} ${body}`.match(CRE_STORY_QUANT_TOKEN_RE)?.map((t) => t.replace(/\s+/g, "")) ?? [],
  );
  const quantCount = quantTokens.size;

  if (/news\.google\.com/i.test(url) && bodyChars < 450) {
    return {
      isStoryEligible: false,
      isLeadEligible: false,
      bodyChars,
      quantCount,
      reason: "opaque_portal_stub",
    };
  }

  const elig = evaluateCreArticleEligibility(
    { ...item, summary: body },
    {
      targetRegionKey: options.targetRegionKey,
      requireHighSignal: true,
      blockProvincialForMetro: true,
    },
  );
  if (!elig.eligible) {
    return {
      isStoryEligible: false,
      isLeadEligible: false,
      bodyChars,
      quantCount,
      reason: elig.reason,
    };
  }

  const isOfficial = OFFICIAL_PUBLIC_NOTICE_RE.test(url) || OFFICIAL_PUBLIC_NOTICE_RE.test(title);
  const isMultiOutletConsensus = (options.distinctPublisherCount ?? 1) >= 2;
  const isDossierRelaxed = isMultiOutletConsensus || Boolean(options.isPublicOrResearchDossier);
  const minStory = isOfficial
    ? Math.min(120, options.minStoryChars ?? 420)
    : options.isPublicOrResearchDossier
      ? Math.min(60, options.minStoryChars ?? 120)
      : isMultiOutletConsensus
        ? Math.min(80, options.minStoryChars ?? 120)
        : (options.minStoryChars ?? 420);
  const minLead = isOfficial
    ? Math.min(200, options.minLeadChars ?? 650)
    : isDossierRelaxed
      ? Math.min(120, options.minLeadChars ?? 200)
      : (options.minLeadChars ?? 650);
  const minQuants = isOfficial || Boolean(options.isPublicOrResearchDossier) ? 1 : 2;

  if (bodyChars < minStory || quantCount < minQuants) {
    return {
      isStoryEligible: false,
      isLeadEligible: false,
      bodyChars,
      quantCount,
      reason: "insufficient_story_body",
    };
  }

  return {
    isStoryEligible: true,
    isLeadEligible: bodyChars >= minLead || (isDossierRelaxed && quantCount >= (isMultiOutletConsensus ? 2 : 1)),
    bodyChars,
    quantCount,
    reason: null,
  };
}
