"use client";

import React, { useRef, useState } from "react";
import { Sparkles, ArrowUp, ArrowDown, RefreshCw, Palette, Newspaper } from "lucide-react";
import type { AxiosUnitIssue, PostItTone } from "@/domain/magazine/types";
import {
  AXIOS_BRIEF_MAX_CHARS,
  AXIOS_TITLE_MAX_CHARS,
  ISSUE_CARD_COUNT,
  charLength,
  POST_IT_TONES,
  POST_IT_TONE_META,
  clusterArticlesIntoFiveIssues,
  formatAxiosCardTitle,
  formatAxiosTwoLineBrief,
  formatShortIssueSource,
} from "@/domain/magazine/issue-clustering";
import {
  CURATED_CHANNEL_POOL,
  NEWS_CHANNELS,
  NEWS_CHANNEL_MAP,
  inferCreArticleSentiment,
  isCreRelevantArticle,
  resolveNewsChannel,
  type NewsChannelId,
  type NewsPoolItem,
  type NewsletterToneStance,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";

const CURATED_FALLBACK_ID_SET = new Set(CURATED_CHANNEL_POOL.map((item) => item.id));
const CURATED_FALLBACK_TITLE_SET = new Set(
  CURATED_CHANNEL_POOL.flatMap((item) =>
    [item.title, item.cardTitle]
      .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
      .map((t) => t.replace(/^\[.*?\]\s*/, "").trim()),
  ),
);

const EDITOR_BRIEF_MAX_CHARS = 360;

type IssueProvenanceKind = "live" | "curated_example" | "manual_unverified";

function classifyIssueProvenance(issue: AxiosUnitIssue): IssueProvenanceKind {
  const id = typeof issue.id === "string" ? issue.id.trim() : "";
  const normTitle =
    typeof issue.title === "string" ? issue.title.replace(/^\[.*?\]\s*/, "").trim() : "";
  if (
    issue.isCuratedFallback === true ||
    (id && (CURATED_FALLBACK_ID_SET.has(id) || /^curated-/i.test(id))) ||
    Boolean(normTitle && CURATED_FALLBACK_TITLE_SET.has(normTitle))
  ) {
    return "curated_example";
  }
  const hasValidUrl =
    typeof issue.url === "string" && /^https?:\/\//i.test(issue.url.trim());
  const hasPublishedAt = Boolean(
    (typeof issue.publishedAt === "string" && issue.publishedAt.trim().length > 0) ||
      (typeof issue.publishedAtYmd === "string" && issue.publishedAtYmd.trim().length > 0),
  );
  if (hasValidUrl && hasPublishedAt) {
    return "live";
  }
  return "manual_unverified";
}

function summarizeIssuesProvenance(issues: readonly AxiosUnitIssue[]): {
  kind: "live" | "sourced" | "curated_example" | "manual_unverified" | "mixed";
  label: string;
  liveCount: number;
  sourcedCount: number;
  curatedCount: number;
  manualCount: number;
} {
  let liveCount = 0;
  let sourcedCount = 0;
  let curatedCount = 0;
  let manualCount = 0;
  for (const iss of issues) {
    const k = classifyIssueProvenance(iss);
    if (k === "live") liveCount += 1;
    else if (k === "curated_example") curatedCount += 1;
    else if (formatShortIssueSource({ sources: iss.sources, url: iss.url })) sourcedCount += 1;
    else manualCount += 1;
  }
  if (issues.length > 0 && curatedCount === issues.length) {
    return { kind: "curated_example", label: "참고 예시", liveCount, sourcedCount, curatedCount, manualCount };
  }
  if (issues.length > 0 && liveCount === issues.length) {
    return { kind: "live", label: "실시간 수집", liveCount, sourcedCount, curatedCount, manualCount };
  }
  if (issues.length > 0 && sourcedCount === issues.length) {
    return { kind: "sourced", label: "출처 확인됨", liveCount, sourcedCount, curatedCount, manualCount };
  }
  if (issues.length > 0 && liveCount === 0 && curatedCount === 0 && sourcedCount === 0) {
    return {
      kind: "manual_unverified",
      label: "수기 · 출처 미확인",
      liveCount,
      sourcedCount,
      curatedCount,
      manualCount,
    };
  }
  const parts: string[] = [];
  if (liveCount > 0) parts.push(`실시간 ${liveCount}건`);
  if (sourcedCount > 0) parts.push(`출처 확인 ${sourcedCount}건`);
  if (manualCount + curatedCount > 0) parts.push(`미확인 ${manualCount + curatedCount}건`);
  return {
    kind: liveCount > 0 ? "mixed" : sourcedCount > 0 ? "sourced" : "manual_unverified",
    label: parts.join(" · ") || "수기 · 출처 미확인",
    liveCount,
    sourcedCount,
    curatedCount,
    manualCount,
  };
}
import { editorToast } from "@/components/magazine-editor/editor-toaster";
import {
  findUnitNumberDivergence,
  reconcileManualIssueEdit,
} from "@/lib/magazine/issue-reconcile";

export interface AxiosIssuesEditorPanelProps {
  unitIssues: AxiosUnitIssue[];
  onChangeUnitIssues: (next: AxiosUnitIssue[]) => void;
  newsPool: NewsPoolItem[];
  cadenceLabel?: string;
  preferredRegions?: readonly string[];
  preferredChannels?: readonly SpecificNewsChannelId[];
  dealTitles?: readonly string[];
  toneStance?: NewsletterToneStance;
  onAiClusterIssues?: () => Promise<void> | void;
  isAiClustering?: boolean;
  onRefreshLiveChannel?: (channel: NewsChannelId) => void;
  canUndoRecluster?: boolean;
  onUndoRecluster?: () => void;
  onOpenPreferences?: () => void;
  activeIssueIndex?: number;
  onChangeActiveIssueIndex?: (idx: number) => void;
}

export function AxiosIssuesEditorPanel({
  unitIssues,
  onChangeUnitIssues,
  newsPool,
  cadenceLabel = "이번 호",
  preferredRegions,
  preferredChannels,
  dealTitles,
  toneStance = "neutral",
  onAiClusterIssues,
  isAiClustering = false,
  onRefreshLiveChannel,
  canUndoRecluster = false,
  onUndoRecluster,
  onOpenPreferences,
  activeIssueIndex = 0,
  onChangeActiveIssueIndex,
}: AxiosIssuesEditorPanelProps) {
  const [swappingIndex, setSwappingIndex] = useState<number | null>(null);
  const [expandedToolsIdx, setExpandedToolsIdx] = useState<number | null>(null);
  const [headerToolsExpanded, setHeaderToolsExpanded] = useState<boolean>(false);
  const [openSubtitleMap, setOpenSubtitleMap] = useState<Record<number, boolean>>({});
  const [channelFilter, setChannelFilter] = useState<NewsChannelId>("all");
  const [isRefreshingLive, setIsRefreshingLive] = useState(false);
  const replaceSeqRef = useRef(0);

  const handleRefreshAllLive = async () => {
    if (isRefreshingLive) return;
    setIsRefreshingLive(true);
    try {
      await Promise.resolve(onRefreshLiveChannel?.("all"));
    } finally {
      setIsRefreshingLive(false);
    }
  };

  // 실제 상태(unitIssues)와 화면 표시를 1:1 일치시켜 미저장 유령 카드 발생을 원천 차단한다
  const issues: AxiosUnitIssue[] = unitIssues.slice(0, ISSUE_CARD_COUNT);
  const provenanceSummary = summarizeIssuesProvenance(issues);

  const handleSeedInitialIssues = () => {
    const clustered = clusterArticlesIntoFiveIssues(newsPool, {
      preferredRegions,
      preferredChannels,
      dealKeywords: dealTitles,
      toneStance,
    });
    onChangeUnitIssues(clustered);
    editorToast.success(`핵심 시장 이슈 ${clustered.length}선을 채웠습니다.`);
  };

  const handleUpdateIssue = (idx: number, patch: Partial<AxiosUnitIssue>) => {
    const next = issues.map((item, i) =>
      i === idx ? reconcileManualIssueEdit(item, patch) : item,
    );
    onChangeUnitIssues(next);
  };

  const handleMoveIssue = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= issues.length) return;
    const next = [...issues];
    const temp = next[idx];
    next[idx] = next[targetIdx];
    next[targetIdx] = temp;
    onChangeUnitIssues(next);
  };

  const handleReclusterAll = async () => {
    if (onAiClusterIssues) {
      await onAiClusterIssues();
      return;
    }
    const reclustered = clusterArticlesIntoFiveIssues(newsPool, {
      preferredRegions,
      preferredChannels,
      dealKeywords: dealTitles,
      toneStance,
    });
    onChangeUnitIssues(reclustered);
    editorToast.success(
      `AI가 내 권역·관심 분야 기반으로 핵심 시장 이슈 ${reclustered.length}선을 재구성했습니다.`,
    );
  };

  const handleReplaceSingleIssue = (idx: number, item: NewsPoolItem) => {
    const ch = resolveNewsChannel(item);
    const currentTone = issues[idx]?.memoTone ?? POST_IT_TONES[idx % POST_IT_TONES.length];
    replaceSeqRef.current += 1;
    const resolvedSentiment = inferCreArticleSentiment({
      title: item.title,
      summary: item.summary,
      sentiment: item.sentiment,
    });
    const replacement: AxiosUnitIssue = {
      id: String(item.id ?? `issue-${idx + 1}-${replaceSeqRef.current}`),
      title: formatAxiosCardTitle(item.cardTitle || item.title),
      brief: formatAxiosTwoLineBrief(item.cardBrief || item.summary, {
        title: formatAxiosCardTitle(item.cardTitle || item.title),
        channel: ch,
      }),
      memoTone: currentTone,
      channel: ch,
      topic: item.topic || ch,
      sentiment: resolvedSentiment,
      sources: item.source ? [item.source] : [NEWS_CHANNEL_MAP[ch]?.shortLabel ?? "시장 브리핑"],
      ...(item.url ? { url: item.url } : {}),
      ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}),
      articleCount: 1,
    };
    const next =
      issues.length > idx
        ? issues.map((iss, i) => (i === idx ? replacement : iss))
        : [...issues, replacement];
    onChangeUnitIssues(next);
    setSwappingIndex(null);
    editorToast.success("이슈 카드를 교체했습니다.");
  };

  const toneAffinityScore = (item: NewsPoolItem) => {
    const s = inferCreArticleSentiment(item);
    if (toneStance === "negative") return s === "bearish" ? 2 : s === "neutral" ? 1 : 0;
    if (toneStance === "neutral") return s === "neutral" ? 2 : 1;
    return s === "bullish" ? 2 : s === "neutral" ? 1 : 0;
  };

  const candidatePool = newsPool
    .filter((n) => {
      if (!isCreRelevantArticle(n)) return false;
      if (channelFilter === "all") return true;
      return resolveNewsChannel(n) === channelFilter;
    })
    .sort((a, b) => toneAffinityScore(b) - toneAffinityScore(a));

  return (
    <div data-testid="axios-issues-editor-panel" className="space-y-4">
      {/* 상단 설명 & 1-Click AI 재구성 바 */}
      <div className="rounded-[10px] border border-[#CBD5E1] bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Newspaper className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
              <h2 className="text-base font-bold text-[#1D1D1F]">
                {cadenceLabel} 핵심 이슈 브리핑
              </h2>
              <span className="rounded bg-[#F1F5F9] border border-[#CBD5E1] px-2 py-0.5 text-sm font-bold text-[#334155] whitespace-nowrap">
                {issues.length > 0 ? `${issues.length}건` : "미작성"}
              </span>
              {issues.length > 0 && (
                <span
                  data-testid="axios-source-freshness-badge"
                  className={
                    provenanceSummary.kind === "curated_example"
                      ? "rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-sm font-bold text-amber-900 whitespace-nowrap"
                      : provenanceSummary.kind === "live"
                        ? "rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-sm font-bold text-[#047857] whitespace-nowrap"
                        : provenanceSummary.kind === "sourced"
                          ? "rounded bg-sky-50 border border-sky-200 px-2 py-0.5 text-sm font-bold text-sky-800 whitespace-nowrap"
                          : "rounded bg-slate-100 border border-slate-300 px-2 py-0.5 text-sm font-bold text-slate-800 whitespace-nowrap"
                  }
                >
                  {provenanceSummary.label}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="toggle-axios-tools-btn"
              aria-expanded={headerToolsExpanded}
              onClick={() => setHeaderToolsExpanded((prev) => !prev)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] px-3 py-1.5 text-sm font-bold text-[#334155] transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>{headerToolsExpanded ? "보조 도구 접기 ▴" : "새로고침·AI 도구 ▾"}</span>
            </button>
            <div
              className={
                headerToolsExpanded || isAiClustering || isRefreshingLive
                  ? "flex flex-wrap items-center gap-1.5 shrink-0"
                  : "hidden"
              }
            >
            <button
              type="button"
              data-testid="refresh-live-news-btn"
              disabled={isRefreshingLive}
              onClick={() => void handleRefreshAllLive()}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] disabled:opacity-60 px-3 py-1.5 text-sm font-bold text-[#334155] transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 text-[#515154] ${isRefreshingLive ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>{isRefreshingLive ? "뉴스 불러오는 중..." : "최신 뉴스 새로고침"}</span>
            </button>
            {onOpenPreferences && (
              <button
                type="button"
                data-testid="open-broker-prefs-from-issues-btn"
                onClick={onOpenPreferences}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] px-3 py-1.5 text-sm font-bold text-[#334155] transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>맞춤 상권·분야 변경</span>
              </button>
            )}
            {canUndoRecluster && onUndoRecluster && (
              <button
                type="button"
                data-testid="undo-recluster-issues-btn"
                onClick={onUndoRecluster}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 px-3 py-1.5 text-sm font-bold text-amber-950 transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>이전 이슈 복원</span>
              </button>
            )}
            <button
              type="button"
              data-testid="recluster-five-issues-btn"
              disabled={isAiClustering}
              onClick={() => void handleReclusterAll()}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-md bg-[#1E293B] hover:bg-[#1D1D1F] disabled:opacity-50 px-3.5 py-2 text-sm font-bold text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-white/90" aria-hidden="true" />
              <span>
                {isAiClustering
                  ? "AI 맞춤 이슈 생성 중..."
                  : `AI로 이슈 ${issues.length > 0 ? `${issues.length}선` : "목록"} 다시 고르기`}
              </span>
            </button>
            </div>
          </div>
        </div>
      </div>

      {/* 참고 예시 풀 단독 사용 시 정직한 출처 고지 배지 */}
      {issues.length > 0 && provenanceSummary.kind === "curated_example" && (
        <div
          data-testid="axios-fallback-pool-notice"
          role="status"
          className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm font-medium text-amber-950"
        >
          참고 예시 카드(실시간 기사 아님)가 표시 중입니다. 상단 &lsquo;최신 뉴스 새로고침&rsquo;을 눌러 실시간 기사를 불러오거나 직접 수정해 주세요.
        </div>
      )}

      {/* 핵심 이슈 카드 편집 리스트 또는 빈 상태 안내 */}
      {issues.length === 0 ? (
        <div
          data-testid="axios-issues-empty-state"
          className="rounded-[10px] border border-dashed border-[#94A3B8] bg-[#F8FAFC] p-5 text-center space-y-3"
        >
          <p className="text-base font-bold text-[#1D1D1F]">
            아직 등록된 핵심 시장 이슈가 없습니다
          </p>
          <p className="text-sm font-medium text-[#515154]">
            내 권역·관심 분야 기사를 바탕으로 핵심 이슈를 바로 채워 넣습니다.
          </p>
          <button
            type="button"
            data-testid="seed-five-issues-empty-btn"
            onClick={handleSeedInitialIssues}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-md bg-[#1E293B] hover:bg-[#1D1D1F] px-4 py-2 text-sm font-bold text-white transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            <span>핵심 이슈 자동 채우기</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {issues.map((issue, idx) => {
            const toneMeta = POST_IT_TONE_META[issue.memoTone] ?? POST_IT_TONE_META.amber;
            const isSwapping = swappingIndex === idx;
            const isToolsOpen = expandedToolsIdx === idx || isSwapping;
            const hasV115 = Boolean(issue.v115);
            const effectiveTitleMax = hasV115 ? 56 : AXIOS_TITLE_MAX_CHARS;
            const activeBodyValue = hasV115 ? issue.v115!.zoneABody : issue.brief;
            const activePointValue = hasV115 ? issue.v115!.zoneBPoint : "";
            const titleLen = charLength(issue.title);
            const briefLen = charLength(activeBodyValue);
            const titleOver = titleLen > effectiveTitleMax;
            const briefOver = briefLen > AXIOS_BRIEF_MAX_CHARS;
            const channelForIssue = resolveNewsChannel({
              title: issue.title,
              summary: issue.brief,
              channel: issue.channel,
            });
            const shortSource = formatShortIssueSource({
              sources: issue.sources,
              url: issue.url,
            });
            const cardProvenance = classifyIssueProvenance(issue);
            const safeIssueUrl =
              typeof issue.url === "string" && /^https?:\/\//i.test(issue.url.trim())
                ? issue.url.trim()
                : null;

            return (
              <div
                key={`${issue.id}-${idx}`}
                data-testid={`axios-issue-card-editor-${idx}`}
                data-active-issue={idx === activeIssueIndex ? "true" : "false"}
                onFocusCapture={() => onChangeActiveIssueIndex?.(idx)}
                style={{
                  borderLeftColor: toneMeta.accentBar,
                }}
                className={`rounded-lg border border-l-[3px] bg-[#F8FAFC] p-3.5 transition-all space-y-2.5 ${
                  idx === activeIssueIndex
                    ? "border-[#1D4ED8] ring-1 ring-[#1D4ED8]/20"
                    : "border-[#CBD5E1]"
                }`}
              >
                {/* 카드 상단 메타 바: 이슈 분야 선택 배지 + 짧은 출처 + 보조 도구 접기/펼치기 */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="이슈 분야 선택"
                      data-testid={`axios-issue-channel-${idx}`}
                      data-v4-input="true"
                      value={channelForIssue}
                      onChange={(e) =>
                        handleUpdateIssue(idx, {
                          channel: e.target.value as SpecificNewsChannelId,
                        })
                      }
                      className="min-h-[44px] rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-sm font-bold text-[#1D1D1F] cursor-pointer focus:border-[#1D4ED8] focus:outline-none"
                    >
                      {NEWS_CHANNELS.filter((ch) => ch.id !== "all").map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          {ch.emoji} {ch.shortLabel}
                        </option>
                      ))}
                    </select>
                    {shortSource && (
                      <span
                        data-testid={`axios-editor-issue-source-${idx}`}
                        className="inline-flex items-center rounded border border-[#CBD5E1] bg-white px-2 py-0.5 text-sm font-medium text-[#515154]"
                      >
                        {shortSource}
                      </span>
                    )}
                    <span
                      data-testid={`axios-editor-issue-provenance-${idx}`}
                      className={`inline-flex items-center rounded border px-2 py-0.5 text-sm font-bold ${
                        cardProvenance === "live"
                          ? "border-emerald-200 bg-emerald-50 text-[#047857]"
                          : cardProvenance === "curated_example"
                            ? "border-amber-200 bg-amber-50 text-amber-900"
                            : shortSource
                              ? "border-sky-200 bg-sky-50 text-sky-800"
                              : "border-slate-300 bg-slate-100 text-slate-700"
                      }`}
                    >
                      {cardProvenance === "live"
                        ? "실시간 수집"
                        : cardProvenance === "curated_example"
                          ? "참고 예시"
                          : shortSource
                            ? "출처 확인됨"
                            : "수기 · 출처 미확인"}
                    </span>
                    {safeIssueUrl && (
                      <a
                        href={safeIssueUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid={`axios-editor-issue-link-${idx}`}
                        className="inline-flex min-h-[36px] items-center rounded border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-sm font-bold text-[#1D4ED8] hover:bg-blue-100"
                      >
                        원문 열기 ↗
                      </a>
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid={`toggle-issue-tools-${idx}`}
                    aria-expanded={isToolsOpen}
                    onClick={() => {
                      if (isToolsOpen) {
                        setExpandedToolsIdx(null);
                        if (isSwapping) setSwappingIndex(null);
                      } else {
                        setExpandedToolsIdx(idx);
                      }
                    }}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] px-3 py-1.5 text-sm font-bold text-[#334155] cursor-pointer"
                  >
                    <span>{isToolsOpen ? "색상·순서·교체 ▴" : "색상·순서·교체 ▾"}</span>
                  </button>
                </div>

                {/* 보조 도구 모음 (접기 시 hidden 클래스로 DOM 보존) */}
                <div
                  className={
                    isToolsOpen
                      ? "flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#CBD5E1] bg-white p-2.5"
                      : "hidden"
                  }
                >
                  <div
                    role="group"
                    aria-label="카드 강조색 선택"
                    className="flex flex-wrap items-center gap-1"
                  >
                    <Palette className="w-4 h-4 text-[#515154] mx-1" aria-hidden="true" />
                    {POST_IT_TONES.map((t) => {
                      const m = POST_IT_TONE_META[t];
                      const selected = issue.memoTone === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          title={m.label}
                          aria-label={m.label}
                          aria-pressed={selected}
                          onClick={() => handleUpdateIssue(idx, { memoTone: t as PostItTone })}
                          className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md border transition cursor-pointer ${
                            selected
                              ? "border-[#1E293B] bg-[#F1F5F9]"
                              : "border-transparent hover:bg-[#F8FAFC]"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            style={{
                              background: m.glassBackground,
                              borderColor: selected ? m.glassAccent : "rgba(15,23,42,0.3)",
                            }}
                            className={`w-6 h-6 rounded-full border-2 ${
                              selected ? "scale-110" : ""
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      aria-label={`이슈 ${idx + 1} 위로 이동`}
                      onClick={() => handleMoveIssue(idx, -1)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowUp className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === issues.length - 1}
                      aria-label={`이슈 ${idx + 1} 아래로 이동`}
                      onClick={() => handleMoveIssue(idx, 1)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowDown className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSwappingIndex(isSwapping ? null : idx);
                        if (!isSwapping) setExpandedToolsIdx(idx);
                      }}
                      className="min-h-[44px] inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] px-3 py-1.5 text-sm font-bold text-[#334155] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{isSwapping ? "닫기" : "교체"}</span>
                    </button>
                    {issues.length > 1 && (
                      <button
                        type="button"
                        data-testid={`axios-issue-remove-btn-${idx}`}
                        onClick={() => {
                          const next = issues.filter((_, i) => i !== idx);
                          onChangeUnitIssues(next);
                          if (swappingIndex === idx) setSwappingIndex(null);
                          if (expandedToolsIdx === idx) setExpandedToolsIdx(null);
                          editorToast.success(`카드 ${idx + 1}을 이번 호에서 제외했습니다.`);
                        }}
                        className="min-h-[44px] inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50/70 hover:bg-rose-100 px-3 py-1.5 text-sm font-bold text-rose-800 cursor-pointer"
                      >
                        <span>카드 제외</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* 이슈 제목 입력 */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor={`axios-issue-title-${idx}`}
                      className="text-sm font-bold text-[#334155]"
                    >
                      이슈 제목 ({effectiveTitleMax}자 이내)
                    </label>
                    <span
                      data-testid={`axios-issue-title-count-${idx}`}
                      className={`text-sm font-bold tabular-nums ${titleOver ? "text-[#991B1B]" : "text-[#515154]"}`}
                    >
                      {titleLen}/{effectiveTitleMax}자
                    </span>
                  </div>
                  <input
                    id={`axios-issue-title-${idx}`}
                    type="text"
                    data-v4-input="true"
                    value={issue.title}
                    aria-invalid={titleOver}
                    onChange={(e) =>
                      handleUpdateIssue(idx, {
                        title: e.target.value.replace(/[\r\n]+/g, " "),
                      })
                    }
                    onBlur={() => {
                      if (!hasV115 && titleOver) {
                        handleUpdateIssue(idx, { title: formatAxiosCardTitle(issue.title) });
                        editorToast.success(`제목을 ${AXIOS_TITLE_MAX_CHARS}자 이내 완결된 문장으로 다듬었습니다.`);
                      }
                    }}
                    placeholder={`쉬운 제목 (${effectiveTitleMax}자 이내)`}
                    className={`w-full min-h-[48px] rounded-md border bg-white px-3.5 py-2 text-[17px] font-bold text-[#1D1D1F] placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                      titleOver
                        ? "border-rose-500 focus:border-rose-600 focus:ring-rose-500/20"
                        : "border-[#94A3B8] focus:border-[#1D4ED8] focus:ring-[#1D4ED8]/15"
                    }`}
                  />
                  {titleOver && (
                    <p role="status" className="text-sm font-bold text-[#991B1B]">
                      {effectiveTitleMax}자를 넘으면 3줄 이상으로 길어질 수 있어요.
                    </p>
                  )}
                </div>

                {/* 한 줄 핵심 부제 입력 (선택 · 기본 접힘 · 직접 입력 시에만 노출) */}
                {Boolean((issue.subtitle ?? "").trim()) || openSubtitleMap[idx] ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`axios-issue-subtitle-${idx}`}
                        className="text-sm font-bold text-[#334155]"
                      >
                        {hasV115 ? "핵심 수치 칩 (선택 · ' · '로 구분)" : "핵심 부제 (선택 · 32자 이내)"}
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          handleUpdateIssue(idx, { subtitle: undefined });
                          setOpenSubtitleMap((prev) => ({ ...prev, [idx]: false }));
                        }}
                        className="text-sm font-bold text-slate-600 hover:text-slate-900 underline cursor-pointer"
                      >
                        부제 빼기
                      </button>
                    </div>
                    <input
                      id={`axios-issue-subtitle-${idx}`}
                      type="text"
                      data-testid={`axios-issue-subtitle-${idx}`}
                      data-v4-input="true"
                      value={issue.subtitle ?? ""}
                      onChange={(e) =>
                        handleUpdateIssue(idx, {
                          subtitle: e.target.value.replace(/[\r\n]+/g, " "),
                        })
                      }
                      placeholder="예: 기준금리 3.25%, 올해 세 번째 인상"
                      className="w-full min-h-[44px] rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm font-bold text-[#334155] placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
                    />
                  </div>
                ) : (
                  <div>
                    <button
                      type="button"
                      data-testid={`axios-open-subtitle-btn-${idx}`}
                      onClick={() =>
                        setOpenSubtitleMap((prev) => ({ ...prev, [idx]: true }))
                      }
                      className="inline-flex items-center gap-1 text-sm font-bold text-slate-600 hover:text-[#1D4ED8] cursor-pointer"
                    >
                      <span>+ 한 줄 부제 직접 추가 (선택)</span>
                    </button>
                  </div>
                )}

                {/* 본문 해설 입력 (미리보기와 1:1 직결) */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`axios-issue-brief-${idx}`}
                      className="text-sm font-bold text-[#334155]"
                    >
                      본문 해설 ({EDITOR_BRIEF_MAX_CHARS}자 이내)
                    </label>
                    <span
                      data-testid={`axios-issue-brief-count-${idx}`}
                      className={`text-sm font-bold tabular-nums ${briefLen > EDITOR_BRIEF_MAX_CHARS ? "text-[#991B1B]" : "text-[#515154]"}`}
                    >
                      {briefLen}/{EDITOR_BRIEF_MAX_CHARS}자
                    </span>
                  </div>
                  <textarea
                    id={`axios-issue-brief-${idx}`}
                    rows={3}
                    data-v4-input="true"
                    value={activeBodyValue}
                    aria-invalid={briefLen > EDITOR_BRIEF_MAX_CHARS}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (hasV115 && issue.v115) {
                        handleUpdateIssue(idx, {
                          v115: { ...issue.v115, zoneABody: val },
                        });
                      } else {
                        handleUpdateIssue(idx, { brief: val });
                      }
                    }}
                    onBlur={() => {
                      if (briefLen > EDITOR_BRIEF_MAX_CHARS) {
                        const clipped = activeBodyValue.slice(0, EDITOR_BRIEF_MAX_CHARS);
                        if (hasV115 && issue.v115) {
                          handleUpdateIssue(idx, {
                            v115: { ...issue.v115, zoneABody: clipped },
                          });
                        } else {
                          handleUpdateIssue(idx, { brief: clipped });
                        }
                      }
                    }}
                    placeholder={`핵심 사실과 배경을 적어 주세요 (${EDITOR_BRIEF_MAX_CHARS}자 이내)`}
                    className={`w-full rounded-md border bg-white p-3 text-base font-medium leading-relaxed text-[#1D1D1F] placeholder:text-slate-400 focus:outline-none focus:ring-2 resize-y ${
                      briefLen > EDITOR_BRIEF_MAX_CHARS
                        ? "border-rose-500 focus:border-rose-600 focus:ring-rose-500/20"
                        : "border-[#94A3B8] focus:border-[#1D4ED8] focus:ring-[#1D4ED8]/15"
                    }`}
                  />
                  {hasV115 && issue.v115 && (
                    <div className="pt-1.5 space-y-1">
                      <label
                        htmlFor={`axios-issue-point-${idx}`}
                        className="text-sm font-bold text-[#0C4A6E]"
                      >
                        {issue.v115.pointLabel || "매수·보유 포인트"}
                      </label>
                      <input
                        id={`axios-issue-point-${idx}`}
                        type="text"
                        data-testid={`axios-issue-point-${idx}`}
                        data-v4-input="true"
                        value={activePointValue}
                        onChange={(e) =>
                          handleUpdateIssue(idx, {
                            v115: {
                              ...issue.v115!,
                              zoneBPoint: e.target.value.replace(/[\r\n]+/g, " "),
                            },
                          })
                        }
                        placeholder="실사·계약 시 확인할 한 줄 포인트"
                        className="w-full min-h-[44px] rounded-md border border-sky-200 bg-sky-50/40 px-3 py-1.5 text-sm font-medium text-[#0F172A] placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
                      />
                    </div>
                  )}
                  {(() => {
                    const titleBriefDiv = findUnitNumberDivergence(issue.title, issue.brief);
                    const derivedText = [
                      ...(issue.bullets ?? []),
                      issue.subtitle ?? "",
                      issue.what ?? "",
                      issue.meaning ?? "",
                      issue.check ?? "",
                      issue.canonicalBody ?? "",
                    ]
                      .filter(Boolean)
                      .join(" ");
                    const derivedDiv = derivedText
                      ? findUnitNumberDivergence(`${issue.title} ${issue.brief}`, derivedText)
                      : [];
                    if (titleBriefDiv.length === 0 && derivedDiv.length === 0) return null;
                    const divSummary = [...titleBriefDiv, ...derivedDiv]
                      .map((d) => `${d.primaryValues.join(", ")} ↔ ${d.secondaryValues.join(", ")}`)
                      .join(" / ");
                    return (
                      <div
                        data-testid={`axios-issue-divergence-notice-${idx}`}
                        role="status"
                        className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
                      >
                        <span className="font-bold">
                          카드 안의 수치가 다릅니다 ({divSummary}). 공개 전 본문 수치를 확인해 주세요.
                        </span>
                        {derivedDiv.length > 0 && (
                          <button
                            type="button"
                            data-testid={`axios-issue-clear-derived-${idx}`}
                            onClick={() => {
                              const cleaned = issues.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      bullets: undefined,
                                      canonicalBody: undefined,
                                      what: undefined,
                                      meaning: undefined,
                                      check: undefined,
                                      mobileCardBrief: undefined,
                                      subtitle:
                                        item.subtitle &&
                                        findUnitNumberDivergence(
                                          `${item.title} ${item.brief}`,
                                          item.subtitle,
                                        ).length > 0
                                          ? undefined
                                          : item.subtitle,
                                    }
                                  : item,
                              );
                              onChangeUnitIssues(cleaned);
                            }}
                            className="inline-flex min-h-[36px] items-center rounded border border-amber-400 bg-white px-2.5 py-1 text-sm font-bold text-amber-950 hover:bg-amber-100 cursor-pointer"
                          >
                            기존 부가 문구 비우기
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* 기사 교체 드로어 */}
                {isSwapping && (
                  <div className="rounded-md border border-[#CBD5E1] bg-white p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#1D1D1F]">
                        다른 뉴스 기사로 이 이슈 교체
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {NEWS_CHANNELS.map((ch) => (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => {
                              setChannelFilter(ch.id);
                              if (ch.id !== "all" && onRefreshLiveChannel) {
                                onRefreshLiveChannel(ch.id);
                              }
                            }}
                            className={`min-h-[44px] px-2.5 py-1 rounded-md text-sm font-bold cursor-pointer border ${
                              channelFilter === ch.id
                                ? "bg-[#1E293B] border-[#1E293B] text-white"
                                : "bg-white border-[#CBD5E1] text-[#334155] hover:bg-[#F8FAFC]"
                            }`}
                          >
                            {ch.emoji} {ch.shortLabel}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="max-h-56 overflow-y-auto divide-y divide-[#E2E8F0]">
                      {candidatePool.slice(0, 10).map((cand, cIdx) => (
                        <button
                          key={String(cand.id ?? cIdx)}
                          type="button"
                          onClick={() => handleReplaceSingleIssue(idx, cand)}
                          className="w-full min-h-[44px] text-left py-2 px-2 hover:bg-[#F8FAFC] rounded transition-colors flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-[#1D1D1F] truncate">{cand.title}</p>
                            {cand.source && (
                              <p className="text-sm text-[#515154] truncate">{cand.source}</p>
                            )}
                          </div>
                          <span className="shrink-0 rounded border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-1 text-sm font-bold text-[#1D1D1F]">
                            선택
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
