"use client";

import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
  useSyncExternalStore,
} from "react";
import type {
  ManwonParseErrorKind,
  ParseManwonCellResult,
  RentRollRowItem,
  RentRollStatus,
} from "@/lib/rent-roll/tsv-parser";
import {
  parseTsvRentRoll,
  parseManwonCellInput,
  formatKoreanCurrencyReadout,
  normalizeFloorName,
} from "@/lib/rent-roll/tsv-parser";
import {
  findDependentMergedContractRows,
  formatCanonicalRentRollAmountReadout,
  getRentRollRowDepositManwon,
  getRentRollRowMaintenanceManwon,
  getRentRollRowMonthlyRentManwon,
  resolveCanonicalRentRollAmountState,
  resolveEffectiveRentRollStatus,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import { parseLeaseExpiryDate } from "@/lib/rent-roll/date-parser";
import { PYEONG_TO_SQM_V15 } from "@/domain/building/mobile-im/rentroll-meta";
import {
  MobileRentRollCards,
  type MobileRentRollFocusRequest,
  formatAreaValueForDisplay,
  parseAreaCellValue,
} from "./MobileRentRollCards";
import { mapTextParsedFloorLeasesToRentRollRows } from "@/lib/rent-roll/floor-lease-mapper";

const RENTROLL_AREA_UNIT_STORAGE_KEY = "credeal-rentroll-area-unit-v1";
const RENTROLL_AREA_UNIT_EVENT = "credeal:rentroll-area-unit-change";
let rentRollAreaUnitFallback: "sqm" | "pyeong" = "sqm";

function subscribeRentRollAreaUnit(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === RENTROLL_AREA_UNIT_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener(RENTROLL_AREA_UNIT_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(RENTROLL_AREA_UNIT_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

function getRentRollAreaUnitSnapshot(): "sqm" | "pyeong" {
  if (typeof window === "undefined") return "sqm";
  try {
    const saved = window.localStorage.getItem(RENTROLL_AREA_UNIT_STORAGE_KEY);
    if (saved === "pyeong" || saved === "sqm") {
      return saved;
    }
  } catch {
    // ignore storage failure
  }
  return rentRollAreaUnitFallback;
}

function getRentRollAreaUnitServerSnapshot(): "sqm" | "pyeong" {
  return "sqm";
}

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
  /** 메모 등에서 파싱된 건물 월 추정 관리비(만원) — 호실별 관리비 합계가 0원일 때 정직하게 대체 표시 */
  estimatedMonthlyMgmtFeeManwon?: number;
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
  /** 보조 입력 도구(AI 글 정리 · 표 붙여넣기 · 전용면적)를 토글 뒤로 접기 (기본 false로 단독 테스트 호환) */
  compactIntakeToolbar?: boolean;
  /** 빈 표(0행) 시작 카드에서 '받은 자료 넣기' 열기 */
  onOpenUnifiedIntake?: () => void;
  /** 빈 표(0행) 시작 카드에서 '주소로 대장 층 불러오기' 실행 */
  onRequestAddressLookup?: () => void;
  /** 문서(IM/매물)별 삭제 복구·되돌리기 격리 키 (UX-03: 매물 A↔B 전환 시 이력 격리) */
  docScopeKey?: string;
  /** 임대차 분석 모드 ('actual' = 현재 계약 | 'expected' = 예상 임대료 분석) */
  analysisMode?: "actual" | "expected";
  /** 외부 경고 배너([첫 빈칸 호실로 이동])에서 호실 스크롤·포커스·안내 문구를 강제 트리거 */
  jumpToRowRequest?: {
    rowId: string;
    field?: "deposit" | "monthlyRent";
    nonce: number;
    guideText?: string;
  } | null;
}

interface DeletedRowRecord {
  row: RentRollRowItem;
  prevNeighborId: string | null;
  nextNeighborId: string | null;
  originalIndex: number;
}

interface DetachedDependentRecord {
  rowId: string;
  beforePatch: {
    status: RentRollStatus;
    contractGroup?: string;
    parentContractId?: string;
    depositManwon: number;
    monthlyRentManwon: number;
    maintenanceManwon: number;
  };
}

type RentRollUndoLedgerEntry =
  | {
      kind: "delete_row";
      eventId: string;
      docScopeKey: string;
      label: string;
      deletedRows: DeletedRowRecord[];
      detachedDependents: DetachedDependentRecord[];
      prevFocusRowId: string | null;
      prevRowIndex: number;
      consumed: boolean;
      bannerDismissed: boolean;
    }
  | {
      kind: "table_snapshot";
      eventId: string;
      docScopeKey: string;
      label?: string;
      snapshotRows: RentRollRowItem[];
      consumed: boolean;
    };

interface PendingDeleteConfirmation {
  docScopeKey: string;
  targetRowId: string | null;
  targetFloor: string;
  targetUnit: string;
  targetLabel: string;
  contractSignature: string;
  reason: "merged_anchor" | "last_row";
  affectedLabels: string[];
}

interface SingleColumnPasteDiffItem {
  rowIndex: number;
  rowId: string;
  rowLabel: string;
  rawLine: string;
  status:
    | "changed"
    | "unchanged"
    | "blank_kept"
    | "unit_confirm"
    | "precision_confirm"
    | "invalid_skipped";
  beforeLabel: string;
  afterLabel: string;
  parsed?: ParseManwonCellResult;
  beforeNumeric?: number;
  afterNumeric?: number;
}

type PendingPasteConfirmation =
  | {
      kind: "single_column";
      docScopeKey: string;
      listSnapshotSignature: string;
      rawClipboard: string;
      colKey: string;
      colLabel: string;
      startRowIdx: number;
      startRowLabel: string;
      rowDiffs: SingleColumnPasteDiffItem[];
      overflowLines: string[];
      beforeSumManwon: number;
      afterSumManwon: number;
      unitConfirmCount: number;
      precisionConfirmCount: number;
      invalidCount: number;
      proposedRows: RentRollRowItem[];
    }
  | {
      kind: "multi_column";
      docScopeKey: string;
      listSnapshotSignature: string;
      rawClipboard: string;
      pastedRows: RentRollRowItem[];
      hasUnitConfirmNeeded: boolean;
      hasInvalidCells: boolean;
      beforeCount: number;
      beforeRentSum: number;
      pastedRentSum: number;
      hasUnitMistakes: boolean;
    };

function buildPasteListSignature(rowsInput: readonly RentRollRowItem[]): string {
  return rowsInput
    .map(
      (r) =>
        `${String(r.id ?? "")}|${String(r.floor ?? "")}|${String(r.unit ?? "")}|${r.depositManwon}|${r.monthlyRentManwon}|${r.maintenanceManwon}|${String(r.status ?? "")}`,
    )
    .join(";;");
}

function buildDeleteContractSignature(
  row: Pick<RentRollRowItem, "contractGroup" | "parentContractId">,
  dependents: ReadonlyArray<{ row: Pick<RentRollRowItem, "id"> }>,
): string {
  const selfGroup = `${String(row.contractGroup ?? "").trim()}|${String(
    row.parentContractId ?? ""
  ).trim()}`;
  const depIds = dependents
    .map((d) => String(d.row.id ?? "").trim())
    .filter(Boolean)
    .sort()
    .join(",");
  return `${selfGroup}::${depIds}`;
}

export function formatKoreanRowDeleteLabel(row: Pick<RentRollRowItem, "floor" | "unit">): string {
  const rawFloor = String(row.floor ?? "").trim();
  let floorLabel = rawFloor;
  const groundMatch = rawFloor.match(/^(\d+)\s*F$/i);
  const basementMatch = rawFloor.match(/^B(\d+)\s*F?$/i);
  if (groundMatch) {
    floorLabel = `${groundMatch[1]}층`;
  } else if (basementMatch) {
    floorLabel = `B${basementMatch[1]}층`;
  } else if (/^\d+$/.test(rawFloor)) {
    floorLabel = `${rawFloor}층`;
  }
  const rawUnit = String(row.unit ?? "").trim();
  const cleanUnit = rawUnit && rawUnit !== "-" ? rawUnit : "";
  if (floorLabel && cleanUnit) return `${floorLabel} ${cleanUnit}`;
  if (floorLabel) return `${floorLabel} 호실`;
  if (cleanUnit) return cleanUnit;
  return "선택 호실";
}

function withKoreanObjectParticle(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return "선택 호실을";
  const lastCode = trimmed.charCodeAt(trimmed.length - 1);
  if (lastCode >= 0xac00 && lastCode <= 0xd7a3) {
    const hasJong = (lastCode - 0xac00) % 28 !== 0;
    return `${trimmed}${hasJong ? "을" : "를"}`;
  }
  const lastChar = trimmed[trimmed.length - 1];
  if (/[013678lmLMnNrR]/.test(lastChar)) {
    return `${trimmed}을`;
  }
  return `${trimmed}를`;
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
        const defaultUse = purpose || "";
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
          depositInputState: "missing",
          monthlyRentInputState: "missing",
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
      use: "",
      depositManwon: 0,
      monthlyRentManwon: 0,
      maintenanceManwon: 0,
      depositInputState: "missing",
      monthlyRentInputState: "missing",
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
      depositInputState: "missing",
      monthlyRentInputState: "missing",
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
  estimatedMonthlyMgmtFeeManwon,
  extraToolbarAction,
  disableAutoScaffold = false,
  className = "",
  activeRowId = null,
  onActiveRowChange,
  areaDisplayUnit,
  onChangeAreaDisplayUnit,
  defaultCompactColumns = false,
  compactIntakeToolbar = false,
  onOpenUnifiedIntake,
  onRequestAddressLookup,
  docScopeKey = "default",
  analysisMode,
  jumpToRowRequest = null,
}: RentRollGridProps) {
  const effectiveDocScopeKey = String(docScopeKey || "default").trim() || "default";
  const effectiveAnalysisMode: "actual" | "expected" =
    analysisMode ?? (effectiveDocScopeKey.startsWith("expected:") ? "expected" : "actual");
  const isExpectedMode = effectiveAnalysisMode === "expected";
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
  const [isIntakeToolbarOpen, setIsIntakeToolbarOpen] = useState<boolean>(false);
  const internalAreaUnit = useSyncExternalStore(
    subscribeRentRollAreaUnit,
    getRentRollAreaUnitSnapshot,
    getRentRollAreaUnitServerSnapshot,
  );
  const [undoLedger, setUndoLedger] = useState<RentRollUndoLedgerEntry[]>([]);
  const [pendingDeleteConfirm, setPendingDeleteConfirm] =
    useState<PendingDeleteConfirmation | null>(null);
  const [deleteGuardNotice, setDeleteGuardNotice] = useState<{
    message: string;
    actionLabel: string;
  } | null>(null);
  const [isRecentDeletesOpen, setIsRecentDeletesOpen] = useState<boolean>(false);
  const [isCountHelpOpen, setIsCountHelpOpen] = useState<boolean>(false);
  const [mobileFocusRequest, setMobileFocusRequest] =
    useState<MobileRentRollFocusRequest | null>(null);
  const [desktopJumpBanner, setDesktopJumpBanner] = useState<{
    rowId: string;
    text: string;
  } | null>(null);
  const lastJumpNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!jumpToRowRequest || jumpToRowRequest.nonce === lastJumpNonceRef.current) return;
    lastJumpNonceRef.current = jumpToRowRequest.nonce;
    const guideText = jumpToRowRequest.guideText || "아래 표시된 호실의 내용을 수정해 주세요.";
    const targetIdx = rows.findIndex((r) => r.id === jumpToRowRequest.rowId);
    if (isMobile) {
      setMobileFocusRequest({
        nonce: ++focusNonceRef.current,
        rowId: jumpToRowRequest.rowId,
        rowIndex: targetIdx >= 0 ? targetIdx : null,
        target: jumpToRowRequest.field ?? "deposit",
        guideText,
      });
    } else {
      setDesktopJumpBanner({ rowId: jumpToRowRequest.rowId, text: guideText });
      if (targetIdx >= 0 && gridRef.current) {
        const colKey = jumpToRowRequest.field ?? "deposit";
        const el =
          gridRef.current.querySelector<HTMLInputElement>(
            `input[data-rr-row="${targetIdx}"][data-rr-col="${colKey}"]`,
          ) ||
          gridRef.current.querySelector<HTMLElement>(
            `[data-rr-row-id="${jumpToRowRequest.rowId}"]`,
          );
        el?.scrollIntoView?.({ behavior: "smooth", block: "center" });
        el?.focus?.({ preventScroll: true });
      }
    }
  }, [jumpToRowRequest, isMobile, rows]);
  const [internalActiveRowId, setInternalActiveRowId] = useState<string | null>(null);
  const [contextMenuRowIdx, setContextMenuRowIdx] = useState<number | null>(null);
  const [pendingPasteConfirm, setPendingPasteConfirm] =
    useState<PendingPasteConfirmation | null>(null);
  const [prevDocScopeKey, setPrevDocScopeKey] = useState<string>(effectiveDocScopeKey);
  if (prevDocScopeKey !== effectiveDocScopeKey) {
    setPrevDocScopeKey(effectiveDocScopeKey);
    setPendingDeleteConfirm(null);
    setDeleteGuardNotice(null);
    setIsRecentDeletesOpen(false);
    setPasteNotice(null);
    setCellDraft(null);
    setContextMenuRowIdx(null);
    setPendingPasteConfirm(null);
  }
  const prevNonVacantRef = useRef<Record<string, { use: string; tenantName?: string }>>({});
  const containerRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const addFloorBtnRef = useRef<HTMLButtonElement>(null);
  const rowsRef = useRef<RentRollRowItem[]>(rows);
  const docScopeKeyRef = useRef<string>(effectiveDocScopeKey);
  const onChangeRef = useRef(onChange);
  const onActiveRowChangeRef = useRef(onActiveRowChange);
  const undoLedgerRef = useRef<RentRollUndoLedgerEntry[]>(undoLedger);
  const consumedEventIdsRef = useRef<Set<string>>(new Set());
  const eventSeqRef = useRef<number>(0);
  const focusNonceRef = useRef<number>(0);
  const userClearedAllRowsByScopeRef = useRef<Set<string>>(new Set());
  const lastRowsPropRef = useRef<RentRollRowItem[]>(rows);
  const pendingRemovedIdsInTickRef = useRef<Set<string>>(new Set());
  const pendingDesktopRestoreRowIdRef = useRef<string | null>(null);
  const lastCellUndoMetaRef = useRef<{ key: string; at: number } | null>(null);

  useLayoutEffect(() => {
    rowsRef.current = rows;
    docScopeKeyRef.current = effectiveDocScopeKey;
    onChangeRef.current = onChange;
    onActiveRowChangeRef.current = onActiveRowChange;
    undoLedgerRef.current = undoLedger;
    if (lastRowsPropRef.current !== rows) {
      lastRowsPropRef.current = rows;
      pendingRemovedIdsInTickRef.current.clear();
    }
  });

  useEffect(() => {
    const targetRowId = pendingDesktopRestoreRowIdRef.current;
    if (!targetRowId || isMobile || !gridRef.current) return;
    const restoredIdx = rows.findIndex((r) => r.id === targetRowId);
    if (restoredIdx < 0) return;
    pendingDesktopRestoreRowIdRef.current = null;
    const input = gridRef.current.querySelector<HTMLInputElement>(
      `input[data-rr-row="${restoredIdx}"][data-rr-col="floor"]`
    );
    input?.focus?.();
  }, [rows, isMobile]);

  const effectiveAreaUnit: "sqm" | "pyeong" = areaDisplayUnit ?? internalAreaUnit;
  const effectiveActiveRowId = activeRowId ?? internalActiveRowId;

  const notifyActiveRowChange = useCallback((rowId: string | null) => {
    setInternalActiveRowId(rowId);
    onActiveRowChangeRef.current?.(rowId);
  }, []);

  useEffect(() => {
    if (rows && rows.length > 0) {
      userClearedAllRowsByScopeRef.current.delete(effectiveDocScopeKey);
    }
  }, [rows, effectiveDocScopeKey]);

  const handleSetAreaUnit = (nextUnit: "sqm" | "pyeong") => {
    setCellDraft(null);
    rentRollAreaUnitFallback = nextUnit;
    if (onChangeAreaDisplayUnit) {
      onChangeAreaDisplayUnit(nextUnit);
    } else {
      try {
        window.localStorage.setItem(RENTROLL_AREA_UNIT_STORAGE_KEY, nextUnit);
      } catch {
        // ignore storage failure
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(RENTROLL_AREA_UNIT_EVENT));
      }
    }
    try {
      window.localStorage.setItem(RENTROLL_AREA_UNIT_STORAGE_KEY, nextUnit);
    } catch {
      // ignore storage failure
    }
  };

  // UX-06: 기존 "계약 확인" 모호 라벨을 상태 확인 / 집계 계약 / 임대 금액 미입력으로 분리
  const appendUndoEntry = useCallback((entry: RentRollUndoLedgerEntry) => {
    setUndoLedger((prev) => {
      const next = [...prev.slice(-29), entry];
      undoLedgerRef.current = next;
      return next;
    });
  }, []);

  const commitRowsWithUndo = useCallback(
    (nextRows: RentRollRowItem[], recordHistory = true, label?: string) => {
      if (recordHistory) {
        const snapshotEntry: RentRollUndoLedgerEntry = {
          kind: "table_snapshot",
          eventId: `snap-${++eventSeqRef.current}-${Date.now()}`,
          docScopeKey: docScopeKeyRef.current,
          ...(label ? { label } : {}),
          snapshotRows: rowsRef.current.map((r) => ({ ...r })),
          consumed: false,
        };
        appendUndoEntry(snapshotEntry);
      }
      onChangeRef.current(nextRows);
    },
    [appendUndoEntry],
  );

  const restoreDeleteEntry = useCallback(
    (targetEventId?: string): boolean => {
      const currentScope = docScopeKeyRef.current;
      const ledger = undoLedgerRef.current;
      let targetEntry: Extract<RentRollUndoLedgerEntry, { kind: "delete_row" }> | undefined;
      if (targetEventId) {
        const found = ledger.find(
          (e) =>
            e.kind === "delete_row" &&
            e.eventId === targetEventId &&
            e.docScopeKey === currentScope
        );
        if (found && found.kind === "delete_row") targetEntry = found;
      } else {
        for (let i = ledger.length - 1; i >= 0; i -= 1) {
          const item = ledger[i];
          if (
            item.kind === "delete_row" &&
            item.docScopeKey === currentScope &&
            !item.consumed &&
            !consumedEventIdsRef.current.has(item.eventId)
          ) {
            targetEntry = item;
            break;
          }
        }
      }

      if (
        !targetEntry ||
        targetEntry.consumed ||
        consumedEventIdsRef.current.has(targetEntry.eventId)
      ) {
        return false;
      }

      const consumedId = targetEntry.eventId;
      consumedEventIdsRef.current.add(consumedId);
      setUndoLedger((prev) => {
        const next = prev.map((e) =>
          e.eventId === consumedId ? { ...e, consumed: true } : e
        );
        undoLedgerRef.current = next;
        return next;
      });

      const working = rowsRef.current.map((r) => ({ ...r }));

      // 1) Restore detached dependent merged_contract rows ONLY if untouched since detach
      for (const depRec of targetEntry.detachedDependents) {
        const depIdx = working.findIndex((r) => r.id === depRec.rowId);
        if (depIdx < 0) continue;
        const cur = working[depIdx];
        const untouchedSinceDetach =
          resolveEffectiveRentRollStatus(cur) === "unconfirmed" &&
          !cur.contractGroup &&
          !cur.parentContractId &&
          (cur.depositManwon || 0) === 0 &&
          (cur.monthlyRentManwon || 0) === 0 &&
          (cur.maintenanceManwon || 0) === 0;
        if (untouchedSinceDetach) {
          working[depIdx] = {
            ...cur,
            ...depRec.beforePatch,
          };
        }
      }

      // 2) Re-insert only missing deleted row(s) next to prev/next neighbors without overwriting other rows
      for (const delRec of targetEntry.deletedRows) {
        const rowId = String(delRec.row.id ?? "").trim();
        if (rowId && working.some((r) => r.id === rowId)) {
          continue;
        }
        let insertAt = -1;
        if (delRec.prevNeighborId) {
          const prevIdx = working.findIndex((r) => r.id === delRec.prevNeighborId);
          if (prevIdx >= 0) {
            insertAt = prevIdx + 1;
          }
        }
        if (insertAt < 0 && delRec.nextNeighborId) {
          const nextIdx = working.findIndex((r) => r.id === delRec.nextNeighborId);
          if (nextIdx >= 0) {
            insertAt = nextIdx;
          }
        }
        if (insertAt < 0) {
          insertAt = Math.min(Math.max(0, delRec.originalIndex), working.length);
        }
        working.splice(insertAt, 0, { ...delRec.row });
      }

      for (const delRec of targetEntry.deletedRows) {
        const rid = String(delRec.row.id ?? "").trim();
        if (rid) pendingRemovedIdsInTickRef.current.delete(rid);
      }

      if (working.length > 0) {
        userClearedAllRowsByScopeRef.current.delete(currentScope);
      }

      const primaryRow = targetEntry.deletedRows[0]?.row;
      const restoredIdx =
        primaryRow?.id ? working.findIndex((r) => r.id === primaryRow.id) : -1;
      const finalIdx =
        restoredIdx >= 0
          ? restoredIdx
          : Math.min(targetEntry.prevRowIndex, Math.max(0, working.length - 1));
      const finalRowId = working[finalIdx]?.id ?? null;

      pendingDesktopRestoreRowIdRef.current = finalRowId;
      setCellDraft(null);
      setPendingDeleteConfirm(null);
      setDeleteGuardNotice(null);
      onChangeRef.current(working);

      if (finalRowId) {
        notifyActiveRowChange(finalRowId);
      }
      if (working.length > 0) {
        setActiveCell({ rowIdx: finalIdx, colKey: "floor" });
        setMobileFocusRequest({
          nonce: ++focusNonceRef.current,
          rowId: finalRowId,
          rowIndex: finalIdx,
          target: "card",
        });
      }
      return true;
    },
    [notifyActiveRowChange],
  );

  const handleUndoHistory = useCallback((): boolean => {
    const currentScope = docScopeKeyRef.current;
    const ledger = undoLedgerRef.current;
    let topEntry: RentRollUndoLedgerEntry | undefined;
    for (let i = ledger.length - 1; i >= 0; i -= 1) {
      const candidate = ledger[i];
      if (
        candidate.docScopeKey === currentScope &&
        !candidate.consumed &&
        !consumedEventIdsRef.current.has(candidate.eventId)
      ) {
        topEntry = candidate;
        break;
      }
    }
    if (!topEntry) return false;

    if (topEntry.kind === "delete_row") {
      return restoreDeleteEntry(topEntry.eventId);
    }

    const consumedId = topEntry.eventId;
    consumedEventIdsRef.current.add(consumedId);
    setUndoLedger((prev) => {
      const next = prev.map((e) =>
        e.eventId === consumedId ? { ...e, consumed: true } : e
      );
      undoLedgerRef.current = next;
      return next;
    });
    setCellDraft(null);
    setPasteNotice("↩ 이전 표 상태로 되돌렸습니다.");
    setTimeout(() => setPasteNotice(null), 4000);
    onChangeRef.current(topEntry.snapshotRows.map((r) => ({ ...r })));
    return true;
  }, [restoreDeleteEntry]);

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

  // Pre-fill scaffolding if rows empty (unless user explicitly deleted the last row in this doc)
  useEffect(() => {
    if (disableAutoScaffold) return;
    if (userClearedAllRowsByScopeRef.current.has(effectiveDocScopeKey)) return;
    if (!rows || rows.length === 0) {
      const scaffold = generateFloorScaffolding(floorsAbove, floorsBelow, buildingFloors);
      onChange(scaffold);
    }
  }, [
    disableAutoScaffold,
    rows,
    floorsAbove,
    floorsBelow,
    buildingFloors,
    onChange,
    effectiveDocScopeKey,
  ]);

  const handleUpdateRow = (index: number, patch: Partial<RentRollRowItem>) => {
    if (index < 0 || index >= rows.length) return;
    const prevRow = rows[index];
    const next = [...rows];
    next[index] = { ...prevRow, ...patch };

    // PRED-04: Push a coalesced row/cell undo snapshot so editing/clearing 1 cell
    // after a TSV paste does NOT cause Undo to wipe out the entire pasted table.
    const patchKeys = Object.keys(patch).sort().join(",");
    const cellKey = `${prevRow?.id || index}:${patchKeys}`;
    const nowMs = Date.now();
    const lastMeta = lastCellUndoMetaRef.current;
    const shouldPushSnapshot =
      !lastMeta || lastMeta.key !== cellKey || nowMs - lastMeta.at > 1200;
    lastCellUndoMetaRef.current = { key: cellKey, at: nowMs };

    if (shouldPushSnapshot) {
      const rowUnitLabel = `${prevRow?.floor || `${index + 1}층`}${prevRow?.unit ? ` ${prevRow.unit}` : ""}`.trim();
      commitRowsWithUndo(next, true, `${rowUnitLabel} 입력 변경을 되돌릴 수 있어요`);
    } else {
      onChangeRef.current(next);
    }
  };

  const handleStatusChange = (index: number, status: RentRollStatus) => {
    if (index < 0 || index >= rows.length) return;
    const row = rows[index];
    if (!row) return;
    const rowKey = row.id || String(index);
    const isVacant = status === "vacant";
    // F-03: Push a row-level undo snapshot so clicking 되돌리기 after changing 1 row
    // restores ONLY that row instead of popping an earlier TSV paste snapshot.
    const rowUnitLabel = `${row.floor || `${index + 1}층`}${row.unit ? ` ${row.unit}` : ""}`.trim();
    const rowUndoLabel = `${rowUnitLabel} 상태 변경을 되돌릴 수 있어요`;

    if (isVacant) {
      if (row.status !== "vacant") {
        prevNonVacantRef.current[rowKey] = {
          use: row.use && row.use !== "공실" ? row.use : "",
          tenantName: row.tenantName && row.tenantName !== "공실" ? row.tenantName : undefined,
        };
      }
      const next = [...rows];
      next[index] = {
        ...next[index],
        status,
        use: "공실",
        tenantName: undefined,
      };
      commitRowsWithUndo(next, true, rowUndoLabel);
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
      const next = [...rows];
      next[index] = {
        ...next[index],
        status,
        use: restoredUse,
        tenantName: restoredTenant,
        ...(status === "jeonse"
          ? { monthlyRentManwon: 0, monthlyRentInputState: "entered" as const }
          : {}),
      };
      commitRowsWithUndo(next, true, rowUndoLabel);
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
      depositInputState: "missing",
      monthlyRentInputState: "missing",
      leaseExpiry: "",
      status: "unconfirmed",
    };
    lastCellUndoMetaRef.current = null;
    commitRowsWithUndo([newRow, ...rows], true, `${nextFloorName} 호실 추가를 되돌릴 수 있어요`);
  }, [rows, commitRowsWithUndo]);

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
        depositInputState: "missing",
        monthlyRentInputState: "missing",
        leaseExpiry: "",
        status: "unconfirmed",
      };
      nextRows.splice(index + 1, 0, inserted);
      lastCellUndoMetaRef.current = null;
      commitRowsWithUndo(nextRows, true, `${nextUnit} 호실 분할을 되돌릴 수 있어요`);
      setActiveCell({ rowIdx: index + 1, colKey: "tenantName" });
    },
    [rows, commitRowsWithUndo]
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
        depositInputState: "missing",
        monthlyRentInputState: "missing",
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
        isProvisionalDuplicate: true,
      };
      const next = [...rows];
      next.splice(index + 1, 0, cloned);
      commitRowsWithUndo(next);
      setActiveCell({ rowIdx: index + 1, colKey: "unit" });
    },
    [commitRowsWithUndo, rows],
  );

  const executeDeleteRowAtIndex = useCallback(
    (index: number) => {
      const currentRows = rowsRef.current;
      if (index < 0 || index >= currentRows.length) return;
      const removed = currentRows[index];
      if (!removed) return;

      const currentScope = docScopeKeyRef.current;
      const prevNeighborId = index > 0 ? currentRows[index - 1]?.id || null : null;
      const nextNeighborId =
        index < currentRows.length - 1 ? currentRows[index + 1]?.id || null : null;

      const dependents = findDependentMergedContractRows(currentRows, index);
      const dependentIndexSet = new Set<number>(dependents.map((d) => d.index));
      const detachedDependents: DetachedDependentRecord[] = [];
      for (const dep of dependents) {
        if (dep.row.id) {
          detachedDependents.push({
            rowId: dep.row.id,
            beforePatch: {
              status: dep.row.status,
              contractGroup: dep.row.contractGroup,
              parentContractId: dep.row.parentContractId,
              depositManwon: dep.row.depositManwon,
              monthlyRentManwon: dep.row.monthlyRentManwon,
              maintenanceManwon: dep.row.maintenanceManwon,
            },
          });
        }
      }

      const nextRows: RentRollRowItem[] = [];
      for (let idx = 0; idx < currentRows.length; idx += 1) {
        if (idx === index) continue;
        const r = currentRows[idx];
        if (dependentIndexSet.has(idx)) {
          nextRows.push({
            ...r,
            status: "unconfirmed",
            contractGroup: undefined,
            parentContractId: undefined,
            depositManwon: 0,
            monthlyRentManwon: 0,
            maintenanceManwon: 0,
            depositInputState: "missing",
            monthlyRentInputState: "missing",
          });
        } else {
          nextRows.push(r);
        }
      }

      if (nextRows.length === 0) {
        userClearedAllRowsByScopeRef.current.add(currentScope);
      }

      const deleteEntry: RentRollUndoLedgerEntry = {
        kind: "delete_row",
        eventId: `del-${++eventSeqRef.current}-${Date.now()}`,
        docScopeKey: currentScope,
        label: formatKoreanRowDeleteLabel(removed),
        deletedRows: [
          {
            row: { ...removed },
            prevNeighborId,
            nextNeighborId,
            originalIndex: index,
          },
        ],
        detachedDependents,
        prevFocusRowId: removed.id || null,
        prevRowIndex: index,
        consumed: false,
        bannerDismissed: false,
      };

      if (removed.id) {
        pendingRemovedIdsInTickRef.current.add(removed.id);
      }
      appendUndoEntry(deleteEntry);
      setCellDraft(null);
      setPendingDeleteConfirm(null);
      setDeleteGuardNotice(null);
      onChangeRef.current(nextRows);
    },
    [appendUndoEntry],
  );

  const handleRequestDeleteRow = useCallback(
    (rowId: string | undefined, fallbackIndex: number) => {
      const currentRows = rowsRef.current;
      const cleanId = String(rowId ?? "").trim();
      if (!cleanId) {
        setPendingDeleteConfirm(null);
        setDeleteGuardNotice({
          message: "행의 고유 식별자가 없어 삭제하지 않았어요. 호실을 다시 선택해 주세요.",
          actionLabel: "호실 다시 선택하기",
        });
        return;
      }
      const matchingIndices: number[] = [];
      for (let i = 0; i < currentRows.length; i += 1) {
        if (String(currentRows[i]?.id ?? "").trim() === cleanId) {
          matchingIndices.push(i);
        }
      }
      if (matchingIndices.length !== 1) {
        setPendingDeleteConfirm(null);
        setDeleteGuardNotice({
          message: "같은 식별자를 가진 호실이 중복되거나 찾을 수 없어 삭제하지 않았어요. 호실을 다시 선택해 주세요.",
          actionLabel: "호실 다시 선택하기",
        });
        return;
      }
      if (pendingRemovedIdsInTickRef.current.has(cleanId)) {
        return;
      }
      const targetIndex = matchingIndices[0];
      if (
        fallbackIndex >= 0 &&
        fallbackIndex < currentRows.length &&
        String(currentRows[fallbackIndex]?.id ?? "").trim() !== cleanId
      ) {
        setPendingDeleteConfirm(null);
        setDeleteGuardNotice({
          message: "목록이 바뀌어 삭제하지 않았어요. 호실을 다시 선택해 주세요.",
          actionLabel: "호실 다시 선택하기",
        });
        return;
      }

      const targetRow = currentRows[targetIndex];
      if (!targetRow) return;

      const dependents = findDependentMergedContractRows(currentRows, targetIndex);
      const isLastRow = currentRows.length === 1;
      if (dependents.length > 0 || isLastRow) {
        setDeleteGuardNotice(null);
        setPendingDeleteConfirm({
          docScopeKey: docScopeKeyRef.current,
          targetRowId: cleanId,
          targetFloor: String(targetRow.floor ?? "").trim(),
          targetUnit: String(targetRow.unit ?? "").trim(),
          targetLabel: formatKoreanRowDeleteLabel(targetRow),
          contractSignature: buildDeleteContractSignature(targetRow, dependents),
          reason: dependents.length > 0 ? "merged_anchor" : "last_row",
          affectedLabels:
            dependents.length > 0
              ? dependents.map((d) => formatKoreanRowDeleteLabel(d.row))
              : [formatKoreanRowDeleteLabel(targetRow)],
        });
        return;
      }

      executeDeleteRowAtIndex(targetIndex);
    },
    [executeDeleteRowAtIndex],
  );

  const handleDeleteRow = (index: number) => {
    handleRequestDeleteRow(rows[index]?.id, index);
  };

  const handleConfirmPendingDelete = () => {
    if (!pendingDeleteConfirm || pendingDeleteConfirm.docScopeKey !== effectiveDocScopeKey) {
      setPendingDeleteConfirm(null);
      setDeleteGuardNotice({
        message: "문서가 바뀌어 삭제하지 않았어요. 호실을 다시 선택해 주세요.",
        actionLabel: "호실 다시 선택하기",
      });
      return;
    }
    const targetId = String(pendingDeleteConfirm.targetRowId ?? "").trim();
    if (!targetId || pendingRemovedIdsInTickRef.current.has(targetId)) {
      setPendingDeleteConfirm(null);
      setDeleteGuardNotice({
        message: "목록이 바뀌어 삭제하지 않았어요. 호실을 다시 선택해 주세요.",
        actionLabel: "호실 다시 선택하기",
      });
      return;
    }
    const currentRows = rowsRef.current;
    const matches: Array<{ row: RentRollRowItem; index: number }> = [];
    for (let idx = 0; idx < currentRows.length; idx += 1) {
      if (String(currentRows[idx]?.id ?? "").trim() === targetId) {
        matches.push({ row: currentRows[idx], index: idx });
      }
    }
    if (matches.length !== 1) {
      setPendingDeleteConfirm(null);
      setDeleteGuardNotice({
        message: "목록이 바뀌어 삭제하지 않았어요. 호실을 다시 선택해 주세요.",
        actionLabel: "호실 다시 선택하기",
      });
      return;
    }
    const matched = matches[0];
    const currentFloor = String(matched.row.floor ?? "").trim();
    const currentUnit = String(matched.row.unit ?? "").trim();
    const currentLabel = formatKoreanRowDeleteLabel(matched.row);
    const currentDependents = findDependentMergedContractRows(currentRows, matched.index);
    const currentContractSignature = buildDeleteContractSignature(matched.row, currentDependents);
    if (
      currentFloor !== pendingDeleteConfirm.targetFloor ||
      currentUnit !== pendingDeleteConfirm.targetUnit ||
      currentLabel !== pendingDeleteConfirm.targetLabel ||
      currentContractSignature !== pendingDeleteConfirm.contractSignature
    ) {
      setPendingDeleteConfirm(null);
      setDeleteGuardNotice({
        message: "호실 또는 계약 연결이 바뀌어 삭제하지 않았어요. 호실을 다시 선택해 주세요.",
        actionLabel: "호실 다시 선택하기",
      });
      return;
    }
    setPendingDeleteConfirm(null);
    setDeleteGuardNotice(null);
    executeDeleteRowAtIndex(matched.index);
  };

  const dismissDeleteBanner = (eventId: string) => {
    setUndoLedger((prev) => {
      const next = prev.map((e) =>
        e.kind === "delete_row" && e.eventId === eventId
          ? { ...e, bannerDismissed: true }
          : e
      );
      undoLedgerRef.current = next;
      return next;
    });
  };

  // TSV Clipboard Paste Handler
  const openMultiColumnPasteConfirmOrApply = useCallback(
    (clipboardData: string): boolean => {
      if (!clipboardData || (!clipboardData.includes("\t") && !clipboardData.includes("\n"))) {
        return false;
      }
      const hasMultiColDelimiter =
        clipboardData.includes("\t") ||
        clipboardData.includes("|") ||
        clipboardData.includes(",");
      if (!hasMultiColDelimiter) {
        return false;
      }
      const result = parseTsvRentRoll(clipboardData, rowsRef.current.length + 1, {
        requireUnitConfirmation: true,
      });
      if (result.rows.length === 0) {
        return false;
      }
      const hasUnitConfirmNeeded = result.rows.some(
        (r) =>
          r.depositParseError === "unit_confirmation_needed" ||
          r.monthlyRentParseError === "unit_confirmation_needed" ||
          r.maintenanceParseError === "unit_confirmation_needed",
      );
      const hasInvalidCells = result.rows.some(
        (r) =>
          r.depositInputState === "invalid" ||
          r.monthlyRentInputState === "invalid" ||
          r.maintenanceInputState === "invalid",
      );

      if (rowsRef.current.length > 0 || hasUnitConfirmNeeded || hasInvalidCells) {
        const beforeSummary = summarizeRentRollContracts(rowsRef.current);
        const pastedSummary = summarizeRentRollContracts(result.rows);
        setPendingPasteConfirm({
          kind: "multi_column",
          docScopeKey: docScopeKeyRef.current,
          listSnapshotSignature: buildPasteListSignature(rowsRef.current),
          rawClipboard: clipboardData,
          pastedRows: result.rows,
          hasUnitConfirmNeeded,
          hasInvalidCells,
          beforeCount: rowsRef.current.length,
          beforeRentSum: beforeSummary.totalMonthlyRentManwon,
          pastedRentSum: pastedSummary.totalMonthlyRentManwon,
          hasUnitMistakes: result.hasUnitMistakes,
        });
        return true;
      }

      const sortedRows = [...result.rows].sort(
        (a, b) => rankFloorTopDown(b.floor) - rankFloorTopDown(a.floor),
      );
      commitRowsWithUndo(sortedRows);
      setPasteNotice(
        result.hasUnitMistakes
          ? "⚠️ 엑셀 데이터 중 원 단위(예: 50,000,000)가 감지되어 만 원(5,000만 원)으로 자동 보정되었습니다."
          : `✓ ${sortedRows.length}개 행이 최고층→지하순으로 반영되었습니다.`,
      );
      setTimeout(() => setPasteNotice(null), 8000);
      return true;
    },
    [commitRowsWithUndo],
  );

  const openSingleColumnPasteConfirm = useCallback(
    (clipboardData: string, targetRowIdx: number, colKey: string): boolean => {
      const rawLines = clipboardData.split(/\r?\n/);
      if (rawLines.length > 1 && rawLines[rawLines.length - 1] === "") {
        rawLines.pop();
      }
      const colLines = rawLines.map((s) => s.trim());
      if (colLines.length === 0) return false;

      const isAmountCol =
        colKey === "depositManwon" ||
        colKey === "monthlyRentManwon" ||
        colKey === "maintenanceManwon";
      const isAreaCol = colKey === "areaSqm" || colKey === "exclusiveAreaSqm";
      const isTextCol =
        colKey === "tenantName" ||
        colKey === "use" ||
        colKey === "unit" ||
        colKey === "leaseExpiry";

      if (!isAmountCol && !isAreaCol && !isTextCol) {
        return false;
      }

      const colLabelMap: Record<string, string> = {
        depositManwon: "보증금(만)",
        monthlyRentManwon: "월세(만)",
        maintenanceManwon: "관리비(만)",
        areaSqm: "면적",
        exclusiveAreaSqm: "전용면적",
        tenantName: "임차인",
        use: "업종/용도",
        unit: "호실",
        leaseExpiry: "만기일",
      };

      const currentRows = rowsRef.current;
      const proposedRows = currentRows.map((r) => ({ ...r }));
      const rowDiffs: SingleColumnPasteDiffItem[] = [];
      const overflowLines: string[] = [];
      let unitConfirmCount = 0;
      let precisionConfirmCount = 0;
      let invalidCount = 0;

      for (let offset = 0; offset < colLines.length; offset += 1) {
        const idx = targetRowIdx + offset;
        if (idx >= proposedRows.length) {
          const extraLine = colLines[offset];
          if (extraLine !== "") {
            overflowLines.push(extraLine);
          }
          continue;
        }
        const row = proposedRows[idx];
        const rawLine = colLines[offset];
        const rowLabel = formatKoreanRowDeleteLabel(row);

        if (rawLine === "") {
          const beforeVal = isAmountCol
            ? String((row[colKey as keyof RentRollRowItem] as number | undefined) ?? 0)
            : String(row[colKey as keyof RentRollRowItem] ?? "");
          rowDiffs.push({
            rowIndex: idx,
            rowId: row.id,
            rowLabel,
            rawLine,
            status: "blank_kept",
            beforeLabel: beforeVal,
            afterLabel: "기존 값 유지",
          });
          continue;
        }

        if (isAmountCol) {
          const beforeNumeric = Number(
            (row[colKey as keyof RentRollRowItem] as number | undefined) ?? 0,
          );
          const parsed = parseManwonCellInput(rawLine);

          if (parsed.inputState === "entered") {
            const stateField =
              colKey === "depositManwon"
                ? "depositInputState"
                : colKey === "monthlyRentManwon"
                  ? "monthlyRentInputState"
                  : "maintenanceInputState";
            const rawField =
              colKey === "depositManwon"
                ? "depositRawInput"
                : colKey === "monthlyRentManwon"
                  ? "monthlyRentRawInput"
                  : "maintenanceRawInput";
            const errField =
              colKey === "depositManwon"
                ? "depositParseError"
                : colKey === "monthlyRentManwon"
                  ? "monthlyRentParseError"
                  : "maintenanceParseError";
            proposedRows[idx] = {
              ...row,
              [colKey]: parsed.manwon,
              [stateField]: "entered",
              [rawField]: undefined,
              [errField]: undefined,
            };
            rowDiffs.push({
              rowIndex: idx,
              rowId: row.id,
              rowLabel,
              rawLine,
              status: parsed.manwon === beforeNumeric ? "unchanged" : "changed",
              beforeLabel: String(beforeNumeric),
              afterLabel: String(parsed.manwon),
              parsed,
              beforeNumeric,
              afterNumeric: parsed.manwon,
            });
          } else if (parsed.errorKind === "unit_confirmation_needed") {
            unitConfirmCount += 1;
            rowDiffs.push({
              rowIndex: idx,
              rowId: row.id,
              rowLabel,
              rawLine,
              status: "unit_confirm",
              beforeLabel: String(beforeNumeric),
              afterLabel: `확인 필요 (${rawLine} → 원 기준 ${parsed.suggestedManwon?.toLocaleString("ko-KR")}만 원?)`,
              parsed,
              beforeNumeric,
            });
          } else if (parsed.errorKind === "precision_confirmation_needed") {
            precisionConfirmCount += 1;
            rowDiffs.push({
              rowIndex: idx,
              rowId: row.id,
              rowLabel,
              rawLine,
              status: "precision_confirm",
              beforeLabel: String(beforeNumeric),
              afterLabel: `반올림 확인 (${rawLine} → ${parsed.suggestedManwon?.toLocaleString("ko-KR")}만 원?)`,
              parsed,
              beforeNumeric,
            });
          } else {
            invalidCount += 1;
            rowDiffs.push({
              rowIndex: idx,
              rowId: row.id,
              rowLabel,
              rawLine,
              status: "invalid_skipped",
              beforeLabel: String(beforeNumeric),
              afterLabel: `오류 ('${rawLine}') · 기존 값 유지`,
              parsed,
              beforeNumeric,
            });
          }
        } else if (isAreaCol) {
          const parsedArea = parseAreaCellValue(rawLine, effectiveAreaUnit);
          const beforeStr = formatAreaValueForDisplay(
            row[colKey as "areaSqm" | "exclusiveAreaSqm"],
            effectiveAreaUnit,
          );
          if (parsedArea !== undefined) {
            proposedRows[idx] = { ...row, [colKey]: parsedArea, areaPyeong: undefined };
            rowDiffs.push({
              rowIndex: idx,
              rowId: row.id,
              rowLabel,
              rawLine,
              status: "changed",
              beforeLabel: beforeStr || "-",
              afterLabel: formatAreaValueForDisplay(parsedArea, effectiveAreaUnit),
            });
          } else {
            invalidCount += 1;
            rowDiffs.push({
              rowIndex: idx,
              rowId: row.id,
              rowLabel,
              rawLine,
              status: "invalid_skipped",
              beforeLabel: beforeStr || "-",
              afterLabel: `오류 ('${rawLine}') · 기존 값 유지`,
            });
          }
        } else {
          const beforeStr = String(row[colKey as keyof RentRollRowItem] ?? "");
          if (colKey === "leaseExpiry") {
            const expParsed = parseLeaseExpiryDate(rawLine);
            proposedRows[idx] = {
              ...row,
              leaseExpiry: rawLine,
              normalizedExpiry: expParsed.normalized,
              isExpired: expParsed.isExpired,
            };
          } else {
            proposedRows[idx] = { ...row, [colKey]: rawLine };
          }
          rowDiffs.push({
            rowIndex: idx,
            rowId: row.id,
            rowLabel,
            rawLine,
            status: rawLine === beforeStr ? "unchanged" : "changed",
            beforeLabel: beforeStr || "-",
            afterLabel: rawLine,
          });
        }
      }

      const beforeSummary = summarizeRentRollContracts(currentRows);
      const afterSummary = summarizeRentRollContracts(proposedRows);
      const pickSum = (s: ReturnType<typeof summarizeRentRollContracts>): number => {
        if (colKey === "depositManwon") return s.totalDepositManwon;
        if (colKey === "maintenanceManwon") return s.totalMaintenanceManwon;
        return s.totalMonthlyRentManwon;
      };

      const startRowLabel = currentRows[targetRowIdx]
        ? formatKoreanRowDeleteLabel(currentRows[targetRowIdx])
        : `${targetRowIdx + 1}행`;

      setPendingPasteConfirm({
        kind: "single_column",
        docScopeKey: docScopeKeyRef.current,
        listSnapshotSignature: buildPasteListSignature(currentRows),
        rawClipboard: clipboardData,
        colKey,
        colLabel: colLabelMap[colKey] || colKey,
        startRowIdx: targetRowIdx,
        startRowLabel,
        rowDiffs,
        overflowLines,
        beforeSumManwon: pickSum(beforeSummary),
        afterSumManwon: pickSum(afterSummary),
        unitConfirmCount,
        precisionConfirmCount,
        invalidCount,
        proposedRows,
      });
      return true;
    },
    [effectiveAreaUnit],
  );

  const handlePaste = (e: React.ClipboardEvent) => {
    const clipboardData = e.clipboardData.getData("text");
    if (!clipboardData || (!clipboardData.includes("\t") && !clipboardData.includes("\n"))) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    (e.nativeEvent as unknown as { __rrPasteHandled?: boolean }).__rrPasteHandled = true;

    const hasMultiColDelimiter =
      clipboardData.includes("\t") ||
      clipboardData.includes("|") ||
      clipboardData.includes(",");

    // 단일 열 세로 붙여넣기 (탭/다열 구분자 없이 개행만 있고, 현재 선택된 셀이 층이 아닌 단일 컬럼일 때)
    if (!hasMultiColDelimiter && activeCell && activeCell.colKey !== "floor") {
      if (openSingleColumnPasteConfirm(clipboardData, activeCell.rowIdx, activeCell.colKey)) {
        return;
      }
    }

    if (!hasMultiColDelimiter) {
      setPasteNotice(
        "💡 한 열의 숫자를 세로로 붙여넣으려면 보증금·월세 등 입력칸을 먼저 클릭한 뒤 붙여넣어 주세요.",
      );
      setTimeout(() => setPasteNotice(null), 6000);
      return;
    }

    openMultiColumnPasteConfirmOrApply(clipboardData);
  };

  const handleClickPasteFromClipboard = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === "function") {
        const text = await navigator.clipboard.readText();
        if (openMultiColumnPasteConfirmOrApply(text)) return;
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
    lastCellUndoMetaRef.current = null;
    commitRowsWithUndo(
      sorted,
      true,
      source === "table" ? "붙여넣은 임대차 표 반영을 되돌릴 수 있어요" : "AI 임대차 구성 반영을 되돌릴 수 있어요",
    );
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

  // Global paste listener while RentRollGrid is visible on screen (single-owner guard)
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      return (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable
      );
    };

    const onWindowPaste = (e: ClipboardEvent) => {
      if (
        e.defaultPrevented ||
        (e as unknown as { __rrPasteHandled?: boolean }).__rrPasteHandled ||
        isEditableTarget(e.target)
      ) {
        return;
      }
      if (!containerRef.current || !document.body.contains(containerRef.current)) return;
      if (containerRef.current.closest(".hidden") || containerRef.current.closest("[hidden]")) {
        return;
      }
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
      if (text && (text.includes("\t") || text.includes("|") || text.includes(","))) {
        e.preventDefault();
        openMultiColumnPasteConfirmOrApply(text);
      }
    };
    window.addEventListener("paste", onWindowPaste);
    return () => window.removeEventListener("paste", onWindowPaste);
  }, [openMultiColumnPasteConfirmOrApply]);

  const scrollDesktopCellIntoSafeViewport = useCallback(
    (cellEl: HTMLInputElement, opts?: { includeHeader?: boolean; callScrollIntoView?: boolean }) => {
      if (typeof window === "undefined" || typeof document === "undefined") return;
      const includeHeader = opts?.includeHeader ?? false;
      const gridEl = gridRef.current;
      const rowEl = cellEl.closest<HTMLElement>("tr") ?? cellEl;
      const theadEl = gridEl?.querySelector<HTMLElement>("thead") ?? null;
      const topbarEl = document.querySelector<HTMLElement>('[data-testid="workspace-topbar"]');
      const stepTabsEl = document.querySelector<HTMLElement>('[data-testid="im-editor-primary-tabs"]');
      const scrollContainer =
        cellEl.closest<HTMLElement>('[data-testid="workspace-editor-scroll"]') ||
        cellEl.closest<HTMLElement>(".overflow-y-auto");

      const topbarRect = topbarEl?.getBoundingClientRect();
      const stepTabsRect = stepTabsEl?.getBoundingClientRect();
      const theadRect = theadEl?.getBoundingClientRect();
      const theadHeight =
        (theadRect && theadRect.height > 0 ? theadRect.height : theadEl?.offsetHeight) || 44;
      const stepTabsHeight =
        (stepTabsRect && stepTabsRect.height > 0 ? stepTabsRect.height : stepTabsEl?.offsetHeight) || 0;
      const topbarHeight =
        (topbarRect && topbarRect.height > 0 ? topbarRect.height : topbarEl?.offsetHeight) || 0;

      const stickyThs = Array.from(
        gridEl?.querySelectorAll<HTMLElement>("thead th.sticky") ?? [],
      );
      const stickyLeftWidth = stickyThs.reduce(
        (sum, th) => sum + (th.getBoundingClientRect().width || th.offsetWidth || 0),
        0,
      );

      let stickyObstructionPx = 0;
      let safeTopInViewport = 12;
      let viewportBottom = (window.innerHeight || 900) - 12;

      if (scrollContainer) {
        const containerRect = scrollContainer.getBoundingClientRect();
        const topbarOverlap =
          topbarRect && topbarRect.height > 0
            ? Math.max(0, topbarRect.bottom - containerRect.top)
            : 0;
        const tabsInContainer = Boolean(stepTabsEl && scrollContainer.contains(stepTabsEl));
        const tabsOverlap =
          stepTabsEl && !tabsInContainer && stepTabsRect && stepTabsRect.height > 0
            ? Math.max(0, stepTabsRect.bottom - containerRect.top)
            : 0;
        stickyObstructionPx = Math.max(
          topbarOverlap,
          tabsOverlap,
          tabsInContainer ? stepTabsHeight : 0,
        );
        safeTopInViewport = containerRect.top + stickyObstructionPx + 12;
        if (containerRect.height > 0) {
          viewportBottom = containerRect.bottom - 12;
        }
      } else {
        const topbarBottom =
          topbarRect && topbarRect.height > 0 && topbarRect.top <= 4
            ? topbarRect.bottom
            : topbarHeight;
        const stepTabsBottom =
          stepTabsRect && stepTabsRect.height > 0 && stepTabsRect.top <= topbarBottom + 12
            ? stepTabsRect.bottom
            : stepTabsHeight > 0
              ? topbarBottom + stepTabsHeight
              : topbarBottom;
        stickyObstructionPx = Math.max(topbarBottom, stepTabsBottom);
        safeTopInViewport = stickyObstructionPx + 12;
      }

      const requiredScrollMarginTop = Math.ceil(
        stickyObstructionPx + (includeHeader ? theadHeight : 0) + 16,
      );
      cellEl.style.scrollMarginTop = `${requiredScrollMarginTop}px`;
      cellEl.style.scrollMarginBottom = "24px";
      cellEl.style.scrollMarginLeft = `${Math.ceil(stickyLeftWidth + 16)}px`;
      if (rowEl !== cellEl) {
        rowEl.style.scrollMarginTop = `${requiredScrollMarginTop}px`;
        rowEl.style.scrollMarginBottom = "24px";
      }

      if (opts?.callScrollIntoView) {
        cellEl.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      }

      const postTheadRect = theadEl?.getBoundingClientRect();
      const postRowRect = rowEl.getBoundingClientRect();
      const postCellRect = cellEl.getBoundingClientRect();
      let deltaY = 0;

      if (
        includeHeader &&
        postTheadRect &&
        postTheadRect.height > 0 &&
        postRowRect.height > 0
      ) {
        const combinedHeight = postRowRect.bottom - postTheadRect.top;
        if (combinedHeight <= Math.max(0, viewportBottom - safeTopInViewport)) {
          if (postTheadRect.top < safeTopInViewport) {
            deltaY = postTheadRect.top - safeTopInViewport;
          } else if (postRowRect.bottom > viewportBottom) {
            deltaY = postRowRect.bottom - viewportBottom;
          }
        } else if (postRowRect.top < safeTopInViewport) {
          deltaY = postRowRect.top - safeTopInViewport;
        } else if (postRowRect.bottom > viewportBottom) {
          deltaY = postRowRect.bottom - viewportBottom;
        }
      } else if (postRowRect.height > 0) {
        if (postRowRect.top < safeTopInViewport) {
          deltaY = postRowRect.top - safeTopInViewport;
        } else if (postRowRect.bottom > viewportBottom) {
          deltaY = postRowRect.bottom - viewportBottom;
        }
      } else if (postCellRect.height > 0) {
        if (postCellRect.top < safeTopInViewport) {
          deltaY = postCellRect.top - safeTopInViewport;
        } else if (postCellRect.bottom > viewportBottom) {
          deltaY = postCellRect.bottom - viewportBottom;
        }
      }

      if (deltaY !== 0) {
        if (scrollContainer) {
          scrollContainer.scrollTop += deltaY;
        } else if (typeof window.scrollBy === "function") {
          window.scrollBy(0, deltaY);
        }
      }

      const hScrollEl = gridEl?.querySelector<HTMLElement>(
        '[data-testid="rent-roll-scroll-container"]',
      );
      if (hScrollEl) {
        const hRect = hScrollEl.getBoundingClientRect();
        const cRect = cellEl.getBoundingClientRect();
        if (hRect.width > 0 && cRect.width > 0) {
          const safeHLeft = hRect.left + stickyLeftWidth + 8;
          const safeHRight = hRect.right - 8;
          if (cRect.left < safeHLeft) {
            hScrollEl.scrollLeft += cRect.left - safeHLeft;
          } else if (cRect.right > safeHRight) {
            hScrollEl.scrollLeft += cRect.right - safeHRight;
          }
        }
      }
    },
    [],
  );

  const pendingHeaderJumpRef = useRef<boolean>(false);

  const focusGridCell = useCallback(
    (
      targetRowIdx: number,
      colKey: string,
      opts?: { preventScroll?: boolean; includeHeader?: boolean },
    ): boolean => {
      if (!gridRef.current) return false;
      const direct = gridRef.current.querySelector<HTMLInputElement>(
        `input[data-rr-row="${targetRowIdx}"][data-rr-col="${colKey}"]`
      );
      if (direct && !direct.disabled) {
        scrollDesktopCellIntoSafeViewport(direct, {
          includeHeader: opts?.includeHeader ?? false,
          callScrollIntoView: false,
        });
        direct.focus({ preventScroll: opts?.preventScroll ?? true });
        direct.select?.();
        return true;
      }
      const fallback = gridRef.current.querySelector<HTMLInputElement>(
        `input[data-rr-row="${targetRowIdx}"]:not([disabled])`
      );
      if (fallback) {
        scrollDesktopCellIntoSafeViewport(fallback, {
          includeHeader: opts?.includeHeader ?? false,
          callScrollIntoView: false,
        });
        fallback.focus({ preventScroll: opts?.preventScroll ?? true });
        fallback.select?.();
        return true;
      }
      return false;
    },
    [scrollDesktopCellIntoSafeViewport],
  );

  useEffect(() => {
    if (!activeCell || contextMenuRowIdx !== null) return;
    const includeHeader = pendingHeaderJumpRef.current;
    pendingHeaderJumpRef.current = false;
    focusGridCell(activeCell.rowIdx, activeCell.colKey, {
      preventScroll: true,
      includeHeader,
    });
  }, [activeCell, rows.length, contextMenuRowIdx, focusGridCell]);

  // Close row <details> menu on Escape or outside click
  useEffect(() => {
    if (contextMenuRowIdx === null) return;
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setContextMenuRowIdx(null);
      }
    };
    const onDocPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest("[data-rr-row-menu]")) return;
      setContextMenuRowIdx(null);
    };
    window.addEventListener("keydown", onDocKeyDown);
    window.addEventListener("mousedown", onDocPointerDown);
    return () => {
      window.removeEventListener("keydown", onDocKeyDown);
      window.removeEventListener("mousedown", onDocPointerDown);
    };
  }, [contextMenuRowIdx]);

  // Global Ctrl+Z / Cmd+Z handler across mobile (<640px) and desktop (>=640px), strictly scoped to visible RentRollGrid
  useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if ((e as unknown as { isComposing?: boolean }).isComposing) return;
      if (!((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z")) {
        return;
      }
      const containerEl = containerRef.current;
      if (!containerEl || !document.body.contains(containerEl)) return;
      if (containerEl.closest(".hidden") || containerEl.closest("[hidden]")) return;

      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        activeEl !== document.body &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.tagName === "SELECT" ||
          activeEl.isContentEditable) &&
        !containerEl.contains(activeEl)
      ) {
        return;
      }

      if (handleUndoHistory()) {
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onWindowKeyDown);
    return () => window.removeEventListener("keydown", onWindowKeyDown);
  }, [handleUndoHistory]);

  // Keyboard navigation across cells (Excel-like ArrowUp/Down, Enter, Ctrl+D, Ctrl+Z)
  const handleKeyDown = (e: React.KeyboardEvent, rowIdx: number, colKey: string) => {
    if ((e.nativeEvent as { isComposing?: boolean })?.isComposing) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
      if (handleUndoHistory()) {
        e.preventDefault();
      }
      return;
    }
    if (e.key === "ArrowDown" || (e.key === "Enter" && !e.shiftKey)) {
      e.preventDefault();
      if (rowIdx >= rows.length - 1) {
        if (e.key === "Enter") {
          setActiveCell(null);
          addFloorBtnRef.current?.focus();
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
    let yieldBlockReason: string | null = null;

    if (!summary.isYieldComputable) {
      yieldBlockReason = summary.hasInvalidAmount
        ? "잘못된 금액 또는 확인 필요 입력 있음 · 수익률 계산 대기"
        : summary.activeLeaseContractCount === 0
          ? "임대 계약 미입력 · 수익률 계산 대기"
          : summary.hasAnyMissingDeposit || summary.hasAnyMissingRent
            ? "임대 금액 미입력 · 수익률 계산 대기"
            : "금액 입력 확인 필요 · 수익률 계산 대기";
    } else if (!askingPriceManwon || askingPriceManwon <= 0) {
      yieldBlockReason = "희망 매매가 미입력 · 수익률 계산 대기";
    } else if (askingPriceManwon <= totalDeposit) {
      yieldBlockReason = "매매가 ≤ 보증금 · 실투자금 분모 계산 불가";
    } else {
      const netInvestment = askingPriceManwon - totalDeposit;
      grossYieldPct = (annualRent / netInvestment) * 100;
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
      yieldBlockReason,
      isYieldComputable: summary.isYieldComputable,
      activeLeaseContractCount: summary.activeLeaseContractCount,
      confirmedDepositContractCount: summary.confirmedDepositContractCount,
      confirmedRentContractCount: summary.confirmedRentContractCount,
      missingDepositCount: summary.missingDepositContractCount,
      missingRentCount: summary.missingRentContractCount,
      hasAnyMissingDeposit: summary.hasAnyMissingDeposit,
      hasAnyMissingRent: summary.hasAnyMissingRent,
      confirmedCount: summary.confirmedContractCount,
      unenteredCount: summary.unenteredOccupiedCount,
      confirmedUnitCount: summary.confirmedUnitCount,
      totalUnitCount: summary.totalUnitCount,
      unconfirmedUnitCount: summary.unconfirmedUnitCount,
      groupedContractCount: summary.groupedContractCount,
      firstUnenteredRowIndex: summary.firstUnenteredOccupiedRowIndex,
      firstUnenteredRowId: summary.firstUnenteredOccupiedRowId,
      firstMissingFieldTarget: summary.firstMissingFieldTarget,
      hasInvalidAmount: summary.hasInvalidAmount,
      invalidAmountRowCount: summary.invalidAmountRowCount,
      basicFilledCount,
    };
  }, [rows, askingPriceManwon]);

  const handleJumpToFirstUnenteredDesktop = useCallback(() => {
    const targetIdx = totals.firstUnenteredRowIndex;
    if (targetIdx === null || targetIdx < 0 || targetIdx >= rows.length) return;
    const targetRow = rows[targetIdx];
    if (targetRow?.id) {
      notifyActiveRowChange(targetRow.id);
    }
    pendingHeaderJumpRef.current = true;
    setActiveCell({ rowIdx: targetIdx, colKey: "depositManwon" });
    const cellEl = gridRef.current?.querySelector<HTMLInputElement>(
      `input[data-rr-row="${targetIdx}"][data-rr-col="depositManwon"]`
    );
    if (cellEl) {
      scrollDesktopCellIntoSafeViewport(cellEl, {
        includeHeader: true,
        callScrollIntoView: true,
      });
    }
    focusGridCell(targetIdx, "depositManwon", {
      preventScroll: true,
      includeHeader: true,
    });
  }, [
    totals.firstUnenteredRowIndex,
    rows,
    notifyActiveRowChange,
    scrollDesktopCellIntoSafeViewport,
    focusGridCell,
  ]);

  const handleJumpToFirstMissingFieldDesktop = useCallback(() => {
    const target = totals.firstMissingFieldTarget;
    if (!target || target.rowIndex < 0 || target.rowIndex >= rows.length) return;
    const targetRow = rows[target.rowIndex];
    if (targetRow?.id) {
      notifyActiveRowChange(targetRow.id);
    }
    pendingHeaderJumpRef.current = true;
    setActiveCell({ rowIdx: target.rowIndex, colKey: target.field });
    const cellEl = gridRef.current?.querySelector<HTMLInputElement>(
      `input[data-rr-row="${target.rowIndex}"][data-rr-col="${target.field}"]`
    );
    if (cellEl) {
      scrollDesktopCellIntoSafeViewport(cellEl, {
        includeHeader: true,
        callScrollIntoView: true,
      });
    }
    focusGridCell(target.rowIndex, target.field, {
      preventScroll: true,
      includeHeader: true,
    });
  }, [
    totals.firstMissingFieldTarget,
    rows,
    notifyActiveRowChange,
    scrollDesktopCellIntoSafeViewport,
    focusGridCell,
  ]);

  const scopedUnconsumedEntries = useMemo(
    () =>
      undoLedger.filter(
        (entry) => entry.docScopeKey === effectiveDocScopeKey && !entry.consumed
      ),
    [undoLedger, effectiveDocScopeKey]
  );

  const scopedDeleteEntries = useMemo(
    () =>
      scopedUnconsumedEntries.filter(
        (
          entry
        ): entry is Extract<RentRollUndoLedgerEntry, { kind: "delete_row" }> =>
          entry.kind === "delete_row"
      ),
    [scopedUnconsumedEntries]
  );

  const latestBannerDeleteEntry = useMemo(() => {
    for (let i = scopedDeleteEntries.length - 1; i >= 0; i -= 1) {
      if (!scopedDeleteEntries[i].bannerDismissed) {
        return scopedDeleteEntries[i];
      }
    }
    return null;
  }, [scopedDeleteEntries]);

  const activePendingDeleteConfirm =
    pendingDeleteConfirm && pendingDeleteConfirm.docScopeKey === effectiveDocScopeKey
      ? pendingDeleteConfirm
      : null;

  const activePendingPasteConfirm =
    pendingPasteConfirm && pendingPasteConfirm.docScopeKey === effectiveDocScopeKey
      ? pendingPasteConfirm
      : null;

  const isPasteConfirmStale = Boolean(
    activePendingPasteConfirm &&
      activePendingPasteConfirm.listSnapshotSignature !== buildPasteListSignature(rows),
  );

  const latestUnconsumedEntry =
    scopedUnconsumedEntries.length > 0
      ? scopedUnconsumedEntries[scopedUnconsumedEntries.length - 1]
      : null;

  const applySingleColPasteWithMode = (
    confirm: Extract<PendingPasteConfirmation, { kind: "single_column" }>,
    resolutionMode: "valid_only" | "won" | "manwon" | "round",
    includeOverflow = false,
  ) => {
    if (buildPasteListSignature(rowsRef.current) !== confirm.listSnapshotSignature) {
      return;
    }
    const nextRows = confirm.proposedRows.map((r) => ({ ...r }));
    const colKey = confirm.colKey as "depositManwon" | "monthlyRentManwon" | "maintenanceManwon";
    const isAmountCol =
      colKey === "depositManwon" ||
      colKey === "monthlyRentManwon" ||
      colKey === "maintenanceManwon";
    const stateField =
      colKey === "depositManwon"
        ? "depositInputState"
        : colKey === "monthlyRentManwon"
          ? "monthlyRentInputState"
          : "maintenanceInputState";
    const rawField =
      colKey === "depositManwon"
        ? "depositRawInput"
        : colKey === "monthlyRentManwon"
          ? "monthlyRentRawInput"
          : "maintenanceRawInput";
    const errField =
      colKey === "depositManwon"
        ? "depositParseError"
        : colKey === "monthlyRentManwon"
          ? "monthlyRentParseError"
          : "maintenanceParseError";

    for (const diff of confirm.rowDiffs) {
      if (diff.status === "unit_confirm" && diff.parsed) {
        if (resolutionMode === "won" && diff.parsed.suggestedManwon !== undefined) {
          nextRows[diff.rowIndex] = {
            ...nextRows[diff.rowIndex],
            [colKey]: diff.parsed.suggestedManwon,
            [stateField]: "entered",
            [rawField]: undefined,
            [errField]: undefined,
          };
        } else if (resolutionMode === "manwon" && diff.parsed.exactKrw !== undefined) {
          nextRows[diff.rowIndex] = {
            ...nextRows[diff.rowIndex],
            [colKey]: diff.parsed.exactKrw,
            [stateField]: "entered",
            [rawField]: undefined,
            [errField]: undefined,
          };
        }
      } else if (
        diff.status === "precision_confirm" &&
        resolutionMode === "round" &&
        diff.parsed?.suggestedManwon !== undefined
      ) {
        nextRows[diff.rowIndex] = {
          ...nextRows[diff.rowIndex],
          [colKey]: diff.parsed.suggestedManwon,
          [stateField]: "entered",
          [rawField]: undefined,
          [errField]: undefined,
        };
      }
    }

    let addedOverflowCount = 0;
    if (includeOverflow && confirm.overflowLines.length > 0) {
      let maxGround = 0;
      for (const r of nextRows) {
        const norm = normalizeFloorName(r.floor);
        if (!/^B/i.test(norm)) {
          const m = norm.match(/(\d+)/);
          if (m) {
            const n = parseInt(m[1], 10);
            if (n > maxGround) maxGround = n;
          }
        }
      }
      const stamp = Date.now();
      confirm.overflowLines.forEach((extraLine, idx) => {
        const nextFloorNum = maxGround + idx + 1;
        const baseRow: RentRollRowItem = {
          id: `rr-paste-ovf-${stamp}-${idx}`,
          floor: `${nextFloorNum}F`,
          unit: `${nextFloorNum}01호`,
          use: "근린생활시설",
          depositManwon: 0,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          depositInputState: "missing",
          monthlyRentInputState: "missing",
          leaseExpiry: "",
          status: "occupied",
        };
        if (isAmountCol) {
          const parsed = parseManwonCellInput(extraLine);
          if (parsed.inputState === "entered") {
            baseRow[colKey] = parsed.manwon;
            baseRow[stateField] = "entered";
          } else if (parsed.errorKind === "unit_confirmation_needed" && resolutionMode === "won" && parsed.suggestedManwon !== undefined) {
            baseRow[colKey] = parsed.suggestedManwon;
            baseRow[stateField] = "entered";
          } else if (parsed.errorKind === "unit_confirmation_needed" && resolutionMode === "manwon" && parsed.exactKrw !== undefined) {
            baseRow[colKey] = parsed.exactKrw;
            baseRow[stateField] = "entered";
          } else if (parsed.errorKind === "precision_confirmation_needed" && resolutionMode === "round" && parsed.suggestedManwon !== undefined) {
            baseRow[colKey] = parsed.suggestedManwon;
            baseRow[stateField] = "entered";
          } else if (parsed.inputState === "invalid") {
            baseRow[stateField] = "invalid";
            baseRow[rawField] = extraLine;
            baseRow[errField] = parsed.errorKind;
          }
        } else if (confirm.colKey === "areaSqm" || confirm.colKey === "exclusiveAreaSqm") {
          const parsedArea = parseAreaCellValue(extraLine, effectiveAreaUnit);
          if (parsedArea !== undefined) {
            baseRow[confirm.colKey] = parsedArea;
          }
        } else if (confirm.colKey === "leaseExpiry") {
          const expParsed = parseLeaseExpiryDate(extraLine);
          baseRow.leaseExpiry = extraLine;
          baseRow.normalizedExpiry = expParsed.normalized;
          baseRow.isExpired = expParsed.isExpired;
        } else {
          (baseRow as unknown as Record<string, unknown>)[confirm.colKey] = extraLine;
        }
        nextRows.push(baseRow);
        addedOverflowCount += 1;
      });
    }

    commitRowsWithUndo(nextRows);
    setCellDraft(null);
    setPendingPasteConfirm(null);
    const appliedCount =
      confirm.rowDiffs.filter(
        (d) =>
          d.status === "changed" ||
          d.status === "unchanged" ||
          (resolutionMode !== "valid_only" &&
            (d.status === "unit_confirm" || d.status === "precision_confirm")),
      ).length + addedOverflowCount;
    setPasteNotice(
      `✓ ${confirm.colLabel} 열에 ${appliedCount}개 값을 반영했습니다.${
        addedOverflowCount > 0 ? ` (초과 ${addedOverflowCount}행 추가)` : ""
      }${confirm.invalidCount > 0 ? ` (오류 ${confirm.invalidCount}건 기존 값 유지)` : ""}`,
    );
    setTimeout(() => setPasteNotice(null), 6000);
  };

  const applyMultiColPaste = (
    confirm: Extract<PendingPasteConfirmation, { kind: "multi_column" }>,
    mode: "append" | "replace",
    convertUnitMistakesToWon: boolean,
  ) => {
    if (buildPasteListSignature(rowsRef.current) !== confirm.listSnapshotSignature) {
      return;
    }
    const baseRows = convertUnitMistakesToWon
      ? parseTsvRentRoll(confirm.rawClipboard, rowsRef.current.length + 1, {
          requireUnitConfirmation: false,
        }).rows
      : confirm.pastedRows;

    const stamp = Date.now();
    const preparedRows = baseRows.map((r, i) => ({
      ...r,
      id: `rr-paste-${stamp}-${i}`,
    }));

    if (mode === "append") {
      commitRowsWithUndo([...rowsRef.current, ...preparedRows]);
      setPasteNotice(`✓ 기존 표 뒤에 ${preparedRows.length}개 행을 추가했습니다.`);
    } else {
      const sorted = [...preparedRows].sort(
        (a, b) => rankFloorTopDown(b.floor) - rankFloorTopDown(a.floor),
      );
      commitRowsWithUndo(sorted);
      setPasteNotice(`✓ ${sorted.length}개 행으로 표를 교체했습니다.`);
    }
    setCellDraft(null);
    setPendingPasteConfirm(null);
    setTimeout(() => setPasteNotice(null), 6000);
  };

  const applyDesktopAmountCellInput = (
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

  const confirmDesktopAmountResolution = (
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

  const renderDesktopInvalidResolution = (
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
          data-testid={`rr-cell-error-${index}-${field}`}
          className="mt-1 flex flex-wrap items-center justify-end gap-1 text-sm"
        >
          <button
            type="button"
            onClick={() => confirmDesktopAmountResolution(index, field, parsed.suggestedManwon!)}
            className="rounded bg-[#1D4ED8] px-1.5 py-0.5 text-white font-bold cursor-pointer whitespace-nowrap"
          >
            반올림 적용 ({parsed.suggestedManwon.toLocaleString("ko-KR")}만 원)
          </button>
          <button
            type="button"
            onClick={() => confirmDesktopAmountResolution(index, field, null)}
            className="rounded border border-[#CBD5E1] bg-white px-1.5 py-0.5 text-[#334155] font-semibold cursor-pointer"
          >
            지우기
          </button>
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
          data-testid={`rr-cell-error-${index}-${field}`}
          className="mt-1 flex flex-wrap items-center justify-end gap-1 text-sm"
        >
          <button
            type="button"
            onClick={() => confirmDesktopAmountResolution(index, field, parsed.suggestedManwon!)}
            className="rounded bg-[#1D4ED8] px-1.5 py-0.5 text-white font-bold cursor-pointer whitespace-nowrap"
          >
            원 기준 → {parsed.suggestedManwon.toLocaleString("ko-KR")}만 원
          </button>
          <button
            type="button"
            onClick={() => confirmDesktopAmountResolution(index, field, parsed.exactKrw!)}
            className="rounded border border-[#CBD5E1] bg-white px-1.5 py-0.5 text-[#334155] font-semibold cursor-pointer whitespace-nowrap"
          >
            만 원 기준
          </button>
        </div>
      );
    }
    return (
      <div
        data-testid={`rr-cell-error-${index}-${field}`}
        className="mt-1 flex items-center justify-end gap-1 text-sm text-red-700 font-bold"
      >
        <span>형식 오류</span>
        <button
          type="button"
          onClick={() => confirmDesktopAmountResolution(index, field, null)}
          className="rounded border border-red-300 bg-white px-1.5 py-0.5 text-red-900 font-semibold cursor-pointer"
        >
          지우기
        </button>
      </div>
    );
  };

  const activeRow =
    (activeCell && rows[activeCell.rowIdx]) ||
    (effectiveActiveRowId ? rows.find((r) => r.id === effectiveActiveRowId) : null) ||
    null;
  const showExclusiveCol =
    showExclusiveArea || rows.some((r) => (r.exclusiveAreaSqm ?? 0) > 0);

  const sharedDeleteControlsNode =
    activePendingDeleteConfirm ||
    activePendingPasteConfirm ||
    deleteGuardNotice ||
    latestBannerDeleteEntry ||
    latestUnconsumedEntry?.kind === "table_snapshot" ||
    scopedDeleteEntries.length > 0 ? (
      <div className="space-y-2" data-testid="rentroll-delete-controls-region">
        {activePendingPasteConfirm && (
          <div
            role="dialog"
            aria-label="붙여넣기 적용 확인"
            data-testid="rentroll-paste-confirm-dialog"
            className="rounded-xl border-2 border-[#1D4ED8] bg-[#EFF6FF] p-3.5 text-sm text-[#0F172A] space-y-2.5"
          >
            {isPasteConfirmStale ? (
              <div className="space-y-2.5">
                <div
                  data-testid="rentroll-paste-stale-warning"
                  className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm font-bold text-amber-950"
                >
                  붙여넣기 미리보기를 연 뒤 호실 목록이나 순서가 변경되었습니다. 현재 목록 기준으로 다시 확인해 주세요.
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    data-testid="rentroll-paste-confirm-cancel"
                    onClick={() => setPendingPasteConfirm(null)}
                    className="min-h-[44px] px-4 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    data-testid="rentroll-paste-reconfirm-btn"
                    onClick={() => {
                      const prev = activePendingPasteConfirm;
                      if (prev.kind === "single_column") {
                        const safeIdx = Math.min(prev.startRowIdx, Math.max(0, rowsRef.current.length - 1));
                        if (!openSingleColumnPasteConfirm(prev.rawClipboard, safeIdx, prev.colKey)) {
                          setPendingPasteConfirm(null);
                        }
                      } else {
                        if (!openMultiColumnPasteConfirmOrApply(prev.rawClipboard)) {
                          setPendingPasteConfirm(null);
                        }
                      }
                    }}
                    className="min-h-[44px] px-4 py-1.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-extrabold cursor-pointer"
                  >
                    변경된 목록으로 다시 확인
                  </button>
                </div>
              </div>
            ) : activePendingPasteConfirm.kind === "single_column" ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="font-extrabold text-[#1E3A8A]">
                      {activePendingPasteConfirm.colLabel} 열 붙여넣기 확인 ({activePendingPasteConfirm.rowDiffs.length}행)
                    </p>
                    <p className="text-sm font-semibold text-[#334155]">
                      시작 위치: {activePendingPasteConfirm.startRowLabel} · {activePendingPasteConfirm.colLabel} (단위: 만 원) · 대상 호실:{" "}
                      {activePendingPasteConfirm.rowDiffs.map((d) => d.rowLabel).join(", ")}
                    </p>
                  </div>
                  <span className="font-bold text-[#1D4ED8] tabular-nums">
                    합계 변경:{" "}
                    {formatKoreanCurrencyReadout(activePendingPasteConfirm.beforeSumManwon).replace(/^=\s*/, "")}{" "}
                    →{" "}
                    {formatKoreanCurrencyReadout(activePendingPasteConfirm.afterSumManwon).replace(/^=\s*/, "")}
                  </span>
                </div>
                <ul className="max-h-40 overflow-y-auto rounded-lg border border-[#BFDBFE] bg-white divide-y divide-[#E2E8F0] px-2.5 py-1 text-sm">
                  {activePendingPasteConfirm.rowDiffs.map((diff) => (
                    <li
                      key={`${diff.rowId}-${diff.rowIndex}`}
                      className={`py-1 flex flex-wrap items-center justify-between gap-2 ${
                        diff.status === "invalid_skipped" ||
                        diff.status === "unit_confirm" ||
                        diff.status === "precision_confirm"
                          ? "text-red-800 font-bold"
                          : "text-[#334155]"
                      }`}
                    >
                      <span className="font-bold">{diff.rowLabel}</span>
                      <span className="tabular-nums">
                        {diff.beforeLabel} → {diff.afterLabel}
                      </span>
                    </li>
                  ))}
                </ul>
                {activePendingPasteConfirm.overflowLines.length > 0 && (
                  <p
                    data-testid="rentroll-paste-overflow-warning"
                    className="text-sm font-bold text-amber-950 bg-amber-50 border border-amber-400 rounded-lg px-2.5 py-1.5"
                  >
                    초과 행 확인 필요: 현재 표({activePendingPasteConfirm.rowDiffs.length}행 대상)보다{" "}
                    {activePendingPasteConfirm.overflowLines.length}줄(
                    {activePendingPasteConfirm.overflowLines.join(", ")})이 더 많습니다. 기존 호실까지만 반영하거나 새 행을 추가해 반영할 수 있습니다.
                  </p>
                )}
                {(activePendingPasteConfirm.unitConfirmCount > 0 ||
                  activePendingPasteConfirm.precisionConfirmCount > 0 ||
                  activePendingPasteConfirm.invalidCount > 0) && (
                  <p className="text-sm font-bold text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-2.5 py-1.5">
                    {activePendingPasteConfirm.unitConfirmCount > 0 &&
                      `단위 확인 필요 ${activePendingPasteConfirm.unitConfirmCount}건 · `}
                    {activePendingPasteConfirm.precisionConfirmCount > 0 &&
                      `반올림 확인 필요 ${activePendingPasteConfirm.precisionConfirmCount}건 · `}
                    {activePendingPasteConfirm.invalidCount > 0 &&
                      `검토 필요: 오류 ${activePendingPasteConfirm.invalidCount}건은 자동 반영하지 않고 기존 값을 유지합니다.`}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    data-testid="rentroll-paste-confirm-cancel"
                    onClick={() => setPendingPasteConfirm(null)}
                    className="min-h-[44px] px-4 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
                  >
                    취소
                  </button>
                  {activePendingPasteConfirm.unitConfirmCount > 0 && (
                    <>
                      <button
                        type="button"
                        data-testid="rentroll-paste-confirm-won"
                        onClick={() =>
                          applySingleColPasteWithMode(activePendingPasteConfirm, "won")
                        }
                        className="min-h-[44px] px-3.5 py-1.5 rounded-lg bg-[#065F46] hover:bg-[#047857] text-white text-sm font-bold cursor-pointer"
                      >
                        원 기준 일괄 적용
                      </button>
                      <button
                        type="button"
                        data-testid="rentroll-paste-confirm-manwon"
                        onClick={() =>
                          applySingleColPasteWithMode(activePendingPasteConfirm, "manwon")
                        }
                        className="min-h-[44px] px-3.5 py-1.5 rounded-lg border border-[#1D4ED8] bg-white text-[#1D4ED8] text-sm font-bold cursor-pointer"
                      >
                        만 원 기준 일괄 적용
                      </button>
                    </>
                  )}
                  {activePendingPasteConfirm.precisionConfirmCount > 0 && (
                    <button
                      type="button"
                      data-testid="rentroll-paste-confirm-round"
                      onClick={() =>
                        applySingleColPasteWithMode(activePendingPasteConfirm, "round")
                      }
                      className="min-h-[44px] px-3.5 py-1.5 rounded-lg bg-[#065F46] hover:bg-[#047857] text-white text-sm font-bold cursor-pointer"
                    >
                      반올림 일괄 적용
                    </button>
                  )}
                  {activePendingPasteConfirm.overflowLines.length > 0 && (
                    <button
                      type="button"
                      data-testid="rentroll-paste-confirm-add-overflow"
                      onClick={() =>
                        applySingleColPasteWithMode(activePendingPasteConfirm, "valid_only", true)
                      }
                      className="min-h-[44px] px-3.5 py-1.5 rounded-lg bg-[#065F46] hover:bg-[#047857] text-white text-sm font-bold cursor-pointer"
                    >
                      초과 {activePendingPasteConfirm.overflowLines.length}행 추가하여 모두 적용
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="rentroll-paste-confirm-apply"
                    onClick={() =>
                      applySingleColPasteWithMode(activePendingPasteConfirm, "valid_only", false)
                    }
                    className="min-h-[44px] px-4 py-1.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-extrabold cursor-pointer"
                  >
                    {activePendingPasteConfirm.overflowLines.length > 0
                      ? `기존 ${activePendingPasteConfirm.rowDiffs.length}행까지만 적용`
                      : activePendingPasteConfirm.invalidCount > 0
                        ? "오류 제외하고 나머지 적용"
                        : "적용하기"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <p className="font-extrabold text-[#1E3A8A]">
                    표 붙여넣기 확인 (단위: 만 원) — 기존 {activePendingPasteConfirm.beforeCount}행 (월세{" "}
                    {formatKoreanCurrencyReadout(activePendingPasteConfirm.beforeRentSum).replace(/^=\s*/, "")}) · 새 표{" "}
                    {activePendingPasteConfirm.pastedRows.length}행 (월세{" "}
                    {formatKoreanCurrencyReadout(activePendingPasteConfirm.pastedRentSum).replace(/^=\s*/, "")})
                  </p>
                  <ul className="max-h-36 overflow-y-auto rounded-lg border border-[#BFDBFE] bg-white divide-y divide-[#E2E8F0] px-2.5 py-1 text-sm">
                    {activePendingPasteConfirm.pastedRows.map((r, i) => (
                      <li key={`${r.id}-${i}`} className="py-1 flex justify-between gap-2">
                        <span className="font-bold">
                          {r.floor} {r.unit} {r.use}
                        </span>
                        <span className="tabular-nums">
                          {r.depositManwon.toLocaleString("ko-KR")} /{" "}
                          {r.monthlyRentManwon.toLocaleString("ko-KR")}만 원
                        </span>
                      </li>
                    ))}
                  </ul>
                  {(activePendingPasteConfirm.hasUnitConfirmNeeded ||
                    activePendingPasteConfirm.hasInvalidCells) && (
                    <p className="text-sm font-bold text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-2.5 py-1.5">
                      확인 필요한 셀(단위·반올림·형식 오류)이 포함되어 있습니다. 반영 후 해당 셀에서 확인을 완료해 주세요.
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    data-testid="rentroll-paste-confirm-cancel"
                    onClick={() => setPendingPasteConfirm(null)}
                    className="min-h-[44px] px-4 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    data-testid="rentroll-paste-confirm-append"
                    onClick={() =>
                      applyMultiColPaste(
                        activePendingPasteConfirm,
                        "append",
                        activePendingPasteConfirm.hasUnitConfirmNeeded,
                      )
                    }
                    className="min-h-[44px] px-3.5 py-1.5 rounded-lg border border-[#1D4ED8] bg-white text-sm font-extrabold text-[#1D4ED8] hover:bg-blue-50 cursor-pointer"
                  >
                    기존 행 뒤에 추가
                  </button>
                  <button
                    type="button"
                    data-testid="rentroll-paste-confirm-replace"
                    onClick={() =>
                      applyMultiColPaste(
                        activePendingPasteConfirm,
                        "replace",
                        activePendingPasteConfirm.hasUnitConfirmNeeded,
                      )
                    }
                    className="min-h-[44px] px-4 py-1.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-extrabold cursor-pointer"
                  >
                    기존 표 교체
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        {deleteGuardNotice && (
          <div
            role="alert"
            data-testid="rentroll-delete-guard-notice"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500 bg-amber-50 px-3.5 py-2.5 text-sm font-bold text-amber-950"
          >
            <span>{deleteGuardNotice.message}</span>
            <button
              type="button"
              data-testid="rentroll-delete-reselect-btn"
              onClick={() => {
                setDeleteGuardNotice(null);
                if (isMobile) {
                  setMobileFocusRequest({
                    nonce: ++focusNonceRef.current,
                    rowId: rowsRef.current[0]?.id ?? null,
                    rowIndex: 0,
                    target: "card",
                  });
                } else {
                  focusGridCell(0, "floor");
                }
              }}
              className="min-h-[44px] rounded-lg border border-amber-600 bg-white px-3.5 py-1.5 text-sm font-extrabold text-amber-950 hover:bg-amber-100 cursor-pointer shrink-0"
            >
              {deleteGuardNotice.actionLabel}
            </button>
          </div>
        )}
        {activePendingDeleteConfirm && (
          <div
            role="alertdialog"
            aria-label="호실 삭제 확인"
            data-testid="rentroll-delete-confirm-dialog"
            className="rounded-xl border-2 border-[#DC2626] bg-[#FEF2F2] p-3.5 text-sm text-[#7F1D1D] space-y-2.5"
          >
            <div className="space-y-1">
              <p className="font-extrabold text-[#7F1D1D]">
                {activePendingDeleteConfirm.reason === "merged_anchor"
                  ? `통합계약 기준 호실(${activePendingDeleteConfirm.targetLabel})을 삭제할까요?`
                  : `마지막 남은 호실(${activePendingDeleteConfirm.targetLabel})을 삭제할까요?`}
              </p>
              <p
                data-testid="rentroll-delete-affected-rooms"
                className="font-bold text-[#991B1B]"
              >
                {activePendingDeleteConfirm.reason === "merged_anchor"
                  ? `영향받는 통합계약 호실: ${activePendingDeleteConfirm.affectedLabels.join(", ")}`
                  : `영향받는 호실: ${activePendingDeleteConfirm.targetLabel} (삭제 후 되돌리기 가능)`}
              </p>
              {activePendingDeleteConfirm.reason === "merged_anchor" && (
                <p className="text-sm text-[#7F1D1D]">
                  삭제 시 연결된 통합계약 보조 호실은 미확인 상태로 전환되어 고아 계약이 남지 않으며, 되돌리기로 함께 복구할 수 있습니다.
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                data-testid="rentroll-delete-confirm-cancel"
                onClick={() => setPendingDeleteConfirm(null)}
                className="min-h-[44px] px-4 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-sm font-bold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                data-testid="rentroll-delete-confirm-submit"
                onClick={handleConfirmPendingDelete}
                className="min-h-[44px] px-4 py-1.5 rounded-lg bg-[#991B1B] hover:bg-[#7F1D1D] text-white text-sm font-extrabold cursor-pointer"
              >
                삭제
              </button>
            </div>
          </div>
        )}

        {latestBannerDeleteEntry && (
          <div
            role="status"
            aria-live="polite"
            data-testid="rentroll-undo-delete-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400 bg-amber-50 px-3.5 py-2 text-sm font-bold text-amber-950"
          >
            <span>{withKoreanObjectParticle(latestBannerDeleteEntry.label)} 삭제했어요</span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="rentroll-undo-delete-btn"
                onClick={() => restoreDeleteEntry(latestBannerDeleteEntry.eventId)}
                className="min-h-[44px] rounded-lg border border-amber-600 bg-white px-3.5 py-1.5 text-sm font-extrabold text-amber-950 hover:bg-amber-100 cursor-pointer"
              >
                되돌리기
              </button>
              <button
                type="button"
                data-testid="rentroll-undo-banner-dismiss-btn"
                onClick={() => dismissDeleteBanner(latestBannerDeleteEntry.eventId)}
                className="min-h-[44px] rounded-lg px-2.5 py-1.5 text-sm font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
              >
                접기
              </button>
            </div>
          </div>
        )}

        {latestUnconsumedEntry?.kind === "table_snapshot" && (
          <div
            role="status"
            aria-live="polite"
            data-testid="rentroll-general-undo-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400 bg-amber-50 px-3.5 py-2 text-sm font-bold text-amber-950"
          >
            <span>{latestUnconsumedEntry.label || "방금 표를 변경했어요"}</span>
            <button
              type="button"
              data-testid="rentroll-general-undo-btn"
              onClick={() => {
                handleUndoHistory();
              }}
              className="min-h-[44px] rounded-lg border border-amber-600 bg-white px-3.5 py-1.5 text-sm font-extrabold text-amber-950 hover:bg-amber-100 cursor-pointer"
            >
              되돌리기
            </button>
          </div>
        )}

        {scopedDeleteEntries.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-end">
              <button
                type="button"
                data-testid="rentroll-recent-deletes-toggle"
                aria-expanded={isRecentDeletesOpen}
                onClick={() => setIsRecentDeletesOpen((prev) => !prev)}
                className="min-h-[44px] px-3 py-1 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-sm font-bold text-[#334155] cursor-pointer"
              >
                최근 삭제 복구 ({scopedDeleteEntries.length}건) {isRecentDeletesOpen ? "▴" : "▾"}
              </button>
            </div>
            {isRecentDeletesOpen && (
              <div
                data-testid="rentroll-recent-deletes-panel"
                className="rounded-xl border border-[#CBD5E1] bg-white p-3 space-y-2 text-sm"
              >
                {[...scopedDeleteEntries].reverse().map((entry) => (
                  <div
                    key={entry.eventId}
                    className="flex flex-wrap items-center justify-between gap-2 border-b last:border-b-0 border-[#E2E8F0] pb-1.5 last:pb-0"
                  >
                    <span className="font-bold text-[#0F172A]">
                      {entry.label} 삭제됨
                    </span>
                    <button
                      type="button"
                      data-testid={`rentroll-recent-restore-btn-${entry.eventId}`}
                      onClick={() => restoreDeleteEntry(entry.eventId)}
                      className="min-h-[44px] px-3 py-1 rounded-lg border border-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-sm font-extrabold text-[#1D4ED8] cursor-pointer"
                    >
                      되돌리기
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    ) : null;

  if (isMobile) {
    return (
      <div
        ref={containerRef}
        onPaste={handlePaste}
        data-testid="rent-roll-mobile-container"
      >
        {pasteNotice && (
          <div className="p-3 mb-3 bg-[#FEF3C7] text-[#92400E] text-sm font-semibold rounded-xl border border-[#FDE68A]">
            {pasteNotice}
          </div>
        )}
        <MobileRentRollCards
          rows={rows}
          onChange={onChange}
          onAddFloor={handleAddRow}
          onRequestDeleteRow={handleRequestDeleteRow}
          activeRowId={effectiveActiveRowId}
          onActiveRowChange={notifyActiveRowChange}
          focusRequest={mobileFocusRequest}
          undoBannerSlot={sharedDeleteControlsNode}
          areaDisplayUnit={effectiveAreaUnit}
          analysisMode={effectiveAnalysisMode}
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
      {desktopJumpBanner && (
        <div
          role="status"
          data-testid="desktop-rr-jump-guide-banner"
          className="p-3 bg-amber-50 text-amber-950 text-sm font-extrabold rounded-xl border border-amber-400 flex items-center justify-between gap-2"
        >
          <span>👇 {desktopJumpBanner.text}</span>
          <button
            type="button"
            onClick={() => setDesktopJumpBanner(null)}
            className="min-h-[44px] px-2.5 text-amber-900 font-bold text-sm underline cursor-pointer shrink-0"
          >
            닫기
          </button>
        </div>
      )}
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
          {isExpectedMode && (
            <span
              data-testid="rent-roll-expected-badge"
              className="rounded-md border border-amber-400 bg-amber-50 px-2 py-0.5 text-sm font-extrabold text-amber-950"
            >
              예상 임대료 분석 중
            </span>
          )}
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
              className={`min-h-[44px] px-3 py-1 rounded text-sm font-bold cursor-pointer transition ${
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
              className={`min-h-[44px] px-3 py-1 rounded text-sm font-bold cursor-pointer transition ${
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
          {compactIntakeToolbar && (
            <button
              type="button"
              data-testid="rent-roll-intake-tools-toggle"
              aria-expanded={isIntakeToolbarOpen}
              onClick={() => setIsIntakeToolbarOpen((prev) => !prev)}
              className={`min-h-[44px] px-3 py-1.5 rounded-[8px] border text-sm font-bold cursor-pointer transition whitespace-nowrap ${
                isIntakeToolbarOpen
                  ? "bg-[#1E293B] text-white border-[#1E293B]"
                  : "bg-white hover:bg-[#F1F5F9] text-[#334155] border-[#64748B]"
              }`}
            >
              {isIntakeToolbarOpen ? "붙여넣기 · 글 정리 접기 ▴" : "붙여넣기 · 글 정리 ▾"}
            </button>
          )}
          <div
            data-testid="rent-roll-intake-tools-panel"
            className={
              !compactIntakeToolbar || isIntakeToolbarOpen
                ? "flex flex-wrap items-center gap-1.5"
                : "hidden"
            }
          >
            <button
              type="button"
              data-testid="rent-roll-ai-parse-btn"
              aria-expanded={isAiDrawerOpen}
              onClick={() => setIsAiDrawerOpen((p) => !p)}
              className={`min-h-[44px] px-3 py-1.5 rounded-[8px] border text-sm font-bold cursor-pointer transition whitespace-nowrap ${
                isAiDrawerOpen
                  ? "bg-[#1E293B] text-white border-[#1E293B]"
                  : "bg-white hover:bg-[#F1F5F9] text-[#1D1D1F] border-[#64748B]"
              }`}
            >
              AI 글 정리
            </button>
            <button
              type="button"
              data-testid="rent-roll-paste-btn"
              onClick={handleClickPasteFromClipboard}
              className="min-h-[44px] px-3 py-1.5 rounded-[8px] bg-white hover:bg-[#F1F5F9] border border-[#64748B] text-[#1D1D1F] text-sm font-bold cursor-pointer transition whitespace-nowrap"
            >
              📋 표 붙여넣기
            </button>
            <button
              type="button"
              data-testid="rent-roll-exclusive-toggle"
              aria-pressed={showExclusiveCol}
              onClick={() => setShowExclusiveArea((prev) => !prev)}
              className={`min-h-[44px] px-3 py-1.5 rounded-[8px] border text-sm font-bold cursor-pointer shrink-0 transition whitespace-nowrap ${
                showExclusiveCol
                  ? "bg-[#1E293B] text-white border-[#1E293B]"
                  : "bg-white hover:bg-[#F1F5F9] border-[#64748B] text-[#334155]"
              }`}
            >
              {effectiveAreaUnit === "pyeong" ? "전용면적(평)" : "전용면적(㎡)"}
            </button>
          </div>
          {scopedUnconsumedEntries.length > 0 && (
            <button
              type="button"
              data-testid="rent-roll-undo-btn"
              onClick={() => {
                handleUndoHistory();
              }}
              className="min-h-[44px] px-3 py-1.5 rounded-[8px] bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-sm font-bold cursor-pointer transition whitespace-nowrap"
            >
              ↩ 되돌리기
            </button>
          )}
          <button
            type="button"
            data-testid="rent-roll-columns-toggle"
            aria-pressed={!showAllColumns}
            onClick={() => setShowAllColumns((prev) => !prev)}
            className="min-h-[44px] px-3 py-1.5 rounded-[8px] bg-white hover:bg-[#F1F5F9] border border-[#64748B] text-[#334155] text-sm font-bold cursor-pointer shrink-0 transition whitespace-nowrap"
          >
            {showAllColumns ? "간편 6열 보기" : "전체 열 보기"}
          </button>
          <button
            ref={addFloorBtnRef}
            type="button"
            data-testid="rent-roll-add-floor-btn"
            onClick={handleAddRow}
            className="min-h-[44px] px-3 py-1.5 rounded-[8px] bg-white hover:bg-[#F1F5F9] border border-[#64748B] text-[#1D4ED8] text-sm font-bold cursor-pointer shrink-0 transition"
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
            className="w-full rounded-[8px] border border-[#64748B] bg-white px-3 py-2 text-sm font-semibold text-[#1D1D1F] outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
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

      {/* Shared non-obscured delete confirmation, undo bar & recent-delete disclosure */}
      {sharedDeleteControlsNode}

      {/* Spreadsheet Table (Single Header Row, Compact Excel Ergonomics) */}
      <div
        ref={gridRef}
        role="grid"
        aria-label="층별 임대차 현황 입력표"
        className="relative z-10 isolate overflow-visible rounded-lg border border-[#CBD5E1] bg-white"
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
                const isJeonse = effectiveStatus === "jeonse";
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
                    onFocusCapture={(e) => {
                      if (
                        e.target instanceof HTMLElement &&
                        e.target.closest("[data-rr-row-menu]")
                      ) {
                        return;
                      }
                      setActiveCell((prev) =>
                        prev?.rowIdx === idx ? prev : { rowIdx: idx, colKey: "floor" }
                      );
                      if (row.id) notifyActiveRowChange(row.id);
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
                        {row.isProvisionalDuplicate && (
                          <button
                            type="button"
                            data-testid={`rentroll-confirm-duplicate-${idx}`}
                            onClick={() =>
                              handleUpdateRow(idx, { isProvisionalDuplicate: undefined })
                            }
                            className="mt-1 w-full rounded bg-amber-100 hover:bg-amber-200 border border-amber-400 px-1 py-0.5 text-sm font-extrabold text-amber-950 cursor-pointer leading-tight"
                          >
                            새 호실 번호 확인 후 합계에 반영
                          </button>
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
                      {!showAllColumns && row.isProvisionalDuplicate && (
                        <button
                          type="button"
                          data-testid={`rentroll-confirm-duplicate-${idx}`}
                          onClick={() =>
                            handleUpdateRow(idx, { isProvisionalDuplicate: undefined })
                          }
                          className="mt-1 w-full rounded bg-amber-100 hover:bg-amber-200 border border-amber-400 px-1 py-0.5 text-sm font-extrabold text-amber-950 cursor-pointer leading-tight"
                        >
                          새 호실 번호 확인 후 합계에 반영
                        </button>
                      )}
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
                      {(() => {
                        const depCanonState = resolveCanonicalRentRollAmountState(row, "deposit");
                        const depDisabled = depCanonState === "inactive";
                        const depDisplay =
                          depCanonState === "value" || depCanonState === "explicitZero"
                            ? String(getRentRollRowDepositManwon(row))
                            : depCanonState === "invalid"
                            ? row.depositRawInput ?? ""
                            : "";
                        return (
                          <div>
                            <input
                              type="text"
                              inputMode="decimal"
                              aria-label={`${idx + 1}행 보증금`}
                              aria-invalid={depCanonState === "invalid" ? "true" : undefined}
                              data-rr-cell={`${idx}:depositManwon`}
                              data-rr-row={idx}
                              data-rr-col="depositManwon"
                              data-rr-input-state={
                                depCanonState === "value" || depCanonState === "explicitZero"
                                  ? "entered"
                                  : depCanonState === "inactive"
                                  ? "missing"
                                  : depCanonState
                              }
                              data-rr-canonical-state={depCanonState}
                              disabled={depDisabled}
                              value={
                                depDisabled
                                  ? ""
                                  : cellDraft?.key === `${rowKey}:depositManwon`
                                  ? cellDraft.value
                                  : depDisplay
                              }
                              placeholder={
                                isJeonse
                                  ? "전세 (0)"
                                  : isMergedContract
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
                                  value: depDisplay,
                                });
                              }}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setCellDraft({ key: `${rowKey}:depositManwon`, value: raw });
                                applyDesktopAmountCellInput(idx, "deposit", raw);
                              }}
                              onBlur={(e) => {
                                setCellDraft(null);
                                applyDesktopAmountCellInput(idx, "deposit", e.target.value);
                              }}
                              onKeyDown={(e) => handleKeyDown(e, idx, "depositManwon")}
                              className={`w-full min-h-[44px] h-11 rounded-md border px-1.5 text-right font-extrabold text-sm tabular-nums outline-none ${
                                depDisabled
                                  ? "border-transparent bg-transparent text-[#94A3B8] cursor-not-allowed"
                                  : depCanonState === "invalid"
                                  ? "border-red-500 bg-red-50/50 text-red-900 focus:border-red-600"
                                  : "border-transparent hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white bg-transparent text-[#0F172A]"
                              }`}
                            />
                            {!depDisabled &&
                              depCanonState === "invalid" &&
                              renderDesktopInvalidResolution(
                                idx,
                                "deposit",
                                row.depositRawInput,
                                row.depositParseError,
                              )}
                          </div>
                        );
                      })()}
                    </td>

                    {/* Monthly Rent (만) */}
                    <td className="p-1 min-w-[88px] border-r border-[#E2E8F0]">
                      {(() => {
                        const rentCanonState = resolveCanonicalRentRollAmountState(row, "monthlyRent");
                        const rentDisabled = rentCanonState === "inactive";
                        const rentDisplay =
                          rentCanonState === "value" || rentCanonState === "explicitZero"
                            ? String(getRentRollRowMonthlyRentManwon(row))
                            : rentCanonState === "invalid"
                            ? row.monthlyRentRawInput ?? ""
                            : "";
                        return (
                          <div>
                            <input
                              type="text"
                              inputMode="decimal"
                              aria-label={`${idx + 1}행 월세`}
                              aria-invalid={rentCanonState === "invalid" ? "true" : undefined}
                              data-rr-cell={`${idx}:monthlyRentManwon`}
                              data-rr-row={idx}
                              data-rr-col="monthlyRentManwon"
                              data-rr-input-state={
                                rentCanonState === "value" || rentCanonState === "explicitZero"
                                  ? "entered"
                                  : rentCanonState === "inactive"
                                  ? "missing"
                                  : rentCanonState
                              }
                              data-rr-canonical-state={rentCanonState}
                              disabled={rentDisabled}
                              value={
                                rentDisabled
                                  ? ""
                                  : cellDraft?.key === `${rowKey}:monthlyRentManwon`
                                  ? cellDraft.value
                                  : rentDisplay
                              }
                              placeholder={
                                isJeonse
                                  ? "전세 (0)"
                                  : isMergedContract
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
                                setActiveCell({ rowIdx: idx, colKey: "monthlyRentManwon" });
                                setCellDraft({
                                  key: `${rowKey}:monthlyRentManwon`,
                                  value: rentDisplay,
                                });
                              }}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setCellDraft({ key: `${rowKey}:monthlyRentManwon`, value: raw });
                                applyDesktopAmountCellInput(idx, "monthlyRent", raw);
                              }}
                              onBlur={(e) => {
                                setCellDraft(null);
                                applyDesktopAmountCellInput(idx, "monthlyRent", e.target.value);
                              }}
                              onKeyDown={(e) => handleKeyDown(e, idx, "monthlyRentManwon")}
                              className={`w-full min-h-[44px] h-11 rounded-md border px-1.5 text-right font-extrabold text-sm tabular-nums outline-none ${
                                rentDisabled
                                  ? "border-transparent bg-transparent text-[#94A3B8]"
                                  : rentCanonState === "invalid"
                                  ? "border-red-500 bg-red-50/50 text-red-900 focus:border-red-600"
                                  : "border-transparent hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white bg-transparent text-[#1D4ED8]"
                              }`}
                            />
                            {!rentDisabled &&
                              rentCanonState === "invalid" &&
                              renderDesktopInvalidResolution(
                                idx,
                                "monthlyRent",
                                row.monthlyRentRawInput,
                                row.monthlyRentParseError,
                              )}
                          </div>
                        );
                      })()}
                    </td>

                    {/* Maintenance Fee (만) */}
                    {showAllColumns && (
                      <td className="p-1 min-w-[82px] border-r border-[#E2E8F0]">
                        {(() => {
                          const maintCanonState = resolveCanonicalRentRollAmountState(row, "maintenance");
                          const maintDisabled = maintCanonState === "inactive";
                          const maintDisplay =
                            maintCanonState === "invalid"
                              ? row.maintenanceRawInput ?? ""
                              : maintCanonState === "value" || maintCanonState === "explicitZero"
                              ? String(getRentRollRowMaintenanceManwon(row))
                              : "";
                          return (
                            <div>
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`${idx + 1}행 관리비`}
                                aria-invalid={maintCanonState === "invalid" ? "true" : undefined}
                                data-rr-cell={`${idx}:maintenanceManwon`}
                                data-rr-row={idx}
                                data-rr-col="maintenanceManwon"
                                data-rr-canonical-state={maintCanonState}
                                disabled={maintDisabled}
                                value={
                                  maintDisabled
                                    ? ""
                                    : cellDraft?.key === `${rowKey}:maintenanceManwon`
                                    ? cellDraft.value
                                    : maintDisplay
                                }
                                placeholder={isVacant ? "-" : isUnconfirmed ? "미확인" : "미입력"}
                                onFocus={() => {
                                  setActiveCell({ rowIdx: idx, colKey: "maintenanceManwon" });
                                  setCellDraft({
                                    key: `${rowKey}:maintenanceManwon`,
                                    value: maintDisplay,
                                  });
                                }}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  setCellDraft({ key: `${rowKey}:maintenanceManwon`, value: raw });
                                  applyDesktopAmountCellInput(idx, "maintenance", raw);
                                }}
                                onBlur={(e) => {
                                  setCellDraft(null);
                                  applyDesktopAmountCellInput(idx, "maintenance", e.target.value);
                                }}
                                onKeyDown={(e) => handleKeyDown(e, idx, "maintenanceManwon")}
                                className={`w-full h-9 rounded-md border px-1 text-right font-semibold text-sm tabular-nums outline-none ${
                                  maintDisabled
                                    ? "border-transparent bg-transparent text-[#94A3B8]"
                                    : maintCanonState === "invalid"
                                    ? "border-red-500 bg-red-50/50 text-red-900 focus:border-red-600"
                                    : "border-transparent hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white bg-transparent text-[#334155]"
                                }`}
                              />
                              {!maintDisabled &&
                                maintCanonState === "invalid" &&
                                renderDesktopInvalidResolution(
                                  idx,
                                  "maintenance",
                                  row.maintenanceRawInput,
                                  row.maintenanceParseError,
                                )}
                            </div>
                          );
                        })()}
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
                            : isJeonse
                            ? "border-sky-300 bg-sky-50 text-sky-950"
                            : isUnconfirmed
                            ? "border-orange-300 bg-orange-50 text-[#9A3412]"
                            : isOwner || isFree || isMergedContract
                            ? "border-[#64748B] bg-slate-100 text-[#334155]"
                            : "border-[#64748B] bg-white text-[#1E293B]"
                        }`}
                      >
                        <option value="occupied">임대 중</option>
                        <option value="jeonse">전세 (월세 없음)</option>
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
                        open={contextMenuRowIdx === idx}
                        data-rr-row-menu="true"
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
                        <div
                          className={`absolute right-0 ${
                            idx === rows.length - 1 && rows.length > 1
                              ? "bottom-full mb-1"
                              : "top-full mt-1"
                          } z-40 flex flex-col gap-1 rounded-lg border border-[#CBD5E1] bg-white p-1.5 shadow-md min-w-[168px]`}
                        >
                          <button
                            type="button"
                            data-testid={`rentroll-insert-above-${idx}`}
                            onClick={() => {
                              setContextMenuRowIdx(null);
                              insertRowAt(idx);
                            }}
                            className="min-h-[44px] px-2.5 py-1 rounded-md text-left text-sm font-bold text-[#1D1D1F] hover:bg-slate-100 cursor-pointer whitespace-nowrap"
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
                            className="min-h-[44px] px-2.5 py-1 rounded-md text-left text-sm font-extrabold text-[#1D4ED8] hover:bg-blue-50 cursor-pointer whitespace-nowrap"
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
                            className="min-h-[44px] px-2.5 py-1 rounded-md text-left text-sm font-bold text-[#334155] hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                          >
                            ⧉ 행 복제
                          </button>
                          <button
                            type="button"
                            data-testid={`rentroll-delete-row-${idx}`}
                            onClick={() => {
                              setContextMenuRowIdx(null);
                              handleDeleteRow(idx);
                            }}
                            className="min-h-[44px] px-2.5 py-1 rounded-md text-left text-sm font-bold cursor-pointer whitespace-nowrap text-[#991B1B] hover:bg-[#FEE2E2]"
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
            (resolveCanonicalRentRollAmountState(activeRow, "deposit") !== "missing" ||
              resolveCanonicalRentRollAmountState(activeRow, "monthlyRent") !== "missing" ||
              (activeRow.areaSqm ?? 0) > 0 ||
              (activeRow.exclusiveAreaSqm ?? 0) > 0) && (() => {
              const activeDepReadout = formatCanonicalRentRollAmountReadout(activeRow, "deposit");
              const activeRentReadout = formatCanonicalRentRollAmountReadout(activeRow, "monthlyRent");
              const activeMaintReadout = formatCanonicalRentRollAmountReadout(activeRow, "maintenance");
              return (
                <div
                  data-testid="rent-roll-active-row-readout"
                  className="text-sm font-bold text-[#1D4ED8] bg-blue-50/80 border border-blue-200/80 rounded-lg px-2.5 py-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums"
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
                    보증금 {activeDepReadout.text.replace(/^=\s*/, "")}
                  </span>
                  <span>
                    월세 {activeRentReadout.text.replace(/^=\s*/, "")}
                  </span>
                  {activeMaintReadout.state !== "missing" && activeMaintReadout.state !== "inactive" && (
                    <span>
                      관리비 {activeMaintReadout.text.replace(/^=\s*/, "")}
                    </span>
                  )}
                </div>
              );
            })()}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
              <span className="text-sm sm:text-base font-extrabold text-[#0F172A]">
                합계 ({rows.length}개 호실)
              </span>
              <span
                data-testid="rent-roll-basic-counts"
                className="text-sm font-bold text-[#334155] tabular-nums"
              >
                · 기본 정보 {totals.basicFilledCount}/{totals.totalUnitCount}
              </span>
              <div
                data-testid="rent-roll-contract-counts"
                className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold text-[#334155] tabular-nums"
              >
                <span aria-hidden="true" className="text-[#94A3B8]">
                  ·
                </span>
                <span data-testid="rent-roll-status-units">
                  {totals.unconfirmedUnitCount > 0
                    ? `상태 확인 ${totals.confirmedUnitCount}/${totals.totalUnitCount}호실 (미확인 ${totals.unconfirmedUnitCount}호실)`
                    : `상태 확인 ${totals.confirmedUnitCount}/${totals.totalUnitCount}호실`}
                </span>
                <span aria-hidden="true" className="text-[#94A3B8]">
                  ·
                </span>
                <span data-testid="rent-roll-aggregated-contracts">
                  계산에 포함된 계약 {totals.confirmedCount}건
                </span>
                {totals.unenteredCount > 0 ? (
                  <>
                    <span aria-hidden="true" className="text-[#94A3B8]">
                      ·
                    </span>
                    <button
                      type="button"
                      data-testid="rent-roll-unentered-jump-btn"
                      onClick={handleJumpToFirstUnenteredDesktop}
                      className="min-h-[44px] px-2.5 py-1 rounded-lg border border-amber-400 bg-amber-50 text-sm font-extrabold text-amber-950 hover:bg-amber-100 underline decoration-amber-600 underline-offset-2 cursor-pointer inline-flex items-center gap-1"
                    >
                      <span>보증금·월세 모두 미입력 {totals.unenteredCount}호실</span>
                      <span aria-hidden="true">→</span>
                    </button>
                  </>
                ) : totals.missingDepositCount > 0 || totals.missingRentCount > 0 ? (
                  <>
                    <span aria-hidden="true" className="text-[#94A3B8]">
                      ·
                    </span>
                    <button
                      type="button"
                      data-testid="rent-roll-missing-field-jump-btn"
                      onClick={handleJumpToFirstMissingFieldDesktop}
                      className="min-h-[44px] px-2.5 py-1 rounded-lg border border-amber-400 bg-amber-50 text-sm font-extrabold text-amber-950 hover:bg-amber-100 underline decoration-amber-600 underline-offset-2 cursor-pointer inline-flex items-center gap-1"
                    >
                      <span>
                        {(() => {
                          const targetRow = totals.firstMissingFieldTarget
                            ? rows[totals.firstMissingFieldTarget.rowIndex]
                            : undefined;
                          const targetUnitLabel =
                            targetRow?.unit?.trim() || targetRow?.floor?.trim() || "호실";
                          return totals.firstMissingFieldTarget?.field === "monthlyRentManwon"
                            ? `${targetUnitLabel} 월세 입력하기`
                            : `${targetUnitLabel} 보증금 입력하기`;
                        })()}
                      </span>
                      <span aria-hidden="true">→</span>
                    </button>
                    {(() => {
                      const target = totals.firstMissingFieldTarget;
                      if (!target || target.field !== "monthlyRentManwon") return null;
                      const targetRow = rows[target.rowIndex];
                      if (!targetRow || (targetRow.depositManwon ?? 0) <= 0) return null;
                      return (
                        <>
                          <button
                            type="button"
                            data-testid="rent-roll-quick-jeonse-btn"
                            onClick={() => handleStatusChange(target.rowIndex, "jeonse")}
                            className="min-h-[44px] px-2.5 py-1 rounded-lg border border-sky-400 bg-sky-50 text-sm font-extrabold text-sky-950 hover:bg-sky-100 cursor-pointer inline-flex items-center"
                          >
                            전세로 확정
                          </button>
                          <button
                            type="button"
                            data-testid="rent-roll-quick-unconfirmed-btn"
                            onClick={() => handleStatusChange(target.rowIndex, "unconfirmed")}
                            className="min-h-[44px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-sm font-bold text-slate-700 hover:bg-slate-100 cursor-pointer inline-flex items-center"
                          >
                            미확인으로 전환
                          </button>
                        </>
                      );
                    })()}
                  </>
                ) : null}
                <button
                  type="button"
                  data-testid="rent-roll-count-help-btn"
                  aria-expanded={isCountHelpOpen}
                  aria-controls="rent-roll-count-help-panel"
                  onClick={() => setIsCountHelpOpen((prev) => !prev)}
                  className="min-h-[44px] px-2.5 py-1 rounded-lg border border-[#CBD5E1] bg-white text-sm font-bold text-[#1D4ED8] hover:bg-[#EFF6FF] cursor-pointer"
                >
                  계산 기준
                </button>
              </div>
              {totals.grossYieldPct !== null ? (
                <span
                  data-testid="rent-roll-gross-yield-readout"
                  title="실투자 수익률 = 연간 임대수입 ÷ (매매가 − 보증금)"
                  className="text-sm font-bold text-[#065F46] tabular-nums"
                >
                  · 실투자 수익률 {totals.grossYieldPct.toFixed(2)}%
                </span>
              ) : totals.yieldBlockReason ? (
                <span
                  data-testid="rent-roll-yield-pending"
                  className="text-sm font-bold text-[#92400E]"
                >
                  · {totals.yieldBlockReason}
                </span>
              ) : null}
              {askingPriceManwon && askingPriceManwon > 0 && totals.annualRent > 0 ? (
                <span
                  title="총수익률 = 연간 임대수입 ÷ 매매가"
                  className="text-sm font-bold text-[#1E40AF] tabular-nums"
                >
                  · 총수익률 {((totals.annualRent / askingPriceManwon) * 100).toFixed(2)}%
                </span>
              ) : null}
            </div>
            <span className="text-sm sm:text-sm font-extrabold text-[#334155] tabular-nums">
              {totals.totalAreaSqm > 0 && (
                <span data-testid="rent-roll-total-area" className="mr-3 text-[#475569]">
                  총 임대면적 {(totals.totalAreaSqm / PYEONG_TO_SQM_V15).toFixed(1)}평 ({totals.totalAreaSqm.toFixed(1)}㎡) ·
                </span>
              )}
              연간 총 임대수익{" "}
              {totals.activeLeaseContractCount > 0 && totals.confirmedRentContractCount === 0
                ? "계산 대기 (월세 미입력)"
                : totals.hasAnyMissingRent
                ? `확인분 ${
                    formatKoreanCurrencyReadout(totals.annualRent).replace(/^=\s*/, "") ||
                    `${totals.annualRent.toLocaleString()}만 원`
                  } (${totals.activeLeaseContractCount}건 중 ${totals.confirmedRentContractCount}건 확인)`
                : formatKoreanCurrencyReadout(totals.annualRent).replace(/^=\s*/, "") ||
                  `${totals.annualRent.toLocaleString()}만 원`}
            </span>
          </div>

          {isCountHelpOpen && (
            <div
              id="rent-roll-count-help-panel"
              role="region"
              aria-label="임대차 집계 기준 안내"
              data-testid="rent-roll-count-help-panel"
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1.5 border-t border-[#E2E8F0]">
            <div className="flex items-baseline justify-between sm:block">
              <div className="text-sm font-semibold text-[#64748B]">
                {totals.hasAnyMissingDeposit && totals.confirmedDepositContractCount > 0
                  ? `보증금 · ${totals.activeLeaseContractCount}건 중 ${totals.confirmedDepositContractCount}건 확인`
                  : "총 보증금"}
              </div>
              <div
                data-testid="rent-roll-total-deposit"
                data-deposit-manwon={totals.totalDeposit}
                className="text-sm sm:text-base font-extrabold text-[#1D4ED8] tabular-nums"
              >
                {totals.confirmedUnitCount === 0 && totals.unconfirmedUnitCount > 0
                  ? "미확인"
                  : totals.activeLeaseContractCount > 0 && totals.confirmedDepositContractCount === 0
                    ? "보증금 미입력 · 계산 대기"
                    : totals.hasAnyMissingDeposit
                      ? `보증금 ${
                          formatKoreanCurrencyReadout(totals.totalDeposit).replace(/^=\s*/, "") ||
                          "0원"
                        } · ${totals.activeLeaseContractCount}건 중 ${totals.confirmedDepositContractCount}건 확인`
                      : formatKoreanCurrencyReadout(totals.totalDeposit).replace(/^=\s*/, "") ||
                        `${totals.totalDeposit.toLocaleString()}만 원`}
              </div>
            </div>
            <div className="flex items-baseline justify-between sm:block">
              <div className="text-sm font-semibold text-[#64748B]">
                {totals.hasAnyMissingRent && totals.confirmedRentContractCount > 0
                  ? `월세 · ${totals.activeLeaseContractCount}건 중 ${totals.confirmedRentContractCount}건 확인`
                  : "입력한 월세 합계"}
              </div>
              <div
                data-testid="rent-roll-total-monthly-rent"
                data-monthly-rent-manwon={totals.totalRent}
                className="text-sm sm:text-base font-extrabold text-[#1D4ED8] tabular-nums"
              >
                {totals.confirmedUnitCount === 0 && totals.unconfirmedUnitCount > 0
                  ? "미확인"
                  : totals.activeLeaseContractCount > 0 && totals.confirmedRentContractCount === 0
                    ? "월세 미입력 · 수익률 계산 대기"
                    : totals.hasAnyMissingRent
                      ? `월세 ${
                          formatKoreanCurrencyReadout(totals.totalRent).replace(/^=\s*/, "") ||
                          "0원"
                        } · ${totals.activeLeaseContractCount}건 중 ${totals.confirmedRentContractCount}건 확인`
                      : formatKoreanCurrencyReadout(totals.totalRent).replace(/^=\s*/, "") ||
                        `${totals.totalRent.toLocaleString()}만 원`}
              </div>
            </div>
            <div className="flex items-baseline justify-between sm:block">
              <div className="text-sm font-semibold text-[#64748B]">
                {totals.totalMaintenance === 0 &&
                typeof estimatedMonthlyMgmtFeeManwon === "number" &&
                estimatedMonthlyMgmtFeeManwon > 0
                  ? "월 추정 관리비"
                  : "월 관리비 합계"}
              </div>
              <div className="text-sm sm:text-base font-extrabold text-[#334155] tabular-nums">
                {totals.totalMaintenance === 0 &&
                typeof estimatedMonthlyMgmtFeeManwon === "number" &&
                estimatedMonthlyMgmtFeeManwon > 0
                  ? `약 ${Math.round(estimatedMonthlyMgmtFeeManwon).toLocaleString("ko-KR")}만 원`
                  : totals.confirmedUnitCount === 0 && totals.unconfirmedUnitCount > 0
                    ? "미확인"
                    : formatKoreanCurrencyReadout(totals.totalMaintenance).replace(/^=\s*/, "") ||
                      `${totals.totalMaintenance.toLocaleString()}만 원`}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
