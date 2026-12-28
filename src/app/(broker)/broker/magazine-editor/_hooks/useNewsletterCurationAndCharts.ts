"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  MAX_NEWSLETTER_FEATURED_DEALS,
  type AssignableDealItem,
} from "@/components/magazine-editor/DealSlotAssigner";
import type { BulkImportApiResult } from "@/components/workspace/inbox/ContactBulkImportModal";
import {
  MONTHLY_REGION_PRESETS,
  type MonthlyRegionKey,
} from "@/domain/magazine/monthly-stats-charts";
import type { OutlinkHeadlineV115 } from "@/domain/magazine/v11/types";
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
import type {
  AxiosUnitIssue,
  MonthlyRegionalChart,
  MonthlySeriesCompletenessStatus,
} from "@/domain/magazine/types";
import type { NewsletterCadence } from "@/lib/magazine/newsletter-cadence";
import { buildAlternativeComboNotice } from "@/domain/magazine/v10-alternative-combos";
import type { StatusBannerState } from "../_components/magazine-workspace-types";
import {
  applyMonthlyChartFieldPatch,
  requestAiNewsClusterIssues,
  requestV10AssembledEdition,
} from "../_lib/edition-helpers";
import {
  filterNonFallbackIssues,
  shouldAutoHydrateFallbackIssues,
} from "@/domain/magazine/day0-fallback-hydration";
import { mergeIncomingNewsPool } from "../_lib/edition-bootstrap";

export interface PendingAiClusterDiff {
  issues: AxiosUnitIssue[];
  isAi: boolean;
  toneLabel: string;
}

function areIssuesIdentical(a: readonly AxiosUnitIssue[], b: readonly AxiosUnitIssue[]): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (item, idx) =>
      item.id === b[idx]?.id &&
      item.title.trim() === (b[idx]?.title ?? "").trim() &&
      item.brief.trim() === (b[idx]?.brief ?? "").trim() &&
      item.channel === b[idx]?.channel &&
      item.memoTone === b[idx]?.memoTone,
  );
}

function isSingleIssueIdentical(a: AxiosUnitIssue | undefined, b: AxiosUnitIssue): boolean {
  if (!a) return false;
  return (
    a.title.trim() === b.title.trim() &&
    a.brief.trim() === b.brief.trim() &&
    a.channel === b.channel &&
    a.memoTone === b.memoTone
  );
}

export interface UseNewsletterCurationAndChartsParams {
  editionId?: string | null;
  editionGenerationRef?: React.MutableRefObject<number>;
  userEditGenerationRef?: React.MutableRefObject<number>;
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
  setOutlinkHeadlines?: React.Dispatch<React.SetStateAction<OutlinkHeadlineV115[]>>;
  setMarketDataStrip?: React.Dispatch<React.SetStateAction<Record<string, unknown> | null>>;
  deals: AssignableDealItem[];
  audienceRole?: "buyer" | "owner";
  selectedDealIds: string[];
  setSelectedDealIds: React.Dispatch<React.SetStateAction<string[]>>;
  onRequestDealReplacement?: (dealId: string) => void;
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
  setHeadline?: React.Dispatch<React.SetStateAction<string>>;
  setAiAlternativeHeadlines?: React.Dispatch<React.SetStateAction<string[]>>;
  setBriefingBody?: React.Dispatch<React.SetStateAction<string>>;
  setBriefingTitle?: React.Dispatch<React.SetStateAction<string>>;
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
  hasUserEditedDraft?: boolean;
}

export function useNewsletterCurationAndCharts(p: UseNewsletterCurationAndChartsParams) {
  const {
    editionId = null,
    editionGenerationRef,
    userEditGenerationRef,
    cadence,
    issueYear,
    issueMonth,
    monthlyRegion,
    setMonthlyRegion,
    monthlyPairId,
    setMonthlyPairId,
    setMonthlyCharts,
    setMonthlyLiveDbAvailable,
    setOutlinkHeadlines,
    setMarketDataStrip,
    deals,
    audienceRole = "buyer",
    selectedDealIds,
    setSelectedDealIds,
    onRequestDealReplacement,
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
    setHeadline,
    setAiAlternativeHeadlines,
    setBriefingBody,
    setBriefingTitle,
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
    hasUserEditedDraft = false,
  } = p;

  const [candidateIssues, setCandidateIssues] = useState<AxiosUnitIssue[]>([]);
  const [pendingAiClusterDiff, setPendingAiClusterDiff] =
    useState<PendingAiClusterDiff | null>(null);
  const [monthlyStatsError, setMonthlyStatsError] = useState<string | null>(null);
  const [txCompletenessStatus, setTxCompletenessStatus] =
    useState<MonthlySeriesCompletenessStatus | null>(null);

  const latestContextRef = useRef({
    editionId: editionId ?? null,
    cadence,
    generation: editionGenerationRef?.current ?? 0,
  });
  latestContextRef.current = {
    editionId: editionId ?? null,
    cadence,
    generation: editionGenerationRef?.current ?? 0,
  };
  const isStaleContext = useCallback(
    (snap: {
      editionId: string | null;
      cadence: NewsletterCadence;
      generation: number;
    }) => {
      const cur = latestContextRef.current;
      return (
        cur.editionId !== snap.editionId ||
        cur.cadence !== snap.cadence ||
        cur.generation !== snap.generation
      );
    },
    [],
  );

  const latestUnitIssuesRef = useRef(unitIssues);
  latestUnitIssuesRef.current = unitIssues;
  const liveRefreshAbortRef = useRef<AbortController | null>(null);
  const aiClusterAbortRef = useRef<AbortController | null>(null);
  const userChangedMonthlyTargetRef = useRef(false);

  useEffect(() => {
    liveRefreshAbortRef.current?.abort();
    liveRefreshAbortRef.current = null;
    aiClusterAbortRef.current?.abort();
    aiClusterAbortRef.current = null;
    userChangedMonthlyTargetRef.current = false;
    setPendingAiClusterDiff(null);
    setCandidateIssues([]);
    setMonthlyStatsError(null);
    setTxCompletenessStatus(null);
  }, [editionId, cadence]);

  // 월간 상단 통계 그래픽 2선 — 공공 DB 적재 행 자동 승격 + C28 실패·부분·0건·참고 지표 구분
  useEffect(() => {
    if (cadence !== "monthly") return;
    if (typeof fetch === "undefined") return;
    const controller = new AbortController();
    const snap = { ...latestContextRef.current };
    const ym = `${issueYear}-${String(issueMonth).padStart(2, "0")}`;
    const qs = new URLSearchParams({
      region: monthlyRegion,
      pair: monthlyPairId,
      yearMonth: ym,
    });
    fetch(`/api/broker/magazine/monthly-stats?${qs.toString()}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res) return { fetchOk: false as const, json: null };
        const json = await res.json().then((v) => v, () => null);
        return { fetchOk: res.ok, json };
      })
      .catch(() => ({ fetchOk: false as const, json: null }))
      .then(({ fetchOk, json }) => {
        if (controller.signal.aborted || isStaleContext(snap)) return;
        const parsed =
          json && typeof json === "object"
            ? (json as {
                ok?: boolean;
                regionKey?: string;
                liveDbAvailable?: boolean;
                txCompletenessStatus?: MonthlySeriesCompletenessStatus;
                errorMessage?: string;
                charts?: unknown[];
              })
            : null;
        if (!fetchOk || !parsed || parsed.ok === false) {
          setMonthlyLiveDbAvailable(false);
          setTxCompletenessStatus(parsed?.txCompletenessStatus ?? "missing");
          setMonthlyStatsError(
            parsed?.errorMessage || "자료를 불러오지 못했습니다",
          );
          const regionLabel =
            MONTHLY_REGION_PRESETS.find((r) => r.key === monthlyRegion)?.shortLabel ??
            monthlyRegion.toUpperCase();
          setMonthlyCharts((prev) => {
            if (prev.some((c) => c.sourceMode === "broker_custom")) return prev;
            const base =
              prev.length > 0
                ? prev
                : buildDefaultMonthlyGraphicPair(monthlyRegion, monthlyPairId);
            return base.map((c) => ({
              ...c,
              regionKey: monthlyRegion,
              regionLabel,
              completenessStatus: "missing" as const,
              isPlaceholder: true,
              series: [],
              placeholderNotice: "자료를 불러오지 못했습니다. 0건으로 단정하지 않고 미집계 상태로 표시합니다.",
              highlightMetric: {
                ...c.highlightMetric,
                value: "조회 실패",
                deltaText: "자료를 불러오지 못했습니다",
                tone: "caution",
              },
            }));
          });
          return;
        }
        if (parsed.regionKey !== monthlyRegion) return;
        setMonthlyStatsError(null);
        setTxCompletenessStatus(parsed.txCompletenessStatus ?? null);
        setMonthlyLiveDbAvailable(Boolean(parsed.liveDbAvailable));
        if (Array.isArray(parsed.charts) && parsed.charts.length > 0) {
          const validCharts = parsed.charts
            .filter(
              (c): c is MonthlyRegionalChart =>
                Boolean(c) &&
                typeof c === "object" &&
                typeof (c as MonthlyRegionalChart).title === "string",
            )
            .slice(0, 2);
          if (validCharts.length > 0) {
            const activeRegionShortLabel =
              MONTHLY_REGION_PRESETS.find((r) => r.key === monthlyRegion)?.shortLabel ??
              monthlyRegion.toUpperCase();
            const enriched = validCharts.map((c) => {
              const isNationalBok = c.chartType === "bok_loan_rate_cap_spread";
              const syncedRegionLabel = isNationalBok ? "전국" : activeRegionShortLabel;
              const effectiveStatus =
                c.completenessStatus ??
                (String(c.chartType).startsWith("molit_")
                  ? parsed.txCompletenessStatus
                  : undefined);
              if (effectiveStatus === "missing") {
                return {
                  ...c,
                  regionKey: monthlyRegion,
                  regionLabel: syncedRegionLabel,
                  completenessStatus: "missing" as const,
                  isPlaceholder: true,
                  series: [],
                  placeholderNotice:
                    c.placeholderNotice ||
                    "자료를 불러오지 못했습니다. 0건으로 단정하지 않고 미집계 상태로 표시합니다.",
                };
              }
              return {
                ...c,
                regionKey: monthlyRegion,
                regionLabel: syncedRegionLabel,
                ...(effectiveStatus ? { completenessStatus: effectiveStatus } : {}),
              };
            });
            setMonthlyCharts((prev) => {
              if (prev.some((c) => c.sourceMode === "broker_custom")) return prev;
              const hasLockedPublicDbPair =
                !userChangedMonthlyTargetRef.current &&
                prev.length >= 2 &&
                prev.every(
                  (c) =>
                    c.sourceMode === "public_db" &&
                    c.isPlaceholder !== true &&
                    Array.isArray(c.series) &&
                    c.series.length > 0,
                );
              if (hasLockedPublicDbPair) return prev;
              if (userChangedMonthlyTargetRef.current) {
                persistLocalDraft({ monthlyRegion, monthlyCharts: enriched });
              }
              return enriched;
            });
          }
        }
      });
    return () => {
      controller.abort();
    };
  }, [
    cadence,
    monthlyRegion,
    monthlyPairId,
    issueYear,
    issueMonth,
    isStaleContext,
    setMonthlyCharts,
    setMonthlyLiveDbAvailable,
    setOutlinkHeadlines,
    setMarketDataStrip,
  ]);

  const handleChangeMonthlyRegion = useCallback(
    (nextRegion: MonthlyRegionKey) => {
      userChangedMonthlyTargetRef.current = true;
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
      userChangedMonthlyTargetRef.current = true;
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
      if (selectedDealIds.includes(dealId)) {
        const next = selectedDealIds.filter((id) => id !== dealId);
        setSelectedDealIds(next);
        persistLocalDraft({ selectedDealIds: next });
        return;
      }
      if (selectedDealIds.length >= MAX_NEWSLETTER_FEATURED_DEALS) {
        onRequestDealReplacement?.(dealId);
        return;
      }
      const next = [...selectedDealIds, dealId];
      setSelectedDealIds(next);
      persistLocalDraft({ selectedDealIds: next });
    },
    [onRequestDealReplacement, persistLocalDraft, selectedDealIds, setSelectedDealIds],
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
          : cadence === "monthly"
            ? [regionLabel]
            : [...prev, regionLabel].slice(0, 5);
        const nextFocus = next.join(", ");
        setRegionFocus(nextFocus);
        setPrefsPendingRecluster(true);
        persistLocalDraft({ preferredRegions: next, regionFocus: nextFocus });
        if (cadence === "monthly" && next[0]) {
          const matchedPreset = MONTHLY_REGION_PRESETS.find(
            (r) =>
              r.shortLabel === next[0] ||
              next[0].includes(r.shortLabel.split("·")[0] || ""),
          );
          if (matchedPreset && matchedPreset.key !== monthlyRegion) {
            userChangedMonthlyTargetRef.current = true;
            setMonthlyRegion(matchedPreset.key);
            setMonthlyLiveDbAvailable(false);
            const nextCharts = buildDefaultMonthlyGraphicPair(
              matchedPreset.key,
              monthlyPairId,
            );
            setMonthlyCharts(nextCharts);
            persistLocalDraft({
              preferredRegions: next,
              regionFocus: nextFocus,
              monthlyRegion: matchedPreset.key,
              monthlyCharts: nextCharts,
            });
          }
        }
        return next;
      });
    },
    [
      cadence,
      monthlyPairId,
      monthlyRegion,
      persistLocalDraft,
      setMonthlyCharts,
      setMonthlyLiveDbAvailable,
      setMonthlyRegion,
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

  const applyCandidateIssueToUnit = useCallback(
    (idx: number, candidateIssue: AxiosUnitIssue) => {
      const current = latestUnitIssuesRef.current;
      const existing = current[idx];
      if (isSingleIssueIdentical(existing, candidateIssue)) {
        // 동일 값 재적용 시 dirty/저장 예약 생략 (W03)
        setPendingAiClusterDiff((prev) => {
          if (!prev) return null;
          const remaining = prev.issues.filter((_, i) => i !== idx);
          return remaining.length > 0 ? { ...prev, issues: remaining } : null;
        });
        return;
      }
      const next =
        idx < current.length
          ? current.map((item, i) => (i === idx ? candidateIssue : item))
          : [...current, candidateIssue];
      setUnitIssues(next);
      persistLocalDraft({ unitIssues: next });
      setPendingAiClusterDiff((prev) => {
        if (!prev) return null;
        const remaining = prev.issues.filter((_, i) => i !== idx);
        return remaining.length > 0 ? { ...prev, issues: remaining } : null;
      });
    },
    [persistLocalDraft, setUnitIssues],
  );

  const dismissAiClusterDiff = useCallback(() => {
    setPendingAiClusterDiff(null);
  }, []);

  const handleAiClusterIssues = useCallback(
    async (
      overrideRegions?: readonly string[],
      overrideChannels?: readonly SpecificNewsChannelId[],
      overrideToneStance?: NewsletterToneStance,
    ) => {
      if (isAiClustering) return;
      aiClusterAbortRef.current?.abort();
      const controller = new AbortController();
      aiClusterAbortRef.current = controller;
      const snap = { ...latestContextRef.current };
      const startEditGen = userEditGenerationRef?.current ?? 0;
      const startIssuesSnap = [...latestUnitIssuesRef.current];

      setIsAiClustering(true);
      const activeRegions = overrideRegions ?? preferredRegions;
      const activeChannels = overrideChannels ?? preferredChannels;
      const activeTone = overrideToneStance ?? toneStance;
      const activeDealTitles = deals
        .filter((d) => selectedDealIds.includes(d.id))
        .map((d) => `${d.title} ${d.address}`);

      try {
        const {
          unitIssues: nextIssues,
          isAi,
          headline: assembledHeadline,
          alternativeHeadlines: assembledAltHeadlines,
          briefingBody: assembledBriefingBody,
          monthlyCharts: assembledMonthlyCharts,
          blockedReason,
          alternatives,
        } = await requestAiNewsClusterIssues({
          cadence,
          preferredRegions: activeRegions,
          preferredChannels: activeChannels,
          dealTitles: activeDealTitles,
          newsPool,
          toneStance: activeTone,
          audienceRole,
        });
        if (controller.signal.aborted || isStaleContext(snap)) return;

        if (blockedReason === "NO_VERIFIED_ENSEMBLE") {
          // 미검증 조합 정책(옵션 3): 원고를 바꾸지 않고 검증된 다른 관점 조합을 안내한다.
          setPrefsPendingRecluster(false);
          setStatusBanner({
            tone: "warning",
            message: buildAlternativeComboNotice({
              regionLabel: activeRegions[0] ?? "선택 권역",
              cadenceLabel: cadence === "daily" ? "일간호" : cadence === "monthly" ? "월간호" : "주간호",
              requested: { audienceRole, toneStance: activeTone },
              alternatives: alternatives ?? [],
            }),
          });
          return;
        }

        const toneLabel = TONE_STANCE_META[activeTone].label;
        const currentIssues = latestUnitIssuesRef.current;

        if (areIssuesIdentical(currentIssues, nextIssues)) {
          setPrefsPendingRecluster(false);
          setStatusBanner({
            tone: "info",
            message: "새로 제안된 이슈가 현재 본문과 동일하여 원고를 그대로 유지했어요.",
          });
          return;
        }

        const editedInFlight =
          (userEditGenerationRef !== undefined &&
            userEditGenerationRef.current !== startEditGen) ||
          !areIssuesIdentical(startIssuesSnap, currentIssues);

        if (editedInFlight) {
          // AI 작업 중 중개사가 본문을 수정한 경우 덮어쓰지 않고 비교/선택 패널을 띄움 (W03)
          setPendingAiClusterDiff({ issues: nextIssues, isAi, toneLabel });
          setPrefsPendingRecluster(false);
          setStatusBanner({
            tone: "info",
            message:
              "AI 제안이 도착했습니다. 편집 중인 본문을 보호하기 위해 차이를 확인한 뒤 필요한 이슈만 '본문에 적용'해 주세요.",
          });
          return;
        }

        if (currentIssues.length > 0) setPreviousIssuesSnapshot(currentIssues);
        setUnitIssues(nextIssues);
        const draftPatch: Record<string, unknown> = {
          unitIssues: nextIssues,
          toneStance: activeTone,
        };
        if (typeof assembledHeadline === "string" && assembledHeadline.trim() && setHeadline) {
          setHeadline(assembledHeadline);
          draftPatch.headline = assembledHeadline;
        }
        if (Array.isArray(assembledAltHeadlines) && setAiAlternativeHeadlines) {
          setAiAlternativeHeadlines(assembledAltHeadlines);
        }
        if (typeof assembledBriefingBody === "string" && assembledBriefingBody.trim() && setBriefingBody) {
          setBriefingBody(assembledBriefingBody);
          if (setBriefingTitle) setBriefingTitle("");
          draftPatch.briefingBody = assembledBriefingBody;
          draftPatch.briefingTitle = "";
        }
        if (cadence === "monthly" && Array.isArray(assembledMonthlyCharts) && assembledMonthlyCharts.length > 0) {
          setMonthlyCharts(assembledMonthlyCharts);
          draftPatch.monthlyCharts = assembledMonthlyCharts;
        }
        setPrefsPendingRecluster(false);
        persistLocalDraft(draftPatch);
        setStatusBanner({
          tone: "success",
          message: isAi
            ? `내 주력 권역·관심 분야와 '${toneLabel}' 온도에 맞춰 핵심 이슈 ${nextIssues.length}선을 새로 구성했어요.`
            : `내 주력 권역·관심 분야와 '${toneLabel}' 온도에 맞춰 핵심 이슈 ${nextIssues.length}선을 구성했어요.`,
        });
      } finally {
        if (aiClusterAbortRef.current === controller) {
          aiClusterAbortRef.current = null;
        }
        if (!isStaleContext(snap)) {
          setIsAiClustering(false);
        }
      }
    },
    [
      audienceRole,
      cadence,
      deals,
      isAiClustering,
      isStaleContext,
      newsPool,
      persistLocalDraft,
      preferredChannels,
      preferredRegions,
      selectedDealIds,
      setAiAlternativeHeadlines,
      setBriefingBody,
      setBriefingTitle,
      setHeadline,
      setIsAiClustering,
      setMonthlyCharts,
      setPreviousIssuesSnapshot,
      setStatusBanner,
      setUnitIssues,
      toneStance,
      userEditGenerationRef,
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
      liveRefreshAbortRef.current?.abort();
      const controller = new AbortController();
      liveRefreshAbortRef.current = controller;
      const snap = { ...latestContextRef.current };

      try {
        // V-P0-01: 미저장·미편집 초기 진입(또는 새 주기 전환) 시 구형 참고 예시 대신
        // DB 사전 검증 v11.5 마스터 앙상블을 1순위로 즉시 적재한다 (< 300ms, LLM 0회).
        if (
          opts?.backgroundMount &&
          !editionId &&
          !hasUserEditedDraft &&
          shouldAutoHydrateFallbackIssues({
            currentIssues: latestUnitIssuesRef.current as unknown as Record<string, unknown>[],
            incomingLiveCandidates: [{ id: "v115-probe" }],
            userEditedIssues: hasUserEditedDraft,
          })
        ) {
          let v10Fast = await requestV10AssembledEdition({
            cadence,
            preferredRegions,
            preferredChannels,
            toneStance,
            audienceRole,
          });
          if (
            !v10Fast.assembled &&
            v10Fast.reason === "NO_VERIFIED_ENSEMBLE" &&
            v10Fast.alternatives &&
            v10Fast.alternatives.length > 0
          ) {
            const bestAlt = v10Fast.alternatives[0]!;
            v10Fast = await requestV10AssembledEdition({
              cadence,
              preferredRegions,
              preferredChannels,
              toneStance: bestAlt.toneStance,
              audienceRole: bestAlt.audienceRole,
            });
          }
          if (
            !controller.signal.aborted &&
            !isStaleContext(snap) &&
            v10Fast.assembled &&
            Array.isArray(v10Fast.unitIssues) &&
            v10Fast.unitIssues.length > 0 &&
            shouldAutoHydrateFallbackIssues({
              currentIssues: latestUnitIssuesRef.current as unknown as Record<string, unknown>[],
              incomingLiveCandidates: v10Fast.unitIssues as unknown as Record<string, unknown>[],
              userEditedIssues: hasUserEditedDraft,
            })
          ) {
            setUnitIssues(v10Fast.unitIssues);
            if (typeof v10Fast.headline === "string" && v10Fast.headline.trim() && setHeadline) {
              setHeadline((prev) => (prev.trim() ? prev : v10Fast.headline!.trim()));
            }
            if (Array.isArray(v10Fast.alternativeHeadlines) && setAiAlternativeHeadlines) {
              setAiAlternativeHeadlines(v10Fast.alternativeHeadlines);
            }
            if (
              typeof v10Fast.briefingBody === "string" &&
              v10Fast.briefingBody.trim() &&
              setBriefingBody
            ) {
              setBriefingBody((prev) => (prev.trim() ? prev : v10Fast.briefingBody!.trim()));
            }
            if (Array.isArray(v10Fast.monthlyCharts) && v10Fast.monthlyCharts.length > 0) {
              setMonthlyCharts(v10Fast.monthlyCharts);
            }
            if (Array.isArray(v10Fast.outlinkHeadlines) && setOutlinkHeadlines) {
              setOutlinkHeadlines(v10Fast.outlinkHeadlines);
            }
            if (v10Fast.marketDataStrip && setMarketDataStrip) {
              setMarketDataStrip(v10Fast.marketDataStrip);
            }
            return;
          }
        }

        const qs = new URLSearchParams({
          channel,
          cadence,
          live: "1",
          regions: preferredRegions.join(","),
          channels: preferredChannels.join(","),
          tone: toneStance,
        });
        const res = await fetch(`/api/broker/magazine/news-channels?${qs.toString()}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted || isStaleContext(snap)) return;
        if (!res.ok) {
          if (!opts?.backgroundMount && res.status !== 401 && res.status !== 404) {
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
        if (controller.signal.aborted || isStaleContext(snap)) return;
        if (json?.ok && Array.isArray(json.items) && json.items.length > 0) {
          const incoming = json.items;
          const merged = mergeIncomingNewsPool(newsPool, incoming, channel);
          setNewsPool(merged);

          const activeDealTitles = deals
            .filter((d) => selectedDealIds.includes(d.id))
            .map((d) => d.title);
          const nextCandidates = clusterArticlesIntoFiveIssues(merged, {
            cadence,
            preferredRegions,
            preferredChannels,
            dealKeywords: activeDealTitles,
            toneStance,
            editorFullBrief: true,
          });
          setCandidateIssues(nextCandidates);

          // W03: 백그라운드 마운트 새로고침은 기본적으로 후보 보관함만 갱신하며 실제 작성본·dirty 상태를 건드리지 않는다.
          // 단, Day-0 백지 계정이 curated_static_fallback 정적 예시만 들고 있는 미편집 상태에서는
          // 첫 클릭 공개 시 422 보류를 예방하기 위해 검증된 실시간 이슈로 무음 승격한다.
          if (opts?.backgroundMount) {
            const liveOnlyCandidates = filterNonFallbackIssues(
              nextCandidates as unknown as Record<string, unknown>[],
            ) as unknown as AxiosUnitIssue[];
            if (
              shouldAutoHydrateFallbackIssues({
                currentIssues: latestUnitIssuesRef.current as unknown as Record<string, unknown>[],
                incomingLiveCandidates: liveOnlyCandidates as unknown as Record<string, unknown>[],
                userEditedIssues: hasUserEditedDraft,
              })
            ) {
              setUnitIssues(liveOnlyCandidates);
            }
            return;
          }

          if (nextCandidates.length > 0) {
            setPendingAiClusterDiff({
              issues: nextCandidates,
              isAi: false,
              toneLabel: TONE_STANCE_META[toneStance].label,
            });
            setStatusBanner({
              tone: "info",
              message: `최신 뉴스 후보 ${nextCandidates.length}건을 불러왔습니다. 필요한 이슈만 본문에 적용하세요.`,
            });
          }
        }
      } catch {
        if (controller.signal.aborted || isStaleContext(snap)) return;
        if (!opts?.backgroundMount) {
          setStatusBanner({
            tone: "error",
            message: "네트워크 오류로 최신 뉴스를 불러오지 못했어요.",
          });
        }
      } finally {
        if (liveRefreshAbortRef.current === controller) {
          liveRefreshAbortRef.current = null;
        }
      }
    },
    [
      audienceRole,
      cadence,
      deals,
      editionId,
      hasUserEditedDraft,
      isStaleContext,
      newsPool,
      preferredChannels,
      preferredRegions,
      selectedDealIds,
      setAiAlternativeHeadlines,
      setBriefingBody,
      setHeadline,
      setMonthlyCharts,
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
    candidateIssues,
    pendingAiClusterDiff,
    monthlyStatsError,
    txCompletenessStatus,
    applyCandidateIssueToUnit,
    dismissAiClusterDiff,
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
