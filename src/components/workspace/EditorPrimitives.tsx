"use client";

import React from "react";
import { Sparkles } from "lucide-react";
import { WORKBENCH_V4 } from "./tokens";

export interface EditorSectionCardProps {
  title?: React.ReactNode;
  stepNumber?: number;
  meta?: React.ReactNode;
  headerAction?: React.ReactNode;
  testId?: string;
  "data-testid"?: string;
  id?: string;
  ariaLabel?: string;
  memoMode?: "capture" | "paired";
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

export function EditorSectionCard({
  title,
  stepNumber,
  meta,
  headerAction,
  testId,
  "data-testid": dataTestId,
  id,
  ariaLabel,
  memoMode,
  className = "",
  bodyClassName = "p-4 sm:p-5 space-y-4",
  children,
}: EditorSectionCardProps) {
  return (
    <section
      id={id}
      data-testid={dataTestId ?? testId}
      data-memo-mode={memoMode}
      aria-label={ariaLabel}
      className={`${WORKBENCH_V4.sectionCard} ${className}`}
    >
      {(title || meta || headerAction) && (
        <div className={WORKBENCH_V4.sectionHeader}>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {title && (
              <h3 className={`${WORKBENCH_V4.sectionTitle} flex items-center gap-2`}>
                {stepNumber !== undefined && (
                  <span
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EBF3FF] text-[#1D4ED8] border border-[#BFDBFE]/80 text-sm font-extrabold tabular-nums"
                    aria-hidden="true"
                  >
                    {stepNumber}
                  </span>
                )}
                <span>{title}</span>
              </h3>
            )}
            {meta && <span className={WORKBENCH_V4.fieldHint}>{meta}</span>}
          </div>
          {headerAction && (
            <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
              {headerAction}
            </div>
          )}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export interface FieldGroupWellProps {
  label?: React.ReactNode;
  htmlFor?: string;
  meta?: React.ReactNode;
  headerAction?: React.ReactNode;
  testId?: string;
  "data-testid"?: string;
  id?: string;
  className?: string;
  children: React.ReactNode;
}

export function FieldGroupWell({
  label,
  htmlFor,
  meta,
  headerAction,
  testId,
  "data-testid": dataTestId,
  id,
  className = "",
  children,
}: FieldGroupWellProps) {
  return (
    <div
      id={id}
      data-testid={dataTestId ?? testId}
      className={`${WORKBENCH_V4.fieldGroup} ${className}`}
    >
      {(label || meta || headerAction) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {label &&
              (htmlFor ? (
                <label htmlFor={htmlFor} className={WORKBENCH_V4.fieldLabel}>
                  {label}
                </label>
              ) : (
                <span className={WORKBENCH_V4.fieldLabel}>{label}</span>
              ))}
            {meta && <span className={WORKBENCH_V4.fieldHint}>{meta}</span>}
          </div>
          {headerAction && (
            <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
              {headerAction}
            </div>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

export interface GenerativeActionButtonProps {
  children: React.ReactNode;
  icon?: React.ReactNode;
  busy?: boolean;
  busyLabel?: string;
  disabled?: boolean;
  testId?: string;
  "data-testid"?: string;
  ariaLabel?: string;
  title?: string;
  size?: "md" | "lg";
  variant?: "primary" | "secondary";
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onMouseDown?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
}

export function GenerativeActionButton({
  children,
  icon,
  busy = false,
  busyLabel,
  disabled = false,
  testId,
  "data-testid": dataTestId,
  ariaLabel,
  title,
  size = "md",
  variant = "primary",
  onClick,
  onMouseDown,
  className = "",
}: GenerativeActionButtonProps) {
  const sizeClass =
    size === "lg" ? "min-h-[56px] px-4 py-2.5 text-base" : "min-h-[44px] px-3.5 py-2 text-sm";
  const isSecondary = variant === "secondary";
  const isUnavailable = disabled || busy;
  const toneClass = isUnavailable
    ? "border border-slate-300 bg-slate-200 text-slate-800 font-bold"
    : isSecondary
    ? "border-[1.5px] border-[#60A5FA] bg-[#EBF3FF] hover:bg-[#DBEAFE] hover:border-[#3B82F6] text-[#1D4ED8] font-extrabold shadow-[0_1px_3px_rgba(29,78,216,0.10)]"
    : "bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold";
  const resolvedIcon =
    icon !== undefined ? (
      icon
    ) : (
      <Sparkles
        className={`h-4 w-4 shrink-0 ${
          isUnavailable ? "text-slate-700" : isSecondary ? "text-[#2563EB]" : "text-indigo-300"
        }`}
        aria-hidden="true"
      />
    );
  return (
    <button
      type="button"
      data-testid={dataTestId ?? testId}
      data-ai-action="true"
      data-solid-button={!isSecondary && !isUnavailable ? "true" : undefined}
      aria-label={ariaLabel}
      aria-busy={busy}
      title={title}
      disabled={isUnavailable}
      onMouseDown={onMouseDown}
      onClick={onClick}
      className={`inline-flex max-w-full items-center justify-center gap-1.5 rounded-[10px] ${toneClass} disabled:cursor-not-allowed shadow-2xs transition-colors cursor-pointer break-keep text-center leading-snug ${sizeClass} ${className}`}
    >
      {resolvedIcon}
      <span>{busy && busyLabel ? busyLabel : children}</span>
    </button>
  );
}

export interface WorkspaceStepTab {
  key: string;
  label: string;
  srLabel?: string;
  id?: string;
  testId?: string;
  controlsId?: string;
  done?: boolean;
}

export interface WorkspaceStepBarProps {
  tabs: readonly WorkspaceStepTab[];
  activeKey: string;
  onSelect: (key: string) => void;
  ariaLabel: string;
  testId?: string;
  "data-testid"?: string;
  className?: string;
}

export function WorkspaceStepBar({
  tabs,
  activeKey,
  onSelect,
  ariaLabel,
  testId,
  "data-testid": dataTestId,
  className = "",
}: WorkspaceStepBarProps) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      data-testid={dataTestId ?? testId}
      className={`grid w-full grid-cols-2 sm:grid-cols-4 gap-1 rounded-[12px] bg-[#E2E8F0] p-1 ${className}`}
    >
      {tabs.map((tab) => {
        const active = tab.key === activeKey;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={tab.id}
            aria-selected={active}
            aria-controls={tab.controlsId}
            data-testid={tab.testId}
            onClick={() => onSelect(tab.key)}
            className={`min-h-[44px] rounded-[9px] px-2 py-1.5 text-sm leading-snug break-keep text-center transition-colors flex items-center justify-center gap-1 cursor-pointer ${
              active
                ? "bg-white text-[#1D4ED8] font-extrabold shadow-[0_2px_6px_rgba(15,23,42,0.10)] ring-[1.5px] ring-[#2563EB]/35"
                : "text-[#475569] font-semibold hover:text-[#0F172A] hover:bg-white/60"
            }`}
          >
            <span className="break-keep" aria-hidden={Boolean(tab.srLabel) || undefined}>{tab.label}</span>
            {tab.srLabel ? <span className="sr-only">{tab.srLabel}</span> : null}
            {tab.done && (
              <span className="text-[#059669] shrink-0" aria-label="완료">
                ✓
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
