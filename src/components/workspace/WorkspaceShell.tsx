"use client";

import React, { useState, useEffect, useLayoutEffect, useCallback, useRef, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, Menu, RefreshCw, X } from "lucide-react";
import { useSeniorHelp } from "@/components/help/SeniorHelpContext";
import { WorkspaceBottomNav, DEFAULT_WORKSPACE_TABS } from "./WorkspaceBottomNav";
import { SAVE_STATE_LABELS, formatRelativeKo, type HonestSaveState } from "@/lib/ux/lexicon";
import {
  WORKSPACE_IDENTITY,
  WORKSPACE_IDENTITY_ORDER,
  type WorkspaceServiceId,
} from "@/lib/ux/workspace-identity";
import { useMobileKeyboardSafeZone } from "@/lib/ux/use-mobile-keyboard-safe-zone";
import {
  FontScaleToggle,
  FONT_SCALE_STORAGE_KEY,
  LEGACY_FONT_SCALE_STORAGE_KEY,
  isValidFontScale,
  getFontScaleSnapshot,
  getFontScaleServerSnapshot,
  subscribeFontScale,
  applyAndPersistFontScale,
  type UiFontScale,
} from "./FontScaleToggle";
import { QaFeedbackPinWidget } from "./QaFeedbackPinWidget";
import { WorkspaceHelpButton, type HelpWorkspaceKey } from "./WorkspaceHelpButton";
import { UndoToastProvider, useUndoToast } from "./UndoConfirmToast";

const FONT_SCALE_ORDER: readonly UiFontScale[] = [
  "compact",
  "normal",
  "large",
  "xlarge",
];

const FONT_SCALE_LABELS: Record<UiFontScale, string> = {
  compact: "작게",
  normal: "표준",
  large: "크게",
  xlarge: "아주 크게",
};

const FONT_SCALE_SHORT_LABELS: Record<UiFontScale, string> = {
  compact: "작게",
  normal: "표준",
  large: "크게",
  xlarge: "아주 크게",
};

function EnsureUndoToastProvider({ children }: { children: React.ReactNode }) {
  let hasAncestorProvider = false;
  try {
    useUndoToast();
    hasAncestorProvider = true;
  } catch {
    hasAncestorProvider = false;
  }
  if (hasAncestorProvider) {
    return <>{children}</>;
  }
  return <UndoToastProvider>{children}</UndoToastProvider>;
}

function getResponsiveBreakpointsPx(): { lgPx: number; xlPx: number } {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { lgPx: 1024, xlPx: 1280 };
  }
  const rootFs = parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
  return {
    lgPx: 64 * rootFs,
    xlPx: 80 * rootFs,
  };
}

function MobileFontScaleButton({ compact = false }: { compact?: boolean }) {
  const fontScale = useSyncExternalStore(
    subscribeFontScale,
    getFontScaleSnapshot,
    getFontScaleServerSnapshot,
  );
  const [isDesktopXl, setIsDesktopXl] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const htmlEl = document.documentElement;
    let resolved: UiFontScale | null = null;
    try {
      const saved =
        window.localStorage.getItem(FONT_SCALE_STORAGE_KEY) ||
        window.localStorage.getItem(LEGACY_FONT_SCALE_STORAGE_KEY);
      if (isValidFontScale(saved)) {
        resolved = saved;
      }
    } catch {
      // ignore storage failure
    }
    if (resolved && htmlEl.dataset.fontScale !== resolved) {
      htmlEl.dataset.fontScale = resolved;
    }
    const updateViewport = () => {
      // Tailwind xl: = 80rem (1280px @ 16px, 1360px @ 17px, 1680px @ 21px) — F-27 / G-10
      const { xlPx } = getResponsiveBreakpointsPx();
      setIsDesktopXl(window.innerWidth >= xlPx);
    };
    updateViewport();
    window.addEventListener("resize", updateViewport);
    return () => {
      window.removeEventListener("resize", updateViewport);
    };
  }, [fontScale]);

  const handleCycleFontScale = useCallback(() => {
    const idx = FONT_SCALE_ORDER.indexOf(fontScale);
    const nextScale = FONT_SCALE_ORDER[(idx + 1) % FONT_SCALE_ORDER.length];
    applyAndPersistFontScale(nextScale);
  }, [fontScale]);

  if (isDesktopXl) {
    return null;
  }

  const currentLabel = FONT_SCALE_LABELS[fontScale];
  const shortLabel = FONT_SCALE_SHORT_LABELS[fontScale];

  return (
    <button
      type="button"
      onClick={handleCycleFontScale}
      data-testid="workspace-mobile-font-scale-btn"
      data-font-scale={fontScale}
      aria-label={`글자 크기 조절 (현재: ${currentLabel})`}
      title={`글자 크기 조절 (현재: ${currentLabel})`}
      className={`xl:hidden inline-flex items-center justify-center gap-0.5 py-1.5 min-h-[44px] min-w-[44px] rounded-xl ios-glass-pill bg-white/78 hover:bg-white/95 border border-slate-900/[0.08] text-sm font-bold text-[#1D1D1F] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(15,23,42,0.04)] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
        compact ? "px-2" : "px-2.5"
      }`}
    >
      <span>{compact ? shortLabel : `글씨: ${currentLabel}`}</span>
    </button>
  );
}

const COL_WIDTHS_STORAGE_KEY = "credeal-workspace-col-widths-v1";
const DEFAULT_LIST_WIDTH = 310;
const MIN_LIST_WIDTH = 220;
const MAX_LIST_WIDTH = 480;
const DEFAULT_PREVIEW_WIDTH = 390;
const MIN_PREVIEW_WIDTH = 300;
const MAX_PREVIEW_WIDTH = 600;

export interface WorkspaceShellProps {
  /** Current active workspace category */
  workspace: "dealcards" | "im" | "magazine" | "inbox" | "trends" | "common";
  /** Header title for column 1 (default: '목록 선택') */
  listTitle?: string;
  /** Header title for column 2 (default: '내용 입력') */
  editorTitle?: string;
  /** Header title for column 3 (default: '미리보기') */
  previewTitle?: string;
  /** Slot for Column 1: Item list & filters */
  listSlot?: React.ReactNode;
  /** Slot for Column 2: Main editor form */
  editorSlot?: React.ReactNode;
  /** Slot for Column 3: Real preview rendering */
  previewSlot?: React.ReactNode;
  /** Primary action button mounted at the bottom of Column 3 (56px).
   *  Also mirrored as a sticky bar under the editor when Column 3 is hidden (<1280px / mobile). */
  primaryActionSlot?: React.ReactNode;
  /** Save status badge shown in column 2 header. Prefer `saveState` (honest autosave state). */
  saveStatus?: React.ReactNode;
  /** Honest autosave state → rendered with SAVE_STATE_LABELS (overrides saveStatus when provided) */
  saveState?: HonestSaveState;
  /** Last successful save time (renders "저장됨 ✓ · 3분 전") */
  lastSavedAt?: Date | string | number | null;
  /** Retry handler shown when saveState === 'error' */
  onRetrySave?: () => void;
  /** Conflict compare handler (W03): prefers safe side-by-side compare modal over blind overwrite */
  onOpenConflictCompare?: () => void;
  /** Conflict overwrite handler shown when saveState === 'conflict' (409 EDIT_CONFLICT) */
  onResolveConflict?: () => Promise<void> | void;
  /** Optional manual sync handler to pull latest server state across open tabs/devices */
  onManualSync?: () => Promise<void> | void;
  /** True while manual sync is running */
  isSyncing?: boolean;
  /** Optional preview tab toggle buttons (e.g. '[카톡 | 받는 화면]') */
  previewTabSlot?: React.ReactNode;
  /** Optional contextual action buttons for the currently selected item in Column 2 header */
  editorHeaderActions?: React.ReactNode;
  /** Optional active building ID override */
  selectedBuildingId?: string | null;
  /** Non-building selection sync key (e.g. trends analysisId+revision) */
  selectedItemKey?: string | null;
  /** Human-readable label of the selection (announced to screen readers instead of internal IDs) */
  selectedLabel?: string;
  /** Callback when user changes selection */
  onBuildingSelect?: (buildingId: string) => void;
  /** Callback when user changes non-building item selection */
  onSelectItem?: (itemId: string) => void;
  /** Count badges on top/bottom nav (e.g. { inbox: 3 } = 처리할 자료 요청 3건) */
  navBadges?: Partial<Record<"dealcards" | "im" | "magazine" | "inbox" | "trends", number>>;
  /** Mobile editor/preview switch labels (default: 채우기 / 미리보기) */
  mobileTabLabels?: { editor: string; preview: string };
  /** Label prefix for the <1280px preview drawer toggle button (default: "미리보기") */
  previewDrawerLabel?: string;
  /** Start mobile on the list even if a selection exists (default true when no explicit tab query) */
  mobileStartOnList?: boolean;
  /** Collapse the left list rail initially on desktop when focusing editor (?tab=editor) */
  defaultRailCollapsed?: boolean;
  /** Day-0 0-item state: hides dead-end empty left rail on desktop and opens directly on editor on mobile */
  isEmptyCollection?: boolean;
  /** Optional wide-editor toggle for dense tables such as RentRollGrid (UX-16) */
  allowFocusExpand?: boolean;
  /** Suppress passive '저장됨 ✓' / '자동 저장' header pill when editorHeaderActions provides its own unified save button; error & conflict alerts still render */
  hidePassiveSaveStatusPill?: boolean;
  /** R4-01: Key that resets editorScrollRef.scrollTop = 0 and focuses active step heading when changed */
  editorScrollResetKey?: string;
  /** R4-01: When true, suppresses scroll reset for error-jump / review-return / preview-return */
  suppressEditorScrollReset?: boolean;
  /** R4-01/R4-15: Optional external ref to observe/restore editor scroll container */
  editorScrollContainerRef?: React.MutableRefObject<HTMLDivElement | null>;
  /** R4-06/R4-10: Streamlined mobile editor primary CTA slot (renders in slim bottom bar <1024px) */
  mobileEditorPrimaryActionSlot?: React.ReactNode;
  /** Hide the mobile bottom bar '고객 화면 보기' button during early editor steps (e.g. IM steps 1-3) */
  hideMobilePreviewAction?: boolean;
  /** R4-06: Streamlined mobile step switcher metadata for compact IM topbar */
  compactStepNav?: {
    steps: ReadonlyArray<{
      key: string;
      shortLabel: string;
      label: string;
      done?: boolean;
    }>;
    activeKey: string;
    onSelectStep: (key: string) => void;
  };
  /** R4-06: Actions rendered inside compact overflow ('더보기') menu */
  compactOverflowActions?: React.ReactNode;
  /** R4-15: Lifecycle hooks for preview <-> editor restoration */
  onBeforeEnterPreview?: () => void;
  onReturnFromPreview?: () => void;
  /** Hide the 3rd preview column completely for 2-zone master-detail workspaces (AD-03, e.g. inbox). */
  hidePreviewColumn?: boolean;
  /** Children fallback if editorSlot is omitted */
  children?: React.ReactNode;
}

const useSafeLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export const WORKSPACE_COLLAPSE_LEFT_RAIL_EVENT = "credeal:collapse-left-rail";
export const WORKSPACE_LEFT_RAIL_EXPANDED_EVENT = "credeal:expand-left-rail";

export const WS_TOPBAR_LINKS = WORKSPACE_IDENTITY_ORDER.map((id) => ({
  id,
  label: WORKSPACE_IDENTITY[id].topbarLabel,
  href: WORKSPACE_IDENTITY[id].href,
}));

/**
 * WP-P2-02 & WP-P2-06: 3-Column WorkspaceShell
 *
 * Implements the unified desktop 3-column workspace shell:
 * - 목록 선택 (280px-340px list column)
 * - 내용 입력 (min 540px editor column)
 * - 미리보기 (360px-440px preview column)
 *
 * Features:
 * - Auto-collapses list column to a 72px icon rail below 1280px when editor is constrained.
 * - Collapses preview rail to toggle drawer below 1280px; collapses list below 1024px.
 * - Synchronizes URL query parameters (?buildingId=&tab=) across selections.
 * - Mobile push navigation below 1024px with 5-tab bottom navigation bar.
 */
const WORKSPACE_DEFAULT_EDITOR_TITLES: Record<
  WorkspaceShellProps["workspace"],
  string
> = {
  magazine: "부동산뉴스 쓰기",
  dealcards: "딜카드 만들기",
  im: "제안서(IM) 만들기",
  inbox: "고객 응대",
  trends: "시장 분석",
  common: "내용 입력",
};

function getTopbarMenuFocusableItems(menuEl: HTMLElement | null): HTMLElement[] {
  if (!menuEl) return [];
  const nodes = Array.from(
    menuEl.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  );
  return nodes.filter((el) => {
    if (el.hasAttribute("disabled")) return false;
    if (el.closest("[hidden], [aria-hidden='true']")) return false;
    if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
      const cs = window.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
    }
    return true;
  });
}

export function WorkspaceShell({
  workspace,
  listTitle = "목록 선택",
  editorTitle,
  previewTitle = "미리보기",
  listSlot,
  editorSlot,
  previewSlot,
  primaryActionSlot,
  saveStatus,
  saveState,
  lastSavedAt,
  onRetrySave,
  onOpenConflictCompare,
  onResolveConflict,
  onManualSync,
  isSyncing = false,
  previewTabSlot,
  editorHeaderActions,
  selectedBuildingId,
  selectedItemKey,
  selectedLabel,
  onBuildingSelect,
  onSelectItem,
  navBadges,
  mobileTabLabels = { editor: "입력", preview: "미리보기" },
  previewDrawerLabel = "미리보기",
  mobileStartOnList = false,
  defaultRailCollapsed = false,
  isEmptyCollection = false,
  allowFocusExpand = false,
  hidePassiveSaveStatusPill = false,
  editorScrollResetKey,
  suppressEditorScrollReset = false,
  editorScrollContainerRef,
  mobileEditorPrimaryActionSlot,
  hideMobilePreviewAction = false,
  compactStepNav,
  compactOverflowActions,
  onBeforeEnterPreview,
  onReturnFromPreview,
  hidePreviewColumn = false,
  children,
}: WorkspaceShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const resolvedEditorTitle =
    editorTitle && editorTitle.trim() && editorTitle !== "내용 입력"
      ? editorTitle
      : WORKSPACE_DEFAULT_EDITOR_TITLES[workspace] || "내용 입력";

  // State sync from URL query params (WP-P2-06) — support legacy ?id= alongside ?buildingId=
  const queryBuildingId = searchParams.get("buildingId") || searchParams.get("id");
  const queryMemoId = searchParams.get("memoId");
  const rawQueryTab = searchParams.get("tab");
  const queryTab = rawQueryTab || "editor";

  const activeBuildingId = selectedBuildingId ?? queryBuildingId;

  // Re-render every 30s so "3분 전" stays truthful
  const [, setNowTick] = useState(0);
  useEffect(() => {
    if (!saveState) return;
    const t = setInterval(() => setNowTick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [saveState]);

  // 소통함 "처리할 자료 요청" 배지 — 모든 작업공간 공통 (60초 폴링, 비활성 탭 정지, 실패 시 확인 불가 상태 분리)
  const [inboxPending, setInboxPending] = useState<number>(0);
  const [inboxPendingStatus, setInboxPendingStatus] = useState<"loading" | "ok" | "error">("loading");
  const loadInboxPending = useCallback(() => {
    if (navBadges?.inbox !== undefined) return;
    if (typeof window === "undefined" || typeof fetch !== "function") return;
    fetch("/api/broker/inbox/pending-count", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.ok && typeof d.count === "number") {
          setInboxPending(d.count);
          setInboxPendingStatus("ok");
        } else {
          setInboxPendingStatus("error");
        }
      })
      .catch(() => {
        setInboxPendingStatus("error");
      });
  }, [navBadges?.inbox]);

  useEffect(() => {
    if (navBadges?.inbox !== undefined) return;
    if (typeof window === "undefined" || typeof fetch !== "function") return;
    let cancelled = false;
    const load = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      fetch("/api/broker/inbox/pending-count", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (cancelled) return;
          if (d?.ok && typeof d.count === "number") {
            setInboxPending(d.count);
            setInboxPendingStatus("ok");
          } else {
            setInboxPendingStatus("error");
          }
        })
        .catch(() => {
          if (!cancelled) setInboxPendingStatus("error");
        });
    };
    const onVisibilityChange = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        load();
      }
    };
    load();
    const t = setInterval(load, 60_000);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    return () => {
      cancelled = true;
      clearInterval(t);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    };
  }, [navBadges?.inbox]);
  const [isEditorFocusExpanded, setIsEditorFocusExpanded] = useState(false);
  const wideTableSnapshotRef = useRef<{
    railCollapsed: boolean;
    previewDrawerOpen: boolean;
    editorScrollTop: number;
    tableScrollLeft: number;
  } | null>(null);
  const topbarRef = useRef<HTMLElement | null>(null);
  const topbarOverflowMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const topbarOverflowMenuRef = useRef<HTMLDivElement | null>(null);
  const workspaceBodyRef = useRef<HTMLDivElement | null>(null);
  const [topbarCollapseTier, setTopbarCollapseTier] = useState<0 | 1 | 2>(0);
  const lastTopbarEvalInputsRef = useRef<{
    vw: number;
    scale: string;
    compact: boolean;
  } | null>(null);
  const [isTopbarMenuOpen, setIsTopbarMenuOpen] = useState(false);
  const [isStepSwitcherOpen, setIsStepSwitcherOpen] = useState(false);
  const stepSwitcherBtnRef = useRef<HTMLButtonElement | null>(null);
  const editorScrollRef = useRef<HTMLDivElement | null>(null);
  const setEditorScrollNode = useCallback(
    (node: HTMLDivElement | null) => {
      editorScrollRef.current = node;
      if (editorScrollContainerRef) {
        editorScrollContainerRef.current = node;
      }
    },
    [editorScrollContainerRef],
  );
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const suppressListQueryRef = useRef(false);
  const listContainerRef = useRef<HTMLDivElement>(null);
  const listHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const editorHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const previewDrawerAsideRef = useRef<HTMLElement | null>(null);
  const previewDrawerHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const drawerTriggerRef = useRef<HTMLElement | null>(null);
  const mobileEditorTabBtnRef = useRef<HTMLButtonElement | null>(null);
  const suppressMenuClickFromEnterRef = useRef(false);
  const pendingDestinationHeadingFocusRef = useRef(false);
  const scrollLockSnapshotRef = useRef<{
    bodyOverflow: string;
    htmlOverflow: string;
    editorOverflow: string;
    editorScrollTop: number;
    listOverflow: string;
    listScrollTop: number;
    previewOverflow: string;
    previewScrollTop: number;
  } | null>(null);
  const { isDrawerOpen: isSeniorHelpDrawerOpen } = useSeniorHelp();
  const mobileKeyboardSafeZone = useMobileKeyboardSafeZone();
  const [viewportMetrics, setViewportMetrics] = useState<{ width: number; height: number }>({
    width: 1280,
    height: 800,
  });
  const effectiveBadges: Partial<Record<"dealcards" | "im" | "magazine" | "inbox", number>> = {
    ...navBadges,
    inbox: navBadges?.inbox ?? (inboxPending > 0 ? inboxPending : undefined),
  };

  const renderedSaveStatus: React.ReactNode = saveState
    ? (() => {
        const base = SAVE_STATE_LABELS[saveState];
        if (!base) return null;
        const rel = saveState === "saved" ? formatRelativeKo(lastSavedAt ?? null) : "";
        const text = rel ? `${base} · ${rel}` : base;
        if (saveState === "error" && onRetrySave) {
          return (
            <button
              type="button"
              data-testid="workspace-save-retry-btn"
              onClick={onRetrySave}
              className="inline-flex items-center min-h-[44px] px-2.5 rounded-lg underline decoration-2 underline-offset-2 text-rose-800 font-extrabold cursor-pointer"
            >
              {text}
            </button>
          );
        }
        if (saveState === "conflict") {
          return (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <span>{text}</span>
              {onOpenConflictCompare ? (
                <button
                  type="button"
                  data-testid="workspace-conflict-compare-btn"
                  onClick={onOpenConflictCompare}
                  className="inline-flex min-h-[44px] items-center rounded-lg bg-rose-700 px-2.5 py-1 text-sm font-extrabold text-white hover:bg-rose-800 cursor-pointer"
                >
                  서버 원고와 내 원고 비교
                </button>
              ) : (
                onResolveConflict && (
                  <button
                    type="button"
                    data-testid="workspace-conflict-overwrite-btn"
                    onClick={() => {
                      void onResolveConflict();
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-lg bg-rose-700 px-2.5 py-1 text-sm font-extrabold text-white hover:bg-rose-800 cursor-pointer"
                  >
                    내 수정본으로 덮어쓰기
                  </button>
                )
              )}
              <button
                type="button"
                data-testid="workspace-conflict-reload-btn"
                onClick={() => {
                  if (typeof window !== "undefined") window.location.reload();
                }}
                className="inline-flex min-h-[44px] items-center rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-sm font-bold text-rose-900 hover:bg-rose-50 cursor-pointer"
              >
                새로고침
              </button>
            </span>
          );
        }
        return text;
      })()
    : saveStatus;
  const saveTone =
    saveState === "error" || saveState === "conflict" || saveState === "offline"
      ? "text-[#C8102E] bg-[#FF2D55]/10 border-[#FF2D55]/25 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]"
      : saveState === "saving" || saveState === "dirty"
      ? "text-[#8A4B00] bg-[#FF9500]/10 border-[#FF9500]/25 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]"
      : "text-[#3A3A3C] bg-[#767680]/10 border-slate-900/[0.08] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.75)]";

  // Responsive layout state
  const currentFontScale = useSyncExternalStore(
    subscribeFontScale,
    getFontScaleSnapshot,
    getFontScaleServerSnapshot,
  );
  const railSyncKey = `${rawQueryTab ?? ""}|${Boolean(defaultRailCollapsed)}|${currentFontScale}`;
  const [prevRailSyncKey, setPrevRailSyncKey] = useState(railSyncKey);
  const [isRailCollapsed, setIsRailCollapsed] = useState(
    () =>
      rawQueryTab === "list"
        ? false
        : Boolean(defaultRailCollapsed) || currentFontScale === "xlarge",
  );
  if (prevRailSyncKey !== railSyncKey) {
    setPrevRailSyncKey(railSyncKey);
    setIsRailCollapsed(
      rawQueryTab === "list"
        ? false
        : Boolean(defaultRailCollapsed) || currentFontScale === "xlarge",
    );
  }
  const [isListDrawerOpen, setIsListDrawerOpen] = useState(false);
  const [isPreviewDrawerOpen, setIsPreviewDrawerOpen] = useState(false);
  const [hasSelectedFromList, setHasSelectedFromList] = useState(false);
  const [mobileOverride, setMobileOverride] = useState<{
    key: string;
    view: "list" | "editor" | "preview";
  } | null>(null);
  const prevRawQueryTabRef = useRef<string | null>(null);
  const [eventAnnouncement, setEventAnnouncement] = useState("");
  const isMobileKeyboardOpen = mobileKeyboardSafeZone.isKeyboardOpen;

  // AD-07: 1-Drawer-at-a-Time coordination with right contextual drawers (e.g. Market Trends)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleCollapseLeftRail = () => {
      setIsRailCollapsed(true);
      setIsListDrawerOpen(false);
    };
    window.addEventListener(WORKSPACE_COLLAPSE_LEFT_RAIL_EVENT, handleCollapseLeftRail);
    return () => {
      window.removeEventListener(WORKSPACE_COLLAPSE_LEFT_RAIL_EVENT, handleCollapseLeftRail);
    };
  }, []);

  const notifyLeftRailExpanded = useCallback(() => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new CustomEvent(WORKSPACE_LEFT_RAIL_EXPANDED_EVENT));
  }, []);

  // R4-08: When tab=list is active or entered, enforce list on mobile, expand list + focus heading on PC
  useEffect(() => {
    const liveTab =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("tab")
        : null;
    const prevTab = prevRawQueryTabRef.current;
    prevRawQueryTabRef.current = rawQueryTab;
    if (rawQueryTab !== "list") return;
    // Ignore stale searchParams=list if client URL already transitioned away (e.g. async router.replace race)
    if (liveTab && liveTab !== "list") return;
    if (prevTab !== "list") {
      suppressListQueryRef.current = false;
      setHasSelectedFromList(false);
      setMobileOverride(null);
      setIsRailCollapsed(false);
    }
    if (typeof window !== "undefined" && window.innerWidth >= 1024) {
      const focusHeading = () => {
        const heading = listHeadingRef.current;
        if (heading && heading.isConnected && !heading.closest("[hidden], [aria-hidden='true']")) {
          heading.focus({ preventScroll: true });
        }
      };
      if (typeof window.requestAnimationFrame === "function") {
        const rafId = window.requestAnimationFrame(focusHeading);
        return () => window.cancelAnimationFrame(rafId);
      }
      focusHeading();
    }
  }, [rawQueryTab, viewportMetrics.width]);

  // Measure visible viewport + detect low-height compact editor threshold (<160px remaining body) (W07)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncMetrics = () => {
      const vv = window.visualViewport;
      const width = Math.round(vv?.width || window.innerWidth || 1280);
      const height = Math.round(vv?.height || window.innerHeight || 800);
      setViewportMetrics((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };
    syncMetrics();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", syncMetrics);
    window.addEventListener("resize", syncMetrics);
    window.addEventListener("orientationchange", syncMetrics);
    return () => {
      vv?.removeEventListener("resize", syncMetrics);
      window.removeEventListener("resize", syncMetrics);
      window.removeEventListener("orientationchange", syncMetrics);
    };
  }, [currentFontScale]);

  const routeSyncKey = `${selectedItemKey ?? activeBuildingId ?? ""}|${queryMemoId ?? ""}|${rawQueryTab ?? ""}|${
    mobileStartOnList ? "1" : "0"
  }|${isEmptyCollection ? "empty" : "has"}`;

  const derivedMobileView: "list" | "editor" | "preview" = (() => {
    if (rawQueryTab === "list" && !hasSelectedFromList) return "list";
    if (rawQueryTab === "rentroll-deck") return "preview";
    if (activeBuildingId || queryMemoId || selectedItemKey) {
      if (mobileStartOnList && !rawQueryTab && !hasSelectedFromList) return "list";
      return queryTab === "preview" ? "preview" : "editor";
    }
    if (rawQueryTab === "editor" || rawQueryTab === "preview") {
      return rawQueryTab;
    }
    if (isEmptyCollection) {
      return "editor";
    }
    return "list";
  })();

  const rawMobileView: "list" | "editor" | "preview" =
    rawQueryTab === "list" && !hasSelectedFromList
      ? "list"
      : mobileOverride && mobileOverride.key === routeSyncKey
        ? mobileOverride.view
        : derivedMobileView;
  const mobileView: "list" | "editor" | "preview" =
    hidePreviewColumn && rawMobileView === "preview" ? "editor" : rawMobileView;

  const isStreamlinedImMobile =
    workspace === "im" &&
    Boolean(compactStepNav) &&
    viewportMetrics.width < 1024 &&
    mobileView === "editor";

  const [prevStreamlinedImMobile, setPrevStreamlinedImMobile] = useState(isStreamlinedImMobile);
  if (prevStreamlinedImMobile !== isStreamlinedImMobile) {
    setPrevStreamlinedImMobile(isStreamlinedImMobile);
    if (!isStreamlinedImMobile && isStepSwitcherOpen) {
      setIsStepSwitcherOpen(false);
    }
  }

  const [prevTopbarMenuGuard, setPrevTopbarMenuGuard] = useState<{
    tier: 0 | 1 | 2;
    helpOpen: boolean;
  }>({ tier: topbarCollapseTier, helpOpen: isSeniorHelpDrawerOpen });
  if (
    prevTopbarMenuGuard.tier !== topbarCollapseTier ||
    prevTopbarMenuGuard.helpOpen !== isSeniorHelpDrawerOpen
  ) {
    setPrevTopbarMenuGuard({ tier: topbarCollapseTier, helpOpen: isSeniorHelpDrawerOpen });
    if ((topbarCollapseTier === 0 || isSeniorHelpDrawerOpen) && isTopbarMenuOpen) {
      setIsTopbarMenuOpen(false);
    }
  }

  const estimatedRemainingBodyHeight =
    viewportMetrics.height - 56 - (saveState === "conflict" ? 132 : 84) - (primaryActionSlot ? 124 : 0);
  const isCompactEditorLayout =
    mobileView === "editor" &&
    (isMobileKeyboardOpen ||
      (viewportMetrics.height > 0 && estimatedRemainingBodyHeight < 160));

  // R4-01: Reset editor scrollTop to 0 and focus active step heading without opening soft keyboard
  const prevScrollResetKeyRef = useRef<string | undefined>(editorScrollResetKey);
  useSafeLayoutEffect(() => {
    if (editorScrollResetKey === undefined) return;
    if (prevScrollResetKeyRef.current === editorScrollResetKey) return;
    prevScrollResetKeyRef.current = editorScrollResetKey;
    if (suppressEditorScrollReset) return;

    if (editorScrollRef.current) {
      editorScrollRef.current.scrollTop = 0;
    }
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      if (editorScrollRef.current) {
        editorScrollRef.current.scrollTop = 0;
      }
      // Mobile (<1024px) uses single-document window scroll (Rule 87); reset window top as well
      if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
        window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      }
      const scroller = editorScrollRef.current;
      if (!scroller) return;
      const isVisibleHeading = (el: HTMLElement | null): el is HTMLElement => {
        if (!el || !el.isConnected) return false;
        if (el.closest(".hidden, [hidden], [aria-hidden='true']")) return false;
        return true;
      };
      const stepHeading =
        Array.from(scroller.querySelectorAll<HTMLElement>('[data-editor-step-heading="true"]')).find(
          isVisibleHeading,
        ) ||
        Array.from(
          scroller.querySelectorAll<HTMLElement>('h1[tabindex="-1"], h2[tabindex="-1"], h3[tabindex="-1"]'),
        ).find(isVisibleHeading) ||
        (isVisibleHeading(editorHeadingRef.current) ? editorHeadingRef.current : null);
      if (stepHeading) {
        if (!stepHeading.hasAttribute("tabindex")) {
          stepHeading.setAttribute("tabindex", "-1");
        }
        stepHeading.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [editorScrollResetKey, suppressEditorScrollReset]);

  // Topbar progressive overflow collapse across 1093x768-xlarge & 375x400-xlarge (W07)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const evaluateTopbar = () => {
      const vw = Math.round(window.innerWidth || 1280);
      const isXlarge = currentFontScale === "xlarge";
      const isLarge = currentFontScale === "large" || isXlarge;
      let baseTier: 0 | 1 | 2 = 0;
      if (
        isCompactEditorLayout ||
        (vw < 420 && isXlarge) ||
        (vw >= 640 && vw < 1160 && isLarge)
      ) {
        baseTier = 2;
      } else if ((vw >= 640 && vw < 960) || (vw >= 640 && vw < 1360 && isXlarge)) {
        baseTier = 1;
      }
      const prevInputs = lastTopbarEvalInputsRef.current;
      const inputsChanged =
        !prevInputs ||
        prevInputs.vw !== vw ||
        prevInputs.scale !== currentFontScale ||
        prevInputs.compact !== isCompactEditorLayout;
      lastTopbarEvalInputsRef.current = {
        vw,
        scale: currentFontScale,
        compact: isCompactEditorLayout,
      };
      const headerEl = topbarRef.current;
      const overflows = Boolean(
        headerEl && headerEl.scrollWidth > headerEl.clientWidth + 2,
      );
      setTopbarCollapseTier((prevTier) => {
        const floor = (inputsChanged ? baseTier : Math.max(prevTier, baseTier)) as 0 | 1 | 2;
        if (overflows && floor < 2) {
          return (floor + 1) as 1 | 2;
        }
        return floor;
      });
    };
    evaluateTopbar();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && topbarRef.current) {
      ro = new ResizeObserver(evaluateTopbar);
      ro.observe(topbarRef.current);
    }
    window.addEventListener("resize", evaluateTopbar);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", evaluateTopbar);
    };
  }, [currentFontScale, isCompactEditorLayout]);

  const isTopbarLinkActive = useCallback(
    (link: (typeof WS_TOPBAR_LINKS)[number]): boolean => {
      if (workspace !== "common") {
        return link.id === workspace;
      }
      if (link.id === "magazine") {
        return (
          pathname.startsWith("/broker/magazine-editor") ||
          pathname.startsWith("/broker/w/magazine") ||
          pathname.startsWith("/broker/w/newsletter")
        );
      }
      return pathname.startsWith(link.href);
    },
    [workspace, pathname],
  );

  const releaseTopbarMenuLocks = useCallback(() => {
    if (typeof document === "undefined") return;
    const snap = scrollLockSnapshotRef.current;
    if (snap) {
      document.body.style.overflow = snap.bodyOverflow;
      document.documentElement.style.overflow = snap.htmlOverflow;
      if (editorScrollRef.current) {
        editorScrollRef.current.style.overflowY = snap.editorOverflow;
        editorScrollRef.current.scrollTop = snap.editorScrollTop;
      }
      if (listContainerRef.current) {
        listContainerRef.current.style.overflowY = snap.listOverflow;
        listContainerRef.current.scrollTop = snap.listScrollTop;
      }
      if (previewScrollRef.current) {
        previewScrollRef.current.style.overflowY = snap.previewOverflow;
        previewScrollRef.current.scrollTop = snap.previewScrollTop;
      }
      scrollLockSnapshotRef.current = null;
    }
    delete document.body.dataset.workspaceMenuScrollLock;
  }, []);

  const focusDestinationScreenHeading = useCallback(() => {
    if (typeof document === "undefined") return;
    const candidates: Array<HTMLElement | null> = [
      mobileView === "list"
        ? listHeadingRef.current
        : mobileView === "preview"
          ? previewDrawerHeadingRef.current
          : editorHeadingRef.current,
      editorHeadingRef.current,
      listHeadingRef.current,
      document.querySelector<HTMLElement>(
        'main h1, [data-testid="workspace-col-editor"] h2, main h2, h1, h2',
      ),
    ];
    for (const el of candidates) {
      if (!el || !el.isConnected) continue;
      if (el.closest("[hidden], [aria-hidden='true']")) continue;
      if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
        const cs = window.getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
      }
      if (!el.hasAttribute("tabindex")) {
        el.setAttribute("tabindex", "-1");
      }
      el.focus({ preventScroll: true });
      return;
    }
  }, [mobileView]);

  const closeTopbarMenu = useCallback(
    (opts?: { restoreFocus?: boolean; focusDestinationHeading?: boolean }) => {
      releaseTopbarMenuLocks();
      setIsTopbarMenuOpen(false);
      if (opts?.focusDestinationHeading) {
        pendingDestinationHeadingFocusRef.current = true;
        if (typeof window !== "undefined") {
          const runHeadingFocus = () => {
            if (!pendingDestinationHeadingFocusRef.current) return;
            pendingDestinationHeadingFocusRef.current = false;
            focusDestinationScreenHeading();
          };
          if (typeof window.requestAnimationFrame === "function") {
            window.requestAnimationFrame(runHeadingFocus);
          } else {
            setTimeout(runHeadingFocus, 0);
          }
        }
        return;
      }
      if (opts?.restoreFocus && typeof window !== "undefined") {
        topbarOverflowMenuBtnRef.current?.focus({ preventScroll: true });
        const restore = () => {
          const btn = topbarOverflowMenuBtnRef.current;
          if (btn && btn.isConnected) {
            btn.focus({ preventScroll: true });
          }
        };
        if (typeof window.requestAnimationFrame === "function") {
          window.requestAnimationFrame(restore);
        } else {
          setTimeout(restore, 0);
        }
      }
    },
    [releaseTopbarMenuLocks, focusDestinationScreenHeading],
  );

  const openTopbarMenu = useCallback(() => {
    setIsTopbarMenuOpen(true);
  }, []);

  const handleTopbarMenuBtnToggle = useCallback(() => {
    if (isTopbarMenuOpen) {
      closeTopbarMenu({ restoreFocus: true });
    } else {
      openTopbarMenu();
    }
  }, [isTopbarMenuOpen, closeTopbarMenu, openTopbarMenu]);

  const handleTopbarMenuBtnClick = useCallback(() => {
    if (suppressMenuClickFromEnterRef.current) {
      suppressMenuClickFromEnterRef.current = false;
      return;
    }
    handleTopbarMenuBtnToggle();
  }, [handleTopbarMenuBtnToggle]);

  const handleTopbarMenuBtnKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        suppressMenuClickFromEnterRef.current = true;
        setTimeout(() => {
          suppressMenuClickFromEnterRef.current = false;
        }, 0);
        handleTopbarMenuBtnToggle();
      } else if (e.key === "ArrowDown" && !isTopbarMenuOpen) {
        e.preventDefault();
        openTopbarMenu();
      }
    },
    [handleTopbarMenuBtnToggle, isTopbarMenuOpen, openTopbarMenu],
  );

  useEffect(() => {
    if (!isTopbarMenuOpen) return;
    if (typeof document === "undefined") return;

    if (!scrollLockSnapshotRef.current) {
      scrollLockSnapshotRef.current = {
        bodyOverflow: document.body.style.overflow,
        htmlOverflow: document.documentElement.style.overflow,
        editorOverflow: editorScrollRef.current?.style.overflowY ?? "",
        editorScrollTop: editorScrollRef.current?.scrollTop ?? 0,
        listOverflow: listContainerRef.current?.style.overflowY ?? "",
        listScrollTop: listContainerRef.current?.scrollTop ?? 0,
        previewOverflow: previewScrollRef.current?.style.overflowY ?? "",
        previewScrollTop: previewScrollRef.current?.scrollTop ?? 0,
      };
    }
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    document.body.dataset.workspaceMenuScrollLock = "true";
    if (editorScrollRef.current) {
      editorScrollRef.current.style.overflowY = "hidden";
    }
    if (listContainerRef.current) {
      listContainerRef.current.style.overflowY = "hidden";
    }
    if (previewScrollRef.current) {
      previewScrollRef.current.style.overflowY = "hidden";
    }

    const focusFirstItem = () => {
      const menuEl = topbarOverflowMenuRef.current;
      const items = getTopbarMenuFocusableItems(menuEl);
      if (items.length > 0) {
        items[0].focus({ preventScroll: true });
      }
    };
    focusFirstItem();
    const rafId =
      typeof window !== "undefined" && typeof window.requestAnimationFrame === "function"
        ? window.requestAnimationFrame(() => {
            const menuEl = topbarOverflowMenuRef.current;
            if (menuEl && !menuEl.contains(document.activeElement)) {
              focusFirstItem();
            }
          })
        : null;

    const focusMenuItemAt = (items: HTMLElement[], nextIdx: number) => {
      const target = items[nextIdx];
      const menuEl = topbarOverflowMenuRef.current;
      if (!target) return;
      target.focus({ preventScroll: true });
      if (menuEl) {
        const menuRect = menuEl.getBoundingClientRect();
        const itemRect = target.getBoundingClientRect();
        if (menuRect.height > 0 && itemRect.height > 0) {
          if (itemRect.bottom > menuRect.bottom) {
            menuEl.scrollTop += itemRect.bottom - menuRect.bottom + 8;
          } else if (itemRect.top < menuRect.top) {
            menuEl.scrollTop -= menuRect.top - itemRect.top + 8;
          }
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const menuEl = topbarOverflowMenuRef.current;
      if (e.key === "Escape") {
        if (menuEl?.querySelector('[data-testid="workspace-help-menu"]')) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        closeTopbarMenu({ restoreFocus: true });
        return;
      }

      if (
        e.key === "Tab" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowUp" ||
        e.key === "Home" ||
        e.key === "End"
      ) {
        const items = getTopbarMenuFocusableItems(menuEl);
        if (items.length === 0) {
          e.preventDefault();
          return;
        }
        const active = document.activeElement as HTMLElement | null;
        const currentIdx = active ? items.indexOf(active) : -1;
        e.preventDefault();

        if (e.key === "Home") {
          focusMenuItemAt(items, 0);
          return;
        }
        if (e.key === "End") {
          focusMenuItemAt(items, items.length - 1);
          return;
        }
        const moveBackward = (e.key === "Tab" && e.shiftKey) || e.key === "ArrowUp";
        if (moveBackward) {
          const prevIdx = currentIdx <= 0 ? items.length - 1 : currentIdx - 1;
          focusMenuItemAt(items, prevIdx);
        } else {
          const nextIdx =
            currentIdx === -1 || currentIdx >= items.length - 1 ? 0 : currentIdx + 1;
          focusMenuItemAt(items, nextIdx);
        }
      }
    };

    const preventBackgroundScroll = (e: Event) => {
      const menuEl = topbarOverflowMenuRef.current;
      if (menuEl && e.target instanceof Node && menuEl.contains(e.target)) {
        return;
      }
      if (e.cancelable) {
        e.preventDefault();
      }
    };

    const onFeedbackOpen = () => {
      closeTopbarMenu({ restoreFocus: false });
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("wheel", preventBackgroundScroll, { passive: false });
    document.addEventListener("touchmove", preventBackgroundScroll, { passive: false });
    if (typeof window !== "undefined") {
      window.addEventListener("credeal:open-feedback", onFeedbackOpen);
    }
    return () => {
      if (rafId !== null && typeof window !== "undefined") {
        window.cancelAnimationFrame(rafId);
      }
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("wheel", preventBackgroundScroll);
      document.removeEventListener("touchmove", preventBackgroundScroll);
      if (typeof window !== "undefined") {
        window.removeEventListener("credeal:open-feedback", onFeedbackOpen);
      }
      releaseTopbarMenuLocks();
    };
  }, [isTopbarMenuOpen, closeTopbarMenu, releaseTopbarMenuLocks]);

  useEffect(() => {
    if (!isStepSwitcherOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setIsStepSwitcherOpen(false);
        stepSwitcherBtnRef.current?.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isStepSwitcherOpen]);

  const routeSignature = `${pathname}|${searchParams.toString()}`;
  const prevRouteSignatureRef = useRef(routeSignature);
  useEffect(() => {
    if (prevRouteSignatureRef.current !== routeSignature) {
      prevRouteSignatureRef.current = routeSignature;
      releaseTopbarMenuLocks();
      setIsTopbarMenuOpen(false);
      if (pendingDestinationHeadingFocusRef.current) {
        pendingDestinationHeadingFocusRef.current = false;
        if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
          window.requestAnimationFrame(() => focusDestinationScreenHeading());
        } else {
          focusDestinationScreenHeading();
        }
      }
    }
  }, [routeSignature, releaseTopbarMenuLocks, focusDestinationScreenHeading]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleHistoryRestore = () => {
      releaseTopbarMenuLocks();
      setIsTopbarMenuOpen(false);
    };
    window.addEventListener("popstate", handleHistoryRestore);
    window.addEventListener("pageshow", handleHistoryRestore);
    return () => {
      window.removeEventListener("popstate", handleHistoryRestore);
      window.removeEventListener("pageshow", handleHistoryRestore);
      releaseTopbarMenuLocks();
    };
  }, [releaseTopbarMenuLocks]);

  const derivedSelectionAnnouncement = activeBuildingId
    ? selectedLabel
      ? `선택: ${selectedLabel}`
      : `선택된 매물: ${activeBuildingId}`
    : "";
  const ariaAnnouncement = eventAnnouncement || derivedSelectionAnnouncement;

  // Preview drawer state is managed via workspace:open-preview event and editor header toggle.

  const openPreviewDrawer = useCallback(
    (opts?: { triggerEl?: HTMLElement | null; focusSelector?: string }) => {
      if (typeof window !== "undefined") {
        const { lgPx, xlPx } = getResponsiveBreakpointsPx();
        if (window.innerWidth < lgPx || window.innerWidth >= xlPx) {
          return;
        }
        if (!isPreviewDrawerOpen) {
          onBeforeEnterPreview?.();
        }
      }
      // P01 F-27: 집중 편집(확장) 상태에서 미리보기 열기 시 미리보기가 hidden에 갇히지 않도록 자동 해제
      setIsEditorFocusExpanded(false);
      if (typeof document !== "undefined") {
        const candidateTrigger =
          opts?.triggerEl ??
          (document.activeElement instanceof HTMLElement ? document.activeElement : null);
        if (candidateTrigger) {
          drawerTriggerRef.current = candidateTrigger;
        }
      }
      setIsPreviewDrawerOpen(true);
      if (typeof window !== "undefined" && typeof document !== "undefined") {
        const focusTarget = () => {
          if (opts?.focusSelector) {
            const targetEl = document.querySelector<HTMLElement>(opts.focusSelector);
            if (targetEl) {
              targetEl.scrollIntoView?.({ behavior: "smooth", block: "center" });
              targetEl.focus({ preventScroll: false });
              return;
            }
          }
          previewDrawerHeadingRef.current?.focus();
        };
        if (typeof window.requestAnimationFrame === "function") {
          window.requestAnimationFrame(() => window.requestAnimationFrame(focusTarget));
        } else {
          setTimeout(focusTarget, 20);
        }
      }
    },
    [isPreviewDrawerOpen, onBeforeEnterPreview],
  );

  const closePreviewDrawer = useCallback(
    (opts?: { restoreFocus?: boolean }) => {
      const wasOpen = isPreviewDrawerOpen;
      setIsPreviewDrawerOpen(false);
      if (wasOpen && opts?.restoreFocus !== false) {
        onReturnFromPreview?.();
      }
      if (opts?.restoreFocus === false || typeof window === "undefined") return;
      const restore = () => {
        const trigger = drawerTriggerRef.current;
        if (
          trigger &&
          trigger.isConnected &&
          !trigger.closest("[aria-hidden='true']") &&
          trigger.getClientRects().length > 0
        ) {
          trigger.focus();
          return;
        }
        if (
          mobileEditorTabBtnRef.current &&
          mobileEditorTabBtnRef.current.isConnected &&
          mobileEditorTabBtnRef.current.getClientRects().length > 0
        ) {
          mobileEditorTabBtnRef.current.focus();
        }
      };
      if (typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(restore);
      } else {
        setTimeout(restore, 0);
      }
    },
    [isPreviewDrawerOpen, onReturnFromPreview],
  );

  const handleToggleWideEditor = useCallback(() => {
    setIsEditorFocusExpanded((prev) => {
      const next = !prev;
      const tableScrollEl =
        typeof document !== "undefined"
          ? document.querySelector<HTMLElement>('[data-testid="rent-roll-scroll-container"]')
          : null;
      if (next) {
        wideTableSnapshotRef.current = {
          railCollapsed: isRailCollapsed,
          previewDrawerOpen: isPreviewDrawerOpen,
          editorScrollTop: editorScrollRef.current?.scrollTop ?? 0,
          tableScrollLeft: tableScrollEl?.scrollLeft ?? 0,
        };
        setIsRailCollapsed(true);
        setIsPreviewDrawerOpen(false);
      } else if (wideTableSnapshotRef.current) {
        const snap = wideTableSnapshotRef.current;
        setIsRailCollapsed(snap.railCollapsed);
        setIsPreviewDrawerOpen(snap.previewDrawerOpen);
        if (typeof window !== "undefined") {
          window.requestAnimationFrame(() => {
            if (editorScrollRef.current) {
              editorScrollRef.current.scrollTop = snap.editorScrollTop;
            }
            const nextTableScroll = document.querySelector<HTMLElement>(
              '[data-testid="rent-roll-scroll-container"]',
            );
            if (nextTableScroll) {
              nextTableScroll.scrollLeft = snap.tableScrollLeft;
            }
          });
        }
      }
      return next;
    });
  }, [isRailCollapsed, isPreviewDrawerOpen]);

  // Close <1280px preview drawer on Escape or when viewport widens to >=1280px (xl)
  useEffect(() => {
    if (!isPreviewDrawerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        const activeModal = document.querySelector('[role="dialog"][aria-modal="true"], [aria-modal="true"]');
        if (activeModal && previewDrawerAsideRef.current && !previewDrawerAsideRef.current.contains(activeModal)) {
          return;
        }
        e.preventDefault();
        closePreviewDrawer({ restoreFocus: true });
      }
    };
    const handleResize = () => {
      if (window.innerWidth >= 1280 || window.innerWidth < 1024) {
        closePreviewDrawer({ restoreFocus: false });
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [isPreviewDrawerOpen, closePreviewDrawer]);

  // Draggable 3-column widths state (Req 7) — SSR-safe default + async post-mount restore
  const [listColWidth, setListColWidth] = useState<number>(DEFAULT_LIST_WIDTH);
  const [previewColWidth, setPreviewColWidth] = useState<number>(DEFAULT_PREVIEW_WIDTH);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      try {
        const raw = window.localStorage.getItem(COL_WIDTHS_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (typeof parsed?.listColWidth === "number") {
          setListColWidth(
            Math.min(MAX_LIST_WIDTH, Math.max(MIN_LIST_WIDTH, parsed.listColWidth))
          );
        }
        if (typeof parsed?.previewColWidth === "number") {
          setPreviewColWidth(
            Math.min(MAX_PREVIEW_WIDTH, Math.max(MIN_PREVIEW_WIDTH, parsed.previewColWidth))
          );
        }
      } catch {
        // ignore storage errors
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, []);
  const [activeResizer, setActiveResizer] = useState<"left" | "right" | null>(null);
  const dragStateRef = useRef<{
    side: "left" | "right";
    startX: number;
    startWidth: number;
  } | null>(null);

  const persistColumnWidths = useCallback((nextListW: number, nextPreviewW: number) => {
    try {
      window.localStorage.setItem(
        COL_WIDTHS_STORAGE_KEY,
        JSON.stringify({ listColWidth: nextListW, previewColWidth: nextPreviewW })
      );
    } catch {
      // ignore
    }
  }, []);


  const clampList = (w: number) => Math.min(MAX_LIST_WIDTH, Math.max(MIN_LIST_WIDTH, Math.round(w)));
  const clampPreview = (w: number) => Math.min(MAX_PREVIEW_WIDTH, Math.max(MIN_PREVIEW_WIDTH, Math.round(w)));

  const handleStartResize = useCallback(
    (side: "left" | "right", e: React.MouseEvent | React.PointerEvent) => {
      e.preventDefault();
      if (side === "left" && isRailCollapsed) {
        setIsRailCollapsed(false);
        notifyLeftRailExpanded();
      }
      const startWidth = side === "left" ? listColWidth : previewColWidth;
      dragStateRef.current = {
        side,
        startX: e.clientX,
        startWidth,
      };
      setActiveResizer(side);
    },
    [isRailCollapsed, listColWidth, previewColWidth, notifyLeftRailExpanded]
  );

  const handleResetColumnWidth = useCallback(
    (side: "left" | "right") => {
      if (side === "left") {
        setIsRailCollapsed(false);
        notifyLeftRailExpanded();
        setListColWidth(DEFAULT_LIST_WIDTH);
        persistColumnWidths(DEFAULT_LIST_WIDTH, previewColWidth);
      } else {
        setPreviewColWidth(DEFAULT_PREVIEW_WIDTH);
        persistColumnWidths(listColWidth, DEFAULT_PREVIEW_WIDTH);
      }
    },
    [listColWidth, previewColWidth, persistColumnWidths, notifyLeftRailExpanded]
  );

  /** Keyboard resize: ←/→ 16px, Shift 48px, Home = 기본값 */
  const handleResizerKeyDown = useCallback(
    (side: "left" | "right", e: React.KeyboardEvent) => {
      const step = e.shiftKey ? 48 : 16;
      if (e.key === "Home") {
        e.preventDefault();
        handleResetColumnWidth(side);
        return;
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const dir = e.key === "ArrowRight" ? 1 : -1;
      if (side === "left") {
        const next = clampList(listColWidth + dir * step);
        setIsRailCollapsed(false);
        notifyLeftRailExpanded();
        setListColWidth(next);
        persistColumnWidths(next, previewColWidth);
      } else {
        // 오른쪽 손잡이를 오른쪽으로 옮기면 3열이 좁아진다
        const next = clampPreview(previewColWidth - dir * step);
        setPreviewColWidth(next);
        persistColumnWidths(listColWidth, next);
      }
    },
    [listColWidth, previewColWidth, persistColumnWidths, handleResetColumnWidth, notifyLeftRailExpanded]
  );

  useEffect(() => {
    if (!activeResizer) return;

    let latestListW = listColWidth;
    let latestPreviewW = previewColWidth;

    const handleMove = (e: MouseEvent | PointerEvent) => {
      const st = dragStateRef.current;
      if (!st) return;
      const deltaX = e.clientX - st.startX;

      if (st.side === "left") {
        const clamped = clampList(st.startWidth + deltaX);
        latestListW = clamped;
        setListColWidth(clamped);
      } else {
        const clamped = clampPreview(st.startWidth - deltaX);
        latestPreviewW = clamped;
        setPreviewColWidth(clamped);
      }
    };

    const handleUp = () => {
      dragStateRef.current = null;
      setActiveResizer(null);
      persistColumnWidths(latestListW, latestPreviewW);
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);

    return () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeResizer, persistColumnWidths]);

  const listClickSearchBeforeRef = useRef("");
  const prevSearchStrRef = useRef(searchParams.toString());

  // If a child list item navigated while leaving ?tab=list in URL, clean tab->editor without losing new entity ID
  useEffect(() => {
    const currentStr = searchParams.toString();
    const searchChanged = prevSearchStrRef.current !== currentStr;
    prevSearchStrRef.current = currentStr;
    if (searchChanged && suppressListQueryRef.current && searchParams.get("tab") === "list") {
      const params = new URLSearchParams(currentStr);
      if (params.has("buildingId")) {
        params.delete("id");
      }
      params.set("tab", "editor");
      router.replace(`${pathname}?${params.toString()}`);
    }
  }, [searchParams, pathname, router]);

  // Synchronize buildingId into query string without full reload (WP-P2-06)
  const handleSelectBuilding = useCallback(
    (buildingId: string) => {
      onBuildingSelect?.(buildingId);

      const baseSearch =
        typeof window !== "undefined" && window.location.search
          ? window.location.search
          : searchParams.toString();
      const params = new URLSearchParams(baseSearch);
      params.set("buildingId", buildingId);
      params.delete("id");
      if (!params.has("tab") || params.get("tab") === "list") {
        params.set("tab", "editor");
      }
      router.replace(`${pathname}?${params.toString()}`);
      setIsListDrawerOpen(false);
    },
    [onBuildingSelect, searchParams, pathname, router]
  );
  void handleSelectBuilding;
  void isListDrawerOpen;

  const mobilePreviewHistoryPushedRef = useRef(false);

  // Synchronize tab into query string (WP-P2-06)
  const handleSelectTab = useCallback(
    (tab: "editor" | "preview", opts?: { skipReturnHook?: boolean; fromPopState?: boolean }) => {
      if (tab === "preview" && mobileView !== "preview") {
        onBeforeEnterPreview?.();
      } else if (tab === "editor" && mobileView === "preview" && !opts?.skipReturnHook) {
        onReturnFromPreview?.();
      }
      const baseSearch =
        typeof window !== "undefined" && window.location.search
          ? window.location.search
          : searchParams.toString();
      const params = new URLSearchParams(baseSearch);
      if (params.has("buildingId")) {
        params.delete("id");
      }
      params.set("tab", tab);
      const nextUrl = `${pathname}?${params.toString()}`;
      if (
        tab === "preview" &&
        mobileView !== "preview" &&
        typeof window !== "undefined" &&
        window.innerWidth < 1024 &&
        typeof window.history?.pushState === "function"
      ) {
        // Push history state so browser/iOS Back returns to editor instead of exiting to previous page (Slide 6)
        window.history.pushState({ ...(window.history.state ?? {}), creMobilePreview: true }, "", nextUrl);
        mobilePreviewHistoryPushedRef.current = true;
      } else if (!opts?.fromPopState) {
        if (tab === "editor") {
          mobilePreviewHistoryPushedRef.current = false;
        }
        router.replace(nextUrl);
      }
      setHasSelectedFromList(true);
      setMobileOverride({ key: routeSyncKey, view: tab });
      if (tab === "editor") {
        setIsPreviewDrawerOpen(false);
        if (
          !opts?.skipReturnHook &&
          mobileView !== "editor" &&
          typeof window !== "undefined" &&
          window.innerWidth < 1024 &&
          typeof window.scrollTo === "function"
        ) {
          window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
        }
      } else if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
      }
    },
    [mobileView, onBeforeEnterPreview, onReturnFromPreview, searchParams, pathname, router, routeSyncKey]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPopState = () => {
      if (mobileView === "preview" || mobilePreviewHistoryPushedRef.current) {
        mobilePreviewHistoryPushedRef.current = false;
        setHasSelectedFromList(true);
        setMobileOverride({ key: routeSyncKey, view: "editor" });
        setIsPreviewDrawerOpen(false);
        onReturnFromPreview?.();
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [mobileView, onReturnFromPreview, routeSyncKey]);

  const handleMobileBackToList = useCallback(() => {
    setIsStepSwitcherOpen(false);
    setIsPreviewDrawerOpen(false);
    suppressListQueryRef.current = false;
    setHasSelectedFromList(false);
    setMobileOverride({ key: routeSyncKey, view: "list" });
    const baseSearch =
      typeof window !== "undefined" && window.location.search
        ? window.location.search
        : searchParams.toString();
    const params = new URLSearchParams(baseSearch);
    if (params.has("buildingId")) {
      params.delete("id");
    }
    params.set("tab", "list");
    const nextUrl = `${pathname}?${params.toString()}`;
    if (typeof window !== "undefined" && typeof window.history?.replaceState === "function") {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
    router.replace(nextUrl);
  }, [pathname, router, routeSyncKey, searchParams]);

  // Sync mobile preview tab & lg overlay drawer when children dispatch workspace:open-preview / workspace:focus-editor
  useEffect(() => {
    const handleOpenPreview = (event: Event) => {
      const customEvent = event as CustomEvent<
        { includeMobile?: boolean; focusSelector?: string } | undefined
      >;
      const includeMobile = customEvent.detail?.includeMobile !== false;
      const focusSelector = customEvent.detail?.focusSelector;
      const trigger =
        typeof document !== "undefined" && document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        if (includeMobile) {
          drawerTriggerRef.current = trigger;
          handleSelectTab("preview");
        }
        return;
      }
      openPreviewDrawer({ triggerEl: trigger, focusSelector });
    };
    const handleFocusEditor = (event: Event) => {
      const detail = (event as CustomEvent<{ unitId?: string }> | undefined)?.detail;
      if (detail?.unitId === "ib-unit-history") {
        return;
      }
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        handleSelectTab("editor", { skipReturnHook: Boolean(detail?.unitId) });
      }
      closePreviewDrawer({ restoreFocus: false });
    };
    window.addEventListener("workspace:open-preview", handleOpenPreview);
    window.addEventListener("workspace:focus-editor", handleFocusEditor);
    return () => {
      window.removeEventListener("workspace:open-preview", handleOpenPreview);
      window.removeEventListener("workspace:focus-editor", handleFocusEditor);
    };
  }, [handleSelectTab, openPreviewDrawer, closePreviewDrawer]);

  // Delegated list item click tracking on Column 1 container (avoids non-interactive JSX click handlers)
  useEffect(() => {
    const el = listContainerRef.current;
    if (!el) return;

    const handleCapture = () => {
      listClickSearchBeforeRef.current =
        typeof window !== "undefined" ? window.location.search : "";
    };

    const handleClick = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest(
          '[data-testid*="delete-"], [data-testid*="duplicate-"], [data-testid*="archive-"], [data-testid*="edit-"], [data-testid^="im-posture-tab-"], [data-testid^="dealcard-posture-tab-"], [data-testid^="inbox-filter-"], [data-testid^="edition-filter-"], input, select, textarea'
        )
      ) {
        return;
      }
      const matchedItem = target.closest<HTMLElement>(
        '[data-testid^="dealcard-item-"], [data-testid^="unconverted-memo-item-"], [data-testid^="im-item-"], [data-testid^="inbox-thread-"], [data-testid^="inbox-item-"], [data-testid^="trend-item-"], [data-testid="inbox-todo-card"], [data-testid^="issue-card-"], [data-testid^="mag-issue-"], [data-testid^="magazine-edition-item-"], [data-testid="workspace-new-dealcard-btn"], [data-testid="im-create-new-btn"], [data-testid="new-issue-btn"], [data-testid="new-newsletter-btn"]'
      );
      if (!matchedItem) return;

      suppressListQueryRef.current = true;
      setHasSelectedFromList(true);
      setMobileOverride({ key: routeSyncKey, view: "editor" });
      if (
        typeof window !== "undefined" &&
        window.innerWidth < 1024 &&
        typeof window.scrollTo === "function"
      ) {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
      }

      const searchBefore = listClickSearchBeforeRef.current;
      const searchAfter = typeof window !== "undefined" ? window.location.search : "";
      const beforeParams = new URLSearchParams(searchBefore || searchParams.toString());
      const liveParams = new URLSearchParams(searchAfter || searchParams.toString());

      if (searchAfter !== searchBefore) {
        if (
          liveParams.get("tab") !== "list" ||
          liveParams.get("buildingId") !== beforeParams.get("buildingId") ||
          liveParams.get("id") !== beforeParams.get("id") ||
          liveParams.get("memoId") !== beforeParams.get("memoId") ||
          liveParams.get("thread") !== beforeParams.get("thread") ||
          liveParams.get("threadId") !== beforeParams.get("threadId") ||
          liveParams.get("editionId") !== beforeParams.get("editionId")
        ) {
          return;
        }
      }

      const testId = matchedItem.getAttribute("data-testid") || "";
      const isCreateOrJumpBtn =
        testId === "workspace-new-dealcard-btn" ||
        testId === "im-create-new-btn" ||
        testId === "new-issue-btn" ||
        testId === "new-newsletter-btn" ||
        testId === "inbox-todo-card";
      if (isCreateOrJumpBtn) {
        return;
      }

      const itemPrefixes = [
        "dealcard-item-",
        "unconverted-memo-item-",
        "im-item-",
        "inbox-thread-",
        "inbox-item-",
        "trend-item-",
        "issue-card-",
        "mag-issue-",
        "magazine-edition-item-",
      ];
      let clickedItemId: string | null = null;
      for (const prefix of itemPrefixes) {
        if (testId.startsWith(prefix)) {
          clickedItemId = testId.slice(prefix.length);
          break;
        }
      }
      if (testId.startsWith("trend-item-") && clickedItemId) {
        onSelectItem?.(clickedItemId);
        return;
      }

      const urlEntityId =
        liveParams.get("buildingId") ||
        liveParams.get("id") ||
        liveParams.get("memoId") ||
        liveParams.get("thread") ||
        liveParams.get("threadId") ||
        liveParams.get("editionId");

      if (clickedItemId && clickedItemId !== urlEntityId) {
        return;
      }

      if (liveParams.get("tab") === "list") {
        if (liveParams.has("buildingId")) {
          liveParams.delete("id");
        }
        liveParams.set("tab", "editor");
        const nextUrl = `${pathname}?${liveParams.toString()}`;
        if (typeof window !== "undefined" && typeof window.history?.replaceState === "function") {
          window.history.replaceState(window.history.state, "", nextUrl);
        }
        router.replace(nextUrl);
      }
    };

    el.addEventListener("click", handleCapture, true);
    el.addEventListener("click", handleClick);
    return () => {
      el.removeEventListener("click", handleCapture, true);
      el.removeEventListener("click", handleClick);
    };
  }, [pathname, router, routeSyncKey, searchParams]);

  // Bidirectional Preview -> Editor handoff: close <1280px preview drawer and flip mobile preview/list -> editor
  useEffect(() => {
    const handleFocusEditor = (evt: Event) => {
      const detail = (evt as CustomEvent<{ unitId?: string; label?: string }>).detail;
      if (detail?.unitId === "ib-unit-history") {
        return;
      }
      setIsPreviewDrawerOpen(false);
      if (mobileView !== "editor" || searchParams.get("tab") === "preview") {
        suppressListQueryRef.current = true;
        handleSelectTab("editor", { skipReturnHook: Boolean(detail?.unitId) });
      }
      if (detail?.label) {
        setEventAnnouncement(`${detail.label} 편집으로 이동`);
      }
    };
    window.addEventListener("workspace:focus-editor", handleFocusEditor);
    return () => window.removeEventListener("workspace:focus-editor", handleFocusEditor);
  }, [mobileView, searchParams, handleSelectTab]);

  const bottomTabs = DEFAULT_WORKSPACE_TABS.map((t) => {
    const n = effectiveBadges[t.id as keyof typeof effectiveBadges];
    const resolvedHref =
      t.id === "inbox" && n && n > 0 ? "/broker/w/inbox?filter=todo" : t.href;
    return n && n > 0 ? { ...t, href: resolvedHref, badge: n > 99 ? "99+" : n } : { ...t, href: resolvedHref };
  });

  const renderResizer = (side: "left" | "right") => {
    if (side === "right" && isEditorFocusExpanded) {
      return null;
    }
    const isLeft = side === "left";
    return (
      <button
        type="button"
        aria-label={isLeft ? "목록 패널 너비 조절" : "미리보기 패널 너비 조절"}
        data-testid={isLeft ? "workspace-resizer-left" : "workspace-resizer-right"}
        onMouseDown={(e) => handleStartResize(side, e)}
        onPointerDown={(e) => {
          if (e.pointerType !== "mouse") handleStartResize(side, e);
        }}
        onKeyDown={(e) => handleResizerKeyDown(side, e)}
        onDoubleClick={() => handleResetColumnWidth(side)}
        title="끌어서 너비 조절 · 두 번 누르면 처음 크기"
        className={`${isLeft ? "hidden lg:flex" : "hidden xl:flex"} w-3 p-0 border-0 bg-transparent shrink-0 cursor-col-resize items-center justify-center group z-30 select-none touch-none transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] ${
          activeResizer === side ? "bg-[#007AFF]/15" : "hover:bg-[#007AFF]/10"
        }`}
      >
        <span
          aria-hidden="true"
          className={`w-1 h-12 rounded-full transition-all ${
            activeResizer === side
              ? "bg-[#007AFF] scale-y-110 shadow-[0_0_8px_rgba(0,122,255,0.45)]"
              : "bg-slate-400/50 group-hover:bg-[#007AFF] shadow-[0_1px_1px_rgba(255,255,255,0.8)]"
          }`}
        />
      </button>
    );
  };

  return (
    <EnsureUndoToastProvider>
      <div
        data-testid="workspace-shell"
        data-workspace={workspace}
        data-topbar-menu-open={isTopbarMenuOpen ? "true" : "false"}
        className="flex flex-col min-h-[100dvh] lg:h-[100dvh] bg-[#E9EEF5] text-[#0F172A] lg:overflow-hidden"
      >
        {/* ── Aria Live Announcement Region ── */}
        <div className="sr-only" role="status" aria-live="polite">
          {ariaAnnouncement || (activeBuildingId && !selectedLabel ? `선택된 매물: ${activeBuildingId}` : "")}
        </div>

        {/* ── Fixed Topbar (Streamlined 52px single-row on compact IM mobile editor) ── */}
        <header
          ref={topbarRef}
          data-testid="workspace-topbar"
          data-collapse-tier={topbarCollapseTier}
          data-streamlined-mobile={isStreamlinedImMobile ? "true" : "false"}
          className={
            isStreamlinedImMobile
              ? "sticky top-0 lg:relative min-h-[calc(52px+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] shrink-0 bg-[#E9EEF5] px-[8px] flex items-center justify-between gap-[4px] z-30"
              : "sticky top-0 lg:relative min-h-[calc(48px+env(safe-area-inset-top,0px))] sm:min-h-[calc(3.5rem+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] shrink-0 bg-[#E9EEF5] px-2.5 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-2 z-30"
          }
        >
          {isStreamlinedImMobile && compactStepNav ? (
            (() => {
              const stepIdx = Math.max(
                0,
                compactStepNav.steps.findIndex((s) => s.key === compactStepNav.activeKey),
              );
              const activeStep = compactStepNav.steps[stepIdx] ?? compactStepNav.steps[0];
              const compactSaveText =
                saveState === "error"
                  ? "미저장"
                  : saveState === "conflict"
                    ? "충돌"
                    : saveState === "offline"
                      ? "오프라인"
                      : saveState === "saving"
                        ? "저장 중"
                        : saveState === "dirty"
                          ? "수정됨"
                          : saveState === "saved"
                            ? "저장됨 ✓"
                            : "자동저장";
              return (
                <div className="flex items-center justify-between gap-[4px] w-full min-w-0">
                  {!isEmptyCollection && (
                    <button
                      type="button"
                      data-testid="workspace-mobile-back-to-list-btn"
                      aria-label="보유 제안서 목록으로 돌아가기"
                      onClick={handleMobileBackToList}
                      className="min-h-[44px] px-[8px] rounded-[8px] border border-[#CBD5E1] bg-white hover:bg-slate-50 text-[14px] font-bold text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      목록
                    </button>
                  )}

                  <button
                    ref={stepSwitcherBtnRef}
                    type="button"
                    data-testid="im-compact-step-switcher-btn"
                    aria-haspopup="menu"
                    aria-expanded={isStepSwitcherOpen}
                    aria-controls="im-compact-step-switcher-menu"
                    aria-label={`${selectedLabel || "제안서"} · ${activeStep?.shortLabel ?? ""} ${stepIdx + 1}/${compactStepNav.steps.length}단계 전환`}
                    onClick={() => {
                      setIsTopbarMenuOpen(false);
                      setIsStepSwitcherOpen((prev) => !prev);
                    }}
                    className="min-h-[44px] px-[8px] rounded-[8px] border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-slate-100 text-[14px] font-extrabold text-[#0F172A] min-w-0 truncate flex items-center justify-center gap-[4px] cursor-pointer"
                  >
                    <span className="truncate">
                      {activeStep?.shortLabel ?? ""}
                    </span>
                    <span className="shrink-0 tabular-nums text-[#475569]">
                      {" "}
                      {stepIdx + 1}/{compactStepNav.steps.length}
                    </span>
                    <span className="shrink-0" aria-hidden="true">{isStepSwitcherOpen ? "▴" : "▾"}</span>
                  </button>

                  <div
                    data-testid="workspace-save-status"
                    data-save-state={saveState}
                    role="status"
                    aria-live="polite"
                    className={
                      saveState === "error" || saveState === "conflict"
                        ? `min-h-[32px] px-[6px] py-[4px] rounded-[6px] border text-sm font-bold whitespace-nowrap shrink-0 flex items-center ${saveTone}`
                        : "min-h-[32px] px-1 py-1 text-sm font-semibold text-[#475569] whitespace-nowrap shrink-0 flex items-center"
                    }
                  >
                    <span>{compactSaveText}</span>
                  </div>

                  <button
                    ref={topbarOverflowMenuBtnRef}
                    type="button"
                    data-testid="workspace-topbar-menu-btn"
                    aria-label="메뉴 및 글자 크기 설정"
                    aria-haspopup="menu"
                    aria-expanded={isTopbarMenuOpen}
                    aria-controls="workspace-topbar-overflow-menu"
                    onClick={() => {
                      setIsStepSwitcherOpen(false);
                      handleTopbarMenuBtnClick();
                    }}
                    onKeyDown={handleTopbarMenuBtnKeyDown}
                    className="min-h-[44px] min-w-[44px] px-[8px] rounded-[8px] border border-[#CBD5E1] bg-white hover:bg-slate-50 text-[14px] font-bold text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center justify-center"
                  >
                    더보기
                  </button>
                </div>
              );
            })()
          ) : topbarCollapseTier === 2 ? (
            <div className="flex items-center justify-between gap-1.5 w-full min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                <Link
                  href="/broker"
                  prefetch={false}
                  data-testid="workspace-mobile-home-pill"
                  className="inline-flex items-center rounded-full bg-[#0F172A] px-2.5 py-1.5 min-h-[44px] text-sm font-extrabold text-white whitespace-nowrap shrink-0"
                >
                  <span>홈</span>
                </Link>
                <Link
                  href={WORKSPACE_IDENTITY[workspace === "common" ? "dealcards" : workspace]?.href || "/broker"}
                  prefetch={false}
                  data-testid={`workspace-nav-${workspace}`}
                  aria-current="page"
                  className="inline-flex items-center px-2 py-1.5 min-h-[44px] rounded-md bg-slate-100 border border-[#CBD5E1] text-sm font-bold text-[#0F172A] whitespace-nowrap shrink-0"
                >
                  <span>
                    {workspace !== "common"
                      ? WORKSPACE_IDENTITY[workspace]?.label || resolvedEditorTitle
                      : resolvedEditorTitle}
                  </span>
                </Link>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <MobileFontScaleButton compact />
                <button
                  ref={topbarOverflowMenuBtnRef}
                  type="button"
                  data-testid="workspace-topbar-menu-btn"
                  aria-haspopup="menu"
                  aria-expanded={isTopbarMenuOpen}
                  aria-controls="workspace-topbar-overflow-menu"
                  onClick={handleTopbarMenuBtnClick}
                  onKeyDown={handleTopbarMenuBtnKeyDown}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[44px] min-w-[44px] rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 text-sm font-bold text-[#0F172A] shrink-0 cursor-pointer whitespace-nowrap"
                >
                  {isTopbarMenuOpen ? <X className="h-4 w-4" aria-hidden="true" /> : <Menu className="h-4 w-4" aria-hidden="true" />}
                  <span>메뉴</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex sm:hidden items-center gap-1.5 min-w-0 shrink-0">
                <Link
                  href="/broker"
                  prefetch={false}
                  data-testid="workspace-mobile-home-pill"
                  className="inline-flex items-center rounded-full bg-[#0F172A] px-3 py-1.5 min-h-[40px] text-sm font-extrabold text-white whitespace-nowrap shrink-0"
                >
                  <span>크리딜</span>
                </Link>
              </div>
              <nav
                aria-label="작업공간 메뉴"
                className="hidden sm:flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar min-w-0 flex-1 max-w-fit"
              >
                <Link
                  href="/broker"
                  prefetch={false}
                  data-testid="workspace-nav-home"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0F172A] px-3.5 py-1.5 min-h-[40px] text-sm font-extrabold text-white whitespace-nowrap shrink-0 mr-1"
                >
                  <span>크리딜</span>
                </Link>
                {WS_TOPBAR_LINKS.map((link) => {
                  const isActive = isTopbarLinkActive(link);
                  const badge = effectiveBadges[link.id as "dealcards" | "im" | "magazine" | "inbox"];

                  const activeClass = WORKSPACE_IDENTITY[link.id as WorkspaceServiceId].activePillClass;

                  const linkHref =
                    link.id === "inbox" && badge && badge > 0
                      ? "/broker/w/inbox?filter=todo"
                      : link.href;

                  return (
                    <Link
                      key={link.id}
                      href={linkHref}
                      prefetch={false}
                      data-testid={`workspace-nav-${link.id}`}
                      data-active-pill={isActive ? "true" : undefined}
                      data-pastel-pill={isActive ? "true" : undefined}
                      aria-current={isActive ? "page" : undefined}
                      className={`relative px-2.5 sm:px-3.5 py-1.5 min-h-[44px] rounded-full text-sm sm:text-base font-bold flex items-center gap-1 sm:gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                        isActive
                          ? activeClass
                          : "text-[#475569] hover:text-[#0F172A] hover:bg-white/75"
                      }`}
                    >
                      {link.label}
                      {badge && badge > 0 ? (
                        <span
                          data-testid={`workspace-nav-badge-${link.id}`}
                          aria-label={`처리할 일 ${badge}건`}
                          className="min-w-[22px] h-5 sm:h-6 px-1.5 rounded-full bg-[#E11D48] text-white text-sm font-bold flex items-center justify-center"
                        >
                          {badge > 99 ? "99+" : badge}
                        </span>
                      ) : link.id === "inbox" && navBadges?.inbox === undefined && inboxPendingStatus === "error" ? (
                        <span
                          data-testid="workspace-nav-badge-inbox-error"
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            loadInboxPending();
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              e.stopPropagation();
                              loadInboxPending();
                            }
                          }}
                          title="요청 수를 확인하지 못했습니다 · 눌러서 다시 불러오기"
                          className="px-1.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-950 text-sm font-bold"
                        >
                          확인 불가
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </nav>

              {/* Right tools / indicators */}
              <div className="flex items-center gap-1 sm:gap-2 shrink-0 min-w-0 ml-auto sm:ml-0 pr-0.5">
                {topbarCollapseTier === 1 ? (
                  <button
                    ref={topbarOverflowMenuBtnRef}
                    type="button"
                    data-testid="workspace-topbar-menu-btn"
                    aria-label="메뉴 및 글자 크기 설정"
                    aria-haspopup="menu"
                    aria-expanded={isTopbarMenuOpen}
                    aria-controls="workspace-topbar-overflow-menu"
                    onClick={handleTopbarMenuBtnClick}
                    onKeyDown={handleTopbarMenuBtnKeyDown}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[53px] min-w-[53px] rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 text-sm font-bold text-[#0F172A] shrink-0 cursor-pointer"
                  >
                    <Menu className="h-4 w-4" aria-hidden="true" />
                    <span>설정·메뉴</span>
                  </button>
                ) : (
                  <>
                    <MobileFontScaleButton />

                    <FontScaleToggle
                      variant="stepper"
                      className="hidden xl:inline-flex items-center ios-segmented-track bg-slate-100 p-[3px] rounded-md overflow-hidden border border-[#CBD5E1] gap-0.5 shrink-0"
                    />

                    <WorkspaceHelpButton workspace={workspace as HelpWorkspaceKey} />

                    <Link
                      href="/broker/profile"
                      prefetch={false}
                      data-testid="workspace-nav-profile"
                      className="inline-flex items-center gap-1 sm:gap-1.5 px-3 py-1.5 min-h-[44px] rounded-full bg-white hover:bg-[#F8FAFC] text-sm font-bold text-[#0F172A] shadow-[0_2px_8px_rgba(15,23,42,0.05)] transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>설정</span>
                    </Link>
                  </>
                )}
              </div>
            </>
          )}
        </header>

      {/* ── 3-Column Workspace Body ── */}
      <div
        ref={workspaceBodyRef}
        data-testid="workspace-body"
        inert={isTopbarMenuOpen || undefined}
        aria-hidden={isTopbarMenuOpen || undefined}
        className={`flex-1 flex lg:overflow-hidden relative ${
          isTopbarMenuOpen ? "pointer-events-none select-none" : ""
        }`}
        style={
          {
            "--ws-list-w": `${listColWidth}px`,
            "--ws-preview-w": `${previewColWidth}px`,
          } as React.CSSProperties
        }
      >
        {/* ── Column 1: 목록 ── */}
        <aside
          data-testid="workspace-col-list"
          data-col-width={isRailCollapsed ? 72 : listColWidth}
          inert={(isPreviewDrawerOpen && viewportMetrics.width >= 1024 && viewportMetrics.width < 1280) || undefined}
          aria-hidden={(isPreviewDrawerOpen && viewportMetrics.width >= 1024 && viewportMetrics.width < 1280) || undefined}
          className={`shrink-0 border-r border-[#CBD5E1] bg-white flex flex-col ${
            activeResizer ? "" : "transition-colors duration-200"
          } z-20 ${
            isEmptyCollection && mobileView !== "list"
              ? "hidden"
              : mobileView !== "list"
              ? "hidden lg:flex"
              : "flex w-full pb-16 lg:pb-0"
          } ${
            isRailCollapsed
              ? "lg:w-[72px]"
              : "lg:w-[var(--ws-list-w)]"
          }`}
        >
          {/* List Header */}
          <div className="min-h-[52px] border-b border-[#CBD5E1] px-4 flex items-center justify-between gap-2 shrink-0 bg-white">
            <h2
              ref={listHeadingRef}
              tabIndex={-1}
              className={`text-lg font-bold text-[#0F172A] tracking-tight whitespace-nowrap truncate focus:outline-none ${
                isRailCollapsed ? "lg:hidden" : ""
              }`}
            >
              {listTitle}
            </h2>
            <button
              type="button"
              onClick={() => {
                const nextCollapsed = !isRailCollapsed;
                setIsRailCollapsed(nextCollapsed);
                if (!nextCollapsed) {
                  notifyLeftRailExpanded();
                }
              }}
              data-testid="workspace-rail-toggle"
              aria-expanded={!isRailCollapsed}
              aria-label={isRailCollapsed ? "목록 펼치기" : "목록 접기 (레일)"}
              className="hidden lg:flex items-center justify-center min-w-[44px] min-h-[44px] rounded-md hover:bg-slate-100 text-[#334155] text-base font-semibold transition-colors cursor-pointer ml-auto"
              title={isRailCollapsed ? "목록 펼치기" : "목록 접기"}
            >
              {isRailCollapsed ? "▶" : "◀"}
            </button>
          </div>

          {isRailCollapsed && (
            <div
              className="hidden lg:flex flex-1 flex-col items-center py-4 gap-2 text-sm font-bold text-[#334155]"
              data-testid="workspace-rail-compact"
            >
              <span className="[writing-mode:vertical-rl] tracking-widest select-none">
                {listTitle}
              </span>
            </div>
          )}
          <div
            ref={listContainerRef}
            className={`lg:flex-1 lg:overflow-y-auto overscroll-y-contain p-3 pb-28 lg:pb-3 ${isRailCollapsed ? "lg:hidden" : ""}`}
          >
            {listSlot}
          </div>
        </aside>

        {!isEmptyCollection && renderResizer("left")}

        {/* ── Column 2: 채우기 ── */}
        <main
          data-testid="workspace-col-editor"
          inert={(isPreviewDrawerOpen && viewportMetrics.width >= 1024 && viewportMetrics.width < 1280) || undefined}
          className={`flex-1 flex flex-col min-w-0 lg:min-w-[420px] bg-transparent lg:overflow-hidden ${
            mobileView === "list"
              ? "hidden lg:flex"
              : mobileView === "preview"
              ? "hidden lg:flex"
              : "flex"
          }`}
        >
          {/* Editor Header — hidden on streamlined IM mobile editor (merged into single 52px topbar) */}
          <div
            data-compact-editor={isCompactEditorLayout ? "true" : "false"}
            className={`${
              isStreamlinedImMobile ? "hidden lg:flex" : "flex"
            } min-h-[44px] sm:min-h-[48px] py-[2px] sm:py-1.5 border-b border-[#CBD5E1] px-2.5 sm:px-5 items-center shrink-0 bg-[#E8EEF5] relative z-20 shadow-[0_1px_2px_rgba(15,23,42,0.03)]`}
          >
            <div className={`w-full ${isEditorFocusExpanded ? "max-w-none" : "max-w-4xl"} mx-auto flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 min-w-0`}>
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                {!isEmptyCollection && !isStreamlinedImMobile && (
                  <button
                    type="button"
                    data-testid="workspace-mobile-back-to-list-btn"
                    onClick={handleMobileBackToList}
                    className="lg:hidden px-2.5 sm:px-3 min-h-[44px] sm:min-h-[48px] rounded-md bg-white border border-[#CBD5E1] text-sm sm:text-base font-semibold text-[#0F172A] hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    ‹ 목록<span className="max-sm:sr-only">으로</span>
                  </button>
                )}
                <h2
                  ref={editorHeadingRef}
                  tabIndex={-1}
                  className={`${
                    !isEmptyCollection ? "max-sm:sr-only " : ""
                  }text-base sm:text-lg font-bold text-[#0F172A] tracking-tight whitespace-nowrap truncate focus:outline-none`}
                >
                  {resolvedEditorTitle}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {isStreamlinedImMobile ? null : hidePassiveSaveStatusPill &&
                saveState !== "error" &&
                saveState !== "conflict" ? null : renderedSaveStatus ? (
                  saveState === "saved" || saveState === "idle" ? (
                    <span
                      data-testid="workspace-save-status"
                      data-save-state={saveState}
                      role="status"
                      aria-live="polite"
                      className="sr-only"
                    >
                      {renderedSaveStatus}
                    </span>
                  ) : (
                    <div
                      data-testid="workspace-save-status"
                      data-save-state={saveState}
                      role="status"
                      aria-live="polite"
                      className={`flex items-center gap-1.5 text-sm font-semibold px-2.5 py-1 border shrink-0 max-w-full ${
                        isCompactEditorLayout
                          ? "rounded whitespace-nowrap"
                          : saveState === "conflict"
                            ? "flex-wrap rounded-md"
                            : "rounded whitespace-nowrap"
                      } ${saveTone}`}
                    >
                      <span className="truncate max-w-full">
                        {isCompactEditorLayout && saveState ? SAVE_STATE_LABELS[saveState] : renderedSaveStatus}
                      </span>
                    </div>
                  )
                ) : (
                  saveState !== undefined &&
                  onManualSync && (
                    <div
                      data-testid="workspace-autosave-ready-pill"
                      className="flex items-center gap-1 text-sm font-semibold px-1 py-1 text-[#475569] whitespace-nowrap shrink-0"
                    >
                      <span>자동 저장</span>
                    </div>
                  )
                )}

                {allowFocusExpand && !isCompactEditorLayout && viewportMetrics.width >= 1024 && (
                  <button
                    type="button"
                    data-testid="workspace-editor-focus-expand-btn"
                    aria-pressed={isEditorFocusExpanded}
                    onClick={handleToggleWideEditor}
                    className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[44px] rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 text-sm font-semibold text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {isEditorFocusExpanded ? "표 기본 너비" : "표 넓게 보기"}
                  </button>
                )}

                {!isCompactEditorLayout && editorHeaderActions && (
                  <div
                    data-testid="ws-editor-header-actions"
                    className={`${
                      !hidePreviewColumn ? "hidden sm:flex" : "flex"
                    } flex-wrap items-center gap-1.5 min-w-0 max-w-full`}
                  >
                    {editorHeaderActions}
                  </div>
                )}

                {!isCompactEditorLayout && onManualSync && (saveState === "error" || saveState === "conflict" || isSyncing) && (
                  <button
                    type="button"
                    data-testid="workspace-manual-sync-btn"
                    disabled={isSyncing}
                    onClick={() => void onManualSync()}
                    title="최신 내용 다시 불러오기"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[44px] rounded-md bg-white hover:bg-slate-50 border border-[#CBD5E1] text-sm font-semibold text-[#0F172A] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${isSyncing ? "animate-spin text-[#1D4ED8]" : "text-[#475569]"}`}
                      aria-hidden="true"
                    />
                    <span>{isSyncing ? "동기화 중..." : "동기화"}</span>
                  </button>
                )}

                {!hidePreviewColumn && (
                <button
                  type="button"
                  data-testid="workspace-editor-preview-drawer-btn"
                  onClick={(e) => {
                    if (isPreviewDrawerOpen) {
                      closePreviewDrawer({ restoreFocus: true });
                    } else {
                      openPreviewDrawer({ triggerEl: e.currentTarget });
                    }
                  }}
                  aria-expanded={isPreviewDrawerOpen}
                  className="hidden lg:inline-flex xl:hidden items-center gap-1 px-3 py-1.5 min-h-[44px] rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 text-sm font-semibold text-[#0F172A] transition-colors cursor-pointer shrink-0"
                >
                  <span>
                    {isPreviewDrawerOpen ? `${previewDrawerLabel} 닫기` : `${previewDrawerLabel} 열기`}
                  </span>
                </button>
                )}

                {!hidePreviewColumn && mobileView === "editor" && !isStreamlinedImMobile && (
                  <div className="lg:hidden flex items-center ios-segmented-track bg-slate-100 p-[3px] rounded-md overflow-hidden border border-[#CBD5E1] shrink-0">
                    <button
                      ref={mobileEditorTabBtnRef}
                      type="button"
                      data-testid="mobile-tab-editor"
                      onClick={() => handleSelectTab("editor")}
                      aria-pressed={true}
                      className="px-3 min-h-[44px] text-sm font-semibold rounded transition-all ios-segmented-pill bg-white text-[#1D4ED8]"
                    >
                      {mobileTabLabels.editor}
                    </button>
                    <button
                      type="button"
                      data-testid="mobile-tab-preview"
                      onClick={() => handleSelectTab("preview")}
                      aria-pressed={false}
                      className="px-3 min-h-[44px] text-sm font-semibold rounded transition-all text-[#334155]"
                    >
                      {mobileTabLabels.preview}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Editor Body (dedicated scroll area below fixed top bar so sticky step tabs never overlap header) */}
          <div
            ref={setEditorScrollNode}
            data-testid="workspace-editor-scroll"
            className="flex-1 min-h-0 lg:overflow-y-auto overscroll-y-contain scroll-pb-24"
          >
            <div
              className={`${
                isStreamlinedImMobile ? "p-[10px] pb-12 space-y-2.5" : "px-3 pt-[4px] pb-6 sm:p-5 sm:pb-8 space-y-2 sm:space-y-3"
              } ${isEditorFocusExpanded ? "max-w-none" : "max-w-4xl"} w-full mx-auto`}
            >
              {(isCompactEditorLayout || isStreamlinedImMobile) &&
                (saveState === "conflict" || saveState === "error") && (
                  <div
                    role="alert"
                    data-testid="workspace-compact-save-alert"
                    className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2.5 text-sm font-bold text-rose-950"
                  >
                    {renderedSaveStatus}
                  </div>
                )}
              {editorSlot || children}
            </div>
          </div>

          {/* Primary action mirror when Column 3 is hidden (<1280px desktop, mobile editor) — flex sibling */}
          {(primaryActionSlot || mobileEditorPrimaryActionSlot) && !isPreviewDrawerOpen && (
            <div
              data-testid="workspace-primary-action-mirror"
              data-keyboard-open={isMobileKeyboardOpen ? "true" : "false"}
              className={`${
                isMobileKeyboardOpen ? "hidden xl:hidden" : "xl:hidden"
              } sticky bottom-0 lg:relative flex-none shrink-0 z-20 border-t border-[#CBD5E1] bg-[#E8EEF5] ${
                isStreamlinedImMobile
                  ? "p-[8px] pb-[max(8px,env(safe-area-inset-bottom))]"
                  : "p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
              }`}
            >
              {isStreamlinedImMobile ? (
                <div className="flex items-center gap-[8px] w-full">
                  {previewSlot && !hideMobilePreviewAction && (
                    <button
                      type="button"
                      data-testid="mobile-tab-preview"
                      aria-pressed={false}
                      onClick={(e) => {
                        drawerTriggerRef.current = e.currentTarget;
                        handleSelectTab("preview");
                      }}
                      className="min-h-[53px] px-[12px] py-[8px] rounded-[10px] border border-[#64748B] bg-white hover:bg-slate-50 text-[15px] font-bold text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      고객 화면 보기
                    </button>
                  )}
                  <div className="flex-1 min-w-0">
                    {mobileEditorPrimaryActionSlot ?? primaryActionSlot}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="flex-1 min-w-0">
                    {mobileEditorPrimaryActionSlot ?? primaryActionSlot}
                  </div>
                </div>
              )}
            </div>
          )}
        </main>

        {!hidePreviewColumn && renderResizer("right")}

        {/* Translucent backdrop behind Column 3 drawer on 1024-1279px (lg only) */}
        {!hidePreviewColumn && isPreviewDrawerOpen && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`${previewDrawerLabel} 서랍 닫기`}
            data-testid="workspace-preview-drawer-backdrop"
            data-modal-backdrop="true"
            onClick={() => closePreviewDrawer({ restoreFocus: true })}
            className="hidden lg:block xl:hidden fixed inset-0 z-30 bg-slate-900/35 backdrop-blur-[1px] border-0 p-0 cursor-default"
          />
        )}

        {/* ── Column 3: 확인하고 보내기 ── */}
        {!hidePreviewColumn && (
        <aside
          ref={previewDrawerAsideRef}
          data-testid="workspace-col-preview"
          data-col-width={previewColWidth}
          className={`shrink-0 border-l border-[#CBD5E1] bg-white flex-col z-20 ${
            isEditorFocusExpanded
              ? "hidden"
              : mobileView === "preview"
              ? isPreviewDrawerOpen
                ? "flex w-full fixed inset-x-0 top-14 bottom-0 lg:left-auto lg:right-0 lg:z-40 lg:w-[var(--ws-preview-w)] lg:shadow-[0_24px_48px_rgba(15,23,42,0.16)] xl:static xl:inset-auto xl:z-auto xl:w-[var(--ws-preview-w)] xl:shadow-none"
                : "flex w-full fixed inset-x-0 top-14 bottom-0 lg:hidden xl:flex xl:static xl:inset-auto xl:w-[var(--ws-preview-w)]"
              : isPreviewDrawerOpen
              ? "hidden lg:flex lg:fixed lg:left-auto lg:right-0 lg:top-14 lg:bottom-0 lg:z-40 lg:w-[var(--ws-preview-w)] lg:shadow-[0_24px_48px_rgba(15,23,42,0.16)] xl:static xl:inset-auto xl:z-auto xl:w-[var(--ws-preview-w)] xl:shadow-none"
              : "hidden xl:flex xl:w-[var(--ws-preview-w)]"
          }`}
        >
          {/* Preview Header */}
          <div className="min-h-[52px] py-1 border-b border-[#CBD5E1] px-3 flex flex-wrap items-center justify-between gap-1.5 shrink-0 bg-white">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                data-testid="mobile-preview-back-btn"
                onClick={handleMobileBackToList}
                className="lg:hidden px-2.5 sm:px-3 min-h-[44px] sm:min-h-[48px] rounded-md bg-white border border-[#CBD5E1] text-sm sm:text-base font-semibold text-[#0F172A] hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                ‹ 목록으로
              </button>
              <h2
                ref={previewDrawerHeadingRef}
                tabIndex={-1}
                className={`${
                  previewTabSlot ? "xl:sr-only text-sm" : "text-base sm:text-lg"
                } font-bold text-[#0F172A] tracking-tight whitespace-nowrap focus:outline-none`}
              >
                {previewTitle}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
              {previewTabSlot}
              {isPreviewDrawerOpen && (
                <button
                  type="button"
                  data-testid="workspace-preview-drawer-close-btn"
                  onClick={() => closePreviewDrawer({ restoreFocus: true })}
                  aria-label={`${previewDrawerLabel} 닫기`}
                  className="hidden lg:inline-flex xl:hidden px-2.5 min-h-[44px] items-center justify-center rounded-md bg-white border border-[#CBD5E1] text-[#0F172A] text-sm font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  ✕ 닫기
                </button>
              )}
              {mobileView === "preview" && (
                <div className="lg:hidden flex items-center ios-segmented-track bg-slate-100 p-[3px] rounded-md overflow-hidden border border-[#CBD5E1] shrink-0">
                  <button
                    type="button"
                    data-testid="mobile-tab-editor"
                    onClick={() => handleSelectTab("editor")}
                    aria-pressed={false}
                    className="px-3 min-h-[44px] text-sm font-semibold rounded transition-all text-[#334155]"
                  >
                    {mobileTabLabels.editor}
                  </button>
                  <button
                    type="button"
                    data-testid="mobile-tab-preview"
                    onClick={() => handleSelectTab("preview")}
                    aria-pressed={true}
                    className="px-3 min-h-[44px] text-sm font-semibold rounded transition-all ios-segmented-pill bg-white text-[#1D4ED8]"
                  >
                    {mobileTabLabels.preview}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Real Preview Content (single scroll container) */}
          <div
            ref={previewScrollRef}
            data-testid="workspace-preview-scroll"
            className="flex-1 overflow-y-auto p-3 pb-28 lg:pb-3 bg-[#F1F5F9]"
          >
            {previewSlot}
          </div>

          {/* Primary Action Button (The sole primary button on screen: 56px) */}
          {primaryActionSlot && (
            <div
              data-testid="workspace-primary-action-container"
              className="p-3 border-t border-[#CBD5E1] bg-white shrink-0"
            >
              {primaryActionSlot}
            </div>
          )}
        </aside>
        )}
      </div>

        {/* ── Mobile 5-Tab Bottom Navigation (<1024px) ── */}
        <div
          data-testid="workspace-bottom-nav-slot"
          inert={isTopbarMenuOpen || undefined}
          aria-hidden={isTopbarMenuOpen || undefined}
          className={isTopbarMenuOpen ? "pointer-events-none" : undefined}
        >
          <WorkspaceBottomNav
            tabs={bottomTabs}
            activeTabId={workspace}
            hideOnDetail={
              isStreamlinedImMobile ||
              isMobileKeyboardOpen ||
              mobileView !== "list"
            }
          />
        </div>

        {/* ── Compact Step Switcher Layer (Streamlined IM mobile editor) ── */}
        {isStreamlinedImMobile && isStepSwitcherOpen && compactStepNav && (
          <div
            data-testid="im-compact-step-switcher-layer"
            className="fixed inset-0 z-[80]"
          >
            <div
              data-testid="im-compact-step-switcher-backdrop"
              aria-hidden="true"
              onClick={() => {
                setIsStepSwitcherOpen(false);
                stepSwitcherBtnRef.current?.focus({ preventScroll: true });
              }}
              className="fixed inset-0 z-[80] bg-slate-900/20 backdrop-blur-[1px]"
            />
            <div
              id="im-compact-step-switcher-menu"
              role="menu"
              data-testid="im-compact-step-switcher-menu"
              aria-label="작성 단계 이동"
              className="fixed left-2 right-2 top-[56px] z-[81] max-w-md mx-auto rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xl space-y-1.5"
            >
              {selectedLabel && (
                <div className="px-2.5 py-1.5 border-b border-[#CBD5E1] text-sm font-extrabold text-[#0F172A] break-keep">
                  {selectedLabel}
                </div>
              )}
              <div className="space-y-1">
                {compactStepNav.steps.map((step) => {
                  const active = step.key === compactStepNav.activeKey;
                  return (
                    <button
                      key={step.key}
                      type="button"
                      role="menuitem"
                      data-testid={`im-compact-step-option-${step.key}`}
                      aria-current={active ? "step" : undefined}
                      onClick={() => {
                        setIsStepSwitcherOpen(false);
                        compactStepNav.onSelectStep(step.key);
                      }}
                      className={`w-full min-h-[48px] px-3 py-2 rounded-[10px] text-left text-[15px] font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        active
                          ? "bg-[#EFF6FF] border border-[#1E40AF] text-[#1E40AF]"
                          : "border border-transparent text-[#0F172A] hover:bg-slate-100"
                      }`}
                    >
                      <span>{step.label}</span>
                      <span className="text-sm font-bold shrink-0">
                        {active ? "현재 단계" : step.done ? "✓ 완료" : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ── Top-Level Overflow Menu Layer (UX-01: outside <header> z-30 stacking context) ── */}
        {isTopbarMenuOpen && (
          <div
            data-testid="workspace-topbar-menu-layer"
            className="fixed inset-0 z-[80]"
          >
            <div
              data-testid="workspace-topbar-menu-backdrop"
              data-modal-backdrop="true"
              aria-hidden="true"
              onPointerDown={(e) => {
                e.stopPropagation();
              }}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onTouchStart={(e) => {
                e.stopPropagation();
              }}
              onWheel={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                closeTopbarMenu({ restoreFocus: true });
              }}
              className="fixed inset-0 z-[80] bg-slate-900/20 backdrop-blur-[1px] touch-none select-none"
            />
            <div
              ref={topbarOverflowMenuRef}
              id="workspace-topbar-overflow-menu"
              role="menu"
              data-testid="workspace-topbar-overflow-menu"
              aria-label="전체 메뉴 및 설정"
              className="fixed right-2.5 top-[calc(3.5rem+env(safe-area-inset-top,0px))] mt-1.5 z-[81] w-72 max-w-[calc(100vw-20px)] max-h-[calc(100dvh-4.25rem-env(safe-area-inset-top,0px))] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-2 shadow-xl space-y-1.5"
            >
              {isStreamlinedImMobile && (
                <div
                  data-testid="workspace-overflow-top-font-scale"
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-1.5"
                >
                  <span className="text-sm font-bold text-[#0F172A] whitespace-nowrap">글자 크기</span>
                  <MobileFontScaleButton />
                </div>
              )}
              <div className="space-y-1">
                {WS_TOPBAR_LINKS.map((link) => {
                  const isActive = isTopbarLinkActive(link);
                  const badge =
                    effectiveBadges[link.id as "dealcards" | "im" | "magazine" | "inbox"];
                  const linkHref =
                    link.id === "inbox" && badge && badge > 0
                      ? "/broker/w/inbox?filter=todo"
                      : link.href;
                  return (
                    <Link
                      key={link.id}
                      href={linkHref}
                      prefetch={false}
                      role="menuitem"
                      data-testid={`workspace-overflow-nav-${link.id}`}
                      data-active={isActive ? "true" : undefined}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() =>
                        closeTopbarMenu({
                          restoreFocus: false,
                          focusDestinationHeading: true,
                        })
                      }
                      className={`flex items-center justify-between gap-2 min-h-[53px] min-w-[53px] rounded-md px-3 py-2 text-sm font-bold transition-colors ${
                        isActive
                          ? "bg-[#EFF6FF] border border-[#93C5FD] text-[#1E3A8A]"
                          : "border border-transparent text-[#0F172A] hover:bg-slate-100"
                      }`}
                    >
                      <span className="truncate">{link.label}</span>
                      <span className="inline-flex items-center gap-1.5 shrink-0">
                        {isActive && (
                          <span
                            data-testid={`workspace-overflow-active-${link.id}`}
                            className="inline-flex items-center gap-0.5 rounded-full bg-[#DBEAFE] px-2 py-0.5 text-sm font-extrabold text-[#1E3A8A]"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>현재</span>
                          </span>
                        )}
                        {badge && badge > 0 ? (
                          <span
                            data-testid={`workspace-overflow-badge-${link.id}`}
                            aria-label={`처리할 일 ${badge}건`}
                            className="px-2 py-0.5 rounded-full bg-[#881337] text-white text-sm font-extrabold"
                          >
                            {badge > 99 ? "99+" : badge}
                          </span>
                        ) : null}
                      </span>
                    </Link>
                  );
                })}
              </div>
              {compactOverflowActions && (
                <div
                  data-testid="workspace-overflow-extra-actions"
                  className="border-t border-slate-200 pt-2 space-y-1.5"
                  onClick={(e) => {
                    const target = e.target as HTMLElement | null;
                    if (target?.closest('[data-close-overflow-menu="true"]')) {
                      window.setTimeout(() => {
                        closeTopbarMenu({ restoreFocus: false });
                      }, 0);
                    }
                  }}
                >
                  {compactOverflowActions}
                </div>
              )}
              <div className="border-t border-slate-200 pt-2 flex flex-wrap items-center gap-1.5">
                {!isStreamlinedImMobile && <MobileFontScaleButton />}
                <WorkspaceHelpButton workspace={workspace as HelpWorkspaceKey} />
                <Link
                  href="/broker/profile"
                  prefetch={false}
                  role="menuitem"
                  data-testid="workspace-overflow-nav-profile"
                  onClick={() =>
                    closeTopbarMenu({
                      restoreFocus: false,
                      focusDestinationHeading: true,
                    })
                  }
                  className="inline-flex min-h-[53px] min-w-[53px] items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-[#0F172A] hover:bg-slate-50"
                >
                  내 프로필
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* ── In-App QA Pin Widget (?qa=1 검수 세션에서만 표시) ── */}
        <QaFeedbackPinWidget workspace={workspace} />
      </div>
    </EnsureUndoToastProvider>
  );
}

export default WorkspaceShell;
