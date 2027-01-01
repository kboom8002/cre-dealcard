import { NextRequest, NextResponse } from 'next/server';
import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('dealcards-publish');
import { revalidatePath } from 'next/cache';
import { requireBroker } from '@/lib/auth-guard';
import { createServiceClient } from '@/lib/supabase/service';
import { assertBuildingOwner } from '@/lib/authz/assert-owner';
import { assertPublishable } from '@/lib/legal/publish-gate';
import { evaluateDealCardPublishContent } from '@/lib/deal-card/publish-content-gate';
import { readExtractedPrivateEntitiesFromRecord } from '@/lib/deal-card/private-entity-extractor';
import {
  checkPublishRevisionConflict,
  verifyLinkedImAreaForPublish,
} from '@/lib/deal-card/area-band-reconcile';
import type { Card4Data } from '@/lib/deal-card/card4-schema';
import {
  assertLegacyOrDbOwnership,
  buildSanitizedDealCardPublicSnapshot,
  getWorkspaceItemByAnyId,
  isMissingRelationOrColumnError,
  updateWorkspaceItemState,
  upsertWorkspaceItem,
  WorkspaceRepositoryError,
  type WorkspaceItemRecord,
} from '@/lib/workspace/workspace-repository';
import { buildBrokerProfileMeta } from '@/lib/workspace/summary/types-and-helpers';
import {
  isUuid,
  getQuickImRecord,
  markDealCardSent,
} from '@/lib/im-lite/quick-generate-store';

function isSchemaColumnErr(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === '42703' || err.code === 'PGRST204') return true;
  return /does not exist|schema cache/i.test(String(err.message || ''));
}

const CANARY_TOKEN_RE = /\b(?:TEST-PRIVATE|QA-PRIVATE|QA-SECRET|QA-HIDDEN|QA-EXIF)-[A-Z0-9-]+\b/gi;

function collectCanaryTokens(value: unknown, out: Set<string>, depth = 0): void {
  if (depth > 6 || value === null || value === undefined) return;
  if (typeof value === 'string') {
    const matches = value.match(CANARY_TOKEN_RE);
    if (matches) {
      for (const m of matches) out.add(m.toUpperCase());
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) collectCanaryTokens(entry, out, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'memoText' || k === 'managementName' || k === 'internalCode' || k === 'exactAddress' || k === 'pnu' || k === 'personas') {
        continue;
      }
      collectCanaryTokens(v, out, depth + 1);
    }
  }
}

function findFailedPhotoReason(sources: Array<Record<string, unknown> | null | undefined>): string | null {
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    if (src.photoUploadFailed === true || src.uploadFailed === true) {
      return '사진 업로드가 완료되지 않았습니다. 실패한 사진을 삭제하거나 다시 올려 주세요.';
    }
    if (typeof src.photoUrl === 'string' && /^(?:blob:|data:)/i.test(src.photoUrl.trim())) {
      return '임시 사진(blob/data) 주소는 공개할 수 없습니다. 업로드를 완료해 주세요.';
    }
    for (const key of ['photos', 'photo_urls', 'photoItems'] as const) {
      const list = src[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (typeof item === 'string') {
          if (/^(?:blob:|data:)/i.test(item.trim())) {
            return '임시 사진(blob/data) 주소는 공개할 수 없습니다. 업로드를 완료해 주세요.';
          }
          continue;
        }
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const st = typeof rec.status === 'string' ? rec.status.toLowerCase() : '';
          if (
            rec.uploadFailed === true ||
            rec.failed === true ||
            st === 'failed' ||
            st === 'error' ||
            st === 'uploading' ||
            st === 'pending'
          ) {
            return '사진 업로드에 실패했거나 진행 중인 항목이 있습니다. 확인 후 다시 시도해 주세요.';
          }
          const url = typeof rec.url === 'string' ? rec.url.trim() : typeof rec.src === 'string' ? rec.src.trim() : '';
          if (/^(?:blob:|data:)/i.test(url)) {
            return '임시 사진(blob/data) 주소는 공개할 수 없습니다. 업로드를 완료해 주세요.';
          }
        }
      }
    }
  }
  return null;
}

function buildEditTargetPath(dealId: string, unit: string): string {
  return `/broker/w/dealcards/${encodeURIComponent(dealId)}?focus=${encodeURIComponent(unit)}`;
}

async function fetchVerifiedBrokerSnapshotProfile(
  supabase: ReturnType<typeof createServiceClient> | null,
  userId: string,
  statutoryFallback?: {
    company?: string;
    officeAddress?: string;
    phone?: string;
    officeRegNumber?: string;
    representativeName?: string;
  } | null
): Promise<Record<string, any> | null> {
  let pRow: Record<string, unknown> | null = null;
  let bpRow: Record<string, unknown> | null = null;

  if (supabase && typeof supabase.from === 'function' && isUuid(userId)) {
    try {
      const pFull = await supabase
        .from('profiles')
        .select('display_name, company, phone, photo_url')
        .eq('id', userId)
        .maybeSingle();
      if (pFull?.error && isSchemaColumnErr(pFull.error)) {
        const pMin = await supabase
          .from('profiles')
          .select('display_name, company, phone')
          .eq('id', userId)
          .maybeSingle();
        pRow = (pMin?.data as Record<string, unknown> | null) ?? null;
      } else {
        pRow = (pFull?.data as Record<string, unknown> | null) ?? null;
      }
    } catch {
      pRow = null;
    }

    try {
      const bpFull = await supabase
        .from('broker_profiles')
        .select(
          'user_id, slug, card_name, photo_url, deal_specialty, license_number, office_reg_number, office_address, representative_name'
        )
        .eq('user_id', userId)
        .maybeSingle();
      if (bpFull?.error && isSchemaColumnErr(bpFull.error)) {
        const bpCore = await supabase
          .from('broker_profiles')
          .select('user_id, slug, card_name, photo_url, license_number, office_reg_number')
          .eq('user_id', userId)
          .maybeSingle();
        if (bpCore?.error && isSchemaColumnErr(bpCore.error)) {
          const bpMin = await supabase
            .from('broker_profiles')
            .select('user_id, slug, office_reg_number')
            .eq('user_id', userId)
            .maybeSingle();
          bpRow = (bpMin?.data as Record<string, unknown> | null) ?? null;
        } else {
          bpRow = (bpCore?.data as Record<string, unknown> | null) ?? null;
        }
      } else {
        bpRow = (bpFull?.data as Record<string, unknown> | null) ?? null;
      }
    } catch {
      bpRow = null;
    }
  }

  const meta = buildBrokerProfileMeta(pRow, bpRow);
  const company = meta?.company || statutoryFallback?.company || undefined;
  const officeAddress = meta?.officeAddress || statutoryFallback?.officeAddress || undefined;
  const phone = meta?.phone || statutoryFallback?.phone || undefined;
  const officeRegNumber = meta?.officeRegNumber || statutoryFallback?.officeRegNumber || undefined;
  const representativeName =
    meta?.representativeName || statutoryFallback?.representativeName || undefined;
  const displayName =
    meta?.displayName ||
    (typeof bpRow?.card_name === 'string' && bpRow.card_name) ||
    representativeName ||
    undefined;
  const photoUrl =
    meta?.photoUrl ||
    (typeof bpRow?.photo_url === 'string' ? bpRow.photo_url : undefined) ||
    (typeof pRow?.photo_url === 'string' ? pRow.photo_url : undefined);

  if (!company && !officeAddress && !phone && !officeRegNumber && !representativeName && !displayName) {
    return null;
  }

  return {
    ...(meta || {}),
    ...(displayName ? { displayName, display_name: displayName } : {}),
    ...(company ? { company } : {}),
    ...(phone ? { phone } : {}),
    ...(officeAddress ? { officeAddress, office_address: officeAddress } : {}),
    ...(officeRegNumber
      ? {
          officeRegNumber,
          office_reg_number: officeRegNumber,
          registrationNo: officeRegNumber,
        }
      : {}),
    ...(representativeName
      ? { representativeName, representative_name: representativeName }
      : {}),
    ...(photoUrl ? { photoUrl, avatar_url: photoUrl } : {}),
    ...(typeof bpRow?.card_name === 'string' && bpRow.card_name
      ? { card_name: bpRow.card_name }
      : {}),
    is_licensed: Boolean(meta?.is_licensed || officeRegNumber),
  };
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireBroker(req);
  if (guard.error) return guard.error;
  const { user } = guard;

  const { id: dealcardId } = await params;
  if (!dealcardId) {
    return NextResponse.json({ error: 'Missing dealcard ID' }, { status: 400 });
  }

  try {
    const publishedAt = new Date().toISOString();
    let targetBuildingId = dealcardId;
    const reqBody = await req.json().catch(() => ({} as Record<string, any>));
    const reqBodyCard4 =
      reqBody?.card4 && typeof reqBody.card4 === 'object' && !Array.isArray(reqBody.card4)
        ? (reqBody.card4 as Record<string, any>)
        : undefined;
    let requestedPriceBand: string | undefined =
      typeof reqBody?.priceBand === 'string'
        ? reqBody.priceBand
        : typeof reqBodyCard4?.priceBand === 'string'
        ? reqBodyCard4.priceBand
        : undefined;
    let supabase: ReturnType<typeof createServiceClient> | null = null;
    try {
      supabase = createServiceClient();
    } catch {
      supabase = null;
    }

    let wsExistingCard4: Record<string, any> | undefined = reqBodyCard4;
    let wsExistingTitle: string | undefined;
    let wsExistingAddress: string | undefined;
    let wsItem: WorkspaceItemRecord | null = null;
    let existingTeaserBody: Record<string, any> | null = null;
    let hasBuildingRow = false;
    let hasQuickRec = false;

    if (isUuid(dealcardId) && supabase && typeof supabase.from === 'function') {
      let ownerCheck = await assertBuildingOwner(supabase, targetBuildingId, user!.id, {
        allowAdmin: true,
        role: guard.role,
      });

      if (!ownerCheck.ok && ownerCheck.status === 404) {
        try {
          const { data: sigCard } = await supabase
            .from('building_signal_cards')
            .select('id, building_id')
            .eq('id', dealcardId)
            .maybeSingle();
          if (sigCard?.building_id) {
            targetBuildingId = String(sigCard.building_id);
            ownerCheck = await assertBuildingOwner(supabase, targetBuildingId, user!.id, {
              allowAdmin: true,
              role: guard.role,
            });
          }
        } catch {
          // Non-blocking
        }
      }

      if (!ownerCheck.ok) {
        if (ownerCheck.status === 403) {
          return ownerCheck.response;
        }
        if (ownerCheck.status === 404) {
          try {
            wsItem = await getWorkspaceItemByAnyId(supabase, dealcardId, 'dealcard');
          } catch (err) {
            if (err instanceof WorkspaceRepositoryError) {
              return NextResponse.json(
                { ok: false, error: err.message, code: err.code },
                { status: err.status }
              );
            }
            wsItem = null;
          }
          if (wsItem) {
            if (wsItem.status === 'archived' || Boolean(wsItem.deletedAt)) {
              return NextResponse.json(
                { ok: false, error: '대상 자료를 찾을 수 없습니다.', code: 'NOT_FOUND' },
                { status: 404 }
              );
            }
            if (wsItem.ownerId !== user!.id && guard.role !== 'admin') {
              return NextResponse.json(
                { ok: false, error: '이 매물에 대한 권한이 없습니다.', code: 'FORBIDDEN' },
                { status: 403 }
              );
            }
            targetBuildingId = wsItem.buildingId || wsItem.id;
            const draftCard4 = (wsItem.draftPayload as Record<string, any> | null)?.card4;
            const snapCard4 = (wsItem.publishedSnapshot as Record<string, any> | null)?.card4;
            const wsCard4 = reqBodyCard4 || draftCard4 || snapCard4;
            if (wsCard4 && typeof wsCard4 === 'object') {
              wsExistingCard4 = wsCard4 as Record<string, any>;
            }
            wsExistingTitle = wsItem.title || undefined;
            wsExistingAddress = wsItem.address || undefined;
            requestedPriceBand =
              requestedPriceBand ||
              wsExistingCard4?.priceBand ||
              wsItem.priceBand ||
              undefined;
          } else {
            const quickRec = getQuickImRecord(dealcardId);
            if (!quickRec) {
              return ownerCheck.response;
            }
            if (quickRec.ownerId && quickRec.ownerId !== user!.id && guard.role !== 'admin') {
              return NextResponse.json(
                { ok: false, error: '이 매물에 대한 권한이 없습니다.', code: 'FORBIDDEN' },
                { status: 403 }
              );
            }
            hasQuickRec = true;
            wsExistingCard4 = wsExistingCard4 || (quickRec.card4 as unknown as Record<string, any>);
            requestedPriceBand = requestedPriceBand || quickRec.card4?.priceBand;
          }
        } else {
          return ownerCheck.response;
        }
      } else {
        hasBuildingRow = true;
        try {
          wsItem = await getWorkspaceItemByAnyId(supabase, targetBuildingId, 'dealcard');
          if (wsItem?.buildingId && targetBuildingId === dealcardId) {
            targetBuildingId = wsItem.buildingId;
          }
        } catch {
          wsItem = null;
        }
        try {
          const { data: teaserDoc } = await supabase
            .from('document_objects')
            .select('body')
            .eq('building_id', targetBuildingId)
            .eq('document_type', 'blind_teaser')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (teaserDoc?.body && typeof teaserDoc.body === 'object') {
            existingTeaserBody = teaserDoc.body as Record<string, any>;
          }
        } catch {
          existingTeaserBody = null;
        }

        // DealCard P1-2: Prefer wsItem.draftPayload.card4 ahead of stale teaserDoc.body.card4 / publishedSnapshot.card4
        const draftCard4 = (wsItem?.draftPayload as Record<string, any> | null)?.card4;
        const snapCard4 = (wsItem?.publishedSnapshot as Record<string, any> | null)?.card4;
        const teaserCard4 = existingTeaserBody?.card4;
        const preferredCard4 = reqBodyCard4 || draftCard4 || teaserCard4 || snapCard4;
        if (preferredCard4 && typeof preferredCard4 === 'object') {
          wsExistingCard4 = preferredCard4 as Record<string, any>;
        }
        if (wsItem) {
          wsExistingTitle = wsItem.title || undefined;
          wsExistingAddress = wsItem.address || undefined;
        }
        requestedPriceBand =
          requestedPriceBand ||
          wsExistingCard4?.priceBand ||
          wsItem?.priceBand ||
          (teaserCard4 && typeof teaserCard4 === 'object' ? teaserCard4.priceBand : undefined) ||
          undefined;
      }
    } else {
      const quickRec = getQuickImRecord(dealcardId);
      if (quickRec?.ownerId && quickRec.ownerId !== user!.id && guard.role !== 'admin') {
        return NextResponse.json(
          { ok: false, error: '이 매물에 대한 권한이 없습니다.', code: 'FORBIDDEN' },
          { status: 403 }
        );
      }
      if (quickRec?.card4) {
        hasQuickRec = true;
      }
      if (supabase && typeof supabase.from === 'function') {
        try {
          wsItem = await getWorkspaceItemByAnyId(
            supabase,
            dealcardId,
            'dealcard',
            guard.role === 'admin' ? undefined : user!.id
          );
          if (!wsItem) {
            // DealCard P1-1: enforce cross-tenant non-UUID ownership (workspace_items + legacy activity_events)
            const legacyOwn = await assertLegacyOrDbOwnership(supabase, {
              id: dealcardId,
              userId: user!.id,
              isAdmin: guard.role === 'admin',
              kind: 'dealcard',
            });
            wsItem = legacyOwn.existingItem;
          }
          if (wsItem) {
            if (wsItem.status === 'archived' || Boolean(wsItem.deletedAt)) {
              return NextResponse.json(
                { ok: false, error: '대상 자료를 찾을 수 없습니다.', code: 'NOT_FOUND' },
                { status: 404 }
              );
            }
            if (wsItem.ownerId !== user!.id && guard.role !== 'admin') {
              return NextResponse.json(
                { ok: false, error: '이 매물에 대한 권한이 없습니다.', code: 'FORBIDDEN' },
                { status: 403 }
              );
            }
            const draftCard4 = (wsItem.draftPayload as Record<string, any> | null)?.card4;
            const snapCard4 = (wsItem.publishedSnapshot as Record<string, any> | null)?.card4;
            const preferredCard4 =
              reqBodyCard4 ||
              draftCard4 ||
              (quickRec?.card4 as unknown as Record<string, any> | undefined) ||
              snapCard4;
            if (preferredCard4 && typeof preferredCard4 === 'object') {
              wsExistingCard4 = preferredCard4;
              requestedPriceBand =
                requestedPriceBand || preferredCard4.priceBand || wsItem.priceBand || undefined;
            }
            wsExistingTitle = wsItem.title || undefined;
            wsExistingAddress = wsItem.address || undefined;
          } else if (quickRec?.card4) {
            wsExistingCard4 = wsExistingCard4 || (quickRec.card4 as unknown as Record<string, any>);
            requestedPriceBand = requestedPriceBand || quickRec.card4.priceBand;
          }
        } catch (err) {
          if (err instanceof WorkspaceRepositoryError) {
            return NextResponse.json(
              { ok: false, error: err.message, code: err.code },
              { status: err.status }
            );
          }
          return NextResponse.json(
            { ok: false, error: '매물 조회 중 오류가 발생했습니다.', code: 'DB_READ_FAILED' },
            { status: 500 }
          );
        }
      } else if (quickRec?.card4) {
        wsExistingCard4 = wsExistingCard4 || (quickRec.card4 as unknown as Record<string, any>);
        requestedPriceBand = requestedPriceBand || quickRec.card4.priceBand;
      }
    }

    // DealCard P1-1: Never return phantom 200 PUBLISHED when target DealCard does not exist
    if (!wsItem && !hasBuildingRow && !hasQuickRec) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', error: '딜카드를 찾을 수 없습니다.' },
        { status: 404 }
      );
    }
    if (!hasBuildingRow && !wsExistingCard4) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', error: '딜카드를 찾을 수 없습니다.' },
        { status: 404 }
      );
    }

    const gate = await assertPublishable({ supabase, userId: user!.id, kind: 'dealcard' });
    if (!gate.ok) {
      log.warn({ code: gate.code, missingFields: gate.missingFields }, '[dealcards/publish] 422');
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: '수정 필요',
          editTargetPath: buildEditTargetPath(dealcardId, 'dc-unit-profile'),
          code: gate.code,
          error: gate.message,
          missingFields: gate.missingFields,
          missingLabels: gate.missingLabels,
        },
        { status: 422 }
      );
    }

    // R4-05: Block failed/unfinalized photos before any write
    const failedPhotoReason = findFailedPhotoReason([
      reqBody as Record<string, unknown> | null,
      wsItem?.draftPayload as Record<string, unknown> | null,
      wsExistingCard4 as Record<string, unknown> | null,
      existingTeaserBody as Record<string, unknown> | null,
    ]);
    if (failedPhotoReason) {
      log.warn({ code: 'PHOTO_UPLOAD_FAILED' }, '[dealcards/publish] 422');
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: '수정 필요',
          editTargetPath: buildEditTargetPath(dealcardId, 'dc-unit-photos'),
          code: 'PHOTO_UPLOAD_FAILED',
          error: failedPhotoReason,
        },
        { status: 422 }
      );
    }

    // R4-05: Block synthetic/private canary markers across copy, link metadata, and photo captions/EXIF
    const canarySet = new Set<string>();
    collectCanaryTokens(wsExistingCard4, canarySet);
    collectCanaryTokens(
      {
        ogTitle: reqBody?.ogTitle,
        ogDescription: reqBody?.ogDescription,
        kakaoText: reqBody?.kakaoText,
        shareText: reqBody?.shareText,
        title: reqBody?.title,
        caption: reqBody?.caption,
        photos: reqBody?.photos ?? (wsItem?.draftPayload as Record<string, unknown> | undefined)?.photos,
      },
      canarySet
    );
    if (canarySet.size > 0) {
      const markers = Array.from(canarySet);
      log.warn({ code: 'BLIND_VIOLATION', markerCount: markers.length }, '[dealcards/publish] 422');
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: '수정 필요',
          editTargetPath: buildEditTargetPath(dealcardId, 'dc-unit-points'),
          code: 'BLIND_VIOLATION',
          markers,
          error: `비공개 식별 표식(${markers.join(', ')})이 포함되어 공개할 수 없습니다. 문구·사진 설명을 확인해 주세요.`,
        },
        { status: 422 }
      );
    }

    // WP-7.3C P1-5: same content gate as summary mark_sent — blind points (+ headline,
    // pointBriefs), placeholder copy, and the price band that is actually written to
    // the snapshot (stored card4) as well as any client-requested band.
    const publishMemoText = [
      reqBody?.memoText,
      (wsItem?.draftPayload as Record<string, unknown> | undefined)?.memoText,
      (wsItem?.draftPayload as Record<string, unknown> | undefined)?.memo,
      (wsItem?.draftPayload as Record<string, unknown> | undefined)?.rawMemo,
      (wsItem?.draftPayload as Record<string, unknown> | undefined)?.pairedMemoText,
    ]
      .map((v) => (typeof v === 'string' ? v.trim() : ''))
      .find(Boolean) || '';
    const publishExtractedEntities =
      readExtractedPrivateEntitiesFromRecord((reqBody as Record<string, unknown>)?.extractedPrivateEntities) ??
      readExtractedPrivateEntitiesFromRecord((wsItem?.draftPayload as Record<string, unknown> | undefined)?.extractedPrivateEntities);
    const contentGate = evaluateDealCardPublishContent(
      wsExistingCard4 as Parameters<typeof evaluateDealCardPublishContent>[0],
      {
        extraPriceBands: [requestedPriceBand],
        memoText: publishMemoText,
        extractedPrivateEntities: publishExtractedEntities,
      }
    );
    if (!contentGate.ok) {
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: '수정 필요',
          editTargetPath: buildEditTargetPath(
            dealcardId,
            contentGate.code === 'BLIND_PRICE_BAND_INVALID' ? 'dc-unit-price' : 'dc-unit-points'
          ),
          code: contentGate.code,
          error: contentGate.error,
          ...(contentGate.violations ? { violations: contentGate.violations } : {}),
        },
        { status: contentGate.status }
      );
    }

    if (wsItem || existingTeaserBody?.card4) {
      const serverDraftCard4 = (
        (wsItem?.draftPayload as Record<string, unknown> | null)?.card4 ??
        (wsItem?.publishedSnapshot as Record<string, unknown> | null)?.card4 ??
        (existingTeaserBody?.card4 as Record<string, unknown> | undefined)
      ) as Partial<Card4Data> | undefined;
      const revCheck = checkPublishRevisionConflict({
        expectedVersion: reqBody?.expectedVersion,
        expectedCard4Hash: reqBody?.expectedCard4Hash ?? reqBody?.card4Hash,
        currentVersion: wsItem?.version ?? serverDraftCard4?.card4_version,
        currentCard4: serverDraftCard4 ?? null,
        currentDocHash: wsItem?.docHash,
      });
      if (revCheck.conflict) {
        return NextResponse.json(
          {
            ok: false,
            gateOutcome: '판 충돌',
            editTargetPath: buildEditTargetPath(dealcardId, 'dc-unit-headline'),
            code: 'VERSION_CONFLICT',
            conflict: true,
            ...(typeof revCheck.currentVersion === 'number'
              ? { currentVersion: revCheck.currentVersion }
              : {}),
            error:
              revCheck.reason ||
              '다른 화면에서 먼저 수정되어 이전 검수본을 발행할 수 없습니다. 최신 판을 다시 확인해 주세요.',
          },
          { status: 409 }
        );
      }
    }

    const areaGate = await verifyLinkedImAreaForPublish({
      supabase,
      userId: user!.id,
      isAdmin: guard.role === 'admin',
      buildingId: targetBuildingId,
      card4: wsExistingCard4 as Partial<Card4Data> | undefined,
      wsItem,
      quickImRecord: getQuickImRecord(targetBuildingId) || getQuickImRecord(dealcardId),
    });
    if (!areaGate.ok) {
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: areaGate.code === 'AREA_VERIFICATION_PENDING' ? '재확인 대기' : '수정 필요',
          editTargetPath: buildEditTargetPath(dealcardId, 'dc-unit-area'),
          code: areaGate.code,
          error: areaGate.error,
          areaResult: areaGate.areaResult,
        },
        { status: areaGate.status }
      );
    }

    // Verified DB broker statutory profile (never trust client reqBody.brokerProfile)
    const verifiedBrokerProfile = await fetchVerifiedBrokerSnapshotProfile(
      supabase,
      user!.id,
      gate.statutory
    );

    if (supabase && typeof supabase.from === 'function') {
      try {
        // Never spread wsItem.draftPayload directly into publishedSnapshot (memoText/personas/PII stay private)
        const existingSanitizedSnap =
          wsItem?.publishedSnapshot && typeof wsItem.publishedSnapshot === 'object'
            ? buildSanitizedDealCardPublicSnapshot(wsItem.publishedSnapshot) ?? {}
            : {};
        const rawSnapshotPayload: Record<string, unknown> = {
          ...existingSanitizedSnap,
          ...(wsExistingCard4 ? { card4: wsExistingCard4 } : {}),
          ...(verifiedBrokerProfile ? { brokerProfile: verifiedBrokerProfile } : {}),
        };
        const snapshotPayload = buildSanitizedDealCardPublicSnapshot(rawSnapshotPayload) ?? {};

        const { hasUnpublishedEdits: _omitUnpub, ...cleanDraftBase } = (
          wsItem?.draftPayload && typeof wsItem.draftPayload === 'object' ? wsItem.draftPayload : {}
        ) as Record<string, unknown>;
        const cleanedDraftPayload: Record<string, unknown> = {
          ...cleanDraftBase,
          ...(wsExistingCard4 ? { card4: wsExistingCard4 } : {}),
        };

        const targetWorkspaceLookupId = wsItem?.id || targetBuildingId;
        const stateRes = await updateWorkspaceItemState(supabase, {
          id: targetWorkspaceLookupId,
          userId: user!.id,
          isAdmin: guard.role === 'admin',
          kind: 'dealcard',
          status: 'sent',
          publishedSnapshot: snapshotPayload,
        });

        if (wsItem && (!stateRes.item || !stateRes.tableAvailable)) {
          return NextResponse.json(
            {
              ok: false,
              gateOutcome: '재확인 대기',
              error: '발행 상태 저장에 실패했습니다.',
              code: 'DB_WRITE_FAILED',
            },
            { status: 500 }
          );
        }

        // DealCard P1-2: Clear draftPayload.hasUnpublishedEdits and sync title/price_band on re-publish
        if (wsItem && stateRes.item && 'hasUnpublishedEdits' in (wsItem.draftPayload || {})) {
          await supabase
            .from('workspace_items')
            .update({
              draft_payload: cleanedDraftPayload,
              ...(wsExistingCard4?.headline ? { title: String(wsExistingCard4.headline) } : {}),
              ...(requestedPriceBand ? { price_band: requestedPriceBand } : {}),
              updated_at: publishedAt,
            })
            .eq('id', wsItem.id);
        }

        if (!stateRes.item && wsExistingCard4) {
          const upsertRes = await upsertWorkspaceItem(supabase, {
            legacyId: isUuid(targetBuildingId) ? null : targetBuildingId,
            buildingId: isUuid(targetBuildingId) ? targetBuildingId : null,
            ownerId: user!.id,
            isAdmin: guard.role === 'admin',
            kind: 'dealcard',
            status: 'sent',
            title:
              wsExistingTitle ||
              String(wsExistingCard4.headline || `${wsExistingCard4.region || ''} ${wsExistingCard4.use || ''}`).trim() ||
              '블라인드 딜카드',
            address: wsExistingAddress || (wsExistingCard4.region ? String(wsExistingCard4.region) : undefined),
            priceBand: requestedPriceBand || (wsExistingCard4.priceBand ? String(wsExistingCard4.priceBand) : null),
            draftPayload: cleanedDraftPayload,
            publishedSnapshot: snapshotPayload,
          });
          if (!upsertRes.item && !hasBuildingRow && !hasQuickRec) {
            return NextResponse.json(
              {
                ok: false,
                gateOutcome: '재확인 대기',
                error: '발행 상태 저장에 실패했습니다.',
                code: 'DB_WRITE_FAILED',
              },
              { status: 500 }
            );
          }
        }
      } catch (err) {
        if (err instanceof WorkspaceRepositoryError) {
          return NextResponse.json(
            {
              ok: false,
              gateOutcome: err.status === 409 ? '판 충돌' : '재확인 대기',
              error: err.message,
              code: err.code,
            },
            { status: err.status }
          );
        }
        return NextResponse.json(
          {
            ok: false,
            gateOutcome: '재확인 대기',
            error: '발행 상태 저장 중 오류가 발생했습니다.',
            code: 'DB_WRITE_FAILED',
          },
          { status: 500 }
        );
      }
    } else if (!hasQuickRec) {
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: '재확인 대기',
          error: '데이터베이스 연결을 확인할 수 없습니다.',
          code: 'DB_UNAVAILABLE',
        },
        { status: 500 }
      );
    }

    if (hasBuildingRow && isUuid(targetBuildingId) && supabase && typeof supabase.from === 'function') {
      const teaserDocPatch: Record<string, unknown> = {
        status: 'published',
        visibility: 'public_blind',
        updated_at: publishedAt,
        ...(wsExistingCard4
          ? {
              body: {
                ...(existingTeaserBody || {}),
                card4: wsExistingCard4,
              },
              ...(wsExistingCard4.headline ? { title: String(wsExistingCard4.headline) } : {}),
            }
          : {}),
      };
      const [docRes, sigRes, ssotRes] = await Promise.all([
        supabase
          .from('document_objects')
          .update(teaserDocPatch)
          .eq('building_id', targetBuildingId)
          .eq('document_type', 'blind_teaser'),
        supabase
          .from('building_signal_cards')
          .update({
            status: 'shared_external',
            visibility: 'public_blind',
            updated_at: publishedAt,
          })
          .eq('building_id', targetBuildingId),
        supabase
          .from('building_ssot_lite')
          .update({
            status: 'public_signal_ready',
            updated_at: publishedAt,
          })
          .eq('id', targetBuildingId),
      ]);

      const writeErr =
        ssotRes?.error ||
        (docRes?.error && !isMissingRelationOrColumnError(docRes.error) ? docRes.error : null) ||
        (sigRes?.error && !isMissingRelationOrColumnError(sigRes.error) ? sigRes.error : null);
      if (writeErr) {
        return NextResponse.json(
          {
            ok: false,
            gateOutcome: '재확인 대기',
            error: '발행 상태 저장에 실패했습니다.',
            code: 'DB_WRITE_FAILED',
          },
          { status: 500 }
        );
      }
    }

    markDealCardSent(targetBuildingId);
    if (dealcardId !== targetBuildingId) {
      markDealCardSent(dealcardId);
    }

    if (supabase && typeof supabase.from === 'function') {
      try {
        await supabase.from('activity_events').insert({
          actor_id: user!.id,
          event_type: 'dealcard_sent',
          entity_type: 'building',
          entity_id: isUuid(targetBuildingId) ? targetBuildingId : user!.id,
          metadata: {
            building_id: targetBuildingId,
            dealcard_id: dealcardId,
            status: 'sent',
          },
        });
      } catch {
        // Non-blocking
      }
    }

    try {
      revalidatePath(`/dc/${targetBuildingId}`);
      if (dealcardId !== targetBuildingId) {
        revalidatePath(`/dc/${dealcardId}`);
      }
    } catch {
      // Ignore outside request context
    }

    return NextResponse.json({
      ok: true,
      gateOutcome: '허용',
      dealcardId: targetBuildingId,
      status: 'PUBLISHED',
      publicUrl: `/dc/${targetBuildingId}`,
      publishedBy: user!.id,
      publishedAt,
      message: '블라인드 딜카드가 공식 발행되었습니다.',
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message ?? 'Publish error' },
      { status: 500 }
    );
  }
}
