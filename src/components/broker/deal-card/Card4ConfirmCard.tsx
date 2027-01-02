'use client';

/**
 * 4-Item Deal Card Editor UI (WP-P1-05)
 *
 * Sections:
 * 1. 어떤 매물인가요? (임대수익용 / 사옥용 / 신축·개발용)
 * 2. 카톡 썸네일 (지역 · 용도 · 면적 · 가격) & 한 줄 제목 (18자 이내)
 * 3. 장점 3줄 (각 18자 이내)
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Lock } from 'lucide-react';
import {
  DEAL_CARD_POINT_AXIS_LABELS,
  reclusterDealCardPointsAsAxios,
  resolveAreaOnPostureChange,
  resolveCard4AreaLabel,
  type Card4Data,
  type Card4PointCandidate,
  type DealCardPointTone,
  type DealCardPosture,
  type ProvenanceSource,
} from '@/lib/deal-card/card4-schema';
import {
  cleanBlindPoints,
  detectSubjectiveNumericPhrases,
  findExactAskingPriceLeakages,
  validateBlindPoints,
} from '@/lib/deal-card/blind-guard';
import { evaluateDealCardReadiness } from '@/lib/deal-card/readiness';
import { getFieldStrengthTagsForPosture } from '@/lib/deal-card/field-strength-tags';
import {
  DEAL_CARD_HEADLINE_MAX,
  DEAL_CARD_LINE_MAX,
  assessDealCardLine,
  countDealCardChars,
  deriveDealCardHeadline,
  pickFreshDealCardHeadline,
  repairDealCardLine,
} from '@/lib/deal-card/copy-limits';
import {
  extractAddressQueryFromMemo,
  extractMemoStructuredFacts,
} from '@/lib/deal-card/memo-pairing';
import {
  scanClientCard4BlindViolations,
  type RedactionEntitiesInput,
} from '@/lib/deal-card/memo-redaction-chips';
import { POSTURE_LABELS, TERMS } from '@/lib/ux/lexicon';
import {
  formatPriceRange,
  normalizePriceBandInput,
  parseKoreanPriceKrw,
  validateBlindPriceBand,
} from '@/lib/deal-card/price-band';
import { showUndoToast } from '@/components/workspace/UndoConfirmToast';
import {
  EditorSectionCard,
  FieldGroupWell,
  GenerativeActionButton,
} from '@/components/workspace/EditorPrimitives';
import { WORKBENCH_V4 } from '@/components/workspace/tokens';

/**
 * 입력 변경 시 18자 처리 규칙:
 * - 한 글자씩 타이핑: 원문 그대로 둔다 (카운터가 넘침을 경고, blur 시 교정).
 * - 붙여넣기/자동완성처럼 한 번에 2자 이상 늘어난 경우: 넘치거나 말줄임이 있으면 즉시 어절 경계 교정.
 */
function applyTypedLine(prev: string, next: string, max: number = DEAL_CARD_LINE_MAX): string {
  const jumped = countDealCardChars(next) - countDealCardChars(prev) > 1;
  if (!jumped) return next;
  const a = assessDealCardLine(next, max);
  return a.isOver || a.hasEllipsis || a.isSentenceStyle ? a.repaired : next;
}

function LineCounter({
  text,
  testId,
  id,
  max = DEAL_CARD_LINE_MAX,
}: {
  text: string;
  testId: string;
  id?: string;
  max?: number;
}) {
  const a = assessDealCardLine(text, max);
  const warn = a.isOver || a.isDangling || a.hasEllipsis || a.isSentenceStyle;
  return (
    <span
      id={id}
      data-testid={testId}
      data-state={warn ? 'warn' : 'ok'}
      aria-live="polite"
      className={`text-sm font-extrabold tabular-nums shrink-0 ${warn ? 'text-red-700' : 'text-slate-500'}`}
    >
      {a.count}/{max}
    </span>
  );
}

function LineRepairHint({
  text,
  testId,
  onApply,
  max = DEAL_CARD_LINE_MAX,
}: {
  text: string;
  testId: string;
  onApply?: (repaired: string) => void;
  max?: number;
}) {
  const a = assessDealCardLine(text, max);
  if (!text.trim() || a.ok) return null;
  const reason = a.isOver ? `${max}자를 넘었어요` : a.hasEllipsis ? '말줄임표는 쓰지 않아요' : '문장이 끝나지 않았어요';
  return (
    <div
      data-testid={testId}
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold text-red-700"
    >
      <p className="break-keep">
        ⚠ {reason} · 고객 화면에는 「{a.repaired || '—'}」로 보여요 (입력칸을 벗어나면 자동으로 다듬어요)
      </p>
      {onApply && a.repaired && (
        <button
          type="button"
          data-testid={`${testId}-apply`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onApply(a.repaired)}
          className="min-h-[48px] px-3 py-1 rounded-lg bg-red-100 hover:bg-red-200 text-red-900 border border-red-300 text-sm font-extrabold transition cursor-pointer shrink-0"
        >
          {TERMS.applyEdit}
        </button>
      )}
    </div>
  );
}

export interface Card4ConfirmCardProps {
  card4: Card4Data;
  memoText?: string;
  extractedPrivateEntities?: RedactionEntitiesInput | null;
  /** 보강용으로 입력한 지번을 중개인 비공개 메모에만 안전하게 병합 (고객 공개 카드에는 절대 비노출) */
  onPrivateAddressSave?: (addressQuery: string) => void;
  /** 단일 진실 공급원(SSOT) 비공개 지번 값 및 변경 콜백 */
  exactAddress?: string;
  onExactAddressChange?: (nextAddress: string) => void;
  onChange: (updated: Card4Data) => void;
  /** 비동기 제목 생성 완료 시 대상 매물의 최신 스냅샷 기준으로 headline만 원자 갱신 */
  onHeadlineOnlyChange?: (headline: string) => void;
  onSave?: () => void;
  onOpenPreSend?: () => void;
  onFocusUnit?: (unitId: string) => void;
  /** 장점 3줄 중 특정 항목을 '받는 화면' 미리보기에서 강조·확인 (DEAL-20) */
  onPreviewPoint?: (pointIndex: 0 | 1 | 2) => void;
  /** Optional contextual action slot rendered inline on the right of Section 1 header */
  headerActionsSlot?: React.ReactNode;
  /** Optional explicit basis conflict detected when generating/reconciling manual vs ledger area */
  areaBasisNotice?: {
    manualLabel: string;
    ledgerLabel: string;
  } | null;
  onSelectAreaBasis?: (basis: 'manual' | 'ledger') => void;
  /** 중개사 전용 확인 메모 (매수자 비노출 · 미검증 산식·재식별 위험 등) */
  editorNotices?: ReadonlyArray<{ code: string; text: string }>;
  onEditorNoticesChange?: (next: Array<{ code: string; text: string }>) => void;
  isSaving?: boolean;
  isDirty?: boolean;
  className?: string;
}

interface Card4RecentChangeEntry {
  id: string;
  label: string;
  timeLabel: string;
  undo: () => void;
}

const PROVENANCE_BADGES: Readonly<
  Record<ProvenanceSource, { label: string; className: string }>
> = {
  public: {
    label: '공적장부 확인',
    className: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  },
  broker: {
    label: '직접 입력',
    className: 'bg-sky-50 text-sky-900 border-sky-200',
  },
  ai: {
    label: '추천 문구 · 확인 필요',
    className: 'bg-amber-50 text-amber-900 border-amber-200',
  },
};

export const POSTIT_TONE_STYLES: Record<
  DealCardPointTone,
  {
    label: string;
    bgHex: string;
    borderHex: string;
    badgeBgHex: string;
    badgeTextHex: string;
    dotHex: string;
  }
> = {
  amber: {
    label: '노란 강조',
    bgHex: '#FEF9C3',
    borderHex: '#FDE047',
    badgeBgHex: '#FEF08A',
    badgeTextHex: '#854D0E',
    dotHex: '#EAB308',
  },
  sky: {
    label: '하늘 강조',
    bgHex: '#E0F2FE',
    borderHex: '#7DD3FC',
    badgeBgHex: '#BAE6FD',
    badgeTextHex: '#075985',
    dotHex: '#0284C7',
  },
  mint: {
    label: '초록 강조',
    bgHex: '#DCFCE7',
    borderHex: '#86EFAC',
    badgeBgHex: '#BBF7D0',
    badgeTextHex: '#166534',
    dotHex: '#16A34A',
  },
  lavender: {
    label: '보라 강조',
    bgHex: '#F3E8FF',
    borderHex: '#D8B4FE',
    badgeBgHex: '#E9D5FF',
    badgeTextHex: '#6B21A8',
    dotHex: '#9333EA',
  },
  peach: {
    label: '주황 강조',
    bgHex: '#FFEDD5',
    borderHex: '#FDBA74',
    badgeBgHex: '#FED7AA',
    badgeTextHex: '#9A3412',
    dotHex: '#EA580C',
  },
};

const DEFAULT_TONES: [DealCardPointTone, DealCardPointTone, DealCardPointTone] = [
  'amber',
  'sky',
  'mint',
];

const POSTURE_IDS: DealCardPosture[] = ['income', 'owner_occupied', 'value_add'];

export function Card4ConfirmCard({
  card4,
  memoText,
  extractedPrivateEntities,
  onPrivateAddressSave,
  exactAddress,
  onExactAddressChange,
  onChange,
  onHeadlineOnlyChange,
  onOpenPreSend,
  onFocusUnit,
  onPreviewPoint,
  headerActionsSlot,
  areaBasisNotice,
  onSelectAreaBasis,
  editorNotices,
  onEditorNoticesChange,
  className = '',
}: Card4ConfirmCardProps) {
  const [aiHeadlineBusy, setAiHeadlineBusy] = useState(false);
  const [aiPointsBusy, setAiPointsBusy] = useState(false);
  const [aiFeedback, setAiFeedback] = useState<string | null>(null);
  const [focusedPointIdx, setFocusedPointIdx] = useState<0 | 1 | 2 | null>(null);
  const [localExactAddress, setLocalExactAddress] = useState('');
  const [showAllStrengthTags, setShowAllStrengthTags] = useState(false);
  const [showAllCandidates, setShowAllCandidates] = useState(false);
  const [localEditorNotices, setLocalEditorNotices] = useState<Array<{ code: string; text: string }>>([]);
  const [publicSourceBadges, setPublicSourceBadges] = useState<string[]>([]);
  const [recentChanges, setRecentChanges] = useState<Card4RecentChangeEntry[]>([]);
  const [pendingUndoConfirm, setPendingUndoConfirm] = useState<{
    label: string;
    onConfirm: () => void;
  } | null>(null);
  const [postureSwitchSummary, setPostureSwitchSummary] = useState<{
    postureTitle: string;
    prevArea: string;
    nextArea: string;
  } | null>(null);

  const isMountedRef = useRef(true);
  const aiHeadlineInFlightRef = useRef(false);
  const aiPointsInFlightRef = useRef(false);
  const card4Ref = useRef(card4);
  const onChangeRef = useRef(onChange);
  const onHeadlineOnlyChangeRef = useRef(onHeadlineOnlyChange);
  const blurTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const lastFocusedPointIdxRef = useRef<0 | 1 | 2 | null>(null);
  const recentHeadlinesRef = useRef<string[]>([]);
  card4Ref.current = card4;
  onChangeRef.current = onChange;
  onHeadlineOnlyChangeRef.current = onHeadlineOnlyChange;

  useEffect(() => {
    recentHeadlinesRef.current = [];
  }, [card4.region, card4.posture]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      for (const timer of blurTimersRef.current) {
        clearTimeout(timer);
      }
      blurTimersRef.current = [];
    };
  }, []);

  const shouldDeferBlurRepair = (e: React.FocusEvent<HTMLInputElement>): boolean => {
    const rt = e.relatedTarget;
    return Boolean(
      rt instanceof HTMLElement &&
        rt.closest('button, a, [role="button"], [role="tab"]')
    );
  };

  const currentPosture: DealCardPosture = card4.posture || 'income';
  const currentArea = card4.area !== undefined ? card4.area : resolveCard4AreaLabel(card4);
  const currentHeadline = card4.headline ?? '';
  const hasCardContent = Boolean(
    card4.region?.trim() || card4.use?.trim() || card4.priceBand?.trim() || card4.points?.some((p) => p?.trim()),
  );
  // 제목이 비어 있으면 미리보기와 **같은** 파생 제목을 편집기에 "AI 추천"으로 노출한다 (조용한 불일치 금지).
  const suggestedHeadline = useMemo(
    () => (hasCardContent && !currentHeadline.trim() ? deriveDealCardHeadline(card4) : ''),
    [hasCardContent, currentHeadline, card4],
  );

  const memoFacts = useMemo(() => extractMemoStructuredFacts(memoText || ''), [memoText]);
  const detectedMemoAddress = useMemo(
    () => extractAddressQueryFromMemo(memoText || ''),
    [memoText],
  );
  const resolvedExactAddress =
    exactAddress !== undefined ? exactAddress : localExactAddress;
  const handleExactAddressInput = (nextAddress: string) => {
    if (onExactAddressChange) {
      onExactAddressChange(nextAddress);
    } else {
      setLocalExactAddress(nextAddress);
    }
  };

  const recordChangeAndToast = (opts: {
    label: string;
    toastMessage: string;
    undo: () => void;
  }) => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const entry: Card4RecentChangeEntry = {
      id: `chg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: opts.label,
      timeLabel: `${hh}:${mm}`,
      undo: opts.undo,
    };
    setRecentChanges((prev) => [entry, ...prev].slice(0, 5));
    showUndoToast({
      message: opts.toastMessage,
      undoAction: opts.undo,
    });
  };

  const readiness = useMemo(() => evaluateDealCardReadiness(card4), [card4]);

  const priceBandCheck = useMemo(() => {
    const raw = (card4.priceBand || '').trim();
    if (!raw) return null;
    const check = validateBlindPriceBand(raw);
    if (check.valid) return null;
    const compactRaw = raw.replace(/,/g, '');
    const parsedKrw =
      parseKoreanPriceKrw(raw) ??
      (/^\d{5,7}$/.test(compactRaw) ? Number(compactRaw) * 10_000 : null);
    const suggested = parsedKrw && parsedKrw > 0 ? formatPriceRange(parsedKrw) : null;
    return { reason: check.reason, suggested };
  }, [card4.priceBand]);

  // Validate blind guard rules across points + headline + fields + memo entities/lease amounts/duplicates (Claude T1-07)
  const validation = useMemo(() => {
    const base = validateBlindPoints(card4.points, {
      region: card4.region,
      assetType: card4.use,
    });
    const extra = scanClientCard4BlindViolations({
      headline: card4.headline,
      points: card4.points,
      region: card4.region,
      area: card4.area,
      areaMode: card4.disclosurePolicy?.areaMode ?? null,
      landAreaPyung: card4.landAreaPyung ?? null,
      gfaPyung: card4.gfaPyung ?? null,
      memoText,
      extraEntities: extractedPrivateEntities ?? null,
    }).filter((v) => v.pointIndex >= 0 && v.pointIndex <= 2);
    if (extra.length === 0) return base;
    const merged = [...base.violations];
    const seen = new Set(merged.map((v) => `${v.pointIndex}:${v.keyword ?? v.reason}`));
    for (const v of extra) {
      const k = `${v.pointIndex}:${v.keyword ?? v.reason}`;
      if (!seen.has(k)) {
        seen.add(k);
        merged.push(v);
      }
    }
    return { ...base, isValid: merged.length === 0, violations: merged };
  }, [
    card4.points,
    card4.headline,
    card4.region,
    card4.use,
    card4.area,
    card4.disclosurePolicy?.areaMode,
    card4.landAreaPyung,
    card4.gfaPyung,
    memoText,
    extractedPrivateEntities,
  ]);

  const headerFieldViolations = useMemo(() => {
    const check = validateBlindPoints([
      card4.region || '',
      card4.use || '',
      card4.area || '',
      card4.headline || '',
    ]);
    const extraHeadline = scanClientCard4BlindViolations({
      headline: card4.headline,
      points: [],
      region: card4.region,
      area: card4.area,
      areaMode: card4.disclosurePolicy?.areaMode ?? null,
      landAreaPyung: card4.landAreaPyung ?? null,
      gfaPyung: card4.gfaPyung ?? null,
      memoText,
      extraEntities: extractedPrivateEntities ?? null,
    });
    return [...check.violations, ...extraHeadline];
  }, [
    card4.region,
    card4.use,
    card4.area,
    card4.headline,
    card4.disclosurePolicy?.areaMode,
    card4.landAreaPyung,
    card4.gfaPyung,
    memoText,
    extractedPrivateEntities,
  ]);

  const hasAskingPriceLeakageInCopy = useMemo(
    () =>
      [...card4.points, card4.headline || ''].some(
        (txt) => findExactAskingPriceLeakages(txt).length > 0,
      ),
    [card4.points, card4.headline],
  );

  const numericSpinWarnings = useMemo(
    () => detectSubjectiveNumericPhrases(card4.points),
    [card4.points],
  );

  const availableStrengthTags = useMemo(
    () => getFieldStrengthTagsForPosture(currentPosture, memoText),
    [currentPosture, memoText],
  );
  const orderedStrengthTags = useMemo(() => {
    const priorityIds = new Set(['loc_park', 'loc_corner']);
    const priority = availableStrengthTags.filter((t) => priorityIds.has(t.id));
    const rest = availableStrengthTags.filter((t) => !priorityIds.has(t.id));
    return [...priority, ...rest];
  }, [availableStrengthTags]);
  const visibleStrengthTags = showAllStrengthTags
    ? orderedStrengthTags
    : orderedStrengthTags.slice(0, 4);

  const handleApplyStrengthTag = (tagLabel: string) => {
    const trimmed = repairDealCardLine(tagLabel);
    if (!trimmed) return;
    let targetIdx: 0 | 1 | 2;
    if (focusedPointIdx !== null) {
      targetIdx = focusedPointIdx;
    } else {
      const emptyIdx = card4.points.findIndex((p) => !p || !p.trim());
      if (emptyIdx >= 0) {
        targetIdx = emptyIdx as 0 | 1 | 2;
      } else {
        targetIdx = lastFocusedPointIdxRef.current ?? 2;
      }
    }
    const prevSlotVal = card4.points[targetIdx] ?? '';
    const prevProvList: [ProvenanceSource, ProvenanceSource, ProvenanceSource] = [
      ...(card4.provenance?.points ?? ['public', 'public', 'public']),
    ];
    const prevSlotProv = prevProvList[targetIdx];
    const hadExistingValue = Boolean(prevSlotVal.trim());
    if (prevSlotVal.trim() === trimmed) return;

    const nextPoints: [string, string, string] = [...card4.points];
    nextPoints[targetIdx] = trimmed;
    const provenanceList: [ProvenanceSource, ProvenanceSource, ProvenanceSource] = [...prevProvList];
    // Never auto-verify field facts as 'public' when clicking a template tag
    provenanceList[targetIdx] = 'ai';
    onChange({
      ...card4,
      points: nextPoints,
      provenance: { points: provenanceList },
    });

    const restoreSlot = (force = false) => {
      const latest = card4Ref.current;
      if (!force && (latest.points[targetIdx] ?? '').trim() !== trimmed) {
        setPendingUndoConfirm({
          label: `장점 ${targetIdx + 1}을 방금 직접 수정하셨어요. 그래도 '${prevSlotVal || '빈 칸'}'으로 되돌릴까요?`,
          onConfirm: () => restoreSlot(true),
        });
        return;
      }
      const restoredPts: [string, string, string] = [...latest.points];
      restoredPts[targetIdx] = prevSlotVal;
      const restoredProv: [ProvenanceSource, ProvenanceSource, ProvenanceSource] = [
        ...(latest.provenance?.points ?? ['broker', 'broker', 'broker']),
      ];
      restoredProv[targetIdx] = prevSlotProv;
      onChangeRef.current({
        ...latest,
        points: restoredPts,
        provenance: { points: restoredProv },
      });
      setPendingUndoConfirm(null);
    };

    recordChangeAndToast({
      label: `장점 ${targetIdx + 1} 태그 반영 (${trimmed})`,
      toastMessage: hadExistingValue
        ? `장점 ${targetIdx + 1} 문구를 바꿨어요`
        : `장점 ${targetIdx + 1}에 '${trimmed}'를 넣었어요`,
      undo: () => restoreSlot(false),
    });
  };

  const handleHeadlineChange = (headline: string) => {
    onChange({
      ...card4,
      headline: applyTypedLine(card4.headline ?? '', headline, DEAL_CARD_HEADLINE_MAX),
    });
  };

  const handleHeadlineBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    const raw = card4.headline ?? '';
    if (!raw.trim() || assessDealCardLine(raw, DEAL_CARD_HEADLINE_MAX).ok) return;
    if (shouldDeferBlurRepair(e)) {
      const timer = setTimeout(() => {
        if (!isMountedRef.current) return;
        const latest = card4Ref.current;
        const latestRaw = latest.headline ?? '';
        if (!latestRaw.trim() || assessDealCardLine(latestRaw, DEAL_CARD_HEADLINE_MAX).ok) return;
        onChangeRef.current({ ...latest, headline: repairDealCardLine(latestRaw, DEAL_CARD_HEADLINE_MAX) });
      }, 120);
      blurTimersRef.current.push(timer);
      return;
    }
    onChange({ ...card4, headline: repairDealCardLine(raw, DEAL_CARD_HEADLINE_MAX) });
  };

  const handleApplySuggestedHeadline = () => {
    if (!suggestedHeadline) return;
    onChange({ ...card4, headline: suggestedHeadline });
  };

  const handleAiHeadlineGenerate = async () => {
    if (aiHeadlineInFlightRef.current) return;
    aiHeadlineInFlightRef.current = true;
    const prevSnapshot: Card4Data = { ...card4, points: [...card4.points] as [string, string, string] };
    const commitForCard = onChange;
    const commitHeadlineOnly = onHeadlineOnlyChange;
    const applyHeadline = (headlineValue: string) => {
      if (commitHeadlineOnly) {
        commitHeadlineOnly(headlineValue);
      } else {
        commitForCard({ ...card4Ref.current, headline: headlineValue });
      }
    };
    const avoidHeadlines = Array.from(
      new Set(
        [currentHeadline, ...recentHeadlinesRef.current]
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ).slice(-8);
    setAiHeadlineBusy(true);
    setAiFeedback(null);
    try {
      const res = await fetch('/api/broker/deal-card/ai-copy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'headline',
          posture: currentPosture,
          region: prevSnapshot.region,
          use: prevSnapshot.use,
          area: currentArea,
          priceBand: prevSnapshot.priceBand,
          currentHeadline,
          avoidHeadlines,
          currentPoints: prevSnapshot.points,
          ...(Object.keys(memoFacts).length > 0 ? { facts: memoFacts } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && typeof data.result?.headline === 'string') {
        const nextHeadline = repairDealCardLine(data.result.headline, DEAL_CARD_HEADLINE_MAX);
        recentHeadlinesRef.current = [...recentHeadlinesRef.current.slice(-7), nextHeadline];
        applyHeadline(nextHeadline);
        if (isMountedRef.current && Array.isArray(data.editorNotices)) {
          const validNotices = data.editorNotices.filter(
            (n: unknown): n is { code: string; text: string } =>
              Boolean(
                n &&
                  typeof n === 'object' &&
                  typeof (n as { code?: unknown }).code === 'string' &&
                  typeof (n as { text?: unknown }).text === 'string',
              ),
          );
          setActiveEditorNotices(validNotices);
        }
        if (isMountedRef.current) {
          if (Array.isArray(data.warnings) && data.warnings.length > 0) {
            setAiFeedback(String(data.warnings[0]));
          }
          recordChangeAndToast({
            label: 'AI 한 줄 제목 작성',
            toastMessage: 'AI가 한 줄 제목을 작성했어요',
            undo: () => applyHeadline(prevSnapshot.headline ?? ''),
          });
        }
      } else if (isMountedRef.current) {
        setAiFeedback(data?.error?.message || 'AI가 잠시 쉬고 있어요. 잠시 후 다시 눌러 주세요.');
      }
    } catch {
      // Fallback for offline/unit test environment
      const latestForFallback = card4Ref.current;
      const fallbackHeadline = pickFreshDealCardHeadline(
        {
          posture: latestForFallback.posture ?? currentPosture,
          points: latestForFallback.points,
          headline: latestForFallback.headline ?? currentHeadline,
        },
        avoidHeadlines,
      );
      recentHeadlinesRef.current = [...recentHeadlinesRef.current.slice(-7), fallbackHeadline];
      applyHeadline(fallbackHeadline);
      if (isMountedRef.current) {
        recordChangeAndToast({
          label: '한 줄 제목 추천',
          toastMessage: '한 줄 제목을 추천했어요',
          undo: () => applyHeadline(prevSnapshot.headline ?? ''),
        });
      }
    } finally {
      aiHeadlineInFlightRef.current = false;
      if (isMountedRef.current) {
        setAiHeadlineBusy(false);
      }
    }
  };

  const handlePostureChange = (posture: DealCardPosture) => {
    if (posture === currentPosture) return;
    const prevPosture = currentPosture;
    const prevArea = card4.area;
    const nextArea = resolveAreaOnPostureChange(card4, posture);
    onChange({
      ...card4,
      posture,
      area: nextArea,
    });
    setPostureSwitchSummary({
      postureTitle: POSTURE_LABELS[posture].title,
      prevArea: (prevArea || '').trim(),
      nextArea: (nextArea || '').trim(),
    });
    const restorePosture = (force = false) => {
      const latest = card4Ref.current;
      if (
        !force &&
        ((latest.posture || 'income') !== posture ||
          (latest.area || '').trim() !== (nextArea || '').trim())
      ) {
        setPendingUndoConfirm({
          label: '매물 유형 전환 후 면적 또는 유형을 직접 고치셨어요. 전환 전 상태로 되돌릴까요?',
          onConfirm: () => restorePosture(true),
        });
        return;
      }
      onChangeRef.current({
        ...latest,
        posture: prevPosture,
        area: prevArea,
      });
      setPostureSwitchSummary(null);
      setPendingUndoConfirm(null);
    };
    recordChangeAndToast({
      label: `매물 유형 변경 (${POSTURE_LABELS[posture].title})`,
      toastMessage: `${POSTURE_LABELS[posture].title} 기준으로 전환했어요`,
      undo: () => restorePosture(false),
    });
  };

  const handlePointChange = (index: 0 | 1 | 2, text: string) => {
    const nextPoints: [string, string, string] = [...card4.points];
    nextPoints[index] = applyTypedLine(card4.points[index] ?? '', text);

    const nextProvenance = { ...card4.provenance };
    const provenanceList: [ProvenanceSource, ProvenanceSource, ProvenanceSource] = [
      ...nextProvenance.points,
    ];
    provenanceList[index] = 'broker';
    nextProvenance.points = provenanceList;

    onChange({
      ...card4,
      points: nextPoints,
      provenance: nextProvenance,
    });
  };

  const handlePointBlur = (index: 0 | 1 | 2, e: React.FocusEvent<HTMLInputElement>) => {
    if (!shouldDeferBlurRepair(e)) {
      setFocusedPointIdx((prev) => (prev === index ? null : prev));
    }
    const raw = card4.points[index] ?? '';
    if (!raw.trim() || assessDealCardLine(raw).ok) return;
    if (shouldDeferBlurRepair(e)) {
      const timer = setTimeout(() => {
        if (!isMountedRef.current) return;
        const latest = card4Ref.current;
        const latestRaw = latest.points[index] ?? '';
        if (!latestRaw.trim() || assessDealCardLine(latestRaw).ok) return;
        const deferredPoints: [string, string, string] = [...latest.points];
        deferredPoints[index] = repairDealCardLine(latestRaw);
        onChangeRef.current({ ...latest, points: deferredPoints });
      }, 120);
      blurTimersRef.current.push(timer);
      return;
    }
    const nextPoints: [string, string, string] = [...card4.points];
    nextPoints[index] = repairDealCardLine(raw);
    onChange({ ...card4, points: nextPoints });
  };

  const activePointKeys = useMemo(
    () => new Set(card4.points.map((p) => p.replace(/\s+/g, '').trim()).filter(Boolean)),
    [card4.points],
  );

  const backupPointCandidates = useMemo(
    () =>
      (card4.pointCandidates ?? []).filter(
        (c) => c.text.trim() && !activePointKeys.has(c.text.replace(/\s+/g, '').trim()),
      ),
    [card4.pointCandidates, activePointKeys],
  );

  const activeEditorNotices = editorNotices !== undefined ? editorNotices : localEditorNotices;
  const setActiveEditorNotices = (next: Array<{ code: string; text: string }>) => {
    if (onEditorNoticesChange) onEditorNoticesChange(next);
    else setLocalEditorNotices(next);
  };

  const handleSwapCandidatePoint = (
    candidate: Card4PointCandidate,
    slotIdx?: 0 | 1 | 2,
  ) => {
    const incomingText = repairDealCardLine(candidate.text);
    if (!incomingText) return;
    const allowedSlots =
      Array.isArray(candidate.allowedSlots) && candidate.allowedSlots.length > 0
        ? candidate.allowedSlots
        : null;
    const fallbackSlot: 0 | 1 | 2 =
      focusedPointIdx !== null
        ? focusedPointIdx
        : lastFocusedPointIdxRef.current ?? 2;
    const targetIdx: 0 | 1 | 2 =
      slotIdx !== undefined
        ? slotIdx
        : allowedSlots && !allowedSlots.includes(fallbackSlot)
          ? allowedSlots[0]
          : fallbackSlot;

    const replacedText = (card4.points[targetIdx] ?? '').trim();
    const rawPrevSlotText = card4.points[targetIdx] ?? '';
    const prevProvList: [ProvenanceSource, ProvenanceSource, ProvenanceSource] = [
      ...(card4.provenance?.points ?? ['ai', 'ai', 'ai']),
    ];
    const prevSlotProv = prevProvList[targetIdx];
    const prevCandidates = card4.pointCandidates ? [...card4.pointCandidates] : undefined;
    const incomingKey = incomingText.replace(/\s+/g, '');
    if (replacedText.replace(/\s+/g, '') === incomingKey) return;

    const nextPoints: [string, string, string] = [...card4.points];
    nextPoints[targetIdx] = incomingText;

    const provenanceList: [ProvenanceSource, ProvenanceSource, ProvenanceSource] = [...prevProvList];
    provenanceList[targetIdx] = 'ai';

    const existingPool = card4.pointCandidates ?? [];
    const nextPool = existingPool.filter(
      (c) => c.text.replace(/\s+/g, '').trim() !== incomingKey,
    );
    if (
      replacedText &&
      !nextPool.some((c) => c.text.replace(/\s+/g, '').trim() === replacedText.replace(/\s+/g, ''))
    ) {
      nextPool.unshift({ text: replacedText });
    }
    nextPool.push({
      text: incomingText,
      ...(candidate.axis ? { axis: candidate.axis } : {}),
    });

    onChange({
      ...card4,
      points: nextPoints,
      pointCandidates: nextPool.slice(0, 8),
      provenance: { points: provenanceList },
    });

    const restoreCandidateSwap = (force = false) => {
      const latest = card4Ref.current;
      if (!force && (latest.points[targetIdx] ?? '').trim() !== incomingText) {
        setPendingUndoConfirm({
          label: `장점 ${targetIdx + 1}을 방금 직접 수정하셨어요. 그래도 '${rawPrevSlotText || '빈 칸'}'으로 되돌릴까요?`,
          onConfirm: () => restoreCandidateSwap(true),
        });
        return;
      }
      const restoredPts: [string, string, string] = [...latest.points];
      restoredPts[targetIdx] = rawPrevSlotText;
      const restoredProv: [ProvenanceSource, ProvenanceSource, ProvenanceSource] = [
        ...(latest.provenance?.points ?? ['ai', 'ai', 'ai']),
      ];
      restoredProv[targetIdx] = prevSlotProv;
      onChangeRef.current({
        ...latest,
        points: restoredPts,
        provenance: { points: restoredProv },
        ...(prevCandidates !== undefined ? { pointCandidates: prevCandidates } : {}),
      });
      setPendingUndoConfirm(null);
    };

    recordChangeAndToast({
      label: `장점 ${targetIdx + 1} 후보 교체 (${incomingText})`,
      toastMessage: `장점 ${targetIdx + 1}을 '${incomingText}'로 바꿨어요`,
      undo: () => restoreCandidateSwap(false),
    });
  };

  const mergeDedupCandidates = (
    items: Array<{ text: string; axis?: Card4PointCandidate['axis']; allowedSlots?: Array<0 | 1 | 2> }>,
  ): Card4PointCandidate[] => {
    const out: Card4PointCandidate[] = [];
    const seen = new Set<string>();
    for (const c of items) {
      const cleaned = repairDealCardLine(c.text);
      if (!cleaned) continue;
      const key = cleaned.replace(/\s+/g, '').trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({
        text: cleaned,
        ...(c.axis ? { axis: c.axis } : {}),
        ...(c.allowedSlots && c.allowedSlots.length > 0 ? { allowedSlots: c.allowedSlots } : {}),
      });
      if (out.length >= 8) break;
    }
    return out;
  };

  const handleAiRecluster = async (explicitAddressQuery?: string) => {
    if (aiPointsInFlightRef.current) return;
    aiPointsInFlightRef.current = true;
    const prevSnapshot: Card4Data = {
      ...card4,
      points: [...card4.points] as [string, string, string],
      ...(card4.pointCandidates ? { pointCandidates: [...card4.pointCandidates] } : {}),
    };
    const effectivePrivateAddress =
      (typeof explicitAddressQuery === 'string' && explicitAddressQuery.trim()) ||
      resolvedExactAddress.trim() ||
      detectedMemoAddress ||
      '';
    if (
      effectivePrivateAddress &&
      onExactAddressChange &&
      effectivePrivateAddress !== (exactAddress || '').trim()
    ) {
      onExactAddressChange(effectivePrivateAddress);
    }
    if (effectivePrivateAddress && onPrivateAddressSave && effectivePrivateAddress !== detectedMemoAddress) {
      onPrivateAddressSave(effectivePrivateAddress);
    }
    const avoidPoints = Array.from(
      new Set(
        [
          ...prevSnapshot.points,
          ...(prevSnapshot.pointCandidates?.map((c) => c.text) ?? []),
        ]
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ).slice(-12);
    setAiPointsBusy(true);
    setAiFeedback(null);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 28_000);
    try {
      const mergedReclusterFacts = {
        ...memoFacts,
        ...(prevSnapshot.landAreaPyung ? { landPyeong: prevSnapshot.landAreaPyung } : {}),
        ...(prevSnapshot.gfaPyung ? { gfaPyeong: prevSnapshot.gfaPyung } : {}),
      };
      const res = await fetch('/api/broker/deal-card/ai-copy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          mode: currentHeadline.trim() ? 'points' : 'both',
          posture: currentPosture,
          region: prevSnapshot.region,
          use: prevSnapshot.use,
          area: currentArea,
          priceBand: prevSnapshot.priceBand,
          currentHeadline,
          currentPoints: prevSnapshot.points,
          ...(avoidPoints.length > 0 ? { avoidPoints } : {}),
          candidateCount: 6,
          ...(effectivePrivateAddress ? { privateAddressQuery: effectivePrivateAddress } : {}),
          ...(Object.keys(mergedReclusterFacts).length > 0 ? { facts: mergedReclusterFacts } : {}),
        }),
      });
      clearTimeout(timeoutId);
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && Array.isArray(data.result?.points) && data.result.points.length === 3) {
        const nextPts: [string, string, string] = [
          repairDealCardLine(String(data.result.points[0] || '')),
          repairDealCardLine(String(data.result.points[1] || '')),
          repairDealCardLine(String(data.result.points[2] || '')),
        ];
        const validProvSet = new Set(['public', 'broker', 'ai']);
        const nextProv: [ProvenanceSource, ProvenanceSource, ProvenanceSource] =
          Array.isArray(data.result?.pointProvenance) &&
          data.result.pointProvenance.length === 3 &&
          data.result.pointProvenance.every((p: unknown) => typeof p === 'string' && validProvSet.has(p))
            ? [
                data.result.pointProvenance[0] as ProvenanceSource,
                data.result.pointProvenance[1] as ProvenanceSource,
                data.result.pointProvenance[2] as ProvenanceSource,
              ]
            : ['ai', 'ai', 'ai'];
        const rawCandidates: Card4PointCandidate[] = Array.isArray(data.result?.pointCandidates)
          ? data.result.pointCandidates
              .filter(
                (c: unknown): c is { text: string; axis?: Card4PointCandidate['axis'] } =>
                  Boolean(c && typeof c === 'object' && typeof (c as { text?: unknown }).text === 'string'),
              )
              .map((c: { text: string; axis?: Card4PointCandidate['axis']; allowedSlots?: unknown }) => {
                const validSlots = Array.isArray(c.allowedSlots)
                  ? c.allowedSlots.filter((s): s is 0 | 1 | 2 => s === 0 || s === 1 || s === 2)
                  : [];
                return {
                  text: repairDealCardLine(c.text),
                  ...(c.axis ? { axis: c.axis } : {}),
                  ...(validSlots.length > 0 ? { allowedSlots: validSlots } : {}),
                };
              })
              .filter((c: Card4PointCandidate) => c.text.length > 0)
              .slice(0, 8)
          : [];
        if (isMountedRef.current && Array.isArray(data.editorNotices)) {
          const validNotices = data.editorNotices.filter(
            (n: unknown): n is { code: string; text: string } =>
              Boolean(
                n &&
                  typeof n === 'object' &&
                  typeof (n as { code?: unknown }).code === 'string' &&
                  typeof (n as { text?: unknown }).text === 'string',
              ),
          );
          setActiveEditorNotices(validNotices);
        }
        const enrichedMeta = data.enrichedMeta as
          | {
              matched?: boolean;
              sourceBadges?: string[];
              regionDongLabel?: string;
              mainUseLabel?: string;
              landPyeong?: number;
              gfaPyeong?: number;
            }
          | undefined;
        if (isMountedRef.current && Array.isArray(enrichedMeta?.sourceBadges) && enrichedMeta.sourceBadges.length > 0) {
          setPublicSourceBadges(enrichedMeta.sourceBadges);
        }
        const latest = card4Ref.current;
        // 중개사가 직접 수정한 장점('broker')이 있으면 보존하고 후보함만 채운다 (DEAL-09 준수).
        // 아직 AI/폴백 상태인 미편집 3줄은 새 추천 Top-3으로 즉시 교체해 품질 복구를 한 번에 끝낸다.
        const hasBrokerEditedPoints = latest.points.some(
          (p, i) => Boolean((p || '').trim()) && (latest.provenance?.points?.[i] ?? 'broker') === 'broker',
        );
        const resolvedAreaFromPublic =
          !(latest.area ?? '').trim()
            ? currentPosture === 'value_add' && enrichedMeta?.landPyeong
              ? `토지면적 ${Math.round(enrichedMeta.landPyeong)}평`
              : enrichedMeta?.gfaPyeong
                ? `연면적 ${Math.round(enrichedMeta.gfaPyeong)}평`
                : latest.area
            : latest.area;

        if (hasBrokerEditedPoints) {
          // DEAL-09: preserve broker-edited points; load all 6+ candidates into pointCandidates tray
          const combinedCandidates = mergeDedupCandidates([
            ...nextPts.map((text) => ({ text })),
            ...rawCandidates,
          ]);
          const prevCandidates = latest.pointCandidates ? [...latest.pointCandidates] : undefined;
          onChangeRef.current({
            ...latest,
            ...(!(latest.region ?? '').trim() && enrichedMeta?.regionDongLabel
              ? { region: enrichedMeta.regionDongLabel }
              : {}),
            ...(!(latest.use ?? '').trim() && enrichedMeta?.mainUseLabel
              ? { use: enrichedMeta.mainUseLabel }
              : {}),
            ...(resolvedAreaFromPublic !== undefined ? { area: resolvedAreaFromPublic } : {}),
            ...(combinedCandidates.length > 0 ? { pointCandidates: combinedCandidates } : {}),
          });
          if (isMountedRef.current) {
            if (Array.isArray(data.warnings) && data.warnings.length > 0) {
              setAiFeedback(String(data.warnings[0]));
            }
            recordChangeAndToast({
              label: `AI 추천 후보 ${combinedCandidates.length}개 생성`,
              toastMessage: `AI가 추천 장점 ${combinedCandidates.length}개를 아래 후보함에 담았어요 (기존 장점 유지)`,
              undo: () =>
                onChangeRef.current({
                  ...card4Ref.current,
                  ...(prevCandidates !== undefined ? { pointCandidates: prevCandidates } : { pointCandidates: undefined }),
                }),
            });
          }
        } else {
          const prevPts = [...latest.points] as [string, string, string];
          const prevProv = latest.provenance;
          const prevCandidates = latest.pointCandidates ? [...latest.pointCandidates] : undefined;
          const nextCandidates = mergeDedupCandidates(rawCandidates);
          onChangeRef.current({
            ...latest,
            ...(!(latest.region ?? '').trim() && enrichedMeta?.regionDongLabel
              ? { region: enrichedMeta.regionDongLabel }
              : {}),
            ...(!(latest.use ?? '').trim() && enrichedMeta?.mainUseLabel
              ? { use: enrichedMeta.mainUseLabel } : {}),
            ...(resolvedAreaFromPublic !== undefined ? { area: resolvedAreaFromPublic } : {}),
            ...(typeof data.result.headline === 'string' && !(latest.headline ?? '').trim()
              ? { headline: repairDealCardLine(data.result.headline) }
              : {}),
            points: nextPts,
            ...(nextCandidates.length > 0 ? { pointCandidates: nextCandidates } : {}),
            provenance: { points: nextProv },
          });
          if (isMountedRef.current) {
            if (Array.isArray(data.warnings) && data.warnings.length > 0) {
              setAiFeedback(String(data.warnings[0]));
            }
            const hasAiFallbackWarning =
              Boolean(data?.usedFallback) ||
              data?.source === 'fallback' ||
              (Array.isArray(data.warnings) &&
                data.warnings.some((w: unknown) =>
                  /연결|지연|폴백|메모\s*요약|잠시/.test(String(w)),
                ));
            const hasPublicGroundedPoint = nextProv.includes('public');
            recordChangeAndToast({
              label: 'AI 장점 3줄 채움',
              toastMessage:
                enrichedMeta?.matched && !hasAiFallbackWarning && hasPublicGroundedPoint
                  ? '공공데이터를 조회해 검증된 현장 장점 3줄을 채웠어요'
                  : hasAiFallbackWarning
                    ? 'AI 연결이 원활하지 않아 확인된 정보 기준으로 장점 3줄을 정리했어요'
                    : nextCandidates.length >= 6
                      ? `메모 내용으로 장점 ${nextCandidates.length}개를 추천하고 상위 3개를 채웠어요`
                      : '메모 내용으로 장점 3줄을 채웠어요',
              undo: () =>
                onChangeRef.current({
                  ...card4Ref.current,
                  points: prevPts,
                  ...(prevProv ? { provenance: prevProv } : {}),
                  ...(prevCandidates !== undefined ? { pointCandidates: prevCandidates } : {}),
                }),
            });
          }
        }
      } else if (isMountedRef.current) {
        setAiFeedback(data?.error?.message || 'AI가 잠시 쉬고 있어요. 잠시 후 다시 눌러 주세요.');
      }
    } catch {
      const latest = card4Ref.current;
      const hasExistingPoints = latest.points.some((p) => Boolean((p || '').trim()));
      const reclustered = reclusterDealCardPointsAsAxios(latest);
      if (hasExistingPoints) {
        const prevCandidates = latest.pointCandidates ? [...latest.pointCandidates] : undefined;
        const fallbackCandidates = mergeDedupCandidates([
          ...reclustered.points.map((text) => ({ text })),
          ...availableStrengthTags.slice(0, 4).map((t) => ({ text: t.label })),
        ]);
        onChangeRef.current({
          ...latest,
          pointCandidates: fallbackCandidates,
        });
        if (isMountedRef.current) {
          recordChangeAndToast({
            label: `AI 추천 후보 ${fallbackCandidates.length}개 생성`,
            toastMessage: `추천 장점 ${fallbackCandidates.length}개를 아래 후보함에 담았어요 (기존 장점 유지)`,
            undo: () =>
              onChangeRef.current({
                ...card4Ref.current,
                ...(prevCandidates !== undefined ? { pointCandidates: prevCandidates } : { pointCandidates: undefined }),
              }),
          });
        }
      } else {
        const prevPts = [...latest.points] as [string, string, string];
        const prevProv = latest.provenance;
        const prevCandidates = latest.pointCandidates ? [...latest.pointCandidates] : undefined;
        onChangeRef.current({
          ...latest,
          ...reclustered,
          ...(latest.area !== undefined ? { area: latest.area } : {}),
        });
        if (isMountedRef.current) {
          recordChangeAndToast({
            label: '장점 3줄 추천 채움',
            toastMessage: '장점 3줄을 추천했어요',
            undo: () =>
              onChangeRef.current({
                ...card4Ref.current,
                points: prevPts,
                ...(prevProv ? { provenance: prevProv } : {}),
                ...(prevCandidates !== undefined ? { pointCandidates: prevCandidates } : {}),
              }),
          });
        }
      }
    } finally {
      clearTimeout(timeoutId);
      aiPointsInFlightRef.current = false;
      if (isMountedRef.current) {
        setAiPointsBusy(false);
      }
    }
  };

  const handleApplyAllBackupCandidates = () => {
    const topThree = backupPointCandidates.slice(0, 3);
    if (topThree.length === 0) return;
    const prevPts = [...card4.points] as [string, string, string];
    const prevProv = card4.provenance;
    const nextPts: [string, string, string] = [
      topThree[0]?.text || card4.points[0] || '',
      topThree[1]?.text || card4.points[1] || '',
      topThree[2]?.text || card4.points[2] || '',
    ];
    onChange({
      ...card4,
      points: nextPts,
      provenance: { points: ['ai', 'ai', 'ai'] },
    });
    recordChangeAndToast({
      label: '추천 장점 3개 일괄 반영',
      toastMessage: '추천 후보 3개를 장점 1~3번에 반영했어요',
      undo: () =>
        onChangeRef.current({
          ...card4Ref.current,
          points: prevPts,
          ...(prevProv ? { provenance: prevProv } : {}),
        }),
    });
  };

  const handleFieldChange = (
    field: 'region' | 'use' | 'area' | 'priceBand',
    value: string,
  ) => {
    onChange({
      ...card4,
      [field]: value,
    });
  };

  const handleAutoClean = () => {
    const prevRegion = card4.region;
    const prevUse = card4.use;
    const prevArea = card4.area;
    const prevPriceBand = card4.priceBand;
    const prevHeadline = card4.headline;
    const prevPoints: [string, string, string] = [...card4.points];

    const cleanedPts = cleanBlindPoints(card4.points).map((p) =>
      repairDealCardLine(p)
    ) as [string, string, string];
    const cleanedHeadline = card4.headline
      ? repairDealCardLine(cleanBlindPoints([card4.headline])[0] ?? '')
      : card4.headline;
    const cleanedRegion = cleanBlindPoints([card4.region])[0] || card4.region;
    const cleanedUse = cleanBlindPoints([card4.use])[0] || card4.use;
    const cleanedArea = card4.area ? cleanBlindPoints([card4.area])[0] : card4.area;
    const cleanedPriceBand = card4.priceBand ? cleanBlindPoints([card4.priceBand])[0] : card4.priceBand;

    const changedRegion = cleanedRegion !== prevRegion;
    const changedUse = cleanedUse !== prevUse;
    const changedArea = cleanedArea !== prevArea;
    const changedPriceBand = cleanedPriceBand !== prevPriceBand;
    const changedHeadline = cleanedHeadline !== prevHeadline;
    const changedPointIndices = ([0, 1, 2] as const).filter((i) => cleanedPts[i] !== prevPoints[i]);

    onChange({
      ...card4,
      region: cleanedRegion,
      use: cleanedUse,
      area: cleanedArea,
      priceBand: cleanedPriceBand,
      ...(cleanedHeadline !== undefined ? { headline: cleanedHeadline } : {}),
      points: cleanedPts,
    });

    const restoreCleanedFields = (force = false) => {
      const latest = card4Ref.current;
      const modifiedSinceClean =
        (changedHeadline && (latest.headline ?? '') !== (cleanedHeadline ?? '')) ||
        changedPointIndices.some((i) => (latest.points[i] ?? '') !== (cleanedPts[i] ?? ''));
      if (!force && modifiedSinceClean) {
        setPendingUndoConfirm({
          label: '민감정보 가리기 이후 수정한 문구가 있어요. 가리기 전 원문으로 되돌릴까요?',
          onConfirm: () => restoreCleanedFields(true),
        });
        return;
      }
      const nextPts: [string, string, string] = [...latest.points];
      for (const i of changedPointIndices) {
        nextPts[i] = prevPoints[i];
      }
      onChangeRef.current({
        ...latest,
        ...(changedRegion ? { region: prevRegion } : {}),
        ...(changedUse ? { use: prevUse } : {}),
        ...(changedArea ? { area: prevArea } : {}),
        ...(changedPriceBand ? { priceBand: prevPriceBand } : {}),
        ...(changedHeadline ? { headline: prevHeadline } : {}),
        points: nextPts,
      });
      setPendingUndoConfirm(null);
    };

    recordChangeAndToast({
      label: '비공개·민감정보 자동 가리기',
      toastMessage: '위치가 드러나는 표현을 자동으로 가렸어요',
      undo: () => restoreCleanedFields(false),
    });
  };

  const handleFixAskingPriceInCopy = () => {
    handleAutoClean();
    if (priceBandCheck) {
      const el = document.getElementById('card4-priceband-input') as HTMLInputElement | null;
      el?.focus();
    }
  };

  const postureInfo = POSTURE_LABELS[currentPosture];

  const handleFocusCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    if (!onFocusUnit) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.id === 'card4-region-input') return onFocusUnit('dc-unit-region');
    if (target.id === 'card4-use-input') return onFocusUnit('dc-unit-use');
    if (target.id === 'card4-area-input') return onFocusUnit('dc-unit-area');
    if (target.id === 'card4-priceband-input') return onFocusUnit('dc-unit-price');
    if (target.id === 'card4-headline-input') return onFocusUnit('dc-unit-headline');
    if (target.id === 'card4-point-input-0') return onFocusUnit('dc-unit-point-0');
    if (target.id === 'card4-point-input-1') return onFocusUnit('dc-unit-point-1');
    if (target.id === 'card4-point-input-2') return onFocusUnit('dc-unit-point-2');
    if (target.closest('[data-testid="card4-section-posture"]')) {
      onFocusUnit('dc-unit-posture');
    }
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onFocusUnit) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-testid^="card4-posture-chip-"]')) {
      onFocusUnit('dc-unit-posture');
    }
  };

  return (
    <div
      className={`space-y-4 ${className}`}
      data-testid="card4-confirm-card"
      data-canvas-mode="zero-tab-single"
      onFocusCapture={handleFocusCapture}
      onClickCapture={handleClickCapture}
    >
      {pendingUndoConfirm && (
        <div
          data-testid="card4-undo-overwrite-confirm"
          role="alert"
          className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3.5 text-sm text-amber-950 flex flex-wrap items-center justify-between gap-2.5"
        >
          <p className="font-bold break-keep">{pendingUndoConfirm.label}</p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="card4-undo-overwrite-confirm-btn"
              onClick={pendingUndoConfirm.onConfirm}
              className="min-h-[44px] px-3.5 py-1.5 rounded-lg bg-amber-900 hover:bg-amber-950 text-white font-bold cursor-pointer"
            >
              되돌리기 확인
            </button>
            <button
              type="button"
              data-testid="card4-undo-overwrite-cancel-btn"
              onClick={() => setPendingUndoConfirm(null)}
              className="min-h-[44px] px-3.5 py-1.5 rounded-lg border border-amber-400 bg-white hover:bg-amber-100 text-amber-950 font-semibold cursor-pointer"
            >
              유지하기
            </button>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════
       * SECTION 1: 매물 유형
       * ══════════════════════════════════════════════════════════════════ */}
      <EditorSectionCard
        data-testid="card4-section-posture"
        stepNumber={1}
        title={TERMS.postureSectionTitle}
        headerAction={headerActionsSlot}
        bodyClassName="p-4 sm:p-5"
      >
        <div data-testid="card4-posture-chips">
          <div
            className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
            role="group"
            aria-label={TERMS.postureSectionTitle}
          >
            {POSTURE_IDS.map((id) => {
              const opt = POSTURE_LABELS[id];
              const active = currentPosture === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`card4-posture-chip-${id}`}
                  onClick={() => handlePostureChange(id)}
                  className={`min-h-[54px] px-3.5 py-2.5 justify-start text-left transition cursor-pointer flex items-center gap-2 ${
                    active ? WORKBENCH_V4.choiceActive : WORKBENCH_V4.choiceIdle
                  }`}
                >
                  {active ? (
                    <span
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white"
                      aria-hidden="true"
                    >
                      <Check className="h-3.5 w-3.5 stroke-[3]" />
                    </span>
                  ) : (
                    <span
                      className="inline-flex h-5 w-5 shrink-0 rounded-full border-[1.5px] border-[#CBD5E1] bg-white"
                      aria-hidden="true"
                    />
                  )}
                  <div className="text-base font-bold break-keep">
                    {opt.title}
                  </div>
                </button>
              );
            })}
          </div>
          {postureSwitchSummary && (
            <div
              data-testid="card4-posture-switch-notice"
              role="status"
              className="mt-2.5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm text-sky-950 flex flex-wrap items-center justify-between gap-2"
            >
              <p className="font-semibold break-keep">
                매입 목적을 <strong>{postureSwitchSummary.postureTitle}</strong> 기준으로 바꿨습니다 · 대표 면적:{' '}
                {postureSwitchSummary.prevArea || '미입력'} → {postureSwitchSummary.nextArea || '미입력'} · 건축물 용도와 제목·장점은 그대로 유지했어요.
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="card4-posture-refresh-headline-btn"
                  onClick={() => {
                    setPostureSwitchSummary(null);
                    void handleAiHeadlineGenerate();
                  }}
                  className="min-h-[44px] px-3 py-1 rounded-md border border-sky-300 bg-white hover:bg-sky-100 font-bold text-sky-950 cursor-pointer"
                >
                  제목 추천 새로 받기
                </button>
                <button
                  type="button"
                  onClick={() => setPostureSwitchSummary(null)}
                  className="min-h-[44px] px-3 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-slate-700 cursor-pointer"
                >
                  유지하기
                </button>
              </div>
            </div>
          )}
        </div>
      </EditorSectionCard>

      {/* ══════════════════════════════════════════════════════════════════
       * SECTION 2: 카톡 썸네일 & 한 줄 제목
       * ══════════════════════════════════════════════════════════════════ */}
      <EditorSectionCard
        testId="card4-section-og-editor"
        stepNumber={2}
        title={TERMS.thumbnailSectionTitle}
        bodyClassName="p-4 sm:p-5 space-y-5"
      >
        {/* Dong -> Gu Fallback Notice */}
        {validation.requiresDongToGuFallback && (
          <div
            className="p-3 bg-amber-50 rounded-lg border border-amber-300 text-amber-950 text-sm flex items-start gap-2.5"
            role="alert"
          >
            <span className="text-base leading-6" aria-hidden="true">⚠</span>
            <div className="flex-1">
              <p className="font-bold">지역 표시 안내</p>
              <p className="text-sm text-amber-900 mt-0.5">
                {validation.fallbackRegionNotice ||
                  '건물 위치가 특정되지 않도록 구 단위 표기를 권장합니다.'}
              </p>
              {validation.suggestedRegion && validation.suggestedRegion !== card4.region && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleFieldChange('region', validation.suggestedRegion!)}
                  className="mt-2 min-h-[44px] text-sm font-bold px-3.5 py-1.5 bg-amber-200 hover:bg-amber-300 text-amber-950 rounded-md transition-colors cursor-pointer"
                >
                  &apos;{validation.suggestedRegion}&apos;로 바꾸기
                </button>
              )}
            </div>
          </div>
        )}

        {/* Group A: 4-Item Thumbnail Input Grid (2x2) — 팩트를 먼저 확정 */}
        <FieldGroupWell label="기본 제원" testId="card4-og-quadrant-well">
          <div
            data-testid="card4-og-quadrant-grid"
            className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[#1D1D1F]"
          >
            {/* Item 1: 지역 */}
            <div className="space-y-1">
              <label
                htmlFor="card4-region-input"
                className={WORKBENCH_V4.fieldLabel}
              >
                {TERMS.regionLabel}
              </label>
              <input
                id="card4-region-input"
                type="text"
                data-testid="card4-region-input"
                data-v4-input="true"
                value={card4.region}
                onChange={(e) => handleFieldChange('region', e.target.value)}
                className={`w-full ${WORKBENCH_V4.inputWell}`}
                placeholder="예: 서초구 잠원동"
              />
            </div>

            {/* Item 2: 용도 */}
            <div className="space-y-1">
              <label
                htmlFor="card4-use-input"
                className={WORKBENCH_V4.fieldLabel}
              >
                {TERMS.useLabel}
              </label>
              <input
                id="card4-use-input"
                type="text"
                data-testid="card4-use-input"
                data-v4-input="true"
                value={card4.use}
                onChange={(e) => handleFieldChange('use', e.target.value)}
                className={`w-full ${WORKBENCH_V4.inputWell}`}
                placeholder="예: 근린생활시설"
              />
            </div>

            {/* Item 3: 면적 (연면적 / 토지면적) */}
            <div className="space-y-1">
              <label
                htmlFor="card4-area-input"
                className={WORKBENCH_V4.fieldLabel}
              >
                {/^대지/.test(currentArea.trim())
                  ? "대지면적"
                  : /^토지/.test(currentArea.trim())
                  ? "토지면적"
                  : /^연면적/.test(currentArea.trim())
                  ? "연면적"
                  : postureInfo.areaFieldLabel}
              </label>
              <input
                id="card4-area-input"
                type="text"
                data-testid="card4-area-input"
                data-v4-input="true"
                value={currentArea}
                onChange={(e) => handleFieldChange('area', e.target.value)}
                className={`w-full ${WORKBENCH_V4.inputWell}`}
                placeholder={postureInfo.areaPlaceholder}
              />
              {hasCardContent && !currentArea.trim() && (
                <p
                  data-testid="card4-area-empty-hint"
                  className="text-sm font-semibold text-[#92400E] break-keep"
                >
                  ⚠ 면적이 비어 있어 고객 카드에 &apos;—&apos;로 나갑니다 (예: 약 200평대)
                </p>
              )}
              {areaBasisNotice && (
                <div
                  data-testid="card4-area-basis-selector"
                  role="region"
                  aria-label="면적 기준 선택"
                  className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-sm text-amber-950 space-y-2"
                >
                  <p className="font-bold break-keep">
                    직접 입력({areaBasisNotice.manualLabel})과 공부({areaBasisNotice.ledgerLabel})가 다릅니다. 사용할 기준을 고르세요.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid="card4-area-basis-manual-btn"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        if (onSelectAreaBasis) {
                          onSelectAreaBasis('manual');
                        } else {
                          onChange({
                            ...card4,
                            area: areaBasisNotice.manualLabel,
                            areaBasis: 'manual',
                          });
                        }
                      }}
                      className={`min-h-[44px] px-3 py-1.5 rounded-md border text-sm font-bold cursor-pointer ${
                        card4.areaBasis === 'manual'
                          ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                          : 'border-amber-400 bg-white hover:bg-amber-100 text-amber-950'
                      }`}
                    >
                      직접 입력 ({areaBasisNotice.manualLabel})
                    </button>
                    <button
                      type="button"
                      data-testid="card4-area-basis-ledger-btn"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        if (onSelectAreaBasis) {
                          onSelectAreaBasis('ledger');
                        } else {
                          onChange({
                            ...card4,
                            area: areaBasisNotice.ledgerLabel,
                            areaBasis: 'ledger',
                          });
                        }
                      }}
                      className={`min-h-[44px] px-3 py-1.5 rounded-md border text-sm font-bold cursor-pointer ${
                        card4.areaBasis === 'ledger'
                          ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                          : 'border-amber-400 bg-white hover:bg-amber-100 text-amber-950'
                      }`}
                    >
                      공부 기준 ({areaBasisNotice.ledgerLabel})
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Item 4: 가격 */}
            <div className="space-y-1">
              <label
                htmlFor="card4-priceband-input"
                className={WORKBENCH_V4.fieldLabel}
              >
                {TERMS.priceLabel}
              </label>
              <input
                id="card4-priceband-input"
                type="text"
                data-testid="card4-priceband-input"
                data-v4-input="true"
                value={card4.priceBand}
                onChange={(e) => handleFieldChange('priceBand', e.target.value)}
                onBlur={() => {
                  const norm = normalizePriceBandInput(card4.priceBand);
                  if (norm && norm !== card4.priceBand) {
                    handleFieldChange('priceBand', norm);
                  }
                }}
                className={`w-full ${WORKBENCH_V4.inputWell}`}
                placeholder="예: 80~90억"
              />
              {priceBandCheck && (
                <div className="pt-1 space-y-1.5" role="status">
                  <p
                    data-testid="card4-priceband-warning"
                    className="text-sm font-bold text-[#92400E] break-keep"
                  >
                    ⚠ {priceBandCheck.reason || '구간 형태(예: 70~80억)로 적어 주세요.'}
                  </p>
                  {priceBandCheck.suggested && (
                    <button
                      type="button"
                      data-testid="card4-priceband-convert-btn"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleFieldChange('priceBand', priceBandCheck.suggested!)}
                      className="min-h-[44px] px-3 py-1.5 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-sm font-bold transition cursor-pointer"
                    >
                      {priceBandCheck.suggested} 구간으로 변환
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 공개 범위 설정 (DEAL-18) — 기본 접힘으로 초에센셜리즘 편집 밀도 유지 */}
          <details
            data-testid="card4-disclosure-policy-disclosure"
            className="mt-3 rounded-[10px] bg-[#F4F7FB] border border-slate-200/80 px-3.5 py-0.5 text-sm"
          >
            <summary className="min-h-[44px] flex items-center justify-between gap-2 font-bold text-[#334155] cursor-pointer list-none">
              <span>공개 범위 조정</span>
              <span className="text-sm font-semibold text-[#475569]">
                {(card4.disclosurePolicy?.areaMode || 'exact') === 'exact'
                  ? '입력대로'
                  : card4.disclosurePolicy?.areaMode === 'band'
                    ? '광역 구간'
                    : '별도 문의'}{' '}
                · {(card4.disclosurePolicy?.regionLevel || 'dong') === 'gu' ? '구 단위' : '동 단위'} ▾
              </span>
            </summary>
            <div
              data-testid="card4-disclosure-policy"
              className="pt-2 pb-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 text-sm"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-[#334155]">공개 면적:</span>
                {(
                  [
                    { id: 'exact', label: '입력대로' },
                    { id: 'band', label: '광역 구간' },
                    { id: 'hidden', label: '별도 문의' },
                  ] as const
                ).map((opt) => {
                  const active = (card4.disclosurePolicy?.areaMode || 'exact') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`card4-disclosure-area-${opt.id}`}
                      aria-pressed={active}
                      onClick={() =>
                        onChange({
                          ...card4,
                          disclosurePolicy: {
                            ...card4.disclosurePolicy,
                            areaMode: opt.id,
                          },
                        })
                      }
                      className={`min-h-[44px] px-3 py-1 rounded-[8px] border font-bold cursor-pointer transition ${
                        active
                          ? 'border-[#2563EB] bg-[#EBF3FF] text-[#1D4ED8]'
                          : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-[#334155]">공개 지역:</span>
                {(
                  [
                    { id: 'dong', label: '동 단위' },
                    { id: 'gu', label: '구 단위' },
                  ] as const
                ).map((opt) => {
                  const active = (card4.disclosurePolicy?.regionLevel || 'dong') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`card4-disclosure-region-${opt.id}`}
                      aria-pressed={active}
                      onClick={() =>
                        onChange({
                          ...card4,
                          disclosurePolicy: {
                            ...card4.disclosurePolicy,
                            regionLevel: opt.id,
                          },
                        })
                      }
                      className={`min-h-[44px] px-3 py-1 rounded-[8px] border font-bold cursor-pointer transition ${
                        active
                          ? 'border-[#2563EB] bg-[#EBF3FF] text-[#1D4ED8]'
                          : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </details>
        </FieldGroupWell>

        {/* Group B: 한 줄 제목 — 4칸 제원 기반으로 핵심 카피를 요약하거나 AI로 작성 */}
        <FieldGroupWell
          label={TERMS.headlineLabel}
          htmlFor="card4-headline-input"
          className="pt-4 border-t border-slate-100"
          headerAction={
            <GenerativeActionButton
              testId="card4-ai-headline-btn"
              variant="secondary"
              busy={aiHeadlineBusy}
              busyLabel={TERMS.aiWriting}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleAiHeadlineGenerate}
              className="!border-transparent !bg-transparent hover:!bg-blue-50 !text-[#1D4ED8] !shadow-none"
            >
              {TERMS.aiWriteButton}
            </GenerativeActionButton>
          }
        >
          <div className="flex items-center gap-2">
            <input
              id="card4-headline-input"
              type="text"
              data-testid="card4-headline-input"
              data-single-line-title="true"
              data-v4-input="true"
              aria-describedby="card4-headline-counter"
              aria-invalid={!assessDealCardLine(currentHeadline, DEAL_CARD_HEADLINE_MAX).ok && currentHeadline.trim().length > 0}
              value={currentHeadline}
              onChange={(e) => handleHeadlineChange(e.target.value)}
              onBlur={handleHeadlineBlur}
              className={`w-full ${WORKBENCH_V4.inputWell}`}
              placeholder={`핵심 장점을 ${DEAL_CARD_HEADLINE_MAX}자 이내로 적어 주세요`}
            />
            <LineCounter text={currentHeadline} testId="card4-headline-counter" id="card4-headline-counter" max={DEAL_CARD_HEADLINE_MAX} />
          </div>
          <LineRepairHint
            text={currentHeadline}
            testId="card4-headline-repair-hint"
            max={DEAL_CARD_HEADLINE_MAX}
            onApply={(repaired) => onChange({ ...card4, headline: repaired })}
          />
          {suggestedHeadline && (
            <div
              data-testid="card4-headline-suggestion"
              className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-md bg-white border border-[#CBD5E1]"
            >
              <p className="text-sm font-bold text-[#1D1D1F] break-keep">
                추천 제목: <span data-testid="card4-headline-suggestion-text">{suggestedHeadline}</span>
              </p>
              <button
                type="button"
                data-testid="card4-headline-suggestion-apply"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleApplySuggestedHeadline}
                className="min-h-[44px] px-3.5 py-1.5 rounded-md bg-[#1E293B] hover:bg-[#1D1D1F] text-white text-sm font-bold transition cursor-pointer shrink-0"
              >
                {TERMS.applySuggestion}
              </button>
            </div>
          )}
          {headerFieldViolations.length > 0 && (
            <div className="space-y-1 pt-0.5" role="alert">
              {headerFieldViolations.map((v, idx) => (
                <p key={idx} className="text-sm text-[#991B1B] font-bold">
                  ⚠ {v.reason}
                </p>
              ))}
            </div>
          )}
        </FieldGroupWell>
      </EditorSectionCard>

      {/* ══════════════════════════════════════════════════════════════════
       * SECTION 3: 장점 3줄 (각 18자 이내)
       * ══════════════════════════════════════════════════════════════════ */}
      <EditorSectionCard
        testId="card4-section-detail-points"
        stepNumber={3}
        title={`${TERMS.pointsSectionTitle} (각 ${DEAL_CARD_LINE_MAX}자 이내)`}
        headerAction={
          <GenerativeActionButton
            testId="card4-ai-recluster-btn"
            variant="secondary"
            busy={aiPointsBusy}
            busyLabel={TERMS.aiWriting}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void handleAiRecluster()}
            className="!border-transparent !bg-transparent hover:!bg-blue-50 !text-[#1D4ED8] !shadow-none"
          >
            AI 장점 다시 추천
          </GenerativeActionButton>
        }
        bodyClassName="p-4 sm:p-5 space-y-4"
      >
        <FieldGroupWell
          label="정확한 지번 (고객 비공개 · IM·공공자료 자동 연동)"
          htmlFor="dealcard-exact-address-input"
          testId="dealcard-address-enrich-bar"
          meta={
            publicSourceBadges.length > 0 ? (
              <span
                data-testid="card4-public-source-badges"
                className="font-semibold text-emerald-900"
              >
                ✓ 공공자료 반영 ({publicSourceBadges.join(' · ')})
              </span>
            ) : undefined
          }
        >
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              id="dealcard-exact-address-input"
              type="text"
              data-testid="dealcard-exact-address-input"
              data-v4-input="true"
              aria-label="정확한 지번 (고객 비공개 · IM 자동 연동)"
              value={resolvedExactAddress}
              onChange={(e) => handleExactAddressInput(e.target.value)}
              onKeyDown={(e) => {
                const query = resolvedExactAddress.trim() || detectedMemoAddress || '';
                if (e.key === 'Enter' && query && !aiPointsBusy) {
                  e.preventDefault();
                  void handleAiRecluster(query);
                }
              }}
              placeholder={
                detectedMemoAddress
                  ? `메모 감지: ${detectedMemoAddress} (직접 수정 가능 · 비공개)`
                  : '예: 서울 강남구 역삼동 823-33 (고객 공개 화면에는 절대 노출되지 않습니다)'
              }
              className={`flex-1 ${WORKBENCH_V4.inputWell}`}
            />
            <GenerativeActionButton
              testId="dealcard-address-enrich-btn"
              variant="secondary"
              disabled={!resolvedExactAddress.trim() && !detectedMemoAddress}
              busy={aiPointsBusy}
              busyLabel="공공데이터 조회 중…"
              onClick={() => void handleAiRecluster(resolvedExactAddress.trim() || detectedMemoAddress || undefined)}
            >
              공공자료로 장점 찾기
            </GenerativeActionButton>
          </div>
        </FieldGroupWell>
        {numericSpinWarnings.length > 0 && (
          <div
            data-testid="card4-numeric-spin-advisory"
            role="status"
            className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-sm font-bold space-y-1"
          >
            <p>{numericSpinWarnings[0].reason}</p>
          </div>
        )}

        {aiFeedback && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-sm font-semibold"
          >
            {aiFeedback}
          </div>
        )}

        {readiness.priceConflicts.length > 0 && (
          <div
            data-testid="card4-price-conflict-alert"
            role="alert"
            className="p-3.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-950 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="space-y-1 flex-1 min-w-0">
              <p className="text-sm font-bold text-[#991B1B]">
                공개 가격과 문구 안의 호가가 맞지 않습니다
              </p>
              {readiness.priceConflicts.map((conflict, idx) => (
                <p key={idx} className="text-sm font-medium text-rose-900 break-keep">
                  {conflict.reason}
                </p>
              ))}
            </div>
            <button
              type="button"
              data-testid="card4-price-conflict-jump-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const firstConflict = readiness.priceConflicts[0];
                const selector =
                  typeof firstConflict?.pointIndex === 'number'
                    ? `#card4-point-input-${firstConflict.pointIndex}`
                    : '#card4-headline-input';
                const target = document.querySelector<HTMLElement>(selector);
                if (target) {
                  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  target.focus();
                }
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-md border border-rose-400 bg-white hover:bg-rose-100 text-[#991B1B] text-sm font-bold cursor-pointer shrink-0"
            >
              해당 칸으로 이동
            </button>
          </div>
        )}

        {(!validation.isValid || headerFieldViolations.length > 0) && (
          <div
            data-testid="card4-blind-alert"
            role="alert"
            className="p-3.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-950 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-[#991B1B]">
                {hasAskingPriceLeakageInCopy
                  ? '건물 위치 또는 정확한 매매 호가가 드러날 수 있는 단어가 있습니다'
                  : '건물 위치가 드러날 수 있는 단어가 있습니다'}
              </p>
              <p className="text-sm font-medium text-rose-900">
                {hasAskingPriceLeakageInCopy
                  ? '번지·건물명·상호와 정확한 매매가를 블라인드 구간으로 바꿀 수 있습니다'
                  : '번지·건물명·상호 등 비공개 정보를 안전한 표현으로 바꿀 수 있습니다'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {hasAskingPriceLeakageInCopy && (
                <button
                  type="button"
                  data-testid="card4-fix-asking-price-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleFixAskingPriceInCopy}
                  className="min-h-[44px] px-4 py-2 rounded-md border border-rose-400 bg-white hover:bg-rose-100 text-[#991B1B] text-sm font-bold transition cursor-pointer"
                >
                  가격 구간으로 맞추기
                </button>
              )}
              <button
                type="button"
                data-testid="card4-blind-clean-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleAutoClean}
                className="min-h-[44px] px-4 py-2 rounded-md bg-[#991B1B] hover:bg-rose-900 text-white text-sm font-bold transition cursor-pointer"
              >
                자동으로 가리기
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2.5">
          {([0, 1, 2] as const).map((idx) => {
            const ptText = card4.points[idx] || '';
            const ptTone: DealCardPointTone = card4.pointTones?.[idx] || DEFAULT_TONES[idx];
            const toneStyle = POSTIT_TONE_STYLES[ptTone] || POSTIT_TONE_STYLES.amber;
            const isSlotFocused = focusedPointIdx === idx;

            const pointViolations = validation.violations.filter(
              (v) => v.pointIndex === idx
            );
            const provSource: ProvenanceSource =
              card4.provenance?.points?.[idx] || 'broker';
            const provBadge = PROVENANCE_BADGES[provSource] || PROVENANCE_BADGES.broker;

            return (
              <div
                key={idx}
                data-testid={`card4-postit-card-${idx}`}
                style={{
                  borderLeftColor: toneStyle.dotHex,
                }}
                className={`rounded-lg border border-[#CBD5E1] border-l-[3px] bg-white p-3 space-y-1.5 transition ${
                  isSlotFocused ? 'ring-2 ring-[#1D4ED8]/25 border-[#1D4ED8]/50' : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-0.5">
                  <span
                    data-testid={`card4-point-provenance-${idx}`}
                    className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-sm font-semibold ${provBadge.className}`}
                  >
                    {provBadge.label}
                  </span>
                  {onPreviewPoint && (
                    <button
                      type="button"
                      data-testid={`card4-point-preview-btn-${idx}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => onPreviewPoint(idx)}
                      className="min-h-[44px] px-2.5 py-1 rounded-[8px] border border-[#64748B] bg-white hover:bg-slate-50 text-sm font-semibold text-[#1D4ED8] cursor-pointer"
                    >
                      받는 화면에서 확인
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <label
                    htmlFor={`card4-point-input-${idx}`}
                    className="font-bold text-[#334155] text-sm shrink-0 inline-flex items-center gap-1.5 px-1"
                  >
                    <span
                      aria-hidden="true"
                      style={{ backgroundColor: toneStyle.dotHex }}
                      className="inline-block w-2 h-2 rounded-full shrink-0"
                    />
                    <span>장점 {idx + 1}</span>
                  </label>
                  <input
                    id={`card4-point-input-${idx}`}
                    type="text"
                    data-testid={`card4-point-input-${idx}`}
                    data-single-line-title="true"
                    data-v4-input="true"
                    aria-describedby={`card4-point-counter-${idx}`}
                    value={ptText}
                    onFocus={() => {
                      setFocusedPointIdx(idx);
                      lastFocusedPointIdxRef.current = idx;
                    }}
                    onChange={(e) => handlePointChange(idx, e.target.value)}
                    onBlur={(e) => handlePointBlur(idx, e)}
                    className={`w-full ${WORKBENCH_V4.inputWell} ${
                      pointViolations.length > 0
                        ? 'border-red-500 bg-red-50/70 focus:border-red-600 focus:ring-red-500/20'
                        : ''
                    }`}
                    placeholder={`장점 ${idx + 1} (${DEAL_CARD_LINE_MAX}자 이내로 적어 주세요)`}
                  />
                  <LineCounter
                    text={ptText}
                    testId={`card4-point-counter-${idx}`}
                    id={`card4-point-counter-${idx}`}
                  />
                </div>
                <LineRepairHint
                  text={ptText}
                  testId={`card4-point-repair-hint-${idx}`}
                  onApply={(repaired) => {
                    const nextPts: [string, string, string] = [...card4.points];
                    nextPts[idx] = repaired;
                    onChange({ ...card4, points: nextPts });
                  }}
                />

                {/* Point Violations Alert (Blind Guard) */}
                {pointViolations.length > 0 && (
                  <div data-testid="card4-blind-violation-alert" className="space-y-1" role="alert">
                    {pointViolations.map((violation, vIdx) => (
                      <p
                        key={vIdx}
                        className="text-sm text-[#991B1B] flex items-center gap-1 font-bold pl-1"
                      >
                        <span aria-hidden="true">⚠</span>
                        <span>{violation.reason}</span>
                      </p>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Tier-3 dealNote 읽기 전용 확인행 (존재할 때만 1줄 노출, §7 없을 땐 0px) */}
        {card4.dealNote && card4.dealNote.trim().length > 0 && (
          <div
            data-testid="card4-deal-note-readonly"
            className="mt-2.5 flex items-start gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-[#334155]"
          >
            <Lock className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="font-semibold break-keep leading-snug">
              <span className="font-bold text-[#0F172A]">고객 카드 하단 자동 고지:</span>{' '}
              {card4.dealNote}
            </p>
          </div>
        )}

        {/* 중개사 전용 확인 메모 (기본 접힘 · 매수자 비노출 · 없을 땐 0px) */}
        {activeEditorNotices.length > 0 && (
          <details
            data-testid="card4-editor-notices-toggle"
            className="mt-2 rounded-lg border border-amber-200 bg-amber-50/70 text-[#334155]"
          >
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 px-3 py-1.5 text-sm font-bold text-[#78350F] select-none">
              <span>나만 보는 확인 메모 {activeEditorNotices.length}건</span>
              <span aria-hidden="true">▾</span>
            </summary>
            <div className="space-y-2 border-t border-amber-200/80 px-3 py-2.5">
              {activeEditorNotices.map((notice, nIdx) => (
                <div key={`${notice.code}-${nIdx}`} className="space-y-1.5">
                  <p className="text-sm font-medium text-[#334155] leading-snug break-keep">
                    {notice.text}
                  </p>
                  {notice.code === 'reidentification_high' &&
                    card4.disclosurePolicy?.regionLevel !== 'gu' && (
                      <button
                        type="button"
                        data-testid="card4-generalize-gu-btn"
                        onClick={() => {
                          const generalizedRegion =
                            (card4.region || '')
                              .trim()
                              .replace(/\s+[가-힣0-9]+(?:동(?:\d+가)?|\d+가)\s*$/u, '')
                              .trim() || card4.region;
                          onChange({
                            ...card4,
                            region: generalizedRegion,
                            disclosurePolicy: {
                              ...card4.disclosurePolicy,
                              regionLevel: 'gu',
                            },
                          });
                          setActiveEditorNotices(
                            activeEditorNotices.filter((item) => item.code !== 'reidentification_high'),
                          );
                        }}
                        className="min-h-[44px] px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/60 text-sm font-bold text-[#78350F] cursor-pointer"
                      >
                        구 단위로 전환
                      </button>
                    )}
                </div>
              ))}
            </div>
          </details>
        )}

        {/* AI 예비 장점 후보 (3+개 양방향 스왑 트레이) */}
        {backupPointCandidates.length > 0 && (
          <FieldGroupWell
            testId="card4-ai-candidates-tray"
            label={`추가 장점 후보 ${backupPointCandidates.length}개`}
            headerAction={
              <button
                type="button"
                data-testid="card4-ai-candidates-apply-all-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleApplyAllBackupCandidates}
                className="min-h-[44px] px-3 py-1 rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-100 text-sm font-bold text-[#0F172A] cursor-pointer"
              >
                추천 3개 모두 반영
              </button>
            }
          >
            <p className="text-sm font-medium text-[#515154]">
              위 장점 1~3번 중 바꿀 번호를 눌러 교체하세요
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(showAllCandidates ? backupPointCandidates : backupPointCandidates.slice(0, 3)).map((cand, cIdx) => {
                const axisLabel = cand.axis ? DEAL_CARD_POINT_AXIS_LABELS[cand.axis] : '추천 후보';
                return (
                  <div
                    key={`${cand.text}-${cIdx}`}
                    data-testid={`card4-ai-candidate-${cIdx}`}
                    className="rounded-md border border-[#CBD5E1] bg-white p-2.5 space-y-2"
                  >
                    <span className="inline-flex items-center rounded bg-[#F1F5F9] px-2 py-0.5 text-sm font-semibold text-[#515154]">
                      {axisLabel}
                    </span>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSwapCandidatePoint(cand)}
                      className="w-full min-h-[44px] text-left text-[15px] font-bold text-[#1D1D1F] hover:text-[#1D4ED8] transition cursor-pointer break-keep flex items-center"
                    >
                      {cand.text}
                    </button>
                    <div className="flex flex-wrap gap-1.5">
                      {([0, 1, 2] as const).map((slot) => {
                        const isFocusedSlot = focusedPointIdx === slot;
                        const slotAllowed =
                          !Array.isArray(cand.allowedSlots) ||
                          cand.allowedSlots.length === 0 ||
                          cand.allowedSlots.includes(slot);
                        return (
                          <button
                            key={slot}
                            type="button"
                            data-testid={`card4-swap-candidate-${cIdx}-to-${slot}`}
                            disabled={!slotAllowed}
                            title={
                              !slotAllowed
                                ? '이 위치에 넣으면 필수 조건이나 항목 균형이 깨질 수 있어요'
                                : undefined
                            }
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              if (!slotAllowed) return;
                              handleSwapCandidatePoint(cand, slot);
                            }}
                            className={`min-h-[44px] px-3 py-1 rounded-md border text-sm font-bold transition ${
                              !slotAllowed
                                ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                                : isFocusedSlot
                                  ? 'border-[#1E293B] bg-[#1E293B] text-white cursor-pointer'
                                  : 'border-[#CBD5E1] bg-white text-[#1D1D1F] hover:bg-[#F8FAFC] cursor-pointer'
                            }`}
                          >
                            {slot + 1}번
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            {backupPointCandidates.length > 3 && (
              <button
                type="button"
                data-testid="card4-ai-candidates-more-btn"
                onClick={() => setShowAllCandidates((prev) => !prev)}
                className="min-h-[44px] w-full rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 px-3 py-1.5 text-sm font-bold text-[#334155] cursor-pointer"
              >
                {showAllCandidates
                  ? '접기 ▴'
                  : `후보 ${backupPointCandidates.length - 3}개 더 보기 ▾`}
              </button>
            )}
          </FieldGroupWell>
        )}

        {/* 현장 장점 원클릭 추천 태그칩 */}
        <FieldGroupWell testId="dealcard-strength-tag-chips">
          {(() => {
            const emptySlotIdx = card4.points.findIndex((p) => !p || !p.trim());
            const fallbackSlotIdx = lastFocusedPointIdxRef.current ?? 2;
            const isReplacingFilled =
              focusedPointIdx !== null
                ? Boolean((card4.points[focusedPointIdx] ?? '').trim())
                : emptySlotIdx < 0;
            const captionText =
              focusedPointIdx !== null
                ? `빠른 장점 추가 · 장점 ${focusedPointIdx + 1}`
                : emptySlotIdx >= 0
                  ? `빠른 장점 추가 · 빈 칸(장점 ${emptySlotIdx + 1})에 입력`
                  : `추천 문구로 바꾸기 · 누르면 장점 ${fallbackSlotIdx + 1}${fallbackSlotIdx === 1 ? '가' : '이'} 바뀌어요 (되돌리기 가능)`;
            const chipPrefix = isReplacingFilled ? '↻' : '+';
            return (
              <>
                <p
                  data-testid="dealcard-strength-tag-caption"
                  className="text-sm font-bold text-[#334155]"
                >
                  {captionText}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {visibleStrengthTags.map((tag) => {
                    const alreadyAdded = card4.points.some((p) => p.trim() === tag.label);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        data-testid={`dealcard-strength-chip-${tag.id}`}
                        aria-pressed={alreadyAdded}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleApplyStrengthTag(tag.label)}
                        className={`min-h-[44px] px-3 py-1.5 rounded-md border text-sm font-bold transition cursor-pointer ${
                          alreadyAdded
                            ? 'border-[#1E293B] bg-[#1E293B] text-white'
                            : 'border-[#CBD5E1] bg-white text-[#1D1D1F] hover:bg-[#F1F5F9]'
                        }`}
                      >
                        {chipPrefix} {tag.label}
                      </button>
                    );
                  })}
                  {orderedStrengthTags.length > 4 && (
                    <button
                      type="button"
                      data-testid="dealcard-strength-tags-more-btn"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setShowAllStrengthTags((prev) => !prev)}
                      className="min-h-[44px] px-3 py-1.5 rounded-md border border-[#CBD5E1] bg-slate-50 text-[#334155] hover:bg-slate-100 text-sm font-semibold transition cursor-pointer"
                    >
                      {showAllStrengthTags
                        ? '추천 문구 접기 ▴'
                        : `추천 문구 ${orderedStrengthTags.length - 4}개 더 보기 ▾`}
                    </button>
                  )}
                </div>
              </>
            );
          })()}
        </FieldGroupWell>

        {recentChanges.length > 0 && (
          <details
            data-testid="card4-recent-history"
            className="rounded-lg border border-[#CBD5E1] bg-slate-50 px-3.5 py-2.5 text-sm"
          >
            <summary className="min-h-[44px] flex items-center justify-between gap-2 font-bold text-[#334155] cursor-pointer">
              <span>최근 고친 내역 ({recentChanges.length}건 · 토스트가 닫혀도 되돌릴 수 있어요)</span>
              <span aria-hidden="true">▾</span>
            </summary>
            <ul className="mt-2 space-y-1.5 border-t border-slate-200 pt-2">
              {recentChanges.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white border border-slate-200 px-2.5 py-1.5"
                >
                  <span className="font-medium text-[#0F172A] break-keep">
                    <span className="text-[#64748B] tabular-nums mr-1.5">{entry.timeLabel}</span>
                    {entry.label}
                  </span>
                  <button
                    type="button"
                    data-testid={`card4-history-undo-${entry.id}`}
                    onClick={() => entry.undo()}
                    className="min-h-[44px] px-3 py-1 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 font-bold text-[#1D4ED8] cursor-pointer shrink-0"
                  >
                    되돌리기
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}

        {onOpenPreSend && (
          <div className="pt-3 border-t border-[#E2E8F0] space-y-2.5">
            {(!readiness.canPublish || !readiness.hasArea || !readiness.hasAnyPoint) && (
              <div
                data-testid="card4-readiness-summary"
                role="status"
                className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm font-semibold text-amber-950"
              >
                {!readiness.blindResult.isValid
                  ? `⚠ 비공개 점검 필요: ${readiness.blindResult.violations[0]?.reason}`
                  : !readiness.priceBandValid
                  ? `⚠ 가격대 확인 필요: ${readiness.priceBandReason}`
                  : readiness.missingRequired.length > 0
                  ? `⚠ 필수 입력 부족: ${readiness.missingRequired.join(', ')}`
                  : !readiness.hasArea
                  ? '참고: 면적 칸이 비어 있어 고객 카드에 —로 표시됩니다.'
                  : '장점 1개 이상을 입력하면 고객에게 보낼 준비가 완료됩니다.'}
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onOpenPreSend}
                disabled={!validation.isValid || headerFieldViolations.length > 0}
                className="min-h-[56px] px-6 py-2.5 rounded-[8px] bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-base font-bold transition active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
              >
                <span>{TERMS.sendKakao}</span>
              </button>
            </div>
          </div>
        )}
      </EditorSectionCard>
    </div>
  );
}
