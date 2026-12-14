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

export type NewsletterPublishOriginState =
  | "private_draft"
  | "published_clean"
  | "published_dirty"
  | "conflict_or_error";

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
}

export async function fetchLiveSendPreflight(params: {
  targetSegment: NewsletterTargetSegment;
  fallbackSubscriberCount: number;
  fallbackSegmentCounts?: { all: number; buyer: number; seller: number } | null;
  fallbackSegmentEligibleCounts?: { all: number; buyer: number; seller: number } | null;
  fallbackRuntimeStatus?: {
    sendEnabled: boolean;
    dryRun: boolean;
    hasResendKey: boolean;
  } | null;
}): Promise<LiveSendPreflightResult> {
  let subscriberCount = params.fallbackSubscriberCount;
  let segmentCounts = params.fallbackSegmentCounts ?? null;
  let segmentEligibleCounts = params.fallbackSegmentEligibleCounts ?? null;
  let sendRuntimeStatus = params.fallbackRuntimeStatus ?? null;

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
      if (edRes && edRes.ok) {
        const edJson = (await edRes.json().catch(() => null)) as Record<string, unknown> | null;
        if (edJson && typeof edJson === "object") {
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
          const meta = edJson.meta as { sendEnabled?: unknown } | undefined;
          if (typeof meta?.sendEnabled === "boolean") {
            sendRuntimeStatus = {
              sendEnabled: meta.sendEnabled,
              dryRun: sendRuntimeStatus?.dryRun ?? false,
              hasResendKey: sendRuntimeStatus?.hasResendKey ?? true,
            };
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
      // keep fallback snapshot when offline
    }
  }

  const audienceCount = segmentCounts
    ? segmentCounts[params.targetSegment]
    : subscriberCount;
  const eligibleCount = segmentEligibleCounts
    ? segmentEligibleCounts[params.targetSegment]
    : audienceCount;
  const emailBlocked =
    subscriberCount === 0 ||
    audienceCount === 0 ||
    eligibleCount === 0 ||
    Boolean(
      sendRuntimeStatus &&
        (!sendRuntimeStatus.sendEnabled || !sendRuntimeStatus.hasResendKey),
    );

  return {
    subscriberCount,
    segmentCounts,
    segmentEligibleCounts,
    eligibleCount,
    sendRuntimeStatus,
    emailBlocked,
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
