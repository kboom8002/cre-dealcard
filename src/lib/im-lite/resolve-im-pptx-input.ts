/**
 * Shared request resolver for Mobile IM PPTX and Vector PDF export routes.
 * Preserves identical auth, rate-limit, governance/revocation, DB/workspace/memory resolution,
 * broker SSOT lookup, tier enforcement, and geocoding/poison guards.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import type { ReleaseTier } from '@/domain/building/im-core';
import type { MobileImPptxInput } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { getServerViewer } from '@/lib/server-viewer';
import { isOwnerOrAdmin } from '@/domain/public-projection/access';
import {
  isImDocStatusPublic,
  PUBLIC_IM_DOC_STATUSES,
  NON_PUBLIC_DOCUMENT_STATUSES,
} from '@/domain/public-projection/visibility';
import {
  allowDealPublicMemoryFallback,
  buildGovernanceUnavailableResponse,
  buildLinkRevokedResponse,
  buildShareTokenRequiredResponse,
  isAllowedPublicDemoIm,
  isBuildingWideRevocationEvent,
  isDemoSeedDisabledForProd,
  isPreCutoverSchemaError,
  resolveWorkspaceImGuard,
} from '@/lib/im-lite/im-public-guard';
import { verifyShareLinkToken } from '@/lib/security/share-link-tokens';
import { checkRateLimit } from '@/lib/rate-limiter';
import { createModuleLogger } from '@/lib/logger';
import {
  extractImDisclosurePolicyFromBody,
  maskImAddressToDong,
  type ImDisclosurePolicy,
} from '@/domain/building/mobile-im/disclosure-policy';
import { stripPrivateBrokerMemoFromBody } from '@/domain/building/mobile-im/broker-extras';
import {
  resolveCanonicalCoords,
  resolveCanonicalPnuAndParcels,
} from '@/lib/im-lite/canonical-im-fields';
import {
  buildDisclosureDenyTokens,
  sanitizeTextWithDisclosurePolicy,
  type DisclosureDenyTokens,
} from '@/domain/building/mobile-im/export-leak-scanner';
import {
  scrubBodyForBlindPptxExport,
  scrubBuildingForBlindPptxExport,
} from '@/lib/im-lite/blind-pptx-scrubber';

const log = createModuleLogger('resolve-im-render-request');

function mergeNonZeroFields(
  baseObj: Record<string, any> | undefined,
  overrideObj: Record<string, any> | undefined
): Record<string, any> {
  const out: Record<string, any> = { ...(baseObj || {}) };
  if (!overrideObj || typeof overrideObj !== 'object') return out;
  for (const [k, v] of Object.entries(overrideObj)) {
    const prev = out[k];
    const hasPrev =
      prev !== undefined &&
      prev !== null &&
      prev !== '' &&
      !(typeof prev === 'number' && prev === 0) &&
      !(Array.isArray(prev) && prev.length === 0);
    const isEmptyOverride =
      v === undefined ||
      v === null ||
      v === '' ||
      (typeof v === 'number' && v === 0) ||
      (Array.isArray(v) && v.length === 0);
    if (hasPrev && isEmptyOverride) {
      continue;
    }
    out[k] = v;
  }
  return out;
}

export interface ResolvedImRenderContext {
  ok: true;
  startedAt: number;
  pptxInput: MobileImPptxInput;
  doc: any;
  building: any;
  effectiveTier: 'basic' | 'pro';
  quickRec: any;
  supabase: any;
  buildingName: string;
  isPrivilegedViewer: boolean;
  disclosurePolicy: ImDisclosurePolicy;
  disclosureDenyTokens: DisclosureDenyTokens;
}

export type ResolveImRenderResult =
  | ResolvedImRenderContext
  | { ok: false; response: NextResponse };

export async function resolveImLiteRenderRequest(
  req: NextRequest,
  buildingId: string,
  opts: { rateLimitBucket: string; labelKo: string }
): Promise<ResolveImRenderResult> {
  const startedAt = Date.now();
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const rateLimit = process.env.NODE_ENV === 'development' ? 1000 : 60;
  const isAllowed = await checkRateLimit(ip, opts.rateLimitBucket, rateLimit, 3600 * 1000);
  if (!isAllowed) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Rate limit exceeded',
          reason: `${opts.labelKo} 요청이 일시적으로 많습니다.`,
          suggestion: '약 1분 뒤에 다시 다운로드 버튼을 눌러주세요.',
        },
        { status: 429 }
      ),
    };
  }

  const searchParams = req.nextUrl.searchParams;
  const docId = searchParams.get('doc_id') || searchParams.get('docId');
  const token = searchParams.get('token')?.trim() || null;
  const requestedTierParam = searchParams.get('tier');
  const presetParam = searchParams.get('preset');
  const editionParam = searchParams.get('editorialEdition') || searchParams.get('edition');
  const layoutProfileParam = searchParams.get('layoutProfile') || searchParams.get('layout_profile');
  const normalizedLayoutProfileParam =
    layoutProfileParam === 'v2.0' || layoutProfileParam === 'v2.5'
      ? layoutProfileParam
      : undefined;

  if (isDemoSeedDisabledForProd(buildingId)) {
    return { ok: false, response: NextResponse.json({ error: 'Building not found' }, { status: 404 }) };
  }

  if (token) {
    const tokenCheck = await verifyShareLinkToken({ token, buildingId });
    if (!tokenCheck.valid) {
      if (tokenCheck.reason === 'lookup_failed') {
        return { ok: false, response: buildGovernanceUnavailableResponse() };
      }
      return { ok: false, response: buildLinkRevokedResponse(403) };
    }
  }

  const memoryFallbackAllowed = allowDealPublicMemoryFallback();
  const { getQuickImRecord, resolveOrSynthesizeQuickImRecord, isUuid, getInboxState } = await import(
    '@/lib/im-lite/quick-generate-store'
  );
  const { isBuildingShareLinkRevoked } = await import('@/lib/security/share-link-tokens');
  const memRec = memoryFallbackAllowed
    ? (docId ? getQuickImRecord(docId) : undefined) || getQuickImRecord(buildingId)
    : undefined;

  const { env, getServerEnv } = await import('@/lib/env');
  const srvEnv = getServerEnv();
  const supabase = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    srvEnv.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  let viewer: any = null;
  try {
    viewer = await getServerViewer();
  } catch {
    viewer = null;
  }

  const hasAuthenticatedViewer = Boolean(viewer?.userId || viewer?.id);
  if (!token && !hasAuthenticatedViewer && !isAllowedPublicDemoIm(buildingId)) {
    return { ok: false, response: buildShareTokenRequiredResponse() };
  }

  const wsGuard = await resolveWorkspaceImGuard(supabase, buildingId);
  if (wsGuard.governanceUnavailable) {
    return { ok: false, response: buildGovernanceUnavailableResponse() };
  }
  if (wsGuard.isDeleted) {
    return { ok: false, response: NextResponse.json({ error: 'IM document has been deleted' }, { status: 404 }) };
  }
  if ((wsGuard.isRevoked || wsGuard.itemRevoked) && !isOwnerOrAdmin(viewer, wsGuard.ownerId)) {
    return { ok: false, response: buildLinkRevokedResponse(403) };
  }
  if (wsGuard.isDraft && !wsGuard.snapshot && !isOwnerOrAdmin(viewer, wsGuard.ownerId)) {
    return { ok: false, response: NextResponse.json({ error: 'Valid IM document not found' }, { status: 404 }) };
  }

  let latestDeletedTime = 0;
  let dbRevoked: boolean | undefined;
  let dbRevokeTime = 0;
  const queryScopedEvents = async (
    eventTypes: string[],
    extraDocId?: string | null
  ): Promise<{ rows: any[]; error: any }> => {
    const safeIds = [buildingId, extraDocId]
      .map((v) => String(v || '').trim())
      .filter((v) => /^[A-Za-z0-9_.:-]+$/.test(v));
    const buildOr = (withCol: boolean) => {
      const parts: string[] = [];
      for (const id of safeIds) {
        if (withCol) parts.push(`building_id.eq.${id}`);
        if (isUuid(id)) parts.push(`entity_id.eq.${id}`);
        parts.push(`metadata->>building_id.eq.${id}`);
      }
      return parts.join(',');
    };

    let q: any = supabase
      .from('activity_events')
      .select('event_type, entity_id, building_id, metadata, created_at')
      .in('event_type', eventTypes);
    if (safeIds.length > 0) {
      if (typeof q?.or === 'function') {
        q = q.or(buildOr(true));
      } else if (typeof q?.eq === 'function') {
        q = q.eq('building_id', buildingId);
      }
    }
    let res = await q.order('created_at', { ascending: false }).limit(50);
    if (
      res?.error &&
      (String(res.error.code || '') === '42703' ||
        String(res.error.code || '') === 'PGRST204' ||
        /column .* does not exist/i.test(String(res.error.message || '')))
    ) {
      let fb: any = supabase
        .from('activity_events')
        .select('event_type, entity_id, metadata, created_at')
        .in('event_type', eventTypes);
      if (safeIds.length > 0 && typeof fb?.or === 'function') {
        const expr = buildOr(false);
        if (expr) fb = fb.or(expr);
      }
      res = await fb.order('created_at', { ascending: false }).limit(50);
    }
    return {
      rows: Array.isArray(res?.data) ? res.data : [],
      error: res?.error ?? null,
    };
  };

  try {
    const [imRes, govRes] = await Promise.all([
      queryScopedEvents(['im_upserted', 'im_deleted', 'im_restored'], docId),
      queryScopedEvents(['link_revoked', 'link_restored']),
    ]);

    if (govRes.error && !isPreCutoverSchemaError(govRes.error)) {
      log.error(
        { code: govRes.error.code, message: govRes.error.message, buildingId },
        '[IM-EXPORT] governance revocation lookup failed'
      );
      return { ok: false, response: buildGovernanceUnavailableResponse() };
    }

    const imEvents = imRes.rows;
    const govEvents = govRes.rows;

    if (Array.isArray(imEvents)) {
      for (const ev of imEvents) {
        const meta = (ev?.metadata && typeof ev.metadata === 'object' ? ev.metadata : {}) as Record<string, any>;
        const evBId = String(ev?.building_id || meta.building_id || ev?.entity_id || '');
        const evImId = String(meta.im_id || meta.im_item?.id || '');
        const evItemBid = String(meta.im_item?.buildingId || '');
        if (
          evBId !== buildingId &&
          evImId !== buildingId &&
          evItemBid !== buildingId &&
          (!docId || (evBId !== docId && evImId !== docId))
        ) {
          continue;
        }
        if (ev.event_type === 'im_deleted') {
          latestDeletedTime = Date.parse(ev.created_at || '') || Date.now();
        }
        break;
      }
    }

    if (Array.isArray(govEvents)) {
      for (const row of govEvents) {
        const meta = (row?.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Record<string, any>;
        const evBldId = String(row?.building_id || meta.building_id || row?.entity_id || '').trim();
        if (evBldId !== buildingId) continue;
        if (!isBuildingWideRevocationEvent(meta)) continue;
        if (row.event_type === 'link_revoked') {
          dbRevoked = true;
          dbRevokeTime = Date.parse(String(meta.revoked_at || row.created_at || '')) || 0;
          break;
        }
        if (row.event_type === 'link_restored') {
          dbRevoked = false;
          dbRevokeTime = Date.parse(String(meta.restored_at || row.created_at || '')) || 0;
          break;
        }
      }
    }
  } catch (govEx) {
    if (!isPreCutoverSchemaError(govEx)) {
      log.error({ buildingId, err: govEx }, '[IM-EXPORT] governance revocation lookup threw');
      return { ok: false, response: buildGovernanceUnavailableResponse() };
    }
  }

  let buildingRow: any = null;
  let buildingOwnerId: string | null = null;
  const IM_DOC_TYPES = ['mobile_im', 'im_lite', 'im_lite_draft'];
  let dbDoc: any = null;

  if (isUuid(buildingId)) {
    try {
      const { data: bRow } = await supabase
        .from('building_ssot_lite')
        .select('*')
        .eq('id', buildingId)
        .maybeSingle();
      buildingRow = bRow;
      buildingOwnerId = (buildingRow?.owner_id as string | null | undefined) ?? null;

      if (docId) {
        const { data: requested } = await supabase
          .from('document_objects')
          .select('*')
          .eq('building_id', buildingId)
          .in('document_type', IM_DOC_TYPES)
          .eq('id', docId)
          .maybeSingle();
        if (
          requested &&
          (isImDocStatusPublic(requested.status) ||
            isOwnerOrAdmin(viewer, buildingOwnerId, requested.owner_id))
        ) {
          dbDoc = requested;
        }
      }

      if (!dbDoc) {
        const privileged = isOwnerOrAdmin(viewer, buildingOwnerId);
        let latestQuery = supabase
          .from('document_objects')
          .select('*')
          .eq('building_id', buildingId)
          .in('document_type', IM_DOC_TYPES);
        latestQuery = privileged
          ? latestQuery.not('status', 'in', `(${NON_PUBLIC_DOCUMENT_STATUSES.join(',')})`)
          : latestQuery.in('status', [...PUBLIC_IM_DOC_STATUSES]);
        const { data: latest } = await latestQuery
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        dbDoc = latest ?? null;
      }
    } catch {
      // Non-blocking fallback for offline DB
    }
  }

  const prelimPrivileged = isOwnerOrAdmin(
    viewer,
    buildingOwnerId,
    dbDoc?.owner_id ?? wsGuard.ownerId
  );
  const publishedOnlyForRequest = Boolean(token) || !prelimPrivileged;
  const safeMemRec =
    memRec &&
    publishedOnlyForRequest &&
    ((memRec as any).status === 'draft' || (memRec as any).hasUnpublishedEdits === true)
      ? undefined
      : memRec;
  const quickRec =
    latestDeletedTime > 0
      ? null
      : (await resolveOrSynthesizeQuickImRecord(buildingId, supabase, docId, {
          publishedOnly: publishedOnlyForRequest,
        })) || (memoryFallbackAllowed ? safeMemRec : null);

  if (latestDeletedTime > 0) {
    const dbDocUpdatedTime = Date.parse(dbDoc?.updated_at || dbDoc?.created_at || '') || 0;
    if (!dbDoc || latestDeletedTime >= dbDocUpdatedTime) {
      return { ok: false, response: NextResponse.json({ error: 'IM document has been deleted' }, { status: 404 }) };
    }
  }

  const inboxRevokedEntry = memoryFallbackAllowed
    ? getInboxState().revokedBuildings?.[buildingId]
    : undefined;
  const localRevoked = memoryFallbackAllowed
    ? Boolean(inboxRevokedEntry?.revoked || isBuildingShareLinkRevoked(buildingId))
    : false;
  const localRevokeTime = inboxRevokedEntry?.revokedAt ? Date.parse(inboxRevokedEntry.revokedAt) || 0 : 0;
  const effectiveRevoked =
    typeof dbRevoked === 'boolean' && (!localRevokeTime || dbRevokeTime >= localRevokeTime)
      ? dbRevoked
      : localRevoked || dbRevoked === true || Boolean(quickRec?.isRevoked) || dbDoc?.body?.is_revoked === true;

  if (effectiveRevoked && !isOwnerOrAdmin(viewer, buildingOwnerId, dbDoc?.owner_id ?? (quickRec as any)?.ownerId ?? wsGuard.ownerId)) {
    return { ok: false, response: buildLinkRevokedResponse(403) };
  }

  let doc: any = null;
  const wsActivePayload =
    wsGuard.snapshot ||
    (!publishedOnlyForRequest && wsGuard.item?.draftPayload && isOwnerOrAdmin(viewer, buildingOwnerId, wsGuard.ownerId)
      ? wsGuard.item.draftPayload
      : null);
  const wsDocBody =
    wsActivePayload && typeof wsActivePayload === 'object'
      ? (wsActivePayload.fullDocBody || (Array.isArray(wsActivePayload.sections) ? wsActivePayload : null))
      : null;
  if (dbDoc?.body && quickRec?.fullDocBody) {
    const dbBody = dbDoc.body as Record<string, any>;
    const qrBody = quickRec.fullDocBody as Record<string, any>;
    const dbTime = Date.parse(dbDoc.updated_at || dbBody.updated_at || dbBody.approved_at || dbDoc.created_at || '') || 0;
    const qrTime = Date.parse(quickRec?.updatedAt || quickRec?.createdAt || '') || 0;
    const dbIsNewer = dbTime > 0 && (qrTime === 0 || dbTime > qrTime);
    const primary = dbIsNewer ? dbBody : qrBody;
    const secondary = dbIsNewer ? qrBody : dbBody;

    const mergedTop = mergeNonZeroFields(secondary, primary);
    const mergedSsot = mergeNonZeroFields(secondary.ssot_summary, primary.ssot_summary);
    const mergedHero = mergeNonZeroFields(secondary.heroCard, primary.heroCard);
    const getBasicDocPrice = (bDoc: any) =>
      Number(
        bDoc?.facts?.transaction?.askingPriceKrw ??
          bDoc?.facts?.transaction?.askingPriceManwon ??
          0
      );
    const getBasicDocArea = (bDoc: any) =>
      Number(bDoc?.facts?.building?.totalGrossAreaSqm ?? 0);
    const dbBasicTxPrice = getBasicDocPrice(dbBody.basicImDocument);
    const qrBasicTxPrice = getBasicDocPrice(qrBody.basicImDocument);
    const dbBasicArea = getBasicDocArea(dbBody.basicImDocument);
    const qrBasicArea = getBasicDocArea(qrBody.basicImDocument);
    const resolvedBasicImDocument =
      !dbIsNewer &&
      ((qrBasicTxPrice === 0 && dbBasicTxPrice > 0) ||
        (qrBasicArea === 0 && dbBasicArea > 0))
        ? dbBody.basicImDocument
        : primary.basicImDocument || secondary.basicImDocument;

    const canonicalApprovedAt =
      dbBody.approved_at ||
      qrBody.approved_at ||
      (wsGuard.snapshot as Record<string, any> | null)?.approvedAt ||
      (wsGuard.snapshot as Record<string, any> | null)?.approved_at ||
      dbDoc.updated_at ||
      dbDoc.created_at ||
      quickRec.updatedAt ||
      quickRec.createdAt;
    const canonicalAsOfDate =
      dbBody.as_of_date ||
      qrBody.as_of_date ||
      dbBody.ssot_summary?.as_of_date ||
      qrBody.ssot_summary?.as_of_date;

    const mergedBody: Record<string, any> = {
      ...mergedTop,
      ...(canonicalApprovedAt ? { approved_at: canonicalApprovedAt, generated_at: canonicalApprovedAt } : {}),
      ...(canonicalAsOfDate ? { as_of_date: canonicalAsOfDate } : {}),
      ...(resolvedBasicImDocument ? { basicImDocument: resolvedBasicImDocument } : {}),
      ssot_summary: {
        ...mergedSsot,
        coordinates:
          primary.ssot_summary?.coordinates ||
          secondary.ssot_summary?.coordinates ||
          primary.coordinates ||
          secondary.coordinates,
        pnu:
          primary.ssot_summary?.pnu ||
          secondary.ssot_summary?.pnu ||
          primary.pnu ||
          secondary.pnu ||
          buildingRow?.pnu,
      },
      heroCard: mergedHero,
      enrichment: primary.enrichment || secondary.enrichment,
      coordinates:
        primary.coordinates ||
        secondary.coordinates ||
        primary.ssot_summary?.coordinates ||
        secondary.ssot_summary?.coordinates,
      pnu:
        primary.pnu ||
        secondary.pnu ||
        primary.ssot_summary?.pnu ||
        secondary.ssot_summary?.pnu ||
        buildingRow?.pnu,
      pnus: primary.pnus || secondary.pnus,
      parcels: primary.parcels || secondary.parcels,
      floor_leases:
        Array.isArray(primary.floor_leases) && primary.floor_leases.length > 0
          ? primary.floor_leases
          : Array.isArray(secondary.floor_leases)
          ? secondary.floor_leases
          : [],
      rent_roll:
        Array.isArray(primary.rent_roll) && primary.rent_roll.length > 0
          ? primary.rent_roll
          : Array.isArray(secondary.rent_roll)
          ? secondary.rent_roll
          : [],
      photos_v2:
        Array.isArray(primary.photos_v2) && primary.photos_v2.length > 0
          ? primary.photos_v2
          : Array.isArray(secondary.photos_v2)
          ? secondary.photos_v2
          : [],
      photos:
        Array.isArray(primary.photos) && primary.photos.length > 0
          ? primary.photos
          : Array.isArray(secondary.photos)
          ? secondary.photos
          : [],
      photo_urls:
        Array.isArray(primary.photo_urls) && primary.photo_urls.length > 0
          ? primary.photo_urls
          : Array.isArray(secondary.photo_urls)
          ? secondary.photo_urls
          : [],
      sections:
        Array.isArray(primary.sections) && primary.sections.length > 0
          ? primary.sections
          : Array.isArray(secondary.sections)
          ? secondary.sections
          : [],
      broker_contact: primary.broker_contact || secondary.broker_contact,
    };

    doc = {
      ...dbDoc,
      id: dbIsNewer ? dbDoc.id : (quickRec.documentId || dbDoc.id),
      building_id: buildingId,
      owner_id: dbDoc.owner_id ?? quickRec.ownerId ?? null,
      title: dbIsNewer ? (dbDoc.title || primary.buildingName) : (quickRec.buildingName || primary.buildingName || dbDoc.title),
      status: dbDoc.status || 'published',
      body: mergedBody,
    };
  } else if (quickRec?.fullDocBody) {
    doc = {
      id: quickRec.documentId,
      building_id: quickRec.buildingId,
      owner_id: quickRec.ownerId ?? null,
      title: quickRec.buildingName,
      status: 'published',
      body: { ...quickRec.fullDocBody },
    };
  } else if (dbDoc) {
    doc = dbDoc;
  } else if (wsDocBody && wsGuard.item) {
    doc = {
      id: wsGuard.item.id,
      building_id: wsGuard.item.buildingId || buildingId,
      owner_id: wsGuard.item.ownerId,
      title: wsGuard.item.title,
      status: wsGuard.item.status,
      body: { ...wsDocBody },
    };
  }

  if (!doc?.body || !Array.isArray((doc.body as any).sections) || (doc.body as any).sections.length === 0) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Valid IM document not found or document has no sections' }, { status: 404 }),
    };
  }

  const isPrivilegedViewer = isOwnerOrAdmin(
    viewer,
    buildingOwnerId,
    doc.owner_id ?? (quickRec as any)?.ownerId ?? wsGuard.ownerId
  );
  if (doc.body?.is_revoked === true && !isPrivilegedViewer) {
    return { ok: false, response: buildLinkRevokedResponse(403) };
  }
  const isDemoAllowed = isAllowedPublicDemoIm(buildingId) && !wsGuard.item;
  if (!isPrivilegedViewer && !isDemoAllowed && !token) {
    return { ok: false, response: buildShareTokenRequiredResponse() };
  }

  const effectiveTier: 'basic' | 'pro' =
    isPrivilegedViewer && (doc.body?.tier === 'pro' || requestedTierParam === 'pro')
      ? 'pro'
      : 'basic';
  if (effectiveTier !== 'pro') {
    doc.body.preset = doc.body.preset || 'credeal_basic';
    doc.body.tier = 'basic';
  }

  const rawAddr = String(
    doc.body?.ssot_summary?.address ||
    doc.body?.resolved_address ||
    doc.body?.address ||
    buildingRow?.raw_address ||
    ''
  ).trim();
  const canonicalCoords = resolveCanonicalCoords(doc.body, buildingRow);
  const canonicalPnuBundle = resolveCanonicalPnuAndParcels(doc.body, buildingRow);
  let coordLat: number | null = canonicalCoords?.lat ?? null;
  let coordLng: number | null = canonicalCoords?.lng ?? null;
  let resolvedPnu: string | null = canonicalPnuBundle.pnu ?? null;

  const isDangsanAddr = /당산|양평/.test(rawAddr);
  const isExactDangsan1147Addr = /(당산동5가\s*11-47|영신로\s*259)/.test(rawAddr);
  const isDangsanCoord =
    coordLat != null &&
    coordLng != null &&
    Math.abs(coordLat - 37.5342) < 0.0005 &&
    Math.abs(coordLng - 126.9022) < 0.0005;
  const isDrifted4DecSeedCoord =
    coordLat != null &&
    coordLng != null &&
    ((isExactDangsan1147Addr &&
      Math.abs(coordLat - 37.5342) < 0.00005 &&
      Math.abs(coordLng - 126.9022) < 0.00005) ||
      (/서초동\s*1364-28/.test(rawAddr) &&
        Math.abs(coordLat - 37.4836) < 0.0005 &&
        Math.abs(coordLng - 127.0357) < 0.0005) ||
      (/보정동\s*1208-4/.test(rawAddr) &&
        Math.abs(coordLat - 37.3228) < 0.0005 &&
        Math.abs(coordLng - 127.1107) < 0.0005));
  const isDangsanPnu = resolvedPnu === '1156011500100110047';
  if ((!isDangsanAddr && (isDangsanCoord || isDangsanPnu)) || isDrifted4DecSeedCoord) {
    coordLat = null;
    coordLng = null;
    if (!isDangsanAddr) {
      resolvedPnu = null;
      if (doc.body?.pnu === '1156011500100110047') delete doc.body.pnu;
      if (doc.body?.ssot_summary?.pnu === '1156011500100110047') delete doc.body.ssot_summary.pnu;
    }
    if (doc.body?.coordinates) delete doc.body.coordinates;
    if (doc.body?.ssot_summary?.coordinates) delete doc.body.ssot_summary.coordinates;
    if (doc.body?.enrichment?.cadastralMapImage) delete doc.body.enrichment.cadastralMapImage;
  }

  let existingRoadAddr = String(
    doc.body?.ssot_summary?.road_address || buildingRow?.road_address || ''
  ).trim();
  let existingJibunAddr = String(
    doc.body?.ssot_summary?.jibun_address || buildingRow?.jibun_address || ''
  ).trim();
  const hasValidRoadAddr = /[가-힣0-9]+(?:로|길)\s+\d+/.test(existingRoadAddr);

  if ((!coordLat || !coordLng || !hasValidRoadAddr) && rawAddr) {
    try {
      const { resolveAddress } = await import('@/lib/external/address-resolver');
      const geoRes = await Promise.race([
        resolveAddress(rawAddr),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);
      if (geoRes) {
        if ((!coordLat || !coordLng) && geoRes.lat && geoRes.lng) {
          coordLat = geoRes.lat;
          coordLng = geoRes.lng;
        }
        if (!resolvedPnu && geoRes.pnu) {
          resolvedPnu = geoRes.pnu;
        }
        if (!hasValidRoadAddr && geoRes.roadAddress) {
          existingRoadAddr = geoRes.roadAddress;
        }
        if (!existingJibunAddr && geoRes.jibunAddress) {
          existingJibunAddr = geoRes.jibunAddress;
        }
      }
    } catch {
      // Non-blocking on-the-fly geocoding
    }
  }

  if (coordLat && coordLng) {
    doc.body.coordinates = { lat: coordLat, lng: coordLng };
    if (doc.body.ssot_summary && typeof doc.body.ssot_summary === 'object') {
      doc.body.ssot_summary.coordinates = { lat: coordLat, lng: coordLng };
    }
  }
  if (resolvedPnu) {
    doc.body.pnu = resolvedPnu;
    if (doc.body.ssot_summary && typeof doc.body.ssot_summary === 'object') {
      doc.body.ssot_summary.pnu = resolvedPnu;
    }
  }
  if (existingRoadAddr && /[가-힣0-9]+(?:로|길)\s+\d+/.test(existingRoadAddr)) {
    if (doc.body.ssot_summary && typeof doc.body.ssot_summary === 'object') {
      doc.body.ssot_summary.road_address = existingRoadAddr;
    }
  }
  if (existingJibunAddr) {
    if (doc.body.ssot_summary && typeof doc.body.ssot_summary === 'object' && !doc.body.ssot_summary.jibun_address) {
      doc.body.ssot_summary.jibun_address = existingJibunAddr;
    }
  }

  const building = buildingRow ? {
    ...buildingRow,
    address: rawAddr || buildingRow.raw_address,
    pnu: resolvedPnu,
    lat: coordLat,
    lng: coordLng,
    investment_posture: doc.body?.ssot_summary?.investment_posture || doc.body?.investmentPosture || 'income',
  } : (doc.body?.ssot_summary ? {
    id: buildingId,
    owner_id: doc.owner_id ?? null,
    raw_address: rawAddr,
    address: rawAddr,
    pnu: resolvedPnu,
    lat: coordLat,
    lng: coordLng,
    investment_posture: doc.body.ssot_summary?.investment_posture || doc.body.investmentPosture || 'income',
  } : null);

  const DUMMY_BROKER_STRINGS = new Set([
    '담당 공인중개사',
    '전담 부동산중개법인',
    '크리딜 파트너 중개법인',
    '11560-2023-00412',
    '02-558-7700',
    '-',
  ]);
  const cleanBrokerStr = (val: unknown): string | undefined => {
    if (typeof val !== 'string') return undefined;
    const trimmed = val.trim();
    if (!trimmed || DUMMY_BROKER_STRINGS.has(trimmed)) return undefined;
    return trimmed;
  };

  const ownerId = doc?.broker_id ?? doc?.owner_id ?? building?.owner_id;
  const { fetchBrokerContact, toPptxBrokerInput } = await import('@/domain/broker/broker-contact');
  const rawDbBroker = toPptxBrokerInput(
    await fetchBrokerContact(supabase, ownerId, { authEmailFallback: false }),
  );
  const quickBrokerContact = quickRec?.fullDocBody?.broker_contact;
  const broker = quickBrokerContact
    ? {
        display_name: cleanBrokerStr(quickBrokerContact.name ?? quickBrokerContact.brokerName) || cleanBrokerStr(rawDbBroker?.display_name),
        representative_name:
          cleanBrokerStr(
            quickBrokerContact.representative_name ??
              quickBrokerContact.representativeName ??
              quickBrokerContact.representative,
          ) || cleanBrokerStr(rawDbBroker?.representative_name),
        company_name: cleanBrokerStr(quickBrokerContact.company ?? quickBrokerContact.brokerageName) || cleanBrokerStr(rawDbBroker?.company_name),
        phone: cleanBrokerStr(quickBrokerContact.phone ?? quickBrokerContact.brokerPhone) || cleanBrokerStr(rawDbBroker?.phone),
        email: cleanBrokerStr(rawDbBroker?.email),
        registration_no: cleanBrokerStr(quickBrokerContact.registration_no ?? quickBrokerContact.registrationNo) || cleanBrokerStr(rawDbBroker?.registration_no),
        office_address:
          cleanBrokerStr(quickBrokerContact.office_address ?? quickBrokerContact.officeAddress) ||
          cleanBrokerStr(rawDbBroker?.office_address),
        specialty: cleanBrokerStr(rawDbBroker?.specialty),
      }
    : rawDbBroker
    ? {
        display_name: cleanBrokerStr(rawDbBroker.display_name),
        representative_name: cleanBrokerStr(rawDbBroker.representative_name),
        company_name: cleanBrokerStr(rawDbBroker.company_name),
        phone: cleanBrokerStr(rawDbBroker.phone),
        email: cleanBrokerStr(rawDbBroker.email),
        registration_no: cleanBrokerStr(rawDbBroker.registration_no),
        office_address: cleanBrokerStr(rawDbBroker.office_address),
        specialty: cleanBrokerStr(rawDbBroker.specialty),
      }
    : null;

  const body = doc.body ?? {};
  const dataCompleteness = body.dataCompleteness;
  const isDev = process.env.NODE_ENV === 'development';
  if (dataCompleteness && !dataCompleteness.pptxExportAllowed && !isDev) {
    return {
      ok: false,
      response: NextResponse.json({
        error: `${opts.labelKo} 다운로드 불가`,
        reason: '건축물대장 등 필수 공공데이터가 조회되지 않았습니다.',
        suggestion: '건물 주소를 확인하고 IM을 재생성해 주세요.',
        dataStatus: dataCompleteness.buildingRegisterSource,
        qualityGrade: dataCompleteness.qualityGrade,
      }, { status: 422 }),
    };
  }

  const posture = body.investment_posture
    ?? body.investmentPosture
    ?? body.posture
    ?? body.identity?.investmentPosture
    ?? body.identity?.investment_posture
    ?? body.ssot_summary?.investment_posture
    ?? building?.investment_posture
    ?? 'income';

  let grade = body.dataGrade ?? body.dataCompleteness?.qualityGrade ?? body.qualityGrade ?? body.grade;
  if (!grade) {
    try {
      const { computeDataQualityBadge, tierToGrade } = await import(
        '@/domain/building/mobile-im/data-quality-badge'
      );
      const { resolveEnrichment } = await import('@/domain/building/im-core/resolve-enrichment');
      const enriched = resolveEnrichment(body);
      const ssot = body.ssot_summary ?? {};
      const badge = computeDataQualityBadge({
        hasAddress: !!(ssot.address || ssot.raw_address || enriched.meta.address),
        hasPublicData: !!(enriched.buildingRegister || ssot.building_register_source === 'api'),
        hasMonthlyRent: !!(ssot.monthly_rent_total_krw || body.financial?.monthlyRentKrw),
        hasVacancy: ssot.vacancy_pct != null || !!ssot.vacancy_signal,
        hasPhotos: !!(body.photos_v2?.length || body.photos?.length),
        hasAskingPrice: !!(ssot.asking_price_manwon || ssot.price_band),
        hasFloorLeases: !!(body.floor_leases?.length || body.rentRoll?.length),
        hasTotalGrossArea: !!(ssot.total_gross_area_sqm || ssot.size_signal),
        hasLandArea: !!(ssot.land_area_sqm),
      }, posture as any);
      grade = tierToGrade(badge.tier);
    } catch (e) {
      log.error('Grade computation failed', e);
      grade = 'B';
    }
  }
  if (grade === 'D') {
    return {
      ok: false,
      response: NextResponse.json({
        error: 'Grade D documents cannot be exported [G30]',
        reason: '건물 기본 정보(주소·매매 희망가·임대 조건 중 필수 항목)가 부족하여 슬라이드를 구성할 수 없습니다.',
        suggestion: '[기본 IM 수정·재생성] 버튼을 눌러 건물 주소와 매매 희망가를 입력한 뒤 다시 생성해 주세요.',
        qualityGrade: 'D',
      }, { status: 422 }),
    };
  }

  const incomeArchetype = body.incomeArchetype ?? undefined;
  const hasViolation = body.hasViolation ?? body.violationStatus === 'exists';
  const hasJointCollateral = body.hasJointCollateral ?? false;
  const docTier: 'basic' | 'pro' = effectiveTier;
  const isBasicIM = docTier !== 'pro';

  const visualPreset = presetParam || body.preset || (isBasicIM ? 'credeal_basic' : 'credeal_signature');
  const resolvedPreset = isBasicIM ? 'credeal_basic' : visualPreset;

  let brandAccent: string | undefined;
  let brandLogoUrl: string | undefined;
  let effectiveBroker = broker;
  const bodyBroker = body.broker_contact || body.basicImDocument?.facts?.brokerOffice;
  if (bodyBroker) {
    const bName =
      cleanBrokerStr(bodyBroker.brokerName) ||
      (bodyBroker.company ? cleanBrokerStr(bodyBroker.name) : undefined);
    const bRepName =
      cleanBrokerStr(bodyBroker.representative_name) ||
      cleanBrokerStr(bodyBroker.representativeName) ||
      cleanBrokerStr(bodyBroker.representative);
    const bCompany =
      cleanBrokerStr(bodyBroker.brokerageName) ||
      cleanBrokerStr(bodyBroker.company) ||
      (bodyBroker.representative ? cleanBrokerStr(bodyBroker.name) : undefined);
    const bPhone = cleanBrokerStr(bodyBroker.brokerPhone) || cleanBrokerStr(bodyBroker.phone);
    const bEmail = cleanBrokerStr(bodyBroker.email);
    const bRegNo = cleanBrokerStr(bodyBroker.registrationNo) || cleanBrokerStr(bodyBroker.registration_no);
    const bOfficeAddress =
      cleanBrokerStr(bodyBroker.office_address) ||
      cleanBrokerStr(bodyBroker.officeAddress) ||
      (body.basicImDocument?.facts?.brokerOffice === bodyBroker ? cleanBrokerStr(bodyBroker.address) : undefined);
    if (bName || bRepName || bCompany || bPhone || bEmail || bRegNo || bOfficeAddress) {
      effectiveBroker = {
        display_name: bName || effectiveBroker?.display_name,
        representative_name: bRepName || effectiveBroker?.representative_name,
        company_name: bCompany || effectiveBroker?.company_name,
        phone: bPhone || effectiveBroker?.phone,
        email: bEmail || effectiveBroker?.email,
        registration_no: bRegNo || effectiveBroker?.registration_no,
        office_address: bOfficeAddress || effectiveBroker?.office_address,
        specialty: effectiveBroker?.specialty,
      };
    }
  }
  const isCustomPresetId = /^[0-9a-f-]{36}$/i.test(String(visualPreset));
  if (isBasicIM && (visualPreset === 'credeal_basic' || isCustomPresetId)) {
    const { resolveBrandAccent } = await import('@/domain/building/mobile-im/pptx/brand-skin');
    const brand = await resolveBrandAccent({
      supabase: supabase as any,
      ownerId,
      presetParam: isCustomPresetId ? String(visualPreset) : null,
    });
    brandAccent = brand?.accent;
    brandLogoUrl = brand?.logoUrl ?? undefined;
    if (brand?.companyName && (!effectiveBroker || !effectiveBroker.company_name)) {
      effectiveBroker = {
        display_name: effectiveBroker?.display_name,
        representative_name: effectiveBroker?.representative_name,
        company_name: brand.companyName,
        phone: effectiveBroker?.phone,
        email: effectiveBroker?.email,
        registration_no: effectiveBroker?.registration_no,
        office_address: effectiveBroker?.office_address,
        specialty: effectiveBroker?.specialty,
      };
    }
  }

  const watermarkParam = searchParams.get('watermark');
  const shouldWatermark = isPrivilegedViewer
    ? watermarkParam === 'true' || (watermarkParam !== 'false' && Boolean(searchParams.get('requester')))
    : watermarkParam === 'true' || Boolean(searchParams.get('requester'));

  const { isEditorialEditionId } = await import('@/domain/building/mobile-im/pptx/pptx-theme');
  const resolvedEditorialEdition = isEditorialEditionId(editionParam)
    ? editionParam
    : isEditorialEditionId(body?._studioThemeOverrides?.editorialEdition)
      ? body._studioThemeOverrides.editorialEdition
      : isEditorialEditionId(body?.editorialEdition)
        ? body.editorialEdition
        : undefined;
  const renderBody: Record<string, any> = resolvedEditorialEdition
    ? {
        ...body,
        editorialEdition: resolvedEditorialEdition,
        _studioThemeOverrides: {
          ...(body?._studioThemeOverrides || {}),
          editorialEdition: resolvedEditorialEdition,
        },
      }
    : { ...body };
  if (normalizedLayoutProfileParam) {
    renderBody.broker_extras = {
      ...(renderBody.broker_extras && typeof renderBody.broker_extras === 'object'
        ? renderBody.broker_extras
        : {}),
      layout_profile: normalizedLayoutProfileParam,
    };
  }
  const fallbackCanonicalIso =
    renderBody?.approved_at ||
    (wsGuard.snapshot as Record<string, any> | null)?.approvedAt ||
    (wsGuard.snapshot as Record<string, any> | null)?.approved_at ||
    dbDoc?.updated_at ||
    dbDoc?.created_at ||
    wsGuard.item?.updatedAt ||
    renderBody?.as_of_date ||
    renderBody?.ssot_summary?.as_of_date ||
    '2026-01-01T00:00:00.000Z';
  if (renderBody && typeof renderBody === 'object' && !renderBody.approved_at) {
    renderBody.approved_at = fallbackCanonicalIso;
  }

  const disclosurePolicy = extractImDisclosurePolicyFromBody(renderBody);
  const rawTitleForTokens = String(doc.title || body.buildingName || 'Mobile IM');
  const disclosureDenyTokens = buildDisclosureDenyTokens({
    docBody: renderBody,
    building,
    title: rawTitleForTokens,
    broker: effectiveBroker,
    policy: disclosurePolicy,
  });

  const rawPnuForInternalEnrichment = String(
    renderBody?.ssot_summary?.pnu ||
      renderBody?.pnu ||
      building?.pnu ||
      '',
  ).trim();
  const rawPnusForInternalEnrichment = Array.isArray(renderBody?.ssot_summary?.pnus ?? renderBody?.pnus)
    ? ((renderBody?.ssot_summary?.pnus ?? renderBody?.pnus) as unknown[])
        .map((p) => String(p || '').trim())
        .filter((p) => /^\d{19}$/.test(p))
    : undefined;

  // Strip raw internal-only fields (including private_broker_memo) from renderBody copy before passing to renderer
  const rawProjectedRenderBody: Record<string, any> = stripPrivateBrokerMemoFromBody(renderBody);
  const projectedRenderBody: Record<string, any> = scrubBodyForBlindPptxExport(
    rawProjectedRenderBody,
    disclosurePolicy,
    disclosureDenyTokens,
  );
  const safeBuildingForRender = scrubBuildingForBlindPptxExport(building, disclosurePolicy);
  delete projectedRenderBody.private_memo;
  delete projectedRenderBody.privateMemo;
  delete projectedRenderBody.internal_memo;
  delete projectedRenderBody.internalMemo;
  delete projectedRenderBody.private_broker_memo;
  delete projectedRenderBody.privateBrokerMemo;
  delete projectedRenderBody.owner_phone;
  delete projectedRenderBody.ownerPhone;
  if (disclosurePolicy.hideOwnerContact) {
    delete projectedRenderBody.sellerContact;
  }
  if (projectedRenderBody.ssot_summary && typeof projectedRenderBody.ssot_summary === 'object') {
    const clonedSsot = { ...projectedRenderBody.ssot_summary };
    delete clonedSsot.private_memo;
    delete clonedSsot.privateMemo;
    delete clonedSsot.internal_memo;
    delete clonedSsot.private_broker_memo;
    delete clonedSsot.privateBrokerMemo;
    delete clonedSsot.owner_phone;
    delete clonedSsot.ownerPhone;
    projectedRenderBody.ssot_summary = clonedSsot;
  }

  const maskedTitle = sanitizeTextWithDisclosurePolicy(
    rawTitleForTokens,
    'title',
    disclosurePolicy,
    disclosureDenyTokens,
  );
  const safeDocTitle = maskedTitle || maskImAddressToDong(rawAddr, disclosurePolicy) || '투자설명서';
  const rawBuildingName = doc.title || body.buildingName || building?.address || '투자설명서';
  const buildingName =
    sanitizeTextWithDisclosurePolicy(
      String(rawBuildingName),
      'title',
      disclosurePolicy,
      disclosureDenyTokens,
    ) ||
    maskImAddressToDong(rawAddr, disclosurePolicy) ||
    '투자설명서';

  const docRevisionKey =
    String(
      doc.updated_at ||
        projectedRenderBody.approved_at ||
        doc.created_at ||
        fallbackCanonicalIso ||
        '',
    ).trim() || undefined;
  const grantScope = token
    ? 'public_share_token'
    : isPrivilegedViewer
      ? 'broker_owner'
      : 'public_demo';

  const pptxInput: MobileImPptxInput = {
    buildingId,
    docId: doc.id || buildingId,
    revisionKey: docRevisionKey,
    grantScope,
    preset: resolvedPreset,
    editorialEdition: resolvedEditorialEdition,
    visualPreset: isBasicIM ? (isCustomPresetId ? 'credeal_basic' : visualPreset) : undefined,
    brandAccent,
    logoUrl: brandLogoUrl,
    posture,
    grade,
    incomeArchetype,
    hasViolation,
    hasJointCollateral,
    releaseTier: isBasicIM ? 'fact_om' : ((body.releaseTier as ReleaseTier) || 'decision_im'),
    disclosurePolicy,
    docno: (() => {
      const explicit = typeof body.docno === 'string' ? body.docno.trim() : '';
      if (explicit && !/^IM-[A-F0-9]{6}(?:-B)?$/i.test(explicit)) return explicit;
      const dateStamp = String(body.approved_at || body.as_of_date || doc.updated_at || new Date().toISOString())
        .slice(0, 10)
        .replace(/-/g, '.');
      return `CREDEAL IM · ${dateStamp}`;
    })(),
    doc: {
      title: safeDocTitle,
      body: projectedRenderBody,
      sections: Array.isArray(projectedRenderBody.sections)
        ? projectedRenderBody.sections
        : body.sections,
      created_at:
        body.approved_at ||
        body.as_of_date ||
        body.ssot_summary?.as_of_date ||
        doc.updated_at ||
        doc.created_at ||
        '2026-01-01T00:00:00.000Z',
      updated_at:
        body.approved_at ||
        doc.updated_at ||
        doc.created_at ||
        '2026-01-01T00:00:00.000Z',
    } as any,
    building: safeBuildingForRender || undefined,
    broker: effectiveBroker || undefined,
    watermark: shouldWatermark
      ? {
          requesterName: searchParams.get('requester') || 'CREDEAL',
          phoneLast4: searchParams.get('phone4') || '0000',
          timestamp: new Date().toISOString().split('T')[0],
        }
      : undefined,
    provenance: body.provenance ?? {},
    supabase: quickRec?.fullDocBody ? undefined : supabase,
    internalEnrichmentPnu: /^\d{19}$/.test(rawPnuForInternalEnrichment) ? rawPnuForInternalEnrichment : undefined,
    internalEnrichmentPnus:
      rawPnusForInternalEnrichment && rawPnusForInternalEnrichment.length > 0
        ? rawPnusForInternalEnrichment
        : undefined,
  };

  return {
    ok: true,
    startedAt,
    pptxInput,
    doc,
    building,
    effectiveTier,
    quickRec,
    supabase,
    buildingName,
    isPrivilegedViewer,
    disclosurePolicy,
    disclosureDenyTokens,
  };
}
