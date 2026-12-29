import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { m2ToPyeong, pyeongToM2 } from "@/domain/building/im-core/facts/area";
import {
  brokerExtrasFormToInput,
  parseBrokerExtras,
} from "@/domain/building/mobile-im/broker-extras";
import {
  isNonLeasableLeaseRow,
  resolveLeaseOccupancy,
} from "@/domain/building/mobile-im/lease-vacancy";
import {
  resolveEffectiveRentRollStatus,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import { isRealProductionRuntime } from "@/lib/env";
import { stripHeavyBase64ForDb } from "@/lib/supabase/jsonb-diet";
import { assertPublishable } from "@/lib/legal/publish-gate";
import { formatPriceRange } from "@/lib/deal-card/price-band";
import {
  isRealUploadedPhotoUrl,
  isUuid,
  resolveKnownTestAssetUrl,
  synthesizeQuickRecordFromImItem,
} from "@/lib/im-lite/quick-generate-store";
import {
  formatCanonicalHighlightKeyPoints,
  resolveCanonicalAxiosHighlights,
} from "@/lib/im-lite/axios-highlights-normalizer";
import {
  getWorkspaceItemByAnyId,
  upsertWorkspaceItem,
  WorkspaceRepositoryError,
} from "@/lib/workspace/workspace-repository";
import { cleanBrokerField, isWorkspaceMemoryEnabled } from "./types-and-helpers";
import type { PatchContext } from "./patch-lifecycle";

const IM_PRIVATE_INTERNAL_KEYS = new Set([
  "privateMemo",
  "private_memo",
  "privateBrokerMemo",
  "private_broker_memo",
  "memoText",
  "memo_text",
  "rawMemo",
  "pairedMemoId",
  "internalNotes",
  "internal_memo",
  "internalMemo",
  "ownerPhone",
  "sellerPhone",
  "ownerEmail",
  "sellerEmail",
]);

function stripPrivateImFields(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripPrivateImFields(item, depth + 1));
  }
  const src = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (IM_PRIVATE_INTERNAL_KEYS.has(k)) continue;
    out[k] = stripPrivateImFields(v, depth + 1);
  }
  return out;
}

/** 공개 IM 스냅샷에서 중개인 내부 메모·매도인 비공개 연락처(PII)만 제거하고 물건 제원·렌트롤·수익률은 보존 */
export function buildSanitizedImPublicSnapshot<T extends Record<string, unknown>>(
  payload: T
): Record<string, unknown> {
  return stripPrivateImFields(payload, 0) as Record<string, unknown>;
}

function extractExplicitNoiManwon(src?: Record<string, any> | null): number | null {
  if (!src || typeof src !== "object") return null;
  const rawManwon = src.noiManwon ?? src.noi_manwon;
  if (rawManwon !== undefined && rawManwon !== null && rawManwon !== "") {
    const n = Number(rawManwon);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const rawKrw = src.noiKrw ?? src.noi_krw ?? src.financials?.noiBaseKrw;
  if (rawKrw !== undefined && rawKrw !== null && rawKrw !== "") {
    const k = Number(rawKrw);
    if (Number.isFinite(k) && k > 0) return Math.round((k / 10_000) * 100) / 100;
  }
  return null;
}

/** NOI 기반 자본환원율(Cap Rate %, 명시적 NOI 우선 / 미지정 시 표준 OPEX 5% 차감 — extractValuationFacts SSoT 정합) */
export function computeNoiCapRatePct(
  monthlyRentManwon: number,
  askingPriceManwon: number,
  opexRate = 0.05,
  explicitNoiManwon?: number | null
): number {
  if (!(askingPriceManwon > 0)) return 0;
  if (
    explicitNoiManwon !== undefined &&
    explicitNoiManwon !== null &&
    Number.isFinite(explicitNoiManwon) &&
    explicitNoiManwon > 0
  ) {
    return Math.round(((explicitNoiManwon / askingPriceManwon) * 100) * 100) / 100;
  }
  if (!(monthlyRentManwon > 0)) return 0;
  const annualRentKrw = monthlyRentManwon * 10_000 * 12;
  const annualOpexKrw = Math.round(annualRentKrw * Math.max(0, opexRate));
  const annualNoiKrw = Math.max(0, annualRentKrw - annualOpexKrw);
  const askingPriceKrw = askingPriceManwon * 10_000;
  if (!(annualNoiKrw > 0) || !(askingPriceKrw > 0)) return 0;
  return Math.round(((annualNoiKrw / askingPriceKrw) * 100) * 100) / 100;
}

/** V04 임대수익률(%): 연간 임대료 ÷ (매매가 − 보증금) — extractValuationFacts 실투자금 분모와 동일 */
export function computeGrossYieldPct(
  monthlyRentManwon: number,
  askingPriceManwon: number,
  depositTotalManwon = 0
): number {
  if (!(askingPriceManwon > 0) || !(monthlyRentManwon > 0)) return 0;
  const effectiveInvestmentManwon =
    depositTotalManwon > 0 && askingPriceManwon > depositTotalManwon
      ? askingPriceManwon - depositTotalManwon
      : askingPriceManwon;
  if (!(effectiveInvestmentManwon > 0)) return 0;
  return Math.round((((monthlyRentManwon * 12) / effectiveInvestmentManwon) * 100) * 100) / 100;
}

function toLeaseVacancyCandidate(r: Record<string, any>): Record<string, any> {
  const effectiveStatus = resolveEffectiveRentRollStatus(r);
  const explicitState =
    r.lease_state ??
    r.leaseState ??
    (effectiveStatus === "vacant"
      ? "공실"
      : effectiveStatus === "owner"
      ? "자가사용"
      : effectiveStatus === "merged_contract"
      ? "통합계약"
      : effectiveStatus === "jeonse"
      ? "전세"
      : effectiveStatus === "free"
      ? "무상임대"
      : effectiveStatus === "unconfirmed"
      ? "미확인"
      : effectiveStatus === "occupied"
      ? "임대중"
      : undefined);
  const rawEnd = String(r.lease_end ?? r.contract_end ?? r.leaseExpiry ?? r.lease_expiry ?? "").trim();
  const cleanEnd = rawEnd && rawEnd !== "-" ? rawEnd : undefined;
  const rawStart = String(r.lease_start ?? r.first_contract_date ?? r.firstContractDate ?? "").trim();
  const cleanStart = rawStart && rawStart !== "-" ? rawStart : undefined;
  const contractGroup = String(r.contract_group ?? r.contractGroup ?? "").trim();
  return {
    ...r,
    ...(explicitState ? { lease_state: explicitState } : {}),
    rent_manwon: r.rent_manwon ?? r.monthly_rent_manwon ?? r.monthlyRentManwon ?? r.rent ?? 0,
    deposit_manwon: r.deposit_manwon ?? r.depositManwon ?? r.deposit ?? 0,
    lease_start: cleanStart || (contractGroup ? contractGroup : undefined),
    lease_end: cleanEnd,
  };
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

function sanitizeImItemForActivityMetadata(item: Record<string, any>): Record<string, unknown> {
  const stripped = stripHeavyBase64ForDb(item) as Record<string, any>;
  if (Array.isArray(stripped.photos)) {
    const totalPhotoCount = stripped.photos.length;
    stripped.photos = stripped.photos.filter(
      (p: any) => p && typeof p.url === "string" && p.url.trim().length > 0
    );
    if (typeof stripped.photoCount !== "number") {
      stripped.photoCount = totalPhotoCount;
    }
  }
  return stripped;
}

function canonicalizeImPhotosForCompare(rawPhotos: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(rawPhotos)) return [];
  return rawPhotos.map((p: any) => {
    const url =
      typeof p?.url === "string" && p.url.trim() && !p.url.trim().startsWith("blob:")
        ? p.url.trim()
        : undefined;
    const dataUrl =
      typeof p?.dataUrl === "string" && p.dataUrl.trim() && !p.dataUrl.trim().startsWith("blob:")
        ? p.dataUrl.trim()
        : undefined;
    return {
      id: p?.id ?? null,
      name: p?.name ?? "",
      url: url ?? null,
      dataUrl: dataUrl ?? null,
      category: p?.category ?? null,
      caption: p?.caption ?? null,
      isHero: p?.isHero ?? null,
      isCover: p?.isCover ?? null,
      role: p?.role ?? null,
      order: p?.order ?? null,
    };
  });
}

function canonicalizeImRentRollForCompare(rawRows: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(rawRows)) return [];
  return rawRows.map((row: any) => {
    if (!row || typeof row !== "object") return {};
    const out: Record<string, unknown> = {};
    const keys = Object.keys(row).sort();
    for (const k of keys) {
      if (
        /^updatedAt/i.test(k) ||
        /^updated_at/i.test(k) ||
        k === "isSelected" ||
        k === "isEditing" ||
        k === "focused" ||
        k === "lastEditedAt"
      ) {
        continue;
      }
      if (row[k] !== undefined) {
        out[k] = row[k];
      }
    }
    return out;
  });
}

function canonicalizeImFieldSourcesForCompare(rawSources: unknown): Record<string, unknown> | null {
  if (!rawSources || typeof rawSources !== "object" || Array.isArray(rawSources)) return null;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(rawSources as Record<string, unknown>).sort()) {
    const val = (rawSources as Record<string, unknown>)[k];
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const { fetchedAt: _f, updatedAt: _u, ...rest } = val as Record<string, unknown>;
      void _f;
      void _u;
      out[k] = rest;
    } else if (val !== undefined) {
      out[k] = val;
    }
  }
  return out;
}

function canonicalizeImDraftPayloadForCompare(raw: Record<string, any>) {
  const highlights = resolveCanonicalAxiosHighlights(raw.axiosHighlights, raw.axios_highlights) ?? [];
  return {
    title: String(raw.title ?? "").trim(),
    address: String(raw.address ?? "").trim(),
    askingPriceManwon: Number(raw.askingPriceManwon ?? 0),
    investmentPosture: String(raw.investmentPosture ?? "core_income"),
    gfaSqm: String(raw.gfaSqm ?? "").trim(),
    landAreaSqm: String(raw.landAreaSqm ?? "").trim(),
    zoning: String(raw.zoning ?? "").trim(),
    completionDate: String(raw.completionDate ?? "").trim(),
    handoverNote: String(raw.handoverNote ?? ""),
    closingLine: String(raw.closingLine ?? ""),
    mainPurpose: String(raw.mainPurpose ?? "").trim(),
    pnu: String(raw.pnu ?? "").trim(),
    lat: raw.lat ?? null,
    lng: raw.lng ?? null,
    floorsAbove: raw.floorsAbove ?? null,
    floorsBelow: raw.floorsBelow ?? null,
    bcrPct: raw.bcrPct ?? null,
    farPct: raw.farPct ?? null,
    parkingTotal: raw.parkingTotal ?? null,
    elevatorCount: raw.elevatorCount ?? null,
    officialLandPricePerSqm: raw.officialLandPricePerSqm ?? null,
    parcels: Array.isArray(raw.parcels) ? raw.parcels : [],
    pnus: Array.isArray(raw.pnus) ? raw.pnus : [],
    brokerName: String(raw.brokerName ?? "").trim(),
    brokerageName: String(raw.brokerageName ?? "").trim(),
    brokerPhone: String(raw.brokerPhone ?? "").trim(),
    status: String(raw.status ?? "draft"),
    hasUnpublishedEdits: Boolean(raw.hasUnpublishedEdits),
    disclosurePolicy: raw.disclosurePolicy ?? null,
    axiosHighlights: highlights,
    rentRoll: canonicalizeImRentRollForCompare(raw.rentRoll),
    expectedRentRoll: canonicalizeImRentRollForCompare(raw.expectedRentRoll ?? raw.expected_rent_roll),
    rentRollMeta: raw.rentRollMeta ?? raw.rent_roll_meta ?? null,
    expectedRentRollMeta: raw.expectedRentRollMeta ?? raw.expected_rent_roll_meta ?? null,
    photos: canonicalizeImPhotosForCompare(raw.photos),
    brokerExtrasForm: raw.brokerExtrasForm ?? null,
    brokerExtras: raw.brokerExtras ?? raw.broker_extras ?? null,
    fieldSources: canonicalizeImFieldSourcesForCompare(raw.fieldSources),
  };
}

function areCanonicalImDraftStatesEqual(
  existingWsItem: NonNullable<Awaited<ReturnType<typeof getWorkspaceItemByAnyId>>>,
  nextItem: Record<string, any>
): boolean {
  const prevDraft = (existingWsItem.draftPayload || {}) as Record<string, any>;
  const prevImObj =
    prevDraft.imItem && typeof prevDraft.imItem === "object"
      ? (prevDraft.imItem as Record<string, any>)
      : prevDraft;
  const prevCanonical = canonicalizeImDraftPayloadForCompare(prevImObj);
  const nextCanonical = canonicalizeImDraftPayloadForCompare(nextItem);
  return JSON.stringify(prevCanonical) === JSON.stringify(nextCanonical);
}

export async function handlePatchWorkspaceImUpsert(
  ctx: PatchContext & { buildingId: string; uuidOwnerVerified: boolean }
): Promise<NextResponse> {
  const { supabase, userId, role, body, action, brokerProfileMeta, buildingId, uuidOwnerVerified } = ctx;
  const isAdmin = role === "admin";
  const allowMemStore = isWorkspaceMemoryEnabled();

  const incomingImObj =
    body?.imItem && typeof body.imItem === "object"
      ? (body.imItem as Record<string, any>)
      : body?.item && typeof body.item === "object"
      ? (body.item as Record<string, any>)
      : null;
  if (!incomingImObj) {
    return NextResponse.json({ error: "imItem is required for upsert_im" }, { status: 400 });
  }
  const imItem = incomingImObj;
  const imId = String(imItem.id || buildingId);
  const incomingRealPhotos = Array.isArray(imItem.photos)
    ? imItem.photos
        .map((p: any) => {
          const rawU =
            typeof p === "string" ? p : String(p?.url || p?.dataUrl || p?.previewUrl || "");
          const resolvedU = isRealUploadedPhotoUrl(rawU)
            ? rawU
            : resolveKnownTestAssetUrl(p?.name || rawU) || rawU;
          if (
            !resolvedU ||
            resolvedU.trim().length === 0 ||
            resolvedU.startsWith("blob:") ||
            resolvedU.startsWith("/test-images/")
          ) {
            return null;
          }
          return typeof p === "string" ? { url: resolvedU } : { ...p, url: resolvedU };
        })
        .filter(Boolean)
    : [];
  const photosTouched = Array.isArray(imItem.photos);
  const photosExplicitlyCleared =
    body?.photosExplicitlyCleared === true ||
    imItem.photosExplicitlyCleared === true ||
    (photosTouched && incomingRealPhotos.length === 0);

  const rawRentRoll = Array.isArray(imItem.rentRoll) ? imItem.rentRoll : [];
  const rrContractSummary = summarizeRentRollContracts(rawRentRoll);
  let vacantCount = 0;
  let leasableCount = 0;
  for (const r of rawRentRoll) {
    if (!r || typeof r !== "object") continue;
    const candidate = toLeaseVacancyCandidate(r);
    if (isNonLeasableLeaseRow(candidate)) continue;
    const effStatus = resolveEffectiveRentRollStatus(r);
    if (effStatus === "vacant") {
      leasableCount++;
      vacantCount++;
    } else if (
      effStatus === "occupied" ||
      effStatus === "jeonse" ||
      effStatus === "merged_contract" ||
      effStatus === "free"
    ) {
      leasableCount++;
    }
    // Rule 76: 자가사용('자가사용') 및 미확인('unconfirmed')은 공실 분모에서 제외
  }
  const totalDepositManwon = Math.round(rrContractSummary.totalDepositManwon * 10) / 10;
  const monthlyRentTotalManwon = Math.round(rrContractSummary.totalMonthlyRentManwon * 10) / 10;
  const vacancyPct =
    leasableCount > 0
      ? Number(((vacantCount / leasableCount) * 100).toFixed(1))
      : 0;
  const askingPriceManwonNum = Number(imItem.askingPriceManwon) || 0;
  const grossYieldPct = computeGrossYieldPct(
    monthlyRentTotalManwon,
    askingPriceManwonNum,
    totalDepositManwon
  );

  let existingWsItem = null;
  const imPrefixUuidMatch = imId.match(
    /^im-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
  );
  const inferredBuildingUuid = isUuid(buildingId)
    ? buildingId
    : imPrefixUuidMatch
      ? imPrefixUuidMatch[1]
      : "";
  try {
    const primaryKey = isUuid(imId) ? imId : inferredBuildingUuid || buildingId;
    const ownerScope = isAdmin ? undefined : userId;
    existingWsItem = await getWorkspaceItemByAnyId(supabase, primaryKey, "im", ownerScope);
    if (!existingWsItem && imId && imId !== primaryKey) {
      existingWsItem = await getWorkspaceItemByAnyId(supabase, imId, "im", ownerScope);
    }
    if (!existingWsItem && isUuid(buildingId) && buildingId !== primaryKey) {
      existingWsItem = await getWorkspaceItemByAnyId(supabase, buildingId, "im", ownerScope);
    }
  } catch {
    existingWsItem = null;
  }

  const directExplicitNoiManwon = extractExplicitNoiManwon(imItem);
  const prevWsDraft = (existingWsItem?.draftPayload ?? null) as Record<string, any> | null;
  const prevWsPub = (existingWsItem?.publishedSnapshot ?? null) as Record<string, any> | null;
  const prevWsRentManwon = Number(
    prevWsDraft?.monthlyRentTotalManwon ?? prevWsPub?.monthlyRentTotalManwon ?? 0
  );
  const preservedWsNoiManwon =
    directExplicitNoiManwon ??
    ((rawRentRoll.length === 0 || Math.abs(monthlyRentTotalManwon - prevWsRentManwon) < 0.01)
      ? extractExplicitNoiManwon(prevWsDraft) ?? extractExplicitNoiManwon(prevWsPub)
      : null);
  const capRatePct = computeNoiCapRatePct(
    monthlyRentTotalManwon,
    askingPriceManwonNum,
    0.05,
    preservedWsNoiManwon
  );

  const isDraftEdit =
    action !== "publish_im" &&
    (Boolean(imItem.hasUnpublishedEdits) || imItem.status === "draft");
  const shouldPublishSnapshot =
    action === "publish_im" ||
    (!isDraftEdit && (imItem.status === "published" || imItem.status === "completed"));
  const nextWsStatus =
    action === "publish_im"
      ? "published"
      : isDraftEdit
      ? existingWsItem?.status === "published"
        ? "published"
        : "draft"
      : imItem.status === "published" || imItem.status === "completed"
      ? "published"
      : existingWsItem?.status === "published"
      ? "published"
      : "draft";

  if (shouldPublishSnapshot) {
    const gate = await assertPublishable({
      supabase,
      userId,
      kind: "im",
      itemPayload: {
        ...imItem,
        askingPriceManwon: askingPriceManwonNum || imItem.askingPriceManwon,
      },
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

  const effectiveExpectedVersion =
    body?.strictVersionCheck !== false &&
    typeof body?.expectedVersion === "number" &&
    Number.isFinite(body.expectedVersion) &&
    body.expectedVersion > 0
      ? body.expectedVersion
      : undefined;

  const hasPreflightVersionConflict = Boolean(
    effectiveExpectedVersion !== undefined &&
      existingWsItem &&
      existingWsItem.version !== effectiveExpectedVersion
  );

  const publishApprovedAtIso = shouldPublishSnapshot
    ? String(imItem.approvedAt || imItem.approved_at || new Date().toISOString())
    : undefined;

  const canonicalIncomingHighlights = resolveCanonicalAxiosHighlights(
    imItem.axiosHighlights,
    imItem.axios_highlights
  );
  const nextItem: Record<string, any> = {
    ...imItem,
    ...(canonicalIncomingHighlights
      ? {
          axiosHighlights: canonicalIncomingHighlights,
          axios_highlights: canonicalIncomingHighlights,
        }
      : {}),
    id: imId,
    buildingId: inferredBuildingUuid || buildingId,
    ...(incomingRealPhotos.length > 0
      ? { photos: incomingRealPhotos }
      : photosExplicitlyCleared
      ? { photos: [], photoNames: [] }
      : {}),
    status: shouldPublishSnapshot ? "published" : isDraftEdit ? "draft" : imItem.status || nextWsStatus,
    hasUnpublishedEdits: shouldPublishSnapshot ? false : Boolean(imItem.hasUnpublishedEdits),
    ...(publishApprovedAtIso ? { approvedAt: publishApprovedAtIso, approved_at: publishApprovedAtIso } : {}),
    monthlyRentTotalManwon,
    totalDepositManwon,
    vacancyPct,
    capRatePct,
    grossYieldPct,
    ...(preservedWsNoiManwon !== null
      ? {
          noiManwon: preservedWsNoiManwon,
          noiKrw: Math.round(preservedWsNoiManwon * 10_000),
        }
      : {}),
    isDirty: false,
  };

  if (
    existingWsItem &&
    !hasPreflightVersionConflict &&
    !shouldPublishSnapshot &&
    action === "upsert_im" &&
    body?.isDuplicate !== true &&
    areCanonicalImDraftStatesEqual(existingWsItem, nextItem)
  ) {
    return NextResponse.json({
      ok: true,
      id: existingWsItem.id,
      legacyId: existingWsItem.legacyId ?? (isUuid(imId) ? null : imId),
      action,
      buildingId,
      imId,
      persisted: true,
      deduplicated: true,
      version: existingWsItem.version,
      updatedAt: existingWsItem.updatedAt,
      updated_at: existingWsItem.updatedAt,
    });
  }

  if (isUuid(buildingId) && uuidOwnerVerified && !hasPreflightVersionConflict) {
    try {
      await updateLegacyImDocumentAndBuilding({
        supabase,
        buildingId,
        imId,
        imItem: publishApprovedAtIso ? { ...imItem, approvedAt: publishApprovedAtIso } : imItem,
        incomingRealPhotos,
        photosExplicitlyCleared,
        brokerProfileMeta,
        askingPriceManwonNum,
        monthlyRentTotalManwon,
        totalDepositManwon,
        vacancyPct,
        isPublishAction: shouldPublishSnapshot,
        rawRequestBody: body,
      });
    } catch (err) {
      if (strictDbMode()) {
        return NextResponse.json(
          { ok: false, error: err instanceof Error ? err.message : "DB 업데이트 실패" },
          { status: 500 }
        );
      }
    }
  }

  let canonicalId = isUuid(imId) ? imId : buildingId;
  let savedVersion: number | undefined;
  let wsResTableAvailable = false;
  try {
    const draftPayloadData = { ...nextItem, imId, brokerProfile: brokerProfileMeta || null };
    const effectiveBldCandidate = inferredBuildingUuid || buildingId;
    const verifiedSsotBuildingId =
      isUuid(effectiveBldCandidate) && ctx.buildingExistsInSsot !== false
        ? effectiveBldCandidate
        : null;
    const wsRes = await upsertWorkspaceItem(supabase, {
      id: existingWsItem?.id || (isUuid(imId) ? imId : undefined),
      legacyId: isUuid(imId)
        ? null
        : imId !== buildingId
        ? imId
        : isUuid(buildingId)
        ? verifiedSsotBuildingId
          ? null
          : buildingId
        : buildingId,
      buildingId: verifiedSsotBuildingId,
      ownerId: userId,
      isAdmin,
      kind: "im",
      status: nextWsStatus,
      title: String(imItem.title || "매물 IM"),
      address: String(imItem.address || ""),
      priceBand: askingPriceManwonNum > 0 ? formatPriceRange(askingPriceManwonNum * 10_000) : null,
      draftPayload: draftPayloadData,
      publishedSnapshot: shouldPublishSnapshot
        ? buildSanitizedImPublicSnapshot(draftPayloadData)
        : existingWsItem?.publishedSnapshot ?? null,
      ...(effectiveExpectedVersion !== undefined
        ? { expectedVersion: effectiveExpectedVersion }
        : {}),
    });
    wsResTableAvailable = Boolean(wsRes.tableAvailable);
    if (wsRes.item?.id) canonicalId = wsRes.item.id;
    if (typeof wsRes.item?.version === "number") savedVersion = wsRes.item.version;
  } catch (err) {
    return repoErrorResponse(err);
  }

  if (allowMemStore && (shouldPublishSnapshot || existingWsItem?.status !== "published")) {
    synthesizeQuickRecordFromImItem(buildingId, nextItem, brokerProfileMeta, undefined, userId);
  }

  // P-09: Skip flooding activity_events on repeated draft autosaves when canonical workspace_items
  // already persisted the update; still log initial creation, publish transitions, and pre-cutover fallbacks.
  const shouldLogActivityEvent =
    !wsResTableAvailable || !existingWsItem || shouldPublishSnapshot;
  if (shouldLogActivityEvent) {
    try {
      const evRes = await supabase.from("activity_events").insert({
        actor_id: userId,
        event_type: "im_upserted",
        entity_type: "building",
        entity_id: isUuid(buildingId) ? buildingId : userId,
        metadata: {
          building_id: buildingId,
          im_id: imId,
          status: shouldPublishSnapshot ? "published" : "draft",
          hasUnpublishedEdits: !shouldPublishSnapshot && Boolean(isDraftEdit),
          im_item: sanitizeImItemForActivityMetadata(nextItem),
          broker_profile: brokerProfileMeta ? stripHeavyBase64ForDb(brokerProfileMeta) : brokerProfileMeta,
        },
      });
      if (evRes?.error && strictDbMode()) {
        return NextResponse.json({ ok: false, error: evRes.error.message }, { status: 500 });
      }
    } catch {
      if (strictDbMode()) {
        return NextResponse.json({ ok: false, error: "IM 이력 저장 실패" }, { status: 500 });
      }
    }
  }

  try {
    revalidatePath(`/im-lite/${buildingId}`);
    revalidatePath(`/dc/${buildingId}`);
  } catch {
    // Ignore
  }
  return NextResponse.json({
    ok: true,
    id: canonicalId,
    legacyId: isUuid(imId) ? null : imId,
    action,
    buildingId,
    imId,
    persisted: true,
    ...(typeof savedVersion === "number" ? { version: savedVersion } : {}),
  });
}

async function updateLegacyImDocumentAndBuilding(params: {
  supabase: any;
  buildingId: string;
  imId: string;
  imItem: Record<string, any>;
  incomingRealPhotos: any[];
  photosExplicitlyCleared?: boolean;
  brokerProfileMeta: any;
  askingPriceManwonNum: number;
  monthlyRentTotalManwon: number;
  totalDepositManwon: number;
  vacancyPct: number;
  isPublishAction: boolean;
  rawRequestBody?: Record<string, any>;
}) {
  const {
    supabase,
    buildingId,
    imId,
    imItem,
    incomingRealPhotos,
    photosExplicitlyCleared = false,
    brokerProfileMeta,
    askingPriceManwonNum,
    monthlyRentTotalManwon,
    totalDepositManwon,
    vacancyPct,
    isPublishAction,
  } = params;

  const docQuery = supabase
    .from("document_objects")
    .select("id, status, body")
    .eq("building_id", buildingId)
    .in("document_type", ["mobile_im", "im_lite", "im_lite_draft"])
    .order("created_at", { ascending: false })
    .limit(5);
  const rawDocRes = await (typeof (docQuery as any).then === "function"
    ? docQuery
    : (docQuery as any).maybeSingle?.());
  const candidateDocs: any[] = Array.isArray(rawDocRes?.data)
    ? rawDocRes.data
    : rawDocRes?.data
    ? [rawDocRes.data]
    : [];
  const latestDoc =
    candidateDocs.find((d) => String(d?.id) === imId) ||
    candidateDocs.find((d) => d?.status === "published" || d?.status === "broker_reviewed") ||
    candidateDocs[0] ||
    null;

  const isDraftUpdate =
    !isPublishAction &&
    (imItem.hasUnpublishedEdits === true || imItem.status === "draft");
  if (isDraftUpdate && latestDoc) {
    return;
  }

  const nextDocStatus = isPublishAction ? "published" : undefined;

  if (latestDoc?.id) {
    const prevBody = (latestDoc.body && typeof latestDoc.body === "object" ? latestDoc.body : {}) as Record<string, any>;
    const prevSsot = (prevBody.ssot_summary && typeof prevBody.ssot_summary === "object" ? prevBody.ssot_summary : {}) as Record<string, any>;
    const prevHero = (prevBody.heroCard && typeof prevBody.heroCard === "object" ? prevBody.heroCard : {}) as Record<string, any>;
    const prevFloorLeases = Array.isArray(prevBody.floor_leases) ? prevBody.floor_leases : [];
    const prevRealPhotos = Array.isArray(prevBody.photos)
      ? prevBody.photos.filter(
          (p: any) =>
            p && typeof p.url === "string" && p.url.trim().length > 0 && !p.url.startsWith("/test-images/") && !p.url.startsWith("blob:")
        )
      : [];
    const preservedPhotos =
      incomingRealPhotos.length > 0
        ? incomingRealPhotos.map((p: any, idx: number) => ({
            url: typeof p === "string" ? p : String(p.url || p.dataUrl || p.previewUrl),
            ...(p?.caption || p?.name ? { caption: String(p.caption || p.name) } : {}),
            category: p?.category || p?.type || (idx === 0 && p?.isHero ? "exterior" : "general"),
            role: p?.role || (idx === 0 && p?.isHero ? "cover" : undefined),
            isHero: Boolean(p?.isHero ?? idx === 0),
          }))
        : photosExplicitlyCleared
        ? []
        : prevRealPhotos;

    const cleanHighlights = resolveCanonicalAxiosHighlights(
      imItem.axiosHighlights,
      imItem.axios_highlights
    );

    const normalizedFloorLeases = Array.isArray(imItem.rentRoll)
      ? imItem.rentRoll.map((r: any, idx: number) => {
          const prevFl = prevFloorLeases[idx] || {};
          const mergedCandidate = toLeaseVacancyCandidate({ ...prevFl, ...r });
          const effectiveStatus = resolveEffectiveRentRollStatus(r);
          const isNonLeasable = isNonLeasableLeaseRow(mergedCandidate);
          const isVac = effectiveStatus === "vacant";
          const isOwn = !isVac && effectiveStatus === "owner";
          const isMerged = !isVac && !isOwn && effectiveStatus === "merged_contract";
          const isJeonse = !isVac && !isOwn && !isMerged && effectiveStatus === "jeonse";
          const isFree = !isVac && !isOwn && !isMerged && !isJeonse && effectiveStatus === "free";
          const isUnconfirmed =
            !isVac && !isOwn && !isMerged && !isJeonse && !isFree && effectiveStatus === "unconfirmed";
          const zeroAmounts = isVac || isMerged || isFree || isUnconfirmed;
          const depMan = zeroAmounts ? 0 : Number(r?.depositManwon ?? r?.deposit_manwon ?? prevFl.deposit_manwon ?? 0);
          const rentMan = zeroAmounts || isJeonse ? 0 : Number(r?.monthlyRentManwon ?? r?.rent_manwon ?? prevFl.rent_manwon ?? 0);
          const mgmtMan = isVac || isMerged || isUnconfirmed ? 0 : Number(r?.maintenanceManwon ?? r?.mgmt_fee_manwon ?? prevFl.mgmt_fee_manwon ?? 0);
          const rawAreaM2 = Number(r?.areaSqm ?? r?.area_sqm ?? r?.area_m2 ?? prevFl.area_sqm ?? 0);
          const rawAreaPy = Number(r?.areaPyeong ?? r?.area_pyeong ?? 0);
          const areaM2 = rawAreaM2 > 0 && Math.abs(rawAreaM2 - 2.45) > 0.05 ? rawAreaM2 : rawAreaPy > 0 ? Math.round(pyeongToM2(rawAreaPy) * 100) / 100 : 0;
          const exclM2 = Number(r?.exclusiveAreaSqm ?? r?.exclusive_area_sqm ?? prevFl.exclusive_area_sqm ?? 0);
          const rawUseStr = String(r?.use || prevFl.use || prevFl.tenant_type || prevFl.tenant_name || "").trim();
          const slashParts = rawUseStr.split(/\s*\/\s*/).map((s) => s.trim()).filter(Boolean);
          const splitTenantType =
            slashParts.length >= 2
              ? slashParts[0]
              : rawUseStr ||
                (isVac ? "공실" : isOwn ? "자가사용" : isUnconfirmed ? "미확인" : isFree ? "무상임대" : "임차인 미상");
          const splitTenantName =
            slashParts.length >= 2
              ? slashParts[0] === slashParts[1]
                ? slashParts[0]
                : slashParts.slice(1).join(" / ")
              : undefined;
          const explicitTenantName = String(r?.tenantName || r?.tenant_name || "").trim();
          const resolvedTenantName = isVac
            ? "공실"
            : isOwn
            ? explicitTenantName || splitTenantName || "자가사용"
            : isUnconfirmed
            ? explicitTenantName || "미확인"
            : isFree
            ? explicitTenantName || splitTenantName || "무상임대"
            : explicitTenantName || splitTenantName || prevFl.tenant_name || splitTenantType;
          const resolvedTenantType = isVac ? "공실" : isUnconfirmed ? "미확인" : splitTenantType;
          const rawFlStr = String(r?.floor || prevFl.floor || `${idx + 1}F`).trim();
          const roomNumMatch = rawFlStr.match(/^(B|지하\s*)?(\d{1,2})(\d{2})\s*호$/i);
          const normFloor = roomNumMatch ? (roomNumMatch[1] ? `B${parseInt(roomNumMatch[2], 10)}` : `${parseInt(roomNumMatch[2], 10)}F`) : rawFlStr;
          const normUnit = roomNumMatch ? `${roomNumMatch[1] ? "B" : ""}${roomNumMatch[2]}${roomNumMatch[3]}호` : String(r?.unit || r?.unit_label || prevFl.unit_label || "");
          const rowNote = r?.note !== undefined && String(r.note).trim().length > 0 ? String(r.note).trim() : prevFl.note;
          const contractGroupVal = String(r?.contract_group ?? r?.contractGroup ?? prevFl.contract_group ?? "").trim() || undefined;
          const parentContractIdVal = String(r?.parent_contract_id ?? r?.parentContractId ?? prevFl.parent_contract_id ?? "").trim() || undefined;
          const isProxyVal = Boolean(r?.area_sqm_is_proxy ?? r?.areaSqmIsProxy ?? prevFl.area_sqm_is_proxy);
          const legalBasisVal = r?.legal_basis ?? r?.legalBasis ?? prevFl.legal_basis;
          const firstContractVal = String(r?.first_contract_date ?? r?.firstContractDate ?? prevFl.first_contract_date ?? "").trim() || undefined;
          const rfMonthsVal = Number(
            r?.rentFreeMonthsPerYear ??
              r?.rentFreeMonths ??
              r?.rent_free_months ??
              prevFl.rent_free_months ??
              prevFl.rentFreeMonths ??
              0
          );
          const leaseStateLabel = isVac
            ? "공실"
            : isOwn
            ? "자가사용"
            : isMerged
            ? "통합계약"
            : isJeonse
            ? "전세"
            : isFree
            ? "무상임대"
            : isUnconfirmed
            ? "미확인"
            : isNonLeasable
            ? "자가사용"
            : "임대중";
          const depositInputState = r?.depositInputState ?? r?.deposit_input_state;
          const monthlyRentInputState = isJeonse
            ? "entered"
            : r?.monthlyRentInputState ?? r?.monthly_rent_input_state;
          return {
            ...prevFl,
            floor: normFloor,
            unit_label: normUnit,
            tenant_name: resolvedTenantName,
            tenant_type: resolvedTenantType,
            use: resolvedTenantType,
            status: effectiveStatus,
            ...(areaM2 > 0 ? { area_sqm: areaM2, area_m2: areaM2, area_pyeong: Math.round(m2ToPyeong(areaM2) * 10) / 10 } : {}),
            ...(exclM2 > 0 ? { exclusive_area_sqm: exclM2 } : {}),
            ...(isProxyVal ? { area_sqm_is_proxy: true } : {}),
            ...(contractGroupVal ? { contract_group: contractGroupVal, contractGroup: contractGroupVal } : {}),
            ...(parentContractIdVal ? { parent_contract_id: parentContractIdVal, parentContractId: parentContractIdVal } : {}),
            ...(legalBasisVal ? { legal_basis: legalBasisVal } : {}),
            ...(firstContractVal ? { first_contract_date: firstContractVal } : {}),
            ...(rfMonthsVal > 0 ? { rent_free_months: rfMonthsVal, rentFreeMonths: rfMonthsVal } : {}),
            ...(depositInputState ? { deposit_input_state: depositInputState } : {}),
            ...(monthlyRentInputState ? { monthly_rent_input_state: monthlyRentInputState } : {}),
            deposit_manwon: depMan,
            deposit_krw: depMan * 10000,
            rent_manwon: rentMan,
            rent_krw: rentMan * 10000,
            mgmt_fee_manwon: mgmtMan,
            lease_state: leaseStateLabel,
            is_vacant: isVac,
            lease_end: isVac || isUnconfirmed ? "-" : String(r?.leaseExpiry || r?.lease_end || prevFl.lease_end || "-"),
            ...(rowNote ? { note: rowNote, remark: rowNote } : {}),
            source: prevFl.source || "broker",
          };
        })
      : prevBody.floor_leases;

    const prevBrokerContact = (prevBody.broker_contact && typeof prevBody.broker_contact === "object" ? prevBody.broker_contact : {}) as Record<string, any>;
    const nextBrokerName = cleanBrokerField(imItem.brokerName, cleanBrokerField(prevBrokerContact.brokerName || prevBrokerContact.name, brokerProfileMeta?.displayName)) || "";
    const nextBrokerageName = cleanBrokerField(imItem.brokerageName, cleanBrokerField(prevBrokerContact.brokerageName || prevBrokerContact.company, brokerProfileMeta?.company)) || "";
    const nextBrokerPhone = cleanBrokerField(imItem.brokerPhone, cleanBrokerField(prevBrokerContact.brokerPhone || prevBrokerContact.phone, brokerProfileMeta?.phone)) || "";
    const effectiveAskManwon = askingPriceManwonNum || Number(prevSsot.asking_price_manwon) || 0;
    const hasRentRollUpdate = Array.isArray(imItem.rentRoll);
    const nextMonthlyRentManwon = hasRentRollUpdate ? monthlyRentTotalManwon : Number(prevSsot.monthly_rent_total_manwon ?? 0);
    const nextTotalDepositManwon = hasRentRollUpdate ? totalDepositManwon : Number(prevSsot.total_deposit_manwon ?? 0);
    const nextVacancyPct = hasRentRollUpdate ? vacancyPct : Number(prevSsot.vacancy_pct ?? prevSsot.vacancy_rate_pct ?? 0);
    const nextGrossYieldPct = computeGrossYieldPct(
      nextMonthlyRentManwon,
      effectiveAskManwon,
      nextTotalDepositManwon
    );
    const explicitDocNoiManwon =
      extractExplicitNoiManwon(imItem) ??
      (!hasRentRollUpdate ||
      Math.abs(nextMonthlyRentManwon - Number(prevSsot.monthly_rent_total_manwon ?? 0)) < 0.01
        ? extractExplicitNoiManwon(prevSsot) ?? extractExplicitNoiManwon(prevBody)
        : null);
    const nextCapRatePct = computeNoiCapRatePct(
      nextMonthlyRentManwon,
      effectiveAskManwon,
      0.05,
      explicitDocNoiManwon
    );
    const cleanKeyPoints = cleanHighlights
      ? formatCanonicalHighlightKeyPoints(cleanHighlights)
      : undefined;
    const resolvedPnu = imItem.pnu || prevSsot.pnu || prevBody.pnu;
    const resolvedCoordinates =
      imItem.coordinates ||
      (Number.isFinite(Number(imItem.lat)) &&
      Number.isFinite(Number(imItem.lng)) &&
      Number(imItem.lat) !== 0 &&
      Number(imItem.lng) !== 0
        ? { lat: Number(imItem.lat), lng: Number(imItem.lng) }
        : undefined) ||
      prevSsot.coordinates ||
      prevBody.coordinates;
    const resolvedClosingLine =
      imItem.closingLine ??
      imItem.brokerExtras?.closingLine ??
      imItem.brokerExtrasForm?.closingLine ??
      prevSsot.closing_line ??
      prevBody.closingLine ??
      prevBrokerContact.closingLine;

    const incomingExpectedRentRoll = Array.isArray(imItem.expectedRentRoll)
      ? imItem.expectedRentRoll
      : Array.isArray(imItem.expected_rent_roll)
      ? imItem.expected_rent_roll
      : undefined;
    const incomingPnus =
      Array.isArray(imItem.pnus) && imItem.pnus.length > 0
        ? imItem.pnus
        : Array.isArray(imItem.parcels) && imItem.parcels.length > 0
        ? imItem.parcels
            .map((p: any) => p?.pnu)
            .filter((v: unknown): v is string => typeof v === "string" && /^\d{19}$/.test(v))
        : undefined;
    const resolvedBrokerExtras = (() => {
      if (imItem.broker_extras && typeof imItem.broker_extras === "object") {
        return imItem.broker_extras;
      }
      if (imItem.brokerExtras && typeof imItem.brokerExtras === "object") {
        const parsed = parseBrokerExtras(imItem.brokerExtras);
        return parsed.ok ? parsed.value : imItem.brokerExtras;
      }
      if (imItem.brokerExtrasForm && typeof imItem.brokerExtrasForm === "object") {
        const parsed = parseBrokerExtras(brokerExtrasFormToInput(imItem.brokerExtrasForm));
        return parsed.ok ? parsed.value : undefined;
      }
      return prevBody.broker_extras;
    })();

    const nextApprovedAt = isPublishAction
      ? String(prevBody.approved_at || imItem.approvedAt || imItem.approved_at || new Date().toISOString())
      : prevBody.approved_at;
    const nextBody = {
      ...prevBody,
      ...(nextApprovedAt ? { approved_at: nextApprovedAt } : {}),
      heroTitle: imItem.title || prevBody.heroTitle,
      ...(resolvedPnu ? { pnu: resolvedPnu } : {}),
      ...(incomingPnus && incomingPnus.length > 0
        ? { pnus: incomingPnus }
        : prevBody.pnus !== undefined
        ? { pnus: prevBody.pnus }
        : {}),
      ...(resolvedCoordinates
        ? {
            coordinates: resolvedCoordinates,
            lat: resolvedCoordinates.lat,
            lng: resolvedCoordinates.lng,
          }
        : {}),
      ...(imItem.parcels !== undefined ? { parcels: imItem.parcels } : {}),
      ...(imItem.sellerContact ? { sellerContact: imItem.sellerContact } : {}),
      ...(resolvedClosingLine !== undefined
        ? { closingLine: resolvedClosingLine, closing_line: resolvedClosingLine }
        : {}),
      ...(imItem.officialLandPricePerSqm !== undefined
        ? {
            official_land_price_per_sqm: Number(imItem.officialLandPricePerSqm),
            official_land_price_krw: Number(imItem.officialLandPricePerSqm),
          }
        : {}),
      investment_posture: imItem.investmentPosture || prevBody.investment_posture,
      handover_note: imItem.handoverNote ?? prevBody.handover_note,
      axios_highlights: cleanHighlights && cleanHighlights.length > 0 ? cleanHighlights : prevBody.axios_highlights,
      axiosHighlights: cleanHighlights && cleanHighlights.length > 0 ? cleanHighlights : prevBody.axiosHighlights ?? prevBody.axios_highlights,
      rent_roll: Array.isArray(imItem.rentRoll) ? imItem.rentRoll : prevBody.rent_roll,
      ...(incomingExpectedRentRoll !== undefined
        ? { expected_rent_roll: incomingExpectedRentRoll }
        : prevBody.expected_rent_roll !== undefined
        ? { expected_rent_roll: prevBody.expected_rent_roll }
        : {}),
      ...(imItem.rentRollMeta ?? imItem.rent_roll_meta ?? prevBody.rent_roll_meta
        ? { rent_roll_meta: imItem.rentRollMeta ?? imItem.rent_roll_meta ?? prevBody.rent_roll_meta }
        : {}),
      ...(imItem.expectedRentRollMeta ?? imItem.expected_rent_roll_meta ?? prevBody.expected_rent_roll_meta
        ? {
            expected_rent_roll_meta:
              imItem.expectedRentRollMeta ??
              imItem.expected_rent_roll_meta ??
              prevBody.expected_rent_roll_meta,
          }
        : {}),
      ...(resolvedBrokerExtras !== undefined ? { broker_extras: resolvedBrokerExtras } : {}),
      floor_leases: normalizedFloorLeases,
      photos: preservedPhotos,
      photos_v2: preservedPhotos,
      photo_urls: preservedPhotos.map((p: any) => p?.url).filter(Boolean),
      broker_contact: {
        ...prevBrokerContact,
        name: nextBrokerName,
        company: nextBrokerageName,
        phone: nextBrokerPhone,
        brokerName: nextBrokerName,
        brokerageName: nextBrokerageName,
        brokerPhone: nextBrokerPhone,
        ...(resolvedClosingLine !== undefined
          ? { closingLine: resolvedClosingLine, closing_line: resolvedClosingLine }
          : {}),
      },
      heroCard: {
        ...prevHero,
        posture: imItem.investmentPosture || prevHero.posture,
        grossYieldPct: nextGrossYieldPct || prevHero.grossYieldPct,
        capRateBase: nextCapRatePct || prevHero.capRateBase,
        ...(nextCapRatePct > 0
          ? explicitDocNoiManwon !== null
            ? { yieldBasis: "NOI", opexSource: "user" }
            : {
                yieldBasis: "NOI",
                opexPct: prevHero.opexPct ?? 5,
                opexSource: prevHero.opexSource ?? "assumed",
              }
          : explicitDocNoiManwon !== null
            ? { opexSource: "user" }
            : {}),
        keyPoints: cleanKeyPoints && cleanKeyPoints.length > 0 ? cleanKeyPoints : prevHero.keyPoints,
        ...(imItem.parkingTotal !== undefined ? { parkingCount: Number(imItem.parkingTotal) } : {}),
        ...(imItem.elevatorCount !== undefined ? { elevatorCount: Number(imItem.elevatorCount) } : {}),
      },
      ...(explicitDocNoiManwon !== null
        ? {
            financials: {
              ...(prevBody.financials && typeof prevBody.financials === "object"
                ? prevBody.financials
                : {}),
              noiBaseKrw: Math.round(explicitDocNoiManwon * 10_000),
              capRate: {
                ...(prevBody.financials?.capRate && typeof prevBody.financials.capRate === "object"
                  ? prevBody.financials.capRate
                  : {}),
                base: nextCapRatePct,
              },
              opexSource: "user",
            },
          }
        : {}),
      ssot_summary: {
        ...prevSsot,
        address: imItem.address || prevSsot.address,
        ...(resolvedPnu ? { pnu: resolvedPnu } : {}),
        ...(resolvedCoordinates
          ? {
              coordinates: resolvedCoordinates,
              lat: resolvedCoordinates.lat,
              lng: resolvedCoordinates.lng,
            }
          : {}),
        investment_posture: imItem.investmentPosture || prevSsot.investment_posture,
        asking_price_manwon: effectiveAskManwon || prevSsot.asking_price_manwon,
        monthly_rent_total_manwon: nextMonthlyRentManwon,
        monthly_rent_total_krw: nextMonthlyRentManwon * 10000,
        annual_rent_krw: nextMonthlyRentManwon * 10000 * 12,
        total_deposit_manwon: nextTotalDepositManwon,
        total_deposit_krw: nextTotalDepositManwon * 10000,
        vacancy_pct: nextVacancyPct,
        vacancy_rate_pct: nextVacancyPct,
        vacancy_signal: nextVacancyPct === 0 ? "만실" : `공실률 ${nextVacancyPct}%`,
        cap_rate_pct: nextCapRatePct,
        gross_yield_pct: nextGrossYieldPct,
        ...(explicitDocNoiManwon !== null
          ? {
              noi_manwon: explicitDocNoiManwon,
              noi_krw: Math.round(explicitDocNoiManwon * 10_000),
              net_yield_pct: nextCapRatePct,
            }
          : {}),
        total_gross_area_sqm: imItem.gfaSqm ? Number(String(imItem.gfaSqm).replace(/,/g, "")) : prevSsot.total_gross_area_sqm,
        land_area_sqm: imItem.landAreaSqm ? Number(String(imItem.landAreaSqm).replace(/,/g, "")) : prevSsot.land_area_sqm,
        zoning: imItem.zoning || prevSsot.zoning,
        completion_date: imItem.completionDate || prevSsot.completion_date,
        handover_note: imItem.handoverNote ?? prevSsot.handover_note,
        ...(imItem.floorsAbove !== undefined ? { floors_above: Number(imItem.floorsAbove) } : {}),
        ...(imItem.floorsBelow !== undefined ? { floors_below: Number(imItem.floorsBelow) } : {}),
        ...(imItem.bcrPct !== undefined ? { bcr_pct: Number(imItem.bcrPct) } : {}),
        ...(imItem.farPct !== undefined ? { far_pct: Number(imItem.farPct) } : {}),
        ...(imItem.parkingTotal !== undefined
          ? { parking_total: Number(imItem.parkingTotal), parking_count: Number(imItem.parkingTotal) }
          : {}),
        ...(imItem.elevatorCount !== undefined ? { elevator_count: Number(imItem.elevatorCount) } : {}),
        ...(imItem.officialLandPricePerSqm !== undefined
          ? {
              official_land_price_per_sqm: Number(imItem.officialLandPricePerSqm),
              official_land_price_krw: Number(imItem.officialLandPricePerSqm),
            }
          : {}),
        ...(imItem.parcels !== undefined ? { parcels: imItem.parcels } : {}),
      ...(imItem.sellerContact ? { sellerContact: imItem.sellerContact } : {}),
        ...(incomingPnus && incomingPnus.length > 0 ? { pnus: incomingPnus } : {}),
        ...(imItem.mainPurpose !== undefined ? { main_usage: imItem.mainPurpose } : {}),
        ...(resolvedClosingLine !== undefined ? { closing_line: resolvedClosingLine } : {}),
      },
    };
    const { error: docErr } = await supabase
      .from("document_objects")
      .update({
        title: imItem.title || undefined,
        ...(nextDocStatus ? { status: nextDocStatus } : {}),
        body: nextBody,
        updated_at: new Date().toISOString(),
      })
      .eq("id", latestDoc.id);
    if (docErr) throw new Error(docErr.message || "IM 문서 저장에 실패했습니다.");
  }

  if (askingPriceManwonNum > 0 && !isDraftUpdate) {
    const nextPriceBand = formatPriceRange(askingPriceManwonNum * 10_000);
    const { data: bldRow } = await supabase
      .from("building_ssot_lite")
      .select("id, layers")
      .eq("id", buildingId)
      .maybeSingle();
    if (bldRow) {
      const curLayers = (bldRow.layers && typeof bldRow.layers === "object" ? bldRow.layers : {}) as Record<string, any>;
      const { error: bldErr } = await supabase
        .from("building_ssot_lite")
        .update({
          price_band: nextPriceBand,
          layers: {
            ...curLayers,
            deal_terms: { ...(curLayers.deal_terms || {}), asking_price_manwon: askingPriceManwonNum },
            finance: { ...(curLayers.finance || {}), asking_price_manwon: askingPriceManwonNum, asking_price_krw: askingPriceManwonNum * 10000 },
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", buildingId);
      if (bldErr) throw new Error(bldErr.message || "건물 가격 업데이트 실패");
    }
  }
}
