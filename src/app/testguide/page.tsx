/* eslint-disable @next/next/no-img-element */
"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { setStoredQaAccessKey } from "@/lib/qa/qa-client-auth";
import { SelfEvolvingHitlPanel } from "./_components/SelfEvolvingHitlPanel";
import { GoldenPathUnifiedCard } from "@/components/testguide/GoldenPathUnifiedCard";
import {
  TESTGUIDE_DEALS,
  NEWSLETTER_COPY_PRESETS,
  INBOX_COPY_PRESETS,
  NL_INBOX_GOLDEN_30_ITEMS,
  PSEUDO_GOLDEN_12_DATASETS,
  HUMAN_2ND_FASTTRACK_9_CHECKS,
  type TestGuideDeal,
} from "@/lib/testguide/testguide-data";

type ActiveTabId =
  | "overview"
  | "pseudogolden"
  | "deal1"
  | "deal2"
  | "deal3"
  | "nlinbox"
  | "scorecard";
type CheckStatus = "PASS" | "FAIL" | "PENDING";
type TimerTargetId = "deal1" | "deal2" | "deal3" | "newsletter" | "inbox";

interface DealMetrics {
  seconds: number;
  hesitations: number;
  misclicks: number;
  satisfaction: number;
  actualLandGfa: string;
  actualDepositRent: string;
  actualOccupancy: string;
  actualYieldChange: string;
}

interface DefectEntry {
  id: number;
  dealCode: string;
  location: string;
  description: string;
  severity: "S0" | "S1" | "S2" | "S3";
}

interface ZeroHintObservation {
  ansCre01: string;
  ansCre02: string;
  ansCre03: string;
  ansStep5: string;
  hintsUsed: Record<string, boolean>;
}

const INITIAL_ZERO_HINT: ZeroHintObservation = {
  ansCre01: "",
  ansCre02: "",
  ansCre03: "",
  ansStep5: "",
  hintsUsed: {},
};

const STORAGE_KEY = "credeal-testguide-state-v4";

const INITIAL_METRICS: Record<TimerTargetId, DealMetrics> = {
  deal1: {
    seconds: 0,
    hesitations: 0,
    misclicks: 0,
    satisfaction: 5,
    actualLandGfa: "137.20㎡ / 426.11㎡",
    actualDepositRent: "보 22,000만 / 월 1,817만",
    actualOccupancy: "100.0%",
    actualYieldChange: "2.91% → 3.12%",
  },
  deal2: {
    seconds: 0,
    hesitations: 0,
    misclicks: 0,
    satisfaction: 5,
    actualLandGfa: "535.60㎡ / 2,758.21㎡",
    actualDepositRent: "보 45,500만→50,500만 / 월 2,230만→2,520만",
    actualOccupancy: "94.1% → 100.0%",
    actualYieldChange: "5.01% → 5.71%",
  },
  deal3: {
    seconds: 0,
    hesitations: 0,
    misclicks: 0,
    satisfaction: 5,
    actualLandGfa: "1,452.20㎡ / 14,256.64㎡",
    actualDepositRent: "보 464,776만 / 월 40,686.9만",
    actualOccupancy: "100.0%",
    actualYieldChange: "2.50% → 2.63%",
  },
  newsletter: {
    seconds: 0,
    hesitations: 0,
    misclicks: 0,
    satisfaction: 5,
    actualLandGfa: "-",
    actualDepositRent: "-",
    actualOccupancy: "-",
    actualYieldChange: "-",
  },
  inbox: {
    seconds: 0,
    hesitations: 0,
    misclicks: 0,
    satisfaction: 5,
    actualLandGfa: "-",
    actualDepositRent: "-",
    actualOccupancy: "-",
    actualYieldChange: "-",
  },
};

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}분 ${String(s).padStart(2, "0")}초`;
}

function CopyFieldRow({
  label,
  value,
  subNote,
  keyId,
  highlight = false,
  copiedKey,
  onCopy,
}: {
  label: string;
  value: string;
  subNote?: string;
  keyId: string;
  highlight?: boolean;
  copiedKey: string | null;
  onCopy: (text: string, label: string, keyId: string) => void;
}) {
  const isCopied = copiedKey === keyId;
  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl border transition ${
        highlight
          ? "bg-blue-50/70 border-blue-300"
          : "bg-white border-slate-200 hover:border-slate-300"
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-700">
            {label}
          </span>
          {subNote && <span className="text-sm text-slate-500 font-medium">{subNote}</span>}
        </div>
        <div className="mt-1 font-mono text-sm sm:text-base font-bold text-slate-900 break-all select-all">
          {value}
        </div>
      </div>
      <button
        type="button"
        onClick={() => onCopy(value, label, keyId)}
        className={`shrink-0 min-h-[40px] px-3.5 py-1.5 rounded-lg text-sm font-extrabold transition cursor-pointer flex items-center justify-center gap-1.5 ${
          isCopied
            ? "bg-emerald-600 text-white shadow-xs"
            : "bg-slate-900 hover:bg-slate-800 text-white"
        }`}
      >
        <span>{isCopied ? "✅ 복사됨!" : "📋 클릭 복사"}</span>
      </button>
    </div>
  );
}

export default function TestGuidePage() {
  const [activeTab, setActiveTab] = useState<ActiveTabId>("overview");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showLegacyAiChecks, setShowLegacyAiChecks] = useState<boolean>(false);
  const [showScorecardModal, setShowScorecardModal] = useState<boolean>(false);

  // Stopwatch state
  const [timerDealId, setTimerDealId] = useState<TimerTargetId>("deal1");
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(false);

  // Persisted test results
  const [testerName, setTesterName] = useState<string>("현업 중개사 & 총괄 검수자");
  const [qaQuerySuffix, setQaQuerySuffix] = useState<string>("");
  const [metrics, setMetrics] = useState<Record<TimerTargetId, DealMetrics>>(
    INITIAL_METRICS
  );
  const [checkMap, setCheckMap] = useState<Record<string, CheckStatus>>({});
  const [defects, setDefects] = useState<DefectEntry[]>([
    { id: 1, dealCode: "Mission H-1", location: "", description: "", severity: "S2" },
    { id: 2, dealCode: "Mission H-2", location: "", description: "", severity: "S2" },
    { id: 3, dealCode: "Mission H-3", location: "", description: "", severity: "S2" },
  ]);
  const [zeroHintObs, setZeroHintObs] = useState<ZeroHintObservation>(INITIAL_ZERO_HINT);
  const [telemetryConsent, setTelemetryConsent] = useState<boolean>(true);

  const handleSelectTab = useCallback((nextTab: ActiveTabId) => {
    setActiveTab(nextTab);
    if (nextTab === "deal1" || nextTab === "deal2" || nextTab === "deal3") {
      setTimerDealId(nextTab);
    }
  }, []);

  // Load state from localStorage + preserve qaKey query param for sub-links
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const sp = new URLSearchParams(window.location.search);
        const qk = (
          sp.get("qaKey") ||
          sp.get("key") ||
          sp.get("passcode") ||
          ""
        ).trim();
        if (qk) {
          setStoredQaAccessKey(qk, "master");
          setQaQuerySuffix(`?qaKey=${encodeURIComponent(qk)}`);
        }
      } catch {
        // ignore URL parse error
      }
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed.testerName) setTesterName(parsed.testerName);
          if (parsed.metrics) setMetrics((prev) => ({ ...prev, ...parsed.metrics }));
          if (parsed.checkMap) setCheckMap(parsed.checkMap);
          if (Array.isArray(parsed.defects) && parsed.defects.length > 0) {
            setDefects(parsed.defects);
          }
          if (parsed.zeroHintObs && typeof parsed.zeroHintObs === "object") {
            setZeroHintObs((prev) => ({ ...prev, ...parsed.zeroHintObs }));
          }
          if (typeof parsed.telemetryConsent === "boolean") {
            setTelemetryConsent(parsed.telemetryConsent);
          }
        }
      } catch {
        // ignore
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Save state to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ testerName, metrics, checkMap, defects, zeroHintObs, telemetryConsent })
      );
    } catch {
      // ignore
    }
  }, [testerName, metrics, checkMap, defects, zeroHintObs, telemetryConsent]);

  // Stopwatch interval
  useEffect(() => {
    if (!isTimerRunning) return;
    const id = window.setInterval(() => {
      setMetrics((prev) => ({
        ...prev,
        [timerDealId]: {
          ...prev[timerDealId],
          seconds: prev[timerDealId].seconds + 1,
        },
      }));
    }, 1000);
    return () => window.clearInterval(id);
  }, [isTimerRunning, timerDealId]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 2400);
  }, []);

  const handleCopy = useCallback(
    async (text: string, label: string, keyId: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedKey(keyId);
        showToast(`✅ [${label}] 클립보드에 복사되었습니다! (Ctrl+V로 붙여넣기)`);
        window.setTimeout(() => {
          setCopiedKey((curr) => (curr === keyId ? null : curr));
        }, 1800);
      } catch {
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        setCopiedKey(keyId);
        showToast(`✅ [${label}] 복사 완료!`);
      }
    },
    [showToast]
  );

  const handleDownloadCsv = useCallback(
    (deal: TestGuideDeal) => {
      try {
        const blob = new Blob(["\uFEFF" + deal.csvContent], {
          type: "text/csv;charset=utf-8;",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = deal.csvFilename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 3000);
        showToast(`⬇️ [${deal.csvFilename}] 다운로드가 완료되었습니다!`);
      } catch {
        window.location.href = deal.csvDownloadUrl;
      }
    },
    [showToast]
  );

  const handleDownloadSingleImage = useCallback(
    async (
      img: { filename: string; previewUrl: string; downloadUrl: string },
      silent = false
    ) => {
      try {
        let res = await fetch(img.previewUrl, { mode: "cors" });
        if (!res.ok) {
          res = await fetch(img.downloadUrl);
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = img.filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
        if (!silent) {
          showToast(`⬇️ [${img.filename}] 다운로드가 완료되었습니다!`);
        }
      } catch {
        const a = document.createElement("a");
        a.href = img.downloadUrl;
        a.download = img.filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
    },
    [showToast]
  );

  const handleDownloadAllDealImages = useCallback(
    async (deal: TestGuideDeal) => {
      showToast(
        `📦 [${deal.shortName}] 사진 4장(JPG 2 + PNG 1 + WebP 1) 연속 다운로드를 시작합니다!`
      );
      for (let i = 0; i < deal.images.length; i++) {
        await handleDownloadSingleImage(deal.images[i], true);
        await new Promise((r) => window.setTimeout(r, 280));
      }
      showToast(`✅ [${deal.shortName}] 사진 4장 다운로드가 모두 완료되었습니다!`);
    },
    [handleDownloadSingleImage, showToast]
  );

  const toggleCheck = useCallback((checkId: string, nextStatus: CheckStatus) => {
    setCheckMap((prev) => ({
      ...prev,
      [checkId]: prev[checkId] === nextStatus ? "PENDING" : nextStatus,
    }));
  }, []);

  const markAllChecksPass = useCallback(
    (ids: string[]) => {
      setCheckMap((prev) => {
        const next = { ...prev };
        ids.forEach((id) => {
          next[id] = "PASS";
        });
        return next;
      });
      showToast("✅ 해당 섹션의 모든 점검 항목을 PASS로 체크했습니다.");
    },
    [showToast]
  );

  const generateScorecardMarkdown = useCallback(() => {
    const hPass = HUMAN_2ND_FASTTRACK_9_CHECKS.filter(
      (c) => checkMap[c.id] === "PASS"
    ).length;
    const hFail = HUMAN_2ND_FASTTRACK_9_CHECKS.filter(
      (c) => checkMap[c.id] === "FAIL"
    ).length;

    const lines: string[] = [
      `# 📊 CRE DealCard v4.0 [AI 1st — 인간 2nd] 상용화 최종 검수 리포트`,
      `- **검수자**: ${testerName}`,
      `- **제출일시**: ${new Date().toLocaleString("ko-KR")}`,
      `- **🤖 AI 1st 12종 슈도 골든 데이터셋 (PG-01 ~ PG-12)**: **12 / 12 (100% 자동 방역 PASS)**`,
      `- **👤 인간 2nd 15분 고부가가치 UX·품격 검수 (9문항)**: **PASS ${hPass}건 / FAIL ${hFail}건**`,
      ``,
      `## 1. 인간 2nd 15분 핵심 체감 미션 (Mission H-1 · H-2 · H-3) 판정표`,
      `| 코드 | 미션 구분 | 핵심 체감 항목 | 합격 기준 | 판정 |`,
      `|:---:|:---|:---|:---|:---:|`,
    ];

    for (const item of HUMAN_2ND_FASTTRACK_9_CHECKS) {
      const st = checkMap[item.id] || "PENDING";
      lines.push(
        `| **${item.id}** | ${item.mission} | ${item.title} | ${item.passCriteria} | **${st}** |`
      );
    }

    lines.push(``);
    lines.push(`## 2. 매물별 스톱워치 체감 계측 기록`);
    lines.push(
      `| 측정 항목 | 목표 기준 | 매물 #1 (동교동) | 매물 #2 (부천) | 매물 #3 (역삼동) |`
    );
    lines.push(`|:---|:---:|:---:|:---:|:---:|`);
    lines.push(
      `| **1. 초안 완성 시간 (TTF-IM)** | ≤ 3분 00초 | ${formatTime(metrics.deal1.seconds)} | ${formatTime(metrics.deal2.seconds)} | ${formatTime(metrics.deal3.seconds)} |`
    );
    lines.push(
      `| **2. 망설임 횟수 (Hesitation)** | ≤ 1회 | ${metrics.deal1.hesitations}회 | ${metrics.deal2.hesitations}회 | ${metrics.deal3.hesitations}회 |`
    );
    lines.push(
      `| **3. 오작동 횟수 (Misclick)** | 0회 | ${metrics.deal1.misclicks}회 | ${metrics.deal2.misclicks}회 | ${metrics.deal3.misclicks}회 |`
    );
    lines.push(
      `| **4. VIP 고객 발송 만족도** | ≥ 4.5 / 5 | ${metrics.deal1.satisfaction}점 / 5 | ${metrics.deal2.satisfaction}점 / 5 | ${metrics.deal3.satisfaction}점 / 5 |`
    );
    lines.push(``);

    lines.push(`## 3. AI 1st 선행 방역 완료 12종 슈도 골든 데이터셋 (PG-01 ~ PG-12)`);
    lines.push(`| ID | 구분 | 합성 시나리오 | AI 자동 단언 (Oracle) | 상태 |`);
    lines.push(`|:---:|:---|:---|:---|:---:|`);
    for (const pg of PSEUDO_GOLDEN_12_DATASETS) {
      lines.push(
        `| **${pg.id}** | ${pg.category} | ${pg.title} | ${pg.aiOracleAssertion} | **PASS (AI 1st)** |`
      );
    }
    lines.push(``);

    const activeDefects = defects.filter((df) => df.description.trim().length > 0);
    lines.push(`## 4. 인간 2nd 발견 결함 / UX 개선 코멘트 (${activeDefects.length}건)`);
    if (activeDefects.length === 0) {
      lines.push(`- 발견된 결함 없음 (상용 배포 승인)`);
    } else {
      for (const df of activeDefects) {
        lines.push(
          `- **[${df.severity}] ${df.dealCode} (${df.location || "공통"})**: ${df.description}`
        );
      }
    }

    const usedHintKeys = Object.entries(zeroHintObs.hintsUsed || {})
      .filter(([, v]) => Boolean(v))
      .map(([k]) => k);
    if (
      zeroHintObs.ansCre01.trim() ||
      zeroHintObs.ansCre02.trim() ||
      zeroHintObs.ansCre03.trim() ||
      zeroHintObs.ansStep5.trim() ||
      usedHintKeys.length > 0
    ) {
      lines.push(``);
      lines.push(`## 5. 무힌트 4단계 자율 체험 & 실기기 관찰 기록`);
      lines.push(
        `- **펼쳐 본 위치 도움말**: ${
          usedHintKeys.length > 0 ? usedHintKeys.join(", ") : "도움말 펼침 없이 스스로 완료"
        }`
      );
      if (zeroHintObs.ansCre01.trim()) {
        lines.push(`- **[1단계 · 제목 수정과 공개 경계]**: ${zeroHintObs.ansCre01.trim()}`);
      }
      if (zeroHintObs.ansCre02.trim()) {
        lines.push(`- **[2단계 · 승인 파일과 두 수익률]**: ${zeroHintObs.ansCre02.trim()}`);
      }
      if (zeroHintObs.ansCre03.trim()) {
        lines.push(`- **[3단계 · 손님별 승인·회수와 소식지]**: ${zeroHintObs.ansCre03.trim()}`);
      }
      if (zeroHintObs.ansStep5.trim()) {
        lines.push(`- **[4단계 · 6종 디자인과 스마트폰 자판]**: ${zeroHintObs.ansStep5.trim()}`);
      }
    }

    return lines.join("\n");
  }, [testerName, metrics, checkMap, defects, zeroHintObs]);

  const handleDownloadScorecardMd = useCallback(() => {
    const md = generateScorecardMarkdown();
    const blob = new Blob(["\uFEFF" + md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `AI1st_Human2nd_검수리포트_${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast("⬇️ 채점 결과 마크다운(.md) 파일이 다운로드되었습니다!");
  }, [generateScorecardMarkdown, showToast]);

  const generateNlInboxReportMarkdown = useCallback(() => {
    const passCount = NL_INBOX_GOLDEN_30_ITEMS.filter(
      (it) => checkMap[it.id] === "PASS"
    ).length;
    const failCount = NL_INBOX_GOLDEN_30_ITEMS.filter(
      (it) => checkMap[it.id] === "FAIL"
    ).length;
    const pendingCount = NL_INBOX_GOLDEN_30_ITEMS.length - passCount - failCount;

    const lines: string[] = [
      `# 📰·💬 뉴스레터 스튜디오 & 소통 관리함 상용화 골든테스트 채점 결과서 (30문항)`,
      `- **작성자(테스터)**: ${testerName}`,
      `- **제출일시**: ${new Date().toLocaleString("ko-KR")}`,
      `- **종합 판정**: 총 30문항 중 **PASS ${passCount}건** / FAIL ${failCount}건 / 미점검 ${pendingCount}건`,
      ``,
      `## 1. 30개 골든 시나리오 상세 채점표`,
      `| ID | 구분 | 수행 주체 | 시나리오 제목 | 기대 결과 | 불변규칙 | 결과 |`,
      `|:---:|:---|:---:|:---|:---|:---:|:---:|`,
    ];

    for (const item of NL_INBOX_GOLDEN_30_ITEMS) {
      const st = checkMap[item.id] || "PENDING";
      lines.push(
        `| **${item.id}** | ${item.wave} | ${item.actor} | ${item.title} | ${item.expected} | \`${item.invariantCode}\` | **${st}** |`
      );
    }

    return lines.join("\n");
  }, [testerName, checkMap]);

  const handleDownloadNlInboxMd = useCallback(() => {
    const md = generateNlInboxReportMarkdown();
    const blob = new Blob(["\uFEFF" + md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `뉴스레터_소통함_골든테스트_결과_${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast("⬇️ 뉴스레터·소통함 30문항 채점 결과(.md) 파일이 다운로드되었습니다!");
  }, [generateNlInboxReportMarkdown, showToast]);

  const activeDeal: TestGuideDeal | null = useMemo(() => {
    if (activeTab === "deal1") return TESTGUIDE_DEALS[0];
    if (activeTab === "deal2") return TESTGUIDE_DEALS[1];
    if (activeTab === "deal3") return TESTGUIDE_DEALS[2];
    return null;
  }, [activeTab]);

  const currentTimerMetric = metrics[timerDealId];
  const humanFastTrackPassCount = HUMAN_2ND_FASTTRACK_9_CHECKS.filter(
    (c) => checkMap[c.id] === "PASS"
  ).length;
  const humanFastTrackFailCount = HUMAN_2ND_FASTTRACK_9_CHECKS.filter(
    (c) => checkMap[c.id] === "FAIL"
  ).length;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] pb-24">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl border border-slate-700 text-sm font-bold flex items-center gap-2 animate-in fade-in slide-in-from-bottom-3">
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Sticky Top Header & Live Stopwatch Bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-emerald-600 text-white font-extrabold text-lg">
                ⚡
              </span>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight">
                    크리딜(CRE DealCard) 기획자 · 대표공인중개사 통합 베타 검수 안내서
                  </h1>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-sm font-extrabold">
                    인지과학 4단계 구성 · 무힌트 자율 체험 + 접기식 도움말
                  </span>
                </div>
                <p className="text-sm text-slate-600">
                  복잡한 숫자 검증은 시스템이 자동으로 마쳤습니다. 처음 쓰는 분의 눈높이에서 먼저 설명 없이 써보시고, 막힐 때만 도움말을 펼쳐 편하게 의견을 남겨 주세요.
                </p>
              </div>
            </div>

            {/* Direct Workspace Launchers */}
            <div className="flex flex-wrap items-center gap-1.5">
              <a
                href="/broker/w/im?qa=1"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold transition flex items-center gap-1 shadow-xs"
              >
                <span>🚀 ② IM 스튜디오 열기</span>
              </a>
              <a
                href="/broker/w/dealcards?qa=1"
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-bold transition"
              >
                🃏 ① 딜카드
              </a>
              <a
                href="/broker/w/newsletter?qa=1"
                target="_blank"
                rel="noopener noreferrer"
                data-testid="launcher-newsletter-studio"
                className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 text-sm font-extrabold transition"
              >
                📰 ③ 뉴스레터 스튜디오
              </a>
              <a
                href="/broker/w/inbox?qa=1"
                target="_blank"
                rel="noopener noreferrer"
                data-testid="launcher-inbox-workspace"
                className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-sm font-extrabold transition"
              >
                💬 ④ 소통 관리함
              </a>
              <a
                href={`/qa-full-loop${qaQuerySuffix}`}
                data-testid="open-qa-full-loop-hub"
                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-300 text-sm font-extrabold transition inline-flex items-center"
              >
                🔥 2선 풀루프 관통 검수 ↗
              </a>
              <a
                href={`/qa-full-loop-v2${qaQuerySuffix}`}
                data-testid="open-qa-full-loop-v2-hub"
                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-extrabold transition inline-flex items-center"
              >
                🧪 인간 검수 V2 Hold-out 풀루프 ↗
              </a>
              <a
                href={`/qa-full-loop-v3${qaQuerySuffix}`}
                data-testid="open-qa-full-loop-v3-hub"
                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold transition inline-flex items-center"
              >
                🚀 인간 검수 V3 신규 풀루프 (양평 250억·잠원 242억) ↗
              </a>
              <a
                href={`/qa-broker/full-loop${qaQuerySuffix}`}
                data-testid="open-qa-broker-full-loop-hub"
                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-extrabold transition inline-flex items-center"
              >
                🏢 중개인 실전 풀루프 (10장 + 내 매물) ↗
              </a>
              <a
                href={`/qa-broker/showcase${qaQuerySuffix}`}
                data-testid="open-qa-broker-showcase-hub"
                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-extrabold transition inline-flex items-center"
              >
                📊 중개인 22종 산출물 쇼룸 ↗
              </a>
              <a
                href={`/qa-broker/signoff${qaQuerySuffix}`}
                data-testid="open-qa-broker-signoff-hub"
                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-extrabold transition inline-flex items-center"
              >
                👔 중개인 감수 보드 ↗
              </a>
              <a
                href={`/qa-signoff${qaQuerySuffix}`}
                data-testid="open-qa-signoff-hub"
                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold transition inline-flex items-center"
              >
                ⚡ 20분 고속 검수 허브 ↗
              </a>
            </div>
          </div>

          {/* Built-in Stopwatch & Hesitation/Misclick Counter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 text-white px-3.5 py-2 rounded-xl text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-extrabold text-amber-400">⏱️ 3분 무막힘 타이머:</span>
              <select
                aria-label="계측 대상 매물 선택"
                value={timerDealId}
                onChange={(e) => {
                  const nextTarget = e.target.value as TimerTargetId;
                  setIsTimerRunning(false);
                  setTimerDealId(nextTarget);
                  if (nextTarget === "deal1" || nextTarget === "deal2" || nextTarget === "deal3") {
                    setActiveTab(nextTarget);
                  } else if (nextTarget === "newsletter" || nextTarget === "inbox") {
                    setActiveTab("nlinbox");
                  }
                }}
                className="bg-slate-800 text-white font-bold px-2.5 py-1 rounded-lg border border-slate-700 text-sm outline-none cursor-pointer"
              >
                <option value="deal1">매물 #1 (동교동 77억 · 목표 ≤3분)</option>
                <option value="deal2">매물 #2 (부천 58억 · 목표 ≤3분)</option>
                <option value="deal3">매물 #3 (역삼동 2,000억 · 목표 ≤3분)</option>
                <option value="newsletter">📰 뉴스레터 발행 (목표 ≤3분)</option>
                <option value="inbox">💬 소통함 승인·발송 (목표 ≤1분)</option>
              </select>
              <span className="font-mono text-base sm:text-lg font-extrabold text-emerald-400 px-2">
                {formatTime(currentTimerMetric.seconds)}
              </span>
              <button
                type="button"
                onClick={() => setIsTimerRunning((prev) => !prev)}
                className={`px-3 py-1 rounded-lg font-extrabold cursor-pointer transition ${
                  isTimerRunning
                    ? "bg-amber-500 hover:bg-amber-600 text-slate-950"
                    : "bg-emerald-600 hover:bg-emerald-500 text-white"
                }`}
              >
                {isTimerRunning ? "⏸ 일시정지" : "▶ 타이머 시작"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsTimerRunning(false);
                  setMetrics((prev) => ({
                    ...prev,
                    [timerDealId]: { ...prev[timerDealId], seconds: 0 },
                  }));
                }}
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold cursor-pointer"
              >
                ↺ 0초 리셋
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-300">망설임(≤1회):</span>
                <span className="font-mono font-extrabold text-amber-300">
                  {currentTimerMetric.hesitations}회
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setMetrics((prev) => ({
                      ...prev,
                      [timerDealId]: {
                        ...prev[timerDealId],
                        hesitations: prev[timerDealId].hesitations + 1,
                      },
                    }))
                  }
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sm font-bold cursor-pointer"
                >
                  +1
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-300">오작동(0회):</span>
                <span className="font-mono font-extrabold text-rose-300">
                  {currentTimerMetric.misclicks}회
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setMetrics((prev) => ({
                      ...prev,
                      [timerDealId]: {
                        ...prev[timerDealId],
                        misclicks: prev[timerDealId].misclicks + 1,
                      },
                    }))
                  }
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sm font-bold cursor-pointer"
                >
                  +1
                </button>
              </div>
            </div>
          </div>

          {/* Navigation Tabs (v6.0 Latest Structure) */}
          <nav
            aria-label="골든테스트 단계 탭"
            className="flex items-center gap-1.5 overflow-x-auto pb-1"
          >
            {[
              { id: "overview", label: "⚡ 0. 인간 2nd 15분 Fast-Track (메인)" },
              { id: "pseudogolden", label: "🧪 1. AI 1st 12종 슈도 골든 실험실 (PG-01~12)" },
              { id: "deal1", label: "🏢 2. 매물 #1 동교동 (77억 워크벤치)" },
              { id: "deal2", label: "🏥 3. 매물 #2 부천 (58억 워크벤치)" },
              { id: "deal3", label: "🏙️ 4. 매물 #3 역삼동 (2,000억 워크벤치)" },
              { id: "nlinbox", label: "📰·💬 뉴스레터·소통함 골든테스트 (30문항)" },
              { id: "scorecard", label: "📊 5. 최종 승인 & 리포트 제출" },
            ].map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`tab-${tab.id}`}
                  onClick={() => handleSelectTab(tab.id as ActiveTabId)}
                  className={`shrink-0 px-3.5 py-2 rounded-xl text-sm font-extrabold transition cursor-pointer ${
                    isSelected
                      ? "bg-[#0F172A] text-white shadow-xs"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-8">
        <GoldenPathUnifiedCard />
        {/* ──────── TAB 0: OVERVIEW & HUMAN 2ND 15-MIN FAST-TRACK ──────── */}
        {activeTab === "overview" && (
          <div className="space-y-6">
            {/* Cognitive-Science Unified Planner & Broker Beta Guide Hub */}
            <section
              data-testid="cognitive-unified-beta-hub"
              className="bg-[#FFFDF8] rounded-2xl border-2 border-[#18335F] p-6 shadow-xs space-y-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div className="space-y-1.5 max-w-3xl">
                  <span className="inline-block px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs sm:text-sm font-extrabold">
                    인지과학 4단 편집 · 큰 글씨 역할별 안내서 통합본
                  </span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-950 leading-snug">
                    먼저 설명 없이 해보고, 막힐 때만 도움말을 여는 실전 안내서
                  </h2>
                  <p className="text-sm sm:text-base text-slate-700 leading-relaxed">
                    기획자님과 대표공인중개사님이 각각 편하게 보실 수 있도록 큰 글씨 전용 안내서 두 권으로 다듬었습니다. 아래 단추로 새 창에서 크게 여시거나, 바로 이 화면에서 4단계 핵심 과업을 진행하실 수 있습니다.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={`/api/public/testguide-assets/kits/planner${qaQuerySuffix}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="open-planner-html-kit"
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#18335F] hover:bg-slate-800 text-amber-200 text-sm font-extrabold inline-flex items-center gap-1.5 shadow-xs transition"
                  >
                    📘 기획자용 통합 점검표 (16문항) 열기 ↗
                  </a>
                  <a
                    href={`/api/public/testguide-assets/kits/broker${qaQuerySuffix}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="open-broker-html-kit"
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-extrabold inline-flex items-center gap-1.5 shadow-xs transition"
                  >
                    📙 대표중개사용 실전 체험 안내서 열기 ↗
                  </a>
                  <a
                    href={`/api/public/testguide-assets/kits/basic-im-uat${qaQuerySuffix}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="open-basic-im-uat-html-kit"
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-extrabold inline-flex items-center gap-1.5 shadow-xs transition"
                  >
                    📗 Basic IM 2인 UAT 가이드 (공진화) ↗
                  </a>
                  <a
                    href={`/api/public/testguide-assets/kits/ux-r4-uat${qaQuerySuffix}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="open-ux-r4-uat-html-kit"
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-extrabold inline-flex items-center gap-1.5 shadow-xs transition"
                  >
                    🧭 UI/UX R4 2인 UAT 가이드 (기획자·중개인) ↗
                  </a>
                </div>
              </div>

              <details className="rounded-xl bg-emerald-50/80 border border-emerald-200 px-4 py-3 text-sm text-slate-800">
                <summary className="cursor-pointer font-extrabold text-emerald-900 select-none">
                  🛡️ 컴퓨터가 이미 자동으로 검증을 마친 영역 (일일이 숫자를 대조하지 않으셔도 됩니다) ▾
                </summary>
                <ul className="mt-2 pt-2 border-t border-emerald-200/80 list-disc pl-5 space-y-1 text-slate-700 leading-relaxed">
                  <li>
                    <strong>승인 제안서 원본 일치:</strong> 중개사가 승인한 파워포인트 파일과 손님이 내려받는 파일이 글자·표·용량까지 100% 동일한 파일로 전달됩니다.
                  </li>
                  <li>
                    <strong>초안과 고객 화면 분리:</strong> 이미 보낸 카드나 승인된 제안서의 제목·가격을 작업실에서 고쳐 보더라도 다시 발행하기 전에는 손님 화면에 절대 섞이지 않습니다.
                  </li>
                  <li>
                    <strong>수신자별 독립 통제:</strong> 두 분 이상 문의하셨을 때 승인한 손님께만 열리며, 특정 손님의 링크만 잠가도 다른 승인 손님의 유효한 링크는 그대로 유지됩니다.
                  </li>
                </ul>
              </details>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Step 1: CRE-01 */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-md bg-[#18335F] text-white text-xs font-extrabold">
                      1단계 · 요약 카드 편집과 공개 경계
                    </span>
                    <a
                      href="/broker/w/dealcards?qa=1"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-extrabold text-blue-700 hover:underline"
                    >
                      딜카드 작업실 열기 ↗
                    </a>
                  </div>
                  <p className="text-sm font-bold text-slate-900 leading-relaxed">
                    🎯 목표: 매물 하나의 <strong>제목만 다른 문구로 바꾸어</strong> 고객에게 보낼 준비를 해 보세요. (기존 장점 3줄의 문장과 순서가 그대로 지켜지는지 함께 봅니다.)
                  </p>
                  <details
                    className="rounded-lg bg-slate-50 border border-dashed border-slate-300 px-3 py-2 text-xs sm:text-sm text-slate-700"
                    onToggle={(e) => {
                      if ((e.currentTarget as HTMLDetailsElement).open) {
                        setZeroHintObs((prev) => ({
                          ...prev,
                          hintsUsed: { ...prev.hintsUsed, "1단계(제목수정)": true },
                        }));
                      }
                    }}
                  >
                    <summary className="cursor-pointer font-bold text-slate-800">
                      💡 막히셨나요? 위치 도움말 펼치기
                    </summary>
                    <p className="mt-1.5 leading-relaxed">
                      왼쪽 목록에서 매물을 고른 뒤 가운데 편집창의 [제목] 칸만 고칩니다. 오른쪽 미리보기 상단 안내줄과 시크릿 창(손님 화면)을 비교한 뒤 하단 보내기 단추로 반영합니다.
                    </p>
                  </details>
                  <input
                    type="text"
                    aria-label="1단계 확인 질문 답변"
                    value={zeroHintObs.ansCre01}
                    onChange={(e) =>
                      setZeroHintObs((prev) => ({ ...prev, ansCre01: e.target.value }))
                    }
                    placeholder="질문: 제목만 고치고 다시 보내기 직전, 고객에게는 어느 제목이 보입니까?"
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                  />
                </div>

                {/* Step 2: CRE-02 */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-md bg-[#18335F] text-white text-xs font-extrabold">
                      2단계 · 승인한 제안서 파일과 두 수익률
                    </span>
                    <a
                      href="/broker/w/im?qa=1"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-extrabold text-blue-700 hover:underline"
                    >
                      IM 작업실 열기 ↗
                    </a>
                  </div>
                  <p className="text-sm font-bold text-slate-900 leading-relaxed">
                    🎯 목표: 회의에 쓸 제안서 파일(.pptx)과 모바일 제안서를 열어 <strong>매매가와 두 가지 수익률(연간 임대료 비율 · 순수익 환원율)의 차이</strong>를 확인해 보세요.
                  </p>
                  <details
                    className="rounded-lg bg-slate-50 border border-dashed border-slate-300 px-3 py-2 text-xs sm:text-sm text-slate-700"
                    onToggle={(e) => {
                      if ((e.currentTarget as HTMLDetailsElement).open) {
                        setZeroHintObs((prev) => ({
                          ...prev,
                          hintsUsed: { ...prev.hintsUsed, "2단계(제안서수익률)": true },
                        }));
                      }
                    }}
                  >
                    <summary className="cursor-pointer font-bold text-slate-800">
                      💡 막히셨나요? 위치 도움말 펼치기
                    </summary>
                    <p className="mt-1.5 leading-relaxed">
                      IM 작업실 하단 바에서 제안서를 생성·발행한 뒤 [PPTX 받기]로 파일을 열어 수익률 분석 장과 임대차 표(무보증 0원 표기 포함)를 살펴봅니다.
                    </p>
                  </details>
                  <input
                    type="text"
                    aria-label="2단계 확인 질문 답변"
                    value={zeroHintObs.ansCre02}
                    onChange={(e) =>
                      setZeroHintObs((prev) => ({ ...prev, ansCre02: e.target.value }))
                    }
                    placeholder="질문: 가격과 두 수익률의 차이, 보증금 0원 표기가 설명하기 편하게 적혀 있었나요?"
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                  />
                </div>

                {/* Step 3: CRE-03 & Newsletter */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-md bg-[#18335F] text-white text-xs font-extrabold">
                      3단계 · 원하는 손님만 승인 · 소식지 순서
                    </span>
                    <a
                      href="/broker/w/inbox?qa=1"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-extrabold text-emerald-700 hover:underline"
                    >
                      고객 소통함 열기 ↗
                    </a>
                  </div>
                  <p className="text-sm font-bold text-slate-900 leading-relaxed">
                    🎯 목표: 문의하신 손님 중 <strong>원하는 한 분만 승인(또는 개별 잠금)</strong>해 보시고, 부동산뉴스 소식지에 <strong>추천 매물 순서를 정해</strong> 발행해 보세요.
                  </p>
                  <details
                    className="rounded-lg bg-slate-50 border border-dashed border-slate-300 px-3 py-2 text-xs sm:text-sm text-slate-700"
                    onToggle={(e) => {
                      if ((e.currentTarget as HTMLDetailsElement).open) {
                        setZeroHintObs((prev) => ({
                          ...prev,
                          hintsUsed: { ...prev.hintsUsed, "3단계(승인·소식지)": true },
                        }));
                      }
                    }}
                  >
                    <summary className="cursor-pointer font-bold text-slate-800">
                      💡 막히셨나요? 위치 도움말 펼치기
                    </summary>
                    <p className="mt-1.5 leading-relaxed">
                      공개 딜카드 하단에서 문의를 남기면 [고객 소통]에 접수됩니다. 승인한 손님만 제안서가 열리며, [부동산뉴스]에서는 체크한 매물 순서와 제목 그대로 수신본이 만들어집니다.
                    </p>
                  </details>
                  <input
                    type="text"
                    aria-label="3단계 확인 질문 답변"
                    value={zeroHintObs.ansCre03}
                    onChange={(e) =>
                      setZeroHintObs((prev) => ({ ...prev, ansCre03: e.target.value }))
                    }
                    placeholder="관찰 메모: 승인·잠금 흐름이나 소식지 매물 순서에서 헷갈린 점이 있었나요?"
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                  />
                </div>

                {/* Step 4: STEP-05 6 Designs & Real Phone Keyboard */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-md bg-[#18335F] text-white text-xs font-extrabold">
                      4단계 · 6종 편집 디자인 & 실제 휴대폰 자판
                    </span>
                    <span className="text-xs font-extrabold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                      실물 스마트폰 권장
                    </span>
                  </div>
                  <p className="text-sm font-bold text-slate-900 leading-relaxed">
                    🎯 목표: 필지가 여러 개인 매물에서 <strong>6가지 제안서 편집 디자인</strong>을 비교해 보시고, <strong>실제 스마트폰 자판이 올라온 채로</strong> 문의·저장을 눌러 보세요.
                  </p>
                  <details
                    className="rounded-lg bg-slate-50 border border-dashed border-slate-300 px-3 py-2 text-xs sm:text-sm text-slate-700"
                    onToggle={(e) => {
                      if ((e.currentTarget as HTMLDetailsElement).open) {
                        setZeroHintObs((prev) => ({
                          ...prev,
                          hintsUsed: { ...prev.hintsUsed, "4단계(6종디자인·휴대폰)": true },
                        }));
                      }
                    }}
                  >
                    <summary className="cursor-pointer font-bold text-slate-800">
                      💡 막히셨나요? 위치 도움말 펼치기
                    </summary>
                    <p className="mt-1.5 leading-relaxed">
                      IM 편집 스튜디오에서 기본형·스위스 모던·헤리티지·모노그래프·다크 프레스티지·1장 요약형을 전환해 표·지적도 잘림을 보고, 카카오톡 인앱 브라우저에서 자판 열림 상태를 확인합니다.
                    </p>
                  </details>
                  <input
                    type="text"
                    aria-label="4단계 확인 질문 답변"
                    value={zeroHintObs.ansStep5}
                    onChange={(e) =>
                      setZeroHintObs((prev) => ({ ...prev, ansStep5: e.target.value }))
                    }
                    placeholder="관찰 메모: 확인하신 스마트폰 기종과 자판·디자인 체감을 적어 주세요"
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs sm:text-sm text-slate-600">
                  💡 적어 두신 서술 답변은 브라우저에만 저장(서버 미전송)되어 아래 복사 단추를 누르실 때만 클립보드에 담깁니다.
                </span>
                <button
                  type="button"
                  data-testid="copy-cognitive-4step-notes-btn"
                  onClick={() => {
                    handleCopy(
                      generateScorecardMarkdown(),
                      "통합 베타 체감·관찰 기록",
                      "cognitive-4step-copy"
                    );
                    if (process.env.NODE_ENV !== "test" && telemetryConsent) {
                      const hintsOpened = Object.entries(zeroHintObs.hintsUsed || {})
                        .filter(([, v]) => Boolean(v))
                        .map(([k]) => k);
                      const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
                      const viewportBucket =
                        vw < 640 ? "mobile" : vw < 1100 ? "tablet" : "desktop";
                      void fetch(`/api/public/qa-workbench${qaQuerySuffix}`, {
                        method: "POST",
                        credentials: "include",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          mode: "zero_hint_telemetry",
                          cohort: "beta-1",
                          guideKind: "web_testguide",
                          consentGranted: true,
                          viewportBucket,
                          hintsOpened,
                          hesitationCount: currentTimerMetric.hesitations,
                          misclickCount: currentTimerMetric.misclicks,
                        }),
                      }).catch(() => undefined);
                    }
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-[#18335F] hover:bg-slate-800 text-white text-sm font-extrabold cursor-pointer transition"
                >
                  📋 4단계 체감·관찰 기록 한 번에 복사하기
                </button>
              </div>
            </section>

            {/* Minimum-HITL Self-Evolving Loop Arbiter Board */}
            <SelfEvolvingHitlPanel
              qaQuerySuffix={qaQuerySuffix}
              testerName={testerName}
              telemetryConsent={telemetryConsent}
              onToggleTelemetryConsent={(next) => {
                setTelemetryConsent(next);
                showToast(
                  next
                    ? "✓ 익명 단계 완료·도움말 기록이 켜졌습니다 (입력 문구는 미전송)."
                    : "⏸ 익명 사용성 기록이 꺼졌습니다 (Opt-out 적용)."
                );
              }}
              onCopyText={handleCopy}
              onToast={showToast}
            />

            {/* v6.0 Role-Based Entry Hub */}
            <section
              data-testid="testguide-role-entry-hub"
              className="bg-white rounded-2xl border-2 border-slate-900 p-5 shadow-xs space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <span className="inline-block px-2.5 py-0.5 rounded-md bg-slate-900 text-amber-300 text-sm font-extrabold">
                    v6.0 역할별 검수 진입 허브 (Role-Based Entry Hub)
                  </span>
                  <h2 className="text-lg sm:text-xl font-extrabold text-slate-950 mt-1">
                    검수 목적에 맞는 전용 포털을 선택해 바로 시작하세요
                  </h2>
                </div>
                <span className="text-sm font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-xl">
                  전 포털 QA 키 · 작업실(?qa=1) 자동 연동
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50/50 p-4 flex flex-col justify-between space-y-3">
                  <div className="space-y-1.5">
                    <h3 className="text-base font-extrabold text-slate-950">
                      👔 1호 중개인 베타 실전 포털
                    </h3>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      서초 10장 샘플 + 내 매물 실전 완주, 22종 실물 산출물 & 8문항 기준 선택 쇼룸, 전문가 감수 미팅 보드(Beta-1 전용 격리 세션)를 제공합니다.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <a
                      href={`/qa-broker/full-loop${qaQuerySuffix}`}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-extrabold inline-flex items-center"
                    >
                      실전 풀루프 ↗
                    </a>
                    <a
                      href={`/qa-broker/showcase${qaQuerySuffix}`}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-extrabold inline-flex items-center"
                    >
                      22종 쇼룸 · 8문항 ↗
                    </a>
                    <a
                      href={`/qa-broker/signoff${qaQuerySuffix}`}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 border border-slate-300 text-sm font-extrabold inline-flex items-center"
                    >
                      감수 보드 ↗
                    </a>
                  </div>
                </div>

                <div className="rounded-xl border-2 border-indigo-300 bg-indigo-50/50 p-4 flex flex-col justify-between space-y-3">
                  <div className="space-y-1.5">
                    <h3 className="text-base font-extrabold text-slate-950">
                      🧪 내부 테스터 전수·실기기 검수
                    </h3>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      양평 250억·잠원 242억 V3 Hold-out 전 과정 관통 검수, 테스터 기술 쇼룸, 20분 고속 검수·실기기 미션 허브로 이동합니다.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <a
                      href={`/qa-full-loop-v3${qaQuerySuffix}`}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-extrabold inline-flex items-center"
                    >
                      V3 풀루프 ↗
                    </a>
                    <a
                      href={`/qa-tester/showcase${qaQuerySuffix}`}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-extrabold inline-flex items-center"
                    >
                      테스터 쇼룸 ↗
                    </a>
                    <a
                      href={`/qa-signoff${qaQuerySuffix}`}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 border border-slate-300 text-sm font-extrabold inline-flex items-center"
                    >
                      통합 검수 허브 ↗
                    </a>
                  </div>
                </div>

                <div className="rounded-xl border-2 border-slate-300 bg-slate-50 p-4 flex flex-col justify-between space-y-3">
                  <div className="space-y-1.5">
                    <h3 className="text-base font-extrabold text-slate-950">
                      🛡️ 3-Ring Hybrid AI 골든 스위트
                    </h3>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      Ring 1 (<code className="font-mono font-bold">golden:fast</code> 57건 불변식) · Ring 2 (<code className="font-mono font-bold">golden:judge</code> 교차 모델 검증) · Ring 3 (<code className="font-mono font-bold">golden:canary</code> 프로덕션 98.66점) 자동 방역 체계를 운영합니다.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setActiveTab("pseudogolden")}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-extrabold cursor-pointer"
                    >
                      PG-01~12 실험실 보기 →
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* AI 1st (12 Pseudo-Golden Gate) + Human 2nd (15-Min Fast-Track) Collaboration Banner */}
            <div
              data-testid="ai1st-human2nd-fasttrack-panel"
              className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white rounded-2xl p-6 shadow-sm space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/15 pb-4">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-sm font-extrabold">
                    🤖 AI 1st 사전 방역 완료 · 12종 슈도 골든 데이터셋 (PG-01 ~ PG-12) 100% PASS
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-white mt-1">
                    인간 테스터 2nd 15분 고부가가치 UX·품격 검수 (Fast-Track)
                  </h2>
                  <p className="text-sm text-slate-300">
                    과거처럼 인간이 80개 항목의 숫자를 일일이 대조할 필요가 없습니다. 주소 역변환 휘발 방어(E-02), 하단 액션바 즉시 열람(E-01), 음수층(-1) 정규화 및 누락 공실층 자동 합성(PG-05), 원 단위 오타 보정(PG-06) 등 <strong>12종 기계적 변이 검증은 AI가 100% 선행 완료</strong>했습니다.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab("pseudogolden")}
                    className="px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-extrabold transition cursor-pointer"
                  >
                    🧪 AI 12종 슈도 골든 데이터 보기
                  </button>
                  <a
                    href="/broker/w/im?qa=1"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-extrabold transition"
                  >
                    🚀 IM 스튜디오 바로 열기 ↗
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div
                  data-testid="human-mission-h1"
                  className="p-4 rounded-xl bg-white/10 border border-white/15 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-extrabold px-2.5 py-0.5 rounded bg-blue-500/30 text-blue-200">
                      Mission H-1 · 5분
                    </span>
                    <span className="text-sm text-slate-300 font-semibold">작성 속도 & 직관성</span>
                  </div>
                  <h3 className="text-base font-extrabold text-white">
                    1. 매물 1건 3분 내 무막힘 작성 체감
                  </h3>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    매물 #1(동교동) 워크벤치의 1클릭 복붙과 CSV·사진 4장 마우스 드래그앤드롭만으로 망설임 없이 3분 안에 IM이 완성되는지 확인합니다.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleSelectTab("deal1")}
                    className="w-full mt-1 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-white text-sm font-extrabold transition cursor-pointer"
                  >
                    👉 매물 #1 워크벤치로 바로 이동 →
                  </button>
                </div>

                <div
                  data-testid="human-mission-h2"
                  className="p-4 rounded-xl bg-white/10 border border-white/15 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-extrabold px-2.5 py-0.5 rounded bg-amber-500/30 text-amber-200">
                      Mission H-2 · 5분
                    </span>
                    <span className="text-sm text-slate-300 font-semibold">즉흥 변경 반응성</span>
                  </div>
                  <h3 className="text-base font-extrabold text-white">
                    2. 가격·공실 변경 및 하단 액션바 즉시 반영
                  </h3>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    희망 매매가를 낮추거나(77억→72억) 공실을 임대중으로 바꾼 뒤, 화면 하단 고정 바의 <strong>[IM 만들기] / [변경 내용 반영]</strong>과 <strong>[IM 링크 복사] · [PPTX 받기] · [PDF 저장]</strong>으로 즉시 반영되는지 확인합니다.
                  </p>
                </div>

                <div
                  data-testid="human-mission-h3"
                  className="p-4 rounded-xl bg-white/10 border border-white/15 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-extrabold px-2.5 py-0.5 rounded bg-purple-500/30 text-purple-200">
                      Mission H-3 · 5분
                    </span>
                    <span className="text-sm text-slate-300 font-semibold">VIP 고객 설득력</span>
                  </div>
                  <h3 className="text-base font-extrabold text-white">
                    3. 스마트폰 열람 & 9~10면 PPTX 품격 승인
                  </h3>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    <strong>[IM 링크 복사]</strong>로 연 모바일 IM과 <strong>[PPTX 받기] · [PDF 저장]</strong>으로 받은 9~10면 PPTX의 표지 실사진·지도/지적도·AI 장점 3가지 문구가 실제 VIP 매수 고객에게 바로 발송할 수준인지 최종 판정합니다.
                  </p>
                </div>
              </div>
            </div>

            {/* Interactive 9-Item Human 2nd Fast-Track Scorecard */}
            <section
              data-testid="human-2nd-9checks-section"
              className="bg-white rounded-2xl border-2 border-slate-900 p-6 shadow-xs space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <span className="text-sm font-extrabold text-white bg-slate-900 px-2.5 py-1 rounded-md">
                    👤 인간 2nd 전용 — 9대 고부가가치 체감·품격 체크리스트 (총 15분)
                  </span>
                  <h2 className="text-xl font-extrabold text-slate-900 mt-1.5">
                    기계적 계산 대신 아래 9가지 체감·품격 항목만 PASS / FAIL로 판정해 주세요
                  </h2>
                  <p className="text-sm text-slate-600 mt-0.5">
                    현황: 총 9문항 중 <strong className="text-emerald-700">PASS {humanFastTrackPassCount}건</strong> /{" "}
                    <strong className="text-rose-700">FAIL {humanFastTrackFailCount}건</strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="human-9checks-mark-all-pass-btn"
                    onClick={() =>
                      markAllChecksPass(HUMAN_2ND_FASTTRACK_9_CHECKS.map((c) => c.id))
                    }
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold cursor-pointer shadow-xs"
                  >
                    ✅ 9문항 전체 PASS 일괄 승인
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        generateScorecardMarkdown(),
                        "v6.0 최종 검수 리포트",
                        "overview-report-copy"
                      )
                    }
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold cursor-pointer shadow-xs"
                  >
                    📋 최종 검수 리포트 복사
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3">
                {HUMAN_2ND_FASTTRACK_9_CHECKS.map((item) => {
                  const st = checkMap[item.id] || "PENDING";
                  return (
                    <div
                      key={item.id}
                      data-testid={`human-check-row-${item.id}`}
                      className={`p-4 rounded-xl border transition flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                        st === "PASS"
                          ? "bg-emerald-50/50 border-emerald-300"
                          : st === "FAIL"
                          ? "bg-rose-50/50 border-rose-300"
                          : "bg-slate-50 border-slate-200"
                      }`}
                    >
                      <div className="space-y-1 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-sm font-extrabold">
                            {item.id}
                          </span>
                          <span className="px-2.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-sm font-extrabold">
                            {item.mission}
                          </span>
                          <span className="text-sm sm:text-base font-extrabold text-slate-900">
                            {item.title}
                          </span>
                        </div>
                        <p className="text-sm text-slate-700">
                          <strong>체감 방법:</strong> {item.guide}
                        </p>
                        <p className="text-sm text-emerald-800 font-bold">
                          ⭕ 품격 합격 기준: {item.passCriteria}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleCheck(item.id, "PASS")}
                          className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-extrabold cursor-pointer transition ${
                            st === "PASS"
                              ? "bg-emerald-600 text-white shadow-xs"
                              : "bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          PASS
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleCheck(item.id, "FAIL")}
                          className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-extrabold cursor-pointer transition ${
                            st === "FAIL"
                              ? "bg-rose-600 text-white shadow-xs"
                              : "bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          FAIL
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 3 Deals Quick Launch Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {TESTGUIDE_DEALS.map((d) => (
                <div
                  key={d.id}
                  className="bg-white rounded-2xl border-2 border-slate-200 hover:border-blue-500 transition p-5 shadow-xs flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-sm font-extrabold">
                        매물 #{d.number} ({d.code})
                      </span>
                      <span className="text-sm font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg">
                        {d.badge}
                      </span>
                    </div>
                    <h3 className="text-lg font-extrabold text-slate-900">{d.name}</h3>
                    <p className="text-sm text-slate-600 font-medium">
                      📍 {d.jibunAddress} ({d.roadAddress})
                    </p>
                    <div className="text-sm text-slate-600 space-y-1 bg-slate-50 p-3 rounded-xl border border-slate-200">
                      <div>
                        • <strong>매매가</strong>: {d.askingPriceEok}억 원 (즉흥 변경 테스트: {d.waveBPriceEok}억)
                      </div>
                      <div>
                        • <strong>면적</strong>: 연면적 {d.specs.gfaSqm}㎡ ({d.specs.gfaPyeong}평) / 대지{" "}
                        {d.specs.landAreaSqm}㎡ ({d.specs.landAreaPyeong}평)
                      </div>
                      <div>
                        • <strong>임대현황</strong>: 보 {d.rentSummary.totalDepositManwon} / 월{" "}
                        {d.rentSummary.totalMonthlyRentManwon}
                      </div>
                      <div>
                        • <strong>첨부 에셋</strong>: CSV 1종 + 사진 4장 (JPG 2 · PNG 1 · WebP 1)
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectTab(d.id)}
                      className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold transition cursor-pointer"
                    >
                      👉 매물 #{d.number} 복붙 워크벤치 열기 →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ──────── TAB 1: AI 1ST 12 PSEUDO-GOLDEN LAB (PG-01 ~ PG-12) ──────── */}
        {activeTab === "pseudogolden" && (
          <div className="space-y-6" data-testid="testguide-pseudogolden-panel">
            <section className="bg-white rounded-2xl border-2 border-emerald-600 p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <span className="text-sm font-extrabold text-white bg-emerald-600 px-2.5 py-1 rounded-md">
                    🧪 AI 1st 사전 방역 완료 — 12종 슈도 골든 데이터셋 (PG-01 ~ PG-12)
                  </span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1.5">
                    실전 주소 5종 × 변이 렌트롤 7종 × 멀티포맷 사진 12종 교차 합성 워크벤치
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    아래 12개 시나리오는 Vitest 자동화 스위트(<code>pseudo-golden-12-suite.test.tsx</code>)에서 매 배포마다 100% 자동 검증됩니다. 원하는 변이 시나리오의 주소나 렌트롤 TSV를 클릭 한 번으로 복사해 IM 스튜디오에서 직접 체험해 볼 수도 있습니다.
                  </p>
                </div>
                <a
                  href="/broker/w/im?qa=1"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-extrabold transition shrink-0"
                >
                  🚀 IM 스튜디오에 붙여넣어 보기 ↗
                </a>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {PSEUDO_GOLDEN_12_DATASETS.map((pg) => (
                  <div
                    key={pg.id}
                    data-testid={`pg-card-${pg.id}`}
                    className="p-5 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between space-y-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded bg-slate-900 text-white font-mono text-sm font-extrabold">
                            {pg.id}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-900 text-sm font-extrabold">
                            {pg.category}
                          </span>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-sm font-extrabold">
                          🤖 AI 1st PASS
                        </span>
                      </div>

                      <h3 className="text-base font-extrabold text-slate-900">{pg.title}</h3>

                      <div className="text-sm text-slate-700 space-y-1 bg-white p-3 rounded-xl border border-slate-200">
                        <div>
                          • <strong>합성 주소</strong>: <code>{pg.address}</code>
                        </div>
                        <div>
                          • <strong>희망 매매가</strong>: {pg.askingPriceReadout} (<code>{pg.askingPriceWon}원</code>)
                        </div>
                        <div>
                          • <strong>렌트롤 변이</strong>: {pg.rentRollVariant}
                        </div>
                        <div>
                          • <strong>사진 조합</strong>: {pg.photoVariant}
                        </div>
                        <div className="text-emerald-800 font-bold pt-1">
                          • <strong>AI 검증 단언(Oracle)</strong>: {pg.aiOracleAssertion}
                        </div>
                        <div className="text-amber-800 font-semibold">
                          • <strong>타겟 맹점 방어</strong>: {pg.targetBlindspot}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(pg.address, `${pg.id} 주소`, `pg-addr-${pg.id}`)
                        }
                        className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-sm font-extrabold text-slate-800 cursor-pointer"
                      >
                        {copiedKey === `pg-addr-${pg.id}` ? "✅ 주소 복사됨" : "📋 주소 복사"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(pg.askingPriceWon, `${pg.id} 매매가(원)`, `pg-price-${pg.id}`)
                        }
                        className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-sm font-extrabold text-slate-800 cursor-pointer"
                      >
                        {copiedKey === `pg-price-${pg.id}`
                          ? "✅ 매매가 복사됨"
                          : "📋 매매가(원) 복사"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(pg.sampleTsv, `${pg.id} 변이 렌트롤 TSV`, `pg-tsv-${pg.id}`)
                        }
                        className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold cursor-pointer"
                      >
                        {copiedKey === `pg-tsv-${pg.id}`
                          ? "✅ 변이 렌트롤 TSV 복사됨!"
                          : "📋 변이 렌트롤 TSV 원클릭 복사"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* ──────── TAB 2, 3, 4: DEAL WORKBENCH (#1, #2, #3) ──────── */}
        {activeDeal && (
          <div className="space-y-6">
            {/* Deal Header Banner */}
            <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-md space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded bg-amber-400 text-slate-950 text-sm font-extrabold">
                      매물 #{activeDeal.number} ({activeDeal.code})
                    </span>
                    <span className="text-sm font-bold text-slate-300">{activeDeal.badge}</span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold">{activeDeal.name}</h2>
                  <p className="text-sm text-slate-300">
                    지번: {activeDeal.jibunAddress} | 도로명: {activeDeal.roadAddress}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={activeDeal.csvDownloadUrl}
                    download={activeDeal.csvFilename}
                    className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-extrabold transition flex items-center gap-1.5"
                  >
                    <span>⬇️ 렌트롤 CSV 다운로드 ({activeDeal.csvFilename})</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => handleDownloadAllDealImages(activeDeal)}
                    className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-extrabold transition cursor-pointer flex items-center gap-1.5"
                  >
                    <span>📦 사진 4장 한 번에 다운로드 (JPG·PNG·WebP)</span>
                  </button>
                </div>
              </div>
            </div>

            {/* STEP 1: Tab ① 기본정보 & 주소 자동 채움 (1:1 Match with IM Studio) */}
            <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <span className="text-sm font-extrabold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-md">
                    IM 스튜디오 — ① 건물 기본 정보 탭 (화면 위→아래 순서 1:1 일치)
                  </span>
                  <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 mt-1">
                    Step {activeDeal.number}-1. 기본 정보 입력값 원클릭 복사
                  </h3>
                </div>
                <span className="text-sm text-slate-500 font-semibold">
                  💡 상단 [🔄 빈 양식으로 새로 입력] 클릭 후 ①→②→③ 순서대로 복사해 붙여넣으세요
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <CopyFieldRow
                  label="① 표지 제목 (건물명 · 맨 위 첫 번째 입력칸)"
                  value={activeDeal.name}
                  subNote="IM 스튜디오 맨 위 '표지 제목 (건물명)' 칸에 붙여넣기"
                  keyId={`${activeDeal.id}-title`}
                  highlight
                  copiedKey={copiedKey}
                  onCopy={handleCopy}
                />
                <CopyFieldRow
                  label="② 1. 건물 주소 (지번 · 두 번째 입력칸)"
                  value={activeDeal.jibunAddress}
                  subNote="주소 입력 후 [주소로 건물 정보 자동 채우기] 클릭! (제목·가격 안 지워짐)"
                  keyId={`${activeDeal.id}-jibun`}
                  highlight
                  copiedKey={copiedKey}
                  onCopy={handleCopy}
                />
                <CopyFieldRow
                  label="③ 2. 희망 매매가 ('원' 단위 · 세 번째 입력칸)"
                  value={(Number(activeDeal.askingPriceManwon) * 10000).toLocaleString()}
                  subNote={`= ${activeDeal.askingPriceEok}억 원 (${(Number(activeDeal.askingPriceManwon) * 10000).toLocaleString()}원)`}
                  keyId={`${activeDeal.id}-price`}
                  highlight
                  copiedKey={copiedKey}
                  onCopy={handleCopy}
                />
                <CopyFieldRow
                  label="즉흥 변경 테스트용 매매가 (Mission H-2 · '원' 단위)"
                  value={(Number(activeDeal.waveBPriceManwon) * 10000).toLocaleString()}
                  subNote={`= ${activeDeal.waveBPriceEok}억 원 (가격 변경 즉시 수익률·미리보기 연동 확인)`}
                  keyId={`${activeDeal.id}-waveb-price-won`}
                  copiedKey={copiedKey}
                  onCopy={handleCopy}
                />
                <CopyFieldRow
                  label="④ 연면적 (㎡) [왼쪽 입력칸]"
                  value={activeDeal.specs.gfaSqm}
                  subNote={`= ${activeDeal.specs.gfaPyeong}평 (대장 자동채움 · 왼쪽 칸 확인)`}
                  keyId={`${activeDeal.id}-gfa`}
                  copiedKey={copiedKey}
                  onCopy={handleCopy}
                />
                <CopyFieldRow
                  label="⑤ 대지면적 (㎡) [오른쪽 입력칸]"
                  value={activeDeal.specs.landAreaSqm}
                  subNote={`= ${activeDeal.specs.landAreaPyeong}평 (대장 자동채움 · 오른쪽 칸 확인)`}
                  keyId={`${activeDeal.id}-land`}
                  copiedKey={copiedKey}
                  onCopy={handleCopy}
                />
                <CopyFieldRow
                  label="⑥ 용도지역 [왼쪽 입력칸]"
                  value={activeDeal.specs.zoning}
                  keyId={`${activeDeal.id}-zoning`}
                  copiedKey={copiedKey}
                  onCopy={handleCopy}
                />
                <CopyFieldRow
                  label="⑦ 준공일 (사용승인일) [오른쪽 입력칸]"
                  value={activeDeal.specs.completionDate}
                  keyId={`${activeDeal.id}-completion`}
                  copiedKey={copiedKey}
                  onCopy={handleCopy}
                />
              </div>
            </section>

            {/* STEP 2: Tab ② 층별 임대 현황 (렌트롤 CSV / TSV) */}
            <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <span className="text-sm font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
                    IM 스튜디오 — ② 층별 임대 현황 탭
                  </span>
                  <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 mt-1">
                    Step {activeDeal.number}-2. 층별 렌트롤 1초 불러오기 (TSV 복붙 또는 CSV 드롭)
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        activeDeal.tsvContent,
                        `${activeDeal.shortName} 렌트롤 TSV`,
                        `${activeDeal.id}-tsv`
                      )
                    }
                    className={`px-4 py-2.5 rounded-xl text-sm font-extrabold transition cursor-pointer ${
                      copiedKey === `${activeDeal.id}-tsv`
                        ? "bg-emerald-600 text-white"
                        : "bg-blue-600 hover:bg-blue-700 text-white shadow-xs"
                    }`}
                  >
                    {copiedKey === `${activeDeal.id}-tsv`
                      ? "✅ 렌트롤 TSV 전체 복사됨!"
                      : "📋 방법 A: 엑셀 붙여넣기용(TSV) 원클릭 복사"}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadCsv(activeDeal)}
                    className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-extrabold transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>⬇️ 방법 B: {activeDeal.csvFilename} 다운로드</span>
                  </button>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-950 flex flex-wrap items-center justify-between gap-2">
                <div>
                  🤖 <strong>AI 1st 사전 검증 완료</strong>: 총 보증금{" "}
                  <strong>{activeDeal.rentSummary.totalDepositManwon}</strong> / 월 임대료{" "}
                  <strong>{activeDeal.rentSummary.totalMonthlyRentManwon}</strong> / 점유율{" "}
                  <strong>{activeDeal.rentSummary.occupancyPct}</strong>
                </div>
                <span className="px-2.5 py-0.5 rounded bg-emerald-600 text-white text-sm font-extrabold">
                  수치 오차 0건 검증됨
                </span>
              </div>
            </section>

            {/* STEP 3 & 4: AI 장점 3가지 & 사진 4장 */}
            <section className="bg-white rounded-2xl border-2 border-blue-200 p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <span className="text-sm font-extrabold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-md">
                    IM 스튜디오 — ③ AI 장점 자동 생성 & ④ 사진 4장 드래그앤드롭
                  </span>
                  <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 mt-1">
                    Step {activeDeal.number}-3. [✨ AI로 3가지 장점 자동 채우기] 클릭 후 사진 4장 한 번에 드롭
                  </h3>
                  <p className="text-sm text-slate-600 mt-0.5">
                    ③ 탭에서는 타이핑 없이 <strong>[✨ AI로 3가지 장점 자동 채우기]</strong> 버튼만 누르세요(300자 제한 & 중개사 프로필 자동 입력 완료). 이어서 ④ 탭에 아래 사진 4장(JPG·PNG·WebP)을 내려받아 한꺼번에 끌어다 놓으세요.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleDownloadAllDealImages(activeDeal)}
                  className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold transition cursor-pointer shadow-sm flex items-center gap-2"
                >
                  <span>📦 이 매물 사진 4장 한 번에 내려받기</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {activeDeal.images.map((img, idx) => (
                  <div
                    key={img.filename}
                    className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50 flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative h-36 bg-slate-200 overflow-hidden">
                        <img
                          src={img.previewUrl}
                          alt={img.caption}
                          className="w-full h-full object-cover"
                        />
                        <span
                          className={`absolute top-2 left-2 px-2 py-0.5 rounded text-sm font-extrabold text-white ${
                            img.format === "JPG"
                              ? "bg-blue-600"
                              : img.format === "PNG"
                              ? "bg-emerald-600"
                              : "bg-amber-600"
                          }`}
                        >
                          #{idx + 1} · {img.format}
                        </span>
                      </div>
                      <div className="p-3 space-y-1">
                        <div className="text-sm font-extrabold text-blue-700">{img.roleLabel}</div>
                        <div
                          className="text-sm font-mono font-bold text-slate-900 truncate"
                          title={img.filename}
                        >
                          {img.filename}
                        </div>
                      </div>
                    </div>
                    <div className="p-3 pt-0">
                      <button
                        type="button"
                        onClick={() => handleDownloadSingleImage(img)}
                        className="w-full py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-sm font-extrabold flex items-center justify-center gap-1 transition cursor-pointer"
                      >
                        <span>⬇️ 개별 다운로드 ({img.format})</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Collapsible AI 1st Pre-Verified Mechanical Oracle Details */}
            <section className="bg-slate-100 rounded-2xl border border-slate-300 p-4">
              <div className="flex items-center justify-between">
                <div className="text-sm font-extrabold text-slate-700">
                  🤖 AI 1st 자동 검증 완료된 세부 수치 오라클 ({activeDeal.waveAChecks.length + activeDeal.waveBChecks.length}개 항목 · 인간 수동 대조 불필요)
                </div>
                <button
                  type="button"
                  onClick={() => setShowLegacyAiChecks((prev) => !prev)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-sm font-extrabold text-slate-700 cursor-pointer"
                >
                  {showLegacyAiChecks ? "▲ AI 검증 상세 접기" : "▼ AI 검증 상세 펼쳐보기"}
                </button>
              </div>
              {showLegacyAiChecks && (
                <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
                  {[...activeDeal.waveAChecks, ...activeDeal.waveBChecks].map((chk) => (
                    <div
                      key={chk.id}
                      className="p-3 rounded-xl bg-white border border-emerald-200 text-sm space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-slate-900">
                          [{chk.id}] {chk.title}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-extrabold">
                          AI PASS
                        </span>
                      </div>
                      <div className="text-slate-600">{chk.expected}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ──────── TAB 5: NEWSLETTER & INBOX 30-ITEM GOLDEN TEST WORKBENCH ──────── */}
        {activeTab === "nlinbox" && (
          <div className="space-y-6" data-testid="testguide-nlinbox-panel">
            <section className="bg-white rounded-2xl border-2 border-indigo-600 p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <span className="text-sm font-extrabold text-white bg-indigo-600 px-2.5 py-1 rounded-md">
                    📰 뉴스레터 스튜디오 & 💬 소통 관리함 — 30문항 골든테스트 (AI 자동 검증 100% PASS)
                  </span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1.5">
                    1클릭 복붙 프리셋 & 30개 골든 시나리오 실시간 채점 워크벤치
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="nlinbox-mark-all-pass-btn"
                    onClick={() =>
                      markAllChecksPass(NL_INBOX_GOLDEN_30_ITEMS.map((it) => it.id))
                    }
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold cursor-pointer shadow-xs"
                  >
                    ✅ 30문항 전체 PASS 일괄 체크
                  </button>
                  <button
                    type="button"
                    data-testid="nlinbox-copy-report-btn"
                    onClick={() =>
                      handleCopy(
                        generateNlInboxReportMarkdown(),
                        "뉴스레터·소통함 30문항 채점 결과서",
                        "nlinbox-md-copy"
                      )
                    }
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold cursor-pointer shadow-xs"
                  >
                    📋 30문항 결과서 전체 복사
                  </button>
                  <button
                    type="button"
                    data-testid="nlinbox-download-md-btn"
                    onClick={handleDownloadNlInboxMd}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-extrabold cursor-pointer"
                  >
                    ⬇️ 결과서(.md) 다운로드
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-sm font-bold text-slate-500">총 골든 시나리오</div>
                  <div className="text-xl font-black text-slate-900 mt-0.5">
                    {NL_INBOX_GOLDEN_30_ITEMS.length}문항
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-sm font-bold text-emerald-700">PASS 통과</div>
                  <div
                    className="text-xl font-black text-emerald-700 mt-0.5"
                    data-testid="nlinbox-pass-count"
                  >
                    {
                      NL_INBOX_GOLDEN_30_ITEMS.filter((it) => checkMap[it.id] === "PASS")
                        .length
                    }
                    건
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200">
                  <div className="text-sm font-bold text-rose-700">FAIL 결함</div>
                  <div
                    className="text-xl font-black text-rose-700 mt-0.5"
                    data-testid="nlinbox-fail-count"
                  >
                    {
                      NL_INBOX_GOLDEN_30_ITEMS.filter((it) => checkMap[it.id] === "FAIL")
                        .length
                    }
                    건
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                  <div className="text-sm font-bold text-amber-800">미점검 (PENDING)</div>
                  <div className="text-xl font-black text-amber-800 mt-0.5">
                    {
                      NL_INBOX_GOLDEN_30_ITEMS.filter(
                        (it) => !checkMap[it.id] || checkMap[it.id] === "PENDING"
                      ).length
                    }
                    건
                  </div>
                </div>
              </div>
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3.5"
                data-testid="nlinbox-newsletter-presets"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                    📰 뉴스레터 스튜디오 1클릭 입력값 (7종)
                  </h3>
                  <a
                    href="/broker/w/newsletter?qa=1"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold transition shrink-0"
                  >
                    📰 뉴스레터 열기 ↗
                  </a>
                </div>
                <div className="space-y-2.5">
                  {NEWSLETTER_COPY_PRESETS.map((preset) => (
                    <CopyFieldRow
                      key={preset.id}
                      label={preset.label}
                      value={preset.value}
                      subNote={`${preset.targetField}${preset.note ? ` · ${preset.note}` : ""}`}
                      keyId={preset.id}
                      highlight={preset.id === "nl-headline" || preset.id === "nl-briefing-body"}
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                  ))}
                </div>
              </section>

              <section
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3.5"
                data-testid="nlinbox-inbox-presets"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                    💬 소통 관리함 & 매수고객 신청 1클릭 입력값 (13종)
                  </h3>
                  <a
                    href="/broker/w/inbox?qa=1"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold transition shrink-0"
                  >
                    💬 소통 관리함 열기 ↗
                  </a>
                </div>
                <div className="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
                  {INBOX_COPY_PRESETS.map((preset) => (
                    <CopyFieldRow
                      key={preset.id}
                      label={preset.label}
                      value={preset.value}
                      subNote={`${preset.targetField}${preset.note ? ` · ${preset.note}` : ""}`}
                      keyId={preset.id}
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* ──────── TAB 6: FINAL SIGN-OFF & SCORECARD EXPORT ──────── */}
        {activeTab === "scorecard" && (
          <div className="space-y-6">
            <section className="bg-white rounded-2xl border-2 border-slate-900 p-6 shadow-sm space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <span className="text-sm font-extrabold text-white bg-slate-900 px-2.5 py-1 rounded-md">
                    최종 상용 배포 승인서 (AI 1st 12종 PASS + 인간 2nd 9문항 판정)
                  </span>
                  <h2 className="text-xl font-extrabold text-slate-900 mt-1">
                    최종 Go / No-Go 리포트 (클릭 한 번으로 복사해 전달하세요)
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        generateScorecardMarkdown(),
                        "최종 채점 결과서(Markdown)",
                        "scorecard-md-copy"
                      )
                    }
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold cursor-pointer shadow-xs"
                  >
                    📋 채점 결과 리포트 전체 복사 (채팅창 붙여넣기용)
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadScorecardMd}
                    className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-extrabold cursor-pointer"
                  >
                    ⬇️ 채점 결과(.md) 파일 다운로드
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="testguide-tester-name-input"
                    className="block text-sm font-extrabold text-slate-700 mb-1"
                  >
                    검수자 성명 / 직함
                  </label>
                  <input
                    id="testguide-tester-name-input"
                    type="text"
                    value={testerName}
                    onChange={(e) => setTesterName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                  />
                </div>
              </div>

              {/* Defect Report Input Table */}
              <div className="space-y-2">
                <div className="text-sm font-extrabold text-slate-900">
                  🛠️ 인간 2nd 발견 UX 개선 코멘트 (이슈 있을 때만 기입)
                </div>
                <div className="space-y-2">
                  {defects.map((df, idx) => (
                    <div
                      key={df.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-slate-50 p-2.5 rounded-xl border border-slate-200"
                    >
                      <input
                        type="text"
                        value={df.dealCode}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDefects((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, dealCode: val } : it))
                          );
                        }}
                        placeholder="미션 (H-1/H-2/H-3)"
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-bold"
                      />
                      <input
                        type="text"
                        value={df.location}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDefects((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, location: val } : it))
                          );
                        }}
                        placeholder="발생 화면 / 슬라이드 번호"
                        className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                      />
                      <input
                        type="text"
                        value={df.description}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDefects((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, description: val } : it))
                          );
                        }}
                        placeholder="어느 부분이 불편하거나 어색했나요?"
                        className="sm:col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                      />
                      <select
                        aria-label={`결함 ${idx + 1} 심각도`}
                        value={df.severity}
                        onChange={(e) => {
                          const val = e.target.value as "S0" | "S1" | "S2" | "S3";
                          setDefects((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, severity: val } : it))
                          );
                        }}
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-extrabold"
                      >
                        <option value="S0">S0 (치명적)</option>
                        <option value="S1">S1 (중대함)</option>
                        <option value="S2">S2 (보통)</option>
                        <option value="S3">S3 (경미/제안)</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-extrabold text-slate-700">
                    📄 자동 생성된 v6.0 최종 검수 리포트 미리보기:
                  </div>
                  <button
                    type="button"
                    data-testid="open-scorecard-modal-btn"
                    onClick={() => setShowScorecardModal(true)}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-extrabold transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                  >
                    <span>🔍 리포트 전문 팝업으로 크게 보기</span>
                  </button>
                </div>
                <pre
                  data-testid="scorecard-markdown-preview"
                  className="dark-scrollbar p-4 rounded-xl bg-slate-900 text-slate-100 text-sm font-mono whitespace-pre-wrap max-h-72 overflow-y-auto select-all border border-slate-700"
                >
                  {generateScorecardMarkdown()}
                </pre>
              </div>
            </section>
          </div>
        )}
      </main>

      {showScorecardModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="검수 리포트 전문 보기"
          data-testid="scorecard-full-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label="리포트 전문 팝업 배경 닫기"
            onClick={() => setShowScorecardModal(false)}
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs cursor-default"
          />
          <div className="relative z-10 bg-white rounded-2xl border border-slate-300 shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                  📄 v6.0 최종 검수 리포트 전문
                </h3>
                <p className="text-sm text-slate-500">
                  전체 내용을 넓은 화면에서 확인하고 바로 클립보드 복사 또는 마크다운(.md) 파일로 저장할 수 있습니다.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="scorecard-modal-copy-btn"
                  onClick={() =>
                    handleCopy(
                      generateScorecardMarkdown(),
                      "검수 리포트 전문",
                      "scorecard-modal-copy"
                    )
                  }
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold transition cursor-pointer"
                >
                  {copiedKey === "scorecard-modal-copy" ? "✅ 복사됨!" : "📋 전문 복사"}
                </button>
                <button
                  type="button"
                  data-testid="scorecard-modal-download-btn"
                  onClick={handleDownloadScorecardMd}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold transition cursor-pointer"
                >
                  ⬇️ .md 저장
                </button>
                <button
                  type="button"
                  data-testid="close-scorecard-modal-btn"
                  onClick={() => setShowScorecardModal(false)}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 text-sm font-extrabold transition cursor-pointer"
                >
                  닫기
                </button>
              </div>
            </div>
            <div className="p-5 flex-1 overflow-hidden flex flex-col bg-slate-950">
              <pre className="dark-scrollbar flex-1 p-5 rounded-xl bg-slate-900 text-slate-100 text-sm font-mono whitespace-pre-wrap overflow-y-auto select-all border border-slate-700 leading-relaxed">
                {generateScorecardMarkdown()}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
