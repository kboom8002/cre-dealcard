"use client";

import React from "react";
import {
  FRONTIER_COUNCIL_WEIGHTS,
  FRONTIER_PROVIDERS,
  buildCouncilImmunityStub,
  type CouncilConsensusCluster,
  type CouncilMetaEvaluation,
  type WeightUpdateResult,
} from "@/lib/qa/frontier-council";

interface CouncilStepMetaProps {
  evaluation: CouncilMetaEvaluation | null;
  weightUpdate: WeightUpdateResult | null;
  clusters: readonly CouncilConsensusCluster[];
  onLoadCalibration: () => void;
  canPreviewServer: boolean;
  isBusy: boolean;
  onCopyText: (text: string, label: string, keyId: string) => void;
}

export function CouncilStepMeta({
  evaluation,
  weightUpdate,
  clusters,
  onLoadCalibration,
  canPreviewServer,
  isBusy,
  onCopyText,
}: CouncilStepMetaProps) {
  return (
    <section
      data-testid="council-step-meta"
      className="bg-white rounded-2xl border-2 border-slate-900 p-6 shadow-xs space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-900 text-xs font-extrabold mb-1">
            Stage 3 · 인간 진실 8종 대조 · 소표본 잠금 EMA · $0 면역 스텁
          </span>
          <h2 className="text-lg font-black text-slate-950">
            ④ 모델별 정확도 보정(Precision · Recall · F1) &amp; 영구 면역 증류
          </h2>
        </div>

        <button
          type="button"
          disabled={!canPreviewServer || isBusy}
          data-testid="council-load-meta-btn"
          onClick={onLoadCalibration}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-[#18335F] hover:bg-slate-800 text-white text-xs sm:text-sm font-extrabold cursor-pointer transition disabled:opacity-50"
        >
          {isBusy ? "계산 중..." : "📊 인간 진실 대조 메타 보정 갱신"}
        </button>
      </div>

      {/* Active Weights Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {FRONTIER_PROVIDERS.map((prov) => {
          const row = FRONTIER_COUNCIL_WEIGHTS.activeWeights[prov];
          const vals = Object.values(row);
          const avg = (vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(2);
          return (
            <div
              key={prov}
              className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between"
            >
              <span className="text-xs font-extrabold text-slate-800">
                <code>{prov}</code> 6축 평균 활성 가중치
              </span>
              <span className="text-sm font-black text-slate-950">{avg}x</span>
            </div>
          );
        })}
      </div>

      {/* Precision / Recall / F1 Table */}
      {evaluation && weightUpdate && (
        <div className="space-y-3" data-testid="council-meta-table">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span
              className={`px-2.5 py-1 rounded-full font-extrabold ${
                weightUpdate.mode === "APPLICABLE"
                  ? "bg-emerald-100 text-emerald-900"
                  : "bg-amber-100 text-amber-950"
              }`}
            >
              {weightUpdate.mode === "APPLICABLE"
                ? "✅ APPLICABLE (진실 >= 20건)"
                : `🔒 PROPOSE_ONLY (진실 ${evaluation.groundTruthCount}건 < 20건)`}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
              소표본 잠금 셀(PRIOR_LOCKED, n&lt;5): {weightUpdate.priorLockedCells}/18
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-800 font-extrabold">
                <tr>
                  <th className="p-2.5">모델</th>
                  <th className="p-2.5 text-right">Grounded 예측</th>
                  <th className="p-2.5 text-right">인간 진실 일치</th>
                  <th className="p-2.5 text-right">단독 발굴(Solo)</th>
                  <th className="p-2.5 text-right">Precision</th>
                  <th className="p-2.5 text-right">Human Recall</th>
                  <th className="p-2.5 text-right">F1</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {FRONTIER_PROVIDERS.map((prov) => {
                  const m = evaluation.byProvider[prov];
                  return (
                    <tr key={prov} className="bg-white">
                      <td className="p-2.5 font-mono font-bold text-slate-950">{prov}</td>
                      <td className="p-2.5 text-right">{m.totalPredicted}</td>
                      <td className="p-2.5 text-right font-bold text-emerald-800">
                        {m.matchedTruePositives}
                      </td>
                      <td className="p-2.5 text-right font-bold text-indigo-800">
                        {m.soloValidHits}
                      </td>
                      <td className="p-2.5 text-right">{m.precision ?? "-"}</td>
                      <td className="p-2.5 text-right">{m.humanRecall ?? "-"}</td>
                      <td className="p-2.5 text-right font-black">{m.f1Score ?? "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* $0 Immunity Stubs */}
      <div className="space-y-3">
        <h3 className="text-sm font-extrabold text-slate-900">
          🛡️ 합의 클러스터별 $0 영구 면역 증류 스텁 ({clusters.length}건)
        </h3>
        {clusters.length === 0 ? (
          <div className="text-xs text-slate-600 p-4 rounded-xl bg-slate-50 border border-slate-200">
            정족수 합의 클러스터가 생성되면 양성·음성 1:1 회귀 픽스처 스텁을 즉시 복사할 수 있습니다.
          </div>
        ) : (
          clusters.map((c) => {
            const stubCode = buildCouncilImmunityStub(c);
            return (
              <div
                key={c.clusterId}
                className="rounded-xl border border-slate-300 bg-slate-50 p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-slate-900">
                    <code>{c.clusterId}</code> · <code>{c.surfaceKey}</code> · {c.titleKo}
                  </div>
                  <button
                    type="button"
                    data-testid={`council-copy-stub-${c.clusterId}`}
                    onClick={() =>
                      onCopyText(
                        stubCode,
                        `${c.clusterId} $0 면역 스텁`,
                        `stub-${c.clusterId}`,
                      )
                    }
                    className="px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer"
                  >
                    🛡️ $0 면역 스텁 복사
                  </button>
                </div>
                <pre className="rounded-lg bg-slate-950 text-slate-100 p-3 text-[11px] overflow-x-auto">
                  {stubCode}
                </pre>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
