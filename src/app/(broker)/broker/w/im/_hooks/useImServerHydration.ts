"use client";

import { useEffect, useRef } from "react";
import { generateFloorScaffolding } from "@/components/workspace/RentRollGrid";
import {
  extractWorkspaceResponseUserId,
  normalizeWorkspaceUserId,
  purgeWorkspaceClientStorage,
  readScopedWorkspaceJson,
  resolveBrowserBrokerUserId,
  syncActiveBrokerSessionStorage,
} from "@/lib/workspace/storage-namespace";
import {
  resolveCanonicalImGroupKey,
  stripImPrefixFromUuid,
} from "@/domain/im/canonical-im-collection";
import {
  IM_STORAGE_KEY,
  INITIAL_IM_IDS,
  INITIAL_IM_LIST,
  SAMPLE_SEED_IDS,
  buildImItemFromDealCardRecord,
  cleanBrokerPlaceholder,
  createBlankImItem,
  formatPhoneHyphen,
  isRealUploadedPhotoUrl,
  isSampleSeedImItem,
  resolveKnownTestAssetUrl,
  sortImWorkspaceItems,
  type ImListItem,
  type ImPhotoEntry,
} from "../_components/im-workspace-types";

export function tryBuildImItemFromDealCardCache(
  targetId: string,
  userId?: string | null
): ImListItem | null {
  if (typeof window === "undefined" || !window.localStorage) return null;
  try {
    const uid = normalizeWorkspaceUserId(userId);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const parsed = readScopedWorkspaceJson<any[]>(
      "credeal-w-dealcards-v5",
      uid,
      []
    );
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const found = parsed.find(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (dc: any) =>
        dc &&
        !(dc.ownerUserId && uid && dc.ownerUserId !== uid) &&
        (dc.id === targetId || dc.buildingId === targetId)
    );
    if (!found) return null;
    const built = buildImItemFromDealCardRecord(found);
    if (!built) return null;
    return uid ? { ...built, ownerUserId: uid } : built;
  } catch {
    return null;
  }
}

export function resolveImTargetCandidates(
  list: ImListItem[],
  queryId: string | null,
  exactImId: string | null = null
): { match?: ImListItem; ambiguous: ImListItem[] } {
  if (!queryId && !exactImId) return { match: undefined, ambiguous: [] };
  if (exactImId) {
    const exact = list.find(
      (i) =>
        i.id === exactImId ||
        (i.canonicalId && i.canonicalId === exactImId) ||
        i.documentId === exactImId ||
        i.draftDocumentId === exactImId
    );
    if (exact) return { match: exact, ambiguous: [] };
  }
  if (queryId) {
    const directIdMatch = list.find(
      (i) =>
        i.id === queryId ||
        (i.canonicalId && i.canonicalId === queryId) ||
        i.documentId === queryId ||
        i.draftDocumentId === queryId
    );
    if (directIdMatch) return { match: directIdMatch, ambiguous: [] };

    const bldMatches = list.filter((i) => i.buildingId === queryId);
    if (bldMatches.length === 1) return { match: bldMatches[0], ambiguous: [] };
    if (bldMatches.length > 1) return { match: undefined, ambiguous: bldMatches };
  }
  return { match: undefined, ambiguous: [] };
}

/**
 * Registers every pre-transition and target ID so in-flight URL updates (`router.replace`)
 * never briefly mark a newly published/provisioned IM as missing while `searchParams` catches up.
 */
export function registerSelfUrlTransitionIds(
  inFlight: Set<string>,
  ids: Array<string | null | undefined>,
): void {
  for (const raw of ids) {
    const clean = typeof raw === "string" ? raw.trim() : "";
    if (clean) inFlight.add(clean);
  }
}

export function evaluateSearchParamsSelfTransition(args: {
  queryId: string;
  exactImId: string | null;
  pendingUrlId: string | null;
  lastAppliedId: string | null;
  inFlightIds: ReadonlySet<string>;
}): "arrived" | "in_flight" | "sync" {
  const { queryId, exactImId, pendingUrlId, lastAppliedId, inFlightIds } = args;
  if (
    queryId === pendingUrlId ||
    (Boolean(exactImId) && exactImId === pendingUrlId)
  ) {
    return "arrived";
  }
  const effectiveMatchToken = exactImId || queryId;
  if (
    effectiveMatchToken === lastAppliedId ||
    (pendingUrlId !== null &&
      (inFlightIds.has(effectiveMatchToken) || inFlightIds.has(queryId)))
  ) {
    return "in_flight";
  }
  return "sync";
}

export interface UseImServerHydrationOptions {
  buildingIdParam: string | null;
  exactImIdParam?: string | null;
  isFreshParam?: boolean;
  initialFreshStarterItem?: ImListItem | null;
  initialHydrationDoneRef: React.MutableRefObject<boolean>;
  currentUserIdRef: React.MutableRefObject<string | null>;
  hydratedUserIdRef: React.MutableRefObject<string | null>;
  userInteractedRef: React.MutableRefObject<boolean>;
  selectedIdRef: React.MutableRefObject<string>;
  itemsRef: React.MutableRefObject<ImListItem[]>;
  lastAppliedQueryIdRef: React.MutableRefObject<string | null>;
  pendingUrlBuildingIdRef: React.MutableRefObject<string | null>;
  brokerSectionTouchedRef: React.MutableRefObject<boolean>;
  profileDefaultsRef: React.MutableRefObject<{
    brokerName: string;
    brokerageName: string;
    brokerPhone: string;
  }>;
  setItems: React.Dispatch<React.SetStateAction<ImListItem[]>>;
  setSelectedId: React.Dispatch<React.SetStateAction<string>>;
  setMissingTargetBuildingId?: React.Dispatch<React.SetStateAction<string | null>>;
  setAmbiguousTargetCandidates?: React.Dispatch<React.SetStateAction<ImListItem[]>>;
  setIsHydrated: React.Dispatch<React.SetStateAction<boolean>>;
  setBrokerName: React.Dispatch<React.SetStateAction<string>>;
  setBrokerageName: React.Dispatch<React.SetStateAction<string>>;
  setBrokerPhone: React.Dispatch<React.SetStateAction<string>>;
  setIsBrokerSectionOpen: React.Dispatch<React.SetStateAction<boolean>>;
  applyItemToFormState: (item: ImListItem) => void;
  persistImItems: (next: ImListItem[], explicitUserId?: string | null) => void;
  onFreshDraftCreated?: (buildingId: string) => void;
  onLoadError?: (message: string) => void;
  onLoadSuccess?: () => void;
  syncGenerationRef?: React.MutableRefObject<number>;
  setIsTruncated?: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useImServerHydration({
  buildingIdParam,
  exactImIdParam = null,
  isFreshParam = false,
  initialFreshStarterItem = null,
  initialHydrationDoneRef,
  currentUserIdRef,
  hydratedUserIdRef,
  userInteractedRef,
  selectedIdRef,
  itemsRef,
  lastAppliedQueryIdRef,
  pendingUrlBuildingIdRef,
  brokerSectionTouchedRef,
  profileDefaultsRef,
  setItems,
  setSelectedId,
  setMissingTargetBuildingId,
  setAmbiguousTargetCandidates,
  setIsHydrated,
  setBrokerName,
  setBrokerageName,
  setBrokerPhone,
  setIsBrokerSectionOpen,
  applyItemToFormState,
  persistImItems,
  onFreshDraftCreated,
  onLoadError,
  onLoadSuccess,
  syncGenerationRef,
  setIsTruncated,
}: UseImServerHydrationOptions) {
  const onLoadErrorRef = useRef(onLoadError);
  onLoadErrorRef.current = onLoadError;
  const onLoadSuccessRef = useRef(onLoadSuccess);
  onLoadSuccessRef.current = onLoadSuccess;
  const applyItemToFormStateRef = useRef(applyItemToFormState);
  applyItemToFormStateRef.current = applyItemToFormState;
  const persistImItemsRef = useRef(persistImItems);
  persistImItemsRef.current = persistImItems;
  const hydratedProfileForUserRef = useRef<string | null>(null);
  const profileUidPromiseRef = useRef<Promise<string | null> | null>(null);
  const summaryHydratedRef = useRef(false);
  useEffect(() => {
    const profileStartGen = syncGenerationRef?.current ?? 0;
    profileUidPromiseRef.current = fetch("/api/broker/profile")
      .then((res) => {
        if (res.status === 401 || res.status === 403) {
          if (
            syncGenerationRef &&
            summaryHydratedRef.current &&
            syncGenerationRef.current > profileStartGen + 1
          ) {
            return null;
          }
          purgeWorkspaceClientStorage();
          currentUserIdRef.current = null;
          hydratedUserIdRef.current = null;
          hydratedProfileForUserRef.current = null;
          return null;
        }
        return res.ok ? res.json() : null;
      })
      .then((json) => {
        const p =
          json?.data ||
          (json?.userId ? { user_id: json.userId, id: json.userId } : null);
        if (!p) return null;
        const profileUid = normalizeWorkspaceUserId(
          p.id || p.user_id || p.broker?.user_id || p.broker?.id
        );
        const profileKey = profileUid || "__anon__";
        if (
          syncGenerationRef &&
          summaryHydratedRef.current &&
          syncGenerationRef.current > profileStartGen + 1 &&
          currentUserIdRef.current &&
          profileUid &&
          currentUserIdRef.current !== profileUid
        ) {
          return currentUserIdRef.current;
        }
        if (hydratedProfileForUserRef.current === profileKey) {
          return profileUid;
        }
        hydratedProfileForUserRef.current = profileKey;
        let switchedByProfile = false;
        if (profileUid) {
          const syncRes = syncActiveBrokerSessionStorage(profileUid);
          switchedByProfile =
            syncRes.switched ||
            Boolean(
              hydratedUserIdRef.current &&
                hydratedUserIdRef.current !== profileUid
            );
          currentUserIdRef.current = profileUid;
          hydratedUserIdRef.current = profileUid;
        }
        const pName = cleanBrokerPlaceholder(
          p.display_name || p.broker?.name || ""
        );
        const pCompany = cleanBrokerPlaceholder(p.company || "");
        const pPhone = formatPhoneHyphen(cleanBrokerPlaceholder(p.phone || ""));
        profileDefaultsRef.current = {
          brokerName: pName,
          brokerageName: pCompany,
          brokerPhone: pPhone,
        };
        setBrokerName((prev) => cleanBrokerPlaceholder(prev) || pName);
        setBrokerageName((prev) => cleanBrokerPlaceholder(prev) || pCompany);
        setBrokerPhone((prev) => cleanBrokerPlaceholder(prev) || pPhone);
        if (!brokerSectionTouchedRef.current && (pName.trim() || pPhone.trim())) {
          setIsBrokerSectionOpen(false);
        }
        setItems((prev) => {
          const activeUid = profileUid || currentUserIdRef.current;
          const basePrev =
            switchedByProfile && profileUid
              ? readScopedWorkspaceJson<ImListItem[]>(
                  IM_STORAGE_KEY,
                  profileUid,
                  []
                ).filter(
                  (it) => !(it?.ownerUserId && it.ownerUserId !== profileUid)
                )
              : prev.filter(
                  (it) =>
                    !(it?.ownerUserId && activeUid && it.ownerUserId !== activeUid)
                );
          if (summaryHydratedRef.current && profileUid && basePrev.length === 0) {
            return basePrev;
          }
          const rawSourceList =
            basePrev.length > 0
              ? sortImWorkspaceItems(basePrev)
              : profileUid
                ? []
                : INITIAL_IM_LIST;
          const sourceList =
            isFreshParam &&
            initialFreshStarterItem &&
            !rawSourceList.some((it) => it.id === initialFreshStarterItem.id)
              ? [initialFreshStarterItem, ...rawSourceList]
              : rawSourceList;
          let anyChanged = switchedByProfile || sourceList !== prev;
          const next = sourceList.map((it) => {
            const nextOwner = profileUid || it.ownerUserId;
            const nextName = cleanBrokerPlaceholder(it.brokerName) || pName;
            const nextCompany = cleanBrokerPlaceholder(it.brokerageName) || pCompany;
            const nextPhone = cleanBrokerPlaceholder(it.brokerPhone) || pPhone;
            if (
              it.ownerUserId !== nextOwner ||
              it.brokerName !== nextName ||
              it.brokerageName !== nextCompany ||
              it.brokerPhone !== nextPhone
            ) {
              anyChanged = true;
            }
            return {
              ...it,
              ...(nextOwner ? { ownerUserId: nextOwner } : {}),
              brokerName: nextName,
              brokerageName: nextCompany,
              brokerPhone: nextPhone,
            };
          });
          if (!anyChanged) return prev;
          persistImItemsRef.current(next, activeUid);
          if (switchedByProfile && next[0] && !userInteractedRef.current) {
            selectedIdRef.current = next[0].id;
            setSelectedId(next[0].id);
            applyItemToFormStateRef.current(next[0]);
          }
          return next;
        });
        return profileUid;
      })
      .catch(() => {
        // Non-blocking fallback
        return null;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (initialHydrationDoneRef.current) return;
    initialHydrationDoneRef.current = true;

    const initialUid = currentUserIdRef.current;
    hydratedUserIdRef.current = initialUid;
    const initialQueryId = buildingIdParam;
    let initialTargetId: string | null = null;
    const shouldStartFresh = isFreshParam && !initialQueryId;
    let freshStarterItem: ImListItem | null = null;
    if (shouldStartFresh) {
      if (initialFreshStarterItem) {
        freshStarterItem = initialFreshStarterItem;
      } else {
        const suffix =
          globalThis.crypto?.randomUUID?.() ||
          `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        freshStarterItem = createBlankImItem({
          id: `im-doc-fresh-${suffix}`,
          buildingId: `bld-fresh-${suffix}`,
          updatedAt: new Date().toISOString(),
          ownerUserId: initialUid,
          brokerName: profileDefaultsRef.current.brokerName,
          brokerageName: profileDefaultsRef.current.brokerageName,
          brokerPhone: profileDefaultsRef.current.brokerPhone,
        });
      }
    }
    try {
      const rawParsed = readScopedWorkspaceJson<ImListItem[]>(
        IM_STORAGE_KEY,
        initialUid,
        []
      );
      const parsed: ImListItem[] = Array.isArray(rawParsed)
        ? rawParsed.filter(
            (i) => !(i?.ownerUserId && initialUid && i.ownerUserId !== initialUid)
          )
        : [];
      if (freshStarterItem) {
        const workingList = [
          freshStarterItem,
          ...parsed.filter((p) => p.id !== freshStarterItem.id),
        ];
        itemsRef.current = workingList;
        setItems(workingList);
        persistImItems(workingList, initialUid);
        initialTargetId = freshStarterItem.id;
        selectedIdRef.current = freshStarterItem.id;
        setSelectedId(freshStarterItem.id);
        applyItemToFormState(freshStarterItem);
        onFreshDraftCreated?.(freshStarterItem.buildingId);
      } else if (parsed.length > 0) {
        const sortedParsed = sortImWorkspaceItems(parsed);
        itemsRef.current = sortedParsed;
        setItems(sortedParsed);
        const { match: explicitMatch, ambiguous } = initialQueryId
          ? resolveImTargetCandidates(sortedParsed, initialQueryId, exactImIdParam)
          : { match: undefined, ambiguous: [] };
        const match = explicitMatch || (!initialQueryId ? sortedParsed[0] : undefined);
        if (match) {
          initialTargetId = match.id;
          if (explicitMatch && initialQueryId) {
            lastAppliedQueryIdRef.current = initialQueryId;
          }
          selectedIdRef.current = match.id;
          setSelectedId(match.id);
          applyItemToFormState(match);
          setMissingTargetBuildingId?.(null);
          setAmbiguousTargetCandidates?.([]);
        } else if (initialQueryId) {
          selectedIdRef.current = "";
          setSelectedId("");
          if (ambiguous.length > 1) {
            setAmbiguousTargetCandidates?.(ambiguous);
          }
        }
      } else if (initialQueryId) {
        selectedIdRef.current = "";
        setSelectedId("");
      }
    } catch {
      // ignore
    }

    const reqGen = syncGenerationRef ? ++syncGenerationRef.current : 1;
    const suffix = initialQueryId
      ? `?buildingId=${encodeURIComponent(initialQueryId)}`
      : "";
    Promise.all([
      resolveBrowserBrokerUserId(),
      profileUidPromiseRef.current ?? Promise.resolve(null),
      fetch(`/api/broker/workspace/summary${suffix}`)
        .then(async (res) => {
          if (res.status === 401 || res.status === 403) {
            return { __unauthorized: true } as const;
          }
          if (!res.ok) {
            return { __httpError: res.status } as const;
          }
          return await res.json();
        })
        .catch(() => ({ __networkError: true } as const)),
    ])
      .then(([browserAuthUid, profileResolvedUid, data]) => {
        if (syncGenerationRef && reqGen !== syncGenerationRef.current) {
          return;
        }
        summaryHydratedRef.current = true;
        const authUid = browserAuthUid ?? profileResolvedUid;
        if (data && ("__httpError" in data || "__networkError" in data)) {
          onLoadErrorRef.current?.(
            "제안서(IM) 목록을 불러오지 못했습니다. 다시 불러오기를 눌러 주세요."
          );
          if (
            authUid &&
            itemsRef.current.length > 0 &&
            itemsRef.current.every((it) => isSampleSeedImItem(it) && !it.isDirty)
          ) {
            itemsRef.current = [];
            setItems([]);
          }
          if (initialQueryId && !freshStarterItem) {
            const { match: localFound } = resolveImTargetCandidates(
              itemsRef.current,
              initialQueryId,
              exactImIdParam
            );
            if (!localFound) {
              selectedIdRef.current = "";
              setSelectedId("");
            }
          }
          return;
        }
        if (data && "__unauthorized" in data && data.__unauthorized) {
          purgeWorkspaceClientStorage();
          currentUserIdRef.current = null;
          hydratedUserIdRef.current = null;
          userInteractedRef.current = false;
          itemsRef.current = INITIAL_IM_LIST;
          setItems(INITIAL_IM_LIST);
          if (initialQueryId && !freshStarterItem) {
            const { match: unauthMatch } = resolveImTargetCandidates(
              INITIAL_IM_LIST,
              initialQueryId,
              exactImIdParam
            );
            if (unauthMatch) {
              selectedIdRef.current = unauthMatch.id;
              setSelectedId(unauthMatch.id);
              applyItemToFormState(unauthMatch);
              setMissingTargetBuildingId?.(null);
              setAmbiguousTargetCandidates?.([]);
            } else {
              selectedIdRef.current = "";
              setSelectedId("");
              setAmbiguousTargetCandidates?.([]);
              setMissingTargetBuildingId?.(initialQueryId);
            }
          } else if (INITIAL_IM_LIST[0]) {
            selectedIdRef.current = INITIAL_IM_LIST[0].id;
            setSelectedId(INITIAL_IM_LIST[0].id);
            applyItemToFormState(INITIAL_IM_LIST[0]);
          }
          return;
        }

        if (data?.ok) {
          setIsTruncated?.(Boolean(data.imTruncated));
          onLoadSuccessRef.current?.();
        }

        const resolvedUid =
          extractWorkspaceResponseUserId(data) ??
          authUid ??
          currentUserIdRef.current;

        let switchedAccount = false;
        const uidChangedSinceHydration = resolvedUid !== initialUid;
        if (resolvedUid) {
          const syncRes = syncActiveBrokerSessionStorage(resolvedUid);
          switchedAccount =
            syncRes.switched ||
            Boolean(
              hydratedUserIdRef.current &&
                hydratedUserIdRef.current !== resolvedUid
            );
          currentUserIdRef.current = resolvedUid;
          hydratedUserIdRef.current = resolvedUid;
          if (switchedAccount) {
            userInteractedRef.current = false;
            initialTargetId = null;
          }
        }

        const scopedLocalForResolvedUser =
          switchedAccount || uidChangedSinceHydration
            ? readScopedWorkspaceJson<ImListItem[]>(
                IM_STORAGE_KEY,
                resolvedUid,
                []
              ).filter(
                (it) =>
                  !(it?.ownerUserId && resolvedUid && it.ownerUserId !== resolvedUid)
              )
            : null;

        const hasServerArray =
          Boolean(data?.ok) &&
          (Array.isArray(data?.ims) || Array.isArray(data?.imList));
        const serverList: ImListItem[] | null = Array.isArray(data?.ims)
          ? data.ims
          : Array.isArray(data?.imList)
          ? data.imList
          : null;

        if (data?.ok && hasServerArray && serverList !== null) {
          const effectiveServerList: ImListItem[] = serverList.filter(
            (srv) => !(srv?.ownerUserId && resolvedUid && srv.ownerUserId !== resolvedUid)
          );
          setItems((prev) => {
            const rawLocalBase =
              scopedLocalForResolvedUser !== null
                ? scopedLocalForResolvedUser
                : prev;
            const safePrev = rawLocalBase.filter(
              (loc) =>
                !(loc.ownerUserId && resolvedUid && loc.ownerUserId !== resolvedUid)
            );
            const localMap = new Map<string, ImListItem>();
            const localByCanonicalId = new Map<string, ImListItem>();
            const localBldMap = new Map<string, ImListItem>();
            for (const it of safePrev) {
              localMap.set(it.id, it);
              const stripped = stripImPrefixFromUuid(it.id);
              if (stripped) localMap.set(stripped, it);
              if (it.canonicalId) localByCanonicalId.set(it.canonicalId, it);
              if (it.buildingId && !localBldMap.has(it.buildingId)) {
                localBldMap.set(it.buildingId, it);
              }
            }
            const srvBldCount = new Map<string, number>();
            for (const srv of effectiveServerList) {
              if (srv.buildingId) {
                srvBldCount.set(srv.buildingId, (srvBldCount.get(srv.buildingId) || 0) + 1);
              }
            }
            const matchedLocalIds = new Set<string>();
            const srvItems: ImListItem[] = effectiveServerList.map(
              (srv: ImListItem) => {
                const allowBldFallback = (srvBldCount.get(srv.buildingId) || 0) <= 1;
                const bldCand = allowBldFallback ? localBldMap.get(srv.buildingId) : undefined;
                const canUseBldCand = Boolean(
                  bldCand &&
                    !matchedLocalIds.has(bldCand.id) &&
                    (!srv.canonicalId ||
                      !bldCand.canonicalId ||
                      srv.canonicalId === bldCand.canonicalId)
                );
                const directCand =
                  (srv.canonicalId ? localByCanonicalId.get(srv.canonicalId) : undefined) ||
                  localMap.get(srv.id) ||
                  localMap.get(stripImPrefixFromUuid(srv.id));
                const local =
                  directCand && !matchedLocalIds.has(directCand.id)
                    ? directCand
                    : canUseBldCand
                      ? bldCand
                      : undefined;
                if (local) {
                  matchedLocalIds.add(local.id);
                }
                const hasLocalEdits = Boolean(
                  local?.isDirty || local?.hasUnpublishedEdits
                );
                const resolvedAxiosHighlights = hasLocalEdits
                  ? local?.axiosHighlights
                  : Array.isArray(srv.axiosHighlights) &&
                    srv.axiosHighlights.length > 0
                  ? srv.axiosHighlights
                  : local?.axiosHighlights;
                const resolvedHandoverNote = hasLocalEdits
                  ? local?.handoverNote
                  : srv.handoverNote || local?.handoverNote;
                const srvIsNonIncome = /^(?:owner_occup|development)/i.test(
                  String(srv.investmentPosture || ""),
                );
                const baseRentRoll =
                  hasLocalEdits &&
                  Array.isArray(local?.rentRoll) &&
                  local.rentRoll.length > 0
                    ? local.rentRoll
                    : Array.isArray(srv.rentRoll) && srv.rentRoll.length > 0
                    ? srv.rentRoll
                    : srvIsNonIncome
                    ? []
                    : generateFloorScaffolding(3, 1);
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const cleanedRentRoll = baseRentRoll.map((r: any, idx: number) => {
                  const srvRow = (
                    Array.isArray(srv.rentRoll) ? srv.rentRoll[idx] : undefined
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  ) as any;
                  let cleanUse = String(r.use || "");
                  const slashParts = cleanUse.split(/\s*\/\s*/).filter(Boolean);
                  if (slashParts.length === 2 && slashParts[0] === slashParts[1]) {
                    cleanUse = slashParts[0];
                  }
                  const rawArea = Number(r.areaSqm ?? r.area_sqm ?? 0);
                  const srvArea = Number(srvRow?.areaSqm ?? srvRow?.area_sqm ?? 0);
                  const nextArea =
                    rawArea > 0 && Math.abs(rawArea - 2.45) > 0.05
                      ? rawArea
                      : srvArea > 0 && Math.abs(srvArea - 2.45) > 0.05
                      ? srvArea
                      : undefined;
                  return {
                    ...r,
                    use: cleanUse,
                    ...(nextArea ? { areaSqm: nextArea } : {}),
                  };
                });
                const mergedPhotos: ImPhotoEntry[] | undefined =
                  local?.photos && local.photos.length > 0
                    ? local.photos.map((lp, idx) => {
                        const srvMatch =
                          srv.photos?.find(
                            (sp) => sp.name && sp.name === lp.name
                          ) || srv.photos?.[idx];
                        const directRealUrl = isRealUploadedPhotoUrl(lp.url)
                          ? lp.url
                          : isRealUploadedPhotoUrl(srvMatch?.url)
                          ? srvMatch?.url
                          : undefined;
                        const bestUrl =
                          directRealUrl ||
                          resolveKnownTestAssetUrl(lp.url) ||
                          resolveKnownTestAssetUrl(lp.name) ||
                          (lp.url && !lp.url.startsWith("data:")
                            ? lp.url
                            : undefined) ||
                          srvMatch?.url ||
                          lp.dataUrl;
                        const bestPreview =
                          lp.dataUrl ||
                          bestUrl ||
                          lp.previewUrl ||
                          srvMatch?.previewUrl;
                        return {
                          ...srvMatch,
                          ...lp,
                          ...(bestUrl ? { url: bestUrl } : {}),
                          ...(bestPreview ? { previewUrl: bestPreview } : {}),
                        };
                      })
                    : srv.photos;

                return {
                  ...srv,
                  ...(hasLocalEdits ? local : {}),
                  ...(resolvedUid ? { ownerUserId: resolvedUid } : {}),
                  id: srv.id,
                  buildingId: srv.buildingId || local?.buildingId || srv.id,
                  ...(srv.documentId || local?.documentId
                    ? { documentId: srv.documentId || local?.documentId }
                    : {}),
                  axiosHighlights: resolvedAxiosHighlights,
                  handoverNote: resolvedHandoverNote,
                  brokerExtrasForm:
                    local?.brokerExtrasForm || srv.brokerExtrasForm,
                  photoNames: local?.photoNames?.length
                    ? local.photoNames
                    : srv.photoNames,
                  photos: mergedPhotos,
                  rentRoll: cleanedRentRoll,
                  ...(local?.hasUnpublishedEdits || srv.hasUnpublishedEdits
                    ? { hasUnpublishedEdits: true }
                    : {}),
                };
              }
            );
            // UX-05 (C05-2): Never merge or drop distinct documents based on title/address alone.
            const localOnlyItems: ImListItem[] = [];
            for (const loc of safePrev) {
              if (loc.ownerUserId && resolvedUid && loc.ownerUserId !== resolvedUid) {
                continue;
              }
              if (matchedLocalIds.has(loc.id)) {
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
              const isUserCreatedOrEdited =
                (!isSeedRow && Boolean(loc.isDirty || loc.hasUnpublishedEdits)) ||
                (loc.id.startsWith("im-doc-fresh-") && !loc.documentId && !loc.canonicalId);
              const strippedLocId = stripImPrefixFromUuid(loc.id);
              const hasSameCanonicalServerDoc = srvItems.some(
                (s) =>
                  s.id === loc.id ||
                  (strippedLocId && stripImPrefixFromUuid(s.id) === strippedLocId) ||
                  (strippedLocId && s.id === strippedLocId) ||
                  (loc.canonicalId && s.canonicalId === loc.canonicalId)
              );
              if (isUserCreatedOrEdited && !hasSameCanonicalServerDoc) {
                localOnlyItems.push(
                  resolvedUid ? { ...loc, ownerUserId: resolvedUid } : loc
                );
              }
            }
            const candidateRank = (it: ImListItem): number => {
              const matchesQuery = Boolean(
                initialQueryId &&
                  (it.id === initialQueryId ||
                    it.buildingId === initialQueryId ||
                    (exactImIdParam && it.id === exactImIdParam))
              );
              const isPublished = it.status === "published";
              const canonicalGrp = resolveCanonicalImGroupKey(it);
              return (matchesQuery ? 4 : 0) + (isPublished ? 2 : 0) + (canonicalGrp ? 1 : 0);
            };
            const prioritizedCandidates = [...localOnlyItems, ...srvItems].sort(
              (a, b) => candidateRank(b) - candidateRank(a)
            );
            const seenIds = new Set<string>();
            const seenGroupKeys = new Set<string>();
            const mergedDeduped = prioritizedCandidates.filter((it) => {
              const isExplicitTarget = Boolean(
                initialQueryId &&
                  (it.id === initialQueryId ||
                    it.buildingId === initialQueryId ||
                    (exactImIdParam && it.id === exactImIdParam))
              );
              const canonicalToken = String(it.canonicalId || "").trim();
              const normId = stripImPrefixFromUuid(it.id) || it.id;
              if (normId) {
                const idDedupeKey = canonicalToken ? `${normId}::${canonicalToken}` : normId;
                if (!isExplicitTarget && seenIds.has(idDedupeKey)) return false;
                seenIds.add(idDedupeKey);
              }
              const groupKey = resolveCanonicalImGroupKey(it);
              if (groupKey) {
                if (!isExplicitTarget && seenGroupKeys.has(groupKey)) return false;
                seenGroupKeys.add(groupKey);
              }
              return true;
            });
            const merged = sortImWorkspaceItems(mergedDeduped);

            const { match: explicitSrvMatch, ambiguous: ambiguousSrvMatches } = initialQueryId
              ? resolveImTargetCandidates(merged, initialQueryId, exactImIdParam)
              : { match: undefined, ambiguous: [] };
            const finalMerged = merged;
            if (finalMerged.length > 0 || resolvedUid) {
              persistImItems(finalMerged, resolvedUid);
            }

            const resolvedList =
              finalMerged.length > 0
                ? finalMerged
                : resolvedUid || initialQueryId
                  ? []
                  : INITIAL_IM_LIST.map((it) => ({
                      ...it,
                      brokerName:
                        cleanBrokerPlaceholder(it.brokerName) ||
                        profileDefaultsRef.current.brokerName,
                      brokerageName:
                        cleanBrokerPlaceholder(it.brokerageName) ||
                        profileDefaultsRef.current.brokerageName,
                      brokerPhone:
                        cleanBrokerPlaceholder(it.brokerPhone) ||
                        profileDefaultsRef.current.brokerPhone,
                    }));
            const liveFreshStarter = freshStarterItem
              ? prev.find((p) => p.id === freshStarterItem.id) || freshStarterItem
              : null;
            const withFreshStarter =
              liveFreshStarter &&
              !resolvedList.some((r) => r.id === liveFreshStarter.id)
                ? [
                    {
                      ...liveFreshStarter,
                      ...(resolvedUid ? { ownerUserId: resolvedUid } : {}),
                    },
                    ...resolvedList,
                  ]
                : resolvedList;
            if (liveFreshStarter) {
              persistImItems(withFreshStarter, resolvedUid);
            }
            itemsRef.current = withFreshStarter;

            const activeResolvedList = itemsRef.current;
            if (!userInteractedRef.current) {
              const sortedSrvItems = sortImWorkspaceItems(srvItems);
              const isInitialTargetSample = Boolean(
                initialTargetId && SAMPLE_SEED_IDS.has(initialTargetId)
              );
              const firstServerUserDraft = sortedSrvItems.find(
                (i) =>
                  !SAMPLE_SEED_IDS.has(i.id || "") &&
                  !SAMPLE_SEED_IDS.has(i.buildingId || "")
              );
              const newestActiveUserItem = activeResolvedList.find(
                (i) =>
                  !SAMPLE_SEED_IDS.has(i.id || "") &&
                  !SAMPLE_SEED_IDS.has(i.buildingId || "")
              );
              const initialTargetMatch =
                initialTargetId && (!isInitialTargetSample || !firstServerUserDraft)
                  ? activeResolvedList.find(
                      (i) => i.id === initialTargetId || i.buildingId === initialTargetId
                    )
                  : undefined;
              const targetMatch = initialQueryId
                ? explicitSrvMatch || freshStarterItem
                : freshStarterItem ||
                  newestActiveUserItem ||
                  firstServerUserDraft ||
                  initialTargetMatch ||
                  activeResolvedList[0];
              if (targetMatch) {
                if (explicitSrvMatch && initialQueryId) {
                  lastAppliedQueryIdRef.current = initialQueryId;
                }
                selectedIdRef.current = targetMatch.id;
                setSelectedId(targetMatch.id);
                applyItemToFormState(targetMatch);
                setMissingTargetBuildingId?.(null);
                setAmbiguousTargetCandidates?.([]);
              } else if (initialQueryId && !freshStarterItem) {
                selectedIdRef.current = "";
                setSelectedId("");
                if (ambiguousSrvMatches.length > 1) {
                  setAmbiguousTargetCandidates?.(ambiguousSrvMatches);
                  setMissingTargetBuildingId?.(null);
                } else {
                  setAmbiguousTargetCandidates?.([]);
                  setMissingTargetBuildingId?.(initialQueryId);
                }
              } else if (activeResolvedList.length === 0) {
                selectedIdRef.current = "";
                setSelectedId("");
                applyItemToFormState(
                  createBlankImItem({ ownerUserId: resolvedUid || undefined })
                );
              }
            } else if (!activeResolvedList.some((i) => i.id === selectedIdRef.current)) {
              const prevSelectedBldId = safePrev.find(
                (p) => p.id === selectedIdRef.current
              )?.buildingId;
              const remappedTarget = initialQueryId
                ? resolveImTargetCandidates(resolvedList, initialQueryId, exactImIdParam)
                : {
                    match:
                      (prevSelectedBldId &&
                        resolvedList.find(
                          (i) =>
                            i.id === prevSelectedBldId ||
                            i.buildingId === prevSelectedBldId
                        )) ||
                      (pendingUrlBuildingIdRef.current &&
                        resolvedList.find(
                          (i) =>
                            i.id === pendingUrlBuildingIdRef.current ||
                            i.buildingId === pendingUrlBuildingIdRef.current
                        )) ||
                      resolvedList[0],
                    ambiguous: [] as ImListItem[],
                  };
              if (remappedTarget.match) {
                selectedIdRef.current = remappedTarget.match.id;
                setSelectedId(remappedTarget.match.id);
                setMissingTargetBuildingId?.(null);
                setAmbiguousTargetCandidates?.([]);
              } else if (initialQueryId && !freshStarterItem) {
                selectedIdRef.current = "";
                setSelectedId("");
                if (remappedTarget.ambiguous.length > 1) {
                  setAmbiguousTargetCandidates?.(remappedTarget.ambiguous);
                  setMissingTargetBuildingId?.(null);
                } else {
                  setAmbiguousTargetCandidates?.([]);
                  setMissingTargetBuildingId?.(initialQueryId);
                }
              }
            }
            return activeResolvedList;
          });
        } else if (scopedLocalForResolvedUser !== null) {
          const nextItemsBase =
            scopedLocalForResolvedUser.length > 0
              ? sortImWorkspaceItems(scopedLocalForResolvedUser)
              : resolvedUid || initialQueryId
                ? []
                : INITIAL_IM_LIST;
          const nextItems =
            freshStarterItem && !nextItemsBase.some((i) => i.id === freshStarterItem.id)
              ? [freshStarterItem, ...nextItemsBase]
              : nextItemsBase;
          itemsRef.current = nextItems;
          setItems(nextItems);
          if (scopedLocalForResolvedUser.length > 0 || resolvedUid) {
            persistImItems(nextItems, resolvedUid);
          }
          const resolvedLocal = initialQueryId
            ? resolveImTargetCandidates(nextItems, initialQueryId, exactImIdParam)
            : { match: nextItems[0], ambiguous: [] as ImListItem[] };
          const nextTarget = freshStarterItem ? freshStarterItem : resolvedLocal.match;
          if (nextTarget && !userInteractedRef.current) {
            selectedIdRef.current = nextTarget.id;
            setSelectedId(nextTarget.id);
            applyItemToFormState(nextTarget);
            setMissingTargetBuildingId?.(null);
            setAmbiguousTargetCandidates?.([]);
          } else if (initialQueryId && !freshStarterItem && !nextTarget) {
            selectedIdRef.current = "";
            setSelectedId("");
            if (resolvedLocal.ambiguous.length > 1) {
              setAmbiguousTargetCandidates?.(resolvedLocal.ambiguous);
              setMissingTargetBuildingId?.(null);
            } else {
              setAmbiguousTargetCandidates?.([]);
              setMissingTargetBuildingId?.(initialQueryId);
            }
          }
        } else if (initialQueryId && !freshStarterItem) {
          const resolvedLocal = resolveImTargetCandidates(
            itemsRef.current,
            initialQueryId,
            exactImIdParam
          );
          if (resolvedLocal.match) {
            selectedIdRef.current = resolvedLocal.match.id;
            setSelectedId(resolvedLocal.match.id);
            applyItemToFormState(resolvedLocal.match);
            setMissingTargetBuildingId?.(null);
            setAmbiguousTargetCandidates?.([]);
          } else {
            selectedIdRef.current = "";
            setSelectedId("");
            if (resolvedLocal.ambiguous.length > 1) {
              setAmbiguousTargetCandidates?.(resolvedLocal.ambiguous);
              setMissingTargetBuildingId?.(null);
            } else {
              setAmbiguousTargetCandidates?.([]);
              setMissingTargetBuildingId?.(initialQueryId);
            }
          }
        }
      })
      .catch(() => {
        // Offline / test fallback
      })
      .finally(() => {
        if (!syncGenerationRef || reqGen === syncGenerationRef.current) {
          setIsHydrated(true);
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildingIdParam]);
}
