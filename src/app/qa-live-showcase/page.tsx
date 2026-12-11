"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { NewsletterPreviewCard } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewCard";
import { KakaoBubblePreview } from "@/components/broker/deal-card/KakaoBubblePreview";
import {
  buildQaAuthHeaders,
  syncQaKeyFromSearchParams,
} from "@/lib/qa/qa-client-auth";
import {
  LIVE_14CASE_ALL_CASES,
  LIVE_14CASE_SHOWCASE_DATASET,
} from "@/lib/qa/live-14case-showcase-snapshot";
import {
  QA_LIVE_14CASE_SHOWCASE_WORKBENCH_ID,
  type LiveDealCardCaseRecord,
  type LiveNewsletterCaseRecord,
  type LiveShowcaseCategory,
  type LiveShowcaseFontScale,
} from "@/lib/qa/live-14case-showcase-types";

type AuditVerdictStatus = "PASS" | "NEEDS_POLISH" | "FAIL" | "";

interface StoredCaseAudit {
  status: AuditVerdictStatus;
  tags: string[];
  note: string;
  updatedAt: string;
}

const STORAGE_KEY = "cre_qa_live_14case_audit_v1";
const REVIEWER_NAME_KEY = "cre_qa_live_14case_reviewer_v1";

const QUICK_CRITIQUE_TAGS: ReadonlyArray<{
  category: LiveShowcaseCategory | "both";
  label: string;
}> = [
  { category: "both", label: "제목↔본문 호응 어색" },
  { category: "both", label: "문장 어투/조사 부자연스러움" },
  { category: "newsletter", label: "브리핑·이슈 내용 중복" },
  { category: "newsletter", label: "권역·매물 연결 미스매치" },
  { category: "dealcard", label: "블라인드 과소/과다 마스킹" },
  { category: "dealcard", label: "장점 3줄 매력도 부족" },
  { category: "both", label: "390px/21px 줄바꿈·여백 답답" },
];

const FONT_SCALE_META: ReadonlyArray<{
  id: LiveShowcaseFontScale;
  label: string;
  pxLabel: string;
  wrapperStyle: React.CSSProperties;
}> = [
  {
    id: "normal",
    label: "표준 15px",
    pxLabel: "표준 15px",
    wrapperStyle: { fontSize: "15px" },
  },
  {
    id: "large",
    label: "큰글씨 18px",
    pxLabel: "큰글씨 18px",
    wrapperStyle: { fontSize: "18px", zoom: 1.08 } as React.CSSProperties,
  },
  {
    id: "xlarge",
    label: "아주 크게 21px",
    pxLabel: "아주 크게 21px",
    wrapperStyle: { fontSize: "21px", zoom: 1.16 } as React.CSSProperties,
  },
];

function readStoredAudits(): Record<string, StoredCaseAudit> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StoredCaseAudit>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function QaLiveShowcaseInner() {
  const searchParams = useSearchParams();
  const initialCatParam = searchParams?.get?.("tab") ?? null;
  const initialCaseParam = searchParams?.get?.("case") ?? null;
  const urlQaKey = searchParams?.get?.("qaKey") ?? "";
  const urlQaRole = searchParams?.get?.("qaRole") ?? "";

  useEffect(() => {
    syncQaKeyFromSearchParams(
      {
        get: (name: string) => {
          if (name === "qaKey") return urlQaKey || null;
          if (name === "qaRole") return urlQaRole || null;
          return null;
        },
      },
      "tester",
    );
  }, [urlQaKey, urlQaRole]);

  const initialCase = useMemo(() => {
    if (initialCaseParam) {
      const found = LIVE_14CASE_ALL_CASES.find((c) => c.id === initialCaseParam);
      if (found) return found;
    }
    if (initialCatParam === "dealcard") {
      return LIVE_14CASE_SHOWCASE_DATASET.dealCardCases[0];
    }
    return LIVE_14CASE_SHOWCASE_DATASET.newsletterCases[0];
  }, [initialCaseParam, initialCatParam]);

  const [activeCategory, setActiveCategory] = useState<LiveShowcaseCategory>(
    initialCase.category,
  );
  const [activeCaseId, setActiveCaseId] = useState<string>(initialCase.id);
  const [fontScale, setFontScale] = useState<LiveShowcaseFontScale>(
    initialCase.category === "newsletter"
      ? initialCase.defaultFontScale
      : "normal",
  );
  const [audits, setAudits] = useState<Record<string, StoredCaseAudit>>(() =>
    readStoredAudits(),
  );
  const [reviewerName, setReviewerName] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    try {
      return window.localStorage.getItem(REVIEWER_NAME_KEY) || "";
    } catch {
      return "";
    }
  });
  const [toastMsg, setToastMsg] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);

  const categoryCases = useMemo(
    () =>
      activeCategory === "newsletter"
        ? LIVE_14CASE_SHOWCASE_DATASET.newsletterCases
        : LIVE_14CASE_SHOWCASE_DATASET.dealCardCases,
    [activeCategory],
  );

  const activeCase = useMemo(() => {
    return (
      LIVE_14CASE_ALL_CASES.find((c) => c.id === activeCaseId) ??
      categoryCases[0]
    );
  }, [activeCaseId, categoryCases]);

  const oracleSummary = useMemo(() => {
    let total = 0;
    let passed = 0;
    for (const c of LIVE_14CASE_ALL_CASES) {
      total += c.oracles.length;
      passed += c.oracles.filter((o) => o.passed).length;
    }
    return { total, passed };
  }, []);

  const reviewedCount = useMemo(
    () =>
      LIVE_14CASE_ALL_CASES.filter((c) => Boolean(audits[c.id]?.status)).length,
    [audits],
  );

  const persistAudits = useCallback((next: Record<string, StoredCaseAudit>) => {
    setAudits(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
    }
  }, []);

  const handleSelectCase = useCallback((caseId: string) => {
    const target = LIVE_14CASE_ALL_CASES.find((c) => c.id === caseId);
    if (!target) return;
    setActiveCategory(target.category);
    setActiveCaseId(target.id);
    setFontScale(
      target.category === "newsletter" ? target.defaultFontScale : "normal",
    );
  }, []);

  const handleSwitchCategory = useCallback((cat: LiveShowcaseCategory) => {
    setActiveCategory(cat);
    const first =
      cat === "newsletter"
        ? LIVE_14CASE_SHOWCASE_DATASET.newsletterCases[0]
        : LIVE_14CASE_SHOWCASE_DATASET.dealCardCases[0];
    setActiveCaseId(first.id);
    setFontScale(
      first.category === "newsletter" ? first.defaultFontScale : "normal",
    );
  }, []);

  const currentAudit: StoredCaseAudit = audits[activeCase.id] ?? {
    status: "",
    tags: [],
    note: "",
    updatedAt: "",
  };

  const updateCurrentAudit = useCallback(
    (patch: Partial<StoredCaseAudit>) => {
      const prev = audits[activeCase.id] ?? {
        status: "",
        tags: [],
        note: "",
        updatedAt: "",
      };
      const nextMap = {
        ...audits,
        [activeCase.id]: {
          ...prev,
          ...patch,
          updatedAt: new Date().toISOString(),
        },
      };
      persistAudits(nextMap);
    },
    [activeCase.id, audits, persistAudits],
  );

  const toggleCritiqueTag = useCallback(
    (tag: string) => {
      const exists = currentAudit.tags.includes(tag);
      const nextTags = exists
        ? currentAudit.tags.filter((t) => t !== tag)
        : [...currentAudit.tags, tag];
      updateCurrentAudit({ tags: nextTags });
    },
    [currentAudit.tags, updateCurrentAudit],
  );

  const buildMarkdownReport = useCallback(() => {
    const ds = LIVE_14CASE_SHOWCASE_DATASET;
    const lines: string[] = [
      "# 실파이프라인 직출 14종 산출물 감사 리포트 (뉴스 6종 + 딜카드 8종)",
      `- 파이프라인 생성 시각: ${ds.generatedAt}`,
      `- LLM 모델: ${ds.modelSlug}`,
      `- 실시간 수집 뉴스 풀: ${ds.liveNewsFetchedCount}건 (Naver API ${ds.naverApiCount} / RSS ${ds.rssCount} / DB ${ds.dbPoolCount})`,
      `- 검수자: ${reviewerName.trim() || "미기재"}`,
      `- 리포트 출력 시각: ${new Date().toISOString()}`,
      "",
    ];

    for (const c of LIVE_14CASE_ALL_CASES) {
      const rec = audits[c.id];
      const failedOracles = c.oracles
        .filter((o) => !o.passed)
        .map((o) => `${o.id}(${o.label})`);
      lines.push(`## [${c.id}] ${c.title}`);
      lines.push(`- 감사 판정: **${rec?.status || "UNREVIEWED"}**`);
      lines.push(
        `- 자동 오라클: ${
          failedOracles.length === 0
            ? `전 항목 통과 (${c.oracles.length}/${c.oracles.length})`
            : `실패 — ${failedOracles.join(", ")}`
        }`,
      );
      if (c.category === "newsletter") {
        lines.push(`- 생성 표지 제목: ${c.headline}`);
      } else {
        lines.push(`- 생성 딜카드 제목: ${c.finalCard4.headline || ""}`);
        lines.push(`- 생성 장점 3줄: ${c.finalCard4.points.join(" / ")}`);
      }
      if (rec?.tags && rec.tags.length > 0) {
        lines.push(`- 지적 태그: ${rec.tags.join(", ")}`);
      }
      if (rec?.note && rec.note.trim()) {
        lines.push(`- 빨간펜 메모: ${rec.note.trim()}`);
      }
      lines.push("");
    }
    return lines.join("\n");
  }, [audits, reviewerName]);

  const handleCopyMarkdown = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(buildMarkdownReport());
      setToastMsg("14종 빨간펜 감사 리포트(Markdown)가 복사되었습니다.");
      setTimeout(() => setToastMsg(""), 3500);
    } catch {
      setToastMsg("클립보드 복사에 실패했습니다. 다운로드 버튼을 이용해 주세요.");
    }
  }, [buildMarkdownReport]);

  const handleDownloadMarkdown = useCallback(() => {
    const md = buildMarkdownReport();
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `LIVE_14CASE_AUDIT_${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [buildMarkdownReport]);

  const handleSubmitToServer = useCallback(async () => {
    setSubmitting(true);
    setToastMsg("");
    try {
      const records: Record<string, { status: string; note: string }> = {};
      for (const c of LIVE_14CASE_ALL_CASES) {
        const r = audits[c.id];
        if (!r || (!r.status && !r.note.trim() && r.tags.length === 0)) continue;
        const tagPrefix = r.tags.length > 0 ? `[${r.tags.join(", ")}] ` : "";
        records[c.id] = {
          status: r.status || "PENDING",
          note: `${tagPrefix}${r.note.trim()}`.trim(),
        };
      }
      const res = await fetch("/api/public/qa-workbench", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...buildQaAuthHeaders("tester"),
        },
        body: JSON.stringify({
          workbenchId: QA_LIVE_14CASE_SHOWCASE_WORKBENCH_ID,
          sessionId: `live-14case-${reviewerName.trim() || "auditor"}`,
          mode: "submit",
          testerName: reviewerName.trim() || "실산출물 감사자",
          testerOrg: "CRE Live Pipeline Audit",
          elapsedSeconds: 0,
          overallComment: `Live 14-case audit (${reviewedCount}/14 reviewed)`,
          records,
        }),
      });
      if (res.ok) {
        setToastMsg("서버에 14종 감사 판정이 안전하게 저장되었습니다.");
      } else {
        setToastMsg("서버 저장 응답 오류 — Markdown 복사/다운로드로 보관해 주세요.");
      }
    } catch {
      setToastMsg("네트워크 오류 — Markdown 복사/다운로드로 보관해 주세요.");
    } finally {
      setSubmitting(false);
    }
  }, [audits, reviewedCount, reviewerName]);

  const activeScaleMeta =
    FONT_SCALE_META.find((f) => f.id === fontScale) ?? FONT_SCALE_META[0];

  return (
    <div
      data-testid="qa-live-14case-showcase-root"
      className="min-h-screen bg-slate-100 text-slate-900"
    >
      {/* Top Sticky Audit Header */}
      <header className="sticky top-0 z-30 border-b border-slate-700 bg-slate-900 px-5 py-3.5 text-slate-50 shadow-md">
        <div className="mx-auto flex max-w-[1640px] flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-extrabold text-emerald-300 border border-emerald-400/30">
                LIVE PIPELINE · ZERO MOCK
              </span>
              <h1 className="text-lg font-extrabold tracking-tight">
                실파이프라인 직출 14종 산출물 감사 쇼케이스 (부동산뉴스 6종 + 딜카드 8종)
              </h1>
            </div>
            <p className="mt-1 text-xs text-slate-300">
              실행 시각:{" "}
              <span className="font-semibold text-white">
                {LIVE_14CASE_SHOWCASE_DATASET.generatedAt}
              </span>{" "}
              · LLM:{" "}
              <span className="font-semibold text-sky-300">
                {LIVE_14CASE_SHOWCASE_DATASET.modelSlug}
              </span>{" "}
              · 실시간 수집 뉴스:{" "}
              <span className="font-semibold text-amber-300">
                {LIVE_14CASE_SHOWCASE_DATASET.liveNewsFetchedCount}건
              </span>{" "}
              (Naver API {LIVE_14CASE_SHOWCASE_DATASET.naverApiCount} / RSS{" "}
              {LIVE_14CASE_SHOWCASE_DATASET.rssCount} / DB{" "}
              {LIVE_14CASE_SHOWCASE_DATASET.dbPoolCount}) · 자동 오라클:{" "}
              <span className="font-semibold text-emerald-300">
                {oracleSummary.passed}/{oracleSummary.total} 통과
              </span>{" "}
              · 검수 진도:{" "}
              <span className="font-semibold text-white">
                {reviewedCount}/14건
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={reviewerName}
              onChange={(e) => {
                setReviewerName(e.target.value);
                try {
                  window.localStorage.setItem(REVIEWER_NAME_KEY, e.target.value);
                } catch {
                  // ignore
                }
              }}
              placeholder="검수자 이름 (선택)"
              aria-label="검수자 이름"
              className="min-h-[38px] w-36 rounded-lg border border-slate-600 bg-slate-800 px-3 text-xs font-semibold text-white placeholder:text-slate-400"
            />
            <button
              type="button"
              onClick={handleCopyMarkdown}
              data-testid="copy-live-audit-markdown"
              className="min-h-[38px] rounded-lg border border-slate-500 bg-slate-800 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-slate-700 cursor-pointer"
            >
              📋 감사 리포트 복사
            </button>
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="min-h-[38px] rounded-lg border border-slate-500 bg-slate-800 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-slate-700 cursor-pointer"
            >
              💾 .md 다운로드
            </button>
            <button
              type="button"
              onClick={handleSubmitToServer}
              disabled={submitting}
              data-testid="submit-live-audit-server"
              className="min-h-[38px] rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-extrabold text-white hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? "저장 중…" : "☁️ 서버에 판정 저장"}
            </button>
          </div>
        </div>
        {toastMsg && (
          <div
            role="status"
            className="mx-auto mt-2 max-w-[1640px] rounded-lg bg-emerald-900/90 border border-emerald-500/40 px-3.5 py-1.5 text-xs font-bold text-emerald-100"
          >
            {toastMsg}
          </div>
        )}
      </header>

      {/* Navigation & Scale Bar */}
      <section className="border-b border-slate-200 bg-white px-5 py-3 shadow-2xs">
        <div className="mx-auto max-w-[1640px] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="산출물 종류 전환"
              className="inline-flex rounded-xl bg-slate-200/80 p-1 gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeCategory === "newsletter"}
                data-testid="tab-live-newsletter"
                onClick={() => handleSwitchCategory("newsletter")}
                className={`min-h-[40px] rounded-lg px-4 py-1.5 text-sm font-extrabold transition cursor-pointer ${
                  activeCategory === "newsletter"
                    ? "bg-white text-blue-700 shadow-2xs"
                    : "text-slate-700 hover:text-slate-950"
                }`}
              >
                📰 부동산뉴스 6종 (실수집 뉴스 → AI 편집)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeCategory === "dealcard"}
                data-testid="tab-live-dealcard"
                onClick={() => handleSwitchCategory("dealcard")}
                className={`min-h-[40px] rounded-lg px-4 py-1.5 text-sm font-extrabold transition cursor-pointer ${
                  activeCategory === "dealcard"
                    ? "bg-white text-blue-700 shadow-2xs"
                    : "text-slate-700 hover:text-slate-950"
                }`}
              >
                🃏 딜카드 8종 (야생 메모 → 블라인드 카드)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-600">
                고객 모바일 글자 크기:
              </span>
              <div className="inline-flex rounded-xl bg-slate-200/80 p-1 gap-1">
                {FONT_SCALE_META.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`font-scale-${opt.id}`}
                    onClick={() => setFontScale(opt.id)}
                    className={`min-h-[36px] rounded-lg px-3 py-1 text-xs font-extrabold transition cursor-pointer ${
                      fontScale === opt.id
                        ? "bg-white text-blue-700 shadow-2xs"
                        : "text-slate-700 hover:text-slate-950"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Case Selector Pills */}
          <div className="flex flex-wrap gap-1.5">
            {categoryCases.map((c) => {
              const st = audits[c.id]?.status;
              const dotClass =
                st === "PASS"
                  ? "bg-emerald-500"
                  : st === "NEEDS_POLISH"
                    ? "bg-amber-500"
                    : st === "FAIL"
                      ? "bg-rose-500"
                      : "bg-slate-400";
              const isSelected = c.id === activeCase.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  data-testid={`case-pill-${c.id}`}
                  onClick={() => handleSelectCase(c.id)}
                  className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                    isSelected
                      ? "border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-600"
                      : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100"
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${dotClass}`} />
                  <span>
                    {c.id} · {c.title.split(" (")[0]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3-Column Audit Main Workspace */}
      <main className="mx-auto grid max-w-[1640px] grid-cols-1 items-start gap-5 px-5 py-6 xl:grid-cols-[minmax(320px,1fr)_440px_minmax(340px,1fr)]">
        {/* Column 1: Raw Input & Provenance */}
        <section
          aria-label="원본 입력 및 파이프라인 출처"
          className="rounded-2xl border border-slate-300 bg-white p-5 shadow-2xs space-y-4"
        >
          <div>
            <span className="text-xs font-extrabold uppercase tracking-wider text-blue-700">
              Column 1 · Raw Input Provenance
            </span>
            <h2 className="mt-0.5 text-base font-extrabold text-slate-900">
              {activeCase.category === "newsletter"
                ? "① 실시간 수집 원문 뉴스 풀 & 편집 설정"
                : "① 중개사 야생 원문 메모 (비공개 입력)"}
            </h2>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              {activeCase.auditFocus}
            </p>
          </div>

          {activeCase.category === "newsletter" ? (
            <NewsletterProvenancePanel nl={activeCase} />
          ) : (
            <DealCardProvenancePanel dc={activeCase} />
          )}
        </section>

        {/* Column 2: 390px Customer Mobile / 21px Senior Visual Render */}
        <section
          aria-label="고객 수신 화면 실컴포넌트 렌더링"
          className="flex flex-col items-center"
        >
          <div className="w-[390px] max-w-full overflow-hidden rounded-[34px] border-[8px] border-slate-800 bg-slate-50 shadow-xl">
            <div className="flex items-center justify-between bg-slate-800 px-4 py-2 text-xs font-bold text-slate-200">
              <span>
                📱 390px{" "}
                {activeCase.category === "newsletter"
                  ? "고객 뉴스레터 화면"
                  : "카톡 말풍선 + 고객 딜카드"}
              </span>
              <span className="rounded-full bg-slate-700 px-2.5 py-0.5 text-[11px] font-extrabold text-sky-300">
                {activeScaleMeta.pxLabel}
              </span>
            </div>

            <div
              data-testid="live-showcase-mobile-viewport"
              data-font-scale={fontScale}
              style={activeScaleMeta.wrapperStyle}
              className="bg-white p-3"
            >
              {activeCase.category === "newsletter" ? (
                <NewsletterPreviewCard
                  previewLifecycle="published_clean"
                  activeUnitId={null}
                  onFocusEditorUnit={() => {}}
                  yearMonthLabel={activeCase.yearMonthLabel}
                  editionLabel={activeCase.yearMonthLabel}
                  issueDate={activeCase.issueDate}
                  publishedAt={activeCase.issueDate}
                  marketTemp={null}
                  showMarketTempBadge={false}
                  headline={activeCase.headline}
                  brokerName={activeCase.brokerName}
                  brokerOffice={activeCase.brokerOffice}
                  brokerPhone={activeCase.brokerPhone}
                  cadence={activeCase.cadence}
                  monthlyRegion={activeCase.monthlyRegion}
                  monthlyCharts={activeCase.monthlyCharts}
                  formattedPreviewBriefing={activeCase.briefingBody}
                  unitIssues={activeCase.unitIssues}
                  selectedDeals={activeCase.selectedDeals}
                  dealComments={activeCase.dealComments}
                  isSectionEnabled={(sectionId) => {
                    if (sectionId === "featured_deals") {
                      return activeCase.selectedDeals.length > 0;
                    }
                    if (sectionId === "market_data") {
                      return activeCase.cadence === "monthly";
                    }
                    return true;
                  }}
                />
              ) : (
                <KakaoBubblePreview
                  card4={activeCase.finalCard4}
                  dealId={activeCase.id}
                  brokerName="김도윤 대표 공인중개사"
                  brokerSpecialty="상업용 빌딩 매매·임대 자문"
                  brokerPhone="02-555-0142"
                  viewFilter="all"
                  hideModeTabs={false}
                  lifecycle="published_clean"
                />
              )}
            </div>
          </div>
        </section>

        {/* Column 3: Automated Quality Oracles & Red-Pen Verdict */}
        <section
          aria-label="자동 품질 오라클 및 빨간펜 판정"
          className="rounded-2xl border border-slate-300 bg-white p-5 shadow-2xs space-y-4"
        >
          <div>
            <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-700">
              Column 3 · Quality Oracles &amp; Red-Pen
            </span>
            <h2 className="mt-0.5 text-base font-extrabold text-slate-900">
              ③ 자동 품질 오라클 &amp; 사람 빨간펜 판정
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              콘텐츠(문법·호응·팩트·블라인드)와 편집 디자인(줄바꿈·파스텔 위계·21px)을 함께 판정합니다.
            </p>
          </div>

          <div className="space-y-2">
            {activeCase.oracles.map((o) => (
              <div
                key={o.id}
                data-testid={`oracle-${activeCase.id}-${o.id}`}
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  o.passed
                    ? "border-emerald-200 bg-emerald-50/80 text-emerald-950"
                    : "border-rose-300 bg-rose-50 text-rose-950"
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-extrabold">
                  <span>
                    {o.passed ? "✅ " : "❌ "}
                    {o.label}
                  </span>
                  <span className="rounded bg-white/80 px-1.5 py-0.5 text-[11px] font-bold text-slate-700 border border-slate-200">
                    {o.severity}
                  </span>
                </div>
                <p className="mt-1 text-[11.5px] text-slate-700 leading-snug">
                  {o.detail}
                </p>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-200 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-900">
                내 감사 판정 ({activeCase.id})
              </span>
              {currentAudit.updatedAt && (
                <span className="text-[11px] text-slate-500">자동 저장됨</span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    id: "PASS",
                    label: "적합 (PASS)",
                    activeCls:
                      "border-emerald-600 bg-emerald-100 text-emerald-950",
                  },
                  {
                    id: "NEEDS_POLISH",
                    label: "다듬기 필요",
                    activeCls: "border-amber-600 bg-amber-100 text-amber-950",
                  },
                  {
                    id: "FAIL",
                    label: "오류 (FAIL)",
                    activeCls: "border-rose-600 bg-rose-100 text-rose-950",
                  },
                ] as const
              ).map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  data-testid={`verdict-btn-${btn.id}`}
                  onClick={() => updateCurrentAudit({ status: btn.id })}
                  className={`min-h-[44px] rounded-xl border-2 px-2 text-xs font-extrabold transition cursor-pointer ${
                    currentAudit.status === btn.id
                      ? btn.activeCls
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>

            <div>
              <span className="block text-xs font-extrabold text-slate-800 mb-1.5">
                빠른 지적 태그 (클릭하여 선택)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_CRITIQUE_TAGS.filter(
                  (t) =>
                    t.category === "both" || t.category === activeCase.category,
                ).map((t) => {
                  const active = currentAudit.tags.includes(t.label);
                  return (
                    <button
                      key={t.label}
                      type="button"
                      onClick={() => toggleCritiqueTag(t.label)}
                      className={`rounded-full border px-2.5 py-1 text-[11.5px] font-bold transition cursor-pointer ${
                        active
                          ? "border-rose-500 bg-rose-50 text-rose-900"
                          : "border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {active ? "✓ " : "+ "}
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="live-redpen-note"
                className="block text-xs font-extrabold text-slate-800 mb-1.5"
              >
                ✏️ 빨간펜 상세 메모 (어색한 호응·단어·줄바꿈·디자인 의견)
              </label>
              <textarea
                id="live-redpen-note"
                data-testid="live-redpen-textarea"
                rows={4}
                value={currentAudit.note}
                onChange={(e) => updateCurrentAudit({ note: e.target.value })}
                placeholder="예: 이슈 2번 제목과 해설 둘째 문장의 인과가 약함 / 21px 큰글씨에서 카드 여백 조정 필요"
                className="w-full rounded-xl border border-slate-300 p-3 text-xs leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

function NewsletterProvenancePanel({ nl }: { nl: LiveNewsletterCaseRecord }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5 text-xs font-bold">
        <span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-900 border border-blue-200">
          주기: {nl.cadence}
        </span>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-800 border border-slate-300">
          관점: {nl.toneStance}
        </span>
        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-900 border border-amber-200">
          독자: {nl.audienceRole === "owner" ? "건물주(owner)" : "매수자(buyer)"}
        </span>
        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-900 border border-emerald-200">
          권역: {nl.preferredRegions.join(", ")}
        </span>
      </div>

      <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">
        파이프라인 응답 시간: <b>{nl.latencyMs.toLocaleString()}ms</b> · 연결 추천 매물:{" "}
        <b>{nl.selectedDeals.length}건</b>
      </div>

      <div className="space-y-2">
        <h3 className="text-xs font-extrabold text-slate-800">
          📡 클러스터링에 실제 투입된 외부 수집 원문 기사 ({nl.rawCandidateArticles.length}건)
        </h3>
        <div className="space-y-2 max-h-[680px] overflow-y-auto pr-1">
          {nl.rawCandidateArticles.map((art) => (
            <div
              key={art.id}
              className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold text-blue-800">
                <span>
                  [{art.fetchOrigin}] {art.source}
                </span>
                <span className="text-slate-500">
                  {art.publishedAt ? art.publishedAt.slice(0, 10) : art.channel}
                </span>
              </div>
              <p className="text-xs font-extrabold text-slate-900 leading-snug">
                {art.title}
              </p>
              <p className="text-[11.5px] text-slate-600 leading-relaxed">
                {art.summary}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function DealCardProvenancePanel({ dc }: { dc: LiveDealCardCaseRecord }) {
  return (
    <div className="space-y-3.5">
      <div className="rounded-xl bg-slate-900 p-3.5 text-xs leading-relaxed text-slate-100 whitespace-pre-wrap break-keep">
        {dc.rawWildMemo}
      </div>

      <div>
        <h3 className="text-xs font-extrabold text-rose-900 mb-1.5">
          🔒 고객 화면 노출 금지 블라인드 토큰 ({dc.forbiddenBlindTokens.length}종)
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {dc.forbiddenBlindTokens.map((tok) => (
            <span
              key={tok}
              className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-extrabold text-rose-900"
            >
              {tok}
            </span>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5 text-slate-700">
        <div>
          <b>1차 결정론 파서 추출:</b> {dc.parsedBaselineCard4.region} /{" "}
          {dc.parsedBaselineCard4.use} / {dc.parsedBaselineCard4.area || "—"} /{" "}
          {dc.parsedBaselineCard4.priceBand} (포스처: {dc.parsedBaselineCard4.posture})
        </div>
        <div>
          <b>LLM 생성 소스:</b> {dc.aiSource.toUpperCase()} ({dc.modelSlug},{" "}
          {dc.latencyMs.toLocaleString()}ms)
        </div>
      </div>

      <div>
        <h3 className="text-xs font-extrabold text-slate-800 mb-1.5">
          ✨ AI 생성 6대 소구축 후보 풀 ({dc.pointCandidates.length}개)
        </h3>
        <ul className="space-y-1 text-xs text-slate-700">
          {dc.pointCandidates.map((cand, idx) => (
            <li
              key={idx}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
            >
              <span className="font-semibold text-slate-900">
                {cand.recommended ? "⭐ " : "· "}
                {cand.text}
              </span>
              <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[11px] font-bold text-slate-600 border border-slate-200">
                {cand.axis}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function QaLiveShowcasePage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-sm font-bold text-slate-700">
          실파이프라인 14종 산출물 감사 쇼케이스를 불러오는 중…
        </div>
      }
    >
      <QaLiveShowcaseInner />
    </Suspense>
  );
}
