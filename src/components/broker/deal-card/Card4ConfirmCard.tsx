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
import { Sparkles } from 'lucide-react';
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
  validateBlindPoints,
} from '@/lib/deal-card/blind-guard';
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
  countVerifiedStrengthSignals,
  extractAddressQueryFromMemo,
  extractMemoStructuredFacts,
} from '@/lib/deal-card/memo-pairing';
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
  /** 보강용으로 입력한 지번을 중개인 비공개 메모에만 안전하게 병합 (고객 공개 카드에는 절대 비노출) */
  onPrivateAddressSave?: (addressQuery: string) => void;
  onChange: (updated: Card4Data) => void;
  /** 비동기 제목 생성 완료 시 대상 매물의 최신 스냅샷 기준으로 headline만 원자 갱신 */
  onHeadlineOnlyChange?: (headline: string) => void;
  onSave?: () => void;
  onOpenPreSend?: () => void;
  onFocusUnit?: (unitId: string) => void;
  /** Optional contextual action slot rendered inline on the right of Section 1 header */
  headerActionsSlot?: React.ReactNode;
  isSaving?: boolean;
  isDirty?: boolean;
  className?: string;
}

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
  onPrivateAddressSave,
  onChange,
  onHeadlineOnlyChange,
  onOpenPreSend,
  onFocusUnit,
  headerActionsSlot,
  className = '',
}: Card4ConfirmCardProps) {
  const [aiHeadlineBusy, setAiHeadlineBusy] = useState(false);
  const [aiPointsBusy, setAiPointsBusy] = useState(false);
  const [aiFeedback, setAiFeedback] = useState<string | null>(null);
  const [focusedPointIdx, setFocusedPointIdx] = useState<0 | 1 | 2 | null>(null);
  const [privateAddressInput, setPrivateAddressInput] = useState('');
  const [showAddressInputManual, setShowAddressInputManual] = useState(false);
  const [showAllStrengthTags, setShowAllStrengthTags] = useState(false);
  const [publicSourceBadges, setPublicSourceBadges] = useState<string[]>([]);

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
  const verifiedMemoSignalCount = useMemo(
    () => countVerifiedStrengthSignals(memoFacts),
    [memoFacts],
  );
  const shouldPromptAddressBar = Boolean(
    showAddressInputManual ||
      (!detectedMemoAddress &&
        publicSourceBadges.length === 0 &&
        verifiedMemoSignalCount < 2 &&
        hasCardContent),
  );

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

  // Validate blind guard rules across points + headline + fields
  const validation = useMemo(() => {
    return validateBlindPoints(card4.points, {
      region: card4.region,
      assetType: card4.use,
    });
  }, [card4.points, card4.region, card4.use]);

  const headerFieldViolations = useMemo(() => {
    const check = validateBlindPoints([
      card4.region || '',
      card4.use || '',
      card4.area || '',
      card4.priceBand || '',
      card4.headline || '',
    ]);
    return check.violations;
  }, [card4.region, card4.use, card4.area, card4.priceBand, card4.headline]);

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
    const prevPoints: [string, string, string] = [...card4.points];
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
    const hadExistingValue = Boolean((card4.points[targetIdx] ?? '').trim());
    if ((card4.points[targetIdx] ?? '').trim() === trimmed) return;
    const nextPoints: [string, string, string] = [...card4.points];
    nextPoints[targetIdx] = trimmed;
    const provenanceList: [ProvenanceSource, ProvenanceSource, ProvenanceSource] = [
      ...(card4.provenance?.points ?? ['public', 'public', 'public']),
    ];
    provenanceList[targetIdx] = 'broker';
    onChange({
      ...card4,
      points: nextPoints,
      provenance: { points: provenanceList },
    });
    showUndoToast({
      message: hadExistingValue
        ? `장점 ${targetIdx + 1} 문구를 바꿨어요`
        : `장점 ${targetIdx + 1}에 '${trimmed}'를 넣었어요`,
      undoAction: () =>
        onChangeRef.current({
          ...card4Ref.current,
          points: prevPoints,
        }),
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
        if (isMountedRef.current) {
          if (Array.isArray(data.warnings) && data.warnings.length > 0) {
            setAiFeedback(String(data.warnings[0]));
          }
          showUndoToast({
            message: 'AI가 한 줄 제목을 작성했어요',
            undoAction: () => applyHeadline(prevSnapshot.headline ?? ''),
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
        showUndoToast({
          message: '한 줄 제목을 추천했어요',
          undoAction: () => applyHeadline(prevSnapshot.headline ?? ''),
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
    const prevSnapshot: Card4Data = { ...card4, points: [...card4.points] as [string, string, string] };
    const commitForCard = onChange;
    const nextArea = resolveAreaOnPostureChange(card4, posture);
    commitForCard({
      ...card4,
      posture,
      area: nextArea,
    });
    showUndoToast({
      message: `${POSTURE_LABELS[posture].title} 기준으로 전환했어요`,
      undoAction: () => commitForCard(prevSnapshot),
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

  const handleSwapCandidatePoint = (
    candidate: Card4PointCandidate,
    slotIdx?: 0 | 1 | 2,
  ) => {
    const incomingText = repairDealCardLine(candidate.text);
    if (!incomingText) return;
    const prevSnapshot: Card4Data = {
      ...card4,
      points: [...card4.points] as [string, string, string],
      ...(card4.pointCandidates ? { pointCandidates: [...card4.pointCandidates] } : {}),
    };
    const targetIdx: 0 | 1 | 2 =
      slotIdx !== undefined
        ? slotIdx
        : focusedPointIdx !== null
          ? focusedPointIdx
          : lastFocusedPointIdxRef.current ?? 2;

    const replacedText = (card4.points[targetIdx] ?? '').trim();
    const incomingKey = incomingText.replace(/\s+/g, '');
    if (replacedText.replace(/\s+/g, '') === incomingKey) return;

    const nextPoints: [string, string, string] = [...card4.points];
    nextPoints[targetIdx] = incomingText;

    const provenanceList: [ProvenanceSource, ProvenanceSource, ProvenanceSource] = [
      ...(card4.provenance?.points ?? ['ai', 'ai', 'ai']),
    ];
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

    showUndoToast({
      message: `장점 ${targetIdx + 1}을 '${incomingText}'로 바꿨어요`,
      undoAction: () => onChange(prevSnapshot),
    });
  };

  const handleAiRecluster = async (explicitAddressQuery?: string) => {
    if (aiPointsInFlightRef.current) return;
    aiPointsInFlightRef.current = true;
    const prevSnapshot: Card4Data = {
      ...card4,
      points: [...card4.points] as [string, string, string],
      ...(card4.pointCandidates ? { pointCandidates: [...card4.pointCandidates] } : {}),
    };
    const commitForCard = onChange;
    const effectivePrivateAddress =
      (typeof explicitAddressQuery === 'string' && explicitAddressQuery.trim()) ||
      privateAddressInput.trim() ||
      detectedMemoAddress ||
      '';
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
    try {
      const res = await fetch('/api/broker/deal-card/ai-copy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
          ...(Object.keys(memoFacts).length > 0 ? { facts: memoFacts } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && Array.isArray(data.result?.points) && data.result.points.length === 3) {
        const nextPts: [string, string, string] = [
          repairDealCardLine(String(data.result.points[0] || '')),
          repairDealCardLine(String(data.result.points[1] || '')),
          repairDealCardLine(String(data.result.points[2] || '')),
        ];
        const nextCandidates: Card4PointCandidate[] = Array.isArray(data.result?.pointCandidates)
          ? data.result.pointCandidates
              .filter(
                (c: unknown): c is { text: string; axis?: Card4PointCandidate['axis'] } =>
                  Boolean(c && typeof c === 'object' && typeof (c as { text?: unknown }).text === 'string'),
              )
              .map((c: { text: string; axis?: Card4PointCandidate['axis'] }) => ({
                text: repairDealCardLine(c.text),
                ...(c.axis ? { axis: c.axis } : {}),
              }))
              .filter((c: Card4PointCandidate) => c.text.length > 0)
              .slice(0, 8)
          : [];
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
          setShowAddressInputManual(false);
        }
        const latest = card4Ref.current;
        const resolvedAreaFromPublic =
          !(latest.area ?? '').trim()
            ? currentPosture === 'value_add' && enrichedMeta?.landPyeong
              ? `토지면적 ${Math.round(enrichedMeta.landPyeong)}평`
              : enrichedMeta?.gfaPyeong
                ? `연면적 ${Math.round(enrichedMeta.gfaPyeong)}평`
                : latest.area
            : latest.area;
        commitForCard({
          ...latest,
          ...(!(latest.region ?? '').trim() && enrichedMeta?.regionDongLabel
            ? { region: enrichedMeta.regionDongLabel }
            : {}),
          ...(!(latest.use ?? '').trim() && enrichedMeta?.mainUseLabel
            ? { use: enrichedMeta.mainUseLabel }
            : {}),
          ...(resolvedAreaFromPublic !== undefined ? { area: resolvedAreaFromPublic } : {}),
          ...(typeof data.result.headline === 'string' && !(latest.headline ?? '').trim()
            ? { headline: repairDealCardLine(data.result.headline) }
            : {}),
          points: nextPts,
          ...(nextCandidates.length > 0 ? { pointCandidates: nextCandidates } : {}),
          provenance: { points: ['ai', 'ai', 'ai'] },
        });
        if (isMountedRef.current) {
          if (Array.isArray(data.warnings) && data.warnings.length > 0) {
            setAiFeedback(String(data.warnings[0]));
          }
          showUndoToast({
            message:
              enrichedMeta?.matched
                ? '공공데이터를 조회해 검증된 현장 장점 3줄을 채웠어요'
                : nextCandidates.length >= 6
                  ? `AI가 장점 ${nextCandidates.length}개를 추천하고 상위 3개를 채웠어요`
                  : 'AI가 장점 3줄을 작성했어요',
            undoAction: () =>
              commitForCard({
                ...card4Ref.current,
                points: prevSnapshot.points,
                ...(prevSnapshot.pointCandidates ? { pointCandidates: prevSnapshot.pointCandidates } : {}),
              }),
          });
        }
      } else if (isMountedRef.current) {
        setAiFeedback(data?.error?.message || 'AI가 잠시 쉬고 있어요. 잠시 후 다시 눌러 주세요.');
      }
    } catch {
      const latest = card4Ref.current;
      const reclustered = reclusterDealCardPointsAsAxios(latest);
      commitForCard({
        ...latest,
        ...reclustered,
        ...(latest.area !== undefined ? { area: latest.area } : {}),
      });
      if (isMountedRef.current) {
        showUndoToast({
          message: '장점 3줄을 추천했어요',
          undoAction: () =>
            commitForCard({
              ...card4Ref.current,
              points: prevSnapshot.points,
              ...(prevSnapshot.pointCandidates ? { pointCandidates: prevSnapshot.pointCandidates } : {}),
            }),
        });
      }
    } finally {
      aiPointsInFlightRef.current = false;
      if (isMountedRef.current) {
        setAiPointsBusy(false);
      }
    }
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
    const prevSnapshot: Card4Data = {
      ...card4,
      points: [...card4.points] as [string, string, string],
    };
    const commitForCard = onChange;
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

    commitForCard({
      ...card4,
      region: cleanedRegion,
      use: cleanedUse,
      area: cleanedArea,
      priceBand: cleanedPriceBand,
      ...(cleanedHeadline !== undefined ? { headline: cleanedHeadline } : {}),
      points: cleanedPts,
    });

    showUndoToast({
      message: '위치가 드러나는 표현을 자동으로 가렸어요',
      undoAction: () => commitForCard(prevSnapshot),
    });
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
      {/* ══════════════════════════════════════════════════════════════════
       * SECTION 1: 매물 유형
       * ══════════════════════════════════════════════════════════════════ */}
      <EditorSectionCard
        data-testid="card4-section-posture"
        title={TERMS.postureSectionTitle}
        headerAction={headerActionsSlot}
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
                  className={`min-h-[54px] px-3.5 py-2.5 rounded-md text-left transition cursor-pointer ${
                    active
                      ? 'border-2 border-[#1D4ED8] bg-white text-[#0F172A] shadow-2xs'
                      : 'border border-[#CBD5E1] bg-white text-[#475569] hover:border-[#94A3B8]'
                  }`}
                >
                  <div className="text-[15px] font-bold text-[#1D1D1F] break-keep">
                    {opt.title}
                  </div>
                  <div
                    className={`text-sm mt-0.5 break-keep ${
                      active ? 'text-[#1E40AF] font-semibold' : 'text-[#515154]'
                    }`}
                  >
                    {opt.subtitle}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </EditorSectionCard>

      {/* ══════════════════════════════════════════════════════════════════
       * SECTION 2: 카톡 썸네일 & 한 줄 제목
       * ══════════════════════════════════════════════════════════════════ */}
      <EditorSectionCard
        testId="card4-section-og-editor"
        title={TERMS.thumbnailSectionTitle}
        bodyClassName="space-y-4"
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
        <FieldGroupWell label="카톡 4칸 기본 제원" testId="card4-og-quadrant-well">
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
                {postureInfo.areaFieldLabel}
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
        </FieldGroupWell>

        {/* Group B: 한 줄 제목 — 4칸 제원 기반으로 핵심 카피를 요약하거나 AI로 작성 */}
        <FieldGroupWell
          label={`${TERMS.headlineLabel} (${DEAL_CARD_HEADLINE_MAX}자 이내)`}
          htmlFor="card4-headline-input"
          headerAction={
            <GenerativeActionButton
              testId="card4-ai-headline-btn"
              variant="secondary"
              busy={aiHeadlineBusy}
              busyLabel={TERMS.aiWriting}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleAiHeadlineGenerate}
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
        title={`${TERMS.pointsSectionTitle} (각 ${DEAL_CARD_LINE_MAX}자 이내)`}
        headerAction={
          <div className="flex flex-wrap items-center gap-2">
            {!shouldPromptAddressBar && (
              <button
                type="button"
                data-testid="card4-toggle-address-enrich-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setShowAddressInputManual((prev) => !prev)}
                className={WORKBENCH_V4.tier3Utility}
              >
                지번으로 공공데이터 장점 보강
              </button>
            )}
            <GenerativeActionButton
              testId="card4-ai-recluster-btn"
              variant="secondary"
              busy={aiPointsBusy}
              busyLabel={TERMS.aiWriting}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void handleAiRecluster()}
            >
              {backupPointCandidates.length > 0 ? 'AI 장점 다시 추천' : 'AI로 6개 추천'}
            </GenerativeActionButton>
          </div>
        }
        bodyClassName="space-y-3.5"
      >
        {publicSourceBadges.length > 0 && (
          <div
            data-testid="card4-public-source-badges"
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-sm font-semibold text-emerald-950"
          >
            <span>
              ✓ 공공데이터 검증 반영됨 ({publicSourceBadges.join(' · ')}) · 원문 지번은 고객 카드에서 숨겼어요
            </span>
          </div>
        )}

        {shouldPromptAddressBar && (
          <div
            data-testid="dealcard-address-enrich-bar"
            className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 space-y-2"
          >
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-[#0F172A] break-keep">
                알려주신 지번은 고객 카드에 절대 안 나가요 · 건축물대장 같은 공공자료로 장점만 찾아요
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="text"
                data-testid="dealcard-address-enrich-input"
                value={privateAddressInput}
                onChange={(e) => setPrivateAddressInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && privateAddressInput.trim() && !aiPointsBusy) {
                    e.preventDefault();
                    void handleAiRecluster(privateAddressInput);
                  }
                }}
                placeholder="예: 강남구 역삼동 735-12 또는 테헤란로 152 (나만 보는 비공개)"
                className={`flex-1 ${WORKBENCH_V4.inputWell}`}
              />
              <GenerativeActionButton
                testId="dealcard-address-enrich-btn"
                variant="secondary"
                disabled={!privateAddressInput.trim()}
                busy={aiPointsBusy}
                busyLabel="공공데이터 조회 중…"
                onClick={() => void handleAiRecluster(privateAddressInput)}
              >
                공공자료로 장점 찾기
              </GenerativeActionButton>
            </div>
          </div>
        )}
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

        {(!validation.isValid || headerFieldViolations.length > 0) && (
          <div
            data-testid="card4-blind-alert"
            role="alert"
            className="p-3.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-950 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-[#991B1B]">
                건물 위치가 드러날 수 있는 단어가 있습니다
              </p>
              <p className="text-sm font-medium text-rose-900">
                번지·건물명·상호 등 비공개 정보를 안전한 표현으로 바꿀 수 있습니다
              </p>
            </div>
            <button
              type="button"
              data-testid="card4-blind-clean-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleAutoClean}
              className="min-h-[44px] px-4 py-2 rounded-md bg-[#991B1B] hover:bg-rose-900 text-white text-sm font-bold transition cursor-pointer shrink-0"
            >
              자동으로 가리기
            </button>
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

            return (
              <div
                key={idx}
                data-testid={`card4-postit-card-${idx}`}
                style={{
                  borderLeftColor: toneStyle.dotHex,
                }}
                className={`rounded-lg border border-[#CBD5E1] border-l-[3px] bg-[#F8FAFC] p-3 space-y-1.5 transition ${
                  isSlotFocused ? 'ring-2 ring-[#1D4ED8]/25 border-[#1D4ED8]/50 bg-white' : ''
                }`}
              >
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

        {/* AI 예비 장점 후보 (3+개 양방향 스왑 트레이) */}
        {backupPointCandidates.length > 0 && (
          <FieldGroupWell
            testId="card4-ai-candidates-tray"
            label={`추가 장점 후보 ${backupPointCandidates.length}개`}
          >
            <p className="text-sm font-medium text-[#515154]">
              위 장점 1~3번 중 바꿀 번호를 눌러 교체하세요
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {backupPointCandidates.map((cand, cIdx) => {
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
                        return (
                          <button
                            key={slot}
                            type="button"
                            data-testid={`card4-swap-candidate-${cIdx}-to-${slot}`}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => handleSwapCandidatePoint(cand, slot)}
                            className={`min-h-[44px] px-3 py-1 rounded-md border text-sm font-bold transition cursor-pointer ${
                              isFocusedSlot
                                ? 'border-[#1E293B] bg-[#1E293B] text-white'
                                : 'border-[#CBD5E1] bg-white text-[#1D1D1F] hover:bg-[#F8FAFC]'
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
                  : `추천 문구로 바꾸기 · 누르면 장점 ${fallbackSlotIdx + 1}이 바뀝니다 (실행 취소 가능)`;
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

        {onOpenPreSend && (
          <div className="pt-3 border-t border-[#E2E8F0] flex justify-end">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onOpenPreSend}
              disabled={!validation.isValid || headerFieldViolations.length > 0}
              className="min-h-[48px] px-6 py-2.5 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-base font-bold transition active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
            >
              <span>{TERMS.sendKakao}</span>
            </button>
          </div>
        )}
      </EditorSectionCard>
    </div>
  );
}
