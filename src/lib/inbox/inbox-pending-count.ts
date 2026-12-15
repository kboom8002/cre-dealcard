import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireBroker } from '@/lib/auth-guard';
import { createServiceClient } from '@/lib/supabase/service';
import {
  getInboxState,
  isDealCardDeleted,
  isUuid,
  listAllQuickImRecords,
} from '@/lib/im-lite/quick-generate-store';
import { allowDealPublicMemoryFallback } from '@/lib/im-lite/im-public-guard';
import { isRealProductionRuntime } from '@/lib/env';
import {
  listWorkspaceItemsForOwner,
  type WorkspaceItemRecord,
} from '@/lib/workspace/workspace-repository';
import { normalizeClientEmail } from '@/domain/inbox/inbox-outbound';
import { parseGateRequestReason } from './inbox-helpers';
import { canonicalKrPhoneDigits } from './upsert-broker-client';
import { createModuleLogger } from '@/lib/logger';

const log = createModuleLogger('inbox-pending-count');

export const allowMemoryFallback = () =>
  !isRealProductionRuntime() && process.env.DISABLE_MEMORY_STORE !== '1';

export const safeQ = <T>(q: any, fallback: T): Promise<T> => {
  if (!q || typeof q !== 'object') return Promise.resolve(fallback);
  let target = q;
  if (typeof target.then !== 'function' && typeof target.limit === 'function') {
    try {
      target = target.limit(1000);
    } catch {
      return Promise.resolve(fallback);
    }
  }
  if (target && typeof target.then === 'function') {
    return Promise.resolve(target).catch(() => fallback);
  }
  if (Array.isArray(target.data)) {
    return Promise.resolve(target as T);
  }
  return Promise.resolve(fallback);
};

export function buildOwnedEventOrClause(ownedIds: string[], userId: string): string {
  const clauses: string[] = [];
  const uuidIds = ownedIds.filter((id) => isUuid(id)).slice(0, 40);
  const safeMetaIds = ownedIds.filter((id) => /^[a-zA-Z0-9_-]{1,80}$/.test(id)).slice(0, 40);
  if (uuidIds.length > 0) clauses.push(`entity_id.in.(${uuidIds.join(',')})`);
  if (safeMetaIds.length > 0) clauses.push(`metadata->>building_id.in.(${safeMetaIds.join(',')})`);
  if (/^[a-zA-Z0-9_-]{1,80}$/.test(userId)) clauses.push(`metadata->>broker_id.eq.${userId}`);
  return clauses.join(',');
}

export interface PendingCountPreloadedData {
  wsItems?: WorkspaceItemRecord[];
  dbBuildingsRaw?: Array<{ id?: string | null; status?: string | null }>;
  activities?: Array<{
    id?: string;
    event_type?: string | null;
    entity_id?: string | null;
    actor_id?: string | null;
    metadata?: Record<string, unknown> | null;
    created_at?: string | null;
  }>;
  throwOnQueryError?: boolean;
}

/**
 * Single canonical SSOT for broker pending approval count across:
 * - `/broker` Home (`getAggregatedBrokerHomeData` / `getInboxPendingCount`)
 * - `WorkspaceShell` topbar & bottom nav (`/api/broker/inbox/pending-count`)
 * - `/broker/w/inbox` summary banner (`IM 승인 대기 N건`)
 */
export async function computeBrokerInboxPendingCount(
  supabase: SupabaseClient | any,
  userId: string,
  preloaded?: PendingCountPreloadedData,
): Promise<number> {
  if (!userId) return 0;

  const allowMem = allowMemoryFallback() && allowDealPublicMemoryFallback();
  const gateDecisions: Record<string, { status?: string }> = allowMem
    ? (getInboxState().gateDecisions as Record<string, { status?: string }>) || {}
    : {};
  const decidedIds = new Set<string>(
    Object.entries(gateDecisions)
      .filter(([, v]) => v?.status === 'approved' || v?.status === 'rejected')
      .map(([k]) => k),
  );

  const verifiedOwnedUuids = new Set<string>();
  const forbiddenBuildings = new Set<string>();
  const deletedBuildings = new Set<string>();
  const ownedIds = new Set<string>();

  if (allowMem) {
    for (const rec of listAllQuickImRecords()) {
      const recOwnerId = (rec as { ownerId?: string | null }).ownerId;
      if (recOwnerId === userId && rec.buildingId && !isDealCardDeleted(rec.buildingId)) {
        ownedIds.add(String(rec.buildingId));
      }
    }
  }

  const ownedActQ = (() => {
    let q: any = supabase
      .from('activity_events')
      .select('event_type, entity_id, metadata, created_at')
      .eq('actor_id', userId)
      .in('event_type', [
        'im_upserted',
        'im_restored',
        'im_deleted',
        'dealcard_upserted',
        'dealcard_restored',
        'dealcard_deleted',
        'deal_deleted',
      ]);
    if (typeof q?.order === 'function') q = q.order('created_at', { ascending: false });
    if (typeof q?.limit === 'function') q = q.limit(120);
    return q;
  })();

  const [wsItemsResolved, bldgRowsResolved, ownedActsResolved] = await Promise.all([
    preloaded?.wsItems
      ? Promise.resolve(preloaded.wsItems)
      : listWorkspaceItemsForOwner(supabase, {
          ownerId: userId,
          limit: 500,
          includeArchived: true,
        })
          .then((r) => r.items || [])
          .catch(() => [] as WorkspaceItemRecord[]),
    preloaded?.dbBuildingsRaw
      ? Promise.resolve(preloaded.dbBuildingsRaw)
      : safeQ<any>(
          supabase.from('building_ssot_lite').select('id, status').eq('owner_id', userId),
          { data: [] },
        ).then((r) => (Array.isArray(r?.data) ? r.data : [])),
    preloaded?.activities
      ? Promise.resolve(preloaded.activities)
      : isUuid(userId)
        ? safeQ<any>(ownedActQ, { data: [] }).then((r) => (Array.isArray(r?.data) ? r.data : []))
        : Promise.resolve([]),
  ]);

  const activeWsAliases = new Set<string>();
  for (const wsItem of wsItemsResolved || []) {
    if (wsItem.ownerId && wsItem.ownerId !== userId) continue;
    if (wsItem.status === 'archived' || wsItem.deletedAt) continue;
    const keys = [wsItem.buildingId, wsItem.legacyId, wsItem.id].filter((x): x is string => Boolean(x));
    keys.forEach((k) => activeWsAliases.add(k));
    verifiedOwnedUuids.add(wsItem.id);
    if (wsItem.buildingId) verifiedOwnedUuids.add(wsItem.buildingId);
    ownedIds.add(wsItem.buildingId || wsItem.legacyId || wsItem.id);
  }
  for (const wsItem of wsItemsResolved || []) {
    if (wsItem.ownerId && wsItem.ownerId !== userId) continue;
    if (wsItem.status === 'archived' || wsItem.deletedAt) {
      const keys = [wsItem.buildingId, wsItem.legacyId, wsItem.id].filter((x): x is string => Boolean(x));
      keys.forEach((k) => {
        if (!activeWsAliases.has(k)) {
          deletedBuildings.add(k);
          ownedIds.delete(k);
        }
      });
    }
  }

  for (const b of bldgRowsResolved || []) {
    const idStr = b?.id ? String(b.id) : '';
    if (!idStr) continue;
    if (b.status === 'archived' || (allowMem && isDealCardDeleted(idStr))) {
      if (!activeWsAliases.has(idStr)) {
        deletedBuildings.add(idStr);
        ownedIds.delete(idStr);
      }
    } else {
      deletedBuildings.delete(idStr);
      verifiedOwnedUuids.add(idStr);
      ownedIds.add(idStr);
    }
  }

  const seenBldg = new Set<string>();
  for (const act of ownedActsResolved || []) {
    if (
      act.event_type !== 'im_upserted' &&
      act.event_type !== 'im_restored' &&
      act.event_type !== 'im_deleted' &&
      act.event_type !== 'dealcard_upserted' &&
      act.event_type !== 'dealcard_restored' &&
      act.event_type !== 'dealcard_deleted' &&
      act.event_type !== 'deal_deleted'
    ) {
      continue;
    }
    const meta = (act.metadata as Record<string, any>) || {};
    const bId = String(
      meta.building_id || (meta.im_item as any)?.buildingId || (meta.im_item as any)?.id || act.entity_id || '',
    ).trim();
    if (!bId || bId === userId || seenBldg.has(bId)) continue;
    seenBldg.add(bId);
    if (
      act.event_type === 'im_deleted' ||
      act.event_type === 'dealcard_deleted' ||
      act.event_type === 'deal_deleted' ||
      (allowMem && isDealCardDeleted(bId))
    ) {
      if (!activeWsAliases.has(bId)) {
        deletedBuildings.add(bId);
        ownedIds.delete(bId);
      }
    } else if (!deletedBuildings.has(bId)) {
      ownedIds.add(bId);
    }
  }

  const unverifiedUuids = Array.from(ownedIds).filter((id) => isUuid(id) && !verifiedOwnedUuids.has(id));
  if (unverifiedUuids.length > 0) {
    let checkQ: any = supabase.from('building_ssot_lite').select('id, owner_id, status');
    if (typeof checkQ?.in === 'function') checkQ = checkQ.in('id', unverifiedUuids);
    const checkRes = await safeQ<any>(checkQ, { data: [] });
    for (const row of checkRes?.data || []) {
      const rId = String(row?.id || '');
      if (rId && ((row.owner_id && String(row.owner_id) !== userId) || row.status === 'archived')) {
        forbiddenBuildings.add(rId);
        ownedIds.delete(rId);
      }
    }
  }

  const buildingIds = Array.from(ownedIds);
  if (buildingIds.length === 0) return 0;

  const archivedThreadIds = new Set<string>();
  const govEventsSource = preloaded?.activities
    ? preloaded.activities
    : isUuid(userId)
      ? await (async () => {
          let actQ: any = supabase
            .from('activity_events')
            .select('event_type, metadata, created_at')
            .eq('actor_id', userId)
            .in('event_type', [
              'gate_request_approved',
              'gate_request_rejected',
              'gate_request_reset',
              'inbox_thread_archived',
              'inbox_thread_unarchived',
            ]);
          if (typeof actQ?.order === 'function') actQ = actQ.order('created_at', { ascending: false });
          if (typeof actQ?.limit === 'function') actQ = actQ.limit(500);
          const actRes = await safeQ<any>(actQ, { data: [] });
          return Array.isArray(actRes?.data) ? actRes.data : [];
        })()
      : [];

  const seenDecisionKeys = new Set<string>();
  const seenArchiveKeys = new Set<string>();
  for (const ev of govEventsSource || []) {
    const meta = ev?.metadata && typeof ev.metadata === 'object' ? (ev.metadata as Record<string, any>) : {};
    const keys = Array.from(
      new Set([meta.thread_id, meta.gate_request_id, meta.request_id].filter(Boolean).map(String)),
    );
    if (ev.event_type === 'inbox_thread_archived' || ev.event_type === 'inbox_thread_unarchived') {
      for (const k of keys) {
        if (seenArchiveKeys.has(k)) continue;
        seenArchiveKeys.add(k);
        if (ev.event_type === 'inbox_thread_archived') archivedThreadIds.add(k);
        else archivedThreadIds.delete(k);
      }
      continue;
    }
    if (
      ev.event_type === 'gate_request_approved' ||
      ev.event_type === 'gate_request_rejected' ||
      ev.event_type === 'gate_request_reset'
    ) {
      for (const k of keys) {
        if (seenDecisionKeys.has(k)) continue;
        seenDecisionKeys.add(k);
        if (ev.event_type === 'gate_request_reset') decidedIds.delete(k);
        else decidedIds.add(k);
      }
    }
  }

  const isUndecided = (rawId: string) =>
    Boolean(rawId) &&
    !decidedIds.has(rawId) &&
    !decidedIds.has(`srv-${rawId}`) &&
    !decidedIds.has(`thread_${rawId}`) &&
    !archivedThreadIds.has(rawId) &&
    !archivedThreadIds.has(`srv-${rawId}`) &&
    !archivedThreadIds.has(`thread_${rawId}`);

  const uuidBuildingIds = buildingIds.filter((id) => isUuid(id));
  const scopedOrExpr = buildOwnedEventOrClause(buildingIds, userId);
  const pendingIdSet = new Set<string>();
  const seenLeadSignatures = new Set<string>();

  const registerPendingLead = (
    rawId: string,
    bId: string,
    rawPhone?: unknown,
    rawEmail?: unknown,
  ) => {
    if (!rawId || pendingIdSet.has(rawId)) return;
    const phoneDigits = canonicalKrPhoneDigits(typeof rawPhone === 'string' ? rawPhone : '');
    const emailNorm = normalizeClientEmail(typeof rawEmail === 'string' ? rawEmail : null) || '';
    if (bId && phoneDigits.length >= 9) {
      const phoneKey = `${bId}::p:${phoneDigits}`;
      if (seenLeadSignatures.has(phoneKey)) return;
      seenLeadSignatures.add(phoneKey);
    }
    if (bId && emailNorm) {
      const emailKey = `${bId}::e:${emailNorm}`;
      if (seenLeadSignatures.has(emailKey)) return;
      seenLeadSignatures.add(emailKey);
    }
    pendingIdSet.add(rawId);
  };

  const [grRes, inqResInit, evRes] = await Promise.all([
    uuidBuildingIds.length > 0
      ? (async () => {
          const selectGrChunk = (chunk: string[]) => {
            let q: any = supabase.from('gate_requests').select('id, building_id, status, reason');
            if (typeof q?.in === 'function') {
              q = q.in('status', ['submitted', 'broker_review']).in('building_id', chunk);
            }
            return safeQ<any>(q, { data: [] });
          };
          if (uuidBuildingIds.length <= 50) {
            return selectGrChunk(uuidBuildingIds);
          }
          const chunks: string[][] = [];
          for (let i = 0; i < uuidBuildingIds.length; i += 50) {
            chunks.push(uuidBuildingIds.slice(i, i + 50));
          }
          const parts = await Promise.all(chunks.map((c) => selectGrChunk(c)));
          const firstErr = parts.find((p) => Boolean(p?.error))?.error;
          const merged = parts.flatMap((p) => (Array.isArray(p?.data) ? p.data : []));
          return { data: merged, error: firstErr };
        })()
      : Promise.resolve({ data: [] }),
    safeQ<any>(
      supabase
        .from('im_inquiry_requests')
        .select('id, building_id, status, requester_phone, requester_email')
        .eq('broker_user_id', userId),
      { data: [] },
    ),
    scopedOrExpr
      ? (() => {
          let q: any = supabase
            .from('activity_events')
            .select('id, event_type, entity_id, metadata, created_at')
            .in('event_type', ['gate_request_created', 'intent.pro_im_request']);
          if (typeof q?.or === 'function') q = q.or(scopedOrExpr);
          if (typeof q?.order === 'function') q = q.order('created_at', { ascending: false });
          if (typeof q?.limit === 'function') q = q.limit(100);
          return safeQ<any>(q, { data: [] });
        })()
      : Promise.resolve({ data: [] }),
  ]);

  if (preloaded?.throwOnQueryError && (grRes?.error || evRes?.error)) {
    throw new Error('INBOX_PENDING_QUERY_FAILED');
  }

  for (const row of grRes?.data || []) {
    const rId = String(row?.id || '');
    const bId = String(row?.building_id || '');
    if (
      rId &&
      uuidBuildingIds.includes(bId) &&
      (row.status === 'submitted' || row.status === 'broker_review') &&
      isUndecided(rId)
    ) {
      const parsed = row?.reason ? parseGateRequestReason(row.reason) : null;
      registerPendingLead(rId, bId, parsed?.requesterPhone, parsed?.requesterEmail);
    }
  }

  let inqRes = inqResInit;
  if (inqRes?.error) {
    inqRes = await safeQ<any>(
      supabase
        .from('im_inquiry_requests')
        .select('id, building_id, requester_phone, requester_email, message')
        .eq('broker_user_id', userId),
      { data: [] },
    );
    if (inqRes?.error) {
      inqRes = await safeQ<any>(
        supabase.from('im_inquiry_requests').select('id, building_id').eq('broker_user_id', userId),
        { data: [] },
      );
    }
  }
  for (const row of inqRes?.data || []) {
    const rId = String(row?.id || '');
    const bId = row?.building_id ? String(row.building_id) : '';
    const isDeletedNotOwned = Boolean(bId && deletedBuildings.has(bId) && !ownedIds.has(bId));
    if (bId && (forbiddenBuildings.has(bId) || isDeletedNotOwned)) continue;
    const st = typeof row?.status === 'string' ? row.status.trim() : '';
    if (rId && (!st || st === 'submitted' || st === 'pending' || st === 'broker_review') && isUndecided(rId)) {
      const parsedMsg = row?.message ? parseGateRequestReason(row.message) : null;
      registerPendingLead(
        rId,
        bId,
        row?.requester_phone || parsedMsg?.requesterPhone,
        row?.requester_email || parsedMsg?.requesterEmail,
      );
    }
  }

  for (const ev of evRes?.data || []) {
    const meta = (ev?.metadata as Record<string, any>) || {};
    if (meta.broker_id && String(meta.broker_id) !== userId) continue;
    const bId = String(meta.building_id || ev.entity_id || '').trim();
    if (!bId || forbiddenBuildings.has(bId) || deletedBuildings.has(bId)) continue;
    if (!((meta.broker_id && String(meta.broker_id) === userId) || ownedIds.has(bId))) continue;
    const gateId = String(meta.gate_request_id || ev.entity_id || `gr-act-${ev.id}`);
    const evType = String((ev as Record<string, unknown>).event_type || 'gate_request_created');
    if (isUuid(bId) && (!meta.gate_request_id || isUuid(gateId))) continue;
    if (evType === 'gate_request_created' && isUuid(bId) && isUuid(gateId)) continue;
    if (isUndecided(gateId)) {
      registerPendingLead(
        gateId,
        bId,
        meta.requester_phone || meta.phone || meta.contact,
        meta.requester_email || meta.email,
      );
    }
  }

  return pendingIdSet.size;
}

export async function handleGetPendingCount(req: NextRequest) {
  try {
    const guard = await requireBroker(req);
    if (guard.error) {
      // Per IB-28 / SEC-G02 contract, unauthenticated (401) polling returns count: 0 cleanly
      // without leaking tenant data, while non-401 errors (e.g., 403) propagate fail-closed.
      if (guard.error.status === 401) {
        return NextResponse.json({ ok: true, count: 0 });
      }
      return guard.error;
    }
    if (!guard.user?.id) {
      return NextResponse.json({ ok: true, count: 0 });
    }
    const userId = guard.user.id;
    const supabase = createServiceClient();
    const pendingCount = await computeBrokerInboxPendingCount(supabase, userId);

    return NextResponse.json({ ok: true, count: pendingCount, pendingCount });
  } catch (err) {
    log.error('GET /api/broker/inbox/pending-count failed', {
      message: err instanceof Error ? err.message : 'unknown_error',
    });
    return NextResponse.json(
      { ok: false, error: '미확인 요청 건수를 조회하지 못했습니다.' },
      { status: 500 },
    );
  }
}
