"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  FileSpreadsheet,
  MessageSquareMore,
  Newspaper,
  Presentation,
} from "lucide-react";

import {
  MOBILE_BOTTOM_NAV_SERVICE_IDS,
  WORKSPACE_IDENTITY,
  type WorkspaceServiceId,
} from "@/lib/ux/workspace-identity";

export interface WorkspaceTabItem {
  id: "home" | "dealcards" | "im" | "magazine" | "inbox" | "trends" | "more";
  label: string;
  href: string;
  icon: string;
  badge?: number | string;
}

export const DEFAULT_WORKSPACE_TABS: WorkspaceTabItem[] =
  MOBILE_BOTTOM_NAV_SERVICE_IDS.map((id) => ({
    id,
    label: WORKSPACE_IDENTITY[id].shortMobileLabel,
    href: WORKSPACE_IDENTITY[id].href,
    icon: WORKSPACE_IDENTITY[id].icon,
  }));

function renderBottomTabIcon(tabId: WorkspaceTabItem["id"]) {
  switch (tabId) {
    case "magazine":
      return <Newspaper className="h-5 w-5" strokeWidth={2.1} aria-hidden="true" />;
    case "dealcards":
      return <FileSpreadsheet className="h-5 w-5" strokeWidth={2.1} aria-hidden="true" />;
    case "im":
      return <Presentation className="h-5 w-5" strokeWidth={2.1} aria-hidden="true" />;
    case "inbox":
    default:
      return <MessageSquareMore className="h-5 w-5" strokeWidth={2.1} aria-hidden="true" />;
  }
}

export interface WorkspaceBottomNavProps {
  /** Override or customize tabs */
  tabs?: WorkspaceTabItem[];
  /** Hide the bottom bar when viewing or editing detail content */
  hideOnDetail?: boolean;
  /** Active workspace identifier */
  activeTabId?: string;
  className?: string;
}

/**
 * Hyper-Essentialism 4-Tab Mobile Bottom Navigation (AD-08).
 * Pure noun short labels (`뉴스 · 딜카드 · 제안서 · 고객`, <=3 chars) with Lucide icons,
 * zero wrapping at 390x844 @ 21px, >=53px touch targets, hidden on detail/editor views.
 */
export function WorkspaceBottomNav({
  tabs = DEFAULT_WORKSPACE_TABS,
  hideOnDetail = false,
  activeTabId,
  className = "",
}: WorkspaceBottomNavProps) {
  const pathname = usePathname();

  if (hideOnDetail) {
    return null;
  }

  return (
    <nav
      data-testid="workspace-bottom-nav"
      aria-label="모바일 하단 내비게이션"
      className={`sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#FFFFFF]/95 backdrop-blur-sm shadow-[0_-4px_20px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom,0px)] ${className}`}
    >
      <div className="flex items-stretch justify-around min-h-16 h-auto max-w-lg mx-auto px-2 py-1 gap-1">
        {tabs.map((tab) => {
          const matchesPath =
            tab.href === "/broker"
              ? pathname === "/broker"
              : tab.id === "magazine"
                ? pathname.startsWith("/broker/magazine-editor") ||
                  pathname.startsWith("/broker/w/magazine") ||
                  pathname.startsWith("/broker/w/newsletter")
                : pathname.startsWith(tab.href);
          const isActive =
            activeTabId && activeTabId !== "common"
              ? activeTabId === tab.id ||
                (tab.id === "magazine" && pathname.startsWith("/broker/w/newsletter"))
              : matchesPath;

          const identitySpec =
            tab.id !== "home" && tab.id !== "more"
              ? WORKSPACE_IDENTITY[tab.id as WorkspaceServiceId]
              : null;
          const activeClass = identitySpec
            ? identitySpec.bottomTabActiveClass
            : "bg-slate-900/10 text-[#0F172A] font-semibold";
          const activeBarClass = identitySpec
            ? identitySpec.bottomTabBarClass
            : "bg-[#0F172A]";

          return (
            <Link
              key={tab.id}
              href={tab.href}
              prefetch={false}
              data-testid={`workspace-tab-${tab.id}`}
              data-active={isActive ? "true" : undefined}
              aria-current={isActive ? "page" : undefined}
              className={`relative flex-1 flex flex-col items-center justify-center min-h-[53px] min-w-0 overflow-hidden rounded-2xl transition-colors px-1 pt-1.5 pb-1 ${
                isActive
                  ? activeClass
                  : "text-[#475569] hover:text-[#0F172A] hover:bg-black/[0.04] font-semibold"
              }`}
            >
              {isActive && (
                <span className={`absolute top-0.5 left-4 right-4 h-0.5 rounded-full ${activeBarClass}`} />
              )}

              <div className="relative inline-flex items-center justify-center pt-0.5 px-2 leading-none">
                {renderBottomTabIcon(tab.id)}
                {tab.badge !== undefined && (
                  <span
                    aria-label={`처리할 일 ${tab.badge}건`}
                    className="absolute -top-1 -right-1.5 min-w-[20px] h-[20px] px-1 rounded-full bg-[#E11D48] text-white text-sm font-bold leading-none flex items-center justify-center"
                  >
                    {tab.badge}
                  </span>
                )}
              </div>

              <span className="text-[clamp(0.875rem,3.6vw,1.0625rem)] leading-tight tracking-tight text-center whitespace-nowrap mt-1 max-w-full">
                {tab.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export default WorkspaceBottomNav;
