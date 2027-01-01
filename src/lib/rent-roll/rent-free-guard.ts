/**
 * Pure client+server SSOT guard for rent-free extraction from free-text lease notes.
 * Prevents partial/deferred warning notes on whole-building summary rows
 * (e.g. "일부 층 렌트프리 조건 있음(층별 입력 시 반영)") from falsely deducting 1 month of rent.
 */

export const DEFERRED_OR_UNALLOCATED_RENT_FREE_RE =
  /(?:일부\s*(?:층|호실)[^\n.;]{0,25}(?:렌트\s*프리|무상\s*임대|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)|층별\s*입력\s*시\s*반영|신규\s*임차[^\n.;]{0,28}(?:렌트\s*프리|무상\s*임대|rent[\s-]*free|\bR\/?F\b)[^\n.;]{0,20}(?:협의|제시)|공실[^\n.;]{0,24}(?:렌트\s*프리|무상\s*임대|rent[\s-]*free|\bR\/?F\b)[^\n.;]{0,20}(?:협의|제시)|(?:렌트\s*프리|무상\s*임대|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)\s*(?:없음|없다|제외|아님|미적용|해당\s*없음|0\s*개월))/i;

export const WHOLE_BUILDING_SUMMARY_FLOOR_RE =
  /^(?:전층\s*합계|전체\s*합계|합계|전체|전층|건물\s*전체|총계)$/i;

/**
 * Extracts explicit annual rent-free months (1..11) from a row/clause note.
 * Returns 0 when the note is a deferred/partial warning, references a single floor on a
 * whole-building summary row, or omits an explicit numeric month count.
 */
export function extractApplicableNoteRentFreeMonths(
  note: string | null | undefined,
  floorLabel?: string | null,
): number {
  const text = String(note ?? '').trim();
  if (!text) return 0;
  if (DEFERRED_OR_UNALLOCATED_RENT_FREE_RE.test(text)) return 0;
  if (!/렌트\s*프리|무상\s*임대|임대료\s*면제|rent[\s-]*free|\bR\/?F\b/i.test(text)) return 0;

  const isWholeSummary = WHOLE_BUILDING_SUMMARY_FLOOR_RE.test(String(floorLabel ?? '').trim());
  if (
    isWholeSummary &&
    /(?:B?\d+\s*(?:F|층)|일부\s*(?:층|호실))/i.test(text) &&
    !/전\s*층\s*(?:렌트\s*프리|무상\s*임대|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)/i.test(text)
  ) {
    return 0;
  }

  const mm =
    text.match(/(?:렌트\s*프리|무상\s*임대|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)\s*(?:매년|첫해|입주\s*첫해|연)?\s*(\d{1,2}(?:\.\d+)?)\s*개월/i) ??
    text.match(/(?:(?:매년|첫해|입주\s*첫해|연)\s*)?(\d{1,2}(?:\.\d+)?)\s*개월\s*(?:렌트\s*프리|무상\s*임대|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)/i);
  if (!mm) return 0;
  const n = Number(mm[1]);
  if (!Number.isFinite(n) || n <= 0 || n > 36) return 0;
  return Math.min(12, n);
}
