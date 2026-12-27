import React from "react";
import type { MarketDataStripV12 } from "@/domain/magazine/v11/market-data-strip";

function parseStripSubRows(
  kind: string,
  rawPrimary: string,
): Array<{ subLabel: string; subValue: string; subNote?: string }> {
  const clean = String(rawPrimary || "").trim();
  if (!clean) return [];
  const parts = clean
    .split(/\s+·\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (kind === "transactions") {
    if (parts.length === 1) {
      return [{ subLabel: "확정 거래 집계", subValue: parts[0]! }];
    }
    return parts.map((seg, idx) => {
      if (/^\d[\d,]*\s*건$/.test(seg)) {
        return { subLabel: "확정 거래 건수", subValue: seg };
      }
      const totalM = seg.match(/^총\s+(.+)$/);
      if (totalM) {
        return { subLabel: "확정 거래 총액", subValue: totalM[1]!.trim() };
      }
      const unitM = seg.match(/^((?:대지|연면적)\s*평당\s*(?:중앙값|범위))\s+(.+)$/);
      if (unitM) {
        return { subLabel: unitM[1]!.trim(), subValue: unitM[2]!.trim() };
      }
      return { subLabel: idx === 0 ? "확정 거래" : "세부 지표", subValue: seg };
    });
  }

  return parts.map((seg) => {
    const rateM = seg.match(
      /^(.+?)\s+(연\s*[\d.]+%|[+-]?[\d.,]+%p?|[\d.,]+\s*(?:만\s*원|억\s*원)(?:\/평)?)(?:\s*(\([^)]+\)))?$/,
    );
    if (rateM) {
      return {
        subLabel: rateM[1]!.trim(),
        subValue: rateM[2]!.trim(),
        ...(rateM[3] ? { subNote: rateM[3].trim() } : {}),
      };
    }
    return {
      subLabel: kind === "vacancy" ? "상가 공실률" : "기준 지표",
      subValue: seg,
    };
  });
}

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
          const subRows = parseStripSubRows(row.kind, row.primaryValue);
          return (
            <div key={row.kind} className="py-3 first:pt-1 last:pb-1 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                <dt className="text-[14.5px] font-extrabold text-slate-700">{row.label}</dt>
                <span className="text-[14px] font-medium text-slate-500 tabular-nums whitespace-nowrap">
                  {row.asOfBadge}
                </span>
              </div>
              <dd className="space-y-1 pt-0.5">
                {subRows.map((sr, sIdx) => (
                  <div
                    key={sIdx}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3"
                  >
                    <span className="text-[15px] font-medium text-slate-700">
                      {sr.subLabel}
                      {sr.subNote ? (
                        <span className="ml-1 text-[14px] font-normal text-slate-500">
                          {sr.subNote}
                        </span>
                      ) : null}
                    </span>
                    <strong className="text-[17.5px] font-extrabold text-slate-950 text-right leading-snug tabular-nums whitespace-nowrap">
                      {sr.subValue}
                    </strong>
                  </div>
                ))}
              </dd>
              {row.secondaryDetail && (
                <p className="text-[14px] text-slate-600 leading-snug tabular-nums">
                  {row.secondaryDetail}
                </p>
              )}
              {row.provisionalBadge && (
                <p className="border-l-2 border-amber-400 pl-2.5 text-[14px] font-medium text-[#92400E] leading-snug tabular-nums">
                  {row.provisionalBadge} (계약 후 30일 신고기한 미경과 잠정치)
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
