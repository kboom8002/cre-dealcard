"use client";

import React, { Suspense, useCallback, useEffect, useMemo } from "react";
import { Copy, Save, Trash2 } from "lucide-react";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { EditorHeaderActionButton } from "@/components/workspace/list/WorkspaceList";
import {
  useEditorPreviewSync,
  PreviewCausalityBar,
  type PreviewLifecycleState,
  type EditorUnitTarget,
} from "@/components/workspace/preview-sync";
import { UndoToastProvider } from "@/components/workspace/UndoConfirmToast";
import type { MagazineDraftSnapshot } from "@/components/broker/studio/MagazineQuickDraftCard";
import { normalizeReadableBriefingText } from "@/lib/magazine/simple-format";
import {
  formatMarketBriefingThreeBullets,
  formatSingleLineTitle,
  normalizeMarketBriefingPlain,
} from "@/domain/magazine/issue-clustering";
import { TERMS } from "@/lib/ux/lexicon";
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
import {
  MagazineStatusBanner,
  NewsletterPreviewBody,
  NewsletterPrimaryActionButton,
} from "./_components/NewsletterPreviewSlot";
import { buildNewsletterEditorSyncUnits } from "./_lib/edition-helpers";
import {
  mergeAddedDealId,
  useNewsletterStudioDraftState,
} from "./_hooks/useNewsletterStudioDraftState";
import { useNewsletterCurationAndCharts } from "./_hooks/useNewsletterCurationAndCharts";
import { useNewsletterPublishAndDispatch } from "./_hooks/useNewsletterPublishAndDispatch";

export {
  getPrimaryTabsForCadence, type EditorPrimaryTabKey, type EditorPrimaryTabDef, type NewsletterStepKey,
} from "./_components/magazine-workspace-types";
export { mergeAddedDealId };

const STEP_TABS: readonly { key: NewsletterStepKey; label: string; shortDesc: string }[] = [
  { key: "title", label: "1. 제목", shortDesc: "연·월 선택 및 표지 제목" },
  { key: "content", label: "2. 내용", shortDesc: "시장 브리핑과 추천 매물" },
  { key: "send", label: "3. 발행·발송", shortDesc: "웹 링크 발행 및 고객 발송" },
  { key: "history", label: "4. 읽은 고객 보기", shortDesc: "발송 내역 · 열람 확인 · 구독자" },
] as const;

function MagazineEditorWorkspace() {
  const s = useNewsletterStudioDraftState();

  const curation = useNewsletterCurationAndCharts({
    cadence: s.cadence, issueYear: s.issueYear, issueMonth: s.issueMonth,
    monthlyRegion: s.monthlyRegion, setMonthlyRegion: s.setMonthlyRegion,
    monthlyPairId: s.monthlyPairId, setMonthlyPairId: s.setMonthlyPairId,
    monthlyCharts: s.monthlyCharts, setMonthlyCharts: s.setMonthlyCharts,
    setMonthlyLiveDbAvailable: s.setMonthlyLiveDbAvailable,
    deals: s.deals, selectedDealIds: s.selectedDealIds, setSelectedDealIds: s.setSelectedDealIds,
    setDealComments: s.setDealComments, setSections: s.setSections,
    preferredRegions: s.preferredRegions, setPreferredRegions: s.setPreferredRegions,
    preferredChannels: s.preferredChannels, setPreferredChannels: s.setPreferredChannels,
    setRegionFocus: s.setRegionFocus, newsPool: s.newsPool, setNewsPool: s.setNewsPool,
    unitIssues: s.unitIssues, setUnitIssues: s.setUnitIssues,
    previousIssuesSnapshot: s.previousIssuesSnapshot, setPreviousIssuesSnapshot: s.setPreviousIssuesSnapshot,
    savingPrefs: s.savingPrefs, setSavingPrefs: s.setSavingPrefs,
    isAiClustering: s.isAiClustering, setIsAiClustering: s.setIsAiClustering,
    toneStance: s.toneStance, setSubscriberCount: s.setSubscriberCount,
    setHighInterestCount: s.setHighInterestCount,
    setSegmentCounts: s.setSegmentCounts, setSegmentEligibleCounts: s.setSegmentEligibleCounts,
    setStatusBanner: s.setStatusBanner, persistLocalDraft: s.persistLocalDraft,
  });

  // 실브라우저 진입 시 최신 수집 뉴스(external_news)를 백그라운드로 1회 적재한다
  useEffect(() => {
    if (typeof navigator !== "undefined" && !/jsdom/i.test(navigator.userAgent || "")) {
      void curation.handleRefreshLiveChannel("all", { backgroundMount: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedDeals = useMemo(
    () => s.deals.filter((d) => s.selectedDealIds.includes(d.id)),
    [s.deals, s.selectedDealIds],
  );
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
    deals: s.deals, selectedDealIds: s.selectedDealIds, dealComments: s.dealComments,
    unitIssues: s.unitIssues, preferredRegions: s.preferredRegions, preferredChannels: s.preferredChannels,
    sections: s.sections, isSectionEnabled, targetSegment: s.targetSegment, sendMode: s.sendMode,
    subscriberCount: s.subscriberCount,
    selectedAudienceCount,
    eligibleAudienceCount,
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
    s.briefingBody.trim().length > 0 || s.selectedDealIds.length > 0;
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
                  aria-label="뉴스레터 작성 4단계"
                  className="grid w-full grid-cols-2 sm:grid-cols-4 gap-1 rounded-lg border border-[#CBD5E1] bg-slate-200/75 p-1"
                >
                  {STEP_TABS.map((tab) => {
                    const selected = s.activeStep === tab.key;
                    const isStaleContentDraft =
                      tab.key === "content" && isContentStaleBanner;
                    const isDone =
                      tab.key === "title"
                        ? s.headline.trim().length > 0
                        : tab.key === "content"
                          ? hasContentDraftGlobal && !isStaleContentDraft
                          : tab.key === "send"
                            ? s.isPublished && s.saveState === "saved"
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
                        onClick={() => s.handleSelectStep(tab.key)}
                        className={`min-h-[44px] rounded-md px-2.5 py-1.5 text-sm font-bold transition-colors flex items-center justify-center gap-1 overflow-hidden cursor-pointer ${
                          selected
                            ? "bg-white text-[#0F172A] shadow-2xs border border-[#CBD5E1]"
                            : "text-[#475569] hover:text-[#0F172A] hover:bg-white/60 border border-transparent"
                        }`}
                      >
                        <span className="truncate">{tab.label}</span>
                        {isStaleContentDraft ? (
                          <span
                            aria-hidden="true"
                            className="inline-block h-2 w-2 rounded-full bg-amber-500 shrink-0"
                          />
                        ) : isDone ? (
                          <span className="text-[#047857] shrink-0" aria-label="완료">
                            ✓<span className="sr-only">완료</span>
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                {isContentStaleBanner && (
                  <div
                    data-testid="step-tab-content-stale"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-950"
                  >
                    <span className="break-keep">
                      ⚠ 이전 날짜 시황 초안이에요 (바꾼 뒤 되돌리기 가능)
                    </span>
                    {s.activeStep !== "content" ? (
                      <button
                        type="button"
                        onClick={() => s.handleSelectStep("content")}
                        className="inline-flex min-h-[44px] items-center rounded-md border border-amber-600 bg-white hover:bg-amber-100 px-3 py-1.5 text-sm font-bold text-amber-950 cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        2단계 내용에서 시황 바꾸기 →
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid="step-tab-content-stale-refresh-btn"
                        disabled={s.isAiClustering}
                        onClick={() => void curation.handleAiClusterIssues()}
                        className="inline-flex min-h-[44px] items-center rounded-md border border-amber-600 bg-white hover:bg-amber-100 px-3 py-1.5 text-sm font-bold text-amber-950 disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        {s.isAiClustering ? "바꾸는 중…" : "이번 주 시황으로 바꾸기"}
                      </button>
                    )}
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
        />

        {s.isPublished && activeReaderPreviewUrl && s.activeStep !== "send" && (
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
                  disabled={dispatch.sending || s.saveState === "saving"}
                  onClick={() => void dispatch.handleServerSave({ saveAsDraft: false })}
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
                onClick={() => void dispatch.handleCopyLink()}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                복사
              </button>
            </div>
          </div>
        )}

        {s.activeStep === "title" && (
          <NewsletterTitleStepPanel
            issueYear={s.issueYear}
            issueMonth={s.issueMonth}
            cadence={s.cadence}
            issueDateStr={s.issueDateStr}
            yearMonthLabel={s.autoMeta.yearMonthLabel}
            brokerName={s.brokerName}
            headline={s.headline}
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
            monthlyStatsSummary={s.monthlyCharts
              .slice(0, 2)
              .map((c) => `${c.title} ${c.highlightMetric?.value ?? ""}`.trim())
              .filter(Boolean)
              .join(" / ")}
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
            onNotifyEditorFocus={sync.notifyEditorFocus}
            onNextToContent={() => s.handleSelectStep("content")}
            isStaleDraft={isContentStaleBanner}
          />
        )}

        {s.activeStep === "content" && (
          <NewsletterContentStepPanel
            cadence={s.cadence}
            toneStance={s.toneStance}
            yearMonthLabel={s.autoMeta.yearMonthLabel}
            regionFocus={s.regionFocus}
            headline={s.headline}
            sections={s.sections}
            isSectionEnabled={isSectionEnabled}
            onToggleSection={curation.handleToggleSection}
            monthlyRegion={s.monthlyRegion} monthlyPairId={s.monthlyPairId}
            monthlyCharts={s.monthlyCharts} monthlyLiveDbAvailable={s.monthlyLiveDbAvailable}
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
            newsPool={s.newsPool} preferredRegions={s.preferredRegions} preferredChannels={s.preferredChannels}
            deals={s.deals} selectedDeals={selectedDeals} selectedDealIds={s.selectedDealIds}
            onToggleDeal={curation.handleToggleDeal} dealComments={s.dealComments}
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
            activeIssueIndex={s.activeIssueIndex} onChangeActiveIssueIndex={s.handleChangeActiveIssueIndex}
          />
        )}

        {s.activeStep === "send" && (
          <NewsletterSendStepPanel
            editionId={s.editionId} headline={s.headline} briefingBody={s.briefingBody}
            selectedDealCount={s.selectedDealIds.length}
            enabledNewsCount={isSectionEnabled("news_curation") ? s.unitIssues.length : 0}
            briefingEnabled={isSectionEnabled("field_note")} dealsEnabled={isSectionEnabled("featured_deals")}
            newsEnabled={isSectionEnabled("news_curation")} targetSegment={s.targetSegment}
            onChangeTargetSegment={(nextSeg) => { s.setTargetSegment(nextSeg); s.persistLocalDraft({ targetSegment: nextSeg }); }}
            sendMode={s.sendMode}
            onChangeSendMode={(nextMode) => { s.setSendMode(nextMode); s.persistLocalDraft({ sendMode: nextMode }); }}
            subscriberCount={s.subscriberCount} highInterestCount={s.highInterestCount}
            segmentCounts={s.segmentCounts} segmentEligibleCounts={s.segmentEligibleCounts}
            selectedAudienceCount={selectedAudienceCount} emailBlocked={dispatch.emailBlocked}
            sending={dispatch.sending} isPublished={s.isPublished}
            isDirty={previewLifecycle === "published_dirty"}
            isPastPublished={Boolean(s.todayStr) && s.isPublished && s.issueDateStr < s.todayStr}
            republishAsToday={s.republishAsToday} onChangeRepublishAsToday={s.setRepublishAsToday}
            publicUrl={activeReaderPreviewUrl} brokerName={s.brokerName} brokerOffice={s.brokerOffice}
            brokerPhone={s.brokerPhone} cadence={s.cadence} distributeOutcome={dispatch.distributeOutcome}
            sendRuntimeStatus={dispatch.sendRuntimeStatus}
            onJumpToStep={(step) => s.handleSelectStep(step)} onNotifyEditorFocus={sync.notifyEditorFocus}
            onBulkSubscribersImported={curation.handleBulkSubscribersImported}
            onKakaoShare={() => void dispatch.handleKakaoShare()} onCopyLink={() => void dispatch.handleCopyLink()}
            onCopyKakaoGreeting={() => void dispatch.handleCopyKakaoGreeting()}
            onPublishWebOnly={(opts) => void dispatch.handlePublishWebOnly(opts)}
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
          onResyncPublished={() => void dispatch.handleServerSave({ saveAsDraft: false })}
          isSyncing={dispatch.sending || s.saveState === "saving"}
          liveUrl={s.isPublished ? activeReaderPreviewUrl : null}
          liveUrlLabel="공개 독자 화면 보기 ↗"
          liveLinkTestId="preview-live-reader-link"
        />
      </div>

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
        brokerOffice={s.brokerOffice}
        brokerPhone={s.brokerPhone}
        cadence={s.cadence}
        monthlyRegion={s.monthlyRegion}
        monthlyCharts={s.monthlyCharts}
        formattedPreviewBriefing={formattedPreviewBriefing}
        unitIssues={s.unitIssues}
        selectedDeals={selectedDeals}
        dealComments={s.dealComments}
        isSectionEnabled={isSectionEnabled}
        activeStep={s.activeStep}
        briefingBody={s.briefingBody}
        selectedDealCount={s.selectedDealIds.length}
        onJumpToStep={(step) => s.handleSelectStep(step)}
      />
    </div>
  );

  const hideMobilePrimaryMirror =
    (s.activeStep === "title" || s.activeStep === "content") &&
    previewLifecycle !== "published_dirty";

  const primaryActionSlot = (
    <div className={hideMobilePrimaryMirror ? "hidden xl:block" : undefined}>
      <NewsletterPrimaryActionButton
        isPublished={s.isPublished}
        previewLifecycle={previewLifecycle}
        activeStep={s.activeStep}
        headline={s.headline}
        subscriberCount={s.subscriberCount}
        selectedAudienceCount={selectedAudienceCount}
        emailBlocked={dispatch.emailBlocked}
        sending={dispatch.sending}
        saveState={s.saveState}
        sendMode={s.sendMode}
        onDraftSaveClick={() => void dispatch.handleDraftSaveClick()}
        onSelectSendStep={() => s.handleSelectStep("send")}
        onSendSelected={(opts) => void dispatch.handleSendSelected(opts)}
        onPublishWebOnly={(opts) => void dispatch.handlePublishWebOnly(opts)}
      />
    </div>
  );

  const editorHeaderActions = (
    <div className="flex flex-wrap items-center gap-1.5">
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
                ? "발행본에 수정 반영"
                : "저장됨 ✓"
              : s.saveState === "saved"
                ? "저장됨 ✓"
                : "지금 저장"}
        </span>
      </button>
      {selectedSavedEdition && (
        <details className="relative group" data-testid="newsletter-header-actions-menu">
          <summary className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] px-2.5 py-1.5 text-sm font-bold text-[#334155] cursor-pointer list-none select-none whitespace-nowrap">
            <span>복제·삭제</span>
            <span aria-hidden="true">▾</span>
          </summary>
          <div className="absolute right-0 top-full z-30 mt-1 flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white p-1.5 shadow-md">
            <EditorHeaderActionButton
              testId="newsletter-header-duplicate-btn"
              label="복제"
              title={`${editionDisplayTitle(selectedSavedEdition)} 복제`}
              icon={<Copy className="h-4 w-4" aria-hidden="true" />}
              onClick={(e) => s.handleDuplicateEdition(selectedSavedEdition, e)}
            />
            <EditorHeaderActionButton
              testId="newsletter-header-delete-btn"
              label="삭제"
              title={`${editionDisplayTitle(selectedSavedEdition)} 삭제`}
              tone="danger"
              icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
              onClick={(e) => s.handleRequestDeleteEdition(selectedSavedEdition, e)}
            />
          </div>
        </details>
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
        defaultRailCollapsed={s.activeStep === "content" || s.activeStep === "send"}
        selectedBuildingId={s.editionId ?? `draft:${s.effectiveSlotSlug}`}
        selectedLabel={`${s.autoMeta.yearMonthLabel} 부동산뉴스`}
        saveState={s.saveState}
        lastSavedAt={s.lastSavedAt}
        onRetrySave={() => {
          if (!s.isPublished && isUuidLike(s.editionId)) {
            void s.autosave.saveNow().then((ok) => {
              if (!ok) void dispatch.handleServerSave({ saveAsDraft: true });
            });
            return;
          }
          void dispatch.handleServerSave({ saveAsDraft: !s.isPublished });
        }}
        onResolveConflict={() => {
          if (!s.isPublished && isUuidLike(s.editionId)) {
            void s.autosave.overwriteNow().then((ok) => {
              if (!ok) void dispatch.handleServerSave({ saveAsDraft: true });
            });
            return;
          }
          void dispatch.handleServerSave({ saveAsDraft: !s.isPublished });
        }}
        onManualSync={() => {
          void s.handleManualSync();
        }}
        isSyncing={s.isManualSyncing}
        editorHeaderActions={editorHeaderActions}
        primaryActionSlot={primaryActionSlot}
        listSlot={listSlot}
        editorSlot={editorSlot}
        previewSlot={previewSlot}
      />

      <EditionDeleteModal
        targetEdition={s.pendingDeleteEdition}
        onCancel={() => s.setPendingDeleteEdition(null)}
        onConfirm={() => void s.handleConfirmDeleteEdition()}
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
