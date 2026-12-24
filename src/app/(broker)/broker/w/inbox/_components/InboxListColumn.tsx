"use client";

import React from "react";
import { Search } from "lucide-react";
import {
  WorkspaceListPanel,
  ListToolbar,
  SimpleListRow,
  DateGroupedList,
  ListThumbnail,
} from "@/components/workspace/list/WorkspaceList";
import type { ListViewMode } from "@/components/workspace/list/useListViewMode";
import { formatHumanListTime } from "@/lib/workspace/list-date";
import {
  type InboxFilterType,
  type InboxThreadItem,
  computePriorityContactSignal,
  formatClientRoleLabel,
  formatPhoneKo,
  getInboxStatusBadge,
  getInboxThreadDisambiguator,
  getInboxThreadDisplayTitle,
  isAnonymousViewerThread,
  isCallbackDueTodayOrPast,
  isPriorityHotThread,
  isValidCallPhone,
  matchesInboxThreadFilter,
  stripInternalTestPrefix,
  summarizeBuildingInboxScope,
} from "./inbox-types";
import type { BrokerActionQueueItem } from "@/domain/inbox/action-queue";

// UX-11: 기존 "전체 고객 보기" 버튼을 "고객·열람 전체 보기"(filter=all)로 통일하고 구독·등록 필터와 분리
export interface InboxBuildingContextProp {
  id: string;
  label: string;
  count: number;
  intent?: "inquiries" | "reactions";
  viewMode?: "inquiries" | "anonymous" | "all";
  inquiryCount?: number;
  anonymousViewCount?: number;
  registeredClientCount?: number;
  reachableContactCount?: number;
  isLoading?: boolean;
  isPartial?: boolean;
}

export interface InboxListColumnProps {
  threads: InboxThreadItem[];
  filteredThreads: InboxThreadItem[];
  pendingCount: number;
  firstPendingThread?: InboxThreadItem;
  activeThread: InboxThreadItem | null;
  activeFilter: InboxFilterType;
  searchQuery: string;
  viewMode: ListViewMode;
  busyAction: string | null;
  hotOnly?: boolean;
  onToggleHotOnly?: () => void;
  onFilterChange: (next: InboxFilterType) => void;
  onSearchChange: (nextQuery: string) => void;
  onViewModeChange: (nextMode: ListViewMode) => void;
  onSelectThread: (nextId: string) => void;
  onApproveAndSendIm?: (thread: InboxThreadItem) => void;
  onOpenNewClientModal: () => void;
  onOpenBulkImportModal: () => void;
  hasMoreClients?: boolean;
  loadingMoreClients?: boolean;
  totalClientsCount?: number | null;
  onLoadMoreClients?: () => void;
  loadError?: string | null;
  initialLoading?: boolean;
  onRetryLoad?: () => void;
  editionContext?: { id?: string; label?: string; fallbackToSubscribers?: boolean } | null;
  onClearEditionContext?: () => void;
  onShowAllSubscribers?: () => void;
  onShowAllScope?: () => void;
  buildingContext?: InboxBuildingContextProp | null;
  onClearBuildingContext?: () => void;
  onViewBuildingAnonymous?: () => void;
  onViewBuildingInquiries?: () => void;
  includeArchived?: boolean;
  onToggleIncludeArchived?: () => void;
  actionQueue?: readonly BrokerActionQueueItem[];
  actionQueueByThreadId?: ReadonlyMap<string, BrokerActionQueueItem>;
}

const CRM_FILTER_CHIPS: ReadonlyArray<{
  key: InboxFilterType;
  label: string;
  testId: string;
}> = [
  { key: "vip", label: "⭐ VIP", testId: "inbox-filter-chip-vip" },
  { key: "buyer", label: "매수", testId: "inbox-filter-chip-buyer" },
  { key: "seller", label: "매도", testId: "inbox-filter-chip-seller" },
  { key: "newsletter", label: "부동산뉴스 구독", testId: "inbox-filter-chip-newsletter" },
  { key: "emailable", label: "이메일 가능", testId: "inbox-filter-chip-emailable" },
];

export function InboxListColumn({
  threads,
  filteredThreads,
  pendingCount,
  firstPendingThread,
  activeThread,
  activeFilter,
  searchQuery,
  viewMode,
  hotOnly = false,
  onToggleHotOnly,
  onFilterChange,
  onSearchChange,
  onViewModeChange,
  onSelectThread,
  onOpenNewClientModal,
  onOpenBulkImportModal,
  hasMoreClients = false,
  loadingMoreClients = false,
  onLoadMoreClients,
  loadError = null,
  initialLoading = false,
  onRetryLoad,
  editionContext = null,
  onClearEditionContext,
  onShowAllSubscribers,
  onShowAllScope,
  buildingContext = null,
  onClearBuildingContext,
  onViewBuildingAnonymous,
  onViewBuildingInquiries,
  includeArchived = false,
  onToggleIncludeArchived,
  actionQueue = [],
  actionQueueByThreadId,
}: InboxListColumnProps) {
  const [mobileExtraOpen, setMobileExtraOpen] = React.useState(false);
  const listBodyRef = React.useRef<HTMLDivElement | null>(null);
  const buildingContextId = buildingContext?.id ?? null;

  React.useEffect(() => {
    let node: HTMLElement | null = listBodyRef.current?.parentElement ?? null;
    while (node && node !== document.body && node !== document.documentElement) {
      const style = window.getComputedStyle(node);
      if (
        (style.overflowY === "auto" || style.overflowY === "scroll") &&
        node.scrollTop > 0
      ) {
        node.scrollTop = 0;
      }
      node = node.parentElement;
    }
  }, [activeFilter, hotOnly]);

  const scopeThreads = React.useMemo(() => {
    if (!buildingContextId) return threads;
    const bid = buildingContextId.trim();
    return threads.filter(
      (t) => (!includeArchived ? !t.isArchived : true) && Boolean(t.buildingId) && t.buildingId.trim() === bid
    );
  }, [threads, buildingContextId, includeArchived]);

  const effectivePendingThreads = React.useMemo(
    () =>
      buildingContextId
        ? scopeThreads.filter(
            (t) => t.status === "pending_gate" || t.gateStatus === "pending"
          )
        : [],
    [buildingContextId, scopeThreads]
  );
  const effectivePendingCount = buildingContext?.id
    ? effectivePendingThreads.length
    : pendingCount;
  const effectiveFirstPendingThread = buildingContext?.id
    ? effectivePendingThreads[0]
    : firstPendingThread;

  const scopeSummary = summarizeBuildingInboxScope(scopeThreads, { includeArchived });
  const allCount = scopeThreads.length;
  const registeredCount = scopeThreads.filter((t) =>
    matchesInboxThreadFilter(t, "registered", "")
  ).length;
  const reachableContactCount = scopeSummary.reachableContactCount;
  const anonymousCount = scopeThreads.filter((t) =>
    matchesInboxThreadFilter(t, "anonymous", "")
  ).length;
  const dueCallbackCount = scopeThreads.filter((t) => isCallbackDueTodayOrPast(t)).length;
  const totalUnarchivedThreads = React.useMemo(
    () => threads.filter((t) => !t.isArchived),
    [threads],
  );
  const totalRegisteredCount = React.useMemo(
    () =>
      totalUnarchivedThreads.filter((t) =>
        matchesInboxThreadFilter(t, "registered", ""),
      ).length,
    [totalUnarchivedThreads],
  );
  const totalAnonymousCount = React.useMemo(
    () =>
      totalUnarchivedThreads.filter((t) =>
        matchesInboxThreadFilter(t, "anonymous", ""),
      ).length,
    [totalUnarchivedThreads],
  );

  const baseTabThreads = scopeThreads.filter((t) =>
    matchesInboxThreadFilter(t, activeFilter, searchQuery)
  );
  const hotCount = baseTabThreads.filter((t) => isPriorityHotThread(t)).length;

  const activeCrmChip = CRM_FILTER_CHIPS.find(
    (c) => c.key !== "all" && c.key === activeFilter
  );
  const toolbarActiveFilters = activeCrmChip
    ? [
        {
          key: `crm-${activeCrmChip.key}`,
          label: activeCrmChip.label,
          onClear: () => onFilterChange("all"),
        },
      ]
    : activeFilter === "todo"
    ? [
        {
          key: "todo",
          label: "상세자료 요청 대기",
          onClear: () => onFilterChange("all"),
        },
      ]
    : activeFilter === "action_queue"
    ? [
        {
          key: "action_queue",
          label: "오늘 할 일만",
          onClear: () => onFilterChange("registered"),
        },
      ]
    : [];

  const actionQueueCount = actionQueue.length;

  const listControls = (
    <>
      <p
        data-testid="inbox-purpose-subtitle"
        className="text-sm font-semibold text-[#475569] leading-snug break-keep"
      >
        오늘 연락할 고객 · 보낼 자료
      </p>

      {/* 1열 최상단 트리아지 요약: 회신할 요청 / 오늘 다시 연락 / 익명으로 본 매물 (INBOX-08, INBOX-20) */}
      {scopeThreads.length > 0 && (() => {
        const hasActionable = effectivePendingCount > 0 || dueCallbackCount > 0;
        return (
          <div
            data-testid="inbox-triage-summary"
            className={`grid grid-cols-3 gap-1 rounded-xl p-1 text-center ${
              hasActionable
                ? "bg-amber-50/60"
                : "bg-[#F8FAFC]"
            }`}
          >
            <button
              type="button"
              onClick={() => onFilterChange("todo")}
              className="min-h-[44px] rounded-md bg-white px-1 py-1 text-sm font-bold leading-tight text-[#0F172A] hover:bg-slate-50 cursor-pointer flex flex-wrap items-center justify-center gap-x-1"
            >
              <span className="font-semibold text-[#475569] whitespace-nowrap">회신 대기</span>
              <span
                className={`font-extrabold tabular-nums whitespace-nowrap ${
                  effectivePendingCount > 0 ? "text-[#B45309]" : "text-[#475569]"
                }`}
              >
                {effectivePendingCount}건
              </span>
            </button>
            {dueCallbackCount > 0 && (
              <div className="min-h-[44px] rounded-md bg-white px-1 py-1 text-sm font-bold leading-tight text-[#0F172A] flex flex-wrap items-center justify-center gap-x-1">
                <span className="font-semibold text-[#475569] whitespace-nowrap">오늘 연락</span>
                <span className="font-extrabold tabular-nums whitespace-nowrap text-[#1E40AF]">
                  {dueCallbackCount}건
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => onFilterChange("anonymous")}
              className="min-h-[44px] rounded-md bg-white px-1 py-1 text-sm font-bold leading-tight text-[#0F172A] hover:bg-slate-50 cursor-pointer flex flex-wrap items-center justify-center gap-x-1"
            >
              <span className="font-semibold text-[#475569] whitespace-nowrap">익명 열람</span>
              <span className="font-extrabold tabular-nums text-[#334155] whitespace-nowrap">{anonymousCount}건</span>
            </button>
          </div>
        );
      })()}

      {/* 1열 최상단 긴급 트리아지: IM 승인 대기 알림 바 (pending_gate > 0 일 때 최우선 노출) */}
      {effectivePendingCount > 0 && (
        <div
          data-testid="inbox-todo-summary-card"
          className="flex min-h-[48px] flex-col gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2"
        >
          <button
            type="button"
            data-testid="inbox-todo-summary-filter-btn"
            onClick={() => onFilterChange("todo")}
            className="inline-flex min-h-[44px] w-full items-center justify-between gap-1 rounded-md px-1 text-base font-bold text-[#B45309] cursor-pointer hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
          >
            <span className="inline-flex items-center gap-1 min-w-0 truncate">
              <span aria-hidden="true">🔔</span>
              <span>상세자료 요청 {effectivePendingCount}건</span>
            </span>
            <span aria-hidden="true">›</span>
          </button>
          {effectiveFirstPendingThread && (
            <div
              key={`todo-quick-${effectiveFirstPendingThread.id}`}
              data-testid={`quick-todo-card-${effectiveFirstPendingThread.id}`}
              className="flex w-full min-w-0 items-center justify-between gap-2 pt-1 border-t border-amber-200"
            >
              <button
                type="button"
                onClick={() => onSelectThread(effectiveFirstPendingThread.id)}
                title={
                  effectiveFirstPendingThread.clientCompany?.trim()
                    ? `${effectiveFirstPendingThread.clientName} (${effectiveFirstPendingThread.clientCompany.trim()})`
                    : effectiveFirstPendingThread.clientName
                }
                className="min-w-0 flex-1 min-h-[44px] truncate rounded-md px-1 text-left text-sm font-bold text-[#0F172A] cursor-pointer hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
              >
                {effectiveFirstPendingThread.clientName}
                {effectiveFirstPendingThread.clientCompany?.trim() ? (
                  <>
                    {" "}
                    <span className="font-semibold text-[#334155]">
                      ({effectiveFirstPendingThread.clientCompany.trim()})
                    </span>
                  </>
                ) : null}
              </button>
              <button
                type="button"
                data-testid={`quick-review-btn-${effectiveFirstPendingThread.id}`}
                onClick={() => onSelectThread(effectiveFirstPendingThread.id)}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[10px] border border-amber-300 bg-white px-3 py-1.5 text-sm font-bold text-[#B45309] transition hover:bg-amber-50 cursor-pointer whitespace-nowrap"
              >
                요청 내용 보고 결정하기 ›
              </button>
            </div>
          )}
        </div>
      )}

      {/* 3단계 IM -> 문의 / 반응 매물 필터 컨텍스트 배너 (W05 · L04) */}
      {buildingContext && buildingContext.id && (() => {
        const cleanBldLabel = stripInternalTestPrefix(buildingContext.label);
        const bannerTitle =
          buildingContext.intent === "inquiries"
            ? `${cleanBldLabel} 문의`
            : `${cleanBldLabel}의 반응`;
        const inqCount = buildingContext.inquiryCount ?? buildingContext.count;
        const anonViews = buildingContext.anonymousViewCount ?? 0;
        const isNarrowed = Boolean(searchQuery.trim() || hotOnly);
        return (
          <div
            data-testid="inbox-building-context-banner"
            className="flex flex-col gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p
                  data-testid="inbox-building-context-title"
                  className="truncate font-bold text-[#065F46]"
                >
                  🏢 {bannerTitle}
                </p>
                <p
                  data-testid="inbox-building-context-summary"
                  className="text-sm font-semibold text-[#047857]"
                >
                  {buildingContext.isLoading
                    ? "확인 중"
                    : `문의 ${inqCount}건 · 익명 열람 ${anonViews}회`}
                  {!buildingContext.isLoading && buildingContext.isPartial
                    ? " · 현재 불러온 기록 기준"
                    : ""}
                </p>
                {isNarrowed && (
                  <p
                    data-testid="inbox-building-narrowed-count"
                    className="text-sm font-semibold text-[#065F46]"
                  >
                    현재 표시 {filteredThreads.length}건
                  </p>
                )}
              </div>
              {(onShowAllScope || onClearBuildingContext) && (
                <button
                  type="button"
                  data-testid="inbox-clear-building-context-btn"
                  onClick={() => {
                    if (onShowAllScope) {
                      onShowAllScope();
                      return;
                    }
                    onClearBuildingContext?.();
                  }}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-sm font-bold text-[#065F46] hover:bg-emerald-100/60 cursor-pointer whitespace-nowrap"
                >
                  고객·열람 전체 보기
                </button>
              )}
            </div>
            {buildingContext.intent === "inquiries" &&
              buildingContext.viewMode === "anonymous" &&
              onViewBuildingInquiries && (
                <div className="flex flex-wrap items-center gap-2 border-t border-emerald-200 pt-1.5">
                  <button
                    type="button"
                    data-testid="inbox-back-to-building-inquiries-btn"
                    onClick={onViewBuildingInquiries}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-emerald-300 bg-white px-3 py-1 text-sm font-bold text-[#065F46] hover:bg-emerald-100/60 cursor-pointer"
                  >
                    문의 {inqCount}건만 보기
                  </button>
                </div>
              )}
          </div>
        );
      })()}

      {/* 4단계 부동산뉴스 연계 컨텍스트 배너 (INBOX-17) */}
      {editionContext && (editionContext.id || editionContext.label) && (
        <div
          data-testid="inbox-newsletter-edition-banner"
          className="flex flex-col gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 flex-1 truncate font-bold text-[#1E3A8A]">
              📰 {editionContext.label ? `${editionContext.label} 열람 고객` : "선택한 부동산뉴스 열람 고객"}
            </span>
            {(onShowAllScope || onClearEditionContext) && (
              <button
                type="button"
                data-testid="inbox-clear-edition-context-btn"
                onClick={() => {
                  if (onShowAllScope) {
                    onShowAllScope();
                    return;
                  }
                  onClearEditionContext?.();
                }}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-md border border-blue-300 bg-white px-2.5 py-1 text-sm font-bold text-[#1D4ED8] hover:bg-blue-100/60 cursor-pointer whitespace-nowrap"
              >
                고객·열람 전체 보기
              </button>
            )}
          </div>
          {filteredThreads.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-blue-200">
              <p
                data-testid="inbox-edition-zero-readers-notice"
                className="text-sm font-semibold text-[#1E40AF]"
              >
                이 호 열람 확인 0건
              </p>
              {onShowAllSubscribers && (
                <button
                  type="button"
                  data-testid="inbox-show-all-subscribers-btn"
                  onClick={onShowAllSubscribers}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-blue-400 bg-white px-3 py-1 text-sm font-bold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                >
                  전체 구독 고객 보기
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* 단일 [+ 고객 등록] 버튼 (모달에서 직접/엑셀 통합) */}
      <div>
        <button
          type="button"
          onClick={onOpenNewClientModal}
          data-testid="open-new-client-modal-btn"
          className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[10px] border border-[#CBD5E1] bg-white px-4 py-1.5 text-base font-bold text-[#334155] transition-colors hover:bg-slate-50 cursor-pointer whitespace-nowrap"
        >
          + 고객 등록
        </button>
      </div>

      {/* 1열 기본 3분할 탭: 등록 고객 · 익명 열람 · 전체 (INBOX-04) */}
      <div
        role="tablist"
        aria-label="고객 소통함 분류"
        data-testid="inbox-filter-tabs"
        className="ios-segmented-track flex flex-wrap items-stretch gap-1 rounded-md border border-[#CBD5E1] bg-slate-100 p-1"
      >
        {(
          [
            { key: "registered", label: `등록 고객 (${registeredCount})` },
            { key: "anonymous", label: `익명 열람 (${anonymousCount})` },
            { key: "all", label: `전체 (${allCount})` },
          ] as const
        ).map((flt) => {
          const isSelected =
            activeFilter === flt.key ||
            (flt.key === "anonymous" &&
              (activeFilter === "views" || activeFilter === "viewed")) ||
            (flt.key === "registered" && activeFilter === "clients");
          return (
            <button
              key={flt.key}
              id={`inbox-filter-${flt.key}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              data-testid={`inbox-filter-chip-${flt.key}`}
              onClick={() => onFilterChange(flt.key)}
              className={`flex-1 min-h-[44px] rounded px-1.5 py-1 text-[13px] font-bold leading-snug whitespace-nowrap text-center transition-colors cursor-pointer ${
                isSelected
                  ? "ios-segmented-pill bg-white text-[#0F172A]"
                  : "bg-transparent text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              {flt.label}
            </button>
          );
        })}
      </div>

      {/* 단위 분리 요약: 시각적 소음 제거(스크린리더·테스트 호환 유지) */}
      <p
        data-testid="inbox-unit-separation-summary"
        className="sr-only"
      >
        등록 고객 {registeredCount}명 · 익명 열람 {anonymousCount}건
      </p>

      {/* 오늘 할 일 우선 필터 칩 (V-I01) + 컴팩트 검색창 */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <button
          type="button"
          data-testid="inbox-filter-chip-action-queue"
          aria-pressed={activeFilter === "action_queue"}
          onClick={() =>
            onFilterChange(activeFilter === "action_queue" ? "registered" : "action_queue")
          }
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
            activeFilter === "action_queue"
              ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
              : actionQueueCount > 0
              ? "border-[#BFDBFE] bg-blue-50/70 text-[#1E3A8A] hover:bg-blue-100/70"
              : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-slate-50"
          }`}
        >
          <span>⚡ 오늘 할 일</span>
          <span
            className={`rounded px-1.5 py-0.5 text-sm font-extrabold ${
              activeFilter === "action_queue"
                ? "bg-white/20 text-white"
                : actionQueueCount > 0
                ? "bg-white text-[#1D4ED8]"
                : "bg-slate-100 text-[#475569]"
            }`}
          >
            {actionQueueCount}
          </span>
        </button>

        <button
          type="button"
          data-testid="inbox-mobile-controls-toggle"
          aria-expanded={mobileExtraOpen}
          onClick={() => setMobileExtraOpen((prev) => !prev)}
          className="inline-flex lg:hidden min-h-[44px] items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-sm font-semibold text-[#334155] hover:bg-slate-50 cursor-pointer whitespace-nowrap"
        >
          <span>조건별 보기</span>
          <span aria-hidden="true" className="whitespace-nowrap shrink-0">{mobileExtraOpen ? "▲" : "▼"}</span>
        </button>
      </div>

      {/* 검색창 */}
      <div className="relative">
        <label htmlFor="inbox-search-input" className="sr-only">
          고객명, 연락처, 회사명, 매물명 또는 상담 메모 검색
        </label>
        <Search
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
          aria-hidden="true"
        />
        <input
          id="inbox-search-input"
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="이름·회사·연락처·매물 검색"
          className="min-h-[44px] w-full rounded-md border border-[#64748B] hover:border-[#334155] bg-white pl-9 pr-3 py-1 text-base font-medium text-[#0F172A] placeholder:text-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20 focus:outline-none transition-colors"
        />
      </div>

      {/* 컴팩트 1행 컨트롤 바: 관심 높음 토글(1건 이상일 때만) + 표시 건수 */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        {(hotCount > 0 || hotOnly) && (
          <button
            type="button"
            data-testid="inbox-hot-only-chip"
            aria-pressed={hotOnly}
            onClick={() => onToggleHotOnly?.()}
            className={`inline-flex min-h-[44px] items-center gap-1 rounded border px-3 py-1 text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
              hotOnly
                ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-slate-50"
            }`}
          >
            <span>관심 높음만 ({hotCount})</span>
          </button>
        )}

        <div className={`flex flex-wrap items-center gap-2 ${hotCount > 0 || hotOnly ? "" : "ml-auto w-full justify-between"}`}>
          <span
            data-testid="inbox-list-visible-count"
            className="text-sm font-semibold text-[#475569] whitespace-nowrap"
          >
            표시 {filteredThreads.length}건
          </span>
          {(loadingMoreClients || hasMoreClients) && (
            <span
              data-testid="inbox-scope-completeness-badge"
              className="text-sm font-semibold text-[#475569] whitespace-nowrap"
            >
              {loadingMoreClients ? "확인 중" : "현재 불러온 기록 기준"}
            </span>
          )}
          {reachableContactCount > 0 && (
            <span
              data-testid="inbox-reachable-contact-count"
              className="text-sm font-semibold text-[#047857] whitespace-nowrap"
            >
              연락 수단 확인됨 ({reachableContactCount})
            </span>
          )}
        </div>
      </div>

      {/* 접이식 필터(필터 ▾) + 간단히/자세히 보기 통일 */}
      <div className={mobileExtraOpen ? "block" : "hidden lg:block"}>
        <ListToolbar
          viewMode={viewMode}
          onViewModeChange={onViewModeChange}
          activeFilters={toolbarActiveFilters}
          filterPanel={
            <div className="space-y-1.5">
              <p className="px-0.5 text-sm font-semibold text-[#334155]">고객 조건</p>
              <div
                role="group"
                aria-label="고객 조건 필터"
                data-testid="inbox-crm-filter-chips"
                className="flex flex-wrap items-center gap-1.5"
              >
                {CRM_FILTER_CHIPS.map((chip) => {
                  const isPressed = activeFilter === chip.key;
                  return (
                    <button
                      key={chip.key}
                      type="button"
                      aria-pressed={isPressed}
                      data-testid={chip.testId}
                      onClick={() => onFilterChange(chip.key)}
                      className={`inline-flex min-h-[44px] items-center justify-center rounded-md border px-3 py-1.5 text-sm font-bold whitespace-nowrap transition-colors cursor-pointer ${
                        isPressed
                          ? "border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]"
                          : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-slate-50"
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
                {onToggleIncludeArchived && (
                  <button
                    type="button"
                    aria-pressed={includeArchived}
                    data-testid="inbox-archived-toggle-btn"
                    onClick={onToggleIncludeArchived}
                    className={`inline-flex min-h-[44px] items-center justify-center rounded-md border px-3 py-1.5 text-sm font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      includeArchived
                        ? "border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]"
                        : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-slate-50"
                    }`}
                  >
                    보관됨 보기
                  </button>
                )}
              </div>
            </div>
          }
        />
      </div>
    </>
  );

  const isRawEmpty =
    !initialLoading &&
    threads.length === 0 &&
    !loadError &&
    !buildingContext?.id &&
    !editionContext &&
    !searchQuery.trim() &&
    (activeFilter === "all" || activeFilter === "registered") &&
    !hotOnly;

  return (
    <WorkspaceListPanel
      testId="inbox-list-slot"
      hideControls={isRawEmpty || (initialLoading && threads.length === 0)}
      controls={listControls}
    >
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- delegates Enter/Space keyboard activation for semantic <button data-list-row="simple"> items in JSDOM & browsers */}
      <div
        ref={listBodyRef}
        className="space-y-2"
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
          const targetEl = e.target as HTMLElement | null;
          const simpleRow = targetEl?.closest<HTMLElement>(
            '[data-testid^="inbox-thread-row-"][data-list-row="simple"]'
          );
          if (!simpleRow) return;
          const testId = simpleRow.getAttribute("data-testid") || "";
          const threadId = testId.replace(/^inbox-thread-row-/, "");
          if (!threadId) return;
          e.preventDefault();
          onSelectThread(threadId);
        }}
      >
        {initialLoading && threads.length === 0 && !loadError ? (
          <div
            role="status"
            aria-live="polite"
            data-testid="inbox-loading-state"
            className="space-y-3 rounded-xl border border-[#CBD5E1] bg-white p-5"
          >
            <p className="text-base font-bold text-[#0F172A] text-center">
              고객 목록을 불러오는 중입니다
            </p>
            <div className="space-y-2" aria-hidden="true">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="animate-pulse rounded-lg bg-[#F8FAFC] p-3 space-y-2"
                >
                  <div className="h-4 w-2/3 rounded bg-slate-200" />
                  <div className="h-3.5 w-1/2 rounded bg-slate-200" />
                </div>
              ))}
            </div>
          </div>
        ) : threads.length === 0 && loadError ? (
          <div
            role="alert"
            data-testid="inbox-load-error-state"
            className="flex flex-col items-center justify-center rounded-xl border border-amber-300 bg-amber-50 p-5 text-center"
          >
            <p className="text-base font-bold text-[#92400E] break-keep">
              {loadError}
            </p>
            {onRetryLoad && (
              <button
                type="button"
                data-testid="inbox-retry-load-btn"
                onClick={onRetryLoad}
                className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-[10px] border border-amber-400 bg-white px-4 py-2 text-sm font-bold text-[#92400E] hover:bg-amber-100 cursor-pointer"
              >
                다시 시도
              </button>
            )}
          </div>
        ) : threads.length === 0 && !buildingContext?.id && !editionContext ? (
          <div
            data-testid="inbox-empty-state"
            className="flex flex-col items-center justify-center rounded-xl border border-[#CBD5E1] bg-white p-5 text-center"
          >
            <p className="text-base font-bold text-[#0F172A] break-keep">
              아직 도착한 요청이 없어요. 딜카드를 보내면 고객의 IM 요청이 여기에 모입니다.
            </p>
            <p className="mt-1.5 text-sm text-[#475569] break-keep">
              관심 고객을 등록하거나 연락처 명단을 불러와 맞춤 자료를 보내 보세요.
            </p>
            <div className="mt-4 flex w-full flex-col gap-2">
              <button
                type="button"
                onClick={onOpenNewClientModal}
                data-testid="empty-state-add-client-btn"
                className="inline-flex min-h-[48px] w-full items-center justify-center rounded-[10px] bg-[#1E293B] px-4 py-2.5 text-base font-bold text-white transition hover:bg-[#1D1D1F] cursor-pointer"
              >
                + 고객 직접 등록
              </button>
              <button
                type="button"
                onClick={onOpenBulkImportModal}
                data-testid="inbox-empty-bulk-import-btn"
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-semibold text-[#334155] transition hover:bg-slate-50 cursor-pointer"
              >
                📋 엑셀·명단 대량 등록
              </button>
            </div>
          </div>
        ) : activeFilter === "action_queue" && filteredThreads.length === 0 ? (
          <div
            data-testid="inbox-action-queue-empty"
            className="rounded-xl border border-[#CBD5E1] bg-white p-5 text-center space-y-3"
          >
            <p className="text-base font-bold text-[#0F172A] break-keep">
              오늘 급히 처리할 요청·약속이 없습니다
            </p>
            <p className="text-sm text-[#475569] break-keep">
              등록 고객 목록에서 상담을 이어가거나 새 고객을 등록하세요.
            </p>
            <button
              type="button"
              onClick={() => onFilterChange("registered")}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-bold text-[#334155] hover:bg-slate-50 cursor-pointer"
            >
              등록 고객 보기
            </button>
          </div>
        ) : filteredThreads.length === 0 ? (
          <div
            data-testid="inbox-filtered-empty-state"
            className="rounded-xl border border-[#CBD5E1] bg-white p-5 text-center space-y-3"
          >
            <p className="text-base font-semibold text-[#0F172A]">
              {editionContext && (editionContext.id || editionContext.label)
                ? "이 호 열람 확인 0건"
                : buildingContext && buildingContext.id
                ? buildingContext.intent === "inquiries" && buildingContext.viewMode === "inquiries"
                  ? "이 매물에 접수된 문의가 없습니다"
                  : "이 매물에 연결된 기록이 없습니다."
                : includeArchived
                ? "보관된 고객·요청이 없습니다."
                : hotOnly
                ? "선택한 조건에서 관심 높음 고객이 없습니다."
                : activeFilter === "todo"
                ? "현재 승인 대기 중인 요청이 없습니다."
                : "선택한 조건에 맞는 고객이 없습니다."}
            </p>
            {totalUnarchivedThreads.length > 0 && (
              <p
                data-testid="inbox-empty-unit-summary"
                className="text-sm font-semibold text-[#475569] break-keep"
              >
                등록 고객 {totalRegisteredCount}명 · 익명 열람 {totalAnonymousCount}건
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2">
              {buildingContext &&
                buildingContext.id &&
                buildingContext.intent === "inquiries" &&
                buildingContext.viewMode === "inquiries" &&
                (buildingContext.anonymousViewCount ?? 0) > 0 &&
                onViewBuildingAnonymous && (
                  <button
                    type="button"
                    data-testid="inbox-view-building-anon-btn"
                    onClick={onViewBuildingAnonymous}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-blue-300 bg-blue-50 px-4 py-2 text-sm font-bold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer"
                  >
                    열람 반응 {buildingContext.anonymousViewCount}회 보기
                  </button>
                )}
              {editionContext && (editionContext.id || editionContext.label) && onShowAllSubscribers && (
                <button
                  type="button"
                  data-testid="inbox-empty-show-all-subscribers-btn"
                  onClick={onShowAllSubscribers}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-blue-300 bg-blue-50 px-4 py-2 text-sm font-bold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer"
                >
                  전체 구독 고객 보기
                </button>
              )}
              {(searchQuery.trim().length > 0 || hotOnly) && (
                <button
                  type="button"
                  data-testid="inbox-clear-search-filter-btn"
                  onClick={() => {
                    onSearchChange("");
                    if (hotOnly && onToggleHotOnly) onToggleHotOnly();
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#1D4ED8] bg-blue-50 px-4 py-2 text-sm font-bold text-[#1E3A8A] hover:bg-blue-100 cursor-pointer"
                >
                  조건 지우기
                </button>
              )}
              <button
                type="button"
                data-testid="inbox-empty-show-all-clients-btn"
                onClick={() => {
                  if (onShowAllScope) {
                    onShowAllScope();
                    return;
                  }
                  onSearchChange("");
                  if (hotOnly && onToggleHotOnly) onToggleHotOnly();
                  if (buildingContext?.id && onClearBuildingContext) onClearBuildingContext();
                  if (editionContext && onClearEditionContext) onClearEditionContext();
                  onFilterChange("all");
                }}
                className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-semibold text-[#334155] hover:bg-slate-50 cursor-pointer"
              >
                고객·열람 전체 보기
              </button>
            </div>
          </div>
        ) : viewMode === "simple" ? (
          <DateGroupedList
            items={filteredThreads}
            getDate={(item) => item.lastActivityAt || item.updatedAt}
            getKey={(item) => item.id}
            ariaLabel="고객 목록"
            renderRow={(item) => {
              const isAnon = isAnonymousViewerThread(item);
              const rawStatusBadge = getInboxStatusBadge(item);
              const statusBadge = isAnon
                ? {
                    ...rawStatusBadge,
                    text: `이 매물 열람 ${item.openCount}회 · 열람자 미확인`,
                  }
                : rawStatusBadge;
              const queueItem = actionQueueByThreadId?.get(item.id);
              const displayTitle = getInboxThreadDisplayTitle(item);
              const disambiguator = getInboxThreadDisambiguator(item, threads);
              const prioritySignal =
                !isAnon && item.gateStatus !== "pending" ? computePriorityContactSignal(item) : null;
              const cleanCompany = item.clientCompany?.trim() || "";
              const cleanEmail = !cleanCompany ? item.clientEmail?.trim() || "" : "";
              const hasPhone = isValidCallPhone(item.clientPhone);
              const hasEmail = Boolean((item.clientEmail || "").trim());
              const channelHint = !isAnon
                ? [hasPhone ? "전화" : "", hasEmail ? "이메일" : ""].filter(Boolean).join("·") || "연락처 미등록"
                : "";
              const openCountLabel = item.openCount > 0 ? `${item.openCount}회 열람` : "";
              const hotSingleBadge = prioritySignal?.isPriority
                ? item.openCount >= 2
                  ? `🔥 ${item.openCount}회 열람`
                  : "🔥 먼저 연락"
                : "";
              const effectiveHeatOrCount =
                hotSingleBadge ||
                (openCountLabel && statusBadge.text !== openCountLabel ? openCountLabel : "");
              const cleanBuildingTitle = stripInternalTestPrefix(item.buildingTitle || "") || item.buildingTitle;
              const trailingParts = isAnon
                ? [
                    item.pendingArchiveRetry
                      ? "고객 등록됨 · 원래 기록 정리 필요"
                      : statusBadge.text.includes("고객 미확인")
                        ? ""
                        : "고객 미확인 · 익명 열람",
                    disambiguator,
                  ].filter(Boolean)
                : [
                    displayTitle !== cleanBuildingTitle ? cleanBuildingTitle : "",
                    disambiguator && !cleanCompany ? disambiguator : "",
                    channelHint,
                    cleanEmail,
                    hotSingleBadge && statusBadge.text !== "관심 높음"
                      ? hotSingleBadge
                      : hotSingleBadge && item.openCount >= 2
                        ? `🔥 ${item.openCount}회 열람`
                        : "",
                  ].filter(Boolean);
              const metaNode =
                queueItem || cleanCompany || trailingParts.length > 0 ? (
                  <>
                    {queueItem && (
                      <span
                        data-testid={`inbox-action-reason-${item.id}`}
                        className={`inline-flex items-center rounded-[6px] px-1.5 py-0.5 text-sm font-bold mr-1 ${
                          queueItem.priority === 1
                            ? "bg-amber-50 text-amber-950"
                            : queueItem.priority === 2
                            ? "bg-blue-50 text-[#1E3A8A]"
                            : "bg-slate-100 text-[#1E293B]"
                        }`}
                      >
                        {queueItem.reasonBadge}
                      </span>
                    )}
                    {!isAnon && cleanCompany ? (
                      <span className="font-semibold text-[#334155]">
                        🏢 {cleanCompany}
                      </span>
                    ) : null}
                    {!isAnon && cleanCompany && trailingParts.length > 0 ? " · " : null}
                    {trailingParts.join(" · ")}
                  </>
                ) : undefined;
              return (
                <SimpleListRow
                  testId={`inbox-thread-row-${item.id}`}
                  title={disambiguator ? `${displayTitle} (${disambiguator})` : displayTitle}
                  date={item.lastActivityAt || item.updatedAt}
                  dateLabelOverride={formatHumanListTime(item.lastActivityAt || item.updatedAt)}
                  status={{ label: statusBadge.text, tone: statusBadge.tone }}
                  meta={metaNode}
                  selected={activeThread?.id === item.id}
                  onSelect={() => onSelectThread(item.id)}
                  dataAttrs={{
                    "data-unread": item.isRead ? "false" : "true",
                    "aria-label": disambiguator ? `${displayTitle} (${disambiguator})` : displayTitle,
                  }}
                />
              );
            }}
          />
        ) : (
          filteredThreads.map((item) => {
            const isSelected = activeThread?.id === item.id;
            const isAnon = isAnonymousViewerThread(item);
            const displayTitle = getInboxThreadDisplayTitle(item);
            const disambiguator = getInboxThreadDisambiguator(item, threads);
            const rawStatusBadge = getInboxStatusBadge(item);
            const statusBadge = isAnon
              ? {
                  ...rawStatusBadge,
                  text: `이 매물 열람 ${item.openCount}회 · 열람자 미확인`,
                }
              : rawStatusBadge;
            const prioritySignal =
              !isAnon && item.gateStatus !== "pending" ? computePriorityContactSignal(item) : null;
            const showVipBadge = !isAnon && (item.isVip === true || item.clientGrade === "VIP");
            const showRoleBadge =
              item.clientRole && item.clientRole !== "buyer" && !item.id.startsWith("view_");
            const showBounceBadge =
              item.emailDeliveryStatus === "bounced" ||
              item.emailDeliveryStatus === "complained";
            const queueItem = actionQueueByThreadId?.get(item.id);
            const hotTagLabel = prioritySignal?.isPriority
              ? item.openCount >= 2
                ? `🔥 ${item.openCount}회 열람`
                : "🔥 먼저 연락"
              : "";
            const hasPhone = isValidCallPhone(item.clientPhone);
            const hasEmail = Boolean((item.clientEmail || "").trim());
            const contactChannelTag = !isAnon
              ? hasPhone && hasEmail
                ? "전화·이메일"
                : hasPhone
                ? "전화 가능"
                : hasEmail
                ? "이메일 가능"
                : "연락처 미등록"
              : "";
            const metaTags = [
              showVipBadge ? "⭐ VIP" : "",
              hotTagLabel,
              contactChannelTag,
              showRoleBadge ? formatClientRoleLabel(item.clientRole) : "",
              showBounceBadge
                ? item.emailDeliveryStatus === "complained"
                  ? "수신차단"
                  : "⚠ 반송"
                : "",
            ].filter(Boolean);

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                aria-current={isSelected ? "true" : undefined}
                aria-label={disambiguator ? `${displayTitle} (${disambiguator})` : displayTitle}
                data-selected={isSelected ? "true" : "false"}
                data-testid={`inbox-thread-row-${item.id}`}
                onClick={() => onSelectThread(item.id)}
                onKeyDown={(e) => {
                  if (
                    (e.target as HTMLElement).closest(
                      "button, a, input, select, textarea"
                    )
                  ) {
                    return;
                  }
                  if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
                    e.preventDefault();
                    onSelectThread(item.id);
                  }
                }}
                className={`relative rounded-xl border p-3 pl-4 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                  isSelected
                    ? "border-[#1D4ED8] bg-blue-50/50"
                    : "border-[#CBD5E1] bg-white hover:border-[#64748B] hover:bg-[#F8FAFC]"
                }`}
              >
                {isSelected && (
                  <div className="absolute left-0 top-2 bottom-2 w-[3px] bg-[#1D4ED8]" />
                )}
                <div className="flex items-start gap-2.5">
                  <ListThumbnail
                    fallbackText={displayTitle.slice(0, 2)}
                    alt={`${displayTitle} 항목`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="min-w-0 break-keep text-base font-bold text-[#0F172A]">
                        {displayTitle}
                        {disambiguator ? (
                          <span className="ml-1 text-sm font-semibold text-[#475569]">
                            ({disambiguator})
                          </span>
                        ) : null}
                      </span>
                      <span
                        className={`inline-flex max-w-full min-w-0 flex-wrap items-center rounded px-2 py-0.5 text-sm font-semibold break-keep ${statusBadge.cls}`}
                      >
                        {statusBadge.text}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-sm font-medium text-[#334155]">
                      {isAnon
                        ? item.pendingArchiveRetry
                          ? "고객 등록됨 · 원래 기록 정리 필요"
                          : "최근 열람 반응 (실명 확인 전)"
                        : item.id.startsWith("sub_") && isValidCallPhone(item.clientPhone)
                        ? `${formatPhoneKo(item.clientPhone)} · ${stripInternalTestPrefix(item.buildingTitle || "") || item.buildingTitle}`
                        : stripInternalTestPrefix(item.buildingTitle || "") || item.buildingTitle}
                    </p>
                    {(queueItem || metaTags.length > 0 || (!isAnon && (item.clientCompany?.trim() || item.clientEmail?.trim()))) && (
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[#475569]">
                        {queueItem && (
                          <span
                            data-testid={`inbox-action-reason-${item.id}`}
                            className={`inline-flex items-center rounded-[6px] px-1.5 py-0.5 text-sm font-bold ${
                              queueItem.priority === 1
                                ? "bg-amber-50 text-amber-950"
                                : queueItem.priority === 2
                                ? "bg-blue-50 text-[#1E3A8A]"
                                : "bg-slate-100 text-[#1E293B]"
                            }`}
                          >
                            {queueItem.reasonBadge}
                          </span>
                        )}
                        {hotTagLabel && (
                          <span
                            data-testid={`inbox-priority-badge-${item.id}`}
                            className="inline-flex items-center rounded-[6px] bg-amber-50 px-1.5 py-0.5 text-sm font-semibold text-[#B45309]"
                          >
                            {hotTagLabel}
                          </span>
                        )}
                        {[
                          !isAnon && item.clientCompany?.trim() ? item.clientCompany.trim() : "",
                          ...metaTags.filter((tag) => tag !== hotTagLabel),
                          !isAnon && item.clientEmail?.trim() ? item.clientEmail.trim() : "",
                        ]
                          .filter(Boolean)
                          .map((infoText, idx) => (
                            <span
                              key={`${item.id}-info-${idx}`}
                              className={`truncate text-sm ${
                                infoText.includes("반송") || infoText === "수신차단"
                                  ? "font-bold text-[#991B1B]"
                                  : infoText.includes("VIP")
                                  ? "font-bold text-[#B45309]"
                                  : "font-medium text-[#475569]"
                              }`}
                            >
                              {idx > 0 ? `· ${infoText}` : infoText}
                            </span>
                          ))}
                      </div>
                    )}
                    <div className="mt-1 flex items-center justify-between gap-2 pt-1 border-t border-[#E2E8F0]">
                      <p className="line-clamp-1 text-sm text-[#475569]">
                        {isAnon &&
                        item.openCount > 0 &&
                        item.latestEvent?.includes(`${item.openCount}회`)
                          ? "상세 자료 열람 기록"
                          : item.latestEvent}
                      </p>
                      <span className="shrink-0 text-sm tabular-nums text-[#475569] whitespace-nowrap">
                        {formatHumanListTime(item.lastActivityAt || item.updatedAt)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
        {anonymousCount > 0 &&
          activeFilter !== "anonymous" &&
          activeFilter !== "views" &&
          activeFilter !== "viewed" && (
            <button
              type="button"
              data-testid="inbox-anonymous-fold-row"
              onClick={() => onFilterChange("anonymous")}
              className="mt-2 flex w-full min-h-[48px] items-center justify-between rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-bold text-[#334155] hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <span>이름 없음 {anonymousCount}</span>
              <span aria-hidden="true" className="text-base text-[#64748B]">›</span>
            </button>
          )}
        {hasMoreClients && onLoadMoreClients ? (
          <div className="pt-2">
            <button
              type="button"
              data-testid="inbox-load-more-clients"
              disabled={loadingMoreClients}
              onClick={onLoadMoreClients}
              className="w-full min-h-[44px] rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-semibold text-[#0F172A] hover:bg-slate-50 disabled:opacity-50 cursor-pointer transition-colors"
            >
              {loadingMoreClients ? "불러오는 중..." : "더 보기"}
            </button>
          </div>
        ) : null}
      </div>
    </WorkspaceListPanel>
  );
}
