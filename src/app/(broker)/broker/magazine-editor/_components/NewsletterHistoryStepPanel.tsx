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
  NewsletterDeliveryReceiptsPanel,
  type DeliveryReceiptRowItem,
  type DistributionSummaryRowItem,
} from "./NewsletterDeliveryReceiptsPanel";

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
  headline: string;
  deals: Array<{ id: string; title: string }>;
  deliveredRecipientIds?: string[];
  meaningfulReplierIds?: string[];
  initialOfflineInquiryCount?: number;
  onIncrementOfflineInquiry?: () => void;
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
  headline,
  deals,
  deliveredRecipientIds = [],
  meaningfulReplierIds = [],
  initialOfflineInquiryCount = 0,
  onIncrementOfflineInquiry,
}: NewsletterHistoryStepPanelProps) {
  const [offlineCount, setOfflineCount] = React.useState<number>(initialOfflineInquiryCount);
  const replyMetrics = React.useMemo(
    () =>
      computeMeaningfulReplyMetrics({
        deliveredRecipientIds,
        meaningfulReplierIds,
        offlineInquiryCount: offlineCount,
      }),
    [deliveredRecipientIds, meaningfulReplierIds, offlineCount],
  );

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
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-blue-200 bg-blue-50/75 px-4 py-3">
        <p className="text-sm font-bold text-[#1E3A8A]">
          이번 호에서 추천한 매물을 보거나 구독 중인 고객을 바로 확인해 보세요.
        </p>
        <Link
          href={inboxHandoffHref}
          data-testid="newsletter-handoff-inbox-link"
          className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#1D4ED8]/30 bg-white px-3.5 py-2 text-sm font-bold text-[#1D4ED8] hover:bg-blue-50 transition whitespace-nowrap"
        >
          💬 이 소식지 구독·열람 고객 소통함에서 보기 →
        </Link>
      </div>
      {/* 1. 이메일 수신확인형 발송·열람 내역 + T18 고유 수신자 기준 유효 회신율 */}
      <section
        data-testid="meaningful-reply-metrics-card"
        className="rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-2xs flex flex-wrap items-center justify-between gap-3"
      >
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-extrabold text-slate-900">
              고유 수신자 기준 유효 회신율
            </h3>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">
              Apple MPP 단순 오픈 착시 분리
            </span>
          </div>
          <p className="text-xs text-slate-700 tabular-nums">
            정상 도달 {replyMetrics.uniqueDelivered}명 중 고유 회신 {replyMetrics.uniqueMeaningfulRepliers}명 ({replyMetrics.meaningfulReplyRatePct}%) · 오프라인 전화·카톡 답장 {replyMetrics.offlineInquiryCount}건
          </p>
        </div>
        <button
          type="button"
          data-testid="increment-offline-inquiry-btn"
          onClick={() => {
            setOfflineCount((c) => c + 1);
            onIncrementOfflineInquiry?.();
          }}
          className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-extrabold text-slate-900 hover:bg-slate-100 cursor-pointer"
        >
          + 전화·카톡 답장 기록 (+1)
        </button>
      </section>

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

      {/* 2. 구독자 관리 · 발행 성과 요약 인라인 탭 */}
      <section
        aria-label="구독자 관리 및 발행 성과"
        className="rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xs space-y-4"
      >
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
