"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Card4ConfirmCard } from "@/components/broker/deal-card/Card4ConfirmCard";
import {
  PairedMemoTopCard,
  type MemoOnlyPersistenceBanner,
  type SelectiveMemoApplyPrompt,
} from "@/components/broker/deal-card/PairedMemoTopCard";
import type { PreviewLifecycleState } from "@/components/workspace/preview-sync/useEditorPreviewSync";
import type { Card4Data, DealCardGenerationSource } from "@/lib/deal-card/card4-schema";
import type { DealCardFieldDiff } from "@/lib/deal-card/readiness";
import {
  reconcileCard4WithLinkedIm,
  type LinkedImSpecSummary,
  type UnconvertedMemoItem,
} from "@/lib/deal-card/memo-pairing";
import { TERMS } from "@/lib/ux/lexicon";
import {
  TrendIncomingBanner,
  useTrendIncomingApply,
} from "@/components/trends/TrendHandoffBridge";
import type { BuildingListItem } from "./dealcards-types";

export interface DealCardEditorColumnProps {
  selectedMemoOnly: UnconvertedMemoItem | null;
  activeItem: BuildingListItem | null;
  liveCanonicalId?: string | null;
  isSampleCard: boolean;
  isBlankCard: boolean;
  isAwaitingMemoGeneration: boolean;
  hasSavedMemos?: boolean;
  activeMemoText: string;
  isGeneratingFromMemo: boolean;
  memoSaveStatus: "idle" | "saving" | "saved";
  memoPersistenceBanner?: MemoOnlyPersistenceBanner | null;
  activeGenerationSource: DealCardGenerationSource;
  memoTextareaRef: React.RefObject<HTMLTextAreaElement | null>;
  editorTargetId: string;
  effectiveCard4: Card4Data;
  publishedHeadline?: string | null;
  fieldDiffs?: DealCardFieldDiff[];
  previewLifecycle?: PreviewLifecycleState;
  liveUrl?: string | null;
  publishError?: { message: string; code?: string } | null;
  isTargetMissing?: boolean;
  onPickOtherFromMissing?: () => void;
  onNewMemoFromMissing?: () => void;
  managementName?: string;
  internalCode?: string;
  exactAddress?: string;
  pnu?: string;
  onPrivateMetaChange?: (patch: {
    managementName?: string;
    internalCode?: string;
    exactAddress?: string;
    pnu?: string;
  }) => void;
  isCreatingIm?: boolean;
  imCreateError?: string | null;
  onCreateLinkedIm?: () => void;
  selectiveApplyPrompt?: SelectiveMemoApplyPrompt | null;
  onLogDelivery?: (note?: string) => Promise<void> | void;
  returnToPreSendLabel?: string | null;
  onReturnToPreSend?: () => void;
  onPreviewPoint?: (pointIndex: 0 | 1 | 2) => void;
  onResyncPublished?: () => void;
  onCopyLiveUrl?: (url: string) => void;
  onCreateNew: () => void;
  onFillSample: () => void;
  onMemoTextChange: (nextText: string) => void;
  onGenerateFromMemo: () => void;
  onSaveMemoOnly: () => void;
  onSkipMemoManual: () => void;
  onOpenMemoImportModal: () => void;
  onCardChange: (targetId: string, next: Card4Data) => void;
  onHeadlineOnlyChange?: (targetId: string, headline: string) => void;
  onFocusEditorUnit: (unitId: string) => void;
  onOpenImForBuilding: (buildingId: string) => void;
  imTargetHref?: string;
  imTargetStatus?: "linked" | "ambiguous" | "none";
  onOpenImTarget?: (href: string) => void;
  areaBasisNotice?: { manualLabel: string; ledgerLabel: string } | null;
  onSelectAreaBasis?: (basis: "manual" | "ledger") => void;
  editorNotices?: ReadonlyArray<{ code: string; text: string }>;
  onEditorNoticesChange?: (next: Array<{ code: string; text: string }>) => void;
  linkedImSummary?: LinkedImSpecSummary | null;
  justRefilledTick?: number;
}

export function DealCardEditorColumn({
  selectedMemoOnly,
  activeItem,
  liveCanonicalId = null,
  isSampleCard,
  isBlankCard,
  isAwaitingMemoGeneration,
  hasSavedMemos = true,
  activeMemoText,
  isGeneratingFromMemo,
  memoSaveStatus,
  memoPersistenceBanner = null,
  activeGenerationSource,
  memoTextareaRef,
  editorTargetId,
  effectiveCard4,
  publishedHeadline,
  fieldDiffs,
  previewLifecycle,
  liveUrl,
  publishError,
  isTargetMissing = false,
  onPickOtherFromMissing,
  onNewMemoFromMissing,
  managementName = "",
  internalCode = "",
  exactAddress = "",
  pnu = "",
  onPrivateMetaChange,
  isCreatingIm = false,
  imCreateError = null,
  onCreateLinkedIm,
  selectiveApplyPrompt = null,
  onLogDelivery,
  returnToPreSendLabel = null,
  onReturnToPreSend,
  onPreviewPoint,
  onResyncPublished,
  onCopyLiveUrl,
  onCreateNew,
  onFillSample,
  onMemoTextChange,
  onGenerateFromMemo,
  onSaveMemoOnly,
  onSkipMemoManual,
  onOpenMemoImportModal,
  onCardChange,
  onHeadlineOnlyChange,
  onFocusEditorUnit,
  onOpenImForBuilding,
  imTargetHref,
  imTargetStatus,
  onOpenImTarget,
  areaBasisNotice = null,
  onSelectAreaBasis,
  editorNotices,
  onEditorNoticesChange,
  linkedImSummary = null,
  justRefilledTick = 0,
}: DealCardEditorColumnProps) {
  const [showRefilledHighlight, setShowRefilledHighlight] = useState(false);
  const [deliveryNoteInput, setDeliveryNoteInput] = useState("");
  const [showDeliveryForm, setShowDeliveryForm] = useState(false);
  const [isLoggingDelivery, setIsLoggingDelivery] = useState(false);
  const isRevisitPublished = Boolean(
    !isAwaitingMemoGeneration &&
      !isBlankCard &&
      !selectedMemoOnly &&
      activeItem?.status === "sent"
  );
  const [isPrivateMetaExpanded, setIsPrivateMetaExpanded] = useState(!isRevisitPublished);

  useEffect(() => {
    setIsPrivateMetaExpanded(!isRevisitPublished);
  }, [editorTargetId, isRevisitPublished]);

  const jumpToEditorField = (selector: string) => {
    const el = document.querySelector<HTMLElement>(selector);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus();
    }
  };

  const imReconciliation = reconcileCard4WithLinkedIm(effectiveCard4, linkedImSummary);

  useEffect(() => {
    if (!justRefilledTick || justRefilledTick <= 0) {
      setShowRefilledHighlight(false);
      return;
    }
    setShowRefilledHighlight(true);
    const timer = window.setTimeout(() => {
      setShowRefilledHighlight(false);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [justRefilledTick]);

  const {
    pendingApply: pendingTrendApply,
    consumePending: consumeTrendApply,
    dismissPending: dismissTrendApply,
  } = useTrendIncomingApply("dealcards");
  const [privateReviewMemo, setPrivateReviewMemo] = useState<string>("");
  const [prevPrivateReviewMemo, setPrevPrivateReviewMemo] = useState<string | null>(null);

  if (isTargetMissing) {
    return (
      <div
        data-testid="dealcard-missing-target-state"
        role="alert"
        className="rounded-xl border border-amber-300 bg-amber-50 p-6 text-center space-y-4"
      >
        <div className="space-y-1.5">
          <p className="text-lg font-extrabold text-amber-950 break-keep">
            이 매물을 찾을 수 없습니다 (삭제되었거나 보관함으로 이동됨)
          </p>
          <p className="text-sm font-medium text-amber-900 break-keep">
            다른 매물을 잘못 덮어쓰지 않도록 자동 선택하지 않았습니다. 아래에서 원하는 작업을 골라 주세요.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {onPickOtherFromMissing && (
            <button
              type="button"
              data-testid="dealcard-missing-pick-other-btn"
              onClick={onPickOtherFromMissing}
              className="min-h-[44px] px-4 py-2 rounded-[10px] border border-[#CBD5E1] bg-white hover:bg-slate-50 text-slate-900 text-sm font-bold cursor-pointer"
            >
              목록에서 다른 매물 고르기
            </button>
          )}
          {onNewMemoFromMissing && (
            <button
              type="button"
              data-testid="dealcard-missing-new-memo-btn"
              onClick={onNewMemoFromMissing}
              className="min-h-[44px] px-4 py-2 rounded-[10px] bg-[#1E40AF] hover:bg-[#1E3A8A] text-white text-sm font-bold cursor-pointer"
            >
              매물 메모 쓰기
            </button>
          )}
        </div>
      </div>
    );
  }

  const showInlineStatusStrip = Boolean(
    activeItem?.status === "sent" || previewLifecycle === "published_dirty" || publishError
  );

  const pairedMemoNode = (
    <PairedMemoTopCard
      mode={isAwaitingMemoGeneration ? "capture" : "paired"}
      memoText={activeMemoText}
      onMemoTextChange={onMemoTextChange}
      onGenerateFromMemo={onGenerateFromMemo}
      onSaveMemoOnly={onSaveMemoOnly}
      onSkipMemoManual={onSkipMemoManual}
      onFillSample={!selectedMemoOnly ? onFillSample : undefined}
      showSampleFill={!isAwaitingMemoGeneration && isBlankCard && !selectedMemoOnly}
      hasSavedMemos={hasSavedMemos}
      onOpenMemoImportModal={onOpenMemoImportModal}
      isGenerating={isGeneratingFromMemo}
      memoSaveStatus={memoSaveStatus}
      memoPersistenceBanner={memoPersistenceBanner}
      generationSource={activeGenerationSource}
      textareaRef={memoTextareaRef}
      selectiveApplyPrompt={selectiveApplyPrompt}
      extractedPrivateEntities={activeItem?.extractedPrivateEntities ?? null}
    />
  );

  const isUrgentStatusStrip = Boolean(
    previewLifecycle === "published_dirty" || publishError
  );

  return (
    <div className="flex flex-col gap-3 sm:gap-5">
      {pendingTrendApply && (
        <TrendIncomingBanner
          payload={pendingTrendApply}
          onDismiss={dismissTrendApply}
          onApply={(p) => {
            setPrevPrivateReviewMemo(privateReviewMemo);
            setPrivateReviewMemo(p.appliedContent.body);
            consumeTrendApply();
          }}
        />
      )}
      {privateReviewMemo && (
        <div
          data-testid="dealcard-private-trend-memo"
          className="rounded-[12px] border border-[#CFBEF6] bg-[#F1EEFF]/60 p-3 space-y-1.5 text-sm text-[#19253B]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-extrabold text-[#5032A9]">
              내부 확인 메모 (고객 공개 티저 미포함)
            </span>
            {prevPrivateReviewMemo !== null && (
              <button
                type="button"
                data-testid="dealcard-private-memo-undo-btn"
                onClick={() => {
                  setPrivateReviewMemo(prevPrivateReviewMemo);
                  setPrevPrivateReviewMemo(null);
                }}
                className="min-h-[44px] px-2 text-sm font-bold text-[#5032A9] underline cursor-pointer"
              >
                이전 메모 복원
              </button>
            )}
          </div>
          <p className="leading-relaxed">{privateReviewMemo}</p>
        </div>
      )}
      {showInlineStatusStrip && (
        <div
          data-testid="dealcard-inline-status-strip"
          className={`xl:hidden space-y-2 ${
            isUrgentStatusStrip ? "order-0" : "order-2 sm:order-0"
          }`}
        >
          {(activeItem?.status === "sent" || previewLifecycle === "published_dirty") && (
            <div
              className={`rounded-xl border px-3 py-2 ${
                previewLifecycle === "published_dirty"
                  ? "border-amber-300 bg-amber-50 text-amber-950 space-y-2"
                  : "border-emerald-200 bg-emerald-50/80 text-emerald-950 flex flex-wrap items-center justify-between gap-2"
              }`}
            >
              {previewLifecycle === "published_dirty" ? (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-bold leading-snug">
                      수정본 미반영
                    </p>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onResyncPublished && (
                        <button
                          type="button"
                          data-testid="dealcard-inline-resync-btn"
                          onClick={onResyncPublished}
                          className="min-h-[44px] rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-extrabold text-white transition hover:bg-slate-800 cursor-pointer shrink-0"
                        >
                          다시 올리기
                        </button>
                      )}
                    </div>
                  </div>
                  {(publishedHeadline?.trim() || effectiveCard4.headline?.trim() || (fieldDiffs && fieldDiffs.length > 0)) && (
                    <details className="group">
                      <summary className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-amber-900 hover:underline cursor-pointer list-none select-none">
                        <span>공개본과 차이 보기 ▾</span>
                      </summary>
                      <div
                        data-testid="dealcard-inline-title-diff"
                        className="mt-1 rounded-lg border border-amber-300/90 bg-white/90 px-2.5 py-1.5 text-sm leading-snug text-slate-900 space-y-0.5"
                      >
                        {publishedHeadline?.trim() && (
                          <p className="break-keep">
                            <span className="font-bold text-emerald-800">공개본:</span>{" "}
                            <span className="font-extrabold">「{publishedHeadline.trim()}」</span>
                          </p>
                        )}
                        {effectiveCard4.headline?.trim() &&
                          effectiveCard4.headline.trim() !== publishedHeadline?.trim() && (
                            <p className="break-keep">
                              <span className="font-bold text-amber-900">수정본:</span>{" "}
                              <span className="font-extrabold">「{effectiveCard4.headline.trim()}」</span>
                            </p>
                          )}
                        {(fieldDiffs || [])
                          .filter((d) => d.label !== "한 줄 제목")
                          .map((diff) => (
                            <p key={diff.label} className="break-keep">
                              <span className="font-bold text-slate-800">{diff.label}:</span>{" "}
                              <span className="text-emerald-800 font-semibold">{diff.liveValue || "(비어 있음)"}</span>{" "}
                              <span aria-hidden="true">→</span>{" "}
                              <span className="text-amber-900 font-extrabold">{diff.draftValue || "(비어 있음)"}</span>
                            </p>
                          ))}
                      </div>
                    </details>
                  )}
                </div>
              ) : (
                <>
                  <details className="sm:hidden w-full group">
                    <summary className="flex min-h-[44px] items-center justify-between gap-2 text-sm font-bold cursor-pointer list-none select-none">
                      <span
                        data-testid="dealcard-inline-published-clean-label"
                        className="inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <span className="inline-block h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
                        <span>공개 중 · 링크로 열람</span>
                      </span>
                      <span className="text-emerald-800 font-bold" aria-hidden="true">▾</span>
                    </summary>
                    <div className="pt-2 flex flex-wrap items-center gap-1.5">
                      {liveUrl && (
                        <>
                          <a
                            href={liveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-bold text-slate-900 hover:bg-slate-100 whitespace-nowrap"
                          >
                            열기 ↗
                          </a>
                          {onCopyLiveUrl && (
                            <button
                              type="button"
                              onClick={() => onCopyLiveUrl(liveUrl)}
                              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-bold text-slate-900 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                            >
                              링크 복사
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </details>
                  <span
                    className="hidden sm:inline-flex items-center gap-1.5 text-sm font-bold whitespace-nowrap"
                  >
                    <span className="inline-block h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
                    <span>공개 중 · 링크로 열람</span>
                  </span>
                  <div className="hidden sm:flex flex-wrap items-center gap-1.5">
                    {liveUrl && (
                      <>
                        <a
                          href={liveUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="dealcard-inline-live-link"
                          className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-bold text-slate-900 hover:bg-slate-100 whitespace-nowrap"
                        >
                          열기 ↗
                        </a>
                        {onCopyLiveUrl && (
                          <button
                            type="button"
                            data-testid="dealcard-inline-copy-btn"
                            onClick={() => onCopyLiveUrl(liveUrl)}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-bold text-slate-900 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                          >
                            링크 복사
                          </button>
                        )}
                      </>
                    )}
                    {activeItem?.status === "sent" && (onCreateLinkedIm || onOpenImTarget) && (
                      <button
                        type="button"
                        data-testid="dealcard-editor-mobile-handoff-im-btn"
                        disabled={isCreatingIm}
                        onClick={() => {
                          if (imTargetStatus === "linked" && imTargetHref && onOpenImTarget) {
                            onOpenImTarget(imTargetHref);
                            return;
                          }
                          if (onCreateLinkedIm) {
                            onCreateLinkedIm();
                            return;
                          }
                          if (imTargetHref && onOpenImTarget) {
                            onOpenImTarget(imTargetHref);
                          }
                        }}
                        className="xl:hidden inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#1E293B] bg-[#1E293B] hover:bg-[#0F172A] disabled:opacity-60 px-3 py-1 text-sm font-extrabold text-white transition cursor-pointer whitespace-nowrap"
                      >
                        {isCreatingIm ? "준비 중…" : "IM →"}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {publishError && (
            <div
              role="alert"
              data-testid="dealcard-inline-publish-error"
              className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-red-900 space-y-2"
            >
              <p className="text-sm font-bold leading-relaxed">
                ⚠ {publishError.message}
              </p>
              {publishError.code === "STATUTORY_DISCLOSURE_INCOMPLETE" && (
                <Link
                  href="/broker/profile"
                  data-testid="dealcard-inline-publish-error-profile-link"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-red-700 px-4 py-2 text-sm font-extrabold text-white transition hover:bg-red-800"
                >
                  중개사 프로필 완성하기 →
                </Link>
              )}
            </div>
          )}
        </div>
      )}

      {isSampleCard && (
        <div
          data-testid="dealcard-sample-banner"
          className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2.5"
        >
          <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-amber-950">
            <span
              data-testid="dealcard-sample-badge"
              className="inline-flex items-center rounded-md bg-amber-200 px-2 py-0.5 text-sm font-extrabold text-amber-950"
            >
              [체험 예시]
            </span>
            <span>💡 예시 딜카드(마포구 서교동)입니다.</span>
          </p>
          <button
            type="button"
            data-testid="dealcard-sample-reset-btn"
            data-theme-lock="dark"
            onClick={onCreateNew}
            className="min-h-[44px] px-3.5 py-1.5 rounded-xl bg-amber-900 hover:bg-amber-950 text-white text-sm font-extrabold transition cursor-pointer shrink-0 whitespace-nowrap"
          >
            새 빈 딜카드
          </button>
        </div>
      )}

      {returnToPreSendLabel && onReturnToPreSend && (
        <div
          data-testid="dealcard-return-to-presend-chip"
          className="rounded-xl border border-blue-300 bg-blue-50 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="text-sm font-bold text-blue-950">
            수정 후 카톡 보내기 확인 창으로 바로 돌아갈 수 있습니다 ({returnToPreSendLabel})
          </span>
          <button
            type="button"
            onClick={onReturnToPreSend}
            className="min-h-[44px] px-3.5 py-1.5 rounded-[10px] bg-[#1E40AF] hover:bg-[#1E3A8A] text-white text-sm font-bold cursor-pointer shrink-0"
          >
            ← 확인 창으로 돌아가기
          </button>
        </div>
      )}

      {isRevisitPublished && activeItem && (() => {
        const revisitName =
          managementName.trim() ||
          activeItem.title ||
          effectiveCard4.region ||
          "공개 매물";
        const revisitHeadline = (effectiveCard4.headline || "").trim();
        return (
          <div
            data-testid="dealcard-revisit-overview"
            className={`${
              showInlineStatusStrip ? "hidden xl:flex" : "flex"
            } rounded-[10px] border border-[#64748B] bg-white px-3.5 py-2 flex-wrap items-center justify-between gap-2`}
          >
            <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="font-bold text-[#0F172A] truncate">
                {revisitName}
              </span>
              {revisitHeadline && revisitHeadline !== revisitName && (
                <>
                  <span aria-hidden="true" className="text-[#64748B]">·</span>
                  <span className="font-semibold text-[#334155] truncate">
                    {revisitHeadline}
                  </span>
                </>
              )}
              <span aria-hidden="true" className="text-[#64748B]">·</span>
              <span className="font-bold text-[#0F172A] tabular-nums">
                {(effectiveCard4.priceBand || "").trim() || "미입력"}
              </span>
              <span
                data-testid="dealcard-revisit-diff-status"
                className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-sm font-semibold shrink-0 ${
                  previewLifecycle === "published_dirty"
                    ? "border-amber-300 bg-amber-50 text-amber-950"
                    : "border-emerald-200 bg-emerald-50 text-emerald-900"
                }`}
              >
                {previewLifecycle === "published_dirty"
                  ? "초안 수정됨 · 반영 대기"
                  : "고객 화면과 동일"}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="dealcard-revisit-jump-headline"
                onClick={() => jumpToEditorField("#card4-headline-input")}
                className="min-h-[44px] px-3 py-1 rounded-[8px] border border-[#64748B] bg-white hover:bg-slate-50 text-sm font-semibold text-[#334155] cursor-pointer"
              >
                제목 수정
              </button>
              <button
                type="button"
                data-testid="dealcard-revisit-jump-priceband"
                onClick={() => jumpToEditorField("#card4-priceband-input")}
                className="min-h-[44px] px-3 py-1 rounded-[8px] border border-[#64748B] bg-white hover:bg-slate-50 text-sm font-semibold text-[#334155] cursor-pointer"
              >
                가격 수정
              </button>
            </div>
          </div>
        );
      })()}

      <div className="flex flex-col gap-4">
        <div className="order-1">
          {pairedMemoNode}
        </div>

        <div
          data-testid="dealcard-card4-stage"
          data-collapsed={isAwaitingMemoGeneration ? "true" : "false"}
          aria-hidden={isAwaitingMemoGeneration ? "true" : undefined}
          className={
            isAwaitingMemoGeneration
              ? "hidden"
              : "order-2 space-y-5"
          }
        >
        {showRefilledHighlight && !isAwaitingMemoGeneration && (
          <div
            data-testid="dealcard-refilled-pill"
            role="status"
            className="sr-only"
          >
            비공개 정보를 가린 딜카드가 채워졌습니다
          </div>
        )}
        {!isAwaitingMemoGeneration && activeItem && imReconciliation.hasMismatch && (
          <div
            role="status"
            data-testid="dealcard-im-spec-mismatch-banner"
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-[12px] border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-950"
          >
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-sm font-bold leading-snug break-keep">
                연결된 IM 제원({imReconciliation.summaryLabel})과 딜카드 표기가 다릅니다.
              </p>
              <p className="text-sm font-medium text-amber-900 break-keep">
                {imReconciliation.reasons.join(" · ")}
              </p>
            </div>
            <button
              type="button"
              data-testid="dealcard-sync-from-im-btn"
              onClick={() => onCardChange(editorTargetId, imReconciliation.reconciledCard4)}
              className="min-h-[44px] shrink-0 rounded-[8px] bg-[#1E293B] px-3.5 py-2 text-sm font-bold text-white transition hover:bg-[#1D1D1F] cursor-pointer whitespace-nowrap"
            >
              IM 제원으로 맞추기
            </button>
          </div>
        )}
        <Card4ConfirmCard
          key={editorTargetId || "memo-only"}
          card4={effectiveCard4}
          memoText={activeMemoText}
          extractedPrivateEntities={activeItem?.extractedPrivateEntities ?? null}
          exactAddress={exactAddress}
          onExactAddressChange={
            onPrivateMetaChange
              ? (nextAddress) =>
                  onPrivateMetaChange({
                    exactAddress: nextAddress,
                    ...(pnu ? { pnu } : {}),
                  })
              : undefined
          }
          onPrivateAddressSave={(addr) => {
            const cleanAddr = addr.trim();
            if (!cleanAddr) return;
            if ((activeMemoText || "").includes(cleanAddr)) return;
            const prefix = (activeMemoText || "").trim();
            onMemoTextChange(prefix ? `${prefix}\n[지번 메모] ${cleanAddr}` : `[지번 메모] ${cleanAddr}`);
          }}
          onChange={(next) => onCardChange(editorTargetId, next)}
          onHeadlineOnlyChange={
            onHeadlineOnlyChange
              ? (headline) => onHeadlineOnlyChange(editorTargetId, headline)
              : undefined
          }
          onFocusUnit={onFocusEditorUnit}
          onPreviewPoint={onPreviewPoint}
          areaBasisNotice={areaBasisNotice}
          onSelectAreaBasis={onSelectAreaBasis}
          editorNotices={editorNotices}
          onEditorNoticesChange={onEditorNoticesChange}
        />

        {!isAwaitingMemoGeneration && activeItem && (() => {
          const targetImBuildingId = liveCanonicalId || activeItem.id;
          const resolvedImHref =
            imTargetHref ||
            `/broker/w/im?buildingId=${encodeURIComponent(targetImBuildingId)}`;
          const resolvedImStatus =
            imTargetStatus ?? (linkedImSummary ? "linked" : "none");
          const openImLabel = isCreatingIm
            ? "공적장부·장점 불러오는 중…"
            : resolvedImStatus === "linked"
              ? "연결된 제안서(IM) 열기 →"
              : resolvedImStatus === "ambiguous"
                ? "제안서(IM) 버전 선택 →"
                : "제안서(IM) 만들기 →";
          return (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-2.5">
              <span className="text-sm font-bold text-[#334155]">
                제안서(IM)
              </span>
              <a
                href={resolvedImHref}
                data-testid="dealcard-open-im-link"
                aria-disabled={isCreatingIm ? "true" : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                    return;
                  }
                  e.preventDefault();
                  if (isCreatingIm) return;
                  if (resolvedImStatus === "none" && onCreateLinkedIm) {
                    onCreateLinkedIm();
                    return;
                  }
                  if (onOpenImTarget) {
                    onOpenImTarget(resolvedImHref);
                  } else {
                    onOpenImForBuilding(targetImBuildingId);
                  }
                }}
                className={`min-h-[48px] px-4 py-2 rounded-[8px] bg-[#1E293B] hover:bg-[#1D1D1F] text-white text-sm font-bold transition-colors cursor-pointer inline-flex items-center shrink-0 whitespace-nowrap ${
                  isCreatingIm ? "opacity-60 pointer-events-none" : ""
                }`}
              >
                {openImLabel}
              </a>
            </div>
          );
        })()}
        </div>
      </div>

      {!isAwaitingMemoGeneration && activeItem && !selectedMemoOnly && (
        <div
          data-testid="dealcard-private-meta-bar"
          className="rounded-[10px] border border-[#64748B] bg-white px-3.5 py-2.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#334155]">
              내 관리명 · 코드
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {isRevisitPublished && (
                <button
                  type="button"
                  data-testid="dealcard-private-meta-toggle"
                  aria-expanded={isPrivateMetaExpanded}
                  onClick={() => setIsPrivateMetaExpanded((v) => !v)}
                  className="min-h-[44px] px-3 py-1 rounded-[8px] border border-[#64748B] bg-white hover:bg-slate-50 text-[#334155] text-sm font-bold cursor-pointer"
                >
                  {isPrivateMetaExpanded ? "관리 정보 접기" : "관리 정보·전달 기록 열기"}
                </button>
              )}
              {previewLifecycle === "published_dirty" && (
                <button
                  type="button"
                  data-testid="dealcard-quick-diff-btn"
                  onClick={() => {
                    window.dispatchEvent(
                      new CustomEvent("workspace:open-preview", {
                        detail: { focusSelector: '[data-testid="preview-causality-bar"]' },
                      })
                    );
                  }}
                  className="min-h-[44px] px-3 py-1 rounded-[8px] border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-sm font-bold cursor-pointer"
                >
                  고객 화면과 차이 보기
                </button>
              )}
            </div>
          </div>
          {imCreateError && (
            <div
              role="alert"
              data-testid="dealcard-im-create-error"
              className="rounded-[8px] border border-red-300 bg-red-50 px-3 py-2 text-sm font-bold text-red-900"
            >
              ⚠ {imCreateError}
            </div>
          )}
          {isPrivateMetaExpanded && onPrivateMetaChange && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                data-testid="dealcard-private-management-name-input"
                aria-label="나만 보는 매물 관리명"
                value={managementName}
                onChange={(e) => onPrivateMetaChange({ managementName: e.target.value })}
                placeholder="내 관리 별칭 (예: 서교동 김대표 매물)"
                className="min-h-[44px] rounded-[8px] border border-[#64748B] bg-white px-3 py-1.5 text-sm font-medium text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
              />
              <input
                type="text"
                data-testid="dealcard-private-internal-code-input"
                aria-label="내부 매물 코드"
                value={internalCode}
                onChange={(e) => onPrivateMetaChange({ internalCode: e.target.value })}
                placeholder="내부 관리 코드 (예: DC-204)"
                className="min-h-[44px] rounded-[8px] border border-[#64748B] bg-white px-3 py-1.5 text-sm font-medium text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          )}
          {isPrivateMetaExpanded && activeItem.status === "sent" && onLogDelivery && (
            <div className="pt-1 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-medium text-[#475569]">
                {Array.isArray(activeItem.deliveryLogs) && activeItem.deliveryLogs.length > 0
                  ? `전달 기록됨 (${activeItem.deliveryLogs.length}회${
                      activeItem.deliveryLogs[0]?.recipientNote
                        ? ` · ${activeItem.deliveryLogs[0].recipientNote}`
                        : ""
                    })`
                  : "직접 남긴 전달 기록 없음 (링크 공개와 별도)"}
              </div>
              {!showDeliveryForm ? (
                <button
                  type="button"
                  data-testid="dealcard-log-delivery-btn"
                  onClick={() => setShowDeliveryForm(true)}
                  className="min-h-[44px] px-3 py-1 rounded-[8px] border border-[#64748B] bg-white hover:bg-slate-50 text-sm font-bold text-[#0F172A] cursor-pointer"
                >
                  전달 기록 남기기
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                  <input
                    type="text"
                    data-testid="dealcard-delivery-note-input"
                    value={deliveryNoteInput}
                    onChange={(e) => setDeliveryNoteInput(e.target.value)}
                    placeholder="누구에게 보냈는지 메모 (선택)"
                    className="min-h-[44px] flex-1 sm:w-52 rounded-[8px] border border-[#64748B] px-2.5 py-1 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                  <button
                    type="button"
                    data-testid="dealcard-delivery-log-submit-btn"
                    disabled={isLoggingDelivery}
                    onClick={async () => {
                      setIsLoggingDelivery(true);
                      try {
                        await onLogDelivery(deliveryNoteInput.trim() || undefined);
                        setDeliveryNoteInput("");
                        setShowDeliveryForm(false);
                      } finally {
                        setIsLoggingDelivery(false);
                      }
                    }}
                    className="min-h-[44px] px-3 py-1 rounded-[8px] bg-[#1E293B] hover:bg-[#1D1D1F] text-white text-sm font-bold cursor-pointer"
                  >
                    기록 저장
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
