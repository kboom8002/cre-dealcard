"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useEditionAutosave } from "@/components/magazine-editor/useEditionAutosave";
import type { EditionPatchPayload } from "@/lib/magazine/edition-save";
import type { NewsletterTargetSegment } from "@/components/broker/studio/SendListSummaryBar";
import type { MonthlyRegionKey } from "@/domain/magazine/monthly-stats-charts";
import type { MonthlyChartPairId } from "@/domain/magazine/monthly-stats-hydration";
import type {
  NewsletterToneStance,
  SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import type {
  AxiosUnitIssue,
  MarketTemperature,
  MonthlyRegionalChart,
} from "@/domain/magazine/types";
import type { NewsletterCadence } from "@/lib/magazine/newsletter-cadence";
import type { HonestSaveState } from "@/lib/ux/lexicon";
import {
  isUuidLike,
  type StatusBannerState,
} from "../_components/magazine-workspace-types";

const NEW_DRAFT_BOOTSTRAP_DEBOUNCE_MS = 1_500;

export interface UseNewsletterServerDraftSyncOptions {
  hydrated: boolean;
  hasUserEdited: boolean;
  userEditGeneration?: number;
  editionId: string | null;
  brokerId: string;
  isPublished: boolean;
  cadence: NewsletterCadence;
  effectiveSlotSlug: string;
  issueDateStr: string;
  headline: string;
  summary: string;
  briefingTitle: string;
  briefingBody: string;
  regionFocus?: string;
  marketTemp: MarketTemperature | null;
  toneStance?: NewsletterToneStance;
  showMarketTempBadge?: boolean;
  coverImageUrl?: string | null;
  monthlyRegion: MonthlyRegionKey;
  monthlyPairId: MonthlyChartPairId;
  monthlyCharts: MonthlyRegionalChart[];
  selectedDealIds: string[];
  dealComments: Record<string, string>;
  unitIssues: AxiosUnitIssue[];
  preferredRegions: string[];
  preferredChannels: SpecificNewsChannelId[];
  sections: { id: string; enabled: boolean }[];
  targetSegment: NewsletterTargetSegment;
  /** v11.5 스튜디오 3-칩 & 표지/L3 메타데이터 보존 (옵셔널) */
  deskPrompt?: import("@/domain/magazine/v11/types").DeskPrompt | null;
  brokerDeskComment?: string;
  myMoneyImpact?: import("@/domain/magazine/v11/my-money-calculator").MyMoneyImpact | null;
  marketDataStrip?: Record<string, unknown> | null;
  outlinkHeadlines?: import("@/domain/magazine/v11/types").OutlinkHeadlineV115[];
  initialUpdatedAt: string | null;
  onDraftBootstrapped: (result: {
    editionId: string;
    editionLabel: string;
    updatedAt: string | null;
  }) => void;
  onServerSynced: (updatedAt: Date | string) => void;
  onSavingStatus?: (status: HonestSaveState) => void;
  onStatusBanner?: (banner: StatusBannerState | null) => void;
}

export function useNewsletterServerDraftSync(
  opts: UseNewsletterServerDraftSyncOptions,
) {
  const {
    hydrated,
    hasUserEdited,
    userEditGeneration,
    editionId,
    brokerId,
    isPublished,
    cadence,
    effectiveSlotSlug,
    issueDateStr,
    headline,
    summary,
    briefingTitle,
    briefingBody,
    regionFocus = "",
    marketTemp,
    toneStance = "neutral",
    showMarketTempBadge = false,
    coverImageUrl,
    monthlyRegion,
    monthlyPairId,
    monthlyCharts,
    selectedDealIds,
    dealComments,
    unitIssues,
    preferredRegions,
    preferredChannels,
    sections,
    targetSegment,
    deskPrompt,
    brokerDeskComment,
    myMoneyImpact,
    marketDataStrip,
    outlinkHeadlines,
    initialUpdatedAt,
    onDraftBootstrapped,
    onServerSynced,
    onSavingStatus,
    onStatusBanner,
  } = opts;

  const buildPatchPayload = useCallback((): EditionPatchPayload => {
    const validUnitIssues = unitIssues.filter(
      (u) =>
        Boolean(u) &&
        typeof u.id === "string" &&
        u.id.trim().length > 0 &&
        typeof u.title === "string" &&
        u.title.trim().length > 0 &&
        typeof u.brief === "string" &&
        u.brief.trim().length > 0,
    );

    const marketDataEnabled =
      sections.find((s) => s.id === "market_data")?.enabled !== false;
    const validMonthlyCharts =
      cadence === "monthly" && marketDataEnabled
        ? monthlyCharts
            .filter(
              (c) =>
                c.isPlaceholder !== true &&
                Array.isArray(c.series) &&
                c.series.length > 0,
            )
            .slice(0, 2)
            .map((c) => ({
              ...c,
              highlightMetric: {
                label: c.highlightMetric?.label ?? "핵심 지표",
                value: c.highlightMetric?.value ?? "",
                deltaText: c.highlightMetric?.deltaText ?? "",
                tone: c.highlightMetric?.tone ?? ("neutral" as const),
              },
            }))
        : [];

    const content: Record<string, unknown> = {
      headline: headline.trim(),
      summary: summary.trim(),
      briefing: briefingBody.trim(),
      ai_briefing: briefingBody.trim(),
      briefing_title: briefingTitle.trim(),
      briefing_body_md: briefingBody.trim(),
      regionFocus: regionFocus.trim(),
      market_temp: marketTemp,
      tone_stance: toneStance,
      show_market_temp_badge: showMarketTempBadge,
      featured_deal_ids: [...selectedDealIds],
      deal_comments: { ...dealComments },
      monthlyRegion,
      monthlyPairId,
      preferredRegions: [...preferredRegions],
      preferredChannels: [...preferredChannels],
      sections: [...sections],
      target_segment: targetSegment,
      issueDate: issueDateStr,
    };

    if (validUnitIssues.length > 0) {
      content.unitIssues = validUnitIssues;
    }
    if (validMonthlyCharts.length > 0) {
      content.monthlyCharts = validMonthlyCharts;
    }
    if (deskPrompt) {
      content.deskPrompt = deskPrompt;
    }
    if (typeof brokerDeskComment === "string" && brokerDeskComment.trim().length > 0) {
      content.brokerDeskComment = brokerDeskComment.trim();
    }
    if (myMoneyImpact) {
      content.myMoneyImpact = myMoneyImpact;
    }
    if (marketDataStrip && typeof marketDataStrip === "object") {
      content.marketDataStrip = marketDataStrip;
    }
    if (Array.isArray(outlinkHeadlines) && outlinkHeadlines.length > 0) {
      content.outlinkHeadlines = outlinkHeadlines;
    }

    return {
      title: headline.trim(),
      market_temp: marketTemp,
      cover_keywords: [],
      ...(coverImageUrl !== undefined ? { cover_image_url: coverImageUrl } : {}),
      field_note: {
        question: "",
        buyerReaction: "",
        sellerReaction: "",
        marketJudgment: "",
        comment: briefingBody.trim(),
      },
      theme_title: briefingTitle.trim(),
      theme_body_md: briefingBody.trim(),
      featured_deal_ids: [...selectedDealIds],
      theme_color: "#6366f1",
      target_segments: [targetSegment],
      content,
    };
  }, [
    cadence,
    issueDateStr,
    headline,
    summary,
    briefingTitle,
    briefingBody,
    regionFocus,
    marketTemp,
    toneStance,
    showMarketTempBadge,
    coverImageUrl,
    monthlyRegion,
    monthlyPairId,
    monthlyCharts,
    selectedDealIds,
    dealComments,
    unitIssues,
    preferredRegions,
    preferredChannels,
    sections,
    targetSegment,
    deskPrompt,
    brokerDeskComment,
    myMoneyImpact,
    marketDataStrip,
    outlinkHeadlines,
  ]);

  const signature = useMemo(
    () =>
      JSON.stringify([
        cadence,
        issueDateStr,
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
        selectedDealIds,
        dealComments,
        unitIssues,
        sections,
        targetSegment,
        brokerDeskComment ?? "",
        marketDataStrip ?? null,
        outlinkHeadlines ?? [],
      ]),
    [
      cadence,
      issueDateStr,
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
      selectedDealIds,
      dealComments,
      unitIssues,
      sections,
      targetSegment,
      brokerDeskComment,
    ],
  );

  const activeUuidEditionId = isUuidLike(editionId) ? editionId : null;

  // 1) Active UUID draft edition -> wire shared useEditionAutosave (PATCH /api/magazine/editions)
  const autosave = useEditionAutosave({
    editionId: activeUuidEditionId,
    ready: hydrated,
    enabled: !isPublished && Boolean(activeUuidEditionId),
    signature,
    getPayload: buildPatchPayload,
    initialUpdatedAt,
    userEditGeneration,
  });

  const prevAutosaveStatusRef = useRef(autosave.status);
  useEffect(() => {
    const prev = prevAutosaveStatusRef.current;
    prevAutosaveStatusRef.current = autosave.status;
    if (prev === autosave.status) return;

    if (autosave.status === "dirty") {
      onSavingStatus?.("dirty");
      return;
    }
    if (autosave.status === "saving") {
      onSavingStatus?.("saving");
      return;
    }
    if (autosave.status === "saved") {
      onServerSynced?.(autosave.lastServerUpdatedAt ?? autosave.lastSavedAt ?? new Date());
      return;
    }
    if (autosave.status === "conflict") {
      onSavingStatus?.("conflict");
      onStatusBanner?.({
        tone: "warning",
        message:
          "다른 탭이나 기기에서 이 호가 수정되었습니다. '서버 원고와 내 원고 비교'를 눌러 확인한 뒤 저장해 주세요.",
      });
      return;
    }
    if (autosave.status === "locked") {
      onSavingStatus?.("error");
      onStatusBanner?.({
        tone: "warning",
        message:
          "이미 공개된 호수(PUBLISHED_LOCKED)는 초안 자동 저장으로 바꿀 수 없습니다. 수정 반영 또는 정정 발행을 이용해 주세요.",
      });
      return;
    }
    if (autosave.status === "error") {
      onSavingStatus?.("error");
      if (autosave.errorKind === "auth") {
        onStatusBanner?.({
          tone: "error",
          message:
            "로그인이 만료되었거나 권한이 없습니다(401/403). 다시 로그인해 주세요. 작성 중인 내용은 이 기기에 임시 저장됨 상태로 보존됩니다.",
        });
      } else {
        onStatusBanner?.({
          tone: "warning",
          message:
            "임시 저장됨 · 서버에 다시 저장해 주세요. 네트워크가 복구되면 다시 시도할 수 있습니다.",
        });
      }
    }
  }, [autosave.status, autosave.lastSavedAt, autosave.errorKind, onSavingStatus, onServerSynced, onStatusBanner]);

  // 2) Brand-new unsaved draft on an authenticated broker session -> bootstrap draft row & PATCH
  const latestBuildPayloadRef = useRef(buildPatchPayload);
  const latestSigRef = useRef(signature);
  const latestCallbacksRef = useRef({ onDraftBootstrapped, onServerSynced });
  const bootstrapInFlightRef = useRef(false);

  useEffect(() => {
    latestBuildPayloadRef.current = buildPatchPayload;
    latestSigRef.current = signature;
    latestCallbacksRef.current = { onDraftBootstrapped, onServerSynced };
  });

  const hasAuthoredMeaningfulDraft = Boolean(
    headline.trim() ||
      summary.trim() ||
      briefingBody.trim() ||
      selectedDealIds.length > 0,
  );

  useEffect(() => {
    if (
      !hydrated ||
      isPublished ||
      Boolean(editionId) ||
      !hasUserEdited ||
      (userEditGeneration !== undefined && userEditGeneration <= 0) ||
      !brokerId.trim() ||
      !hasAuthoredMeaningfulDraft
    ) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled || bootstrapInFlightRef.current) return;
      bootstrapInFlightRef.current = true;

      void (async () => {
        try {
          if (typeof fetch === "undefined") return;
          const draftRes = await fetch("/api/magazine/editions/draft", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              edition_type: cadence,
              edition_label: effectiveSlotSlug,
              format: "full",
            }),
          }).catch(() => null);

          if (cancelled || !draftRes || !draftRes.ok) return;
          const draftJson = (await draftRes.json().catch(() => null)) as {
            edition?: {
              id?: string;
              edition_label?: string;
              status?: string;
              updated_at?: string | null;
            };
          } | null;

          const newId = draftJson?.edition?.id?.trim() ?? "";
          const draftStatus = draftJson?.edition?.status ?? "draft";
          if (!isUuidLike(newId) || draftStatus === "published") {
            return;
          }

          const sigBeforePatch = latestSigRef.current;
          const payload = latestBuildPayloadRef.current();
          const patchRes = await fetch("/api/magazine/editions", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: newId,
              ...payload,
            }),
          }).catch(() => null);

          if (cancelled || !patchRes || !patchRes.ok) return;
          const patchJson = (await patchRes.json().catch(() => null)) as {
            edition?: { updated_at?: string | null };
          } | null;
          const nextUpdatedAt =
            patchJson?.edition?.updated_at ?? draftJson?.edition?.updated_at ?? null;
          const resolvedLabel =
            draftJson?.edition?.edition_label?.trim() || effectiveSlotSlug;

          autosave.syncUpdatedAt(nextUpdatedAt);
          autosave.markClean(sigBeforePatch);
          latestCallbacksRef.current.onDraftBootstrapped({
            editionId: newId,
            editionLabel: resolvedLabel,
            updatedAt: nextUpdatedAt,
          });
          latestCallbacksRef.current.onServerSynced(nextUpdatedAt ?? new Date());
        } catch {
          // Gracefully preserve local_only draft on offline / 401 / 404 unit test mocks
        } finally {
          bootstrapInFlightRef.current = false;
        }
      })();
    }, NEW_DRAFT_BOOTSTRAP_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    hydrated,
    isPublished,
    editionId,
    hasUserEdited,
    userEditGeneration,
    brokerId,
    hasAuthoredMeaningfulDraft,
    cadence,
    effectiveSlotSlug,
    signature,
    autosave,
  ]);

  return useMemo(
    () => ({
      ...autosave,
      overwriteNow: autosave.overwrite,
      signature,
    }),
    [autosave, signature],
  );
}
