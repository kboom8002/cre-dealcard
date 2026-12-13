"use client";

import React, { useEffect, useRef, useState } from "react";
import { RotateCw, Sparkles } from "lucide-react";
import type { DealCardGenerationSource } from "@/lib/deal-card/card4-schema";
import { stripInternalQaMemoTag } from "@/lib/deal-card/memo-pairing";
import { TERMS } from "@/lib/ux/lexicon";
import {
  EditorSectionCard,
  FieldGroupWell,
  GenerativeActionButton,
} from "@/components/workspace/EditorPrimitives";
import { WORKBENCH_V4 } from "@/components/workspace/tokens";

export interface SelectiveMemoApplyPrompt {
  priceBandDiff?: { current: string; parsed: string };
  areaDiff?: { current: string; parsed: string };
  onApplyFields: (opts: { applyPrice?: boolean; applyArea?: boolean }) => void;
  onDismiss: () => void;
}

export interface PairedMemoTopCardProps {
  mode: "capture" | "paired";
  memoText: string;
  onMemoTextChange: (nextText: string) => void;
  onGenerateFromMemo: () => void;
  onSaveMemoOnly?: () => void;
  onSkipMemoManual?: () => void;
  onFillSample?: () => void;
  showSampleFill?: boolean;
  hasSavedMemos?: boolean;
  onOpenMemoImportModal: () => void;
  isGenerating: boolean;
  memoSaveStatus?: "idle" | "saving" | "saved";
  generationSource?: DealCardGenerationSource;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  selectiveApplyPrompt?: SelectiveMemoApplyPrompt | null;
}

export function PairedMemoTopCard({
  mode,
  memoText,
  onMemoTextChange,
  onGenerateFromMemo,
  onSaveMemoOnly,
  onSkipMemoManual,
  onFillSample,
  showSampleFill = false,
  hasSavedMemos = true,
  onOpenMemoImportModal,
  isGenerating,
  memoSaveStatus = "idle",
  generationSource = "ai_memo",
  textareaRef,
  selectiveApplyPrompt = null,
}: PairedMemoTopCardProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const prevModeRef = useRef(mode);
  useEffect(() => {
    if (prevModeRef.current === "capture" && mode === "paired" && memoText.trim().length > 0) {
      setIsCollapsed(true);
    }
    prevModeRef.current = mode;
  }, [mode, memoText]);

  const hasMemo = memoText.trim().length > 0;
  const isCaptureMode = mode === "capture";

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      if (hasMemo && !isGenerating) {
        onGenerateFromMemo();
      }
    }
  };

  return (
    <EditorSectionCard
      data-testid="paired-memo-top-card"
      memoMode={isCaptureMode ? "capture" : "paired"}
      ariaLabel="원본 매물 메모 및 딜카드 생성"
      title={isCaptureMode ? "매물 메모로 30초 만에 만들기" : "원본 매물 메모"}
      meta={
        <>
          {!isCaptureMode && generationSource === "manual" && (
            <span data-testid="paired-memo-origin-badge" className="sr-only">
              직접 작성
            </span>
          )}
          <span
            data-testid={!isCaptureMode ? "paired-memo-save-status" : undefined}
            className="text-sm font-medium text-[#64748B]"
          >
            {isCaptureMode
              ? "· 나만 보는 비공개"
              : memoSaveStatus === "saving"
              ? "· 메모 저장 중…"
              : `· ${TERMS.privateMemoMeta}`}
          </span>
        </>
      }
      headerAction={
        <>
          {!isCaptureMode && showSampleFill && onFillSample && (
            <span data-testid="dealcard-editor-toolbar" className="contents">
              <button
                type="button"
                data-testid="dealcard-fill-sample-btn"
                onClick={onFillSample}
                className={WORKBENCH_V4.tier3Utility}
              >
                {TERMS.sampleFill}
              </button>
            </span>
          )}

          {((isCaptureMode && hasSavedMemos) || (!isCaptureMode && !isCollapsed)) && (
            <button
              type="button"
              data-testid="dealcard-open-memo-import-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onOpenMemoImportModal}
              className={WORKBENCH_V4.tier3Utility}
            >
              저장 메모 불러오기
            </button>
          )}

          {!isCaptureMode && (
            <button
              type="button"
              data-testid="dealcard-memo-collapse-btn"
              onClick={() => setIsCollapsed((prev) => !prev)}
              aria-expanded={!isCollapsed}
              className={WORKBENCH_V4.tier3Utility}
            >
              {isCollapsed ? "펼쳐서 수정 ▾" : "접기 ▴"}
            </button>
          )}
        </>
      }
      bodyClassName={isCaptureMode ? "p-4 space-y-3" : "p-3.5 space-y-2.5"}
    >
      {/* Collapsed 1-line summary */}
      {!isCaptureMode && isCollapsed ? (
        <div
          data-testid="paired-memo-collapsed-summary"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-0.5"
        >
          <p className="min-h-[44px] w-full sm:flex-1 min-w-0 items-center flex text-left text-sm font-medium text-[#334155] truncate">
            {hasMemo
              ? stripInternalQaMemoTag(memoText).replace(/\s+/g, " ").trim()
              : "번지·소유주·특약 메모를 남겨두세요."}
          </p>
          <div className="flex flex-col items-start sm:items-end gap-0.5 shrink-0">
            <GenerativeActionButton
              testId="dealcard-reparse-memo-btn"
              variant="secondary"
              disabled={!hasMemo}
              busy={isGenerating}
              busyLabel="다시 채우는 중…"
              title="현재 제원·장점을 메모 기준으로 다시 채웁니다 (실행 취소 가능)"
              icon={<RotateCw className="h-4 w-4" aria-hidden="true" />}
              onClick={onGenerateFromMemo}
            >
              메모로 다시 채우기
            </GenerativeActionButton>
            {hasMemo && (
              <span className="text-sm font-medium text-[#334155]">
                ⚠ 누르면 지금 쓴 제목·장점이 바뀌어요 · 되돌리기 가능
              </span>
            )}
          </div>
        </div>
      ) : (
        <FieldGroupWell>
          <label htmlFor="dealcard-top-memo-input" className="sr-only">
            원본 매물 메모 입력
          </label>
          <textarea
            ref={textareaRef}
            id="dealcard-top-memo-input"
            data-testid="dealcard-top-memo-textarea"
            data-v4-input="true"
            value={memoText}
            onChange={(e) => onMemoTextChange(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={isCaptureMode ? 5 : 2}
            placeholder="예: 서교동 395-12 코너 근생, 연면적 280평, 매매가 85억, 전층 만실"
            className={`${WORKBENCH_V4.textareaWell} ${
              isCaptureMode ? "min-h-[128px]" : "min-h-[60px]"
            }`}
          />
          <p className="text-sm font-medium text-[#515154]">
            🔒 번지·소유주 연락처·임차인 상호·비공개 메모는 고객에게 자동으로 가려져요
          </p>

          {isCaptureMode ? (
            <div className="pt-1 space-y-2">
              <div>
                <GenerativeActionButton
                  size="lg"
                  testId="dealcard-generate-from-memo-btn"
                  disabled={!hasMemo}
                  busy={isGenerating}
                  busyLabel="메모로 딜카드 만드는 중…"
                  icon={<Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  onClick={onGenerateFromMemo}
                >
                  메모로 딜카드 초안 만들기
                </GenerativeActionButton>
              </div>

              {(onSaveMemoOnly || onFillSample || onSkipMemoManual) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  {onSaveMemoOnly && (
                    <button
                      type="button"
                      data-testid="dealcard-save-memo-only-btn"
                      disabled={!hasMemo || isGenerating}
                      onClick={onSaveMemoOnly}
                      className="min-h-[44px] px-2 py-1 rounded text-[#475569] hover:text-[#0F172A] hover:bg-slate-100 font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                    >
                      카드는 나중에, 메모만 보관
                    </button>
                  )}
                  {onFillSample && (
                    <button
                      type="button"
                      data-testid="dealcard-fill-sample-btn"
                      onClick={onFillSample}
                      className="min-h-[44px] px-2 py-1 rounded text-[#1D4ED8] hover:bg-blue-50 font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {TERMS.sampleFill}
                    </button>
                  )}
                  {onSkipMemoManual && (
                    <button
                      type="button"
                      data-testid="dealcard-skip-memo-manual-btn"
                      onClick={onSkipMemoManual}
                      className="min-h-[44px] px-2 py-1 rounded text-[#475569] hover:text-[#0F172A] hover:bg-slate-100 font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      메모 없이 직접 입력
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
              {!hasMemo ? (
                <span className="text-sm font-medium text-[#515154]">
                  메모를 적으면 4칸 제원과 장점을 다시 채울 수 있습니다
                </span>
              ) : (
                <span className="text-sm font-medium text-[#64748B]">
                  다시 채워도 바로 실행 취소할 수 있어요
                </span>
              )}
              <GenerativeActionButton
                testId="dealcard-reparse-memo-btn"
                variant="secondary"
                disabled={!hasMemo}
                busy={isGenerating}
                busyLabel="다시 채우는 중…"
                title="현재 제원·장점을 메모 기준으로 다시 채웁니다 (실행 취소 가능)"
                icon={<RotateCw className="h-4 w-4" aria-hidden="true" />}
                onClick={onGenerateFromMemo}
              >
                메모로 다시 채우기
              </GenerativeActionButton>
            </div>
          )}
          {!isCaptureMode && selectiveApplyPrompt && (
            <div
              data-testid="dealcard-memo-selective-apply"
              role="status"
              className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-sm text-amber-950"
            >
              <p className="font-bold break-keep">
                기존에 직접 입력한 가격·면적은 그대로 두었습니다. 메모에서 읽은 새 값으로 바꿀까요?
              </p>
              <div className="flex flex-wrap gap-2">
                {selectiveApplyPrompt.priceBandDiff && (
                  <button
                    type="button"
                    data-testid="dealcard-memo-apply-price-btn"
                    onClick={() => selectiveApplyPrompt.onApplyFields({ applyPrice: true })}
                    className="min-h-[44px] px-3 py-1.5 rounded-md border border-amber-400 bg-white hover:bg-amber-100 font-bold cursor-pointer"
                  >
                    가격 적용 ({selectiveApplyPrompt.priceBandDiff.parsed})
                  </button>
                )}
                {selectiveApplyPrompt.areaDiff && (
                  <button
                    type="button"
                    data-testid="dealcard-memo-apply-area-btn"
                    onClick={() => selectiveApplyPrompt.onApplyFields({ applyArea: true })}
                    className="min-h-[44px] px-3 py-1.5 rounded-md border border-amber-400 bg-white hover:bg-amber-100 font-bold cursor-pointer"
                  >
                    면적 적용 ({selectiveApplyPrompt.areaDiff.parsed})
                  </button>
                )}
                <button
                  type="button"
                  data-testid="dealcard-memo-keep-manual-btn"
                  onClick={selectiveApplyPrompt.onDismiss}
                  className="min-h-[44px] px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-slate-700 cursor-pointer"
                >
                  기존 값 유지
                </button>
              </div>
            </div>
          )}
        </FieldGroupWell>
      )}
    </EditorSectionCard>
  );
}
