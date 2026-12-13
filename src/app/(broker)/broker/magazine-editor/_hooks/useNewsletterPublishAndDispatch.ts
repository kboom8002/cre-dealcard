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
  executeSendSelectedEdition,
  patchEditionRegionFocusRequest,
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
  subscriberCount?: number;
  selectedAudienceCount?: number;
  eligibleAudienceCount?: number;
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
    subscriberCount = 0,
    selectedAudienceCount,
    eligibleAudienceCount,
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
  const editionIdRef = useRef<string | null>(editionId);
  editionIdRef.current = editionId;
  const pendingClientRequestRef = useRef<{ key: string; id: string } | null>(null);

  const [historyReceipts, setHistoryReceipts] = useState<DeliveryReceiptRowItem[]>([]);
  const [historyDistributions, setHistoryDistributions] = useState<DistributionSummaryRowItem[]>([]);
  const [deliveredRecipientIds, setDeliveredRecipientIds] = useState<string[]>([]);
  const [meaningfulReplierIds, setMeaningfulReplierIds] = useState<string[]>([]);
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

  const resolvedAudienceCount = selectedAudienceCount ?? subscriberCount;
  const resolvedEligibleCount = eligibleAudienceCount ?? resolvedAudienceCount;
  const emailBlocked =
    subscriberCount === 0 ||
    resolvedAudienceCount === 0 ||
    resolvedEligibleCount === 0 ||
    Boolean(
      sendRuntimeStatus &&
        (!sendRuntimeStatus.sendEnabled || !sendRuntimeStatus.hasResendKey),
    );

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
          offlineReplies?: unknown;
          sendRuntimeStatus?: {
            sendEnabled?: unknown;
            dryRun?: unknown;
            hasResendKey?: unknown;
          } | null;
        } | null;
        applyRuntimeStatusIfChanged(json?.sendRuntimeStatus);
        if (!opts?.silent) {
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
          setMeaningfulReplierIds(
            Array.isArray(json?.meaningfulReplierIds)
              ? (json.meaningfulReplierIds.filter((id): id is string => typeof id === "string"))
              : [],
          );
          setOfflineReplies(
            Array.isArray(json?.offlineReplies)
              ? (json.offlineReplies as OfflineReplyEntry[])
              : [],
          );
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

  const handleCancelSchedule = useCallback(async () => {
    if (cancellingSchedule) return;
    setCancellingSchedule(true);
    try {
      const res = await fetch("/api/broker/magazine/distribute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel_schedule" }),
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
  }, [cancellingSchedule, fetchHistoryAnalytics, setStatusBanner]);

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
        setSaveState("error");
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

  const handleCopyLink = useCallback(async () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      const existingUrl = appendTargetSegmentToUrl(publishedUrl, targetSegment);
      const needsServerSave =
        !existingUrl ||
        !isPublished ||
        saveState === "dirty" ||
        saveState === "error" ||
        saveState === "conflict";

      if (needsServerSave && !headline.trim()) {
        handleSelectStep("title", { preserveBanner: true });
        setStatusBanner({
          tone: "error",
          message: "표지 제목을 입력하면 바로 보낼 수 있어요",
        });
        return;
      }

      if (!needsServerSave && existingUrl) {
        const copied = await copyText(existingUrl);
        if (copied) {
          setStatusBanner({ tone: "success", message: "링크를 복사했어요" });
        } else {
          setStatusBanner({
            tone: "error",
            message: COPY_FAILED_MESSAGE,
            fallbackUrl: existingUrl,
          });
        }
        return;
      }

      let saveErrorBanner: StatusBannerState | null = null;
      const { ok, text: resolvedCopiedUrl } = await copyTextFromPromise(async () => {
        const saved = await handleServerSave({ saveAsDraft: false });
        if (!saved.ok || !saved.publicUrl) {
          saveErrorBanner = saved.errorBanner ?? {
            tone: "error",
            message: "아직 뉴스레터 주소를 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
          };
          return null;
        }
        return appendTargetSegmentToUrl(saved.publicUrl, targetSegment);
      });

      if (saveErrorBanner) {
        setStatusBanner(saveErrorBanner);
        return;
      }

      if (ok) {
        setStatusBanner({ tone: "success", message: "링크를 복사했어요" });
      } else {
        setStatusBanner({
          tone: "error",
          message: COPY_FAILED_MESSAGE,
          fallbackUrl: resolvedCopiedUrl ?? undefined,
        });
      }
    } finally {
      actionLockRef.current = false;
    }
  }, [
    handleSelectStep,
    handleServerSave,
    headline,
    isPublished,
    publishedUrl,
    saveState,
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
      const needsServerSave =
        !existingUrl ||
        !isPublished ||
        saveState === "dirty" ||
        saveState === "error" ||
        saveState === "conflict";

      if (!needsServerSave && existingUrl) {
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
          setStatusBanner({ tone: "success", message: "카카오톡 인사말을 복사했어요" });
        } else {
          setStatusBanner({
            tone: "error",
            message: COPY_FAILED_MESSAGE,
            fallbackUrl: existingUrl,
          });
        }
        return;
      }

      let saveErrorBanner: StatusBannerState | null = null;
      let resolvedTargetUrl: string | undefined;
      const { ok } = await copyTextFromPromise(async () => {
        const saved = await handleServerSave({ saveAsDraft: false });
        if (!saved.ok || !saved.publicUrl) {
          saveErrorBanner = saved.errorBanner ?? {
            tone: "error",
            message: "아직 뉴스레터 주소를 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
          };
          return null;
        }
        const nextUrl = appendTargetSegmentToUrl(saved.publicUrl, targetSegment);
        if (!nextUrl) return null;
        resolvedTargetUrl = nextUrl;
        return buildNewsletterKakaoGreeting({
          headline: headline.trim(),
          briefingBody,
          publicUrl: nextUrl,
          brokerName,
          brokerOffice,
          brokerPhone,
          cadence,
        });
      });

      if (saveErrorBanner) {
        setStatusBanner(saveErrorBanner);
        return;
      }

      if (ok) {
        setStatusBanner({ tone: "success", message: "카카오톡 인사말을 복사했어요" });
      } else {
        setStatusBanner({
          tone: "error",
          message: COPY_FAILED_MESSAGE,
          fallbackUrl: resolvedTargetUrl,
        });
      }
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
    handleServerSave,
    headline,
    isPublished,
    publishedUrl,
    saveState,
    setStatusBanner,
    targetSegment,
  ]);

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

      let targetUrl = appendTargetSegmentToUrl(publishedUrl, targetSegment);
      let shareIssueDate = issueDateStr;
      const needsServerSave =
        !targetUrl || !isPublished || saveState === "dirty" || saveState === "error" || saveState === "conflict";
      if (needsServerSave) {
        const saved = await handleServerSave({ saveAsDraft: false });
        if (!saved.ok || !saved.publicUrl) {
          setStatusBanner(
            saved.errorBanner ?? {
              tone: "error",
              message: "뉴스레터 저장에 실패해 공유 창을 열지 못했어요. 잠시 후 다시 눌러 주세요.",
            },
          );
          return;
        }
        targetUrl = appendTargetSegmentToUrl(saved.publicUrl, targetSegment);
        shareIssueDate = saved.savedIssueDate || issueDateStr;
      }

      const briefingSnippet = briefingBody
        .split("\n")
        .map((line) => line.replace(/^\s*[•·▪▸\-*]\s*/, "").trim())
        .filter(Boolean)
        .join(" ")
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
        imageUrl: buildOgImageUrl({ baseUrl: pubBase, slug: ogSlug, date: shareIssueDate }),
        url: targetUrl!,
        buttonTitle: "뉴스레터 열기",
      });

      if (shareOutcome === "kakao") {
        setStatusBanner({ tone: "success", message: "카카오톡 공유 창을 열었어요" });
      } else if (shareOutcome === "copied") {
        setStatusBanner({ tone: "success", message: "링크를 복사했어요" });
      } else {
        setStatusBanner({
          tone: "error",
          message: COPY_FAILED_MESSAGE,
          fallbackUrl: targetUrl ?? undefined,
        });
      }
    } finally {
      actionLockRef.current = false;
    }
  }, [
    autoMeta.yearMonthLabel,
    briefingBody,
    brokerSlug,
    handleSelectStep,
    handleServerSave,
    headline,
    isPublished,
    issueDateStr,
    publishedUrl,
    saveState,
    setStatusBanner,
    targetSegment,
  ]);

  const handleSendSelected = useCallback(
    async (opts?: { scheduleMorning?: boolean; force?: boolean }) => {
      if (sending || actionLockRef.current) return;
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

      if (emailBlocked && !opts?.force) {
        setStatusBanner({
          tone: "warning",
          message:
            "이메일 발송 가능 대상이 없거나 발송 설정이 비활성화되어 있습니다. 아래 '웹에 공개해 링크 받기'를 이용해 주세요.",
        });
        return;
      }

      actionLockRef.current = true;
      setSending(true);
      setStatusBanner(null);

      const reqKey = `${editionIdRef.current ?? effectiveSlotSlug}:${targetSegment}:${opts?.scheduleMorning ? "sched" : "now"}`;
      if (!pendingClientRequestRef.current || pendingClientRequestRef.current.key !== reqKey) {
        const randId =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        pendingClientRequestRef.current = { key: reqKey, id: randId };
      }
      const clientRequestId = pendingClientRequestRef.current.id;

      try {
        const saved = await executeSendSelectedEdition({
          selectedSavedEdition,
          isPublished,
          issueDateStr,
          republishAsToday,
          targetSegment,
          headline,
          briefingBody,
          marketTemp,
          cadence,
          effectiveSlotSlug,
          brokerSlug,
          yearMonthLabel: autoMeta.yearMonthLabel,
          scheduleMorning: opts?.scheduleMorning,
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
      autoMeta.yearMonthLabel,
      briefingBody,
      brokerSlug,
      cadence,
      effectiveSlotSlug,
      emailBlocked,
      handleSelectStep,
      handleServerSave,
      headline,
      isPublished,
      isSectionEnabled,
      issueDateStr,
      marketTemp,
      republishAsToday,
      selectedDealIds.length,
      selectedSavedEdition,
      sending,
      setActiveStep,
      setStatusBanner,
      syncUrlParams,
      targetSegment,
      unitIssues.length,
    ],
  );

  const handlePublishWebOnly = useCallback(
    async (opts?: { scheduleMorning?: boolean }) => {
      if (opts?.scheduleMorning) {
        await handleSendSelected({ scheduleMorning: true });
        return;
      }
      if (sending || actionLockRef.current) return;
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

      actionLockRef.current = true;
      setSending(true);
      setStatusBanner(null);

      try {
        const today = todayKst();
        const prevPublishedKst = selectedSavedEdition?.publishedAt
          ? toKstDate(new Date(selectedSavedEdition.publishedAt))
          : null;
        const isPastPub =
          isPublished &&
          (issueDateStr < today || (prevPublishedKst !== null && prevPublishedKst < today));
        const shouldRefreshDate = !isPublished ? true : isPastPub ? republishAsToday : false;
        const saved = await handleServerSave({
          saveAsDraft: false,
          refreshPublishDate: shouldRefreshDate,
        });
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
        setStatusBanner({
          tone: "success",
          message: "웹 링크 발행을 완료했어요. 아래 복사 버튼으로 카카오톡·문자에 바로 전달하세요.",
        });
      } finally {
        actionLockRef.current = false;
        setSending(false);
      }
    },
    [
      briefingBody,
      handleSelectStep,
      handleSendSelected,
      handleServerSave,
      headline,
      isPublished,
      isSectionEnabled,
      issueDateStr,
      republishAsToday,
      selectedDealIds.length,
      selectedSavedEdition,
      sending,
      setStatusBanner,
      targetSegment,
      unitIssues.length,
    ],
  );

  const logOfflineReply = useCallback(
    async (input: { clientName: string; channel: "phone" | "kakao"; note: string }) => {
      const cleanName = input.clientName.trim() || "구독 고객";
      const clientKey = cleanName.toLowerCase().replace(/\s+/g, " ");
      const optimistic: OfflineReplyEntry = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        editionId: editionId ?? null,
        clientKey,
        clientName: cleanName,
        channel: input.channel,
        note: input.note.trim(),
        loggedAt: new Date().toISOString(),
      };
      setOfflineReplies((prev) => [optimistic, ...prev]);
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
          }),
        });
        if (res.ok) {
          const json = (await res.json().catch(() => null)) as {
            entry?: OfflineReplyEntry;
          } | null;
          if (json?.entry?.id) {
            const persisted = json.entry;
            setOfflineReplies((prev) =>
              prev.map((item) => (item.id === optimistic.id ? persisted : item)),
            );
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
    historyReceipts,
    historyDistributions,
    deliveredRecipientIds,
    meaningfulReplierIds,
    offlineReplies,
    logOfflineReply,
    historyScope,
    setHistoryScope,
    historyLoading,
    historyError,
    cancellingSchedule,
    sendRuntimeStatus,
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
