/**
 * src/domain/magazine/news-channels.ts — 매수자(건물주·자산가) 관심 다채널 뉴스 큐레이션 SSOT
 *
 * 60대 상업용 부동산 중개인이 50~70대 꼬마빌딩 매수자·건물주에게 매주 발송할 때,
 * 단순 부동산 기사만 나열하면 독자 피로도가 높아지므로
 * [부동산·빌딩] + [경제·금리·금융] + [절세·상속·자산관리] + [문화·예술·라이프] + [상권·트렌드·교양]
 * 5대 관심 채널에서 최신 콘텐츠를 수집·분류·검색·황금배합 큐레이션할 수 있도록 지원한다.
 *
 * 클라이언트·서버 공용 순수 모듈 (Node 전용 import 금지).
 */

import type {
  ClusterSourceEntry,
  NewsLicenseKind,
  StructuredFactAtoms,
} from "./fact-atoms";

export type NewsChannelId =
  | "all"
  | "real_estate"
  | "economy_finance"
  | "tax_wealth"
  | "culture_lifestyle"
  | "commercial_trend";

export type SpecificNewsChannelId = Exclude<NewsChannelId, "all">;

export type MagazineCadenceKind = "daily" | "weekly" | "monthly" | "special";

export const CADENCE_FRESHNESS_MAX_DAYS: Readonly<Record<MagazineCadenceKind, number>> = {
  daily: 7,
  weekly: 14,
  monthly: 35,
  special: 35,
} as const;

/** 일간 48~72h 속보 우선 신선도 창 (후보 부족 시 CADENCE_FRESHNESS_MAX_DAYS로 우아한 폴백) */
export const CADENCE_FRESHNESS_STRICT_DAYS: Readonly<Record<MagazineCadenceKind, number>> = {
  daily: 3,
  weekly: 7,
  monthly: 31,
  special: 7,
} as const;

/**
 * 발행 주기별 기사 신선도 하드 게이트 (publishedAt 미기재 합성/단위테스트 픽스처는 통과)
 */
export function isArticleFreshForCadence(
  publishedAt: string | null | undefined,
  cadence: MagazineCadenceKind = "monthly",
  referenceNowMs: number = Date.now(),
): boolean {
  if (!publishedAt || typeof publishedAt !== "string" || !publishedAt.trim()) {
    return true;
  }
  const pubMs = Date.parse(publishedAt.trim());
  if (!Number.isFinite(pubMs)) {
    return true;
  }
  const maxDays = CADENCE_FRESHNESS_MAX_DAYS[cadence] ?? 35;
  const ageDays = (referenceNowMs - pubMs) / 86_400_000;
  const kstDayIndex = (ms: number) => Math.floor((ms + 9 * 3_600_000) / 86_400_000);
  const calendarDiffDays = kstDayIndex(referenceNowMs) - kstDayIndex(pubMs);
  // 미래 시각 오차(-2일) ~ 주기별 엄격 일수 상한(KST 달력일 및 경과일 모두 maxDays 이하)만 허용
  return ageDays >= -2 && ageDays <= maxDays && calendarDiffDays <= maxDays;
}

/**
 * 뉴스레터 거래 온도 3단계 (콘텐츠 선별 + 카피라이팅 프레이밍 공용 SSOT)
 * - 기본값: "positive" (긍정적 · 매수 활기)
 */
export type NewsletterToneStance = "positive" | "neutral" | "negative";

export const NEWSLETTER_TONE_STANCES: readonly NewsletterToneStance[] = [
  "positive",
  "neutral",
  "negative",
] as const;

export const TONE_STANCE_META: Readonly<
  Record<
    NewsletterToneStance,
    {
      id: NewsletterToneStance;
      label: string;
      shortLabel: string;
      description: string;
    }
  >
> = {
  positive: {
    id: "positive",
    label: "긍정적 (매수 활기)",
    shortLabel: "긍정적",
    description: "회복 신호·금리 완화·우량 매물 선점 기회를 앞세워 매수 실행을 돕습니다.",
  },
  neutral: {
    id: "neutral",
    label: "중립적 (균형·선별)",
    shortLabel: "중립적",
    description: "시장 회복 요인과 점검 변수를 균형 있게 짚어 옥석 가리기를 안내합니다.",
  },
  negative: {
    id: "negative",
    label: "보수·신중 (조정·점검)",
    shortLabel: "보수·신중",
    description: "공실·이자·세무 부담을 냉정히 점검해 호가 현실화나 방어형 급매 설득에 활용합니다.",
  },
};

export function normalizeNewsletterToneStance(
  raw: unknown,
  fallback: NewsletterToneStance = "positive",
): NewsletterToneStance {
  if (raw === "positive" || raw === "neutral" || raw === "negative") return raw;
  return fallback;
}

const CRE_BULLISH_SIGNAL_RE =
  /반등|회복|완화|인하|활발|급증|확대|호조|만실|선호|수혜|최고가|흥행|모이는|커져|상승|유리|12배\s*뛰|뭉칫돈|본PF\s*마무리|착공/g;
const CRE_BEARISH_SIGNAL_RE =
  /위축|급감|침체|공실\s*증가|공실률\s*상승|공실\s*우려|공실\s*경고|공실에도|임대료\s*못\s*내|하락|경매|유찰|연체|이자\s*부담|역마진|동결|과세\s*강화|감정평가\s*확대|공사비\s*급등|공사비\s*상승|양극화|급매|관망세|주의|경계|냉각|멈춰|폐업|약세|타격|일감\s*감소|금융비용\s*부담|금리\s*인상|뚝|속앓이|세수\s*\d+조|종부세[^.]{0,16}증가/g;

/**
 * 실시간 RSS·DB 뉴스 기사의 제목·요약에서 상업용 부동산 거래 온도 감성(bullish/neutral/bearish)을 결정론적으로 판별한다.
 */
export function inferCreArticleSentiment(input: {
  title?: string | null;
  summary?: string | null;
  sentiment?: string | null;
}): "bullish" | "neutral" | "bearish" {
  if (input.sentiment === "bullish" || input.sentiment === "bearish") {
    return input.sentiment;
  }
  const combined = `${input.title ?? ""} ${input.summary ?? ""}`.trim();
  if (!combined) return "neutral";
  const bullHits = combined.match(CRE_BULLISH_SIGNAL_RE)?.length ?? 0;
  const bearHits = combined.match(CRE_BEARISH_SIGNAL_RE)?.length ?? 0;
  if (bearHits > bullHits) return "bearish";
  if (bullHits > bearHits) return "bullish";
  return "neutral";
}

export interface NewsChannelMeta {
  id: NewsChannelId;
  label: string;
  shortLabel: string;
  emoji: string;
  badgeClass: string;
  description: string;
  buyerAppeal: string;
  sampleKeywords: readonly string[];
  sourcesLabel: string;
}

export const NEWS_CHANNELS: readonly NewsChannelMeta[] = [
  {
    id: "all",
    label: "전체 채널",
    shortLabel: "전체",
    emoji: "🗂️",
    badgeClass: "text-slate-200 bg-slate-700/60 border-slate-500/40",
    description: "부동산·경제·절세·문화·상권 5대 채널의 전체 최신 큐레이션 후보",
    buyerAppeal: "매수자·건물주가 관심 갖는 전 분야 핵심 소식을 한눈에 비교합니다.",
    sampleKeywords: ["꼬마빌딩", "기준금리", "상속·증여", "미술품·전시", "성수·강남 상권"],
    sourcesLabel: "5대 채널 통합 (경제지·문화·세무·상권 피드)",
  },
  {
    id: "real_estate",
    label: "부동산·빌딩",
    shortLabel: "부동산·빌딩",
    emoji: "🏢",
    badgeClass: "text-indigo-200 bg-indigo-500/15 border-indigo-400/35",
    description: "꼬마빌딩 매매·실거래, 오피스·근생 공실·임대, 역세권 도시계획·경공매",
    buyerAppeal: "실수요 사옥 매수자와 수익형 빌딩 투자자가 가장 먼저 확인하는 시장 본류 소식입니다.",
    sampleKeywords: ["꼬마빌딩 거래", "오피스 공실률", "역세권 지구단위계획", "근생 리모델링", "빌딩 경매"],
    sourcesLabel: "한경·매경·서경·이데일리·머니투데이·조선비즈 부동산",
  },
  {
    id: "economy_finance",
    label: "경제·금리·금융",
    shortLabel: "경제·금리",
    emoji: "📈",
    badgeClass: "text-sky-200 bg-sky-500/15 border-sky-400/35",
    description: "한국은행·연준 기준금리, 빌딩 담보대출·신탁금융, 환율·채권·거시경제 흐름",
    buyerAppeal: "레버리지(대출 금리)와 자금 조달 타이밍을 고민하는 매수자에게 결정적 근거를 제공합니다.",
    sampleKeywords: ["한국은행 기준금리", "빌딩 담보대출 금리", "환율·채권 동향", "자산가 포트폴리오"],
    sourcesLabel: "한경·매경·연합·서경 경제·금융·증권",
  },
  {
    id: "tax_wealth",
    label: "절세·상속·자산관리",
    shortLabel: "절세·상속",
    emoji: "⚖️",
    badgeClass: "text-amber-200 bg-amber-500/15 border-amber-400/35",
    description: "꼬마빌딩 증여·상속·가업승계, 양도세·종부세 절세, 가족법인·부동산 신탁",
    buyerAppeal: "50~70대 건물주·자산가가 가장 민감하게 반응하고 자녀 세대 증여 상담으로 이어지는 핵심 주제입니다.",
    sampleKeywords: ["빌딩 증여·상속세", "양도세 장기보유공제", "가족법인 절세", "감정평가 절세"],
    sourcesLabel: "경제지 세무·재테크 · 국세·세법 브리핑 · PB 자산관리",
  },
  {
    id: "culture_lifestyle",
    label: "문화·예술·라이프",
    shortLabel: "문화·라이프",
    emoji: "🎨",
    badgeClass: "text-rose-200 bg-rose-500/15 border-rose-400/35",
    description: "미술품 경매·아트테크, 건축·공간 디자인, 전시·클래식·공연, 시니어 웰니스·골프·미식",
    buyerAppeal: "딱딱한 부동산 숫자 사이에 품격 있는 문화·예술·건강 읽을거리를 더해 매거진 열람률을 높입니다.",
    sampleKeywords: ["미술품 경매·전시", "건축 디자인 트렌드", "클래식·박물관", "시니어 웰니스·골프"],
    sourcesLabel: "한경 아르떼(Arte) · 매경·서경 문화·라이프 · 건축·디자인",
  },
  {
    id: "commercial_trend",
    label: "상권·트렌드·교양",
    shortLabel: "상권·트렌드",
    emoji: "☕",
    badgeClass: "text-emerald-200 bg-emerald-500/15 border-emerald-400/35",
    description: "성수·한남·강남·도산 핫플레이스 상권, 우량 임차인(병의원·카페·사옥) 입점, 소비·테크 트렌드",
    buyerAppeal: "내 건물 1층과 기준층에 어떤 우량 임차인을 들일지 고민하는 건물주·매수자의 눈을 사로잡습니다.",
    sampleKeywords: ["성수·한남 팝업 상권", "병의원·메디컬 임차", "프랜차이즈 카페 입점", "시니어 비즈니스 트렌드"],
    sourcesLabel: "유통·리테일·F&B 상권 분석 · 핫플레이스·테크 트렌드",
  },
] as const;

export const NEWS_CHANNEL_MAP: Readonly<Record<NewsChannelId, NewsChannelMeta>> = Object.fromEntries(
  NEWS_CHANNELS.map((c) => [c.id, c]),
) as Record<NewsChannelId, NewsChannelMeta>;

export const SPECIFIC_NEWS_CHANNELS: readonly (NewsChannelMeta & { id: SpecificNewsChannelId })[] =
  NEWS_CHANNELS.filter(
    (c): c is NewsChannelMeta & { id: SpecificNewsChannelId } => c.id !== "all",
  );

export function isSpecificNewsChannelId(value: unknown): value is SpecificNewsChannelId {
  return (
    value === "real_estate" ||
    value === "economy_finance" ||
    value === "tax_wealth" ||
    value === "culture_lifestyle" ||
    value === "commercial_trend"
  );
}

const NON_CRE_GOSSIP_RE =
  /여가수|연예인|아이돌|걸그룹|보이그룹|가수\s*[가-힣A-Za-z]|배우\s*[가-힣A-Za-z]|탤런트|개그맨|개그우먼|아나운서|방송인|유튜버|인플루언서|톱스타|셀럽|소속사|예능|드라마\s*출연|열애|결별|이혼\s*소송|불륜|스캔들|사생활|마약|폭행|성폭행|살인|구속\s*기소|구속영장|음주운전|도박|프로야구|프로축구|올림픽\s*메달|손흥민|오타니|탄핵|특검|계엄|공천|대선\s*후보|총선\s*출마|명의\s*(?:로\s*)?바꾸면|증여세가\s*['"‘“]?헉|현재\s*시세는\s*$|가난\s*코스프레|빌딩탭|나락에\s*빠뜨린|영화\s*좀\s*찍자|빌딩의\s*반전|건물주\s*된\s*비결|장윤정|도경완|박수홍|김구라|강호동|신동엽|기안84|양세형|양세찬|박나래|전현무|조세호|김종국|이효리|옥주현|손예진|현빈|원빈|이나영|김태희|서장훈|권상우|전지현|송혜교|하정우|유재석|차은우|장원영|아이유|이병헌|(?:^|[\s"'‘“])[가-힣]{2,4},\s*(?:\d+년\s*전\s*)?\d+(?:\.\d+)?억[^.\n]{0,24}(?:건물주|빌딩|건물)|[가-힣]{2,4}\s*부부의?\s*부동산\s*투자|\d+\s*억(?:원)?\s*주택서[^.]{0,30}논쟁|\d{4}년\s*\d+(?:\.\d+)?억(?:원)?에?\s*(?:산|매입한?)\s*[^.]{0,30}(?:건물|빌딩)|\d+년\s*전\s*\d+억에?\s*산\s*[^.]{0,20}(?:건물|빌딩)|이태원동\s*꼬마빌딩[^.]{0,30}(?:2024년|억에\s*(?:산|매입)|시세\s*차익)/i;

const CELEBRITY_HOME_GOSSIP_RE =
  /(?:여가수|연예인|아이돌|걸그룹|보이그룹|가수|배우|탤런트|개그맨|개그우먼|아나운서|방송인|유명인|톱스타|셀럽)[\s\S]*(?:집|자택|빌라|아파트|저택|펜트하우스|건물|빌딩|경매|공매|낙찰)|(?:집|자택|빌라|아파트|저택|펜트하우스|건물|빌딩|경매|공매|낙찰)[\s\S]*(?:여가수|연예인|아이돌|걸그룹|보이그룹|가수|배우|탤런트|개그맨|개그우먼|아나운서|방송인|유명인|톱스타|셀럽)/i;

const ENTERTAIN_SPORTS_HOST_RE =
  /(?:^|\.)(?:entertain\.naver\.com|sports\.naver\.com|sports\.chosun\.com|sports\.donga\.com|stoo\.com|osen\.co\.kr|mydaily\.co\.kr|starnewskorea\.com|dispatch\.co\.kr|joynews24\.com|tenasia\.hankyung\.com|xportsnews\.com)$/i;

export function isBlockedGossipNewsUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  try {
    const host = new URL(rawUrl.trim()).hostname.toLowerCase();
    return ENTERTAIN_SPORTS_HOST_RE.test(host);
  } catch {
    return /entertain\.naver\.com|sports\.naver\.com/i.test(rawUrl);
  }
}

/** 책 출간 홍보·무료 특강·모집·행사·경품·경쟁사 매물광고·지방 분양홍보·무관 생활 잡담 등 PR/스팸성 노이즈 차단 */
const PROMO_PR_NOISE_RE =
  /신간\s*(?:출간|출시|발간|펴내)|출간\s*기념|저서\s*(?:출간|발간)|북토크|무료\s*세미나|특강\s*(?:개최|모집)|수강생\s*모집|웨비나\s*참여|참여기업\s*모집|참가\s*신청과\s*상세한\s*강연|강연\s*내용은\s*네이버|모델하우스\s*오픈|홍보관\s*오픈|유료\s*강의|김치의\s*날|김장\s*체험|결혼식장|하객\s*\d+명|스탬프\s*투어|경품\s*(?:증정|이벤트|추첨|\d+명)|치킨\s*등\s*경품|보드게임\s*참여|오늘밤\s*서울은|서울윈터페스티벌|서울라이트|빛\s*축제|미디어파사드|야간\s*명소\s*안내\s*캠페인|테마코스\s*안내|안전성\s*조사\s*리콜|리콜\s*공표|위해식품|수거·폐기|매경부동산\s*(?:추천매물|단신)|부동산\s*추천매물|추천매물을?\s*소개|매각\s*매물로\s*나왔|고정수요\s*품어|계약\s*문턱을\s*낮춘|하늘채\s*그라운드|선화3차|아티피오|문화예술\s*플랫폼입니다|안심하고\s*미술품에\s*투자|스타\s*컬렉터|전시일시|전시시간|일몰시간에\s*따라\s*운영시간|마이애미비치|포럼·국제회의\s*기획\s*전문가|신개념\s*아트페어|\[KES\s*20\d{2}\]|소비자기술협회|크리스티와\s*협업/i;

/** 개별 주식 종목 리포트·주가조작·어닝 리포트·ETF 상장·카드사/일반기업 총회 차단 */
const STOCK_TICKER_NOISE_RE =
  /\[핀포인트\]|\[M&A분석\]|목표주가|목표가\s*(?:상향|하향|유지)|투자의견\s*(?:매수|중립|매도)|어닝\s*서프라이즈|자본비율\s*복병|주가조작|시세조종|상장폐지|코스닥\s*상장|회사채\s*(?:액티브\s*)?ETF|달러\s*ETF|KODEX|TIGER\s*ETF|ETF\s*상장|사잇돌대출|정기총회|유우회|유수홀딩스|태웅로직스/i;

/** 증시·빅테크·AI 거품·반도체·첨단산업 기업여신 등 비부동산 산업·증시 기사 (제목에 직접 CRE 시그널이 없을 때 차단) */
const NON_CRE_EQUITY_TECH_MACRO_RE =
  /AI\s*거품|빅테크|첨단\s*대출|생산적\s*금융|국내\s*증시|코스피\s*\d|코스닥\s*\d|나스닥\s*(?:지수|급락|급등)|반도체\s*투톱|삼성전자\s*[·,]\s*SK하이닉스|서브프라임\s*모기지\s*(?:실수|사태는)/i;

/** 묶음 단신·편의점 신상품 출시·1인용 소호 공유오피스 체험기·연말 패션 리스트클 등 B2B 빌딩 투자 무관 잡기사 차단 */
const ROUNDUP_AND_SOLO_OFFICE_NOISE_RE =
  /^\[(?:유통소식|유통브리핑|유통가\s*소식|월요기획|주간기획|연말결산|송년기획|기획특집|단신|인사|부고|포토|동정|알림|공고|게시판|이벤트|오늘의\s*메모|한줄뉴스)\]|(?:GS25|CU|세븐일레븐|이마트24)[^.]{0,35}(?:디저트|도시락|삼각김밥|딸기|신상품\s*출시)|패션마켓\s*핫\s*이슈|핫\s*이슈\s*\d+|올해의?\s*(?:패션|유통)\s*이슈|1인용?\s*공유\s*오피스|혼자\s*(?:쓸|쓰는)\s*(?:공유\s*)?사무실|AI로\s*사무실\s*구하기|화상회의가\s*잦아\s*별도\s*사무실/i;

/** 기명 칼럼·잡담·개별 재벌 징계 가십·폐기된 구 세법 발의안(2026.04 장특공 폐지안) 차단 */
const SIGNED_COLUMN_NOISE_RE =
  /^\[[^\]]*(?:광화문에서|머니&엔터|부동산\s*칼럼|칼럼|기고|사설|시론|돋보기|브랜드씬|답사기)[^\]]*\]|\[[가-힣]{2,4}의\s*[가-힣·\s]{2,14}\]|^\[[가-힣A-Za-z0-9\s·&]+\/[가-힣A-Za-z0-9\s]+\]/i;

const SUPERSEDED_OR_SCANDAL_NOISE_RE =
  /장특공\s*폐지\s*추진|장기보유\s*특별공제\s*폐지\s*추진|박삼구|금호아시아나.*증여세|국세청\s*징계\s*요구|징계를\s*요구|신고가액이\s*추정\s*시가보다\s*10억|추정\s*시가보다\s*10억\s*원?\s*이상\s*낮은/i;

const CONCRETE_METRIC_RE =
  /\d+(?:[.,]\d+)?\s*(?:%포인트|%p|%|억\s*원?|조\s*원?|만\s*원?|건|배|층|㎡|평|가구|호|명)/;

/**
 * 수치·핵심 결론 없이 "보고서를 발표했다 / 시장을 다뤘다" 수준의 공허한 단신 스텁 또는
 * 단위면적 분모가 탈락된 레거시 가격 하락 1줄 스텁을 차단한다.
 */
export function isFactlessOrUnderSpecifiedStub(title: string, summary: string): boolean {
  const t = String(title ?? "").trim();
  const s = String(summary ?? "").trim();
  if (!s) return true;
  // 1) 수치·결론이 전무한 발표 단신·행사 참석 사진 캡션 스텁 (예: "쿠시먼 3분기 서울 리테일 보고서 발표...", "한자리에 모인 금융수장들 ... 참석했습니다.")
  if (
    !CONCRETE_METRIC_RE.test(s) &&
    ((s.length < 130 &&
      /(?:다뤘습니다|발표했습니다|추진됩니다|우려하고\s*있습니다|내놓았습니다|공개했습니다|살펴본\s*내용입니다|대상\s*시점은[^.]{0,24}입니다|안내문에\s*수록됐습니다|압축파일에\s*포함됐습니다|열렸습니다|개최했습니다)\.?$/.test(s)) ||
      (s.length < 220 && /(?:도\s*)?참석했습니다\.?$/.test(s)))
  ) {
    return true;
  }
  // 2) 분모(3.3㎡당·평당·중위·평균·지수) 또는 비교 기간(전년·전월·지난해·분기·연도)이 탈락된 가격 하락/급락 단편 스텁 차단
  //    (예: 94자 오접합 스텁 "압구정은 12%, 역삼은 9% 하락..." — 신사·압구정 합산·3.3㎡당 중위가격·전년 대비 누락)
  if (
    s.length < 220 &&
    /(?:빌딩|매매가|가격|압구정|역삼|강남).*\d+(?:\.\d+)?%\s*(?:하락|뚝|급락)/.test(`${t} ${s}`) &&
    (!/(?:3\.3㎡|평당|중위|중앙값|평균|지수|연면적|대지)/.test(`${t} ${s}`) ||
      !/(?:전년|전월|지난해|작년|분기|개월|202\d년)/.test(`${t} ${s}`))
  ) {
    return true;
  }
  // 3) 심의 대상(기반시설 검토)이 축약·왜곡된 레거시 성수동 개발안 스텁
  if (/게임·IT\s*기업\s*품는\s*성수동/.test(t) && /개발안을?\s*조건부\s*가결/.test(s) && !/기반시설/.test(s)) {
    return true;
  }
  // 4) 제목에만 핵심 비율(%) 수치를 축약·과장하고 스니펫 본문에는 비율 근거가 전무한 기사 차단
  //    (예: "공실률 40% 가로수길 vs 4% 성수동" — 본문 4.5%·40% 이상·기준분기 누락)
  if (
    /(?:공실률|수익률|상승률|하락률|임대료|매출)[^\n]{0,18}\d+(?:\.\d+)?%|\d+(?:\.\d+)?%\s*(?:가로수길|성수동|강남|홍대|명동)/.test(t) &&
    !/\d+(?:\.\d+)?%/.test(s)
  ) {
    return true;
  }
  // 5) 중간이 여러 번 말줄임표('...'/'…')로 끊겨 주체(브랜드·기업)가 소실된 검색 스니펫 차단
  if ((s.match(/\.\.\.|…/g) ?? []).length >= 2 || /^지난해\s+서울\s+삼청동에\s+첫\s+플래그십/.test(s)) {
    return true;
  }
  // 6) 조사 보고서 귀속이 오기된 레거시 명동 세계 9위 스텁 차단 (원래 Main Streets Across the World 조사)
  if (/서울\s*리테일\s*보고서에서\s*명동은\s*전\s*세계\s*임대료\s*9위/.test(s)) {
    return true;
  }
  // 7) v6: 핵심 항목('네 가지 날짜' 등)을 나열하지 않고 미끼 제목만 남긴 클릭베이트 티저 스텁 차단
  if (
    /(?:세|네|다섯|여섯|\d+)\s*가지\s*(?:날짜|비결|포인트|이유|전략|요건|방법|체크)/.test(`${t} ${s}`) &&
    !/(?:\d{1,2}월\s*\d{1,2}일|1\.|①|첫째)/.test(s)
  ) {
    return true;
  }
  // 8) v6: 요약 말미가 '..'로 잘리면서 실질 비율/금액 근거(%/억/조/만/건)가 전무한 티저 부제 스텁 차단
  if (/\.\.\s*$/.test(s) && !/(?:\d+(?:\.\d+)?%|\d+\s*(?:억|조|만|건))/.test(s)) {
    return true;
  }
  // 9) v10.2: 국고채 3년물 시장 관측금리와 한은 최종 기준금리 전망 비교에서 '기준금리' 비교어가 잘려 '국고채 최종금리 예상치'로 오귀속될 위험이 있는 단편 스니펫 차단
  if (/국고채\s*3년물/.test(`${t} ${s}`) && /최종\s*금리/.test(`${t} ${s}`) && !/기준금리/.test(s)) {
    return true;
  }
  return false;
}

const NON_CRE_CSR_AND_FOOD_NOISE_RE =
  /유산기부|기부\s*협약|사회공헌|감염질환재단|장학재단|식품가|이색\s*간식|크리스마스\s*(?:맞은|케이크|디저트|선물)|신제품\s*출시|겨울\s*간식|디지몬|포켓몬|애니메이션\s*전시|캐릭터\s*(?:전시|팝업)|어드벤처\s*전시/i;

/** 노사·임금 협상·파업 등 비-CRE 기사 ('서울사옥' 부속 표기로 우회되지 않도록 무조건 차단) */
const NON_CRE_LABOR_DISPUTE_NOISE_RE =
  /(?:노사.*(?:합의|임금|협상|파업|교섭)|임금\s*(?:\d+(?:\.\d+)?%\s*)?인상|단체협약|호봉\s*인상|파업\s*철회|열차\s*운행)/i;

/** 정비사업·재개발 시공사 선정 및 건설사 누적 수주 홍보 (근린생활시설 부속 표기로 우회되지 않도록 무조건 차단) */
const CONTRACTOR_REDEV_AWARD_NOISE_RE =
  /(?:도시)?정비사업\s*(?:수주|시공권|누적\s*수주|\d+(?:\.\d+)?조)|시공권\s*(?:수주|확보)|재개발(?:을)?\s*수주|재개발\s*사업\s*총회|시공[자사]로\s*선정|\d+구역\s*(?:재개발\s*)?수주|누적\s*수주(?:액|\s*\d+조)/i;

const LIFE_INSURANCE_SALES_PROMO_RE =
  /종신보험|사망보험|변액보험|연금보험|실손보험|치매보험|보험사\s*자산관리|보험\s*활용\s*상속/i;

const NON_CRE_RETAIL_FINANCE_PROMO_RE =
  /정기예금|특판\s*(?:예금|적금)|파킹통장|예금\s*금리\s*매력|신규\s*예금\s*중\s*연/i;

/** 서민금융·가계 신용대출·결제앱 제휴·정치/민생 일반 사설 등 비-CRE 노이즈 (직접 CRE 시그널 동반 시 예외 통과) */
export const NON_CRE_CONSUMER_FINANCE_AND_GENERAL_RE =
  /서민금융|마이너스통장\s*연체|100만\s*원\s*빌려|토스페이먼츠.*결제\s*기능|민생경제\s*한파|내수와\s*민생.*균형성장|점도표\s*대수술|성과급\s*잔치.*소상공인|대통령은\s*["“‘']?부족하다/i;

const MUNICIPAL_STARTUP_AWARD_RE =
  /CES\s*20\d{2}|혁신상\s*\d+개\s*수상|창업허브\s*(?:지원|입주)|연구개발에?\s*\d+억/i;

/** 순수 주거용 아파트·주담대·분양 잔금·청약·재초환·시공사 수주 노이즈 (직접 CRE 시그널 동반 없을 때만 차단) */
const RESIDENTIAL_ONLY_NOISE_RE =
  /국평|재초환|재건축\s*초과이익|청약\s*경쟁률|일반분양|입주자\s*모집|무순위\s*청약|줍줍|신생아\s*특례|전세사기|전셋값|분양가상한제|빌라왕|재당첨\s*제한|정비사업\s*(?:수주|시공|\d+(?:\.\d+)?조)|시공권\s*수주|재개발(?:을)?\s*수주|재개발\s*사업|시공[자사]로\s*선정|\d+구역\s*(?:재개발\s*)?수주|누적\s*수주(?:액|\s*\d+조)|종부세\s*비거주\s*공제|주공\s*\d|래미안|힐스테이트|디에이치|아크로\s*(?:리버|베스티뉴)|자이\s*분양|올파포|헬리오시티|둔촌주공|집값|주간\s*아파트|아파트\s*(?:값|매매가격지수|매매|전세|청약|분양|경매|포기|단지)|전세\s*물건|월세\s*전환.*아파트|주택담보대출|주담대|분양\s*잔금|수분양자\s*잔금|보금자리론|디딤돌\s*대출|1주택자(?:는|의)?\s*양도차익|장기\s*거주한\s*사람|일학개미|서학개미|일본\s*부동산\s*취득\s*목적\s*송금/i;

/** 직접 CRE·빌딩·오피스·상권·빌딩세무 핵심 시그널 (주거 노이즈 오차단 방지용) */
const DIRECT_CRE_OVERRIDE_RE =
  /꼬마빌딩|상업용\s*부동산|오피스\s*(?:공실|임대|거래|시장|빌딩)|근린생활|근생\s*빌딩|통건물|사옥\s*(?:매수|매입|이전|임대)|빌딩\s*(?:매매|거래|증여|상속|감정평가|리모델링|경매|임대|담보대출)|리츠\s*\(?REIT|상권\s*(?:활성|임대료|팝업|트렌드)|물류센터|지식산업센터|역세권\s*(?:개발|지구단위|복합)|철도\s*지하화|도심\s*복합/i;

/** 일반 종합지 50건 피드에서 CRE·자산가 핵심 기사만 골라내는 채널별 강한 시그널 판별 */
const STRONG_CHANNEL_SIGNAL_RE =
  /꼬마빌딩|상업용\s*부동산|오피스|근린생활|근생|빌딩|사옥|통건물|상가\s*(?:임대|매매|공실|경매)|물류센터|지식산업센터|리츠|REIT|지구단위계획|역세권\s*(?:개발|활성화|확대)|철도\s*지하화|기준금리|금통위|한국은행|연준|담보대출\s*금리|기업대출\s*금리|회사채|국고채|상속세|증여세|양도소득세|양도세|종부세|건강보험료|건보료|감정평가|가족법인|가업승계|세법\s*개정|상권|팝업스토어|플래그십|리테일|병의원\s*임차|미술품\s*경매|아트페어|프리즈\s*서울|건축\s*디자인|공간\s*리모델링|CBRE|쿠시먼|JLL|세빌스|부동산플래닛|알스퀘어/i;

/**
 * 비교 시점(전월·전년 대비 등)과 비교 기준 금액 없이 "10배 껑충" 같은 단편 배수만 주장하는 저근거 스니펫을 판별한다.
 */
export function hasUnanchoredMultiplierClaim(text: string): boolean {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!s) return false;
  const hasGrowthMult = /\d+(?:\.\d+)?\s*배\s*(?:이상\s*↑|껑충|급증|증가|뛰었|뛰어|늘었|확대|상승|돌파)/.test(s);
  const hasShockMult =
    /(?:충격|부실|손실|위험|부담)(?:이|가|은|을|도)?\s*(?:약\s*)?\d+(?:\.\d+)?\s*배/.test(s);
  if (!hasGrowthMult && !hasShockMult) {
    return false;
  }
  return !/(?:전월|전달|전년|동기|대비|보다|지난해|작년|직전|기존|축소액|원금|모의실험)/.test(s);
}

/**
 * 상업용 부동산(CRE) 및 자산가 뉴스레터 품격에 맞지 않는
 * 연예·가십·사건사고·신간/세미나 홍보·주식종목 리포트·순수 아파트 노이즈 기사를 차단한다.
 */
export function isCreRelevantArticle(item: {
  title?: string | null;
  summary?: string | null;
  topic?: string | null;
  url?: string | null;
}): boolean {
  const title = String(item.title ?? "").trim();
  const summary = String(item.summary ?? "").trim();
  const combined = `${title} ${summary}`.trim();
  if (!title) return false;

  if (hasUnanchoredMultiplierClaim(combined)) {
    return false;
  }

  if (isBlockedGossipNewsUrl(item.url)) {
    return false;
  }
  if (CELEBRITY_HOME_GOSSIP_RE.test(combined)) {
    return false;
  }
  if (NON_CRE_GOSSIP_RE.test(combined)) {
    return false;
  }
  if (
    NON_CRE_LABOR_DISPUTE_NOISE_RE.test(combined) &&
    !/사옥\s*(?:매각|매입|인수|신축|임대|거래|개발)/.test(title)
  ) {
    return false;
  }
  if (PROMO_PR_NOISE_RE.test(combined)) {
    return false;
  }
  if (STOCK_TICKER_NOISE_RE.test(combined)) {
    return false;
  }
  if (NON_CRE_EQUITY_TECH_MACRO_RE.test(combined) && !DIRECT_CRE_OVERRIDE_RE.test(title)) {
    return false;
  }
  if (LIFE_INSURANCE_SALES_PROMO_RE.test(combined)) {
    return false;
  }
  if (NON_CRE_RETAIL_FINANCE_PROMO_RE.test(combined) && !DIRECT_CRE_OVERRIDE_RE.test(title)) {
    return false;
  }
  if (NON_CRE_CONSUMER_FINANCE_AND_GENERAL_RE.test(combined) && !DIRECT_CRE_OVERRIDE_RE.test(combined)) {
    return false;
  }
  if (MUNICIPAL_STARTUP_AWARD_RE.test(combined) && !DIRECT_CRE_OVERRIDE_RE.test(combined)) {
    return false;
  }
  if (ROUNDUP_AND_SOLO_OFFICE_NOISE_RE.test(combined) && !DIRECT_CRE_OVERRIDE_RE.test(title)) {
    return false;
  }
  // 다수 무관 이슈를 한 줄에 짜깁기한 종합 브리핑·리그테이블 요약본 차단 (1카드=1단일 논지 보장)
  if (
    /^\[(?:Special|부동산\s*먼데이\s*시그널|오늘의\s*주요\s*뉴스|조간\s*브리핑|석간\s*브리핑|뉴스\s*브리핑)\]/i.test(
      title,
    ) ||
    /리그테이블/i.test(title)
  ) {
    return false;
  }
  if (
    /(?:저축은행.*적자|페퍼저축은행|카드사.*실적|저축은행\s*중금리|중금리\s*대출\s*상한|서민\s*금리|햇살론|사잇돌|카드론|현금서비스|가계\s*신용대출)/i.test(combined) &&
    !/상업용\s*부동산|빌딩\s*매매|꼬마빌딩|부동산\s*PF|기업\s*담보대출/i.test(title)
  ) {
    return false;
  }
  if (
    /(?:비거주\s*1주택|실거주\s*1주택|1주택자?\s*종부세|다주택자?\s*(?:종부세|양도세|중과)|주택분\s*종부세)/i.test(combined) &&
    !/별도합산|상업용\s*부동산|상업용\s*빌딩|꼬마빌딩|근생빌딩|오피스/i.test(combined)
  ) {
    return false;
  }
  if (
    /(?:미\s*PCE|미국\s*PCE|미국\s*개인소비지출|미\s*소비자물가|미국\s*소비자물가|RP\s*매각|환매조건부채권\s*매각)/i.test(combined) &&
    !/상업용\s*부동산|상업용\s*빌딩|꼬마빌딩|오피스|빌딩\s*매매/i.test(combined)
  ) {
    return false;
  }
  if (RESIDENTIAL_ONLY_NOISE_RE.test(combined) && !DIRECT_CRE_OVERRIDE_RE.test(combined)) {
    return false;
  }
  if (SIGNED_COLUMN_NOISE_RE.test(title)) {
    return false;
  }
  if (SUPERSEDED_OR_SCANDAL_NOISE_RE.test(combined)) {
    return false;
  }
  if (NON_CRE_CSR_AND_FOOD_NOISE_RE.test(combined)) {
    return false;
  }
  if (CONTRACTOR_REDEV_AWARD_NOISE_RE.test(combined)) {
    return false;
  }
  if (summary.length > 0 && isFactlessOrUnderSpecifiedStub(title, summary)) {
    return false;
  }
  if (
    (/(?:년|年|연)\s*8%대/.test(combined) || /종부세\s*압박.*급매/.test(combined)) &&
    !DIRECT_CRE_OVERRIDE_RE.test(combined)
  ) {
    return false;
  }
  return true;
}

/**
 * 일반 종합·경제지 RSS 50건 전수 스캔 시, 뉴스레터 5대 채널과 직접 연관이 있는 고신호 기사만 사전 선별한다.
 */
export function hasStrongCreOrChannelSignal(item: {
  title?: string | null;
  summary?: string | null;
  topic?: string | null;
  url?: string | null;
}): boolean {
  if (!isCreRelevantArticle(item)) return false;
  const combined = `${item.title ?? ""} ${item.summary ?? ""}`;
  return STRONG_CHANNEL_SIGNAL_RE.test(combined);
}

const EVENT_STOPWORDS = new Set([
  "서울",
  "국내",
  "전국",
  "올해",
  "내년",
  "최근",
  "오늘",
  "이번",
  "전망",
  "관련",
  "시장",
  "부동산",
  "뉴스",
  "브리핑",
  "기자",
  "단독",
  "속보",
  "종합",
  "코주부",
  "네이버뉴스",
  "한국경제",
  "매일경제",
  "서울경제",
  "파이낸셜뉴스",
  "아시아경제",
  "연합뉴스",
  "조선비즈",
  "투자",
  "거래",
  "임대",
  "매매",
  "추진",
  "발표",
  "개최",
  "증가",
  "감소",
  "상승",
  "하락",
  "확대",
]);

/**
 * 기사 제목에서 동일 사건(Event) 판별용 핵심 어절 토큰을 추출한다.
 */
export function extractEventTokens(title: string): Set<string> {
  const cleaned = String(title ?? "")
    .replace(/^\[[^\]]+\]\s*/g, "")
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/["'“”‘’`()<>·…,.!?:;~\-\/]+/g, " ")
    .toLowerCase();

  const tokens = new Set<string>();
  for (const raw of cleaned.split(/\s+/)) {
    const trimmed = raw
      .replace(/(?:에서|으로|까지|부터|보다|처럼|에게|한테|에는|에도|과는|와는|은|는|이|가|을|를|의|에|도|로|와|과)$/g, "")
      .trim();
    if (trimmed.length < 2) continue;
    if (EVENT_STOPWORDS.has(trimmed)) continue;
    tokens.add(trimmed);
  }
  return tokens;
}

/**
 * 두 기사가 같은 뉴스 사건을 다루는 중복 보도인지 판별한다 (P1-6 동일 사건 병합).
 * - 정규화 제목이 동일하거나,
 * - 핵심 토큰 2개 이상 공유하면서 Jaccard >= 0.38 또는 Overlap(min) >= 0.58 이면 동일 사건으로 간주
 */
export function areArticlesSameEvent(titleA: string, titleB: string): boolean {
  const normA = String(titleA ?? "")
    .replace(/^\[[^\]]+\]\s*/g, "")
    .replace(/["'“”‘’\s·…,.!?()\[\]\-]+/g, "")
    .toLowerCase();
  const normB = String(titleB ?? "")
    .replace(/^\[[^\]]+\]\s*/g, "")
    .replace(/["'“”‘’\s·…,.!?()\[\]\-]+/g, "")
    .toLowerCase();
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  // v6 동일 사건 정규화: OECD 한국 재산 관련 세수 1위 보도 및 10월 서울 오피스 거래액 집계 충돌 기사 병합
  const isOecdPropTax = (s: string) =>
    /oecd/i.test(s) && /재산/.test(s) && /(?:1위|3년|11\.5%)/.test(s);
  if (isOecdPropTax(titleA) && isOecdPropTax(titleB)) return true;

  const isOctSeoulOfficeTx = (s: string) =>
    /10월/.test(s) && /서울/.test(s) && /오피스/.test(s) && /거래/.test(s);
  if (isOctSeoulOfficeTx(titleA) && isOctSeoulOfficeTx(titleB)) return true;

  const isYeouidoSambu = (s: string) => /여의도/.test(s) && /삼부/.test(s);
  if (isYeouidoSambu(titleA) && isYeouidoSambu(titleB)) return true;

  const setA = extractEventTokens(titleA);
  const setB = extractEventTokens(titleB);
  if (setA.size < 2 || setB.size < 2) return false;

  let inter = 0;
  for (const tok of setA) {
    if (setB.has(tok)) inter += 1;
  }
  if (inter < 2) return false;

  const union = setA.size + setB.size - inter;
  const jaccard = union > 0 ? inter / union : 0;
  const overlap = inter / Math.min(setA.size, setB.size);
  return jaccard >= 0.38 || overlap >= 0.58;
}

export interface CuratedChannelNewsItem {
  id: string;
  title: string;
  summary: string;
  source: string;
  url?: string;
  sentiment: "bullish" | "bearish" | "neutral";
  importance_score: number;
  topic: string;
  channel: SpecificNewsChannelId;
  created_at?: string;
  publishedAt?: string;
  /** 정적 큐레이션 폴백 예문 명시 플래그 (운영 발행 게이트 차단용) */
  isCuratedFallback?: boolean;
  /** 카드뉴스 포스트잇 전용 편집 제목 (36자 이내, 완결된 명사구) */
  cardTitle?: string;
  /** 카드뉴스 포스트잇 전용 편집 해설 (48자 이내, 완결된 1문장) */
  cardBrief?: string;
  regions?: string[];
  sourceTier?: "official_kogl1" | "research_house" | "media_meta";
  eventClusterId?: string;
  completenessScore?: number;
  licenseKind?: NewsLicenseKind;
  factAtoms?: StructuredFactAtoms;
  isCompetitorPr?: boolean;
}

export type NewsPoolItem = {
  id?: string;
  title: string;
  /** 카드뉴스 포스트잇 전용 편집 제목 (36자 이내) — 있으면 title 대신 우선 사용 */
  cardTitle?: string;
  /** 카드뉴스 포스트잇 전용 편집 해설 (48자 이내) — 있으면 summary 대신 우선 사용 */
  cardBrief?: string;
  summary?: string;
  source?: string;
  url?: string;
  publishedAt?: string;
  sentiment?: string;
  importance_score?: number;
  topic?: string;
  channel?: string;
  /** 필수 소식 여부 (기준금리·확정 대출/세제 규제 — 톤 무관 1~2번 슬롯 유지) */
  mustCarry?: boolean;
  /** 정적 큐레이션 폴백 예문 여부 */
  isCuratedFallback?: boolean;
  /** 표준 8대 권역 코드 배열 */
  regions?: string[];
  /** 입수 출처 등급 (공공 1차 / 리서치 / 언론 메타) */
  sourceTier?: "official_kogl1" | "research_house" | "media_meta";
  /** 동일 사건 클러스터 ID */
  eventClusterId?: string;
  /** 동일 사건 다중 보도 매체 수 */
  coverageCount?: number;
  /** 정형 팩트 완성도 점수 (0~100) */
  completenessScore?: number;
  /** v6 저작권 권원 등급 */
  licenseKind?: NewsLicenseKind;
  /** v6 비저작성 정형 팩트 원자 */
  factAtoms?: StructuredFactAtoms;
  /** v6 동일 사건 교차 보도 출처 배열 */
  clusterSources?: ClusterSourceEntry[];
  /** v6 경쟁 중개·PM사 홍보 기사 격리 플래그 */
  isCompetitorPr?: boolean;
  /** LLM에 원문 문장 대신 Fact-Atom만 투입됨을 표시 */
  llmFactOnly?: boolean;
  /** 다중 출처 사건 종합 팩트 메모 (`EventDossier` — 원문 문장 미복제) */
  dossierMemo?: string;
};

/**
 * 다채널 RSS 피드 정의 (서버 크론 수집기·온디맨드 채널 새로고침 공용, 전수 HTTP 200 실측 검증)
 */
export interface ChannelRssFeedSpec {
  name: string;
  url: string;
  channel: SpecificNewsChannelId;
  defaultTopic: string;
  baseScore: number;
  /** true이면 정부·지자체 1차 공식 보도자료 RSS */
  isOfficialPublic?: boolean;
}

export const MULTI_CHANNEL_RSS_FEEDS: readonly ChannelRssFeedSpec[] = [
  // 1. 부동산·빌딩 (5개 주요 경제지 실측 검증 완료)
  { name: "한국경제 부동산", url: "https://www.hankyung.com/feed/realestate", channel: "real_estate", defaultTopic: "market_trend", baseScore: 8 },
  { name: "매일경제 부동산", url: "https://www.mk.co.kr/rss/50300009/", channel: "real_estate", defaultTopic: "market_trend", baseScore: 8 },
  { name: "서울경제 부동산", url: "https://www.sedaily.com/RSS/RealEstate", channel: "real_estate", defaultTopic: "transaction", baseScore: 8 },
  { name: "파이낸셜뉴스 부동산", url: "https://www.fnnews.com/rss/r20/fn_realnews_realestate.xml", channel: "real_estate", defaultTopic: "market_trend", baseScore: 8 },
  { name: "아시아경제 부동산", url: "https://www.asiae.co.kr/rss/realestate.htm", channel: "real_estate", defaultTopic: "transaction", baseScore: 8 },
  // 2. 경제·금리·금융 (5개 주요 경제지·통신사 실측 검증 완료)
  { name: "한국경제 경제·금융", url: "https://www.hankyung.com/feed/economy", channel: "economy_finance", defaultTopic: "economy", baseScore: 8 },
  { name: "매일경제 경제", url: "https://www.mk.co.kr/rss/30100041/", channel: "economy_finance", defaultTopic: "finance", baseScore: 8 },
  { name: "서울경제 경제·금융", url: "https://www.sedaily.com/RSS/Economy", channel: "economy_finance", defaultTopic: "finance", baseScore: 7 },
  { name: "조선비즈 정책·경제", url: "https://biz.chosun.com/arc/outboundfeeds/rss/category/policy/?outputType=xml", channel: "economy_finance", defaultTopic: "policy", baseScore: 8 },
  { name: "연합뉴스 경제", url: "https://www.yna.co.kr/rss/economy.xml", channel: "economy_finance", defaultTopic: "economy", baseScore: 8 },
  // 3. 문화·예술·라이프
  { name: "한국경제 문화·아르떼", url: "https://www.hankyung.com/feed/life", channel: "culture_lifestyle", defaultTopic: "culture", baseScore: 8 },
  { name: "매일경제 문화·라이프", url: "https://www.mk.co.kr/rss/30000023/", channel: "culture_lifestyle", defaultTopic: "lifestyle", baseScore: 7 },
  { name: "서울경제 문화·라이프", url: "https://www.sedaily.com/RSS/Culture", channel: "culture_lifestyle", defaultTopic: "culture", baseScore: 7 },
] as const;

/**
 * P1-4 정부·지자체 1차 원천 공식 RSS 피드 (HTTP 200 실측 검증 완료)
 */
export const OFFICIAL_PUBLIC_RSS_FEEDS: readonly ChannelRssFeedSpec[] = [
  {
    name: "서울시 도시계획 공식",
    url: "https://news.seoul.go.kr/citybuild/feed",
    channel: "real_estate",
    defaultTopic: "development",
    baseScore: 9,
    isOfficialPublic: true,
  },
  {
    name: "서울시 경제 공식",
    url: "https://news.seoul.go.kr/economy/feed",
    channel: "commercial_trend",
    defaultTopic: "commercial_trend",
    baseScore: 8,
    isOfficialPublic: true,
  },
  {
    name: "서울시 문화 공식",
    url: "https://news.seoul.go.kr/culture/feed",
    channel: "culture_lifestyle",
    defaultTopic: "culture",
    baseScore: 8,
    isOfficialPublic: true,
  },
  {
    name: "서울시 교통 공식",
    url: "https://news.seoul.go.kr/traffic/feed",
    channel: "real_estate",
    defaultTopic: "development",
    baseScore: 8,
    isOfficialPublic: true,
  },
  {
    name: "서울시 시정·세무 공식",
    url: "https://news.seoul.go.kr/gov/feed",
    channel: "tax_wealth",
    defaultTopic: "policy",
    baseScore: 8,
    isOfficialPublic: true,
  },
  // S-A2 중앙부처 KOGL-1 공식 원천 직수집 (HTTP 200 실측 검증 완료 · korea.kr 정책브리핑 & bok.or.kr 공식 도메인 한정)
  {
    name: "정책브리핑 국토·도시 공식",
    url: "https://news.google.com/rss/search?q=site%3Akorea.kr+(%EA%B5%AD%ED%86%A0%EA%B5%90%ED%86%B5%EB%B6%80+OR+%EB%B6%80%EB%8F%99%EC%82%B0+OR+%EC%83%81%EC%97%85%EC%9A%A9+OR+%EB%8F%84%EC%8B%9C%EA%B3%84%ED%9A%8D+OR+%EC%9A%A9%EC%A0%81%EB%A5%A0)+when%3A14d&hl=ko&gl=KR&ceid=KR:ko",
    channel: "real_estate",
    defaultTopic: "policy",
    baseScore: 10,
    isOfficialPublic: true,
  },
  {
    name: "정책브리핑 세제·금융 공식",
    url: "https://news.google.com/rss/search?q=site%3Akorea.kr+(%EA%B5%AD%EC%84%B8%EC%B2%AD+OR+%EA%B8%B0%ED%9A%8D%EC%9E%AC%EC%A0%95%EB%B6%80+OR+%EA%B8%88%EC%9C%B5%EC%9C%84%EC%9B%90%ED%9A%8C)+(%EC%83%81%EC%86%8D%EC%84%B8+OR+%EC%A6%9D%EC%97%AC%EC%84%B8+OR+%EC%A2%85%EB%B6%80%EC%84%B8+OR+%EB%8C%80%EC%B6%9C+OR+%EA%B8%88%EB%A6%AC)+when%3A14d&hl=ko&gl=KR&ceid=KR:ko",
    channel: "tax_wealth",
    defaultTopic: "tax",
    baseScore: 10,
    isOfficialPublic: true,
  },
  {
    name: "한국은행 공식 보도자료",
    url: "https://news.google.com/rss/search?q=site%3Abok.or.kr+(%EA%B8%B0%EC%A4%80%EA%B8%88%EB%A6%AC+OR+%EB%8C%80%EC%B6%9C%EA%B8%88%EB%A6%AC+OR+%EA%B8%88%EC%9C%B5%EC%95%88%EC%A0%95+OR+%EA%B2%BD%EC%A0%9C%EC%A0%84%EB%A7%9D)+when%3A14d&hl=ko&gl=KR&ceid=KR:ko",
    channel: "economy_finance",
    defaultTopic: "rate",
    baseScore: 10,
    isOfficialPublic: true,
  },
] as const;

/**
 * P1-4 공공기관(국토부·서울시·한국은행·국세청) 및 글로벌 CRE 리서치 정밀 Google News RSS 쿼리
 */
export const OFFICIAL_GOV_GOOGLE_QUERIES: readonly {
  label: string;
  query: string;
  channel: SpecificNewsChannelId;
  topic: string;
  score: number;
}[] = [
  {
    label: "국토부·서울시 도시계획",
    query: "(국토교통부 OR 서울시) (지구단위계획 OR 상업용 OR 역세권 OR 재정비)",
    channel: "real_estate",
    topic: "policy",
    score: 9,
  },
  {
    label: "한국은행 기준금리·기업대출",
    query: "한국은행 (기준금리 OR 기업대출 금리 OR 상업용부동산 대출)",
    channel: "economy_finance",
    topic: "rate",
    score: 9,
  },
  {
    label: "국세청 빌딩 세무·감정평가",
    query: "국세청 (꼬마빌딩 감정평가 OR 상업용부동산 상속증여 OR 양도세)",
    channel: "tax_wealth",
    topic: "tax",
    score: 9,
  },
  {
    label: "글로벌·국내 CRE 리서치",
    query: "(CBRE OR 쿠시먼 OR JLL OR 세빌스 OR 부동산플래닛 OR 알스퀘어) (오피스 OR 빌딩 OR 상업용)",
    channel: "real_estate",
    topic: "market_trend",
    score: 9,
  },
  {
    label: "서울시 도시건축공동위원회·건축위원회 심의",
    query: "서울시 (도시건축공동위원회 OR 건축위원회) (수정가결 OR 조건부가결 OR 지구단위계획 OR 업무복합)",
    channel: "real_estate",
    topic: "policy",
    score: 9,
  },
  {
    label: "국세청 비주거용 감정평가·세무 판례",
    query: "(국세청 OR 조세심판원 OR 대법원) (꼬마빌딩 OR 상업용부동산 OR 비주거용) (감정평가 OR 증여세 OR 양도세 OR 취득세)",
    channel: "tax_wealth",
    topic: "tax",
    score: 9,
  },
  {
    label: "상권 임대료·공실·우량 임차 트렌드",
    query: "(성수 OR 강남 OR 여의도 OR 마포 OR 판교 OR 송파) (상가 공실 OR 임대료 OR 오피스 임대 OR 플래그십 OR 사옥)",
    channel: "commercial_trend",
    topic: "commercial_trend",
    score: 9,
  },
] as const;

/**
 * 채널별 네이버/구글 뉴스 실시간 검색 키워드 프리셋
 */
export const CHANNEL_SEARCH_QUERIES: Readonly<Record<SpecificNewsChannelId, readonly { query: string; topic: string; score: number }[]>> = {
  real_estate: [
    { query: "꼬마빌딩 매매 실거래", topic: "transaction", score: 9 },
    { query: "상업용부동산 오피스 임대 공실", topic: "rental", score: 8 },
    { query: "서울 역세권 지구단위계획 개발", topic: "development", score: 8 },
    { query: "(강남 OR 서초 OR 여의도 OR 마포 OR 성수) 빌딩 매각 인수 사옥", topic: "transaction", score: 9 },
    { query: "(송파 OR 분당 OR 판교 OR 종로 OR 중구) 오피스 빌딩 개발 매매", topic: "development", score: 9 },
  ],
  economy_finance: [
    { query: "한국은행 기준금리 상업용부동산 대출", topic: "finance", score: 9 },
    { query: "시중은행 기업대출 빌딩 담보대출 금리", topic: "rate", score: 8 },
    { query: "오피스 상가 임대수익률 대출금리", topic: "economy", score: 8 },
  ],
  tax_wealth: [
    { query: "꼬마빌딩 상업용부동산 증여 상속세 감정평가", topic: "tax", score: 9 },
    { query: "상업용빌딩 양도소득세 장기보유특별공제", topic: "wealth", score: 8 },
    { query: "상가임대차보호법 환산보증금 임대료 증액", topic: "tax", score: 8 },
    { query: "빌딩 보유세 종부세 별도합산 법인 매입", topic: "wealth", score: 9 },
  ],
  culture_lifestyle: [
    { query: "미술품 경매 전시회 아트테크", topic: "art", score: 8 },
    { query: "건축 디자인 공간 리모델링 트렌드", topic: "architecture", score: 8 },
    { query: "프리미엄 라이프스타일 클래식 웰니스 골프", topic: "culture", score: 7 },
  ],
  commercial_trend: [
    { query: "성수 한남 강남 상권 팝업스토어 리테일", topic: "commercial_trend", score: 8 },
    { query: "꼬마빌딩 우량 임차인 병의원 프랜차이즈 입점", topic: "retail", score: 8 },
    { query: "서울 오피스 공실률 렌트프리 임차인", topic: "commercial_trend", score: 9 },
    { query: "강남 성수 홍대 메디컬 빌딩 상권", topic: "commercial_trend", score: 8 },
  ],
};

/**
 * 기본 제공되는 5대 채널 엄선 큐레이션 풀 (오프라인·초기 진입·채널 보강용)
 * - 원문에 없는 허구 통계 수치를 배제하고, 실제 시장 원리·제도·트렌드 팩트와 중개인 시사점으로 구성
 */
const RAW_CURATED_CHANNEL_POOL: readonly CuratedChannelNewsItem[] = [
  // ── 🏢 부동산·빌딩 ──
  {
    id: "curated-re-1",
    title: "역세권 중소형 빌딩, 회사 사옥이나 안정적 임대용으로 찾는 매수자 늘어",
    cardTitle: "역세권 중소형 빌딩, 실사용과 안정 임대 찾는 매수자 늘어",
    cardBrief: "단순 월세 수익률보다 세입자 계약 상태와 건물 수리 여건을 따져 고르면 가치가 오래갑니다.",
    summary:
      "강남·성수·마포 역세권 빌딩에 법인 사옥 겸 임대용 매수 문의가 모이고 있습니다. 기존 세입자 계약 조건과 건물 수리 여건을 먼저 확인해 보시기 바랍니다.",
    source: "한경 부동산·CRE 리포트",
    url: "https://www.hankyung.com/realestate",
    sentiment: "bullish",
    importance_score: 9,
    topic: "transaction",
    channel: "real_estate",
  },
  {
    id: "curated-re-2",
    title: "역세권 개발 규제가 풀리며 중소형 빌딩 증축·신축 기대감 커져",
    cardTitle: "역세권 건축 규제 완화, 노후 빌딩 증축 기대감 커져",
    cardBrief: "모퉁이에 접한 넓은 땅의 건물은 나중에 건물을 새로 짓거나 증축할 때 값을 더 받기 쉽습니다.",
    summary:
      "노후 상업지역의 건축 기준이 유연해지면서 오래된 빌딩을 새로 짓거나 고쳐 쓰려는 검토가 활발합니다. 특히 모퉁이 대지 지분이 넓은 건물은 향후 재건축 가치가 커집니다.",
    source: "매일경제 부동산",
    url: "https://www.mk.co.kr/news/realestate/",
    sentiment: "bullish",
    importance_score: 8,
    topic: "development",
    channel: "real_estate",
  },
  {
    id: "curated-re-3",
    title: "오피스·상가 빌딩 임대 시장, 튼튼한 세입자 장기 계약 여부가 건물 가치 갈라",
    cardTitle: "빌딩 월세 시장, 튼튼한 세입자의 장기 계약이 가치 결정",
    cardBrief: "역과 가깝고 엘리베이터가 잘 갖춰진 건물일수록 우량 세입자가 오래 남아 공실 걱정이 적습니다.",
    summary:
      "관리비 부담이 늘면서 입지가 좋고 승강기 등 설비가 편한 건물로 세입자가 모이고 있습니다. 세입자 업종이 탄탄하고 계약 기간이 넉넉한지 확인하시면 매수 후 공실 걱정이 줄어듭니다.",
    source: "서울경제 부동산",
    url: "https://www.sedaily.com/NewsList/GB01",
    sentiment: "neutral",
    importance_score: 8,
    topic: "rental",
    channel: "real_estate",
  },

  // ── 📈 경제·금리·금융 ──
  {
    id: "curated-eco-1",
    title: "기준금리 인하 논의 속 시중은행 빌딩 담보대출 이자 조건 점차 완화",
    cardTitle: "시중은행 빌딩 담보대출 금리 완화, 매수 이자 부담 줄어드나",
    cardBrief: "대출 이자가 내려가면 내 돈 대비 실제 남는 수익이 커져 매수를 결정하기가 한결 수월해집니다.",
    summary:
      "기준금리 인하 기대와 함께 우량 빌딩의 은행 담보대출 조건이 점차 나아지고 있습니다. 대출 이자 부담이 줄면 매달 들어오는 월세 중 실제로 남는 수익이 그만큼 커집니다.",
    source: "한국경제 금융·거시",
    url: "https://www.hankyung.com/economy",
    sentiment: "bullish",
    importance_score: 9,
    topic: "finance",
    channel: "economy_finance",
  },
  {
    id: "curated-eco-2",
    title: "주식·금융 시장 흔들릴수록 자산가들은 도심 월세 나오는 빌딩 선호",
    cardTitle: "금융시장 출렁일수록 도심 임대수익형 빌딩으로 모이는 시중 자금",
    cardBrief: "주가 변동과 달리 도심 실물 건물은 물가를 따라가며 매달 꾸준한 월세 수입을 기대할 수 있습니다.",
    summary:
      "주식이나 채권 시장의 등락이 커지면서 자산가들이 서울 도심 중소형 빌딩에 다시 관심을 두고 있습니다. 실물 자산은 인플레이션을 방어하며 안정적인 현금 흐름을 지켜 줍니다.",
    source: "매경 이코노미·금융",
    url: "https://www.mk.co.kr/news/economy/",
    sentiment: "bullish",
    importance_score: 8,
    topic: "economy",
    channel: "economy_finance",
  },
  {
    id: "curated-eco-3",
    title: "은행 한도 부족할 때 담보신탁·대출 갈아타기로 빌딩 매수 자금 마련",
    cardTitle: "대출 갈아타기와 담보신탁, 빌딩 매수 자금 마련 길 넓어져",
    cardBrief: "내 자금 사정에 맞춰 무리 없는 대출 비중을 정해 두면 이자 부담을 줄이고 매수 협상도 유리해집니다.",
    summary:
      "단순 담보대출 한도를 보완하기 위해 신탁 활용이나 기존 대출 갈아타기 상담이 늘고 있습니다. 내 현금 여력에 맞는 안전한 대출 비율을 먼저 잡아 두시는 것이 중요합니다.",
    source: "서울경제 금융",
    url: "https://www.sedaily.com/NewsList/GC01",
    sentiment: "neutral",
    importance_score: 7,
    topic: "finance",
    channel: "economy_finance",
  },

  // ── ⚖️ 절세·상속·자산관리 ──
  {
    id: "curated-tax-1",
    title: "꼬마빌딩 자녀 증여·상속 시 국세청 감정평가 확대에 따른 사전 점검 필수",
    cardTitle: "빌딩 자녀 증여·상속 전, 감정평가 먼저 꼭 따져봐야 할 때",
    cardBrief: "실거래 시세 기준으로 세금을 매기는 경우가 늘어 대출을 함께 넘기는 증여 방식과 비교해야 합니다.",
    summary:
      "상가·빌딩 상속이나 증여 시 국세청이 시가 기준으로 감정평가해 세금을 매기는 사례가 늘었습니다. 보증금과 대출을 함께 넘기는 방식과 매각 후 증여 중 유리한 쪽을 먼저 비교해 보세요.",
    source: "한경 자산관리·세무",
    url: "https://www.hankyung.com/economy",
    sentiment: "neutral",
    importance_score: 9,
    topic: "tax",
    channel: "tax_wealth",
  },
  {
    id: "curated-tax-2",
    title: "개인 명의 vs 가족법인 명의 빌딩 매수, 세금 부담 차이 꼼꼼히 따져봐야",
    cardTitle: "내 이름 vs 가족법인 빌딩 매수, 어떤 쪽 세금이 더 유리할까",
    cardBrief: "보유 중 월세 소득세와 나중에 팔 때 세금, 자녀 승계까지 전체 세금 차이를 먼저 계산해야 합니다.",
    summary:
      "월세 소득이 높거나 자녀에게 천천히 물려주려는 분들이 가족법인으로 빌딩을 사는 방법을 검토합니다. 지역에 따라 취득세 중과 예외 여부가 다르므로 계약 전 세무사 확인이 좋습니다.",
    source: "매경 세무·PB 칼럼",
    url: "https://www.mk.co.kr/news/economy/",
    sentiment: "neutral",
    importance_score: 8,
    topic: "wealth",
    channel: "tax_wealth",
  },
  {
    id: "curated-tax-3",
    title: "상가·주택 함께 있는 겸용주택 빌딩, 용도변경 전 양도세 기준 확인 중요",
    cardTitle: "상가·주택 겸용 빌딩, 고치거나 팔 때 양도세 먼저 살핀다",
    cardBrief: "서류상 용도와 실제 쓰는 모습이 다르면 세금이 크게 달라지니 옛 공사비 영수증도 꼭 챙겨야 합니다.",
    summary:
      "상가와 주택이 섞인 건물은 등기부상 용도와 실제 사용 현황에 따라 양도소득세가 달라집니다. 예전에 건물 고치며 쓴 세금계산서를 잘 모아 두셔야 나중에 양도세를 아낄 수 있습니다.",
    source: "국세·자산관리 브리핑",
    url: "https://www.sedaily.com/NewsList/GB01",
    sentiment: "neutral",
    importance_score: 8,
    topic: "inheritance",
    channel: "tax_wealth",
  },

  // ── 🎨 문화·예술·라이프 ──
  {
    id: "curated-cul-1",
    title: "도심 빌딩 로비에 미술품 전시, 건물 품격 높이고 세금 혜택도 챙겨",
    cardTitle: "빌딩 로비에 미술품 전시하면 건물 품격과 절세 모두 챙긴다",
    cardBrief: "출입구 로비를 갤러리처럼 깔끔하게 꾸미면 우량 세입자 선호도가 높아지고 비용 처리 혜택도 큽니다.",
    summary:
      "도심 빌딩 로비에 미술 작품을 전시해 건물 품격을 높이는 건물주가 늘고 있습니다. 방문객 인상이 좋아질 뿐 아니라 법인·사업자 비용 처리 혜택까지 함께 챙길 수 있습니다.",
    source: "한경 아르떼(Arte)·문화",
    url: "https://www.hankyung.com/life",
    sentiment: "bullish",
    importance_score: 8,
    topic: "art",
    channel: "culture_lifestyle",
  },
  {
    id: "curated-cul-2",
    title: "붉은 벽돌과 햇볕 드는 마당, 오래된 골목 건물을 명소로 바꾸는 외관 수리",
    cardTitle: "벽돌 외관과 마당 손본 오래된 건물, 골목 상권 내 임대 문의 늘어",
    cardBrief: "큰 신축 비용을 들이지 않고 외관과 1층 출입구만 감각적으로 고쳐도 월세 수준이 눈에 띄게 올라갑니다.",
    summary:
      "낡은 외벽을 붉은 벽돌과 큰 창으로 손보고 채광을 살린 골목 건물이 큰 인기를 끌고 있습니다. 큰돈 들여 새로 짓지 않고 외관만 잘 다듬어도 이면도로 건물 임대료가 올라갑니다.",
    source: "문화·건축 디자인 저널",
    url: "https://www.mk.co.kr/news/culture/",
    sentiment: "bullish",
    importance_score: 8,
    topic: "architecture",
    channel: "culture_lifestyle",
  },
  {
    id: "curated-cul-3",
    title: "여유 있는 어르신 자산가의 건강한 일상, 정기 건강관리·클래식 공연·미식 인기",
    cardTitle: "여유 있는 건물주 자산가, 건강관리·공연·미식 여가 관심 높아져",
    cardBrief: "건물 임대 관리는 번거롭지 않게 맡기고 건강한 일상과 문화생활을 누리려는 자산가가 늘고 있습니다.",
    summary:
      "활동적인 시니어 자산가들 사이에서 정기 건강검진과 클래식 공연, 계절 미식 기행에 대한 관심이 높습니다. 번거로운 관리 부담이 적은 안정 임차 건물이 여가 시간을 지켜 줍니다.",
    source: "서경 라이프·웰니스",
    url: "https://www.sedaily.com/NewsList/GH01",
    sentiment: "neutral",
    importance_score: 7,
    topic: "lifestyle",
    channel: "culture_lifestyle",
  },

  // ── ☕ 상권·트렌드·교양 ──
  {
    id: "curated-trd-1",
    title: "성수·한남·청담 골목 상권, 유명 브랜드 체험 매장이 단독 건물 통째로 빌려",
    cardTitle: "성수·한남 골목 상권, 유명 브랜드가 건물 통째로 빌리는 흐름",
    cardBrief: "천장이 높고 바깥에서 잘 보이는 1~2층 상가 건물은 행사 대관과 장기 임대 수요가 꾸준히 높습니다.",
    summary:
      "유명 패션·화장품 브랜드들이 골목 상권 단독 건물을 통째로 빌려 체험 매장으로 꾸미고 있습니다. 천장이 높고 전면 노출이 좋은 1~2층 건물은 안정적인 고수익 임대가 유리합니다.",
    source: "매경 유통·상권 트렌드",
    url: "https://www.mk.co.kr/news/business/",
    sentiment: "bullish",
    importance_score: 8,
    topic: "commercial_trend",
    channel: "commercial_trend",
  },
  {
    id: "curated-trd-2",
    title: "건물주가 가장 반기는 불황 없는 세입자, 병의원·치과와 대형 베이커리 카페",
    cardTitle: "경기 덜 타는 최고 인기 세입자, 동네 병의원과 대형 카페",
    cardBrief: "건강 관리 수요로 역세권 건물의 병원·약국 임차는 한 번 들어오면 오래 남아 월세가 밀리지 않습니다.",
    summary:
      "고령화와 건강 관심 증가로 역세권 빌딩에 피부과·치과·약국이 오래 자리 잡는 경우가 많습니다. 근린생활시설 용도와 넓은 엘리베이터가 갖춰진 건물의 가치가 특히 높습니다.",
    source: "한경 상권·리테일 분석",
    url: "https://www.hankyung.com/economy",
    sentiment: "bullish",
    importance_score: 8,
    topic: "retail",
    channel: "commercial_trend",
  },
  {
    id: "curated-trd-3",
    title: "모바일로 실거래가와 월세 수지를 한눈에 보는 똑똑한 빌딩 관리 시대",
    cardTitle: "복잡한 건물 관리, 이제 휴대폰으로 시세와 월세 바로 확인",
    cardBrief: "어려운 서류를 일일이 뒤지지 않아도 모바일로 주변 거래 시세와 내 건물 수익을 바로 살필 수 있습니다.",
    summary:
      "주변 실거래 시세와 월세 수지 계산을 모바일 화면으로 바로 받아보는 서비스가 자리 잡고 있습니다. 정기 소식지로 내 빌딩의 적정 시세와 주변 흐름을 편하게 챙기실 수 있습니다.",
    source: "테크·비즈니스 인사이트",
    url: "https://www.sedaily.com/NewsList/GD01",
    sentiment: "neutral",
    importance_score: 7,
    topic: "tech",
    channel: "commercial_trend",
  },

  // ── 보수·신중(bearish) 모드 대응 5대 채널 리스크·점검 큐레이션 ──
  {
    id: "curated-re-bear-1",
    title: "서울 상권 입지별 공실 양극화 뚜렷, 이면도로 노후 상가는 보수적 점검 필요",
    cardTitle: "상권별 공실 양극화 심화, 이면도로 노후 건물은 신중 점검",
    cardBrief: "역에서 멀거나 주차가 불편한 노후 상가는 세입자 구하기가 까다로워져 가격과 월세 눈높이를 낮춰 잡아야 합니다.",
    summary:
      "핵심 역세권과 달리 이면도로 노후 근생 건물은 공실 기간이 길어지며 입지별 양극화가 뚜렷해지고 있습니다. 매수나 보유 시 공실 버팀목과 적정 호가를 냉정하게 재점검하셔야 합니다.",
    source: "서울경제 부동산",
    url: "https://www.sedaily.com/NewsList/GB01",
    sentiment: "bearish",
    importance_score: 7,
    topic: "vacancy",
    channel: "real_estate",
  },
  {
    id: "curated-eco-bear-1",
    title: "연 4%대 빌딩 담보대출 이자 부담 여전, 낮은 월세 수익률 매물은 역마진 주의",
    cardTitle: "여전한 대출 이자 부담, 월세 수익 낮은 빌딩은 역마진 경계",
    cardBrief: "단순 연 월세 수익률이 은행 대출 이자보다 낮으면 매달 현금을 보태야 하므로 보수적인 수지 계산이 필수입니다.",
    summary:
      "시중은행 담보대출 금리가 여전히 연 4% 안팎에 머물면서 임대수익률이 낮은 건물은 이자 부담이 큽니다. 무리한 대출 매수보다 공실 시에도 이자를 감당할 수 있는 안전 매물만 골라야 합니다.",
    source: "한국경제 금융·거시",
    url: "https://www.hankyung.com/economy",
    sentiment: "bearish",
    importance_score: 7,
    topic: "rate",
    channel: "economy_finance",
  },
  {
    id: "curated-tax-bear-1",
    title: "국세청 꼬마빌딩 시가 감정평가 대상 확대, 예상 밖 세금 부담 경계해야",
    cardTitle: "국세청 빌딩 감정평가 과세 강화, 예상 밖 세금 부담 주의",
    cardBrief: "기준시가만 믿고 증여나 상속을 진행했다가 감정가 기준으로 큰 세금이 나올 수 있어 사전 세무 점검이 시급합니다.",
    summary:
      "중소형 빌딩 상속·증여 시 국세청의 직접 감정평가 사례가 늘어나며 세금 부담이 예상보다 커지고 있습니다. 거래나 증여 전 시가 기준 세액을 보수적으로 먼저 계산해 두셔야 안전합니다.",
    source: "매경 세무·PB 칼럼",
    url: "https://www.mk.co.kr/news/economy/",
    sentiment: "bearish",
    importance_score: 7,
    topic: "tax",
    channel: "tax_wealth",
  },
  {
    id: "curated-cul-bear-1",
    title: "건축 자재비·인건비 상승 지속, 무리한 철거 신축보다 실속 외관 수리가 안전",
    cardTitle: "높아진 건축 공사비 부담, 무리한 신축보다 실속 수리가 유리",
    cardBrief: "공사비와 공사 기간 이자 부담이 크게 늘어 섣부른 철거 신축보다는 기존 골조를 살린 수리가 훨씬 안전합니다.",
    summary:
      "건축 자재비와 인건비가 높은 수준을 유지하면서 중소형 신축 사업의 수지 맞추기가 까다로워졌습니다. 신축 부지 매입 시 공사비 여유 자금을 보수적으로 잡거나 리모델링 대안을 우선 검토하세요.",
    source: "문화·건축 디자인 저널",
    url: "https://www.mk.co.kr/news/culture/",
    sentiment: "bearish",
    importance_score: 6,
    topic: "architecture",
    channel: "culture_lifestyle",
  },
  {
    id: "curated-trd-bear-1",
    title: "반짝 유행 업종 빠진 상가 공실 장기화 우려, 생활 밀착 세입자 구성이 방어력 좌우",
    cardTitle: "유행 타는 업종 공실 위험, 경기 덜 타는 생활 업종인지 점검",
    cardBrief: "단기 유행 매장만 보고 높은 값에 매수하면 세입자 이탈 시 월세 공백이 길어지므로 장기 계약 여부를 꼭 확인합니다.",
    summary:
      "유행 주기가 짧은 식음료·팝업 위주 상가에서 세입자 교체기 공실 위험이 커지고 있습니다. 당장 높아 보이는 월세보다 병원·약국·사무실 등 오래 머무는 업종 비중을 보수적으로 따져보셔야 합니다.",
    source: "한경 상권·리테일 분석",
    url: "https://www.hankyung.com/economy",
    sentiment: "bearish",
    importance_score: 7,
    topic: "retail",
    channel: "commercial_trend",
  },
] as const;

export const CURATED_CHANNEL_POOL: readonly CuratedChannelNewsItem[] = RAW_CURATED_CHANNEL_POOL.map(
  (item) => ({ ...item, isCuratedFallback: true }),
);

const TOPIC_TO_CHANNEL: Readonly<Record<string, SpecificNewsChannelId>> = {
  // 부동산·빌딩
  transaction: "real_estate",
  market_trend: "real_estate",
  rental: "real_estate",
  development: "real_estate",
  regulation: "real_estate",
  policy: "real_estate",
  auction: "real_estate",
  deal: "real_estate",
  rent: "real_estate",
  vacancy: "real_estate",
  price: "real_estate",
  supply: "real_estate",
  redevelopment: "real_estate",
  office: "real_estate",
  logistics: "real_estate",
  hotel: "real_estate",
  land: "real_estate",
  // 경제·금리·금융
  finance: "economy_finance",
  economy: "economy_finance",
  macro: "economy_finance",
  rate: "economy_finance",
  rates: "economy_finance",
  interest_rate: "economy_finance",
  loan: "economy_finance",
  investment: "economy_finance",
  // 절세·상속·자산관리
  tax: "tax_wealth",
  inheritance: "tax_wealth",
  wealth: "tax_wealth",
  gift_tax: "tax_wealth",
  legal: "tax_wealth",
  // 문화·예술·라이프
  culture: "culture_lifestyle",
  lifestyle: "culture_lifestyle",
  art: "culture_lifestyle",
  architecture: "culture_lifestyle",
  wellness: "culture_lifestyle",
  golf: "culture_lifestyle",
  // 상권·트렌드·교양
  commercial_trend: "commercial_trend",
  retail: "commercial_trend",
  fnb: "commercial_trend",
  brand: "commercial_trend",
  tech: "commercial_trend",
};

const CULTURE_RE = /미술|전시|갤러리(?!아)|박물관|경매.*작품|아트|아르떼|건축\s*디자인|클래식|공연|오페라|콘서트|와인|미식|골프|웰니스|건강|여행|인문|라이프/;
const TAX_RE = /세무|절세|상속|증여|양도세|양도소득|종부세|종합부동산세|취득세|건강보험료|건보료|가업승계|가족법인|감정평가.*과세|부담부증여|세법/;
const COMMERCIAL_RE = /상권|팝업|플래그십|핫플레이스|리테일|F&B|프랜차이즈|카페|베이커리|병의원|메디컬\s*임차|성수동.*브랜드|한남동.*브랜드|유통|프롭테크/;
const ECONOMY_RE = /기준금리|한국은행|금통위|연준|Fed|환율|채권|국채|물가|인플레이션|GDP|거시경제|담보대출\s*금리|금융시장|자산배분/;
const MACRO_RATE_EXCLUSIVE_RE = /기준금리|한국은행|금통위|연준|Fed|FOMC|국고채|회사채/;
const REAL_ESTATE_ASSET_RE =
  /데이터센터|캡레이트|cap\s*rate|순운영수익|연\s*순수익|물류센터|상업용\s*부동산|오피스\s*(?:빌딩|공실|임대|거래|투자)|지식산업센터|통건물|꼬마빌딩|근린생활/i;

/**
 * 원문 URL 호스트명으로부터 실제 언론사·발행기관명을 복원한다.
 */
export function inferPublisherFromUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  try {
    const host = new URL(rawUrl.trim()).hostname.toLowerCase();
    if (host.includes("hankyung.com")) return "한국경제";
    if (host.includes("mk.co.kr") && host.includes("mbn")) return "매일경제TV";
    if (host.includes("mk.co.kr")) return "매일경제";
    if (host.includes("mbn.co.kr")) return "매일경제TV";
    if (host.includes("sedaily.com")) return "서울경제";
    if (host.includes("chosun.com")) return "조선비즈";
    if (host.includes("joongang.co.kr")) return "중앙일보";
    if (host.includes("joongangenews.com")) return "중앙이코노미뉴스";
    if (host.includes("donga.com")) return "동아일보";
    if (host.includes("yna.co.kr") || host.includes("yonhapnews")) return "연합뉴스";
    if (host.includes("heraldcorp.com")) return "헤럴드경제";
    if (host.includes("mt.co.kr")) return "머니투데이";
    if (host.includes("edaily.co.kr")) return "이데일리";
    if (host.includes("fnnews.com")) return "파이낸셜뉴스";
    if (host.includes("asiae.co.kr")) return "아시아경제";
    if (host.includes("asiatoday.co.kr")) return "아시아투데이";
    if (host.includes("newdaily.co.kr")) return "뉴데일리";
    if (host.includes("thedailyeconomy.kr")) return "더데일리이코노미";
    if (host.includes("bizwatch.co.kr")) return "비즈워치";
    if (host.includes("newspim.com")) return "뉴스핌";
    if (host.includes("dt.co.kr")) return "디지털타임스";
    if (host.includes("newsway.co.kr")) return "뉴스웨이";
    if (host.includes("m-i.kr")) return "매일일보";
    if (host.includes("finomy.com")) return "현대경제신문";
    if (host.includes("todayeconomic.com")) return "투데이이코노믹";
    if (host.includes("raonnews.com")) return "라온뉴스";
    if (host.includes("newsis.com")) return "뉴시스";
    if (host.includes("news1.kr")) return "뉴스1";
    if (host.includes("joseilbo.com")) return "조세일보";
    if (host.includes("sejungilbo.com")) return "세정일보";
    if (host.includes("moneys.co.kr")) return "머니S";
    if (host.includes("etoday.co.kr")) return "이투데이";
    if (host.includes("ajunews.com")) return "아주경제";
    if (host.includes("viva100.com")) return "브릿지경제";
    if (host.includes("hankookilbo.com")) return "한국일보";
    if (host.includes("hani.co.kr")) return "한겨레";
    if (host.includes("khan.co.kr")) return "경향신문";
    if (host.includes("kmib.co.kr")) return "국민일보";
    if (host.includes("segye.com")) return "세계일보";
    if (host.includes("munhwa.com")) return "문화일보";
    if (host.includes("seoul.co.kr")) return "서울신문";
    if (host.includes("einfomax.co.kr")) return "연합인포맥스";
    if (host.includes("dnews.co.kr") || host.includes("cnews.co.kr")) return "대한경제";
    if (host.includes("dealsite.co.kr")) return "딜사이트";
    if (host.includes("dealsitetv.com")) return "딜사이트경제TV";
    if (host.includes("thebell.co.kr")) return "더벨";
    if (host.includes("investchosun.com")) return "인베스트조선";
    if (host.includes("dailian.co.kr")) return "데일리안";
    if (host.includes("ebn.co.kr")) return "EBN";
    if (host.includes("hansbiz.co.kr")) return "한스경제";
    if (host.includes("businesskorea.co.kr")) return "비즈니스코리아";
    if (host.includes("kukinews.com")) return "쿠키뉴스";
    if (host.includes("nocutnews.co.kr")) return "노컷뉴스";
    if (host.includes("financialpost.co.kr")) return "파이낸셜포스트";
    if (host.includes("straightnews.co.kr")) return "스트레이트뉴스";
    if (host.includes("dailypop.kr")) return "데일리팝";
    if (host.includes("pinpointnews.co.kr")) return "핀포인트뉴스";
    if (host.includes("polinews.co.kr")) return "폴리뉴스";
    if (host.includes("cbci.co.kr")) return "CBC뉴스";
    if (host.includes("pointdaily.co.kr")) return "포인트데일리";
    if (host.includes("pointe.co.kr")) return "포인트경제";
    if (host.includes("sateconomy.co.kr")) return "토요경제";
    if (host.includes("industrynews.co.kr")) return "인더스트리뉴스";
    if (host.includes("etnews.com")) return "전자신문";
    if (host.includes("bloter.net")) return "블로터";
    if (host.includes("ceoscoredaily.com")) return "CEO스코어데일리";
    if (host.includes("ziksir.com")) return "직썰";
    if (host.includes("daejonilbo.com")) return "대전일보";
    if (host.includes("busan.com")) return "부산일보";
    if (host.includes("kwangju.co.kr")) return "광주일보";
    if (host.includes("sbs.co.kr")) return "SBS Biz";
    if (host.includes("kbs.co.kr")) return "KBS";
    if (host.includes("mbc.co.kr")) return "MBC";
    if (host.includes("ytn.co.kr")) return "YTN";
    if (host.includes("cbre.com") || host.includes("cbre.co.kr")) return "CBRE 코리아";
    if (host.includes("cushmanwakefield.com")) return "Cushman & Wakefield";
    if (host.includes("jll.co.kr") || host.includes("jll.com")) return "JLL 코리아";
    if (host.includes("savills.co.kr") || host.includes("savills.com")) return "세빌스코리아";
    if (host.includes("rsquare.co.kr")) return "알스퀘어";
    if (host.includes("bdsplanet.com")) return "부동산플래닛";
    if (host.includes("korea.kr")) return "대한민국 정책브리핑";
    if (host.includes("seoul.go.kr")) return "서울시";
    if (host.includes("molit.go.kr")) return "국토교통부";
    if (host.includes("moef.go.kr")) return "기획재정부";
    if (host.includes("fsc.go.kr")) return "금융위원회";
    if (host.includes("bok.or.kr")) return "한국은행";
    if (host.includes("nts.go.kr")) return "국세청";
    if (host.includes("reb.or.kr")) return "한국부동산원";
    if (host.includes("nabo.go.kr")) return "국회예산정책처";
    if (host.includes("scourt.go.kr")) return "대법원";
    if (host.includes("naver.com")) {
      const oidMatch = rawUrl.match(/\/(?:mnews\/)?article\/(\d{3})\//);
      if (oidMatch) {
        const oidMap: Record<string, string> = {
          "001": "연합뉴스",
          "003": "뉴시스",
          "005": "국민일보",
          "008": "머니투데이",
          "009": "매일경제",
          "011": "서울경제",
          "014": "파이낸셜뉴스",
          "015": "한국경제",
          "016": "헤럴드경제",
          "018": "이데일리",
          "020": "동아일보",
          "021": "문화일보",
          "022": "세계일보",
          "023": "조선일보",
          "025": "중앙일보",
          "028": "한겨레",
          "029": "디지털타임스",
          "030": "전자신문",
          "031": "아이뉴스24",
          "032": "경향신문",
          "119": "데일리안",
          "123": "조세일보",
          "215": "한국경제TV",
          "243": "이코노미스트",
          "277": "아시아경제",
          "366": "조선비즈",
          "374": "SBS Biz",
          "417": "머니S",
          "421": "뉴스1",
          "469": "한국일보",
          "648": "비즈워치",
        };
        if (oidMap[oidMatch[1]]) return oidMap[oidMatch[1]];
      }
    }
  } catch {
    // ignore malformed URL
  }
  return "";
}

/**
 * URL 호스트 추론이 실패한 경우 본문/요약의 바이라인·자료 표기에서 실제 출처를 복원한다.
 */
export function inferPublisherFromTextByline(text?: string | null): string {
  const hay = String(text ?? "").trim();
  if (!hay) return "";
  if (/매일경제TV/.test(hay)) return "매일경제TV";
  if (/한국경제TV/.test(hay)) return "한국경제TV";
  if (/SBS\s*Biz/i.test(hay)) return "SBS Biz";
  if (/\(자료=한국은행\s*ECOS/.test(hay)) return "한국은행 ECOS";
  if (/\(자료=한국부동산원/.test(hay)) return "한국부동산원";
  if (/^\[?(?:도쿄|서울|뉴욕|세종)?=?연합뉴스\]?|\(서울=연합뉴스\)/.test(hay)) return "연합뉴스";
  if (/^\[?뉴시스\]?|\(서울=뉴시스\)/.test(hay)) return "뉴시스";
  if (/^\[?뉴스1\]?|\(서울=뉴스1\)/.test(hay)) return "뉴스1";
  const bylinePatterns: ReadonlyArray<[RegExp, string]> = [
    [/한국경제/, "한국경제"],
    [/매일경제/, "매일경제"],
    [/서울경제/, "서울경제"],
    [/파이낸셜뉴스/, "파이낸셜뉴스"],
    [/아시아경제/, "아시아경제"],
    [/머니투데이/, "머니투데이"],
    [/이데일리/, "이데일리"],
    [/조선비즈/, "조선비즈"],
    [/헤럴드경제/, "헤럴드경제"],
    [/알스퀘어/, "알스퀘어"],
    [/CBRE/, "CBRE 코리아"],
    [/쿠시먼앤드웨이크필드/, "Cushman & Wakefield"],
    [/부동산플래닛/, "부동산플래닛"],
  ];
  for (const [re, label] of bylinePatterns) {
    if (re.test(hay)) return label;
  }
  return "";
}

/**
 * 개별 뉴스 아이템의 채널 분류 판별 (명시적 channel → 자산 키워드 우선 보정 → 키워드 정밀 매칭 → topic 매핑 → 기본 real_estate)
 */
export function resolveNewsChannel(item: {
  channel?: string | null;
  topic?: string | null;
  title?: string | null;
  summary?: string | null;
  source?: string | null;
}): SpecificNewsChannelId {
  const rawChannel = (item.channel ?? "").trim() as SpecificNewsChannelId;
  const rawTopic = (item.topic ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const text = `${item.title ?? ""} ${item.summary ?? ""} ${item.source ?? ""}`;

  // 대형 PF 금융 조달 기사는 상업용 금융(economy_finance)으로 분류하되, 오피스·통건물 거래대금('큰손들 뭉칫돈... 오피스 거래')은 real_estate를 유지한다
  if (
    /(?:본\s*PF|브릿지론|PF\s*(?:마무리|조달|대출))/i.test(item.title ?? "") ||
    (/큰손들?\s*뭉칫돈/i.test(item.title ?? "") && !REAL_ESTATE_ASSET_RE.test(item.title ?? ""))
  ) {
    return "economy_finance";
  }

  // 데이터센터·캡레이트·물류 등 상업용 부동산 자산 직접 분석 기사는 economy_finance 오분류를 방지한다
  if (
    (rawChannel === "economy_finance" || rawTopic === "finance" || rawTopic === "economy") &&
    REAL_ESTATE_ASSET_RE.test(text) &&
    !MACRO_RATE_EXCLUSIVE_RE.test(text)
  ) {
    return "real_estate";
  }

  // 한국은행·기준금리·통화정책 단독 기사가 tax_wealth 쿼리로 수집되더라도 economy_finance 로 정정한다
  if (
    rawChannel === "tax_wealth" &&
    MACRO_RATE_EXCLUSIVE_RE.test(text) &&
    !TAX_RE.test(text)
  ) {
    return "economy_finance";
  }

  // v7: 국제업무시설·오피스 개발·지구단위계획 기사가 commercial_trend로 오분류되지 않도록 real_estate로 보정한다
  if (
    rawChannel === "commercial_trend" &&
    /(?:국제업무시설|업무시설\s*(?:계획|건립|신축)|오피스\s*(?:개발|신축|재건축)|지구단위계획)/.test(item.title ?? "")
  ) {
    return "real_estate";
  }

  // R35: DB에 기본값 real_estate로 적재된 상권·리테일 소비 트렌드·세제 기사는 본래 채널(commercial_trend/tax_wealth)로 재정규화한다
  if (rawChannel === "real_estate") {
    const titleStr = item.title ?? "";
    const isOfficeOrBuildingDeal =
      /(?:오피스\s*(?:빌딩|거래|공실|매각|개발|투자|단가)|통건물|수정가결|조건부\s*가결|지구단위계획|복합단지|계열사\s*부동산|매입|매각|수수료|공제회|꼬마빌딩\s*가격)/.test(
        titleStr,
      );
    if (
      !isOfficeOrBuildingDeal &&
      /(?:상권|팝업|플래그십|리테일|외국인\s*(?:소비|매출|비중)|집객력|골목상권|일반상가|서촌\s*공실|명동\s*(?:저공실|관광|상권)|신촌·이대|강남·한남|강남\s*뷰티·한남)/.test(
        titleStr,
      )
    ) {
      return "commercial_trend";
    }
    if (/(?:종부세|종합부동산세|상속세|증여세|양도세|세제\s*개편|감정평가.*과세)/.test(titleStr)) {
      return "tax_wealth";
    }
  }

  if (
    rawChannel === "real_estate" ||
    rawChannel === "economy_finance" ||
    rawChannel === "tax_wealth" ||
    rawChannel === "culture_lifestyle" ||
    rawChannel === "commercial_trend"
  ) {
    return rawChannel;
  }

  // 텍스트에 명확한 비부동산(문화·세무·상권·거시경제) 시그널이 있으면 우선 분류
  if (CULTURE_RE.test(text)) return "culture_lifestyle";
  if (TAX_RE.test(text)) return "tax_wealth";
  if (REAL_ESTATE_ASSET_RE.test(text) && !MACRO_RATE_EXCLUSIVE_RE.test(text)) return "real_estate";
  if (COMMERCIAL_RE.test(text) && rawTopic !== "transaction") return "commercial_trend";

  if (rawTopic && TOPIC_TO_CHANNEL[rawTopic]) {
    // 단, market_trend 나 general 처럼 포괄적인 토픽인데 금리/거시경제 키워드가 강하면 economy_finance 로 분류
    if ((rawTopic === "market_trend" || rawTopic === "general") && ECONOMY_RE.test(text)) {
      return "economy_finance";
    }
    return TOPIC_TO_CHANNEL[rawTopic];
  }

  if (ECONOMY_RE.test(text)) return "economy_finance";
  return "real_estate";
}

export function getChannelMeta(channelId: string | null | undefined): NewsChannelMeta {
  const key = (channelId ?? "real_estate") as NewsChannelId;
  return NEWS_CHANNEL_MAP[key] ?? NEWS_CHANNEL_MAP.real_estate;
}

/**
 * 기존 후보 목록(DB + 저장 스냅샷)에 5대 채널 기본 큐레이션 풀을 병합하여
 * 어느 채널 탭을 눌러도 최소 3건 이상의 고품질 최신/엄선 기사가 노출되도록 보장한다.
 */
export function enrichNewsPoolWithChannels<
  T extends { id?: string; title: string } = CuratedChannelNewsItem
>(
  existingNews: readonly T[],
  includeCuratedFallback = false,
): Array<(T | CuratedChannelNewsItem) & { channel: SpecificNewsChannelId }> {
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const out: Array<(T | CuratedChannelNewsItem) & { channel: SpecificNewsChannelId }> = [];

  for (const item of existingNews) {
    const id = String(item.id ?? item.title ?? "").trim();
    const normTitle = String(item.title ?? "").replace(/^\[.*?\]\s*/, "").trim();
    if (!id || !normTitle) continue;
    if (!isCreRelevantArticle(item as { title?: string; summary?: string; topic?: string })) continue;
    if (seenIds.has(id) || seenTitles.has(normTitle)) continue;
    if (out.some((existing) => areArticlesSameEvent(existing.title, normTitle))) continue;
    seenIds.add(id);
    seenTitles.add(normTitle);
    const channel = resolveNewsChannel(item as Record<string, unknown>);
    out.push({ ...item, channel });
  }

  if (includeCuratedFallback) {
    for (const curated of CURATED_CHANNEL_POOL) {
      const normTitle = curated.title.replace(/^\[.*?\]\s*/, "").trim();
      if (seenIds.has(curated.id) || seenTitles.has(normTitle)) continue;
      seenIds.add(curated.id);
      seenTitles.add(normTitle);
      out.push({ ...curated, channel: curated.channel });
    }
  }

  return out;
}

/**
 * 매수자 관심 황금배합 자동 선별
 * - maxCount === 6 (상세 모드 기본): 부동산 2 + 경제·금리 1 + 절세·상속 1 + 문화·라이프 1 + 상권·트렌드 1
 * - maxCount === 3 (간단 모드 기본): 부동산 1 + 경제/절세 1 + 문화/상권 1
 */
export function recommendBalancedNewsMix(
  items: readonly { id?: string; title: string; channel?: string | null; topic?: string | null; summary?: string | null; importance_score?: number }[],
  maxCount = 6,
): string[] {
  if (items.length === 0 || maxCount <= 0) return [];

  const buckets: Record<SpecificNewsChannelId, string[]> = {
    real_estate: [],
    economy_finance: [],
    tax_wealth: [],
    culture_lifestyle: [],
    commercial_trend: [],
  };

  const sorted = [...items].sort((a, b) => (b.importance_score ?? 5) - (a.importance_score ?? 5));
  for (const item of sorted) {
    const id = String(item.id ?? item.title ?? "").trim();
    if (!id) continue;
    const ch = resolveNewsChannel(item);
    buckets[ch].push(id);
  }

  const picked: string[] = [];
  const pickedSet = new Set<string>();
  const tryPick = (ch: SpecificNewsChannelId) => {
    const list = buckets[ch];
    while (list.length > 0) {
      const next = list.shift()!;
      if (!pickedSet.has(next)) {
        pickedSet.add(next);
        picked.push(next);
        return true;
      }
    }
    return false;
  };

  const targetOrder: SpecificNewsChannelId[] =
    maxCount <= 3
      ? ["real_estate", "economy_finance", "culture_lifestyle", "tax_wealth", "commercial_trend"]
      : [
          "real_estate",
          "economy_finance",
          "tax_wealth",
          "culture_lifestyle",
          "commercial_trend",
          "real_estate",
        ];

  for (const ch of targetOrder) {
    if (picked.length >= maxCount) break;
    tryPick(ch);
  }

  // 아직 부족하면 중요도 순으로 나머지 채움
  for (const item of sorted) {
    if (picked.length >= maxCount) break;
    const id = String(item.id ?? item.title ?? "").trim();
    if (id && !pickedSet.has(id)) {
      pickedSet.add(id);
      picked.push(id);
    }
  }

  return picked;
}
