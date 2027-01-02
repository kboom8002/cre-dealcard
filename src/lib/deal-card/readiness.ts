/**
 * DealCard Readiness, Field-Diff & Public Disclosure Projection SSOT
 *
 * Shared by list status badges, editor readiness indicators, PreSendConfirmationSheet,
 * KakaoBubblePreview, and public /dc/[id] projection so rules never drift apart.
 */

import {
  resolveCard4AreaLabel,
  type Card4Data,
  type DealCardDisclosurePolicy,
  type DealCardPosture,
} from './card4-schema';
import {
  findExactAskingPriceLeakages,
  suggestFallbackRegion,
  validateBlindPoints,
  type BlindValidationResult,
} from './blind-guard';
import { parseLegacyBand, validateBlindPriceBand } from './price-band';
import { POSTURE_LABELS, TERMS } from '@/lib/ux/lexicon';

export interface DealCardPriceConflict {
  field: 'headline' | 'point' | 'pointBrief';
  pointIndex?: 0 | 1 | 2;
  unitId: string;
  fieldLabel: string;
  matchedText: string;
  publicPriceBand: string;
  reason: string;
}

const NON_ASKING_CLAUSE_RE =
  /(?:보증금|임대보증금|전세(?:금)?|월세|월\s*임대료|임대료|연\s*임대료|관리비|융자|대출(?:금)?|근저당|담보|채권최고액|감정(?:평가)?(?:가)?|탁상\s*감정(?:가)?|공시(?:지가|가)|과거\s*매입(?:가|금액)?|종전\s*매입(?:가)?|매입(?:가|금액)|취득(?:가|원가)|매각\s*사례|매매\s*사례|실거래(?:가)?|평당(?:가)?|평단가|계약금|중도금|잔금|리모델링\s*비용|공사비|건축비)/;
const ASKING_LABEL_RE =
  /(?:희망\s*매매가|희망\s*매각가|매매\s*희망가|매각\s*희망가|매도\s*희망가|총\s*매매가|매매가|매각가|매가|희망가|호가|매물가)/;
const COMP_CONTEXT_RE = /(?:인근|주변|시세|대비|비교|사례|거래)/;
const NON_ASKING_AFTER_RE =
  /^\s*(?:\/평|원?\/평|이상\s*(?:임대|보증|대출|감정)|이하\s*(?:임대|보증|대출)|투입|증액|절감|수익|매출|임대|보증|대출|융자|감정)/;
const ASKING_AFTER_RE = /^\s*(?:매물|급매|매각|매매|호가|협의|선|수준|빌딩|사옥|건물)/;

function koreanParticleRago(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '라고';
  const lastChar = trimmed.charCodeAt(trimmed.length - 1);
  if (lastChar >= 0xac00 && lastChar <= 0xd7a3) {
    return (lastChar - 0xac00) % 28 !== 0 ? '이라고' : '라고';
  }
  return '라고';
}

function findBandedAskingPriceMentions(text: string): Array<{ text: string; start: number; end: number }> {
  if (!text || typeof text !== 'string') return [];

  // Exact asking-price leakages stay in their own blind-guard category
  const exactHits = findExactAskingPriceLeakages(text);
  const exactSpans: Array<[number, number]> = [];
  for (const hit of exactHits) {
    let from = 0;
    while (from < text.length) {
      const idx = text.indexOf(hit, from);
      if (idx < 0) break;
      exactSpans.push([idx, idx + hit.length]);
      from = idx + hit.length;
    }
  }

  const rawMatches: Array<{ text: string; start: number; end: number }> = [];
  const patterns: RegExp[] = [
    /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:억)?\s*[~-]\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*억(?:원)?(?:\s*대)?/g,
    /(\d+(?:,\d{3})*(?:\.\d+)?)\s*억(?:원)?\s*대/g,
    /(\d+(?:,\d{3})*(?:\.\d+)?)\s*억(?:원)?\s*(?:이상|미만)/g,
  ];
  for (const re of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      rawMatches.push({ text: m[0].trim(), start: m.index, end: m.index + m[0].length });
    }
  }

  const deduped: Array<{ text: string; start: number; end: number }> = [];
  for (const cand of rawMatches) {
    if (exactSpans.some(([es, ee]) => cand.start < ee && cand.end > es)) continue;
    if (deduped.some((d) => cand.start < d.end && cand.end > d.start)) continue;
    deduped.push(cand);
  }

  const out: Array<{ text: string; start: number; end: number }> = [];
  for (const cand of deduped) {
    const beforeAll = text.slice(0, cand.start);
    const lastSepIdx = Math.max(
      beforeAll.lastIndexOf(','),
      beforeAll.lastIndexOf('·'),
      beforeAll.lastIndexOf('/'),
      beforeAll.lastIndexOf('\n'),
      beforeAll.lastIndexOf(';'),
      beforeAll.lastIndexOf('('),
    );
    const clauseBefore = beforeAll.slice(lastSepIdx + 1);
    const after = text.slice(cand.end, cand.end + 24);

    if (NON_ASKING_AFTER_RE.test(after)) continue;

    let hasAskingLabelAfterNonAsking = false;
    const nonAskingMatch = clauseBefore.match(NON_ASKING_CLAUSE_RE);
    const askingMatch = clauseBefore.match(ASKING_LABEL_RE);
    if (askingMatch && nonAskingMatch) {
      hasAskingLabelAfterNonAsking =
        (askingMatch.index ?? -1) > (nonAskingMatch.index ?? -1);
    }
    if (nonAskingMatch && !hasAskingLabelAfterNonAsking) continue;

    const hasAskingContext = Boolean(askingMatch) || ASKING_AFTER_RE.test(after);
    if (COMP_CONTEXT_RE.test(clauseBefore) && !askingMatch) continue;
    if (!hasAskingContext && clauseBefore.trim().length > 0 && !/^(?:약\s*)?$/.test(clauseBefore.trim())) {
      // If there's preceding text without an explicit asking label, still check standalone asking phrases like "매물 50억대"
      if (!/(?:매물|급매|매각|매매|호가|가격)/.test(clauseBefore)) continue;
    }

    out.push(cand);
  }

  return out;
}

export function detectDealCardPriceConflicts(
  card4: Partial<Card4Data> | null | undefined,
): DealCardPriceConflict[] {
  if (!card4) return [];
  const priceBand = (card4.priceBand || '').trim();
  if (!priceBand || /협의|미정|문의/.test(priceBand)) return [];

  const parsedPub = parseLegacyBand(priceBand);
  const pubMin = parsedPub.minKrw;
  const pubMax = parsedPub.maxKrw > 0 ? parsedPub.maxKrw : Number.POSITIVE_INFINITY;
  if (pubMin === 0 && !Number.isFinite(pubMax)) return [];

  const slots: Array<{
    field: 'headline' | 'point' | 'pointBrief';
    pointIndex?: 0 | 1 | 2;
    unitId: string;
    fieldLabel: string;
    text: string;
  }> = [];

  const pts = Array.isArray(card4.points) ? card4.points : [];
  for (let i = 0; i < 3; i++) {
    const t = typeof pts[i] === 'string' ? pts[i].trim() : '';
    if (t) {
      slots.push({
        field: 'point',
        pointIndex: i as 0 | 1 | 2,
        unitId: `dc-unit-point-${i}`,
        fieldLabel: `장점 ${i + 1}`,
        text: t,
      });
    }
  }
  const headline = typeof card4.headline === 'string' ? card4.headline.trim() : '';
  if (headline) {
    slots.push({
      field: 'headline',
      unitId: 'dc-unit-headline',
      fieldLabel: '한 줄 제목',
      text: headline,
    });
  }
  const briefs = Array.isArray(card4.pointBriefs) ? card4.pointBriefs : [];
  for (let i = 0; i < 3; i++) {
    const t = typeof briefs[i] === 'string' ? briefs[i].trim() : '';
    if (t) {
      slots.push({
        field: 'pointBrief',
        pointIndex: i as 0 | 1 | 2,
        unitId: `dc-unit-point-${i}`,
        fieldLabel: `장점 ${i + 1} 부가설명`,
        text: t,
      });
    }
  }

  const conflicts: DealCardPriceConflict[] = [];
  for (const slot of slots) {
    const mentions = findBandedAskingPriceMentions(slot.text);
    for (const m of mentions) {
      const parsedMention = parseLegacyBand(m.text);
      const mMin = parsedMention.minKrw;
      const mMax = parsedMention.maxKrw > 0 ? parsedMention.maxKrw : Number.POSITIVE_INFINITY;
      if (mMin === 0 && !Number.isFinite(mMax)) continue;
      if (mMax <= pubMin || pubMax <= mMin) {
        const subjectLabel =
          slot.field === 'point'
            ? `장점 ${(slot.pointIndex ?? 0) + 1}`
            : slot.field === 'headline'
              ? '한 줄 제목'
              : `장점 ${(slot.pointIndex ?? 0) + 1} 부가설명`;
        conflicts.push({
          field: slot.field,
          ...(slot.pointIndex !== undefined ? { pointIndex: slot.pointIndex } : {}),
          unitId: slot.unitId,
          fieldLabel: slot.fieldLabel,
          matchedText: m.text,
          publicPriceBand: priceBand,
          reason: `공개 가격은 ${priceBand}입니다. ${subjectLabel}에는 ${m.text}${koreanParticleRago(m.text)} 적혀 있습니다`,
        });
        break;
      }
    }
  }

  return conflicts;
}

export interface DealCardReadinessResult {
  isReady: boolean;
  canPublish: boolean;
  hasArea: boolean;
  areaOptional: boolean;
  missingRequired: string[];
  blindResult: BlindValidationResult;
  priceBandValid: boolean;
  priceBandReason?: string;
  priceConflicts: DealCardPriceConflict[];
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
  const area = resolvePublicDealCardArea(safe);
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
  const priceConflicts = opts?.awaitingMemoGeneration
    ? []
    : detectDealCardPriceConflicts(safe);

  const hasAnyPoint = points.some((p) => Boolean((p || '').trim()));
  const awaiting = Boolean(opts?.awaitingMemoGeneration);

  const canPublish =
    !awaiting &&
    blindResult.isValid &&
    priceBandValid &&
    priceConflicts.length === 0 &&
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
    priceConflicts,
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

  const areaModeLabel = (m?: string) =>
    m === 'hidden' ? '별도 문의' : m === 'band' ? '광역 구간' : '입력대로';
  const regionLevelLabel = (r?: string) => (r === 'gu' ? '구 단위' : '동 단위');
  pushIfChanged(
    '공개 면적 방식',
    areaModeLabel(publishedCard4.disclosurePolicy?.areaMode),
    areaModeLabel(draftCard4.disclosurePolicy?.areaMode),
  );
  pushIfChanged(
    '공개 지역 범위',
    regionLevelLabel(publishedCard4.disclosurePolicy?.regionLevel),
    regionLevelLabel(draftCard4.disclosurePolicy?.regionLevel),
  );

  pushIfChanged('가격대', publishedCard4.priceBand, draftCard4.priceBand);
  pushIfChanged('한 줄 제목', publishedCard4.headline, draftCard4.headline);

  const livePts = Array.isArray(publishedCard4.points) ? publishedCard4.points : [];
  const draftPts = Array.isArray(draftCard4.points) ? draftCard4.points : [];
  for (let i = 0; i < 3; i++) {
    pushIfChanged(`장점 ${i + 1}`, livePts[i] || '', draftPts[i] || '');
  }
  pushIfChanged('거래 참고 조건', publishedCard4.dealNote || '', draftCard4.dealNote || '');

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
 * True-Blind 공개 딜카드 면적 대역 포맷터 (SSOT: 미리보기 · 발송 확인 모달 · /dc/[id] · OG 공통)
 * 정밀 1평·㎡ 단위 노출로 인한 건축물대장/주소 역추적을 원천 차단한다.
 */
export function formatPublicBlindAreaBand(
  pyung: number | null | undefined,
  prefix: '연면적' | '토지' = '연면적',
): string | null {
  if (pyung === null || pyung === undefined || !Number.isFinite(pyung) || pyung <= 0) return null;
  const p = Math.round(pyung);
  let band: number;
  if (p < 20) band = Math.max(10, Math.floor(p / 5) * 5);
  else if (p < 500) band = Math.floor(p / 10) * 10;
  else if (p < 1000) band = Math.floor(p / 50) * 50;
  else band = Math.floor(p / 100) * 100;
  return `${prefix} 약 ${band.toLocaleString('ko-KR')}평대`;
}

export function bandExistingAreaLabel(
  rawLabel: string,
  posture: string = 'income',
): string {
  const trimmed = rawLabel.trim();
  if (!trimmed) return '';
  if (
    /(?:평대|이상\s*[\d,]+(?:\.\d+)?평\s*미만|\d+(?:\.\d+)?~\d+(?:\.\d+)?평|50평\s*미만|별도\s*문의|면적\s*확인\s*중)/.test(
      trimmed,
    )
  ) {
    return trimmed;
  }
  const m = trimmed.match(/(토지면적|토지|대지면적|대지|연면적|연)?\s*(?:약\s*)?([\d,]+(?:\.\d+)?)\s*평/);
  if (m) {
    const val = Number(m[2].replace(/,/g, ''));
    const prefix: '연면적' | '토지' =
      m[1] && /(?:토지|대지)/.test(m[1])
        ? '토지'
        : posture === 'value_add' && !m[1]
          ? '토지'
          : '연면적';
    return formatPublicBlindAreaBand(val, prefix) || trimmed;
  }
  return trimmed;
}

/**
 * Single public projection helper shared across KakaoBubblePreview, PreSend summary text,
 * Kakao OG image, and public /dc/[id] view.
 */
export function resolvePublicDealCardArea(card4: Partial<Card4Data>): string {
  const areaMode = card4.disclosurePolicy?.areaMode;
  if (areaMode === 'hidden') return '별도 문의';
  if (areaMode === 'exact') {
    return card4.area !== undefined ? card4.area.trim() : resolveCard4AreaLabel(card4);
  }

  if (areaMode === 'band') {
    // Treat card4.area === undefined identically to "" and classify from raw unrounded gfaPyung/landAreaPyung FIRST
    const explicitArea = (card4.area ?? '').trim();
    if (!explicitArea) {
      const posture = card4.posture || 'income';
      if (
        posture === 'value_add' &&
        typeof card4.landAreaPyung === 'number' &&
        Number.isFinite(card4.landAreaPyung) &&
        card4.landAreaPyung > 0
      ) {
        return formatExplicitAreaRange('토지', card4.landAreaPyung);
      }
      if (typeof card4.gfaPyung === 'number' && Number.isFinite(card4.gfaPyung) && card4.gfaPyung > 0) {
        return formatExplicitAreaRange('연면적', card4.gfaPyung);
      }
      if (typeof card4.landAreaPyung === 'number' && Number.isFinite(card4.landAreaPyung) && card4.landAreaPyung > 0) {
        return formatExplicitAreaRange('토지', card4.landAreaPyung);
      }
      return '';
    }
    if (/(?:이상\s*[\d,]+(?:\.\d+)?평\s*미만|\d+(?:\.\d+)?~\d+(?:\.\d+)?평|50평\s*미만|별도\s*문의|평대|면적\s*확인\s*중)/.test(explicitArea)) {
      return explicitArea;
    }
    const m = explicitArea.match(/(토지면적|토지|대지면적|대지|연면적|연)?\s*(?:약\s*)?([\d,]+(?:\.\d+)?)\s*평/);
    if (m) {
      const parsedVal = Number(m[2].replace(/,/g, ''));
      const prefix: '연면적' | '토지' =
        m[1] && /(?:토지|대지)/.test(m[1])
          ? '토지'
          : m[1] && /(?:연면적|연)/.test(m[1])
            ? '연면적'
            : card4.posture === 'value_add'
              ? '토지'
              : '연면적';
      const hasDecimal = m[2].includes('.');
      let classifyVal = parsedVal;
      if (
        !hasDecimal &&
        prefix === '연면적' &&
        typeof card4.gfaPyung === 'number' &&
        Number.isFinite(card4.gfaPyung) &&
        card4.gfaPyung > 0 &&
        Math.round(card4.gfaPyung) === parsedVal
      ) {
        classifyVal = card4.gfaPyung;
      } else if (
        !hasDecimal &&
        prefix === '토지' &&
        typeof card4.landAreaPyung === 'number' &&
        Number.isFinite(card4.landAreaPyung) &&
        card4.landAreaPyung > 0 &&
        Math.round(card4.landAreaPyung) === parsedVal
      ) {
        classifyVal = card4.landAreaPyung;
      }
      return formatExplicitAreaRange(prefix, classifyVal);
    }
    return explicitArea;
  }

  const rawArea =
    card4.area !== undefined ? card4.area.trim() : resolveCard4AreaLabel(card4);
  if (!rawArea) return '';
  return bandExistingAreaLabel(rawArea, card4.posture || 'income');
}

export function resolvePublicDealCardRegion(card4: Partial<Card4Data>): string {
  const region = (card4.region || '').trim();
  if (!region) return '';
  if (card4.disclosurePolicy?.regionLevel === 'gu') {
    return suggestFallbackRegion(region);
  }
  return region;
}

export interface SemanticAreaRangeDisplay {
  /** Original projected area label with 100% preserved semantics and units */
  raw: string;
  /** First semantic clause (e.g. "연면적 300평 이상") */
  primaryLine: string;
  /** Optional second semantic clause at range boundary (e.g. "400평 미만") */
  secondaryLine: string | null;
  /** True when multi-bound or long area clause should take a full row in narrow 2-col strips */
  isCompoundRange: boolean;
}

/**
 * Splits a projected public area label strictly at its semantic range boundary
 * (e.g. "연면적 300평 이상 400평 미만" -> ["연면적 300평 이상", "400평 미만"]) without rounding,
 * abbreviating, or altering privacy/disclosure policy values.
 */
export function splitSemanticAreaRangeLabel(
  areaLabel: string | null | undefined,
): SemanticAreaRangeDisplay {
  const raw = (areaLabel ?? '').trim();
  if (!raw) {
    return {
      raw: '',
      primaryLine: '',
      secondaryLine: null,
      isCompoundRange: false,
    };
  }
  const rangeMatch = raw.match(/^(.+?\s*(?:이상|초과))\s+(.+?\s*(?:미만|이하))$/);
  if (rangeMatch) {
    return {
      raw,
      primaryLine: rangeMatch[1].trim(),
      secondaryLine: rangeMatch[2].trim(),
      isCompoundRange: true,
    };
  }
  return {
    raw,
    primaryLine: raw,
    secondaryLine: null,
    isCompoundRange: raw.length >= 13,
  };
}

export interface PublicDealCardDisplayProjection {
  region: string;
  use: string;
  area: string;
  priceBand: string;
  headline: string;
  points: [string, string, string];
  disclosurePolicy?: DealCardDisclosurePolicy;
}

export function bandExactAreaTokensInPublicPoint(
  rawText: string,
  fallbackKind: '연면적' | '토지' = '연면적',
): string {
  const s = String(rawText ?? '');
  if (!s.trim()) return s;
  let out = s.replace(
    /(대지면적|대지|토지면적|토지|연면적|건평)?(\s*)(?:약\s*)?(\d{1,4}(?:,\d{3})*(?:\.\d+)?)\s*평(?!\s*(?:대|이상|초과|미만|이하|~|-|당))/g,
    (match, label: string | undefined, space: string, numStr: string, offset: number, whole: string) => {
      const prefixSlice = whole.slice(Math.max(0, offset - 3), offset);
      if (/평당\s*$/.test(prefixSlice) || /당\s*$/.test(prefixSlice)) return match;
      const val = Number(numStr.replace(/,/g, ''));
      if (!Number.isFinite(val) || val < 10) return match;
      const isLand = Boolean(label && /대지|토지/.test(label));
      const bandedFull = formatPublicBlindAreaBand(val, isLand ? '토지' : fallbackKind);
      if (!bandedFull) return match;
      const bandOnly = bandedFull.replace(/^(?:토지|연면적)\s+/, '');
      return label ? `${label}${space || ' '}${bandOnly}` : bandOnly;
    },
  );
  out = out.replace(
    /(대지면적|대지|토지면적|토지|연면적|건평)?(\s*)(?:약\s*)?(\d{2,5}(?:,\d{3})*(?:\.\d+)?)\s*(?:㎡|m2)(?!\s*당)/gi,
    (match, label: string | undefined, space: string, numStr: string) => {
      const sqm = Number(numStr.replace(/,/g, ''));
      if (!Number.isFinite(sqm) || sqm < 33) return match;
      const pyung = sqm / 3.305785;
      const isLand = Boolean(label && /대지|토지/.test(label));
      const bandedFull = formatPublicBlindAreaBand(pyung, isLand ? '토지' : fallbackKind);
      if (!bandedFull) return match;
      const bandOnly = bandedFull.replace(/^(?:토지|연면적)\s+/, '');
      return label ? `${label}${space || ' '}${bandOnly}` : bandOnly;
    },
  );
  return out;
}

/**
 * Ensures public DealCard headline does not stamp "근생" when `use` is explicitly
 * 업무시설/오피스, 숙박, or 토지/신축부지 (Wave E0 Defect #2).
 */
export function reconcileDealCardHeadlineWithUse(headline: string, use: string): string {
  const cleanHl = (headline || '').trim();
  const cleanUse = (use || '').trim();
  if (!cleanHl || !cleanUse) return cleanHl;

  const isGeunsaengUse = /근생|근린생활/.test(cleanUse);
  if (isGeunsaengUse) return cleanHl;

  if (/업무시설|오피스/.test(cleanUse)) {
    return cleanHl
      .replace(/근린생활시설|근생빌딩|근생/g, '업무시설')
      .replace(/업무시설\s*업무시설/g, '업무시설')
      .trim();
  }
  if (/숙박|호텔/.test(cleanUse)) {
    return cleanHl.replace(/근린생활시설|근생빌딩|근생/g, '숙박시설').trim();
  }
  if (/토지|신축\s*부지|개발\s*부지/.test(cleanUse)) {
    const hasDevNounAlready = /(?:신축\s*부지|개발\s*부지)/.test(cleanHl);
    return cleanHl
      .replace(/근린생활시설|근생빌딩|근생/g, hasDevNounAlready ? '' : '개발부지')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
  return cleanHl;
}

export function projectPublicDealCardDisplay(
  card4: Partial<Card4Data> | null | undefined,
): PublicDealCardDisplayProjection {
  const safe = card4 ?? {};
  const region = resolvePublicDealCardRegion(safe) || (safe.region || '').trim();
  const area = resolvePublicDealCardArea(safe);
  const use = (safe.use || '').trim();
  const priceBand = (safe.priceBand || '').trim();
  const safeHeadline = (safe.headline || '').trim();
  const unscrubbedHeadline = /\[내부\s*확인\]|privateReviewMemo/i.test(safeHeadline) ? '' : safeHeadline;
  const rawHeadline = reconcileDealCardHeadlineWithUse(unscrubbedHeadline, use);
  const rawPts = Array.isArray(safe.points) ? safe.points : [];
  const shouldBandPoints = safe.disclosurePolicy?.areaMode !== 'exact';
  const fallbackAreaKind: '연면적' | '토지' = safe.posture === 'value_add' ? '토지' : '연면적';
  const headline = shouldBandPoints
    ? bandExactAreaTokensInPublicPoint(rawHeadline, fallbackAreaKind)
    : rawHeadline;
  const scrubPoint = (val: unknown) => {
    const s = String(val ?? '').trim();
    if (/\[내부\s*확인\]|privateReviewMemo/i.test(s)) return '';
    return shouldBandPoints ? bandExactAreaTokensInPublicPoint(s, fallbackAreaKind) : s;
  };
  const points: [string, string, string] = [
    scrubPoint(rawPts[0]),
    scrubPoint(rawPts[1]),
    scrubPoint(rawPts[2]),
  ];
  return {
    region,
    use,
    area,
    priceBand,
    headline,
    points,
    ...(safe.disclosurePolicy ? { disclosurePolicy: safe.disclosurePolicy } : {}),
  };
}
