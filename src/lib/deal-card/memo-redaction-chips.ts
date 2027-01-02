import {
  findExactLeaseAmountLeakages,
  findNarrowOrExactAreaLeakages,
  validateBlindPoints,
  type BlindViolation,
} from "@/lib/deal-card/blind-guard";

export type MemoRedactionKind = "jibun" | "phone" | "owner" | "building" | "tenant";

export interface MemoRedactionChip {
  key: string;
  kind: MemoRedactionKind;
  kindLabel: string;
  token: string;
  active: boolean;
}

const KIND_LABELS: Readonly<Record<MemoRedactionKind, string>> = {
  jibun: "지번",
  phone: "연락처",
  owner: "소유주",
  building: "건물명",
  tenant: "임차인",
};

const PHONE_RE = /(?:01[016789]|02|0[3-6][1-5])[-.\s]?\d{3,4}[-.\s]?\d{4}/g;
const JIBUN_RE = /(?:산\s*)?\d{1,4}-\d{1,4}(?:번지)?/g;
const ROAD_ADDR_RE = /(?:[가-힣0-9]+(?:대로|로|길))\s*\d{1,4}(?:-\d{1,3})?/g;
const DATE_PREFIX_RE = /^(?:19|20)\d{2}-(?:0?[1-9]|1[0-2])$/;
const MAX_REDACTION_CHIPS = 20;

const GENERIC_ROAD_NOUN_RE =
  /^(?:도로|전면도로|인접도로|진입도로|접면도로|이면도로|광대로|중로|소로|세로|접도로|왕복도로|주도로|차도로|보도로)$/;

const PROTECTED_TENANT_NOUN_SUFFIX_RE =
  /(?:치과|내과|외과|안과|피부과|정형외과|산부인과|비뇨기과|이비인후과|소아과|제과|상가|식당가|빌라|태권도|합기도|검도|유도|권도|요가|스파|사우나|파스타|피자|플라자|프라자|오페라|카메라|시네마|파르마|스튜디오|오디오|라디오|아보카도|아틀리에|까페|카페|뷔페|파르페|크레페|라떼)$/;

const PROTECTED_MEDICAL_STEM_RE =
  /(?:치|내|외|안|피부|정형외|산부인|비뇨기|이비인후|소아|제)$/;

  const GENERIC_TENANT_CTX_RE =
    /^(?:카페|커피|음식점|식당|병원|의원|치과|약국|은행|편의점|사무실|오피스|근생|근린생활|상가|리테일|매장|점포|학원|전층|지하|지상|호실|우량|유명|대형|핵심|신규|기존|주요|복합|다업종|임대|명도|공실|자가|직영|직접|프랜차이즈|앵커|소매점|브랜드|기업|법인|업체|임차|입점|입주|단독|현재|현행|일부|절반|반만|반은|나머지|일부분|반층|전부|모두|상위|하위|각층|본건|브랜드사옥|스포츠센터|피트니스센터|업무공간|상업공간|사무공간|공용공간|전용공간|주차공간|임대공간|유휴공간|생활공간|휴게공간|수납공간|여유공간|독립공간|복합공간|내부공간|외부공간|전세|월세|보증금|관리비|렌트프리|무상임대|합계|총액|매수자|매수인|건물주|토지주|소유주|소유자|주인|임대인|매도인|사장님|대표님|원장님|회장님|상호|업종|비공개|미확인|확인중|전체|예정|협의|완료|영업|운영|계약|약정|만기|철거|신축|주차|승강기|엘리베이터|도로|대지|연면적|전용면적|토지|구성|장기|교체|유치|모집|승계|정보|수요|분산|선호|대상|확인|보호|다수|개인|목록|명부|현황|변동|세입자|세입자들|임차인|임차인들|들하고|하고|입점사|입점업체|임차업체|사용처|있음|없음|보통|가능|불가|제외|포함|중심|위주|기반|주력|특화|밀집|집객|상권|배후|유동|안정|우수|전반|대표|고급|프리미엄|인기|트렌디|생활|밀착|지역|권역|구역|일대|인근|주변|가까움|인접함|정면|전면|후면|측면|좌측|우측|앞쪽|뒤쪽|안쪽|바깥쪽|코너|각지|대로변|이면|역세권|초역세권|도보권|접근|가시성|희소성|공원|숲길|경의선|경의선숲길|한강|탄천|가로수길|연트럴파크|단차|레벨|공부상|출입|진출입|동선|복층|고층|저층|기준층|상층부|하층부|지상층|지하층|전층만실|만실|옥외|자주식|기계식|개별|통합|일괄|잔금|즉시|미정|미합의|미완료|진행|검토|활용|확보|형성|유지|기대|개선|여지|필요|적합|유리|양호|풍부|탄탄|검증|기준|별도|적용|반영|수준|규모|내역|조건|사항|내용|구조|업태|테넌트|업무|상업|주거|교육|의료|문화|유통|물류|제조|숙박|판매|근린|시설|외관|인테리어|리모델링|올수리|준공|승인|노후|개발|가치|투자|수익|매매|매각|매입|임대차|보유|운영중|영업중|사용중|거주중|입주중|임대중|공실중|본사|창고|중소형|꼬마|독립)$/;

const FLOOR_LIKE_TENANT_RE =
  /^(?:지하|지상)?\s*B?\d+(?:\s*[~,-]\s*(?:지하|지상)?\s*B?\d+)?\s*(?:F|층)?$|^(?:지하|지상)\d*(?:층|F)?$/i;

const LEASE_SHORTHAND_TENANT_RE =
  /^(?:보증금|임대보증금|임대료|월세|전세|관리비|보|월|전|관)\s*\d[\d,.]*(?:\s*(?:억|천|백|만|원))?$/;

const GENERIC_TENANT_DESC_SUFFIX_RE =
  /(?:중심|위주|기반|주력|특화|상권|배후|권역|일대|인근|주변|역세권|도보권|숲길|공원|업종|시설|임대|임차|수익|운영|구성|현황|조건|수요|입지|동선|규모|만실|공실|명도|승계|협의|확인|검토|활용|확보|형성)$/;

const KNOWN_KR_GU_RE =
  /^(?:강남|서초|송파|마포|성동|용산|영등포|강서|강동|강북|광진|동작|관악|은평|노원|도봉|중랑|양천|구로|금천|동대문|서대문|성북|종로|중|동|서|남|북|분당|수정|중원|기흥|수지|처인|원미|소사|오정|덕양|일산동|일산서|장안|권선|팔달|영통|만안|동안|상록|단원|연수|남동|부평|계양|미추홀|해운대|수영|부산진|동래|연제|사하|금정|사상|수성|달서|달성|유성|대덕|청원|상당|서원|흥덕|덕진|완산|동남|서북|성산|의창|마산합포|마산회원|진해|포항남|포항북)구$/;

const NON_ADMIN_FOOD_OR_BRAND_SUFFIX_RE =
  /(?:스시|사시|택시|전시|입시|낚시|문시|접시|아저씨|냉면|라면|쫄면|소면|당면|밀면|국수면|우동면|짜장면|짬뽕면|비빔면|온면|제면|식면|우동|규동|텐동|카츠동|사케동|호르몬동|문구|가구|공구|완구|침구|청구|식구|누리|소리|거리|자리|무리|우리|유리|수리|도리|고리|베리|체리|메리|페리|케리|테리|프리|트리|그리|드리|브리|스리|마리)$/;

const ADMIN_REGION_OR_STATION_RE =
  /^[가-힣0-9]+(?:특별시|광역시|시|군|동(?:\d+가)?|읍|면|(?<!(?:베이커|갤러|팩토|로스터|브루어|라이브러|스토리|주얼|악세서|액세서|파티세|인테|패밀|델|크|모|소|두|주|보))리|역)$/;

function isAdminRegionOrStationToken(compact: string): boolean {
  if (!compact) return false;
  if (NON_ADMIN_FOOD_OR_BRAND_SUFFIX_RE.test(compact)) return false;
  if (KNOWN_KR_GU_RE.test(compact)) return true;
  return ADMIN_REGION_OR_STATION_RE.test(compact);
}

export function stripTrailingKoreanParticle(raw: string): string {
  const token = String(raw || "").trim();
  if (!token) return "";
  if (/(?:과는요|와는요)$/.test(token)) {
    const stem = token.slice(0, -3);
    if (token.endsWith("과는요") && PROTECTED_MEDICAL_STEM_RE.test(stem)) {
      return `${stem}과`;
    }
    if (stem.length >= 2) return stem;
  }
  if (/(?:과는|와는)$/.test(token)) {
    const stem = token.slice(0, -2);
    if (token.endsWith("과는") && PROTECTED_MEDICAL_STEM_RE.test(stem)) {
      return `${stem}과`;
    }
    if (stem.length >= 2) {
      return stem;
    }
  }
  const twoChar = token.replace(/(?:으로부터는|로부터는|에서는요|에게는요|에서부터|로부터|에서는|에게서|한테서|이라고|이라는|에게|한테|에서|이랑|하고|라고|라는)$/, "");
  if (twoChar !== token && twoChar.length >= 2) {
    return twoChar;
  }
  if (PROTECTED_TENANT_NOUN_SUFFIX_RE.test(token)) {
    return token;
  }
  const oneChar = token.replace(/(?:은|는|이|가|을|를|와|과|랑|께|에|의|도)$/, "");
  if (oneChar !== token && oneChar.length >= 2) {
    return oneChar;
  }
  return token;
}

export function extractMemoTenantNames(source: string): string[] {
  const text = String(source || "").trim();
  if (!text) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const addCandidate = (raw: string) => {
    const corpStripped = raw.trim().replace(/^(?:㈜|\(주\)|주식회사\s*)+/, "");
    const stripped = stripTrailingKoreanParticle(corpStripped.replace(/[.,;:()[\]·/]+$/g, ""));
    const compactStripped = stripped.replace(/\s+/g, "");
    const compactBase = compactStripped.replace(/(?:으)?로$/, "");
    if (
      stripped.length < 2 ||
      GENERIC_TENANT_CTX_RE.test(compactStripped) ||
      GENERIC_TENANT_CTX_RE.test(compactBase) ||
      /^(?:공실|명도|전세|월세|임대|매각|매매|철거|신축)(?:으)?로$/.test(compactStripped) ||
      GENERIC_TENANT_DESC_SUFFIX_RE.test(compactStripped) ||
      isAdminRegionOrStationToken(compactStripped) ||
      /(?:사옥|빌딩|타워|스퀘어|프라자|여관|모텔|호텔)$/.test(compactStripped) ||
      FLOOR_LIKE_TENANT_RE.test(compactStripped) ||
      LEASE_SHORTHAND_TENANT_RE.test(compactStripped) ||
      /^\d+(?:[,.\d]*)?(?:평|㎡|억|천|만|원|개월|년|대|분|m)?$/i.test(stripped) ||
      /^(?:보증금|임대료|월세|전세|관리비)/.test(stripped)
    ) {
      return;
    }
    const key = stripped.toLowerCase().replace(/\s+/g, "");
    if (seen.has(key)) return;
    seen.add(key);
    out.push(stripped);
  };

  let m: RegExpExecArray | null;

  // Pattern A: "<floor|boundary> (㈜)<brand> (등 )?(우량|유명|대형|핵심 )?(임차인|입점|임차 중|입주 중|단독 임차)"
  const TENANT_CTX_RE =
    /(?:^|[\s,(·/]|(?:B?\d+(?:\s*[~,-]\s*B?\d+)?\s*(?:F|층)(?:은|는|에)?\s*))((?:㈜|\(주\)|주식회사\s*)?[가-힣A-Za-z][가-힣A-Za-z0-9&]{1,18})\s*(?:등\s*)?(?:우량\s*|유명\s*|대형\s*|핵심\s*)?(?:임차인|입점|임차\s*중|입주\s*중|단독\s*임차)/g;
  while ((m = TENANT_CTX_RE.exec(text)) !== null) {
    addCandidate(m[1] || "");
  }

  // Pattern B: role-prefixed tenant ("임차인 달솜키친이 영업 중", "임차인 ㈜누리온텍과는 ...")
  const ROLE_TENANT_RE =
    /(?:임차인|세입자|입점사|입점업체|임차업체|사용처)\s*[:：]?\s*((?:㈜|\(주\)|주식회사\s*)?[가-힣A-Za-z][가-힣A-Za-z0-9&]{1,18})/g;
  while ((m = ROLE_TENANT_RE.exec(text)) !== null) {
    addCandidate(m[1] || "");
  }

  // Pattern C: floor + optional particle + optional directional qualifier + (㈜)brand + optional particle/short clause + lease/operation context
  const FLOOR_TENANT_RE =
    /(?:^|[\n,/·;(\s])(?:지하(?:\s*\d+)?(?:층)?(?:은|는|에는|에)?|B\d+(?:F|층)?(?:은|는|에는|에)?|\d+(?:\s*[~-]\s*\d+)?(?:층|F)(?:은|는|에는|에)?)\s+(?:(?:앞쪽|뒤쪽|전면|후면|좌측|우측|안쪽|바깥쪽|일부|나머지\s*반은?|나머지는?)\s+)?((?:㈜|\(주\)|주식회사\s*)?[가-힣A-Za-z][가-힣A-Za-z0-9&]{1,18})(?=\s*(?:(?:에서|에게|에|이랑|측이|측은|이|가|은|는|의|도|와|과)?[^\n,;/]{0,24})?(?:보증금|임대보증금|보\s*\d|월세|월\s*\d|전세|관리비|영업|운영|사용|쓰고|쓰는(?:\s*중)?|본사로|창고로|사무실로|매장으로|점포로|사옥으로|입점|임차|임대|직영|계약|렌트프리|무상\s*임대|첫해|매년|명도|만기|퇴거|승계|소송|버티|합의))/g;
  while ((m = FLOOR_TENANT_RE.exec(text)) !== null) {
    addCandidate(m[1] || "");
  }

  // Pattern D: standalone (㈜)brand + particle + operation/lease verb (catches "모루베이커리에서 운영", "유어핏랩이 보3천", "오르빗코리아에서 본사로 쓰는중", "태양종합상사가 창고로", "모아결의원에 임대")
  const VERB_TENANT_RE =
    /(?:^|[\n,/·;(\s])((?:㈜|\(주\)|주식회사\s*)?[가-힣A-Za-z][가-힣A-Za-z0-9&]{1,18})(?:에서|에게|에|이랑|이|가|은|는|의|도|와|과)\s*(?:운영|영업|사용|쓰고|쓰는(?:\s*중)?|본사로|창고로|사무실로|매장으로|점포로|사옥으로|입점|입주|임차|임대|직영|보증금|보\s*\d|월세|월\s*\d|전세|렌트프리|명도|퇴거|승계|계약|소송|버티)/g;
  while ((m = VERB_TENANT_RE.exec(text)) !== null) {
    addCandidate(m[1] || "");
  }

  // Pattern D2 (Claude T1-06 R7 & ChatGPT T1-01 R8): named shop/studio compounds with distinctive retail suffix (e.g. 청솔결헬스, 마루당구장, 별하태권도, 모아결의원)
  const NAMED_SHOP_SUFFIX_RE =
    /(?:^|[\n,/·;(\s])([가-힣A-Za-z][가-힣A-Za-z0-9]{1,12}(?:헬스|당구장|태권도|필라테스|베이커리|제과|공방|스튜디오|합주실|분식|인쇄|치과|약국|의원|세무회계|법무법인))(?=(?:에서|에게|에|이랑|이|가|은|는|의|도|와|과)?(?:[\s,./()·;\n]|$))/g;
  while ((m = NAMED_SHOP_SUFFIX_RE.exec(text)) !== null) {
    const cand = (m[1] || "").trim();
    if (cand.length >= 4 && !/^(?:병의원|생활편의|근린생활|전문직)/.test(cand)) {
      addCandidate(cand);
    }
  }

  // Pattern E: explicit corporate mark "(㈜|(주)|주식회사) <name>"
  const CORP_TENANT_RE =
    /(?:㈜|\(주\)|주식회사\s*)([가-힣A-Za-z][가-힣A-Za-z0-9&]{1,18})/g;
  while ((m = CORP_TENANT_RE.exec(text)) !== null) {
    addCandidate(m[1] || "");
  }

  return out;
}

function isOverlapping(
  start: number,
  end: number,
  ranges: ReadonlyArray<readonly [number, number]>,
): boolean {
  return ranges.some(([rStart, rEnd]) => start < rEnd && end > rStart);
}

/**
 * Detects sensitive identifiers inside a broker's private raw memo so the
 * Hyper-Essentialism Memo Vault (AD-05) can display clickable redaction chips
 * instead of verbose privacy disclaimers.
 *
 * Reuses `validateBlindPoints` from `blind-guard.ts` so generic building terms
 * (`근생빌딩`, `꼬마빌딩`) and whitelist metrics (`도보 3분`, `3.1%`, `120평`)
 * never produce false positives.
 */
export function extractMemoRedactionChips(
  memoText: string,
  releasedKeys?: ReadonlySet<string>,
): MemoRedactionChip[] {
  const source = (memoText || "").trim();
  if (!source) return [];

  const chips: MemoRedactionChip[] = [];
  const seenKeys = new Set<string>();
  const phoneRanges: Array<readonly [number, number]> = [];
  const consumedRanges: Array<readonly [number, number]> = [];

  const OWNER_STOP_RE =
    /^(?:비공개|연락처|전화|번호|정보|메모|조건|사항|직접|협의|동의|책임|부담|진행|완료|예정|가능|불가|포함|제외|기준|방식|비용|일정|협조|승계|인도|명도|매각|매도|매수|계약|측|쪽|소유|명의|부재|거주|거주중|사용|사용중|직접사용|직영|입주중|운영중|영업중|본인|단독|공동|전속|법인|개인|임대|보유|소유주|소유자|건물주|토지주|주인|임대인|매도인|사장님|대표님|원장님|회장님|가까움|인접함|반은|반만)$/;

  const pushChip = (kind: MemoRedactionKind, rawToken: string) => {
    if (chips.length >= MAX_REDACTION_CHIPS) return;
    let token = rawToken.trim().replace(/[.,;)]+$/, "");
    if (kind === "building" || kind === "tenant" || kind === "owner") {
      token = stripTrailingKoreanParticle(token);
    }
    if (!token || token.length < 2) return;
    const compact = token.replace(/\s+/g, "");
    if (kind === "phone" && token.replace(/\D/g, "").length < 7) return;
    if (kind === "owner" && OWNER_STOP_RE.test(compact)) return;
    if (
      kind === "tenant" &&
      (GENERIC_TENANT_CTX_RE.test(compact) ||
        GENERIC_TENANT_DESC_SUFFIX_RE.test(compact) ||
        FLOOR_LIKE_TENANT_RE.test(compact) ||
        LEASE_SHORTHAND_TENANT_RE.test(compact))
    ) {
      return;
    }
    const key = `${kind}:${kind === "phone" ? token.replace(/\D/g, "") : compact.toLowerCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    chips.push({
      key,
      kind,
      kindLabel: KIND_LABELS[kind],
      token,
      active: !releasedKeys?.has(key),
    });
  };

  // 1. Phone numbers (highest priority so jibun regex skips phone segments)
  PHONE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PHONE_RE.exec(source)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    phoneRanges.push([start, end]);
    consumedRanges.push([start, end]);
    pushChip("phone", m[0]);
  }

  // 2. Road-address building numbers (e.g. 테헤란로 152, 서초대로 9982, 잔다리로 48)
  // Exclude generic road width notations ("도로 4m") and bare unit particles ("10대로 2028"), NEVER real "서초대로 9982"!
  const BARE_UNIT_PARTICLE_RE = /^(?:억|천|만|원|평|㎡|년|개월|일|대|층|호)으?로$/;
  ROAD_ADDR_RE.lastIndex = 0;
  while ((m = ROAD_ADDR_RE.exec(source)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (isOverlapping(start, end, phoneRanges)) continue;
    const roadPrefix = m[0].replace(/\s*\d+(?:-\d+)?$/, "").trim();
    if (GENERIC_ROAD_NOUN_RE.test(roadPrefix)) continue;
    const prevSlice = source.slice(Math.max(0, start - 6), start);
    if (
      /\d\s*(?:억|천|만|원|평|㎡|년|개월|일|대|층|호)으?로$/.test(roadPrefix) ||
      (/\d\s*$/.test(prevSlice) && BARE_UNIT_PARTICLE_RE.test(roadPrefix))
    ) {
      continue;
    }
    if (/^\s*(?:길|m|㎡|미터|차선|차로|폭|번\s*출구|출구)/i.test(source.slice(end))) continue;
    consumedRanges.push([start, end]);
    pushChip("jibun", m[0]);
  }

  // 3. Parcel/jibun numbers (e.g. 823-24, 산 12-3, 117-3번지)
  JIBUN_RE.lastIndex = 0;
  while ((m = JIBUN_RE.exec(source)) !== null) {
    const token = m[0];
    const start = m.index;
    const end = start + token.length;
    if (isOverlapping(start, end, consumedRanges)) continue;
    if (DATE_PREFIX_RE.test(token.replace(/번지$/, ""))) continue;
    // Skip short floor/ratio patterns like "1-3층" or "2-1호"
    const afterChar = source.slice(end, end + 1);
    if (afterChar === "층" || afterChar === "호") continue;
    pushChip("jibun", token);
  }

  // 4. Building names & tenant brands via SSOT blind-guard (preserves whitelist)
  // Expand substring hits (e.g. "무신사" inside "무신사스튜디오") to full contiguous compound tokens.
  const expandCompoundToken = (kw: string): string => {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const mExpand = source.match(new RegExp(`[가-힣A-Za-z0-9]{0,12}${escaped}[가-힣A-Za-z0-9]{0,12}`));
    if (mExpand && mExpand[0].length <= 24) {
      const cleaned = stripTrailingKoreanParticle(
        mExpand[0]
          .replace(/(?:입점|사용|임차|운영|직영|명의)$/, "")
          .trim(),
      );
      if (cleaned.length >= kw.length) return cleaned;
    }
    return stripTrailingKoreanParticle(kw);
  };
  const blindResult = validateBlindPoints([source]);
  for (const v of blindResult.violations) {
    const rawKw = (v.keyword || "").trim();
    if (!rawKw || rawKw === "조합 단서") continue;
    const kw = expandCompoundToken(rawKw);
    const reasonText = v.reason || "";
    const isOwnerLike =
      /(?:소유주|소유자|건물주|토지주|매도인|임대인|대표자|성명|개인정보)/.test(
        `${rawKw} ${reasonText}`,
      );
    const isBuildingSuffixLike =
      /(?:사옥|빌딩|타워|스퀘어|프라자|플라자|여관|모텔|호텔)$/.test(
        kw.replace(/\s+/g, ""),
      );
    if (/전화|연락처|핸드폰|휴대폰/.test(reasonText)) {
      pushChip("phone", rawKw);
    } else if (isOwnerLike) {
      const strippedPrefix = rawKw
        .replace(/^(?:주인|소유주|소유자|건물주|토지주|지주|임대인|매도인)\s*[:：]?\s*/, "")
        .trim();
      const withoutHonorific = strippedPrefix
        .replace(/\s*(?:원장|회장|대표|사장|여사|선생|씨|님)$/, "")
        .trim();
      const strippedOwner = withoutHonorific.length >= 2 ? withoutHonorific : strippedPrefix;
      if (strippedOwner && !OWNER_STOP_RE.test(strippedOwner.replace(/\s+/g, ""))) {
        pushChip("owner", strippedOwner);
      }
    } else if (/지번|번지|도로명|주소/.test(reasonText)) {
      pushChip("jibun", rawKw);
    } else if (isBuildingSuffixLike) {
      pushChip("building", kw);
    } else if (/임차|브랜드|상호|프랜차이즈|테넌트|입점/.test(reasonText)) {
      pushChip("tenant", kw);
    } else if (/건물|빌딩|타워|고유명|명칭/.test(reasonText)) {
      pushChip("building", kw);
    }
  }

  // 5. Explicit owner/landlord names (individuals + corporate holding companies) — classify as "owner"
  const OWNER_CORP_SUFFIX_SRC =
    "(?:홀딩스|파트너스|자산운용|인베스트먼트|에셋|개발|건설|산업|기업|그룹|컴퍼니|코퍼레이션|투자|디앤씨|디엔씨|프롭티|리츠|재단)";
  const OWNER_NAME_RE =
    /(?:주인|소유주|소유자|건물주|토지주|지주|임대인|매도인|(?:원장|대표|회장|사장)님?)[ \t]*[:：]?[ \t]*([가-힣A-Za-z0-9]{2,15}(?:[ \t]*(?:홀딩스|파트너스|자산운용|인베스트먼트|에셋|개발|건설|산업|기업|그룹|원장|회장|대표|사장|여사|선생|씨|님))?)(?=[ \t]*(?:[/·,(:\-]|01[016789]|02|0[3-6][1-5]|연락처|전화|핸드폰|휴대폰|소유|보유|명의|측|은|는|이|가|와|과|의|$|\n))/g;
  while ((m = OWNER_NAME_RE.exec(source)) !== null) {
    const rawTrim = (m[1] || "").trim();
    const withoutHonorific = rawTrim
      .replace(/\s*(?:원장|회장|대표|사장|여사|선생|씨|님)$/, "")
      .trim();
    const rawTok = withoutHonorific.length >= 2 ? withoutHonorific : rawTrim;
    const isCorp = new RegExp(`${OWNER_CORP_SUFFIX_SRC}$`).test(rawTok);
    const maxLen = isCorp ? 15 : 6;
    if (rawTok.length >= 2 && rawTok.length <= maxLen && !OWNER_STOP_RE.test(rawTok)) {
      pushChip("owner", rawTok);
    }
  }
  const OWNER_CORP_STANDALONE_RE = new RegExp(
    `(?:^|[\\s,(·/])([가-힣A-Za-z0-9]{2,12}${OWNER_CORP_SUFFIX_SRC})(?=\\s*(?:소유|보유|명의|매도|매각|측|법인|은|는|이|가|의|와|과|[,/·\\n]|$))`,
    "g",
  );
  while ((m = OWNER_CORP_STANDALONE_RE.exec(source)) !== null) {
    const corpTok = (m[1] || "").trim();
    if (corpTok.length >= 4 && !OWNER_STOP_RE.test(corpTok)) {
      pushChip("owner", corpTok);
    }
  }
  const OWNER_BRACKET_NAME_RE =
    /\[(?:주인|소유주|건물주|토지주|매도인)[^\n\]]{0,20}\]\s*[:：-]?\s*([가-힣]{2,4}(?:원장|회장|대표|사장|여사|선생|씨|님)?)(?=\s*(?:[/·,(:\-]|01[016789]|02|0[3-6][1-5]|연락처|전화|핸드폰|휴대폰|$|\n))/g;
  while ((m = OWNER_BRACKET_NAME_RE.exec(source)) !== null) {
    const rawName = (m[1] || "").trim();
    const stripped = rawName.replace(/(?:원장|회장|대표|사장|여사|선생|씨|님)$/, "").trim();
    const nameTok = stripped.length >= 2 ? stripped : rawName;
    if (nameTok.length >= 2 && !OWNER_STOP_RE.test(nameTok)) {
      pushChip("owner", nameTok);
    }
  }
  const OWNER_BEFORE_ROLE_RE =
    /([가-힣]{2,4}(?:원장|회장|대표|사장|여사|선생|씨))\s*(?:[/·,(:]\s*)?(?:01[016789]|02|0[3-6][1-5]|소유|보유|명의|건물주|토지주|연락처)/g;
  while ((m = OWNER_BEFORE_ROLE_RE.exec(source)) !== null) {
    const rawName = (m[1] || "").trim();
    const stripped = rawName.replace(/(?:원장|회장|대표|사장|여사|선생|씨)$/, "").trim();
    const nameTok = stripped.length >= 2 ? stripped : rawName;
    if (nameTok.length >= 2 && !OWNER_STOP_RE.test(nameTok)) pushChip("owner", nameTok);
  }
  const OWNER_BARE_BEFORE_VERB_RE =
    /(?:^|[ \t,(·/:：\n])([가-힣]{2,4})[ \t]+(?:소유|보유|명의|건물주|토지주|임대인|매도인)(?=[ \t]|[,/·.\n]|$)/g;
  while ((m = OWNER_BARE_BEFORE_VERB_RE.exec(source)) !== null) {
    const nameTok = (m[1] || "").trim();
    if (
      nameTok.length >= 2 &&
      !OWNER_STOP_RE.test(nameTok) &&
      !GENERIC_TENANT_CTX_RE.test(nameTok) &&
      !isAdminRegionOrStationToken(nameTok)
    ) {
      pushChip("owner", nameTok);
    }
  }

  // 5b. Existing building name before "건물 있음/철거" or "철거 후" (e.g. "금화장여관 건물 있음")
  const GENERIC_EXISTING_BLDG_RE =
    /^(?:기존|노후|구옥|단독|근생|상가|본|해당|현재|신축|철거|건물|다세대|다가구|주택|빌딩|상업|브랜드|스포츠|피트니스|메디컬|비즈니스)$/;
  const EXISTING_BLDG_RE =
    /(?:^|[\s,(·/])([가-힣A-Za-z0-9]{2,15})\s*(?:건물\s*(?:있음|존재|소재|철거)|철거\s*후)/g;
  while ((m = EXISTING_BLDG_RE.exec(source)) !== null) {
    const bTok = stripTrailingKoreanParticle((m[1] || "").trim());
    if (bTok.length >= 2 && !GENERIC_EXISTING_BLDG_RE.test(bTok) && !GENERIC_TENANT_CTX_RE.test(bTok)) {
      pushChip("building", bTok);
    }
  }
  // 5c. Spaced proper building/facility name (e.g. "별하온 스포츠센터", "해온누리 스포츠센터는")
  // Claude T1-08 (R7): Exclude floor prefixes ("B1 스포츠센터", "지하 스포츠센터", "1층 스포츠센터")
  const SPACED_FACILITY_BLDG_RE =
    /(?:^|[\s,(·/:：])([가-힣A-Za-z0-9]{2,12})\s+(스포츠센터|피트니스센터|메디컬센터|브랜드사옥|비즈니스센터)(?=(?:이라고|라고|은|는|이|가|을|를|의|에서|로|으로|와|과|도)?(?:[\s,(·/.]|$))/g;
  while ((m = SPACED_FACILITY_BLDG_RE.exec(source)) !== null) {
    const prefix = stripTrailingKoreanParticle((m[1] || "").trim());
    const facility = (m[2] || "").trim();
    if (
      prefix.length >= 2 &&
      !/^B?\d+(?:\s*[~,-]\s*B?\d+)?(?:F|층)?$/i.test(prefix) &&
      !/^(?:지하(?:\d+층?)?|지상(?:\d+층?)?|전층|옥상|루프탑)$/i.test(prefix) &&
      !GENERIC_EXISTING_BLDG_RE.test(prefix) &&
      !GENERIC_TENANT_CTX_RE.test(prefix) &&
      !isAdminRegionOrStationToken(prefix)
    ) {
      pushChip("building", `${prefix} ${facility}`);
    }
  }
  // 5d. Building role prefix followed by proper name (e.g. "브랜드사옥 모노그라운드 매각")
  const PREFIX_ROLE_BLDG_RE =
    /(?:^|[\s,(·/:：])(?:브랜드사옥|단독사옥|사옥|건물|빌딩)\s+([가-힣A-Za-z0-9]{2,15})(?=\s*(?:매각|매매|임대|인수|소재|위치|전층|신축|철거|[,/·.\n]|$))/g;
  while ((m = PREFIX_ROLE_BLDG_RE.exec(source)) !== null) {
    const bTok = stripTrailingKoreanParticle((m[1] || "").trim());
    if (
      bTok.length >= 2 &&
      !GENERIC_EXISTING_BLDG_RE.test(bTok) &&
      !GENERIC_TENANT_CTX_RE.test(bTok) &&
      !ADMIN_REGION_OR_STATION_RE.test(bTok)
    ) {
      pushChip("building", bTok);
    }
  }
  // 5e. Proper compound building names ending with 사옥 (e.g. "루미엘사옥", "별누리브랜드사옥") — exclude generic role nouns
  const GENERIC_SAOK_RE =
    /^(?:단독사옥|브랜드사옥|전층사옥|본사사옥|통임대사옥|자가사옥|임대사옥|직영사옥|입주사옥|즉시입주사옥|명도사옥|인도사옥|코너사옥|대형사옥|중소형사옥|소형사옥|사옥형|사옥용|신축사옥|구축사옥|리모델링사옥|복합사옥|도심사옥)$/;
  const PROPER_SAOK_RE =
    /(?:^|[\s,(·/:：])([가-힣A-Za-z][가-힣A-Za-z0-9]{1,14}사옥)(?=(?:에서|으로|부터|까지|[은는이가을를의에로과와도만·,/])|[^\w가-힣]|$)/g;
  while ((m = PROPER_SAOK_RE.exec(source)) !== null) {
    const sTok = (m[1] || "").trim();
    if (
      sTok.length >= 4 &&
      !GENERIC_SAOK_RE.test(sTok) &&
      !GENERIC_TENANT_CTX_RE.test(sTok)
    ) {
      pushChip("building", sTok);
    }
  }

  // 6. Contextual non-dictionary tenant brands in broker memos
  for (const tenantName of extractMemoTenantNames(source)) {
    pushChip("tenant", tenantName);
  }

  // Deduplicate same-kind substring overlaps (e.g. "395-12" inside "서교동 395-12 외 1필지")
  // and drop bare numeric prefix tokens like "010" when already covered by a full phone chip (ChatGPT T1-05).
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");
  const phoneDigitsList = chips
    .filter((c) => c.kind === "phone")
    .map((c) => c.token.replace(/\D/g, ""))
    .filter((d) => d.length >= 7);
  return chips.filter((chip, idx) => {
    const compactTok = chip.token.replace(/\s+/g, "");
    if (/^\d{2,4}$/.test(compactTok) && phoneDigitsList.some((pd) => pd.includes(compactTok))) {
      return false;
    }
    return !chips.some(
      (other, otherIdx) =>
        otherIdx !== idx &&
        other.kind === chip.kind &&
        norm(other.token).length > norm(chip.token).length &&
        norm(other.token).includes(norm(chip.token)),
    );
  });
}

export interface RedactionEntitiesInput {
  tenants?: ReadonlyArray<string>;
  buildingNames?: ReadonlyArray<string>;
  addresses?: ReadonlyArray<string>;
  ownerContacts?: ReadonlyArray<string>;
  owners?: ReadonlyArray<string>;
  roadNames?: ReadonlyArray<string>;
}

/**
 * Client-safe SSOT for editor redaction chips, pre-send confirmation sheet, and server publish gate:
 * starts from deterministic `extractMemoRedactionChips` and appends deduplicated tokens
 * from `extraEntities` (LLM Strict JSON union) with zero server-only `@/ai/*` imports.
 */
export function buildRedactionChipsWithEntities(
  memoText: string,
  extraEntities?: RedactionEntitiesInput | null,
  releasedKeys?: ReadonlySet<string>,
): MemoRedactionChip[] {
  const base = extractMemoRedactionChips(memoText, releasedKeys);
  if (!extraEntities) return base;

  const out: MemoRedactionChip[] = [...base];
  const seenKeys = new Set(base.map((c) => c.key));
  const normalizeKey = (s: string) =>
    stripTrailingKoreanParticle(String(s || "").trim()).toLowerCase().replace(/\s+/g, "");
  const seenNormByKind = new Set(
    base.map((c) => `${c.kind}:${c.kind === "phone" ? c.token.replace(/\D/g, "") : normalizeKey(c.token)}`),
  );

  const appendList = (list: ReadonlyArray<string> | undefined, kind: MemoRedactionKind) => {
    if (!Array.isArray(list)) return;
    for (const raw of list) {
      if (out.length >= 24) break;
      if (typeof raw !== "string") continue;
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const cleaned =
        kind === "tenant" || kind === "building" || kind === "owner"
          ? stripTrailingKoreanParticle(trimmed)
          : trimmed;
      const compact = cleaned.replace(/\s+/g, "");
      if (kind === "phone") {
        if (cleaned.replace(/\D/g, "").length < 7) continue;
      } else {
        if (cleaned.length < 2) continue;
        if (
          kind === "tenant" &&
          (GENERIC_TENANT_CTX_RE.test(compact) ||
            GENERIC_TENANT_DESC_SUFFIX_RE.test(compact) ||
            FLOOR_LIKE_TENANT_RE.test(compact) ||
            LEASE_SHORTHAND_TENANT_RE.test(compact) ||
            isAdminRegionOrStationToken(compact))
        ) {
          continue;
        }
        if (kind === "building" && (GENERIC_TENANT_CTX_RE.test(compact) || isAdminRegionOrStationToken(compact))) {
          continue;
        }
        if (kind === "owner" && GENERIC_TENANT_CTX_RE.test(compact)) {
          continue;
        }
      }
      const normTok = kind === "phone" ? cleaned.replace(/\D/g, "") : normalizeKey(cleaned);
      if (!normTok) continue;
      const dedupeKey = `${kind}:${normTok}`;
      const chipKey = `${kind}:${cleaned}`;
      if (seenKeys.has(chipKey) || seenNormByKind.has(dedupeKey)) continue;
      seenKeys.add(chipKey);
      seenNormByKind.add(dedupeKey);
      out.push({
        key: chipKey,
        kind,
        kindLabel: KIND_LABELS[kind],
        token: cleaned,
        active: !releasedKeys?.has(chipKey),
      });
    }
  };

  appendList(extraEntities.addresses, "jibun");
  // Claude T1-08 (R10) + IMP-039: Redact local '~길' streets (연무장길, 테헤란로25길) and numbered roads (서초대로 9982),
  // NEVER bare major arterial boulevards without numbers (서초대로, 강남대로).
  const numberedRoadNames = Array.isArray(extraEntities.roadNames)
    ? extraEntities.roadNames.filter(
        (r) => typeof r === "string" && (/\d/.test(r) || /길$/.test(r.trim())),
      )
    : undefined;
  appendList(numberedRoadNames, "jibun");
  appendList(extraEntities.ownerContacts, "phone");
  appendList(extraEntities.owners, "owner");
  appendList(extraEntities.buildingNames, "building");
  appendList(extraEntities.tenants, "tenant");

  const phoneDigits = out
    .filter((c) => c.kind === "phone")
    .map((c) => c.token.replace(/\D/g, ""))
    .filter((d) => d.length >= 7);
  const normDedup = (s: string) => s.toLowerCase().replace(/\s+/g, "");
  return out.filter((c, idx) => {
    const compact = c.token.replace(/\s+/g, "");
    if (/^\d{2,4}$/.test(compact) && phoneDigits.some((pd) => pd.includes(compact))) {
      return false;
    }
    // ChatGPT T1-01 & Claude T1-08 (R10): Merge shorter prefix/substring tokens into the longest match of the same kind
    // (e.g. "온누리봄치" -> "온누리봄치과", "누리빛스포츠" -> "누리빛스포츠센터", "9875-92" -> "서초동 9875-92")
    const myNorm = normDedup(c.token);
    return !out.some(
      (other, otherIdx) =>
        otherIdx !== idx &&
        other.kind === c.kind &&
        normDedup(other.token).length > myNorm.length &&
        normDedup(other.token).includes(myNorm),
    );
  });
}

function selectKoreanSubjectJosa(word: string): "이" | "가" {
  const clean = String(word || "").trim().replace(/[^가-힣0-9A-Za-z]/g, "");
  const last = clean.charCodeAt(clean.length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) {
    return (last - 0xac00) % 28 !== 0 ? "이" : "가";
  }
  if (/[013678]$/.test(clean)) return "이";
  return "가";
}

/**
 * Client-safe mirror of server publish content gate (Claude T1-07 / T1-01):
 * catches extracted memo tenants/buildings/owners/roads/phones, inline tenant phrases,
 * exact lease amounts, narrow areas, and duplicate points directly in editor & PreSend sheet.
 */
export function scanClientCard4BlindViolations(params: {
  headline?: string | null;
  points?: readonly (string | null | undefined)[] | null;
  region?: string | null;
  area?: string | null;
  areaMode?: "exact" | "band" | "hidden" | null;
  landAreaPyung?: number | null;
  gfaPyung?: number | null;
  memoText?: string | null;
  extraEntities?: RedactionEntitiesInput | null;
}): BlindViolation[] {
  const violations: BlindViolation[] = [];
  const rawPts = Array.isArray(params.points) ? params.points : [];
  const entries: Array<{ text: string; pointIndex: number }> = [];
  rawPts.forEach((p, idx) => {
    const s = typeof p === "string" ? p.trim() : "";
    if (s) entries.push({ text: s, pointIndex: idx });
  });
  const headline = typeof params.headline === "string" ? params.headline.trim() : "";
  if (headline) entries.push({ text: headline, pointIndex: 3 });

  // 1. Duplicate non-empty points (Claude T1-01)
  const seenPts = new Map<string, number>();
  for (let i = 0; i < rawPts.length; i++) {
    const s = typeof rawPts[i] === "string" ? rawPts[i]!.trim() : "";
    if (!s) continue;
    const key = s.replace(/\s+/g, "");
    if (seenPts.has(key)) {
      violations.push({
        pointIndex: i,
        pointText: s,
        keyword: s,
        reason: "같은 문장이 장점 2곳 이상에 중복되어 발행할 수 없습니다.",
        severity: "error",
      });
    } else {
      seenPts.set(key, i);
    }
  }

  // 2. Memo redaction chips + extra entities + inline tenant patterns
  const chips = buildRedactionChipsWithEntities(params.memoText || "", params.extraEntities);
  const inlineTenants = entries.flatMap((e) => extractMemoTenantNames(e.text));
  const regionNorms = new Set(
    String(params.region || "")
      .split(/\s+/)
      .map((t) => stripTrailingKoreanParticle(t).toLowerCase().replace(/\s+/g, ""))
      .filter((t) => t.length >= 2),
  );
  const checkToken = (
    token: string,
    kindLabel: string,
    mode: "stem" | "digits" | "substring",
  ) => {
    const clean = token.trim();
    const norm =
      mode === "digits"
        ? clean.replace(/\D/g, "")
        : stripTrailingKoreanParticle(clean).toLowerCase().replace(/\s+/g, "");
    if (norm.length < (mode === "digits" ? 7 : 2)) return;
    if (mode !== "digits" && regionNorms.has(norm)) return;
    for (const entry of entries) {
      const matched =
        mode === "digits"
          ? entry.text.replace(/\D/g, "").includes(norm)
          : entry.text.toLowerCase().replace(/\s+/g, "").includes(norm);
      if (matched) {
        const josa = selectKoreanSubjectJosa(clean);
        violations.push({
          pointIndex: entry.pointIndex,
          pointText: entry.text,
          keyword: clean,
          reason: `비공개 ${kindLabel}(${clean})${josa} 공개 문구에 포함되어 발행할 수 없습니다.`,
          severity: "error",
        });
        break;
      }
    }
  };
  for (const chip of chips) {
    if (!chip.active) continue;
    checkToken(
      chip.token,
      chip.kindLabel,
      chip.kind === "phone" ? "digits" : chip.kind === "jibun" ? "substring" : "stem",
    );
  }
  for (const t of inlineTenants) {
    checkToken(t, "임차인 상호", "stem");
  }

  // 3. Exact lease amounts & narrow/exact areas
  for (const entry of entries) {
    for (const hit of findExactLeaseAmountLeakages(entry.text)) {
      violations.push({
        pointIndex: entry.pointIndex,
        pointText: entry.text,
        keyword: hit,
        reason: `정확한 임대 금액(${hit})은 구간 형태로 적어야 합니다(예: 월 200만원대, 전세 1억 미만).`,
        severity: "error",
      });
    }
    if (params.areaMode !== "exact") {
      for (const hit of findNarrowOrExactAreaLeakages(entry.text, {
        area: params.area || undefined,
        areaMode: params.areaMode ?? undefined,
        landAreaPyung: params.landAreaPyung ?? null,
        gfaPyung: params.gfaPyung ?? null,
      })) {
        violations.push({
          pointIndex: entry.pointIndex,
          pointText: entry.text,
          keyword: hit,
          reason: `공개 면적 구간보다 좁거나 정확한 면적(${hit})은 문구에 적을 수 없습니다.`,
          severity: "error",
        });
      }
    }
  }

  // Dedupe
  const out: BlindViolation[] = [];
  const seen = new Set<string>();
  for (const v of violations) {
    const k = `${v.pointIndex}:${v.keyword ?? v.reason}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}
