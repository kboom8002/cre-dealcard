"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "motion/react";
import { Home, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { useHaptic } from "@/hooks/useHaptic";
import { useEffect, useRef, useState } from "react";
import { PublicMoreMenu } from "@/components/layout/PublicMoreMenu";
import { useHasBottomBar } from "@/components/ui/use-bottom-slot";
import { shouldShowPublicNav } from "@/components/ui/bottom-bar-logic";

const NAV_ITEMS = [
  {
    href: "/hub",
    label: "홈",
    icon: Home,
    ariaLabel: "크리딜 허브 홈",
  },
  /* DORMANT: public-pages — 탐색/펄스/아고라 탭 (복구 시 주석 해제)
  {
    href: "/explore",
    label: "탐색",
    icon: Search,
    ariaLabel: "매물·시세 통합 탐색",
  },
  {
    href: "/pulse",
    label: "펄스",
    icon: Radio,
    ariaLabel: "CRE 시장 펄스 시그널",
  },
  {
    href: "/agora",
    label: "아고라",
    icon: MessageCircle,
    ariaLabel: "CRE 아고라 커뮤니티",
  },
  */
] as const;

function isNavActive(pathname: string, href: string) {
  if (href === "/hub") return pathname === "/hub" || pathname === "/";
  return pathname.startsWith(href);
}

export function PublicBottomNav() {
  const pathname = usePathname();
  const haptic = useHaptic();
  const [visible, setVisible] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const lastScrollY = useRef(0);
  // 매거진 BottomBar 나 딜카드 수신자 화면(CTALadder)이 떠 있으면 하단 탐색을 숨겨 하단 바 중복을 막는다
  const hasBottomBar = useHasBottomBar();
  const isRecipientDealPage =
    pathname.startsWith("/dc/") ||
    pathname.startsWith("/d/") ||
    pathname.startsWith("/deal/") ||
    pathname.startsWith("/im-lite/") ||
    pathname.startsWith("/im/") ||
    pathname.startsWith("/s/") ||
    pathname.startsWith("/m/") ||
    pathname.startsWith("/magazine/");
  const isLegalOrAuthPage =
    pathname === "/terms" ||
    pathname.startsWith("/terms/") ||
    pathname === "/privacy" ||
    pathname.startsWith("/privacy/") ||
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname === "/reset-password" ||
    pathname === "/update-password";
  const showNav = shouldShowPublicNav({
    scrollVisible: visible,
    hasBottomBar: hasBottomBar || isRecipientDealPage || isLegalOrAuthPage,
  });

  // Hide on scroll down, reveal on scroll up
  useEffect(() => {
    const handleScroll = () => {
      const current = window.scrollY;
      if (current > lastScrollY.current + 4) {
        setVisible(false);
        setMoreOpen(false);
      } else if (current < lastScrollY.current - 4) {
        setVisible(true);
      }
      lastScrollY.current = current;
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <>
      <PublicMoreMenu open={moreOpen} onClose={() => setMoreOpen(false)} />

      <AnimatePresence>
        {showNav && (
          <motion.nav
            role="navigation"
            aria-label="주요 탐색"
            className={cn(
              "fixed bottom-0 left-0 right-0 z-40 md:hidden",
              "bg-white/95 backdrop-blur-xl border-t border-slate-200 shadow-lg",
              "pb-[env(safe-area-inset-bottom,0px)]"
            )}
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 36 }}
          >
            <div className="flex items-stretch justify-around px-1">
              {NAV_ITEMS.map((item) => {
                const active = isNavActive(pathname, item.href);
                const Icon = item.icon;

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-label={item.ariaLabel}
                    aria-current={active ? "page" : undefined}
                    onClick={() => haptic.light()}
                    className={cn(
                      "relative flex flex-col items-center justify-center gap-0.5",
                      "min-h-[56px] min-w-[52px] flex-1 px-1 py-2",
                      "rounded-none transition-colors duration-150",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset",
                      active ? "text-blue-700" : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    {/* Spring-animated active background pill */}
                    {active && (
                      <motion.div
                        layoutId="nav-active-pill"
                        className="absolute inset-x-1 inset-y-1.5 rounded-xl bg-blue-600/10"
                        transition={{
                          type: "spring",
                          stiffness: 420,
                          damping: 36,
                        }}
                      />
                    )}

                    <div className="relative">
                      <Icon
                        className={cn(
                          "transition-all duration-200",
                          active ? "w-5 h-5 stroke-[2.2]" : "w-5 h-5 stroke-[1.8]"
                        )}
                      />
                      {/* Active dot indicator */}
                      {active && (
                        <motion.div
                          layoutId="nav-dot"
                          className="absolute -top-1 -right-1 w-1.5 h-1.5 rounded-full bg-blue-700"
                          transition={{ type: "spring", stiffness: 420, damping: 36 }}
                        />
                      )}
                    </div>

                    <span
                      className={cn(
                        "text-sm font-medium leading-none transition-all duration-200",
                        active ? "font-semibold" : ""
                      )}
                    >
                      {item.label}
                    </span>
                  </Link>
                );
              })}

              {/* 더보기 button */}
              <button
                type="button"
                aria-label="더보기 메뉴"
                onClick={() => {
                  haptic.light();
                  setMoreOpen(true);
                }}
                className={cn(
                  "relative flex flex-col items-center justify-center gap-0.5",
                  "min-h-[56px] min-w-[52px] flex-1 px-1 py-2",
                  "rounded-none transition-colors duration-150",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset",
                  moreOpen ? "text-blue-700" : "text-slate-600 hover:text-slate-900"
                )}
              >
                {moreOpen && (
                  <motion.div
                    layoutId="nav-active-pill"
                    className="absolute inset-x-1 inset-y-1.5 rounded-xl bg-blue-600/10"
                    transition={{ type: "spring", stiffness: 420, damping: 36 }}
                  />
                )}
                <MoreHorizontal
                  className={cn(
                    "transition-all duration-200",
                    moreOpen ? "w-5 h-5 stroke-[2.2]" : "w-5 h-5 stroke-[1.8]"
                  )}
                />
                <span className="text-sm font-medium leading-none">더보기</span>
              </button>
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </>
  );
}

