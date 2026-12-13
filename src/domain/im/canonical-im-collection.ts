/**
 * Canonical IM Collection Helpers (W08 · C16)
 *
 * Shared pure normalization, sample-seed filtering, alias resolution,
 * and representative document selection so Home (`home-aggregated.ts`)
 * and Workspace Summary (`get-summary.ts`) count the exact same IM keys.
 */

export const IM_SAMPLE_SEED_IDS = new Set([
  "im-doc-01",
  "im-doc-02",
  "im-doc-03",
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IM_PREFIX_UUID_RE = /^im-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function isStrictUuid(raw?: string | null): boolean {
  return Boolean(raw && UUID_RE.test(raw.trim()));
}

export function stripImPrefixFromUuid(raw?: string | null): string {
  const trimmed = String(raw || "").trim();
  const match = trimmed.match(IM_PREFIX_UUID_RE);
  return match ? match[1] : "";
}

export function normalizeCanonicalImAlias(raw?: string | null): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  const stripped = stripImPrefixFromUuid(trimmed);
  return stripped || trimmed;
}

export function buildImAliasSet(candidates: Array<string | null | undefined>): Set<string> {
  const out = new Set<string>();
  for (const raw of candidates) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) continue;
    out.add(trimmed);
    const stripped = stripImPrefixFromUuid(trimmed);
    if (stripped) {
      out.add(stripped);
    } else if (isStrictUuid(trimmed)) {
      out.add(`im-${trimmed}`);
    }
  }
  return out;
}

export function isSampleImSeedId(candidates: Array<string | null | undefined>): boolean {
  for (const raw of candidates) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (trimmed && IM_SAMPLE_SEED_IDS.has(trimmed)) {
      return true;
    }
  }
  return false;
}

export interface CanonicalImCandidate {
  id: string;
  canonicalId?: string | null;
  legacyId?: string | null;
  buildingId?: string | null;
  status?: string | null;
  updatedAt?: string | null;
  createdAt?: string | null;
  isRepresentative?: boolean;
}

/**
 * Picks a canonical building/document grouping key for Home & Summary IM counting.
 */
export function resolveCanonicalImGroupKey(item: {
  buildingId?: string | null;
  legacyId?: string | null;
  canonicalId?: string | null;
  id?: string | null;
}): string {
  const verifiedBuilding = String(item.buildingId || "").trim();
  if (verifiedBuilding) return stripImPrefixFromUuid(verifiedBuilding) || verifiedBuilding;
  const strippedLegacy = stripImPrefixFromUuid(item.legacyId);
  if (strippedLegacy) return strippedLegacy;
  const legacy = String(item.legacyId || "").trim();
  if (legacy) return legacy;
  const id = String(item.id || "").trim();
  if (id) return stripImPrefixFromUuid(id) || id;
  return String(item.canonicalId || "").trim();
}

export function rankImCandidatePriority(item: {
  status?: string | null;
  updatedAt?: string | null;
  createdAt?: string | null;
}): number {
  const isPub = item.status === "published" || item.status === "broker_reviewed" ? 1 : 0;
  const ts = new Date(item.updatedAt || item.createdAt || 0).getTime() || 0;
  return isPub * 1e14 + ts;
}

/**
 * Selects one canonical representative entry per building/legacy group,
 * excluding tombstones & sample seeds. Mirrors Home & Summary parity rules.
 */
export function selectCanonicalImRepresentatives<T extends CanonicalImCandidate>(
  items: readonly T[],
  deletedAliases: ReadonlySet<string>,
): T[] {
  const bestByKey = new Map<string, { item: T; score: number }>();

  for (const item of items) {
    const aliases = buildImAliasSet([
      item.id,
      item.canonicalId,
      item.legacyId,
      item.buildingId,
    ]);
    if (isSampleImSeedId([item.id, item.canonicalId, item.legacyId, item.buildingId])) {
      continue;
    }
    let isDeleted = false;
    for (const a of aliases) {
      if (deletedAliases.has(a)) {
        isDeleted = true;
        break;
      }
    }
    if (isDeleted) continue;

    const groupKey = resolveCanonicalImGroupKey(item);
    if (!groupKey) continue;
    const score = rankImCandidatePriority(item);
    const prev = bestByKey.get(groupKey);
    if (!prev || score >= prev.score) {
      bestByKey.set(groupKey, { item, score });
    }
  }

  return Array.from(bestByKey.values())
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}
