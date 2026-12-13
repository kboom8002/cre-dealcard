"use client";

import React, { useState, useEffect, useCallback, useRef, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { WorkspaceBottomNav, DEFAULT_WORKSPACE_TABS } from "./WorkspaceBottomNav";
import { SAVE_STATE_LABELS, formatRelativeKo, type HonestSaveState } from "@/lib/ux/lexicon";
import { WORKSPACE_IDENTITY, type WorkspaceServiceId } from "@/lib/ux/workspace-identity";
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
  compact: "표준 글씨",
  normal: "큰글씨",
  large: "더 크게",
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

function MobileFontScaleButton() {
  const fontScale = useSyncExternalStore(
    subscribeFontScale,
    getFontScaleSnapshot,
    getFontScaleServerSnapshot,
  );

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
  }, []);

  const handleCycleFontScale = useCallback(() => {
    const idx = FONT_SCALE_ORDER.indexOf(fontScale);
    const nextScale = FONT_SCALE_ORDER[(idx + 1) % FONT_SCALE_ORDER.length];
    applyAndPersistFontScale(nextScale);
  }, [fontScale]);

  const currentLabel = FONT_SCALE_LABELS[fontScale];

  return (
    <button
      type="button"
      onClick={handleCycleFontScale}
      data-testid="workspace-mobile-font-scale-btn"
      data-font-scale={fontScale}
      aria-label={`글자 크기 조절 (현재: ${currentLabel})`}
      title={`글자 크기 조절 (현재: ${currentLabel})`}
      className="xl:hidden inline-flex items-center justify-center gap-0.5 px-2 py-1.5 min-h-[44px] min-w-[44px] rounded-xl ios-glass-pill bg-white/78 hover:bg-white/95 border border-slate-900/[0.08] text-sm font-bold text-[#1D1D1F] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(15,23,42,0.04)] transition-all cursor-pointer whitespace-nowrap shrink-0"
    >
      <span>글씨: {currentLabel}</span>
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
  workspace: "dealcards" | "im" | "magazine" | "inbox" | "common";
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
  /** Human-readable label of the selection (announced to screen readers instead of internal IDs) */
  selectedLabel?: string;
  /** Callback when user changes selection */
  onBuildingSelect?: (buildingId: string) => void;
  /** Count badges on top/bottom nav (e.g. { inbox: 3 } = 처리할 자료 요청 3건) */
  navBadges?: Partial<Record<"dealcards" | "im" | "magazine" | "inbox", number>>;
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
  /** Children fallback if editorSlot is omitted */
  children?: React.ReactNode;
}

export const WS_TOPBAR_LINKS = [
  { id: "home", label: "🏠 홈", href: "/broker" },
  { id: "magazine", label: WORKSPACE_IDENTITY.magazine.topbarLabel, href: WORKSPACE_IDENTITY.magazine.href },
  { id: "dealcards", label: WORKSPACE_IDENTITY.dealcards.topbarLabel, href: WORKSPACE_IDENTITY.dealcards.href },
  { id: "im", label: WORKSPACE_IDENTITY.im.topbarLabel, href: WORKSPACE_IDENTITY.im.href },
  { id: "inbox", label: WORKSPACE_IDENTITY.inbox.topbarLabel, href: WORKSPACE_IDENTITY.inbox.href },
] as const;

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
  common: "내용 입력",
};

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
  onResolveConflict,
  onManualSync,
  isSyncing = false,
  previewTabSlot,
  editorHeaderActions,
  selectedBuildingId,
  selectedLabel,
  onBuildingSelect,
  navBadges,
  mobileTabLabels = { editor: "입력", preview: "미리보기" },
  previewDrawerLabel = "미리보기",
  mobileStartOnList = false,
  defaultRailCollapsed = false,
  isEmptyCollection = false,
  allowFocusExpand = false,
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
              {onResolveConflict && (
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
  const [isRailCollapsed, setIsRailCollapsed] = useState(
    () => Boolean(defaultRailCollapsed) || currentFontScale === "xlarge",
  );
  useEffect(() => {
    setIsRailCollapsed(Boolean(defaultRailCollapsed) || currentFontScale === "xlarge");
  }, [defaultRailCollapsed, currentFontScale]);
  const [isListDrawerOpen, setIsListDrawerOpen] = useState(false);
  const [isPreviewDrawerOpen, setIsPreviewDrawerOpen] = useState(false);
  const [hasSelectedFromList, setHasSelectedFromList] = useState(false);
  const [mobileOverride, setMobileOverride] = useState<{
    key: string;
    view: "list" | "editor" | "preview";
  } | null>(null);
  const [eventAnnouncement, setEventAnnouncement] = useState("");
  const [isMobileKeyboardOpen, setIsMobileKeyboardOpen] = useState(false);

  // Mobile virtual keyboard detection via visualViewport + editable element focus
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const isEditableTarget = (el: Element | null): boolean => {
      if (!el || !(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") {
        const inputType = (el as HTMLInputElement).type?.toLowerCase();
        return !["checkbox", "radio", "button", "submit", "file", "range"].includes(inputType);
      }
      return el.isContentEditable;
    };

    let blurTimer: ReturnType<typeof setTimeout> | null = null;
    const syncKeyboardState = () => {
      if (blurTimer) {
        clearTimeout(blurTimer);
        blurTimer = null;
      }
      const narrowViewport = window.innerWidth < 1024;
      if (!narrowViewport) {
        setIsMobileKeyboardOpen(false);
        return;
      }
      const activeEl = document.activeElement;
      const inEditorBody = Boolean(
        activeEl?.closest('[data-testid="workspace-col-editor"]')
      );
      const focusedEditable = isEditableTarget(activeEl) && inEditorBody;
      const vv = window.visualViewport;
      const heightShrunk = vv ? vv.height < window.innerHeight * 0.8 : false;
      setIsMobileKeyboardOpen(Boolean(focusedEditable || (isEditableTarget(activeEl) && heightShrunk)));
    };
    const handleFocusOut = () => {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(syncKeyboardState, 80);
    };

    const vv = window.visualViewport;
    vv?.addEventListener("resize", syncKeyboardState);
    document.addEventListener("focusin", syncKeyboardState);
    document.addEventListener("focusout", handleFocusOut);
    return () => {
      if (blurTimer) clearTimeout(blurTimer);
      vv?.removeEventListener("resize", syncKeyboardState);
      document.removeEventListener("focusin", syncKeyboardState);
      document.removeEventListener("focusout", handleFocusOut);
    };
  }, []);

  const routeSyncKey = `${activeBuildingId ?? ""}|${queryMemoId ?? ""}|${rawQueryTab ?? ""}|${
    mobileStartOnList ? "1" : "0"
  }|${isEmptyCollection ? "empty" : "has"}`;

  const derivedMobileView: "list" | "editor" | "preview" = (() => {
    if (rawQueryTab === "list" && !hasSelectedFromList) return "list";
    if (rawQueryTab === "rentroll-deck") return "preview";
    if (activeBuildingId || queryMemoId) {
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

  const mobileView: "list" | "editor" | "preview" =
    mobileOverride && mobileOverride.key === routeSyncKey
      ? mobileOverride.view
      : derivedMobileView;

  const derivedSelectionAnnouncement = activeBuildingId
    ? selectedLabel
      ? `선택: ${selectedLabel}`
      : `선택된 매물: ${activeBuildingId}`
    : "";
  const ariaAnnouncement = eventAnnouncement || derivedSelectionAnnouncement;

  // Preview drawer state is managed via workspace:open-preview event and editor header toggle.

  // Close <1280px preview drawer on Escape or when viewport widens to >=1280px (xl)
  useEffect(() => {
    if (!isPreviewDrawerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsPreviewDrawerOpen(false);
      }
    };
    const handleResize = () => {
      if (window.innerWidth >= 1280) {
        setIsPreviewDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [isPreviewDrawerOpen]);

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
      }
      const startWidth = side === "left" ? listColWidth : previewColWidth;
      dragStateRef.current = {
        side,
        startX: e.clientX,
        startWidth,
      };
      setActiveResizer(side);
    },
    [isRailCollapsed, listColWidth, previewColWidth]
  );

  const handleResetColumnWidth = useCallback(
    (side: "left" | "right") => {
      if (side === "left") {
        setIsRailCollapsed(false);
        setListColWidth(DEFAULT_LIST_WIDTH);
        persistColumnWidths(DEFAULT_LIST_WIDTH, previewColWidth);
      } else {
        setPreviewColWidth(DEFAULT_PREVIEW_WIDTH);
        persistColumnWidths(listColWidth, DEFAULT_PREVIEW_WIDTH);
      }
    },
    [listColWidth, previewColWidth, persistColumnWidths]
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
        setListColWidth(next);
        persistColumnWidths(next, previewColWidth);
      } else {
        // 오른쪽 손잡이를 오른쪽으로 옮기면 3열이 좁아진다
        const next = clampPreview(previewColWidth - dir * step);
        setPreviewColWidth(next);
        persistColumnWidths(listColWidth, next);
      }
    },
    [listColWidth, previewColWidth, persistColumnWidths, handleResetColumnWidth]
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

  const suppressListQueryRef = useRef(false);
  const listClickSearchBeforeRef = useRef("");
  const prevSearchStrRef = useRef(searchParams.toString());
  const listContainerRef = useRef<HTMLDivElement>(null);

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

  // Synchronize tab into query string (WP-P2-06)
  const handleSelectTab = useCallback(
    (tab: "editor" | "preview") => {
      const baseSearch =
        typeof window !== "undefined" && window.location.search
          ? window.location.search
          : searchParams.toString();
      const params = new URLSearchParams(baseSearch);
      if (params.has("buildingId")) {
        params.delete("id");
      }
      params.set("tab", tab);
      router.replace(`${pathname}?${params.toString()}`);
      setHasSelectedFromList(true);
      setMobileOverride({ key: routeSyncKey, view: tab });
      if (tab === "editor") {
        setIsPreviewDrawerOpen(false);
      }
    },
    [searchParams, pathname, router, routeSyncKey]
  );

  // Sync mobile preview tab & lg overlay drawer when children dispatch workspace:open-preview / workspace:focus-editor
  useEffect(() => {
    const handleOpenPreview = (event: Event) => {
      const customEvent = event as CustomEvent<
        { includeMobile?: boolean; focusSelector?: string } | undefined
      >;
      const includeMobile = customEvent.detail?.includeMobile !== false;
      const focusSelector = customEvent.detail?.focusSelector;
      if (typeof window !== "undefined" && window.innerWidth < 1024 && includeMobile) {
        handleSelectTab("preview");
      }
      setIsPreviewDrawerOpen(true);
      if (focusSelector && typeof window !== "undefined" && typeof document !== "undefined") {
        const focusTarget = () => {
          const targetEl = document.querySelector<HTMLElement>(focusSelector);
          if (targetEl) {
            targetEl.scrollIntoView?.({ behavior: "smooth", block: "center" });
            targetEl.focus({ preventScroll: false });
          }
        };
        if (typeof window.requestAnimationFrame === "function") {
          window.requestAnimationFrame(() => window.requestAnimationFrame(focusTarget));
        } else {
          setTimeout(focusTarget, 20);
        }
      }
    };
    const handleFocusEditor = (event: Event) => {
      const detail = (event as CustomEvent<{ unitId?: string }> | undefined)?.detail;
      if (detail?.unitId === "ib-unit-history") {
        return;
      }
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        handleSelectTab("editor");
      }
      setIsPreviewDrawerOpen(false);
    };
    window.addEventListener("workspace:open-preview", handleOpenPreview);
    window.addEventListener("workspace:focus-editor", handleFocusEditor);
    return () => {
      window.removeEventListener("workspace:open-preview", handleOpenPreview);
      window.removeEventListener("workspace:focus-editor", handleFocusEditor);
    };
  }, [handleSelectTab]);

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
        '[data-testid^="dealcard-item-"], [data-testid^="unconverted-memo-item-"], [data-testid^="im-item-"], [data-testid^="inbox-thread-"], [data-testid^="inbox-item-"], [data-testid="inbox-todo-card"], [data-testid^="issue-card-"], [data-testid^="mag-issue-"], [data-testid^="magazine-edition-item-"], [data-testid="workspace-new-dealcard-btn"], [data-testid="im-create-new-btn"], [data-testid="new-issue-btn"], [data-testid="new-newsletter-btn"]'
      );
      if (!matchedItem) return;

      suppressListQueryRef.current = true;
      setHasSelectedFromList(true);
      setMobileOverride({ key: routeSyncKey, view: "editor" });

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
        router.replace(`${pathname}?${liveParams.toString()}`);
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
        handleSelectTab("editor");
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
        className="flex flex-col h-[100dvh] bg-[#F1F5F9] text-[#0F172A] overflow-hidden"
      >
        {/* ── Aria Live Announcement Region ── */}
        <div className="sr-only" role="status" aria-live="polite">
          {ariaAnnouncement || (activeBuildingId && !selectedLabel ? `선택된 매물: ${activeBuildingId}` : "")}
        </div>

        {/* ── Fixed 56px Topbar ── */}
        <header
          data-testid="workspace-topbar"
          className="h-14 shrink-0 bg-white border-b border-[#CBD5E1] px-2.5 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-2 z-30 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        >
          <nav
            aria-label="작업공간 메뉴"
            className="hidden sm:flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar min-w-0 flex-1 bg-slate-100 p-1 rounded-lg border border-[#CBD5E1] max-w-fit"
          >
            {WS_TOPBAR_LINKS.map((link) => {
              const isActive =
                link.id === workspace ||
                (link.id === "home" && pathname === "/broker") ||
                (link.id === "magazine" &&
                  (pathname.startsWith("/broker/magazine-editor") ||
                    pathname.startsWith("/broker/w/magazine") ||
                    pathname.startsWith("/broker/w/newsletter"))) ||
                (link.id !== "home" && pathname.startsWith(link.href));
              const badge = link.id !== "home" ? effectiveBadges[link.id as "dealcards" | "im" | "magazine" | "inbox"] : undefined;

              const activeClass =
                link.id === "home"
                  ? "bg-[#1E293B] text-white shadow-xs"
                  : WORKSPACE_IDENTITY[link.id as WorkspaceServiceId].activePillClass;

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
                  data-pastel-pill={isActive && link.id !== "home" ? "true" : undefined}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative px-2.5 sm:px-3.5 py-1.5 min-h-[44px] rounded-md text-sm sm:text-base font-semibold flex items-center gap-1 sm:gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? activeClass
                      : "text-[#334155] hover:text-[#0F172A] hover:bg-white/80"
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
              className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-1.5 min-h-[44px] rounded-md bg-white hover:bg-slate-50 border border-[#CBD5E1] text-sm font-semibold text-[#0F172A] shadow-2xs transition-colors whitespace-nowrap shrink-0"
            >
              <span>내 프로필</span>
            </Link>
          </div>
        </header>

      {/* ── 3-Column Workspace Body ── */}
      <div
        className="flex-1 flex overflow-hidden relative"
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
              className={`text-lg font-bold text-[#0F172A] tracking-tight whitespace-nowrap truncate ${
                isRailCollapsed ? "lg:hidden" : ""
              }`}
            >
              {listTitle}
            </h2>
            <button
              type="button"
              onClick={() => setIsRailCollapsed(!isRailCollapsed)}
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
              className="hidden lg:flex flex-1 flex-col items-center py-4 gap-2 text-sm font-bold text-[#64748B]"
              data-testid="workspace-rail-compact"
            >
              <span className="[writing-mode:vertical-rl] tracking-widest select-none">
                {listTitle}
              </span>
            </div>
          )}
          <div
            ref={listContainerRef}
            className={`flex-1 overflow-y-auto p-3 pb-28 lg:pb-3 ${isRailCollapsed ? "lg:hidden" : ""}`}
          >
            {listSlot}
          </div>
        </aside>

        {!isEmptyCollection && renderResizer("left")}

        {/* ── Column 2: 채우기 ── */}
        <main
          data-testid="workspace-col-editor"
          className={`flex-1 flex flex-col min-w-0 lg:min-w-[420px] bg-transparent overflow-hidden ${
            mobileView === "list"
              ? "hidden lg:flex"
              : mobileView === "preview"
              ? "hidden lg:flex"
              : "flex"
          }`}
        >
          {/* Editor Header — aligned on the exact same max-w-4xl horizontal axis as Editor Body */}
          <div className="min-h-[52px] py-1 border-b border-[#CBD5E1] px-3 sm:px-5 flex items-center shrink-0 bg-white relative z-30 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className={`w-full ${isEditorFocusExpanded ? "max-w-none" : "max-w-4xl"} mx-auto flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 min-w-0`}>
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                {!isEmptyCollection && (
                  <button
                    type="button"
                    data-testid="workspace-mobile-back-to-list-btn"
                    onClick={() => {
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
                      router.replace(`${pathname}?${params.toString()}`);
                    }}
                    className="lg:hidden px-2.5 sm:px-3 min-h-[44px] sm:min-h-[48px] rounded-md bg-white border border-[#CBD5E1] text-sm sm:text-base font-semibold text-[#0F172A] hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    ‹ 목록으로
                  </button>
                )}
                <h2 className="text-base sm:text-lg font-bold text-[#0F172A] tracking-tight whitespace-nowrap truncate">
                  {resolvedEditorTitle}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {renderedSaveStatus ? (
                  <div
                    data-testid="workspace-save-status"
                    data-save-state={saveState}
                    role="status"
                    aria-live="polite"
                    className={`flex items-center gap-1.5 text-sm font-semibold px-2.5 py-1 border shrink-0 ${
                      saveState === "conflict" ? "flex-wrap rounded-md" : "rounded whitespace-nowrap"
                    } ${saveTone}`}
                  >
                    <span className="truncate max-w-[140px] sm:max-w-none">{renderedSaveStatus}</span>
                  </div>
                ) : (
                  saveState !== undefined &&
                  onManualSync && (
                    <div
                      data-testid="workspace-autosave-ready-pill"
                      className="flex items-center gap-1 text-sm font-semibold px-2.5 py-1 rounded border border-slate-900/[0.08] bg-[#767680]/10 text-[#3A3A3C] whitespace-nowrap shrink-0"
                    >
                      <span>자동 저장</span>
                    </div>
                  )
                )}

                {allowFocusExpand && (
                  <button
                    type="button"
                    data-testid="workspace-editor-focus-expand-btn"
                    aria-pressed={isEditorFocusExpanded}
                    onClick={() => setIsEditorFocusExpanded((prev) => !prev)}
                    className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[44px] rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 text-sm font-semibold text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {isEditorFocusExpanded ? "표 기본 너비" : "표 넓게 보기"}
                  </button>
                )}

                {editorHeaderActions && (
                  <div
                    data-testid="ws-editor-header-actions"
                    className="flex items-center gap-1.5 shrink-0"
                  >
                    {editorHeaderActions}
                  </div>
                )}

                {onManualSync && (saveState === "error" || saveState === "conflict" || isSyncing) && (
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

                <button
                  type="button"
                  data-testid="workspace-editor-preview-drawer-btn"
                  onClick={() => setIsPreviewDrawerOpen(!isPreviewDrawerOpen)}
                  aria-expanded={isPreviewDrawerOpen}
                  className="hidden lg:inline-flex xl:hidden items-center gap-1 px-3 py-1.5 min-h-[44px] rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 text-sm font-semibold text-[#0F172A] transition-colors cursor-pointer shrink-0"
                >
                  <span>
                    {isPreviewDrawerOpen ? `${previewDrawerLabel} 닫기` : `${previewDrawerLabel} 열기`}
                  </span>
                </button>

                {mobileView === "editor" && (
                  <div className="lg:hidden flex items-center ios-segmented-track bg-slate-100 p-[3px] rounded-md overflow-hidden border border-[#CBD5E1] shrink-0">
                    <button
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
          <div data-testid="workspace-editor-scroll" className="flex-1 min-h-0 overflow-y-auto">
            <div className={`p-3 sm:p-5 ${isEditorFocusExpanded ? "max-w-none" : "max-w-4xl"} w-full mx-auto pb-8`}>
              {editorSlot || children}
            </div>
          </div>

          {/* Primary action mirror when Column 3 is hidden (<1280px desktop, mobile editor) */}
          {primaryActionSlot && (
            <div
              data-testid="workspace-primary-action-mirror"
              data-keyboard-open={isMobileKeyboardOpen ? "true" : "false"}
              className={`${
                isMobileKeyboardOpen ? "hidden xl:hidden" : "xl:hidden"
              } shrink-0 z-20 p-3 border-t border-[#CBD5E1] bg-white`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                {previewSlot && (
                  <button
                    type="button"
                    data-testid="workspace-mirror-preview-btn"
                    onClick={() => {
                      if (typeof window !== "undefined" && window.innerWidth < 1024) {
                        handleSelectTab("preview");
                      } else {
                        setIsPreviewDrawerOpen(true);
                      }
                    }}
                    className="min-h-[44px] px-3 rounded-lg border border-[#CBD5E1] bg-slate-50 hover:bg-slate-100 text-sm font-bold text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {previewDrawerLabel} 보기
                  </button>
                )}
                <div className="flex-1 min-w-0">{primaryActionSlot}</div>
              </div>
            </div>
          )}
        </main>

        {renderResizer("right")}

        {/* Translucent backdrop behind Column 3 drawer on 1024-1279px (lg only) */}
        {isPreviewDrawerOpen && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`${previewDrawerLabel} 서랍 닫기`}
            data-testid="workspace-preview-drawer-backdrop"
            data-modal-backdrop="true"
            onClick={() => setIsPreviewDrawerOpen(false)}
            className="hidden lg:block xl:hidden fixed inset-0 z-30 bg-slate-900/35 backdrop-blur-[1px] border-0 p-0 cursor-default"
          />
        )}

        {/* ── Column 3: 확인하고 보내기 ── */}
        <aside
          data-testid="workspace-col-preview"
          data-col-width={previewColWidth}
          className={`shrink-0 border-l border-[#CBD5E1] bg-white flex-col z-20 ${
            mobileView === "preview"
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
                onClick={() => {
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
                  router.replace(`${pathname}?${params.toString()}`);
                }}
                className="lg:hidden px-2.5 sm:px-3 min-h-[44px] sm:min-h-[48px] rounded-md bg-white border border-[#CBD5E1] text-sm sm:text-base font-semibold text-[#0F172A] hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                ‹ 목록으로
              </button>
              <h2
                className={`${
                  previewTabSlot ? "xl:sr-only text-sm" : "text-base sm:text-lg"
                } font-bold text-[#0F172A] tracking-tight whitespace-nowrap`}
              >
                {previewTitle}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
              {previewTabSlot}
              {isPreviewDrawerOpen && (
                <button
                  type="button"
                  onClick={() => setIsPreviewDrawerOpen(false)}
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
          <div className="flex-1 overflow-y-auto p-3 bg-[#F1F5F9]">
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
      </div>

        {/* ── Mobile 5-Tab Bottom Navigation (<1024px) ── */}
        <WorkspaceBottomNav
          tabs={bottomTabs}
          activeTabId={workspace}
          hideOnDetail={mobileView !== "list"}
        />

        {/* ── In-App QA Pin Widget (?qa=1 검수 세션에서만 표시) ── */}
        <QaFeedbackPinWidget workspace={workspace} />
      </div>
    </EnsureUndoToastProvider>
  );
}

export default WorkspaceShell;
