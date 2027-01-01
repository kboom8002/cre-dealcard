/**
 * @file surface-projector.ts
 * @description Cycle 1 Structural Eradication (Lever ② · T1) — Single Projected DealCard Surface ViewModel SSOT.
 *
 * Guarantees that all 4 DealCard surfaces (KakaoBubblePreview, PreSendConfirmationSheet,
 * `/dc/[id]`, and OG `/api/og/deal/[id]/kakao-v2`) render identical labels, compact area
 * ranges, endpoint-derived `㎡` bands, posture badges, price labels, and recipient CTAs
 * without duplicating formatting logic.
 */
import type { Card4Data, DealCardPosture } from './card4-schema';
import { formatAreaBandSqmSuffix } from './format-area-band';
import { normalizePriceBandInput } from './price-band';
import {
  projectPublicDealCardDisplay,
  splitSemanticAreaRangeLabel,
  type PublicDealCardDisplayProjection,
  type SemanticAreaRangeDisplay,
} from './readiness';
import { DEAL_CARD_HEADLINE_MAX, deriveDealCardHeadline, repairDealCardLine } from './copy-limits';
import { TERMS } from '@/lib/ux/lexicon';

export const DEALCARD_SURFACE_LABELS = {
  region: '지역',
  use: '용도',
  price: '매매 희망가',
  areaGfa: '연면적',
  areaLand: '토지',
  areaLandAlt: '대지',
  areaFallback: '면적',
} as const;

export const DEALCARD_RECIPIENT_CTAS = [
  '전화로 물어보기',
  '제안서 요청',
  '연락처 복사',
] as const;

export const DEALCARD_POSTURE_BADGE_LABELS: Readonly<Record<DealCardPosture, string>> = {
  income: '임대수익형',
  owner_occupied: '사옥용',
  value_add: '신축·개발용',
};

export interface DealCardAreaProjection {
  hasPublicArea: boolean;
  isHiddenInquiryArea: boolean;
  areaLabel: string;
  areaValue: string;
  areaParts: SemanticAreaRangeDisplay;
  areaSqmSuffix: string | null;
}

export function formatDealCardAreaProjection(
  rawAreaInput: string | null | undefined,
  opts?: {
    posture?: string | null;
    areaMode?: 'exact' | 'band' | 'hidden';
  },
): DealCardAreaProjection {
  const rawBandedArea = String(rawAreaInput ?? '').trim();
  const hasPublicArea =
    Boolean(rawBandedArea) &&
    rawBandedArea !== '—' &&
    rawBandedArea !== '면적 미정' &&
    rawBandedArea !== '면적 상세확인' &&
    !/^(?:연면적|토지면적|대지면적|토지|대지)?\s*0\s*평$/.test(rawBandedArea);
  const isHiddenInquiryArea =
    opts?.areaMode === 'hidden' || rawBandedArea === '별도 문의';
  const isLandArea =
    /^(?:토지면적|토지|대지면적|대지)(?=\s|$|[0-9약])/.test(rawBandedArea) ||
    (!/^연면적(?=\s|$|[0-9약])/.test(rawBandedArea) &&
      !isHiddenInquiryArea &&
      (opts?.posture === 'development' || opts?.posture === 'value_add'));
  const areaLabel = !hasPublicArea
    ? TERMS.areaLabel
    : isHiddenInquiryArea
      ? DEALCARD_SURFACE_LABELS.areaFallback
      : isLandArea
        ? /^대지/.test(rawBandedArea)
          ? DEALCARD_SURFACE_LABELS.areaLandAlt
          : DEALCARD_SURFACE_LABELS.areaLand
        : DEALCARD_SURFACE_LABELS.areaGfa;
  const areaStripped = hasPublicArea
    ? areaLabel !== TERMS.areaLabel && areaLabel !== DEALCARD_SURFACE_LABELS.areaFallback
      ? rawBandedArea.replace(/^(?:연면적|토지면적|대지면적|토지|대지)\s*/, '').trim()
      : rawBandedArea
    : '';
  const compactRangeMatch = areaStripped.match(
    /^(\d[\d,]*)\s*평\s*이상\s*(\d[\d,]*)\s*평\s*미만$/,
  );
  const areaValue = (
    compactRangeMatch
      ? `${compactRangeMatch[1]}~${compactRangeMatch[2]}평`
      : areaStripped
  ).replace(/^약\s+(\d[\d,]*평대)$/, '$1');
  const areaParts = splitSemanticAreaRangeLabel(areaValue);
  const areaSqmSuffix =
    hasPublicArea && !isHiddenInquiryArea
      ? formatAreaBandSqmSuffix(areaValue)
      : null;

  return {
    hasPublicArea,
    isHiddenInquiryArea,
    areaLabel,
    areaValue,
    areaParts,
    areaSqmSuffix,
  };
}

export interface DealCardSurfaceViewModel {
  publicDisplay: PublicDealCardDisplayProjection;
  regionText: string;
  useText: string;
  areaLabel: string;
  areaValue: string;
  areaParts: SemanticAreaRangeDisplay;
  areaSqmSuffix: string | null;
  hasPublicArea: boolean;
  isHiddenInquiryArea: boolean;
  priceLabel: typeof DEALCARD_SURFACE_LABELS.price;
  priceValue: string;
  rawPriceText: string;
  isPriceMissingInEditor: boolean;
  hasCardContent: boolean;
  posture: DealCardPosture;
  postureBadgeLabel: string;
  headline: string;
  points: [string, string, string];
  recipientCtas: readonly string[];
}

export function projectDealCardSurface(
  card4: Partial<Card4Data> | null | undefined,
  opts?: { isEditorPreview?: boolean },
): DealCardSurfaceViewModel {
  const safe = card4 ?? {};
  const publicDisplay = projectPublicDealCardDisplay(safe);
  const posture: DealCardPosture =
    safe.posture === 'owner_occupied' || safe.posture === 'value_add'
      ? safe.posture
      : 'income';
  const regionText = publicDisplay.region || '—';
  const useText = publicDisplay.use || '—';
  const areaProj = formatDealCardAreaProjection(publicDisplay.area, {
    posture,
    areaMode: safe.disclosurePolicy?.areaMode,
  });
  const hasCardContent = Boolean(
    safe.region?.trim() ||
      safe.use?.trim() ||
      safe.priceBand?.trim() ||
      safe.points?.some((p) => p?.trim()),
  );
  const rawPriceText =
    publicDisplay.priceBand || normalizePriceBandInput(safe.priceBand) || '';
  const isEditorPreview = Boolean(opts?.isEditorPreview);
  const isPriceMissingInEditor = !rawPriceText && hasCardContent && isEditorPreview;
  const priceValue =
    rawPriceText ||
    (hasCardContent ? (isEditorPreview ? '가격 입력 필요' : '가격 협의') : '—');
  const headline =
    publicDisplay.headline ||
    repairDealCardLine(safe.headline, DEAL_CARD_HEADLINE_MAX) ||
    (hasCardContent ? deriveDealCardHeadline(safe) : '한 줄 제목을 입력해 주세요');

  return {
    publicDisplay,
    regionText,
    useText,
    areaLabel: areaProj.areaLabel,
    areaValue: areaProj.areaValue || '—',
    areaParts: areaProj.areaParts,
    areaSqmSuffix: areaProj.areaSqmSuffix,
    hasPublicArea: areaProj.hasPublicArea,
    isHiddenInquiryArea: areaProj.isHiddenInquiryArea,
    priceLabel: DEALCARD_SURFACE_LABELS.price,
    priceValue,
    rawPriceText,
    isPriceMissingInEditor,
    hasCardContent,
    posture,
    postureBadgeLabel: DEALCARD_POSTURE_BADGE_LABELS[posture],
    headline,
    points: publicDisplay.points,
    recipientCtas: DEALCARD_RECIPIENT_CTAS,
  };
}
