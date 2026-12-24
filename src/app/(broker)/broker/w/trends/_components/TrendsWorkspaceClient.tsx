"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  MapPin,
  RotateCcw,
  Star,
} from "lucide-react";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import type { UnifiedRelatedNewsItem } from "@/domain/trends/unified-market-snapshot";
import type {
  TrendAnalysisDetail,
  TrendApplyResult,
  TrendAudienceRole,
  TrendCadence,
  TrendContextRecord,
  TrendDestination,
  TrendPopulation,
  TrendTopicGroup,
} from "@/domain/trends/types";

const REGION_OPTIONS = [
  { key: "gbd", label: "강남·서초" },
  { key: "seongsu", label: "성수·서울숲" },
  { key: "ybd", label: "여의도·영등포" },
  { key: "mapo", label: "마포·홍대" },
  { key: "songpa", label: "송파·잠실·문정" },
  { key: "bundang", label: "분당·판교" },
  { key: "cbd", label: "종로·중구(도심)" },
  { key: "seoul_all", label: "서울 전체" },
] as const;

const TOPIC_GROUPS: readonly (TrendTopicGroup | "전체")[] = [
  "전체",
  "거래·가격",
  "금리",
  "임대·공급",
] as const;

const DESTINATION_LABELS: Record<TrendDestination, string> = {
  magazine: "부동산뉴스",
  im: "제안서(IM)",
  dealcards: "딜카드",
  inbox: "고객 소통",
};

const CADENCE_LABELS: Record<TrendCadence, string> = {
  daily: "일간",
  weekly: "주간",
  monthly: "월간",
};

export interface TrendsWorkspaceClientProps {
  initialDetails?: TrendAnalysisDetail[];
  initialRegionKey?: string;
}

export function TrendsWorkspaceClient({
  initialDetails = [],
  initialRegionKey = "gbd",
}: TrendsWorkspaceClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const urlContextId = searchParams.get("contextId") || "";
  const urlDestination = searchParams.get("dest") as TrendDestination | null;
  const urlAnalysisId = searchParams.get("analysisId") || "";
  const urlRegion = searchParams.get("region") || initialRegionKey;

  const urlFilter = searchParams.get("filter");
  const [regionKey, setRegionKey] = useState<string>(urlRegion || "gbd");
  const [population, setPopulation] = useState<TrendPopulation>("whole_ge5");
  const [excludeLargest, setExcludeLargest] = useState<boolean>(false);
  const [filterMode, setFilterMode] = useState<"all" | "bookmarked">(
    urlFilter === "bookmarked" ? "bookmarked" : "all",
  );
  const [topicGroup, setTopicGroup] = useState<TrendTopicGroup | "전체">("전체");
  const [mobileFilterOpen, setMobileFilterOpen] = useState<boolean>(false);

  const [details, setDetails] = useState<TrendAnalysisDetail[]>(initialDetails);
  const [selectedId, setSelectedId] = useState<string>(
    urlAnalysisId || initialDetails[0]?.analysisId || "",
  );
  const [bookmarks, setBookmarks] = useState<Set<string>>(() => {
    const s = new Set<string>();
    for (const d of initialDetails) {
      if (d.bookmarked) s.add(d.analysisId);
    }
    return s;
  });

  const [isLoadingList, setIsLoadingList] = useState<boolean>(initialDetails.length === 0);
  const [isBasisPending, setIsBasisPending] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showSources, setShowSources] = useState<boolean>(false);
  const [showTable, setShowTable] = useState<boolean>(true);

  const [destination, setDestination] = useState<TrendDestination>(
    urlDestination && urlDestination in DESTINATION_LABELS ? urlDestination : "magazine",
  );
  const [audienceRole, setAudienceRole] = useState<TrendAudienceRole>("buyer");
  const [magazineCadence, setMagazineCadence] = useState<TrendCadence>("weekly");
  const [keepManualEdit, setKeepManualEdit] = useState<boolean>(true);
  const [reviewConfirmed, setReviewConfirmed] = useState<boolean>(true);
  const [isApplyModalOpen, setIsApplyModalOpen] = useState<boolean>(false);
  const [isApplying, setIsApplying] = useState<boolean>(false);
  const [appliedHistory, setAppliedHistory] = useState<TrendApplyResult[]>([]);
  const [applyErrorBanner, setApplyErrorBanner] = useState<string | null>(null);
  const [conflictModal, setConflictModal] = useState<TrendApplyResult | null>(null);

  const [incomingContext, setIncomingContext] = useState<TrendContextRecord | null>(null);
  const [liveStatusAnnouncement, setLiveStatusAnnouncement] = useState<string>("");
  const [relatedNews, setRelatedNews] = useState<UnifiedRelatedNewsItem[]>([]);
  const [pbKakaoBrief, setPbKakaoBrief] = useState<string>("");
  const [briefCopied, setBriefCopied] = useState<boolean>(false);

  // Race-condition protection: monotonic requestSeq + AbortController
  const requestSeqRef = useRef<number>(0);
  const abortRef = useRef<AbortController | null>(null);

  const fetchTrends = useCallback(
    async (opts: {
      region: string;
      pop: TrendPopulation;
      exLargest: boolean;
    }) => {
      const seq = ++requestSeqRef.current;
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setIsBasisPending(true);
      setLoadError(null);
      try {
        const qs = new URLSearchParams({
          region: opts.region,
          population: opts.pop,
          excludeLargest: opts.exLargest ? "1" : "0",
        });
        const res = await fetch(`/api/broker/trends?${qs.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          details?: TrendAnalysisDetail[];
          relatedNews?: UnifiedRelatedNewsItem[];
          pbKakaoBrief?: string;
          error?: { message?: string };
        } | null;

        // Ignore stale out-of-order responses
        if (seq !== requestSeqRef.current) return;

        if (!res.ok || !json?.ok || !Array.isArray(json.details)) {
          setLoadError(json?.error?.message ?? "시장동향 자료를 불러오지 못했습니다.");
          setIsLoadingList(false);
          setIsBasisPending(false);
          return;
        }

        const nextDetails = json.details;
        setDetails(nextDetails);
        setRelatedNews(Array.isArray(json.relatedNews) ? json.relatedNews : []);
        setPbKakaoBrief(typeof json.pbKakaoBrief === "string" ? json.pbKakaoBrief : "");
        const bmSet = new Set<string>();
        for (const item of nextDetails) {
          if (item.bookmarked) bmSet.add(item.analysisId);
        }
        setBookmarks((prev) => {
          const merged = new Set(prev);
          for (const id of bmSet) merged.add(id);
          return merged;
        });

        setSelectedId((prev) => {
          const prevTopic = prev.split(":")[2];
          if (nextDetails.some((d) => d.analysisId === prev)) return prev;
          if (prevTopic) {
            const byTopic = nextDetails.find((d) => d.topicKey === prevTopic);
            if (byTopic) return byTopic.analysisId;
          }
          return nextDetails[0]?.analysisId ?? "";
        });
        setIsLoadingList(false);
        setIsBasisPending(false);
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        if (seq !== requestSeqRef.current) return;
        setLoadError("시장동향 서버와 통신하지 못했습니다. 다시 불러오기를 눌러 주세요.");
        setIsLoadingList(false);
        setIsBasisPending(false);
      }
    },
    [],
  );

  useEffect(() => {
    void fetchTrends({
      region: regionKey,
      pop: population,
      exLargest: excludeLargest,
    });
    return () => {
      abortRef.current?.abort();
    };
  }, [regionKey, population, excludeLargest, fetchTrends]);

  useEffect(() => {
    if (!urlContextId) return;
    let cancelled = false;
    fetch(`/api/broker/trends/handoff?contextId=${encodeURIComponent(urlContextId)}`, {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { ok?: boolean; context?: TrendContextRecord } | null) => {
        if (cancelled || !json?.ok || !json.context) return;
        const c = json.context;
        setIncomingContext(c);
        if (c.sourceWorkspace && c.sourceWorkspace !== "home") {
          setDestination(c.sourceWorkspace);
        }
        if (c.cadence) {
          setMagazineCadence(c.cadence);
        }
        if (c.regionKey && REGION_OPTIONS.some((r) => r.key === c.regionKey)) {
          setRegionKey(c.regionKey);
        }
        if (c.analysisId) {
          setSelectedId(c.analysisId);
        }
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      cancelled = true;
    };
  }, [urlContextId]);

  const visibleDetails = useMemo(() => {
    return details.filter((d) => {
      if (filterMode === "bookmarked" && !bookmarks.has(d.analysisId)) return false;
      if (topicGroup !== "전체" && d.topicGroup !== topicGroup) return false;
      return true;
    });
  }, [details, filterMode, bookmarks, topicGroup]);

  const activeDetail = useMemo<TrendAnalysisDetail | null>(() => {
    if (visibleDetails.length === 0) return null;
    return (
      visibleDetails.find((d) => d.analysisId === selectedId) ??
      visibleDetails[0] ??
      null
    );
  }, [visibleDetails, selectedId]);

  const handleToggleBookmark = useCallback(
    async (e: React.MouseEvent, targetId: string) => {
      e.stopPropagation();
      const currentlyBookmarked = bookmarks.has(targetId);
      const nextState = !currentlyBookmarked;

      setBookmarks((prev) => {
        const next = new Set(prev);
        if (nextState) next.add(targetId);
        else next.delete(targetId);
        return next;
      });
      setLiveStatusAnnouncement(
        nextState ? "저장한 동향에 추가했습니다." : "저장한 동향에서 뺐습니다.",
      );

      try {
        const res = await fetch("/api/broker/trends/bookmarks", {
          method: nextState ? "POST" : "DELETE",
          headers: { "Content-Type": "application/json" },
          body: nextState ? JSON.stringify({ analysisId: targetId, bookmarked: true }) : undefined,
        });
        if (!nextState) {
          await fetch(`/api/broker/trends/bookmarks?analysisId=${encodeURIComponent(targetId)}`, {
            method: "DELETE",
          });
        }
        if (!res.ok && nextState) {
          throw new Error("BOOKMARK_FAILED");
        }
      } catch {
        setBookmarks((prev) => {
          const rollback = new Set(prev);
          if (currentlyBookmarked) rollback.add(targetId);
          else rollback.delete(targetId);
          return rollback;
        });
      }
    },
    [bookmarks],
  );

  const canApplyActive = Boolean(
    activeDetail &&
      !isBasisPending &&
      activeDetail.state !== "withheld" &&
      activeDetail.availabilityState !== "withheld" &&
      activeDetail.availabilityState !== "delayed" &&
      (destination !== "magazine" ||
        activeDetail.previews.magazine.eligibleCadences.includes(magazineCadence)),
  );

  const executeApplyHandoff = useCallback(async () => {
    if (!activeDetail || !canApplyActive || isApplying) return;
    setIsApplying(true);
    setApplyErrorBanner(null);

    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const contextId = incomingContext?.contextId || `direct:${destination}`;

    const body =
      destination === "magazine"
        ? {
            analysisId: activeDetail.analysisId,
            analysisRevision: activeDetail.revision,
            requestId,
            contextId,
            population,
            excludeLargest,
            keepManualEdit,
            destination: "magazine" as const,
            mode: "review_one" as const,
            role: audienceRole,
            cadence: magazineCadence,
            editionId: incomingContext?.draftId || "draft-current",
            expectedDraftVersion: incomingContext?.draftVersion || 1,
            stableSlotId:
              incomingContext?.stableSlotId ||
              `slot-${activeDetail.previews.magazine.channel}`,
            beforeDigest: incomingContext?.beforeDigest || "none",
          }
        : destination === "im"
          ? {
              analysisId: activeDetail.analysisId,
              analysisRevision: activeDetail.revision,
              requestId,
              contextId,
              population,
              excludeLargest,
              destination: "im" as const,
              mode: "market_note" as const,
              imId: incomingContext?.draftId ?? undefined,
            }
          : destination === "dealcards"
            ? {
                analysisId: activeDetail.analysisId,
                analysisRevision: activeDetail.revision,
                requestId,
                contextId,
                population,
                excludeLargest,
                destination: "dealcards" as const,
                mode: "private_check" as const,
                buildingId: incomingContext?.draftId ?? undefined,
              }
            : {
                analysisId: activeDetail.analysisId,
                analysisRevision: activeDetail.revision,
                requestId,
                contextId,
                population,
                excludeLargest,
                destination: "inbox" as const,
                mode: "draft_only" as const,
                threadId: incomingContext?.draftId ?? undefined,
                role: audienceRole,
              };

    try {
      const res = await fetch("/api/broker/trends/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => null)) as TrendApplyResult | null;

      if (res.status === 409 && json) {
        setConflictModal(json);
        setIsApplyModalOpen(false);
        setIsApplying(false);
        return;
      }
      if (!res.ok || !json?.ok) {
        setApplyErrorBanner(json?.message ?? "적용하지 못했습니다. 다시 확인해 주세요.");
        setIsApplying(false);
        return;
      }

      setAppliedHistory((prev) => [json, ...prev]);
      setIsApplyModalOpen(false);
      setLiveStatusAnnouncement(json.message);

      // Persist client handoff result safely in sessionStorage for non-destructive target return
      try {
        window.sessionStorage.setItem(
          `credeal:trend-apply-latest:${destination}`,
          JSON.stringify({
            ...json,
            analysisId: activeDetail.analysisId,
            regionLabel: activeDetail.regionLabel,
            periodLabel: activeDetail.periodLabel,
            keepManualEdit,
            contextId,
          }),
        );
      } catch {
        // ignore storage quota errors
      }
    } catch {
      setApplyErrorBanner("네트워크 오류로 적용하지 못했습니다. 잠시 후 다시 시도하세요.");
    } finally {
      setIsApplying(false);
    }
  }, [
    activeDetail,
    canApplyActive,
    isApplying,
    destination,
    audienceRole,
    magazineCadence,
    population,
    excludeLargest,
    keepManualEdit,
    incomingContext,
  ]);

  const handleUndoLastApply = useCallback(() => {
    setAppliedHistory((prev) => prev.slice(1));
    setLiveStatusAnnouncement("직전 반영 상태를 취소하고 복원했습니다.");
  }, []);

  const lastApplied = appliedHistory[0] ?? null;

  const listSlot = (
    <div className="space-y-3" data-testid="trends-list-column">
      {/* 모바일 1줄 필터 요약 토글 (Slide 4: 고정/필터 영역 축소로 목록 가시성 확보) */}
      <button
        type="button"
        data-testid="trends-mobile-filter-toggle"
        aria-expanded={mobileFilterOpen}
        onClick={() => setMobileFilterOpen((prev) => !prev)}
        className="lg:hidden w-full min-h-[44px] flex items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-[#E8EEF5] px-3.5 py-2 text-sm font-bold text-[#0F172A] cursor-pointer"
      >
        <span className="truncate">
          {REGION_OPTIONS.find((opt) => opt.key === regionKey)?.label ?? "권역"} ·{" "}
          {filterMode === "bookmarked" ? `저장 (${bookmarks.size})` : `전체 (${details.length})`}
          {topicGroup !== "전체" ? ` · ${topicGroup}` : ""}
        </span>
        <span className="shrink-0 text-[#334155]">
          {mobileFilterOpen ? "조건 접기 ▴" : "조건별 보기 ▾"}
        </span>
      </button>

      <div className={`${mobileFilterOpen ? "space-y-2" : "hidden lg:block lg:space-y-2"}`}>
        <label htmlFor="trends-region-select" className="block text-sm font-bold text-[#334155]">
          관심 권역
        </label>
        <select
          id="trends-region-select"
          data-testid="trends-region-select"
          value={regionKey}
          onChange={(e) => {
            setRegionKey(e.target.value);
          }}
          className="w-full min-h-[48px] rounded-xl border border-[#CFD7E4] bg-white px-3 text-base font-bold text-[#19253B]"
        >
          {REGION_OPTIONS.map((opt) => (
            <option key={opt.key} value={opt.key}>
              {opt.label}
            </option>
          ))}
        </select>

        <div
          role="group"
          aria-label="동향 보기 필터"
          className="grid grid-cols-2 gap-1 rounded-xl bg-[#E9EDF4] p-1"
        >
          <button
            type="button"
            data-testid="trends-filter-all"
            aria-pressed={filterMode === "all"}
            onClick={() => setFilterMode("all")}
            className={`min-h-[44px] rounded-lg px-2 text-sm font-bold cursor-pointer transition-colors ${
              filterMode === "all"
                ? "bg-white text-[#19253B] shadow-2xs"
                : "text-[#52617A] hover:text-[#19253B]"
            }`}
          >
            전체 ({details.length})
          </button>
          <button
            type="button"
            data-testid="trends-filter-bookmarked"
            aria-pressed={filterMode === "bookmarked"}
            onClick={() => setFilterMode("bookmarked")}
            className={`inline-flex items-center justify-center gap-1 min-h-[44px] rounded-lg px-2 text-sm font-bold cursor-pointer transition-colors ${
              filterMode === "bookmarked"
                ? "bg-white text-[#5032A9] shadow-2xs"
                : "text-[#52617A] hover:text-[#19253B]"
            }`}
          >
            <Star className="w-4 h-4" aria-hidden="true" />
            <span>저장한 동향 ({bookmarks.size})</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="주제 분류">
          {TOPIC_GROUPS.map((grp) => (
            <button
              key={grp}
              type="button"
              aria-pressed={topicGroup === grp}
              onClick={() => setTopicGroup(grp)}
              className={`min-h-[44px] px-3 py-1.5 rounded-full text-sm font-semibold border cursor-pointer transition-colors ${
                topicGroup === grp
                  ? "bg-[#F1EEFF] border-[#785DD7] text-[#5032A9]"
                  : "bg-white border-slate-200 text-[#475569] hover:bg-slate-50"
              }`}
            >
              {grp}
            </button>
          ))}
        </div>
      </div>

      {isLoadingList ? (
        <div className="space-y-2" aria-busy="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 rounded-xl bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : visibleDetails.length === 0 ? (
        <div
          data-testid="trends-list-empty"
          className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-sm text-[#475569]"
        >
          <p className="font-bold text-[#19253B]">
            {filterMode === "bookmarked" && bookmarks.size === 0
              ? "저장한 동향이 아직 없습니다. 관심 분석의 별표를 눌러 보관해 보세요."
              : "선택한 조건에 맞는 동향이 없습니다."}
          </p>
          <button
            type="button"
            data-testid="trends-reset-filters-btn"
            onClick={() => {
              setFilterMode("all");
              setTopicGroup("전체");
            }}
            className="min-h-[44px] text-sm font-extrabold text-[#1D4ED8] hover:underline cursor-pointer"
          >
            전체 동향 보기
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {visibleDetails.map((item) => {
            const isSelected = activeDetail?.analysisId === item.analysisId;
            const isBm = bookmarks.has(item.analysisId);
            return (
              <div
                key={item.analysisId}
                className={`relative rounded-xl border transition-all ${
                  isSelected
                    ? "bg-[#EFF6FF] border-[#93C5FD] shadow-[inset_3px_0_0_#1D4ED8]"
                    : "bg-white border-[#DBE2EC] hover:border-[#A78BFA]"
                }`}
              >
                <button
                  type="button"
                  data-testid={`trend-item-${item.analysisId}`}
                  aria-current={isSelected ? "true" : undefined}
                  onClick={() => {
                    setSelectedId(item.analysisId);
                    setLiveStatusAnnouncement(item.headline);
                  }}
                  className="w-full text-left p-3.5 pr-12 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-[#214FD0]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1 text-sm font-semibold text-[#5D6981]">
                    <span>
                      {item.regionLabel} · {item.periodLabel}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      {item.availabilityState === "withheld" && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-sm font-bold text-amber-900">
                          보류
                        </span>
                      )}
                      {item.availabilityState === "revised" && (
                        <span className="rounded bg-purple-100 px-1.5 py-0.5 text-sm font-bold text-[#5032A9]">
                          정정
                        </span>
                      )}
                      {item.provisional && (
                        <span className="rounded bg-amber-50 px-1.5 py-0.5 text-sm font-bold text-amber-800">
                          잠정
                        </span>
                      )}
                    </span>
                  </div>
                  <p className="mt-1 font-extrabold text-base text-[#19253B] leading-snug break-keep">
                    {item.shortTitle}
                  </p>
                </button>
                <button
                  type="button"
                  data-testid={`trend-bookmark-${item.analysisId}`}
                  aria-pressed={isBm}
                  aria-label={`${item.shortTitle} 즐겨찾기 ${isBm ? "해제" : "저장"}`}
                  onClick={(e) => void handleToggleBookmark(e, item.analysisId)}
                  className={`absolute right-2 top-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg cursor-pointer transition-colors ${
                    isBm
                      ? "text-[#1D4ED8] hover:bg-blue-100/70"
                      : "text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Star
                    className="w-5 h-5"
                    fill={isBm ? "currentColor" : "none"}
                    aria-hidden="true"
                  />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const maxBarValue = useMemo(() => {
    if (!activeDetail || activeDetail.bars.length === 0) return 1;
    return Math.max(1, ...activeDetail.bars.map((b) => Math.abs(b.totalValue)));
  }, [activeDetail]);

  const editorSlot = (
    <div className="space-y-4" data-testid="trends-center-analysis">
      {incomingContext && (
        <div
          data-testid="trends-incoming-context-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#CFBEF6] bg-[#F1EEFF] px-4 py-3 text-sm font-bold text-[#382580]"
        >
          <span>
            {DESTINATION_LABELS[incomingContext.sourceWorkspace === "home" ? "magazine" : incomingContext.sourceWorkspace]}에서 근거 확인 중
            {incomingContext.beforeText ? " · 기존 문구와 대조 가능" : ""}
          </span>
          <button
            type="button"
            data-testid="trends-return-source-btn"
            onClick={() => router.push(incomingContext.returnPath)}
            className="min-h-[44px] rounded-xl bg-white border border-[#CFBEF6] px-3 py-1.5 text-sm font-extrabold text-[#5032A9] hover:bg-purple-50 cursor-pointer"
          >
            ‹ 원래 작업으로 돌아가기
          </button>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          data-testid="trends-error-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 p-4 text-rose-950"
        >
          <span className="font-bold text-base">{loadError}</span>
          <button
            type="button"
            onClick={() =>
              void fetchTrends({ region: regionKey, pop: population, exLargest: excludeLargest })
            }
            className="min-h-[44px] rounded-xl border border-rose-400 bg-white px-4 font-bold cursor-pointer"
          >
            다시 불러오기
          </button>
        </div>
      )}

      {!activeDetail ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
          <h2 className="text-xl font-extrabold text-[#19253B]">선택한 조건에 맞는 동향이 없습니다</h2>
          <p className="text-base text-[#475569]">
            다른 권역 또는 전체 동향 필터로 돌아가 확인하실 수 있습니다.
          </p>
          <button
            type="button"
            onClick={() => {
              setFilterMode("all");
              setTopicGroup("전체");
            }}
            className="min-h-[48px] rounded-xl bg-[#F1EEFF] border border-[#CFBEF6] px-4 font-extrabold text-[#5032A9] cursor-pointer"
          >
            전체 동향 보기
          </button>
        </div>
      ) : (
        <>
          <article className="rounded-2xl border border-[#DBE2EC] bg-white p-4 sm:p-6 shadow-2xs space-y-4">
            {/* Scope & State Header */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[#475569]">
                <MapPin className="w-4 h-4 text-[#0F172A]" aria-hidden="true" />
                <span>
                  {activeDetail.regionLabel} · {activeDetail.periodLabel} · {activeDetail.topicLabel}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {activeDetail.synthetic && (
                  <span
                    data-testid="trends-synthetic-badge"
                    className="inline-flex items-center rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-sm font-bold text-amber-900"
                  >
                    시연·기준 데이터
                  </span>
                )}
                <span
                  data-testid="trends-state-pill"
                  className={`inline-flex items-center rounded-md px-2.5 py-0.5 text-sm font-bold ${
                    activeDetail.availabilityState === "withheld" ||
                    activeDetail.availabilityState === "delayed" ||
                    activeDetail.availabilityState === "no_data"
                      ? "bg-[#FFF1DA] text-[#855008]"
                      : activeDetail.availabilityState === "revised"
                        ? "bg-[#F1EEFF] text-[#5032A9]"
                        : "bg-[#E5F6F1] text-[#096454]"
                  }`}
                >
                  {activeDetail.availabilityState === "withheld"
                    ? "잠정 · 활용 보류"
                    : activeDetail.availabilityState === "delayed"
                      ? "수집 지연"
                      : activeDetail.availabilityState === "no_data"
                        ? "거래 0건"
                        : activeDetail.availabilityState === "revised"
                          ? "정정 반영"
                          : "집계 완료"}
                </span>
              </div>
            </div>

            {/* Headline Conclusion */}
            <div className="space-y-1.5">
              <h1
                data-testid="trends-detail-headline"
                className="text-xl sm:text-2xl font-extrabold text-[#19253B] leading-snug break-keep"
              >
                {activeDetail.headline}
              </h1>
              <p className="text-sm sm:text-base text-[#52617A] leading-relaxed">
                {activeDetail.subHeadline}
              </p>
            </div>

            {/* Dual KPIs (e.g. Total KRW AND Deal Count) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-y border-[#DBE2EC] py-4">
              {activeDetail.kpis.map((kpi, idx) => (
                <div
                  key={kpi.label}
                  className={`${idx === 1 ? "sm:border-l sm:border-[#DBE2EC] sm:pl-4" : ""}`}
                >
                  <p className="text-sm font-semibold text-[#52617A]">{kpi.label}</p>
                  <p className="mt-1 text-2xl font-extrabold text-[#19253B] tracking-tight">
                    {kpi.value}
                  </p>
                  <p
                    className={`mt-0.5 text-sm font-bold ${
                      kpi.tone === "positive"
                        ? "text-[#006D60]"
                        : kpi.tone === "negative"
                          ? "text-[#3552A8]"
                          : kpi.tone === "warn"
                            ? "text-[#855008]"
                            : "text-[#52617A]"
                    }`}
                  >
                    {kpi.deltaText}
                  </p>
                </div>
              ))}
            </div>

            {/* Basis Controls: Population & Exclude Largest */}
            {(activeDetail.populationToggleSupported || activeDetail.excludeLargestSupported) && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                {activeDetail.populationToggleSupported && (
                  <div
                    role="group"
                    aria-label="거래 금액 구간"
                    className="inline-flex rounded-xl bg-[#E9EDF4] p-1 gap-1"
                  >
                    <button
                      type="button"
                      data-testid="trends-pop-ge5"
                      aria-pressed={population === "whole_ge5"}
                      onClick={() => setPopulation("whole_ge5")}
                      className={`min-h-[44px] px-3 rounded-lg text-sm font-bold cursor-pointer ${
                        population === "whole_ge5"
                          ? "bg-white text-[#19253B] shadow-2xs"
                          : "text-[#52617A]"
                      }`}
                    >
                      전체(5억 이상)
                    </button>
                    <button
                      type="button"
                      data-testid="trends-pop-30-500"
                      aria-pressed={population === "whole_30_500"}
                      onClick={() => setPopulation("whole_30_500")}
                      className={`min-h-[44px] px-3 rounded-lg text-sm font-bold cursor-pointer ${
                        population === "whole_30_500"
                          ? "bg-white text-[#19253B] shadow-2xs"
                          : "text-[#52617A]"
                      }`}
                    >
                      30억~500억 원
                    </button>
                  </div>
                )}

                {activeDetail.excludeLargestSupported && (
                  <div
                    role="group"
                    aria-label="최고가 거래 제외 여부"
                    className="inline-flex rounded-xl bg-[#E9EDF4] p-1 gap-1"
                  >
                    <button
                      type="button"
                      data-testid="trends-adj-all"
                      aria-pressed={!excludeLargest}
                      onClick={() => setExcludeLargest(false)}
                      className={`min-h-[44px] px-3 rounded-lg text-sm font-bold cursor-pointer ${
                        !excludeLargest
                          ? "bg-white text-[#19253B] shadow-2xs"
                          : "text-[#52617A]"
                      }`}
                    >
                      전체 합산
                    </button>
                    <button
                      type="button"
                      data-testid="trends-adj-ex-largest"
                      aria-pressed={excludeLargest}
                      onClick={() => setExcludeLargest(true)}
                      className={`min-h-[44px] px-3 rounded-lg text-sm font-bold cursor-pointer ${
                        excludeLargest
                          ? "bg-white text-[#5032A9] shadow-2xs"
                          : "text-[#52617A]"
                      }`}
                    >
                      최고가 1건 제외
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Bar Chart (accessible, responsive, zero overlap even at 320px/21px) */}
            <figure className="space-y-3 pt-1" aria-label={activeDetail.chartTitle}>
              <figcaption className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base sm:text-lg font-extrabold text-[#19253B]">
                  {activeDetail.chartTitle}
                </h2>
                <span className="text-sm font-semibold text-[#52617A]">
                  단위: {activeDetail.unit}
                </span>
              </figcaption>

              <div className="space-y-3" data-testid="trends-chart-bars">
                {activeDetail.bars.map((bar) => {
                  const basePct = Math.min(
                    100,
                    Math.max(4, Math.round((Math.abs(bar.baseValue) / maxBarValue) * 100)),
                  );
                  const topPct =
                    bar.largestValue > 0
                      ? Math.min(
                          100 - basePct,
                          Math.max(4, Math.round((Math.abs(bar.largestValue) / maxBarValue) * 100)),
                        )
                      : 0;
                  return (
                    <div key={bar.label} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-sm font-bold text-[#19253B]">
                        <span>{bar.label}</span>
                        <span className="tabular-nums">
                          {bar.displayTotal}
                          {bar.displaySub ? ` (${bar.displaySub})` : ""}
                        </span>
                      </div>
                      <div className="h-8 w-full rounded-lg bg-[#EFF2F7] flex overflow-hidden">
                        <div
                          className="h-full bg-[#1E293B] transition-all"
                          style={{ width: `${bar.totalValue === 0 ? 0 : basePct}%` }}
                        />
                        {topPct > 0 && (
                          <div
                            className="h-full bg-[#AA96EE] transition-all"
                            style={{ width: `${topPct}%` }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {activeDetail.excludeLargestSupported && !excludeLargest && (
                <div className="flex flex-wrap gap-4 text-sm text-[#52617A]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-3 h-3 rounded bg-[#1E293B]" aria-hidden="true" />
                    나머지 거래액
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-3 h-3 rounded bg-[#AA96EE]" aria-hidden="true" />
                    최고가 거래 1건
                  </span>
                </div>
              )}
            </figure>

            {/* Mandatory Non-Folded Caveat Banner (14_TRENDS_WORKSPACE §3) */}
            <div
              data-testid="trends-caveat-box"
              className={`rounded-xl p-4 space-y-1 ${
                activeDetail.availabilityState === "withheld" ||
                activeDetail.availabilityState === "delayed" ||
                activeDetail.availabilityState === "revised"
                  ? "bg-[#FFF6E6] text-[#704515] border border-amber-200"
                  : "bg-[#F4F1FF] text-[#352469] border border-[#DFD6FF]"
              }`}
            >
              <h3 className="text-base font-extrabold">{activeDetail.explanationHeading}</h3>
              <p className="text-sm sm:text-base leading-relaxed">{activeDetail.explanationBody}</p>
            </div>

            <p className="text-sm text-[#52617A] leading-relaxed">{activeDetail.exclusionNote}</p>
          </article>

          {/* Chart-Parity Data Table + Official Sources & Formulas */}
          <div className="rounded-2xl border border-[#DBE2EC] bg-white p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                data-testid="trends-toggle-table-btn"
                aria-expanded={showTable}
                onClick={() => setShowTable((v) => !v)}
                className="inline-flex items-center gap-2 min-h-[44px] text-base font-extrabold text-[#19253B] cursor-pointer"
              >
                <span>숫자로 보기 (차트 동일 판본)</span>
                {showTable ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
              <button
                type="button"
                data-testid="trends-toggle-sources-btn"
                aria-expanded={showSources}
                onClick={() => setShowSources((v) => !v)}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm font-bold text-[#5032A9] hover:bg-[#F1EEFF] cursor-pointer"
              >
                <BookOpen className="w-4 h-4" aria-hidden="true" />
                <span>근거 보기</span>
              </button>
            </div>

            {showTable && (
              <div className="overflow-x-auto" data-testid="trends-parity-table">
                <table className="w-full text-left border-collapse text-sm sm:text-base">
                  <thead>
                    <tr className="border-b border-slate-200 text-[#465575]">
                      {activeDetail.tableColumns.map((col) => (
                        <th key={col} className="py-2 pr-3 font-bold">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeDetail.tableRows.map((row) => (
                      <tr key={row.periodLabel} className="border-b border-slate-100">
                        <td className="py-2.5 pr-3 font-semibold text-[#19253B]">
                          {row.periodLabel}
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums">{row.primaryText}</td>
                        <td className="py-2.5 pr-3 tabular-nums">{row.secondaryText}</td>
                        {activeDetail.tableColumns.length >= 4 && (
                          <td className="py-2.5 pr-3 tabular-nums">{row.tertiaryText ?? "-"}</td>
                        )}
                        {activeDetail.tableColumns.length >= 5 && (
                          <td className="py-2.5 pr-3 tabular-nums">
                            {row.sampleCount !== undefined && row.sampleCount !== null
                              ? `${row.sampleCount}건`
                              : "-"}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {showSources && (
              <div
                data-testid="trends-sources-panel"
                className="border-t border-slate-200 pt-3 space-y-2 text-sm text-[#44516D]"
              >
                <p className="font-bold text-[#19253B]">{activeDetail.formulaNote}</p>
                <p>관할 시군구 코드: {activeDetail.contract.scope.codeSet.join(", ")}</p>
                <ul className="list-disc pl-5 space-y-1">
                  {activeDetail.contract.sourceRefs.map((s) => (
                    <li key={s.id}>
                      {s.agency ?? "공공기관"} · {s.datasetName ?? s.upstreamId} (판본 {s.version} · 확인 {s.knownAt.slice(0, 10)})
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );

  const magCopy = activeDetail?.previews.magazine[audienceRole];
  const magCadenceBlockedReason =
    destination === "magazine" && activeDetail
      ? activeDetail.previews.magazine.ineligibleReasons[magazineCadence]
      : undefined;

  const previewSlot = (
    <div className="space-y-3" data-testid="trends-right-use">
      {/* Destination Selector */}
      <div className="space-y-1.5">
        <label htmlFor="trends-dest-select" className="block text-sm font-bold text-[#52617A]">
          사용할 업무
        </label>
        <select
          id="trends-dest-select"
          data-testid="trends-dest-select"
          value={destination}
          onChange={(e) => setDestination(e.target.value as TrendDestination)}
          className="w-full min-h-[48px] rounded-xl border border-[#CFD7E4] bg-white px-3 text-base font-bold text-[#19253B]"
        >
          {(Object.keys(DESTINATION_LABELS) as TrendDestination[]).map((dest) => (
            <option key={dest} value={dest}>
              {DESTINATION_LABELS[dest]}
            </option>
          ))}
        </select>
      </div>

      {isBasisPending ? (
        <div
          data-testid="trends-basis-loading-guard"
          className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-900"
        >
          기준 변경을 반영해 새 분석과 문안을 확인하고 있습니다...
        </div>
      ) : !activeDetail ? (
        <div
          data-testid="trends-right-empty-box"
          className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1 text-[#475569]"
        >
          <p className="font-extrabold text-base text-[#19253B]">선택한 분석이 없습니다</p>
          <p className="text-sm leading-relaxed">
            왼쪽에서 분석 항목을 선택하거나 &lsquo;전체 동향 보기&rsquo;를 눌러 주세요.
          </p>
        </div>
      ) : activeDetail.state === "withheld" || activeDetail.availabilityState === "delayed" ? (
        <div
          data-testid="trends-right-withheld-box"
          className="rounded-xl border border-amber-200 bg-[#FFF6E6] p-4 space-y-1 text-[#704515]"
        >
          <p className="font-extrabold text-base">업무 적용을 보류했습니다</p>
          <p className="text-sm leading-relaxed">
            표본 부족 또는 수집 지연 상태인 분석은 고객 원고나 제안서에 자동 적용할 수 없습니다.
          </p>
        </div>
      ) : (
        <>
          {destination === "magazine" && (
            <div
              role="group"
              aria-label="뉴스레터 발행 주기"
              className="grid grid-cols-3 gap-1 rounded-xl bg-[#E9EDF4] p-1"
            >
              {(["daily", "weekly", "monthly"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  data-testid={`trends-cadence-${c}`}
                  aria-pressed={magazineCadence === c}
                  onClick={() => setMagazineCadence(c)}
                  className={`min-h-[44px] rounded-lg text-sm font-bold cursor-pointer ${
                    magazineCadence === c ? "bg-white text-[#19253B] shadow-2xs" : "text-[#52617A]"
                  }`}
                >
                  {CADENCE_LABELS[c]}
                </button>
              ))}
            </div>
          )}

          {(destination === "magazine" || destination === "inbox") && (
            <div
              role="group"
              aria-label="독자 유형"
              className="grid grid-cols-2 gap-1 rounded-xl bg-[#E9EDF4] p-1"
            >
              <button
                type="button"
                data-testid="trends-role-buyer"
                aria-pressed={audienceRole === "buyer"}
                onClick={() => setAudienceRole("buyer")}
                className={`min-h-[44px] rounded-lg text-sm font-bold cursor-pointer ${
                  audienceRole === "buyer" ? "bg-white text-[#19253B] shadow-2xs" : "text-[#52617A]"
                }`}
              >
                매수자
              </button>
              <button
                type="button"
                data-testid="trends-role-owner"
                aria-pressed={audienceRole === "owner"}
                onClick={() => setAudienceRole("owner")}
                className={`min-h-[44px] rounded-lg text-sm font-bold cursor-pointer ${
                  audienceRole === "owner" ? "bg-white text-[#19253B] shadow-2xs" : "text-[#52617A]"
                }`}
              >
                건물주
              </button>
            </div>
          )}

          {magCadenceBlockedReason ? (
            <div
              data-testid="trends-cadence-ineligible-box"
              className="rounded-xl border border-amber-200 bg-[#FFF6E6] p-4 space-y-1 text-[#704515]"
            >
              <p className="font-extrabold text-sm">
                {CADENCE_LABELS[magazineCadence]}호에는 적용할 수 없습니다
              </p>
              <p className="text-sm">{magCadenceBlockedReason}</p>
            </div>
          ) : (
            <div
              data-testid="trends-destination-preview-card"
              className="rounded-xl border border-[#DBE2EC] border-l-4 border-l-[#0F172A] bg-white p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="rounded bg-[#F0F3F8] px-2 py-0.5 text-sm font-bold text-[#485970]">
                  {destination === "dealcards"
                    ? "고객 비공개 메모"
                    : destination === "inbox"
                      ? "발송 전 초안"
                      : destination === "im"
                        ? "IM 별도 참고 구역"
                        : `${CADENCE_LABELS[magazineCadence]}호 한 장`}
                </span>
                {destination === "magazine" && magCopy && (
                  <span className="text-sm font-semibold text-[#52617A]">
                    {magCopy.charCount}/96자
                  </span>
                )}
              </div>

              <h3 className="text-base sm:text-lg font-extrabold text-[#19253B] leading-snug">
                {destination === "magazine"
                  ? magCopy?.title
                  : destination === "im"
                    ? activeDetail.previews.im.marketNoteTitle
                    : destination === "dealcards"
                      ? activeDetail.previews.dealcards.privateChecklistTitle
                      : `${activeDetail.regionLabel} 상담 초안`}
              </h3>

              <p className="text-sm sm:text-base text-[#19253B] leading-relaxed">
                {destination === "magazine"
                  ? magCopy?.brief
                  : destination === "im"
                    ? activeDetail.previews.im.marketNoteBody
                    : destination === "dealcards"
                      ? activeDetail.previews.dealcards.privateChecklistMemo
                      : activeDetail.previews.inbox[audienceRole]}
              </p>

              <div className="border-t border-slate-100 pt-2 flex items-start gap-2 text-sm text-[#44516D]">
                <Check className="w-4 h-4 text-[#067861] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {destination === "magazine"
                    ? "직접 수정한 원고와 비교하고 같은 분야 카드 1장만 교체합니다. 다른 카드·매물·차트는 유지합니다."
                    : destination === "im"
                      ? "매물 가격·임대수익률·핵심 장점은 유지하고 권역 참고 문구만 별도 칸에 추가합니다."
                      : destination === "dealcards"
                        ? "중개사 내부 확인 메모에만 저장되며 공개 티저·공유 링크·검색 미리보기에는 노출되지 않습니다."
                        : "고객에게 바로 발송되지 않고 상담 입력창 초안으로만 채워집니다."}
                </span>
              </div>
            </div>
          )}
        </>
      )}

      {applyErrorBanner && (
        <div
          role="alert"
          data-testid="trends-apply-error"
          className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm font-bold text-rose-900"
        >
          {applyErrorBanner}
        </div>
      )}

      {lastApplied && (
        <div
          data-testid="trends-applied-banner"
          className="rounded-xl border border-emerald-300 bg-[#E8F7F3] p-3.5 space-y-2 text-[#075E51]"
        >
          <p className="text-sm font-extrabold">
            반영됨 · {DESTINATION_LABELS[lastApplied.appliedTarget ?? destination]}
          </p>
          <p className="text-sm">{lastApplied.appliedContent?.title}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="trends-undo-apply-btn"
              onClick={handleUndoLastApply}
              className="inline-flex items-center gap-1 min-h-[44px] rounded-lg border border-emerald-400 bg-white px-3 text-sm font-bold text-[#075E51] cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>이전 상태로 복원</span>
            </button>
            {incomingContext?.returnPath && (
              <button
                type="button"
                data-testid="trends-go-return-path-btn"
                data-solid-button="true"
                onClick={() => router.push(incomingContext.returnPath)}
                className="inline-flex items-center gap-1 min-h-[44px] rounded-lg bg-[#075E51] px-3 text-sm font-bold text-white cursor-pointer"
              >
                <span>작업 화면에서 확인</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {relatedNews.length > 0 && (
        <section
          data-testid="trends-related-news-panel"
          className="rounded-xl border border-[#CBD5E1] bg-white p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-[#0F172A]">
              이 권역 최신 관련 뉴스
            </h4>
            <a
              href={`/broker/magazine-editor?region=${encodeURIComponent(regionKey)}`}
              className="text-sm font-bold text-[#1D4ED8] hover:underline shrink-0"
            >
              뉴스레터 초안 →
            </a>
          </div>
          <ul className="space-y-2">
            {relatedNews.slice(0, 3).map((news) => (
              <li key={news.id} className="border-t border-[#F1F5F9] pt-2 first:border-t-0 first:pt-0">
                <p className="text-sm font-bold text-[#0F172A] leading-snug line-clamp-2">
                  {news.url ? (
                    <a
                      href={news.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                    >
                      {news.title}
                    </a>
                  ) : (
                    news.title
                  )}
                </p>
                <p className="text-sm text-[#64748B] mt-0.5">
                  {news.source} · {news.publishedAt}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );

  const primaryActionSlot = (
    <div className="space-y-2">
      {pbKakaoBrief && (
        <button
          type="button"
          data-testid="trends-copy-kakao-brief-btn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(pbKakaoBrief);
              setBriefCopied(true);
              window.setTimeout(() => setBriefCopied(false), 2000);
            } catch {
              setBriefCopied(false);
            }
          }}
          className="w-full min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white hover:bg-slate-50 text-[#0F172A] text-sm font-bold inline-flex items-center justify-center gap-1.5 px-4 cursor-pointer"
        >
          {briefCopied ? (
            <>
              <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
              <span>카톡 3줄 시황 복사됨</span>
            </>
          ) : (
            <>
              <Copy className="w-4 h-4 text-[#475569]" aria-hidden="true" />
              <span>카톡 3줄 시황 복사</span>
            </>
          )}
        </button>
      )}
      <button
        type="button"
        data-testid="trends-primary-apply-btn"
        data-solid-button="true"
        disabled={!canApplyActive || isApplying}
        onClick={() => {
          if (destination === "magazine") {
            setReviewConfirmed(Boolean(!incomingContext?.beforeText));
            setIsApplyModalOpen(true);
          } else {
            void executeApplyHandoff();
          }
        }}
        className="w-full min-h-[56px] rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 text-white text-base font-extrabold inline-flex items-center justify-center gap-2 px-4 cursor-pointer transition-colors"
      >
        <span>
          {isApplying
            ? "적용 중..."
            : destination === "magazine"
              ? "이번 호에 한 장 적용 검토"
              : destination === "im"
                ? "제안서(IM) 시장 참고에 적용"
                : destination === "dealcards"
                  ? "딜카드 내부 메모에 저장"
                  : "상담 답변 초안으로 가져오기"}
        </span>
        <ArrowRight className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <>
      <WorkspaceShell
        workspace="trends"
        listTitle="관심 동향"
        editorTitle="시장 분석"
        previewTitle="업무에 활용"
        listSlot={listSlot}
        editorSlot={editorSlot}
        previewSlot={previewSlot}
        primaryActionSlot={primaryActionSlot}
        mobileTabLabels={{ editor: "분석", preview: "활용" }}
        previewDrawerLabel="업무에 활용"
        mobileStartOnList={!urlContextId && !urlAnalysisId}
        hidePassiveSaveStatusPill
        selectedItemKey={activeDetail ? `${activeDetail.analysisId}:${activeDetail.revision}` : null}
        selectedLabel={activeDetail?.shortTitle}
        onSelectItem={(id) => {
          setSelectedId(id);
        }}
      />

      <div role="status" aria-live="polite" className="sr-only">
        {liveStatusAnnouncement}
      </div>

      {/* Magazine One-Slot Diff Review Modal */}
      {isApplyModalOpen && activeDetail && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="trends-review-modal-title"
          data-testid="trends-review-modal"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/45 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4">
            <h2 id="trends-review-modal-title" className="text-lg font-extrabold text-[#19253B]">
              {CADENCE_LABELS[magazineCadence]}호 한 장 교체 검토
            </h2>
            {incomingContext?.beforeText && (
              <div className="rounded-xl bg-slate-100 p-3 space-y-1 text-sm">
                <p className="font-bold text-[#52617A]">직접 수정한 기존 문구</p>
                <p className="text-[#19253B]">{incomingContext.beforeText}</p>
              </div>
            )}
            <div className="rounded-xl bg-[#F4F1FF] p-3 space-y-1 text-sm text-[#352469]">
              <p className="font-bold">새 반영 후보 · {magCopy?.title}</p>
              <p>{magCopy?.brief}</p>
            </div>
            {incomingContext?.beforeText && (
              <label className="flex items-start gap-2.5 text-sm font-semibold text-[#19253B] cursor-pointer">
                <input
                  type="checkbox"
                  checked={keepManualEdit}
                  onChange={(e) => setKeepManualEdit(e.target.checked)}
                  className="mt-1 h-5 w-5"
                />
                <span>직접 수정한 제목·메모는 유지하고 근거 문구만 나란히 보관</span>
              </label>
            )}
            <label className="flex items-start gap-2.5 text-sm font-semibold text-[#19253B] cursor-pointer">
              <input
                type="checkbox"
                checked={reviewConfirmed}
                onChange={(e) => setReviewConfirmed(e.target.checked)}
                data-testid="trends-confirm-one-slot-checkbox"
                className="mt-1 h-5 w-5"
              />
              <span>다른 카드·표지·매물은 유지하고 이 1장만 반영함을 확인했습니다.</span>
            </label>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsApplyModalOpen(false)}
                className="min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white font-bold text-[#19253B] cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                data-testid="trends-confirm-apply-btn"
                data-solid-button="true"
                disabled={!reviewConfirmed || isApplying}
                onClick={() => void executeApplyHandoff()}
                className="min-h-[48px] px-5 rounded-xl bg-[#1D4ED8] disabled:opacity-50 text-white font-extrabold cursor-pointer"
              >
                {isApplying ? "반영 중..." : "이 한 장만 반영"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 409 Revision Conflict Modal */}
      {conflictModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="trends-conflict-title"
          data-testid="trends-conflict-modal"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/45 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white border border-amber-300 shadow-2xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-amber-900">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              <h2 id="trends-conflict-title" className="text-lg font-extrabold">
                판본 충돌 — 적용을 보류했습니다 (409)
              </h2>
            </div>
            <p className="text-sm text-slate-700">{conflictModal.message}</p>
            {conflictModal.conflictDetail && (
              <div className="space-y-2 text-sm">
                <div className="rounded-lg bg-slate-100 p-3">
                  <p className="font-bold">기대 판본 #{conflictModal.conflictDetail.expectedRevision}</p>
                  <p>{conflictModal.conflictDetail.beforeText ?? "기존 초안"}</p>
                </div>
                <div className="rounded-lg bg-amber-50 p-3">
                  <p className="font-bold">최신 판본 #{conflictModal.conflictDetail.latestRevision}</p>
                  <p>{conflictModal.conflictDetail.latestHeadline}</p>
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                data-solid-button="true"
                onClick={() => {
                  setConflictModal(null);
                  void fetchTrends({ region: regionKey, pop: population, exLargest: excludeLargest });
                }}
                className="min-h-[48px] px-4 rounded-xl bg-[#1D4ED8] text-white font-extrabold cursor-pointer"
              >
                최신 자료 다시 불러오기
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
