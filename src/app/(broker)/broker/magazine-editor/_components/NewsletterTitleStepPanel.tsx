"use client";

import React from "react";
import { ArrowRight } from "lucide-react";
import {
  IssueMetadataForm,
  type AutoIssueMetadata,
} from "@/components/magazine-editor/IssueMetadataForm";
import {
  MagazineQuickDraftCard,
  type MagazineDraftSnapshot,
} from "@/components/broker/studio/MagazineQuickDraftCard";
import type {
  NewsletterToneStance,
  SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import type { MarketTemperature } from "@/domain/magazine/types";
import type { NewsletterCadence } from "@/lib/magazine/newsletter-cadence";
import { measureMobileSubjectFit } from "@/domain/magazine/email-template";
import { BrokerPreferencesSection } from "./BrokerPreferencesSection";

export interface NewsletterTitleStepPanelProps {
  issueYear: number;
  issueMonth: number;
  cadence: NewsletterCadence;
  issueDateStr: string;
  yearMonthLabel: string;
  brokerName: string;
  headline: string;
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
  monthlyStatsSummary?: string;
  isPrefsOpen: boolean;
  onTogglePrefsOpen: () => void;
  canUndoRecluster: boolean;
  onUndoRecluster: () => void;
  savingPrefs: boolean;
  isAiClustering: boolean;
  onSavePreferencesAndCluster: () => void;
  onTogglePreferredRegion: (regionLabel: string) => void;
  onTogglePreferredChannel: (channelId: SpecificNewsChannelId) => void;
  onChangeCadence: (next: NewsletterCadence) => void;
  onChangeIssueDate: (nextDate: string) => void;
  onChangeYearMonth: (meta: AutoIssueMetadata) => void;
  onChangeHeadline: (val: string) => void;
  onChangeMarketTemp: (nextTemp: MarketTemperature | null) => void;
  onApplyDraft: (next: MagazineDraftSnapshot) => void;
  onNotifyEditorFocus: (unitId: string) => void;
  onNextToContent: () => void;
  issueSerialNumber?: number;
}

export function NewsletterTitleStepPanel({
  issueYear,
  issueMonth,
  cadence,
  issueDateStr,
  yearMonthLabel,
  brokerName,
  headline,
  summary,
  briefingTitle,
  briefingBody,
  marketTemp,
  showMarketTempBadge = false,
  onChangeShowMarketTempBadge,
  toneStance = "positive",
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
  monthlyStatsSummary,
  isPrefsOpen,
  onTogglePrefsOpen,
  canUndoRecluster,
  onUndoRecluster,
  savingPrefs,
  isAiClustering,
  onSavePreferencesAndCluster,
  onTogglePreferredRegion,
  onTogglePreferredChannel,
  onChangeCadence,
  onChangeIssueDate,
  onChangeYearMonth,
  onChangeHeadline,
  onChangeMarketTemp,
  onApplyDraft,
  onNotifyEditorFocus,
  onNextToContent,
  issueSerialNumber,
}: NewsletterTitleStepPanelProps) {
  const serialBadge =
    typeof issueSerialNumber === "number" &&
    Number.isFinite(issueSerialNumber) &&
    issueSerialNumber > 0
      ? `[자문 제${Math.floor(issueSerialNumber)}호]`
      : "";
  const coreSubject = headline.trim() || yearMonthLabel;
  const normalizedBrokerLabel = (() => {
    const clean = (brokerName || "").trim();
    return !clean || clean === "중개사" ? "담당 공인중개사" : clean;
  })();
  const tailMeta = [serialBadge, normalizedBrokerLabel]
    .filter(Boolean)
    .join(" · ");
  const fullEmailSubjectPreview = `(광고) ${coreSubject}${tailMeta ? ` | ${tailMeta}` : ""}`;
  const mobileGauge = measureMobileSubjectFit(fullEmailSubjectPreview, 28);
  return (
    <div
      id="newsletter-panel-title"
      role="tabpanel"
      aria-labelledby="newsletter-tab-title"
      className="space-y-4"
    >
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
          monthlyStatsSummary={monthlyStatsSummary}
          currentDraft={{
            headline,
            summary,
            briefingTitle,
            briefingBody,
          }}
          onApplyDraft={onApplyDraft}
        />
      </div>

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
        />
        <div
          data-testid="mobile-subject-fit-gauge"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
        >
          <div className="flex items-center gap-2 min-w-0">
            {serialBadge && (
              <span className="shrink-0 rounded-md bg-[#0F172A] px-2 py-0.5 text-xs font-extrabold text-amber-300">
                {serialBadge.trim()}
              </span>
            )}
            <span className="truncate font-semibold text-slate-700">
              스마트폰 첫 줄(28자): <span className="text-slate-900">{mobileGauge.previewText}</span>
            </span>
          </div>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${
              mobileGauge.fitsFirstLine
                ? "bg-emerald-100 text-emerald-900"
                : "bg-amber-100 text-amber-900"
            }`}
          >
            {mobileGauge.fitsFirstLine
              ? `적정 (${mobileGauge.length}/28자)`
              : `주의 · 줄바꿈 (${mobileGauge.length}/28자)`}
          </span>
        </div>
      </div>

      <BrokerPreferencesSection
        preferredRegions={preferredRegions}
        preferredChannels={preferredChannels}
        isPrefsOpen={isPrefsOpen}
        onTogglePrefsOpen={onTogglePrefsOpen}
        canUndoRecluster={canUndoRecluster}
        onUndoRecluster={onUndoRecluster}
        savingPrefs={savingPrefs}
        isAiClustering={isAiClustering}
        onSavePreferencesAndCluster={onSavePreferencesAndCluster}
        onTogglePreferredRegion={onTogglePreferredRegion}
        onTogglePreferredChannel={onTogglePreferredChannel}
      />

      <div className="flex justify-end">
        <button
          type="button"
          data-testid="next-to-content-btn"
          onClick={onNextToContent}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-md bg-[#1E293B] hover:bg-[#1D1D1F] px-5 py-2.5 text-base font-bold text-white transition cursor-pointer"
        >
          <span>다음: 내용 작성하기</span>
          <ArrowRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
