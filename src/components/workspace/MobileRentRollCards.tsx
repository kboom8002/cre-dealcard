"use client";

import React, { useState, useEffect, useRef } from "react";
import type {
  ManwonParseErrorKind,
  RentRollRowItem,
  RentRollStatus,
} from "@/lib/rent-roll/tsv-parser";
import {
  computeEffectiveMonthlyRentManwon,
  formatKoreanCurrencyReadout,
  parseManwonCellInput,
} from "@/lib/rent-roll/tsv-parser";
import {
  formatCanonicalRentRollAmountReadout,
  getRentRollRowDepositManwon,
  getRentRollRowMaintenanceManwon,
  getRentRollRowMonthlyRentManwon,
  resolveCanonicalRentRollAmountState,
  resolveEffectiveRentRollStatus,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import { parseLeaseExpiryDate } from "@/lib/rent-roll/date-parser";
import { formatExpiryRemainingLabel } from "@/lib/rent-roll/format-expiry-remaining";
import { PYEONG_TO_SQM_V15 } from "@/domain/building/mobile-im/rentroll-meta";

const STANDARD_USE_PRESETS = [
  "1종근생",
  "2종근생",
  "업무시설",
  "일반음식점",
  "휴게음식점",
  "의원/병원",
  "판매시설",
  "학원",
  "창고/기타",
] as const;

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
  target: "card" | "deposit" | "monthlyRent";
  guideText?: string | null;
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
  analysisMode?: "actual" | "expected";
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
  analysisMode = "actual",
  className = "",
}: MobileRentRollCardsProps) {
  const isExpectedMode = analysisMode === "expected";
  const [activeFloorIndex, setActiveFloorIndex] = useState<number>(0);
  const [cellDraft, setCellDraft] = useState<{ key: string; value: string } | null>(null);
  const [isCountHelpOpen, setIsCountHelpOpen] = useState<boolean>(false);
  const [showExtraStatuses, setShowExtraStatuses] = useState<boolean>(false);
  const [showSecondaryFields, setShowSecondaryFields] = useState<boolean>(false);
  const [showRentFree, setShowRentFree] = useState<boolean>(false);
  const [focusTick, setFocusTick] = useState<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const cardTopRef = useRef<HTMLDivElement>(null);

  const scrollActiveCardToTop = () => {
    if (typeof window === "undefined") return;
    const run = () => {
      const el = cardTopRef.current;
      if (el && typeof el.getBoundingClientRect === "function" && typeof window.scrollTo === "function") {
        const y = Math.max(0, el.getBoundingClientRect().top + (window.scrollY || 0) - 72);
        window.scrollTo({ top: y, left: 0, behavior: "smooth" });
      }
    };
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(run);
    } else {
      run();
    }
  };
  const prevNonVacantRef = useRef<Record<string, { use: string; tenantName?: string }>>({});
  const lastFocusedNonceRef = useRef<number | null>(null);
  const [lastHandledNonce, setLastHandledNonce] = useState<number | null>(null);
  const [pendingDomFocus, setPendingDomFocus] = useState<{
    nonce: number;
    rowIdx: number;
    rowId: string | null;
    target: "card" | "deposit" | "monthlyRent";
    guideText?: string | null;
  } | null>(null);
  const [activeGuideBanner, setActiveGuideBanner] = useState<{
    rowId: string | null;
    rowIdx: number;
    text: string;
  } | null>(null);

  const activeRowSyncKey = activeRowId
    ? `${activeRowId}:${rows.findIndex((r) => r.id === activeRowId)}`
    : "";
  const [prevActiveRowSyncKey, setPrevActiveRowSyncKey] = useState<string>(activeRowSyncKey);
  if (prevActiveRowSyncKey !== activeRowSyncKey) {
    setPrevActiveRowSyncKey(activeRowSyncKey);
    if (activeRowId) {
      const idx = rows.findIndex((r) => r.id === activeRowId);
      if (idx >= 0) {
        setActiveFloorIndex(idx);
      }
    }
  }

  if (focusRequest && focusRequest.nonce !== lastHandledNonce) {
    setLastHandledNonce(focusRequest.nonce);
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
      setPendingDomFocus({
        nonce: focusRequest.nonce,
        rowIdx: resolvedIdx,
        rowId: rows[resolvedIdx]?.id ?? null,
        target: focusRequest.target,
        guideText: focusRequest.guideText ?? null,
      });
      if (focusRequest.guideText) {
        setActiveGuideBanner({
          rowId: rows[resolvedIdx]?.id ?? null,
          rowIdx: resolvedIdx,
          text: focusRequest.guideText,
        });
      }
      setFocusTick((t) => t + 1);
    }
  }

  const safeFloorIndex = rows.length > 0 ? Math.min(activeFloorIndex, rows.length - 1) : 0;

  useEffect(() => {
    const pending = pendingDomFocus;
    if (!pending || lastFocusedNonceRef.current === pending.nonce || !containerRef.current) return;
    const targetIdx = pending.rowId
      ? rows.findIndex((r) => r.id === pending.rowId)
      : pending.rowIdx;
    const effectiveIdx = targetIdx >= 0 ? targetIdx : pending.rowIdx;
    if (effectiveIdx !== safeFloorIndex) return;

    lastFocusedNonceRef.current = pending.nonce;
    scrollActiveCardToTop();
    if (pending.target === "deposit" || pending.target === "monthlyRent") {
      const inputSelector =
        pending.target === "monthlyRent"
          ? '[data-testid="mobile-rr-rent-input"]'
          : '[data-testid="mobile-rr-deposit-input"]';
      const targetInput = containerRef.current.querySelector<HTMLInputElement>(inputSelector);
      if (targetInput && !targetInput.disabled) {
        targetInput.scrollIntoView?.({ behavior: "smooth", block: "center" });
        targetInput.focus({ preventScroll: true });
        targetInput.select?.();
        return;
      }
    }
    const cardEl = cardTopRef.current;
    if (cardEl && typeof cardEl.scrollIntoView === "function") {
      cardEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    const tabSelector = pending.rowId
      ? `[data-testid="mobile-rr-floor-tab-${pending.rowId}"]`
      : `[data-testid="mobile-rr-floor-tab-${effectiveIdx}"]`;
    const tabBtn = containerRef.current.querySelector<HTMLButtonElement>(tabSelector);
    if (tabBtn) {
      tabBtn.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      tabBtn.focus({ preventScroll: true });
    }
  }, [safeFloorIndex, rows, focusTick, pendingDomFocus]);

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
        ...(status === "jeonse"
          ? { monthlyRentManwon: 0, monthlyRentInputState: "entered" as const }
          : {}),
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
    setPendingDomFocus({
      nonce: -(focusTick + 1),
      rowIdx: targetIdx,
      rowId: targetRow?.id ?? null,
      target: "deposit",
    });
    setFocusTick((t) => t + 1);
  };
  const handleJumpToFirstMissingField = () => {
    const target = contractSummary.firstMissingFieldTarget;
    if (!target || target.rowIndex < 0 || target.rowIndex >= rows.length) return;
    const targetRow = rows[target.rowIndex];
    setCellDraft(null);
    setActiveFloorIndex(target.rowIndex);
    if (targetRow?.id) {
      onActiveRowChange?.(targetRow.id);
    }
    setPendingDomFocus({
      nonce: -(focusTick + 1),
      rowIdx: target.rowIndex,
      rowId: targetRow?.id ?? null,
      target: target.field === "monthlyRentManwon" ? "monthlyRent" : "deposit",
    });
    setFocusTick((t) => t + 1);
  };

  const applyAmountCellInput = (
    index: number,
    field: "deposit" | "monthlyRent" | "maintenance",
    raw: string,
  ) => {
    const parsed = parseManwonCellInput(raw);
    if (field === "deposit") {
      handleUpdateRow(index, {
        depositManwon: parsed.manwon,
        depositInputState: parsed.inputState,
        depositRawInput: parsed.inputState === "invalid" ? raw : undefined,
        depositParseError: parsed.inputState === "invalid" ? parsed.errorKind : undefined,
      });
    } else if (field === "monthlyRent") {
      handleUpdateRow(index, {
        monthlyRentManwon: parsed.manwon,
        monthlyRentInputState: parsed.inputState,
        monthlyRentRawInput: parsed.inputState === "invalid" ? raw : undefined,
        monthlyRentParseError: parsed.inputState === "invalid" ? parsed.errorKind : undefined,
      });
    } else {
      handleUpdateRow(index, {
        maintenanceManwon: parsed.manwon,
        maintenanceInputState: parsed.inputState,
        maintenanceRawInput: parsed.inputState === "invalid" ? raw : undefined,
        maintenanceParseError: parsed.inputState === "invalid" ? parsed.errorKind : undefined,
      });
    }
  };

  const confirmAmountResolution = (
    index: number,
    field: "deposit" | "monthlyRent" | "maintenance",
    manwonValue: number | null,
  ) => {
    setCellDraft(null);
    const nextState = manwonValue === null ? "missing" : "entered";
    const val = manwonValue ?? 0;
    if (field === "deposit") {
      handleUpdateRow(index, {
        depositManwon: val,
        depositInputState: nextState,
        depositRawInput: undefined,
        depositParseError: undefined,
      });
    } else if (field === "monthlyRent") {
      handleUpdateRow(index, {
        monthlyRentManwon: val,
        monthlyRentInputState: nextState,
        monthlyRentRawInput: undefined,
        monthlyRentParseError: undefined,
      });
    } else {
      handleUpdateRow(index, {
        maintenanceManwon: val,
        maintenanceInputState: nextState,
        maintenanceRawInput: undefined,
        maintenanceParseError: undefined,
      });
    }
  };

  const renderInvalidAmountResolution = (
    index: number,
    field: "deposit" | "monthlyRent" | "maintenance",
    rawInput: string | undefined,
    errorKind: ManwonParseErrorKind | undefined,
  ) => {
    const parsed = parseManwonCellInput(rawInput ?? "");
    const effectiveError = errorKind ?? parsed.errorKind ?? "invalid_format";
    if (effectiveError === "precision_confirmation_needed" && parsed.suggestedManwon !== undefined) {
      return (
        <div
          data-testid={`mobile-rr-${field}-error-actions`}
          className="mt-1.5 rounded-lg border border-amber-400 bg-amber-50 p-2 text-sm text-amber-950 space-y-1.5"
        >
          <p className="font-bold">
            {(parsed.exactKrw ?? 0).toLocaleString("ko-KR")}원 → 만 원 단위 반올림 확인 필요
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => confirmAmountResolution(index, field, parsed.suggestedManwon!)}
              className="min-h-[44px] px-3 py-1 rounded-[8px] bg-[#1D4ED8] text-white font-bold cursor-pointer"
            >
              반올림 적용 ({parsed.suggestedManwon.toLocaleString("ko-KR")}만 원)
            </button>
            <button
              type="button"
              onClick={() => confirmAmountResolution(index, field, null)}
              className="min-h-[44px] px-3 py-1 rounded-[8px] border border-[#64748B] bg-white text-[#334155] font-semibold cursor-pointer"
            >
              지우기
            </button>
          </div>
        </div>
      );
    }
    if (
      effectiveError === "unit_confirmation_needed" &&
      parsed.exactKrw !== undefined &&
      parsed.suggestedManwon !== undefined
    ) {
      return (
        <div
          data-testid={`mobile-rr-${field}-error-actions`}
          className="mt-1.5 rounded-lg border border-amber-400 bg-amber-50 p-2 text-sm text-amber-950 space-y-1.5"
        >
          <p className="font-bold">단위 확인이 필요합니다</p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => confirmAmountResolution(index, field, parsed.suggestedManwon!)}
              className="min-h-[44px] px-3 py-1 rounded-[8px] bg-[#1D4ED8] text-white font-bold cursor-pointer"
            >
              원 기준 → {parsed.suggestedManwon.toLocaleString("ko-KR")}만 원
            </button>
            <button
              type="button"
              onClick={() => confirmAmountResolution(index, field, parsed.exactKrw!)}
              className="min-h-[44px] px-3 py-1 rounded-[8px] border border-[#64748B] bg-white text-[#334155] font-bold cursor-pointer"
            >
              만 원 기준
            </button>
          </div>
        </div>
      );
    }
    return (
      <div
        data-testid={`mobile-rr-${field}-error-actions`}
        className="mt-1.5 rounded-lg border border-red-300 bg-red-50 p-2 text-sm text-red-900 flex flex-wrap items-center justify-between gap-1.5"
      >
        <span className="font-bold">숫자 하나만 입력해 주세요 (예: 380 또는 380만원)</span>
        <button
          type="button"
          onClick={() => confirmAmountResolution(index, field, null)}
          className="min-h-[44px] px-3 py-1 rounded-[8px] border border-red-300 bg-white text-red-900 font-bold cursor-pointer"
        >
          지우기
        </button>
      </div>
    );
  };

  const firstMissingRow =
    contractSummary.firstMissingFieldTarget !== null
      ? rows[contractSummary.firstMissingFieldTarget.rowIndex]
      : undefined;
  const firstMissingUnitLabel =
    firstMissingRow?.unit?.trim() || firstMissingRow?.floor?.trim() || "호실";
  const firstMissingFieldType = contractSummary.firstMissingFieldTarget?.field ?? "monthlyRentManwon";

  const basicFilledCount = rows.filter((r) =>
    Boolean(r.floor?.trim() && (r.unit?.trim() || r.use?.trim()))
  ).length;
  const currentFloor = rows[safeFloorIndex];
  const currentRowKey = currentFloor ? (currentFloor.id || String(safeFloorIndex)) : String(safeFloorIndex);
  const currentStatus = currentFloor ? resolveEffectiveRentRollStatus(currentFloor) : "unconfirmed";
  const isCurrentVacant = currentStatus === "vacant";
  const isCurrentOwner = currentStatus === "owner";
  const depCanonState = currentFloor
    ? resolveCanonicalRentRollAmountState(currentFloor, "deposit")
    : "inactive";
  const rentCanonState = currentFloor
    ? resolveCanonicalRentRollAmountState(currentFloor, "monthlyRent")
    : "inactive";
  const maintCanonState = currentFloor
    ? resolveCanonicalRentRollAmountState(currentFloor, "maintenance")
    : "inactive";
  const isDepositDisabled = depCanonState === "inactive";
  const isRentDisabled = rentCanonState === "inactive";

  const getStatusShortLabel = (st: RentRollStatus) => {
    switch (st) {
      case "jeonse":
        return "전세";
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

  const getStatusHeaderLabel = (st: RentRollStatus) => {
    switch (st) {
      case "jeonse":
        return "전세 (월세 없음)";
      case "vacant":
        return "공실";
      case "owner":
        return "자가사용";
      case "unconfirmed":
        return "미확인";
      case "free":
        return "무상 임대";
      case "merged_contract":
        return "통합계약";
      default:
        return "임대 중";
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
          <div className="flex flex-wrap items-center gap-2">
            <span>
              기본 정보 {basicFilledCount}/{contractSummary.totalUnitCount}
            </span>
            {isExpectedMode && (
              <span
                data-testid="mobile-rent-roll-expected-badge"
                className="rounded-md border border-amber-400 bg-amber-50 px-2 py-0.5 text-sm font-extrabold text-amber-950"
              >
                예상 임대료 분석
              </span>
            )}
          </div>
          <button
            type="button"
            data-testid="mobile-rent-roll-count-help-btn"
            aria-expanded={isCountHelpOpen}
            aria-controls="mobile-rent-roll-count-help-panel"
            onClick={() => setIsCountHelpOpen((prev) => !prev)}
            className="min-h-[48px] px-3 py-1 rounded-lg border border-[#CBD5E1] bg-white text-sm font-bold text-[#1D4ED8] hover:bg-[#EFF6FF] cursor-pointer"
          >
            계산 기준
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
            계산에 포함된 계약 {contractSummary.confirmedContractCount}건
          </span>
          {contractSummary.unenteredOccupiedCount > 0 ? (
            <>
              <span aria-hidden="true" className="text-[#94A3B8]">
                ·
              </span>
              <button
                type="button"
                data-testid="mobile-rent-roll-unentered-jump-btn"
                onClick={handleJumpToFirstUnentered}
                className="min-h-[54px] px-3 py-1.5 rounded-lg border border-amber-400 bg-amber-50 text-sm font-extrabold text-amber-950 hover:bg-amber-100 underline decoration-amber-600 underline-offset-2 cursor-pointer inline-flex items-center gap-1"
              >
                <span>보증금·월세 모두 미입력 {contractSummary.unenteredOccupiedCount}호실</span>
                <span aria-hidden="true">→</span>
              </button>
            </>
          ) : contractSummary.missingDepositContractCount > 0 ||
            contractSummary.missingRentContractCount > 0 ? (
            <>
              <span aria-hidden="true" className="text-[#94A3B8]">
                ·
              </span>
              <button
                type="button"
                data-testid="mobile-rent-roll-missing-field-jump-btn"
                onClick={handleJumpToFirstMissingField}
                className="min-h-[54px] px-3 py-1.5 rounded-lg border border-amber-400 bg-amber-50 text-sm font-extrabold text-amber-950 hover:bg-amber-100 underline decoration-amber-600 underline-offset-2 cursor-pointer inline-flex items-center gap-1"
              >
                <span>
                  {firstMissingFieldType === "monthlyRentManwon"
                    ? `${firstMissingUnitLabel} 월세 입력하기`
                    : `${firstMissingUnitLabel} 보증금 입력하기`}
                </span>
                <span aria-hidden="true">→</span>
              </button>
            </>
          ) : null}
          {contractSummary.invalidAmountRowCount > 0 && (
            <span
              data-testid="mobile-rent-roll-invalid-warning"
              className="text-sm font-extrabold text-red-800 bg-red-50 border border-red-300 rounded-lg px-2 py-0.5"
            >
              금액 확인 필요 {contractSummary.invalidAmountRowCount}건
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
              <strong className="text-[#0F172A]">계산에 포함된 계약:</strong> 금액(보증금 또는 월세)이 입력된 임대 호실과 자가·무상 호실 수입니다 (통합계약 묶음은 1건으로 합산하며 임대료도 1회만 더함, 공실·미확인·보증금·월세 모두 미입력 호실 제외).
            </p>
            <p>
              <strong className="text-[#0F172A]">보증금·월세 모두 미입력:</strong> &lsquo;임대중&rsquo; 상태이나 보증금·월세가 모두 비어 있는 호실 수입니다. 누르면 첫 미입력 호실의 보증금 입력칸으로 이동합니다.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E2E8F0] text-sm font-bold text-[#334155] tabular-nums">
          <span
            data-testid="mobile-rent-roll-total-deposit"
            data-deposit-manwon={contractSummary.totalDepositManwon}
          >
            {contractSummary.activeLeaseContractCount > 0 &&
            contractSummary.confirmedDepositContractCount === 0
              ? "보증금 미입력 · 계산 대기"
              : contractSummary.hasAnyMissingDeposit
                ? `보증금 ${
                    formatKoreanCurrencyReadout(contractSummary.totalDepositManwon).replace(
                      /^=\s*/,
                      "",
                    ) || "0원"
                  } · ${contractSummary.activeLeaseContractCount}건 중 ${contractSummary.confirmedDepositContractCount}건 확인`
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
                ? `월세 ${
                    formatKoreanCurrencyReadout(contractSummary.totalMonthlyRentManwon).replace(
                      /^=\s*/,
                      "",
                    ) || "0원"
                  } · ${contractSummary.activeLeaseContractCount}건 중 ${contractSummary.confirmedRentContractCount}건 확인`
                : `입력한 월세 합계 ${
                    formatKoreanCurrencyReadout(contractSummary.totalMonthlyRentManwon).replace(
                      /^=\s*/,
                      "",
                    ) || "0원"
                  }`}
          </span>
        </div>
      </div>

      {/* Floor navigation tabs (<640px) — rendered only when rows exist so empty state has a single + 호실 추가 button */}
      {rows.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
          {rows.map((row, idx) => {
            const isActive = idx === safeFloorIndex;
            const rowSt = resolveEffectiveRentRollStatus(row);
            const isVacant = rowSt === "vacant";
            const isUnconf = rowSt === "unconfirmed";
            const tabLabel = `${row.floor} ${row.unit?.trim() || "호실 미입력"}`.trim();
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
                  scrollActiveCardToTop();
                }}
                className={`min-h-[54px] px-3.5 py-2 rounded-lg text-base font-bold border transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  isActive
                    ? "bg-[#1E293B] text-white border-[#1E293B] shadow-sm"
                    : isVacant
                    ? "bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]"
                    : isUnconf
                    ? "bg-[#FFF7ED] text-[#9A3412] border-[#FED7AA]"
                    : "bg-white text-[#334155] border-[#CBD5E1] hover:bg-[#F3F2EE]"
                }`}
              >
                <span>{tabLabel}</span>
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
              data-testid="mobile-rr-add-unit-btn"
              onClick={onAddFloor}
              className="min-h-[54px] px-3.5 py-2 rounded-lg text-base font-semibold text-[#1D4ED8] bg-[#EFF6FF] border border-[#BFDBFE] hover:bg-[#DBEAFE] cursor-pointer whitespace-nowrap"
            >
              + 호실 추가
            </button>
          )}
        </div>
      )}

      {rows.length === 0 && (
        <div
          data-testid="mobile-rr-empty-state"
          className="rounded-xl border border-[#CBD5E1] bg-white p-5 text-center space-y-3"
        >
          {onAddFloor && (
            <button
              type="button"
              data-testid="mobile-rr-empty-add-btn"
              onClick={onAddFloor}
              className="w-full min-h-[56px] px-4 py-2.5 rounded-[10px] text-base font-bold bg-[#1E40AF] text-white hover:bg-[#1E3A8A] cursor-pointer"
            >
              + 첫 호실 추가
            </button>
          )}
          <p className="text-base font-bold text-[#334155]">등록된 호실이 없습니다.</p>
        </div>
      )}

      {/* Active Floor Card Detail */}
      {currentFloor && (
        <div
          ref={cardTopRef}
          data-testid="mobile-rr-active-card"
          data-rr-row-id={currentFloor.id || undefined}
          className={`bg-white rounded-xl border p-4 space-y-4 scroll-mt-20 ${
            activeGuideBanner &&
            ((activeGuideBanner.rowId && activeGuideBanner.rowId === currentFloor.id) ||
              (!activeGuideBanner.rowId && activeGuideBanner.rowIdx === safeFloorIndex))
              ? "border-amber-500 ring-2 ring-amber-300/70"
              : "border-[#CBD5E1]"
          }`}
        >
          {activeGuideBanner &&
            ((activeGuideBanner.rowId && activeGuideBanner.rowId === currentFloor.id) ||
              (!activeGuideBanner.rowId && activeGuideBanner.rowIdx === safeFloorIndex)) && (
              <div
                role="status"
                data-testid="mobile-rr-jump-guide-banner"
                className="flex items-center justify-between gap-2 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-sm font-extrabold text-amber-950 break-keep"
              >
                <span>👇 {activeGuideBanner.text}</span>
                <button
                  type="button"
                  onClick={() => setActiveGuideBanner(null)}
                  className="shrink-0 min-h-[44px] px-2.5 py-1 text-sm font-bold text-amber-900 underline cursor-pointer"
                >
                  닫기
                </button>
              </div>
            )}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E2E8F0]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xl font-extrabold text-[#0F172A]">
                {currentFloor.floor} {currentFloor.unit?.trim() || "호실"} · {getStatusHeaderLabel(currentStatus)}
              </span>
              {isExpectedMode && (
                <span className="rounded-md border border-amber-400 bg-amber-50 px-2 py-0.5 text-sm font-extrabold text-amber-950">
                  예상
                </span>
              )}
              <span className="text-sm text-[#475569] tabular-nums">
                ({safeFloorIndex + 1} / {rows.length})
              </span>
            </div>

            {(Boolean(onRequestDeleteRow) || rows.length > 1) && (
              <button
                type="button"
                data-testid="mobile-rr-delete-row-btn"
                onClick={() => handleDeleteRow(safeFloorIndex)}
                className="text-sm font-semibold text-[#991B1B] hover:underline cursor-pointer min-h-[48px] px-3 rounded-lg flex items-center"
              >
                삭제
              </button>
            )}
          </div>

          {String(currentFloor.id ?? "").startsWith("scaffold-") && (
            <div
              data-testid="mobile-rr-register-source-badge"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600 break-keep"
            >
              공공데이터(건축물대장) 층별 면적·용도 기준으로 기본 칸을 채웠어요. 실제 계약 조건에 맞춰 수정해 주세요.
            </div>
          )}

          {currentFloor.isProvisionalDuplicate && (
            <div className="rounded-lg border border-amber-400 bg-amber-50 p-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-bold text-amber-950">
                복제된 임시 행입니다 (합계 제외 중)
              </span>
              <button
                type="button"
                data-testid="mobile-rr-confirm-duplicate-btn"
                onClick={() =>
                  handleUpdateRow(safeFloorIndex, { isProvisionalDuplicate: undefined })
                }
                className="min-h-[48px] px-3 py-1 rounded-lg bg-[#1D4ED8] text-white font-bold cursor-pointer"
              >
                새 호실 번호 확인 후 합계에 반영
              </button>
            </div>
          )}

          {currentStatus === "unconfirmed" && (
            <div
              data-testid="mobile-rr-unconfirmed-unlock-banner"
              className="rounded-lg border border-blue-300 bg-blue-50 p-3 flex flex-wrap items-center justify-between gap-2"
            >
              <span className="text-sm font-bold text-blue-950 break-keep">
                상태가 [미확인]이라 보증금·월세가 잠겨 있습니다.
              </span>
              <button
                type="button"
                data-testid="mobile-rr-unlock-occupied-btn"
                onClick={() => handleStatusChange(safeFloorIndex, "occupied")}
                className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-bold cursor-pointer whitespace-nowrap"
              >
                임대 중으로 바꾸고 입력
              </button>
            </div>
          )}

          {/* Top Priority 1: Deposit & Monthly Rent side-by-side within first mobile screen */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor={`mobile-rr-deposit-${currentRowKey}`}
                  className="text-sm font-semibold text-[#334155]"
                >
                  보증금 (만 원)
                </label>
              </div>
              {(() => {
                const depDisplay =
                  depCanonState === "value" || depCanonState === "explicitZero"
                    ? String(getRentRollRowDepositManwon(currentFloor))
                    : depCanonState === "invalid"
                    ? currentFloor.depositRawInput ?? ""
                    : "";
                const depReadout = formatCanonicalRentRollAmountReadout(currentFloor, "deposit");
                return (
                  <>
                    <div className="flex items-center gap-1.5">
                      <input
                        id={`mobile-rr-deposit-${currentRowKey}`}
                        type="text"
                        inputMode="decimal"
                        data-testid="mobile-rr-deposit-input"
                        data-rr-input-state={
                          depCanonState === "value" || depCanonState === "explicitZero"
                            ? "entered"
                            : depCanonState === "inactive"
                            ? "missing"
                            : depCanonState
                        }
                        data-rr-canonical-state={depCanonState}
                        aria-invalid={depCanonState === "invalid" ? "true" : undefined}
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
                          applyAmountCellInput(safeFloorIndex, "deposit", raw);
                        }}
                        onBlur={(e) => {
                          setCellDraft(null);
                          applyAmountCellInput(safeFloorIndex, "deposit", e.target.value);
                        }}
                        className={`w-full min-w-0 min-h-[54px] px-3 text-[max(16px,1.125rem)] font-semibold text-right tabular-nums rounded-md border outline-none ${
                          isDepositDisabled
                            ? "bg-[#F1F5F9] text-[#94A3B8] border-[#CBD5E1] cursor-not-allowed"
                            : depCanonState === "invalid"
                            ? "border-red-500 bg-red-50/40 text-red-900 focus:border-red-600 focus:ring-2 focus:ring-red-200"
                            : "border-[#64748B] text-[#0F172A] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20"
                        }`}
                      />
                      <span className="text-sm font-bold text-[#334155] shrink-0">만 원</span>
                    </div>
                    <div
                      data-testid="mobile-rr-deposit-readout"
                      className={`mt-1 text-sm font-bold text-right tabular-nums ${
                        depReadout.state === "invalid"
                          ? "text-red-800"
                          : depReadout.state === "missing" || depReadout.state === "inactive"
                          ? "text-[#475569]"
                          : "text-[#0F172A]"
                      }`}
                    >
                      {depReadout.text}
                    </div>
                    {!isDepositDisabled &&
                      depCanonState === "invalid" &&
                      renderInvalidAmountResolution(
                        safeFloorIndex,
                        "deposit",
                        currentFloor.depositRawInput,
                        currentFloor.depositParseError,
                      )}
                  </>
                );
              })()}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor={`mobile-rr-rent-${currentRowKey}`}
                  className="text-sm font-semibold text-[#334155]"
                >
                  월세 (만 원)
                </label>
              </div>
              {(() => {
                const rentDisplay =
                  rentCanonState === "value" || rentCanonState === "explicitZero"
                    ? String(getRentRollRowMonthlyRentManwon(currentFloor))
                    : rentCanonState === "invalid"
                    ? currentFloor.monthlyRentRawInput ?? ""
                    : "";
                const rentReadout = formatCanonicalRentRollAmountReadout(currentFloor, "monthlyRent");
                return (
                  <>
                    <div className="flex items-center gap-1.5">
                      <input
                        id={`mobile-rr-rent-${currentRowKey}`}
                        type="text"
                        inputMode="decimal"
                        data-testid="mobile-rr-rent-input"
                        data-rr-input-state={
                          rentCanonState === "value" || rentCanonState === "explicitZero"
                            ? "entered"
                            : rentCanonState === "inactive"
                            ? "missing"
                            : rentCanonState
                        }
                        data-rr-canonical-state={rentCanonState}
                        aria-invalid={rentCanonState === "invalid" ? "true" : undefined}
                        disabled={isRentDisabled}
                        value={
                          isRentDisabled
                            ? ""
                            : cellDraft?.key === `${currentRowKey}:rent`
                            ? cellDraft.value
                            : rentDisplay
                        }
                        placeholder={
                          rentCanonState === "inactive"
                            ? currentStatus === "jeonse"
                              ? "전세 (0)"
                              : getStatusShortLabel(currentStatus)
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
                          applyAmountCellInput(safeFloorIndex, "monthlyRent", raw);
                        }}
                        onBlur={(e) => {
                          setCellDraft(null);
                          applyAmountCellInput(safeFloorIndex, "monthlyRent", e.target.value);
                        }}
                        className={`w-full min-w-0 min-h-[54px] px-3 text-[max(16px,1.125rem)] font-semibold text-right tabular-nums rounded-md border outline-none ${
                          isRentDisabled
                            ? "bg-[#F1F5F9] text-[#94A3B8] border-[#CBD5E1] cursor-not-allowed"
                            : rentCanonState === "invalid"
                            ? "border-red-500 bg-red-50/40 text-red-900 focus:border-red-600 focus:ring-2 focus:ring-red-200"
                            : "border-[#64748B] text-[#0F172A] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20"
                        }`}
                      />
                      <span className="text-sm font-bold text-[#334155] shrink-0">만 원</span>
                    </div>
                    <div
                      data-testid="mobile-rr-rent-readout"
                      className={`mt-1 text-sm font-bold text-right tabular-nums ${
                        rentReadout.state === "invalid"
                          ? "text-red-800"
                          : rentReadout.state === "missing" || rentReadout.state === "inactive"
                          ? "text-[#475569]"
                          : "text-[#0F172A]"
                      }`}
                    >
                      {rentReadout.text}
                    </div>
                    {!isRentDisabled &&
                      rentCanonState === "invalid" &&
                      renderInvalidAmountResolution(
                        safeFloorIndex,
                        "monthlyRent",
                        currentFloor.monthlyRentRawInput,
                        currentFloor.monthlyRentParseError,
                      )}
                  </>
                );
              })()}
            </div>
          </div>

          {/* Rent-Free & Effective Rent (collapsed by default in actual mode; expanded in expected mode or when entered) */}
          {currentStatus === "occupied" && (() => {
            const termVal = currentFloor.leaseTermMonths ?? 24;
            const rfVal = currentFloor.rentFreeMonths ?? 0;
            const eff = computeEffectiveMonthlyRentManwon({
              monthlyRentManwon: currentFloor.monthlyRentManwon,
              leaseTermMonths: termVal,
              rentFreeMonths: rfVal,
            });
            const isRfOpen = isExpectedMode || showRentFree || rfVal > 0;
            return (
              <div
                data-testid="mobile-rr-rent-free-box"
                className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2"
              >
                <button
                  type="button"
                  data-testid="mobile-rr-rent-free-toggle"
                  aria-expanded={isRfOpen}
                  onClick={() => setShowRentFree((prev) => !prev)}
                  className="w-full min-h-[40px] flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <span className="text-sm font-bold text-slate-900">
                    렌트프리 반영 (선택 · 예상 수익 계산용)
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-blue-900 tabular-nums">
                    {eff
                      ? `실질 월 ${eff.effectiveMonthlyManwon.toLocaleString("ko-KR")}만 원`
                      : isRfOpen
                        ? "접기 ▴"
                        : "입력하기 ▾"}
                  </span>
                </button>
                {isRfOpen && (
                  <>
                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <div>
                        <label
                          htmlFor={`mobile-rr-term-${currentRowKey}`}
                          className="block text-xs font-semibold text-slate-600 mb-1"
                        >
                          계약기간 (개월)
                        </label>
                        <input
                          id={`mobile-rr-term-${currentRowKey}`}
                          data-testid="mobile-rr-lease-term-input"
                          type="number"
                          min={1}
                          max={120}
                          inputMode="numeric"
                          value={currentFloor.leaseTermMonths ?? ""}
                          placeholder="기본 24"
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            const n = raw ? Math.max(1, Math.min(120, Math.round(Number(raw)))) : undefined;
                            handleUpdateRow(safeFloorIndex, { leaseTermMonths: n });
                          }}
                          className="w-full min-h-[44px] px-2.5 rounded-md border border-slate-300 bg-white text-sm font-bold text-slate-900 text-right tabular-nums"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`mobile-rr-rf-${currentRowKey}`}
                          className="block text-xs font-semibold text-slate-600 mb-1"
                        >
                          렌트프리 (개월)
                        </label>
                        <input
                          id={`mobile-rr-rf-${currentRowKey}`}
                          data-testid="mobile-rr-rent-free-input"
                          type="number"
                          min={0}
                          max={24}
                          step={0.5}
                          inputMode="decimal"
                          value={currentFloor.rentFreeMonths ?? ""}
                          placeholder="예: 2"
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            const n = raw ? Math.max(0, Math.min(24, Number(raw))) : undefined;
                            handleUpdateRow(safeFloorIndex, {
                              rentFreeMonths: Number.isFinite(n as number) ? n : undefined,
                            });
                          }}
                          className="w-full min-h-[44px] px-2.5 rounded-md border border-slate-300 bg-white text-sm font-bold text-slate-900 text-right tabular-nums"
                        />
                      </div>
                    </div>
                    {eff && (
                      <p className="text-xs font-medium text-slate-600 tabular-nums">
                        {eff.leaseTermMonths}개월 중 {eff.rentFreeMonths}개월 무상 · 연 환산 감액 약{" "}
                        {eff.annualSavingsManwon.toLocaleString("ko-KR")}만 원
                      </p>
                    )}
                  </>
                )}
              </div>
            );
          })()}

          <div className="border-t border-[#E2E8F0] pt-3 space-y-4">
            {/* Status selector: 3 primary chips + collapsible secondary statuses */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span
                  id={`mobile-rr-status-label-${currentRowKey}`}
                  className="text-sm font-bold text-[#0F172A]"
                >
                  임대 현황 (상태)
                </span>
                <button
                  type="button"
                  data-testid="mobile-rr-extra-status-toggle"
                  aria-expanded={showExtraStatuses}
                  onClick={() => setShowExtraStatuses((prev) => !prev)}
                  className="min-h-[48px] px-2.5 py-1 rounded-lg border border-[#CBD5E1] bg-white text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap"
                >
                  {showExtraStatuses ? "기타 상태 접기 ▴" : "기타 상태 펼치기 ▾"}
                </button>
              </div>
              <div
                role="group"
                aria-labelledby={`mobile-rr-status-label-${currentRowKey}`}
                className="grid grid-cols-2 sm:grid-cols-4 gap-2"
              >
                {(["occupied", "jeonse", "vacant", "merged_contract"] as const).map((st) => {
                  const label = getStatusShortLabel(st);
                  const isSelected = currentStatus === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      data-testid={`mobile-rr-status-${st}`}
                      onClick={() => handleStatusChange(safeFloorIndex, st)}
                      className={`min-h-[50px] py-2 px-2 rounded-lg text-base font-bold border transition-all cursor-pointer whitespace-nowrap ${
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
              {(showExtraStatuses ||
                currentStatus === "unconfirmed" ||
                currentStatus === "owner" ||
                currentStatus === "free") && (
                <div className="grid grid-cols-3 gap-2 mt-2">
                  {(showExtraStatuses
                    ? (["unconfirmed", "owner", "free"] as const)
                    : ([currentStatus] as const)
                  ).map((st) => {
                    const label = getStatusShortLabel(st);
                    const isSelected = currentStatus === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        data-testid={`mobile-rr-status-${st}`}
                        onClick={() => handleStatusChange(safeFloorIndex, st)}
                        className={`min-h-[48px] py-2 px-2 rounded-lg text-sm font-bold border transition-all cursor-pointer whitespace-nowrap ${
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
              )}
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
                  className={`w-full min-h-[54px] px-3 text-[max(16px,1rem)] rounded-md border outline-none ${
                    isCurrentVacant
                      ? "bg-[#F1F5F9] text-[#94A3B8] border-[#CBD5E1]"
                      : "border-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20"
                  }`}
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor={`mobile-rr-use-${currentRowKey}`}
                    className="block text-sm font-semibold text-[#334155]"
                  >
                    업종/용도
                  </label>
                  {!isCurrentVacant && (
                    <select
                      aria-label="표준 용도 빠른 선택"
                      data-testid="mobile-rr-use-preset-select"
                      value={
                        STANDARD_USE_PRESETS.includes(
                          currentFloor.use as (typeof STANDARD_USE_PRESETS)[number]
                        )
                          ? currentFloor.use
                          : ""
                      }
                      onChange={(e) => {
                        if (e.target.value) {
                          handleUpdateRow(safeFloorIndex, { use: e.target.value });
                        }
                      }}
                      className="min-h-[36px] px-2 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] text-xs font-bold text-[#1E3A8A] cursor-pointer"
                    >
                      <option value="">용도 선택 ▾</option>
                      {STANDARD_USE_PRESETS.map((preset) => (
                        <option key={preset} value={preset}>
                          {preset}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <input
                  id={`mobile-rr-use-${currentRowKey}`}
                  type="text"
                  data-testid="mobile-rr-use-input"
                  disabled={isCurrentVacant}
                  value={currentFloor.use}
                  placeholder={isCurrentVacant ? "공실 (입력 불필요)" : "예: 1종근생, 2종근생, 카페"}
                  onChange={(e) => handleUpdateRow(safeFloorIndex, { use: e.target.value })}
                  className={`w-full min-h-[54px] px-3 text-[max(16px,1rem)] rounded-md border outline-none ${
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
                className="w-full min-h-[54px] px-3 text-[max(16px,1rem)] font-semibold text-right tabular-nums rounded-md border border-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20 outline-none"
              />
            </div>

            {/* Secondary optional fields (Maintenance Fee & Lease Expiry) collapsed for clean 390px card density */}
            <div className="pt-1">
              <button
                type="button"
                data-testid="mobile-rr-secondary-fields-toggle"
                aria-expanded={showSecondaryFields}
                onClick={() => setShowSecondaryFields((prev) => !prev)}
                className="w-full min-h-[48px] px-3 py-1.5 rounded-[8px] border border-[#64748B] bg-[#F8FAFC] hover:bg-slate-100 text-sm font-bold text-[#334155] flex items-center justify-between gap-2 cursor-pointer"
              >
                <span>
                  층·호실 · 관리비 · 만기일 입력
                  {(currentFloor.maintenanceManwon > 0 || currentFloor.leaseExpiry?.trim() || currentFloor.isExpired || currentFloor.maintenanceInputState === "invalid")
                    ? " (입력됨)"
                    : " (선택)"}
                </span>
                <span aria-hidden="true">{showSecondaryFields ? "▴" : "▾"}</span>
              </button>
            </div>

            <div
              data-testid="mobile-rr-secondary-fields-panel"
              className={
                showSecondaryFields ||
                currentFloor.isProvisionalDuplicate ||
                currentFloor.maintenanceInputState === "invalid" ||
                currentFloor.isExpired
                  ? "space-y-3 pt-1"
                  : "hidden"
              }
            >
              {/* Floor & Unit (editable inside collapsed details to keep Deposit & Rent leading above the fold) */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor={`mobile-rr-floor-${currentRowKey}`}
                    className="block text-sm font-semibold text-[#334155] mb-1"
                  >
                    층 표기
                  </label>
                  <input
                    id={`mobile-rr-floor-${currentRowKey}`}
                    type="text"
                    value={currentFloor.floor}
                    onChange={(e) => handleUpdateRow(safeFloorIndex, { floor: e.target.value })}
                    className="w-full min-h-[54px] px-3 text-[max(16px,1rem)] rounded-md border border-[#64748B] text-[#0F172A] focus:border-[#1E40AF] focus:ring-2 focus:ring-[#1E40AF]/20 outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`mobile-rr-unit-${currentRowKey}`}
                    className="block text-sm font-semibold text-[#334155] mb-1"
                  >
                    호수/위치
                  </label>
                  <input
                    id={`mobile-rr-unit-${currentRowKey}`}
                    type="text"
                    value={currentFloor.unit}
                    onChange={(e) => handleUpdateRow(safeFloorIndex, { unit: e.target.value })}
                    className="w-full min-h-[54px] px-3 text-[max(16px,1rem)] rounded-md border border-[#64748B] text-[#0F172A] focus:border-[#1E40AF] focus:ring-2 focus:ring-[#1E40AF]/20 outline-none"
                  />
                </div>
              </div>

              {/* Maintenance Fee */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor={`mobile-rr-maint-${currentRowKey}`}
                    className="text-sm font-semibold text-[#334155]"
                  >
                    월 관리비 (만 원)
                  </label>
                  {(() => {
                    const maintReadout = formatCanonicalRentRollAmountReadout(
                      currentFloor,
                      "maintenance",
                    );
                    return (
                      <span
                        className={`text-sm font-bold tabular-nums ${
                          maintReadout.state === "invalid"
                            ? "text-red-800"
                            : maintReadout.state === "missing" || maintReadout.state === "inactive"
                            ? "text-[#475569]"
                            : "text-[#0F172A]"
                        }`}
                      >
                        {maintReadout.text}
                      </span>
                    );
                  })()}
                </div>
                {(() => {
                  const maintDisplay =
                    maintCanonState === "invalid"
                      ? currentFloor.maintenanceRawInput ?? ""
                      : maintCanonState === "value" || maintCanonState === "explicitZero"
                      ? String(getRentRollRowMaintenanceManwon(currentFloor))
                      : "";
                  const isMaintDisabled = maintCanonState === "inactive";
                  return (
                    <>
                      <input
                        id={`mobile-rr-maint-${currentRowKey}`}
                        type="text"
                        inputMode="decimal"
                        aria-invalid={maintCanonState === "invalid" ? "true" : undefined}
                        disabled={isMaintDisabled}
                        value={
                          isMaintDisabled
                            ? ""
                            : cellDraft?.key === `${currentRowKey}:maint`
                            ? cellDraft.value
                            : maintDisplay
                        }
                        placeholder="미입력"
                        onFocus={() =>
                          setCellDraft({
                            key: `${currentRowKey}:maint`,
                            value: maintDisplay,
                          })
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          setCellDraft({ key: `${currentRowKey}:maint`, value: raw });
                          applyAmountCellInput(safeFloorIndex, "maintenance", raw);
                        }}
                        onBlur={(e) => {
                          setCellDraft(null);
                          applyAmountCellInput(safeFloorIndex, "maintenance", e.target.value);
                        }}
                        className={`w-full min-h-[54px] px-3 text-[max(16px,1.125rem)] font-semibold text-right tabular-nums rounded-md border outline-none ${
                          isMaintDisabled
                            ? "bg-[#F1F5F9] text-[#94A3B8] border-[#CBD5E1]"
                            : maintCanonState === "invalid"
                            ? "border-red-500 bg-red-50/40 text-red-900 focus:border-red-600 focus:ring-2 focus:ring-red-200"
                            : "border-[#64748B] text-[#0F172A] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20"
                        }`}
                      />
                      {!isMaintDisabled &&
                        maintCanonState === "invalid" &&
                        renderInvalidAmountResolution(
                          safeFloorIndex,
                          "maintenance",
                          currentFloor.maintenanceRawInput,
                          currentFloor.maintenanceParseError,
                        )}
                    </>
                  );
                })()}
              </div>

              {/* Lease Expiry */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor={`mobile-rr-expiry-${currentRowKey}`}
                    className="text-sm font-semibold text-[#334155]"
                  >
                    계약 만기일
                  </label>
                  {currentFloor.isExpired && (
                    <span className="text-sm font-bold text-[#991B1B]">
                      ⚠️ 만기 지남, 연장 확인
                    </span>
                  )}
                </div>
                <input
                  id={`mobile-rr-expiry-${currentRowKey}`}
                  type="text"
                  disabled={currentFloor.status === "vacant"}
                  value={currentFloor.leaseExpiry}
                  placeholder="예: 2027.05, 27년 5월, 만기 2년"
                  onChange={(e) => handleExpiryChange(safeFloorIndex, e.target.value)}
                  className={`w-full min-h-[54px] px-3 text-[max(16px,1rem)] rounded-md border outline-none ${
                    currentFloor.status === "vacant"
                      ? "bg-[#F1F5F9] text-[#94A3B8] border-[#CBD5E1]"
                      : currentFloor.isExpired
                      ? "bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B]"
                      : "border-[#64748B] focus:border-[#1D4ED8]"
                  }`}
                />
                {(() => {
                  const rem = formatExpiryRemainingLabel(
                    currentFloor.normalizedExpiry,
                    currentFloor.leaseExpiry,
                  );
                  if (!currentFloor.normalizedExpiry && !rem) return null;
                  return (
                    <p
                      data-testid="mobile-rr-expiry-remaining"
                      className={`text-sm mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 ${
                        rem?.isExpired ? "font-bold text-[#991B1B]" : "text-[#475569]"
                      }`}
                    >
                      {currentFloor.normalizedExpiry && (
                        <span>정규화: {currentFloor.normalizedExpiry}</span>
                      )}
                      {rem && (
                        <span
                          className={
                            rem.isExpired
                              ? "text-[#991B1B] font-bold"
                              : "text-[#1E40AF] font-bold"
                          }
                        >
                          · {rem.label}
                        </span>
                      )}
                    </p>
                  );
                })()}
              </div>
            </div>
          </div>

          {/* Next / Prev Unit Navigation (always separated from + 호실 추가) */}
          <div className="flex items-center justify-between gap-2 pt-2">
            <button
              type="button"
              data-testid="mobile-rr-prev-unit-btn"
              disabled={safeFloorIndex === 0}
              onClick={() => {
                setCellDraft(null);
                const nextIdx = Math.max(0, safeFloorIndex - 1);
                setActiveFloorIndex(nextIdx);
                const nextId = rows[nextIdx]?.id;
                if (nextId) onActiveRowChange?.(nextId);
                scrollActiveCardToTop();
              }}
              className={`min-h-[54px] px-3 py-2 rounded-lg text-[15px] font-semibold border whitespace-nowrap shrink-0 ${
                safeFloorIndex === 0
                  ? "bg-[#F1F5F9] text-[#475569] border-[#CBD5E1] cursor-not-allowed"
                  : "text-[#0F172A] bg-white border-[#CBD5E1] hover:bg-[#F3F2EE] cursor-pointer"
              }`}
            >
              ‹ 이전 호실
            </button>

            <button
              type="button"
              data-testid="mobile-rr-next-unit-btn"
              disabled={safeFloorIndex >= rows.length - 1}
              onClick={() => {
                setCellDraft(null);
                const nextIdx = Math.min(rows.length - 1, safeFloorIndex + 1);
                setActiveFloorIndex(nextIdx);
                const nextId = rows[nextIdx]?.id;
                if (nextId) onActiveRowChange?.(nextId);
                scrollActiveCardToTop();
              }}
              className={`min-h-[54px] px-3 py-2 rounded-[10px] text-[15px] font-bold border whitespace-nowrap shrink-0 ${
                safeFloorIndex >= rows.length - 1
                  ? "bg-[#F1F5F9] text-[#475569] border-[#CBD5E1] cursor-not-allowed"
                  : "border-[#1E40AF] bg-white text-[#1E40AF] hover:bg-blue-50 cursor-pointer"
              }`}
            >
              다음 호실 ›
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
