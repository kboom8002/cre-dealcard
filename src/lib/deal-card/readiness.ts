/**
 * DealCard Readiness, Field-Diff & Public Disclosure Projection SSOT
 *
 * Shared by list status badges, editor readiness indicators, PreSendConfirmationSheet,
 * KakaoBubblePreview, and public /dc/[id] projection so rules never drift apart.
 */

import {
  resolveCard4AreaLabel,
  type Card4Data,
  type DealCardPosture,
} from './card4-schema';
import {
  suggestFallbackRegion,
  validateBlindPoints,
  type BlindValidationResult,
} from './blind-guard';
import { validateBlindPriceBand } from './price-band';
import { POSTURE_LABELS, TERMS } from '@/lib/ux/lexicon';

export interface DealCardReadinessResult {
  isReady: boolean;
  canPublish: boolean;
  hasArea: boolean;
  areaOptional: boolean;
  missingRequired: string[];
  blindResult: BlindValidationResult;
  priceBandValid: boolean;
  priceBandReason?: string;
  headlinePresent: boolean;
  hasAnyPoint: boolean;
}

export function evaluateDealCardReadiness(
  card4: Partial<Card4Data> | null | undefined,
  opts?: { awaitingMemoGeneration?: boolean },
): DealCardReadinessResult {
  const safe = card4 ?? {};
  const points = Array.isArray(safe.points)
    ? [safe.points[0] || '', safe.points[1] || '', safe.points[2] || '']
    : ['', '', ''];
  const region = (safe.region || '').trim();
  const use = (safe.use || '').trim();
  const area = (safe.area !== undefined ? safe.area : resolveCard4AreaLabel(safe)).trim();
  const priceBand = (safe.priceBand || '').trim();
  const headline = (safe.headline || '').trim();

  const blindResult = opts?.awaitingMemoGeneration
    ? {
        isValid: true,
        cleanedPoints: points,
        violations: [],
        requiresDongToGuFallback: false,
        suggestedRegion: region || '권역 미정',
      }
    : validateBlindPoints(
        [...points, region, use, area, ...(headline ? [headline] : [])],
        {
          region: region || undefined,
          assetType: use || undefined,
        },
      );

  const missingRequired: string[] = [];
  if (!region) missingRequired.push(TERMS.regionLabel);
  if (!use) missingRequired.push(TERMS.useLabel);
  if (!priceBand) missingRequired.push(TERMS.priceLabel);

  const areaMode = safe.disclosurePolicy?.areaMode;
  const areaOptional = areaMode === 'hidden';
  const hasArea = Boolean(area) || areaOptional;

  const priceBandCheck = priceBand
    ? validateBlindPriceBand(priceBand)
    : { valid: false, reason: '블라인드 가격 구간을 입력해 주세요.' };
  const priceBandValid = priceBand ? priceBandCheck.valid : true;

  const hasAnyPoint = points.some((p) => Boolean((p || '').trim()));
  const awaiting = Boolean(opts?.awaitingMemoGeneration);

  const canPublish =
    !awaiting &&
    blindResult.isValid &&
    priceBandValid &&
    missingRequired.length === 0;

  const isReady = canPublish && hasArea && hasAnyPoint;

  return {
    isReady,
    canPublish,
    hasArea,
    areaOptional,
    missingRequired,
    blindResult,
    priceBandValid,
    priceBandReason: priceBandCheck.reason,
    headlinePresent: Boolean(headline),
    hasAnyPoint,
  };
}

export interface DealCardFieldDiff {
  label: string;
  liveValue: string;
  draftValue: string;
}

function normalizePostureLabel(posture?: DealCardPosture): string {
  const p = posture || 'income';
  return POSTURE_LABELS[p]?.title || '임대수익용';
}

export function computeDealCardFieldDiffs(
  publishedCard4: Partial<Card4Data> | null | undefined,
  draftCard4: Partial<Card4Data> | null | undefined,
): DealCardFieldDiff[] {
  if (!publishedCard4 || !draftCard4) return [];
  const diffs: DealCardFieldDiff[] = [];

  const pushIfChanged = (label: string, liveRaw: unknown, draftRaw: unknown) => {
    const liveValue = String(liveRaw ?? '').trim();
    const draftValue = String(draftRaw ?? '').trim();
    if (liveValue !== draftValue) {
      diffs.push({ label, liveValue, draftValue });
    }
  };

  pushIfChanged(
    '매물 유형',
    normalizePostureLabel(publishedCard4.posture),
    normalizePostureLabel(draftCard4.posture),
  );
  pushIfChanged('지역', publishedCard4.region, draftCard4.region);
  pushIfChanged('용도', publishedCard4.use, draftCard4.use);

  const liveArea =
    publishedCard4.area !== undefined
      ? publishedCard4.area
      : resolveCard4AreaLabel(publishedCard4);
  const draftArea =
    draftCard4.area !== undefined
      ? draftCard4.area
      : resolveCard4AreaLabel(draftCard4);
  pushIfChanged('면적', liveArea, draftArea);

  pushIfChanged('가격대', publishedCard4.priceBand, draftCard4.priceBand);
  pushIfChanged('한 줄 제목', publishedCard4.headline, draftCard4.headline);

  const livePts = Array.isArray(publishedCard4.points) ? publishedCard4.points : [];
  const draftPts = Array.isArray(draftCard4.points) ? draftCard4.points : [];
  for (let i = 0; i < 3; i++) {
    pushIfChanged(`장점 ${i + 1}`, livePts[i] || '', draftPts[i] || '');
  }

  return diffs;
}

export function formatExplicitAreaRange(
  prefix: '연면적' | '토지' | '대지',
  pyung: number,
): string {
  if (!Number.isFinite(pyung) || pyung <= 0) return '면적 확인 중';
  if (pyung < 50) return `${prefix} 50평 미만`;
  if (pyung < 100) return `${prefix} 50평 이상 100평 미만`;
  if (pyung < 1000) {
    const lower = Math.floor(pyung / 100) * 100;
    const upper = lower + 100;
    return `${prefix} ${lower.toLocaleString('ko-KR')}평 이상 ${upper.toLocaleString('ko-KR')}평 미만`;
  }
  const lower = Math.floor(pyung / 1000) * 1000;
  const upper = lower + 1000;
  return `${prefix} ${lower.toLocaleString('ko-KR')}평 이상 ${upper.toLocaleString('ko-KR')}평 미만`;
}

/**
 * Single public projection helper shared across KakaoBubblePreview, PreSend summary text,
 * and public /dc/[id] view when disclosurePolicy is set.
 */
export function resolvePublicDealCardArea(card4: Partial<Card4Data>): string {
  const areaMode = card4.disclosurePolicy?.areaMode;
  if (areaMode === 'hidden') return '별도 문의';

  const rawArea =
    card4.area !== undefined ? card4.area.trim() : resolveCard4AreaLabel(card4);

  if (areaMode === 'band') {
    if (!rawArea) {
      const posture = card4.posture || 'income';
      if (posture === 'value_add' && card4.landAreaPyung) {
        return formatExplicitAreaRange('토지', card4.landAreaPyung);
      }
      if (card4.gfaPyung) return formatExplicitAreaRange('연면적', card4.gfaPyung);
      if (card4.landAreaPyung) return formatExplicitAreaRange('토지', card4.landAreaPyung);
      return '';
    }
    if (/(?:이상\s*[\d,]+(?:\.\d+)?평\s*미만|\d+(?:\.\d+)?~\d+(?:\.\d+)?평|50평\s*미만|별도\s*문의|평대)/.test(rawArea)) {
      return rawArea;
    }
    const m = rawArea.match(/(토지면적|토지|대지면적|대지|연면적|연)?\s*(?:약\s*)?([\d,]+(?:\.\d+)?)\s*평/);
    if (m) {
      const val = Number(m[2].replace(/,/g, ''));
      const prefix: '연면적' | '토지' =
        m[1] && /(?:토지|대지)/.test(m[1])
          ? '토지'
          : card4.posture === 'value_add' && !m[1]
            ? '토지'
            : '연면적';
      return formatExplicitAreaRange(prefix, val);
    }
  }

  return rawArea;
}

export function resolvePublicDealCardRegion(card4: Partial<Card4Data>): string {
  const region = (card4.region || '').trim();
  if (!region) return '';
  if (card4.disclosurePolicy?.regionLevel === 'gu') {
    return suggestFallbackRegion(region);
  }
  return region;
}
