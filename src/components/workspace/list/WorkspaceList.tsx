"use client";

import React, { useId, useRef, useState } from "react";
import type { ListViewMode } from "./useListViewMode";
import {
  formatListDate,
  groupItemsByListDate,
  type ListDateValue,
} from "@/lib/workspace/list-date";

/* ─────────────────────────────────────────────────────────────────────────────
 * Shared left-list primitives for the 4 broker workspaces.
 * Layout: [WorkspaceListPanel] = sticky white control zone + gray list body.
 * ───────────────────────────────────────────────────────────────────────────── */

export interface WorkspaceListPanelProps {
  /** Root testid (keeps legacy contracts such as "im-list-slot") */
  testId?: string;
  /** Sticky control zone content (primary button, search, toolbar) */
  controls: React.ReactNode;
  /** Progressive Disclosure: hide the entire control zone when raw list has 0 items and no active query/filter */
  hideControls?: boolean;
  /** List body header label, e.g. "목록 12건" */
  bodyLabel?: React.ReactNode;
  /** Optional right side of the body header (e.g. "최신순") */
  bodyLabelRight?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/**
 * Cancels WorkspaceShell's list padding (p-3) so the control zone spans edge to edge,
 * then renders a solid white sticky control zone and a gray list body underneath.
 */
export function WorkspaceListPanel({
  testId,
  controls,
  hideControls = false,
  bodyLabel,
  bodyLabelRight,
  children,
  className = "",
}: WorkspaceListPanelProps) {
  return (
    <div data-testid={testId} className={`-m-3 flex min-h-full flex-col ${className}`}>
      <div
        data-testid="ws-list-control-zone"
        data-progressive-hidden={hideControls ? "true" : "false"}
        className={
          hideControls
            ? "hidden"
            : "lg:sticky lg:top-0 z-10 mb-1.5 space-y-2 border-b border-[#CBD5E1] bg-white px-3.5 pb-2.5 pt-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        }
      >
        {controls}
      </div>
      <div data-testid="ws-list-body" className="flex-1 bg-[#F1F5F9] px-3 pb-6 pt-2.5">
        {(bodyLabel || bodyLabelRight) && (
          <div className="flex items-center justify-between gap-2 px-1 pb-1.5">
            <span
              data-testid="ws-list-body-label"
              className="text-sm font-semibold text-[#334155]"
            >
              {bodyLabel}
            </span>
            {bodyLabelRight ? (
              <span className="text-sm font-semibold text-[#64748B]">{bodyLabelRight}</span>
            ) : null}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

/* ── 보기 전환 (간단히 | 자세히) ─────────────────────────────────────────── */

export interface ListViewToggleProps {
  mode: ListViewMode;
  onChange: (next: ListViewMode) => void;
}

export function ListViewToggle({ mode, onChange }: ListViewToggleProps) {
  const options: Array<{ id: ListViewMode; label: string }> = [
    { id: "simple", label: "간단히" },
    { id: "detailed", label: "자세히" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
      <span className="text-sm font-semibold text-[#334155] whitespace-nowrap">보기</span>
      <div
        role="group"
        aria-label="목록 보기 방식"
        data-testid="ws-list-view-toggle"
        className="inline-flex max-w-full items-center ios-segmented-track rounded-md border border-[#CBD5E1] bg-slate-100 p-[3px] overflow-hidden"
      >
        {options.map((opt) => {
          const active = mode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              data-testid={`ws-list-view-${opt.id}`}
              onClick={() => onChange(opt.id)}
              className={`min-h-[44px] rounded px-2.5 sm:px-3 text-sm font-bold whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? "ios-segmented-pill bg-white text-[#0F172A] shadow-2xs"
                  : "text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ── 툴바: 보기 전환 + 필터 접기 + 활성 필터 칩 ─────────────────────────── */

export interface ActiveFilterChip {
  key: string;
  label: string;
  onClear: () => void;
}

export interface ListToolbarProps {
  viewMode: ListViewMode;
  onViewModeChange: (next: ListViewMode) => void;
  /** Filter panel content. Always mounted (hidden when folded) to keep tab testids queryable. */
  filterPanel?: React.ReactNode;
  /** Active (non-default) filters shown as removable chips */
  activeFilters?: ActiveFilterChip[];
  /** Extra element placed at the right of the toolbar row (e.g. 발행 주기 선택) */
  extra?: React.ReactNode;
  /** Filter button label (default "필터") */
  filterLabel?: string;
}

export function ListToolbar({
  viewMode,
  onViewModeChange,
  filterPanel,
  activeFilters = [],
  extra,
  filterLabel = "조건별 보기",
}: ListToolbarProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const activeCount = activeFilters.length;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ListViewToggle mode={viewMode} onChange={onViewModeChange} />
        <div className="flex items-center gap-1.5">
          {extra}
          {filterPanel ? (
            <button
              type="button"
              data-testid="ws-list-filter-toggle"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => setOpen((v) => !v)}
              className={`inline-flex min-h-[44px] items-center gap-1 rounded-md border px-3 text-sm font-bold whitespace-nowrap transition-colors cursor-pointer ${
                open || activeCount > 0
                  ? "border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]"
                  : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-slate-50"
              }`}
            >
              <span>{filterLabel}</span>
              {activeCount > 0 ? (
                <span className="inline-flex min-h-[22px] min-w-[22px] items-center justify-center rounded bg-[#1D4ED8] px-1.5 text-sm font-bold text-white">
                  {activeCount}
                </span>
              ) : null}
              <span aria-hidden="true">{open ? "▴" : "▾"}</span>
            </button>
          ) : null}
        </div>
      </div>

      {activeCount > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="ws-list-active-filters">
          {activeFilters.map((f) => (
            <button
              key={f.key}
              type="button"
              data-testid={`ws-list-active-filter-${f.key}`}
              onClick={f.onClear}
              aria-label={`${f.label} 필터 해제`}
              className="inline-flex min-h-[44px] items-center gap-1 rounded border border-blue-200 bg-blue-50 px-3 text-sm font-semibold text-[#1D4ED8] cursor-pointer hover:bg-blue-100"
            >
              <span>{f.label}</span>
              <span aria-hidden="true">✕</span>
            </button>
          ))}
        </div>
      )}

      {filterPanel ? (
        <div
          id={panelId}
          data-testid="ws-list-filter-panel"
          hidden={!open}
          className="space-y-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5"
        >
          {filterPanel}
        </div>
      ) : null}
    </div>
  );
}

/* ── 간단히 보기 행 ─────────────────────────────────────────────────────── */

export type ListStatusTone = "draft" | "ready" | "sent" | "warn" | "action" | "muted";

const TONE_STYLES: Record<ListStatusTone, { text: string; dot: string; mark: string }> = {
  draft: { text: "text-[#475569]", dot: "border-2 border-[#64748B] bg-transparent", mark: "" },
  ready: { text: "text-[#1D4ED8]", dot: "bg-[#1D4ED8]", mark: "" },
  sent: { text: "text-[#047857]", dot: "bg-[#047857]", mark: "" },
  warn: { text: "text-[#B91C1C]", dot: "bg-[#B91C1C]", mark: "▲ " },
  action: { text: "text-[#B45309]", dot: "bg-[#B45309]", mark: "" },
  muted: { text: "text-[#64748B]", dot: "bg-[#94A3B8]", mark: "" },
};

export interface SimpleListRowStatus {
  label: string;
  tone: ListStatusTone;
  testId?: string;
  title?: string;
}

export interface SimpleListRowProps {
  /** Row testid — MUST keep legacy prefixes (dealcard-item- / im-item- / inbox-thread-row- / magazine-edition-item-) */
  testId: string;
  title: string;
  date: ListDateValue;
  status?: SimpleListRowStatus;
  /** Small extra text after the status (e.g. "주간", "잠원권역 근생빌딩") */
  meta?: React.ReactNode;
  selected?: boolean;
  onSelect: () => void;
  /** Optional inline action buttons (e.g. 복제 / 삭제). Uses a non-interactive outer container with a sibling primary <button> so buttons are never nested. */
  actions?: React.ReactNode;
  /** Extra data-* attributes preserved for tests/analytics */
  dataAttrs?: Record<string, string>;
  /** Optional pre-formatted display label for date/time column */
  dateLabelOverride?: string;
  /** Override the "now" used for date formatting (tests) */
  now?: Date;
}

export function SimpleListRow({
  testId,
  title,
  date,
  status,
  meta,
  selected = false,
  onSelect,
  actions,
  dataAttrs,
  dateLabelOverride,
  now,
}: SimpleListRowProps) {
  const mountNowRef = useRef<Date | null>(null);
  if (mountNowRef.current === null) {
    mountNowRef.current = new Date();
  }
  const effectiveNow = now ?? mountNowRef.current;
  const tone = status ? TONE_STYLES[status.tone] : null;
  const dateLabel = dateLabelOverride ?? formatListDate(date, effectiveNow);
  const sharedClassName = `group relative flex w-full min-h-[3.5rem] cursor-pointer flex-col justify-center gap-0.5 overflow-hidden rounded-lg border py-2.5 pl-4 pr-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#1D4ED8]/40 ${
    selected
      ? "border-[#1D4ED8] bg-blue-50/50 shadow-[0_1px_2px_rgba(29,78,216,0.08)]"
      : "border-[#E2E8F0] bg-white hover:border-[#CBD5E1] hover:bg-[#F8FAFC]"
  }`;

  const primaryContent = (
    <div className="min-w-0 flex-1 space-y-0.5 overflow-hidden">
      <div className="min-w-0 w-full">
        <span
          data-single-line-title="true"
          title={title}
          className={`ws-simple-row-title block w-full min-w-0 line-clamp-2 lg:line-clamp-1 lg:truncate text-base font-bold break-keep ${
            selected ? "text-[#1D4ED8]" : "text-[#0F172A]"
          }`}
        >
          {selected && (
            <span aria-hidden="true" className="mr-1">
              ✓
            </span>
          )}
          {selected && <span className="sr-only">선택됨: </span>}
          {title}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 w-full min-w-0 text-sm">
        {(status || meta) && (
          <div className="flex min-w-0 max-w-full items-center gap-x-2 gap-y-1 flex-wrap">
            {status && tone && (
              <span
                data-testid={status.testId}
                title={status.title}
                className={`inline-flex max-w-full min-w-0 items-start gap-1.5 font-semibold break-keep ${tone.text}`}
              >
                <span aria-hidden="true" className={`mt-1.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full ${tone.dot}`} />
                <span className="min-w-0 break-keep">
                  {tone.mark}
                  {status.label}
                </span>
              </span>
            )}
            {meta ? <span className="min-w-0 max-w-full text-[#64748B]">{meta}</span> : null}
          </div>
        )}
        <span
          data-testid={`${testId}-date`}
          className="ml-auto max-w-full text-sm font-semibold tabular-nums text-[#64748B]"
        >
          {dateLabel}
        </span>
      </div>
    </div>
  );

  if (actions) {
    return (
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events -- keyboard activation is handled by the primary <button type="button"> inside; outer container only delegates blank-padding clicks
      <div
        data-testid={testId}
        data-list-row="simple"
        data-selected={selected ? "true" : "false"}
        aria-current={selected ? "true" : undefined}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("button, a, input, [data-row-actions]")) return;
          onSelect();
        }}
        {...(dataAttrs || {})}
        className={sharedClassName}
      >
        {selected && (
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[#1D4ED8]" />
        )}
        <div className="flex w-full items-center justify-between gap-1.5 min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelect();
            }}
            className="flex-1 min-w-0 overflow-hidden text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded"
          >
            {primaryContent}
          </button>
          <div
            data-row-actions={testId}
            className={`shrink-0 items-center gap-0.5 transition-opacity ${
              selected
                ? "hidden lg:flex"
                : "hidden lg:group-hover:flex lg:group-focus-within:flex"
            }`}
          >
            {actions}
          </div>
        </div>
      </div>
    );
  }

  return (
    <button
      type="button"
      data-testid={testId}
      data-list-row="simple"
      data-selected={selected ? "true" : "false"}
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      {...(dataAttrs || {})}
      className={sharedClassName}
    >
      {selected && (
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[#1D4ED8]" />
      )}
      <div className="flex w-full items-center justify-between gap-1.5 min-w-0">
        {primaryContent}
      </div>
    </button>
  );
}

/* ── 날짜 묶음 목록 ─────────────────────────────────────────────────────── */

export interface DateGroupedListProps<T> {
  items: readonly T[];
  getDate: (item: T) => ListDateValue;
  getKey: (item: T) => string;
  renderRow: (item: T) => React.ReactNode;
  /** Optional override of "now" (tests) */
  now?: Date;
  ariaLabel?: string;
}

export function DateGroupedList<T>({
  items,
  getDate,
  getKey,
  renderRow,
  now,
  ariaLabel = "목록",
}: DateGroupedListProps<T>) {
  const mountNowRef = useRef<Date | null>(null);
  if (mountNowRef.current === null) {
    mountNowRef.current = new Date();
  }
  const effectiveNow = now ?? mountNowRef.current;
  const groups = groupItemsByListDate(items, getDate, effectiveNow);
  return (
    <div data-testid="ws-date-grouped-list" className="space-y-3">
      {groups.map((g) => (
        <section key={g.bucket} aria-label={`${g.label} ${g.items.length}건`}>
          <h4
            data-testid={`ws-date-group-${g.bucket}`}
            className="px-1 pb-1.5 text-sm font-bold text-[#6E6E73]"
          >
            {g.label}
            <span className="ml-1 font-semibold text-[#8E8E93]">{g.items.length}</span>
          </h4>
          <div role="list" aria-label={`${ariaLabel} · ${g.label}`} className="space-y-1.5">
            {g.items.map((item) => (
              <div role="listitem" key={getKey(item)}>
                {renderRow(item)}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ── 자세히 보기 썸네일 ─────────────────────────────────────────────────── */

export interface ListThumbnailProps {
  src?: string | null;
  /** 1~2 characters shown when there is no image (e.g. "서교") */
  fallbackText: string;
  alt: string;
}

export function ListThumbnail({ src, fallbackText, alt }: ListThumbnailProps) {
  const [failed, setFailed] = useState(false);
  const showImg = Boolean(src) && !failed;
  return (
    <div
      data-testid="ws-list-thumbnail"
      className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md border border-[#CBD5E1] bg-slate-100"
    >
      {showImg ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src as string}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span aria-hidden="true" className="text-sm font-bold text-[#334155] break-keep text-center leading-tight px-1">
          {fallbackText.slice(0, 2) || "·"}
        </span>
      )}
    </div>
  );
}

/* ── 선택 항목 작업 막대 (간단히 보기 전용: 복제 · 삭제를 행에서 편집 화면으로 이동) ── */

export interface SelectedItemActionsProps {
  /** e.g. "서교동 근생빌딩" */
  itemLabel: string;
  onDuplicate?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onDelete?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  duplicateLabel?: string;
  deleteLabel?: string;
}

export function SelectedItemActions({
  itemLabel,
  onDuplicate,
  onDelete,
  duplicateLabel = "복제하기",
  deleteLabel = "삭제하기",
}: SelectedItemActionsProps) {
  if (!onDuplicate && !onDelete) return null;
  return (
    <div
      data-testid="ws-selected-item-actions"
      className="flex flex-wrap items-center justify-end gap-2"
    >
      <span className="sr-only">{itemLabel} 작업</span>
      {onDuplicate && (
        <button
          type="button"
          data-testid="ws-selected-duplicate-btn"
          onClick={onDuplicate}
          className="min-h-[44px] rounded-md border border-[#CBD5E1] bg-white px-3.5 text-sm font-semibold text-[#0F172A] hover:bg-slate-50 cursor-pointer whitespace-nowrap"
        >
          {duplicateLabel}
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          data-testid="ws-selected-delete-btn"
          onClick={onDelete}
          className="min-h-[44px] rounded-md border border-rose-300 bg-rose-50 px-3.5 text-sm font-semibold text-[#B91C1C] hover:bg-rose-100 cursor-pointer whitespace-nowrap"
        >
          {deleteLabel}
        </button>
      )}
    </div>
  );
}

/* ── SOTA 슬림 행 고스트 아이콘 & 2열 상단 헤더 액션 버튼 ───────────────── */

export interface RowIconActionButtonProps {
  testId?: string;
  label: string;
  icon: React.ReactNode;
  tone?: "default" | "danger";
  disabled?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
}

export function RowIconActionButton({
  testId,
  label,
  icon,
  tone = "default",
  disabled = false,
  onClick,
  className = "",
}: RowIconActionButtonProps) {
  const toneClass =
    tone === "danger"
      ? "text-slate-500 hover:bg-rose-50 hover:text-[#B91C1C] focus-visible:ring-rose-500/40"
      : "text-slate-500 hover:bg-slate-100 hover:text-[#0F172A] focus-visible:ring-[#1D4ED8]/40";
  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
      className={`inline-flex h-[44px] w-[44px] min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 ${toneClass} ${className}`}
    >
      {icon}
    </button>
  );
}

export interface EditorHeaderActionButtonProps {
  testId?: string;
  label: string;
  title?: string;
  icon: React.ReactNode;
  tone?: "default" | "danger";
  disabled?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
}

export function EditorHeaderActionButton({
  testId,
  label,
  title,
  icon,
  tone = "default",
  disabled = false,
  onClick,
  className = "",
}: EditorHeaderActionButtonProps) {
  const toneClass =
    tone === "danger"
      ? "border-[#CBD5E1] bg-white text-[#334155] hover:border-rose-300 hover:bg-rose-50 hover:text-[#B91C1C]"
      : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-slate-50 hover:text-[#0F172A]";
  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={title || label}
      title={title || label}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${toneClass} ${className}`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
