export interface CanonicalAxiosHighlight {
  headline: string;
  brief: string;
  tone: 'amber' | 'sky' | 'mint';
  bullets?: string[];
}

const DEFAULT_SAMPLE_HEADLINE_SET = new Set([
  '역세권 도보 3분 코너 · 전 층 우량 임차인 만실 운영',
  '순투자금 대비 연 4.2% 안정 수익 · 공실 위험 낮음',
  '제3종일반주거지역 토지 가치 · 중장기 리모델링 여력',
]);

function normalizeTone(raw: unknown, idx: number): 'amber' | 'sky' | 'mint' {
  if (raw === 'amber' || raw === 'sky' || raw === 'mint') return raw;
  return idx === 1 ? 'sky' : idx === 2 ? 'mint' : 'amber';
}

function sanitizeRawPostureTerms(text: string): string {
  if (!text) return '';
  return text
    .replace(/\b(?:owner_occupied|owner_occupier)\s*(?:운용\s*유형|포스처)?/gi, '사옥용')
    .replace(/\b(?:core_income)\s*(?:운용\s*유형|포스처)?/gi, '임대수익용')
    .replace(/\b(?:value_add|development)\s*(?:운용\s*유형|포스처)?/gi, '가치개선·개발용')
    .replace(/\bincome\s*운용\s*유형/gi, '임대수익용')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function coerceAxiosHighlightArray(
  raw: unknown,
  options?: { excludeDefaultSamples?: boolean }
): CanonicalAxiosHighlight[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const excludeSamples = options?.excludeDefaultSamples !== false;
  const out: CanonicalAxiosHighlight[] = [];
  for (let idx = 0; idx < raw.length && out.length < 3; idx++) {
    const item = raw[idx];
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (!trimmed) continue;
      if (excludeSamples && DEFAULT_SAMPLE_HEADLINE_SET.has(trimmed)) continue;
      const emSplit = trimmed.split(/\s*[—–]\s*/);
      const headline = sanitizeRawPostureTerms((emSplit[0] || trimmed).trim());
      const brief = sanitizeRawPostureTerms(
        emSplit.length > 1 ? emSplit.slice(1).join(' — ').trim() : ''
      );
      out.push({
        headline,
        brief,
        tone: normalizeTone(undefined, out.length),
      });
      continue;
    }
    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const headline = typeof rec.headline === 'string' ? sanitizeRawPostureTerms(rec.headline.trim()) : '';
      const brief = typeof rec.brief === 'string' ? sanitizeRawPostureTerms(rec.brief.trim()) : '';
      if (!headline && !brief) continue;
      if (excludeSamples && DEFAULT_SAMPLE_HEADLINE_SET.has(headline)) continue;
      const bullets = Array.isArray(rec.bullets)
        ? rec.bullets
            .map((b) => (typeof b === 'string' ? sanitizeRawPostureTerms(b.trim()) : ''))
            .filter(Boolean)
        : undefined;
      out.push({
        headline: headline || brief.slice(0, 22),
        brief,
        tone: normalizeTone(rec.tone, out.length),
        ...(bullets && bullets.length > 0 ? { bullets } : {}),
      });
    }
  }
  return out;
}

function scoreHighlightRichness(list: CanonicalAxiosHighlight[]): number {
  if (list.length === 0) return -1;
  let score = list.length * 10;
  for (const h of list) {
    if (h.headline.length > 0) score += 5;
    if (h.brief.length > 0) score += 100 + Math.min(80, h.brief.length);
  }
  return score;
}

/**
 * Resolves the canonical 3-point IM highlights across camelCase (`axiosHighlights`)
 * and snake_case (`axios_highlights`) candidates.
 *
 * Priority rule:
 * 1. Within the same record/object, if one key has rich `brief` content (e.g. written by
 *    quick-generate into `axios_highlights`) while a sibling stale key has empty briefs,
 *    prefer the richer array so AI-generated descriptions never evaporate.
 * 2. Across ordered candidates (newest -> oldest), keep the first non-empty candidate unless
 *    an immediate same-record snake/camel twin is strictly richer with descriptions.
 */
export function resolveCanonicalAxiosHighlights(
  ...candidates: unknown[]
): CanonicalAxiosHighlight[] | undefined {
  const parsed: CanonicalAxiosHighlight[][] = [];
  for (const cand of candidates) {
    const arr = coerceAxiosHighlightArray(cand, { excludeDefaultSamples: false });
    if (arr.length > 0) {
      parsed.push(arr);
    }
  }
  if (parsed.length === 0) return undefined;

  let best = parsed[0];
  const bestHasAnyBrief = best.some((h) => h.brief.trim().length > 0);
  if (!bestHasAnyBrief) {
    for (let i = 1; i < parsed.length; i++) {
      const alt = parsed[i];
      if (alt.some((h) => h.brief.trim().length > 0) && scoreHighlightRichness(alt) > scoreHighlightRichness(best)) {
        best = alt;
        break;
      }
    }
  }

  // Fill any missing brief on matching headlines from secondary candidates
  return best.map((item, idx) => {
    if (item.brief.trim().length > 0) return item;
    for (let i = 1; i < parsed.length; i++) {
      const match = parsed[i].find((p) => p.headline === item.headline && p.brief.trim().length > 0);
      if (match) {
        return {
          ...item,
          brief: match.brief,
          tone: normalizeTone(item.tone, idx),
        };
      }
    }
    return {
      ...item,
      tone: normalizeTone(item.tone, idx),
    };
  });
}

/**
 * Formats canonical highlights into `headline — brief` strings for PPTX A02 / Mobile IM HeroCard.
 */
export function formatCanonicalHighlightKeyPoints(
  ...candidates: unknown[]
): string[] {
  const resolved = resolveCanonicalAxiosHighlights(...candidates);
  if (!resolved || resolved.length === 0) return [];
  return resolved
    .filter((h) => !DEFAULT_SAMPLE_HEADLINE_SET.has(h.headline))
    .map((h) => {
      const hl = h.headline.trim();
      const br = h.brief.trim();
      if (hl && br) return `${hl} — ${br}`;
      return hl || br;
    })
    .filter((s) => s.length > 0)
    .slice(0, 3);
}
