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
import type { AssignableDealItem } from "@/components/magazine-editor/DealSlotAssigner";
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

export function mergeAddedDealId(
  currentIds: string[],
  addDealId: string,
  availableDeals: Array<{ id: string; buildingId?: string | null; title?: string }>,
  maxFeatured = 6,
): {
  nextIds: string[];
  addedId: string | null;
  alreadyIncluded: boolean;
  matchedTitle?: string;
  evictedId?: string | null;
} {
  const clean = (addDealId ?? "").trim();
  if (!clean) {
    return { nextIds: currentIds, addedId: null, alreadyIncluded: false, evictedId: null };
  }
  const matched = availableDeals.find(
    (d) => d.id === clean || d.buildingId === clean,
  );
  const targetId = matched ? matched.id : clean;
  const matchedTitle = matched?.title;

  if (currentIds.includes(targetId)) {
    return {
      nextIds: currentIds,
      addedId: targetId,
      alreadyIncluded: true,
      matchedTitle,
      evictedId: null,
    };
  }

  const evictedId =
    currentIds.length >= maxFeatured ? currentIds[maxFeatured - 1] ?? null : null;
  const nextIds =
    currentIds.length >= maxFeatured
      ? [targetId, ...currentIds.slice(0, maxFeatured - 1)]
      : [...currentIds, targetId];

  return {
    nextIds,
    addedId: targetId,
    alreadyIncluded: false,
    matchedTitle,
    evictedId,
  };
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
  >("all");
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
  const [unitIssues, setUnitIssues] = useState<AxiosUnitIssue[]>(() =>
    clusterArticlesIntoFiveIssues(CURATED_CHANNEL_POOL, {
      cadence: initialCadence,
      preferredRegions: DEFAULT_PREFERRED_REGIONS,
      preferredChannels: DEFAULT_PREFERRED_CHANNELS,
      toneStance: "neutral",
      allowCuratedFill: true,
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
  const selectedDealIdsRef = useRef<string[]>(selectedDealIds);
  selectedDealIdsRef.current = selectedDealIds;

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
      opts?: { syncUrl?: boolean; openMobileEditor?: boolean; effectiveSlugOverride?: string },
    ) => {
      bumpEditionGeneration();
      userSelectedSendModeRef.current = false;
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
      const nowIso = bootstrapped.updatedAt ?? new Date().toISOString();
      setEditionId(bootstrapped.editionId);
      setDraftSlotSlugOverride(null);
      setEditions((prev) =>
        upsertBootstrappedDraftSummary(prev, {
          editionId: bootstrapped.editionId,
          editionLabel: bootstrapped.editionLabel,
          nowIso,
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
    (syncedAt: Date | string) => {
      const isoStr =
        typeof syncedAt === "string" ? syncedAt : syncedAt.toISOString();
      setLocalStorageMode("none");
      setSaveState("saved");
      setLastSavedAt(syncedAt);
      if (editionId) {
        setEditions((prev) =>
          applyServerDraftSyncedUpdate(prev, {
            editionId,
            isoStr,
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
          isoStr,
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

  const autosave = useNewsletterServerDraftSync({
    hydrated: isWorkspaceHydrated, hasUserEdited: hasUserEditedDraft, userEditGeneration, editionId, brokerId,
    isPublished, cadence, effectiveSlotSlug, issueDateStr, headline, summary, briefingTitle,
    briefingBody, regionFocus, marketTemp, toneStance, showMarketTempBadge, monthlyRegion, monthlyPairId,
    monthlyCharts, selectedDealIds, dealComments, unitIssues, preferredRegions,
    preferredChannels, sections, targetSegment, initialUpdatedAt: currentServerEditionUpdatedAt,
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
      searchParams?.get?.("editionId") || searchParams?.get?.("buildingId") || null;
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
      if (typeof fetch === "undefined") return;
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

        if (editionsRes && !editionsRes.ok && editionsRes.status !== 404) {
          setStatusBanner({
            tone: "error",
            message: "뉴스레터 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
          });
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
            const bootstrapSendEnabled =
              typeof bootstrapMeta?.sendEnabled === "boolean"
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
                setUnitIssues((prev) =>
                  prev.length > 0
                    ? clusterArticlesIntoFiveIssues(CURATED_CHANNEL_POOL, {
                        cadence: activeCadenceRef.current,
                        preferredRegions: normPrefs.preferredRegions,
                        preferredChannels: normPrefs.preferredChannels,
                        toneStance: activeToneStanceRef.current,
                        allowCuratedFill: true,
                      })
                    : prev,
                );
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

                    if (draftIsDirty || !draftIsNewerOrSame) {
                      applyEditionToEditorState(matchedServerEd, {
                        syncUrl: false,
                        effectiveSlugOverride: currentBrokerSlug,
                      });
                    } else {
                      restoredLocalIssuesRef.current = true;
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
          setStatusBanner({
            tone: "error",
            message: "초기 데이터를 불러오는 중 오류가 발생했어요. 로컬 작성 내용은 안전하게 유지됩니다.",
          });
        }
      } finally {
        if (mounted) {
          hydratedRef.current = true;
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

  const urlEditionId = searchParams?.get?.("editionId") ?? null;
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

  useEffect(() => {
    if (!isWorkspaceHydrated || appliedInitialParamsRef.current) return;
    appliedInitialParamsRef.current = true;
    const action = resolveMagazineQueryAction(searchParams);
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (action.dealIds.length > 0) {
        setSelectedDealIds((prev) => Array.from(new Set([...action.dealIds, ...prev])));
      }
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
    if (!isWorkspaceHydrated) return;
    const rawAddDealId = searchParams?.get?.("addDealId") ?? "";
    const cleanAddDealId = rawAddDealId.trim();
    if (!cleanAddDealId) {
      handledAddDealIdRef.current = null;
      return;
    }
    if (handledAddDealIdRef.current === cleanAddDealId) return;
    handledAddDealIdRef.current = cleanAddDealId;

    const res = mergeAddedDealId(selectedDealIdsRef.current, cleanAddDealId, deals);
    if (!res.addedId) return;

    setSelectedDealIds(res.nextIds);
    persistLocalDraft({ selectedDealIds: res.nextIds });
    setActiveStep("content");
    setStatusBanner({
      tone: res.evictedId ? "info" : "success",
      message: res.alreadyIncluded
        ? "✓ 해당 딜카드는 이미 이번 호 추천 매물에 포함되어 있습니다."
        : res.evictedId
          ? "⚠ 추천 매물 6건 한도가 차서 기존 마지막 매물 대신 새 매물을 담았습니다. 아래 목록에서 구성을 조정할 수 있어요."
          : "✓ 선택한 딜카드를 이번 호 추천 매물에 담았습니다.",
    });

    try {
      const baseSearch =
        searchParams?.toString?.() ||
        (typeof window !== "undefined" ? window.location.search : "");
      const params = new URLSearchParams(baseSearch);
      params.delete("addDealId");
      const qs = params.toString();
      router?.replace?.(qs ? `${pathname}?${qs}` : pathname);
    } catch {
      // ignore router mock edge cases
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, isWorkspaceHydrated, deals]);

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
    statusBanner,
    setStatusBanner,
    pendingDeleteEdition,
    setPendingDeleteEdition,
    isWorkspaceHydrated,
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
  };
}
