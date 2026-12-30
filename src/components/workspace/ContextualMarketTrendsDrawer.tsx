"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, RotateCcw, TrendingUp, X } from "lucide-react";
import type { AxiosUnitIssue } from "@/domain/magazine/types";
import type {
  CompactRegionalFactItem,
  CompactRegionalFactSheet,
} from "@/domain/trends/analysis-engine";
import {
  WORKSPACE_COLLAPSE_LEFT_RAIL_EVENT,
  WORKSPACE_LEFT_RAIL_EXPANDED_EVENT,
} from "./WorkspaceShell";

export type TrendDrawerRegionKey =
  | "gbd"
  | "seongsu"
  | "ybd"
  | "mapo"
  | "songpa"
  | "bundang"
  | "cbd"
  | "seoul_all";

export const TREND_DRAWER_REGIONS: ReadonlyArray<{
  key: TrendDrawerRegionKey;
  label: string;
}> = [
  { key: "gbd", label: "강남·서초" },
  { key: "seongsu", label: "성수" },
  { key: "ybd", label: "여의도" },
  { key: "mapo", label: "마포·홍대" },
  { key: "songpa", label: "송파" },
  { key: "bundang", label: "분당·판교" },
  { key: "cbd", label: "종로·중구" },
  { key: "seoul_all", label: "서울 전체" },
];

const REGION_KEY_SET = new Set<string>(TREND_DRAWER_REGIONS.map((r) => r.key));

/**
 * Korean district / dong address or preference text -> canonical Trend API region key.
 * Pure client-safe helper (zero Node imports).
 */
export function resolveTrendRegionKeyFromText(
  text?: string | null,
): TrendDrawerRegionKey {
  const raw = String(text ?? "").trim().toLowerCase();
  if (!raw) return "gbd";
  if (REGION_KEY_SET.has(raw)) {
    return raw as TrendDrawerRegionKey;
  }
  if (/성수|성동|왕십리|뚝섬|seongsu/.test(raw)) return "seongsu";
  if (/여의도|영등포|당산|문래|ybd/.test(raw)) return "ybd";
  if (/마포|서교|합정|연남|공덕|상수|홍대|망원|mapo/.test(raw)) return "mapo";
  if (/송파|잠실|석촌|방이|문정|가락|songpa/.test(raw)) return "songpa";
  if (/분당|판교|성남|정자|서현|수내|bundang/.test(raw)) return "bundang";
  if (/종로|중구|을지로|명동|광화문|시청|충무로|인사동|cbd/.test(raw)) return "cbd";
  if (/강남|서초|역삼|논현|신사|청담|삼성|대치|학동|도곡|방배|압구정|반포|gbd/.test(raw)) {
    return "gbd";
  }
  if (/서울\s*전체|서울권|서울|seoul/.test(raw)) return "seoul_all";
  return "gbd";
}

export interface ContextualTrendInsertPayload {
  regionKey: TrendDrawerRegionKey;
  regionLabel: string;
  topicKey: string;
  label: string;
  headline: string;
  primaryMetric: string;
  deltaText: string;
  periodLabel: string;
  asOf: string;
  factLine: string;
  sourceCitation: string;
  formattedSnippet: string;
  insertMode?: "card" | "comment";
  v115CardAsset?: AxiosUnitIssue;
  brokerCommentSnippet?: string;
  imBlockText?: string;
  dealcardMemoText?: string;
}

export interface ContextualMarketTrendsDrawerProps {
  open: boolean;
  onClose: () => void;
  initialRegionKey?: string | null;
  contextHintText?: string | null;
  workspace: "magazine" | "im" | "dealcards" | "inbox";
  onInsertFact?: (payload: ContextualTrendInsertPayload) => void;
  onUndoLastInsert?: (() => void) | null;
  lastInsertedLabel?: string | null;
}

function buildFactSnippet(
  item: CompactRegionalFactItem,
  fallbackAsOf: string,
): { sourceCitation: string; formattedSnippet: string } {
  const cleanFact = item.factLine.trim();
  const dateStamp = (item.asOf || fallbackAsOf || "").slice(0, 10) || "최신";
  const cleanPeriod = item.periodLabel?.trim() || "최근";
  const natural = item.naturalCitation?.trim();
  // sourceCitation preserves Claim-IR contract token while UI & formattedSnippet use natural Korean copy
  const sourceCitation = `(기준: ${cleanPeriod} · ${dateStamp} · 공공 실거래/시장 DB)`;
  const formattedSnippet =
    item.brokerCommentSnippet?.trim() ||
    (natural ? `${natural} ${cleanFact}` : cleanFact.includes("기준") ? cleanFact : `${cleanPeriod} 기준 ${cleanFact}`);
  return { sourceCitation, formattedSnippet };
}

function formatDrawerDateStamp(rawAsOf: string | undefined, periodLabel?: string): string {
  const clean = String(rawAsOf || "").trim();
  if (/^\d{4}-\d{2}$/.test(clean)) {
    return `${clean.replace("-", ".")} 기준`;
  }
  const periodYm = String(periodLabel || "").trim().match(/^(\d{4})\.(\d{1,2})$/);
  if (periodYm) {
    return `${periodYm[1]}.${periodYm[2].padStart(2, "0")} 기준`;
  }
  const ymd = clean.slice(0, 10);
  return ymd ? `${ymd} 기준` : "최신 기준";
}

function isFactItemUnavailable(
  item: CompactRegionalFactItem,
  sheetSynthetic: boolean,
): boolean {
  if (sheetSynthetic) return true;
  if (
    item.availabilityState === "no_data" ||
    item.availabilityState === "delayed" ||
    item.availabilityState === "withheld"
  ) {
    return true;
  }
  if (/^(?:0원|산출\s*보류|신고\s*집계\s*중|자료\s*없음|수신\s*대기|수집\s*지연)/.test(String(item.primaryMetric || "").trim())) {
    return true;
  }
  return !item.factLine || item.factLine.trim().length === 0;
}

export function ContextualMarketTrendsDrawer({
  open,
  onClose,
  initialRegionKey,
  contextHintText,
  workspace,
  onInsertFact,
  onUndoLastInsert,
  lastInsertedLabel,
}: ContextualMarketTrendsDrawerProps) {
  const autoRegionKey = useMemo<TrendDrawerRegionKey>(() => {
    if (initialRegionKey && initialRegionKey.trim()) {
      return resolveTrendRegionKeyFromText(initialRegionKey);
    }
    return resolveTrendRegionKeyFromText(contextHintText);
  }, [initialRegionKey, contextHintText]);

  const [manualRegionKey, setManualRegionKey] =
    useState<TrendDrawerRegionKey | null>(null);
  const selectedRegion = manualRegionKey ?? autoRegionKey;

  const [sheet, setSheet] = useState<CompactRegionalFactSheet | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [briefCopied, setBriefCopied] = useState(false);
  const [isExpandedWidth, setIsExpandedWidth] = useState(false);
  const [insertedTopicKeys, setInsertedTopicKeys] = useState<Record<string, boolean>>({});
  const lastInsertedKeyRef = useRef<string | null>(null);

  const wasOpenRef = useRef(false);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  // 1-Drawer-at-a-Time: collapse the list rail when this drawer opens
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (open && !wasOpenRef.current) {
      window.dispatchEvent(new CustomEvent(WORKSPACE_COLLAPSE_LEFT_RAIL_EVENT));
      window.setTimeout(() => {
        closeBtnRef.current?.focus({ preventScroll: true });
      }, 0);
    }
    wasOpenRef.current = open;
  }, [open]);

  // Close when the user explicitly expands the list rail or presses Escape
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const handleRailExpanded = () => {
      onCloseRef.current();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener(WORKSPACE_LEFT_RAIL_EXPANDED_EVENT, handleRailExpanded);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener(
        WORKSPACE_LEFT_RAIL_EXPANDED_EVENT,
        handleRailExpanded,
      );
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  // Fetch live DB compactFactSheet for the active region whenever open or region changes
  useEffect(() => {
    if (!open || typeof fetch !== "function") return;
    const controller = new AbortController();
    let cancelled = false;
    setStatus("loading");
    setErrorMessage(null);

    fetch(`/api/broker/trends?region=${encodeURIComponent(selectedRegion)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP_${res.status}`);
        }
        const json = (await res.json()) as {
          ok?: boolean;
          compactFactSheet?: CompactRegionalFactSheet | null;
        };
        if (cancelled) return;
        if (!json?.ok || !json.compactFactSheet) {
          setSheet(null);
          setStatus("error");
          setErrorMessage("시장동향 자료 형식을 확인하지 못했습니다.");
          return;
        }
        setSheet(json.compactFactSheet);
        setStatus("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        if (err && typeof err === "object" && (err as { name?: string }).name === "AbortError") {
          return;
        }
        setSheet(null);
        setStatus("error");
        setErrorMessage("시장동향을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, selectedRegion, retryNonce]);

  const handleClose = useCallback(() => {
    setManualRegionKey(null);
    onClose();
  }, [onClose]);

  const handleInsert = useCallback(
    (item: CompactRegionalFactItem, insertMode: "card" | "comment" = "card") => {
      if (!sheet || isFactItemUnavailable(item, Boolean(sheet.synthetic))) return;
      const insertKey = `${selectedRegion}:${item.topicKey}`;
      lastInsertedKeyRef.current = insertKey;
      setInsertedTopicKeys((prev) => ({ ...prev, [insertKey]: true }));
      const { sourceCitation, formattedSnippet } = buildFactSnippet(item, sheet.asOf);
      const regionEntry = TREND_DRAWER_REGIONS.find((r) => r.key === selectedRegion);
      onInsertFact?.({
        regionKey: selectedRegion,
        regionLabel: sheet.regionLabel || regionEntry?.label || "강남·서초",
        topicKey: item.topicKey,
        label: item.label,
        headline: item.headline,
        primaryMetric: item.primaryMetric,
        deltaText: item.deltaText,
        periodLabel: item.periodLabel,
        asOf: item.asOf || sheet.asOf,
        factLine: item.factLine,
        sourceCitation,
        formattedSnippet,
        insertMode,
        v115CardAsset: item.v115CardAsset,
        brokerCommentSnippet: item.brokerCommentSnippet,
        imBlockText: item.imBlockText,
        dealcardMemoText: item.dealcardMemoText,
      });
    },
    [onInsertFact, selectedRegion, sheet],
  );

  const handleCopyBrief = useCallback(async () => {
    const text = sheet?.pbKakaoBrief?.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setBriefCopied(true);
      window.setTimeout(() => setBriefCopied(false), 2000);
    } catch {
      setBriefCopied(false);
    }
  }, [sheet?.pbKakaoBrief]);

  if (!open) return null;

  const rawItems = (sheet?.items ?? []).slice(0, 4);
  const isConfirmedZeroTxSheet = rawItems.some(
    (it) => it.topicKey === "tx_concentration" && it.availabilityState === "no_data",
  );
  const displayItems = isConfirmedZeroTxSheet
    ? [
        ...rawItems.filter(
          (it) => it.topicKey === "vacancy_compare" || it.topicKey === "bok_rates",
        ),
        ...rawItems.filter((it) => it.topicKey === "tx_concentration"),
      ]
    : rawItems;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" data-testid="contextual-trends-drawer-root">
      <button
        type="button"
        aria-label="시장동향 서랍 닫기"
        onClick={handleClose}
        className="absolute inset-0 bg-slate-900/35 cursor-pointer"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="시장동향 근거 서랍"
        data-testid="contextual-trends-drawer"
        data-expanded={isExpandedWidth ? "true" : "false"}
        className={`relative z-10 flex h-full w-full flex-col bg-white border-l border-[#CBD5E1] shadow-2xl transition-[max-width] duration-200 ${
          isExpandedWidth ? "max-w-[760px]" : "max-w-[420px]"
        }`}
      >
        <header className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <TrendingUp className="h-5 w-5 text-[#1D4ED8] shrink-0" aria-hidden="true" />
            <h2 className="text-lg font-extrabold text-[#0F172A] truncate">
              시장동향
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <select
              data-testid="trends-drawer-region-select"
              aria-label="권역 선택"
              value={selectedRegion}
              onChange={(e) =>
                setManualRegionKey(e.target.value as TrendDrawerRegionKey)
              }
              className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-sm font-bold text-[#0F172A] cursor-pointer"
            >
              {TREND_DRAWER_REGIONS.map((region) => (
                <option key={region.key} value={region.key}>
                  {region.label}
                </option>
              ))}
            </select>
            <button
              ref={closeBtnRef}
              type="button"
              data-testid="trends-drawer-close-btn"
              aria-label="닫기"
              onClick={handleClose}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#334155] hover:bg-slate-50 cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto overscroll-y-contain p-3 space-y-2">
          {lastInsertedLabel && onUndoLastInsert && (
            <div
              data-testid="trends-drawer-undo-bar"
              className="flex items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-950"
            >
              <span className="font-bold truncate">
                반영됨 · {lastInsertedLabel}
              </span>
              <button
                type="button"
                data-testid="trends-drawer-undo-btn"
                onClick={() => {
                  const k = lastInsertedKeyRef.current;
                  if (k) {
                    setInsertedTopicKeys((prev) => {
                      const next = { ...prev };
                      delete next[k];
                      return next;
                    });
                    lastInsertedKeyRef.current = null;
                  }
                  onUndoLastInsert();
                }}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-emerald-400 bg-white px-3 text-sm font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>되돌리기</span>
              </button>
            </div>
          )}

          {status === "loading" && (
            <div
              data-testid="trends-drawer-loading"
              role="status"
              className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 text-center text-sm font-semibold text-[#475569]"
            >
              시장동향 불러오는 중…
            </div>
          )}

          {status === "error" && (
            <div
              data-testid="trends-drawer-error"
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-4 space-y-3 text-sm text-rose-950"
            >
              <p className="font-bold">{errorMessage || "시장동향을 불러오지 못했습니다."}</p>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-rose-300 bg-white px-4 font-bold text-rose-900 hover:bg-rose-100 cursor-pointer"
              >
                다시 시도
              </button>
            </div>
          )}

          {status === "ready" && displayItems.length === 0 && (
            <div
              data-testid="trends-drawer-empty"
              className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 text-center text-sm font-semibold text-[#475569]"
            >
              선택한 권역의 최근 시장 자료가 없습니다.
            </div>
          )}

          {status === "ready" && displayItems.length > 0 && (
            <div className="space-y-2">
              {displayItems.map((item) => {
                const unavailable = isFactItemUnavailable(
                  item,
                  Boolean(sheet?.synthetic),
                );
                const dateStampLabel = formatDrawerDateStamp(
                  item.asOf || sheet?.asOf,
                  item.periodLabel,
                );
                const isProvisionalAgg = /신고\s*집계\s*중/.test(item.primaryMetric || "");
                const isWithheldSample =
                  item.availabilityState === "withheld" ||
                  /산출\s*보류/.test(item.primaryMetric || "");
                const isConfirmedZeroTxItem =
                  item.topicKey === "tx_concentration" &&
                  item.availabilityState === "no_data" &&
                  /거래\s*없음/.test(item.primaryMetric || "");
                const unavailableBadgeLabel = isProvisionalAgg
                  ? "신고 집계 중"
                  : isWithheldSample
                    ? "산출 보류"
                    : isConfirmedZeroTxItem
                      ? "거래 없음"
                      : "자료 없음";
                const isProvisional30d =
                  Boolean((item as { provisional?: boolean }).provisional) ||
                  /최근\s*30일/.test(String(item.periodLabel || ""));
                return (
                  <article
                    key={item.topicKey}
                    data-testid={`trends-drawer-card-${item.topicKey}`}
                    className="rounded-xl border border-[#CBD5E1] bg-white p-3 flex flex-col gap-1.5 tabular-nums"
                  >
                    {/* 1행: 토픽 라벨 + 기간 배지 */}
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <p className="text-sm font-bold text-[#475569] truncate">
                        {item.label}
                      </p>
                      <span className="shrink-0 rounded-md bg-[#F1F5F9] px-2 py-0.5 text-sm font-semibold text-[#334155]">
                        {item.periodLabel}
                      </span>
                    </div>
                    {item.scopeBadge && (
                      <p
                        data-testid={`trends-drawer-scope-${item.topicKey}`}
                        className="text-sm font-semibold text-[#334155] break-keep leading-tight"
                      >
                        {`표본 · ${item.scopeBadge.replace(/\s*표본$/, "").trim()}`}
                      </p>
                    )}

                    {/* 2행: 핵심 수치 + 변동/비교 */}
                    {unavailable ? (
                      <div className="space-y-1">
                        <span
                          data-testid={`trends-drawer-nodata-${item.topicKey}`}
                          className="inline-flex shrink-0 items-center rounded-md border border-[#CBD5E1] bg-[#F1F5F9] px-2.5 py-0.5 text-sm font-bold text-[#475569]"
                        >
                          {unavailableBadgeLabel}
                        </span>
                        {(isProvisionalAgg || isWithheldSample || isConfirmedZeroTxItem) && item.deltaText && (
                          <p className="text-sm font-medium text-[#475569] break-keep leading-snug">
                            {item.deltaText}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1.5 min-w-0">
                        <p className="text-base font-extrabold leading-snug text-[#0F172A] break-keep">
                          {item.primaryMetric}
                        </p>
                        {item.deltaText && (
                          <p className="text-sm font-semibold text-[#1D4ED8] break-keep leading-snug">
                            {item.deltaText}
                          </p>
                        )}
                        {isExpandedWidth && item.factLine && (
                          <div
                            data-testid={`trends-drawer-expanded-detail-${item.topicKey}`}
                            className="mt-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#334155] space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                              <span className="font-bold text-[#0F172A]">기간·기준</span>
                              <span className="tabular-nums font-medium text-[#475569]">
                                {item.periodLabel || dateStampLabel}
                              </span>
                            </div>
                            <p className="text-sm leading-relaxed break-keep">
                              {item.factLine}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 3행: 자연어 출처·기준일 + 우측 정렬 액션 버튼 (상단 기간 배지와 중복 제거) */}
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F1F5F9]">
                      <span className="text-sm font-medium text-[#64748B] break-keep min-w-0">
                        {(() => {
                          const stripDupPeriod = (rawCit: string): string => {
                            const p = (item.periodLabel || "").trim();
                            if (!p) return rawCit;
                            const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                            return rawCit
                              .replace(new RegExp(`\\s+${escaped}\\s*기준$`), "")
                              .trim() || rawCit;
                          };
                          if (unavailable) {
                            return isProvisionalAgg
                              ? "신고 기한(30일) 내 잠정"
                              : isWithheldSample
                                ? "표본 3건 미만 보류"
                                : isConfirmedZeroTxItem
                                  ? "국토교통부 실거래가"
                                  : "확인된 실거래·지표 없음";
                          }
                          const compactCit = stripDupPeriod(item.naturalCitation ?? dateStampLabel);
                          return isProvisional30d
                            ? `${compactCit} · 신고 기한 내 잠정`
                            : compactCit;
                        })()}
                      </span>
                      <div className="flex items-center justify-end gap-1.5 shrink-0">
                        {workspace === "magazine" && !unavailable && (
                          <button
                            type="button"
                            data-testid={`trends-drawer-insert-comment-${item.topicKey}`}
                            onClick={() => handleInsert(item, "comment")}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-bold text-[#334155] hover:bg-slate-50 cursor-pointer"
                          >
                            코멘트
                          </button>
                        )}
                        <button
                          type="button"
                          data-testid={`trends-drawer-insert-${item.topicKey}`}
                          data-inserted={insertedTopicKeys[`${selectedRegion}:${item.topicKey}`] ? "true" : "false"}
                          disabled={unavailable}
                          aria-disabled={unavailable}
                          onClick={() => handleInsert(item, "card")}
                          className={`inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg px-3.5 text-sm font-bold transition-colors ${
                            unavailable
                              ? "sr-only pointer-events-none opacity-0"
                              : insertedTopicKeys[`${selectedRegion}:${item.topicKey}`]
                                ? "border border-emerald-400 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                                : "border border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE] cursor-pointer"
                          }`}
                        >
                          {insertedTopicKeys[`${selectedRegion}:${item.topicKey}`] ? "넣음 ✓" : "넣기"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <footer className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 shrink-0 space-y-2">
          {status === "ready" && sheet?.pbKakaoBrief && !sheet.synthetic && (
            <button
              type="button"
              data-testid="trends-drawer-copy-brief-btn"
              onClick={handleCopyBrief}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-bold text-[#0F172A] hover:bg-slate-50 cursor-pointer"
            >
              {briefCopied ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  <span>카톡 3줄 시황 복사됨</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 text-[#475569]" aria-hidden="true" />
                  <span>카톡 3줄 시황 복사</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            data-testid="trends-drawer-expand-btn"
            aria-expanded={isExpandedWidth}
            onClick={() => setIsExpandedWidth((prev) => !prev)}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-bold text-[#1E293B] hover:bg-slate-50 cursor-pointer"
          >
            {isExpandedWidth ? "기본 폭으로 줄이기" : "전체 시장동향 펼쳐보기"}
          </button>
        </footer>
      </aside>
    </div>
  );
}
