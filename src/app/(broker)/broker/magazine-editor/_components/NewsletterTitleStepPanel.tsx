"use client";

import React, { useState } from "react";
import { ArrowRight, Calendar, SlidersHorizontal } from "lucide-react";
import {
  IssueMetadataForm,
  type AutoIssueMetadata,
} from "@/components/magazine-editor/IssueMetadataForm";
import {
  MagazineQuickDraftCard,
  type FullEditionDraftSnapshot,
  type MagazineDraftSnapshot,
} from "@/components/broker/studio/MagazineQuickDraftCard";
import type { AxiosUnitIssue } from "@/domain/magazine/types";
import type {
  NewsletterToneStance,
  SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import { MARKET_TEMP_CONFIG, type MarketTemperature } from "@/domain/magazine/types";
import {
  NEWSLETTER_CADENCE_META,
  deriveCadenceIssueMeta,
  type NewsletterCadence,
} from "@/lib/magazine/newsletter-cadence";
import { measureMobileSubjectFit } from "@/domain/magazine/email-template";
import { BrokerPreferencesSection } from "./BrokerPreferencesSection";

const MARKET_TEMP_LIST: readonly MarketTemperature[] = [
  "적극 매수",
  "선별 매수",
  "관망",
  "조정 대기",
  "위기 경계",
] as const;

export interface NewsletterTitleStepPanelProps {
  issueYear: number;
  issueMonth: number;
  cadence: NewsletterCadence;
  issueDateStr: string;
  yearMonthLabel: string;
  brokerName: string;
  headline: string;
  aiAlternativeHeadlines?: string[];
  summary: string;
  briefingTitle: string;
  briefingBody: string;
  marketTemp: MarketTemperature | null;
  showMarketTempBadge?: boolean;
  onChangeShowMarketTempBadge?: (next: boolean) => void;
  toneStance?: NewsletterToneStance;
  onChangeToneStance?: (next: NewsletterToneStance) => void;
  onReclusterWithTone?: (next: NewsletterToneStance) => void;
  regionFocus: string;
  onChangeRegionFocus: (next: string) => void;
  preferredRegions: string[];
  preferredChannels: SpecificNewsChannelId[];
  selectedDealTitles: string[];
  unitIssueTitles: string[];
  selectedDealSummaries?: string[];
  unitIssueEvidence?: string[];
  selectedIssues?: ReadonlyArray<{
    id?: string;
    title: string;
    brief?: string;
    source?: string;
    sentiment?: string;
  }>;
  monthlyStatsSummary?: string;
  isLowSampleMonthlyTx?: boolean;
  audienceRole?: "buyer" | "owner";
  currentUnitIssues?: readonly AxiosUnitIssue[];
  isPrefsOpen: boolean;
  onTogglePrefsOpen: () => void;
  canUndoRecluster: boolean;
  onUndoRecluster: () => void;
  savingPrefs: boolean;
  isAiClustering: boolean;
  prefsPendingRecluster?: boolean;
  onSavePreferencesOnly?: () => void;
  onBrowseCandidateIssues?: () => void;
  onSavePreferencesAndCluster: () => void;
  onTogglePreferredRegion: (regionLabel: string) => void;
  onTogglePreferredChannel: (channelId: SpecificNewsChannelId) => void;
  onChangeCadence: (next: NewsletterCadence) => void;
  onChangeIssueDate: (nextDate: string) => void;
  onChangeYearMonth: (meta: AutoIssueMetadata) => void;
  onChangeHeadline: (val: string) => void;
  onChangeMarketTemp: (nextTemp: MarketTemperature | null) => void;
  onApplyDraft: (next: MagazineDraftSnapshot) => void;
  onApplyFullEdition?: (next: FullEditionDraftSnapshot) => void;
  onNotifyEditorFocus: (unitId: string) => void;
  onNextToContent: () => void;
  issueSerialNumber?: number;
  isStaleDraft?: boolean;
  suppressStaleNotice?: boolean;
}

export function NewsletterTitleStepPanel({
  issueYear,
  issueMonth,
  cadence,
  issueDateStr,
  yearMonthLabel,
  brokerName,
  headline,
  aiAlternativeHeadlines = [],
  summary,
  briefingTitle,
  briefingBody,
  marketTemp,
  showMarketTempBadge = false,
  onChangeShowMarketTempBadge,
  toneStance = "neutral",
  onChangeToneStance,
  onReclusterWithTone,
  regionFocus,
  onChangeRegionFocus,
  preferredRegions,
  preferredChannels,
  selectedDealTitles,
  unitIssueTitles,
  selectedDealSummaries,
  unitIssueEvidence,
  selectedIssues,
  monthlyStatsSummary,
  isLowSampleMonthlyTx,
  audienceRole,
  currentUnitIssues,
  isPrefsOpen,
  onTogglePrefsOpen,
  canUndoRecluster,
  onUndoRecluster,
  savingPrefs,
  isAiClustering,
  prefsPendingRecluster = false,
  onSavePreferencesOnly,
  onBrowseCandidateIssues,
  onSavePreferencesAndCluster,
  onTogglePreferredRegion,
  onTogglePreferredChannel,
  onChangeCadence,
  onChangeIssueDate,
  onChangeYearMonth,
  onChangeHeadline,
  onChangeMarketTemp,
  onApplyDraft,
  onApplyFullEdition,
  onNotifyEditorFocus,
  onNextToContent,
  issueSerialNumber,
  isStaleDraft = false,
  suppressStaleNotice = false,
}: NewsletterTitleStepPanelProps) {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isSubjectFitOpen, setIsSubjectFitOpen] = useState(false);

  const cadenceMeta = deriveCadenceIssueMeta(cadence, {
    year: issueYear,
    month: issueMonth,
    dateStr: issueDateStr,
  });

  const serialBadge =
    typeof issueSerialNumber === "number" &&
    Number.isFinite(issueSerialNumber) &&
    issueSerialNumber > 0
      ? `[자문 제${Math.floor(issueSerialNumber)}호]`
      : "";
  const coreSubject = headline.trim() || yearMonthLabel;
  const emailSubjectPreview = `(광고) ${coreSubject}${serialBadge ? ` · ${serialBadge}` : ""}`;
  const kakaoSubjectPreview = `(광고) ${brokerName?.trim() || "공인중개사"} · ${coreSubject}`;
  const mobileGauge = measureMobileSubjectFit(emailSubjectPreview, 28);
  const kakaoGauge = measureMobileSubjectFit(kakaoSubjectPreview, 28);

  return (
    <div
      id="newsletter-panel-title"
      role="tabpanel"
      aria-labelledby="newsletter-tab-title"
      className="space-y-4"
    >
      {/* 0. 최상단 1줄 요약 바 + 접이식 주기·날짜·지역 설정 */}
      <div
        data-testid="newsletter-settings-summary-bar"
        className="rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-[#1D1D1F]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            <Calendar className="h-4 w-4 text-[#1D4ED8] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm font-bold text-[#1D1D1F] min-w-0 break-keep">
              <span className="whitespace-nowrap">
                이번 호:{" "}
                <span className="text-[#1D4ED8]">
                  {NEWSLETTER_CADENCE_META[cadence].label}
                </span>{" "}
                ·{" "}
                <span className="text-[#334155]">
                  {cadence === "monthly" ? yearMonthLabel : cadenceMeta.rangeLabel}
                </span>
              </span>
              {preferredRegions.length > 0 && (
                <span className="text-[#515154] font-medium break-keep">
                  · {preferredRegions.slice(0, 2).join(", ")}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            data-testid="newsletter-settings-toggle-btn"
            aria-expanded={isSettingsOpen}
            onClick={() => setIsSettingsOpen((prev) => !prev)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-[#F1F5F9] px-3 py-1.5 text-sm font-bold text-[#334155] transition cursor-pointer shrink-0 whitespace-nowrap"
          >
            <SlidersHorizontal className="h-4 w-4 text-[#475569]" aria-hidden="true" />
            <span>{isSettingsOpen ? "설정 접기 ▴" : "날짜·주기·지역 설정 ▾"}</span>
          </button>
        </div>

        <div
          data-testid="newsletter-settings-drawer"
          className={isSettingsOpen ? "mt-3 pt-3 border-t border-[#E2E8F0] space-y-3" : "hidden"}
        >
          {/* 주기 선택 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#334155]">발행 주기</span>
            <div className="flex flex-wrap gap-1.5">
              {(["weekly", "daily", "monthly"] as const).map((cKey) => {
                const active = cadence === cKey;
                return (
                  <button
                    key={cKey}
                    type="button"
                    data-testid={`newsletter-inline-cadence-${cKey}`}
                    onClick={() => onChangeCadence(cKey)}
                    className={`min-h-[44px] rounded-md border px-3 py-1.5 text-sm font-bold transition cursor-pointer ${
                      active
                        ? "border-[#1D4ED8] bg-blue-50 text-[#1E3A8A]"
                        : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    {NEWSLETTER_CADENCE_META[cKey].label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 날짜 / 연·월 */}
          {cadence === "monthly" ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="newsletter-settings-year"
                  className="block text-sm font-bold text-[#334155] mb-1"
                >
                  발행 연도
                </label>
                <select
                  id="newsletter-settings-year"
                  value={issueYear}
                  onChange={(e) => {
                    const y = Number(e.target.value);
                    const mm = String(issueMonth).padStart(2, "0");
                    onChangeYearMonth({
                      year: y,
                      month: issueMonth,
                      yearMonthLabel: `${y}년 ${issueMonth}월호`,
                      slug: `${y}-${mm}`,
                      issueNumber: Math.max(1, (y - 2024) * 12 + issueMonth),
                    });
                  }}
                  className="w-full min-h-[44px] rounded-md border border-[#64748B] bg-white px-3 py-1.5 text-sm font-bold text-[#1D1D1F]"
                >
                  {[2025, 2026, 2027].map((y) => (
                    <option key={y} value={y}>
                      {y}년
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="newsletter-settings-month"
                  className="block text-sm font-bold text-[#334155] mb-1"
                >
                  발행 월
                </label>
                <select
                  id="newsletter-settings-month"
                  value={issueMonth}
                  onChange={(e) => {
                    const m = Number(e.target.value);
                    const mm = String(m).padStart(2, "0");
                    onChangeYearMonth({
                      year: issueYear,
                      month: m,
                      yearMonthLabel: `${issueYear}년 ${m}월호`,
                      slug: `${issueYear}-${mm}`,
                      issueNumber: Math.max(1, (issueYear - 2024) * 12 + m),
                    });
                  }}
                  className="w-full min-h-[44px] rounded-md border border-[#64748B] bg-white px-3 py-1.5 text-sm font-bold text-[#1D1D1F]"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => (
                    <option key={m} value={m}>
                      {m}월
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div>
              <label
                htmlFor="newsletter-issue-date"
                className="block text-sm font-bold text-[#334155] mb-1"
              >
                {cadence === "weekly"
                  ? "발행 주 선택 (해당 주의 날짜 선택)"
                  : "발행일 선택"}
              </label>
              <input
                id="newsletter-issue-date"
                data-testid="newsletter-issue-date"
                type="date"
                value={issueDateStr}
                onChange={(e) => onChangeIssueDate(e.target.value)}
                className="w-full min-h-[44px] rounded-md border border-[#64748B] bg-white px-3 py-1.5 text-sm font-bold text-[#1D1D1F]"
              />
            </div>
          )}

          {/* 시장 분위기(선택) */}
          <div className="space-y-2 pt-1 border-t border-[#E2E8F0]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-[#334155]">표지 시장 분위기 (선택)</span>
              <label
                htmlFor="newsletter-show-market-temp-badge"
                className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[#334155] cursor-pointer"
              >
                <input
                  id="newsletter-show-market-temp-badge"
                  data-testid="show-market-temp-badge-checkbox"
                  type="checkbox"
                  checked={Boolean(showMarketTempBadge)}
                  onChange={(e) => onChangeShowMarketTempBadge?.(e.target.checked)}
                  className="h-4 w-4 rounded border-[#94A3B8] accent-[#1D4ED8]"
                />
                <span>표지에 배지 넣기</span>
              </label>
            </div>
            <div
              role="group"
              aria-label="이번 달 시장 분위기 선택"
              className="grid grid-cols-2 sm:grid-cols-5 gap-1.5"
            >
              {MARKET_TEMP_LIST.map((temp) => {
                const cfg = MARKET_TEMP_CONFIG[temp];
                const isSelected = marketTemp === temp;
                return (
                  <button
                    key={temp}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onChangeMarketTemp(isSelected ? null : temp)}
                    className={`min-h-[44px] rounded-md border px-2 py-1.5 text-sm font-bold flex items-center justify-center gap-1 cursor-pointer ${
                      isSelected
                        ? "border-[#1D4ED8] bg-blue-50 text-[#1E3A8A]"
                        : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    <span aria-hidden="true">{cfg.emoji}</span>
                    <span>{temp}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 주력 권역 · 관심 뉴스 분야 */}
          <BrokerPreferencesSection
            preferredRegions={preferredRegions}
            preferredChannels={preferredChannels}
            isPrefsOpen={isPrefsOpen}
            onTogglePrefsOpen={onTogglePrefsOpen}
            canUndoRecluster={canUndoRecluster}
            onUndoRecluster={onUndoRecluster}
            savingPrefs={savingPrefs}
            isAiClustering={isAiClustering}
            prefsPendingRecluster={prefsPendingRecluster}
            issueCount={unitIssueTitles.length}
            onSavePreferencesOnly={onSavePreferencesOnly}
            onBrowseCandidateIssues={onBrowseCandidateIssues}
            onSavePreferencesAndCluster={onSavePreferencesAndCluster}
            onTogglePreferredRegion={onTogglePreferredRegion}
            onTogglePreferredChannel={onTogglePreferredChannel}
          />
        </div>
      </div>

      {/* 1. AI 초안 쓰기 — 첫 화면 1순위 주 행동 */}
      <div onFocusCapture={() => onNotifyEditorFocus("nl-unit-ai-draft")}>
        <MagazineQuickDraftCard
          monthLabel={yearMonthLabel}
          cadence={cadence}
          regionFocus={regionFocus}
          onChangeRegionFocus={onChangeRegionFocus}
          toneStance={toneStance}
          onChangeToneStance={onChangeToneStance}
          onReclusterWithTone={onReclusterWithTone}
          isReclustering={isAiClustering}
          preferredRegions={preferredRegions}
          preferredChannels={preferredChannels}
          dealTitles={selectedDealTitles}
          newsTitles={unitIssueTitles}
          dealSummaries={selectedDealSummaries}
          newsEvidence={unitIssueEvidence}
          selectedIssues={selectedIssues}
          monthlyStatsSummary={monthlyStatsSummary}
          issueDate={issueDateStr}
          isLowSampleMonthlyTx={isLowSampleMonthlyTx}
          audienceRole={audienceRole}
          isStaleDraft={isStaleDraft}
          suppressStaleNotice={suppressStaleNotice}
          currentDraft={{
            headline,
            summary,
            briefingTitle,
            briefingBody,
          }}
          currentUnitIssues={currentUnitIssues}
          onApplyDraft={onApplyDraft}
          onApplyFullEdition={onApplyFullEdition}
        />
      </div>

      {/* 2. 표지 제목 다듬기 + AI 대안 제목 제안 (정형 4종 칩 비노출) */}
      <div
        onFocusCapture={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.id === "newsletter-headline-input") {
            onNotifyEditorFocus("nl-unit-cover");
          } else {
            onNotifyEditorFocus("nl-unit-issue-meta");
          }
        }}
      >
        <IssueMetadataForm
          year={issueYear}
          month={issueMonth}
          cadence={cadence}
          onChangeCadence={onChangeCadence}
          issueDate={issueDateStr}
          onChangeIssueDate={onChangeIssueDate}
          brokerName={brokerName}
          onChangeYearMonth={onChangeYearMonth}
          headline={headline}
          onChangeHeadline={onChangeHeadline}
          marketTemp={marketTemp}
          onChangeMarketTemp={onChangeMarketTemp}
          showMarketTempBadge={showMarketTempBadge}
          onChangeShowMarketTempBadge={onChangeShowMarketTempBadge}
          toneStance={toneStance}
          selectedIssues={selectedIssues}
          regionFocus={regionFocus}
          hideStaticPresets
          hideScheduleCard
          hideMoodCard
          aiAlternativeHeadlines={aiAlternativeHeadlines}
        />
        {headline.trim().length > 0 && (() => {
          const hasSubjectFitWarning = !mobileGauge.fitsFirstLine || !kakaoGauge.fitsFirstLine;
          const showSubjectFitDetails = isSubjectFitOpen || hasSubjectFitWarning;
          const maxLen = Math.max(mobileGauge.length, kakaoGauge.length);
          const overBy = Math.max(1, maxLen - 28);
          return (
            <div
              data-testid="mobile-subject-fit-gauge"
              className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm space-y-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {serialBadge && (
                    <span className="shrink-0 rounded-md bg-slate-800 px-2 py-0.5 text-sm font-extrabold text-amber-300">
                      {serialBadge.trim()}
                    </span>
                  )}
                  <span className="font-semibold text-slate-700">이메일·알림톡 첫 줄</span>
                  <span
                    className={`font-bold ${
                      hasSubjectFitWarning ? "text-[#B45309]" : "text-[#047857]"
                    }`}
                  >
                    {hasSubjectFitWarning ? `${overBy}자만 줄이면 휴대폰에 한 줄로 보여요` : `휴대폰에 한 줄로 잘 보여요 (${maxLen}/28자)`}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="toggle-subject-fit-btn"
                  aria-expanded={showSubjectFitDetails}
                  onClick={() => setIsSubjectFitOpen((prev) => !prev)}
                  className="min-h-[44px] rounded-md px-2.5 py-1.5 text-sm font-bold text-[#334155] hover:bg-slate-200/70 cursor-pointer shrink-0"
                >
                  {showSubjectFitDetails ? "접기 ▴" : "미리보기 ▾"}
                </button>
              </div>
              <div
                className={
                  showSubjectFitDetails
                    ? "space-y-2 border-t border-slate-200/80 pt-2"
                    : "hidden"
                }
              >
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <span className="min-w-0 break-words font-semibold text-slate-700">
                    이메일 첫 줄(28자): <span className="text-slate-900">{mobileGauge.previewText}</span>
                  </span>
                  <span
                    className={`shrink-0 text-sm font-bold ${
                      mobileGauge.fitsFirstLine ? "text-[#047857]" : "text-[#B45309]"
                    }`}
                  >
                    {mobileGauge.fitsFirstLine
                      ? `적정 (${mobileGauge.length}/28자)`
                      : `주의 · 줄바꿈 (${mobileGauge.length}/28자)`}
                  </span>
                </div>
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between border-t border-slate-200/80 pt-2">
                  <span className="min-w-0 break-words font-semibold text-slate-700">
                    알림톡 첫 줄(28자): <span className="text-slate-900">{kakaoGauge.previewText}</span>
                  </span>
                  <span
                    className={`shrink-0 text-sm font-bold ${
                      kakaoGauge.fitsFirstLine ? "text-[#047857]" : "text-[#B45309]"
                    }`}
                  >
                    {kakaoGauge.fitsFirstLine
                      ? `적정 (${kakaoGauge.length}/28자)`
                      : `주의 · 줄바꿈 (${kakaoGauge.length}/28자)`}
                  </span>
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          data-testid="next-to-content-btn"
          onClick={onNextToContent}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] px-5 py-2.5 text-base font-bold text-white transition cursor-pointer"
        >
          <span>다음: 내용 다듬기</span>
          <ArrowRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
