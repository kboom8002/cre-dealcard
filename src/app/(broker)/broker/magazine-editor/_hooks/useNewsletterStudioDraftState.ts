"use client";

import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useListViewMode } from "@/components/workspace/list/useListViewMode";
import { useUndoToast } from "@/components/workspace/UndoConfirmToast";
import {
  getLastActiveBrokerUserId,
  purgeWorkspaceClientStorage,
  readScopedWorkspaceJson,
  removeScopedWorkspaceKey,
  resolveBrowserBrokerUserId,
  syncActiveBrokerSessionStorage,
  writeScopedWorkspaceJson,
} from "@/lib/workspace/storage-namespace";
import type { AutoIssueMetadata } from "@/components/magazine-editor/IssueMetadataForm";
import {
  MAX_NEWSLETTER_FEATURED_DEALS,
  type AssignableDealItem,
} from "@/components/magazine-editor/DealSlotAssigner";
import type { NewsletterTargetSegment } from "@/components/broker/studio/SendListSummaryBar";
import type { MonthlyRegionKey } from "@/domain/magazine/monthly-stats-charts";
import {
  buildDefaultMonthlyGraphicPair,
  mapPreferredRegionsToMonthlyKey,
  type MonthlyChartPairId,
} from "@/domain/magazine/monthly-stats-hydration";
import { clusterArticlesIntoFiveIssues } from "@/domain/magazine/issue-clustering";
import {
  DEFAULT_PREFERRED_CHANNELS,
  DEFAULT_PREFERRED_REGIONS,
  normalizeBrokerPreferences,
} from "@/domain/magazine/broker-preferences";
import {
  CURATED_CHANNEL_POOL,
  type NewsPoolItem,
  type NewsletterToneStance,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import type { AxiosUnitIssue, MarketTemperature, MonthlyRegionalChart } from "@/domain/magazine/types";
import { kstParts, todayKst } from "@/lib/magazine/kst";
import {
  NEWSLETTER_CADENCE_META,
  deriveCadenceIssueMeta,
  type NewsletterCadence,
} from "@/lib/magazine/newsletter-cadence";
import type { HonestSaveState } from "@/lib/ux/lexicon";
import {
  LEGACY_DRAFT_STORAGE_KEY,
  SLOT_DRAFT_PREFIX,
  buildDefaultEditorSections,
  buildSafePublicUrl,
  clearLastActiveSlotKey,
  isBrokerMismatch,
  isUuidLike,
  isValidIsoDate,
  makeSlotStorageKey,
  mapBuildingRowsToAssignableDeals,
  mapMarketTempToToneStance,
  mapServerEditionRowToSummary,
  readLastActiveSlotKey,
  resolveMagazineQueryAction,
  resolveNewsletterScopeUid,
  writeLastActiveSlotKey,
  type NewsletterStepKey,
  type SavedEditionSummary,
  type StatusBannerState,
} from "../_components/magazine-workspace-types";
import type { SendDeliveryMode } from "../_components/NewsletterSendStepPanel";
import { useNewsletterServerDraftSync } from "./useNewsletterServerDraftSync";
import {
  applyServerDraftSyncedUpdate,
  buildLocalDraftStorageRecord,
  readEditionResumeMeta,
  resolvePopulatedMonthlyCharts,
  saveDraftRecordToSlots,
  upsertBootstrappedDraftSummary,
  writeEditionResumeMeta,
} from "../_lib/edition-payload";
import {
  buildClonedEditionState,
  executeRemoteEditionRestore,
} from "../_lib/edition-helpers";
import {
  resolveNewsletterSendDecision,
  syncServerRegionFocusMap,
} from "../_lib/edition-dispatch";
import {
  findScopedInitialDraftRecord,
  markSlotSyncedOnServer,
  parseHydratedDraftData,
  purgeMismatchedLegacyDraftKeys,
  resolveAppliedEditionFields,
  writeExplicitNewSlotMarker,
} from "../_lib/edition-bootstrap";

export interface PendingLocalDraftRestore {
  editionId: string;
  slotKey: string;
  serverEdition: SavedEditionSummary;
  localDraft: Record<string, unknown>;
}

function isLocalDraftDifferentFromServer(
  parsedSlot: Record<string, unknown>,
  serverFields: ReturnType<typeof resolveAppliedEditionFields>,
): boolean {
  const localData = parseHydratedDraftData(parsedSlot);
  const localHeadline = (localData.headline ?? "").trim();
  const localBriefing = (localData.briefingBody ?? "").trim();
  if (localHeadline !== serverFields.headline.trim()) return true;
  if (localBriefing !== serverFields.briefingBody.trim()) return true;
  if (localData.selectedDealIds) {
    if (JSON.stringify(localData.selectedDealIds) !== JSON.stringify(serverFields.selectedDealIds)) {
      return true;
    }
  }
  if (localData.unitIssuesUpdate?.issues) {
    const normalizeIssues = (arr: readonly AxiosUnitIssue[]) =>
      arr.map((u) => ({ id: u.id, title: u.title.trim(), brief: u.brief.trim() }));
    if (
      JSON.stringify(normalizeIssues(localData.unitIssuesUpdate.issues)) !==
      JSON.stringify(normalizeIssues(serverFields.unitIssues))
    ) {
      return true;
    }
  }
  return false;
}

export interface CandidateDealLike {
  id: string;
  buildingId?: string | null;
  imId?: string | null;
  title?: string;
  address?: string;
}

export function matchCandidateDeal<T extends CandidateDealLike>(
  rawId: string,
  availableDeals: readonly T[],
): T | null {
  const clean = (rawId ?? "").trim();
  if (!clean) return null;
  const direct = availableDeals.find(
    (d) =>
      d.id === clean ||
      (Boolean(d.buildingId) && d.buildingId === clean) ||
      (Boolean(d.imId) && d.imId === clean),
  );
  if (direct) return direct;
  if (clean.startsWith("im-") && clean.length > 3) {
    const stripped = clean.slice(3);
    return (
      availableDeals.find(
        (d) =>
          d.id === stripped ||
          (Boolean(d.buildingId) && d.buildingId === stripped),
      ) ?? null
    );
  }
  return null;
}

export function isCandidateAlreadySelected(
  candidate: CandidateDealLike,
  currentIds: readonly string[],
): boolean {
  return currentIds.some(
    (cid) =>
      cid === candidate.id ||
      (Boolean(candidate.buildingId) && cid === candidate.buildingId) ||
      (Boolean(candidate.imId) && cid === candidate.imId),
  );
}

export interface MergeAddedDealResult {
  nextIds: string[];
  addedId: string | null;
  alreadyIncluded: boolean;
  requiresReplacement: boolean;
  unresolved: boolean;
  candidateDealId: string | null;
  matchedTitle?: string;
  evictedId: null;
}

export function mergeAddedDealId(
  currentIds: string[],
  addDealId: string,
  availableDeals: Array<{
    id: string;
    buildingId?: string | null;
    imId?: string | null;
    title?: string;
  }>,
  maxFeatured = MAX_NEWSLETTER_FEATURED_DEALS,
): MergeAddedDealResult {
  const clean = (addDealId ?? "").trim();
  if (!clean) {
    return {
      nextIds: currentIds,
      addedId: null,
      alreadyIncluded: false,
      requiresReplacement: false,
      unresolved: false,
      candidateDealId: null,
      evictedId: null,
    };
  }

  const matched = matchCandidateDeal(clean, availableDeals);
  if (!matched) {
    return {
      nextIds: currentIds,
      addedId: null,
      alreadyIncluded: false,
      requiresReplacement: false,
      unresolved: true,
      candidateDealId: null,
      evictedId: null,
    };
  }

  const targetId = matched.id;
  const matchedTitle = matched.title;

  if (isCandidateAlreadySelected(matched, currentIds)) {
    return {
      nextIds: currentIds,
      addedId: targetId,
      alreadyIncluded: true,
      requiresReplacement: false,
      unresolved: false,
      candidateDealId: targetId,
      matchedTitle,
      evictedId: null,
    };
  }

  if (currentIds.length >= maxFeatured) {
    return {
      nextIds: currentIds,
      addedId: null,
      alreadyIncluded: false,
      requiresReplacement: true,
      unresolved: false,
      candidateDealId: targetId,
      matchedTitle,
      evictedId: null,
    };
  }

  return {
    nextIds: [...currentIds, targetId],
    addedId: targetId,
    alreadyIncluded: false,
    requiresReplacement: false,
    unresolved: false,
    candidateDealId: targetId,
    matchedTitle,
    evictedId: null,
  };
}

export interface PlannedFeaturedDealAdditions<T extends CandidateDealLike> {
  kind: "noop" | "already_included" | "unresolved" | "added" | "requires_replacement";
  nextIds: string[];
  incomingDeals: T[];
  alreadyIncludedDeals: T[];
  unresolvedIds: string[];
}

export function planFeaturedDealAdditions<T extends CandidateDealLike>(
  currentIds: string[],
  requestedIds: readonly string[],
  availableDeals: readonly T[],
  maxFeatured = MAX_NEWSLETTER_FEATURED_DEALS,
): PlannedFeaturedDealAdditions<T> {
  const cleanedRequests = requestedIds.map((r) => (r ?? "").trim()).filter(Boolean);
  if (cleanedRequests.length === 0) {
    return {
      kind: "noop",
      nextIds: currentIds,
      incomingDeals: [],
      alreadyIncludedDeals: [],
      unresolvedIds: [],
    };
  }

  const unresolvedIds: string[] = [];
  const alreadyIncludedDeals: T[] = [];
  const incomingDeals: T[] = [];
  const seenIncomingIds = new Set<string>();
  const seenAlreadyIds = new Set<string>();

  for (const rawId of cleanedRequests) {
    const matched = matchCandidateDeal(rawId, availableDeals);
    if (!matched) {
      if (!unresolvedIds.includes(rawId)) unresolvedIds.push(rawId);
      continue;
    }
    if (isCandidateAlreadySelected(matched, currentIds)) {
      if (!seenAlreadyIds.has(matched.id)) {
        seenAlreadyIds.add(matched.id);
        alreadyIncludedDeals.push(matched);
      }
      continue;
    }
    if (!seenIncomingIds.has(matched.id)) {
      seenIncomingIds.add(matched.id);
      incomingDeals.push(matched);
    }
  }

  if (incomingDeals.length === 0) {
    if (unresolvedIds.length > 0) {
      return {
        kind: "unresolved",
        nextIds: currentIds,
        incomingDeals: [],
        alreadyIncludedDeals,
        unresolvedIds,
      };
    }
    return {
      kind: alreadyIncludedDeals.length > 0 ? "already_included" : "noop",
      nextIds: currentIds,
      incomingDeals: [],
      alreadyIncludedDeals,
      unresolvedIds: [],
    };
  }

  const remainingSlots = Math.max(0, maxFeatured - currentIds.length);
  if (unresolvedIds.length === 0 && incomingDeals.length <= remainingSlots) {
    return {
      kind: "added",
      nextIds: [...currentIds, ...incomingDeals.map((d) => d.id)],
      incomingDeals,
      alreadyIncludedDeals,
      unresolvedIds: [],
    };
  }

  return {
    kind: "requires_replacement",
    nextIds: currentIds,
    incomingDeals,
    alreadyIncludedDeals,
    unresolvedIds,
  };
}

export interface PendingDealReplacementState {
  incomingDeals: AssignableDealItem[];
  selectedIncomingId: string;
  snapshotIds: string[];
  snapshotComments: Record<string, string>;
  snapshotSavedAt: string | null;
  snapshotServerUpdatedAt?: string | null;
  selectedEvictId: string | null;
  unresolvedIds: string[];
  conflictNotice: string | null;
  source: "url" | "manual";
}

export function useNewsletterStudioDraftState() {
  const router = useRouter();
  const pathname = usePathname() || "/broker/magazine-editor";
  const searchParams = useSearchParams();
  const { showUndoToast } = useUndoToast();
  const isNewParam =
    searchParams?.get?.("new") === "1" || searchParams?.get?.("new") === "true";

  // ── 1. 단계 및 기본 메타 상태 ──
  const [activeStep, setActiveStep] = useState<NewsletterStepKey>(
    () => resolveMagazineQueryAction(searchParams).step ?? "title",
  );
  const [activeIssueIndex, setActiveIssueIndex] = useState<number>(0);
  const explicitUrlStepOnMountRef = useRef<boolean>(
    Boolean(resolveMagazineQueryAction(searchParams).step),
  );
  const rawQueryCadence = searchParams?.get?.("cadence");
  const initialCadence: NewsletterCadence =
    rawQueryCadence === "daily" ||
    rawQueryCadence === "weekly" ||
    rawQueryCadence === "monthly"
      ? rawQueryCadence
      : "weekly";
  const [cadence, setCadence] = useState<NewsletterCadence>(initialCadence);
  const [aiAlternativeHeadlines, setAiAlternativeHeadlines] = useState<string[]>([]);
  const [issueDateStr, setIssueDateStr] = useState<string>(() => todayKst());
  const [editionCadenceFilter, setEditionCadenceFilter] = useState<
    NewsletterCadence | "special" | "all"
  >(initialCadence);
  const [editionStatusFilter, setEditionStatusFilter] = useState<
    "all" | "draft" | "published"
  >("all");
  const [editionSearchQuery, setEditionSearchQuery] = useState<string>("");
  const [listViewMode, setListViewMode] = useListViewMode();
  const [issueYear, setIssueYear] = useState<number>(() => kstParts().year);
  const [issueMonth, setIssueMonth] = useState<number>(() => kstParts().month);
  const [draftSlotSlugOverride, setDraftSlotSlugOverride] = useState<string | null>(null);

  const autoMeta = useMemo(
    () =>
      deriveCadenceIssueMeta(cadence, {
        year: issueYear,
        month: issueMonth,
        dateStr: issueDateStr,
      }),
    [cadence, issueYear, issueMonth, issueDateStr],
  );
  const effectiveSlotSlug = draftSlotSlugOverride || autoMeta.slug;

  // ── 2. 뉴스레터 통합 초안 상태 ──
  const [editionId, setEditionId] = useState<string | null>(null);
  const [brokerId, setBrokerId] = useState<string>("");
  const [brokerSlug, setBrokerSlug] = useState<string>("");
  const [brokerName, setBrokerName] = useState<string>("");
  const [brokerOffice, setBrokerOffice] = useState<string>("");
  const [brokerPhone, setBrokerPhone] = useState<string>("");
  const [brokerRegNumber, setBrokerRegNumber] = useState<string>("");
  const [brokerOfficeAddress, setBrokerOfficeAddress] = useState<string>("");
  const [brokerRepresentativeName, setBrokerRepresentativeName] = useState<string>("");
  const [headline, setHeadline] = useState<string>("");
  const [summary, setSummary] = useState<string>("");
  const [briefingTitle, setBriefingTitle] = useState<string>("");
  const [briefingBody, setBriefingBody] = useState<string>("");
  const [regionFocus, setRegionFocus] = useState<string>("");
  const [monthlyRegion, setMonthlyRegion] = useState<MonthlyRegionKey>("gbd");
  const [monthlyPairId, setMonthlyPairId] = useState<MonthlyChartPairId>("molit_bok");
  const [monthlyCharts, setMonthlyCharts] = useState<MonthlyRegionalChart[]>(() =>
    buildDefaultMonthlyGraphicPair("gbd", "molit_bok"),
  );
  const [monthlyLiveDbAvailable, setMonthlyLiveDbAvailable] = useState<boolean>(false);
  const [statTuneOpen, setStatTuneOpen] = useState<boolean>(false);
  const [marketTemp, setMarketTemp] = useState<MarketTemperature | null>(null);
  const [toneStance, setToneStance] = useState<NewsletterToneStance>("neutral");
  const [showMarketTempBadge, setShowMarketTempBadge] = useState<boolean>(false);
  const activeCadenceRef = useRef<NewsletterCadence>(cadence);
  activeCadenceRef.current = cadence;
  const activeToneStanceRef = useRef<NewsletterToneStance>(toneStance);
  activeToneStanceRef.current = toneStance;

  // ── 3. 매물·코너·발송 대상·중개사 개인 설정 상태 ──
  const [preferredRegions, setPreferredRegions] = useState<string[]>(() => [
    ...DEFAULT_PREFERRED_REGIONS,
  ]);
  const [preferredChannels, setPreferredChannels] = useState<SpecificNewsChannelId[]>(() => [
    ...DEFAULT_PREFERRED_CHANNELS,
  ]);
  const [newsPool, setNewsPool] = useState<NewsPoolItem[]>(() => [...CURATED_CHANNEL_POOL]);
  const newsPoolRef = useRef<NewsPoolItem[]>(newsPool);
  newsPoolRef.current = newsPool;
  const [unitIssues, setUnitIssues] = useState<AxiosUnitIssue[]>(() =>
    clusterArticlesIntoFiveIssues(CURATED_CHANNEL_POOL, {
      cadence: initialCadence,
      preferredRegions: DEFAULT_PREFERRED_REGIONS,
      preferredChannels: DEFAULT_PREFERRED_CHANNELS,
      toneStance: "neutral",
      allowCuratedFill: true,
      editorFullBrief: true,
    }),
  );
  const [previousIssuesSnapshot, setPreviousIssuesSnapshot] = useState<AxiosUnitIssue[] | null>(
    null,
  );
  const [savingPrefs, setSavingPrefs] = useState<boolean>(false);
  const [isAiClustering, setIsAiClustering] = useState<boolean>(false);
  const [deals, setDeals] = useState<AssignableDealItem[]>([]);
  const [selectedDealIds, setSelectedDealIds] = useState<string[]>([]);
  const [dealComments, setDealComments] = useState<Record<string, string>>({});
  const [sections, setSections] = useState<{ id: string; enabled: boolean }[]>(() =>
    buildDefaultEditorSections(initialCadence),
  );
  const [targetSegment, setTargetSegment] = useState<NewsletterTargetSegment>("all");
  const [editions, setEditions] = useState<SavedEditionSummary[]>([]);
  const [subscriberCount, setSubscriberCount] = useState<number>(0);
  const [highInterestCount, setHighInterestCount] = useState<number>(0);
  const [segmentCounts, setSegmentCounts] = useState<{
    all: number;
    buyer: number;
    seller: number;
  } | null>(null);
  const [segmentEligibleCounts, setSegmentEligibleCounts] = useState<{
    all: number;
    buyer: number;
    seller: number;
  } | null>(null);

  // ── 4. 정직한 저장·발행·발송·삭제확인 상태 ──
  const [saveState, setSaveState] = useState<HonestSaveState>("idle");
  const [localStorageMode, setLocalStorageMode] = useState<"none" | "local_only">("none");
  const [lastSavedAt, setLastSavedAt] = useState<Date | string | null>(null);
  const [isPublished, setIsPublished] = useState<boolean>(false);
  const [republishAsToday, setRepublishAsToday] = useState<boolean>(false);
  const [publishedUrl, setPublishedUrl] = useState<string | null>(null);
  const [sendMode, setSendMode] = useState<SendDeliveryMode>("now");
  const [isPrefsOpen, setIsPrefsOpen] = useState<boolean>(false);
  const [insightsTab, setInsightsTab] = useState<"subscribers" | "analytics">("subscribers");
  const [todayStr, setTodayStr] = useState<string>("");
  useEffect(() => {
    setTodayStr(todayKst());
  }, []);
  const [sendDisabled, setSendDisabled] = useState<boolean>(false);
  const [subscribersLoading, setSubscribersLoading] = useState<boolean>(
    () => typeof fetch !== "undefined",
  );
  const [subscribersLoadError, setSubscribersLoadError] = useState<string | null>(null);
  const [userExplicitlyChoseWebOnly, setUserExplicitlyChoseWebOnly] = useState<boolean>(false);
  const [isDealsCatalogLoaded, setIsDealsCatalogLoaded] = useState<boolean>(
    () => typeof fetch === "undefined",
  );
  const [pendingDealReplacement, setPendingDealReplacement] =
    useState<PendingDealReplacementState | null>(null);
  const replaceConfirmLockRef = useRef<boolean>(false);
  const [statusBanner, setStatusBanner] = useState<StatusBannerState | null>(null);
  const [pendingDeleteEdition, setPendingDeleteEdition] = useState<SavedEditionSummary | null>(
    null,
  );
  const [isWorkspaceHydrated, setIsWorkspaceHydrated] = useState<boolean>(false);
  const [hasUserEditedDraft, setHasUserEditedDraft] = useState<boolean>(false);
  const [userEditGeneration, setUserEditGeneration] = useState<number>(0);
  const userEditGenerationRef = useRef<number>(0);
  const editionGenerationRef = useRef<number>(0);
  const bumpEditionGeneration = useCallback(() => {
    editionGenerationRef.current += 1;
    return editionGenerationRef.current;
  }, []);
  const [pendingLocalDraftRestore, setPendingLocalDraftRestore] =
    useState<PendingLocalDraftRestore | null>(null);
  const [lastEditedIssueIdByEdition, setLastEditedIssueIdByEdition] = useState<
    Record<string, string>
  >({});
  const userSelectedSendModeRef = useRef<boolean>(false);
  const [isManualSyncing, setIsManualSyncing] = useState<boolean>(false);
  const manualSyncBusyRef = useRef<boolean>(false);
  const lastAutoSyncPullAtRef = useRef<number>(0);

  const hydratedRef = useRef(false);
  const restoredLocalIssuesRef = useRef(false);
  const savingLockRef = useRef(false);
  const lastSyncedEditionQueryRef = useRef<string | null>(null);
  const hydratedSlotKeyRef = useRef<string | null>(null);
  const scopeUidRef = useRef<string | null>(getLastActiveBrokerUserId());
  const serverRegionFocusByIdRef = useRef<Map<string, string>>(new Map());
  const lastSyncedRegionFocusRef = useRef<string>("");
  const userEditedSinceMountRef = useRef<boolean>(false);
  const appliedInitialParamsRef = useRef<boolean>(false);
  const initialNewParamRef = useRef<boolean>(isNewParam);
  const hasHandledNewQueryRef = useRef<boolean>(isNewParam);
  const handledAddDealIdRef = useRef<string | null>(null);
  const handledQueryDealsRef = useRef<string | null>(null);
  const selectedDealIdsRef = useRef<string[]>(selectedDealIds);
  selectedDealIdsRef.current = selectedDealIds;
  const dealCommentsRef = useRef<Record<string, string>>(dealComments);
  dealCommentsRef.current = dealComments;

  const syncUrlParams = useCallback(
    (
      nextEditionId: string | null,
      nextCadence: NewsletterCadence | "special",
      opts?: { openMobileEditor?: boolean; nextStep?: NewsletterStepKey },
    ) => {
      try {
        const baseSearch =
          typeof window !== "undefined" && window.location.search
            ? window.location.search
            : searchParams?.toString?.() ?? "";
        const params = new URLSearchParams(baseSearch);
        params.delete("new");
        if (nextEditionId) {
          params.set("editionId", nextEditionId);
          lastSyncedEditionQueryRef.current = nextEditionId;
          if (opts?.openMobileEditor && (!params.has("tab") || params.get("tab") === "list")) {
            params.set("tab", "editor");
          }
        } else {
          params.delete("editionId");
          params.delete("buildingId");
          lastSyncedEditionQueryRef.current = "";
          if (opts?.openMobileEditor) {
            params.set("tab", "editor");
          }
        }
        if (opts?.nextStep) {
          params.set("step", opts.nextStep);
        }
        params.set("cadence", nextCadence === "special" ? "weekly" : nextCadence);
        const qs = params.toString();
        router?.replace?.(qs ? `${pathname}?${qs}` : pathname);
      } catch {
        // ignore router mock edge cases
      }
    },
    [pathname, router, searchParams],
  );

  const hydrateFromParsedDraft = useCallback(
    (parsed: Record<string, unknown>, slotKey?: string) => {
      if (slotKey) {
        hydratedSlotKeyRef.current = slotKey;
      }
      const data = parseHydratedDraftData(parsed);
      if (data.isExplicitNewSlot) {
        setCadence(data.cadence);
        if (typeof data.issueYear === "number") setIssueYear(data.issueYear);
        if (typeof data.issueMonth === "number") setIssueMonth(data.issueMonth);
        if (data.issueDateStr) setIssueDateStr(data.issueDateStr);
        setDraftSlotSlugOverride(data.slotSlug);
        setEditionId(null);
        setHeadline("");
        setSummary("");
        setBriefingTitle("");
        setBriefingBody("");
        setRegionFocus("");
        lastSyncedRegionFocusRef.current = "";
        setSendMode("now");
        setUserExplicitlyChoseWebOnly(false);
        userSelectedSendModeRef.current = false;
        setMarketTemp(null);
        setToneStance("neutral");
        setShowMarketTempBadge(false);
        setSelectedDealIds([]);
        setDealComments({});
        setSections(data.sections);
        setMonthlyPairId(data.monthlyPairId);
        setMonthlyCharts(data.monthlyCharts);
        if (data.unitIssuesUpdate) setUnitIssues(data.unitIssuesUpdate.issues);
        setIsPublished(false);
        setPublishedUrl(null);
        setLocalStorageMode("none");
        setSaveState("idle");
        setLastSavedAt(null);
        setHasUserEditedDraft(false);
        return;
      }

      if (typeof data.headline === "string") setHeadline(data.headline);
      if (typeof data.summary === "string") setSummary(data.summary);
      if (typeof data.briefingTitle === "string") setBriefingTitle(data.briefingTitle);
      if (typeof data.briefingBody === "string") setBriefingBody(data.briefingBody);
      const restoredRegionFocus =
        typeof parsed.regionFocus === "string"
          ? parsed.regionFocus
          : typeof parsed.region_focus === "string"
            ? parsed.region_focus
            : undefined;
      if (restoredRegionFocus !== undefined) {
        setRegionFocus(restoredRegionFocus);
        if (data.syncStatus !== "local_dirty") {
          lastSyncedRegionFocusRef.current = restoredRegionFocus;
        }
      }
      if (typeof data.issueYear === "number") setIssueYear(data.issueYear);
      if (typeof data.issueMonth === "number") setIssueMonth(data.issueMonth);
      if (typeof parsed.cadence === "string") setCadence(data.cadence);
      if (data.issueDateStr) setIssueDateStr(data.issueDateStr);
      setDraftSlotSlugOverride(data.slotSlug);
      if (data.hasMarketTemp) setMarketTemp(data.marketTemp);
      setShowMarketTempBadge(data.showMarketTempBadge);
      setToneStance(
        parsed.toneStance === "positive" ||
          parsed.toneStance === "neutral" ||
          parsed.toneStance === "negative"
          ? parsed.toneStance
          : data.hasMarketTemp
            ? (mapMarketTempToToneStance(data.marketTemp) ?? "neutral")
            : data.toneStance,
      );
      setMonthlyRegion(data.monthlyRegion);
      setMonthlyPairId(data.monthlyPairId);
      setMonthlyCharts(data.monthlyCharts);
      setSections(data.sections);
      if (data.targetSegment) setTargetSegment(data.targetSegment);
      if (data.selectedDealIds) setSelectedDealIds(data.selectedDealIds);
      if (data.dealComments) setDealComments(data.dealComments);
      if (parsed.sendMode === "web_only") {
        setSendMode("web_only");
        setUserExplicitlyChoseWebOnly(true);
        userSelectedSendModeRef.current = true;
      } else if (parsed.sendMode === "schedule_0830" || parsed.sendMode === "now") {
        setSendMode(parsed.sendMode);
        setUserExplicitlyChoseWebOnly(false);
      }
      if (data.preferredPrefs) {
        setPreferredRegions(data.preferredPrefs.preferredRegions);
        setPreferredChannels(data.preferredPrefs.preferredChannels);
      }
      if (data.unitIssuesUpdate) {
        setUnitIssues(data.unitIssuesUpdate.issues);
        if (data.unitIssuesUpdate.markRestored) restoredLocalIssuesRef.current = true;
      }
      if (data.editionIdUpdate?.hasValue) setEditionId(data.editionIdUpdate.value);

      const resolvedRestoredEdId = data.editionIdUpdate?.hasValue
        ? data.editionIdUpdate.value
        : null;
      const resumeMeta = readEditionResumeMeta(
        resolveNewsletterScopeUid(brokerId, brokerSlug, scopeUidRef.current),
        resolvedRestoredEdId,
        data.slotSlug,
      );
      if (!explicitUrlStepOnMountRef.current) {
        const parsedLastStep =
          parsed.lastStep === "title" ||
          parsed.lastStep === "content" ||
          parsed.lastStep === "send" ||
          parsed.lastStep === "history"
            ? parsed.lastStep
            : undefined;
        const stepToRestore = resumeMeta?.lastStep ?? parsedLastStep;
        if (stepToRestore) setActiveStep(stepToRestore);
      }
      if (typeof resumeMeta?.activeIssueIndex === "number") {
        const maxIdx = Math.max(0, (data.unitIssuesUpdate?.issues?.length ?? 5) - 1);
        setActiveIssueIndex(Math.min(resumeMeta.activeIssueIndex, maxIdx));
      } else {
        setActiveIssueIndex(0);
      }

      if (data.syncStatus === "published") {
        if (data.publishedUrl) setPublishedUrl(data.publishedUrl);
        setIsPublished(true);
        setLocalStorageMode("none");
        setSaveState("saved");
        if (data.savedAt) setLastSavedAt(data.savedAt);
      } else if (data.syncStatus === "server_draft") {
        setPublishedUrl(null);
        setIsPublished(false);
        setLocalStorageMode("none");
        setSaveState("saved");
        if (data.savedAt) setLastSavedAt(data.savedAt);
      } else {
        setLocalStorageMode("local_only");
        setSaveState("dirty");
      }
    },
    [],
  );

  const persistLocalDraft = useCallback(
    (
      nextPatch?: Partial<{
        editionId: string | null;
        slotSlug: string | null;
        headline: string;
        summary: string;
        briefingTitle: string;
        briefingBody: string;
        issueYear: number;
        issueMonth: number;
        marketTemp: MarketTemperature | null;
        monthlyRegion: MonthlyRegionKey;
        monthlyPairId: MonthlyChartPairId;
        monthlyCharts: MonthlyRegionalChart[];
        selectedDealIds: string[];
        dealComments: Record<string, string>;
        preferredRegions: string[];
        preferredChannels: SpecificNewsChannelId[];
        unitIssues: AxiosUnitIssue[];
        sections: { id: string; enabled: boolean }[];
        targetSegment: NewsletterTargetSegment;
        cadence: NewsletterCadence;
        issueDateStr: string;
        regionFocus: string;
        sendMode: SendDeliveryMode;
        toneStance: NewsletterToneStance;
        showMarketTempBadge: boolean;
      }>,
      opts?: { skipUserEdit?: boolean },
    ) => {
      const targetEditionId =
        nextPatch && "editionId" in nextPatch ? (nextPatch.editionId ?? null) : editionId;
      const targetCadence = nextPatch?.cadence ?? cadence;
      const targetYear = nextPatch?.issueYear ?? issueYear;
      const targetMonth = nextPatch?.issueMonth ?? issueMonth;
      const targetDateStr = nextPatch?.issueDateStr ?? issueDateStr;
      const derivedSlug = deriveCadenceIssueMeta(targetCadence, {
        year: targetYear,
        month: targetMonth,
        dateStr: targetDateStr,
      }).slug;
      const targetSlotSlug =
        nextPatch && "slotSlug" in nextPatch
          ? nextPatch.slotSlug || derivedSlug
          : draftSlotSlugOverride || derivedSlug;
      const slotKey = makeSlotStorageKey(targetEditionId, targetCadence, targetSlotSlug);

      try {
        if (typeof window !== "undefined") {
          const nextToneStance = nextPatch?.toneStance ?? toneStance;
          const nextShowBadge =
            nextPatch && "showMarketTempBadge" in nextPatch
              ? Boolean(nextPatch.showMarketTempBadge)
              : showMarketTempBadge;
          const { payload, activeScopeUid } = buildLocalDraftStorageRecord(
            {
              brokerId,
              brokerSlug,
              editionId: targetEditionId,
              slotSlug: targetSlotSlug,
              headline: nextPatch?.headline ?? headline,
              summary: nextPatch?.summary ?? summary,
              briefingTitle: nextPatch?.briefingTitle ?? briefingTitle,
              briefingBody: nextPatch?.briefingBody ?? briefingBody,
              issueYear: targetYear,
              issueMonth: targetMonth,
              cadence: targetCadence,
              issueDateStr: targetDateStr,
              marketTemp:
                nextPatch && "marketTemp" in nextPatch
                  ? (nextPatch.marketTemp ?? null)
                  : marketTemp,
              toneStance: nextToneStance,
              showMarketTempBadge: nextShowBadge,
              monthlyRegion: nextPatch?.monthlyRegion ?? monthlyRegion,
              monthlyPairId: nextPatch?.monthlyPairId ?? monthlyPairId,
              monthlyCharts: nextPatch?.monthlyCharts ?? monthlyCharts,
              selectedDealIds: nextPatch?.selectedDealIds ?? selectedDealIds,
              dealComments: nextPatch?.dealComments ?? dealComments,
              preferredRegions: nextPatch?.preferredRegions ?? preferredRegions,
              preferredChannels: nextPatch?.preferredChannels ?? preferredChannels,
              unitIssues: nextPatch?.unitIssues ?? unitIssues,
              sections: nextPatch?.sections ?? sections,
              targetSegment: nextPatch?.targetSegment ?? targetSegment,
              publishedUrl: isPublished ? publishedUrl : null,
              serverPublished: false,
              serverSavedDraft: false,
            },
            scopeUidRef.current,
          );
          const nextRegionFocus =
            nextPatch && "regionFocus" in nextPatch ? (nextPatch.regionFocus ?? "") : regionFocus;
          const nextSendMode =
            nextPatch && "sendMode" in nextPatch ? (nextPatch.sendMode ?? "now") : sendMode;
          const localRecord = {
            ...payload,
            regionFocus: nextRegionFocus,
            sendMode: nextSendMode,
            toneStance: nextToneStance,
            showMarketTempBadge: nextShowBadge,
            lastStep: activeStep,
            activeIssueIndex,
          } as typeof payload & {
            regionFocus: string;
            sendMode: SendDeliveryMode;
            toneStance: NewsletterToneStance;
            showMarketTempBadge: boolean;
            lastStep: NewsletterStepKey;
            activeIssueIndex: number;
          };
          saveDraftRecordToSlots({ slotKey, activeScopeUid, payload: localRecord });
          hydratedSlotKeyRef.current = slotKey;
          if (!opts?.skipUserEdit) {
            userEditedSinceMountRef.current = true;
          }
        }
      } catch {
        // ignore storage quota errors
      }
      if (!opts?.skipUserEdit) {
        userEditGenerationRef.current += 1;
        setUserEditGeneration(userEditGenerationRef.current);
        setHasUserEditedDraft(true);
        setLocalStorageMode("local_only");
        setSaveState("dirty");
      }
    },
    [
      brokerId, brokerSlug, editionId, draftSlotSlugOverride, headline, summary,
      briefingTitle, briefingBody, issueYear, issueMonth, marketTemp, monthlyRegion,
      monthlyPairId, monthlyCharts, selectedDealIds, dealComments, preferredRegions,
      preferredChannels, unitIssues, sections, targetSegment, cadence, issueDateStr,
      regionFocus, sendMode, toneStance, showMarketTempBadge, isPublished, publishedUrl,
    ],
  );

  const persistCurrentSlotIfDirty = useCallback(() => {
    if (saveState !== "dirty" && saveState !== "conflict" && localStorageMode !== "local_only") return;
    try {
      if (typeof window === "undefined") return;
      const currentSlotKey = makeSlotStorageKey(editionId, cadence, effectiveSlotSlug);
      const { payload, activeScopeUid } = buildLocalDraftStorageRecord(
        {
          brokerId,
          brokerSlug,
          editionId,
          slotSlug: effectiveSlotSlug,
          headline,
          summary,
          briefingTitle,
          briefingBody,
          issueYear,
          issueMonth,
          cadence,
          issueDateStr,
          marketTemp,
          toneStance,
          showMarketTempBadge,
          monthlyRegion,
          monthlyPairId,
          monthlyCharts,
          selectedDealIds,
          dealComments,
          preferredRegions,
          preferredChannels,
          unitIssues,
          sections,
          targetSegment,
          publishedUrl: isPublished ? publishedUrl : null,
          serverPublished: false,
          serverSavedDraft: false,
        },
        scopeUidRef.current,
      );
      const localRecord = {
        ...payload,
        regionFocus,
        sendMode,
        toneStance,
        showMarketTempBadge,
      } as typeof payload & {
        regionFocus: string;
        sendMode: SendDeliveryMode;
        toneStance: NewsletterToneStance;
        showMarketTempBadge: boolean;
      };
      saveDraftRecordToSlots({
        slotKey: currentSlotKey,
        activeScopeUid,
        payload: localRecord,
        updateLastActive: false,
      });
    } catch {
      // ignore storage errors
    }
  }, [
    saveState, localStorageMode, editionId, cadence, effectiveSlotSlug, brokerId,
    brokerSlug, headline, summary, briefingTitle, briefingBody, issueYear, issueMonth,
    marketTemp, monthlyRegion, monthlyPairId, monthlyCharts, selectedDealIds,
    dealComments, preferredRegions, preferredChannels, unitIssues, sections,
    targetSegment, issueDateStr, regionFocus, sendMode, toneStance, showMarketTempBadge, isPublished, publishedUrl,
  ]);

  const applyEditionToEditorState = useCallback(
    (
      ed: SavedEditionSummary,
      opts?: {
        syncUrl?: boolean;
        openMobileEditor?: boolean;
        effectiveSlugOverride?: string;
        syncCadenceFilter?: boolean;
      },
    ) => {
      bumpEditionGeneration();
      userSelectedSendModeRef.current = false;
      setUserExplicitlyChoseWebOnly(false);
      setPendingDealReplacement(null);
      const targetSlotKey = makeSlotStorageKey(
        ed.id,
        ed.cadence ?? "monthly",
        ed.slug,
      );
      setPreviousIssuesSnapshot(null);

      const activeScopeUid = resolveNewsletterScopeUid(
        brokerId,
        opts?.effectiveSlugOverride ?? brokerSlug,
        scopeUidRef.current,
      );
      const f = resolveAppliedEditionFields(ed, (opts?.effectiveSlugOverride ?? brokerSlug).trim());
      let detectedPendingLocalDraft: PendingLocalDraftRestore | null = null;
      if (typeof window !== "undefined") {
        try {
          const parsedSlot = readScopedWorkspaceJson<Record<string, unknown> | null>(
            targetSlotKey,
            activeScopeUid,
            null,
          );
          if (parsedSlot) {
            const mismatch = isBrokerMismatch(
              parsedSlot,
              brokerId,
              opts?.effectiveSlugOverride ?? brokerSlug,
              activeScopeUid,
            );
            const isDirtySlot =
              !mismatch &&
              parsedSlot.serverPublished !== true &&
              parsedSlot.serverSavedDraft !== true &&
              parsedSlot.isExplicitNewSlot !== true;
            if (isDirtySlot && isLocalDraftDifferentFromServer(parsedSlot, f)) {
              // 서버 원고 기준본을 먼저 로드하고, 기기 임시본은 비교 모달에서 선택할 때까지 덮어쓰지 않음 (W03)
              detectedPendingLocalDraft = {
                editionId: ed.id,
                slotKey: targetSlotKey,
                serverEdition: ed,
                localDraft: { ...parsedSlot, editionId: ed.id },
              };
            }
          }
        } catch {
          // ignore storage errors
        }
      }

      setPendingLocalDraftRestore(detectedPendingLocalDraft);
      setEditionId(ed.id);
      setDraftSlotSlugOverride(null);
      setCadence(f.anchor.cadence);
      if (opts?.syncCadenceFilter) {
        setEditionCadenceFilter(f.anchor.cadence);
      }
      const resumeMeta = readEditionResumeMeta(
        activeScopeUid,
        ed.id,
        ed.slug,
      );
      if (resumeMeta?.lastStep && (opts?.syncUrl !== false || !explicitUrlStepOnMountRef.current)) {
        setActiveStep(resumeMeta.lastStep);
      }
      if (typeof resumeMeta?.activeIssueIndex === "number") {
        setActiveIssueIndex(
          Math.min(resumeMeta.activeIssueIndex, Math.max(0, f.unitIssues.length - 1)),
        );
      } else {
        setActiveIssueIndex(0);
      }
      setIssueYear(f.anchor.year);
      setIssueMonth(f.anchor.month);
      setIssueDateStr(f.issueDateStr);
      setHeadline(f.headline);
      setSummary(f.summary);
      setBriefingTitle(f.briefingTitle);
      setBriefingBody(f.briefingBody);
      setMarketTemp(f.marketTemp);
      setToneStance(f.toneStance);
      setShowMarketTempBadge(f.showMarketTempBadge);
      setMonthlyRegion(f.nextRegion);
      setMonthlyPairId(f.nextPair);
      setMonthlyCharts(f.monthlyCharts);
      setSelectedDealIds(f.selectedDealIds);
      setDealComments(f.dealComments);
      setUnitIssues(f.unitIssues);
      setSections(f.sections);
      setTargetSegment(f.resolvedSeg);
      const srvRegionFocus = serverRegionFocusByIdRef.current.get(ed.id) ?? "";
      setRegionFocus(srvRegionFocus);
      lastSyncedRegionFocusRef.current = srvRegionFocus;
      setSendMode("now");
      setRepublishAsToday(false);
      setIsPublished(f.publishedFlag);
      setPublishedUrl(f.publishedFlag ? f.resolvedPubUrl : null);
      setLocalStorageMode("none");
      setSaveState("saved");
      setLastSavedAt(f.lastSavedAt);
      setHasUserEditedDraft(false);
      setStatusBanner(
        detectedPendingLocalDraft
          ? {
              tone: "info",
              message:
                "이 기기에 저장된 수정본이 있습니다. 현재는 서버 원고를 기준으로 열려 있으며 비교 후 반영할 수 있습니다.",
            }
          : null,
      );

      try {
        if (typeof window !== "undefined") {
          writeLastActiveSlotKey(activeScopeUid, targetSlotKey);
          const parsedLegacy = readScopedWorkspaceJson<Record<string, unknown> | null>(
            LEGACY_DRAFT_STORAGE_KEY,
            activeScopeUid,
            null,
          );
          if (parsedLegacy && parsedLegacy.editionId !== ed.id) {
            removeScopedWorkspaceKey(LEGACY_DRAFT_STORAGE_KEY, activeScopeUid);
          }
          hydratedSlotKeyRef.current = targetSlotKey;
        }
      } catch {
        // ignore storage errors
      }

      if (opts?.syncUrl !== false) {
        syncUrlParams(ed.id, ed.cadence ?? f.anchor.cadence, {
          openMobileEditor: opts?.openMobileEditor,
        });
      }
    },
    [brokerId, brokerSlug, bumpEditionGeneration, syncUrlParams],
  );

  const currentServerEditionUpdatedAt = useMemo(
    () => (editionId ? editions.find((e) => e.id === editionId)?.updatedAt ?? null : null),
    [editionId, editions],
  );

  const handleServerDraftBootstrapped = useCallback(
    (bootstrapped: {
      editionId: string;
      editionLabel: string;
      updatedAt: string | null;
    }) => {
      setEditionId(bootstrapped.editionId);
      setDraftSlotSlugOverride(null);
      setEditions((prev) =>
        upsertBootstrappedDraftSummary(prev, {
          editionId: bootstrapped.editionId,
          editionLabel: bootstrapped.editionLabel,
          nowIso: bootstrapped.updatedAt,
          headline,
          yearMonthLabel: autoMeta.yearMonthLabel,
          summary,
          briefingTitle,
          briefingBody,
          marketTemp,
          toneStance,
          showMarketTempBadge,
          monthlyRegion,
          monthlyPairId,
          monthlyCharts,
          selectedDealIds,
          dealComments,
          unitIssues,
          sections,
          targetSegment,
          issueDateStr,
          cadence,
        }),
      );
      syncUrlParams(bootstrapped.editionId, cadence);
    },
    [
      headline, autoMeta.yearMonthLabel, selectedDealIds, briefingBody, summary, briefingTitle,
      marketTemp, toneStance, showMarketTempBadge, monthlyRegion, monthlyPairId, monthlyCharts,
      dealComments, unitIssues, sections, targetSegment, issueDateStr, cadence, syncUrlParams,
    ],
  );

  const handleServerDraftSynced = useCallback(
    (serverUpdatedAt: string | null) => {
      const uiIsoStr = serverUpdatedAt || new Date().toISOString();
      setLocalStorageMode("none");
      setSaveState("saved");
      setLastSavedAt(uiIsoStr);
      if (editionId) {
        setEditions((prev) =>
          applyServerDraftSyncedUpdate(prev, {
            editionId,
            isoStr: serverUpdatedAt,
            headline,
            summary,
            briefingTitle,
            briefingBody,
            marketTemp,
            toneStance,
            showMarketTempBadge,
            selectedDealIds,
            dealComments,
            unitIssues,
            sections,
            targetSegment,
          }),
        );
      }
      try {
        markSlotSyncedOnServer({
          brokerId,
          brokerSlug,
          scopeUidHint: scopeUidRef.current,
          editionId,
          cadence,
          effectiveSlotSlug,
          isoStr: uiIsoStr,
        });
      } catch {
        // ignore storage errors
      }
      if (regionFocus.trim().length > 0) {
        lastSyncedRegionFocusRef.current = "";
      }
    },
    [
      editionId, headline, selectedDealIds, briefingBody, summary, briefingTitle, marketTemp,
      toneStance, showMarketTempBadge, dealComments, unitIssues, sections, targetSegment,
      brokerId, brokerSlug, cadence, effectiveSlotSlug, regionFocus,
    ],
  );

  const buildEditionRegionPatchPayload = useCallback(
    (focusValue: string) => {
      const populatedMonthlyCharts = resolvePopulatedMonthlyCharts(
        cadence, sections, monthlyCharts, monthlyRegion, monthlyPairId,
      );
      const validUnitIssues = unitIssues
        .filter((u) => u.title.trim().length > 0 || u.brief.trim().length > 0)
        .slice(0, 8);
      const content: Record<string, unknown> = {
        headline: headline.trim(), summary: summary.trim(), briefing: briefingBody.trim(),
        ai_briefing: briefingBody.trim(), briefing_title: briefingTitle.trim(),
        briefing_body_md: briefingBody.trim(), market_temp: marketTemp,
        tone_stance: toneStance, show_market_temp_badge: showMarketTempBadge,
        featured_deal_ids: [...selectedDealIds], deal_comments: { ...dealComments },
        monthlyRegion, monthlyPairId, preferredRegions: [...preferredRegions],
        preferredChannels: [...preferredChannels], sections: [...sections],
        target_segment: targetSegment, issueDate: issueDateStr, regionFocus: focusValue.trim(),
        ...(validUnitIssues.length > 0 ? { unitIssues: validUnitIssues } : {}),
        ...(populatedMonthlyCharts.length > 0 ? { monthlyCharts: populatedMonthlyCharts } : {}),
      };
      return {
        title: headline.trim(), market_temp: marketTemp, cover_keywords: [],
        field_note: {
          question: "", buyerReaction: "", sellerReaction: "",
          marketJudgment: "", comment: briefingBody.trim(),
        },
        theme_title: briefingTitle.trim(), theme_body_md: briefingBody.trim(),
        featured_deal_ids: [...selectedDealIds], theme_color: "#6366f1",
        target_segments: [targetSegment], content,
      };
    },
    [
      briefingBody, briefingTitle, cadence, dealComments, headline, issueDateStr,
      marketTemp, toneStance, showMarketTempBadge, monthlyCharts, monthlyPairId,
      monthlyRegion, preferredChannels, preferredRegions, sections, selectedDealIds,
      summary, targetSegment, unitIssues,
    ],
  );

  const [brokerDeskComment, setBrokerDeskComment] = useState<string>("");
  const [generatedMyMoneyImpact, setGeneratedMyMoneyImpact] = useState<import("@/domain/magazine/v11/my-money-calculator").MyMoneyImpact | null>(null);
  const [marketDataStrip, setMarketDataStrip] = useState<import("@/domain/magazine/v11/market-data-strip").MarketDataStripV12 | null>(null);
  const [outlinkHeadlines, setOutlinkHeadlines] = useState<import("@/domain/magazine/v11/types").OutlinkHeadlineV115[]>([]);
  const activeSavedEditionForDesk = editionId ? editions.find((e) => e.id === editionId) ?? null : null;
  const deskPrompt = activeSavedEditionForDesk?.deskPrompt ?? null;
  const myMoneyImpact = generatedMyMoneyImpact ?? activeSavedEditionForDesk?.myMoneyImpact ?? null;

  useEffect(() => {
    setBrokerDeskComment(activeSavedEditionForDesk?.brokerDeskComment ?? "");
    setGeneratedMyMoneyImpact(null);
    const savedRec = activeSavedEditionForDesk as (Record<string, unknown> | null);
    const savedContent =
      savedRec?.content && typeof savedRec.content === "object"
        ? (savedRec.content as Record<string, unknown>)
        : null;
    const nextMarketStrip =
      savedRec?.marketDataStrip && typeof savedRec.marketDataStrip === "object"
        ? (savedRec.marketDataStrip as import("@/domain/magazine/v11/market-data-strip").MarketDataStripV12)
        : savedContent?.marketDataStrip && typeof savedContent.marketDataStrip === "object"
          ? (savedContent.marketDataStrip as import("@/domain/magazine/v11/market-data-strip").MarketDataStripV12)
          : null;
    setMarketDataStrip(nextMarketStrip);
    const rawOutlinks = Array.isArray(savedRec?.outlinkHeadlines)
      ? savedRec.outlinkHeadlines
      : Array.isArray(savedContent?.outlinkHeadlines)
        ? savedContent.outlinkHeadlines
        : [];
    setOutlinkHeadlines(
      rawOutlinks as import("@/domain/magazine/v11/types").OutlinkHeadlineV115[],
    );
  }, [editionId, activeSavedEditionForDesk?.brokerDeskComment, activeSavedEditionForDesk]);

  const autosave = useNewsletterServerDraftSync({
    hydrated: isWorkspaceHydrated, hasUserEdited: hasUserEditedDraft, userEditGeneration, editionId, brokerId,
    isPublished, cadence, effectiveSlotSlug, issueDateStr, headline, summary, briefingTitle,
    briefingBody, regionFocus, marketTemp, toneStance, showMarketTempBadge, monthlyRegion, monthlyPairId,
    monthlyCharts, selectedDealIds, dealComments, unitIssues, preferredRegions,
    preferredChannels, sections, targetSegment, deskPrompt, brokerDeskComment, myMoneyImpact,
    marketDataStrip: marketDataStrip as Record<string, unknown> | null,
    outlinkHeadlines,
    initialUpdatedAt: currentServerEditionUpdatedAt,
    onDraftBootstrapped: handleServerDraftBootstrapped,
    onServerSynced: handleServerDraftSynced,
    onSavingStatus: setSaveState,
    onStatusBanner: setStatusBanner,
  });

  const keepServerBaselineForLocalDraft = useCallback(() => {
    const pending = pendingLocalDraftRestore;
    setPendingLocalDraftRestore(null);
    setStatusBanner(null);
    if (!pending) return;
    try {
      markSlotSyncedOnServer({
        brokerId,
        brokerSlug,
        scopeUidHint: scopeUidRef.current,
        editionId: pending.editionId,
        cadence,
        effectiveSlotSlug,
        isoStr: pending.serverEdition.updatedAt ?? new Date().toISOString(),
      });
    } catch {
      // ignore storage errors
    }
  }, [brokerId, brokerSlug, cadence, effectiveSlotSlug, pendingLocalDraftRestore]);

  const applyLocalDraftRestore = useCallback(() => {
    const pending = pendingLocalDraftRestore;
    if (!pending) return;
    setPendingLocalDraftRestore(null);
    hydrateFromParsedDraft(pending.localDraft, pending.slotKey);
    userEditGenerationRef.current += 1;
    setUserEditGeneration(userEditGenerationRef.current);
    setHasUserEditedDraft(true);
    setLocalStorageMode("local_only");
    setSaveState("dirty");
    setStatusBanner({
      tone: "info",
      message: "이 기기에 저장되어 있던 수정본을 불러왔습니다. 저장을 눌러 서버에 반영해 주세요.",
    });
  }, [hydrateFromParsedDraft, pendingLocalDraftRestore]);

  const chooseServerInConflictCompare = useCallback(
    (serverEdition: {
      title?: string | null;
      content?: Record<string, unknown> | null;
      field_note?: Record<string, unknown> | null;
      updated_at?: string | null;
    }) => {
      const content =
        serverEdition.content && typeof serverEdition.content === "object"
          ? serverEdition.content
          : {};
      const fieldNote =
        serverEdition.field_note && typeof serverEdition.field_note === "object"
          ? serverEdition.field_note
          : {};
      const nextHeadline = String(
        serverEdition.title ?? content.headline ?? "",
      ).trim();
      const nextBriefing = String(
        content.briefing_body_md ??
          content.briefing ??
          fieldNote.comment ??
          "",
      ).trim();
      const nextIssues = Array.isArray(content.unitIssues)
        ? (content.unitIssues as AxiosUnitIssue[])
        : null;

      setHeadline(nextHeadline);
      if (typeof content.summary === "string") setSummary(content.summary);
      if (typeof content.briefing_title === "string") setBriefingTitle(content.briefing_title);
      setBriefingBody(nextBriefing);
      if (typeof content.regionFocus === "string") {
        setRegionFocus(content.regionFocus);
        lastSyncedRegionFocusRef.current = content.regionFocus;
      }
      if (nextIssues) setUnitIssues(nextIssues);

      const serverUpdatedAt = serverEdition.updated_at ?? null;
      autosave.acceptServerState(serverUpdatedAt);
      setLocalStorageMode("none");
      setSaveState("saved");
      setHasUserEditedDraft(false);
      if (serverUpdatedAt) setLastSavedAt(serverUpdatedAt);
      if (editionId) {
        setEditions((prev) =>
          prev.map((e) =>
            e.id === editionId
              ? {
                  ...e,
                  title: nextHeadline || e.title,
                  briefingBody: nextBriefing,
                  ...(nextIssues ? { unitIssues: nextIssues } : {}),
                  updatedAt: serverUpdatedAt ?? e.updatedAt,
                }
              : e,
          ),
        );
        try {
          markSlotSyncedOnServer({
            brokerId,
            brokerSlug,
            scopeUidHint: scopeUidRef.current,
            editionId,
            cadence,
            effectiveSlotSlug,
            isoStr: serverUpdatedAt ?? new Date().toISOString(),
          });
        } catch {
          // ignore storage errors
        }
      }
      setStatusBanner({
        tone: "success",
        message: "서버 최신 원고를 선택하여 현재 편집 화면에 반영했습니다.",
      });
    },
    [autosave, brokerId, brokerSlug, cadence, editionId, effectiveSlotSlug],
  );

  const applyMergedConflictAndSave = useCallback(
    async (
      merged: {
        headline: string;
        briefingBody: string;
        unitIssues: AxiosUnitIssue[];
      },
      comparedServerUpdatedAt: string | null,
    ): Promise<boolean> => {
      setHeadline(merged.headline);
      setBriefingBody(merged.briefingBody);
      setUnitIssues(merged.unitIssues);
      userEditGenerationRef.current += 1;
      setUserEditGeneration(userEditGenerationRef.current);
      setHasUserEditedDraft(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const ok = await autosave.saveWithExpectedUpdatedAt(comparedServerUpdatedAt);
      if (ok) {
        setStatusBanner({
          tone: "success",
          message: "병합한 원고를 서버에 안전하게 저장했습니다.",
        });
      }
      return ok;
    },
    [autosave],
  );

  // ── 초기 데이터 및 슬롯별 로컬·서버 초안 복원 ──
  useEffect(() => {
    let mounted = true;
    const initialUrlEditionId =
      searchParams?.get?.("editionId") ||
      searchParams?.get?.("edition") ||
      searchParams?.get?.("buildingId") ||
      null;
    const initialUrlCadence = searchParams?.get?.("cadence") || null;
    const initialScopeUid = scopeUidRef.current;
    const skipDraftResumeOnMount = initialNewParamRef.current;

    let initialDraft: Record<string, unknown> | null = null;
    let initialDraftKey: string | null = null;

    try {
      if (typeof window !== "undefined") {
        if (!skipDraftResumeOnMount) {
          const found = findScopedInitialDraftRecord({
            initialUrlEditionId,
            initialUrlCadence,
            targetScopeUid: initialScopeUid,
          });
          initialDraft = found.draft;
          initialDraftKey = found.key;
        }

        if (initialDraft) {
          hydrateFromParsedDraft(initialDraft, initialDraftKey ?? undefined);
        } else if (
          !initialUrlEditionId &&
          (initialUrlCadence === "daily" ||
            initialUrlCadence === "weekly" ||
            initialUrlCadence === "monthly")
        ) {
          setCadence(initialUrlCadence);
          setSections(buildDefaultEditorSections(initialUrlCadence));
        }
      }
    } catch {
      // localStorage 사용 불가 환경 무시
    }

    async function loadInitialWorkspace() {
      if (typeof fetch === "undefined") {
        setSubscribersLoading(false);
        setIsDealsCatalogLoaded(true);
        return;
      }
      const resetEditorFieldsToBlank = () => {
        restoredLocalIssuesRef.current = false;
        hydratedSlotKeyRef.current = null;
        initialDraft = null;
        initialDraftKey = null;
        setDraftSlotSlugOverride(null);
        setHeadline("");
        setSummary("");
        setBriefingTitle("");
        setBriefingBody("");
        setRegionFocus("");
        lastSyncedRegionFocusRef.current = "";
        setSendMode("now");
        setUserExplicitlyChoseWebOnly(false);
        userSelectedSendModeRef.current = false;
        setMarketTemp(null);
        setToneStance("neutral");
        setShowMarketTempBadge(false);
        setMonthlyRegion("gbd");
        setMonthlyPairId("molit_bok");
        setMonthlyCharts(buildDefaultMonthlyGraphicPair("gbd", "molit_bok"));
        setSelectedDealIds([]);
        setDealComments({});
        setSections(buildDefaultEditorSections("monthly"));
        setTargetSegment("all");
        setEditionId(null);
        setPublishedUrl(null);
        setIsPublished(false);
        setLocalStorageMode("none");
        setSaveState("idle");
        setLastSavedAt(null);
        setHasUserEditedDraft(false);
      };

      try {
        const buildingsPromise = fetch("/api/broker/buildings").then(
          (r) => r,
          () => null,
        );
        const [authUid, editionsRes] = await Promise.all([
          resolveBrowserBrokerUserId(),
          fetch("/api/magazine/editions?broker_id=me&type=all&limit=50", {
            cache: "no-store",
          }).then(
            (r) => r,
            () => null,
          ),
        ]);

        if (!mounted) return;

        if (
          editionsRes &&
          (editionsRes.status === 401 || editionsRes.status === 403)
        ) {
          purgeWorkspaceClientStorage();
          scopeUidRef.current = null;
          resetEditorFieldsToBlank();
          return;
        }

        if (!editionsRes) {
          setSubscribersLoadError("수신 대상을 확인하지 못했어요");
        } else if (!editionsRes.ok && editionsRes.status !== 404) {
          setSubscribersLoadError("수신 대상을 확인하지 못했어요");
          setStatusBanner({
            tone: "error",
            message: "뉴스레터 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
          });
        } else {
          setSubscribersLoadError(null);
        }

        if (editionsRes && editionsRes.ok) {
          const edJson = (await editionsRes.json().then(
            (v) => v,
            () => null,
          )) as Record<string, unknown> | null;
          if (edJson) {
            const currentBrokerId =
              (typeof edJson.brokerId === "string" && edJson.brokerId.trim()) ||
              authUid ||
              "";
            const rawSlug =
              typeof edJson.brokerSlug === "string" ? edJson.brokerSlug.trim() : "";
            const currentBrokerSlug = isUuidLike(rawSlug) ? "" : rawSlug;
            const verifiedScopeUid = resolveNewsletterScopeUid(
              currentBrokerId,
              currentBrokerSlug,
              authUid,
            );

            let switchedScope = false;
            if (verifiedScopeUid) {
              const syncRes = syncActiveBrokerSessionStorage(verifiedScopeUid);
              switchedScope =
                syncRes.switched ||
                Boolean(initialScopeUid && initialScopeUid !== verifiedScopeUid);
              scopeUidRef.current = verifiedScopeUid;
              if (switchedScope) {
                userEditedSinceMountRef.current = false;
              }
            }

            if (currentBrokerId) setBrokerId(currentBrokerId);
            setBrokerSlug(currentBrokerSlug);
            if (typeof edJson.brokerName === "string") setBrokerName(edJson.brokerName);
            if (typeof edJson.brokerOffice === "string") setBrokerOffice(edJson.brokerOffice);
            if (typeof edJson.brokerPhone === "string") setBrokerPhone(edJson.brokerPhone);
            if (typeof edJson.brokerRegNumber === "string") setBrokerRegNumber(edJson.brokerRegNumber);
            if (typeof edJson.brokerOfficeAddress === "string") setBrokerOfficeAddress(edJson.brokerOfficeAddress);
            if (typeof edJson.brokerRepresentativeName === "string") setBrokerRepresentativeName(edJson.brokerRepresentativeName);
            if (typeof edJson.subscriberCount === "number") {
              setSubscriberCount(edJson.subscriberCount);
            }
            if (typeof edJson.highInterestCount === "number") {
              setHighInterestCount(edJson.highInterestCount);
            }
            const parseSegRecord = (rawSeg: unknown) => {
              if (!rawSeg || typeof rawSeg !== "object") return null;
              const rec = rawSeg as Record<string, unknown>;
              if (
                typeof rec.all === "number" &&
                typeof rec.buyer === "number" &&
                typeof rec.seller === "number"
              ) {
                return { all: rec.all, buyer: rec.buyer, seller: rec.seller };
              }
              return null;
            };
            const parsedSegCounts = parseSegRecord(edJson.segmentCounts);
            if (parsedSegCounts) setSegmentCounts(parsedSegCounts);
            const parsedSegEligible = parseSegRecord(edJson.segmentEligibleCounts);
            if (parsedSegEligible) setSegmentEligibleCounts(parsedSegEligible);
            const bootstrapMeta = edJson.meta as { sendEnabled?: unknown } | undefined;
            const bootstrapRt = edJson.sendRuntimeStatus as { sendEnabled?: unknown } | undefined;
            const bootstrapSendEnabled =
              typeof bootstrapRt?.sendEnabled === "boolean"
                ? bootstrapRt.sendEnabled
                : typeof bootstrapMeta?.sendEnabled === "boolean"
                  ? bootstrapMeta.sendEnabled
                  : typeof edJson.sendEnabled === "boolean"
                    ? edJson.sendEnabled
                    : undefined;
            if (typeof bootstrapSendEnabled === "boolean") {
              setSendDisabled(!bootstrapSendEnabled);
            }

            let purgedActiveDraft = switchedScope;
            if (
              !purgedActiveDraft &&
              initialDraft &&
              isBrokerMismatch(
                initialDraft,
                currentBrokerId,
                currentBrokerSlug,
                verifiedScopeUid,
              )
            ) {
              purgedActiveDraft = true;
            }
            try {
              const legacyPurged = purgeMismatchedLegacyDraftKeys({
                initialDraftKey,
                currentBrokerId,
                currentBrokerSlug,
                verifiedScopeUid,
              });
              if (legacyPurged) purgedActiveDraft = true;
              if (purgedActiveDraft) {
                clearLastActiveSlotKey(initialScopeUid);
                resetEditorFieldsToBlank();
                if (verifiedScopeUid && !skipDraftResumeOnMount) {
                  const ownScoped = findScopedInitialDraftRecord({
                    initialUrlEditionId,
                    initialUrlCadence,
                    targetScopeUid: verifiedScopeUid,
                  });
                  if (
                    ownScoped.draft &&
                    !isBrokerMismatch(
                      ownScoped.draft,
                      currentBrokerId,
                      currentBrokerSlug,
                      verifiedScopeUid,
                    )
                  ) {
                    initialDraft = ownScoped.draft;
                    initialDraftKey = ownScoped.key;
                    hydrateFromParsedDraft(ownScoped.draft, ownScoped.key ?? undefined);
                  }
                }
              } else if (!initialScopeUid && verifiedScopeUid && !skipDraftResumeOnMount) {
                if (!initialDraft && !userEditedSinceMountRef.current) {
                  const ownScoped = findScopedInitialDraftRecord({
                    initialUrlEditionId,
                    initialUrlCadence,
                    targetScopeUid: verifiedScopeUid,
                  });
                  if (
                    ownScoped.draft &&
                    !isBrokerMismatch(
                      ownScoped.draft,
                      currentBrokerId,
                      currentBrokerSlug,
                      verifiedScopeUid,
                    )
                  ) {
                    initialDraft = ownScoped.draft;
                    initialDraftKey = ownScoped.key;
                    hydrateFromParsedDraft(ownScoped.draft, ownScoped.key ?? undefined);
                  }
                } else if (initialDraft && initialDraftKey) {
                  writeScopedWorkspaceJson(initialDraftKey, verifiedScopeUid, {
                    ...initialDraft,
                    ownerUserId: verifiedScopeUid,
                    brokerId: currentBrokerId || initialDraft.brokerId,
                  });
                  writeLastActiveSlotKey(verifiedScopeUid, initialDraftKey);
                }
              }
            } catch {
              // ignore storage errors
            }

            if (edJson.brokerPreferences && typeof edJson.brokerPreferences === "object") {
              const normPrefs = normalizeBrokerPreferences(edJson.brokerPreferences);
              setPreferredRegions(normPrefs.preferredRegions);
              setPreferredChannels(normPrefs.preferredChannels);
              if (!initialDraft) {
                const prefMonthlyRegion = mapPreferredRegionsToMonthlyKey(
                  normPrefs.preferredRegions,
                );
                setMonthlyRegion(prefMonthlyRegion);
                setMonthlyCharts(
                  buildDefaultMonthlyGraphicPair(prefMonthlyRegion, "molit_bok"),
                );
              }
              if (!restoredLocalIssuesRef.current) {
                const liveNewsOnly = newsPoolRef.current.filter(
                  (n) => !n.isCuratedFallback && !/^curated-/i.test(String(n.id ?? "")),
                );
                setUnitIssues((prev) => {
                  if (prev.length === 0) return prev;
                  const useLivePool = liveNewsOnly.length > 0;
                  return clusterArticlesIntoFiveIssues(
                    useLivePool ? liveNewsOnly : CURATED_CHANNEL_POOL,
                    {
                      cadence: activeCadenceRef.current,
                      preferredRegions: normPrefs.preferredRegions,
                      preferredChannels: normPrefs.preferredChannels,
                      toneStance: activeToneStanceRef.current,
                      allowCuratedFill: !useLivePool,
                      editorFullBrief: true,
                    },
                  );
                });
              }
            }

            if (Array.isArray(edJson.editions)) {
              syncServerRegionFocusMap(edJson.editions, serverRegionFocusByIdRef.current);
              const mapped: SavedEditionSummary[] = edJson.editions
                .filter(
                  (row): row is Record<string, unknown> => !!row && typeof row === "object",
                )
                .map((row) =>
                  mapServerEditionRowToSummary(
                    row,
                    currentBrokerSlug,
                    buildSafePublicUrl,
                  ),
                );
              setEditions(mapped);

              if (skipDraftResumeOnMount) {
                clearLastActiveSlotKey(verifiedScopeUid);
                const initCadence: NewsletterCadence =
                  initialUrlCadence === "daily" ||
                  initialUrlCadence === "weekly" ||
                  initialUrlCadence === "monthly"
                    ? initialUrlCadence
                    : "monthly";
                const initBaseSlug = deriveCadenceIssueMeta(initCadence, {
                  year: kstParts().year,
                  month: kstParts().month,
                  dateStr: todayKst(),
                }).slug;
                const hasCollision = mapped.some(
                  (e) =>
                    e.status === "published" &&
                    (e.cadence ?? "monthly") === initCadence &&
                    e.slug === initBaseSlug,
                );
                if (hasCollision) {
                  for (let suffix = 2; suffix <= 9; suffix++) {
                    const candidate = `${initBaseSlug}-${suffix}`;
                    const taken = mapped.some(
                      (e) =>
                        (e.cadence ?? "monthly") === initCadence &&
                        e.slug === candidate,
                    );
                    if (!taken) {
                      setDraftSlotSlugOverride(candidate);
                      break;
                    }
                  }
                }
              } else {
                const sessionKey = readLastActiveSlotKey(verifiedScopeUid);
                const sessionEditionId =
                  sessionKey &&
                  sessionKey.startsWith(SLOT_DRAFT_PREFIX) &&
                  !sessionKey.slice(SLOT_DRAFT_PREFIX.length).includes(":")
                    ? sessionKey.slice(SLOT_DRAFT_PREFIX.length)
                    : null;
                const explicitUrlCadenceForServer =
                  !initialUrlEditionId &&
                  (initialUrlCadence === "daily" ||
                    initialUrlCadence === "weekly" ||
                    initialUrlCadence === "monthly")
                    ? initialUrlCadence
                    : null;
                const allowedSessionEditionId =
                  sessionEditionId &&
                  (!explicitUrlCadenceForServer ||
                    mapped.some(
                      (e) => e.id === sessionEditionId && e.cadence === explicitUrlCadenceForServer,
                    ))
                    ? sessionEditionId
                    : null;
                const desiredEditionId =
                  initialUrlEditionId ||
                  allowedSessionEditionId ||
                  (initialDraft && typeof initialDraft.editionId === "string"
                    ? initialDraft.editionId
                    : null);

                if (desiredEditionId) {
                  const matchedServerEd = mapped.find((e) => e.id === desiredEditionId);
                  if (matchedServerEd) {
                    lastSyncedEditionQueryRef.current = matchedServerEd.id;
                    const draftBelongsToDesired =
                      initialDraft && initialDraft.editionId === matchedServerEd.id;
                    const draftIsDirty =
                      draftBelongsToDesired &&
                      initialDraft?.serverPublished !== true &&
                      initialDraft?.serverSavedDraft !== true;
                    const draftSavedAt =
                      draftBelongsToDesired && typeof initialDraft?.savedAt === "string"
                        ? initialDraft.savedAt
                        : "";
                    const serverUpdatedAt = matchedServerEd.updatedAt ?? "";
                    const draftIsNewerOrSame =
                      Boolean(draftBelongsToDesired) &&
                      Boolean(draftSavedAt) &&
                      (!serverUpdatedAt || draftSavedAt >= serverUpdatedAt);

                    if (!draftIsNewerOrSame) {
                      applyEditionToEditorState(matchedServerEd, {
                        syncUrl: false,
                        effectiveSlugOverride: currentBrokerSlug,
                        syncCadenceFilter: true,
                      });
                    } else {
                      restoredLocalIssuesRef.current = true;
                      if (draftIsDirty) {
                        userEditGenerationRef.current += 1;
                        setUserEditGeneration(userEditGenerationRef.current);
                        setHasUserEditedDraft(true);
                        setLocalStorageMode("local_only");
                        setSaveState("dirty");
                      }
                      if (typeof initialDraft?.regionFocus !== "string") {
                        const srvRf = serverRegionFocusByIdRef.current.get(matchedServerEd.id) ?? "";
                        if (srvRf) {
                          setRegionFocus(srvRf);
                          lastSyncedRegionFocusRef.current = srvRf;
                        }
                      }
                    }
                  }
                } else if (!initialDraft && !userEditedSinceMountRef.current) {
                  const resumableServerDraft = mapped.find(
                    (e) =>
                      e.status === "draft" &&
                      (!explicitUrlCadenceForServer ||
                        (e.cadence ?? "monthly") === explicitUrlCadenceForServer) &&
                      Boolean(
                        e.title.trim() ||
                          e.briefingBody?.trim() ||
                          e.summary?.trim() ||
                          (e.selectedDealIds && e.selectedDealIds.length > 0),
                      ),
                  );
                  if (resumableServerDraft) {
                    applyEditionToEditorState(resumableServerDraft, {
                      syncUrl: false,
                      effectiveSlugOverride: currentBrokerSlug,
                      syncCadenceFilter: true,
                    });
                  }
                }
              }
            }
          }
        } else if (authUid) {
          const syncRes = syncActiveBrokerSessionStorage(authUid);
          const switchedScope =
            syncRes.switched || Boolean(initialScopeUid && initialScopeUid !== authUid);
          scopeUidRef.current = authUid;
          setBrokerId(authUid);
          if (
            switchedScope ||
            (initialDraft && isBrokerMismatch(initialDraft, authUid, "", authUid))
          ) {
            clearLastActiveSlotKey(initialScopeUid);
            resetEditorFieldsToBlank();
            if (!skipDraftResumeOnMount) {
              const ownScoped = findScopedInitialDraftRecord({
                initialUrlEditionId,
                initialUrlCadence,
                targetScopeUid: authUid,
              });
              if (ownScoped.draft && !isBrokerMismatch(ownScoped.draft, authUid, "", authUid)) {
                initialDraft = ownScoped.draft;
                initialDraftKey = ownScoped.key;
                hydrateFromParsedDraft(ownScoped.draft, ownScoped.key ?? undefined);
              }
            }
          } else if (
            !skipDraftResumeOnMount &&
            !initialScopeUid &&
            !initialDraft &&
            !userEditedSinceMountRef.current
          ) {
            const ownScoped = findScopedInitialDraftRecord({
              initialUrlEditionId,
              initialUrlCadence,
              targetScopeUid: authUid,
            });
            if (ownScoped.draft && !isBrokerMismatch(ownScoped.draft, authUid, "", authUid)) {
              initialDraft = ownScoped.draft;
              initialDraftKey = ownScoped.key;
              hydrateFromParsedDraft(ownScoped.draft, ownScoped.key ?? undefined);
            }
          }
        }

        const buildingsRes = await buildingsPromise;
        if (!mounted) return;
        if (buildingsRes && buildingsRes.ok) {
          const bJson = (await buildingsRes.json().then(
            (v) => v,
            () => null,
          )) as Record<string, unknown> | null;
          const list = Array.isArray(bJson?.buildings)
            ? bJson.buildings
            : Array.isArray(bJson?.items)
              ? bJson.items
              : [];
          setDeals(mapBuildingRowsToAssignableDeals(list));
        } else if (
          buildingsRes &&
          !buildingsRes.ok &&
          buildingsRes.status !== 401 &&
          buildingsRes.status !== 403 &&
          buildingsRes.status !== 404
        ) {
          setStatusBanner((prev) =>
            prev ?? {
              tone: "error",
              message: "매물 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
            },
          );
        }
      } catch {
        if (mounted) {
          setSubscribersLoadError("수신 대상을 확인하지 못했어요");
          setStatusBanner({
            tone: "error",
            message: "초기 데이터를 불러오는 중 오류가 발생했어요. 로컬 작성 내용은 안전하게 유지됩니다.",
          });
        }
      } finally {
        if (mounted) {
          hydratedRef.current = true;
          setSubscribersLoading(false);
          setIsDealsCatalogLoaded(true);
          setIsWorkspaceHydrated(true);
        }
      }
    }

    void loadInitialWorkspace();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urlEditionId =
    searchParams?.get?.("editionId") ?? searchParams?.get?.("edition") ?? null;
  const urlCadence = searchParams?.get?.("cadence") ?? null;
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (
        urlCadence &&
        (urlCadence === "daily" || urlCadence === "weekly" || urlCadence === "monthly") &&
        !urlEditionId &&
        lastSyncedEditionQueryRef.current === null
      ) {
        setCadence(urlCadence);
      }
      if (!urlEditionId) return;
      if (lastSyncedEditionQueryRef.current === urlEditionId) return;
      const matched = editions.find((e) => e.id === urlEditionId);
      if (matched) {
        lastSyncedEditionQueryRef.current = urlEditionId;
        applyEditionToEditorState(matched, { syncUrl: false });
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlEditionId, urlCadence, editions]);

  const readCurrentStoredSlotSnapshot = useCallback(() => {
    if (typeof window === "undefined") return null;
    try {
      const activeScopeUid = resolveNewsletterScopeUid(
        brokerId,
        brokerSlug,
        scopeUidRef.current,
      );
      const slotKey = makeSlotStorageKey(editionId, cadence, effectiveSlotSlug);
      return readScopedWorkspaceJson<Record<string, unknown> | null>(
        slotKey,
        activeScopeUid,
        null,
      );
    } catch {
      return null;
    }
  }, [brokerId, brokerSlug, cadence, editionId, effectiveSlotSlug]);

  const cleanDealParamsFromUrl = useCallback(
    (keysToDelete: readonly ("addDealId" | "deals")[]) => {
      try {
        const baseSearch =
          (typeof window !== "undefined" && window.location.search) ||
          searchParams?.toString?.() ||
          "";
        const params = new URLSearchParams(baseSearch);
        let changed = false;
        for (const k of keysToDelete) {
          if (params.has(k)) {
            params.delete(k);
            changed = true;
          }
        }
        const qs = params.toString();
        const nextUrl = qs ? `${pathname}?${qs}` : pathname;
        router?.replace?.(nextUrl);
        if (
          changed &&
          typeof window !== "undefined" &&
          typeof window.history?.replaceState === "function"
        ) {
          window.history.replaceState(window.history.state, "", nextUrl);
        }
      } catch {
        // ignore router mock edge cases
      }
    },
    [pathname, router, searchParams],
  );

  const requestDealAddition = useCallback(
    (requestedIds: readonly string[], source: "url" | "manual" = "manual") => {
      const currentIds = selectedDealIdsRef.current;
      const plan = planFeaturedDealAdditions(
        currentIds,
        requestedIds,
        deals,
        MAX_NEWSLETTER_FEATURED_DEALS,
      );

      if (plan.kind === "noop") return plan;

      if (plan.kind === "already_included") {
        setActiveStep("content");
        setStatusBanner({
          tone: "success",
          message: "✓ 해당 딜카드는 이미 이번 호 추천 매물에 포함되어 있습니다.",
        });
        return plan;
      }

      if (plan.kind === "unresolved") {
        setActiveStep("content");
        setStatusBanner({
          tone: "warning",
          message:
            "요청한 매물을 현재 등록 매물 목록에서 확인하지 못해 기존 추천 매물 구성을 그대로 유지했습니다.",
        });
        return plan;
      }

      if (plan.kind === "added") {
        setSelectedDealIds(plan.nextIds);
        persistLocalDraft({ selectedDealIds: plan.nextIds });
        setActiveStep("content");
        setStatusBanner({
          tone: "success",
          message: "✓ 선택한 딜카드를 이번 호 추천 매물에 담았습니다.",
        });
        return plan;
      }

      const storedSlot = readCurrentStoredSlotSnapshot();
      const snapshotSavedAt =
        storedSlot && typeof storedSlot.savedAt === "string" ? storedSlot.savedAt : null;
      setActiveStep("content");
      setPendingDealReplacement({
        incomingDeals: plan.incomingDeals,
        selectedIncomingId: plan.incomingDeals[0]?.id ?? "",
        snapshotIds: [...currentIds],
        snapshotComments: { ...dealCommentsRef.current },
        snapshotSavedAt,
        snapshotServerUpdatedAt: currentServerEditionUpdatedAt,
        selectedEvictId: null,
        unresolvedIds: plan.unresolvedIds,
        conflictNotice: null,
        source,
      });
      return plan;
    },
    [currentServerEditionUpdatedAt, deals, persistLocalDraft, readCurrentStoredSlotSnapshot],
  );

  const selectDealReplacementTarget = useCallback((evictDealId: string) => {
    setPendingDealReplacement((prev) =>
      prev ? { ...prev, selectedEvictId: evictDealId, conflictNotice: null } : null,
    );
  }, []);

  const selectDealReplacementIncoming = useCallback((incomingDealId: string) => {
    setPendingDealReplacement((prev) =>
      prev ? { ...prev, selectedIncomingId: incomingDealId, conflictNotice: null } : null,
    );
  }, []);

  const cancelDealReplacement = useCallback(() => {
    replaceConfirmLockRef.current = false;
    setPendingDealReplacement(null);
  }, []);

  useEffect(() => {
    if (!pendingDealReplacement || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancelDealReplacement();
      }
    };
    const onPopState = () => {
      cancelDealReplacement();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("popstate", onPopState);
    };
  }, [cancelDealReplacement, pendingDealReplacement]);

  const confirmDealReplacement = useCallback((): boolean => {
    const pending = pendingDealReplacement;
    if (!pending || replaceConfirmLockRef.current) return false;
    const incomingDeal =
      pending.incomingDeals.find((d) => d.id === pending.selectedIncomingId) ??
      pending.incomingDeals[0];
    if (!incomingDeal) return false;

    replaceConfirmLockRef.current = true;
    try {
      const currentIds = selectedDealIdsRef.current;
      const storedSlot = readCurrentStoredSlotSnapshot();
      const storedIds =
        storedSlot && Array.isArray(storedSlot.selectedDealIds)
          ? storedSlot.selectedDealIds.filter((v): v is string => typeof v === "string")
          : null;
      const storedSavedAt =
        storedSlot && typeof storedSlot.savedAt === "string" ? storedSlot.savedAt : null;
      const storedComments: Record<string, string> | null =
        storedSlot && storedSlot.dealComments && typeof storedSlot.dealComments === "object"
          ? Object.fromEntries(
              Object.entries(storedSlot.dealComments as Record<string, unknown>).filter(
                (entry): entry is [string, string] => typeof entry[1] === "string",
              ),
            )
          : null;

      const inMemoryChanged =
        JSON.stringify(currentIds) !== JSON.stringify(pending.snapshotIds);
      const crossTabStoredChanged =
        (storedIds !== null &&
          JSON.stringify(storedIds) !== JSON.stringify(pending.snapshotIds)) ||
        (storedSavedAt !== null &&
          pending.snapshotSavedAt !== null &&
          storedSavedAt !== pending.snapshotSavedAt);
      const serverEditionChanged = Boolean(
        pending.snapshotServerUpdatedAt &&
          currentServerEditionUpdatedAt &&
          currentServerEditionUpdatedAt !== pending.snapshotServerUpdatedAt,
      );

      if (inMemoryChanged || crossTabStoredChanged || serverEditionChanged) {
        const latestIds = crossTabStoredChanged && storedIds ? storedIds : currentIds;
        const latestComments =
          crossTabStoredChanged && storedComments ? storedComments : dealCommentsRef.current;
        if (crossTabStoredChanged && storedIds) {
          setSelectedDealIds(storedIds);
          if (storedComments) setDealComments(storedComments);
        }
        if (isCandidateAlreadySelected(incomingDeal, latestIds)) {
          setPendingDealReplacement(null);
          setStatusBanner({
            tone: "info",
            message: "다른 탭에서 이미 해당 매물이 반영되어 중복 추가하지 않았습니다.",
          });
          return false;
        }
        setPendingDealReplacement({
          ...pending,
          snapshotIds: [...latestIds],
          snapshotComments: { ...latestComments },
          snapshotSavedAt: storedSavedAt,
          snapshotServerUpdatedAt: currentServerEditionUpdatedAt,
          selectedEvictId: null,
          conflictNotice:
            "다른 탭에서 추천 매물 구성이 변경되었습니다. 최신 목록을 확인한 뒤 바꿀 매물을 다시 선택해 주세요.",
        });
        return false;
      }

      const needsEviction = currentIds.length >= MAX_NEWSLETTER_FEATURED_DEALS;
      if (needsEviction && (!pending.selectedEvictId || !currentIds.includes(pending.selectedEvictId))) {
        return false;
      }

      const nextIds =
        pending.selectedEvictId && currentIds.includes(pending.selectedEvictId)
          ? currentIds.map((id) => (id === pending.selectedEvictId ? incomingDeal.id : id))
          : [...currentIds, incomingDeal.id].slice(0, MAX_NEWSLETTER_FEATURED_DEALS);

      const nextComments = { ...dealCommentsRef.current };
      if (pending.selectedEvictId) {
        delete nextComments[pending.selectedEvictId];
      }
      delete nextComments[incomingDeal.id];

      const evictedDeal = pending.selectedEvictId
        ? matchCandidateDeal(pending.selectedEvictId, deals)
        : null;

      setSelectedDealIds(nextIds);
      setDealComments(nextComments);
      setPendingDealReplacement(null);
      persistLocalDraft({ selectedDealIds: nextIds, dealComments: nextComments });
      setStatusBanner({
        tone: "success",
        message: evictedDeal?.title
          ? `✓ ${evictedDeal.title} 대신 ${incomingDeal.title} 매물을 추천 매물에 담았습니다.`
          : `✓ ${incomingDeal.title} 매물을 추천 매물에 담았습니다.`,
      });
      return true;
    } finally {
      replaceConfirmLockRef.current = false;
    }
  }, [
    currentServerEditionUpdatedAt,
    deals,
    pendingDealReplacement,
    persistLocalDraft,
    readCurrentStoredSlotSnapshot,
  ]);

  useEffect(() => {
    if (!isWorkspaceHydrated || appliedInitialParamsRef.current) return;
    appliedInitialParamsRef.current = true;
    const action = resolveMagazineQueryAction(searchParams);
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (action.insightsTab) {
        setInsightsTab(action.insightsTab);
        setActiveStep("history");
      }
      if (action.step) setActiveStep(action.step);
    });
    return () => {
      cancelled = true;
    };
  }, [isWorkspaceHydrated, searchParams]);

  useEffect(() => {
    if (!isWorkspaceHydrated || !isDealsCatalogLoaded) return;
    if (
      urlEditionId &&
      editions.some((e) => e.id === urlEditionId) &&
      lastSyncedEditionQueryRef.current !== urlEditionId
    ) {
      return;
    }
    const rawDealsParam = (searchParams?.get?.("deals") ?? "").trim();
    const rawAddDealId = (searchParams?.get?.("addDealId") ?? "").trim();

    if (!rawDealsParam) handledQueryDealsRef.current = null;
    if (!rawAddDealId) handledAddDealIdRef.current = null;

    const shouldApplyDeals = Boolean(rawDealsParam && handledQueryDealsRef.current !== rawDealsParam);
    const shouldApplyAdd = Boolean(rawAddDealId && handledAddDealIdRef.current !== rawAddDealId);
    if (!shouldApplyDeals && !shouldApplyAdd) return;

    const batchIds: string[] = [];
    const paramsToClean: ("addDealId" | "deals")[] = [];
    if (shouldApplyDeals) {
      handledQueryDealsRef.current = rawDealsParam;
      for (const s of rawDealsParam.split(",").map((v) => v.trim()).filter(Boolean)) {
        if (!batchIds.includes(s)) batchIds.push(s);
      }
      paramsToClean.push("deals");
    }
    if (shouldApplyAdd) {
      handledAddDealIdRef.current = rawAddDealId;
      if (!batchIds.includes(rawAddDealId)) {
        batchIds.push(rawAddDealId);
      }
      paramsToClean.push("addDealId");
    }

    if (batchIds.length > 0) {
      requestDealAddition(batchIds, "url");
    }
    if (paramsToClean.length > 0) {
      cleanDealParamsFromUrl(paramsToClean);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    searchParams,
    isWorkspaceHydrated,
    isDealsCatalogLoaded,
    deals,
    urlEditionId,
    editions,
    editionId,
  ]);

  // UX-12: 모든 진입 경로(?step=send 직접 진입, 탭 전환, 초안 복원, 대상 세그먼트 변경)에서
  // 수신 가능 0명 또는 발송 중지 상태일 때 유효 선택을 web_only로 일관 동기화하고, 복구 시 자동 승격하지 않는다.
  useEffect(() => {
    if (subscribersLoading || subscribersLoadError) return;
    const audienceCount = segmentCounts ? segmentCounts[targetSegment] : subscriberCount;
    const eligibleCount = segmentEligibleCounts
      ? segmentEligibleCounts[targetSegment]
      : audienceCount;
    const decision = resolveNewsletterSendDecision({
      desiredMode: sendMode,
      userExplicitlyChoseWebOnly,
      subscribersLoading,
      subscribersLoadError,
      subscriberCount,
      selectedAudienceCount: audienceCount,
      eligibleAudienceCount: eligibleCount,
      sendDisabled,
    });
    if (
      (decision.emailBlockReason === "zero_recipients" ||
        decision.emailBlockReason === "paused" ||
        decision.emailBlockReason === "provider_unconfigured") &&
      sendMode !== "web_only"
    ) {
      setSendMode("web_only");
    }
  }, [
    subscribersLoading,
    subscribersLoadError,
    segmentCounts,
    segmentEligibleCounts,
    targetSegment,
    subscriberCount,
    sendDisabled,
    sendMode,
    userExplicitlyChoseWebOnly,
  ]);

  const reloadSubscriberEligibility = useCallback(async () => {
    if (typeof fetch === "undefined") return;
    setSubscribersLoading(true);
    setSubscribersLoadError(null);
    try {
      const res = await fetch("/api/magazine/editions?broker_id=me&type=all&limit=50", {
        cache: "no-store",
      });
      if (!res.ok && res.status !== 404) {
        setSubscribersLoadError("수신 대상을 확인하지 못했어요");
        return;
      }
      const edJson = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!edJson || typeof edJson !== "object") {
        setSubscribersLoadError("수신 대상을 확인하지 못했어요");
        return;
      }
      if (typeof edJson.subscriberCount === "number") {
        setSubscriberCount(edJson.subscriberCount);
      }
      if (typeof edJson.highInterestCount === "number") {
        setHighInterestCount(edJson.highInterestCount);
      }
      const parseSeg = (rawSeg: unknown) => {
        if (!rawSeg || typeof rawSeg !== "object") return null;
        const rec = rawSeg as Record<string, unknown>;
        if (
          typeof rec.all === "number" &&
          typeof rec.buyer === "number" &&
          typeof rec.seller === "number"
        ) {
          return { all: rec.all, buyer: rec.buyer, seller: rec.seller };
        }
        return null;
      };
      const parsedSeg = parseSeg(edJson.segmentCounts);
      if (parsedSeg) setSegmentCounts(parsedSeg);
      const parsedElig = parseSeg(edJson.segmentEligibleCounts);
      if (parsedElig) setSegmentEligibleCounts(parsedElig);
      const meta = edJson.meta as { sendEnabled?: unknown } | undefined;
      const rt = edJson.sendRuntimeStatus as { sendEnabled?: unknown } | undefined;
      const rawEnabled =
        typeof rt?.sendEnabled === "boolean"
          ? rt.sendEnabled
          : typeof meta?.sendEnabled === "boolean"
            ? meta.sendEnabled
            : typeof edJson.sendEnabled === "boolean"
              ? edJson.sendEnabled
              : undefined;
      if (typeof rawEnabled === "boolean") {
        setSendDisabled(!rawEnabled);
      }
      setSubscribersLoadError(null);
    } catch {
      setSubscribersLoadError("수신 대상을 확인하지 못했어요");
    } finally {
      setSubscribersLoading(false);
    }
  }, []);

  const handleChangeActiveIssueIndex = useCallback(
    (nextIndex: number) => {
      const safeIdx = Math.max(0, Math.floor(nextIndex));
      setActiveIssueIndex(safeIdx);
      const activeScopeUid = resolveNewsletterScopeUid(
        brokerId,
        brokerSlug,
        scopeUidRef.current,
      );
      writeEditionResumeMeta(activeScopeUid, editionId, effectiveSlotSlug, {
        activeIssueIndex: safeIdx,
      });
    },
    [brokerId, brokerSlug, editionId, effectiveSlotSlug],
  );

  const handleSelectStep = useCallback(
    (
      nextStep: NewsletterStepKey,
      opts?: {
        preserveBanner?: boolean;
        editionIdOverride?: string | null;
        cadenceOverride?: NewsletterCadence | "special";
        openMobileEditor?: boolean;
      },
    ) => {
      setActiveStep(nextStep);
      if (
        typeof window !== "undefined" &&
        window.innerWidth < 1024 &&
        typeof window.scrollTo === "function"
      ) {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
      }
      if (nextStep === "send" && !userSelectedSendModeRef.current) {
        const eligibleForSeg = segmentEligibleCounts
          ? segmentEligibleCounts[targetSegment]
          : subscriberCount;
        if (subscriberCount === 0 || eligibleForSeg === 0 || sendDisabled) {
          setSendMode("web_only");
        }
      }
      const resolvedEdId =
        opts && "editionIdOverride" in opts ? (opts.editionIdOverride ?? null) : editionId;
      const activeScopeUid = resolveNewsletterScopeUid(
        brokerId,
        brokerSlug,
        scopeUidRef.current,
      );
      writeEditionResumeMeta(activeScopeUid, resolvedEdId, effectiveSlotSlug, {
        lastStep: nextStep,
      });
      if (!opts?.preserveBanner) setStatusBanner(null);
      syncUrlParams(
        resolvedEdId,
        opts?.cadenceOverride ?? cadence,
        { nextStep, ...(opts?.openMobileEditor ? { openMobileEditor: true } : {}) },
      );
    },
    [brokerId, brokerSlug, cadence, editionId, effectiveSlotSlug, syncUrlParams],
  );

  const findEditionFor = useCallback(
    (nextCadence: NewsletterCadence, slug: string) =>
      editions.find((e) => e.slug === slug && (e.cadence ?? "monthly") === nextCadence),
    [editions],
  );

  const computeDistinctSlotSlug = useCallback(
    (nextCadence: NewsletterCadence, baseSlug: string): string | null => {
      const matchingPublished = editions.some(
        (e) =>
          e.status === "published" &&
          (e.cadence ?? "monthly") === nextCadence &&
          e.slug === baseSlug,
      );
      if (!matchingPublished) return null;
      for (let suffix = 2; suffix <= 9; suffix++) {
        const candidate = `${baseSlug}-${suffix}`;
        const taken = editions.some(
          (e) => (e.cadence ?? "monthly") === nextCadence && e.slug === candidate,
        );
        if (!taken) return candidate;
      }
      return `${baseSlug}-${Date.now().toString(36).slice(-3)}`;
    },
    [editions],
  );

  const handleStartNewThisMonth = useCallback(
    (overrideCadence?: NewsletterCadence) => {
      bumpEditionGeneration();
      userSelectedSendModeRef.current = false;
      setUserExplicitlyChoseWebOnly(false);
      setPendingDealReplacement(null);
      setPendingLocalDraftRestore(null);
      persistCurrentSlotIfDirty();
      const nextCadence = overrideCadence ?? cadence;
      const nowKst = kstParts();
      const today = todayKst();
      const baseMeta = deriveCadenceIssueMeta(nextCadence, {
        year: nowKst.year,
        month: nowKst.month,
        dateStr: today,
      });
      const distinctSlug = computeDistinctSlotSlug(nextCadence, baseMeta.slug);
      const targetSlotSlug = distinctSlug ?? baseMeta.slug;

      setPreviousIssuesSnapshot(null);
      setCadence(nextCadence);
      setEditionCadenceFilter(nextCadence);
      setEditionId(null);
      setDraftSlotSlugOverride(distinctSlug);
      setIssueYear(nowKst.year);
      setIssueMonth(nowKst.month);
      setIssueDateStr(today);
      setHeadline("");
      setSummary("");
      setBriefingTitle("");
      setBriefingBody("");
      setRegionFocus("");
      lastSyncedRegionFocusRef.current = "";
      setSendMode("now");
      const mappedRegion = mapPreferredRegionsToMonthlyKey(preferredRegions);
      setMarketTemp(null);
      setToneStance("neutral");
      setShowMarketTempBadge(false);
      setMonthlyRegion(mappedRegion);
      setMonthlyPairId("molit_bok");
      setMonthlyCharts(buildDefaultMonthlyGraphicPair(mappedRegion, "molit_bok"));
      setSelectedDealIds([]);
      setDealComments({});
      setSections(buildDefaultEditorSections(nextCadence));
      setTargetSegment("all");
      setUnitIssues(
        clusterArticlesIntoFiveIssues(newsPool, {
          cadence: nextCadence,
          preferredRegions,
          preferredChannels,
          toneStance: "neutral",
          allowCuratedFill: newsPool.every((n) =>
            Boolean(n.isCuratedFallback || /^curated-/i.test(String(n.id ?? ""))),
          ),
          editorFullBrief: true,
        }),
      );
      setIsPublished(false);
      setPublishedUrl(null);
      handleSelectStep("title", {
        preserveBanner: true,
        editionIdOverride: null,
        cadenceOverride: nextCadence,
        openMobileEditor: true,
      });
      setLocalStorageMode("none");
      setSaveState("idle");
      setLastSavedAt(null);
      setHasUserEditedDraft(false);

      try {
        const markerKey = writeExplicitNewSlotMarker({
          brokerId,
          brokerSlug,
          scopeUidHint: scopeUidRef.current,
          nextCadence,
          targetSlotSlug,
          year: nowKst.year,
          month: nowKst.month,
          dateStr: today,
        });
        if (markerKey) hydratedSlotKeyRef.current = markerKey;
      } catch {
        // ignore storage errors
      }

      const meta = NEWSLETTER_CADENCE_META[nextCadence];
      setStatusBanner({
        tone: "info",
        message: distinctSlug
          ? `이미 발행된 ${baseMeta.yearMonthLabel} 뉴스레터를 덮어쓰지 않도록 새 추가 호(${distinctSlug}) 양식을 열었습니다.`
          : `${meta.periodWord} 새 ${meta.label} 뉴스레터 양식을 열었습니다. 표지 제목부터 작성해 보세요.`,
      });
    },
    [
      brokerId,
      brokerSlug,
      cadence,
      computeDistinctSlotSlug,
      handleSelectStep,
      newsPool,
      persistCurrentSlotIfDirty,
      preferredChannels,
      preferredRegions,
    ],
  );

  useEffect(() => {
    if (!isNewParam) {
      hasHandledNewQueryRef.current = false;
      return;
    }
    if (!isWorkspaceHydrated || hasHandledNewQueryRef.current) return;
    hasHandledNewQueryRef.current = true;
    handleStartNewThisMonth();
  }, [isNewParam, isWorkspaceHydrated, handleStartNewThisMonth]);

  const handleChangeCadence = useCallback(
    (nextCadence: NewsletterCadence) => {
      if (nextCadence === cadence) return;
      bumpEditionGeneration();
      userSelectedSendModeRef.current = false;
      setPendingLocalDraftRestore(null);
      const leavingSavedEdition = editionId !== null;
      persistCurrentSlotIfDirty();
      setDraftSlotSlugOverride(null);
      let nextYear = issueYear;
      let nextMonth = issueMonth;
      let nextDateStr = issueDateStr;
      let nextMeta = deriveCadenceIssueMeta(nextCadence, {
        year: nextYear,
        month: nextMonth,
        dateStr: nextDateStr,
      });
      let match = findEditionFor(nextCadence, nextMeta.slug);
      if (!match && leavingSavedEdition) {
        const nowKst = kstParts();
        const today = todayKst();
        nextYear = nowKst.year;
        nextMonth = nowKst.month;
        nextDateStr = today;
        setIssueYear(nextYear);
        setIssueMonth(nextMonth);
        setIssueDateStr(nextDateStr);
        nextMeta = deriveCadenceIssueMeta(nextCadence, {
          year: nextYear,
          month: nextMonth,
          dateStr: nextDateStr,
        });
        match = findEditionFor(nextCadence, nextMeta.slug);
      }
      setCadence(nextCadence);
      setEditionCadenceFilter(nextCadence);
      if (match) {
        applyEditionToEditorState(match);
      } else {
        setEditionId(null);
        setIsPublished(false);
        setPublishedUrl(null);
        const targetSlotKey = makeSlotStorageKey(null, nextCadence, nextMeta.slug);
        let loadedSlotDraft = false;
        try {
          if (typeof window !== "undefined") {
            const activeScopeUid = resolveNewsletterScopeUid(
              brokerId,
              brokerSlug,
              scopeUidRef.current,
            );
            const parsedSlot = readScopedWorkspaceJson<Record<string, unknown> | null>(
              targetSlotKey,
              activeScopeUid,
              null,
            );
            if (
              parsedSlot &&
              !isBrokerMismatch(parsedSlot, brokerId, brokerSlug, activeScopeUid)
            ) {
              hydrateFromParsedDraft(parsedSlot, targetSlotKey);
              writeLastActiveSlotKey(activeScopeUid, targetSlotKey);
              loadedSlotDraft = true;
            }
          }
        } catch {
          // ignore storage errors
        }
        if (!loadedSlotDraft) {
          const baseSections = buildDefaultEditorSections(nextCadence);
          setHeadline("");
          setSummary("");
          setBriefingTitle("");
          setBriefingBody("");
          setRegionFocus("");
          lastSyncedRegionFocusRef.current = "";
          setMarketTemp(null);
          setToneStance("neutral");
          setShowMarketTempBadge(false);
          setSelectedDealIds([]);
          setDealComments({});
          setActiveIssueIndex(0);
          setSections(baseSections);
          const nextIssues = clusterArticlesIntoFiveIssues(newsPool, {
            cadence: nextCadence,
            preferredRegions,
            preferredChannels,
            dealKeywords: [],
            toneStance: "neutral",
            allowCuratedFill: newsPool.every((n) =>
              Boolean(n.isCuratedFallback || /^curated-/i.test(String(n.id ?? ""))),
            ),
            editorFullBrief: true,
          });
          setUnitIssues(nextIssues);
          persistLocalDraft(
            {
              editionId: null,
              slotSlug: null,
              cadence: nextCadence,
              issueYear: nextYear,
              issueMonth: nextMonth,
              issueDateStr: nextDateStr,
              headline: "",
              summary: "",
              briefingTitle: "",
              briefingBody: "",
              regionFocus: "",
              marketTemp: null,
              toneStance: "neutral",
              showMarketTempBadge: false,
              selectedDealIds: [],
              dealComments: {},
              sections: baseSections,
              unitIssues: nextIssues,
            },
            { skipUserEdit: true },
          );
        }
        syncUrlParams(null, nextCadence);
      }
      setStatusBanner({
        tone: "info",
        message: `${NEWSLETTER_CADENCE_META[nextCadence].label} 새 작성 양식(${nextMeta.yearMonthLabel})으로 전환했어요. 지난 호 내용을 가져오려면 목록의 '복제'를 눌러 주세요.`,
      });
    },
    [
      applyEditionToEditorState,
      brokerId,
      brokerSlug,
      cadence,
      editionId,
      findEditionFor,
      hydrateFromParsedDraft,
      issueDateStr,
      issueMonth,
      issueYear,
      newsPool,
      persistCurrentSlotIfDirty,
      persistLocalDraft,
      preferredChannels,
      preferredRegions,
      syncUrlParams,
    ],
  );

  const handleChangeIssueDate = useCallback(
    (nextDate: string) => {
      if (!isValidIsoDate(nextDate)) return;
      bumpEditionGeneration();
      persistCurrentSlotIfDirty();
      setDraftSlotSlugOverride(null);
      setIssueDateStr(nextDate);
      const nextMeta = deriveCadenceIssueMeta(cadence, { dateStr: nextDate });
      const match = findEditionFor(cadence, nextMeta.slug);
      if (match) {
        applyEditionToEditorState(match);
        return;
      }
      setEditionId(null);
      setIsPublished(false);
      setPublishedUrl(null);
      persistLocalDraft({ editionId: null, slotSlug: null, issueDateStr: nextDate });
      syncUrlParams(null, cadence);
    },
    [applyEditionToEditorState, cadence, findEditionFor, persistCurrentSlotIfDirty, persistLocalDraft, syncUrlParams],
  );

  const handleChangeYearMonth = useCallback(
    (meta: AutoIssueMetadata) => {
      bumpEditionGeneration();
      persistCurrentSlotIfDirty();
      setDraftSlotSlugOverride(null);
      setIssueYear(meta.year);
      setIssueMonth(meta.month);
      const existingMatch = findEditionFor("monthly", meta.slug);
      if (existingMatch) {
        applyEditionToEditorState(existingMatch);
        return;
      }
      const freshIssueDate = todayKst();
      setEditionId(null);
      setIsPublished(false);
      setPublishedUrl(null);
      setIssueDateStr(freshIssueDate);
      persistLocalDraft({
        editionId: null,
        slotSlug: null,
        issueYear: meta.year,
        issueMonth: meta.month,
        issueDateStr: freshIssueDate,
      });
      syncUrlParams(null, cadence);
    },
    [applyEditionToEditorState, cadence, findEditionFor, persistCurrentSlotIfDirty, persistLocalDraft, syncUrlParams],
  );

  const handleSelectExistingEdition = useCallback(
    (ed: SavedEditionSummary) => {
      persistCurrentSlotIfDirty();
      applyEditionToEditorState(ed, { syncUrl: true, openMobileEditor: true });
    },
    [applyEditionToEditorState, persistCurrentSlotIfDirty],
  );

  const handleDuplicateEdition = useCallback(
    (ed: SavedEditionSummary, e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      bumpEditionGeneration();
      userSelectedSendModeRef.current = false;
      setPendingLocalDraftRestore(null);
      persistCurrentSlotIfDirty();
      const c = buildClonedEditionState(ed, computeDistinctSlotSlug);

      setPreviousIssuesSnapshot(null);
      setEditionId(null);
      setDraftSlotSlugOverride(c.distinctSlug);
      setCadence(c.anchor.cadence);
      setIssueYear(c.anchor.year);
      setIssueMonth(c.anchor.month);
      setIssueDateStr(c.clonedIssueDateStr);
      const clonedRegionFocus = serverRegionFocusByIdRef.current.get(ed.id) ?? "";
      setHeadline(c.clonedHeadline);
      setSummary(ed.summary ?? "");
      setBriefingTitle(ed.briefingTitle ?? "");
      setBriefingBody(ed.briefingBody ?? "");
      setRegionFocus(clonedRegionFocus);
      lastSyncedRegionFocusRef.current = "";
      const clonedToneStance =
        ed.toneStance ?? mapMarketTempToToneStance(ed.marketTemp) ?? "neutral";
      const clonedShowBadge = ed.showMarketTempBadge === true;
      setSendMode("now");
      setMarketTemp(ed.marketTemp ?? null);
      setToneStance(clonedToneStance);
      setShowMarketTempBadge(clonedShowBadge);
      setMonthlyRegion(c.clonedRegion);
      setMonthlyPairId(c.clonedPair);
      setMonthlyCharts(c.clonedCharts);
      setSelectedDealIds(c.clonedSelectedDealIds);
      setDealComments(c.clonedDealComments);
      setUnitIssues(c.clonedUnitIssues);
      setSections(c.clonedSections);
      setTargetSegment(c.clonedSegment);
      setIsPublished(false);
      setPublishedUrl(null);
      handleSelectStep("title", {
        preserveBanner: true,
        editionIdOverride: null,
        cadenceOverride: c.anchor.cadence,
        openMobileEditor: true,
      });

      persistLocalDraft({
        editionId: null,
        slotSlug: c.distinctSlug,
        cadence: c.anchor.cadence,
        issueYear: c.anchor.year,
        issueMonth: c.anchor.month,
        issueDateStr: c.clonedIssueDateStr,
        headline: c.clonedHeadline,
        summary: ed.summary ?? "",
        briefingTitle: ed.briefingTitle ?? "",
        briefingBody: ed.briefingBody ?? "",
        regionFocus: clonedRegionFocus,
        sendMode: "now",
        marketTemp: ed.marketTemp ?? null,
        toneStance: clonedToneStance,
        showMarketTempBadge: clonedShowBadge,
        monthlyRegion: c.clonedRegion,
        monthlyPairId: c.clonedPair,
        monthlyCharts: c.clonedCharts,
        selectedDealIds: c.clonedSelectedDealIds,
        dealComments: c.clonedDealComments,
        unitIssues: c.clonedUnitIssues,
        sections: c.clonedSections,
        targetSegment: c.clonedSegment,
      });
      setStatusBanner({
        tone: "info",
        message: "선택한 뉴스레터를 새 초안으로 복제했어요. 제목과 내용을 다듬어 보세요.",
      });
    },
    [computeDistinctSlotSlug, handleSelectStep, persistCurrentSlotIfDirty, persistLocalDraft],
  );

  const handleRequestDeleteEdition = useCallback(
    (ed: SavedEditionSummary, e?: React.MouseEvent<HTMLButtonElement>) => {
      e?.stopPropagation();
      setPendingDeleteEdition(ed);
    },
    [],
  );

  const handleConfirmDeleteEdition = useCallback(async () => {
    const ed = pendingDeleteEdition;
    if (!ed) return;
    setPendingDeleteEdition(null);

    const snapshot = { ...ed };
    setEditions((prev) => prev.filter((item) => item.id !== ed.id));

    try {
      if (typeof window !== "undefined") {
        const activeScopeUid = resolveNewsletterScopeUid(
          brokerId,
          brokerSlug,
          scopeUidRef.current,
        );
        removeScopedWorkspaceKey(
          makeSlotStorageKey(ed.id, ed.cadence ?? "monthly", ed.slug),
          activeScopeUid,
        );
      }
    } catch {
      // ignore storage errors
    }

    if (editionId === ed.id) {
      setEditionId(null);
      setIsPublished(false);
      setPublishedUrl(null);
      setHeadline("");
      setSummary("");
      setBriefingTitle("");
      setBriefingBody("");
      setMarketTemp(null);
      setToneStance("neutral");
      setShowMarketTempBadge(false);
      setSelectedDealIds([]);
      setDealComments({});
      setLocalStorageMode("none");
      setSaveState("idle");
      setHasUserEditedDraft(false);
      syncUrlParams(null, cadence);
    }

    if (isUuidLike(ed.id)) {
      const delRes = await fetch(
        `/api/magazine/editions?id=${encodeURIComponent(ed.id)}`,
        { method: "DELETE" },
      ).then((r) => r, () => null);
      if (!delRes || (!delRes.ok && delRes.status !== 404)) {
        setEditions((prev) => [snapshot, ...prev]);
        setStatusBanner({
          tone: "error",
          message: !delRes
            ? "삭제에 실패했습니다. 네트워크 연결을 확인해 주세요."
            : "뉴스레터 삭제에 실패했어요. 잠시 후 다시 시도해 주세요.",
        });
        return;
      }
    }

    showUndoToast({
      message: `"${snapshot.title || snapshot.slug}" 뉴스레터를 삭제했어요.`,
      variant: "destructive",
      undoLabel: "되돌리기",
      undoAction: async () => {
        const restoredId = await executeRemoteEditionRestore(snapshot);
        const restoredEntry: SavedEditionSummary = { ...snapshot, id: restoredId };
        setEditions((prev) =>
          prev.some((item) => item.id === restoredEntry.id)
            ? prev
            : [restoredEntry, ...prev],
        );
        applyEditionToEditorState(restoredEntry);
      },
    });
  }, [
    applyEditionToEditorState,
    brokerId,
    brokerSlug,
    cadence,
    editionId,
    pendingDeleteEdition,
    showUndoToast,
    syncUrlParams,
  ]);

  const handleManualSync = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (manualSyncBusyRef.current) return;
      manualSyncBusyRef.current = true;
      if (!opts?.silent) setIsManualSyncing(true);
      try {
        // W03: 재진입·탭 복귀·창 포커스(silent)에서는 쓰기 0건 보장, 명시적 수동 동기화 + 실제 사용자 수정이 있을 때만 저장
        if (
          !opts?.silent &&
          !isPublished &&
          isUuidLike(editionId) &&
          saveState === "dirty" &&
          autosave.dirty &&
          userEditGenerationRef.current > 0
        ) {
          await autosave.saveNow();
        }
        const res = await fetch("/api/magazine/editions?broker_id=me&type=all&limit=50", {
          cache: "no-store",
        });
        if (!res.ok) {
          if (!opts?.silent && res.status !== 401 && res.status !== 404) {
            setStatusBanner({
              tone: "error",
              message: "최신 뉴스레터 상태를 동기화하지 못했어요. 잠시 후 다시 시도해 주세요.",
            });
          }
          return;
        }
        const edJson = (await res.json().then((v) => v, () => null)) as Record<string, unknown> | null;
        if (!edJson) return;
        if (typeof edJson.subscriberCount === "number") {
          setSubscriberCount(edJson.subscriberCount);
        }
        if (typeof edJson.highInterestCount === "number") {
          setHighInterestCount(edJson.highInterestCount);
        }
        if (Array.isArray(edJson.editions)) {
          syncServerRegionFocusMap(edJson.editions, serverRegionFocusByIdRef.current);
          const currentSlug = brokerSlug || "";
          const mapped: SavedEditionSummary[] = edJson.editions
            .filter(
              (row): row is Record<string, unknown> => !!row && typeof row === "object",
            )
            .map((row) =>
              mapServerEditionRowToSummary(row, currentSlug, buildSafePublicUrl),
            );
          setEditions(mapped);
        }
      } catch {
        if (!opts?.silent) {
          setStatusBanner({
            tone: "error",
            message: "네트워크 오류로 동기화에 실패했어요. 연결 상태를 확인해 주세요.",
          });
        }
      } finally {
        manualSyncBusyRef.current = false;
        setIsManualSyncing(false);
      }
    },
    [autosave, brokerSlug, editionId, isPublished, saveState],
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (/jsdom/i.test(navigator.userAgent || "")) return;
    const pullIfIdle = () => {
      if (document.visibilityState === "hidden") return;
      if (
        savingLockRef.current ||
        saveState === "saving" ||
        saveState === "conflict" ||
        saveState === "dirty" ||
        saveState === "error" ||
        userEditGenerationRef.current > 0
      ) {
        return;
      }
      const nowMs = Date.now();
      if (nowMs - lastAutoSyncPullAtRef.current < 2500) return;
      lastAutoSyncPullAtRef.current = nowMs;
      void handleManualSync({ silent: true });
    };
    document.addEventListener("visibilitychange", pullIfIdle);
    window.addEventListener("focus", pullIfIdle);
    return () => {
      document.removeEventListener("visibilitychange", pullIfIdle);
      window.removeEventListener("focus", pullIfIdle);
    };
  }, [handleManualSync, saveState]);

  const recordEditedIssueId = useCallback(
    (issueId: string | null | undefined) => {
      const cleanId = (issueId ?? "").trim();
      if (!cleanId) return;
      const key = editionId || effectiveSlotSlug || "default";
      setLastEditedIssueIdByEdition((prev) =>
        prev[key] === cleanId ? prev : { ...prev, [key]: cleanId },
      );
    },
    [editionId, effectiveSlotSlug],
  );
  const lastEditedIssueId =
    lastEditedIssueIdByEdition[editionId || effectiveSlotSlug || "default"] ?? null;

  return {
    activeStep,
    setActiveStep,
    activeIssueIndex,
    handleChangeActiveIssueIndex,
    lastEditedIssueId,
    recordEditedIssueId,
    cadence,
    issueDateStr,
    setIssueDateStr,
    editionCadenceFilter,
    setEditionCadenceFilter,
    editionStatusFilter,
    setEditionStatusFilter,
    editionSearchQuery,
    setEditionSearchQuery,
    listViewMode,
    setListViewMode,
    issueYear,
    issueMonth,
    draftSlotSlugOverride,
    setDraftSlotSlugOverride,
    autoMeta,
    effectiveSlotSlug,
    editionId,
    setEditionId,
    brokerId,
    brokerSlug,
    setBrokerSlug,
    brokerName,
    brokerOffice,
    brokerPhone,
    brokerRegNumber,
    brokerOfficeAddress,
    brokerRepresentativeName,
    headline,
    setHeadline,
    aiAlternativeHeadlines,
    setAiAlternativeHeadlines,
    summary,
    setSummary,
    briefingTitle,
    setBriefingTitle,
    briefingBody,
    setBriefingBody,
    regionFocus,
    setRegionFocus,
    monthlyRegion,
    setMonthlyRegion,
    monthlyPairId,
    setMonthlyPairId,
    monthlyCharts,
    setMonthlyCharts,
    monthlyLiveDbAvailable,
    setMonthlyLiveDbAvailable,
    statTuneOpen,
    setStatTuneOpen,
    marketTemp,
    setMarketTemp,
    toneStance,
    setToneStance,
    showMarketTempBadge,
    setShowMarketTempBadge,
    preferredRegions,
    setPreferredRegions,
    preferredChannels,
    setPreferredChannels,
    newsPool,
    setNewsPool,
    unitIssues,
    setUnitIssues,
    previousIssuesSnapshot,
    setPreviousIssuesSnapshot,
    savingPrefs,
    setSavingPrefs,
    isAiClustering,
    setIsAiClustering,
    deals,
    selectedDealIds,
    setSelectedDealIds,
    dealComments,
    setDealComments,
    sections,
    setSections,
    targetSegment,
    setTargetSegment,
    editions,
    setEditions,
    subscriberCount,
    setSubscriberCount,
    highInterestCount,
    setHighInterestCount,
    segmentCounts,
    setSegmentCounts,
    segmentEligibleCounts,
    setSegmentEligibleCounts,
    saveState,
    setSaveState,
    localStorageMode,
    setLocalStorageMode,
    lastSavedAt,
    setLastSavedAt,
    isPublished,
    setIsPublished,
    republishAsToday,
    setRepublishAsToday,
    publishedUrl,
    setPublishedUrl,
    sendMode,
    setSendMode,
    isPrefsOpen,
    setIsPrefsOpen,
    insightsTab,
    setInsightsTab,
    todayStr,
    sendDisabled,
    setSendDisabled,
    subscribersLoading,
    subscribersLoadError,
    setSubscribersLoadError,
    reloadSubscriberEligibility,
    userExplicitlyChoseWebOnly,
    setUserExplicitlyChoseWebOnly,
    isDealsCatalogLoaded,
    pendingDealReplacement,
    requestDealAddition,
    selectDealReplacementTarget,
    selectDealReplacementIncoming,
    confirmDealReplacement,
    cancelDealReplacement,
    statusBanner,
    setStatusBanner,
    pendingDeleteEdition,
    setPendingDeleteEdition,
    isWorkspaceHydrated,
    hasUserEditedDraft,
    isManualSyncing,
    editionGenerationRef,
    userEditGeneration,
    userEditGenerationRef,
    pendingLocalDraftRestore,
    setPendingLocalDraftRestore,
    keepServerBaselineForLocalDraft,
    applyLocalDraftRestore,
    chooseServerInConflictCompare,
    applyMergedConflictAndSave,
    userSelectedSendModeRef,
    savingLockRef,
    scopeUidRef,
    hydratedSlotKeyRef,
    serverRegionFocusByIdRef,
    lastSyncedRegionFocusRef,
    autosave,
    buildEditionRegionPatchPayload,
    syncUrlParams,
    persistLocalDraft,
    handleSelectStep,
    handleStartNewThisMonth,
    handleChangeCadence,
    handleChangeIssueDate,
    handleChangeYearMonth,
    handleSelectExistingEdition,
    handleDuplicateEdition,
    handleRequestDeleteEdition,
    handleConfirmDeleteEdition,
    handleManualSync,
    deskPrompt,
    brokerDeskComment,
    setBrokerDeskComment,
    myMoneyImpact,
    setMyMoneyImpact: setGeneratedMyMoneyImpact,
    marketDataStrip,
    setMarketDataStrip,
    outlinkHeadlines,
    setOutlinkHeadlines,
  };
}
