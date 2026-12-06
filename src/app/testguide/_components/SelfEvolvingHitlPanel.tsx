"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  buildBuiltInEvolutionSeedEvents,
  renderEvolutionBriefMarkdown,
  synthesizeSelfEvolvingLoopReport,
  type EvolutionAgendaItem,
  type HitlDecisionChoice,
  type SelfEvolvingLoopReport,
} from "@/lib/qa/self-evolving-loop";

interface SelfEvolvingHitlPanelProps {
  qaQuerySuffix: string;
  testerName: string;
  telemetryConsent?: boolean;
  onToggleTelemetryConsent?: (next: boolean) => void;
  onCopyText: (text: string, label: string, keyId: string) => void;
  onToast: (msg: string) => void;
}

export function SelfEvolvingHitlPanel({
  qaQuerySuffix,
  testerName,
  telemetryConsent = true,
  onToggleTelemetryConsent,
  onCopyText,
  onToast,
}: SelfEvolvingHitlPanelProps) {
  const initialReport = useMemo(
    () =>
      synthesizeSelfEvolvingLoopReport({
        events: buildBuiltInEvolutionSeedEvents("beta-1"),
        cohort: "beta-1",
        dataSource: "seed_fixture",
      }),
    []
  );

  const [report, setReport] = useState<SelfEvolvingLoopReport>(initialReport);
  const [canDecideHitl, setCanDecideHitl] = useState<boolean>(true);
  const [canDecideTier2, setCanDecideTier2] = useState<boolean>(false);
  const [tier2Notes, setTier2Notes] = useState<Record<string, string>>({});
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const briefMarkdown = useMemo(() => renderEvolutionBriefMarkdown(report), [report]);

  const fetchLatestLoop = useCallback(
    async (notify = false) => {
      setIsSyncing(true);
      try {
        const extra = qaQuerySuffix ? `&${qaQuerySuffix.replace(/^\?/, "")}` : "";
        const res = await fetch(
          `/api/public/qa-workbench?mode=evolution_loop&cohort=beta-1${extra}`,
          { credentials: "include" }
        );
        if (!res.ok) {
          if (notify) onToast(`⚠️ 실측 신호 조회 실패 (HTTP ${res.status})`);
          return;
        }
        const json = await res.json();
        if (json?.ok && json?.report?.axisCalibrations) {
          setReport(json.report as SelfEvolvingLoopReport);
          if (typeof json.canDecideHitl === "boolean") {
            setCanDecideHitl(json.canDecideHitl);
          }
          if (typeof json.canDecideTier2 === "boolean") {
            setCanDecideTier2(json.canDecideTier2);
          }
          if (notify) {
            onToast("🔄 최신 비모수 정합성 및 3분류 공진화 보드를 동기화했습니다.");
          }
        }
      } catch {
        if (notify) onToast("⚠️ 네트워크 연결을 확인해 주세요.");
      } finally {
        setIsSyncing(false);
      }
    },
    [qaQuerySuffix, onToast]
  );

  useEffect(() => {
    if (process.env.NODE_ENV !== "test") {
      void fetchLatestLoop(false);
    }
  }, [fetchLatestLoop]);

  const handleDecision = useCallback(
    async (
      item: EvolutionAgendaItem,
      choice: HitlDecisionChoice,
      rationaleNote?: string
    ) => {
      setSubmittingId(item.agendaId);
      try {
        const extra = qaQuerySuffix || "";
        const res = await fetch(`/api/public/qa-workbench${extra}`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "hitl_arbiter_decision",
            agendaId: item.agendaId,
            governanceTier: item.governanceTier,
            cohort: report.cohort || "beta-1",
            choice,
            decidedByName: testerName,
            rationaleNote: rationaleNote || undefined,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok) {
          onToast(
            `⛔ ${
              json?.error ||
              "해당 계층 안건을 승인할 수 있는 QA 키 권한을 확인해 주세요."
            }`
          );
          return;
        }
        onToast(
          choice === "HOLD_DEFERRED"
            ? `⏸ [${item.agendaId}] 안건을 보류(HOLD)로 기록했습니다.`
            : choice === "TIER2_DIRECTION_APPROVED"
            ? `🏛️ [${item.agendaId}] 마스터 기획 방향이 감사 해시와 함께 기록되었습니다.`
            : `✅ [${item.agendaId}] 선택안이 승인되어 PR 초안 준비 큐로 승격되었습니다!`
        );
        await fetchLatestLoop(false);
      } catch {
        onToast("⚠️ 판정 저장 중 일시적 오류가 발생했습니다.");
      } finally {
        setSubmittingId(null);
      }
    },
    [qaQuerySuffix, report.cohort, testerName, onToast, fetchLatestLoop]
  );

  const tier1ActiveItems = report.agendas.filter(
    (a) => a.governanceTier === "TIER_1_ONE_TAP" && a.status !== "DEFERRED_BACKLOG"
  );

  return (
    <section
      data-testid="self-evolving-hitl-panel"
      className="bg-white rounded-2xl border-2 border-slate-900 p-6 shadow-xs space-y-5"
    >
      {/* Upfront 1-Sentence Consent & Zero-Content Notice (`High #8`) */}
      <div
        data-testid="zero-content-consent-banner"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50/80 border border-emerald-200 px-4 py-3 text-xs sm:text-sm text-slate-800"
      >
        <span>
          🔒 <strong>익명 사용성 신호 안내:</strong> 화면 개선을 위해 단계 완료·도움말 열림 여부·소요 시간만 익명으로 기록되며, 직접 적으신 매물·성함·서술 답변 글자는 서버로 자동 전송되지 않습니다.
        </span>
        {onToggleTelemetryConsent && (
          <button
            type="button"
            data-testid="telemetry-consent-toggle"
            aria-pressed={telemetryConsent}
            onClick={() => onToggleTelemetryConsent(!telemetryConsent)}
            className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer border transition ${
              telemetryConsent
                ? "bg-emerald-700 text-white border-emerald-800"
                : "bg-white text-slate-700 border-slate-300"
            }`}
          >
            {telemetryConsent ? "✓ 익명 기록 켜짐 (누르면 끄기)" : "⏸ 익명 기록 꺼짐 (Opt-out)"}
          </button>
        )}
      </div>

      {/* Header & v2 Governance / Meta-KPI Badges */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="space-y-2 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-slate-900 text-emerald-300 text-xs sm:text-sm font-extrabold">
              🔄 최소 HITL 자동 진화 루프 v2 (3분류 게이트 × 비모수 보정)
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-xs font-bold">
              {report.smallNConcordance.calibrationRegime === "SMALL_N_NONPARAMETRIC"
                ? `소표본 비모수 모드 (N=${report.smallNConcordance.effectiveSampleSize}<20 · R² 잠금)`
                : `모수 보정 가능 (N=${report.smallNConcordance.effectiveSampleSize})`}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                report.safetyGuards.passed
                  ? "bg-emerald-100 text-emerald-900"
                  : "bg-rose-100 text-rose-900"
              }`}
            >
              결정론 {report.loopMetaKpis.staticRulesPassCount}/{report.loopMetaKpis.staticRulesTotalCount}규칙 · 양음성 쌍{" "}
              {Math.round(report.loopMetaKpis.pairedProbePassRate * 100)}%
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-900 text-xs font-extrabold">
              홀드아웃({report.sealedHoldout.holdoutPersonaIds.join("·")}):{" "}
              {report.sealedHoldout.holdoutDriftDetected
                ? "⚠️ 표류 감지"
                : `정상 ${report.sealedHoldout.holdoutMeanScore}`}
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-950">
            비공통 결함은 PR 초안까지만 준비하고, 선택 안건(최대 3건)은 1탭으로, 기획 결손은 자동 스펙을 금지합니다
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            P-Score 정본(<code>v{report.loopMetaKpis.pScoreConfigVersion}</code> · SHA{" "}
            <code>{report.loopMetaKpis.pScoreConfigSha256.slice(0, 8)}</code>) 기준{" "}
            <strong className="text-emerald-800">
              PR 초안 큐 {report.readyForBuildQueue.length}건
            </strong>
            ,{" "}
            <strong className="text-blue-800">
              Tier 1 1탭 대기 {report.awaitingHitlQueue.length}건(예상{" "}
              {report.loopMetaKpis.estimatedHumanMinutes}분)
            </strong>
            {report.deferredBacklogQueue.length > 0 && (
              <span> · 상한 초과 대기열 {report.deferredBacklogQueue.length}건</span>
            )}
            ,{" "}
            <strong className="text-rose-800">
              Tier 2 기획 결손 {report.tier2SpecQueue.length}건
            </strong>
            이 분류되었습니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="evolution-refresh-btn"
            onClick={() => void fetchLatestLoop(true)}
            disabled={isSyncing}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 text-sm font-extrabold cursor-pointer transition disabled:opacity-50"
          >
            {isSyncing ? "동기화 중..." : "🔄 실측 신호 동기화"}
          </button>
          <button
            type="button"
            data-testid="evolution-copy-brief-btn"
            onClick={() =>
              onCopyText(
                briefMarkdown,
                "공진화 루프 v2 실행 브리프",
                "evolution-brief-copy"
              )
            }
            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-extrabold cursor-pointer transition shadow-xs"
          >
            📋 PR 초안·실행 브리프 복사
          </button>
          <a
            href={`/qa-council${qaQuerySuffix}`}
            data-testid="open-qa-council-link"
            className="min-h-[40px] inline-flex items-center px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-xs sm:text-sm font-extrabold transition"
          >
            🏛️ 3대 프론티어 위원회 보드
          </a>
        </div>
      </div>

      {/* Axis Calibration Compact Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {report.axisCalibrations.map((cal) => (
          <div
            key={cal.axis}
            className={`rounded-xl border p-3 space-y-1 ${
              cal.calibrationBlindspot
                ? "bg-amber-50 border-amber-300"
                : "bg-slate-50 border-slate-200"
            }`}
          >
            <div className="text-xs font-extrabold text-slate-700 truncate" title={cal.axisLabelKo}>
              {cal.axisLabelKo}
            </div>
            <div className="flex items-baseline justify-between gap-1">
              <span className="text-sm font-black text-slate-950">
                합성 {cal.syntheticMeanR2.toFixed(1)}
              </span>
              <span className="text-xs font-bold text-slate-600">
                반복 {cal.coLocatedFrictionSessions}세션
              </span>
            </div>
            <div className="text-[11px] font-bold text-slate-600">
              {cal.calibrationBlindspot
                ? `⚠️ 괴리 +${cal.calibrationResidual} (>=2세션 일치)`
                : `순위일치 ${Math.round(report.smallNConcordance.rankDirectionConcordant * 100)}%`}
            </div>
          </div>
        ))}
      </div>

      {/* Tier 1 (`CONTRACT_CHOICE`): Bounded 1-Tap Arbiter Cards (Max 3 Active) */}
      {tier1ActiveItems.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              ⚖️ Tier 1 · 기획자 1탭 선택 안건 (`CONTRACT_CHOICE` · 회차당 활성 상한{" "}
              {report.loopMetaKpis.maxActiveTier1Cards}건)
            </h3>
            {report.deferredBacklogQueue.length > 0 && (
              <span className="text-xs font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full">
                인지 피로 방지: 초과 {report.deferredBacklogQueue.length}건은 다음 회차 대기열 보관
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3">
            {tier1ActiveItems.map((item) => {
              const isBusy = submittingId === item.agendaId;
              return (
                <div
                  key={item.agendaId}
                  data-testid={`evolution-agenda-${item.agendaId}`}
                  className={`rounded-xl border p-4 space-y-3 ${
                    item.readyForExecution
                      ? "bg-emerald-50/50 border-emerald-300"
                      : item.status === "HOLD_DEFERRED"
                      ? "bg-slate-100 border-slate-300"
                      : "bg-amber-50/40 border-amber-300"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-xs font-extrabold">
                        {item.agendaId}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-amber-200/80 text-amber-950 text-xs font-extrabold">
                        P-Score {item.pScore}
                      </span>
                      {item.signalSource === "hybrid" && (
                        <span className="px-2 py-0.5 rounded bg-violet-700 text-white text-xs font-extrabold">
                          ⚡ Hybrid 교차확증
                        </span>
                      )}
                      {item.signalSource === "llm_council" && (
                        <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 text-xs font-extrabold">
                          🤖 3대 위원회
                        </span>
                      )}
                      <strong className="text-sm sm:text-base text-slate-950">
                        {item.titleKo}
                      </strong>
                    </div>
                    <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-white border border-slate-300 text-slate-800">
                      {item.status === "APPROVED_OPTION_A"
                        ? "✅ 안건 A 승인됨 (PR 초안 큐 진입)"
                        : item.status === "APPROVED_OPTION_B"
                        ? "✅ 안건 B 승인됨 (PR 초안 큐 진입)"
                        : item.status === "HOLD_DEFERRED"
                        ? "⏸ 보류(HOLD)"
                        : "⏳ 1탭 선택 대기"}
                    </span>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-700">{item.evidenceSummaryKo}</p>

                  {item.hitlOptions && (
                    <div className="rounded-lg bg-white border border-slate-200 p-3 space-y-2 text-xs sm:text-sm">
                      <div className="font-extrabold text-slate-900">
                        질문: {item.hitlOptions.questionKo}
                      </div>
                      <div className="text-slate-700">
                        • <strong>{item.hitlOptions.optionALabel}</strong> →{" "}
                        <span className="text-slate-600">{item.hitlOptions.optionAGuarantee}</span>
                      </div>
                      <div className="text-slate-700">
                        • <strong>{item.hitlOptions.optionBLabel}</strong> →{" "}
                        <span className="text-slate-600">{item.hitlOptions.optionBGuarantee}</span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!canDecideHitl || isBusy}
                      data-testid={`hitl-approve-a-${item.agendaId}`}
                      onClick={() => void handleDecision(item, "APPROVED_OPTION_A")}
                      className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-extrabold cursor-pointer transition disabled:opacity-50 ${
                        item.status === "APPROVED_OPTION_A"
                          ? "bg-emerald-700 text-white"
                          : "bg-[#18335F] hover:bg-slate-800 text-white"
                      }`}
                    >
                      ✓ 안건 A 채택
                    </button>
                    <button
                      type="button"
                      disabled={!canDecideHitl || isBusy}
                      data-testid={`hitl-approve-b-${item.agendaId}`}
                      onClick={() => void handleDecision(item, "APPROVED_OPTION_B")}
                      className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-extrabold cursor-pointer transition disabled:opacity-50 ${
                        item.status === "APPROVED_OPTION_B"
                          ? "bg-emerald-700 text-white"
                          : "bg-blue-700 hover:bg-blue-800 text-white"
                      }`}
                    >
                      ✓ 안건 B 채택
                    </button>
                    <button
                      type="button"
                      disabled={!canDecideHitl || isBusy}
                      data-testid={`hitl-hold-${item.agendaId}`}
                      onClick={() => void handleDecision(item, "HOLD_DEFERRED")}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs sm:text-sm font-extrabold cursor-pointer transition disabled:opacity-50"
                    >
                      ⏸ 보류(HOLD)
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tier 2 (`SPEC_DEFICIT`): Auto-Spec Prohibited — Master Architecture Queue (`High #7`, `Low #2`) */}
      {report.tier2SpecQueue.length > 0 && (
        <div className="space-y-3" data-testid="tier2-spec-deficit-section">
          <h3 className="text-sm sm:text-base font-extrabold text-rose-900">
            🏛️ Tier 2 · 기획 결손 및 공통 코어 심층 의제 (`SPEC_DEFICIT` — 자동 스펙 생성 금지)
          </h3>
          <div className="grid grid-cols-1 gap-3">
            {report.tier2SpecQueue.map((item) => {
              const isBusy = submittingId === item.agendaId;
              const noteVal = tier2Notes[item.agendaId] || "";
              return (
                <div
                  key={item.agendaId}
                  data-testid={`tier2-agenda-${item.agendaId}`}
                  className="rounded-xl border-2 border-rose-300 bg-rose-50/50 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-rose-900 text-white font-mono text-xs font-extrabold">
                        {item.agendaId}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-rose-200 text-rose-950 text-xs font-extrabold">
                        🚫 자동 스펙 금지 (autoSpecAllowed=false)
                      </span>
                      <strong className="text-sm sm:text-base text-slate-950">
                        {item.titleKo}
                      </strong>
                    </div>
                    <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-white border border-rose-300 text-rose-900">
                      {item.status === "TIER2_DIRECTION_APPROVED"
                        ? "🏛️ 마스터 방향 확정 기록됨"
                        : item.status === "HOLD_DEFERRED"
                        ? "⏸ 보류(HOLD)"
                        : "🔒 마스터 전용 검토 대기"}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-800">{item.evidenceSummaryKo}</p>
                  {item.specDiscoveryBriefKo && (
                    <p className="text-xs sm:text-sm text-rose-950 bg-white/80 rounded-lg border border-rose-200 p-2.5">
                      {item.specDiscoveryBriefKo}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      aria-label={`${item.agendaId} 마스터 설계 결정 사유`}
                      value={noteVal}
                      onChange={(e) =>
                        setTier2Notes((prev) => ({ ...prev, [item.agendaId]: e.target.value }))
                      }
                      placeholder="마스터 정책 결정 사유 메모 (방향 확정 시 필수 기록)"
                      className="flex-1 min-w-[220px] rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs sm:text-sm text-slate-900"
                    />
                    <button
                      type="button"
                      disabled={!canDecideTier2 || isBusy}
                      data-testid={`tier2-approve-${item.agendaId}`}
                      onClick={() =>
                        void handleDecision(item, "TIER2_DIRECTION_APPROVED", noteVal)
                      }
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-rose-900 hover:bg-rose-950 text-white text-xs sm:text-sm font-extrabold cursor-pointer transition disabled:opacity-45"
                    >
                      🏛️ 마스터 방향 확정
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* PR Draft Queue Preview */}
      <details className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs sm:text-sm">
        <summary className="cursor-pointer font-extrabold text-slate-900 select-none">
          🛠️ PR 초안 준비 큐 (`READY_FOR_PR_DRAFT` · {report.readyForBuildQueue.length}건 · 머지·배포는 사람 확정) ▾
        </summary>
        <pre className="mt-3 p-3 rounded-lg bg-slate-900 text-slate-100 overflow-x-auto whitespace-pre-wrap text-xs leading-relaxed">
          {briefMarkdown}
        </pre>
      </details>
    </section>
  );
}
