"use client";

import React from "react";
import { PreviewEditableUnit } from "@/components/workspace/preview-sync/PreviewEditableUnit";
import { TERMS } from "@/lib/ux/lexicon";
import {
  type InboxAlimtalkTemplateId,
  type InboxThreadItem,
  type InboxTransactionalBasis,
  type KakaoOutreachPresetKind,
  computePriorityContactSignal,
  formatClientRoleLabel,
  formatPhoneKo,
  getInboxThreadDisambiguator,
  isAnonymousViewerThread,
  isValidCallPhone,
} from "./inbox-types";
import { InboxDispatchTimeline } from "./InboxDispatchTimeline";

export type { InboxAlimtalkTemplateId };

export interface InboxPreviewColumnProps {
  activeThread: InboxThreadItem | null;
  allThreads?: ReadonlyArray<InboxThreadItem>;
  activeInboxUnitId: string | null;
  busyAction: string | null;
  noteSaveFailure?: string | null;
  callNote?: string;
  callbackAt?: string;
  callbackAction?: "call" | "tour" | "send_material" | "";
  onCallNoteChange?: (next: string) => void;
  onCallbackAtChange?: (next: string) => void;
  onCallbackActionChange?: (next: "call" | "tour" | "send_material" | "") => void;
  onSaveCallNote?: () => void;
  onRetryCallNote?: () => void;
  onUpdateCallbackStatus?: (
    status: "completed" | "snoozed" | "cancelled",
    snoozeAt?: string
  ) => void;
  confirmLockOpen: boolean;
  lockEntireBuilding: boolean;
  correctionNoticeOpen: boolean;
  correctionNoticeText: string;
  onFocusEditorUnit: (unitId: string) => void;
  onToggleNewsletter: () => void;
  onOpenEditCustomClient: () => void;
  onRequestDeleteCustomClient: () => void;
  onOpenConfirmLock: () => void;
  onCancelConfirmLock: () => void;
  onLockEntireBuildingChange: (checked: boolean) => void;
  onConfirmLockLink: () => void;
  onUnlockLink: () => void;
  onOpenCorrectionNotice: () => void;
  onCancelCorrectionNotice: () => void;
  onCorrectionNoticeTextChange: (next: string) => void;
  onPublishCorrectionNotice: () => void;
  onClearCorrectionNotice: () => void;
  // Backward-compatible optional props
  showShareSheet?: boolean;
  outboundAssetKind?: "im" | "dealcard" | "magazine";
  subscriptionTier?: "free" | "pro" | "premium";
  outboundEmail?: string;
  outboundBasis?: "" | InboxTransactionalBasis;
  marketingConsentConfirmed?: boolean;
  alimtalkTemplateId?: InboxAlimtalkTemplateId;
  kakaoPresetKind?: KakaoOutreachPresetKind;
  copiedBundlePreview?: string | null;
  showAlimtalkUpgradeSheet?: boolean;
  onCopyActiveShareLink?: () => void;
  onSendMaterial?: (kind: "im" | "dealcard" | "newsletter" | "magazine") => void;
  onOutboundAssetKindChange?: (next: "im" | "dealcard" | "magazine") => void;
  onOutboundEmailChange?: (next: string) => void;
  onOutboundBasisChange?: (next: "" | InboxTransactionalBasis) => void;
  onMarketingConsentConfirmedChange?: (checked: boolean) => void;
  onAlimtalkTemplateChange?: (next: InboxAlimtalkTemplateId) => void;
  onKakaoPresetChange?: (kind: KakaoOutreachPresetKind) => void;
  onPrepareCopyBundle?: () => void;
  onSendInboxEmail?: () => void;
  onSendInboxAlimtalk?: () => void;
  onCloseAlimtalkUpgradeSheet?: () => void;
}

export function InboxPreviewColumn({
  activeThread,
  allThreads = [],
  activeInboxUnitId,
  busyAction,
  noteSaveFailure = null,
  callNote = "",
  callbackAt = "",
  callbackAction = "",
  onCallNoteChange = () => {},
  onCallbackAtChange,
  onCallbackActionChange,
  onSaveCallNote = () => {},
  onRetryCallNote,
  onUpdateCallbackStatus,
  confirmLockOpen,
  lockEntireBuilding,
  correctionNoticeOpen,
  correctionNoticeText,
  onFocusEditorUnit,
  onToggleNewsletter,
  onOpenEditCustomClient,
  onRequestDeleteCustomClient,
  onOpenConfirmLock,
  onCancelConfirmLock,
  onLockEntireBuildingChange,
  onConfirmLockLink,
  onUnlockLink,
  onOpenCorrectionNotice,
  onCancelCorrectionNotice,
  onCorrectionNoticeTextChange,
  onPublishCorrectionNotice,
  onClearCorrectionNotice,
}: InboxPreviewColumnProps) {
  const prioritySignal = computePriorityContactSignal(activeThread);
  const isAnon = isAnonymousViewerThread(activeThread);
  const disambiguator = activeThread
    ? getInboxThreadDisambiguator(activeThread, allThreads)
    : "";
  const [govOpen, setGovOpen] = React.useState(false);

  React.useEffect(() => {
    setGovOpen(false);
  }, [activeThread?.id]);

  const hasLinkTarget = Boolean(
    activeThread?.buildingId?.trim() || activeThread?.shareToken?.trim()
  );

  const effectiveGovOpen =
    govOpen ||
    activeThread?.status === "revoked" ||
    Boolean(activeThread?.hasCorrectionNotice) ||
    confirmLockOpen ||
    correctionNoticeOpen;

  return (
    <div className="space-y-4" data-testid="inbox-preview-slot">
      {!activeThread ? (
        <div className="rounded-[10px] border border-[#CBD5E1] bg-white p-5 text-center">
          <p className="text-base font-semibold text-[#334155]">
            열람 횟수 · 통화 메모 · 보낸 링크 잠금 관리가 이곳에 표시됩니다.
          </p>
        </div>
      ) : (
        <>
          {/* 집중 열람 먼저 연락 배너 */}
          {prioritySignal?.isPriority && !isAnon && activeThread.gateStatus !== "pending" && (
            <div
              data-testid="inbox-priority-contact-banner"
              className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 space-y-0.5"
            >
              <p className="text-sm font-bold text-amber-950">
                {prioritySignal.badgeLabel}
              </p>
              <p className="text-sm text-amber-900 break-keep">
                {prioritySignal.detailLabel}
              </p>
            </div>
          )}

          {/* 1. 상시 노출 다음 연락 약속 + 통화·상담 메모 + 통합 활동 타임라인 (INBOX-19: 모바일·드로어 즉시 접근 우선 배치) */}
          <InboxDispatchTimeline
            thread={activeThread}
            disambiguator={disambiguator}
            callNote={callNote}
            callbackAt={callbackAt}
            callbackAction={callbackAction}
            busyAction={busyAction}
            noteSaveFailure={noteSaveFailure}
            onCallNoteChange={onCallNoteChange}
            onCallbackAtChange={onCallbackAtChange}
            onCallbackActionChange={onCallbackActionChange}
            onSaveCallNote={onSaveCallNote}
            onRetryCallNote={onRetryCallNote}
            onUpdateCallbackStatus={onUpdateCallbackStatus}
          />

          {/* 2. 접이식 고객 상세 정보 · 연락처 (Col 2와 중복 방지, 기본 접힘) */}
          <details
            data-testid="inbox-client-summary-disclosure"
            className="rounded-[10px] border border-[#CBD5E1] bg-white"
          >
            <summary className="flex min-h-[44px] cursor-pointer items-center justify-between px-4 py-2.5 text-sm font-bold text-[#334155] list-none">
              <span>고객 상세 정보 · 연락처</span>
              <span aria-hidden="true">▾</span>
            </summary>
            <div
              data-testid="inbox-client-summary-card"
              className="space-y-3 border-t border-[#E2E8F0] p-4"
            >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#1D1D1F]">
                고객 요약
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                {activeThread.clientRole && !activeThread.id.startsWith("view_") && (
                  <span className="rounded border border-[#CBD5E1] bg-[#F8FAFC] px-2 py-0.5 text-sm font-bold text-[#334155]">
                    {formatClientRoleLabel(activeThread.clientRole)}
                  </span>
                )}
                <span className="rounded bg-[#F1F5F9] px-2 py-0.5 text-sm font-bold text-[#334155]">
                  {activeThread.clientGrade}
                </span>
              </div>
            </div>

            <dl className="space-y-2 text-sm">
              <PreviewEditableUnit
                unitId="ib-unit-client"
                label="고객 요약 정보"
                testId="preview-unit-inbox-client"
                badgePosition="inside"
                badgeText="✎ 눌러서 수정"
                activeBadgeText="편집 중"
                isActive={activeInboxUnitId === "ib-unit-client"}
                onActivate={onFocusEditorUnit}
                className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <dt className="font-semibold text-[#515154]">고객명</dt>
                  <dd className="font-bold text-[#1D1D1F]">
                    {activeThread.clientName}
                  </dd>
                </div>
                {activeThread.clientCompany && (
                  <div
                    data-testid="inbox-summary-client-company"
                    className="flex items-center justify-between gap-2"
                  >
                    <dt className="font-semibold text-[#515154]">소속·회사</dt>
                    <dd className="truncate font-bold text-[#1D1D1F]">
                      {activeThread.clientCompany}
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <dt className="font-semibold text-[#515154]">연락처</dt>
                  <dd className="font-bold text-[#1D1D1F]">
                    {isValidCallPhone(activeThread.clientPhone) ? (
                      <a
                        href={`tel:${activeThread.clientPhone.trim()}`}
                        data-testid="preview-call-link"
                        className="text-[#1D4ED8] hover:underline font-bold"
                      >
                        {formatPhoneKo(activeThread.clientPhone)}
                      </a>
                    ) : (
                      "전화번호 없음"
                    )}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <dt className="shrink-0 font-semibold text-[#515154]">이메일</dt>
                  <dd className="min-w-0 text-right font-bold text-[#1D1D1F]">
                    <span className="break-all">
                      {activeThread.clientEmail || "미등록 (발송 시 직접 입력)"}
                    </span>
                    {activeThread.emailDeliveryStatus === "bounced" && (
                      <span
                        data-testid="inbox-summary-email-bounced-badge"
                        className="mt-1 inline-flex items-center rounded border border-rose-300 bg-rose-50 px-2 py-0.5 text-sm font-bold text-[#991B1B]"
                      >
                        ⚠️ 이메일 반송됨
                      </span>
                    )}
                    {activeThread.emailDeliveryStatus === "complained" && (
                      <span
                        data-testid="inbox-summary-email-complained-badge"
                        className="mt-1 inline-flex items-center rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-sm font-bold text-amber-950"
                      >
                        수신차단
                      </span>
                    )}
                  </dd>
                </div>
              </PreviewEditableUnit>

              <PreviewEditableUnit
                unitId="ib-unit-todo"
                label="관심 매물 · 보낼 자료"
                testId="preview-unit-inbox-todo"
                badgePosition="inside"
                badgeText="자료 보내기 ›"
                activeBadgeText="자료 선택 중"
                isActive={activeInboxUnitId === "ib-unit-todo"}
                onActivate={onFocusEditorUnit}
                className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <dt className="font-semibold text-[#515154]">관심 매물</dt>
                  <dd className="truncate font-bold text-[#1D1D1F]">
                    {activeThread.buildingTitle}
                  </dd>
                </div>
                {activeThread.budget && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="font-semibold text-[#515154]">희망 예산</dt>
                    <dd className="truncate font-bold text-[#1D1D1F]">
                      {activeThread.budget}
                    </dd>
                  </div>
                )}
                {(activeThread.preferredRegion ||
                  (activeThread.preferredRegions &&
                    activeThread.preferredRegions.length > 0)) && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="font-semibold text-[#515154]">선호 권역</dt>
                    <dd className="truncate font-bold text-[#1D1D1F]">
                      {activeThread.preferredRegion ||
                        (activeThread.preferredRegions || []).join(", ")}
                    </dd>
                  </div>
                )}
              </PreviewEditableUnit>

              <PreviewEditableUnit
                unitId="ib-unit-message"
                label="요청·안내 메시지"
                testId="preview-unit-inbox-message"
                badgePosition="inside"
                badgeText="답장 작성 ›"
                activeBadgeText="메시지 작성 중"
                isActive={activeInboxUnitId === "ib-unit-message"}
                onActivate={onFocusEditorUnit}
                className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2.5 space-y-2"
              >
                {!isAnon &&
                activeThread.cleanMessage?.trim() &&
                activeThread.cleanMessage.trim() !== (activeThread.freeMemo || "").trim() ? (
                  <div
                    data-testid="inbox-summary-clean-message"
                    className="rounded-md border border-[#CBD5E1] bg-white px-3 py-2 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <dt className="font-semibold text-[#515154]">요청·문의 내용</dt>
                      <span
                        data-testid="inbox-summary-provenance-badge"
                        className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-sm font-bold text-amber-950"
                      >
                        고객 문의
                      </span>
                    </div>
                    <dd className="font-medium text-[#1D1D1F] whitespace-pre-line break-words">
                      {activeThread.cleanMessage.trim()}
                    </dd>
                  </div>
                ) : (
                  <div
                    data-testid="inbox-summary-clean-message"
                    className="rounded-md border border-dashed border-[#CBD5E1] bg-white px-3 py-2 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <dt className="font-semibold text-[#515154]">요청·문의 내용</dt>
                      <span
                        data-testid="inbox-summary-provenance-badge"
                        className={`inline-flex items-center rounded border px-2 py-0.5 text-sm font-bold ${
                          isAnon || activeThread.openCount > 0
                            ? "border-blue-200 bg-blue-50 text-[#1E3A8A]"
                            : "border-slate-200 bg-slate-100 text-slate-700"
                        }`}
                      >
                        {isAnon || activeThread.openCount > 0 ? "자료 열람" : "중개사 메모"}
                      </span>
                    </div>
                    <dd className="text-sm font-medium text-[#515154]">문의 없음</dd>
                  </div>
                )}
                {activeThread.freeMemo?.trim() && (
                  <div className="rounded-md border border-[#CBD5E1] bg-white px-3 py-2 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="font-semibold text-[#515154]">상담 메모</dt>
                      <span className="inline-flex items-center rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-sm font-bold text-slate-800">
                        중개사 메모
                      </span>
                    </div>
                    <dd className="font-medium text-[#1D1D1F] whitespace-pre-line break-words">
                      {activeThread.freeMemo}
                    </dd>
                  </div>
                )}
              </PreviewEditableUnit>
              <PreviewEditableUnit
                unitId="ib-unit-history"
                label={isAnon ? "이 매물의 내부 메모 · 익명 열람 기록" : "열람 횟수 및 상담 기록"}
                testId="preview-unit-inbox-history"
                badgePosition="inside"
                badgeText="메모 남기기 ›"
                activeBadgeText="상담 메모"
                isActive={activeInboxUnitId === "ib-unit-history"}
                onActivate={onFocusEditorUnit}
                className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <dt className="font-semibold text-[#515154]">고객 반응</dt>
                  <dd
                    data-testid="inbox-client-reaction-badge"
                    className={`font-bold ${
                      activeThread.openCount > 0 ? "text-[#1D4ED8]" : "text-[#334155]"
                    }`}
                  >
                    {activeThread.openCount > 0
                      ? `열람 ${activeThread.openCount}회${
                          activeThread.dwellSeconds && activeThread.dwellSeconds > 0
                            ? ` · 체류 ${activeThread.dwellSeconds}초`
                            : ""
                        }`
                      : "미열람"}
                  </dd>
                </div>
                {activeThread.focusedSections &&
                  activeThread.focusedSections.length > 0 && (
                    <p className="mt-1 text-sm text-[#515154]">
                      집중 열람 항목: {activeThread.focusedSections.join(" · ")}
                    </p>
                  )}
              </PreviewEditableUnit>
              <div className="flex items-center justify-between gap-2 pt-1">
                <dt className="font-semibold text-[#515154]">뉴스레터</dt>
                <dd>
                  <button
                    type="button"
                    data-testid="toggle-newsletter-btn"
                    disabled={Boolean(busyAction) || isAnon}
                    aria-disabled={isAnon}
                    title={isAnon ? "고객 연락처를 등록한 뒤 수신 설정을 변경할 수 있습니다" : undefined}
                    onClick={onToggleNewsletter}
                    className={`inline-flex min-h-[44px] items-center justify-center rounded-md border px-3 py-1.5 text-sm font-bold transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                      isAnon
                        ? "border-[#E2E8F0] bg-[#F8FAFC] text-slate-500"
                        : activeThread.newsletterSubscribed
                        ? "border-emerald-300 bg-emerald-50 text-[#047857] hover:bg-emerald-100"
                        : activeThread.newsletterStatus === "pending" ||
                          (activeThread.id.startsWith("sub_") &&
                            (activeThread.cleanMessage || "").includes("수신 확인 대기"))
                        ? "border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100"
                        : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    {isAnon
                      ? "고객 등록 후 설정"
                      : activeThread.newsletterSubscribed
                      ? "수신 동의"
                      : activeThread.newsletterStatus === "pending" ||
                        (activeThread.id.startsWith("sub_") &&
                          (activeThread.cleanMessage || "").includes("수신 확인 대기"))
                      ? "인증 대기"
                      : "미구독"}
                  </button>
                </dd>
              </div>
            </dl>

            {/* 고객 정보 수정 / 직접 등록 고객 삭제 버튼 */}
            {!activeThread.id.startsWith("view_") && (
              <div
                className={`grid gap-2 border-t border-[#E2E8F0] pt-3 ${
                  activeThread.id.startsWith("custom_")
                    ? "grid-cols-2"
                    : "grid-cols-1"
                }`}
              >
                <button
                  type="button"
                  data-testid="edit-custom-client-btn"
                  disabled={Boolean(busyAction)}
                  onClick={onOpenEditCustomClient}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm font-bold text-[#1D1D1F] hover:bg-[#F8FAFC] disabled:opacity-50 cursor-pointer"
                >
                  정보 수정
                </button>
                {activeThread.id.startsWith("custom_") && (
                  <button
                    type="button"
                    data-testid="delete-custom-client-btn"
                    disabled={Boolean(busyAction)}
                    onClick={onRequestDeleteCustomClient}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-bold text-[#991B1B] hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                  >
                    고객 삭제
                  </button>
                )}
              </div>
            )}
            </div>
          </details>

          {/* 3. 접이식 전용 링크 잠금 · 수치 정정 관리 */}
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
                    : activeThread.hasCorrectionNotice
                    ? "bg-amber-50 text-amber-950 border border-amber-200"
                    : !hasLinkTarget
                    ? "bg-[#F1F5F9] text-[#515154]"
                    : "bg-emerald-50 text-[#047857] border border-emerald-200"
                }`}
              >
                {activeThread.status === "revoked"
                  ? TERMS.linkLockedBadge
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
                  className="mb-2.5 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 text-sm font-semibold text-[#515154]"
                >
                  {isAnon
                    ? "익명 열람 스레드에는 고객별 링크 잠금·정정 안내를 사용할 수 없습니다"
                    : "연결된 매물이 없어 링크 관리가 비활성화됩니다"}
                </p>
              )}
              {activeThread.status === "revoked" ? (
                <div className="space-y-2">
                  <p className="text-sm text-[#991B1B]">
                    이 고객에게 보낸 전용 링크는 현재 잠겨 있어 열람이 차단됩니다.
                  </p>
                  <button
                    type="button"
                    data-testid="unlock-share-link-btn"
                    disabled={Boolean(busyAction)}
                    onClick={onUnlockLink}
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
                    onClick={onOpenConfirmLock}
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
                        onChange={(e) => onLockEntireBuildingChange(e.target.checked)}
                        className="h-5 w-5 rounded border-[#94A3B8] text-[#991B1B] focus:ring-rose-500"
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
                      onClick={onConfirmLockLink}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[#991B1B] px-3 py-2 text-sm font-bold text-white hover:bg-rose-900 disabled:opacity-50 cursor-pointer"
                    >
                      잠그기
                    </button>
                    <button
                      type="button"
                      data-testid="cancel-lock-link-btn"
                      onClick={onCancelConfirmLock}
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
                        : "bg-[#F1F5F9] text-[#515154]"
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
                      onClick={onClearCorrectionNotice}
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
                    onClick={onOpenCorrectionNotice}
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
                      onChange={(e) => onCorrectionNoticeTextChange(e.target.value)}
                      placeholder="예: 3층 임대료 조건이 정정되었습니다."
                      className="w-full min-h-[48px] rounded-md border border-[#94A3B8] bg-white px-3 py-2 text-base text-[#1D1D1F] focus:border-[#1D4ED8] focus:outline-none"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        data-testid="submit-correction-notice-btn"
                        disabled={Boolean(busyAction)}
                        onClick={onPublishCorrectionNotice}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-amber-600 px-3 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                      >
                        정정 안내 게시
                      </button>
                      <button
                        type="button"
                        data-testid="cancel-correction-notice-btn"
                        onClick={onCancelCorrectionNotice}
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
        </>
      )}
    </div>
  );
}
