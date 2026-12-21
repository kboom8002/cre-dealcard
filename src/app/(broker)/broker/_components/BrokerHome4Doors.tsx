"use client";

import React, { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Building2,
  FileSpreadsheet,
  MessageSquareMore,
  Newspaper,
  Presentation,
  Bell,
  Phone,
  SlidersHorizontal,
  TrendingUp,
  UserCog,
} from "lucide-react";
import type {
  AggregatedBrokerHomeData,
  BrokerDoorBadge,
  BrokerHomeResumeItem,
} from "@/domain/broker/home-aggregated";
import { WORKSPACE_IDENTITY } from "@/lib/ux/workspace-identity";
import { FontScaleToggle } from "@/components/workspace/FontScaleToggle";
import { WorkspaceHelpButton } from "@/components/workspace/WorkspaceHelpButton";
import { QuickStatutorySetupCard } from "./QuickStatutorySetupCard";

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
  if (item.statusText === "발행됨") {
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

/**
 * Splits verbose constant prefixes ("보유 ", "상세자료 ") into a desktop-only prefix
 * and an always-visible numeric core ("81건", "요청 2건") so 2-col mobile cards at
 * 360~390px @ 17~21px never truncate the actual count behind "보유 …" / "상세…",
 * while preserving exact DOM `textContent` and >=640px full labels.
 */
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

/** R5H-05: 640px 미만 문 카드에 보이는 한 줄 설명. 360px·21px에서 잘리지 않도록 8자 이내. */
export const HOME_DOOR_MINI_SUBTITLE: Readonly<
  Record<"magazine" | "dealcards" | "im" | "inbox", string>
> = {
  magazine: "고객 뉴스 쓰기",
  dealcards: "매물 카드 보내기",
  im: "제안서 만들기",
  inbox: "요청 확인하기",
};

/** R5H-09: 이어서 하기 문서 종류 → 업무 공간 정체성 ID. */
export function resolveResumeIdentityId(
  kind: HomeMaterialKind,
): "magazine" | "dealcards" | "im" {
  return kind === "dealcard" ? "dealcards" : kind;
}

/** R5H-08: 합성(synthetic)이거나 문장·기간이 빠진 요약은 화면에 내보내지 않는다. */
export function resolveHomeTrendSummary(
  trend: AggregatedBrokerHomeData["trendHighlight"],
): { headline: string; periodLabel: string } | null {
  if (!trend || trend.synthetic) return null;
  const headline = (trend.headline || "").trim();
  const periodLabel = (trend.periodLabel || "").trim();
  if (!headline || !periodLabel) return null;
  return { headline, periodLabel };
}

/** R5H-13: 넓은 화면 최근 작업 패널에 보일 항목. 이어서 하기 문서(같은 href)는 빼고 최대 limit건. */
/**
 * Removes internal QA/verification slugs (`qa-nl-*`, `(R3 검증)`, `[GT-UAT-*]`)
 * before displaying document titles in the broker-facing commercial Home surface.
 */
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
      '[contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"], [role="menu"], [role="dialog"], [aria-modal="true"]'
    );
    if (editableAncestor) return true;
  }
  if (typeof document !== "undefined") {
    const openOverlay = document.querySelector(
      '[role="menu"], [role="dialog"][aria-modal="true"], [aria-modal="true"]'
    );
    if (openOverlay) return true;
  }
  return false;
}

export function BrokerHome4Doors({
  data,
  isLoading = false,
  fetchError = null,
  onRetry,
  hasActiveFilter = false,
  activeFilterLabel = null,
  onClearFilters,
}: BrokerHome4DoorsProps) {
  const router = useRouter();
  const {
    doors,
    resumeItem,
    statutory,
    recentActivities = [],
    pendingRequestPreview,
    scheduledCallbacks = [],
    health,
  } = data;
  const cleanDisplayName =
    (data.profile.displayName || "").replace(/\s*대표님?$/, "").trim() || "중개사";
  const dismissStorageKey = `credeal:statutory-dismissed:${data.userId || cleanDisplayName}`;
  const shortcutStorageKey = "credeal:home-door-shortcuts-v1";
  const [setupDismissed, setSetupDismissed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(dismissStorageKey) === "1";
    } catch {
      return false;
    }
  });
  const [setupCompleted, setSetupCompleted] = useState(false);
  const [showRecentList, setShowRecentList] = useState(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [shortcutsEnabled, setShortcutsEnabled] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      return window.localStorage.getItem(shortcutStorageKey) !== "0";
    } catch {
      return true;
    }
  });
  const todayLabel = useSyncExternalStore(
    emptySubscribe,
    formatClientTodayLabel,
    () => "",
  );
  const [setupExpanded, setSetupExpanded] = useState(false);
  const needsStatutorySetup = Boolean(statutory && !statutory.isComplete && !setupCompleted);

  // Keyboard shortcuts: 1~4 in confirmed order: 1. 부동산뉴스 → 2. 딜카드 → 3. IM → 4. 고객 소통.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (shouldIgnoreDoorShortcut(e, { shortcutsEnabled })) return;

      if (e.key === "1") {
        router.push(doors.magazine.href);
      } else if (e.key === "2") {
        router.push(doors.dealcards.href);
      } else if (e.key === "3") {
        router.push(doors.im.href);
      } else if (e.key === "4") {
        router.push(doors.inbox.href);
      } else if (e.key === "5") {
        router.push(data.trendHighlight?.href ?? WORKSPACE_IDENTITY.trends.href);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [router, doors, shortcutsEnabled]);

  const dedupedRecentActivities = useMemo(() => {
    const seenHrefs = new Set<string>();
    const out: BrokerHomeResumeItem[] = [];
    for (const act of recentActivities) {
      const cleanHref = (act.href || "").trim();
      if (cleanHref && seenHrefs.has(cleanHref)) {
        continue;
      }
      if (cleanHref) seenHrefs.add(cleanHref);
      out.push(act);
    }
    return out;
  }, [recentActivities]);

  const neutralBadgeClass =
    "bg-[#767680]/10 text-[#1D1D1F] border-slate-900/[0.12] hover:bg-[#767680]/15";

  const doorList = [
    {
      config: doors.magazine,
      testId: "home-task-magazine",
      aliasTestId: "quick-action-magazine",
      badgeTestId: "home-door-badge-magazine",
      glowClass: WORKSPACE_IDENTITY.magazine.doorGlowClass,
      accentBg: WORKSPACE_IDENTITY.magazine.doorAccentBgClass,
      badgeClass: doors.magazine.badge.highlight
        ? WORKSPACE_IDENTITY.magazine.doorBadgeHighlightClass
        : neutralBadgeClass,
    },
    {
      config: doors.dealcards,
      testId: "home-task-dealcards",
      aliasTestId: "quick-action-dealcard",
      badgeTestId: "home-door-badge-dealcards",
      glowClass: WORKSPACE_IDENTITY.dealcards.doorGlowClass,
      accentBg: WORKSPACE_IDENTITY.dealcards.doorAccentBgClass,
      badgeClass: doors.dealcards.badge.highlight
        ? WORKSPACE_IDENTITY.dealcards.doorBadgeHighlightClass
        : neutralBadgeClass,
    },
    {
      config: doors.im,
      testId: "home-task-im",
      aliasTestId: "quick-action-im",
      badgeTestId: "home-door-badge-im",
      glowClass: WORKSPACE_IDENTITY.im.doorGlowClass,
      accentBg: WORKSPACE_IDENTITY.im.doorAccentBgClass,
      badgeClass: doors.im.badge.highlight
        ? WORKSPACE_IDENTITY.im.doorBadgeHighlightClass
        : neutralBadgeClass,
    },
    {
      config: doors.inbox,
      testId: "home-task-inbox",
      aliasTestId: "quick-action-inbox",
      badgeTestId: "home-door-badge-inbox",
      glowClass: WORKSPACE_IDENTITY.inbox.doorGlowClass,
      accentBg: WORKSPACE_IDENTITY.inbox.doorAccentBgClass,
      badgeClass: doors.inbox.badge.highlight
        ? WORKSPACE_IDENTITY.inbox.doorBadgeHighlightClass
        : neutralBadgeClass,
    },
  ];

  const renderDoorIcon = (id: string) => {
    switch (id) {
      case "magazine":
        return <Newspaper className="w-5 h-5 sm:w-6 sm:h-6 text-[#E11D48]" strokeWidth={2.2} aria-hidden="true" />;
      case "dealcards":
        return <FileSpreadsheet className="w-5 h-5 sm:w-6 sm:h-6 text-[#EA580C]" strokeWidth={2.2} aria-hidden="true" />;
      case "im":
        return <Presentation className="w-5 h-5 sm:w-6 sm:h-6 text-[#059669]" strokeWidth={2.2} aria-hidden="true" />;
      case "inbox":
        return <MessageSquareMore className="w-5 h-5 sm:w-6 sm:h-6 text-[#1D4ED8]" strokeWidth={2.2} aria-hidden="true" />;
      default:
        return <Building2 className="w-5 h-5 sm:w-6 sm:h-6 text-[#1D1D1F]" strokeWidth={2.2} aria-hidden="true" />;
    }
  };

  const resumeKind: HomeMaterialKind | null = resumeItem
    ? resolveHomeMaterialKind(resumeItem)
    : null;
  const resumeKindLabel = resumeKind ? formatHomeMaterialKindLabel(resumeKind) : "";
  const resumeFactualStatus = resumeItem ? formatHomeFactualStatus(resumeItem) : "";
  const resumeIdentityId = resolveResumeIdentityId(resumeKind ?? "dealcard");
  const trendSummary = resolveHomeTrendSummary(data.trendHighlight);
  const otherRecentActivities = selectOtherRecentActivities(dedupedRecentActivities, resumeItem);
  const isPublishedResume = resumeItem?.statusText === "발행됨";
  const resumeCtaLabel = resumeItem
    ? resumeKind === "im"
      ? isPublishedResume
        ? "공개한 제안서 이어서 고치기"
        : "제안서(IM) 이어서 쓰기"
      : resumeKind === "dealcard"
        ? isPublishedResume
          ? resumeItem.hasConfirmedDelivery
            ? "보낸 딜카드 이어서 고치기"
            : "공개한 딜카드 이어서 고치기"
          : "딜카드 이어서 쓰기"
        : resumeKind === "magazine"
          ? isPublishedResume
            ? "공개한 뉴스 보기"
            : "부동산뉴스 이어서 쓰기"
          : "이어서 쓰기"
    : "이어서 쓰기";
  const resumeMobileCtaLabel = resumeItem
    ? isPublishedResume
      ? resumeKind === "magazine"
        ? "공개한 뉴스 보기"
        : "이어서 고치기"
      : "이어서 쓰기"
    : "이어서 쓰기";
  const showPendingRequestsBanner =
    doors.inbox.badge.count > 0 && doors.inbox.badge.href.includes("filter=todo");
  const primaryHeroKind: "pending_gate" | "callback_today" | "resume" | "quick_memo" =
    showPendingRequestsBanner
      ? "pending_gate"
      : scheduledCallbacks.length > 0
      ? "callback_today"
      : resumeItem
      ? "resume"
      : "quick_memo";
  const hasHealthError = Boolean(
    fetchError ||
      (health && (!health.dealsOk || health.imOk === false || !health.magazineOk || !health.inboxOk)),
  );
  const totalDoorCount =
    (doors.magazine.badge.count || 0) +
    (doors.dealcards.badge.count || 0) +
    (doors.im.badge.count || 0) +
    (doors.inbox.badge.count || 0);
  const isFilteredEmpty = Boolean(!isLoading && hasActiveFilter && totalDoorCount === 0 && !resumeItem);
  const isTrueEmpty = Boolean(
    !isLoading && !hasHealthError && !hasActiveFilter && totalDoorCount === 0 && !resumeItem,
  );
  const homeViewState = isLoading
    ? "loading"
    : hasHealthError
    ? "error"
    : isFilteredEmpty
    ? "filtered_empty"
    : isTrueEmpty
    ? "empty"
    : "ready";

  const handleToggleSetupDismiss = (nextDismissed: boolean) => {
    setSetupDismissed(nextDismissed);
    if (typeof window !== "undefined") {
      try {
        if (nextDismissed) {
          window.localStorage.setItem(dismissStorageKey, "1");
        } else {
          window.localStorage.removeItem(dismissStorageKey);
        }
      } catch {
        // ignore storage error
      }
    }
  };

  const handleToggleShortcuts = () => {
    const next = !shortcutsEnabled;
    setShortcutsEnabled(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(shortcutStorageKey, next ? "1" : "0");
      } catch {
        // ignore
      }
    }
  };

  const greetingTitle =
    data.profile.role === "representative" || data.profile.role === "owner_broker"
      ? `${cleanDisplayName} 대표님, 오늘의 중개 업무`
      : `${cleanDisplayName}님, 오늘의 중개 업무`;

  const pendingRequestsNode = showPendingRequestsBanner ? (
    <Link
      href="/broker/w/inbox?filter=todo"
      data-testid="home-pending-requests-banner"
      className={`flex items-center justify-between gap-2 rounded-xl border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-950 transition-colors ${
        primaryHeroKind === "pending_gate"
          ? "min-h-[48px] sm:min-h-[52px] px-3 sm:px-5 py-1.5 sm:py-3.5 text-sm sm:text-base font-extrabold"
          : "min-h-[48px] px-3 sm:px-4 py-2 text-sm sm:text-base font-bold"
      }`}
    >
      <span className="min-w-0 truncate sm:whitespace-normal sm:break-keep">
        <Bell className="inline w-4 h-4 mr-1 align-[-2px]" aria-hidden="true" />
        <span className="hidden sm:inline">상세</span>자료 요청 {doors.inbox.badge.count}건
        <span className="hidden sm:inline"> · 승인 대기</span>
        {pendingRequestPreview?.clientName || pendingRequestPreview?.buildingTitle ? (
          <span className="hidden sm:inline">
            {` (${[
              pendingRequestPreview.clientName,
              pendingRequestPreview.buildingTitle,
              pendingRequestPreview.timeAgo,
            ]
              .filter(Boolean)
              .join(" · ")})`}
          </span>
        ) : null}
      </span>
      <span className="shrink-0 font-extrabold text-[#B45309] whitespace-nowrap">
        <span className="sm:hidden">확인 ›</span>
        <span className="hidden sm:inline">요청 확인하기 ›</span>
      </span>
    </Link>
  ) : null;

  const callbacksNode =
    scheduledCallbacks.length > 0 ? (
      <section
        data-testid="home-today-callbacks-section"
        aria-label="오늘 다시 연락할 일정"
        className={
          primaryHeroKind === "callback_today"
            ? "rounded-xl border border-[#1D4ED8]/40 bg-blue-50/85 px-3 sm:px-5 py-2 sm:py-3.5 space-y-1.5 sm:space-y-2"
            : "rounded-xl border border-blue-200/80 bg-blue-50/50 px-3 sm:px-4 py-2 space-y-1.5"
        }
      >
        <p className="text-sm font-extrabold text-[#1E3A8A]">
          <Phone className="inline w-4 h-4 mr-1 align-[-2px]" aria-hidden="true" />
          오늘 다시 연락 ({scheduledCallbacks.length}건)
        </p>
        <ul className="space-y-1.5">
          {scheduledCallbacks.map((cb) => (
            <li key={cb.id}>
              <Link
                href={`/broker/w/inbox?thread=${encodeURIComponent(cb.threadId)}`}
                className="flex flex-wrap items-center justify-between gap-2 min-h-[44px] rounded-[10px] border border-blue-200 bg-white px-3 py-1.5 text-sm text-[#0F172A] hover:bg-blue-50"
              >
                <span className="font-bold">
                  {cb.clientName} · {cb.buildingTitle} ({cb.actionLabel})
                </span>
                <span className="font-semibold text-[#1D4ED8]">{cb.callbackLabel} ›</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    ) : null;

  const resumeNode = resumeItem ? (
    <section
      data-testid="home-resume-bar"
      data-resume-kind={resumeKind || undefined}
      data-resume-id={resumeItem.id}
      className={
        primaryHeroKind === "resume"
          ? "relative bg-white border border-[#1D4ED8]/40 rounded-xl px-2.5 py-1.5 sm:border-0 sm:rounded-none sm:px-3.5 sm:py-4 transition-colors space-y-1 sm:space-y-2"
          : "relative rounded-xl border border-[#CBD5E1] bg-white px-3 sm:px-4 py-2 sm:py-2.5 transition-colors space-y-1.5"
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <span
            data-testid="home-resume-identity-chip"
            className={`hidden sm:flex items-center justify-center min-w-[44px] min-h-[44px] w-[44px] h-[44px] rounded-[10px] shrink-0 ${
              WORKSPACE_IDENTITY[resumeIdentityId].softBgClass
            }`}
          >
            {renderDoorIcon(resumeIdentityId)}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap leading-tight">
              <span className="text-sm font-bold text-[#0055D4]">
                {isPublishedResume
                  ? resumeKind === "dealcard" && !resumeItem.hasConfirmedDelivery
                    ? "공개한 딜카드"
                    : "고객 공개 중"
                  : "이어서 하기"}
              </span>
              <span aria-hidden="true" className="text-sm text-[#334155]">
                ·
              </span>
              <span
                data-testid="home-resume-factual-status"
                className="text-sm font-semibold text-[#1E293B]"
              >
                {resumeFactualStatus}
              </span>
              <span aria-hidden="true" className="text-sm text-[#334155]">
                ·
              </span>
              <span className="text-sm text-[#334155] font-medium">
                {resumeItem.timeAgo}
              </span>
            </div>
            <h2 className="text-sm sm:text-2xl font-bold text-[#1D1D1F] leading-tight truncate sm:whitespace-normal sm:break-keep mt-0.5">
              <span
                data-testid="home-resume-kind-prefix"
                className="font-extrabold text-[#1E40AF]"
              >
                {resumeKindLabel} ·{" "}
              </span>
              <span>
                {resumeItem.title}
                {resumeItem.disambiguator ? (
                  <span
                    data-testid="home-resume-disambiguator"
                    className="sm:block sm:mt-1 sm:text-base sm:font-medium sm:text-[#334155]"
                  >
                    <span className="sm:hidden"> · </span>
                    {resumeItem.disambiguator}
                  </span>
                ) : null}
              </span>
            </h2>
            {isPublishedResume && resumeKind === "im" && (
              <p className="hidden sm:block text-sm font-medium text-[#334155] mt-0.5 break-keep">
                고친 내용은 [다시 올리기]를 눌러야 고객 화면에 바뀌어요
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto min-w-0">
          <Link
            href={resumeItem.href}
            data-testid="home-resume-primary-link"
            className={
              primaryHeroKind === "resume"
                ? "inline-flex flex-1 sm:flex-initial flex-wrap items-center justify-center gap-1.5 px-3 sm:px-4 py-1.5 min-h-[56px] min-w-[53px] rounded-lg bg-[#1E40AF] hover:bg-[#1E3A8A] text-white font-bold text-sm sm:text-base transition-colors text-center break-keep"
                : "inline-flex flex-1 sm:flex-initial flex-wrap items-center justify-center gap-1.5 px-3.5 py-2 min-h-[56px] min-w-[53px] rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-[#1E40AF] font-bold text-sm transition-colors text-center break-keep"
            }
          >
            <span className="sm:hidden">{resumeMobileCtaLabel}</span>
            <span className="hidden sm:inline">{resumeCtaLabel}</span>
            <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </Link>
          {dedupedRecentActivities.length > 1 && (
            <button
              type="button"
              data-testid="home-recent-activities-toggle"
              onClick={() => setShowRecentList((prev) => !prev)}
              aria-expanded={showRecentList}
              className="min-h-[44px] min-w-[44px] px-2.5 sm:px-3 py-1.5 rounded-[10px] border border-[#64748B] bg-white hover:bg-slate-50 text-sm font-bold text-[#1D1D1F] cursor-pointer whitespace-nowrap shrink-0 lg:hidden"
            >
              {showRecentList ? (
                "최근 접기"
              ) : (
                <>
                  <span className="sm:hidden">최근 ({dedupedRecentActivities.length})</span>
                  <span className="hidden sm:inline">
                    최근 작업 보기 ({dedupedRecentActivities.length})
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {showRecentList && dedupedRecentActivities.length > 1 && (
        <ul
          data-testid="home-recent-activities-list"
          className="border-t border-slate-200 pt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 lg:hidden"
        >
          {dedupedRecentActivities.map((act) => {
            const actKind = resolveHomeMaterialKind(act);
            const actKindLabel = formatHomeMaterialKindLabel(actKind);
            const actFactualStatus = formatHomeFactualStatus(act);
            return (
              <li key={`${actKind}-${act.id}-${act.href}`}>
                <Link
                  href={act.href}
                  data-testid={`home-recent-activity-${actKind}-${act.id}`}
                  data-activity-kind={actKind}
                  data-activity-id={act.id}
                  className="flex flex-wrap items-center justify-between gap-2 min-h-[44px] rounded-xl border border-slate-200 bg-slate-50/80 hover:bg-white px-3 py-2 text-sm text-[#1D1D1F]"
                >
                  <span
                    data-testid="recent-activity-kind-title"
                    className="min-w-0 font-bold break-keep"
                  >
                    <span className="text-[#0055D4]">{actKindLabel}</span>
                    <span>
                      {" "}
                      · {act.title}
                      {act.disambiguator
                        ? ` · ${act.disambiguator}`
                        : act.editionLabel && act.editionLabel !== act.title
                          ? ` · ${act.editionLabel}`
                          : ""}
                    </span>
                  </span>
                  <span className="shrink-0 inline-flex items-center gap-1.5 text-sm text-[#334155]">
                    <span data-testid="recent-activity-status">{actFactualStatus}</span>
                    <span aria-hidden="true">·</span>
                    <span data-testid="recent-activity-time">{act.timeAgo}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  ) : null;

  const quickMemoNode = (
    <div
      data-testid="home-quick-memo-card"
      className={
        primaryHeroKind === "quick_memo"
          ? "flex flex-wrap items-center justify-between gap-2 sm:gap-3 rounded-xl border border-[#1D4ED8]/40 bg-white px-3 sm:px-3.5 py-2 sm:py-4"
          : primaryHeroKind === "resume"
            ? "flex items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-white px-2.5 py-0.5 sm:border-0 sm:rounded-none sm:px-3.5 sm:py-2"
            : "flex items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-white px-2.5 sm:px-4 py-0.5 sm:py-1"
      }
    >
      <div className="min-w-0">
        <p
          className={
            primaryHeroKind === "quick_memo"
              ? "text-base sm:text-lg font-extrabold text-[#1D1D1F] break-keep leading-snug"
              : "text-sm sm:text-base font-semibold sm:font-medium text-[#334155] break-keep leading-snug"
          }
        >
          {primaryHeroKind === "quick_memo" ? (
            "매도인 전화를 받으셨나요? 고객에게 공개되지 않는 비공개 메모부터 남길 수 있어요."
          ) : (
            <>
              <span className="sm:hidden whitespace-nowrap">비공개 메모</span>
              <span className="hidden sm:inline">매도인 전화를 받았다면 비공개 메모부터 남기세요</span>
            </>
          )}
        </p>
      </div>
      <Link
        href="/broker/w/dealcards?new=1"
        data-testid="home-quick-new-memo-btn"
        className={
          primaryHeroKind === "quick_memo"
            ? "inline-flex min-h-[53px] min-w-[53px] items-center justify-center gap-1.5 rounded-lg bg-[#1E40AF] hover:bg-[#1E3A8A] px-3 sm:px-4 py-1.5 text-sm sm:text-base font-bold text-white whitespace-nowrap shrink-0"
            : "inline-flex min-h-[53px] min-w-[53px] items-center justify-center gap-1.5 rounded-[10px] border border-[#64748B] bg-white hover:bg-slate-50 px-2.5 sm:px-4 py-1 text-sm font-bold text-[#1D1D1F] whitespace-nowrap shrink-0"
        }
      >
        <span>매물 메모 쓰기</span>
        <ArrowRight className="w-4 h-4" aria-hidden="true" />
      </Link>
    </div>
  );

  const primaryHeroNode =
    primaryHeroKind === "pending_gate"
      ? pendingRequestsNode
      : primaryHeroKind === "callback_today"
      ? callbacksNode
      : primaryHeroKind === "resume"
      ? resumeNode
      : quickMemoNode;

  const deferredSecondaryNodes = [
    primaryHeroKind !== "pending_gate" ? pendingRequestsNode : null,
    primaryHeroKind !== "callback_today" ? callbacksNode : null,
    primaryHeroKind !== "resume" ? resumeNode : null,
  ].filter((n): n is React.ReactElement => n !== null);

  if (isLoading) {
    return (
      <div
        role="status"
        aria-label="홈 화면을 불러오는 중입니다"
        data-testid="home-loading-skeleton"
        data-home-state="loading"
        className="w-full max-w-5xl mx-auto px-3 sm:px-6 py-2 sm:py-4 space-y-3"
      >
        <div className="h-12 w-64 rounded-xl bg-slate-200/80 animate-pulse" />
        <div className="h-20 w-full rounded-xl bg-slate-100 border border-slate-200 animate-pulse" />
        <div className="grid grid-cols-2 gap-1.5 sm:gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-24 sm:h-28 rounded-xl bg-white border border-slate-200 p-3 animate-pulse"
            >
              <div className="h-5 w-24 rounded bg-slate-200" />
              <div className="h-4 w-32 rounded bg-slate-100 mt-2" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      data-home-state={homeViewState}
      className="w-full max-w-5xl mx-auto px-3 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-24 sm:py-3.5 lg:py-4 space-y-3.5 sm:space-y-3.5 lg:space-y-4"
    >
      {/* ── 1. Institutional CRE Studio Header (Zero Horizontal Toolbar Overflow) ── */}
      <header
        data-testid="home-studio-header"
        className="flex flex-col sm:flex-row sm:flex-wrap sm:items-start justify-between gap-2 sm:gap-3 -mx-3 px-3 sm:mx-0 sm:px-0 py-2.5 sm:py-0 sm:pb-2.5 bg-[#E8EEF5] sm:bg-transparent border-b border-[#CBD5E1]"
      >
        <div
          data-testid="home-header-toolbar"
          className="flex sm:order-2 flex-wrap items-center justify-between sm:justify-end gap-1 sm:gap-2 w-full sm:w-auto sm:shrink-0 min-w-0"
        >
          <FontScaleToggle variant="stepper" />

          <button
            type="button"
            data-testid="home-mobile-tools-toggle-btn"
            aria-label="설정 및 도움말"
            onClick={() => setMobileToolsOpen((prev) => !prev)}
            aria-expanded={mobileToolsOpen}
            className="sm:hidden inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] px-2 py-1 rounded-[10px] border border-[#CBD5E1] bg-white hover:bg-slate-50 text-sm font-semibold text-[#1D1D1F] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4 text-[#0055D4] shrink-0" aria-hidden="true" />
            <span>
              설정<span className="hidden min-[400px]:inline"> · 도움말</span>
            </span>
            {needsStatutorySetup && statutory && (
              <span className="inline-flex items-center rounded-full bg-amber-100 border border-amber-300 px-1.5 py-0.5 text-sm font-extrabold text-amber-950">
                {statutory.filledCount}/{statutory.totalCount}
              </span>
            )}
          </button>

          <div
            data-testid="home-secondary-tools-tray"
            className={`${
              mobileToolsOpen ? "flex" : "hidden sm:flex"
            } flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto min-w-0`}
          >
            <WorkspaceHelpButton workspace="home" />
            <button
              type="button"
              data-testid="home-shortcuts-toggle-btn"
              onClick={handleToggleShortcuts}
              aria-pressed={shortcutsEnabled}
              className="inline-flex items-center min-h-[44px] min-w-[44px] px-2.5 py-1.5 rounded-[10px] border border-[#CBD5E1] bg-transparent hover:bg-slate-100 text-sm font-medium text-[#334155] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {shortcutsEnabled ? "단축키 1~5" : "단축키 꺼짐"}
            </button>
            <Link
              href={needsStatutorySetup ? "/broker/profile?focus=statutory" : "/broker/profile"}
              data-testid="home-profile-settings-btn"
              className="inline-flex justify-center items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 min-h-[44px] rounded-[10px] bg-transparent hover:bg-slate-100 border border-[#CBD5E1] text-[#1D1D1F] font-medium text-sm transition-colors whitespace-nowrap text-center"
            >
              <UserCog className="w-4 h-4 text-[#0055D4] shrink-0" aria-hidden="true" />
              <span>
                내 프로필<span className="hidden sm:inline"> · 사무소 설정</span>
              </span>
              {needsStatutorySetup && statutory && (
                <span
                  data-testid="home-profile-missing-badge"
                  className="inline-flex items-center rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-sm font-extrabold text-amber-950"
                >
                  미입력 ({statutory.filledCount}/{statutory.totalCount})
                </span>
              )}
            </Link>
          </div>
        </div>

        <div className="sm:order-1 space-y-0.5 sm:space-y-1 min-w-0 flex-1">
          <div className="hidden sm:inline-flex flex-wrap items-center gap-2 text-sm font-semibold text-[#334155]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[6px] bg-[#1D1D1F] text-white text-sm font-bold tracking-tight">
              <Building2 className="w-3.5 h-3.5 text-[#60A5FA]" aria-hidden="true" />
              <span>크리딜</span>
            </span>
            {todayLabel && <span>{todayLabel}</span>}
          </div>
          <h1 className="text-lg sm:text-3xl font-extrabold text-[#1D1D1F] tracking-tight leading-tight sm:pt-0.5 truncate sm:whitespace-normal break-keep">
            {greetingTitle}
          </h1>
        </div>
      </header>

      {/* ── 1.5 Aggregation Failure Honest Banner (UX-10 / HOME-07 / R4-20) ── */}
      {hasHealthError && (
        <div
          role="alert"
          data-testid="home-health-error-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm sm:text-base font-bold text-rose-950"
        >
          <span>
            {fetchError
              ? fetchError
              : health && !health.inboxOk
                ? "요청 수를 확인하지 못했습니다. 다른 업무 공간과 저장된 문서는 바로 이용하실 수 있습니다."
                : "문서 집계를 확인하지 못한 항목이 있습니다. 아래 업무 공간은 바로 이용하실 수 있습니다."}
          </span>
          <button
            type="button"
            data-testid="home-health-retry-btn"
            onClick={() => {
              if (onRetry) {
                onRetry();
              } else {
                router.refresh();
              }
            }}
            className="min-h-[44px] rounded-[10px] border border-rose-400 bg-white px-3.5 py-2 text-sm font-extrabold text-rose-900 hover:bg-rose-100 cursor-pointer"
          >
            다시 불러오기
          </button>
        </div>
      )}

      {/* ── 1.6 Filtered 0-Result Separation (R4-20) ── */}
      {isFilteredEmpty && (
        <div
          role="status"
          data-testid="home-filtered-empty-state"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-slate-50 px-4 py-3 text-sm sm:text-base font-bold text-[#1D1D1F]"
        >
          <span>
            조건에 맞는 항목이 없습니다
            {activeFilterLabel ? ` (${activeFilterLabel})` : ""}
          </span>
          {onClearFilters && (
            <button
              type="button"
              data-testid="home-clear-filters-btn"
              onClick={onClearFilters}
              className="min-h-[44px] rounded-[10px] border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm font-extrabold text-[#1D1D1F] hover:bg-slate-100 cursor-pointer"
            >
              조건 지우기
            </button>
          )}
        </div>
      )}

      {/* ── 2. First Action Priority (1순위) + Private Quick Memo Entry (Zero Duplicate) ── */}
      <div
        data-testid="home-now-group"
        data-grouped={primaryHeroKind === "resume" ? "true" : undefined}
        className={
          primaryHeroKind === "resume"
            ? "space-y-3 sm:space-y-0 sm:rounded-xl sm:border sm:border-[#CBD5E1] sm:bg-white sm:divide-y sm:divide-slate-200 sm:overflow-hidden"
            : "space-y-3 sm:space-y-2"
        }
      >
        <div data-testid="home-primary-hero" data-hero-kind={primaryHeroKind}>
          {primaryHeroNode}
        </div>
        {primaryHeroKind !== "quick_memo" && quickMemoNode}
      </div>

      {/* ── 3. 2x2 Four-Door Task Hub Grid (First Viewport on Mobile 390x844, 375x660 & Desktop) ── */}
      <section
        data-testid="home-four-doors-grid"
        aria-label="네 가지 핵심 중개 업무"
        className="grid grid-cols-2 gap-3 sm:gap-4"
      >
        <h2
          id="home-doors-heading"
          data-testid="home-doors-heading"
          className={
            homeViewState === "empty"
              ? "sr-only sm:not-sr-only sm:col-span-2 sm:text-base sm:font-bold sm:text-[#334155]"
              : "sr-only"
          }
        >
          무엇을 할까요?
        </h2>
        {doorList.map((door) => {
          const showBadge =
            shouldShowHomeDoorBadge(door.config.badge) &&
            !(door.config.id === "inbox" && showPendingRequestsBanner);
          return (
            <div
              key={door.config.id}
              data-testid={`home-door-card-${door.config.id}`}
              className="relative group cursor-pointer rounded-xl bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] hover:border-[#1E40AF] transition-colors overflow-hidden flex flex-col justify-between px-3 py-3 sm:p-3.5 min-h-[84px] min-w-[53px] sm:min-h-[104px]"
            >
              {/* Top Bar with Single Workspace Icon Cue & Non-Zero Status Badge */}
              <div className="relative z-20 flex items-center justify-between gap-1 sm:gap-3 mb-0 sm:mb-1.5 min-w-0 pointer-events-none">
                <span className="w-6 h-6 sm:w-8 sm:h-8 rounded-lg bg-[#F8FAFC] flex items-center justify-center shrink-0">
                  {renderDoorIcon(door.config.id)}
                </span>

                {isLoading ? (
                  <span
                    aria-hidden="true"
                    data-testid={`${door.badgeTestId}-skeleton`}
                    className="inline-block h-6 w-14 rounded-full bg-slate-200/80 animate-pulse"
                  />
                ) : showBadge && (() => {
                  const isHighlightedInboxPill =
                    door.config.id === "inbox" && !showPendingRequestsBanner;
                  const { desktopOnlyPrefix, coreLabel } = splitDoorBadgeResponsivePrefix(
                    door.config.badge.label,
                  );
                  return (
                    <Link
                      href={door.config.badge.href}
                      data-testid={door.badgeTestId}
                      onClick={(e) => e.stopPropagation()}
                      className={`pointer-events-auto relative z-20 inline-flex min-w-[44px] max-w-full items-center justify-center gap-1 py-1 sm:py-1.5 min-h-[44px] rounded-full border text-sm whitespace-nowrap transition-colors ${
                        isHighlightedInboxPill
                          ? `px-2 sm:px-2.5 font-bold ${door.badgeClass}`
                          : "px-1.5 sm:px-2.5 font-bold bg-transparent border-transparent text-[#1D1D1F] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                      }`}
                      title={
                        door.config.badge.isError && door.config.id === "inbox"
                          ? "요청 수를 확인하지 못했습니다"
                          : `${door.config.title} 목록 바로가기`
                      }
                      aria-label={
                        door.config.badge.isError && door.config.id === "inbox"
                          ? "확인 불가 · 요청 수를 확인하지 못했습니다"
                          : door.config.badge.isError
                            ? `${door.config.title} 확인 불가`
                            : door.config.id === "magazine" && door.config.badge.count > 0
                              ? `부동산뉴스 ${door.config.badge.count}건 목록 보기`
                              : door.config.id === "dealcards" && door.config.badge.count > 0
                                ? `딜카드 ${door.config.badge.count}건 보기`
                                : door.config.id === "im" && door.config.badge.count > 0
                                  ? `제안서(IM) ${door.config.badge.count}건 보기`
                                  : door.config.id === "inbox" && door.config.badge.count > 0
                                    ? `고객 소통 · ${door.config.badge.label} 확인하기`
                                    : undefined
                      }
                    >
                      <span className="truncate">
                        {desktopOnlyPrefix ? (
                          <span className="hidden sm:inline">{desktopOnlyPrefix}</span>
                        ) : null}
                        <span>{coreLabel}</span>
                      </span>
                      <span className="hidden sm:inline text-sm opacity-80" aria-hidden="true">
                        ›
                      </span>
                    </Link>
                  );
                })()}
              </div>

              {/* Door Main Action Link (stretched across full card surface >= 53px) */}
              <div className="relative z-10">
                <Link
                  href={door.config.href}
                  data-testid={door.testId}
                  data-alias-testid={door.aliasTestId}
                  onKeyDown={(e) => {
                    if (e.key === " ") {
                      e.preventDefault();
                      router.push(door.config.href);
                    }
                  }}
                  className="flex flex-col justify-center min-h-[53px] min-w-[53px] group-hover:text-[#0055D4] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0055D4] rounded-lg after:absolute after:inset-0 after:z-10 after:rounded-xl after:content-['']"
                >
                  <h3 className="text-base sm:text-xl font-extrabold text-[#1D1D1F] group-hover:text-[#0055D4] transition-colors flex items-center justify-between gap-1 tracking-tight leading-tight">
                    <span className="break-keep">{door.config.title}</span>
                    <ArrowRight
                      className="w-4 h-4 sm:w-5 sm:h-5 text-[#334155] group-hover:text-[#0055D4] group-hover:translate-x-1 transition-all shrink-0"
                      aria-hidden="true"
                    />
                  </h3>
                  <p className="hidden sm:block text-base text-[#334155] font-medium mt-1 leading-snug">
                    {door.config.subtitle}
                  </p>
                  <p
                    data-testid={`home-door-mini-${door.config.id}`}
                    className="sm:hidden text-sm text-[#334155] font-medium leading-tight truncate"
                  >
                    {HOME_DOOR_MINI_SUBTITLE[door.config.id]}
                  </p>
                </Link>
              </div>
            </div>
          );
        })}
      </section>

      {/* ── 3.5 Full-Width 5th Horizontal Row: 시장동향 (14_TRENDS_WORKSPACE.md §1, U01) ── */}
      <section aria-label="시장동향 바로가기">
        <Link
          href={data.trendHighlight?.href ?? WORKSPACE_IDENTITY.trends.href}
          data-testid="home-task-trends"
          onKeyDown={(e) => {
            if (e.key === " ") {
              e.preventDefault();
              router.push(data.trendHighlight?.href ?? WORKSPACE_IDENTITY.trends.href);
            }
          }}
          className="group relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 min-h-[44px] rounded-xl bg-white hover:bg-[#F8FAFC] border border-[#CBD5E1] hover:border-[#1E40AF] px-4 py-3 sm:px-3.5 sm:py-3.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0055D4]"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <span
              className="flex items-center justify-center w-11 h-11 rounded-[10px] bg-[#F1EEFF] text-[#5032A9] shrink-0"
              aria-hidden="true"
            >
              <TrendingUp className="w-6 h-6" strokeWidth={2.2} aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base sm:text-xl font-extrabold text-[#1D1D1F] group-hover:text-[#0055D4] transition-colors">
                  {WORKSPACE_IDENTITY.trends.label}
                </h3>
                {trendSummary ? (
                  <span
                    data-testid="home-trends-period"
                    className="inline-flex items-center rounded-[6px] bg-[#F1EEFF] px-2.5 py-0.5 text-sm font-bold text-[#5032A9]"
                  >
                    {trendSummary.periodLabel}
                  </span>
                ) : null}
              </div>
              <p className="text-sm sm:text-base font-medium text-[#334155] break-keep leading-snug">
                {trendSummary?.headline ?? "관심 지역 동향 찾기"}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-[10px] bg-white border border-[#64748B] px-4 py-2 text-sm font-bold text-[#1D1D1F] group-hover:border-[#1E40AF] group-hover:text-[#1E40AF] transition-colors shrink-0">
            <span>동향 보기</span>
            <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </span>
        </Link>
      </section>

      {/* ── 3.6 첫 사용 안내 (R5H-06): 문서·요청이 하나도 없는 계정에서만. 다섯 업무(문 4개 + 시장동향) 아래에 둔다 ── */}
      {homeViewState === "empty" && (
        <div
          data-testid="home-first-run-guide"
          className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 rounded-xl border border-[#CBD5E1] bg-white px-3 sm:px-3.5 py-2 sm:py-3"
        >
          <div className="min-w-0">
            <p className="text-base sm:text-lg font-bold text-[#1D1D1F] break-keep leading-snug">
              처음이세요?
            </p>
            <p className="text-sm sm:text-base font-medium text-[#334155] break-keep leading-snug">
              다섯 가지 업무가 어떻게 이어지는지 먼저 살펴보세요.
            </p>
          </div>
          <Link
            href="/broker/tutorial#module-01"
            data-testid="home-first-run-guide-link"
            className="inline-flex min-h-[53px] min-w-[53px] items-center justify-center gap-1.5 rounded-[10px] border border-[#64748B] bg-white hover:bg-slate-50 px-3 sm:px-4 py-1 text-sm font-bold text-[#1D1D1F] whitespace-nowrap shrink-0"
          >
            <span>전체 흐름 살펴보기</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>
      )}

      {/* ── 4. Quiet Secondary Queue (Deferred below 2x2 task grid so 4 doors stay in first viewport) ── */}
      {deferredSecondaryNodes.length > 0 && (
        <div data-testid="home-secondary-actions-bar" className="space-y-2">
          {deferredSecondaryNodes.map((node, i) => (
            <React.Fragment key={i}>{node}</React.Fragment>
          ))}
        </div>
      )}

      {/* ── 4.5 넓은 화면 최근 작업 (R5H-13): 1024px 이상에서 펼쳐 둔다. 좁은 화면은 기존 토글을 쓴다 ── */}
      {otherRecentActivities.length > 0 && (
        <section
          data-testid="home-recent-panel"
          aria-labelledby="home-recent-panel-heading"
          className="hidden lg:block rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-3 space-y-2"
        >
          <h2
            id="home-recent-panel-heading"
            className="text-base font-bold text-[#334155]"
          >
            다른 최근 작업 {otherRecentActivities.length}건
          </h2>
          <ul className="grid grid-cols-2 gap-2">
            {otherRecentActivities.map((act) => {
              const actKind = resolveHomeMaterialKind(act);
              const actIdentityId = resolveResumeIdentityId(actKind);
              return (
                <li key={`panel-${actKind}-${act.id}-${act.href}`}>
                  <Link
                    href={act.href}
                    data-testid={`home-recent-panel-item-${actKind}-${act.id}`}
                    className="flex items-center gap-2.5 min-h-[53px] rounded-[10px] border border-slate-200 bg-white hover:bg-[#F8FAFC] hover:border-[#1E40AF] px-3 py-2 text-sm text-[#1D1D1F] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0055D4]"
                  >
                    <span
                      className={`flex items-center justify-center w-8 h-8 rounded-lg shrink-0 ${
                        WORKSPACE_IDENTITY[actIdentityId].softBgClass
                      }`}
                      aria-hidden="true"
                    >
                      {renderDoorIcon(actIdentityId)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold break-keep">
                        {(() => {
                          const cleanTitle = sanitizeHomeVisibleLabel(act.title);
                          const cleanDisambig = sanitizeHomeVisibleLabel(act.disambiguator);
                          const cleanEdLabel = sanitizeHomeVisibleLabel(act.editionLabel);
                          const tail = cleanDisambig
                            ? ` · ${cleanDisambig}`
                            : cleanEdLabel && cleanEdLabel !== cleanTitle
                              ? ` · ${cleanEdLabel}`
                              : "";
                          return `${formatHomeMaterialKindLabel(actKind)} · ${cleanTitle}${tail}`;
                        })()}
                      </span>
                      <span className="block text-[#334155]">
                        {formatHomeFactualStatus(act)} · {act.timeAgo}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* ── 5. 첫 시작 60초 법정 5항목 설정 (기본 접힘 요약 · 필요 시 펼침) ── */}
      {needsStatutorySetup && setupExpanded && !setupDismissed && statutory && (
        <QuickStatutorySetupCard
          statutory={statutory}
          onCompleted={() => {
            setSetupCompleted(true);
            setSetupExpanded(false);
          }}
          onDismiss={() => {
            setSetupExpanded(false);
            handleToggleSetupDismiss(true);
          }}
        />
      )}
      {needsStatutorySetup && (!setupExpanded || setupDismissed) && statutory && (
        <div
          data-testid="home-statutory-collapsed-bar"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50/80 px-4 py-2.5 text-sm font-bold text-amber-950"
        >
          <span>
            고객에게 공개하기 전 사무소 정보 확인 ({statutory.filledCount}/{statutory.totalCount})
            {setupDismissed ? " · 미룬 상태가 저장되었습니다" : ""}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="home-statutory-reopen-btn"
              onClick={() => {
                handleToggleSetupDismiss(false);
                setSetupExpanded(true);
              }}
              className="min-h-[44px] rounded-[10px] border border-amber-400 bg-white px-3 py-1.5 text-sm font-extrabold text-amber-950 hover:bg-amber-100 cursor-pointer"
            >
              사무소 정보 입력
            </button>
            {!setupDismissed && (
              <button
                type="button"
                data-testid="quick-setup-dismiss-btn"
                onClick={() => handleToggleSetupDismiss(true)}
                className="min-h-[44px] rounded-[10px] border border-[#CBD5E1] bg-white/90 px-3 py-1.5 text-sm font-semibold text-[#475569] hover:bg-slate-50 cursor-pointer"
              >
                먼저 둘러보기
              </button>
            )}
          </div>
        </div>
      )}

      {setupCompleted && (
        <div
          role="status"
          data-testid="home-statutory-complete-banner"
          className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-base font-bold text-emerald-900"
        >
          ✓ 중개사무소 법정 5항목 설정 완료 — 이제 4대 핵심 업무를 바로 이용하실 수 있습니다.
        </div>
      )}
    </div>
  );
}
