import { validateBlindPoints } from "@/lib/deal-card/blind-guard";

export type MemoRedactionKind = "jibun" | "phone" | "building" | "tenant";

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
  building: "건물명",
  tenant: "임차인",
};

const PHONE_RE = /(?:01[016789]|02|0[3-6][1-5])[-.\s]?\d{3,4}[-.\s]?\d{4}/g;
const JIBUN_RE = /(?:산\s*)?\d{1,4}-\d{1,4}(?:번지)?/g;
const ROAD_ADDR_RE = /(?:[가-힣0-9]+(?:로|길))\s+\d{1,4}(?:-\d{1,3})?/g;
const DATE_PREFIX_RE = /^(?:19|20)\d{2}-(?:0?[1-9]|1[0-2])$/;
const MAX_REDACTION_CHIPS = 20;

const GENERIC_ROAD_NOUN_RE =
  /^(?:도로|전면도로|인접도로|진입도로|접면도로|이면도로|광대로|중로|소로|세로|접도로|왕복도로|주도로|차도로|보도로)$/;

const PROTECTED_TENANT_NOUN_SUFFIX_RE =
  /(?:치과|내과|외과|안과|피부과|정형외과|산부인과|비뇨기과|이비인후과|소아과|상가|식당가|빌라)$/;

const PROTECTED_MEDICAL_STEM_RE =
  /(?:치|내|외|안|피부|정형외|산부인|비뇨기|이비인후|소아)$/;

const GENERIC_TENANT_CTX_RE =
  /^(?:카페|커피|음식점|식당|병원|의원|치과|약국|은행|편의점|사무실|오피스|근생|근린생활|상가|리테일|매장|점포|학원|전층|지하|지상|호실|우량|유명|대형|핵심|신규|기존|주요|복합|다업종|임대|명도|공실|자가|직영|프랜차이즈|앵커|소매점|브랜드|기업|법인|업체|임차|입점|입주|단독|현재|현행|일부|상위|하위|각층|본건|브랜드사옥|스포츠센터|피트니스센터|전세|월세|보증금|관리비|렌트프리|무상임대|합계|총액|매수자|건물주|매도인|상호|업종|비공개|미확인|확인중|전체|예정|협의|완료|영업|운영|계약|약정|만기|철거|신축|주차|승강기|엘리베이터|도로|대지|연면적|전용면적|토지|구성|장기|교체|유치|모집|승계|정보|수요|분산|선호|대상|확인|보호|다수|개인|목록|명부|현황|변동|세입자|임차인|입점사|입점업체|임차업체|사용처|있음|없음|보통|가능|불가|제외|포함)$/;

export function stripTrailingKoreanParticle(raw: string): string {
  const token = String(raw || "").trim();
  if (!token) return "";
  if (/(?:과는|와는)$/.test(token)) {
    const stem = token.slice(0, -2);
    if (token.endsWith("과는") && PROTECTED_MEDICAL_STEM_RE.test(stem)) {
      return `${stem}과`;
    }
    if (stem.length >= 2) {
      return stem;
    }
  }
  const twoChar = token.replace(/(?:에서는|에서|이랑|하고)$/, "");
  if (twoChar !== token && twoChar.length >= 2) {
    return twoChar;
  }
  if (PROTECTED_TENANT_NOUN_SUFFIX_RE.test(token)) {
    return token;
  }
  const oneChar = token.replace(/(?:은|는|이|가|을|를|와|과|랑)$/, "");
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
    const stripped = stripTrailingKoreanParticle(raw.trim().replace(/[.,;:()[\]·/]+$/g, ""));
    if (
      stripped.length < 2 ||
      GENERIC_TENANT_CTX_RE.test(stripped) ||
      /^B?\d+(?:\s*[~,-]\s*B?\d+)?(?:F|층)?$/i.test(stripped) ||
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

  // Pattern A: "<floor|boundary> <brand> (등 )?(우량|유명|대형|핵심 )?(임차인|입점|임차 중|입주 중|단독 임차)"
  const TENANT_CTX_RE =
    /(?:^|[\s,(·/]|(?:B?\d+(?:\s*[~,-]\s*B?\d+)?\s*(?:F|층)\s*))([가-힣A-Za-z][가-힣A-Za-z0-9&]{1,18})\s*(?:등\s*)?(?:우량\s*|유명\s*|대형\s*|핵심\s*)?(?:임차인|입점|임차\s*중|입주\s*중|단독\s*임차)/g;
  while ((m = TENANT_CTX_RE.exec(text)) !== null) {
    addCandidate(m[1] || "");
  }

  // Pattern B: role-prefixed tenant ("임차인 달솜키친이 영업 중", "임차인 별잎공방과는 ...")
  const ROLE_TENANT_RE =
    /(?:임차인|세입자|입점사|입점업체|임차업체|사용처)\s*[:：]?\s*([가-힣A-Za-z][가-힣A-Za-z0-9&]{1,18})/g;
  while ((m = ROLE_TENANT_RE.exec(text)) !== null) {
    addCandidate(m[1] || "");
  }

  // Pattern C: floor + brand + optional particle + lease/operation context
  const FLOOR_TENANT_RE =
    /(?:^|[\n,/·;(\s])(?:지하(?:\s*\d+)?(?:층)?(?:은|는|에)?|B\d+(?:F|층)?(?:은|는|에)?|\d+(?:\s*[~-]\s*\d+)?(?:층|F)(?:은|는|에)?)\s+([가-힣A-Za-z][가-힣A-Za-z0-9&]{1,18})(?=\s*(?:보증금|임대보증금|보\s*\d|월세|월\s*\d|전세|관리비|영업|운영|사용|입점|임차|직영|계약|렌트프리|무상\s*임대|첫해|매년|명도|만기))/g;
  while ((m = FLOOR_TENANT_RE.exec(text)) !== null) {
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

  const pushChip = (kind: MemoRedactionKind, rawToken: string) => {
    if (chips.length >= MAX_REDACTION_CHIPS) return;
    const token = rawToken.trim().replace(/[.,;)]+$/, "");
    if (!token || token.length < 2) return;
    const key = `${kind}:${token.toLowerCase().replace(/\s+/g, "")}`;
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

  // 2. Road-address building numbers (e.g. 테헤란로 152, 잔다리로 48)
  // Exclude generic road width notations like "도로 4m", "전면도로 6미터", "도로 2차선".
  ROAD_ADDR_RE.lastIndex = 0;
  while ((m = ROAD_ADDR_RE.exec(source)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (isOverlapping(start, end, phoneRanges)) continue;
    const roadPrefix = m[0].replace(/\s+\d+(?:-\d+)?$/, "").trim();
    if (GENERIC_ROAD_NOUN_RE.test(roadPrefix)) continue;
    if (/^\s*(?:m|㎡|미터|차선|차로|폭)/i.test(source.slice(end))) continue;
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
      const cleaned = mExpand[0]
        .replace(/(?:은|는|이|가|을|를|의|에|에서|로|으로|와|과|입점|사용|임차|운영|직영|명의)$/, "")
        .trim();
      if (cleaned.length >= kw.length) return cleaned;
    }
    return kw;
  };
  const blindResult = validateBlindPoints([source]);
  for (const v of blindResult.violations) {
    const rawKw = (v.keyword || "").trim();
    if (!rawKw || rawKw === "조합 단서") continue;
    const kw = expandCompoundToken(rawKw);
    const reasonText = v.reason || "";
    if (/전화|연락처|핸드폰|휴대폰/.test(reasonText)) {
      pushChip("phone", rawKw);
    } else if (/지번|번지|도로명|주소/.test(reasonText)) {
      pushChip("jibun", rawKw);
    } else if (/임차|브랜드|상호|프랜차이즈|테넌트|입점/.test(reasonText)) {
      pushChip("tenant", kw);
    } else if (/건물|빌딩|타워|고유명|명칭/.test(reasonText)) {
      pushChip("building", kw);
    }
  }

  // 5. Explicit owner/landlord contact person names adjacent to role keywords (e.g. "소유주 한원장 010-...", "소유주 김회장 / 02-555-0177", "[소유주 비공개 메모] 김회장 / 010-...")
  const OWNER_NAME_RE =
    /(?:주인|소유주|건물주|매도인|원장|대표|회장|사장)\s*[:：]?\s*([가-힣]{2,4}(?:원장|회장|대표|사장|님)?)(?=\s*(?:[/·,(:\-]|01[016789]|02|0[3-6][1-5]|연락처|전화|핸드폰|휴대폰|$|\n))/g;
  while ((m = OWNER_NAME_RE.exec(source)) !== null) {
    const nameTok = (m[1] || "").replace(/님$/, "").trim();
    if (nameTok.length >= 2 && !/^(?:비공개|연락처|전화|번호|정보|메모|조건|사항|직접|협의|동의)$/.test(nameTok)) {
      pushChip("phone", nameTok);
    }
  }
  const OWNER_BRACKET_NAME_RE =
    /\[(?:주인|소유주|건물주|매도인)[^\n\]]{0,20}\]\s*[:：-]?\s*([가-힣]{2,4}(?:원장|회장|대표|사장|님)?)(?=\s*(?:[/·,(:\-]|01[016789]|02|0[3-6][1-5]|연락처|전화|핸드폰|휴대폰|$|\n))/g;
  while ((m = OWNER_BRACKET_NAME_RE.exec(source)) !== null) {
    const nameTok = (m[1] || "").replace(/님$/, "").trim();
    if (nameTok.length >= 2 && !/^(?:비공개|연락처|전화|번호|정보|메모|조건|사항|직접|협의|동의)$/.test(nameTok)) {
      pushChip("phone", nameTok);
    }
  }
  const OWNER_BEFORE_ROLE_RE =
    /([가-힣]{2,4}(?:원장|회장|대표|사장))\s*(?:[/·,(:]\s*)?(?:01[016789]|02|0[3-6][1-5])/g;
  while ((m = OWNER_BEFORE_ROLE_RE.exec(source)) !== null) {
    const nameTok = (m[1] || "").trim();
    if (nameTok.length >= 2) pushChip("phone", nameTok);
  }

  // 6. Contextual non-dictionary tenant brands in broker memos
  for (const tenantName of extractMemoTenantNames(source)) {
    pushChip("tenant", tenantName);
  }

  // Deduplicate same-kind substring overlaps (e.g. "395-12" inside "서교동 395-12 외 1필지")
  // so multi-parcel or dong+jibun phrases are never double-counted as two separate items.
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");
  return chips.filter(
    (chip, idx) =>
      !chips.some(
        (other, otherIdx) =>
          otherIdx !== idx &&
          other.kind === chip.kind &&
          norm(other.token).length > norm(chip.token).length &&
          norm(other.token).includes(norm(chip.token)),
      ),
  );
}
