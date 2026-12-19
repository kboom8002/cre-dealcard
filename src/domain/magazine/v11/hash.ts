/**
 * src/domain/magazine/v11/hash.ts
 *
 * Server-only deterministic canonical SHA-256 hash utility.
 * Kept separate from `math-and-slots.ts` so browser/client components
 * (e.g. `AxiosGlassIssueCard` via `PreviewReceiver`) never pull `node:crypto`.
 */

import { createHash } from "node:crypto";

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

export function computeCanonicalSha256(value: unknown): string {
  return createHash("sha256").update(stableStringify(value), "utf8").digest("hex");
}
