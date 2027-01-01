"use client";

import React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  Save,
  Send,
} from "lucide-react";
import type { AssignableDealItem } from "@/components/magazine-editor/DealSlotAssigner";
import { MagazinePublishChecklist } from "@/components/magazine-editor/MagazinePublishChecklist";
import {
  PreviewPregenerationCard,
  type PreviewLifecycleState,
} from "@/components/workspace/preview-sync";
import type { MarketDataStripV12 } from "@/domain/magazine/v11/market-data-strip";
import type { OutlinkHeadlineV115 } from "@/domain/magazine/v11/types";
import type { MonthlyRegionKey } from "@/domain/magazine/monthly-stats-charts";
import type {
  AxiosUnitIssue,
  MarketTemperature,
  MonthlyRegionalChart,
} from "@/domain/magazine/types";
import type { NewsletterCadence } from "@/lib/magazine/newsletter-cadence";
import type { HonestSaveState } from "@/lib/ux/lexicon";
import type {
  NewsletterStepKey,
  StatusBannerState,
} from "./magazine-workspace-types";
import { NewsletterPreviewCard } from "./NewsletterPreviewCard";
import type { SendDeliveryMode } from "./NewsletterSendStepPanel";
import type {
  NewsletterPublishOriginState,
  NewsletterSendDecision,
} from "../_lib/edition-dispatch";

export interface NewsletterPreviewBodyProps {
  previewLifecycle: PreviewLifecycleState;
  activeUnitId: string | null;
  onFocusEditorUnit: (unitId: string) => void;
  yearMonthLabel: string;
  issueDate?: string | null;
  publishedAt?: string | null;
  scheduledForIso?: string | null;
  marketTemp: MarketTemperature | null;
  showMarketTempBadge?: boolean;
  headline: string;
  brokerName: string;
  brokerRepresentativeName?: string;
  brokerOffice: string;
  brokerPhone: string;
  brokerRegNumber?: string;
  brokerOfficeAddress?: string;
  audienceRole?: "buyer" | "owner";
  cadence: NewsletterCadence;
  monthlyRegion: MonthlyRegionKey;
  monthlyCharts: MonthlyRegionalChart[];
  marketDataStrip?: MarketDataStripV12 | null;
  outlinkHeadlines?: OutlinkHeadlineV115[];
  monthlyStatsError?: string | null;
  collapseSecondaryChart?: boolean;
  formattedPreviewBriefing: string;
  unitIssues: AxiosUnitIssue[];
  selectedDeals: AssignableDealItem[];
  dealComments: Record<string, string>;
  isSectionEnabled: (id: string) => boolean;
  activeStep: NewsletterStepKey;
  briefingBody: string;
  selectedDealCount: number;
  onJumpToStep: (step: NewsletterStepKey) => void;
  editionEntityId?: string | null;
  onInlineChangeHeadline?: (nextHeadline: string) => void;
  onInlineChangeBriefing?: (nextBriefing: string) => void;
  onInlineUpdateIssue?: (idx: number, patch: Partial<AxiosUnitIssue>) => void;
}

/**
 * 3열 실시간 뉴스레터 미리보기 카드 · 발행 점검 체크리스트 · 사전 예시 안내 카드 묶음.
 */
export function NewsletterPreviewBody({
  previewLifecycle,
  activeUnitId,
  onFocusEditorUnit,
  yearMonthLabel,
  issueDate,
  publishedAt,
  scheduledForIso = null,
  marketTemp,
  showMarketTempBadge = false,
  headline,
  brokerName,
  brokerRepresentativeName,
  brokerOffice,
  brokerPhone,
  brokerRegNumber,
  brokerOfficeAddress,
  audienceRole = "buyer",
  cadence,
  monthlyRegion,
  monthlyCharts,
  marketDataStrip = null,
  outlinkHeadlines = [],
  monthlyStatsError = null,
  collapseSecondaryChart = false,
  formattedPreviewBriefing,
  unitIssues,
  selectedDeals,
  dealComments,
  isSectionEnabled,
  activeStep,
  briefingBody,
  selectedDealCount,
  onJumpToStep,
  editionEntityId = null,
  onInlineChangeHeadline,
  onInlineChangeBriefing,
  onInlineUpdateIssue,
}: NewsletterPreviewBodyProps) {
  return (
    <>
      {cadence === "monthly" && isSectionEnabled("market_data") && monthlyStatsError && (
        <div
          data-testid="preview-monthly-stats-error-notice"
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm font-bold text-amber-950"
        >
          {monthlyStatsError}
        </div>
      )}
      <NewsletterPreviewCard
        previewLifecycle={previewLifecycle}
        activeUnitId={activeUnitId}
        onFocusEditorUnit={onFocusEditorUnit}
        yearMonthLabel={yearMonthLabel}
        issueDate={issueDate}
        publishedAt={publishedAt}
        scheduledForIso={scheduledForIso}
        marketTemp={marketTemp}
        showMarketTempBadge={showMarketTempBadge}
        headline={headline}
        brokerName={brokerName}
        brokerRepresentativeName={brokerRepresentativeName}
        brokerOffice={brokerOffice}
        brokerPhone={brokerPhone}
        brokerRegNumber={brokerRegNumber}
        brokerOfficeAddress={brokerOfficeAddress}
        audienceRole={audienceRole}
        cadence={cadence}
        monthlyRegion={monthlyRegion}
        monthlyCharts={monthlyCharts}
        marketDataStrip={marketDataStrip}
        outlinkHeadlines={outlinkHeadlines}
        collapseSecondaryChart={collapseSecondaryChart}
        formattedPreviewBriefing={formattedPreviewBriefing}
        unitIssues={unitIssues}
        selectedDeals={selectedDeals}
        dealComments={dealComments}
        isSectionEnabled={isSectionEnabled}
        editionEntityId={editionEntityId}
        onInlineChangeHeadline={onInlineChangeHeadline}
        onInlineChangeBriefing={onInlineChangeBriefing}
        onInlineUpdateIssue={onInlineUpdateIssue}
      />

      {activeStep !== "send" && activeStep !== "history" && previewLifecycle !== "pre_generation" && (
        <MagazinePublishChecklist
          headline={headline}
          briefingBody={briefingBody}
          dealCount={selectedDealCount}
          newsCount={isSectionEnabled("news_curation") ? unitIssues.length : 0}
          briefingEnabled={isSectionEnabled("field_note")}
          dealsEnabled={isSectionEnabled("featured_deals")}
          newsEnabled={isSectionEnabled("news_curation")}
          onJumpToStep={onJumpToStep}
        />
      )}

      {previewLifecycle === "pre_generation" && (
        <PreviewPregenerationCard
          testId="newsletter-preview-pregeneration-card"
          title="첫 제목을 입력하면 내 뉴스레터가 완성됩니다"
          description="편집 화면에서 표지 제목을 적거나 [AI로 초안 쓰기]를 눌러 보세요. 아래 화면은 이해를 돕기 위한 기본 예시 구성입니다."
          primaryActionLabel="표지 제목 입력하기"
          primaryActionTone="outline"
          onPrimaryAction={() => onFocusEditorUnit("nl-unit-cover")}
          secondaryActionLabel="✨ AI로 초안 채우기"
          onSecondaryAction={() => onFocusEditorUnit("nl-unit-ai-draft")}
        />
      )}
    </>
  );
}

/**
 * 에디터 상단 상태/오류 안내 배너.
 */
export function MagazineStatusBanner({
  statusBanner,
  suppressUrlInput = false,
  retryCopyUrl = null,
  onRetryCopyUrl,
  hasPendingLocalDraft = false,
  onOpenLocalDraftCompare,
}: {
  statusBanner: StatusBannerState | null;
  suppressUrlInput?: boolean;
  retryCopyUrl?: string | null;
  onRetryCopyUrl?: () => void;
  hasPendingLocalDraft?: boolean;
  onOpenLocalDraftCompare?: () => void;
}) {
  if (!statusBanner && !hasPendingLocalDraft) return null;
  return (
    <div
      role={
        statusBanner?.tone === "error" || statusBanner?.tone === "warning"
          ? "alert"
          : "status"
      }
      data-testid="newsletter-status-banner"
      className={`rounded-xl border px-4 py-3 text-sm font-bold space-y-2 ${
        statusBanner?.tone === "error"
          ? "border-rose-200 bg-rose-50 text-rose-900"
          : statusBanner?.tone === "warning"
            ? "border-amber-300 bg-amber-50 text-amber-950"
            : statusBanner?.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-blue-200 bg-blue-50 text-blue-900"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        {statusBanner?.tone === "success" ? (
          <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" aria-hidden="true" />
        ) : (
          <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
        )}
        <span className="flex-1 min-w-[200px]">
          {statusBanner?.message ??
            "이 기기에 저장되지 않은 수정본이 있습니다. 서버 원고와 비교해 선택할 수 있습니다."}
        </span>
        {hasPendingLocalDraft && onOpenLocalDraftCompare && (
          <button
            type="button"
            data-testid="compare-local-draft-btn"
            onClick={onOpenLocalDraftCompare}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-blue-400 bg-white px-3 py-1.5 text-sm font-extrabold text-blue-900 hover:bg-blue-50 cursor-pointer shrink-0"
          >
            이 기기에 저장된 수정본 비교
          </button>
        )}
        {retryCopyUrl && onRetryCopyUrl && (
          <button
            type="button"
            data-testid="banner-retry-copy-link-btn"
            onClick={onRetryCopyUrl}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-emerald-400 bg-white px-3 py-1.5 text-sm font-extrabold text-emerald-900 hover:bg-emerald-50 cursor-pointer shrink-0"
          >
            링크 다시 복사
          </button>
        )}
        {statusBanner?.profileCtaHref && (
          <Link
            href={statusBanner.profileCtaHref}
            data-testid="statutory-profile-link"
            className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-sm font-bold text-rose-800 hover:bg-rose-50 shrink-0"
          >
            <span>사무소 프로필 설정</span>
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
        )}
      </div>
      {statusBanner?.fallbackUrl && !suppressUrlInput && (
        <input
          type="text"
          readOnly
          value={statusBanner.fallbackUrl}
          onFocus={(e) => e.currentTarget.select()}
          aria-label="직접 복사용 뉴스레터 공개 링크"
          data-testid="newsletter-fallback-url-input"
          className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900"
        />
      )}
    </div>
  );
}

export interface NewsletterPrimaryActionButtonProps {
  isPublished: boolean;
  originState?: NewsletterPublishOriginState;
  previewLifecycle: PreviewLifecycleState;
  activeStep: NewsletterStepKey;
  headline?: string;
  subscriberCount?: number;
  selectedAudienceCount?: number;
  emailBlocked?: boolean;
  sendDecision?: NewsletterSendDecision;
  sending: boolean;
  saveState: HonestSaveState;
  sendMode?: SendDeliveryMode;
  onDraftSaveClick: () => void;
  onSelectSendStep: () => void;
  onSendSelected: (opts?: { scheduleMorning?: boolean }) => void;
  onPublishWebOnly?: (opts?: { scheduleMorning?: boolean }) => void;
  onCopyLink?: () => void;
  onOpenConflictCompare?: () => void;
}

/**
 * 상단/하단 주 액션 CTA 버튼 (임시저장 반영 · 발행 완료 · 발송 방식별 실행).
 */
export function NewsletterPrimaryActionButton({
  isPublished,
  originState,
  previewLifecycle,
  activeStep,
  headline,
  subscriberCount = 0,
  selectedAudienceCount,
  emailBlocked: emailBlockedProp = false,
  sendDecision,
  sending,
  saveState,
  sendMode: sendModeProp = "now",
  onDraftSaveClick,
  onSelectSendStep,
  onSendSelected,
  onPublishWebOnly,
  onCopyLink,
  onOpenConflictCompare,
}: NewsletterPrimaryActionButtonProps) {
  const [missingHandlerError, setMissingHandlerError] = React.useState<string | null>(null);
  const effectiveMissingHandlerError = onPublishWebOnly ? null : missingHandlerError;

  const effectiveSendMode: SendDeliveryMode = sendDecision
    ? sendDecision.selectedRadioMode === "web_only"
      ? "web_only"
      : sendDecision.effectiveMode
    : sendModeProp;
  const emailBlocked = sendDecision ? sendDecision.emailBlocked : emailBlockedProp;
  const isCheckingOrQueryError =
    sendDecision !== undefined &&
    sendDecision.selectedRadioMode === null &&
    (sendDecision.emailBlockReason === "checking" ||
      sendDecision.emailBlockReason === "query_error");

  const effectiveAudienceCount = sendDecision
    ? sendDecision.eligibleCount
    : (selectedAudienceCount ?? subscriberCount);
  const isSendActionBlocked =
    activeStep === "send" &&
    !(isPublished && previewLifecycle === "published_dirty") &&
    (isCheckingOrQueryError || (effectiveSendMode !== "web_only" && emailBlocked));
  const missingCoverTitle =
    headline !== undefined &&
    !headline.trim() &&
    !(isPublished && previewLifecycle === "published_dirty");

  const executeWebOnlyFailClosed = () => {
    if (!onPublishWebOnly) {
      setMissingHandlerError(
        "웹 공개 처리기가 연결되지 않아 공개를 중단했습니다. 이메일이나 예약 발송으로 넘어가지 않습니다.",
      );
      return;
    }
    setMissingHandlerError(null);
    onPublishWebOnly();
  };

  const handleModeDispatch = () => {
    if (effectiveSendMode === "web_only") {
      executeWebOnlyFailClosed();
      return;
    }
    if (emailBlocked || isCheckingOrQueryError) {
      return;
    }
    if (effectiveSendMode === "schedule_0830") {
      onSendSelected({ scheduleMorning: true });
      return;
    }
    onSendSelected();
  };

  const isConflictOrError =
    originState === "conflict_or_error" || saveState === "conflict";
  const isPublishedCleanCta =
    isPublished && previewLifecycle === "published_clean" && activeStep !== "send" && !isConflictOrError;
  const isPrimaryDisabled = Boolean(
    sending || saveState === "saving" || (!isConflictOrError && isSendActionBlocked),
  );

  const primaryButton = (
    <button
      type="button"
      data-testid="newsletter-primary-send-btn"
      onClick={
        isConflictOrError && onOpenConflictCompare
          ? onOpenConflictCompare
          : isPublished && previewLifecycle === "published_dirty"
            ? onDraftSaveClick
            : missingCoverTitle
              ? () =>
                  effectiveSendMode === "web_only"
                    ? executeWebOnlyFailClosed()
                    : onSendSelected()
              : activeStep !== "send"
                ? onSelectSendStep
                : isPublished &&
                    previewLifecycle === "published_clean" &&
                    effectiveSendMode === "web_only" &&
                    onCopyLink
                  ? onCopyLink
                  : handleModeDispatch
      }
      disabled={isPrimaryDisabled}
      aria-busy={sending || saveState === "saving"}
      className={`w-full inline-flex min-h-[56px] items-center justify-center gap-2 rounded-md px-6 py-3 text-base font-bold transition ${
        isPrimaryDisabled
          ? "bg-[#E2E8F0] text-[#334155] border border-[#94A3B8] cursor-not-allowed"
          : isConflictOrError
            ? "bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
            : isPublishedCleanCta
              ? "bg-white hover:bg-slate-50 text-[#0F172A] border border-[#64748B] cursor-pointer"
              : missingCoverTitle && activeStep !== "send"
                ? "bg-slate-200 hover:bg-slate-300 text-slate-700 border border-slate-300 cursor-pointer"
                : activeStep !== "send"
                  ? "bg-white hover:bg-slate-50 text-[#1E293B] border-2 border-[#1E293B] cursor-pointer"
                  : "bg-[#1D4ED8] hover:bg-[#1E40AF] text-white cursor-pointer"
      }`}
    >
      {sending ||
      (isPublished && previewLifecycle === "published_dirty" && saveState === "saving") ? (
        <>
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          <span>{sending ? "보내는 중…" : "반영 중…"}</span>
        </>
      ) : isConflictOrError && onOpenConflictCompare ? (
        <>
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
          <span>서버 원고와 내 원고 비교</span>
        </>
      ) : missingCoverTitle ? (
        <>
          <Send className="h-5 w-5" aria-hidden="true" />
          <span>
            {activeStep === "send"
              ? effectiveAudienceCount === 0 || effectiveSendMode === "web_only"
                ? "1단계 제목 입력 후 웹에만 공개"
                : `1단계 제목 입력 후 ${effectiveAudienceCount}명에게 보내기`
              : "보내기 전 확인하기"}
          </span>
        </>
      ) : isPublished && previewLifecycle === "published_dirty" ? (
        <>
          <Save className="h-5 w-5" aria-hidden="true" />
          <span>변경사항 공개본에 반영</span>
        </>
      ) : isPublished && previewLifecycle === "published_clean" && activeStep !== "send" ? (
        <>
          <span>발송 화면 열기 →</span>
        </>
      ) : activeStep !== "send" ? (
        <>
          <Send className="h-5 w-5" aria-hidden="true" />
          <span>받는 고객 확인 후 보내기</span>
        </>
      ) : isCheckingOrQueryError && sendDecision ? (
        <>
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
          <span>{sendDecision.primarySendStepLabel}</span>
        </>
      ) : effectiveSendMode === "web_only" ? (
        isPublished && previewLifecycle === "published_clean" ? (
          <>
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            <span>공개 중 · 링크 복사</span>
          </>
        ) : (
          <>
            <Link2 className="h-5 w-5" aria-hidden="true" />
            <span>웹에만 공개 · 이메일 0명</span>
          </>
        )
      ) : isSendActionBlocked ? (
        <>
          <Send className="h-5 w-5" aria-hidden="true" />
          <span>
            {effectiveAudienceCount === 0
              ? "선택 그룹 0명 · 이메일 발송 불가"
              : "이메일 발송 불가 · 웹 공개만 가능"}
          </span>
        </>
      ) : effectiveSendMode === "schedule_0830" ? (
        <>
          <CalendarClock className="h-5 w-5" aria-hidden="true" />
          <span>
            {effectiveAudienceCount > 0
              ? `오전 08:30 예약 발송 (${effectiveAudienceCount}명)`
              : "오전 08:30 예약 발송 준비"}
          </span>
        </>
      ) : isPublished && previewLifecycle === "published_clean" ? (
        <>
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          <span>
            {effectiveAudienceCount > 0
              ? `${effectiveAudienceCount}명에게 다시 이메일 보내기`
              : "다시 보내기"}
          </span>
        </>
      ) : (
        <>
          <Send className="h-5 w-5" aria-hidden="true" />
          <span>
            {effectiveAudienceCount > 0
              ? `웹 공개 후 ${effectiveAudienceCount}명에게 이메일 보내기`
              : "구독자에게 보내기"}
          </span>
        </>
      )}
    </button>
  );

  const showSecondaryWebOnly =
    isSendActionBlocked && !missingCoverTitle && !isCheckingOrQueryError;
  const showMissingTitleHint = missingCoverTitle && activeStep !== "send";

  if (!showSecondaryWebOnly && !showMissingTitleHint && !effectiveMissingHandlerError) {
    return primaryButton;
  }

  return (
    <div className="space-y-1.5">
      {primaryButton}
      {effectiveMissingHandlerError && (
        <p
          role="alert"
          data-testid="web-publish-handler-missing-error"
          className="rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-bold text-rose-900"
        >
          {effectiveMissingHandlerError}
        </p>
      )}
      {showSecondaryWebOnly && (
        <button
          type="button"
          data-testid="newsletter-primary-web-only-btn"
          disabled={sending || saveState === "saving"}
          onClick={executeWebOnlyFailClosed}
          className="w-full inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-[#1D4ED8] bg-white px-4 py-2 text-sm font-extrabold text-[#1D4ED8] hover:bg-blue-50 disabled:opacity-50 cursor-pointer"
        >
          <Link2 className="h-4 w-4" aria-hidden="true" />
          <span>웹에 공개해 링크 받기</span>
        </button>
      )}
      {showMissingTitleHint && (
        <p
          data-testid="newsletter-send-lock-hint"
          className="text-center text-sm font-semibold text-[#64748B]"
        >
          표지 제목을 입력하면 보낼 수 있어요
        </p>
      )}
    </div>
  );
}
