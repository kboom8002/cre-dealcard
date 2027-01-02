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
import {
  evaluateDealCardReadiness,
  projectPublicDealCardDisplay,
  splitSemanticAreaRangeLabel,
} from '@/lib/deal-card/readiness';
import {
  DEALCARD_SURFACE_LABELS,
  projectDealCardSurface,
} from '@/lib/deal-card/surface-projector';
import type { BlindViolation } from '@/lib/deal-card/blind-guard';
import {
  scanClientCard4BlindViolations,
  type RedactionEntitiesInput,
} from '@/lib/deal-card/memo-redaction-chips';
import { reconcileAreaAgainstLinkedIm } from '@/lib/deal-card/area-band-reconcile';
import type { Card4ImReconciliationResult } from '@/lib/deal-card/memo-pairing';
import { repairDealCardLine } from '@/lib/deal-card/copy-limits';
import { DealCardLineText } from '@/components/broker/deal-card/DealCardLineText';
import { copyText, COPY_FAILED_MESSAGE } from '@/lib/ux/clipboard';
import { getSiteOrigin, shareKakaoFeed } from '@/lib/kakao/share';
import { formatRelativeKo, TERMS } from '@/lib/ux/lexicon';
import { validateBrokerStatutoryFields } from '@/lib/legal/broker-statutory-disclosure';
import { StatutoryDisclosureRecoveryModal } from '@/components/broker/StatutoryDisclosureRecoveryModal';

export interface PreSendPublishError {
  message: string;
  code?: string;
}

export interface PreSendPublishedSnapshotSummary {
  isPublished: boolean;
  publishedAt?: string | null;
  version?: number | null;
  headline?: string | null;
  area?: string | null;
  priceBand?: string | null;
  hasUnpublishedEdits?: boolean;
}

export interface PreSendExpectedRevision {
  version?: number | null;
  card4Hash?: string | null;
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
  isStaleRevision?: boolean;
  imReconciliation?: Card4ImReconciliationResult | null;
  imVerificationPending?: boolean;
  currentPublishedSnapshotSummary?: PreSendPublishedSnapshotSummary | null;
  expectedRevision?: PreSendExpectedRevision | number | null;
  onSyncAreaFromIm?: (targetPyung: number, targetBand: string) => Promise<boolean> | boolean;
  onStatutoryCompleted?: () => void;
  statutoryMissingLabels?: string[];
  onCreateLinkedIm?: () => void;
  isCreatingLinkedIm?: boolean;
  hasLinkedIm?: boolean;
  /** Redacted private memo tokens surfaced inside Airlock Block 3 (AD-05). */
  redactedMemoTokens?: readonly string[];
  memoText?: string;
  extractedPrivateEntities?: RedactionEntitiesInput | null;
}

const SYNTHETIC_PRIVATE_MARKER_RE = /\b(?:TEST-PRIVATE|QA-PRIVATE|QA-SECRET|QA-HIDDEN|QA-EXIF)-[A-Z0-9-]+\b/gi;

function detectSyntheticPrivateMarkerViolations(card4: Card4Data): BlindViolation[] {
  const pts = Array.isArray(card4.points)
    ? [card4.points[0] || '', card4.points[1] || '', card4.points[2] || '']
    : ['', '', ''];
  const slots: Array<{ text: string; pointIndex: number }> = [
    { text: pts[0], pointIndex: 0 },
    { text: pts[1], pointIndex: 1 },
    { text: pts[2], pointIndex: 2 },
    { text: card4.region || '', pointIndex: 3 },
    { text: card4.use || '', pointIndex: 4 },
    { text: card4.area || '', pointIndex: 5 },
    ...(card4.headline ? [{ text: card4.headline, pointIndex: 6 }] : []),
  ];
  const out: BlindViolation[] = [];
  for (const slot of slots) {
    const cleanText = slot.text.trim();
    if (!cleanText) continue;
    SYNTHETIC_PRIVATE_MARKER_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = SYNTHETIC_PRIVATE_MARKER_RE.exec(cleanText)) !== null) {
      out.push({
        pointIndex: slot.pointIndex,
        pointText: cleanText,
        keyword: m[0],
        reason: `비공개 표식(${m[0]})이 포함되어 있어 고객 공개 전 수정이 필요합니다.`,
        severity: 'error',
      });
    }
  }
  return out;
}

function resolveBlindViolationUnitId(pointIndex?: number): string {
  if (pointIndex === 0 || pointIndex === 1 || pointIndex === 2) {
    return `dc-unit-point-${pointIndex}`;
  }
  if (pointIndex === 3) return 'dc-unit-region';
  if (pointIndex === 4) return 'dc-unit-use';
  if (pointIndex === 5) return 'dc-unit-area';
  return 'dc-unit-headline';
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
  isStaleRevision = false,
  imReconciliation = null,
  imVerificationPending = false,
  currentPublishedSnapshotSummary = null,
  expectedRevision = null,
  onSyncAreaFromIm,
  onStatutoryCompleted,
  statutoryMissingLabels = [],
  onCreateLinkedIm,
  isCreatingLinkedIm = false,
  hasLinkedIm = false,
  redactedMemoTokens = [],
  memoText = '',
  extractedPrivateEntities = null,
}: PreSendConfirmationSheetProps) {
  const [statutoryModalOpen, setStatutoryModalOpen] = useState(false);
  const [inlineStatDone, setInlineStatDone] = useState(false);
  const [inlineStatLoading, setInlineStatLoading] = useState(false);
  const [inlineStatSaving, setInlineStatSaving] = useState(false);
  const [inlineStatError, setInlineStatError] = useState<string | null>(null);
  const [inlineStatShowAll, setInlineStatShowAll] = useState(false);
  const [inlineStatForm, setInlineStatForm] = useState({
    displayName: '',
    company: '',
    representativeName: '',
    officeRegNumber: '',
    officeAddress: '',
    phone: '',
  });
  const [isSyncingArea, setIsSyncingArea] = useState(false);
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
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const primaryBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const skipRestoreFocusRef = useRef(false);
  const prevProjectionKeyRef = useRef<string>('');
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

  const handleCloseRef = useRef(handleClose);
  handleCloseRef.current = handleClose;

  useEffect(() => {
    if (!isOpen) {
      setPublishedShareUrl(null);
      setLastCopyPayload(null);
      setInlineStatDone(false);
      setInlineStatError(null);
      setInlineStatShowAll(false);
    }
  }, [isOpen, dealId]);

  const rawHasStatutoryBlock =
    !isPublished &&
    !inlineStatDone &&
    (statutoryMissingLabels.some((s) => Boolean(s && s.trim())) ||
      publishError?.code === 'STATUTORY_DISCLOSURE_INCOMPLETE');

  useEffect(() => {
    if (!isOpen || !rawHasStatutoryBlock) return;
    let cancelled = false;
    setInlineStatLoading(true);
    setInlineStatError(null);
    fetch('/api/broker/profile', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: Record<string, unknown> | null) => {
        if (cancelled || !json) return;
        const raw = ((json.profile ?? json.data ?? json) || {}) as Record<string, unknown>;
        const brokerSub = (raw.broker && typeof raw.broker === 'object' ? raw.broker : {}) as Record<string, unknown>;
        const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
        const disp = str(raw.display_name);
        setInlineStatForm({
          displayName: disp,
          company: str(raw.company ?? raw.office_name ?? brokerSub.office_name),
          representativeName: str(raw.representative_name ?? brokerSub.representative_name) || disp,
          officeRegNumber: str(
            raw.office_reg_number ??
              brokerSub.office_reg_number ??
              raw.license_number ??
              brokerSub.license_number,
          ),
          officeAddress: str(raw.office_address ?? brokerSub.office_address),
          phone: str(raw.phone),
        });
      })
      .catch(() => {
        // user can enter directly
      })
      .finally(() => {
        if (!cancelled) setInlineStatLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, rawHasStatutoryBlock]);

  const readiness = evaluateDealCardReadiness(card4);
  const { blindResult, missingRequired } = readiness;
  const syntheticViolations = detectSyntheticPrivateMarkerViolations(card4).filter(
    (sv) =>
      !blindResult.violations.some(
        (bv) =>
          bv.pointIndex === sv.pointIndex &&
          bv.keyword &&
          sv.keyword &&
          (bv.keyword.includes(sv.keyword) || sv.keyword.includes(bv.keyword)),
      ),
  );
  const extraClientViolations = scanClientCard4BlindViolations({
    headline: card4.headline,
    points: card4.points,
    region: card4.region,
    area: card4.area,
    areaMode: card4.disclosurePolicy?.areaMode ?? null,
    landAreaPyung: card4.landAreaPyung ?? null,
    gfaPyung: card4.gfaPyung ?? null,
    memoText,
    extraEntities: extractedPrivateEntities,
  }).filter(
    (ev) =>
      ![...blindResult.violations, ...syntheticViolations].some(
        (bv) =>
          bv.pointIndex === ev.pointIndex &&
          ((bv.keyword && ev.keyword && (bv.keyword.includes(ev.keyword) || ev.keyword.includes(bv.keyword))) ||
            bv.reason === ev.reason),
      ),
  );
  const sensitiveWarnings = [
    ...blindResult.violations,
    ...syntheticViolations,
    ...extraClientViolations,
  ];

  // Open/close transition lifecycle ONLY: reset scrollTop=0 & focus top heading on false -> true;
  // restore opener focus ONLY on true -> false (never on mid-open re-renders or copy state updates).
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      skipRestoreFocusRef.current = false;
      previousFocusRef.current =
        typeof document !== 'undefined' &&
        document.activeElement instanceof HTMLElement &&
        !dialogRef.current?.contains(document.activeElement)
          ? document.activeElement
          : previousFocusRef.current;

      const focusInitial = (onlyIfFocusUnmoved: boolean) => {
        if (onlyIfFocusUnmoved && skipRestoreFocusRef.current) return;
        if (dialogRef.current) {
          dialogRef.current.scrollTop = 0;
        }
        if (
          onlyIfFocusUnmoved &&
          typeof document !== 'undefined' &&
          document.activeElement instanceof HTMLElement &&
          dialogRef.current?.contains(document.activeElement) &&
          document.activeElement !== titleRef.current
        ) {
          return;
        }
        const topFocusTarget = titleRef.current ?? closeBtnRef.current;
        topFocusTarget?.focus?.({ preventScroll: true });
      };

      focusInitial(false);
      const raf = window.requestAnimationFrame(() => focusInitial(true));
      return () => {
        window.cancelAnimationFrame(raf);
      };
    }

    if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      const shouldSkipRestore = skipRestoreFocusRef.current;
      skipRestoreFocusRef.current = false;
      const opener = previousFocusRef.current;
      previousFocusRef.current = null;
      if (!shouldSkipRestore) {
        opener?.focus?.({ preventScroll: true });
      }
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        const shouldSkipRestore = skipRestoreFocusRef.current;
        skipRestoreFocusRef.current = false;
        const opener = previousFocusRef.current;
        previousFocusRef.current = null;
        if (!shouldSkipRestore) {
          opener?.focus?.({ preventScroll: true });
        }
      }
    };
  }, []);

  // Stable keyboard focus trap & Escape handler (does not re-bind on handleClose / copy state updates)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCloseRef.current();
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
        const active = document.activeElement;
        if (!active || !dialogRef.current.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus({ preventScroll: true });
          return;
        }
        if (active === titleRef.current) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
          return;
        }
        if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const onFlushSaveRef = useRef(onFlushSave);
  useEffect(() => {
    onFlushSaveRef.current = onFlushSave;
  }, [onFlushSave]);

  const onEnsureCanonicalIdRef = useRef(onEnsureCanonicalId);
  useEffect(() => {
    onEnsureCanonicalIdRef.current = onEnsureCanonicalId;
  }, [onEnsureCanonicalId]);

  const isStaleConflict =
    Boolean(isStaleRevision) || publishError?.code === 'VERSION_CONFLICT';

  const surface = projectDealCardSurface(card4);
  const publicDisplay = surface.publicDisplay;
  const resolvedRegion = publicDisplay.region;
  const resolvedUse = publicDisplay.use;
  const areaCellLabel = surface.areaLabel;
  const resolvedArea = surface.areaValue === '—' ? '' : surface.areaValue;
  const resolvedPriceBand = publicDisplay.priceBand;
  const resolvedPoints = publicDisplay.points
    .map((p) => (p || '').trim())
    .filter(Boolean)
    .slice(0, 3);
  const headlineDisplay =
    (publicDisplay.headline ? repairDealCardLine(publicDisplay.headline) : '') ||
    publicDisplay.headline ||
    repairDealCardLine(card4.headline) ||
    generateAiOgHeadline(card4);
  const areaParts = surface.areaParts;
  const areaSqmSuffix = surface.areaSqmSuffix;
  const publicOgHash = card4.disclosurePolicy
    ? computeCard4Hash({
        ...card4,
        publicArea: publicDisplay.area,
        publicRegion: publicDisplay.region,
      })
    : card4.card4_hash;

  const currentProjectionKey = [
    dealId,
    String(card4.card4_version ?? ''),
    String(publicOgHash ?? ''),
    resolvedRegion,
    resolvedUse,
    resolvedArea,
    resolvedPriceBand,
    headlineDisplay,
    resolvedPoints.join('|'),
  ].join('::');

  useEffect(() => {
    if (!prevProjectionKeyRef.current) {
      prevProjectionKeyRef.current = currentProjectionKey;
      return;
    }
    if (prevProjectionKeyRef.current !== currentProjectionKey) {
      prevProjectionKeyRef.current = currentProjectionKey;
      setPublishedShareUrl(null);
      setLastCopyPayload(null);
      setActionFeedback(null);
    }
  }, [currentProjectionKey]);

  useEffect(() => {
    if (!isOpen || isStaleConflict) return;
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
  }, [isOpen, isSaved, card4, isStaleConflict]);

  if (!isOpen) return null;

  const saveStepState: 'pending' | 'flushing' | 'done' | 'failed' = manualFlushing
    ? 'flushing'
    : isSaved
    ? 'done'
    : flushResult && flushResult.target === card4
    ? flushResult.status
    : 'flushing';
  const hasBlindViolation = sensitiveWarnings.length > 0 || !blindResult.isValid;
  const hasSaveFailed = saveStepState === 'failed';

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
    const revToken =
      typeof card4.card4_version === 'number' && card4.card4_version > 0
        ? `v${card4.card4_version}`
        : '';
    const shareQuery = revToken ? `?r=${revToken}` : '';
    return {
      publicUrl: `${safeOrigin}/dc/${effectiveId}${shareQuery}`,
      ogImageUrl: `${safeOrigin}/api/og/deal/${effectiveId}/kakao-v2${
        publicOgHash ? `?v=sz4-${publicOgHash}` : '?v=sz4'
      }`,
    };
  };

  const fallbackAreaReconciliation = imReconciliation
    ? null
    : reconcileAreaAgainstLinkedIm(card4, null);
  const effectiveAreaResult = imReconciliation?.areaResult ?? fallbackAreaReconciliation;
  const hasImAreaConflict = Boolean(
    effectiveAreaResult?.hasMismatch ||
      imReconciliation?.blocked ||
      (imReconciliation?.hasMismatch &&
        imReconciliation.reasons.some((r) => /면적|연면적|대지|토지/.test(r))) ||
      publishError?.code === 'AREA_BAND_MISMATCH',
  );
  const isAreaVerificationPending = Boolean(
    imVerificationPending ||
      effectiveAreaResult?.verificationPending ||
      imReconciliation?.verificationPending ||
      publishError?.code === 'AREA_VERIFICATION_PENDING',
  );
  const hasAreaBlock = hasImAreaConflict || isAreaVerificationPending;
  const brokerAreaComparisonReadout =
    effectiveAreaResult?.brokerComparisonLabel ||
    imReconciliation?.brokerComparisonLabel ||
    effectiveAreaResult?.reason ||
    (imReconciliation?.reasons || []).filter((r) => /면적|연면적|대지|토지|건물|제안서|IM/.test(r)).join(' · ') ||
    '';

  const effectivePublishedSummary: PreSendPublishedSnapshotSummary =
    currentPublishedSnapshotSummary ?? {
      isPublished: Boolean(isPublished),
    };
  const publishedVersion =
    typeof effectivePublishedSummary.version === 'number'
      ? effectivePublishedSummary.version
      : typeof card4.card4_version === 'number'
        ? card4.card4_version
        : 1;
  const expectedRevisionVersion =
    typeof expectedRevision === 'number'
      ? expectedRevision
      : expectedRevision?.version ?? null;
  void expectedRevisionVersion;

  const effectiveStatutoryMissing = statutoryMissingLabels.filter((s) => Boolean(s && s.trim()));
  const hasStatutoryBlock =
    !isPublished &&
    !inlineStatDone &&
    (effectiveStatutoryMissing.length > 0 ||
      publishError?.code === 'STATUTORY_DISCLOSURE_INCOMPLETE');

  const handleInlineStatutorySave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inlineStatSaving) return;
    setInlineStatError(null);
    const check = validateBrokerStatutoryFields({
      company: inlineStatForm.company,
      office_address: inlineStatForm.officeAddress,
      phone: inlineStatForm.phone,
      office_reg_number: inlineStatForm.officeRegNumber,
      representative_name: inlineStatForm.representativeName || inlineStatForm.displayName,
      display_name: inlineStatForm.displayName || inlineStatForm.representativeName,
    });
    if (!check.ok) {
      setInlineStatShowAll(true);
      setInlineStatError(check.message);
      return;
    }
    if (!check.completeness.isComplete) {
      setInlineStatShowAll(true);
      setInlineStatError(`미입력 항목: ${check.completeness.missingLabels.join(', ')}`);
      return;
    }
    setInlineStatSaving(true);
    try {
      const res = await fetch('/api/broker/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          display_name: (inlineStatForm.displayName || inlineStatForm.representativeName).trim() || undefined,
          company: inlineStatForm.company.trim(),
          representative_name: (inlineStatForm.representativeName || inlineStatForm.displayName).trim(),
          office_reg_number: inlineStatForm.officeRegNumber.trim(),
          office_address: inlineStatForm.officeAddress.trim(),
          phone: inlineStatForm.phone.trim(),
        }),
      });
      if (!res.ok) {
        setInlineStatError('법정 표시사항을 저장하지 못했습니다. 입력값을 확인해 주세요.');
        return;
      }
      setInlineStatDone(true);
      onClearPublishError?.();
      onStatutoryCompleted?.();
    } catch {
      setInlineStatError('네트워크 오류로 저장하지 못했습니다.');
    } finally {
      setInlineStatSaving(false);
    }
  };
  const isAllValid =
    Boolean(dealId) &&
    saveStepState === 'done' &&
    readiness.canPublish &&
    syntheticViolations.length === 0 &&
    !isStaleConflict &&
    !hasAreaBlock &&
    !hasStatutoryBlock;

  const jumpToEditorUnit = (unitId: string, fieldLabel?: string) => {
    skipRestoreFocusRef.current = true;
    handleClose();
    onJumpToField?.(unitId, fieldLabel);
  };

  const handleRetrySave = async () => {
    setManualFlushing(true);
    const ok = await onFlushSave().catch(() => false);
    setManualFlushing(false);
    setFlushResult({ target: card4, status: ok ? 'done' : 'failed' });
  };

  const handleCopy = async () => {
    if (!isAllValid || isSubmitting) return;
    setIsSubmitting(true);
    setActionFeedback(null);
    onClearPublishError?.();
    try {
      const published = onCopyLink ? (await Promise.resolve(onCopyLink())) !== false : true;
      if (!published) {
        setFeedbackTone('error');
        setActionFeedback('공개 링크를 만들 수 없어 복사하지 않았습니다. 아래 안내를 먼저 확인해 주세요.');
        return;
      }
      const { publicUrl: targetPublicUrl } = await resolveShareUrls();
      setPublishedShareUrl(targetPublicUrl);
      setLastCopyPayload(targetPublicUrl);
      const ok = await copyText(targetPublicUrl);
      if (ok) {
        setFeedbackTone('info');
        setActionFeedback(
          '공개 링크를 만들고 주소를 복사했어요. 전달은 아직 확인되지 않았으니 대화창에 붙여넣어 보내세요.',
        );
        onAfterCopy?.();
      } else {
        setFeedbackTone('error');
        setActionFeedback(
          `공개 링크는 만들었지만 자동 복사에 실패했어요(전달 미확인). ${COPY_FAILED_MESSAGE}`,
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const buildKakaoSummaryText = (targetPublicUrl: string): string => {
    const specLine = [resolvedRegion, resolvedUse, resolvedArea, resolvedPriceBand]
      .map((s) => (s || '').trim())
      .filter(Boolean)
      .join(' · ');
    const resolvedDealNote = (card4.dealNote || '').trim();
    const lines: string[] = [
      `[매물 핵심 요약] ${headlineDisplay}`,
      ...(specLine ? [specLine] : []),
      ...resolvedPoints.map((p) => `• ${p}`),
      ...(resolvedDealNote ? [`※ ${resolvedDealNote}`] : []),
      `▶ 매물 요약 바로 보기: ${targetPublicUrl}`,
    ];
    return lines.join('\n');
  };

  const handleCopySummary = async () => {
    if (!isAllValid || isSubmitting) return;
    setIsSubmitting(true);
    setActionFeedback(null);
    onClearPublishError?.();
    try {
      const published = onCopyLink ? (await Promise.resolve(onCopyLink())) !== false : true;
      if (!published) {
        setFeedbackTone('error');
        setActionFeedback('공개 링크를 만들 수 없어 복사하지 않았습니다. 아래 안내를 먼저 확인해 주세요.');
        return;
      }
      const { publicUrl: targetPublicUrl } = await resolveShareUrls();
      const summaryText = buildKakaoSummaryText(targetPublicUrl);
      setPublishedShareUrl(targetPublicUrl);
      setLastCopyPayload(summaryText);
      const ok = await copyText(summaryText);
      if (ok) {
        setFeedbackTone('info');
        setActionFeedback(
          '공개 링크를 만들고 요약문+링크를 복사했어요. 전달은 아직 확인되지 않았으니 대화창에 붙여넣어 보내세요.',
        );
        onAfterCopy?.();
      } else {
        setFeedbackTone('error');
        setActionFeedback(
          `공개 링크는 만들었지만 자동 복사에 실패했어요(전달 미확인). ${COPY_FAILED_MESSAGE}`,
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleKakaoSend = async () => {
    if (!isAllValid || isSubmitting) return;
    setIsSubmitting(true);
    setActionFeedback(null);
    onClearPublishError?.();
    try {
      const sendHandler = onSendToClient ?? onCopyLink;
      const published = sendHandler ? (await Promise.resolve(sendHandler())) !== false : true;
      if (!published) {
        setFeedbackTone('error');
        setActionFeedback('공개 조건을 먼저 확인한 뒤 다시 보내 주세요.');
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
        setActionFeedback(
          '공개 링크를 만들고 카카오톡 공유 창을 열었어요. 실제 전달 여부는 아직 확인되지 않았어요.',
        );
      } else if (outcome === 'copied') {
        setPublishedShareUrl(targetPublicUrl);
        setLastCopyPayload(summaryText);
        setFeedbackTone('info');
        setActionFeedback(
          '공개 링크와 요약문을 복사했어요. 전달은 아직 확인되지 않았으니 카카오톡 대화창에 붙여넣어 보내세요.',
        );
        onAfterCopy?.();
      } else {
        setPublishedShareUrl(targetPublicUrl);
        setLastCopyPayload(summaryText);
        setFeedbackTone('error');
        setActionFeedback(
          `공개 링크는 만들었지만 자동 복사에 실패했어요(전달 미확인). ${COPY_FAILED_MESSAGE}`,
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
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
        style={{ backgroundColor: 'rgba(2, 6, 23, 0.72)' }}
        onClick={handleClose}
        className="fixed inset-0 min-h-[44px] w-full h-full border-0 p-0 cursor-default"
      />
      <div
        ref={dialogRef}
        data-theme-lock="dark"
        data-airlock-stage="dark"
        className="relative z-10 w-full max-w-lg max-h-[90dvh] flex flex-col overflow-y-auto sm:overflow-hidden bg-[#0F172A] text-white rounded-[20px] border border-slate-700/80 shadow-[0_24px_64px_rgba(2,6,23,0.65)]"
      >
        {/* Fixed Header: Title + Target Region/Use + Blind Scope + Close Button */}
        <div
          data-testid="presend-sticky-header"
          className="shrink-0 z-10 bg-[#0F172A] border-b border-slate-800 px-4 pt-3.5 pb-2.5 sm:px-7 sm:pt-5 sm:pb-4 flex items-start justify-between gap-2.5 sm:gap-3"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="presend-modal-title"
                ref={titleRef}
                tabIndex={-1}
                className="text-lg sm:text-2xl font-bold text-white break-keep focus:outline-none leading-tight"
              >
                고객에게 보일 내용 확인
              </h2>
            </div>
            <p
              data-testid="presend-target-identity"
              className="text-sm font-bold text-sky-300 mt-1 break-keep"
            >
              {(() => {
                const regionClean = (resolvedRegion || '').trim();
                const rawHeadline = (headlineDisplay || '').trim();
                const dedupedHeadline =
                  regionClean && rawHeadline.startsWith(regionClean)
                    ? rawHeadline.slice(regionClean.length).replace(/^[\s·,-]+/, '').trim() || rawHeadline
                    : rawHeadline;
                return [
                  internalCode ? `[${internalCode}]` : null,
                  managementName || null,
                  regionClean || '지역 미입력',
                  resolvedUse || '용도 미입력',
                  dedupedHeadline !== regionClean ? dedupedHeadline : null,
                ]
                  .filter(Boolean)
                  .join(' · ');
              })()}
            </p>
            <p
              data-testid="presend-blind-scope-summary"
              className={`max-sm:sr-only text-sm font-medium mt-1 break-keep ${
                hasBlindViolation ? 'text-amber-300 font-bold' : 'text-slate-300'
              }`}
            >
              {hasBlindViolation
                ? '⚠ 공개 문구에 비공개 항목 또는 중복 문구가 감지되어 수정이 필요합니다'
                : '상세 번지·건물명·소유주 연락처·임차 상호·비공개 메모 비노출'}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            data-testid="presend-close-btn"
            onClick={handleClose}
            className="min-h-[53px] min-w-[53px] shrink-0 flex items-center justify-center text-slate-300 hover:text-white p-2 rounded-lg hover:bg-slate-800 transition cursor-pointer"
            aria-label="닫기"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto max-sm:flex-none max-sm:overflow-visible px-4 pb-4 pt-3 sm:px-7 sm:pb-6 sm:pt-4 space-y-4">
          {/* Top Status Banner — hidden visually when bottom check-summary/footer already displays the blocker */}
          <div
            data-testid="presend-publish-status-banner"
            className={
              !effectivePublishedSummary.isPublished &&
              !isAreaVerificationPending &&
              !hasStatutoryBlock &&
              !isAllValid
                ? 'sr-only'
                : `rounded-[10px] border px-3.5 py-2 text-sm font-bold break-keep ${
                    effectivePublishedSummary.isPublished
                      ? effectivePublishedSummary.hasUnpublishedEdits
                        ? 'border-amber-600/70 bg-amber-950/70 text-amber-100'
                        : 'border-emerald-700/70 bg-emerald-950/70 text-emerald-100'
                      : 'border-slate-700 bg-slate-800/90 text-slate-100'
                  }`
            }
          >
            {effectivePublishedSummary.isPublished ? (
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span>
                    현재 고객 공개 중
                    {hasAreaBlock
                      ? ' · 수정본 면적 확인 필요'
                      : effectivePublishedSummary.hasUnpublishedEdits
                      ? ' · 수정 중인 초안 반영 전'
                      : ' · 최신 공개본'}
                  </span>
                  {effectivePublishedSummary.publishedAt && (
                    <span className="text-sm font-semibold opacity-80">
                      {formatRelativeKo(effectivePublishedSummary.publishedAt) || '반영됨'}
                    </span>
                  )}
                </div>
                {effectivePublishedSummary.hasUnpublishedEdits && !hasAreaBlock && (
                  <p className="text-sm font-semibold text-amber-200 break-keep">
                    수정 내용은 아래 전달·복사 버튼 또는 작업실 [수정한 내용 고객 화면에 반영하기]를 누르면 고객 링크(/dc)에 반영됩니다.
                  </p>
                )}
              </div>
            ) : hasSaveFailed ? (
              <span className="text-rose-100">⚠ 저장이 완료되지 않았어요 (아래 [다시 저장]을 눌러 주세요)</span>
            ) : isAreaVerificationPending ? (
              <span>확인 중 (연결된 기본 IM 면적 확인 대기)</span>
            ) : hasImAreaConflict ||
              missingRequired.length > 0 ||
              sensitiveWarnings.length > 0 ||
              readiness.priceConflicts.length > 0 ||
              !readiness.priceBandValid ? (
              <span className="text-rose-100">
                {sensitiveWarnings.length > 0
                  ? '⚠ 위치가 드러날 수 있는 표현을 고쳐 주세요'
                  : missingRequired.length > 0 && !hasImAreaConflict
                  ? '작성 중 (필수 항목 입력 필요)'
                  : !readiness.priceBandValid || readiness.priceConflicts.length > 0
                  ? '⚠ 가격 구간 확인 필요'
                  : '▲ 면적 확인 필요'}
              </span>
            ) : hasStatutoryBlock ? (
              <form
                data-testid="presend-inline-statutory-form"
                onSubmit={(e) => void handleInlineStatutorySave(e)}
                className="space-y-2.5 text-slate-100"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-extrabold text-amber-200">
                    법정 표시 보완 · {effectiveStatutoryMissing.join(', ') || '개설등록번호'}
                  </span>
                  {(inlineStatForm.company || inlineStatForm.phone) && (
                    <button
                      type="button"
                      data-testid="presend-inline-statutory-toggle-all"
                      onClick={() => setInlineStatShowAll((v) => !v)}
                      className="min-h-[44px] px-2.5 py-1 rounded-md border border-slate-600 bg-slate-900/80 text-sm font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                      {inlineStatShowAll ? '접기 ▴' : '전체 항목 ▾'}
                    </button>
                  )}
                </div>
                {(inlineStatForm.company || inlineStatForm.representativeName || inlineStatForm.phone) && !inlineStatShowAll && (
                  <p className="text-sm font-medium text-slate-300 break-keep">
                    {[
                      inlineStatForm.company,
                      inlineStatForm.representativeName ? `대표 ${inlineStatForm.representativeName}` : '',
                      inlineStatForm.phone,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
                {inlineStatLoading ? (
                  <p className="text-sm font-semibold text-slate-300">사무소 정보 확인 중…</p>
                ) : (
                  <div className="grid grid-cols-1 gap-2">
                    {(inlineStatShowAll || !inlineStatForm.company.trim()) && (
                      <div className="space-y-1">
                        <label htmlFor="presend-inline-company-input" className="block text-sm font-bold text-slate-200">
                          중개사무소 명칭
                        </label>
                        <input
                          id="presend-inline-company-input"
                          type="text"
                          value={inlineStatForm.company}
                          onChange={(e) => setInlineStatForm((p) => ({ ...p, company: e.target.value }))}
                          placeholder="예: 한강부동산중개법인"
                          className="w-full min-h-[48px] rounded-lg border border-slate-600 bg-[#0F172A] px-3 py-2 text-base font-semibold text-white placeholder:text-slate-400"
                        />
                      </div>
                    )}
                    <div className="space-y-1">
                      <label
                        htmlFor="presend-inline-reg-input"
                        className="block text-sm font-bold text-slate-200"
                      >
                        중개사무소 등록번호
                      </label>
                      <input
                        id="presend-inline-reg-input"
                        data-testid="presend-inline-reg-input"
                        type="text"
                        value={inlineStatForm.officeRegNumber}
                        onChange={(e) => setInlineStatForm((p) => ({ ...p, officeRegNumber: e.target.value }))}
                        placeholder="예: 11440-2026-00088"
                        className="w-full min-h-[48px] rounded-lg border border-slate-500 bg-[#0F172A] px-3 py-2 text-base font-semibold text-white placeholder:text-slate-400 focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                    {(inlineStatShowAll || !inlineStatForm.representativeName.trim()) && (
                      <div className="space-y-1">
                        <label htmlFor="presend-inline-rep-input" className="block text-sm font-bold text-slate-200">
                          대표자 성명
                        </label>
                        <input
                          id="presend-inline-rep-input"
                          type="text"
                          value={inlineStatForm.representativeName}
                          onChange={(e) => setInlineStatForm((p) => ({ ...p, representativeName: e.target.value }))}
                          placeholder="예: 박서준"
                          className="w-full min-h-[48px] rounded-lg border border-slate-600 bg-[#0F172A] px-3 py-2 text-base font-semibold text-white placeholder:text-slate-400"
                        />
                      </div>
                    )}
                    {(inlineStatShowAll || !inlineStatForm.officeAddress.trim()) && (
                      <div className="space-y-1">
                        <label htmlFor="presend-inline-addr-input" className="block text-sm font-bold text-slate-200">
                          사무소 소재지
                        </label>
                        <input
                          id="presend-inline-addr-input"
                          type="text"
                          value={inlineStatForm.officeAddress}
                          onChange={(e) => setInlineStatForm((p) => ({ ...p, officeAddress: e.target.value }))}
                          placeholder="예: 서울특별시 마포구 양화로 45"
                          className="w-full min-h-[48px] rounded-lg border border-slate-600 bg-[#0F172A] px-3 py-2 text-base font-semibold text-white placeholder:text-slate-400"
                        />
                      </div>
                    )}
                    {(inlineStatShowAll || !inlineStatForm.phone.trim()) && (
                      <div className="space-y-1">
                        <label htmlFor="presend-inline-phone-input" className="block text-sm font-bold text-slate-200">
                          사무소 연락처
                        </label>
                        <input
                          id="presend-inline-phone-input"
                          type="tel"
                          value={inlineStatForm.phone}
                          onChange={(e) => setInlineStatForm((p) => ({ ...p, phone: e.target.value }))}
                          placeholder="예: 02-555-0199"
                          className="w-full min-h-[48px] rounded-lg border border-slate-600 bg-[#0F172A] px-3 py-2 text-base font-semibold text-white placeholder:text-slate-400"
                        />
                      </div>
                    )}
                  </div>
                )}
                {inlineStatError && (
                  <p role="alert" className="text-sm font-bold text-rose-300">
                    ⚠ {inlineStatError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={inlineStatSaving || inlineStatLoading}
                  data-testid="presend-inline-statutory-save-btn"
                  className="w-full min-h-[56px] rounded-[12px] bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 px-5 py-2.5 text-base font-extrabold text-white transition cursor-pointer"
                >
                  {inlineStatSaving ? '저장 중…' : '저장 후 확인'}
                </button>
              </form>
            ) : isAllValid ? (
              <span>공개 전 확인</span>
            ) : (
              <span>필수 항목 확인</span>
            )}
          </div>

          {(hasAreaBlock || (isStaleRevision && !publishError) || publishError) && (
            <div className="space-y-2">
              {hasAreaBlock && (
                <div
                  role="alert"
                  data-testid="presend-im-area-conflict-alert"
                  className="p-3.5 rounded-[10px] border-2 border-rose-500/80 bg-rose-950/80 text-rose-100 space-y-2.5"
                >
                  <div className="space-y-1">
                    <p className="text-base font-extrabold text-rose-100 break-keep">
                      ⚠ 면적이 서로 달라요. 카드와 제안서를 확인해 주세요.
                    </p>
                    <p className="text-sm font-semibold text-rose-200 break-keep">
                      불일치가 사라질 때까지 고객용 공개와 복사를 보류합니다.
                    </p>
                    {brokerAreaComparisonReadout && (
                      <p
                        data-testid="presend-im-area-broker-readout"
                        className="rounded-[8px] border border-rose-700/70 bg-slate-900/90 px-3 py-2 text-sm font-bold text-rose-100 break-keep"
                      >
                        중개사 확인용: {brokerAreaComparisonReadout}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onSyncAreaFromIm &&
                      effectiveAreaResult?.imExactPyung &&
                      effectiveAreaResult.imExactPyung > 0 && (
                        <button
                          type="button"
                          disabled={isSyncingArea}
                          data-testid="presend-422-sync-area-btn"
                          onClick={async () => {
                            const py = Number(effectiveAreaResult.imExactPyung!.toFixed(1));
                            const band =
                              py < 50
                                ? '50평 미만'
                                : py < 100
                                  ? '50~100평'
                                  : `${Math.floor(py / 100) * 100}~${
                                      Math.floor(py / 100) * 100 + 100
                                    }평`;
                            setIsSyncingArea(true);
                            try {
                              await onSyncAreaFromIm(py, band);
                            } finally {
                              setIsSyncingArea(false);
                            }
                          }}
                          className="w-full sm:w-auto min-h-[53px] px-4 py-2.5 rounded-[8px] bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-base font-extrabold transition cursor-pointer"
                        >
                          {`제안서(IM) 면적 기준(${Math.round(effectiveAreaResult.imExactPyung)}평)으로 딜카드 구간 자동 맞추기`}
                        </button>
                      )}
                    <button
                      type="button"
                      data-testid="presend-jump-im-area-btn"
                      onClick={() => {
                        jumpToEditorUnit('dc-unit-area', TERMS.areaLabel);
                      }}
                      className="w-full sm:w-auto min-h-[53px] px-4 py-2.5 rounded-[8px] bg-red-700 hover:bg-red-800 text-white text-base font-extrabold transition cursor-pointer"
                    >
                      면적 확인하기
                    </button>
                  </div>
                </div>
              )}

              {isStaleRevision && !publishError && (
                <div
                  role="alert"
                  data-testid="presend-stale-revision-alert"
                  className="p-3.5 rounded-[10px] border border-rose-500/70 bg-rose-950/80 text-rose-100 text-sm font-bold break-keep"
                >
                  ⚠ 다른 창에서 매물 내용이 갱신되어 이전 판은 바로 발행하지 않았습니다. 최신 판을 불러온 뒤 다시 확인해 주세요.
                </div>
              )}

              {publishError && (
                <div
                  role="alert"
                  data-testid="presend-publish-error"
                  className="p-3.5 rounded-[10px] border border-rose-500/70 bg-rose-950/80 text-rose-100 space-y-2.5"
                >
                  <p className="text-sm font-bold leading-relaxed">⚠ {publishError.message}</p>
                  {publishError.code === 'STATUTORY_DISCLOSURE_INCOMPLETE' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="presend-422-open-statutory-modal-btn"
                        onClick={() => {
                          const inlineInput = document.getElementById('presend-inline-reg-input');
                          if (inlineInput) {
                            inlineInput.focus();
                          } else {
                            setStatutoryModalOpen(true);
                          }
                        }}
                        className="inline-flex min-h-[48px] items-center justify-center rounded-[8px] border border-slate-600 bg-slate-800 hover:bg-slate-700 px-4 py-2 text-sm font-bold text-slate-100 transition cursor-pointer"
                      >
                        위 칸에 등록번호 입력
                      </button>
                      <Link
                        href="/broker/profile"
                        data-testid="presend-profile-link"
                        onClick={handleClose}
                        className="inline-flex min-h-[48px] items-center justify-center rounded-[8px] border border-slate-600 bg-slate-800 hover:bg-slate-700 px-4 py-2 text-sm font-bold text-slate-100 transition"
                      >
                        중개사 프로필 열기 →
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* F-12: Consolidated Pre-Send Check Summary hoisted to TOP of Airlock so missing-price / blocker reasons and [입력칸으로 이동] appear on the very first screen without scrolling */}
          {(() => {
            const hasPriceConflict = readiness.priceConflicts.length > 0;
            const hasPriceBandError = !readiness.priceBandValid;
            const showAreaAdvisory = missingRequired.length === 0 && !readiness.hasArea;
            const blockerCount =
              (missingRequired.length > 0 ? 1 : 0) +
              (hasPriceConflict ? 1 : 0) +
              (hasBlindViolation ? 1 : 0) +
              (hasPriceBandError ? 1 : 0) +
              (hasSaveFailed ? 1 : 0);

            if (blockerCount === 0 && !showAreaAdvisory) return null;

            return (
              <div
                data-testid="presend-check-summary"
                className={`rounded-[10px] border p-3.5 space-y-2.5 ${
                  blockerCount > 0
                    ? 'border-rose-500/70 bg-rose-950/75 text-rose-100'
                    : 'border-amber-600/70 bg-amber-950/70 text-amber-100'
                }`}
              >
                {blockerCount > 0 && (
                  <p className="text-sm font-extrabold text-rose-100">
                    보내기 전 확인 항목 {blockerCount}건
                  </p>
                )}

                <div className="divide-y divide-slate-700/80 space-y-2.5">
                  {missingRequired.length > 0 && (
                    <div
                      role="alert"
                      className="pt-2 first:pt-0 text-sm font-semibold flex flex-wrap items-center justify-between gap-2"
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
                            jumpToEditorUnit(unitId, firstMissing);
                          }}
                          className="min-h-[44px] px-3 py-1.5 rounded-[8px] border border-[#64748B] bg-white hover:bg-slate-50 text-slate-900 font-bold cursor-pointer shrink-0"
                        >
                          입력칸으로 이동
                        </button>
                      )}
                    </div>
                  )}

                  {showAreaAdvisory && (
                    <div
                      role="status"
                      data-testid="presend-area-advisory"
                      className="pt-2 first:pt-0 text-sm font-semibold text-amber-100 flex flex-wrap items-center justify-between gap-2"
                    >
                      <span>참고: 면적은 선택 입력입니다. 비워 두면 받는 화면에서 면적 칸이 생략됩니다.</span>
                      <button
                        type="button"
                        data-testid="presend-jump-area-btn"
                        onClick={() => {
                          jumpToEditorUnit('dc-unit-area', TERMS.areaLabel);
                        }}
                        className="min-h-[44px] px-3 py-1.5 rounded-[8px] border border-amber-500/70 bg-slate-800 hover:bg-slate-700 text-amber-100 text-sm font-bold transition cursor-pointer shrink-0"
                      >
                        돌아가 면적 채우기
                      </button>
                    </div>
                  )}

                  {hasPriceConflict && (
                    <div
                      role="alert"
                      data-testid="presend-price-conflict-alert"
                      className="pt-2 first:pt-0 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-bold text-rose-100">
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
                              jumpToEditorUnit(unitId, firstConflict?.fieldLabel || '호가를 맞출 문구');
                            }}
                            className="min-h-[44px] px-3 py-1.5 rounded-[8px] border border-rose-400/70 bg-slate-800 hover:bg-slate-700 text-rose-100 text-sm font-bold cursor-pointer"
                          >
                            해당 칸으로 이동
                          </button>
                        )}
                      </div>
                      <ul className="space-y-0.5">
                        {readiness.priceConflicts.map((c, idx) => (
                          <li key={idx} className="text-sm text-rose-200 font-medium break-keep">
                            • {c.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {hasBlindViolation && (
                    <div
                      role="alert"
                      data-testid="presend-blind-alert"
                      className="pt-2 first:pt-0 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-bold text-rose-100">
                          ⚠ 건물 위치 또는 호가가 드러날 수 있는 표현을 고쳐 주세요
                        </p>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {onAutoMask && (
                            <button
                              type="button"
                              data-testid="presend-auto-mask-btn"
                              onClick={onAutoMask}
                              className="min-h-[48px] px-3.5 py-2 rounded-[8px] bg-rose-600 hover:bg-rose-500 text-white text-sm font-extrabold transition cursor-pointer"
                            >
                              {sensitiveWarnings.some((v) => v.keyword === '조합 단서')
                                ? '안전한 문구로 자동 완화'
                                : '민감정보 자동으로 가리기'}
                            </button>
                          )}
                          {onJumpToField && (
                            <button
                              type="button"
                              data-testid="presend-jump-blind-btn"
                              onClick={() => {
                                const unitId = resolveBlindViolationUnitId(
                                  sensitiveWarnings[0]?.pointIndex,
                                );
                                jumpToEditorUnit(unitId, '문구 수정');
                              }}
                              className="min-h-[44px] px-3 py-1.5 rounded-[8px] border border-rose-400/70 bg-slate-800 hover:bg-slate-700 text-rose-100 text-sm font-bold cursor-pointer"
                            >
                              해당 칸으로 이동
                            </button>
                          )}
                        </div>
                      </div>
                      <ul className="space-y-0.5">
                        {sensitiveWarnings.map((v, i) => (
                          <li key={i} className="text-sm text-rose-200 font-medium break-keep">
                            • {v.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {hasPriceBandError && (
                    <div
                      role="alert"
                      data-testid="presend-priceband-alert"
                      className="pt-2 first:pt-0 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <p className="text-sm font-bold text-rose-100">⚠ 블라인드 가격 구간을 확인해 주세요</p>
                        <p className="text-sm text-rose-200 font-medium">
                          {readiness.priceBandReason || '정확한 매매가를 직접 노출하지 않고 5% 이상 구간으로 입력해 주세요.'}
                        </p>
                      </div>
                      {onJumpToField && (
                        <button
                          type="button"
                          data-testid="presend-jump-priceband-btn"
                          onClick={() => {
                            jumpToEditorUnit('dc-unit-price', TERMS.priceLabel);
                          }}
                          className="min-h-[44px] px-3 py-1.5 rounded-[8px] border border-rose-400/70 bg-slate-800 hover:bg-slate-700 text-rose-100 text-sm font-bold cursor-pointer shrink-0"
                        >
                          가격 구간으로 맞추기
                        </button>
                      )}
                    </div>
                  )}

                  {hasSaveFailed && (
                    <div
                      role="alert"
                      className="pt-2 first:pt-0 flex items-center justify-between gap-3"
                    >
                      <span className="text-sm font-bold text-rose-100">
                        ⚠ 저장이 완료되지 않았어요.
                      </span>
                      <button
                        type="button"
                        onClick={handleRetrySave}
                        className="min-h-[48px] px-4 py-2 rounded-[8px] bg-rose-600 text-white text-sm font-bold hover:bg-rose-500 transition cursor-pointer"
                      >
                        다시 저장
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* 3 Clear Preview Blocks (COMMON-08): 1. 카톡 말풍선 / 2. 복사될 요약문+상세 / 3. 숨기는 비공개 정보 */}
          <div className="space-y-4">
            <div data-testid="presend-block-bubble" className="space-y-1.5">
              <p className="text-sm font-extrabold text-slate-100">1. 카톡 말풍선 (썸네일 · 한 줄 제목)</p>
              {effectivePublishedSummary.hasUnpublishedEdits && (
                <p
                  data-testid="presend-unpublished-diff-note"
                  className="rounded-lg border border-amber-600/70 bg-amber-950/70 px-3 py-1.5 text-sm font-bold text-amber-100 break-keep"
                >
                  아직 반영 전 수정본입니다. 아래 전달·복사를 누르면 고객 화면에도 똑같이 반영됩니다.
                </p>
              )}
              <div
                data-theme-lock="dark"
                className="rounded-2xl overflow-hidden border border-slate-700 bg-[#0F172A] text-white shadow-sm"
              >
                <div className="h-1.5 bg-gradient-to-r from-[#D4A853] via-[#F3EBDA] to-[#B98A2E]" />
                <div className="grid grid-cols-2 border-b border-slate-700/80">
                  <div className="min-w-0 p-3.5 border-r border-slate-700/80 text-center">
                    <p className="text-sm font-bold text-slate-300">{TERMS.regionLabel}</p>
                    <p className="text-lg font-extrabold text-white mt-0.5 break-keep">
                      {resolvedRegion || '—'}
                    </p>
                  </div>
                  <div className="min-w-0 p-3.5 text-center">
                    <p className="text-sm font-bold text-slate-300">{TERMS.useLabel}</p>
                    <p className="text-lg font-extrabold text-sky-300 mt-0.5 break-keep">
                      {resolvedUse || '—'}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2">
                  <div
                    data-testid="presend-area-chip"
                    className="min-w-0 p-3.5 text-center border-r border-slate-700/80"
                  >
                    <p className="text-sm font-bold text-slate-300">{areaCellLabel}</p>
                    <p
                      className={`text-lg font-extrabold mt-0.5 leading-snug tabular-nums break-keep ${
                        resolvedArea ? 'text-white' : 'text-slate-400'
                      }`}
                    >
                      {resolvedArea ? (
                        areaParts.secondaryLine ? (
                          <>
                            <span className="block sm:inline">{areaParts.primaryLine}</span>{' '}
                            <span className="block sm:inline">{areaParts.secondaryLine}</span>
                          </>
                        ) : (
                          resolvedArea
                        )
                      ) : (
                        '— (미입력)'
                      )}
                    </p>
                    {areaSqmSuffix ? (
                      <p className="text-sm font-semibold text-slate-300 mt-0.5 leading-tight tabular-nums">
                        {areaSqmSuffix}
                      </p>
                    ) : null}
                  </div>
                  <div className="min-w-0 p-3.5 text-center">
                    <p className="text-sm font-bold text-slate-300">{DEALCARD_SURFACE_LABELS.price}</p>
                    <p className="text-lg font-extrabold text-[#F3D28B] mt-0.5 tabular-nums break-keep whitespace-nowrap">
                      {resolvedPriceBand || '—'}
                    </p>
                  </div>
                </div>
                <div className="bg-white text-slate-900 px-4 py-3 border-t border-slate-200" style={{ color: '#0F172A' }}>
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
              className="rounded-2xl border border-slate-700 bg-[#1E293B] p-3.5 space-y-2"
            >
              <p className="text-sm font-extrabold text-slate-100">2. 복사될 요약문 + 받는 화면 상세</p>
              {resolvedPoints.length > 0 ? (
                <ul className="space-y-1 text-sm font-medium text-slate-200">
                  {resolvedPoints.map((pt, idx) => (
                    <li key={idx} className="break-keep">
                      {idx + 1}. {pt}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-300">장점 3줄이 아직 비어 있습니다.</p>
              )}
              {card4.dealNote?.trim() && (
                <p
                  data-testid="presend-deal-note"
                  className="pt-1.5 border-t border-slate-700/80 text-sm font-semibold text-amber-200 break-keep"
                >
                  {card4.dealNote.trim()}
                </p>
              )}
              {/* ChatGPT T1-06 (R8): Mirror customer action buttons in pre-send summary for 1:1 visual sign-off */}
              <div
                data-testid="presend-client-actions-preview"
                aria-label="고객 화면 하단 버튼 미리보기"
                className="pt-2 border-t border-slate-700/80 flex flex-wrap items-center gap-1.5 text-sm font-bold text-slate-300"
              >
                <span className="text-slate-400 mr-1">고객 버튼:</span>
                <span className="rounded-md border border-slate-600 bg-slate-800/80 px-2 py-0.5">전화로 물어보기</span>
                <span className="rounded-md border border-slate-600 bg-slate-800/80 px-2 py-0.5">제안서 요청</span>
                <span className="rounded-md border border-slate-600 bg-slate-800/80 px-2 py-0.5">연락처 복사</span>
              </div>
            </div>

            <div
              data-testid="presend-block-private"
              className="rounded-2xl border border-emerald-700/60 bg-emerald-950/60 p-3.5 space-y-2 text-sm text-emerald-100"
            >
              <p className="font-extrabold">
                3. 비공개 제외 항목{redactedMemoTokens.length > 0 ? ` (${redactedMemoTokens.length}건)` : ''}
              </p>
              {redactedMemoTokens.length > 0 ? (
                <div
                  data-testid="presend-redacted-token-chips"
                  className="flex flex-wrap gap-1.5 pt-0.5"
                >
                  {redactedMemoTokens.map((tok, idx) => (
                    <span
                      key={`${tok}-${idx}`}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-600/70 bg-emerald-900/60 px-2.5 py-0.5 text-sm font-bold text-emerald-100"
                    >
                      <span aria-hidden="true">🔒</span>
                      <span>{tok}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="font-medium break-keep">
                  번지·건물명·소유주 연락처·임차 상호·내 메모 비노출
                </p>
              )}
            </div>
          </div>

          {saveStepState === 'flushing' && (
            <p className="text-sm font-semibold text-slate-300" role="status">
              변경 내용을 저장하고 있어요…
            </p>
          )}

          {actionFeedback && (
            <div
              data-testid="presend-action-feedback"
              className={`p-3.5 rounded-lg border text-sm font-semibold break-keep ${
                feedbackTone === 'error'
                  ? 'bg-rose-950/80 border-rose-500/70 text-rose-100'
                  : 'bg-sky-950/80 border-sky-600/70 text-sky-100'
              }`}
              role="status"
            >
              {actionFeedback}
            </div>
          )}

          {publishedShareUrl && (
            <div
              data-testid="presend-published-url-box"
              className="p-3.5 rounded-lg border border-slate-700 bg-[#1E293B] space-y-2.5"
            >
              <div className="text-sm font-bold text-slate-100">공개 링크 (전달 확인 전)</div>
              <div
                data-testid="presend-published-url-text"
                className="rounded-lg border border-slate-600 bg-[#0F172A] px-3 py-2 text-sm font-mono text-sky-200 select-all break-all"
              >
                {publishedShareUrl}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={publishedShareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="presend-open-public-btn"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-600 bg-slate-800 px-3.5 py-2 text-sm font-bold text-white hover:bg-slate-700 transition"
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
                        ? '주소를 다시 복사했어요. 전달은 아직 확인되지 않았으니 대화창에 붙여넣어 보내세요.'
                        : COPY_FAILED_MESSAGE
                    );
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-600 bg-slate-800 px-3.5 py-2 text-sm font-bold text-white hover:bg-slate-700 transition cursor-pointer"
                >
                  다시 복사
                </button>
                {onCreateLinkedIm && (
                  <button
                    type="button"
                    data-testid="presend-handoff-im-btn"
                    disabled={isCreatingLinkedIm}
                    onClick={() => {
                      handleClose();
                      onCreateLinkedIm();
                    }}
                    className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center rounded-lg bg-[#1E293B] hover:bg-[#0F172A] disabled:opacity-60 px-4 py-2 text-sm font-extrabold text-white transition cursor-pointer"
                  >
                    {isCreatingLinkedIm
                      ? '제안서(IM) 준비 중…'
                      : hasLinkedIm
                      ? '연결된 제안서(IM) 열기 →'
                      : '이 매물로 제안서(IM) 이어서 만들기 →'}
                  </button>
                )}
              </div>
            </div>
          )}

        </div>

        {/* Fixed Footer Primary & Secondary Actions */}
        <div
          data-testid="presend-bottom-actions"
          className="shrink-0 border-t border-slate-800 bg-[#0F172A] px-5 py-3 sm:px-7 sm:py-3.5 space-y-2.5"
        >
            {effectivePublishedSummary.isPublished && (
              <div
                data-testid="presend-bottom-version-context"
                className={`rounded-lg border px-3 py-2 text-sm font-bold break-keep flex flex-wrap items-center justify-between gap-2 ${
                  effectivePublishedSummary.hasUnpublishedEdits
                    ? 'border-amber-600/70 bg-amber-950/70 text-amber-100'
                    : 'border-slate-700 bg-slate-800/90 text-slate-100'
                }`}
              >
                <span data-testid="presend-bottom-version-badge">
                  현재 공개본
                  {effectivePublishedSummary.hasUnpublishedEdits
                    ? " · 아래 버튼을 누르면 수정 내용이 고객 화면에 반영된 뒤 공유·복사됩니다"
                    : " · 최신 공개본 기준 공유·복사"}
                </span>
              </div>
            )}

            {!isAllValid && !hasStatutoryBlock && (
              saveStepState === 'flushing' &&
              !hasSaveFailed &&
              !hasBlindViolation &&
              missingRequired.length === 0 &&
              !hasAreaBlock ? (
                <div
                  role="status"
                  data-testid="presend-footer-saving"
                  className="rounded-lg border border-slate-700 bg-slate-800/90 px-3 py-2 text-sm font-bold text-slate-200 break-keep"
                >
                  저장 중…
                </div>
              ) : (
                <div
                  role="alert"
                  data-testid="presend-footer-block-reason"
                  className="rounded-lg border border-rose-500/70 bg-rose-950/80 px-3 py-2 text-sm font-bold text-rose-100 break-keep flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    {hasSaveFailed
                      ? '⚠ 저장이 완료되지 않아 공유 버튼이 잠겼습니다.'
                      : hasBlindViolation
                      ? '⚠ 이대로 보내면 위치가 드러날 수 있어 공유 버튼이 잠겼습니다.'
                      : missingRequired.length > 0
                      ? `⚠ 필수 항목(${missingRequired.join(', ')})을 입력해 주세요.`
                      : hasAreaBlock
                      ? '⚠ 연결된 제안서(IM)와 면적 구간이 다릅니다.'
                      : '⚠ 위 안내 항목을 먼저 확인해 주세요.'}
                  </span>
                  {hasSaveFailed ? (
                    <button
                      type="button"
                      onClick={handleRetrySave}
                      className="min-h-[44px] px-3 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold cursor-pointer shrink-0"
                    >
                      다시 저장
                    </button>
                  ) : hasBlindViolation && onAutoMask ? (
                    <button
                      type="button"
                      onClick={onAutoMask}
                      className="min-h-[44px] px-3 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold cursor-pointer shrink-0"
                    >
                      안전한 문구로 바꾸기
                    </button>
                  ) : null}
                </div>
              )
            )}

            <button
              ref={primaryBtnRef}
              type="button"
              data-testid="presend-copy-btn"
              onClick={handleCopy}
              disabled={!isAllValid || isSubmitting}
              className="w-full min-h-[56px] px-5 py-2.5 rounded-[12px] bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-base font-extrabold transition active:scale-[0.98] disabled:bg-[#1E293B] disabled:text-[#64748B] disabled:border disabled:border-slate-700 disabled:opacity-100 disabled:cursor-not-allowed flex flex-wrap items-center justify-center gap-2 text-center break-keep cursor-pointer"
            >
              <span>
                {isSubmitting
                  ? '공개 링크 확인 중…'
                  : isPublished
                  ? '공개 링크 복사'
                  : '공개 후 링크 복사'}
              </span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="presend-kakao-btn"
                onClick={handleKakaoSend}
                disabled={!isAllValid || isSubmitting}
                className="w-full min-h-[48px] px-4 py-2 rounded-[10px] border border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-100 text-base font-bold transition active:scale-[0.98] disabled:bg-[#1E293B] disabled:text-[#64748B] disabled:border-slate-700 disabled:opacity-100 disabled:cursor-not-allowed flex flex-wrap items-center justify-center gap-1.5 text-center break-keep cursor-pointer"
              >
                <span>
                  {isPublished
                    ? '카톡에서 대상 선택해 다시 전달'
                    : '카톡에서 대상 선택해 전달'}
                </span>
              </button>

              <button
                type="button"
                data-testid="presend-copy-summary-btn"
                onClick={handleCopySummary}
                disabled={!isAllValid || isSubmitting}
                className="w-full min-h-[48px] px-4 py-2 rounded-[10px] border border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-100 text-base font-bold transition active:scale-[0.98] disabled:bg-[#1E293B] disabled:text-[#64748B] disabled:border-slate-700 disabled:opacity-100 disabled:cursor-not-allowed flex flex-wrap items-center justify-center gap-1.5 text-center break-keep cursor-pointer"
              >
                <span>
                  {isPublished ? '요약+링크 다시 복사' : '요약+링크 복사'}
                </span>
              </button>
            </div>
        </div>
      </div>
      <StatutoryDisclosureRecoveryModal
        isOpen={statutoryModalOpen}
        missingLabels={effectiveStatutoryMissing}
        onClose={() => setStatutoryModalOpen(false)}
        onCompleted={() => {
          setStatutoryModalOpen(false);
          onClearPublishError?.();
          onStatutoryCompleted?.();
        }}
      />
    </div>
  );
}
