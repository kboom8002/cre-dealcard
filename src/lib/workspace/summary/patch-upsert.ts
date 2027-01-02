import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { isRealProductionRuntime } from "@/lib/env";
import { createModuleLogger } from "@/lib/logger";
import { assertPublishable } from "@/lib/legal/publish-gate";

const log = createModuleLogger("workspace-summary-upsert");
import { validateBlindPoints } from "@/lib/deal-card/blind-guard";
import { validateBlindPriceBand } from "@/lib/deal-card/price-band";
import { evaluateDealCardPublishContent } from "@/lib/deal-card/publish-content-gate";
import { readExtractedPrivateEntitiesFromRecord } from "@/lib/deal-card/private-entity-extractor";
import {
  computeCard4Hash,
  normalizeCard4PointCandidates,
  updateDealCard4,
  type Card4Data,
  type DealCardGenerationSource,
} from "@/lib/deal-card/card4-schema";
import { normalizeDealCardCopy } from "@/lib/deal-card/copy-limits";
import { projectPublicDealCardDisplay } from "@/lib/deal-card/readiness";
import { buildSanitizedDealCardPublicSnapshot } from "@/lib/deal-card/public-snapshot";
import {
  checkPublishRevisionConflict,
  verifyLinkedImAreaForPublish,
} from "@/lib/deal-card/area-band-reconcile";
import {
  getQuickImRecord,
  isUuid,
  markDealCardRestored,
  updateQuickImCard4,
} from "@/lib/im-lite/quick-generate-store";
import {
  getWorkspaceItemByAnyId,
  upsertWorkspaceItem,
  WorkspaceRepositoryError,
} from "@/lib/workspace/workspace-repository";
import {
  getUserMap,
  getWorkspaceMemoMemory,
  isWorkspaceMemoryEnabled,
  syncPairedMemoRowWithStatus,
} from "./types-and-helpers";
import type { PatchContext } from "./patch-lifecycle";
import { handlePatchWorkspaceImUpsert } from "./patch-upsert-im";

function normalizeDisclosurePolicyValue(policy?: Card4Data["disclosurePolicy"] | null) {
  const rec = (policy || {}) as Record<string, unknown>;
  return {
    regionLevel: policy?.regionLevel === "gu" ? "gu" : "dong",
    areaMode:
      policy?.areaMode === "band" || policy?.areaMode === "hidden"
        ? policy.areaMode
        : "exact",
    ...(typeof rec.hideAddressDetail === "boolean"
      ? { hideAddressDetail: rec.hideAddressDetail }
      : {}),
    ...(typeof rec.hideTenantNames === "boolean"
      ? { hideTenantNames: rec.hideTenantNames }
      : {}),
  };
}

function normalizeStringArray(arr?: readonly (string | null | undefined)[] | null): string[] {
  if (!Array.isArray(arr)) return [];
  return arr.map((v) => (typeof v === "string" ? v.trim() : ""));
}

function areCanonicalDraftStatesEqual(params: {
  existingWs: NonNullable<Awaited<ReturnType<typeof getWorkspaceItemByAnyId>>>;
  outCard4: Card4Data;
  incomingPrivateMemo: string | undefined;
  incomingPairedMemoId: string | undefined;
  incomingGenSource: DealCardGenerationSource | undefined;
  incomingManagementName: string | undefined;
  incomingInternalCode: string | undefined;
  incomingExactAddress: string | undefined;
  incomingPnu: string | undefined;
}): boolean {
  const { existingWs, outCard4 } = params;
  const draft = (existingWs.draftPayload || {}) as Record<string, unknown>;
  const prevCard4 = (draft.card4 || {}) as Partial<Card4Data>;

  const prevPolicy = normalizeDisclosurePolicyValue(prevCard4.disclosurePolicy);
  const nextPolicy = normalizeDisclosurePolicyValue(outCard4.disclosurePolicy);
  if (
    prevPolicy.regionLevel !== nextPolicy.regionLevel ||
    prevPolicy.areaMode !== nextPolicy.areaMode ||
    prevPolicy.hideAddressDetail !== nextPolicy.hideAddressDetail ||
    prevPolicy.hideTenantNames !== nextPolicy.hideTenantNames
  ) {
    return false;
  }

  if (
    (prevCard4.headline || "").trim() !== (outCard4.headline || "").trim() ||
    (prevCard4.region || "").trim() !== (outCard4.region || "").trim() ||
    (prevCard4.use || "").trim() !== (outCard4.use || "").trim() ||
    (prevCard4.posture || "income") !== (outCard4.posture || "income") ||
    (prevCard4.area || "").trim() !== (outCard4.area || "").trim() ||
    (prevCard4.gfaPyung ?? null) !== (outCard4.gfaPyung ?? null) ||
    (prevCard4.landAreaPyung ?? null) !== (outCard4.landAreaPyung ?? null) ||
    (prevCard4.areaBasis ?? null) !== (outCard4.areaBasis ?? null) ||
    (prevCard4.priceBand || "").trim() !== (outCard4.priceBand || "").trim() ||
    (prevCard4.dealNote || "").trim() !== (outCard4.dealNote || "").trim()
  ) {
    return false;
  }

  const prevPoints = normalizeStringArray(prevCard4.points);
  const nextPoints = normalizeStringArray(outCard4.points);
  if (JSON.stringify(prevPoints) !== JSON.stringify(nextPoints)) return false;

  const prevTones = Array.isArray(prevCard4.pointTones) ? prevCard4.pointTones : [];
  const nextTones = Array.isArray(outCard4.pointTones) ? outCard4.pointTones : [];
  if (JSON.stringify(prevTones) !== JSON.stringify(nextTones)) return false;

  const prevBriefs = normalizeStringArray(prevCard4.pointBriefs);
  const nextBriefs = normalizeStringArray(outCard4.pointBriefs);
  if (JSON.stringify(prevBriefs) !== JSON.stringify(nextBriefs)) return false;

  const prevMemo = typeof draft.memoText === "string" ? draft.memoText : "";
  const nextMemo =
    params.incomingPrivateMemo !== undefined ? params.incomingPrivateMemo : prevMemo;
  if (prevMemo !== nextMemo) return false;

  const prevPaired =
    (typeof draft.pairedMemoId === "string" && draft.pairedMemoId.trim()) ||
    (typeof prevCard4.pairedMemoId === "string" && prevCard4.pairedMemoId.trim()) ||
    "";
  const nextPaired =
    (typeof params.incomingPairedMemoId === "string" && params.incomingPairedMemoId.trim()) ||
    prevPaired;
  if (prevPaired !== nextPaired) return false;

  const prevMgmt = typeof draft.managementName === "string" ? draft.managementName.trim() : "";
  const nextMgmt =
    params.incomingManagementName !== undefined ? params.incomingManagementName : prevMgmt;
  if (prevMgmt !== nextMgmt) return false;

  const prevCode = typeof draft.internalCode === "string" ? draft.internalCode.trim() : "";
  const nextCode =
    params.incomingInternalCode !== undefined ? params.incomingInternalCode : prevCode;
  if (prevCode !== nextCode) return false;

  const prevExactAddr = typeof draft.exactAddress === "string" ? draft.exactAddress.trim() : "";
  const nextExactAddr =
    params.incomingExactAddress !== undefined ? params.incomingExactAddress : prevExactAddr;
  if (prevExactAddr !== nextExactAddr) return false;

  const prevPnu = typeof draft.pnu === "string" ? draft.pnu.trim() : "";
  const nextPnu = params.incomingPnu !== undefined ? params.incomingPnu : prevPnu;
  if (prevPnu !== nextPnu) return false;

  const prevGen =
    (typeof draft.generationSource === "string" ? draft.generationSource : undefined) ||
    prevCard4.generationSource ||
    "";
  const nextGen = params.incomingGenSource ?? prevGen;
  if (prevGen !== nextGen) return false;

  return true;
}

function hasPublicDisplayDiff(
  nextCard4: Card4Data,
  publishedCard4: Partial<Card4Data> | null | undefined,
): boolean {
  if (!publishedCard4) return true;
  const nextPub = projectPublicDealCardDisplay(nextCard4);
  const prevPub = projectPublicDealCardDisplay(publishedCard4);
  if (
    nextPub.headline !== prevPub.headline ||
    nextPub.region !== prevPub.region ||
    nextPub.use !== prevPub.use ||
    nextPub.area !== prevPub.area ||
    nextPub.priceBand !== prevPub.priceBand ||
    JSON.stringify(nextPub.points) !== JSON.stringify(prevPub.points)
  ) {
    return true;
  }
  if ((nextCard4.posture || "income") !== (publishedCard4.posture || "income")) {
    return true;
  }
  const prevPolicy = normalizeDisclosurePolicyValue(publishedCard4.disclosurePolicy);
  const nextPolicy = normalizeDisclosurePolicyValue(nextCard4.disclosurePolicy);
  if (
    prevPolicy.regionLevel !== nextPolicy.regionLevel ||
    prevPolicy.areaMode !== nextPolicy.areaMode
  ) {
    return true;
  }
  const prevTones = Array.isArray(publishedCard4.pointTones) ? publishedCard4.pointTones : [];
  const nextTones = Array.isArray(nextCard4.pointTones) ? nextCard4.pointTones : [];
  if (JSON.stringify(prevTones) !== JSON.stringify(nextTones)) return true;

  const prevBriefs = normalizeStringArray(publishedCard4.pointBriefs);
  const nextBriefs = normalizeStringArray(nextCard4.pointBriefs);
  if (JSON.stringify(prevBriefs) !== JSON.stringify(nextBriefs)) return true;

  if ((nextCard4.dealNote || "").trim() !== (publishedCard4.dealNote || "").trim()) return true;

  return false;
}

const strictDbMode = () =>
  isRealProductionRuntime() || process.env.REQUIRE_WORKSPACE_ITEMS_TABLE === "1";

function repoErrorResponse(err: unknown) {
  if (err instanceof WorkspaceRepositoryError) {
    return NextResponse.json(
      {
        ok: false,
        error: err.message,
        code: err.code,
        ...(err.status === 409 ? { conflict: true } : {}),
        ...(typeof err.currentVersion === "number" ? { currentVersion: err.currentVersion } : {}),
      },
      { status: err.status }
    );
  }
  return NextResponse.json(
    { ok: false, error: err instanceof Error ? err.message : "요청 처리에 실패했습니다." },
    { status: 500 }
  );
}

export async function handlePatchWorkspaceUpsert(
  ctx: PatchContext & { buildingId: string; uuidOwnerVerified: boolean }
): Promise<NextResponse> {
  if (ctx.action === "upsert_im" || ctx.action === "publish_im") {
    return handlePatchWorkspaceImUpsert(ctx);
  }
  const { supabase, userId, role, body, brokerProfileMeta, buildingId } = ctx;
  const isAdmin = role === "admin";
  const allowMemStore = isWorkspaceMemoryEnabled();

  // DealCard upsert branch
  const card4 = body?.card4 as Card4Data | undefined;
  if (!card4) {
    return NextResponse.json({ error: "buildingId and card4 are required" }, { status: 400 });
  }

  const incomingPrivateMemo = typeof body?.memoText === "string" ? body.memoText : undefined;
  const incomingExtractedEntities = readExtractedPrivateEntitiesFromRecord(
    (body as Record<string, unknown>)?.extractedPrivateEntities
  );
  const incomingPairedMemoId =
    (typeof body?.pairedMemoId === "string" && body.pairedMemoId.trim()) ||
    card4.pairedMemoId ||
    undefined;
  const incomingGenSource: DealCardGenerationSource | undefined =
    body?.generationSource === "ai_memo" || body?.generationSource === "manual"
      ? body.generationSource
      : card4.generationSource;

  const isExplicitPublish = body?.status === "sent" || body?.status === "published";
  if ((card4.priceBand && card4.priceBand.trim().length > 0) || isExplicitPublish) {
    const bandCheck = validateBlindPriceBand(card4.priceBand);
    if (!bandCheck.valid) {
      log.warn("[workspace/summary] dealcard 422 rejected", {
        code: "BLIND_PRICE_BAND_INVALID",
        isExplicitPublish,
        violationCount: 1,
        violationKinds: ["price_band"],
      });
      return NextResponse.json(
        {
          ok: false,
          code: "BLIND_PRICE_BAND_INVALID",
          error: bandCheck.reason || "블라인드 가격 구간 형식을 확인해 주세요.",
        },
        { status: 422 }
      );
    }
  }

  const blindCheck = validateBlindPoints(
    [
      ...(Array.isArray(card4.points) ? card4.points : []),
      card4.region || "",
      card4.use || "",
      card4.headline || "",
      card4.area || "",
      card4.dealNote || "",
    ],
    { region: card4.region, assetType: card4.use }
  );
  if (!blindCheck.isValid) {
    log.warn("[workspace/summary] dealcard 422 rejected", {
      code: "BLIND_POINTS_INVALID",
      isExplicitPublish,
      violationCount: blindCheck.violations.length,
      violationKinds: Array.from(new Set(blindCheck.violations.map((v) => v.severity || "error"))),
    });
    return NextResponse.json(
      {
        ok: false,
        error:
          blindCheck.violations[0]?.reason ||
          "건물 위치가 드러날 수 있는 표현이 포함되어 있습니다.",
        violations: blindCheck.violations,
      },
      { status: 422 }
    );
  }

  const normalizedCard4 = normalizeDealCardCopy(card4, { fillHeadline: true });
  const normalizedPointCandidates =
    card4.pointCandidates !== undefined
      ? normalizeCard4PointCandidates(card4.pointCandidates)
      : undefined;
  const { pointCandidates: _rawCandidates, ...restNormalizedCard4 } = normalizedCard4;
  void _rawCandidates;
  const projectedForHash = projectPublicDealCardDisplay({
    ...restNormalizedCard4,
    ...(card4.disclosurePolicy ? { disclosurePolicy: card4.disclosurePolicy } : {}),
  });
  const incomingSigHash = computeCard4Hash({
    ...normalizedCard4,
    ...(card4.disclosurePolicy ? { disclosurePolicy: card4.disclosurePolicy } : {}),
    publicArea: projectedForHash.area,
    publicRegion: projectedForHash.region,
  });
  let outCard4: Card4Data = {
    ...restNormalizedCard4,
    ...(normalizedPointCandidates && normalizedPointCandidates.length > 0
      ? { pointCandidates: normalizedPointCandidates }
      : {}),
    ...(card4.pointTones ? { pointTones: card4.pointTones } : {}),
    ...(card4.pointBriefs ? { pointBriefs: card4.pointBriefs } : {}),
    ...(card4.dealNote?.trim() ? { dealNote: card4.dealNote.trim() } : {}),
    ...(card4.dealNoteCode?.trim() ? { dealNoteCode: card4.dealNoteCode.trim() } : {}),
    ...(card4.disclosurePolicy ? { disclosurePolicy: card4.disclosurePolicy } : {}),
    ...(card4.areaBasis ? { areaBasis: card4.areaBasis } : {}),
    ...(incomingPairedMemoId ? { pairedMemoId: incomingPairedMemoId } : {}),
    ...(incomingGenSource ? { generationSource: incomingGenSource } : {}),
    card4_version: (card4.card4_version || 1) + 1,
    card4_hash: incomingSigHash,
  };

  if (isExplicitPublish) {
    const contentGate = evaluateDealCardPublishContent(outCard4, {
      memoText: incomingPrivateMemo,
      extractedPrivateEntities: incomingExtractedEntities,
    });
    if (!contentGate.ok) {
      log.warn("[workspace/summary] dealcard 422 rejected", {
        code: contentGate.code,
        isExplicitPublish,
        violationCount: contentGate.violations?.length ?? 1,
        violationKinds: ["publish_content_gate"],
      });
      return NextResponse.json(
        {
          ok: false,
          code: contentGate.code,
          error: contentGate.error,
          ...(contentGate.violations ? { violations: contentGate.violations } : {}),
        },
        { status: 422 }
      );
    }
    const gate = await assertPublishable({
      supabase,
      userId,
      kind: "dealcard",
      brokerMetaOverride: brokerProfileMeta,
    });
    if (!gate.ok) {
      log.warn("[workspace/summary] dealcard 422 rejected", {
        code: gate.code,
        isExplicitPublish,
        violationCount: gate.missingFields?.length ?? 1,
        violationKinds: gate.missingFields ?? ["statutory_gate"],
      });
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

  const incomingManagementName =
    typeof body?.managementName === "string" ? body.managementName.trim() : undefined;
  const incomingInternalCode =
    typeof body?.internalCode === "string" ? body.internalCode.trim() : undefined;
  const incomingExactAddress =
    typeof body?.exactAddress === "string" ? body.exactAddress.trim() : undefined;
  const incomingPnu =
    typeof body?.pnu === "string" ? body.pnu.trim() : undefined;

  // Fetch existing workspace item & enforce expectedVersion / DB-wide idempotent no-op BEFORE any writes!
  const existingWs = await getWorkspaceItemByAnyId(
    supabase,
    buildingId,
    "dealcard",
    isAdmin ? undefined : userId
  ).catch(() => null);

  const effectiveExpectedVersion =
    body?.strictVersionCheck !== false &&
    typeof body?.expectedVersion === "number" &&
    body.expectedVersion > 0
      ? body.expectedVersion
      : undefined;

  if (
    effectiveExpectedVersion !== undefined &&
    existingWs &&
    effectiveExpectedVersion !== existingWs.version
  ) {
    return NextResponse.json(
      {
        ok: false,
        code: "VERSION_CONFLICT",
        error: "다른 화면에서 먼저 수정되었습니다. 새로고침 후 다시 시도해 주세요.",
        conflict: true,
        currentVersion: existingWs.version,
      },
      { status: 409 }
    );
  }

  if (isExplicitPublish && existingWs) {
    const serverDraftCard4 = (
      (existingWs.draftPayload as Record<string, unknown> | null)?.card4 ??
      (existingWs.publishedSnapshot as Record<string, unknown> | null)?.card4
    ) as Partial<Card4Data> | undefined;
    const revCheck = checkPublishRevisionConflict({
      expectedVersion: body?.expectedVersion,
      expectedCard4Hash: body?.expectedCard4Hash ?? body?.card4Hash,
      currentVersion: existingWs.version,
      currentCard4: serverDraftCard4 ?? null,
      currentDocHash: existingWs.docHash,
    });
    if (revCheck.conflict) {
      return NextResponse.json(
        {
          ok: false,
          code: "VERSION_CONFLICT",
          error:
            revCheck.reason ||
            "다른 화면에서 먼저 수정되어 이전 판을 발행할 수 없습니다. 최신 판을 다시 확인해 주세요.",
          conflict: true,
          ...(typeof revCheck.currentVersion === "number"
            ? { currentVersion: revCheck.currentVersion }
            : {}),
        },
        { status: 409 }
      );
    }
  }

  if (isExplicitPublish) {
    const areaGate = await verifyLinkedImAreaForPublish({
      supabase,
      userId,
      isAdmin,
      buildingId,
      card4: outCard4,
      wsItem: existingWs,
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
  }

  const isDuplicateAction = ctx.action === "duplicate" || body?.isDuplicate === true;
  if (
    existingWs &&
    !isExplicitPublish &&
    !isDuplicateAction &&
    areCanonicalDraftStatesEqual({
      existingWs,
      outCard4,
      incomingPrivateMemo,
      incomingPairedMemoId,
      incomingGenSource,
      incomingManagementName,
      incomingInternalCode,
      incomingExactAddress,
      incomingPnu,
    })
  ) {
    const existingDraft = (existingWs.draftPayload || {}) as Record<string, unknown>;
    const existingCard4 = (existingDraft.card4 || outCard4) as Card4Data;
    const existingPairedMemoId =
      (typeof existingDraft.pairedMemoId === "string" && existingDraft.pairedMemoId.trim()) ||
      existingCard4.pairedMemoId ||
      incomingPairedMemoId;
    const existingGenSource =
      (existingDraft.generationSource === "ai_memo" || existingDraft.generationSource === "manual"
        ? existingDraft.generationSource
        : existingCard4.generationSource) || incomingGenSource;
    return NextResponse.json({
      ok: true,
      id: existingWs.id,
      legacyId: isUuid(buildingId) ? existingWs.legacyId ?? null : buildingId,
      buildingId,
      persisted: true,
      deduplicated: true,
      card4: existingCard4,
      pairedMemoId: existingPairedMemoId,
      generationSource: existingGenSource,
      ...(typeof existingDraft.exactAddress === "string" && existingDraft.exactAddress.trim()
        ? { exactAddress: existingDraft.exactAddress.trim() }
        : {}),
      ...(typeof existingDraft.pnu === "string" && existingDraft.pnu.trim()
        ? { pnu: existingDraft.pnu.trim() }
        : {}),
      version: existingWs.version,
      updatedAt: existingWs.updatedAt,
      updated_at: existingWs.updatedAt,
      hasUnpublishedEdits: Boolean(existingDraft.hasUnpublishedEdits),
      hash: existingWs.docHash || existingCard4.card4_hash || incomingSigHash,
    });
  }

  if (allowMemStore) markDealCardRestored(buildingId);

  const memoMem = getWorkspaceMemoMemory();
  const memUnconverted = getUserMap(memoMem.unconvertedByUser, userId);
  const memConvertedMap = getUserMap(memoMem.convertedMemoToBuildingByUser, userId);
  const memPairingByBuilding = getUserMap(memoMem.pairingByUserBuilding, userId);

  const memRecentUpserts = getUserMap(memoMem.recentUpsertByUserBuilding, userId);
  const upsertSignature = JSON.stringify({
    h: incomingSigHash,
    c: normalizedPointCandidates ?? card4.pointCandidates ?? null,
    t: card4.pointTones ?? null,
    b: card4.pointBriefs ?? null,
    m: incomingPrivateMemo ?? "",
    p: incomingPairedMemoId ?? "",
    g: incomingGenSource ?? "",
    mg: incomingManagementName ?? "",
    ic: incomingInternalCode ?? "",
    ea: incomingExactAddress ?? "",
    pnu: incomingPnu ?? "",
    s: body?.status ?? "",
  });
  const recentUpsert = allowMemStore ? memRecentUpserts.get(buildingId) : undefined;
  if (
    recentUpsert &&
    recentUpsert.signature === upsertSignature &&
    Date.now() - recentUpsert.atMs < 5000
  ) {
    return NextResponse.json({
      ok: true,
      buildingId,
      persisted: true,
      deduplicated: true,
      card4: recentUpsert.card4,
      pairedMemoId: incomingPairedMemoId ?? recentUpsert.pairedMemoId,
      generationSource: incomingGenSource,
      version: recentUpsert.version,
      updatedAt: existingWs?.updatedAt,
      hasUnpublishedEdits: Boolean(existingWs?.draftPayload?.hasUnpublishedEdits),
      hash: recentUpsert.hash ?? incomingSigHash,
    });
  }

  let syncedPairedMemoId = incomingPairedMemoId;
  if (incomingPrivateMemo !== undefined || incomingPairedMemoId) {
    const alreadyConvertedBeforeSync = Boolean(
      allowMemStore && incomingPairedMemoId && memConvertedMap.get(incomingPairedMemoId) === buildingId
    );
    const syncRes = await syncPairedMemoRowWithStatus(supabase, {
      userId,
      buildingId,
      memoText: incomingPrivateMemo,
      pairedMemoId: incomingPairedMemoId,
    });
    syncedPairedMemoId = syncRes.memoId;
    if (syncedPairedMemoId) {
      const alreadyConvertedSynced =
        syncRes.alreadyConvertedToTarget ||
        alreadyConvertedBeforeSync ||
        (allowMemStore && memConvertedMap.get(syncedPairedMemoId) === buildingId);
      if (allowMemStore) {
        memUnconverted.delete(syncedPairedMemoId);
        memConvertedMap.set(syncedPairedMemoId, buildingId);
      }
      if (!alreadyConvertedSynced) {
        try {
          await supabase.from("activity_events").insert({
            actor_id: userId,
            event_type: "unconverted_memo_converted",
            entity_type: "memo",
            entity_id: isUuid(syncedPairedMemoId) ? syncedPairedMemoId : userId,
            metadata: { memo_id: syncedPairedMemoId, building_id: buildingId },
          });
        } catch {
          // Non-blocking
        }
      }
    }
    if (allowMemStore) {
      const prevPair = memPairingByBuilding.get(buildingId);
      memPairingByBuilding.set(buildingId, {
        memoText: incomingPrivateMemo ?? prevPair?.memoText ?? "",
        pairedMemoId: syncedPairedMemoId || prevPair?.pairedMemoId,
        generationSource: incomingGenSource || prevPair?.generationSource,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  const existingPointCandidates =
    normalizedPointCandidates === undefined
      ? normalizeCard4PointCandidates(
          (existingWs?.draftPayload?.card4 as Partial<Card4Data> | undefined)?.pointCandidates
        )
      : undefined;
  const resolvedPointCandidates = normalizedPointCandidates ?? existingPointCandidates;
  const nextVersion = Math.max(existingWs?.version ?? 0, card4.card4_version ?? 1) + 1;
  outCard4 = {
    ...restNormalizedCard4,
    ...(resolvedPointCandidates && resolvedPointCandidates.length > 0
      ? { pointCandidates: resolvedPointCandidates }
      : {}),
    ...(card4.pointTones ? { pointTones: card4.pointTones } : {}),
    ...(card4.pointBriefs ? { pointBriefs: card4.pointBriefs } : {}),
    ...(card4.dealNote?.trim() ? { dealNote: card4.dealNote.trim() } : {}),
    ...(card4.dealNoteCode?.trim() ? { dealNoteCode: card4.dealNoteCode.trim() } : {}),
    ...(card4.disclosurePolicy ? { disclosurePolicy: card4.disclosurePolicy } : {}),
    ...(card4.areaBasis ? { areaBasis: card4.areaBasis } : {}),
    ...(syncedPairedMemoId ? { pairedMemoId: syncedPairedMemoId } : {}),
    ...(incomingGenSource ? { generationSource: incomingGenSource } : {}),
    card4_version: nextVersion,
    card4_hash: incomingSigHash,
  };
  let version = nextVersion;
  let hash = incomingSigHash;

  const preservePublishedState = Boolean(
    existingWs &&
      (existingWs.status === "sent" || existingWs.status === "published") &&
      !isExplicitPublish
  );

  // WP-7.6 P1-3: skip mutating legacy document_objects/building_signal_cards/building_ssot_lite
  // on background draft autosaves of an already-published DealCard so live /dc/[id] and OG
  // routes keep serving the published version until explicit publish/resync.
  if (isUuid(buildingId) && !preservePublishedState && ctx.buildingExistsInSsot !== false) {
    const result = await updateDealCard4(supabase, buildingId, {
      card4: {
        headline: card4.headline,
        posture: card4.posture,
        region: card4.region,
        use: card4.use,
        area: card4.area,
        gfaPyung: card4.gfaPyung,
        landAreaPyung: card4.landAreaPyung,
        ...(card4.disclosurePolicy ? { disclosurePolicy: card4.disclosurePolicy } : {}),
        ...(card4.areaBasis ? { areaBasis: card4.areaBasis } : {}),
        priceBand: card4.priceBand,
        points: card4.points,
        ...(normalizedPointCandidates !== undefined ? { pointCandidates: normalizedPointCandidates } : {}),
        ...(card4.pointTones ? { pointTones: card4.pointTones } : {}),
        ...(card4.pointBriefs ? { pointBriefs: card4.pointBriefs } : {}),
        provenance: card4.provenance,
        ...(syncedPairedMemoId ? { pairedMemoId: syncedPairedMemoId } : {}),
        ...(incomingGenSource ? { generationSource: incomingGenSource } : {}),
      },
      userId,
      ...(typeof body?.expectedVersion === "number" ? { expectedVersion: body.expectedVersion } : {}),
    });
    if (!result.success) {
      return NextResponse.json(
        { error: result.error, conflict: result.conflict, currentVersion: result.currentVersion },
        { status: result.conflict ? 409 : 500 }
      );
    }
    if (incomingPrivateMemo !== undefined || incomingGenSource === "ai_memo") {
      try {
        const bldUpdates: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (incomingPrivateMemo !== undefined) bldUpdates.raw_input = incomingPrivateMemo;
        if (incomingGenSource === "ai_memo") bldUpdates.input_type = "broker_memo";
        await supabase.from("building_ssot_lite").update(bldUpdates).eq("id", buildingId);
      } catch {
        // Non-blocking
      }
    }
    if (isExplicitPublish) {
      const pubIso = new Date().toISOString();
      await Promise.allSettled([
        supabase
          .from("document_objects")
          .update({ status: "published", visibility: "public_blind", updated_at: pubIso })
          .eq("building_id", buildingId)
          .eq("document_type", "blind_teaser"),
        supabase
          .from("building_signal_cards")
          .update({ status: "shared_external", visibility: "public_blind", updated_at: pubIso })
          .eq("building_id", buildingId),
      ]);
    }
    version = Math.max(nextVersion, result.version ?? 0);
    hash = result.hash ?? hash;
    if (result.card4) {
      const preservedCandidates = result.card4.pointCandidates ?? resolvedPointCandidates;
      outCard4 = {
        ...result.card4,
        ...(preservedCandidates && preservedCandidates.length > 0
          ? { pointCandidates: preservedCandidates }
          : {}),
        ...(card4.pointTones ? { pointTones: card4.pointTones } : {}),
        ...(card4.pointBriefs ? { pointBriefs: card4.pointBriefs } : {}),
        ...(card4.disclosurePolicy ? { disclosurePolicy: card4.disclosurePolicy } : {}),
        ...(card4.areaBasis ? { areaBasis: card4.areaBasis } : {}),
        ...(syncedPairedMemoId ? { pairedMemoId: syncedPairedMemoId } : {}),
        ...(incomingGenSource ? { generationSource: incomingGenSource } : {}),
        card4_version: version,
      };
    } else {
      outCard4 = {
        ...outCard4,
        card4_version: version,
      };
    }
  }

  let canonicalId = isUuid(buildingId) ? buildingId : "";
  let savedUpdatedAt: string | undefined = existingWs?.updatedAt;
  let nextHasUnpublishedEdits = false;
  let wsStatus: "draft" | "sent" | "published" = isExplicitPublish
    ? body?.status === "published"
      ? "published"
      : "sent"
    : "draft";
  try {
    if (preservePublishedState && existingWs) {
      wsStatus = existingWs.status === "published" ? "published" : "sent";
    }
    const existingDraftPayload =
      existingWs?.draftPayload && typeof existingWs.draftPayload === "object"
        ? { ...existingWs.draftPayload }
        : {};
    if (!preservePublishedState && "hasUnpublishedEdits" in existingDraftPayload) {
      delete existingDraftPayload.hasUnpublishedEdits;
    }
    const publishedCard4 =
      (existingWs?.publishedSnapshot as { card4?: Partial<Card4Data> } | null | undefined)?.card4;
    nextHasUnpublishedEdits = preservePublishedState
      ? publishedCard4
        ? hasPublicDisplayDiff(outCard4, publishedCard4)
        : Boolean(existingDraftPayload.hasUnpublishedEdits ?? true)
      : false;
    const draftPayload = {
      ...existingDraftPayload,
      card4: {
        ...outCard4,
        ...(card4.disclosurePolicy ? { disclosurePolicy: card4.disclosurePolicy } : {}),
        ...(card4.areaBasis ? { areaBasis: card4.areaBasis } : {}),
      },
      ...(incomingPrivateMemo !== undefined ? { memoText: incomingPrivateMemo } : {}),
      ...(incomingExtractedEntities ? { extractedPrivateEntities: incomingExtractedEntities } : {}),
      ...(syncedPairedMemoId ? { pairedMemoId: syncedPairedMemoId } : {}),
      ...(incomingGenSource ? { generationSource: incomingGenSource } : {}),
      ...(incomingManagementName !== undefined ? { managementName: incomingManagementName } : {}),
      ...(incomingInternalCode !== undefined ? { internalCode: incomingInternalCode } : {}),
      ...(incomingExactAddress !== undefined ? { exactAddress: incomingExactAddress } : {}),
      ...(incomingPnu !== undefined ? { pnu: incomingPnu } : {}),
      brokerProfile: brokerProfileMeta || existingDraftPayload.brokerProfile || null,
      ...(preservePublishedState ? { hasUnpublishedEdits: nextHasUnpublishedEdits } : {}),
    };
    const verifiedSsotBuildingId =
      isUuid(buildingId) && ctx.buildingExistsInSsot !== false ? buildingId : null;
    const sanitizedSnapshot = isExplicitPublish
      ? buildSanitizedDealCardPublicSnapshot({
          card4: outCard4 as unknown as Record<string, unknown>,
          brokerProfile: brokerProfileMeta || null,
        })
      : undefined;
    const wsRes = await upsertWorkspaceItem(supabase, {
      id: existingWs?.id || (verifiedSsotBuildingId ? buildingId : undefined),
      legacyId: verifiedSsotBuildingId ? null : existingWs?.legacyId || buildingId,
      buildingId: verifiedSsotBuildingId,
      ownerId: userId,
      isAdmin,
      kind: "dealcard",
      status: wsStatus,
      title: `${outCard4.region} ${outCard4.use}`.trim(),
      address: outCard4.region,
      priceBand: outCard4.priceBand,
      draftPayload,
      ...(isExplicitPublish && sanitizedSnapshot
        ? { publishedSnapshot: sanitizedSnapshot }
        : preservePublishedState && existingWs
        ? { publishedSnapshot: existingWs.publishedSnapshot }
        : {}),
      docHash: hash,
      version,
      ...(effectiveExpectedVersion !== undefined
        ? { expectedVersion: effectiveExpectedVersion }
        : {}),
    });
    canonicalId = wsRes.item?.id || canonicalId || buildingId;
    if (wsRes.item?.updatedAt) {
      savedUpdatedAt = wsRes.item.updatedAt;
    }
  } catch (err) {
    return repoErrorResponse(err);
  }

  if (allowMemStore && !preservePublishedState) {
    updateQuickImCard4(buildingId, outCard4, { ownerId: userId, brokerProfile: brokerProfileMeta });
  }

  const savedPair = memPairingByBuilding.get(buildingId);
  const hasPrivateMemo =
    incomingPrivateMemo !== undefined
      ? Boolean(incomingPrivateMemo)
      : Boolean(savedPair?.memoText);
  try {
    const evRes = await supabase.from("activity_events").insert({
      actor_id: userId,
      event_type: "dealcard_upserted",
      entity_type: "building",
      entity_id: isUuid(buildingId) ? buildingId : userId,
      metadata: {
        building_id: buildingId,
        ...(canonicalId ? { canonical_id: canonicalId } : {}),
        ...(!isUuid(buildingId)
          ? { legacy_id: buildingId }
          : existingWs?.legacyId
            ? { legacy_id: existingWs.legacyId }
            : {}),
        status: isExplicitPublish ? wsStatus : "draft",
        ...(preservePublishedState ? { has_unpublished_edits: nextHasUnpublishedEdits } : {}),
        card4: outCard4,
        broker_profile: brokerProfileMeta,
        has_private_memo: hasPrivateMemo,
        ...(syncedPairedMemoId ? { paired_memo_id: syncedPairedMemoId } : {}),
        ...(incomingGenSource ? { generation_source: incomingGenSource } : {}),
      },
    });
    if (evRes?.error && strictDbMode()) {
      return NextResponse.json({ ok: false, error: evRes.error.message }, { status: 500 });
    }
  } catch {
    if (strictDbMode()) {
      return NextResponse.json({ ok: false, error: "저장 이력 기록에 실패했습니다." }, { status: 500 });
    }
  }

  if (allowMemStore) {
    memRecentUpserts.set(buildingId, {
      signature: upsertSignature,
      atMs: Date.now(),
      card4: outCard4,
      version,
      hash,
      pairedMemoId: syncedPairedMemoId,
    });
  }
  if (isExplicitPublish) {
    try {
      revalidatePath(`/dc/${buildingId}`);
      if (canonicalId && canonicalId !== buildingId) {
        revalidatePath(`/dc/${canonicalId}`);
      }
    } catch {
      // Ignore
    }
  }

  return NextResponse.json({
    ok: true,
    id: canonicalId,
    legacyId: isUuid(buildingId) ? null : buildingId,
    buildingId,
    persisted: true,
    card4: outCard4,
    pairedMemoId: syncedPairedMemoId,
    generationSource: incomingGenSource,
    ...(incomingExactAddress !== undefined
      ? { exactAddress: incomingExactAddress }
      : typeof existingWs?.draftPayload?.exactAddress === "string" && existingWs.draftPayload.exactAddress.trim()
      ? { exactAddress: String(existingWs.draftPayload.exactAddress).trim() }
      : {}),
    ...(incomingPnu !== undefined
      ? { pnu: incomingPnu }
      : typeof existingWs?.draftPayload?.pnu === "string" && existingWs.draftPayload.pnu.trim()
      ? { pnu: String(existingWs.draftPayload.pnu).trim() }
      : {}),
    version,
    ...(savedUpdatedAt ? { updatedAt: savedUpdatedAt } : {}),
    ...(preservePublishedState ? { hasUnpublishedEdits: nextHasUnpublishedEdits } : {}),
    hash,
  });
}
