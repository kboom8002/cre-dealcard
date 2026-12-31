"use client";

import React, { useMemo } from "react";
import { Copy, FilePlus2, Search, Trash2 } from "lucide-react";
import {
  DateGroupedList,
  ListThumbnail,
  ListToolbar,
  RowIconActionButton,
  SimpleListRow,
  WorkspaceListPanel,
  type ActiveFilterChip,
} from "@/components/workspace/list/WorkspaceList";
import type { ListViewMode } from "@/components/workspace/list/useListViewMode";
import {
  NEWSLETTER_CADENCES,
  NEWSLETTER_CADENCE_META,
  type NewsletterCadence,
} from "@/lib/magazine/newsletter-cadence";
import { formatHumanListTime } from "@/lib/workspace/list-date";
import { TERMS } from "@/lib/ux/lexicon";
import type { SavedEditionSummary } from "./magazine-workspace-types";

export function editionCadenceLabelOf(ed: SavedEditionSummary): string {
  return ed.cadence === "special"
    ? "호외"
    : NEWSLETTER_CADENCE_META[ed.cadence ?? "monthly"].label;
}

export function editionDisplayTitle(ed: SavedEditionSummary): string {
  if (ed.title && ed.title.trim()) return ed.title.trim();
  const dateSource = ed.issueDate || ed.publishedAt || ed.updatedAt;
  const dateHint = dateSource ? formatHumanListTime(dateSource) : "";
  const cadenceLabel = editionCadenceLabelOf(ed);
  if (dateHint && dateHint !== "날짜 없음") {
    return `${dateHint} 작성한 ${cadenceLabel} 소식`;
  }
  return `${cadenceLabel} 부동산뉴스 초안`;
}

export function editionListDate(ed: SavedEditionSummary): string | null {
  return ed.issueDate || ed.publishedAt || ed.updatedAt || null;
}

export interface EditionListSidebarProps {
  editions: SavedEditionSummary[];
  editionId: string | null;
  cadence: NewsletterCadence;
  yearMonthLabel: string;
  editionCadenceFilter: NewsletterCadence | "special" | "all";
  onChangeEditionCadenceFilter: (next: NewsletterCadence | "special" | "all") => void;
  editionStatusFilter: "all" | "draft" | "published";
  onChangeEditionStatusFilter: (next: "all" | "draft" | "published") => void;
  editionSearchQuery: string;
  onChangeEditionSearchQuery: (q: string) => void;
  listViewMode: ListViewMode;
  onChangeListViewMode: (mode: ListViewMode) => void;
  onStartNewThisMonth: () => void;
  onChangeCadence: (next: NewsletterCadence) => void;
  onSelectExistingEdition: (ed: SavedEditionSummary) => void;
  isLoadingEditions?: boolean;
  onDuplicateEdition: (
    ed: SavedEditionSummary,
    e: React.MouseEvent<HTMLButtonElement>,
  ) => void;
  onRequestDeleteEdition: (
    ed: SavedEditionSummary,
    e?: React.MouseEvent<HTMLButtonElement>,
  ) => void;
}

export function EditionListSidebar({
  editions,
  editionId,
  cadence,
  isLoadingEditions = false,
  yearMonthLabel,
  editionCadenceFilter,
  onChangeEditionCadenceFilter,
  editionStatusFilter,
  onChangeEditionStatusFilter,
  editionSearchQuery,
  onChangeEditionSearchQuery,
  listViewMode,
  onChangeListViewMode,
  onStartNewThisMonth,
  onChangeCadence,
  onSelectExistingEdition,
  onDuplicateEdition,
  onRequestDeleteEdition,
}: EditionListSidebarProps) {
  const cadenceMeta = NEWSLETTER_CADENCE_META[cadence];

  const cadenceCounts = NEWSLETTER_CADENCES.reduce<Record<NewsletterCadence, number>>(
    (acc, key) => {
      acc[key] = editions.filter((e) => (e.cadence ?? "monthly") === key).length;
      return acc;
    },
    { daily: 0, weekly: 0, monthly: 0 },
  );
  const specialCount = editions.filter((e) => e.cadence === "special").length;

  const visibleEditions = useMemo(() => {
    const trimmedSearch = editionSearchQuery.trim().toLowerCase();
    return editions.filter((e) => {
      if (
        editionCadenceFilter !== "all" &&
        (e.cadence ?? "monthly") !== editionCadenceFilter
      ) {
        return false;
      }
      if (editionStatusFilter === "published" && e.status !== "published") {
        return false;
      }
      if (editionStatusFilter === "draft" && e.status === "published") {
        return false;
      }
      if (trimmedSearch) {
        const haystack = `${e.title} ${e.slug} ${e.issueDate ?? ""}`.toLowerCase();
        if (!haystack.includes(trimmedSearch)) return false;
      }
      return true;
    });
  }, [editions, editionCadenceFilter, editionStatusFilter, editionSearchQuery]);

  const filterTabs: Array<{ key: NewsletterCadence | "special" | "all"; label: string }> = [
    { key: "all", label: `전체 (${editions.length})` },
    ...NEWSLETTER_CADENCES.map((key) => ({
      key,
      label: `${NEWSLETTER_CADENCE_META[key].label} (${cadenceCounts[key]})`,
    })),
    ...(specialCount > 0 ? [{ key: "special" as const, label: `호외 (${specialCount})` }] : []),
  ];

  const editionActiveFilters: ActiveFilterChip[] = [];
  if (editionStatusFilter !== "all") {
    editionActiveFilters.push({
      key: "status",
      label: `상태: ${editionStatusFilter === "published" ? TERMS.statusPublished : "작성 중"}`,
      onClear: () => onChangeEditionStatusFilter("all"),
    });
  }
  if (editionCadenceFilter !== "all") {
    editionActiveFilters.push({
      key: "cadence",
      label: `${
        editionCadenceFilter === "special"
          ? "호외"
          : NEWSLETTER_CADENCE_META[editionCadenceFilter].label
      }만 보는 중`,
      onClear: () => onChangeEditionCadenceFilter("all"),
    });
  }

  const editionEmptyState =
    visibleEditions.length === 0 ? (
      <p className="text-sm font-medium text-slate-600 py-2 px-1">
        {isLoadingEditions && editions.length === 0
          ? "이전 부동산뉴스를 불러오는 중입니다…"
          : editions.length === 0
            ? `아직 보낸 지난 뉴스가 없습니다. ${cadenceMeta.periodWord} 첫 ${cadenceMeta.label} 부동산뉴스를 시작해 보세요.`
            : "검색 조건에 맞는 부동산뉴스가 없습니다."}
      </p>
    ) : null;

  const isRawEmpty =
    editions.length === 0 &&
    !editionSearchQuery.trim() &&
    editionCadenceFilter === "all" &&
    editionStatusFilter === "all";

  return (
    <WorkspaceListPanel
      testId="magazine-list-slot"
      className="text-slate-900"
      bodyLabel={
        isRawEmpty ? undefined : (
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>
              {isLoadingEditions && editions.length === 0
                ? "지난 뉴스를 가져오는 중이에요"
                : `지난 부동산뉴스 ${visibleEditions.length}건`}
            </span>
            {editions.length > 0 && (
              <button
                type="button"
                data-testid="edition-cadence-filter-toggle-btn"
                onClick={() =>
                  onChangeEditionCadenceFilter(editionCadenceFilter === "all" ? cadence : "all")
                }
                className="inline-flex min-h-[28px] items-center rounded-full border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-xs font-bold text-[#334155] hover:bg-slate-50 hover:text-[#0F172A] cursor-pointer whitespace-nowrap"
              >
                {editionCadenceFilter === "all"
                  ? `${cadenceMeta.label}만 보기`
                  : `전체 ${editions.length}건 보기`}
              </button>
            )}
          </span>
        )
      }
      controls={
        <>
          <div
            data-testid="edition-cadence-create-well"
            className="space-y-2.5 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] p-2.5"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="shrink-0 whitespace-nowrap text-sm font-semibold text-[#334155]">
                보내는 주기
              </span>
              <div
                role="radiogroup"
                aria-label="부동산뉴스 보내는 주기 선택"
                data-testid="quickstart-cadence-selector"
                className="grid min-w-0 flex-1 grid-cols-3 gap-0.5 ios-segmented-track rounded-md border border-[#CBD5E1] bg-slate-100 p-[3px]"
              >
                {NEWSLETTER_CADENCES.map((key) => {
                  const meta = NEWSLETTER_CADENCE_META[key];
                  const selected = cadence === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`quickstart-cadence-${key}`}
                      onClick={() => onChangeCadence(key)}
                      className={`min-h-[44px] rounded px-2 py-1 text-sm font-bold whitespace-nowrap transition-colors cursor-pointer ${
                        selected
                          ? "bg-[#0F172A] text-white shadow-sm"
                          : "border border-transparent bg-transparent text-[#334155] hover:bg-white/80 hover:text-[#0F172A]"
                      }`}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <h2
              data-testid="current-issue-label"
              className="whitespace-normal break-keep leading-snug px-0.5 text-sm font-semibold text-[#475569]"
            >
              {yearMonthLabel} 부동산뉴스
            </h2>

            <button
              type="button"
              data-testid="new-newsletter-btn"
              onClick={onStartNewThisMonth}
              className="w-full min-h-[48px] rounded-md border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-slate-50 shadow-2xs px-4 py-2.5 text-base font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <FilePlus2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{cadenceMeta.newButtonLabel}</span>
            </button>
          </div>

          <div
            data-testid="edition-list-progressive-tools"
            data-progressive-hidden={isRawEmpty ? "true" : "false"}
            className={isRawEmpty ? "hidden" : "space-y-2"}
          >
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={editionSearchQuery}
                onChange={(e) => onChangeEditionSearchQuery(e.target.value)}
                placeholder="제목 또는 날짜 검색..."
                aria-label="이전 호 제목 또는 날짜 검색"
                data-testid="edition-search-input"
                className="w-full min-h-[44px] rounded-md border border-[#94A3B8] bg-white pl-9 pr-3 py-1.5 text-base font-medium text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20 focus:outline-none transition-colors"
              />
            </div>

            <ListToolbar
              viewMode={listViewMode}
              onViewModeChange={onChangeListViewMode}
              activeFilters={editionActiveFilters}
              filterPanel={
                <>
                  <div className="space-y-1">
                    <p className="px-0.5 text-sm font-semibold text-[#334155]">상태</p>
                    <div
                      role="group"
                      aria-label="상태별 보기"
                      className="grid grid-cols-3 gap-0.5 ios-segmented-track rounded-md bg-slate-100 p-[3px]"
                    >
                      {(
                        [
                          { key: "all", label: "전체" },
                          { key: "draft", label: "작성 중" },
                          { key: "published", label: TERMS.statusPublished },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.key}
                          type="button"
                          data-testid={`edition-status-filter-${st.key}`}
                          aria-pressed={editionStatusFilter === st.key}
                          onClick={() => onChangeEditionStatusFilter(st.key)}
                          className={`min-h-[44px] rounded px-2 py-1 text-sm font-bold transition-colors cursor-pointer ${
                            editionStatusFilter === st.key
                              ? "ios-segmented-pill bg-white text-[#0F172A] shadow-2xs"
                              : "text-[#475569] hover:text-[#0F172A]"
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <p className="px-0.5 text-sm font-semibold text-[#334155]">주기</p>
                    <div
                      role="tablist"
                      aria-label="이전 호 주기별 보기"
                      className="flex flex-wrap gap-1.5"
                    >
                      {filterTabs.map((tab) => {
                        const activeFilter = editionCadenceFilter === tab.key;
                        return (
                          <button
                            key={tab.key}
                            type="button"
                            role="tab"
                            aria-selected={activeFilter}
                            data-testid={`edition-filter-${tab.key}`}
                            onClick={() => onChangeEditionCadenceFilter(tab.key)}
                            className={`min-h-[44px] rounded-md border px-2.5 py-1 text-sm font-bold transition-colors cursor-pointer ${
                              activeFilter
                                ? "border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]"
                                : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-slate-50"
                            }`}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              }
            />
          </div>
        </>
      }
    >
      {editionEmptyState ??
        (listViewMode === "simple" ? (
          <DateGroupedList
            items={visibleEditions}
            getDate={editionListDate}
            getKey={(ed) => ed.id}
            ariaLabel="지난 뉴스레터"
            renderRow={(ed) => {
              const isCurrent = editionId === ed.id;
              const resolvedDate = editionListDate(ed);
              const syncedTitle =
                isCurrent && ed.status !== "published" && !ed.title?.trim()
                  ? `${yearMonthLabel} (작성 중)`
                  : editionDisplayTitle(ed);
              return (
                <SimpleListRow
                  testId={`magazine-edition-item-${ed.id}`}
                  title={syncedTitle}
                  date={resolvedDate}
                  dateLabelOverride={
                    isCurrent && ed.status !== "published"
                      ? `${yearMonthLabel}`
                      : formatHumanListTime(resolvedDate)
                  }
                  status={
                    ed.status === "published"
                      ? { label: "보냄", tone: "sent" }
                      : { label: "작성 중", tone: "draft" }
                  }
                  meta={
                    <span data-testid={`edition-cadence-badge-${ed.id}`}>
                      {editionCadenceLabelOf(ed)}
                    </span>
                  }
                  selected={isCurrent}
                  onSelect={() => onSelectExistingEdition(ed)}
                  actions={
                    <>
                      <RowIconActionButton
                        testId={`edition-duplicate-btn-${ed.id}`}
                        label={`${syncedTitle} 복제`}
                        icon={<Copy className="h-4 w-4" aria-hidden="true" />}
                        onClick={(e) => onDuplicateEdition(ed, e)}
                      />
                      <RowIconActionButton
                        testId={`edition-delete-btn-${ed.id}`}
                        label={`${syncedTitle} 삭제`}
                        tone="danger"
                        icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                        onClick={(e) => onRequestDeleteEdition(ed, e)}
                      />
                    </>
                  }
                />
              );
            }}
          />
        ) : (
          <ul className="space-y-2">
            {visibleEditions.map((ed) => {
              const isCurrent = editionId === ed.id;
              const edCadenceLabel = editionCadenceLabelOf(ed);
              return (
                <li key={ed.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    data-testid={`magazine-edition-item-${ed.id}`}
                    data-selected={isCurrent ? "true" : "false"}
                    aria-current={isCurrent ? "true" : undefined}
                    onClick={() => onSelectExistingEdition(ed)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectExistingEdition(ed);
                      }
                    }}
                    className={`group relative w-full min-h-[68px] rounded-lg border p-3 pl-4 text-left transition-colors flex items-start gap-3 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                      isCurrent
                        ? "border-[#1D4ED8] bg-blue-50/50 text-[#0F172A]"
                        : "border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#CBD5E1] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    {isCurrent && (
                      <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] bg-[#1D4ED8]" />
                    )}
                    <ListThumbnail
                      fallbackText={edCadenceLabel}
                      alt={`${editionDisplayTitle(ed)} 표지`}
                    />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-base font-bold text-[#0F172A] whitespace-normal break-keep leading-snug">
                          {editionDisplayTitle(ed)}
                        </span>
                        <span
                          className={`shrink-0 rounded border px-2 py-0.5 text-sm font-semibold ${
                            ed.status === "published"
                              ? "border-emerald-200 bg-emerald-50 text-[#047857]"
                              : "border-[#CBD5E1] bg-slate-100 text-[#475569]"
                          }`}
                        >
                          {ed.status === "published" ? TERMS.statusPublished : "작성 중"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#E2E8F0]">
                        <p className="text-sm font-medium text-[#475569] whitespace-normal break-keep leading-snug min-w-0">
                          <span
                            data-testid={`edition-cadence-badge-${ed.id}`}
                            className="mr-1.5 rounded border border-[#CBD5E1] bg-[#F8FAFC] px-1.5 py-0.5 text-sm font-bold text-[#334155]"
                          >
                            {edCadenceLabel}
                          </span>
                          {ed.slug} · 추천 매물 {ed.dealCount}건
                        </p>
                        <div
                          className={`items-center gap-0.5 shrink-0 transition-opacity ${
                            isCurrent
                              ? "flex"
                              : "hidden sm:group-hover:flex sm:group-focus-within:flex"
                          }`}
                        >
                          <RowIconActionButton
                            testId={`edition-duplicate-btn-${ed.id}`}
                            label={`${ed.title || ed.slug} 복제`}
                            icon={<Copy className="h-4 w-4" aria-hidden="true" />}
                            onClick={(e) => onDuplicateEdition(ed, e)}
                          />
                          <RowIconActionButton
                            testId={`edition-delete-btn-${ed.id}`}
                            label={`${ed.title || ed.slug} 삭제`}
                            tone="danger"
                            icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                            onClick={(e) => onRequestDeleteEdition(ed, e)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ))}
    </WorkspaceListPanel>
  );
}
