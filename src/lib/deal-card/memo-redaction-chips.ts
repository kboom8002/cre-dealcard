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
const MAX_REDACTION_CHIPS = 12;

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
  ROAD_ADDR_RE.lastIndex = 0;
  while ((m = ROAD_ADDR_RE.exec(source)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (isOverlapping(start, end, phoneRanges)) continue;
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

  // 5. Explicit owner/landlord contact person names adjacent to role keywords (e.g. "소유주 한원장 010-...", "소유주 김회장 / 02-555-0177")
  const OWNER_NAME_RE =
    /(?:주인|소유주|건물주|매도인|원장|대표|회장|사장)\s*[:：]?\s*([가-힣]{2,4}(?:원장|회장|대표|사장|님)?)(?=\s*(?:[/·,(:]|01[016789]|02|0[3-6][1-5]|$|\n))/g;
  while ((m = OWNER_NAME_RE.exec(source)) !== null) {
    const nameTok = (m[1] || "").replace(/님$/, "").trim();
    if (nameTok.length >= 2 && !/^(?:비공개|연락처|전화|번호|정보|메모|조건|사항)$/.test(nameTok)) {
      pushChip("phone", nameTok);
    }
  }
  const OWNER_BEFORE_ROLE_RE =
    /([가-힣]{2,4}(?:원장|회장|대표|사장))\s*(?:[/·,(:]\s*)?(?:01[016789]|02|0[3-6][1-5])/g;
  while ((m = OWNER_BEFORE_ROLE_RE.exec(source)) !== null) {
    const nameTok = (m[1] || "").trim();
    if (nameTok.length >= 2) pushChip("phone", nameTok);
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
