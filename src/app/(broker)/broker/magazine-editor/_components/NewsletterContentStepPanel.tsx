"use client";

import React from "react";
import { ArrowLeft, ArrowRight, RotateCcw, Sparkles } from "lucide-react";
import { BlockSelectionGrid } from "@/components/magazine-editor/BlockSelectionGrid";
import {
  DealSlotAssigner,
  type AssignableDealItem,
} from "@/components/magazine-editor/DealSlotAssigner";
import { AxiosIssuesEditorPanel } from "@/components/magazine-editor/AxiosIssuesEditorPanel";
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
} from "@/domain/magazine/types";
import {
  resolveToneDecision,
  type ClassifiedMarketSignal,
  type ToneAckSignature,
} from "@/domain/magazine/tone-signal-engine";
import { classifyEventCategory } from "@/domain/magazine/event-taxonomy-c1-c8";
import type { NewsletterCadence } from "@/lib/magazine/newsletter-cadence";

export interface NewsletterContentStepPanelProps {
  cadence: NewsletterCadence;
  toneStance?: NewsletterToneStance;
  yearMonthLabel: string;
  regionFocus: string;
  headline: string;
  sections: { id: string; enabled: boolean }[];
  isSectionEnabled: (id: string) => boolean;
  onToggleSection: (sectionId: string, nextEnabled?: boolean) => void;
  monthlyRegion: MonthlyRegionKey;
  monthlyPairId: MonthlyChartPairId;
  monthlyCharts: MonthlyRegionalChart[];
  monthlyLiveDbAvailable: boolean;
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
  newsPool: NewsPoolItem[];
  preferredRegions: string[];
  preferredChannels: SpecificNewsChannelId[];
  deals: AssignableDealItem[];
  selectedDeals: AssignableDealItem[];
  selectedDealIds: string[];
  onToggleDeal: (dealId: string) => void;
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
}

export function NewsletterContentStepPanel({
  cadence,
  toneStance = "neutral",
  yearMonthLabel,
  regionFocus,
  headline,
  sections,
  isSectionEnabled,
  onToggleSection,
  monthlyRegion,
  monthlyPairId,
  monthlyCharts,
  monthlyLiveDbAvailable,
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
  newsPool,
  preferredRegions,
  preferredChannels,
  deals,
  selectedDeals,
  selectedDealIds,
  onToggleDeal,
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
}: NewsletterContentStepPanelProps) {
  const [localStatTuneOpen, setLocalStatTuneOpen] = React.useState<boolean>(() =>
    monthlyCharts.some((c) => c.sourceMode === "broker_custom"),
  );
  const [dealsExpanded, setDealsExpanded] = React.useState<boolean>(
    () => selectedDealIds.length > 0,
  );
  React.useEffect(() => {
    if (selectedDealIds.length > 0) {
      setDealsExpanded(true);
    }
  }, [selectedDealIds.length]);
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
                        ? `0/${MARKET_BRIEFING_MAX_LINES}줄 · 비어 있음 (회색 글은 예시)`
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
                  className="w-full rounded-md border border-[#94A3B8] bg-white p-3.5 text-base font-medium leading-relaxed text-[#1D1D1F] placeholder:text-slate-400 focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 focus:outline-none resize-y"
                />
              </div>
            );
          })()}
        </div>
      </section>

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
              }
            }
          }}
        >
          <AxiosIssuesEditorPanel
            unitIssues={unitIssues}
            onChangeUnitIssues={onChangeUnitIssues}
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

      {/* 3. 추천 매물 고르기 (기본 접힘 · 선택된 매물이 있거나 펼치기 시 확장) */}
      <div
        onFocusCapture={(e) => {
          const target = e.target as HTMLElement | null;
          const itemEl = target?.closest("[data-testid^='deal-slot-item-']");
          const testId = itemEl?.getAttribute("data-testid") ?? "";
          const dealId = testId.replace("deal-slot-item-", "");
          if (dealId) {
            setDealsExpanded(true);
            onNotifyEditorFocus(`nl-unit-deal-${dealId}`);
          } else {
            onNotifyEditorFocus("nl-unit-deals");
          }
        }}
      >
        <DealSlotAssigner
          deals={deals}
          selectedDealIds={selectedDealIds}
          onToggleDeal={onToggleDeal}
          dealComments={dealComments}
          onChangeDealComment={onChangeDealComment}
          toneStance={toneStance}
          defaultExpanded={false}
          expanded={dealsExpanded}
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
            <span className="rounded border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-sm font-bold text-[#334155]">
              {monthlyCharts.some((c) => c.sourceMode === "broker_custom")
                ? "중개사 직접 입력"
                : monthlyLiveDbAvailable ||
                    monthlyCharts.some((c) => c.sourceMode === "public_db")
                  ? "공공 DB 실측 집계"
                  : "시장 기준 참고치"}
            </span>
          </div>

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
                            className="w-full min-h-[48px] rounded-md border border-[#94A3B8] bg-white px-3.5 py-2 text-base font-bold text-[#1D1D1F] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 focus:outline-none"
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
                            className="w-full min-h-[48px] rounded-md border border-[#94A3B8] bg-white px-3.5 py-2 text-base font-medium text-[#1D1D1F] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 focus:outline-none"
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
          <span>이전: 1. 제목</span>
        </button>
        <button
          type="button"
          data-testid="next-to-send-btn"
          onClick={onNextToSend}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-md bg-[#1E293B] hover:bg-[#1D1D1F] px-5 py-2.5 text-base font-bold text-white transition cursor-pointer"
        >
          <span>다음 단계 (3단계 발행·발송)</span>
          <ArrowRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
