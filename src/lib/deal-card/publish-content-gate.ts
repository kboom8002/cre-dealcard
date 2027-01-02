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
  sumMemoDepositAndJeonseManwon,
  sumMemoDepositExcludingJeonseManwon,
  sumMemoMonthlyRentManwon,
} from './memo-pairing';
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
  dealNote?: string | null;
  disclosurePolicy?: Card4Data['disclosurePolicy'];
  landAreaPyung?: number | null;
  gfaPyung?: number | null;
}

export type DealCardPublishContentCode =
  | 'DEALCARD_EMPTY_CONTENT'
  | 'BLIND_GUARD_VIOLATION'
  | 'BLIND_PRICE_BAND_INVALID'
  | 'ASKING_PRICE_CONFLICT_IN_COPY'
  | 'DEALCARD_PLACEHOLDER_COPY'
  | 'DUPLICATE_DEALCARD_POINTS';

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

function parseMaxMemoJeonseManwon(memoText: string): number {
  const text = String(memoText || '');
  if (!text) return 0;
  let maxManwon = 0;
  const re = /전세\s*(?:보증금\s*)?(?:약\s*)?(\d[\d,.]*)\s*(억|천\s*만?|만)(?:\s*([\d,.]+)\s*(천\s*만?|만))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const n1 = parseFloat((m[1] || '').replace(/,/g, ''));
    if (!Number.isFinite(n1) || n1 <= 0) continue;
    let val = 0;
    if (/억/.test(m[2])) val += n1 * 10000;
    else if (/천/.test(m[2])) val += n1 * 1000;
    else val += n1;
    if (m[3] && m[4]) {
      const n2 = parseFloat(m[3].replace(/,/g, ''));
      if (Number.isFinite(n2) && n2 > 0) {
        val += /천/.test(m[4]) ? n2 * 1000 : n2;
      }
    }
    if (val > maxManwon) maxManwon = Math.round(val);
  }
  return maxManwon;
}

function parseDepositBandBoundsManwon(text: string): { lower: number; upper: number } | null {
  const underM = text.match(/보증금\s*(\d+(?:\.\d+)?)\s*억\s*미만/);
  if (underM) {
    const n = parseFloat(underM[1]);
    return Number.isFinite(n) && n > 0 ? { lower: 0, upper: Math.round(n * 10000) } : null;
  }
  const eokBandM = text.match(/보증금\s*(\d+(?:\.\d+)?)\s*억\s*대/);
  if (eokBandM) {
    const n = parseFloat(eokBandM[1]);
    if (!Number.isFinite(n) || n <= 0) return null;
    const step = n >= 10 && n % 10 === 0 ? 10 : 1;
    return { lower: Math.round(n * 10000), upper: Math.round((n + step) * 10000) };
  }
  const rangeM = text.match(/보증금\s*(\d+(?:\.\d+)?)\s*[~-]\s*(\d+(?:\.\d+)?)\s*억/);
  if (rangeM) {
    const lo = parseFloat(rangeM[1]);
    const hi = parseFloat(rangeM[2]);
    return Number.isFinite(lo) && Number.isFinite(hi) && hi > lo
      ? { lower: Math.round(lo * 10000), upper: Math.round(hi * 10000) }
      : null;
  }
  return null;
}

function parseDepositBandUpperBoundManwon(text: string): number | null {
  return parseDepositBandBoundsManwon(text)?.upper ?? null;
}

const DANGLING_NUMBERLESS_RATIO_RE =
  /(?:용적률|건폐율)\s*(?:이하|이상|미만|초과)(?!\s*\d)/;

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

  // Claude T1-01 (R6): Block publishing when 2+ non-empty points are identical
  const seenPointKeys = new Set<string>();
  const duplicateViolations: BlindViolation[] = [];
  const rawPtsForDup = Array.isArray(card4.points) ? card4.points : [];
  rawPtsForDup.forEach((p, idx) => {
    const s = cleanStr(p);
    if (!s) return;
    const key = s.replace(/\s+/g, '');
    if (seenPointKeys.has(key)) {
      duplicateViolations.push({
        pointIndex: idx,
        pointText: s,
        keyword: s,
        reason: '같은 문장이 장점 2곳 이상에 중복되어 발행할 수 없습니다. 서로 다른 핵심 내용으로 수정해 주세요.',
        severity: 'error',
      });
    } else {
      seenPointKeys.add(key);
    }
  });
  if (duplicateViolations.length > 0) {
    return {
      ok: false,
      status: 422,
      code: 'DUPLICATE_DEALCARD_POINTS',
      error: duplicateViolations[0].reason,
      violations: duplicateViolations,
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
  const dealNote = cleanStr(card4.dealNote);
  if (dealNote) texts.push(dealNote);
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
  if (dealNote) {
    freeCopyEntries.push({
      text: dealNote,
      pointIndex: rawPts.length + (headline ? 1 : 0) + rawBriefs.length,
    });
  }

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
    mergedEntities.owners.length > 0 ||
    mergedEntities.roadNames.length > 0 ||
    mergedEntities.exactAmounts.length > 0
  ) {
    allBlindViolations.push(
      ...findExtractedEntityLeakages(freeCopyEntries, mergedEntities, {
        region: region || undefined,
      }),
    );
  }
  const maxMemoJeonseManwon = parseMaxMemoJeonseManwon(cleanStr(opts?.memoText));
  const memoDepositTotalManwon = sumMemoDepositAndJeonseManwon(cleanStr(opts?.memoText));
  const memoDepositExclJeonseManwon = sumMemoDepositExcludingJeonseManwon(cleanStr(opts?.memoText));
  const memoRentTotalManwon = sumMemoMonthlyRentManwon(cleanStr(opts?.memoText)).totalMonthlyRentManwon;
  const parseMonthlyRentBandBoundsManwon = (
    text: string,
  ): { lower: number; upper: number } | null => {
    if (/(?:만실\s*시|예상|기대|추정|전환\s*시|1\s*층|2\s*층|3\s*층|4\s*층|5\s*층|지하)/.test(text)) {
      return null;
    }
    const eokM = text.match(/(?:월\s*임대료|계약\s*월세|월세(?:\s*합계)?)\s*(\d+)\s*억(?:원)?대/);
    if (eokM) {
      const n = parseInt(eokM[1], 10);
      return n > 0 ? { lower: n * 10000, upper: (n + 1) * 10000 } : null;
    }
    const cheonM = text.match(/(?:월\s*임대료|계약\s*월세|월세(?:\s*합계)?)\s*(\d+)\s*천만(?:원)?대/);
    if (cheonM) {
      const n = parseInt(cheonM[1], 10);
      return n > 0 ? { lower: n * 1000, upper: (n + 1) * 1000 } : null;
    }
    const manM = text.match(/(?:월\s*임대료|계약\s*월세|월세(?:\s*합계)?)\s*(\d+(?:,\d{3})*)\s*만(?:원)?대/);
    if (manM) {
      const n = parseInt(manM[1].replace(/,/g, ''), 10);
      if (!Number.isFinite(n) || n <= 0) return null;
      const step = n >= 1000 && n % 1000 === 0 ? 1000 : 100;
      return { lower: n, upper: n + step };
    }
    return null;
  };
  for (const entry of freeCopyEntries) {
    if (DANGLING_NUMBERLESS_RATIO_RE.test(entry.text)) {
      allBlindViolations.push({
        pointIndex: entry.pointIndex,
        pointText: entry.text,
        keyword: entry.text.match(DANGLING_NUMBERLESS_RATIO_RE)?.[0] || '용적률 이하',
        reason: '건폐율·용적률 수치 없이 "용적률 이하/건폐율 이하"만 남아 있는 문장은 공개할 수 없습니다.',
        severity: 'error',
      });
    }
    if (maxMemoJeonseManwon > 0 && /전세\s*포함/.test(entry.text)) {
      const upperManwon = parseDepositBandUpperBoundManwon(entry.text);
      if (upperManwon !== null && upperManwon <= maxMemoJeonseManwon) {
        allBlindViolations.push({
          pointIndex: entry.pointIndex,
          pointText: entry.text,
          keyword: '보증금 구간 불일치',
          reason: '표시된 보증금 구간 상한이 메모의 전세 보증금보다 작아 공개할 수 없습니다.',
          severity: 'error',
        });
      }
    }
    const targetDepForCheck =
      /전세[^\n,.]{0,12}별도/.test(entry.text) && memoDepositExclJeonseManwon >= 10000
        ? memoDepositExclJeonseManwon
        : memoDepositTotalManwon;
    if (targetDepForCheck >= 10000) {
      const bounds = parseDepositBandBoundsManwon(entry.text);
      if (
        bounds &&
        (targetDepForCheck < bounds.lower || targetDepForCheck >= bounds.upper)
      ) {
        allBlindViolations.push({
          pointIndex: entry.pointIndex,
          pointText: entry.text,
          keyword: '보증금 합계 구간 불일치',
          reason: '표시된 보증금 구간이 메모의 총보증금 합계와 일치하지 않아 공개할 수 없습니다.',
          severity: 'error',
        });
      }
    }
    // ChatGPT T1-01 (R7 P0): Block publishing if emitted monthly rent band excludes actual memo monthly rent
    if (memoRentTotalManwon >= 100) {
      const rentBounds = parseMonthlyRentBandBoundsManwon(entry.text);
      if (
        rentBounds &&
        (memoRentTotalManwon < rentBounds.lower || memoRentTotalManwon >= rentBounds.upper)
      ) {
        allBlindViolations.push({
          pointIndex: entry.pointIndex,
          pointText: entry.text,
          keyword: '월세 합계 구간 불일치',
          reason: '표시된 월 임대료 구간이 메모의 실제 월세 합계와 일치하지 않아 공개할 수 없습니다.',
          severity: 'error',
        });
      }
    }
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
