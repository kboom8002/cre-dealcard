"use client";

import { useState, useCallback, useRef, useEffect } from "react";

export type PreviewLifecycleState =
  | "pre_generation"
  | "live_draft"
  | "published_clean"
  | "published_dirty";

export interface EditorUnitTarget<TTab extends string = string> {
  /** Unique unit identifier shared between Column 2 and Column 3 */
  unitId: string;
  /** Senior-friendly Korean label announced on jump */
  label: string;
  /** Optional editor step/tab to activate before scrolling & focusing */
  tab?: TTab;
  /** CSS selector for the editor card/section or input to scroll into view and pulse */
  editorSelector: string;
  /** Optional CSS selector for the specific input/textarea/button to receive keyboard focus */
  focusSelector?: string;
  /** Optional hook executed before focusing (e.g., auto-expanding a collapsed section) */
  onBeforeFocus?: () => void;
  /** Optional custom handler instead of DOM selector focus (e.g., profile guidance toast) */
  onCustomActivate?: () => void;
}

export interface EditorUnitValidationResult {
  ok: boolean;
  checkedCount: number;
  missingEditorSelectors: string[];
  missingFocusSelectors: string[];
  hiddenSelectors: string[];
}

export function validateEditorUnitTargets<TTab extends string = string>(
  units: Record<string, EditorUnitTarget<TTab>>,
  opts?: { root?: ParentNode; activeTab?: TTab }
): EditorUnitValidationResult {
  const rootNode: ParentNode | null =
    opts?.root ?? (typeof document !== "undefined" ? document : null);
  const missingEditorSelectors: string[] = [];
  const missingFocusSelectors: string[] = [];
  const hiddenSelectors: string[] = [];
  let checkedCount = 0;

  if (!rootNode) {
    return {
      ok: true,
      checkedCount: 0,
      missingEditorSelectors,
      missingFocusSelectors,
      hiddenSelectors,
    };
  }

  for (const unit of Object.values(units)) {
    if (opts?.activeTab !== undefined && unit.tab && unit.tab !== opts.activeTab) {
      continue;
    }
    checkedCount += 1;

    const editorSel = unit.editorSelector?.trim() ?? "";
    const editorEl = editorSel
      ? rootNode.querySelector<HTMLElement>(editorSel)
      : null;
    if (!editorEl) {
      missingEditorSelectors.push(editorSel || unit.unitId);
    } else if (
      !unit.onCustomActivate &&
      editorEl.closest('.hidden, [aria-hidden="true"]')
    ) {
      if (!hiddenSelectors.includes(editorSel)) {
        hiddenSelectors.push(editorSel);
      }
    }

    if (unit.focusSelector !== undefined) {
      const focusSel = unit.focusSelector.trim();
      const focusEl = focusSel
        ? rootNode.querySelector<HTMLElement>(focusSel)
        : null;
      if (!focusEl) {
        missingFocusSelectors.push(focusSel || unit.unitId);
      } else if (
        !unit.onCustomActivate &&
        focusEl.closest('.hidden, [aria-hidden="true"]')
      ) {
        if (!hiddenSelectors.includes(focusSel)) {
          hiddenSelectors.push(focusSel);
        }
      }
    }
  }

  return {
    ok:
      missingEditorSelectors.length === 0 &&
      missingFocusSelectors.length === 0 &&
      hiddenSelectors.length === 0,
    checkedCount,
    missingEditorSelectors,
    missingFocusSelectors,
    hiddenSelectors,
  };
}

export interface UseEditorPreviewSyncOptions<TTab extends string = string> {
  units: Record<string, EditorUnitTarget<TTab>>;
  activeTab?: TTab;
  onSelectTab?: (tab: TTab) => void;
  previewRootSelector?: string;
  onMissingTarget?: (unitId: string, target: EditorUnitTarget<TTab>) => void;
}

function findPreviewScrollElement(previewRootSelector: string): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const drawer = document.querySelector<HTMLElement>(
    '[data-testid="workspace-preview-drawer"] .overflow-y-auto'
  );
  if (drawer) return drawer;
  const root = document.querySelector<HTMLElement>(previewRootSelector);
  if (!root) return null;
  const ancestorScroll = root.closest<HTMLElement>(".overflow-y-auto");
  if (ancestorScroll) return ancestorScroll;
  const childScroll = root.querySelector<HTMLElement>(".overflow-y-auto");
  if (childScroll && (childScroll.scrollTop > 0 || root.scrollTop === 0)) {
    return childScroll;
  }
  return root;
}

function resolveAccessibleFocusCandidate(
  containerEl: HTMLElement | null,
  rawFocusEl: HTMLElement | null
): HTMLElement | null {
  const isUsable = (el: HTMLElement | null): el is HTMLElement => {
    if (!el) return false;
    if (el.closest('.hidden, [aria-hidden="true"]')) return false;
    if ((el as HTMLInputElement | HTMLButtonElement).disabled) return false;
    return true;
  };

  if (isUsable(rawFocusEl)) {
    if (rawFocusEl.matches("input, textarea, select, button, [tabindex]")) {
      return rawFocusEl;
    }
    const inner = rawFocusEl.querySelector<HTMLElement>(
      'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]'
    );
    if (isUsable(inner)) return inner;
    return rawFocusEl;
  }

  if (!containerEl || containerEl.closest('.hidden, [aria-hidden="true"]')) {
    return null;
  }

  const interactive = Array.from(
    containerEl.querySelectorAll<HTMLElement>(
      'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled])'
    )
  ).find((el) => isUsable(el));
  if (interactive) return interactive;

  const landmark = Array.from(
    containerEl.querySelectorAll<HTMLElement>("[tabindex]")
  ).find((el) => isUsable(el));
  if (landmark) return landmark;

  return containerEl;
}

function computeSafeVisibleVerticalBounds(viewportHeight: number): {
  safeTop: number;
  safeBottom: number;
} {
  let safeTop = 14;
  let safeBottom = viewportHeight - 14;
  if (typeof document === "undefined") {
    return { safeTop, safeBottom };
  }

  const topSelectors = [
    '[data-testid="workspace-topbar"]',
    "header",
    '[data-testid="newsletter-step-tabs"]',
    '[data-testid="im-step-tabs"]',
    '[data-testid="workspace-col-editor"] .sticky.top-0',
    '[data-testid="workspace-editor-scroll"] .sticky',
  ];
  for (const sel of topSelectors) {
    const els = document.querySelectorAll<HTMLElement>(sel);
    for (const el of els) {
      if (el.closest('.hidden, [aria-hidden="true"]')) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.top >= -4 && r.bottom <= viewportHeight * 0.5) {
        safeTop = Math.max(safeTop, r.bottom + 14);
      }
    }
  }

  const bottomSelectors = [
    '[data-testid="workspace-bottom-nav"]',
    '[data-testid="workspace-primary-action-bar"]',
    '[data-testid="workspace-primary-action-mirror"]',
    '[data-testid="workspace-compact-inline-primary-action"]',
    '[data-testid="workspace-primary-action-container"]',
    '[data-testid="newsletter-sticky-action-bar"]',
    '[data-testid="public-dealcard-sticky-cta"]',
    '[data-testid="workspace-col-editor"] .sticky.bottom-0',
  ];
  for (const sel of bottomSelectors) {
    const els = document.querySelectorAll<HTMLElement>(sel);
    for (const el of els) {
      if (el.closest('.hidden, [aria-hidden="true"]')) continue;
      const cs =
        typeof window !== "undefined" && typeof window.getComputedStyle === "function"
          ? window.getComputedStyle(el)
          : null;
      if (cs && (cs.display === "none" || cs.visibility === "hidden")) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.top >= viewportHeight * 0.45 && r.bottom >= viewportHeight - 28) {
        safeBottom = Math.min(safeBottom, r.top - 14);
      }
    }
  }

  return { safeTop, safeBottom };
}

function adjustScrollWithinSafeZone(targetEl: HTMLElement): void {
  if (typeof window === "undefined") return;
  const viewportHeight = window.innerHeight || 844;
  const { safeTop, safeBottom } = computeSafeVisibleVerticalBounds(viewportHeight);
  const targetRect = targetEl.getBoundingClientRect();
  if (targetRect.height <= 0 || safeBottom <= safeTop) return;

  const scrollParent = targetEl.closest<HTMLElement>(".overflow-y-auto");
  if (targetRect.top < safeTop) {
    const delta = targetRect.top - safeTop;
    if (scrollParent) {
      scrollParent.scrollTop += delta;
    } else if (typeof window.scrollBy === "function") {
      window.scrollBy(0, delta);
    }
  } else if (targetRect.bottom > safeBottom) {
    const desiredShift = targetRect.bottom - safeBottom;
    // Never push the top edge of a tall element above safeTop
    const maxSafeShift = Math.max(0, targetRect.top - safeTop);
    const delta = Math.min(desiredShift, maxSafeShift || desiredShift);
    if (scrollParent) {
      scrollParent.scrollTop += delta;
    } else if (typeof window.scrollBy === "function") {
      window.scrollBy(0, delta);
    }
  }
}

function scrollIntoSafeVisibleZone(targetEl: HTMLElement): void {
  const scrollParent =
    typeof targetEl.closest === "function"
      ? targetEl.closest<HTMLElement>(".overflow-y-auto")
      : null;

  if (scrollParent) {
    // F-11: Never call native targetEl.scrollIntoView() inside a fixed 100vh shell,
    // because Chromium scrolls outer overflow-hidden / document ancestors and leaves a 140px blank band.
    const parentRect = scrollParent.getBoundingClientRect();
    const targetRect = targetEl.getBoundingClientRect();
    if (parentRect.height > 0 && targetRect.height > 0) {
      const centerDelta =
        targetRect.top - parentRect.top - (parentRect.height - targetRect.height) / 2;
      scrollParent.scrollTop += centerDelta;
    }
    if (typeof window !== "undefined" && window.scrollY !== 0 && typeof window.scrollTo === "function") {
      window.scrollTo(0, 0);
    }
  } else if (typeof window !== "undefined" && typeof window.scrollBy === "function") {
    const viewportHeight = window.innerHeight || 844;
    const targetRect = targetEl.getBoundingClientRect();
    if (targetRect.height > 0) {
      const centerDelta = targetRect.top - (viewportHeight - targetRect.height) / 2;
      window.scrollBy(0, centerDelta);
    }
  }
  if (typeof window === "undefined" || typeof document === "undefined") return;

  adjustScrollWithinSafeZone(targetEl);

  let userScrolledAfterJump = false;
  const markUserScrolled = () => {
    userScrolledAfterJump = true;
  };
  const listenerTarget: EventTarget = scrollParent || window;
  listenerTarget.addEventListener("wheel", markUserScrolled, { passive: true, once: true });
  listenerTarget.addEventListener("touchstart", markUserScrolled, { passive: true, once: true });

  if (typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(() => {
      listenerTarget.removeEventListener("wheel", markUserScrolled);
      listenerTarget.removeEventListener("touchstart", markUserScrolled);
      if (!userScrolledAfterJump && targetEl.isConnected) {
        adjustScrollWithinSafeZone(targetEl);
      }
    });
  }
}

function applyPulseAndFocus(editorSelector: string, focusSelector?: string): boolean {
  if (typeof document === "undefined") return false;
  const containerEl = document.querySelector<HTMLElement>(editorSelector);
  const rawFocusEl = focusSelector
    ? document.querySelector<HTMLElement>(focusSelector)
    : containerEl;

  const resolvedFocusEl = resolveAccessibleFocusCandidate(containerEl, rawFocusEl);
  if (!resolvedFocusEl) return false;

  const scrollTarget = resolvedFocusEl || containerEl;
  if (scrollTarget) {
    scrollIntoSafeVisibleZone(scrollTarget);
  }

  if (containerEl && !containerEl.closest('.hidden, [aria-hidden="true"]')) {
    containerEl.classList.remove("ws-editor-unit-pulse");
    // Trigger reflow to restart CSS keyframe animation without JS timers
    void containerEl.offsetWidth;
    containerEl.classList.add("ws-editor-unit-pulse");
    const cleanup = () => {
      containerEl.classList.remove("ws-editor-unit-pulse");
      containerEl.removeEventListener("animationend", cleanup);
    };
    containerEl.addEventListener("animationend", cleanup);
  }

  if (typeof resolvedFocusEl.focus === "function") {
    resolvedFocusEl.focus({ preventScroll: true });
  }

  return true;
}

export interface EditorFocusRequestRecord<TTab extends string = string> {
  unitId: string;
  seq: number;
  targetTab?: TTab;
  previousPreviewScrollTop: number | null;
}

export function useEditorPreviewSync<TTab extends string = string>({
  units,
  activeTab,
  onSelectTab,
  previewRootSelector = '[data-testid="workspace-col-preview"]',
  onMissingTarget,
}: UseEditorPreviewSyncOptions<TTab>) {
  const [activeUnitId, setActiveUnitId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<EditorFocusRequestRecord<TTab> | null>(
    null
  );
  const [lastPreviewScrollTop, setLastPreviewScrollTop] = useState<number | null>(null);
  const activeFocusSeqRef = useRef<number>(0);
  const previousPreviewScrollTopRef = useRef<number | null>(null);
  const enteredTargetTabRef = useRef<boolean>(false);
  const pendingLateFocusRef = useRef<{
    unitId: string;
    seq: number;
    targetTab?: TTab;
    usedFallbackSelector?: string;
  } | null>(null);

  const unitsRef = useRef(units);
  useEffect(() => {
    unitsRef.current = units;
  }, [units]);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const onMissingTargetRef = useRef(onMissingTarget);
  useEffect(() => {
    onMissingTargetRef.current = onMissingTarget;
  }, [onMissingTarget]);

  const cancelPendingFocus = useCallback(() => {
    activeFocusSeqRef.current += 1;
    pendingLateFocusRef.current = null;
    enteredTargetTabRef.current = false;
    setFocusRequest(null);
  }, []);

  // C08-4: If the user navigates away to another step/tab after initiating a jump, cancel stale focus
  useEffect(() => {
    if (activeTab === undefined) return;
    if (focusRequest && focusRequest.targetTab !== undefined) {
      if (activeTab === focusRequest.targetTab) {
        enteredTargetTabRef.current = true;
      } else if (enteredTargetTabRef.current) {
        cancelPendingFocus();
      }
    }
    if (
      pendingLateFocusRef.current &&
      pendingLateFocusRef.current.targetTab !== undefined &&
      activeTab !== pendingLateFocusRef.current.targetTab
    ) {
      pendingLateFocusRef.current = null;
    }
  }, [activeTab, cancelPendingFocus, focusRequest]);

  // Post-commit DOM focus & pulse: runs after tab switch and disclosure state updates commit
  useEffect(() => {
    if (!focusRequest) return;
    const reqSeq = focusRequest.seq;
    if (activeFocusSeqRef.current !== reqSeq) return;

    const target = unitsRef.current[focusRequest.unitId];
    if (!target || target.onCustomActivate) return;

    if (
      activeTabRef.current !== undefined &&
      target.tab !== undefined &&
      activeTabRef.current !== target.tab
    ) {
      return;
    }

    const notifyMissing = () => {
      if (activeFocusSeqRef.current !== reqSeq) return;
      onMissingTargetRef.current?.(focusRequest.unitId, target);
      if (process.env.NODE_ENV !== "production") {
        console.warn(
          `[useEditorPreviewSync] Target element not found for unit "${focusRequest.unitId}" (editorSelector="${target.editorSelector}", focusSelector="${target.focusSelector ?? ""}")`
        );
      }
    };

    const recordCompletion = () => {
      if (target.focusSelector === "#deal-slot-assigner-heading") {
        pendingLateFocusRef.current = {
          unitId: focusRequest.unitId,
          seq: reqSeq,
          targetTab: target.tab,
          usedFallbackSelector: target.focusSelector,
        };
      } else {
        pendingLateFocusRef.current = null;
      }
    };

    const ok = applyPulseAndFocus(target.editorSelector, target.focusSelector);
    if (ok) {
      recordCompletion();
      return;
    }

    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      let rafId = 0;
      let attempts = 0;
      const tryFrame = () => {
        if (activeFocusSeqRef.current !== reqSeq) return;
        if (
          activeTabRef.current !== undefined &&
          target.tab !== undefined &&
          activeTabRef.current !== target.tab
        ) {
          return;
        }
        attempts += 1;
        const latestTarget = unitsRef.current[focusRequest.unitId] ?? target;
        const rafOk = applyPulseAndFocus(
          latestTarget.editorSelector,
          latestTarget.focusSelector
        );
        if (rafOk) {
          recordCompletion();
          return;
        }
        if (attempts < 3) {
          rafId = window.requestAnimationFrame(tryFrame);
        } else {
          notifyMissing();
        }
      };
      rafId = window.requestAnimationFrame(tryFrame);
      return () => window.cancelAnimationFrame(rafId);
    }
    notifyMissing();
  }, [focusRequest, activeTab]);

  // If candidate rows arrive while the user is STILL on the same requested tab & sequence, focus the newly mounted row;
  // if the user already navigated away (C08-4), pendingLateFocusRef was cleared so zero hijack occurs.
  useEffect(() => {
    const pending = pendingLateFocusRef.current;
    if (!pending) return;
    if (activeFocusSeqRef.current !== pending.seq) {
      pendingLateFocusRef.current = null;
      return;
    }
    if (
      activeTab !== undefined &&
      pending.targetTab !== undefined &&
      activeTab !== pending.targetTab
    ) {
      pendingLateFocusRef.current = null;
      return;
    }
    const updatedTarget = units[pending.unitId];
    if (
      updatedTarget &&
      updatedTarget.focusSelector &&
      updatedTarget.focusSelector !== pending.usedFallbackSelector
    ) {
      pendingLateFocusRef.current = null;
      applyPulseAndFocus(updatedTarget.editorSelector, updatedTarget.focusSelector);
    }
  }, [activeTab, units]);

  const restorePreviewScrollPosition = useCallback(() => {
    const savedTop = previousPreviewScrollTopRef.current;
    if (savedTop === null) return false;
    const applyRestore = () => {
      const el = findPreviewScrollElement(previewRootSelector);
      if (el) {
        el.scrollTop = savedTop;
        return true;
      }
      return false;
    };
    if (applyRestore()) return true;
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => {
        applyRestore();
      });
    }
    return false;
  }, [previewRootSelector]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onRestoreEvent = () => {
      restorePreviewScrollPosition();
    };
    const onDocumentClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-testid="workspace-editor-preview-drawer-btn"]')) {
        restorePreviewScrollPosition();
      }
    };
    window.addEventListener("workspace:restore-preview-scroll", onRestoreEvent);
    document.addEventListener("click", onDocumentClick);
    return () => {
      window.removeEventListener("workspace:restore-preview-scroll", onRestoreEvent);
      document.removeEventListener("click", onDocumentClick);
    };
  }, [restorePreviewScrollPosition]);

  const focusEditorUnit = useCallback(
    (unitId: string) => {
      const target = unitsRef.current[unitId];
      if (!target) return;

      const previewScrollEl = findPreviewScrollElement(previewRootSelector);
      const capturedScrollTop = previewScrollEl ? previewScrollEl.scrollTop : null;
      previousPreviewScrollTopRef.current = capturedScrollTop;
      setLastPreviewScrollTop(capturedScrollTop);

      setActiveUnitId(unitId);
      target.onBeforeFocus?.();

      if (target.onCustomActivate) {
        target.onCustomActivate();
        return;
      }

      const nextSeq = activeFocusSeqRef.current + 1;
      activeFocusSeqRef.current = nextSeq;
      enteredTargetTabRef.current =
        activeTabRef.current === undefined ||
        target.tab === undefined ||
        activeTabRef.current === target.tab;

      if (target.tab !== undefined) {
        onSelectTab?.(target.tab);
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("workspace:focus-editor", {
            detail: {
              unitId,
              label: target.label,
              seq: nextSeq,
              previousPreviewScrollTop: capturedScrollTop,
            },
          })
        );
      }

      setFocusRequest({
        unitId,
        seq: nextSeq,
        targetTab: target.tab,
        previousPreviewScrollTop: capturedScrollTop,
      });
    },
    [onSelectTab, previewRootSelector]
  );

  const notifyEditorFocus = useCallback(
    (unitId: string) => {
      setActiveUnitId((prev) => (prev === unitId ? prev : unitId));
      if (typeof document === "undefined") return;

      const scrollPreviewIfNeeded = () => {
        const root =
          document.querySelector<HTMLElement>(previewRootSelector) || document.body;
        const previewUnit = root.querySelector<HTMLElement>(
          `[data-preview-unit-id="${unitId}"]`
        );
        if (!previewUnit || previewUnit.closest(".hidden")) return;

        const scrollParent = previewUnit.closest<HTMLElement>(".overflow-y-auto");
        if (!scrollParent) return;
        const parentRect = scrollParent.getBoundingClientRect();
        const unitRect = previewUnit.getBoundingClientRect();
        if (parentRect.height > 0) {
          if (unitRect.top < parentRect.top + 24) {
            scrollParent.scrollTop += unitRect.top - (parentRect.top + 24);
          } else if (unitRect.bottom > parentRect.bottom - 24) {
            scrollParent.scrollTop += unitRect.bottom - (parentRect.bottom - 24);
          }
        }
      };

      if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(scrollPreviewIfNeeded);
      } else {
        scrollPreviewIfNeeded();
      }
    },
    [previewRootSelector]
  );

  return {
    activeUnitId,
    setActiveUnitId,
    focusRequest,
    lastPreviewScrollTop,
    focusEditorUnit,
    notifyEditorFocus,
    cancelPendingFocus,
    restorePreviewScrollPosition,
  };
}
