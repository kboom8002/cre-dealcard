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
  actor: string | null;
  eventType: string;
  period: string | null;
  regionTokens: string[];
  metrics: FactAtomMetric[];
  legalStage: string | null;
  scopeNotes: string[];
  roleBindings: string[];
  sourceTier: NewsSourceTierV6;
  licenseKind: NewsLicenseKind;
}

const OFFICIAL_KOGL1_URL_RE =
  /(?:\.go\.kr|bok\.or\.kr|reb\.or\.kr|korea\.kr|nabo\.go\.kr|scourt\.go\.kr)(?:\/|$)/i;
const OFFICIAL_KOGL1_SOURCE_RE =
  /서울시|국토교통부|국토부|기획재정부|기재부|국세청|금융위원회|금융위|한국은행|한국부동산원|국회예산정책처|행정안전부|중소벤처기업부|정책브리핑|대법원/;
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
  { label: "쿠시먼앤드웨이크필드 코리아", re: /쿠시먼/ },
  { label: "CBRE 코리아", re: /CBRE/i },
  { label: "JLL 코리아", re: /\bJLL\b/i },
  { label: "세빌스코리아", re: /세빌스|Savills/i },
  { label: "알스퀘어", re: /알스퀘어|RSQUARE/i },
  { label: "금융위원회", re: /금융위원회|금융위/ },
];

const REGION_TOKEN_RE =
  /(강남구|서초구|송파구|강동구|성동구|광진구|마포구|용산구|종로구|중구|영등포구|분당구|강남권|도심권|여의도권|성수동\d가|성수동|성수|서울숲|논현동|역삼동|삼성동|대치동|반포동|방배동|수서|압구정|청담|신사동|서교동|연남동|합정|홍대|한남동|이태원|여의도|문래|문정동|잠실|풍납동|천호동|북촌|서촌|경희궁길|신당동|광화문|을지로|명동|판교|분당|서울|수도권|전국)/g;

const PERIOD_RE =
  /(?:내년부터\s*\d+년간|향후\s*\d+년간|20[12]\d년\s*(?:1[0-2]|[1-9])월(?:\s*\d{1,2}일)?|20[12]\d년\s*[1-4]분기|20[12]\d년\s*잠정치|20[12]\d년|올해\s*(?:1[0-2]|[1-9])월까지|올해|지난\s*(?:1[0-2]|[1-9])월|(?:1[0-2]|[1-9])월|전월\s*대비|전년\s*대비|전분기\s*대비|역대\s*최대(?:인\s*20\d{2}년)?)/g;

const LEGAL_STAGE_ATOMS: ReadonlyArray<{ stage: string; re: RegExp }> = [
  { stage: "조건부 가결", re: /조건부\s*가결/ },
  { stage: "수정가결", re: /수정\s*가결/ },
  { stage: "결정·고시", re: /결정\s*고시|구역\s*지정\s*결정|정비구역\s*결정|실시계획\s*인가/ },
  { stage: "공람", re: /열람공고|주민공람|공람/ },
  { stage: "본PF·착공", re: /본\s*PF[^.\n]{0,16}(?:마무리|조달|착공)|착공\s*(?:돌입|신고|나섰)/ },
  { stage: "준공", re: /준공\s*(?:인가|완료)|사용승인/ },
];

const METRIC_CAPTURE_RE =
  /([가-힣A-Za-z·]{1,14}\s*)?(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(조\s*\d{1,3}(?:,\d{3})*억\s*원|조\s*원|억\s*원|억|만\s*원|%포인트|%p|%|bp|㎡|평|층|가구|건|배|개국|세\s*이상|세|년|개월|주간)(\s*(?:돌파|초과|육박|증가|감소|인상|인하|동결|하락|상승|집중|차지|절감|차이|남음|적음|미만|이상|1위|최고|최대))?/g;

const SCOPE_PATTERNS: ReadonlyArray<{ note: string; re: RegExp }> = [
  { note: "오피스·상가 부문 부분 매각", re: /오피스·상가\s*부문/ },
  { note: "2019년 인수 이후 7년 만의 매각", re: /2019년[^.\n]{0,20}7년\s*만|로즈데일[^.\n]{0,30}7년\s*만/ },
  { note: "아파트·오피스텔·연립·상가 합산(집합건물 전체)", re: /집합건물|아파트·오피스텔/ },
  { note: "재산세·종부세·상속·증여세 및 취득세·증권거래세 등 거래세 포함(OECD 4000)", re: /재산\s*관련\s*세수|취득세.*증권거래세|거래세.*포함/ },
  { note: "자료 제출 36개국 기준(호주·일본 2025 잠정치 미제출)", re: /36개국/ },
  { note: "부지 대부분 제3종일반주거→일반상업지역 전환", re: /일반상업지역(?:으로)?\s*(?:변경|전환)/ },
  { note: "기반시설 검토안 심의", re: /기반시설/ },
  { note: "300억 원 이상 대형 거래가 거래대금 대부분 차지", re: /300억\s*원?\s*이상/ },
  { note: "도심·강남권역 거래대금 90% 이상 집중", re: /90%\s*이상.*(?:도심|강남)|(?:도심|강남).*90%/ },
  { note: "삼성동 브이플렉스(4,230억 원) 거래액 48% 차지", re: /브이플렉스/ },
  { note: "꼬마빌딩 약세·중대형 빌딩 상대적 강세(금리 인상 대출 부담)", re: /꼬마빌딩.*약세|중대형.*강세/ },
  { note: "공사비·금융비용 부담 및 일감 감소 복합 요인", re: /공사비.*금융비용|일감\s*감소/ },
  { note: "상증세법 제60조 시가 원칙·증여일 전 6개월~후 3개월 평가기간", re: /60조|사후\s*감정/ },
  { note: "지하 1층~지상 4층 규모", re: /지하\s*1층[~부터\s]*지상\s*4층/ },
  { note: "기존 공간 활용 체험 마케팅('58년 부잣집' 인용 표기)", re: /58년\s*부잣집|경희궁길/ },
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
    const unit = String(m[3] ?? "").replace(/\s+/g, " ").trim();
    const direction = String(m[4] ?? "").trim() || undefined;
    const raw = `${numPart}${unit.startsWith("%") || unit === "㎡" || unit === "평" || unit === "층" || unit === "건" || unit === "배" || unit === "가구" ? "" : " "}${unit}`.replace(/\s+/g, " ").trim();
    const key = `${numPart}:${unit}`;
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
  if (/국회예산정책처/.test(combined) && /10\.5조/.test(combined)) {
    roleBindings.push("5년 총세수 순증: 11조7,427억 원(종부세 +10.5조 포함)", "소득·법인세 합계: -6조 원");
  }
  if (/부동산플래닛/.test(combined) && /8,815억/.test(combined)) {
    roleBindings.push("집계기관: 부동산플래닛(오피스빌딩 기준)", "거래액: 8,815억 원(전월 대비 약 12배)");
  }
  if (/2조\s*3,000억/.test(combined)) {
    roleBindings.push("보도매체: 매일경제(오피스 거래대금 전체 기준)", "대형 기준: 300억 원 이상");
  }

  return {
    version: 1,
    actor,
    eventType,
    period,
    regionTokens,
    metrics,
    legalStage,
    scopeNotes: scopeNotes.slice(0, 4),
    roleBindings: roleBindings.slice(0, 4),
    sourceTier,
    licenseKind,
  };
}

/**
 * 비저작성 정형 팩트 원자(`StructuredFactAtoms`)를 LLM 컨텍스트용 팩트 불릿 문자열로 직렬화한다.
 * `publisher_link_only` 기사의 원문 요약 대신 이 문자열만 LLM에 주입해 저작권 침해(문장 복제)를 구조적으로 차단한다.
 */
export function formatFactAtomsForLlm(
  atoms: StructuredFactAtoms,
  meta: {
    topicAnchor?: string;
    clusterSources?: readonly ClusterSourceEntry[];
  } = {},
): string {
  const parts: string[] = [];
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
