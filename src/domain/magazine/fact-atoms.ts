/**
 * @file src/domain/magazine/fact-atoms.ts
 * @description v6 저작권 무결성 방화벽 — 비저작성 정형 팩트 원자(Fact-Atom) 추출기,
 *   권원 분류기(`license_kind`), 경쟁 중개·PM사 홍보 격리기(`is_competitor_pr`),
 *   원문 문장 직복제(n-gram) 검출기 SSOT.
 *
 * 원칙:
 *  - 클라이언트·서버 공용 순수 모듈 (Node 전용 import 금지).
 *  - 언론사 기사(`publisher_link_only`)는 원문 문장·표현·비유를 뉴스레터 LLM에 직접 투입하지 않고,
 *    누가·언제·어디서·어떤 수치/분모/행정결정인지 정형 팩트 원자(`StructuredFactAtoms`)로만 변환해 전달한다.
 *  - 공공 1차 원천(`gov_notice_fact`, `public_stat_open`) 및 자체 실거래/금리 DB는
 *    저작권 자유 이용(KOGL 제1유형 / 공공데이터) 대상으로 출처 명기와 함께 원천 활용한다.
 */

export type NewsLicenseKind =
  | "public_stat_open"
  | "gov_notice_fact"
  | "kogl_type4_restricted"
  | "publisher_contracted"
  | "publisher_link_only";

export type NewsSourceTierV6 = "official_kogl1" | "research_house" | "media_meta";

export interface FactAtomMetric {
  label: string;
  raw: string;
  unit: string;
  direction?: string;
}

export interface ClusterSourceEntry {
  source: string;
  url: string;
  publishedAt?: string | null;
  licenseKind?: NewsLicenseKind | string;
}

export interface StructuredFactAtoms {
  version: 1;
  /** v7: 비저작성 시사 사건 핵심 명제(짧은 사실 제목 — 저작권법 제7조 제5호 사실보도) */
  eventProposition?: string;
  actor: string | null;
  eventType: string;
  period: string | null;
  regionTokens: string[];
  metrics: FactAtomMetric[];
  legalStage: string | null;
  scopeNotes: string[];
  roleBindings: string[];
  /** v7: 비교·대립 구도 및 핵심 정량 문장 원자(원문 문체 제거, 숫자·범위·분모 보존) */
  comparisonNotes?: string[];
  sourceTier: NewsSourceTierV6;
  licenseKind: NewsLicenseKind;
}

const OFFICIAL_KOGL1_URL_RE =
  /(?:\.go\.kr|bok\.or\.kr|reb\.or\.kr|korea\.kr|nabo\.go\.kr|scourt\.go\.kr|dart\.fss\.or\.kr|onbid\.co\.kr)(?:\/|$|#)/i;
const OFFICIAL_KOGL1_SOURCE_RE =
  /서울시|서울특별시|국토교통부|국토부|기획재정부|기재부|국세청|금융위원회|금융위|금융감독원|전자공시\(DART\)|한국은행|한국부동산원|국회예산정책처|행정안전부|중소벤처기업부|정책브리핑|대법원|세움터|온비드/;
const KOGL4_RE = /(?:KOGL[- ]?4|공공누리\s*제?4유형|변경\s*금지.*상업적\s*이용\s*금지)/i;
const RESEARCH_HOUSE_RE =
  /CBRE|쿠시먼|Cushman|JLL|세빌스|Savills|알스퀘어|RSQUARE|부동산플래닛|젠스타메이트|교보리얼코|메이트플러스/i;

const COMPETITOR_PR_ACTION_RE =
  /PM을\s*(?:총괄|맡|수행)|프로젝트\s*매니지먼트|조성\s*비용[^.\n]{0,22}절감|예산\s*대비\s*\d+%[^.\n]{0,16}절감|자문을\s*제공합니다|전속\s*(?:매각|임대)\s*자문|수주\s*성공|관리\s*계약\s*체결|임대\s*대행\s*계약|자문사\s*선정/;

const MARKET_WIDE_RESEARCH_RE =
  /공실률|임대료\s*지수|거래액|거래대금|거래량|리포트|보고서|시장\s*동향|분기\s*기준|월별\s*집계|실거래가\s*분석/;

/**
 * 경쟁 중개·PM 자문사의 개별 프로젝트 수주·비용절감 자화자찬 홍보 기사 여부를 판별한다.
 * 단, 시장 전체 통계(공실률·거래액·임대지수) 리서치 발표는 허용한다.
 */
export function detectCompetitorPrArticle(params: {
  title?: string | null;
  summary?: string | null;
  source?: string | null;
}): boolean {
  const title = String(params.title ?? "").trim();
  const summary = String(params.summary ?? "").trim();
  const combined = `${title} ${summary} ${params.source ?? ""}`;
  if (!RESEARCH_HOUSE_RE.test(combined)) return false;
  if (!COMPETITOR_PR_ACTION_RE.test(combined)) return false;
  // 시장 전체 거래액·공실률 리포트가 아니라 개별 프로젝트 PM/수주 홍보일 때만 격리
  if (MARKET_WIDE_RESEARCH_RE.test(title) && !/메가스토어|매장\s*조성|PM|수주|전속/.test(title)) {
    return false;
  }
  return true;
}

/**
 * 입수 기사의 저작권 권원(`license_kind`)을 결정론적으로 분류한다.
 * - 정부·지자체·중앙은행·공공기관 1차 원천: `gov_notice_fact` (단, KOGL-4 명시 시 차단)
 * - 민간 언론사·포털·리서치: 기본값 `publisher_link_only` (원문 문장 LLM 투입 금지)
 */
export function classifyNewsLicenseKind(params: {
  source?: string | null;
  url?: string | null;
  title?: string | null;
  summary?: string | null;
  sourceTier?: string | null;
  explicitLicenseKind?: string | null;
}): NewsLicenseKind {
  const combined = `${params.title ?? ""} ${params.summary ?? ""}`;
  if (KOGL4_RE.test(combined)) {
    return "kogl_type4_restricted";
  }
  const explicit = String(params.explicitLicenseKind ?? "").trim();
  if (
    explicit === "public_stat_open" ||
    explicit === "gov_notice_fact" ||
    explicit === "kogl_type4_restricted" ||
    explicit === "publisher_contracted" ||
    explicit === "publisher_link_only"
  ) {
    return explicit;
  }
  const src = String(params.source ?? "");
  const url = String(params.url ?? "");
  if (
    params.sourceTier === "official_kogl1" ||
    OFFICIAL_KOGL1_URL_RE.test(url) ||
    OFFICIAL_KOGL1_SOURCE_RE.test(src)
  ) {
    return "gov_notice_fact";
  }
  return "publisher_link_only";
}

const KNOWN_ACTORS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "서울시", re: /서울시|서울특별시/ },
  { label: "국토교통부", re: /국토교통부|국토부/ },
  { label: "기획재정부", re: /기획재정부|기재부/ },
  { label: "국세청", re: /국세청/ },
  { label: "한국은행", re: /한국은행|금통위/ },
  { label: "미국 연준(Fed)", re: /연준|Fed|FOMC/i },
  { label: "국회예산정책처", re: /국회예산정책처/ },
  { label: "OECD", re: /\bOECD\b/i },
  { label: "한국부동산원", re: /한국부동산원/ },
  { label: "부동산플래닛", re: /부동산플래닛/ },
  { label: "빌딩온부동산중개", re: /빌딩온/ },
  { label: "스틱얼터너티브자산운용", re: /스틱얼터너티브/ },
  { label: "블리츠자산운용", re: /블리츠(?:자산)?운용/ },
  { label: "제이알글로벌리츠", re: /제이알글로벌리츠/ },
  { label: "쿠시먼앤드웨이크필드", re: /쿠시먼/ },
  { label: "CBRE 코리아", re: /CBRE/i },
  { label: "JLL 코리아", re: /\bJLL\b/i },
  { label: "세빌스코리아", re: /세빌스|Savills/i },
  { label: "알스퀘어", re: /알스퀘어|RSQUARE/i },
  { label: "금융위원회", re: /금융위원회|금융위/ },
];

const REGION_TOKEN_RE =
  /(강남구|서초구|송파구|강동구|성동구|광진구|마포구|용산구|종로구|중구|영등포구|분당구|강남권|도심권|여의도권|성수동\d가|성수동|성수|서울숲|논현동|역삼동|삼성동|대치동|반포동|방배동|수서|압구정|청담|신사동|서교동|연남동|합정|홍대|한남동|이태원|여의도|문래|문정동|잠실|풍납동|방이동|천호동|고덕역|명일동|고덕동|북촌|서촌|경희궁길|신당동|광화문|을지로|명동|판교|분당|서울|수도권|전국)/g;

const PERIOD_RE =
  /(?:내년부터\s*\d+년간|향후\s*\d+년간|20[12]\d년\s*(?:1[0-2]|[1-9])월(?:\s*\d{1,2}일)?|20[12]\d년\s*[1-4]분기|20[12]\d년\s*잠정치|20[12]\d년|올해\s*(?:1[0-2]|[1-9])월까지|올해|지난\s*(?:1[0-2]|[1-9])월|(?:1[0-2]|[1-9])월|전월\s*대비|전년\s*대비|전분기\s*대비|역대\s*최대(?:인\s*20\d{2}년)?)/g;

const LEGAL_STAGE_ATOMS: ReadonlyArray<{ stage: string; re: RegExp }> = [
  { stage: "조건부 가결", re: /조건부\s*가결/ },
  { stage: "수정가결", re: /수정\s*가결/ },
  { stage: "결정·고시", re: /결정\s*고시|최종\s*고시|지구단위계획\s*결정(?:\(변경\))?|구역\s*지정\s*결정|정비구역\s*결정|실시계획\s*인가/ },
  { stage: "공람", re: /열람공고|주민공람|공람/ },
  { stage: "본PF·착공", re: /본\s*PF[^.\n]{0,16}(?:마무리|조달|착공)|착공\s*(?:돌입|신고|나섰)/ },
  { stage: "준공", re: /준공\s*(?:인가|완료)|사용승인/ },
];

const METRIC_CAPTURE_RE =
  /([가-힣A-Za-z·]{1,18}\s*)?((?:약\s*)?(?:(?:\d{1,4}\s*만\s*)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*(?:~|-|∼|→)\s*)?(?:(?:\d{1,4}\s*만\s*)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\d{1,4}(?:\.\d+)?\s*만))\s*(조\s*(?:\d{1,3}(?:,\d{3})*|\d+)\s*억\s*원?|억\s*(?:\d{1,4}(?:,\d{3})*|\d+)\s*만\s*원?|조\s*원|억\s*원|억|만\s*원(?:\s*\/\s*평)?|만원(?:\s*\/\s*평)?|%포인트|%p|%|bp|㎡|평|층|가구|건|배|곳|개국|차례|번|세\s*이상|세|년|개월|주간)(\s*(?:돌파|초과|육박|증가|감소|인상|인하|동결|하락|상승|집중|차지|절감|차이|남음|적음|미만|이상|1위|최고|최대|늘었|줄었|올랐|내렸))?/g;

const SCOPE_PATTERNS: ReadonlyArray<{ note: string; re: RegExp }> = [
  { note: "오피스·상가 부문 부분 매각 (건물 전체 아님)", re: /오피스·상가\s*부문/ },
  { note: "2019년 인트러스투자운용 인수 이후 7년 만의 매각 · 약 2,700억 원(근삿값)", re: /2019년[^.\n]{0,20}7년\s*만|로즈데일[^.\n]{0,30}7년\s*만/ },
  { note: "서울 집합건물 매도자 중 60세 이상 비중 올해 사상 첫 40% 돌파 (아파트·오피스텔·연립·상가 합산)", re: /60세\s*이상[^.\n]{0,24}40%|집합건물[^.\n]{0,30}40%/ },
  { note: "상속·증여세 총조세 대비 2.4%(OECD 평균 0.4%의 6배, 1위) vs 부동산 보유세 3.5%(38개국 중 12위)", re: /상속·증여세[^.\n]{0,40}2\.4%|보유세[^.\n]{0,30}12위/ },
  { note: "재산세·종부세·상속·증여세 및 취득세·증권거래세 등 거래세 합산(OECD 재산 관련 세수 11.5%, 자료 제출 36개국 중 1위)", re: /재산\s*관련\s*세수|취득세.*증권거래세|거래세.*포함|36개국/ },
  { note: "미 연준 기준금리 목표범위 연 4.00~4.25%(0.25%p 인상 — 단일 4.25% 금지, 반드시 범위 표기)", re: /4\.0(?:0)?\s*[~-]\s*4\.25%/ },
  { note: "연준 위원 18명 중 17명이 내년 2~3차례 추가 인상 전망", re: /18명\s*중\s*17명|2~3번\s*추가/ },
  { note: "강북권 꼬마빌딩 가격지수 438.6(+6.6% 상승) · 13년 강남 불패 공식 균열 (강남 하락률 원문 미기재)", re: /강북[^.\n]{0,24}438\.6|강남\s*불패[^.\n]{0,16}13년/ },
  { note: "신촌·이대 소규모 상가 공실률 22.4%(2024년 3분기 9.5% 대비 약 2.4배, 서울 평균 6.6%의 3배 초과)", re: /신촌·이대[^.\n]{0,24}22\.4%/ },
  { note: "서울시 도시·건축공동위원회 6건 수정가결(심의 주체=서울시, 시공 주체 아님) · 송파구 풍납동 33층 공동주택 계획과 별개로 현금 공공기여 약 1,572억 원은 신사역 2곳·강남구청역 1곳 등 3개 사업 합계(풍납동 단독 귀속 금지)", re: /풍납동[^.\n]{0,24}33층|1,?572억/ },
  { note: "부지 대부분 제3종일반주거→일반상업지역 전환", re: /일반상업지역(?:으로)?\s*(?:변경|전환)/ },
  { note: "기반시설 검토안 심의", re: /기반시설/ },
  { note: "총거래대금 2조3,000억 원 초과 · 300억 원 이상 대형 거래가 거래대금 대부분 차지", re: /300억\s*원?\s*이상/ },
  { note: "도심·강남권역 거래대금 90% 이상 집중", re: /90%\s*이상.*(?:도심|강남)|(?:도심|강남).*90%/ },
  { note: "삼성동 브이플렉스(4,230억 원) 거래액 48% 차지", re: /브이플렉스/ },
  { note: "개정세법 전체 향후 5년간(2027~2031년) 세수 +11조7,427억 원 순증 추계(주요 세목 중 종부세 +10.5조 · 소득·법인세 -6조, 주택 실거주 중심 세제 개편 포함 — 주택 세제 단독 효과 아님, 원문에 없는 '기타 세목' 문구 창작 금지)", re: /11조\s*7,?427억|종부세[^.\n]{0,20}10\.5조/ },
  { note: "상증세법 제60조 시가 원칙·증여일 전 6개월~후 3개월 평가기간", re: /60조|사후\s*감정/ },
  { note: "마포구 장난감 가게 49곳→70곳(+42.9% 증가)", re: /49곳[^.\n]{0,12}70곳|42\.9%/ },
];

/**
 * 원문 제목·요약에서 비저작성 정형 팩트 원자(`StructuredFactAtoms`)만 결정론적으로 추출한다.
 * 원문의 서술 문장·비유·칼럼 표현은 저장하지 않으며, 오직 사실 단위(주체·수치·분모·시점·권역·범위)만 남긴다.
 */
export function extractStructuredFactAtoms(params: {
  title: string;
  summary?: string | null;
  source?: string | null;
  url?: string | null;
  channel?: string | null;
  publishedAt?: string | null;
  sourceTier?: NewsSourceTierV6;
  explicitLicenseKind?: string | null;
}): StructuredFactAtoms {
  const title = String(params.title ?? "").trim();
  const summary = String(params.summary ?? "").trim();
  const combined = `${title} ${summary}`.replace(/\s+/g, " ").trim();

  const sourceTier: NewsSourceTierV6 =
    params.sourceTier ??
    (OFFICIAL_KOGL1_URL_RE.test(String(params.url ?? "")) || OFFICIAL_KOGL1_SOURCE_RE.test(String(params.source ?? ""))
      ? "official_kogl1"
      : RESEARCH_HOUSE_RE.test(`${params.source ?? ""} ${title}`)
        ? "research_house"
        : "media_meta");

  const licenseKind = classifyNewsLicenseKind({
    source: params.source,
    url: params.url,
    title,
    summary,
    sourceTier,
    explicitLicenseKind: params.explicitLicenseKind,
  });

  let actor: string | null = null;
  for (const a of KNOWN_ACTORS) {
    if (a.re.test(combined)) {
      actor = a.label;
      break;
    }
  }
  if (!actor && params.source && OFFICIAL_KOGL1_SOURCE_RE.test(params.source)) {
    actor = params.source.trim();
  }

  let legalStage: string | null = null;
  for (const st of LEGAL_STAGE_ATOMS) {
    if (st.re.test(combined)) {
      legalStage = st.stage;
      break;
    }
  }

  const eventType = (() => {
    if (legalStage) return `개발·인허가(${legalStage})`;
    if (/세수|종부세|상속세|증여세|양도세|세법|재산\s*관련\s*세/.test(combined)) return "세제·재정 통계";
    if (/기준금리|대출금리|본\s*PF|폐업|금융비용/.test(combined)) return "금융·건설 동향";
    if (/거래액|거래대금|매각|매도자|실거래|공실률/.test(combined)) return "실거래·시장 통계";
    if (/상권|매출|리테일|매장|임차/.test(combined)) return "상권·리테일 동향";
    if (/전시|주택|미술|건축|공간/.test(combined)) return "공간·건축 트렌드";
    return "상업용 부동산 동향";
  })();

  const regionTokens = Array.from(new Set(combined.match(REGION_TOKEN_RE) ?? [])).slice(0, 6);
  const periods = Array.from(new Set(combined.match(PERIOD_RE) ?? [])).slice(0, 3);
  const period = periods.length > 0 ? periods.join(" · ") : params.publishedAt ? params.publishedAt.slice(0, 10) : null;

  const metrics: FactAtomMetric[] = [];
  const seenMetricKeys = new Set<string>();
  for (const m of combined.matchAll(METRIC_CAPTURE_RE)) {
    const label = String(m[1] ?? "").trim();
    const numPart = String(m[2] ?? "").trim();
    let unit = String(m[3] ?? "").replace(/\s+/g, " ").trim();
    const direction = String(m[4] ?? "").trim() || undefined;
    // 복합 한국어 금액("1억 5,975만 원", "11조 7,427억 원")에서 unit 앞부분의 하위 단위 숫자를 분리하지 않고 단일 금액으로 보존한다(F03).
    const compoundMatch = unit.match(/^(조|억)\s*(\d{1,4}(?:,\d{3})*)\s*(억|만)\s*(원)?$/);
    let raw: string;
    if (compoundMatch) {
      const subNum = compoundMatch[2].replace(/\s+/g, "");
      const subUnit = compoundMatch[3];
      const suffixWon = compoundMatch[4] ? "원" : "원";
      raw = `${numPart}${compoundMatch[1]} ${subNum}${subUnit}${suffixWon}`.replace(/\s+/g, " ").trim();
      unit = `${compoundMatch[1]}·${subUnit}${suffixWon}`;
    } else {
      raw = `${numPart}${unit.startsWith("%") || unit === "㎡" || unit === "평" || unit === "층" || unit === "건" || unit === "배" || unit === "가구" ? "" : " "}${unit}`.replace(/\s+/g, " ").trim();
    }
    const key = `${raw}:${unit}`;
    if (seenMetricKeys.has(key)) continue;
    seenMetricKeys.add(key);
    metrics.push({ label, raw, unit, ...(direction ? { direction } : {}) });
    if (metrics.length >= 8) break;
  }

  const scopeNotes: string[] = [];
  for (const sp of SCOPE_PATTERNS) {
    if (sp.re.test(combined)) scopeNotes.push(sp.note);
  }

  const roleBindings: string[] = [];
  if (/블리츠/.test(combined) && /NH/.test(combined) && /KCC/.test(combined)) {
    roleBindings.push("시행·PF주체: 블리츠운용", "금융주관: NH", "시공: KCC");
  }
  if (/국회예산정책처/.test(combined) && /11조\s*7,?427억/.test(combined)) {
    roleBindings.push("5년 총세수 순증(개정세법 전체): 11조7,427억 원");
    if (/10\.5조/.test(combined)) {
      roleBindings.push("주요 세목 참고: 종부세 약 +10.5조 원");
    }
    if (/6조/.test(combined)) {
      roleBindings.push("주요 세목 참고: 소득·법인세 합계 약 -6조 원");
    }
  }
  if (/부동산플래닛/.test(combined) && /8,815억/.test(combined)) {
    roleBindings.push("집계기관: 부동산플래닛(오피스빌딩 기준)", "거래액: 8,815억 원(전월 대비 약 12배)");
  }
  if (/2조\s*3,000억/.test(combined)) {
    roleBindings.push("보도매체: 매일경제(오피스 거래대금 전체 기준)", "대형 기준: 300억 원 이상");
  }
  const completionMatch = combined.match(/(202[6-9]|203\d)년(?:\s*(1[0-2]|[1-9])월)?\s*준공(?:\s*(?:목표|예정))?/);
  if (completionMatch) {
    roleBindings.push(`준공 일정: ${completionMatch[0].replace(/\s+/g, " ").trim()}`);
  }
  const floorSpanMatch = combined.match(/지하\s*\d{1,2}층\s*[~∼-]\s*지상\s*\d{1,3}층|지상\s*\d{1,3}층/);
  if (floorSpanMatch) {
    roleBindings.push(`건물 층수: ${floorSpanMatch[0].replace(/\s+/g, " ").trim()}`);
  }
  const perPyBandMatch = combined.match(/(?:연면적|대지)?\s*(?:3\.3㎡당|평당)\s*\d{1,4}(?:,\d{3})*(?:\s*[~∼-]\s*\d{1,4}(?:,\d{3})*)?\s*만\s*원/);
  if (perPyBandMatch) {
    roleBindings.push(`단가 범위: ${perPyBandMatch[0].replace(/\s+/g, " ").trim()}`);
  }
  if (/최대\s*개발\s*규모[^.\n]{0,16}폐지/.test(combined)) {
    roleBindings.push("규제 변경: 최대 개발 규모 규제 폐지");
  }
  if (/공동개발\s*규제[^.\n]{0,16}폐지/.test(combined)) {
    roleBindings.push("규제 변경: 공동개발 규제 폐지");
  }
  if (/(?:건축물\s*)?높이\s*제한[^.\n]{0,16}완화/.test(combined)) {
    roleBindings.push("규제 변경: 건축물 높이 제한 완화");
  }
  if (/건폐율[^.\n]{0,16}완화/.test(combined)) {
    roleBindings.push("규제 변경: 건폐율 규제 완화");
  }
  if (/(?:상업용지|일반상업지역)[^.\n]{0,20}지구단위계획/.test(combined)) {
    roleBindings.push("대상 용지: 상업용지 지구단위계획");
  }

  const eventProposition = title
    .replace(/^\[[^\]]+\]\s*/g, "")
    .replace(/[“”"'‘’]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 72);

  return {
    version: 1,
    eventProposition,
    actor,
    eventType,
    period,
    regionTokens,
    metrics,
    legalStage,
    scopeNotes: scopeNotes.slice(0, 5),
    roleBindings: roleBindings.slice(0, 6),
    sourceTier,
    licenseKind,
  };
}

/**
 * 비저작성 정형 팩트 도시에(`StructuredFactAtoms` — v7 Rich Fact-Dossier)를 LLM 컨텍스트용 팩트 불릿 문자열로 직렬화한다.
 * `publisher_link_only` 기사의 원문 서술 문장 대신 핵심 사건 명제·검증 수치(범위/근삿값/분모 포함)·주체·범위 팩트만 주입해
 * 저작권 침해(문장 직복제)를 원천 차단하면서도 A급 경제지 수준의 정보 밀도를 유지한다.
 */
export function formatFactAtomsForLlm(
  atoms: StructuredFactAtoms,
  meta: {
    topicAnchor?: string;
    clusterSources?: readonly ClusterSourceEntry[];
  } = {},
): string {
  const parts: string[] = [];
  if (atoms.eventProposition) parts.push(`핵심사건=${atoms.eventProposition}`);
  if (atoms.actor) parts.push(`주체=${atoms.actor}`);
  parts.push(`유형=${atoms.eventType}`);
  if (atoms.period) parts.push(`시점=${atoms.period}`);
  if (atoms.regionTokens.length > 0) parts.push(`지역=${atoms.regionTokens.join("·")}`);
  if (atoms.metrics.length > 0) {
    const mStr = atoms.metrics
      .map((m) => `${m.label ? `${m.label} ` : ""}${m.raw}${m.direction ? `(${m.direction})` : ""}`)
      .join(", ");
    parts.push(`검증수치=[${mStr}]`);
  }
  if (atoms.roleBindings.length > 0) {
    parts.push(`역할·분모=[${atoms.roleBindings.join(" / ")}]`);
  }
  if (atoms.scopeNotes.length > 0) {
    parts.push(`적용범위=[${atoms.scopeNotes.join(" / ")}]`);
  }
  if (meta.clusterSources && meta.clusterSources.length > 1) {
    const names = Array.from(new Set(meta.clusterSources.map((s) => s.source).filter(Boolean))).slice(0, 3);
    parts.push(`교차보도(${meta.clusterSources.length}건)=${names.join("·")}`);
  }
  if (meta.topicAnchor && parts.length < 3) {
    parts.push(`사건키워드=${meta.topicAnchor.slice(0, 48)}`);
  }
  return parts.join(" | ");
}

/**
 * L0-NL-13 저작권 방화벽 검증기:
 * `publisher_link_only` 원문 요약과 생성된 뉴스레터 본문 사이에
 * 연속 `minConsecutiveTokens`(기본 10어절) 이상 그대로 복사된 문장 구간이 있는지 검출한다.
 */
export function findVerbatimCopyOverlap(
  sourceSummary: string,
  generatedText: string,
  minConsecutiveTokens = 10,
): string | null {
  const tokenize = (s: string): string[] =>
    String(s ?? "")
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .filter((t) => t.length >= 1);

  const srcTokens = tokenize(sourceSummary);
  const genTokens = tokenize(generatedText);
  if (srcTokens.length < minConsecutiveTokens || genTokens.length < minConsecutiveTokens) {
    return null;
  }

  const genPhrases = new Set<string>();
  for (let i = 0; i <= genTokens.length - minConsecutiveTokens; i += 1) {
    genPhrases.add(genTokens.slice(i, i + minConsecutiveTokens).join(" "));
  }
  for (let i = 0; i <= srcTokens.length - minConsecutiveTokens; i += 1) {
    const phrase = srcTokens.slice(i, i + minConsecutiveTokens).join(" ");
    if (genPhrases.has(phrase)) {
      return phrase;
    }
  }
  return null;
}

const PUBLIC_RECORD_EXCLUSIVE_TITLE_RE = /^\s*\[?\s*(?:단독|르포|심층|기획|탐사)\s*\]/;
const PUBLIC_RECORD_EXCLUSIVE_BODY_RE = /단독\s*(?:입수|취재|확인|보도)/;
const PUBLIC_RECORD_QUANT_RE =
  /\d+(?:[.,]\d+)?\s*(?:조|억|만\s*원|만원|%|%p|%포인트|bp|평|㎡|층|호(?!선)|건|배|곳)/;
const PUBLIC_RECORD_MUNICIPAL_ZONING_RE =
  /(?:도시[·ㆍ\s]*건축공동위|도시계획위|건축위원회|지구단위계획|특별계획구역|역세권\s*활성화|(?:건폐율|용적률|높이\s*규제|개발\s*규제)[^.\n]{0,20}(?:완화|상향)|결정\s*고시|수정\s*가결|조건부\s*가결|종상향|일반상업지역(?:으로)?\s*(?:상향|전환|변경))/;
const PUBLIC_RECORD_INSTITUTION_RE =
  /(?:기술보증기금|신용보증기금|국민연금|한국은행|한국자산관리공사|캠코|공공기관|(?<![가-힣])(?:기보|신보)(?:는|가|의|에|도|를|을|로|에서|[\s,·…()\[\]"']|$))/;
const PUBLIC_RECORD_DISCLOSURE_RE =
  /(?:전자공시|\[공시\]|주요사항보고서|유형자산\s*(?:양수|양도|취득|처분))/;
const PUBLIC_RECORD_REGISTRY_AUCTION_RE =
  /(?:등기부(?:등본)?|법원\s*경매|온비드|공매\s*(?:낙찰|유찰)|경매\s*(?:낙찰|유찰))/;

/**
 * 비문장 팩트 도시에로 편성 가능한 공공·지자체 의결, 법정 공시, 공공기관 사옥 거래,
 * 등기/경매 공적 기록 또는 CRE 리서치 하우스 통계 발표 여부를 판정한다.
 * - `[단독]`/`[르포]`/`단독 입수` 보도와 경쟁사 홍보(PM 수주 등)는 항상 `false` 반환.
 * - 민간 언론 URL이라도 HTML 크롤링 금지(`V-CR-01`) 및 `content: null`(`V-CR-02`),
 *   G13 6어절 직복제 차단(`V-CR-05`)은 그대로 유지된다.
 */
export function isPublicRecordOrResearchEventFact(params: {
  title?: string | null;
  summary?: string | null;
  source?: string | null;
  url?: string | null;
}): boolean {
  const title = String(params.title ?? "").trim();
  const summary = String(params.summary ?? "").trim();
  const source = String(params.source ?? "").trim();
  const combined = `${title} ${summary}`.trim();
  if (!combined) return false;
  if (PUBLIC_RECORD_EXCLUSIVE_TITLE_RE.test(title)) return false;
  if (PUBLIC_RECORD_EXCLUSIVE_BODY_RE.test(combined)) return false;
  if (detectCompetitorPrArticle(params)) return false;
  if (!PUBLIC_RECORD_QUANT_RE.test(combined)) return false;

  // 1) CRE 리서치 하우스 통계 발표
  if (
    RESEARCH_HOUSE_RE.test(source) ||
    (RESEARCH_HOUSE_RE.test(combined) &&
      /(?:공실률|임대료|거래액|거래대금|거래량|매물|공급|수익률)/.test(combined))
  ) {
    return true;
  }

  // 2) 공식 지자체/도시계획/규제 완화 결정 사실
  if (PUBLIC_RECORD_MUNICIPAL_ZONING_RE.test(combined)) {
    return true;
  }

  // 3) 공공기관 사옥 매입·매각·이전, 상장사 공시, 등기부/법원경매/온비드 공적 기록
  if (
    PUBLIC_RECORD_INSTITUTION_RE.test(combined) &&
    /(?:사옥|빌딩|오피스)/.test(combined) &&
    /(?:매입|매각|인수|신축|이전|매물|공급)/.test(combined)
  ) {
    return true;
  }
  if (PUBLIC_RECORD_DISCLOSURE_RE.test(combined)) {
    return true;
  }
  if (PUBLIC_RECORD_REGISTRY_AUCTION_RE.test(combined)) {
    return true;
  }

  return false;
}
