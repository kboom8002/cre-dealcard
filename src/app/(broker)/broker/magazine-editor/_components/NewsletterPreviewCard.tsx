"use client";

import React, { useState } from "react";
import { Building2 } from "lucide-react";
import { KoreanSafeText } from "@/components/common/KoreanSafeText";
import {
  PreviewEditableUnit,
  PreviewInlineEditableText,
  type PreviewLifecycleState,
} from "@/components/workspace/preview-sync";
import { evaluateNewsletterIssueConfidence } from "@/domain/editorial/grounding-confidence";
import { postFlywheelInlineSignal } from "@/lib/flywheel/client-signal";
import type { RevisionFeedbackTag } from "@/lib/flywheel/scrub-revision-diff";
import type { AssignableDealItem } from "@/components/magazine-editor/DealSlotAssigner";
import { AxiosGlassIssueCard } from "@/components/magazine/AxiosGlassIssueCard";
import { MarketDataStripBox } from "@/components/magazine/MarketDataStripBox";
import { MonthlyGlassStatCard } from "@/components/magazine/MonthlyGlassStatCard";
import type { MarketDataStripV12 } from "@/domain/magazine/v11/market-data-strip";
import type { OutlinkHeadlineV115 } from "@/domain/magazine/v11/types";
import { resolveCanonicalPublisherDisplay } from "@/domain/magazine/news-channels";
import {
  MONTHLY_REGION_PRESETS,
  type MonthlyRegionKey,
} from "@/domain/magazine/monthly-stats-charts";
import {
  buildMonthlyDashboard,
  deriveDashboardRowsFromIssues,
} from "@/domain/magazine/monthly-dashboard";
import {
  AXIOS_SUBTITLE_MAX_CHARS,
  formatAxiosCardTitle,
  formatAxiosIssueSubtitle,
  formatShortIssueSource,
  parseMarketBriefingBullets,
  preserveOrFormatAxiosBrief,
} from "@/domain/magazine/issue-clustering";
import {
  NEWS_CHANNEL_MAP,
  type NewsChannelId,
} from "@/domain/magazine/news-channels";
import {
  formatReaderMarketStatusLabel,
  type AxiosUnitIssue,
  type MarketTemperature,
  type MonthlyRegionalChart,
} from "@/domain/magazine/types";
import type { NewsletterCadence } from "@/lib/magazine/newsletter-cadence";
import { parseIssueDate } from "@/lib/magazine/kst";
import {
  formatDotDate,
  resolveEditionPublicDateAndHeader,
} from "@/lib/magazine/edition-public-date";
import { resolveCanonicalDealSummary } from "@/lib/deal-card/canonical-summary";
import { normalizeDealQuadCellV9 } from "@/domain/magazine/visual-budget-v9";
import { findUnitNumberDivergence } from "@/lib/magazine/issue-reconcile";

export interface NewsletterPreviewCardProps {
  previewLifecycle: PreviewLifecycleState;
  activeUnitId: string | null;
  onFocusEditorUnit: (unitId: string) => void;
  yearMonthLabel: string;
  editionLabel?: string | null;
  issueDate?: string | null;
  publishedAt?: string | null;
  scheduledForIso?: string | null;
  marketTemp: MarketTemperature | null;
  showMarketTempBadge?: boolean;
  headline: string;
  brokerName: string;
  brokerRepresentativeName?: string;
  brokerOffice: string;
  brokerPhone: string;
  brokerRegNumber?: string;
  brokerOfficeAddress?: string;
  cadence: NewsletterCadence;
  monthlyRegion: MonthlyRegionKey;
  monthlyCharts: MonthlyRegionalChart[];
  marketDataStrip?: MarketDataStripV12 | null;
  outlinkHeadlines?: OutlinkHeadlineV115[];
  formattedPreviewBriefing: string;
  unitIssues: AxiosUnitIssue[];
  selectedDeals: AssignableDealItem[];
  dealComments: Record<string, string>;
  audienceRole?: "buyer" | "owner";
  collapseSecondaryChart?: boolean;
  scopeBadgeLabel?: string | null;
  isSectionEnabled: (id: string) => boolean;
  editionEntityId?: string | null;
  onInlineChangeHeadline?: (nextHeadline: string) => void;
  onInlineChangeBriefing?: (nextBriefing: string) => void;
  onInlineUpdateIssue?: (idx: number, patch: Partial<AxiosUnitIssue>) => void;
}

export function NewsletterPreviewCard({
  previewLifecycle,
  activeUnitId,
  onFocusEditorUnit,
  yearMonthLabel,
  editionLabel,
  issueDate,
  publishedAt,
  scheduledForIso = null,
  marketTemp,
  showMarketTempBadge = false,
  headline,
  brokerName,
  brokerRepresentativeName,
  brokerOffice,
  brokerPhone,
  brokerRegNumber,
  brokerOfficeAddress,
  cadence,
  monthlyRegion,
  monthlyCharts,
  marketDataStrip = null,
  outlinkHeadlines = [],
  formattedPreviewBriefing,
  unitIssues,
  selectedDeals,
  dealComments,
  audienceRole = "buyer",
  collapseSecondaryChart = false,
  scopeBadgeLabel = null,
  isSectionEnabled,
  editionEntityId = null,
  onInlineChangeHeadline,
  onInlineChangeBriefing,
  onInlineUpdateIssue,
}: NewsletterPreviewCardProps) {
  const [ackedSlotKeys, setAckedSlotKeys] = useState<string[]>([]);
  const entityKey = editionEntityId || `draft-${cadence}-${monthlyRegion}`;
  const markSlotAcked = (slotKey: string) => {
    setAckedSlotKeys((prev) => (prev.includes(slotKey) ? prev : [...prev, slotKey]));
  };
  const isPublishedPreview =
    Boolean(publishedAt) ||
    previewLifecycle === "published_clean" ||
    previewLifecycle === "published_dirty";
  const resolvedDateHeader = resolveEditionPublicDateAndHeader({
    cadence,
    editionLabel: editionLabel ?? yearMonthLabel,
    issueDate,
    publishedAt,
  });
  const rawDateStr = resolvedDateHeader.publishedKstDate || resolvedDateHeader.canonicalUrlDate;
  const dotDate = formatDotDate(rawDateStr);
  const parsedDraftDate = rawDateStr ? parseIssueDate(rawDateStr) : null;
  const draftKoreanDate = parsedDraftDate
    ? `${parsedDraftDate.getUTCMonth() + 1}월 ${parsedDraftDate.getUTCDate()}일(${["일", "월", "화", "수", "목", "금", "토"][parsedDraftDate.getUTCDay()]})`
    : dotDate;
  const scheduledKstBadge = (() => {
    if (!scheduledForIso) return null;
    const d = new Date(scheduledForIso);
    if (Number.isNaN(d.getTime())) return null;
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
      return scheduledForIso.slice(0, 16);
    }
  })();
  const issueBadgeLabel = yearMonthLabel.trim()
    ? dotDate
      ? isPublishedPreview
        ? scheduledKstBadge
          ? `${yearMonthLabel.trim()} · ${dotDate} · ${scheduledKstBadge} 발송 예약`
          : `${yearMonthLabel.trim()} · ${dotDate}`
        : scheduledKstBadge
          ? `${yearMonthLabel.trim()} · ${scheduledKstBadge} 예약 확정`
          : `${yearMonthLabel.trim()} · 기준일 ${draftKoreanDate}`
      : isPublishedPreview
        ? yearMonthLabel.trim()
        : `${yearMonthLabel.trim()} · 작성 중`
    : resolvedDateHeader.displayDateLabel;

  return (
    <article
      aria-label="실시간 뉴스레터 미리보기"
      className={`rounded-2xl bg-white p-5 shadow-2xs space-y-5 transition-opacity ${
        previewLifecycle === "pre_generation"
          ? "border-2 border-dashed border-slate-300 opacity-80"
          : "border border-slate-200"
      }`}
    >
      <header className="border-b border-slate-200 pb-4 space-y-3">
        <PreviewEditableUnit
          unitId="nl-unit-issue-meta"
          label="호수 및 주기"
          isActive={activeUnitId === "nl-unit-issue-meta"}
          onActivate={onFocusEditorUnit}
          className="rounded-xl px-2.5 pt-3.5 pb-2 -mx-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              data-testid="preview-ad-disclosure"
              className="rounded-md bg-[#0F172A] px-2.5 py-1 text-sm font-extrabold text-white"
            >
              부동산뉴스 · {issueBadgeLabel}
            </span>
            {scopeBadgeLabel && (
              <span
                data-testid="preview-scope-badge"
                className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-sm font-bold text-slate-700"
              >
                {scopeBadgeLabel}
              </span>
            )}
            {showMarketTempBadge && marketTemp && (
              <span className="rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-sm font-bold text-slate-800">
                시장 분위기: {formatReaderMarketStatusLabel(marketTemp)}
              </span>
            )}
          </div>
        </PreviewEditableUnit>

        <PreviewEditableUnit
          unitId="nl-unit-cover"
          label="미리보기 대표 헤드라인"
          isActive={activeUnitId === "nl-unit-cover"}
          onActivate={onFocusEditorUnit}
          className="rounded-xl px-2.5 pt-3.5 pb-2 -mx-2.5"
        >
          <h2
            data-single-line-title="true"
            className="break-keep text-balance leading-snug text-xl font-extrabold text-slate-900"
          >
            {onInlineChangeHeadline ? (
              <PreviewInlineEditableText
                value={headline.trim()}
                singleLine
                maxLength={80}
                placeholder="(표지 제목 입력 전)"
                ariaLabel="표지 제목"
                testId="nl-inline-cover-headline"
                onCommit={(nextVal, m) => {
                  onInlineChangeHeadline(nextVal);
                  postFlywheelInlineSignal({
                    surface: "newsletter",
                    entityId: entityKey,
                    slotKey: "cover.headline",
                    beforeText: m.beforeBaseline,
                    afterText: nextVal,
                    editOrigin: "inline_preview",
                    cadenceOrPosture: cadence,
                    regionKey: monthlyRegion,
                  });
                }}
              >
                {headline.trim() ? (
                  <KoreanSafeText text={headline.trim()} />
                ) : (
                  <span className="text-base font-semibold text-slate-400">
                    (표지 제목 입력 전)
                  </span>
                )}
              </PreviewInlineEditableText>
            ) : headline.trim() ? (
              headline.includes(", ") ? (
                (() => {
                  const parts = headline.trim().split(/,\s+/);
                  return (
                    <>
                      {parts.map((part, pIdx) => {
                        const isLast = pIdx === parts.length - 1;
                        return (
                          <React.Fragment key={pIdx}>
                            <KoreanSafeText text={isLast ? part : `${part},`} />
                            {!isLast && (
                              <>
                                {" "}
                                <wbr />
                              </>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </>
                  );
                })()
              ) : (
                <KoreanSafeText text={headline.trim()} />
              )
            ) : (
              <span className="text-base font-semibold text-slate-400">
                (표지 제목 입력 전)
              </span>
            )}
          </h2>
        </PreviewEditableUnit>

        {brokerName && (
          <p className="text-sm font-bold text-slate-600">
            작성 중개사:{" "}
            {brokerName.trim() === "중개사"
              ? "담당 공인중개사"
              : brokerName.trim()}
          </p>
        )}
      </header>

      {isSectionEnabled("field_note") &&
        formattedPreviewBriefing.trim().length > 0 && (() => {
          const parsedBriefing = parseMarketBriefingBullets(formattedPreviewBriefing);
          const showAsBullets =
            parsedBriefing.isBulleted || parsedBriefing.items.length > 1;
          return (
            <PreviewEditableUnit
              as="section"
              testId="preview-market-briefing-section"
              unitId="nl-unit-briefing"
              label="시장 브리핑"
              isActive={activeUnitId === "nl-unit-briefing"}
              onActivate={onFocusEditorUnit}
              className="rounded-xl px-2.5 pt-2 pb-2 -mx-2.5"
            >
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-base font-medium text-slate-800 leading-relaxed">
                {showAsBullets ? (
                  <ul
                    data-testid="preview-market-briefing-bullets"
                    className="list-none m-0 p-0 space-y-2"
                  >
                    {parsedBriefing.items.map((item, bIdx) => (
                      <li key={bIdx} className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="font-extrabold text-[#1D4ED8] shrink-0"
                        >
                          •
                        </span>
                        <span className="break-keep flex-1 min-w-0">
                          {onInlineChangeBriefing ? (
                            <PreviewInlineEditableText
                              value={item}
                              singleLine
                              maxLength={140}
                              ariaLabel={`시장 브리핑 ${bIdx + 1}번째 줄`}
                              testId={`nl-inline-briefing-bullet-${bIdx}`}
                              onCommit={(nextVal, m) => {
                                const nextItems = parsedBriefing.items.map((it, i) =>
                                  i === bIdx ? nextVal : it,
                                );
                                const joined = nextItems.map((it) => `• ${it}`).join("\n");
                                onInlineChangeBriefing(joined);
                                postFlywheelInlineSignal({
                                  surface: "newsletter",
                                  entityId: entityKey,
                                  slotKey: `briefing.${bIdx}`,
                                  beforeText: m.beforeBaseline,
                                  afterText: nextVal,
                                  editOrigin: "inline_preview",
                                  cadenceOrPosture: cadence,
                                  regionKey: monthlyRegion,
                                });
                              }}
                            >
                              <KoreanSafeText text={item} />
                            </PreviewInlineEditableText>
                          ) : (
                            <KoreanSafeText text={item} />
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : onInlineChangeBriefing ? (
                  <PreviewInlineEditableText
                    as="div"
                    value={formattedPreviewBriefing.trim()}
                    maxLength={400}
                    ariaLabel="시장 브리핑"
                    testId="nl-inline-briefing-plain"
                    displayClassName="whitespace-pre-line break-keep"
                    onCommit={(nextVal, m) => {
                      onInlineChangeBriefing(nextVal);
                      postFlywheelInlineSignal({
                        surface: "newsletter",
                        entityId: entityKey,
                        slotKey: "briefing",
                        beforeText: m.beforeBaseline,
                        afterText: nextVal,
                        editOrigin: "inline_preview",
                        cadenceOrPosture: cadence,
                        regionKey: monthlyRegion,
                      });
                    }}
                  >
                    <KoreanSafeText text={formattedPreviewBriefing.trim()} />
                  </PreviewInlineEditableText>
                ) : (
                  <p className="whitespace-pre-line break-keep">
                    <KoreanSafeText text={formattedPreviewBriefing.trim()} />
                  </p>
                )}
              </div>
            </PreviewEditableUnit>
          );
        })()}

      {cadence === "monthly" && isSectionEnabled("market_data") && monthlyCharts.length > 0 && (
        <section
          data-testid="preview-monthly-stats-section"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-base font-extrabold text-slate-900 whitespace-nowrap">
              {monthlyCharts.every((c) => c.sourceMode === "reference_benchmark")
                ? monthlyCharts.length >= 2
                  ? "이달의 참고 지표 2선"
                  : "이달의 참고 지표"
                : monthlyCharts.some((c) => c.sourceMode === "reference_benchmark") &&
                    monthlyCharts.some((c) => c.sourceMode === "public_db")
                  ? "이달의 시장 통계 · 참고 지표 (카드별 출처 분리)"
                  : monthlyCharts.length >= 2
                    ? "이달의 주요 시장 통계 2선"
                    : "이달의 주요 시장 통계"}
            </h3>
            <span className="text-sm font-bold text-slate-600 whitespace-nowrap">
              {monthlyCharts.some((c) => c.regionLabel === "서울 공통")
                ? `${MONTHLY_REGION_PRESETS.find((p) => p.key === monthlyRegion)?.shortLabel ?? "강남·서초"} · 서울 공통`
                : `${MONTHLY_REGION_PRESETS.find((p) => p.key === monthlyRegion)?.shortLabel ?? "강남·서초"} 기준`}
            </span>
          </div>
          <div className="pt-2.5 space-y-3.5">
            {monthlyCharts.slice(0, 2).map((chart, idx) => {
              const cardNode = (
                <PreviewEditableUnit
                  key={chart.id || idx}
                  unitId={`nl-unit-stats-${idx}`}
                  label={`주요 통계 그래픽 ${idx + 1}번`}
                  isActive={activeUnitId === `nl-unit-stats-${idx}`}
                  onActivate={onFocusEditorUnit}
                  className="rounded-2xl"
                >
                  <MonthlyGlassStatCard
                    index={idx}
                    chart={chart}
                    size="preview"
                    audienceRole={audienceRole}
                    previousInsightText={idx > 0 ? monthlyCharts[idx - 1]?.buyerImplication : undefined}
                    cardTestId={`preview-monthly-chart-card-${idx}`}
                    sourceTestId={`preview-monthly-chart-source-${idx}`}
                  />
                </PreviewEditableUnit>
              );
              if (collapseSecondaryChart && idx === 1) {
                const cleanSecondaryTitle = String(chart.title || "")
                  .replace(/기업\s*신규\s*대출금리\s*vs\s*기준금리\s*비교/g, "기업 대출금리와 기준금리")
                  .replace(/\s*\((?:0-?기점\s*비례축|\d+(?:\.\d+)?~\d+(?:\.\d+)?%?\s*축)\)/g, "")
                  .trim();
                const compactHint = chart.highlightMetric?.value
                  ? ` (${chart.highlightMetric.value})`
                  : "";
                return (
                  <details
                    key={chart.id || idx}
                    data-testid="preview-monthly-secondary-accordion"
                    className="rounded-2xl border border-slate-300 bg-slate-50/90 px-3.5 py-3"
                  >
                    <summary className="cursor-pointer font-extrabold text-slate-900 break-keep">
                      <KoreanSafeText text={`추가 참고 지표 펼쳐보기 · ${cleanSecondaryTitle}${compactHint}`} />
                    </summary>
                    <div className="pt-3">{cardNode}</div>
                  </details>
                );
              }
              return cardNode;
            })}
          </div>
          {(() => {
            const dash = buildMonthlyDashboard({
              flowSummary: formattedPreviewBriefing || headline,
              rowsByCategory: deriveDashboardRowsFromIssues({
                issues: unitIssues,
                monthlyCharts,
              }),
            });
            if (!dash.checklistRows || dash.checklistRows.length === 0) return null;
            const activeRows = dash.checklistRows.filter((r) => r.status !== "소식 없음");
            if (activeRows.length === 0) return null;
            return (
              <div
                data-testid="preview-monthly-dashboard-checklist"
                className="rounded-2xl border border-slate-300 bg-white p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-extrabold text-slate-900">
                    이달의 분야별 점검
                  </h4>
                </div>
                <ul className="divide-y divide-slate-200 text-sm">
                  {activeRows.map((row) => {
                    const cleanLabel =
                      row.categoryLabel.match(/^\[([^\]]+)\]/)?.[1]?.trim() || row.categoryLabel;
                    const cleanSummaryText = String(row.summaryText || "")
                      .replace(/기업\s*신규\s*대출금리\s*vs\s*기준금리\s*비교/g, "기업 대출금리와 기준금리")
                      .replace(/\s*\((?:0-?기점\s*비례축|\d+(?:\.\d+)?~\d+(?:\.\d+)?%?\s*축)\)/g, "")
                      .trim();
                    return (
                      <li key={row.categoryCode} className="py-2 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-extrabold text-slate-900 whitespace-nowrap">{cleanLabel}</span>
                          <span className="shrink-0 whitespace-nowrap rounded-full border border-slate-300 bg-slate-50 px-2.5 py-0.5 text-sm font-bold text-slate-900">
                            {row.status}
                          </span>
                        </div>
                        {row.metricValue && (
                          <p className="text-sm font-bold text-slate-800 break-keep">
                            <KoreanSafeText text={row.metricValue} />
                          </p>
                        )}
                        <p className="text-slate-700 break-keep leading-relaxed">
                          <KoreanSafeText text={cleanSummaryText} />
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })()}
        </section>
      )}

      {isSectionEnabled("news_curation") && unitIssues.length > 0 && (
        <section
          data-testid="preview-axios-postit-section"
          className="space-y-3"
        >
          <div className="pt-2 space-y-4">
            {unitIssues.slice(0, 5).map((issue, idx) => {
              const chMeta =
                issue.channel && NEWS_CHANNEL_MAP[issue.channel as NewsChannelId]
                  ? NEWS_CHANNEL_MAP[issue.channel as NewsChannelId]
                  : NEWS_CHANNEL_MAP.real_estate;
              const resolvedChannel = chMeta.id === "all" ? "real_estate" : chMeta.id;
              const isV115 = Boolean(issue.v115);
              const cleanTitle = isV115 ? issue.title : (formatAxiosCardTitle(issue.title) || issue.title);
              const cleanBrief = isV115
                ? issue.v115!.zoneABody
                : preserveOrFormatAxiosBrief(issue.brief, {
                    title: cleanTitle,
                    channel: resolvedChannel,
                  });
              const primaryCardText = `${cleanTitle} ${cleanBrief}`.trim();
              const cleanSubtitleRaw = issue.subtitle
                ? formatAxiosIssueSubtitle(
                    issue.subtitle,
                    cleanTitle,
                    AXIOS_SUBTITLE_MAX_CHARS,
                    cleanBrief,
                  ) || undefined
                : undefined;
              const cleanSubtitle =
                cleanSubtitleRaw &&
                findUnitNumberDivergence(primaryCardText, cleanSubtitleRaw).length === 0
                  ? cleanSubtitleRaw
                  : undefined;
              const cleanBullets = Array.isArray(issue.bullets)
                ? issue.bullets.filter(
                    (b) => findUnitNumberDivergence(primaryCardText, String(b ?? "")).length === 0,
                  )
                : undefined;
              const shortSource = formatShortIssueSource({
                sources: issue.sources,
                url: issue.url,
              });
              const confSlotKey = `card.${idx}`;
              const confEval = onInlineUpdateIssue
                ? evaluateNewsletterIssueConfidence(issue, {
                    slotKey: confSlotKey,
                    acknowledgedSlotKeys: ackedSlotKeys,
                  })
                : null;
              return (
                <PreviewEditableUnit
                  key={issue.id || idx}
                  unitId={`nl-unit-issue-${idx}`}
                  label={`${chMeta.shortLabel} 이슈 수정`}
                  isActive={activeUnitId === `nl-unit-issue-${idx}`}
                  onActivate={onFocusEditorUnit}
                  className="rounded-2xl"
                >
                  <ul className="list-none m-0 p-0">
                    <AxiosGlassIssueCard
                      index={idx}
                      tone={issue.memoTone}
                      title={cleanTitle}
                      subtitle={cleanSubtitle}
                      bullets={cleanBullets}
                      brief={cleanBrief}
                      size="preview"
                      audienceRole={audienceRole}
                      channelEmoji={chMeta.emoji}
                      channelLabel={
                        chMeta.shortLabel || NEWS_CHANNEL_MAP.real_estate.shortLabel
                      }
                      source={shortSource}
                      cardTestId={`preview-postit-card-${idx}`}
                      titleTestId={`preview-postit-title-${idx}`}
                      briefTestId={`preview-postit-brief-${idx}`}
                      titleAs="h4"
                      v115={issue.v115}
                      confidenceSlotKey={confSlotKey}
                      confidenceAttentionLabel={confEval?.attentionLabel ?? null}
                      onAcknowledgeConfidence={(slotK, feedbackTag: RevisionFeedbackTag | undefined) => {
                        markSlotAcked(slotK);
                        postFlywheelInlineSignal({
                          surface: "newsletter",
                          entityId: entityKey,
                          slotKey: `${slotK}.body`,
                          confidencePct: confEval?.confidencePct ?? 75,
                          reasons: confEval?.reasons ?? [],
                          beforeText: cleanBrief,
                          afterText: cleanBrief,
                          feedbackTag: feedbackTag ?? null,
                          editOrigin: "confidence_ack",
                          cadenceOrPosture: cadence,
                          regionKey: monthlyRegion,
                        });
                      }}
                      onInlineEditIssue={
                        onInlineUpdateIssue
                          ? (field, nextVal, m) => {
                              markSlotAcked(confSlotKey);
                              if (field === "title") {
                                onInlineUpdateIssue(idx, { title: nextVal });
                              } else if (field === "subtitle") {
                                onInlineUpdateIssue(idx, { subtitle: nextVal });
                              } else if (field === "point" && issue.v115) {
                                onInlineUpdateIssue(idx, {
                                  v115: { ...issue.v115, zoneBPoint: nextVal },
                                });
                              } else if (issue.v115) {
                                onInlineUpdateIssue(idx, {
                                  v115: { ...issue.v115, zoneABody: nextVal },
                                });
                              } else {
                                onInlineUpdateIssue(idx, { brief: nextVal });
                              }
                              postFlywheelInlineSignal({
                                surface: "newsletter",
                                entityId: entityKey,
                                slotKey: `card.${idx}.${field}`,
                                confidencePct: confEval?.confidencePct ?? 85,
                                reasons: confEval?.reasons ?? [],
                                beforeText: m.beforeBaseline,
                                afterText: nextVal,
                                editOrigin: "inline_preview",
                                cadenceOrPosture: cadence,
                                regionKey: monthlyRegion,
                              });
                            }
                          : undefined
                      }
                    />
                  </ul>
                </PreviewEditableUnit>
              );
            })}
          </div>
        </section>
      )}

      {marketDataStrip && <MarketDataStripBox strip={marketDataStrip} />}

      {Array.isArray(outlinkHeadlines) && outlinkHeadlines.length > 0 && (
        <section
          data-testid="preview-outlink-headlines"
          aria-label="함께 볼 주요 언론 보도"
          className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-800"
        >
          <p className="mb-1.5 text-sm font-extrabold text-slate-900">
            함께 볼 주요 언론 보도
          </p>
          <ul className="divide-y divide-slate-100 text-sm">
            {outlinkHeadlines
              .filter((item) => item && item.title && /^https?:\/\//i.test(String(item.url ?? "")))
              .slice(0, 3)
              .map((item, idx) => (
                <li key={`${item.url}-${idx}`}>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-[44px] items-center justify-between gap-2 py-1.5 text-slate-800 hover:text-sky-900"
                  >
                    <span className="min-w-0 flex-1 font-medium leading-snug break-keep">
                      <span className="mr-1.5 font-extrabold text-slate-900">
                        [{resolveCanonicalPublisherDisplay(item.publisher, item.url) || item.publisher}]
                      </span>
                      {item.title}
                    </span>
                    <span aria-hidden="true" className="shrink-0 text-sm font-bold text-sky-800">
                      원문 ↗
                    </span>
                  </a>
                </li>
              ))}
          </ul>
        </section>
      )}

      {isSectionEnabled("featured_deals") && selectedDeals.length > 0 && (
        <section
          data-testid="preview-featured-deals-section"
          className="rounded-xl space-y-3 pt-3.5 pb-2"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-extrabold text-slate-900">
              {audienceRole === "owner" ? "인근 매물 참고" : "추천 매물"}
            </h3>
            <span className="text-sm font-bold text-slate-600">
              {selectedDeals.length}건
            </span>
          </div>
          <ul className="pt-2 space-y-4">
              {selectedDeals.map((deal) => {
                const quadRegion =
                  (deal.areaSignal && deal.areaSignal.trim()) ||
                  (deal.address && deal.address !== "주소 미입력" ? deal.address : "서울 주요권역");
                const rawAreaLabel = String(deal.areaLabel || "").trim();
                const isExactPyung =
                  /^\s*(?:연면적|대지)?\s*\d[\d,]*(?:\.\d+)?\s*평\s*$/.test(rawAreaLabel) &&
                  !/~|이상|미만|대/.test(rawAreaLabel);
                const safeAreaBand = isExactPyung
                  ? (() => {
                      const num = Number(rawAreaLabel.replace(/[^0-9.]/g, ""));
                      if (!Number.isFinite(num) || num <= 0) return "규모 상세확인";
                      if (num >= 1000) return `${Math.floor(num / 1000) * 1000}평 이상`;
                      if (num >= 100) return `${Math.floor(num / 100) * 100}평대`;
                      return `${Math.floor(num / 50) * 50}평대`;
                    })()
                  : rawAreaLabel;
                const summary = resolveCanonicalDealSummary({
                  region: quadRegion,
                  assetType: deal.assetType,
                  explicitAreaLabel: safeAreaBand,
                });
                const quadUse = normalizeDealQuadCellV9("usage", summary.use, true);
                const quadArea =
                  summary.areaLabel && summary.areaLabel !== "규모 상세확인"
                    ? summary.areaLabel
                    : "면적 확인 중";
                const quadPrice =
                  (deal.priceBand && deal.priceBand.trim()) ||
                  (deal.price && deal.price !== "-" ? deal.price : "가격 협의");
                return (
                  <li key={deal.id}>
                    <PreviewEditableUnit
                      unitId={`nl-unit-deal-${deal.id}`}
                      label={`${deal.title} 추천글`}
                      isActive={activeUnitId === `nl-unit-deal-${deal.id}`}
                      onActivate={onFocusEditorUnit}
                      className="block rounded-2xl"
                    >
                      <div className="overflow-hidden rounded-2xl border-2 border-amber-300 bg-white">
                        <div
                          data-testid={`preview-deal-blind-grid-${deal.id}`}
                          data-theme-lock="dark"
                          className="nl-deal-quad-grid grid grid-cols-2 grid-rows-2 bg-[#0F172A] text-white"
                        >
                          <div data-testid="deal-quad-cell" className="nl-deal-quad-cell flex items-center justify-center border-b border-r border-slate-400/25 px-3 py-2 text-center">
                            <span data-testid="deal-quad-value" className="line-clamp-1 text-sm font-extrabold text-slate-50">
                              {quadRegion}
                            </span>
                          </div>
                          <div data-testid="deal-quad-cell" className="nl-deal-quad-cell flex items-center justify-center border-b border-slate-400/25 px-3 py-2 text-center">
                            <span data-testid="deal-quad-value" className="line-clamp-1 text-sm font-extrabold text-sky-300">
                              {quadUse}
                            </span>
                          </div>
                          <div data-testid="deal-quad-cell" className="nl-deal-quad-cell flex items-center justify-center border-r border-slate-400/25 px-3 py-2 text-center">
                            <span data-testid="deal-quad-value" className="line-clamp-1 text-sm font-extrabold text-slate-200">
                              {quadArea}
                            </span>
                          </div>
                          <div data-testid="deal-quad-cell" className="nl-deal-quad-cell flex items-center justify-center px-3 py-2 text-center">
                            <span data-testid="deal-quad-value" className="line-clamp-1 text-sm font-extrabold text-amber-400">
                              {quadPrice}
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-col gap-2 bg-amber-50/90 px-3.5 py-2.5 border-t border-amber-200">
                          <p className="nl-deal-comment min-w-0 break-keep text-sm font-bold leading-snug text-slate-900">
                            <KoreanSafeText
                              text={
                                dealComments[deal.id]?.trim() ||
                                (deal.yield && deal.yield !== "-" && !String(deal.yield).includes("NaN")
                                  ? `실투자 수익률 ${deal.yield} · 딜카드에서 세부 특징 확인`
                                  : "핵심 상권 매물 · 딜카드에서 세부 특징 확인")
                              }
                            />
                          </p>
                          <span className="self-end shrink-0 rounded-lg bg-amber-500 px-2.5 py-1 text-sm font-extrabold text-slate-950">
                            {audienceRole === "owner"
                              ? "사례 보기"
                              : deal.hasIm === true
                                ? "IM · 딜카드"
                                : "딜카드 보기"}
                          </span>
                        </div>
                      </div>
                    </PreviewEditableUnit>
                  </li>
                );
              })}
            </ul>
        </section>
      )}

      <PreviewEditableUnit
        as="section"
        testId="preview-broker-contact-section"
        unitId="nl-unit-broker"
        label="담당 중개사 정보"
        isActive={activeUnitId === "nl-unit-broker"}
        onActivate={onFocusEditorUnit}
        className="rounded-2xl border border-slate-200 bg-slate-50/90 p-4 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-extrabold text-slate-900 break-keep">
                {brokerRepresentativeName?.trim() &&
                brokerRepresentativeName.trim() !== brokerName.trim()
                  ? `대표 ${brokerRepresentativeName.trim()} · 담당 ${brokerName.trim() || "공인중개사"}`
                  : brokerName.trim() || "담당 공인중개사"}
              </h3>
              <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-sm font-bold text-blue-900">
                전화 문의
              </span>
            </div>
            {brokerOffice.trim() && (
              <p className="text-sm font-bold text-slate-700">
                {brokerOffice.trim()}
              </p>
            )}
            {(brokerRegNumber?.trim() || brokerOfficeAddress?.trim()) && (
              <p className="text-sm font-medium text-slate-500 break-keep">
                {[brokerRegNumber?.trim(), brokerOfficeAddress?.trim()]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {brokerPhone.trim() && (
              <span className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-extrabold text-emerald-900">
                전화 {brokerPhone.trim()}
              </span>
            )}
            <span className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-800">
              부동산뉴스 받아보기
            </span>
          </div>
        </div>
        {selectedDeals.length > 0 && (
          <p className="text-sm font-medium text-slate-600 leading-relaxed break-keep">
            {audienceRole === "owner"
              ? "보유 건물 임대·세무 현황이나 시세·임대차 비교 자료가 필요하시면 위 연락처로 문의해 주세요."
              : "추천 매물 상세 자료(IM) 열람이나 매수·임대·자산관리 상담이 필요하시면 위 연락처로 문의해 주세요."}
          </p>
        )}
        <p
          data-testid="preview-statutory-footer"
          className="border-t border-slate-200/80 pt-2 text-sm leading-snug text-slate-500 break-keep"
        >
          {selectedDeals.length > 0
            ? "(광고) 본 추천 매물은 구독 고객 대상 주소 보호 요약 안내이며, 상세 소재지·면적·사용승인일 등 법정 명시사항은 IM 열람 시 제공됩니다 · 수신거부는 작성 중개사 연락처로 요청하실 수 있습니다."
            : "(광고) 중개사무소에서 보내드리는 부동산뉴스입니다 · 시황 정보 제공용 · 수신거부 및 문의는 위 연락처로 요청하실 수 있습니다."}
        </p>
      </PreviewEditableUnit>

      {previewLifecycle === "pre_generation" && (
        <div
          data-testid="preview-sample-framing-banner"
          className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-bold text-slate-700"
        >
          기본 예시 구성 · 제목을 입력하면 내 뉴스레터로 전환됩니다
        </div>
      )}
    </article>
  );
}
