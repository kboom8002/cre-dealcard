"use client";

import React from "react";
import Link from "next/link";
import { EditorOutreachTab } from "@/components/magazine-editor/EditorOutreachTab";
import { EditorAnalyticsTab } from "@/components/magazine-editor/EditorAnalyticsTab";
import { MAGAZINE_SEND_DAY_LABEL } from "@/lib/magazine/schedule-labels";
import { getSiteOrigin } from "@/lib/kakao/share";
import { resolvePublicBaseUrl } from "@/lib/magazine/share-urls";
import { computeMeaningfulReplyMetrics } from "@/domain/magazine/buyer-temperature";
import {
  readScopedWorkspaceJson,
  writeScopedWorkspaceJson,
} from "@/lib/workspace/storage-namespace";
import type { OfflineReplyEntry } from "../_hooks/useNewsletterPublishAndDispatch";
import {
  NewsletterDeliveryReceiptsPanel,
  type DeliveryReceiptRowItem,
  type DistributionSummaryRowItem,
} from "./NewsletterDeliveryReceiptsPanel";

function offlineReplyStorageKey(editionId?: string | null, issueDateStr?: string): string {
  const scope = (editionId ?? "").trim() || (issueDateStr ?? "").trim() || "draft";
  return `newsletter-offline-replies::${scope}`;
}

export interface NewsletterHistoryStepPanelProps {
  queuedBadgeLabel?: string;
  historyReceipts: DeliveryReceiptRowItem[];
  historyDistributions: DistributionSummaryRowItem[];
  historyLoading: boolean;
  historyError: string | null;
  cancellingSchedule: boolean;
  onRefreshHistory: () => void;
  onCancelSchedule: () => void;
  insightsTab: "subscribers" | "analytics";
  onChangeInsightsTab: (next: "subscribers" | "analytics") => void;
  brokerSlug: string;
  brokerName: string;
  sendDisabled: boolean;
  issueDateStr: string;
  editionId?: string | null;
  editionLabel?: string | null;
  isPublished?: boolean;
  headline: string;
  deals: Array<{ id: string; title: string }>;
  deliveredRecipientIds?: string[];
  meaningfulReplierIds?: string[];
  meaningfulUniqueReplierCount?: number;
  meaningfulReplyEventCount?: number;
  receiptsStatus?: "ok" | "unavailable";
  historyScope?: "edition" | "all";
  onToggleHistoryScope?: () => void;
  initialOfflineInquiryCount?: number;
  onIncrementOfflineInquiry?: () => void;
  offlineReplies?: OfflineReplyEntry[];
  onLogOfflineReply?: (input: {
    clientName: string;
    channel: "phone" | "kakao";
    note: string;
    clientRequestId?: string;
  }) => Promise<OfflineReplyEntry | void> | void;
}

export function NewsletterHistoryStepPanel({
  queuedBadgeLabel = "⏳ 발송 대기",
  historyReceipts,
  historyDistributions,
  historyLoading,
  historyError,
  cancellingSchedule,
  onRefreshHistory,
  onCancelSchedule,
  insightsTab,
  onChangeInsightsTab,
  brokerSlug,
  brokerName,
  sendDisabled,
  issueDateStr,
  editionId,
  editionLabel,
  isPublished = false,
  headline,
  deals,
  deliveredRecipientIds = [],
  meaningfulReplierIds = [],
  meaningfulUniqueReplierCount,
  meaningfulReplyEventCount,
  receiptsStatus = "ok",
  historyScope = "edition",
  onToggleHistoryScope,
  initialOfflineInquiryCount = 0,
  onIncrementOfflineInquiry,
  offlineReplies = [],
  onLogOfflineReply,
}: NewsletterHistoryStepPanelProps) {
  const storageKey = React.useMemo(
    () => offlineReplyStorageKey(editionId, issueDateStr),
    [editionId, issueDateStr],
  );
  const scopeUid = brokerSlug?.trim() || null;

  const [localReplies, setLocalReplies] = React.useState<OfflineReplyEntry[]>(() => {
    if (typeof window === "undefined") return [];
    const saved = readScopedWorkspaceJson<OfflineReplyEntry[]>(storageKey, scopeUid, []);
    return Array.isArray(saved) ? saved : [];
  });
  const [replyClientName, setReplyClientName] = React.useState<string>("");
  const [replyChannel, setReplyChannel] = React.useState<"phone" | "kakao">("phone");
  const [replyNote, setReplyNote] = React.useState<string>("");

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = readScopedWorkspaceJson<OfflineReplyEntry[]>(storageKey, scopeUid, []);
    setLocalReplies(Array.isArray(saved) ? saved : []);
  }, [storageKey, scopeUid]);

  const mergedReplies = React.useMemo(() => {
    const byKey = new Map<string, OfflineReplyEntry>();
    const seenClientReqIds = new Set<string>();
    const scopedEditionId = (editionId ?? "").trim();

    const matchesScope = (item: OfflineReplyEntry): boolean => {
      if (historyScope !== "edition" || !scopedEditionId) return true;
      if (!item.editionId) return false;
      return item.editionId === scopedEditionId;
    };

    for (const item of offlineReplies) {
      if (!item || typeof item.id !== "string" || !matchesScope(item)) continue;
      if (item.clientRequestId) {
        if (seenClientReqIds.has(item.clientRequestId)) continue;
        seenClientReqIds.add(item.clientRequestId);
      }
      byKey.set(item.id, item);
    }

    for (const item of localReplies) {
      if (!item || typeof item.id !== "string" || byKey.has(item.id) || !matchesScope(item)) {
        continue;
      }
      if (item.clientRequestId && seenClientReqIds.has(item.clientRequestId)) {
        continue;
      }
      const hasServerTwin = offlineReplies.some(
        (srv) =>
          matchesScope(srv) &&
          ((item.clientRequestId && srv.clientRequestId === item.clientRequestId) ||
            (srv.clientKey === item.clientKey &&
              srv.channel === item.channel &&
              srv.note === item.note &&
              Math.abs(Date.parse(srv.loggedAt) - Date.parse(item.loggedAt)) < 15_000)),
      );
      if (!hasServerTwin) {
        if (item.clientRequestId) seenClientReqIds.add(item.clientRequestId);
        byKey.set(item.id, item);
      }
    }
    return Array.from(byKey.values()).sort((a, b) =>
      b.loggedAt.localeCompare(a.loggedAt),
    );
  }, [offlineReplies, localReplies, editionId, historyScope]);

  const offlineActivityCount =
    mergedReplies.length > 0 ? mergedReplies.length : initialOfflineInquiryCount;
  const offlineUniqueClientCount = React.useMemo(() => {
    if (mergedReplies.length === 0) return initialOfflineInquiryCount;
    return new Set(
      mergedReplies
        .filter((r) => Boolean(r.clientKey))
        .map((r) => `${r.editionId ?? (editionId?.trim() || "draft")}::${r.clientKey}`),
    ).size;
  }, [mergedReplies, initialOfflineInquiryCount, editionId]);

  const handleAddOfflineReply = () => {
    const cleanName = replyClientName.trim() || "구독 고객";
    const clientKey = cleanName.toLowerCase().replace(/\s+/g, " ");
    const clientRequestId = `off-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const entry: OfflineReplyEntry = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      editionId: editionId ?? null,
      clientKey,
      clientName: cleanName,
      channel: replyChannel,
      note: replyNote.trim(),
      loggedAt: new Date().toISOString(),
      clientRequestId,
    };
    const nextLocal = [entry, ...localReplies];
    setLocalReplies(nextLocal);
    try {
      if (typeof window !== "undefined") {
        writeScopedWorkspaceJson(storageKey, scopeUid, nextLocal);
      }
    } catch {
      // ignore storage errors
    }
    setReplyClientName("");
    setReplyNote("");
    onIncrementOfflineInquiry?.();
    void onLogOfflineReply?.({
      clientName: cleanName,
      channel: replyChannel,
      note: entry.note,
      clientRequestId,
    });
  };

  const replyMetrics = React.useMemo(
    () =>
      computeMeaningfulReplyMetrics({
        deliveredRecipientIds,
        meaningfulReplierIds,
        offlineInquiryCount: offlineUniqueClientCount,
      }),
    [deliveredRecipientIds, meaningfulReplierIds, offlineUniqueClientCount],
  );
  const displayUniqueRepliers =
    typeof meaningfulUniqueReplierCount === "number"
      ? meaningfulUniqueReplierCount
      : replyMetrics.uniqueMeaningfulRepliers;
  const displayReplyEventCount =
    typeof meaningfulReplyEventCount === "number"
      ? meaningfulReplyEventCount
      : meaningfulReplierIds.length;
  const displayReplyRatePct =
    replyMetrics.uniqueDelivered > 0
      ? Math.round((displayUniqueRepliers / replyMetrics.uniqueDelivered) * 1000) / 10
      : 0;

  const inboxHandoffHref = React.useMemo(() => {
    if (editionId?.trim() || editionLabel?.trim() || headline.trim()) {
      const qs = new URLSearchParams({ filter: "newsletter" });
      if (editionId?.trim()) qs.set("editionId", editionId.trim());
      const resolvedLabel = (editionLabel || headline).trim();
      if (resolvedLabel) qs.set("editionLabel", resolvedLabel);
      return `/broker/w/inbox?${qs.toString()}`;
    }
    if (deals.length === 1 && deals[0]?.id) {
      return `/broker/w/inbox?buildingId=${encodeURIComponent(deals[0].id)}`;
    }
    return "/broker/w/inbox?filter=newsletter";
  }, [deals, editionId, editionLabel, headline]);

  return (
    <div
      id="newsletter-panel-history"
      role="tabpanel"
      aria-labelledby="newsletter-tab-history"
      className="space-y-5"
    >
      <section
        data-testid="edition-followup-section"
        aria-label="이번 호 후속 대응"
        className="space-y-4 rounded-2xl border border-blue-200 bg-blue-50/40 p-4 max-w-full min-w-0 overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h2 className="text-base font-extrabold text-slate-900">
              1. 이번 호 후속 대응
            </h2>
            <span className="rounded-full border border-blue-200 bg-white px-2.5 py-0.5 text-sm font-bold text-[#1D4ED8]">
              {editionLabel ? `${editionLabel} 기준` : "현재 호 기준"}
            </span>
          </div>
          <Link
            href={inboxHandoffHref}
            data-testid="newsletter-handoff-inbox-link"
            className="inline-flex min-h-[44px] max-w-full items-center justify-center rounded-xl border border-[#1D4ED8]/30 bg-white px-3.5 py-2 text-sm font-bold text-[#1D4ED8] hover:bg-blue-50 transition break-keep text-center"
          >
            💬 이 부동산뉴스 구독·열람 고객 소통함에서 보기 →
          </Link>
        </div>

        {/* 이메일 수신확인형 발송·열람 내역 + T18 고유 수신자 기준 유효 회신율 */}
        <div
          data-testid="meaningful-reply-metrics-card"
          className="rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-2xs space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-extrabold text-slate-900">
                  고유 수신자 기준 유효 회신율
                </h3>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-sm font-bold text-slate-700">
                  {historyScope === "edition" ? "현재 호 기준" : "전체 호 합산"}
                </span>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-sm font-bold text-slate-600">
                  Apple MPP 단순 오픈 착시 분리
                </span>
              </div>
              <p
                data-testid="meaningful-reply-metrics-summary"
                className="text-sm text-slate-700 tabular-nums"
              >
                {historyLoading
                  ? "발송·유효 회신 집계를 불러오는 중입니다…"
                  : historyError
                    ? "집계 조회에 실패했어요. 아래 새로고침을 눌러 다시 확인해 주세요."
                    : historyScope === "edition" &&
                        (!editionId ||
                          (!isPublished &&
                            historyReceipts.length === 0 &&
                            replyMetrics.uniqueDelivered === 0))
                      ? `미발송 상태 · 발송 후 정상 도달 대비 회신율이 집계됩니다. · 오프라인 전화·카톡 답장 활동 ${offlineActivityCount}건 (고유 고객 ${replyMetrics.offlineInquiryCount}명)`
                      : replyMetrics.uniqueDelivered === 0
                        ? `정상 도달 0명 (분모 0명 · 발송 대기 중이거나 도달 기록 없음) · 오프라인 전화·카톡 답장 활동 ${offlineActivityCount}건 (고유 고객 ${replyMetrics.offlineInquiryCount}명)`
                        : `정상 도달 ${replyMetrics.uniqueDelivered}명 중 고유 회신 ${displayUniqueRepliers}명 (${displayReplyRatePct}%${displayUniqueRepliers === 0 ? " · 확인됨" : ""})${displayReplyEventCount > 0 ? ` · 유효 회신 활동 ${displayReplyEventCount}건` : ""} · 오프라인 전화·카톡 답장 활동 ${offlineActivityCount}건 (고유 고객 ${replyMetrics.offlineInquiryCount}명)`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onToggleHistoryScope && (
                <button
                  type="button"
                  data-testid="toggle-history-scope-btn"
                  onClick={onToggleHistoryScope}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  {historyScope === "edition" ? "전체 호 이력 보기" : "현재 호 이력만 보기"}
                </button>
              )}
            </div>
          </div>

          <div
            data-testid="offline-reply-form-grid"
            className="flex flex-col gap-2 border-t border-slate-100 pt-3 min-w-0 max-w-full"
          >
            <div className="flex flex-wrap sm:flex-nowrap items-stretch gap-2 min-w-0">
              <input
                type="text"
                data-testid="offline-reply-client-input"
                aria-label="응답 고객명"
                value={replyClientName}
                onChange={(e) => setReplyClientName(e.target.value)}
                placeholder="고객명 (예: 김대표)"
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 placeholder:text-slate-500"
              />
              <select
                data-testid="offline-reply-channel-select"
                aria-label="응답 채널"
                value={replyChannel}
                onChange={(e) =>
                  setReplyChannel(e.target.value === "kakao" ? "kakao" : "phone")
                }
                className="min-h-[44px] shrink-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900"
              >
                <option value="phone">전화</option>
                <option value="kakao">카톡</option>
              </select>
            </div>
            <div className="flex flex-wrap sm:flex-nowrap items-stretch gap-2 min-w-0">
              <input
                type="text"
                data-testid="offline-reply-note-input"
                aria-label="통화·카톡 메모"
                value={replyNote}
                onChange={(e) => setReplyNote(e.target.value)}
                placeholder="메모 (예: 매수가 문의, 다음 주 미팅)"
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 placeholder:text-slate-500"
              />
              <button
                type="button"
                data-testid="increment-offline-inquiry-btn"
                onClick={handleAddOfflineReply}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-extrabold text-slate-900 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
              >
                + 전화·카톡 답장 기록
              </button>
            </div>
          </div>

          {mergedReplies.length > 0 && (
            <ul
              data-testid="offline-reply-log-list"
              className="space-y-1.5 border-t border-slate-100 pt-2.5"
            >
              {mergedReplies.slice(0, 6).map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm text-slate-800"
                >
                  <span className="font-bold">
                    [{item.channel === "kakao" ? "카톡" : "전화"}] {item.clientName}
                    {item.note ? ` · ${item.note}` : ""}
                  </span>
                  <span className="text-sm text-slate-500 tabular-nums">
                    {item.loggedAt.slice(0, 10)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {receiptsStatus === "unavailable" && (
          <div
            data-testid="delivery-receipts-unavailable-banner"
            role="status"
            className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm font-semibold text-amber-900"
          >
            수신·열람 로그 조회가 일시적으로 불안정합니다. 집계 요약만 우선 표시하며, 잠시 후 새로고침으로 다시 확인해 주세요.
          </div>
        )}

        <NewsletterDeliveryReceiptsPanel
          receipts={historyReceipts}
          distributions={historyDistributions}
          loading={historyLoading}
          error={historyError}
          cancellingSchedule={cancellingSchedule}
          queuedBadgeLabel={queuedBadgeLabel}
          onRefresh={onRefreshHistory}
          onCancelSchedule={onCancelSchedule}
        />
      </section>

      {/* 2. 전체 구독자 관리 · 매물 속보 (전역 채널) */}
      <section
        data-testid="global-subscriber-management-section"
        aria-label="전체 구독자 관리 및 매물 속보"
        className="rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xs space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-extrabold text-slate-900">
                2. 전체 구독자 관리 · 매물 속보
              </h2>
              <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-sm font-bold text-slate-700">
                전체 호 공통 · 전역 관리
              </span>
            </div>
            <p className="text-sm text-slate-600 mt-1">
              현재 호 후속 대응과 분리된 전체 구독자 명단 등록·긴급 매물 속보 발송 공간입니다.
            </p>
          </div>
        </div>
        <div
          role="tablist"
          aria-label="구독자 및 발행 성과 보기 전환"
          className="flex gap-2 rounded-xl bg-slate-100 p-1"
        >
          {(
            [
              { key: "subscribers" as const, label: "구독자 관리" },
              { key: "analytics" as const, label: "발행 성과 요약" },
            ] as const
          ).map((sub) => (
            <button
              key={sub.key}
              type="button"
              role="tab"
              data-testid={`history-subtab-${sub.key}`}
              aria-selected={insightsTab === sub.key}
              onClick={() => onChangeInsightsTab(sub.key)}
              className={`flex-1 min-h-[44px] rounded-lg px-3 py-2 text-sm font-extrabold transition cursor-pointer ${
                insightsTab === sub.key
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {sub.label}
            </button>
          ))}
        </div>

        {insightsTab === "subscribers" ? (
          <EditorOutreachTab
            brokerSlug={brokerSlug || "me"}
            brokerName={brokerName || "공인중개사"}
            baseUrl={resolvePublicBaseUrl() ?? getSiteOrigin()}
            sendDayLabel={MAGAZINE_SEND_DAY_LABEL}
            sendDisabled={sendDisabled}
            editionDate={issueDateStr}
            shareTitle={headline}
            deals={deals}
          />
        ) : (
          <EditorAnalyticsTab brokerDisplayName={brokerName || null} />
        )}
      </section>
    </div>
  );
}
