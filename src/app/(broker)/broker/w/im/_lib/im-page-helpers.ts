import { formatPriceRange } from "@/lib/deal-card/price-band";
import { toListTime } from "@/lib/workspace/list-date";
import {
  readScopedWorkspaceJson,
  writeScopedWorkspaceJson,
} from "@/lib/workspace/storage-namespace";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import {
  IM_STORAGE_KEY,
  SAMPLE_SEED_IDS,
  inferPhotoCategoryFromFilename,
  isRealUploadedPhotoUrl,
  resolveKnownTestAssetUrl,
  sortImWorkspaceItems,
  type ImListItem,
  type ImPhotoEntry,
} from "../_components/im-workspace-types";

export function stripVolatileAutosaveFields(
  item: ImListItem | undefined
): Omit<ImListItem, "updatedAt" | "updatedAtIso" | "isDirty"> | undefined {
  if (!item) return undefined;
  const { updatedAt: _u1, updatedAtIso: _u2, isDirty: _d, ...rest } = item;
  void _u1;
  void _u2;
  void _d;
  return rest;
}

export function mintUniqueFreshImIds(): {
  id: string;
  buildingId: string;
  suffix: string;
} {
  const suffix =
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return {
    id: `im-doc-fresh-${suffix}`,
    buildingId: `bld-fresh-${suffix}`,
    suffix,
  };
}

export function mintDuplicateImIds(sourceBuildingId?: string | null): {
  id: string;
  buildingId: string;
  suffix: string;
} {
  const suffix =
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const rawBid = String(sourceBuildingId || "").trim();
  const isSharedOrFresh =
    SAMPLE_SEED_IDS.has(rawBid) ||
    rawBid.startsWith("bld-fresh-") ||
    rawBid.startsWith("im-doc-fresh-");
  return {
    id: `im-doc-${suffix}`,
    buildingId: isSharedOrFresh || !rawBid ? `bld-dup-${suffix}` : `bld-dup-${suffix}`,
    suffix,
  };
}

export function stripImPhotoDataUrlsForQuota(
  list: ImListItem[],
  keepActiveId?: string
): ImListItem[] {
  return list.map((it) => {
    if (keepActiveId && it.id === keepActiveId) return it;
    if (!Array.isArray(it.photos) || it.photos.length === 0) return it;
    return {
      ...it,
      photos: it.photos.map((pe) => {
        const directRealUrl =
          pe.url && isRealUploadedPhotoUrl(pe.url) && !pe.url.startsWith("data:")
            ? pe.url
            : undefined;
        const fallbackUrl =
          directRealUrl ||
          (pe.url && !pe.url.startsWith("data:")
            ? resolveKnownTestAssetUrl(pe.url) || pe.url
            : resolveKnownTestAssetUrl(pe.name));
        const directRealPreview =
          pe.previewUrl &&
          isRealUploadedPhotoUrl(pe.previewUrl) &&
          !pe.previewUrl.startsWith("data:")
            ? pe.previewUrl
            : undefined;
        const fallbackPreview =
          directRealPreview ||
          (pe.previewUrl && !pe.previewUrl.startsWith("data:")
            ? resolveKnownTestAssetUrl(pe.previewUrl) || pe.previewUrl
            : fallbackUrl);
        return {
          ...(pe.id ? { id: pe.id } : {}),
          name: pe.name,
          category: pe.category,
          caption: pe.caption,
          ...(fallbackUrl ? { url: fallbackUrl } : {}),
          ...(fallbackPreview ? { previewUrl: fallbackPreview } : {}),
        };
      }),
    };
  });
}

export function hydrateImItemPhotosState(item: ImListItem): {
  entries: ImPhotoEntry[];
  names: string[];
} {
  if (Array.isArray(item.photos) && item.photos.length > 0) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const entries: ImPhotoEntry[] = item.photos.map((p: any, idx: number) => {
      const name = p.name || p.caption || `현장 사진 ${idx + 1}`;
      const directRealUrl = isRealUploadedPhotoUrl(p.url)
        ? p.url
        : isRealUploadedPhotoUrl(p.previewUrl)
          ? p.previewUrl
          : undefined;
      const healedKnownUrl = directRealUrl
        ? undefined
        : resolveKnownTestAssetUrl(p.url) ||
          resolveKnownTestAssetUrl(p.previewUrl) ||
          resolveKnownTestAssetUrl(name);
      const persistentUrl =
        directRealUrl ||
        healedKnownUrl ||
        (p.url && !String(p.url).startsWith("data:") ? p.url : undefined) ||
        p.dataUrl;
      const resolvedPreview =
        p.dataUrl || directRealUrl || healedKnownUrl || p.previewUrl || p.url;
      return {
        id: p.id || `photo-item-${item.id}-${idx}-${name}`,
        name,
        url: persistentUrl || resolvedPreview,
        previewUrl: resolvedPreview,
        dataUrl: p.dataUrl,
        category: p.category || (idx === 0 ? "exterior" : "interior"),
        caption: p.caption || `현장 사진 ${idx + 1}`,
      };
    });
    return {
      entries,
      names:
        item.photoNames && item.photoNames.length > 0
          ? item.photoNames
          : entries.map((p) => p.name),
    };
  }

  if (Array.isArray(item.photoNames) && item.photoNames.length > 0) {
    const entries: ImPhotoEntry[] = item.photoNames
      .map((name, idx) => {
        const inferred = inferPhotoCategoryFromFilename(name, idx);
        const resolvedUrl = resolveKnownTestAssetUrl(name);
        if (!resolvedUrl) return null;
        return {
          id: `photo-item-${item.id}-${idx}-${name}`,
          name,
          url: resolvedUrl,
          previewUrl: resolvedUrl,
          category: inferred.category,
          caption: inferred.caption,
        } as ImPhotoEntry;
      })
      .filter((pe): pe is ImPhotoEntry => Boolean(pe));
    return {
      entries,
      names: entries.map((pe) => pe.name),
    };
  }

  return { entries: [], names: [] };
}

export function syncSavedImToLocalStorageAndDealcards(params: {
  activeUid: string | null;
  draftItem: Omit<ImListItem, "updatedAt" | "updatedAtIso" | "isDirty">;
  targetBid: string;
  persistImItems: (next: ImListItem[], explicitUserId?: string | null) => void;
}): void {
  const { activeUid, draftItem, targetBid, persistImItems } = params;
  const imParsed = readScopedWorkspaceJson<ImListItem[]>(IM_STORAGE_KEY, activeUid, []);
  if (Array.isArray(imParsed) && imParsed.length > 0) {
    const cleanedIm = imParsed
      .filter(
        (it: ImListItem) =>
          !(it?.ownerUserId && activeUid && it.ownerUserId !== activeUid)
      )
      .map((it: ImListItem) =>
        it.id === draftItem.id
          ? {
              ...it,
              ...(activeUid ? { ownerUserId: activeUid } : {}),
              isDirty: false,
              ...(it.hasUnpublishedEdits || draftItem.hasUnpublishedEdits
                ? { hasUnpublishedEdits: true }
                : {}),
            }
          : it
      );
    persistImItems(cleanedIm, activeUid);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dcParsed = readScopedWorkspaceJson<any[]>("credeal-w-dealcards-v5", activeUid, []);
  if (Array.isArray(dcParsed) && dcParsed.length > 0) {
    const nextBand =
      draftItem.askingPriceManwon && draftItem.askingPriceManwon > 0
        ? formatPriceRange(draftItem.askingPriceManwon * 10000)
        : undefined;
    const nextDc = dcParsed
      .filter(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (dc: any) => !(dc?.ownerUserId && activeUid && dc.ownerUserId !== activeUid)
      )
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((dc: any) => {
        if (dc.id !== targetBid) return dc;
        return {
          ...dc,
          ...(activeUid ? { ownerUserId: activeUid } : {}),
          ...(nextBand
            ? {
                priceBand: nextBand,
                card4: dc.card4 ? { ...dc.card4, priceBand: nextBand } : dc.card4,
              }
            : {}),
          isDirty: false,
        };
      });
    writeScopedWorkspaceJson("credeal-w-dealcards-v5", activeUid, nextDc);
  }
}

export function applyImItemPatchToList(params: {
  prev: ImListItem[];
  targetId: string;
  patch: Partial<ImListItem>;
  ownerUserId: string | null;
}): ImListItem[] {
  const { prev, targetId, patch, ownerUserId } = params;
  return prev.map((it) => {
    if (it.id !== targetId) return it;
    const nextPrice = patch.askingPriceManwon ?? it.askingPriceManwon ?? 0;
    const nextRentRoll = patch.rentRoll ?? it.rentRoll ?? [];
    const depSum =
      Math.round(
        nextRentRoll.reduce(
          (s, r) =>
            s +
            (r.status !== "vacant" && r.status !== "owner"
              ? Number(r.depositManwon || 0)
              : 0),
          0
        ) * 10
      ) / 10;
    const rentSum =
      Math.round(
        nextRentRoll.reduce(
          (s, r) =>
            s +
            (r.status !== "vacant" && r.status !== "owner"
              ? Number(r.monthlyRentManwon || 0)
              : 0),
          0
        ) * 10
      ) / 10;
    const netInv = nextPrice - depSum;
    const nextYield =
      netInv > 0 && rentSum > 0
        ? Number((((rentSum * 12) / netInv) * 100).toFixed(2))
        : patch.grossYieldPct !== undefined
          ? patch.grossYieldPct
          : patch.rentRoll !== undefined
            ? 0
            : it.grossYieldPct ?? 0;
    const nextHasUnpublishedEdits =
      patch.hasUnpublishedEdits !== undefined
        ? patch.hasUnpublishedEdits
        : it.status === "published"
          ? true
          : it.hasUnpublishedEdits;
    const nowIso = new Date().toISOString();
    return {
      ...it,
      ...patch,
      ...(ownerUserId ? { ownerUserId } : {}),
      grossYieldPct: nextYield,
      updatedAt: nowIso,
      updatedAtIso: nowIso,
      isDirty: patch.isDirty ?? true,
      ...(nextHasUnpublishedEdits !== undefined
        ? { hasUnpublishedEdits: nextHasUnpublishedEdits }
        : {}),
    };
  });
}

export function reconcileServerImListWithLocal(params: {
  serverList: ImListItem[];
  baseLocal: ImListItem[];
  uid: string | null;
  inFlightDeletedIds: Set<string>;
  currentSelectedId: string;
}): {
  sortedNext: ImListItem[];
  nextSelectedId: string;
  unchangedForSilentPull: boolean;
  selectedFingerprintSame: boolean;
  currentSelectedNext: ImListItem | undefined;
} {
  const { serverList, baseLocal, uid, inFlightDeletedIds, currentSelectedId } = params;
  let nextSelectedId = currentSelectedId;
  const serverIds = new Set(serverList.map((s) => s.id));
  const serverBuildingIds = new Set(serverList.map((s) => s.buildingId).filter(Boolean));
  const localById = new Map(baseLocal.map((l) => [l.id, l]));
  const localByBuildingId = new Map(
    baseLocal.filter((l) => Boolean(l.buildingId)).map((l) => [l.buildingId, l])
  );
  const matchedLocalIds = new Set<string>();
  const nextList: ImListItem[] = [];

  for (const srv of serverList) {
    if (
      inFlightDeletedIds.has(srv.id) ||
      (srv.buildingId && inFlightDeletedIds.has(srv.buildingId))
    ) {
      continue;
    }
    const loc =
      localById.get(srv.id) ||
      (srv.buildingId ? localByBuildingId.get(srv.buildingId) : undefined);
    if (loc) {
      matchedLocalIds.add(loc.id);
    }
    const srvTime =
      Date.parse(srv.updatedAtIso || "") || (toListTime(srv.updatedAt || "") ?? 0);
    const locTime =
      Date.parse(loc?.updatedAtIso || "") || (toListTime(loc?.updatedAt || "") ?? 0);
    const keepLocal = Boolean(
      loc &&
        (loc.isDirty || loc.hasUnpublishedEdits || (srvTime > 0 && locTime > srvTime))
    );
    if (!keepLocal && loc && loc.id === nextSelectedId && srv.id !== loc.id) {
      nextSelectedId = srv.id;
    }
    nextList.push(keepLocal ? loc! : { ...srv, ...(uid ? { ownerUserId: uid } : {}) });
  }

  for (const loc of baseLocal) {
    const alreadyMatched =
      matchedLocalIds.has(loc.id) ||
      serverIds.has(loc.id) ||
      Boolean(loc.buildingId && serverBuildingIds.has(loc.buildingId));
    if (
      !alreadyMatched &&
      !SAMPLE_SEED_IDS.has(loc.id) &&
      !SAMPLE_SEED_IDS.has(loc.buildingId || "")
    ) {
      nextList.push(loc);
    }
  }

  const sortedNext = sortImWorkspaceItems(nextList);
  const currentSelectedPrev = baseLocal.find((it) => it.id === nextSelectedId);
  const currentSelectedNext = sortedNext.find((it) => it.id === nextSelectedId);
  const prevListKey = baseLocal
    .map(
      (it) =>
        `${it.id}:${it.buildingId || ""}:${it.status}:${it.hasUnpublishedEdits ? 1 : 0}`
    )
    .join("|");
  const nextListKey = sortedNext
    .map(
      (it) =>
        `${it.id}:${it.buildingId || ""}:${it.status}:${it.hasUnpublishedEdits ? 1 : 0}`
    )
    .join("|");
  const selectedFingerprintSame =
    JSON.stringify(stripVolatileAutosaveFields(currentSelectedPrev)) ===
    JSON.stringify(stripVolatileAutosaveFields(currentSelectedNext));

  return {
    sortedNext,
    nextSelectedId,
    unchangedForSilentPull: prevListKey === nextListKey && selectedFingerprintSame,
    selectedFingerprintSame,
    currentSelectedNext,
  };
}

export function buildImAiPointsRequestBody(params: {
  address: string;
  title: string;
  posture: string;
  askingPriceManwon: number;
  gfaSqm: string;
  landAreaSqm: string;
  zoning: string;
  completionDate: string;
  handoverNote: string;
  rentRoll: RentRollRowItem[];
  totalDepositManwon: number;
  totalRentManwon: number;
  calculatedYield: number;
  bcrPct?: number;
  farPct?: number;
  parkingTotal?: number;
  elevatorCount?: number;
  officialLandPricePerSqm?: number;
  parcels?: unknown[];
}): Record<string, unknown> {
  const {
    address,
    title,
    posture,
    askingPriceManwon,
    gfaSqm,
    landAreaSqm,
    zoning,
    completionDate,
    handoverNote,
    rentRoll,
    totalDepositManwon,
    totalRentManwon,
    calculatedYield,
    bcrPct,
    farPct,
    parkingTotal,
    elevatorCount,
    officialLandPricePerSqm,
    parcels,
  } = params;

  const rentSummary = rentRoll
    .map(
      (r) =>
        `${r.floor} ${r.tenantName ? `${r.tenantName}(${r.use})` : r.use} 보증금 ${
          r.depositManwon || 0
        }만/월세 ${r.monthlyRentManwon || 0}만${
          r.status === "vacant"
            ? " [공실]"
            : r.status === "owner"
              ? " [자가사용]"
              : ""
        }`
    )
    .join(", ")
    .slice(0, 1150);
  const reqTenantNames = Array.from(
    new Set(
      rentRoll
        .map((r) => String(r.tenantName || r.use || "").trim())
        .filter((n) => n.length >= 2 && n !== "공실" && n !== "자가사용")
    )
  ).slice(0, 30);

  return {
    address,
    title,
    posture,
    askingPriceManwon,
    gfaSqm,
    landAreaSqm,
    zoning,
    completionDate,
    rentRollSummary: rentSummary,
    totalDepositManwon,
    totalRentManwon,
    calculatedYieldPct:
      Number.isFinite(calculatedYield) && calculatedYield > 0
        ? Number(calculatedYield.toFixed(2))
        : undefined,
    ...(handoverNote ? { handoverNote } : {}),
    ...(typeof bcrPct === "number" && bcrPct > 0 ? { bcrPct } : {}),
    ...(typeof farPct === "number" && farPct > 0 ? { farPct } : {}),
    ...(typeof parkingTotal === "number" && parkingTotal >= 0
      ? { parkingSpaces: parkingTotal }
      : {}),
    ...(typeof elevatorCount === "number" && elevatorCount >= 0
      ? { elevators: elevatorCount }
      : {}),
    ...(typeof officialLandPricePerSqm === "number" && officialLandPricePerSqm > 0
      ? { officialLandPriceWonSqm: officialLandPricePerSqm }
      : {}),
    ...(Array.isArray(parcels) && parcels.length >= 2
      ? { parcelsCount: parcels.length }
      : {}),
    ...(reqTenantNames.length > 0 ? { tenantNames: reqTenantNames } : {}),
    vacantCount: rentRoll.filter((r) => r.status === "vacant").length,
    ownerUseCount: rentRoll.filter((r) => r.status === "owner").length,
  };
}
