"use client";

import React from "react";
import type { PreviewLifecycleState } from "./useEditorPreviewSync";

export interface PreviewCausalityBarProps {
  lifecycle: PreviewLifecycleState;
  /** Action triggered when user clicks [첫 항목 입력하기] in pre_generation state */
  onStartInput?: () => void;
  startButtonLabel?: string;
  /** Action triggered when user clicks [변경사항 바로 반영하기] in published_dirty state */
  onResyncPublished?: () => void;
  resyncButtonLabel?: string;
  isSyncing?: boolean;
  /** Optional public URL shown in published_clean state */
  liveUrl?: string | null;
  liveUrlLabel?: string;
  liveLinkTestId?: string;
  /** Optional auxiliary action (e.g. 전체화면 링크) shown inline on the right */
  auxActionSlot?: React.ReactNode;
  /** Suppresses the standalone white status box in live_draft state to eliminate duplicate "미리보기" chrome */
  compactLiveDraft?: boolean;
  /** Currently published customer-facing title in published_dirty state */
  publishedTitle?: string | null;
  /** Pending unpublished draft title in published_dirty state */
  draftTitle?: string | null;
  /** Structured per-field differences between live published snapshot and current draft (UX-04) */
  fieldDiffs?: ReadonlyArray<{ label: string; liveValue: string; draftValue: string }>;
  /** Optional explicit boundary note distinguishing live web link update from pasted text */
  channelScopeNote?: string;
  /** Optional extra comparison controls tucked inside the collapsible bottom drawer */
  extraControlsSlot?: React.ReactNode;
}

export function PreviewCausalityBar({
  lifecycle,
  onStartInput,
  startButtonLabel = "첫 항목 입력하기",
  onResyncPublished,
  resyncButtonLabel = "변경사항 바로 반영하기",
  isSyncing = false,
  liveUrl,
  liveUrlLabel = "고객 화면 열기 ↗",
  liveLinkTestId,
  auxActionSlot,
  compactLiveDraft = false,
  publishedTitle,
  draftTitle,
  fieldDiffs,
  channelScopeNote,
  extraControlsSlot,
}: PreviewCausalityBarProps) {
  if (lifecycle === "pre_generation") {
    return (
      <div
        data-testid="preview-causality-bar"
        data-lifecycle="pre_generation"
        role="status"
        aria-live="polite"
        className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 flex flex-col items-stretch gap-2"
      >
        <div className="flex items-center justify-between gap-2 min-h-[36px]">
          <span className="inline-flex items-center gap-2 text-sm font-bold text-[#1D1D1F] min-w-0">
            <span
              aria-hidden="true"
              className="inline-block w-2 h-2 rounded-full border-2 border-slate-400 bg-transparent shrink-0"
            />
            <span className="break-keep">미리보기 생성 전</span>
          </span>
          {auxActionSlot && <div className="shrink-0">{auxActionSlot}</div>}
        </div>
        {onStartInput && (
          <button
            type="button"
            data-testid="preview-causality-start-btn"
            onClick={onStartInput}
            className="w-full min-h-[44px] px-3.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-bold transition cursor-pointer"
          >
            {startButtonLabel}
          </button>
        )}
      </div>
    );
  }

  if (lifecycle === "published_dirty") {
    const cleanPublishedTitle = publishedTitle?.trim() || "";
    const cleanDraftTitle = draftTitle?.trim() || "";
    const normalizedFieldDiffs = (fieldDiffs ?? []).filter(
      (d) => d.liveValue.trim() !== d.draftValue.trim(),
    );
    const showTitleComparison = Boolean(
      cleanPublishedTitle || cleanDraftTitle || normalizedFieldDiffs.length > 0,
    );
    return (
      <div
        data-testid="preview-causality-bar"
        data-lifecycle="published_dirty"
        role="status"
        aria-live="polite"
        className="rounded-xl border border-amber-300 bg-amber-50/95 px-3 py-2 flex flex-col items-stretch gap-1.5 shadow-2xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-amber-950 break-keep min-w-0">
            <span
              aria-hidden="true"
              className="inline-block w-2 h-2 rounded-full bg-[#D97706] shrink-0"
            />
            <span>고친 내용이 아직 고객 화면에는 반영 전입니다</span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {auxActionSlot && <div className="shrink-0">{auxActionSlot}</div>}
            {onResyncPublished && (
              <button
                type="button"
                data-testid="preview-causality-resync-btn"
                data-solid-button="true"
                onClick={onResyncPublished}
                disabled={isSyncing}
                className="min-h-[44px] px-3.5 py-1.5 rounded-lg bg-[#B45309] hover:bg-[#92400E] disabled:opacity-60 text-white text-sm font-extrabold whitespace-nowrap transition cursor-pointer"
              >
                {isSyncing ? "반영 중…" : resyncButtonLabel}
              </button>
            )}
          </div>
        </div>

        {(showTitleComparison || Boolean(extraControlsSlot) || Boolean(channelScopeNote)) && (
          <details data-testid="preview-causality-details" className="group">
            <summary className="inline-flex min-h-[44px] items-center gap-1 text-sm font-bold text-amber-900 hover:underline cursor-pointer list-none select-none">
              <span>변경 항목 · 화면 비교 보기 ▾</span>
            </summary>
            <div className="pt-1.5 space-y-2">
              {extraControlsSlot}
              {showTitleComparison && (
                <div
                  data-testid="preview-causality-title-diff"
                  className="rounded-lg border border-amber-300/90 bg-white/95 px-2.5 py-1.5 text-sm leading-snug text-slate-900 space-y-0.5"
                >
                  {cleanPublishedTitle && (
                    <p className="break-keep">
                      <span className="font-bold text-emerald-800">지금 고객에게 보이는 제목:</span>{" "}
                      <span className="font-extrabold">「{cleanPublishedTitle}」</span>
                    </p>
                  )}
                  {cleanDraftTitle && cleanDraftTitle !== cleanPublishedTitle && (
                    <p className="break-keep">
                      <span className="font-bold text-amber-900">반영 후 바뀔 초안 제목:</span>{" "}
                      <span className="font-extrabold">「{cleanDraftTitle}」</span>
                    </p>
                  )}
                  {normalizedFieldDiffs.map((diff) => (
                    <p key={diff.label} data-testid="preview-causality-field-diff" className="break-keep">
                      <span className="font-bold text-slate-800">{diff.label}:</span>{" "}
                      <span className="text-emerald-800 font-semibold">
                        고객 화면 {diff.liveValue || "(비어 있음)"}
                      </span>{" "}
                      <span aria-hidden="true">→</span>{" "}
                      <span className="text-amber-900 font-extrabold">
                        수정 초안 {diff.draftValue || "(비어 있음)"}
                      </span>
                    </p>
                  ))}
                </div>
              )}
              <p className="text-sm text-amber-900 break-keep">
                {channelScopeNote ||
                  "반영 버튼을 누르면 고객 링크 화면에 적용됩니다 (이미 카톡에 붙여 넣은 문구는 자동 변경되지 않습니다)"}
              </p>
            </div>
          </details>
        )}
      </div>
    );
  }

  if (lifecycle === "published_clean") {
    return (
      <div
        data-testid="preview-causality-bar"
        data-lifecycle="published_clean"
        role="status"
        aria-live="polite"
        className="rounded-lg border border-slate-200/90 bg-white/90 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 min-h-[44px]"
      >
        <span className="inline-flex items-center gap-2 text-sm font-bold text-[#334155] min-w-0">
          <span
            aria-hidden="true"
            className="inline-block w-2 h-2 rounded-full bg-[#059669] shrink-0"
          />
          <span className="break-keep">고객 화면과 일치</span>
        </span>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {auxActionSlot && <div className="shrink-0">{auxActionSlot}</div>}
          {liveUrl && (
            <a
              href={liveUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid={liveLinkTestId || "preview-causality-live-link"}
              className="min-h-[44px] inline-flex items-center justify-center px-2.5 rounded-md text-[#1D4ED8] hover:underline text-sm font-bold whitespace-nowrap transition"
            >
              {liveUrlLabel}
            </a>
          )}
        </div>
      </div>
    );
  }

  if (compactLiveDraft) {
    if (!auxActionSlot) {
      return (
        <div
          data-testid="preview-causality-bar"
          data-lifecycle="live_draft"
          role="status"
          aria-live="polite"
          className="sr-only"
        >
          실시간 미리보기
        </div>
      );
    }
    return (
      <div
        data-testid="preview-causality-bar"
        data-lifecycle="live_draft"
        role="status"
        aria-live="polite"
        className="flex items-center justify-end gap-2"
      >
        <span className="sr-only">실시간 미리보기</span>
        <div className="shrink-0">{auxActionSlot}</div>
      </div>
    );
  }

  return (
    <div
      data-testid="preview-causality-bar"
      data-lifecycle="live_draft"
      role="status"
      aria-live="polite"
      className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 flex items-center justify-between gap-2 min-h-[44px]"
    >
      <span className="inline-flex items-center gap-2 text-sm font-bold text-[#1D1D1F] min-w-0">
        <span
          aria-hidden="true"
          className="inline-block w-2 h-2 rounded-full bg-[#1D4ED8] shrink-0"
        />
        <span className="break-keep">실시간 미리보기</span>
      </span>
      {auxActionSlot && <div className="shrink-0">{auxActionSlot}</div>}
    </div>
  );
}
