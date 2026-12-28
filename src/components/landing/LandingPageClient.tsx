"use client";

import { motion, AnimatePresence } from "motion/react";
import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { COMPANY_LEGAL_CONFIG } from "@/config/company-legal";
import { useHaptic } from "@/hooks/useHaptic";
import {
  consumeLogoutPurgeSignal,
  purgeWorkspaceClientStorage,
} from "@/lib/workspace/storage-namespace";
import {
  ChevronRight,
  Building2,
  FileSpreadsheet,
  Newspaper,
  Inbox,
  Zap,
} from "lucide-react";

/* ──────────────────────────────────────────────────
   4-Door Commercial Broker Workspace
   ────────────────────────────────────────────────── */
const WORKSPACE_DOORS = [
  {
    id: "newsletter",
    icon: Newspaper,
    emoji: "📰",
    title: "일간·주간·월간 부동산뉴스",
    tabLabel: "부동산뉴스",
    subtitle: "중개사무소 실명으로 정기 시장 브리핑 전달",
    description:
      "권역 실거래 동향과 추천 매물을 엮어\n모바일 웹 소식지로 전달합니다.",
    gradient: "from-emerald-500 via-teal-500 to-cyan-500",
    glowColor: "rgba(16,185,129,0.16)",
    accentText: "text-emerald-800",
    tag: "부동산뉴스",
  },
  {
    id: "dealcards",
    icon: Zap,
    emoji: "⚡",
    title: "매물 딜카드",
    tabLabel: "딜카드",
    subtitle: "현장 메모 한 줄 → 주소 보호 딜카드 완성",
    description:
      "주소와 현장 메모만 입력하면 핵심 요약과\n매수 포인트를 정리한 공유 링크를 만듭니다.",
    gradient: "from-amber-400 via-orange-400 to-rose-400",
    glowColor: "rgba(245,158,11,0.16)",
    accentText: "text-amber-800",
    tag: "딜카드",
  },
  {
    id: "im",
    icon: FileSpreadsheet,
    emoji: "📄",
    title: "제안서(IM) · 발표자료",
    tabLabel: "제안서(IM)",
    subtitle: "웹 제안서와 발표자료 원클릭 제작",
    description:
      "매물 성격에 맞춘 모바일 웹 제안서와\n대면 브리핑용 발표자료를 빠르게 완성합니다.",
    gradient: "from-blue-500 via-indigo-500 to-violet-500",
    glowColor: "rgba(99,102,241,0.16)",
    accentText: "text-blue-800",
    tag: "제안서(IM)",
  },
  {
    id: "inbox",
    icon: Inbox,
    emoji: "📬",
    title: "고객 소통",
    tabLabel: "고객 소통",
    subtitle: "자료 요청 승인 · 열람 반응 · 구독 고객 관리",
    description:
      "딜카드·제안서 문의와 열람 승인 요청,\n부동산뉴스 구독 고객을 한 화면에서 응대합니다.",
    gradient: "from-violet-500 via-purple-500 to-fuchsia-500",
    glowColor: "rgba(139,92,246,0.16)",
    accentText: "text-violet-800",
    tag: "고객 소통",
  },
] as const;

const AUTO_PLAY_MS = 5000;

export function LandingPageClient() {
  const haptic = useHaptic();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [isPaused, setIsPaused] = useState<boolean>(() => {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }
    return false;
  });
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const progressRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopTimers = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (progressRef.current) clearInterval(progressRef.current);
    timerRef.current = null;
    progressRef.current = null;
  }, []);

  const startTimers = useCallback(() => {
    stopTimers();
    if (isPaused) return;
    const step = 100 / (AUTO_PLAY_MS / 50);
    progressRef.current = setInterval(() => {
      setProgress((p) => Math.min(p + step, 100));
    }, 50);

    timerRef.current = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % WORKSPACE_DOORS.length);
      setProgress(0);
    }, AUTO_PLAY_MS);
  }, [isPaused, stopTimers]);

  useEffect(() => {
    consumeLogoutPurgeSignal();
    purgeWorkspaceClientStorage();
  }, []);

  useEffect(() => {
    startTimers();
    return () => {
      stopTimers();
    };
  }, [startTimers, stopTimers]);

  const goToSlide = (idx: number, pauseAuto = true) => {
    haptic.light();
    setCurrentIndex(idx);
    setProgress(0);
    if (pauseAuto) {
      setIsPaused(true);
    }
  };

  const feat = WORKSPACE_DOORS[currentIndex];

  return (
    <main className="min-h-screen bg-[#F5F4F0] text-slate-900 flex flex-col items-center justify-center p-5 relative overflow-hidden">
      {/* ── Ambient subtle paper tints ── */}
      <div
        className="absolute w-[500px] h-[500px] rounded-full blur-[160px] pointer-events-none transition-all duration-[1200ms]"
        style={{
          background: feat.glowColor,
          top: "10%",
          left: "-10%",
        }}
      />
      <div
        className="absolute w-[400px] h-[400px] rounded-full blur-[140px] pointer-events-none transition-all duration-[1200ms]"
        style={{
          background: feat.glowColor,
          bottom: "5%",
          right: "-8%",
          opacity: 0.7,
        }}
      />
      {/* Grid overlay */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.35]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(15,23,42,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(15,23,42,0.04) 1px, transparent 1px)",
          backgroundSize: "60px 60px",
        }}
      />

      <div className="w-full max-w-2xl z-10 flex flex-col items-center py-6">
        {/* ── Brand Header + Topbar Quick Login (375×660 First-Screen Reachable) ── */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="w-full mb-3 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 bg-blue-50 rounded-2xl border border-blue-200 flex items-center justify-center shadow-sm shrink-0">
              <Building2 className="w-5 h-5 text-blue-700" />
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-950 truncate">
              {COMPANY_LEGAL_CONFIG.serviceName}
            </h1>
          </div>
          <Link
            href="/login"
            data-testid="landing-top-login-link"
            onClick={() => haptic.light()}
            className="inline-flex min-h-[44px] items-center justify-center gap-1 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold shadow-xs transition-colors whitespace-nowrap shrink-0"
          >
            <span>중개사 로그인</span>
            <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </Link>
        </motion.div>

        {/* ── 4-Door Summary Tagline ── */}
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.2, duration: 0.5 }}
          className="text-sm text-slate-700 text-center font-medium mb-6 leading-relaxed break-keep"
        >
          부동산뉴스 · 딜카드 · 제안서(IM) · 고객 소통
        </motion.p>

        {/* ── 4-Door Feature Carousel ── */}
        <div
          className="w-full relative mb-3"
          style={{ minHeight: 260 }}
          onMouseEnter={() => stopTimers()}
          onMouseLeave={() => startTimers()}
          onFocus={() => setIsPaused(true)}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={currentIndex}
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: -12 }}
              transition={{ duration: 0.4, ease: "easeOut" }}
              className={`w-full rounded-3xl bg-gradient-to-br ${feat.gradient} p-[1.5px] shadow-lg`}
            >
              <div className="rounded-[22px] bg-white p-6 flex flex-col items-center text-center min-h-[248px] justify-center relative overflow-hidden">
                {/* Tag badge */}
                <span
                  className={`absolute top-4 right-4 text-sm font-bold tracking-wide px-2.5 py-1 rounded-full border border-slate-200 bg-slate-50 ${feat.accentText}`}
                >
                  {feat.tag}
                </span>

                {/* Number indicator */}
                <span className="absolute top-4 left-4 text-sm font-mono text-slate-500 font-semibold">
                  {String(currentIndex + 1).padStart(2, "0")}/{String(WORKSPACE_DOORS.length).padStart(2, "0")}
                </span>

                {/* Icon */}
                <motion.div
                  initial={{ scale: 0, rotate: -20 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{
                    type: "spring",
                    stiffness: 300,
                    damping: 20,
                    delay: 0.1,
                  }}
                  className="mb-4 w-16 h-16 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center shadow-sm"
                >
                  <span className="text-3xl" aria-hidden="true">
                    {feat.emoji}
                  </span>
                </motion.div>

                {/* Title */}
                <motion.h2
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.15 }}
                  className="text-xl font-extrabold text-slate-950 mb-1"
                >
                  {feat.title}
                </motion.h2>

                {/* Subtitle */}
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.2 }}
                  className={`text-sm font-semibold ${feat.accentText} mb-3`}
                >
                  {feat.subtitle}
                </motion.p>

                {/* Description */}
                <motion.p
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.25 }}
                  className="text-sm text-slate-700 leading-relaxed whitespace-pre-line max-w-[300px]"
                >
                  {feat.description}
                </motion.p>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* ── Dot indicators + Autoplay Toggle ── */}
        <div className="flex items-center justify-center gap-2 mb-4">
          <div className="flex items-center gap-1.5">
            {WORKSPACE_DOORS.map((f, idx) => (
              <button
                key={f.id}
                type="button"
                onClick={() => goToSlide(idx, true)}
                className="relative p-1 min-h-[44px] flex items-center justify-center"
                aria-label={`${f.title} 슬라이드 보기`}
              >
                <div
                  className={`rounded-full transition-all duration-300 ${
                    currentIndex === idx
                      ? "w-7 h-2 bg-slate-900"
                      : "w-2 h-2 bg-slate-300 hover:bg-slate-400"
                  }`}
                />
                {currentIndex === idx && (
                  <div
                    className="absolute inset-x-1 top-1/2 -translate-y-1/2 h-2 rounded-full bg-blue-600/35 origin-left"
                    style={{
                      transform: `scaleX(${progress / 100})`,
                      transition: "transform 50ms linear",
                    }}
                  />
                )}
              </button>
            ))}
          </div>
          <button
            type="button"
            data-testid="landing-autoplay-toggle"
            aria-pressed={isPaused}
            onClick={() => setIsPaused((prev) => !prev)}
            className="min-h-[44px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-bold text-slate-800 cursor-pointer"
          >
            {isPaused ? "소개 자동 넘김 재생" : "자동 넘김 멈춤"}
          </button>
        </div>

        <p className="text-sm font-bold text-slate-600 mb-2">
          기능 소개 미리보기 전환 (실제 업무 시작은 아래 로그인 후)
        </p>

        {/* ── 4-Door Quick Switcher Strip ── */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3, duration: 0.5 }}
          role="tablist"
          aria-label="4대 기능 소개 미리보기"
          className="w-full grid grid-cols-4 gap-2 mb-6"
        >
          {WORKSPACE_DOORS.map((f, idx) => {
            const FIcon = f.icon;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={currentIndex === idx}
                onClick={() => goToSlide(idx, true)}
                className={`min-h-[56px] flex flex-col items-center justify-center gap-1.5 px-2 py-2.5 rounded-xl transition-all duration-200 ${
                  currentIndex === idx
                    ? "bg-white border border-slate-400 shadow-sm"
                    : "bg-white/60 border border-slate-200 hover:bg-white"
                }`}
              >
                <FIcon
                  className={`w-4 h-4 transition-colors ${
                    currentIndex === idx ? "text-slate-950" : "text-slate-500"
                  }`}
                />
                <span
                  className={`text-sm font-bold tracking-tight transition-colors ${
                    currentIndex === idx ? "text-slate-950" : "text-slate-600"
                  }`}
                >
                  {f.tabLabel}
                </span>
              </button>
            );
          })}
        </motion.div>

        {/* ── CTAs ── */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.35 }}
          className="w-full flex flex-col gap-3"
        >
          <Link
            href="/login"
            onClick={() => haptic.medium()}
            className="group w-full min-h-[54px] flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white text-[16px] font-bold py-3.5 rounded-2xl shadow-md transition-all active:scale-[0.98]"
          >
            중개사 워크스페이스 로그인
            <ChevronRight className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
          </Link>

          <Link
            href="/signup"
            onClick={() => haptic.light()}
            className="w-full min-h-[50px] flex items-center justify-center gap-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-900 text-[16px] font-semibold py-3 rounded-2xl transition-colors"
          >
            무료 중개사 회원가입
          </Link>
        </motion.div>

        {/* ── Legal & Operator Footer ── */}
        <motion.footer
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5 }}
          className="mt-8 w-full border-t border-slate-300 pt-5 text-center space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-center gap-3 text-sm text-slate-700">
            <Link
              href="/terms"
              onClick={() => haptic.light()}
              className="min-h-[44px] inline-flex items-center hover:text-slate-950 underline underline-offset-4 transition-colors py-1"
            >
              서비스 이용약관
            </Link>
            <span className="text-slate-400" aria-hidden="true">
              ·
            </span>
            <Link
              href="/privacy"
              onClick={() => haptic.light()}
              className="min-h-[44px] inline-flex items-center font-bold text-slate-900 hover:text-slate-950 underline underline-offset-4 transition-colors py-1"
            >
              개인정보처리방침
            </Link>
            <span className="text-slate-400" aria-hidden="true">
              ·
            </span>
            <Link
              href="/guide"
              onClick={() => haptic.light()}
              className="min-h-[44px] inline-flex items-center hover:text-slate-950 underline underline-offset-4 transition-colors py-1"
            >
              서비스 안내
            </Link>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            {COMPANY_LEGAL_CONFIG.companyName} · {COMPANY_LEGAL_CONFIG.address}
            {COMPANY_LEGAL_CONFIG.businessRegNumber ? (
              <>
                {" · 사업자등록번호 "}
                <span className="whitespace-nowrap tabular-nums">
                  {COMPANY_LEGAL_CONFIG.businessRegNumber}
                </span>
              </>
            ) : (
              ""
            )}
            <br />
            고객지원: {COMPANY_LEGAL_CONFIG.supportEmail} · 개인정보문의:{" "}
            {COMPANY_LEGAL_CONFIG.privacyContactEmail}
          </p>
        </motion.footer>
      </div>
    </main>
  );
}
