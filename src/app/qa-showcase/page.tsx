"use client";

import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ShowcaseDeliverableViewer,
  type ShowcaseActiveContext,
  type ShowcaseScenarioBadge,
} from "@/components/qa-showcase/ShowcaseDeliverableViewer";
import { ShowcaseMultiAspectPanel } from "@/components/qa-showcase/ShowcaseMultiAspectPanel";
import { ShowcaseTriadSummaryDrawer } from "@/components/qa-showcase/ShowcaseTriadSummaryDrawer";
import {
  OUTPUT_SHOWCASE_SCENARIOS,
  QA_OUTPUT_SHOWCASE_WORKBENCH_ID,
  type ShowcaseCategory,
  type ShowcaseScenarioUnion,
} from "@/lib/qa/output-showcase-scenarios";
import {
  buildTriadComparisonReport,
  computeAspectMetrics,
  deriveRecommendedStatusFromScores,
  normalizeTriadCohort,
  resolveTriadReviewerId,
  resolveTriadReviewerMap,
  resolveTriadReviewerProfiles,
  type CopyCritiqueReasonCode,
  type ScenarioCopyBlock,
  type ShowcasePinItemV6,
  type ShowcaseVerdictRecordV6,
  type ShowcaseVerdictStatus,
  type TriadReviewerId,
} from "@/lib/qa/showcase-multi-critique-schema";
import {
  appendQaParamsToHref,
  buildQaAuthHeaders,
} from "@/lib/qa/qa-client-auth";

function readInitialVerdicts(
  storageKey: string
): Record<string, ShowcaseVerdictRecordV6> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ShowcaseVerdictRecordV6>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function readStoredReviewerName(storageKey: string): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(storageKey) || "";
  } catch {
    return "";
  }
}

function verdictBadgeMeta(
  record: ShowcaseVerdictRecordV6 | undefined,
  category: ShowcaseCategory,
  minimalBrokerMode = false
): ShowcaseScenarioBadge {
  const metrics = computeAspectMetrics(record, category);
  const status =
    record?.status || deriveRecommendedStatusFromScores(record, category);
  const avgSuffix =
    metrics.average !== null ? ` · ${metrics.average.toFixed(1)}` : "";

  if (status === "PASS") {
    return {
      label: `${minimalBrokerMode ? "발송 적합" : "적합 (PASS)"}${avgSuffix}`,
      chipClass: "bg-emerald-100 text-emerald-900 border-emerald-300",
    };
  }
  if (status === "NEEDS_POLISH") {
    return {
      label: `${minimalBrokerMode ? "다듬기 필요" : "손질 필요"}${avgSuffix}`,
      chipClass: "bg-amber-100 text-amber-900 border-amber-300",
    };
  }
  if (status === "FAIL") {
    return {
      label: `${minimalBrokerMode ? "보완 필요" : "수정 필수 (FAIL)"}${avgSuffix}`,
      chipClass: "bg-rose-100 text-rose-900 border-rose-300",
    };
  }
  return {
    label: minimalBrokerMode ? "미검토" : "미판정",
    chipClass: "bg-slate-100 text-slate-700 border-slate-300",
  };
}

function QaShowcasePageInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const cohortSlug = normalizeTriadCohort(searchParams?.get?.("cohort"));
  const triadProfiles = useMemo(
    () => resolveTriadReviewerProfiles(cohortSlug),
    [cohortSlug]
  );
  const triadMap = useMemo(
    () => resolveTriadReviewerMap(cohortSlug),
    [cohortSlug]
  );

  const initialReviewerId = resolveTriadReviewerId(
    searchParams?.get?.("reviewer")
  );
  const initialSummaryOpen = searchParams?.get?.("view") === "summary";
  const explicitMinimalParam = searchParams?.get?.("minimal");
  const explicitFullParam = searchParams?.get?.("full");

  const [reviewerId, setReviewerId] =
    useState<TriadReviewerId>(initialReviewerId);
  const activeProfile = triadMap[reviewerId];

  const minimalBrokerMode =
    reviewerId === "broker" &&
    !initialSummaryOpen &&
    explicitFullParam !== "1" &&
    (explicitMinimalParam === "1" ||
      (Boolean(cohortSlug) && explicitMinimalParam !== "0"));

  const [reviewerName, setReviewerName] = useState<string>(() =>
    readStoredReviewerName(triadMap[initialReviewerId].nameStorageKey)
  );
  const [serverLockedTesterName, setServerLockedTesterName] =
    useState<string>("");
  const [verdicts, setVerdicts] = useState<
    Record<string, ShowcaseVerdictRecordV6>
  >(() =>
    readInitialVerdicts(triadMap[initialReviewerId].storageKey)
  );

  const [triadOpen, setTriadOpen] = useState<boolean>(initialSummaryOpen);
  const [triadLoading, setTriadLoading] = useState<boolean>(false);
  const [triadRecordsByReviewer, setTriadRecordsByReviewer] = useState<
    Partial<Record<TriadReviewerId, Record<string, ShowcaseVerdictRecordV6>>>
  >({});
  const [triadReviewerNames, setTriadReviewerNames] = useState<
    Partial<Record<TriadReviewerId, string>>
  >({});
  const [allTriadPins, setAllTriadPins] = useState<ShowcasePinItemV6[]>([]);
  const [shareCopyToast, setShareCopyToast] = useState<string>("");

  const [syncMessage, setSyncMessage] = useState<string>("");
  const [submitMessage, setSubmitMessage] = useState<string>("");
  const [submittingAll, setSubmittingAll] = useState<boolean>(false);

  const [pinTargetLabel, setPinTargetLabel] = useState<string>("전체 화면");
  const [selectedReasonCode, setSelectedReasonCode] = useState<
    CopyCritiqueReasonCode | ""
  >("");
  const [originalText, setOriginalText] = useState<string>("");
  const [suggestedText, setSuggestedText] = useState<string>("");
  const [pinNote, setPinNote] = useState<string>("");
  const [pinSubmitting, setPinSubmitting] = useState<boolean>(false);
  const [pinFeedback, setPinFeedback] = useState<string>("");

  const pinNoteInputRef = useRef<HTMLTextAreaElement | null>(null);
  const suggestedInputRef = useRef<HTMLTextAreaElement | null>(null);
  const memoDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const loadTriadSnapshot = useCallback(async () => {
    setTriadLoading(true);
    const sidsParam = encodeURIComponent(
      triadProfiles.map((p) => p.sessionId).join(",")
    );
    const headers = buildQaAuthHeaders();
    try {
      const [sessionsRes, pinsRes] = await Promise.all([
        fetch(`/api/public/qa-workbench?mode=sessions&sessionIds=${sidsParam}`, {
          cache: "no-store",
          headers,
        }).catch(() => null),
        fetch(`/api/public/qa-workbench?mode=pins&sessionIds=${sidsParam}`, {
          cache: "no-store",
          headers,
        }).catch(() => null),
      ]);

      const nextByReviewer: Partial<
        Record<TriadReviewerId, Record<string, ShowcaseVerdictRecordV6>>
      > = {};
      const nextNames: Partial<Record<TriadReviewerId, string>> = {};

      for (const prof of triadProfiles) {
        const localFallback = readInitialVerdicts(prof.storageKey);
        if (Object.keys(localFallback).length > 0) {
          nextByReviewer[prof.id] = localFallback;
        }
        const localName = readStoredReviewerName(prof.nameStorageKey);
        if (localName) nextNames[prof.id] = localName;
      }

      if (sessionsRes?.ok) {
        const sJson = (await sessionsRes.json().catch(() => null)) as {
          ok?: boolean;
          sessions?: Record<
            string,
            {
              testerName?: string;
              records?: Record<string, ShowcaseVerdictRecordV6>;
            } | null
          >;
        } | null;
        if (sJson?.sessions && typeof sJson.sessions === "object") {
          for (const prof of triadProfiles) {
            const snap = sJson.sessions[prof.sessionId];
            if (snap?.records && typeof snap.records === "object") {
              nextByReviewer[prof.id] = {
                ...snap.records,
                ...(prof.id === reviewerId ? {} : nextByReviewer[prof.id] || {}),
              };
            }
            if (snap?.testerName?.trim()) {
              nextNames[prof.id] = snap.testerName.trim();
            }
          }
        }
      }

      if (pinsRes?.ok) {
        const pJson = (await pinsRes.json().catch(() => null)) as {
          ok?: boolean;
          pins?: ShowcasePinItemV6[];
        } | null;
        if (Array.isArray(pJson?.pins)) {
          setAllTriadPins(pJson.pins);
        }
      }

      setTriadRecordsByReviewer(nextByReviewer);
      setTriadReviewerNames(nextNames);
    } finally {
      setTriadLoading(false);
    }
  }, [reviewerId, triadProfiles]);

  // 활성 평가자 세션 초기 로드
  useEffect(() => {
    let cancelled = false;
    const localRecs = readInitialVerdicts(activeProfile.storageKey);
    const localName = readStoredReviewerName(activeProfile.nameStorageKey);
    setVerdicts(localRecs);
    setReviewerName(localName);
    setServerLockedTesterName("");
    setSyncMessage("");
    setSubmitMessage("");

    async function loadActiveReviewerSession() {
      try {
        const sessRes = await fetch(
          `/api/public/qa-workbench?sessionId=${encodeURIComponent(
            activeProfile.sessionId
          )}`,
          { cache: "no-store", headers: buildQaAuthHeaders() }
        );
        if (sessRes.ok) {
          const sessJson = (await sessRes.json()) as {
            found?: boolean;
            session?: {
              testerName?: string;
              records?: Record<string, ShowcaseVerdictRecordV6>;
            };
          };
          const recs = sessJson?.session?.records;
          if (!cancelled && sessJson?.found && recs && typeof recs === "object") {
            setVerdicts((prev) => ({ ...recs, ...prev }));
            const srvName = (sessJson.session?.testerName || "").trim();
            const isNamedHuman =
              Boolean(srvName) &&
              srvName !== activeProfile.label &&
              srvName !== activeProfile.shortLabel;
            if (isNamedHuman) {
              setServerLockedTesterName(srvName);
            }
            if (srvName && !localName) {
              setReviewerName(srvName);
            }
          }
        }
      } catch {
        // non-blocking offline fallback
      }
    }
    void loadActiveReviewerSession();
    void loadTriadSnapshot();

    return () => {
      cancelled = true;
    };
  }, [activeProfile.nameStorageKey, activeProfile.sessionId, activeProfile.storageKey, loadTriadSnapshot]);

  const handleSelectReviewer = useCallback(
    (nextId: TriadReviewerId) => {
      if (nextId === reviewerId) return;
      setReviewerId(nextId);
      try {
        if (typeof window !== "undefined") {
          const baseQs =
            window.location.search || searchParams?.toString?.() || "";
          const params = new URLSearchParams(baseQs);
          params.set("reviewer", nextId);
          window.history.replaceState(
            null,
            "",
            `${pathname || "/qa-showcase"}?${params.toString()}`
          );
        }
      } catch {
        // ignore history edge cases
      }
    },
    [pathname, reviewerId, searchParams]
  );

  const handleChangeReviewerName = useCallback(
    (nextName: string) => {
      setReviewerName(nextName);
      try {
        window.localStorage.setItem(activeProfile.nameStorageKey, nextName);
      } catch {
        // ignore
      }
    },
    [activeProfile.nameStorageKey]
  );

  const persistVerdicts = useCallback(
    async (
      nextVerdicts: Record<string, ShowcaseVerdictRecordV6>,
      mode: "sync" | "submit"
    ) => {
      try {
        window.localStorage.setItem(
          activeProfile.storageKey,
          JSON.stringify(nextVerdicts)
        );
      } catch {
        // ignore
      }

      setTriadRecordsByReviewer((prev) => ({
        ...prev,
        [reviewerId]: nextVerdicts,
      }));

      const trimmedLocalName = reviewerName.trim();
      const displayTesterName =
        serverLockedTesterName || trimmedLocalName || activeProfile.label;

      const res = await fetch("/api/public/qa-workbench", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...buildQaAuthHeaders(),
        },
        body: JSON.stringify({
          mode,
          workbenchId: QA_OUTPUT_SHOWCASE_WORKBENCH_ID,
          sessionId: activeProfile.sessionId,
          testerName: displayTesterName,
          testerOrg: `triad-v6-${reviewerId}`,
          records: nextVerdicts,
        }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return (await res.json()) as {
        ok?: boolean;
        summary?: { verdictLabel?: string; completedCount?: number };
      };
    },
    [activeProfile.label, activeProfile.sessionId, activeProfile.storageKey, reviewerId, reviewerName, serverLockedTesterName]
  );

  const handleSetVerdict = useCallback(
    async (
      caseId: string,
      status: ShowcaseVerdictStatus,
      category: ShowcaseCategory
    ) => {
      const prevRec = verdicts[caseId];
      const next: Record<string, ShowcaseVerdictRecordV6> = {
        ...verdicts,
        [caseId]: {
          ...prevRec,
          status,
          reviewerId,
          reviewerName: reviewerName.trim() || undefined,
          updatedAt: new Date().toISOString(),
        },
      };
      setVerdicts(next);
      const badgeText = verdictBadgeMeta(
        next[caseId],
        category,
        minimalBrokerMode
      ).label;
      setSyncMessage(`${caseId} 판정 '${badgeText}' 저장 중...`);
      try {
        const res = await persistVerdicts(next, "sync");
        setSyncMessage(
          res.summary?.verdictLabel
            ? `저장 완료 · ${res.summary.verdictLabel}`
            : `${caseId} 판정 '${badgeText}' 서버 동기화 완료`
        );
      } catch {
        setSyncMessage(`${caseId} 판정 '${badgeText}' 브라우저에 임시 저장됨`);
      }
    },
    [minimalBrokerMode, verdicts, reviewerId, reviewerName, persistVerdicts]
  );

  const handleSetAspectScore = useCallback(
    async (caseId: string, axisId: string, score: number) => {
      const prevRec = verdicts[caseId];
      const nextScores = {
        ...(prevRec?.aspectScores || {}),
        [axisId]: score,
      };
      const next: Record<string, ShowcaseVerdictRecordV6> = {
        ...verdicts,
        [caseId]: {
          ...prevRec,
          aspectScores: nextScores,
          reviewerId,
          reviewerName: reviewerName.trim() || undefined,
          updatedAt: new Date().toISOString(),
        },
      };
      setVerdicts(next);
      setSyncMessage(`${caseId} 다면 점수(${score}점) 저장 중...`);
      try {
        await persistVerdicts(next, "sync");
        setSyncMessage(`${caseId} 다면 품평 점수가 자동 저장되었습니다.`);
      } catch {
        setSyncMessage(`${caseId} 다면 품평 점수가 브라우저에 임시 저장됨`);
      }
    },
    [verdicts, reviewerId, reviewerName, persistVerdicts]
  );

  const handleChangeCaseMemo = useCallback(
    (caseId: string, memo: string) => {
      const prevRec = verdicts[caseId];
      const next: Record<string, ShowcaseVerdictRecordV6> = {
        ...verdicts,
        [caseId]: {
          ...prevRec,
          memo,
          reviewerId,
          reviewerName: reviewerName.trim() || undefined,
          updatedAt: new Date().toISOString(),
        },
      };
      setVerdicts(next);
      try {
        window.localStorage.setItem(
          activeProfile.storageKey,
          JSON.stringify(next)
        );
      } catch {
        // ignore
      }
      if (memoDebounceTimerRef.current) {
        clearTimeout(memoDebounceTimerRef.current);
      }
      memoDebounceTimerRef.current = setTimeout(() => {
        void persistVerdicts(next, "sync").catch(() => {});
      }, 650);
    },
    [activeProfile.storageKey, persistVerdicts, reviewerId, reviewerName, verdicts]
  );

  const handleSubmitAllVerdicts = useCallback(async () => {
    setSubmittingAll(true);
    setSubmitMessage("");
    try {
      const res = await persistVerdicts(verdicts, "submit");
      setSubmitMessage(
        res.summary?.verdictLabel
          ? `서버 최종 제출 완료 (${activeProfile.shortLabel}): ${res.summary.verdictLabel}`
          : `${activeProfile.shortLabel} 22종 품평을 서버에 최종 제출했습니다.`
      );
      void loadTriadSnapshot();
    } catch {
      setSubmitMessage(
        "서버 제출 중 네트워크 오류가 발생했습니다. 브라우저에 임시 보관 중입니다."
      );
    } finally {
      setSubmittingAll(false);
    }
  }, [activeProfile.shortLabel, loadTriadSnapshot, persistVerdicts, verdicts]);

  const handleScenarioChange = useCallback((scenario: ShowcaseScenarioUnion) => {
    setPinTargetLabel(`${scenario.id} · 전체 화면`);
    setPinFeedback("");
  }, []);

  const handleSlideAction = useCallback(
    (slideIndexZeroBased: number, scenario: ShowcaseScenarioUnion) => {
      const slideLabel = `${scenario.id} · 슬라이드 ${String(
        slideIndexZeroBased + 1
      ).padStart(2, "0")}`;
      setPinTargetLabel(slideLabel);
      setPinFeedback("");
      pinNoteInputRef.current?.focus();
    },
    []
  );

  const handlePickCopyBlock = useCallback(
    (block: ScenarioCopyBlock, scenario: ShowcaseScenarioUnion) => {
      setPinTargetLabel(`${scenario.id} · ${block.slotLabel}`);
      setOriginalText(block.text);
      setPinFeedback("");
      suggestedInputRef.current?.focus();
    },
    []
  );

  const handleSubmitPin = async (
    e: React.FormEvent,
    ctx: ShowcaseActiveContext
  ) => {
    e.preventDefault();
    const trimmedOrig = originalText.trim();
    const trimmedSuggested = suggestedText.trim();
    const trimmedNote = pinNote.trim();
    const resolvedNote = trimmedNote || trimmedSuggested;

    if (!resolvedNote) {
      setPinFeedback("수정 의견이나 대안 문구를 한 줄 이상 입력해 주세요.");
      return;
    }

    setPinSubmitting(true);
    setPinFeedback("");
    try {
      const workspace =
        ctx.activeCategory === "dealcard" ? "dealcards" : ctx.activeCategory;
      const isRedPen = Boolean(trimmedOrig || trimmedSuggested);
      const activePinTarget =
        pinTargetLabel === "전체 화면"
          ? `${ctx.activeScenario.id} · 전체 화면`
          : pinTargetLabel;

      const res = await fetch("/api/public/qa-workbench", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...buildQaAuthHeaders(),
        },
        body: JSON.stringify({
          mode: "pin",
          sessionId: activeProfile.sessionId,
          authorRole: activeProfile.pinAuthorRole,
          pinMode: isRedPen ? "redpen" : "issue",
          workspace,
          routePath: "/qa-showcase",
          targetSelector: `[data-testid="showcase-case-${ctx.activeScenario.id}"]`,
          targetLabel: activePinTarget,
          note: resolvedNote,
          severity: "major",
          fontScale: ctx.fontScale,
          buildSha: ctx.buildStamp.shortSha,
          builtAt: ctx.buildStamp.builtAt,
          originalText: trimmedOrig || undefined,
          suggestedText: trimmedSuggested || undefined,
          reasonCategory: selectedReasonCode || undefined,
          reviewerId,
          reviewerName: reviewerName.trim() || activeProfile.shortLabel,
          caseId: ctx.activeScenario.id,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        pin?: ShowcasePinItemV6;
      } | null;
      if (!res.ok || !json?.ok) {
        setPinFeedback(
          json?.error || "의견 저장 중 오류가 발생했습니다. 다시 시도해 주세요."
        );
        return;
      }

      if (json.pin) {
        setAllTriadPins((prev) => [
          json.pin!,
          ...prev.filter((p) => p.id !== json.pin!.id),
        ]);
      }
      setOriginalText("");
      setSuggestedText("");
      setPinNote("");
      setSelectedReasonCode("");
      setPinFeedback(
        "의견이 검수 허브 및 3인 비교 보드에 저장되었습니다."
      );
    } catch {
      setPinFeedback("네트워크 오류로 의견을 저장하지 못했습니다.");
    } finally {
      setPinSubmitting(false);
    }
  };

  const handleCopyReviewerShareUrl = async (targetRole: TriadReviewerId) => {
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://www.credeal.net";
    const cohortParam = cohortSlug
      ? `&cohort=${encodeURIComponent(cohortSlug)}`
      : "";
    const href = appendQaParamsToHref(
      `/qa-showcase?reviewer=${targetRole}${cohortParam}`,
      "master"
    );
    const fullUrl = href.startsWith("http") ? href : `${origin}${href}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setShareCopyToast(
        `${triadMap[targetRole].shortLabel} 전용 품평 링크를 복사했습니다.`
      );
      window.setTimeout(() => setShareCopyToast(""), 2600);
    } catch {
      setShareCopyToast(`직접 복사: ${fullUrl}`);
    }
  };

  const effectiveTriadRecords = useMemo(
    () => ({
      ...triadRecordsByReviewer,
      [reviewerId]: verdicts,
    }),
    [reviewerId, triadRecordsByReviewer, verdicts]
  );

  const effectiveTriadNames = useMemo(
    () => ({
      ...triadReviewerNames,
      ...(reviewerName.trim() ? { [reviewerId]: reviewerName.trim() } : {}),
    }),
    [reviewerId, reviewerName, triadReviewerNames]
  );

  const triadReport = useMemo(
    () =>
      buildTriadComparisonReport({
        recordsByReviewer: effectiveTriadRecords,
        reviewerNames: effectiveTriadNames,
        pins: allTriadPins,
      }),
    [allTriadPins, effectiveTriadNames, effectiveTriadRecords]
  );

  const decidedCount = useMemo(
    () =>
      OUTPUT_SHOWCASE_SCENARIOS.filter((s) => {
        const rec = verdicts[s.id];
        return Boolean(
          rec?.status || deriveRecommendedStatusFromScores(rec, s.category)
        );
      }).length,
    [verdicts]
  );
  const passCount = useMemo(
    () =>
      OUTPUT_SHOWCASE_SCENARIOS.filter(
        (s) =>
          (verdicts[s.id]?.status ||
            deriveRecommendedStatusFromScores(verdicts[s.id], s.category)) ===
          "PASS"
      ).length,
    [verdicts]
  );
  const polishCount = useMemo(
    () =>
      OUTPUT_SHOWCASE_SCENARIOS.filter(
        (s) =>
          (verdicts[s.id]?.status ||
            deriveRecommendedStatusFromScores(verdicts[s.id], s.category)) ===
          "NEEDS_POLISH"
      ).length,
    [verdicts]
  );
  const failCount = useMemo(
    () =>
      OUTPUT_SHOWCASE_SCENARIOS.filter(
        (s) =>
          (verdicts[s.id]?.status ||
            deriveRecommendedStatusFromScores(verdicts[s.id], s.category)) ===
          "FAIL"
      ).length,
    [verdicts]
  );

  const getScenarioBadge = useCallback(
    (scenario: ShowcaseScenarioUnion) =>
      verdictBadgeMeta(
        verdicts[scenario.id],
        scenario.category,
        minimalBrokerMode
      ),
    [minimalBrokerMode, verdicts]
  );

  const handleJumpToScenarioFromTriad = useCallback(
    (caseId: string, category: ShowcaseCategory) => {
      const tabBtn = document.querySelector(
        `[data-testid="showcase-tab-${category}"]`
      ) as HTMLButtonElement | null;
      tabBtn?.click();
      window.setTimeout(() => {
        const caseBtn = document.querySelector(
          `[data-testid="showcase-case-${caseId}"]`
        ) as HTMLButtonElement | null;
        caseBtn?.click();
      }, 60);
    },
    []
  );

  const signoffHref = minimalBrokerMode
    ? `/qa-broker/signoff?compact=1${
        cohortSlug ? `&cohort=${encodeURIComponent(cohortSlug)}` : ""
      }`
    : "/qa-signoff";

  return (
    <ShowcaseDeliverableViewer
      portalRole="master"
      minimalBrokerMode={minimalBrokerMode}
      eyebrowLabel={
        minimalBrokerMode
          ? "CRE DealCard · 산출물 쇼룸"
          : "CRE DealCard · v6.0 3인 다면 품평 쇼룸 (기획자 2 + 중개인 1)"
      }
      headingTitle={
        minimalBrokerMode
          ? "부동산뉴스 · 딜카드 · 투자제안서(IM) 22종"
          : "뉴스레터 · 딜카드 · IM 22종 산출물 & 카피 다면 품평"
      }
      backHref={signoffHref}
      backLabel={
        minimalBrokerMode
          ? "마무리 평가표로 이동 →"
          : "← QA 검수 허브(/qa-signoff)로 돌아가기"
      }
      summaryBadgeText={
        minimalBrokerMode
          ? `검토 진행: ${decidedCount} / 22`
          : `${activeProfile.shortLabel}: ${decidedCount} / 22 평가 (PASS ${passCount} · 손질 ${polishCount} · FAIL ${failCount})`
      }
      oracleHeadingLabel="핵심 확인 포인트 (Oracle Checkpoints)"
      slideActionLabel="✏️ 이 슬라이드 의견"
      renderTopBanner={() =>
        minimalBrokerMode ? (
          <section
            data-testid="showcase-minimal-broker-bar"
            className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
          >
            <p className="text-[14px] text-slate-700">
              고객에게 실제로 전달되는 화면입니다. 자유롭게 살펴보신 뒤 화면 하단에 점수와 의견만 편하게 남겨 주세요.
            </p>
            <div className="flex items-center gap-2">
              <label
                htmlFor="minimal-broker-name-input"
                className="text-[13px] font-bold text-slate-600 whitespace-nowrap"
              >
                검토자 성함
              </label>
              <input
                id="minimal-broker-name-input"
                type="text"
                data-testid="showcase-reviewer-name-input"
                value={reviewerName}
                onChange={(e) => handleChangeReviewerName(e.target.value)}
                placeholder="예: 서교석 대표"
                className="min-h-[36px] w-40 rounded-lg border border-slate-300 bg-slate-50 px-3 text-[14px] font-semibold text-slate-900"
              />
            </div>
          </section>
        ) : (
        <div className="space-y-3">
          <section
            data-testid="showcase-triad-reviewer-bar"
            className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[14px] font-extrabold text-slate-700 mr-1">
                  현재 평가자 선택:
                </span>
                {triadProfiles.map((prof) => {
                  const isActive = prof.id === reviewerId;
                  const completed = triadReport.reviewerCompletedCounts[prof.id];
                  return (
                    <button
                      key={prof.id}
                      type="button"
                      data-testid={`showcase-reviewer-tab-${prof.id}`}
                      aria-pressed={isActive}
                      onClick={() => handleSelectReviewer(prof.id)}
                      className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-[14px] font-extrabold transition-colors cursor-pointer ${
                        isActive ? prof.chipActiveClass : prof.chipIdleClass
                      }`}
                    >
                      {prof.badgeEmoji} {prof.label} ({completed}/22)
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="showcase-open-triad-summary-btn"
                  onClick={() => {
                    const nextOpen = !triadOpen;
                    setTriadOpen(nextOpen);
                    if (nextOpen) void loadTriadSnapshot();
                  }}
                  className="min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 px-4 text-[14px] font-extrabold text-white cursor-pointer"
                >
                  📊 3인 비교·합의 보드 {triadOpen ? "접기" : "열기"} (P0{" "}
                  {triadReport.countsByTier.P0_BROKER_VETO_OR_FAIL}건)
                </button>
                <Link
                  href={appendQaParamsToHref("/qa-tester/showcase", "master")}
                  className="min-h-[44px] inline-flex items-center rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3 text-[13px] font-bold text-slate-800"
                >
                  🧪 기술체크 뷰
                </Link>
                <Link
                  href={appendQaParamsToHref("/qa-broker/showcase", "master")}
                  className="min-h-[44px] inline-flex items-center rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3 text-[13px] font-bold text-slate-800"
                >
                  👔 중개인 전용 뷰
                </Link>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5">
              <div className="space-y-0.5 max-w-3xl">
                <p className="text-[14px] font-extrabold text-slate-900">
                  {activeProfile.badgeEmoji} {activeProfile.label} 집중 체크 가이드 —{" "}
                  <span className="font-semibold text-slate-700">
                    {activeProfile.roleSubtitle}
                  </span>
                </p>
                <p className="text-[13px] text-slate-700">
                  {activeProfile.focusGuide}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  data-testid="showcase-reviewer-name-input"
                  value={reviewerName}
                  onChange={(e) => handleChangeReviewerName(e.target.value)}
                  placeholder={`${activeProfile.shortLabel} 성함 (선택)`}
                  className="min-h-[40px] w-44 rounded-lg border border-slate-300 bg-white px-3 text-[14px] font-semibold text-slate-900"
                />
                <button
                  type="button"
                  data-testid="showcase-copy-role-link-btn"
                  onClick={() => void handleCopyReviewerShareUrl(reviewerId)}
                  className="min-h-[40px] rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 px-3 text-[13px] font-extrabold text-indigo-950 cursor-pointer"
                >
                  🔗 {activeProfile.shortLabel} 접속링크 복사
                </button>
              </div>
            </div>

            {serverLockedTesterName &&
            reviewerName.trim() &&
            reviewerName.trim() !== serverLockedTesterName ? (
              <p
                data-testid="showcase-reviewer-lock-warning"
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] font-bold text-amber-950"
              >
                ⚠ 현재 {activeProfile.shortLabel} 슬롯에는 이미 「{serverLockedTesterName}」 님의 평가가 기록되어 있어 성함 덮어쓰기가 보호됩니다. 다른 역할이시라면 상단 본인 탭을 선택해 주세요.
              </p>
            ) : null}
            {shareCopyToast ? (
              <p className="text-[13px] font-bold text-emerald-800">
                {shareCopyToast}
              </p>
            ) : null}
          </section>

          <ShowcaseTriadSummaryDrawer
            open={triadOpen}
            onClose={() => setTriadOpen(false)}
            report={triadReport}
            pins={allTriadPins}
            loading={triadLoading}
            onRefresh={() => void loadTriadSnapshot()}
            onJumpToScenario={handleJumpToScenarioFromTriad}
          />
        </div>
      )}
      getScenarioBadge={getScenarioBadge}
      onScenarioChange={handleScenarioChange}
      onSlideAction={handleSlideAction}
      renderBottomPanel={(ctx) => {
        const activePinTarget =
          pinTargetLabel === "전체 화면"
            ? `${ctx.activeScenario.id} · 전체 화면`
            : pinTargetLabel;
        const casePins = allTriadPins.filter(
          (p) =>
            p.caseId === ctx.activeScenario.id ||
            (p.targetLabel || "").startsWith(`${ctx.activeScenario.id} `)
        );

        return (
          <ShowcaseMultiAspectPanel
            ctx={ctx}
            reviewer={activeProfile}
            reviewerName={reviewerName}
            record={verdicts[ctx.activeScenario.id]}
            casePins={casePins}
            activePinTarget={activePinTarget}
            selectedReasonCode={selectedReasonCode}
            onSelectReasonCode={setSelectedReasonCode}
            originalText={originalText}
            onChangeOriginalText={setOriginalText}
            suggestedText={suggestedText}
            onChangeSuggestedText={setSuggestedText}
            pinNote={pinNote}
            onChangePinNote={setPinNote}
            pinSubmitting={pinSubmitting}
            pinFeedback={pinFeedback}
            onResetPinTarget={() =>
              setPinTargetLabel(`${ctx.activeScenario.id} · 전체 화면`)
            }
            onPickCopyBlock={(block) =>
              handlePickCopyBlock(block, ctx.activeScenario)
            }
            onSubmitPin={(e) => void handleSubmitPin(e, ctx)}
            onSetAspectScore={(axisId, score) =>
              void handleSetAspectScore(ctx.activeScenario.id, axisId, score)
            }
            onChangeCaseMemo={(memo) =>
              handleChangeCaseMemo(ctx.activeScenario.id, memo)
            }
            onSetVerdict={(status) =>
              void handleSetVerdict(
                ctx.activeScenario.id,
                status,
                ctx.activeCategory
              )
            }
            onSubmitAllVerdicts={() => void handleSubmitAllVerdicts()}
            submittingAll={submittingAll}
            syncMessage={syncMessage}
            submitMessage={submitMessage}
            minimalBrokerMode={minimalBrokerMode}
            pinNoteInputRef={pinNoteInputRef}
            suggestedInputRef={suggestedInputRef}
          />
        );
      }}
    />
  );
}

export default function QaShowcasePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 text-base font-bold text-slate-700">
          산출물·카피 다면 품평 쇼룸을 불러오는 중입니다…
        </div>
      }
    >
      <QaShowcasePageInner />
    </Suspense>
  );
}
