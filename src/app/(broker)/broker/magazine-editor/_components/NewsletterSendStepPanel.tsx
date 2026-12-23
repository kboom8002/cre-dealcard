"use client";

import React, { useState, useSyncExternalStore } from "react";
import {
  ArrowLeft,
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  History,
  Link2,
  Loader2,
  MessageCircle,
  Send,
} from "lucide-react";
import { MagazinePublishChecklist } from "@/components/magazine-editor/MagazinePublishChecklist";
import {
  SendListSummaryBar,
  type NewsletterTargetSegment,
} from "@/components/broker/studio/SendListSummaryBar";
import {
  ContactBulkImportModal,
  type BulkImportApiResult,
} from "@/components/workspace/inbox/ContactBulkImportModal";
import { MAGAZINE_SEND_DAY_LABEL } from "@/lib/magazine/schedule-labels";
import { isQuietHoursKst } from "@/lib/magazine/kst";
import {
  buildNewsletterKakaoGreeting,
  KAKAO_HONORIFIC_OPTIONS,
  type KakaoHonorificPreset,
} from "@/lib/magazine/kakao-greeting";
import { copyText } from "@/lib/ux/clipboard";
import type { DistributeOutcomeCardData } from "./distribute-result-helper";
import {
  getMissingBrokerProfileFields,
  type NewsletterStepKey,
} from "./magazine-workspace-types";
import {
  resolveNewsletterSendDecision,
  type NewsletterPublishOriginState,
  type NewsletterSendDecision,
} from "../_lib/edition-dispatch";

export type SendDeliveryMode = "now" | "schedule_0830" | "web_only";

export interface NewsletterSendStepPanelProps {
  editionId?: string | null;
  originState?: NewsletterPublishOriginState;
  headline: string;
  briefingBody: string;
  selectedDealCount: number;
  enabledNewsCount: number;
  briefingEnabled: boolean;
  dealsEnabled: boolean;
  newsEnabled: boolean;
  targetSegment: NewsletterTargetSegment;
  onChangeTargetSegment: (nextSeg: NewsletterTargetSegment) => void;
  subscriberCount: number;
  highInterestCount: number;
  segmentCounts?: { all: number; buyer: number; seller: number } | null;
  segmentEligibleCounts?: { all: number; buyer: number; seller: number } | null;
  selectedAudienceCount?: number;
  eligibleAudienceCount?: number;
  emailBlocked?: boolean;
  sendDisabled?: boolean;
  subscribersLoading?: boolean;
  subscribersLoadError?: string | null;
  onReloadSubscribers?: () => void;
  sendDecision?: NewsletterSendDecision;
  sending: boolean;
  publishFailed?: boolean;
  isPublished?: boolean;
  isDirty?: boolean;
  isPastPublished?: boolean;
  republishAsToday?: boolean;
  onChangeRepublishAsToday?: (next: boolean) => void;
  publicUrl?: string | null;
  shortPublicUrl?: string | null;
  brokerName?: string;
  brokerOffice?: string;
  brokerPhone?: string;
  cadence?: "daily" | "weekly" | "monthly";
  distributeOutcome?: DistributeOutcomeCardData | null;
  quietHoursNow?: boolean;
  sendRuntimeStatus?: {
    sendEnabled: boolean;
    dryRun: boolean;
    hasResendKey: boolean;
  } | null;
  sendMode?: SendDeliveryMode;
  onChangeSendMode?: (nextMode: SendDeliveryMode) => void;
  onJumpToStep: (step: NewsletterStepKey) => void;
  onNotifyEditorFocus: (unitId: string) => void;
  onBulkSubscribersImported: (result: BulkImportApiResult) => void;
  onKakaoShare: () => void;
  onCopyLink: () => void;
  onCopyKakaoGreeting?: () => void;
  onCopyGreetingOnly?: () => void;
  retryCopyUrl?: string | null;
  onRetryCopyUrl?: () => void;
  onOpenConflictCompare?: () => void;
  onPublishWebOnly?: (opts?: { scheduleMorning?: boolean }) => void;
  onBackToContent: () => void;
  onSendSelected: (opts?: { scheduleMorning?: boolean }) => void;
}

const SEND_MODE_OPTIONS: readonly {
  id: SendDeliveryMode;
  label: string;
  description: string;
}[] = [
  {
    id: "now",
    label: "지금 바로 발송",
    description: "웹에 공개하고 수신 동의 구독자에게 즉시 발송",
  },
  {
    id: "schedule_0830",
    label: "오전 08:30 예약 발송",
    description: "웹 공개 후 오전 08:30 정규 발송 기준 적용",
  },
  {
    id: "web_only",
    label: "웹 링크만 먼저 공개·복사",
    description: "자동 발송 없이 공개 링크만 생성·공유",
  },
] as const;

const EMPTY_QUIET_HOURS_SUBSCRIBE = () => () => {};
const getQuietHoursClientSnapshot = () => isQuietHoursKst(new Date());
const getQuietHoursServerSnapshot = () => false;

export function NewsletterSendStepPanel({
  editionId = null,
  originState: controlledOriginState,
  headline,
  briefingBody,
  selectedDealCount,
  enabledNewsCount,
  briefingEnabled,
  dealsEnabled,
  newsEnabled,
  targetSegment,
  onChangeTargetSegment,
  subscriberCount,
  highInterestCount,
  segmentCounts = null,
  segmentEligibleCounts = null,
  selectedAudienceCount,
  eligibleAudienceCount,
  emailBlocked: emailBlockedProp,
  sendDisabled = false,
  subscribersLoading = false,
  subscribersLoadError = null,
  onReloadSubscribers,
  sendDecision: controlledSendDecision,
  sending,
  publishFailed = false,
  isPublished = false,
  isDirty = false,
  isPastPublished = false,
  republishAsToday = false,
  onChangeRepublishAsToday,
  publicUrl = null,
  shortPublicUrl = null,
  brokerName,
  brokerOffice,
  brokerPhone,
  cadence = "weekly",
  distributeOutcome = null,
  quietHoursNow,
  sendRuntimeStatus = null,
  sendMode: controlledSendMode,
  onChangeSendMode,
  onJumpToStep,
  onNotifyEditorFocus,
  onBulkSubscribersImported,
  onKakaoShare,
  onCopyLink,
  onCopyKakaoGreeting,
  onCopyGreetingOnly,
  retryCopyUrl = null,
  onRetryCopyUrl,
  onOpenConflictCompare,
  onPublishWebOnly,
  onBackToContent,
  onSendSelected,
}: NewsletterSendStepPanelProps) {
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [scheduleRecommendedToast, setScheduleRecommendedToast] = useState(false);
  const [localSendMode, setLocalSendMode] = useState<SendDeliveryMode>("now");
  const clientQuietHours = useSyncExternalStore(
    EMPTY_QUIET_HOURS_SUBSCRIBE,
    getQuietHoursClientSnapshot,
    getQuietHoursServerSnapshot,
  );
  const [honorificPreset, setHonorificPreset] = useState<KakaoHonorificPreset>("ceo");
  const [useShortUrl, setUseShortUrl] = useState(true);
  const [vipCopied, setVipCopied] = useState(false);
  const [vipCopyError, setVipCopyError] = useState(false);
  const [isVipPackOpen, setIsVipPackOpen] = useState(false);
  const [missingWebPublishHandlerError, setMissingWebPublishHandlerError] = useState<string | null>(
    null,
  );
  const effectiveMissingWebPublishHandlerError = onPublishWebOnly
    ? null
    : missingWebPublishHandlerError;

  const resolvedAudienceCount =
    selectedAudienceCount ??
    (segmentCounts ? segmentCounts[targetSegment] : subscriberCount);
  const resolvedEligibleCount =
    eligibleAudienceCount ??
    (segmentEligibleCounts
      ? segmentEligibleCounts[targetSegment]
      : resolvedAudienceCount);
  const rawDesiredSendMode = controlledSendMode ?? localSendMode;
  const computedDecision = resolveNewsletterSendDecision({
    desiredMode: rawDesiredSendMode,
    userExplicitlyChoseWebOnly: rawDesiredSendMode === "web_only",
    subscribersLoading,
    subscribersLoadError,
    subscriberCount,
    selectedAudienceCount: resolvedAudienceCount,
    eligibleAudienceCount: resolvedEligibleCount,
    sendDisabled,
    sendRuntimeStatus,
    headline,
  });
  const decision = controlledSendDecision ?? computedDecision;
  const hasLoadError = Boolean(subscribersLoadError && subscribersLoadError.trim().length > 0);
  const isSubscriberStateConfirmed = !subscribersLoading && !hasLoadError;
  const isConfirmedZeroSubscribers = isSubscriberStateConfirmed && subscriberCount === 0;
  const isSegmentZeroWithSubscribers =
    isSubscriberStateConfirmed &&
    subscriberCount > 0 &&
    (resolvedAudienceCount === 0 || resolvedEligibleCount === 0);
  const emailBlocked = emailBlockedProp ?? decision.emailBlocked;

  const derivedShortUrl = React.useMemo(() => {
    if (shortPublicUrl) return shortPublicUrl;
    if (!publicUrl) return null;
    try {
      const parsed = new URL(publicUrl, "https://credeal.net");
      const parts = parsed.pathname.split("/").filter(Boolean);
      // /magazine/{broker}/{editionLabel} -> /m/{editionId or editionLabel}?target=...
      if (parts.length >= 3 && parts[0] === "magazine") {
        const slugPart =
          editionId && editionId.trim()
            ? encodeURIComponent(editionId.trim())
            : encodeURIComponent(parts[2]);
        const targetParam = parsed.searchParams.get("target");
        const qs = new URLSearchParams();
        if (targetParam === "buyer" || targetParam === "seller") {
          qs.set("target", targetParam);
        }
        const qStr = qs.toString();
        return `${parsed.origin}/m/${slugPart}${qStr ? `?${qStr}` : ""}`;
      }
      return null;
    } catch {
      return null;
    }
  }, [editionId, publicUrl, shortPublicUrl]);

  const resolvedOriginState: NewsletterPublishOriginState =
    controlledOriginState ??
    (!isPublished || !publicUrl
      ? "private_draft"
      : isDirty
        ? "published_dirty"
        : "published_clean");

  const hasReadyEditionUrl = Boolean(isPublished && publicUrl && !isDirty);
  const hasExistingPublishedUrl = Boolean(isPublished && publicUrl);
  const effectiveVipUrl = hasExistingPublishedUrl
    ? (useShortUrl && derivedShortUrl ? derivedShortUrl : publicUrl!)
    : "(웹 공개 완료 후 실제 주소가 생성됩니다)";

  const vipGreetingText = React.useMemo(
    () =>
      buildNewsletterKakaoGreeting({
        headline,
        briefingBody,
        publicUrl: effectiveVipUrl,
        brokerName,
        brokerOffice,
        brokerPhone,
        cadence,
        honorificPreset,
      }),
    [headline, briefingBody, effectiveVipUrl, brokerName, brokerOffice, brokerPhone, cadence, honorificPreset],
  );

  const handleCopyVipGreetingOnly = async () => {
    if (onCopyGreetingOnly) {
      onCopyGreetingOnly();
      return;
    }
    const noUrlText = buildNewsletterKakaoGreeting({
      headline,
      briefingBody,
      publicUrl: "",
      brokerName,
      brokerOffice,
      brokerPhone,
      cadence,
      honorificPreset,
    })
      .split("\n")
      .filter((line) => !line.trim().startsWith("▶ 소식지 바로 보기:"))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    const copied = await copyText(noUrlText);
    if (copied) {
      setVipCopyError(false);
      setVipCopied(true);
      setTimeout(() => setVipCopied(false), 2500);
    } else {
      setVipCopied(false);
      setVipCopyError(true);
    }
  };

  const handleCopyVipGreeting = async () => {
    if (!hasExistingPublishedUrl) {
      setVipCopied(false);
      return;
    }
    const copied = await copyText(vipGreetingText);
    if (copied) {
      setVipCopyError(false);
      setVipCopied(true);
      setTimeout(() => setVipCopied(false), 2500);
    } else {
      setVipCopied(false);
      setVipCopyError(true);
    }
  };
  const sendMode: SendDeliveryMode = controlledSendDecision
    ? isSegmentZeroWithSubscribers && rawDesiredSendMode !== "web_only"
      ? rawDesiredSendMode
      : controlledSendDecision.selectedRadioMode === "web_only"
        ? "web_only"
        : controlledSendDecision.effectiveMode
    : rawDesiredSendMode;
  const selectedRadioMode: SendDeliveryMode | null = controlledSendDecision
    ? isSegmentZeroWithSubscribers && rawDesiredSendMode !== "web_only"
      ? rawDesiredSendMode
      : controlledSendDecision.selectedRadioMode
    : rawDesiredSendMode;
  const emailRadiosDisabled = decision.emailRadiosDisabled || Boolean(emailBlockedProp);
  const emailDisabledReasonLabel =
    decision.emailDisabledReasonLabel ??
    (emailBlocked
      ? sendDisabled || (sendRuntimeStatus && !sendRuntimeStatus.sendEnabled)
        ? "이메일 발송이 중지됐어요"
        : "수신 가능 0명"
      : null);

  const updateSendMode = (nextMode: SendDeliveryMode) => {
    if (nextMode !== "web_only" && emailRadiosDisabled) {
      return;
    }
    setMissingWebPublishHandlerError(null);
    setLocalSendMode(nextMode);
    onChangeSendMode?.(nextMode);
  };
  const isQuietHours = quietHoursNow ?? clientQuietHours;
  const hasRuntimeSendWarning = Boolean(
    sendRuntimeStatus &&
      (!sendRuntimeStatus.sendEnabled ||
        sendRuntimeStatus.dryRun ||
        !sendRuntimeStatus.hasResendKey),
  );

  const triggerWebOnlyPublishFailClosed = () => {
    if (!onPublishWebOnly) {
      setMissingWebPublishHandlerError(
        "웹 공개 처리기가 연결되지 않아 공개 링크 생성을 중단했습니다. 이메일이나 다른 발송으로 넘어가지 않습니다.",
      );
      return;
    }
    setMissingWebPublishHandlerError(null);
    onPublishWebOnly();
  };

  const handlePrimaryStep3Execute = () => {
    if (sendMode === "web_only") {
      triggerWebOnlyPublishFailClosed();
      return;
    }
    if (emailBlocked || selectedRadioMode === null) {
      return;
    }
    if (sendMode === "schedule_0830") {
      onSendSelected({ scheduleMorning: true });
      return;
    }
    onSendSelected();
  };
  const onKakaoGreetingOrShare = () => {
    onKakaoShare();
  };

  const missingProfileFields = getMissingBrokerProfileFields(brokerOffice, brokerPhone);

  return (
    <div
      id="newsletter-panel-send"
      role="tabpanel"
      aria-labelledby="newsletter-tab-send"
      data-origin-state={resolvedOriginState}
      className="space-y-5 pb-6"
    >
      {missingProfileFields.length > 0 && (
        <section
          data-testid="send-step-incomplete-profile-warning"
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="space-y-1">
            <p className="text-base font-extrabold">
              프로필 미완성 ({missingProfileFields.join("·")} 누락)
            </p>
            <p className="text-sm font-medium text-amber-900">
              상호명과 연락처가 비어 있으면 법정 중개사 표시 및 하단 명함 신뢰도가 떨어질 수 있습니다. 초안 편집은 가능하며, 발송·공개 전 프로필을 먼저 채워 주세요.
            </p>
          </div>
          <a
            href="/broker/profile"
            data-testid="send-step-complete-profile-link"
            className="inline-flex min-h-[44px] items-center rounded-xl border border-amber-400 bg-white px-4 py-2 text-sm font-extrabold text-amber-950 hover:bg-amber-100"
          >
            프로필 설정으로 이동
          </a>
        </section>
      )}
      {resolvedOriginState === "conflict_or_error" && (
        <section
          data-testid="send-step-conflict-notice"
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-rose-950 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="space-y-1">
            <p className="text-base font-extrabold">
              저장 충돌 또는 오류가 있어 수정본을 공개·발송할 수 없습니다
            </p>
            <p className="text-sm font-medium text-rose-900">
              먼저 서버 원고와 내 원고를 비교해 저장 상태를 정리한 뒤 공개·발송해 주세요.
            </p>
          </div>
          {onOpenConflictCompare && (
            <button
              type="button"
              data-testid="send-step-conflict-compare-btn"
              onClick={onOpenConflictCompare}
              className="inline-flex min-h-[44px] items-center rounded-xl bg-rose-700 px-4 py-2 text-sm font-extrabold text-white hover:bg-rose-800 cursor-pointer"
            >
              서버 원고와 내 원고 비교
            </button>
          )}
        </section>
      )}
      {hasRuntimeSendWarning && sendRuntimeStatus && (
        <section
          data-testid="send-runtime-warning"
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 space-y-1.5"
        >
          <p className="text-base font-extrabold">
            {!sendRuntimeStatus.sendEnabled
              ? "자동 이메일 발송이 일시 중지된 상태입니다"
              : sendRuntimeStatus.dryRun
                ? "현재 시험 발송(드라이런) 모드입니다"
                : "이메일 발송 API 키가 설정되지 않았습니다"}
          </p>
          <p className="text-sm font-medium leading-relaxed text-amber-900">
            {!sendRuntimeStatus.sendEnabled
              ? "발송을 실행하시면 웹 공개만 완료되며 실제 이메일은 발송되지 않습니다. 카톡 공유나 링크 복사를 함께 이용해 주세요."
              : sendRuntimeStatus.dryRun
                ? "드라이런 모드에서는 발송 시뮬레이션만 원장에 기록되며 실제 구독자 메일함으로 발송되지 않습니다."
                : "발송 공급자(RESEND_API_KEY)가 설정되지 않아 실제 이메일이 전달되지 않습니다."}
          </p>
        </section>
      )}
      {isQuietHours && subscriberCount > 0 && sendMode !== "web_only" && (
        <section
          data-testid="quiet-hours-warning"
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 space-y-2"
        >
          <p className="text-base font-extrabold">
            야간 발송 제한 시간대입니다 (21:00 ~ 08:00 KST)
          </p>
          <p className="text-sm font-medium leading-relaxed text-amber-900">
            정보통신망법에 따라 야간 별도 동의가 없는 구독자에게는 광고성 이메일이 발송 차단됩니다.
            지금 웹 공개만 먼저 완료하거나 <strong>예약 발송(익일 오전 08:30)</strong>으로 전달하는 것을 권장합니다.
          </p>
          <button
            type="button"
            data-testid="quiet-hours-schedule-btn"
            onClick={() => {
              setScheduleRecommendedToast(true);
              updateSendMode("schedule_0830");
            }}
            className="inline-flex min-h-[44px] items-center rounded-xl border border-amber-400 bg-white px-4 py-2 text-sm font-bold text-amber-950 hover:bg-amber-100 cursor-pointer"
          >
            오전 08:30 예약 발송 기준 확인
          </button>
          {scheduleRecommendedToast && (
            <p className="text-sm font-semibold text-amber-900">
              야간 차단 건은 오전 08:00 이후 다시 발송하거나 주간 정기 발송 일정에 맞춰 안전하게 전달됩니다.
            </p>
          )}
        </section>
      )}

      {/* 1. 누구에게 보낼까요? */}
      <div aria-label="1. 받는 대상" className="space-y-3">
        <h3 className="text-base font-extrabold text-[#1D1D1F]">
          1. 받는 대상
        </h3>

        <MagazinePublishChecklist
          headline={headline}
          emptyHeadlineMessage={
            !isSubscriberStateConfirmed
              ? "1단계에서 표지 제목을 입력하면 다음 단계로 진행할 수 있어요"
              : subscriberCount === 0
                ? "등록된 구독자가 없습니다. 웹에 공개한 뒤 카톡으로 공유할 수 있습니다."
                : sendMode === "web_only"
                  ? "1단계에서 표지 제목을 입력하면 공개 웹 링크만 먼저 만들 수 있어요 (이메일 발송 없음)"
                  : `1단계에서 표지 제목을 입력하면 구독 고객 ${subscriberCount}명 발송을 실행할 수 있어요`
          }
          actionLabel={!headline.trim() ? "제목 입력하기" : undefined}
          briefingBody={briefingBody}
          dealCount={selectedDealCount}
          newsCount={enabledNewsCount}
          briefingEnabled={briefingEnabled}
          dealsEnabled={dealsEnabled}
          newsEnabled={newsEnabled}
          onJumpToStep={onJumpToStep}
        />

        {subscribersLoading ? (
          <p
            role="status"
            data-testid="send-eligibility-checking-notice"
            className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-3 text-sm font-semibold text-[#334155]"
          >
            대상 확인 중 · 구독자 확인이 끝날 때까지 이메일 발송은 잠겨 있습니다.
          </p>
        ) : hasLoadError ? (
          <div
            role="alert"
            data-testid="send-eligibility-error-notice"
            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-900"
          >
            <span>수신 대상을 확인하지 못했어요 · 작성한 원고는 그대로 유지되며 발송은 잠겨 있습니다.</span>
            {onReloadSubscribers && (
              <button
                type="button"
                data-testid="reload-subscribers-btn"
                onClick={onReloadSubscribers}
                className="min-h-[44px] rounded-md border border-rose-400 bg-white px-3.5 py-2 text-sm font-bold text-rose-900 hover:bg-rose-100 cursor-pointer shrink-0"
              >
                다시 시도
              </button>
            )}
          </div>
        ) : subscriberCount > 0 ? (
          <div onFocusCapture={() => onNotifyEditorFocus("nl-unit-send")}>
            <SendListSummaryBar
              targetSegment={targetSegment}
              onChangeTargetSegment={onChangeTargetSegment}
              totalSubscriberCount={subscriberCount}
              highInterestCount={highInterestCount}
              segmentCounts={segmentCounts}
              segmentEligibleCounts={segmentEligibleCounts}
              sendDayLabel={MAGAZINE_SEND_DAY_LABEL}
            />
          </div>
        ) : null}

        {isConfirmedZeroSubscribers && (
          <section
            data-testid="step3-empty-subscriber-card"
            aria-label="구독 고객 바로 등록"
            className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-4 text-[#1D1D1F] space-y-3"
          >
            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-[#1D1D1F]">
                등록된 구독자가 없습니다
              </h3>
              <p className="text-sm font-medium text-[#515154]">
                웹에 공개한 뒤 카톡으로 공유하거나, 필요할 때 구독자를 등록할 수 있습니다.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="step3-empty-subscriber-bulk-btn"
                onClick={() => setIsBulkImportOpen(true)}
                className="w-full sm:w-auto inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] px-4 py-2 text-sm font-bold text-[#1D1D1F] transition cursor-pointer"
              >
                <span>엑셀·명단으로 구독자 등록</span>
              </button>
              {sendMode !== "web_only" && (
                <button
                  type="button"
                  data-testid="step3-empty-subscriber-webonly-btn"
                  onClick={() => updateSendMode("web_only")}
                  className="w-full sm:w-auto inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-md border border-[#1D4ED8]/40 bg-blue-50/70 hover:bg-blue-100/70 px-4 py-2 text-sm font-bold text-[#1E3A8A] transition cursor-pointer"
                >
                  <Link2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>웹 링크만 먼저 공개로 전환</span>
                </button>
              )}
            </div>
          </section>
        )}

        <ContactBulkImportModal
          open={isBulkImportOpen}
          onOpenChange={setIsBulkImportOpen}
          onClose={() => setIsBulkImportOpen(false)}
          defaultNewsletterSync={true}
          onImported={onBulkSubscribersImported}
        />
      </div>

      {/* 2. 전달 방법 2갈래: ① 카톡으로 직접 전달 vs ② 구독자 이메일 발송 */}
      <section
        aria-label="2. 발송 방식"
        className="rounded-xl border border-[#CBD5E1] bg-white overflow-hidden text-[#1D1D1F]"
      >
        <div className="bg-[#F8FAFC] border-b border-[#E2E8F0] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-[#1D1D1F]">
            2. 보내는 방법
          </h3>
        </div>

        <div className="p-4 space-y-4">
          {/* ① 카톡으로 직접 전달 카드 */}
          <div
            data-testid="send-channel-kakao-card"
            className="rounded-xl bg-[#FFFDF5] p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-base font-extrabold text-[#1D1D1F]">
                ① 카톡으로 직접 전달
              </p>
            </div>
            <div className={`grid grid-cols-1 ${onCopyKakaoGreeting ? "sm:grid-cols-3" : "sm:grid-cols-2"} gap-2.5`}>
              <button
                type="button"
                data-testid="kakao-share-btn"
                onClick={onKakaoGreetingOrShare}
                className="min-h-[48px] rounded-md bg-[#FEE500] border border-[#EAB308]/40 px-4 py-2.5 text-base font-bold text-[#191919] hover:bg-[#F7DE00] flex items-center justify-center gap-2 cursor-pointer"
              >
                <MessageCircle className="h-5 w-5" aria-hidden="true" />
                <span>
                  {resolvedOriginState === "published_dirty"
                    ? "기존 공개본 카톡 공유"
                    : "카톡으로 공유"}
                </span>
              </button>

              {onCopyKakaoGreeting && (
                <button
                  type="button"
                  data-testid="copy-kakao-greeting-btn"
                  onClick={onCopyKakaoGreeting}
                  className="min-h-[48px] rounded-md border border-[#CBD5E1] bg-white px-4 py-2.5 text-base font-bold text-[#1D1D1F] hover:bg-[#F8FAFC] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Copy className="h-5 w-5" aria-hidden="true" />
                  <span>
                    {resolvedOriginState === "published_dirty"
                      ? "기존 공개본 인사말 복사"
                      : resolvedOriginState === "private_draft"
                        ? "공개하고 인사말·링크 복사"
                        : "인사말 + 링크 복사"}
                  </span>
                </button>
              )}

              <button
                type="button"
                data-testid="copy-link-btn"
                onClick={onCopyLink}
                className="min-h-[48px] rounded-md border border-[#CBD5E1] bg-white px-4 py-2.5 text-base font-bold text-[#1D1D1F] hover:bg-[#F8FAFC] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Copy className="h-5 w-5" aria-hidden="true" />
                <span>
                  {resolvedOriginState === "published_dirty"
                    ? "기존 공개본 링크 복사"
                    : resolvedOriginState === "private_draft"
                      ? "공개하고 링크 복사"
                      : "링크 복사"}
                </span>
              </button>
            </div>

            <div className="pt-2 border-t border-amber-200/70">
              <button
                type="button"
                data-testid="toggle-vip-kakao-pack-btn"
                aria-expanded={isVipPackOpen}
                onClick={() => setIsVipPackOpen((prev) => !prev)}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-bold text-[#334155] hover:bg-amber-100/60 cursor-pointer"
              >
                <span>{isVipPackOpen ? "호칭·인사말 접기 ▴" : "호칭·인사말 문구 바꾸기 ▾"}</span>
              </button>

              <div
                data-testid="vip-kakao-quick-pack"
                aria-label="VIP 단골 1:1 카톡 바로 전달"
                className={
                  isVipPackOpen
                    ? "mt-2 rounded-lg border border-amber-300/80 bg-white p-3.5 space-y-3 text-[#1D1D1F]"
                    : "hidden"
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-extrabold text-[#1D1D1F]">
                    호칭 맞춤 인사말 (복붙 팩)
                  </p>
                  {derivedShortUrl && (
                    <button
                      type="button"
                      data-testid="vip-short-url-toggle"
                      aria-pressed={useShortUrl}
                      onClick={() => setUseShortUrl((prev) => !prev)}
                      className={`min-h-[44px] rounded-md border px-3 py-1.5 text-sm font-bold transition cursor-pointer ${
                        useShortUrl
                          ? "border-[#1E293B] bg-[#1E293B] text-white"
                          : "border-[#CBD5E1] bg-white text-[#334155]"
                      }`}
                    >
                      {useShortUrl ? "단축 링크(/m/) 사용 중" : "전체 주소 사용 중"}
                    </button>
                  )}
                </div>

                <div role="radiogroup" aria-label="고객 호칭 선택" className="flex flex-wrap gap-2">
                  {KAKAO_HONORIFIC_OPTIONS.map((opt) => {
                    const active = honorificPreset === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`vip-honorific-chip-${opt.id}`}
                        onClick={() => setHonorificPreset(opt.id)}
                        className={`min-h-[44px] rounded-full border px-3.5 py-1.5 text-sm font-bold transition cursor-pointer ${
                          active
                            ? "border-[#1D4ED8] bg-blue-50 text-[#1E3A8A]"
                            : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <pre
                  data-testid="vip-kakao-preview-text"
                  className="whitespace-pre-wrap break-words rounded-lg bg-[#FFFDF5] p-3 font-sans text-sm font-medium leading-relaxed text-[#1D1D1F]"
                >
                  {vipGreetingText}
                </pre>

                {!hasReadyEditionUrl && (
                  <div
                    data-testid="vip-publish-required-notice"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
                  >
                    <span className="font-bold">
                      {resolvedOriginState === "conflict_or_error"
                        ? "저장 충돌 또는 오류가 있어 먼저 비교·해결이 필요합니다."
                        : isDirty
                          ? "수정 사항이 아직 웹 공개본에 반영되지 않았습니다. 기존 공개본 링크만 복사하거나 수정본을 공개하세요."
                          : "아직 웹에 공개되지 않아 실제 링크가 없습니다. 인사말만 복사하거나 먼저 웹에 공개하세요."}
                    </span>
                    <button
                      type="button"
                      data-testid="vip-publish-now-btn"
                      disabled={sending}
                      onClick={() =>
                        resolvedOriginState === "conflict_or_error" && onOpenConflictCompare
                          ? onOpenConflictCompare()
                          : onPublishWebOnly
                            ? onPublishWebOnly()
                            : onCopyLink()
                      }
                      className="inline-flex min-h-[44px] items-center rounded-md border border-amber-400 bg-white px-3 py-1.5 text-sm font-bold text-amber-950 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                    >
                      {resolvedOriginState === "conflict_or_error"
                        ? "서버 원고와 내 원고 비교"
                        : isDirty
                          ? "수정한 내용 검토 후 공개"
                          : "웹에 공개하기"}
                    </button>
                  </div>
                )}

                {vipCopyError && (
                  <div
                    data-testid="vip-manual-copy-notice"
                    role="alert"
                    className="space-y-2 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900"
                  >
                    <p className="font-bold">
                      자동 복사에 실패했습니다. 아래 인사말 상자를 길게 눌러 직접 복사해 주세요.
                    </p>
                    <textarea
                      readOnly
                      rows={4}
                      value={vipGreetingText}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="직접 복사용 VIP 인사말"
                      className="w-full rounded-md border border-rose-300 bg-white p-2 text-sm font-medium text-slate-900"
                    />
                  </div>
                )}

                <button
                  type="button"
                  data-testid="vip-kakao-copy-btn"
                  disabled={!hasExistingPublishedUrl}
                  onClick={handleCopyVipGreeting}
                  className="w-full min-h-[48px] rounded-md bg-[#FEE500] hover:bg-[#F7DE00] border border-[#EAB308]/50 px-4 py-2.5 text-base font-extrabold text-[#191919] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {vipCopied ? (
                    <>
                      <Check className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                      <span>복사 완료! 카톡 대화창에 붙여넣기 하세요</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-5 w-5" aria-hidden="true" />
                      <span>
                        {resolvedOriginState === "published_dirty" && hasExistingPublishedUrl
                          ? "기존 공개본 인사말 + 링크 복사"
                          : hasReadyEditionUrl
                            ? "호칭 맞춤 인사말 + 링크 한 번에 복사"
                            : "웹에 공개한 뒤 인사말 + 링크 복사 가능"}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* ② 고객 이메일 보내기 · 공개 링크 만들기 카드 */}
          <div
            data-testid="send-channel-email-card"
            className="rounded-xl bg-[#F8FAFC] p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-base font-extrabold text-[#1D1D1F]">
                ② 고객 이메일 보내기 · 공개 링크 만들기
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="발송 방식 선택"
              data-testid="send-mode-selector"
              className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
            >
            {SEND_MODE_OPTIONS.map((opt) => {
              const isEmailOption = opt.id === "now" || opt.id === "schedule_0830";
              const optionDisabled = isEmailOption && emailRadiosDisabled;
              const selected = selectedRadioMode === opt.id && !optionDisabled;
              const Icon =
                opt.id === "now"
                  ? Send
                  : opt.id === "schedule_0830"
                    ? CalendarClock
                    : Link2;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  disabled={optionDisabled}
                  aria-disabled={optionDisabled}
                  aria-checked={selected}
                  data-testid={`send-mode-${opt.id === "schedule_0830" ? "schedule" : opt.id === "web_only" ? "web-only" : "now"}`}
                  onClick={() => updateSendMode(opt.id)}
                  className={`min-h-[48px] rounded-md border p-3 text-left transition flex flex-col justify-between gap-1.5 ${
                    optionDisabled
                      ? "border-slate-200 bg-slate-100/80 text-slate-500 cursor-not-allowed opacity-75"
                      : selected
                        ? "border-[#1D4ED8] bg-blue-50/90 text-[#1E3A8A] ring-1 ring-[#1D4ED8]/20 cursor-pointer"
                        : "border-[#CBD5E1] bg-[#F8FAFC] text-[#1D1D1F] hover:bg-white cursor-pointer"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#1D1D1F]">
                      <Icon className="h-4 w-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
                      <span>{opt.label}</span>
                    </span>
                    {selected && (
                      <Check className="h-4 w-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
                    )}
                  </div>
                  <span className="text-sm font-medium text-[#515154] leading-snug">
                    {optionDisabled && emailDisabledReasonLabel
                      ? emailDisabledReasonLabel
                      : opt.description}
                  </span>
                </button>
              );
            })}
          </div>

          {effectiveMissingWebPublishHandlerError && (
            <p
              role="alert"
              data-testid="web-publish-handler-missing-error"
              className="rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-bold text-rose-900"
            >
              {effectiveMissingWebPublishHandlerError}
            </p>
          )}

          {selectedRadioMode === "schedule_0830" && !emailRadiosDisabled && (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">
              오전 08:30 예약 발송 선택됨 (아직 예약 등록 전 · 아래 실행 버튼을 눌러야 서버 예약이 확정됩니다)
            </p>
          )}
          {selectedRadioMode === "web_only" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm font-semibold text-[#334155]">
              <span>
                이메일은 보내지 않고 공개 독자 링크만 만듭니다.
              </span>
              {emailBlocked &&
                decision.emailBlockReason !== "query_error" &&
                decision.emailBlockReason !== "checking" &&
                onReloadSubscribers && (
                  <button
                    type="button"
                    data-testid="reload-subscribers-btn"
                    onClick={onReloadSubscribers}
                    className="min-h-[44px] rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1 text-sm font-bold text-[#334155] hover:bg-slate-100 cursor-pointer shrink-0"
                  >
                    수신 대상 다시 확인
                  </button>
                )}
            </div>
          )}
          </div>

          {isPastPublished && onChangeRepublishAsToday && (
            <div
              role="radiogroup"
              aria-label="과거 발행본 수정·재발행 기준 선택"
              data-testid="past-published-date-mode-selector"
              className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] p-3 space-y-2"
            >
              <p className="text-sm font-bold text-[#1D1D1F]">
                과거 발행본 수정 · 재발행 방식
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!republishAsToday}
                  data-testid="past-published-keep-date-btn"
                  onClick={() => onChangeRepublishAsToday(false)}
                  className={`min-h-[44px] rounded-md border px-3 py-2 text-left text-sm font-bold transition cursor-pointer ${
                    !republishAsToday
                      ? "border-[#1E293B] bg-[#1E293B] text-white"
                      : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9]"
                  }`}
                >
                  기존 발행일 유지하며 수정 반영
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={republishAsToday}
                  data-testid="past-published-republish-today-btn"
                  onClick={() => onChangeRepublishAsToday(true)}
                  className={`min-h-[44px] rounded-md border px-3 py-2 text-left text-sm font-bold transition cursor-pointer ${
                    republishAsToday
                      ? "border-[#1E293B] bg-[#1E293B] text-white"
                      : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9]"
                  }`}
                >
                  오늘 날짜로 재발행
                </button>
              </div>
            </div>
          )}

          {isPublished && publicUrl && !publishFailed && resolvedOriginState !== "conflict_or_error" && (
            <div
              data-testid="step3-published-url-banner"
              aria-label="발행된 공개 독자 링크"
              className="rounded-xl bg-[#F8FAFC] p-3 text-[#1D1D1F] space-y-2"
            >
              <p className="text-sm font-bold flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block w-2 h-2 rounded-full bg-[#047857]" />
                <span>{isDirty ? "기존 공개 독자 링크 (새 수정본은 아직 미공개)" : "공개 독자 링크"}</span>
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#CBD5E1] bg-white px-3 py-2">
                <span
                  data-testid="step3-published-url-text"
                  className="min-w-0 flex-1 break-all font-mono text-sm font-semibold text-[#1D1D1F] select-all"
                >
                  {publicUrl}
                </span>
                <a
                  href={publicUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="step3-published-open-btn"
                  className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm font-bold text-[#1D1D1F] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  <span>열기 ↗</span>
                </a>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/70">
            {resolvedOriginState === "private_draft" && (
              <>
                <button
                  type="button"
                  data-testid="copy-greeting-only-btn"
                  onClick={() => void handleCopyVipGreetingOnly()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
                >
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>인사말만 복사</span>
                </button>
                {onPublishWebOnly && sendMode !== "web_only" && (
                  <button
                    type="button"
                    data-testid="explicit-publish-web-btn"
                    disabled={sending}
                    onClick={() => onPublishWebOnly()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#1D4ED8] bg-blue-50 px-3.5 py-2 text-sm font-extrabold text-[#1E3A8A] hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
                  >
                    <Link2 className="h-4 w-4" aria-hidden="true" />
                    <span>웹에 공개하기</span>
                  </button>
                )}
              </>
            )}
            {resolvedOriginState === "published_dirty" && onPublishWebOnly && (
              <button
                type="button"
                data-testid="review-publish-dirty-btn"
                disabled={sending}
                onClick={() => onPublishWebOnly()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-amber-400 bg-amber-50 px-3.5 py-2 text-sm font-extrabold text-amber-950 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
              >
                <Link2 className="h-4 w-4" aria-hidden="true" />
                <span>수정한 내용 검토 후 공개</span>
              </button>
            )}
            {retryCopyUrl && onRetryCopyUrl && (
              <button
                type="button"
                data-testid="retry-copy-published-link-btn"
                onClick={onRetryCopyUrl}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-emerald-400 bg-emerald-50 px-3.5 py-2 text-sm font-extrabold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>링크 다시 복사</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 3. 발송 실행 */}
      <section aria-label="3. 발송 실행" className="space-y-4">
        <h3 className="text-base font-bold text-[#1D1D1F]">
          3. 발송 실행
        </h3>

        {distributeOutcome && (
          <section
            data-testid="distribute-outcome-card"
            aria-label="발송 처리 결과"
            className={`rounded-lg border p-4 space-y-2 ${
              distributeOutcome.tone === "success"
                ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                : distributeOutcome.tone === "error"
                  ? "border-red-300 bg-red-50 text-red-950"
                  : distributeOutcome.tone === "info"
                    ? "border-blue-300 bg-blue-50 text-blue-950"
                    : "border-amber-300 bg-amber-50 text-amber-950"
            }`}
          >
            <p className="text-base font-bold">{distributeOutcome.title}</p>
            <p className="text-sm font-medium">{distributeOutcome.message}</p>
            {distributeOutcome.scheduledForIso && (
              <p
                data-testid="distribute-confirmed-schedule-meta"
                className="text-sm font-extrabold text-emerald-900"
              >
                서버 확정 예약: {new Intl.DateTimeFormat("ko-KR", {
                  timeZone: "Asia/Seoul",
                  month: "numeric",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                }).format(new Date(distributeOutcome.scheduledForIso))} KST · 채널 {distributeOutcome.channelLabel ?? "이메일"} · 대기 {distributeOutcome.queued.toLocaleString("ko-KR")}건
              </p>
            )}
            <div className="flex flex-wrap gap-2 text-sm font-bold">
              <span>발송 {distributeOutcome.sent}건</span>
              {distributeOutcome.queued > 0 && <span>· 대기열 {distributeOutcome.queued}건</span>}
              {distributeOutcome.dryRun && <span>· 드라이런 기록 {distributeOutcome.recorded}건</span>}
              <span>· 차단 {distributeOutcome.blockedTotal}건</span>
              <span>· 실패 {distributeOutcome.failed}건</span>
            </div>
            {distributeOutcome.blockedReasons.length > 0 && (
              <ul className="text-sm list-disc list-inside space-y-0.5">
                {distributeOutcome.blockedReasons.map((r) => (
                  <li key={r.code}>
                    {r.label} ({r.count}건)
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {emailBlocked && sendMode !== "web_only" && isSubscriberStateConfirmed && (
          <div
            data-testid="email-dispatch-blocked-banner"
            role="status"
            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
          >
            <span className="font-bold">
              {isSegmentZeroWithSubscribers
                ? "선택한 조건에 맞는 수신자가 없습니다"
                : resolvedAudienceCount === 0
                  ? "선택한 그룹의 구독자가 0명이어서 이메일 발송을 진행할 수 없습니다."
                  : resolvedEligibleCount === 0
                    ? "선택한 그룹에 이메일 수신이 가능한 구독자가 0명입니다."
                    : "현재 이메일 발송이 비활성화되어 자동 이메일 발송을 진행할 수 없습니다."}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {isSegmentZeroWithSubscribers && (
                <button
                  type="button"
                  data-testid="step3-reselect-audience-btn"
                  onClick={() => onChangeTargetSegment("all")}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#1E40AF] bg-white px-3.5 py-2 text-sm font-extrabold text-[#1E40AF] hover:bg-blue-50 cursor-pointer"
                >
                  대상 다시 선택
                </button>
              )}
              <button
                type="button"
                data-testid="step3-publish-web-only-btn"
                disabled={sending}
                onClick={triggerWebOnlyPublishFailClosed}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3.5 py-2 text-sm font-extrabold text-amber-950 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
              >
                <Link2 className="h-4 w-4" aria-hidden="true" />
                <span>웹에 공개해 링크 받기</span>
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="newsletter-step3-back-btn"
              onClick={onBackToContent}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-4 py-2.5 text-base font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              <span>이전: 내용 수정하기</span>
            </button>

            <button
              type="button"
              data-testid="newsletter-step3-go-history-btn"
              onClick={() => onJumpToStep("history")}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-4 py-2.5 text-base font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
            >
              <History className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
              <span>발송 기록 보기 →</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="newsletter-step3-send-btn"
            onClick={handlePrimaryStep3Execute}
            disabled={
              sending ||
              !isSubscriberStateConfirmed ||
              selectedRadioMode === null ||
              (sendMode !== "web_only" && emailBlocked)
            }
            aria-busy={sending}
            className="inline-flex min-h-[56px] w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-[#1E40AF] hover:bg-[#1E3A8A] px-6 py-3 text-base font-bold text-white transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {sending ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                <span>보내는 중…</span>
              </>
            ) : !isSubscriberStateConfirmed ? (
              <>
                <Send className="h-5 w-5" aria-hidden="true" />
                <span>{subscribersLoading ? "대상 확인 중" : "수신 대상 확인 필요"}</span>
              </>
            ) : sendMode === "web_only" ? (
              <>
                <Link2 className="h-5 w-5" aria-hidden="true" />
                <span>웹에만 공개하기</span>
              </>
            ) : emailBlocked ? (
              <>
                <Send className="h-5 w-5" aria-hidden="true" />
                <span>
                  {resolvedAudienceCount === 0
                    ? "수신 대상 0명 · 발송 불가"
                    : "이메일 발송 불가 · 웹 공개만 가능"}
                </span>
              </>
            ) : sendMode === "schedule_0830" ? (
              <>
                <CalendarClock className="h-5 w-5" aria-hidden="true" />
                <span>오전 08:30 예약 · 공개하기</span>
              </>
            ) : (
              <>
                <Send className="h-5 w-5" aria-hidden="true" />
                <span>구독자에게 보내기</span>
              </>
            )}
          </button>
        </div>
      </section>
    </div>
  );
}
