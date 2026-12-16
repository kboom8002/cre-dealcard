import React from "react";

export default function TrendsWorkspaceLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="시장동향 작업 공간을 불러오는 중입니다"
      className="min-h-screen w-full bg-[#F4F6FA] text-[#19253B] flex flex-col"
    >
      <header className="h-14 border-b border-slate-200 bg-white/95 px-4 sm:px-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center rounded-lg bg-[#F1EEFF] border border-[#CFBEF6] px-3 py-1 text-sm font-bold text-[#5032A9]">
            📈 시장동향
          </span>
          <span className="text-sm font-medium text-slate-600">
            권역별 공공 분석 자료를 불러오는 중입니다...
          </span>
        </div>
        <div aria-hidden="true" className="h-9 w-28 rounded-xl bg-slate-200/80 animate-pulse" />
      </header>
      <div
        aria-hidden="true"
        className="flex-1 grid grid-cols-1 xl:grid-cols-[310px_minmax(0,1fr)_390px] divide-y xl:divide-y-0 xl:divide-x divide-slate-200"
      >
        <section className="p-4 space-y-3 bg-white/75">
          <div className="h-11 w-full rounded-xl bg-slate-200/80 animate-pulse" />
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 animate-pulse">
              <div className="h-4 w-1/3 rounded bg-slate-200" />
              <div className="h-5 w-4/5 rounded bg-slate-100" />
            </div>
          ))}
        </section>
        <section className="p-6 space-y-4">
          <div className="h-8 w-2/3 rounded-xl bg-slate-200/80 animate-pulse" />
          <div className="h-48 w-full rounded-2xl bg-white border border-slate-200 animate-pulse" />
        </section>
        <section className="hidden xl:block p-5 space-y-3 bg-white/80">
          <div className="h-11 w-full rounded-xl bg-slate-200/80 animate-pulse" />
          <div className="h-44 w-full rounded-xl bg-slate-100 animate-pulse" />
        </section>
      </div>
    </div>
  );
}
