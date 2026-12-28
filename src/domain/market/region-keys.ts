/**
 * @file src/domain/market/region-keys.ts
 * @description 8대 표준 상업용 부동산 권역 키 · R-ONE 29개 서브마켓 · SEMAS 상가 수 별칭 · 단어 경계 지명 매칭 단일 정본.
 *
 * 해결하는 3/3 화이트박스 감사 결함:
 *  1) 수집기(`mapo_yongsan`, `songpa_gangdong`, `bundang_pangyo`) ↔ 소비 계층(`mapo`, `songpa`, `bundang`) 키 분열 해소
 *  2) 누락되었던 핵심 서브마켓 `gbd_nonhyeon_dosan`(논현·도산), `mapo_sinchon`(신촌·이대) 전수 복원
 *  3) 2026년 3분기 한국부동산원 오피스 표본 개편 시계열 단절(`2026-Q3`) 및 소규모 상가 `0%` 무표본 결측 보호
 *  4) 부분문자열 지명 오탐(`수인분당선→분당`, `지방이전→방이`, `신사옥→신사`, `강남구의→구의`, `(세종=연합뉴스)→지방`, `강북구 미아동→송파`) 원천 차단
 */

export type CanonicalCreRegionKey =
  | "gbd"
  | "seongsu"
  | "mapo"
  | "cbd"
  | "ybd"
  | "songpa"
  | "bundang"
  | "seoul_all";

export type ExtendedCreRegionScope =
  | CanonicalCreRegionKey
  | "all"
  | "seoul_other"
  | "provincial";

export const CANONICAL_METRO_REGIONS: readonly CanonicalCreRegionKey[] = [
  "gbd",
  "seongsu",
  "mapo",
  "cbd",
  "ybd",
  "songpa",
  "bundang",
  "seoul_all",
] as const;

export const CANONICAL_SUB_REGIONS_7: readonly Exclude<CanonicalCreRegionKey, "seoul_all">[] = [
  "gbd",
  "seongsu",
  "mapo",
  "cbd",
  "ybd",
  "songpa",
  "bundang",
] as const;

export const CANONICAL_REGION_DISPLAY_LABEL: Readonly<Record<ExtendedCreRegionScope, string>> = {
  gbd: "강남·서초(GBD)",
  seongsu: "성수·성동·광진",
  mapo: "마포·홍대·용산",
  cbd: "종로·중구(CBD)",
  ybd: "여의도·영등포(YBD)",
  songpa: "송파·잠실·강동",
  bundang: "분당·판교",
  seoul_all: "서울 전체",
  all: "전국 공통",
  seoul_other: "서울 기타 권역",
  provincial: "비수도권 지방",
};

const REGION_ALIAS_TO_SCOPE: Readonly<Record<string, ExtendedCreRegionScope>> = {
  gbd: "gbd",
  gangnam: "gbd",
  seocho: "gbd",
  gangnam_seocho: "gbd",
  seongsu: "seongsu",
  seongdong: "seongsu",
  gwangjin: "seongsu",
  seongsu_gwangjin: "seongsu",
  mapo: "mapo",
  mapo_yongsan: "mapo",
  hongdae: "mapo",
  yongsan: "mapo",
  cbd: "cbd",
  jongno: "cbd",
  junggu: "cbd",
  jongno_jung: "cbd",
  ybd: "ybd",
  yeouido: "ybd",
  yeongdeungpo: "ybd",
  yeouido_yeongdeungpo: "ybd",
  songpa: "songpa",
  songpa_gangdong: "songpa",
  jamsil: "songpa",
  gangdong: "songpa",
  bundang: "bundang",
  bundang_pangyo: "bundang",
  pangyo: "bundang",
  seoul_all: "seoul_all",
  seoul: "seoul_all",
  all: "all",
  national: "all",
  seoul_other: "seoul_other",
  other: "seoul_other",
  west_gyeonggi: "seoul_other",
  unassigned: "all",
  provincial: "provincial",
};

/**
 * 수집기 복합 슬러그(`mapo_yongsan`, `songpa_gangdong`, `bundang_pangyo`)와 별칭을
 * 정본 스코프로 일관 변환한다 (`all`=전국 공통, `seoul_all`=서울 종합 분리 유지).
 */
export function normalizeToExtendedRegionScope(raw: string | null | undefined): ExtendedCreRegionScope {
  const key = String(raw ?? "").trim().toLowerCase();
  if (!key) return "all";
  return REGION_ALIAS_TO_SCOPE[key] ?? "seoul_other";
}

/**
 * `SEMAS_STORE_COUNT` 시리즈에 저장된 DB `region_key` 후보 목록을 정본 권역 키로 해석한다.
 */
export const SEMAS_DB_KEYS_BY_REGION: Readonly<Record<CanonicalCreRegionKey, readonly string[]>> = {
  gbd: ["gbd"],
  seongsu: ["seongsu"],
  mapo: ["mapo", "mapo_yongsan"],
  cbd: ["cbd"],
  ybd: ["ybd"],
  songpa: ["songpa", "songpa_gangdong"],
  bundang: ["bundang", "bundang_pangyo"],
  seoul_all: ["gbd", "seongsu", "mapo_yongsan", "cbd", "ybd", "songpa_gangdong"],
};

/**
 * `market_macro_series` (`provider = 'reb_rone'`) 내 전수 R-ONE `region_key` 한글 상권명 단일 정본.
 * `gbd_nonhyeon_dosan` 및 `mapo_sinchon` 누락 복원 완료.
 */
export const RONE_REGION_KO_LABEL_SSOT: Readonly<Record<string, string>> = {
  national: "전국",
  seoul: "서울 전체",
  gyeonggi: "경기 전체",
  gbd: "강남 권역",
  gbd_teheran: "테헤란로",
  gbd_gangnamdaero: "강남대로",
  gbd_nonhyeon_dosan: "논현·도산대로",
  gbd_dosan: "도산대로",
  gbd_sinsa: "신사역",
  gbd_cheongdam: "청담",
  gbd_apgujeong: "압구정",
  seongsu: "뚝섬(성수)",
  seongsu_wangsimni: "왕십리",
  mapo_yongsan: "홍대·합정(공덕)",
  mapo_sinchon: "신촌·이대",
  mapo_yeonnam: "동교·연남",
  mapo_mangwon: "망원역",
  yongsan_station: "용산역",
  yongsan_itaewon: "이태원",
  cbd: "도심(CBD)",
  cbd_gwanghwamun: "광화문",
  cbd_euljiro: "을지로",
  cbd_myeongdong: "명동",
  ybd: "여의도(YBD)",
  ybd_yeongdeungpo: "영등포역",
  ybd_dangsan: "당산역",
  songpa_gangdong: "잠실·송파",
  gangdong_cheonho: "천호",
  bundang_pangyo: "판교·분당",
  bundang_station: "분당역세권",
};

export const RONE_SUBMARKET_KEYS_SSOT: Readonly<Record<CanonicalCreRegionKey, readonly string[]>> = {
  gbd: [
    "gbd",
    "gbd_teheran",
    "gbd_gangnamdaero",
    "gbd_nonhyeon_dosan",
    "gbd_cheongdam",
    "gbd_apgujeong",
    "gbd_sinsa",
    "gbd_dosan",
  ],
  seongsu: ["seongsu", "seongsu_wangsimni"],
  mapo: [
    "mapo_yongsan",
    "mapo_sinchon",
    "mapo_yeonnam",
    "mapo_mangwon",
    "yongsan_station",
    "yongsan_itaewon",
  ],
  cbd: ["cbd", "cbd_gwanghwamun", "cbd_euljiro", "cbd_myeongdong"],
  ybd: ["ybd", "ybd_yeongdeungpo", "ybd_dangsan"],
  songpa: ["songpa_gangdong", "gangdong_cheonho"],
  bundang: ["bundang_pangyo", "bundang_station"],
  seoul_all: ["seoul", "gbd", "cbd", "ybd", "mapo_yongsan", "songpa_gangdong", "seongsu"],
};

/**
 * 한국부동산원 2026년 3분기 오피스 표본 전면 개편에 따른 전분기 비교 단절 여부 판정.
 */
export function hasRoneSeriesBreakBetween(
  seriesCode: string,
  quarterA: string,
  quarterB: string,
): boolean {
  if (seriesCode !== "RONE_OFFICE_VACANCY" && seriesCode !== "RONE_OFFICE_RENT_INDEX") {
    return false;
  }
  const norm = (q: string) => {
    const m = String(q ?? "").match(/(\d{4})[-Q\s]*([1-4])/i);
    return m ? `${m[1]}-Q${m[2]}` : q;
  };
  const [lo, hi] = [norm(quarterA), norm(quarterB)].sort();
  return hi >= "2026-Q3" && lo < "2026-Q3";
}

/**
 * 소규모/중대형 상가 공실률 원천의 `0` 또는 음수 값이 실제 무공실이 아닌 표본 미집계 코드일 가능성을 걸러낸다.
 */
export function isValidPositiveRoneVacancy(seriesCode: string, value: number): boolean {
  if (!Number.isFinite(value) || value < 0) return false;
  if (seriesCode === "RONE_SMALL_RETAIL_VACANCY" && value === 0) return false;
  return true;
}

/** 기사 서두/말미 통신사 발신지 바이라인 제거 — `(세종=연합뉴스)`, `[부산=뉴시스]` 등 오탐 방지 */
export function stripNewsWireDateline(text: string): string {
  return String(text ?? "")
    .replace(/[\[(（]\s*[가-힣]{2,6}\s*=\s*(?:연합뉴스|뉴시스|뉴스1|머니투데이|이데일리|한국경제|매일경제|서울경제|파이낸셜뉴스|헤럴드경제|아시아경제|조선비즈)[가-힣\s]*[\])）]/g, " ")
    .replace(/[\[(（][^\])）]{0,28}?[가-힣]{2,4}\s*기자[\])）]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const SEOUL_OTHER_EXPLICIT_DISTRICT_RE =
  /(?:강북구|도봉구|노원구|은평구|중랑구|성북구|동대문구|서대문구|양천구|강서구|구로구|금천구|동작구|관악구|미아동|삼양(?:동|사거리역?)?|솔샘|수유동|창동|상계동|불광동|면목동|청량리동|마곡동|가산동|독산동|목동|신림동|봉천동|노량진동|일산(?:동구|서구|\s*라페스타)?|라페스타|고양시|파주시|김포시|부천시|인천(?:시|광역시)|송도(?:국제도시)?|청라|수원시|화성시|동탄|평택시|안산시|시흥시|의정부시|남양주시)/;

/**
 * 부분문자열 오탐을 제거한 7대 세부 권역 단어경계 정규식:
 *  - `수인분당선/신분당선/분당선` ≠ bundang
 *  - `지방이전/처방이/예방이/일방이` ≠ 방이(songpa)
 *  - `신사옥/인사/심사` ≠ 신사(gbd)
 *  - `강남구의/서초구의/구의회/구의원` ≠ 구의(seongsu)
 *  - `부산/대구/인천/대전/울산 중구` ≠ 서울 중구(cbd)
 */
const SAFE_SUBREGION_PATTERNS: Readonly<Record<Exclude<CanonicalCreRegionKey, "seoul_all">, RegExp>> = {
  gbd: /(?:강남(?:구|역|대로|권|에(?:서)?(?=\s|,|…|\.)|\s*(?:꼬마)?빌딩|\s*오피스|\s*상가|\s*사옥)|서초(?:구|동|역|대로)|역삼(?:동|역)?|테헤란로|센터필드|파르나스|논현(?:동|역)?|신논현역?|신사(?:동|역)|가로수길|압구정(?:동|로|역)?|청담(?:동|역)?|도산대로|대치(?:동|역)?|삼성(?:동|역)|코엑스|반포(?:동|역)?|방배(?:동|역)?|양재(?:동|역)?|교대역|수서(?:동|역)|개포동|도곡(?:동|역)|\bGBD\b|\bGFC\b)/i,
  seongsu: /(?:(?<![가-힣])성수(?!\s*기자)(?:동[12]가|동|역|권)?|성동구|서울숲|뚝섬(?:역|로)?|연무장길|아차산로|왕십리(?:역|뉴타운)?|옥수(?:동|역)|금호(?:동|역)|행당(?:동|역)|광진구|건대입구|자양동|(?<![가-힣]구)구의(?:동|역)|화양동|동서울터미널)/,
  mapo: /(?:마포(?:구|역|대로|권|\s*(?:꼬마)?빌딩|\s*오피스|\s*사옥)|(?<![가-힣])홍대(?:입구역?|권|\s*상권)?|합정(?:동|역)|연남(?:동|로)|서교동|동교동|망원(?:동|역)|상수(?:동|역)|공덕(?:동|역)|상암(?:동|DMC)|신촌(?:역|\s*상권)?|용산(?:구|역|\s*전자상가|\s*국제업무지구)|한남(?:동|더힐)?|이태원(?:동|역)?|신용산역|삼각지|남영동|청파동)/,
  cbd: /(?:종로(?:\d가|구)?|광화문|을지로(?:\d가|입구)?|명동(?:역|\s*상권)?|충무로|무교동|다동|서소문(?:동|로)?|태평로|서울역\s*(?:북부|오피스|빌딩|역세권|일대)|시청역|종각역?|소공동|회현동|남대문|북촌|서촌|경복궁\s*서측|삼청동|익선동|신당동|원남동|연지동|세운(?:상가|지구)|장충동|청계천|\bCBD\b)/i,
  ybd: /(?:여의도(?:동|역|권)?|국회의사당역|여의나루역|샛강역|영등포(?:구|동|역|본동)|당산(?:동\d?가|동|역)|문래(?:동|역)|양평동\d?가?|신길(?:동|역)|선유도역|\bYBD\b)/i,
  songpa: /(?:송파(?:구|동|대로|역|\s*빌딩|\s*오피스|\s*사옥)?|잠실(?:동|역|본동|\s*MICE|\s*제\d지구)?|문정(?:동|역|법조)|장지(?:동|역)|(?<![가-힣])방이(?:동|역|\s*먹자)|석촌(?:동|역|호수)|가락(?:동|시장)|풍납동|송리단길|강동구|천호(?:동|역)|길동역?|고덕(?:동|비즈밸리)|둔촌동|암사동|명일동)/,
  bundang: /(?:(?<!신|수인)분당(?!선)(?:구|\s*오피스|\s*빌딩|\s*상가|\s*권역|역세권)?|판교(?:역|테크노밸리|\s*오피스|\s*신도시)?|정자(?:동|역)|서현(?:동|역)|수내(?:동|역)|백현(?:동|카페거리)|삼평동|야탑(?:동|역)|성남(?:시)?\s*(?:분당구|지구단위계획|오피스|빌딩)|\bBBD\b)/i,
};

const NON_SEOUL_JUNGGU_RE = /(?:부산|대구|인천|대전|울산)\s*중구/;
const EXPLICIT_SEOUL_JUNGGU_RE = /(?:서울(?:특별시|시)?\s*중구|중구\s*(?:명동|을지로|소공동|회현동|충무로|신당동|장충동|태평로|무교동|다동|순화동))/;

const PROVINCIAL_CITY_SAFE_RE =
  /(?:세종(?:시|특별자치시)|한솔동|(?:부산|대구|인천|대전|울산)\s*중구|동성로|부산(?:시|광역시|\s*해운대)?|대구(?:시|광역시|\s*수성구)?|광주광역시|대전(?:시|광역시|\s*유성구)?|울산(?:시|광역시)?|제주(?:도|특별자치도|시)|전라|전북|전남|경북|경남|충북|충남|강원(?:도|특별자치도)|나주(?:\s*혁신도시|시)?|전주시?|청주시?|천안시?|포항(?:시|\s*중앙상가|\s*북구|\s*남구)?|창원시?|김해시?|구미시?|춘천시?|원주시?|진주시?|목포시?|군산시?|경주시?|안동시?|(?<!여)여수(?:시|\s*산단)|순천시?)/;

/**
 * 기사 제목·요약(또는 2,400자 전문)에서 역피라미드 원칙으로 오탐 없이 정본 권역 스코프 목록을 추출한다.
 * 1) 통신사 발신지(`(세종=연합뉴스)`)를 먼저 제거한다.
 * 2) 제목에 서울 외곽 14개 자치구(`강북구 미아동` 등)가 명시되고 7대 핵심 권역명이 제목에 없으면 `["seoul_other"]`로 격리한다.
 * 3) 제목 또는 리드(첫 320자)의 주어가 비수도권 지방(`포항 중앙상가` 등)이고 리드에 수도권 7대 권역이 없으면,
 *    본문 후반부 비교 구절에 '서울·명동'이 스쳐도 `["provincial"]`로 즉시 격리한다.
 * 4) 제목에 7대 세부 권역이 명시된 경우(`명동 상가 임대료 세계 9위` -> `["cbd"]`) 제목 주권을 우선해 본문 후반 비교 상권 오염을 차단한다.
 * 5) 일반형 제목(`[서울시 심의] 도시·건축공동위 결과` 등)은 리드 650자 창에서 7대 권역을 추출한다.
 */
export function matchCanonicalRegionsInText(
  title: string | null | undefined,
  summary?: string | null | undefined,
): ExtendedCreRegionScope[] {
  const cleanTitle = stripNewsWireDateline(String(title ?? ""));
  const cleanSummary = stripNewsWireDateline(String(summary ?? ""));
  const combined = `${cleanTitle} ${cleanSummary}`.trim();
  if (!combined) return ["all"];

  const titleMatches7: CanonicalCreRegionKey[] = [];
  for (const rk of CANONICAL_SUB_REGIONS_7) {
    if (SAFE_SUBREGION_PATTERNS[rk].test(cleanTitle)) {
      titleMatches7.push(rk);
    }
  }
  if (
    !NON_SEOUL_JUNGGU_RE.test(cleanTitle) &&
    EXPLICIT_SEOUL_JUNGGU_RE.test(cleanTitle) &&
    !titleMatches7.includes("cbd")
  ) {
    titleMatches7.push("cbd");
  }

  // 제목에 '강북구 미아동' 등 서울 비7대 자치구가 명시되어 있고 제목에 7대 권역이 전혀 없으면 본문 부속 단어 때문에 송파 등으로 오매핑하지 않음
  if (titleMatches7.length === 0 && SEOUL_OTHER_EXPLICIT_DISTRICT_RE.test(cleanTitle)) {
    return ["seoul_other"];
  }

  // 비수도권 지방 주어 선격리: 전문(2,400자) 후반부에 '서울 상가 평균 대비'가 한 줄 들어가도 '포항 중앙상가'가 전국/CBD로 새지 않게 차단
  const lead320 = `${cleanTitle} ${cleanSummary.slice(0, 320)}`.trim();
  if (titleMatches7.length === 0) {
    if (
      PROVINCIAL_CITY_SAFE_RE.test(cleanTitle) &&
      !/서울|수도권|분당|판교/.test(cleanTitle)
    ) {
      return ["provincial"];
    }
    const leadHasMetro7 =
      CANONICAL_SUB_REGIONS_7.some((rk) => SAFE_SUBREGION_PATTERNS[rk].test(lead320)) ||
      (!NON_SEOUL_JUNGGU_RE.test(lead320) && EXPLICIT_SEOUL_JUNGGU_RE.test(lead320));
    if (
      !leadHasMetro7 &&
      PROVINCIAL_CITY_SAFE_RE.test(lead320) &&
      !/서울(?:시|특별시|권|\s*빌딩|\s*오피스|\s*상가)|수도권/.test(lead320)
    ) {
      return ["provincial"];
    }
  }

  // 제목 주권 우선: 제목에 이미 특정 세부 권역('명동', '판교', '반포동')이 박혀 있으면 본문 5문단 비교 상권으로 오염시키지 않음
  if (titleMatches7.length > 0) {
    return [...new Set<ExtendedCreRegionScope>(titleMatches7)];
  }

  // 일반형 제목('[서울시 심의] 제22차 도시·건축공동위' 등)은 리드 650자 창에서 주된 사건 소재지를 추출
  const lead650 = `${cleanTitle} ${cleanSummary.slice(0, 650)}`.trim();
  const matched = new Set<ExtendedCreRegionScope>();
  for (const rk of CANONICAL_SUB_REGIONS_7) {
    if (SAFE_SUBREGION_PATTERNS[rk].test(lead650)) {
      matched.add(rk);
    }
  }
  if (!NON_SEOUL_JUNGGU_RE.test(lead650) && EXPLICIT_SEOUL_JUNGGU_RE.test(lead650)) {
    matched.add("cbd");
  }

  if (matched.size > 0) {
    return [...matched];
  }

  if (SEOUL_OTHER_EXPLICIT_DISTRICT_RE.test(lead650)) {
    return ["seoul_other"];
  }

  if (
    PROVINCIAL_CITY_SAFE_RE.test(combined) &&
    !/서울(?:시|특별시|권|\s*빌딩|\s*오피스|\s*상가)|수도권/.test(lead650)
  ) {
    return ["provincial"];
  }

  if (/서울(?:시|특별시|권|\s*전역|\s*평균|\s*오피스|\s*상가|\s*빌딩)/.test(lead650)) {
    return ["seoul_all"];
  }

  return ["all"];
}
