/**
 * src/lib/telemetry/pii-scrub.ts
 *
 * Pure non-PII scrubbing helper for client telemetry payloads.
 * Removes emails, Korean phone numbers, raw UUIDs/building IDs, and truncates long strings.
 */

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const KR_PHONE_RE = /(?:\+82[-.\s]?|0)(?:1[0-9]|2|[3-6][0-9])[-.\s]?\d{3,4}[-.\s]?\d{4}/g;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const BLD_ID_RE = /\bbld-[A-Za-z0-9_-]{3,}\b/gi;

export function scrubTelemetryText(raw: string | null | undefined, maxLen = 200): string {
  if (!raw) return "";
  return String(raw)
    .replace(EMAIL_RE, "[email]")
    .replace(KR_PHONE_RE, "[phone]")
    .replace(UUID_RE, "[id]")
    .replace(BLD_ID_RE, "[bld]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function sanitizeTelemetryRoute(raw: string | null | undefined): string {
  if (!raw) return "/";
  const base = String(raw).split("?")[0].split("#")[0].trim() || "/";
  return scrubTelemetryText(base, 120);
}
