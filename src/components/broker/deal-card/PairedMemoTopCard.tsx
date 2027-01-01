"use client";

import React, { useEffect, useRef, useState } from "react";
import { RotateCw, Sparkles } from "lucide-react";
import type { DealCardGenerationSource } from "@/lib/deal-card/card4-schema";
import { stripInternalQaMemoTag } from "@/lib/deal-card/memo-pairing";
import { TERMS } from "@/lib/ux/lexicon";
import {
  buildRedactionChipsWithEntities,
  type RedactionEntitiesInput,
} from "@/lib/deal-card/memo-redaction-chips";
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

export interface MemoOnlyPersistenceBanner {
  kind:
    | "saving"
    | "saved"
    | "device_only_rejected"
    | "uncertain"
    | "both_failed";
  deviceSaved: boolean;
  savedAtIso?: string | null;
  canRetry?: boolean;
  onRetrySave?: () => void;
}

function formatConfirmedMemoSaveTime(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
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
  memoPersistenceBanner?: MemoOnlyPersistenceBanner | null;
  generationSource?: DealCardGenerationSource;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  selectiveApplyPrompt?: SelectiveMemoApplyPrompt | null;
  extractedPrivateEntities?: RedactionEntitiesInput | null;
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
  memoPersistenceBanner = null,
  generationSource = "ai_memo",
  textareaRef,
  selectiveApplyPrompt = null,
  extractedPrivateEntities = null,
}: PairedMemoTopCardProps) {
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() =>
    mode === "paired" &&
    memoText.trim().length > 0 &&
    typeof window !== "undefined" &&
    window.innerWidth < 640,
  );
  const [releasedRedactionKeys, setReleasedRedactionKeys] = useState<Set<string>>(() => new Set());
  const prevModeRef = useRef(mode);
  const mobileAutoCollapsedRef = useRef(false);
  useEffect(() => {
    if (prevModeRef.current === "capture" && mode === "paired" && memoText.trim().length > 0) {
      setIsCollapsed(true);
    } else if (
      !mobileAutoCollapsedRef.current &&
      mode === "paired" &&
      memoText.trim().length > 0 &&
      typeof window !== "undefined" &&
      window.innerWidth < 640
    ) {
      mobileAutoCollapsedRef.current = true;
      setIsCollapsed(true);
    }
    prevModeRef.current = mode;
  }, [mode, memoText]);

  useEffect(() => {
    if (!memoText.trim()) {
      setReleasedRedactionKeys((prev) => (prev.size === 0 ? prev : new Set()));
    }
  }, [memoText]);

  const redactionChips = buildRedactionChipsWithEntities(
    memoText,
    extractedPrivateEntities,
    releasedRedactionKeys,
  );
  const toggleRedactionChip = (key: string) => {
    setReleasedRedactionKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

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
      className={
        isCaptureMode
          ? ""
          : "!bg-[#F4F7FB] !border-slate-300/90 !shadow-none"
      }
      meta={
        <>
          {!isCaptureMode && (
            <span className="hidden sm:inline-flex items-center rounded-full bg-slate-200/80 px-2.5 py-0.5 text-sm font-bold text-[#475569] whitespace-nowrap">
              나만 보기
            </span>
          )}
          {!isCaptureMode && isCollapsed && redactionChips.length > 0 && (
            <span className="sm:hidden inline-flex items-center rounded-full bg-slate-200/90 px-2.5 py-0.5 text-sm font-bold text-[#0F172A] whitespace-nowrap">
              {`🔒 자동 가림 ${redactionChips.length}`}
            </span>
          )}
          {!isCaptureMode && generationSource === "manual" && (
            <span data-testid="paired-memo-origin-badge" className="sr-only">
              직접 작성
            </span>
          )}
          <span
            data-testid={!isCaptureMode ? "paired-memo-save-status" : undefined}
            className={
              memoSaveStatus === "saving"
                ? "text-sm font-medium text-[#64748B]"
                : "sr-only"
            }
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

          {isCaptureMode && hasSavedMemos && !hasMemo && (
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
          {!isCaptureMode && !isCollapsed && (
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
      bodyClassName={isCaptureMode ? "p-4 sm:p-5 space-y-3" : "px-4 sm:px-5 py-3 space-y-2.5"}
    >
      {/* Collapsed 1-line summary + persistent redaction chips */}
      {!isCaptureMode && isCollapsed ? (
        <div
          data-testid="paired-memo-collapsed-summary"
          className="space-y-1"
        >
          <div className="flex items-start sm:items-center justify-between gap-2">
            <p className="min-h-[36px] flex-1 min-w-0 text-left text-sm font-medium text-[#334155] line-clamp-2 sm:line-clamp-1 sm:block sm:truncate sm:leading-9 break-keep">
              {hasMemo
                ? stripInternalQaMemoTag(memoText).replace(/\s+/g, " ").trim()
                : "번지·소유주·특약 메모"}
            </p>
            <div className="hidden sm:flex flex-col items-start sm:items-end gap-0.5 shrink-0">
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
                <span className="sr-only">
                  되돌리기 가능
                </span>
              )}
            </div>
          </div>
          {redactionChips.length > 0 && (
            <div data-testid="memo-redaction-chips" className="hidden sm:flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-bold text-[#334155] mr-0.5 whitespace-nowrap">
                자동 가림
              </span>
              {redactionChips.map((chip, idx) => (
                <button
                  key={chip.key}
                  type="button"
                  data-testid={`memo-redaction-chip-${idx}`}
                  aria-pressed={chip.active}
                  onClick={() => toggleRedactionChip(chip.key)}
                  className={`inline-flex min-h-[44px] items-center gap-1 rounded-full px-3 py-1 text-sm font-bold transition-colors cursor-pointer ${
                    chip.active
                      ? "border border-slate-300 bg-white text-[#1E293B] hover:bg-slate-100 shadow-2xs"
                      : "border border-slate-300 bg-white text-slate-600 line-through hover:bg-slate-100"
                  }`}
                >
                  <span aria-hidden="true">{chip.active ? "🔒" : "○"}</span>
                  <span>{`${chip.kindLabel}: ${chip.token}`}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div
          data-testid="dealcard-memo-vault"
          className="rounded-[14px] bg-[#F8FAFC] border-l-[3px] border-l-[#475569] p-3.5 space-y-2.5"
        >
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
          <div data-testid="memo-redaction-chips" className="flex flex-wrap items-center gap-1.5">
            {redactionChips.length > 0 ? (
              <>
                <span className="text-sm font-bold text-[#334155] mr-0.5 whitespace-nowrap">
                  자동 가림
                </span>
                {redactionChips.map((chip, idx) => (
                  <button
                    key={chip.key}
                    type="button"
                    data-testid={`memo-redaction-chip-${idx}`}
                    aria-pressed={chip.active}
                    onClick={() => toggleRedactionChip(chip.key)}
                    className={`inline-flex min-h-[44px] items-center gap-1 rounded-full px-3 py-1 text-sm font-bold transition-colors cursor-pointer ${
                      chip.active
                        ? "bg-[#0F172A] text-white hover:bg-[#1E293B]"
                        : "border border-slate-300 bg-white text-slate-600 line-through hover:bg-slate-100"
                    }`}
                  >
                    <span aria-hidden="true">{chip.active ? "🔒" : "○"}</span>
                    <span>{`${chip.kindLabel}: ${chip.token}`}</span>
                  </button>
                ))}
              </>
            ) : (
              <span className="text-sm font-semibold text-[#475569]">
                비공개 · 고객 미노출
              </span>
            )}
          </div>

          {isCaptureMode ? (
            <div className="pt-1 space-y-2">
              <div>
                <GenerativeActionButton
                  size="lg"
                  variant="primary"
                  testId="dealcard-generate-from-memo-btn"
                  disabled={isGenerating}
                  busy={isGenerating}
                  busyLabel="메모로 딜카드 만드는 중…"
                  icon={<Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  className="w-full"
                  onClick={() => {
                    if (!hasMemo) {
                      textareaRef?.current?.focus();
                      return;
                    }
                    onGenerateFromMemo();
                  }}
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
                      disabled={
                        !hasMemo ||
                        isGenerating ||
                        (memoPersistenceBanner?.kind === "saving" &&
                          !memoPersistenceBanner.canRetry)
                      }
                      onClick={onSaveMemoOnly}
                      className="min-h-[44px] px-2 py-1 rounded text-[#475569] hover:text-[#0F172A] hover:bg-slate-100 font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                    >
                      메모만 저장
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

              {memoPersistenceBanner && memoPersistenceBanner.kind === "saving" && (
                <div
                  role="status"
                  data-testid="memo-persistence-banner"
                  data-persistence-state="saving"
                  data-device-saved={memoPersistenceBanner.deviceSaved ? "true" : "false"}
                  className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-[#334155]"
                >
                  {memoPersistenceBanner.deviceSaved
                    ? "기기에 보관했어요 · 서버에 저장하는 중…"
                    : "서버에 저장하는 중…"}
                </div>
              )}

              {memoPersistenceBanner && memoPersistenceBanner.kind === "saved" && (
                <div
                  role="status"
                  data-testid="memo-persistence-saved-status"
                  data-persistence-state="saved"
                  data-saved-at={memoPersistenceBanner.savedAtIso || ""}
                  className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-sm font-semibold text-emerald-950"
                >
                  서버 저장 확인됨
                  {formatConfirmedMemoSaveTime(memoPersistenceBanner.savedAtIso)
                    ? ` · ${formatConfirmedMemoSaveTime(memoPersistenceBanner.savedAtIso)}`
                    : ""}
                </div>
              )}

              {memoPersistenceBanner &&
                memoPersistenceBanner.kind === "device_only_rejected" && (
                  <div
                    role="status"
                    data-testid="memo-persistence-banner"
                    data-persistence-state="device-only-rejected"
                    data-device-saved="true"
                    className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-950 flex flex-wrap items-center justify-between gap-2"
                  >
                    <p className="text-sm font-bold break-keep">
                      이 기기에 임시 보관했어요. 다른 기기에서는 아직 볼 수 없어요
                    </p>
                    {memoPersistenceBanner.onRetrySave && (
                      <button
                        type="button"
                        data-testid="memo-persistence-retry-btn"
                        onClick={memoPersistenceBanner.onRetrySave}
                        className="min-h-[44px] px-3.5 py-1.5 rounded-lg border border-amber-400 bg-white hover:bg-amber-100 text-sm font-bold text-amber-950 cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        다시 저장
                      </button>
                    )}
                  </div>
                )}

              {memoPersistenceBanner && memoPersistenceBanner.kind === "uncertain" && (
                <div
                  role="status"
                  data-testid="memo-persistence-banner"
                  data-persistence-state="uncertain"
                  data-device-saved={memoPersistenceBanner.deviceSaved ? "true" : "false"}
                  className="rounded-lg border border-blue-300 bg-blue-50 px-3.5 py-2.5 text-blue-950 flex flex-wrap items-center justify-between gap-2"
                >
                  <p className="text-sm font-bold break-keep">
                    {memoPersistenceBanner.deviceSaved
                      ? "저장 결과를 확인하고 있어요 · 이 기기에 임시 보관되어 있어요"
                      : "저장 결과를 확인하고 있어요 · 기기 보관은 아직 확인되지 않았어요"}
                  </p>
                  {memoPersistenceBanner.onRetrySave && (
                    <button
                      type="button"
                      data-testid="memo-persistence-retry-btn"
                      onClick={memoPersistenceBanner.onRetrySave}
                      className="min-h-[44px] px-3.5 py-1.5 rounded-lg border border-blue-400 bg-white hover:bg-blue-100 text-sm font-bold text-blue-950 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      다시 저장
                    </button>
                  )}
                </div>
              )}

              {memoPersistenceBanner && memoPersistenceBanner.kind === "both_failed" && (
                <div
                  role="alert"
                  data-testid="memo-persistence-banner"
                  data-persistence-state="both-failed"
                  data-device-saved="false"
                  className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-rose-950 flex flex-wrap items-center justify-between gap-2"
                >
                  <p className="text-sm font-bold break-keep">
                    저장하지 못했어요. 입력한 내용은 이 화면에 남아 있어요
                  </p>
                  {memoPersistenceBanner.onRetrySave && (
                    <button
                      type="button"
                      data-testid="memo-persistence-retry-btn"
                      onClick={memoPersistenceBanner.onRetrySave}
                      className="min-h-[44px] px-3.5 py-1.5 rounded-lg border border-rose-400 bg-white hover:bg-rose-100 text-sm font-bold text-[#991B1B] cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      다시 저장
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
        </div>
      )}
    </EditorSectionCard>
  );
}
