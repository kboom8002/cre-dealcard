/**
 * @file src/domain/external/collector-regions.ts
 * @description CRE DealCard 표준 8대 권역 + 서울 25구·분당 시군구 SSOT.
 *
 * 과거 detectRegions()가 gbd/seongsu/ybd 3개 권역만 감지해
 * 마포·용산·종로·중구·송파·강동·분당 기사가 전부 ['all']로 증발하던 결함을 영구 해소한다.
 */

import { matchCanonicalRegionsInText } from "@/domain/market/region-keys";

export type StandardCollectorRegionKey =
  | "gbd"
  | "seongsu"
  | "mapo_yongsan"
  | "cbd"
  | "ybd"
  | "songpa_gangdong"
  | "bundang_pangyo"
  | "seoul_other";

export interface StandardRegionSpec {
  key: StandardCollectorRegionKey;
  label: string;
  sigunguCodes: readonly string[];
  districtNames: readonly string[];
  pattern: RegExp;
  newsSearchQuery: string;
}

export const STANDARD_REGION_SPECS: readonly StandardRegionSpec[] = [
  {
    key: "gbd",
    label: "강남·서초 (GBD)",
    sigunguCodes: ["11680", "11650"],
    districtNames: ["강남구", "서초구"],
    pattern:
      /강남|서초|역삼|테헤란|논현|신사동|신사역|가로수길|압구정|청담|도산|대치|삼성동|코엑스|반포|방배|양재|교대|수서|개포|도곡|서래마을|\bGBD\b/i,
    newsSearchQuery: "(강남 OR 서초 OR 역삼동 OR 논현동 OR 청담동 OR 테헤란로) (빌딩 매매 OR 사옥 매입 OR 근생 빌딩 OR 공실률 OR 지구단위계획)",
  },
  {
    key: "seongsu",
    label: "성수·성동·광진",
    sigunguCodes: ["11200", "11215"],
    districtNames: ["성동구", "광진구"],
    pattern:
      /성수(?:동\d가|동)?|성동구?|서울숲|뚝섬|왕십리|옥수동|금호동|행당|광진구?|건대|자양동|구의동|화양동|동서울/,
    newsSearchQuery: "(성수동 OR 서울숲 OR 성동구 OR 건대입구 OR 자양동) (빌딩 매매 OR 사옥 매입 OR 근생 상가 OR 공실률 OR 지구단위계획)",
  },
  {
    key: "mapo_yongsan",
    label: "마포·홍대·용산·한남",
    sigunguCodes: ["11440", "11170"],
    districtNames: ["마포구", "용산구"],
    pattern:
      /마포|홍대|합정|연남|서교동?|동교동?|망원|공덕|상암|용산|한남동?|이태원|신용산|삼각지|경리단|해방촌|남영|청파|효창/,
    newsSearchQuery: "(마포 OR 홍대 OR 서교동 OR 연남동 OR 한남동 OR 이태원 OR 용산) (꼬마빌딩 OR 빌딩 매매 OR 사옥 매입 OR 상가 공실률)",
  },
  {
    key: "cbd",
    label: "종로·중구 도심 (CBD)",
    sigunguCodes: ["11110", "11140"],
    districtNames: ["종로구", "중구"],
    pattern:
      /종로|광화문|을지로|명동|충무로|시청역?|종각|소공동|회현|남대문|북촌|서촌|삼청동|익선동|신당동|세운|장충동|청계천|\bCBD\b/i,
    newsSearchQuery: "(광화문 OR 을지로 OR 명동 OR 종로 OR 충무로) (오피스 빌딩 매각 OR 사옥 매입 OR 상가 공실률 OR 도시정비)",
  },
  {
    key: "ybd",
    label: "여의도·영등포 (YBD)",
    sigunguCodes: ["11560"],
    districtNames: ["영등포구"],
    pattern: /여의도|영등포|당산|문래|양평동|신길동|선유도|타임스퀘어|\bYBD\b/i,
    newsSearchQuery: "(여의도 OR 영등포 OR 문래동 OR 당산동) (오피스 빌딩 매매 OR 사옥 매입 OR 근생 빌딩 OR 지구단위계획)",
  },
  {
    key: "songpa_gangdong",
    label: "송파·잠실·문정·강동",
    sigunguCodes: ["11710", "11740"],
    districtNames: ["송파구", "강동구"],
    pattern:
      /송파|잠실|문정(?:동|법조)?|방이동?|석촌|가락동?|풍납동?|송리단|강동구?|천호|길동|고덕|둔촌|암사|명일/,
    newsSearchQuery: "(송파 OR 잠실 OR 방이동 OR 문정동 OR 천호동) (빌딩 매매 OR 오피스 사옥 OR 근생 상가 OR 공실률 OR 지구단위계획)",
  },
  {
    key: "bundang_pangyo",
    label: "분당·판교",
    sigunguCodes: ["41135"],
    districtNames: ["분당구"],
    pattern: /(?<!신|수인)분당(?!선)|판교(?:테크노밸리)?|정자동?|정자역|서현동?|서현역|수내동?|백현동?|삼평동?|야탑|성남\s*오피스|\bBBD\b/i,
    newsSearchQuery: "(판교 OR 분당 OR 정자동 OR 서현역 OR 삼평동) (오피스 빌딩 매매 OR 사옥 매입 OR 상가 공실률 OR 지구단위계획)",
  },
  {
    key: "seoul_other",
    label: "마곡·가산·청량리·서울 기타",
    sigunguCodes: [
      "11230",
      "11260",
      "11290",
      "11305",
      "11320",
      "11350",
      "11380",
      "11410",
      "11470",
      "11500",
      "11530",
      "11545",
      "11590",
      "11620",
    ],
    districtNames: [
      "동대문구",
      "중랑구",
      "성북구",
      "강북구",
      "도봉구",
      "노원구",
      "은평구",
      "서대문구",
      "양천구",
      "강서구",
      "구로구",
      "금천구",
      "동작구",
      "관악구",
    ],
    pattern:
      /마곡|강서구?|가산디지털|구로디지털|구로구?|금천구?|청량리|동대문구?|신촌|연희동|서대문구?|목동|양천구?|사당|노량진|동작구?|신림|관악구?|창동|성북구?/,
    newsSearchQuery: "마곡 가산 청량리 지식산업센터 상업용 빌딩 매매",
  },
] as const;

export const SEOUL_METRO_SIGUNGU_MAP: ReadonlyArray<{
  code: string;
  district: string;
  regionKey: StandardCollectorRegionKey;
}> = [
  { code: "11680", district: "강남구", regionKey: "gbd" },
  { code: "11650", district: "서초구", regionKey: "gbd" },
  { code: "11200", district: "성동구", regionKey: "seongsu" },
  { code: "11215", district: "광진구", regionKey: "seongsu" },
  { code: "11440", district: "마포구", regionKey: "mapo_yongsan" },
  { code: "11170", district: "용산구", regionKey: "mapo_yongsan" },
  { code: "11110", district: "종로구", regionKey: "cbd" },
  { code: "11140", district: "중구", regionKey: "cbd" },
  { code: "11560", district: "영등포구", regionKey: "ybd" },
  { code: "11710", district: "송파구", regionKey: "songpa_gangdong" },
  { code: "11740", district: "강동구", regionKey: "songpa_gangdong" },
  { code: "41135", district: "분당구", regionKey: "bundang_pangyo" },
  { code: "11500", district: "강서구", regionKey: "seoul_other" },
  { code: "11530", district: "구로구", regionKey: "seoul_other" },
  { code: "11545", district: "금천구", regionKey: "seoul_other" },
  { code: "11590", district: "동작구", regionKey: "seoul_other" },
  { code: "11620", district: "관악구", regionKey: "seoul_other" },
  { code: "11410", district: "서대문구", regionKey: "seoul_other" },
  { code: "11470", district: "양천구", regionKey: "seoul_other" },
  { code: "11230", district: "동대문구", regionKey: "seoul_other" },
  { code: "11290", district: "성북구", regionKey: "seoul_other" },
  { code: "11380", district: "은평구", regionKey: "seoul_other" },
  { code: "11350", district: "노원구", regionKey: "seoul_other" },
  { code: "11320", district: "도봉구", regionKey: "seoul_other" },
  { code: "11305", district: "강북구", regionKey: "seoul_other" },
  { code: "11260", district: "중랑구", regionKey: "seoul_other" },
] as const;

export const SIGUNGU_TO_DISTRICT = new Map<string, string>(
  SEOUL_METRO_SIGUNGU_MAP.map((item) => [item.code, item.district]),
);

export const SIGUNGU_TO_REGION_KEY = new Map<string, StandardCollectorRegionKey>(
  SEOUL_METRO_SIGUNGU_MAP.map((item) => [item.code, item.regionKey]),
);

/**
 * 기사 제목+본문 텍스트에서 표준 8대 권역 코드 배열을 판정한다.
 * - 서울 외 지방 중구(부산/대구/인천/대전/울산 중구) 오탐을 방어한다.
 * - 해당 권역이 없으면 ["all"]을 반환한다.
 */
export function detectStandardRegions(text: string): string[] {
  const clean = String(text ?? "");
  if (!clean.trim()) return ["all"];

  // 정본 단어경계 지명 매칭기 사용(강북구 미아동->송파, 수인분당선->분당, 지방이전->방이, 신사옥->신사, 강남구의->구의, (세종=연합뉴스) 오탐 방어)
  const canonicalScopes = matchCanonicalRegionsInText(clean, "");
  const out: string[] = [];
  for (const sc of canonicalScopes) {
    if (sc === "mapo") out.push("mapo_yongsan");
    else if (sc === "songpa") out.push("songpa_gangdong");
    else if (sc === "bundang") out.push("bundang_pangyo");
    else if (sc === "gbd" || sc === "seongsu" || sc === "cbd" || sc === "ybd" || sc === "seoul_other") {
      out.push(sc);
    } else if (sc === "provincial") {
      out.push("provincial");
    }
  }

  return out.length > 0 ? [...new Set(out)] : ["all"];
}

const SEOUL_MACRO_CONFIRMED_RE =
  /서울(?:시|특별시|권|\s*평균|\s*오피스|\s*상가|\s*빌딩)|한국은행|기준금리|국고채|회사채|기업대출|국회예산정책처|세법|종부세|상속·?증여세|금통위|연준|Fed|FOMC|수도권|국내\s*상업용/i;

/**
 * `all`을 서울 전체/거시(`seoul_all`)와 실제 미판별(`unassigned`)로 분리한다 (v10.1/R2.3 EG-02).
 */
export function detectStandardRegionsWithMacroSplit(text: string): string[] {
  const base = detectStandardRegions(text);
  if (!base.includes("all")) return base;
  const clean = String(text ?? "").trim();
  if (SEOUL_MACRO_CONFIRMED_RE.test(clean)) {
    return ["seoul_all"];
  }
  return ["unassigned"];
}

/**
 * 브로커 선호 권역 문자열 배열(예: ["성수·서울숲", "마포구", "강동구"])을
 * 표준 수집기 권역 코드 배열(예: ["seongsu", "mapo_yongsan", "songpa_gangdong"])로 정규화한다.
 */
export function mapPreferredRegionsToStandardCodes(
  preferredRegions?: readonly string[] | null,
): StandardCollectorRegionKey[] {
  if (!Array.isArray(preferredRegions) || preferredRegions.length === 0) return [];
  const out = new Set<StandardCollectorRegionKey>();
  for (const raw of preferredRegions) {
    const trimmed = String(raw ?? "").trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    // 이미 표준 코드인 경우
    if (
      lower === "gbd" ||
      lower === "seongsu" ||
      lower === "mapo_yongsan" ||
      lower === "cbd" ||
      lower === "ybd" ||
      lower === "songpa_gangdong" ||
      lower === "bundang_pangyo" ||
      lower === "seoul_other"
    ) {
      out.add(lower);
      continue;
    }
    if (lower === "mapo") {
      out.add("mapo_yongsan");
      continue;
    }
    if (lower === "songpa" || lower === "gangdong") {
      out.add("songpa_gangdong");
      continue;
    }
    if (lower === "bundang" || lower === "pangyo") {
      out.add("bundang_pangyo");
      continue;
    }
    for (const code of detectStandardRegions(trimmed)) {
      if (code !== "all") {
        out.add(code as StandardCollectorRegionKey);
      }
    }
  }
  return Array.from(out);
}
