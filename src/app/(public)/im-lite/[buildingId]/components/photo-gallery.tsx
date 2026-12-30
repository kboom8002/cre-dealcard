"use client";

import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import Image from "next/image";

/**
 * Rewrites loopback dev/seed URLs (`http://localhost:3000/vibe-bg/...`) to safe relative paths
 * and flags non-Supabase external/data/api URLs as `unoptimized` so `next/image` never crashes
 * public `/im-lite/[buildingId]` rendering (`ERR-53FE` immunity).
 */
export function normalizePublicImPhotoUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return "";
  const loopbackMatch = trimmed.match(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(\/.*)$/i);
  if (loopbackMatch) {
    return loopbackMatch[1];
  }
  return trimmed;
}

export function isUnoptimizedPublicImPhoto(src: string): boolean {
  const normalized = normalizePublicImPhotoUrl(src);
  if (!normalized) return true;
  if (
    normalized.startsWith("/api/") ||
    normalized.startsWith("/vibe-bg/") ||
    normalized.startsWith("data:") ||
    normalized.startsWith("blob:")
  ) {
    return true;
  }
  if (/^https?:\/\//i.test(normalized)) {
    try {
      const host = new URL(normalized).hostname.toLowerCase();
      if (host.endsWith(".supabase.co")) return false;
    } catch {
      return true;
    }
    return true;
  }
  return false;
}
import {
  FOCUSABLE_SELECTOR,
  getFocusableTrapTarget,
} from "@/components/ui/modal-logic";
import type { MobileIMDocument } from "@/lib/demo/mobile-im-demo-data";
import { KakaoStaticMap } from "./kakao-static-map";

interface PhotoGalleryProps {
  photos?: MobileIMDocument["photos"];
  coordinates?: MobileIMDocument["coordinates"];
  blindName: string;
  addressQuery?: string;
}

export function PhotoGallery({
  photos,
  coordinates,
  blindName,
  addressQuery,
}: PhotoGalleryProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const lightboxRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState(0);
  const touchStartX = useRef(0);

  // Build and sort: map first → order-based → rest (max 12 photos)
  const { sortedItems, totalValidCount } = useMemo(() => {
    const isValidPhotoSrc = (u: unknown): boolean =>
      typeof u === "string" && /^(?:https?:\/\/|\/|data:image\/)/i.test(u.trim());
    const raw = [...(photos || [])].filter((i) => isValidPhotoSrc(i?.url));
    const mapItems = raw.filter((i) => i.type === "map");
    const nonPhotoTypes = new Set(["floor_plan", "document", "business_card", "location_map", "district_plan_map", "cadastral", "land_plan"]);
    const photoItems = raw
      .filter(
        (i) =>
          (i as any).excluded !== true &&
          i.type !== "map" &&
          !nonPhotoTypes.has((i.type as string)?.toLowerCase() || "") &&
          !nonPhotoTypes.has(((i as any).category as string)?.toLowerCase() || "")
      )
      .sort((a: any, b: any) => {
        const aHero = a.role === "cover" || a.isHero ? 0 : 1;
        const bHero = b.role === "cover" || b.isHero ? 0 : 1;
        if (aHero !== bHero) return aHero - bHero;
        return (a.order ?? 99) - (b.order ?? 99);
      });
    return {
      sortedItems: [...mapItems, ...photoItems.slice(0, 12)],
      totalValidCount: mapItems.length + photoItems.length,
    };
  }, [photos, coordinates, blindName]);

  const overflowCount = Math.max(0, totalValidCount - sortedItems.length);

  const handleScroll = useCallback(() => {
    if (!scrollRef.current) return;
    const el = scrollRef.current;
    const scrollLeft = el.scrollLeft;
    const itemWidth = el.offsetWidth * 0.85;
    const idx = Math.max(0, Math.min(sortedItems.length - 1, Math.round(scrollLeft / itemWidth)));
    setActiveIdx(idx);
  }, [sortedItems.length]);

  const scrollToSlide = useCallback(
    (targetIdx: number) => {
      if (sortedItems.length <= 1) return;
      const clamped =
        targetIdx < 0
          ? sortedItems.length - 1
          : targetIdx >= sortedItems.length
            ? 0
            : targetIdx;
      setActiveIdx(clamped);
      const container = scrollRef.current;
      if (!container) return;
      const targetChild = container.children[clamped] as HTMLElement | undefined;
      if (targetChild) {
        const left = Math.max(
          0,
          targetChild.offsetLeft - (container.clientWidth - targetChild.clientWidth) / 2,
        );
        if (typeof container.scrollTo === "function") {
          container.scrollTo({ left, behavior: "smooth" });
        } else {
          container.scrollLeft = left;
        }
      }
    },
    [sortedItems.length],
  );

  const openLightbox = (idx: number) => {
    setLightboxIdx(idx);
    setLightboxOpen(true);
  };

  const closeLightbox = useCallback(() => setLightboxOpen(false), []);

  const navigateLightbox = useCallback(
    (dir: -1 | 1) => {
      if (sortedItems.length <= 1) return;
      setLightboxIdx((prev) => {
        const next = prev + dir;
        if (next < 0) return sortedItems.length - 1;
        if (next >= sortedItems.length) return 0;
        return next;
      });
    },
    [sortedItems.length]
  );

  useEffect(() => {
    if (!lightboxOpen || typeof document === "undefined" || typeof window === "undefined") {
      return;
    }

    const previousActive = document.activeElement as HTMLElement | null;
    if (!lightboxRef.current?.contains(document.activeElement)) {
      closeBtnRef.current?.focus();
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Esc") {
        e.preventDefault();
        e.stopPropagation();
        closeLightbox();
        return;
      }
      if (e.key === "ArrowLeft") {
        if (sortedItems.length > 1) {
          e.preventDefault();
          navigateLightbox(-1);
        }
        return;
      }
      if (e.key === "ArrowRight") {
        if (sortedItems.length > 1) {
          e.preventDefault();
          navigateLightbox(1);
        }
        return;
      }
      if (e.key === "Tab") {
        const dialogEl = lightboxRef.current;
        if (!dialogEl) return;
        const focusables = Array.from(
          dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        );
        const activeIndex = focusables.indexOf(
          document.activeElement as HTMLElement
        );
        const target = getFocusableTrapTarget({
          count: focusables.length,
          activeIndex,
          shiftKey: e.shiftKey,
        });
        if (target === null) return;
        e.preventDefault();
        if (target === "container") {
          dialogEl.focus();
        } else {
          focusables[target]?.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (
        previousActive &&
        previousActive.isConnected &&
        typeof previousActive.focus === "function"
      ) {
        previousActive.focus();
      }
    };
  }, [lightboxOpen, sortedItems.length, closeLightbox, navigateLightbox]);

  // Touch swipe handlers for lightbox
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    const diff = touchStartX.current - e.changedTouches[0].clientX;
    if (Math.abs(diff) > 50) navigateLightbox(diff > 0 ? 1 : -1);
  };

  if (sortedItems.length === 0) return null;

  return (
    <>
      <div className="mb-5">
        {/* Horizontal scroll gallery + Desktop Prev/Next Controls */}
        <div className="relative group/gallery">
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="flex gap-3 overflow-x-auto snap-x snap-mandatory scrollbar-hide pb-2"
            style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
          >
            {sortedItems.map((item, i) => (
              <div
                key={i}
                role={item.type !== "map" ? "button" : undefined}
                tabIndex={item.type !== "map" ? 0 : undefined}
                aria-label={
                  item.type !== "map" ? `${item.label || "매물 사진"} 크게 보기` : undefined
                }
                className={`relative shrink-0 ${
                  sortedItems.length === 1 ? "w-full" : "w-[88%] sm:w-[78%]"
                } snap-center rounded-2xl overflow-hidden border border-neutral-800 bg-neutral-900 ${
                  item.type !== "map" ? "cursor-pointer" : ""
                } shadow-lg`}
                onClick={() => item.type !== "map" && openLightbox(i)}
                onKeyDown={(e) => {
                  if (item.type === "map") return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openLightbox(i);
                  }
                }}
              >
                {/* Map embed or photo */}
                {item.type === "map" && coordinates ? (
                  <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] bg-neutral-800">
                    <KakaoStaticMap
                      lat={coordinates.lat}
                      lng={coordinates.lng}
                      name={blindName}
                      mapUrl={item.url}
                      addressQuery={addressQuery}
                    />
                  </div>
                ) : (
                  <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] bg-neutral-800">
                    <Image
                      src={normalizePublicImPhotoUrl(item.url)}
                      alt={item.label}
                      fill
                      unoptimized={isUnoptimizedPublicImPhoto(item.url)}
                      className="object-cover"
                      sizes="(max-width: 768px) 88vw, 78vw"
                      priority={i === 0}
                      loading={i === 0 ? "eager" : "lazy"}
                    />
                  </div>
                )}

                {/* Type badge (top-left) */}
                <div className="absolute top-3 left-3">
                  <span className="px-2 py-1 bg-black/60 backdrop-blur-sm text-white text-sm font-bold rounded-lg border border-white/10">
                    {item.label}
                  </span>
                </div>

                {/* Counter (top-right) */}
                <div className="absolute top-3 right-3">
                  <span className="px-2 py-1 bg-black/60 backdrop-blur-sm text-white text-sm font-medium rounded-lg border border-white/10 tabular-nums">
                    {i + 1} / {sortedItems.length}
                  </span>
                </div>

                {/* Caption overlay (bottom) */}
                {item.caption && item.caption.trim() !== (item.label || "").trim() && (
                  <div className="absolute bottom-0 left-0 right-0 px-3 py-2.5 bg-gradient-to-t from-black/80 via-black/40 to-transparent">
                    <p className="text-white text-sm leading-snug line-clamp-2">
                      {item.caption}
                    </p>
                  </div>
                )}

                {/* Overflow indicator on last item */}
                {i === sortedItems.length - 1 && overflowCount > 0 && (
                  <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                    <span className="text-white text-lg font-bold">
                      +{overflowCount}장 더보기
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>

          {sortedItems.length > 1 && (
            <>
              <button
                type="button"
                data-testid="photo-gallery-prev-btn"
                aria-label="이전 사진으로 이동"
                onClick={() => scrollToSlide(activeIdx - 1)}
                className="absolute left-2 top-1/2 -translate-y-1/2 z-20 min-h-11 min-w-11 w-11 h-11 rounded-full bg-slate-900/75 hover:bg-slate-900 text-white border border-white/25 shadow-lg flex items-center justify-center text-xl font-bold cursor-pointer transition"
              >
                ‹
              </button>
              <button
                type="button"
                data-testid="photo-gallery-next-btn"
                aria-label="다음 사진으로 이동"
                onClick={() => scrollToSlide(activeIdx + 1)}
                className="absolute right-2 top-1/2 -translate-y-1/2 z-20 min-h-11 min-w-11 w-11 h-11 rounded-full bg-slate-900/75 hover:bg-slate-900 text-white border border-white/25 shadow-lg flex items-center justify-center text-xl font-bold cursor-pointer transition"
              >
                ›
              </button>
            </>
          )}
        </div>

        {/* Clickable Dot indicators */}
        {sortedItems.length > 1 && (
          <div className="flex justify-center items-center gap-1 mt-1" role="tablist" aria-label="사진 순서 선택">
            {sortedItems.map((item, i) => (
              <button
                key={i}
                type="button"
                role="tab"
                aria-selected={i === activeIdx}
                aria-label={`${i + 1}번째 ${item.type === "map" ? "위치 지도" : item.label || "사진"} 보기`}
                data-testid={`photo-gallery-dot-${i}`}
                onClick={() => scrollToSlide(i)}
                className="min-h-11 min-w-7 flex items-center justify-center px-1 cursor-pointer"
              >
                <span
                  className={`h-2 rounded-full transition-all duration-200 ${
                    i === activeIdx ? "bg-[#1D4ED8] w-5" : "bg-slate-300 hover:bg-slate-400 w-2"
                  }`}
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── Fullscreen Lightbox ── */}
      {lightboxOpen && (
        <div
          ref={lightboxRef}
          role="dialog"
          aria-modal="true"
          aria-label="매물 사진 크게 보기"
          tabIndex={-1}
          data-testid="photo-gallery-lightbox"
          className="fixed inset-0 z-[100] flex items-center justify-center outline-none"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-black/95"
            onClick={closeLightbox}
          />

          {/* Close button */}
          <button
            ref={closeBtnRef}
            type="button"
            onClick={closeLightbox}
            className="absolute top-4 right-4 z-10 min-h-11 min-w-11 w-11 h-11 flex items-center justify-center bg-white/10 hover:bg-white/20 rounded-full text-white text-xl transition-colors"
            aria-label="닫기"
          >
            ✕
          </button>

          {/* Counter */}
          <div className="absolute top-4 left-4 z-10 px-3 py-1.5 bg-white/10 rounded-full text-white text-sm font-medium">
            {lightboxIdx + 1} / {sortedItems.length}
          </div>

          {/* Navigation arrows */}
          {sortedItems.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  navigateLightbox(-1);
                }}
                className="absolute left-2 sm:left-4 z-10 min-h-11 min-w-11 w-11 h-11 flex items-center justify-center bg-white/10 hover:bg-white/20 rounded-full text-white text-lg transition-colors"
                aria-label="이전 사진"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  navigateLightbox(1);
                }}
                className="absolute right-2 sm:right-4 z-10 min-h-11 min-w-11 w-11 h-11 flex items-center justify-center bg-white/10 hover:bg-white/20 rounded-full text-white text-lg transition-colors"
                aria-label="다음 사진"
              >
                ›
              </button>
            </>
          )}

          {/* Image */}
          <div className="relative z-10 w-full h-full max-w-4xl max-h-[80vh] mx-4">
            {sortedItems[lightboxIdx]?.type === "map" && coordinates ? (
              <div className="w-full h-full flex items-center justify-center">
                <div className="w-full max-w-2xl aspect-[2/1] rounded-xl overflow-hidden">
                  <KakaoStaticMap
                    lat={coordinates.lat}
                    lng={coordinates.lng}
                    name={blindName}
                    addressQuery={addressQuery}
                  />
                </div>
              </div>
            ) : sortedItems[lightboxIdx]?.url ? (
              <Image
                src={normalizePublicImPhotoUrl(sortedItems[lightboxIdx].url)}
                alt={sortedItems[lightboxIdx]?.label || ""}
                fill
                unoptimized={isUnoptimizedPublicImPhoto(sortedItems[lightboxIdx].url)}
                className="object-contain"
                sizes="100vw"
                priority
              />
            ) : null}
          </div>

          {/* Caption in lightbox */}
          {sortedItems[lightboxIdx]?.caption && (
            <div className="absolute bottom-4 left-4 right-4 z-10 text-center">
              <p className="inline-block px-4 py-2 bg-black/70 backdrop-blur-sm rounded-xl text-white text-sm leading-relaxed max-w-lg">
                {sortedItems[lightboxIdx].caption}
              </p>
            </div>
          )}
        </div>
      )}
    </>
  );
}
