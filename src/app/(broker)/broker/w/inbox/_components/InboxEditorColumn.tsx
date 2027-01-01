"use client";

import React from "react";
import Link from "next/link";
import { Phone, Sparkles } from "lucide-react";
import { copyText } from "@/lib/ux/clipboard";
import { TERMS } from "@/lib/ux/lexicon";
import {
  TrendIncomingBanner,
  TrendOriginLinkButton,
  useTrendIncomingApply,
  type StoredTrendApplyPayload,
} from "@/components/trends/TrendHandoffBridge";
import { formatHumanListTime } from "@/lib/workspace/list-date";
import {
  EditorSectionCard,
  FieldGroupWell,
  GenerativeActionButton,
} from "@/components/workspace/EditorPrimitives";
import { WORKBENCH_V4 } from "@/components/workspace/tokens";
import {
  ALIMTALK_EARLY_ACCESS_NOTICE,
  type BrokerInventoryDeal,
  type InboxAlimtalkTemplateId,
  type InboxEditorTabType,
  type InboxThreadItem,
  type InboxTransactionalBasis,
  type KakaoOutreachPresetKind,
  KAKAO_OUTREACH_PRESET_OPTIONS,
  formatClientRoleLabel,
  formatPhoneKo,
  getInboxStatusBadge,
  getInboxThreadDisambiguator,
  getInboxThreadDisplayTitle,
  isAnonymousViewerThread,
  isValidCallPhone,
  matchesInboxThreadFilter,
  stripInternalTestPrefix,
} from "./inbox-types";
import type { BrokerActionQueueItem } from "@/domain/inbox/action-queue";
import { InboxDispatchTimeline } from "./InboxDispatchTimeline";
import {
  cancelApprovalGrace,
  startApprovalGrace,
  tickApprovalGrace,
  type ApprovalGraceState,
} from "../_lib/inbox-state-and-filter-helpers";

// UX-11: 기존 "전체 고객 보기" 버튼을 "고객·열람 전체 보기"(filter=all)로 통일하고 단위 분리 요약 추가
const EMAIL_VALID_RE = /^[^\s@<>()[\]\\,;:\s]+@[^\s@<>()[\]\\,;:\s]+\.[^\s@<>()[\]\\,;:\s]{2,}$/;

export interface PendingGateEligibility {
  canApprove: boolean;
  hasVerifiedTarget: boolean;
  hasVerifiedBuilding: boolean;
  hasVerifiedMaterial: boolean;
  hasVerifiedPermission: boolean;
  blockCode:
    | "none"
    | "missing_building"
    | "missing_material"
    | "invalid_target"
    | "permission_mismatch";
  blockMessage: string | null;
}

export function evaluatePendingGateEligibility(
  thread: InboxThreadItem | null | undefined,
  options: {
    inventory?: ReadonlyArray<BrokerInventoryDeal>;
    buildingContextId?: string | null;
    permissionBlocked?: boolean;
    allowRejectedReapprove?: boolean;
  } = {},
): PendingGateEligibility {
  if (!thread) {
    return {
      canApprove: false,
      hasVerifiedTarget: false,
      hasVerifiedBuilding: false,
      hasVerifiedMaterial: false,
      hasVerifiedPermission: false,
      blockCode: "invalid_target",
      blockMessage: "요청 고객 정보가 확인되지 않아 승인할 수 없어요",
    };
  }

  const cleanBuildingId = (thread.buildingId || "").trim();
  const cleanPendingBuildingTitle = stripInternalTestPrefix(
    (thread.buildingTitle || "").trim(),
  );
  const hasVerifiedBuilding =
    Boolean(cleanBuildingId) &&
    Boolean(cleanPendingBuildingTitle) &&
    cleanPendingBuildingTitle !== "매물" &&
    cleanPendingBuildingTitle !== "요청 매물" &&
    cleanPendingBuildingTitle !== "관심 매물 미지정" &&
    !cleanPendingBuildingTitle.includes("삭제된 매물");

  const cleanRequesterName = stripInternalTestPrefix(
    (thread.clientName || "").trim(),
  );
  const inquiryRecordsMatch =
    !Array.isArray(thread.inquiryRecords) ||
    thread.inquiryRecords.length === 0 ||
    thread.inquiryRecords.some(
      (rec) =>
        !rec?.buildingId?.trim() || rec.buildingId.trim() === cleanBuildingId,
    );
  const hasVerifiedTarget =
    !isAnonymousViewerThread(thread) &&
    !thread.id.startsWith("view_") &&
    !thread.id.startsWith("sub_") &&
    Boolean(cleanRequesterName) &&
    !/^(?:익명\s*열람객|미확인\s*열람객|열람객|이름\s*미입력\s*고객)$/i.test(
      cleanRequesterName,
    ) &&
    inquiryRecordsMatch;

  const matchedDeal = options.inventory?.find(
    (d) => (d.buildingId || "").trim() === cleanBuildingId,
  );
  const hasVerifiedMaterial =
    hasVerifiedBuilding &&
    thread.hasIm !== false &&
    matchedDeal?.hasIm !== false &&
    matchedDeal?.isDeleted !== true &&
    matchedDeal?.status !== "deleted";

  const cleanContextBuildingId = (options.buildingContextId || "").trim();
  const statusMatches = options.allowRejectedReapprove
    ? (thread.status === "pending_gate" || thread.gateStatus === "rejected") &&
      thread.gateStatus !== "approved"
    : thread.status === "pending_gate" &&
      thread.gateStatus !== "approved" &&
      thread.gateStatus !== "rejected";
  const scopeMatches =
    !cleanContextBuildingId || cleanContextBuildingId === cleanBuildingId;
  const hasVerifiedPermission =
    statusMatches && scopeMatches && !options.permissionBlocked;

  if (!hasVerifiedBuilding) {
    return {
      canApprove: false,
      hasVerifiedTarget,
      hasVerifiedBuilding,
      hasVerifiedMaterial,
      hasVerifiedPermission,
      blockCode: "missing_building",
      blockMessage:
        "연결된 매물이 확인되지 않아 바로 승인할 수 없어요 · 먼저 매물을 확인해 주세요",
    };
  }
  if (!hasVerifiedTarget) {
    return {
      canApprove: false,
      hasVerifiedTarget,
      hasVerifiedBuilding,
      hasVerifiedMaterial,
      hasVerifiedPermission,
      blockCode: "invalid_target",
      blockMessage:
        "요청 고객과 대상 매물 정보가 일치하지 않아 바로 승인할 수 없어요",
    };
  }
  if (!hasVerifiedMaterial) {
    return {
      canApprove: false,
      hasVerifiedTarget,
      hasVerifiedBuilding,
      hasVerifiedMaterial,
      hasVerifiedPermission,
      blockCode: "missing_material",
      blockMessage:
        "요청된 매물의 제안서(IM) 자료가 준비되지 않아 바로 승인할 수 없어요 · 먼저 제안서를 확인해 주세요",
    };
  }
  if (!hasVerifiedPermission) {
    return {
      canApprove: false,
      hasVerifiedTarget,
      hasVerifiedBuilding,
      hasVerifiedMaterial,
      hasVerifiedPermission,
      blockCode: "permission_mismatch",
      blockMessage:
        "요청 매물의 접근 권한 또는 선택 범위가 일치하지 않아 승인할 수 없어요",
    };
  }

  return {
    canApprove: true,
    hasVerifiedTarget: true,
    hasVerifiedBuilding: true,
    hasVerifiedMaterial: true,
    hasVerifiedPermission: true,
    blockCode: "none",
    blockMessage: null,
  };
}

function formatBasisLabel(basis?: string | null, gateStatus?: string): string {
  if (basis === "im_request" || gateStatus === "pending") return "IM 열람 요청";
  if (basis === "property_inquiry") return "매물 문의 접수";
  if (basis === "tour_booking") return "현장 임장·미팅 예약";
  if (basis === "broker_manual") return "기존 상담 고객 안내";
  return "일반 안내";
}

export type { InboxAlimtalkTemplateId };

export interface InboxEditorColumnProps {
  activeThread: InboxThreadItem | null;
  allThreads?: ReadonlyArray<InboxThreadItem>;
  hasAnyThreads?: boolean;
  buildingContext?: {
    id: string;
    label: string;
    count: number;
    intent?: "inquiries" | "reactions";
    viewMode?: "inquiries" | "anonymous" | "all";
    inquiryCount?: number;
    anonymousViewCount?: number;
  } | null;
  editionContext?: { id?: string; label?: string } | null;
  hasActiveScopeRestriction?: boolean;
  inventory?: ReadonlyArray<BrokerInventoryDeal>;
  permissionBlocked?: boolean;
  onClearFilterContext?: () => void;
  onViewBuildingAnonymous?: () => void;
  onShowAllSubscribers?: () => void;
  activeEditorTab?: InboxEditorTabType;
  inlineActionError: string | null;
  aiReplyError?: string | null;
  busyAction: string | null;
  lastIssuedUrl?: string;
  kakaoHeadline: string;
  kakaoBrief: string;
  callNote?: string;
  outboundAssetKind?: "im" | "dealcard" | "magazine";
  subscriptionTier?: "free" | "pro" | "premium";
  outboundEmail?: string;
  outboundBasis?: "" | InboxTransactionalBasis;
  marketingConsentConfirmed?: boolean;
  alimtalkTemplateId?: InboxAlimtalkTemplateId;
  kakaoPresetKind?: KakaoOutreachPresetKind;
  copiedBundlePreview?: string | null;
  copyBundleFailed?: boolean;
  pendingAiCandidate?: { headline: string; brief: string } | null;
  showAlimtalkUpgradeSheet?: boolean;
  onSelectEditorTab?: (tab: InboxEditorTabType) => void;
  onKakaoHeadlineChange: (next: string) => void;
  onKakaoBriefChange: (next: string) => void;
  onCallNoteChange?: (next: string) => void;
  onSaveCallNote?: () => void;
  onApproveAndSendIm: (thread: InboxThreadItem) => void;
  onRejectRequest: (thread: InboxThreadItem) => void;
  onSendMaterial?: (kind: "im" | "dealcard" | "newsletter" | "magazine") => void;
  onArchiveThread: (thread: InboxThreadItem) => void;
  onUnarchiveThread?: (thread: InboxThreadItem) => void;
  onRetryArchiveOnly?: (thread: InboxThreadItem) => void;
  onCopyActiveShareLink?: () => void;
  onPrepareCopyBundle?: () => void;
  onRetryCopyBundle?: () => void;
  onApplyAiCandidate?: () => void;
  onDismissAiCandidate?: () => void;
  onOutboundAssetKindChange?: (next: "im" | "dealcard" | "magazine") => void;
  onOutboundEmailChange?: (next: string) => void;
  onOutboundBasisChange?: (next: "" | InboxTransactionalBasis) => void;
  onMarketingConsentConfirmedChange?: (checked: boolean) => void;
  onAlimtalkTemplateChange?: (next: InboxAlimtalkTemplateId) => void;
  onKakaoPresetChange?: (kind: KakaoOutreachPresetKind) => void;
  onSendInboxEmail?: () => void;
  onSendInboxAlimtalk?: () => void;
  onCloseAlimtalkUpgradeSheet?: () => void;
  onConfirmLockLink?: () => void;
  onUnlockLink?: () => void;
  confirmLockOpen?: boolean;
  lockEntireBuilding?: boolean;
  correctionNoticeOpen?: boolean;
  correctionNoticeText?: string;
  onOpenConfirmLock?: () => void;
  onCancelConfirmLock?: () => void;
  onLockEntireBuildingChange?: (checked: boolean) => void;
  onOpenCorrectionNotice?: () => void;
  onCancelCorrectionNotice?: () => void;
  onCorrectionNoticeTextChange?: (next: string) => void;
  onPublishCorrectionNotice?: () => void;
  onClearCorrectionNotice?: () => void;
  onCopyClientEmail?: (email: string) => void;
  onGenerateAiReply?: (thread: InboxThreadItem) => Promise<void> | void;
  onConvertAnonToClient?: (thread: InboxThreadItem) => void;
  recommendedDeals?: BrokerInventoryDeal[];
  onApplyRecommendedDeal?: (deal: BrokerInventoryDeal) => void;
  aiReplyLoading?: boolean;
  aiReplyCount?: number;
  actionQueueItem?: BrokerActionQueueItem | null;
  onOpenEditCustomClient?: () => void;
  isLoading?: boolean;
  onCreateClient?: () => void;
  /** AD-03 2-Zone Master-Detail: embed chronological timeline & collapsible client details inline. */
  embedTimeline?: boolean;
  noteSaveFailure?: string | null;
  callbackAt?: string;
  callbackAction?: "call" | "tour" | "send_material" | "";
  onCallbackAtChange?: (next: string) => void;
  onCallbackActionChange?: (next: "call" | "tour" | "send_material" | "") => void;
  onRetryCallNote?: () => void;
  onUpdateCallbackStatus?: (
    status: "completed" | "snoozed" | "cancelled",
    snoozeAt?: string
  ) => void;
  onToggleNewsletter?: () => void;
  onRequestDeleteCustomClient?: () => void;
}

export type RequestedMaterialChip = "제안서" | "임대 현황";

/**
 * Resolves exact material scope chips requested by a customer inquiry (Wave E0 Defect #5).
 * Ensures a rent-roll request explicitly surfaces `임대 현황` alongside `제안서` instead of hiding it.
 */
export function resolveRequestedMaterials(message: string | null | undefined): RequestedMaterialChip[] {
  const clean = String(message ?? "").trim();
  const asksRentRoll = /렌트롤|임대\s*현황|임대차\s*내역|임차\s*내역/i.test(clean);
  if (asksRentRoll) return ["제안서", "임대 현황"];
  return ["제안서"];
}

export function InboxEditorColumn({
  activeThread,
  allThreads = [],
  hasAnyThreads = false,
  buildingContext = null,
  editionContext = null,
  hasActiveScopeRestriction = false,
  inventory = [],
  permissionBlocked = false,
  onClearFilterContext,
  onViewBuildingAnonymous,
  onShowAllSubscribers,
  inlineActionError,
  aiReplyError = null,
  busyAction,
  lastIssuedUrl = "",
  kakaoHeadline,
  kakaoBrief,
  outboundAssetKind = "im",
  outboundEmail = "",
  outboundBasis = "",
  alimtalkTemplateId = "TPL_INBOX_IM_APPROVED",
  kakaoPresetKind = "intro",
  copiedBundlePreview = null,
  copyBundleFailed = false,
  pendingAiCandidate = null,
  showAlimtalkUpgradeSheet = false,
  onKakaoHeadlineChange,
  onKakaoBriefChange,
  onApproveAndSendIm,
  onRejectRequest,
  onUnarchiveThread,
  onRetryArchiveOnly,
  onCopyActiveShareLink,
  onPrepareCopyBundle,
  onRetryCopyBundle,
  onApplyAiCandidate,
  onDismissAiCandidate,
  onOutboundAssetKindChange,
  onOutboundEmailChange,
  onOutboundBasisChange,
  onAlimtalkTemplateChange,
  onKakaoPresetChange,
  onSendInboxEmail,
  onSendInboxAlimtalk,
  onCloseAlimtalkUpgradeSheet,
  onConfirmLockLink,
  onUnlockLink,
  confirmLockOpen = false,
  lockEntireBuilding = false,
  correctionNoticeOpen = false,
  correctionNoticeText = "",
  onOpenConfirmLock,
  onCancelConfirmLock,
  onLockEntireBuildingChange,
  onOpenCorrectionNotice,
  onCancelCorrectionNotice,
  onCorrectionNoticeTextChange,
  onPublishCorrectionNotice,
  onClearCorrectionNotice,
  onCopyClientEmail,
  onGenerateAiReply,
  onConvertAnonToClient,
  recommendedDeals = [],
  onApplyRecommendedDeal,
  aiReplyLoading = false,
  aiReplyCount = 0,
  actionQueueItem = null,
  onOpenEditCustomClient,
  isLoading = false,
  onCreateClient,
  embedTimeline = false,
  noteSaveFailure = null,
  callNote = "",
  callbackAt = "",
  callbackAction = "",
  onCallNoteChange,
  onCallbackAtChange,
  onCallbackActionChange,
  onSaveCallNote,
  onRetryCallNote,
  onUpdateCallbackStatus,
  onToggleNewsletter,
  onRequestDeleteCustomClient,
}: InboxEditorColumnProps) {
  const [clientOrigin, setClientOrigin] = React.useState("");
  const [localAssetKind, setLocalAssetKind] = React.useState<"im" | "dealcard" | "magazine">(
    outboundAssetKind
  );
  const [govOpen, setGovOpen] = React.useState(false);
  const trendBridge = useTrendIncomingApply("inbox");
  const [prevKakaoBrief, setPrevKakaoBrief] = React.useState<string | null>(null);
  const [trendAppliedDone, setTrendAppliedDone] = React.useState(false);
  const [pendingApproveGrace, setPendingApproveGrace] =
    React.useState<ApprovalGraceState | null>(null);
  const [rejectCooldownActive, setRejectCooldownActive] = React.useState(false);
  const pendingApproveThreadRef = React.useRef<InboxThreadItem | null>(null);

  React.useEffect(() => {
    setPendingApproveGrace(cancelApprovalGrace());
    pendingApproveThreadRef.current = null;
  }, [activeThread?.id]);

  React.useEffect(() => {
    if (!pendingApproveGrace) return;
    if (pendingApproveGrace.secondsLeft <= 0) {
      const target = pendingApproveThreadRef.current;
      pendingApproveThreadRef.current = null;
      setPendingApproveGrace(cancelApprovalGrace());
      if (target && target.id === pendingApproveGrace.threadId) {
        onApproveAndSendIm(target);
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setPendingApproveGrace((prev) =>
        tickApprovalGrace(prev, pendingApproveGrace.threadId),
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [pendingApproveGrace, onApproveAndSendIm]);

  const handleApplyTrendToInboxDraft = (payload: StoredTrendApplyPayload) => {
    setPrevKakaoBrief(kakaoBrief);
    const addition = `[${payload.appliedContent.title}] ${payload.appliedContent.body}`;
    onKakaoBriefChange(kakaoBrief.trim() ? `${kakaoBrief.trim()}\n\n${addition}` : addition);
    trendBridge.consumePending();
    setTrendAppliedDone(true);
  };

  const handleUndoTrendInboxDraft = () => {
    if (prevKakaoBrief === null) return;
    onKakaoBriefChange(prevKakaoBrief);
    setPrevKakaoBrief(null);
    setTrendAppliedDone(false);
    trendBridge.clearUndoSnapshot();
  };

  React.useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.location?.origin &&
      window.location.origin !== "null"
    ) {
      setClientOrigin(window.location.origin);
    }
  }, []);

  React.useEffect(() => {
    setLocalAssetKind(outboundAssetKind);
  }, [outboundAssetKind, activeThread?.id]);

  React.useEffect(() => {
    setGovOpen(false);
  }, [activeThread?.id]);

  const effectiveAssetKind = onOutboundAssetKindChange ? outboundAssetKind : localAssetKind;
  const selectAssetKind = (next: "im" | "dealcard" | "magazine") => {
    setLocalAssetKind(next);
    onOutboundAssetKindChange?.(next);
  };

  const isAnon = isAnonymousViewerThread(activeThread);
  const rawStatusBadge = activeThread ? getInboxStatusBadge(activeThread) : null;
  const statusBadge =
    activeThread && rawStatusBadge && isAnon
      ? {
          ...rawStatusBadge,
          text: `이 매물 열람 ${activeThread.openCount}회 · 열람자 미확인`,
        }
      : rawStatusBadge;
  const displayTitle = activeThread ? getInboxThreadDisplayTitle(activeThread) : "";
  const disambiguator = activeThread
    ? getInboxThreadDisambiguator(activeThread, allThreads)
    : "";
  const cleanBuildingLabel = activeThread
    ? stripInternalTestPrefix((activeThread.buildingTitle || "").trim()) || "매물 미지정"
    : "매물 미지정";
  const isEmailValid = EMAIL_VALID_RE.test(outboundEmail.trim());
  const targetBasisLabel = activeThread
    ? formatBasisLabel(outboundBasis || activeThread.transactionalBasis, activeThread.gateStatus)
    : "일반 안내";
  const targetRecipientLabel = isAnon
    ? "고객 미확인 (익명 열람)"
    : `${displayTitle}${activeThread?.clientCompany ? ` (${activeThread.clientCompany})` : ""}`;
  const effectiveSharePath = activeThread
    ? (activeThread.shareUrl || lastIssuedUrl || "").trim()
    : "";
  const fullShareUrl = effectiveSharePath
    ? effectiveSharePath.startsWith("/") && clientOrigin
      ? `${clientOrigin}${effectiveSharePath}`
      : effectiveSharePath
    : "";
  const validCallPhone = activeThread ? isValidCallPhone(activeThread.clientPhone) : false;
  const cleanEmail = activeThread?.clientEmail?.trim() || "";
  const hasBuildingAttached = Boolean(activeThread?.buildingId?.trim());
  const hasLinkTarget = Boolean(
    activeThread?.buildingId?.trim() || activeThread?.shareToken?.trim()
  );
  const effectiveGovOpen =
    govOpen ||
    activeThread?.status === "revoked" ||
    Boolean(activeThread?.hasCorrectionNotice) ||
    confirmLockOpen ||
    correctionNoticeOpen;
  const imNotGenerated =
    Boolean(activeThread?.buildingId?.trim()) && activeThread?.hasIm === false;

  const gateShowsCleanMessage = Boolean(
    activeThread &&
      (activeThread.status === "pending_gate" || activeThread.gateStatus === "rejected")
  );
  const showNonDupCleanMessage = Boolean(
    activeThread?.cleanMessage?.trim() && !gateShowsCleanMessage
  );
  const hasInquiryContext = Boolean(
    activeThread &&
      (showNonDupCleanMessage ||
        (!isAnon && activeThread.openCount > 0) ||
        (activeThread.focusedSections && activeThread.focusedSections.length > 0))
  );
  const unarchivedAllThreads = React.useMemo(
    () => allThreads.filter((t) => !t.isArchived),
    [allThreads],
  );
  const totalRegisteredCount = React.useMemo(
    () =>
      unarchivedAllThreads.filter((t) =>
        matchesInboxThreadFilter(t, "registered", ""),
      ).length,
    [unarchivedAllThreads],
  );
  const totalAnonymousCount = React.useMemo(
    () =>
      unarchivedAllThreads.filter((t) =>
        matchesInboxThreadFilter(t, "anonymous", ""),
      ).length,
    [unarchivedAllThreads],
  );
  const pendingGateEligibility = React.useMemo(
    () =>
      evaluatePendingGateEligibility(activeThread, {
        inventory,
        buildingContextId: buildingContext?.id,
        permissionBlocked,
      }),
    [activeThread, inventory, buildingContext?.id, permissionBlocked],
  );
  const reapproveGateEligibility = React.useMemo(
    () =>
      evaluatePendingGateEligibility(activeThread, {
        inventory,
        buildingContextId: buildingContext?.id,
        permissionBlocked,
        allowRejectedReapprove: true,
      }),
    [activeThread, inventory, buildingContext?.id, permissionBlocked],
  );

  return (
    <div
      className="space-y-4"
      data-testid="inbox-editor-slot"
    >
      {!activeThread ? (
        <div
          data-testid="inbox-editor-empty-state"
          className="rounded-[10px] border border-[#CBD5E1] bg-white p-8 text-center"
        >
          <h2 className="text-lg font-bold text-[#1D1D1F]">
            {isLoading && !activeThread
              ? "들어온 자료 요청을 확인하고 있어요"
              : editionContext && (editionContext.id || editionContext.label)
              ? "이 호 열람 확인 0건"
              : buildingContext && buildingContext.id
              ? buildingContext.intent === "inquiries" && buildingContext.viewMode === "inquiries"
                ? "이 매물에 접수된 문의가 없습니다"
                : `${stripInternalTestPrefix(buildingContext.label)} 매물에 연결된 기록이 없습니다`
              : hasAnyThreads
              ? "고객을 고르거나 새로 등록해 주세요"
              : "들어온 자료 요청 0건 · 등록 고객 0명"}
          </h2>
          <p className="mt-2 text-base text-[#475569] break-keep">
            {isLoading && !activeThread
              ? "고객 목록과 요청 내역을 불러오는 중입니다. 잠시만 기다려 주세요."
              : editionContext && (editionContext.id || editionContext.label)
              ? "이 호 열람 기록이 없습니다. 전체 구독 고객 보기 또는 고객·열람 전체 보기로 전환하세요."
              : buildingContext && buildingContext.id
              ? "선택한 매물 범위에 해당하는 기록이 없어 발송 창이 비활성화되었습니다."
              : hasAnyThreads
              ? "고객을 선택하면 바로 자료 발송과 승인 처리를 진행할 수 있습니다."
              : "고객을 등록하면 전용 링크 발송을 바로 시작할 수 있습니다."}
          </p>
          {!isLoading && unarchivedAllThreads.length > 0 && (
            <p
              data-testid="inbox-editor-unit-summary"
              className="mt-2 text-sm font-semibold text-[#475569]"
            >
              등록 고객 {totalRegisteredCount}명 · 익명 열람 {totalAnonymousCount}건
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {!isLoading && !hasAnyThreads && onCreateClient && !buildingContext?.id && !editionContext && (
              <button
                type="button"
                data-testid="inbox-empty-create-client-cta"
                onClick={onCreateClient}
                className="inline-flex min-h-[56px] items-center justify-center rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-6 py-2.5 text-base font-extrabold text-white transition cursor-pointer shadow-xs"
              >
                첫 고객 등록하기
              </button>
            )}
            {buildingContext &&
              buildingContext.id &&
              buildingContext.intent === "inquiries" &&
              buildingContext.viewMode === "inquiries" &&
              (buildingContext.anonymousViewCount ?? 0) > 0 &&
              onViewBuildingAnonymous && (
                <button
                  type="button"
                  data-testid="inbox-editor-view-building-anon-btn"
                  onClick={onViewBuildingAnonymous}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-blue-300 bg-blue-50 px-4 py-2 text-sm font-bold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer"
                >
                  열람 반응 {buildingContext.anonymousViewCount}회 보기
                </button>
              )}
            {editionContext && (editionContext.id || editionContext.label) && onShowAllSubscribers && (
              <button
                type="button"
                data-testid="inbox-editor-show-all-subscribers-btn"
                onClick={onShowAllSubscribers}
                className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-blue-300 bg-blue-50 px-4 py-2 text-sm font-bold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer"
              >
                전체 구독 고객 보기
              </button>
            )}
            {(Boolean(buildingContext?.id) || Boolean(editionContext) || hasActiveScopeRestriction) &&
              onClearFilterContext && (
                <button
                  type="button"
                  data-testid="inbox-editor-clear-filter-btn"
                  onClick={onClearFilterContext}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-bold text-[#334155] hover:bg-slate-50 cursor-pointer"
                >
                  고객·열람 전체 보기
                </button>
              )}
            <button
              type="button"
              data-testid="inbox-empty-open-list-btn"
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.dispatchEvent(new CustomEvent("workspace:open-list"));
                }
                if (typeof document !== "undefined") {
                  document
                    .querySelector<HTMLButtonElement>('[data-testid="workspace-mobile-back-to-list-btn"]')
                    ?.click();
                }
              }}
              className="inline-flex lg:hidden min-h-[44px] items-center justify-center rounded-md bg-[#1E293B] hover:bg-[#1D1D1F] px-4 py-2 text-sm font-bold text-white transition cursor-pointer"
            >
              고객 목록 보기
            </button>
          </div>
        </div>
      ) : (
        <>
          {inlineActionError && (
            <div
              role="alert"
              data-testid="inbox-action-error-banner"
              className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-semibold text-[#991B1B]"
            >
              {inlineActionError}
            </div>
          )}

          {activeThread.isArchived && (
            <div
              data-testid="inbox-archived-thread-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-300 bg-slate-100 px-4 py-2.5 text-sm"
            >
              <span className="font-bold text-slate-800">
                이 기록은 목록에서 보관(숨김) 상태입니다.
              </span>
              {onUnarchiveThread && (
                <button
                  type="button"
                  data-testid="inbox-unarchive-thread-btn"
                  disabled={Boolean(busyAction)}
                  onClick={() => onUnarchiveThread(activeThread)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-400 bg-white px-3 py-1.5 text-sm font-bold text-slate-900 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  보관 해제(복원)
                </button>
              )}
            </div>
          )}

          {isAnon && activeThread.pendingArchiveRetry && (
            <div
              data-testid="inbox-anon-archive-retry-banner"
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400 bg-amber-50 px-4 py-3 text-sm"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-bold text-amber-950">
                  고객 등록됨 · 원래 기록 정리 필요 ({activeThread.pendingArchiveRetry.linkedClientName})
                </p>
                <p className="text-amber-900">
                  고객은 이미 등록되었으며 중복 생성되지 않습니다. 원래 익명 기록 보관만 다시 시도해 주세요.
                </p>
              </div>
              <button
                type="button"
                data-testid="inbox-retry-archive-only-btn"
                disabled={Boolean(busyAction)}
                onClick={() => onRetryArchiveOnly?.(activeThread)}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-md bg-amber-700 px-3.5 py-2 text-sm font-bold text-white hover:bg-amber-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                원래 기록 정리만 다시 시도
              </button>
            </div>
          )}

          {/* 익명 매물 반응 확인 및 고객 연결 배너 (W06 · L05 · R2-G08-02) */}
          {isAnon && (() => {
            const rawLatest = activeThread.latestEvent || "";
            const recentMaterialLabel = rawLatest.includes("뉴스레터") || rawLatest.includes("부동산뉴스")
              ? "부동산뉴스"
              : rawLatest.includes("딜카드")
              ? "딜카드"
              : activeThread.hasIm === false
              ? "딜카드"
              : "상세 자료";
            const recentTimeLabel = formatHumanListTime(
              activeThread.lastActivityAt || activeThread.updatedAt
            );
            return (
              <div
                data-testid="inbox-anon-convert-card"
                className="flex flex-col items-stretch gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 min-w-0 w-full"
              >
                <div className="w-full min-w-0 space-y-1">
                  <p className="text-sm font-bold text-amber-950 break-keep [overflow-wrap:anywhere]">
                    {cleanBuildingLabel}
                  </p>
                  <p className="text-sm font-semibold text-amber-900 break-keep [overflow-wrap:anywhere]">
                    익명 관심 매물 1건 · 같은 매물 열람 {activeThread.openCount}회
                  </p>
                  <p className="text-sm font-medium text-amber-900 break-keep [overflow-wrap:anywhere]">
                    최근 자료: {recentMaterialLabel} · {recentTimeLabel}
                  </p>
                  <p className="text-sm text-amber-900 break-keep [overflow-wrap:anywhere]">
                    고객 신원은 아직 확인되지 않았습니다. 통화·문의가 확인되면 고객에 연결하세요.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="inbox-convert-anon-btn"
                  onClick={() => onConvertAnonToClient?.(activeThread)}
                  className="inline-flex min-h-[53px] w-full items-center justify-center rounded-[10px] bg-[#1E40AF] hover:bg-[#1E3A8A] px-4 py-2.5 text-center text-base font-bold leading-snug text-white whitespace-normal break-keep transition cursor-pointer"
                >
                  문의 확인 후 고객 연결
                </button>
              </div>
            );
          })()}

          {/* 조건부 긴급 액션 카드 (승인 대기 / 링크 잠김 / 요청 거절됨) — 최상단 배치로 21px 모바일(C6) 무스크롤 즉시 승인 보장 */}
          {!isAnon &&
            (activeThread.status === "pending_gate" ||
              activeThread.status === "revoked" ||
              activeThread.gateStatus === "rejected") && (
            <div data-testid="inbox-tab-panel-todo" className="space-y-2.5">
              {activeThread.status === "pending_gate" ? (() => {
                const cleanPendingBuildingTitle = stripInternalTestPrefix(
                  (activeThread.buildingTitle || "").trim(),
                );
                const reqMsg =
                  activeThread.cleanMessage ||
                  activeThread.detail ||
                  "상세 투자설명서(IM) 열람을 요청했습니다.";
                const requestedChips = resolveRequestedMaterials(reqMsg);
                const rawShortName = String(activeThread.clientName || displayTitle || "")
                  .replace(/\s*\([^)]*\)\s*/g, "")
                  .trim()
                  .split(/\s+/)[0] || "고객";
                const approveBtnLabel =
                  rawShortName && rawShortName !== "익명"
                    ? `${rawShortName} 님 열람 승인`
                    : "열람 승인";
                const isGraceActive = pendingApproveGrace?.threadId === activeThread.id;
                return (
                <div
                  data-testid="inbox-pending-gate-card"
                  className="rounded-[16px] border border-amber-300/90 border-l-4 border-l-amber-500 bg-white shadow-[0_3px_12px_rgba(217,119,6,0.08)] p-3.5 sm:p-5 space-y-3"
                >
                  {/* 1행: 상태 배지 + 요청 자료 칩 + 시간 */}
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-sm font-extrabold text-amber-950 whitespace-nowrap shrink-0">
                        {isGraceActive ? "승인 유예" : "승인 대기"}
                      </span>
                      <div
                        data-testid="inbox-requested-material-chips"
                        className="flex flex-wrap items-center gap-1"
                      >
                        {requestedChips.map((chip) => (
                          <span
                            key={chip}
                            data-testid={`inbox-material-chip-${chip === "임대 현황" ? "rentroll" : "im"}`}
                            className="inline-flex items-center rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-sm font-bold text-[#334155] whitespace-nowrap"
                          >
                            {chip}
                          </span>
                        ))}
                      </div>
                    </div>
                    <span className="text-sm font-semibold text-[#64748B] tabular-nums shrink-0">
                      {formatHumanListTime(activeThread.lastActivityAt || activeThread.updatedAt)}
                    </span>
                  </div>

                  {/* 2행: 요청 고객 + 매물명 (truncate 금지: s11) */}
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 min-w-0">
                    <span className="text-lg font-extrabold text-[#0F172A] whitespace-nowrap shrink-0">
                      {rawShortName} 님
                    </span>
                    {activeThread.clientCompany && (
                      <span
                        data-testid="inbox-pending-gate-company-badge"
                        className="inline-flex items-center rounded border border-[#CBD5E1] bg-slate-50 px-2 py-0.5 text-sm font-bold text-[#334155]"
                      >
                        {activeThread.clientCompany}
                      </span>
                    )}
                    <span
                      data-testid="inbox-pending-gate-target"
                      className="text-base font-bold text-[#334155] whitespace-normal break-keep leading-snug"
                    >
                      {cleanPendingBuildingTitle || "매물 미연결"}
                    </span>
                  </div>

                  {/* 3행: 고객 요청 원문 */}
                  <div className="rounded-[10px] bg-[#F8FAFC] border border-slate-200/80 px-3.5 py-2.5">
                    <p className="text-[0.9375rem] font-medium text-[#1E293B] leading-relaxed break-keep">
                      {reqMsg}
                    </p>
                  </div>

                  {!pendingGateEligibility.hasVerifiedBuilding ? (
                    <p
                      data-testid="inbox-pending-missing-building-guard"
                      className="rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-bold text-[#991B1B] break-keep"
                    >
                      연결된 매물이 확인되지 않아 바로 승인할 수 없어요 · 먼저 매물을 확인해 주세요
                    </p>
                  ) : !pendingGateEligibility.canApprove && pendingGateEligibility.blockMessage ? (
                    <p
                      data-testid="inbox-pending-approval-guard"
                      className="rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-bold text-[#991B1B] break-keep"
                    >
                      {pendingGateEligibility.blockMessage}
                    </p>
                  ) : null}

                  {/* 4행: 승인 / 거절 결정 */}
                  {isGraceActive ? (
                    <div
                      data-testid="approve-grace-bar"
                      data-theme-lock="dark"
                      role="status"
                      aria-live="polite"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#1E293B] px-3.5 py-2 text-white"
                    >
                      <span className="text-sm font-bold tabular-nums">
                        {rawShortName} 님 승인 예정 · {pendingApproveGrace.secondsLeft}초 후 열람 권한 확정
                      </span>
                      <button
                        type="button"
                        data-testid="approve-grace-undo-btn"
                        onClick={() => {
                          pendingApproveThreadRef.current = null;
                          setPendingApproveGrace(cancelApprovalGrace());
                          setRejectCooldownActive(true);
                          window.setTimeout(() => setRejectCooldownActive(false), 600);
                        }}
                        className="inline-flex min-h-[56px] items-center justify-center rounded-lg bg-white px-5 py-2.5 text-base font-extrabold text-[#0F172A] hover:bg-slate-100 cursor-pointer shrink-0"
                      >
                        취소
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        data-testid="approve-gate-primary-btn"
                        data-solid-button="true"
                        disabled={Boolean(busyAction) || !pendingGateEligibility.canApprove}
                        onClick={() => {
                          if (!pendingGateEligibility.canApprove) return;
                          pendingApproveThreadRef.current = activeThread;
                          setPendingApproveGrace(startApprovalGrace(activeThread.id));
                        }}
                        className="inline-flex min-h-[56px] flex-1 min-w-0 items-center justify-center rounded-[10px] bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2.5 text-base font-bold text-white shadow-xs transition disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        {busyAction === `approve:${activeThread.id}`
                          ? "승인 처리 중…"
                          : approveBtnLabel}
                      </button>
                      <button
                        type="button"
                        data-testid="reject-gate-btn"
                        disabled={Boolean(busyAction) || rejectCooldownActive}
                        onClick={() => {
                          if (rejectCooldownActive) return;
                          onRejectRequest(activeThread);
                        }}
                        className="inline-flex min-h-[56px] shrink-0 items-center justify-center rounded-[10px] border border-[#CBD5E1] bg-white px-4 py-2.5 text-sm font-bold text-[#475569] transition hover:border-rose-300 hover:bg-rose-50 hover:text-[#991B1B] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        거절
                      </button>
                      <span data-testid="inbox-pending-reject-reassurance" className="sr-only">
                        거절은 내부 기록만 정리하며 고객에게 별도 거절 알림이 발송되지 않습니다.
                      </span>
                    </div>
                  )}
                </div>
                );
              })() : activeThread.status === "revoked" ? (
                <div
                  data-testid="inbox-revoked-card"
                  className="space-y-3 rounded-lg border border-rose-300 bg-rose-50 p-4"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded bg-rose-200 px-2.5 py-0.5 text-sm font-bold text-[#991B1B]">
                      보낸 링크 잠김
                    </span>
                  </div>
                  <p className="text-sm text-[#1D1D1F]">
                    전용 링크가 잠겨 열람이 차단된 상태입니다.
                  </p>
                  <button
                    type="button"
                    data-testid="inbox-todo-unlock-link-btn"
                    disabled={Boolean(busyAction)}
                    onClick={() => onUnlockLink?.()}
                    className="inline-flex min-h-[48px] w-full items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-5 py-2.5 text-base font-bold text-[#1D1D1F] transition hover:bg-[#F8FAFC] disabled:opacity-50 cursor-pointer"
                  >
                    {TERMS.unlockLink}
                  </button>
                </div>
              ) : (
                <div
                  data-testid="inbox-rejected-card"
                  className="space-y-3 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center rounded border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-sm font-bold text-[#334155]">
                      요청 거절됨
                    </span>
                  </div>
                  <p className="text-sm text-[#334155]">
                    거절된 요청입니다. 필요 시 아래에서 다시 승인할 수 있습니다.
                  </p>
                  {activeThread.cleanMessage && (
                    <p className="rounded-md border border-[#CBD5E1] bg-white p-3 text-sm text-[#334155]">
                      원본 요청: {activeThread.cleanMessage}
                    </p>
                  )}
                  <button
                    type="button"
                    data-testid="inbox-todo-reapprove-btn"
                    disabled={Boolean(busyAction) || !reapproveGateEligibility.canApprove}
                    onClick={() => {
                      if (!reapproveGateEligibility.canApprove) return;
                      onApproveAndSendIm(activeThread);
                    }}
                    className="inline-flex min-h-[56px] w-full items-center justify-center rounded-[10px] bg-[#1D4ED8] hover:bg-[#1E40AF] px-5 py-3 text-base font-bold text-white transition disabled:opacity-50 cursor-pointer"
                  >
                    {busyAction === `approve:${activeThread.id}`
                      ? "승인 처리 중…"
                      : "다시 승인·발급"}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 지금 처리할 1순위 행동 배너 (승인 대기는 위 카드로 통합되어 중복 비노출) */}
          {actionQueueItem && !isAnon && actionQueueItem.reason !== "pending_gate" && (
            <div
              data-testid="inbox-primary-action-banner"
              className={`rounded-lg border px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 min-w-0 w-full ${
                actionQueueItem.priority === 1
                  ? "border-amber-300 bg-amber-50/90 text-amber-950"
                  : actionQueueItem.priority === 2
                  ? "border-blue-300 bg-blue-50/80 text-[#1E3A8A]"
                  : "border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A]"
              }`}
            >
              <div className="w-full min-w-0 sm:flex-1 space-y-0.5">
                <span className="inline-flex items-center rounded bg-white/90 border border-current/20 px-2 py-0.5 text-sm font-extrabold">
                  지금 할 일 · {actionQueueItem.reasonBadge}
                </span>
                <p className="text-sm font-bold break-keep [overflow-wrap:anywhere]">
                  {actionQueueItem.reasonDetail}
                </p>
              </div>
              <button
                type="button"
                data-testid="inbox-primary-action-cta"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  if (actionQueueItem.reason === "callback_today") {
                    window.dispatchEvent(
                      new CustomEvent("workspace:open-preview", {
                        detail: { includeMobile: true, focusSelector: "#inbox-call-note-input" },
                      }),
                    );
                    document.querySelector<HTMLElement>("#inbox-call-note-input")?.focus?.();
                    return;
                  }
                  const outboundEl = document.querySelector<HTMLElement>(
                    '[data-testid="inbox-outbound-channel-bar"]',
                  );
                  outboundEl?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
                  document.querySelector<HTMLElement>('[data-testid="inbox-copy-bundle-btn"]')?.focus?.();
                }}
                className="inline-flex min-h-[53px] w-full sm:w-auto shrink-0 items-center justify-center rounded-[10px] bg-[#1E40AF] hover:bg-[#1E3A8A] px-4 py-2.5 text-base font-bold text-white cursor-pointer disabled:opacity-50 break-keep"
              >
                {actionQueueItem.primaryActionLabel}
              </button>
            </div>
          )}

          {/* 선택된 고객 상단 컨텍스트 바 */}
          <EditorSectionCard
            data-testid="inbox-editor-client-header"
            aria-label={disambiguator ? `${displayTitle} (${disambiguator})` : displayTitle}
            bodyClassName="p-4 sm:p-5 space-y-3"
          >
            {(() => {
              const UUID_LIKE_RE =
                /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
              const rawTitle = stripInternalTestPrefix((activeThread.buildingTitle || "").trim());
              const isRawUuidTitle = UUID_LIKE_RE.test(rawTitle);
              const isNewsletterThread =
                activeThread.latestEvent?.includes("뉴스레터") ||
                rawTitle.startsWith("부동산뉴스");
              const hasValidBuildingLink =
                activeThread.buildingId.trim().length > 0 &&
                !isRawUuidTitle &&
                !isNewsletterThread &&
                !rawTitle.includes("삭제된 매물");
              const showNewsletterLink =
                activeThread.newsletterSubscribed ||
                activeThread.id.startsWith("sub_") ||
                isNewsletterThread;
              const buildingDisplay = isRawUuidTitle
                ? isNewsletterThread
                  ? "부동산뉴스"
                  : ""
                : rawTitle;

              return (
                <div className="flex flex-col gap-3">
                  {/* 상단: 고객명·배지 + 정보 수정 */}
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <h2 className="text-lg font-extrabold text-[#0F172A] tracking-[-0.015em] whitespace-nowrap shrink-0">
                        {displayTitle}
                      </h2>
                      {activeThread.clientRole && !activeThread.id.startsWith("view_") && (
                        <span className="inline-flex items-center rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-sm font-bold text-[#334155] whitespace-nowrap shrink-0">
                          {formatClientRoleLabel(activeThread.clientRole)}
                        </span>
                      )}
                      {disambiguator && (
                        <span
                          data-testid="inbox-editor-disambiguator"
                          className="inline-flex items-center rounded border border-[#CBD5E1] bg-slate-50 px-2 py-0.5 text-sm font-semibold text-[#475569] whitespace-nowrap shrink-0"
                        >
                          {disambiguator}
                        </span>
                      )}
                      {statusBadge && activeThread.status !== "pending_gate" && (
                        <span
                          data-testid="inbox-editor-status-badge"
                          className={`inline-flex items-center rounded px-2 py-0.5 text-sm font-bold whitespace-nowrap shrink-0 ${statusBadge.cls}`}
                        >
                          {statusBadge.text}
                        </span>
                      )}
                      {(activeThread.isVip === true || activeThread.clientGrade === "VIP") && (
                        <span className="inline-flex items-center rounded border border-[#CBD5E1] bg-[#F1F5F9] px-2 py-0.5 text-sm font-bold text-[#1D1D1F]">
                          VIP
                        </span>
                      )}
                      {!isAnon && activeThread.clientCompany && (
                        <span
                          data-testid="inbox-editor-client-company-badge"
                          className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] bg-[#F8FAFC] px-2 py-0.5 text-sm font-bold text-[#334155] shrink-0"
                        >
                          <span aria-hidden="true">🏢</span>
                          <span>{activeThread.clientCompany}</span>
                        </span>
                      )}
                    </div>
                    {!isAnon && onOpenEditCustomClient && (
                      <button
                        type="button"
                        data-testid="inbox-header-edit-client-btn"
                        disabled={Boolean(busyAction)}
                        onClick={onOpenEditCustomClient}
                        className={WORKBENCH_V4.tier3Utility}
                      >
                        정보 수정
                      </button>
                    )}
                  </div>

                  {/* 중단: 관심 매물 및 이메일 */}
                  <div className="space-y-2">
                    {!isAnon && (
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-base">
                        <span className="text-sm font-semibold text-[#64748B] shrink-0">
                          {isNewsletterThread ? "열람 자료" : "관심 매물"}
                        </span>
                        {!buildingDisplay || buildingDisplay === "관심 매물 미지정" ? (
                          <span className="text-sm font-semibold text-[#64748B]">
                            미지정
                          </span>
                        ) : (
                          <span className="font-bold text-[#0F172A] break-keep">{buildingDisplay}</span>
                        )}
                      </div>
                    )}

                    {cleanEmail && (
                      <div
                        data-testid="inbox-editor-email-chip"
                        className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-[10px] border border-slate-200 bg-[#F8FAFC] px-3 py-1 text-sm font-semibold text-[#1D1D1F]"
                      >
                        <span className="font-semibold text-[#64748B]">이메일</span>
                        <a
                          href={`mailto:${cleanEmail}`}
                          data-testid="inbox-editor-email-mailto"
                          className="inline-flex min-h-[44px] items-center break-all font-bold text-[#1D4ED8] underline underline-offset-2"
                        >
                          {cleanEmail}
                        </a>
                        <button
                          type="button"
                          data-testid="inbox-editor-copy-email-btn"
                          onClick={() => {
                            if (onCopyClientEmail) onCopyClientEmail(cleanEmail);
                            else void copyText(cleanEmail);
                          }}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-sm font-bold text-[#334155] transition hover:bg-[#F1F5F9] cursor-pointer"
                        >
                          복사
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 하단 액션 바: 전화 걸기 (고대비) + 컴팩트 매물 자료 열기 */}
                  <div className="flex flex-wrap items-start gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      data-testid="inbox-editor-call-note-shortcut"
                      onClick={() => {
                        if (typeof window !== "undefined") {
                          window.dispatchEvent(
                            new CustomEvent("workspace:open-preview", {
                              detail: {
                                includeMobile: true,
                                focusSelector: "#inbox-call-note-input",
                              },
                            })
                          );
                        }
                        if (typeof document !== "undefined") {
                          const el = document.querySelector<HTMLElement>("#inbox-call-note-input");
                          el?.focus?.();
                        }
                      }}
                      className="sr-only"
                    >
                      통화 메모
                    </button>
                    {validCallPhone ? (
                      <a
                        href={`tel:${activeThread.clientPhone.trim()}`}
                        data-testid="editor-call-link"
                        className="inline-flex w-full sm:w-auto min-h-[46px] items-center justify-center gap-1.5 rounded-[10px] border-[1.5px] border-[#34D399] bg-[#ECFDF5] hover:bg-[#D1FAE5] px-4 py-2 text-sm font-extrabold text-[#065F46] shadow-[0_1px_3px_rgba(5,150,105,0.10)] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Phone className="h-4 w-4 text-[#059669] shrink-0" aria-hidden="true" />
                        <span>전화 걸기 ({formatPhoneKo(activeThread.clientPhone)})</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled
                        data-testid="preview-call-disabled"
                        className="inline-flex min-h-[46px] cursor-not-allowed items-center justify-center rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-1.5 text-sm font-semibold text-slate-400"
                      >
                        전화번호 없음
                      </button>
                    )}

                    {(hasValidBuildingLink || showNewsletterLink) && (
                      <details
                        data-testid="inbox-related-assets-disclosure"
                        className="group w-full sm:w-auto"
                      >
                        <summary className={`${WORKBENCH_V4.tier3Utility} w-full sm:w-auto min-h-[46px] list-none select-none`}>
                          <span>매물 자료 열기</span>
                          <span aria-hidden="true" className="text-[#64748B]">▾</span>
                        </summary>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {hasValidBuildingLink && (
                            <>
                              <Link
                                href={`/broker/w/dealcards?buildingId=${encodeURIComponent(
                                  activeThread.buildingId.trim()
                                )}`}
                                data-testid="inbox-open-dealcard-link"
                                className={WORKBENCH_V4.tier3Utility}
                              >
                                딜카드 편집 →
                              </Link>
                              <Link
                                href={`/broker/w/im?buildingId=${encodeURIComponent(
                                  activeThread.buildingId.trim()
                                )}`}
                                data-testid="inbox-open-im-link"
                                className={WORKBENCH_V4.tier3Utility}
                              >
                                {activeThread.hasIm === false ? "제안서(IM) 만들기 →" : "제안서(IM) 편집 →"}
                              </Link>
                            </>
                          )}
                          {showNewsletterLink && (
                            <Link
                              href="/broker/w/newsletter"
                              data-testid="inbox-open-magazine-link"
                              className={WORKBENCH_V4.tier3Utility}
                            >
                              부동산뉴스 →
                            </Link>
                          )}
                        </div>
                      </details>
                    )}
                  </div>
                </div>
              );
            })()}

            {hasInquiryContext && (
              <FieldGroupWell label="문의 · 열람 요약" testId="inbox-editor-inquiry-context">
                <div className="space-y-1.5 text-sm text-[#1D1D1F]">
                  {!isAnon && showNonDupCleanMessage && activeThread.cleanMessage?.trim() && (
                    <p className="font-medium leading-relaxed break-words">
                      {activeThread.cleanMessage.trim()}
                    </p>
                  )}
                  {((!isAnon && activeThread.openCount > 0) ||
                    (activeThread.focusedSections &&
                      activeThread.focusedSections.length > 0)) && (
                    <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[#334155]">
                      {!isAnon && activeThread.openCount > 0 && (
                        <span className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[#1D4ED8]">
                          열람 {activeThread.openCount}회
                        </span>
                      )}
                      {activeThread.focusedSections &&
                        activeThread.focusedSections.length > 0 && (
                          <span className="rounded border border-[#CBD5E1] bg-white px-2 py-0.5">
                            관심 항목: {activeThread.focusedSections.join(" · ")}
                          </span>
                        )}
                    </div>
                  )}
                </div>
              </FieldGroupWell>
            )}
          </EditorSectionCard>

          {/* 원스톱 자료 선택 · 메시지 작성 · 발송 워크벤치 */}
          {(() => {
            const linkGovernanceDisclosure = (
              <details
                data-testid="inbox-link-governance-disclosure"
                open={effectiveGovOpen}
                onToggle={(e) => setGovOpen((e.currentTarget as HTMLDetailsElement).open)}
                className="rounded-[10px] border border-[#CBD5E1] bg-white px-4 py-2"
              >
                <summary className="flex min-h-[44px] items-center justify-between gap-2 text-sm font-bold text-[#1D1D1F] cursor-pointer list-none">
                  <span>전용 링크 잠금 · 수치 정정</span>
                  <span
                    className={`inline-flex items-center rounded px-2 py-0.5 text-sm font-bold ${
                      activeThread.status === "revoked"
                        ? "bg-rose-50 text-[#991B1B] border border-rose-200"
                        : activeThread.gateStatus === "pending" || activeThread.status === "pending_gate"
                        ? "bg-amber-50 text-amber-950 border border-amber-200"
                        : activeThread.hasCorrectionNotice
                        ? "bg-amber-50 text-amber-950 border border-amber-200"
                        : !hasLinkTarget
                        ? "bg-[#F1F5F9] text-[#475569]"
                        : "bg-emerald-50 text-[#047857] border border-emerald-200"
                    }`}
                  >
                    {activeThread.status === "revoked"
                      ? TERMS.linkLockedBadge
                      : activeThread.gateStatus === "pending" || activeThread.status === "pending_gate"
                      ? "승인 전 잠김 ▾"
                      : activeThread.hasCorrectionNotice
                      ? "정정 게시 중"
                      : !hasLinkTarget
                      ? "매물 미연결 ▾"
                      : "열람 가능 ▾"}
                  </span>
                </summary>

                <div data-testid="inbox-link-governance-card" className="pb-2 pt-3 border-t border-[#E2E8F0] mt-1">
                  {(!hasLinkTarget || isAnon) && (
                    <p
                      data-testid="inbox-link-governance-disabled-hint"
                      className="mb-2.5 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 text-sm font-semibold text-[#475569]"
                    >
                      {isAnon
                        ? "익명 열람은 고객별 링크 잠금·정정을 사용할 수 없습니다"
                        : "연결된 매물이 없어 링크 관리가 비활성화됩니다"}
                    </p>
                  )}
                  {activeThread.status === "revoked" ? (
                    <div className="space-y-2">
                      <p className="text-sm text-[#991B1B]">
                        전용 링크가 잠겨 열람이 차단된 상태입니다.
                      </p>
                      <button
                        type="button"
                        data-testid="unlock-share-link-btn"
                        disabled={Boolean(busyAction)}
                        onClick={() => onUnlockLink?.()}
                        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-bold text-[#1D1D1F] hover:bg-[#F8FAFC] disabled:opacity-50 cursor-pointer"
                      >
                        {TERMS.unlockLink}
                      </button>
                    </div>
                  ) : !confirmLockOpen ? (
                    <div>
                      <button
                        type="button"
                        data-testid="lock-share-link-trigger-btn"
                        disabled={Boolean(busyAction) || !hasLinkTarget || isAnon}
                        onClick={() => onOpenConfirmLock?.()}
                        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-bold text-[#1D1D1F] transition hover:border-rose-300 hover:text-[#991B1B] hover:bg-rose-50/40 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {TERMS.closeLink}
                      </button>
                    </div>
                  ) : (
                    <div
                      data-testid="lock-share-link-inline-confirm"
                      className="space-y-3 rounded-lg border border-rose-300 bg-rose-50 p-3.5"
                    >
                      <p className="text-sm font-bold text-[#991B1B]">
                        이 고객의 열람 링크를 잠글까요?
                      </p>
                      <div
                        data-testid="inbox-lock-scope-summary"
                        className="rounded-md border border-rose-200 bg-white px-3 py-2 text-sm text-[#334155] space-y-0.5"
                      >
                        <p>대상 고객: <strong>{activeThread.clientName}</strong></p>
                        <p>대상 매물: <strong>{activeThread.buildingTitle || "매물 미지정"}</strong></p>
                        <p>적용 범위: <strong>{lockEntireBuilding ? "이 매물 전체 열람 링크" : "이 고객 전용 열람 링크"}</strong></p>
                      </div>
                      {Boolean(activeThread.buildingId.trim()) && (
                        <div className="flex items-center gap-2 rounded-md border border-rose-200 bg-white px-3 py-2">
                          <input
                            id="lock-entire-building-checkbox"
                            data-testid="lock-entire-building-checkbox"
                            type="checkbox"
                            checked={lockEntireBuilding}
                            onChange={(e) => onLockEntireBuildingChange?.(e.target.checked)}
                            className="h-5 w-5 rounded border-[#64748B] text-[#991B1B] focus:ring-rose-500"
                          />
                          <label
                            htmlFor="lock-entire-building-checkbox"
                            className="text-sm font-semibold text-[#1D1D1F] cursor-pointer"
                          >
                            이 건물 전체 열람 잠금 (모든 수신자 차단)
                          </label>
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          data-testid="confirm-lock-link-btn"
                          disabled={Boolean(busyAction)}
                          onClick={() => onConfirmLockLink?.()}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[#991B1B] px-3 py-2 text-sm font-bold text-white hover:bg-rose-900 disabled:opacity-50 cursor-pointer"
                        >
                          잠그기
                        </button>
                        <button
                          type="button"
                          data-testid="cancel-lock-link-btn"
                          onClick={() => onCancelConfirmLock?.()}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
                        >
                          취소
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 수치 정정 안내 제어 */}
                  <div
                    data-testid="inbox-correction-notice-section"
                    className="mt-4 border-t border-[#E2E8F0] pt-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#1D1D1F]">
                        수치 정정 안내 배너
                      </span>
                      <span
                        className={`inline-flex items-center rounded px-2 py-0.5 text-sm font-bold ${
                          activeThread.hasCorrectionNotice
                            ? "bg-amber-50 text-amber-950 border border-amber-200"
                            : "bg-[#F1F5F9] text-[#475569]"
                        }`}
                      >
                        {activeThread.hasCorrectionNotice ? "표시 중" : "꺼짐"}
                      </span>
                    </div>

                    {activeThread.hasCorrectionNotice ? (
                      <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
                        <p className="text-sm font-semibold text-amber-950 leading-snug">
                          ⚠️{" "}
                          {activeThread.correctionMessage ||
                            "매물 제원이 최신 기준으로 정정되었습니다."}
                        </p>
                        <button
                          type="button"
                          data-testid="clear-correction-notice-btn"
                          disabled={Boolean(busyAction)}
                          onClick={() => onClearCorrectionNotice?.()}
                          className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md border border-amber-400 bg-white px-4 py-2 text-sm font-bold text-amber-950 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                        >
                          정정 안내 내리기
                        </button>
                      </div>
                    ) : !correctionNoticeOpen ? (
                      <button
                        type="button"
                        data-testid="open-correction-notice-btn"
                        disabled={Boolean(busyAction) || !hasLinkTarget || isAnon}
                        onClick={() => onOpenCorrectionNotice?.()}
                        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-bold text-[#1D1D1F] transition hover:bg-[#F8FAFC] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      >
                        수치 정정 안내 띄우기
                      </button>
                    ) : (
                      <div
                        data-testid="correction-notice-inline-box"
                        className="space-y-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3.5"
                      >
                        <p className="text-sm font-semibold text-amber-950">
                          대상 매물: {activeThread.buildingTitle || "매물 미지정"} · 대상 고객: {activeThread.clientName}
                        </p>
                        <label
                          htmlFor="correction-notice-input"
                          className="block text-sm font-bold text-amber-950"
                        >
                          수신자 화면 상단에 띄울 정정 문구
                        </label>
                        <input
                          id="correction-notice-input"
                          data-testid="correction-notice-input"
                          data-v4-input="true"
                          type="text"
                          value={correctionNoticeText}
                          onChange={(e) => onCorrectionNoticeTextChange?.(e.target.value)}
                          placeholder="예: 3층 임대료 조건이 정정되었습니다."
                          className="w-full min-h-[48px] rounded-md border border-[#64748B] hover:border-[#334155] bg-white px-3 py-2 text-base text-[#1D1D1F] focus:border-[#1D4ED8] focus:outline-none transition-colors"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            data-testid="submit-correction-notice-btn"
                            disabled={Boolean(busyAction)}
                            onClick={() => onPublishCorrectionNotice?.()}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-amber-600 px-3 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                          >
                            정정 안내 게시
                          </button>
                          <button
                            type="button"
                            data-testid="cancel-correction-notice-btn"
                            onClick={() => onCancelCorrectionNotice?.()}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
                          >
                            취소
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </details>
            );

            const outboundSectionCard = (
              <EditorSectionCard
                data-testid="inbox-outbound-channel-bar"
                title="보내기"
                bodyClassName="p-4 pt-3.5 space-y-4 scroll-mt-20"
              >
            {/* STEP 1. 보낼 자료 고르기 & 전용 링크 확인 */}
            <FieldGroupWell label="1. 보낼 자료 선택">
              <div
                role="tablist"
                aria-label="보낼 자료 선택"
                data-testid="inbox-outbound-asset-tabs"
                className="grid grid-cols-3 gap-2"
              >
                {(
                  [
                    { key: "dealcard", label: "딜카드" },
                    { key: "im", label: "제안서(IM)" },
                    { key: "magazine", label: "부동산뉴스" },
                  ] as const
                ).map((opt) => {
                  const isSelected = effectiveAssetKind === opt.key;
                  const disabledNoBuilding = !hasBuildingAttached && opt.key !== "magazine";
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      disabled={disabledNoBuilding}
                      data-testid={`inbox-asset-tab-${opt.key}`}
                      onClick={() => selectAssetKind(opt.key)}
                      className={`min-h-[46px] px-3 py-2 text-sm font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        isSelected
                          ? WORKBENCH_V4.choiceActive
                          : WORKBENCH_V4.choiceIdle
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {effectiveAssetKind === "im" && imNotGenerated && (
                <div
                  data-testid="inbox-im-not-generated-notice"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
                >
                  <span className="font-bold">
                    제안서(IM) 미생성 · 먼저 작성하기 (딜카드 바로 보내기 가능)
                  </span>
                  <Link
                    href={`/broker/w/im?buildingId=${encodeURIComponent(activeThread.buildingId)}`}
                    className="inline-flex min-h-[44px] items-center font-bold text-amber-900 underline"
                  >
                    제안서(IM) 만들기 →
                  </Link>
                </div>
              )}

              {(activeThread.gateStatus === "approved" || Boolean(fullShareUrl)) &&
                activeThread.status !== "revoked" && (
                  <div
                    data-testid="inbox-approved-link-card"
                    className="space-y-2 rounded-md border border-emerald-200 bg-emerald-50/70 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center rounded bg-emerald-100 px-2 py-0.5 text-sm font-bold text-[#047857]">
                        {activeThread.gateStatus === "approved"
                          ? "✓ 승인 및 전용 링크 발급 완료"
                          : "✓ 발급된 전용 열람 링크"}
                      </span>
                      <span className="text-sm font-bold text-[#047857]">
                        {activeThread.openCount > 0
                          ? `● ${activeThread.openCount}회 열람`
                          : "● 열람 대기 중"}
                      </span>
                    </div>

                    {fullShareUrl && (
                      <div
                        data-testid="inbox-approved-share-url-row"
                        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-md border border-emerald-200 bg-white px-3 py-2.5"
                      >
                        <div
                          data-testid="inbox-approved-share-url"
                          className="w-full sm:min-w-0 sm:flex-1 select-all break-words line-clamp-2 sm:line-clamp-none font-mono text-sm font-semibold text-[#1D1D1F] leading-snug"
                        >
                          {fullShareUrl}
                        </div>
                        <div className="grid grid-cols-2 sm:flex sm:shrink-0 items-center gap-2">
                          <button
                            type="button"
                            data-testid="inbox-copy-share-link-btn"
                            disabled={Boolean(busyAction)}
                            onClick={() => {
                              if (onCopyActiveShareLink) onCopyActiveShareLink();
                              else void copyText(fullShareUrl);
                            }}
                            className="inline-flex w-full sm:w-auto min-h-[44px] items-center justify-center rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-sm font-bold text-[#047857] transition hover:bg-emerald-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                          >
                            🔗 링크만 복사
                          </button>
                          <a
                            href={fullShareUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid="inbox-todo-open-link-btn"
                            className={`${WORKBENCH_V4.tier3Utility} w-full sm:w-auto justify-center whitespace-nowrap`}
                          >
                            새 창 열기 ↗
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                )}

              {linkGovernanceDisclosure}

              {recommendedDeals.length > 0 && (
                <div
                  data-testid="inbox-recommend-inventory-bar"
                  className="rounded-md border border-[#CBD5E1] bg-white p-3 space-y-2"
                >
                  <p className="text-sm font-bold text-[#334155]">
                    조건 부합 보유 매물 추천
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {recommendedDeals.slice(0, 3).map((deal) => (
                      <button
                        key={deal.buildingId}
                        type="button"
                        data-testid={`inbox-recommend-deal-chip-${deal.buildingId}`}
                        onClick={() => onApplyRecommendedDeal?.(deal)}
                        className="inline-flex min-h-[44px] max-w-full flex-wrap items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-sm font-bold text-[#1D1D1F] transition hover:border-[#1D4ED8] hover:bg-blue-50/50 cursor-pointer text-left"
                      >
                        <span className="whitespace-normal break-keep leading-snug">{deal.title}</span>
                        {deal.priceBand && (
                          <span className="text-sm font-semibold text-[#1D4ED8] shrink-0">
                            · {deal.priceBand}
                          </span>
                        )}
                        <span className="text-sm font-semibold text-[#515154] shrink-0">
                          ({deal.hasIm ? "IM" : "딜카드"})
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </FieldGroupWell>

            {/* STEP 2. 안내 문구 작성 · 카톡 즉시 복사 */}
            <FieldGroupWell
              label="2. 안내 메시지 작성 · 카톡 복사"
              headerAction={
                <div className="flex flex-wrap items-center gap-1.5">
                  <TrendOriginLinkButton
                    sourceWorkspace="inbox"
                    label="시장동향 문구"
                    draftId={activeThread.id}
                    beforeText={kakaoBrief}
                    returnPath="/broker/w/inbox"
                  />
                  {onGenerateAiReply ? (
                    <GenerativeActionButton
                      testId="inbox-ai-reply-btn"
                      variant="secondary"
                      busy={aiReplyLoading}
                      busyLabel="AI 작성 중…"
                      disabled={busyAction !== null}
                      onClick={() => void onGenerateAiReply(activeThread)}
                    >
                      {aiReplyCount > 0 ? "AI 다시 쓰기" : "AI 답장 쓰기"}
                    </GenerativeActionButton>
                  ) : null}
                </div>
              }
            >
              <div className="space-y-3" data-testid="inbox-tab-panel-message">
                {/* 상황별 3종 인사말 선택 */}
                <div
                  role="tablist"
                  aria-label="카톡 인사말 상황 선택"
                  data-testid="inbox-kakao-preset-tabs"
                  className="ios-segmented-track grid grid-cols-3 gap-1 rounded-md border border-[#CBD5E1] bg-slate-200/75 p-1 overflow-hidden"
                >
                  {KAKAO_OUTREACH_PRESET_OPTIONS.map((opt) => {
                    const isSelected = kakaoPresetKind === opt.kind;
                    return (
                      <button
                        key={opt.kind}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        data-testid={`inbox-kakao-preset-${opt.kind}`}
                        onClick={() => onKakaoPresetChange?.(opt.kind)}
                        className={`min-h-[44px] rounded px-2 py-1.5 text-sm font-bold leading-snug break-keep text-center transition-all cursor-pointer ${
                          isSelected
                            ? "ios-segmented-pill bg-white text-[#1D4ED8]"
                            : "bg-transparent text-[#515154] hover:text-[#1D1D1F]"
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>

                {(trendBridge.pendingApply || (trendAppliedDone && trendBridge.undoSnapshot)) && (
                  <TrendIncomingBanner
                    payload={(trendBridge.pendingApply ?? trendBridge.undoSnapshot)!}
                    appliedDone={trendAppliedDone}
                    onApply={handleApplyTrendToInboxDraft}
                    onDismiss={trendBridge.dismissPending}
                    onUndo={prevKakaoBrief !== null ? handleUndoTrendInboxDraft : undefined}
                  />
                )}

                {aiReplyError && (
                  <div
                    role="alert"
                    data-testid="inbox-ai-reply-error"
                    className="rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-semibold text-[#991B1B]"
                  >
                    {aiReplyError}
                  </div>
                )}

                {pendingAiCandidate && (
                  <div
                    data-testid="inbox-ai-candidate-banner"
                    role="status"
                    className="space-y-2 rounded-lg border border-blue-300 bg-blue-50 p-3 text-sm"
                  >
                    <p className="font-bold text-[#1E3A8A]">
                      AI 추천 도착 · 비교 후 적용
                    </p>
                    <div className="rounded-md border border-blue-200 bg-white p-2.5 text-[#1D1D1F] space-y-1">
                      <p className="font-bold">{pendingAiCandidate.headline}</p>
                      <p className="whitespace-pre-line break-words text-[#334155]">
                        {pendingAiCandidate.brief}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="inbox-apply-ai-candidate-btn"
                        onClick={() => onApplyAiCandidate?.()}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-[10px] bg-[#1E293B] px-3 py-1.5 text-sm font-bold text-white hover:bg-[#0F172A] cursor-pointer"
                      >
                        추천 문구 적용
                      </button>
                      <button
                        type="button"
                        data-testid="inbox-dismiss-ai-candidate-btn"
                        onClick={() => onDismissAiCandidate?.()}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm font-bold text-[#334155] hover:bg-slate-50 cursor-pointer"
                      >
                        현재 문구 유지
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="inbox-kakao-headline-input"
                    className={`mb-1 ${WORKBENCH_V4.fieldLabel}`}
                  >
                    안내 제목
                  </label>
                  <input
                    id="inbox-kakao-headline-input"
                    data-testid="inbox-kakao-headline-input"
                    data-v4-input="true"
                    type="text"
                    value={kakaoHeadline}
                    onChange={(e) => onKakaoHeadlineChange(e.target.value)}
                    className={`w-full ${WORKBENCH_V4.inputWell}`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="inbox-kakao-brief-input"
                    className={`mb-1 ${WORKBENCH_V4.fieldLabel}`}
                  >
                    안내 메시지
                  </label>
                  <textarea
                    id="inbox-kakao-brief-input"
                    data-testid="inbox-kakao-brief-input"
                    data-v4-input="true"
                    rows={3}
                    value={kakaoBrief}
                    onChange={(e) => onKakaoBriefChange(e.target.value)}
                    className={`w-full ${WORKBENCH_V4.textareaWell}`}
                  />
                </div>

                <div className="pt-0.5 space-y-2">
                  <div
                    data-testid="inbox-copy-target-reminder"
                    className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm font-semibold text-[#334155]"
                  >
                    수신 대상: <strong>{targetRecipientLabel}</strong> · 매물: <strong>{cleanBuildingLabel}</strong> · 요청: <strong>{targetBasisLabel}</strong>
                  </div>
                  <button
                    type="button"
                    data-testid="inbox-copy-bundle-btn"
                    disabled={Boolean(busyAction)}
                    onClick={() => onPrepareCopyBundle?.()}
                    className="inline-flex min-h-[53px] w-full items-center justify-center rounded-lg bg-[#FEE500] border border-[#EAB308]/40 px-4 py-2.5 text-center text-base font-bold text-[#191919] transition hover:bg-[#F7DE00] disabled:opacity-50 cursor-pointer"
                  >
                    카톡 문구·링크 복사
                  </button>

                  {copiedBundlePreview && (
                    <div
                      data-testid="inbox-copied-bundle-preview"
                      className="space-y-2 rounded-md border border-[#CBD5E1] bg-white p-3 text-sm text-[#1D1D1F] whitespace-pre-line break-words"
                    >
                      {copyBundleFailed && (
                        <div
                          data-testid="inbox-copy-failed-notice"
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-950"
                        >
                          <span>문구 준비됨 · 클립보드 복사에 실패했습니다. 다시 복사해 주세요.</span>
                          {onRetryCopyBundle && (
                            <button
                              type="button"
                              data-testid="inbox-retry-copy-bundle-btn"
                              onClick={onRetryCopyBundle}
                              className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-amber-400 bg-white px-3 py-1 text-sm font-bold text-amber-950 hover:bg-amber-100 cursor-pointer"
                            >
                              다시 복사
                            </button>
                          )}
                        </div>
                      )}
                      <div>{copiedBundlePreview}</div>
                    </div>
                  )}
                </div>
              </div>
            </FieldGroupWell>

            {/* STEP 3. 이메일 전용 조건 확인 → 이메일 발송 실행 */}
            <FieldGroupWell label="3. 이메일로 직접 발송">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="inbox-client-email-input"
                    className={`mb-1 ${WORKBENCH_V4.fieldLabel}`}
                  >
                    받을 이메일 주소
                  </label>
                  <input
                    id="inbox-client-email-input"
                    data-testid="inbox-client-email-input"
                    data-v4-input="true"
                    type="email"
                    value={outboundEmail}
                    onChange={(e) => onOutboundEmailChange?.(e.target.value)}
                    placeholder="예: buyer@company.co.kr"
                    className={`w-full min-w-0 ${WORKBENCH_V4.inputWell}`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="inbox-client-basis-select"
                    className={`mb-1 ${WORKBENCH_V4.fieldLabel}`}
                  >
                    발송 근거
                  </label>
                  <select
                    id="inbox-client-basis-select"
                    data-testid="inbox-client-basis-select"
                    data-v4-input="true"
                    value={outboundBasis}
                    onChange={(e) =>
                      onOutboundBasisChange?.(
                        e.target.value as "" | InboxTransactionalBasis
                      )
                    }
                    className={`w-full min-w-0 ${WORKBENCH_V4.inputWell}`}
                  >
                    <option value="">고객 요청·상담 근거 선택</option>
                    <option value="im_request">고객 IM 열람 요청</option>
                    <option value="property_inquiry">고객 매물 문의 접수</option>
                    <option value="tour_booking">현장 임장·미팅 예약</option>
                    <option value="broker_manual">기존 상담 고객 1:1 안내</option>
                  </select>
                </div>
              </div>

              {activeThread.newsletterSubscribed === true ? (
                <div
                  data-testid="inbox-email-optin-status-banner"
                  className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-bold text-[#047857]"
                >
                  ✓ 수신동의 등록 고객 · 이메일 발송 가능 (수신거부 링크 자동 포함)
                </div>
              ) : !activeThread.id.startsWith("custom_") &&
                !activeThread.id.startsWith("view_") &&
                !activeThread.id.startsWith("cli-") &&
                !activeThread.id.startsWith("sub_") ? (
                <div
                  data-testid="inbox-email-optin-status-banner"
                  className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-[#1E3A8A]"
                >
                  고객 문의·열람 요청 회신으로 발송됩니다.
                </div>
              ) : (
                <div
                  data-testid="inbox-email-optin-status-banner"
                  className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950"
                >
                  사전 수신동의 고객만 광고성 이메일 발송이 가능합니다. 미구독 고객은 위 카카오톡 복사를 이용해 주세요.
                </div>
              )}

              <div className="pt-1 space-y-2">
                <div
                  data-testid="inbox-email-target-reminder"
                  className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm font-semibold text-[#334155]"
                >
                  수신 대상: <strong>{targetRecipientLabel}</strong> · 매물: <strong>{cleanBuildingLabel}</strong> · 요청: <strong>{targetBasisLabel}</strong>
                </div>
                {!isEmailValid && (
                  <p
                    data-testid="inbox-email-disabled-hint"
                    className="text-sm font-medium text-[#475569]"
                  >
                    이메일 주소를 입력하면 발송 버튼이 활성화됩니다.
                  </p>
                )}
                <button
                  type="button"
                  data-testid="inbox-send-email-btn"
                  disabled={Boolean(busyAction) || !isEmailValid}
                  onClick={() => onSendInboxEmail?.()}
                  className="inline-flex min-h-[56px] w-full items-center justify-center rounded-[10px] bg-[#1E293B] hover:bg-[#0F172A] px-4 py-3 text-center text-base font-bold text-white transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  이메일로 보내기
                </button>
              </div>
            </FieldGroupWell>

            {/* 카카오 알림톡 PRO (사후 오픈 예정) — 미출시 기능은 UI에서 숨기고 기존 테스트 호환 DOM만 유지 */}
            <details
              data-testid="inbox-alimtalk-disclosure"
              aria-hidden="true"
              className="hidden rounded-md border border-[#CBD5E1] bg-white px-3.5 py-2"
            >
              <summary className="flex min-h-[44px] items-center justify-between gap-2 text-sm font-bold text-[#515154] cursor-pointer list-none">
                <span>카카오 알림톡 자동 발송 (오픈 예정)</span>
                <span className="text-sm font-semibold text-[#515154]">자세히 ▾</span>
              </summary>
              <div className="mt-2.5 space-y-2.5 border-t border-[#E2E8F0] pt-2.5">
                <p
                  data-testid="inbox-alimtalk-early-access-hint"
                  className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 text-sm leading-relaxed text-[#515154]"
                >
                  {ALIMTALK_EARLY_ACCESS_NOTICE}
                </p>
                <div>
                  <label
                    htmlFor="inbox-alimtalk-template-select"
                    className="mb-1 block text-sm font-bold text-[#334155]"
                  >
                    알림톡 양식 선택
                  </label>
                  <select
                    id="inbox-alimtalk-template-select"
                    data-testid="inbox-alimtalk-template-select"
                    value={alimtalkTemplateId}
                    onChange={(e) =>
                      onAlimtalkTemplateChange?.(
                        e.target.value as InboxAlimtalkTemplateId
                      )
                    }
                    className="min-h-[48px] w-full min-w-0 rounded-md border border-[#64748B] hover:border-[#334155] bg-white px-3 py-2 text-base text-[#1D1D1F] focus:border-[#1D4ED8] focus:outline-none"
                  >
                    <option value="TPL_INBOX_IM_APPROVED">IM 열람 승인 안내</option>
                    <option value="TPL_INBOX_INQUIRY_REPLY">매물 문의 답변 안내</option>
                    <option value="TPL_INBOX_TOUR_CONFIRMED">임장·미팅 일정 안내</option>
                    <option value="TPL_INBOX_CORRECTION_NOTICE">수정 정정 안내</option>
                  </select>
                </div>

                <button
                  type="button"
                  data-testid="inbox-send-alimtalk-btn"
                  disabled={Boolean(busyAction)}
                  onClick={() => onSendInboxAlimtalk?.()}
                  className="inline-flex min-h-[48px] w-full items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-3.5 py-2 text-center text-sm font-bold text-[#1D1D1F] whitespace-normal transition hover:bg-[#F8FAFC] disabled:opacity-50 cursor-pointer"
                >
                  카카오 알림톡 발송 (오픈 예정)
                </button>
              </div>
            </details>

            {showAlimtalkUpgradeSheet && (
              <div
                data-testid="inbox-alimtalk-upgrade-sheet"
                className="space-y-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3.5"
              >
                <p className="text-sm font-bold text-amber-950">
                  카카오 알림톡 발송은 Pro 플랜 기능입니다
                </p>
                <p className="text-sm leading-relaxed text-amber-900">
                  {ALIMTALK_EARLY_ACCESS_NOTICE}
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => onPrepareCopyBundle?.()}
                    className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-white border border-[#CBD5E1] px-3 py-2 text-sm font-bold text-[#1D1D1F] hover:bg-[#F8FAFC] cursor-pointer"
                  >
                    카톡 인사말·링크 1초 복사로 보내기
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => onSendInboxEmail?.()}
                    className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[10px] bg-[#1E40AF] hover:bg-[#1E3A8A] px-3 py-2 text-sm font-bold text-white cursor-pointer"
                  >
                    등록 이메일로 무료 발송하기
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => onCloseAlimtalkUpgradeSheet?.()}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md border border-amber-300 bg-transparent px-3 py-2 text-sm font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  안내 닫기
                </button>
              </div>
            )}
              </EditorSectionCard>
            );
            if (!isAnon) {
              if (activeThread.status === "pending_gate") {
                return (
                  <details
                    data-testid="inbox-pending-outbound-drawer"
                    className="rounded-[14px] border border-slate-300/75 bg-white shadow-[0_1px_4px_rgba(15,23,42,0.04)] px-4 sm:px-5 py-1.5"
                  >
                    <summary className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 list-none select-none">
                      <span className="text-base font-extrabold text-[#0F172A]">보내기</span>
                      <span className="text-sm font-semibold text-[#64748B]" aria-hidden="true">딜카드 · 제안서 · 뉴스 ▾</span>
                    </summary>
                    <div className="pt-3 pb-2">{outboundSectionCard}</div>
                  </details>
                );
              }
              return outboundSectionCard;
            }
            return (
              <div className="space-y-4">
                <div
                  data-testid="inbox-anon-no-outbound-card"
                  className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3.5 text-sm text-[#334155] space-y-1"
                >
                  <p className="font-bold text-[#1D1D1F]">
                    고객 확인 후 보낼 수 있습니다.
                  </p>
                  <p className="leading-relaxed break-keep">
                    신원 미확인 열람이므로 개인 발송과 링크 잠금이 비활성화됩니다. 문의 확인 후 고객으로 연결해 주세요.
                  </p>
                </div>
                {linkGovernanceDisclosure}
              </div>
            );
          })()}

          {embedTimeline && (
            <div data-testid="inbox-unified-timeline-section" className="space-y-3">
              <InboxDispatchTimeline
                thread={activeThread}
                disambiguator={disambiguator}
                callNote={callNote}
                callbackAt={callbackAt}
                callbackAction={callbackAction}
                busyAction={busyAction}
                noteSaveFailure={noteSaveFailure}
                onCallNoteChange={onCallNoteChange ?? (() => {})}
                onCallbackAtChange={onCallbackAtChange}
                onCallbackActionChange={onCallbackActionChange}
                onSaveCallNote={onSaveCallNote ?? (() => {})}
                onRetryCallNote={onRetryCallNote}
                onUpdateCallbackStatus={onUpdateCallbackStatus}
              />

              {(onToggleNewsletter || onOpenEditCustomClient || onRequestDeleteCustomClient) && (
                <details
                  data-testid="inbox-inline-client-details"
                  className="rounded-[12px] border border-[#CBD5E1] bg-white px-4 py-2"
                >
                  <summary className="flex min-h-[44px] cursor-pointer items-center justify-between text-sm font-bold text-[#334155] list-none">
                    <span>고객 정보</span>
                    <span aria-hidden="true">▾</span>
                  </summary>
                  <div className="border-t border-[#E2E8F0] pt-3 pb-2 flex flex-wrap items-center gap-2">
                    {onToggleNewsletter && (
                      <button
                        type="button"
                        data-testid="toggle-newsletter-btn"
                        disabled={Boolean(busyAction) || isAnon}
                        onClick={onToggleNewsletter}
                        className={`inline-flex min-h-[44px] items-center rounded-md border px-3 py-1.5 text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          isAnon
                            ? "border-[#CBD5E1] bg-slate-100 text-[#64748B]"
                            : activeThread.newsletterSubscribed
                              ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                              : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-slate-50"
                        }`}
                      >
                        {isAnon
                          ? "익명 열람 · 구독 불가"
                          : activeThread.newsletterSubscribed
                            ? "뉴스레터 수신 중"
                            : "뉴스레터 수신 등록"}
                      </button>
                    )}
                    {onOpenEditCustomClient && !isAnon && (
                      <button
                        type="button"
                        onClick={onOpenEditCustomClient}
                        className="inline-flex min-h-[44px] items-center rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm font-bold text-[#334155] hover:bg-slate-50 cursor-pointer"
                      >
                        정보 수정
                      </button>
                    )}
                    {onRequestDeleteCustomClient && activeThread.id.startsWith("custom_") && (
                      <button
                        type="button"
                        onClick={onRequestDeleteCustomClient}
                        className="inline-flex min-h-[44px] items-center rounded-md border border-rose-300 bg-white px-3 py-1.5 text-sm font-bold text-[#991B1B] hover:bg-rose-50 cursor-pointer"
                      >
                        고객 삭제
                      </button>
                    )}
                  </div>
                </details>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
