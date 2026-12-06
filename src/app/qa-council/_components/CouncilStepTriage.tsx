"use client";

import React, { useState } from "react";
import type { CouncilSignalSource } from "@/lib/qa/frontier-council";
import type {
  EvolutionAgendaItem,
  SelfEvolvingLoopReport,
} from "@/lib/qa/self-evolving-loop";

type SourceFilter = "all" | CouncilSignalSource;

interface CouncilStepTriageProps {
  loopReport: SelfEvolvingLoopReport;
  canCommitMaster: boolean;
  isBusy: boolean;
  onCommitVerdict: (rationaleNote: string) => void;
  onCopyText: (text: string, label: string, keyId: string) => void;
}

function buildFiveSkillPrompt(item: EvolutionAgendaItem): string {
  if (!item.valueSpecChain) {
    return `[Tier 2 SPEC_DEFICIT — 자동 스펙 동결] ${item.agendaId}: ${item.titleKo}\n사유: ${item.specDiscoveryBriefKo || "마스터 정책 확정 필요"}`;
  }
  const c = item.valueSpecChain;
  return [
    `# [${item.agendaId}] ${item.titleKo} (P-Score ${item.pScore} · 출처=${item.signalSource ?? "human"})`,
    `- 1. /value-spec (보장 문장): ${c.guaranteeSentence}`,
    `- 2. /contract-plan (대상 경계): ${c.contractInterfaces.join(", ")}`,
    `- 3. /invariant-build (선행 회귀 테스트): ${c.failingTestTarget}`,
    `- 4. /golden-run (필수 게이트): ${c.goldenGates.join(" && ")}`,
    `- 5. /gap-immunize (양·음성 쌍 박제 ID): ${c.immunizeTarget}`,
  ].join("\n");
}

export function CouncilStepTriage({
  loopReport,
  canCommitMaster,
  isBusy,
  onCommitVerdict,
  onCopyText,
}: CouncilStepTriageProps) {
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [rationaleNote, setRationaleNote] = useState("");

  const filteredAgendas = loopReport.agendas.filter((item) => {
    const src: CouncilSignalSource = item.signalSource ?? "human";
    if (sourceFilter === "all") return true;
    return src === sourceFilter;
  });

  return (
    <section
      data-testid="council-step-triage"
      className="bg-white rounded-2xl border-2 border-slate-900 p-6 shadow-xs space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-violet-100 text-violet-900 text-xs font-extrabold mb-1">
            Stage 2 · Hybrid 교차확증(+1.15) vs 위원회 단독 권위상한(×0.70, &lt;3.5)
          </span>
          <h2 className="text-lg font-black text-slate-950">
            ③ 공진화 루프 결합 트리아지 &amp; 마스터 스냅샷 확정
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(["all", "human", "hybrid", "llm_council"] as const).map((f) => (
            <button
              key={f}
              type="button"
              data-testid={`council-filter-${f}`}
              onClick={() => setSourceFilter(f)}
              className={`px-3 py-1 rounded-full text-xs font-extrabold cursor-pointer transition ${
                sourceFilter === f
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {f === "all"
                ? `전체 (${loopReport.agendas.length})`
                : f === "hybrid"
                  ? "⚡ Hybrid"
                  : f === "llm_council"
                    ? "🤖 위원회 단독"
                    : "👤 인간 실측"}
            </button>
          ))}
        </div>
      </div>

      {/* Master-Only Commit Box */}
      {canCommitMaster && (
        <div
          data-testid="council-master-commit-box"
          className="rounded-xl border-2 border-emerald-300 bg-emerald-50/50 p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
        >
          <input
            type="text"
            value={rationaleNote}
            data-testid="council-commit-rationale-input"
            onChange={(e) => setRationaleNote(e.target.value)}
            placeholder="마스터 확정 감사 사유 입력 (4자 이상, 예: 1회차 웹+IM+뉴스레터 3사 합의 반영)"
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm"
          />
          <button
            type="button"
            disabled={isBusy || rationaleNote.trim().length < 4}
            data-testid="council-commit-btn"
            onClick={() => onCommitVerdict(rationaleNote)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-extrabold cursor-pointer transition disabled:opacity-50"
          >
            🏛️ 마스터 판정 확정 커밋 (qa_council_verdict)
          </button>
        </div>
      )}

      {/* Agenda List */}
      <div className="space-y-3">
        {filteredAgendas.length === 0 ? (
          <div className="text-xs sm:text-sm text-slate-600 p-4 rounded-xl bg-slate-50 border border-slate-200">
            선택한 출처 필터에 해당하는 안건이 없습니다.
          </div>
        ) : (
          filteredAgendas.map((item) => {
            const src = item.signalSource ?? "human";
            return (
              <div
                key={item.agendaId}
                data-testid={`council-agenda-${item.agendaId}`}
                className="rounded-xl border border-slate-300 p-4 space-y-2.5 bg-slate-50/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-xs font-extrabold">
                      {item.agendaId}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-200 text-amber-950 text-xs font-extrabold">
                      P-Score {item.pScore}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-800 text-xs font-bold">
                      {item.governanceTier} · {item.status}
                    </span>
                    {src === "hybrid" && (
                      <span className="px-2 py-0.5 rounded bg-violet-700 text-white text-xs font-extrabold">
                        ⚡ Hybrid
                      </span>
                    )}
                    {src === "llm_council" && (
                      <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 text-xs font-extrabold">
                        🤖 위원회 단독
                      </span>
                    )}
                    {item.copyOnlyScope && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-xs font-bold">
                        🔒 카피·배지 한정
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid={`council-copy-packet-${item.agendaId}`}
                    onClick={() =>
                      onCopyText(
                        buildFiveSkillPrompt(item),
                        `${item.agendaId} 5-Skill 패킷`,
                        `pkt-${item.agendaId}`,
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#18335F] hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer"
                  >
                    📋 5-Skill 패치 프롬프트 복사
                  </button>
                </div>

                <div className="text-sm font-extrabold text-slate-950">{item.titleKo}</div>
                <p className="text-xs text-slate-700">{item.evidenceSummaryKo}</p>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
