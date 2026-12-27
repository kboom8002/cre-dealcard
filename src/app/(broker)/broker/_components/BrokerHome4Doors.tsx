"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Building2,
  FileSpreadsheet,
  MessageSquareMore,
  Newspaper,
  Presentation,
  Settings,
} from "lucide-react";
import type {
  AggregatedBrokerHomeData,
  BrokerDoorBadge,
  BrokerHomeResumeItem,
} from "@/domain/broker/home-aggregated";
import { WORKSPACE_IDENTITY } from "@/lib/ux/workspace-identity";
import {
  FontScaleToggle,
  applyAndPersistFontScale,
  getFontScaleServerSnapshot,
  getFontScaleSnapshot,
  subscribeFontScale,
  type UiFontScale,
} from "@/components/workspace/FontScaleToggle";
import { WorkspaceHelpButton } from "@/components/workspace/WorkspaceHelpButton";

interface BrokerHome4DoorsProps {
  data: AggregatedBrokerHomeData;
  isLoading?: boolean;
  fetchError?: string | null;
  onRetry?: () => void;
  hasActiveFilter?: boolean;
  activeFilterLabel?: string | null;
  onClearFilters?: () => void;
}

export type HomeMaterialKind = "dealcard" | "im" | "magazine";

export type HomeContextBarState =
  | "pending_approval"
  | "resume_draft"
  | "empty_first_memo";

export function resolveHomeMaterialKind(
  item: Pick<BrokerHomeResumeItem, "kind" | "href">,
): HomeMaterialKind {
  if (item.kind === "dealcard" || item.kind === "im" || item.kind === "magazine") {
    return item.kind;
  }
  if (item.href.includes("/broker/w/im")) return "im";
  if (
    item.href.includes("/broker/w/newsletter") ||
    item.href.includes("/broker/magazine-editor")
  ) {
    return "magazine";
  }
  return "dealcard";
}

const emptySubscribe = () => () => {};
const formatClientTodayLabel = () =>
  new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date());

export function formatHomeMaterialKindLabel(kind: HomeMaterialKind): string {
  switch (kind) {
    case "im":
      return "제안서";
    case "magazine":
      return "부동산뉴스";
    case "dealcard":
    default:
      return "딜카드";
  }
}

export function formatHomeFactualStatus(
  item: Pick<BrokerHomeResumeItem, "statusText" | "hasConfirmedDelivery" | "kind" | "href">,
): string {
  const kind = resolveHomeMaterialKind(item);
  if (item.statusText === "발행됨" || item.statusText === "고객 공개 중" || item.statusText === "공개됨") {
    if (kind === "dealcard") {
      return item.hasConfirmedDelivery ? "웹 공개 중 · 전달 기록됨" : "웹 공개 중 · 전달 확인 전";
    }
    return "웹 공개 중";
  }
  if (item.statusText === "보관됨") {
    return "보관됨";
  }
  return "작성 중";
}

export function shouldShowHomeDoorBadge(badge: BrokerDoorBadge): boolean {
  if (badge.isError) return true;
  if (badge.count > 0) return true;
  const trimmed = (badge.label || "").trim();
  if (!trimmed || trimmed === "0건" || trimmed === "새 소식 없음") {
    return false;
  }
  return true;
}

export function splitDoorBadgeResponsivePrefix(label: string): {
  desktopOnlyPrefix: string;
  coreLabel: string;
} {
  const trimmed = (label || "").trim();
  const holdMatch = trimmed.match(/^(보유\s+)(\d[\d,]*건\+?)$/);
  if (holdMatch) {
    return { desktopOnlyPrefix: holdMatch[1], coreLabel: holdMatch[2] };
  }
  const reqMatch = trimmed.match(/^(상세자료\s+)(요청\s+\d[\d,]*건\+?)$/);
  if (reqMatch) {
    return { desktopOnlyPrefix: reqMatch[1], coreLabel: reqMatch[2] };
  }
  return { desktopOnlyPrefix: "", coreLabel: trimmed };
}

export function resolveResumeIdentityId(
  kind: HomeMaterialKind,
): "magazine" | "dealcards" | "im" {
  return kind === "dealcard" ? "dealcards" : kind;
}

export function resolveHomeTrendSummary(
  trend: AggregatedBrokerHomeData["trendHighlight"],
): { headline: string; periodLabel: string } | null {
  if (!trend || trend.synthetic) return null;
  const headline = (trend.headline || "").trim();
  const periodLabel = (trend.periodLabel || "").trim();
  if (!headline || !periodLabel) return null;
  return { headline, periodLabel };
}

export function sanitizeHomeVisibleLabel(raw?: string | null): string {
  if (!raw) return "";
  return String(raw)
    .replace(/\[(?:GT-UAT|UAT|QA)[^\]]*\]/gi, "")
    .replace(/\(\s*R\d+\s*검증\s*\)/gi, "")
    .replace(/\bqa-[a-z0-9-]+\b/gi, "")
    .replace(/\s*·\s*·\s*/g, " · ")
    .replace(/(?:^\s*·\s*|\s*·\s*$)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function selectOtherRecentActivities(
  activities: readonly BrokerHomeResumeItem[],
  resumeItem: Pick<BrokerHomeResumeItem, "href"> | null,
  limit = 6,
): BrokerHomeResumeItem[] {
  const resumeHref = (resumeItem?.href || "").trim();
  return activities
    .filter((act) => !resumeHref || (act.href || "").trim() !== resumeHref)
    .slice(0, limit);
}

/**
 * 3-State Home Context Bar Resolver (3/3 Essentialism AD-01):
 *  - State C (`pending_approval`): pending customer detail requests > 0
 *  - State B (`resume_draft`):     no pending requests, has valid resume draft
 *  - State A (`empty_first_memo`): no pending requests, no drafts (Day-0 0→1)
 */
export function resolveHomeContextState(params: {
  pendingApprovalCount: number;
  resumeItem: BrokerHomeResumeItem | null | undefined;
}): HomeContextBarState {
  if (params.pendingApprovalCount > 0) return "pending_approval";
  if (params.resumeItem) return "resume_draft";
  return "empty_first_memo";
}

/** True when a 1~4 keydown must NOT trigger door navigation. */
export function shouldIgnoreDoorShortcut(
  e: KeyboardEvent,
  options?: { shortcutsEnabled?: boolean },
): boolean {
  if (options?.shortcutsEnabled === false) return true;
  if (e.defaultPrevented || e.repeat) return true;
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return true;
  if (e.isComposing || e.keyCode === 229) return true;
  const target = e.target;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  ) {
    return true;
  }
  if (target instanceof HTMLElement) {
    if (target.isContentEditable) return true;
    const editableAncestor = target.closest(
      '[contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"], [role="menu"], [role="dialog"], [aria-modal="true"]',
    );
    if (editableAncestor) return true;
  }
  if (typeof document !== "undefined") {
    const openOverlay = document.querySelector(
      '[role="menu"], [role="dialog"][aria-modal="true"], [aria-modal="true"]',
    );
    if (openOverlay) return true;
  }
  return false;
}

const ORDERED_DOOR_IDS: readonly ("magazine" | "dealcards" | "im" | "inbox")[] = [
  "magazine",
  "dealcards",
  "im",
  "inbox",
] as const;

function renderDoorIcon(
  id: "magazine" | "dealcards" | "im" | "inbox",
  className = "w-6 h-6",
) {
  switch (id) {
    case "magazine":
      return <Newspaper className={className} strokeWidth={2.1} aria-hidden="true" />;
    case "dealcards":
      return <FileSpreadsheet className={className} strokeWidth={2.1} aria-hidden="true" />;
    case "im":
      return <Presentation className={className} strokeWidth={2.1} aria-hidden="true" />;
    case "inbox":
    default:
      return <MessageSquareMore className={className} strokeWidth={2.1} aria-hidden="true" />;
  }
}

interface BarSnapshot {
  state: HomeContextBarState;
  identityId: "magazine" | "dealcards" | "im" | "inbox";
  kicker: string;
  title: string;
  meta: string | null;
  ctaLabel: string;
  href: string;
}

function resolveBrokerShortName(raw?: string | null): string {
  const clean = sanitizeHomeVisibleLabel(raw || "").replace(/님$/, "").trim();
  if (!clean) return "내 정보";
  return clean.slice(0, 6);
}

const HOME_FONT_CYCLE_ORDER: readonly UiFontScale[] = ["compact", "normal", "large", "xlarge"];
const HOME_FONT_SHORT_LABELS: Record<UiFontScale, string> = {
  compact: "작게",
  normal: "표준",
  large: "크게",
  xlarge: "최대",
};

function MobileHomeFontCycleButton() {
  const fontScale = useSyncExternalStore(
    subscribeFontScale,
    getFontScaleSnapshot,
    getFontScaleServerSnapshot,
  );
  const idx = Math.max(0, HOME_FONT_CYCLE_ORDER.indexOf(fontScale));
  return (
    <button
      type="button"
      data-testid="home-mobile-font-cycle-btn"
      aria-label={`글자 크기 ${HOME_FONT_SHORT_LABELS[fontScale]} (누르면 변경)`}
      onClick={() =>
        applyAndPersistFontScale(
          HOME_FONT_CYCLE_ORDER[(idx + 1) % HOME_FONT_CYCLE_ORDER.length],
        )
      }
      className="sm:hidden inline-flex items-center justify-center min-h-[44px] rounded-full bg-white hover:bg-[#F8FAFC] px-3 py-1.5 text-sm font-bold text-[#0F172A] shadow-[0_1px_3px_rgba(15,23,42,0.06)] whitespace-nowrap shrink-0 cursor-pointer"
    >
      {`가 · ${HOME_FONT_SHORT_LABELS[fontScale]}`}
    </button>
  );
}

/**
 * Hyper-Essentialism 4-Door Home (`AD-01` / `AD-02` / `AD-08`).
 * Matches 서교석 중개인's target sketch: borderless cool-slate canvas (#E9EEF5),
 * pure white rounded cards with soft ambient shadows, strictly 4 noun doors +
 * 1 polymorphic bottom action bar (ONE solid #1D4ED8 56px CTA), zero banners/subtitles.
 */
export function BrokerHome4Doors({
  data,
  isLoading = false,
  fetchError = null,
  onRetry,
}: BrokerHome4DoorsProps) {
  const router = useRouter();
  const todayLabel = useSyncExternalStore(
    emptySubscribe,
    formatClientTodayLabel,
    () => "",
  );
  const hasLoadedOnceRef = useRef(false);
  if (!isLoading) hasLoadedOnceRef.current = true;

  const inboxPendingCount =
    data.pendingRequestPreview !== undefined
      ? Math.max(0, data.pendingRequestPreview?.count ?? 0)
      : data.doors.inbox?.badge?.isError
        ? 0
        : Math.max(0, data.doors.inbox?.badge?.count ?? 0);
  const resumeItem = data.resumeItem ?? null;
  const barState = resolveHomeContextState({
    pendingApprovalCount: inboxPendingCount,
    resumeItem,
  });

  const liveSnapshot: BarSnapshot = (() => {
    if (barState === "pending_approval") {
      return {
        state: "pending_approval",
        identityId: "inbox",
        kicker: `승인 대기 · ${inboxPendingCount}건`,
        title: "상세자료 열람 요청",
        meta: null,
        ctaLabel: "요청 보기",
        href: "/broker/w/inbox?filter=todo",
      };
    }
    if (barState === "resume_draft" && resumeItem) {
      const kind = resolveHomeMaterialKind(resumeItem);
      const id = resolveResumeIdentityId(kind);
      const cleanTitle =
        sanitizeHomeVisibleLabel(resumeItem.title) || formatHomeMaterialKindLabel(kind);
      const rawMeta = sanitizeHomeVisibleLabel(
        resumeItem.editionLabel && resumeItem.editionLabel !== resumeItem.title
          ? resumeItem.editionLabel
          : resumeItem.disambiguator,
      );
      const cleanMeta =
        rawMeta && !cleanTitle.includes(rawMeta) ? rawMeta : "";
      return {
        state: "resume_draft",
        identityId: id,
        kicker: [formatHomeMaterialKindLabel(kind), resumeItem.timeAgo].filter(Boolean).join(" · "),
        title: cleanTitle,
        meta: cleanMeta || null,
        ctaLabel: "이어서 쓰기",
        href: resumeItem.href,
      };
    }
    return {
      state: "empty_first_memo",
      identityId: "dealcards",
      kicker: "시작",
      title: "첫 매물 메모",
      meta: null,
      ctaLabel: "메모 쓰기",
      href: "/broker/w/dealcards?new=1",
    };
  })();

  // Click-Jump protection (ChatGPT AD-01): freeze bottom bar target while focused/pressed.
  const [lockedSnapshot, setLockedSnapshot] = useState<BarSnapshot | null>(null);
  const activeBar = lockedSnapshot ?? liveSnapshot;

  // Keyboard shortcuts 1~4 (pure 4-door order, guarded against inputs/overlays)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreDoorShortcut(e)) return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < ORDERED_DOOR_IDS.length) {
        const doorId = ORDERED_DOOR_IDS[idx];
        e.preventDefault();
        router.push(WORKSPACE_IDENTITY[doorId].href);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router]);

  const brokerShortName = resolveBrokerShortName(data.profile?.displayName);
  const activeIdentity = WORKSPACE_IDENTITY[activeBar.identityId];

  return (
    <div
      data-testid="broker-home-4doors"
      data-home-state={activeBar.state}
      className="mx-auto flex w-full max-w-[1040px] flex-col px-4 sm:px-6 lg:px-8 pt-2 sm:pt-4 pb-10 min-h-[calc(100vh-3rem)]"
    >
      {/* ── Minimal Borderless Top Utility Bar (1-row 52px on mobile @ 21px so TaskY <= 96px) ── */}
      <header
        data-testid="home-minimal-topbar"
        className="flex flex-nowrap sm:flex-wrap items-center justify-between gap-1.5 sm:gap-3 mb-3 sm:mb-20"
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
          <Link
            href="/broker"
            prefetch={false}
            data-testid="home-brand-logo"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0F172A] px-3 sm:px-3.5 py-1.5 sm:py-2 min-h-[44px] text-sm font-extrabold text-white whitespace-nowrap shrink-0"
          >
            <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>크리딜</span>
          </Link>
          {todayLabel && (
            <span
              data-testid="home-today-date"
              className="hidden md:inline text-sm font-semibold text-[#475569] whitespace-nowrap"
            >
              {todayLabel}
            </span>
          )}
        </div>

        <div className="flex items-center justify-end gap-1.5 sm:gap-2 min-w-0 shrink-0">
          <MobileHomeFontCycleButton />
          <FontScaleToggle
            variant="stepper"
            className="hidden sm:inline-flex items-center bg-white/80 p-0.5 rounded-full shadow-[0_1px_3px_rgba(15,23,42,0.06)] gap-0.5 shrink-0"
          />
          <span className="hidden sm:inline-flex shrink-0">
            <WorkspaceHelpButton workspace="common" />
          </span>
          <Link
            href="/broker/profile"
            prefetch={false}
            data-testid="home-profile-btn"
            title={
              (data.profile as { companyName?: string | null } | undefined)?.companyName
                ? `${(data.profile as { companyName?: string | null }).companyName} · 사무소 설정`
                : "사무소 설정"
            }
            className="inline-flex items-center gap-1 sm:gap-1.5 min-h-[44px] rounded-full bg-white hover:bg-[#F8FAFC] px-3 sm:px-3.5 py-1.5 sm:py-2 text-sm font-bold text-[#0F172A] shadow-[0_2px_8px_rgba(15,23,42,0.05)] transition-colors whitespace-nowrap shrink-0"
          >
            <span className="truncate max-w-[4.75rem] sm:max-w-none">{brokerShortName}</span>
            <Settings className="h-4 w-4 text-[#475569] shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </header>

      {/* ── Center 1×4 Pure White Borderless Door Grid (Mobile 2×2) ── */}
      <section
        aria-label="핵심 업무"
        className="flex-1 flex flex-col justify-start sm:justify-center gap-4 sm:gap-10 pb-4 sm:pb-16"
      >
        <div
          data-testid="home-doors-grid"
          className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-6"
        >
          {ORDERED_DOOR_IDS.map((doorId) => {
            const spec = WORKSPACE_IDENTITY[doorId];
            const doorBadge = data.doors[doorId]?.badge;
            const doorCount =
              doorBadge && !doorBadge.isError ? Math.max(0, doorBadge.count ?? 0) : 0;
            const showInboxBadge = doorId === "inbox" && inboxPendingCount > 0;
            const showNeutralCountPill =
              doorId !== "inbox" && !isLoading && doorCount >= 1;
            const href =
              showInboxBadge ? "/broker/w/inbox?filter=todo" : spec.href;

            return (
              <Link
                key={doorId}
                href={href}
                prefetch={false}
                data-testid={`home-door-${doorId}`}
                className="group relative flex flex-col items-start justify-center gap-2.5 sm:gap-4 rounded-[20px] bg-white px-4 py-4 sm:px-7 sm:py-8 min-h-[108px] sm:min-h-[132px] lg:min-h-[168px] shadow-[0_6px_24px_rgba(15,23,42,0.045),0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-[0_12px_32px_rgba(15,23,42,0.09)] hover:-translate-y-0.5 transition-all focus:outline-none focus-visible:ring-[3px] focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#E9EEF5]"
              >
                {showInboxBadge && (
                  <span
                    data-testid="home-door-badge-inbox"
                    aria-label={`승인 대기 ${inboxPendingCount}건`}
                    className="absolute top-4 right-4 inline-flex items-center justify-center min-w-[26px] h-[26px] px-2 rounded-full bg-[#E11D48] text-white text-sm font-extrabold tabular-nums leading-none"
                  >
                    {inboxPendingCount > 99 ? "99+" : inboxPendingCount}
                  </span>
                )}
                {showNeutralCountPill && (
                  <span
                    data-testid={`home-door-count-${doorId}`}
                    aria-label={`보유 ${doorCount}건`}
                    className="absolute top-3 right-3 inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full bg-[#F1F5F9] text-[#475569] text-sm font-bold tabular-nums leading-none"
                  >
                    {doorCount > 99 ? "99+" : doorCount}
                  </span>
                )}
                <span
                  className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] shrink-0"
                  style={{ backgroundColor: spec.softHex, color: spec.accentHex }}
                  aria-hidden="true"
                >
                  {renderDoorIcon(doorId, "h-6 w-6")}
                </span>
                <span className="text-[19px] sm:text-[22px] font-extrabold tracking-tight text-[#0F172A] leading-tight whitespace-nowrap">
                  {spec.label}
                </span>
              </Link>
            );
          })}
        </div>

        {/* ── Single Polymorphic Context Bar (ONLY solid #1D4ED8 CTA on Home) ── */}
        <div
          data-testid="home-primary-context-bar"
          className="mx-auto w-full max-w-[780px] rounded-[20px] bg-white px-4 py-3.5 sm:px-6 sm:py-5 shadow-[0_6px_24px_rgba(15,23,42,0.045),0_1px_2px_rgba(15,23,42,0.03)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4"
        >
          {fetchError ? (
            <>
              <p className="text-base font-bold text-[#991B1B] break-keep">
                {fetchError}
              </p>
              {onRetry && (
                <button
                  type="button"
                  data-testid="home-retry-btn"
                  onClick={onRetry}
                  className="inline-flex items-center justify-center min-h-[56px] px-6 rounded-[14px] bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-base font-bold whitespace-nowrap cursor-pointer shrink-0"
                >
                  다시 불러오기
                </button>
              )}
            </>
          ) : isLoading && !hasLoadedOnceRef.current ? (
            <div
              data-testid="home-context-bar-loading"
              aria-busy="true"
              className="flex items-center justify-between gap-4 w-full py-1"
            >
              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                <span className="h-11 w-11 rounded-[12px] bg-[#F1F5F9] animate-pulse shrink-0" />
                <div className="space-y-2 flex-1 max-w-[260px]">
                  <div className="h-3.5 w-24 rounded bg-[#E2E8F0] animate-pulse" />
                  <div className="h-5 w-full rounded bg-[#E2E8F0] animate-pulse" />
                </div>
              </div>
              <div className="h-[56px] w-32 rounded-[14px] bg-[#E2E8F0] animate-pulse shrink-0" />
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3.5 min-w-0">
                <span
                  className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] shrink-0"
                  style={{
                    backgroundColor: activeIdentity.softHex,
                    color: activeIdentity.accentHex,
                  }}
                  aria-hidden="true"
                >
                  {renderDoorIcon(activeBar.identityId, "h-5 w-5")}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#475569] truncate">
                    {activeBar.kicker}
                  </p>
                  <p
                    data-testid="home-context-bar-title"
                    className="text-base sm:text-lg font-extrabold text-[#0F172A] break-keep leading-snug"
                  >
                    {activeBar.title}
                  </p>
                  {activeBar.meta && (
                    <p className="text-sm font-medium text-[#475569] truncate">
                      {activeBar.meta}
                    </p>
                  )}
                </div>
              </div>

              <Link
                href={activeBar.href}
                prefetch={false}
                data-testid="home-primary-cta"
                data-solid-button="true"
                onPointerDown={() => setLockedSnapshot(liveSnapshot)}
                onFocus={() => setLockedSnapshot(liveSnapshot)}
                onBlur={() => setLockedSnapshot(null)}
                onPointerCancel={() => setLockedSnapshot(null)}
                onClick={() => setLockedSnapshot(null)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[56px] px-6 rounded-[14px] bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-base font-bold transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2"
              >
                <span>{activeBar.ctaLabel}</span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
