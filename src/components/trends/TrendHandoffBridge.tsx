"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, TrendingUp, X } from "lucide-react";
import type { TrendCadence, TrendDestination } from "@/domain/trends/types";

export interface StoredTrendApplyPayload {
  requestId: string;
  analysisId: string;
  regionLabel?: string;
  periodLabel?: string;
  keepManualEdit?: boolean;
  contextId?: string;
  appliedTarget: TrendDestination;
  appliedContent: {
    title: string;
    body: string;
    factLine?: string;
    actionLine?: string;
    beforeText?: string | null;
    scopeLine: string;
    requiresApprovalReset?: boolean;
    privateOnly?: boolean;
    draftOnly?: boolean;
  };
}

export function TrendOriginLinkButton(params: {
  sourceWorkspace: TrendDestination;
  label: string;
  draftId?: string | null;
  draftVersion?: number;
  stableSlotId?: string | null;
  cadence?: TrendCadence;
  beforeText?: string | null;
  regionKey?: string | null;
  returnPath: string;
  testId?: string;
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const handleOpenTrends = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/broker/trends/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceWorkspace: params.sourceWorkspace,
          draftId: params.draftId ?? null,
          draftVersion: params.draftVersion ?? 1,
          stableSlotId: params.stableSlotId ?? null,
          cadence: params.cadence,
          beforeText: params.beforeText ? params.beforeText.slice(0, 900) : null,
          regionKey: params.regionKey ?? null,
          returnPath: params.returnPath,
        }),
      });
      const json = (await res.json().catch(() => null)) as { contextId?: string } | null;
      const qs = new URLSearchParams({ dest: params.sourceWorkspace });
      if (json?.contextId) qs.set("contextId", json.contextId);
      if (params.regionKey) qs.set("region", params.regionKey);
      router.push(`/broker/w/trends?${qs.toString()}`);
    } catch {
      router.push(`/broker/w/trends?dest=${params.sourceWorkspace}`);
    } finally {
      setBusy(false);
    }
  }, [busy, params, router]);

  return (
    <button
      type="button"
      data-testid={params.testId ?? `open-trends-from-${params.sourceWorkspace}`}
      disabled={busy}
      onClick={() => void handleOpenTrends()}
      className={
        params.className ??
        "inline-flex items-center gap-1.5 min-h-[44px] rounded-xl border border-[#CFBEF6] bg-[#F1EEFF] hover:bg-[#E5DFFF] px-3 py-1.5 text-sm font-bold text-[#5032A9] transition-colors cursor-pointer whitespace-nowrap shrink-0"
      }
    >
      <TrendingUp className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>{busy ? "열기 중..." : params.label}</span>
    </button>
  );
}

export function useTrendIncomingApply(destination: TrendDestination) {
  const [pendingApply, setPendingApply] = useState<StoredTrendApplyPayload | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<StoredTrendApplyPayload | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const key = `credeal:trend-apply-latest:${destination}`;
      const raw = window.sessionStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw) as StoredTrendApplyPayload;
      if (parsed && parsed.appliedContent?.body) {
        setPendingApply(parsed);
      }
    } catch {
      // ignore storage errors
    }
  }, [destination]);

  const consumePending = useCallback(() => {
    if (typeof window === "undefined") return;
    if (pendingApply) setUndoSnapshot(pendingApply);
    setPendingApply(null);
    try {
      window.sessionStorage.removeItem(`credeal:trend-apply-latest:${destination}`);
    } catch {
      // ignore
    }
  }, [destination, pendingApply]);

  const dismissPending = useCallback(() => {
    setPendingApply(null);
    try {
      window.sessionStorage.removeItem(`credeal:trend-apply-latest:${destination}`);
    } catch {
      // ignore
    }
  }, [destination]);

  return {
    pendingApply,
    undoSnapshot,
    consumePending,
    dismissPending,
    clearUndoSnapshot: () => setUndoSnapshot(null),
  };
}

export function TrendIncomingBanner(props: {
  payload: StoredTrendApplyPayload;
  onApply: (payload: StoredTrendApplyPayload) => void;
  onDismiss: () => void;
  onUndo?: () => void;
  appliedDone?: boolean;
}) {
  const { payload, onApply, onDismiss, onUndo, appliedDone } = props;
  return (
    <div
      data-testid={`trend-incoming-banner-${payload.appliedTarget}`}
      className="rounded-xl border border-[#CFBEF6] bg-[#F1EEFF]/80 p-3 space-y-2 text-sm text-[#19253B]"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5">
          <p className="font-extrabold text-[#5032A9]">
            시장동향 검토 문안 · {payload.appliedContent.title}
          </p>
          <p className="text-xs font-semibold text-[#52617A]">{payload.appliedContent.scopeLine}</p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="시장동향 문안 닫기"
          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#5032A9] hover:bg-white cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      <p className="rounded-lg bg-white p-2.5 text-sm leading-relaxed border border-[#DFD6FF]">
        {payload.appliedContent.body}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {!appliedDone ? (
          <button
            type="button"
            data-testid={`trend-banner-apply-${payload.appliedTarget}`}
            onClick={() => onApply(payload)}
            className="min-h-[44px] rounded-xl bg-[#214FD0] hover:bg-[#153DA9] px-3.5 text-sm font-extrabold text-white cursor-pointer"
          >
            초안에 반영
          </button>
        ) : (
          onUndo && (
            <button
              type="button"
              data-testid={`trend-banner-undo-${payload.appliedTarget}`}
              onClick={onUndo}
              className="inline-flex items-center gap-1 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-[#19253B] cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>되돌리기</span>
            </button>
          )
        )}
      </div>
    </div>
  );
}
