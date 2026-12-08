"use client";

import React from "react";
import type { ShowcaseActiveContext } from "@/components/qa-showcase/ShowcaseDeliverableViewer";
import {
  COPY_CRITIQUE_REASON_TAGS,
  SHOWCASE_ASPECT_RUBRICS,
  getShowcaseAspectRubricsForScenario,
  computeAspectMetrics,
  deriveRecommendedStatusFromScores,
  extractScenarioCopyBlocks,
  type CopyCritiqueReasonCode,
  type ScenarioCopyBlock,
  type ShowcasePinItemV6,
  type ShowcaseVerdictRecordV6,
  type ShowcaseVerdictStatus,
  type TriadReviewerProfile,
} from "@/lib/qa/showcase-multi-critique-schema";

export interface ShowcaseMultiAspectPanelProps {
  ctx: ShowcaseActiveContext;
  reviewer: TriadReviewerProfile;
  reviewerName: string;
  record: ShowcaseVerdictRecordV6 | undefined;
  casePins: ShowcasePinItemV6[];
  activePinTarget: string;
  selectedReasonCode: CopyCritiqueReasonCode | "";
  onSelectReasonCode: (next: CopyCritiqueReasonCode | "") => void;
  originalText: string;
  onChangeOriginalText: (next: string) => void;
  suggestedText: string;
  onChangeSuggestedText: (next: string) => void;
  pinNote: string;
  onChangePinNote: (next: string) => void;
  pinSubmitting: boolean;
  pinFeedback: string;
  onResetPinTarget: () => void;
  onPickCopyBlock: (block: ScenarioCopyBlock) => void;
  onSubmitPin: (e: React.FormEvent) => void;
  onSetAspectScore: (axisId: string, score: number) => void;
  onChangeCaseMemo: (memo: string) => void;
  onSetVerdict: (status: ShowcaseVerdictStatus) => void;
  onSubmitAllVerdicts: () => void;
  submittingAll: boolean;
  syncMessage: string;
  submitMessage: string;
  minimalBrokerMode?: boolean;
  pinNoteInputRef: React.RefObject<HTMLTextAreaElement | null>;
  suggestedInputRef: React.RefObject<HTMLTextAreaElement | null>;
}

const VERDICT_LABELS: Record<ShowcaseVerdictStatus, string> = {
  PASS: "적합 (PASS)",
  NEEDS_POLISH: "문구·배치 다듬기",
  FAIL: "수정 필수 (FAIL)",
};

const MINIMAL_VERDICT_LABELS: Record<ShowcaseVerdictStatus, string> = {
  PASS: "바로 발송 가능",
  NEEDS_POLISH: "문구·배치 다듬기",
  FAIL: "보완 필요",
};

export function ShowcaseMultiAspectPanel({
  ctx,
  reviewer,
  reviewerName,
  record,
  casePins,
  activePinTarget,
  selectedReasonCode,
  onSelectReasonCode,
  originalText,
  onChangeOriginalText,
  suggestedText,
  onChangeSuggestedText,
  pinNote,
  onChangePinNote,
  pinSubmitting,
  pinFeedback,
  onResetPinTarget,
  onPickCopyBlock,
  onSubmitPin,
  onSetAspectScore,
  onChangeCaseMemo,
  onSetVerdict,
  onSubmitAllVerdicts,
  submittingAll,
  syncMessage,
  submitMessage,
  minimalBrokerMode = false,
  pinNoteInputRef,
  suggestedInputRef,
}: ShowcaseMultiAspectPanelProps) {
  const axes = getShowcaseAspectRubricsForScenario(ctx.activeScenario);
  const metrics = computeAspectMetrics(record, ctx.activeCategory);
  const recommendedStatus = deriveRecommendedStatusFromScores(
    record,
    ctx.activeCategory
  );
  const currentVerdict = record?.status;
  const copyBlocks = extractScenarioCopyBlocks(
    ctx.activeScenario,
    ctx.activeLiveEntry
  );
  const defaultTarget = `${ctx.activeScenario.id} · 전체 화면`;

  return (
    <section
      data-testid="showcase-verdict-panel"
      className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-6"
    >
      {/* 1. 산출물군별 맞춤형 5대 다면 품평 루브릭 */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="inline-flex items-center rounded-lg bg-slate-100 px-2.5 py-1 text-[13px] font-extrabold text-slate-700">
              {reviewer.badgeEmoji} {reviewerName || reviewer.shortLabel} 관점 · 5대 다면 품평
            </span>
            <h2 className="mt-1 text-lg font-extrabold text-slate-900">
              {reviewer.id === "broker"
                ? `중개인 산출물 판정 (${ctx.activeScenario.id})`
                : `${reviewer.shortLabel} 산출물·카피 다면 평가 (${ctx.activeScenario.id})`}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="showcase-aspect-summary-badge"
              className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-300 bg-slate-50 px-3 text-[14px] font-extrabold text-slate-800"
            >
              {metrics.ratedCount}/{metrics.totalAxes}축 채점
              {metrics.average !== null
                ? ` · 평균 ${metrics.average.toFixed(1)} / 5.0`
                : ""}
            </span>
            <button
              type="button"
              data-testid="showcase-submit-all-btn"
              disabled={submittingAll}
              onClick={onSubmitAllVerdicts}
              className="min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 px-4 text-[15px] font-extrabold text-white cursor-pointer"
            >
              {submittingAll ? "제출 중..." : "현재 판정 서버 제출"}
            </button>
          </div>
        </div>

        <div
          data-testid="showcase-multi-aspect-grid"
          className="grid grid-cols-1 xl:grid-cols-2 gap-3"
        >
          {axes.map((axis) => {
            const selectedScore = record?.aspectScores?.[axis.id] ?? null;
            return (
              <div
                key={axis.id}
                data-testid={`showcase-aspect-card-${axis.id}`}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[15px] font-extrabold text-slate-900">
                      {axis.title}
                    </p>
                    <p className="mt-0.5 text-[14px] text-slate-700 leading-snug">
                      {axis.question}
                    </p>
                  </div>
                  {selectedScore !== null ? (
                    <span
                      className={`shrink-0 rounded-lg px-2 py-0.5 text-[13px] font-extrabold ${
                        selectedScore <= 2
                          ? "bg-rose-100 text-rose-900"
                          : selectedScore === 3
                          ? "bg-amber-100 text-amber-900"
                          : "bg-emerald-100 text-emerald-900"
                      }`}
                    >
                      {selectedScore}점
                    </span>
                  ) : null}
                </div>

                <div className="space-y-1">
                  <div className="grid grid-cols-5 gap-1.5">
                    {[1, 2, 3, 4, 5].map((score) => {
                      const active = selectedScore === score;
                      return (
                        <button
                          key={score}
                          type="button"
                          data-testid={`showcase-aspect-score-${axis.id}-${score}`}
                          aria-pressed={active}
                          onClick={() => onSetAspectScore(axis.id, score)}
                          className={`min-h-[44px] rounded-xl border text-[15px] font-extrabold transition-colors cursor-pointer ${
                            active
                              ? score <= 2
                                ? "border-rose-700 bg-rose-700 text-white"
                                : score === 3
                                ? "border-amber-600 bg-amber-600 text-white"
                                : "border-indigo-700 bg-indigo-700 text-white"
                              : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                          }`}
                        >
                          {score}점
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between text-[13px] font-semibold text-slate-600 px-0.5">
                    <span>1점: {axis.lowAnchor}</span>
                    <span>5점: {axis.highAnchor}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* 산출물 한줄 총평 */}
        <label className="block space-y-1">
          <span className="block text-[14px] font-bold text-slate-800">
            이 산출물({ctx.activeScenario.id}) 한줄 총평 (선택 · 자동 저장)
          </span>
          <input
            type="text"
            data-testid="showcase-case-memo-input"
            value={record?.memo || ""}
            onChange={(e) => onChangeCaseMemo(e.target.value)}
            placeholder="예: 수익률 표기는 명확하나 표지 부제 첫 문장이 조금 깁니다."
            className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-[15px] text-slate-900"
          />
        </label>
      </div>

      {/* 2. 종합 판정 3단 버튼 */}
      <div className="border-t border-slate-200 pt-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[15px] font-extrabold text-slate-900">
            종합 발송·출시 판정
          </span>
          {recommendedStatus && !currentVerdict ? (
            <button
              type="button"
              data-testid="showcase-apply-recommended-verdict-btn"
              onClick={() => onSetVerdict(recommendedStatus)}
              className="min-h-[38px] rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 px-3 text-[13px] font-extrabold text-indigo-950 cursor-pointer"
            >
              💡 채점 기준 권장 판정 적용:{" "}
              {(minimalBrokerMode ? MINIMAL_VERDICT_LABELS : VERDICT_LABELS)[
                recommendedStatus
              ]}
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            data-testid="showcase-verdict-pass"
            onClick={() => onSetVerdict("PASS")}
            aria-pressed={currentVerdict === "PASS"}
            className={`min-h-[44px] rounded-xl border px-4 py-2.5 text-[15px] font-extrabold cursor-pointer ${
              currentVerdict === "PASS"
                ? "border-emerald-700 bg-emerald-700 text-white"
                : "border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100"
            }`}
          >
            {minimalBrokerMode
              ? "✅ 고객에게 바로 발송 가능"
              : "✅ 고객에게 바로 보내도 됨 (PASS)"}
          </button>
          <button
            type="button"
            data-testid="showcase-verdict-polish"
            onClick={() => onSetVerdict("NEEDS_POLISH")}
            aria-pressed={currentVerdict === "NEEDS_POLISH"}
            className={`min-h-[44px] rounded-xl border px-4 py-2.5 text-[15px] font-extrabold cursor-pointer ${
              currentVerdict === "NEEDS_POLISH"
                ? "border-amber-700 bg-amber-600 text-white"
                : "border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100"
            }`}
          >
            🛠️ 문구·레이아웃 살짝 다듬기
          </button>
          <button
            type="button"
            data-testid="showcase-verdict-fail"
            onClick={() => onSetVerdict("FAIL")}
            aria-pressed={currentVerdict === "FAIL"}
            className={`min-h-[44px] rounded-xl border px-4 py-2.5 text-[15px] font-extrabold cursor-pointer ${
              currentVerdict === "FAIL"
                ? "border-rose-700 bg-rose-700 text-white"
                : "border-rose-300 bg-rose-50 text-rose-950 hover:bg-rose-100"
            }`}
          >
            {minimalBrokerMode
              ? "🚫 수치·문구 보완 필요"
              : "🚫 수치·누출·결함 수정 필수 (FAIL)"}
          </button>
        </div>

        {syncMessage ? (
          <p className="text-[15px] font-semibold text-indigo-800">
            {syncMessage}
          </p>
        ) : null}
        {submitMessage ? (
          <p
            data-testid="showcase-submit-feedback"
            className="text-[15px] font-extrabold text-emerald-800"
          >
            {submitMessage}
          </p>
        ) : null}
      </div>

      {/* 3. 핵심 카피 추출 & 1클릭 첨삭 선택 스트립 */}
      <div
        data-testid="showcase-copy-blocks-strip"
        className="border-t border-slate-200 pt-4 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[16px] font-extrabold text-slate-900">
              📝 이 산출물의 핵심 카피 바로 골라 다듬기
            </h3>
            <p className="text-[14px] text-slate-600">
              다듬고 싶은 카피 카드의 버튼을 누르면 아래 빨간펜 원문 칸에 자동으로 채워집니다.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {copyBlocks.map((block) => (
            <div
              key={block.id}
              className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-col justify-between gap-2"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-extrabold text-indigo-900">
                    {block.slotLabel}
                  </span>
                  {block.contextHint ? (
                    <span className="text-[12px] font-semibold text-slate-600">
                      {block.contextHint}
                    </span>
                  ) : null}
                </div>
                <p className="text-[14px] text-slate-900 leading-snug line-clamp-3">
                  {block.text}
                </p>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  data-testid={`showcase-copy-pick-${block.id}`}
                  onClick={() => onPickCopyBlock(block)}
                  className="min-h-[40px] rounded-lg border border-indigo-300 bg-white hover:bg-indigo-50 px-3 text-[13px] font-extrabold text-indigo-900 cursor-pointer"
                >
                  ✏️ 이 카피 첨삭하기
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 4. 사유 태그 기반 Red-Pen & 화면 의견 폼 */}
      <form
        onSubmit={onSubmitPin}
        className="border-t border-slate-200 pt-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[16px] font-extrabold text-slate-900">
            {minimalBrokerMode
              ? "✏️ 어색한 문구 다듬기 & 화면 의견 남기기"
              : "✏️ Red-Pen 문구 고치기 & 화면 의견 바로 남기기"}
          </h3>
          <span
            data-testid="showcase-pin-target-label"
            className="inline-flex items-center min-h-[44px] rounded-xl border border-indigo-200 bg-indigo-50 px-3 text-[15px] font-extrabold text-indigo-900"
          >
            대상: {activePinTarget}
          </span>
        </div>

        {/* 첨삭 사유 태그 선택 */}
        <div className="space-y-1.5">
          <span className="block text-[14px] font-bold text-slate-800">
            어떤 측면의 의견인가요? (선택)
          </span>
          <div className="flex flex-wrap gap-1.5">
            {COPY_CRITIQUE_REASON_TAGS.map((tag) => {
              const active = selectedReasonCode === tag.code;
              return (
                <button
                  key={tag.code}
                  type="button"
                  data-testid={`showcase-reason-tag-${tag.code}`}
                  aria-pressed={active}
                  onClick={() =>
                    onSelectReasonCode(active ? "" : tag.code)
                  }
                  className={`min-h-[40px] rounded-xl border px-3 text-[13px] font-extrabold cursor-pointer ${
                    active
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                  }`}
                >
                  {tag.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <label className="block space-y-1.5">
            <span className="block text-[15px] font-bold text-slate-800">
              현재 산출물에서 어색한 문구 (선택)
            </span>
            <textarea
              data-testid="showcase-pin-original-input"
              value={originalText}
              onChange={(e) => onChangeOriginalText(e.target.value)}
              rows={2}
              placeholder="예: Cap Rate 스프레드가 확대됨"
              className="w-full min-h-[72px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-[15px] text-slate-900"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="block text-[15px] font-bold text-slate-800">
              {reviewer.id === "broker"
                ? "중개인님이 원하시는 표현 (선택)"
                : "권장 대안 카피 · 개선 문구 (선택)"}
            </span>
            <textarea
              ref={suggestedInputRef}
              data-testid="showcase-pin-suggested-input"
              value={suggestedText}
              onChange={(e) => onChangeSuggestedText(e.target.value)}
              rows={2}
              placeholder="예: 은행 대출금리보다 임대수익률이 안정적으로 높습니다"
              className="w-full min-h-[72px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-[15px] text-slate-900"
            />
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="block text-[15px] font-bold text-slate-800">
            수정 요청 / 디자인·기획 메모
          </span>
          <textarea
            ref={pinNoteInputRef}
            data-testid="showcase-pin-note-input"
            value={pinNote}
            onChange={(e) => onChangePinNote(e.target.value)}
            rows={3}
            placeholder="글자 크기, 줄바꿈, 표 정렬, 수익률 설명 방식 등 편하게 적어 주세요."
            className="w-full min-h-[84px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-[15px] text-slate-900"
          />
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            data-testid="showcase-pin-submit-btn"
            disabled={pinSubmitting}
            className="min-h-[44px] rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 px-5 text-[15px] font-extrabold text-white cursor-pointer"
          >
            {pinSubmitting
              ? "저장 중..."
              : minimalBrokerMode
              ? "의견 저장하기"
              : "검수 허브에 의견 저장"}
          </button>
          {activePinTarget !== defaultTarget ? (
            <button
              type="button"
              onClick={onResetPinTarget}
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-4 text-[15px] font-bold text-slate-800 cursor-pointer"
            >
              대상을 전체 화면으로 되돌리기
            </button>
          ) : null}
        </div>

        {pinFeedback ? (
          <p
            data-testid="showcase-pin-feedback"
            className="text-[15px] font-bold text-emerald-800"
          >
            {pinFeedback}
          </p>
        ) : null}
      </form>

      {/* 현재 산출물에 등록된 3인 핀 미리보기 */}
      {casePins.length > 0 ? (
        <div
          data-testid="showcase-case-pins-list"
          className="border-t border-slate-200 pt-4 space-y-2"
        >
          <h4 className="text-[15px] font-extrabold text-slate-900">
            📌 이 산출물({ctx.activeScenario.id})에 등록된 의견 ({casePins.length}건)
          </h4>
          <ul className="space-y-2">
            {casePins.slice(0, 8).map((p) => (
              <li
                key={p.id}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[14px] space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-900">
                    {p.targetLabel}
                  </span>
                  <span className="text-[12px] font-bold text-slate-600">
                    {p.reviewerName || p.reviewerId || p.authorRole || "검수자"}
                    {p.reasonCategory ? ` · ${p.reasonCategory}` : ""}
                  </span>
                </div>
                {p.originalText || p.suggestedText ? (
                  <p className="text-indigo-950 font-semibold">
                    “{p.originalText || "-"}” → “{p.suggestedText || "-"}”
                  </p>
                ) : null}
                <p className="text-slate-800">{p.note}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
