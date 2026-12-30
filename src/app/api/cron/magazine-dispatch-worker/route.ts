import { NextRequest, NextResponse } from 'next/server';
import { reportCronError } from '@/lib/observability/cron-error-report';
import { createServiceClient } from '@/lib/supabase/service';
import { verifyCronRequest } from '@/lib/security/cron-auth';
import { isMagazineSendEnabled } from '@/lib/magazine/send-flags';
import { processMagazineDispatchQueueBatch, WORKER_DEFAULT_BATCH_SIZE } from '@/domain/magazine/distribute-queue';
import { DISPATCH_LEDGER_TABLE } from '@/domain/magazine/send-gate';
import { evaluateDealCardPublishContent } from '@/lib/deal-card/publish-content-gate';
import { verifyLinkedImAreaForPublish } from '@/lib/deal-card/area-band-reconcile';
import type { Card4Data } from '@/lib/deal-card/card4-schema';
import { getWorkspaceItemByAnyId, type WorkspaceItemRecord } from '@/lib/workspace/workspace-repository';
import { getQuickImRecord } from '@/lib/im-lite/quick-generate-store';
import type { MagazineDbClient } from '@/domain/magazine/types';
import { createModuleLogger } from '@/lib/logger';

export const maxDuration = 60;

const log = createModuleLogger('cron-magazine-dispatch-worker');

const CANARY_TOKEN_RE = /\b(?:TEST-PRIVATE|QA-PRIVATE|QA-SECRET|QA-HIDDEN|QA-EXIF)-[A-Z0-9-]+\b/gi;

function hasCanaryToken(value: unknown, depth = 0): boolean {
  if (depth > 6 || value === null || value === undefined) return false;
  if (typeof value === 'string') {
    CANARY_TOKEN_RE.lastIndex = 0;
    return CANARY_TOKEN_RE.test(value);
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasCanaryToken(item, depth + 1));
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'memoText' || k === 'managementName' || k === 'internalCode' || k === 'exactAddress' || k === 'pnu' || k === 'personas') {
        continue;
      }
      if (hasCanaryToken(v, depth + 1)) return true;
    }
  }
  return false;
}

function hasFailedPhoto(sources: Array<Record<string, unknown> | null | undefined>): boolean {
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    if (src.photoUploadFailed === true || src.uploadFailed === true) return true;
    for (const key of ['photos', 'photo_urls', 'photoItems'] as const) {
      const list = src[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (typeof item === 'string' && /^(?:blob:|data:)/i.test(item.trim())) return true;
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
            return true;
          }
          const url = typeof rec.url === 'string' ? rec.url.trim() : typeof rec.src === 'string' ? rec.src.trim() : '';
          if (/^(?:blob:|data:)/i.test(url)) return true;
        }
      }
    }
  }
  return false;
}

interface EditionRevalidationResult {
  valid: boolean;
  blockedReason?: string;
  slotIndex?: number;
  dealId?: string;
  editTargetPath?: string;
  message?: string;
}

async function revalidateEditionForDispatch(
  supabase: MagazineDbClient,
  editionId: string,
  rowPayload: Record<string, unknown> | null | undefined,
  cache: Map<string, EditionRevalidationResult>,
): Promise<EditionRevalidationResult> {
  const pinnedUpdatedAt =
    typeof rowPayload?.pinnedEditionUpdatedAt === 'string'
      ? rowPayload.pinnedEditionUpdatedAt
      : typeof rowPayload?.editionUpdatedAt === 'string'
      ? rowPayload.editionUpdatedAt
      : '';
  const cacheKey = `${editionId}::${pinnedUpdatedAt}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const setAndReturn = (res: EditionRevalidationResult) => {
    cache.set(cacheKey, res);
    return res;
  };

  try {
    const rawFrom = (supabase as unknown as { from: (t: string) => any }).from;
    const { data: edition, error: edErr } = await rawFrom
      .call(supabase, 'magazine_editions')
      .select('id, broker_id, status, updated_at, featured_deal_ids, content')
      .eq('id', editionId)
      .maybeSingle();

    if (edErr) {
      return setAndReturn({
        valid: false,
        blockedReason: 'EDITION_LOOKUP_FAILED',
        message: '뉴스레터 에디션 상태를 확인하지 못해 발송을 보류했습니다.',
      });
    }
    if (!edition || edition.status !== 'published') {
      return setAndReturn({
        valid: false,
        blockedReason: 'EDITION_NOT_PUBLISHED',
        editTargetPath: `/broker/magazine-editor?edition=${encodeURIComponent(editionId)}`,
        message: '발행 상태가 아닌 에디션은 발송할 수 없습니다.',
      });
    }
    if (pinnedUpdatedAt && typeof edition.updated_at === 'string' && edition.updated_at !== pinnedUpdatedAt) {
      return setAndReturn({
        valid: false,
        blockedReason: 'EDITION_REVISION_CONFLICT',
        editTargetPath: `/broker/magazine-editor?edition=${encodeURIComponent(editionId)}`,
        message: '예약 시점 이후 에디션이 수정되어 재확인이 필요합니다.',
      });
    }
    if (hasCanaryToken(edition.content)) {
      return setAndReturn({
        valid: false,
        blockedReason: 'BLIND_VIOLATION',
        editTargetPath: `/broker/magazine-editor?edition=${encodeURIComponent(editionId)}`,
        message: '비공개 식별 표식이 감지되어 발송을 보류했습니다.',
      });
    }

    const contentObj =
      edition.content && typeof edition.content === 'object'
        ? (edition.content as Record<string, unknown>)
        : {};
    const pinnedList = Array.isArray(contentObj.pinned_attachments)
      ? (contentObj.pinned_attachments as Array<Record<string, unknown>>)
      : [];
    const pinnedMap = new Map<string, { version?: number; docHash?: string | null }>();
    for (const p of pinnedList) {
      if (p && typeof p.dealId === 'string') {
        pinnedMap.set(p.dealId, {
          version: typeof p.version === 'number' ? p.version : undefined,
          docHash: typeof p.docHash === 'string' ? p.docHash : null,
        });
      }
    }

    const dealIds: string[] = [];
    const seen = new Set<string>();
    const addDealId = (raw: unknown) => {
      if (typeof raw !== 'string') return;
      const clean = raw.trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      dealIds.push(clean);
    };
    for (const list of [edition.featured_deal_ids, contentObj.featured_deal_ids]) {
      if (Array.isArray(list)) list.forEach(addDealId);
    }
    for (const list of [contentObj.featured_deals, contentObj.dealHighlights]) {
      if (Array.isArray(list)) {
        for (const entry of list) {
          if (entry && typeof entry === 'object') {
            addDealId((entry as Record<string, unknown>).id ?? (entry as Record<string, unknown>).dealId);
          }
        }
      }
    }
    for (const p of pinnedList) addDealId(p?.dealId);

    if (dealIds.length === 0) {
      return setAndReturn({ valid: true });
    }

    for (let slotIndex = 0; slotIndex < dealIds.length; slotIndex++) {
      const dealId = dealIds[slotIndex];
      let wsItem: WorkspaceItemRecord | null = null;
      try {
        wsItem = await getWorkspaceItemByAnyId(
          supabase as unknown as Parameters<typeof getWorkspaceItemByAnyId>[0],
          dealId,
          'dealcard',
        );
      } catch {
        return setAndReturn({
          valid: false,
          blockedReason: 'ATTACHMENT_LOOKUP_FAILED',
          slotIndex,
          dealId,
          editTargetPath: `/broker/magazine-editor?edition=${encodeURIComponent(editionId)}&slot=${slotIndex}`,
          message: '첨부 매물 검증 중 오류가 발생했습니다.',
        });
      }

      if (!wsItem || wsItem.deletedAt || wsItem.status === 'archived' || wsItem.status === 'draft') {
        return setAndReturn({
          valid: false,
          blockedReason: 'ATTACHMENT_REVALIDATION_FAILED',
          slotIndex,
          dealId,
          editTargetPath: `/broker/magazine-editor?edition=${encodeURIComponent(editionId)}&slot=${slotIndex}`,
          message: `${slotIndex + 1}번 첨부 매물이 비공개 또는 삭제 상태입니다.`,
        });
      }

      const pinned = pinnedMap.get(dealId);
      if (
        pinned &&
        ((typeof pinned.version === 'number' && pinned.version !== wsItem.version) ||
          (pinned.docHash && wsItem.docHash && pinned.docHash !== wsItem.docHash))
      ) {
        return setAndReturn({
          valid: false,
          blockedReason: 'ATTACHMENT_REVISION_CONFLICT',
          slotIndex,
          dealId,
          editTargetPath: `/broker/w/dealcards/${encodeURIComponent(dealId)}?focus=dc-unit-headline`,
          message: `${slotIndex + 1}번 첨부 매물 판이 변경되어 재확인이 필요합니다.`,
        });
      }

      const draftCard4 = (wsItem.draftPayload as Record<string, unknown> | null)?.card4 as
        | Partial<Card4Data>
        | undefined;
      const snapCard4 = (wsItem.publishedSnapshot as Record<string, unknown> | null)?.card4 as
        | Partial<Card4Data>
        | undefined;
      const card4ToCheck = draftCard4 || snapCard4;

      if (hasFailedPhoto([wsItem.draftPayload as Record<string, unknown> | null, card4ToCheck as Record<string, unknown> | null])) {
        return setAndReturn({
          valid: false,
          blockedReason: 'PHOTO_UPLOAD_FAILED',
          slotIndex,
          dealId,
          editTargetPath: `/broker/w/dealcards/${encodeURIComponent(dealId)}?focus=dc-unit-photos`,
          message: `${slotIndex + 1}번 첨부 매물의 사진 업로드 오류가 감지되었습니다.`,
        });
      }

      if (hasCanaryToken(card4ToCheck)) {
        return setAndReturn({
          valid: false,
          blockedReason: 'BLIND_VIOLATION',
          slotIndex,
          dealId,
          editTargetPath: `/broker/w/dealcards/${encodeURIComponent(dealId)}?focus=dc-unit-points`,
          message: `${slotIndex + 1}번 첨부 매물에 비공개 식별 표식이 포함되어 있습니다.`,
        });
      }

      const contentGate = evaluateDealCardPublishContent(
        card4ToCheck as Parameters<typeof evaluateDealCardPublishContent>[0],
      );
      if (!contentGate.ok) {
        return setAndReturn({
          valid: false,
          blockedReason: contentGate.code,
          slotIndex,
          dealId,
          editTargetPath: `/broker/w/dealcards/${encodeURIComponent(dealId)}?focus=dc-unit-points`,
          message: contentGate.error,
        });
      }

      const targetBldId = wsItem.buildingId || wsItem.id;
      const areaGate = await verifyLinkedImAreaForPublish({
        supabase: supabase as unknown as Parameters<typeof verifyLinkedImAreaForPublish>[0]["supabase"],
        userId: wsItem.ownerId,
        isAdmin: false,
        buildingId: targetBldId,
        card4: card4ToCheck ?? null,
        wsItem,
        quickImRecord: getQuickImRecord(targetBldId) || getQuickImRecord(dealId),
      });
      if (!areaGate.ok) {
        return setAndReturn({
          valid: false,
          blockedReason: areaGate.code,
          slotIndex,
          dealId,
          editTargetPath: `/broker/w/dealcards/${encodeURIComponent(dealId)}?focus=dc-unit-area`,
          message: areaGate.error,
        });
      }
    }

    return setAndReturn({ valid: true });
  } catch {
    return setAndReturn({
      valid: false,
      blockedReason: 'EDITION_LOOKUP_FAILED',
      message: '발송 전 에디션 검증 중 오류가 발생했습니다.',
    });
  }
}

async function holdInvalidDispatchRows(
  supabase: MagazineDbClient,
  rows: unknown[],
  cache: Map<string, EditionRevalidationResult>,
  heldDetails: Array<{ rowId: string; editionId: string; reason: string; slotIndex?: number; dealId?: string; editTargetPath?: string }>,
): Promise<unknown[]> {
  const validRows: unknown[] = [];
  const rawFrom = (supabase as unknown as { from: (t: string) => any }).from;
  const nowIso = new Date().toISOString();

  for (const rawRow of rows) {
    if (!rawRow || typeof rawRow !== 'object') {
      validRows.push(rawRow);
      continue;
    }
    const row = rawRow as Record<string, unknown>;
    const rowId = typeof row.id === 'string' ? row.id : '';
    const editionId = typeof row.edition_id === 'string' ? row.edition_id : '';
    const payload =
      row.payload && typeof row.payload === 'object' ? (row.payload as Record<string, unknown>) : null;

    if (!editionId) {
      validRows.push(rawRow);
      continue;
    }

    const check = await revalidateEditionForDispatch(supabase, editionId, payload, cache);
    if (check.valid) {
      validRows.push(rawRow);
      continue;
    }

    const reason = check.blockedReason || 'ATTACHMENT_REVALIDATION_FAILED';
    try {
      await rawFrom
        .call(supabase, DISPATCH_LEDGER_TABLE)
        .update({
          status: 'blocked',
          blocked_reason: reason,
          updated_at: nowIso,
          payload: {
            ...(payload ?? {}),
            gateOutcome: '수정 필요',
            blockedReason: reason,
            slotIndex: check.slotIndex ?? null,
            dealId: check.dealId ?? null,
            editTargetPath: check.editTargetPath ?? null,
            message: check.message ?? '첨부 매물 검증 실패로 발송을 보류했습니다.',
          },
        })
        .eq('id', rowId)
        .in('status', ['pending_worker', 'retryable', 'sending']);
    } catch {
      // Fail closed even if status update fails — do NOT dispatch unverified row
    }

    heldDetails.push({
      rowId,
      editionId,
      reason,
      slotIndex: check.slotIndex,
      dealId: check.dealId,
      editTargetPath: check.editTargetPath,
    });
  }

  return validRows;
}

function createDispatchValidatingDb(
  base: MagazineDbClient,
  heldDetails: Array<{ rowId: string; editionId: string; reason: string; slotIndex?: number; dealId?: string; editTargetPath?: string }>,
): MagazineDbClient {
  const cache = new Map<string, EditionRevalidationResult>();

  const wrapLedgerSelectChain = (chain: any): any => {
    if (!chain || typeof chain !== 'object') return chain;
    const origThen = typeof chain.then === 'function' ? chain.then.bind(chain) : null;
    const proxyChain: Record<string, any> = new Proxy(chain, {
      get(target, prop, receiver) {
        if (prop === 'then' && origThen) {
          return (resolve: any, reject: any) =>
            origThen(async (res: { data: unknown; error: unknown }) => {
              if (!res?.error && Array.isArray(res.data) && res.data.length > 0) {
                const filtered = await holdInvalidDispatchRows(base, res.data, cache, heldDetails);
                resolve({ ...res, data: filtered });
                return;
              }
              resolve(res);
            }, reject);
        }
        const value = Reflect.get(target, prop, receiver);
        if (typeof value === 'function') {
          return (...args: unknown[]) => {
            const ret = value.apply(target, args);
            if (prop === 'select' || prop === 'eq' || prop === 'or' || prop === 'order' || prop === 'limit' || prop === 'in') {
              return wrapLedgerSelectChain(ret);
            }
            return ret;
          };
        }
        return value;
      },
    });
    return proxyChain;
  };

  return new Proxy(base as unknown as Record<string, any>, {
    get(target, prop, receiver) {
      if (prop === 'rpc' && typeof target.rpc === 'function') {
        return async (fn: string, args?: Record<string, unknown>) => {
          const res = await target.rpc(fn, args);
          if (fn === 'claim_magazine_dispatch_batch' && !res?.error && Array.isArray(res.data) && res.data.length > 0) {
            const filtered = await holdInvalidDispatchRows(base, res.data, cache, heldDetails);
            return { ...res, data: filtered };
          }
          return res;
        };
      }
      if (prop === 'from' && typeof target.from === 'function') {
        return (table: string) => {
          const q = target.from(table);
          if (table === DISPATCH_LEDGER_TABLE) {
            return wrapLedgerSelectChain(q);
          }
          return q;
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  }) as unknown as MagazineDbClient;
}

async function handleWorker(req: NextRequest) {
  const authFailure = verifyCronRequest(req);
  if (authFailure) return authFailure;

  // 헌법 §6 발송 잠금(MAGAZINE_SEND_ENABLED=false) 중에는 일 288회 불필요한 DB 폴링을 수행하지 않고 즉시 반환한다.
  const rawSendFlag = process.env.MAGAZINE_SEND_ENABLED;
  const explicitlyLocked = rawSendFlag === 'false' || rawSendFlag === '0';
  const lockedInProd = process.env.NODE_ENV === 'production' && !isMagazineSendEnabled();
  if (explicitlyLocked || lockedInProd) {
    return NextResponse.json({ ok: true, skipped: 'SEND_LOCKED' });
  }

  // P1-2: 기본 배치는 60s 안에서 페이싱으로 소화 가능한 크기. 명시 batchSize(최대 200)도 워커의
  // 45s 시간 예산을 넘으면 남은 행을 점유하지 않고 다음 tick 으로 넘긴다.
  const url = new URL(req.url);
  const rawBatch = Number(url.searchParams.get('batchSize') || WORKER_DEFAULT_BATCH_SIZE);
  const batchSize = Number.isFinite(rawBatch) ? Math.max(1, Math.min(200, Math.trunc(rawBatch))) : WORKER_DEFAULT_BATCH_SIZE;

  try {
    const supabase = createServiceClient() as unknown as MagazineDbClient;
    const heldDetails: Array<{ rowId: string; editionId: string; reason: string; slotIndex?: number; dealId?: string; editTargetPath?: string }> = [];

    // Pre-screen due queued rows so invalid editions/attachments are CAS-blocked cleanly
    // before batch execution, and zero dispatch runs if all fetched rows are invalid.
    const cache = new Map<string, EditionRevalidationResult>();
    const rawFrom = (supabase as unknown as { from: (t: string) => any }).from;
    try {
      const preRes = await rawFrom
        .call(supabase, DISPATCH_LEDGER_TABLE)
        .select('id, idempotency_key, edition_id, broker_id, broker_user_id, subscriber_id, channel, kind, status, attempt_count, updated_at, payload')
        .in('status', ['pending_worker', 'retryable'])
        .order('created_at', { ascending: true })
        .limit(batchSize);
      if (!preRes?.error && Array.isArray(preRes.data) && preRes.data.length > 0) {
        const remaining = await holdInvalidDispatchRows(supabase, preRes.data, cache, heldDetails);
        if (remaining.length === 0 && heldDetails.length > 0) {
          log.warn('magazine dispatch worker held all queued rows due to revalidation failure', {
            heldCount: heldDetails.length,
          });
          return NextResponse.json({
            ok: true,
            fetched: 0,
            recorded: 0,
            blocked: heldDetails.length,
            heldCount: heldDetails.length,
            heldDetails,
            failed: 0,
          });
        }
      }
    } catch {
      // Non-blocking pre-screen; proxy below also validates claimed rows
    }

    const guardedSupabase = createDispatchValidatingDb(supabase, heldDetails);
    const result = await processMagazineDispatchQueueBatch(guardedSupabase, { batchSize });
    log.info('magazine dispatch worker tick completed', { ...result, heldCount: heldDetails.length });
    return NextResponse.json({
      ok: true,
      ...result,
      blocked: (result.blocked ?? 0) + heldDetails.length,
      heldCount: heldDetails.length,
      ...(heldDetails.length > 0 ? { heldDetails } : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error('magazine dispatch worker failed', { error: message });
    await reportCronError('magazine-dispatch-worker', err, req);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return handleWorker(req);
}

export async function POST(req: NextRequest) {
  return handleWorker(req);
}
