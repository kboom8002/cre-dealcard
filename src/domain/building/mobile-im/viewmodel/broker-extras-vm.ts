/**
 * Dual-channel A26 broker comparison table header normalization SSOT.
 */
export function normalizeCompsHeader(header: string): string {
  return header === '본건 대비' ? '사례 대비' : header;
}

export type CompsCardTone = 'negative_gap' | 'positive_gap' | 'neutral';

/**
 * Classifies A26 comps KPI card visual accent tone consistently across PPTX and Vector HTML.
 */
export function classifyCompsCardTone(label: string, value: unknown): CompsCardTone {
  if (label !== '괴리율') return 'neutral';
  return String(value ?? '').trim().startsWith('-') ? 'negative_gap' : 'positive_gap';
}
