import {
  type Card4Data,
  type DealCardGenerationSource,
} from "@/lib/deal-card/card4-schema";
import { normalizeDealCardCopy } from "@/lib/deal-card/copy-limits";
import { classifyDealCardOriginGroup } from "@/lib/deal-card/memo-pairing";
import { isDealCardSent } from "@/lib/im-lite/quick-generate-store";
import { resolveCanonicalAxiosHighlights } from "@/lib/im-lite/axios-highlights-normalizer";
import {
  resolveCanonicalCoords,
  resolveCanonicalPnuAndParcels,
  resolveCanonicalRentRoll,
} from "@/lib/im-lite/canonical-im-fields";
import { brokerExtrasToForm } from "@/domain/building/mobile-im/broker-extras";
import type { WorkspaceItemRecord } from "@/lib/workspace/workspace-repository";
import {
  buildImAliasSet,
  isStrictUuid,
  stripImPrefixFromUuid,
} from "@/domain/im/canonical-im-collection";
import {
  cleanBrokerField,
  formatRelativeTime,
  normalizeSummaryPhotoList,
  type BrokerProfileMeta,
  type ImSummaryItem,
} from "./types-and-helpers";

export function mergeWorkspaceDealCard(wsItem: WorkspaceItemRecord, dealcards: Array<Record<string, any>>) {
  const payload = wsItem.draftPayload || {};
  const rawCard4 = payload.card4 as Partial<Card4Data> | undefined;
  if (!rawCard4) return;
  const normalizedC4 = normalizeDealCardCopy(rawCard4 as Card4Data, { fillHeadline: true });
  const c4: Card4Data = {
    ...normalizedC4,
    card4_version: Math.max(wsItem.version || 1, normalizedC4.card4_version || 1),
  };
  const preferredId = wsItem.buildingId || wsItem.id || wsItem.legacyId || "";
  const verifiedBuildingId =
    typeof wsItem.buildingId === "string" && wsItem.buildingId.trim()
      ? wsItem.buildingId.trim()
      : null;
  const aliasIds = new Set(
    [wsItem.id, wsItem.buildingId, wsItem.legacyId].filter((v): v is string => Boolean(v))
  );
  const matchedEntries: Array<Record<string, any>> = [];
  let firstMatchIdx = -1;
  for (let i = 0; i < dealcards.length; i++) {
    const dc = dealcards[i];
    if (
      aliasIds.has(dc.id) ||
      (dc.canonicalId && aliasIds.has(dc.canonicalId)) ||
      (dc.buildingId && aliasIds.has(dc.buildingId)) ||
      (dc.legacyId && aliasIds.has(dc.legacyId))
    ) {
      if (firstMatchIdx < 0) firstMatchIdx = i;
      matchedEntries.push(dc);
    }
  }
  for (let i = dealcards.length - 1; i >= 0; i--) {
    const dc = dealcards[i];
    if (
      aliasIds.has(dc.id) ||
      (dc.canonicalId && aliasIds.has(dc.canonicalId)) ||
      (dc.buildingId && aliasIds.has(dc.buildingId)) ||
      (dc.legacyId && aliasIds.has(dc.legacyId))
    ) {
      dealcards.splice(i, 1);
    }
  }
  const fallbackPointCandidates =
    !c4.pointCandidates || c4.pointCandidates.length === 0
      ? matchedEntries.find(
          (m) => Array.isArray(m?.card4?.pointCandidates) && m.card4.pointCandidates.length > 0
        )?.card4?.pointCandidates
      : undefined;
  const mergedCard4: Card4Data = fallbackPointCandidates
    ? { ...c4, pointCandidates: fallbackPointCandidates }
    : c4;
  const fallbackMemoText =
    typeof payload.memoText === "string"
      ? payload.memoText
      : matchedEntries.find((m) => typeof m.memoText === "string")?.memoText;
  const fallbackPairedMemoId =
    payload.pairedMemoId || matchedEntries.find((m) => m.pairedMemoId)?.pairedMemoId;
  const resolvedExtractedPrivateEntities =
    payload.extractedPrivateEntities && typeof payload.extractedPrivateEntities === "object"
      ? payload.extractedPrivateEntities
      : matchedEntries.find(
          (m) => m.extractedPrivateEntities && typeof m.extractedPrivateEntities === "object",
        )?.extractedPrivateEntities;
  const pubSnapObj =
    wsItem.publishedSnapshot && typeof wsItem.publishedSnapshot === "object"
      ? (wsItem.publishedSnapshot as Record<string, any>)
      : null;
  const pubSnapCard4 =
    pubSnapObj?.card4 && typeof pubSnapObj.card4 === "object"
      ? (pubSnapObj.card4 as Partial<Card4Data>)
      : null;
  const isWsSent = wsItem.status === "sent" || wsItem.status === "published";
  const resolvedPublishedCard4: Card4Data | null = pubSnapCard4
    ? normalizeDealCardCopy(pubSnapCard4 as Card4Data, { fillHeadline: true })
    : isWsSent && !payload.hasUnpublishedEdits
    ? mergedCard4
    : null;
  const resolvedPublishedHeadline =
    (typeof resolvedPublishedCard4?.headline === "string" && resolvedPublishedCard4.headline.trim()) ||
    (isWsSent && !payload.hasUnpublishedEdits ? mergedCard4.headline : undefined);
  const resolvedManagementName =
    typeof payload.managementName === "string" && payload.managementName.trim()
      ? payload.managementName.trim()
      : undefined;
  const resolvedInternalCode =
    typeof payload.internalCode === "string" && payload.internalCode.trim()
      ? payload.internalCode.trim()
      : undefined;
  const resolvedExactAddress =
    typeof payload.exactAddress === "string" && payload.exactAddress.trim()
      ? payload.exactAddress.trim()
      : undefined;
  const resolvedPnu =
    typeof payload.pnu === "string" && payload.pnu.trim()
      ? payload.pnu.trim()
      : undefined;
  const resolvedDeliveryLogs = Array.isArray(payload.deliveryLogs)
    ? payload.deliveryLogs.filter(
        (d: unknown): d is { loggedAt: string; channel?: string; recipientNote?: string } =>
          Boolean(d && typeof d === "object" && typeof (d as { loggedAt?: unknown }).loggedAt === "string")
      )
    : undefined;
  const mapped = {
    id: preferredId,
    canonicalId: wsItem.id,
    buildingId: verifiedBuildingId,
    legacyId: wsItem.legacyId,
    title: wsItem.title || `${mergedCard4.region} ${mergedCard4.use}`.trim(),
    region: mergedCard4.region,
    use: mergedCard4.use,
    priceBand: wsItem.priceBand || mergedCard4.priceBand,
    status: isWsSent ? ("sent" as const) : ("draft" as const),
    updatedAt: formatRelativeTime(wsItem.updatedAt),
    updatedAtIso: wsItem.updatedAt,
    ...(typeof wsItem.version === "number" ? { version: wsItem.version } : {}),
    hasUnpublishedEdits: Boolean(payload.hasUnpublishedEdits),
    ...(resolvedPublishedHeadline ? { publishedHeadline: resolvedPublishedHeadline } : {}),
    ...(resolvedPublishedCard4 ? { publishedCard4: resolvedPublishedCard4 } : {}),
    ...(resolvedManagementName ? { managementName: resolvedManagementName } : {}),
    ...(resolvedInternalCode ? { internalCode: resolvedInternalCode } : {}),
    ...(resolvedExactAddress ? { exactAddress: resolvedExactAddress } : {}),
    ...(resolvedPnu ? { pnu: resolvedPnu } : {}),
    ...(resolvedDeliveryLogs && resolvedDeliveryLogs.length > 0
      ? { deliveryLogs: resolvedDeliveryLogs }
      : {}),
    card4: mergedCard4,
    ...(typeof fallbackMemoText === "string" ? { memoText: fallbackMemoText } : {}),
    ...(fallbackPairedMemoId ? { pairedMemoId: fallbackPairedMemoId } : {}),
    ...(resolvedExtractedPrivateEntities
      ? { extractedPrivateEntities: resolvedExtractedPrivateEntities }
      : {}),
    generationSource: (payload.generationSource || mergedCard4.generationSource || "manual") as DealCardGenerationSource,
  };
  if (firstMatchIdx >= 0) {
    dealcards.splice(Math.min(firstMatchIdx, dealcards.length), 0, mapped);
  } else {
    dealcards.unshift(mapped);
  }
}

function resolveBrokerExtrasForm(
  rawForm: unknown,
  rawExtras: unknown,
  prevForm?: unknown
) {
  const extrasObj =
    rawExtras && typeof rawExtras === "object" ? (rawExtras as Record<string, any>) : null;
  let reconstructed: ReturnType<typeof brokerExtrasToForm> | undefined;
  if (extrasObj) {
    try {
      reconstructed = brokerExtrasToForm(extrasObj as any);
    } catch {
      reconstructed = undefined;
    }
  }
  const formObj =
    rawForm && typeof rawForm === "object" ? (rawForm as Record<string, any>) : null;
  const prevObj =
    prevForm && typeof prevForm === "object" ? (prevForm as Record<string, any>) : null;
  const baseForm = formObj || prevObj;
  if (!baseForm) return reconstructed;
  const hasCompRows = Array.isArray(baseForm.compRows) && baseForm.compRows.length > 0;
  return {
    ...(reconstructed || {}),
    ...baseForm,
    compRows: hasCompRows ? baseForm.compRows : reconstructed?.compRows || [],
  };
}

export function mergeWorkspaceIm(
  wsItem: WorkspaceItemRecord,
  imList: ImSummaryItem[],
  brokerProfile: BrokerProfileMeta | null
) {
  const payload = (wsItem.draftPayload || {}) as Record<string, any>;
  const imObj = (payload.imItem && typeof payload.imItem === "object" ? payload.imItem : payload) as Record<string, any>;
  const inferredBldUuid =
    stripImPrefixFromUuid(wsItem.legacyId) ||
    stripImPrefixFromUuid(imObj.id) ||
    stripImPrefixFromUuid(imObj.buildingId);
  const rawVerifiedBld = String(wsItem.buildingId || imObj.buildingId || inferredBldUuid || "").trim();
  const hasVerifiedBuildingId = Boolean(rawVerifiedBld && isStrictUuid(rawVerifiedBld));
  const preferredId = String(imObj.id || wsItem.legacyId || wsItem.id);
  const preferredBldId = rawVerifiedBld || String(wsItem.legacyId || wsItem.id);
  const imAliasIds = buildImAliasSet([
    wsItem.id,
    wsItem.buildingId,
    wsItem.legacyId,
    imObj.id,
    imObj.buildingId,
    inferredBldUuid,
  ]);
  let idx = -1;
  let prevItem: ImSummaryItem | undefined;
  for (let i = 0; i < imList.length; i++) {
    const im = imList[i];
    if (
      imAliasIds.has(im.id) ||
      (im.canonicalId && imAliasIds.has(im.canonicalId)) ||
      (im.buildingId && imAliasIds.has(im.buildingId)) ||
      (im.legacyId && imAliasIds.has(im.legacyId))
    ) {
      if (idx < 0) {
        idx = i;
        prevItem = im;
      }
    }
  }
  for (let i = imList.length - 1; i >= 0; i--) {
    const im = imList[i];
    if (
      imAliasIds.has(im.id) ||
      (im.canonicalId && imAliasIds.has(im.canonicalId)) ||
      (im.buildingId && imAliasIds.has(im.buildingId)) ||
      (im.legacyId && imAliasIds.has(im.legacyId))
    ) {
      imList.splice(i, 1);
    }
  }
  const prevPhotos = prevItem?.photos;
  const photos = normalizeSummaryPhotoList(imObj.photos ?? payload.photos) || prevPhotos;
  const resolvedExpectedRentRoll =
    (Array.isArray(imObj.expectedRentRoll) && imObj.expectedRentRoll.length > 0 && imObj.expectedRentRoll) ||
    (Array.isArray(imObj.expected_rent_roll) && imObj.expected_rent_roll.length > 0 && imObj.expected_rent_roll) ||
    (Array.isArray(payload.expectedRentRoll) && payload.expectedRentRoll.length > 0 && payload.expectedRentRoll) ||
    (Array.isArray(payload.expected_rent_roll) && payload.expected_rent_roll.length > 0 && payload.expected_rent_roll) ||
    (prevItem as any)?.expectedRentRoll;
  const resolvedExpectedRentRollMeta =
    imObj.expectedRentRollMeta ??
    imObj.expected_rent_roll_meta ??
    payload.expectedRentRollMeta ??
    payload.expected_rent_roll_meta ??
    (prevItem as any)?.expectedRentRollMeta;
  const resolvedPnus =
    (Array.isArray(imObj.pnus) && imObj.pnus.length > 0 && imObj.pnus) ||
    (Array.isArray(payload.pnus) && payload.pnus.length > 0 && payload.pnus) ||
    (prevItem as any)?.pnus;
  const resolvedBrokerExtras =
    imObj.broker_extras ?? imObj.brokerExtras ?? payload.broker_extras ?? payload.brokerExtras ?? (prevItem as any)?.brokerExtras;
  const resolvedExtrasForm = resolveBrokerExtrasForm(
    imObj.brokerExtrasForm ?? payload.brokerExtrasForm,
    resolvedBrokerExtras,
    (prevItem as any)?.brokerExtrasForm
  );
  const resolvedAxiosHighlights = resolveCanonicalAxiosHighlights(
    imObj.axiosHighlights,
    imObj.axios_highlights,
    payload.axiosHighlights,
    payload.axios_highlights,
    prevItem?.axiosHighlights
  );
  const canonicalSpatial = resolveCanonicalPnuAndParcels(imObj, payload, prevItem);
  const canonicalCoords = resolveCanonicalCoords(imObj, payload, prevItem);
  const resolvedPnu = canonicalSpatial.pnu;
  const resolvedLat = canonicalCoords?.lat;
  const resolvedLng = canonicalCoords?.lng;
  const canonicalRentRoll = resolveCanonicalRentRoll([imObj, payload, prevItem]);
  const mapped: ImSummaryItem = {
    ...(prevItem || ({} as any)),
    ...imObj,
    ...(canonicalRentRoll ? { rentRoll: canonicalRentRoll } : {}),
    ...(resolvedAxiosHighlights ? { axiosHighlights: resolvedAxiosHighlights } : {}),
    ...(photos ? { photos } : {}),
    ...(resolvedExpectedRentRoll ? { expectedRentRoll: resolvedExpectedRentRoll } : {}),
    ...(resolvedExpectedRentRollMeta ? { expectedRentRollMeta: resolvedExpectedRentRollMeta } : {}),
    ...(resolvedPnu ? { pnu: resolvedPnu } : {}),
    ...(resolvedLat !== undefined && resolvedLng !== undefined
      ? { lat: resolvedLat, lng: resolvedLng }
      : {}),
    ...(resolvedPnus || canonicalSpatial.pnus ? { pnus: resolvedPnus || canonicalSpatial.pnus } : {}),
    ...(canonicalSpatial.parcels ? { parcels: canonicalSpatial.parcels } : {}),
    ...(resolvedBrokerExtras ? { brokerExtras: resolvedBrokerExtras } : {}),
    ...(resolvedExtrasForm ? { brokerExtrasForm: resolvedExtrasForm } : {}),
    id: preferredId,
    canonicalId: wsItem.id,
    legacyId: wsItem.legacyId,
    buildingId: preferredBldId,
    hasVerifiedBuildingId,
    title: String(imObj.title || wsItem.title || "매물 IM"),
    address: String(imObj.address || wsItem.address || "서울시 핵심 상권"),
    ...(imObj.investmentPosture || imObj.investment_posture || imObj.posture || payload.investmentPosture
      ? {
          investmentPosture: String(
            imObj.investmentPosture ?? imObj.investment_posture ?? imObj.posture ?? payload.investmentPosture,
          ),
        }
      : {}),
    ...(imObj.handoverNote || imObj.handover_note || payload.handoverNote || payload.handover_note
      ? {
          handoverNote: String(
            imObj.handoverNote ?? imObj.handover_note ?? payload.handoverNote ?? payload.handover_note,
          ),
        }
      : {}),
    askingPriceManwon: Number(imObj.askingPriceManwon ?? 0),
    grossYieldPct: Number(imObj.grossYieldPct ?? 0),
    status: wsItem.status === "published" || wsItem.status === "sent" ? "published" : "draft",
    versionLabel: wsItem.status === "published" ? `v${wsItem.version} 공개 중 ★` : `v${wsItem.version} 작성 중`,
    updatedAt: formatRelativeTime(wsItem.updatedAt),
    updatedAtIso: wsItem.updatedAt,
    ...(typeof wsItem.version === "number" ? { version: wsItem.version } : {}),
    hasUnpublishedEdits: Boolean(payload.hasUnpublishedEdits ?? imObj.hasUnpublishedEdits),
    correctionNotice: wsItem.correctionNotice ?? imObj.correctionNotice ?? null,
    brokerName: cleanBrokerField(imObj.brokerName, brokerProfile?.displayName),
    brokerageName: cleanBrokerField(imObj.brokerageName, brokerProfile?.company),
    brokerPhone: cleanBrokerField(imObj.brokerPhone, brokerProfile?.phone),
  } as ImSummaryItem;
  if (idx >= 0) imList.splice(Math.min(idx, imList.length), 0, mapped);
  else imList.unshift(mapped);
}

export function mergeQuickRecordIntoLists(
  qRec: any,
  userId: string,
  dealcards: Array<Record<string, any>>,
  imList: ImSummaryItem[],
  sentBuildingIds: Set<string>,
  brokerProfile: BrokerProfileMeta | null
) {
  const existingDcIdx = dealcards.findIndex((dc) => dc.id === qRec.buildingId);
  const existingDc = existingDcIdx >= 0 ? dealcards[existingDcIdx] : undefined;
  const isSent = sentBuildingIds.has(qRec.buildingId) || isDealCardSent(qRec.buildingId);
  const normalizedQuickCard4 = normalizeDealCardCopy(qRec.card4, { fillHeadline: true });
  const fallbackQuickCandidates =
    (!normalizedQuickCard4.pointCandidates || normalizedQuickCard4.pointCandidates.length === 0) &&
    Array.isArray(existingDc?.card4?.pointCandidates) &&
    existingDc.card4.pointCandidates.length > 0
      ? existingDc.card4.pointCandidates
      : undefined;
  const quickGenSource = classifyDealCardOriginGroup({ card4: normalizedQuickCard4 });
  const mappedDc = {
    id: qRec.buildingId,
    title: `${qRec.card4.region} ${qRec.card4.use}`.trim(),
    region: qRec.card4.region,
    use: qRec.card4.use,
    priceBand: qRec.card4.priceBand,
    status: (isSent ? "sent" : "draft") as "draft" | "sent",
    updatedAt: formatRelativeTime(qRec.updatedAt),
    updatedAtIso: typeof qRec.updatedAt === "string" ? qRec.updatedAt : undefined,
    hasUnpublishedEdits: false,
    card4: {
      ...normalizedQuickCard4,
      ...(fallbackQuickCandidates ? { pointCandidates: fallbackQuickCandidates } : {}),
      generationSource: quickGenSource as DealCardGenerationSource,
    },
    ...(normalizedQuickCard4.pairedMemoId ? { pairedMemoId: normalizedQuickCard4.pairedMemoId } : {}),
    generationSource: quickGenSource as DealCardGenerationSource,
  };
  if (existingDcIdx >= 0) {
    dealcards[existingDcIdx] = mappedDc;
  } else {
    dealcards.unshift(mappedDc);
  }

  const existingImIdx = imList.findIndex(
    (im) => im.id === qRec.documentId || im.buildingId === qRec.buildingId
  );
  const qDocBody = ((qRec as any).docBody || qRec.fullDocBody || {}) as Record<string, any>;
  const qSsot = (qDocBody.ssot_summary || {}) as Record<string, any>;
  const qPhotos = normalizeSummaryPhotoList(
    (Array.isArray(qDocBody.photos_v2) && qDocBody.photos_v2.length > 0 && qDocBody.photos_v2) ||
      (Array.isArray(qDocBody.photos) && qDocBody.photos.length > 0 && qDocBody.photos) ||
      qRec.basicImDoc?.facts?.photos
  );
  const resolvedQuickExpectedRentRoll =
    (Array.isArray(qRec.expectedRentRoll) && qRec.expectedRentRoll.length > 0 && qRec.expectedRentRoll) ||
    (Array.isArray(qRec.expected_rent_roll) && qRec.expected_rent_roll.length > 0 && qRec.expected_rent_roll) ||
    (Array.isArray(qDocBody.expected_rent_roll) && qDocBody.expected_rent_roll.length > 0 && qDocBody.expected_rent_roll) ||
    (Array.isArray(qDocBody.expectedRentRoll) && qDocBody.expectedRentRoll.length > 0 && qDocBody.expectedRentRoll) ||
    undefined;
  const resolvedQuickExpectedRentRollMeta =
    qRec.expectedRentRollMeta ??
    qRec.expected_rent_roll_meta ??
    qDocBody.expected_rent_roll_meta ??
    qDocBody.expectedRentRollMeta ??
    undefined;
  const resolvedQuickPnus =
    (Array.isArray(qRec.pnus) && qRec.pnus.length > 0 && qRec.pnus) ||
    (Array.isArray(qRec.specs?.pnus) && qRec.specs.pnus.length > 0 && qRec.specs.pnus) ||
    (Array.isArray(qSsot.pnus) && qSsot.pnus.length > 0 && qSsot.pnus) ||
    (Array.isArray(qDocBody.pnus) && qDocBody.pnus.length > 0 && qDocBody.pnus) ||
    undefined;
  const resolvedQuickBrokerExtras =
    qRec.broker_extras ?? qRec.brokerExtras ?? qDocBody.broker_extras ?? qDocBody.brokerExtras ?? undefined;
  const resolvedQuickBrokerExtrasForm = resolveBrokerExtrasForm(
    qRec.brokerExtrasForm,
    resolvedQuickBrokerExtras
  );
  const qCanonicalCoords = resolveCanonicalCoords(qRec, qSsot, qDocBody);
  const qCanonicalSpatial = resolveCanonicalPnuAndParcels(qRec, qRec.specs, qSsot, qDocBody);
  const mappedIm: ImSummaryItem = {
    id: qRec.documentId,
    buildingId: qRec.buildingId,
    title: qRec.buildingName || `${qRec.card4.region} ${qRec.card4.use}`.trim(),
    address: qRec.address,
    askingPriceManwon: qRec.askingPriceManwon,
    grossYieldPct: Number(qRec.basicImDoc?.facts?.valuation?.grossYieldPct || 0),
    status: qRec.ownerId === userId ? "published" : "draft",
    versionLabel: qRec.ownerId === userId ? "v1 생성 완료" : "v1 작성 중",
    updatedAt: formatRelativeTime(qRec.updatedAt),
    updatedAtIso: typeof qRec.updatedAt === "string" ? qRec.updatedAt : undefined,
    hasUnpublishedEdits: false,
    rentRoll: qRec.rentRoll,
    ...(resolvedQuickExpectedRentRoll ? { expectedRentRoll: resolvedQuickExpectedRentRoll } : {}),
    ...(resolvedQuickExpectedRentRollMeta ? { expectedRentRollMeta: resolvedQuickExpectedRentRollMeta } : {}),
    ...(resolvedQuickPnus ? { pnus: resolvedQuickPnus } : {}),
    ...(resolvedQuickBrokerExtras ? { brokerExtras: resolvedQuickBrokerExtras } : {}),
    ...(resolvedQuickBrokerExtrasForm ? { brokerExtrasForm: resolvedQuickBrokerExtrasForm } : {}),
    ...(qPhotos ? { photos: qPhotos } : {}),
    investmentPosture: qRec.posture || "core_income",
    gfaSqm: qRec.specs?.gfaSqm ? String(qRec.specs.gfaSqm) : undefined,
    landAreaSqm: qRec.specs?.landAreaSqm ? String(qRec.specs.landAreaSqm) : undefined,
    zoning: qRec.specs?.zoning || undefined,
    completionDate: qRec.specs?.completionDate || undefined,
    handoverNote: qRec.specs?.handoverNote || undefined,
    axiosHighlights: resolveCanonicalAxiosHighlights(
      (qRec.docBody as any)?.axiosHighlights,
      (qRec.docBody as any)?.axios_highlights,
      qDocBody.axiosHighlights,
      qDocBody.axios_highlights
    ),
    brokerName: cleanBrokerField(qRec.brokerProfile?.displayName || qRec.basicImDoc?.facts?.brokerOffice?.representative, brokerProfile?.displayName),
    brokerageName: cleanBrokerField(qRec.brokerProfile?.company || qRec.basicImDoc?.facts?.brokerOffice?.name, brokerProfile?.company),
    brokerPhone: cleanBrokerField(qRec.brokerProfile?.phone || qRec.basicImDoc?.facts?.brokerOffice?.phone, brokerProfile?.phone),
    pnu: qCanonicalSpatial.pnu,
    lat: qCanonicalCoords?.lat,
    lng: qCanonicalCoords?.lng,
    floorsAbove: qRec.floorsAbove ?? qRec.specs?.floorsAbove ?? qSsot.floors_above ?? undefined,
    floorsBelow: qRec.floorsBelow ?? qRec.specs?.floorsBelow ?? qSsot.floors_below ?? undefined,
    bcrPct: qRec.specs?.bcrPct ?? qSsot.bcr_pct ?? undefined,
    farPct: qRec.specs?.farPct ?? qSsot.far_pct ?? undefined,
    parkingTotal: qRec.specs?.parkingSpaces ?? qSsot.parking_total ?? qSsot.parking_count ?? undefined,
    elevatorCount: qRec.specs?.elevators ?? qSsot.elevator_count ?? undefined,
    officialLandPricePerSqm: qRec.officialLandPricePerSqm ?? qRec.specs?.officialLandPricePerSqm ?? qSsot.official_land_price_per_sqm ?? undefined,
    parcels: qRec.parcels ?? qRec.specs?.parcels ?? qSsot.parcels ?? qDocBody.parcels ?? undefined,
    mainPurpose: qRec.specs?.mainPurpose || qSsot.main_usage || qRec.card4.use || undefined,
    closingLine: qRec.closingLine || qRec.specs?.closingLine || qSsot.closing_line || qDocBody.closingLine || undefined,
  } as ImSummaryItem;
  if (existingImIdx >= 0) imList[existingImIdx] = mappedIm;
  else imList.unshift(mappedIm);
}

export function mapDocumentRowToImSummary(
  d: any,
  buildings: any[],
  realPhotosByBuildingId: Map<string, any[]>
): ImSummaryItem {
  const ssotSummary = d.ssot_summary || d.body?.ssot_summary || {};
  const bld = buildings.find((b) => b.id === d.building_id);
  const layers = (bld?.layers as Record<string, any>) || {};
  const askingPriceManwon = Number(ssotSummary.asking_price_manwon || layers.deal_terms?.asking_price_manwon) || 0;
  const versionNo = Number(d.version_no ?? d.body?.version_no ?? 1);
  const isPublished = d.status === "published" || d.status === "broker_reviewed";
  const normalizedDocRentRoll = resolveCanonicalRentRoll([d, d.body], {
    idPrefix: `r-db-${d.id}`,
  });

  const rawPosture =
    ssotSummary.investment_posture ||
    d.investment_posture ||
    d.body?.investment_posture ||
    (String(bld?.asset_type || d.title || "").includes("나대지") ? "development" : "core_income");

  let grossYieldPct = 0;
  if (rawPosture !== "owner_occupied" && rawPosture !== "development") {
    const explicitGross = Number(ssotSummary.gross_yield_pct);
    const explicitCap = Number(ssotSummary.cap_rate_pct);
    const explicitYield =
      Number.isFinite(explicitGross) && explicitGross > 0
        ? explicitGross
        : Number.isFinite(explicitCap) && explicitCap > 0
        ? explicitCap
        : 0;
    if (explicitYield > 0) {
      grossYieldPct = Math.round(explicitYield * 100) / 100;
    } else if (normalizedDocRentRoll && normalizedDocRentRoll.length > 0 && askingPriceManwon > 0) {
      const totals = normalizedDocRentRoll.reduce(
        (acc, r) => (r.status === "occupied" ? { dep: acc.dep + r.depositManwon, mon: acc.mon + r.monthlyRentManwon } : acc),
        { dep: 0, mon: 0 }
      );
      if (totals.mon > 0) {
        const netInvestment =
          totals.dep > 0 && askingPriceManwon > totals.dep
            ? askingPriceManwon - totals.dep
            : askingPriceManwon;
        grossYieldPct = Math.round((((totals.mon * 12) / Math.max(netInvestment, 1)) * 100) * 100) / 100;
      }
    }
  }

  const brokerContact = d.broker_contact ?? d.body?.broker_contact;
  const photos =
    normalizeSummaryPhotoList(d.photos_v2 ?? d.photos ?? d.body?.photos_v2 ?? d.body?.photos) ||
    (d.building_id ? realPhotosByBuildingId.get(d.building_id) : undefined);
  const rawDocExpectedRentRoll =
    d.expected_rent_roll ??
    d.body?.expected_rent_roll ??
    d.expectedRentRoll ??
    d.body?.expectedRentRoll ??
    ssotSummary.expected_rent_roll;
  const resolvedDocExpectedRentRoll =
    Array.isArray(rawDocExpectedRentRoll) && rawDocExpectedRentRoll.length > 0
      ? rawDocExpectedRentRoll
      : undefined;
  const resolvedDocExpectedRentRollMeta =
    d.expected_rent_roll_meta ??
    d.body?.expected_rent_roll_meta ??
    d.expectedRentRollMeta ??
    d.body?.expectedRentRollMeta ??
    undefined;
  const resolvedDocPnus =
    (Array.isArray(d.pnus) && d.pnus.length > 0 && d.pnus) ||
    (Array.isArray(d.body?.pnus) && d.body.pnus.length > 0 && d.body.pnus) ||
    (Array.isArray(ssotSummary.pnus) && ssotSummary.pnus.length > 0 && ssotSummary.pnus) ||
    undefined;
  const resolvedDocBrokerExtras =
    d.broker_extras ??
    d.body?.broker_extras ??
    d.brokerExtras ??
    d.body?.brokerExtras ??
    undefined;
  const resolvedDocBrokerExtrasForm = resolveBrokerExtrasForm(
    d.brokerExtrasForm ?? d.body?.brokerExtrasForm,
    resolvedDocBrokerExtras
  );

  const docCanonicalCoords = resolveCanonicalCoords(ssotSummary, d.body, layers);
  const docCanonicalSpatial = resolveCanonicalPnuAndParcels(ssotSummary, d, d.body, layers);

  return {
    id: d.id,
    documentId: d.id,
    buildingId: d.building_id,
    title: d.title || `${bld?.area_signal || "매물"} ${bld?.asset_type || "IM"}`.trim(),
    address: ssotSummary.address || layers.asset_identity?.address || bld?.area_signal || "서울시 핵심 상권",
    askingPriceManwon,
    grossYieldPct,
    status: isPublished ? "published" : "draft",
    versionLabel: isPublished ? `v${versionNo} 공개 중 ★` : `v${versionNo} 작성 중`,
    updatedAt: formatRelativeTime(d.updated_at || d.created_at),
    updatedAtIso:
      typeof (d.updated_at || d.created_at) === "string"
        ? String(d.updated_at || d.created_at)
        : undefined,
    hasUnpublishedEdits: Boolean(d.body?.hasUnpublishedEdits ?? d.hasUnpublishedEdits),
    rentRoll: normalizedDocRentRoll && normalizedDocRentRoll.length > 0 ? normalizedDocRentRoll : undefined,
    ...(resolvedDocExpectedRentRoll ? { expectedRentRoll: resolvedDocExpectedRentRoll } : {}),
    ...(resolvedDocExpectedRentRollMeta ? { expectedRentRollMeta: resolvedDocExpectedRentRollMeta } : {}),
    ...(resolvedDocPnus ? { pnus: resolvedDocPnus } : {}),
    ...(resolvedDocBrokerExtras ? { brokerExtras: resolvedDocBrokerExtras } : {}),
    ...(resolvedDocBrokerExtrasForm ? { brokerExtrasForm: resolvedDocBrokerExtrasForm } : {}),
    ...(photos && photos.length > 0 ? { photos } : {}),
    investmentPosture: rawPosture,
    gfaSqm: ssotSummary.total_gross_area_sqm ? String(ssotSummary.total_gross_area_sqm) : undefined,
    landAreaSqm: ssotSummary.land_area_sqm ? String(ssotSummary.land_area_sqm) : undefined,
    zoning: ssotSummary.zoning || undefined,
    completionDate: ssotSummary.completion_date || undefined,
    handoverNote: d.handover_note || d.body?.handover_note || ssotSummary.handover_note || undefined,
    axiosHighlights: resolveCanonicalAxiosHighlights(
      d.axiosHighlights,
      d.axios_highlights,
      d.body?.axiosHighlights,
      d.body?.axios_highlights
    ),
    brokerName: cleanBrokerField(brokerContact?.brokerName || brokerContact?.name),
    brokerageName: cleanBrokerField(brokerContact?.brokerageName || brokerContact?.company),
    brokerPhone: cleanBrokerField(brokerContact?.brokerPhone || brokerContact?.phone),
    pnu: docCanonicalSpatial.pnu,
    lat: docCanonicalCoords?.lat,
    lng: docCanonicalCoords?.lng,
    floorsAbove: ssotSummary.floors_above !== undefined ? Number(ssotSummary.floors_above) : layers.building_register?.floors_above,
    floorsBelow: ssotSummary.floors_below !== undefined ? Number(ssotSummary.floors_below) : layers.building_register?.floors_below,
    bcrPct: ssotSummary.bcr_pct !== undefined ? Number(ssotSummary.bcr_pct) : layers.building_register?.bcr_pct,
    farPct: ssotSummary.far_pct !== undefined ? Number(ssotSummary.far_pct) : layers.building_register?.far_pct,
    parkingTotal: ssotSummary.parking_total ?? ssotSummary.parking_count ?? undefined,
    elevatorCount: ssotSummary.elevator_count ?? undefined,
    officialLandPricePerSqm: ssotSummary.official_land_price_per_sqm ?? ssotSummary.official_land_price_krw ?? undefined,
    parcels: ssotSummary.parcels ?? d.parcels ?? d.body?.parcels ?? undefined,
    mainPurpose: ssotSummary.main_usage || ssotSummary.asset_type || bld?.asset_type || undefined,
    closingLine: ssotSummary.closing_line || brokerContact?.closingLine || d.body?.closingLine || undefined,
    ...(d.body?.memo_deposit_hint
      ? { memoDepositHint: d.body.memo_deposit_hint }
      : {}),
    ...(typeof d.body?.estimated_monthly_mgmt_fee_manwon === "number" &&
    d.body.estimated_monthly_mgmt_fee_manwon > 0
      ? { estimatedMonthlyMgmtFeeManwon: d.body.estimated_monthly_mgmt_fee_manwon }
      : {}),
  } as ImSummaryItem;
}
