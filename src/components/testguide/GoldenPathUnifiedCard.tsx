"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Check, Copy, Send } from "lucide-react";
import { TESTGUIDE_DEALS } from "@/lib/testguide/testguide-data";
import { copyText } from "@/lib/ux/clipboard";

const SYMPTOM_CHIPS = [
  "글자 안 보임",
  "값 입력 불가",
  "화면 멈춤",
  "수치 이상",
  "기타 불편",
] as const;

/**
 * Wave 2-A Unified Single-Deal Golden Path Card (SSOT: 실전 매물 #1 동교동 THE.PARK).
 * Replaces synthetic `동교동 155-77` / `940만 vs 950만` mismatched fixtures in tester guides
 * and simplifies red-pen feedback into 1-click symptom chips + short memo.
 */
export function GoldenPathUnifiedCard() {
  const deal = TESTGUIDE_DEALS[0];
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [symptom, setSymptom] = useState<string>("");
  const [note, setNote] = useState<string>("");
  const [reportStatus, setReportStatus] = useState<string | null>(null);

  const handleCopy = async (text: string, key: string) => {
    await copyText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  };

  const handleSendSymptom = async () => {
    if (!symptom && !note.trim()) return;
    setReportStatus("전송 중...");
    try {
      const res = await fetch("/api/telemetry/client-event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "tester_symptom",
          route: window.location.pathname,
          viewport: `${window.innerWidth}x${window.innerHeight}`,
          symptomTag: symptom || "기타 불편",
          errorMessage: note.trim().slice(0, 200),
        }),
      });
      if (!res.ok) {
        setReportStatus("전송 실패 — 잠시 후 다시 시도해 주세요.");
        return;
      }
      setReportStatus("접수되었습니다. 감사합니다!");
      setNote("");
    } catch {
      setReportStatus("네트워크 오류로 전송하지 못했습니다.");
    }
  };

  const steps = [
    { no: 1, title: "메모 복사", desc: "아래 실전 메모 1클릭 복사", href: "/broker/w/dealcards" },
    { no: 2, title: "딜카드 확인", desc: "미리보기·/dc 링크 일치 확인", href: "/broker/w/dealcards" },
    { no: 3, title: "IM 만들기", desc: "딜카드 → 제안서(IM)·렌트프리 확인", href: "/broker/w/im" },
    { no: 4, title: "뉴스레터", desc: "거래 온도·말투 선택 후 초안 확인", href: "/broker/w/newsletter" },
    { no: 5, title: "카톡 공유", desc: "본인 카톡으로 1건 공유·열람 확인", href: "/broker/w/inbox" },
  ];

  return (
    <section
      data-testid="unified-golden-path-card"
      className="rounded-2xl border-2 border-blue-200 bg-white p-4 sm:p-5 shadow-xs space-y-4 text-[#0F172A]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="inline-flex items-center rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-xs font-extrabold text-blue-900">
            표준 1회 완주 시나리오 (실전 검증 매물 SSOT)
          </span>
          <h2 className="mt-1 text-lg sm:text-xl font-extrabold text-[#0F172A]">
            {deal.shortName} · {deal.jibunAddress} ({Number(deal.askingPriceEok).toLocaleString("ko-KR")}억 원)
          </h2>
          <p className="text-sm font-medium text-slate-600">
            대지 {deal.specs.landAreaSqm} / 연면적 {deal.specs.gfaSqm} · 보증금{" "}
            {deal.rentSummary.totalDepositReadout} · 월세 합계{" "}
            {deal.rentSummary.totalMonthlyRentManwon} (검산 완료 · 가상 주소 사용 안 함)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleCopy(deal.brokerMemoText, "memo")}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] px-3.5 text-sm font-bold text-white cursor-pointer"
          >
            {copiedKey === "memo" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copiedKey === "memo" ? "메모 복사됨" : "실전 메모 복사"}
          </button>
          <button
            type="button"
            onClick={() => void handleCopy(deal.tsvContent, "tsv")}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3.5 text-sm font-bold text-slate-900 cursor-pointer"
          >
            {copiedKey === "tsv" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copiedKey === "tsv" ? "렌트롤 복사됨" : "렌트롤 TSV 복사"}
          </button>
          <a
            href={deal.csvDownloadUrl}
            download={deal.csvFilename}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3.5 text-sm font-bold text-slate-900"
          >
            CSV 다운로드
          </a>
          <a
            href="/uat/unified-clickthrough-uat-v1.html"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="open-unified-3tester-uat-html"
            className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0F172A] hover:bg-slate-800 px-3.5 text-sm font-bold text-white"
          >
            3인 통합 HTML 가이드 ↗
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {steps.map((s) => (
          <Link
            key={s.no}
            href={s.href}
            className="rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50/70 hover:border-blue-300 p-3 transition-colors"
          >
            <p className="text-xs font-extrabold text-blue-800">STEP {s.no}</p>
            <p className="text-sm font-extrabold text-slate-900 mt-0.5">{s.title}</p>
            <p className="text-xs font-medium text-slate-600 mt-0.5 break-keep">{s.desc}</p>
          </Link>
        ))}
      </div>

      {/* Simplified 1-Click Symptom Report (replaces confusing red-pen drawing instructions) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
        <p className="text-sm font-extrabold text-slate-900">
          간편 증상 제보 (빨간펜 그림 없이 증상 칩만 누르고 보내세요)
        </p>
        <div className="flex flex-wrap gap-1.5">
          {SYMPTOM_CHIPS.map((chip) => {
            const active = symptom === chip;
            return (
              <button
                key={chip}
                type="button"
                onClick={() => setSymptom(active ? "" : chip)}
                className={`min-h-[40px] rounded-full border px-3 text-sm font-bold cursor-pointer ${
                  active
                    ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                    : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                }`}
              >
                {chip}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="어느 화면에서 어떤 버튼 눌렀는지 한 줄만 적어 주세요 (전화·이메일 입력 금지)"
            className="min-h-[44px] min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-500"
          />
          <button
            type="button"
            onClick={() => void handleSendSymptom()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 px-3.5 text-sm font-bold text-white cursor-pointer"
          >
            <Send className="h-4 w-4" />
            제보 보내기
          </button>
        </div>
        {reportStatus && <p className="text-xs font-bold text-emerald-800">{reportStatus}</p>}
      </div>
    </section>
  );
}
