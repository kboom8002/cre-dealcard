"use client";

import React from "react";
import {
  DateGroupedList,
  ListThumbnail,
  ListToolbar,
  RowIconActionButton,
  SimpleListRow,
  WorkspaceListPanel,
  type ActiveFilterChip,
} from "@/components/workspace/list/WorkspaceList";
import { Copy, MoreHorizontal, Search, Trash2 } from "lucide-react";
import type { ListViewMode } from "@/components/workspace/list/useListViewMode";
import { formatHumanListTime } from "@/lib/workspace/list-date";
import {
  classifyDealCardOriginGroup,
  summarizeMemoOneLine,
  type DealCardOriginGroup,
  type LinkedImSpecSummary,
  type UnconvertedMemoItem,
} from "@/lib/deal-card/memo-pairing";
import { resolveCard4AreaLabel } from "@/lib/deal-card/card4-schema";
import { POSTURE_LABELS, TERMS } from "@/lib/ux/lexicon";
import { countActiveDealcardsAndMemos } from "@/lib/broker/dealcard-count";
import {
  ORIGIN_GROUP_TABS,
  POSTURE_FILTER_TABS,
  ROUTING_TYPE_BADGE,
  describeDealCardStatus,
  isSampleDealCardItem,
  type BuildingListItem,
  type SimpleListEntry,
} from "./dealcards-types";

export interface DealCardListColumnProps {
  totalVisibleCount: number;
  searchQuery: string;
  viewMode: ListViewMode;
  originGroupFilter: "all" | DealCardOriginGroup;
  postureFilter: "all" | "income" | "owner_value";
  collapsedGroups: Record<DealCardOriginGroup, boolean>;
  showOtherMemos: boolean;
  hiddenNonDealMemoCount: number;
  aiMemoDealCards: BuildingListItem[];
  manualDealCards: BuildingListItem[];
  filteredDealCards: BuildingListItem[];
  filteredUnconvertedMemos: UnconvertedMemoItem[];
  resolvedActiveId: string | null;
  selectedMemoOnly: UnconvertedMemoItem | null;
  syncedServerIds: ReadonlySet<string>;
  ownerUserId?: string | null;
  onCreateNew: () => void;
  onSearchChange: (next: string) => void;
  onViewModeChange: (next: ListViewMode) => void;
  onOriginGroupFilterChange: (next: "all" | DealCardOriginGroup) => void;
  onPostureFilterChange: (next: "all" | "income" | "owner_value") => void;
  onToggleGroupCollapse: (group: DealCardOriginGroup) => void;
  onToggleShowOtherMemos: () => void;
  onSelectDealCard: (id: string) => void;
  onSelectUnconvertedMemo: (memo: UnconvertedMemoItem) => void;
  onDuplicateItem: (item: BuildingListItem, e: React.MouseEvent) => void;
  onDeleteItem: (item: BuildingListItem, e: React.MouseEvent) => void;
  onGenerateFromMemo: (memo: UnconvertedMemoItem) => void;
  onDeleteUnconvertedMemo: (memo: UnconvertedMemoItem, e: React.MouseEvent) => void;
  isSingleUntouchedStarter?: boolean;
  isHydrated?: boolean;
  loadError?: string | null;
  onRetryLoad?: () => void;
  activeItemLabel?: string | null;
  linkedImByBuildingId?: Record<string, LinkedImSpecSummary | null>;
  isLinkedImLoading?: boolean;
}

/** Removes redundant parenthesized Korean timestamps like `(12월 18일(금) 오전 11:49)` from list item titles. */
export function stripDuplicateListTimestamp(raw: string): string {
  return String(raw ?? "")
    .replace(
      /\s*\(\s*\d{1,2}월\s*\d{1,2}일\s*\([일월화수목금토]\)\s*(?:오전|오후)\s*\d{1,2}:\d{2}\s*\)\s*$/g,
      "",
    )
    .trim();
}

export function DealCardListColumn({
  totalVisibleCount,
  searchQuery,
  viewMode,
  originGroupFilter,
  postureFilter,
  collapsedGroups,
  showOtherMemos,
  hiddenNonDealMemoCount,
  aiMemoDealCards,
  manualDealCards,
  filteredDealCards,
  filteredUnconvertedMemos,
  resolvedActiveId,
  selectedMemoOnly,
  syncedServerIds,
  ownerUserId = null,
  onCreateNew,
  onSearchChange,
  onViewModeChange,
  onOriginGroupFilterChange,
  onPostureFilterChange,
  onToggleGroupCollapse,
  onToggleShowOtherMemos,
  onSelectDealCard,
  onSelectUnconvertedMemo,
  onDuplicateItem,
  onDeleteItem,
  onGenerateFromMemo,
  onDeleteUnconvertedMemo,
  isSingleUntouchedStarter = false,
  isHydrated = true,
  loadError = null,
  onRetryLoad,
  activeItemLabel = null,
  linkedImByBuildingId,
  isLinkedImLoading = false,
}: DealCardListColumnProps) {
  const [openMenuItemId, setOpenMenuItemId] = React.useState<string | null>(null);

  const resolveLinkedImForItem = (item: BuildingListItem): LinkedImSpecSummary | null | undefined => {
    if (linkedImByBuildingId) {
      if (item.buildingId && item.buildingId in linkedImByBuildingId) {
        return linkedImByBuildingId[item.buildingId];
      }
      if (item.id in linkedImByBuildingId) {
        return linkedImByBuildingId[item.id];
      }
      return null;
    }
    return item.linkedImSummary;
  };

  const titleCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of filteredDealCards) {
      const base =
        item.managementName?.trim() ||
        (item.card4.headline || "").trim() ||
        item.title ||
        "새 딜카드";
      counts.set(base, (counts.get(base) ?? 0) + 1);
    }
    return counts;
  }, [filteredDealCards]);
  const includeMemosInSimpleList =
    originGroupFilter === "unconverted_memo" ||
    (originGroupFilter === "all" && postureFilter === "all");
  const simpleListDealCards =
    originGroupFilter === "ai_memo"
      ? aiMemoDealCards
      : originGroupFilter === "manual"
      ? manualDealCards
      : originGroupFilter === "unconverted_memo"
      ? []
      : filteredDealCards;
  const simpleListEntries: SimpleListEntry[] = [
    ...(includeMemosInSimpleList ? filteredUnconvertedMemos : []).map(
      (memo): SimpleListEntry => ({ kind: "memo", key: `memo:${memo.id}`, memo })
    ),
    ...simpleListDealCards.map(
      (item): SimpleListEntry => ({ kind: "dealcard", key: `dc:${item.id}`, item })
    ),
  ];

  const activeListFilters: ActiveFilterChip[] = [];
  if (originGroupFilter !== "all") {
    activeListFilters.push({
      key: "origin",
      label: ORIGIN_GROUP_TABS.find((t) => t.id === originGroupFilter)?.chipLabel || "",
      onClear: () => onOriginGroupFilterChange("all"),
    });
  }
  if (postureFilter !== "all") {
    activeListFilters.push({
      key: "posture",
      label: POSTURE_FILTER_TABS.find((t) => t.id === postureFilter)?.chipLabel || "",
      onClear: () => onPostureFilterChange("all"),
    });
  }

  const renderSimpleListRow = (entry: SimpleListEntry) => {
    if (entry.kind === "memo") {
      const memo = entry.memo;
      return (
        <SimpleListRow
          testId={`unconverted-memo-item-${memo.id}`}
          title={summarizeMemoOneLine(memo.memoText, 46) || "빈 메모"}
          date={memo.updatedAt || memo.createdAt}
          dateLabelOverride={formatHumanListTime(memo.updatedAt || memo.createdAt)}
          status={{ label: "메모만 저장", tone: "draft" }}
          selected={selectedMemoOnly?.id === memo.id}
          onSelect={() => onSelectUnconvertedMemo(memo)}
          dataAttrs={{ "data-origin-group": "unconverted_memo" }}
          actions={
            <RowIconActionButton
              testId={`unconverted-memo-delete-${memo.id}`}
              label={`${summarizeMemoOneLine(memo.memoText, 24) || "빈 메모"} 삭제`}
              tone="danger"
              icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
              onClick={(e) => onDeleteUnconvertedMemo(memo, e)}
            />
          }
        />
      );
    }
    const item = entry.item;
    const itemDate =
      (item as BuildingListItem & { updatedAtIso?: string }).updatedAtIso || item.updatedAt;
    const linkedImSummary = resolveLinkedImForItem(item);
    const { statusTitle, simpleStatus, draftWarningLabel, rowTitle } = describeDealCardStatus(
      item,
      { linkedImSummary, isLinkedImLoading },
    );
    const isSelected = !selectedMemoOnly && item.id === resolvedActiveId;
    const isSample = isSampleDealCardItem(item, syncedServerIds);
    const cleanHeadline = (item.card4.headline || "").trim();
    const primaryLineTitle =
      item.managementName?.trim() ||
      (cleanHeadline
        ? rowTitle.includes("(사본)") && !cleanHeadline.includes("(사본)")
          ? `${cleanHeadline} (사본)`
          : cleanHeadline
        : rowTitle);
    const isDuplicateTitle = (titleCounts.get(primaryLineTitle) ?? 0) > 1;
    const tieBreaker = isDuplicateTitle
      ? item.internalCode?.trim() || formatHumanListTime(itemDate)
      : item.internalCode?.trim() || "";
    const line1Text = [
      isSample ? "[체험 예시]" : null,
      primaryLineTitle,
      tieBreaker ? `(${tieBreaker})` : null,
    ]
      .filter(Boolean)
      .join(" ");

    const regionPart = (item.card4.region || item.region || "").trim();
    const usePart = (item.card4.use || item.use || "").trim();
    const areaPart = resolveCard4AreaLabel(item.card4) || (item.card4.area || "").trim();
    const pricePart = (item.card4.priceBand || item.priceBand || "").trim();
    const normMeta = (s: string) => s.replace(/\s*[,·]\s*/g, " ").replace(/\s+/g, " ").trim();
    const includeRegionInLine2 =
      Boolean(regionPart) && !normMeta(primaryLineTitle).includes(normMeta(regionPart));
    const line2Text = [
      pricePart,
      areaPart,
      usePart,
      includeRegionInLine2 ? regionPart : "",
    ]
      .filter(Boolean)
      .join(" · ");

    const statusBadgeClass =
      simpleStatus.tone === "warn"
        ? "text-[#B91C1C]"
        : simpleStatus.tone === "sent"
        ? "text-[#047857]"
        : simpleStatus.tone === "ready"
        ? "text-[#1E40AF]"
        : "text-[#475569]";

    const isMoreOpen = openMenuItemId === item.id;

    return (
      <div
        key={item.id}
        data-testid={`dealcard-item-${item.id}`}
        data-list-row="simple"
        data-selected={isSelected ? "true" : "false"}
        aria-current={isSelected ? "true" : undefined}
        data-origin-group={classifyDealCardOriginGroup(item)}
        className={`group relative rounded-xl border py-2.5 pl-4 pr-2.5 transition-colors ${
          isSelected
            ? "border-[#1E40AF] bg-blue-50/50"
            : "border-[#CBD5E1] bg-white hover:border-[#64748B] hover:bg-[#F8FAFC]"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectDealCard(item.id)}
            aria-current={isSelected ? "true" : undefined}
            className="min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] rounded"
          >
            {/* Line 1: 관리명/제목 (1줄 고정으로 3줄 밀림 및 배지 잘림 방지) */}
            <div
              title={line1Text}
              className={`block w-full min-w-0 line-clamp-1 text-base font-bold break-keep leading-snug ${
                isSelected ? "text-[#1E40AF]" : "text-[#0F172A]"
              }`}
            >
              {isSelected && (
                <span aria-hidden="true" className="mr-1">
                  ✓
                </span>
              )}
              {line1Text}
            </div>

            {/* Line 2: 가격대 · 면적 · 용도 · 권역 (21px 390px에서도 핵심 비교 수치 보존) */}
            {line2Text && (
              <div className="mt-0.5 line-clamp-2 text-sm font-medium text-[#475569] break-keep leading-snug">
                {line2Text}
              </div>
            )}

            {/* Line 3: 상태 + 날짜 */}
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-sm min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span
                  data-testid={`dealcard-status-badge-${item.id}`}
                  title={statusTitle}
                  className={`inline-flex items-center gap-1 font-semibold whitespace-nowrap shrink-0 ${statusBadgeClass}`}
                >
                  {simpleStatus.tone === "warn" && <span aria-hidden="true">▲</span>}
                  <span>{simpleStatus.label}</span>
                </span>
                {draftWarningLabel && (
                  <span
                    data-testid={`dealcard-draft-warning-${item.id}`}
                    className="inline-flex items-center gap-1 rounded-[6px] bg-rose-50 px-1.5 py-0.5 text-sm font-semibold text-[#B91C1C] whitespace-nowrap shrink-0"
                  >
                    <span aria-hidden="true">▲</span>
                    <span>{draftWarningLabel}</span>
                  </span>
                )}
              </div>
              <span
                data-testid={`dealcard-item-${item.id}-date`}
                className="ml-auto text-sm font-semibold tabular-nums text-[#64748B] whitespace-nowrap shrink-0"
              >
                {formatHumanListTime(itemDate)}
              </span>
            </div>
          </button>

          <button
            type="button"
            data-testid={`dealcard-more-${item.id}`}
            aria-label={`${primaryLineTitle} ${item.card4.region || item.region || ""} ${item.priceBand || ""} 더보기`.replace(/\s+/g, " ").trim()}
            aria-expanded={isMoreOpen}
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuItemId((prev) => (prev === item.id ? null : item.id));
            }}
            className="min-h-[44px] min-w-[44px] shrink-0 inline-flex items-center justify-center rounded-[10px] bg-white text-[#475569] hover:bg-[#F1F5F9] cursor-pointer"
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {isMoreOpen && (
          <div
            data-testid={`dealcard-more-actions-${item.id}`}
            className="mt-2 pt-2 border-t border-[#E2E8F0] flex items-center justify-end gap-1.5"
          >
            <RowIconActionButton
              testId={`dealcard-duplicate-${item.id}`}
              label={`${primaryLineTitle} 복제`}
              icon={<Copy className="h-4 w-4" aria-hidden="true" />}
              onClick={(e) => {
                setOpenMenuItemId(null);
                onDuplicateItem(item, e);
              }}
            />
            <RowIconActionButton
              testId={`dealcard-delete-${item.id}`}
              label={`${primaryLineTitle} ${isSingleUntouchedStarter ? "입력 비우기" : "삭제"}`}
              tone="danger"
              icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
              onClick={(e) => {
                setOpenMenuItemId(null);
                onDeleteItem(item, e);
              }}
            />
          </div>
        )}
      </div>
    );
  };

  const renderDealCardRow = (item: BuildingListItem) => {
    const isSelected = !selectedMemoOnly && item.id === resolvedActiveId;
    const itemPosture = item.card4.posture || "income";
    const postureLabel = POSTURE_LABELS[itemPosture].shortBadge;
    const originGroup = classifyDealCardOriginGroup(item);
    const memoPreview = summarizeMemoOneLine(item.memoText, 24);
    const linkedImSummary = resolveLinkedImForItem(item);
    const { hasConflict, isCardReady, statusTitle, simpleStatus, draftWarningLabel, rowTitle } =
      describeDealCardStatus(item, { linkedImSummary, isLinkedImLoading });
    const privateCodeLabel = [
      item.internalCode?.trim() ? `[${item.internalCode.trim()}]` : null,
      item.managementName?.trim() || null,
    ]
      .filter(Boolean)
      .join(" ");
    const isSample = isSampleDealCardItem(item, syncedServerIds);
    const thumbFallback =
      (item.card4.region || item.region || item.title || "").trim().split(/\s+/).pop() || "";
    const thumbSrc =
      item.status === "sent" && syncedServerIds.has(item.id)
        ? `/api/og/deal/${encodeURIComponent(item.id)}/kakao-v2`
        : null;

    return (
      <div
        key={item.id}
        role="button"
        tabIndex={0}
        aria-current={isSelected ? "true" : undefined}
        data-selected={isSelected ? "true" : "false"}
        data-origin-group={originGroup}
        data-testid={`dealcard-item-${item.id}`}
        onClick={() => onSelectDealCard(item.id)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelectDealCard(item.id);
          }
        }}
        className={`group relative min-h-[68px] p-3 pl-4 rounded-xl border transition-colors cursor-pointer flex flex-col justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
          isSelected
            ? "bg-blue-50/50 border-[#1E40AF]"
            : "bg-white border-[#CBD5E1] hover:border-[#64748B] hover:bg-[#F8FAFC]"
        }`}
      >
        {isSelected && (
          <div className="absolute left-0 top-2 bottom-2 w-[3px] bg-[#1E40AF]" />
        )}

        <div className="flex items-start gap-2.5">
          <ListThumbnail
            src={thumbSrc}
            fallbackText={thumbFallback}
            alt={`${item.title || "딜카드"} 카톡 미리보기`}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                {isSample && (
                  <span
                    data-testid="dealcard-list-sample-badge"
                    className="inline-flex shrink-0 items-center rounded-[6px] bg-amber-50 px-1.5 py-0.5 text-sm font-bold text-[#B45309]"
                  >
                    [체험 예시]
                  </span>
                )}
                <h3
                  data-single-line-title="true"
                  title={item.card4.headline || item.title}
                  className={`text-base break-keep font-bold ${
                    isSelected ? "text-[#1E40AF]" : "text-[#0F172A]"
                  }`}
                >
                  {item.awaitingMemoGeneration && !item.region
                    ? "새 메모 · 딜카드 작성 중"
                    : stripDuplicateListTimestamp(
                        (item.card4.headline || "").trim() || item.title || "새 딜카드",
                      )}
                </h3>
                {(() => {
                  const cleanHl = stripDuplicateListTimestamp((item.card4.headline || "").trim());
                  const cleanTitle = stripDuplicateListTimestamp((item.title || "").trim());
                  if (!cleanHl || !cleanTitle || cleanHl === cleanTitle) return null;
                  return (
                    <span className="text-sm font-medium text-[#475569] break-keep">
                      · {cleanTitle}
                    </span>
                  );
                })()}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <span
                  data-testid={`dealcard-status-badge-${item.id}`}
                  title={statusTitle}
                  className={`text-sm px-2 py-0.5 rounded-[6px] font-semibold shrink-0 inline-flex items-center gap-1 ${
                    simpleStatus.tone === "warn" || hasConflict
                      ? "bg-rose-50 text-[#B91C1C]"
                      : item.status === "sent"
                      ? "bg-emerald-50 text-[#047857]"
                      : isCardReady
                      ? "bg-blue-50 text-[#1E40AF]"
                      : "bg-slate-100 text-[#475569]"
                  }`}
                >
                  {(simpleStatus.tone === "warn" || hasConflict) && (
                    <span aria-hidden="true">▲</span>
                  )}
                  <span>{simpleStatus.label}</span>
                </span>
                {draftWarningLabel && (
                  <span
                    data-testid={`dealcard-draft-warning-${item.id}`}
                    className="text-sm px-2 py-0.5 rounded-[6px] font-semibold shrink-0 bg-rose-50 text-[#B91C1C] inline-flex items-center gap-1"
                  >
                    <span aria-hidden="true">▲</span>
                    <span>{draftWarningLabel}</span>
                  </span>
                )}
              </div>
            </div>

            {privateCodeLabel && (
              <p
                data-testid={`dealcard-private-label-${item.id}`}
                className="mt-1 text-sm font-semibold text-[#1E40AF] break-keep"
              >
                🔒 {privateCodeLabel}
              </p>
            )}

            {memoPreview && (
              <p
                data-testid={`dealcard-paired-memo-preview-${item.id}`}
                className="mt-1.5 text-sm text-[#475569] bg-[#F8FAFC] px-2.5 py-1 rounded-md break-keep"
              >
                📝 {memoPreview}
              </p>
            )}

            <div className="mt-1.5 pt-1.5 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap text-sm text-[#475569] font-medium break-keep">
                <span className="font-bold text-[#0F172A]">
                  {item.priceBand || "가격 미입력"}
                </span>
                {item.card4.area ? (
                  <>
                    <span>·</span>
                    <span>{item.card4.area}</span>
                  </>
                ) : null}
                <span>·</span>
                <span>{postureLabel}</span>
              </div>

              <div
                className={`items-center gap-0.5 shrink-0 transition-opacity ${
                  isSelected
                    ? "flex"
                    : "hidden sm:group-hover:flex sm:group-focus-within:flex"
                }`}
              >
                <RowIconActionButton
                  testId={`dealcard-duplicate-${item.id}`}
                  label={`${rowTitle} 복제`}
                  icon={<Copy className="h-4 w-4" aria-hidden="true" />}
                  onClick={(e) => onDuplicateItem(item, e)}
                />
                <RowIconActionButton
                  testId={`dealcard-delete-${item.id}`}
                  label={`${rowTitle} ${isSingleUntouchedStarter ? "입력 비우기" : "삭제"}`}
                  tone="danger"
                  icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                  onClick={(e) => onDeleteItem(item, e)}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderUnconvertedMemoRow = (memo: UnconvertedMemoItem) => {
    const isSelected = selectedMemoOnly?.id === memo.id;
    const preview = summarizeMemoOneLine(memo.memoText, 46);
    const badgeLabel = ROUTING_TYPE_BADGE[memo.routingType] || "매물 메모";

    return (
      <div
        key={memo.id}
        role="button"
        tabIndex={0}
        aria-current={isSelected ? "true" : undefined}
        data-selected={isSelected ? "true" : "false"}
        data-origin-group="unconverted_memo"
        data-testid={`unconverted-memo-item-${memo.id}`}
        onClick={() => onSelectUnconvertedMemo(memo)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelectUnconvertedMemo(memo);
          }
        }}
        className={`group relative min-h-[68px] p-3 pl-4 rounded-xl border transition-colors cursor-pointer flex flex-col justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
          isSelected
            ? "bg-blue-50/50 border-[#1D4ED8]"
            : "bg-amber-50/40 border-amber-300 hover:border-[#64748B] hover:bg-amber-50/70"
        }`}
      >
        {isSelected && (
          <div className="absolute left-0 top-2 bottom-2 w-[3px] bg-[#1D4ED8]" />
        )}

        <div className="flex items-start gap-2.5">
          <p className="text-sm font-bold text-[#0F172A] break-keep leading-snug">
            📝 {preview || "빈 메모"}
          </p>
          <span className="text-sm px-2 py-0.5 rounded-[6px] font-semibold shrink-0 bg-amber-50 text-[#B45309]">
            미생성
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mt-2 pt-1.5 border-t border-amber-200/70">
          <span className="text-sm text-[#475569] font-medium">{badgeLabel}</span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid={`unconverted-memo-generate-${memo.id}`}
              onClick={(e) => {
                e.stopPropagation();
                onGenerateFromMemo(memo);
              }}
              className="min-h-[44px] text-sm font-bold px-3 py-1 rounded-md bg-[#1E293B] hover:bg-[#1D1D1F] text-white cursor-pointer"
            >
              딜카드 생성
            </button>
            <RowIconActionButton
              testId={`unconverted-memo-delete-${memo.id}`}
              label={`${summarizeMemoOneLine(memo.memoText, 24) || "빈 메모"} 삭제`}
              tone="danger"
              icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
              onClick={(e) => onDeleteUnconvertedMemo(memo, e)}
            />
          </div>
        </div>
      </div>
    );
  };

  const isRawEmpty =
    totalVisibleCount === 0 &&
    !searchQuery.trim() &&
    originGroupFilter === "all" &&
    postureFilter === "all" &&
    hiddenNonDealMemoCount === 0;

  const rawVisibleMemos =
    viewMode === "simple"
      ? includeMemosInSimpleList
        ? filteredUnconvertedMemos
        : []
      : originGroupFilter === "all" || originGroupFilter === "unconverted_memo"
      ? filteredUnconvertedMemos
      : [];

  const canonicalCounts = countActiveDealcardsAndMemos(
    simpleListDealCards,
    rawVisibleMemos,
    {
      ownerId: ownerUserId ?? null,
      syncedServerIds,
    }
  );
  const visibleCardCount = canonicalCounts.cardIds.length;
  const visibleMemoCount = canonicalCounts.memoIds.length;
  const isListFiltered = Boolean(
    searchQuery.trim() || originGroupFilter !== "all" || postureFilter !== "all"
  );
  const totalCombinedCount = canonicalCounts.total;
  const listBodyLabel = isRawEmpty
    ? undefined
    : isListFiltered
    ? visibleMemoCount > 0
      ? `검색 결과 딜카드 ${visibleCardCount}건 · 미변환 메모 ${visibleMemoCount}건 (총 ${totalCombinedCount}건)`
      : `검색 결과 딜카드 ${visibleCardCount}건`
    : visibleMemoCount > 0
    ? `딜카드 ${visibleCardCount}건 · 미변환 메모 ${visibleMemoCount}건 (총 ${totalCombinedCount}건)`
    : `딜카드 ${visibleCardCount}건`;

  return (
    <WorkspaceListPanel
      testId="dealcard-airtable-list"
      bodyLabel={listBodyLabel}
      controls={
        <>
          <span className="sr-only">내 딜카드 목록</span>
          <button
            type="button"
            onClick={onCreateNew}
            data-testid="workspace-new-dealcard-btn"
            className="w-full min-h-[48px] xl:min-h-[48px] rounded-[10px] font-bold text-base flex items-center justify-center gap-2 transition-colors cursor-pointer max-xl:border-[#1D4ED8] max-xl:bg-[#1D4ED8] max-xl:hover:bg-[#1E40AF] max-xl:text-white border xl:border-[#64748B] xl:bg-white xl:hover:bg-slate-50 xl:text-[#0F172A]"
          >
            <span>+ 새 딜카드 만들기</span>
          </button>

          <div
            data-testid="dealcard-list-progressive-tools"
            data-progressive-hidden={isRawEmpty ? "true" : "false"}
            className={isRawEmpty ? "hidden" : "space-y-1.5 xl:space-y-2"}
          >
            <div className="relative">
              <label htmlFor="dealcard-search-input" className="sr-only">
                딜카드 및 원본 메모 검색
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                aria-hidden="true"
              />
              <input
                id="dealcard-search-input"
                data-testid="dealcard-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="지역·용도·메모 검색"
                className="w-full min-h-[44px] pl-9 pr-3 rounded-md bg-white border border-[#64748B] hover:border-[#334155] text-base font-medium text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#1E40AF] focus:ring-2 focus:ring-[#1E40AF]/20 transition-colors"
              />
            </div>

            <ListToolbar
              viewMode={viewMode}
              onViewModeChange={onViewModeChange}
              activeFilters={activeListFilters}
              filterPanel={
                <>
                  <p className="px-0.5 text-sm font-semibold text-[#334155]">생성 방식</p>
                  <div
                    role="tablist"
                    aria-label="생성 방식 및 메모 그룹별 보기"
                    data-testid="dealcard-group-switcher"
                    className="flex flex-wrap gap-0.5 p-[3px] rounded-md ios-segmented-track bg-slate-100 border border-[#CBD5E1]"
                  >
                    {ORIGIN_GROUP_TABS.map((tab) => {
                      const active = originGroupFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          data-testid={`dealcard-group-tab-${tab.id}`}
                          onClick={() => onOriginGroupFilterChange(tab.id)}
                          className={`min-h-[44px] flex-1 min-w-[68px] px-2 py-1 rounded-[4px] text-sm font-bold leading-snug break-keep text-center flex items-center justify-center transition-colors cursor-pointer ${
                            active
                              ? "ios-segmented-pill bg-white text-[#0F172A] border border-[#64748B]"
                              : "text-[#475569] hover:text-[#0F172A]"
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  <p className="px-0.5 pt-1 text-sm font-semibold text-[#334155]">매물 유형</p>
                  <div
                    role="tablist"
                    aria-label="매물 유형별 보기"
                    data-testid="dealcard-posture-switcher"
                    className="grid grid-cols-3 gap-0.5 p-[3px] rounded-md ios-segmented-track bg-slate-100 border border-[#CBD5E1]"
                  >
                    {POSTURE_FILTER_TABS.map((tab) => {
                      const active = postureFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          data-testid={`dealcard-posture-tab-${tab.id}`}
                          onClick={() => onPostureFilterChange(tab.id)}
                          className={`min-h-[44px] px-2 py-1 rounded-[4px] text-sm font-bold leading-snug break-keep text-center flex items-center justify-center transition-colors cursor-pointer ${
                            active
                              ? "ios-segmented-pill bg-white text-[#0F172A] border border-[#64748B]"
                              : "text-[#475569] hover:text-[#0F172A]"
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </>
              }
            />
          </div>
        </>
      }
    >
      <div className="space-y-3" role={viewMode === "detailed" ? "list" : undefined}>
        {totalVisibleCount === 0 && loadError ? (
          <div
            role="alert"
            data-testid="dealcards-load-error-state"
            className="flex flex-col items-center justify-center rounded-xl border border-amber-300 bg-amber-50 p-5 text-center space-y-3"
          >
            <p className="text-sm font-bold text-[#92400E] break-keep">
              {loadError}
            </p>
            <p className="text-sm font-medium text-[#78350F] break-keep">
              쓰던 메모는 그대로 안전합니다.
            </p>
            {onRetryLoad && (
              <button
                type="button"
                data-testid="dealcards-retry-load-btn"
                onClick={onRetryLoad}
                className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-amber-400 bg-white px-4 py-2 text-sm font-bold text-[#92400E] hover:bg-amber-100 cursor-pointer"
              >
                다시 불러오기
              </button>
            )}
          </div>
        ) : totalVisibleCount === 0 && (searchQuery.trim() || postureFilter !== "all" || originGroupFilter !== "all") ? (
          <div
            data-testid={searchQuery.trim() ? "dealcard-empty-search" : "dealcard-empty-filter"}
            className="p-5 rounded-lg bg-white border border-[#CBD5E1] text-center space-y-3"
          >
            <p className="text-sm font-bold text-[#0F172A] break-keep">
              검색·필터 결과 없음 · 현재 편집 중: {activeItemLabel || "선택된 매물 없음"}
            </p>
            {searchQuery.trim() && (
              <p className="text-sm font-medium text-[#475569] break-keep">
                &lsquo;{searchQuery.trim()}&rsquo; 일치 항목이 없습니다.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2">
              {searchQuery.trim() && (
                <button
                  type="button"
                  data-testid="dealcard-clear-search-btn"
                  onClick={() => onSearchChange("")}
                  className="min-h-[44px] px-4 py-2 rounded-md bg-slate-100 hover:bg-slate-200 text-[#0F172A] border border-[#CBD5E1] text-sm font-semibold transition-colors cursor-pointer"
                >
                  검색어 지우기
                </button>
              )}
              {(postureFilter !== "all" || originGroupFilter !== "all") && (
                <button
                  type="button"
                  data-testid="dealcard-clear-filter-btn"
                  onClick={() => {
                    onPostureFilterChange("all");
                    onOriginGroupFilterChange("all");
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-md bg-slate-100 hover:bg-slate-200 text-[#0F172A] border border-[#CBD5E1] text-sm font-semibold transition-colors cursor-pointer"
                >
                  전체 보기
                </button>
              )}
            </div>
          </div>
        ) : viewMode === "simple" ? (
          <>
            {simpleListEntries.length > 0 ? (
              <DateGroupedList
                items={simpleListEntries}
                getDate={(entry) =>
                  entry.kind === "memo"
                    ? entry.memo.updatedAt || entry.memo.createdAt
                    : (entry.item as BuildingListItem & { updatedAtIso?: string }).updatedAtIso ||
                      entry.item.updatedAt
                }
                getKey={(entry) => entry.key}
                renderRow={renderSimpleListRow}
                ariaLabel="내 딜카드 목록"
              />
            ) : !isHydrated ? (
              <p
                data-testid="dealcard-loading-simple"
                className="px-3 py-4 rounded-lg bg-slate-50 border border-slate-200 text-sm font-medium text-[#475569] text-center"
              >
                매물 목록을 불러오는 중입니다…
              </p>
            ) : (
              <p
                data-testid="dealcard-empty-simple"
                className="px-3.5 py-4 rounded-lg bg-white border border-[#CBD5E1] text-sm font-semibold text-[#475569] text-center leading-relaxed break-keep"
              >
                아직 만든 딜카드가 없어요. 매물 메모를 붙여넣으면 30초 만에 첫 카드가 만들어집니다.
              </p>
            )}
            {includeMemosInSimpleList && hiddenNonDealMemoCount > 0 && (
              <button
                type="button"
                data-testid="toggle-other-memos-btn"
                onClick={onToggleShowOtherMemos}
                className="w-full min-h-[44px] px-3 py-1.5 rounded-md bg-white hover:bg-slate-50 text-[#334155] border border-[#CBD5E1] text-sm font-semibold transition-colors cursor-pointer"
              >
                {showOtherMemos
                  ? "매수 조건·일정 메모 숨기기"
                  : `매수 조건·일정 메모 ${hiddenNonDealMemoCount}건 함께 보기`}
              </button>
            )}
          </>
        ) : (
          <>
            {(originGroupFilter === "all" || originGroupFilter === "unconverted_memo") && (
              <div
                data-testid="dealcard-group-section-unconverted_memo"
                className="space-y-2"
              >
                <button
                  type="button"
                  onClick={() => onToggleGroupCollapse("unconverted_memo")}
                  aria-expanded={!collapsedGroups.unconverted_memo}
                  className="w-full min-h-[44px] flex items-center justify-between px-3 py-1.5 rounded-md bg-white border border-[#CBD5E1] hover:bg-slate-50 text-[#0F172A] text-sm font-bold transition-colors cursor-pointer"
                >
                  <span>딜카드 미생성 메모 ({filteredUnconvertedMemos.length}건)</span>
                  <span>{collapsedGroups.unconverted_memo ? "▸" : "▾"}</span>
                </button>
                {!collapsedGroups.unconverted_memo && (
                  <div className="space-y-2">
                    {filteredUnconvertedMemos.length > 0 ? (
                      filteredUnconvertedMemos.map((memo) => renderUnconvertedMemoRow(memo))
                    ) : (
                      <p className="px-3 py-3 rounded-lg bg-white border border-[#CBD5E1] text-sm text-[#475569] text-center break-keep">
                        보관 중인 미생성 매물 메모가 없습니다.
                      </p>
                    )}

                    {hiddenNonDealMemoCount > 0 && (
                      <button
                        type="button"
                        data-testid="toggle-other-memos-btn"
                        onClick={onToggleShowOtherMemos}
                        className="w-full min-h-[44px] px-3 py-1.5 rounded-md bg-white hover:bg-slate-50 border border-[#CBD5E1] text-[#334155] text-sm font-semibold transition-colors cursor-pointer"
                      >
                        {showOtherMemos
                          ? "매수 조건·일정 메모 숨기기"
                          : `매수 조건·일정 메모 ${hiddenNonDealMemoCount}건 함께 보기`}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {(originGroupFilter === "all" || originGroupFilter === "ai_memo") && (
              <div
                data-testid="dealcard-group-section-ai_memo"
                className="space-y-2"
              >
                <button
                  type="button"
                  onClick={() => onToggleGroupCollapse("ai_memo")}
                  aria-expanded={!collapsedGroups.ai_memo}
                  className="w-full min-h-[44px] flex items-center justify-between px-3 py-1.5 rounded-md bg-white border border-[#CBD5E1] hover:bg-slate-50 text-[#0F172A] text-sm font-bold transition-colors cursor-pointer"
                >
                  <span>AI 메모 생성 딜카드 ({aiMemoDealCards.length}건)</span>
                  <span>{collapsedGroups.ai_memo ? "▸" : "▾"}</span>
                </button>
                {!collapsedGroups.ai_memo &&
                  (aiMemoDealCards.length > 0 ? (
                    <div className="space-y-2">
                      {aiMemoDealCards.map((item) => renderDealCardRow(item))}
                    </div>
                  ) : (
                    originGroupFilter === "ai_memo" && (
                      <p className="px-3 py-4 rounded-lg bg-white border border-[#CBD5E1] text-sm text-[#475569] text-center break-keep">
                        메모로 생성한 딜카드가 아직 없습니다.
                      </p>
                    )
                  ))}
              </div>
            )}

            {(originGroupFilter === "all" || originGroupFilter === "manual") &&
              (originGroupFilter === "manual" || manualDealCards.length > 0) && (
                <div
                  data-testid="dealcard-group-section-manual"
                  className="space-y-2"
                >
                  <button
                    type="button"
                    onClick={() => onToggleGroupCollapse("manual")}
                    aria-expanded={!collapsedGroups.manual}
                    className="w-full min-h-[44px] flex items-center justify-between px-3 py-1.5 rounded-md bg-white border border-[#CBD5E1] hover:bg-slate-50 text-[#0F172A] text-sm font-bold transition-colors cursor-pointer"
                  >
                    <span>직접 작성 딜카드 ({manualDealCards.length}건)</span>
                    <span>{collapsedGroups.manual ? "▸" : "▾"}</span>
                  </button>
                  {!collapsedGroups.manual &&
                    (manualDealCards.length > 0 ? (
                      <div className="space-y-2">
                        {manualDealCards.map((item) => renderDealCardRow(item))}
                      </div>
                    ) : (
                      <p className="px-3 py-4 rounded-lg bg-white border border-[#CBD5E1] text-sm text-[#475569] text-center break-keep">
                        메모 없이 직접 입력한 딜카드가 아직 없습니다.
                      </p>
                    ))}
                </div>
              )}
          </>
        )}
      </div>
    </WorkspaceListPanel>
  );
}
