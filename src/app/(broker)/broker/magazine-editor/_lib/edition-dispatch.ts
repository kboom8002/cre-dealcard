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
  sendMode?: SendDeliveryMode | string | null;
  scheduledAt?: string | null;
  scheduleMorning?: boolean;
  issueDate?: string | null;
  activeSections?:
    | readonly string[]
    | ReadonlyArray<{ id: string; enabled: boolean }>;
  sectionOrder?: readonly string[];
  unitIssues?: ReadonlyArray<Record<string, unknown>>;
  monthlyChart?: unknown;
  monthlyCharts?: readonly unknown[];
  dealVersions?: Readonly<Record<string, string | number | null | undefined>>;
  recipientIds?: readonly string[];
  recipientSetDigest?: string | null;
}): string {
  const orderedComments = params.selectedDealIds.map((id) => [
    normalizeRevisionText(id),
    normalizeRevisionText(params.dealComments[id] ?? ""),
  ]);
  const extraCommentKeys = Object.keys(params.dealComments)
    .filter((id) => !params.selectedDealIds.includes(id))
    .sort();
  for (const id of extraCommentKeys) {
    const val = normalizeRevisionText(params.dealComments[id] ?? "");
    if (val) orderedComments.push([normalizeRevisionText(id), val]);
  }

  const orderedDealVersions = params.dealVersions
    ? params.selectedDealIds.map((id) => [
        normalizeRevisionText(id),
        params.dealVersions?.[id] ?? null,
      ])
    : null;

  const normalizedUnitIssues = Array.isArray(params.unitIssues)
    ? params.unitIssues.map((issue) => canonicalizeRevisionValue(issue))
    : null;

  let recipientDigest: string | null = null;
  if (
    typeof params.recipientSetDigest === "string" &&
    params.recipientSetDigest.trim().length > 0
  ) {
    recipientDigest = normalizeRevisionText(params.recipientSetDigest);
  } else if (Array.isArray(params.recipientIds)) {
    const uniqueSortedIds = Array.from(
      new Set(
        params.recipientIds
          .map((id) => normalizeRevisionText(id))
          .filter((id) => id.length > 0),
      ),
    ).sort();
    recipientDigest = sha256HexPure(JSON.stringify(uniqueSortedIds));
  }

  const canonical = {
    v: 2,
    editionId: params.editionId ?? "new",
    targetSegment: params.targetSegment,
    sendMode: params.sendMode ? normalizeRevisionText(params.sendMode) : null,
    scheduledAt: params.scheduledAt
      ? normalizeRevisionText(params.scheduledAt)
      : null,
    scheduleMorning: params.scheduleMorning === true,
    issueDate: params.issueDate ? normalizeRevisionText(params.issueDate) : null,
    headline: normalizeRevisionText(params.headline),
    briefingBody: normalizeRevisionText(params.briefingBody),
    selectedDealIds: params.selectedDealIds.map((id) =>
      normalizeRevisionText(id),
    ),
    dealComments: orderedComments,
    dealVersions: orderedDealVersions,
    unitIssueCount: Array.isArray(params.unitIssues)
      ? params.unitIssues.length
      : params.unitIssueCount,
    unitIssues: normalizedUnitIssues,
    activeSections: Array.isArray(params.activeSections)
      ? canonicalizeRevisionValue(params.activeSections)
      : null,
    sectionOrder: Array.isArray(params.sectionOrder)
      ? params.sectionOrder.map((s) => normalizeRevisionText(s))
      : null,
    monthlyChart:
      params.monthlyChart !== undefined
        ? canonicalizeRevisionValue(params.monthlyChart)
        : null,
    monthlyCharts: Array.isArray(params.monthlyCharts)
      ? canonicalizeRevisionValue(params.monthlyCharts)
      : null,
    recipientSetDigest: recipientDigest,
  };

  return `rev2:${sha256HexPure(JSON.stringify(canonical))}`;
}

function normalizeRevisionText(value: unknown): string {
  if (typeof value === "string") {
    return value.replace(/\r\n?/g, "\n").trim();
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}

function canonicalizeRevisionValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    return value.replace(/\r\n?/g, "\n").trim();
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeRevisionValue(item));
  }
  if (typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    const keys = Object.keys(rec).sort();
    for (const k of keys) {
      if (rec[k] !== undefined) {
        out[k] = canonicalizeRevisionValue(rec[k]);
      }
    }
    return out;
  }
  return String(value);
}

function sha256HexPure(input: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + (((code - 0xd800) << 10) | (next - 0xdc00));
        i += 1;
        bytes.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f),
        );
      } else {
        bytes.push(
          0xe0 | (code >> 12),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f),
        );
      }
    } else {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }

  const bitLenHi = Math.floor((bytes.length * 8) / 0x100000000);
  const bitLenLo = (bytes.length * 8) >>> 0;
  bytes.push(0x80);
  while ((bytes.length % 64) !== 56) {
    bytes.push(0);
  }
  bytes.push(
    (bitLenHi >>> 24) & 0xff,
    (bitLenHi >>> 16) & 0xff,
    (bitLenHi >>> 8) & 0xff,
    bitLenHi & 0xff,
    (bitLenLo >>> 24) & 0xff,
    (bitLenLo >>> 16) & 0xff,
    (bitLenLo >>> 8) & 0xff,
    bitLenLo & 0xff,
  );

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const W = new Array<number>(64);

  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let t = 0; t < 16; t += 1) {
      const idx = offset + t * 4;
      W[t] =
        ((bytes[idx] << 24) |
          (bytes[idx + 1] << 16) |
          (bytes[idx + 2] << 8) |
          bytes[idx + 3]) >>>
        0;
    }
    for (let t = 16; t < 64; t += 1) {
      const s0 =
        ((W[t - 15] >>> 7) | (W[t - 15] << 25)) ^
        ((W[t - 15] >>> 18) | (W[t - 15] << 14)) ^
        (W[t - 15] >>> 3);
      const s1 =
        ((W[t - 2] >>> 17) | (W[t - 2] << 15)) ^
        ((W[t - 2] >>> 19) | (W[t - 2] << 13)) ^
        (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }

    let a = H[0];
    let b = H[1];
    let c = H[2];
    let d = H[3];
    let e = H[4];
    let f = H[5];
    let g = H[6];
    let h = H[7];

    for (let t = 0; t < 64; t += 1) {
      const S1 =
        ((e >>> 6) | (e << 26)) ^
        ((e >>> 11) | (e << 21)) ^
        ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 =
        ((a >>> 2) | (a << 30)) ^
        ((a >>> 13) | (a << 19)) ^
        ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  let hex = "";
  for (let i = 0; i < 8; i += 1) {
    hex += H[i].toString(16).padStart(8, "0");
  }
  return hex;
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
  lastKnownSubscriberCount?: number | null;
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
  lookupStatus?: "ok" | "error" | "confirmed_zero";
  latestEditionUpdatedAt: string | null;
  latestEditionHeadline: string | null;
  recipientSetDigest?: string | null;
}

function parsePreflightSegmentCounts(
  rawSeg: unknown,
): { all: number; buyer: number; seller: number } | null {
  if (!rawSeg || typeof rawSeg !== "object" || Array.isArray(rawSeg)) {
    return null;
  }
  const rec = rawSeg as Record<string, unknown>;
  if (
    typeof rec.all === "number" &&
    Number.isFinite(rec.all) &&
    rec.all >= 0 &&
    typeof rec.buyer === "number" &&
    Number.isFinite(rec.buyer) &&
    rec.buyer >= 0 &&
    typeof rec.seller === "number" &&
    Number.isFinite(rec.seller) &&
    rec.seller >= 0
  ) {
    return { all: rec.all, buyer: rec.buyer, seller: rec.seller };
  }
  return null;
}

function computePreflightRecipientDigest(
  edJson: Record<string, unknown>,
  targetSegment: NewsletterTargetSegment,
): string | null {
  if (
    typeof edJson.recipientSetDigest === "string" &&
    edJson.recipientSetDigest.trim().length > 0
  ) {
    return edJson.recipientSetDigest.trim();
  }
  const segMap = edJson.segmentEligibleRecipientIds as
    | Record<string, unknown>
    | undefined;
  const candidateIds =
    segMap && typeof segMap === "object" && Array.isArray(segMap[targetSegment])
      ? (segMap[targetSegment] as unknown[])
      : Array.isArray(edJson.eligibleRecipientIds)
        ? edJson.eligibleRecipientIds
        : Array.isArray(edJson.recipientIds)
          ? edJson.recipientIds
          : null;
  if (!candidateIds) return null;
  const normalized = Array.from(
    new Set(
      candidateIds
        .map((id) => normalizeRevisionText(id))
        .filter((id) => id.length > 0),
    ),
  ).sort();
  return sha256HexPure(JSON.stringify(normalized));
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
  timeoutMs?: number;
}): Promise<LiveSendPreflightResult> {
  const lastKnownSubscriberCount = params.fallbackSubscriberCount;
  let subscriberCount = params.fallbackSubscriberCount;
  let segmentCounts: { all: number; buyer: number; seller: number } | null =
    typeof fetch === "undefined" ? (params.fallbackSegmentCounts ?? null) : null;
  let segmentEligibleCounts: { all: number; buyer: number; seller: number } | null =
    typeof fetch === "undefined"
      ? (params.fallbackSegmentEligibleCounts ?? null)
      : null;
  let sendRuntimeStatus =
    params.fallbackRuntimeStatus ??
    (params.fallbackSendDisabled
      ? { sendEnabled: false, dryRun: false, hasResendKey: true }
      : null);
  let queryError: string | null = null;
  let latestEditionUpdatedAt: string | null = null;
  let latestEditionHeadline: string | null = null;
  let recipientSetDigest: string | null = null;

  if (typeof fetch !== "undefined") {
    const controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutMs =
      typeof params.timeoutMs === "number" &&
      Number.isFinite(params.timeoutMs) &&
      params.timeoutMs > 0
        ? params.timeoutMs
        : 8000;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    try {
      const fetchInit: RequestInit = controller
        ? { cache: "no-store", signal: controller.signal }
        : { cache: "no-store" };
      const pairPromise = Promise.all([
        fetch("/api/magazine/editions?broker_id=me&type=all&limit=50", fetchInit).catch(
          () => null,
        ),
        fetch("/api/broker/magazine/analytics?tier=warm", fetchInit).catch(
          () => null,
        ),
      ]);
      const [edRes, anRes] =
        typeof setTimeout !== "undefined"
          ? await Promise.race([
              pairPromise,
              new Promise<[null, null]>((_, reject) => {
                timerId = setTimeout(() => {
                  try {
                    controller?.abort();
                  } catch {
                    // ignore abort error
                  }
                  reject(new Error("PREFLIGHT_TIMEOUT"));
                }, timeoutMs);
              }),
            ])
          : await pairPromise;

      let hasEdRuntimeStatus = false;

      if (!edRes || !edRes.ok) {
        queryError = "수신 대상을 확인하지 못했어요";
      } else {
        const edJson = (await edRes.json().catch(() => null)) as
          | Record<string, unknown>
          | null;
        if (!edJson || typeof edJson !== "object" || Array.isArray(edJson)) {
          queryError = "수신 대상을 확인하지 못했어요";
        } else {
          const validSubCount =
            typeof edJson.subscriberCount === "number" &&
            Number.isFinite(edJson.subscriberCount) &&
            edJson.subscriberCount >= 0;
          const parsedElig = parsePreflightSegmentCounts(
            edJson.segmentEligibleCounts,
          );
          const hasInvalidSegCounts =
            edJson.segmentCounts !== undefined &&
            parsePreflightSegmentCounts(edJson.segmentCounts) === null;

          if (!validSubCount || !parsedElig || hasInvalidSegCounts) {
            queryError = "수신 대상을 확인하지 못했어요";
          } else {
            subscriberCount = edJson.subscriberCount as number;
            segmentEligibleCounts = parsedElig;
            segmentCounts =
              edJson.segmentCounts !== undefined
                ? parsePreflightSegmentCounts(edJson.segmentCounts)
                : parsedElig;
            recipientSetDigest = computePreflightRecipientDigest(
              edJson,
              params.targetSegment,
            );
          }

          const edRt = edJson.sendRuntimeStatus as
            | Record<string, unknown>
            | null
            | undefined;
          if (
            edRt &&
            typeof edRt === "object" &&
            typeof edRt.sendEnabled === "boolean" &&
            typeof edRt.dryRun === "boolean" &&
            typeof edRt.hasResendKey === "boolean"
          ) {
            hasEdRuntimeStatus = true;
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
              hasEdRuntimeStatus = true;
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
                Boolean(
                  row &&
                    typeof row === "object" &&
                    (row as Record<string, unknown>).id === params.editionId,
                ),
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

      if (!anRes || (!anRes.ok && !hasEdRuntimeStatus)) {
        queryError = "수신 대상을 확인하지 못했어요";
      } else if (anRes.ok) {
        const anJson = (await anRes.json().catch(() => null)) as
          | Record<string, unknown>
          | null;
        if (anJson && typeof anJson === "object") {
          const rt = anJson.sendRuntimeStatus as
            | Record<string, unknown>
            | null
            | undefined;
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
    } finally {
      if (timerId !== null && typeof clearTimeout !== "undefined") {
        clearTimeout(timerId);
      }
    }
  }

  if (queryError !== null) {
    return {
      subscriberCount: lastKnownSubscriberCount,
      lastKnownSubscriberCount,
      segmentCounts: null,
      segmentEligibleCounts: null,
      eligibleCount: 0,
      sendRuntimeStatus,
      emailBlocked: true,
      queryError,
      lookupStatus: "error",
      latestEditionUpdatedAt,
      latestEditionHeadline,
      recipientSetDigest: null,
    };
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
    subscribersLoadError: null,
    subscriberCount,
    selectedAudienceCount: audienceCount,
    eligibleAudienceCount: eligibleCount,
    sendDisabled: params.fallbackSendDisabled,
    sendRuntimeStatus,
  });

  return {
    subscriberCount,
    lastKnownSubscriberCount,
    segmentCounts,
    segmentEligibleCounts,
    eligibleCount,
    sendRuntimeStatus,
    emailBlocked: decision.emailBlocked,
    queryError: null,
    lookupStatus: eligibleCount === 0 ? "confirmed_zero" : "ok",
    latestEditionUpdatedAt,
    latestEditionHeadline,
    recipientSetDigest,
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
