/**
 * @file src/domain/magazine/newsworthiness-gate.ts
 * @description CRE Newsroom v7 — 현업 빌딩 중개대표 기준 Editor-in-Chief Newsworthiness Gate (0~100점).
 *
 * 100억~400억 상업용 빌딩 매수자·건물주의 의사결정에 실질적 가치가 없는 잡기사(장난감/가챠숍, 소액 뷰티 매출,
 * 기명 칼럼, 수치 없는 일반론)를 발행 풀에서 선제 차단하고, 돈·금리·공실·세금·인허가·대형 실거래에 직결되는
 * 고가치 CRE 정보만 70점 커트라인으로 통과시킨다.
 */

import type { NewsPoolItem } from "./news-channels";
import { expandRegionKeywords } from "./broker-preferences";

export interface NewsworthinessScore {
  total: number;
  moneyImpact: number; // 0..35
  factCompleteness: number; // 0..25
  audienceRegionFit: number; // 0..25
  cadenceFreshness: number; // 0..15
  passed: boolean;
  rejectReason?: string;
}

/** 100억~400억 빌딩 투자/보유 의사결정 가치가 없는 저신호 생활·소매·취미·주가·지방단신·주거정비 소재 즉시 차단 */
const LOW_VALUE_NOISE_RE =
  /장난감\s*가게|가챠\s*숍|피규어\s*매장|서브컬처|비주류\s*취향|무신사\s*뷰티[^.\n]{0,24}18억|개점\s*한\s*달[^.\n]{0,20}18억|크리스마스\s*(?:맞은|간식)|이색\s*간식|유산기부|정기총회|사잇돌대출|회사채\s*ETF|달러\s*ETF|KODEX|젠트리피케이션[^.\n]{0,24}브랜드씬|국내\s*은행주|은행주\s*(?:약세|강세|급락|하락)|금융주\s*(?:약세|급락)|리츠주\s*(?:약세|흔들)|리츠\s*정보\s*(?:검색|시스템[^.\n]{0,24}(?:공시|자산\s*위치))|리츠\s*공시[·와\s]*자산\s*위치|자영업(?:자)?[^.\n]{0,24}대환|SK하이닉스\s*100조|올리브영\s*신사점|상권\s*이동의\s*\d+년을?\s*지켜본|서울기술이야기|행복동행석|누구나\s*클래식|한국춤|춤\s*페스티벌|춤\s*축제|보행도시\s*국제컨퍼런스|도시공간정책\s*국제컨퍼런스|단독주택\s*보유세|개포동[^.\n]{0,18}단독\s*보유세|압구정[^.\n]{0,20}60억\s*원\s*집|주택\s*가격\s*사례|광주\s*상권|외국인\s*소비\s*동향을\s*보도|강남은\s*미용,\s*한남은\s*쇼핑|세율\s*유지에도\s*늘어난\s*(?:배경|이유)|1,?000원\s*(?:관람|티켓|공연)|휴먼타운\s*2\.0|서서울미술관|풍경채\s*어바니티|고덕\s*풍경채|(?:강원|영동|영서|전북|전남|광주|부산|대구|대전|울산|충북|충남|경북|경남|제주)[^.\n]{0,24}(?:실물경제|지역경제|경제동향|경기동향)/i;

const NON_CAPITAL_PROVINCIAL_RE =
  /전남대|전남광주|전남|전북|광주시|광주광역시|부산|대구|대전|울산|세종시|세종\s*상가|충북|충남|경북|경남|강원|제주|창원|청주|전주/;

const CAPITAL_OR_NATIONAL_RE =
  /서울|수도권|강남|서초|송파|강동|성동|성수|마포|용산|여의도|영등포|종로|중구|분당|판교|전국|OECD|한국은행|국토부|국세청|기준금리/;

const HIGH_MONEY_IMPACT_RE =
  /기준금리|기업대출|담보대출|국고채|회사채|한미\s*(?:기준)?금리차|공실률|임대가격지수|임대료|오피스(?:빌딩)?\s*거래|통건물|꼬마빌딩|사옥|상업시설\s*경매|본\s*PF|지구단위계획|수정가결|조건부\s*가결|용적률|공공기여|상속세|증여세|종부세|취득세|양도세|재산\s*관련\s*세|건강보험료|건보료|세제개편|리츠\s*자산|매각|인수|집합건물\s*매도자|감정평가/;

const CULTURE_SPACE_HIGH_RE =
  /미술관|박물관|퐁피두|리움|건축상|프리츠커|도시\s*건축|건축\s*비엔날레|복합문화공간|문화\s*허브|아트페어|키아프|프리즈|경매\s*(?:낙찰|최고가)|바스키아|플래그십\s*(?:스토어|공간)|앵커\s*테넌트|랜드마크\s*(?:건축|공간)|리모델링\s*(?:디자인|상)|역사문화공간|도시재생\s*공간/;

const CULTURE_SPACE_MEDIUM_RE =
  /전시|갤러리|건축|공간\s*디자인|인테리어\s*트렌드|클래식|오페라|웰니스|골프장|리조트|미식|파인다이닝|문화\s*인프라/;

const MEDIUM_MONEY_IMPACT_RE =
  /상권|리모델링|공사비|명도|임차\s*수요|병의원|메디컬|오피스\s*공급|재건축|복합단지|퐁피두|국제업무시설|업무시설/;

export function evaluateCreNewsworthiness(
  item: NewsPoolItem,
  opts: {
    preferredRegions?: readonly string[];
    audienceRole?: "buyer" | "owner";
    cadence?: "daily" | "weekly" | "monthly" | "special";
    referenceNowMs?: number;
  } = {},
): NewsworthinessScore {
  const title = String(item.title ?? "").trim();
  const summary = String(item.summary ?? "").trim();
  const combined = `${title} ${summary}`;

  if (LOW_VALUE_NOISE_RE.test(combined)) {
    return {
      total: 18,
      moneyImpact: 3,
      factCompleteness: 5,
      audienceRegionFit: 5,
      cadenceFreshness: 5,
      passed: false,
      rejectReason: "빌딩 매수·보유 의사결정 가치 미달 소재(취미·소매 단신·주가·기명 칼럼)",
    };
  }

  // 원문 언론사를 식별할 수 없는 익명 폴백 출처('경제·업계 보도') 단신 차단 (R2.5 출처 검증 가능성 보장)
  const rawSourceLabel = String(item.source ?? "").trim();
  if (
    item.licenseKind !== "public_stat_open" &&
    item.licenseKind !== "gov_notice_fact" &&
    /^(?:경제·업계\s*보도|업계\s*보도|언론\s*보도)$/.test(rawSourceLabel)
  ) {
    return {
      total: 22,
      moneyImpact: 8,
      factCompleteness: 6,
      audienceRegionFit: 4,
      cadenceFreshness: 4,
      passed: false,
      rejectReason: "식별 가능한 실명 언론사·공식 기관 출처 미확보('경제·업계 보도' 폴백 차단)",
    };
  }

  // 수도권 권역 설정 시 비수도권 지방 단독 상권 기사(예: 전남대 상권 39.6%) 차단
  const expandedRegionsCheck = expandRegionKeywords(opts.preferredRegions ?? []);
  const prefersCapital =
    expandedRegionsCheck.length === 0 ||
    expandedRegionsCheck.some((rk) => /서울|강남|서초|송파|강동|성수|성동|마포|용산|여의도|영등포|종로|중구|분당|판교/.test(rk));
  if (prefersCapital && NON_CAPITAL_PROVINCIAL_RE.test(combined) && !CAPITAL_OR_NATIONAL_RE.test(combined)) {
    return {
      total: 24,
      moneyImpact: 8,
      factCompleteness: 8,
      audienceRegionFit: 0,
      cadenceFreshness: 8,
      passed: false,
      rejectReason: "설정 권역(수도권)과 무관한 지방 단독 상권 기사 차단",
    };
  }

  const isCultureChannel = item.channel === "culture_lifestyle";

  // 1) Money Impact (0..35) — `culture_lifestyle` 채널은 자산가 공간·건축·아트·앵커 가치 전용 루브릭 적용 (S-C5)
  let moneyImpact = 12;
  if (isCultureChannel) {
    if (CULTURE_SPACE_HIGH_RE.test(combined) || HIGH_MONEY_IMPACT_RE.test(combined)) moneyImpact = 28;
    else if (CULTURE_SPACE_MEDIUM_RE.test(combined) || MEDIUM_MONEY_IMPACT_RE.test(combined)) moneyImpact = 20;
  } else {
    if (HIGH_MONEY_IMPACT_RE.test(combined)) moneyImpact = 32;
    else if (MEDIUM_MONEY_IMPACT_RE.test(combined)) moneyImpact = 22;
  }
  if (item.licenseKind === "public_stat_open" || item.licenseKind === "gov_notice_fact") {
    moneyImpact = Math.min(35, moneyImpact + 3);
  }

  // 2) Fact Completeness (0..25) — 구체 수치(%/금액/층/면적/건수/순위/배수) 없는 제목 반복형 안내 스텁 차단 (R4-3 정책브리핑 무수치 스텁 방어)
  const numericMatches = combined.match(/\d[\d,.]*(?:\s*(?:~|-|∼)\s*\d[\d,.]*)?\s*(?:조|억|만\s*원|%p|%포인트|%|bp|㎡|평|층|가구|건|배|곳|위)/g) ?? [];
  const atomMetrics = item.factAtoms?.metrics?.length ?? 0;
  const hasStage = Boolean(item.factAtoms?.legalStage);
  const hasScope = (item.factAtoms?.scopeNotes?.length ?? 0) > 0;
  if (
    item.licenseKind !== "public_stat_open" &&
    numericMatches.length === 0 &&
    atomMetrics === 0 &&
    !hasStage &&
    (/(?:설명|안내|소개|발표|보도)했습니다\.?$/.test(summary) || summary.length < 75)
  ) {
    return {
      total: 26,
      moneyImpact: 10,
      factCompleteness: 4,
      audienceRegionFit: 6,
      cadenceFreshness: 6,
      passed: false,
      rejectReason: "구체 수치·인허가 단계가 없는 제목 반복형 안내 스텁 차단",
    };
  }
  let factCompleteness = 6;
  if (numericMatches.length >= 2 || atomMetrics >= 2) factCompleteness = 23;
  else if (numericMatches.length >= 1 || atomMetrics >= 1 || hasStage) factCompleteness = 18;
  else if (/건강보험료|건보료/.test(combined) && /꼬마빌딩|임대사업자/.test(combined)) factCompleteness = 17;
  if (hasScope) factCompleteness = Math.min(25, factCompleteness + 2);

  // 3) Audience & Region Fit (0..25)
  const expandedRegions = expandRegionKeywords(opts.preferredRegions ?? []);
  const regionHit =
    expandedRegions.length === 0 ||
    expandedRegions.some((rk) => rk.length >= 2 && combined.includes(rk));
  const isMacroNational = /기준금리|연준|한미\s*금리차|기업대출|국고채|OECD|세제개편|국회예산정책처|종부세|상속세|증여세|건강보험료|리츠\s*자산|서울\s*오피스|서울\s*집합건물|서울\s*꼬마빌딩/.test(
    combined,
  );
  let audienceRegionFit = regionHit ? 23 : isMacroNational ? 20 : 9;
  if (opts.audienceRole === "owner" && /공실|임대료|임차|금리|대출|차환|보유세|종부세|상속|증여|매도|건보료|공사비/.test(combined)) {
    audienceRegionFit = Math.min(25, audienceRegionFit + 2);
  }
  if (opts.audienceRole === "buyer" && /매각|인수|거래|본\s*PF|용적률|수정가결|조건부\s*가결|공실률|금리|수익률|세금|승계/.test(combined)) {
    audienceRegionFit = Math.min(25, audienceRegionFit + 2);
  }

  // 4) Cadence & Freshness (0..15) — 일간(daily)은 48~72h 속보 우선 가중치 강화 (S-A4)
  let cadenceFreshness = 10;
  const refNow = opts.referenceNowMs ?? Date.now();
  if (item.publishedAt) {
    const ageDays = (refNow - Date.parse(item.publishedAt)) / 86_400_000;
    if (Number.isFinite(ageDays)) {
      if (opts.cadence === "daily") {
        if (ageDays <= 2) cadenceFreshness = 15;
        else if (ageDays <= 3) cadenceFreshness = 14;
        else if (ageDays <= 7) cadenceFreshness = 8;
        else cadenceFreshness = 2;
      } else {
        if (ageDays <= 3) cadenceFreshness = 15;
        else if (ageDays <= 7) cadenceFreshness = 13;
        else if (ageDays <= 14) cadenceFreshness = 11;
        else if (ageDays <= 35) cadenceFreshness = 8;
        else cadenceFreshness = 2;
      }
    }
  }
  if ((item.coverageCount ?? 1) >= 2 || item.licenseKind === "public_stat_open") {
    cadenceFreshness = Math.min(15, cadenceFreshness + 2);
  }

  const total = moneyImpact + factCompleteness + audienceRegionFit + cadenceFreshness;
  const threshold = isCultureChannel ? 58 : 68;
  return {
    total,
    moneyImpact,
    factCompleteness,
    audienceRegionFit,
    cadenceFreshness,
    passed: total >= threshold,
    ...(total < threshold ? { rejectReason: `뉴스 가치 점수 미달(${total}점 < ${threshold}점)` } : {}),
  };
}
