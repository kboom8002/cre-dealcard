/**
 * @file src/lib/deal-card/area-band-reconcile.ts
 * @description DealCard public area interval/exact parser & linked-IM verification SSOT (G01).
 *
 * Guarantees:
 * 1. Intervals use exact [lowerPyung, upperPyung) half-open semantics (lower inclusive, upper exclusive).
 * 2. ㎡ -> 평 conversion uses m2ToPyeong(sqm) WITHOUT pre-rounding so 299.999 < 300 and 399.999 < 400 hold strictly.
 * 3. Only compares specs from the same owner, same verified buildingId, and same area kind (연면적 vs 대지/토지).
 * 4. "별도 문의" / "면적 협의" / "비공개" (areaMode === 'hidden') are never flagged as numeric conflicts.
 * 5. Ambiguous/unverifiable strings ("약 300평", "300평대", unparseable) or missing/mismatched IM sources
 *    yield `verification_pending` so public release is held rather than silently guessed.
 */

import { m2ToPyeong } from '@/domain/building/im-core/facts/area';
import { computeCard4Hash, type Card4Data } from './card4-schema';
import {
  formatExplicitAreaRange,
  projectPublicDealCardDisplay,
  resolvePublicDealCardArea,
} from './readiness';

export type AreaKind = 'gfa' | 'land' | 'unknown';

export type ParsedAreaSpec =
  | { kind: 'empty'; areaKind: AreaKind; raw: string }
  | { kind: 'hidden'; areaKind: AreaKind; raw: string }
  | {
      kind: 'band';
      areaKind: AreaKind;
      raw: string;
      lowerPyung: number;
      upperPyung: number;
      lowerInclusive: boolean;
      upperExclusive: boolean;
    }
  | {
      kind: 'exact';
      areaKind: AreaKind;
      raw: string;
      pyung: number;
      sourceUnit: 'pyung' | 'sqm';
      rawValue: number;
      hasDecimal: boolean;
    }
  | {
      kind: 'ambiguous';
      areaKind: AreaKind;
      raw: string;
      reason: string;
    };

export interface LinkedImAreaSpecInput {
  buildingId: string;
  ownerId?: string | null;
  hasVerifiedBuildingId?: boolean;
  lookupFailed?: boolean;
  title?: string;
  gfaSqm?: number | string | null;
  landAreaSqm?: number | string | null;
}

export interface ReconcileAreaContext {
  cardBuildingId?: string | null;
  cardOwnerId?: string | null;
  imOwnerId?: string | null;
  imBuildingIdVerified?: boolean;
  imLookupFailed?: boolean;
  imTargetStatus?: 'linked' | 'ambiguous' | 'none';
  requireLinkedImVerification?: boolean;
}

export interface AreaReconciliationResult {
  status:
    | 'matched'
    | 'mismatch'
    | 'verification_pending'
    | 'skipped_hidden'
    | 'skipped_empty'
    | 'no_linked_im';
  hasMismatch: boolean;
  verificationPending: boolean;
  blocked: boolean;
  reason: string | null;
  brokerComparisonLabel: string | null;
  parsedCardSpec: ParsedAreaSpec;
  expectedAreaKind: 'gfa' | 'land';
  imExactPyung: number | null;
  imRawSqm: number | null;
  suggestedPublicArea: string | null;
  suggestedGfaPyung?: number;
  suggestedLandAreaPyung?: number;
  suggestBandPolicy?: boolean;
  swappedLandIntoGfa?: boolean;
}

function parseSqmNumber(val: number | string | null | undefined): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number(String(val).replace(/,/g, '').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

function toExactPyungFromToken(numStr: string, unitRaw: string): number | null {
  const n = parseFloat(numStr.replace(/,/g, ''));
  if (!Number.isFinite(n) || n < 0) return null;
  const normalizedUnit = unitRaw.toLowerCase();
  if (normalizedUnit === '㎡' || normalizedUnit === 'm2') {
    return m2ToPyeong(n);
  }
  return n;
}

function detectAreaKind(raw: string): AreaKind {
  if (/(?:토지|대지)/.test(raw)) return 'land';
  if (/(?:연면적|건평)/.test(raw)) return 'gfa';
  return 'unknown';
}

function formatBrokerPyungReadout(pyung: number): string {
  const rounded = Math.round(pyung * 10) / 10;
  return Number.isInteger(rounded)
    ? rounded.toLocaleString('ko-KR')
    : rounded.toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function parseDealCardAreaSpec(
  label?: string | null,
  areaMode?: 'exact' | 'band' | 'hidden',
): ParsedAreaSpec {
  const raw = String(label ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const areaKind = detectAreaKind(raw);

  if (areaMode === 'hidden' || /(?:별도\s*문의|면적\s*협의|비공개)/.test(raw)) {
    return { kind: 'hidden', areaKind, raw };
  }

  if (!raw) {
    return { kind: 'empty', areaKind, raw: '' };
  }

  // Unverifiable / approximate strings must never silently pass as verified intervals or exact numbers.
  if (/(?:면적\s*확인\s*중|확인\s*예정|추후\s*확인|미정)/.test(raw)) {
    return {
      kind: 'ambiguous',
      areaKind,
      raw,
      reason: '면적이 아직 확정되지 않아 원자료 확인이 필요합니다.',
    };
  }
  if (/(?:평\s*대(?:\s|$)|천\s*평\s*대|여\s*평)/.test(raw)) {
    return {
      kind: 'ambiguous',
      areaKind,
      raw,
      reason: '상·하한이 없는 대략 면적 표기(~평대)는 구간 확인이 필요합니다.',
    };
  }
  if (
    /(?:^|[\s:：])(?:약|대략|추정|가량)\s*[\d,.]+/.test(raw) ||
    /[\d,.]+\s*(?:평|㎡|m2)\s*(?:내외|전후|정도|가량)/i.test(raw)
  ) {
    return {
      kind: 'ambiguous',
      areaKind,
      raw,
      reason: '근사치 표기(약/내외)는 정확한 구간 또는 원자료 확인이 필요합니다.',
    };
  }

  // 1) Explicit two-sided interval: e.g. "연면적 300평 이상 400평 미만", "연면적 300 이상 400평 미만"
  const twoBoundMatch = raw.match(
    /(?:^|[^0-9.])([\d,]+(?:\.\d+)?)\s*(평|㎡|m2)?\s*(이상|초과)\s*(?:~|-|·)?\s*([\d,]+(?:\.\d+)?)\s*(평|㎡|m2)\s*(미만|이하)/i,
  );
  if (twoBoundMatch) {
    const secondUnit = twoBoundMatch[5];
    const firstUnit = twoBoundMatch[2] || secondUnit;
    const lowerPyung = toExactPyungFromToken(twoBoundMatch[1], firstUnit);
    const upperPyung = toExactPyungFromToken(twoBoundMatch[4], secondUnit);
    if (
      lowerPyung !== null &&
      upperPyung !== null &&
      lowerPyung >= 0 &&
      upperPyung > lowerPyung
    ) {
      return {
        kind: 'band',
        areaKind,
        raw,
        lowerPyung,
        upperPyung,
        lowerInclusive: twoBoundMatch[3] === '이상',
        upperExclusive: twoBoundMatch[6] === '미만',
      };
    }
    return {
      kind: 'ambiguous',
      areaKind,
      raw,
      reason: '면적 구간의 상·하한이 올바르지 않습니다.',
    };
  }

  // 2) Tilde interval: e.g. "연면적 300~400평", "300평~400평"
  const tildeMatch = raw.match(
    /(?:^|[^0-9.])([\d,]+(?:\.\d+)?)\s*(평|㎡|m2)?\s*[~-]\s*([\d,]+(?:\.\d+)?)\s*(평|㎡|m2)/i,
  );
  if (tildeMatch) {
    const secondUnit = tildeMatch[4];
    const firstUnit = tildeMatch[2] || secondUnit;
    const lowerPyung = toExactPyungFromToken(tildeMatch[1], firstUnit);
    const upperPyung = toExactPyungFromToken(tildeMatch[3], secondUnit);
    if (
      lowerPyung !== null &&
      upperPyung !== null &&
      lowerPyung >= 0 &&
      upperPyung > lowerPyung
    ) {
      return {
        kind: 'band',
        areaKind,
        raw,
        lowerPyung,
        upperPyung,
        lowerInclusive: true,
        upperExclusive: true,
      };
    }
    return {
      kind: 'ambiguous',
      areaKind,
      raw,
      reason: '면적 구간의 상·하한이 올바르지 않습니다.',
    };
  }

  // 3) Single upper bound: e.g. "50평 미만", "연면적 50평 미만"
  const upperOnlyMatch = raw.match(
    /(?:^|[^0-9.])([\d,]+(?:\.\d+)?)\s*(평|㎡|m2)\s*(미만|이하)/i,
  );
  if (upperOnlyMatch) {
    const upperPyung = toExactPyungFromToken(upperOnlyMatch[1], upperOnlyMatch[2]);
    if (upperPyung !== null && upperPyung > 0) {
      return {
        kind: 'band',
        areaKind,
        raw,
        lowerPyung: 0,
        upperPyung,
        lowerInclusive: true,
        upperExclusive: upperOnlyMatch[3] === '미만',
      };
    }
  }

  // 4) Single lower bound: e.g. "1,000평 이상", "연면적 500평 이상"
  const lowerOnlyMatch = raw.match(
    /(?:^|[^0-9.])([\d,]+(?:\.\d+)?)\s*(평|㎡|m2)\s*(이상|초과)/i,
  );
  if (lowerOnlyMatch) {
    const lowerPyung = toExactPyungFromToken(lowerOnlyMatch[1], lowerOnlyMatch[2]);
    if (lowerPyung !== null && lowerPyung >= 0) {
      return {
        kind: 'band',
        areaKind,
        raw,
        lowerPyung,
        upperPyung: Number.POSITIVE_INFINITY,
        lowerInclusive: lowerOnlyMatch[3] === '이상',
        upperExclusive: true,
      };
    }
  }

  // 5) Exact unit value: prefer ㎡ if present as primary statutory unit, else 평
  const sqmMatch = raw.match(/([\d,]+(?:\.\d+)?)\s*(㎡|m2)/i);
  const pyMatch = raw.match(/([\d,]+(?:\.\d+)?)\s*평/);
  if (sqmMatch) {
    const sqmVal = parseFloat(sqmMatch[1].replace(/,/g, ''));
    if (Number.isFinite(sqmVal) && sqmVal > 0) {
      return {
        kind: 'exact',
        areaKind,
        raw,
        pyung: m2ToPyeong(sqmVal),
        sourceUnit: 'sqm',
        rawValue: sqmVal,
        hasDecimal: sqmMatch[1].includes('.'),
      };
    }
  }
  if (pyMatch) {
    const pyVal = parseFloat(pyMatch[1].replace(/,/g, ''));
    if (Number.isFinite(pyVal) && pyVal > 0) {
      return {
        kind: 'exact',
        areaKind,
        raw,
        pyung: pyVal,
        sourceUnit: 'pyung',
        rawValue: pyVal,
        hasDecimal: pyMatch[1].includes('.'),
      };
    }
  }

  return {
    kind: 'ambiguous',
    areaKind,
    raw,
    reason: '면적 표기를 해석할 수 없어 원자료 확인이 필요합니다.',
  };
}

export function isPyungInBand(
  exactPyung: number,
  band: Extract<ParsedAreaSpec, { kind: 'band' }>,
): boolean {
  if (!Number.isFinite(exactPyung) || exactPyung <= 0) return false;
  const lowerOk = band.lowerInclusive
    ? exactPyung >= band.lowerPyung
    : exactPyung > band.lowerPyung;
  const upperOk = !Number.isFinite(band.upperPyung)
    ? true
    : band.upperExclusive
      ? exactPyung < band.upperPyung
      : exactPyung <= band.upperPyung;
  return lowerOk && upperOk;
}

export function reconcileAreaAgainstLinkedIm(
  card4: Partial<Card4Data> | null | undefined,
  linkedIm?: LinkedImAreaSpecInput | null,
  ctx?: ReconcileAreaContext,
): AreaReconciliationResult {
  const safeCard = card4 ?? {};
  const areaMode = safeCard.disclosurePolicy?.areaMode;
  const rawArea = (safeCard.area ?? '').trim();

  // Hidden area disclosure ("별도 문의" / areaMode === 'hidden') never conflicts with numeric IM specs.
  let parsed = parseDealCardAreaSpec(rawArea, areaMode);
  if (parsed.kind === 'empty' && areaMode === 'band') {
    const projectedArea = resolvePublicDealCardArea(safeCard);
    if (projectedArea) {
      parsed = parseDealCardAreaSpec(projectedArea, areaMode);
    }
  }

  const defaultKind: 'gfa' | 'land' = safeCard.posture === 'value_add' ? 'land' : 'gfa';
  const expectedAreaKind: 'gfa' | 'land' =
    parsed.areaKind !== 'unknown' ? parsed.areaKind : defaultKind;

  if (parsed.kind === 'hidden') {
    return {
      status: 'skipped_hidden',
      hasMismatch: false,
      verificationPending: false,
      blocked: false,
      reason: null,
      brokerComparisonLabel: null,
      parsedCardSpec: parsed,
      expectedAreaKind,
      imExactPyung: null,
      imRawSqm: null,
      suggestedPublicArea: null,
    };
  }

  if (parsed.kind === 'ambiguous') {
    return {
      status: 'verification_pending',
      hasMismatch: false,
      verificationPending: true,
      blocked: true,
      reason: parsed.reason,
      brokerComparisonLabel: `카드 표기(${parsed.raw})의 명확한 면적 확인 필요`,
      parsedCardSpec: parsed,
      expectedAreaKind,
      imExactPyung: null,
      imRawSqm: null,
      suggestedPublicArea: null,
    };
  }

  if (parsed.kind === 'empty') {
    return {
      status: 'skipped_empty',
      hasMismatch: false,
      verificationPending: false,
      blocked: false,
      reason: null,
      brokerComparisonLabel: null,
      parsedCardSpec: parsed,
      expectedAreaKind,
      imExactPyung: null,
      imRawSqm: null,
      suggestedPublicArea: null,
    };
  }

  // From here, card asserts a concrete numeric exact/band area.
  if (ctx?.imLookupFailed || linkedIm?.lookupFailed) {
    return {
      status: 'verification_pending',
      hasMismatch: false,
      verificationPending: true,
      blocked: true,
      reason: '연결된 제안서(IM)의 면적 정보를 확인하지 못해 공개를 보류합니다.',
      brokerComparisonLabel: `카드(${parsed.raw}) · 연결 제안서(IM) 조회 확인 필요`,
      parsedCardSpec: parsed,
      expectedAreaKind,
      imExactPyung: null,
      imRawSqm: null,
      suggestedPublicArea: null,
    };
  }

  if (ctx?.imTargetStatus === 'ambiguous') {
    return {
      status: 'verification_pending',
      hasMismatch: false,
      verificationPending: true,
      blocked: true,
      reason: '같은 건물에 제안서(IM)가 여러 건 있어 기준 면적을 먼저 확정해야 합니다.',
      brokerComparisonLabel: `카드(${parsed.raw}) · 연결 제안서(IM) 버전 확인 필요`,
      parsedCardSpec: parsed,
      expectedAreaKind,
      imExactPyung: null,
      imRawSqm: null,
      suggestedPublicArea: null,
    };
  }

  if (!linkedIm) {
    if (ctx?.requireLinkedImVerification) {
      return {
        status: 'verification_pending',
        hasMismatch: false,
        verificationPending: true,
        blocked: true,
        reason: '연결된 제안서(IM)가 확인되지 않아 면적 일치를 검증할 수 없습니다.',
        brokerComparisonLabel: `카드(${parsed.raw}) · 연결 제안서(IM) 미확인`,
        parsedCardSpec: parsed,
        expectedAreaKind,
        imExactPyung: null,
        imRawSqm: null,
        suggestedPublicArea: null,
      };
    }
    return {
      status: 'no_linked_im',
      hasMismatch: false,
      verificationPending: false,
      blocked: false,
      reason: null,
      brokerComparisonLabel: null,
      parsedCardSpec: parsed,
      expectedAreaKind,
      imExactPyung: null,
      imRawSqm: null,
      suggestedPublicArea: null,
    };
  }

  // Same-owner & same-verified-building guard: never compare mismatched buildings or owners.
  if (linkedIm.hasVerifiedBuildingId === false || ctx?.imBuildingIdVerified === false) {
    return {
      status: 'verification_pending',
      hasMismatch: false,
      verificationPending: true,
      blocked: true,
      reason: '연결된 제안서(IM)의 건물 식별이 확정되지 않아 면적을 대조할 수 없습니다.',
      brokerComparisonLabel: `카드(${parsed.raw}) · 제안서(IM) 건물 확인 필요`,
      parsedCardSpec: parsed,
      expectedAreaKind,
      imExactPyung: null,
      imRawSqm: null,
      suggestedPublicArea: null,
    };
  }

  const cardBld = typeof ctx?.cardBuildingId === 'string' ? ctx.cardBuildingId.trim() : '';
  const imBld = typeof linkedIm.buildingId === 'string' ? linkedIm.buildingId.trim() : '';
  if (!imBld || (cardBld && cardBld !== imBld)) {
    return {
      status: 'verification_pending',
      hasMismatch: false,
      verificationPending: true,
      blocked: true,
      reason: '서로 다른 건물의 제안서(IM)가 연결되어 있어 면적 비교를 보류합니다.',
      brokerComparisonLabel: `카드 건물과 제안서(IM) 대상이 서로 다릅니다`,
      parsedCardSpec: parsed,
      expectedAreaKind,
      imExactPyung: null,
      imRawSqm: null,
      suggestedPublicArea: null,
    };
  }

  const cardOwner = typeof ctx?.cardOwnerId === 'string' ? ctx.cardOwnerId.trim() : '';
  const imOwner =
    typeof (ctx?.imOwnerId ?? linkedIm.ownerId) === 'string'
      ? String(ctx?.imOwnerId ?? linkedIm.ownerId).trim()
      : '';
  if (cardOwner && imOwner && cardOwner !== imOwner) {
    return {
      status: 'verification_pending',
      hasMismatch: false,
      verificationPending: true,
      blocked: true,
      reason: '소유 계정이 다른 제안서(IM)와 비교할 수 없습니다.',
      brokerComparisonLabel: '계정 확인 필요',
      parsedCardSpec: parsed,
      expectedAreaKind,
      imExactPyung: null,
      imRawSqm: null,
      suggestedPublicArea: null,
    };
  }

  // Never mix 연면적 and 대지/토지: strictly match expectedAreaKind to the matching IM field.
  const imGfaSqm = parseSqmNumber(linkedIm.gfaSqm);
  const imLandSqm = parseSqmNumber(linkedIm.landAreaSqm);
  const imGfaExactPyung = imGfaSqm !== null ? m2ToPyeong(imGfaSqm) : null;
  const imLandExactPyung = imLandSqm !== null ? m2ToPyeong(imLandSqm) : null;

  const targetSqm = expectedAreaKind === 'land' ? imLandSqm : imGfaSqm;
  const targetExactPyung = expectedAreaKind === 'land' ? imLandExactPyung : imGfaExactPyung;
  const kindLabel = expectedAreaKind === 'land' ? '대지' : '연면적';

  if (targetExactPyung === null || targetSqm === null) {
    return {
      status: 'verification_pending',
      hasMismatch: false,
      verificationPending: true,
      blocked: true,
      reason: `카드는 ${kindLabel}을 표기했지만 연결된 제안서(IM)에 ${kindLabel} 원자료를 찾을 수 없어 공개를 보류합니다.`,
      brokerComparisonLabel: `카드: ${parsed.raw} / 제안서(IM): ${kindLabel} 미입력`,
      parsedCardSpec: parsed,
      expectedAreaKind,
      imExactPyung: null,
      imRawSqm: null,
      suggestedPublicArea: null,
    };
  }

  const useBandSuggestion = areaMode === 'band' || parsed.kind === 'band';
  const bandPrefix = expectedAreaKind === 'land' ? '대지' : '연면적';
  const exactPrefix = expectedAreaKind === 'land' ? '토지' : '연면적';
  const roundedImPyung = Math.round(targetExactPyung);
  const suggestedPublicArea = useBandSuggestion
    ? formatExplicitAreaRange(bandPrefix, targetExactPyung)
    : `${exactPrefix} ${roundedImPyung.toLocaleString('ko-KR')}평`;

  const imReadout = `${kindLabel} ${formatBrokerPyungReadout(targetExactPyung)}평 (${targetSqm.toLocaleString('ko-KR')}㎡)`;
  const brokerComparisonLabel = `카드: ${parsed.raw} / 연결 제안서(IM): ${imReadout}`;

  let isMatch = false;
  if (parsed.kind === 'band') {
    isMatch = isPyungInBand(targetExactPyung, parsed);
  } else if (areaMode === 'band') {
    const projectedBandLabel = formatExplicitAreaRange(bandPrefix, parsed.pyung);
    const projectedSpec = parseDealCardAreaSpec(projectedBandLabel, 'band');
    if (projectedSpec.kind === 'band') {
      isMatch = isPyungInBand(targetExactPyung, projectedSpec);
    }
  } else {
    // Exact mode: allow sub-0.5py only when card is a rounded integer pyeong representation of IM ㎡;
    // decimal or ㎡ inputs require tight precision (<= 0.005py).
    const tolerance = parsed.hasDecimal || parsed.sourceUnit === 'sqm' ? 0.005 : 0.5;
    isMatch = Math.abs(parsed.pyung - targetExactPyung) <= tolerance;
  }

  if (isMatch) {
    return {
      status: 'matched',
      hasMismatch: false,
      verificationPending: false,
      blocked: false,
      reason: null,
      brokerComparisonLabel,
      parsedCardSpec: parsed,
      expectedAreaKind,
      imExactPyung: targetExactPyung,
      imRawSqm: targetSqm,
      suggestedPublicArea: null,
    };
  }

  const swappedLandIntoGfa =
    expectedAreaKind === 'gfa' &&
    parsed.kind === 'exact' &&
    imLandExactPyung !== null &&
    Math.abs(parsed.pyung - imLandExactPyung) <= 3;

  const reason = swappedLandIntoGfa && imLandExactPyung !== null
    ? `대지면적(${Math.round(imLandExactPyung).toLocaleString('ko-KR')}평)이 연면적으로 들어가 있습니다 → IM 연면적 ${Math.round(targetExactPyung).toLocaleString('ko-KR')}평`
    : `면적 불일치 (카드 ${parsed.raw} vs IM ${kindLabel} ${formatBrokerPyungReadout(targetExactPyung)}평)`;

  return {
    status: 'mismatch',
    hasMismatch: true,
    verificationPending: false,
    blocked: true,
    reason,
    brokerComparisonLabel,
    parsedCardSpec: parsed,
    expectedAreaKind,
    imExactPyung: targetExactPyung,
    imRawSqm: targetSqm,
    suggestedPublicArea,
    ...(expectedAreaKind === 'gfa'
      ? {
          suggestedGfaPyung: roundedImPyung,
          ...(imLandExactPyung !== null ? { suggestedLandAreaPyung: Math.round(imLandExactPyung) } : {}),
        }
      : {
          suggestedLandAreaPyung: roundedImPyung,
          ...(imGfaExactPyung !== null ? { suggestedGfaPyung: Math.round(imGfaExactPyung) } : {}),
        }),
    suggestBandPolicy: useBandSuggestion,
    swappedLandIntoGfa,
  };
}

export interface ServerAreaGateParams {
  supabase: { from?: (table: string) => any } | null | undefined;
  userId: string;
  isAdmin?: boolean;
  buildingId: string;
  card4: Partial<Card4Data> | null | undefined;
  wsItem?: {
    id?: string;
    buildingId?: string | null;
    legacyId?: string | null;
    ownerId?: string;
  } | null;
  quickImRecord?: {
    buildingId?: string;
    ownerId?: string;
    specs?: {
      gfaSqm?: number | string | null;
      landAreaSqm?: number | string | null;
    } | null;
  } | null;
}

export type ServerAreaGateResult =
  | { ok: true; areaResult?: AreaReconciliationResult }
  | {
      ok: false;
      status: 422;
      code: 'AREA_BAND_MISMATCH' | 'AREA_VERIFICATION_PENDING';
      error: string;
      areaResult: AreaReconciliationResult;
    };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isIgnorableDbSchemaError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === 'PGRST205' || err.code === '42P01' || err.code === 'PGRST204' || err.code === '42703') {
    return true;
  }
  return /relation .* does not exist|could not find the table|column .* does not exist|schema cache/i.test(
    String(err.message || ''),
  );
}

async function runOptionalQuery(q: any): Promise<{ data: any; error: any }> {
  if (!q) return { data: null, error: null };
  try {
    if (typeof q.maybeSingle === 'function') {
      const res = await q.maybeSingle();
      return { data: res?.data ?? null, error: res?.error ?? null };
    }
    const res = await q;
    return { data: res?.data ?? null, error: res?.error ?? null };
  } catch (err) {
    return { data: null, error: err };
  }
}

export async function verifyLinkedImAreaForPublish(
  params: ServerAreaGateParams,
): Promise<ServerAreaGateResult> {
  const { supabase, userId, isAdmin = false, buildingId, card4, wsItem, quickImRecord } = params;
  const preCheck = reconcileAreaAgainstLinkedIm(card4, null);
  if (preCheck.status === 'skipped_hidden' || preCheck.status === 'skipped_empty') {
    return { ok: true, areaResult: preCheck };
  }
  if (preCheck.verificationPending) {
    return {
      ok: false,
      status: 422,
      code: 'AREA_VERIFICATION_PENDING',
      error: preCheck.reason || '면적 원자료 확인이 완료될 때까지 고객용 공개를 보류합니다.',
      areaResult: preCheck,
    };
  }

  const targetBuildingId =
    (wsItem?.buildingId && wsItem.buildingId.trim()) ||
    (UUID_RE.test(buildingId) ? buildingId : '');
  const candidateKeys = Array.from(
    new Set(
      [targetBuildingId, buildingId, wsItem?.legacyId || '']
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );

  let linkedIm: LinkedImAreaSpecInput | null = null;
  let lookupFailed = false;

  if (supabase && typeof supabase.from === 'function') {
    try {
      // 1) workspace_items kind='im' (owner-scoped)
      if (candidateKeys.length > 0) {
        let wsImQ = supabase.from('workspace_items')?.select?.(
          'id, owner_id, building_id, legacy_id, status, deleted_at, draft_payload, updated_at',
        );
        if (wsImQ && typeof wsImQ.eq === 'function') wsImQ = wsImQ.eq('kind', 'im');
        if (!isAdmin && wsImQ && typeof wsImQ.eq === 'function') wsImQ = wsImQ.eq('owner_id', userId);
        if (wsImQ && typeof wsImQ.neq === 'function') wsImQ = wsImQ.neq('status', 'archived');
        if (wsImQ && typeof wsImQ.is === 'function') wsImQ = wsImQ.is('deleted_at', null);
        if (wsImQ && typeof wsImQ.order === 'function') wsImQ = wsImQ.order('updated_at', { ascending: false });
        if (wsImQ && typeof wsImQ.limit === 'function') wsImQ = wsImQ.limit(20);
        const wsImRes = await (typeof wsImQ?.then === 'function' ? Promise.resolve(wsImQ).catch((e: any) => ({ data: null, error: e })) : Promise.resolve({ data: null, error: null }));
        if (wsImRes?.error && !isIgnorableDbSchemaError(wsImRes.error)) {
          lookupFailed = true;
        }
        const wsRows = Array.isArray(wsImRes?.data) ? wsImRes.data : [];
        const matchedWsIms = wsRows.filter((row: any) => {
          if (!row || row.deleted_at || row.status === 'archived') return false;
          if (!isAdmin && row.owner_id && row.owner_id !== userId) return false;
          const bld = typeof row.building_id === 'string' ? row.building_id.trim() : '';
          const leg = typeof row.legacy_id === 'string' ? row.legacy_id.trim() : '';
          return (bld && candidateKeys.includes(bld)) || (leg && candidateKeys.includes(leg));
        });
        if (matchedWsIms.length === 1) {
          const row = matchedWsIms[0];
          const payload = (row.draft_payload || {}) as Record<string, any>;
          const imObj = (payload.imItem && typeof payload.imItem === 'object' ? payload.imItem : payload) as Record<string, any>;
          const gfaSqm = imObj.gfaSqm ?? imObj.gfa_sqm ?? null;
          const landAreaSqm = imObj.landAreaSqm ?? imObj.land_area_sqm ?? null;
          if (gfaSqm !== null || landAreaSqm !== null) {
            linkedIm = {
              buildingId: (typeof row.building_id === 'string' && row.building_id.trim()) || targetBuildingId || buildingId,
              ownerId: row.owner_id ?? userId,
              hasVerifiedBuildingId: Boolean(row.building_id),
              gfaSqm,
              landAreaSqm,
            };
          }
        } else if (matchedWsIms.length > 1) {
          const sigs = new Set(
            matchedWsIms.map((r: any) => {
              const p = (r.draft_payload || {}) as Record<string, any>;
              const im = (p.imItem && typeof p.imItem === 'object' ? p.imItem : p) as Record<string, any>;
              return `${im.gfaSqm ?? ''}::${im.landAreaSqm ?? ''}`;
            }),
          );
          if (sigs.size > 1) {
            return {
              ok: false,
              status: 422,
              code: 'AREA_VERIFICATION_PENDING',
              error: '같은 건물에 제안서(IM)가 여러 건 있어 면적을 먼저 확정해야 합니다.',
              areaResult: {
                ...preCheck,
                status: 'verification_pending',
                verificationPending: true,
                blocked: true,
                reason: '같은 건물에 제안서(IM)가 여러 건 있어 면적을 먼저 확정해야 합니다.',
              },
            };
          }
          const row = matchedWsIms[0];
          const payload = (row.draft_payload || {}) as Record<string, any>;
          const imObj = (payload.imItem && typeof payload.imItem === 'object' ? payload.imItem : payload) as Record<string, any>;
          if (imObj.gfaSqm !== undefined || imObj.landAreaSqm !== undefined) {
            linkedIm = {
              buildingId: (typeof row.building_id === 'string' && row.building_id.trim()) || targetBuildingId || buildingId,
              ownerId: row.owner_id ?? userId,
              hasVerifiedBuildingId: Boolean(row.building_id),
              gfaSqm: imObj.gfaSqm ?? null,
              landAreaSqm: imObj.landAreaSqm ?? null,
            };
          }
        }
      }

      // 2) building_ssot_lite + document_objects (for UUID buildings)
      if (targetBuildingId && UUID_RE.test(targetBuildingId)) {
        let bldQ = supabase.from('building_ssot_lite')?.select?.('id, owner_id, layers');
        if (bldQ && typeof bldQ.eq === 'function') bldQ = bldQ.eq('id', targetBuildingId);
        let docQ = supabase
          .from('document_objects')
          ?.select?.('id, owner_id, building_id, document_type, status, body, created_at');
        if (docQ && typeof docQ.eq === 'function') docQ = docQ.eq('building_id', targetBuildingId);
        if (docQ && typeof docQ.in === 'function') {
          docQ = docQ.in('document_type', ['mobile_im', 'im_lite', 'im_lite_draft']);
        }
        if (docQ && typeof docQ.neq === 'function') docQ = docQ.neq('status', 'archived');
        if (docQ && typeof docQ.order === 'function') docQ = docQ.order('created_at', { ascending: false });
        if (docQ && typeof docQ.limit === 'function') docQ = docQ.limit(5);

        const [bldRes, docRes] = await Promise.all([
          runOptionalQuery(bldQ),
          typeof docQ?.then === 'function'
            ? Promise.resolve(docQ).catch((e: any) => ({ data: null, error: e }))
            : Promise.resolve({ data: null, error: null }),
        ]);

        if (bldRes.error && !isIgnorableDbSchemaError(bldRes.error)) lookupFailed = true;
        if (docRes?.error && !isIgnorableDbSchemaError(docRes.error)) lookupFailed = true;

        const bldRow = Array.isArray(bldRes.data) ? bldRes.data[0] : bldRes.data;
        const bldOwnerOk = !bldRow?.owner_id || isAdmin || bldRow.owner_id === userId;

        const docRows = Array.isArray(docRes?.data)
          ? docRes.data
          : docRes?.data
            ? [docRes.data]
            : [];
        const imDoc = docRows.find(
          (d: any) =>
            d &&
            ['mobile_im', 'im_lite', 'im_lite_draft'].includes(String(d.document_type || '')) &&
            d.status !== 'archived' &&
            (!d.owner_id || isAdmin || d.owner_id === userId) &&
            bldOwnerOk,
        );

        const docSummary = imDoc?.body?.ssot_summary as Record<string, any> | undefined;
        const reg = bldOwnerOk ? (bldRow?.layers?.building_register as Record<string, any> | undefined) : undefined;
        const docGfa = docSummary?.total_gross_area_sqm ?? reg?.gross_floor_area_sqm ?? null;
        const docLand = docSummary?.land_area_sqm ?? reg?.land_area_sqm ?? null;

        if (!linkedIm && (imDoc || (bldRow && (docGfa !== null || docLand !== null))) && bldOwnerOk) {
          linkedIm = {
            buildingId: targetBuildingId,
            ownerId: imDoc?.owner_id ?? bldRow?.owner_id ?? userId,
            hasVerifiedBuildingId: true,
            gfaSqm: docGfa,
            landAreaSqm: docLand,
          };
        } else if (linkedIm && (linkedIm.gfaSqm == null || linkedIm.landAreaSqm == null) && bldOwnerOk) {
          linkedIm = {
            ...linkedIm,
            gfaSqm: linkedIm.gfaSqm ?? docGfa,
            landAreaSqm: linkedIm.landAreaSqm ?? docLand,
          };
        }
      }
    } catch {
      lookupFailed = true;
    }
  }

  // 3) QuickImStore fallback (if owner matches)
  if (!linkedIm && quickImRecord?.specs) {
    const quickOwnerOk = !quickImRecord.ownerId || isAdmin || quickImRecord.ownerId === userId;
    if (quickOwnerOk && (quickImRecord.specs.gfaSqm || quickImRecord.specs.landAreaSqm)) {
      linkedIm = {
        buildingId: targetBuildingId || quickImRecord.buildingId || buildingId,
        ownerId: quickImRecord.ownerId ?? userId,
        hasVerifiedBuildingId: true,
        gfaSqm: quickImRecord.specs.gfaSqm ?? null,
        landAreaSqm: quickImRecord.specs.landAreaSqm ?? null,
      };
    }
  }

  if (lookupFailed && !linkedIm) {
    return {
      ok: false,
      status: 422,
      code: 'AREA_VERIFICATION_PENDING',
      error: '연결된 제안서(IM)의 면적 정보를 확인하지 못해 공개를 보류합니다. 새로고침 후 다시 확인해 주세요.',
      areaResult: {
        ...preCheck,
        status: 'verification_pending',
        verificationPending: true,
        blocked: true,
        reason: '연결된 제안서(IM)의 면적 정보를 확인하지 못해 공개를 보류합니다.',
      },
    };
  }

  if (!linkedIm) {
    return { ok: true, areaResult: preCheck };
  }

  const areaRes = reconcileAreaAgainstLinkedIm(card4, linkedIm, {
    cardBuildingId: targetBuildingId || buildingId,
    cardOwnerId: userId,
    imOwnerId: linkedIm.ownerId,
    imBuildingIdVerified: linkedIm.hasVerifiedBuildingId !== false,
  });

  if (areaRes.hasMismatch) {
    return {
      ok: false,
      status: 422,
      code: 'AREA_BAND_MISMATCH',
      error: areaRes.reason || '카드와 연결된 제안서(IM)의 면적이 서로 다릅니다.',
      areaResult: areaRes,
    };
  }

  if (areaRes.verificationPending) {
    return {
      ok: false,
      status: 422,
      code: 'AREA_VERIFICATION_PENDING',
      error: areaRes.reason || '면적 원자료 확인이 완료될 때까지 고객용 공개를 보류합니다.',
      areaResult: areaRes,
    };
  }

  return { ok: true, areaResult: areaRes };
}

export function checkPublishRevisionConflict(params: {
  expectedVersion?: unknown;
  expectedCard4Hash?: unknown;
  currentVersion?: number | null;
  currentCard4?: Partial<Card4Data> | null;
  currentDocHash?: string | null;
}): { conflict: boolean; currentVersion?: number; reason?: string } {
  const expVer =
    typeof params.expectedVersion === 'number' &&
    Number.isFinite(params.expectedVersion) &&
    params.expectedVersion > 0
      ? params.expectedVersion
      : undefined;

  if (
    expVer !== undefined &&
    typeof params.currentVersion === 'number' &&
    expVer !== params.currentVersion
  ) {
    return {
      conflict: true,
      currentVersion: params.currentVersion,
      reason: '다른 화면에서 먼저 수정되어 이전 검수본을 발행할 수 없습니다. 최신 판을 다시 확인해 주세요.',
    };
  }

  const expHash =
    typeof params.expectedCard4Hash === 'string' && params.expectedCard4Hash.trim().length > 0
      ? params.expectedCard4Hash.trim()
      : undefined;

  if (expHash) {
    const candidateHashes = new Set<string>();
    if (params.currentDocHash && params.currentDocHash.trim()) {
      candidateHashes.add(params.currentDocHash.trim());
    }
    if (params.currentCard4) {
      if (typeof params.currentCard4.card4_hash === 'string' && params.currentCard4.card4_hash.trim()) {
        candidateHashes.add(params.currentCard4.card4_hash.trim());
      }
      const pubProj = projectPublicDealCardDisplay(params.currentCard4);
      const hashBase = {
        ...params.currentCard4,
        region: params.currentCard4.region ?? '',
        use: params.currentCard4.use ?? '',
        priceBand: params.currentCard4.priceBand ?? '',
        points: params.currentCard4.points ?? (['', '', ''] as [string, string, string]),
      };
      const computedPublicHash = computeCard4Hash({
        ...hashBase,
        publicArea: pubProj.area,
        publicRegion: pubProj.region,
      });
      candidateHashes.add(computedPublicHash);
      const computedRawHash = computeCard4Hash(hashBase);
      candidateHashes.add(computedRawHash);
    }

    if (candidateHashes.size > 0 && !candidateHashes.has(expHash)) {
      return {
        conflict: true,
        ...(typeof params.currentVersion === 'number' ? { currentVersion: params.currentVersion } : {}),
        reason: '검수 이후 매물 내용이 변경되어 이전 판을 발행할 수 없습니다. 최신 판을 다시 확인해 주세요.',
      };
    }
  }

  return { conflict: false };
}
