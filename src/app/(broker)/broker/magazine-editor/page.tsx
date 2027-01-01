"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Save, RotateCcw, TrendingUp } from "lucide-react";
import { reconcileEditionSurfaceCount } from "@/lib/magazine/issue-reconcile";
import { copyText } from "@/lib/ux/clipboard";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { WorkspaceHeaderActionsMenu } from "@/components/workspace/WorkspaceHeaderActionsMenu";
import { EditorHeaderActionButton } from "@/components/workspace/list/WorkspaceList";
import {
  useEditorPreviewSync,
  PreviewCausalityBar,
  type PreviewLifecycleState,
  type EditorUnitTarget,
} from "@/components/workspace/preview-sync";
import { UndoToastProvider } from "@/components/workspace/UndoConfirmToast";
import type {
  FullEditionDraftSnapshot,
  MagazineDraftSnapshot,
} from "@/components/broker/studio/MagazineQuickDraftCard";
import { normalizeReadableBriefingText } from "@/lib/magazine/simple-format";
import { todayKst } from "@/lib/magazine/kst";
import { inferAssetLicenseKind } from "@/domain/magazine/license-kind";
import {
  formatMarketBriefingThreeBullets,
  formatSingleLineTitle,
  normalizeMarketBriefingPlain,
} from "@/domain/magazine/issue-clustering";
import type { ToneAckSignature } from "@/domain/magazine/tone-signal-engine";
import { TERMS } from "@/lib/ux/lexicon";
import {
  TrendIncomingBanner,
  useTrendIncomingApply,
  type StoredTrendApplyPayload,
} from "@/components/trends/TrendHandoffBridge";
import {
  ContextualMarketTrendsDrawer,
  resolveTrendRegionKeyFromText,
  type ContextualTrendInsertPayload,
} from "@/components/workspace/ContextualMarketTrendsDrawer";
import {
  appendTargetSegmentToUrl,
  isUuidLike,
  mapMarketTempToToneStance,
  mapToneStanceToMarketTemp,
  type NewsletterStepKey,
} from "./_components/magazine-workspace-types";
import { EditionDeleteModal } from "./_components/EditionDeleteModal";
import { EditionListSidebar, editionDisplayTitle } from "./_components/EditionListSidebar";
import { NewsletterTitleStepPanel } from "./_components/NewsletterTitleStepPanel";
import { NewsletterContentStepPanel } from "./_components/NewsletterContentStepPanel";
import { NewsletterSendStepPanel } from "./_components/NewsletterSendStepPanel";
import { NewsletterHistoryStepPanel } from "./_components/NewsletterHistoryStepPanel";
import { MagazinePublishChecklist } from "@/components/magazine-editor/MagazinePublishChecklist";
import {
  MagazineStatusBanner,
  NewsletterPreviewBody,
  NewsletterPrimaryActionButton,
} from "./_components/NewsletterPreviewSlot";
import {
  buildNewsletterEditorSyncUnits,
  requestV10AssembledEdition,
} from "./_lib/edition-helpers";
import type { MarketDataStripV12 } from "@/domain/magazine/v11/market-data-strip";
import type { OutlinkHeadlineV115 } from "@/domain/magazine/v11/types";
import { reconcileManualIssueEdit } from "@/lib/magazine/issue-reconcile";
import { resolveNewsletterSendDecision } from "./_lib/edition-dispatch";
import {
  matchCandidateDeal,
  mergeAddedDealId,
  planFeaturedDealAdditions,
  useNewsletterStudioDraftState,
} from "./_hooks/useNewsletterStudioDraftState";
import { useNewsletterCurationAndCharts } from "./_hooks/useNewsletterCurationAndCharts";
import { useNewsletterPublishAndDispatch } from "./_hooks/useNewsletterPublishAndDispatch";

export {
  getPrimaryTabsForCadence, type EditorPrimaryTabKey, type EditorPrimaryTabDef, type NewsletterStepKey,
} from "./_components/magazine-workspace-types";
export { mergeAddedDealId, planFeaturedDealAdditions, resolveNewsletterSendDecision };

const PRIMARY_STEP_TABS: readonly { key: Exclude<NewsletterStepKey, "history">; label: string; shortDesc: string }[] = [
  { key: "title", label: "제목", shortDesc: "AI 초안 생성 및 표지 제목" },
  { key: "content", label: "내용", shortDesc: "시장 브리핑과 추천 매물" },
  { key: "send", label: "공유 준비", shortDesc: "카톡 전달 및 이메일 발송" },
] as const;

const HISTORY_STEP_TAB = {
  key: "history" as const,
  label: "발송 기록",
  shortDesc: "발송 내역 · 열람 확인 · 구독자",
};

function MagazineEditorWorkspace() {
  const newsletterSearchParams = useSearchParams();
  const s = useNewsletterStudioDraftState();

  const { outlinkHeadlines, setOutlinkHeadlines, marketDataStrip, setMarketDataStrip } = s;
  const curation = useNewsletterCurationAndCharts({
    editionId: s.editionId,
    editionGenerationRef: s.editionGenerationRef,
    userEditGenerationRef: s.userEditGenerationRef,
    cadence: s.cadence, issueYear: s.issueYear, issueMonth: s.issueMonth,
    monthlyRegion: s.monthlyRegion, setMonthlyRegion: s.setMonthlyRegion,
    monthlyPairId: s.monthlyPairId, setMonthlyPairId: s.setMonthlyPairId,
    monthlyCharts: s.monthlyCharts, setMonthlyCharts: s.setMonthlyCharts,
    setMonthlyLiveDbAvailable: s.setMonthlyLiveDbAvailable,
    setOutlinkHeadlines,
    setMarketDataStrip: setMarketDataStrip as React.Dispatch<React.SetStateAction<Record<string, unknown> | null>>,
    deals: s.deals,
    audienceRole: s.targetSegment === "seller" ? "owner" : "buyer",
    selectedDealIds: s.selectedDealIds, setSelectedDealIds: s.setSelectedDealIds,
    onRequestDealReplacement: (dealId) => {
      s.requestDealAddition([dealId], "manual");
    },
    setDealComments: s.setDealComments, setSections: s.setSections,
    preferredRegions: s.preferredRegions, setPreferredRegions: s.setPreferredRegions,
    preferredChannels: s.preferredChannels, setPreferredChannels: s.setPreferredChannels,
    setRegionFocus: s.setRegionFocus, newsPool: s.newsPool, setNewsPool: s.setNewsPool,
    unitIssues: s.unitIssues, setUnitIssues: s.setUnitIssues,
    setHeadline: s.setHeadline, setAiAlternativeHeadlines: s.setAiAlternativeHeadlines,
    setBriefingBody: s.setBriefingBody, setBriefingTitle: s.setBriefingTitle,
    previousIssuesSnapshot: s.previousIssuesSnapshot, setPreviousIssuesSnapshot: s.setPreviousIssuesSnapshot,
    savingPrefs: s.savingPrefs, setSavingPrefs: s.setSavingPrefs,
    isAiClustering: s.isAiClustering, setIsAiClustering: s.setIsAiClustering,
    toneStance: s.toneStance, setSubscriberCount: s.setSubscriberCount,
    setHighInterestCount: s.setHighInterestCount,
    setSegmentCounts: s.setSegmentCounts, setSegmentEligibleCounts: s.setSegmentEligibleCounts,
    setStatusBanner: s.setStatusBanner, persistLocalDraft: s.persistLocalDraft,
    hasUserEditedDraft: s.hasUserEditedDraft,
  });

  const latestUnitIssuesRef = useRef(s.unitIssues);
  latestUnitIssuesRef.current = s.unitIssues;

  const preferredRegionsKey = s.preferredRegions.join(",");
  // 실브라우저 초기 진입 및 미저장 새 주기 전환 시 검증된 v11.5 마스터 앙상블(또는 실시간 뉴스)을 백그라운드로 즉시 적재한다
  useEffect(() => {
    if (!s.isWorkspaceHydrated) return;
    if (s.editionId || s.hasUserEditedDraft) return;
    if (typeof navigator !== "undefined" && !/jsdom/i.test(navigator.userAgent || "")) {
      void curation.handleRefreshLiveChannel("all", { backgroundMount: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.isWorkspaceHydrated, s.cadence, s.editionId, preferredRegionsKey]);

  const selectedDeals = useMemo(() => {
    const ordered: typeof s.deals = [];
    const seen = new Set<string>();
    for (const id of s.selectedDealIds) {
      const matched = matchCandidateDeal(id, s.deals);
      if (matched && !seen.has(matched.id)) {
        seen.add(matched.id);
        ordered.push(matched);
      }
    }
    return ordered;
  }, [s.deals, s.selectedDealIds]);
  const isSectionEnabled = useCallback(
    (id: string) => {
      const found = s.sections.find((sec) => sec.id === id);
      return found ? found.enabled : true;
    },
    [s.sections],
  );
  const formattedPreviewBriefing = useMemo(
    () => normalizeMarketBriefingPlain(normalizeReadableBriefingText(s.briefingBody), 500, 5),
    [s.briefingBody],
  );

  const selectedSavedEdition = s.editionId
    ? s.editions.find((e) => e.id === s.editionId) ?? null
    : null;

  const selectedAudienceCount = s.segmentCounts
    ? s.segmentCounts[s.targetSegment]
    : s.subscriberCount;
  const eligibleAudienceCount = s.segmentEligibleCounts
    ? s.segmentEligibleCounts[s.targetSegment]
    : selectedAudienceCount;

  const [conflictCompareOpen, setConflictCompareOpen] = useState(false);
  const [conflictMergeHeadline, setConflictMergeHeadline] = useState("");
  const [conflictMergeBriefing, setConflictMergeBriefing] = useState("");
  const [conflictMergeLoading, setConflictMergeLoading] = useState(false);
  const [conflictMergeNotice, setConflictMergeNotice] = useState<string | null>(null);
  const [localDraftCompareOpen, setLocalDraftCompareOpen] = useState(false);
  const [toneAck, setToneAck] = useState<ToneAckSignature | null>(null);
  const [dealsExpanded, setDealsExpanded] = useState<boolean>(
    () => s.selectedDealIds.length > 0,
  );
  const trendBridge = useTrendIncomingApply("magazine");
  const [trendBeforeIssues, setTrendBeforeIssues] = useState<typeof s.unitIssues | null>(null);
  const [trendBeforeBriefing, setTrendBeforeBriefing] = useState<string | null>(null);
  const [trendAppliedDone, setTrendAppliedDone] = useState(false);
  const [trendsDrawerOpen, setTrendsDrawerOpen] = useState(false);
  const [lastDrawerInsertLabel, setLastDrawerInsertLabel] = useState<string | null>(null);

  const handleApplyTrendToNewsletter = useCallback(
    (payload: StoredTrendApplyPayload) => {
      setTrendBeforeIssues(s.unitIssues);
      const targetIdx = Math.min(
        Math.max(0, s.activeIssueIndex ?? 0),
        Math.max(0, s.unitIssues.length - 1),
      );
      const nextIssues =
        s.unitIssues.length > 0
          ? s.unitIssues.map((issue, idx) =>
              idx === targetIdx
                ? {
                    ...issue,
                    title: payload.appliedContent.title,
                    brief: payload.appliedContent.body,
                  }
                : issue,
            )
          : [
              {
                id: `trend-${payload.analysisId}`,
                title: payload.appliedContent.title,
                brief: payload.appliedContent.body,
                channel: "real_estate",
                memoTone: "sky" as const,
              },
            ];
      s.setUnitIssues(nextIssues);
      s.persistLocalDraft({ unitIssues: nextIssues });
      trendBridge.consumePending();
      setTrendAppliedDone(true);
    },
    [s, trendBridge],
  );

  const handleUndoTrendNewsletter = useCallback(() => {
    if (trendBeforeIssues) {
      s.setUnitIssues(trendBeforeIssues);
      s.persistLocalDraft({ unitIssues: trendBeforeIssues });
    }
    if (trendBeforeBriefing !== null) {
      s.setBriefingBody(trendBeforeBriefing);
      s.persistLocalDraft({ briefingBody: trendBeforeBriefing });
    }
    if (!trendBeforeIssues && trendBeforeBriefing === null) return;
    setTrendBeforeIssues(null);
    setTrendBeforeBriefing(null);
    setTrendAppliedDone(false);
    setLastDrawerInsertLabel(null);
    trendBridge.clearUndoSnapshot();
  }, [s, trendBeforeIssues, trendBeforeBriefing, trendBridge]);

  const handleInsertTrendFromDrawer = useCallback(
    (payload: ContextualTrendInsertPayload) => {
      if (payload.insertMode === "comment") {
        setTrendBeforeBriefing(s.briefingBody);
        setTrendBeforeIssues(null);
        const snippet = (payload.brokerCommentSnippet || payload.formattedSnippet).trim();
        const nextBriefing = s.briefingBody.trim()
          ? `${s.briefingBody.trim()}\n• ${snippet}`
          : `• ${snippet}`;
        s.setBriefingBody(nextBriefing);
        s.persistLocalDraft({ briefingBody: nextBriefing });
        setTrendAppliedDone(true);
        setLastDrawerInsertLabel(`${payload.label} 코멘트`);
        return;
      }

      setTrendBeforeIssues(s.unitIssues);
      setTrendBeforeBriefing(null);
      const cardAsset = payload.v115CardAsset ?? {
        id: `trend-${payload.topicKey}-${payload.regionKey}`,
        title: payload.headline || payload.label,
        brief: payload.formattedSnippet,
        channel: "real_estate",
        memoTone: "sky" as const,
      };
      const existingTrendIdx = s.unitIssues.findIndex((i) => i.id?.startsWith("trend-"));
      let nextIssues: typeof s.unitIssues;
      if (existingTrendIdx >= 0) {
        nextIssues = s.unitIssues.map((issue, idx) =>
          idx === existingTrendIdx ? cardAsset : issue,
        );
      } else if (s.unitIssues.length === 0) {
        nextIssues = [cardAsset];
      } else if (s.unitIssues.length < 4) {
        nextIssues = [...s.unitIssues, cardAsset];
      } else {
        // 리드 뉴스 카드 #0은 보존하고 마지막 데이터 슬롯을 교체한다
        nextIssues = s.unitIssues.map((issue, idx) =>
          idx === s.unitIssues.length - 1 ? cardAsset : issue,
        );
      }
      s.setUnitIssues(nextIssues);
      s.persistLocalDraft({ unitIssues: nextIssues });
      setTrendAppliedDone(true);
      setLastDrawerInsertLabel(payload.label);
    },
    [s],
  );
  useEffect(() => {
    if (s.selectedDealIds.length > 0 && isSectionEnabled("featured_deals")) {
      setDealsExpanded(true);
    }
  }, [isSectionEnabled, s.selectedDealIds.length]);
  const audienceRole: "buyer" | "owner" = s.targetSegment === "seller" ? "owner" : "buyer";

  useEffect(() => {
    setToneAck(null);
  }, [s.editionId, s.cadence]);

  const openConflictCompareModal = useCallback(() => {
    if (s.autosave.status !== "conflict" && !s.autosave.conflictInfo) {
      s.setStatusBanner({
        tone: "warning",
        message: "현재 서버 원고와 충돌이 없습니다. 잠시 후 다시 저장하거나 공개해 주세요.",
      });
      return;
    }
    setConflictMergeHeadline(s.headline);
    setConflictMergeBriefing(s.briefingBody);
    setConflictMergeNotice(null);
    setConflictCompareOpen(true);
  }, [s]);

  const dispatch = useNewsletterPublishAndDispatch({
    activeStep: s.activeStep, setActiveStep: s.setActiveStep, cadence: s.cadence, autoMeta: s.autoMeta,
    issueDateStr: s.issueDateStr, setIssueDateStr: s.setIssueDateStr,
    editionId: s.editionId, setEditionId: s.setEditionId, effectiveSlotSlug: s.effectiveSlotSlug,
    draftSlotSlugOverride: s.draftSlotSlugOverride, setDraftSlotSlugOverride: s.setDraftSlotSlugOverride,
    editions: s.editions, setEditions: s.setEditions, selectedSavedEdition,
    isPublished: s.isPublished, setIsPublished: s.setIsPublished, republishAsToday: s.republishAsToday,
    publishedUrl: s.publishedUrl, setPublishedUrl: s.setPublishedUrl,
    saveState: s.saveState, setSaveState: s.setSaveState,
    setLocalStorageMode: s.setLocalStorageMode, setLastSavedAt: s.setLastSavedAt,
    headline: s.headline, summary: s.summary, briefingTitle: s.briefingTitle,
    briefingBody: s.briefingBody, regionFocus: s.regionFocus,
    marketTemp: s.marketTemp, toneStance: s.toneStance, showMarketTempBadge: s.showMarketTempBadge,
    monthlyRegion: s.monthlyRegion, monthlyPairId: s.monthlyPairId, monthlyCharts: s.monthlyCharts,
    marketDataStrip: marketDataStrip as Record<string, unknown> | null,
    outlinkHeadlines,
    deals: s.deals, selectedDealIds: s.selectedDealIds, dealComments: s.dealComments,
    unitIssues: s.unitIssues, preferredRegions: s.preferredRegions, preferredChannels: s.preferredChannels,
    sections: s.sections, isSectionEnabled, targetSegment: s.targetSegment, sendMode: s.sendMode,
    userExplicitlyChoseWebOnly: s.userExplicitlyChoseWebOnly,
    sendDisabled: s.sendDisabled,
    setSendDisabled: s.setSendDisabled,
    subscribersLoading: s.subscribersLoading,
    subscribersLoadError: s.subscribersLoadError,
    setSubscribersLoadError: s.setSubscribersLoadError,
    onForceWebOnlySendMode: () => {
      s.setSendMode("web_only");
    },
    subscriberCount: s.subscriberCount,
    selectedAudienceCount,
    eligibleAudienceCount,
    segmentCounts: s.segmentCounts,
    segmentEligibleCounts: s.segmentEligibleCounts,
    setSubscriberCount: s.setSubscriberCount,
    setSegmentCounts: s.setSegmentCounts,
    setSegmentEligibleCounts: s.setSegmentEligibleCounts,
    autosaveStatus: s.autosave.status,
    onOpenConflictCompare: openConflictCompareModal,
    brokerId: s.brokerId, brokerSlug: s.brokerSlug, setBrokerSlug: s.setBrokerSlug,
    brokerName: s.brokerName, brokerOffice: s.brokerOffice, brokerPhone: s.brokerPhone,
    savingLockRef: s.savingLockRef, scopeUidRef: s.scopeUidRef, hydratedSlotKeyRef: s.hydratedSlotKeyRef,
    serverRegionFocusByIdRef: s.serverRegionFocusByIdRef, lastSyncedRegionFocusRef: s.lastSyncedRegionFocusRef,
    autosave: s.autosave, buildEditionRegionPatchPayload: s.buildEditionRegionPatchPayload,
    syncUrlParams: s.syncUrlParams, handleSelectStep: s.handleSelectStep, setStatusBanner: s.setStatusBanner,
  });

  const hasBrokerAuthoredContent = Boolean(
    s.headline.trim() ||
      s.briefingBody.trim() ||
      s.selectedDealIds.length > 0 ||
      s.marketTemp !== null ||
      s.monthlyCharts.some((c) => c.sourceMode === "broker_custom") ||
      s.editionId !== null,
  );

  const previewLifecycle: PreviewLifecycleState = s.isPublished
    ? s.saveState === "dirty" ||
      s.saveState === "error" ||
      s.saveState === "conflict" ||
      s.localStorageMode === "local_only"
      ? "published_dirty"
      : "published_clean"
    : !hasBrokerAuthoredContent
      ? "pre_generation"
      : "live_draft";

  const editorSyncUnits = useMemo<Record<string, EditorUnitTarget<NewsletterStepKey>>>(
    () =>
      buildNewsletterEditorSyncUnits({
        deals: s.deals,
        selectedDealIds: s.selectedDealIds,
        isSectionEnabled,
        onEnableSection: (id) => curation.handleToggleSection(id, true),
        onExpandDeals: () => setDealsExpanded(true),
        onOpenStatTune: () => s.setStatTuneOpen(true),
        onShowBrokerProfileNotice: () =>
          s.setStatusBanner({
            tone: "info",
            message:
              "담당 중개사 이름·사무소·연락처는 상단 [내 정보] 프로필 설정(/broker/profile)에서 수정할 수 있습니다.",
          }),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s.cadence, s.deals, s.selectedDealIds, isSectionEnabled],
  );

  const selectStepFromSync = useCallback(
    (nextTab: NewsletterStepKey) => {
      s.handleSelectStep(nextTab);
    },
    [s.handleSelectStep],
  );

  const sync = useEditorPreviewSync<NewsletterStepKey>({
    units: editorSyncUnits,
    activeTab: s.activeStep,
    onSelectTab: selectStepFromSync,
  });

  // 1열: <EditionAirtableList /> 호환 슬롯 (EditionListSidebar 분리)
  const listSlot = (
    <EditionListSidebar
      editions={s.editions}
      isLoadingEditions={!s.isWorkspaceHydrated}
      editionId={s.editionId}
      cadence={s.cadence}
      yearMonthLabel={s.autoMeta.yearMonthLabel}
      editionCadenceFilter={s.editionCadenceFilter}
      onChangeEditionCadenceFilter={s.setEditionCadenceFilter}
      editionStatusFilter={s.editionStatusFilter}
      onChangeEditionStatusFilter={s.setEditionStatusFilter}
      editionSearchQuery={s.editionSearchQuery}
      onChangeEditionSearchQuery={s.setEditionSearchQuery}
      listViewMode={s.listViewMode}
      onChangeListViewMode={s.setListViewMode}
      onStartNewThisMonth={() => s.handleStartNewThisMonth()}
      onChangeCadence={s.handleChangeCadence}
      onSelectExistingEdition={s.handleSelectExistingEdition}
      onDuplicateEdition={s.handleDuplicateEdition}
      onRequestDeleteEdition={s.handleRequestDeleteEdition}
    />
  );

  const activeReaderPreviewUrl = appendTargetSegmentToUrl(s.publishedUrl, s.targetSegment);
  const hasContentDraftGlobal =
    s.briefingBody.trim().length > 0 ||
    s.selectedDealIds.length > 0 ||
    s.unitIssues.some(
      (iss) => iss.title.trim().length > 0 || iss.brief.trim().length > 0,
    );
  const isAllEnabledContentAuthored = useMemo(() => {
    const fieldNoteOk =
      !isSectionEnabled("field_note") || s.briefingBody.trim().length > 0;
    const newsOk =
      !isSectionEnabled("news_curation") ||
      s.unitIssues.some(
        (iss) => iss.title.trim().length > 0 || iss.brief.trim().length > 0,
      );
    const dealsOk =
      !isSectionEnabled("featured_deals") || s.selectedDealIds.length > 0;
    const marketDataOk =
      s.cadence !== "monthly" ||
      !isSectionEnabled("market_data") ||
      (s.monthlyCharts.length > 0 && !curation.monthlyStatsError);
    return fieldNoteOk && newsOk && dealsOk && marketDataOk;
  }, [
    isSectionEnabled,
    s.briefingBody,
    s.unitIssues,
    s.selectedDealIds.length,
    s.cadence,
    s.monthlyCharts.length,
    curation.monthlyStatsError,
  ]);
  const isContentStaleBanner = (() => {
    if (!hasContentDraftGlobal || s.isPublished || !s.lastSavedAt) {
      return false;
    }
    const savedMs = new Date(s.lastSavedAt).getTime();
    if (!Number.isFinite(savedMs) || savedMs <= 0) return false;
    const issueMs = Date.parse(s.issueDateStr);
    const refMs = Math.max(Date.now(), Number.isFinite(issueMs) ? issueMs : 0);
    const staleThresholdDays =
      s.cadence === "daily" ? 2 : s.cadence === "weekly" ? 8 : 35;
    return refMs - savedMs > staleThresholdDays * 86_400_000;
  })();

  const editorSlot = (
    <div data-testid="magazine-editor-slot" className="space-y-2.5 sm:space-y-4 text-[#1D1D1F]">
      <div data-testid="magazine-three-column-layout" className="space-y-2.5 sm:space-y-4">
        <div data-testid="editor-mode-bar" className="space-y-2">
          {(() => {
            return (
              <>
                <div
                  role="tablist"
                  aria-label="뉴스레터 작성 단계"
                  data-testid="newsletter-step-bar"
                  className="grid w-full grid-cols-4 gap-1 rounded-[12px] bg-[#E2E8F0] p-1"
                >
                  {PRIMARY_STEP_TABS.map((tab) => {
                    const selected = s.activeStep === tab.key;
                    const isStaleContentDraft =
                      tab.key === "content" && isContentStaleBanner;
                    const isDone =
                      tab.key === "title"
                        ? s.headline.trim().length > 0
                        : tab.key === "content"
                          ? isAllEnabledContentAuthored && !isStaleContentDraft
                          : tab.key === "send"
                            ? s.isPublished &&
                              s.saveState === "saved" &&
                              dispatch.historyDistributions.length > 0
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
                        data-done={isDone ? "true" : "false"}
                        onClick={() => {
                          sync.cancelPendingFocus();
                          s.handleSelectStep(tab.key);
                        }}
                        className={`min-h-[44px] rounded-[9px] px-1.5 sm:px-2 py-1 text-sm leading-snug break-keep text-center transition-colors flex items-center justify-center gap-0.5 sm:gap-1 cursor-pointer ${
                          selected
                            ? "bg-white text-[#1D4ED8] font-extrabold shadow-[0_2px_8px_rgba(37,99,235,0.14)] ring-[1.5px] ring-[#2563EB]/45"
                            : "text-[#475569] font-semibold hover:text-[#0F172A] hover:bg-white/60"
                        }`}
                      >
                        <span className="whitespace-nowrap">{tab.label}</span>
                        {isStaleContentDraft ? (
                          <span
                            aria-hidden="true"
                            className="inline-block h-2 w-2 rounded-full bg-amber-500 shrink-0"
                          />
                        ) : isDone ? (
                          <span className="text-[#059669] shrink-0" aria-label="완료">
                            ✓<span className="sr-only">완료</span>
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    role="tab"
                    id="newsletter-tab-history"
                    aria-selected={s.activeStep === "history"}
                    aria-controls="newsletter-panel-history"
                    data-testid="step-tab-history"
                    onClick={() => {
                      sync.cancelPendingFocus();
                      s.handleSelectStep(HISTORY_STEP_TAB.key);
                    }}
                    className={`min-h-[44px] rounded-[9px] px-1.5 sm:px-2 py-1 text-sm leading-snug break-keep text-center transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                      s.activeStep === "history"
                        ? "bg-white text-[#1D4ED8] font-extrabold shadow-[0_2px_8px_rgba(37,99,235,0.14)] ring-[1.5px] ring-[#2563EB]/45"
                        : "text-[#475569] font-semibold hover:text-[#0F172A] hover:bg-white/60"
                    }`}
                  >
                    <span className="sm:hidden whitespace-nowrap">기록</span>
                    <span className="hidden sm:inline whitespace-nowrap">{HISTORY_STEP_TAB.label}</span>
                  </button>
                </div>
                {isContentStaleBanner && s.activeStep === "content" && (
                  <div
                    data-testid="step-tab-content-stale"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-950"
                  >
                    <span className="break-keep">
                      ⚠ 지난번에 쓰던 초안이에요. 오늘 소식으로 바꿀까요? (바꾼 뒤 되돌릴 수 있어요)
                    </span>
                    <button
                      type="button"
                      data-testid="step-tab-content-stale-refresh-btn"
                      data-ai-action="true"
                      disabled={s.isAiClustering}
                      onClick={() => void curation.handleAiClusterIssues()}
                      className="inline-flex min-h-[44px] items-center rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 px-3 py-1.5 text-sm font-extrabold text-[#0F172A] disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
                    >
                      {s.isAiClustering ? "바꾸는 중…" : "오늘 소식으로 바꿔 쓰기"}
                    </button>
                  </div>
                )}
              </>
            );
          })()}
        </div>

        <MagazineStatusBanner
          statusBanner={s.statusBanner}
          suppressUrlInput={
            s.statusBanner?.tone !== "error" &&
            s.activeStep === "send" &&
            s.isPublished &&
            Boolean(activeReaderPreviewUrl)
          }
          retryCopyUrl={dispatch.retryCopyUrl}
          onRetryCopyUrl={() => {
            void dispatch.handleRetryCopyUrl();
          }}
          hasPendingLocalDraft={Boolean(s.pendingLocalDraftRestore)}
          onOpenLocalDraftCompare={() => setLocalDraftCompareOpen(true)}
        />

        {s.statusBanner?.tone === "error" &&
          /예시 기사|정적 예시|큐레이션 폴백/.test(s.statusBanner.message) &&
          s.unitIssues.some(
            (it) => inferAssetLicenseKind(it as unknown as Record<string, unknown>) === "curated_static_fallback",
          ) && (
            <div
              data-testid="newsletter-strip-fallback-recovery"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm"
            >
              <span className="font-bold text-amber-950 break-keep">
                기본 예시 기사가 남아 있어 공개가 보류되었습니다. 최신 기사로 바꾸거나 예시 기사를 빼고 작성하신 브리핑으로 바로 공개할 수 있습니다.
              </span>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="newsletter-refresh-live-fallback-btn"
                  disabled={dispatch.sending}
                  onClick={() => {
                    void curation.handleRefreshLiveChannel("all");
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-amber-400 bg-white hover:bg-amber-100 px-3.5 py-2 text-sm font-bold text-amber-950 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  최신 기사로 채우기
                </button>
                <button
                  type="button"
                  data-testid="newsletter-strip-fallback-publish-btn"
                  disabled={dispatch.sending}
                  onClick={() => {
                    const realIssues = s.unitIssues.filter(
                      (it) =>
                        inferAssetLicenseKind(it as unknown as Record<string, unknown>) !==
                        "curated_static_fallback",
                    );
                    s.setUnitIssues(realIssues);
                    s.persistLocalDraft({ unitIssues: realIssues });
                    s.setStatusBanner({
                      tone: "info",
                      message:
                        "기본 예시 기사를 제외했습니다. 다시 [웹에만 공개하기]를 눌러 공개를 마무리해 주세요.",
                    });
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#047857] hover:bg-[#065F46] px-4 py-2 text-sm font-extrabold text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  예시 기사 빼고 계속하기
                </button>
              </div>
            </div>
          )}

        {s.isPublished && activeReaderPreviewUrl && s.activeStep !== "send" && (
          <div
            data-testid="newsletter-inline-live-bar"
            className={`${
              dispatch.originState === "published_clean"
                ? "hidden"
                : "xl:hidden flex"
            } flex-wrap items-center justify-between gap-2 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5`}
          >
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-sm font-bold text-[#1D1D1F]">
                {dispatch.originState === "conflict_or_error"
                  ? "서버 원고와 충돌이 있습니다 · 비교 후 해결해 주세요"
                  : dispatch.originState === "published_dirty"
                    ? "공개본 이후 수정 사항이 있습니다 (기존 공개 링크는 유지됨)"
                    : "공개 독자 화면 링크"}
              </p>
              <p className="truncate font-mono text-sm text-[#515154]">
                {activeReaderPreviewUrl}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {dispatch.originState === "conflict_or_error" ? (
                <button
                  type="button"
                  data-testid="newsletter-inline-conflict-btn"
                  onClick={openConflictCompareModal}
                  className="min-h-[44px] rounded-md bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-sm font-bold text-white cursor-pointer"
                >
                  서버 원고와 내 원고 비교
                </button>
              ) : (
                dispatch.originState === "published_dirty" && (
                  <button
                    type="button"
                    data-testid="newsletter-inline-resync-btn"
                    disabled={dispatch.sending || s.saveState === "saving"}
                    onClick={() => void dispatch.handlePublishWebOnly()}
                    className="min-h-[44px] rounded-md bg-[#1E293B] hover:bg-[#1D1D1F] px-3 py-1.5 text-sm font-bold text-white disabled:opacity-50 cursor-pointer"
                  >
                    수정한 내용 검토 후 공개
                  </button>
                )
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
                onClick={() => void dispatch.handleCopyLink()}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                {dispatch.originState === "published_dirty" ? "기존 공개본 링크 복사" : "복사"}
              </button>
            </div>
          </div>
        )}

        {(trendBridge.pendingApply || (trendAppliedDone && trendBridge.undoSnapshot)) && (
          <TrendIncomingBanner
            payload={(trendBridge.pendingApply ?? trendBridge.undoSnapshot)!}
            appliedDone={trendAppliedDone}
            onApply={handleApplyTrendToNewsletter}
            onDismiss={trendBridge.dismissPending}
            onUndo={trendBeforeIssues ? handleUndoTrendNewsletter : undefined}
          />
        )}

        {!trendsDrawerOpen && lastDrawerInsertLabel && trendBeforeIssues && (
          <div
            data-testid="newsletter-trend-undo-bar"
            className="flex items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-950"
          >
            <span className="font-bold truncate">
              시장동향 반영됨 · {lastDrawerInsertLabel}
            </span>
            <button
              type="button"
              data-testid="newsletter-trend-inline-undo-btn"
              onClick={handleUndoTrendNewsletter}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-emerald-400 bg-white px-3 text-sm font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>되돌리기</span>
            </button>
          </div>
        )}

        {s.activeStep === "title" && (
          <NewsletterTitleStepPanel
            isPublished={s.isPublished}
            publicReaderUrl={activeReaderPreviewUrl}
            issueYear={s.issueYear}
            issueMonth={s.issueMonth}
            cadence={s.cadence}
            issueDateStr={s.issueDateStr}
            yearMonthLabel={s.autoMeta.yearMonthLabel}
            brokerName={s.brokerName}
            headline={s.headline}
            aiAlternativeHeadlines={s.aiAlternativeHeadlines}
            summary={s.summary}
            briefingTitle={s.briefingTitle}
            briefingBody={s.briefingBody}
            marketTemp={s.marketTemp}
            showMarketTempBadge={s.showMarketTempBadge}
            onChangeShowMarketTempBadge={(checked) => {
              s.setShowMarketTempBadge(checked);
              s.persistLocalDraft({ showMarketTempBadge: checked });
            }}
            toneStance={s.toneStance}
            onChangeToneStance={(nextTone) => {
              // V-NL-M1-02: 편집 논조 변경이 독자 노출 marketTemp('적극 매수' 등)를 덮어쓰지 않는다
              s.setToneStance(nextTone);
              s.persistLocalDraft({ toneStance: nextTone });
            }}
            onReclusterWithTone={(nextTone) => {
              s.setToneStance(nextTone);
              s.persistLocalDraft({ toneStance: nextTone });
              void curation.handleAiClusterIssues(
                s.preferredRegions,
                s.preferredChannels,
                nextTone,
              );
            }}
            regionFocus={s.regionFocus}
            onChangeRegionFocus={(nextFocus) => {
              s.setRegionFocus(nextFocus);
              s.persistLocalDraft({ regionFocus: nextFocus });
            }}
            preferredRegions={s.preferredRegions}
            preferredChannels={s.preferredChannels}
            selectedDealTitles={selectedDeals.map((d) => d.title)}
            unitIssueTitles={s.unitIssues.map((u) => u.title)}
            selectedDealSummaries={selectedDeals.map((d) =>
              [
                d.title,
                d.areaSignal || d.address,
                d.priceBand || d.price,
                d.yield !== "-" ? `연 ${d.yield}` : "",
              ]
                .filter(Boolean)
                .join(" · "),
            )}
            unitIssueEvidence={s.unitIssues.map((u) => `${u.title}: ${u.brief}`)}
            selectedIssues={s.unitIssues.slice(0, 5).map((u) => ({
              id: u.id,
              title: u.title,
              brief: u.brief,
              source: u.sources?.[0],
              sentiment: u.sentiment,
            }))}
            monthlyStatsSummary={
              s.cadence === "monthly"
                ? s.monthlyCharts
                    .slice(0, 2)
                    .map((c) => `${c.title} ${c.highlightMetric?.value ?? ""}`.trim())
                    .filter(Boolean)
                    .join(" / ")
                : undefined
            }
            isLowSampleMonthlyTx={
              s.cadence === "monthly" &&
              (curation.txCompletenessStatus === "partial" ||
                curation.txCompletenessStatus === "confirmed_zero")
            }
            audienceRole={audienceRole}
            currentUnitIssues={s.unitIssues}
            isPrefsOpen={s.isPrefsOpen}
            onTogglePrefsOpen={() => s.setIsPrefsOpen((prev) => !prev)}
            canUndoRecluster={s.previousIssuesSnapshot !== null}
            onUndoRecluster={curation.handleUndoReclusterIssues}
            savingPrefs={s.savingPrefs}
            isAiClustering={s.isAiClustering}
            prefsPendingRecluster={curation.prefsPendingRecluster}
            onSavePreferencesOnly={() => void curation.handleSavePreferencesOnly()}
            onBrowseCandidateIssues={() => {
              s.handleSelectStep("content");
              sync.notifyEditorFocus("nl-unit-issue-0");
            }}
            onSavePreferencesAndCluster={() => void curation.handleSavePreferencesAndCluster()}
            onTogglePreferredRegion={curation.handleTogglePreferredRegion}
            onTogglePreferredChannel={curation.handleTogglePreferredChannel}
            onChangeCadence={s.handleChangeCadence}
            onChangeIssueDate={s.handleChangeIssueDate}
            onChangeYearMonth={s.handleChangeYearMonth}
            onChangeHeadline={(val) => {
              s.setHeadline(val);
              s.persistLocalDraft({ headline: val });
            }}
            onChangeMarketTemp={(nextTemp) => {
              const nextShowBadge = nextTemp === null ? false : s.showMarketTempBadge;
              s.setMarketTemp(nextTemp);
              s.setShowMarketTempBadge(nextShowBadge);
              const syncedTone = mapMarketTempToToneStance(nextTemp);
              if (syncedTone) {
                s.setToneStance(syncedTone);
                s.persistLocalDraft({
                  marketTemp: nextTemp,
                  toneStance: syncedTone,
                  showMarketTempBadge: nextShowBadge,
                });
              } else {
                s.persistLocalDraft({
                  marketTemp: nextTemp,
                  showMarketTempBadge: nextShowBadge,
                });
              }
            }}
            onApplyDraft={(next: MagazineDraftSnapshot) => {
              const nextHeadline = formatSingleLineTitle(next.headline, 50);
              const nextBriefing = formatMarketBriefingThreeBullets(next.briefingBody);
              s.setHeadline(nextHeadline);
              s.setAiAlternativeHeadlines(
                Array.isArray(next.alternativeHeadlines) ? next.alternativeHeadlines : [],
              );
              s.setSummary("");
              s.setBriefingTitle("");
              s.setBriefingBody(nextBriefing);
              s.persistLocalDraft({
                headline: nextHeadline,
                summary: "",
                briefingTitle: "",
                briefingBody: nextBriefing,
              });
            }}
            onApplyFullEdition={(next: FullEditionDraftSnapshot) => {
              const nextHeadline = formatSingleLineTitle(next.headline, 50);
              const nextBriefing = formatMarketBriefingThreeBullets(next.briefingBody);
              const nextIssueDate =
                typeof next.resolvedIssueDate === "string" &&
                /^\d{4}-\d{2}-\d{2}$/.test(next.resolvedIssueDate)
                  ? next.resolvedIssueDate
                  : undefined;
              s.setPreviousIssuesSnapshot(s.unitIssues);
              if (nextIssueDate) {
                s.setIssueDateStr(nextIssueDate);
              }
              s.setHeadline(nextHeadline);
              s.setAiAlternativeHeadlines(
                Array.isArray(next.alternativeHeadlines) ? next.alternativeHeadlines : [],
              );
              s.setSummary("");
              s.setBriefingTitle("");
              s.setBriefingBody(nextBriefing);
              s.setUnitIssues(next.unitIssues);
              if (s.cadence === "monthly" && Array.isArray(next.monthlyCharts) && next.monthlyCharts.length > 0) {
                s.setMonthlyCharts(next.monthlyCharts);
              }
              s.persistLocalDraft({
                headline: nextHeadline,
                summary: "",
                briefingTitle: "",
                briefingBody: nextBriefing,
                unitIssues: next.unitIssues,
                ...(nextIssueDate ? { issueDate: nextIssueDate } : {}),
                ...(s.cadence === "monthly" && Array.isArray(next.monthlyCharts) && next.monthlyCharts.length > 0
                  ? { monthlyCharts: next.monthlyCharts }
                  : {}),
              });
            }}
            onNotifyEditorFocus={sync.notifyEditorFocus}
            onNextToContent={() => s.handleSelectStep("content")}
            isStaleDraft={isContentStaleBanner}
            suppressStaleNotice={isContentStaleBanner}
          />
        )}

        {s.activeStep === "content" && (
          <NewsletterContentStepPanel
            cadence={s.cadence}
            toneStance={s.toneStance}
            targetSegment={s.targetSegment}
            yearMonthLabel={s.autoMeta.yearMonthLabel}
            regionFocus={s.regionFocus}
            headline={s.headline}
            summary={s.summary}
            saveState={s.saveState}
            onOpenConflictCompare={openConflictCompareModal}
            onRetrySave={() => {
              if (!s.isPublished && isUuidLike(s.editionId)) {
                void s.autosave.saveNow();
                return;
              }
              void dispatch.handleDraftSaveClick();
            }}
            sections={s.sections}
            isSectionEnabled={isSectionEnabled}
            onToggleSection={curation.handleToggleSection}
            monthlyRegion={s.monthlyRegion} monthlyPairId={s.monthlyPairId}
            monthlyCharts={s.monthlyCharts} monthlyLiveDbAvailable={s.monthlyLiveDbAvailable}
            monthlyStatsError={curation.monthlyStatsError}
            txCompletenessStatus={curation.txCompletenessStatus}
            onChangeMonthlyRegion={curation.handleChangeMonthlyRegion}
            onChangeMonthlyPair={curation.handleChangeMonthlyPair}
            onUpdateMonthlyChartField={curation.handleUpdateMonthlyChartField}
            onResetMonthlyCharts={curation.handleResetMonthlyCharts}
            statTuneOpen={s.statTuneOpen}
            onToggleStatTune={(next) => s.setStatTuneOpen((prev) => (next !== undefined ? next : !prev))}
            briefingBody={s.briefingBody}
            onChangeBriefingBody={(val) => {
              s.setBriefingBody(val); s.setBriefingTitle("");
              s.persistLocalDraft({ summary: "", briefingTitle: "", briefingBody: val });
            }}
            unitIssues={s.unitIssues}
            onChangeUnitIssues={(next) => {
              s.setUnitIssues(next); s.persistLocalDraft({ unitIssues: next });
            }}
            onReconcileSurfaceCounts={() => {
              const res = reconcileEditionSurfaceCount({
                headline: s.headline,
                summary: s.summary,
                briefingBody: s.briefingBody,
                unitIssues: s.unitIssues,
              });
              if (res.changed || res.unitIssues !== s.unitIssues) {
                s.setHeadline(res.headline);
                s.setSummary(res.summary);
                s.setBriefingBody(res.briefingBody);
                s.setUnitIssues(res.unitIssues);
                s.persistLocalDraft({
                  headline: res.headline,
                  summary: res.summary,
                  briefingBody: res.briefingBody,
                  unitIssues: res.unitIssues,
                });
                s.setStatusBanner({
                  tone: "success",
                  message: "제목·요약·브리핑의 수치를 최신 이슈 기준으로 일괄 정정했습니다.",
                });
              }
            }}
            candidateIssues={curation.candidateIssues}
            pendingAiClusterDiff={curation.pendingAiClusterDiff}
            onApplyCandidateIssue={curation.applyCandidateIssueToUnit}
            onDismissAiClusterDiff={curation.dismissAiClusterDiff}
            lastEditedIssueId={s.lastEditedIssueId}
            onRecordEditedIssueId={s.recordEditedIssueId}
            newsPool={s.newsPool} preferredRegions={s.preferredRegions} preferredChannels={s.preferredChannels}
            deals={s.deals}
            dealsLoading={!s.isDealsCatalogLoaded}
            dealsLoadError={
              s.deals.length === 0 &&
              s.statusBanner?.tone === "error" &&
              s.statusBanner.message.includes("매물 목록")
                ? s.statusBanner.message
                : null
            }
            onRetryLoadDeals={() => void s.handleManualSync()}
            selectedDeals={selectedDeals} selectedDealIds={s.selectedDealIds}
            onToggleDeal={curation.handleToggleDeal}
            onRequestReplaceDeal={(dealId) => {
              s.requestDealAddition([dealId], "manual");
            }}
            dealsExpanded={dealsExpanded}
            onChangeDealsExpanded={setDealsExpanded}
            dealComments={s.dealComments}
            onChangeDealComment={curation.handleChangeDealComment}
            isAiClustering={s.isAiClustering}
            onAiClusterIssues={() => void curation.handleAiClusterIssues()}
            onRefreshLiveChannel={curation.handleRefreshLiveChannel}
            canUndoRecluster={s.previousIssuesSnapshot !== null}
            onUndoRecluster={curation.handleUndoReclusterIssues}
            onOpenPreferences={() => { s.setIsPrefsOpen(true); s.handleSelectStep("title"); }}
            onNotifyEditorFocus={sync.notifyEditorFocus}
            onBackToTitle={() => s.handleSelectStep("title")}
            onNextToSend={() => s.handleSelectStep("send")}
            toneAck={toneAck}
            onChangeToneAck={setToneAck}
            activeIssueIndex={s.activeIssueIndex} onChangeActiveIssueIndex={s.handleChangeActiveIssueIndex}
            deskPrompt={s.deskPrompt}
            brokerDeskComment={s.brokerDeskComment}
            onChangeBrokerDeskComment={(next) => {
              s.setBrokerDeskComment(next);
              s.persistLocalDraft({});
            }}
          />
        )}

        {s.activeStep === "send" && (
          <NewsletterSendStepPanel
            editionId={s.editionId}
            originState={dispatch.originState}
            headline={s.headline} briefingBody={s.briefingBody}
            selectedDealCount={s.selectedDealIds.length}
            enabledNewsCount={isSectionEnabled("news_curation") ? s.unitIssues.length : 0}
            briefingEnabled={isSectionEnabled("field_note")} dealsEnabled={isSectionEnabled("featured_deals")}
            newsEnabled={isSectionEnabled("news_curation")} targetSegment={s.targetSegment}
            onChangeTargetSegment={(nextSeg) => {
              const prevRole: "buyer" | "owner" = s.targetSegment === "seller" ? "owner" : "buyer";
              const nextRole: "buyer" | "owner" = nextSeg === "seller" ? "owner" : "buyer";
              s.setTargetSegment(nextSeg);
              s.persistLocalDraft({ targetSegment: nextSeg });
              if (prevRole !== nextRole) {
                void requestV10AssembledEdition({
                  cadence: s.cadence,
                  preferredRegions: s.preferredRegions,
                  preferredChannels: s.preferredChannels,
                  toneStance: s.toneStance,
                  audienceRole: nextRole,
                }).then((res) => {
                  if (res.assembled && Array.isArray(res.unitIssues) && res.unitIssues.length > 0) {
                    s.setUnitIssues(res.unitIssues);
                    if (res.headline) s.setHeadline(res.headline);
                    if (res.briefingBody) s.setBriefingBody(res.briefingBody);
                    if (Array.isArray(res.outlinkHeadlines)) setOutlinkHeadlines(res.outlinkHeadlines);
                    if (res.marketDataStrip) setMarketDataStrip(res.marketDataStrip as unknown as MarketDataStripV12);
                    s.persistLocalDraft({
                      targetSegment: nextSeg,
                      unitIssues: res.unitIssues,
                      ...(res.headline ? { headline: res.headline } : {}),
                      ...(res.briefingBody ? { briefingBody: res.briefingBody } : {}),
                    });
                  }
                });
              }
            }}
            sendMode={
              s.subscriberCount > 0 &&
              (selectedAudienceCount === 0 || eligibleAudienceCount === 0) &&
              !s.userExplicitlyChoseWebOnly
                ? s.sendMode
                : dispatch.sendDecision.effectiveMode
            }
            onChangeSendMode={(nextMode) => {
              s.userSelectedSendModeRef.current = true;
              s.setUserExplicitlyChoseWebOnly(nextMode === "web_only");
              s.setSendMode(nextMode);
              s.persistLocalDraft({ sendMode: nextMode }, { skipUserEdit: true });
            }}
            subscriberCount={s.subscriberCount} highInterestCount={s.highInterestCount}
            segmentCounts={s.segmentCounts} segmentEligibleCounts={s.segmentEligibleCounts}
            selectedAudienceCount={selectedAudienceCount}
            eligibleAudienceCount={eligibleAudienceCount}
            emailBlocked={dispatch.emailBlocked}
            sendDisabled={s.sendDisabled}
            subscribersLoading={s.subscribersLoading}
            subscribersLoadError={s.subscribersLoadError}
            onReloadSubscribers={() => void s.reloadSubscriberEligibility()}
            sendDecision={dispatch.sendDecision}
            sending={dispatch.sending}
            publishFailed={s.saveState === "error"}
            isPublished={s.isPublished}
            isDirty={previewLifecycle === "published_dirty"}
            isPastPublished={Boolean(s.todayStr) && s.isPublished && s.issueDateStr < s.todayStr}
            republishAsToday={s.republishAsToday} onChangeRepublishAsToday={s.setRepublishAsToday}
            publicUrl={activeReaderPreviewUrl} brokerName={s.brokerName} brokerOffice={s.brokerOffice}
            brokerPhone={s.brokerPhone} cadence={s.cadence} distributeOutcome={dispatch.distributeOutcome}
            sendRuntimeStatus={dispatch.sendRuntimeStatus}
            onJumpToStep={(step) => {
              s.handleSelectStep(step);
              if (step === "title" && typeof document !== "undefined") {
                setTimeout(() => {
                  const titleEl = document.querySelector<HTMLInputElement>("#newsletter-headline-input");
                  titleEl?.focus?.();
                }, 0);
              }
            }}
            onNotifyEditorFocus={sync.notifyEditorFocus}
            onBulkSubscribersImported={curation.handleBulkSubscribersImported}
            onKakaoShare={() => void dispatch.handleKakaoShare()} onCopyLink={() => void dispatch.handleCopyLink()}
            onCopyKakaoGreeting={() => void dispatch.handleCopyKakaoGreeting()}
            onCopyGreetingOnly={() => void dispatch.handleCopyGreetingOnly()}
            retryCopyUrl={dispatch.retryCopyUrl}
            onRetryCopyUrl={() => void dispatch.handleRetryCopyUrl()}
            onOpenConflictCompare={openConflictCompareModal}
            onPublishWebOnly={() => void dispatch.handlePublishWebOnly()}
            onBackToContent={() => s.handleSelectStep("content")}
            onSendSelected={(opts) => void dispatch.handleSendSelected(opts)}
          />
        )}

        {s.activeStep === "history" && (
          <NewsletterHistoryStepPanel
            queuedBadgeLabel="⏳ 발송 대기"
            historyReceipts={dispatch.historyReceipts} historyDistributions={dispatch.historyDistributions}
            historyLoading={dispatch.historyLoading} historyError={dispatch.historyError}
            cancellingSchedule={dispatch.cancellingSchedule}
            onRefreshHistory={() => void dispatch.fetchHistoryAnalytics()}
            onCancelSchedule={() => void dispatch.handleCancelSchedule()}
            insightsTab={s.insightsTab} onChangeInsightsTab={s.setInsightsTab}
            brokerSlug={s.brokerSlug} brokerName={s.brokerName} sendDisabled={s.sendDisabled}
            issueDateStr={s.issueDateStr} editionId={s.editionId} editionLabel={s.autoMeta.yearMonthLabel}
            isPublished={s.isPublished} headline={s.headline}
            deals={s.deals.map((d) => ({ id: d.id, title: d.title }))}
            deliveredRecipientIds={dispatch.deliveredRecipientIds}
            meaningfulReplierIds={dispatch.meaningfulReplierIds}
            meaningfulUniqueReplierCount={dispatch.meaningfulUniqueReplierCount}
            meaningfulReplyEventCount={dispatch.meaningfulReplyEventCount}
            receiptsStatus={dispatch.receiptsStatus}
            offlineReplies={dispatch.offlineReplies} onLogOfflineReply={dispatch.logOfflineReply}
            historyScope={dispatch.historyScope}
            onToggleHistoryScope={() => {
              const nextScope = dispatch.historyScope === "edition" ? "all" : "edition";
              dispatch.setHistoryScope(nextScope);
              void dispatch.fetchHistoryAnalytics({ scope: nextScope });
            }}
          />
        )}
      </div>
    </div>
  );

  const previewSlot = (
    <div data-testid="magazine-preview-slot" className="space-y-3 text-slate-900">
      <NewsletterPreviewBody
        previewLifecycle={previewLifecycle}
        activeUnitId={sync.activeUnitId}
        onFocusEditorUnit={sync.focusEditorUnit}
        yearMonthLabel={s.autoMeta.yearMonthLabel}
        issueDate={s.issueDateStr}
        publishedAt={selectedSavedEdition?.publishedAt ?? null}
        scheduledForIso={
          dispatch.distributeOutcome?.scheduledForIso ??
          dispatch.historyDistributions.find((d) => (d.scheduledCount ?? 0) > 0 && d.scheduledForIso)?.scheduledForIso ??
          null
        }
        marketTemp={s.marketTemp}
        showMarketTempBadge={s.showMarketTempBadge}
        headline={s.headline}
        brokerName={s.brokerName}
        brokerRepresentativeName={s.brokerRepresentativeName}
        brokerOffice={s.brokerOffice}
        brokerPhone={s.brokerPhone}
        brokerRegNumber={s.brokerRegNumber}
        brokerOfficeAddress={s.brokerOfficeAddress}
        audienceRole={audienceRole}
        cadence={s.cadence}
        monthlyRegion={s.monthlyRegion}
        monthlyCharts={s.monthlyCharts}
        marketDataStrip={marketDataStrip}
        outlinkHeadlines={outlinkHeadlines}
        monthlyStatsError={curation.monthlyStatsError}
        formattedPreviewBriefing={formattedPreviewBriefing}
        unitIssues={s.unitIssues}
        selectedDeals={selectedDeals}
        dealComments={s.dealComments}
        isSectionEnabled={isSectionEnabled}
        activeStep={s.activeStep}
        briefingBody={s.briefingBody}
        editionEntityId={s.editionId}
        onInlineChangeHeadline={(nextHeadline) => {
          s.setHeadline(nextHeadline);
          s.persistLocalDraft({ headline: nextHeadline });
        }}
        onInlineChangeBriefing={(nextBriefing) => {
          s.setBriefingBody(nextBriefing);
          s.persistLocalDraft({ briefingBody: nextBriefing });
        }}
        onInlineUpdateIssue={(idx, patch) => {
          const nextIssues = latestUnitIssuesRef.current.map((iss, i) =>
            i === idx ? reconcileManualIssueEdit(iss, patch) : iss,
          );
          latestUnitIssuesRef.current = nextIssues;
          s.setUnitIssues(nextIssues);
          s.persistLocalDraft({ unitIssues: nextIssues });
        }}
        selectedDealCount={s.selectedDealIds.length}
        onJumpToStep={(step) => s.handleSelectStep(step)}
      />

      <div
        data-testid="magazine-preview-bottom-bar"
        className={
          previewLifecycle === "published_dirty"
            ? "sticky bottom-0 z-20 -mx-3 bg-[#F5F5F7]/95 backdrop-blur-xs px-3 pt-2 pb-1.5"
            : previewLifecycle === "live_draft"
            ? "sr-only"
            : ""
        }
      >
        <PreviewCausalityBar
          lifecycle={previewLifecycle}
          compactLiveDraft
          onResyncPublished={() => void dispatch.handleServerSave({ saveAsDraft: false })}
          isSyncing={dispatch.sending || s.saveState === "saving"}
          liveUrl={s.isPublished ? activeReaderPreviewUrl : null}
          liveUrlLabel="공개 독자 화면 보기 ↗"
          liveLinkTestId="preview-live-reader-link"
        />
      </div>
    </div>
  );

  const primaryActionSlot = (
    <div className="space-y-2">
      {s.activeStep !== "send" && s.activeStep !== "history" && previewLifecycle !== "pre_generation" && (
        <MagazinePublishChecklist
          headline={s.headline}
          briefingBody={s.briefingBody}
          dealCount={s.selectedDealIds.length}
          newsCount={isSectionEnabled("news_curation") ? s.unitIssues.length : 0}
          briefingEnabled={isSectionEnabled("field_note")}
          dealsEnabled={isSectionEnabled("featured_deals")}
          newsEnabled={isSectionEnabled("news_curation")}
          onJumpToStep={(step) => s.handleSelectStep(step)}
        />
      )}
      <NewsletterPrimaryActionButton
        isPublished={s.isPublished}
        originState={dispatch.originState}
        previewLifecycle={previewLifecycle}
        activeStep={s.activeStep}
        headline={s.headline}
        subscriberCount={s.subscriberCount}
        selectedAudienceCount={selectedAudienceCount}
        emailBlocked={dispatch.emailBlocked}
        sendDecision={dispatch.sendDecision}
        sending={dispatch.sending}
        saveState={s.saveState}
        sendMode={dispatch.sendDecision.effectiveMode}
        onDraftSaveClick={() => void dispatch.handleDraftSaveClick()}
        onSelectSendStep={() => s.handleSelectStep("send")}
        onSendSelected={(opts) => void dispatch.handleSendSelected(opts)}
        onPublishWebOnly={() => void dispatch.handlePublishWebOnly()}
        onCopyLink={() => void dispatch.handleCopyLink()}
        onOpenConflictCompare={openConflictCompareModal}
      />
    </div>
  );

  const mobileEditorPrimaryActionSlot =
    s.activeStep === "title" ? (
      <button
        type="button"
        data-testid="mobile-next-to-content-btn"
        onClick={() => s.handleSelectStep("content")}
        className="w-full inline-flex min-h-[56px] items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-6 py-3 text-base font-extrabold text-white shadow-xs transition cursor-pointer"
      >
        <span>다음: 내용 다듬기 →</span>
      </button>
    ) : s.activeStep === "content" ? (
      <button
        type="button"
        data-testid="mobile-next-to-send-btn"
        onClick={() => s.handleSelectStep("send")}
        className="w-full inline-flex min-h-[56px] items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-6 py-3 text-base font-extrabold text-white shadow-xs transition cursor-pointer"
      >
        <span>다음: 공유 준비 →</span>
      </button>
    ) : (
      primaryActionSlot
    );

  const editorHeaderActions = (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        data-testid="newsletter-open-trends-drawer-btn"
        onClick={() => setTrendsDrawerOpen(true)}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-slate-50 px-3 py-1.5 text-sm font-bold text-[#334155] transition-colors cursor-pointer whitespace-nowrap shrink-0"
      >
        <TrendingUp className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>시장동향</span>
      </button>
      <button
        type="button"
        data-testid="newsletter-draft-save-btn"
        disabled={s.saveState === "saving"}
        onClick={() => void dispatch.handleDraftSaveClick()}
        className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-bold transition disabled:opacity-60 cursor-pointer whitespace-nowrap ${
          s.isPublished && previewLifecycle === "published_dirty"
            ? "border-amber-400 bg-amber-50 text-amber-950 hover:bg-amber-100"
            : s.saveState === "saved"
              ? "border-emerald-300 bg-emerald-50 text-[#047857] hover:bg-emerald-100"
              : "border-[#CBD5E1] bg-white text-[#1D1D1F] hover:bg-[#F8FAFC]"
        }`}
      >
        <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          {s.saveState === "saving"
            ? "저장 중…"
            : s.isPublished
              ? previewLifecycle === "published_dirty"
                ? "다시 올리기"
                : "저장됨 ✓"
              : s.saveState === "saved"
                ? "저장됨 ✓"
                : "지금 저장"}
        </span>
      </button>
      {selectedSavedEdition && (
        <WorkspaceHeaderActionsMenu
          menuTestId="newsletter-header-actions-menu"
          duplicateTestId="newsletter-header-duplicate-btn"
          deleteTestId="newsletter-header-delete-btn"
          itemTitle={editionDisplayTitle(selectedSavedEdition)}
          onDuplicate={(e) => s.handleDuplicateEdition(selectedSavedEdition, e)}
          onDelete={(e) => s.handleRequestDeleteEdition(selectedSavedEdition, e)}
        />
      )}
    </div>
  );

  return (
    <div data-local-draft-mode={s.localStorageMode}>
      <WorkspaceShell
        workspace="magazine"
        listTitle="내 부동산뉴스"
        editorTitle="부동산뉴스 쓰기"
        previewTitle={TERMS.customerPreviewTitle}
        mobileStartOnList={
          !newsletterSearchParams.get("tab") &&
          !newsletterSearchParams.get("editionId") &&
          !newsletterSearchParams.get("new") &&
          (!s.isWorkspaceHydrated || s.editions.length > 0)
        }
        defaultRailCollapsed={newsletterSearchParams.get("tab") !== "list"}
        selectedBuildingId={s.editionId ?? `draft:${s.effectiveSlotSlug}`}
        selectedLabel={`${s.autoMeta.yearMonthLabel} 부동산뉴스`}
        saveState={s.saveState}
        lastSavedAt={s.lastSavedAt}
        hidePassiveSaveStatusPill
        onRetrySave={() => {
          if (s.autosave.status === "conflict") {
            openConflictCompareModal();
            return;
          }
          if (!s.isPublished && isUuidLike(s.editionId)) {
            void s.autosave.saveNow();
            return;
          }
          void dispatch.handleDraftSaveClick();
        }}
        onResolveConflict={() => {
          openConflictCompareModal();
        }}
        onOpenConflictCompare={openConflictCompareModal}
        onManualSync={() => {
          void s.handleManualSync();
        }}
        isSyncing={s.isManualSyncing}
        editorHeaderActions={editorHeaderActions}
        primaryActionSlot={primaryActionSlot}
        mobileEditorPrimaryActionSlot={mobileEditorPrimaryActionSlot}
        listSlot={listSlot}
        editorSlot={editorSlot}
        previewSlot={previewSlot}
      />

      <EditionDeleteModal
        targetEdition={s.pendingDeleteEdition}
        onCancel={() => s.setPendingDeleteEdition(null)}
        onConfirm={() => void s.handleConfirmDeleteEdition()}
      />

      <ContextualMarketTrendsDrawer
        open={trendsDrawerOpen}
        onClose={() => setTrendsDrawerOpen(false)}
        initialRegionKey={
          s.preferredRegions[0]
            ? resolveTrendRegionKeyFromText(s.preferredRegions[0])
            : undefined
        }
        contextHintText={s.preferredRegions[0] ?? s.monthlyRegion ?? s.headline}
        workspace="magazine"
        onInsertFact={handleInsertTrendFromDrawer}
        onUndoLastInsert={trendBeforeIssues ? handleUndoTrendNewsletter : null}
        lastInsertedLabel={lastDrawerInsertLabel}
      />

      {conflictCompareOpen && (
        <div
          data-testid="conflict-compare-modal"
          role="dialog"
          aria-modal="true"
          aria-label="서버 원고와 내 원고 비교"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  서버 원고와 내 원고 비교
                </h2>
                <p className="text-sm font-medium text-slate-600">
                  자동 덮어쓰기를 중단하고 원고를 보호하고 있습니다. 서버본을 선택하거나 차이를 병합해 저장해 주세요.
                </p>
              </div>
              <button
                type="button"
                data-testid="conflict-compare-close-btn"
                onClick={() => setConflictCompareOpen(false)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                닫기
              </button>
            </div>

            {conflictMergeNotice && (
              <div
                role="status"
                data-testid="conflict-compare-notice"
                className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900"
              >
                {conflictMergeNotice}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <p className="text-sm font-extrabold text-slate-700">
                  서버 최신 원고{" "}
                  {s.autosave.conflictInfo?.currentUpdatedAt
                    ? `(${s.autosave.conflictInfo.currentUpdatedAt})`
                    : ""}
                </p>
                <p className="text-sm font-bold text-slate-900">
                  {s.autosave.conflictInfo?.currentEdition?.title || "(서버 제목 정보 없음)"}
                </p>
                <p className="text-sm text-slate-700 whitespace-pre-wrap max-h-40 overflow-y-auto">
                  {String(
                    s.autosave.conflictInfo?.currentEdition?.content?.briefing_body_md ??
                      s.autosave.conflictInfo?.currentEdition?.content?.briefing ??
                      s.autosave.conflictInfo?.currentEdition?.field_note?.comment ??
                      "서버 본문과 비교해 병합할 내용을 오른쪽에서 다듬어 주세요.",
                  )}
                </p>
              </div>

              <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2">
                <p className="text-sm font-extrabold text-blue-900">내 원고 (병합 편집 가능)</p>
                <input
                  type="text"
                  data-testid="conflict-merge-headline-input"
                  aria-label="병합할 표지 제목"
                  value={conflictMergeHeadline}
                  onChange={(e) => setConflictMergeHeadline(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-[#64748B] bg-white px-2.5 py-1.5 text-sm font-bold text-slate-900"
                />
                <textarea
                  data-testid="conflict-merge-briefing-input"
                  aria-label="병합할 브리핑 본문"
                  value={conflictMergeBriefing}
                  onChange={(e) => setConflictMergeBriefing(e.target.value)}
                  rows={5}
                  className="w-full rounded-lg border border-[#64748B] bg-white px-2.5 py-1.5 text-sm text-slate-900"
                />
              </div>
            </div>

            {(() => {
              const rawSrvContent = (s.autosave.conflictInfo?.currentEdition?.content ?? {}) as Record<string, any>;
              const srvIssues: Array<Record<string, any>> = Array.isArray(rawSrvContent.unit_issues)
                ? rawSrvContent.unit_issues
                : Array.isArray(rawSrvContent.unitIssues)
                  ? rawSrvContent.unitIssues
                  : Array.isArray(rawSrvContent.cards)
                    ? rawSrvContent.cards
                    : [];
              const maxLen = Math.max(srvIssues.length, s.unitIssues.length);
              if (maxLen === 0) return null;
              const issueDiffRows = Array.from({ length: maxLen }, (_, idx) => {
                const srv = srvIssues[idx] ?? {};
                const loc = s.unitIssues[idx];
                const srvTitle = String(srv.title ?? srv.headline ?? "").trim();
                const locTitle = String(loc?.title ?? "").trim();
                const srvSub = String(
                  srv.subtitle ??
                    (Array.isArray(srv.v115?.kpiItems)
                      ? srv.v115.kpiItems.map((k: any) => k?.text).filter(Boolean).join(" · ")
                      : ""),
                ).trim();
                const locSub = String(
                  loc?.subtitle ??
                    (Array.isArray(loc?.v115?.kpiItems)
                      ? loc!.v115!.kpiItems.map((k) => k?.text).filter(Boolean).join(" · ")
                      : ""),
                ).trim();
                const srvBody = String(srv.v115?.zoneABody ?? srv.brief ?? srv.body ?? "").trim();
                const locBody = String(loc?.v115?.zoneABody ?? loc?.brief ?? "").trim();
                const hasDiff = srvTitle !== locTitle || srvSub !== locSub || srvBody !== locBody;
                return { idx, srvTitle, locTitle, srvSub, locSub, srvBody, locBody, hasDiff };
              });
              const changedRows = issueDiffRows.filter((r) => r.hasDiff);
              if (changedRows.length === 0) return null;
              return (
                <div
                  data-testid="conflict-issue-diffs"
                  className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5"
                >
                  <p className="text-sm font-extrabold text-slate-800">
                    이슈별 변경 비교 ({changedRows.length}건 차이)
                  </p>
                  {changedRows.map((row) => (
                    <div key={row.idx} className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm border-t border-slate-200 pt-2 first:border-t-0 first:pt-0">
                      <div className="rounded-lg bg-white p-2 border border-slate-200 space-y-1">
                        <p className="font-extrabold text-slate-600">이슈 {String(row.idx + 1).padStart(2, "0")} · 서버본</p>
                        <p className="font-bold text-slate-900">{row.srvTitle || "(없음)"}</p>
                        {row.srvSub && <p className="text-slate-600 font-semibold">{row.srvSub}</p>}
                        {row.srvBody && <p className="text-slate-700 whitespace-pre-wrap">{row.srvBody}</p>}
                      </div>
                      <div className="rounded-lg bg-blue-50/60 p-2 border border-blue-200 space-y-1">
                        <p className="font-extrabold text-blue-800">이슈 {String(row.idx + 1).padStart(2, "0")} · 내 원고</p>
                        <p className="font-bold text-slate-900">{row.locTitle || "(없음)"}</p>
                        {row.locSub && <p className="text-slate-700 font-semibold">{row.locSub}</p>}
                        {row.locBody && <p className="text-slate-800 whitespace-pre-wrap">{row.locBody}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                data-testid="conflict-choose-server-btn"
                onClick={() => {
                  const srv = s.autosave.conflictInfo?.currentEdition;
                  if (srv) {
                    s.chooseServerInConflictCompare(srv);
                  } else {
                    s.autosave.acceptServerState(
                      s.autosave.conflictInfo?.currentUpdatedAt ?? null,
                    );
                    s.setSaveState("saved");
                  }
                  setConflictCompareOpen(false);
                }}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                서버본 선택
              </button>
              <button
                type="button"
                data-testid="conflict-copy-local-btn"
                onClick={() => {
                  const text = [
                    conflictMergeHeadline.trim(),
                    conflictMergeBriefing.trim(),
                    ...s.unitIssues.map((iss, i) => `${i + 1}. ${iss.title}\n${iss.brief}`),
                  ]
                    .filter(Boolean)
                    .join("\n\n");
                  void copyText(text).then((ok) => {
                    setConflictMergeNotice(
                      ok
                        ? "내 수정본을 클립보드에 복사했습니다."
                        : "클립보드 복사가 차단되었습니다. 오른쪽 입력창에서 직접 복사해 주세요.",
                    );
                  });
                }}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                내 수정본 복사
              </button>
              <button
                type="button"
                data-testid="conflict-merge-save-btn"
                disabled={conflictMergeLoading}
                onClick={() => {
                  const comparedUpdatedAt =
                    s.autosave.conflictInfo?.currentEdition?.updated_at ??
                    s.autosave.conflictInfo?.currentUpdatedAt ??
                    null;
                  setConflictMergeLoading(true);
                  setConflictMergeNotice(null);
                  void s
                    .applyMergedConflictAndSave(
                      {
                        headline: conflictMergeHeadline,
                        briefingBody: conflictMergeBriefing,
                        unitIssues: s.unitIssues,
                      },
                      comparedUpdatedAt,
                    )
                    .then((ok) => {
                      setConflictMergeLoading(false);
                      if (ok) {
                        setConflictCompareOpen(false);
                      } else {
                        setConflictMergeNotice(
                          "그사이 서버 원고가 다시 갱신되었거나 저장에 실패했습니다. 최신 서버 원고와 다시 비교해 주세요.",
                        );
                      }
                    });
                }}
                className="min-h-[44px] rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2 text-sm font-extrabold text-white disabled:opacity-50 cursor-pointer"
              >
                {conflictMergeLoading ? "병합 저장 중…" : "차이 병합 후 저장"}
              </button>
            </div>
          </div>
        </div>
      )}

      {localDraftCompareOpen && s.pendingLocalDraftRestore && (
        <div
          data-testid="local-draft-compare-modal"
          role="dialog"
          aria-modal="true"
          aria-label="이 기기에 저장된 수정본 비교"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <h2 className="text-lg font-extrabold text-slate-900">
              이 기기에 저장된 수정본 비교
            </h2>
            <p className="text-sm text-slate-700">
              서버 원고를 먼저 안전하게 불러왔습니다. 이 기기에 남아 있던 미저장 수정본을 적용할지, 서버 원고를 유지할지 선택해 주세요.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
                <p className="font-extrabold text-slate-700">서버 원고 (현재 화면)</p>
                <p className="font-bold text-slate-900">
                  {s.pendingLocalDraftRestore.serverEdition.title || "(제목 없음)"}
                </p>
                <p className="text-slate-700 line-clamp-4 whitespace-pre-wrap">
                  {s.pendingLocalDraftRestore.serverEdition.briefingBody || "(본문 없음)"}
                </p>
              </div>
              <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-1">
                <p className="font-extrabold text-blue-900">이 기기 수정본</p>
                <p className="font-bold text-slate-900">
                  {typeof s.pendingLocalDraftRestore.localDraft.headline === "string" &&
                  s.pendingLocalDraftRestore.localDraft.headline
                    ? s.pendingLocalDraftRestore.localDraft.headline
                    : "(제목 없음)"}
                </p>
                <p className="text-slate-700 line-clamp-4 whitespace-pre-wrap">
                  {typeof s.pendingLocalDraftRestore.localDraft.briefingBody === "string" &&
                  s.pendingLocalDraftRestore.localDraft.briefingBody
                    ? s.pendingLocalDraftRestore.localDraft.briefingBody
                    : "(본문 없음)"}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                data-testid="local-draft-close-btn"
                onClick={() => setLocalDraftCompareOpen(false)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                닫기
              </button>
              <button
                type="button"
                data-testid="local-draft-keep-server-btn"
                onClick={() => {
                  s.keepServerBaselineForLocalDraft();
                  setLocalDraftCompareOpen(false);
                }}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                서버 기준 유지
              </button>
              <button
                type="button"
                data-testid="local-draft-apply-btn"
                onClick={() => {
                  s.applyLocalDraftRestore();
                  setLocalDraftCompareOpen(false);
                }}
                className="min-h-[44px] rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2 text-sm font-extrabold text-white cursor-pointer"
              >
                이 기기 수정본 불러오기
              </button>
            </div>
          </div>
        </div>
      )}

      {dispatch.pendingPublishConfirm && (() => {
        const todayDate = todayKst();
        const isStaleDailyConfirm =
          s.cadence === "daily" &&
          /^\d{4}-\d{2}-\d{2}$/.test(s.issueDateStr) &&
          s.issueDateStr < todayDate;
        return (
          <div
            data-testid="w04-publish-confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-label="웹 공개 확인"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4"
          >
            <div
              data-theme-lock="dark"
              className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0F172A] p-5 shadow-2xl space-y-4 text-white"
            >
              <h2 className="text-lg font-extrabold text-white">
                {isStaleDailyConfirm
                  ? "오늘 날짜가 아닙니다 — 그대로 보내시겠어요?"
                  : dispatch.pendingPublishConfirm.isRepublishDirty
                    ? "수정한 내용을 공개본에 반영할까요?"
                    : "웹에 공개할까요?"}
              </h2>
              <p className="text-sm font-medium text-slate-200 leading-relaxed break-keep">
                {isStaleDailyConfirm
                  ? `현재 일간호 기준일은 ${s.issueDateStr}이며 오늘은 ${todayDate}입니다. 오늘 날짜로 맞춰 공개·공유하거나 기존 날짜 그대로 전달할 수 있습니다.`
                  : "링크를 아는 사람이 볼 수 있습니다. 이메일은 발송되지 않습니다."}
              </p>
              {isStaleDailyConfirm ? (
                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="w04-publish-confirm-today-btn"
                    disabled={dispatch.sending}
                    onClick={() => void dispatch.confirmPendingPublish({ refreshPublishDate: true })}
                    className="inline-flex min-h-[52px] w-full items-center justify-center rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] px-5 py-2.5 text-base font-extrabold text-white disabled:opacity-50 cursor-pointer"
                  >
                    {dispatch.sending ? "처리 중…" : `오늘 날짜(${todayDate})로 맞춰 공유 (권장)`}
                  </button>
                  <button
                    type="button"
                    data-testid="w04-publish-confirm-submit-btn"
                    disabled={dispatch.sending}
                    onClick={() => void dispatch.confirmPendingPublish({ refreshPublishDate: false })}
                    className="inline-flex min-h-[46px] w-full items-center justify-center rounded-lg border border-slate-600 bg-slate-800 hover:bg-slate-700 px-4 py-2 text-sm font-bold text-slate-100 disabled:opacity-50 cursor-pointer"
                  >
                    기존 날짜({s.issueDateStr}) 그대로 공유
                  </button>
                  <button
                    type="button"
                    data-testid="w04-publish-confirm-cancel-btn"
                    onClick={dispatch.cancelPendingPublish}
                    className="min-h-[44px] w-full rounded-lg border border-transparent bg-transparent px-4 py-2 text-sm font-bold text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    취소
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    data-testid="w04-publish-confirm-cancel-btn"
                    onClick={dispatch.cancelPendingPublish}
                    className="min-h-[44px] rounded-lg border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-bold text-slate-100 hover:bg-slate-700 cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    data-testid="w04-publish-confirm-submit-btn"
                    disabled={dispatch.sending}
                    onClick={() => void dispatch.confirmPendingPublish()}
                    className="inline-flex min-h-[56px] items-center justify-center rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] px-5 py-2.5 text-base font-extrabold text-white disabled:opacity-50 cursor-pointer"
                  >
                    {dispatch.sending ? "공개 중…" : "웹에만 공개하기"}
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {s.pendingDealReplacement && (() => {
        const pending = s.pendingDealReplacement;
        const incomingDeal =
          pending.incomingDeals.find((d) => d.id === pending.selectedIncomingId) ??
          pending.incomingDeals[0];
        const needsEviction = pending.snapshotIds.length >= 6;
        const selectedEvictDeal = pending.selectedEvictId
          ? matchCandidateDeal(pending.selectedEvictId, s.deals)
          : null;
        const evictLabel = selectedEvictDeal?.title ?? pending.selectedEvictId ?? "";
        const incomingLabel = incomingDeal?.title ?? "새 매물";

        return (
          <div
            data-testid="newsletter-deal-replace-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="추천 매물 교체 선택"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          >
            <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
              <div className="space-y-1">
                <h2 className="text-lg font-extrabold text-slate-900">
                  {needsEviction
                    ? "추천 매물이 6개 찼어요. 어느 매물을 바꿀까요?"
                    : "남은 자리보다 요청한 매물이 많아요. 반영할 매물을 골라 주세요."}
                </h2>
                <p className="text-sm font-medium text-slate-600">
                  확인하기 전까지 기존 추천 매물과 추천글은 바뀌거나 자동 저장되지 않습니다.
                </p>
              </div>

              {pending.conflictNotice && (
                <div
                  role="alert"
                  data-testid="deal-replace-conflict-alert"
                  className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm font-bold text-amber-950"
                >
                  {pending.conflictNotice}
                </div>
              )}

              {pending.unresolvedIds.length > 0 && (
                <div
                  role="status"
                  data-testid="deal-replace-unresolved-alert"
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-800"
                >
                  확인되지 않은 매물 식별자({pending.unresolvedIds.length}건)는 제외하고 등록된 매물만 표시합니다.
                </div>
              )}

              {pending.incomingDeals.length > 1 ? (
                <div
                  role="radiogroup"
                  aria-label="새로 넣을 매물 선택"
                  className="rounded-xl border border-blue-200 bg-blue-50/60 p-3.5 space-y-2"
                >
                  <p className="text-sm font-extrabold text-blue-950">
                    새로 넣을 매물 선택 ({pending.incomingDeals.length}건 요청됨)
                  </p>
                  <div className="space-y-1.5">
                    {pending.incomingDeals.map((cand) => {
                      const active = incomingDeal?.id === cand.id;
                      return (
                        <button
                          key={cand.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`replace-incoming-option-${cand.id}`}
                          onClick={() => s.selectDealReplacementIncoming(cand.id)}
                          className={`w-full min-h-[44px] rounded-lg border px-3 py-2 text-left text-sm font-bold transition cursor-pointer ${
                            active
                              ? "border-[#1D4ED8] bg-white text-[#1E3A8A]"
                              : "border-slate-200 bg-white/70 text-slate-800 hover:bg-white"
                          }`}
                        >
                          {cand.title} · {cand.address}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                incomingDeal && (
                  <div
                    data-testid="deal-replace-incoming-summary"
                    className="rounded-xl border border-blue-200 bg-blue-50/60 px-3.5 py-3 space-y-0.5"
                  >
                    <p className="text-sm font-bold text-blue-900">새로 넣을 매물</p>
                    <p className="text-base font-extrabold text-slate-900">
                      {incomingDeal.title}
                    </p>
                    <p className="text-sm font-medium text-slate-600">
                      {incomingDeal.address} · 희망가 {incomingDeal.priceBand || incomingDeal.price}
                    </p>
                  </div>
                )
              )}

              {pending.snapshotIds.length > 0 && (
                <div
                  role="radiogroup"
                  aria-label="교체할 기존 추천 매물 선택"
                  className="space-y-2"
                >
                  <p className="text-sm font-bold text-slate-800">
                    {needsEviction
                      ? "현재 담긴 6개 중 뺄 매물 1개를 선택하세요"
                      : "남은 빈자리에 바로 넣거나 기존 매물과 바꿀 수 있습니다"}
                  </p>
                  <div className="space-y-2">
                    {pending.snapshotIds.map((dealId, logicalIdx) => {
                      const matched = matchCandidateDeal(dealId, s.deals);
                      const title = matched?.title ?? dealId;
                      const address = matched?.address ?? "";
                      const hasCustomComment = Boolean(
                        (pending.snapshotComments[dealId] ?? "").trim(),
                      );
                      const isChosen = pending.selectedEvictId === dealId;
                      return (
                        <button
                          key={dealId}
                          type="button"
                          role="radio"
                          aria-checked={isChosen}
                          data-testid={`replace-target-option-${dealId}`}
                          onClick={() => s.selectDealReplacementTarget(dealId)}
                          className={`w-full min-h-[48px] rounded-xl border p-3 text-left transition space-y-1 cursor-pointer ${
                            isChosen
                              ? "border-[#1D4ED8] bg-blue-50/90 text-[#1E3A8A] ring-1 ring-[#1D4ED8]/25"
                              : "border-slate-200 bg-white text-slate-900 hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-extrabold">
                              {logicalIdx + 1}. {title}
                            </span>
                            <span className="text-sm font-bold text-slate-600 shrink-0">
                              {isChosen ? "교체 대상 선택됨" : "선택"}
                            </span>
                          </div>
                          {address && (
                            <p className="text-sm font-medium text-slate-600">{address}</p>
                          )}
                          {hasCustomComment && (
                            <p className="text-sm font-semibold text-amber-900">
                              전용 추천글 있음 · 교체 시 새 매물에 이어지지 않고 삭제됩니다
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  data-testid="cancel-deal-replace-btn"
                  onClick={s.cancelDealReplacement}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {needsEviction ? "기존 6개 유지" : "기존 구성 유지"}
                </button>
                <button
                  type="button"
                  data-testid="confirm-deal-replace-btn"
                  disabled={needsEviction && !pending.selectedEvictId}
                  onClick={() => {
                    s.confirmDealReplacement();
                  }}
                  className="min-h-[44px] rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2 text-sm font-extrabold text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {pending.selectedEvictId
                    ? `${evictLabel} 대신 ${incomingLabel} 넣기`
                    : needsEviction
                      ? "바꿀 매물을 선택해 주세요"
                      : `${incomingLabel} 넣기`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {dispatch.pendingSendConfirm && (
        <div
          data-testid="w04-send-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-label="발송 대상 최종 확인"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <h2 className="text-lg font-extrabold text-slate-900">
              {dispatch.pendingSendConfirm.audienceLabel}{" "}
              {dispatch.pendingSendConfirm.eligibleCount}명에게 이메일{" "}
              {dispatch.pendingSendConfirm.scheduleMorning ? "예약 " : ""}보내기
            </h2>
            {dispatch.pendingSendConfirm.countChangedNotice && (
              <div
                role="alert"
                data-testid="w04-send-count-changed-alert"
                className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900"
              >
                {dispatch.pendingSendConfirm.countChangedNotice}
              </div>
            )}
            <dl
              data-testid="send-confirm-summary-meta"
              className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5 text-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <dt className="font-semibold text-slate-600">발송 매체</dt>
                <dd className="font-bold text-slate-900">
                  {dispatch.pendingSendConfirm.channelLabel}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="font-semibold text-slate-600">수신 대상</dt>
                <dd className="font-bold text-slate-900">
                  {dispatch.pendingSendConfirm.audienceLabel} · 수신 가능{" "}
                  {dispatch.pendingSendConfirm.eligibleCount}명
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="font-semibold text-slate-600">발송 시점</dt>
                <dd className="font-bold text-slate-900">
                  {dispatch.pendingSendConfirm.scheduleLabel}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="font-semibold text-slate-600">발송 원고 판</dt>
                <dd className="font-bold text-slate-900">
                  {dispatch.pendingSendConfirm.revisionDisplayLabel}
                </dd>
              </div>
            </dl>
            <p className="text-sm text-slate-700">
              {dispatch.pendingSendConfirm.requiresPublishFirst
                ? "공개 링크가 생성되며 동시에 선택한 수신 대상에게만 발송됩니다."
                : "선택한 수신 동의 고객에게만 발송됩니다."}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                data-testid="w04-send-confirm-cancel-btn"
                onClick={dispatch.cancelPendingSend}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                data-testid="w04-send-confirm-submit-btn"
                disabled={dispatch.sending}
                onClick={() => void dispatch.confirmPendingSend()}
                className="min-h-[44px] rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2 text-sm font-extrabold text-white disabled:opacity-50 cursor-pointer"
              >
                {dispatch.sending
                  ? "처리 중…"
                  : `${dispatch.pendingSendConfirm.audienceLabel} ${dispatch.pendingSendConfirm.eligibleCount}명에게 ${
                      dispatch.pendingSendConfirm.scheduleMorning ? "예약 발송" : "발송 실행"
                    }`}
              </button>
            </div>
          </div>
        </div>
      )}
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
