"use client";

import React, { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { useUndoToast, type UndoToastInput } from "@/components/workspace/UndoConfirmToast";
import { editorToast } from "@/components/magazine-editor/editor-toaster";
import { AI_COMMENT_WARNING_INPUT_NOT_IN_CONTEXT } from "@/lib/magazine/ai-comment-schema";
import type { NewsletterToneStance } from "@/domain/magazine/news-channels";

function useSafeShowUndoToast(): (input: UndoToastInput) => void {
  try {
    const ctx = useUndoToast();
    return ctx.showUndoToast;
  } catch {
    return (input: UndoToastInput) => {
      const msg = typeof input === "string" ? input : input.message;
      editorToast.success(msg);
    };
  }
}

export interface AiCommentDealContext {
  title?: string;
  region?: string;
  posture?: string;
  priceBand?: string;
  area?: string;
  points?: string[];
}

export interface AiCommentRecommendButtonProps {
  /** 현재 작성된 추천글/코멘트 또는 초안 */
  currentValue: string;
  /** 매물 정보 또는 보조 맥락 텍스트 (비어 있거나 다듬기 참고용일 때 활용) */
  fallbackContext?: string;
  /** 생성된 추천글 반영 콜백 */
  onChangeValue: (nextValue: string) => void;
  /** 생성 모드 (deal_comment: 매물 한줄평 / market_briefing: 3줄 개조식 시장 브리핑 윤문) */
  mode?: "deal_comment" | "market_briefing";
  /** 발행 주기 (market_briefing 윤문 시 기간 표현 일관성 유지) */
  cadence?: "daily" | "weekly" | "monthly";
  /** 거래 온도 프리셋 (기본값: 'positive' 긍정적) */
  toneStance?: NewsletterToneStance;
  /** 대상 매물 상세 메타데이터 (deal_comment 품질 향상용) */
  dealContext?: AiCommentDealContext;
  /** 버튼 라벨 (기본: "AI로 추천글 쓰기") */
  label?: string;
  /** 접근성 구분 라벨 */
  ariaLabel?: string;
  /** 테스트 식별자 (기본: "ai-comment-recommend-btn") */
  testId?: string;
}

export function AiCommentRecommendButton({
  currentValue,
  fallbackContext = "",
  onChangeValue,
  mode = "deal_comment",
  cadence,
  toneStance = "positive",
  dealContext,
  label = "AI로 추천글 쓰기",
  ariaLabel,
  testId = "ai-comment-recommend-btn",
}: AiCommentRecommendButtonProps) {
  const [loading, setLoading] = useState(false);
  const [recentComments, setRecentComments] = useState<string[]>([]);
  const [attemptSeed, setAttemptSeed] = useState(0);
  const showUndoToast = useSafeShowUndoToast();

  const handleRecommend = async () => {
    if (loading) return;
    const trimmedDraft = currentValue.trim();
    const trimmedFallback = fallbackContext.trim();
    const seed =
      mode === "market_briefing"
        ? [trimmedDraft, trimmedFallback].filter(Boolean).join("\n")
        : trimmedDraft || trimmedFallback;
    if (!seed) {
      editorToast.error(
        mode === "market_briefing"
          ? "먼저 1~3줄 정도 짧은 시장 생각을 적거나 제목·이슈를 채워 주세요."
          : "먼저 매물을 선택하거나 짧은 메모를 한 줄 적어 주세요.",
      );
      return;
    }

    const previousValue = currentValue;
    setLoading(true);

    try {
      const avoidList = Array.from(
        new Set([...recentComments, ...(trimmedDraft ? [trimmedDraft] : [])].filter(Boolean)),
      ).slice(0, 5);
      const res = await fetch("/api/broker/studio/ai-comment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          comment: seed,
          mode,
          toneStance,
          ...(mode === "market_briefing" && trimmedDraft ? { draftText: trimmedDraft } : {}),
          ...(cadence ? { cadence } : {}),
          ...(dealContext?.title?.trim() ? { dealTitle: dealContext.title.trim() } : {}),
          ...(dealContext?.region?.trim() ? { regionFocus: dealContext.region.trim() } : {}),
          ...(dealContext?.posture?.trim() ? { posture: dealContext.posture.trim() } : {}),
          ...(dealContext?.priceBand?.trim() ? { priceBand: dealContext.priceBand.trim() } : {}),
          ...(dealContext?.area?.trim() ? { area: dealContext.area.trim() } : {}),
          ...(dealContext?.points && dealContext.points.length > 0
            ? { points: dealContext.points.filter(Boolean).slice(0, 3) }
            : {}),
          ...(avoidList.length > 0 ? { avoidComments: avoidList, attemptSeed } : {}),
        }),
      });

      const json = (await res.json().catch(() => null)) as
        | { ok: true; result?: { comment?: string }; warnings?: string[] }
        | { ok: false; error?: { message?: string } }
        | null;

      if (!res.ok || !json || !json.ok || !json.result?.comment) {
        const msg =
          (json && !json.ok && json.error?.message) ||
          "AI가 잠시 쉬고 있어요. 잠시 후 다시 눌러 주세요.";
        editorToast.error(msg);
        return;
      }

      const nextText = json.result.comment.trim();
      onChangeValue(nextText);
      setRecentComments((prev) => Array.from(new Set([...prev, nextText])).slice(-5));
      setAttemptSeed((prev) => prev + 1);

      if (
        Array.isArray(json.warnings) &&
        json.warnings.includes(AI_COMMENT_WARNING_INPUT_NOT_IN_CONTEXT)
      ) {
        editorToast.info("입력에 없던 숫자가 포함되었는지 발행 전에 한 번 확인해 주세요.");
      }

      showUndoToast({
        message: mode === "market_briefing" ? "AI가 시장 브리핑을 다듬었어요" : "AI가 추천글을 작성했어요",
        undoAction: () => {
          onChangeValue(previousValue);
        },
      });
    } catch {
      editorToast.error("AI가 잠시 쉬고 있어요. 잠시 후 다시 눌러 주세요.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      data-testid={testId}
      onClick={handleRecommend}
      disabled={loading}
      aria-busy={loading}
      aria-label={ariaLabel ?? label}
      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] px-3.5 py-2 text-sm font-bold text-[#1D1D1F] transition disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
    >
      {loading ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin text-[#1D4ED8]" aria-hidden="true" />
          <span>AI가 쓰는 중…</span>
        </>
      ) : (
        <>
          <Sparkles className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}
