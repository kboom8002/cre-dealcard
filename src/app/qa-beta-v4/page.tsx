'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BETA_V4_MISSION_ITEMS,
  QA_BETA_V4_STORAGE_KEY,
  QA_BETA_V4_WORKBENCH_ID,
  buildBetaV4FeedbackMarkdown,
  createInitialBetaV4State,
  summarizeBetaV4State,
  type BetaV4MissionItem,
  type BetaV4SessionState,
  type BetaV4TrackTab,
  type BetaV4VerdictStatus,
} from '@/lib/testguide/beta-v4-post-coevolution-data';
import { copyText } from '@/lib/ux/clipboard';
import { GoldenPathUnifiedCard } from '@/components/testguide/GoldenPathUnifiedCard';

const TRACK_TABS: readonly {
  key: BetaV4TrackTab;
  label: string;
  desc: string;
}[] = [
  {
    key: 'track12',
    label: '1. 상태전이 · PPTX 3자 대조 (Track 1+2)',
    desc: '4대 공간 쓰기·권한(갑/을/회수) + 실제 PPTX·PDF·카톡·이메일 일치',
  },
  {
    key: 'track3a',
    label: '2. 골든 합성 야생 키트 5선 (Track 3-A)',
    desc: '통합 0원 · 원단위 폭주 · 사옥 자가사용 · 신축부지 평당가 · 전층공실',
  },
  {
    key: 'track3b',
    label: '3. 내 실매물 실전 & 기밀 삭제 (Track 3-B)',
    desc: '현업 실제 매물 1~2건 투입 · 대장 정확도 · 원클릭 삭제 점검',
  },
] as const;

const VERDICT_BUTTONS: readonly {
  status: Exclude<BetaV4VerdictStatus, 'PENDING'>;
  label: string;
  activeClass: string;
}[] = [
  {
    status: 'PASS',
    label: '✓ 통과 (PASS)',
    activeClass: 'bg-[#047857] text-white border-[#047857]',
  },
  {
    status: 'NEEDS_POLISH',
    label: '△ 다듬기 필요',
    activeClass: 'bg-[#B45309] text-white border-[#B45309]',
  },
  {
    status: 'FAIL',
    label: '✕ 오류 (FAIL)',
    activeClass: 'bg-[#B91C1C] text-white border-[#B91C1C]',
  },
] as const;

export default function QaBetaV4Page() {
  const [activeTrack, setActiveTrack] = useState<BetaV4TrackTab>('track12');
  const [state, setState] = useState<BetaV4SessionState>(() => createInitialBetaV4State());
  const [qaKey, setQaKey] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeTimerId, setActiveTimerId] = useState<string | null>(null);
  const [timerStartedAt, setTimerStartedAt] = useState<number | null>(null);
  const [liveTimerSec, setLiveTimerSec] = useState<number>(0);
  const [submitBanner, setSubmitBanner] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const hydratedRef = useRef<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const keyParam = params.get('qaKey')?.trim() || '';
    if (keyParam) setQaKey(keyParam);

    const reviewerParam = params.get('reviewer')?.trim() || '';
    const cohortParam = params.get('cohort')?.trim() || '';

    try {
      const savedRaw = window.localStorage.getItem(QA_BETA_V4_STORAGE_KEY);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw) as Partial<BetaV4SessionState>;
        const base = createInitialBetaV4State(parsed.sessionId);
        setState({
          ...base,
          ...parsed,
          cohort: cohortParam || parsed.cohort || base.cohort,
          testerRole:
            reviewerParam === 'broker'
              ? 'broker'
              : reviewerParam === 'planner1'
                ? 'planner'
                : reviewerParam === 'planner2'
                  ? 'tester'
                  : parsed.testerRole || base.testerRole,
          records: { ...base.records, ...(parsed.records ?? {}) },
          scratchLinks: { ...base.scratchLinks, ...(parsed.scratchLinks ?? {}) },
          realMeta: { ...base.realMeta, ...(parsed.realMeta ?? {}) },
        });
      } else if (reviewerParam || cohortParam) {
        setState((prev) => ({
          ...prev,
          ...(cohortParam ? { cohort: cohortParam } : {}),
          ...(reviewerParam === 'broker'
            ? { testerRole: 'broker' }
            : reviewerParam === 'planner1'
              ? { testerRole: 'planner' }
              : reviewerParam === 'planner2'
                ? { testerRole: 'tester' }
                : {}),
        }));
      }
    } catch {
      // ignore corrupted local storage
    }
    hydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (!hydratedRef.current || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(QA_BETA_V4_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
  }, [state]);

  useEffect(() => {
    if (!activeTimerId || !timerStartedAt) return;
    const iv = window.setInterval(() => {
      setLiveTimerSec(Math.max(1, Math.round((Date.now() - timerStartedAt) / 1000)));
    }, 500);
    return () => window.clearInterval(iv);
  }, [activeTimerId, timerStartedAt]);

  const summary = useMemo(() => summarizeBetaV4State(state), [state]);
  const visibleItems = useMemo(
    () => BETA_V4_MISSION_ITEMS.filter((it) => it.track === activeTrack),
    [activeTrack],
  );

  const flashCopied = useCallback((id: string) => {
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
    }, 2200);
  }, []);

  const handleCopySnippet = useCallback(
    async (id: string, text: string) => {
      const ok = await copyText(text);
      if (ok) flashCopied(id);
    },
    [flashCopied],
  );

  const handleToggleTimer = useCallback(
    (itemId: string) => {
      if (activeTimerId === itemId && timerStartedAt) {
        const elapsed = Math.max(1, Math.round((Date.now() - timerStartedAt) / 1000));
        setState((prev) => ({
          ...prev,
          records: {
            ...prev.records,
            [itemId]: {
              ...(prev.records[itemId] ?? { status: 'PENDING' }),
              elapsedSeconds: elapsed,
            },
          },
        }));
        setActiveTimerId(null);
        setTimerStartedAt(null);
        setLiveTimerSec(0);
      } else {
        setActiveTimerId(itemId);
        setTimerStartedAt(Date.now());
        setLiveTimerSec(0);
      }
    },
    [activeTimerId, timerStartedAt],
  );

  const updateItemRecord = useCallback(
    (
      itemId: string,
      patch: Partial<{
        status: BetaV4VerdictStatus;
        elapsedSeconds?: number;
        hesitationNote?: string;
        note?: string;
      }>,
    ) => {
      setState((prev) => ({
        ...prev,
        records: {
          ...prev.records,
          [itemId]: {
            ...(prev.records[itemId] ?? { status: 'PENDING' }),
            ...patch,
          },
        },
      }));
    },
    [],
  );

  const handleSubmitServer = useCallback(
    async (mode: 'sync' | 'submit') => {
      setIsSubmitting(true);
      setSubmitBanner(null);
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (qaKey) {
          headers['x-qa-access-key'] = qaKey;
        }
        const totalElapsed = Object.values(state.records).reduce(
          (acc, r) => acc + (typeof r.elapsedSeconds === 'number' ? r.elapsedSeconds : 0),
          0,
        );
        const res = await fetch('/api/public/qa-workbench', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            mode,
            workbenchId: QA_BETA_V4_WORKBENCH_ID,
            sessionId: state.sessionId,
            testerName: state.testerName,
            testerOrg: `${state.testerRole} · ${state.deviceEnv}`.trim(),
            elapsedSeconds: totalElapsed,
            overallComment: buildBetaV4FeedbackMarkdown(state),
            scratchLinks: state.scratchLinks,
            records: state.records,
          }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.ok) {
          setSubmitBanner({
            tone: 'ok',
            text:
              mode === 'submit'
                ? '✓ 검수 결과서가 서버에 최종 제출되었습니다. 아래 [피드백 마크다운 복사]로 카톡/채팅에 바로 붙여넣으실 수도 있습니다.'
                : '✓ 현재 진행 상태가 서버에 임시 동기화되었습니다.',
          });
        } else {
          setSubmitBanner({
            tone: 'err',
            text:
              data?.error ||
              '서버 제출에 실패했습니다. 아래 [피드백 마크다운 복사] 또는 [결과서 다운로드]로 안전하게 전달해 주세요.',
          });
        }
      } catch {
        setSubmitBanner({
          tone: 'err',
          text: '네트워크 연결을 확인하거나 아래 [피드백 마크다운 복사]로 결과를 복사해 전달해 주세요.',
        });
      } finally {
        setIsSubmitting(false);
      }
    },
    [qaKey, state],
  );

  const handleDownloadMarkdown = useCallback(() => {
    const md = buildBetaV4FeedbackMarkdown(state);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CRE_베타실전검수_v4_${state.testerRole}_${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [state]);

  return (
    <div
      data-testid="qa-beta-v4-workbench"
      className="min-h-screen bg-[#F5F5F7] text-[#0F172A] pb-28"
    >
      {/* Top Sticky Summary Header */}
      <header className="sticky top-0 z-30 border-b border-[#CBD5E1] bg-white/95 backdrop-blur-md px-4 py-3 shadow-2xs">
        <div className="mx-auto max-w-5xl flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-md bg-[#0F172A] px-2.5 py-0.5 text-sm font-extrabold text-white">
                BETA v4 · 실전 검증
              </span>
              <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#0F172A]">
                공진화 졸업 후 실전 E2E · 합성 야생 · 실매물 검수 워크벤치
              </h1>
            </div>
            <p className="text-sm font-medium text-[#475569]">
              화면 왼쪽에 이 창을 띄워 두고, 오른쪽 작업창에서 원클릭 복사 칩과 미션을 순서대로 수행해 주세요. (자동 저장됨)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
            <span className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 tabular-nums">
              진행 {summary.completed} / {summary.total}
            </span>
            <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[#047857] tabular-nums">
              통과 {summary.pass}
            </span>
            <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[#B45309] tabular-nums">
              다듬기 {summary.polish}
            </span>
            <span className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[#B91C1C] tabular-nums">
              오류 {summary.fail}
            </span>
            <a
              href={
                qaKey
                  ? `/api/public/testguide-assets/kits/basic-im-uat?qaKey=${encodeURIComponent(qaKey)}`
                  : '/api/public/testguide-assets/kits/basic-im-uat'
              }
              target="_blank"
              rel="noopener noreferrer"
              data-testid="beta-v4-open-basic-im-uat-kit"
              className="min-h-[44px] inline-flex items-center rounded-lg bg-[#18335F] px-3 py-1.5 text-sm font-extrabold text-[#F6D27A] hover:bg-[#234B8E]"
            >
              📗 Basic IM 2인 UAT HTML 가이드 ↗
            </a>
            <a
              href={
                qaKey
                  ? `/api/public/testguide-assets/kits/ux-r4-uat?qaKey=${encodeURIComponent(qaKey)}`
                  : '/api/public/testguide-assets/kits/ux-r4-uat'
              }
              target="_blank"
              rel="noopener noreferrer"
              data-testid="beta-v4-open-ux-r4-uat-kit"
              className="min-h-[44px] inline-flex items-center rounded-lg bg-[#18335F] px-3 py-1.5 text-sm font-extrabold text-[#93C5FD] hover:bg-[#234B8E]"
            >
              🧭 UI/UX R4 2인 UAT 가이드 ↗
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-5 space-y-5">
        <GoldenPathUnifiedCard />
        {/* Tester Profile & Quick Workspace Launcher */}
        <section className="rounded-2xl border border-[#CBD5E1] bg-white p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label htmlFor="betav4-tester-name" className="block text-sm font-bold text-[#334155]">
                검수자 성함
              </label>
              <input
                id="betav4-tester-name"
                type="text"
                value={state.testerName}
                onChange={(e) => setState((prev) => ({ ...prev, testerName: e.target.value }))}
                placeholder="예: 서교석 대표 / 이상은 / 이상덕"
                className="w-full min-h-[44px] rounded-lg border border-[#94A3B8] bg-white px-3 py-2 text-[15px] font-semibold text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="betav4-tester-role" className="block text-sm font-bold text-[#334155]">
                검수 역할
              </label>
              <select
                id="betav4-tester-role"
                value={state.testerRole}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    testerRole: e.target.value as BetaV4SessionState['testerRole'],
                  }))
                }
                className="w-full min-h-[44px] rounded-lg border border-[#94A3B8] bg-white px-3 py-2 text-[15px] font-bold text-[#0F172A] cursor-pointer focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="broker">현업 공인중개사 (실전 용어·발송 품격)</option>
                <option value="planner">기획·UX 리드 (동선·카피·권한 협업)</option>
                <option value="tester">데이터·QA 검수 (3자 수치·회수 차단)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="betav4-device-env" className="block text-sm font-bold text-[#334155]">
                테스트 기기 · 브라우저
              </label>
              <input
                id="betav4-device-env"
                type="text"
                value={state.deviceEnv}
                onChange={(e) => setState((prev) => ({ ...prev, deviceEnv: e.target.value }))}
                placeholder="예: PC Chrome + iPhone 카톡 인앱"
                className="w-full min-h-[44px] rounded-lg border border-[#94A3B8] bg-white px-3 py-2 text-[15px] font-semibold text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3">
            <span className="text-sm font-bold text-[#475569]">
              작업공간 바로 열기 (새 탭):
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {[
                { label: '🏠 홈', href: '/broker' },
                { label: '📄 딜카드', href: '/broker/w/dealcards' },
                { label: '📊 제안서(IM)', href: '/broker/w/im' },
                { label: '📰 부동산뉴스', href: '/broker/w/newsletter' },
                { label: '💬 고객 소통', href: '/broker/w/inbox' },
              ].map((nav) => (
                <Link
                  key={nav.href}
                  href={nav.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-white px-3 py-1.5 text-sm font-bold text-[#0F172A] transition"
                >
                  {nav.label} ↗
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* 3 Track Tabs */}
        <div
          role="tablist"
          aria-label="베타 실전 검수 트랙 선택"
          className="grid grid-cols-1 md:grid-cols-3 gap-2.5"
        >
          {TRACK_TABS.map((tab) => {
            const selected = activeTrack === tab.key;
            const tabItems = BETA_V4_MISSION_ITEMS.filter((it) => it.track === tab.key);
            const doneCount = tabItems.filter(
              (it) => (state.records[it.id]?.status ?? 'PENDING') !== 'PENDING',
            ).length;

            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                data-testid={`betav4-tab-${tab.key}`}
                aria-selected={selected}
                onClick={() => setActiveTrack(tab.key)}
                className={`min-h-[64px] rounded-xl border p-3.5 text-left transition cursor-pointer ${
                  selected
                    ? 'border-[#1D4ED8] bg-white ring-2 ring-[#1D4ED8]/20 shadow-xs'
                    : 'border-[#CBD5E1] bg-white/70 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[15px] font-extrabold text-[#0F172A]">{tab.label}</span>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-extrabold text-[#334155] tabular-nums">
                    {doneCount}/{tabItems.length}
                  </span>
                </div>
                <p className="mt-1 text-sm font-medium text-[#475569] break-keep">{tab.desc}</p>
              </button>
            );
          })}
        </div>

        {/* Mission Cards */}
        <div className="space-y-4">
          {visibleItems.map((item: BetaV4MissionItem) => {
            const rec = state.records[item.id] ?? { status: 'PENDING' as const };
            const isTimingThis = activeTimerId === item.id;

            return (
              <article
                key={item.id}
                data-testid={`betav4-card-${item.id}`}
                className="rounded-2xl border border-[#CBD5E1] bg-white p-4 sm:p-5 shadow-2xs space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-sm font-extrabold text-[#1D4ED8]">
                        {item.badge}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2.5 py-0.5 text-sm font-bold text-[#334155]">
                        {item.targetTimeLabel}
                      </span>
                    </div>
                    <h2 className="text-lg font-extrabold text-[#0F172A] break-keep">
                      {item.title}
                    </h2>
                    <p className="text-[15px] font-medium text-[#475569] break-keep">
                      {item.summary}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:shrink-0 min-w-0">
                    <button
                      type="button"
                      onClick={() => handleToggleTimer(item.id)}
                      className={`min-h-[44px] rounded-lg border px-3 py-1.5 text-sm font-bold transition cursor-pointer ${
                        isTimingThis
                          ? 'border-amber-500 bg-amber-50 text-amber-950'
                          : 'border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155]'
                      }`}
                    >
                      {isTimingThis
                        ? `⏹ 측정 완료 (${liveTimerSec}초)`
                        : rec.elapsedSeconds
                          ? `⏱ ${rec.elapsedSeconds}초 기록됨 (재측정)`
                          : '⏱ 시간 측정 시작'}
                    </button>

                    <Link
                      href={item.workspaceHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] px-3.5 py-1.5 text-sm font-extrabold text-white transition"
                    >
                      {item.workspaceButtonLabel}
                    </Link>
                  </div>
                </div>

                {/* 1-Click Copy Snippets */}
                {item.snippets && item.snippets.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {item.snippets.map((snip) => {
                      const isCopied = copiedId === snip.id;
                      return (
                        <div
                          key={snip.id}
                          className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-extrabold text-[#0F172A]">{snip.label}</p>
                              <p className="text-sm font-medium text-[#515154]">{snip.helper}</p>
                            </div>
                            <button
                              type="button"
                              data-testid={`betav4-copy-${snip.id}`}
                              onClick={() => void handleCopySnippet(snip.id, snip.content)}
                              className={`min-h-[44px] rounded-lg px-3.5 py-1.5 text-sm font-extrabold transition cursor-pointer ${
                                isCopied
                                  ? 'bg-[#047857] text-white'
                                  : 'bg-[#0F172A] hover:bg-[#1E293B] text-white'
                              }`}
                            >
                              {isCopied ? '✓ 복사됨!' : '📋 원클릭 복사'}
                            </button>
                          </div>
                          <pre className="max-h-28 overflow-auto rounded-lg border border-[#E2E8F0] bg-white p-2.5 text-sm font-mono text-[#334155] whitespace-pre-wrap break-all">
                            {snip.content}
                          </pre>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Steps */}
                <div className="space-y-1.5">
                  <p className="text-sm font-extrabold text-[#334155]">수행 순서</p>
                  <ol className="list-decimal pl-5 space-y-1.5 text-[15px] font-medium text-[#1E293B] break-keep">
                    {item.steps.map((st, idx) => (
                      <li key={idx}>{st}</li>
                    ))}
                  </ol>
                </div>

                {/* 3-Way Oracle Table (Mission 1-3) */}
                {item.oracleTable && item.oracleTable.length > 0 && (
                  <div className="overflow-x-auto rounded-xl border border-[#CBD5E1]">
                    <table className="w-full min-w-[640px] border-collapse text-sm">
                      <thead>
                        <tr className="bg-[#0F172A] text-white font-bold text-left">
                          <th className="py-2.5 px-3">3자 대조 항목 (80억 기준)</th>
                          <th className="py-2.5 px-3">① 작업실 편집기</th>
                          <th className="py-2.5 px-3">② 공개 웹 IM (/im-lite)</th>
                          <th className="py-2.5 px-3">③ 다운로드 .pptx / .pdf</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0] bg-white">
                        {item.oracleTable.map((row, rIdx) => (
                          <tr key={rIdx}>
                            <td className="py-2 px-3 font-extrabold text-[#0F172A]">{row.item}</td>
                            <td className="py-2 px-3 font-semibold text-[#1E293B]">
                              {row.editorExpected}
                            </td>
                            <td className="py-2 px-3 font-semibold text-[#1D4ED8]">
                              {row.webExpected}
                            </td>
                            <td className="py-2 px-3 font-semibold text-[#047857]">
                              {row.binaryExpected}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Verification Checkpoints */}
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-1.5">
                  <p className="text-sm font-extrabold text-[#065F46]">합격 판정 기준 (오라클)</p>
                  <ul className="list-disc pl-5 space-y-1 text-[15px] font-semibold text-[#0F172A] break-keep">
                    {item.checkpoints.map((cp, cIdx) => (
                      <li key={cIdx}>{cp}</li>
                    ))}
                  </ul>
                </div>

                {/* Verdict & Feedback Inputs */}
                <div className="border-t border-[#E2E8F0] pt-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-[#334155]">판정 선택:</span>
                    <div className="flex flex-wrap items-center gap-2">
                      {VERDICT_BUTTONS.map((vb) => {
                        const active = rec.status === vb.status;
                        return (
                          <button
                            key={vb.status}
                            type="button"
                            data-testid={`betav4-verdict-${item.id}-${vb.status}`}
                            onClick={() => updateItemRecord(item.id, { status: vb.status })}
                            className={`min-h-[44px] rounded-lg border px-3.5 py-1.5 text-sm font-extrabold transition cursor-pointer ${
                              active
                                ? vb.activeClass
                                : 'border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155]'
                            }`}
                          >
                            {vb.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={rec.hesitationNote ?? ''}
                      onChange={(e) =>
                        updateItemRecord(item.id, { hesitationNote: e.target.value })
                      }
                      placeholder="5초 이상 멈칫했거나 찾기 어려웠던 버튼·문구 (선택)"
                      aria-label={`${item.id} 멈칫 지점`}
                      className="w-full min-h-[44px] rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] focus:bg-white px-3 py-2 text-sm font-medium text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={rec.note ?? ''}
                      onChange={(e) => updateItemRecord(item.id, { note: e.target.value })}
                      placeholder="수치 불일치 · 깨짐 · 개선 의견 메모 (선택)"
                      aria-label={`${item.id} 관찰 메모`}
                      className="w-full min-h-[44px] rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] focus:bg-white px-3 py-2 text-sm font-medium text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Track 3-B Extra Structured Non-PII Real-Property Questionnaire */}
        {activeTrack === 'track3b' && (
          <section className="rounded-2xl border-2 border-[#0F172A] bg-white p-4 sm:p-5 shadow-xs space-y-4">
            <div className="space-y-1">
              <h3 className="text-lg font-extrabold text-[#0F172A]">
                내 실매물 실전 투입 핵심 체크 (비식별 · 실제 상세 번지는 적지 마세요)
              </h3>
              <p className="text-sm font-medium text-[#475569]">
                현업 중개사님의 실제 매물 경험에서 나온 아래 4가지 답변은 즉시 파서·사전·템플릿 고도화에 반영됩니다.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="real-asset-cat" className="block text-sm font-bold text-[#334155]">
                  투입한 실매물 유형
                </label>
                <input
                  id="real-asset-cat"
                  type="text"
                  value={state.realMeta.assetCategory}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      realMeta: { ...prev.realMeta, assetCategory: e.target.value },
                    }))
                  }
                  placeholder="예: 3필지 코너 근생 / 사옥용 오피스 / 신축부지"
                  className="w-full min-h-[44px] rounded-lg border border-[#94A3B8] px-3 py-2 text-sm font-semibold"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="real-ledger-acc" className="block text-sm font-bold text-[#334155]">
                  주소 자동조회 (대장 면적·용도지역·지적도) 정확도
                </label>
                <select
                  id="real-ledger-acc"
                  value={state.realMeta.ledgerAccuracy}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      realMeta: {
                        ...prev.realMeta,
                        ledgerAccuracy:
                          e.target.value as BetaV4SessionState['realMeta']['ledgerAccuracy'],
                      },
                    }))
                  }
                  className="w-full min-h-[44px] rounded-lg border border-[#94A3B8] bg-white px-3 py-2 text-sm font-bold cursor-pointer"
                >
                  <option value="">선택해 주세요</option>
                  <option value="accurate">실제 공부·현장과 정확히 일치함</option>
                  <option value="minor_diff">일부 경미한 차이 있음 (수기 보정 가능)</option>
                  <option value="major_diff">다필지·집합·미등재 등으로 주요 오차 발생</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="real-jargon" className="block text-sm font-bold text-[#334155]">
                  메모·엑셀 붙여넣기 시 오인식된 현장 용어·축약어
                </label>
                <input
                  id="real-jargon"
                  type="text"
                  value={state.realMeta.unrecognizedJargon}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      realMeta: { ...prev.realMeta, unrecognizedJargon: e.target.value },
                    }))
                  }
                  placeholder="예: 관별, 부별, 통임대, 렌트프리 2개월 등"
                  className="w-full min-h-[44px] rounded-lg border border-[#94A3B8] px-3 py-2 text-sm font-semibold"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="real-blind" className="block text-sm font-bold text-[#334155]">
                  블라인드 노출 불안 요소
                </label>
                <input
                  id="real-blind"
                  type="text"
                  value={state.realMeta.blindAnxietyNote}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      realMeta: { ...prev.realMeta, blindAnxietyNote: e.target.value },
                    }))
                  }
                  placeholder="고객에게 노출될까 봐 걱정되었던 표현이나 항목"
                  className="w-full min-h-[44px] rounded-lg border border-[#94A3B8] px-3 py-2 text-sm font-semibold"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="real-top-blocker" className="block text-sm font-bold text-[#334155]">
                &ldquo;오늘 당장 실제 매수 고객에게 보낼 때&rdquo; 가장 걸리는 딱 1가지
              </label>
              <textarea
                id="real-top-blocker"
                rows={2}
                value={state.realMeta.topBlockerForClientSend}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    realMeta: { ...prev.realMeta, topBlockerForClientSend: e.target.value },
                  }))
                }
                placeholder="가장 먼저 고쳐졌으면 하는 1가지를 자유롭게 적어 주세요."
                className="w-full rounded-lg border border-[#94A3B8] p-3 text-sm font-semibold"
              />
            </div>

            <label className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-bold text-amber-950 cursor-pointer">
              <input
                type="checkbox"
                checked={state.realMeta.cleanedUpConfirmed}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    realMeta: { ...prev.realMeta, cleanedUpConfirmed: e.target.checked },
                  }))
                }
                className="h-5 w-5 rounded border-amber-500"
              />
              <span>
                🔒 (공용 검수 계정 사용 시) [복제·삭제 ▾] → [삭제]로 테스트한 실매물 기밀 삭제를 완료했습니다.
              </span>
            </label>
          </section>
        )}

        {/* Overall Comment & Generated URLs */}
        <section className="rounded-2xl border border-[#CBD5E1] bg-white p-4 sm:p-5 shadow-2xs space-y-3">
          <h3 className="text-base font-extrabold text-[#0F172A]">
            생성 링크 기록 & 종합 의견 (선택)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={state.scratchLinks.dealcardUrl}
              onChange={(e) =>
                setState((prev) => ({
                  ...prev,
                  scratchLinks: { ...prev.scratchLinks, dealcardUrl: e.target.value },
                }))
              }
              placeholder="생성한 딜카드 링크 (/dc/...)"
              className="w-full min-h-[44px] rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={state.scratchLinks.approvedImUrl}
              onChange={(e) =>
                setState((prev) => ({
                  ...prev,
                  scratchLinks: { ...prev.scratchLinks, approvedImUrl: e.target.value },
                }))
              }
              placeholder="승인된 제안서 링크 (/im-lite/...)"
              className="w-full min-h-[44px] rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={state.scratchLinks.newsletterUrl}
              onChange={(e) =>
                setState((prev) => ({
                  ...prev,
                  scratchLinks: { ...prev.scratchLinks, newsletterUrl: e.target.value },
                }))
              }
              placeholder="발행한 부동산뉴스 링크 (/magazine/...)"
              className="w-full min-h-[44px] rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
            />
          </div>
          <textarea
            rows={2}
            value={state.overallComment}
            onChange={(e) => setState((prev) => ({ ...prev, overallComment: e.target.value }))}
            placeholder="전체 총평이나 추가로 남기실 의견을 적어 주세요."
            className="w-full rounded-lg border border-[#CBD5E1] p-3 text-sm"
          />

          {submitBanner && (
            <div
              role="status"
              className={`rounded-xl border px-4 py-3 text-sm font-bold ${
                submitBanner.tone === 'ok'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-rose-300 bg-rose-50 text-rose-950'
              }`}
            >
              {submitBanner.text}
            </div>
          )}
        </section>
      </main>

      {/* Bottom Fixed Submit & Export Bar */}
      <footer className="fixed bottom-0 inset-x-0 z-30 border-t border-[#CBD5E1] bg-white/95 backdrop-blur-md px-4 py-2.5 shadow-md">
        <div className="mx-auto max-w-5xl flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-bold text-[#334155]">
            완료 {summary.completed}/{summary.total}건 · 브라우저 자동 저장됨
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="betav4-copy-report-btn"
              onClick={() =>
                void handleCopySnippet('full-report-md', buildBetaV4FeedbackMarkdown(state))
              }
              className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] px-3.5 py-2 text-sm font-extrabold text-[#0F172A] cursor-pointer"
            >
              {copiedId === 'full-report-md'
                ? '✓ 피드백 복사 완료!'
                : '📋 피드백 마크다운 복사'}
            </button>
            <button
              type="button"
              data-testid="betav4-download-md-btn"
              onClick={handleDownloadMarkdown}
              className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] px-3.5 py-2 text-sm font-extrabold text-[#0F172A] cursor-pointer"
            >
              📥 결과서(.md) 저장
            </button>
            <button
              type="button"
              data-testid="betav4-submit-server-btn"
              disabled={isSubmitting}
              onClick={() => void handleSubmitServer('submit')}
              className="min-h-[44px] rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 px-4 py-2 text-sm font-extrabold text-white cursor-pointer"
            >
              {isSubmitting ? '제출 중…' : '🚀 검수 결과 서버 제출'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
