"use client";

import React from "react";
import { Copy, RefreshCw, Search, Trash2 } from "lucide-react";
import { IM_POSTURE_LABELS, TERMS } from "@/lib/ux/lexicon";
import { formatHumanListTime } from "@/lib/workspace/list-date";
import { stripInternalTestPrefix } from "@/lib/workspace/strip-internal-test-prefix";
import { formatKoreanCurrencyReadout } from "@/lib/rent-roll/tsv-parser";
import type { ListViewMode } from "@/components/workspace/list/useListViewMode";
import {
  WorkspaceListPanel,
  ListToolbar,
  SimpleListRow,
  DateGroupedList,
  ListThumbnail,
  RowIconActionButton,
} from "@/components/workspace/list/WorkspaceList";
import {
  IM_POSTURE_FILTER_TABS,
  isSampleSeedImItem,
  resolveKnownTestAssetUrl,
  resolveRenderablePhotoSrc,
  type ImListItem,
  type ImPostureFilterKey,
} from "./im-workspace-types";

function sanitizeImListTitle(raw?: string | null): string {
  const trimmed = (raw || "").trim();
  const stripped = stripInternalTestPrefix(trimmed);
  return stripped || trimmed || "새 IM";
}

export function formatHumanImVersionLabel(rawLabel?: string | null): string {
  const clean = String(rawLabel ?? "").replace(/★/g, "").trim();
  if (!clean) return "";
  const vMatch = clean.match(/^v(\d+)\s*(고객\s*공개\s*중|공개\s*중|발행됨)?$/i);
  if (vMatch) {
    return vMatch[2] ? `고객 공개 중 · ${vMatch[1]}차 수정본` : `${vMatch[1]}차 수정본`;
  }
  return clean;
}

function buildSimpleRowMetaParts(item: ImListItem): { primary: string; versionTag: string } {
  const tokens = String(item.address || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const guDong = tokens
    .filter((t) => /(?:구|군|동|읍|면|가)$/.test(t) && !/특별시|광역시|특별자치/.test(t))
    .slice(0, 2)
    .join(" ");
  const priceStr =
    item.askingPriceManwon && item.askingPriceManwon > 0
      ? formatKoreanCurrencyReadout(item.askingPriceManwon).replace(/^=\s*/, "")
      : "";
  const versionTag =
    item.versionLabel &&
    item.versionLabel !== TERMS.statusPublished &&
    item.versionLabel !== TERMS.statusDraft
      ? formatHumanImVersionLabel(item.versionLabel)
      : "";
  return {
    primary: [guDong, priceStr].filter(Boolean).join(" · "),
    versionTag,
  };
}

export interface ImListSidebarProps {
  filteredItems: ImListItem[];
  selectedItemId: string;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  viewMode: ListViewMode;
  onViewModeChange: (m: ListViewMode) => void;
  postureFilter: ImPostureFilterKey;
  onPostureFilterChange: (next: ImPostureFilterKey) => void;
  onCreateNew: () => void;
  onSelectItem: (id: string) => void;
  onDuplicateItem: (item: ImListItem, e: React.MouseEvent) => void;
  onDeleteItem: (item: ImListItem, e: React.MouseEvent) => void;
  loadError?: string | null;
  onRetryLoad?: () => void;
  isSyncing?: boolean;
  isTruncated?: boolean;
}

export function ImListSidebar({
  filteredItems,
  selectedItemId,
  searchQuery,
  onSearchChange,
  viewMode,
  onViewModeChange,
  postureFilter,
  onPostureFilterChange,
  onCreateNew,
  onSelectItem,
  onDuplicateItem,
  onDeleteItem,
  loadError = null,
  onRetryLoad,
  isSyncing = false,
  isTruncated = false,
}: ImListSidebarProps) {
  const activeImPostureTab =
    postureFilter !== "all"
      ? IM_POSTURE_FILTER_TABS.find((tab) => tab.id === postureFilter)
      : undefined;
  const isBlankLocalStub = (it: ImListItem) =>
    !it.documentId &&
    it.status !== "published" &&
    (!it.title || it.title.trim() === "새 IM") &&
    !String(it.address || "").trim() &&
    (!it.askingPriceManwon || it.askingPriceManwon <= 0) &&
    /^im-doc-fresh-|^bld-fresh-/.test(String(it.id || ""));
  const nonSampleItems = filteredItems.filter((it) => !isSampleSeedImItem(it));
  const realCount = nonSampleItems.filter((it) => !isBlankLocalStub(it)).length;
  const blankStubCount = nonSampleItems.length - realCount;
  const hasActiveFilter = Boolean(searchQuery.trim()) || postureFilter !== "all";
  const isRawEmpty =
    filteredItems.length === 0 && !searchQuery.trim() && postureFilter === "all" && !loadError;

  return (
    <WorkspaceListPanel
      testId="im-list-slot"
      bodyLabel={
        loadError ? (
          realCount > 0 ? (
            <span data-testid="im-list-error-status">
              전체 건수 확인 불가 · 기기 보관 {realCount}건
            </span>
          ) : (
            <span data-testid="im-list-error-status">
              제안서(IM) 확인 불가 · 다시 시도
            </span>
          )
        ) : isSyncing ? (
          realCount > 0 ? (
            <span data-testid="im-list-syncing-status">
              제안서(IM) 동기화 확인 중 · 임시 {realCount}건
            </span>
          ) : (
            <span data-testid="im-list-syncing-status">
              제안서(IM) 목록 확인 중...
            </span>
          )
        ) : hasActiveFilter ? (
          <>검색 결과 {realCount}건</>
        ) : isRawEmpty || realCount > 0 ? (
          <>
            보유 제안서(IM) {realCount}
            {isTruncated ? "건+" : "건"}
          </>
        ) : (
          <>체험 예시 · 내 제안서 0건</>
        )
      }
      controls={
        <>
          <button
            type="button"
            data-testid="im-create-new-btn"
            onClick={onCreateNew}
            className="w-full min-h-[48px] xl:min-h-[44px] px-4 py-2 max-xl:bg-[#1D4ED8] max-xl:hover:bg-[#1E40AF] max-xl:text-white max-xl:border-[#1D4ED8] xl:bg-white xl:hover:bg-slate-50 xl:text-[#0F172A] xl:border-[#64748B] border rounded-[10px] font-bold text-base xl:text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-2xs"
          >
            <span>+ 새 제안서(IM) 만들기</span>
          </button>

          <div
            data-testid="im-list-progressive-tools"
            data-progressive-hidden={isRawEmpty ? "true" : "false"}
            className={isRawEmpty ? "hidden" : "space-y-2"}
          >
            <div className="relative">
              <label htmlFor="im-search-input" className="sr-only">
                제안서(IM) 찾기
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                aria-hidden="true"
              />
              <input
                id="im-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="매물 이름 또는 주소로 찾기..."
                className="w-full min-h-[44px] pl-9 pr-3 py-1.5 bg-white text-base font-medium text-[#0F172A] placeholder:text-[#64748B] rounded-[8px] border border-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/20 focus:outline-none transition-colors"
              />
            </div>

            <ListToolbar
              viewMode={viewMode}
              onViewModeChange={onViewModeChange}
              extra={
                onRetryLoad ? (
                  <button
                    type="button"
                    data-testid="im-manual-sync-btn"
                    onClick={onRetryLoad}
                    aria-label="목록 새로고침"
                    title="목록 새로고침"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[8px] border border-[#CBD5E1] bg-white hover:bg-slate-50 text-[#475569] transition-colors cursor-pointer shrink-0"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : undefined
              }
              activeFilters={
                activeImPostureTab
                  ? [
                      {
                        key: "im-posture",
                        label: activeImPostureTab.label,
                        onClear: () => onPostureFilterChange("all"),
                      },
                    ]
                  : []
              }
              filterPanel={
                <div className="space-y-1.5">
                  <p className="px-0.5 text-sm font-semibold text-[#334155]">
                    {TERMS.postureSectionTitle}
                  </p>
                  <div
                    role="tablist"
                    aria-label="매물 유형별 IM 보기"
                    data-testid="im-posture-switcher"
                    className="grid grid-cols-4 gap-0.5 p-[3px] rounded-md overflow-hidden ios-segmented-track bg-slate-100 border border-[#CBD5E1]"
                  >
                    {IM_POSTURE_FILTER_TABS.map((tab) => {
                      const active = postureFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          data-testid={`im-posture-tab-${tab.id}`}
                          onClick={() => onPostureFilterChange(tab.id)}
                          className={`min-h-[44px] px-1.5 py-1 rounded text-sm font-bold flex items-center justify-center transition-colors cursor-pointer ${
                            active
                              ? "ios-segmented-pill bg-white text-[#0F172A] shadow-2xs"
                              : "text-[#475569] hover:text-[#0F172A]"
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              }
            />
          </div>
        </>
      }
    >
      {loadError && (
        <div
          role="alert"
          data-testid="im-load-error-banner"
          className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm"
        >
          <span className="font-bold text-[#92400E] break-keep">{loadError}</span>
          {onRetryLoad && (
            <button
              type="button"
              data-testid="im-retry-load-btn"
              onClick={onRetryLoad}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-amber-400 bg-white px-3 py-1.5 text-sm font-bold text-[#92400E] hover:bg-amber-100 cursor-pointer shrink-0"
            >
              다시 불러오기
            </button>
          )}
        </div>
      )}
      {filteredItems.length === 0 ? (
        <div
          data-testid="im-empty-list-state"
          className="p-5 rounded-lg bg-white border border-[#CBD5E1] text-center space-y-3"
        >
          <p className="text-sm font-bold text-[#0F172A] break-keep">
            {searchQuery.trim() ? "조건에 맞는 제안서가 없습니다" : "아직 만든 제안서(IM)가 없습니다"}
          </p>
          {searchQuery.trim() ? (
            <button
              type="button"
              data-testid="im-clear-search-btn"
              onClick={() => onSearchChange("")}
              className="min-h-[44px] px-4 py-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-[#0F172A] border border-[#CBD5E1] text-sm font-semibold transition-colors cursor-pointer"
            >
              검색어 지우기
            </button>
          ) : (
            <button
              type="button"
              data-testid="im-empty-create-btn"
              onClick={onCreateNew}
              className="w-full min-h-[44px] px-4 py-2 rounded-lg bg-[#1E293B] hover:bg-[#0F172A] text-white text-sm font-bold transition-colors cursor-pointer"
            >
              + 첫 제안서(IM) 만들기
            </button>
          )}
        </div>
      ) : viewMode === "simple" ? (
        <DateGroupedList
          items={filteredItems}
          getDate={(item) => item.updatedAtIso || item.updatedAt}
          getKey={(item) => item.id}
          ariaLabel="보유 IM 목록"
          renderRow={(item) => {
            const isSample = isSampleSeedImItem(item);
            const cleanTitle = sanitizeImListTitle(item.title);
            const rawDate = item.updatedAtIso || item.updatedAt;
            return (
              <SimpleListRow
                testId={`im-item-${item.id}`}
                title={cleanTitle}
                date={rawDate}
                dateLabelOverride={formatHumanListTime(rawDate)}
                status={
                  item.status === "published"
                    ? { label: TERMS.statusPublished, tone: "sent" }
                    : { label: TERMS.statusDraft, tone: "draft" }
                }
                meta={(() => {
                  const { primary, versionTag } = buildSimpleRowMetaParts(item);
                  if (!isSample && !primary && !versionTag) return undefined;
                  return (
                    <span className="inline-flex items-center gap-1.5 flex-wrap min-w-0 max-w-full">
                      {isSample && (
                        <span
                          data-testid={`im-sample-badge-${item.id}`}
                          className="inline-flex items-center rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-sm font-bold text-[#B45309] shrink-0"
                        >
                          [체험 예시]
                        </span>
                      )}
                      {primary && (
                        <span
                          data-testid={`im-simple-meta-${item.id}`}
                          className="text-sm font-medium text-[#64748B] whitespace-normal break-keep leading-snug"
                        >
                          {primary}
                        </span>
                      )}
                      {versionTag && (
                        <span className="text-sm font-semibold text-[#64748B] whitespace-nowrap shrink-0">
                          {primary ? `· ${versionTag}` : versionTag}
                        </span>
                      )}
                    </span>
                  );
                })()}
                selected={item.id === selectedItemId}
                onSelect={() => onSelectItem(item.id)}
                actions={
                  <>
                    <RowIconActionButton
                      testId={`im-duplicate-${item.id}`}
                      label={`${cleanTitle} 복제`}
                      icon={<Copy className="h-4 w-4" aria-hidden="true" />}
                      onClick={(e) => onDuplicateItem(item, e)}
                    />
                    <RowIconActionButton
                      testId={`im-delete-${item.id}`}
                      label={`${cleanTitle} 삭제`}
                      tone="danger"
                      icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                      onClick={(e) => onDeleteItem(item, e)}
                    />
                  </>
                }
              />
            );
          }}
        />
      ) : (
        <div className="space-y-2" role="list">
          {filteredItems.map((item) => {
            const isSelected = item.id === selectedItemId;
            const isSample = isSampleSeedImItem(item);
            const rawPostureKey = String(item.investmentPosture || "core_income")
              .trim()
              .toLowerCase();
            const itemPostureLabel =
              IM_POSTURE_LABELS[rawPostureKey] ||
              (/사옥|self_use|owner|hq/.test(rawPostureKey)
                ? "사옥(직접 사용)"
                : /dev|value_add|신축|개발/.test(rawPostureKey)
                  ? "신축·개발"
                  : "임대수익");
            const priceLabel =
              item.askingPriceManwon && item.askingPriceManwon > 0
                ? item.askingPriceManwon >= 10000
                  ? `${Math.floor(item.askingPriceManwon / 10000).toLocaleString("ko-KR")}억${
                      item.askingPriceManwon % 10000 > 0
                        ? ` ${(item.askingPriceManwon % 10000).toLocaleString("ko-KR")}만`
                        : ""
                    } 원`
                  : `${item.askingPriceManwon.toLocaleString("ko-KR")}만 원`
                : "가격 미입력";

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                data-testid={`im-item-${item.id}`}
                data-selected={isSelected ? "true" : "false"}
                aria-current={isSelected ? "true" : undefined}
                onClick={() => onSelectItem(item.id)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectItem(item.id);
                  }
                }}
                className={`group relative w-full min-h-[68px] p-3 pl-4 rounded-lg border text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                  isSelected
                    ? "bg-blue-50/50 border-[#1D4ED8] shadow-[0_1px_2px_rgba(29,78,216,0.08)]"
                    : "bg-white border-[#E2E8F0] hover:border-[#CBD5E1] hover:bg-[#F8FAFC]"
                }`}
              >
                {isSelected && (
                  <div className="absolute left-0 top-2 bottom-2 w-[3px] bg-[#1D4ED8]" />
                )}
                <div className="flex items-start gap-2.5">
                  <ListThumbnail
                    src={
                      resolveRenderablePhotoSrc(item.photos?.[0]) ||
                      resolveKnownTestAssetUrl(item.photoNames?.[0])
                    }
                    fallbackText={(item.title || item.address || "IM").trim()}
                    alt={`${item.title || "새 IM"} 대표 사진`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isSample && (
                          <span
                            data-testid={`im-sample-badge-${item.id}`}
                            className="inline-flex items-center rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-sm font-bold text-[#B45309] shrink-0"
                          >
                            [체험 예시]
                          </span>
                        )}
                        <span
                          data-single-line-title="true"
                          title={sanitizeImListTitle(item.title)}
                          className="font-bold text-base text-[#0F172A] whitespace-normal break-keep leading-snug line-clamp-2"
                        >
                          {sanitizeImListTitle(item.title)}
                        </span>
                      </div>
                      <span
                        className={`text-sm font-semibold px-2 py-0.5 rounded shrink-0 border ${
                          item.status === "published"
                            ? "bg-emerald-50 text-[#047857] border-emerald-200"
                            : "bg-slate-100 text-[#475569] border-[#CBD5E1]"
                        }`}
                      >
                        {item.status === "published"
                          ? TERMS.statusPublished
                          : TERMS.statusDraft}
                      </span>
                    </div>
                    <p className="text-sm text-[#475569] break-keep">
                      {item.address || "주소 미입력"}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-[#0F172A] mt-1.5 pt-1.5 border-t border-[#E2E8F0]">
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums">{priceLabel}</span>
                        <span>·</span>
                        <span className={item.grossYieldPct > 0 ? "text-[#047857]" : "text-[#475569]"}>
                          {item.grossYieldPct > 0
                            ? `수익률 ${item.grossYieldPct}%`
                            : itemPostureLabel}
                        </span>
                      </div>
                      <div
                        className={`items-center gap-0.5 transition-opacity ${
                          isSelected
                            ? "flex"
                            : "hidden sm:group-hover:flex sm:group-focus-within:flex"
                        }`}
                      >
                        <RowIconActionButton
                          testId={`im-duplicate-${item.id}`}
                          label={`${item.title || "새 IM"} 복제`}
                          icon={<Copy className="h-4 w-4" aria-hidden="true" />}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDuplicateItem(item, e);
                          }}
                        />
                        <RowIconActionButton
                          testId={`im-delete-${item.id}`}
                          label={`${item.title || "새 IM"} 삭제`}
                          tone="danger"
                          icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteItem(item, e);
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </WorkspaceListPanel>
  );
}
