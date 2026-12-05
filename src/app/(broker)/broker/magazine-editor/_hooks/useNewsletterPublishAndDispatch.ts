"use client";

import { useCallback, useEffect, useState } from "react";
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
  const [historyReceipts, setHistoryReceipts] = useState<DeliveryReceiptRowItem[]>([]);
  const [historyDistributions, setHistoryDistributions] = useState<DistributionSummaryRowItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [cancellingSchedule, setCancellingSchedule] = useState<boolean>(false);
  const [sendRuntimeStatus, setSendRuntimeStatus] = useState<{
    sendEnabled: boolean;
    dryRun: boolean;
    hasResendKey: boolean;
  } | null>(null);
  const [distributeOutcome, setDistributeOutcome] = useState<DistributeOutcomeCardData | null>(null);

  const fetchHistoryAnalytics = useCallback(async (opts?: { silent?: boolean }) => {
    if (typeof fetch === "undefined") return;
    if (!opts?.silent) {
      setHistoryLoading(true);
      setHistoryError(null);
    }
    try {
      const res = await fetch("/api/broker/magazine/analytics?tier=warm", {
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
        sendRuntimeStatus?: {
          sendEnabled?: unknown;
          dryRun?: unknown;
          hasResendKey?: unknown;
        } | null;
      } | null;
      if (
        json?.sendRuntimeStatus &&
        typeof json.sendRuntimeStatus === "object" &&
        typeof json.sendRuntimeStatus.sendEnabled === "boolean" &&
        typeof json.sendRuntimeStatus.dryRun === "boolean" &&
        typeof json.sendRuntimeStatus.hasResendKey === "boolean"
      ) {
        setSendRuntimeStatus({
          sendEnabled: json.sendRuntimeStatus.sendEnabled,
          dryRun: json.sendRuntimeStatus.dryRun,
          hasResendKey: json.sendRuntimeStatus.hasResendKey,
        });
      }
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
    } catch {
      if (!opts?.silent) {
        setHistoryError("네트워크 연결을 확인한 뒤 다시 시도해 주세요.");
      }
    } finally {
      if (!opts?.silent) {
        setHistoryLoading(false);
      }
    }
  }, []);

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
    if (activeStep === "send" && sendRuntimeStatus === null) {
      void fetchHistoryAnalytics({ silent: true });
    }
  }, [activeStep, fetchHistoryAnalytics, sendRuntimeStatus]);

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

      if (savingLockRef.current) {
        return {
          ok: false,
          publicUrl: publishedUrl,
          savedEditionId: editionId,
          savedIssueDate: fallbackIsoDate,
        };
      }
      savingLockRef.current = true;
      const shouldSaveAsDraft = Boolean(opts?.saveAsDraft) && !isPublished;
      setSaveState("saving");

      const issueSlug = effectiveSlotSlug;
      const hasPublishedCollision =
        !editionId &&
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
            editionId,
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
            editionId,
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

        if (!shouldSaveAsDraft && res.status === 404 && editionId) {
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
          const patchRes = await fetch(`/api/magazine/editions/${encodeURIComponent(editionId)}/publish`, {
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
              editionId,
              targetSegment,
            });
            serverRegionFocusByIdRef.current.set(editionId, trimmedRegionFocus);
            setPublishedUrl(fallbackUrl);
            setIsPublished(true);
            setLocalStorageMode("none");
            setSaveState("saved");
            setLastSavedAt(new Date());
            return {
              ok: true,
              publicUrl: fallbackUrl,
              savedEditionId: editionId,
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
    async (opts?: { scheduleMorning?: boolean }) => {
      if (sending) return;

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

      setSending(true);
      setStatusBanner(null);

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
          handleServerSave,
          onOutcome: setDistributeOutcome,
        });
        setStatusBanner(saved.banner);
        if (saved.ok) {
          setActiveStep("send");
          syncUrlParams(saved.savedEditionId ?? editionId, cadence, { nextStep: "send" });
        }
      } finally {
        setSending(false);
      }
    },
    [
      autoMeta.yearMonthLabel,
      briefingBody,
      brokerSlug,
      cadence,
      editionId,
      effectiveSlotSlug,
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
      if (sending) return;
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

  return {
    sending,
    historyReceipts,
    historyDistributions,
    historyLoading,
    historyError,
    cancellingSchedule,
    sendRuntimeStatus,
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
