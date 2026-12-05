"use client";

import React, { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal?: boolean;
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface VoiceToBriefingButtonProps {
  fallbackContext?: string;
  cadence?: "daily" | "weekly" | "monthly";
  toneStance?: "positive" | "neutral" | "negative";
  onApplyBriefing: (briefingThreeBullets: string) => void;
}

export function VoiceToBriefingButton({
  fallbackContext,
  cadence = "weekly",
  toneStance = "neutral",
  onApplyBriefing,
}: VoiceToBriefingButtonProps) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [polishing, setPolishing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const transcriptRef = useRef("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const w = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    if (w.SpeechRecognition || w.webkitSpeechRecognition) {
      setSupported(true);
    }
  }, []);

  const polishTranscript = async (spoken: string) => {
    const clean = spoken.trim();
    if (clean.length < 2) {
      setStatusMessage("인식된 음성이 짧습니다. 한두 문장으로 말씀해 주세요.");
      return;
    }
    setPolishing(true);
    setStatusMessage("음성 메모를 3줄 개조식 브리핑으로 다듬는 중…");
    try {
      const res = await fetch("/api/broker/studio/voice-transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: clean,
          fallbackContext,
          cadence,
          toneStance,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        briefingBody?: string;
        error?: { message?: string };
      };
      if (res.ok && json.ok && json.briefingBody) {
        onApplyBriefing(json.briefingBody);
        setStatusMessage("음성 브리핑 3줄 변환이 반영되었습니다.");
      } else {
        setStatusMessage(json.error?.message || "음성 다듬기에 실패했습니다.");
      }
    } catch {
      setStatusMessage("네트워크 연결을 확인해 주세요.");
    } finally {
      setPolishing(false);
    }
  };

  const toggleDictation = () => {
    if (polishing) return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setStatusMessage("이 브라우저에서는 실시간 음성 받아쓰기를 지원하지 않습니다(크롬·엣지 권장).");
      return;
    }

    transcriptRef.current = "";
    const rec = new Ctor();
    rec.lang = "ko-KR";
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (ev) => {
      const parts: string[] = [];
      for (let i = 0; i < ev.results.length; i += 1) {
        const chunk = ev.results[i]?.[0]?.transcript ?? "";
        if (chunk) parts.push(chunk);
      }
      transcriptRef.current = parts.join(" ").trim();
    };
    rec.onerror = () => {
      setListening(false);
      setStatusMessage("마이크 권한을 허용한 뒤 다시 눌러 주세요.");
    };
    rec.onend = () => {
      setListening(false);
      if (transcriptRef.current.trim().length >= 2) {
        void polishTranscript(transcriptRef.current);
      }
    };

    recognitionRef.current = rec;
    setStatusMessage("말씀해 주세요… (30초 이내 현장 분위기 한마디)");
    setListening(true);
    rec.start();
  };

  if (!supported) return null;

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        data-testid="voice-to-briefing-btn"
        aria-pressed={listening}
        disabled={polishing}
        onClick={toggleDictation}
        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-bold transition cursor-pointer ${
          listening
            ? "border-rose-400 bg-rose-50 text-rose-900"
            : "border-[#CBD5E1] bg-white text-[#1D1D1F] hover:bg-[#F1F5F9]"
        }`}
      >
        {polishing ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin text-[#1D4ED8]" aria-hidden="true" />
            <span>음성 정돈 중…</span>
          </>
        ) : listening ? (
          <>
            <Square className="h-3.5 w-3.5 fill-rose-600 text-rose-600" aria-hidden="true" />
            <span>말씀 완료 (누르면 변환)</span>
          </>
        ) : (
          <>
            <Mic className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
            <span>음성으로 3줄 작성</span>
          </>
        )}
      </button>
      {statusMessage && (
        <span
          data-testid="voice-to-briefing-status"
          role="status"
          className="text-xs font-semibold text-[#475569]"
        >
          {statusMessage}
        </span>
      )}
    </div>
  );
}
