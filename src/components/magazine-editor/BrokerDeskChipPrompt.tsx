"use client";

import React from "react";
import { PenLine } from "lucide-react";
import type { DeskPrompt } from "@/domain/magazine/v11/types";

export interface BrokerDeskChipPromptProps {
  prompt: DeskPrompt | null | undefined;
  comment: string;
  onChangeComment: (next: string, selectedChipIndex?: number) => void;
  /** 빈 값이면 공개 뷰어에서 중개사의 한마디 영역을 숨긴다는 안내 */
  disabled?: boolean;
}

/**
 * v11.5 스튜디오 "중개사의 한마디" 3-칩 데스크 컴포넌트.
 * - 중개인이 칩을 탭하거나 직접 입력하기 전까지는 절대 자동 승인/발행하지 않는다.
 * - 최소 터치 영역 44px(모바일·시니어 친화).
 */
export function BrokerDeskChipPrompt({
  prompt,
  comment,
  onChangeComment,
  disabled = false,
}: BrokerDeskChipPromptProps) {
  if (!prompt || !prompt.chips?.length) return null;

  return (
    <section
      data-testid="v115-desk-chip-prompt"
      className="rounded-xl border border-violet-200 bg-violet-50/60 p-4 space-y-3"
    >
      <div className="flex items-start gap-2">
        <PenLine className="mt-0.5 h-4 w-4 shrink-0 text-violet-700" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold text-violet-950">
            중개사의 한마디 (선택 · 미입력 시 독자 화면 비노출)
          </p>
          <p className="mt-0.5 text-sm font-medium text-violet-900 break-keep">
            {prompt.question}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {prompt.chips.map((chip, idx) => {
          const isSelected = comment.trim() === chip.trim();
          return (
            <button
              key={idx}
              type="button"
              disabled={disabled}
              data-testid={`v115-desk-chip-${idx}`}
              onClick={() => onChangeComment(chip, idx)}
              className={`inline-flex min-h-[44px] items-center rounded-lg border px-3 py-2 text-left text-sm font-semibold leading-snug transition-colors cursor-pointer break-keep ${
                isSelected
                  ? "border-violet-700 bg-violet-700 text-white"
                  : "border-violet-300 bg-white text-violet-950 hover:bg-violet-100"
              }`}
            >
              {chip}
            </button>
          );
        })}
      </div>

      <textarea
        rows={2}
        maxLength={220}
        disabled={disabled}
        value={comment}
        onChange={(e) => onChangeComment(e.target.value)}
        placeholder="위 관점 칩을 눌러 초안을 채우거나, 현장 의견을 직접 입력해 주세요."
        data-testid="v115-desk-comment-input"
        className="w-full rounded-lg border border-violet-300 bg-white px-3 py-2 text-sm font-medium leading-relaxed text-slate-900 placeholder:text-slate-500 focus:border-violet-700 focus:outline-none focus:ring-2 focus:ring-violet-700/15"
      />
    </section>
  );
}
