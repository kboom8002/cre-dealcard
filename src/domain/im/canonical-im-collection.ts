/**
 * Canonical IM Collection Helpers (W08 · C16 · UX-05)
 *
 * Shared pure normalization, sample-seed filtering, alias resolution,
 * representative document selection, unified pagination limits, and
 * 4-stage set-difference diagnostics so Home (`home-aggregated.ts`),
 * Workspace Summary (`get-summary.ts`), Client Hydration (`useImServerHydration.ts`),
 * and Unfiltered IM List (`ImListSidebar.tsx`) count the exact same IM documents.
 */

export const IM_SAMPLE_SEED_IDS = new Set([
  "im-doc-01",
  "im-doc-02",
  "im-doc-03",
  "bld-01",
  "bld-02",
  "bld-03",
]);

export const CANONICAL_IM_FETCH_LIMITS = {
  buildings: 500,
  documents: 500,
  workspaceItems: 500,
  lifecycleEvents: 500,
  summaryActivityEvents: 200,
} as const;

export const WORKSPACE_SUMMARY_ACTIVITY_TYPES = [
  "dealcard_upserted",
  "dealcard_deleted",
  "dealcard_restored",
  "dealcard_sent",
  "dealcard_delivery_logged",
  "dealcard_memo_paired",
  "unconverted_memo_saved",
  "unconverted_memo_deleted",
  "unconverted_memo_restored",
  "unconverted_memo_converted",
  "memo_saved",
  "im_upserted",
  "im_deleted",
  "im_restored",
] as const;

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

export type CanonicalImSourceKind =
  | "workspace_item"
  | "document_object"
  | "activity_event"
  | "quick_memory"
  | "local_draft";

export interface CanonicalImCandidate {
  id: string;
  canonicalId?: string | null;
  legacyId?: string | null;
  documentId?: string | null;
  buildingId?: string | null;
  status?: string | null;
  updatedAtIso?: string | null;
  updatedAt?: string | null;
  createdAt?: string | null;
  isArchived?: boolean;
  deletedAt?: string | null;
  ownerId?: string | null;
  ownerUserId?: string | null;
  source?: CanonicalImSourceKind;
  isDirty?: boolean;
  hasUnpublishedEdits?: boolean;
  isSample?: boolean;
  isRepresentative?: boolean;
}

/**
 * Picks a canonical document/building grouping key for Home, Summary, and Client IM counting.
 *
 * - Distinct `canonicalId`s (e.g., two `workspace_items` rows sharing one `buildingId`, such as
 *   a published IM and a separate copy/variant) receive distinct `canon:<id>` keys so they are
 *   NEVER collapsed into one (`C05-2`).
 * - Multiple revisions of the same `canonicalId` share `canon:<id>` and collapse to the highest-ranked
 *   representative (`C05-2`).
 * - Legacy items without `canonicalId` group by normalized `buildingId` / `legacyId` / `id`
 *   so `im-<uuid>` and `<uuid>` aliases collapse cleanly.
 */
export function resolveCanonicalImGroupKey(item: {
  buildingId?: string | null;
  legacyId?: string | null;
  canonicalId?: string | null;
  id?: string | null;
}): string {
  const canonical = String(item.canonicalId || "").trim();
  if (canonical) {
    const normCanonical = stripImPrefixFromUuid(canonical) || canonical;
    return `canon:${normCanonical}`;
  }
  const verifiedBuilding = String(item.buildingId || "").trim();
  if (verifiedBuilding) return stripImPrefixFromUuid(verifiedBuilding) || verifiedBuilding;
  const strippedLegacy = stripImPrefixFromUuid(item.legacyId);
  if (strippedLegacy) return strippedLegacy;
  const legacy = String(item.legacyId || "").trim();
  if (legacy) return legacy;
  const id = String(item.id || "").trim();
  if (id) return stripImPrefixFromUuid(id) || id;
  return "";
}

/**
 * Resolves a stable, normalized unit identifier for set-difference comparison across
 * Home, Summary API, Client Merge, and Unfiltered UI List.
 */
export function resolveCanonicalImUnitId(item: {
  id?: string | null;
  canonicalId?: string | null;
  legacyId?: string | null;
  buildingId?: string | null;
}): string {
  const canonical = String(item.canonicalId || "").trim();
  if (canonical) {
    return stripImPrefixFromUuid(canonical) || canonical;
  }
  const id = String(item.id || "").trim();
  if (id) {
    return stripImPrefixFromUuid(id) || id;
  }
  const bld = String(item.buildingId || "").trim();
  if (bld) {
    return stripImPrefixFromUuid(bld) || bld;
  }
  const legacy = String(item.legacyId || "").trim();
  return stripImPrefixFromUuid(legacy) || legacy;
}

export function rankImCandidatePriority(item: {
  status?: string | null;
  updatedAtIso?: string | null;
  updatedAt?: string | null;
  createdAt?: string | null;
  source?: CanonicalImSourceKind;
}): number {
  const isPub =
    item.status === "published" || item.status === "sent" || item.status === "broker_reviewed"
      ? 1
      : 0;
  const sourceBonus = item.source === "workspace_item" ? 1e12 : 0;
  const isoCandidate = item.updatedAtIso || item.updatedAt || item.createdAt || 0;
  const parsedIso = new Date(isoCandidate).getTime();
  const ts =
    Number.isFinite(parsedIso) && parsedIso > 0
      ? parsedIso
      : new Date(item.createdAt || 0).getTime() || 0;
  return isPub * 1e14 + sourceBonus + ts;
}

function isCandidateArchived(item: CanonicalImCandidate): boolean {
  return Boolean(item.isArchived || item.deletedAt || item.status === "archived");
}

function isCandidateDeleted(
  item: CanonicalImCandidate,
  deletedAliases: ReadonlySet<string>,
  activeCanonicalBuildingIds: ReadonlySet<string>,
): boolean {
  const ownIdAliases = buildImAliasSet([item.id, item.canonicalId, item.documentId]);
  for (const a of ownIdAliases) {
    if (deletedAliases.has(a)) return true;
  }
  const bldNorm = normalizeCanonicalImAlias(item.buildingId);
  if (item.legacyId && item.legacyId !== item.buildingId) {
    for (const a of buildImAliasSet([item.legacyId])) {
      if (deletedAliases.has(a) && !(item.canonicalId && activeCanonicalBuildingIds.has(bldNorm))) {
        return true;
      }
    }
  }
  if (bldNorm && !item.canonicalId) {
    for (const a of buildImAliasSet([item.buildingId])) {
      if (deletedAliases.has(a)) return true;
    }
  }
  return false;
}

/**
 * Selects canonical representative IM documents:
 * - Preserves distinct `canonicalId` documents even on the same `buildingId` (`C05-2`)
 * - Collapses older revisions of the same document (`canonicalId` match, `documentId`/`legacyId` match,
 *   or legacy `document_object`/`activity_event` rows on a building already represented by `workspace_item`)
 * - Excludes archived rows, tombstones, cross-owner items, and sample seeds.
 */
export function selectCanonicalImRepresentatives<T extends CanonicalImCandidate>(
  items: readonly T[],
  deletedAliases: ReadonlySet<string>,
  options?: { activeOwnerId?: string | null },
): T[] {
  const activeOwnerId = options?.activeOwnerId?.trim() || null;

  const activeCanonicalBuildingIds = new Set<string>();
  const buildingsWithWorkspaceItem = new Set<string>();
  const supersededDocOrLegacyIds = new Set<string>();

  for (const item of items) {
    const itemOwner = (item.ownerId || item.ownerUserId || "").trim();
    if (activeOwnerId && itemOwner && itemOwner !== activeOwnerId) continue;
    if (isCandidateArchived(item)) continue;
    if (
      item.isSample ||
      isSampleImSeedId([item.id, item.canonicalId, item.legacyId, item.buildingId])
    ) {
      continue;
    }
    const ownAliases = buildImAliasSet([item.id, item.canonicalId, item.documentId]);
    let ownDeleted = false;
    for (const a of ownAliases) {
      if (deletedAliases.has(a)) {
        ownDeleted = true;
        break;
      }
    }
    if (ownDeleted) continue;

    const canonical = String(item.canonicalId || "").trim();
    const bldNorm = normalizeCanonicalImAlias(item.buildingId);
    if (canonical) {
      if (bldNorm) activeCanonicalBuildingIds.add(bldNorm);
      if (item.source === "workspace_item" && bldNorm) {
        buildingsWithWorkspaceItem.add(bldNorm);
      }
      const docId = String(item.documentId || "").trim();
      if (docId && docId !== canonical) {
        buildImAliasSet([docId]).forEach((a) => supersededDocOrLegacyIds.add(a));
      }
      const legId = String(item.legacyId || "").trim();
      if (legId && legId !== item.buildingId && legId !== canonical) {
        buildImAliasSet([legId]).forEach((a) => supersededDocOrLegacyIds.add(a));
      }
    }
  }

  const bestByKey = new Map<string, { item: T; score: number }>();

  for (const item of items) {
    const itemOwner = (item.ownerId || item.ownerUserId || "").trim();
    if (activeOwnerId && itemOwner && itemOwner !== activeOwnerId) {
      continue;
    }
    if (isCandidateArchived(item)) {
      continue;
    }
    if (
      item.isSample ||
      isSampleImSeedId([item.id, item.canonicalId, item.legacyId, item.buildingId])
    ) {
      continue;
    }
    if (isCandidateDeleted(item, deletedAliases, activeCanonicalBuildingIds)) {
      continue;
    }

    const canonical = String(item.canonicalId || "").trim();
    if (!canonical) {
      const idTrim = String(item.id || "").trim();
      const docTrim = String(item.documentId || "").trim();
      if (
        (idTrim && supersededDocOrLegacyIds.has(idTrim)) ||
        (docTrim && supersededDocOrLegacyIds.has(docTrim))
      ) {
        continue;
      }
      const bldNorm = normalizeCanonicalImAlias(item.buildingId);
      if (
        bldNorm &&
        (item.source === "document_object" ||
          item.source === "activity_event" ||
          item.source === "quick_memory") &&
        buildingsWithWorkspaceItem.has(bldNorm)
      ) {
        continue;
      }
    }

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

export type ImCollectionDiagnosticReason =
  | "archived"
  | "sample"
  | "tombstoned"
  | "restored"
  | "distinct_copy"
  | "older_revision"
  | "device_only_draft"
  | "cross_owner"
  | "page_limit";

export interface ImCollectionReasonEntry {
  anonymousId: string;
  stage: "home" | "summary" | "client_merge" | "ui_unfiltered";
  action: "included" | "excluded";
  reason: ImCollectionDiagnosticReason;
}

export interface DiagnoseImCollectionStagesInput {
  ownerId: string;
  syncGeneration?: number;
  homeRawCandidates: readonly CanonicalImCandidate[];
  homeRepresentatives?: readonly CanonicalImCandidate[];
  summaryFinalImList: readonly CanonicalImCandidate[];
  clientMergedList: readonly CanonicalImCandidate[];
  unfilteredUiList: readonly CanonicalImCandidate[];
  deletedAliases?: ReadonlySet<string>;
  restoredAliases?: ReadonlySet<string>;
  pageLimitReached?: {
    home?: boolean;
    summary?: boolean;
     omittedIds?: readonly string[];
  };
  anonymize?: boolean;
}

export interface ImCollectionStageDiagnosis {
  ownerScope: string;
  syncGeneration: number;
  stageIds: {
    homeRawCandidates: string[];
    homeRepresentatives: string[];
    summaryFinalImList: string[];
    clientMergedList: string[];
    unfilteredUiList: string[];
  };
  setDifferences: {
    homeMinusSummary: string[];
    summaryMinusHome: string[];
    summaryMinusClientMerged: string[];
    clientMergedMinusSummary: string[];
    homeMinusUnfilteredUi: string[];
    unfilteredUiMinusHome: string[];
  };
  isExactServerParity: boolean;
  isExactUiParityExcludingDeviceDrafts: boolean;
  truncatedByPageLimit: boolean;
  reasons: ImCollectionReasonEntry[];
}

/**
 * Pure 4-stage set-difference & reason decomposition diagnostic (`UX-05` Step 1).
 * Maps raw IDs to deterministic anonymous tokens (`im#01`, `im#02`, ...) when `anonymize !== false`
 * so logs and evidence artifacts never leak customer identifiers.
 */
export function diagnoseImCollectionStages(
  input: DiagnoseImCollectionStagesInput,
): ImCollectionStageDiagnosis {
  const {
    ownerId,
    syncGeneration = 1,
    homeRawCandidates,
    summaryFinalImList,
    clientMergedList,
    unfilteredUiList,
    deletedAliases = new Set<string>(),
    restoredAliases = new Set<string>(),
    pageLimitReached,
    anonymize = true,
  } = input;

  const computedHomeReps =
    input.homeRepresentatives ??
    selectCanonicalImRepresentatives(homeRawCandidates, deletedAliases, {
      activeOwnerId: ownerId,
    });

  const anonMap = new Map<string, string>();
  const toAnon = (raw: string): string => {
    const clean = raw.trim() || "unknown";
    if (!anonymize) return clean;
    let tok = anonMap.get(clean);
    if (!tok) {
      tok = `anon-im-${String(anonMap.size + 1).padStart(2, "0")}`;
      anonMap.set(clean, tok);
    }
    return tok;
  };

  const ownerMap = new Map<string, string>();
  const toAnonOwner = (raw: string): string => {
    const clean = raw.trim() || "anon-owner";
    if (!anonymize) return clean;
    let tok = ownerMap.get(clean);
    if (!tok) {
      tok = `owner-${String(ownerMap.size + 1).padStart(2, "0")}`;
      ownerMap.set(clean, tok);
    }
    return tok;
  };

  const reasons: ImCollectionReasonEntry[] = [];
  const activeCanonicalBuildingIds = new Set<string>();
  const buildingsCount = new Map<string, number>();

  for (const rep of computedHomeReps) {
    const bld = normalizeCanonicalImAlias(rep.buildingId);
    if (bld) {
      if (rep.canonicalId) activeCanonicalBuildingIds.add(bld);
      buildingsCount.set(bld, (buildingsCount.get(bld) || 0) + 1);
    }
  }

  const survivingRepSet = new Set(computedHomeReps);
  for (const cand of homeRawCandidates) {
    const unitRaw = resolveCanonicalImUnitId(cand) || cand.id;
    const anonId = toAnon(unitRaw);
    const candOwner = (cand.ownerId || cand.ownerUserId || "").trim();

    if (ownerId && candOwner && candOwner !== ownerId) {
      reasons.push({
        anonymousId: anonId,
        stage: "home",
        action: "excluded",
        reason: "cross_owner",
      });
      continue;
    }
    if (isCandidateArchived(cand)) {
      reasons.push({
        anonymousId: anonId,
        stage: "home",
        action: "excluded",
        reason: "archived",
      });
      continue;
    }
    if (
      cand.isSample ||
      isSampleImSeedId([cand.id, cand.canonicalId, cand.legacyId, cand.buildingId])
    ) {
      reasons.push({
        anonymousId: anonId,
        stage: "home",
        action: "excluded",
        reason: "sample",
      });
      continue;
    }
    if (isCandidateDeleted(cand, deletedAliases, activeCanonicalBuildingIds)) {
      reasons.push({
        anonymousId: anonId,
        stage: "home",
        action: "excluded",
        reason: "tombstoned",
      });
      continue;
    }
    if (!survivingRepSet.has(cand)) {
      reasons.push({
        anonymousId: anonId,
        stage: "home",
        action: "excluded",
        reason: "older_revision",
      });
      continue;
    }

    const aliases = buildImAliasSet([cand.id, cand.canonicalId, cand.legacyId, cand.buildingId]);
    let isRestored = false;
    for (const a of aliases) {
      if (restoredAliases.has(a)) {
        isRestored = true;
        break;
      }
    }
    if (isRestored) {
      reasons.push({
        anonymousId: anonId,
        stage: "home",
        action: "included",
        reason: "restored",
      });
    }
    const bld = normalizeCanonicalImAlias(cand.buildingId);
    if (bld && (buildingsCount.get(bld) || 0) > 1) {
      reasons.push({
        anonymousId: anonId,
        stage: "home",
        action: "included",
        reason: "distinct_copy",
      });
    }
  }

  const summaryUnitSet = new Set(summaryFinalImList.map((it) => resolveCanonicalImUnitId(it)));
  const deviceOnlyAnonIds = new Set<string>();

  for (const merged of clientMergedList) {
    const unitRaw = resolveCanonicalImUnitId(merged);
    const anonId = toAnon(unitRaw);
    const mergedOwner = (merged.ownerId || merged.ownerUserId || "").trim();
    if (ownerId && mergedOwner && mergedOwner !== ownerId) {
      reasons.push({
        anonymousId: anonId,
        stage: "client_merge",
        action: "excluded",
        reason: "cross_owner",
      });
      continue;
    }
    if (!summaryUnitSet.has(unitRaw)) {
      const isDeviceDraft = Boolean(
        merged.source === "local_draft" ||
          merged.isDirty ||
          merged.hasUnpublishedEdits ||
          String(merged.id || "").startsWith("im-doc-fresh-"),
      );
      if (isDeviceDraft) {
        deviceOnlyAnonIds.add(anonId);
        reasons.push({
          anonymousId: anonId,
          stage: "client_merge",
          action: "included",
          reason: "device_only_draft",
        });
      }
    }
  }

  const truncated = Boolean(pageLimitReached?.home || pageLimitReached?.summary);
  if (truncated) {
    const omitted = pageLimitReached?.omittedIds ?? [];
    if (omitted.length > 0) {
      for (const oid of omitted) {
        reasons.push({
          anonymousId: toAnon(oid),
          stage: pageLimitReached?.home ? "home" : "summary",
          action: "excluded",
          reason: "page_limit",
        });
      }
    } else {
      reasons.push({
        anonymousId: toAnon("page-window-boundary"),
        stage: pageLimitReached?.home ? "home" : "summary",
        action: "excluded",
        reason: "page_limit",
      });
    }
  }

  const toStageUnitAnonSet = (list: readonly CanonicalImCandidate[]): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of list) {
      if (
        item.isSample ||
        isSampleImSeedId([item.id, item.canonicalId, item.legacyId, item.buildingId])
      ) {
        continue;
      }
      const uid = resolveCanonicalImUnitId(item);
      if (!uid) continue;
      const anon = toAnon(uid);
      if (!seen.has(anon)) {
        seen.add(anon);
        out.push(anon);
      }
    }
    return out;
  };

  const homeRawIds = homeRawCandidates.map((c) => toAnon(resolveCanonicalImUnitId(c) || c.id));
  const homeRepIds = toStageUnitAnonSet(computedHomeReps);
  const summaryIds = toStageUnitAnonSet(summaryFinalImList);
  const clientMergedIds = toStageUnitAnonSet(clientMergedList);
  const unfilteredUiIds = toStageUnitAnonSet(unfilteredUiList);

  const diff = (a: readonly string[], b: readonly string[]): string[] => {
    const bSet = new Set(b);
    return a.filter((x) => !bSet.has(x));
  };

  const homeMinusSummary = diff(homeRepIds, summaryIds);
  const summaryMinusHome = diff(summaryIds, homeRepIds);
  const summaryMinusClientMerged = diff(summaryIds, clientMergedIds);
  const clientMergedMinusSummary = diff(clientMergedIds, summaryIds);
  const homeMinusUnfilteredUi = diff(homeRepIds, unfilteredUiIds);
  const unfilteredUiMinusHome = diff(unfilteredUiIds, homeRepIds);
  const unexplainedUiExtras = unfilteredUiMinusHome.filter((id) => !deviceOnlyAnonIds.has(id));

  return {
    ownerScope: toAnonOwner(ownerId),
    syncGeneration,
    stageIds: {
      homeRawCandidates: homeRawIds,
      homeRepresentatives: homeRepIds,
      summaryFinalImList: summaryIds,
      clientMergedList: clientMergedIds,
      unfilteredUiList: unfilteredUiIds,
    },
    setDifferences: {
      homeMinusSummary,
      summaryMinusHome,
      summaryMinusClientMerged,
      clientMergedMinusSummary,
      homeMinusUnfilteredUi,
      unfilteredUiMinusHome,
    },
    isExactServerParity: homeMinusSummary.length === 0 && summaryMinusHome.length === 0,
    isExactUiParityExcludingDeviceDrafts:
      homeMinusUnfilteredUi.length === 0 && unexplainedUiExtras.length === 0,
    truncatedByPageLimit: truncated,
    reasons,
  };
}
