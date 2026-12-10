"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Card4ConfirmCard } from "@/components/broker/deal-card/Card4ConfirmCard";
import { PairedMemoTopCard } from "@/components/broker/deal-card/PairedMemoTopCard";
import type { PreviewLifecycleState } from "@/components/workspace/preview-sync/useEditorPreviewSync";
import type { Card4Data, DealCardGenerationSource } from "@/lib/deal-card/card4-schema";
import {
  reconcileCard4WithLinkedIm,
  type LinkedImSpecSummary,
  type UnconvertedMemoItem,
} from "@/lib/deal-card/memo-pairing";
import { TERMS } from "@/lib/ux/lexicon";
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
  activeGenerationSource: DealCardGenerationSource;
  memoTextareaRef: React.RefObject<HTMLTextAreaElement | null>;
  editorTargetId: string;
  effectiveCard4: Card4Data;
  publishedHeadline?: string | null;
  previewLifecycle?: PreviewLifecycleState;
  liveUrl?: string | null;
  publishError?: { message: string; code?: string } | null;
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
  activeGenerationSource,
  memoTextareaRef,
  editorTargetId,
  effectiveCard4,
  publishedHeadline,
  previewLifecycle,
  liveUrl,
  publishError,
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
  linkedImSummary = null,
  justRefilledTick = 0,
}: DealCardEditorColumnProps) {
  const [showRefilledHighlight, setShowRefilledHighlight] = useState(false);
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

  const showInlineStatusStrip = Boolean(
    activeItem?.status === "sent" || previewLifecycle === "published_dirty" || publishError
  );

  return (
    <div className="space-y-4">
      {showInlineStatusStrip && (
        <div
          data-testid="dealcard-inline-status-strip"
          className="xl:hidden space-y-2.5"
        >
          {(activeItem?.status === "sent" || previewLifecycle === "published_dirty") && (
            <div
              className={`rounded-2xl border p-3.5 space-y-2.5 ${
                previewLifecycle === "published_dirty"
                  ? "border-amber-300 bg-amber-50 text-amber-950"
                  : "border-emerald-200 bg-emerald-50/80 text-emerald-950"
              }`}
            >
              {previewLifecycle === "published_dirty" ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-bold leading-snug">
                      보낸 딜카드에 아직 반영되지 않은 수정 내용이 있습니다.
                    </p>
                    {onResyncPublished && (
                      <button
                        type="button"
                        data-testid="dealcard-inline-resync-btn"
                        onClick={onResyncPublished}
                        className="min-h-[44px] rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-extrabold text-white transition hover:bg-slate-800 cursor-pointer shrink-0"
                      >
                        수정한 내용 고객 화면에 반영하기
                      </button>
                    )}
                  </div>
                  {(publishedHeadline?.trim() || effectiveCard4.headline?.trim()) && (
                    <div
                      data-testid="dealcard-inline-title-diff"
                      className="rounded-xl border border-amber-300/90 bg-white/90 px-3 py-2 text-sm leading-snug text-slate-900 space-y-0.5"
                    >
                      {publishedHeadline?.trim() && (
                        <p className="break-keep">
                          <span className="font-bold text-emerald-800">현재 손님 화면 제목:</span>{" "}
                          <span className="font-extrabold">「{publishedHeadline.trim()}」</span>
                        </p>
                      )}
                      {effectiveCard4.headline?.trim() &&
                        effectiveCard4.headline.trim() !== publishedHeadline?.trim() && (
                          <p className="break-keep">
                            <span className="font-bold text-amber-900">내 초안 제목:</span>{" "}
                            <span className="font-extrabold">「{effectiveCard4.headline.trim()}」</span>
                          </p>
                        )}
                    </div>
                  )}
                </div>
              ) : (
                <p
                  data-testid="dealcard-inline-published-clean-label"
                  className="text-sm font-bold"
                >
                  {TERMS.statusReflectedOnCustomer} · 고객에게 보낸 공개 링크가 활성화되어 있습니다.
                </p>
              )}

              {liveUrl && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-sm font-semibold text-slate-800">
                    {liveUrl}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={liveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="dealcard-inline-live-link"
                      className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-900 hover:bg-slate-100 whitespace-nowrap"
                    >
                      열기 ↗
                    </a>
                    {onCopyLiveUrl && (
                      <button
                        type="button"
                        data-testid="dealcard-inline-copy-btn"
                        onClick={() => onCopyLiveUrl(liveUrl)}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-900 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                      >
                        복사
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {publishError && (
            <div
              role="alert"
              data-testid="dealcard-inline-publish-error"
              className="rounded-2xl border border-red-300 bg-red-50 p-3.5 text-red-900 space-y-2"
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
          className="px-3.5 py-2.5 rounded-2xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2.5"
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
        generationSource={activeGenerationSource}
        textareaRef={memoTextareaRef}
      />

      <div
        data-testid="dealcard-card4-stage"
        data-collapsed={isAwaitingMemoGeneration ? "true" : "false"}
        aria-hidden={isAwaitingMemoGeneration ? "true" : undefined}
        className={
          isAwaitingMemoGeneration
            ? "hidden"
            : `space-y-4 rounded-2xl transition-all duration-300 ${
                showRefilledHighlight
                  ? "ring-2 ring-[#059669]/60 bg-white p-2 -m-2"
                  : ""
              }`
        }
      >
        {showRefilledHighlight && !isAwaitingMemoGeneration && (
          <div
            data-testid="dealcard-refilled-pill"
            role="status"
            className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-300 text-[#1D1D1F] text-sm font-bold leading-snug"
          >
            비공개 정보를 가린 딜카드가 채워졌습니다
          </div>
        )}
        {!isAwaitingMemoGeneration && activeItem && imReconciliation.hasMismatch && (
          <div
            role="status"
            data-testid="dealcard-im-spec-mismatch-banner"
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-950"
          >
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-sm font-bold leading-snug break-keep">
                연결된 IM 제원({imReconciliation.summaryLabel})과 딜카드 표기가 다릅니다.
              </p>
              <p className="text-xs font-medium text-amber-900 break-keep">
                {imReconciliation.reasons.join(" · ")}
              </p>
            </div>
            <button
              type="button"
              data-testid="dealcard-sync-from-im-btn"
              onClick={() => onCardChange(editorTargetId, imReconciliation.reconciledCard4)}
              className="min-h-[44px] shrink-0 rounded-lg bg-[#0F172A] px-3.5 py-2 text-sm font-bold text-white transition hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              IM 제원으로 맞추기
            </button>
          </div>
        )}
        <Card4ConfirmCard
          key={editorTargetId || "memo-only"}
          card4={effectiveCard4}
          memoText={activeMemoText}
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
        />

        {!isAwaitingMemoGeneration && activeItem && (() => {
          const targetImBuildingId = liveCanonicalId || activeItem.id;
          return (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5">
              <span className="text-sm font-medium text-[#475569]">
                딜카드 확인이 끝나면 상세 제안서(IM)로 바로 이어갈 수 있습니다.
              </span>
              <a
                href={`/broker/w/im?buildingId=${encodeURIComponent(targetImBuildingId)}`}
                data-testid="dealcard-open-im-link"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                    return;
                  }
                  e.preventDefault();
                  onOpenImForBuilding(targetImBuildingId);
                }}
                className="min-h-[44px] px-3 py-1.5 rounded-md bg-white hover:bg-slate-100 text-[#0F172A] border border-[#CBD5E1] text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
              >
                <span>
                  {linkedImSummary ? "연결된 제안서(IM) 열기" : "이 매물로 제안서(IM) 만들기"}
                </span>
                <ArrowRight className="h-4 w-4 text-[#475569]" aria-hidden="true" />
              </a>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
