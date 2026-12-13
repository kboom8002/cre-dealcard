"use client";

import { useCallback, useEffect, useState } from "react";
import {
  MAX_NEWSLETTER_FEATURED_DEALS,
  type AssignableDealItem,
} from "@/components/magazine-editor/DealSlotAssigner";
import type { BulkImportApiResult } from "@/components/workspace/inbox/ContactBulkImportModal";
import type { MonthlyRegionKey } from "@/domain/magazine/monthly-stats-charts";
import {
  buildDefaultMonthlyGraphicPair,
  type MonthlyChartPairId,
} from "@/domain/magazine/monthly-stats-hydration";
import { clusterArticlesIntoFiveIssues } from "@/domain/magazine/issue-clustering";
import {
  TONE_STANCE_META,
  type NewsChannelId,
  type NewsPoolItem,
  type NewsletterToneStance,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import type { AxiosUnitIssue, MonthlyRegionalChart } from "@/domain/magazine/types";
import type { NewsletterCadence } from "@/lib/magazine/newsletter-cadence";
import {
  normalizeSavedMonthlyCharts,
  type StatusBannerState,
} from "../_components/magazine-workspace-types";
import {
  applyMonthlyChartFieldPatch,
  requestAiNewsClusterIssues,
} from "../_lib/edition-helpers";
import { mergeIncomingNewsPool } from "../_lib/edition-bootstrap";

export interface UseNewsletterCurationAndChartsParams {
  cadence: NewsletterCadence;
  issueYear: number;
  issueMonth: number;
  monthlyRegion: MonthlyRegionKey;
  setMonthlyRegion: React.Dispatch<React.SetStateAction<MonthlyRegionKey>>;
  monthlyPairId: MonthlyChartPairId;
  setMonthlyPairId: React.Dispatch<React.SetStateAction<MonthlyChartPairId>>;
  monthlyCharts: MonthlyRegionalChart[];
  setMonthlyCharts: React.Dispatch<React.SetStateAction<MonthlyRegionalChart[]>>;
  setMonthlyLiveDbAvailable: React.Dispatch<React.SetStateAction<boolean>>;
  deals: AssignableDealItem[];
  selectedDealIds: string[];
  setSelectedDealIds: React.Dispatch<React.SetStateAction<string[]>>;
  setDealComments: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setSections: React.Dispatch<React.SetStateAction<{ id: string; enabled: boolean }[]>>;
  preferredRegions: string[];
  setPreferredRegions: React.Dispatch<React.SetStateAction<string[]>>;
  preferredChannels: SpecificNewsChannelId[];
  setPreferredChannels: React.Dispatch<React.SetStateAction<SpecificNewsChannelId[]>>;
  setRegionFocus: React.Dispatch<React.SetStateAction<string>>;
  newsPool: NewsPoolItem[];
  setNewsPool: React.Dispatch<React.SetStateAction<NewsPoolItem[]>>;
  unitIssues: AxiosUnitIssue[];
  setUnitIssues: React.Dispatch<React.SetStateAction<AxiosUnitIssue[]>>;
  previousIssuesSnapshot: AxiosUnitIssue[] | null;
  setPreviousIssuesSnapshot: React.Dispatch<React.SetStateAction<AxiosUnitIssue[] | null>>;
  savingPrefs: boolean;
  setSavingPrefs: React.Dispatch<React.SetStateAction<boolean>>;
  isAiClustering: boolean;
  setIsAiClustering: React.Dispatch<React.SetStateAction<boolean>>;
  toneStance: NewsletterToneStance;
  setSubscriberCount: React.Dispatch<React.SetStateAction<number>>;
  setHighInterestCount: React.Dispatch<React.SetStateAction<number>>;
  setSegmentCounts?: React.Dispatch<
    React.SetStateAction<{ all: number; buyer: number; seller: number } | null>
  >;
  setSegmentEligibleCounts?: React.Dispatch<
    React.SetStateAction<{ all: number; buyer: number; seller: number } | null>
  >;
  setStatusBanner: React.Dispatch<React.SetStateAction<StatusBannerState | null>>;
  persistLocalDraft: (patch?: Record<string, unknown>) => void;
}

export function useNewsletterCurationAndCharts(p: UseNewsletterCurationAndChartsParams) {
  const {
    cadence,
    issueYear,
    issueMonth,
    monthlyRegion,
    setMonthlyRegion,
    monthlyPairId,
    setMonthlyPairId,
    setMonthlyCharts,
    setMonthlyLiveDbAvailable,
    deals,
    selectedDealIds,
    setSelectedDealIds,
    setDealComments,
    setSections,
    preferredRegions,
    setPreferredRegions,
    preferredChannels,
    setPreferredChannels,
    setRegionFocus,
    newsPool,
    setNewsPool,
    unitIssues,
    setUnitIssues,
    previousIssuesSnapshot,
    setPreviousIssuesSnapshot,
    savingPrefs,
    setSavingPrefs,
    isAiClustering,
    setIsAiClustering,
    toneStance,
    setSubscriberCount,
    setHighInterestCount,
    setSegmentCounts,
    setSegmentEligibleCounts,
    setStatusBanner,
    persistLocalDraft,
  } = p;

  // 월간 상단 통계 그래픽 2선 — 공공 DB 적재 행 자동 승격
  useEffect(() => {
    if (cadence !== "monthly") return;
    if (typeof fetch === "undefined") return;
    let active = true;
    const ym = `${issueYear}-${String(issueMonth).padStart(2, "0")}`;
    const qs = new URLSearchParams({
      region: monthlyRegion,
      pair: monthlyPairId,
      yearMonth: ym,
    });
    fetch(`/api/broker/magazine/monthly-stats?${qs.toString()}`)
      .then((res) => (res && res.ok ? res.json() : null), () => null)
      .then((raw) => {
        if (!active || !raw || typeof raw !== "object") return;
        const json = raw as {
          ok?: boolean;
          regionKey?: string;
          liveDbAvailable?: boolean;
          charts?: unknown[];
        };
        if (!json.ok || json.regionKey !== monthlyRegion) return;
        setMonthlyLiveDbAvailable(Boolean(json.liveDbAvailable));
        if (json.liveDbAvailable === true) {
          const valid = normalizeSavedMonthlyCharts(json.charts);
          if (valid && valid.length > 0) {
            setMonthlyCharts((prev) =>
              prev.some((c) => c.sourceMode === "broker_custom") ? prev : valid,
            );
          }
        }
      });
    return () => {
      active = false;
    };
  }, [cadence, monthlyRegion, monthlyPairId, issueYear, issueMonth, setMonthlyCharts, setMonthlyLiveDbAvailable]);

  const handleChangeMonthlyRegion = useCallback(
    (nextRegion: MonthlyRegionKey) => {
      const nextCharts = buildDefaultMonthlyGraphicPair(nextRegion, monthlyPairId);
      setMonthlyRegion(nextRegion);
      setMonthlyLiveDbAvailable(false);
      setMonthlyCharts(nextCharts);
      persistLocalDraft({
        monthlyRegion: nextRegion,
        monthlyPairId,
        monthlyCharts: nextCharts,
      });
    },
    [monthlyPairId, persistLocalDraft, setMonthlyCharts, setMonthlyLiveDbAvailable, setMonthlyRegion],
  );

  const handleChangeMonthlyPair = useCallback(
    (nextPair: MonthlyChartPairId) => {
      const nextCharts = buildDefaultMonthlyGraphicPair(monthlyRegion, nextPair);
      setMonthlyPairId(nextPair);
      setMonthlyCharts(nextCharts);
      persistLocalDraft({
        monthlyRegion,
        monthlyPairId: nextPair,
        monthlyCharts: nextCharts,
      });
    },
    [monthlyRegion, persistLocalDraft, setMonthlyCharts, setMonthlyPairId],
  );

  const handleUpdateMonthlyChartField = useCallback(
    (
      chartIndex: number,
      patch: { highlightValue?: string; buyerImplication?: string },
    ) => {
      setMonthlyCharts((prev) => {
        const next = applyMonthlyChartFieldPatch(
          prev,
          chartIndex,
          patch,
          monthlyRegion,
          monthlyPairId,
        );
        persistLocalDraft({ monthlyCharts: next });
        return next;
      });
    },
    [monthlyPairId, monthlyRegion, persistLocalDraft, setMonthlyCharts],
  );

  const handleResetMonthlyCharts = useCallback(() => {
    const resetCharts = buildDefaultMonthlyGraphicPair(monthlyRegion, monthlyPairId);
    setMonthlyCharts(resetCharts);
    persistLocalDraft({ monthlyCharts: resetCharts });
  }, [monthlyPairId, monthlyRegion, persistLocalDraft, setMonthlyCharts]);

  const [prefsPendingRecluster, setPrefsPendingRecluster] = useState(false);

  const handleToggleDeal = useCallback(
    (dealId: string) => {
      setSelectedDealIds((prev) => {
        if (prev.includes(dealId)) {
          const next = prev.filter((id) => id !== dealId);
          persistLocalDraft({ selectedDealIds: next });
          return next;
        }
        if (prev.length >= MAX_NEWSLETTER_FEATURED_DEALS) {
          return prev;
        }
        const next = [...prev, dealId];
        persistLocalDraft({ selectedDealIds: next });
        return next;
      });
    },
    [persistLocalDraft, setSelectedDealIds],
  );

  const handleChangeDealComment = useCallback(
    (dealId: string, comment: string) => {
      setDealComments((prev) => {
        const next = { ...prev, [dealId]: comment };
        persistLocalDraft({ dealComments: next });
        return next;
      });
    },
    [persistLocalDraft, setDealComments],
  );

  const handleToggleSection = useCallback(
    (sectionId: string, nextEnabled?: boolean) => {
      setSections((prev) => {
        const existing = prev.find((s) => s.id === sectionId);
        const resolvedNext =
          typeof nextEnabled === "boolean" ? nextEnabled : !(existing?.enabled ?? true);
        const next = !existing
          ? [...prev, { id: sectionId, enabled: resolvedNext }]
          : prev.map((s) => (s.id === sectionId ? { ...s, enabled: resolvedNext } : s));
        persistLocalDraft({ sections: next });
        return next;
      });
    },
    [persistLocalDraft, setSections],
  );

  const handleUndoReclusterIssues = useCallback(() => {
    if (!previousIssuesSnapshot) return;
    setUnitIssues(previousIssuesSnapshot);
    persistLocalDraft({ unitIssues: previousIssuesSnapshot });
    setPreviousIssuesSnapshot(null);
    setStatusBanner({
      tone: "info",
      message: "이전에 편집하던 핵심 시장 이슈 구성으로 복원했어요.",
    });
  }, [previousIssuesSnapshot, persistLocalDraft, setPreviousIssuesSnapshot, setStatusBanner, setUnitIssues]);

  const handleTogglePreferredRegion = useCallback(
    (regionLabel: string) => {
      setPreferredRegions((prev) => {
        const exists = prev.includes(regionLabel);
        const next = exists
          ? prev.length > 1
            ? prev.filter((r) => r !== regionLabel)
            : prev
          : [...prev, regionLabel].slice(0, 5);
        const nextFocus = next.join(", ");
        setRegionFocus(nextFocus);
        setPrefsPendingRecluster(true);
        persistLocalDraft({ preferredRegions: next, regionFocus: nextFocus });
        return next;
      });
    },
    [
      persistLocalDraft,
      setPreferredRegions,
      setRegionFocus,
    ],
  );

  const handleTogglePreferredChannel = useCallback(
    (channelId: SpecificNewsChannelId) => {
      setPreferredChannels((prev) => {
        const exists = prev.includes(channelId);
        const next = exists
          ? prev.length > 1
            ? prev.filter((c) => c !== channelId)
            : prev
          : [...prev, channelId];
        setPrefsPendingRecluster(true);
        persistLocalDraft({ preferredChannels: next });
        return next;
      });
    },
    [
      persistLocalDraft,
      setPreferredChannels,
    ],
  );

  const handleAiClusterIssues = useCallback(
    async (
      overrideRegions?: readonly string[],
      overrideChannels?: readonly SpecificNewsChannelId[],
      overrideToneStance?: NewsletterToneStance,
    ) => {
      if (isAiClustering) return;
      setIsAiClustering(true);
      const activeRegions = overrideRegions ?? preferredRegions;
      const activeChannels = overrideChannels ?? preferredChannels;
      const activeTone = overrideToneStance ?? toneStance;
      const activeDealTitles = deals
        .filter((d) => selectedDealIds.includes(d.id))
        .map((d) => `${d.title} ${d.address}`);

      if (unitIssues.length > 0) setPreviousIssuesSnapshot(unitIssues);

      try {
        const { unitIssues: nextIssues, isAi } = await requestAiNewsClusterIssues({
          cadence,
          preferredRegions: activeRegions,
          preferredChannels: activeChannels,
          dealTitles: activeDealTitles,
          newsPool,
          toneStance: activeTone,
        });
        setUnitIssues(nextIssues);
        setPrefsPendingRecluster(false);
        persistLocalDraft({ unitIssues: nextIssues, toneStance: activeTone });
        const toneLabel = TONE_STANCE_META[activeTone].label;
        setStatusBanner({
          tone: "success",
          message: isAi
            ? `내 주력 권역·관심 분야와 '${toneLabel}' 온도에 맞춰 핵심 이슈 ${nextIssues.length}선을 새로 구성했어요.`
            : `내 주력 권역·관심 분야와 '${toneLabel}' 온도에 맞춰 핵심 이슈 ${nextIssues.length}선을 구성했어요.`,
        });
      } finally {
        setIsAiClustering(false);
      }
    },
    [
      cadence,
      deals,
      isAiClustering,
      newsPool,
      persistLocalDraft,
      preferredChannels,
      preferredRegions,
      selectedDealIds,
      setIsAiClustering,
      setPreviousIssuesSnapshot,
      setStatusBanner,
      setUnitIssues,
      toneStance,
      unitIssues,
    ],
  );

  const handleSavePreferencesOnly = useCallback(async () => {
    if (savingPrefs) return;
    setSavingPrefs(true);
    try {
      const prefRes = await fetch("/api/broker/magazine/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferredRegions,
          preferredChannels,
        }),
      }).then(
        (r) => r,
        () => null,
      );
      if (prefRes && !prefRes.ok) {
        setStatusBanner({
          tone: "error",
          message:
            "권역·관심 분야 설정을 서버에 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
        });
        return;
      }
      setStatusBanner({
        tone: "success",
        message: "관심 상권·뉴스 분야 설정만 저장했어요. 현재 편집 중인 이슈 카드는 그대로 유지됩니다.",
      });
    } finally {
      setSavingPrefs(false);
    }
  }, [preferredChannels, preferredRegions, savingPrefs, setSavingPrefs, setStatusBanner]);

  const handleSavePreferencesAndCluster = useCallback(async () => {
    if (savingPrefs) return;
    setSavingPrefs(true);
    try {
      const prefRes = await fetch("/api/broker/magazine/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferredRegions,
          preferredChannels,
        }),
      }).then(
        (r) => r,
        () => null,
      );
      if (prefRes && !prefRes.ok) {
        setStatusBanner({
          tone: "error",
          message:
            "권역·관심 분야 설정을 서버에 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
        });
        return;
      }
      await handleAiClusterIssues(preferredRegions, preferredChannels);
    } finally {
      setSavingPrefs(false);
    }
  }, [handleAiClusterIssues, preferredChannels, preferredRegions, savingPrefs, setSavingPrefs, setStatusBanner]);

  const handleRefreshLiveChannel = useCallback(
    async (channel: NewsChannelId, opts?: { backgroundMount?: boolean }) => {
      try {
        const qs = new URLSearchParams({
          channel,
          live: "1",
          regions: preferredRegions.join(","),
          channels: preferredChannels.join(","),
          tone: toneStance,
        });
        const res = await fetch(`/api/broker/magazine/news-channels?${qs.toString()}`);
        if (!res.ok) {
          if (res.status !== 401 && res.status !== 404) {
            setStatusBanner({
              tone: "error",
              message:
                res.status === 429
                  ? "뉴스 새로고침 요청이 너무 많습니다. 1분 후 다시 시도해 주세요."
                  : "최신 뉴스를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
            });
          }
          return;
        }
        const json = (await res.json().then(
          (v) => v,
          () => null,
        )) as { ok: true; items?: NewsPoolItem[] } | null;
        if (json?.ok && Array.isArray(json.items) && json.items.length > 0) {
          const incoming = json.items;
          const merged = mergeIncomingNewsPool(newsPool, incoming, channel);
          setNewsPool(merged);

          const wasCuratedOnly =
            unitIssues.length === 0 ||
            unitIssues.every((iss) => /^curated-/i.test(String(iss.id ?? "")));
          const shouldReplaceIssues =
            wasCuratedOnly || (!opts?.backgroundMount && channel === "all");

          if (shouldReplaceIssues) {
            const activeDealTitles = deals
              .filter((d) => selectedDealIds.includes(d.id))
              .map((d) => d.title);
            const fastClustered = clusterArticlesIntoFiveIssues(merged, {
              cadence,
              preferredRegions,
              preferredChannels,
              dealKeywords: activeDealTitles,
              toneStance,
            });
            if (fastClustered.length > 0) {
              setUnitIssues(fastClustered);
              persistLocalDraft({ unitIssues: fastClustered });
            }
            // 실시간 수집 직후 LLM 저널리즘 재작성(ai-news-cluster)으로 검색 조각 없이 완결 카드 합성
            if (!isAiClustering) {
              setIsAiClustering(true);
              try {
                const { unitIssues: aiIssues, isAi } = await requestAiNewsClusterIssues({
                  cadence,
                  preferredRegions,
                  preferredChannels,
                  dealTitles: activeDealTitles,
                  newsPool: merged,
                  toneStance,
                });
                if (aiIssues.length > 0) {
                  setUnitIssues(aiIssues);
                  persistLocalDraft({ unitIssues: aiIssues });
                  if (isAi) {
                    setStatusBanner({
                      tone: "success",
                      message: "최신 뉴스를 불러와 AI가 제목과 해설을 깔끔하게 다듬었어요.",
                    });
                  }
                }
              } finally {
                setIsAiClustering(false);
              }
            }
          }
        }
      } catch {
        setStatusBanner({
          tone: "error",
          message: "네트워크 오류로 최신 뉴스를 불러오지 못했어요.",
        });
      }
    },
    [
      cadence,
      deals,
      isAiClustering,
      newsPool,
      persistLocalDraft,
      preferredChannels,
      preferredRegions,
      selectedDealIds,
      setIsAiClustering,
      setNewsPool,
      setStatusBanner,
      setUnitIssues,
      toneStance,
      unitIssues,
    ],
  );

  const handleBulkSubscribersImported = useCallback(
    (result: BulkImportApiResult) => {
      const added =
        typeof result.subscriberAddedCount === "number" && result.subscriberAddedCount > 0
          ? result.subscriberAddedCount
          : typeof result.importedCount === "number" && result.importedCount > 0
            ? result.importedCount
            : 0;
      if (added > 0) {
        setSubscriberCount((prev) => prev + added);
      }
      setStatusBanner({
        tone: "success",
        message:
          added > 0
            ? `구독 고객 ${added}명을 등록했습니다. 이제 바로 뉴스레터를 보낼 수 있어요.`
            : "고객 명단 등록을 완료했습니다.",
      });

      if (typeof fetch !== "undefined") {
        void fetch("/api/magazine/editions?broker_id=me&type=all&limit=50")
          .then((res) => (res && res.ok ? res.json() : null), () => null)
          .then((raw) => {
            if (!raw || typeof raw !== "object") return;
            const edJson = raw as Record<string, unknown>;
            if (typeof edJson.subscriberCount === "number") {
              const srvCount = edJson.subscriberCount;
              setSubscriberCount((prev) => Math.max(prev, srvCount));
            }
            if (typeof edJson.highInterestCount === "number") {
              setHighInterestCount(edJson.highInterestCount);
            }
            const parseSeg = (rawSeg: unknown) => {
              if (!rawSeg || typeof rawSeg !== "object") return null;
              const rec = rawSeg as Record<string, unknown>;
              if (
                typeof rec.all === "number" &&
                typeof rec.buyer === "number" &&
                typeof rec.seller === "number"
              ) {
                return { all: rec.all, buyer: rec.buyer, seller: rec.seller };
              }
              return null;
            };
            const nextSeg = parseSeg(edJson.segmentCounts);
            if (nextSeg && setSegmentCounts) setSegmentCounts(nextSeg);
            const nextElig = parseSeg(edJson.segmentEligibleCounts);
            if (nextElig && setSegmentEligibleCounts) setSegmentEligibleCounts(nextElig);
          });
      }
    },
    [setHighInterestCount, setSegmentCounts, setSegmentEligibleCounts, setStatusBanner, setSubscriberCount],
  );

  return {
    prefsPendingRecluster,
    clearPrefsPendingRecluster: () => setPrefsPendingRecluster(false),
    handleChangeMonthlyRegion,
    handleChangeMonthlyPair,
    handleUpdateMonthlyChartField,
    handleResetMonthlyCharts,
    handleToggleDeal,
    handleChangeDealComment,
    handleToggleSection,
    handleUndoReclusterIssues,
    handleTogglePreferredRegion,
    handleTogglePreferredChannel,
    handleAiClusterIssues,
    handleSavePreferencesOnly,
    handleSavePreferencesAndCluster,
    handleRefreshLiveChannel,
    handleBulkSubscribersImported,
  };
}
