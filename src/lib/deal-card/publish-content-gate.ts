/**
 * WP-7.3C P1-5 — single content gate shared by every DealCard publish path
 * (summary mark_sent / publish_dealcard, POST /api/broker/dealcards/[id]/publish,
 * POST /api/broker/deal/[id]/teaser/publish, PATCH /api/broker/deal-card/[id]
 * when the item is (or becomes) published/sent).
 *
 * Statutory broker gating (assertPublishable) stays in each route because it needs
 * DB access; this module covers the pure content checks so the publish paths
 * cannot drift apart again:
 *   1. blind-guard (validateBlindPoints) over headline + 3 points + 3 pointBriefs
 *   2. blind price band (validateBlindPriceBand) over the band that is actually
 *      written to the published snapshot (and any client-requested band)
 *   3. placeholder copy (server fallback card4) must never become public
 */
import {
  findExactLeaseAmountLeakages,
  findNarrowOrExactAreaLeakages,
  validateBlindPoints,
  type BlindViolation,
} from './blind-guard';
import { extractMemoTenantNames } from './memo-redaction-chips';
import {
  findExtractedEntityLeakages,
  mergePrivateEntities,
  type ExtractedPrivateEntities,
} from './private-entity-extractor';
import { validateBlindPriceBand } from './price-band';
import { detectDealCardPriceConflicts, resolvePublicDealCardArea } from './readiness';
import type { Card4Data } from './card4-schema';

/** Server-side fallback copy used when a card has no real card4 yet. */
export const DEALCARD_PLACEHOLDER_REGION = '서울시 핵심권역';
export const DEALCARD_PLACEHOLDER_POINTS: readonly string[] = ['우수 입지', '추천 매물', '안정 수익'];

export interface DealCardPublishContentInput {
  headline?: string | null;
  region?: string | null;
  use?: string | null;
  area?: string | null;
  priceBand?: string | null;
  points?: readonly (string | null | undefined)[] | null;
  pointBriefs?: readonly (string | null | undefined)[] | null;
  disclosurePolicy?: Card4Data['disclosurePolicy'];
  landAreaPyung?: number | null;
  gfaPyung?: number | null;
}

export type DealCardPublishContentCode =
  | 'DEALCARD_EMPTY_CONTENT'
  | 'BLIND_GUARD_VIOLATION'
  | 'BLIND_PRICE_BAND_INVALID'
  | 'ASKING_PRICE_CONFLICT_IN_COPY'
  | 'DEALCARD_PLACEHOLDER_COPY';

export type DealCardPublishContentResult =
  | { ok: true }
  | {
      ok: false;
      status: 422;
      code: DealCardPublishContentCode;
      error: string;
      violations?: BlindViolation[];
    };

function cleanStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/**
 * True when the card still carries the server fallback copy
 * (region "서울시 핵심권역" or ≥2 of the generic fallback points).
 */
export function hasDealCardPlaceholderCopy(card4: DealCardPublishContentInput | null | undefined): boolean {
  if (!card4) return false;
  if (cleanStr(card4.region) === DEALCARD_PLACEHOLDER_REGION) return true;
  const points = Array.isArray(card4.points) ? card4.points.map(cleanStr) : [];
  const placeholderHits = points.filter((p) => DEALCARD_PLACEHOLDER_POINTS.includes(p)).length;
  return placeholderHits >= 2;
}

/**
 * Pure content gate. `extraPriceBands` lets a route also validate a band that the
 * client requested (e.g. reqBody.priceBand) in addition to the stored card4 band.
 */
export function evaluateDealCardPublishContent(
  card4: DealCardPublishContentInput | null | undefined,
  opts?: {
    extraPriceBands?: readonly (string | null | undefined)[];
    memoText?: string | null;
    extraBlockedTenants?: readonly string[];
    extractedPrivateEntities?: Partial<ExtractedPrivateEntities> | null;
  },
): DealCardPublishContentResult {
  const headline = cleanStr(card4?.headline);
  const nonEmptyPoints = Array.isArray(card4?.points)
    ? card4.points.map((p) => cleanStr(p)).filter((p) => p.length > 0)
    : [];
  if (!card4 || (!headline && nonEmptyPoints.length === 0)) {
    return {
      ok: false,
      status: 422,
      code: 'DEALCARD_EMPTY_CONTENT',
      error: '발행할 딜카드 핵심 문구가 비어 있습니다.',
    };
  }

  if (hasDealCardPlaceholderCopy(card4)) {
    return {
      ok: false,
      status: 422,
      code: 'DEALCARD_PLACEHOLDER_COPY',
      error: '임시 문구(예: 서울시 핵심권역 · 우수 입지)가 남아 있어 발행할 수 없습니다. 지역과 장점 3줄을 실제 내용으로 바꿔 주세요.',
    };
  }

  const bands = [card4?.priceBand, ...(opts?.extraPriceBands ?? [])]
    .map(cleanStr)
    .filter((b) => b.length > 0);
  for (const band of bands) {
    const bandCheck = validateBlindPriceBand(band);
    if (!bandCheck.valid) {
      return {
        ok: false,
        status: 422,
        code: 'BLIND_PRICE_BAND_INVALID',
        error: bandCheck.reason || '블라인드 가격 구간 형식을 확인해 주세요.',
      };
    }
  }

  // Points first so violation.pointIndex 0..2 still maps onto the 3 point inputs.
  const texts: string[] = [];
  for (const p of Array.isArray(card4.points) ? card4.points : []) {
    texts.push(cleanStr(p));
  }
  if (headline) texts.push(headline);
  for (const b of Array.isArray(card4.pointBriefs) ? card4.pointBriefs : []) {
    const s = cleanStr(b);
    if (s) texts.push(s);
  }
  const region = cleanStr(card4.region);
  if (region) texts.push(region);
  const use = cleanStr(card4.use);
  if (use) texts.push(use);
  const area = cleanStr(card4.area);
  if (area) texts.push(area);

  const freeCopyEntries: Array<{ text: string; pointIndex: number }> = [];
  const rawPts = Array.isArray(card4.points) ? card4.points : [];
  rawPts.forEach((p, idx) => {
    const s = cleanStr(p);
    if (s) freeCopyEntries.push({ text: s, pointIndex: idx });
  });
  if (headline) freeCopyEntries.push({ text: headline, pointIndex: rawPts.length });
  const rawBriefs = Array.isArray(card4.pointBriefs) ? card4.pointBriefs : [];
  rawBriefs.forEach((b, idx) => {
    const s = cleanStr(b);
    if (s) freeCopyEntries.push({ text: s, pointIndex: rawPts.length + (headline ? 1 : 0) + idx });
  });

  const mergedEntities = mergePrivateEntities(
    cleanStr(opts?.memoText),
    opts?.extractedPrivateEntities,
  );
  const blockedTenants = Array.from(
    new Set([
      ...(opts?.extraBlockedTenants ?? []).map((t) => cleanStr(t)).filter((t) => t.length >= 2),
      ...extractMemoTenantNames(cleanStr(opts?.memoText)),
      ...mergedEntities.tenants,
      ...freeCopyEntries.flatMap((entry) => extractMemoTenantNames(entry.text)),
    ]),
  );

  const allBlindViolations: BlindViolation[] = [];
  if (texts.some((t) => t.length > 0)) {
    const blindCheck = validateBlindPoints(texts, {
      region: region || undefined,
      assetType: use || undefined,
      extraBlockedTenants: blockedTenants,
    });
    if (!blindCheck.isValid) {
      allBlindViolations.push(...blindCheck.violations);
    }
  }

  // Exact lease amounts & narrow/exact area leaks in free-text copy (points, headline, pointBriefs)
  const areaMode = card4.disclosurePolicy?.areaMode;
  const projectedArea =
    areaMode !== 'exact'
      ? resolvePublicDealCardArea(card4 as Partial<Card4Data>) || area
      : area;
  if (
    mergedEntities.tenants.length > 0 ||
    mergedEntities.buildingNames.length > 0 ||
    mergedEntities.addresses.length > 0 ||
    mergedEntities.ownerContacts.length > 0 ||
    mergedEntities.exactAmounts.length > 0
  ) {
    allBlindViolations.push(
      ...findExtractedEntityLeakages(freeCopyEntries, mergedEntities, {
        region: region || undefined,
      }),
    );
  }
  for (const entry of freeCopyEntries) {
    const leaseHits = findExactLeaseAmountLeakages(entry.text);
    for (const hit of leaseHits) {
      allBlindViolations.push({
        pointIndex: entry.pointIndex,
        pointText: entry.text,
        keyword: hit,
        reason: `정확한 임대 금액(${hit})은 구간 형태로 적어야 합니다(예: 월 200만원대, 전세 1억 미만).`,
        severity: 'error',
      });
    }
    if (areaMode !== 'exact') {
      const areaHits = findNarrowOrExactAreaLeakages(entry.text, {
        area: projectedArea,
        areaMode,
        landAreaPyung: card4.landAreaPyung ?? null,
        gfaPyung: card4.gfaPyung ?? null,
      });
      for (const hit of areaHits) {
        allBlindViolations.push({
          pointIndex: entry.pointIndex,
          pointText: entry.text,
          keyword: hit,
          reason: `공개 면적 구간보다 좁거나 정확한 면적(${hit})은 문구에 적을 수 없습니다.`,
          severity: 'error',
        });
      }
    }
  }
  if (allBlindViolations.length > 0) {
    const deduped: BlindViolation[] = [];
    const seenV = new Set<string>();
    for (const v of allBlindViolations) {
      const key = `${v.pointIndex}:${v.keyword ?? v.reason}`;
      if (seenV.has(key)) continue;
      seenV.add(key);
      deduped.push(v);
    }
    return {
      ok: false,
      status: 422,
      code: 'BLIND_GUARD_VIOLATION',
      error: deduped[0].reason,
      violations: deduped,
    };
  }

  const effectivePriceBand = cleanStr(card4.priceBand) || bands[0] || undefined;
  const pts = Array.isArray(card4.points) ? card4.points : [];
  const brfs = Array.isArray(card4.pointBriefs) ? card4.pointBriefs : [];
  const priceConflicts = detectDealCardPriceConflicts({
    priceBand: effectivePriceBand,
    ...(headline ? { headline } : {}),
    points: [cleanStr(pts[0]), cleanStr(pts[1]), cleanStr(pts[2])],
    ...(brfs.length > 0
      ? { pointBriefs: [cleanStr(brfs[0]), cleanStr(brfs[1]), cleanStr(brfs[2])] }
      : {}),
  });
  if (priceConflicts.length > 0) {
    return {
      ok: false,
      status: 422,
      code: 'ASKING_PRICE_CONFLICT_IN_COPY',
      error: priceConflicts[0].reason,
    };
  }

  return { ok: true };
}
