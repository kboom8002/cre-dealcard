"use client";

import React, { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { WORKBENCH_V4 } from "@/components/workspace/tokens";
import { useUndoToast, type UndoToastInput } from "@/components/workspace/UndoConfirmToast";
import { editorToast } from "@/components/magazine-editor/editor-toaster";
import type { AiDraftResult } from "@/app/api/broker/studio/ai-draft/route";
import {
  TONE_STANCE_META,
  type NewsletterToneStance,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import type { AxiosUnitIssue, MonthlyRegionalChart } from "@/domain/magazine/types";
import {
  buildAlternativeComboNotice,
  type V10AlternativeCombo,
} from "@/domain/magazine/v10-alternative-combos";

function useSafeShowUndoToast(): (input: UndoToastInput) => void {
  try {
    const ctx = useUndoToast();
    return ctx.showUndoToast;
  } catch {
    return (input: UndoToastInput) => {
      const msg = typeof input === "string" ? input : input.message;
      editorToast.success(msg);
    };
  }
}

export interface MagazineDraftSnapshot {
  headline: string;
  summary: string;
  briefingTitle: string;
  briefingBody: string;
  alternativeHeadlines?: string[];
}

export interface FullEditionDraftSnapshot extends MagazineDraftSnapshot {
  unitIssues: AxiosUnitIssue[];
  monthlyCharts?: MonthlyRegionalChart[];
  l0P0Count?: number;
  usedHolisticDesk?: boolean;
  resolvedIssueDate?: string;
}

export type NewsletterVoicePresetUi = "calm_advisor" | "field_broker" | "yield_focused";

const VOICE_PRESET_OPTIONS: ReadonlyArray<{
  id: NewsletterVoicePresetUi;
  label: string;
}> = [
  { id: "calm_advisor", label: "담백·신뢰형" },
  { id: "field_broker", label: "현장 밀착형" },
  { id: "yield_focused", label: "실속·수익형" },
];

const TONE_STANCE_OPTIONS: ReadonlyArray<{
  id: NewsletterToneStance;
  badge: string;
  label: string;
}> = [
  { id: "neutral", badge: "⚖️", label: "있는 그대로 (균형·선별)" },
  { id: "positive", badge: "🟢", label: TONE_STANCE_META.positive.label },
  { id: "negative", badge: "🟠", label: TONE_STANCE_META.negative.label },
];

export interface MagazineQuickDraftCardProps {
  stepNumber?: number;
  monthLabel: string;
  /** 발행 주기 (일간·주간·월간) — AI 초안 프롬프트의 기간 표현·분량 기준 */
  cadence?: "daily" | "weekly" | "monthly";
  regionFocus?: string;
  onChangeRegionFocus?: (region: string) => void;
  /** 거래 온도 프리셋 (기본값: 'positive' 긍정적) */
  toneStance?: NewsletterToneStance;
  onChangeToneStance?: (next: NewsletterToneStance) => void;
  /** 선택한 거래 온도에 맞춰 이슈 5선도 즉시 재선별하는 콜백 */
  onReclusterWithTone?: (next: NewsletterToneStance) => void;
  isReclustering?: boolean;
  preferredRegions?: readonly string[];
  preferredChannels?: readonly SpecificNewsChannelId[];
  dealTitles?: string[];
  newsTitles?: string[];
  dealSummaries?: string[];
  newsEvidence?: string[];
  selectedIssues?: ReadonlyArray<{
    id?: string;
    title: string;
    brief?: string;
    source?: string;
  }>;
  monthlyStatsSummary?: string;
  issueDate?: string;
  isLowSampleMonthlyTx?: boolean;
  audienceRole?: "buyer" | "owner";
  isStaleDraft?: boolean;
  /** Suppresses the internal stale notice when an outer banner already displays the same action */
  suppressStaleNotice?: boolean;
  currentDraft: MagazineDraftSnapshot;
  currentUnitIssues?: readonly AxiosUnitIssue[];
  onApplyDraft: (next: MagazineDraftSnapshot) => void;
  /** 원클릭 통합 초안(표지·브리핑·핵심 이슈 동시 작성, POST /api/broker/studio/ai-edition) 적용 콜백 */
  onApplyFullEdition?: (next: FullEditionDraftSnapshot) => void;
}

export function MagazineQuickDraftCard({
  stepNumber,
  monthLabel,
  cadence,
  regionFocus = "",
  onChangeRegionFocus,
  toneStance,
  onChangeToneStance,
  onReclusterWithTone,
  isReclustering = false,
  preferredRegions = [],
  preferredChannels = [],
  dealTitles = [],
  newsTitles = [],
  dealSummaries = [],
  newsEvidence = [],
  selectedIssues = [],
  monthlyStatsSummary,
  issueDate,
  isLowSampleMonthlyTx,
  audienceRole,
  isStaleDraft = false,
  suppressStaleNotice = false,
  currentDraft,
  currentUnitIssues = [],
  onApplyDraft,
  onApplyFullEdition,
}: MagazineQuickDraftCardProps) {
  const [loading, setLoading] = useState(false);
  const [fullEditionLoading, setFullEditionLoading] = useState(false);
  const isBusy = loading || fullEditionLoading;
  const [localRegion, setLocalRegion] = useState(regionFocus);
  const [localTone, setLocalTone] = useState<NewsletterToneStance>("neutral");
  const [voicePreset, setVoicePreset] = useState<NewsletterVoicePresetUi>("calm_advisor");
  const [isToneOpen, setIsToneOpen] = useState(false);
  const hasPopulatedDraft = Boolean(
    currentDraft.headline.trim().length > 0 &&
      (currentDraft.briefingBody.trim().length > 0 || currentUnitIssues.length > 0),
  );
  const [isMobileCollapsed, setIsMobileCollapsed] = useState<boolean>(() =>
    hasPopulatedDraft &&
    !isStaleDraft &&
    typeof window !== "undefined" &&
    window.innerWidth !== 1024,
  );
  const autoMobileCollapseAppliedRef = React.useRef(false);
  React.useEffect(() => {
    if (
      !autoMobileCollapseAppliedRef.current &&
      hasPopulatedDraft &&
      !isStaleDraft &&
      typeof window !== "undefined" &&
      window.innerWidth !== 1024
    ) {
      autoMobileCollapseAppliedRef.current = true;
      setIsMobileCollapsed(true);
    }
  }, [hasPopulatedDraft, isStaleDraft]);
  const effectiveToneStance: NewsletterToneStance = onChangeToneStance
    ? (toneStance ?? "neutral")
    : (toneStance ?? localTone);
  const effectiveToneLabel =
    effectiveToneStance === "neutral"
      ? "있는 그대로"
      : TONE_STANCE_META[effectiveToneStance].shortLabel;

  const handleToneStanceChange = (next: NewsletterToneStance) => {
    if (onChangeToneStance) {
      onChangeToneStance(next);
    } else {
      setLocalTone(next);
    }
  };
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [recentHeadlines, setRecentHeadlines] = useState<string[]>([]);
  const [attemptSeed, setAttemptSeed] = useState(0);
  const showUndoToast = useSafeShowUndoToast();

  const effectiveRegion = onChangeRegionFocus ? regionFocus : localRegion;

  const handleRegionChange = (value: string) => {
    if (onChangeRegionFocus) {
      onChangeRegionFocus(value);
    } else {
      setLocalRegion(value);
    }
  };

  const handleAiDraft = async () => {
    if (isBusy) return;
    setLoading(true);
    setErrorMessage(null);

    const previousSnapshot: MagazineDraftSnapshot = {
      headline: currentDraft.headline,
      summary: currentDraft.summary,
      briefingTitle: currentDraft.briefingTitle,
      briefingBody: currentDraft.briefingBody,
    };

    try {
      const res = await fetch("/api/broker/studio/ai-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          monthLabel: monthLabel.trim() || "이번 달 뉴스레터",
          ...(cadence ? { cadence } : {}),
          regionFocus: effectiveRegion.trim() || undefined,
          preferredRegions: preferredRegions.length > 0 ? [...preferredRegions] : undefined,
          preferredChannels: preferredChannels.length > 0 ? [...preferredChannels] : undefined,
          dealTitles: dealTitles.filter(Boolean),
          newsTitles: newsTitles.filter(Boolean),
          ...(dealSummaries.length > 0 ? { dealSummaries: dealSummaries.filter(Boolean).slice(0, 6) } : {}),
          ...(newsEvidence.length > 0 ? { newsEvidence: newsEvidence.filter(Boolean).slice(0, 6) } : {}),
          ...(selectedIssues.length > 0
            ? {
                selectedIssues: selectedIssues
                  .filter((x) => Boolean(x?.title?.trim()))
                  .slice(0, 5),
              }
            : {}),
          ...(monthlyStatsSummary?.trim() && (!cadence || cadence === "monthly")
            ? { monthlyStatsSummary: monthlyStatsSummary.trim() }
            : {}),
          ...(audienceRole ? { audienceRole } : {}),
          voicePreset,
          toneStance: effectiveToneStance,
          currentHeadline: currentDraft.headline.trim() || undefined,
          currentBriefing: currentDraft.briefingBody.trim() || undefined,
          ...(recentHeadlines.length > 0 ? { avoidHeadlines: recentHeadlines, attemptSeed } : {}),
        }),
      });

      const json = (await res.json().catch(() => null)) as
        | {
            ok: true;
            assembled?: boolean;
            reason?: string;
            alternatives?: V10AlternativeCombo[];
            result: AiDraftResult | null;
            warnings?: string[];
          }
        | { ok: false; error?: { code?: string; message?: string } }
        | null;

      if (res.ok && json && json.ok && json.reason === "NO_VERIFIED_ENSEMBLE") {
        const msg = buildAlternativeComboNotice({
          regionLabel: effectiveRegion.trim() || preferredRegions[0] || "선택 권역",
          cadenceLabel: cadence === "daily" ? "일간호" : cadence === "monthly" ? "월간호" : "주간호",
          requested: {
            audienceRole: audienceRole ?? "buyer",
            toneStance: effectiveToneStance,
          },
          alternatives: Array.isArray(json.alternatives) ? json.alternatives : [],
        });
        setErrorMessage(msg);
        editorToast.error(msg);
        return;
      }

      if (!res.ok || !json || !json.ok || !json.result) {
        const msg =
          (json && !json.ok && json.error?.message) ||
          "AI가 잠시 쉬고 있어요. 잠시 후 다시 눌러 주세요.";
        setErrorMessage(msg);
        editorToast.error(msg);
        return;
      }

      const nextSnapshot: MagazineDraftSnapshot = {
        headline: json.result.headline,
        summary: json.result.summary,
        briefingTitle: json.result.briefingTitle,
        briefingBody: json.result.briefingBody,
        alternativeHeadlines: Array.isArray(json.result.alternativeHeadlines)
          ? json.result.alternativeHeadlines
          : [],
      };

      onApplyDraft(nextSnapshot);
      setRecentHeadlines((prev) =>
        Array.from(new Set([...prev, nextSnapshot.headline.trim()].filter(Boolean))).slice(-5),
      );
      setAttemptSeed((prev) => prev + 1);

      showUndoToast({
        message: "AI가 초안을 작성했어요",
        undoAction: () => {
          onApplyDraft(previousSnapshot);
        },
      });
    } catch {
      const msg = "AI가 잠시 쉬고 있어요. 잠시 후 다시 눌러 주세요.";
      setErrorMessage(msg);
      editorToast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleAiFullEdition = async () => {
    if (isBusy || !onApplyFullEdition) return;
    setFullEditionLoading(true);
    setErrorMessage(null);

    const previousSnapshot: FullEditionDraftSnapshot = {
      headline: currentDraft.headline,
      summary: currentDraft.summary,
      briefingTitle: currentDraft.briefingTitle,
      briefingBody: currentDraft.briefingBody,
      unitIssues: [...currentUnitIssues],
      resolvedIssueDate: issueDate,
    };

    try {
      const res = await fetch("/api/broker/studio/ai-edition", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cadence: cadence ?? "weekly",
          monthLabel: monthLabel.trim() || "이번 달 뉴스레터",
          ...(issueDate ? { issueDate } : {}),
          preferredRegions: preferredRegions.length > 0 ? [...preferredRegions] : undefined,
          preferredChannels: preferredChannels.length > 0 ? [...preferredChannels] : undefined,
          audienceRole: audienceRole ?? "buyer",
          toneStance: effectiveToneStance,
          voicePreset,
          ...(monthlyStatsSummary?.trim() && cadence === "monthly"
            ? { monthlyStatsSummary: monthlyStatsSummary.trim() }
            : {}),
          ...(cadence === "monthly" && typeof isLowSampleMonthlyTx === "boolean"
            ? { isLowSampleMonthlyTx }
            : {}),
          ...(recentHeadlines.length > 0 ? { usedHeadlines: recentHeadlines } : {}),
        }),
      });

      const json = (await res.json().catch(() => null)) as
        | {
            ok?: boolean;
            assembled?: boolean;
            reason?: string;
            alternatives?: V10AlternativeCombo[];
            headline?: string;
            alternativeHeadlines?: string[];
            briefingBody?: string;
            unitIssues?: AxiosUnitIssue[];
            monthlyCharts?: MonthlyRegionalChart[];
            l0P0Count?: number;
            usedHolisticDesk?: boolean;
            resolvedIssueDate?: string;
            error?: string | { message?: string };
          }
        | null;

      if (res.ok && json?.reason === "NO_VERIFIED_ENSEMBLE") {
        const msg = buildAlternativeComboNotice({
          regionLabel: effectiveRegion.trim() || preferredRegions[0] || "선택 권역",
          cadenceLabel: cadence === "daily" ? "일간호" : cadence === "monthly" ? "월간호" : "주간호",
          requested: {
            audienceRole: audienceRole ?? "buyer",
            toneStance: effectiveToneStance,
          },
          alternatives: Array.isArray(json.alternatives) ? json.alternatives : [],
        });
        setErrorMessage(msg);
        editorToast.error(msg);
        return;
      }

      if (
        !res.ok ||
        !json ||
        typeof json.headline !== "string" ||
        !json.headline.trim() ||
        !Array.isArray(json.unitIssues) ||
        json.unitIssues.length === 0
      ) {
        const errText =
          typeof json?.error === "string"
            ? json.error
            : json?.error && typeof json.error === "object" && json.error.message
              ? json.error.message
              : "AI가 잠시 쉬고 있어요. 잠시 후 다시 눌러 주세요.";
        setErrorMessage(errText);
        editorToast.error(errText);
        return;
      }

      const nextSnapshot: FullEditionDraftSnapshot = {
        headline: json.headline,
        summary: "",
        briefingTitle: "",
        briefingBody: typeof json.briefingBody === "string" ? json.briefingBody : "",
        alternativeHeadlines: Array.isArray(json.alternativeHeadlines)
          ? json.alternativeHeadlines
          : undefined,
        unitIssues: json.unitIssues,
        monthlyCharts: Array.isArray(json.monthlyCharts) ? json.monthlyCharts : undefined,
        l0P0Count: json.l0P0Count,
        usedHolisticDesk: json.usedHolisticDesk,
        resolvedIssueDate:
          typeof json.resolvedIssueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(json.resolvedIssueDate)
            ? json.resolvedIssueDate
            : undefined,
      };

      onApplyFullEdition(nextSnapshot);
      setRecentHeadlines((prev) =>
        Array.from(new Set([...prev, nextSnapshot.headline.trim()].filter(Boolean))).slice(-5),
      );
      setAttemptSeed((prev) => prev + 1);

      showUndoToast({
        message: `표지·브리핑·핵심 이슈 ${nextSnapshot.unitIssues.length}건을 한 번에 작성했어요`,
        undoAction: () => {
          onApplyFullEdition(previousSnapshot);
        },
      });
    } catch {
      const msg = "AI가 잠시 쉬고 있어요. 잠시 후 다시 눌러 주세요.";
      setErrorMessage(msg);
      editorToast.error(msg);
    } finally {
      setFullEditionLoading(false);
    }
  };

  const headingLabel = "AI 초안";

  return (
    <section
      data-testid="magazine-quick-draft-card"
      aria-label="AI로 뉴스레터 초안 쓰기"
      className={`${WORKBENCH_V4.sectionCard} text-[#1D1D1F]`}
    >
      <div className={WORKBENCH_V4.sectionHeader}>
        <div className="flex items-center gap-2 min-w-0">
          {stepNumber !== undefined && (
            <span
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EBF3FF] text-[#1D4ED8] border border-[#BFDBFE]/80 text-sm font-extrabold tabular-nums"
              aria-hidden="true"
            >
              {stepNumber}
            </span>
          )}
          <h3 className={`${WORKBENCH_V4.sectionTitle} break-keep`}>
            {headingLabel}
          </h3>
        </div>
        {hasPopulatedDraft && (
          <button
            type="button"
            data-testid="toggle-quick-draft-collapse-btn"
            aria-expanded={!isMobileCollapsed}
            onClick={() => setIsMobileCollapsed((prev) => !prev)}
            className={WORKBENCH_V4.tier3Utility}
          >
            {isMobileCollapsed ? "다시 쓰기 ▾" : "접기 ▴"}
          </button>
        )}
      </div>

      <div className={isMobileCollapsed ? "hidden" : "p-4 sm:p-5 space-y-3"}>
        {!suppressStaleNotice &&
          (isStaleDraft ||
            (Boolean(onApplyFullEdition) &&
              (currentDraft.headline.trim().length > 0 ||
                currentDraft.briefingBody.trim().length > 0) &&
              currentUnitIssues.length > 0 &&
              (!currentDraft.briefingBody.trim() || currentUnitIssues.length < 3))) &&
          onApplyFullEdition && (
            <div
              data-testid="quick-draft-stale-notice"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-950"
            >
              <span>지난번에 쓰던 초안이에요. 오늘 소식으로 바꿀까요? (바꾼 뒤 되돌릴 수 있어요)</span>
              <button
                type="button"
                data-testid="refresh-stale-draft-v10-btn"
                data-ai-action="true"
                disabled={isBusy}
                onClick={handleAiFullEdition}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 px-3 py-1.5 text-sm font-extrabold text-[#0F172A] cursor-pointer shrink-0 transition-colors"
              >
                <Sparkles className="h-4 w-4 text-[#475569]" aria-hidden="true" />
                <span>오늘 소식으로 바꿔 쓰기</span>
              </button>
            </div>
          )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          {onApplyFullEdition && (
            <button
              type="button"
              data-testid="ai-full-edition-btn"
              data-ai-action="true"
              onClick={handleAiFullEdition}
              disabled={isBusy}
              aria-busy={fullEditionLoading}
              className="w-full sm:w-auto inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-[10px] border-[1.5px] border-[#60A5FA] bg-[#EBF3FF] hover:bg-[#DBEAFE] hover:border-[#3B82F6] px-4 py-2 text-sm font-extrabold text-[#1D4ED8] shadow-[0_1px_3px_rgba(29,78,216,0.10)] disabled:bg-slate-100 disabled:text-slate-600 disabled:border-slate-300 disabled:opacity-100 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
            >
              {fullEditionLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" aria-hidden="true" />
                  <span>전체 초안 쓰는 중…</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                  <span>전체 초안 쓰기</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            data-testid="ai-draft-btn"
            data-ai-action="true"
            onClick={handleAiDraft}
            disabled={isBusy}
            aria-busy={loading}
            className={`w-full sm:w-auto inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-[10px] px-4 py-2 text-sm font-bold disabled:bg-slate-100 disabled:text-slate-600 disabled:border-slate-300 disabled:opacity-100 cursor-pointer shrink-0 whitespace-nowrap transition-colors ${
              isStaleDraft || onApplyFullEdition
                ? "border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] hover:border-[#94A3B8] text-[#334155] font-bold shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                : "border-[1.5px] border-[#60A5FA] bg-[#EBF3FF] hover:bg-[#DBEAFE] text-[#1D4ED8] font-extrabold shadow-[0_1px_3px_rgba(29,78,216,0.10)]"
            }`}
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>{onApplyFullEdition ? "제목·브리핑 쓰는 중…" : "AI가 쓰는 중…"}</span>
              </>
            ) : onApplyFullEdition ? (
              <>
                <Sparkles className="h-4 w-4 text-[#475569]" aria-hidden="true" />
                <span>제목·브리핑만 다시 쓰기</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4 opacity-90" aria-hidden="true" />
                <span>AI로 초안 쓰기</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className={isMobileCollapsed ? "hidden" : "border-t border-slate-100 bg-[#F8FAFC]/80 px-4 sm:px-5 py-2 space-y-2.5"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            data-testid="toggle-ai-draft-tone-btn"
            aria-expanded={isToneOpen}
            onClick={() => setIsToneOpen((prev) => !prev)}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-md border border-transparent bg-transparent hover:bg-slate-100 px-2 py-1 text-sm font-semibold text-[#64748B] transition cursor-pointer whitespace-nowrap"
          >
            <span>
              말투·중점 주제 설정
              {effectiveRegion.trim() ? ` · ${effectiveRegion.trim()}` : ""}
            </span>
            <span aria-hidden="true">{isToneOpen ? "▴" : "▾"}</span>
          </button>
        </div>

        <div className={isToneOpen ? "pt-2.5 space-y-2.5 border-t border-[#E2E8F0]" : "hidden"}>
          <div className="space-y-1.5">
            <label
              htmlFor="quick-draft-region-focus"
              className="block text-sm font-bold text-[#334155]"
            >
              이번 호 중점 지역·주제 (선택)
            </label>
            <div className="relative">
              <input
                id="quick-draft-region-focus"
                type="text"
                data-v4-input="true"
                value={effectiveRegion}
                onChange={(e) => handleRegionChange(e.target.value)}
                placeholder="예: 강남·서초 역세권 사옥형 빌딩"
                className="w-full min-h-[48px] rounded-md border border-[#64748B] hover:border-[#334155] bg-white pl-3.5 pr-12 py-2.5 text-[17px] font-bold text-[#1D1D1F] placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
              />
              {effectiveRegion.length > 0 && (
                <button
                  type="button"
                  data-testid="clear-region-focus-btn"
                  aria-label="입력 지우기"
                  title="입력 지우기"
                  onClick={() => handleRegionChange("")}
                  className="absolute right-1 top-1/2 -translate-y-1/2 z-10 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-[#515154] hover:bg-slate-100 hover:text-[#1D1D1F] cursor-pointer"
                >
                  <span aria-hidden="true" className="text-lg font-bold leading-none">
                    ×
                  </span>
                </button>
              )}
            </div>
          </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="거래 온도 선택">
                  <span className="text-sm font-bold text-[#334155] mr-1">거래 온도:</span>
                  {TONE_STANCE_OPTIONS.map((opt) => {
                    const active = effectiveToneStance === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`ai-draft-tone-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => handleToneStanceChange(opt.id)}
                        className={`min-h-[44px] rounded-[8px] border px-3 py-1.5 text-sm font-bold transition cursor-pointer ${
                          active
                            ? "border-[#2563EB] bg-[#EBF3FF] text-[#1D4ED8]"
                            : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9]"
                        }`}
                      >
                        <span aria-hidden="true" className="mr-1">
                          {opt.badge}
                        </span>
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
                {onReclusterWithTone && (
                  <button
                    type="button"
                    data-testid="ai-recluster-by-tone-btn"
                    data-ai-action="true"
                    disabled={isReclustering}
                    onClick={() => onReclusterWithTone(effectiveToneStance)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#6366F1] bg-[#EEF2FF] hover:bg-[#E0E7FF] hover:border-[#4F46E5] px-3 py-1.5 text-sm font-extrabold text-[#312E81] disabled:opacity-60 transition cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4 text-[#4F46E5]" aria-hidden="true" />
                    <span>{isReclustering ? "이슈 재구성 중…" : "이 온도로 핵심 이슈 맞추기"}</span>
                  </button>
                )}
              </div>
              <p className="text-sm font-medium text-[#515154]">
                {TONE_STANCE_META[effectiveToneStance].description}
              </p>
            </div>

            <div className="pt-1 flex flex-wrap items-center gap-1.5" role="group" aria-label="브리핑 말투 선택">
              <span className="text-sm font-bold text-[#334155] mr-1">말투:</span>
              {VOICE_PRESET_OPTIONS.map((opt) => {
                const active = voicePreset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`ai-draft-voice-${opt.id}`}
                    aria-pressed={active}
                    onClick={() => setVoicePreset(opt.id)}
                    className={`min-h-[44px] rounded-md border px-3 py-1.5 text-sm font-bold transition cursor-pointer ${
                      active
                        ? "border-[#1E293B] bg-[#1E293B] text-white"
                        : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

        {errorMessage && (
          <p role="alert" className="text-sm font-bold text-[#991B1B]">
            {errorMessage}
          </p>
        )}
      </div>
    </section>
  );
}
