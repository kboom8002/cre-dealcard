"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AssignableDealItem } from "@/components/magazine-editor/DealSlotAssigner";
import { getNextPublishHint } from "@/components/magazine-editor/MagazinePublishChecklist";
import type { NewsletterTargetSegment } from "@/components/broker/studio/SendListSummaryBar";
import type { MonthlyRegionKey } from "@/domain/magazine/monthly-stats-charts";
import type { MonthlyChartPairId } from "@/domain/magazine/monthly-stats-hydration";
import type {
  NewsletterToneStance,
  SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import type { AxiosUnitIssue, MarketTemperature, MonthlyRegionalChart } from "@/domain/magazine/types";
import { copyText, copyTextFromPromise, COPY_FAILED_MESSAGE } from "@/lib/ux/clipboard";
import { buildNewsletterKakaoGreeting } from "@/lib/magazine/kakao-greeting";
import { shareKakaoFeed, getSiteOrigin } from "@/lib/kakao/share";
import { toKstDate, todayKst } from "@/lib/magazine/kst";
import { buildOgImageUrl, resolvePublicBaseUrl } from "@/lib/magazine/share-urls";
import type { deriveCadenceIssueMeta, NewsletterCadence } from "@/lib/magazine/newsletter-cadence";
import type { HonestSaveState } from "@/lib/ux/lexicon";
import type { AutosaveStatus } from "@/components/magazine-editor/useEditionAutosave";
import {
  appendTargetSegmentToUrl,
  buildApiErrorStatusBanner,
  isUuidLike,
  isValidIsoDate,
  type NewsletterStepKey,
  type SavedEditionSummary,
  type StatusBannerState,
} from "../_components/magazine-workspace-types";
import type { SendDeliveryMode } from "../_components/NewsletterSendStepPanel";

export interface OfflineReplyEntry {
  id: string;
  editionId: string | null;
  clientKey: string;
  clientName: string;
  channel: "phone" | "kakao";
  note: string;
  loggedAt: string;
  clientRequestId?: string;
}

export interface PendingPublishConfirmState {
  intent:
    | "publish_only"
    | "publish_and_copy_link"
    | "publish_and_copy_greeting"
    | "publish_and_kakao_share"
    | "publish_and_copy_vip";
  isRepublishDirty: boolean;
  vipTextBuilder?: (url: string) => string;
}

export interface PendingSendConfirmState {
  scheduleMorning: boolean;
  targetSegment: NewsletterTargetSegment;
  audienceLabel: string;
  eligibleCount: number;
  requiresPublishFirst: boolean;
  channelLabel: string;
  scheduleLabel: string;
  draftRevisionKey: string;
  confirmedServerUpdatedAt: string | null;
  confirmedRecipientSetDigest?: string | null;
  confirmedSendMode?: SendDeliveryMode;
  revisionDisplayLabel: string;
  countChangedNotice?: string | null;
}

function buildDealVersionsMap(
  selectedDealIds: readonly string[],
  deals: readonly AssignableDealItem[],
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const id of selectedDealIds) {
    const deal = deals.find((d) => d.id === id) as
      | (AssignableDealItem & {
          updatedAt?: string;
          version?: string | number;
          imId?: string;
        })
      | undefined;
    if (deal) {
      map[id] = [
        deal.updatedAt ?? "",
        deal.version ?? "",
        deal.imId ?? "",
        deal.title ?? "",
        deal.priceBand ?? deal.price ?? "",
      ].join("|");
    }
  }
  return map;
}

function buildGreetingOnlyWithoutUrl(
  params: Parameters<typeof buildNewsletterKakaoGreeting>[0],
): string {
  const raw = buildNewsletterKakaoGreeting({ ...params, publicUrl: "" });
  return raw
    .split("\n")
    .filter((line) => !line.trim().startsWith("▶ 소식지 바로 보기:"))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
import type {
  DeliveryReceiptRowItem,
  DistributionSummaryRowItem,
} from "../_components/NewsletterDeliveryReceiptsPanel";
import type { DistributeOutcomeCardData } from "../_components/distribute-result-helper";
import {
  buildIssueRequestBody,
  buildPublishPatchBody,
  buildSelectedDealSnapshots,
  parseServerSaveSuccess,
  resolveFallbackIssueIsoDate,
  resolvePopulatedMonthlyCharts,
  resolvePublishPatchSuccessUrl,
  saveDraftRecordToSlots,
  upsertSavedEditionSummary,
} from "../_lib/edition-payload";
import {
  computeNewsletterDraftRevisionKey,
  executeSendSelectedEdition,
  fetchLiveSendPreflight,
  getAudienceSegmentLabel,
  patchEditionRegionFocusRequest,
  resolveNewsletterSendDecision,
  resolvePublishOriginState,
  type NewsletterPublishOriginState,
  type NewsletterSendDecision,
} from "../_lib/edition-dispatch";

export interface UseNewsletterPublishAndDispatchParams {
  activeStep: NewsletterStepKey;
  setActiveStep: React.Dispatch<React.SetStateAction<NewsletterStepKey>>;
  cadence: NewsletterCadence;
  autoMeta: ReturnType<typeof deriveCadenceIssueMeta>;
  issueDateStr: string;
  setIssueDateStr: React.Dispatch<React.SetStateAction<string>>;
  editionId: string | null;
  setEditionId: React.Dispatch<React.SetStateAction<string | null>>;
  effectiveSlotSlug: string;
  draftSlotSlugOverride: string | null;
  setDraftSlotSlugOverride: React.Dispatch<React.SetStateAction<string | null>>;
  editions: SavedEditionSummary[];
  setEditions: React.Dispatch<React.SetStateAction<SavedEditionSummary[]>>;
  selectedSavedEdition: SavedEditionSummary | null;
  isPublished: boolean;
  setIsPublished: React.Dispatch<React.SetStateAction<boolean>>;
  republishAsToday: boolean;
  publishedUrl: string | null;
  setPublishedUrl: React.Dispatch<React.SetStateAction<string | null>>;
  saveState: HonestSaveState;
  setSaveState: React.Dispatch<React.SetStateAction<HonestSaveState>>;
  setLocalStorageMode: React.Dispatch<React.SetStateAction<"none" | "local_only">>;
  setLastSavedAt: React.Dispatch<React.SetStateAction<Date | string | null>>;
  headline: string;
  summary: string;
  briefingTitle: string;
  briefingBody: string;
  regionFocus: string;
  marketTemp: MarketTemperature | null;
  toneStance: NewsletterToneStance;
  showMarketTempBadge: boolean;
  monthlyRegion: MonthlyRegionKey;
  monthlyPairId: MonthlyChartPairId;
  monthlyCharts: MonthlyRegionalChart[];
  marketDataStrip?: Record<string, unknown> | null;
  outlinkHeadlines?: Array<{
    title: string;
    publisher: string;
    publishedAtYmd?: string;
    url: string;
  }>;
  deals: AssignableDealItem[];
  selectedDealIds: string[];
  dealComments: Record<string, string>;
  unitIssues: AxiosUnitIssue[];
  preferredRegions: string[];
  preferredChannels: SpecificNewsChannelId[];
  sections: { id: string; enabled: boolean }[];
  isSectionEnabled: (id: string) => boolean;
  targetSegment: NewsletterTargetSegment;
  sendMode: SendDeliveryMode;
  userExplicitlyChoseWebOnly?: boolean;
  sendDisabled?: boolean;
  setSendDisabled?: React.Dispatch<React.SetStateAction<boolean>>;
  subscribersLoading?: boolean;
  subscribersLoadError?: string | null;
  setSubscribersLoadError?: React.Dispatch<React.SetStateAction<string | null>>;
  onForceWebOnlySendMode?: () => void;
  subscriberCount?: number;
  selectedAudienceCount?: number;
  eligibleAudienceCount?: number;
  segmentCounts?: { all: number; buyer: number; seller: number } | null;
  segmentEligibleCounts?: { all: number; buyer: number; seller: number } | null;
  setSubscriberCount?: React.Dispatch<React.SetStateAction<number>>;
  setSegmentCounts?: React.Dispatch<
    React.SetStateAction<{ all: number; buyer: number; seller: number } | null>
  >;
  setSegmentEligibleCounts?: React.Dispatch<
    React.SetStateAction<{ all: number; buyer: number; seller: number } | null>
  >;
  autosaveStatus?: AutosaveStatus;
  onOpenConflictCompare?: () => void;
  brokerId: string;
  brokerSlug: string;
  setBrokerSlug: React.Dispatch<React.SetStateAction<string>>;
  brokerName: string;
  brokerOffice: string;
  brokerPhone: string;
  savingLockRef: React.MutableRefObject<boolean>;
  scopeUidRef: React.MutableRefObject<string | null>;
  hydratedSlotKeyRef: React.MutableRefObject<string | null>;
  serverRegionFocusByIdRef: React.MutableRefObject<Map<string, string>>;
  lastSyncedRegionFocusRef: React.MutableRefObject<string>;
  autosave: {
    syncUpdatedAt: (iso: string) => void;
    markClean: () => void;
  };
  buildEditionRegionPatchPayload: (focusValue: string) => Record<string, unknown>;
  syncUrlParams: (
    nextEditionId: string | null,
    nextCadence: NewsletterCadence | "special",
    opts?: { openMobileEditor?: boolean; nextStep?: NewsletterStepKey },
  ) => void;
  handleSelectStep: (
    nextStep: NewsletterStepKey,
    opts?: {
      preserveBanner?: boolean;
      editionIdOverride?: string | null;
      cadenceOverride?: NewsletterCadence | "special";
      openMobileEditor?: boolean;
    },
  ) => void;
  setStatusBanner: React.Dispatch<React.SetStateAction<StatusBannerState | null>>;
}

export function useNewsletterPublishAndDispatch(p: UseNewsletterPublishAndDispatchParams) {
  const {
    activeStep,
    setActiveStep,
    cadence,
    autoMeta,
    issueDateStr,
    setIssueDateStr,
    editionId,
    setEditionId,
    effectiveSlotSlug,
    draftSlotSlugOverride,
    setDraftSlotSlugOverride,
    editions,
    setEditions,
    selectedSavedEdition,
    isPublished,
    setIsPublished,
    republishAsToday,
    publishedUrl,
    setPublishedUrl,
    saveState,
    setSaveState,
    setLocalStorageMode,
    setLastSavedAt,
    headline,
    summary,
    briefingTitle,
    briefingBody,
    regionFocus,
    marketTemp,
    toneStance,
    showMarketTempBadge,
    monthlyRegion,
    monthlyPairId,
    monthlyCharts,
    marketDataStrip,
    outlinkHeadlines,
    deals,
    selectedDealIds,
    dealComments,
    unitIssues,
    preferredRegions,
    preferredChannels,
    sections,
    isSectionEnabled,
    targetSegment,
    sendMode,
    userExplicitlyChoseWebOnly = false,
    sendDisabled = false,
    setSendDisabled,
    subscribersLoading = false,
    subscribersLoadError = null,
    setSubscribersLoadError,
    onForceWebOnlySendMode,
    subscriberCount = 0,
    selectedAudienceCount,
    eligibleAudienceCount,
    segmentCounts = null,
    segmentEligibleCounts = null,
    setSubscriberCount,
    setSegmentCounts,
    setSegmentEligibleCounts,
    autosaveStatus,
    onOpenConflictCompare,
    brokerId,
    brokerSlug,
    setBrokerSlug,
    brokerName,
    brokerOffice,
    brokerPhone,
    savingLockRef,
    scopeUidRef,
    hydratedSlotKeyRef,
    serverRegionFocusByIdRef,
    lastSyncedRegionFocusRef,
    autosave,
    buildEditionRegionPatchPayload,
    syncUrlParams,
    handleSelectStep,
    setStatusBanner,
  } = p;

  const [sending, setSending] = useState<boolean>(false);
  const actionLockRef = useRef<boolean>(false);
  const preflightLockRef = useRef<boolean>(false);
  const editionIdRef = useRef<string | null>(editionId);
  editionIdRef.current = editionId;
  const pendingClientRequestRef = useRef<{ key: string; id: string } | null>(null);

  const [historyReceipts, setHistoryReceipts] = useState<DeliveryReceiptRowItem[]>([]);
  const [historyDistributions, setHistoryDistributions] = useState<DistributionSummaryRowItem[]>([]);
  const [deliveredRecipientIds, setDeliveredRecipientIds] = useState<string[]>([]);
  const [meaningfulReplierIds, setMeaningfulReplierIds] = useState<string[]>([]);
  const [meaningfulUniqueReplierCount, setMeaningfulUniqueReplierCount] = useState<number>(0);
  const [meaningfulReplyEventCount, setMeaningfulReplyEventCount] = useState<number>(0);
  const [receiptsStatus, setReceiptsStatus] = useState<"ok" | "unavailable">("ok");
  const [offlineReplies, setOfflineReplies] = useState<OfflineReplyEntry[]>([]);
  const [historyScope, setHistoryScope] = useState<"edition" | "all">("edition");
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [cancellingSchedule, setCancellingSchedule] = useState<boolean>(false);
  const [sendRuntimeStatus, setSendRuntimeStatus] = useState<{
    sendEnabled: boolean;
    dryRun: boolean;
    hasResendKey: boolean;
  } | null>(null);
  const sendRuntimeFetchedRef = useRef<boolean>(false);
  const [distributeOutcome, setDistributeOutcome] = useState<DistributeOutcomeCardData | null>(null);
  const [pendingPublishConfirm, setPendingPublishConfirm] =
    useState<PendingPublishConfirmState | null>(null);
  const [pendingSendConfirm, setPendingSendConfirm] =
    useState<PendingSendConfirmState | null>(null);
  const [retryCopyUrl, setRetryCopyUrl] = useState<string | null>(null);

  const originState: NewsletterPublishOriginState = resolvePublishOriginState({
    isPublished,
    publishedUrl,
    saveState,
    autosaveStatus,
  });

  const resolvedAudienceCount = selectedAudienceCount ?? subscriberCount;
  const resolvedEligibleCount = eligibleAudienceCount ?? resolvedAudienceCount;
  const sendDecision: NewsletterSendDecision = resolveNewsletterSendDecision({
    desiredMode: sendMode,
    userExplicitlyChoseWebOnly,
    subscribersLoading,
    subscribersLoadError,
    subscriberCount,
    selectedAudienceCount: resolvedAudienceCount,
    eligibleAudienceCount: resolvedEligibleCount,
    sendDisabled,
    sendRuntimeStatus,
    headline,
  });
  const emailBlocked = sendDecision.emailBlocked;

  const currentDraftRevisionKey = computeNewsletterDraftRevisionKey({
    editionId,
    headline,
    briefingBody,
    selectedDealIds,
    dealComments,
    unitIssueCount: unitIssues.length,
    unitIssues: unitIssues as unknown as ReadonlyArray<Record<string, unknown>>,
    monthlyCharts,
    activeSections: sections,
    issueDate: issueDateStr,
    dealVersions: buildDealVersionsMap(selectedDealIds, deals),
    targetSegment,
    sendMode,
    scheduleMorning: sendMode === "schedule_0830",
  });
  const currentRevisionDisplayLabel = editionId
    ? isPublished && originState === "published_clean"
      ? `공개판 (${autoMeta.yearMonthLabel})`
      : `편집 초안 (${autoMeta.yearMonthLabel})`
    : `신규 초안 (${autoMeta.yearMonthLabel})`;

  const applyRuntimeStatusIfChanged = useCallback(
    (rawStatus: { sendEnabled?: unknown; dryRun?: unknown; hasResendKey?: unknown } | null | undefined) => {
      if (
        !rawStatus ||
        typeof rawStatus !== "object" ||
        typeof rawStatus.sendEnabled !== "boolean" ||
        typeof rawStatus.dryRun !== "boolean" ||
        typeof rawStatus.hasResendKey !== "boolean"
      ) {
        return;
      }
      const next = {
        sendEnabled: rawStatus.sendEnabled,
        dryRun: rawStatus.dryRun,
        hasResendKey: rawStatus.hasResendKey,
      };
      sendRuntimeFetchedRef.current = true;
      setSendRuntimeStatus((prev) => {
        if (
          prev &&
          prev.sendEnabled === next.sendEnabled &&
          prev.dryRun === next.dryRun &&
          prev.hasResendKey === next.hasResendKey
        ) {
          return prev;
        }
        return next;
      });
    },
    [],
  );

  const fetchHistoryAnalytics = useCallback(
    async (opts?: { silent?: boolean; scope?: "edition" | "all" }) => {
      if (typeof fetch === "undefined") return;
      const effectiveScope = opts?.scope ?? historyScope;
      if (effectiveScope === "edition" && !editionId && !opts?.silent) {
        setHistoryReceipts([]);
        setHistoryDistributions([]);
        setDeliveredRecipientIds([]);
        setMeaningfulReplierIds([]);
        setHistoryError(null);
        setHistoryLoading(false);
        if (!sendRuntimeFetchedRef.current) {
          try {
            const res = await fetch("/api/broker/magazine/analytics?tier=warm", {
              cache: "no-store",
            });
            if (res.ok) {
              const json = (await res.json().catch(() => null)) as {
                sendRuntimeStatus?: { sendEnabled?: unknown; dryRun?: unknown; hasResendKey?: unknown } | null;
              } | null;
              applyRuntimeStatusIfChanged(json?.sendRuntimeStatus);
            }
          } catch {
            // silent runtime probe failure
          }
        }
        return;
      }

      if (!opts?.silent) {
        setHistoryLoading(true);
        setHistoryError(null);
      }
      try {
        const query =
          effectiveScope === "edition" && editionId
            ? `/api/broker/magazine/analytics?tier=warm&editionId=${encodeURIComponent(editionId)}`
            : "/api/broker/magazine/analytics?tier=warm";
        const res = await fetch(query, {
          cache: "no-store",
        });
        if (!res.ok) {
          if (!opts?.silent) {
            setHistoryError("발송·수신확인 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
          }
          return;
        }
        const json = (await res.json().catch(() => null)) as {
          deliveryReceipts?: unknown;
          recentDistributions?: unknown;
          deliveredRecipientIds?: unknown;
          meaningfulReplierIds?: unknown;
          meaningfulUniqueReplierCount?: unknown;
          meaningfulReplyEventCount?: unknown;
          receiptsStatus?: unknown;
          offlineReplies?: unknown;
          sendRuntimeStatus?: {
            sendEnabled?: unknown;
            dryRun?: unknown;
            hasResendKey?: unknown;
          } | null;
        } | null;
        applyRuntimeStatusIfChanged(json?.sendRuntimeStatus);
        if (!opts?.silent) {
          setReceiptsStatus(
            json?.receiptsStatus === "unavailable" ? "unavailable" : "ok",
          );
          setHistoryReceipts(
            Array.isArray(json?.deliveryReceipts)
              ? (json.deliveryReceipts as DeliveryReceiptRowItem[])
              : [],
          );
          setHistoryDistributions(
            Array.isArray(json?.recentDistributions)
              ? (json.recentDistributions as DistributionSummaryRowItem[])
              : [],
          );
          setDeliveredRecipientIds(
            Array.isArray(json?.deliveredRecipientIds)
              ? (json.deliveredRecipientIds.filter((id): id is string => typeof id === "string"))
              : [],
          );
          const nextReplierIds = Array.isArray(json?.meaningfulReplierIds)
            ? json.meaningfulReplierIds.filter((id): id is string => typeof id === "string")
            : [];
          setMeaningfulReplierIds(nextReplierIds);
          setMeaningfulUniqueReplierCount(
            typeof json?.meaningfulUniqueReplierCount === "number"
              ? json.meaningfulUniqueReplierCount
              : nextReplierIds.length,
          );
          setMeaningfulReplyEventCount(
            typeof json?.meaningfulReplyEventCount === "number"
              ? json.meaningfulReplyEventCount
              : nextReplierIds.length,
          );
          setOfflineReplies((prev) => {
            const incoming = Array.isArray(json?.offlineReplies)
              ? (json.offlineReplies as OfflineReplyEntry[])
              : [];
            const seenClientReq = new Set(
              incoming.map((r) => r.clientRequestId).filter((v): v is string => Boolean(v)),
            );
            const stillPendingLocal = prev.filter(
              (r) =>
                r.id.startsWith("local-") &&
                (!r.clientRequestId || !seenClientReq.has(r.clientRequestId)) &&
                !incoming.some(
                  (srv) =>
                    srv.clientKey === r.clientKey &&
                    srv.channel === r.channel &&
                    srv.note === r.note &&
                    Math.abs(Date.parse(srv.loggedAt) - Date.parse(r.loggedAt)) < 15_000,
                ),
            );
            return [...incoming, ...stillPendingLocal];
          });
        }
      } catch {
        if (!opts?.silent) {
          setHistoryError("네트워크 연결을 확인한 뒤 다시 시도해 주세요.");
        }
      } finally {
        if (!opts?.silent) {
          setHistoryLoading(false);
        }
      }
    },
    [applyRuntimeStatusIfChanged, editionId, historyScope],
  );

  const handleCancelSchedule = useCallback(
    async (opts?: {
      editionId?: string | null;
      batchId?: string | null;
      scheduleKey?: string | null;
    }) => {
      if (cancellingSchedule) return;
      const fallbackDistEditionId = historyDistributions
        .map((d) =>
          (d.scheduledCount ?? 0) > 0 &&
          typeof (d as { editionId?: unknown }).editionId === "string"
            ? (d as { editionId?: string }).editionId
            : null,
        )
        .find((v): v is string => Boolean(v));
      const targetEditionId =
        opts?.editionId?.trim() ||
        editionId?.trim() ||
        historyReceipts.find((r) => r.status === "scheduled" && r.editionId)?.editionId ||
        fallbackDistEditionId ||
        null;

      if (!targetEditionId) {
        setStatusBanner({
          tone: "error",
          message:
            "취소할 호수를 먼저 선택해 주세요. 호수가 지정되지 않아 예약 취소를 중단했습니다.",
        });
        return;
      }

      setCancellingSchedule(true);
      try {
        const res = await fetch("/api/broker/magazine/distribute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "cancel_schedule",
            editionId: targetEditionId,
            ...(opts?.batchId ? { batchId: opts.batchId } : {}),
            ...(opts?.scheduleKey ? { scheduleKey: opts.scheduleKey } : {}),
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          message?: string;
          error?: { message?: string };
        } | null;
        if (!res.ok || json?.ok === false) {
          setStatusBanner({
            tone: "error",
            message:
              json?.error?.message ||
              json?.message ||
              "예약 발송을 취소하지 못했어요. 잠시 후 다시 시도해 주세요.",
          });
          return;
        }
        setDistributeOutcome((prev) => (prev?.scheduledForIso ? null : prev));
        setStatusBanner({
          tone: "success",
          message: json?.message || "오전 08:30 예약 발송을 취소했어요.",
        });
        await fetchHistoryAnalytics();
      } catch {
        setStatusBanner({
          tone: "error",
          message: "네트워크 오류로 예약 발송을 취소하지 못했어요.",
        });
      } finally {
        setCancellingSchedule(false);
      }
    },
    [
      cancellingSchedule,
      editionId,
      fetchHistoryAnalytics,
      historyDistributions,
      historyReceipts,
      setStatusBanner,
    ],
  );

  useEffect(() => {
    if (activeStep === "history") {
      void fetchHistoryAnalytics();
      return;
    }
    if (activeStep === "send" && !sendRuntimeFetchedRef.current) {
      sendRuntimeFetchedRef.current = true;
      void fetchHistoryAnalytics({ silent: true });
    }
  }, [activeStep, fetchHistoryAnalytics]);

  const handleServerSave = useCallback(
    async (opts?: {
      saveAsDraft?: boolean;
      refreshPublishDate?: boolean;
    }): Promise<{
      ok: boolean;
      publicUrl: string | null;
      savedEditionId: string | null;
      savedIssueDate: string;
      errorBanner?: StatusBannerState;
    }> => {
      const fallbackIsoDate = resolveFallbackIssueIsoDate(issueDateStr, autoMeta.dateStr);
      const currentEditionId = editionIdRef.current;

      if (savingLockRef.current) {
        return {
          ok: false,
          publicUrl: publishedUrl,
          savedEditionId: currentEditionId,
          savedIssueDate: fallbackIsoDate,
        };
      }
      savingLockRef.current = true;
      const shouldSaveAsDraft = Boolean(opts?.saveAsDraft) && !isPublished;
      setSaveState("saving");

      const issueSlug = effectiveSlotSlug;
      const hasPublishedCollision =
        !currentEditionId &&
        editions.some(
          (e) =>
            e.status === "published" &&
            (e.cadence ?? "monthly") === cadence &&
            e.slug === issueSlug,
        );

      try {
        const selectedDealSnapshots = buildSelectedDealSnapshots(selectedDealIds, deals, dealComments);
        const populatedMonthlyCharts = resolvePopulatedMonthlyCharts(
          cadence,
          sections,
          monthlyCharts,
          monthlyRegion,
          monthlyPairId,
        );
        const trimmedRegionFocus = regionFocus.trim();
        const requestBody = {
          ...buildIssueRequestBody({
            editionId: currentEditionId,
            cadence,
            autoMeta,
            fallbackIsoDate,
            issueSlug,
            shouldSaveAsDraft,
            createDistinctIfPublished: Boolean(draftSlotSlugOverride) || hasPublishedCollision,
            headline,
            summary,
            briefingTitle,
            briefingBody,
            marketTemp,
            toneStance,
            showMarketTempBadge,
            monthlyRegion,
            monthlyPairId,
            populatedMonthlyCharts,
            marketDataStrip,
            outlinkHeadlines,
            selectedDealIds,
            selectedDealSnapshots,
            dealComments,
            unitIssues,
            preferredRegions,
            preferredChannels,
            sections,
            targetSegment,
          }),
          regionFocus: trimmedRegionFocus,
          ...(opts?.refreshPublishDate ? { refreshPublishDate: true } : {}),
        };

        const res = await fetch("/api/magazine/issues", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
        });

        if (res.ok) {
          const json = (await res.json().then((v) => v, () => null)) as Record<string, unknown> | null;
          const parsed = parseServerSaveSuccess({
            json,
            brokerId,
            brokerSlug,
            scopeUidHint: scopeUidRef.current,
            editionId: currentEditionId,
            issueSlug,
            fallbackIsoDate,
            shouldSaveAsDraft,
            cadence,
            autoMeta,
            headline,
            summary,
            briefingTitle,
            briefingBody,
            marketTemp,
            toneStance,
            showMarketTempBadge,
            monthlyRegion,
            monthlyPairId,
            populatedMonthlyCharts,
            marketDataStrip,
            outlinkHeadlines,
            selectedDealIds,
            dealComments,
            preferredRegions,
            preferredChannels,
            unitIssues,
            sections,
            targetSegment,
          });
          if (parsed.returnedSlug) setBrokerSlug(parsed.returnedSlug);
          if (parsed.nextId) {
            editionIdRef.current = parsed.nextId;
            setEditionId(parsed.nextId);
            setDraftSlotSlugOverride(null);
          }
          setEditions((prev) => upsertSavedEditionSummary(prev, parsed.nextEntry));
          let effectiveNowIso = parsed.nowIso;
          if (
            shouldSaveAsDraft &&
            isUuidLike(parsed.effectiveId) &&
            trimmedRegionFocus !== lastSyncedRegionFocusRef.current
          ) {
            try {
              const { ok: rfOk, updatedAt: rfUpdatedAt } = await patchEditionRegionFocusRequest(
                parsed.effectiveId,
                buildEditionRegionPatchPayload(trimmedRegionFocus),
              );
              if (rfOk) {
                if (rfUpdatedAt) effectiveNowIso = rfUpdatedAt;
                lastSyncedRegionFocusRef.current = trimmedRegionFocus;
              }
            } catch {
              // ignore regionFocus follow-up failure; local draft remains intact
            }
          }
          serverRegionFocusByIdRef.current.set(parsed.effectiveId, trimmedRegionFocus);
          autosave.syncUpdatedAt(effectiveNowIso);
          autosave.markClean();
          setPublishedUrl(parsed.resolvedUrl);
          setIsPublished(!shouldSaveAsDraft);
          if (!shouldSaveAsDraft && isValidIsoDate(parsed.savedIssueDate)) {
            setIssueDateStr(parsed.savedIssueDate);
          }
          setLocalStorageMode("none");
          setSaveState("saved");
          setLastSavedAt(new Date());
          try {
            saveDraftRecordToSlots({
              slotKey: parsed.finalSlotKey,
              removeSlotKey: parsed.prevTempSlotKey,
              writeLegacyKey: true,
              activeScopeUid: parsed.activeScopeUid,
              payload: {
                ...parsed.savedDraftPayload,
                regionFocus: trimmedRegionFocus,
                sendMode,
                toneStance,
                showMarketTempBadge,
              } as typeof parsed.savedDraftPayload & {
                regionFocus: string;
                sendMode: SendDeliveryMode;
                toneStance: NewsletterToneStance;
                showMarketTempBadge: boolean;
              },
            });
            hydratedSlotKeyRef.current = parsed.finalSlotKey;
          } catch {
            // ignore storage quota errors
          }
          syncUrlParams(parsed.effectiveId, cadence);
          return {
            ok: true,
            publicUrl: parsed.resolvedUrl,
            savedEditionId: parsed.nextId ?? null,
            savedIssueDate: parsed.savedIssueDate,
          };
        }

        let errorStatus = res.status;
        let errorJson = await res.json().then((v) => v, () => null);

        if (!shouldSaveAsDraft && res.status === 404 && currentEditionId) {
          const basePublishPatch = buildPublishPatchBody({
            isPublished,
            fallbackIsoDate,
            headline,
            summary,
            briefingTitle,
            briefingBody,
            marketTemp,
            toneStance,
            showMarketTempBadge,
            monthlyRegion,
            monthlyPairId,
            populatedMonthlyCharts,
            marketDataStrip,
            outlinkHeadlines,
            selectedDealIds,
            dealComments,
            unitIssues,
            sections,
            targetSegment,
          }) as Record<string, unknown>;
          const publishPatchBody =
            basePublishPatch.content && typeof basePublishPatch.content === "object"
              ? {
                  ...basePublishPatch,
                  content: {
                    ...(basePublishPatch.content as Record<string, unknown>),
                    regionFocus: trimmedRegionFocus,
                  },
                }
              : { ...basePublishPatch, regionFocus: trimmedRegionFocus };
          const patchRes = await fetch(`/api/magazine/editions/${encodeURIComponent(currentEditionId)}/publish`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(publishPatchBody),
          });
          if (patchRes.ok) {
            const patchJson = (await patchRes.json().then((v) => v, () => null)) as Record<string, unknown> | null;
            const fallbackUrl = resolvePublishPatchSuccessUrl({
              patchJson,
              brokerSlug,
              fallbackIsoDate,
              fallbackAnchorDate: autoMeta.dateStr,
              editionId: currentEditionId,
              targetSegment,
            });
            serverRegionFocusByIdRef.current.set(currentEditionId, trimmedRegionFocus);
            setPublishedUrl(fallbackUrl);
            setIsPublished(true);
            setLocalStorageMode("none");
            setSaveState("saved");
            setLastSavedAt(new Date());
            return {
              ok: true,
              publicUrl: fallbackUrl,
              savedEditionId: currentEditionId,
              savedIssueDate: fallbackIsoDate,
            };
          }
          errorStatus = patchRes.status;
          errorJson = await patchRes.json().then((v) => v, () => null);
        }

        const errorBanner = buildApiErrorStatusBanner(
          errorStatus,
          errorJson,
          "뉴스레터 저장에 실패했어요. 잠시 후 다시 시도해 주세요.",
        );
        // P.8~9: 422 발행 검증 보류는 서버 동시성 충돌(409)이나 저장 장애가 아니므로 saveState를 'error'로 오염시키지 않는다.
        if (errorStatus !== 422) {
          setSaveState("error");
        }
        setStatusBanner(errorBanner);
        return {
          ok: false,
          publicUrl: null,
          savedEditionId: null,
          savedIssueDate: fallbackIsoDate,
          errorBanner,
        };
      } catch {
        setSaveState("error");
        return {
          ok: false,
          publicUrl: null,
          savedEditionId: null,
          savedIssueDate: fallbackIsoDate,
        };
      } finally {
        savingLockRef.current = false;
      }
    },
    [
      autoMeta,
      autosave,
      briefingBody,
      briefingTitle,
      brokerId,
      brokerSlug,
      buildEditionRegionPatchPayload,
      cadence,
      dealComments,
      deals,
      draftSlotSlugOverride,
      editionId,
      editions,
      effectiveSlotSlug,
      headline,
      hydratedSlotKeyRef,
      isPublished,
      issueDateStr,
      lastSyncedRegionFocusRef,
      marketTemp,
      monthlyCharts,
      monthlyPairId,
      monthlyRegion,
      preferredChannels,
      preferredRegions,
      publishedUrl,
      regionFocus,
      savingLockRef,
      scopeUidRef,
      sections,
      selectedDealIds,
      sendMode,
      serverRegionFocusByIdRef,
      setBrokerSlug,
      setDraftSlotSlugOverride,
      setEditionId,
      setEditions,
      setIsPublished,
      setIssueDateStr,
      setLastSavedAt,
      setLocalStorageMode,
      setPublishedUrl,
      setSaveState,
      setStatusBanner,
      showMarketTempBadge,
      summary,
      syncUrlParams,
      targetSegment,
      toneStance,
      unitIssues,
    ],
  );

  const handleDraftSaveClick = useCallback(async () => {
    const savingAsDraft = !isPublished;
    const result = await handleServerSave({ saveAsDraft: savingAsDraft });
    if (result.ok) {
      setStatusBanner({
        tone: "success",
        message: savingAsDraft
          ? "초안을 서버에 임시저장했어요. 언제든 이어서 작성할 수 있습니다."
          : "발행된 뉴스레터의 수정 내용을 서버에 반영했어요.",
      });
    } else {
      setStatusBanner(
        result.errorBanner ?? {
          tone: "error",
          message: "임시저장에 실패했어요. 네트워크 상태를 확인한 뒤 다시 눌러 주세요.",
        },
      );
    }
  }, [handleServerSave, isPublished, setStatusBanner]);

  const handleCopyGreetingOnly = useCallback(async () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      const greetingText = buildGreetingOnlyWithoutUrl({
        headline: headline.trim(),
        briefingBody,
        publicUrl: "",
        brokerName,
        brokerOffice,
        brokerPhone,
        cadence,
      });
      const copied = await copyText(greetingText);
      if (copied) {
        setStatusBanner({
          tone: "success",
          message: "인사말만 복사했어요 (공개 링크 미포함 · 웹 공개되지 않음)",
        });
      } else {
        setStatusBanner({
          tone: "error",
          message: COPY_FAILED_MESSAGE,
        });
      }
    } finally {
      actionLockRef.current = false;
    }
  }, [briefingBody, brokerName, brokerOffice, brokerPhone, cadence, headline, setStatusBanner]);

  const handleRetryCopyUrl = useCallback(async () => {
    const target = retryCopyUrl || appendTargetSegmentToUrl(publishedUrl, targetSegment);
    if (!target) return;
    const copied = await copyText(target);
    if (copied) {
      setRetryCopyUrl(null);
      setStatusBanner({
        tone: "success",
        message: "공개 링크를 복사했어요 (추가 발행 없음)",
      });
    } else {
      setStatusBanner({
        tone: "error",
        message: COPY_FAILED_MESSAGE,
        fallbackUrl: target,
      });
    }
  }, [publishedUrl, retryCopyUrl, setStatusBanner, targetSegment]);

  const requestVipPublishConfirm = useCallback(
    (vipTextBuilder: (url: string) => string) => {
      if (originState === "conflict_or_error") {
        onOpenConflictCompare?.();
        return;
      }
      if (!headline.trim()) {
        handleSelectStep("title", { preserveBanner: true });
        setStatusBanner({
          tone: "error",
          message: "표지 제목을 입력하면 바로 보낼 수 있어요",
        });
        return;
      }
      setPendingPublishConfirm({
        intent: "publish_and_copy_vip",
        isRepublishDirty: originState === "published_dirty",
        vipTextBuilder,
      });
    },
    [handleSelectStep, headline, onOpenConflictCompare, originState, setStatusBanner],
  );

  const handleCopyLink = useCallback(async () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      const existingUrl = appendTargetSegmentToUrl(publishedUrl, targetSegment);
      const isStaleDaily =
        cadence === "daily" && isValidIsoDate(issueDateStr) && issueDateStr < todayKst();
      if (originState === "published_clean" || originState === "published_dirty") {
        if (!existingUrl) {
          setStatusBanner({
            tone: "warning",
            message: "기존 공개 링크를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.",
          });
          return;
        }
        if (isStaleDaily) {
          setPendingPublishConfirm({
            intent: "publish_and_copy_link",
            isRepublishDirty: originState === "published_dirty",
          });
          return;
        }
        const copied = await copyText(existingUrl);
        if (copied) {
          setRetryCopyUrl(null);
          setStatusBanner({
            tone: "success",
            message:
              originState === "published_dirty"
                ? "기존 공개본 링크를 복사했어요 (수정 중인 초안은 아직 공개되지 않음)"
                : "링크를 복사했어요",
          });
        } else {
          setRetryCopyUrl(existingUrl);
          setStatusBanner({
            tone: "warning",
            message: COPY_FAILED_MESSAGE,
            fallbackUrl: existingUrl,
          });
        }
        return;
      }

      if (originState === "conflict_or_error") {
        if (isPublished && existingUrl) {
          const copied = await copyText(existingUrl);
          if (copied) {
            setStatusBanner({ tone: "success", message: "기존 공개본 링크를 복사했어요" });
          } else {
            setRetryCopyUrl(existingUrl);
            setStatusBanner({ tone: "warning", message: COPY_FAILED_MESSAGE, fallbackUrl: existingUrl });
          }
          return;
        }
        onOpenConflictCompare?.();
        return;
      }

      if (!headline.trim()) {
        handleSelectStep("title", { preserveBanner: true });
        setStatusBanner({
          tone: "error",
          message: "표지 제목을 입력하면 바로 보낼 수 있어요",
        });
        return;
      }

      // W04: 비공개 초안에서는 암묵적 자동 발행 없이 명시적 확인 창으로 진입
      setPendingPublishConfirm({
        intent: "publish_and_copy_link",
        isRepublishDirty: false,
      });
    } finally {
      actionLockRef.current = false;
    }
  }, [
    handleSelectStep,
    headline,
    isPublished,
    onOpenConflictCompare,
    originState,
    publishedUrl,
    setStatusBanner,
    targetSegment,
  ]);

  const handleCopyKakaoGreeting = useCallback(async () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      if (!headline.trim()) {
        handleSelectStep("title", { preserveBanner: true });
        setStatusBanner({
          tone: "error",
          message: "표지 제목을 입력하면 바로 보낼 수 있어요",
        });
        return;
      }

      const existingUrl = appendTargetSegmentToUrl(publishedUrl, targetSegment);
      if (originState === "published_clean" || originState === "published_dirty") {
        if (!existingUrl) return;
        const greetingText = buildNewsletterKakaoGreeting({
          headline: headline.trim(),
          briefingBody,
          publicUrl: existingUrl,
          brokerName,
          brokerOffice,
          brokerPhone,
          cadence,
        });
        const copied = await copyText(greetingText);
        if (copied) {
          setRetryCopyUrl(null);
          setStatusBanner({
            tone: "success",
            message:
              originState === "published_dirty"
                ? "기존 공개본 링크가 포함된 인사말을 복사했어요"
                : "카카오톡 인사말을 복사했어요",
          });
        } else {
          setRetryCopyUrl(existingUrl);
          setStatusBanner({
            tone: "warning",
            message: COPY_FAILED_MESSAGE,
            fallbackUrl: existingUrl,
          });
        }
        return;
      }

      if (originState === "conflict_or_error") {
        if (isPublished && existingUrl) {
          const greetingText = buildNewsletterKakaoGreeting({
            headline: headline.trim(),
            briefingBody,
            publicUrl: existingUrl,
            brokerName,
            brokerOffice,
            brokerPhone,
            cadence,
          });
          await copyText(greetingText);
          setStatusBanner({ tone: "success", message: "기존 공개본 인사말을 복사했어요" });
          return;
        }
        onOpenConflictCompare?.();
        return;
      }

      // W04: 비공개 초안에서는 암묵적 자동 발행 없이 확인 창으로 진입
      setPendingPublishConfirm({
        intent: "publish_and_copy_greeting",
        isRepublishDirty: false,
      });
    } finally {
      actionLockRef.current = false;
    }
  }, [
    briefingBody,
    brokerName,
    brokerOffice,
    brokerPhone,
    cadence,
    handleSelectStep,
    headline,
    isPublished,
    onOpenConflictCompare,
    originState,
    publishedUrl,
    setStatusBanner,
    targetSegment,
  ]);

  const executeKakaoShareWithUrl = useCallback(
    async (targetUrl: string, shareIssueDate: string) => {
      const headlineNorm = headline.replace(/\s+/g, "").toLowerCase();
      const briefingLines = briefingBody
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*[•·▪▸\-*]\s*/, "").trim())
        .filter((line) => {
          if (!line) return false;
          const norm = line.replace(/\s+/g, "").toLowerCase();
          return !headlineNorm || (!norm.startsWith(headlineNorm) && !headlineNorm.startsWith(norm));
        });
      const briefingSnippet = (
        briefingLines.length > 0
          ? briefingLines
          : briefingBody
              .split(/\r?\n/)
              .map((l) => l.replace(/^\s*[•·▪▸\-*]\s*/, "").trim())
              .filter(Boolean)
      )
        .join(" · ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 80);
      const pubBase = resolvePublicBaseUrl() ?? getSiteOrigin();
      const ogSlug = decodeURIComponent(
        brokerSlug.trim() || targetUrl?.match(/\/magazine\/([^/?#]+)/)?.[1] || "magazine",
      );
      const shareOutcome = await shareKakaoFeed({
        title: headline.trim(),
        description: briefingSnippet || `${autoMeta.yearMonthLabel} 뉴스레터`,
        imageUrl: buildOgImageUrl({
          baseUrl: pubBase,
          slug: ogSlug,
          date: shareIssueDate,
          editionId,
        }),
        url: targetUrl,
        buttonTitle: "뉴스레터 열기",
      });

      if (shareOutcome === "kakao") {
        setStatusBanner({
          tone: "success",
          message: "카카오톡 공유 창을 열었어요 (공유 창 열림 · 전달 미확인)",
        });
      } else if (shareOutcome === "copied") {
        setStatusBanner({ tone: "success", message: "링크를 복사했어요" });
      } else {
        setRetryCopyUrl(targetUrl);
        setStatusBanner({
          tone: "warning",
          message: COPY_FAILED_MESSAGE,
          fallbackUrl: targetUrl,
        });
      }
    },
    [autoMeta.yearMonthLabel, briefingBody, brokerSlug, headline, setStatusBanner],
  );

  const handleKakaoShare = useCallback(async () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      if (!headline.trim()) {
        handleSelectStep("title", { preserveBanner: true });
        setStatusBanner({
          tone: "error",
          message: "표지 제목을 입력하면 바로 보낼 수 있어요",
        });
        return;
      }

      const targetUrl = appendTargetSegmentToUrl(publishedUrl, targetSegment);
      const isStaleDaily =
        cadence === "daily" && isValidIsoDate(issueDateStr) && issueDateStr < todayKst();
      if (originState === "published_clean" || originState === "published_dirty") {
        if (!targetUrl) return;
        if (isStaleDaily) {
          setPendingPublishConfirm({
            intent: "publish_and_kakao_share",
            isRepublishDirty: originState === "published_dirty",
          });
          return;
        }
        await executeKakaoShareWithUrl(targetUrl, issueDateStr);
        return;
      }

      if (originState === "conflict_or_error") {
        if (isPublished && targetUrl) {
          await executeKakaoShareWithUrl(targetUrl, issueDateStr);
          return;
        }
        onOpenConflictCompare?.();
        return;
      }

      // W04: 비공개 초안에서는 암묵적 발행 대신 명시적 공개 확인 후 공유
      setPendingPublishConfirm({
        intent: "publish_and_kakao_share",
        isRepublishDirty: false,
      });
    } finally {
      actionLockRef.current = false;
    }
  }, [
    executeKakaoShareWithUrl,
    handleSelectStep,
    headline,
    isPublished,
    issueDateStr,
    onOpenConflictCompare,
    originState,
    publishedUrl,
    setStatusBanner,
    targetSegment,
  ]);

  const executeWebPublishInternal = useCallback(async (opts?: { refreshPublishDate?: boolean }) => {
    const today = todayKst();
    const prevPublishedKst = selectedSavedEdition?.publishedAt
      ? toKstDate(new Date(selectedSavedEdition.publishedAt))
      : null;
    const isPastPub =
      isPublished &&
      (issueDateStr < today || (prevPublishedKst !== null && prevPublishedKst < today));
    const shouldRefreshDate =
      opts?.refreshPublishDate !== undefined
        ? opts.refreshPublishDate
        : !isPublished
          ? true
          : isPastPub
            ? republishAsToday
            : false;
    return handleServerSave({
      saveAsDraft: false,
      refreshPublishDate: shouldRefreshDate,
    });
  }, [handleServerSave, isPublished, issueDateStr, republishAsToday, selectedSavedEdition?.publishedAt]);

  const confirmPendingPublish = useCallback(async (opts?: { refreshPublishDate?: boolean }) => {
    const pending = pendingPublishConfirm;
    if (!pending || sending || actionLockRef.current) return;
    if (!headline.trim()) {
      setPendingPublishConfirm(null);
      handleSelectStep("title", { preserveBanner: true });
      setStatusBanner({
        tone: "error",
        message: "표지 제목을 입력하면 바로 보낼 수 있어요",
      });
      return;
    }
    setPendingPublishConfirm(null);
    actionLockRef.current = true;
    setSending(true);
    setStatusBanner(null);

    try {
      const saved = await executeWebPublishInternal(
        opts?.refreshPublishDate !== undefined ? { refreshPublishDate: opts.refreshPublishDate } : undefined,
      );
      const nextUrl = appendTargetSegmentToUrl(saved.publicUrl, targetSegment);
      if (!saved.ok || !nextUrl) {
        setStatusBanner(
          saved.errorBanner ?? {
            tone: "error",
            message: "뉴스레터 웹 발행에 실패했어요. 잠시 후 다시 시도해 주세요.",
          },
        );
        return;
      }

      if (pending.intent === "publish_only") {
        setRetryCopyUrl(null);
        setStatusBanner({
          tone: "success",
          message: pending.isRepublishDirty
            ? "수정한 내용을 공개본에 반영했어요. 고객에게 보낸 메일은 없습니다."
            : "웹에만 올렸어요. 고객에게 보낸 메일은 없습니다.",
        });
        return;
      }

      if (pending.intent === "publish_and_kakao_share") {
        await executeKakaoShareWithUrl(nextUrl, saved.savedIssueDate || issueDateStr);
        return;
      }

      const textToCopy =
        pending.intent === "publish_and_copy_vip" && pending.vipTextBuilder
          ? pending.vipTextBuilder(nextUrl)
          : pending.intent === "publish_and_copy_greeting"
            ? buildNewsletterKakaoGreeting({
                headline: headline.trim(),
                briefingBody,
                publicUrl: nextUrl,
                brokerName,
                brokerOffice,
                brokerPhone,
                cadence,
              })
            : nextUrl;

      const copied = await copyText(textToCopy);
      if (copied) {
        setRetryCopyUrl(null);
        setStatusBanner({
          tone: "success",
          message:
            pending.intent === "publish_and_copy_link"
              ? "웹에 공개하고 링크를 복사했어요."
              : "웹에 공개하고 인사말과 링크를 복사했어요.",
        });
      } else {
        setRetryCopyUrl(nextUrl);
        setStatusBanner({
          tone: "warning",
          message:
            "웹 공개는 완료되었지만 클립보드 복사에 실패했습니다. '링크 다시 복사'를 눌러 주세요.",
          fallbackUrl: nextUrl,
        });
      }
    } finally {
      actionLockRef.current = false;
      setSending(false);
    }
  }, [
    briefingBody,
    brokerName,
    brokerOffice,
    brokerPhone,
    cadence,
    executeKakaoShareWithUrl,
    executeWebPublishInternal,
    handleSelectStep,
    headline,
    issueDateStr,
    pendingPublishConfirm,
    sending,
    setStatusBanner,
    targetSegment,
  ]);

  const cancelPendingPublish = useCallback(() => {
    setPendingPublishConfirm(null);
  }, []);

  const executeConfirmedSend = useCallback(
    async (opts: {
      scheduleMorning: boolean;
      targetSegmentSnapshot: NewsletterTargetSegment;
      confirmedEligibleCount: number;
      confirmedDraftRevisionKey: string;
      confirmedServerUpdatedAt: string | null;
      confirmedRecipientSetDigest?: string | null;
      confirmedSendMode?: SendDeliveryMode;
    }) => {
      if (sending || actionLockRef.current) return;
      actionLockRef.current = true;
      setSending(true);
      setStatusBanner(null);

      try {
        // W04 + UX-12 + G05: 발송 직전 서버의 유효 수신자 수·세그먼트·집합 다이제스트·채널 가동 상태·원고 판을 다시 조회해 변동 시 즉시 중단·재확인
        const preflight = await fetchLiveSendPreflight({
          editionId,
          targetSegment: opts.targetSegmentSnapshot,
          fallbackSubscriberCount: subscriberCount,
          fallbackSegmentCounts: segmentCounts,
          fallbackSegmentEligibleCounts: segmentEligibleCounts,
          fallbackRuntimeStatus: sendRuntimeStatus,
          fallbackSendDisabled: sendDisabled,
        });
        setSubscribersLoadError?.(preflight.queryError);
        if (preflight.sendRuntimeStatus) {
          setSendDisabled?.(!preflight.sendRuntimeStatus.sendEnabled);
        }
        applyRuntimeStatusIfChanged(preflight.sendRuntimeStatus);

        if (preflight.queryError) {
          setPendingSendConfirm(null);
          setStatusBanner({
            tone: "error",
            message:
              "수신 대상을 확인하지 못해 발송을 중단했습니다. 이메일 및 예약 요청은 실행되지 않았습니다.",
          });
          return;
        }

        setSubscriberCount?.(preflight.subscriberCount);
        if (preflight.segmentCounts) setSegmentCounts?.(preflight.segmentCounts);
        if (preflight.segmentEligibleCounts) {
          setSegmentEligibleCounts?.(preflight.segmentEligibleCounts);
        }

        if (preflight.emailBlocked || preflight.eligibleCount === 0) {
          setPendingSendConfirm(null);
          onForceWebOnlySendMode?.();
          setStatusBanner({
            tone: "warning",
            message:
              "이메일 발송 가능 대상이 없거나 발송 설정이 중지되어 발송을 중단했습니다. 원래 요청과 다른 공개를 대신 실행하지 않았습니다.",
          });
          return;
        }

        const effectiveConfirmSendMode: SendDeliveryMode = opts.scheduleMorning
          ? "schedule_0830"
          : sendMode === "web_only" && opts.confirmedSendMode === "web_only"
            ? "now"
            : sendMode;
        const liveRevisionKey = computeNewsletterDraftRevisionKey({
          editionId,
          headline,
          briefingBody,
          selectedDealIds,
          dealComments,
          unitIssueCount: unitIssues.length,
          unitIssues: unitIssues as unknown as ReadonlyArray<Record<string, unknown>>,
          monthlyCharts,
          activeSections: sections,
          issueDate: issueDateStr,
          dealVersions: buildDealVersionsMap(selectedDealIds, deals),
          targetSegment: opts.targetSegmentSnapshot,
          sendMode: effectiveConfirmSendMode,
          scheduleMorning: opts.scheduleMorning,
        });

        const serverUpdatedAtDrifted =
          opts.confirmedServerUpdatedAt !== null &&
          preflight.latestEditionUpdatedAt !== null &&
          preflight.latestEditionUpdatedAt !== opts.confirmedServerUpdatedAt;
        const localRevisionDrifted =
          liveRevisionKey !== opts.confirmedDraftRevisionKey;

        if (localRevisionDrifted || serverUpdatedAtDrifted) {
          const nextRevKey = computeNewsletterDraftRevisionKey({
            editionId,
            headline,
            briefingBody,
            selectedDealIds,
            dealComments,
            unitIssueCount: unitIssues.length,
            unitIssues: unitIssues as unknown as ReadonlyArray<Record<string, unknown>>,
            monthlyCharts,
            activeSections: sections,
            issueDate: issueDateStr,
            dealVersions: buildDealVersionsMap(selectedDealIds, deals),
            targetSegment: opts.targetSegmentSnapshot,
            sendMode: opts.scheduleMorning ? "schedule_0830" : sendMode,
            scheduleMorning: opts.scheduleMorning,
          });
          setPendingSendConfirm({
            scheduleMorning: opts.scheduleMorning,
            targetSegment: opts.targetSegmentSnapshot,
            audienceLabel: getAudienceSegmentLabel(opts.targetSegmentSnapshot),
            eligibleCount: preflight.eligibleCount,
            requiresPublishFirst: !isPublished || originState === "published_dirty",
            channelLabel: "이메일",
            scheduleLabel: opts.scheduleMorning
              ? "오전 08:30 (KST) 예약 발송"
              : "확인 직후 즉시 발송",
            draftRevisionKey: nextRevKey,
            confirmedServerUpdatedAt:
              preflight.latestEditionUpdatedAt ?? opts.confirmedServerUpdatedAt,
            confirmedRecipientSetDigest: preflight.recipientSetDigest ?? null,
            confirmedSendMode: opts.scheduleMorning ? "schedule_0830" : sendMode,
            revisionDisplayLabel: serverUpdatedAtDrifted
              ? `${currentRevisionDisplayLabel} · 서버 원고 갱신됨`
              : currentRevisionDisplayLabel,
            countChangedNotice:
              "확인 창을 연 뒤 원고 판이 변경되어 발송을 멈췄습니다. 최신 원고 판과 수신 대상을 확인한 뒤 다시 보내주세요.",
          });
          return;
        }

        const recipientSetDrifted =
          Boolean(opts.confirmedRecipientSetDigest) &&
          Boolean(preflight.recipientSetDigest) &&
          preflight.recipientSetDigest !== opts.confirmedRecipientSetDigest;

        if (
          preflight.eligibleCount !== opts.confirmedEligibleCount ||
          recipientSetDrifted
        ) {
          setPendingSendConfirm({
            scheduleMorning: opts.scheduleMorning,
            targetSegment: opts.targetSegmentSnapshot,
            audienceLabel: getAudienceSegmentLabel(opts.targetSegmentSnapshot),
            eligibleCount: preflight.eligibleCount,
            requiresPublishFirst: !isPublished || originState === "published_dirty",
            channelLabel: "이메일",
            scheduleLabel: opts.scheduleMorning
              ? "오전 08:30 (KST) 예약 발송"
              : "확인 직후 즉시 발송",
            draftRevisionKey: opts.confirmedDraftRevisionKey,
            confirmedServerUpdatedAt:
              preflight.latestEditionUpdatedAt ?? opts.confirmedServerUpdatedAt,
            confirmedRecipientSetDigest: preflight.recipientSetDigest ?? null,
            confirmedSendMode: opts.confirmedSendMode ?? sendMode,
            revisionDisplayLabel: currentRevisionDisplayLabel,
            countChangedNotice:
              recipientSetDrifted &&
              preflight.eligibleCount === opts.confirmedEligibleCount
                ? "수신 대상 구성이 변경되어 발송을 멈췄습니다. 변경된 수신 대상을 확인한 뒤 다시 보내주세요."
                : `수신 가능 고객 수가 변경되어 발송을 멈췄습니다 (${opts.confirmedEligibleCount}명 → ${preflight.eligibleCount}명). 변경된 인원을 확인한 뒤 다시 보내주세요.`,
          });
          return;
        }

        setPendingSendConfirm(null);

        // null -> UUID 전환을 견디는 안정적인 시도 토큰 (cadence + slotSlug 기준)
        const reqKey = `${cadence}:${effectiveSlotSlug}:${opts.targetSegmentSnapshot}:${opts.scheduleMorning ? "sched" : "now"}`;
        if (!pendingClientRequestRef.current || pendingClientRequestRef.current.key !== reqKey) {
          const randId =
            typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
              ? crypto.randomUUID()
              : `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
          pendingClientRequestRef.current = { key: reqKey, id: randId };
        }
        const clientRequestId = pendingClientRequestRef.current.id;

        const saved = await executeSendSelectedEdition({
          selectedSavedEdition,
          isPublished,
          issueDateStr,
          republishAsToday,
          targetSegment: opts.targetSegmentSnapshot,
          headline,
          briefingBody,
          marketTemp,
          cadence,
          effectiveSlotSlug,
          brokerSlug,
          yearMonthLabel: autoMeta.yearMonthLabel,
          scheduleMorning: opts.scheduleMorning,
          clientRequestId,
          handleServerSave,
          onOutcome: setDistributeOutcome,
        });
        setStatusBanner(saved.banner);
        if (saved.ok) {
          pendingClientRequestRef.current = null;
          setActiveStep("send");
          syncUrlParams(saved.savedEditionId ?? editionId, cadence, { nextStep: "send" });
        }
      } finally {
        actionLockRef.current = false;
        setSending(false);
      }
    },
    [
      applyRuntimeStatusIfChanged,
      autoMeta.yearMonthLabel,
      briefingBody,
      brokerSlug,
      cadence,
      currentRevisionDisplayLabel,
      dealComments,
      deals,
      editionId,
      effectiveSlotSlug,
      handleServerSave,
      headline,
      isPublished,
      issueDateStr,
      marketTemp,
      monthlyCharts,
      onForceWebOnlySendMode,
      originState,
      republishAsToday,
      sections,
      segmentCounts,
      segmentEligibleCounts,
      selectedDealIds,
      selectedSavedEdition,
      sendDisabled,
      sendMode,
      sendRuntimeStatus,
      sending,
      setActiveStep,
      setSegmentCounts,
      setSegmentEligibleCounts,
      setSendDisabled,
      setStatusBanner,
      setSubscriberCount,
      setSubscribersLoadError,
      subscriberCount,
      syncUrlParams,
      unitIssues,
    ],
  );

  const confirmPendingSend = useCallback(async () => {
    if (!pendingSendConfirm) return;
    await executeConfirmedSend({
      scheduleMorning: pendingSendConfirm.scheduleMorning,
      targetSegmentSnapshot: pendingSendConfirm.targetSegment,
      confirmedEligibleCount: pendingSendConfirm.eligibleCount,
      confirmedDraftRevisionKey: pendingSendConfirm.draftRevisionKey,
      confirmedServerUpdatedAt: pendingSendConfirm.confirmedServerUpdatedAt,
      confirmedRecipientSetDigest: pendingSendConfirm.confirmedRecipientSetDigest,
      confirmedSendMode: pendingSendConfirm.confirmedSendMode,
    });
  }, [executeConfirmedSend, pendingSendConfirm]);

  const cancelPendingSend = useCallback(() => {
    setPendingSendConfirm(null);
  }, []);

  const handleSendSelected = useCallback(
    async (opts?: { scheduleMorning?: boolean; force?: boolean }) => {
      if (sending || actionLockRef.current || preflightLockRef.current) return;
      if (originState === "conflict_or_error") {
        onOpenConflictCompare?.();
        return;
      }
      if (subscribersLoading) {
        setStatusBanner({
          tone: "info",
          message: "대상 확인 중입니다. 수신 가능 인원 확인이 끝난 뒤 다시 시도해 주세요.",
        });
        return;
      }
      const briefingOn = isSectionEnabled("field_note");
      const dealsOn = isSectionEnabled("featured_deals");
      const newsOn = isSectionEnabled("news_curation");

      const hint = getNextPublishHint({
        headline,
        briefingBody,
        dealCount: selectedDealIds.length,
        newsCount: newsOn ? unitIssues.length : 0,
        briefingEnabled: briefingOn,
        dealsEnabled: dealsOn,
        newsEnabled: newsOn,
      });

      if (hint) {
        handleSelectStep(hint.targetStep, { preserveBanner: true });
        setStatusBanner({ tone: "error", message: hint.message });
        return;
      }

      preflightLockRef.current = true;
      try {
        const preflight = await fetchLiveSendPreflight({
          editionId,
          targetSegment,
          fallbackSubscriberCount: subscriberCount,
          fallbackSegmentCounts: segmentCounts,
          fallbackSegmentEligibleCounts: segmentEligibleCounts,
          fallbackRuntimeStatus: sendRuntimeStatus,
          fallbackSendDisabled: sendDisabled,
        });
        setSubscribersLoadError?.(preflight.queryError);
        if (preflight.sendRuntimeStatus) {
          setSendDisabled?.(!preflight.sendRuntimeStatus.sendEnabled);
        }
        applyRuntimeStatusIfChanged(preflight.sendRuntimeStatus);

        if (preflight.queryError) {
          setStatusBanner({
            tone: "error",
            message:
              "수신 대상을 확인하지 못했어요. 다시 불러오기로 수신 가능 대상을 먼저 확인해 주세요.",
          });
          return;
        }

        setSubscriberCount?.(preflight.subscriberCount);
        if (preflight.segmentCounts) setSegmentCounts?.(preflight.segmentCounts);
        if (preflight.segmentEligibleCounts) {
          setSegmentEligibleCounts?.(preflight.segmentEligibleCounts);
        }

        if ((preflight.emailBlocked || preflight.eligibleCount === 0) && !opts?.force) {
          onForceWebOnlySendMode?.();
          setStatusBanner({
            tone: "warning",
            message:
              "이메일 발송 가능 대상이 없거나 발송 설정이 비활성화되어 있습니다. '웹에 공개하기'로 공개 링크를 만들 수 있습니다.",
          });
          return;
        }

        const isSchedule = Boolean(opts?.scheduleMorning);
        const confirmServerUpdatedAt =
          preflight.latestEditionUpdatedAt ?? selectedSavedEdition?.updatedAt ?? null;
        const effectiveSendMode: SendDeliveryMode = isSchedule
          ? "schedule_0830"
          : sendMode === "web_only"
            ? "now"
            : sendMode;
        const snapshotRevisionKey = computeNewsletterDraftRevisionKey({
          editionId,
          headline,
          briefingBody,
          selectedDealIds,
          dealComments,
          unitIssueCount: unitIssues.length,
          unitIssues: unitIssues as unknown as ReadonlyArray<Record<string, unknown>>,
          monthlyCharts,
          activeSections: sections,
          issueDate: issueDateStr,
          dealVersions: buildDealVersionsMap(selectedDealIds, deals),
          targetSegment,
          sendMode: effectiveSendMode,
          scheduleMorning: isSchedule,
        });

        // W04 + UX-12 + G05: 매체·대상·인원·판·예약 시각을 표시하는 확인 창 오픈
        setPendingSendConfirm({
          scheduleMorning: isSchedule,
          targetSegment,
          audienceLabel: getAudienceSegmentLabel(targetSegment),
          eligibleCount: preflight.eligibleCount,
          requiresPublishFirst: !isPublished || originState === "published_dirty",
          channelLabel: "이메일",
          scheduleLabel: isSchedule
            ? "오전 08:30 (KST) 예약 발송"
            : "확인 직후 즉시 발송",
          draftRevisionKey: snapshotRevisionKey,
          confirmedServerUpdatedAt: confirmServerUpdatedAt,
          confirmedRecipientSetDigest: preflight.recipientSetDigest ?? null,
          confirmedSendMode: sendMode,
          revisionDisplayLabel: currentRevisionDisplayLabel,
          countChangedNotice: null,
        });
      } finally {
        preflightLockRef.current = false;
      }
    },
    [
      applyRuntimeStatusIfChanged,
      briefingBody,
      currentRevisionDisplayLabel,
      dealComments,
      deals,
      editionId,
      handleSelectStep,
      headline,
      isPublished,
      isSectionEnabled,
      issueDateStr,
      monthlyCharts,
      onForceWebOnlySendMode,
      onOpenConflictCompare,
      originState,
      sections,
      segmentCounts,
      segmentEligibleCounts,
      selectedDealIds,
      selectedSavedEdition?.updatedAt,
      sendDisabled,
      sendMode,
      sendRuntimeStatus,
      sending,
      setSegmentCounts,
      setSegmentEligibleCounts,
      setSendDisabled,
      setStatusBanner,
      setSubscriberCount,
      setSubscribersLoadError,
      subscriberCount,
      subscribersLoading,
      targetSegment,
      unitIssues,
    ],
  );

  const handlePublishWebOnly = useCallback(
    async (opts?: { confirmed?: boolean }) => {
      if (sending || actionLockRef.current) return;
      if (originState === "conflict_or_error") {
        onOpenConflictCompare?.();
        return;
      }
      const briefingOn = isSectionEnabled("field_note");
      const dealsOn = isSectionEnabled("featured_deals");
      const newsOn = isSectionEnabled("news_curation");

      const hint = getNextPublishHint({
        headline,
        briefingBody,
        dealCount: selectedDealIds.length,
        newsCount: newsOn ? unitIssues.length : 0,
        briefingEnabled: briefingOn,
        dealsEnabled: dealsOn,
        newsEnabled: newsOn,
      });

      if (hint) {
        handleSelectStep(hint.targetStep, { preserveBanner: true });
        setStatusBanner({ tone: "error", message: hint.message });
        return;
      }

      // W04: 명시적 확인이 없는 경우 확인 다이얼로그를 먼저 열어 확인 전 발행 0건 보장
      if (!opts?.confirmed) {
        setPendingPublishConfirm({
          intent: "publish_only",
          isRepublishDirty: originState === "published_dirty",
        });
        return;
      }

      actionLockRef.current = true;
      setSending(true);
      setStatusBanner(null);

      try {
        const saved = await executeWebPublishInternal();
        const nextUrl = appendTargetSegmentToUrl(saved.publicUrl, targetSegment);
        if (!saved.ok || !nextUrl) {
          setStatusBanner(
            saved.errorBanner ?? {
              tone: "error",
              message: "뉴스레터 웹 발행에 실패했어요. 잠시 후 다시 시도해 주세요.",
            },
          );
          return;
        }
        setRetryCopyUrl(null);
        setStatusBanner({
          tone: "success",
          message: "웹에만 올렸어요. 고객에게 보낸 메일은 없습니다.",
        });
      } finally {
        actionLockRef.current = false;
        setSending(false);
      }
    },
    [
      briefingBody,
      executeWebPublishInternal,
      handleSelectStep,
      headline,
      isSectionEnabled,
      onOpenConflictCompare,
      originState,
      selectedDealIds.length,
      sending,
      setStatusBanner,
      targetSegment,
      unitIssues.length,
    ],
  );

  const logOfflineReply = useCallback(
    async (input: { clientName: string; channel: "phone" | "kakao"; note: string; clientRequestId?: string }) => {
      const cleanName = input.clientName.trim() || "구독 고객";
      const clientKey = cleanName.toLowerCase().replace(/\s+/g, " ");
      const reqId =
        input.clientRequestId ||
        (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `off-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      const optimistic: OfflineReplyEntry = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        editionId: editionId ?? null,
        clientKey,
        clientName: cleanName,
        channel: input.channel,
        note: input.note.trim(),
        loggedAt: new Date().toISOString(),
        clientRequestId: reqId,
      };
      setOfflineReplies((prev) => {
        if (prev.some((p) => p.clientRequestId === reqId)) return prev;
        return [optimistic, ...prev];
      });
      if (typeof fetch === "undefined") return optimistic;
      try {
        const res = await fetch("/api/broker/magazine/analytics", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            editionId: editionId ?? null,
            clientName: cleanName,
            channel: input.channel,
            note: input.note.trim(),
            clientRequestId: reqId,
          }),
        });
        if (res.ok) {
          const json = (await res.json().catch(() => null)) as {
            entry?: OfflineReplyEntry;
          } | null;
          if (json?.entry?.id) {
            const persisted: OfflineReplyEntry = {
              ...json.entry,
              clientRequestId: json.entry.clientRequestId ?? reqId,
            };
            setOfflineReplies((prev) => {
              const withoutDupes = prev.filter(
                (item) =>
                  item.id !== optimistic.id &&
                  item.id !== persisted.id &&
                  (!reqId || item.clientRequestId !== reqId),
              );
              return [persisted, ...withoutDupes];
            });
            return persisted;
          }
        }
      } catch {
        // local optimistic entry already kept + persisted via NewsletterHistoryStepPanel localStorage
      }
      return optimistic;
    },
    [editionId],
  );

  return {
    sending,
    originState,
    pendingPublishConfirm,
    confirmPendingPublish,
    cancelPendingPublish,
    pendingSendConfirm,
    confirmPendingSend,
    cancelPendingSend,
    retryCopyUrl,
    handleRetryCopyUrl,
    requestVipPublishConfirm,
    handleCopyGreetingOnly,
    historyReceipts,
    historyDistributions,
    deliveredRecipientIds,
    meaningfulReplierIds,
    meaningfulUniqueReplierCount,
    meaningfulReplyEventCount,
    receiptsStatus,
    offlineReplies,
    logOfflineReply,
    historyScope,
    setHistoryScope,
    historyLoading,
    historyError,
    cancellingSchedule,
    sendRuntimeStatus,
    sendDecision,
    emailBlocked,
    distributeOutcome,
    fetchHistoryAnalytics,
    handleCancelSchedule,
    handleServerSave,
    handleDraftSaveClick,
    handleCopyLink,
    handleCopyKakaoGreeting,
    handleKakaoShare,
    handlePublishWebOnly,
    handleSendSelected,
  };
}
