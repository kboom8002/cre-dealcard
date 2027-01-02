/**
 * Pure client+server SSOT guard for rent-free extraction from free-text lease notes.
 * Prevents partial/deferred warning notes on whole-building summary rows
 * (e.g. "일부 층 렌트프리 조건 있음(층별 입력 시 반영)") from falsely deducting 1 month of rent.
 */

export const DEFERRED_OR_UNALLOCATED_RENT_FREE_RE =
  /(?:일부\s*(?:층|호실)[^\n.;]{0,25}(?:렌트\s*프리|무상\s*임대|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)|층별\s*입력\s*시\s*반영|신규\s*임차[^\n.;]{0,28}(?:렌트\s*프리|무상\s*임대|rent[\s-]*free|\bR\/?F\b)[^\n.;]{0,20}(?:협의|제시)|공실[^\n.;]{0,24}(?:렌트\s*프리|무상\s*임대|rent[\s-]*free|\bR\/?F\b)[^\n.;]{0,20}(?:협의|제시)|(?:렌트\s*프리|무상\s*임대|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)\s*(?:없음|없다|제외|아님|미적용|해당\s*없음|0\s*개월))/i;

export const WHOLE_BUILDING_SUMMARY_FLOOR_RE =
  /^(?:전층\s*합계|전체\s*합계|합계|전체|전층|건물\s*전체|총계)$/i;

export const RF_CUE_RE =
  /(?:렌트\s*프리|무상\s*(?:임대|기간|종료|적용)|일회성\s*무상|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)/i;

export const RF_END_DATE_RE =
  /((?:(?:20)?\d{2}\s*[년.]\s*)?\d{1,2}\s*월(?:\s*(?:말|초|중순|\d{1,2}\s*일))?\s*(?:까지|종료)?|(?:20)?\d{2}[-./]\d{1,2}[-./]\d{1,2}\s*(?:까지|종료)?)/;

/**
 * Distinguishes one-time / first-year / fixed-end-date rent-free notes from recurring annual rent-free.
 */
export function isOneTimeOrFirstYearRentFreeNote(note: string | null | undefined): boolean {
  const text = String(note ?? '').trim();
  if (!text || !RF_CUE_RE.test(text)) return false;
  if (/(?:매년|매\s*년|연간\s*반복)/.test(text)) return false;
  if (/(?:최초|첫\s*해|입주\s*첫\s*해|1\s*회(?:성)?|일회성|한시|잔여\s*\d+\s*개월|초기\s*\d+\s*개월)/.test(text)) {
    return true;
  }
  return Boolean(extractRentFreeEndDateLabel(text));
}

/**
 * Extracts a normalized Korean/ISO end-date label from a rent-free note
 * (handles "2027년 2월 28일 일회성 무상 종료", "27년 4월 30일까지", "2027.02.28", "2월 말까지").
 */
export function extractRentFreeEndDateLabel(note: string | null | undefined): string | undefined {
  const text = String(note ?? '').trim();
  if (!text || !RF_CUE_RE.test(text)) return undefined;
  const fullKr = text.match(/((?:20)?\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일(?:\s*(?:까지|종료))?/);
  if (fullKr) {
    const yy = fullKr[1].length === 2 ? `20${fullKr[1]}` : fullKr[1];
    return `${yy}년 ${Number(fullKr[2])}월 ${Number(fullKr[3])}일까지`;
  }
  const iso = text.match(/((?:20)?\d{2})[-./](\d{1,2})[-./](\d{1,2})(?:\s*(?:까지|종료))?/);
  if (iso) {
    const yy = iso[1].length === 2 ? `20${iso[1]}` : iso[1];
    return `${yy}년 ${Number(iso[2])}월 ${Number(iso[3])}일까지`;
  }
  const ymEnd = text.match(/((?:(?:20)?\d{2}\s*[년.]\s*)?\d{1,2}\s*월\s*(?:말|초|중순|\d{1,2}\s*일)?\s*까지)/);
  if (ymEnd) {
    return ymEnd[1].replace(/\s+/g, ' ').trim();
  }
  return undefined;
}

/**
 * When a one-time rent-free note specifies an end date WITHOUT an explicit "N개월" count
 * (e.g. "2027년 2월 28일 일회성 무상 종료"), estimates remaining free months from KST today (1..11, or 0 if already past).
 */
export function inferRemainingRentFreeMonthsFromEndDate(
  note: string | null | undefined,
  refDate?: Date,
): number {
  const text = String(note ?? '').trim();
  if (!text || !RF_CUE_RE.test(text)) return 0;
  if (DEFERRED_OR_UNALLOCATED_RENT_FREE_RE.test(text)) return 0;
  const now = refDate ?? new Date();
  const kstNow = new Date(now.getTime() + 9 * 3600_000);
  const refY = kstNow.getUTCFullYear();
  const refM = kstNow.getUTCMonth() + 1;
  const refD = kstNow.getUTCDate();
  const refUtcMs = Date.UTC(refY, refM - 1, refD);

  let y: number | null = null;
  let mo: number | null = null;
  let day: number | null = null;

  const fullKr = text.match(/((?:20)?\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  const iso = !fullKr ? text.match(/((?:20)?\d{2})[-./](\d{1,2})[-./](\d{1,2})/) : null;
  const krMonthMal = !fullKr && !iso
    ? text.match(/(?:((?:20)?\d{2})\s*[년.]\s*)?(\d{1,2})\s*월\s*(말|\d{1,2}\s*일)?\s*(?:까지|종료)/)
    : null;

  if (fullKr) {
    y = fullKr[1].length === 2 ? 2000 + Number(fullKr[1]) : Number(fullKr[1]);
    mo = Number(fullKr[2]);
    day = Number(fullKr[3]);
  } else if (iso) {
    y = iso[1].length === 2 ? 2000 + Number(iso[1]) : Number(iso[1]);
    mo = Number(iso[2]);
    day = Number(iso[3]);
  } else if (krMonthMal) {
    y = krMonthMal[1]
      ? (krMonthMal[1].length === 2 ? 2000 + Number(krMonthMal[1]) : Number(krMonthMal[1]))
      : refY;
    mo = Number(krMonthMal[2]);
    if (krMonthMal[3] && /\d/.test(krMonthMal[3])) {
      day = Number(krMonthMal[3].replace(/\D/g, ''));
    } else {
      day = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    }
  }

  if (!y || !mo || !day || mo < 1 || mo > 12 || day < 1 || day > 31) return 0;
  const endUtcMs = Date.UTC(y, mo - 1, day);
  const diffDays = Math.ceil((endUtcMs - refUtcMs) / 86_400_000) + 1;
  if (diffDays <= 0) return 0;
  return Math.max(1, Math.min(11, Math.round(diffDays / 30)));
}

/**
 * Extracts explicit annual rent-free months (1..11) from a row/clause note.
 * Falls back to remaining months until end date when only a one-time end date is given.
 * Returns 0 when the note is a deferred/partial warning, references a single floor on a
 * whole-building summary row, or omits both an explicit month count and a valid end date.
 */
export function extractApplicableNoteRentFreeMonths(
  note: string | null | undefined,
  floorLabel?: string | null,
  refDate?: Date,
): number {
  const text = String(note ?? '').trim();
  if (!text) return 0;
  if (DEFERRED_OR_UNALLOCATED_RENT_FREE_RE.test(text)) return 0;
  if (!RF_CUE_RE.test(text)) return 0;

  const isWholeSummary = WHOLE_BUILDING_SUMMARY_FLOOR_RE.test(String(floorLabel ?? '').trim());
  if (
    isWholeSummary &&
    /(?:B?\d+\s*(?:F|층)|일부\s*(?:층|호실))/i.test(text) &&
    !/전\s*층\s*(?:렌트\s*프리|무상\s*임대|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)/i.test(text)
  ) {
    return 0;
  }

  const mm =
    text.match(/(?:렌트\s*프리|무상\s*(?:임대|기간)|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)\s*(?:매년|첫해|입주\s*첫해|연|1회|일회성)?\s*(\d{1,2}(?:\.\d+)?)\s*개월/i) ??
    text.match(/(?:(?:매년|첫해|입주\s*첫해|연|1회|일회성)\s*)?(\d{1,2}(?:\.\d+)?)\s*개월\s*(?:렌트\s*프리|무상\s*(?:임대|기간)|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)/i);
  if (mm) {
    const n = Number(mm[1]);
    if (Number.isFinite(n) && n > 0 && n <= 36) return Math.min(12, n);
  }
  return inferRemainingRentFreeMonthsFromEndDate(text, refDate);
}
