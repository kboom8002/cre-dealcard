"use client";

import React from "react";
import {
  BUILDER_OPTIONS,
  CRE_PROVIDER_LENS_META,
  FRONTIER_PROVIDERS,
  type BuilderOption,
  type FrontierCouncilReport,
  type FrontierProvider,
} from "@/lib/qa/frontier-council";

interface CouncilStepFeedInProps {
  rawFeed: Record<FrontierProvider, string>;
  builderOption: BuilderOption;
  activeReport: FrontierCouncilReport;
  onChangeFeed: (provider: FrontierProvider, value: string) => void;
  onChangeBuilder: (next: BuilderOption) => void;
  onLoadSampleFixture: () => void;
  onClearFeed: () => void;
  onRunServerPreview: () => void;
  canPreviewServer: boolean;
  isBusy: boolean;
}

export function CouncilStepFeedIn({
  rawFeed,
  builderOption,
  activeReport,
  onChangeFeed,
  onChangeBuilder,
  onLoadSampleFixture,
  onClearFeed,
  onRunServerPreview,
  canPreviewServer,
  isBusy,
}: CouncilStepFeedInProps) {
  const handleFileUpload = async (
    provider: FrontierProvider,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    onChangeFeed(provider, text);
    e.target.value = "";
  };

  return (
    <section
      data-testid="council-step-feedin"
      className="bg-white rounded-2xl border-2 border-slate-900 p-6 shadow-xs space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-xs font-extrabold mb-1">
            Stage 1-B · 관용 파싱 · 3중 접지(CC-02) · 반동조 검증(CC-03)
          </span>
          <h2 className="text-lg font-black text-slate-950">
            ② 3사 웹앱 응답 원문 Feed-In &amp; 구현자 투표 배제(CC-01)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="council-load-sample-btn"
            onClick={onLoadSampleFixture}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-xs font-extrabold cursor-pointer transition"
          >
            🧪 내장 샘플 3사 응답 채우기
          </button>
          <button
            type="button"
            data-testid="council-clear-btn"
            onClick={onClearFeed}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold cursor-pointer transition"
          >
            초기화
          </button>
        </div>
      </div>

      {/* CC-01 Builder Exclusion Selector */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3">
        <span className="text-xs font-extrabold text-slate-800 mr-1">
          구현 모델 투표 배제(CC-01):
        </span>
        {BUILDER_OPTIONS.map((opt) => (
          <button
            key={opt}
            type="button"
            data-testid={`council-builder-${opt}`}
            onClick={() => onChangeBuilder(opt)}
            className={`px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer transition ${
              builderOption === opt
                ? "bg-slate-900 text-white"
                : "bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
            }`}
          >
            {opt === "none" ? "배제 없음 (2/3 합의)" : `${opt} 구현자 배제 (2/2 합의)`}
          </button>
        ))}
      </div>

      {/* Live Consensus Status Strip */}
      <div
        data-testid="council-status-strip"
        className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 rounded-xl bg-slate-900 text-white p-4 text-xs"
      >
        <div>
          <div className="text-slate-400 font-bold">유효 비평자 / 정족수</div>
          <div className="text-base font-black">
            {activeReport.eligibleCriticsCount}명 /{" "}
            {activeReport.requiredQuorum >= 99 ? "미충족" : `${activeReport.requiredQuorum}표`}
          </div>
        </div>
        <div>
          <div className="text-slate-400 font-bold">정족수 합의 클러스터</div>
          <div className="text-base font-black text-emerald-400" data-testid="council-consensus-count">
            {activeReport.totals.consensusCount}건
          </div>
        </div>
        <div>
          <div className="text-slate-400 font-bold">단독 발견 (소수 의견)</div>
          <div className="text-base font-black text-sky-300">
            {activeReport.totals.minorityCount}건
          </div>
        </div>
        <div>
          <div className="text-slate-400 font-bold">미접지 / 수치미접지 기각</div>
          <div className="text-base font-black text-amber-300">
            {activeReport.totals.rejectedUnanchored}건 / {activeReport.totals.rejectedNumeric}건
          </div>
        </div>
        <div>
          <div className="text-slate-400 font-bold">반동조 실격 / 과혹 경고</div>
          <div className="text-base font-black text-rose-300">
            {activeReport.totals.disqualifiedProviders.join(", ") || "없음"}
            {activeReport.totals.overHarshProviders.length > 0
              ? ` (과혹: ${activeReport.totals.overHarshProviders.join(",")})`
              : ""}
          </div>
        </div>
      </div>

      {/* 3 Provider Feed-In Slots */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {FRONTIER_PROVIDERS.map((prov) => {
          const lens = CRE_PROVIDER_LENS_META[prov];
          const st = activeReport.providers[prov];
          return (
            <div
              key={prov}
              className="rounded-xl border border-slate-300 p-4 space-y-2.5 bg-white"
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm font-black text-slate-950">
                  {lens.icon} {lens.displayName}
                </strong>
                <label className="text-xs font-bold text-indigo-700 hover:underline cursor-pointer">
                  파일 첨부(.md/.json)
                  <input
                    type="file"
                    accept=".txt,.md,.json"
                    data-testid={`council-feed-file-${prov}`}
                    onChange={(e) => void handleFileUpload(prov, e)}
                    className="hidden"
                  />
                </label>
              </div>

              <textarea
                rows={7}
                value={rawFeed[prov]}
                data-testid={`council-feed-input-${prov}`}
                onChange={(e) => onChangeFeed(prov, e.target.value)}
                placeholder={`${lens.displayName} 웹앱 응답 전체(인사말·코드블록 포함)를 그대로 붙여넣으세요...`}
                className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />

              <div className="text-[11px] font-bold text-slate-700 flex flex-wrap items-center justify-between gap-1">
                <span>
                  역할: <code>{st.role}</code>
                </span>
                {st.parseOk ? (
                  <span>
                    접지 {st.groundedFindings.length}/{st.submittedCount} · 대조군{" "}
                    {st.antiSycophancyPassed ? (
                      <strong className="text-emerald-700">PASS</strong>
                    ) : (
                      <strong className="text-rose-700">
                        실격({st.ncFailedIds.join(",")})
                      </strong>
                    )}
                  </span>
                ) : (
                  <span className="text-rose-700">
                    {st.parseErrorKo || "응답 대기 중"}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={!canPreviewServer || isBusy}
          data-testid="council-run-preview-btn"
          onClick={onRunServerPreview}
          className="min-h-[42px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-extrabold cursor-pointer transition disabled:opacity-50"
        >
          {isBusy ? "합성 중..." : "⚡ 서버 실측 신호 결합 미리보기 실행"}
        </button>
      </div>
    </section>
  );
}
