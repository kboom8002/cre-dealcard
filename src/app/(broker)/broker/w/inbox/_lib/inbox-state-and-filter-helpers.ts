/**
 * @file src/app/(broker)/broker/w/inbox/_lib/inbox-state-and-filter-helpers.ts
 * @description Behavior-preserving pure helpers extracted from `inbox/page.tsx` and `InboxEditorColumn.tsx` (Cycle 2 T6 ②).
 * Covers identity keys, query alias matching, edition context filtering, URL query serialization,
 * default thread draft creation, and the 10-second approval grace state machine.
 */

import type {
  InboxFilterType,
  InboxThreadItem,
  InboxTransactionalBasis,
  KakaoOutreachPresetKind,
} from "../_components/inbox-types";

export interface PendingAiCandidate {
  headline: string;
  brief: string;
  baseHeadline: string;
  baseBrief: string;
  requestId: number;
}

export interface FailedNotePayload {
  note: string;
  callbackAt: string;
  callbackAction: "call" | "tour" | "send_material" | "";
  idempotencyKey: string;
}

export interface ThreadDraft {
  callNote: string;
  callbackAt: string;
  callbackAction: "call" | "tour" | "send_material" | "";
  kakaoHeadline: string;
  kakaoBrief: string;
  outboundEmail: string;
  outboundBasis: "" | InboxTransactionalBasis;
  outboundAssetKind: "im" | "dealcard" | "magazine";
  kakaoPresetKind: KakaoOutreachPresetKind;
  copiedBundlePreview: string | null;
  copyBundleFailed: boolean;
  lastBundleShareUrl: string;
  lastIssuedUrl: string;
  pendingAiCandidate: PendingAiCandidate | null;
  aiReplyHistory: string[];
  noteSaveFailure: string | null;
  aiReplyError: string | null;
  inlineError: string | null;
  lastFailedNotePayload: FailedNotePayload | null;
}

export interface ApprovalGraceState {
  threadId: string;
  secondsLeft: number;
}

export const DEFAULT_APPROVAL_GRACE_SECONDS = 10;

export function startApprovalGrace(
  threadId: string,
  seconds: number = DEFAULT_APPROVAL_GRACE_SECONDS,
): ApprovalGraceState {
  return { threadId, secondsLeft: Math.max(0, Math.floor(seconds)) };
}

export function tickApprovalGrace(
  prev: ApprovalGraceState | null,
  expectedThreadId: string,
): ApprovalGraceState | null {
  if (!prev || prev.threadId !== expectedThreadId) return prev;
  return { ...prev, secondsLeft: prev.secondsLeft - 1 };
}

export function cancelApprovalGrace(): null {
  return null;
}

export function buildCustomClientIdentityKey(item: {
  id: string;
  clientName: string;
  clientPhone: string;
  clientEmail?: string;
}): string {
  const nameLower = item.clientName.trim().toLowerCase();
  const phoneDigits = item.clientPhone.replace(/\D/g, "");
  const emailNorm = (item.clientEmail || "").trim().toLowerCase();
  const rowId = item.id.replace(/^(?:custom[-_]|cli-)/, "") || item.id;
  return phoneDigits
    ? `${nameLower}::p:${phoneDigits}`
    : emailNorm
      ? `${nameLower}::e:${emailNorm}`
      : `${nameLower}::id:${rowId}`;
}

export function matchesThreadQueryAlias(t: InboxThreadItem, target: string): boolean {
  const clean = target.trim();
  if (!clean) return false;
  if (t.id === clean) return true;
  if (t.crmClientId && t.crmClientId === clean) return true;
  const strippedTarget = clean.replace(/^(?:custom[-_]|cli-|srv-|sub_)/, "");
  const strippedId = t.id.replace(/^(?:custom[-_]|cli-|srv-|sub_)/, "");
  if (strippedTarget && strippedId === strippedTarget) return true;
  if (strippedTarget && t.crmClientId && t.crmClientId === strippedTarget) return true;
  if (clean === `custom_${strippedId}` || clean === `cli-${strippedId}`) return true;
  return false;
}

export function filterThreadsByEditionContext(
  list: ReadonlyArray<InboxThreadItem>,
  editionCtx: { id?: string; label?: string } | null
): InboxThreadItem[] {
  if (!editionCtx || (!editionCtx.id && !editionCtx.label)) {
    return [...list];
  }
  const edId = (editionCtx.id || "").trim().toLowerCase();
  const edLbl = (editionCtx.label || "").trim().toLowerCase();
  return list.filter((t) =>
    t.events.some((ev) => {
      const isMagEvent =
        ev.sourceEventType === "magazine_view" ||
        ev.sourceEventType === "magazine_section_view" ||
        ev.sourceEventType === "magazine_to_im_click" ||
        Boolean(ev.editionId);
      if (!isMagEvent && !edId) return false;
      if (edId) {
        const evEdId = (ev.editionId || "").trim().toLowerCase();
        if (evEdId) return evEdId === edId;
        return isMagEvent && (ev.description || "").toLowerCase().includes(edId);
      }
      return (
        Boolean(edLbl) &&
        isMagEvent &&
        (ev.description || "").toLowerCase().includes(edLbl)
      );
    })
  );
}

export function buildInboxQueryParams(state: {
  filter?: InboxFilterType | null;
  buildingId?: string;
  buildingLabel?: string;
  intent?: "inquiries" | "reactions" | "";
  preserveIntentParam?: boolean;
  edition?: { id?: string; label?: string } | null;
  threadId?: string;
  searchQuery?: string;
  hotOnly?: boolean;
  includeArchived?: boolean;
}): URLSearchParams {
  const params = new URLSearchParams();
  if (state.filter) {
    params.set("filter", state.filter === "views" ? "viewing" : state.filter);
  }
  const cleanBld = (state.buildingId || "").trim();
  if (cleanBld) {
    params.set("buildingId", cleanBld);
    if (state.buildingLabel?.trim()) {
      params.set("buildingLabel", state.buildingLabel.trim());
    }
    if (state.intent === "inquiries" || (state.preserveIntentParam && state.intent)) {
      params.set("intent", state.intent);
    }
  }
  const cleanEdId = (state.edition?.id || "").trim();
  const cleanEdLbl = (state.edition?.label || "").trim();
  if (cleanEdId) params.set("editionId", cleanEdId);
  if (cleanEdLbl) params.set("editionLabel", cleanEdLbl);
  const cleanThread = (state.threadId || "").trim();
  if (cleanThread) params.set("thread", cleanThread);
  const cleanQ = (state.searchQuery || "").trim();
  if (cleanQ) params.set("q", cleanQ);
  if (state.hotOnly) params.set("hot", "1");
  if (state.includeArchived) params.set("includeArchived", "1");
  return params;
}

export function buildDefaultThreadDraft(thread: InboxThreadItem): ThreadDraft {
  const safeClientGreetingName =
    !thread.clientName?.trim() ||
    /^(?:익명\s*열람객|미확인\s*열람객|열람객)$/i.test(thread.clientName.trim())
      ? "고객"
      : thread.clientName.trim();
  return {
    callNote: "",
    callbackAt: "",
    callbackAction: "",
    kakaoHeadline: `[${thread.buildingTitle}] 상세 자료 안내`,
    kakaoBrief: `${safeClientGreetingName}님, 관심 가져주신 [${thread.buildingTitle}] 자료와 임대 현황을 보내드립니다. 살펴보시면서 궁금하신 점은 편하게 말씀해 주세요.`,
    outboundEmail: thread.clientEmail || "",
    outboundBasis: thread.transactionalBasis || "",
    outboundAssetKind: !thread.buildingId
      ? "magazine"
      : thread.hasIm === false
      ? "dealcard"
      : "im",
    kakaoPresetKind: "intro",
    copiedBundlePreview: null,
    copyBundleFailed: false,
    lastBundleShareUrl: "",
    lastIssuedUrl: "",
    pendingAiCandidate: null,
    aiReplyHistory: [],
    noteSaveFailure: null,
    aiReplyError: null,
    inlineError: null,
    lastFailedNotePayload: null,
  };
}
