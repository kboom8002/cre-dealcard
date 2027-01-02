/**
 * @file src/domain/deal-card/tenant-landmark-guard.ts
 * @description 주변 지명/랜드마크("을지병원 사거리 인근", "우리은행 맞은편")와
 *              건물 내 실제 입점 업종("1F 약국 입점")을 결정론적으로 분리하는 순수 가드.
 *
 * 순환 의존성을 피하기 위해 외부 모듈 import 없는 독립 리프 모듈로 유지한다.
 */

/**
 * 주변 교차로·랜드마크·도로 표지 안의 시설명을 주변 지명(surroundings)으로 선격리한다.
 */
export const SURROUNDING_LANDMARK_RE =
  /(?:[가-힣A-Za-z0-9·]{0,12})?(?:병원|의원|약국|은행|학교|대학(?:교)?|백화점|호텔|구청|시청|시장|공원|법원|검찰청|세무서|우체국|경찰서|소방서|도서관|박물관|미술관|성당|교회|사찰|마트|아울렛|터미널)\s*(?:사거리|오거리|삼거리|네거리|교차로|앞|옆|맞은편|건너편|인근|부근|일대|방면|출구|입구|근처|주변|거리|길|대로|로)(?:\s*(?:인근|부근|일대|방면|근처|주변|앞|옆))?/g;

/** 미확정/종전 임차 문맥(현재 입점 오인 차단) */
const NON_CURRENT_TENANT_CONTEXT_RE =
  /(?:입점|임차|입주)\s*(?:예정|협의\s*중|추진\s*중|타진\s*중|검토\s*중|희망)|(?:종전|기존|이전)\s*[^\n,;]{0,12}(?:퇴거|철수|이전\s*예정|종료)/;

/** 실제 건물 내 입점을 시사하는 문맥 */
const ON_SITE_TENANT_CONTEXT_RE =
  /(?:(?:지하|지상)?\s*\d+\s*(?:~\s*\d+\s*)?(?:층|F)\b|\bB\d+\b|전\s*층|저층|상층|호실|입점|입주|임차|임대\s*중|임대중|월세|보증금|보\s*\d|월\s*\d|영업\s*중|성업|운영\s*중|임차인|테넌트|업종\s*구성|구성|직영|통임대|만실|근생|상가)/i;

const TENANT_CATEGORY_RULES: ReadonlyArray<{ re: RegExp; category: string }> = [
  {
    re: /스타벅스|투썸플레이스|이디야|블루보틀|할리스|메가커피|컴포즈|폴바셋|카페|커피|베이커리|빵집/,
    category: '카페·식음료',
  },
  {
    re: /병의원|의원|내과|외과|소아과|이비인후과|안과|치과|피부과|성형외과|정형외과|한의원|메디컬|클리닉|병원/,
    category: '병의원·의료 업종',
  },
  { re: /약국/, category: '약국·근생' },
  {
    re: /국민은행|신한은행|하나은행|우리은행|농협은행|기업은행|카카오뱅크|시중\s*은행|금융기관|은행/,
    category: '시중 은행',
  },
  {
    re: /올리브영|다이소|파리바게뜨|뚜레쥬르|서브웨이|맥도날드|버거킹|편의점|프랜차이즈/,
    category: '우량 프랜차이즈',
  },
  { re: /전시장|쇼룸/, category: '전시장·쇼룸' },
  { re: /헬스(?:장)?|피트니스|필라테스|요가|PT/, category: '피트니스·생활체육' },
  { re: /학원|어학원|교습소/, category: '학원·교육' },
];

export function stripSurroundingLandmarksForTenantExtraction(text: string): {
  sanitizedForTenant: string;
  landmarks: string[];
} {
  const raw = String(text ?? '');
  if (!raw) return { sanitizedForTenant: '', landmarks: [] };
  const landmarks: string[] = [];
  const sanitizedForTenant = raw.replace(SURROUNDING_LANDMARK_RE, (match) => {
    const clean = match.trim();
    if (clean && !landmarks.includes(clean)) {
      landmarks.push(clean);
    }
    return ' ';
  });
  return { sanitizedForTenant, landmarks };
}

/**
 * 지명 랜드마크를 먼저 격리한 뒤, 현재 건물에 실제 입점한 업종 카테고리만 추출한다.
 * - "을지병원 사거리 인근" 단독 → landmarks=["을지병원 사거리 인근"], categories=[], primaryAnchorCategory=undefined
 * - "을지병원 사거리 인근, 1F 약국 월 400" → landmarks=["을지병원 사거리 인근"], categories=["약국·근생"], primaryAnchorCategory="약국·근생"
 */
export function extractConfirmedOnSiteTenantCategories(text: string): {
  categories: string[];
  primaryAnchorCategory?: string;
  landmarks: string[];
} {
  const { sanitizedForTenant, landmarks } = stripSurroundingLandmarksForTenantExtraction(text);
  if (!sanitizedForTenant.trim()) {
    return { categories: [], landmarks };
  }

  const clauses = sanitizedForTenant
    .split(/[\n;/]+|(?<=[^\d]),(?=[^\d])/)
    .map((c) => c.trim())
    .filter(Boolean);

  const firstFloorCategories: string[] = [];
  const allCategories: string[] = [];

  for (const clause of clauses) {
    if (NON_CURRENT_TENANT_CONTEXT_RE.test(clause)) continue;
    const isFirstFloor = /(?:^|\s)(?:지상\s*)?1\s*(?:층|F)\b/i.test(clause);
    const hasOnSiteContext = isFirstFloor || ON_SITE_TENANT_CONTEXT_RE.test(clause);
    if (!hasOnSiteContext) continue;

    for (const rule of TENANT_CATEGORY_RULES) {
      if (!rule.re.test(clause)) continue;
      if (isFirstFloor && !firstFloorCategories.includes(rule.category)) {
        firstFloorCategories.push(rule.category);
      }
      if (!allCategories.includes(rule.category)) {
        allCategories.push(rule.category);
      }
    }
  }

  const primaryAnchorCategory = firstFloorCategories[0] ?? allCategories[0];
  return {
    categories: allCategories,
    primaryAnchorCategory,
    landmarks,
  };
}
