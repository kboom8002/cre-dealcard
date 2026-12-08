"use client";

import React, { useEffect, useState } from "react";

export type ReaderFontScale = "base" | "large" | "xlarge";

export const READER_FONT_SCALE_STORAGE_KEY = "cre_mag_font_scale";

const SCALE_CONFIG: Record<
  ReaderFontScale,
  { fontSize: string; lineHeight: string; label: string; badge: string }
> = {
  base: {
    fontSize: "16px",
    lineHeight: "1.55",
    label: "글자 크게 보기 +",
    badge: "기본(16px)",
  },
  large: {
    fontSize: "18px",
    lineHeight: "1.55",
    label: "글자 더 크게 +",
    badge: "큰글씨(18px)",
  },
  xlarge: {
    fontSize: "20px",
    lineHeight: "1.6",
    label: "기본 크기로",
    badge: "특대(20px)",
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
  return null;
}

export function ReaderFontScaleToggle() {
  const [scale, setScale] = useState<ReaderFontScale>("base");

  useEffect(() => {
    try {
      const hostScale = resolveScaleFromHostAttr(
        document.documentElement.getAttribute("data-font-scale")
      );
      if (hostScale) {
        setScale(hostScale);
        applyFontScaleToDom(hostScale);
      } else {
        const saved = window.localStorage.getItem(READER_FONT_SCALE_STORAGE_KEY);
        if (saved === "base" || saved === "large" || saved === "xlarge") {
          setScale(saved);
          applyFontScaleToDom(saved);
        } else {
          applyFontScaleToDom("base");
        }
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
    } catch {
      // ignore private browsing quota errors
    }
  };

  const current = SCALE_CONFIG[scale];

  return (
    <div
      data-testid="reader-font-scale-controls"
      className="no-print mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-2xs"
    >
      <span className="whitespace-nowrap shrink-0 text-sm font-semibold text-slate-700">
        본문 크기: <strong className="text-slate-900">{current.badge}</strong>
      </span>
      <button
        type="button"
        data-testid="reader-font-scale-toggle"
        onClick={handleCycle}
        aria-label={`글자 크기 전환 (현재 ${current.badge})`}
        className="inline-flex min-h-12 shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-extrabold text-[#0F172A] hover:bg-slate-100 active:bg-slate-200"
      >
        <span aria-hidden="true">가+</span>
        <span>{current.label}</span>
      </button>
    </div>
  );
}
