import {
  buildOgImageUrl,
  resolvePublicBaseUrl,
} from "@/lib/magazine/share-urls";
import { getSiteOrigin, shareKakaoFeed } from "@/lib/kakao/share";
import { toKstDate, todayKst } from "@/lib/magazine/kst";
import type { NewsletterTargetSegment } from "@/components/broker/studio/SendListSummaryBar";
import type { MarketTemperature } from "@/domain/magazine/types";
import type { NewsletterCadence } from "@/lib/magazine/newsletter-cadence";
import type { DistributeOutcomeCardData } from "../_components/distribute-result-helper";
import {
  appendTargetSegmentToUrl,
  isUuidLike,
  type SavedEditionSummary,
  type StatusBannerState,
} from "../_components/magazine-workspace-types";
import {
  dispatchEditionDistribution,
  resolveSendCompletionBanner,
} from "./edition-helpers";

import type { HonestSaveState } from "@/lib/ux/lexicon";
import type { AutosaveStatus } from "@/components/magazine-editor/useEditionAutosave";
import type { SendDeliveryMode } from "../_components/NewsletterSendStepPanel";

export type NewsletterPublishOriginState =
  | "private_draft"
  | "published_clean"
  | "published_dirty"
  | "conflict_or_error";

export type NewsletterEmailBlockReason =
  | "none"
  | "checking"
  | "query_error"
  | "paused"
  | "provider_unconfigured"
  | "zero_recipients";

export interface NewsletterSendRuntimeStatus {
  sendEnabled: boolean;
  dryRun: boolean;
  hasResendKey: boolean;
}

export interface NewsletterSendDecisionInput {
  desiredMode: SendDeliveryMode;
  userExplicitlyChoseWebOnly?: boolean;
  subscribersLoading?: boolean;
  subscribersLoadError?: string | null;
  subscriberCount: number;
  selectedAudienceCount?: number;
  eligibleAudienceCount?: number;
  sendDisabled?: boolean;
  sendRuntimeStatus?: NewsletterSendRuntimeStatus | null;
  headline?: string;
}

export interface NewsletterSendDecision {
  desiredMode: SendDeliveryMode;
  effectiveMode: SendDeliveryMode;
  selectedRadioMode: SendDeliveryMode | null;
  audienceCount: number;
  eligibleCount: number;
  emailBlockReason: NewsletterEmailBlockReason;
  emailAllowed: boolean;
  emailBlocked: boolean;
  emailRadiosDisabled: boolean;
  emailDisabledReasonLabel: string | null;
  hasRequiredTitle: boolean;
  canExecuteEmailDispatch: boolean;
  canExecuteWebOnlyPublish: boolean;
  primarySendStepLabel: string;
}

export function resolveNewsletterSendDecision(
  input: NewsletterSendDecisionInput,
): NewsletterSendDecision {
  const audienceCount = Math.max(
    0,
    input.selectedAudienceCount ?? input.subscriberCount ?? 0,
  );
  const eligibleCount = Math.max(
    0,
    input.eligibleAudienceCount ?? audienceCount,
  );
  const hasLoadError = Boolean(
    input.subscribersLoadError && input.subscribersLoadError.trim().length > 0,
  );
  const isPaused =
    input.sendDisabled === true ||
    (input.sendRuntimeStatus !== null &&
      input.sendRuntimeStatus !== undefined &&
      input.sendRuntimeStatus.sendEnabled === false);
  const isProviderMissing =
    input.sendRuntimeStatus !== null &&
    input.sendRuntimeStatus !== undefined &&
    input.sendRuntimeStatus.hasResendKey === false;

  let emailBlockReason: NewsletterEmailBlockReason = "none";
  if (input.subscribersLoading) {
    emailBlockReason = "checking";
  } else if (hasLoadError) {
    emailBlockReason = "query_error";
  } else if (isPaused) {
    emailBlockReason = "paused";
  } else if (isProviderMissing) {
    emailBlockReason = "provider_unconfigured";
  } else if (
    (input.subscriberCount ?? 0) <= 0 ||
    audienceCount <= 0 ||
    eligibleCount <= 0
  ) {
    emailBlockReason = "zero_recipients";
  }

  const emailAllowed = emailBlockReason === "none";
  const emailBlocked = !emailAllowed;
  const emailRadiosDisabled = !emailAllowed;

  const emailDisabledReasonLabel: string | null =
    emailBlockReason === "checking"
      ? "대상 확인 중"
      : emailBlockReason === "query_error"
        ? "수신 대상을 확인하지 못했어요 · 다시 불러오기"
        : emailBlockReason === "paused"
          ? "이메일 발송이 중지됐어요"
          : emailBlockReason === "provider_unconfigured"
            ? "이메일 발송 설정이 준비되지 않았어요"
            : emailBlockReason === "zero_recipients"
              ? "수신 가능 0명"
              : null;

  const explicitWebOnly =
    input.userExplicitlyChoseWebOnly === true || input.desiredMode === "web_only";

  let effectiveMode: SendDeliveryMode = input.desiredMode;
  let selectedRadioMode: SendDeliveryMode | null = input.desiredMode;

  if (explicitWebOnly) {
    effectiveMode = "web_only";
    selectedRadioMode = "web_only";
  } else if (
    emailBlockReason === "zero_recipients" ||
    emailBlockReason === "paused" ||
    emailBlockReason === "provider_unconfigured"
  ) {
    effectiveMode = "web_only";
    selectedRadioMode = "web_only";
  } else if (
    emailBlockReason === "checking" ||
    emailBlockReason === "query_error"
  ) {
    effectiveMode = input.desiredMode;
    selectedRadioMode = null;
  }

  const hasRequiredTitle =
    input.headline === undefined ? true : input.headline.trim().length > 0;
  const canExecuteEmailDispatch =
    emailAllowed &&
    (effectiveMode === "now" || effectiveMode === "schedule_0830") &&
    hasRequiredTitle;
  const canExecuteWebOnlyPublish =
    selectedRadioMode === "web_only" && hasRequiredTitle;

  let primarySendStepLabel: string;
  if (!hasRequiredTitle) {
    primarySendStepLabel =
      selectedRadioMode === "web_only" || eligibleCount <= 0
        ? "1단계 제목 입력 후 웹에만 공개"
        : `1단계 제목 입력 후 ${eligibleCount}명에게 보내기`;
  } else if (selectedRadioMode === "web_only") {
    primarySendStepLabel = "웹에만 공개 · 이메일 0명";
  } else if (emailBlockReason === "checking") {
    primarySendStepLabel = "대상 확인 중";
  } else if (emailBlockReason === "query_error") {
    primarySendStepLabel = "수신 대상을 확인하지 못했어요";
  } else if (effectiveMode === "schedule_0830") {
    primarySendStepLabel = `오전 08:30 예약 발송 (${eligibleCount}명)`;
  } else {
    primarySendStepLabel =
      eligibleCount > 0
        ? `웹 공개 후 ${eligibleCount}명에게 이메일 보내기`
        : "구독자에게 보내기";
  }

  return {
    desiredMode: input.desiredMode,
    effectiveMode,
    selectedRadioMode,
    audienceCount,
    eligibleCount,
    emailBlockReason,
    emailAllowed,
    emailBlocked,
    emailRadiosDisabled,
    emailDisabledReasonLabel,
    hasRequiredTitle,
    canExecuteEmailDispatch,
    canExecuteWebOnlyPublish,
    primarySendStepLabel,
  };
}

export function computeNewsletterDraftRevisionKey(params: {
  editionId: string | null;
  headline: string;
  briefingBody: string;
  selectedDealIds: readonly string[];
  dealComments: Readonly<Record<string, string>>;
  unitIssueCount: number;
  targetSegment: NewsletterTargetSegment;
}): string {
  const orderedComments = params.selectedDealIds
    .map((id) => `${id}:${(params.dealComments[id] ?? "").trim()}`)
    .join("|");
  return [
    params.editionId ?? "new",
    params.targetSegment,
    params.headline.trim(),
    params.briefingBody.trim().length,
    params.selectedDealIds.join(","),
    orderedComments,
    params.unitIssueCount,
  ].join("::");
}

export function resolvePublishOriginState(params: {
  isPublished: boolean;
  publishedUrl: string | null;
  saveState: HonestSaveState;
  autosaveStatus?: AutosaveStatus;
}): NewsletterPublishOriginState {
  if (
    params.saveState === "conflict" ||
    params.saveState === "error" ||
    params.autosaveStatus === "conflict" ||
    params.autosaveStatus === "locked"
  ) {
    return "conflict_or_error";
  }
  if (!params.isPublished || !params.publishedUrl) {
    return "private_draft";
  }
  if (params.saveState === "dirty" || params.autosaveStatus === "dirty") {
    return "published_dirty";
  }
  return "published_clean";
}

export function getAudienceSegmentLabel(segment: NewsletterTargetSegment): string {
  if (segment === "buyer") return "매수 관심 고객";
  if (segment === "seller") return "매도 관심 고객";
  return "전체 구독 고객";
}

export interface LiveSendPreflightResult {
  subscriberCount: number;
  segmentCounts: { all: number; buyer: number; seller: number } | null;
  segmentEligibleCounts: { all: number; buyer: number; seller: number } | null;
  eligibleCount: number;
  sendRuntimeStatus: {
    sendEnabled: boolean;
    dryRun: boolean;
    hasResendKey: boolean;
  } | null;
  emailBlocked: boolean;
  queryError: string | null;
  latestEditionUpdatedAt: string | null;
  latestEditionHeadline: string | null;
}

export async function fetchLiveSendPreflight(params: {
  editionId?: string | null;
  targetSegment: NewsletterTargetSegment;
  fallbackSubscriberCount: number;
  fallbackSegmentCounts?: { all: number; buyer: number; seller: number } | null;
  fallbackSegmentEligibleCounts?: { all: number; buyer: number; seller: number } | null;
  fallbackRuntimeStatus?: {
    sendEnabled: boolean;
    dryRun: boolean;
    hasResendKey: boolean;
  } | null;
  fallbackSendDisabled?: boolean;
}): Promise<LiveSendPreflightResult> {
  let subscriberCount = params.fallbackSubscriberCount;
  let segmentCounts = params.fallbackSegmentCounts ?? null;
  let segmentEligibleCounts = params.fallbackSegmentEligibleCounts ?? null;
  let sendRuntimeStatus =
    params.fallbackRuntimeStatus ??
    (params.fallbackSendDisabled
      ? { sendEnabled: false, dryRun: false, hasResendKey: true }
      : null);
  let queryError: string | null = null;
  let latestEditionUpdatedAt: string | null = null;
  let latestEditionHeadline: string | null = null;

  if (typeof fetch !== "undefined") {
    try {
      const [edRes, anRes] = await Promise.all([
        fetch("/api/magazine/editions?broker_id=me&type=all&limit=50", {
          cache: "no-store",
        }).catch(() => null),
        fetch("/api/broker/magazine/analytics?tier=warm", {
          cache: "no-store",
        }).catch(() => null),
      ]);
      if (!edRes || (!edRes.ok && edRes.status !== 404)) {
        queryError = "수신 대상을 확인하지 못했어요";
      } else if (edRes.ok) {
        const edJson = (await edRes.json().catch(() => null)) as Record<string, unknown> | null;
        if (!edJson || typeof edJson !== "object") {
          queryError = "수신 대상을 확인하지 못했어요";
        } else {
          if (typeof edJson.subscriberCount === "number") {
            subscriberCount = edJson.subscriberCount;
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
          const parsedSeg = parseSeg(edJson.segmentCounts);
          if (parsedSeg) segmentCounts = parsedSeg;
          const parsedElig = parseSeg(edJson.segmentEligibleCounts);
          if (parsedElig) segmentEligibleCounts = parsedElig;

          const edRt = edJson.sendRuntimeStatus as Record<string, unknown> | null | undefined;
          if (
            edRt &&
            typeof edRt === "object" &&
            typeof edRt.sendEnabled === "boolean" &&
            typeof edRt.dryRun === "boolean" &&
            typeof edRt.hasResendKey === "boolean"
          ) {
            sendRuntimeStatus = {
              sendEnabled: edRt.sendEnabled,
              dryRun: edRt.dryRun,
              hasResendKey: edRt.hasResendKey,
            };
          } else {
            const meta = edJson.meta as { sendEnabled?: unknown } | undefined;
            const rawSendEnabled =
              typeof meta?.sendEnabled === "boolean"
                ? meta.sendEnabled
                : typeof edJson.sendEnabled === "boolean"
                  ? edJson.sendEnabled
                  : undefined;
            if (typeof rawSendEnabled === "boolean") {
              sendRuntimeStatus = {
                sendEnabled: rawSendEnabled,
                dryRun: sendRuntimeStatus?.dryRun ?? false,
                hasResendKey: sendRuntimeStatus?.hasResendKey ?? true,
              };
            }
          }

          if (params.editionId && Array.isArray(edJson.editions)) {
            const matchedRow = edJson.editions.find(
              (row): row is Record<string, unknown> =>
                Boolean(row && typeof row === "object" && (row as Record<string, unknown>).id === params.editionId),
            );
            if (matchedRow) {
              if (typeof matchedRow.updated_at === "string") {
                latestEditionUpdatedAt = matchedRow.updated_at;
              } else if (typeof matchedRow.updatedAt === "string") {
                latestEditionUpdatedAt = matchedRow.updatedAt;
              }
              if (typeof matchedRow.title === "string") {
                latestEditionHeadline = matchedRow.title;
              }
            }
          }
        }
      }
      if (anRes && anRes.ok) {
        const anJson = (await anRes.json().catch(() => null)) as Record<string, unknown> | null;
        if (anJson && typeof anJson === "object") {
          const rt = anJson.sendRuntimeStatus as Record<string, unknown> | null | undefined;
          if (
            rt &&
            typeof rt === "object" &&
            typeof rt.sendEnabled === "boolean" &&
            typeof rt.dryRun === "boolean" &&
            typeof rt.hasResendKey === "boolean"
          ) {
            sendRuntimeStatus = {
              sendEnabled: rt.sendEnabled,
              dryRun: rt.dryRun,
              hasResendKey: rt.hasResendKey,
            };
          }
        }
      }
    } catch {
      queryError = "수신 대상을 확인하지 못했어요";
    }
  }

  const audienceCount = segmentCounts
    ? segmentCounts[params.targetSegment]
    : subscriberCount;
  const eligibleCount = segmentEligibleCounts
    ? segmentEligibleCounts[params.targetSegment]
    : audienceCount;
  const decision = resolveNewsletterSendDecision({
    desiredMode: "now",
    subscribersLoading: false,
    subscribersLoadError: queryError,
    subscriberCount,
    selectedAudienceCount: audienceCount,
    eligibleAudienceCount: eligibleCount,
    sendDisabled: params.fallbackSendDisabled,
    sendRuntimeStatus,
  });

  return {
    subscriberCount,
    segmentCounts,
    segmentEligibleCounts,
    eligibleCount,
    sendRuntimeStatus,
    emailBlocked: decision.emailBlocked,
    queryError,
    latestEditionUpdatedAt,
    latestEditionHeadline,
  };
}

export interface HistoryReceiptItem {
  id: string;
  recipientLabel: string;
  editionLabel: string;
  channel?: string | null;
  sentAt: string | null;
  openedAt: string | null;
  status: "opened" | "sent" | "queued" | "failed";
}

export interface HistoryDistributionItem {
  createdAt: string | null;
  date: string | null;
  issueDate: string | null;
  sentCount: number;
  failedCount: number;
  recordedCount: number;
  totalCount: number;
  dryRun: boolean;
}

export function formatReceiptTimeKo(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

export function syncServerRegionFocusMap(
  rows: unknown[],
  targetMap: Map<string, string>,
): void {
  for (const rawRow of rows) {
    if (!rawRow || typeof rawRow !== "object") continue;
    const rec = rawRow as Record<string, unknown>;
    const recId = typeof rec.id === "string" ? rec.id : null;
    if (!recId) continue;
    const recContent =
      rec.content && typeof rec.content === "object"
        ? (rec.content as Record<string, unknown>)
        : null;
    const srvRf =
      recContent && typeof recContent.regionFocus === "string"
        ? recContent.regionFocus.trim()
        : recContent && typeof recContent.region_focus === "string"
          ? recContent.region_focus.trim()
          : "";
    targetMap.set(recId, srvRf);
  }
}

export function scheduleRegionFocusPatch(
  delayMs: number,
  task: () => Promise<void>,
): () => void {
  const timer = setTimeout(() => {
    void task();
  }, delayMs);
  return () => clearTimeout(timer);
}

export async function patchEditionRegionFocusRequest(
  editionId: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; updatedAt: string | null }> {
  const patchRes = await fetch("/api/magazine/editions", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ edition_id: editionId, ...payload }),
  });
  if (!patchRes.ok) return { ok: false, updatedAt: null };
  const patchJson = (await patchRes.json().then((v) => v, () => null)) as {
    edition?: { updated_at?: string | null };
  } | null;
  return { ok: true, updatedAt: patchJson?.edition?.updated_at ?? null };
}

export async function executeSendSelectedEdition(params: {
  selectedSavedEdition: SavedEditionSummary | null;
  isPublished: boolean;
  issueDateStr: string;
  republishAsToday?: boolean;
  targetSegment: NewsletterTargetSegment;
  headline: string;
  briefingBody: string;
  marketTemp: MarketTemperature | null;
  cadence: NewsletterCadence;
  effectiveSlotSlug: string;
  brokerSlug: string;
  yearMonthLabel: string;
  scheduleMorning?: boolean;
  clientRequestId?: string;
  handleServerSave: (opts?: {
    saveAsDraft?: boolean;
    refreshPublishDate?: boolean;
  }) => Promise<{
    ok: boolean;
    publicUrl: string | null;
    savedEditionId: string | null;
    savedIssueDate: string;
    errorBanner?: StatusBannerState;
  }>;
  onOutcome: (outcome: DistributeOutcomeCardData | null) => void;
}): Promise<{
  ok: boolean;
  savedEditionId: string | null;
  banner: StatusBannerState;
}> {
  const today = todayKst();
  const prevPublishedKst = params.selectedSavedEdition?.publishedAt
    ? toKstDate(new Date(params.selectedSavedEdition.publishedAt))
    : null;
  const isPastPublished =
    params.isPublished &&
    (params.issueDateStr < today ||
      (prevPublishedKst !== null && prevPublishedKst < today));
  const shouldRefreshDate = !params.isPublished
    ? true
    : isPastPublished
      ? params.republishAsToday === true
      : false;

  const saved = await params.handleServerSave({
    saveAsDraft: false,
    refreshPublishDate: shouldRefreshDate,
  });
  const publicUrl = appendTargetSegmentToUrl(saved.publicUrl, params.targetSegment);
  if (!saved.ok || !publicUrl) {
    return {
      ok: false,
      savedEditionId: null,
      banner: saved.errorBanner ?? {
        tone: "error",
        message: "뉴스레터를 발행하지 못했어요. 잠시 후 다시 시도해 주세요.",
      },
    };
  }

  const fullBriefing = params.briefingBody.trim();
  const shortKakaoSnippet = fullBriefing
    .split("\n")
    .map((line) => line.replace(/^\s*[•·▪▸\-*]\s*/, "").trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  params.onOutcome(null);

  const { distAttempted, distStatus, distJson, outcome } =
    await dispatchEditionDistribution({
      savedEditionId: saved.savedEditionId,
      savedIssueDate: saved.savedIssueDate,
      cadence: params.cadence,
      headline: params.headline,
      briefingSnippet: fullBriefing,
      marketTemp: params.marketTemp,
      targetSegment: params.targetSegment,
      effectiveSlotSlug: params.effectiveSlotSlug,
      publicUrl,
      scheduleMorning: params.scheduleMorning,
      clientRequestId: params.clientRequestId,
      isUuidLike,
    });
  if (outcome) {
    params.onOutcome(outcome);
  }

  const sentCount = outcome?.sent ?? 0;
  const queuedCount = outcome?.queued ?? 0;
  const shouldSkipAutoKakaoShare =
    Boolean(params.scheduleMorning && distJson?.asyncQueued === true) ||
    (distAttempted && sentCount === 0 && queuedCount === 0);
  const pubBase = resolvePublicBaseUrl() ?? getSiteOrigin();
  const ogSlug = decodeURIComponent(
    params.brokerSlug.trim() ||
      publicUrl.match(/\/magazine\/([^/?#]+)/)?.[1] ||
      "magazine",
  );
  const shareResult = shouldSkipAutoKakaoShare
    ? "skipped"
    : await shareKakaoFeed({
        title: params.headline.trim(),
        description: shortKakaoSnippet || `${params.yearMonthLabel} 뉴스레터`,
        imageUrl: buildOgImageUrl({
          baseUrl: pubBase,
          slug: ogSlug,
          date: saved.savedIssueDate || params.issueDateStr,
          editionId: saved.savedEditionId,
        }),
        url: publicUrl,
        buttonTitle: "뉴스레터 열기",
      });

  return {
    ok: true,
    savedEditionId: saved.savedEditionId,
    banner: resolveSendCompletionBanner({
      distStatus,
      distJson,
      outcome,
      shareResult,
      publicUrl,
    }),
  };
}
