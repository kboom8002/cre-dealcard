import { rentRollUnitCaption } from '../pptx/binder/lease-area-format';

/**
 * Owner-occupied building floor occupancy table headers SSOT.
 */
export function buildOwnerOccupiedRentRollHeaders(areaUnit: 'sqm' | 'pyeong'): string[] {
  return ['층', '용도 (현황)', '점유 주체', `사용면적(${areaUnit === 'pyeong' ? '평' : '㎡'})`, '인도 조건'];
}

/**
 * Applies optional blind mode area column header override on column index 3 without mutating the source array.
 */
export function applyBlindAreaColumnHeader(headers: string[], blindAreaColumnHeader?: string): string[] {
  const override = typeof blindAreaColumnHeader === 'string' ? blindAreaColumnHeader.trim() : '';
  if (!override) return [...headers];
  return headers.map((h, idx) => (idx === 3 && /임대면적|계약면적|면적/.test(h) ? override : h));
}

/**
 * Dual-channel top-right unit caption SSOT for Rent Roll / Occupancy table.
 */
export function resolveRentRollUnitCaption(opts: {
  isOwnerOccupiedOnly: boolean;
  areaUnit: 'sqm' | 'pyeong';
}): string {
  return opts.isOwnerOccupiedOnly
    ? `면적 ${opts.areaUnit === 'pyeong' ? '평' : '㎡'} 기준`
    : rentRollUnitCaption(opts.areaUnit);
}
