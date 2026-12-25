/**
 * 중개인 현장 메모에서 소유주(매도인) 연락처를 추출한다.
 * - 헌법 §1 (v1.1): 딜카드·OG에서는 항상 차단, Web IM·PPTX에서는 기본 공개
 *   (중개인이 `hideOwnerContact` 또는 `동까지만 비공개` 선택 시 숨김).
 * - 중개사 본인 번호와 카나리 토큰(TEST-PRIVATE-*, QA-*)이 포함된 줄의 번호는 제외한다.
 */

export interface SellerContact {
  label: string;
  phone: string;
}

const PHONE_RE = /(?:\+?82[- ]?)?0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}/g;
const CANARY_LINE_RE = /TEST-PRIVATE-|QA-[A-Z0-9-]+/i;
const LABEL_BEFORE_RE = /(소유주|건물주|매도인|[가-힣]{1,3}(?:사장|대표|원장|회장|이사장|전무|상무|이사|부장)님?)\s*$/;

function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

function normalizeKoreanPhone(raw: string): string {
  let digits = digitsOnly(raw);
  if (digits.startsWith("82") && digits.length >= 11) {
    digits = `0${digits.slice(2)}`;
  }
  if (digits.startsWith("02")) {
    if (digits.length === 9) return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
    if (digits.length === 10) return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  }
  return raw.trim();
}

export function normalizePhoneDigitsForCompare(value: string | null | undefined): string {
  let digits = digitsOnly(String(value ?? ""));
  if (digits.startsWith("82") && digits.length >= 11) {
    digits = `0${digits.slice(2)}`;
  }
  return digits;
}

export function extractSellerContactFromMemo(
  memo: string | null | undefined,
  brokerPhones: ReadonlyArray<string | null | undefined> = [],
): SellerContact | null {
  if (!memo || !memo.trim()) return null;

  const brokerDigits = new Set(
    brokerPhones
      .map((p) => normalizePhoneDigitsForCompare(p))
      .filter((d) => d.length >= 8),
  );

  const lines = memo.split(/\r?\n/);
  for (const line of lines) {
    if (CANARY_LINE_RE.test(line)) continue;
    PHONE_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = PHONE_RE.exec(line)) !== null) {
      const rawPhone = match[0];
      const compareDigits = normalizePhoneDigitsForCompare(rawPhone);
      if (compareDigits.length < 8) continue;
      if (brokerDigits.has(compareDigits)) continue;

      const beforeStart = Math.max(0, match.index - 12);
      const before = line.slice(beforeStart, match.index);
      const labelMatch = before.match(LABEL_BEFORE_RE);
      const label = labelMatch ? labelMatch[1].trim() : "소유주";
      return {
        label,
        phone: normalizeKoreanPhone(rawPhone),
      };
    }
  }
  return null;
}

export function readSellerContactFromBody(
  body: Record<string, unknown> | null | undefined,
): SellerContact | null {
  if (!body || typeof body !== "object") return null;
  const raw = body.sellerContact;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const phone = typeof obj.phone === "string" ? obj.phone.trim() : "";
  if (!phone) return null;
  const label = typeof obj.label === "string" && obj.label.trim() ? obj.label.trim() : "소유주";
  return { label, phone: normalizeKoreanPhone(phone) };
}
