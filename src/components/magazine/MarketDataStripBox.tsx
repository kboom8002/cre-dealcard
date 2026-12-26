import React from "react";
import type { MarketDataStripV12 } from "@/domain/magazine/v11/market-data-strip";

export function MarketDataStripBox({
  strip,
}: {
  strip: MarketDataStripV12 | null | undefined;
}) {
  if (!strip || !Array.isArray(strip.rows) || strip.rows.length === 0) {
    return null;
  }

  return (
    <section
      data-testid="market-data-strip-v12"
      aria-label={`${strip.regionLabel} 핵심 시황 지표`}
      className="rounded-2xl border border-slate-300 bg-white px-4 sm:px-5 py-4 space-y-2.5 break-keep tabular-nums"
      style={{ wordBreak: "keep-all" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
        <h3 className="text-[15px] font-extrabold text-slate-900">
          {strip.regionLabel} 실거래 · 공실 · 조달 기준선
        </h3>
      </div>

      <dl className="divide-y divide-slate-200/90 text-sm">
        {strip.rows.map((row) => {
          const splitMetricSegments = String(row.primaryValue || "")
            .split(/\s+·\s+/)
            .map((s) => s.trim())
            .filter(Boolean);
          const hasMultiSubRows = splitMetricSegments.length >= 2 && row.kind === "financing";
          return (
            <div key={row.kind} className="py-3 first:pt-1 last:pb-1 space-y-1.5">
              {hasMultiSubRows ? (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-[14px] font-bold text-slate-600">{row.label}</dt>
                    <span className="text-[14px] font-medium text-slate-500 tabular-nums">
                      {row.asOfBadge}
                    </span>
                  </div>
                  <dd className="space-y-1.5 pt-0.5">
                    {splitMetricSegments.map((seg, sIdx) => {
                      const m = seg.match(/^(.+?)\s+(연\s*[\d.]+%|[+-]?[\d.,]+%p?)(?:\s*(\([^)]+\)))?$/);
                      if (m) {
                        return (
                          <div key={sIdx} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
                            <span className="text-[15px] font-semibold text-slate-800">
                              {m[1]}
                              {m[3] ? <span className="ml-1 text-[14px] font-normal text-slate-500">{m[3]}</span> : null}
                            </span>
                            <strong className="text-[17px] font-extrabold text-slate-950 text-right tabular-nums whitespace-nowrap">
                              {m[2]}
                            </strong>
                          </div>
                        );
                      }
                      return (
                        <div key={sIdx} className="text-[15.5px] font-extrabold text-slate-950 text-right tabular-nums">
                          {seg}
                        </div>
                      );
                    })}
                  </dd>
                </>
              ) : String(row.primaryValue || "").length > 16 ? (
                <div className="space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                    <dt className="text-[15px] font-bold text-slate-800">{row.label}</dt>
                    <span className="text-[14px] font-medium text-slate-500 tabular-nums">
                      {row.asOfBadge}
                    </span>
                  </div>
                  <dd className="text-[16.5px] sm:text-[17px] font-extrabold text-slate-950 leading-snug break-keep tabular-nums">
                    {row.primaryValue}
                  </dd>
                </div>
              ) : (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5">
                  <div className="min-w-0">
                    <dt className="text-[15px] font-bold text-slate-800">{row.label}</dt>
                    <span className="block text-[14px] font-normal text-slate-500 tabular-nums">
                      {row.asOfBadge}
                    </span>
                  </div>
                  <dd className="text-[17px] font-extrabold text-slate-950 text-right leading-snug tabular-nums whitespace-nowrap">
                    {row.primaryValue}
                  </dd>
                </div>
              )}
              {row.secondaryDetail && (
                <p className="text-[14px] text-slate-600 leading-snug tabular-nums">
                  {row.secondaryDetail}
                </p>
              )}
              {row.provisionalBadge && (
                <p className="text-[14px] font-semibold text-amber-900 leading-snug tabular-nums">
                  · {row.provisionalBadge} (계약 후 30일 신고기한 미경과 잠정치)
                </p>
              )}
            </div>
          );
        })}
      </dl>

      <p className="border-t border-slate-200 pt-2.5 text-[14px] text-slate-500 leading-snug">
        {strip.sourceCaption}
      </p>
    </section>
  );
}
