"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  COUNCIL_WEIGHTS_SHA256,
  buildCouncilTruthSet,
  buildFixtureCouncilRawReplies,
  compileCouncilConsensus,
  evaluateCouncilAgainstHumanTruth,
  updateCouncilWeightsBounded,
  FRONTIER_COUNCIL_WEIGHTS,
  type BuilderOption,
  type CompactCouncilVerdict,
  type CouncilMetaEvaluation,
  type FrontierCouncilReport,
  type FrontierProvider,
  type WeightUpdateResult,
} from "@/lib/qa/frontier-council";
import { P_SCORE_CONFIG_SHA256 } from "@/lib/qa/p-score-ssot";
import { setStoredQaAccessKey } from "@/lib/qa/qa-client-auth";
import {
  buildBuiltInEvolutionSeedEvents,
  synthesizeSelfEvolvingLoopReport,
  type SelfEvolvingLoopReport,
} from "@/lib/qa/self-evolving-loop";
import { CouncilStepFeedIn } from "./_components/CouncilStepFeedIn";
import { CouncilStepMeta } from "./_components/CouncilStepMeta";
import { CouncilStepPack } from "./_components/CouncilStepPack";
import { CouncilStepTriage } from "./_components/CouncilStepTriage";

const COUNCIL_DRAFT_STORAGE_KEY = "cre_frontier_council_feed_v1";

type CouncilStepTab = "pack" | "feedin" | "triage" | "meta";

export default function QaCouncilPage() {
  const [activeTab, setActiveTab] = useState<CouncilStepTab>("feedin");
  const [qaQuerySuffix, setQaQuerySuffix] = useState("");
  const [canPreviewServer, setCanPreviewServer] = useState(true);
  const [canCommitMaster, setCanCommitMaster] = useState(false);
  const [keyRoleLabel, setKeyRoleLabel] = useState<string>("checking");

  const [rawFeed, setRawFeed] = useState<Record<FrontierProvider, string>>({
    claude: "",
    chatgpt: "",
    gemini: "",
  });
  const [builderOption, setBuilderOption] = useState<BuilderOption>("none");
  const [snapshotCouncil, setSnapshotCouncil] = useState<FrontierCouncilReport | null>(null);
  const [serverLoopReport, setServerLoopReport] = useState<SelfEvolvingLoopReport | null>(null);
  const [metaState, setMetaState] = useState<{
    evaluation: CouncilMetaEvaluation;
    weightUpdate: WeightUpdateResult;
  } | null>(null);

  const [isBusy, setIsBusy] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 2600);
  }, []);

  const handleCopy = useCallback(
    async (text: string, label: string, keyId: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedKey(keyId);
        showToast(`✅ [${label}] 클립보드에 복사되었습니다!`);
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
    [showToast],
  );

  // Load qaKey from window.location.search (explicit role storage avoiding resolveQaPortalRole ambiguity) + localStorage draft
  useEffect(() => {
    let suffix = "";
    try {
      const sp = new URLSearchParams(window.location.search);
      const qk = (sp.get("qaKey") || sp.get("key") || sp.get("passcode") || "").trim();
      if (qk) {
        setStoredQaAccessKey(qk, "master");
        suffix = `?qaKey=${encodeURIComponent(qk)}`;
        setQaQuerySuffix(suffix);
      }
    } catch {
      // ignore
    }

    try {
      const saved = window.localStorage.getItem(COUNCIL_DRAFT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          rawFeed?: Partial<Record<FrontierProvider, string>>;
          builderOption?: BuilderOption;
        };
        if (parsed.rawFeed) {
          setRawFeed((prev) => ({
            claude: parsed.rawFeed?.claude ?? prev.claude,
            chatgpt: parsed.rawFeed?.chatgpt ?? prev.chatgpt,
            gemini: parsed.rawFeed?.gemini ?? prev.gemini,
          }));
        }
        if (parsed.builderOption) {
          setBuilderOption(parsed.builderOption);
        }
      }
    } catch {
      // ignore
    }

    if (process.env.NODE_ENV === "test") return;

    void (async () => {
      try {
        const sep = suffix ? `&${suffix.slice(1)}` : "";
        const res = await fetch(`/api/public/qa-council?mode=status&cohort=beta-1${sep}`, {
          credentials: "include",
        });
        if (!res.ok) return;
        const json = await res.json();
        setCanPreviewServer(Boolean(json.canPreview));
        setCanCommitMaster(Boolean(json.canCommit));
        setKeyRoleLabel(String(json.keyRole || "none"));
        if (json.snapshotReport) {
          setSnapshotCouncil(json.snapshotReport as FrontierCouncilReport);
        }
      } catch {
        // offline fallback
      }
    })();
  }, []);

  // Persist Feed-In draft to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(
        COUNCIL_DRAFT_STORAGE_KEY,
        JSON.stringify({ rawFeed, builderOption }),
      );
    } catch {
      // ignore
    }
  }, [rawFeed, builderOption]);

  const hasLiveFeedText = Boolean(
    rawFeed.claude.trim() || rawFeed.chatgpt.trim() || rawFeed.gemini.trim(),
  );

  const liveCompiledReport = useMemo(() => {
    return compileCouncilConsensus({
      rawReplies: rawFeed,
      builderProvider: builderOption,
      mode: "webapp_feed",
      nowIso: "2026-12-06T00:00:00.000Z",
    });
  }, [rawFeed, builderOption]);

  const activeReport = hasLiveFeedText
    ? liveCompiledReport
    : snapshotCouncil ?? liveCompiledReport;

  const clientPreviewLoopReport = useMemo(() => {
    const seed = buildBuiltInEvolutionSeedEvents("beta-1");
    if (activeReport.consensusClusters.length === 0) {
      return synthesizeSelfEvolvingLoopReport({ events: seed, cohort: "beta-1" });
    }
    const syntheticVerdict: CompactCouncilVerdict = {
      schemaVersion: "cre-council-verdict/1.0",
      verdictId: "client-live-preview",
      cohort: "beta-1",
      committedAt: activeReport.generatedAtIso,
      committedByRole: "master",
      rationaleNote: "client preview",
      packId: activeReport.packId,
      policySha256: activeReport.policySha256,
      weightsSha256: activeReport.weightsSha256,
      builderExcluded: activeReport.builderExcluded,
      eligibleCriticsCount: activeReport.eligibleCriticsCount,
      requiredQuorum: activeReport.requiredQuorum,
      disqualifiedProviders: activeReport.totals.disqualifiedProviders,
      rejectedUnanchored: activeReport.totals.rejectedUnanchored,
      rejectedNumeric: activeReport.totals.rejectedNumeric,
      minorityCount: activeReport.totals.minorityCount,
      consensusClusters: activeReport.consensusClusters,
    };
    return synthesizeSelfEvolvingLoopReport({
      cohort: "beta-1",
      events: [
        ...seed,
        {
          id: syntheticVerdict.verdictId,
          event_type: "qa_council_verdict",
          created_at: syntheticVerdict.committedAt,
          metadata: syntheticVerdict as unknown as Record<string, unknown>,
        },
      ],
    });
  }, [activeReport]);

  const activeLoopReport = serverLoopReport ?? clientPreviewLoopReport;

  const defaultMeta = useMemo(() => {
    const truth = buildCouncilTruthSet({ includeVerifiedAudit261204: true });
    const evaluation = evaluateCouncilAgainstHumanTruth({
      reports: [activeReport],
      truth,
      nowIso: "2026-12-06T00:00:00.000Z",
    });
    const weightUpdate = updateCouncilWeightsBounded(FRONTIER_COUNCIL_WEIGHTS, evaluation);
    return { evaluation, weightUpdate };
  }, [activeReport]);

  const activeMeta = metaState ?? defaultMeta;

  const handleRunServerPreview = useCallback(async () => {
    setIsBusy(true);
    try {
      const res = await fetch(`/api/public/qa-council${qaQuerySuffix}`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "loop_preview",
          cohort: "beta-1",
          builderProvider: builderOption,
          rawReplies: rawFeed,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        showToast(`⚠️ 미리보기 실패: ${json.error || res.statusText}`);
        return;
      }
      setServerLoopReport(json.loopReport as SelfEvolvingLoopReport);
      setActiveTab("triage");
      showToast("✅ 서버 실측 이벤트와 결합된 미리보기가 갱신되었습니다.");
    } catch {
      showToast("⚠️ 네트워크 오류로 클라이언트 미리보기를 표시합니다.");
    } finally {
      setIsBusy(false);
    }
  }, [builderOption, qaQuerySuffix, rawFeed, showToast]);

  const handleCommitVerdict = useCallback(
    async (rationaleNote: string) => {
      setIsBusy(true);
      try {
        const res = await fetch(`/api/public/qa-council${qaQuerySuffix}`, {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            mode: "commit_verdict",
            cohort: "beta-1",
            builderProvider: builderOption,
            rationaleNote,
            rawReplies: rawFeed,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          showToast(`❌ 커밋 거부: ${json.error || res.statusText}`);
          return;
        }
        setServerLoopReport(json.loopReport as SelfEvolvingLoopReport);
        showToast("🏛️ 마스터 위원회 합의 판정(qa_council_verdict)이 확정 기록되었습니다!");
      } catch {
        showToast("❌ 판정 커밋 요청 중 오류가 발생했습니다.");
      } finally {
        setIsBusy(false);
      }
    },
    [builderOption, qaQuerySuffix, rawFeed, showToast],
  );

  const handleLoadServerCalibration = useCallback(async () => {
    setIsBusy(true);
    try {
      const res = await fetch(`/api/public/qa-council${qaQuerySuffix}`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "calibration_preview", cohort: "beta-1" }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        showToast(`⚠️ 메타 보정 조회 실패: ${json.error || res.statusText}`);
        return;
      }
      setMetaState({
        evaluation: json.evaluation as CouncilMetaEvaluation,
        weightUpdate: json.weightUpdate as WeightUpdateResult,
      });
      showToast("✅ 인간 진실 대조 메타 보정이 갱신되었습니다.");
    } catch {
      showToast("⚠️ 네트워크 오류로 기본 보정표를 유지합니다.");
    } finally {
      setIsBusy(false);
    }
  }, [qaQuerySuffix, showToast]);

  return (
    <main
      data-testid="qa-council-page"
      className="min-h-screen bg-slate-100 text-slate-900 py-8 px-4 sm:px-6"
    >
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Top Governance Header */}
        <header className="bg-[#18335F] text-white rounded-2xl p-6 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-white/15 text-xs font-extrabold mb-1">
                Zero-API · CC-01~07 안전 불변식 · 웹 + 5포스처 IM + 뉴스레터 통합
              </span>
              <h1 className="text-xl sm:text-2xl font-black">
                🏛️ 3대 프론티어 웹앱(Claude · ChatGPT · Gemini) 공진화 관제 보드
              </h1>
            </div>
            <a
              href={`/testguide${qaQuerySuffix}`}
              className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-extrabold transition"
            >
              ← /testguide 통합 가이드로 이동
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-200 font-mono">
            <span>권한 역할: {keyRoleLabel}</span>
            <span>· P-Score SHA: {P_SCORE_CONFIG_SHA256.slice(0, 12)}...</span>
            <span>· Weights SHA: {COUNCIL_WEIGHTS_SHA256.slice(0, 12)}...</span>
          </div>
        </header>

        {/* 4-Stage Navigation Tabs */}
        <nav className="grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label="Council Stages">
          {(
            [
              { id: "pack", label: "① 증거 팩 · 프롬프트" },
              { id: "feedin", label: "② 3사 응답 Feed-In" },
              { id: "triage", label: "③ Hybrid 트리아지" },
              { id: "meta", label: "④ 메타 보정 · 면역 스텁" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              data-testid={`council-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] px-3 py-2 rounded-xl text-xs sm:text-sm font-extrabold cursor-pointer transition ${
                activeTab === tab.id
                  ? "bg-slate-900 text-white shadow-xs"
                  : "bg-white border border-slate-300 text-slate-700 hover:bg-slate-50"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {activeTab === "pack" && (
          <CouncilStepPack
            buildStamp={activeReport.buildStamp}
            packId={activeReport.packId}
            onCopyText={handleCopy}
            copiedKey={copiedKey}
          />
        )}

        {activeTab === "feedin" && (
          <CouncilStepFeedIn
            rawFeed={rawFeed}
            builderOption={builderOption}
            activeReport={activeReport}
            onChangeFeed={(prov, val) => {
              setServerLoopReport(null);
              setRawFeed((prev) => ({ ...prev, [prov]: val }));
            }}
            onChangeBuilder={(next) => {
              setServerLoopReport(null);
              setBuilderOption(next);
            }}
            onLoadSampleFixture={() => {
              setServerLoopReport(null);
              setRawFeed(buildFixtureCouncilRawReplies());
              showToast("🧪 내장 3사 샘플 응답이 입력되었습니다.");
            }}
            onClearFeed={() => {
              setServerLoopReport(null);
              setRawFeed({ claude: "", chatgpt: "", gemini: "" });
              setBuilderOption("none");
            }}
            onRunServerPreview={() => void handleRunServerPreview()}
            canPreviewServer={canPreviewServer}
            isBusy={isBusy}
          />
        )}

        {activeTab === "triage" && (
          <CouncilStepTriage
            loopReport={activeLoopReport}
            canCommitMaster={canCommitMaster}
            isBusy={isBusy}
            onCommitVerdict={(note) => void handleCommitVerdict(note)}
            onCopyText={handleCopy}
          />
        )}

        {activeTab === "meta" && (
          <CouncilStepMeta
            evaluation={activeMeta.evaluation}
            weightUpdate={activeMeta.weightUpdate}
            clusters={activeReport.consensusClusters}
            onLoadCalibration={() => void handleLoadServerCalibration()}
            canPreviewServer={canPreviewServer}
            isBusy={isBusy}
            onCopyText={handleCopy}
          />
        )}
      </div>

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-50 max-w-md bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl text-xs sm:text-sm font-bold"
        >
          {toastMessage}
        </div>
      )}
    </main>
  );
}
