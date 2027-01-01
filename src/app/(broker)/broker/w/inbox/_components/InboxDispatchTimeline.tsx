"use client";

import React from "react";
import { formatListDate } from "@/lib/workspace/list-date";
import { parseKstCallbackDate, toKstIsoString } from "@/domain/inbox/callback-schedule";
import {
  type InboxThreadItem,
  formatDispatchChannelLabel,
  formatDispatchStatusBadge,
  getInboxThreadDisplayTitle,
  isAnonymousViewerThread,
  stripInternalTestPrefix,
} from "./inbox-types";

export interface InboxDispatchTimelineProps {
  thread: InboxThreadItem;
  disambiguator?: string;
  callNote: string;
  callbackAt?: string;
  callbackAction?: "call" | "tour" | "send_material" | "";
  busyAction: string | null;
  noteSaveFailure?: string | null;
  onCallNoteChange: (next: string) => void;
  onCallbackAtChange?: (next: string) => void;
  onCallbackActionChange?: (next: "call" | "tour" | "send_material" | "") => void;
  onSaveCallNote: () => void;
  onRetryCallNote?: () => void;
  onUpdateCallbackStatus?: (
    status: "completed" | "snoozed" | "cancelled",
    snoozeAt?: string
  ) => void;
}

type ActivityFilterKind = "all" | "send" | "view" | "memo";

function formatCallbackActionLabel(action?: string): string {
  if (action === "call") return "전화 연락";
  if (action === "tour") return "현장 임장";
  if (action === "send_material") return "자료 전달";
  return "후속 연락";
}

function getEventProvenanceBadge(ev: InboxThreadItem["events"][number]): {
  label: string;
  cls: string;
} {
  if (ev.eventType === "gate_request") {
    return {
      label: "고객 문의",
      cls: "border border-amber-300 bg-amber-50 text-amber-950",
    };
  }
  const isBrokerMemo =
    ev.id.startsWith("ev-note-") ||
    ev.description.startsWith("통화 기록:") ||
    ev.description.includes("고객 직접 등록") ||
    ev.eventType === "share";
  if (isBrokerMemo) {
    return {
      label: "중개사 메모",
      cls: "border border-slate-300 bg-slate-100 text-slate-800",
    };
  }
  return {
    label: "자료 열람",
    cls: "border border-blue-200 bg-blue-50 text-[#1E3A8A]",
  };
}

export function InboxDispatchTimeline({
  thread,
  disambiguator = "",
  callNote,
  callbackAt = "",
  callbackAction = "",
  busyAction,
  noteSaveFailure = null,
  onCallNoteChange,
  onCallbackAtChange,
  onCallbackActionChange,
  onSaveCallNote,
  onRetryCallNote,
  onUpdateCallbackStatus,
}: InboxDispatchTimelineProps) {
  const [activityFilter, setActivityFilter] = React.useState<ActivityFilterKind>("all");
  const noteSubjectId = React.useId();
  const isAnon = isAnonymousViewerThread(thread);
  const displayTitle = getInboxThreadDisplayTitle(thread);
  const cleanBuildingLabel =
    stripInternalTestPrefix((thread.buildingTitle || "").trim()) || "매물 미지정";
  const noteSubjectText = isAnon
    ? "열람자 미확인 · 이 매물에 남기는 내부 참고 메모"
    : `${displayTitle}${disambiguator ? ` (${disambiguator})` : ""} · ${cleanBuildingLabel} 상담 메모`;

  React.useEffect(() => {
    setActivityFilter("all");
  }, [thread.id]);

  const dispatchHistory = Array.isArray(thread.dispatchHistory)
    ? thread.dispatchHistory
    : [];
  const isBounced = thread.emailDeliveryStatus === "bounced";
  const isComplained = thread.emailDeliveryStatus === "complained";

  const filteredEvents = thread.events.filter((ev) => {
    if (activityFilter === "all") return true;
    const isMemo =
      ev.id.startsWith("ev-note-") ||
      ev.description.startsWith("통화 기록:") ||
      ev.description.includes("고객 직접 등록");
    if (activityFilter === "memo") return isMemo;
    if (activityFilter === "view") {
      return (
        !isMemo &&
        (ev.eventType === "open" || ev.eventType === "dwell") &&
        !ev.description.includes("잠갔습니다") &&
        !ev.description.includes("다시 열었습니다") &&
        !ev.description.includes("정정") &&
        !ev.description.includes("수신")
      );
    }
    return false;
  });

  const showDispatch = activityFilter === "all" || activityFilter === "send";
  const showEvents = activityFilter !== "send";

  return (
    <div
      className="space-y-4 rounded-[16px] border border-slate-300/75 bg-white p-4 sm:p-5 shadow-[0_2px_10px_rgba(15,23,42,0.055),0_1px_2px_rgba(15,23,42,0.04)]"
      data-testid="inbox-tab-panel-history"
    >
      {(isBounced || isComplained) && (
        <div
          role="alert"
          data-testid="inbox-email-bounce-warning"
          className={`rounded-lg border px-4 py-3 text-sm font-bold ${
            isBounced
              ? "border-rose-300 bg-rose-50 text-rose-900"
              : "border-amber-300 bg-amber-50 text-amber-950"
          }`}
        >
          {isBounced ? (
            <span>
              ⚠️ 이메일 반송됨 — 고객 이메일 주소를 다시 확인하시거나 카톡 복사로 자료를 보내 주세요.
            </span>
          ) : (
            <span>
              수신차단 — 고객 측에서 이메일 수신을 차단했습니다. 카톡 복사 또는 전화 상담을 이용해 주세요.
            </span>
          )}
        </div>
      )}

      {thread.nextCallback?.confirmed && thread.nextCallback.status === "scheduled" && (
        <div
          data-testid="inbox-confirmed-callback-card"
          className="rounded-lg border border-blue-300 bg-blue-50 p-3 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#1E3A8A]">
              📅 다음 연락 약속(확정) · {formatCallbackActionLabel(thread.nextCallback.action)}
            </span>
            <span className="text-sm font-bold text-[#1D4ED8]">
              {formatListDate(thread.nextCallback.at)}
            </span>
          </div>
          {onUpdateCallbackStatus && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="inbox-callback-complete-btn"
                disabled={Boolean(busyAction)}
                onClick={() => onUpdateCallbackStatus("completed")}
                className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-emerald-300 bg-white px-3 py-1 text-sm font-bold text-[#047857] hover:bg-emerald-50 disabled:opacity-50 cursor-pointer"
              >
                완료
              </button>
              <button
                type="button"
                data-testid="inbox-callback-snooze-btn"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  const parsedBase = parseKstCallbackDate(thread.nextCallback?.at) ?? new Date();
                  const nextIso = toKstIsoString(new Date(parsedBase.getTime() + 24 * 3600_000));
                  onUpdateCallbackStatus("snoozed", nextIso);
                }}
                className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-3 py-1 text-sm font-bold text-[#334155] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                내일로 미루기
              </button>
              <button
                type="button"
                data-testid="inbox-callback-cancel-btn"
                disabled={Boolean(busyAction)}
                onClick={() => onUpdateCallbackStatus("cancelled")}
                className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-rose-200 bg-white px-3 py-1 text-sm font-bold text-[#991B1B] hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
              >
                약속 취소
              </button>
            </div>
          )}
        </div>
      )}

      <div>
        <label
          htmlFor="inbox-call-note-input"
          className="mb-1.5 block text-[15px] font-extrabold text-[#0F172A]"
        >
          {isAnon ? "내부 메모" : "상담 메모"}
        </label>
        <p
          id={noteSubjectId}
          data-testid="inbox-call-note-subject"
          className="sr-only"
        >
          {noteSubjectText}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="inbox-call-note-input"
            data-testid="inbox-call-note-input"
            data-v4-input="true"
            aria-describedby={noteSubjectId}
            type="text"
            value={callNote}
            onChange={(e) => onCallNoteChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onSaveCallNote();
              }
            }}
            placeholder={
              isAnon
                ? "예: 열람 흐름 내부 참고 메모"
                : "예: 금주 금요일 오후 현장 답사 희망"
            }
            className="min-h-[48px] flex-1 min-w-0 rounded-[10px] border border-[#64748B] hover:border-[#334155] bg-white px-3.5 py-2 text-base font-medium text-[#0F172A] shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)] focus:border-[#1D4ED8] focus:ring-4 focus:ring-[#1D4ED8]/15 focus:outline-none transition-colors"
          />
          <button
            type="button"
            data-testid="save-call-note-btn"
            disabled={Boolean(busyAction)}
            onClick={onSaveCallNote}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center rounded-[10px] border-[1.5px] border-[#60A5FA] bg-[#EBF3FF] hover:bg-[#DBEAFE] hover:border-[#3B82F6] px-5 py-2 text-sm font-extrabold text-[#1D4ED8] shadow-[0_1px_3px_rgba(29,78,216,0.10)] disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
          >
            저장
          </button>
        </div>
        {noteSaveFailure && (
          <div
            role="alert"
            data-testid="inbox-note-save-error"
            className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-semibold text-[#991B1B]"
          >
            <span>{noteSaveFailure}</span>
            <button
              type="button"
              data-testid="inbox-note-retry-btn"
              disabled={Boolean(busyAction)}
              onClick={() => (onRetryCallNote ? onRetryCallNote() : onSaveCallNote())}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-rose-300 bg-white px-3 py-1 text-sm font-bold text-[#991B1B] hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
            >
              다시 저장
            </button>
          </div>
        )}

        {!isAnon && (
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="inbox-callback-at-input"
                className="mb-1 block text-sm font-bold text-[#475569]"
              >
                다음 연락 약속 (선택)
              </label>
              <input
                id="inbox-callback-at-input"
                data-testid="inbox-callback-at-input"
                type="datetime-local"
                value={callbackAt}
                onChange={(e) => onCallbackAtChange?.(e.target.value)}
                className="min-h-[46px] w-full rounded-[10px] border border-[#64748B] hover:border-[#334155] bg-white px-3 py-1.5 text-sm font-medium text-[#0F172A] focus:border-[#1D4ED8] focus:ring-4 focus:ring-[#1D4ED8]/15 focus:outline-none transition-colors"
              />
            </div>
            <div>
              <label
                htmlFor="inbox-callback-action-select"
                className="mb-1 block text-sm font-bold text-[#475569]"
              >
                약속 유형 (선택)
              </label>
              <select
                id="inbox-callback-action-select"
                data-testid="inbox-callback-action-select"
                value={callbackAction}
                onChange={(e) =>
                  onCallbackActionChange?.(
                    e.target.value as "call" | "tour" | "send_material" | ""
                  )
                }
                className="min-h-[46px] w-full rounded-[10px] border border-[#64748B] hover:border-[#334155] bg-white px-3 py-1.5 text-sm font-medium text-[#0F172A] focus:border-[#1D4ED8] focus:ring-4 focus:ring-[#1D4ED8]/15 focus:outline-none transition-colors"
              >
                <option value="">선택 안 함 (일반 메모)</option>
                <option value="call">전화 연락</option>
                <option value="tour">현장 임장</option>
                <option value="send_material">자료 전달</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* 통합 활동 타임라인 필터 */}
      <div className="border-t border-[#E2E8F0] pt-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-[#1D1D1F]">
            {isAnon
              ? "🕒 이 매물의 내부 메모 · 익명 열람 기록"
              : "🕒 이 고객과의 상담 기록"}
          </h3>
          {(isBounced || isComplained) && (
            <span
              data-testid="inbox-history-delivery-status-badge"
              className={`inline-flex items-center rounded px-2.5 py-0.5 text-sm font-bold ${
                isBounced
                  ? "border border-rose-300 bg-rose-100 text-rose-900"
                  : "border border-amber-300 bg-amber-100 text-amber-950"
              }`}
            >
              {isBounced ? "⚠️ 이메일 반송됨" : "수신차단"}
            </span>
          )}
        </div>

        <div
          role="group"
          aria-label="활동 기록 필터"
          className="flex flex-wrap items-center gap-1.5"
        >
          {(
            [
              { key: "all", label: "전체" },
              { key: "send", label: "📤 발송" },
              { key: "view", label: "👀 열람" },
              { key: "memo", label: "📝 메모" },
            ] as const
          ).map((flt) => {
            const active = activityFilter === flt.key;
            return (
              <button
                key={flt.key}
                type="button"
                aria-pressed={active}
                data-testid={`inbox-timeline-filter-${flt.key}`}
                onClick={() => setActivityFilter(flt.key)}
                className={`inline-flex min-h-[44px] items-center justify-center rounded-md border px-3 py-1.5 text-sm font-bold transition-colors cursor-pointer ${
                  active
                    ? "border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]"
                    : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC]"
                }`}
              >
                {flt.label}
              </button>
            );
          })}
        </div>

        {/* 발송 감사 타임라인 */}
        {showDispatch && (
          <div className="space-y-2" data-testid="inbox-dispatch-audit-timeline">
            <h4 className="text-sm font-bold text-[#334155]">자료 준비·전달 기록</h4>
            {dispatchHistory.length === 0 ? (
              <p className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-3 text-sm text-[#475569]">
                아직 발송·복사 기록이 없습니다.
              </p>
            ) : (
              <ul className="space-y-2" data-testid="inbox-dispatch-history-list">
                {dispatchHistory.map((item) => {
                  const channelLabel = formatDispatchChannelLabel(item.channel);
                  const statusBadge = formatDispatchStatusBadge(item.status, {
                    acceptedAt: item.acceptedAt,
                    deliveredAt: item.deliveredAt,
                    repliedAt: item.repliedAt,
                    createdAt: item.createdAt,
                  });
                  const channelCls =
                    item.channel === "email"
                      ? "border border-blue-200 bg-blue-50 text-[#1E3A8A]"
                      : item.channel === "newsletter"
                      ? "border border-[#CBD5E1] bg-[#F1F5F9] text-[#334155]"
                      : item.channel === "import"
                      ? "border border-emerald-200 bg-emerald-50 text-[#047857]"
                      : "border border-[#CBD5E1] bg-white text-[#1D1D1F]";

                  return (
                    <li
                      key={item.id}
                      data-testid={`inbox-dispatch-item-${item.id}`}
                      className="flex flex-wrap items-start justify-between gap-2.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            data-testid={`dispatch-channel-badge-${item.id}`}
                            className={`inline-flex items-center rounded px-2 py-0.5 text-sm font-bold ${channelCls}`}
                          >
                            {channelLabel}
                          </span>
                          <span
                            data-testid={`dispatch-status-badge-${item.id}`}
                            data-dispatch-status={item.status}
                            className={`inline-flex items-center rounded px-2 py-0.5 text-sm font-bold ${statusBadge.cls}`}
                          >
                            {statusBadge.label}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-[#1D1D1F] break-words">
                          {item.title}
                        </p>
                        {item.bounceReason && (
                          <p className="text-sm font-medium text-[#991B1B]">
                            사유: {item.bounceReason}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 text-sm text-[#515154] whitespace-nowrap">
                        {formatListDate(item.createdAt)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* 열람 및 상담 기록 */}
        {showEvents && (
          <div className="space-y-2 border-t border-[#E2E8F0] pt-3">
            <h4 className="text-sm font-bold text-[#334155]">
              {isAnon ? "이 매물의 내부 메모 · 익명 열람 기록" : "열람 및 상담 기록"}
            </h4>
            <ul className="space-y-2">
              {filteredEvents.length === 0 ? (
                <li
                  data-testid="inbox-events-empty"
                  className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-3 text-sm text-[#515154]"
                >
                  <p className="font-semibold text-[#334155]">
                    {activityFilter === "memo"
                      ? "아직 저장된 통화·상담 메모가 없습니다."
                      : "아직 열람 및 상담 기록이 없습니다."}
                  </p>
                </li>
              ) : (
                filteredEvents.map((ev) => {
                  const provenance = getEventProvenanceBadge(ev);
                  return (
                    <li
                      key={ev.id}
                      className="flex items-start justify-between gap-2.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <span
                          data-testid={`inbox-event-provenance-${ev.id}`}
                          className={`inline-flex items-center rounded px-2 py-0.5 text-sm font-bold ${provenance.cls}`}
                        >
                          {provenance.label}
                        </span>
                        <p className="text-sm font-medium text-slate-900 break-words">
                          {ev.description}
                        </p>
                        {ev.sectionName && (
                          <p className="text-sm text-slate-600">
                            열람 섹션: {ev.sectionName}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 text-sm text-slate-500 whitespace-nowrap">
                        {ev.timestamp}
                      </span>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
