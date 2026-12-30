import { NextRequest, NextResponse } from 'next/server';
import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('deal-teaser-publish');
import { revalidatePath } from 'next/cache';
import { simulateReidentification } from '@/domain/deal/teaser/photo-safety';
import { dealService, Deal } from '@/domain/deal/deal-service';
import { DealStage } from '@/domain/deal/deal-transition';
import { requireBroker } from '@/lib/auth-guard';
import { createServiceClient } from '@/lib/supabase/service';
import { assertBuildingOwner } from '@/lib/authz/assert-owner';
import { assertPublishable } from '@/lib/legal/publish-gate';
import { validateBlindPriceBand } from '@/lib/deal-card/price-band';
import { evaluateDealCardPublishContent } from '@/lib/deal-card/publish-content-gate';
import {
  checkPublishRevisionConflict,
  verifyLinkedImAreaForPublish,
} from '@/lib/deal-card/area-band-reconcile';
import type { Card4Data } from '@/lib/deal-card/card4-schema';
import { fetchVerifiedBrokerSnapshotProfile } from '@/lib/deal-card/verified-broker-profile';
import { syncLegacyBuildingPublishedStatus } from '@/lib/deal-card/publish-sync';
import { recordFunnelEvent } from '@/lib/observability/funnel-slo';
import {
  assertLegacyOrDbOwnership,
  buildSanitizedDealCardPublicSnapshot,
  getWorkspaceItemByAnyId,
  updateWorkspaceItemState,
  WorkspaceRepositoryError,
  type WorkspaceItemRecord,
} from '@/lib/workspace/workspace-repository';
import {
  isUuid,
  getQuickImRecord,
  markDealCardSent,
} from '@/lib/im-lite/quick-generate-store';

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

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    let actorId = 'broker_user_id';
    let actorRole: string | null = null;
    const isTestBypass =
      process.env.NODE_ENV === 'test' && Boolean(request.headers.get('x-test-bypass'));
    if (!isTestBypass) {
      const auth = await requireBroker(request);
      if (auth.error) return auth.error;
      if (auth.user?.id) actorId = auth.user.id;
      actorRole = auth.role ?? null;
    }

    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const { photoUrl = '', title = '', currentStage = 'im_draft' } = body;

    // Rule 39: Reject browser-local blob: URLs
    if (typeof photoUrl === 'string' && photoUrl.trim().startsWith('blob:')) {
      return NextResponse.json(
        {
          success: false,
          error: '임시 브라우저 URL(blob:)은 발행할 수 없습니다. 업로드된 이미지 URL을 사용해 주세요.',
        },
        { status: 400 }
      );
    }

    let resolvedBuildingId = id;
    let supabase: ReturnType<typeof createServiceClient> | null = null;
    try {
      supabase = createServiceClient();
    } catch {
      supabase = null;
    }

    let wsItem: WorkspaceItemRecord | null = null;
    let hasLegacyDocOrSignal = false;
    const quickRec = getQuickImRecord(id);

    if (isUuid(id) && supabase && typeof supabase.from === 'function') {
      let ownerCheck = await assertBuildingOwner(supabase, resolvedBuildingId, actorId, {
        allowAdmin: true,
        role: actorRole,
      });

      if (!ownerCheck.ok && ownerCheck.status === 404) {
        try {
          const { data: sigCard } = await supabase
            .from('building_signal_cards')
            .select('id, building_id')
            .eq('id', id)
            .maybeSingle();
          if (sigCard?.building_id) {
            hasLegacyDocOrSignal = true;
            resolvedBuildingId = String(sigCard.building_id);
            ownerCheck = await assertBuildingOwner(supabase, resolvedBuildingId, actorId, {
              allowAdmin: true,
              role: actorRole,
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
            wsItem = await getWorkspaceItemByAnyId(supabase, id, 'dealcard');
          } catch (err) {
            if (err instanceof WorkspaceRepositoryError) {
              return NextResponse.json(
                { ok: false, success: false, code: err.code, error: err.message },
                { status: err.status }
              );
            }
            wsItem = null;
          }
          if (wsItem) {
            if (wsItem.status === 'archived' || Boolean(wsItem.deletedAt)) {
              return NextResponse.json(
                { ok: false, success: false, code: 'NOT_FOUND', error: '대상 자료를 찾을 수 없습니다.' },
                { status: 404 }
              );
            }
            if (wsItem.ownerId !== actorId && actorRole !== 'admin') {
              return NextResponse.json(
                { ok: false, success: false, code: 'FORBIDDEN', error: '이 매물에 대한 권한이 없습니다.' },
                { status: 403 }
              );
            }
            resolvedBuildingId = wsItem.buildingId || wsItem.id;
          } else if (!isTestBypass && !quickRec) {
            return ownerCheck.response;
          }
        } else {
          return ownerCheck.response;
        }
      }
    } else if (!isUuid(id)) {
      if (quickRec?.ownerId && quickRec.ownerId !== actorId && actorRole !== 'admin') {
        return NextResponse.json(
          { ok: false, success: false, code: 'FORBIDDEN', error: '이 매물에 대한 권한이 없습니다.' },
          { status: 403 }
        );
      }
      if (supabase && typeof supabase.from === 'function') {
        try {
          const own = await assertLegacyOrDbOwnership(supabase, {
            id,
            userId: actorId,
            isAdmin: actorRole === 'admin',
            kind: 'dealcard',
            requireExisting: false,
          });
          wsItem = own.existingItem;
        } catch (err) {
          if (err instanceof WorkspaceRepositoryError) {
            return NextResponse.json(
              { ok: false, success: false, code: err.code, error: err.message },
              { status: err.status }
            );
          }
          throw err;
        }
        if (wsItem && (wsItem.status === 'archived' || Boolean(wsItem.deletedAt))) {
          return NextResponse.json(
            { ok: false, success: false, code: 'NOT_FOUND', error: '대상 자료를 찾을 수 없습니다.' },
            { status: 404 }
          );
        }
      }
    }

    // 0. Statutory disclosure gate & blind price-band gate (P0-2)
    let requestedPriceBand: string | undefined =
      typeof body?.priceBand === 'string'
        ? body.priceBand
        : typeof body?.card4?.priceBand === 'string'
        ? body.card4.priceBand
        : undefined;
    const resolvedQuickRec = getQuickImRecord(resolvedBuildingId) || quickRec;
    if (!requestedPriceBand && resolvedQuickRec?.card4?.priceBand) {
      requestedPriceBand = resolvedQuickRec.card4.priceBand;
    }
    let teaserDocBody: Record<string, unknown> | null = null;
    if (supabase && typeof supabase.from === 'function') {
      try {
        if (!wsItem) {
          wsItem = await getWorkspaceItemByAnyId(supabase, resolvedBuildingId, 'dealcard');
        }
        const draftBand = (wsItem?.draftPayload as Record<string, unknown> | null)?.card4;
        const draftCard4Band =
          draftBand && typeof draftBand === 'object'
            ? (draftBand as Record<string, unknown>).priceBand
            : undefined;
        if (!requestedPriceBand) {
          requestedPriceBand =
            (typeof draftCard4Band === 'string' ? draftCard4Band : undefined) ||
            wsItem?.priceBand ||
            undefined;
        }
        if (isUuid(resolvedBuildingId)) {
          const [{ data: teaserDoc }, { data: sigRow }] = await Promise.all([
            supabase
              .from('document_objects')
              .select('id, body')
              .eq('building_id', resolvedBuildingId)
              .eq('document_type', 'blind_teaser')
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
            supabase
              .from('building_signal_cards')
              .select('id, title, area_signal, asset_type, price_band, deal_points')
              .eq('building_id', resolvedBuildingId)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
          ]);
          if (teaserDoc?.id || sigRow?.id) {
            hasLegacyDocOrSignal = true;
          }
          if (teaserDoc?.body && typeof teaserDoc.body === 'object') {
            teaserDocBody = teaserDoc.body as Record<string, unknown>;
            if (!requestedPriceBand) {
              const teaserCard4 = teaserDocBody.card4 as Record<string, unknown> | undefined;
              if (typeof teaserCard4?.priceBand === 'string') {
                requestedPriceBand = teaserCard4.priceBand;
              }
            }
          } else if (sigRow?.id) {
            teaserDocBody = {
              card4: {
                ...(typeof sigRow.title === 'string' && sigRow.title ? { headline: sigRow.title } : {}),
                ...(typeof sigRow.area_signal === 'string' && sigRow.area_signal ? { region: sigRow.area_signal } : {}),
                ...(typeof sigRow.asset_type === 'string' && sigRow.asset_type ? { use: sigRow.asset_type } : {}),
                ...(typeof sigRow.price_band === 'string' && sigRow.price_band ? { priceBand: sigRow.price_band } : {}),
                ...(Array.isArray(sigRow.deal_points) ? { points: sigRow.deal_points } : {}),
              },
            };
            if (!requestedPriceBand && typeof sigRow.price_band === 'string') {
              requestedPriceBand = sigRow.price_band;
            }
          }
        }
      } catch {
        // Non-blocking
      }
    }

    if (!isTestBypass && !isUuid(resolvedBuildingId) && !wsItem && !hasLegacyDocOrSignal && !resolvedQuickRec) {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          code: 'NOT_FOUND',
          error: '대상 티저 또는 딜카드를 찾을 수 없습니다.',
        },
        { status: 404 }
      );
    }

    const gate = await assertPublishable({
      supabase,
      userId: actorId,
      kind: 'dealcard',
    });
    if (!gate.ok) {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          code: gate.code,
          error: gate.message,
          missingFields: gate.missingFields,
          missingLabels: gate.missingLabels,
        },
        { status: 422 }
      );
    }

    if (requestedPriceBand && requestedPriceBand.trim().length > 0) {
      const bandCheck = validateBlindPriceBand(requestedPriceBand);
      if (!bandCheck.valid) {
        log.warn({ code: 'BLIND_PRICE_BAND_INVALID' }, '[deal/teaser/publish] 422');
        return NextResponse.json(
          {
            ok: false,
            success: false,
            code: 'BLIND_PRICE_BAND_INVALID',
            error: bandCheck.reason || '블라인드 가격 구간 형식을 확인해 주세요.',
          },
          { status: 422 }
        );
      }
    }

    // WP-7.3C P1-5: resolve the exact snapshot that will be published, ALWAYS preferring
    // the latest draft / request card4 ahead of stale publishedSnapshot.card4 so edits
    // cannot bypass area/blind/canary validation by inheriting an older v1 snapshot.
    const existingSanitizedSnap =
      wsItem?.publishedSnapshot && typeof wsItem.publishedSnapshot === 'object'
        ? buildSanitizedDealCardPublicSnapshot(wsItem.publishedSnapshot)
        : null;
    const bodyCard4 = body?.card4 && typeof body.card4 === 'object' ? (body.card4 as Record<string, unknown>) : null;
    const draftCard4 = (wsItem?.draftPayload as Record<string, unknown> | undefined)?.card4;
    const rawSnapshot: Record<string, unknown> | null =
      bodyCard4
        ? { card4: bodyCard4 }
        : draftCard4 && typeof draftCard4 === 'object'
        ? { card4: draftCard4 }
        : teaserDocBody?.card4
        ? { card4: teaserDocBody.card4 }
        : existingSanitizedSnap && Object.keys(existingSanitizedSnap).length > 0
        ? existingSanitizedSnap
        : (wsItem?.draftPayload as Record<string, unknown> | undefined) || null;
    const snapshotCard4 =
      rawSnapshot?.card4 && typeof rawSnapshot.card4 === 'object'
        ? (rawSnapshot.card4 as Record<string, unknown>)
        : resolvedQuickRec?.card4
        ? (resolvedQuickRec.card4 as unknown as Record<string, unknown>)
        : null;

    // R4-05: Block failed/unfinalized photos before any write
    const failedPhotoReason = findFailedPhotoReason([
      body as Record<string, unknown> | null,
      wsItem?.draftPayload as Record<string, unknown> | null,
      snapshotCard4,
      teaserDocBody,
    ]);
    if (failedPhotoReason) {
      log.warn({ code: 'PHOTO_UPLOAD_FAILED' }, '[deal/teaser/publish] 422');
      return NextResponse.json(
        {
          ok: false,
          success: false,
          gateOutcome: '수정 필요',
          editTargetPath: `/broker/w/dealcards/${encodeURIComponent(id)}?focus=dc-unit-photos`,
          code: 'PHOTO_UPLOAD_FAILED',
          error: failedPhotoReason,
        },
        { status: 422 }
      );
    }

    // R4-05: Block synthetic/private canary tokens across copy, link metadata, and photo captions
    const canarySet = new Set<string>();
    collectCanaryTokens(snapshotCard4, canarySet);
    collectCanaryTokens(
      {
        title,
        photoUrl,
        ogTitle: body?.ogTitle,
        ogDescription: body?.ogDescription,
        kakaoText: body?.kakaoText,
        shareText: body?.shareText,
        photos: body?.photos ?? (wsItem?.draftPayload as Record<string, unknown> | undefined)?.photos,
      },
      canarySet
    );
    if (canarySet.size > 0) {
      const markers = Array.from(canarySet);
      log.warn({ code: 'BLIND_VIOLATION', markerCount: markers.length }, '[deal/teaser/publish] 422');
      return NextResponse.json(
        {
          ok: false,
          success: false,
          gateOutcome: '수정 필요',
          editTargetPath: `/broker/w/dealcards/${encodeURIComponent(id)}?focus=dc-unit-points`,
          code: 'BLIND_VIOLATION',
          markers,
          error: `비공개 식별 표식(${markers.join(', ')})이 포함되어 발행할 수 없습니다.`,
        },
        { status: 422 }
      );
    }

    const contentGate = evaluateDealCardPublishContent(
      snapshotCard4 as Parameters<typeof evaluateDealCardPublishContent>[0],
      { extraPriceBands: [requestedPriceBand] }
    );
    if (!contentGate.ok) {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          gateOutcome: '수정 필요',
          editTargetPath: `/broker/w/dealcards/${encodeURIComponent(id)}?focus=${
            contentGate.code === 'BLIND_PRICE_BAND_INVALID' ? 'dc-unit-price' : 'dc-unit-points'
          }`,
          code: contentGate.code,
          error: contentGate.error,
          ...(contentGate.violations ? { violations: contentGate.violations } : {}),
        },
        { status: contentGate.status }
      );
    }

    if (wsItem || teaserDocBody?.card4) {
      const serverDraftCard4 = (
        (wsItem?.draftPayload as Record<string, unknown> | null)?.card4 ??
        (wsItem?.publishedSnapshot as Record<string, unknown> | null)?.card4 ??
        (teaserDocBody?.card4 as Record<string, unknown> | undefined)
      ) as Partial<Card4Data> | undefined;
      const revCheck = checkPublishRevisionConflict({
        expectedVersion: body?.expectedVersion,
        expectedCard4Hash: body?.expectedCard4Hash ?? body?.card4Hash,
        currentVersion: wsItem?.version ?? serverDraftCard4?.card4_version,
        currentCard4: serverDraftCard4 ?? null,
        currentDocHash: wsItem?.docHash,
      });
      if (revCheck.conflict) {
        return NextResponse.json(
          {
            ok: false,
            success: false,
            gateOutcome: '판 충돌',
            editTargetPath: `/broker/w/dealcards/${encodeURIComponent(id)}?focus=dc-unit-headline`,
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
      userId: actorId,
      isAdmin: actorRole === 'admin',
      buildingId: resolvedBuildingId,
      card4: snapshotCard4 as Partial<Card4Data> | null,
      wsItem,
      quickImRecord: resolvedQuickRec,
    });
    if (!areaGate.ok) {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          gateOutcome: areaGate.code === 'AREA_VERIFICATION_PENDING' ? '재확인 대기' : '수정 필요',
          editTargetPath: `/broker/w/dealcards/${encodeURIComponent(id)}?focus=dc-unit-area`,
          code: areaGate.code,
          error: areaGate.error,
          areaResult: areaGate.areaResult,
        },
        { status: areaGate.status }
      );
    }

    // DB-verified broker profile (never the client body) for the public snapshot.
    const verifiedBrokerProfile = await fetchVerifiedBrokerSnapshotProfile(
      supabase,
      actorId,
      gate.statutory
    );

    // 1. Safety check
    const safetyResult = simulateReidentification(photoUrl, title);

    if (!safetyResult.isSafe) {
      return NextResponse.json(
        { 
          success: false, 
          error: 'Photo rejected due to high re-identification risk', 
          details: safetyResult.detectedRiskFactors 
        },
        { status: 400 }
      );
    }

    // 2. Transition Deal Stage (e.g. im_draft -> im_published)
    const deal: Deal = {
      id: resolvedBuildingId,
      stage: currentStage as DealStage,
      updatedAt: new Date().toISOString()
    };

    const transition = await dealService.transitionDealStage(deal, 'im_published', actorId);

    if (!transition.allowed) {
      return NextResponse.json(
        { success: false, error: transition.reason },
        { status: 400 }
      );
    }

    let updatedWsItem: WorkspaceItemRecord | null = null;
    if (supabase && typeof supabase.from === 'function') {
      const nowIso = new Date().toISOString();
      try {
        const sanitizedSnapshot = rawSnapshot
          ? buildSanitizedDealCardPublicSnapshot({
              ...rawSnapshot,
              ...(verifiedBrokerProfile ? { brokerProfile: verifiedBrokerProfile } : {}),
            })
          : undefined;

        try {
          const stateRes = await updateWorkspaceItemState(supabase, {
            id: resolvedBuildingId,
            userId: actorId,
            isAdmin: actorRole === 'admin',
            kind: 'dealcard',
            status: 'sent',
            ...(sanitizedSnapshot ? { publishedSnapshot: sanitizedSnapshot } : {}),
          });
          updatedWsItem = stateRes.item;
          if (!updatedWsItem && id !== resolvedBuildingId) {
            const altRes = await updateWorkspaceItemState(supabase, {
              id,
              userId: actorId,
              isAdmin: actorRole === 'admin',
              kind: 'dealcard',
              status: 'sent',
              ...(sanitizedSnapshot ? { publishedSnapshot: sanitizedSnapshot } : {}),
            });
            updatedWsItem = altRes.item;
          }
        } catch (err) {
          if (err instanceof WorkspaceRepositoryError) {
            return NextResponse.json(
              {
                ok: false,
                success: false,
                gateOutcome: err.status === 409 ? '판 충돌' : '재확인 대기',
                code: err.code,
                error: err.message,
              },
              { status: err.status }
            );
          }
          throw err;
        }

        if (!isTestBypass && !updatedWsItem && !hasLegacyDocOrSignal && !resolvedQuickRec) {
          return NextResponse.json(
            {
              ok: false,
              success: false,
              code: 'NOT_FOUND',
              error: '대상 티저 또는 딜카드를 찾을 수 없습니다.',
            },
            { status: 404 }
          );
        }

        if (isUuid(resolvedBuildingId)) {
          await Promise.allSettled([
            supabase
              .from('document_objects')
              .update({
                status: 'published',
                visibility: 'public_blind',
                updated_at: nowIso,
                ...(snapshotCard4 ? { body: { ...(teaserDocBody || {}), card4: snapshotCard4 } } : {}),
              })
              .eq('building_id', resolvedBuildingId)
              .eq('document_type', 'blind_teaser'),
            supabase
              .from('building_signal_cards')
              .update({
                status: 'shared_external',
                visibility: 'public_blind',
                updated_at: nowIso,
              })
              .eq('building_id', resolvedBuildingId),
            syncLegacyBuildingPublishedStatus(supabase, resolvedBuildingId, nowIso),
          ]);
        }

        await supabase.from('activity_events').insert({
          actor_id: isUuid(actorId) ? actorId : null,
          event_type: 'dealcard_sent',
          entity_type: 'building',
          entity_id: isUuid(resolvedBuildingId) ? resolvedBuildingId : null,
          metadata: {
            building_id: resolvedBuildingId,
            deal_id: id,
            status: 'sent',
          },
        });
      } catch (err) {
        if (err instanceof WorkspaceRepositoryError) {
          return NextResponse.json(
            { ok: false, success: false, code: err.code, error: err.message },
            { status: err.status }
          );
        }
        // Non-blocking activity_events errors
      }
    } else if (!isTestBypass && !resolvedQuickRec) {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          code: 'NOT_FOUND',
          error: '대상 티저 또는 딜카드를 찾을 수 없습니다.',
        },
        { status: 404 }
      );
    }

    markDealCardSent(resolvedBuildingId);
    if (id !== resolvedBuildingId) {
      markDealCardSent(id);
    }

    try {
      revalidatePath(`/dc/${resolvedBuildingId}`);
    } catch {
      // Ignore outside request context
    }

    recordFunnelEvent({
      funnel: 'deal_creation',
      outcome: 'ok',
      entityId: resolvedBuildingId,
      meta: { channel: 'dealcard_publish' },
    });

    return NextResponse.json({
      success: true,
      gateOutcome: '허용',
      buildingId: resolvedBuildingId,
      safetyResult,
      transition
    });
  } catch (error: unknown) {
    recordFunnelEvent({
      funnel: 'deal_creation',
      outcome: 'failed',
      code: 'DEALCARD_PUBLISH_ERROR',
    });
    const safeMsg =
      error instanceof WorkspaceRepositoryError
        ? error.message
        : '딜카드 발행 처리 중 서버 오류가 발생했습니다.';
    return NextResponse.json({ success: false, error: safeMsg }, { status: 500 });
  }
}
