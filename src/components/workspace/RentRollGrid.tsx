"use client";

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import type { RentRollRowItem, RentRollStatus } from "@/lib/rent-roll/tsv-parser";
import {
  parseTsvRentRoll,
  formatKoreanCurrencyReadout,
  normalizeFloorName,
} from "@/lib/rent-roll/tsv-parser";
import {
  resolveEffectiveRentRollStatus,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import { parseLeaseExpiryDate } from "@/lib/rent-roll/date-parser";
import { PYEONG_TO_SQM_V15 } from "@/domain/building/mobile-im/rentroll-meta";
import {
  MobileRentRollCards,
  formatAreaValueForDisplay,
  parseAreaCellValue,
  parseManwonCellValue,
} from "./MobileRentRollCards";
import { mapTextParsedFloorLeasesToRentRollRows } from "@/lib/rent-roll/floor-lease-mapper";

const RENTROLL_AREA_UNIT_STORAGE_KEY = "credeal-rentroll-area-unit-v1";

export { parseAreaCellValue };

export interface BuildingRegisterFloorItem {
  flrGb?: string;
  flrGbCdNm?: string;
  flrNo?: number;
  floorName?: string;
  mainPurpose?: string;
  areaSqm?: number;
}

export interface RentRollGridProps {
  rows: RentRollRowItem[];
  onChange: (rows: RentRollRowItem[]) => void;
  floorsAbove?: number;
  floorsBelow?: number;
  buildingFloors?: BuildingRegisterFloorItem[];
  askingPriceManwon?: number;
  extraToolbarAction?: React.ReactNode;
  disableAutoScaffold?: boolean;
  className?: string;
  activeRowId?: string | null;
  onActiveRowChange?: (rowId: string | null) => void;
  /** 면적 입력·표시 단위 ('sqm' = ㎡ | 'pyeong' = 평). 미지정 시 'sqm' 기본 + 로컬 설정 연동 */
  areaDisplayUnit?: "sqm" | "pyeong";
  onChangeAreaDisplayUnit?: (unit: "sqm" | "pyeong") => void;
  /** 기본 6열(간편 모드) 시작 여부 (기본 false로 전체 열 호환) */
  defaultCompactColumns?: boolean;
  /** 빈 표(0행) 시작 카드에서 '받은 자료 넣기' 열기 */
  onOpenUnifiedIntake?: () => void;
  /** 빈 표(0행) 시작 카드에서 '주소로 대장 층 불러오기' 실행 */
  onRequestAddressLookup?: () => void;
}

export function hasExistingRentRollData(rows?: RentRollRowItem[]): boolean {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  return rows.some(
    (r) =>
      (r.depositManwon || 0) > 0 ||
      (r.monthlyRentManwon || 0) > 0 ||
      (r.maintenanceManwon || 0) > 0 ||
      Boolean(r.tenantName?.trim())
  );
}

/**
 * 층 정렬 랭크 (최고층 → 1F → B1 → B2 순, PPTX/IM 표와 동일).
 */
export function rankFloorTopDown(rawFloor: unknown): number {
  const s = String(rawFloor ?? "").trim().toUpperCase();
  if (!s) return -9999;
  if (/^(?:RF|PH|R|옥상|옥탑)/.test(s)) {
    const rm = s.match(/(\d+)/);
    return 900 + (rm ? Number(rm[1]) : 0);
  }
  const bMatch = s.match(/^(?:B|지하\s*)(\d+)/);
  if (bMatch) return -Number(bMatch[1]);
  const negMatch = s.match(/^-(\d+)/);
  if (negMatch) return -Number(negMatch[1]);
  const gMatch = s.match(/(\d+)\s*(?:F|층)?/);
  if (gMatch) return Number(gMatch[1]);
  return -500;
}

function toUnitPrefixAndBase(floorLabel: string): { prefix: string; unitNo: string } {
  const norm = normalizeFloorName(floorLabel).toUpperCase();
  const bMatch = norm.match(/^B(\d+)/);
  if (bMatch) {
    return { prefix: `B${bMatch[1]}`, unitNo: `B${bMatch[1]}01호` };
  }
  const gMatch = norm.match(/^(\d+)/);
  if (gMatch) {
    return { prefix: gMatch[1], unitNo: `${gMatch[1]}01호` };
  }
  return { prefix: "", unitNo: "101호" };
}

/**
 * 건축물대장 층별 정보 또는 지상/지하 층수 기반으로 최고층→지하층 순 초기 행을 생성합니다.
 */
export function generateFloorScaffolding(
  floorsAbove: number = 4,
  floorsBelow: number = 1,
  buildingFloors?: BuildingRegisterFloorItem[]
): RentRollRowItem[] {
  if (Array.isArray(buildingFloors) && buildingFloors.length > 0) {
    const mapped = buildingFloors
      .map((f, idx) => {
        const gb = String(f.flrGb || f.flrGbCdNm || f.floorName || "");
        const no = Number(f.flrNo ?? 0);
        const area =
          typeof f.areaSqm === "number" && Number.isFinite(f.areaSqm) && f.areaSqm > 0
            ? Math.round(f.areaSqm * 100) / 100
            : undefined;
        let floor = f.floorName ? normalizeFloorName(f.floorName) : "";
        if (!floor) {
          if (/지하|B/i.test(gb) && no > 0) floor = `B${no}`;
          else if (/옥탑|PH|RF/i.test(gb)) floor = no > 1 ? `옥탑${no}` : "옥탑";
          else if (no > 0) floor = `${no}F`;
          else floor = `${idx + 1}F`;
        }
        // 면적 없는 순수 옥탑/부속행 제외
        if (/옥탑/.test(floor) && (!area || area <= 0)) return null;
        const purpose = String(f.mainPurpose || "").trim();
        const defaultUse = purpose || (floor === "1F" ? "근린생활시설" : "업무시설");
        const { unitNo } = toUnitPrefixAndBase(floor);
        return {
          id: `scaffold-${floor.toLowerCase()}-${idx}`,
          floor,
          unit: unitNo,
          use: defaultUse,
          ...(area ? { areaSqm: area } : {}),
          depositManwon: 0,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          leaseExpiry: "",
          status: "unconfirmed" as RentRollStatus,
        } satisfies RentRollRowItem;
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    if (mapped.length > 0) {
      return mapped.sort((a, b) => rankFloorTopDown(b.floor) - rankFloorTopDown(a.floor));
    }
  }

  const generated: RentRollRowItem[] = [];
  for (let f = floorsAbove; f >= 1; f--) {
    generated.push({
      id: `scaffold-${f}f`,
      floor: `${f}F`,
      unit: `${f}01호`,
      use: f === 1 ? "근린생활시설" : "업무시설",
      depositManwon: 0,
      monthlyRentManwon: 0,
      maintenanceManwon: 0,
      leaseExpiry: "",
      status: "unconfirmed",
    });
  }
  for (let b = 1; b <= floorsBelow; b++) {
    generated.push({
      id: `scaffold-b${b}`,
      floor: `B${b}`,
      unit: `B${b}01호`,
      use: "근린생활시설",
      depositManwon: 0,
      monthlyRentManwon: 0,
      maintenanceManwon: 0,
      leaseExpiry: "",
      status: "unconfirmed",
    });
  }
  return generated;
}

export function RentRollGrid({
  rows,
  onChange,
  floorsAbove = 5,
  floorsBelow = 1,
  buildingFloors,
  askingPriceManwon,
  extraToolbarAction,
  disableAutoScaffold = false,
  className = "",
  activeRowId = null,
  onActiveRowChange,
  areaDisplayUnit,
  onChangeAreaDisplayUnit,
  defaultCompactColumns = false,
  onOpenUnifiedIntake,
  onRequestAddressLookup,
}: RentRollGridProps) {
  const [isMobile, setIsMobile] = useState<boolean>(false);
  const [isCompact, setIsCompact] = useState<boolean>(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [activeCell, setActiveCell] = useState<{ rowIdx: number; colKey: string } | null>(null);
  const [cellDraft, setCellDraft] = useState<{ key: string; value: string } | null>(null);
  const [isAiDrawerOpen, setIsAiDrawerOpen] = useState<boolean>(false);
  const [aiRawText, setAiRawText] = useState<string>("");
  const [isAiParsing, setIsAiParsing] = useState<boolean>(false);
  const [pendingAiRows, setPendingAiRows] = useState<{
    rows: RentRollRowItem[];
    source: "table" | "ai";
  } | null>(null);
  const [showExclusiveArea, setShowExclusiveArea] = useState<boolean>(false);
  const [showAllColumns, setShowAllColumns] = useState<boolean>(() => !defaultCompactColumns);
  const [internalAreaUnit, setInternalAreaUnit] = useState<"sqm" | "pyeong">("sqm");
  const [undoStack, setUndoStack] = useState<RentRollRowItem[][]>([]);
  const [contextMenuRowIdx, setContextMenuRowIdx] = useState<number | null>(null);
  const prevNonVacantRef = useRef<Record<string, { use: string; tenantName?: string }>>({});
  const containerRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const effectiveAreaUnit: "sqm" | "pyeong" = areaDisplayUnit ?? internalAreaUnit;

  useEffect(() => {
    if (areaDisplayUnit) return;
    try {
      const saved = window.localStorage.getItem(RENTROLL_AREA_UNIT_STORAGE_KEY);
      if (saved === "pyeong" || saved === "sqm") {
        setInternalAreaUnit(saved);
      }
    } catch {
      // ignore storage failure
    }
  }, [areaDisplayUnit]);

  const handleSetAreaUnit = (nextUnit: "sqm" | "pyeong") => {
    setCellDraft(null);
    if (onChangeAreaDisplayUnit) {
      onChangeAreaDisplayUnit(nextUnit);
    } else {
      setInternalAreaUnit(nextUnit);
    }
    try {
      window.localStorage.setItem(RENTROLL_AREA_UNIT_STORAGE_KEY, nextUnit);
    } catch {
      // ignore storage failure
    }
  };

  const commitRowsWithUndo = useCallback(
    (nextRows: RentRollRowItem[], recordHistory = true) => {
      if (recordHistory) {
        setUndoStack((prev) => [...prev.slice(-19), rows.map((r) => ({ ...r }))]);
      }
      onChange(nextRows);
    },
    [rows, onChange],
  );

  const handleUndoHistory = useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setCellDraft(null);
    setPasteNotice("↩ 이전 표 상태로 되돌렸습니다.");
    setTimeout(() => setPasteNotice(null), 4000);
    onChange(previous);
  }, [undoStack, onChange]);

  // Responsive width detection (<640px mobile cards; desktop always shows single-header Excel table)
  useEffect(() => {
    const checkWidth = () => {
      setIsMobile(window.innerWidth < 640);
    };
    checkWidth();
    window.addEventListener("resize", checkWidth);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && containerRef.current) {
      observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = entry.contentRect.width;
          if (w > 0) {
            setIsCompact(w < 540);
          }
        }
      });
      observer.observe(containerRef.current);
    }

    return () => {
      window.removeEventListener("resize", checkWidth);
      observer?.disconnect();
    };
  }, []);

  // Pre-fill scaffolding if rows empty
  useEffect(() => {
    if (disableAutoScaffold) return;
    if (!rows || rows.length === 0) {
      const scaffold = generateFloorScaffolding(floorsAbove, floorsBelow, buildingFloors);
      onChange(scaffold);
    }
  }, [disableAutoScaffold, rows, floorsAbove, floorsBelow, buildingFloors, onChange]);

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
      const restoredUse =
        row.status === "vacant"
          ? saved?.use ?? (isResetPlaceholderUse ? "" : row.use)
          : isResetPlaceholderUse
          ? ""
          : row.use;
      const restoredTenant =
        row.status === "vacant"
          ? saved?.tenantName ?? (row.tenantName === "공실" ? undefined : row.tenantName)
          : row.tenantName;
      handleUpdateRow(index, {
        status,
        use: restoredUse,
        tenantName: restoredTenant,
      });
    }
  };

  const handleExpiryChange = (index: number, rawExpiry: string) => {
    const parsed = parseLeaseExpiryDate(rawExpiry);
    handleUpdateRow(index, {
      leaseExpiry: rawExpiry,
      normalizedExpiry: parsed.normalized,
      isExpired: parsed.isExpired,
    });
  };

  const handleAddRow = useCallback(() => {
    let maxGround = 0;
    for (const r of rows) {
      const norm = normalizeFloorName(r.floor);
      if (!/^B/i.test(norm)) {
        const m = norm.match(/(\d+)/);
        if (m) {
          const n = parseInt(m[1], 10);
          if (n > maxGround) maxGround = n;
        }
      }
    }
    const nextFloorNum = maxGround + 1;
    const nextFloorName = `${nextFloorNum}F`;

    const newRow: RentRollRowItem = {
      id: `rr-${Date.now()}-${rows.length}`,
      floor: nextFloorName,
      unit: `${nextFloorNum}01호`,
      use: "근린생활시설",
      depositManwon: 0,
      monthlyRentManwon: 0,
      maintenanceManwon: 0,
      leaseExpiry: "",
      status: "unconfirmed",
    };
    onChange([newRow, ...rows]);
  }, [rows, onChange]);

  const handleSplitUnitAt = useCallback(
    (index: number) => {
      const source = rows[index];
      if (!source) return;
      const floorNorm = normalizeFloorName(source.floor || "1F");
      const sameFloorRows = rows.filter(
        (r) => normalizeFloorName(r.floor || "") === floorNorm
      );
      const { prefix } = toUnitPrefixAndBase(floorNorm);

      let maxSub = 0;
      for (const r of sameFloorRows) {
        const m = String(r.unit || "").match(/(\d{2,4})/);
        if (m) {
          const tail = parseInt(m[1].slice(-2), 10);
          if (Number.isFinite(tail) && tail > maxSub) maxSub = tail;
        }
      }

      const nextRows = [...rows];
      let firstUnit = source.unit?.trim() || "";
      if (!firstUnit) {
        firstUnit = `${prefix || "1"}01호`;
        nextRows[index] = { ...source, unit: firstUnit };
        maxSub = Math.max(maxSub, 1);
      } else if (maxSub === 0) {
        maxSub = sameFloorRows.length;
      }
      const nextSubStr = String(maxSub + 1).padStart(2, "0");
      const nextUnit = `${prefix || "1"}${nextSubStr}호`;

      const inserted: RentRollRowItem = {
        id: `rr-${Date.now()}-${rows.length}-${nextSubStr}`,
        floor: source.floor || floorNorm,
        unit: nextUnit,
        use: source.use && source.use !== "공실" ? source.use : "근린생활시설",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        leaseExpiry: "",
        status: "unconfirmed",
      };
      nextRows.splice(index + 1, 0, inserted);
      onChange(nextRows);
      setActiveCell({ rowIdx: index + 1, colKey: "tenantName" });
    },
    [rows, onChange]
  );

  const insertRowAt = useCallback(
    (insertIndex: number) => {
      const refRow = rows[insertIndex] || rows[insertIndex - 1];
      const floor = refRow?.floor || "1F";
      const { unitNo } = toUnitPrefixAndBase(floor);
      const newRow: RentRollRowItem = {
        id: `rr-${Date.now()}-${rows.length}`,
        floor,
        unit: unitNo,
        use: refRow?.use && refRow.use !== "공실" ? refRow.use : "근린생활시설",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        leaseExpiry: "",
        status: "unconfirmed",
      };
      const next = [...rows];
      next.splice(Math.max(0, Math.min(insertIndex, next.length)), 0, newRow);
      commitRowsWithUndo(next);
      setActiveCell({ rowIdx: insertIndex, colKey: "floor" });
    },
    [commitRowsWithUndo, rows],
  );

  const duplicateRowAt = useCallback(
    (index: number) => {
      const source = rows[index];
      if (!source) return;
      const cloned: RentRollRowItem = {
        ...source,
        id: `rr-dup-${Date.now()}-${rows.length}`,
      };
      const next = [...rows];
      next.splice(index + 1, 0, cloned);
      commitRowsWithUndo(next);
      setActiveCell({ rowIdx: index + 1, colKey: "unit" });
    },
    [commitRowsWithUndo, rows],
  );

  const handleDeleteRow = (index: number) => {
    if (rows.length <= 1) return;
    const removed = rows[index];
    const nextRows = rows.filter((_, idx) => idx !== index);
    commitRowsWithUndo(nextRows);
    if (removed) {
      setDeletedRowBackup({ row: removed, index });
    }
  };

  const [deletedRowBackup, setDeletedRowBackup] = useState<{
    row: RentRollRowItem;
    index: number;
  } | null>(null);

  const handleUndoDeleteRow = () => {
    if (!deletedRowBackup) return;
    const next = [...rows];
    const insertAt = Math.min(Math.max(0, deletedRowBackup.index), next.length);
    next.splice(insertAt, 0, deletedRowBackup.row);
    onChange(next);
    setDeletedRowBackup(null);
  };

  // TSV Clipboard Paste Handler
  const applyTsvText = useCallback(
    (clipboardData: string): boolean => {
      if (!clipboardData || (!clipboardData.includes("\t") && !clipboardData.includes("\n"))) {
        return false;
      }
      const result = parseTsvRentRoll(clipboardData, rows.length + 1);
      if (result.rows.length > 0) {
        const sortedRows = [...result.rows].sort(
          (a, b) => rankFloorTopDown(b.floor) - rankFloorTopDown(a.floor)
        );
        onChange(sortedRows);
        setPasteNotice(
          result.hasUnitMistakes
            ? "⚠️ 엑셀 데이터 중 원 단위(예: 50,000,000)가 감지되어 만 원(5,000만 원)으로 자동 보정되었습니다."
            : `✓ ${sortedRows.length}개 행이 최고층→지하순으로 반영되었습니다.`
        );
        setTimeout(() => setPasteNotice(null), 8000);
        return true;
      }
      return false;
    },
    [onChange, rows.length]
  );

  const handlePaste = (e: React.ClipboardEvent) => {
    const clipboardData = e.clipboardData.getData("text");
    if (!clipboardData || (!clipboardData.includes("\t") && !clipboardData.includes("\n"))) {
      return;
    }
    // 단일 열 세로 붙여넣기 (탭 없이 개행만 있고, 현재 선택된 셀이 층이 아닌 단일 컬럼일 때)
    if (
      !clipboardData.includes("\t") &&
      activeCell &&
      activeCell.colKey !== "floor"
    ) {
      const colLines = clipboardData
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      if (colLines.length >= 2) {
        const key = activeCell.colKey;
        const isNumericCol =
          key === "depositManwon" ||
          key === "monthlyRentManwon" ||
          key === "maintenanceManwon" ||
          key === "areaSqm" ||
          key === "exclusiveAreaSqm";
        if (isNumericCol || key === "tenantName" || key === "use" || key === "unit" || key === "leaseExpiry") {
          e.preventDefault();
          const nextRows = rows.map((r) => ({ ...r }));
          for (let offset = 0; offset < colLines.length; offset++) {
            const targetIdx = activeCell.rowIdx + offset;
            if (targetIdx >= nextRows.length) break;
            const rawVal = colLines[offset];
            if (isNumericCol) {
              const numVal = Number(rawVal.replace(/,/g, ""));
              if (Number.isFinite(numVal) && numVal >= 0) {
                if (key === "areaSqm" || key === "exclusiveAreaSqm") {
                  const sqm = effectiveAreaUnit === "pyeong" ? Number((numVal * 3.305785).toFixed(2)) : numVal;
                  (nextRows[targetIdx] as Record<string, unknown>)[key] = sqm;
                } else {
                  (nextRows[targetIdx] as Record<string, unknown>)[key] = numVal;
                }
              }
            } else {
              (nextRows[targetIdx] as Record<string, unknown>)[key] = rawVal;
            }
          }
          commitRowsWithUndo(nextRows);
          setCellDraft(null);
          setPasteNotice(`✓ 선택한 열에 ${Math.min(colLines.length, nextRows.length - activeCell.rowIdx)}개 값을 채웠습니다.`);
          setTimeout(() => setPasteNotice(null), 5000);
          return;
        }
      }
    }
    e.preventDefault();
    applyTsvText(clipboardData);
  };

  const handleClickPasteFromClipboard = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === "function") {
        const text = await navigator.clipboard.readText();
        if (applyTsvText(text)) return;
      }
    } catch {
      // Fallback if clipboard read permission denied
    }
    setPasteNotice("💡 아래 표의 아무 칸이나 클릭한 뒤 복사한 임대 표를 붙여넣어 주세요.");
    setTimeout(() => setPasteNotice(null), 6000);
  };

  const isStructuredTableInput = useMemo(() => {
    const trimmed = aiRawText.trim();
    if (trimmed.length < 4) return false;
    if (trimmed.includes("\t")) return true;
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    return lines.some((l) => (l.match(/\|/g) || []).length >= 2);
  }, [aiRawText]);

  const detectedTablePreview = useMemo(() => {
    if (!isStructuredTableInput) return null;
    const parsed = parseTsvRentRoll(aiRawText, 1);
    return parsed.rows.length > 0 ? parsed : null;
  }, [aiRawText, isStructuredTableInput]);

  const applyParsedAiRows = (mappedRows: RentRollRowItem[], source: "table" | "ai") => {
    const sorted = [...mappedRows].sort(
      (a, b) => rankFloorTopDown(b.floor) - rankFloorTopDown(a.floor)
    );
    onChange(sorted);
    setPendingAiRows(null);
    setIsAiDrawerOpen(false);
    setAiRawText("");
    setPasteNotice(
      source === "table"
        ? `✓ 붙여넣은 표에서 ${sorted.length}개 호실을 자동 반영했습니다.`
        : `✓ AI가 텍스트에서 ${sorted.length}개 호실 임대 현황을 자동 구성했습니다.`
    );
    setTimeout(() => setPasteNotice(null), 8000);
  };

  const handleParseAiText = async () => {
    const trimmed = aiRawText.trim();
    if (trimmed.length < 5) {
      setPasteNotice("임대차 내역 텍스트를 5자 이상 입력해 주세요.");
      return;
    }

    if (detectedTablePreview && detectedTablePreview.rows.length > 0) {
      if (hasExistingRentRollData(rows)) {
        setPendingAiRows({ rows: detectedTablePreview.rows, source: "table" });
      } else {
        applyParsedAiRows(detectedTablePreview.rows, "table");
      }
      return;
    }

    setIsAiParsing(true);
    setPasteNotice(null);
    try {
      const res = await fetch("/api/broker/rent-roll/parse-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.floorLeases) && data.floorLeases.length > 0) {
      const mapped = mapTextParsedFloorLeasesToRentRollRows(data.floorLeases, "ai");
        if (hasExistingRentRollData(rows)) {
          setPendingAiRows({ rows: mapped, source: "ai" });
        } else {
          applyParsedAiRows(mapped, "ai");
        }
      } else {
        setPasteNotice(
          data?.error || "텍스트에서 임대차 내역을 인식하지 못했습니다. 층/금액을 확인해 주세요."
        );
      }
    } catch {
      setPasteNotice("네트워크 연결을 확인한 뒤 다시 시도해 주세요.");
    } finally {
      setIsAiParsing(false);
    }
  };

  // Global paste listener while RentRollGrid is visible on screen
  useEffect(() => {
    const onWindowPaste = (e: ClipboardEvent) => {
      if (!containerRef.current || containerRef.current.offsetParent === null) return;
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA") &&
        !containerRef.current.contains(activeEl)
      ) {
        return;
      }
      if (activeEl?.getAttribute("data-testid") === "rent-roll-ai-textarea") {
        return;
      }
      const text = e.clipboardData?.getData("text") || "";
      if (text && (text.includes("\t") || text.includes("\n"))) {
        e.preventDefault();
        applyTsvText(text);
      }
    };
    window.addEventListener("paste", onWindowPaste);
    return () => window.removeEventListener("paste", onWindowPaste);
  }, [applyTsvText]);

  const focusGridCell = useCallback((targetRowIdx: number, colKey: string): boolean => {
    if (!gridRef.current) return false;
    const direct = gridRef.current.querySelector<HTMLInputElement>(
      `input[data-rr-row="${targetRowIdx}"][data-rr-col="${colKey}"]`
    );
    if (direct && !direct.disabled) {
      direct.focus();
      direct.select?.();
      return true;
    }
    const fallback = gridRef.current.querySelector<HTMLInputElement>(
      `input[data-rr-row="${targetRowIdx}"]:not([disabled])`
    );
    if (fallback) {
      fallback.focus();
      fallback.select?.();
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    if (!activeCell) return;
    focusGridCell(activeCell.rowIdx, activeCell.colKey);
  }, [activeCell, rows.length, focusGridCell]);

  // Keyboard navigation across cells (Excel-like ArrowUp/Down, Enter, Ctrl+D, Ctrl+Z)
  const handleKeyDown = (e: React.KeyboardEvent, rowIdx: number, colKey: string) => {
    if ((e.nativeEvent as { isComposing?: boolean })?.isComposing) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
      if (undoStack.length > 0) {
        e.preventDefault();
        handleUndoHistory();
      }
      return;
    }
    if (e.key === "ArrowDown" || (e.key === "Enter" && !e.shiftKey)) {
      e.preventDefault();
      if (rowIdx >= rows.length - 1) {
        if (e.key === "Enter") {
          handleAddRow();
          setActiveCell({ rowIdx: 0, colKey });
        }
      } else {
        setActiveCell({ rowIdx: rowIdx + 1, colKey });
        focusGridCell(rowIdx + 1, colKey);
      }
    } else if (e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey)) {
      e.preventDefault();
      if (rowIdx > 0) {
        setActiveCell({ rowIdx: rowIdx - 1, colKey });
        focusGridCell(rowIdx - 1, colKey);
      }
    } else if (e.ctrlKey && (e.key === "d" || e.key === "D")) {
      if (rowIdx > 0) {
        e.preventDefault();
        const aboveRow = rows[rowIdx - 1];
        const aboveVal = aboveRow ? aboveRow[colKey as keyof RentRollRowItem] : undefined;
        commitRowsWithUndo(
          rows.map((r, i) => (i === rowIdx ? { ...r, [colKey]: aboveVal } : r)),
        );
      }
    }
  };

  // Summary calculations
  const totals = useMemo(() => {
    const summary = summarizeRentRollContracts(rows);
    const totalDeposit = summary.totalDepositManwon;
    const totalRent = summary.totalMonthlyRentManwon;
    const totalMaintenance = summary.totalMaintenanceManwon;
    const annualRent = summary.annualRentManwon;

    let grossYieldPct: number | null = null;
    let noiCapRatePct: number | null = null;
    if (askingPriceManwon && askingPriceManwon > 0) {
      const netInvestment =
        totalDeposit > 0 && askingPriceManwon > totalDeposit
          ? askingPriceManwon - totalDeposit
          : askingPriceManwon;
      if (netInvestment > 0) {
        grossYieldPct = (annualRent / netInvestment) * 100;
      }
      const annualNoi = annualRent * 0.95; // 표준 운영비(OPEX) 5% 차감 기준
      noiCapRatePct = (annualNoi / askingPriceManwon) * 100;
    }

    const basicFilledCount = rows.filter((r) =>
      Boolean(r.floor?.trim() && (r.unit?.trim() || r.use?.trim()))
    ).length;

    const totalAreaSqm = rows.reduce(
      (sum, r) => sum + (typeof r.areaSqm === "number" && r.areaSqm > 0 ? r.areaSqm : 0),
      0,
    );

    return {
      totalDeposit,
      totalRent,
      totalMaintenance,
      annualRent,
      totalAreaSqm,
      capRate: grossYieldPct,
      grossYieldPct,
      noiCapRatePct,
      confirmedCount: summary.confirmedContractCount,
      unenteredCount: summary.unenteredOccupiedCount,
      confirmedUnitCount: summary.confirmedUnitCount,
      totalUnitCount: summary.totalUnitCount,
      unconfirmedUnitCount: summary.unconfirmedUnitCount,
      groupedContractCount: summary.groupedContractCount,
      basicFilledCount,
    };
  }, [rows, askingPriceManwon]);

  const activeRow =
    (activeCell && rows[activeCell.rowIdx]) ||
    (activeRowId ? rows.find((r) => r.id === activeRowId) : null) ||
    null;
  const showExclusiveCol =
    showExclusiveArea || rows.some((r) => (r.exclusiveAreaSqm ?? 0) > 0);

  if (isMobile) {
    return (
      <div onPaste={handlePaste}>
        {pasteNotice && (
          <div className="p-3 mb-3 bg-[#FEF3C7] text-[#92400E] text-sm font-semibold rounded-xl border border-[#FDE68A]">
            {pasteNotice}
          </div>
        )}
        <MobileRentRollCards
          rows={rows}
          onChange={onChange}
          onAddFloor={handleAddRow}
          areaDisplayUnit={effectiveAreaUnit}
          className={className}
        />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`space-y-2.5 ${className}`}
      onPaste={handlePaste}
      data-testid="rent-roll-grid"
      data-compact={isCompact ? "true" : "false"}
    >
      {/* Notice & TSV paste banner */}
      {pasteNotice && (
        <div
          role="alert"
          className="p-3 bg-[#FEF3C7] text-[#92400E] text-sm font-medium rounded-xl border border-[#FDE68A] flex items-center justify-between"
        >
          <span>{pasteNotice}</span>
          <button
            type="button"
            onClick={() => setPasteNotice(null)}
            className="min-h-[44px] px-3 text-[#92400E] font-bold text-sm hover:underline cursor-pointer ml-2 shrink-0"
          >
            닫기
          </button>
        </div>
      )}

      {/* Unified Toolbar (모든 핵심 입력 도구를 전면에 배치) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] px-3 py-2 text-[#475569] text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-[#334155]">층별 임대차 표</span>
          {/* 전역 면적 단위 단일 토글: [㎡ | 평] */}
          <div
            role="group"
            aria-label="면적 표시·입력 단위 선택"
            data-testid="rent-roll-area-unit-toggle"
            className="inline-flex items-center rounded-md border border-[#CBD5E1] bg-white p-0.5"
          >
            <button
              type="button"
              data-testid="rent-roll-area-unit-sqm"
              aria-pressed={effectiveAreaUnit === "sqm"}
              onClick={() => handleSetAreaUnit("sqm")}
              className={`min-h-[34px] px-2.5 py-0.5 rounded text-sm font-bold cursor-pointer transition ${
                effectiveAreaUnit === "sqm"
                  ? "bg-[#1D4ED8] text-white"
                  : "text-[#475569] hover:bg-slate-100"
              }`}
            >
              ㎡
            </button>
            <button
              type="button"
              data-testid="rent-roll-area-unit-pyeong"
              aria-pressed={effectiveAreaUnit === "pyeong"}
              onClick={() => handleSetAreaUnit("pyeong")}
              className={`min-h-[34px] px-2.5 py-0.5 rounded text-sm font-bold cursor-pointer transition ${
                effectiveAreaUnit === "pyeong"
                  ? "bg-[#1D4ED8] text-white"
                  : "text-[#475569] hover:bg-slate-100"
              }`}
            >
              평
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {extraToolbarAction}
          <button
            type="button"
            data-testid="rent-roll-ai-parse-btn"
            aria-expanded={isAiDrawerOpen}
            onClick={() => setIsAiDrawerOpen((p) => !p)}
            className={`min-h-[44px] px-3 py-1.5 rounded-md border text-sm font-bold cursor-pointer transition whitespace-nowrap ${
              isAiDrawerOpen
                ? "bg-[#1E293B] text-white border-[#1E293B]"
                : "bg-white hover:bg-[#F1F5F9] text-[#1D1D1F] border-[#CBD5E1]"
            }`}
          >
            AI 글 정리
          </button>
          <button
            type="button"
            data-testid="rent-roll-paste-btn"
            onClick={handleClickPasteFromClipboard}
            className="min-h-[44px] px-3 py-1.5 rounded-md bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] text-[#1D1D1F] text-sm font-bold cursor-pointer transition whitespace-nowrap"
          >
            📋 표 붙여넣기
          </button>
          {undoStack.length > 0 && (
            <button
              type="button"
              data-testid="rent-roll-undo-btn"
              onClick={handleUndoHistory}
              className="min-h-[44px] px-3 py-1.5 rounded-md bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-sm font-bold cursor-pointer transition whitespace-nowrap"
            >
              ↩ 되돌리기
            </button>
          )}
          <button
            type="button"
            data-testid="rent-roll-exclusive-toggle"
            aria-pressed={showExclusiveCol}
            onClick={() => setShowExclusiveArea((prev) => !prev)}
            className={`min-h-[44px] px-3 py-1.5 rounded-md border text-sm font-bold cursor-pointer shrink-0 transition whitespace-nowrap ${
              showExclusiveCol
                ? "bg-[#1E293B] text-white border-[#1E293B]"
                : "bg-white hover:bg-[#F1F5F9] border-[#CBD5E1] text-[#334155]"
            }`}
          >
            {effectiveAreaUnit === "pyeong" ? "전용면적(평)" : "전용면적(㎡)"}
          </button>
          <button
            type="button"
            data-testid="rent-roll-columns-toggle"
            aria-pressed={!showAllColumns}
            onClick={() => setShowAllColumns((prev) => !prev)}
            className="min-h-[44px] px-3 py-1.5 rounded-md bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] text-[#334155] text-sm font-bold cursor-pointer shrink-0 transition whitespace-nowrap"
          >
            {showAllColumns ? "간편 6열 보기" : "전체 열 보기"}
          </button>
          <button
            type="button"
            data-testid="rent-roll-add-floor-btn"
            onClick={handleAddRow}
            className="min-h-[44px] px-3 py-1.5 rounded-md bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] text-[#1D4ED8] text-sm font-bold cursor-pointer shrink-0 transition"
          >
            + 층 추가
          </button>
        </div>
      </div>

      {/* Inline AI Text Parser Drawer */}
      {isAiDrawerOpen && (
        <div
          data-testid="rent-roll-ai-drawer"
          className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#1D1D1F]">
              문자·카톡·메모 또는 표 데이터를 붙여넣으면 층별 임대차표로 자동 정리합니다
            </span>
          </div>
          <textarea
            rows={3}
            data-testid="rent-roll-ai-textarea"
            data-v4-input="true"
            value={aiRawText}
            onChange={(e) => {
              setAiRawText(e.target.value);
              setPendingAiRows(null);
            }}
            placeholder="예: 1층 카페 5000/400, 2층 사무실 3000/200, 3층 공실"
            className="w-full rounded-md border border-[#94A3B8] bg-white px-3 py-2 text-sm font-semibold text-[#1D1D1F] outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
          />
          {detectedTablePreview && (
            <div
              data-testid="rent-roll-ai-table-detected"
              className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-900"
            >
              ✓ 표 형식 자동 인식: {detectedTablePreview.rows.length}개 호실 즉시 반영 가능 ({detectedTablePreview.summaryMessage})
            </div>
          )}
          {pendingAiRows && (
            <div
              data-testid="rent-roll-ai-overwrite-confirm"
              className="rounded-md border border-amber-300 bg-amber-50 p-3 space-y-2 text-sm text-amber-950"
            >
              <p className="font-bold">
                ⚠️ 기존에 입력된 임대차 내역({rows.length}행)을 새로 인식한{" "}
                {pendingAiRows.rows.length}개 호실로 덮어쓸까요?
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingAiRows(null)}
                  className="min-h-[44px] px-3 py-1.5 rounded-md bg-white border border-[#CBD5E1] text-[#334155] text-sm font-bold cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="button"
                  data-testid="rent-roll-ai-confirm-overwrite-btn"
                  onClick={() =>
                    applyParsedAiRows(pendingAiRows.rows, pendingAiRows.source)
                  }
                  className="min-h-[44px] px-3.5 py-1.5 rounded-md bg-amber-700 hover:bg-amber-800 text-white text-sm font-bold cursor-pointer"
                >
                  기존 표 덮어쓰기 ({pendingAiRows.rows.length}행)
                </button>
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPendingAiRows(null);
                setIsAiDrawerOpen(false);
              }}
              className="min-h-[44px] px-3.5 py-1.5 rounded-md bg-white border border-[#CBD5E1] text-[#334155] text-sm font-bold cursor-pointer"
            >
              닫기
            </button>
            <button
              type="button"
              data-testid="rent-roll-ai-submit-btn"
              disabled={isAiParsing}
              onClick={handleParseAiText}
              className="min-h-[44px] px-4 py-1.5 rounded-md bg-[#1E293B] hover:bg-[#1D1D1F] disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
            >
              {detectedTablePreview
                ? `표 ${detectedTablePreview.rows.length}행 바로 채우기`
                : isAiParsing
                ? "분석 중…"
                : "AI로 표 채우기"}
            </button>
          </div>
        </div>
      )}

      {/* Spreadsheet Table (Single Header Row, Compact Excel Ergonomics) */}
      <div
        ref={gridRef}
        role="grid"
        aria-label="층별 임대차 현황 입력표"
        className="overflow-hidden rounded-lg border border-[#CBD5E1] bg-white"
      >
        <div data-testid="rent-roll-scroll-container" className="overflow-x-auto">
          <table className={`w-full ${showAllColumns ? "min-w-[1080px]" : "min-w-[680px]"} border-collapse text-sm`}>
            <thead>
              <tr className="bg-[#1E293B] text-white text-sm font-bold">
                <th className="sticky left-0 z-20 bg-[#1E293B] py-2.5 px-1.5 text-center w-[64px] min-w-[64px] border-r border-slate-700">층</th>
                {showAllColumns && (
                  <th className="sticky left-[64px] z-20 bg-[#1E293B] py-2.5 px-1.5 text-center w-[88px] min-w-[88px] border-r border-slate-700">호실</th>
                )}
                <th className="py-2.5 px-2 text-left min-w-[130px] border-r border-slate-700">임차인</th>
                <th className="py-2.5 px-2 text-left min-w-[120px] border-r border-slate-700">업종/용도</th>
                {showAllColumns && (
                  <th className="py-2.5 px-1.5 text-right min-w-[84px] border-r border-slate-700">
                    {effectiveAreaUnit === "pyeong" ? "면적(평)" : "면적(㎡)"}
                  </th>
                )}
                {showAllColumns && showExclusiveCol && (
                  <th className="py-2.5 px-1.5 text-right min-w-[84px] border-r border-slate-700">
                    {effectiveAreaUnit === "pyeong" ? "전용(평)" : "전용(㎡)"}
                  </th>
                )}
                <th className="py-2.5 px-1.5 text-right min-w-[104px] border-r border-slate-700">보증금(만)</th>
                <th className="py-2.5 px-1.5 text-right min-w-[88px] border-r border-slate-700">월세(만)</th>
                {showAllColumns && (
                  <th className="py-2.5 px-1.5 text-right min-w-[82px] border-r border-slate-700">관리비(만)</th>
                )}
                {showAllColumns && (
                  <th className="py-2.5 px-1.5 text-center min-w-[108px] border-r border-slate-700">만기일</th>
                )}
                <th className="py-2.5 px-1.5 text-center min-w-[144px] border-r border-slate-700">상태</th>
                <th className="py-2.5 px-1.5 text-center min-w-[92px]">호실·관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {rows.length === 0 && (
                <tr>
                  <td
                    colSpan={showAllColumns ? (showExclusiveCol ? 12 : 11) : 7}
                    className="p-5 bg-[#F8FAFC]"
                  >
                    <div
                      data-testid="rentroll-starter-cards"
                      className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
                    >
                      <button
                        type="button"
                        data-testid="rentroll-starter-intake-btn"
                        onClick={() => {
                          if (onOpenUnifiedIntake) {
                            onOpenUnifiedIntake();
                          } else {
                            setIsAiDrawerOpen(true);
                          }
                        }}
                        className="min-h-[76px] rounded-xl border-2 border-[#1D4ED8] bg-white hover:bg-blue-50/70 p-3 text-left space-y-1 cursor-pointer transition"
                      >
                        <p className="text-sm font-extrabold text-[#1D4ED8]">
                          📥 받은 자료 그대로 넣기
                        </p>
                        <p className="text-sm text-[#475569]">
                          엑셀 · 표 사진 · PDF · 카톡 문자를 바로 정리
                        </p>
                      </button>
                      <button
                        type="button"
                        data-testid="rentroll-starter-ledger-btn"
                        onClick={() => {
                          if (onRequestAddressLookup) {
                            onRequestAddressLookup();
                          } else {
                            handleAddRow();
                          }
                        }}
                        className="min-h-[76px] rounded-xl border border-[#CBD5E1] bg-white hover:bg-slate-50 p-3 text-left space-y-1 cursor-pointer transition"
                      >
                        <p className="text-sm font-extrabold text-[#1D1D1F]">
                          🏢 주소로 대장 층 불러오기
                        </p>
                        <p className="text-sm text-[#475569]">
                          건축물대장 지상·지하 층과 면적을 자동 세팅
                        </p>
                      </button>
                      <button
                        type="button"
                        data-testid="rentroll-starter-manual-btn"
                        onClick={handleAddRow}
                        className="min-h-[76px] rounded-xl border border-[#CBD5E1] bg-white hover:bg-slate-50 p-3 text-left space-y-1 cursor-pointer transition"
                      >
                        <p className="text-sm font-extrabold text-[#1D1D1F]">
                          ✏️ 빈 표에 직접 입력
                        </p>
                        <p className="text-sm text-[#475569]">
                          1층 행부터 추가해 엑셀처럼 직접 입력
                        </p>
                      </button>
                    </div>
                  </td>
                </tr>
              )}
              {rows.map((row, idx) => {
                const effectiveStatus = resolveEffectiveRentRollStatus(row);
                const isVacant = effectiveStatus === "vacant";
                const isOwner = effectiveStatus === "owner";
                const isUnconfirmed = effectiveStatus === "unconfirmed";
                const isFree = effectiveStatus === "free";
                const isMergedContract = effectiveStatus === "merged_contract";
                const isAmountExcluded =
                  isVacant || isOwner || isUnconfirmed || isFree || isMergedContract;
                const isSuspicious = Boolean(row.unitMistakeWarning);
                const rowKey = row.id || String(idx);
                const isActiveResumeRow = Boolean(activeRowId && row.id === activeRowId);
                const stickyBg = isVacant
                  ? "bg-[#FFFBEB]"
                  : isUnconfirmed
                  ? "bg-[#FFF7ED]"
                  : isOwner || isFree || isMergedContract
                  ? "bg-[#F8FAFC]"
                  : isSuspicious
                  ? "bg-[#FEFCE8]"
                  : isActiveResumeRow
                  ? "bg-[#EFF6FF]"
                  : idx % 2 === 0
                  ? "bg-white"
                  : "bg-[#FAFCFF]";

                return (
                  <tr
                    key={rowKey}
                    role="row"
                    data-rr-row-id={row.id || undefined}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenuRowIdx((prev) => (prev === idx ? null : idx));
                    }}
                    onFocusCapture={() => {
                      setActiveCell((prev) =>
                        prev?.rowIdx === idx ? prev : { rowIdx: idx, colKey: "floor" }
                      );
                      if (row.id) onActiveRowChange?.(row.id);
                    }}
                    className={`transition-colors ${
                      isActiveResumeRow
                        ? "bg-blue-50/60"
                        : isVacant
                        ? "bg-amber-50/40"
                        : isUnconfirmed
                        ? "bg-orange-50/40"
                        : isOwner || isFree || isMergedContract
                        ? "bg-slate-50/80"
                        : isSuspicious
                        ? "bg-[#FEFCE8]"
                        : idx % 2 === 0
                        ? "bg-white hover:bg-blue-50/30"
                        : "bg-[#FAFCFF] hover:bg-blue-50/30"
                    }`}
                  >
                    {/* Floor */}
                    <td className={`sticky left-0 z-10 ${stickyBg} p-1 w-[64px] min-w-[64px] border-r border-[#E2E8F0]`}>
                      <input
                        type="text"
                        aria-label={`${idx + 1}행 층`}
                        data-rr-cell={`${idx}:floor`}
                        data-rr-row={idx}
                        data-rr-col="floor"
                        value={row.floor}
                        onChange={(e) => handleUpdateRow(idx, { floor: e.target.value })}
                        onBlur={(e) =>
                          handleUpdateRow(idx, { floor: normalizeFloorName(e.target.value) })
                        }
                        onKeyDown={(e) => handleKeyDown(e, idx, "floor")}
                        className="w-full h-9 rounded-md border border-transparent hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white bg-slate-50/70 px-1 text-center font-extrabold text-sm text-[#0F172A] outline-none"
                      />
                    </td>

                    {/* Unit */}
                    {showAllColumns && (
                      <td className={`sticky left-[64px] z-10 ${stickyBg} p-1 w-[88px] min-w-[88px] border-r border-[#E2E8F0]`}>
                        <input
                          type="text"
                          aria-label={`${idx + 1}행 호실`}
                          data-rr-cell={`${idx}:unit`}
                          data-rr-row={idx}
                          data-rr-col="unit"
                          value={row.unit}
                          placeholder="호실"
                          onChange={(e) => handleUpdateRow(idx, { unit: e.target.value })}
                          onKeyDown={(e) => handleKeyDown(e, idx, "unit")}
                          className="w-full h-9 rounded-md border border-transparent hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white bg-transparent px-1.5 text-center text-sm font-semibold text-[#334155] outline-none"
                        />
                        {row.contractGroup && (
                          <div
                            data-testid={`rentroll-contract-group-${idx}`}
                            className="mt-0.5 rounded bg-blue-50 px-1 py-0.5 text-center text-sm font-bold text-[#1D4ED8] truncate"
                          >
                            통합:{row.contractGroup}
                          </div>
                        )}
                      </td>
                    )}

                    {/* Tenant Name */}
                    <td className="p-1 min-w-[130px] border-r border-[#E2E8F0]">
                      <input
                        type="text"
                        aria-label={`${idx + 1}행 임차인`}
                        data-rr-cell={`${idx}:tenantName`}
                        data-rr-row={idx}
                        data-rr-col="tenantName"
                        disabled={isVacant}
                        value={isVacant ? "" : row.tenantName ?? ""}
                        placeholder={isVacant ? "-" : isOwner ? "자가사옥" : "상호명"}
                        onChange={(e) => handleUpdateRow(idx, { tenantName: e.target.value })}
                        onKeyDown={(e) => handleKeyDown(e, idx, "tenantName")}
                        className={`w-full h-9 rounded-md border border-transparent px-1.5 text-sm font-semibold outline-none ${
                          isVacant
                            ? "bg-transparent text-slate-400"
                            : "hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white bg-transparent text-[#0F172A]"
                        }`}
                      />
                    </td>

                    {/* Use / Sector */}
                    <td className="p-1 min-w-[120px] border-r border-[#E2E8F0]">
                      <input
                        type="text"
                        aria-label={`${idx + 1}행 용도 및 업종`}
                        data-rr-cell={`${idx}:use`}
                        data-rr-row={idx}
                        data-rr-col="use"
                        disabled={isVacant}
                        value={row.use}
                        placeholder={isVacant ? "공실" : "카페·사무실"}
                        onChange={(e) => handleUpdateRow(idx, { use: e.target.value })}
                        onKeyDown={(e) => handleKeyDown(e, idx, "use")}
                        className={`w-full h-9 rounded-md border border-transparent px-1.5 text-sm font-semibold outline-none ${
                          isVacant
                            ? "bg-transparent text-amber-800 italic"
                            : "hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white bg-transparent text-[#334155]"
                        }`}
                      />
                    </td>

                    {/* Area (㎡ or 평 per effectiveAreaUnit) */}
                    {showAllColumns && (
                      <td className="p-1 min-w-[84px] border-r border-[#E2E8F0]">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`${idx + 1}행 면적`}
                          data-rr-cell={`${idx}:areaSqm`}
                          data-rr-row={idx}
                          data-rr-col="areaSqm"
                          title={
                            effectiveAreaUnit === "pyeong"
                              ? "숫자(평) 입력 (또는 '100㎡' 입력 시 자동 환산)"
                              : "숫자(㎡) 또는 '33평' 입력 시 자동 환산"
                          }
                          value={
                            cellDraft?.key === `${rowKey}:areaSqm`
                              ? cellDraft.value
                              : formatAreaValueForDisplay(row.areaSqm, effectiveAreaUnit)
                          }
                          placeholder={effectiveAreaUnit === "pyeong" ? "예: 30" : "예: 99.2"}
                          onFocus={() =>
                            setCellDraft({
                              key: `${rowKey}:areaSqm`,
                              value: formatAreaValueForDisplay(row.areaSqm, effectiveAreaUnit),
                            })
                          }
                          onChange={(e) => {
                            const raw = e.target.value;
                            setCellDraft({ key: `${rowKey}:areaSqm`, value: raw });
                            handleUpdateRow(idx, {
                              areaSqm: parseAreaCellValue(raw, effectiveAreaUnit),
                              areaPyeong: undefined,
                              areaSqmIsProxy: undefined,
                            });
                          }}
                          onBlur={(e) => {
                            setCellDraft(null);
                            handleUpdateRow(idx, {
                              areaSqm: parseAreaCellValue(e.target.value, effectiveAreaUnit),
                              areaPyeong: undefined,
                              areaSqmIsProxy: undefined,
                            });
                          }}
                          onKeyDown={(e) => handleKeyDown(e, idx, "areaSqm")}
                          className="w-full h-9 rounded-md border border-transparent hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white bg-transparent px-1 text-right text-sm font-semibold tabular-nums text-[#334155] outline-none"
                        />
                      </td>
                    )}

                    {/* Exclusive Area (㎡ or 평, optional) */}
                    {showAllColumns && showExclusiveCol && (
                      <td className="p-1 min-w-[84px] border-r border-[#E2E8F0]">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`${idx + 1}행 전용면적`}
                          data-rr-cell={`${idx}:exclusiveAreaSqm`}
                          data-rr-row={idx}
                          data-rr-col="exclusiveAreaSqm"
                          title={
                            effectiveAreaUnit === "pyeong"
                              ? "전용면적(평) 입력"
                              : "전용면적(㎡) 또는 '25평' 입력 시 자동 환산"
                          }
                          value={
                            cellDraft?.key === `${rowKey}:exclusiveAreaSqm`
                              ? cellDraft.value
                              : formatAreaValueForDisplay(row.exclusiveAreaSqm, effectiveAreaUnit)
                          }
                          placeholder="-"
                          onFocus={() =>
                            setCellDraft({
                              key: `${rowKey}:exclusiveAreaSqm`,
                              value: formatAreaValueForDisplay(row.exclusiveAreaSqm, effectiveAreaUnit),
                            })
                          }
                          onChange={(e) => {
                            const raw = e.target.value;
                            setCellDraft({ key: `${rowKey}:exclusiveAreaSqm`, value: raw });
                            handleUpdateRow(idx, {
                              exclusiveAreaSqm: parseAreaCellValue(raw, effectiveAreaUnit),
                              areaPyeong: undefined,
                            });
                          }}
                          onBlur={(e) => {
                            setCellDraft(null);
                            handleUpdateRow(idx, {
                              exclusiveAreaSqm: parseAreaCellValue(e.target.value, effectiveAreaUnit),
                              areaPyeong: undefined,
                            });
                          }}
                          onKeyDown={(e) => handleKeyDown(e, idx, "exclusiveAreaSqm")}
                          className="w-full h-9 rounded-md border border-transparent hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white bg-transparent px-1 text-right text-sm font-semibold tabular-nums text-[#334155] outline-none"
                        />
                      </td>
                    )}

                    {/* Deposit (만) */}
                    <td className="p-1 min-w-[104px] border-r border-[#E2E8F0]">
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`${idx + 1}행 보증금`}
                        data-rr-cell={`${idx}:depositManwon`}
                        data-rr-row={idx}
                        data-rr-col="depositManwon"
                        disabled={isAmountExcluded}
                        value={
                          isAmountExcluded
                            ? ""
                            : cellDraft?.key === `${rowKey}:depositManwon`
                            ? cellDraft.value
                            : row.depositManwon || ""
                        }
                        placeholder={
                          isMergedContract
                            ? "통합"
                            : isFree
                            ? "무상"
                            : isUnconfirmed
                            ? "미확인"
                            : isVacant || isOwner
                            ? "-"
                            : "미입력"
                        }
                        onFocus={() => {
                          setActiveCell({ rowIdx: idx, colKey: "depositManwon" });
                          setCellDraft({
                            key: `${rowKey}:depositManwon`,
                            value: row.depositManwon ? String(row.depositManwon) : "",
                          });
                        }}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setCellDraft({ key: `${rowKey}:depositManwon`, value: raw });
                          handleUpdateRow(idx, { depositManwon: parseManwonCellValue(raw) });
                        }}
                        onBlur={(e) => {
                          setCellDraft(null);
                          handleUpdateRow(idx, {
                            depositManwon: parseManwonCellValue(e.target.value),
                          });
                        }}
                        onKeyDown={(e) => handleKeyDown(e, idx, "depositManwon")}
                        className={`w-full h-9 rounded-md border border-transparent px-1.5 text-right font-extrabold text-sm tabular-nums outline-none ${
                          isAmountExcluded
                            ? "bg-transparent text-[#94A3B8] cursor-not-allowed"
                            : "hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white bg-transparent text-[#0F172A]"
                        }`}
                      />
                    </td>

                    {/* Monthly Rent (만) */}
                    <td className="p-1 min-w-[88px] border-r border-[#E2E8F0]">
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`${idx + 1}행 월세`}
                        data-rr-cell={`${idx}:monthlyRentManwon`}
                        data-rr-row={idx}
                        data-rr-col="monthlyRentManwon"
                        disabled={isVacant || isFree || isUnconfirmed || isMergedContract}
                        value={
                          isVacant || isFree || isUnconfirmed || isMergedContract
                            ? ""
                            : cellDraft?.key === `${rowKey}:monthlyRentManwon`
                            ? cellDraft.value
                            : row.monthlyRentManwon || ""
                        }
                        placeholder={
                          isMergedContract
                            ? "통합"
                            : isFree
                            ? "무상"
                            : isUnconfirmed
                            ? "미확인"
                            : isVacant
                            ? "-"
                            : "미입력"
                        }
                        onFocus={() => {
                          setActiveCell({ rowIdx: idx, colKey: "monthlyRentManwon" });
                          setCellDraft({
                            key: `${rowKey}:monthlyRentManwon`,
                            value: row.monthlyRentManwon ? String(row.monthlyRentManwon) : "",
                          });
                        }}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setCellDraft({ key: `${rowKey}:monthlyRentManwon`, value: raw });
                          handleUpdateRow(idx, {
                            monthlyRentManwon: parseManwonCellValue(raw),
                          });
                        }}
                        onBlur={(e) => {
                          setCellDraft(null);
                          handleUpdateRow(idx, {
                            monthlyRentManwon: parseManwonCellValue(e.target.value),
                          });
                        }}
                        onKeyDown={(e) => handleKeyDown(e, idx, "monthlyRentManwon")}
                        className={`w-full h-9 rounded-md border border-transparent px-1.5 text-right font-extrabold text-sm tabular-nums outline-none ${
                          isVacant || isFree || isUnconfirmed || isMergedContract
                            ? "bg-transparent text-[#94A3B8]"
                            : "hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white bg-transparent text-[#1D4ED8]"
                        }`}
                      />
                    </td>

                    {/* Maintenance Fee (만) */}
                    {showAllColumns && (
                      <td className="p-1 min-w-[82px] border-r border-[#E2E8F0]">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`${idx + 1}행 관리비`}
                          data-rr-cell={`${idx}:maintenanceManwon`}
                          data-rr-row={idx}
                          data-rr-col="maintenanceManwon"
                          disabled={isVacant || isUnconfirmed || isMergedContract}
                          value={
                            isVacant || isUnconfirmed || isMergedContract
                              ? ""
                              : cellDraft?.key === `${rowKey}:maintenanceManwon`
                              ? cellDraft.value
                              : row.maintenanceManwon || ""
                          }
                          placeholder={isVacant ? "-" : isUnconfirmed ? "미확인" : "미입력"}
                          onFocus={() => {
                            setActiveCell({ rowIdx: idx, colKey: "maintenanceManwon" });
                            setCellDraft({
                              key: `${rowKey}:maintenanceManwon`,
                              value: row.maintenanceManwon ? String(row.maintenanceManwon) : "",
                            });
                          }}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setCellDraft({ key: `${rowKey}:maintenanceManwon`, value: raw });
                            handleUpdateRow(idx, {
                              maintenanceManwon: parseManwonCellValue(raw),
                            });
                          }}
                          onBlur={(e) => {
                            setCellDraft(null);
                            handleUpdateRow(idx, {
                              maintenanceManwon: parseManwonCellValue(e.target.value),
                            });
                          }}
                          onKeyDown={(e) => handleKeyDown(e, idx, "maintenanceManwon")}
                          className={`w-full h-9 rounded-md border border-transparent px-1 text-right font-semibold text-sm tabular-nums outline-none ${
                            isVacant || isUnconfirmed || isMergedContract
                              ? "bg-transparent text-[#94A3B8]"
                              : "hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white bg-transparent text-[#334155]"
                          }`}
                        />
                      </td>
                    )}

                    {/* Expiry */}
                    {showAllColumns && (
                      <td className="p-1 min-w-[108px] border-r border-[#E2E8F0]">
                        <input
                          type="text"
                          aria-label={`${idx + 1}행 계약만기`}
                          data-rr-cell={`${idx}:leaseExpiry`}
                          data-rr-row={idx}
                          data-rr-col="leaseExpiry"
                          disabled={isVacant}
                          value={row.leaseExpiry}
                          placeholder={isVacant ? "-" : "27.05"}
                          onChange={(e) => handleExpiryChange(idx, e.target.value)}
                          onKeyDown={(e) => handleKeyDown(e, idx, "leaseExpiry")}
                          className={`w-full h-9 rounded-md border border-transparent hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white bg-transparent px-1 text-center font-semibold text-sm tabular-nums outline-none ${
                            row.isExpired ? "text-[#991B1B]" : "text-[#0F172A]"
                          }`}
                        />
                      </td>
                    )}

                    {/* Status Select */}
                    <td className="p-1 min-w-[136px] border-r border-[#E2E8F0]">
                      <select
                        aria-label={`${row.floor || `${idx + 1}행`} ${row.unit || ""} 임대 상태`.trim()}
                        data-testid={`rentroll-status-select-${idx}`}
                        value={effectiveStatus}
                        onChange={(e) => handleStatusChange(idx, e.target.value as RentRollStatus)}
                        className={`min-h-[44px] w-full rounded-md border px-2 py-1 text-sm font-bold cursor-pointer outline-none focus:border-[#1D4ED8] ${
                          isVacant
                            ? "border-amber-300 bg-amber-50 text-[#92400E]"
                            : isUnconfirmed
                            ? "border-orange-300 bg-orange-50 text-[#9A3412]"
                            : isOwner || isFree || isMergedContract
                            ? "border-slate-300 bg-slate-100 text-[#334155]"
                            : "border-[#CBD5E1] bg-white text-[#1E293B]"
                        }`}
                      >
                        <option value="occupied">임대 중</option>
                        <option value="unconfirmed">임대 여부 미확인</option>
                        <option value="vacant">공실</option>
                        <option value="owner">자가사용</option>
                        <option value="free">무상 임대</option>
                        <option value="merged_contract">다른 호실 통합계약</option>
                      </select>
                    </td>

                    {/* Excel-like Row Menu ([⋯] + right-click) */}
                    <td className="p-1 min-w-[92px] text-center whitespace-nowrap">
                      <details
                        open={contextMenuRowIdx === idx ? true : undefined}
                        className="relative inline-block text-left"
                      >
                        <summary
                          data-testid={`rr-row-menu-btn-${idx}`}
                          aria-label={`${row.floor || `${idx + 1}층`} 행 편집 메뉴`}
                          onClick={(e) => {
                            e.preventDefault();
                            setContextMenuRowIdx((prev) => (prev === idx ? null : idx));
                          }}
                          className="min-h-[44px] px-2.5 py-1 inline-flex items-center justify-center gap-1 rounded-md border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-sm font-bold text-[#334155] cursor-pointer list-none select-none whitespace-nowrap"
                        >
                          <span>⋯</span>
                        </summary>
                        <div className="absolute right-0 top-full z-30 mt-1 flex flex-col gap-1 rounded-lg border border-[#CBD5E1] bg-white p-1.5 shadow-md min-w-[168px]">
                          <button
                            type="button"
                            data-testid={`rentroll-insert-above-${idx}`}
                            onClick={() => {
                              setContextMenuRowIdx(null);
                              insertRowAt(idx);
                            }}
                            className="min-h-[40px] px-2.5 py-1 rounded-md text-left text-sm font-bold text-[#1D1D1F] hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                          >
                            ↑ 위에 행 추가
                          </button>
                          <button
                            type="button"
                            data-testid={`rentroll-split-unit-${idx}`}
                            onClick={() => {
                              setContextMenuRowIdx(null);
                              handleSplitUnitAt(idx);
                            }}
                            title={`${row.floor || `${idx + 1}층`}에 호실 추가`}
                            aria-label={`${row.floor || `${idx + 1}층`} 호실 추가`}
                            className="min-h-[40px] px-2.5 py-1 rounded-md text-left text-sm font-extrabold text-[#1D4ED8] hover:bg-blue-50 cursor-pointer whitespace-nowrap"
                          >
                            +{row.floor || `${idx + 1}F`} 호실 추가
                          </button>
                          <button
                            type="button"
                            data-testid={`rentroll-duplicate-row-${idx}`}
                            onClick={() => {
                              setContextMenuRowIdx(null);
                              duplicateRowAt(idx);
                            }}
                            className="min-h-[40px] px-2.5 py-1 rounded-md text-left text-sm font-bold text-[#334155] hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                          >
                            ⧉ 행 복제
                          </button>
                          <button
                            type="button"
                            data-testid={`rentroll-delete-row-${idx}`}
                            disabled={rows.length <= 1}
                            onClick={() => {
                              setContextMenuRowIdx(null);
                              handleDeleteRow(idx);
                            }}
                            className={`min-h-[40px] px-2.5 py-1 rounded-md text-left text-sm font-bold cursor-pointer whitespace-nowrap ${
                              rows.length <= 1
                                ? "text-[#CBD5E1] cursor-not-allowed"
                                : "text-[#991B1B] hover:bg-[#FEE2E2]"
                            }`}
                            title={`${row.floor || `${idx + 1}F`} 줄 지우기 (되돌리기 가능)`}
                            aria-label={`${row.floor || `${idx + 1}층`} ${row.unit || ""} 줄 지우기`.trim()}
                          >
                            🗑 행 삭제
                          </button>
                        </div>
                      </details>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Active Row Currency & Area Conversion Readout + Summary Footer */}
        <div className="bg-[#F8FAFC] border-t-2 border-[#CBD5E1] p-3.5 space-y-2">
          {activeRow &&
            (activeRow.depositManwon > 0 ||
              activeRow.monthlyRentManwon > 0 ||
              (activeRow.areaSqm ?? 0) > 0 ||
              (activeRow.exclusiveAreaSqm ?? 0) > 0) && (
              <div
                data-testid="rent-roll-active-row-readout"
                className="text-sm font-bold text-[#1D4ED8] bg-blue-50/80 border border-blue-200/80 rounded-lg px-2.5 py-1 flex flex-wrap items-center gap-x-3 gap-y-0.5"
              >
                <span>선택 행 ({activeRow.floor} {activeRow.unit}):</span>
                {activeRow.areaSqm && activeRow.areaSqm > 0 && (
                  <span>
                    임대 {activeRow.areaSqm.toFixed(1)}㎡ (
                    {(activeRow.areaSqm / PYEONG_TO_SQM_V15).toFixed(1)}평)
                    {activeRow.areaSqmIsProxy ? " · 전용기준" : ""}
                  </span>
                )}
                {activeRow.exclusiveAreaSqm && activeRow.exclusiveAreaSqm > 0 && (
                  <span>
                    전용 {activeRow.exclusiveAreaSqm.toFixed(1)}㎡ (
                    {(activeRow.exclusiveAreaSqm / PYEONG_TO_SQM_V15).toFixed(1)}평)
                  </span>
                )}
                <span>
                  보증금{" "}
                  {formatKoreanCurrencyReadout(activeRow.depositManwon).replace(/^=\s*/, "") ||
                    "0원"}
                </span>
                <span>
                  월세{" "}
                  {formatKoreanCurrencyReadout(activeRow.monthlyRentManwon).replace(/^=\s*/, "") ||
                    "0원"}
                </span>
                {activeRow.maintenanceManwon > 0 && (
                  <span>
                    관리비{" "}
                    {formatKoreanCurrencyReadout(activeRow.maintenanceManwon).replace(/^=\s*/, "")}
                  </span>
                )}
              </div>
            )}

          {deletedRowBackup && (
            <div
              role="status"
              data-testid="rentroll-undo-delete-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-bold text-amber-950"
            >
              <span>
                {deletedRowBackup.row.floor || "선택"} 줄을 지웠어요 (합계 즉시 갱신)
              </span>
              <button
                type="button"
                data-testid="rentroll-undo-delete-btn"
                onClick={handleUndoDeleteRow}
                className="min-h-[44px] rounded-md border border-amber-500 bg-white px-3 py-1 text-sm font-extrabold text-amber-950 hover:bg-amber-100 cursor-pointer"
              >
                방금 지운 줄 되돌리기
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-sm sm:text-base font-extrabold text-[#0F172A]">
                합계 ({rows.length}개 호실)
              </span>
              <span
                data-testid="rent-roll-basic-counts"
                className="text-sm font-bold text-[#334155] tabular-nums"
              >
                · 기본 정보 {totals.basicFilledCount}/{totals.totalUnitCount}
              </span>
              <span
                data-testid="rent-roll-contract-counts"
                className="text-sm font-bold text-[#475569] tabular-nums"
              >
                {totals.unconfirmedUnitCount > 0
                  ? `· 계약 확인 ${totals.confirmedUnitCount}/${totals.totalUnitCount}호실 (미확인 ${totals.unconfirmedUnitCount}호실)`
                  : `· 계약 확인 ${totals.confirmedUnitCount}/${totals.totalUnitCount}호실 · 계약 확인 ${totals.confirmedCount}건 / 미입력 ${totals.unenteredCount}건`}
                {totals.groupedContractCount > 0
                  ? ` (통합계약 ${totals.groupedContractCount}건)`
                  : ""}
              </span>
              {totals.grossYieldPct !== null && (
                <span
                  title="임대수익률(Gross Yield, 실투자금 기준) = 연간 임대료 ÷ (매매가 − 보증금), 운영비 차감 전"
                  className="text-sm font-bold text-[#065F46] tabular-nums"
                >
                  · 임대수익률(실투자금 기준) {totals.grossYieldPct.toFixed(2)}%
                </span>
              )}
              {totals.noiCapRatePct !== null && (
                <span
                  title="NOI Cap Rate(자본환원율, 매매가 기준) = 연간 순영업소득(표준 운영비 5% 차감) ÷ 매매가"
                  className="text-sm font-bold text-[#1E40AF] tabular-nums"
                >
                  · 순수익률(매매가 기준 · 운영비 5% 차감) {totals.noiCapRatePct.toFixed(2)}%
                  <span className="sr-only"> (NOI Cap Rate)</span>
                </span>
              )}
            </div>
            <span className="text-sm sm:text-sm font-extrabold text-[#334155] tabular-nums">
              {totals.totalAreaSqm > 0 && (
                <span data-testid="rent-roll-total-area" className="mr-3 text-[#475569]">
                  총 임대면적 {(totals.totalAreaSqm / PYEONG_TO_SQM_V15).toFixed(1)}평 ({totals.totalAreaSqm.toFixed(1)}㎡) ·
                </span>
              )}
              연간 총 임대수익{" "}
              {formatKoreanCurrencyReadout(totals.annualRent).replace(/^=\s*/, "") ||
                `${totals.annualRent.toLocaleString()}만 원`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1.5 border-t border-[#E2E8F0]">
            <div className="flex items-baseline justify-between sm:block">
              <div className="text-sm font-semibold text-[#64748B]">총 보증금</div>
              <div className="text-sm sm:text-base font-extrabold text-[#1D4ED8] tabular-nums">
                {formatKoreanCurrencyReadout(totals.totalDeposit).replace(/^=\s*/, "") ||
                  `${totals.totalDeposit.toLocaleString()}만 원`}
              </div>
            </div>
            <div className="flex items-baseline justify-between sm:block">
              <div className="text-sm font-semibold text-[#64748B]">확인분 월합계</div>
              <div className="text-sm sm:text-base font-extrabold text-[#1D4ED8] tabular-nums">
                {formatKoreanCurrencyReadout(totals.totalRent).replace(/^=\s*/, "") ||
                  `${totals.totalRent.toLocaleString()}만 원`}
              </div>
            </div>
            <div className="flex items-baseline justify-between sm:block">
              <div className="text-sm font-semibold text-[#64748B]">월 관리비 합계</div>
              <div className="text-sm sm:text-base font-extrabold text-[#334155] tabular-nums">
                {formatKoreanCurrencyReadout(totals.totalMaintenance).replace(/^=\s*/, "") ||
                  `${totals.totalMaintenance.toLocaleString()}만 원`}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
