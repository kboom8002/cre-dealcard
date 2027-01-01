"use client";

import React from "react";
import type { PreviewLifecycleState } from "@/components/workspace/preview-sync";
import {
  EDITORIAL_EDITION_IDS,
  EDITORIAL_EDITION_SPECS,
  type EditorialEditionId,
} from "@/domain/building/mobile-im/pptx/pptx-theme";

import type { ImDisclosurePolicy } from "@/domain/building/mobile-im/disclosure-policy";
import type { ImEditorTabKey } from "./im-workspace-types";

export interface ImBottomActionBarProps {
  activeEditorTab?: ImEditorTabKey;
  previewTab?: "mobile" | "pptx";
  isGenerating: boolean;
  isProvisioningSheet: boolean;
  isDownloadingPptx: boolean;
  isDownloadingPdf?: boolean;
  isShareLinkCopied?: boolean;
  isBlocked?: boolean;
  previewLifecycle: PreviewLifecycleState;
  generateButtonLabel: string;
  fieldDiffs?: ReadonlyArray<{ label: string; liveValue: string; draftValue: string }>;
  disclosurePolicy?: ImDisclosurePolicy;
  selectedEdition?: EditorialEditionId;
  onChangeEdition?: (edition: EditorialEditionId) => void;
  onQuickGenerate: () => void;
  onCopyShareLink?: () => void;
  onDownloadPptx: (e: React.MouseEvent<HTMLElement>) => void;
  onDownloadPdf?: (e: React.MouseEvent<HTMLElement>) => void;
  onOpenStudio: (e: React.MouseEvent<HTMLElement>) => void;
}

/**
 * 390px Mobile Slimmed Bottom Footer + Desktop Column 3 Action Bar:
 * - 1 primary full-width CTA (`min-h-[48px]`)
 * - Post-publish 1-click `[🔗 IM 링크 복사]` bar (`min-h-[44px]`)
 * - Compact 3-column secondary actions row (`min-h-[44px]`)
 * - Safe-area bottom padding (`pb-[max(0.5rem,env(safe-area-inset-bottom))] md:pb-0`)
 *   so mobile viewports never lose 35% of screen height to 3 stacked full-width buttons.
 */
export function ImBottomActionBar({
  activeEditorTab,
  previewTab,
  isGenerating,
  isProvisioningSheet,
  isDownloadingPptx,
  isDownloadingPdf = false,
  isShareLinkCopied = false,
  isBlocked = false,
  previewLifecycle,
  generateButtonLabel,
  fieldDiffs = [],
  disclosurePolicy,
  selectedEdition = "institutional_standard",
  onChangeEdition,
  onQuickGenerate,
  onCopyShareLink,
  onDownloadPptx,
  onDownloadPdf,
  onOpenStudio,
}: ImBottomActionBarProps) {
  const showPostGenerateCopyBtn =
    Boolean(onCopyShareLink) &&
    (previewLifecycle === "published_clean" || previewLifecycle === "published_dirty");
  const showMobileExportDisclosure =
    activeEditorTab === "media_publish" || previewTab === "pptx";
  const normalizedTabKey = activeEditorTab ?? "__default__";
  const [exportOpenForTab, setExportOpenForTab] = React.useState<string | null>(null);
  const exportOpen = exportOpenForTab === normalizedTabKey;
  const setExportOpen = (next: boolean) => {
    setExportOpenForTab(next ? normalizedTabKey : null);
  };

  if (isBlocked) {
    return null;
  }

  const visibleDiffs = fieldDiffs.filter(
    (d) => (d.liveValue || "").trim() !== (d.draftValue || "").trim(),
  );
  const firstDiffSummary =
    visibleDiffs.length > 0
      ? `${visibleDiffs[0].label} ${visibleDiffs[0].liveValue || "—"} → ${visibleDiffs[0].draftValue || "—"}${
          visibleDiffs.length > 1 ? ` 외 ${visibleDiffs.length - 1}건` : ""
        }`
      : "";

  return (
    <div
      data-testid="im-bottom-action-bar"
      className="w-full space-y-1.5 md:space-y-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:pb-0"
    >
      {previewLifecycle === "published_dirty" && !isGenerating && (
        <p
          data-testid="im-dirty-diff-summary"
          className="rounded-lg border border-amber-400 bg-amber-50 px-2.5 py-1.5 text-sm font-extrabold text-[#78350F] leading-snug break-keep tabular-nums"
        >
          {firstDiffSummary
            ? `공개 링크 즉시 갱신 · ${firstDiffSummary}`
            : "공개 링크 즉시 갱신 · 전달된 고객 화면에 반영됩니다"}
        </p>
      )}
      <div
        className={
          showPostGenerateCopyBtn && !(previewLifecycle === "published_clean" && !isGenerating)
            ? "grid grid-cols-2 xl:grid-cols-1 gap-1.5 md:gap-2"
            : ""
        }
      >
        <button
          type="button"
          data-testid="im-quick-generate-btn"
          disabled={isGenerating}
          aria-busy={isGenerating}
          title={
            previewLifecycle === "published_clean" && !isGenerating
              ? "고객 화면 최신 상태 · 다시 올리기"
              : generateButtonLabel
          }
          onClick={onQuickGenerate}
          className={
            previewLifecycle === "published_clean" && !isGenerating && showPostGenerateCopyBtn
              ? "sr-only"
              : "w-full min-h-[56px] px-3 md:px-4 py-2 rounded-lg font-bold text-sm sm:text-base leading-snug break-keep text-center transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 text-white bg-[#1D4ED8] hover:bg-[#1E40AF]"
          }
        >
          <span>{generateButtonLabel}</span>
        </button>

        {!showPostGenerateCopyBtn && !isGenerating && (
          <p
            data-testid="im-save-visibility-caption"
            className="text-sm font-medium text-[#475569] leading-snug break-keep text-center"
          >
            승인·전달한 고객 열람 · 언제든 잠금 가능
          </p>
        )}

        {showPostGenerateCopyBtn && (
          <div className="space-y-1">
            {previewLifecycle === "published_clean" && !isGenerating && (
              <p
                data-testid="im-approved-link-scope-caption"
                className="text-center text-sm font-semibold text-[#475569] break-keep"
              >
                {disclosurePolicy
                  ? disclosurePolicy.hideAddressDetail
                    ? "승인 고객 전용 · 동 단위 비공개 링크"
                    : "승인 고객 전용 · 주소·임대 상세 공개 링크"
                  : "공개 설정 기준 · 승인 고객 열람 링크"}
              </p>
            )}
            <button
              type="button"
              data-testid="im-copy-share-link-btn"
              disabled={isProvisioningSheet || isGenerating}
              onClick={onCopyShareLink}
              title={
                previewLifecycle === "published_dirty" && !isGenerating
                  ? "수정 내용을 고객 화면에 반영하려면 먼저 위 [다시 올리기]를 눌러 주세요"
                  : undefined
              }
              className={`w-full min-h-[56px] px-3 py-2 rounded-lg font-bold text-sm leading-tight break-keep text-center transition-colors flex items-center justify-center gap-1.5 cursor-pointer border ${
                isShareLinkCopied
                  ? "bg-[#047857] text-white border-[#047857]"
                  : previewLifecycle === "published_clean" && !isGenerating
                    ? "bg-[#1D4ED8] hover:bg-[#1E40AF] text-white border-[#1D4ED8]"
                    : "bg-white text-[#1D1D1F] border-[#64748B] hover:bg-[#F8FAFC]"
              }`}
            >
              <span>
                {isShareLinkCopied
                  ? previewLifecycle === "published_dirty"
                    ? "이전 링크 복사됨"
                    : "링크 복사됨"
                  : previewLifecycle === "published_dirty"
                    ? "이전 공개본 링크 복사"
                    : "승인 고객용 링크 복사"}
              </span>
            </button>
          </div>
        )}
      </div>

      <details
        data-testid="im-export-disclosure"
        open={exportOpen}
        onToggle={(e) => setExportOpen(e.currentTarget.open)}
        className={`${
          showMobileExportDisclosure ? "block" : "hidden xl:block"
        } rounded-md border border-[#E2E8F0] bg-[#F8FAFC]`}
      >
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between px-3 py-1 text-sm font-bold text-[#334155] select-none hover:bg-slate-100/80">
          <span>PPTX · PDF 발표자료 받기</span>
          <span aria-hidden="true">{exportOpen ? "▴" : "▾"}</span>
        </summary>
        <div className="space-y-1.5 px-2 pb-2 pt-1">
          {onChangeEdition && (
            <div
              data-testid="im-edition-selector-row"
              className={`${
                showMobileExportDisclosure || exportOpen ? "flex" : "hidden xl:flex"
              } flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2 px-2 py-1.5 rounded-md bg-white border border-[#E2E8F0]`}
            >
              <label
                htmlFor="im-pptx-edition-select"
                className="text-sm font-bold text-[#334155] whitespace-nowrap shrink-0"
              >
                발표자료 디자인
              </label>
              <select
                id="im-pptx-edition-select"
                data-testid="im-pptx-edition-select"
                value={selectedEdition}
                onChange={(e) => onChangeEdition(e.target.value as EditorialEditionId)}
                className="min-h-[44px] w-full sm:flex-1 sm:max-w-[230px] min-w-0 px-2 py-1 rounded-md border border-[#64748B] bg-white text-base sm:text-sm font-bold text-[#0F172A] cursor-pointer"
              >
                {EDITORIAL_EDITION_IDS.map((edId) => (
                  <option key={edId} value={edId}>
                    {EDITORIAL_EDITION_SPECS[edId].label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div
            data-testid="im-secondary-actions-row"
            className={`${
              showMobileExportDisclosure || exportOpen ? "grid" : "hidden xl:grid"
            } grid-cols-2 gap-1.5`}
          >
            <button
              type="button"
              data-testid="im-download-pptx-btn"
              disabled={isProvisioningSheet || isDownloadingPptx || isDownloadingPdf}
              aria-busy={isDownloadingPptx}
              aria-disabled={
                isProvisioningSheet ||
                isDownloadingPptx ||
                isDownloadingPdf ||
                previewLifecycle === "pre_generation"
              }
              onClick={onDownloadPptx}
              className={`min-h-[48px] px-2 py-1.5 bg-white text-[#334155] hover:text-[#1D1D1F] border border-[#64748B] rounded-lg font-semibold text-sm leading-tight break-keep text-center hover:bg-[#F8FAFC] disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                previewLifecycle === "pre_generation" ? "opacity-50" : ""
              }`}
            >
              <span>
                {isDownloadingPptx ? "PPTX 중…" : "PPTX 받기"}
              </span>
            </button>

            <button
              type="button"
              data-testid="im-download-pdf-btn"
              disabled={isProvisioningSheet || isDownloadingPdf || isDownloadingPptx || !onDownloadPdf}
              aria-busy={isDownloadingPdf}
              aria-disabled={
                isProvisioningSheet ||
                isDownloadingPdf ||
                previewLifecycle === "pre_generation" ||
                !onDownloadPdf
              }
              onClick={onDownloadPdf}
              className={`min-h-[48px] px-2 py-1.5 bg-white text-[#334155] hover:text-[#1D1D1F] border border-[#64748B] rounded-lg font-semibold text-sm leading-tight break-keep text-center hover:bg-[#F8FAFC] disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                previewLifecycle === "pre_generation" ? "opacity-50" : ""
              }`}
            >
              <span>
                {isDownloadingPdf ? "PDF 중…" : "PDF 저장"}
              </span>
            </button>
          </div>

          <button
            type="button"
            data-testid="im-open-studio-btn"
            disabled={isProvisioningSheet}
            aria-busy={isProvisioningSheet}
            onClick={onOpenStudio}
            className="hidden md:flex w-full min-h-[44px] px-3 py-1.5 bg-white text-[#475569] hover:text-[#1D1D1F] border border-[#64748B] rounded-[8px] font-semibold text-sm leading-tight break-keep text-center hover:bg-[#F1F5F9] disabled:opacity-50 disabled:cursor-not-allowed transition-colors items-center justify-center gap-1 cursor-pointer"
          >
            <span>
              {isProvisioningSheet ? "준비 중…" : "발표자료 디자인 세부 편집"}
            </span>
          </button>
        </div>
      </details>
    </div>
  );
}
