"use client";

import React from "react";

export interface ImDeckReadinessBarProps {
  address: string;
  askingPriceManwon: number;
  gfaSqm: string;
  landAreaSqm: string;
  hasRentRollRow: boolean;
  hasVerifiedRentRollAmounts?: boolean;
  confirmedUnitCount?: number;
  totalUnitCount?: number;
  unconfirmedUnitCount?: number;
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
  hasVerifiedRentRollAmounts,
  confirmedUnitCount,
  totalUnitCount,
  unconfirmedUnitCount,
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
  const hasUnconfirmedUnits = typeof unconfirmedUnitCount === "number" && unconfirmedUnitCount > 0;
  const showBasicInfoSplit = hasVerifiedRentRollAmounts === false || hasUnconfirmedUnits;

  return (
    <div
      data-testid="im-deck-readiness-bar"
      className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1.5"
    >
      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
        <span className="text-sm font-bold text-[#475569] shrink-0">필수 5칸 ·</span>
        <span
          data-testid="im-deck-readiness-count"
          className={`inline-flex items-center gap-1 text-sm font-extrabold shrink-0 ${
            allReady ? "text-[#047857]" : "text-[#92400E]"
          }`}
        >
          {showBasicInfoSplit ? `기본 정보 ${readyCount}/5` : `${readyCount}/5 채워짐`}
        </span>
        {showBasicInfoSplit && (
          <span
            data-testid="im-deck-readiness-unverified-rent"
            className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-sm font-bold text-amber-950 shrink-0"
          >
            {typeof confirmedUnitCount === "number" &&
            typeof totalUnitCount === "number" &&
            hasUnconfirmedUnits
              ? `계약 확인 ${confirmedUnitCount}/${totalUnitCount}호실 (미확인 ${unconfirmedUnitCount}호실)`
              : "임대차 금액 미확인"}
          </span>
        )}
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            data-testid={`im-readiness-chip-${item.key}`}
            onClick={() => onFocusEditorUnit?.(item.unitId)}
            className={`${
              item.ready ? "sr-only xl:hidden" : "inline-flex min-h-[44px]"
            } shrink-0 items-center gap-1 rounded-md border px-2.5 py-1 text-sm font-bold whitespace-nowrap transition cursor-pointer border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100`}
          >
            <span aria-hidden="true" className="text-[#B45309]">
              +
            </span>
            <span>{item.label}</span>
          </button>
        ))}
      </div>
      {trailingSlot && <div className="shrink-0">{trailingSlot}</div>}
    </div>
  );
}
