/**
 * 통합 작업 대기열 순수 도메인 셀렉터 (V-I01)
 *
 * 홈(`/broker`) 1순위 히어로와 `고객 소통`(`/broker/w/inbox`) `오늘 할 일` 대기열이
 * 동일한 5단계 우선순위 규칙으로 정렬되도록 공용 SSOT를 제공한다.
 *
 * 우선순위:
 * 1순위: pending_gate — 상세자료(IM) 승인 대기 요청
 * 2순위: callback_today — KST 당일 확정된 재연락 약속
 * 3순위: unanswered_inquiry — 답변/자료 전달이 아직 없는 확인 문의
 * 4순위: repeat_engagement — 2회 이상 반복 열람 · 관심 높음 반응 (등록 고객 우선, 익명 열람은 별도 구분)
 * 5순위: unopened_followup — 링크 전달 후 미열람 후속 확인 필요
 */

import type { InboxThreadItem } from "@/domain/inbox/inbox-thread-types";
import {
  formatKstDateYmd,
  parseKstCallbackDate,
  type ReducedCallbackRecord,
} from "@/domain/inbox/callback-schedule";

export type ActionQueueReason =
  | "pending_gate"
  | "callback_today"
  | "unanswered_inquiry"
  | "repeat_engagement"
  | "unopened_followup";

export interface BrokerActionQueueItem {
  threadId: string;
  priority: 1 | 2 | 3 | 4 | 5;
  reason: ActionQueueReason;
  reasonBadge: string;
  reasonDetail: string;
  primaryActionLabel: string;
  callbackHhmm?: string;
  buildingTitle: string;
  clientName: string;
  isAnonymous: boolean;
}

function isAnonThread(t: InboxThreadItem): boolean {
  const hasPhone = Boolean((t.clientPhone || "").replace(/\D/g, "").length >= 9);
  const hasEmail = Boolean((t.clientEmail || "").trim().includes("@"));
  return t.id.startsWith("view_") && !hasPhone && !hasEmail;
}

function resolveThreadTimestampMs(t: InboxThreadItem): number {
  const iso = t.lastActivityAt || t.lastViewedAt || t.updatedAt;
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function hasConfirmedOutboundSend(t: InboxThreadItem): boolean {
  if (Array.isArray(t.dispatchHistory)) {
    return t.dispatchHistory.some(
      (d) =>
        d.status === "sent" ||
        d.status === "delivered" ||
        d.status === "replied" ||
        d.status === "manual_delivered" ||
        d.status === "copied",
    );
  }
  return false;
}

function hasIssuedLinkAwaitingDelivery(t: InboxThreadItem): boolean {
  if (hasConfirmedOutboundSend(t)) return false;
  if (Array.isArray(t.dispatchHistory)) {
    return t.dispatchHistory.some((d) => d.status === "approved_issued");
  }
  return false;
}

function hasBrokerReplyOrSend(t: InboxThreadItem): boolean {
  return hasConfirmedOutboundSend(t) || hasIssuedLinkAwaitingDelivery(t);
}

export function buildBrokerActionQueue(params: {
  threads: readonly InboxThreadItem[];
  scheduledCallbacksKst?: readonly ReducedCallbackRecord[];
  now?: Date;
}): BrokerActionQueueItem[] {
  const now = params.now ?? new Date();
  const todayKst = formatKstDateYmd(now);

  const callbackByThread = new Map<string, ReducedCallbackRecord>();
  for (const cb of params.scheduledCallbacksKst ?? []) {
    if (cb.confirmed && cb.status === "scheduled" && cb.callbackKstDate === todayKst) {
      callbackByThread.set(cb.threadId, cb);
    }
  }

  const items: Array<BrokerActionQueueItem & { sortScoreMs: number }> = [];

  for (const thread of params.threads) {
    if (!thread || thread.isArchived === true) continue;
    const anon = isAnonThread(thread);
    const clientName = anon ? "미확인 열람자" : thread.clientName || "고객";
    const buildingTitle = thread.buildingTitle || "매물";
    const sortScoreMs = resolveThreadTimestampMs(thread);

    // 1순위: 승인 대기 요청
    if (thread.gateStatus === "pending" || thread.status === "pending_gate") {
      items.push({
        threadId: thread.id,
        priority: 1,
        reason: "pending_gate",
        reasonBadge: "승인 대기",
        reasonDetail: `${clientName} · ${buildingTitle} 상세자료 승인 요청`,
        primaryActionLabel: "승인하고 자료 보내기",
        buildingTitle,
        clientName,
        isAnonymous: anon,
        sortScoreMs,
      });
      continue;
    }

    // 2순위: 오늘(KST) 확정된 재연락 약속
    if (!anon) {
      const matchedCb = callbackByThread.get(thread.id);
      let callbackHhmm = matchedCb?.callbackHhmm;
      let isTodayCallback = Boolean(matchedCb);

      if (
        !isTodayCallback &&
        thread.nextCallback?.confirmed === true &&
        thread.nextCallback.status === "scheduled" &&
        thread.nextCallback.at
      ) {
        const parsed = parseKstCallbackDate(thread.nextCallback.at);
        if (parsed && formatKstDateYmd(parsed) === todayKst) {
          isTodayCallback = true;
          const parts = new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Seoul",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }).format(parsed);
          callbackHhmm = parts;
        }
      }

      if (isTodayCallback) {
        items.push({
          threadId: thread.id,
          priority: 2,
          reason: "callback_today",
          reasonBadge: callbackHhmm ? `오늘 ${callbackHhmm} 약속` : "오늘 재연락 약속",
          reasonDetail: `${clientName} · ${buildingTitle} 통화 약속`,
          primaryActionLabel: "약속 전화 후 결과 남기기",
          ...(callbackHhmm ? { callbackHhmm } : {}),
          buildingTitle,
          clientName,
          isAnonymous: false,
          sortScoreMs,
        });
        continue;
      }
    }

    // 3순위: 미응답 문의
    const hasInquiryText = Boolean((thread.cleanMessage || "").trim()) || thread.sourceKind === "property_inquiry";
    const needsReply = !anon && hasInquiryText && (!hasBrokerReplyOrSend(thread) || !thread.isRead);
    if (needsReply) {
      items.push({
        threadId: thread.id,
        priority: 3,
        reason: "unanswered_inquiry",
        reasonBadge: "문의 답장 필요",
        reasonDetail: thread.cleanMessage || `${buildingTitle} 문의 확인 필요`,
        primaryActionLabel: "문의 확인 후 답장하기",
        buildingTitle,
        clientName,
        isAnonymous: false,
        sortScoreMs,
      });
      continue;
    }

    // 4순위: 반복 열람 / 관심 높음 반응
    if (thread.openCount >= 2 || (!anon && thread.status === "high_interest")) {
      items.push({
        threadId: thread.id,
        priority: 4,
        reason: "repeat_engagement",
        reasonBadge:
          thread.openCount >= 2 ? `${thread.openCount}회 반복 열람` : "관심 높음",
        reasonDetail: anon
          ? `${buildingTitle} 익명 열람 ${thread.openCount}회 — 신원 확인 시 고객 전환`
          : `${clientName} · ${buildingTitle} ${Math.max(2, thread.openCount)}회 열람`,
        primaryActionLabel: anon ? "고객 확인·등록하기" : "관심 매물 후속 연락하기",
        buildingTitle,
        clientName,
        isAnonymous: anon,
        sortScoreMs,
      });
      continue;
    }

    // 5순위: 링크 발급 후 전달 대기 또는 전달 후 미열람 후속
    if (!anon && thread.openCount === 0) {
      if (hasIssuedLinkAwaitingDelivery(thread)) {
        items.push({
          threadId: thread.id,
          priority: 5,
          reason: "unopened_followup",
          reasonBadge: "링크 발급 · 전달 전",
          reasonDetail: `${clientName} · ${buildingTitle} 전용 링크 발급됨 (카톡·문자 전달 전)`,
          primaryActionLabel: "카톡 문구·링크 복사",
          buildingTitle,
          clientName,
          isAnonymous: false,
          sortScoreMs,
        });
      } else if (hasConfirmedOutboundSend(thread)) {
        items.push({
          threadId: thread.id,
          priority: 5,
          reason: "unopened_followup",
          reasonBadge: "전달 후 미열람",
          reasonDetail: `${clientName} · ${buildingTitle} 자료 전달 후 열람 전`,
          primaryActionLabel: "확인 안내 다시 보내기",
          buildingTitle,
          clientName,
          isAnonymous: false,
          sortScoreMs,
        });
      }
    }
  }

  items.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.isAnonymous !== b.isAnonymous) return a.isAnonymous ? 1 : -1;
    if (a.callbackHhmm && b.callbackHhmm && a.callbackHhmm !== b.callbackHhmm) {
      return a.callbackHhmm.localeCompare(b.callbackHhmm);
    }
    return b.sortScoreMs - a.sortScoreMs;
  });

  return items.map(({ sortScoreMs: _omit, ...rest }) => rest);
}

export function sortThreadsByActionQueue(
  threads: readonly InboxThreadItem[],
  queue: readonly BrokerActionQueueItem[],
): InboxThreadItem[] {
  const rankMap = new Map<string, number>();
  queue.forEach((item, idx) => {
    rankMap.set(item.threadId, idx);
  });
  return [...threads].sort((a, b) => {
    const rankA = rankMap.get(a.id);
    const rankB = rankMap.get(b.id);
    if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
    if (rankA !== undefined) return -1;
    if (rankB !== undefined) return 1;
    return resolveThreadTimestampMs(b) - resolveThreadTimestampMs(a);
  });
}
