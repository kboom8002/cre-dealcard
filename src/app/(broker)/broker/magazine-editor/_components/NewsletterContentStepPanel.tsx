"use client";

import React from "react";
import { ArrowLeft, ArrowRight, RotateCcw, Sparkles } from "lucide-react";
import { BlockSelectionGrid } from "@/components/magazine-editor/BlockSelectionGrid";
import {
  DealSlotAssigner,
  type AssignableDealItem,
} from "@/components/magazine-editor/DealSlotAssigner";
import { AxiosIssuesEditorPanel } from "@/components/magazine-editor/AxiosIssuesEditorPanel";
import { BrokerDeskChipPrompt } from "@/components/magazine-editor/BrokerDeskChipPrompt";
import { V115StudioToolkitBar } from "@/components/magazine-editor/V115StudioToolkitBar";
import type { MyMoneyImpact } from "@/domain/magazine/v11/my-money-calculator";
import type { DeskPrompt } from "@/domain/magazine/v11/types";
import { AiCommentRecommendButton } from "@/components/broker/studio/AiCommentRecommendButton";
import { VoiceToBriefingButton } from "@/components/broker/studio/VoiceToBriefingButton";
import {
  MONTHLY_REGION_PRESETS,
  type MonthlyRegionKey,
} from "@/domain/magazine/monthly-stats-charts";
import {
  MONTHLY_GRAPHIC_PAIR_PRESETS,
  type MonthlyChartPairId,
} from "@/domain/magazine/monthly-stats-hydration";
import {
  MARKET_BRIEFING_LINE_MAX_CHARS,
  MARKET_BRIEFING_MAX_LINES,
  charLength,
  formatMarketBriefingThreeBullets,
  normalizeMarketBriefingPlain,
} from "@/domain/magazine/issue-clustering";
import type {
  NewsChannelId,
  NewsPoolItem,
  NewsletterToneStance,
  SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import type {
  AxiosUnitIssue,
  MonthlyRegionalChart,
  MonthlySeriesCompletenessStatus,
} from "@/domain/magazine/types";
import {
  resolveToneDecision,
  type ClassifiedMarketSignal,
  type ToneAckSignature,
} from "@/domain/magazine/tone-signal-engine";
import { classifyEventCategory } from "@/domain/magazine/event-taxonomy-c1-c8";
import { findEditionCrossSurfaceDivergences } from "@/lib/magazine/issue-reconcile";
import type { NewsletterCadence } from "@/lib/magazine/newsletter-cadence";
import type { HonestSaveState } from "@/lib/ux/lexicon";
import type { NewsletterTargetSegment } from "@/components/broker/studio/SendListSummaryBar";
import type { PendingAiClusterDiff } from "../_hooks/useNewsletterCurationAndCharts";

export interface NewsletterContentStepPanelProps {
  cadence: NewsletterCadence;
  toneStance?: NewsletterToneStance;
  targetSegment?: NewsletterTargetSegment;
  yearMonthLabel: string;
  regionFocus: string;
  headline: string;
  summary?: string;
  saveState?: HonestSaveState;
  onOpenConflictCompare?: () => void;
  onRetrySave?: () => void;
  sections: { id: string; enabled: boolean }[];
  isSectionEnabled: (id: string) => boolean;
  onToggleSection: (sectionId: string, nextEnabled?: boolean) => void;
  monthlyRegion: MonthlyRegionKey;
  monthlyPairId: MonthlyChartPairId;
  monthlyCharts: MonthlyRegionalChart[];
  monthlyLiveDbAvailable: boolean;
  monthlyStatsError?: string | null;
  txCompletenessStatus?: MonthlySeriesCompletenessStatus | null;
  onChangeMonthlyRegion: (nextRegion: MonthlyRegionKey) => void;
  onChangeMonthlyPair: (nextPair: MonthlyChartPairId) => void;
  onUpdateMonthlyChartField: (
    chartIndex: number,
    patch: { highlightValue?: string; buyerImplication?: string },
  ) => void;
  onResetMonthlyCharts: () => void;
  statTuneOpen?: boolean;
  onToggleStatTune?: (next?: boolean) => void;
  briefingBody: string;
  onChangeBriefingBody: (val: string) => void;
  unitIssues: AxiosUnitIssue[];
  onChangeUnitIssues: (next: AxiosUnitIssue[]) => void;
  onReconcileSurfaceCounts?: () => void;
  candidateIssues?: AxiosUnitIssue[];
  pendingAiClusterDiff?: PendingAiClusterDiff | null;
  onApplyCandidateIssue?: (idx: number, issue: AxiosUnitIssue) => void;
  onDismissAiClusterDiff?: () => void;
  lastEditedIssueId?: string | null;
  onRecordEditedIssueId?: (issueId: string) => void;
  newsPool: NewsPoolItem[];
  preferredRegions: string[];
  preferredChannels: SpecificNewsChannelId[];
  deals: AssignableDealItem[];
  dealsLoading?: boolean;
  dealsLoadError?: string | null;
  onRetryLoadDeals?: () => void;
  selectedDeals: AssignableDealItem[];
  selectedDealIds: string[];
  onToggleDeal: (dealId: string) => void;
  onRequestReplaceDeal?: (dealId: string) => void;
  dealsExpanded?: boolean;
  onChangeDealsExpanded?: (expanded: boolean) => void;
  dealComments: Record<string, string>;
  onChangeDealComment: (dealId: string, comment: string) => void;
  isAiClustering: boolean;
  onAiClusterIssues: () => void;
  onRefreshLiveChannel: (channel: NewsChannelId) => Promise<void>;
  canUndoRecluster: boolean;
  onUndoRecluster: () => void;
  onOpenPreferences: () => void;
  onNotifyEditorFocus: (unitId: string) => void;
  onBackToTitle: () => void;
  onNextToSend: () => void;
  toneAck?: ToneAckSignature | null;
  onChangeToneAck?: (next: ToneAckSignature | null) => void;
  activeIssueIndex?: number;
  onChangeActiveIssueIndex?: (idx: number) => void;
  /** v11.5 스튜디오 중개사의 한마디 3-칩 데스크 (옵셔널) */
  deskPrompt?: DeskPrompt | null;
  brokerDeskComment?: string;
  onChangeBrokerDeskComment?: (next: string, selectedChipIndex?: number) => void;
  /** v11.5 스튜디오 보조 툴킷 (내 돈 환산 · 매수자/건물주 재생성 · UAT 한 줄 피드백) */
  editionId?: string | null;
  marketTemp?: "적극 매수" | "선별 매수" | "관망" | "조정 대기" | "위기 경계" | null;
  myMoneyImpact?: MyMoneyImpact | null;
  onApplyV115GeneratedDraft?: (payload: {
    myMoneyImpact: MyMoneyImpact;
    editionContentPatch: Record<string, unknown>;
    audience: "buyer" | "owner";
    tone: "positive" | "neutral" | "negative";
    marketTemp: "적극 매수" | "선별 매수" | "관망" | "조정 대기" | "위기 경계" | null;
    voicePreset: "calm_advisor" | "field_broker" | "yield_focused";
  }) => void;
}

export function NewsletterContentStepPanel({
  cadence,
  toneStance = "neutral",
  targetSegment = "all",
  yearMonthLabel,
  regionFocus,
  headline,
  summary = "",
  saveState = "idle",
  onOpenConflictCompare,
  onRetrySave,
  sections,
  isSectionEnabled,
  onToggleSection,
  monthlyRegion,
  monthlyPairId,
  monthlyCharts,
  monthlyLiveDbAvailable,
  monthlyStatsError = null,
  txCompletenessStatus = null,
  onChangeMonthlyRegion,
  onChangeMonthlyPair,
  onUpdateMonthlyChartField,
  onResetMonthlyCharts,
  statTuneOpen,
  onToggleStatTune,
  briefingBody,
  onChangeBriefingBody,
  unitIssues,
  onChangeUnitIssues,
  onReconcileSurfaceCounts,
  candidateIssues = [],
  pendingAiClusterDiff = null,
  onApplyCandidateIssue,
  onDismissAiClusterDiff,
  lastEditedIssueId = null,
  onRecordEditedIssueId,
  newsPool,
  preferredRegions,
  preferredChannels,
  deals,
  dealsLoading = false,
  dealsLoadError = null,
  onRetryLoadDeals,
  selectedDeals,
  selectedDealIds,
  onToggleDeal,
  onRequestReplaceDeal,
  dealsExpanded: controlledDealsExpanded,
  onChangeDealsExpanded,
  dealComments,
  onChangeDealComment,
  isAiClustering,
  onAiClusterIssues,
  onRefreshLiveChannel,
  canUndoRecluster,
  onUndoRecluster,
  onOpenPreferences,
  onNotifyEditorFocus,
  onBackToTitle,
  onNextToSend,
  toneAck,
  onChangeToneAck,
  activeIssueIndex = 0,
  onChangeActiveIssueIndex,
  deskPrompt,
  brokerDeskComment = "",
  onChangeBrokerDeskComment,
  editionId,
  marketTemp = null,
  myMoneyImpact,
  onApplyV115GeneratedDraft,
}: NewsletterContentStepPanelProps) {
  const [localStatTuneOpen, setLocalStatTuneOpen] = React.useState<boolean>(() =>
    monthlyCharts.some((c) => c.sourceMode === "broker_custom"),
  );
  const [localDealsExpanded, setLocalDealsExpanded] = React.useState<boolean>(
    () => selectedDealIds.length > 0,
  );
  const dealsExpanded = controlledDealsExpanded ?? localDealsExpanded;
  const setDealsExpanded = React.useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === "function" ? next(dealsExpanded) : next;
      setLocalDealsExpanded(resolved);
      onChangeDealsExpanded?.(resolved);
    },
    [dealsExpanded, onChangeDealsExpanded],
  );
  const [candidateTrayOpen, setCandidateTrayOpen] = React.useState<boolean>(false);

  const crossSurfaceDivergences = React.useMemo(
    () =>
      findEditionCrossSurfaceDivergences({
        headline,
        summary,
        briefingBody,
        unitIssues,
      }),
    [briefingBody, headline, summary, unitIssues],
  );

  const targetReviewIssueIdx = React.useMemo(() => {
    if (unitIssues.length === 0) return 0;
    if (lastEditedIssueId) {
      const matched = unitIssues.findIndex((u) => u.id === lastEditedIssueId);
      if (matched >= 0) return matched;
    }
    return Math.max(0, Math.min(activeIssueIndex, unitIssues.length - 1));
  }, [activeIssueIndex, lastEditedIssueId, unitIssues]);

  const handleManuscriptJump = () => {
    if (unitIssues.length === 0) {
      onNotifyEditorFocus("nl-unit-issue-0");
      if (typeof document !== "undefined") {
        const panel = document.querySelector('[data-testid="axios-issues-editor-panel"]') as HTMLElement | null;
        panel?.scrollIntoView?.({ behavior: "smooth", block: "start" });
        const emptyBtn = document.querySelector('[data-testid="seed-five-issues-empty-btn"]') as HTMLElement | null;
        emptyBtn?.focus?.();
      }
      return;
    }
    onNotifyEditorFocus(`nl-unit-issue-${targetReviewIssueIdx}`);
    onChangeActiveIssueIndex?.(targetReviewIssueIdx);
    if (typeof document !== "undefined") {
      const card = document.querySelector(
        `[data-testid="axios-issue-card-editor-${targetReviewIssueIdx}"]`,
      ) as HTMLElement | null;
      card?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      const titleInput = document.querySelector(
        `#axios-issue-title-${targetReviewIssueIdx}`,
      ) as HTMLInputElement | null;
      titleInput?.focus?.();
    }
  };
  const toneDecision = React.useMemo(() => {
    const signals: ClassifiedMarketSignal[] = unitIssues.map((u, idx) => ({
      id: u.id || `issue-${idx}`,
      indicator:
        classifyEventCategory(`${u.title} ${u.brief}`) === "C5"
          ? "base_rate"
          : classifyEventCategory(`${u.title} ${u.brief}`) === "C2"
            ? "rent"
            : "deals",
      direction:
        u.sentiment === "bullish"
          ? "up"
          : u.sentiment === "bearish"
            ? "down"
            : "mixed",
      temp:
        u.sentiment === "bullish"
          ? "warm"
          : u.sentiment === "bearish"
            ? "cool"
            : "none",
      mustCarry: u.mustCarry,
    }));
    return resolveToneDecision({
      intent: toneStance,
      signals,
      hasFeaturedDeals: selectedDeals.length > 0,
      narrowScopeTitle: regionFocus ? `${regionFocus} 일부 권역 선별 거래 사례` : null,
      ack: toneAck ?? null,
    });
  }, [unitIssues, toneStance, selectedDeals.length, regionFocus, toneAck]);
  const isStatTuneOpen =
    statTuneOpen !== undefined ? statTuneOpen : localStatTuneOpen;
  const handleToggleStatTune = () => {
    const next = !isStatTuneOpen;
    if (onToggleStatTune) onToggleStatTune(next);
    else setLocalStatTuneOpen(next);
  };

  return (
    <div
      id="newsletter-panel-content"
      role="tabpanel"
      aria-labelledby="newsletter-tab-content"
      className="space-y-4"
    >
      {(saveState === "conflict" || saveState === "error") && (
        <section
          data-testid="content-conflict-priority-bar"
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-rose-950 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="text-sm font-extrabold">
            {saveState === "conflict"
              ? "다른 탭이나 기기에서 수정되어 자동 저장이 멈췄습니다. 먼저 비교해 선택해 주세요."
              : "서버 저장에 실패해 임시 저장됨 상태입니다. 연결 확인 후 다시 저장해 주세요."}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {saveState === "conflict" && onOpenConflictCompare && (
              <button
                type="button"
                data-testid="content-conflict-compare-btn"
                onClick={onOpenConflictCompare}
                className="min-h-[44px] rounded-lg bg-rose-700 px-3.5 py-1.5 text-sm font-extrabold text-white hover:bg-rose-800 cursor-pointer"
              >
                서버 원고와 내 원고 비교
              </button>
            )}
            {saveState === "error" && onRetrySave && (
              <button
                type="button"
                data-testid="content-retry-save-btn"
                onClick={onRetrySave}
                className="min-h-[44px] rounded-lg border border-rose-400 bg-white px-3.5 py-1.5 text-sm font-extrabold text-rose-900 hover:bg-rose-100 cursor-pointer"
              >
                서버에 다시 저장
              </button>
            )}
          </div>
        </section>
      )}

      {/* W09: 원고 우선 요약·바로가기 바 (자동 저장/재선택 없이 최근 편집 기사 제목으로 바로 이동) */}
      <section
        data-testid="newsletter-manuscript-jump-bar"
        aria-label="원고 검토 바로가기"
        className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3 flex flex-wrap items-center justify-between gap-2"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm font-extrabold text-[#0F172A] truncate">
            {headline.trim() || `${yearMonthLabel} 원고`}
          </p>
          <p className="text-sm font-medium text-[#475569]">
            {unitIssues.length > 0
              ? `이슈 ${unitIssues.length}건 · 추천 매물 ${selectedDealIds.length}건`
              : "이슈 0건 · 먼저 핵심 기사를 고르세요"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {candidateIssues.length > 0 && (
            <button
              type="button"
              data-testid="toggle-candidate-tray-btn"
              onClick={() => setCandidateTrayOpen((prev) => !prev)}
              className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm font-bold text-[#334155] hover:bg-slate-100 cursor-pointer"
            >
              후보 보관함 ({candidateIssues.length})
            </button>
          )}
          <button
            type="button"
            data-testid="manuscript-jump-issues-btn"
            onClick={handleManuscriptJump}
            className="min-h-[44px] rounded-lg bg-[#1E293B] hover:bg-[#1D1D1F] px-4 py-1.5 text-sm font-extrabold text-white cursor-pointer"
          >
            {unitIssues.length > 0 ? `기사 ${unitIssues.length}건 검토` : "기사 고르기"}
          </button>
        </div>
      </section>

      {crossSurfaceDivergences.length > 0 && (
        <section
          data-testid="edition-cross-surface-divergence-notice"
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="font-bold">
            제목 또는 요약의 수치({crossSurfaceDivergences.map((d) => `${d.surfaceValues.join(", ")} ↔ ${d.issueValues.join(", ")}`).join(" / ")})가 본문 이슈와 다릅니다. 발행 전 같은 시점 숫자로 맞춰 주세요.
          </span>
          {onReconcileSurfaceCounts && (
            <button
              type="button"
              data-testid="reconcile-edition-counts-btn"
              onClick={onReconcileSurfaceCounts}
              className="min-h-[44px] rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-sm font-extrabold text-amber-950 hover:bg-amber-100 cursor-pointer"
            >
              본문 수치로 맞추기
            </button>
          )}
        </section>
      )}

      {pendingAiClusterDiff && (
        <section
          data-testid="ai-cluster-diff-panel"
          aria-label="AI 제안 비교 후 본문에 적용"
          className="rounded-xl border border-blue-300 bg-blue-50/70 p-4 space-y-3 text-slate-900"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-extrabold text-slate-900">
                제안된 이슈와 현재 원고를 비교한 뒤 필요한 항목만 적용하세요
              </p>
              <p className="text-sm font-medium text-slate-700">
                현재 편집 중인 본문은 그대로 유지됩니다.
              </p>
            </div>
            {onDismissAiClusterDiff && (
              <button
                type="button"
                data-testid="dismiss-ai-diff-btn"
                onClick={onDismissAiClusterDiff}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                취소
              </button>
            )}
          </div>
          <div className="space-y-2">
            {pendingAiClusterDiff.issues.map((cand, idx) => {
              const current = unitIssues[idx];
              return (
                <div
                  key={`${cand.id}-${idx}`}
                  data-testid={`ai-diff-item-${idx}`}
                  className="rounded-lg border border-blue-200 bg-white p-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    {current && (
                      <p className="text-sm text-slate-500 line-through truncate">
                        현재: {current.title}
                      </p>
                    )}
                    <p className="text-sm font-bold text-slate-900">
                      제안: {cand.title}
                    </p>
                    <p className="text-sm text-slate-700">{cand.brief}</p>
                  </div>
                  {onApplyCandidateIssue && (
                    <button
                      type="button"
                      data-testid={`apply-ai-candidate-issue-${idx}`}
                      onClick={() => onApplyCandidateIssue(idx, cand)}
                      className="min-h-[44px] rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] px-3.5 py-1.5 text-sm font-extrabold text-white cursor-pointer shrink-0"
                    >
                      본문에 적용
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {candidateTrayOpen && candidateIssues.length > 0 && (
        <section
          data-testid="candidate-issues-tray"
          aria-label="새로고침된 뉴스 후보 보관함"
          className="rounded-xl border border-slate-300 bg-white p-4 space-y-2.5 text-slate-900"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-extrabold">후보 보관함 (본문에 자동 반영되지 않음)</p>
            <button
              type="button"
              onClick={() => setCandidateTrayOpen(false)}
              className="min-h-[36px] rounded border border-slate-300 px-2.5 py-1 text-sm font-bold text-slate-700 cursor-pointer"
            >
              닫기
            </button>
          </div>
          <div className="space-y-2">
            {candidateIssues.slice(0, 5).map((cand, idx) => (
              <div
                key={`tray-${cand.id}-${idx}`}
                className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 truncate">{cand.title}</p>
                  <p className="text-sm text-slate-600 truncate">{cand.brief}</p>
                </div>
                {onApplyCandidateIssue && (
                  <button
                    type="button"
                    data-testid={`apply-tray-candidate-${idx}`}
                    onClick={() => onApplyCandidateIssue(idx, cand)}
                    className="min-h-[40px] rounded-md border border-[#1D4ED8] bg-white px-3 py-1 text-sm font-bold text-[#1D4ED8] hover:bg-blue-50 cursor-pointer shrink-0"
                  >
                    본문에 적용
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <BlockSelectionGrid
        sections={sections}
        onToggleSection={onToggleSection}
        cadence={cadence}
        sectionHasContent={{
          market_data: monthlyCharts.some(
            (c) => !c.isPlaceholder && Array.isArray(c.series) && c.series.length > 0,
          ),
          field_note: briefingBody.trim().length > 0,
          news_curation: unitIssues.length > 0,
          featured_deals: selectedDealIds.length > 0,
        }}
        onJumpToSection={(sectionId) => {
          const testIdMap: Record<string, string> = {
            market_data: "monthly-stats-authoring-card",
            field_note: "market-briefing-editor",
            news_curation: "axios-issues-editor-panel",
            featured_deals: "deal-slot-assigner",
          };
          const unitIdMap: Record<string, string> = {
            market_data: "nl-unit-stats-0",
            field_note: "nl-unit-briefing",
            news_curation: "nl-unit-issue-0",
            featured_deals: "nl-unit-deals",
          };
          if (sectionId === "featured_deals") {
            setDealsExpanded(true);
          }
          if (unitIdMap[sectionId]) onNotifyEditorFocus(unitIdMap[sectionId]);
          const target =
            typeof document !== "undefined"
              ? document.querySelector(`[data-testid="${testIdMap[sectionId] ?? ""}"]`)
              : null;
          if (target && typeof (target as HTMLElement).scrollIntoView === "function") {
            (target as HTMLElement).scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }}
      />

      {!isSectionEnabled("field_note") && (
        <div
          data-testid="briefing-section-disabled-notice"
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm font-bold text-amber-950 flex flex-wrap items-center justify-between gap-3"
        >
          <span>
            현재 &apos;시장 브리핑&apos; 코너가 꺼져 있어 발행본에 표시되지 않습니다.
          </span>
          <button
            type="button"
            data-testid="enable-briefing-section-btn"
            onClick={() => onToggleSection("field_note", true)}
            className="min-h-[44px] rounded-md border border-amber-400 bg-white px-3 py-1.5 text-sm font-bold text-amber-950 hover:bg-amber-100 cursor-pointer"
          >
            코너 켜기
          </button>
        </div>
      )}

      {/* 1. 시장 브리핑 */}
      <section
        data-testid="market-briefing-editor"
        aria-label="시장 브리핑 작성"
        onFocusCapture={() => onNotifyEditorFocus("nl-unit-briefing")}
        className={`rounded-[10px] border border-[#CBD5E1] bg-white overflow-hidden text-[#1D1D1F] ${
          !isSectionEnabled("field_note") ? "opacity-75" : ""
        }`}
      >
        <div className="bg-[#F8FAFC] border-b border-[#E2E8F0] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
            <h3 className="text-base font-bold text-[#1D1D1F]">
              시장 브리핑
            </h3>
          </div>
          <div
            className={
              isSectionEnabled("field_note")
                ? "flex flex-wrap items-center gap-2"
                : "hidden"
            }
          >
            <VoiceToBriefingButton
              cadence={cadence}
              toneStance={toneStance}
              fallbackContext={
                [
                  yearMonthLabel,
                  regionFocus,
                  headline,
                  ...unitIssues.slice(0, 3).map((u) => `${u.title} (${u.brief})`),
                ]
                  .filter(Boolean)
                  .join(" / ") || "이번 호 상업용 빌딩 시장 분위기"
              }
              onApplyBriefing={(clean) => onChangeBriefingBody(clean)}
            />
            <AiCommentRecommendButton
              mode="market_briefing"
              cadence={cadence}
              toneStance={toneStance}
              testId="ai-polish-briefing-btn"
              currentValue={briefingBody}
              fallbackContext={
                [
                  yearMonthLabel,
                  regionFocus,
                  headline,
                  ...unitIssues.slice(0, 3).map((u) => `${u.title} (${u.brief})`),
                ]
                  .filter(Boolean)
                  .join(" / ") || "이번 호 상업용 빌딩 시장 분위기"
              }
              onChangeValue={(next) => {
                const clean = formatMarketBriefingThreeBullets(
                  next,
                  MARKET_BRIEFING_LINE_MAX_CHARS,
                );
                onChangeBriefingBody(clean);
              }}
              label={
                briefingBody.trim().length > 0
                  ? "3줄 요약으로 다듬기"
                  : "AI로 3줄 요약 써 보기"
              }
            />
          </div>
        </div>

        <div className="p-4">
          {(() => {
            const normalizedLines = briefingBody.trim()
              ? normalizeMarketBriefingPlain(briefingBody, 500, 10)
                  .split(/\r?\n/)
                  .map((l) => l.trim())
                  .filter(Boolean)
              : [];
            const lineCount = normalizedLines.length;
            const maxLineChars = normalizedLines.reduce((acc, line) => {
              const contentOnly = line.replace(/^[•·\-*▪▸]+\s*/, "").trim();
              return Math.max(acc, charLength(contentOnly));
            }, 0);
            const isOverBudget =
              lineCount > MARKET_BRIEFING_MAX_LINES ||
              maxLineChars > MARKET_BRIEFING_LINE_MAX_CHARS;

            return (
              <div
                data-testid="market-briefing-editor-body"
                className={
                  isSectionEnabled("field_note")
                    ? "rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] p-3.5 space-y-2"
                    : "hidden"
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="newsletter-briefing-body"
                    className="block text-sm font-bold text-[#334155]"
                  >
                    브리핑 내용 (3줄 요약 · 한 줄 {MARKET_BRIEFING_LINE_MAX_CHARS}자 이내)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span
                      data-testid="briefing-length-counter"
                      className={`rounded px-2 py-0.5 text-sm font-bold tabular-nums ${
                        isOverBudget
                          ? "bg-amber-50 border border-amber-200 text-[#991B1B]"
                          : "bg-white border border-[#CBD5E1] text-[#334155]"
                      }`}
                    >
                      {lineCount === 0
                        ? `0/${MARKET_BRIEFING_MAX_LINES}줄`
                        : `${lineCount}/${MARKET_BRIEFING_MAX_LINES}줄 · 최대 ${maxLineChars}/${MARKET_BRIEFING_LINE_MAX_CHARS}자`}
                    </span>
                    {briefingBody.length > 0 && (
                      <button
                        type="button"
                        data-testid="clear-briefing-btn"
                        aria-label="입력 지우기"
                        title="입력 지우기"
                        onClick={() => onChangeBriefingBody("")}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 text-sm font-bold text-[#334155] hover:bg-[#F1F5F9] hover:text-[#1D1D1F] cursor-pointer"
                      >
                        <span aria-hidden="true">×</span>
                        <span>비우기</span>
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  id="newsletter-briefing-body"
                  rows={4}
                  maxLength={300}
                  data-v4-input="true"
                  value={briefingBody}
                  onChange={(e) => onChangeBriefingBody(e.target.value)}
                  onBlur={() => {
                    const clean = normalizeMarketBriefingPlain(
                      briefingBody,
                      300,
                      MARKET_BRIEFING_MAX_LINES,
                    );
                    if (clean !== briefingBody) {
                      onChangeBriefingBody(clean);
                    }
                  }}
                  placeholder={
                    "예) • 역세권 임대수익형 빌딩 중심 실사용·안정 임대 매수 문의 지속\n예) • 담보대출 금리 안정세 속 우량 세입자 장기계약 건물 선호\n예) • 코너·가시성 우수 매물 우선 검토 및 임대 조건 사전 점검"
                  }
                  className="w-full rounded-md border border-[#64748B] hover:border-[#334155] bg-white p-3.5 text-base font-medium leading-relaxed text-[#1D1D1F] placeholder:text-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 focus:outline-none resize-y"
                />
              </div>
            );
          })()}
        </div>
      </section>

      {deskPrompt && onChangeBrokerDeskComment && (
        <BrokerDeskChipPrompt
          prompt={deskPrompt}
          comment={brokerDeskComment}
          onChangeComment={onChangeBrokerDeskComment}
        />
      )}

      <V115StudioToolkitBar
        editionId={editionId}
        cadence={cadence}
        regionKey={monthlyRegion}
        initialAudience={targetSegment === "seller" ? "owner" : "buyer"}
        initialTone={toneStance}
        initialMarketTemp={marketTemp}
        myMoneyImpact={myMoneyImpact}
        onApplyGeneratedDraft={onApplyV115GeneratedDraft}
      />

      {/* 2. 핵심 시장 이슈 5선 + M4 톤·근거 경고 배너 */}
      {toneDecision.requiresAck && (
        <div
          data-testid="tone-ack-warning"
          role="alert"
          className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-3 text-sm text-amber-950 space-y-2"
        >
          <p className="font-bold">
            {toneDecision.gap === 2
              ? "수집된 시장 신호와 요청 톤이 2단계 어긋납니다. 근거 확인 서명 후 발송할 수 있습니다."
              : "추천 매물이 동봉된 호수에 긍정 톤이 적용되었습니다. 반대 근거 병기 여부를 확인해 주세요."}
          </p>
          {toneDecision.suggestedNarrowTitle && (
            <p className="text-sm font-semibold text-amber-900">
              범위 축소 대안 제목 제안: {toneDecision.suggestedNarrowTitle}
            </p>
          )}
          {onChangeToneAck && (
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 font-bold">
              <input
                type="checkbox"
                data-testid="tone-ack-checkbox"
                checked={Boolean(toneAck?.by)}
                onChange={(e) =>
                  onChangeToneAck(
                    e.target.checked
                      ? { by: "broker-studio", at: new Date().toISOString() }
                      : null,
                  )
                }
                className="h-4 w-4 rounded border-amber-400"
              />
              <span>시장 반대 근거 및 필수 소식 확인 완료 (발행 서명)</span>
            </label>
          )}
        </div>
      )}
      {isSectionEnabled("news_curation") && (
        <div
          onFocusCapture={(e) => {
            const target = e.target as HTMLElement | null;
            const cardEl = target?.closest("[data-testid^='axios-issue-card-editor-']");
            const testId = cardEl?.getAttribute("data-testid") ?? "";
            const idxStr = testId.replace("axios-issue-card-editor-", "");
            if (idxStr !== "") {
              onNotifyEditorFocus(`nl-unit-issue-${idxStr}`);
              const parsedIdx = Number(idxStr);
              if (Number.isInteger(parsedIdx) && parsedIdx >= 0) {
                onChangeActiveIssueIndex?.(parsedIdx);
                const iss = unitIssues[parsedIdx];
                if (iss?.id) onRecordEditedIssueId?.(iss.id);
              }
            }
          }}
        >
          <AxiosIssuesEditorPanel
            unitIssues={unitIssues}
            onChangeUnitIssues={(next) => {
              const changed = next.find(
                (u, i) =>
                  u.title !== unitIssues[i]?.title || u.brief !== unitIssues[i]?.brief,
              );
              if (changed?.id) onRecordEditedIssueId?.(changed.id);
              onChangeUnitIssues(next);
            }}
            newsPool={newsPool}
            cadenceLabel={yearMonthLabel}
            preferredRegions={preferredRegions}
            preferredChannels={preferredChannels}
            dealTitles={selectedDeals.map((d) => `${d.title} ${d.address}`)}
            toneStance={toneStance}
            onAiClusterIssues={onAiClusterIssues}
            isAiClustering={isAiClustering}
            onRefreshLiveChannel={onRefreshLiveChannel}
            canUndoRecluster={canUndoRecluster}
            onUndoRecluster={onUndoRecluster}
            onOpenPreferences={onOpenPreferences}
            activeIssueIndex={activeIssueIndex}
            onChangeActiveIssueIndex={onChangeActiveIssueIndex}
          />
        </div>
      )}

      {/* 3. 추천 매물 고르기 (기본 접힘 · 선택된 매물이 있거나 펼치기 시 확장, 비포함 코너는 자동 재활성화 금지) */}
      <div
        className="space-y-2"
        onFocusCapture={(e) => {
          const target = e.target as HTMLElement | null;
          const itemEl = target?.closest("[data-testid^='deal-slot-item-']");
          const testId = itemEl?.getAttribute("data-testid") ?? "";
          const dealId = testId.replace("deal-slot-item-", "");
          if (dealId) {
            if (isSectionEnabled("featured_deals")) {
              setDealsExpanded(true);
            }
            onNotifyEditorFocus(`nl-unit-deal-${dealId}`);
          } else {
            onNotifyEditorFocus("nl-unit-deals");
          }
        }}
      >
        {!isSectionEnabled("featured_deals") && (
          <div
            data-testid="deals-section-disabled-notice"
            role="status"
            className="rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-700"
          >
            이번 호에서 추천 매물 코너가 꺼져 있습니다. 상단 코너 구성에서 켜기 전에는 독자 화면에 노출되지 않습니다.
          </div>
        )}
        {isSectionEnabled("featured_deals") &&
          targetSegment !== "seller" &&
          selectedDealIds.length === 0 &&
          (() => {
            const pendingBridgeDeals = deals
              .filter((d) => d.isPendingMagazineDeal)
              .slice(0, 2);
            if (pendingBridgeDeals.length === 0) return null;
            return (
              <div
                data-testid="pending-deals-bridge-callout"
                className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3.5 py-3 text-sm text-[#1E1B4B] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
              >
                <div className="space-y-0.5">
                  <p className="font-bold">
                    IM에서 보낸 대기 매물 {pendingBridgeDeals.length}건이 있어요
                  </p>
                  <p className="text-xs font-medium text-[#3730A3]">
                    원클릭으로 이번 호 추천 매물 슬롯에 바로 첨부할 수 있습니다.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {pendingBridgeDeals.map((pd) => (
                    <button
                      key={pd.id}
                      type="button"
                      data-testid={`pending-deal-quick-attach-${pd.id}`}
                      onClick={() => {
                        setDealsExpanded(true);
                        onToggleDeal(pd.id);
                      }}
                      className="inline-flex min-h-[38px] items-center rounded-md border border-indigo-400 bg-white px-3 py-1.5 text-xs font-bold text-[#3730A3] hover:bg-indigo-100 cursor-pointer"
                    >
                      + {pd.title} 첨부
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
        <DealSlotAssigner
          deals={deals}
          isLoading={dealsLoading}
          loadError={dealsLoadError}
          onRetryLoad={onRetryLoadDeals}
          selectedDealIds={selectedDealIds}
          onToggleDeal={onToggleDeal}
          onRequestReplaceDeal={onRequestReplaceDeal}
          dealComments={dealComments}
          onChangeDealComment={onChangeDealComment}
          toneStance={toneStance}
          defaultExpanded={false}
          expanded={isSectionEnabled("featured_deals") ? dealsExpanded : false}
          onToggleExpanded={() => setDealsExpanded((prev) => !prev)}
        />
      </div>

      {/* 4. 월간 상단 주요 통계 그래픽 2선 */}
      {cadence === "monthly" && isSectionEnabled("market_data") && (
        <section
          data-testid="monthly-stats-authoring-card"
          aria-label="월간 상단 주요 통계 그래픽 2선 설정"
          className="rounded-[10px] border border-[#CBD5E1] bg-white overflow-hidden text-[#1D1D1F]"
        >
          <div className="bg-[#F8FAFC] border-b border-[#E2E8F0] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-[#1D1D1F]">
              월간 상단 주요 통계 그래픽 2선
            </h3>
            <span
              data-testid="monthly-stats-completeness-badge"
              className="rounded border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-sm font-bold text-[#334155]"
            >
              {monthlyStatsError || txCompletenessStatus === "missing"
                ? "자료를 불러오지 못했습니다"
                : txCompletenessStatus === "partial"
                  ? "잠정치 · 일부 구간 수집"
                  : txCompletenessStatus === "confirmed_zero"
                    ? `${yearMonthLabel} · 0건 (단위: 건)`
                    : monthlyCharts.some((c) => c.sourceMode === "broker_custom")
                      ? "중개사 직접 입력"
                      : monthlyLiveDbAvailable ||
                          monthlyCharts.some((c) => c.sourceMode === "public_db")
                        ? "공공 DB 실측 집계"
                        : "참고 지표"}
            </span>
          </div>

          {monthlyStatsError && (
            <div
              data-testid="monthly-stats-error-banner"
              role="alert"
              className="mx-4 mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm font-bold text-amber-950"
            >
              {monthlyStatsError}
            </div>
          )}

          <div className="p-4 space-y-3.5">
            <div
              className="rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] p-3.5 space-y-2.5"
              onFocusCapture={() => onNotifyEditorFocus("nl-unit-stats-0")}
            >
              <p className="text-sm font-bold text-[#334155]">
                기준 권역 선택
              </p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="월간 통계 권역 선택">
                {MONTHLY_REGION_PRESETS.map((preset) => {
                  const selected = monthlyRegion === preset.key;
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      data-testid={`monthly-stat-region-${preset.key}`}
                      aria-pressed={selected}
                      onClick={() => onChangeMonthlyRegion(preset.key)}
                      className={`min-h-[44px] rounded-md border px-3 py-1.5 text-sm font-bold transition cursor-pointer ${
                        selected
                          ? "border-[#1E293B] bg-[#1E293B] text-white"
                          : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9]"
                      }`}
                    >
                      {preset.shortLabel}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2 pt-1">
                <p className="text-sm font-bold text-[#334155]">
                  상단 그래픽 2선 조합 선택
                </p>
                <div className="grid grid-cols-1 gap-2" role="group" aria-label="통계 그래픽 2선 조합">
                  {MONTHLY_GRAPHIC_PAIR_PRESETS.map((pairPreset) => {
                    const selected = monthlyPairId === pairPreset.id;
                    return (
                      <button
                        key={pairPreset.id}
                        type="button"
                        data-testid={`monthly-stat-pair-${pairPreset.id}`}
                        aria-pressed={selected}
                        onClick={() => onChangeMonthlyPair(pairPreset.id)}
                        className={`min-h-[48px] w-full rounded-md border p-3 text-left transition whitespace-normal cursor-pointer ${
                          selected
                            ? "border-[#1D4ED8] bg-blue-50/90 text-[#1E3A8A] ring-1 ring-[#1D4ED8]/20"
                            : "border-[#CBD5E1] bg-white text-[#1D1D1F] hover:bg-[#F1F5F9]"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-bold break-keep">{pairPreset.shortLabel}</span>
                          <span className="rounded bg-[#F1F5F9] border border-[#CBD5E1] px-2 py-0.5 text-sm font-semibold text-[#334155]">
                            {pairPreset.badge}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-[#334155]">
                  대표 수치 · 매수자 체크포인트 다듬기 (선택)
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {monthlyCharts.some((c) => c.sourceMode === "broker_custom") && (
                    <button
                      type="button"
                      data-testid="monthly-stat-reset-btn"
                      onClick={onResetMonthlyCharts}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>기준치 복원</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="monthly-stat-tune-toggle"
                    aria-expanded={isStatTuneOpen}
                    onClick={handleToggleStatTune}
                    className="inline-flex min-h-[44px] items-center rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
                  >
                    <span>{isStatTuneOpen ? "직접 다듬기 접기" : "대표 수치·해설 직접 다듬기"}</span>
                  </button>
                </div>
              </div>

              {isStatTuneOpen && (
                <div className="grid grid-cols-1 gap-3">
                  {monthlyCharts.slice(0, 2).map((chart, idx) => (
                    <div
                      key={chart.id || idx}
                      onFocusCapture={() => onNotifyEditorFocus(`nl-unit-stats-${idx}`)}
                      className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-2.5"
                    >
                      <p className="text-sm font-bold text-[#1D1D1F]">
                        그래픽 0{idx + 1} · {chart.title}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="space-y-1">
                          <label
                            htmlFor={`monthly-stat-val-${idx}`}
                            className="block text-sm font-bold text-[#334155]"
                          >
                            대표 수치 강조
                          </label>
                          <input
                            id={`monthly-stat-val-${idx}`}
                            data-testid={`monthly-stat-highlight-input-${idx}`}
                            data-v4-input="true"
                            type="text"
                            value={chart.highlightMetric?.value ?? ""}
                            onChange={(e) =>
                              onUpdateMonthlyChartField(idx, {
                                highlightValue: e.target.value,
                              })
                            }
                            className="w-full min-h-[48px] rounded-md border border-[#64748B] hover:border-[#334155] bg-white px-3.5 py-2 text-base font-bold text-[#1D1D1F] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 focus:outline-none"
                          />
                        </div>
                        <div className="sm:col-span-2 space-y-1">
                          <label
                            htmlFor={`monthly-stat-imp-${idx}`}
                            className="block text-sm font-bold text-[#334155]"
                          >
                            매수자 체크포인트 한 줄 해설
                          </label>
                          <input
                            id={`monthly-stat-imp-${idx}`}
                            data-testid={`monthly-stat-implication-input-${idx}`}
                            data-v4-input="true"
                            type="text"
                            value={chart.buyerImplication ?? ""}
                            onChange={(e) =>
                              onUpdateMonthlyChartField(idx, {
                                buyerImplication: e.target.value,
                              })
                            }
                            className="w-full min-h-[48px] rounded-md border border-[#64748B] hover:border-[#334155] bg-white px-3.5 py-2 text-base font-medium text-[#1D1D1F] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToTitle}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-4 py-2.5 text-base font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          <span>이전: 제목</span>
        </button>
        <button
          type="button"
          data-testid="next-to-send-btn"
          onClick={onNextToSend}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-md bg-[#1E293B] hover:bg-[#1D1D1F] px-5 py-2.5 text-base font-bold text-white transition cursor-pointer"
        >
          <span>다음: 보내기</span>
          <ArrowRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
