/**
 * Strips internal QA/test prefixes (e.g. `[GT-UAT-05]`, `[QA-R4]`, `[TEST]`, `[합성시험]`)
 * from broker-facing display titles across Home, IM, DealCards, and Inbox.
 */
export function stripInternalTestPrefix(raw?: string | null): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  return trimmed
    .replace(/^\[(?:합성시험|테스트|TEST|QA|GT-UAT|UAT)[^\]]*\]\s*/i, "")
    .trim();
}
