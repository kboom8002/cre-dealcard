import { formatPriceRange } from "@/lib/deal-card/price-band";
import { toListTime } from "@/lib/workspace/list-date";
import {
  readScopedWorkspaceJson,
  writeScopedWorkspaceJson,
} from "@/lib/workspace/storage-namespace";
import { stripImPrefixFromUuid } from "@/domain/im/canonical-im-collection";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import {
  IM_STORAGE_KEY,
  INITIAL_IM_IDS,
  SAMPLE_SEED_IDS,
  inferPhotoCategoryFromFilename,
  isRealUploadedPhotoUrl,
  isSampleSeedImItem,
  resolveKnownTestAssetUrl,
  sortImWorkspaceItems,
  type ImListItem,
  type ImPhotoEntry,
} from "../_components/im-workspace-types";

const VOLATILE_IM_AUTOSAVE_KEYS = new Set([
  "isDirty",
  "versionLabel",
  "publishedBaseline",
  "derivedPreview",
  "previewState",
  "previewLifecycle",
  "basicImSlides",
  "liveNumericFacts",
  "fieldDiffs",
  "scrollY",
  "scrollTop",
  "scrollLeft",
  "scrollPosition",
  "activeTab",
  "activeEditorTab",
  "previewTab",
  "activeSlideFilter",
  "rentRollSubTab",
  "activeRentRollRowId",
  "selectedRowId",
  "selectedUnitId",
  "selection",
  "uiState",
  "uploadProgress",
  "syncProgress",
  "isCompressingPhotos",
  "isDraggingPhotos",
  "isLookingUpAddress",
  "lastSavedAt",
  "lastViewedAt",
  "viewedAt",
  "fetchedAt",
  "displayTimestamp",
  "savedAtLabel",
  "timeAgo",
]);

function isVolatileImKey(key: string): boolean {
  return (
    /^updatedAt/i.test(key) ||
    /^updated_at/i.test(key) ||
    VOLATILE_IM_AUTOSAVE_KEYS.has(key)
  );
}

function isBlobUrl(val: unknown): boolean {
  return typeof val === "string" && val.trim().toLowerCase().startsWith("blob:");
}

function normalizePhotoEntryForAutosave(entry: ImPhotoEntry): ImPhotoEntry {
  const raw = entry as ImPhotoEntry & Record<string, unknown>;
  const persistentUrl =
    typeof raw.url === "string" && raw.url.trim() && !isBlobUrl(raw.url)
      ? raw.url
      : undefined;
  const persistentDataUrl =
    typeof raw.dataUrl === "string" && raw.dataUrl.trim() && !isBlobUrl(raw.dataUrl)
      ? raw.dataUrl
      : undefined;
  const persistentPreviewUrl =
    !persistentUrl &&
    typeof raw.previewUrl === "string" &&
    raw.previewUrl.trim() &&
    !isBlobUrl(raw.previewUrl)
      ? raw.previewUrl
      : undefined;

  return {
    ...(raw.id !== undefined ? { id: raw.id } : {}),
    name: raw.name,
    ...(persistentUrl !== undefined ? { url: persistentUrl } : {}),
    ...(persistentPreviewUrl !== undefined ? { previewUrl: persistentPreviewUrl } : {}),
    ...(persistentDataUrl !== undefined ? { dataUrl: persistentDataUrl } : {}),
    ...(raw.category !== undefined ? { category: raw.category } : {}),
    ...(raw.caption !== undefined ? { caption: raw.caption } : {}),
    ...(raw.fingerprint !== undefined ? { fingerprint: raw.fingerprint } : {}),
    ...(raw.isHero !== undefined ? { isHero: raw.isHero } : {}),
    ...(raw.isCover !== undefined ? { isCover: raw.isCover } : {}),
    ...(raw.role !== undefined ? { role: raw.role } : {}),
    ...(raw.order !== undefined ? { order: raw.order } : {}),
  } as ImPhotoEntry;
}

function normalizeRentRollRowForAutosave(row: RentRollRowItem): RentRollRowItem {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row as unknown as Record<string, unknown>)) {
    if (
      isVolatileImKey(k) ||
      k === "isSelected" ||
      k === "isEditing" ||
      k === "focused" ||
      k === "lastEditedAt"
    ) {
      continue;
    }
    // Preserve explicit null vs explicit 0 vs undefined without coercing
    out[k] = v;
  }
  return out as unknown as RentRollRowItem;
}

export function stripVolatileAutosaveFields(
  item: ImListItem | undefined
): Omit<ImListItem, "updatedAt" | "updatedAtIso" | "isDirty"> | undefined {
  if (!item) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(item as unknown as Record<string, unknown>)) {
    if (isVolatileImKey(k)) continue;
    if (k === "photos" && Array.isArray(v)) {
      out.photos = v.map((p) => normalizePhotoEntryForAutosave(p as ImPhotoEntry));
      continue;
    }
    if ((k === "rentRoll" || k === "expectedRentRoll") && Array.isArray(v)) {
      out[k] = v.map((r) => normalizeRentRollRowForAutosave(r as RentRollRowItem));
      continue;
    }
    if (k === "fieldSources" && v && typeof v === "object" && !Array.isArray(v)) {
      const normalizedSources: Record<string, unknown> = {};
      for (const [sk, sv] of Object.entries(v as Record<string, unknown>)) {
        if (sv && typeof sv === "object" && !Array.isArray(sv)) {
          const { fetchedAt: _f, updatedAt: _u, ...restSrc } = sv as Record<string, unknown>;
          void _f;
          void _u;
          normalizedSources[sk] = restSrc;
        } else {
          normalizedSources[sk] = sv;
        }
      }
      out.fieldSources = normalizedSources;
      continue;
    }
    out[k] = v;
  }
  return out as Omit<ImListItem, "updatedAt" | "updatedAtIso" | "isDirty">;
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
  markDirty?: boolean;
}): ImListItem[] {
  const { prev, targetId, patch, ownerUserId, markDirty } = params;
  const shouldMarkDirty = markDirty ?? patch.isDirty ?? true;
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
        : shouldMarkDirty && it.status === "published"
          ? true
          : it.hasUnpublishedEdits;
    const nowIso = new Date().toISOString();
    return {
      ...it,
      ...patch,
      ...(ownerUserId ? { ownerUserId } : {}),
      grossYieldPct: nextYield,
      ...(shouldMarkDirty
        ? {
            updatedAt: nowIso,
            updatedAtIso: nowIso,
            isDirty: true,
          }
        : {
            isDirty: patch.isDirty ?? it.isDirty ?? false,
          }),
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
  const safeServerList = serverList.filter(
    (s) => !(s.ownerUserId && uid && s.ownerUserId !== uid)
  );
  const safeLocal = baseLocal.filter(
    (l) => !(l.ownerUserId && uid && l.ownerUserId !== uid)
  );
  const serverIds = new Set<string>();
  const serverCanonicalIds = new Set<string>();
  const srvBldCount = new Map<string, number>();
  for (const s of safeServerList) {
    serverIds.add(s.id);
    const stripped = stripImPrefixFromUuid(s.id);
    if (stripped) serverIds.add(stripped);
    if (s.canonicalId) serverCanonicalIds.add(s.canonicalId);
    if (s.buildingId) {
      srvBldCount.set(s.buildingId, (srvBldCount.get(s.buildingId) || 0) + 1);
    }
  }
  const localById = new Map<string, ImListItem>();
  const localByCanonicalId = new Map<string, ImListItem>();
  const localByBuildingId = new Map<string, ImListItem>();
  for (const l of safeLocal) {
    localById.set(l.id, l);
    const stripped = stripImPrefixFromUuid(l.id);
    if (stripped) localById.set(stripped, l);
    if (l.canonicalId) localByCanonicalId.set(l.canonicalId, l);
    if (l.buildingId && !localByBuildingId.has(l.buildingId)) {
      localByBuildingId.set(l.buildingId, l);
    }
  }
  const matchedLocalIds = new Set<string>();
  const nextList: ImListItem[] = [];

  for (const srv of safeServerList) {
    if (
      inFlightDeletedIds.has(srv.id) ||
      (srv.canonicalId && inFlightDeletedIds.has(srv.canonicalId)) ||
      (srv.buildingId &&
        inFlightDeletedIds.has(srv.buildingId) &&
        (srvBldCount.get(srv.buildingId) || 0) <= 1)
    ) {
      continue;
    }
    const allowBldFallback = (srvBldCount.get(srv.buildingId || "") || 0) <= 1;
    const bldCandidate =
      allowBldFallback && srv.buildingId
        ? localByBuildingId.get(srv.buildingId)
        : undefined;
    const canUseBldCandidate = Boolean(
      bldCandidate &&
        !matchedLocalIds.has(bldCandidate.id) &&
        (!srv.canonicalId ||
          !bldCandidate.canonicalId ||
          srv.canonicalId === bldCandidate.canonicalId)
    );
    const directCandidate =
      (srv.canonicalId ? localByCanonicalId.get(srv.canonicalId) : undefined) ||
      localById.get(srv.id) ||
      localById.get(stripImPrefixFromUuid(srv.id));
    const loc =
      directCandidate && !matchedLocalIds.has(directCandidate.id)
        ? directCandidate
        : canUseBldCandidate
          ? bldCandidate
          : undefined;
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
    nextList.push(
      keepLocal
        ? { ...loc!, ...(uid ? { ownerUserId: uid } : {}) }
        : { ...srv, ...(uid ? { ownerUserId: uid } : {}) }
    );
  }

  for (const loc of safeLocal) {
    if (
      inFlightDeletedIds.has(loc.id) ||
      (loc.canonicalId && inFlightDeletedIds.has(loc.canonicalId)) ||
      (loc.buildingId && inFlightDeletedIds.has(loc.buildingId))
    ) {
      continue;
    }
    const isSeedRow =
      INITIAL_IM_IDS.has(loc.id) ||
      SAMPLE_SEED_IDS.has(loc.id) ||
      SAMPLE_SEED_IDS.has(loc.buildingId || "") ||
      isSampleSeedImItem(loc);
    if (isSeedRow && !loc.isDirty) {
      continue;
    }
    const strippedLocId = stripImPrefixFromUuid(loc.id);
    const alreadyMatched =
      matchedLocalIds.has(loc.id) ||
      serverIds.has(loc.id) ||
      Boolean(strippedLocId && serverIds.has(strippedLocId)) ||
      Boolean(loc.canonicalId && serverCanonicalIds.has(loc.canonicalId));
    const isUnsavedLocalDraft = Boolean(
      loc.isDirty ||
        loc.hasUnpublishedEdits ||
        (loc.id.startsWith("im-doc-fresh-") && !loc.documentId && !loc.canonicalId)
    );
    if (!alreadyMatched && isUnsavedLocalDraft) {
      nextList.push(uid ? { ...loc, ownerUserId: uid } : loc);
    }
  }

  if (nextSelectedId && !nextList.some((it) => it.id === nextSelectedId)) {
    nextSelectedId = sortImWorkspaceItems(nextList)[0]?.id || "";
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
