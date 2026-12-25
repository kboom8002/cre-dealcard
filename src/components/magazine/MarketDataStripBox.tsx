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
      className="rounded-2xl border border-slate-300 bg-slate-50/90 px-4 py-3.5 space-y-2.5 break-keep"
      style={{ wordBreak: "keep-all" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
        <h3 className="text-sm font-extrabold text-slate-900">
          {strip.regionLabel} 실거래 · 공실 · 조달 기준선
        </h3>
      </div>

      <dl className="divide-y divide-slate-200/80 text-sm">
        {strip.rows.map((row) => (
          <div key={row.kind} className="py-2 first:pt-0.5 last:pb-0.5 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <dt className="font-extrabold text-slate-800">{row.label}</dt>
              <span className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-sm font-semibold text-slate-700 tabular-nums">
                {row.asOfBadge}
              </span>
            </div>
            <dd className="font-bold text-slate-950 leading-snug tabular-nums">
              {row.primaryValue}
            </dd>
            {row.secondaryDetail && (
              <p className="text-sm text-slate-700 leading-snug tabular-nums">
                {row.secondaryDetail}
              </p>
            )}
            {row.provisionalBadge && (
              <p className="text-sm font-semibold text-amber-900 leading-snug tabular-nums">
                · {row.provisionalBadge} (계약 후 30일 신고기한 미경과 잠정치)
              </p>
            )}
          </div>
        ))}
      </dl>

      <p className="border-t border-slate-200 pt-2 text-sm text-slate-600 leading-snug">
        {strip.sourceCaption}
      </p>
    </section>
  );
}
