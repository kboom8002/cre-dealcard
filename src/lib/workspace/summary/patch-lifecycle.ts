import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { isRealProductionRuntime } from "@/lib/env";
import type { createServiceClient } from "@/lib/supabase/service";
import { assertPublishable } from "@/lib/legal/publish-gate";
import { evaluateDealCardPublishContent } from "@/lib/deal-card/publish-content-gate";
import { readExtractedPrivateEntitiesFromRecord } from "@/lib/deal-card/private-entity-extractor";
import { syncLegacyBuildingPublishedStatus } from "@/lib/deal-card/publish-sync";
import {
  computeCard4Hash,
  normalizeCard4PointCandidates,
  updateDealCard4,
  type Card4Data,
  type DealCardGenerationSource,
} from "@/lib/deal-card/card4-schema";
import { projectPublicDealCardDisplay } from "@/lib/deal-card/readiness";
import { buildSanitizedDealCardPublicSnapshot } from "@/lib/deal-card/public-snapshot";
import { normalizeDealCardCopy } from "@/lib/deal-card/copy-limits";
import {
  checkPublishRevisionConflict,
  verifyLinkedImAreaForPublish,
} from "@/lib/deal-card/area-band-reconcile";
import { type UnconvertedMemoItem } from "@/lib/deal-card/memo-pairing";
import {
  deleteQuickImRecord,
  getQuickImRecord,
  isUuid,
  markDealCardDeleted,
  markDealCardRestored,
  markDealCardSent,
  synthesizeQuickRecordFromImItem,
  updateQuickImCard4,
} from "@/lib/im-lite/quick-generate-store";
import {
  restoreShareLinkToken,
  revokeShareLinkToken,
} from "@/lib/security/share-link-tokens";
import {
  getWorkspaceItemByAnyId,
  restoreWorkspaceItem,
  softDeleteWorkspaceItem,
  updateWorkspaceItemState,
  upsertWorkspaceItem,
  WorkspaceRepositoryError,
} from "@/lib/workspace/workspace-repository";
import {
  getUserMap,
  getUserSet,
  getWorkspaceMemoMemory,
  isWorkspaceMemoryEnabled,
  syncPairedMemoRow,
  type BrokerProfileMeta,
} from "./types-and-helpers";

export interface PatchContext {
  supabase: ReturnType<typeof createServiceClient>;
  userId: string;
  role: string;
  body: Record<string, unknown>;
  action: string;
  brokerProfileMeta: BrokerProfileMeta | undefined;
  buildingExistsInSsot?: boolean;
}

const strictDbMode = () =>
  isRealProductionRuntime() || process.env.REQUIRE_WORKSPACE_ITEMS_TABLE === "1";

function repoErrorResponse(err: unknown) {
  if (err instanceof WorkspaceRepositoryError) {
    return NextResponse.json(
      { ok: false, error: err.message, code: err.code },
      { status: err.status }
    );
  }
  return NextResponse.json(
    { ok: false, error: err instanceof Error ? err.message : "요청 처리에 실패했습니다." },
    { status: 500 }
  );
}

const PROD_MEMO_REQUEST_KEY_CACHE = new Map<string, Map<string, string>>();
const IN_FLIGHT_MEMO_SAVE_BY_USER_KEY = new Map<
  string,
  Promise<{ canonicalId?: string }>
>();

function getMemoRequestKeyMapForUser(userId: string): Map<string, string> {
  if (isWorkspaceMemoryEnabled()) {
    const memoMem = getWorkspaceMemoMemory() as unknown as {
      __ux02MemoIdByRequestKeyByUser?: Map<string, Map<string, string>>;
    };
    if (!memoMem.__ux02MemoIdByRequestKeyByUser) {
      memoMem.__ux02MemoIdByRequestKeyByUser = new Map();
    }
    return getUserMap(memoMem.__ux02MemoIdByRequestKeyByUser, userId);
  }
  let userMap = PROD_MEMO_REQUEST_KEY_CACHE.get(userId);
  if (!userMap) {
    if (PROD_MEMO_REQUEST_KEY_CACHE.size > 200) {
      const oldestUser = PROD_MEMO_REQUEST_KEY_CACHE.keys().next().value;
      if (oldestUser) PROD_MEMO_REQUEST_KEY_CACHE.delete(oldestUser);
    }
    userMap = new Map();
    PROD_MEMO_REQUEST_KEY_CACHE.set(userId, userMap);
  }
  if (userMap.size > 300) {
    const oldestKey = userMap.keys().next().value;
    if (oldestKey) userMap.delete(oldestKey);
  }
  return userMap;
}

async function findCanonicalMemoIdByRequestKey(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
  clientRequestKey: string
): Promise<string | null> {
  if (!clientRequestKey) return null;
  const cached = getMemoRequestKeyMapForUser(userId).get(clientRequestKey);
  if (cached && isUuid(cached)) {
    return cached;
  }
  if (!supabase || typeof supabase.from !== "function") return null;
  try {
    // 1) Direct JSON-path lookup so >50 subsequent activity events cannot evict the key
    try {
      let targeted: any = supabase
        .from("activity_events")
        .select("entity_id, metadata, created_at")
        .eq("actor_id", userId);
      if (targeted && typeof targeted.eq === "function") {
        targeted = targeted.eq("event_type", "unconverted_memo_saved");
        targeted = targeted.eq("metadata->>client_request_key", clientRequestKey);
      }
      if (targeted && typeof targeted.order === "function") {
        targeted = targeted.order("created_at", { ascending: false });
      }
      if (targeted && typeof targeted.limit === "function") {
        targeted = targeted.limit(5);
      }
      const targetedRes = targeted && typeof targeted.then === "function" ? await targeted : null;
      const targetedRows = Array.isArray(targetedRes?.data) ? targetedRes.data : [];
      for (const row of targetedRows) {
        const meta =
          row && typeof row.metadata === "object" && row.metadata
            ? (row.metadata as Record<string, unknown>)
            : null;
        if (!meta || meta.client_request_key !== clientRequestKey) continue;
        const candidate = String(meta.memo_id || row.entity_id || "").trim();
        if (isUuid(candidate)) {
          getMemoRequestKeyMapForUser(userId).set(clientRequestKey, candidate);
          return candidate;
        }
      }
    } catch {
      // Mocks or Postgres setups rejecting metadata->> filter fall back to wider scan below
    }

    // 2) Deep scan up to 500 events so intervening activity bursts never cause duplicate memo creation
    let q: any = supabase
      .from("activity_events")
      .select("entity_id, metadata, created_at")
      .eq("actor_id", userId);
    if (q && typeof q.eq === "function") {
      q = q.eq("event_type", "unconverted_memo_saved");
    } else if (q && typeof q.in === "function") {
      q = q.in("event_type", ["unconverted_memo_saved"]);
    }
    if (q && typeof q.order === "function") {
      q = q.order("created_at", { ascending: false });
    }
    if (q && typeof q.limit === "function") {
      q = q.limit(500);
    }
    const res = q && typeof q.then === "function" ? await q : null;
    const rows = Array.isArray(res?.data) ? res.data : [];
    for (const row of rows) {
      const meta =
        row && typeof row.metadata === "object" && row.metadata
          ? (row.metadata as Record<string, unknown>)
          : null;
      if (!meta || meta.client_request_key !== clientRequestKey) continue;
      const candidate = String(meta.memo_id || row.entity_id || "").trim();
      if (isUuid(candidate)) {
        getMemoRequestKeyMapForUser(userId).set(clientRequestKey, candidate);
        return candidate;
      }
    }
  } catch {
    // Non-fatal; primary broker_memos write verification remains authoritative
  }
  return null;
}

type BrokerMemoPrimaryWriteResult =
  | {
      ok: true;
      canonicalId: string;
      createdAt: string;
      updatedAt: string;
      deduplicated: boolean;
    }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
    };

async function persistConfirmedBrokerMemo(params: {
  supabase: ReturnType<typeof createServiceClient>;
  userId: string;
  incomingMemoId: string;
  clientRequestKey: string;
  rawMemoText: string;
  routingType: string;
  routingSummary: string;
  nowIso: string;
}): Promise<BrokerMemoPrimaryWriteResult> {
  const {
    supabase,
    userId,
    incomingMemoId,
    clientRequestKey,
    rawMemoText,
    routingType,
    routingSummary,
    nowIso,
  } = params;

  if (!supabase || typeof supabase.from !== "function") {
    return {
      ok: false,
      status: 503,
      code: "MEMO_STORAGE_UNAVAILABLE",
      error: "메모 저장소에 연결하지 못했습니다.",
    };
  }

  try {
    const explicitUuid = incomingMemoId && isUuid(incomingMemoId) ? incomingMemoId : "";
    const idempotentUuid =
      !explicitUuid && clientRequestKey
        ? await findCanonicalMemoIdByRequestKey(supabase, userId, clientRequestKey)
        : null;
    const targetUuid = explicitUuid || idempotentUuid || "";

    if (targetUuid) {
      const selRes: any = await supabase
        .from("broker_memos")
        .select("id, user_id, created_at, updated_at")
        .eq("id", targetUuid)
        .maybeSingle();

      if (selRes?.error) {
        return {
          ok: false,
          status: 503,
          code: "MEMO_DB_READ_FAILED",
          error: "메모 저장소를 확인하지 못했습니다.",
        };
      }

      const existingRow = selRes?.data as
        | { id?: string; user_id?: string | null; created_at?: string; updated_at?: string }
        | null
        | undefined;

      if (existingRow) {
        if (
          existingRow.user_id !== undefined &&
          existingRow.user_id !== null &&
          String(existingRow.user_id) !== userId
        ) {
          return {
            ok: false,
            status: 403,
            code: "FORBIDDEN",
            error: "다른 계정의 메모는 저장할 수 없습니다.",
          };
        }

        let updQ: any = supabase
          .from("broker_memos")
          .update({
            memo_text: rawMemoText,
            routing_type: routingType,
            routing_summary: routingSummary,
            status: "saved",
          })
          .eq("id", targetUuid);
        if (updQ && typeof updQ.eq === "function") {
          updQ = updQ.eq("user_id", userId);
        }

        let updRow: any = null;
        let updErr: any = null;
        if (updQ && typeof updQ.select === "function") {
          const selUpd = updQ.select("id, user_id, created_at, updated_at");
          const r =
            typeof selUpd?.maybeSingle === "function"
              ? await selUpd.maybeSingle()
              : typeof selUpd?.single === "function"
              ? await selUpd.single()
              : await selUpd;
          updRow = Array.isArray(r?.data) ? r.data[0] : (r?.data ?? null);
          updErr = r?.error ?? null;
          if (!updErr && (!updRow || !updRow.id || !isUuid(String(updRow.id)))) {
            return {
              ok: false,
              status: 503,
              code: "MEMO_WRITE_UNCONFIRMED",
              error: "메모 저장 결과를 확인하지 못했습니다.",
            };
          }
          if (
            !updErr &&
            updRow?.user_id !== undefined &&
            updRow?.user_id !== null &&
            String(updRow.user_id) !== userId
          ) {
            return {
              ok: false,
              status: 403,
              code: "FORBIDDEN",
              error: "메모 소유자 정보가 일치하지 않습니다.",
            };
          }
        } else {
          const r = await updQ;
          updErr = r?.error ?? null;
          if (!updErr && r?.count === 0) {
            return {
              ok: false,
              status: 503,
              code: "MEMO_WRITE_UNCONFIRMED",
              error: "수정된 메모를 확인하지 못했습니다.",
            };
          }
          updRow = r?.data ?? existingRow;
        }

        if (updErr) {
          return {
            ok: false,
            status: 503,
            code: "MEMO_DB_WRITE_FAILED",
            error: "메모를 서버에 저장하지 못했습니다.",
          };
        }

        const confirmedId = String(updRow?.id || existingRow.id || targetUuid).trim();
        if (!isUuid(confirmedId)) {
          return {
            ok: false,
            status: 503,
            code: "MEMO_WRITE_UNCONFIRMED",
            error: "서버 메모 정식 ID를 확인하지 못했습니다.",
          };
        }

        return {
          ok: true,
          canonicalId: confirmedId,
          createdAt:
            typeof updRow?.created_at === "string" && updRow.created_at
              ? updRow.created_at
              : typeof existingRow.created_at === "string" && existingRow.created_at
              ? existingRow.created_at
              : nowIso,
          updatedAt:
            typeof updRow?.updated_at === "string" && updRow.updated_at
              ? updRow.updated_at
              : nowIso,
          deduplicated: Boolean(idempotentUuid && !explicitUuid),
        };
      }

      if (explicitUuid) {
        return {
          ok: false,
          status: 404,
          code: "MEMO_NOT_FOUND",
          error: "대상 메모를 찾을 수 없습니다.",
        };
      }

      if (clientRequestKey) {
        getMemoRequestKeyMapForUser(userId).delete(clientRequestKey);
      }
    }

    const insBase: any = supabase.from("broker_memos").insert({
      user_id: userId,
      memo_text: rawMemoText,
      routing_type: routingType,
      routing_summary: routingSummary,
      status: "saved",
    });

    let insRow: any = null;
    let insErr: any = null;
    if (insBase && typeof insBase.select === "function") {
      const selIns = insBase.select("id, user_id, created_at, updated_at");
      const r =
        typeof selIns?.maybeSingle === "function"
          ? await selIns.maybeSingle()
          : typeof selIns?.single === "function"
          ? await selIns.single()
          : await selIns;
      insRow = Array.isArray(r?.data) ? r.data[0] : (r?.data ?? null);
      insErr = r?.error ?? null;
    } else {
      const r = await insBase;
      insRow = Array.isArray(r?.data) ? r.data[0] : (r?.data ?? null);
      insErr = r?.error ?? null;
    }

    if (insErr) {
      return {
        ok: false,
        status: 503,
        code: "MEMO_DB_WRITE_FAILED",
        error: "메모를 서버에 저장하지 못했습니다.",
      };
    }

    const confirmedId = typeof insRow?.id === "string" ? insRow.id.trim() : "";
    if (!confirmedId || !isUuid(confirmedId)) {
      return {
        ok: false,
        status: 503,
        code: "MEMO_WRITE_UNCONFIRMED",
        error: "서버 메모 정식 ID를 확인하지 못했습니다.",
      };
    }

    if (
      insRow?.user_id !== undefined &&
      insRow?.user_id !== null &&
      String(insRow.user_id) !== userId
    ) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        error: "메모 소유자 정보가 일치하지 않습니다.",
      };
    }

    return {
      ok: true,
      canonicalId: confirmedId,
      createdAt:
        typeof insRow?.created_at === "string" && insRow.created_at
          ? insRow.created_at
          : nowIso,
      updatedAt:
        typeof insRow?.updated_at === "string" && insRow.updated_at
          ? insRow.updated_at
          : nowIso,
      deduplicated: false,
    };
  } catch {
    return {
      ok: false,
      status: 503,
      code: "MEMO_DB_WRITE_FAILED",
      error: "메모를 서버에 저장하지 못했습니다.",
    };
  }
}

export async function handleMemoOnlyActions(
  ctx: PatchContext
): Promise<NextResponse | null> {
  const { supabase, userId, body, action } = ctx;
  const memoMem = getWorkspaceMemoMemory();
  const memUnconverted = getUserMap(memoMem.unconvertedByUser, userId);
  const memDeletedMemos = getUserSet(memoMem.deletedMemoIdsByUser, userId);

  if (action === "save_memo_only") {
    const rawMemoText = typeof body?.memoText === "string" ? body.memoText : "";
    if (!rawMemoText.trim()) {
      return NextResponse.json(
        { ok: false, persisted: false, error: "메모 내용을 입력해 주세요." },
        { status: 400 }
      );
    }
    const routingType =
      typeof body?.routingType === "string" && body.routingType.trim()
        ? body.routingType.trim()
        : "new_deal";
    const routingSummary =
      typeof body?.routingSummary === "string" ? body.routingSummary.trim() : "";
    const incomingMemoId =
      typeof body?.memoId === "string" && body.memoId.trim()
        ? body.memoId.trim()
        : "";
    const explicitTempMemoId =
      typeof body?.tempMemoId === "string" && body.tempMemoId.trim()
        ? body.tempMemoId.trim()
        : incomingMemoId && !isUuid(incomingMemoId)
        ? incomingMemoId
        : "";
    const clientRequestKey =
      typeof body?.clientRequestKey === "string" && body.clientRequestKey.trim()
        ? body.clientRequestKey.trim().slice(0, 160)
        : "";
    const nowIso = new Date().toISOString();

    const inFlightKey = clientRequestKey ? `${userId}::${clientRequestKey}` : "";
    if (inFlightKey) {
      const priorInFlight = IN_FLIGHT_MEMO_SAVE_BY_USER_KEY.get(inFlightKey);
      if (priorInFlight) {
        await priorInFlight.catch(() => ({}));
      }
    }

    let resolveInFlight: ((val: { canonicalId?: string }) => void) | undefined;
    if (inFlightKey) {
      const lockPromise = new Promise<{ canonicalId?: string }>((resolve) => {
        resolveInFlight = resolve;
      });
      IN_FLIGHT_MEMO_SAVE_BY_USER_KEY.set(inFlightKey, lockPromise);
    }

    let writeResult: BrokerMemoPrimaryWriteResult;
    try {
      writeResult = await persistConfirmedBrokerMemo({
        supabase,
        userId,
        incomingMemoId,
        clientRequestKey,
        rawMemoText,
        routingType,
        routingSummary,
        nowIso,
      });
      if (writeResult.ok && clientRequestKey) {
        getMemoRequestKeyMapForUser(userId).set(clientRequestKey, writeResult.canonicalId);
      }
      if (resolveInFlight) {
        resolveInFlight(writeResult.ok ? { canonicalId: writeResult.canonicalId } : {});
      }
    } finally {
      if (inFlightKey) {
        IN_FLIGHT_MEMO_SAVE_BY_USER_KEY.delete(inFlightKey);
      }
    }

    if (!writeResult.ok) {
      return NextResponse.json(
        {
          ok: false,
          action: "save_memo_only",
          persisted: false,
          storageStatus: "unconfirmed",
          code: writeResult.code,
          error: writeResult.error,
        },
        { status: writeResult.status }
      );
    }

    const memoId = writeResult.canonicalId;
    const savedMemo: UnconvertedMemoItem & {
      ownerUserId?: string;
      clientRequestKey?: string;
    } = {
      id: memoId,
      ownerUserId: userId,
      memoText: rawMemoText,
      routingType,
      routingSummary: routingSummary || null,
      createdAt: writeResult.createdAt,
      updatedAt: writeResult.updatedAt,
      ...(clientRequestKey ? { clientRequestKey } : {}),
    };
    if (isWorkspaceMemoryEnabled()) {
      if (explicitTempMemoId && explicitTempMemoId !== memoId) {
        memUnconverted.delete(explicitTempMemoId);
      }
      memDeletedMemos.delete(memoId);
      memUnconverted.set(memoId, savedMemo);
    }

    try {
      await supabase.from("activity_events").insert({
        actor_id: userId,
        event_type: "unconverted_memo_saved",
        entity_type: "memo",
        entity_id: memoId,
        metadata: {
          memo_id: memoId,
          ...(explicitTempMemoId && explicitTempMemoId !== memoId
            ? { temp_memo_id: explicitTempMemoId }
            : {}),
          ...(clientRequestKey ? { client_request_key: clientRequestKey } : {}),
          memo_text: rawMemoText,
          routing_type: routingType,
          routing_summary: routingSummary,
        },
      });
    } catch {
      // Non-blocking audit event after primary broker_memos write succeeded
    }

    return NextResponse.json({
      ok: true,
      action: "save_memo_only",
      memo: savedMemo,
      persisted: true,
      savedAt: writeResult.updatedAt,
      ...(writeResult.deduplicated ? { deduplicated: true } : {}),
      ...(clientRequestKey ? { clientRequestKey } : {}),
    });
  }

  if (action === "delete_memo") {
    const memoId = typeof body?.memoId === "string" ? body.memoId.trim() : "";
    if (!memoId) {
      return NextResponse.json({ ok: false, error: "memoId is required" }, { status: 400 });
    }
    if (isWorkspaceMemoryEnabled()) {
      memUnconverted.delete(memoId);
      memDeletedMemos.add(memoId);
    }
    try {
      if (isUuid(memoId) && supabase && typeof supabase.from === "function") {
        await supabase
          .from("broker_memos")
          .update({ status: "archived" })
          .eq("id", memoId)
          .eq("user_id", userId);
      }
      await supabase.from("activity_events").insert({
        actor_id: userId,
        event_type: "unconverted_memo_deleted",
        entity_type: "memo",
        entity_id: isUuid(memoId) ? memoId : userId,
        metadata: { memo_id: memoId },
      });
    } catch {
      // Non-blocking
    }
    return NextResponse.json({ ok: true, action: "delete_memo", memoId, persisted: true });
  }

  if (action === "restore_memo") {
    const memoId = typeof body?.memoId === "string" ? body.memoId.trim() : "";
    const rawMemoText = typeof body?.memoText === "string" ? body.memoText : "";
    const routingType =
      typeof body?.routingType === "string" && body.routingType.trim()
        ? body.routingType.trim()
        : "new_deal";
    if (!memoId) {
      return NextResponse.json({ ok: false, error: "memoId is required" }, { status: 400 });
    }
    const nowIso = new Date().toISOString();
    if (isWorkspaceMemoryEnabled()) {
      memDeletedMemos.delete(memoId);
      if (rawMemoText) {
        memUnconverted.set(memoId, {
          id: memoId,
          memoText: rawMemoText,
          routingType,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }
    try {
      if (isUuid(memoId) && supabase && typeof supabase.from === "function") {
        await supabase
          .from("broker_memos")
          .update({ status: "saved" })
          .eq("id", memoId)
          .eq("user_id", userId);
      }
      await supabase.from("activity_events").insert({
        actor_id: userId,
        event_type: "unconverted_memo_restored",
        entity_type: "memo",
        entity_id: isUuid(memoId) ? memoId : userId,
        metadata: {
          memo_id: memoId,
          memo_text: rawMemoText,
          routing_type: routingType,
        },
      });
    } catch {
      // Non-blocking
    }
    return NextResponse.json({ ok: true, action: "restore_memo", memoId, persisted: true });
  }

  return null;
}

export async function handlePatchWorkspaceLifecycle(
  ctx: PatchContext & { buildingId: string; uuidOwnerVerified: boolean }
): Promise<NextResponse | null> {
  const { supabase, userId, role, body, action, brokerProfileMeta, buildingId, uuidOwnerVerified } = ctx;
  const isAdmin = role === "admin";
  const allowMemStore = isWorkspaceMemoryEnabled();
  const memoMem = getWorkspaceMemoMemory();
  const memUnconverted = getUserMap(memoMem.unconvertedByUser, userId);
  const memConvertedMap = getUserMap(memoMem.convertedMemoToBuildingByUser, userId);
  const memPairingByBuilding = getUserMap(memoMem.pairingByUserBuilding, userId);
  const card4 = body?.card4 as Card4Data | undefined;

  if (action === "update_memo_only") {
    const incomingMemoText = typeof body?.memoText === "string" ? body.memoText : "";
    const incomingPairedMemoId =
      typeof body?.pairedMemoId === "string" && body.pairedMemoId.trim()
        ? body.pairedMemoId.trim()
        : undefined;
    const incomingGenSource: DealCardGenerationSource | undefined =
      body?.generationSource === "ai_memo" || body?.generationSource === "manual"
        ? body.generationSource
        : undefined;

    const resolvedPairedMemoId = await syncPairedMemoRow(supabase, {
      userId,
      buildingId,
      memoText: incomingMemoText,
      pairedMemoId: incomingPairedMemoId,
    });

    if (allowMemStore) {
      if (resolvedPairedMemoId) {
        memUnconverted.delete(resolvedPairedMemoId);
        memConvertedMap.set(resolvedPairedMemoId, buildingId);
      }
      const prevPair = memPairingByBuilding.get(buildingId);
      memPairingByBuilding.set(buildingId, {
        memoText: incomingMemoText,
        pairedMemoId: resolvedPairedMemoId || prevPair?.pairedMemoId,
        generationSource: incomingGenSource || prevPair?.generationSource,
        updatedAt: new Date().toISOString(),
      });
    }

    if (isUuid(buildingId) && uuidOwnerVerified) {
      try {
        await supabase
          .from("building_ssot_lite")
          .update({ raw_input: incomingMemoText, updated_at: new Date().toISOString() })
          .eq("id", buildingId);
      } catch {
        // Non-blocking
      }
    }

    try {
      const existingWs = await getWorkspaceItemByAnyId(
        supabase,
        buildingId,
        "dealcard",
        isAdmin ? undefined : userId
      );
      if (existingWs && (isAdmin || existingWs.ownerId === userId)) {
        const effectivePairedMemoId =
          resolvedPairedMemoId ||
          incomingPairedMemoId ||
          (typeof existingWs.draftPayload?.pairedMemoId === "string"
            ? existingWs.draftPayload.pairedMemoId
            : undefined);
        const nextDraftPayload: Record<string, unknown> = {
          ...(existingWs.draftPayload || {}),
          memoText: incomingMemoText,
          ...(effectivePairedMemoId ? { pairedMemoId: effectivePairedMemoId } : {}),
          ...(incomingGenSource ? { generationSource: incomingGenSource } : {}),
        };
        const baseTable = supabase.from("workspace_items") as unknown as {
          update?: (values: Record<string, unknown>) => {
            eq?: (
              col: string,
              val: string
            ) => PromiseLike<unknown> & {
              maybeSingle?: () => Promise<unknown>;
              single?: () => Promise<unknown>;
            };
          };
        };
        if (typeof baseTable?.update === "function") {
          const updQ = baseTable
            .update({
              draft_payload: nextDraftPayload,
              updated_at: new Date().toISOString(),
            })
            ?.eq?.("id", existingWs.id);
          if (updQ && typeof updQ.then === "function") {
            await updQ;
          } else if (typeof updQ?.maybeSingle === "function") {
            await updQ.maybeSingle();
          } else if (typeof updQ?.single === "function") {
            await updQ.single();
          }
        }
      }
    } catch {
      // Non-blocking on pre-cutover environments without workspace_items
    }

    try {
      await supabase.from("activity_events").insert({
        actor_id: userId,
        event_type: "dealcard_memo_paired",
        entity_type: "building",
        entity_id: isUuid(buildingId) ? buildingId : userId,
        metadata: {
          building_id: buildingId,
          has_private_memo: Boolean(incomingMemoText),
          ...(resolvedPairedMemoId ? { paired_memo_id: resolvedPairedMemoId } : {}),
          ...(incomingGenSource ? { generation_source: incomingGenSource } : {}),
        },
      });
    } catch {
      // Non-blocking
    }

    return NextResponse.json({
      ok: true,
      action: "update_memo_only",
      buildingId,
      pairedMemoId: resolvedPairedMemoId,
      persisted: true,
    });
  }

  if (action === "delete" || action === "delete_dealcard") {
    let delLinkedBldIds: string[] = [];
    let delWsItem: { id?: string; buildingId?: string | null; legacyId?: string | null } | null = null;
    try {
      const delRes = await softDeleteWorkspaceItem(supabase, {
        id: buildingId,
        userId,
        isAdmin,
        kind: "dealcard",
      });
      delWsItem = delRes.item;
      delLinkedBldIds = delRes.linkedBuildingIds || [];
    } catch (err) {
      return repoErrorResponse(err);
    }
    if (allowMemStore) {
      markDealCardDeleted(buildingId);
      if (delWsItem?.id) markDealCardDeleted(delWsItem.id);
      if (delWsItem?.buildingId) markDealCardDeleted(delWsItem.buildingId);
      if (delWsItem?.legacyId) markDealCardDeleted(delWsItem.legacyId);
    }

    const uuidsToArchive = new Set<string>();
    if (isUuid(buildingId) && uuidOwnerVerified) uuidsToArchive.add(buildingId);
    for (const linkedUuid of delLinkedBldIds) {
      if (isUuid(linkedUuid)) uuidsToArchive.add(linkedUuid);
    }
    if (uuidsToArchive.size > 0) {
      const nowIso = new Date().toISOString();
      for (const targetUuid of uuidsToArchive) {
        let bldUpdate = supabase
          .from("building_ssot_lite")
          .update({ status: "archived", updated_at: nowIso })
          .eq("id", targetUuid);
        if (!isAdmin && typeof (bldUpdate as any)?.eq === "function") {
          bldUpdate = (bldUpdate as any).eq("owner_id", userId);
        }
        await Promise.allSettled([
          bldUpdate,
          supabase
            .from("building_signal_cards")
            .update({ status: "archived", updated_at: nowIso })
            .eq("building_id", targetUuid),
          supabase
            .from("document_objects")
            .update({ status: "archived", updated_at: nowIso })
            .eq("building_id", targetUuid)
            .eq("document_type", "blind_teaser"),
        ]);
      }
    }
    const primaryEntityUuid =
      (isUuid(buildingId) && buildingId) ||
      (delWsItem?.buildingId && isUuid(delWsItem.buildingId) ? delWsItem.buildingId : "") ||
      userId;
    try {
      const evRes = await supabase.from("activity_events").insert({
        actor_id: userId,
        event_type: "dealcard_deleted",
        entity_type: "building",
        entity_id: primaryEntityUuid,
        metadata: {
          building_id: delWsItem?.buildingId || buildingId,
          ...(delWsItem?.id ? { canonical_id: delWsItem.id } : {}),
          ...(delWsItem?.legacyId
            ? { legacy_id: delWsItem.legacyId }
            : !isUuid(buildingId)
              ? { legacy_id: buildingId }
              : {}),
        },
      });
      if (evRes?.error && strictDbMode()) {
        return NextResponse.json({ ok: false, error: evRes.error.message }, { status: 500 });
      }
    } catch {
      if (strictDbMode()) {
        return NextResponse.json({ ok: false, error: "삭제 이력 저장에 실패했습니다." }, { status: 500 });
      }
    }
    try {
      revalidatePath(`/dc/${buildingId}`);
      if (delWsItem?.buildingId && delWsItem.buildingId !== buildingId) {
        revalidatePath(`/dc/${delWsItem.buildingId}`);
      }
    } catch {
      // Ignore outside request context
    }
    return NextResponse.json({ ok: true, action: "delete", buildingId, persisted: true });
  }

  if (action === "restore" || action === "restore_dealcard") {
    let restoredId: string | undefined;
    let restoredVersion: number | undefined;
    try {
      const restoreRes = await restoreWorkspaceItem(supabase, { id: buildingId, userId, isAdmin, kind: "dealcard" });
      restoredId = restoreRes.item?.id;
      restoredVersion = restoreRes.item?.version;
    } catch (err) {
      return repoErrorResponse(err);
    }
    if (allowMemStore) {
      markDealCardRestored(buildingId);
      if (card4 && (!isUuid(buildingId) || uuidOwnerVerified)) {
        updateQuickImCard4(buildingId, card4, { ownerId: userId, brokerProfile: brokerProfileMeta });
      }
    }
    if (isUuid(buildingId) && uuidOwnerVerified) {
      const nowIso = new Date().toISOString();
      await Promise.allSettled([
        supabase.from("building_ssot_lite").update({ status: "draft", updated_at: nowIso }).eq("id", buildingId),
        supabase.from("building_signal_cards").update({ status: "draft", updated_at: nowIso }).eq("building_id", buildingId),
      ]);
    }
    try {
      await supabase.from("activity_events").insert({
        actor_id: userId,
        event_type: "dealcard_restored",
        entity_type: "building",
        entity_id: isUuid(buildingId) ? buildingId : userId,
        metadata: { building_id: buildingId, ...(card4 ? { card4 } : {}) },
      });
    } catch {
      // Non-blocking
    }
    try {
      revalidatePath(`/dc/${buildingId}`);
    } catch {
      // Ignore
    }
    return NextResponse.json({
      ok: true,
      id: restoredId || buildingId,
      action: "restore",
      buildingId,
      persisted: true,
      ...(typeof restoredVersion === "number" ? { version: restoredVersion } : {}),
    });
  }

  if (action === "mark_sent" || action === "publish_dealcard") {
    const gate = await assertPublishable({
      supabase,
      userId,
      kind: "dealcard",
      brokerMetaOverride: brokerProfileMeta,
    });
    if (!gate.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: gate.code,
          error: gate.message,
          missingFields: gate.missingFields,
          missingLabels: gate.missingLabels,
        },
        { status: 422 }
      );
    }
    let persistedSentCard4: Card4Data | undefined;
    // WP-7.3C P1-5 & G01: fetch existing workspace item first to enforce revision conflict
    // (409 VERSION_CONFLICT) & linked-IM area verification before any DB writes.
    let existingForGate: Awaited<ReturnType<typeof getWorkspaceItemByAnyId>> = null;
    try {
      existingForGate = await getWorkspaceItemByAnyId(
        supabase,
        buildingId,
        "dealcard",
        isAdmin ? undefined : userId
      );
    } catch (err) {
      return repoErrorResponse(err);
    }

    if (existingForGate) {
      const serverDraftCard4 = (
        (existingForGate.draftPayload as Record<string, unknown> | null)?.card4 ??
        (existingForGate.publishedSnapshot as Record<string, unknown> | null)?.card4
      ) as Partial<Card4Data> | undefined;
      const revCheck = checkPublishRevisionConflict({
        expectedVersion: body?.expectedVersion,
        expectedCard4Hash: body?.expectedCard4Hash ?? body?.card4Hash,
        currentVersion: existingForGate.version,
        currentCard4: serverDraftCard4 ?? null,
        currentDocHash: existingForGate.docHash,
      });
      if (revCheck.conflict) {
        return NextResponse.json(
          {
            ok: false,
            code: "VERSION_CONFLICT",
            conflict: true,
            ...(typeof revCheck.currentVersion === "number"
              ? { currentVersion: revCheck.currentVersion }
              : {}),
            error:
              revCheck.reason ||
              "다른 화면에서 매물 내용이 갱신되어 이전 검수본을 발행할 수 없습니다. 최신 판을 다시 확인해 주세요.",
          },
          { status: 409 }
        );
      }
    }

    let gateCard4: Partial<Card4Data> | undefined = card4 || undefined;
    if (!gateCard4) {
      if (!existingForGate) {
        return NextResponse.json(
          {
            ok: false,
            code: "DEALCARD_NOT_FOUND",
            error: "발행할 딜카드를 찾을 수 없습니다.",
            buildingId,
            persisted: false,
          },
          { status: 404 }
        );
      }
      const existingCard4 =
        (existingForGate?.draftPayload as Record<string, unknown> | null)?.card4 ??
        (existingForGate?.publishedSnapshot as Record<string, unknown> | null)?.card4;
      if (existingCard4 && typeof existingCard4 === "object") {
        gateCard4 = existingCard4 as Partial<Card4Data>;
      }
    }
    const lifecycleMemoText = [
      body?.memoText,
      (existingForGate?.draftPayload as Record<string, unknown> | null)?.memoText,
      (existingForGate?.draftPayload as Record<string, unknown> | null)?.memo,
      (existingForGate?.draftPayload as Record<string, unknown> | null)?.rawMemo,
      (existingForGate?.draftPayload as Record<string, unknown> | null)?.pairedMemoText,
    ]
      .map((v) => (typeof v === "string" ? v.trim() : ""))
      .find(Boolean) || "";
    const lifecycleExtractedEntities =
      readExtractedPrivateEntitiesFromRecord((body as Record<string, unknown>)?.extractedPrivateEntities) ??
      readExtractedPrivateEntitiesFromRecord((existingForGate?.draftPayload as Record<string, unknown> | null)?.extractedPrivateEntities);
    const contentGate = evaluateDealCardPublishContent(gateCard4, {
      memoText: lifecycleMemoText,
      extractedPrivateEntities: lifecycleExtractedEntities,
    });
    if (!contentGate.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: contentGate.code,
          error: contentGate.error,
          ...(contentGate.violations ? { violations: contentGate.violations } : {}),
        },
        { status: contentGate.status }
      );
    }
    const areaGate = await verifyLinkedImAreaForPublish({
      supabase,
      userId,
      isAdmin,
      buildingId,
      card4: gateCard4,
      wsItem: existingForGate,
      quickImRecord: allowMemStore ? getQuickImRecord(buildingId) : null,
    });
    if (!areaGate.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: areaGate.code,
          error: areaGate.error,
          areaResult: areaGate.areaResult,
        },
        { status: areaGate.status }
      );
    }
    const sourceSentCard4 = (card4 || gateCard4) as Card4Data | undefined;
    if (sourceSentCard4) {
      const incomingCard4Version =
        typeof sourceSentCard4.card4_version === "number" && sourceSentCard4.card4_version > 0
          ? sourceSentCard4.card4_version
          : undefined;
      const normalizedSent = normalizeDealCardCopy(sourceSentCard4, { fillHeadline: true });
      const normalizedSentCandidates = normalizeCard4PointCandidates(sourceSentCard4.pointCandidates);
      const { pointCandidates: _rawSentCandidates, ...restNormalizedSent } = normalizedSent;
      void _rawSentCandidates;
      persistedSentCard4 = {
        ...restNormalizedSent,
        ...(incomingCard4Version ? { card4_version: incomingCard4Version } : {}),
        ...(normalizedSentCandidates && normalizedSentCandidates.length > 0
          ? { pointCandidates: normalizedSentCandidates }
          : {}),
        ...(sourceSentCard4.pointTones ? { pointTones: sourceSentCard4.pointTones } : {}),
        ...(sourceSentCard4.pointBriefs ? { pointBriefs: sourceSentCard4.pointBriefs } : {}),
        ...(sourceSentCard4.disclosurePolicy
          ? { disclosurePolicy: sourceSentCard4.disclosurePolicy }
          : {}),
        ...(typeof sourceSentCard4.dealNote === "string" && sourceSentCard4.dealNote.trim()
          ? { dealNote: sourceSentCard4.dealNote.trim() }
          : {}),
        ...(typeof sourceSentCard4.dealNoteCode === "string" && sourceSentCard4.dealNoteCode.trim()
          ? { dealNoteCode: sourceSentCard4.dealNoteCode.trim() }
          : {}),
      };
      if (isUuid(buildingId) && uuidOwnerVerified) {
        try {
          const updRes = await updateDealCard4(supabase, buildingId, {
            card4: {
              headline: persistedSentCard4.headline,
              posture: persistedSentCard4.posture,
              region: persistedSentCard4.region,
              use: persistedSentCard4.use,
              area: persistedSentCard4.area,
              gfaPyung: persistedSentCard4.gfaPyung,
              landAreaPyung: persistedSentCard4.landAreaPyung,
              ...(sourceSentCard4.disclosurePolicy
                ? { disclosurePolicy: sourceSentCard4.disclosurePolicy }
                : {}),
              ...(sourceSentCard4.areaBasis ? { areaBasis: sourceSentCard4.areaBasis } : {}),
              priceBand: persistedSentCard4.priceBand,
              points: persistedSentCard4.points,
              ...(normalizedSentCandidates !== undefined
                ? { pointCandidates: normalizedSentCandidates }
                : {}),
              ...(sourceSentCard4.pointTones ? { pointTones: sourceSentCard4.pointTones } : {}),
              ...(sourceSentCard4.pointBriefs ? { pointBriefs: sourceSentCard4.pointBriefs } : {}),
              ...(typeof persistedSentCard4.dealNote === "string" && persistedSentCard4.dealNote.trim()
                ? { dealNote: persistedSentCard4.dealNote.trim() }
                : {}),
              ...(typeof persistedSentCard4.dealNoteCode === "string" && persistedSentCard4.dealNoteCode.trim()
                ? { dealNoteCode: persistedSentCard4.dealNoteCode.trim() }
                : {}),
              provenance: persistedSentCard4.provenance,
            },
            userId,
          });
          if (updRes.card4) {
            const preservedCandidates = updRes.card4.pointCandidates ?? normalizedSentCandidates;
            const resolvedSentDealNote =
              (typeof updRes.card4.dealNote === "string" && updRes.card4.dealNote.trim()) ||
              (typeof persistedSentCard4.dealNote === "string" && persistedSentCard4.dealNote.trim()) ||
              undefined;
            const resolvedSentDealNoteCode =
              (typeof updRes.card4.dealNoteCode === "string" && updRes.card4.dealNoteCode.trim()) ||
              (typeof persistedSentCard4.dealNoteCode === "string" && persistedSentCard4.dealNoteCode.trim()) ||
              undefined;
            persistedSentCard4 = {
              ...updRes.card4,
              ...(preservedCandidates && preservedCandidates.length > 0
                ? { pointCandidates: preservedCandidates }
                : {}),
              ...(sourceSentCard4.pointTones ? { pointTones: sourceSentCard4.pointTones } : {}),
              ...(sourceSentCard4.pointBriefs ? { pointBriefs: sourceSentCard4.pointBriefs } : {}),
              ...(sourceSentCard4.disclosurePolicy
                ? { disclosurePolicy: sourceSentCard4.disclosurePolicy }
                : {}),
              ...(sourceSentCard4.areaBasis ? { areaBasis: sourceSentCard4.areaBasis } : {}),
              ...(resolvedSentDealNote ? { dealNote: resolvedSentDealNote } : {}),
              ...(resolvedSentDealNoteCode ? { dealNoteCode: resolvedSentDealNoteCode } : {}),
            };
          }
        } catch {
          // Non-blocking
        }
      }
      if (persistedSentCard4) {
        const pubProj = projectPublicDealCardDisplay(persistedSentCard4);
        persistedSentCard4 = {
          ...persistedSentCard4,
          card4_hash: computeCard4Hash({
            ...persistedSentCard4,
            publicArea: pubProj.area,
            publicRegion: pubProj.region,
          }),
        };
      }
      if (allowMemStore) {
        updateQuickImCard4(buildingId, persistedSentCard4, {
          ownerId: userId,
          brokerProfile: brokerProfileMeta,
        });
      }
    }

    let wsCanonicalId: string | undefined;
    let savedVersion: number | undefined;
    try {
      const sanitizedPubSnapshot = persistedSentCard4
        ? buildSanitizedDealCardPublicSnapshot({
            card4: persistedSentCard4 as unknown as Record<string, unknown>,
            brokerProfile: brokerProfileMeta || null,
          })
        : undefined;
      const stateRes = await updateWorkspaceItemState(supabase, {
        id: buildingId,
        userId,
        isAdmin,
        kind: "dealcard",
        status: "sent",
        ...(sanitizedPubSnapshot
          ? {
              publishedSnapshot: sanitizedPubSnapshot,
            }
          : {}),
      });
      if (stateRes.item) {
        wsCanonicalId = stateRes.item.id;
        savedVersion = stateRes.item.version;
      } else if (persistedSentCard4 && sanitizedPubSnapshot) {
        const verifiedSsotBuildingId =
          isUuid(buildingId) && ctx.buildingExistsInSsot !== false ? buildingId : null;
        const upRes = await upsertWorkspaceItem(supabase, {
          legacyId: verifiedSsotBuildingId ? null : buildingId,
          buildingId: verifiedSsotBuildingId,
          ownerId: userId,
          isAdmin,
          kind: "dealcard",
          status: "sent",
          title: `${persistedSentCard4.region} ${persistedSentCard4.use}`.trim(),
          address: persistedSentCard4.region,
          priceBand: persistedSentCard4.priceBand,
          draftPayload: {
            card4: persistedSentCard4,
            brokerProfile: brokerProfileMeta || null,
            ...(lifecycleExtractedEntities
              ? { extractedPrivateEntities: lifecycleExtractedEntities }
              : {}),
          },
          publishedSnapshot: sanitizedPubSnapshot,
        });
        wsCanonicalId = upRes.item?.id;
        savedVersion = upRes.item?.version;
      } else {
        return NextResponse.json(
          {
            ok: false,
            code: "DEALCARD_NOT_FOUND",
            error: "발행할 딜카드를 찾을 수 없습니다.",
            buildingId,
            persisted: false,
          },
          { status: 404 }
        );
      }
      if (typeof savedVersion === "number" && persistedSentCard4) {
        persistedSentCard4 = {
          ...persistedSentCard4,
          card4_version: Math.max(savedVersion, persistedSentCard4.card4_version || 1),
        };
      }
      if (isUuid(buildingId)) {
        await syncLegacyBuildingPublishedStatus(supabase, buildingId);
      }
    } catch (err) {
      return repoErrorResponse(err);
    }
    if (allowMemStore) markDealCardSent(buildingId);

    try {
      await supabase.from("activity_events").insert({
        actor_id: userId,
        event_type: "dealcard_sent",
        entity_type: "building",
        entity_id: isUuid(buildingId) ? buildingId : userId,
        metadata: {
          building_id: buildingId,
          status: "sent",
          ...(persistedSentCard4 ? { card4: persistedSentCard4 } : {}),
          ...(brokerProfileMeta ? { broker_profile: brokerProfileMeta } : {}),
        },
      });
      if (isUuid(buildingId) && uuidOwnerVerified) {
        await Promise.allSettled([
          supabase
            .from("document_objects")
            .update({ status: "published", updated_at: new Date().toISOString() })
            .eq("building_id", buildingId)
            .eq("document_type", "blind_teaser"),
          supabase
            .from("building_signal_cards")
            .update({ visibility: "public_blind", status: "shared_external" })
            .eq("building_id", buildingId),
        ]);
      }
    } catch {
      // Non-blocking
    }
    try {
      revalidatePath(`/dc/${buildingId}`);
    } catch {
      // Ignore
    }
    return NextResponse.json({
      ok: true,
      id: wsCanonicalId || buildingId,
      legacyId: isUuid(buildingId) ? null : buildingId,
      action: "mark_sent",
      buildingId,
      status: "sent",
      persisted: true,
      ...(typeof savedVersion === "number" ? { version: savedVersion } : {}),
      ...(persistedSentCard4 ? { card4: persistedSentCard4 } : {}),
    });
  }

  if (action === "delete_im") {
    const imId = String(body?.imId || buildingId);
    const linkedImBldIds = new Set<string>();
    if (isUuid(buildingId) && uuidOwnerVerified) linkedImBldIds.add(buildingId);
    try {
      const del1 = await softDeleteWorkspaceItem(supabase, { id: imId, userId, isAdmin, kind: "im" });
      for (const u of del1.linkedBuildingIds || []) {
        if (isUuid(u)) linkedImBldIds.add(u);
      }
      if (buildingId !== imId) {
        const del2 = await softDeleteWorkspaceItem(supabase, { id: buildingId, userId, isAdmin, kind: "im" });
        for (const u of del2.linkedBuildingIds || []) {
          if (isUuid(u)) linkedImBldIds.add(u);
        }
      }
    } catch (err) {
      return repoErrorResponse(err);
    }
    if (allowMemStore) {
      deleteQuickImRecord(buildingId);
      if (imId && imId !== buildingId) deleteQuickImRecord(imId);
      for (const u of linkedImBldIds) deleteQuickImRecord(u);
    }
    for (const targetImBldUuid of linkedImBldIds) {
      try {
        let docUpd = supabase
          .from("document_objects")
          .update({ status: "archived", updated_at: new Date().toISOString() })
          .eq("building_id", targetImBldUuid)
          .in("document_type", ["mobile_im", "im_lite", "im_lite_draft"]);
        if (!isAdmin && !uuidOwnerVerified && typeof (docUpd as any)?.eq === "function") {
          docUpd = (docUpd as any).eq("owner_id", userId);
        }
        await docUpd;
      } catch {
        // Non-blocking
      }
    }
    try {
      await supabase.from("activity_events").insert({
        actor_id: userId,
        event_type: "im_deleted",
        entity_type: "building",
        entity_id: isUuid(buildingId) ? buildingId : userId,
        metadata: { building_id: buildingId, im_id: imId },
      });
    } catch {
      // Non-blocking
    }
    try {
      revalidatePath(`/im-lite/${buildingId}`);
    } catch {
      // Ignore
    }
    return NextResponse.json({ ok: true, action: "delete_im", buildingId, imId, persisted: true });
  }

  if (action === "restore_im") {
    const imId = String(body?.imId || buildingId);
    const imItem = body?.imItem && typeof body.imItem === "object" ? body.imItem : undefined;
    let restoredSnapshot: Record<string, unknown> | null = null;
    let restoredVersion: number | undefined;
    try {
      const restoreRes = await restoreWorkspaceItem(supabase, { id: imId, userId, isAdmin, kind: "im" });
      restoredSnapshot = restoreRes.item?.publishedSnapshot ?? null;
      restoredVersion = restoreRes.item?.version;
    } catch (err) {
      return repoErrorResponse(err);
    }
    const restoredDocStatus = restoredSnapshot ? "published" : "draft";
    if (isUuid(buildingId)) {
      try {
        const docUpd = supabase
          .from("document_objects")
          .update({ status: restoredDocStatus, updated_at: new Date().toISOString() })
          .eq("building_id", buildingId)
          .eq("status", "archived");
        await (typeof docUpd.in === "function"
          ? docUpd.in("document_type", ["mobile_im", "im_lite", "im_lite_draft"])
          : docUpd);
      } catch {
        // Non-blocking fallback
      }
    }
    if (isUuid(imId) && imId !== buildingId) {
      try {
        await supabase
          .from("document_objects")
          .update({ status: restoredDocStatus, updated_at: new Date().toISOString() })
          .eq("id", imId)
          .eq("status", "archived");
      } catch {
        // Non-blocking fallback
      }
    }
    if (allowMemStore && imItem) {
      synthesizeQuickRecordFromImItem(
        buildingId,
        imItem as Record<string, unknown>,
        brokerProfileMeta,
        userId
      );
    }
    try {
      await supabase.from("activity_events").insert({
        actor_id: userId,
        event_type: "im_restored",
        entity_type: "building",
        entity_id: isUuid(buildingId) ? buildingId : userId,
        metadata: {
          building_id: buildingId,
          im_id: imId,
          ...(imItem ? { im_item: imItem } : {}),
        },
      });
    } catch {
      // Non-blocking
    }
    try {
      revalidatePath(`/im-lite/${buildingId}`);
    } catch {
      // Ignore
    }
    return NextResponse.json({
      ok: true,
      action: "restore_im",
      buildingId,
      imId,
      persisted: true,
      ...(typeof restoredVersion === "number" ? { version: restoredVersion } : {}),
    });
  }

  if (action === "revoke_link") {
    const reason = typeof body?.reason === "string" ? body.reason : "개업공인중개사 회수";
    const res = await revokeShareLinkToken({
      buildingId,
      brokerId: userId,
      isAdmin,
      reason,
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status || 403 });
    }
    try {
      revalidatePath(`/dc/${buildingId}`);
      revalidatePath(`/im-lite/${buildingId}`);
    } catch {
      // Ignore
    }
    return NextResponse.json({ ok: true, action: "revoke_link", buildingId, persisted: true });
  }

  if (action === "restore_link") {
    const scopeOwner = isAdmin ? undefined : userId;
    const [existingDc, existingIm] = await Promise.all([
      getWorkspaceItemByAnyId(supabase, buildingId, "dealcard", scopeOwner).catch(() => null),
      getWorkspaceItemByAnyId(supabase, buildingId, "im", scopeOwner).catch(() => null),
    ]);
    if (existingDc?.publishedSnapshot || existingIm?.publishedSnapshot) {
      const gate = await assertPublishable({
        supabase,
        userId,
        kind: "dealcard",
        brokerMetaOverride: brokerProfileMeta,
      });
      if (!gate.ok) {
        return NextResponse.json(
          {
            ok: false,
            code: gate.code,
            error: gate.message,
            missingFields: gate.missingFields,
            missingLabels: gate.missingLabels,
          },
          { status: 422 }
        );
      }
    }

    const res = await restoreShareLinkToken({
      buildingId,
      brokerId: userId,
      isAdmin,
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status || 403 });
    }
    try {
      revalidatePath(`/dc/${buildingId}`);
      revalidatePath(`/im-lite/${buildingId}`);
    } catch {
      // Ignore
    }
    return NextResponse.json({ ok: true, action: "restore_link", buildingId, persisted: true });
  }

  if (action === "update_correction_notice") {
    const rawNotice = body?.message !== undefined ? body.message : body?.notice;
    if (rawNotice === undefined || (rawNotice !== null && typeof rawNotice !== "string")) {
      return NextResponse.json({ ok: false, error: "정정 공지 내용을 입력해 주세요." }, { status: 400 });
    }
    const trimmedMessage = typeof rawNotice === "string" ? rawNotice.trim() : "";
    const notice =
      rawNotice === null || trimmedMessage === ""
        ? null
        : { message: trimmedMessage, updatedAt: new Date().toISOString() };
    try {
      const stateRes = await updateWorkspaceItemState(supabase, {
        id: buildingId,
        userId,
        isAdmin,
        correctionNotice: notice,
      });
      try {
        await supabase.from("activity_events").insert({
          actor_id: userId,
          event_type: notice ? "correction_notice_published" : "correction_notice_cleared",
          entity_type: "building",
          entity_id: isUuid(buildingId) ? buildingId : userId,
          metadata: {
            building_id: buildingId,
            ...(notice ? { message: notice.message, updated_at: notice.updatedAt } : { cleared: true }),
          },
        });
      } catch {
        // Non-blocking pre-cutover compliance audit
      }
      try {
        revalidatePath(`/dc/${buildingId}`);
        revalidatePath(`/im-lite/${buildingId}`);
      } catch {
        // Ignore
      }
      return NextResponse.json({
        ok: true,
        id: stateRes.item?.id || buildingId,
        action: "update_correction_notice",
        buildingId,
        correctionNotice: notice,
        persisted: true,
        ...(typeof stateRes.item?.version === "number" ? { version: stateRes.item.version } : {}),
      });
    } catch (err) {
      return repoErrorResponse(err);
    }
  }

  if (action === "log_dealcard_delivery") {
    const channel =
      typeof body?.channel === "string" && body.channel.trim()
        ? body.channel.trim()
        : "kakao";
    const recipientNote =
      typeof body?.recipientNote === "string" ? body.recipientNote.trim().slice(0, 120) : "";
    const loggedAt = new Date().toISOString();
    const deliveryEntry = {
      loggedAt,
      channel,
      ...(recipientNote ? { recipientNote } : {}),
    };

    try {
      const existingWs = await getWorkspaceItemByAnyId(
        supabase,
        buildingId,
        "dealcard",
        isAdmin ? undefined : userId
      ).catch(() => null);
      if (existingWs && (isAdmin || existingWs.ownerId === userId)) {
        const existingLogs = Array.isArray(existingWs.draftPayload?.deliveryLogs)
          ? (existingWs.draftPayload.deliveryLogs as Array<Record<string, unknown>>)
          : [];
        const nextDraftPayload = {
          ...(existingWs.draftPayload || {}),
          deliveryLogs: [deliveryEntry, ...existingLogs].slice(0, 20),
        };
        const baseTable = supabase.from("workspace_items") as unknown as {
          update?: (values: Record<string, unknown>) => {
            eq?: (col: string, val: string) => PromiseLike<unknown> & {
              maybeSingle?: () => Promise<unknown>;
              single?: () => Promise<unknown>;
            };
          };
        };
        if (typeof baseTable?.update === "function") {
          const updQ = baseTable
            .update({
              draft_payload: nextDraftPayload,
              updated_at: loggedAt,
            })
            ?.eq?.("id", existingWs.id);
          if (updQ && typeof updQ.then === "function") {
            await updQ;
          } else if (typeof updQ?.maybeSingle === "function") {
            await updQ.maybeSingle();
          } else if (typeof updQ?.single === "function") {
            await updQ.single();
          }
        }
      }
    } catch {
      // Non-blocking on pre-cutover environments
    }

    try {
      await supabase.from("activity_events").insert({
        actor_id: userId,
        event_type: "dealcard_delivery_logged",
        entity_type: "building",
        entity_id: isUuid(buildingId) ? buildingId : userId,
        metadata: {
          building_id: buildingId,
          channel,
          ...(recipientNote ? { recipient_note: recipientNote } : {}),
          logged_at: loggedAt,
        },
      });
    } catch {
      // Non-blocking
    }

    return NextResponse.json({
      ok: true,
      action: "log_dealcard_delivery",
      buildingId,
      deliveryLog: deliveryEntry,
      persisted: true,
    });
  }

  return null;
}
