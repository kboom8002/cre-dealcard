"use client";

import React, { useState } from "react";
import type { RevisionFeedbackTag } from "@/lib/flywheel/scrub-revision-diff";

export interface PreviewConfidenceBannerProps {
  slotKey: string;
  attentionLabel: string | null;
  onAcknowledge?: (slotKey: string, feedbackTag?: RevisionFeedbackTag) => void;
  testId?: string;
}

/**
 * 중개인 전용 '< 80% 확인 권장' 안내 바 (고객 공개 화면 비노출 · 80% 이상 시 완전 무소음 null)
 * - [확인함] 클릭 시 즉시 주의 상태를 걷어내며, 선택형 1탭 피드백 태그(이상 없음 / 사실 보완 / 표현 다듬기)를 비차단으로 수집한다.
 */
export function PreviewConfidenceBanner({
  slotKey,
  attentionLabel,
  onAcknowledge,
  testId,
}: PreviewConfidenceBannerProps) {
  const [ackStage, setAckStage] = useState<"idle" | "tagging" | "dismissed">("idle");

  if (!attentionLabel || ackStage === "dismissed") {
    return null;
  }

  if (ackStage === "tagging") {
    const finishWithTag = (tag: RevisionFeedbackTag) => {
      setAckStage("dismissed");
      onAcknowledge?.(slotKey, tag);
    };
    return (
      <div
        data-confidence-banner="true"
        data-testid={testId ? `${testId}-feedback` : undefined}
        onClick={(e) => e.stopPropagation()}
        className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm"
      >
        <span className="font-bold text-slate-700">확인 메모 (선택)</span>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => finishWithTag("good_as_is")}
            className="min-h-[44px] rounded-md border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-sm font-bold text-slate-800 cursor-pointer"
          >
            이상 없음
          </button>
          <button
            type="button"
            onClick={() => finishWithTag("fact_mismatch")}
            className="min-h-[44px] rounded-md border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-sm font-bold text-slate-800 cursor-pointer"
          >
            사실 보완
          </button>
          <button
            type="button"
            onClick={() => finishWithTag("awkward_tone")}
            className="min-h-[44px] rounded-md border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-sm font-bold text-slate-800 cursor-pointer"
          >
            표현 다듬기
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-confidence-banner="true"
      data-testid={testId}
      role="status"
      onClick={(e) => e.stopPropagation()}
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 border-l-[3px] border-l-amber-600 bg-amber-50/90 px-2.5 py-1 text-sm text-amber-950"
    >
      <span className="font-bold break-keep">{attentionLabel}</span>
      {onAcknowledge && (
        <button
          type="button"
          data-testid={testId ? `${testId}-ack-btn` : undefined}
          onClick={() => setAckStage("tagging")}
          className="min-h-[44px] shrink-0 rounded-md border border-amber-400 bg-white hover:bg-amber-100 px-2.5 py-1 text-sm font-bold text-amber-950 cursor-pointer"
        >
          확인함
        </button>
      )}
    </div>
  );
}
