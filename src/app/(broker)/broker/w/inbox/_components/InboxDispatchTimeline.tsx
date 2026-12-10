"use client";

import React from "react";
import { formatListDate } from "@/lib/workspace/list-date";
import {
  type InboxThreadItem,
  formatDispatchChannelLabel,
  formatDispatchStatusBadge,
} from "./inbox-types";

export interface InboxDispatchTimelineProps {
  thread: InboxThreadItem;
  callNote: string;
  busyAction: string | null;
  onCallNoteChange: (next: string) => void;
  onSaveCallNote: () => void;
}

type ActivityFilterKind = "all" | "send" | "view" | "memo";

export function InboxDispatchTimeline({
  thread,
  callNote,
  busyAction,
  onCallNoteChange,
  onSaveCallNote,
}: InboxDispatchTimelineProps) {
  const [activityFilter, setActivityFilter] = React.useState<ActivityFilterKind>("all");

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
      className="space-y-4 rounded-[10px] border border-[#CBD5E1] bg-white p-4 shadow-2xs"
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

      <div>
        <label
          htmlFor="inbox-call-note-input"
          className="mb-1.5 block text-sm font-bold text-[#334155]"
        >
          ✍️ 통화 · 상담 메모 남기기
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="inbox-call-note-input"
            data-testid="inbox-call-note-input"
            data-v4-input="true"
            type="text"
            value={callNote}
            onChange={(e) => onCallNoteChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onSaveCallNote();
              }
            }}
            placeholder="예: 금주 금요일 오후 현장 답사 희망"
            className="min-h-[48px] flex-1 min-w-0 rounded-md border border-[#94A3B8] bg-white px-3.5 py-2 text-base font-medium text-[#1D1D1F] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 focus:outline-none"
          />
          <button
            type="button"
            data-testid="save-call-note-btn"
            disabled={Boolean(busyAction)}
            onClick={onSaveCallNote}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center rounded-md border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] px-4 py-2 text-sm font-bold text-[#0F172A] shadow-2xs disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            메모 저장
          </button>
        </div>
      </div>

      {/* 통합 활동 타임라인 필터 */}
      <div className="border-t border-[#E2E8F0] pt-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-[#1D1D1F]">
            🕒 이 고객과 주고받은 기록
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
            <h4 className="text-sm font-bold text-[#334155]">자료 발송 내역</h4>
            {dispatchHistory.length === 0 ? (
              <p className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-3 text-sm text-[#515154]">
                아직 발송·복사 내역이 없습니다. 이메일 발송이나 카톡 문구·링크 복사 시 이곳에 기록됩니다.
              </p>
            ) : (
              <ul className="space-y-2" data-testid="inbox-dispatch-history-list">
                {dispatchHistory.map((item) => {
                  const channelLabel = formatDispatchChannelLabel(item.channel);
                  const statusBadge = formatDispatchStatusBadge(item.status);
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
            <h4 className="text-sm font-bold text-[#334155]">열람 및 상담 기록</h4>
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
                  <p className="mt-0.5 text-sm text-[#515154]">
                    자료 발송이나 통화 메모를 남기면 시간순으로 기록됩니다.
                  </p>
                </li>
              ) : (
                filteredEvents.map((ev) => (
                  <li
                    key={ev.id}
                    className="flex items-start justify-between gap-2.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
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
                ))
              )}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
