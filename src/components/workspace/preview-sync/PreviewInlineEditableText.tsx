"use client";

import React, { useEffect, useRef, useState } from "react";

export interface PreviewInlineEditableTextProps {
  value: string;
  onCommit: (nextValue: string, meta: { beforeBaseline: string }) => void;
  aiBaselineValue?: string;
  ariaLabel: string;
  placeholder?: string;
  singleLine?: boolean;
  maxLength?: number;
  disabled?: boolean;
  testId?: string;
  displayClassName?: string;
  inputClassName?: string;
  as?: "span" | "div" | "p";
  children?: React.ReactNode;
}

/**
 * 지면 미리보기 위 무마찰 인라인 편집기 (헌법 §7 · 상시 추가 버튼 0개)
 * - 평상시: 기존 지면 타이포그래피 그대로 표시 (클릭/Enter 시에만 그 자리에서 편집창 전환)
 * - 편집 중: Enter(단문) / Ctrl+Enter·포커스 해제(적용) / Esc(취소) / AI 원문 복원 제공
 */
export function PreviewInlineEditableText({
  value,
  onCommit,
  aiBaselineValue,
  ariaLabel,
  placeholder,
  singleLine = false,
  maxLength = 600,
  disabled = false,
  testId,
  displayClassName = "",
  inputClassName = "",
  as: DisplayTag = "span",
  children,
}: PreviewInlineEditableTextProps) {
  const baselineRef = useRef<string>(aiBaselineValue ?? value);
  useEffect(() => {
    if (typeof aiBaselineValue === "string" && aiBaselineValue.trim()) {
      baselineRef.current = aiBaselineValue;
    } else if (!baselineRef.current.trim() && value.trim()) {
      baselineRef.current = value;
    }
  }, [aiBaselineValue, value]);

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const handledEditCycleRef = useRef(false);

  useEffect(() => {
    if (!isEditing) {
      setDraft(value);
      handledEditCycleRef.current = false;
    }
  }, [value, isEditing]);

  useEffect(() => {
    if (isEditing && inputRef.current) {
      handledEditCycleRef.current = false;
      const el = inputRef.current;
      el.focus();
      const len = el.value.length;
      try {
        el.setSelectionRange(len, len);
      } catch {
        // ignore selection errors in synthetic DOM
      }
    }
  }, [isEditing]);

  if (disabled) {
    return <DisplayTag className={displayClassName}>{children ?? value}</DisplayTag>;
  }

  const commitDraft = (rawNext: string) => {
    if (handledEditCycleRef.current) return;
    handledEditCycleRef.current = true;
    const cleaned = singleLine
      ? rawNext.replace(/[\r\n]+/g, " ").trim()
      : rawNext.trim();
    setIsEditing(false);
    if (cleaned && cleaned !== value.trim()) {
      onCommit(cleaned, { beforeBaseline: baselineRef.current || value });
    } else {
      setDraft(value);
    }
  };

  const cancelEdit = () => {
    handledEditCycleRef.current = true;
    setDraft(value);
    setIsEditing(false);
  };

  if (!isEditing) {
    return (
      <DisplayTag
        data-inline-editable="true"
        data-testid={testId}
        role="textbox"
        aria-readonly="false"
        aria-label={`${ariaLabel} 인라인 수정`}
        tabIndex={0}
        title="눌러서 바로 수정"
        onClick={(e) => {
          e.stopPropagation();
          setDraft(value);
          setIsEditing(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            setDraft(value);
            setIsEditing(true);
          }
        }}
        className={`cursor-text rounded px-0.5 -mx-0.5 transition-colors hover:bg-amber-100/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 ${displayClassName}`}
      >
        {children ?? (value || placeholder || "")}
      </DisplayTag>
    );
  }

  const baselineText = baselineRef.current;
  const canRestoreBaseline =
    Boolean(baselineText.trim()) && draft.trim() !== baselineText.trim();

  return (
    <div
      data-inline-editable="true"
      data-testid={testId ? `${testId}-editor` : undefined}
      onClick={(e) => e.stopPropagation()}
      className="w-full space-y-1.5"
    >
      {singleLine ? (
        <input
          ref={(el) => {
            inputRef.current = el;
          }}
          type="text"
          aria-label={ariaLabel}
          data-testid={testId ? `${testId}-input` : undefined}
          value={draft}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commitDraft(draft)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitDraft(draft);
            } else if (e.key === "Escape") {
              e.preventDefault();
              cancelEdit();
            }
          }}
          className={`w-full min-h-[44px] rounded-lg border-2 border-slate-700 bg-white px-2.5 py-1.5 text-base font-bold text-slate-900 shadow-xs focus:outline-none ${inputClassName}`}
        />
      ) : (
        <textarea
          ref={(el) => {
            inputRef.current = el;
          }}
          rows={Math.min(6, Math.max(2, Math.ceil(Array.from(draft).length / 36)))}
          aria-label={ariaLabel}
          data-testid={testId ? `${testId}-input` : undefined}
          value={draft}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commitDraft(draft)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              cancelEdit();
            } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              commitDraft(draft);
            }
          }}
          className={`w-full rounded-lg border-2 border-slate-700 bg-white p-2.5 text-base font-medium leading-relaxed text-slate-900 shadow-xs focus:outline-none resize-y ${inputClassName}`}
        />
      )}
      <div className="flex items-center justify-between gap-1.5">
        <div className="min-w-0">
          {canRestoreBaseline ? (
            <button
              type="button"
              data-testid={testId ? `${testId}-restore-btn` : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => commitDraft(baselineText)}
              className="min-h-[44px] whitespace-nowrap rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 px-2.5 py-1 text-sm font-bold text-slate-700 cursor-pointer"
            >
              AI 원문 복원
            </button>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 ml-auto">
          <button
            type="button"
            data-testid={testId ? `${testId}-cancel-btn` : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={cancelEdit}
            className="min-h-[44px] whitespace-nowrap rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1 text-sm font-bold text-slate-700 cursor-pointer"
          >
            취소
          </button>
          <button
            type="button"
            data-testid={testId ? `${testId}-save-btn` : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => commitDraft(draft)}
            className="min-h-[44px] whitespace-nowrap rounded-lg bg-slate-900 hover:bg-slate-800 px-3.5 py-1 text-sm font-bold text-white cursor-pointer"
          >
            적용
          </button>
        </div>
      </div>
    </div>
  );
}
