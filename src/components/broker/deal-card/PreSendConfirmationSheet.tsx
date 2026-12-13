'use client';

/**
 * Pre-Send Confirmation Sheet — 간결한 카카오톡 보내기 확인 창
 *
 * - 자동 저장 완료 및 지번·건물명 보호 점검을 백그라운드에서 수행
 * - 문제가 있을 때만 수정 안내 표시
 * - 주 버튼: [카카오톡으로 보내기] (실제 Kakao SDK 공유 + 클립보드 폴백)
 * - 보조 버튼: [링크 복사] (실제 클립보드 성공 여부 확인)
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import {
  computeCard4Hash,
  generateAiOgHeadline,
  type Card4Data,
} from '@/lib/deal-card/card4-schema';
import { findExactAskingPriceLeakages } from '@/lib/deal-card/blind-guard';
import {
  evaluateDealCardReadiness,
  projectPublicDealCardDisplay,
} from '@/lib/deal-card/readiness';
import { repairDealCardLine } from '@/lib/deal-card/copy-limits';
import { DealCardLineText } from '@/components/broker/deal-card/DealCardLineText';
import { copyText, COPY_FAILED_MESSAGE } from '@/lib/ux/clipboard';
import { getSiteOrigin, shareKakaoFeed } from '@/lib/kakao/share';
import { TERMS } from '@/lib/ux/lexicon';

export interface PreSendPublishError {
  message: string;
  code?: string;
}

export interface PreSendConfirmationSheetProps {
  isOpen: boolean;
  onClose: () => void;
  card4: Card4Data;
  dealId: string;
  isSaved: boolean;
  isPublished?: boolean;
  managementName?: string;
  internalCode?: string;
  onFlushSave: () => Promise<boolean>;
  resolveEffectiveDealId?: () => string;
  onEnsureCanonicalId?: () => Promise<string | null>;
  onAutoMask?: () => void;
  onJumpToField?: (unitId: string, fieldLabel?: string) => void;
  onSendToSelf?: () => Promise<void>;
  onSendToClient?: () => void | boolean | Promise<boolean | void>;
  onCopyLink?: () => void | boolean | Promise<boolean | void>;
  onAfterCopy?: () => void;
  publishError?: PreSendPublishError | null;
  onClearPublishError?: () => void;
}

export function PreSendConfirmationSheet({
  isOpen,
  onClose,
  card4,
  dealId,
  isSaved,
  isPublished = false,
  managementName,
  internalCode,
  onFlushSave,
  resolveEffectiveDealId,
  onEnsureCanonicalId,
  onAutoMask,
  onJumpToField,
  onSendToClient,
  onCopyLink,
  onAfterCopy,
  publishError,
  onClearPublishError,
}: PreSendConfirmationSheetProps) {
  const [flushResult, setFlushResult] = useState<{
    target: Card4Data;
    status: 'done' | 'failed';
  } | null>(null);
  const [manualFlushing, setManualFlushing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [feedbackTone, setFeedbackTone] = useState<'info' | 'error'>('info');
  const [publishedShareUrl, setPublishedShareUrl] = useState<string | null>(null);
  const [lastCopyPayload, setLastCopyPayload] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const primaryBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const dealIdRef = useRef<string>(dealId);
  dealIdRef.current = dealId;

  const handleClose = useCallback(() => {
    setActionFeedback(null);
    setPublishedShareUrl(null);
    setLastCopyPayload(null);
    setIsSubmitting(false);
    setManualFlushing(false);
    setFlushResult(null);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) {
      setPublishedShareUrl(null);
      setLastCopyPayload(null);
    }
  }, [isOpen, dealId]);

  const readiness = evaluateDealCardReadiness(card4);
  const { blindResult, missingRequired } = readiness;
  const sensitiveWarnings = blindResult.violations;
  const hasAskingPriceLeakageInCopy = [...card4.points, card4.headline || ''].some(
    (txt) => findExactAskingPriceLeakages(txt).length > 0,
  );

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const focusInitial = () => {
      if (primaryBtnRef.current && !primaryBtnRef.current.disabled) {
        primaryBtnRef.current.focus();
      } else {
        closeBtnRef.current?.focus();
      }
    };
    const raf = window.requestAnimationFrame(focusInitial);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [isOpen, handleClose]);

  const onFlushSaveRef = useRef(onFlushSave);
  useEffect(() => {
    onFlushSaveRef.current = onFlushSave;
  }, [onFlushSave]);

  const onEnsureCanonicalIdRef = useRef(onEnsureCanonicalId);
  useEffect(() => {
    onEnsureCanonicalIdRef.current = onEnsureCanonicalId;
  }, [onEnsureCanonicalId]);

  useEffect(() => {
    if (!isOpen) return;
    if (isSaved) {
      if (dealIdRef.current.startsWith('bld-') && onEnsureCanonicalIdRef.current) {
        void onEnsureCanonicalIdRef.current().catch(() => null);
      }
      return;
    }

    let cancelled = false;
    onFlushSaveRef
      .current()
      .then((ok) => {
        if (!cancelled) {
          setFlushResult({ target: card4, status: ok ? 'done' : 'failed' });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFlushResult({ target: card4, status: 'failed' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, isSaved, card4]);

  if (!isOpen) return null;

  const saveStepState: 'pending' | 'flushing' | 'done' | 'failed' = manualFlushing
    ? 'flushing'
    : isSaved
    ? 'done'
    : flushResult && flushResult.target === card4
    ? flushResult.status
    : 'flushing';

  const publicDisplay = projectPublicDealCardDisplay(card4);
  const publicOgHash = card4.disclosurePolicy
    ? computeCard4Hash({
        ...card4,
        publicArea: publicDisplay.area,
        publicRegion: publicDisplay.region,
      })
    : card4.card4_hash;

  const resolveShareUrls = async (): Promise<{ publicUrl: string; ogImageUrl: string }> => {
    let effectiveId = resolveEffectiveDealId?.() || dealIdRef.current || dealId;
    if (effectiveId.startsWith('bld-') && onEnsureCanonicalIdRef.current) {
      const promoted = await onEnsureCanonicalIdRef.current().catch(() => null);
      if (promoted && !promoted.startsWith('bld-')) {
        effectiveId = promoted;
      } else {
        effectiveId = resolveEffectiveDealId?.() || dealIdRef.current || effectiveId;
      }
    }
    const safeOrigin = getSiteOrigin();
    return {
      publicUrl: `${safeOrigin}/dc/${effectiveId}`,
      ogImageUrl: `${safeOrigin}/api/og/deal/${effectiveId}/kakao-v2${
        publicOgHash ? `?v=sz2-${publicOgHash}` : '?v=sz2'
      }`,
    };
  };
  const resolvedRegion = publicDisplay.region;
  const resolvedArea = publicDisplay.area;
  const headlineDisplay =
    publicDisplay.headline ||
    repairDealCardLine(card4.headline) ||
    generateAiOgHeadline(card4);

  const isAllValid =
    Boolean(dealId) &&
    saveStepState === 'done' &&
    readiness.canPublish;

  const handleRetrySave = async () => {
    setManualFlushing(true);
    const ok = await onFlushSave().catch(() => false);
    setManualFlushing(false);
    setFlushResult({ target: card4, status: ok ? 'done' : 'failed' });
  };

  const handleCopy = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setActionFeedback(null);
    onClearPublishError?.();
    try {
      const published = onCopyLink ? (await Promise.resolve(onCopyLink())) !== false : true;
      if (!published) {
        setFeedbackTone('error');
        setActionFeedback('링크를 발행할 수 없어 복사하지 않았습니다. 아래 안내를 먼저 확인해 주세요.');
        return;
      }
      const { publicUrl: targetPublicUrl } = await resolveShareUrls();
      setPublishedShareUrl(targetPublicUrl);
      setLastCopyPayload(targetPublicUrl);
      const ok = await copyText(targetPublicUrl);
      if (ok) {
        setFeedbackTone('info');
        setActionFeedback('✓ 링크를 복사했어요. 카카오톡 대화창에 붙여넣어 보내세요.');
        onAfterCopy?.();
      } else {
        setFeedbackTone('error');
        setActionFeedback(`공개 링크는 열렸습니다. ${COPY_FAILED_MESSAGE}`);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const buildKakaoSummaryText = (targetPublicUrl: string): string => {
    const specLine = [resolvedRegion, card4.use, resolvedArea, card4.priceBand]
      .map((s) => (s || '').trim())
      .filter(Boolean)
      .join(' · ');
    const validPts = (card4.points || [])
      .map((p) => (p || '').trim())
      .filter(Boolean)
      .slice(0, 3);
    const lines: string[] = [
      `[블라인드 매물 안내] ${headlineDisplay}`,
      ...(specLine ? [specLine] : []),
      ...validPts.map((p) => `• ${p}`),
      `▶ 매물 요약 바로 보기: ${targetPublicUrl}`,
    ];
    return lines.join('\n');
  };

  const handleCopySummary = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setActionFeedback(null);
    onClearPublishError?.();
    try {
      const published = onCopyLink ? (await Promise.resolve(onCopyLink())) !== false : true;
      if (!published) {
        setFeedbackTone('error');
        setActionFeedback('링크를 발행할 수 없어 복사하지 않았습니다. 아래 안내를 먼저 확인해 주세요.');
        return;
      }
      const { publicUrl: targetPublicUrl } = await resolveShareUrls();
      const summaryText = buildKakaoSummaryText(targetPublicUrl);
      setPublishedShareUrl(targetPublicUrl);
      setLastCopyPayload(summaryText);
      const ok = await copyText(summaryText);
      if (ok) {
        setFeedbackTone('info');
        setActionFeedback('✓ 카톡 3줄 요약문과 링크를 함께 복사했어요.');
        onAfterCopy?.();
      } else {
        setFeedbackTone('error');
        setActionFeedback(`공개 링크는 열렸습니다. ${COPY_FAILED_MESSAGE}`);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleKakaoSend = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setActionFeedback(null);
    onClearPublishError?.();
    try {
      const sendHandler = onSendToClient ?? onCopyLink;
      const published = sendHandler ? (await Promise.resolve(sendHandler())) !== false : true;
      if (!published) {
        setFeedbackTone('error');
        setActionFeedback('발행 조건을 먼저 확인한 뒤 다시 보내 주세요.');
        return;
      }
      const { publicUrl: targetPublicUrl, ogImageUrl: targetOgImageUrl } =
        await resolveShareUrls();
      const summaryText = buildKakaoSummaryText(targetPublicUrl);
      const outcome = await shareKakaoFeed({
        title: headlineDisplay,
        imageUrl: targetOgImageUrl,
        url: targetPublicUrl,
        buttonTitle: '자세히 보기',
        fallbackText: summaryText,
      });

      if (outcome === 'kakao') {
        setPublishedShareUrl(targetPublicUrl);
        setLastCopyPayload(targetPublicUrl);
        setFeedbackTone('info');
        setActionFeedback('✓ 카카오톡 공유 창을 열었어요 (발행됨 · 링크 공개 중).');
      } else if (outcome === 'copied') {
        setPublishedShareUrl(targetPublicUrl);
        setLastCopyPayload(summaryText);
        setFeedbackTone('info');
        setActionFeedback('✓ 링크를 복사했어요. 카카오톡 대화창에 붙여넣어 보내세요.');
        onAfterCopy?.();
      } else {
        setPublishedShareUrl(targetPublicUrl);
        setLastCopyPayload(summaryText);
        setFeedbackTone('error');
        setActionFeedback(`공개 링크는 열렸습니다. ${COPY_FAILED_MESSAGE}`);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="presend-modal-title"
      data-testid="presend-confirmation-sheet"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="배경 눌러 닫기"
        data-modal-backdrop="true"
        style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
        onClick={handleClose}
        className="fixed inset-0 min-h-[44px] w-full h-full border-0 p-0 cursor-default"
      />
      <div
        ref={dialogRef}
        className="relative z-10 w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-white rounded-3xl border border-slate-300 shadow-2xl p-6 sm:p-8 space-y-6"
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 pb-4">
          <div>
            <h2 id="presend-modal-title" className="text-2xl font-bold text-slate-900">
              카톡으로 보낼까요?
            </h2>
            <p
              data-testid="presend-target-identity"
              className="text-sm font-bold text-[#1D4ED8] mt-1 break-keep"
            >
              {[
                internalCode ? `[${internalCode}]` : null,
                managementName || null,
                resolvedRegion || '지역 미입력',
                headlineDisplay,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p className="text-sm text-slate-600 mt-0.5">
              카카오톡으로 보내기 전에 썸네일과 한 줄 제목을 한 번 더 확인해 주세요
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            data-testid="presend-close-btn"
            onClick={handleClose}
            className="min-h-[48px] min-w-[48px] flex items-center justify-center text-slate-500 hover:text-slate-800 p-2 rounded-xl hover:bg-slate-100 transition cursor-pointer"
            aria-label="닫기"
          >
            ✕
          </button>
        </div>

        {/* 3 Clear Preview Blocks (COMMON-08): 1. 카톡 말풍선 / 2. 복사될 요약문+상세 / 3. 숨기는 비공개 정보 */}
        <div className="space-y-4">
          <div data-testid="presend-block-bubble" className="space-y-1.5">
            <p className="text-sm font-extrabold text-slate-800">1. 카톡 말풍선 (썸네일 · 한 줄 제목)</p>
            <div className="rounded-2xl overflow-hidden border border-slate-300 bg-slate-50 text-slate-900">
              <div className="grid grid-cols-2 border-b border-slate-200">
                <div className="p-3.5 border-r border-slate-200 text-center">
                  <p className="text-sm font-semibold text-slate-700">{TERMS.regionLabel}</p>
                  <p className="text-lg font-extrabold text-slate-900 mt-0.5 break-keep">
                    {resolvedRegion || '—'}
                  </p>
                </div>
                <div className="p-3.5 text-center">
                  <p className="text-sm font-semibold text-slate-700">{TERMS.useLabel}</p>
                  <p className="text-lg font-extrabold text-sky-900 mt-0.5 break-keep">
                    {card4.use || '—'}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2">
                <div
                  data-testid="presend-area-chip"
                  className="p-3.5 border-r border-slate-200 text-center"
                >
                  <p className="text-sm font-semibold text-slate-700">{TERMS.areaLabel}</p>
                  <p
                    className={`text-lg font-extrabold mt-0.5 break-keep ${
                      resolvedArea ? 'text-slate-900' : 'text-slate-500'
                    }`}
                  >
                    {resolvedArea || '— (미입력)'}
                  </p>
                </div>
                <div className="p-3.5 text-center">
                  <p className="text-sm font-semibold text-slate-700">{TERMS.priceLabel}</p>
                  <p className="text-lg font-extrabold text-amber-900 mt-0.5 break-keep">
                    {publicDisplay.priceBand || card4.priceBand || '—'}
                  </p>
                </div>
              </div>
              <div className="bg-white text-slate-900 px-4 py-3 border-t border-slate-200">
                <DealCardLineText
                  text={headlineDisplay}
                  preRepaired
                  className="text-base font-extrabold"
                />
              </div>
            </div>
          </div>

          <div
            data-testid="presend-block-summary"
            className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2"
          >
            <p className="text-sm font-extrabold text-slate-800">2. 복사될 요약문 + 받는 화면 상세</p>
            {Array.isArray(card4.points) && card4.points.some((p) => p && p.trim()) ? (
              <ul className="space-y-1 text-sm font-medium text-slate-700">
                {card4.points
                  .map((p) => (p || '').trim())
                  .filter(Boolean)
                  .slice(0, 3)
                  .map((pt, idx) => (
                    <li key={idx} className="break-keep">
                      {idx + 1}. {pt}
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">장점 3줄이 아직 비어 있습니다.</p>
            )}
          </div>

          <div
            data-testid="presend-block-private"
            className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-1 text-sm text-emerald-950"
          >
            <p className="font-extrabold">3. 숨기는 비공개 정보 (고객 화면 제외)</p>
            <p className="font-medium break-keep">
              🔒 지번·도로명 건물번호·건물 고유명·원본 메모·소유주 연락처·관리 별칭은 고객에게 절대 나가지 않습니다.
            </p>
          </div>
        </div>

        {/* Validation / Save Alerts (only shown when something needs attention) */}
        {missingRequired.length > 0 && (
          <div
            role="alert"
            className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-sm font-semibold flex flex-wrap items-center justify-between gap-2"
          >
            <span>⚠ {missingRequired.join(', ')} 항목을 먼저 입력해 주세요.</span>
            {onJumpToField && (
              <button
                type="button"
                data-testid="presend-jump-missing-btn"
                onClick={() => {
                  const firstMissing = missingRequired[0];
                  const unitId =
                    firstMissing === TERMS.regionLabel
                      ? 'dc-unit-region'
                      : firstMissing === TERMS.useLabel
                      ? 'dc-unit-use'
                      : 'dc-unit-price';
                  handleClose();
                  onJumpToField(unitId, firstMissing);
                }}
                className="min-h-[44px] px-3 py-1.5 rounded-lg border border-amber-400 bg-white hover:bg-amber-100 text-amber-950 font-bold cursor-pointer shrink-0"
              >
                입력칸으로 이동
              </button>
            )}
          </div>
        )}

        {missingRequired.length === 0 && !readiness.hasArea && (
          <div
            role="status"
            data-testid="presend-area-advisory"
            className="p-3.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-sm font-semibold flex flex-wrap items-center justify-between gap-2"
          >
            <span>참고: 면적 칸이 비어 있어 고객 카드에 &apos;—&apos;로 표시됩니다.</span>
            <button
              type="button"
              data-testid="presend-jump-area-btn"
              onClick={() => {
                handleClose();
                onJumpToField?.('dc-unit-area', TERMS.areaLabel);
              }}
              className="min-h-[44px] px-3 py-1.5 rounded-lg border border-amber-400 bg-white hover:bg-amber-100 text-amber-950 text-sm font-bold transition cursor-pointer shrink-0"
            >
              돌아가 면적 채우기
            </button>
          </div>
        )}

        {readiness.priceConflicts.length > 0 && (
          <div
            role="alert"
            data-testid="presend-price-conflict-alert"
            className="p-4 rounded-xl border border-red-300 bg-red-50 text-red-900 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <p className="text-base font-bold">
                ⚠ 공개 가격과 문구 안의 호가가 서로 다릅니다
              </p>
              {onJumpToField && (
                <button
                  type="button"
                  data-testid="presend-jump-price-conflict-btn"
                  onClick={() => {
                    const firstConflict = readiness.priceConflicts[0];
                    const unitId =
                      typeof firstConflict?.pointIndex === 'number'
                        ? `dc-unit-point-${firstConflict.pointIndex}`
                        : 'dc-unit-headline';
                    handleClose();
                    onJumpToField(unitId, firstConflict?.fieldLabel || '호가를 맞출 문구');
                  }}
                  className="min-h-[44px] px-3 py-1.5 rounded-lg border border-red-400 bg-white hover:bg-red-100 text-red-900 text-sm font-bold cursor-pointer"
                >
                  해당 칸으로 이동
                </button>
              )}
            </div>
            <ul className="space-y-1">
              {readiness.priceConflicts.map((c, idx) => (
                <li key={idx} className="text-sm text-red-800 font-medium break-keep">
                  • {c.reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        {(sensitiveWarnings.length > 0 || !blindResult.isValid) && (
          <div
            role="alert"
            data-testid="presend-blind-alert"
            className="p-4 rounded-xl border border-red-300 bg-red-50 text-red-900 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <p className="text-base font-bold">
                ⚠ 건물 위치 또는 호가가 드러날 수 있는 표현을 고쳐 주세요
              </p>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {hasAskingPriceLeakageInCopy && onAutoMask && (
                  <button
                    type="button"
                    data-testid="presend-fix-asking-price-btn"
                    onClick={onAutoMask}
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-red-400 bg-white hover:bg-red-100 text-red-900 text-sm font-extrabold transition cursor-pointer"
                  >
                    가격 구간으로 맞추기
                  </button>
                )}
                {onAutoMask && (
                  <button
                    type="button"
                    data-testid="presend-auto-mask-btn"
                    onClick={onAutoMask}
                    className="min-h-[48px] px-3.5 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-sm font-extrabold transition cursor-pointer"
                  >
                    민감정보 자동으로 가리기
                  </button>
                )}
                {onJumpToField && (
                  <button
                    type="button"
                    data-testid="presend-jump-blind-btn"
                    onClick={() => {
                      const firstIdx = sensitiveWarnings[0]?.pointIndex;
                      const unitId =
                        firstIdx === 0 || firstIdx === 1 || firstIdx === 2
                          ? `dc-unit-point-${firstIdx}`
                          : 'dc-unit-headline';
                      handleClose();
                      onJumpToField(unitId, '문구 수정');
                    }}
                    className="min-h-[44px] px-3 py-1.5 rounded-lg border border-red-400 bg-white hover:bg-red-100 text-red-900 text-sm font-bold cursor-pointer"
                  >
                    해당 칸으로 이동
                  </button>
                )}
              </div>
            </div>
            <ul className="space-y-1">
              {sensitiveWarnings.map((v, i) => (
                <li key={i} className="text-sm text-red-800 font-medium">
                  • {v.reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        {!readiness.priceBandValid && (
          <div
            role="alert"
            data-testid="presend-priceband-alert"
            className="p-4 rounded-xl border border-red-300 bg-red-50 text-red-900 flex flex-wrap items-center justify-between gap-2.5"
          >
            <div className="space-y-1">
              <p className="text-base font-bold">⚠ 블라인드 가격 구간을 확인해 주세요</p>
              <p className="text-sm text-red-800 font-medium">
                {readiness.priceBandReason || '정확한 매매가를 직접 노출하지 않고 5% 이상 구간으로 입력해 주세요.'}
              </p>
            </div>
            {onJumpToField && (
              <button
                type="button"
                data-testid="presend-jump-priceband-btn"
                onClick={() => {
                  handleClose();
                  onJumpToField('dc-unit-price', TERMS.priceLabel);
                }}
                className="min-h-[44px] px-3 py-1.5 rounded-lg border border-red-400 bg-white hover:bg-red-100 text-red-900 text-sm font-bold cursor-pointer shrink-0"
              >
                가격 구간으로 맞추기
              </button>
            )}
          </div>
        )}

        {publishError && (
          <div
            role="alert"
            data-testid="presend-publish-error"
            className="p-4 rounded-xl border border-red-300 bg-red-50 text-red-900 space-y-2.5"
          >
            <p className="text-sm font-bold leading-relaxed">⚠ {publishError.message}</p>
            {publishError.code === 'STATUTORY_DISCLOSURE_INCOMPLETE' && (
              <Link
                href="/broker/profile"
                data-testid="presend-profile-link"
                onClick={handleClose}
                className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-red-700 hover:bg-red-800 px-4 py-2 text-sm font-extrabold text-white transition"
              >
                중개사 프로필 완성하기 →
              </Link>
            )}
          </div>
        )}

        {saveStepState === 'flushing' && (
          <p className="text-sm font-semibold text-slate-600" role="status">
            변경 내용을 저장하고 있어요…
          </p>
        )}

        {saveStepState === 'failed' && (
          <div
            role="alert"
            className="p-3.5 rounded-xl border border-red-300 bg-red-50 flex items-center justify-between gap-3"
          >
            <span className="text-sm font-bold text-red-900">
              ⚠ 저장이 완료되지 않았어요.
            </span>
            <button
              type="button"
              onClick={handleRetrySave}
              className="min-h-[48px] px-4 py-2 rounded-lg bg-red-700 text-white text-sm font-bold hover:bg-red-800 transition"
            >
              다시 저장
            </button>
          </div>
        )}

        {actionFeedback && (
          <div
            className={`p-3.5 rounded-xl border text-sm font-semibold ${
              feedbackTone === 'error'
                ? 'bg-red-50 border-red-300 text-red-900'
                : 'bg-blue-50 border-blue-200 text-blue-900'
            }`}
            role="status"
          >
            {actionFeedback}
          </div>
        )}

        {publishedShareUrl && (
          <div
            data-testid="presend-published-url-box"
            className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5"
          >
            <div className="text-sm font-bold text-slate-800">공개 링크</div>
            <div
              data-testid="presend-published-url-text"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-900 select-all break-all"
            >
              {publishedShareUrl}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={publishedShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="presend-open-public-btn"
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-900 hover:bg-slate-100 transition"
              >
                새 창 열기 ↗
              </a>
              <button
                type="button"
                data-testid="presend-re-copy-btn"
                onClick={async () => {
                  const textToCopy = lastCopyPayload || publishedShareUrl;
                  const ok = await copyText(textToCopy);
                  setFeedbackTone(ok ? 'info' : 'error');
                  setActionFeedback(
                    ok
                      ? '✓ 링크를 복사했어요. 카카오톡 대화창에 붙여넣어 보내세요.'
                      : COPY_FAILED_MESSAGE
                  );
                }}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-900 hover:bg-slate-100 transition cursor-pointer"
              >
                다시 복사
              </button>
            </div>
          </div>
        )}

        {/* Primary & Secondary Actions */}
        <div className="pt-1 space-y-3">
          <button
            ref={primaryBtnRef}
            type="button"
            data-testid="presend-kakao-btn"
            onClick={handleKakaoSend}
            disabled={!isAllValid || isSubmitting}
            className="w-full min-h-[52px] px-5 py-3 rounded-xl bg-yellow-400 hover:bg-yellow-500 text-slate-900 text-base font-black shadow-sm transition active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>
              {isSubmitting
                ? '발행 확인 중…'
                : isPublished
                ? '카톡으로 다시 공유'
                : '공개 링크 만들고 카톡 공유'}
            </span>
          </button>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="presend-copy-summary-btn"
              onClick={handleCopySummary}
              disabled={!isAllValid || isSubmitting}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-900 text-base font-bold transition active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>{isPublished ? '요약문+링크 다시 복사' : '요약문+링크 복사'}</span>
            </button>

            <button
              type="button"
              data-testid="presend-copy-btn"
              onClick={handleCopy}
              disabled={!isAllValid || isSubmitting}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 text-base font-semibold transition active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>{isPublished ? '링크 다시 복사' : '공개 링크 만들고 복사'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
