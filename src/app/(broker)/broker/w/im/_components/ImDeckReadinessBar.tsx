"use client";

import React from "react";

export interface ImDeckReadinessBarProps {
  address: string;
  askingPriceManwon: number;
  gfaSqm: string;
  landAreaSqm: string;
  hasRentRollRow: boolean;
  photoCount: number;
  onFocusEditorUnit?: (unitId: string) => void;
  trailingSlot?: React.ReactNode;
}

interface ReadinessItem {
  key: "address" | "price" | "area" | "rentroll" | "photos";
  label: string;
  ready: boolean;
  unitId: string;
}

/**
 * IM 미리보기 상단에 5대 핵심 항목(주소·매매가·면적·임대현황·현장사진) 준비도를 3초 만에 보여주고
 * 비어 있는 칩을 누르면 해당 입력칸으로 즉시 점프하는 바.
 */
export function ImDeckReadinessBar({
  address,
  askingPriceManwon,
  gfaSqm,
  landAreaSqm,
  hasRentRollRow,
  photoCount,
  onFocusEditorUnit,
  trailingSlot,
}: ImDeckReadinessBarProps) {
  const gfaVal = Number(String(gfaSqm ?? "").replace(/[^0-9.]/g, ""));
  const landVal = Number(String(landAreaSqm ?? "").replace(/[^0-9.]/g, ""));

  const items: readonly ReadinessItem[] = [
    {
      key: "address",
      label: "주소",
      ready: Boolean(address.trim()),
      unitId: "im-unit-address",
    },
    {
      key: "price",
      label: "매매가",
      ready: Number.isFinite(askingPriceManwon) && askingPriceManwon > 0,
      unitId: "im-unit-price",
    },
    {
      key: "area",
      label: "면적",
      ready: (Number.isFinite(gfaVal) && gfaVal > 0) || (Number.isFinite(landVal) && landVal > 0),
      unitId: "im-unit-building",
    },
    {
      key: "rentroll",
      label: "임대현황",
      ready: hasRentRollRow,
      unitId: "im-unit-rentroll",
    },
    {
      key: "photos",
      label: "현장사진",
      ready: photoCount > 0,
      unitId: "im-unit-photos",
    },
  ];

  const readyCount = items.filter((item) => item.ready).length;
  const allReady = readyCount === items.length;

  return (
    <div
      data-testid="im-deck-readiness-bar"
      className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 space-y-1.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 min-h-[34px]">
        <div className="flex items-center gap-1.5">
          <span className="text-sm font-bold text-[#1D1D1F]">
            준비도
          </span>
          <span
            data-testid="im-deck-readiness-count"
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-sm font-bold ${
              allReady
                ? "bg-emerald-50 text-[#047857] border border-emerald-200"
                : "bg-amber-50 text-amber-950 border border-amber-200"
            }`}
          >
            {readyCount}/5 채워짐
          </span>
        </div>
        {trailingSlot && <div className="shrink-0">{trailingSlot}</div>}
      </div>

      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            data-testid={`im-readiness-chip-${item.key}`}
            onClick={() => onFocusEditorUnit?.(item.unitId)}
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-md border px-2.5 py-1 text-sm font-bold whitespace-nowrap transition cursor-pointer ${
              item.ready
                ? "border-[#CBD5E1] bg-[#F8FAFC] text-[#334155] hover:bg-[#F1F5F9]"
                : "border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100"
            }`}
          >
            <span aria-hidden="true" className={item.ready ? "text-[#047857]" : "text-[#B45309]"}>
              {item.ready ? "✓" : "+"}
            </span>
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
