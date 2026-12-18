'use client';

import React, { useRef } from 'react';

interface StudioPrintPreviewModalProps {
  open: boolean;
  loading: boolean;
  error: string | null;
  html: string | null;
  slideCount: number | null;
  embeddedFonts: string[];
  editionLabel: string;
  onClose: () => void;
  onRetry: () => void;
  onDownloadPdf: () => void;
  downloadingPdf: boolean;
}

export function StudioPrintPreviewModal({
  open,
  loading,
  error,
  html,
  slideCount,
  embeddedFonts,
  editionLabel,
  onClose,
  onRetry,
  onDownloadPdf,
  downloadingPdf,
}: StudioPrintPreviewModalProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  if (!open) return null;

  const handlePrintFromIframe = () => {
    const win = iframeRef.current?.contentWindow;
    if (win && typeof win.print === 'function') {
      win.focus();
      win.print();
    }
  };

  return (
    <div
      data-testid="studio-print-preview-modal"
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="실제 출력 1:1 인쇄 미리보기"
        onClick={e => e.stopPropagation()}
        className="w-full max-w-6xl h-[92vh] rounded-2xl border border-[#334155] bg-[#0F172A] text-white shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#334155] bg-[#0F172A] shrink-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h2 className="text-base font-black text-white">🖨️ 실제 출력 1:1 미리보기</h2>
            {slideCount !== null && (
              <span className="px-2.5 py-1 rounded-full text-xs font-extrabold bg-[#1E293B] text-[#E2E8F0] border border-[#334155]">
                {slideCount}면 (16:9 A4 가로)
              </span>
            )}
            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-[#1E293B] text-[#CBD5E1] border border-[#334155]">
              {editionLabel}
            </span>
            {embeddedFonts.length > 0 && (
              <span
                data-testid="studio-preview-embedded-fonts"
                className="px-2.5 py-1 rounded-full text-xs font-bold bg-[#064E3B] text-[#A7F3D0] border border-[#059669]/50"
              >
                🔤 내장 서체: {embeddedFonts.join(' · ')}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="studio-preview-print-btn"
              onClick={handlePrintFromIframe}
              disabled={loading || !html}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-black disabled:opacity-40 transition-colors cursor-pointer"
            >
              🖨️ 바로 인쇄
            </button>
            <button
              type="button"
              data-testid="studio-preview-pdf-btn"
              onClick={onDownloadPdf}
              disabled={downloadingPdf || loading}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-[#F1F5F9] text-[#0F172A] text-sm font-black disabled:opacity-40 transition-colors cursor-pointer"
            >
              {downloadingPdf ? '⏳ PDF 변환 중...' : '📄 PDF 다운로드'}
            </button>
            <button
              type="button"
              data-testid="studio-preview-close-btn"
              onClick={onClose}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-[#1E293B] hover:bg-[#334155] text-[#E2E8F0] text-sm font-extrabold border border-[#334155] transition-colors cursor-pointer"
            >
              ✕ 닫기 (Esc)
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 bg-[#1E293B] relative">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-center p-6">
              <div className="text-3xl animate-spin">⏳</div>
              <p className="text-sm font-extrabold text-[#F8FAFC]">
                편집된 슬라이드 · 지면 에디션 · 내장 서체를 반영한 1:1 출력본을 준비하고 있습니다…
              </p>
            </div>
          ) : error ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-center p-6">
              <p className="text-sm font-bold text-[#FCA5A5]">{error}</p>
              <button
                type="button"
                onClick={onRetry}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-extrabold cursor-pointer"
              >
                다시 불러오기
              </button>
            </div>
          ) : html ? (
            <iframe
              ref={iframeRef}
              title="Basic IM 1:1 인쇄 미리보기"
              srcDoc={html}
              className="w-full h-full border-0 bg-[#1E293B]"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
