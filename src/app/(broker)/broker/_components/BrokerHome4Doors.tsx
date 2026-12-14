"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Building2,
  FileSpreadsheet,
  MessageSquareMore,
  Newspaper,
  Presentation,
  Sparkles,
  UserCog,
} from "lucide-react";
import type { AggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";
import { WORKSPACE_IDENTITY } from "@/lib/ux/workspace-identity";
import { FontScaleToggle } from "@/components/workspace/FontScaleToggle";
import { WorkspaceHelpButton } from "@/components/workspace/WorkspaceHelpButton";
import { QuickStatutorySetupCard } from "./QuickStatutorySetupCard";

interface BrokerHome4DoorsProps {
  data: AggregatedBrokerHomeData;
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

export function BrokerHome4Doors({ data }: BrokerHome4DoorsProps) {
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
  const [shortcutsEnabled, setShortcutsEnabled] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      return window.localStorage.getItem(shortcutStorageKey) !== "0";
    } catch {
      return true;
    }
  });
  const [todayLabel, setTodayLabel] = useState("");
  const [setupExpanded, setSetupExpanded] = useState(false);
  const needsStatutorySetup = Boolean(statutory && !statutory.isComplete && !setupCompleted);

  useEffect(() => {
    setTodayLabel(
      new Intl.DateTimeFormat("ko-KR", {
        year: "numeric",
        month: "long",
        day: "numeric",
        weekday: "long",
      }).format(new Date()),
    );
  }, []);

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
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [router, doors, shortcutsEnabled]);

  const neutralBadgeClass =
    "bg-[#767680]/10 text-[#3A3A3C] border-slate-900/[0.08] hover:bg-[#767680]/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)]";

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
        return <Newspaper className="w-6 h-6 text-[#E11D48]" strokeWidth={2.2} aria-hidden="true" />;
      case "dealcards":
        return <FileSpreadsheet className="w-6 h-6 text-[#EA580C]" strokeWidth={2.2} aria-hidden="true" />;
      case "im":
        return <Presentation className="w-6 h-6 text-[#059669]" strokeWidth={2.2} aria-hidden="true" />;
      case "inbox":
        return <MessageSquareMore className="w-6 h-6 text-[#1D4ED8]" strokeWidth={2.2} aria-hidden="true" />;
      default:
        return <Building2 className="w-6 h-6 text-[#1D1D1F]" strokeWidth={2.2} aria-hidden="true" />;
    }
  };

  const isPublishedResume = resumeItem?.statusText === "발행됨";
  const resumeCtaLabel = resumeItem
    ? resumeItem.href.includes("/broker/w/im")
      ? isPublishedResume
        ? "공개한 제안서 이어서 고치기"
        : "제안서(IM) 이어서 쓰기"
      : resumeItem.href.includes("/broker/w/dealcards")
        ? isPublishedResume
          ? resumeItem.hasConfirmedDelivery
            ? "보낸 딜카드 이어서 고치기"
            : "공개한 딜카드 이어서 고치기"
          : "딜카드 이어서 쓰기"
        : resumeItem.href.includes("/broker/w/newsletter")
          ? isPublishedResume
            ? "공개한 뉴스 보기"
            : "부동산뉴스 이어서 쓰기"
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
    health && (!health.dealsOk || health.imOk === false || !health.magazineOk || !health.inboxOk),
  );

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

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-5 sm:space-y-6">
      {/* ── 1. Institutional CRE Studio Header ── */}
      <header className="flex flex-wrap items-end justify-between gap-3 sm:gap-4 pb-3 border-b border-slate-900/[0.07]">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#515154]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#1D1D1F] text-white text-sm font-bold tracking-tight">
              <Building2 className="w-3.5 h-3.5 text-[#60A5FA]" aria-hidden="true" />
              <span>CREDEAL STUDIO</span>
            </span>
            {todayLabel && <span>{todayLabel}</span>}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1D1D1F] tracking-tight pt-1">
            {greetingTitle}
          </h1>
          <p className="text-base text-[#3A3A3C]">
            부동산뉴스·딜카드·제안서(IM)·고객 소통을 여기서 바로 시작하세요.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 sm:gap-2 w-full sm:w-auto min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto no-scrollbar">
            <FontScaleToggle variant="stepper" />
            <WorkspaceHelpButton workspace="home" />
            <button
              type="button"
              data-testid="home-shortcuts-toggle-btn"
              onClick={handleToggleShortcuts}
              aria-pressed={shortcutsEnabled}
              className="inline-flex items-center min-h-[44px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50/80 hover:bg-slate-100 text-sm font-medium text-[#475569] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {shortcutsEnabled ? "단축키 1~4" : "단축키 꺼짐"}
            </button>
          </div>
          <Link
            href={needsStatutorySetup ? "/broker/profile?focus=statutory" : "/broker/profile"}
            data-testid="home-profile-settings-btn"
            className="inline-flex justify-center items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 min-h-[44px] sm:min-h-[48px] rounded-xl ios-glass-pill bg-white hover:bg-[#F8FAFC] border border-slate-900/[0.09] text-[#1D1D1F] font-semibold text-sm sm:text-base shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_2px_8px_rgba(15,23,42,0.05)] transition-all active:scale-[0.98] whitespace-nowrap text-center"
          >
            <UserCog className="w-4 h-4 text-[#007AFF] shrink-0" aria-hidden="true" />
            <span>
              내 프로필<span className="hidden sm:inline"> · 사무소 설정</span>
            </span>
            {needsStatutorySetup && statutory && (
              <span
                data-testid="home-profile-missing-badge"
                className="inline-flex items-center rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-sm font-extrabold text-amber-900"
              >
                미입력 ({statutory.filledCount}/{statutory.totalCount})
              </span>
            )}
          </Link>
        </div>
      </header>

      {/* ── 1.5 Aggregation Failure Honest Banner (UX-10 / HOME-07) ── */}
      {hasHealthError && (
        <div
          role="alert"
          data-testid="home-health-error-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm sm:text-base font-bold text-rose-950"
        >
          <span>
            {health && !health.inboxOk
              ? "요청 수를 확인하지 못했습니다. 다른 업무 공간과 저장된 문서는 바로 이용하실 수 있습니다."
              : "문서 집계를 확인하지 못한 항목이 있습니다. 아래 업무 공간은 바로 이용하실 수 있습니다."}
          </span>
          <button
            type="button"
            data-testid="home-health-retry-btn"
            onClick={() => router.refresh()}
            className="min-h-[44px] rounded-xl border border-rose-400 bg-white px-3.5 py-2 text-sm font-extrabold text-rose-900 hover:bg-rose-100 cursor-pointer"
          >
            다시 불러오기
          </button>
        </div>
      )}

      {/* ── 2. First Action Priority: Single Hero (1순위) + Quiet Secondary Actions Bar ── */}
      {(() => {
        const pendingRequestsNode = showPendingRequestsBanner ? (
          <Link
            href="/broker/w/inbox?filter=todo"
            data-testid="home-pending-requests-banner"
            className={`flex flex-wrap items-center justify-between gap-2 rounded-3xl border-2 border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-950 transition-colors ${
              primaryHeroKind === "pending_gate"
                ? "min-h-[60px] px-5 py-4 text-base font-extrabold shadow-sm"
                : "min-h-[48px] px-4 py-3 text-sm sm:text-base font-bold shadow-2xs"
            }`}
          >
            <span className="min-w-0 break-keep">
              🔔 상세자료 요청 {doors.inbox.badge.count}건 · 승인 대기
              {pendingRequestPreview?.clientName || pendingRequestPreview?.buildingTitle
                ? ` (${[
                    pendingRequestPreview.clientName,
                    pendingRequestPreview.buildingTitle,
                    pendingRequestPreview.timeAgo,
                  ]
                    .filter(Boolean)
                    .join(" · ")})`
                : ""}
            </span>
            <span className="shrink-0 font-extrabold text-[#B45309]">
              요청 확인하기 ›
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
                  ? "rounded-3xl border-2 border-[#1D4ED8]/35 bg-blue-50/85 px-5 py-4 space-y-2.5 shadow-sm"
                  : "rounded-2xl border border-blue-200/80 bg-blue-50/50 px-4 py-2.5 space-y-1.5"
              }
            >
              <p className="text-sm font-extrabold text-[#1E3A8A]">
                📞 오늘 다시 연락 ({scheduledCallbacks.length}건)
              </p>
              <ul className="space-y-1.5">
                {scheduledCallbacks.map((cb) => (
                  <li key={cb.id}>
                    <Link
                      href={`/broker/w/inbox?thread=${encodeURIComponent(cb.threadId)}`}
                      className="flex flex-wrap items-center justify-between gap-2 min-h-[44px] rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A] hover:bg-blue-50"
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
            className={
              primaryHeroKind === "resume"
                ? "relative ios-glass-card bg-white/95 backdrop-blur-2xl border-2 border-[#007AFF]/25 rounded-3xl p-4 sm:p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_12px_30px_-8px_rgba(15,23,42,0.10)] transition-all space-y-3"
                : "relative rounded-2xl border border-slate-200/90 bg-white/80 px-4 py-3 transition-all space-y-2.5"
            }
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="flex items-center justify-center min-w-[44px] min-h-[44px] w-[44px] h-[44px] rounded-2xl bg-[#1D1D1F] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_2px_8px_rgba(15,23,42,0.18)] shrink-0">
                  <Sparkles className="w-5 h-5 text-[#FFAA00]" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-bold text-[#0055D4]">
                      {isPublishedResume
                        ? resumeItem.href.includes("/broker/w/dealcards") && !resumeItem.hasConfirmedDelivery
                          ? "공개한 딜카드"
                          : "고객 공개 중"
                        : "이어서 하기"}
                    </span>
                    <span aria-hidden="true" className="text-sm text-[#64748B]">
                      ·
                    </span>
                    <span className="text-sm text-[#515154] font-medium">
                      {resumeItem.timeAgo}
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-[#1D1D1F] break-keep mt-0.5">
                    {resumeItem.title}
                  </h2>
                  {isPublishedResume && resumeItem.href.includes("/broker/w/im") && (
                    <p className="text-sm font-medium text-[#475569] mt-0.5 break-keep">
                      고친 내용은 [다시 올리기]를 눌러야 고객 화면에 바뀌어요
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto min-w-0">
                <Link
                  href={resumeItem.href}
                  data-testid="home-resume-primary-link"
                  className={
                    primaryHeroKind === "resume"
                      ? "inline-flex w-full sm:w-auto items-center justify-center gap-1.5 px-4 py-2.5 min-h-[48px] rounded-2xl bg-[#1D4ED8] bg-gradient-to-b from-[#1A88FF] to-[#007AFF] hover:from-[#007AFF] hover:to-[#0062CC] text-white font-semibold text-base shadow-xs transition-all text-center break-keep"
                      : "inline-flex w-full sm:w-auto items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white hover:bg-slate-50 text-[#1D4ED8] font-bold text-sm transition-all text-center break-keep"
                  }
                >
                  <span className="break-keep">{resumeCtaLabel}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </Link>
                {recentActivities.length > 1 && (
                  <button
                    type="button"
                    data-testid="home-recent-activities-toggle"
                    onClick={() => setShowRecentList((prev) => !prev)}
                    aria-expanded={showRecentList}
                    className="w-full sm:w-auto min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-bold text-[#1D1D1F] cursor-pointer whitespace-nowrap"
                  >
                    {showRecentList ? "최근 작업 접기" : `최근 작업 보기 (${recentActivities.length})`}
                  </button>
                )}
              </div>
            </div>

            {showRecentList && recentActivities.length > 1 && (
              <ul
                data-testid="home-recent-activities-list"
                className="border-t border-slate-200 pt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2"
              >
                {recentActivities.map((act) => (
                  <li key={`${act.kind || "item"}-${act.id}`}>
                    <Link
                      href={act.href}
                      className="flex items-center justify-between gap-2 min-h-[44px] rounded-xl border border-slate-200 bg-slate-50/80 hover:bg-white px-3 py-2 text-sm text-[#1D1D1F]"
                    >
                      <span className="truncate font-bold">{act.title}</span>
                      <span className="shrink-0 text-sm text-[#475569]">
                        {act.statusText === "발행됨"
                          ? act.kind === "dealcard" && !act.hasConfirmedDelivery
                            ? "공개됨"
                            : "공개 중"
                          : act.statusText || "작업 중"} · {act.timeAgo}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null;

        const quickMemoNode = (
          <div
            className={
              primaryHeroKind === "quick_memo"
                ? "flex flex-wrap items-center justify-between gap-3 rounded-3xl border-2 border-[#EA580C]/30 bg-white px-5 py-4 shadow-sm"
                : "flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200/80 bg-white/75 px-4 py-2.5"
            }
          >
            <div className="min-w-0">
              <p
                className={
                  primaryHeroKind === "quick_memo"
                    ? "text-base sm:text-lg font-extrabold text-[#1D1D1F]"
                    : "text-sm font-semibold text-[#475569]"
                }
              >
                매도인 전화를 받으셨나요? 고객에게 공개되지 않는 비공개 메모부터 남길 수 있어요.
              </p>
            </div>
            <Link
              href="/broker/w/dealcards?new=1"
              data-testid="home-quick-new-memo-btn"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#EA580C]/40 bg-[#FFF7ED] hover:bg-[#FFEDD5] px-4 py-2 text-sm font-extrabold text-[#9A3412] whitespace-nowrap shrink-0"
            >
              <span>새 매물 메모 남기기</span>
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

        const secondaryNodes = [
          primaryHeroKind !== "pending_gate" ? pendingRequestsNode : null,
          primaryHeroKind !== "callback_today" ? callbacksNode : null,
          primaryHeroKind !== "resume" ? resumeNode : null,
          primaryHeroKind !== "quick_memo" ? quickMemoNode : null,
        ].filter((n): n is React.ReactElement => n !== null);

        return (
          <div className="space-y-2.5">
            <div data-testid="home-primary-hero" data-hero-kind={primaryHeroKind}>
              {primaryHeroNode}
            </div>
            {secondaryNodes.length > 0 && (
              <div data-testid="home-secondary-actions-bar" className="space-y-2">
                {secondaryNodes.map((node, i) => (
                  <React.Fragment key={i}>{node}</React.Fragment>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* ── 2.5. 첫 시작 60초 법정 5항목 설정 (기본 접힘 요약 · 필요 시 펼침) ── */}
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
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50/80 px-4 py-2.5 text-sm font-bold text-amber-950"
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
              className="min-h-[44px] rounded-xl border border-amber-400 bg-white px-3 py-1.5 text-sm font-extrabold text-amber-950 hover:bg-amber-100 cursor-pointer"
            >
              사무소 정보 입력
            </button>
            {!setupDismissed && (
              <button
                type="button"
                data-testid="quick-setup-dismiss-btn"
                onClick={() => handleToggleSetupDismiss(true)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white/90 px-3 py-1.5 text-sm font-semibold text-[#475569] hover:bg-slate-50 cursor-pointer"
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
          className="rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-base font-bold text-emerald-900"
        >
          ✓ 중개사무소 법정 5항목 설정 완료 — 이제 아래 4대 핵심 업무를 바로 이용하실 수 있습니다.
        </div>
      )}

      {/* ── 3. WP-P2-04: 4-Door Task Hub Grid (Spatial Liquid Glass Cards) ── */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 pt-1">
        {doorList.map((door) => (
          <div
            key={door.config.id}
            data-testid={`home-door-card-${door.config.id}`}
            onClick={(e) => {
              const target = e.target as HTMLElement | null;
              if (target?.closest("a, button")) return;
              router.push(door.config.href);
            }}
            className="relative group cursor-pointer rounded-3xl ios-glass-card bg-white/88 backdrop-blur-2xl backdrop-saturate-[180%] border border-slate-900/[0.085] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_10px_28px_-8px_rgba(15,23,42,0.06)] hover:bg-white hover:border-[#007AFF]/30 hover:-translate-y-0.5 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.98),0_18px_38px_-8px_rgba(0,122,255,0.10)] transition-all duration-200 overflow-hidden flex flex-col justify-between p-4 sm:p-6 min-h-[196px]"
          >
            {/* Subtle Ambient Top Radial Glow */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-x-0 top-0 h-20 sm:h-24 bg-gradient-to-b ${door.glowClass}`}
            />

            {/* Top Bar with Number Badge, Vector Module Icon & Clickable Live Status Badge */}
            <div className="relative z-20 flex items-center justify-between gap-3 mb-3 sm:mb-5 pointer-events-none">
              <div className="flex items-center gap-2.5">
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-base ${door.accentBg}`}
                >
                  {door.config.shortcutNumber}
                </span>
                <span className="w-10 h-10 rounded-xl bg-slate-900/[0.04] border border-slate-900/[0.06] flex items-center justify-center">
                  {renderDoorIcon(door.config.id)}
                </span>
              </div>

              {/* Clickable Live Status Badge (Sibling element, NOT nested button) */}
              <Link
                href={door.config.badge.href}
                data-testid={door.badgeTestId}
                className={`pointer-events-auto relative z-20 inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[44px] rounded-full border text-sm transition-colors ${
                  door.config.id === "inbox" && !showPendingRequestsBanner
                    ? `font-semibold ${door.badgeClass}`
                    : "font-medium bg-transparent border-transparent text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                }`}
                title={
                  door.config.badge.isError && door.config.id === "inbox"
                    ? "요청 수를 확인하지 못했습니다"
                    : `${door.config.title} 목록 바로가기`
                }
                aria-label={
                  door.config.badge.isError && door.config.id === "inbox"
                    ? "확인 불가 · 요청 수를 확인하지 못했습니다"
                    : undefined
                }
              >
                <span>{door.config.badge.label}</span>
                {door.config.id === "inbox" && !showPendingRequestsBanner ? (
                  <span className="text-sm opacity-70">›</span>
                ) : null}
              </Link>
            </div>

            {/* Door Main Action Link (stretched across full card surface) */}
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
                className="block min-h-[44px] group-hover:text-[#007AFF] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] rounded-xl after:absolute after:inset-0 after:z-10 after:rounded-3xl after:content-['']"
              >
                <h3 className="text-xl sm:text-2xl font-extrabold text-[#1D1D1F] group-hover:text-[#007AFF] transition-colors flex items-center justify-between tracking-tight">
                  <span>{door.config.title}</span>
                  <ArrowRight
                    className="w-5 h-5 text-[#515154] group-hover:text-[#007AFF] group-hover:translate-x-1 transition-all shrink-0"
                    aria-hidden="true"
                  />
                </h3>
                <p className="text-base text-[#3A3A3C] font-medium mt-1.5 leading-snug">
                  {door.config.subtitle}
                </p>
              </Link>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
