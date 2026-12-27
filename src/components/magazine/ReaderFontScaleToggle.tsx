"use client";

import React, { useEffect, useState } from "react";

export type ReaderFontScale = "base" | "large" | "xlarge";

export const READER_FONT_SCALE_STORAGE_KEY = "cre_mag_font_scale";
const SHARED_READER_FONT_SCALE_KEY = "credeal-reader-font-scale-v1";

function toSharedUiFontScale(scale: ReaderFontScale): "normal" | "large" | "xlarge" {
  if (scale === "xlarge") return "xlarge";
  if (scale === "large") return "large";
  return "normal";
}

const SCALE_CONFIG: Record<
  ReaderFontScale,
  { fontSize: string; lineHeight: string; label: string; badge: string }
> = {
  base: {
    fontSize: "16px",
    lineHeight: "1.55",
    label: "글자 크게",
    badge: "표준",
  },
  large: {
    fontSize: "18px",
    lineHeight: "1.55",
    label: "더 크게",
    badge: "크게",
  },
  xlarge: {
    fontSize: "20px",
    lineHeight: "1.6",
    label: "기본 크기",
    badge: "아주 크게",
  },
};

const NEXT_SCALE: Record<ReaderFontScale, ReaderFontScale> = {
  base: "large",
  large: "xlarge",
  xlarge: "base",
};

function applyFontScaleToDom(scale: ReaderFontScale) {
  if (typeof document === "undefined") return;
  const cfg = SCALE_CONFIG[scale];
  const hostScale = toSharedUiFontScale(scale);
  if (document.documentElement.dataset.fontScale !== hostScale) {
    document.documentElement.dataset.fontScale = hostScale;
  }
  const targets = [
    document.documentElement,
    document.getElementById("magazine-main"),
    document.querySelector<HTMLElement>("[data-magazine-viewer-root]"),
  ];
  for (const el of targets) {
    if (!el) continue;
    el.setAttribute("data-reader-scale", scale);
    el.style.setProperty("--reader-font-size", cfg.fontSize);
    el.style.setProperty("--reader-line-height", cfg.lineHeight);
    el.style.setProperty("--text-reader", cfg.fontSize);
    el.style.setProperty("--text-reader--line-height", cfg.lineHeight);
  }
}

function resolveScaleFromHostAttr(attr: string | null): ReaderFontScale | null {
  if (attr === "xlarge") return "xlarge";
  if (attr === "large") return "large";
  if (attr === "normal" || attr === "compact" || attr === "base") return "base";
  return null;
}

export function ReaderFontScaleToggle({ inline = false }: { inline?: boolean } = {}) {
  const [scale, setScale] = useState<ReaderFontScale>("base");

  useEffect(() => {
    try {
      const sharedSaved = resolveScaleFromHostAttr(
        window.localStorage.getItem(SHARED_READER_FONT_SCALE_KEY)
      );
      const legacySaved = window.localStorage.getItem(READER_FONT_SCALE_STORAGE_KEY);
      const hostScale = resolveScaleFromHostAttr(
        document.documentElement.getAttribute("data-font-scale")
      );
      if (sharedSaved) {
        setScale(sharedSaved);
        applyFontScaleToDom(sharedSaved);
      } else if (legacySaved === "base" || legacySaved === "large" || legacySaved === "xlarge") {
        setScale(legacySaved);
        applyFontScaleToDom(legacySaved);
        window.localStorage.setItem(SHARED_READER_FONT_SCALE_KEY, toSharedUiFontScale(legacySaved));
      } else if (hostScale) {
        setScale(hostScale);
        applyFontScaleToDom(hostScale);
      } else {
        applyFontScaleToDom("base");
      }
    } catch {
      applyFontScaleToDom("base");
    }

    if (typeof MutationObserver === "undefined") return;
    const obs = new MutationObserver(() => {
      const attr = document.documentElement.getAttribute("data-font-scale");
      const mapped =
        attr === "xlarge" ? "xlarge" : attr === "large" ? "large" : attr === "normal" ? "base" : null;
      if (mapped) {
        setScale(mapped);
        applyFontScaleToDom(mapped);
      }
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-font-scale"] });
    return () => obs.disconnect();
  }, []);

  const handleCycle = () => {
    const next = NEXT_SCALE[scale];
    setScale(next);
    applyFontScaleToDom(next);
    try {
      window.localStorage.setItem(READER_FONT_SCALE_STORAGE_KEY, next);
      window.localStorage.setItem(SHARED_READER_FONT_SCALE_KEY, toSharedUiFontScale(next));
    } catch {
      // ignore private browsing quota errors
    }
  };

  const current = SCALE_CONFIG[scale];

  return (
    <div
      data-testid="reader-font-scale-controls"
      className={inline ? "no-print flex items-center shrink-0" : "no-print mb-3 flex items-center justify-end"}
    >
      <button
        type="button"
        data-testid="reader-font-scale-toggle"
        data-font-scale-step={scale}
        aria-pressed={scale !== "base"}
        onClick={handleCycle}
        aria-label={`글자 크기 전환 (현재 ${current.badge})`}
        className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1.5 [[data-font-scale=xlarge]_&]:gap-1 rounded-xl border border-slate-300 bg-white px-2.5 [[data-font-scale=xlarge]_&]:px-2 py-1 text-sm [[data-font-scale=xlarge]_&]:text-[15px] font-extrabold text-[#0F172A] shadow-2xs hover:bg-slate-50 active:bg-slate-100 cursor-pointer"
      >
        <span aria-hidden="true">가+</span>
        <span className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-1.5 [[data-font-scale=xlarge]_&]:px-1 py-0.5 text-sm [[data-font-scale=xlarge]_&]:text-[14.5px] font-extrabold text-[#1D4ED8]">
          {current.badge}
        </span>
        <span className="sr-only">{current.label}</span>
      </button>
    </div>
  );
}
