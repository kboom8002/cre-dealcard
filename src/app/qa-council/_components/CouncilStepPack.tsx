"use client";

import React, { useState } from "react";
import {
  COUNCIL_WAVE_IDS,
  COUNCIL_WAVE_SPECS,
  CRE_PROVIDER_LENS_META,
  FRONTIER_PROVIDERS,
  buildCouncilCriticPrompt,
  type CouncilWaveId,
  type FrontierProvider,
} from "@/lib/qa/frontier-council";

interface CouncilStepPackProps {
  buildStamp: string;
  packId: string;
  onCopyText: (text: string, label: string, keyId: string) => void;
  copiedKey: string | null;
}

export function CouncilStepPack({
  buildStamp,
  packId,
  onCopyText,
  copiedKey,
}: CouncilStepPackProps) {
  const [selectedWave, setSelectedWave] = useState<CouncilWaveId | "all">("wave1");
  const [optOutChecked, setOptOutChecked] = useState<Record<string, boolean>>({
    claude: false,
    chatgpt: false,
    gemini: false,
    egress: false,
  });

  const activeWaveSpec =
    selectedWave === "all" ? null : COUNCIL_WAVE_SPECS[selectedWave];
  const activePackCommand = activeWaveSpec
    ? activeWaveSpec.cliCommand
    : "npm run qa:council:pack";

  const toggleCheck = (key: string) => {
    setOptOutChecked((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <section
      data-testid="council-step-pack"
      className="bg-white rounded-2xl border-2 border-slate-900 p-6 shadow-xs space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-900 text-xs font-extrabold mb-1">
            Stage 1-A · Zero-API 3파일 핸드오프 (CC-05 가상 픽스처 전용)
          </span>
          <h2 className="text-lg font-black text-slate-950">
            ① 심층 증거 팩 생성 &amp; 3사 적대적 렌즈 프롬프트 복사
          </h2>
        </div>
        <button
          type="button"
          data-testid="council-copy-pack-cmd"
          onClick={() =>
            onCopyText(activePackCommand, "증거 팩 생성 명령어", "cmd-pack")
          }
          className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-extrabold cursor-pointer transition"
        >
          {copiedKey === "cmd-pack" ? "✓ 복사됨" : `💻 ${activePackCommand} 복사`}
        </button>
      </div>

      {/* Sequential Wave Selector (60-Day Retrospective Presets) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
        <div className="text-xs font-extrabold text-slate-800">
          🌊 순차 공진화 범위 프리셋 (60일 회고 족보 v2.0 적용)
        </div>
        <div className="flex flex-wrap gap-2">
          {COUNCIL_WAVE_IDS.map((wId) => {
            const spec = COUNCIL_WAVE_SPECS[wId];
            const active = selectedWave === wId;
            return (
              <button
                key={wId}
                type="button"
                data-testid={`council-wave-${wId}`}
                onClick={() => setSelectedWave(wId)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-extrabold border cursor-pointer transition ${
                  active
                    ? "bg-[#18335F] border-[#18335F] text-white"
                    : "bg-white border-slate-300 text-slate-800 hover:bg-slate-100"
                }`}
              >
                {spec.shortLabelKo}
              </button>
            );
          })}
          <button
            type="button"
            data-testid="council-wave-all"
            onClick={() => setSelectedWave("all")}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-extrabold border cursor-pointer transition ${
              selectedWave === "all"
                ? "bg-[#18335F] border-[#18335F] text-white"
                : "bg-white border-slate-300 text-slate-800 hover:bg-slate-100"
            }`}
          >
            전체 일괄 (기본)
          </button>
        </div>
        {activeWaveSpec && (
          <div className="text-xs text-slate-700">
            <span className="font-bold text-indigo-900">{activeWaveSpec.titleKo}</span>
          </div>
        )}
      </div>

      {/* Mandatory Egress & Training Opt-Out Checklist (`Q3` & `CC-05`) */}
      <div className="rounded-xl border border-amber-300 bg-amber-50/60 p-4 space-y-2.5">
        <div className="text-xs sm:text-sm font-extrabold text-amber-950">
          🛡️ 외부 웹앱 업로드 전 필수 보안·학습제외 체크리스트
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-800">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(optOutChecked.egress)}
              onChange={() => toggleCheck("egress")}
              className="rounded"
            />
            <span>
              <code>.data/qa-council/latest-pack/</code> 내{" "}
              <code>EGRESS_AUDIT.md</code> 미생성(0건 유출) 및 밀착 인화지 육안 확인
            </span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(optOutChecked.claude)}
              onChange={() => toggleCheck("claude")}
              className="rounded"
            />
            <span>Claude 웹앱 모델 개선 학습 사용 Opt-Out 설정 확인</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(optOutChecked.chatgpt)}
              onChange={() => toggleCheck("chatgpt")}
              className="rounded"
            />
            <span>ChatGPT 임시 채팅 또는 모델 개선 비활성화 확인</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(optOutChecked.gemini)}
              onChange={() => toggleCheck("gemini")}
              className="rounded"
            />
            <span>Gemini 활동·학습 데이터 활용 제외 설정 확인</span>
          </label>
        </div>
        <div className="text-[11px] font-bold text-slate-600">
          동봉할 파일 3개: <code>contact-sheet-web.png</code> ·{" "}
          <code>contact-sheet-artifacts.png</code> · <code>evidence-bundle.md</code>
        </div>
      </div>

      {/* 3 Adversarial Provider Lens Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {FRONTIER_PROVIDERS.map((prov: FrontierProvider) => {
          const lens = CRE_PROVIDER_LENS_META[prov];
          const keyId = `prompt-${prov}`;
          return (
            <div
              key={prov}
              className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col justify-between space-y-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-slate-950">
                    {lens.icon} {lens.displayName}
                  </span>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                    70% 족보 + 30% 신종
                  </span>
                </div>
                <div className="text-xs font-extrabold text-indigo-900">
                  {lens.lensTitleKo}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {lens.focusSummaryKo}
                </p>
              </div>
              <button
                type="button"
                data-testid={`council-copy-prompt-${prov}`}
                onClick={() =>
                  onCopyText(
                    buildCouncilCriticPrompt(prov, {
                      buildStamp,
                      packId,
                      wave: selectedWave === "all" ? null : selectedWave,
                    }),
                    `${lens.displayName} 비평 프롬프트`,
                    keyId,
                  )
                }
                className="min-h-[40px] w-full px-3.5 py-2 rounded-xl bg-[#18335F] hover:bg-slate-800 text-white text-xs sm:text-sm font-extrabold cursor-pointer transition"
              >
                {copiedKey === keyId
                  ? "✓ 클립보드 복사 완료"
                  : `📋 ${lens.displayName} 프롬프트 복사`}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
