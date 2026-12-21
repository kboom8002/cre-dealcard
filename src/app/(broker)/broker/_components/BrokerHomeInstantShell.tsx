"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { AggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";
import { BrokerHome4Doors } from "./BrokerHome4Doors";

const HOME_SUMMARY_CACHE_PREFIX = "credeal:home-summary:v1:";
const HOME_SUMMARY_TTL_MS = 10 * 60 * 1000;

interface CachedHomeSummary {
  savedAt: number;
  data: AggregatedBrokerHomeData;
}

function readCachedHomeSummary(userId: string): AggregatedBrokerHomeData | null {
  if (typeof window === "undefined" || !userId) return null;
  try {
    const raw = window.sessionStorage.getItem(`${HOME_SUMMARY_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedHomeSummary;
    if (!parsed || typeof parsed.savedAt !== "number" || !parsed.data) return null;
    if (Date.now() - parsed.savedAt > HOME_SUMMARY_TTL_MS) return null;
    if (parsed.data.userId !== userId) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCachedHomeSummary(userId: string, data: AggregatedBrokerHomeData): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    const payload: CachedHomeSummary = { savedAt: Date.now(), data };
    window.sessionStorage.setItem(
      `${HOME_SUMMARY_CACHE_PREFIX}${userId}`,
      JSON.stringify(payload),
    );
  } catch {
    // ignore storage quota errors
  }
}

export interface BrokerHomeInstantShellProps {
  shellData: AggregatedBrokerHomeData;
}

/**
 * Instant App Shell + Stale-While-Revalidate hydration for /broker (Sangdeok v3 p.2):
 * 1) Renders text, greeting, and 5-door navigation buttons immediately from SSR shell.
 * 2) Restores last-seen counts/resume item from sessionStorage in 0ms on refresh/back.
 * 3) Silently refreshes live counts via GET /api/broker/home-summary without blocking TTFB.
 */
export function BrokerHomeInstantShell({ shellData }: BrokerHomeInstantShellProps) {
  const userId = shellData.userId ?? "";
  const [liveData, setLiveData] = useState<AggregatedBrokerHomeData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const hasHydratedCacheRef = useRef(false);

  const loadSummary = useCallback(async (opts?: { background?: boolean }) => {
    if (!opts?.background) {
      setIsLoading(true);
    }
    setFetchError(null);
    try {
      const res = await fetch("/api/broker/home-summary", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!res.ok) {
        throw new Error(`home-summary ${res.status}`);
      }
      const json = (await res.json()) as {
        ok?: boolean;
        data?: AggregatedBrokerHomeData;
      };
      if (!json?.ok || !json.data) {
        throw new Error("home-summary invalid payload");
      }
      if (!mountedRef.current) return;
      writeCachedHomeSummary(userId, json.data);
      setLiveData(json.data);
      setFetchError(null);
      setIsLoading(false);
    } catch {
      if (!mountedRef.current) return;
      setIsLoading(false);
      if (!hasHydratedCacheRef.current) {
        setFetchError("홈 데이터를 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.");
      }
    }
  }, [userId]);

  useEffect(() => {
    mountedRef.current = true;
    const cached = readCachedHomeSummary(userId);
    if (cached) {
      hasHydratedCacheRef.current = true;
      setLiveData(cached);
      setIsLoading(false);
      void loadSummary({ background: true });
    } else {
      void loadSummary({ background: false });
    }
    return () => {
      mountedRef.current = false;
    };
  }, [userId, loadSummary]);

  const effectiveData = liveData ?? shellData;

  return (
    <BrokerHome4Doors
      data={effectiveData}
      isLoading={!liveData && isLoading}
      fetchError={!liveData ? fetchError : null}
      onRetry={() => {
        void loadSummary({ background: false });
      }}
    />
  );
}
