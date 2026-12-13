"use client";

import React, { useState } from "react";

export interface MonthlySecondaryChartToggleProps {
  title: string;
  compactHint?: string;
  children: React.ReactNode;
}

/**
 * 360px 모바일 뷰어에서 2번째 월간 통계 차트를 접어 두고,
 * 사용자가 열거나 닫은 토글 상태를 리렌더 간에 유지한다.
 * 데스크톱(sm+)에서는 항상 펼침 상태를 유지하며, SSR HTML에는 카드 마크업이 항상 포함된다.
 */
export function MonthlySecondaryChartToggle({
  title,
  compactHint = "",
  children,
}: MonthlySecondaryChartToggleProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      data-testid="viewer-monthly-secondary-toggle-wrap"
      className="rounded-2xl border border-slate-300 bg-slate-50/90 px-3.5 py-3 sm:border-0 sm:bg-transparent sm:p-0"
    >
      <button
        type="button"
        data-testid="viewer-monthly-secondary-toggle-btn"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="sm:hidden w-full min-h-[44px] flex items-center justify-between gap-2 text-left text-sm font-extrabold text-slate-900 cursor-pointer"
      >
        <span className="break-keep">
          추가 참고 지표 {expanded ? "접기" : "펼쳐보기"} · {title}
          {compactHint}
        </span>
        <span aria-hidden="true" className="shrink-0 text-slate-600">
          {expanded ? "▴" : "▾"}
        </span>
      </button>
      <div className={expanded ? "pt-3 sm:pt-0" : "hidden sm:block"}>{children}</div>
    </div>
  );
}
