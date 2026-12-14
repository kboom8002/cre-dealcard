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

export function buildSanitizedDealCardPublicSnapshot(
  raw: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const sanitized = stripDealCardPrivateKeys(raw, 0) as Record<string, unknown>;

  if (sanitized.card4 && typeof sanitized.card4 === 'object' && !Array.isArray(sanitized.card4)) {
    const rawCard4 = sanitized.card4 as Partial<Card4Data> & Record<string, unknown>;
    const projected = projectPublicDealCardDisplay(rawCard4);
    const areaMode = rawCard4.disclosurePolicy?.areaMode;
    const isRestrictedAreaMode = areaMode === 'hidden' || areaMode === 'band';

    const nextCard4: Record<string, unknown> = { ...rawCard4 };
    if (projected.region) {
      nextCard4.region = projected.region;
    }
    if (areaMode === 'hidden' || areaMode === 'band') {
      nextCard4.area = projected.area;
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
      if (typeof sanitized.area === 'string') sanitized.area = projected.area;
      if (typeof sanitized.size_signal === 'string') sanitized.size_signal = projected.area;
    }
  }

  return sanitized;
}
