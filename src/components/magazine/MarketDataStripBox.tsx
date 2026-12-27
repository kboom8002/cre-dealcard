import React from "react";
import type { MarketDataStripV12 } from "@/domain/magazine/v11/market-data-strip";

interface ParsedStripSubRow {
  subLabel: string;
  subValue: string;
  subNote?: string;
  rangeEndpoints?: readonly [
    { name: string; val: string },
    { name: string; val: string },
  ];
}

function parseStripSubRows(
  kind: string,
  rawPrimary: string,
): ParsedStripSubRow[] {
  const clean = String(rawPrimary || "").trim();
  if (!clean) return [];
  const parts = clean
    .split(/\s+·\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (kind === "transactions") {
    if (parts.length === 1) {
      const only = parts[0]!;
      return [
        {
          subLabel: "확정 30일 신고 완료분",
          subValue: only,
          ...(/^거래\s*없음$/.test(only) ? { subNote: "(확정 기간 0건)" } : {}),
        },
      ];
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
    const rangeM = seg.match(
      /^([^\d~]+?)\s+(\d+(?:\.\d+)?%)\s*~\s*([^\d~]+?)\s+(\d+(?:\.\d+)?%)$/,
    );
    if (rangeM) {
      const leftName = rangeM[1]!.trim();
      const leftVal = rangeM[2]!.trim();
      const rightName = rangeM[3]!.trim();
      const rightVal = rangeM[4]!.trim();
      return {
        subLabel: "권역 내 상권 범위",
        subValue: `${leftName} ${leftVal} ~ ${rightName} ${rightVal}`,
        rangeEndpoints: [
          { name: leftName, val: leftVal },
          { name: rightName, val: rightVal },
        ] as const,
      };
    }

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
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <h3 className="text-[16px] font-extrabold text-[#0F172A]">
          {strip.regionLabel} 실거래 · 공실 · 조달 기준선
        </h3>
      </div>

      <dl className="divide-y divide-slate-200 text-sm">
        {strip.rows.map((row) => {
          const subRows = parseStripSubRows(row.kind, row.primaryValue);
          return (
            <div key={row.kind} className="py-3.5 first:pt-1.5 last:pb-1 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <dt className="text-[15.5px] font-extrabold text-[#0F172A]">{row.label}</dt>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[14px] font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                  {row.asOfBadge}
                </span>
              </div>
              <dd className="space-y-1.5 pt-0.5">
                {subRows.map((sr, sIdx) =>
                  sr.rangeEndpoints ? (
                    <div key={sIdx} className="space-y-1">
                      <span className="block text-[14px] font-semibold text-slate-600">
                        {sr.subLabel}
                      </span>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 rounded-lg bg-slate-50/90 px-2.5 py-1.5 tabular-nums">
                        <span className="whitespace-nowrap text-[15px]">
                          <span className="font-semibold text-slate-700">{sr.rangeEndpoints[0].name}</span>{" "}
                          <strong className="text-[17px] font-extrabold text-slate-950">
                            {sr.rangeEndpoints[0].val}
                          </strong>
                        </span>
                        <span aria-hidden="true" className="text-[15px] font-bold text-slate-400">
                          ~
                        </span>
                        <span className="whitespace-nowrap text-[15px]">
                          <span className="font-semibold text-slate-700">{sr.rangeEndpoints[1].name}</span>{" "}
                          <strong className="text-[17px] font-extrabold text-slate-950">
                            {sr.rangeEndpoints[1].val}
                          </strong>
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div
                      key={sIdx}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3"
                    >
                      <span className="text-[15px] font-medium text-slate-700">
                        {sr.subLabel}
                        {sr.subNote ? (
                          <span className="ml-1 text-[14px] font-normal text-slate-600 whitespace-nowrap">
                            {sr.subNote}
                          </span>
                        ) : null}
                      </span>
                      <strong className="text-[17.5px] font-extrabold text-slate-950 text-right leading-snug tabular-nums whitespace-nowrap">
                        {sr.subValue}
                      </strong>
                    </div>
                  ),
                )}
              </dd>
              {row.secondaryDetail && (
                <p className="text-[14px] text-slate-700 leading-snug tabular-nums">
                  {row.secondaryDetail}
                </p>
              )}
              {row.provisionalBadge && (
                <div className="mt-1 rounded-lg border border-amber-200 bg-[#FFFBEB] px-2.5 py-1.5 text-[14px] font-semibold text-[#92400E] leading-snug tabular-nums">
                  {row.provisionalBadge} (계약 후 30일 신고기한 미경과 잠정치)
                </div>
              )}
            </div>
          );
        })}
      </dl>

      <p className="border-t border-slate-200 pt-2.5 text-[14px] text-slate-600 leading-snug">
        {strip.sourceCaption}
      </p>
    </section>
  );
}
