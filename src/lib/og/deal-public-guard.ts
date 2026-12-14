import {
  getInboxState,
  getQuickImRecord,
  isDealCardDeleted,
  resolveOrSynthesizeQuickImRecord,
  type StoredQuickImRecord,
} from '@/lib/im-lite/quick-generate-store';
import {
  isBuildingShareLinkRevoked,
  isBuildingShareLinkRevokedAsync,
} from '@/lib/security/share-link-tokens';
import { PUBLIC_WORKSPACE_ITEM_STATUSES } from '@/domain/public-projection/visibility';
import { isRealProductionRuntime } from '@/lib/env';
import {
  DEMO_SEED_LEGACY_IDS,
  getPublicWorkspaceProjection,
  getWorkspaceItemByAnyId,
  isMissingRelationOrColumnError,
  mapWorkspaceRow,
  type PublicWorkspaceProjectionResult,
  type WorkspaceItemRecord,
} from '@/lib/workspace/workspace-repository';
import { createModuleLogger } from '@/lib/logger';

const log = createModuleLogger('deal-public-guard');

const PROD_DISABLED_DEMO_IDS = new Set<string>([
  'bld-01',
  'bld-02',
  'bld-03',
  'f1111111-1111-4111-8111-111111111101',
  'f1111111-1111-4111-8111-111111111102',
  'f1111111-1111-4111-8111-111111111103',
  'f1111111-1111-1111-1111-111111111111',
  'f2222222-2222-2222-2222-111111111111',
  'f3333333-3333-3333-3333-111111111111',
]);

type GuardRecord = Record<string, unknown>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type GuardSupabase = { from: (table: string) => any };

export type PublicDealGuardReason =
  | 'demo_disabled_prod'
  | 'deleted'
  | 'revoked'
  | 'not_published'
  /** WP-7.3C P1-1: unexpected workspace_items read error → fail closed. */
  | 'lookup_failed';

export interface PublicDealWorkspaceGuardResult {
  blocked: boolean;
  reason?: PublicDealGuardReason;
  ownerId: string | null;
  workspaceItemStatus: string | null;
  projection: PublicWorkspaceProjectionResult['projection'];
  draftPayloadForOwnerOnly: GuardRecord | null;
  item: WorkspaceItemRecord | null;
}

/**
 * Memory store fallback (quick-generate-store / inboxState) is allowed only in
 * non-production/unit-test environments unless explicitly disabled via
 * DISABLE_MEMORY_STORE=1 (or enabled in local staging via ALLOW_MEMORY_STORE_FALLBACK=1).
 */
export function allowDealPublicMemoryFallback(): boolean {
  if (process.env.DISABLE_MEMORY_STORE === '1') return false;
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_MEMORY_STORE_FALLBACK !== '1') {
    return false;
  }
  return true;
}

/**
 * Hardcoded demo seeds (bld-01..03, f1111111-..., DEMO_OG_BUILDINGS) must never
 * expose fake listings in production unless ALLOW_DEMO_SEEDS_IN_PROD=1 is set.
 */
export function isDemoSeedDisabledForProd(id: string): boolean {
  if (process.env.NODE_ENV !== 'production') return false;
  if (process.env.ALLOW_DEMO_SEEDS_IN_PROD === '1') return false;
  return PROD_DISABLED_DEMO_IDS.has(String(id || '').trim());
}

/**
 * Resolves workspace_items projection + durable revocation + production demo guard
 * for /dc/[id] and /api/og/deal/[id]/*.
 *
 * Public callers MUST only consume `projection?.snapshot` (`published_snapshot`),
 * never `draftPayloadForOwnerOnly`.
 */
export async function resolvePublicDealWorkspaceGuard(params: {
  id: string;
  supabase: GuardSupabase | unknown;
}): Promise<PublicDealWorkspaceGuardResult> {
  const cleanId = String(params.id || '').trim();

  if (!cleanId || isDemoSeedDisabledForProd(cleanId)) {
    return {
      blocked: true,
      reason: 'demo_disabled_prod',
      ownerId: null,
      workspaceItemStatus: 'archived',
      projection: null,
      draftPayloadForOwnerOnly: null,
      item: null,
    };
  }

  const memoryFallbackAllowed = allowDealPublicMemoryFallback();
  if (memoryFallbackAllowed) {
    if (isDealCardDeleted(cleanId)) {
      return {
        blocked: true,
        reason: 'deleted',
        ownerId: null,
        workspaceItemStatus: 'archived',
        projection: null,
        draftPayloadForOwnerOnly: null,
        item: null,
      };
    }
    const inboxRevoked = Boolean(getInboxState().revokedBuildings?.[cleanId]?.revoked);
    if (inboxRevoked || isBuildingShareLinkRevoked(cleanId)) {
      return {
        blocked: true,
        reason: 'revoked',
        ownerId: null,
        workspaceItemStatus: 'revoked',
        projection: null,
        draftPayloadForOwnerOnly: null,
        item: null,
      };
    }
  }

  let dbRevoked = false;
  try {
    dbRevoked = await isBuildingShareLinkRevokedAsync(cleanId, params.supabase);
  } catch (err) {
    log.warn('[deal-public-guard] share-link revocation lookup failed', {
      id: cleanId,
      error: err instanceof Error ? err.message : String(err),
    });
    dbRevoked = false;
  }

  // WP-7.3C P1-1: never swallow workspace_items lookup errors. Only the known
  // pre-cutover "table/column missing" condition falls back to legacy (item=null);
  // any other DB error fails closed (blocked, not public).
  let item: WorkspaceItemRecord | null = null;
  try {
    item = await getWorkspaceItemByAnyId(params.supabase, cleanId, 'dealcard');
  } catch (err) {
    if (isMissingRelationOrColumnError(err)) {
      log.warn('[deal-public-guard] workspace_items unavailable (pre-cutover) — legacy fallback', {
        id: cleanId,
        error: err instanceof Error ? err.message : String(err),
      });
      item = null;
    } else {
      log.error('[deal-public-guard] workspace_items lookup failed — failing closed', {
        id: cleanId,
        error: err instanceof Error ? err.message : String(err),
      });
      return {
        blocked: true,
        reason: 'lookup_failed',
        ownerId: null,
        workspaceItemStatus: 'archived',
        projection: null,
        draftPayloadForOwnerOnly: null,
        item: null,
      };
    }
  }
  let projectionRes: PublicWorkspaceProjectionResult | null = null;
  if (item) {
    try {
      projectionRes = await getPublicWorkspaceProjection(params.supabase, cleanId, 'dealcard');
    } catch (err) {
      // projection=null below → not_published (fail closed)
      log.error('[deal-public-guard] public projection lookup failed — failing closed', {
        id: cleanId,
        error: err instanceof Error ? err.message : String(err),
      });
      projectionRes = null;
    }
  }

  if (dbRevoked) {
    return {
      blocked: true,
      reason: 'revoked',
      ownerId: item?.ownerId ?? null,
      workspaceItemStatus: 'revoked',
      projection: null,
      draftPayloadForOwnerOnly: item?.draftPayload ?? null,
      item,
    };
  }

  if (item) {
    if (item.deletedAt || item.status === 'archived') {
      return {
        blocked: true,
        reason: 'deleted',
        ownerId: item.ownerId,
        workspaceItemStatus: 'archived',
        projection: null,
        draftPayloadForOwnerOnly: null,
        item,
      };
    }

    if (item.revokedAt || item.status === 'revoked') {
      return {
        blocked: true,
        reason: 'revoked',
        ownerId: item.ownerId,
        workspaceItemStatus: 'revoked',
        projection: null,
        draftPayloadForOwnerOnly: item.draftPayload,
        item,
      };
    }

    const isPublished =
      Boolean(projectionRes?.projection?.snapshot) &&
      (item.status === 'published' || item.status === 'sent');

    if (!isPublished) {
      return {
        blocked: true,
        reason: 'not_published',
        ownerId: item.ownerId,
        workspaceItemStatus: item.status || 'draft',
        projection: null,
        draftPayloadForOwnerOnly: item.draftPayload,
        item,
      };
    }

    return {
      blocked: false,
      ownerId: item.ownerId,
      workspaceItemStatus: item.status,
      projection: projectionRes!.projection,
      draftPayloadForOwnerOnly: item.draftPayload,
      item,
    };
  }

  return {
    blocked: false,
    ownerId: null,
    workspaceItemStatus: null,
    projection: null,
    draftPayloadForOwnerOnly: null,
    item: null,
  };
}

const GUARD_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GUARD_SAFE_TOKEN_RE = /^[A-Za-z0-9_.:-]+$/;
const GUARD_BATCH_CHUNK_SIZE = 40;

function toProjectionFromItem(
  item: WorkspaceItemRecord | null,
): PublicWorkspaceProjectionResult['projection'] {
  if (!item || !item.publishedSnapshot) return null;
  if (item.deletedAt || item.status === 'archived') return null;
  if (item.revokedAt || item.status === 'revoked') return null;
  if (item.status !== 'published' && item.status !== 'sent') return null;
  return {
    id: item.id,
    buildingId: item.buildingId,
    ownerId: item.ownerId,
    kind: item.kind,
    status: item.status as 'published' | 'sent',
    title: item.title,
    address: item.address,
    priceBand: item.priceBand,
    snapshot: item.publishedSnapshot,
    correctionNotice: item.correctionNotice,
    version: item.version,
    docHash: item.docHash,
    publishedAt: item.publishedAt,
    updatedAt: item.updatedAt,
  };
}

/**
 * Batched equivalent of `resolvePublicDealWorkspaceGuard` for list/search endpoints.
 * Replaces N×3 per-row DB round-trips with O(1) chunked queries while preserving
 * identical fail-closed visibility and revocation semantics.
 */
export async function resolvePublicDealWorkspaceGuardsBatch(params: {
  ids: string[];
  supabase: GuardSupabase | unknown;
}): Promise<Map<string, PublicDealWorkspaceGuardResult>> {
  const results = new Map<string, PublicDealWorkspaceGuardResult>();
  const cleanIds = Array.from(
    new Set(params.ids.map((id) => String(id || '').trim()).filter(Boolean)),
  );
  if (cleanIds.length === 0) return results;

  const memoryFallbackAllowed = allowDealPublicMemoryFallback();
  const pendingIds: string[] = [];

  for (const cleanId of cleanIds) {
    if (isDemoSeedDisabledForProd(cleanId)) {
      results.set(cleanId, {
        blocked: true,
        reason: 'demo_disabled_prod',
        ownerId: null,
        workspaceItemStatus: 'archived',
        projection: null,
        draftPayloadForOwnerOnly: null,
        item: null,
      });
      continue;
    }

    if (memoryFallbackAllowed) {
      if (isDealCardDeleted(cleanId)) {
        results.set(cleanId, {
          blocked: true,
          reason: 'deleted',
          ownerId: null,
          workspaceItemStatus: 'archived',
          projection: null,
          draftPayloadForOwnerOnly: null,
          item: null,
        });
        continue;
      }
      const inboxRevoked = Boolean(getInboxState().revokedBuildings?.[cleanId]?.revoked);
      if (inboxRevoked || isBuildingShareLinkRevoked(cleanId)) {
        results.set(cleanId, {
          blocked: true,
          reason: 'revoked',
          ownerId: null,
          workspaceItemStatus: 'revoked',
          projection: null,
          draftPayloadForOwnerOnly: null,
          item: null,
        });
        continue;
      }
    }

    pendingIds.push(cleanId);
  }

  if (pendingIds.length === 0) return results;

  const db =
    params.supabase &&
    typeof params.supabase === 'object' &&
    typeof (params.supabase as GuardSupabase).from === 'function'
      ? (params.supabase as GuardSupabase)
      : null;

  if (!db) {
    for (const id of pendingIds) {
      results.set(id, {
        blocked: false,
        ownerId: null,
        workspaceItemStatus: null,
        projection: null,
        draftPayloadForOwnerOnly: null,
        item: null,
      });
    }
    return results;
  }

  const pendingSet = new Set(pendingIds);
  const wsAnyRevoked = new Set<string>();
  const wsRowsById = new Map<string, Record<string, unknown>[]>();

  const wsLookupIds = pendingIds.filter((id) => !DEMO_SEED_LEGACY_IDS.has(id));
  for (let i = 0; i < wsLookupIds.length; i += GUARD_BATCH_CHUNK_SIZE) {
    const chunk = wsLookupIds.slice(i, i + GUARD_BATCH_CHUNK_SIZE);
    const uuidChunk = chunk.filter((id) => GUARD_UUID_RE.test(id));
    const nonUuidChunk = chunk.filter((id) => !GUARD_UUID_RE.test(id) && GUARD_SAFE_TOKEN_RE.test(id));

    try {
      const wsTable = db.from('workspace_items');
      let q = typeof wsTable?.select === 'function' ? wsTable.select('*') : wsTable;
      const orClauses: string[] = [];
      if (uuidChunk.length > 0) {
        const list = uuidChunk.join(',');
        orClauses.push(`id.in.(${list})`, `building_id.in.(${list})`, `legacy_id.in.(${list})`);
      }
      if (nonUuidChunk.length > 0) {
        orClauses.push(`legacy_id.in.(${nonUuidChunk.join(',')})`);
      }
      if (orClauses.length === 0) continue;

      if (typeof q?.or === 'function') {
        q = q.or(orClauses.join(','));
      } else if (typeof q?.in === 'function') {
        q = q.in('id', chunk);
      }
      if (typeof q?.order === 'function') {
        q = q.order('updated_at', { ascending: false });
      }
      const res = q && typeof q.then === 'function' ? await q : null;
      if (res?.error) {
        if (isMissingRelationOrColumnError(res.error)) {
          log.warn('[deal-public-guard] batched workspace_items unavailable (pre-cutover) — legacy fallback', {
            error: res.error.message ? String(res.error.message) : String(res.error),
          });
          break;
        }
        log.error('[deal-public-guard] batched workspace_items lookup failed — failing closed', {
          error: res.error.message ? String(res.error.message) : String(res.error),
        });
        for (const id of pendingIds) {
          results.set(id, {
            blocked: true,
            reason: 'lookup_failed',
            ownerId: null,
            workspaceItemStatus: 'archived',
            projection: null,
            draftPayloadForOwnerOnly: null,
            item: null,
          });
        }
        return results;
      }

      const rows = Array.isArray(res?.data) ? (res.data as Record<string, unknown>[]) : [];
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const matchedKeys = new Set<string>();
        for (const candidateKey of [row.id, row.building_id, row.legacy_id]) {
          const s = candidateKey ? String(candidateKey).trim() : '';
          if (s && pendingSet.has(s)) matchedKeys.add(s);
        }
        if (matchedKeys.size === 0) continue;

        const isRowRevoked = Boolean(row.revoked_at) || row.status === 'revoked';
        const isDealcardRow = !row.kind || row.kind === 'dealcard';
        for (const matchedId of matchedKeys) {
          if (isRowRevoked) wsAnyRevoked.add(matchedId);
          if (isDealcardRow) {
            const list = wsRowsById.get(matchedId) ?? [];
            list.push(row);
            wsRowsById.set(matchedId, list);
          }
        }
      }
    } catch (err) {
      if (isMissingRelationOrColumnError(err)) {
        log.warn('[deal-public-guard] batched workspace_items unavailable (pre-cutover) — legacy fallback', {
          error: err instanceof Error ? err.message : String(err),
        });
        break;
      }
      log.error('[deal-public-guard] batched workspace_items lookup threw — failing closed', {
        error: err instanceof Error ? err.message : String(err),
      });
      for (const id of pendingIds) {
        results.set(id, {
          blocked: true,
          reason: 'lookup_failed',
          ownerId: null,
          workspaceItemStatus: 'archived',
          projection: null,
          draftPayloadForOwnerOnly: null,
          item: null,
        });
      }
      return results;
    }
  }

  const evRevokedMap = new Map<string, boolean>();
  const safeIds = pendingIds.filter((id) => GUARD_SAFE_TOKEN_RE.test(id));
  const failClosedInProd = isRealProductionRuntime();

  for (let i = 0; i < safeIds.length; i += GUARD_BATCH_CHUNK_SIZE) {
    const chunk = safeIds.slice(i, i + GUARD_BATCH_CHUNK_SIZE);
    const uuidChunk = chunk.filter((id) => GUARD_UUID_RE.test(id));
    const nonUuidChunk = chunk.filter((id) => !GUARD_UUID_RE.test(id));

    try {
      const evTable = db.from('activity_events');
      if (!evTable) continue;
      let evQuery =
        typeof evTable.select === 'function'
          ? evTable.select('event_type, entity_id, metadata, created_at')
          : evTable;
      if (typeof evQuery?.in === 'function') {
        evQuery = evQuery.in('event_type', ['link_revoked', 'link_restored']);
      }
      const evClauses: string[] = [];
      if (uuidChunk.length > 0) {
        const list = uuidChunk.join(',');
        evClauses.push(`entity_id.in.(${list})`, `metadata->>building_id.in.(${list})`);
      }
      if (nonUuidChunk.length > 0) {
        evClauses.push(`metadata->>building_id.in.(${nonUuidChunk.join(',')})`);
      }
      if (typeof evQuery?.or === 'function' && evClauses.length > 0) {
        evQuery = evQuery.or(evClauses.join(','));
      } else if (typeof evQuery?.in === 'function' && uuidChunk.length > 0) {
        evQuery = evQuery.in('entity_id', uuidChunk);
      }
      if (typeof evQuery?.order === 'function') {
        evQuery = evQuery.order('created_at', { ascending: false });
      }
      if (typeof evQuery?.limit === 'function') {
        evQuery = evQuery.limit(Math.max(40, chunk.length * 5));
      }
      const evRes = evQuery && typeof evQuery.then === 'function' ? await evQuery : null;
      if (evRes?.error) {
        if (!isMissingRelationOrColumnError(evRes.error) && failClosedInProd) {
          log.error('[deal-public-guard] batched activity_events revocation query failed; failing closed', {
            error: evRes.error.message ? String(evRes.error.message) : String(evRes.error),
          });
          for (const id of chunk) evRevokedMap.set(id, true);
        }
        continue;
      }

      const evList = Array.isArray(evRes?.data) ? (evRes.data as Record<string, unknown>[]) : [];
      for (const ev of evList) {
        const meta = (ev?.metadata && typeof ev.metadata === 'object' ? ev.metadata : {}) as Record<
          string,
          unknown
        >;
        if (meta.scope === 'recipient_approval' || meta.scope === 'thread') continue;
        const evBId = String(meta.building_id || ev?.entity_id || '').trim();
        if (!evBId || !pendingSet.has(evBId) || evRevokedMap.has(evBId)) continue;
        if (ev.event_type === 'link_revoked') evRevokedMap.set(evBId, true);
        else if (ev.event_type === 'link_restored') evRevokedMap.set(evBId, false);
      }
    } catch (err) {
      if (!isMissingRelationOrColumnError(err) && failClosedInProd) {
        log.error('[deal-public-guard] batched activity_events revocation query threw; failing closed', {
          error: err instanceof Error ? err.message : String(err),
        });
        for (const id of chunk) evRevokedMap.set(id, true);
      }
    }
  }

  for (const id of pendingIds) {
    const dbRevoked = wsAnyRevoked.has(id) || evRevokedMap.get(id) === true;
    const rows = wsRowsById.get(id) ?? [];
    const activeRaw = rows.find((r) => !r.deleted_at && r.status !== 'archived');
    const item = rows.length > 0 ? mapWorkspaceRow(activeRaw || rows[0]) : null;

    if (dbRevoked) {
      results.set(id, {
        blocked: true,
        reason: 'revoked',
        ownerId: item?.ownerId ?? null,
        workspaceItemStatus: 'revoked',
        projection: null,
        draftPayloadForOwnerOnly: item?.draftPayload ?? null,
        item,
      });
      continue;
    }

    if (item) {
      if (item.deletedAt || item.status === 'archived') {
        results.set(id, {
          blocked: true,
          reason: 'deleted',
          ownerId: item.ownerId,
          workspaceItemStatus: 'archived',
          projection: null,
          draftPayloadForOwnerOnly: null,
          item,
        });
        continue;
      }

      if (item.revokedAt || item.status === 'revoked') {
        results.set(id, {
          blocked: true,
          reason: 'revoked',
          ownerId: item.ownerId,
          workspaceItemStatus: 'revoked',
          projection: null,
          draftPayloadForOwnerOnly: item.draftPayload,
          item,
        });
        continue;
      }

      const pubRaw = rows.find(
        (r) =>
          (r.status === 'published' || r.status === 'sent') &&
          !r.deleted_at &&
          !r.revoked_at &&
          Boolean(r.published_snapshot),
      );
      const projection = toProjectionFromItem(pubRaw ? mapWorkspaceRow(pubRaw) : item);
      const isPublished =
        Boolean(projection?.snapshot) &&
        (item.status === 'published' || item.status === 'sent');

      if (!isPublished) {
        results.set(id, {
          blocked: true,
          reason: 'not_published',
          ownerId: item.ownerId,
          workspaceItemStatus: item.status || 'draft',
          projection: null,
          draftPayloadForOwnerOnly: item.draftPayload,
          item,
        });
        continue;
      }

      results.set(id, {
        blocked: false,
        ownerId: item.ownerId,
        workspaceItemStatus: item.status,
        projection,
        draftPayloadForOwnerOnly: item.draftPayload,
        item,
      });
      continue;
    }

    results.set(id, {
      blocked: false,
      ownerId: null,
      workspaceItemStatus: null,
      projection: null,
      draftPayloadForOwnerOnly: null,
      item: null,
    });
  }

  return results;
}

export interface OgDealGuardResult {
  blocked: boolean;
  quickRec: StoredQuickImRecord | null;
  snapshot: GuardRecord | null;
  snapshotCard4: GuardRecord | null;
  demoAllowed: boolean;
}

/** Extracts published-snapshot card4 fields without exposing draft payloads. */
export function extractSnapshotCard4(
  projection: PublicWorkspaceProjectionResult['projection'] | null | undefined
): GuardRecord | null {
  const snap = projection?.snapshot;
  if (!snap || typeof snap !== 'object') return null;
  if (snap.card4 && typeof snap.card4 === 'object') return snap.card4 as GuardRecord;
  return snap;
}

/** Shared fail-closed public guard for all 4 OG deal image routes. */
export async function resolveOgDealGuard(
  id: string,
  supabase: GuardSupabase | unknown
): Promise<OgDealGuardResult> {
  const guard = await resolvePublicDealWorkspaceGuard({ id, supabase });
  const isNonPublicWorkspaceItem =
    Boolean(guard.workspaceItemStatus) &&
    !PUBLIC_WORKSPACE_ITEM_STATUSES.includes(guard.workspaceItemStatus!);

  if (guard.blocked || isNonPublicWorkspaceItem) {
    return {
      blocked: true,
      quickRec: null,
      snapshot: null,
      snapshotCard4: null,
      demoAllowed: false,
    };
  }

  let quickRec: StoredQuickImRecord | null = null;
  if (allowDealPublicMemoryFallback()) {
    quickRec =
      getQuickImRecord(id) ||
      (await resolveOrSynthesizeQuickImRecord(id, supabase).catch(() => undefined)) ||
      null;
    if (quickRec?.isRevoked) {
      return {
        blocked: true,
        quickRec: null,
        snapshot: null,
        snapshotCard4: null,
        demoAllowed: false,
      };
    }
  }

  return {
    blocked: false,
    quickRec,
    snapshot: guard.projection?.snapshot ?? null,
    snapshotCard4: extractSnapshotCard4(guard.projection),
    demoAllowed: !isDemoSeedDisabledForProd(id),
  };
}
