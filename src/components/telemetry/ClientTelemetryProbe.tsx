"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

interface TelemetryPayload {
  kind: "page_load" | "runtime_error" | "unhandled_rejection" | "long_task";
  route: string;
  durationMs?: number;
  ttfbMs?: number;
  viewport?: string;
  errorName?: string;
  errorMessage?: string;
}

function sendTelemetry(payload: TelemetryPayload): void {
  try {
    const body = JSON.stringify(payload);
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      navigator.sendBeacon("/api/telemetry/client-event", blob);
      return;
    }
    void fetch("/api/telemetry/client-event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // never affect user UX
  }
}

/**
 * Lightweight (<2KB) non-PII client telemetry probe:
 * - Initial navigation load & TTFB
 * - Uncaught runtime errors & unhandled rejections (5s dedupe)
 * - Long tasks >= 1000ms (freeze detection)
 */
export function ClientTelemetryProbe() {
  const pathname = usePathname() || "/broker";
  const lastErrorAtRef = useRef<number>(0);
  const hasReportedInitialLoadRef = useRef<boolean>(false);
  const initialRouteRef = useRef<string>(pathname);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (hasReportedInitialLoadRef.current) return;
    hasReportedInitialLoadRef.current = true;
    const viewport = `${window.innerWidth}x${window.innerHeight}`;
    const route = initialRouteRef.current;

    const timer = window.setTimeout(() => {
      try {
        const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
        if (nav && nav.loadEventEnd > 0) {
          sendTelemetry({
            kind: "page_load",
            route,
            durationMs: Math.round(nav.loadEventEnd - nav.startTime),
            ttfbMs: Math.round(nav.responseStart - nav.startTime),
            viewport,
          });
        }
      } catch {
        // ignore
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const viewport = `${window.innerWidth}x${window.innerHeight}`;

    const onError = (e: ErrorEvent) => {
      const now = Date.now();
      if (now - lastErrorAtRef.current < 5000) return;
      lastErrorAtRef.current = now;
      sendTelemetry({
        kind: "runtime_error",
        route: window.location.pathname,
        viewport,
        errorName: e.error?.name || "Error",
        errorMessage: String(e.message || "").slice(0, 200),
      });
    };

    const onRejection = (e: PromiseRejectionEvent) => {
      const now = Date.now();
      if (now - lastErrorAtRef.current < 5000) return;
      lastErrorAtRef.current = now;
      const msg = e.reason instanceof Error ? e.reason.message : String(e.reason ?? "");
      sendTelemetry({
        kind: "unhandled_rejection",
        route: window.location.pathname,
        viewport,
        errorName: e.reason instanceof Error ? e.reason.name : "UnhandledRejection",
        errorMessage: msg.slice(0, 200),
      });
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    let observer: PerformanceObserver | null = null;
    if (typeof PerformanceObserver !== "undefined") {
      try {
        observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.duration >= 1000) {
              sendTelemetry({
                kind: "long_task",
                route: window.location.pathname,
                durationMs: Math.round(entry.duration),
                viewport,
              });
            }
          }
        });
        observer.observe({ type: "longtask", buffered: false });
      } catch {
        observer = null;
      }
    }

    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      observer?.disconnect();
    };
  }, []);

  return null;
}
