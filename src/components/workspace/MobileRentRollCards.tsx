"use client";

import React, { useState, useEffect, useRef } from "react";
import type { RentRollRowItem, RentRollStatus } from "@/lib/rent-roll/tsv-parser";
import {
  formatKoreanCurrencyReadout,
  parseManwonAmount,
  parseManwonCellInput,
} from "@/lib/rent-roll/tsv-parser";
import {
  resolveEffectiveRentRollStatus,
  resolveRentRollRowAmountState,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import { parseLeaseExpiryDate } from "@/lib/rent-roll/date-parser";
import { PYEONG_TO_SQM_V15 } from "@/domain/building/mobile-im/rentroll-meta";

export function parseManwonCellValue(raw: string | number): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 10) / 10 : 0;
  }
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return 0;

  if (trimmed.includes("억")) {
    return parseManwonAmount(trimmed).manwon;
  }
  if (trimmed.includes("원") && !trimmed.includes("만")) {
    const digits = trimmed.replace(/[^0-9.]/g, "");
    const krw = parseFloat(digits);
    return Number.isFinite(krw) && krw > 0 ? Math.round((krw / 10000) * 10) / 10 : 0;
  }

  const cleaned = trimmed.replace(/,/g, "").replace(/만\s*원?$/g, "").trim();
  const num = parseFloat(cleaned);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 10) / 10 : 0;
}

export function parseAreaCellValue(
  raw: string | number,
  defaultUnit: "sqm" | "pyeong" = "sqm",
): number | undefined {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return undefined;
    const sqm = defaultUnit === "pyeong" ? raw * PYEONG_TO_SQM_V15 : raw;
    return Math.round(sqm * 100) / 100;
  }
  const rawStr = String(raw ?? "").trim();
  if (!rawStr) return undefined;
  const explicitPyeong = /평|\bpy\b/i.test(rawStr);
  const explicitSqm = /㎡|m²|m2/i.test(rawStr);
  const usePyeong = explicitPyeong || (!explicitSqm && defaultUnit === "pyeong");
  const cleaned = rawStr.replace(/,/g, "").replace(/㎡|m²|m2|평|py|\s/gi, "").trim();
  if (!cleaned) return undefined;
  const num = parseFloat(cleaned);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const sqm = usePyeong ? num * PYEONG_TO_SQM_V15 : num;
  return Math.round(sqm * 100) / 100;
}

export function formatAreaValueForDisplay(
  areaSqm: number | undefined,
  unit: "sqm" | "pyeong",
): string {
  if (typeof areaSqm !== "number" || !Number.isFinite(areaSqm) || areaSqm <= 0) return "";
  if (unit === "pyeong") {
    return String(Math.round((areaSqm / PYEONG_TO_SQM_V15) * 10) / 10);
  }
  return String(areaSqm);
}

export interface MobileRentRollFocusRequest {
  nonce: number;
  rowId?: string | null;
  rowIndex?: number | null;
  target: "card" | "deposit";
}

export interface MobileRentRollCardsProps {
  rows: RentRollRowItem[];
  onChange: (rows: RentRollRowItem[]) => void;
  onAddFloor?: () => void;
  onRequestDeleteRow?: (rowId: string | undefined, rowIndex: number) => void;
  activeRowId?: string | null;
  onActiveRowChange?: (rowId: string | null) => void;
  focusRequest?: MobileRentRollFocusRequest | null;
  undoBannerSlot?: React.ReactNode;
  areaDisplayUnit?: "sqm" | "pyeong";
  className?: string;
}

export function MobileRentRollCards({
  rows,
  onChange,
  onAddFloor,
  onRequestDeleteRow,
  activeRowId = null,
  onActiveRowChange,
  focusRequest = null,
  undoBannerSlot,
  areaDisplayUnit = "sqm",
  className = "",
}: MobileRentRollCardsProps) {
  const [activeFloorIndex, setActiveFloorIndex] = useState<number>(0);
  const [cellDraft, setCellDraft] = useState<{ key: string; value: string } | null>(null);
  const [isCountHelpOpen, setIsCountHelpOpen] = useState<boolean>(false);
  const [focusTick, setFocusTick] = useState<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const prevNonVacantRef = useRef<Record<string, { use: string; tenantName?: string }>>({});
  const lastHandledNonceRef = useRef<number | null>(null);
  const pendingDomFocusRef = useRef<{
    rowIdx: number;
    rowId: string | null;
    target: "card" | "deposit";
  } | null>(null);

  const safeFloorIndex = rows.length > 0 ? Math.min(activeFloorIndex, rows.length - 1) : 0;

  useEffect(() => {
    if (!activeRowId) return;
    const idx = rows.findIndex((r) => r.id === activeRowId);
    if (idx >= 0 && idx !== safeFloorIndex) {
      setActiveFloorIndex(idx);
    }
  }, [activeRowId, rows, safeFloorIndex]);

  useEffect(() => {
    if (!focusRequest || focusRequest.nonce === lastHandledNonceRef.current) return;
    lastHandledNonceRef.current = focusRequest.nonce;
    const byIdIdx = focusRequest.rowId
      ? rows.findIndex((r) => r.id === focusRequest.rowId)
      : -1;
    const resolvedIdx =
      byIdIdx >= 0
        ? byIdIdx
        : typeof focusRequest.rowIndex === "number" &&
          focusRequest.rowIndex >= 0 &&
          focusRequest.rowIndex < rows.length
        ? focusRequest.rowIndex
        : -1;
    if (resolvedIdx >= 0) {
      setCellDraft(null);
      setActiveFloorIndex(resolvedIdx);
      pendingDomFocusRef.current = {
        rowIdx: resolvedIdx,
        rowId: rows[resolvedIdx]?.id ?? null,
        target: focusRequest.target,
      };
      setFocusTick((t) => t + 1);
    }
  }, [focusRequest, rows]);

  useEffect(() => {
    const pending = pendingDomFocusRef.current;
    if (!pending || !containerRef.current) return;
    const targetIdx = pending.rowId
      ? rows.findIndex((r) => r.id === pending.rowId)
      : pending.rowIdx;
    const effectiveIdx = targetIdx >= 0 ? targetIdx : pending.rowIdx;
    if (effectiveIdx !== safeFloorIndex) return;

    pendingDomFocusRef.current = null;
    if (pending.target === "deposit") {
      const depInput = containerRef.current.querySelector<HTMLInputElement>(
        '[data-testid="mobile-rr-deposit-input"]'
      );
      if (depInput && !depInput.disabled) {
        depInput.scrollIntoView?.({ block: "nearest" });
        depInput.focus();
        depInput.select?.();
        return;
      }
    }
    const tabSelector = pending.rowId
      ? `[data-testid="mobile-rr-floor-tab-${pending.rowId}"]`
      : `[data-testid="mobile-rr-floor-tab-${effectiveIdx}"]`;
    const tabBtn = containerRef.current.querySelector<HTMLButtonElement>(tabSelector);
    if (tabBtn) {
      tabBtn.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      tabBtn.focus();
    }
  }, [safeFloorIndex, rows, focusTick]);

  const handleUpdateRow = (index: number, patch: Partial<RentRollRowItem>) => {
    if (index < 0 || index >= rows.length) return;
    const next = [...rows];
    next[index] = { ...next[index], ...patch };
    onChange(next);
  };

  const handleStatusChange = (index: number, status: RentRollStatus) => {
    if (index < 0 || index >= rows.length) return;
    const row = rows[index];
    if (!row) return;
    const rowKey = row.id || String(index);
    const isVacant = status === "vacant";

    if (isVacant) {
      if (row.status !== "vacant") {
        prevNonVacantRef.current[rowKey] = {
          use: row.use && row.use !== "공실" ? row.use : "",
          tenantName: row.tenantName && row.tenantName !== "공실" ? row.tenantName : undefined,
        };
      }
      handleUpdateRow(index, {
        status,
        use: "공실",
        tenantName: undefined,
      });
    } else {
      const saved = prevNonVacantRef.current[rowKey];
      const isResetPlaceholderUse = row.use === "공실" || row.use === "미확인";
      const restoredUse = row.status === "vacant"
        ? (saved?.use ?? (isResetPlaceholderUse ? "" : row.use))
        : (isResetPlaceholderUse ? "" : row.use);
      const restoredTenant = row.status === "vacant"
        ? (saved?.tenantName ?? (row.tenantName === "공실" ? undefined : row.tenantName))
        : row.tenantName;
      handleUpdateRow(index, {
        status,
        use: restoredUse,
        tenantName: restoredTenant,
      });
    }
  };

  const handleExpiryChange = (index: number, rawExpiry: string) => {
    if (index < 0 || index >= rows.length) return;
    const parsed = parseLeaseExpiryDate(rawExpiry);
    handleUpdateRow(index, {
      leaseExpiry: rawExpiry,
      normalizedExpiry: parsed.normalized,
      isExpired: parsed.isExpired,
    });
  };

  const handleDeleteRow = (index: number) => {
    if (index < 0 || index >= rows.length) return;
    if (onRequestDeleteRow) {
      onRequestDeleteRow(rows[index]?.id, index);
      return;
    }
    if (rows.length <= 1) return;
    const next = rows.filter((_, idx) => idx !== index);
    onChange(next);
    if (safeFloorIndex >= next.length) {
      setActiveFloorIndex(Math.max(0, next.length - 1));
    }
  };

  const contractSummary = summarizeRentRollContracts(rows);

  const handleJumpToFirstUnentered = () => {
    const targetIdx = contractSummary.firstUnenteredOccupiedRowIndex;
    if (targetIdx === null || targetIdx < 0 || targetIdx >= rows.length) return;
    const targetRow = rows[targetIdx];
    setCellDraft(null);
    setActiveFloorIndex(targetIdx);
    if (targetRow?.id) {
      onActiveRowChange?.(targetRow.id);
    }
    pendingDomFocusRef.current = {
      rowIdx: targetIdx,
      rowId: targetRow?.id ?? null,
      target: "deposit",
    };
    setFocusTick((t) => t + 1);
  };
  const basicFilledCount = rows.filter((r) =>
    Boolean(r.floor?.trim() && (r.unit?.trim() || r.use?.trim()))
  ).length;
  const currentFloor = rows[safeFloorIndex];
  const currentRowKey = currentFloor ? (currentFloor.id || String(safeFloorIndex)) : String(safeFloorIndex);
  const currentStatus = currentFloor ? resolveEffectiveRentRollStatus(currentFloor) : "unconfirmed";
  const isCurrentVacant = currentStatus === "vacant";
  const isCurrentOwner = currentStatus === "owner";
  const isCurrentUnconfirmed = currentStatus === "unconfirmed";
  const isCurrentFree = currentStatus === "free";
  const isCurrentMerged = currentStatus === "merged_contract";
  const isDepositDisabled =
    isCurrentVacant || isCurrentOwner || isCurrentUnconfirmed || isCurrentFree || isCurrentMerged;
  const isRentDisabled =
    isCurrentVacant || isCurrentUnconfirmed || isCurrentFree || isCurrentMerged;

  const getStatusShortLabel = (st: RentRollStatus) => {
    switch (st) {
      case "vacant":
        return "공실";
      case "owner":
        return "자가";
      case "unconfirmed":
        return "미확인";
      case "free":
        return "무상";
      case "merged_contract":
        return "통합계약";
      default:
        return "임대중";
    }
  };

  return (
    <div
      ref={containerRef}
      className={`space-y-4 ${className}`}
      data-testid="mobile-rent-roll-cards"
    >
      {/* Shared undo / delete-confirmation slot positioned above floor cards so never obscured */}
      {undoBannerSlot}

      {/* UX-06: Distinct unit status, aggregated contracts, missing amounts & confirmed sums */}
      <div
        data-testid="mobile-rent-roll-summary"
        className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2.5 text-sm space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-[#0F172A]">
          <span>
            기본 정보 {basicFilledCount}/{contractSummary.totalUnitCount}
          </span>
          <button
            type="button"
            data-testid="mobile-rent-roll-count-help-btn"
            aria-expanded={isCountHelpOpen}
            aria-controls="mobile-rent-roll-count-help-panel"
            onClick={() => setIsCountHelpOpen((prev) => !prev)}
            className="min-h-[44px] px-3 py-1 rounded-lg border border-[#CBD5E1] bg-white text-sm font-bold text-[#1D4ED8] hover:bg-[#EFF6FF] cursor-pointer"
          >
            어떻게 셌나요?
          </button>
        </div>

        <div
          data-testid="mobile-rent-roll-contract-counts"
          className="flex flex-wrap items-center gap-x-2 gap-y-1.5 font-bold text-[#334155] tabular-nums"
        >
          <span data-testid="mobile-rent-roll-status-units">
            {contractSummary.unconfirmedUnitCount > 0
              ? `상태 확인 ${contractSummary.confirmedUnitCount}/${contractSummary.totalUnitCount}호실 (미확인 ${contractSummary.unconfirmedUnitCount}호실)`
              : `상태 확인 ${contractSummary.confirmedUnitCount}/${contractSummary.totalUnitCount}호실`}
          </span>
          <span aria-hidden="true" className="text-[#94A3B8]">
            ·
          </span>
          <span data-testid="mobile-rent-roll-aggregated-contracts">
            집계 계약 {contractSummary.confirmedContractCount}건
          </span>
          <span aria-hidden="true" className="text-[#94A3B8]">
            ·
          </span>
          {contractSummary.unenteredOccupiedCount > 0 ? (
            <button
              type="button"
              data-testid="mobile-rent-roll-unentered-jump-btn"
              onClick={handleJumpToFirstUnentered}
              className="min-h-[44px] px-2.5 py-1 rounded-lg border border-amber-400 bg-amber-50 text-sm font-extrabold text-amber-950 hover:bg-amber-100 underline decoration-amber-600 underline-offset-2 cursor-pointer inline-flex items-center gap-1"
            >
              <span>임대 금액 미입력 {contractSummary.unenteredOccupiedCount}호실</span>
              <span aria-hidden="true">→</span>
            </button>
          ) : (
            <span data-testid="mobile-rent-roll-unentered-zero" className="text-[#475569]">
              임대 금액 미입력 0호실
            </span>
          )}
        </div>

        {isCountHelpOpen && (
          <div
            id="mobile-rent-roll-count-help-panel"
            role="region"
            aria-label="임대차 집계 기준 안내"
            data-testid="mobile-rent-roll-count-help-panel"
            className="rounded-lg border border-[#CBD5E1] bg-white p-3 text-sm text-[#334155] space-y-1.5"
          >
            <p>
              <strong className="text-[#0F172A]">상태 확인 호실:</strong> &lsquo;미확인&rsquo;을 제외한 전체 호실 수입니다 (임대중·공실·자가·무상·통합계약 포함).
            </p>
            <p>
              <strong className="text-[#0F172A]">집계 계약 건수:</strong> 금액(보증금 또는 월세)이 입력된 임대 호실과 자가·무상 호실 수입니다 (통합계약 묶음은 1건으로 합산하며 임대료도 1회만 더함, 공실·미확인·금액 미입력 임대호실 제외).
            </p>
            <p>
              <strong className="text-[#0F172A]">임대 금액 미입력:</strong> &lsquo;임대중&rsquo; 상태이나 보증금·월세가 모두 비어 있는 호실 수입니다. 누르면 첫 미입력 호실의 보증금 입력칸으로 이동합니다.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E2E8F0] text-sm font-bold text-[#334155]">
          <span
            data-testid="mobile-rent-roll-total-deposit"
            data-deposit-manwon={contractSummary.totalDepositManwon}
          >
            {contractSummary.activeLeaseContractCount > 0 &&
            contractSummary.confirmedDepositContractCount === 0
              ? "보증금 미입력 · 계산 대기"
              : contractSummary.hasAnyMissingDeposit
                ? `확인된 보증금 ${
                    formatKoreanCurrencyReadout(contractSummary.totalDepositManwon).replace(
                      /^=\s*/,
                      "",
                    ) || "0원"
                  } (${contractSummary.confirmedDepositContractCount}/${contractSummary.activeLeaseContractCount}건)`
                : `총 보증금 ${
                    formatKoreanCurrencyReadout(contractSummary.totalDepositManwon).replace(
                      /^=\s*/,
                      "",
                    ) || "0원"
                  }`}
          </span>
          <span
            data-testid="mobile-rent-roll-total-monthly-rent"
            data-monthly-rent-manwon={contractSummary.totalMonthlyRentManwon}
            className="font-extrabold text-[#1D4ED8]"
          >
            {contractSummary.activeLeaseContractCount > 0 &&
            contractSummary.confirmedRentContractCount === 0
              ? "월세 미입력 · 수익률 계산 대기"
              : contractSummary.hasAnyMissingRent
                ? `확인된 월세 ${
                    formatKoreanCurrencyReadout(contractSummary.totalMonthlyRentManwon).replace(
                      /^=\s*/,
                      "",
                    ) || "0원"
                  } (${contractSummary.confirmedRentContractCount}/${contractSummary.activeLeaseContractCount}건 · 전체 수익률 대기)`
                : `확인분 월합계 ${
                    formatKoreanCurrencyReadout(contractSummary.totalMonthlyRentManwon).replace(
                      /^=\s*/,
                      "",
                    ) || "0원"
                  }`}
          </span>
        </div>
      </div>

      {/* Floor navigation tabs (<640px) */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
        {rows.map((row, idx) => {
          const isActive = idx === safeFloorIndex;
          const rowSt = resolveEffectiveRentRollStatus(row);
          const isVacant = rowSt === "vacant";
          const isUnconf = rowSt === "unconfirmed";
          return (
            <button
              key={row.id || idx}
              type="button"
              data-testid={`mobile-rr-floor-tab-${row.id || idx}`}
              data-rr-row-id={row.id || undefined}
              onClick={() => {
                setCellDraft(null);
                setActiveFloorIndex(idx);
                if (row.id) onActiveRowChange?.(row.id);
              }}
              className={`min-h-[48px] px-4 py-2 rounded-xl text-base font-bold border transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                isActive
                  ? "bg-[#1E293B] text-white border-[#1E293B] shadow-sm"
                  : isVacant
                  ? "bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]"
                  : isUnconf
                  ? "bg-[#FFF7ED] text-[#9A3412] border-[#FED7AA]"
                  : "bg-white text-[#334155] border-[#CBD5E1] hover:bg-[#F3F2EE]"
              }`}
            >
              <span>{row.floor}</span>
              <span
                className={`text-sm px-1.5 py-0.5 rounded ${
                  isActive ? "bg-white/20 text-white" : "bg-[#F3F2EE] text-[#475569]"
                }`}
              >
                {getStatusShortLabel(rowSt)}
              </span>
            </button>
          );
        })}

        {onAddFloor && (
          <button
            type="button"
            onClick={onAddFloor}
            className="min-h-[48px] px-3 py-2 rounded-xl text-base font-semibold text-[#1D4ED8] bg-[#EFF6FF] border border-[#BFDBFE] hover:bg-[#DBEAFE] cursor-pointer whitespace-nowrap"
          >
            + 층 추가
          </button>
        )}
      </div>

      {rows.length === 0 && (
        <div
          data-testid="mobile-rr-empty-state"
          className="rounded-2xl border border-[#CBD5E1] bg-white p-5 text-center space-y-3"
        >
          <p className="text-base font-bold text-[#334155]">등록된 호실이 없습니다.</p>
          {onAddFloor && (
            <button
              type="button"
              onClick={onAddFloor}
              className="min-h-[48px] px-4 py-2 rounded-xl text-base font-bold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] cursor-pointer"
            >
              + 새 층 추가
            </button>
          )}
        </div>
      )}

      {/* Active Floor Card Detail */}
      {currentFloor && (
        <div
          data-testid="mobile-rr-active-card"
          data-rr-row-id={currentFloor.id || undefined}
          className="bg-white rounded-2xl border-2 border-[#CBD5E1] p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
            <div className="flex items-center gap-2">
              <span className="text-xl font-extrabold text-[#0F172A]">
                {currentFloor.floor} 층 입력
              </span>
              <span className="text-sm text-[#475569]">
                ({safeFloorIndex + 1} / {rows.length})
              </span>
            </div>

            {(Boolean(onRequestDeleteRow) || rows.length > 1) && (
              <button
                type="button"
                data-testid="mobile-rr-delete-row-btn"
                onClick={() => handleDeleteRow(safeFloorIndex)}
                className="text-sm font-semibold text-[#991B1B] hover:underline cursor-pointer min-h-[48px] px-3 flex items-center"
              >
                삭제
              </button>
            )}
          </div>

          {/* Status selector */}
          <div>
            <label className="block text-base font-bold text-[#0F172A] mb-2">
              임대 현황 (상태)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(["occupied", "unconfirmed", "vacant", "owner", "free", "merged_contract"] as const).map((st) => {
                const label = getStatusShortLabel(st);
                const isSelected = currentStatus === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => handleStatusChange(safeFloorIndex, st)}
                    className={`min-h-[48px] py-2.5 px-2 rounded-xl text-base font-bold border transition-all cursor-pointer ${
                      isSelected
                        ? "bg-[#1E293B] text-white border-[#1E293B] shadow-sm"
                        : "bg-[#F8FAFC] text-[#334155] border-[#CBD5E1] hover:bg-white"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Floor & Unit */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#334155] mb-1">
                층 표기
              </label>
              <input
                type="text"
                value={currentFloor.floor}
                onChange={(e) => handleUpdateRow(safeFloorIndex, { floor: e.target.value })}
                className="w-full min-h-[48px] px-3 text-[max(16px,1rem)] rounded-xl border border-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20 outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#334155] mb-1">
                호수/위치
              </label>
              <input
                type="text"
                value={currentFloor.unit}
                onChange={(e) => handleUpdateRow(safeFloorIndex, { unit: e.target.value })}
                className="w-full min-h-[48px] px-3 text-[max(16px,1rem)] rounded-xl border border-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20 outline-none"
              />
            </div>
          </div>

          {/* Tenant Name & Use */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor={`mobile-rr-tenant-${currentRowKey}`}
                className="block text-sm font-semibold text-[#334155] mb-1"
              >
                임차인
              </label>
              <input
                id={`mobile-rr-tenant-${currentRowKey}`}
                type="text"
                data-testid="mobile-rr-tenant-input"
                disabled={isCurrentVacant}
                value={isCurrentVacant ? "" : currentFloor.tenantName ?? ""}
                placeholder={
                  isCurrentVacant
                    ? "공실 (입력 불필요)"
                    : isCurrentOwner
                    ? "자가사옥"
                    : "예: 스타벅스, 고은약국"
                }
                onChange={(e) => handleUpdateRow(safeFloorIndex, { tenantName: e.target.value })}
                className={`w-full min-h-[48px] px-3 text-[max(16px,1rem)] rounded-xl border outline-none ${
                  isCurrentVacant
                    ? "bg-[#F1F5F9] text-[#94A3B8] border-[#CBD5E1]"
                    : "border-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20"
                }`}
              />
            </div>

            <div>
              <label
                htmlFor={`mobile-rr-use-${currentRowKey}`}
                className="block text-sm font-semibold text-[#334155] mb-1"
              >
                업종/용도
              </label>
              <input
                id={`mobile-rr-use-${currentRowKey}`}
                type="text"
                data-testid="mobile-rr-use-input"
                disabled={isCurrentVacant}
                value={currentFloor.use}
                placeholder={isCurrentVacant ? "공실 (입력 불필요)" : "예: 카페, 의원, 사무실"}
                onChange={(e) => handleUpdateRow(safeFloorIndex, { use: e.target.value })}
                className={`w-full min-h-[48px] px-3 text-[max(16px,1rem)] rounded-xl border outline-none ${
                  isCurrentVacant
                    ? "bg-[#F1F5F9] text-[#94A3B8] border-[#CBD5E1]"
                    : "border-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20"
                }`}
              />
            </div>
          </div>

          {/* Area (㎡ or 평 based on areaDisplayUnit) */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor={`mobile-rr-area-${currentRowKey}`}
                className="text-sm font-semibold text-[#334155]"
              >
                {areaDisplayUnit === "pyeong" ? "임대면적(평)" : "임대면적(㎡)"}
              </label>
              {(currentFloor.areaSqm ?? 0) > 0 && (
                <span className="text-sm font-bold text-[#1D4ED8]">
                  {areaDisplayUnit === "pyeong"
                    ? `약 ${(currentFloor.areaSqm ?? 0).toFixed(1)}㎡`
                    : `약 ${((currentFloor.areaSqm ?? 0) / PYEONG_TO_SQM_V15).toFixed(1)}평`}
                  {currentFloor.areaSqmIsProxy ? " · 전용기준" : ""}
                </span>
              )}
            </div>
            <input
              id={`mobile-rr-area-${currentRowKey}`}
              type="text"
              inputMode="decimal"
              data-testid="mobile-rr-area-input"
              value={
                cellDraft?.key === `${currentRowKey}:areaSqm`
                  ? cellDraft.value
                  : formatAreaValueForDisplay(currentFloor.areaSqm, areaDisplayUnit)
              }
              placeholder={areaDisplayUnit === "pyeong" ? "예: 30" : "예: 99.2"}
              onFocus={() =>
                setCellDraft({
                  key: `${currentRowKey}:areaSqm`,
                  value: formatAreaValueForDisplay(currentFloor.areaSqm, areaDisplayUnit),
                })
              }
              onChange={(e) => {
                const raw = e.target.value;
                setCellDraft({ key: `${currentRowKey}:areaSqm`, value: raw });
                handleUpdateRow(safeFloorIndex, {
                  areaSqm: parseAreaCellValue(raw, areaDisplayUnit),
                  areaPyeong: undefined,
                  areaSqmIsProxy: undefined,
                });
              }}
              onBlur={(e) => {
                setCellDraft(null);
                handleUpdateRow(safeFloorIndex, {
                  areaSqm: parseAreaCellValue(e.target.value, areaDisplayUnit),
                  areaPyeong: undefined,
                  areaSqmIsProxy: undefined,
                });
              }}
              className="w-full min-h-[48px] px-3 text-[max(16px,1rem)] font-semibold text-right tabular-nums rounded-xl border border-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20 outline-none"
            />
          </div>

          {/* Deposit & Rent */}
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor={`mobile-rr-deposit-${currentRowKey}`}
                  className="text-sm font-semibold text-[#334155]"
                >
                  보증금 (만 원)
                </label>
                <span className="text-sm font-bold text-[#1D4ED8]">
                  {formatKoreanCurrencyReadout(isDepositDisabled ? 0 : currentFloor.depositManwon)}
                </span>
              </div>
              {(() => {
                const depState = resolveRentRollRowAmountState(currentFloor, "deposit");
                const depDisplay =
                  depState === "entered" ? String(currentFloor.depositManwon ?? 0) : "";
                return (
                  <input
                    id={`mobile-rr-deposit-${currentRowKey}`}
                    type="text"
                    inputMode="decimal"
                    data-testid="mobile-rr-deposit-input"
                    data-rr-input-state={depState}
                    disabled={isDepositDisabled}
                    value={
                      isDepositDisabled
                        ? ""
                        : cellDraft?.key === `${currentRowKey}:deposit`
                        ? cellDraft.value
                        : depDisplay
                    }
                    placeholder={isDepositDisabled ? "-" : "미입력 (0 포함)"}
                    onFocus={() =>
                      setCellDraft({
                        key: `${currentRowKey}:deposit`,
                        value: depDisplay,
                      })
                    }
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCellDraft({ key: `${currentRowKey}:deposit`, value: raw });
                      const parsed = parseManwonCellInput(raw);
                      handleUpdateRow(safeFloorIndex, {
                        depositManwon: parsed.manwon,
                        depositInputState: parsed.inputState,
                      });
                    }}
                    onBlur={(e) => {
                      setCellDraft(null);
                      const parsed = parseManwonCellInput(e.target.value);
                      handleUpdateRow(safeFloorIndex, {
                        depositManwon: parsed.manwon,
                        depositInputState: parsed.inputState,
                      });
                    }}
                    className={`w-full min-h-[48px] px-3 text-[max(16px,1.125rem)] font-semibold text-right tabular-nums rounded-xl border outline-none ${
                      isDepositDisabled
                        ? "bg-[#F1F5F9] text-[#94A3B8] border-[#CBD5E1] cursor-not-allowed"
                        : "border-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20"
                    }`}
                  />
                );
              })()}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-sm font-semibold text-[#334155]">
                  월 임대료 (만 원)
                </label>
                <span className="text-sm font-bold text-[#1D4ED8]">
                  {formatKoreanCurrencyReadout(isRentDisabled ? 0 : currentFloor.monthlyRentManwon)}
                </span>
              </div>
              {(() => {
                const rentState = resolveRentRollRowAmountState(currentFloor, "monthlyRent");
                const rentDisplay =
                  rentState === "entered" ? String(currentFloor.monthlyRentManwon ?? 0) : "";
                return (
                  <input
                    id={`mobile-rr-rent-${currentRowKey}`}
                    type="text"
                    inputMode="decimal"
                    data-testid="mobile-rr-rent-input"
                    data-rr-input-state={rentState}
                    disabled={isRentDisabled}
                    value={
                      isRentDisabled
                        ? ""
                        : cellDraft?.key === `${currentRowKey}:rent`
                        ? cellDraft.value
                        : rentDisplay
                    }
                    placeholder={
                      isCurrentUnconfirmed
                        ? "미확인"
                        : isCurrentMerged
                        ? "통합"
                        : "미입력 (0 포함)"
                    }
                    onFocus={() =>
                      setCellDraft({
                        key: `${currentRowKey}:rent`,
                        value: rentDisplay,
                      })
                    }
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCellDraft({ key: `${currentRowKey}:rent`, value: raw });
                      const parsed = parseManwonCellInput(raw);
                      handleUpdateRow(safeFloorIndex, {
                        monthlyRentManwon: parsed.manwon,
                        monthlyRentInputState: parsed.inputState,
                      });
                    }}
                    onBlur={(e) => {
                      setCellDraft(null);
                      const parsed = parseManwonCellInput(e.target.value);
                      handleUpdateRow(safeFloorIndex, {
                        monthlyRentManwon: parsed.manwon,
                        monthlyRentInputState: parsed.inputState,
                      });
                    }}
                    className={`w-full min-h-[48px] px-3 text-[max(16px,1.125rem)] font-semibold text-right tabular-nums rounded-xl border outline-none ${
                      isRentDisabled
                        ? "bg-[#F1F5F9] text-[#94A3B8] border-[#CBD5E1]"
                        : "border-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20"
                    }`}
                  />
                );
              })()}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-sm font-semibold text-[#334155]">
                  월 관리비 (만 원)
                </label>
                <span className="text-sm font-bold text-[#1D4ED8]">
                  {formatKoreanCurrencyReadout(currentFloor.status === "vacant" ? 0 : currentFloor.maintenanceManwon)}
                </span>
              </div>
              <input
                type="text"
                inputMode="decimal"
                disabled={currentFloor.status === "vacant"}
                value={
                  currentFloor.status === "vacant"
                    ? ""
                    : cellDraft?.key === `${currentRowKey}:maint`
                    ? cellDraft.value
                    : (currentFloor.maintenanceManwon || "")
                }
                placeholder="0"
                onFocus={() =>
                  setCellDraft({
                    key: `${currentRowKey}:maint`,
                    value: currentFloor.maintenanceManwon ? String(currentFloor.maintenanceManwon) : "",
                  })
                }
                onChange={(e) => {
                  const raw = e.target.value;
                  setCellDraft({ key: `${currentRowKey}:maint`, value: raw });
                  handleUpdateRow(safeFloorIndex, {
                    maintenanceManwon: parseManwonCellValue(raw),
                  });
                }}
                onBlur={(e) => {
                  setCellDraft(null);
                  handleUpdateRow(safeFloorIndex, {
                    maintenanceManwon: parseManwonCellValue(e.target.value),
                  });
                }}
                className={`w-full min-h-[48px] px-3 text-[max(16px,1.125rem)] font-semibold text-right tabular-nums rounded-xl border outline-none ${
                  currentFloor.status === "vacant"
                    ? "bg-[#F1F5F9] text-[#94A3B8] border-[#CBD5E1]"
                    : "border-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20"
                }`}
              />
            </div>
          </div>

          {/* Lease Expiry */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-sm font-semibold text-[#334155]">
                계약 만기일
              </label>
              {currentFloor.isExpired && (
                <span className="text-sm font-bold text-[#991B1B]">
                  ⚠️ 만기 지남, 연장 확인
                </span>
              )}
            </div>
            <input
              type="text"
              disabled={currentFloor.status === "vacant"}
              value={currentFloor.leaseExpiry}
              placeholder="예: 2027.05, 27년 5월, 만기 2년"
              onChange={(e) => handleExpiryChange(safeFloorIndex, e.target.value)}
              className={`w-full min-h-[48px] px-3 text-[max(16px,1rem)] rounded-xl border outline-none ${
                currentFloor.status === "vacant"
                  ? "bg-[#F1F5F9] text-[#94A3B8] border-[#CBD5E1]"
                  : currentFloor.isExpired
                  ? "bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B]"
                  : "border-[#64748B] focus:border-[#1D4ED8]"
              }`}
            />
            {currentFloor.normalizedExpiry && !currentFloor.isExpired && (
              <p className="text-sm text-[#475569] mt-1">
                정규화: {currentFloor.normalizedExpiry}
              </p>
            )}
          </div>

          {/* Next / Prev Buttons */}
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              disabled={safeFloorIndex === 0}
              onClick={() => {
                setCellDraft(null);
                setActiveFloorIndex(Math.max(0, safeFloorIndex - 1));
              }}
              className={`min-h-[48px] px-4 py-2 rounded-xl text-base font-semibold cursor-pointer ${
                safeFloorIndex === 0
                  ? "text-[#94A3B8] cursor-not-allowed"
                  : "text-[#334155] hover:bg-[#F3F2EE]"
              }`}
            >
              ‹ 이전 층
            </button>

            {safeFloorIndex < rows.length - 1 ? (
              <button
                type="button"
                onClick={() => {
                  setCellDraft(null);
                  setActiveFloorIndex(Math.min(rows.length - 1, safeFloorIndex + 1));
                }}
                className="min-h-[48px] px-5 py-2.5 rounded-xl text-base font-bold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] cursor-pointer shadow-sm"
              >
                다음 층 ›
              </button>
            ) : onAddFloor ? (
              <button
                type="button"
                onClick={onAddFloor}
                className="min-h-[48px] px-5 py-2.5 rounded-xl text-base font-bold bg-[#065F46] text-white hover:bg-[#047857] cursor-pointer shadow-sm"
              >
                + 새 층 추가
              </button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
