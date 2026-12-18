"use client";

import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
} from "react";

export type ToastVariant = "info" | "success" | "warning" | "destructive";

export interface UndoToastOptions {
  message: string;
  durationMs?: number; // default 8000ms (8s)
  undoAction?: () => void | Promise<void>;
  undoLabel?: string; // default "되돌리기 (8초)"
  variant?: ToastVariant;
}

export interface UndoToastItem extends UndoToastOptions {
  id: string;
  createdAt: number;
  durationMs: number;
}

export type UndoToastInput = string | UndoToastOptions;

interface UndoToastContextValue {
  showUndoToast: (options: UndoToastInput) => string;
  dismissToast: (id?: string) => void;
  activeToast: UndoToastItem | null;
}

const UndoToastContext = createContext<UndoToastContextValue | null>(null);

let globalShowUndoToastRef: ((options: UndoToastInput) => string) | null = null;

export function showUndoToast(options: UndoToastInput): string {
  if (globalShowUndoToastRef) {
    return globalShowUndoToastRef(options);
  }
  return `toast-noop-${Date.now()}`;
}

export function UndoToastProvider({ children }: { children: React.ReactNode }) {
  const [activeToast, setActiveToast] = useState<UndoToastItem | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  const dismissToast = useCallback((id?: string) => {
    setActiveToast((current) => {
      if (!current) return null;
      if (id && current.id !== id) return current;
      return null;
    });
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const showUndoToastInternal = useCallback(
    (input: UndoToastInput): string => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }

      const options: UndoToastOptions = typeof input === "string" ? { message: input } : input;

      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      // 고령 사용자 기준: 되돌리기가 있으면 12초, 없으면 6초
      const durationMs = options.durationMs ?? (options.undoAction ? 12000 : 6000);
      const newItem: UndoToastItem = {
        ...options,
        id,
        createdAt: Date.now(),
        durationMs,
        undoLabel: options.undoLabel ?? "되돌리기",
        variant: options.variant ?? "warning",
      };

      setActiveToast(newItem);

      timerRef.current = setTimeout(() => {
        dismissToast(id);
      }, durationMs);

      return id;
    },
    [dismissToast]
  );

  useEffect(() => {
    globalShowUndoToastRef = showUndoToastInternal;
    return () => {
      if (globalShowUndoToastRef === showUndoToastInternal) {
        globalShowUndoToastRef = null;
      }
    };
  }, [showUndoToastInternal]);

  // Esc key dismisses toast
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && activeToast) {
        dismissToast(activeToast.id);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeToast, dismissToast]);

  return (
    <UndoToastContext.Provider value={{ showUndoToast: showUndoToastInternal, dismissToast, activeToast }}>
      {children}
      {activeToast && (
        <UndoToastOverlay
          key={activeToast.id}
          toast={activeToast}
          onDismiss={() => dismissToast(activeToast.id)}
        />
      )}
    </UndoToastContext.Provider>
  );
}

export function useUndoToast(): UndoToastContextValue {
  const ctx = useContext(UndoToastContext);
  if (!ctx) {
    throw new Error("useUndoToast must be used within an UndoToastProvider");
  }
  return ctx;
}

function UndoToastOverlay({
  toast,
  onDismiss,
}: {
  toast: UndoToastItem;
  onDismiss: () => void;
}) {
  const [secondsRemaining, setSecondsRemaining] = useState(() =>
    Math.ceil(toast.durationMs / 1000)
  );
  const [isExecuting, setIsExecuting] = useState(false);

  useEffect(() => {
    const interval = setInterval(() => {
      const elapsed = Date.now() - toast.createdAt;
      const remaining = Math.max(0, Math.ceil((toast.durationMs - elapsed) / 1000));
      setSecondsRemaining(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
      }
    }, 250);

    return () => clearInterval(interval);
  }, [toast]);

  const handleUndo = async () => {
    if (!toast.undoAction || isExecuting) return;
    try {
      setIsExecuting(true);
      await toast.undoAction();
    } finally {
      setIsExecuting(false);
      onDismiss();
    }
  };

  const borderVariantClass =
    toast.variant === "destructive"
      ? "border-l-4 border-l-rose-600"
      : toast.variant === "success"
      ? "border-l-4 border-l-emerald-600"
      : toast.variant === "info"
      ? "border-l-4 border-l-blue-600"
      : "border-l-4 border-l-amber-500";

  const positionClass =
    toast.variant === "destructive" || toast.variant === "warning"
      ? "top-16 left-1/2 -translate-x-1/2 lg:top-16 lg:bottom-auto lg:left-auto lg:right-6 lg:translate-x-0"
      : "bottom-24 left-1/2 -translate-x-1/2 lg:top-16 lg:bottom-auto lg:left-auto lg:right-6 lg:translate-x-0";

  return (
    <div
      role="alert"
      data-testid="undo-confirm-toast"
      className={`fixed z-50 pointer-events-none ${positionClass} max-w-lg w-[calc(100%-2rem)] px-2`}
    >
      <div
        className={`pointer-events-auto bg-white text-[#0F172A] border border-slate-300 shadow-xl rounded-xl p-4 flex items-center justify-between gap-3 ${borderVariantClass}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-xl shrink-0" aria-hidden="true">
            {toast.variant === "destructive"
              ? "!"
              : toast.variant === "success"
              ? "✓"
              : "…"}
          </span>
          <p className="text-base font-bold text-slate-900 break-keep">
            {toast.message}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {toast.undoAction && (
            <button
              type="button"
              onClick={handleUndo}
              disabled={isExecuting}
              data-testid="undo-action-btn"
              className="px-3.5 py-2 min-h-[48px] rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 font-extrabold text-base border border-amber-300 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
            >
              {isExecuting
                ? "되돌리는 중..."
                : `${toast.undoLabel} (${secondsRemaining}초)`}
            </button>
          )}

          <button
            type="button"
            onClick={onDismiss}
            data-testid="undo-dismiss-btn"
            aria-label="닫기"
            className="p-2 min-h-[48px] min-w-[48px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}

export default UndoToastProvider;
