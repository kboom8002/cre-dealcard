/**
 * Pure (dependency-free) DealCard public-snapshot sanitizer.
 *
 * Extracted from workspace-repository.ts (WP-7.3C) so offline tooling such as
 * scripts/backfill-workspace-items.ts can build snapshots through the exact same
 * code path without importing server-only modules. workspace-repository.ts
 * re-exports `buildSanitizedDealCardPublicSnapshot` unchanged.
 */

import type { Card4Data } from './card4-schema';
import { projectPublicDealCardDisplay } from './readiness';

const DEALCARD_PUBLIC_FORBIDDEN_KEYS = new Set([
  'memoText',
  'memo_text',
  'rawMemo',
  'pairedMemoId',
  'personas',
  'ownerPhone',
  'ownerName',
  'jibunAddress',
  'roadAddress',
  'exactAddress',
  'exact_address',
  'pnu',
  'privateAsset',
  'private_asset',
  'rentRoll',
  'rent_roll',
  'draftPayload',
  'internalNotes',
  'managementName',
  'internalCode',
  '_aiBaseline',
  '_confidenceAcks',
]);

function stripDealCardPrivateKeys(val: unknown, depth = 0): unknown {
  if (depth > 6 || val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.map((item) => stripDealCardPrivateKeys(item, depth + 1));
  }
  const src = val as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (DEALCARD_PUBLIC_FORBIDDEN_KEYS.has(k)) continue;
    out[k] = stripDealCardPrivateKeys(v, depth + 1);
  }
  return out;
}

export function shouldStripExactAreaFromPublicCard4(
  card4: Partial<Card4Data> | null | undefined,
): boolean {
  if (!card4 || typeof card4 !== 'object') return false;
  const areaMode = card4.disclosurePolicy?.areaMode;
  if (areaMode === 'hidden' || areaMode === 'band') return true;
  if (
    areaMode !== 'exact' &&
    typeof card4.area === 'string' &&
    /이상.*미만|미만|평대|협의/.test(card4.area)
  ) {
    return true;
  }
  return false;
}

export function buildSanitizedDealCardPublicSnapshot(
  raw: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const sanitized = stripDealCardPrivateKeys(raw, 0) as Record<string, unknown>;

  if (sanitized.card4 && typeof sanitized.card4 === 'object' && !Array.isArray(sanitized.card4)) {
    const rawCard4 = sanitized.card4 as Partial<Card4Data> & Record<string, unknown>;
    const projected = projectPublicDealCardDisplay(rawCard4);
    const isRestrictedAreaMode = shouldStripExactAreaFromPublicCard4(rawCard4);

    const nextCard4: Record<string, unknown> = { ...rawCard4 };
    if (projected.region) {
      nextCard4.region = projected.region;
    }
    if (isRestrictedAreaMode) {
      nextCard4.area = projected.area || rawCard4.area;
      const rawLandPy = Number(rawCard4.landAreaPyung ?? sanitized.landAreaPyung ?? NaN);
      if (
        Number.isFinite(rawLandPy) &&
        rawLandPy > 0 &&
        !/^(?:토지|대지)/.test(String(nextCard4.area ?? '').trim())
      ) {
        if (rawLandPy < 50) {
          nextCard4.landAreaBand = '대지 50평 미만';
        } else if (rawLandPy < 100) {
          nextCard4.landAreaBand = '대지 50평 이상 100평 미만';
        } else {
          const lo = Math.floor(rawLandPy / 100) * 100;
          nextCard4.landAreaBand = `대지 ${lo.toLocaleString('ko-KR')}평 이상 ${(lo + 100).toLocaleString('ko-KR')}평 미만`;
        }
      }
      delete nextCard4.gfaPyung;
      delete nextCard4.landAreaPyung;
      delete sanitized.gfaPyung;
      delete sanitized.landAreaPyung;
    } else if (projected.area && nextCard4.area === undefined) {
      nextCard4.area = projected.area;
    }

    sanitized.card4 = nextCard4;
    if (typeof sanitized.region === 'string' && projected.region) {
      sanitized.region = projected.region;
    }
    if (typeof sanitized.area_signal === 'string' && projected.region) {
      sanitized.area_signal = projected.region;
    }
    if (isRestrictedAreaMode) {
      if (typeof sanitized.area === 'string') sanitized.area = projected.area || rawCard4.area;
      if (typeof sanitized.size_signal === 'string') sanitized.size_signal = projected.area || rawCard4.area;
    }
  }

  return sanitized;
}
