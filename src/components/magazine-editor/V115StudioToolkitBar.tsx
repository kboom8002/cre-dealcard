"use client";

import React, { useState } from "react";
import { Calculator, MessageSquareHeart, RefreshCw, ThumbsDown, ThumbsUp } from "lucide-react";
import type { MyMoneyImpact } from "@/domain/magazine/v11/my-money-calculator";

export interface V115StudioToolkitBarProps {
  editionId?: string | null;
  cadence: "daily" | "weekly" | "monthly" | "special";
  regionKey?: string;
  initialAudience?: "buyer" | "owner";
  initialTone?: "positive" | "neutral" | "negative";
  initialMarketTemp?: "적극 매수" | "선별 매수" | "관망" | "조정 대기" | "위기 경계" | null;
  myMoneyImpact?: MyMoneyImpact | null;
  onApplyGeneratedDraft?: (payload: {
    myMoneyImpact: MyMoneyImpact;
    editionContentPatch: Record<string, unknown>;
    audience: "buyer" | "owner";
    tone: "positive" | "neutral" | "negative";
    marketTemp: "적극 매수" | "선별 매수" | "관망" | "조정 대기" | "위기 경계" | null;
    voicePreset: "calm_advisor" | "field_broker" | "yield_focused";
  }) => void;
}

const REGION_OPTIONS = new Set([
  "gbd",
  "seongsu",
  "ybd",
  "mapo",
  "cbd",
  "songpa",
  "bundang",
  "seoul_all",
]);

function normalizeRegionKey(raw?: string): string {
  const clean = String(raw ?? "").trim().toLowerCase();
  if (REGION_OPTIONS.has(clean)) return clean;
  if (clean.includes("gangnam") || clean.includes("gbd") || clean.includes("seocho")) return "gbd";
  if (clean.includes("seongsu") || clean.includes("seongdong")) return "seongsu";
  if (clean.includes("ybd") || clean.includes("yeouido") || clean.includes("yeongdeungpo")) return "ybd";
  if (clean.includes("mapo") || clean.includes("yongsan")) return "mapo";
  if (clean.includes("cbd") || clean.includes("jongno") || clean.includes("jung")) return "cbd";
  if (clean.includes("songpa") || clean.includes("gangdong")) return "songpa";
  if (clean.includes("bundang") || clean.includes("pangyo")) return "bundang";
  return "gbd";
}

/**
 * v11.5 스튜디오 보조 툴킷 바:
 * 1) 서버 결정론 "내 돈 환산 (LTV 60%)" 요약 카드
 * 2) 매수자/건물주 · 관점(긍정·중립·방어) 1클릭 초안 재생성
 * 3) UAT 한 줄 피드백(좋아요 / 개선 필요 + 메모)
 */
export function V115StudioToolkitBar({
  editionId,
  cadence,
  regionKey,
  initialAudience = "buyer",
  initialTone = "neutral",
  initialMarketTemp = null,
  myMoneyImpact,
  onApplyGeneratedDraft,
}: V115StudioToolkitBarProps) {
  const [audience, setAudience] = useState<"buyer" | "owner">(initialAudience);
  const [tone, setTone] = useState<"positive" | "neutral" | "negative">(initialTone);
  const [marketTemp, setMarketTemp] = useState<"적극 매수" | "선별 매수" | "관망" | "조정 대기" | "위기 경계" | "">(initialMarketTemp ?? "");
  const [voicePreset, setVoicePreset] = useState<"calm_advisor" | "field_broker" | "yield_focused">("calm_advisor");
  const [generating, setGenerating] = useState(false);
  const [genMessage, setGenMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const [rating, setRating] = useState<"good" | "needs_fix" | null>(null);
  const [feedbackNote, setFeedbackNote] = useState("");
  const [sendingFeedback, setSendingFeedback] = useState(false);
  const [feedbackStatus, setFeedbackStatus] = useState<string | null>(null);

  const canGenerate = cadence !== "special" && Boolean(onApplyGeneratedDraft);

  const handleGenerate = async () => {
    if (!canGenerate || generating) return;
    setGenerating(true);
    setGenMessage(null);
    try {
      const res = await fetch("/api/magazine/v11/generate-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cadence,
          regionKey: normalizeRegionKey(regionKey),
          audience,
          tone,
          marketTemp: marketTemp || null,
          voicePreset,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const errObj = data.error as { message?: string } | undefined;
        setGenMessage({
          tone: "err",
          text: errObj?.message ?? "초안 생성 중 품질 보류 또는 오류가 발생했습니다.",
        });
        return;
      }
      const nextImpact = data.myMoneyImpact as MyMoneyImpact | undefined;
      const patch = data.editionContentPatch as Record<string, unknown> | undefined;
      if (nextImpact && patch && onApplyGeneratedDraft) {
        onApplyGeneratedDraft({
          myMoneyImpact: nextImpact,
          editionContentPatch: patch,
          audience,
          tone,
          marketTemp: marketTemp || null,
          voicePreset,
        });
        setGenMessage({
          tone: "ok",
          text: `${audience === "owner" ? "건물주" : "매수자"} · ${
            voicePreset === "field_broker" ? "현장 중개사형" : voicePreset === "yield_focused" ? "수익률 중심형" : "차분한 자문가형"
          } v11.5 초안을 반영했습니다.`,
        });
      }
    } catch {
      setGenMessage({ tone: "err", text: "네트워크 오류로 초안을 생성하지 못했습니다." });
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmitFeedback = async (nextRating: "good" | "needs_fix") => {
    if (sendingFeedback) return;
    setRating(nextRating);
    setSendingFeedback(true);
    setFeedbackStatus(null);
    try {
      const res = await fetch("/api/magazine/v11/uat-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          editionId: editionId ?? undefined,
          cadence,
          rating: nextRating,
          note: feedbackNote.trim(),
        }),
      });
      if (!res.ok) {
        setFeedbackStatus("전송 실패 — 잠시 후 다시 시도해 주세요.");
        return;
      }
      setFeedbackStatus("피드백이 기록되었습니다. 감사합니다.");
      setFeedbackNote("");
    } catch {
      setFeedbackStatus("네트워크 오류로 전송하지 못했습니다.");
    } finally {
      setSendingFeedback(false);
    }
  };

  return (
    <div className="space-y-3" data-testid="v115-studio-toolkit">
      {myMoneyImpact && (
        <section
          data-testid="v115-my-money-card"
          className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4"
        >
          <div className="flex items-center gap-2 text-sm font-extrabold text-emerald-950">
            <Calculator className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            <span>
              내 돈 환산 (LTV {Math.round(myMoneyImpact.ltvRatio * 100)}% · 연{" "}
              {myMoneyImpact.baseLoanRatePct.toFixed(2)}% 기준)
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3 text-sm">
            <div className="rounded-lg border border-emerald-200/80 bg-white px-3 py-2">
              <p className="text-xs font-semibold text-slate-600">10억 매입 시 월 이자</p>
              <p className="font-extrabold text-slate-900">{myMoneyImpact.per10EokMonthlyLabel}</p>
              <p className="text-xs text-emerald-800">+0.25%p 시 +{myMoneyImpact.per10EokPlus25bpDeltaLabel}</p>
            </div>
            <div className="rounded-lg border border-emerald-200/80 bg-white px-3 py-2">
              <p className="text-xs font-semibold text-slate-600">100억 매입 시 월 이자</p>
              <p className="font-extrabold text-slate-900">{myMoneyImpact.per100EokMonthlyLabel}</p>
              <p className="text-xs text-emerald-800">연 {myMoneyImpact.per100EokAnnualLabel}</p>
            </div>
            <div className="rounded-lg border border-emerald-200/80 bg-white px-3 py-2">
              <p className="text-xs font-semibold text-slate-600">RTI 1.5배 최소 월 임대수입</p>
              <p className="font-extrabold text-slate-900">
                {myMoneyImpact.rti15MinMonthlyRentPer100EokLabel}
              </p>
              <p className="text-xs text-slate-600">100억 매입 기준</p>
            </div>
          </div>
        </section>
      )}

      {canGenerate && (
        <section className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-extrabold text-slate-900">
              v11.5 초안 다시 생성 (매수자/건물주 · 관점)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="독자 대상"
                data-testid="v115-audience-select"
                value={audience}
                onChange={(e) => setAudience(e.target.value === "owner" ? "owner" : "buyer")}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-900"
              >
                <option value="buyer">매수자</option>
                <option value="owner">건물주</option>
              </select>
              <select
                aria-label="기사 관점"
                data-testid="v115-tone-select"
                value={tone}
                onChange={(e) =>
                  setTone(
                    e.target.value === "positive" || e.target.value === "negative"
                      ? e.target.value
                      : "neutral",
                  )
                }
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-900"
              >
                <option value="positive">긍정</option>
                <option value="neutral">중립</option>
                <option value="negative">방어</option>
              </select>
              <select
                aria-label="거래 온도"
                data-testid="v115-market-temp-select"
                value={marketTemp}
                onChange={(e) =>
                  setMarketTemp(
                    e.target.value as
                      | "적극 매수"
                      | "선별 매수"
                      | "관망"
                      | "조정 대기"
                      | "위기 경계"
                      | "",
                  )
                }
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-900"
              >
                <option value="">거래 온도(자동)</option>
                <option value="적극 매수">적극 매수</option>
                <option value="선별 매수">선별 매수</option>
                <option value="관망">관망</option>
                <option value="조정 대기">조정 대기</option>
                <option value="위기 경계">위기 경계</option>
              </select>
              <select
                aria-label="말투 스타일"
                data-testid="v115-voice-preset-select"
                value={voicePreset}
                onChange={(e) =>
                  setVoicePreset(
                    e.target.value === "field_broker" || e.target.value === "yield_focused"
                      ? e.target.value
                      : "calm_advisor",
                  )
                }
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-900"
              >
                <option value="calm_advisor">차분한 자문가형</option>
                <option value="field_broker">현장 중개사형</option>
                <option value="yield_focused">수익률 중심형</option>
              </select>
              <button
                type="button"
                disabled={generating}
                data-testid="v115-generate-draft-btn"
                onClick={() => void handleGenerate()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`h-4 w-4 ${generating ? "animate-spin" : ""}`} aria-hidden="true" />
                {generating ? "생성 중..." : "초안 재생성"}
              </button>
            </div>
          </div>
          {genMessage && (
            <p
              className={`text-xs font-semibold ${
                genMessage.tone === "ok" ? "text-emerald-800" : "text-rose-700"
              }`}
            >
              {genMessage.text}
            </p>
          )}
        </section>
      )}

      <section
        data-testid="v115-uat-feedback"
        className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2"
      >
        <div className="flex flex-wrap items-center gap-2">
          <MessageSquareHeart className="h-4 w-4 text-slate-700 shrink-0" aria-hidden="true" />
          <span className="text-sm font-bold text-slate-900">UAT 한 줄 피드백</span>
          <input
            type="text"
            maxLength={300}
            value={feedbackNote}
            onChange={(e) => setFeedbackNote(e.target.value)}
            placeholder="좋았던 점이나 고칠 문구를 짧게 남겨 주세요 (선택)"
            data-testid="v115-uat-note-input"
            className="min-h-[44px] min-w-[200px] flex-1 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 placeholder:text-slate-500"
          />
          <button
            type="button"
            disabled={sendingFeedback}
            data-testid="v115-uat-good-btn"
            onClick={() => void handleSubmitFeedback("good")}
            className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-3 text-sm font-bold cursor-pointer ${
              rating === "good"
                ? "border-emerald-700 bg-emerald-700 text-white"
                : "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
            }`}
          >
            <ThumbsUp className="h-4 w-4" aria-hidden="true" />
            좋아요
          </button>
          <button
            type="button"
            disabled={sendingFeedback}
            data-testid="v115-uat-fix-btn"
            onClick={() => void handleSubmitFeedback("needs_fix")}
            className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-3 text-sm font-bold cursor-pointer ${
              rating === "needs_fix"
                ? "border-amber-700 bg-amber-700 text-white"
                : "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
            }`}
          >
            <ThumbsDown className="h-4 w-4" aria-hidden="true" />
            개선 필요
          </button>
        </div>
        {feedbackStatus && <p className="text-xs font-semibold text-slate-700">{feedbackStatus}</p>}
      </section>
    </div>
  );
}
