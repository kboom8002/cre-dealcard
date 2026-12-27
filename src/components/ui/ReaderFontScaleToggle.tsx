"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  isValidFontScale,
  type UiFontScale,
} from "@/components/workspace/FontScaleToggle";

export const READER_FONT_SCALE_STORAGE_KEY = "credeal-reader-font-scale-v1";
const MAGAZINE_READER_FONT_SCALE_KEY = "cre_mag_font_scale";
const READER_FONT_SCALE_EVENT = "credeal:reader-font-scale-change";

export interface ReaderFontScaleToggleProps {
  variant?: "light" | "dark";
  className?: string;
}

const READER_SCALE_LABELS: Record<UiFontScale, string> = {
  compact: "작게",
  normal: "표준",
  large: "크게",
  xlarge: "아주 크게",
};

const READER_SCALE_ORDER: readonly UiFontScale[] = [
  "compact",
  "normal",
  "large",
  "xlarge",
];

function nextReaderScale(current: UiFontScale): UiFontScale {
  const idx = READER_SCALE_ORDER.indexOf(current);
  if (idx === -1) return "normal";
  return READER_SCALE_ORDER[(idx + 1) % READER_SCALE_ORDER.length];
}

/**
 * Senior-friendly 60~70s buyer font scale toggle for public viewers (/dc/[id], /im-lite/[buildingId]).
 * Cycles "가+ 글자 크기" (작게 -> 표준 -> 크게 -> 아주 크게) with min-h-[44px] touch target.
 */
export function ReaderFontScaleToggle({
  variant = "light",
  className = "",
}: ReaderFontScaleToggleProps) {
  const [scale, setScale] = useState<UiFontScale>("normal");
  const prevWorkspaceScaleRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const htmlEl = document.documentElement;
    prevWorkspaceScaleRef.current = htmlEl.dataset.fontScale;
    let resolved: UiFontScale = "normal";

    try {
      const saved = window.localStorage.getItem(READER_FONT_SCALE_STORAGE_KEY);
      const magSaved = window.localStorage.getItem(MAGAZINE_READER_FONT_SCALE_KEY);
      if (isValidFontScale(saved)) {
        resolved = saved;
      } else if (magSaved === "xlarge" || magSaved === "large") {
        resolved = magSaved;
      } else if (magSaved === "base") {
        resolved = "normal";
      } else if (isValidFontScale(htmlEl.dataset.fontScale)) {
        resolved = htmlEl.dataset.fontScale;
      }
    } catch {
      if (isValidFontScale(htmlEl.dataset.fontScale)) {
        resolved = htmlEl.dataset.fontScale;
      }
    }

    setScale(resolved);
    htmlEl.dataset.fontScale = resolved;

    const onSync = (e: Event) => {
      const next = (e as CustomEvent<UiFontScale>).detail;
      if (isValidFontScale(next)) {
        setScale(next);
      }
    };
    window.addEventListener(READER_FONT_SCALE_EVENT, onSync);

    const obs =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            const attr = htmlEl.dataset.fontScale;
            if (isValidFontScale(attr)) {
              setScale((prev) => (prev === attr ? prev : attr));
            }
          })
        : null;
    obs?.observe(htmlEl, { attributes: true, attributeFilter: ["data-font-scale"] });

    return () => {
      obs?.disconnect();
      window.removeEventListener(READER_FONT_SCALE_EVENT, onSync);
      if (prevWorkspaceScaleRef.current && isValidFontScale(prevWorkspaceScaleRef.current)) {
        htmlEl.dataset.fontScale = prevWorkspaceScaleRef.current;
      } else {
        htmlEl.dataset.fontScale = "normal";
      }
    };
  }, []);

  const handleCycle = useCallback(() => {
    const next = nextReaderScale(scale);
    setScale(next);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.fontScale = next;
    }
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(READER_FONT_SCALE_STORAGE_KEY, next);
        window.localStorage.setItem(
          MAGAZINE_READER_FONT_SCALE_KEY,
          next === "xlarge" ? "xlarge" : next === "large" ? "large" : "base"
        );
      } catch {
        // ignore storage failure
      }
      try {
        window.dispatchEvent(
          new CustomEvent<UiFontScale>(READER_FONT_SCALE_EVENT, { detail: next })
        );
      } catch {
        // ignore CustomEvent failure
      }
    }
  }, [scale]);

  const stepLabel = READER_SCALE_LABELS[scale];

  const toneClasses =
    variant === "dark"
      ? "bg-slate-800/95 hover:bg-slate-700 text-slate-100 border-slate-600"
      : "bg-white hover:bg-[#F8FAFC] text-[#0F172A] border-[#64748B]";

  const badgeClasses =
    variant === "dark"
      ? "bg-amber-400/20 text-amber-300 border border-amber-400/40"
      : "bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]";

  return (
    <button
      type="button"
      onClick={handleCycle}
      data-testid="reader-font-scale-toggle"
      data-font-scale-step={scale}
      aria-pressed={scale !== "normal"}
      aria-label={`글자 크기 조절 (현재: ${stepLabel})`}
      className={`inline-flex items-center gap-1.5 min-h-[44px] px-2.5 py-1.5 rounded-xl border text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0 no-print ${toneClasses} ${className}`}
    >
      <span>
        가+<span className="sr-only"> 글자 크기</span>
      </span>
      <span
        data-testid="reader-font-scale-label"
        className={`px-1.5 py-0.5 rounded-md text-sm font-extrabold ${badgeClasses}`}
      >
        {stepLabel}
      </span>
    </button>
  );
}
