"use client";

import React, { useMemo, useState } from "react";
import type { ShowcaseCategory } from "@/lib/qa/output-showcase-scenarios";
import {
  renderTriadSummaryMarkdown,
  type ShowcasePinItemV6,
  type TriadComparisonReport,
  type TriadScenarioRow,
} from "@/lib/qa/showcase-multi-critique-schema";

export interface ShowcaseTriadSummaryDrawerProps {
  open: boolean;
  onClose: () => void;
  report: TriadComparisonReport;
  pins: ShowcasePinItemV6[];
  loading: boolean;
  onRefresh: () => void;
  onJumpToScenario: (caseId: string, category: ShowcaseCategory) => void;
}

type TriadFilterMode = "all" | "action_needed" | "newsletter" | "dealcard" | "im";

function renderReviewerCell(
  cell: TriadScenarioRow["byReviewer"]["broker"]
): React.ReactNode {
  if (!cell.status && cell.average === null) {
    return <span className="text-slate-400 font-semibold">미입력</span>;
  }
  const badgeColor =
    cell.status === "PASS"
      ? "bg-emerald-100 text-emerald-900"
      : cell.status === "FAIL"
      ? "bg-rose-100 text-rose-900"
      : cell.status === "NEEDS_POLISH"
      ? "bg-amber-100 text-amber-900"
      : "bg-slate-100 text-slate-800";
  const statusShort =
    cell.status === "PASS"
      ? "PASS"
      : cell.status === "FAIL"
      ? "FAIL"
      : cell.status === "NEEDS_POLISH"
      ? "손질"
      : "채점중";

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <span className={`rounded-md px-2 py-0.5 text-[12px] font-extrabold ${badgeColor}`}>
        {statusShort}
      </span>
      {cell.average !== null ? (
        <span className="text-[13px] font-extrabold text-slate-900">
          {cell.average.toFixed(1)}점
        </span>
      ) : null}
    </div>
  );
}

export function ShowcaseTriadSummaryDrawer({
  open,
  onClose,
  report,
  pins,
  loading,
  onRefresh,
  onJumpToScenario,
}: ShowcaseTriadSummaryDrawerProps) {
  const [filterMode, setFilterMode] = useState<TriadFilterMode>("all");
  const [copyFeedback, setCopyFeedback] = useState<string>("");

  const filteredRows = useMemo(() => {
    return report.rows.filter((r) => {
      if (filterMode === "action_needed") {
        return (
          r.priorityTier === "P0_BROKER_VETO_OR_FAIL" ||
          r.priorityTier === "P1_DISAGREEMENT_OR_LOW" ||
          r.priorityTier === "P2_MINOR_POLISH"
        );
      }
      if (
        filterMode === "newsletter" ||
        filterMode === "dealcard" ||
        filterMode === "im"
      ) {
        return r.category === filterMode;
      }
      return true;
    });
  }, [report.rows, filterMode]);

  if (!open) return null;

  const handleCopyMarkdown = async () => {
    const md = renderTriadSummaryMarkdown(report, pins);
    try {
      await navigator.clipboard.writeText(md);
      setCopyFeedback("3인 종합 마크다운 리포트를 클립보드에 복사했습니다.");
    } catch {
      setCopyFeedback("복사에 실패했습니다. JSON 내려받기를 이용해 주세요.");
    }
  };

  const handleDownloadJson = () => {
    const payload = JSON.stringify({ report, pins }, null, 2);
    const blob = new Blob([payload], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `credeal-triad-showcase-report-${report.generatedAt.slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <section
      data-testid="showcase-triad-summary-board"
      className="rounded-2xl border-2 border-slate-900 bg-white p-4 sm:p-6 shadow-xl space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <span className="inline-flex items-center rounded-lg bg-slate-900 px-2.5 py-1 text-[12px] font-extrabold text-white">
            3인 다면 품평 합의 · 이견(Δ) 매트릭스
          </span>
          <h2 className="mt-1.5 text-xl font-extrabold text-slate-900">
            기획자 2인 + 현업 중개인 1인 산출물·카피 종합 비교 보드
          </h2>
          <p className="mt-0.5 text-[14px] text-slate-700">
            중개인이 FAIL 또는 2점 이하를 부여한 항목은 기획자 점수와 무관하게{" "}
            <strong className="text-rose-800">🚨 P0(중개인 직권 수선)</strong>으로 최우선 배치됩니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="triad-refresh-btn"
            onClick={onRefresh}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3.5 text-[14px] font-extrabold text-slate-900 cursor-pointer"
          >
            {loading ? "불러오는 중..." : "🔄 서버 최신 취합"}
          </button>
          <button
            type="button"
            data-testid="triad-copy-markdown-btn"
            onClick={() => void handleCopyMarkdown()}
            className="min-h-[44px] rounded-xl bg-indigo-700 hover:bg-indigo-800 px-3.5 text-[14px] font-extrabold text-white cursor-pointer"
          >
            📋 마크다운 복사
          </button>
          <button
            type="button"
            data-testid="triad-download-json-btn"
            onClick={handleDownloadJson}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3.5 text-[14px] font-extrabold text-slate-900 cursor-pointer"
          >
            💾 JSON 저장
          </button>
          <button
            type="button"
            data-testid="triad-close-btn"
            onClick={onClose}
            className="min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 px-4 text-[14px] font-extrabold text-white cursor-pointer"
          >
            닫기 ✕
          </button>
        </div>
      </div>

      {copyFeedback ? (
        <p className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-[14px] font-bold text-emerald-900">
          {copyFeedback}
        </p>
      ) : null}

      {/* 상단 4대 요약 카드 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5">
          <p className="text-[13px] font-bold text-rose-900">
            🚨 P0 직권수선 · FAIL
          </p>
          <p
            data-testid="triad-tier-p0-count"
            className="mt-1 text-2xl font-extrabold text-rose-950"
          >
            {report.countsByTier.P0_BROKER_VETO_OR_FAIL}건
          </p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
          <p className="text-[13px] font-bold text-amber-900">
            ⚠️ P1 시각차(|Δ|≥1.2)·저점
          </p>
          <p
            data-testid="triad-tier-p1-count"
            className="mt-1 text-2xl font-extrabold text-amber-950"
          >
            {report.countsByTier.P1_DISAGREEMENT_OR_LOW}건
          </p>
        </div>
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3.5">
          <p className="text-[13px] font-bold text-indigo-900">
            ✏️ 카피 빨간펜 · 의견 핀
          </p>
          <p className="mt-1 text-2xl font-extrabold text-indigo-950">
            {report.totalRedpens}건{" "}
            <span className="text-[14px] font-bold text-indigo-800">
              (전체 {report.totalPins}건)
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
          <p className="text-[13px] font-bold text-emerald-900">
            ✅ 3인 진행률 (22종 기준)
          </p>
          <p className="mt-1 text-[14px] font-extrabold text-emerald-950 leading-snug">
            기획1 {report.reviewerCompletedCounts.planner1}/22 · 기획2{" "}
            {report.reviewerCompletedCounts.planner2}/22 · 중개{" "}
            {report.reviewerCompletedCounts.broker}/22
          </p>
        </div>
      </div>

      {/* 산출물군별 5대 축 평균 비교 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {report.categorySummaries.map((cat) => (
          <div
            key={cat.category}
            className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2"
          >
            <p className="text-[15px] font-extrabold text-slate-900">
              {cat.label} · 측면별 평균
            </p>
            <div className="space-y-1.5">
              {cat.axisAverages.map((ax) => (
                <div
                  key={ax.axisId}
                  className="flex items-center justify-between gap-2 text-[13px]"
                >
                  <span className="font-bold text-slate-800">{ax.shortLabel}</span>
                  <span className="font-semibold text-slate-700">
                    기획{" "}
                    <strong>
                      {ax.plannerAvg !== null ? ax.plannerAvg.toFixed(1) : "-"}
                    </strong>{" "}
                    vs 중개{" "}
                    <strong className="text-emerald-900">
                      {ax.brokerAvg !== null ? ax.brokerAvg.toFixed(1) : "-"}
                    </strong>
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* 필터 탭 */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: "all", label: "전체 22종" },
            { id: "action_needed", label: "수선·다듬기 대상만" },
            { id: "newsletter", label: "뉴스레터 6종" },
            { id: "dealcard", label: "딜카드 8종" },
            { id: "im", label: "모바일·PPTX IM 8종" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilterMode(tab.id)}
            className={`min-h-[40px] rounded-xl border px-3.5 text-[14px] font-extrabold cursor-pointer ${
              filterMode === tab.id
                ? "border-slate-900 bg-slate-900 text-white"
                : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 산출물별 3인 비교 테이블 */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left border-collapse text-[14px]">
          <thead>
            <tr className="bg-slate-100 border-b border-slate-200 text-slate-800">
              <th className="py-2.5 px-3 font-extrabold">우선순위</th>
              <th className="py-2.5 px-3 font-extrabold">산출물</th>
              <th className="py-2.5 px-3 font-extrabold">
                ✍️ {report.reviewerNames.planner1}
              </th>
              <th className="py-2.5 px-3 font-extrabold">
                📐 {report.reviewerNames.planner2}
              </th>
              <th className="py-2.5 px-3 font-extrabold">
                👔 {report.reviewerNames.broker}
              </th>
              <th className="py-2.5 px-3 font-extrabold">편차(중-기)</th>
              <th className="py-2.5 px-3 font-extrabold">첨삭</th>
              <th className="py-2.5 px-3 font-extrabold">바로가기</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {filteredRows.map((row) => {
              const tierChip =
                row.priorityTier === "P0_BROKER_VETO_OR_FAIL" ? (
                  <span className="inline-flex rounded-lg bg-rose-100 px-2.5 py-1 text-[12px] font-extrabold text-rose-950">
                    {row.brokerVeto ? "🚨 P0 중개인직권" : "🚫 P0 FAIL"}
                  </span>
                ) : row.priorityTier === "P1_DISAGREEMENT_OR_LOW" ? (
                  <span className="inline-flex rounded-lg bg-amber-100 px-2.5 py-1 text-[12px] font-extrabold text-amber-950">
                    ⚠️ P1 이견·보완
                  </span>
                ) : row.priorityTier === "P2_MINOR_POLISH" ? (
                  <span className="inline-flex rounded-lg bg-indigo-100 px-2.5 py-1 text-[12px] font-extrabold text-indigo-950">
                    🛠️ P2 다듬기
                  </span>
                ) : row.priorityTier === "PASS_READY" ? (
                  <span className="inline-flex rounded-lg bg-emerald-100 px-2.5 py-1 text-[12px] font-extrabold text-emerald-950">
                    ✅ PASS
                  </span>
                ) : (
                  <span className="inline-flex rounded-lg bg-slate-100 px-2.5 py-1 text-[12px] font-bold text-slate-600">
                    ⏳ 미검수
                  </span>
                );

              return (
                <tr
                  key={row.caseId}
                  data-testid={`triad-row-${row.caseId}`}
                  className="hover:bg-slate-50"
                >
                  <td className="py-2.5 px-3 whitespace-nowrap">{tierChip}</td>
                  <td className="py-2.5 px-3">
                    <div className="font-extrabold text-slate-900">
                      {row.caseId} · {row.title}
                    </div>
                    <div className="text-[12px] font-semibold text-slate-600">
                      {row.postureOrCadenceLabel}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {renderReviewerCell(row.byReviewer.planner1)}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {renderReviewerCell(row.byReviewer.planner2)}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {renderReviewerCell(row.byReviewer.broker)}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap font-extrabold">
                    {row.deltaBrokerVsPlanners !== null ? (
                      <span
                        className={
                          row.deltaBrokerVsPlanners <= -1.2
                            ? "text-rose-800"
                            : row.deltaBrokerVsPlanners >= 1.2
                            ? "text-indigo-800"
                            : "text-slate-700"
                        }
                      >
                        {row.deltaBrokerVsPlanners > 0 ? "+" : ""}
                        {row.deltaBrokerVsPlanners.toFixed(1)}
                      </span>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-[13px] font-bold text-slate-800">
                    {row.pinCount > 0 ? `${row.pinCount}건` : "-"}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToScenario(row.caseId, row.category);
                        onClose();
                      }}
                      className="min-h-[38px] rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-3 text-[13px] font-extrabold text-slate-900 cursor-pointer"
                    >
                      열기 →
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
