"use client";

import React, { Suspense, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BarChart3, Copy, Save, Trash2 } from "lucide-react";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { EditorHeaderActionButton } from "@/components/workspace/list/WorkspaceList";
import {
  useEditorPreviewSync, PreviewCausalityBar,
  type PreviewLifecycleState, type EditorUnitTarget,
} from "@/components/workspace/preview-sync";
import { useListViewMode } from "@/components/workspace/list/useListViewMode";
import { UndoToastProvider, useUndoToast } from "@/components/workspace/UndoConfirmToast";
import {
  getLastActiveBrokerUserId, purgeWorkspaceClientStorage, readScopedWorkspaceJson,
  removeScopedWorkspaceKey, resolveBrowserBrokerUserId, syncActiveBrokerSessionStorage, writeScopedWorkspaceJson,
} from "@/lib/workspace/storage-namespace";
import type { AutoIssueMetadata } from "@/components/magazine-editor/IssueMetadataForm";
import type { AssignableDealItem } from "@/components/magazine-editor/DealSlotAssigner";
import { getNextPublishHint } from "@/components/magazine-editor/MagazinePublishChecklist";
import type { MagazineDraftSnapshot } from "@/components/broker/studio/MagazineQuickDraftCard";
import type { NewsletterTargetSegment } from "@/components/broker/studio/SendListSummaryBar";
import type { BulkImportApiResult } from "@/components/workspace/inbox/ContactBulkImportModal";
import type { MonthlyRegionKey } from "@/domain/magazine/monthly-stats-charts";
import { buildDefaultMonthlyGraphicPair, mapPreferredRegionsToMonthlyKey, type MonthlyChartPairId } from "@/domain/magazine/monthly-stats-hydration";
import { normalizeReadableBriefingText } from "@/lib/magazine/simple-format";
import { clusterArticlesIntoFiveIssues, formatMarketBriefingThreeBullets, formatSingleLineTitle, normalizeMarketBriefingPlain, resolveUnitIssuesFromData } from "@/domain/magazine/issue-clustering";
import { DEFAULT_PREFERRED_REGIONS, DEFAULT_PREFERRED_CHANNELS, normalizeBrokerPreferences } from "@/domain/magazine/broker-preferences";
import { CURATED_CHANNEL_POOL, TONE_STANCE_META, resolveNewsChannel, type NewsChannelId, type NewsPoolItem, type NewsletterToneStance, type SpecificNewsChannelId } from "@/domain/magazine/news-channels";
import type { AxiosUnitIssue, MarketTemperature, MonthlyRegionalChart } from "@/domain/magazine/types";
import { copyText, copyTextFromPromise, COPY_FAILED_MESSAGE } from "@/lib/ux/clipboard";
import { EditorOutreachTab } from "@/components/magazine-editor/EditorOutreachTab";
import { EditorAnalyticsTab } from "@/components/magazine-editor/EditorAnalyticsTab";
import { MAGAZINE_SEND_DAY_LABEL } from "@/lib/magazine/schedule-labels";
import { buildNewsletterKakaoGreeting } from "@/lib/magazine/kakao-greeting";
import { shareKakaoFeed, getSiteOrigin } from "@/lib/kakao/share";
import { kstParts, toKstDate, todayKst } from "@/lib/magazine/kst";
import { buildOgImageUrl, resolvePublicBaseUrl } from "@/lib/magazine/share-urls";
import { NEWSLETTER_CADENCE_META, deriveCadenceIssueMeta, normalizeNewsletterCadence, parseCadenceAnchor, type NewsletterCadence } from "@/lib/magazine/newsletter-cadence";
import { TERMS, type HonestSaveState } from "@/lib/ux/lexicon";
import {
  LEGACY_DRAFT_STORAGE_KEY, SLOT_DRAFT_PREFIX, appendTargetSegmentToUrl, buildApiErrorStatusBanner,
  buildDefaultEditorSections, buildSafePublicUrl, clearLastActiveSlotKey, isBrokerMismatch,
  isUuidLike, isValidIsoDate, makeSlotStorageKey, mapBuildingRowsToAssignableDeals,
  mapMarketTempToToneStance, mapServerEditionRowToSummary, mapToneStanceToMarketTemp,
  normalizeEditorSections, normalizeMonthlyPairId, normalizeMonthlyRegion,
  normalizeSavedMonthlyCharts, normalizeTargetSegment, readLastActiveSlotKey,
  resolveMagazineQueryAction, resolveNewsletterScopeUid, writeLastActiveSlotKey,
  type LocalNewsletterDraft, type NewsletterStepKey, type SavedEditionSummary, type StatusBannerState,
} from "./_components/magazine-workspace-types";
import { EditionDeleteModal } from "./_components/EditionDeleteModal";
import { EditionListSidebar, editionDisplayTitle } from "./_components/EditionListSidebar";
import { NewsletterTitleStepPanel } from "./_components/NewsletterTitleStepPanel";
import { NewsletterContentStepPanel } from "./_components/NewsletterContentStepPanel";
import { NewsletterSendStepPanel, type SendDeliveryMode } from "./_components/NewsletterSendStepPanel";
import { NewsletterDeliveryReceiptsPanel, type DeliveryReceiptRowItem, type DistributionSummaryRowItem } from "./_components/NewsletterDeliveryReceiptsPanel";
import { type DistributeOutcomeCardData } from "./_components/distribute-result-helper";
import { MagazineStatusBanner, NewsletterPreviewBody, NewsletterPrimaryActionButton } from "./_components/NewsletterPreviewSlot";
import { useNewsletterServerDraftSync } from "./_hooks/useNewsletterServerDraftSync";
import {
  buildIssueRequestBody, buildLocalDraftStorageRecord, buildPublishPatchBody, buildSelectedDealSnapshots,
  parseServerSaveSuccess, resolveFallbackIssueIsoDate, resolvePopulatedMonthlyCharts, resolvePublishPatchSuccessUrl,
  saveDraftRecordToSlots, upsertSavedEditionSummary, upsertBootstrappedDraftSummary, applyServerDraftSyncedUpdate,
} from "./_lib/edition-payload";
import { applyMonthlyChartFieldPatch, buildClonedEditionState, buildNewsletterEditorSyncUnits, executeRemoteEditionRestore, requestAiNewsClusterIssues } from "./_lib/edition-helpers";
import { executeSendSelectedEdition, patchEditionRegionFocusRequest, scheduleRegionFocusPatch, syncServerRegionFocusMap } from "./_lib/edition-dispatch";
import { findScopedInitialDraftRecord, markSlotSyncedOnServer, mergeIncomingNewsPool, parseHydratedDraftData, purgeMismatchedLegacyDraftKeys, resolveAppliedEditionFields, writeExplicitNewSlotMarker } from "./_lib/edition-bootstrap";

export {
  getPrimaryTabsForCadence,
  type EditorPrimaryTabKey,
  type EditorPrimaryTabDef,
  type NewsletterStepKey,
} from "./_components/magazine-workspace-types";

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
} {
  const clean = (addDealId ?? "").trim();
  if (!clean) {
    return { nextIds: currentIds, addedId: null, alreadyIncluded: false };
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
    };
  }

  const nextIds =
    currentIds.length >= maxFeatured
      ? [targetId, ...currentIds.slice(0, maxFeatured - 1)]
      : [...currentIds, targetId];

  return {
    nextIds,
    addedId: targetId,
    alreadyIncluded: false,
    matchedTitle,
  };
}

const STEP_TABS: readonly {
  key: NewsletterStepKey;
  label: string;
  shortDesc: string;
}[] = [
  { key: "title", label: "1. 제목", shortDesc: "연·월 선택 및 표지 제목" },
  { key: "content", label: "2. 내용", shortDesc: "시장 브리핑과 추천 매물" },
  { key: "send", label: "3. 보내기", shortDesc: "받을 고객 확인 및 발송" },
  { key: "history", label: "4. 발송·수신확인", shortDesc: "발송 내역 · 열람(수신) 확인 · 구독자" },
] as const;

function MagazineEditorWorkspace() {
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
  const [cadence, setCadence] = useState<NewsletterCadence>("monthly");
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
  const [toneStance, setToneStance] = useState<NewsletterToneStance>("positive");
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
      cadence: "monthly",
      preferredRegions: DEFAULT_PREFERRED_REGIONS,
      preferredChannels: DEFAULT_PREFERRED_CHANNELS,
      toneStance: "positive",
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
    buildDefaultEditorSections("monthly"),
  );
  const [targetSegment, setTargetSegment] = useState<NewsletterTargetSegment>("all");
  const [editions, setEditions] = useState<SavedEditionSummary[]>([]);
  const [subscriberCount, setSubscriberCount] = useState<number>(0);
  const [highInterestCount, setHighInterestCount] = useState<number>(0);

  // ── 4. 정직한 저장·발행·발송·삭제확인 상태 ──
  const [saveState, setSaveState] = useState<HonestSaveState>("idle");
  const [localStorageMode, setLocalStorageMode] = useState<"none" | "local_only">("none");
  const [lastSavedAt, setLastSavedAt] = useState<Date | string | null>(null);
  const [isPublished, setIsPublished] = useState<boolean>(false);
  const [republishAsToday, setRepublishAsToday] = useState<boolean>(false);
  const [publishedUrl, setPublishedUrl] = useState<string | null>(null);
  const [sending, setSending] = useState<boolean>(false);
  const [sendMode, setSendMode] = useState<SendDeliveryMode>("now");
  const [isPrefsOpen, setIsPrefsOpen] = useState<boolean>(false);
  const [insightsTab, setInsightsTab] = useState<"subscribers" | "analytics">("subscribers");
  const [todayStr, setTodayStr] = useState<string>("");
  useEffect(() => {
    setTodayStr(todayKst());
  }, []);
  const [historyReceipts, setHistoryReceipts] = useState<DeliveryReceiptRowItem[]>([]);
  const [historyDistributions, setHistoryDistributions] = useState<DistributionSummaryRowItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [cancellingSchedule, setCancellingSchedule] = useState<boolean>(false);
  const [sendRuntimeStatus, setSendRuntimeStatus] = useState<{
    sendEnabled: boolean;
    dryRun: boolean;
    hasResendKey: boolean;
  } | null>(null);
  const [sendDisabled, setSendDisabled] = useState<boolean>(false);
  const [statusBanner, setStatusBanner] = useState<StatusBannerState | null>(null);
  const [distributeOutcome, setDistributeOutcome] = useState<DistributeOutcomeCardData | null>(null);
  const [pendingDeleteEdition, setPendingDeleteEdition] = useState<SavedEditionSummary | null>(
    null,
  );
  const [isWorkspaceHydrated, setIsWorkspaceHydrated] = useState<boolean>(false);
  const [hasUserEditedDraft, setHasUserEditedDraft] = useState<boolean>(false);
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
        setToneStance("positive");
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
            ? (mapMarketTempToToneStance(data.marketTemp) ?? "positive")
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

  // ── 슬롯별 로컬 초안 자동저장 ──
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
          } as typeof payload & {
            regionFocus: string;
            sendMode: SendDeliveryMode;
            toneStance: NewsletterToneStance;
            showMarketTempBadge: boolean;
          };
          saveDraftRecordToSlots({ slotKey, activeScopeUid, payload: localRecord });
          hydratedSlotKeyRef.current = slotKey;
          userEditedSinceMountRef.current = true;
        }
      } catch {
        // ignore storage quota errors
      }
      setHasUserEditedDraft(true);
      setLocalStorageMode("local_only");
      setSaveState("dirty");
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
            if (isDirtySlot) {
              writeLastActiveSlotKey(activeScopeUid, targetSlotKey);
              removeScopedWorkspaceKey(LEGACY_DRAFT_STORAGE_KEY, activeScopeUid);
              if (
                typeof parsedSlot.regionFocus !== "string" &&
                typeof parsedSlot.region_focus !== "string"
              ) {
                const srvRegionFocus = serverRegionFocusByIdRef.current.get(ed.id) ?? "";
                setRegionFocus(srvRegionFocus);
                lastSyncedRegionFocusRef.current = srvRegionFocus;
              }
              if (typeof parsedSlot.sendMode !== "string") {
                setSendMode("now");
              }
              hydrateFromParsedDraft(
                { ...parsedSlot, editionId: ed.id },
                targetSlotKey,
              );
              if (opts?.syncUrl !== false) {
                syncUrlParams(ed.id, ed.cadence ?? "monthly", {
                  openMobileEditor: opts?.openMobileEditor,
                });
              }
              return;
            }
          }
        } catch {
          // ignore storage errors
        }
      }

      const f = resolveAppliedEditionFields(ed, (opts?.effectiveSlugOverride ?? brokerSlug).trim());
      setEditionId(ed.id);
      setDraftSlotSlugOverride(null);
      setCadence(f.anchor.cadence);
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
      setStatusBanner(null);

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
    [brokerId, brokerSlug, hydrateFromParsedDraft, syncUrlParams],
  );

  // ── 기기 간 서버 초안 자동저장 연동 (useEditionAutosave + 신규 초안 자동 부트스트랩) ──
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
      headline,
      autoMeta.yearMonthLabel,
      selectedDealIds,
      briefingBody,
      summary,
      briefingTitle,
      marketTemp,
      toneStance,
      showMarketTempBadge,
      monthlyRegion,
      monthlyPairId,
      monthlyCharts,
      dealComments,
      unitIssues,
      sections,
      targetSegment,
      issueDateStr,
      cadence,
      syncUrlParams,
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
    hydrated: isWorkspaceHydrated, hasUserEdited: hasUserEditedDraft, editionId, brokerId,
    isPublished, cadence, effectiveSlotSlug, issueDateStr, headline, summary, briefingTitle,
    briefingBody, marketTemp, toneStance, showMarketTempBadge, monthlyRegion, monthlyPairId,
    monthlyCharts, selectedDealIds, dealComments, unitIssues, preferredRegions,
    preferredChannels, sections, targetSegment, initialUpdatedAt: currentServerEditionUpdatedAt,
    onDraftBootstrapped: handleServerDraftBootstrapped,
    onServerSynced: handleServerDraftSynced,
    onSavingStatus: setSaveState,
  });

  useEffect(() => {
    const targetId = editionId ?? "";
    if (!isWorkspaceHydrated || isPublished || !isUuidLike(targetId)) return;
    if (saveState === "saving" || saveState === "conflict") return;
    const trimmedFocus = regionFocus.trim();
    if (trimmedFocus === lastSyncedRegionFocusRef.current) return;
    return scheduleRegionFocusPatch(650, async () => {
      if (typeof fetch === "undefined") return;
      try {
        const { ok, updatedAt: nextUpdatedAt } = await patchEditionRegionFocusRequest(
          targetId,
          buildEditionRegionPatchPayload(trimmedFocus),
        );
        if (!ok) return;
        if (nextUpdatedAt) autosave.syncUpdatedAt(nextUpdatedAt);
        autosave.markClean();
        serverRegionFocusByIdRef.current.set(targetId, trimmedFocus);
        lastSyncedRegionFocusRef.current = trimmedFocus;
        try {
          markSlotSyncedOnServer({
            brokerId, brokerSlug, scopeUidHint: scopeUidRef.current, editionId: targetId,
            cadence, effectiveSlotSlug, isoStr: nextUpdatedAt ?? new Date().toISOString(),
          });
        } catch {
          // ignore storage errors
        }
        setLocalStorageMode("none");
        setSaveState((prev) => (prev === "saving" ? prev : "saved"));
        setLastSavedAt(nextUpdatedAt ? new Date(nextUpdatedAt) : new Date());
      } catch {
        // keep local draft; retry on next edit or manual save
      }
    });
  }, [
    autosave, brokerId, brokerSlug, buildEditionRegionPatchPayload, cadence,
    editionId, effectiveSlotSlug, isPublished, isWorkspaceHydrated, regionFocus, saveState,
  ]);

  // ── 5. 초기 데이터 및 슬롯별 로컬·서버 초안 복원 ──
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
        setToneStance("positive");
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
            if (typeof edJson.subscriberCount === "number") {
              setSubscriberCount(edJson.subscriberCount);
            }
            if (typeof edJson.highInterestCount === "number") {
              setHighInterestCount(edJson.highInterestCount);
            }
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

                    if (!draftIsDirty && !draftIsNewerOrSame) {
                      applyEditionToEditorState(matchedServerEd, {
                        syncUrl: false,
                        effectiveSlugOverride: currentBrokerSlug,
                      });
                    } else {
                      restoredLocalIssuesRef.current = true;
                      if (!draftIsDirty && typeof initialDraft?.regionFocus !== "string") {
                        const srvRf = serverRegionFocusByIdRef.current.get(matchedServerEd.id) ?? "";
                        if (srvRf) {
                          setRegionFocus(srvRf);
                          lastSyncedRegionFocusRef.current = srvRf;
                        }
                      }
                    }
                  }
                } else if (!initialDraft && !userEditedSinceMountRef.current) {
                  // 기기 간 초안 이어쓰기: PC에서 저장된 작성 중 초안을 스마트폰 진입 시 자동 복원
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
    // 실브라우저 진입 시 최신 수집 뉴스(external_news)를 백그라운드로 적재하여 정적 에세이 폴백 대신 진짜 뉴스를 즉시 공급한다
    if (typeof navigator !== "undefined" && !/jsdom/i.test(navigator.userAgent || "")) {
      void handleRefreshLiveChannel("all");
    }
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 외부 URL 쿼리(?editionId= / ?cadence=) 변경 동기화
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
      tone: "success",
      message: res.alreadyIncluded
        ? "✓ 해당 딜카드는 이미 이번 호 추천 매물에 포함되어 있습니다."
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

  useEffect(() => {
    if (!isNewParam) {
      hasHandledNewQueryRef.current = false;
      return;
    }
    if (!isWorkspaceHydrated || hasHandledNewQueryRef.current) return;
    hasHandledNewQueryRef.current = true;
    handleStartNewThisMonth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNewParam, isWorkspaceHydrated]);

  const fetchHistoryAnalytics = useCallback(async (opts?: { silent?: boolean }) => {
    if (typeof fetch === "undefined") return;
    if (!opts?.silent) {
      setHistoryLoading(true);
      setHistoryError(null);
    }
    try {
      const res = await fetch("/api/broker/magazine/analytics?tier=warm", {
        cache: "no-store",
      });
      if (!res.ok) {
        if (!opts?.silent) {
          setHistoryError("발송·수신확인 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
        }
        return;
      }
      const json = (await res.json().catch(() => null)) as {
        deliveryReceipts?: unknown;
        recentDistributions?: unknown;
        sendRuntimeStatus?: {
          sendEnabled?: unknown;
          dryRun?: unknown;
          hasResendKey?: unknown;
        } | null;
      } | null;
      if (
        json?.sendRuntimeStatus &&
        typeof json.sendRuntimeStatus === "object" &&
        typeof json.sendRuntimeStatus.sendEnabled === "boolean" &&
        typeof json.sendRuntimeStatus.dryRun === "boolean" &&
        typeof json.sendRuntimeStatus.hasResendKey === "boolean"
      ) {
        setSendRuntimeStatus({
          sendEnabled: json.sendRuntimeStatus.sendEnabled,
          dryRun: json.sendRuntimeStatus.dryRun,
          hasResendKey: json.sendRuntimeStatus.hasResendKey,
        });
      }
      setHistoryReceipts(
        Array.isArray(json?.deliveryReceipts)
          ? (json.deliveryReceipts as DeliveryReceiptRowItem[])
          : [],
      );
      setHistoryDistributions(
        Array.isArray(json?.recentDistributions)
          ? (json.recentDistributions as DistributionSummaryRowItem[])
          : [],
      );
    } catch {
      if (!opts?.silent) {
        setHistoryError("네트워크 연결을 확인한 뒤 다시 시도해 주세요.");
      }
    } finally {
      if (!opts?.silent) {
        setHistoryLoading(false);
      }
    }
  }, []);

  const handleCancelSchedule = useCallback(async () => {
    if (cancellingSchedule) return;
    setCancellingSchedule(true);
    try {
      const res = await fetch("/api/broker/magazine/distribute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel_schedule" }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
        error?: { message?: string };
      } | null;
      if (!res.ok || json?.ok === false) {
        setStatusBanner({
          tone: "error",
          message:
            json?.error?.message ||
            json?.message ||
            "예약 발송을 취소하지 못했어요. 잠시 후 다시 시도해 주세요.",
        });
        return;
      }
      setStatusBanner({
        tone: "success",
        message: json?.message || "오전 08:30 예약 발송을 취소했어요.",
      });
      await fetchHistoryAnalytics();
    } catch {
      setStatusBanner({
        tone: "error",
        message: "네트워크 오류로 예약 발송을 취소하지 못했어요.",
      });
    } finally {
      setCancellingSchedule(false);
    }
  }, [cancellingSchedule, fetchHistoryAnalytics]);

  useEffect(() => {
    if (activeStep === "history") {
      void fetchHistoryAnalytics();
      return;
    }
    if (activeStep === "send" && sendRuntimeStatus === null) {
      void fetchHistoryAnalytics({ silent: true });
    }
  }, [activeStep, fetchHistoryAnalytics, sendRuntimeStatus]);

  // 월간 상단 통계 그래픽 2선 — 공공 DB 적재 행 자동 승격
  useEffect(() => {
    if (cadence !== "monthly") return;
    if (typeof fetch === "undefined") return;
    let active = true;
    const ym = `${issueYear}-${String(issueMonth).padStart(2, "0")}`;
    const qs = new URLSearchParams({
      region: monthlyRegion,
      pair: monthlyPairId,
      yearMonth: ym,
    });
    fetch(`/api/broker/magazine/monthly-stats?${qs.toString()}`)
      .then((res) => (res && res.ok ? res.json() : null), () => null)
      .then((raw) => {
        if (!active || !raw || typeof raw !== "object") return;
        const json = raw as {
          ok?: boolean;
          regionKey?: string;
          liveDbAvailable?: boolean;
          charts?: unknown[];
        };
        if (!json.ok || json.regionKey !== monthlyRegion) return;
        setMonthlyLiveDbAvailable(Boolean(json.liveDbAvailable));
        if (json.liveDbAvailable === true) {
          const valid = normalizeSavedMonthlyCharts(json.charts);
          if (valid && valid.length > 0) {
            setMonthlyCharts((prev) =>
              prev.some((c) => c.sourceMode === "broker_custom") ? prev : valid,
            );
          }
        }
      });
    return () => {
      active = false;
    };
  }, [cadence, monthlyRegion, monthlyPairId, issueYear, issueMonth]);

  // ── 7. 서버 저장 핸들러 ──
  const handleServerSave = useCallback(
    async (opts?: {
      saveAsDraft?: boolean;
      refreshPublishDate?: boolean;
    }): Promise<{
      ok: boolean;
      publicUrl: string | null;
      savedEditionId: string | null;
      savedIssueDate: string;
      errorBanner?: StatusBannerState;
    }> => {
      const fallbackIsoDate = resolveFallbackIssueIsoDate(issueDateStr, autoMeta.dateStr);

      if (savingLockRef.current) {
        return {
          ok: false,
          publicUrl: publishedUrl,
          savedEditionId: editionId,
          savedIssueDate: fallbackIsoDate,
        };
      }
      savingLockRef.current = true;
      const shouldSaveAsDraft = Boolean(opts?.saveAsDraft) && !isPublished;
      setSaveState("saving");

      const issueSlug = effectiveSlotSlug;
      const hasPublishedCollision =
        !editionId &&
        editions.some(
          (e) =>
            e.status === "published" &&
            (e.cadence ?? "monthly") === cadence &&
            e.slug === issueSlug,
        );

      try {
        const selectedDealSnapshots = buildSelectedDealSnapshots(selectedDealIds, deals, dealComments);
        const populatedMonthlyCharts = resolvePopulatedMonthlyCharts(
          cadence,
          sections,
          monthlyCharts,
          monthlyRegion,
          monthlyPairId,
        );
        const trimmedRegionFocus = regionFocus.trim();
        const requestBody = {
          ...buildIssueRequestBody({
            editionId,
            cadence,
            autoMeta,
            fallbackIsoDate,
            issueSlug,
            shouldSaveAsDraft,
            createDistinctIfPublished: Boolean(draftSlotSlugOverride) || hasPublishedCollision,
            headline,
            summary,
            briefingTitle,
            briefingBody,
            marketTemp,
            toneStance,
            showMarketTempBadge,
            monthlyRegion,
            monthlyPairId,
            populatedMonthlyCharts,
            selectedDealIds,
            selectedDealSnapshots,
            dealComments,
            unitIssues,
            preferredRegions,
            preferredChannels,
            sections,
            targetSegment,
          }),
          regionFocus: trimmedRegionFocus,
          ...(opts?.refreshPublishDate ? { refreshPublishDate: true } : {}),
        };

        const res = await fetch("/api/magazine/issues", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
        });

        if (res.ok) {
          const json = (await res.json().then((v) => v, () => null)) as Record<string, unknown> | null;
          const parsed = parseServerSaveSuccess({
            json,
            brokerId,
            brokerSlug,
            scopeUidHint: scopeUidRef.current,
            editionId,
            issueSlug,
            fallbackIsoDate,
            shouldSaveAsDraft,
            cadence,
            autoMeta,
            headline,
            summary,
            briefingTitle,
            briefingBody,
            marketTemp,
            toneStance,
            showMarketTempBadge,
            monthlyRegion,
            monthlyPairId,
            populatedMonthlyCharts,
            selectedDealIds,
            dealComments,
            preferredRegions,
            preferredChannels,
            unitIssues,
            sections,
            targetSegment,
          });
          if (parsed.returnedSlug) setBrokerSlug(parsed.returnedSlug);
          if (parsed.nextId) {
            setEditionId(parsed.nextId);
            setDraftSlotSlugOverride(null);
          }
          setEditions((prev) => upsertSavedEditionSummary(prev, parsed.nextEntry));
          let effectiveNowIso = parsed.nowIso;
          if (
            shouldSaveAsDraft &&
            isUuidLike(parsed.effectiveId) &&
            trimmedRegionFocus !== lastSyncedRegionFocusRef.current
          ) {
            try {
              const { ok: rfOk, updatedAt: rfUpdatedAt } = await patchEditionRegionFocusRequest(
                parsed.effectiveId,
                buildEditionRegionPatchPayload(trimmedRegionFocus),
              );
              if (rfOk) {
                if (rfUpdatedAt) effectiveNowIso = rfUpdatedAt;
                lastSyncedRegionFocusRef.current = trimmedRegionFocus;
              }
            } catch {
              // ignore regionFocus follow-up failure; local draft remains intact
            }
          }
          serverRegionFocusByIdRef.current.set(parsed.effectiveId, trimmedRegionFocus);
          autosave.syncUpdatedAt(effectiveNowIso);
          autosave.markClean();
          setPublishedUrl(parsed.resolvedUrl);
          setIsPublished(!shouldSaveAsDraft);
          if (!shouldSaveAsDraft && isValidIsoDate(parsed.savedIssueDate)) {
            setIssueDateStr(parsed.savedIssueDate);
          }
          setLocalStorageMode("none");
          setSaveState("saved");
          setLastSavedAt(new Date());
          try {
            saveDraftRecordToSlots({
              slotKey: parsed.finalSlotKey,
              removeSlotKey: parsed.prevTempSlotKey,
              writeLegacyKey: true,
              activeScopeUid: parsed.activeScopeUid,
              payload: {
                ...parsed.savedDraftPayload,
                regionFocus: trimmedRegionFocus,
                sendMode,
                toneStance,
                showMarketTempBadge,
              } as typeof parsed.savedDraftPayload & {
                regionFocus: string;
                sendMode: SendDeliveryMode;
                toneStance: NewsletterToneStance;
                showMarketTempBadge: boolean;
              },
            });
            hydratedSlotKeyRef.current = parsed.finalSlotKey;
          } catch {
            // ignore storage quota errors
          }
          syncUrlParams(parsed.effectiveId, cadence);
          return {
            ok: true,
            publicUrl: parsed.resolvedUrl,
            savedEditionId: parsed.nextId ?? null,
            savedIssueDate: parsed.savedIssueDate,
          };
        }

        let errorStatus = res.status;
        let errorJson = await res.json().then((v) => v, () => null);

        if (!shouldSaveAsDraft && res.status === 404 && editionId) {
          const basePublishPatch = buildPublishPatchBody({
            isPublished,
            fallbackIsoDate,
            headline,
            summary,
            briefingTitle,
            briefingBody,
            marketTemp,
            toneStance,
            showMarketTempBadge,
            monthlyRegion,
            monthlyPairId,
            populatedMonthlyCharts,
            selectedDealIds,
            dealComments,
            unitIssues,
            sections,
            targetSegment,
          }) as Record<string, unknown>;
          const publishPatchBody =
            basePublishPatch.content && typeof basePublishPatch.content === "object"
              ? {
                  ...basePublishPatch,
                  content: {
                    ...(basePublishPatch.content as Record<string, unknown>),
                    regionFocus: trimmedRegionFocus,
                  },
                }
              : { ...basePublishPatch, regionFocus: trimmedRegionFocus };
          const patchRes = await fetch(`/api/magazine/editions/${encodeURIComponent(editionId)}/publish`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(publishPatchBody),
          });
          if (patchRes.ok) {
            const patchJson = (await patchRes.json().then((v) => v, () => null)) as Record<string, unknown> | null;
            const fallbackUrl = resolvePublishPatchSuccessUrl({
              patchJson,
              brokerSlug,
              fallbackIsoDate,
              fallbackAnchorDate: autoMeta.dateStr,
              editionId,
              targetSegment,
            });
            serverRegionFocusByIdRef.current.set(editionId, trimmedRegionFocus);
            setPublishedUrl(fallbackUrl);
            setIsPublished(true);
            setLocalStorageMode("none");
            setSaveState("saved");
            setLastSavedAt(new Date());
            return {
              ok: true,
              publicUrl: fallbackUrl,
              savedEditionId: editionId,
              savedIssueDate: fallbackIsoDate,
            };
          }
          errorStatus = patchRes.status;
          errorJson = await patchRes.json().then((v) => v, () => null);
        }

        const errorBanner = buildApiErrorStatusBanner(
          errorStatus,
          errorJson,
          "뉴스레터 저장에 실패했어요. 잠시 후 다시 시도해 주세요.",
        );
        setSaveState("error");
        setStatusBanner(errorBanner);
        return {
          ok: false,
          publicUrl: null,
          savedEditionId: null,
          savedIssueDate: fallbackIsoDate,
          errorBanner,
        };
      } catch {
        setSaveState("error");
        return {
          ok: false,
          publicUrl: null,
          savedEditionId: null,
          savedIssueDate: fallbackIsoDate,
        };
      } finally {
        savingLockRef.current = false;
      }
    },
    [
      autoMeta, cadence, issueDateStr, editionId, effectiveSlotSlug, draftSlotSlugOverride,
      editions, isPublished, headline, summary, briefingTitle, briefingBody, marketTemp,
      monthlyRegion, monthlyPairId, monthlyCharts, selectedDealIds, deals, dealComments,
      unitIssues, preferredRegions, preferredChannels, sections, targetSegment, brokerId,
      brokerSlug, publishedUrl, autosave, syncUrlParams, regionFocus, sendMode,
      toneStance, showMarketTempBadge, buildEditionRegionPatchPayload,
    ],
  );

  const handleDraftSaveClick = useCallback(async () => {
    const savingAsDraft = !isPublished;
    const result = await handleServerSave({ saveAsDraft: savingAsDraft });
    if (result.ok) {
      setStatusBanner({
        tone: "success",
        message: savingAsDraft
          ? "초안을 서버에 임시저장했어요. 언제든 이어서 작성할 수 있습니다."
          : "발행된 뉴스레터의 수정 내용을 서버에 반영했어요.",
      });
    } else {
      setStatusBanner(
        result.errorBanner ?? {
          tone: "error",
          message: "임시저장에 실패했어요. 네트워크 상태를 확인한 뒤 다시 눌러 주세요.",
        },
      );
    }
  }, [handleServerSave, isPublished]);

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
      if (!opts?.preserveBanner) setStatusBanner(null);
      syncUrlParams(
        opts && "editionIdOverride" in opts ? (opts.editionIdOverride ?? null) : editionId,
        opts?.cadenceOverride ?? cadence,
        { nextStep, ...(opts?.openMobileEditor ? { openMobileEditor: true } : {}) },
      );
    },
    [cadence, editionId, syncUrlParams],
  );

  // ── 8. 주기 전환 / 새로 쓰기 / 복제 / 2단계 확인 삭제 ──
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

  const handleStartNewThisMonth = (overrideCadence?: NewsletterCadence) => {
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
    setToneStance("positive");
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
        toneStance: "positive",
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
  };

  const handleChangeCadence = (nextCadence: NewsletterCadence) => {
    if (nextCadence === cadence) return;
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
        const nextSections =
          nextCadence === "daily" && briefingBody.trim().length > 0
            ? baseSections.map((s) =>
                s.id === "field_note" ? { ...s, enabled: true } : s,
              )
            : baseSections;
        setSections(nextSections);
        const nextIssues =
          unitIssues.length > 0
            ? unitIssues
            : clusterArticlesIntoFiveIssues(newsPool, {
                cadence: nextCadence,
                preferredRegions,
                preferredChannels,
                dealKeywords: deals.map((d) => `${d.title} ${d.address}`),
                toneStance,
              });
        if (unitIssues.length === 0) setUnitIssues(nextIssues);
        persistLocalDraft({
          editionId: null,
          slotSlug: null,
          cadence: nextCadence,
          issueYear: nextYear,
          issueMonth: nextMonth,
          issueDateStr: nextDateStr,
          sections: nextSections,
          unitIssues: nextIssues,
        });
      }
      syncUrlParams(null, nextCadence);
    }
    setStatusBanner({
      tone: "info",
      message: `${NEWSLETTER_CADENCE_META[nextCadence].label} 뉴스레터(${nextMeta.yearMonthLabel})로 전환했어요.`,
    });
  };

  const handleChangeIssueDate = (nextDate: string) => {
    if (!isValidIsoDate(nextDate)) return;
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
  };

  const handleSelectExistingEdition = (ed: SavedEditionSummary) => {
    persistCurrentSlotIfDirty();
    applyEditionToEditorState(ed, { syncUrl: true, openMobileEditor: true });
  };

  const handleDuplicateEdition = (
    ed: SavedEditionSummary,
    e: React.MouseEvent<HTMLButtonElement>,
  ) => {
    e.stopPropagation();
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
      ed.toneStance ?? mapMarketTempToToneStance(ed.marketTemp) ?? "positive";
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
  };

  const handleRequestDeleteEdition = (
    ed: SavedEditionSummary,
    e?: React.MouseEvent<HTMLButtonElement>,
  ) => {
    e?.stopPropagation();
    setPendingDeleteEdition(ed);
  };

  const handleConfirmDeleteEdition = async () => {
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
      setToneStance("positive");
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
          message: !delRes ? "삭제에 실패했습니다. 네트워크 연결을 확인해 주세요." : "뉴스레터 삭제에 실패했어요. 잠시 후 다시 시도해 주세요.",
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
  };

  // ── 9. 매물, 코너 토글 및 월간 통계 편집 ──
  const handleChangeMonthlyRegion = (nextRegion: MonthlyRegionKey) => {
    const nextCharts = buildDefaultMonthlyGraphicPair(nextRegion, monthlyPairId);
    setMonthlyRegion(nextRegion);
    setMonthlyLiveDbAvailable(false);
    setMonthlyCharts(nextCharts);
    persistLocalDraft({
      monthlyRegion: nextRegion,
      monthlyPairId,
      monthlyCharts: nextCharts,
    });
  };

  const handleChangeMonthlyPair = (nextPair: MonthlyChartPairId) => {
    const nextCharts = buildDefaultMonthlyGraphicPair(monthlyRegion, nextPair);
    setMonthlyPairId(nextPair);
    setMonthlyCharts(nextCharts);
    persistLocalDraft({
      monthlyRegion,
      monthlyPairId: nextPair,
      monthlyCharts: nextCharts,
    });
  };

  const handleUpdateMonthlyChartField = (
    chartIndex: number,
    patch: { highlightValue?: string; buyerImplication?: string },
  ) => {
    setMonthlyCharts((prev) => {
      const next = applyMonthlyChartFieldPatch(
        prev,
        chartIndex,
        patch,
        monthlyRegion,
        monthlyPairId,
      );
      persistLocalDraft({ monthlyCharts: next });
      return next;
    });
  };

  const handleResetMonthlyCharts = () => {
    const resetCharts = buildDefaultMonthlyGraphicPair(monthlyRegion, monthlyPairId);
    setMonthlyCharts(resetCharts);
    persistLocalDraft({ monthlyCharts: resetCharts });
  };

  const handleToggleDeal = (dealId: string) => {
    setSelectedDealIds((prev) => {
      const next = prev.includes(dealId)
        ? prev.filter((id) => id !== dealId)
        : [...prev, dealId];
      persistLocalDraft({ selectedDealIds: next });
      return next;
    });
  };

  const handleChangeDealComment = (dealId: string, comment: string) => {
    setDealComments((prev) => {
      const next = { ...prev, [dealId]: comment };
      persistLocalDraft({ dealComments: next });
      return next;
    });
  };

  const handleToggleSection = (sectionId: string, nextEnabled?: boolean) => {
    setSections((prev) => {
      const existing = prev.find((s) => s.id === sectionId);
      const resolvedNext =
        typeof nextEnabled === "boolean" ? nextEnabled : !(existing?.enabled ?? true);
      const next = !existing
        ? [...prev, { id: sectionId, enabled: resolvedNext }]
        : prev.map((s) => (s.id === sectionId ? { ...s, enabled: resolvedNext } : s));
      persistLocalDraft({ sections: next });
      return next;
    });
  };

  // ── 10. 권역·관심 분야 설정 & AI 클러스터링 ──
  const handleUndoReclusterIssues = useCallback(() => {
    if (!previousIssuesSnapshot) return;
    setUnitIssues(previousIssuesSnapshot);
    persistLocalDraft({ unitIssues: previousIssuesSnapshot });
    setPreviousIssuesSnapshot(null);
    setStatusBanner({
      tone: "info",
      message: "이전에 편집하던 핵심 시장 이슈 구성으로 복원했어요.",
    });
  }, [previousIssuesSnapshot, persistLocalDraft]);

  const handleTogglePreferredRegion = (regionLabel: string) => {
    setPreferredRegions((prev) => {
      const exists = prev.includes(regionLabel);
      const next = exists
        ? prev.length > 1
          ? prev.filter((r) => r !== regionLabel)
          : prev
        : [...prev, regionLabel].slice(0, 5);
      const nextFocus = next.join(", ");
      setRegionFocus(nextFocus);
      if (unitIssues.length > 0) setPreviousIssuesSnapshot(unitIssues);
      const reclustered = clusterArticlesIntoFiveIssues(newsPool, {
        cadence,
        preferredRegions: next,
        preferredChannels,
        dealKeywords: deals
          .filter((d) => selectedDealIds.includes(d.id))
          .map((d) => d.title),
        toneStance,
      });
      setUnitIssues(reclustered);
      persistLocalDraft({ preferredRegions: next, regionFocus: nextFocus, unitIssues: reclustered });
      return next;
    });
  };

  const handleTogglePreferredChannel = (channelId: SpecificNewsChannelId) => {
    setPreferredChannels((prev) => {
      const exists = prev.includes(channelId);
      const next = exists
        ? prev.length > 1
          ? prev.filter((c) => c !== channelId)
          : prev
        : [...prev, channelId];
      if (unitIssues.length > 0) setPreviousIssuesSnapshot(unitIssues);
      const reclustered = clusterArticlesIntoFiveIssues(newsPool, {
        cadence,
        preferredRegions,
        preferredChannels: next,
        dealKeywords: deals
          .filter((d) => selectedDealIds.includes(d.id))
          .map((d) => d.title),
        toneStance,
      });
      setUnitIssues(reclustered);
      persistLocalDraft({ preferredChannels: next, unitIssues: reclustered });
      return next;
    });
  };

  const handleAiClusterIssues = async (
    overrideRegions?: readonly string[],
    overrideChannels?: readonly SpecificNewsChannelId[],
    overrideToneStance?: NewsletterToneStance,
  ) => {
    if (isAiClustering) return;
    setIsAiClustering(true);
    const activeRegions = overrideRegions ?? preferredRegions;
    const activeChannels = overrideChannels ?? preferredChannels;
    const activeTone = overrideToneStance ?? toneStance;
    const activeDealTitles = deals
      .filter((d) => selectedDealIds.includes(d.id))
      .map((d) => `${d.title} ${d.address}`);

    if (unitIssues.length > 0) setPreviousIssuesSnapshot(unitIssues);

    try {
      const { unitIssues: nextIssues, isAi } = await requestAiNewsClusterIssues({
        cadence,
        preferredRegions: activeRegions,
        preferredChannels: activeChannels,
        dealTitles: activeDealTitles,
        newsPool,
        toneStance: activeTone,
      });
      setUnitIssues(nextIssues);
      persistLocalDraft({ unitIssues: nextIssues, toneStance: activeTone });
      const toneLabel = TONE_STANCE_META[activeTone].label;
      setStatusBanner({
        tone: "success",
        message: isAi
          ? `내 주력 권역·관심 분야와 '${toneLabel}' 온도에 맞춰 핵심 이슈 5선을 새로 구성했어요.`
          : `내 주력 권역·관심 분야와 '${toneLabel}' 온도에 맞춰 핵심 이슈 5선을 구성했어요.`,
      });
    } finally {
      setIsAiClustering(false);
    }
  };

  const handleSavePreferencesAndCluster = async () => {
    if (savingPrefs) return;
    setSavingPrefs(true);
    try {
      const prefRes = await fetch("/api/broker/magazine/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferredRegions,
          preferredChannels,
        }),
      }).then(
        (r) => r,
        () => null,
      );
      if (prefRes && !prefRes.ok) {
        setStatusBanner({
          tone: "error",
          message:
            "권역·관심 분야 설정을 서버에 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
        });
        return;
      }
      await handleAiClusterIssues(preferredRegions, preferredChannels);
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleRefreshLiveChannel = async (channel: NewsChannelId) => {
    try {
      const qs = new URLSearchParams({
        channel,
        live: "1",
        regions: preferredRegions.join(","),
        channels: preferredChannels.join(","),
        tone: toneStance,
      });
      const res = await fetch(`/api/broker/magazine/news-channels?${qs.toString()}`);
      if (!res.ok) {
        if (res.status !== 401 && res.status !== 404) {
          setStatusBanner({
            tone: "error",
            message:
              res.status === 429
                ? "뉴스 새로고침 요청이 너무 많습니다. 1분 후 다시 시도해 주세요."
                : "최신 뉴스를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
          });
        }
        return;
      }
      const json = (await res.json().then(
        (v) => v,
        () => null,
      )) as { ok: true; items?: NewsPoolItem[] } | null;
      if (json?.ok && Array.isArray(json.items) && json.items.length > 0) {
        const incoming = json.items;
        setNewsPool((prev) => {
          const merged = mergeIncomingNewsPool(prev, incoming, channel);
          // 아직 사용자가 이슈를 직접 편집하지 않았거나 정적 폴백만 있던 경우 최신 기사 풀로 즉시 재구성
          setUnitIssues((curIssues) => {
            const isCuratedOnly =
              curIssues.length === 0 ||
              curIssues.every((iss) => /^curated-/i.test(String(iss.id ?? "")));
            if (!isCuratedOnly) return curIssues;
            const nextClustered = clusterArticlesIntoFiveIssues(merged, {
              cadence,
              preferredRegions,
              preferredChannels,
              dealKeywords: deals
                .filter((d) => selectedDealIds.includes(d.id))
                .map((d) => d.title),
              toneStance,
            });
            return nextClustered.length > 0 ? nextClustered : curIssues;
          });
          return merged;
        });
      }
    } catch {
      setStatusBanner({
        tone: "error",
        message: "네트워크 오류로 최신 뉴스를 불러오지 못했어요.",
      });
    }
  };

  // Step 3 구독자 일괄 등록 완료 시 subscriberCount 즉시 갱신 + 서버 최신 집계 반영
  const handleBulkSubscribersImported = useCallback((result: BulkImportApiResult) => {
    const added =
      typeof result.subscriberAddedCount === "number" && result.subscriberAddedCount > 0
        ? result.subscriberAddedCount
        : typeof result.importedCount === "number" && result.importedCount > 0
          ? result.importedCount
          : 0;
    if (added > 0) {
      setSubscriberCount((prev) => prev + added);
    }
    setStatusBanner({
      tone: "success",
      message:
        added > 0
          ? `구독 고객 ${added}명을 등록했습니다. 이제 바로 뉴스레터를 보낼 수 있어요.`
          : "고객 명단 등록을 완료했습니다.",
    });

    if (typeof fetch !== "undefined") {
      void fetch("/api/magazine/editions?broker_id=me&type=all&limit=50")
        .then((res) => (res && res.ok ? res.json() : null), () => null)
        .then((raw) => {
          if (!raw || typeof raw !== "object") return;
          const edJson = raw as Record<string, unknown>;
          if (typeof edJson.subscriberCount === "number") {
            const srvCount = edJson.subscriberCount;
            setSubscriberCount((prev) => Math.max(prev, srvCount));
          }
          if (typeof edJson.highInterestCount === "number") {
            setHighInterestCount(edJson.highInterestCount);
          }
        });
    }
  }, []);

  // ── 파생 데이터 및 양방향 미리보기 동기화 ──
  const selectedDeals = useMemo(
    () => deals.filter((d) => selectedDealIds.includes(d.id)),
    [deals, selectedDealIds],
  );
  const isSectionEnabled = useCallback(
    (id: string) => {
      const found = sections.find((s) => s.id === id);
      return found ? found.enabled : true;
    },
    [sections],
  );
  const formattedPreviewBriefing = useMemo(
    () => normalizeMarketBriefingPlain(normalizeReadableBriefingText(briefingBody), 500, 5),
    [briefingBody],
  );

  const hasBrokerAuthoredContent = Boolean(
    headline.trim() ||
      briefingBody.trim() ||
      selectedDealIds.length > 0 ||
      marketTemp !== null ||
      monthlyCharts.some((c) => c.sourceMode === "broker_custom") ||
      editionId !== null,
  );

  const previewLifecycle: PreviewLifecycleState = isPublished
    ? saveState === "dirty" || saveState === "error" || saveState === "conflict" || localStorageMode === "local_only"
      ? "published_dirty"
      : "published_clean"
    : !hasBrokerAuthoredContent
      ? "pre_generation"
      : "live_draft";

  const editorSyncUnits = useMemo<Record<string, EditorUnitTarget<NewsletterStepKey>>>(
    () =>
      buildNewsletterEditorSyncUnits({
        deals,
        selectedDealIds,
        isSectionEnabled,
        onEnableSection: (id) => handleToggleSection(id, true),
        onOpenStatTune: () => setStatTuneOpen(true),
        onShowBrokerProfileNotice: () =>
          setStatusBanner({
            tone: "info",
            message:
              "담당 중개사 이름·사무소·연락처는 상단 [내 정보] 프로필 설정(/broker/profile)에서 수정할 수 있습니다.",
          }),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cadence, deals, selectedDealIds, isSectionEnabled],
  );

  const selectStepFromSync = useCallback(
    (nextTab: NewsletterStepKey) => {
      handleSelectStep(nextTab);
    },
    [handleSelectStep],
  );

  const sync = useEditorPreviewSync<NewsletterStepKey>({
    units: editorSyncUnits,
    onSelectTab: selectStepFromSync,
  });

  // ── 11. 정직한 링크 복사 · 카카오톡 공유 · 통합 발송 ──
  const handleCopyLink = async () => {
    const existingUrl = appendTargetSegmentToUrl(publishedUrl, targetSegment);
    const needsServerSave =
      !existingUrl ||
      !isPublished ||
      saveState === "dirty" ||
      saveState === "error" ||
      saveState === "conflict";

    if (needsServerSave && !headline.trim()) {
      handleSelectStep("title", { preserveBanner: true });
      setStatusBanner({
        tone: "error",
        message: "표지 제목을 입력하면 바로 보낼 수 있어요",
      });
      return;
    }

    if (!needsServerSave && existingUrl) {
      const copied = await copyText(existingUrl);
      if (copied) {
        setStatusBanner({ tone: "success", message: "링크를 복사했어요" });
      } else {
        setStatusBanner({
          tone: "error",
          message: COPY_FAILED_MESSAGE,
          fallbackUrl: existingUrl,
        });
      }
      return;
    }

    let saveErrorBanner: StatusBannerState | null = null;
    const { ok, text: resolvedCopiedUrl } = await copyTextFromPromise(async () => {
      const saved = await handleServerSave({ saveAsDraft: false });
      if (!saved.ok || !saved.publicUrl) {
        saveErrorBanner = saved.errorBanner ?? {
          tone: "error",
          message: "아직 뉴스레터 주소를 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
        };
        return null;
      }
      return appendTargetSegmentToUrl(saved.publicUrl, targetSegment);
    });

    if (saveErrorBanner) {
      setStatusBanner(saveErrorBanner);
      return;
    }

    if (ok) {
      setStatusBanner({ tone: "success", message: "링크를 복사했어요" });
    } else {
      setStatusBanner({
        tone: "error",
        message: COPY_FAILED_MESSAGE,
        fallbackUrl: resolvedCopiedUrl ?? undefined,
      });
    }
  };

  const handleCopyKakaoGreeting = async () => {
    if (!headline.trim()) {
      handleSelectStep("title", { preserveBanner: true });
      setStatusBanner({
        tone: "error",
        message: "표지 제목을 입력하면 바로 보낼 수 있어요",
      });
      return;
    }

    const existingUrl = appendTargetSegmentToUrl(publishedUrl, targetSegment);
    const needsServerSave =
      !existingUrl ||
      !isPublished ||
      saveState === "dirty" ||
      saveState === "error" ||
      saveState === "conflict";

    if (!needsServerSave && existingUrl) {
      const greetingText = buildNewsletterKakaoGreeting({
        headline: headline.trim(),
        briefingBody,
        publicUrl: existingUrl,
        brokerName,
        brokerOffice,
        brokerPhone,
        cadence,
      });
      const copied = await copyText(greetingText);
      if (copied) {
        setStatusBanner({ tone: "success", message: "카카오톡 인사말을 복사했어요" });
      } else {
        setStatusBanner({
          tone: "error",
          message: COPY_FAILED_MESSAGE,
          fallbackUrl: existingUrl,
        });
      }
      return;
    }

    let saveErrorBanner: StatusBannerState | null = null;
    let resolvedTargetUrl: string | undefined;
    const { ok } = await copyTextFromPromise(async () => {
      const saved = await handleServerSave({ saveAsDraft: false });
      if (!saved.ok || !saved.publicUrl) {
        saveErrorBanner = saved.errorBanner ?? {
          tone: "error",
          message: "아직 뉴스레터 주소를 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
        };
        return null;
      }
      const nextUrl = appendTargetSegmentToUrl(saved.publicUrl, targetSegment);
      if (!nextUrl) return null;
      resolvedTargetUrl = nextUrl;
      return buildNewsletterKakaoGreeting({
        headline: headline.trim(),
        briefingBody,
        publicUrl: nextUrl,
        brokerName,
        brokerOffice,
        brokerPhone,
        cadence,
      });
    });

    if (saveErrorBanner) {
      setStatusBanner(saveErrorBanner);
      return;
    }

    if (ok) {
      setStatusBanner({ tone: "success", message: "카카오톡 인사말을 복사했어요" });
    } else {
      setStatusBanner({
        tone: "error",
        message: COPY_FAILED_MESSAGE,
        fallbackUrl: resolvedTargetUrl,
      });
    }
  };

  const handleKakaoShare = async () => {
    if (!headline.trim()) {
      handleSelectStep("title", { preserveBanner: true });
      setStatusBanner({
        tone: "error",
        message: "표지 제목을 입력하면 바로 보낼 수 있어요",
      });
      return;
    }

    let targetUrl = appendTargetSegmentToUrl(publishedUrl, targetSegment);
    let shareIssueDate = issueDateStr;
    const needsServerSave =
      !targetUrl || !isPublished || saveState === "dirty" || saveState === "error" || saveState === "conflict";
    if (needsServerSave) {
      const saved = await handleServerSave({ saveAsDraft: false });
      if (!saved.ok || !saved.publicUrl) {
        setStatusBanner(
          saved.errorBanner ?? {
            tone: "error",
            message: "뉴스레터 저장에 실패해 공유 창을 열지 못했어요. 잠시 후 다시 눌러 주세요.",
          },
        );
        return;
      }
      targetUrl = appendTargetSegmentToUrl(saved.publicUrl, targetSegment);
      shareIssueDate = saved.savedIssueDate || issueDateStr;
    }

    const briefingSnippet = briefingBody
      .split("\n")
      .map((line) => line.replace(/^\s*[•·▪▸\-*]\s*/, "").trim())
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);
    const pubBase = resolvePublicBaseUrl() ?? getSiteOrigin();
    const ogSlug = decodeURIComponent(
      brokerSlug.trim() || targetUrl?.match(/\/magazine\/([^/?#]+)/)?.[1] || "magazine",
    );
    const shareOutcome = await shareKakaoFeed({
      title: headline.trim(),
      description: briefingSnippet || `${autoMeta.yearMonthLabel} 뉴스레터`,
      imageUrl: buildOgImageUrl({ baseUrl: pubBase, slug: ogSlug, date: shareIssueDate }),
      url: targetUrl!,
      buttonTitle: "뉴스레터 열기",
    });

    if (shareOutcome === "kakao") {
      setStatusBanner({ tone: "success", message: "카카오톡 공유 창을 열었어요" });
    } else if (shareOutcome === "copied") {
      setStatusBanner({ tone: "success", message: "링크를 복사했어요" });
    } else {
      setStatusBanner({
        tone: "error",
        message: COPY_FAILED_MESSAGE,
        fallbackUrl: targetUrl ?? undefined,
      });
    }
  };

  const handlePublishWebOnly = async (opts?: { scheduleMorning?: boolean }) => {
    if (opts?.scheduleMorning) {
      await handleSendSelected({ scheduleMorning: true });
      return;
    }
    if (sending) return;
    const briefingOn = isSectionEnabled("field_note");
    const dealsOn = isSectionEnabled("featured_deals");
    const newsOn = isSectionEnabled("news_curation");

    const hint = getNextPublishHint({
      headline,
      briefingBody,
      dealCount: selectedDealIds.length,
      newsCount: newsOn ? unitIssues.length : 0,
      briefingEnabled: briefingOn,
      dealsEnabled: dealsOn,
      newsEnabled: newsOn,
    });

    if (hint) {
      handleSelectStep(hint.targetStep, { preserveBanner: true });
      setStatusBanner({ tone: "error", message: hint.message });
      return;
    }

    setSending(true);
    setStatusBanner(null);

    try {
      const today = todayKst();
      const prevPublishedKst = selectedSavedEdition?.publishedAt
        ? toKstDate(new Date(selectedSavedEdition.publishedAt))
        : null;
      const isPastPub =
        isPublished &&
        (issueDateStr < today || (prevPublishedKst !== null && prevPublishedKst < today));
      const shouldRefreshDate = !isPublished ? true : isPastPub ? republishAsToday : false;
      const saved = await handleServerSave({
        saveAsDraft: false,
        refreshPublishDate: shouldRefreshDate,
      });
      const nextUrl = appendTargetSegmentToUrl(saved.publicUrl, targetSegment);
      if (!saved.ok || !nextUrl) {
        setStatusBanner(
          saved.errorBanner ?? {
            tone: "error",
            message: "뉴스레터 웹 발행에 실패했어요. 잠시 후 다시 시도해 주세요.",
          },
        );
        return;
      }
      setStatusBanner({
        tone: "success",
        message: "웹 링크 발행을 완료했어요. 아래 복사 버튼으로 카카오톡·문자에 바로 전달하세요.",
      });
    } finally {
      setSending(false);
    }
  };

  const handleSendSelected = async (opts?: { scheduleMorning?: boolean }) => {
    if (sending) return;

    const briefingOn = isSectionEnabled("field_note");
    const dealsOn = isSectionEnabled("featured_deals");
    const newsOn = isSectionEnabled("news_curation");

    const hint = getNextPublishHint({
      headline,
      briefingBody,
      dealCount: selectedDealIds.length,
      newsCount: newsOn ? unitIssues.length : 0,
      briefingEnabled: briefingOn,
      dealsEnabled: dealsOn,
      newsEnabled: newsOn,
    });

    if (hint) {
      handleSelectStep(hint.targetStep, { preserveBanner: true });
      setStatusBanner({ tone: "error", message: hint.message });
      return;
    }

    setSending(true);
    setStatusBanner(null);

    try {
      const saved = await executeSendSelectedEdition({
        selectedSavedEdition,
        isPublished,
        issueDateStr,
        republishAsToday,
        targetSegment,
        headline,
        briefingBody,
        marketTemp,
        cadence,
        effectiveSlotSlug,
        brokerSlug,
        yearMonthLabel: autoMeta.yearMonthLabel,
        scheduleMorning: opts?.scheduleMorning,
        handleServerSave,
        onOutcome: setDistributeOutcome,
      });
      setStatusBanner(saved.banner);
      if (saved.ok) {
        setActiveStep("send");
        syncUrlParams(saved.savedEditionId ?? editionId, cadence, { nextStep: "send" });
      }
    } finally {
      setSending(false);
    }
  };

  const selectedSavedEdition = editionId
    ? editions.find((e) => e.id === editionId) ?? null
    : null;

  // 1열: <EditionAirtableList /> 호환 슬롯 (EditionListSidebar 분리)
  const listSlot = (
    <EditionListSidebar
      editions={editions}
      editionId={editionId}
      cadence={cadence}
      yearMonthLabel={autoMeta.yearMonthLabel}
      editionCadenceFilter={editionCadenceFilter}
      onChangeEditionCadenceFilter={setEditionCadenceFilter}
      editionStatusFilter={editionStatusFilter}
      onChangeEditionStatusFilter={setEditionStatusFilter}
      editionSearchQuery={editionSearchQuery}
      onChangeEditionSearchQuery={setEditionSearchQuery}
      listViewMode={listViewMode}
      onChangeListViewMode={setListViewMode}
      onStartNewThisMonth={() => handleStartNewThisMonth()}
      onChangeCadence={handleChangeCadence}
      onSelectExistingEdition={handleSelectExistingEdition}
      onDuplicateEdition={handleDuplicateEdition}
      onRequestDeleteEdition={handleRequestDeleteEdition}
    />
  );

  const activeReaderPreviewUrl = appendTargetSegmentToUrl(publishedUrl, targetSegment);

  // 2열: 3단계 통합 편집 슬롯
  const editorSlot = (
    <div
      data-testid="magazine-editor-slot"
      className="space-y-4 text-[#1D1D1F]"
    >
      <div data-testid="magazine-three-column-layout" className="space-y-4">
        <div
          data-testid="editor-mode-bar"
          className="space-y-2"
        >
          <div
            role="tablist"
            aria-label="뉴스레터 작성 4단계"
            className="grid w-full grid-cols-2 sm:grid-cols-4 gap-1 rounded-lg border border-[#CBD5E1] bg-slate-200/75 p-1"
          >
            {STEP_TABS.map((tab) => {
              const selected = activeStep === tab.key;
              const isDone =
                tab.key === "title"
                  ? headline.trim().length > 0
                  : tab.key === "content"
                    ? briefingBody.trim().length > 0 || selectedDealIds.length > 0
                    : tab.key === "send"
                      ? isPublished && saveState === "saved"
                      : false;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  id={`newsletter-tab-${tab.key}`}
                  aria-selected={selected}
                  aria-controls={`newsletter-panel-${tab.key}`}
                  data-testid={`step-tab-${tab.key}`}
                  onClick={() => handleSelectStep(tab.key)}
                  className={`min-h-[44px] rounded-md px-2.5 py-1.5 text-sm font-bold transition-colors flex items-center justify-center gap-1 overflow-hidden cursor-pointer ${
                    selected
                      ? "bg-white text-[#0F172A] shadow-2xs border border-[#CBD5E1]"
                      : "text-[#475569] hover:text-[#0F172A] hover:bg-white/60 border border-transparent"
                  }`}
                >
                  <span className="truncate">{tab.label}</span>
                  {isDone && (
                    <span className="text-[#047857] shrink-0" aria-label="완료">
                      ✓<span className="sr-only">완료</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <MagazineStatusBanner
          statusBanner={statusBanner}
          suppressUrlInput={
            activeStep === "send" &&
            isPublished &&
            Boolean(activeReaderPreviewUrl)
          }
        />

        {isPublished && activeReaderPreviewUrl && activeStep !== "send" && (
          <div
            data-testid="newsletter-inline-live-bar"
            className="xl:hidden flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5"
          >
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-sm font-bold text-[#1D1D1F]">
                {previewLifecycle === "published_dirty"
                  ? "발행본에 아직 반영되지 않은 수정이 있습니다"
                  : "공개 독자 화면 링크"}
              </p>
              <p className="truncate font-mono text-sm text-[#515154]">
                {activeReaderPreviewUrl}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {previewLifecycle === "published_dirty" && (
                <button
                  type="button"
                  data-testid="newsletter-inline-resync-btn"
                  disabled={sending || saveState === "saving"}
                  onClick={() => void handleServerSave({ saveAsDraft: false })}
                  className="min-h-[44px] rounded-md bg-[#1E293B] hover:bg-[#1D1D1F] px-3 py-1.5 text-sm font-bold text-white disabled:opacity-50 cursor-pointer"
                >
                  발행본에 수정 반영
                </button>
              )}
              <a
                href={activeReaderPreviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="newsletter-inline-live-link"
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 hover:bg-slate-100"
              >
                공개 화면 열기 ↗
              </a>
              <button
                type="button"
                data-testid="newsletter-inline-copy-btn"
                onClick={() => void handleCopyLink()}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                복사
              </button>
            </div>
          </div>
        )}

        {activeStep === "title" && (
          <NewsletterTitleStepPanel
            issueYear={issueYear}
            issueMonth={issueMonth}
            cadence={cadence}
            issueDateStr={issueDateStr}
            yearMonthLabel={autoMeta.yearMonthLabel}
            brokerName={brokerName}
            headline={headline}
            summary={summary}
            briefingTitle={briefingTitle}
            briefingBody={briefingBody}
            marketTemp={marketTemp}
            showMarketTempBadge={showMarketTempBadge}
            onChangeShowMarketTempBadge={(checked) => {
              setShowMarketTempBadge(checked);
              persistLocalDraft({ showMarketTempBadge: checked });
            }}
            toneStance={toneStance}
            onChangeToneStance={(nextTone) => {
              const syncedTemp = mapToneStanceToMarketTemp(nextTone);
              setToneStance(nextTone);
              setMarketTemp(syncedTemp);
              persistLocalDraft({ toneStance: nextTone, marketTemp: syncedTemp });
            }}
            onReclusterWithTone={(nextTone) => {
              const syncedTemp = mapToneStanceToMarketTemp(nextTone);
              setToneStance(nextTone);
              setMarketTemp(syncedTemp);
              persistLocalDraft({ toneStance: nextTone, marketTemp: syncedTemp });
              void handleAiClusterIssues(preferredRegions, preferredChannels, nextTone);
            }}
            regionFocus={regionFocus}
            onChangeRegionFocus={(nextFocus) => {
              setRegionFocus(nextFocus);
              persistLocalDraft({ regionFocus: nextFocus });
            }}
            preferredRegions={preferredRegions}
            preferredChannels={preferredChannels}
            selectedDealTitles={selectedDeals.map((d) => d.title)}
            unitIssueTitles={unitIssues.map((u) => u.title)}
            selectedDealSummaries={selectedDeals.map((d) =>
              [d.title, d.areaSignal || d.address, d.priceBand || d.price, d.yield !== "-" ? `연 ${d.yield}` : ""]
                .filter(Boolean)
                .join(" · "),
            )}
            unitIssueEvidence={unitIssues.map((u) => `${u.title}: ${u.brief}`)}
            monthlyStatsSummary={monthlyCharts
              .slice(0, 2)
              .map((c) => `${c.title} ${c.highlightMetric?.value ?? ""}`.trim())
              .filter(Boolean)
              .join(" / ")}
            isPrefsOpen={isPrefsOpen}
            onTogglePrefsOpen={() => setIsPrefsOpen((prev) => !prev)}
            canUndoRecluster={previousIssuesSnapshot !== null}
            onUndoRecluster={handleUndoReclusterIssues}
            savingPrefs={savingPrefs}
            isAiClustering={isAiClustering}
            onSavePreferencesAndCluster={() => void handleSavePreferencesAndCluster()}
            onTogglePreferredRegion={handleTogglePreferredRegion}
            onTogglePreferredChannel={handleTogglePreferredChannel}
            onChangeCadence={handleChangeCadence}
            onChangeIssueDate={handleChangeIssueDate}
            onChangeYearMonth={(meta: AutoIssueMetadata) => {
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
            }}
            onChangeHeadline={(val) => {
              setHeadline(val);
              persistLocalDraft({ headline: val });
            }}
            onChangeMarketTemp={(nextTemp) => {
              const nextShowBadge = nextTemp === null ? false : showMarketTempBadge;
              setMarketTemp(nextTemp);
              setShowMarketTempBadge(nextShowBadge);
              const syncedTone = mapMarketTempToToneStance(nextTemp);
              if (syncedTone) {
                setToneStance(syncedTone);
                persistLocalDraft({
                  marketTemp: nextTemp,
                  toneStance: syncedTone,
                  showMarketTempBadge: nextShowBadge,
                });
              } else {
                persistLocalDraft({
                  marketTemp: nextTemp,
                  showMarketTempBadge: nextShowBadge,
                });
              }
            }}
            onApplyDraft={(next: MagazineDraftSnapshot) => {
              const nextHeadline = formatSingleLineTitle(next.headline, 50);
              const nextBriefing = formatMarketBriefingThreeBullets(
                next.briefingBody,
              );
              setHeadline(nextHeadline);
              setSummary("");
              setBriefingTitle("");
              setBriefingBody(nextBriefing);
              persistLocalDraft({
                headline: nextHeadline,
                summary: "",
                briefingTitle: "",
                briefingBody: nextBriefing,
              });
            }}
            onNotifyEditorFocus={sync.notifyEditorFocus}
            onNextToContent={() => handleSelectStep("content")}
          />
        )}

        {activeStep === "content" && (
          <NewsletterContentStepPanel
            cadence={cadence}
            toneStance={toneStance}
            yearMonthLabel={autoMeta.yearMonthLabel}
            regionFocus={regionFocus}
            headline={headline}
            sections={sections}
            isSectionEnabled={isSectionEnabled}
            onToggleSection={handleToggleSection}
            monthlyRegion={monthlyRegion}
            monthlyPairId={monthlyPairId}
            monthlyCharts={monthlyCharts}
            monthlyLiveDbAvailable={monthlyLiveDbAvailable}
            onChangeMonthlyRegion={handleChangeMonthlyRegion}
            onChangeMonthlyPair={handleChangeMonthlyPair}
            onUpdateMonthlyChartField={handleUpdateMonthlyChartField}
            onResetMonthlyCharts={handleResetMonthlyCharts}
            statTuneOpen={statTuneOpen}
            onToggleStatTune={(next) => setStatTuneOpen((prev) => (next !== undefined ? next : !prev))}
            briefingBody={briefingBody}
            onChangeBriefingBody={(val) => {
              setBriefingBody(val);
              setBriefingTitle("");
              persistLocalDraft({
                summary: "",
                briefingTitle: "",
                briefingBody: val,
              });
            }}
            unitIssues={unitIssues}
            onChangeUnitIssues={(next) => {
              setUnitIssues(next);
              persistLocalDraft({ unitIssues: next });
            }}
            newsPool={newsPool}
            preferredRegions={preferredRegions}
            preferredChannels={preferredChannels}
            deals={deals}
            selectedDeals={selectedDeals}
            selectedDealIds={selectedDealIds}
            onToggleDeal={handleToggleDeal}
            dealComments={dealComments}
            onChangeDealComment={handleChangeDealComment}
            isAiClustering={isAiClustering}
            onAiClusterIssues={() => void handleAiClusterIssues()}
            onRefreshLiveChannel={handleRefreshLiveChannel}
            canUndoRecluster={previousIssuesSnapshot !== null}
            onUndoRecluster={handleUndoReclusterIssues}
            onOpenPreferences={() => {
              setIsPrefsOpen(true);
              handleSelectStep("title");
            }}
            onNotifyEditorFocus={sync.notifyEditorFocus}
            onBackToTitle={() => handleSelectStep("title")}
            onNextToSend={() => handleSelectStep("send")}
          />
        )}

        {activeStep === "send" && (
          <NewsletterSendStepPanel
            headline={headline}
            briefingBody={briefingBody}
            selectedDealCount={selectedDealIds.length}
            enabledNewsCount={isSectionEnabled("news_curation") ? unitIssues.length : 0}
            briefingEnabled={isSectionEnabled("field_note")}
            dealsEnabled={isSectionEnabled("featured_deals")}
            newsEnabled={isSectionEnabled("news_curation")}
            targetSegment={targetSegment}
            onChangeTargetSegment={(nextSeg) => {
              setTargetSegment(nextSeg);
              persistLocalDraft({ targetSegment: nextSeg });
            }}
            sendMode={sendMode}
            onChangeSendMode={(nextMode) => {
              setSendMode(nextMode);
              persistLocalDraft({ sendMode: nextMode });
            }}
            subscriberCount={subscriberCount}
            highInterestCount={highInterestCount}
            sending={sending}
            isPublished={isPublished}
            isPastPublished={Boolean(todayStr) && isPublished && issueDateStr < todayStr}
            republishAsToday={republishAsToday}
            onChangeRepublishAsToday={setRepublishAsToday}
            publicUrl={activeReaderPreviewUrl}
            distributeOutcome={distributeOutcome}
            sendRuntimeStatus={sendRuntimeStatus}
            onJumpToStep={(step) => handleSelectStep(step)}
            onNotifyEditorFocus={sync.notifyEditorFocus}
            onBulkSubscribersImported={handleBulkSubscribersImported}
            onKakaoShare={() => void handleKakaoShare()}
            onCopyLink={() => void handleCopyLink()}
            onCopyKakaoGreeting={() => void handleCopyKakaoGreeting()}
            onPublishWebOnly={(opts) => void handlePublishWebOnly(opts)}
            onBackToContent={() => handleSelectStep("content")}
            onSendSelected={(opts) => void handleSendSelected(opts)}
          />
        )}

        {activeStep === "history" && (
          <div
            id="newsletter-panel-history"
            role="tabpanel"
            aria-labelledby="newsletter-tab-history"
            className="space-y-5"
          >
            {/* 1. 이메일 수신확인형 발송·열람 내역 */}
            <NewsletterDeliveryReceiptsPanel
              receipts={historyReceipts}
              distributions={historyDistributions}
              loading={historyLoading}
              error={historyError}
              cancellingSchedule={cancellingSchedule}
              queuedBadgeLabel="⏳ 발송 대기"
              onRefresh={() => void fetchHistoryAnalytics()}
              onCancelSchedule={() => void handleCancelSchedule()}
            />

            {/* 2. 구독자 관리 · 발행 성과 요약 인라인 탭 */}
            <section
              aria-label="구독자 관리 및 발행 성과"
              className="rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xs space-y-4"
            >
              <div
                role="tablist"
                aria-label="구독자 및 발행 성과 보기 전환"
                className="flex gap-2 rounded-xl bg-slate-100 p-1"
              >
                {(
                  [
                    { key: "subscribers" as const, label: "구독자 관리" },
                    { key: "analytics" as const, label: "발행 성과 요약" },
                  ] as const
                ).map((sub) => (
                  <button
                    key={sub.key}
                    type="button"
                    role="tab"
                    data-testid={`history-subtab-${sub.key}`}
                    aria-selected={insightsTab === sub.key}
                    onClick={() => setInsightsTab(sub.key)}
                    className={`flex-1 min-h-[44px] rounded-lg px-3 py-2 text-sm font-extrabold transition cursor-pointer ${
                      insightsTab === sub.key
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {insightsTab === "subscribers" ? (
                <EditorOutreachTab
                  brokerSlug={brokerSlug || "me"}
                  brokerName={brokerName || "공인중개사"}
                  baseUrl={resolvePublicBaseUrl() ?? getSiteOrigin()}
                  sendDayLabel={MAGAZINE_SEND_DAY_LABEL}
                  sendDisabled={sendDisabled}
                  editionDate={issueDateStr}
                  shareTitle={headline}
                  deals={deals.map((d) => ({ id: d.id, title: d.title }))}
                />
              ) : (
                <EditorAnalyticsTab brokerDisplayName={brokerName || null} />
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );

  // 3열: 실시간 뉴스레터 미리보기 슬롯
  const previewSlot = (
    <div
      data-testid="magazine-preview-slot"
      className="space-y-3 text-slate-900"
    >
      <div
        className={
          previewLifecycle === "published_dirty"
            ? "sticky -top-3 z-20 -mx-3 -mt-3 bg-[#F5F5F7] px-3 pt-2.5 pb-2 shadow-[0_6px_12px_-8px_rgba(15,23,42,0.18)]"
            : previewLifecycle === "live_draft"
            ? "sr-only"
            : ""
        }
      >
        <PreviewCausalityBar
          lifecycle={previewLifecycle}
          compactLiveDraft
          onResyncPublished={() => void handleServerSave({ saveAsDraft: false })}
          isSyncing={sending || saveState === "saving"}
          liveUrl={isPublished ? activeReaderPreviewUrl : null}
          liveUrlLabel="공개 독자 화면 보기 ↗"
          liveLinkTestId="preview-live-reader-link"
        />
      </div>

      <NewsletterPreviewBody
        previewLifecycle={previewLifecycle}
        activeUnitId={sync.activeUnitId}
        onFocusEditorUnit={sync.focusEditorUnit}
        yearMonthLabel={autoMeta.yearMonthLabel}
        marketTemp={marketTemp}
        showMarketTempBadge={showMarketTempBadge}
        headline={headline}
        brokerName={brokerName}
        brokerOffice={brokerOffice}
        brokerPhone={brokerPhone}
        cadence={cadence}
        monthlyRegion={monthlyRegion}
        monthlyCharts={monthlyCharts}
        formattedPreviewBriefing={formattedPreviewBriefing}
        unitIssues={unitIssues}
        selectedDeals={selectedDeals}
        dealComments={dealComments}
        isSectionEnabled={isSectionEnabled}
        activeStep={activeStep}
        briefingBody={briefingBody}
        selectedDealCount={selectedDealIds.length}
        onJumpToStep={(step) => handleSelectStep(step)}
      />
    </div>
  );

  const primaryActionSlot = (
    <NewsletterPrimaryActionButton
      isPublished={isPublished}
      previewLifecycle={previewLifecycle}
      activeStep={activeStep}
      sending={sending}
      saveState={saveState}
      sendMode={sendMode}
      onDraftSaveClick={() => void handleDraftSaveClick()}
      onSelectSendStep={() => handleSelectStep("send")}
      onSendSelected={(opts) => void handleSendSelected(opts)}
      onPublishWebOnly={(opts) => void handlePublishWebOnly(opts)}
    />
  );

  const editorHeaderActions = (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        data-testid="newsletter-draft-save-btn"
        disabled={saveState === "saving"}
        onClick={() => void handleDraftSaveClick()}
        className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-bold transition disabled:opacity-60 cursor-pointer whitespace-nowrap ${
          isPublished && previewLifecycle === "published_dirty"
            ? "border-amber-400 bg-amber-50 text-amber-950 hover:bg-amber-100"
            : isPublished && previewLifecycle === "published_clean"
              ? "border-emerald-300 bg-emerald-50 text-[#047857] hover:bg-emerald-100"
              : "border-[#CBD5E1] bg-white text-[#1D1D1F] hover:bg-[#F8FAFC]"
        }`}
      >
        <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          {saveState === "saving"
            ? "저장 중…"
            : isPublished
              ? previewLifecycle === "published_dirty"
                ? "발행본에 수정 반영"
                : "저장됨 ✓"
              : "임시저장"}
        </span>
      </button>
      {selectedSavedEdition && (
        <>
          <EditorHeaderActionButton
            testId="newsletter-header-duplicate-btn"
            label="복제"
            title={`${editionDisplayTitle(selectedSavedEdition)} 복제`}
            icon={<Copy className="h-4 w-4" aria-hidden="true" />}
            onClick={(e) => handleDuplicateEdition(selectedSavedEdition, e)}
          />
          <EditorHeaderActionButton
            testId="newsletter-header-delete-btn"
            label="삭제"
            title={`${editionDisplayTitle(selectedSavedEdition)} 삭제`}
            tone="danger"
            icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
            onClick={(e) => handleRequestDeleteEdition(selectedSavedEdition, e)}
          />
        </>
      )}
    </div>
  );

  const handleManualSync = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (manualSyncBusyRef.current) return;
      manualSyncBusyRef.current = true;
      if (!opts?.silent) setIsManualSyncing(true);
      try {
        if (!isPublished && isUuidLike(editionId) && saveState !== "conflict") await autosave.saveNow();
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
              (row): row is Record<string, unknown> => !!row && typeof row === "object"
            )
            .map((row) =>
              mapServerEditionRowToSummary(row, currentSlug, buildSafePublicUrl)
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
    [autosave, brokerSlug, editionId, isPublished, saveState]
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (/jsdom/i.test(navigator.userAgent || "")) return;
    const pullIfIdle = () => {
      if (document.visibilityState === "hidden") return;
      if (savingLockRef.current || saveState === "saving" || saveState === "conflict") return;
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

  return (
    <div data-local-draft-mode={localStorageMode}>
      <WorkspaceShell
        workspace="magazine"
        listTitle="뉴스레터 선택"
        editorTitle={TERMS.editorTitle}
        previewTitle={TERMS.customerPreviewTitle}
        selectedBuildingId={editionId ?? `draft:${effectiveSlotSlug}`}
        selectedLabel={`${autoMeta.yearMonthLabel} 뉴스레터`}
        saveState={saveState}
        lastSavedAt={lastSavedAt}
        onRetrySave={() => {
          if (!isPublished && isUuidLike(editionId)) {
            void autosave.saveNow().then((ok) => {
              if (!ok) void handleServerSave({ saveAsDraft: true });
            });
            return;
          }
          void handleServerSave({ saveAsDraft: !isPublished });
        }}
        onResolveConflict={() => {
          if (!isPublished && isUuidLike(editionId)) {
            void autosave.overwriteNow().then((ok) => { if (!ok) void handleServerSave({ saveAsDraft: true }); });
            return;
          }
          void handleServerSave({ saveAsDraft: !isPublished });
        }}
        onManualSync={() => { void handleManualSync(); }}
        isSyncing={isManualSyncing}
        editorHeaderActions={editorHeaderActions}
        primaryActionSlot={primaryActionSlot}
        listSlot={listSlot}
        editorSlot={editorSlot}
        previewSlot={previewSlot}
      />

      <EditionDeleteModal
        targetEdition={pendingDeleteEdition}
        onCancel={() => setPendingDeleteEdition(null)}
        onConfirm={() => void handleConfirmDeleteEdition()}
      />
    </div>
  );
}

export default function MagazineEditorPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F5F5F7] text-base font-bold text-slate-700">
          뉴스레터 화면을 불러오는 중입니다…
        </div>
      }
    >
      <UndoToastProvider>
        <MagazineEditorWorkspace />
      </UndoToastProvider>
    </Suspense>
  );
}
