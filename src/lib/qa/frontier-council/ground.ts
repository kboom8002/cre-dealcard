/**
 * @file src/lib/qa/frontier-council/ground.ts
 * @description Strengthened 3-Way Evidence Grounding Verifier (`CC-02` + `CC-06` Rule 74 Guard).
 *   1) Strict catalog membership: unrecognized `surfaceKey` is rejected immediately.
 *   2) Anchor match: `selectorOrAnchor` must match `knownAnchors` or `interactiveLinks`.
 *   3) Span quote match: normalized quote >= 4 chars verbatim substring OR >= 2 distinct >= 2-char tokens
 *      (single-token match is strictly rejected).
 *   4) Numeric claim match (`CC-02c`): `numericClaim.factId` must exist in `entry.facts` AND `claimedValue`
 *      must appear on the surface; conflicted facts escalate to `SPEC_DEFICIT` (`CC-06`).
 */

import { DEFAULT_COUNCIL_GROUNDING_CATALOG } from './catalog-default';
import { normalizeCouncilSurfaceKey } from './surface-key';
import type {
  CouncilFindingInput,
  CouncilGroundTruthEntry,
  RejectedCouncilFinding,
} from './types';

export interface GroundingValidationResult {
  grounded: boolean;
  surfaceKey: string | null;
  matchedAnchor: string | null;
  escalateFactConflict: boolean;
  reasonCode?: RejectedCouncilFinding['reasonCode'];
  reasonKo?: string;
}

function normalizeSpaceLower(s: string): string {
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}

function cleanSelectorToken(selector: string): string {
  return selector
    .replace(/^\[data-testid=["']?/, '')
    .replace(/^\[data-section=["']?/, '')
    .replace(/["']?\]$/, '')
    .replace(/^text=/, '')
    .replace(/^[#.]/, '')
    .trim();
}

export function validateCouncilGrounding(
  finding: CouncilFindingInput,
  catalog: readonly CouncilGroundTruthEntry[] = DEFAULT_COUNCIL_GROUNDING_CATALOG,
): GroundingValidationResult {
  const surfaceKey = normalizeCouncilSurfaceKey(finding);
  if (!surfaceKey) {
    return {
      grounded: false,
      surfaceKey: null,
      matchedAnchor: null,
      escalateFactConflict: false,
      reasonCode: 'unrecognized_surface',
      reasonKo: '유효하지 않은 표면 식별자(routePath 또는 artifactRef)입니다.',
    };
  }

  const matchedEntries = catalog.filter((e) => e.surfaceKey === surfaceKey);
  if (matchedEntries.length === 0) {
    return {
      grounded: false,
      surfaceKey,
      matchedAnchor: null,
      escalateFactConflict: false,
      reasonCode: 'unrecognized_surface',
      reasonKo: `증거 카탈로그에 등록되지 않은 표면("${surfaceKey}")에 대한 미접지 지적입니다.`,
    };
  }

  const selector = (finding.selectorOrAnchor || '').trim();
  const quote = (finding.spanQuote || '').trim();
  if (!selector && quote.length < 4) {
    return {
      grounded: false,
      surfaceKey,
      matchedAnchor: null,
      escalateFactConflict: false,
      reasonCode: 'empty_evidence',
      reasonKo: 'selectorOrAnchor와 화면 텍스트 스팬(spanQuote)이 모두 비어 있습니다.',
    };
  }

  const mergedAnchors = [...new Set(matchedEntries.flatMap((e) => e.knownAnchors))];
  const mergedLinks = matchedEntries.flatMap((e) => e.interactiveLinks ?? []);
  const mergedFacts = matchedEntries.flatMap((e) => e.facts ?? []);

  const excerptText = matchedEntries.map((e) => e.visibleTextExcerpt).join(' ');
  const linkText = mergedLinks.map((lk) => `${lk.label} ${lk.hrefOrRole}`).join(' ');
  const factText = mergedFacts.map((f) => `${f.labelKo} ${f.value}`).join(' ');
  const combinedSurface = normalizeSpaceLower(`${excerptText} ${linkText} ${factText}`);

  // A) Anchor verification
  const cleanSel = cleanSelectorToken(selector);
  const hrefAttrMatch = selector.match(/href=["']([^"']+)["']/);
  const extractedHref = hrefAttrMatch ? hrefAttrMatch[1] : null;

  const matchedKnownAnchor =
    selector.length > 0
      ? mergedAnchors.find(
          (id) =>
            id.toLowerCase() === cleanSel.toLowerCase() ||
            (cleanSel.length >= 3 && selector.toLowerCase().includes(id.toLowerCase())),
        ) ?? null
      : null;

  const matchedLinkAnchor =
    !matchedKnownAnchor && selector.length >= 2
      ? mergedLinks.find(
          (lk) =>
            lk.hrefOrRole === selector ||
            (extractedHref !== null && lk.hrefOrRole === extractedHref) ||
            lk.label === selector ||
            lk.label === cleanSel,
        ) ?? null
      : null;

  const resolvedAnchor =
    matchedKnownAnchor || (matchedLinkAnchor ? matchedLinkAnchor.hrefOrRole : null);

  // B) Strengthened Span Quote verification (verbatim >= 4 chars OR >= 2 distinct >= 2-char tokens)
  const quoteNorm = normalizeSpaceLower(quote);
  const exactSpanMatch = quoteNorm.length >= 4 && combinedSurface.includes(quoteNorm);

  const distinctTokens = [
    ...new Set(
      quoteNorm
        .split(/[\s,·()[\]"'/]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2),
    ),
  ];
  const matchedTokens = distinctTokens.filter((tok) => combinedSurface.includes(tok));
  const multiTokenMatch = distinctTokens.length >= 2 && matchedTokens.length >= 2;
  const spanMatched = exactSpanMatch || multiTokenMatch;

  // Require BOTH valid anchor (when catalog lists anchors) AND valid span quote
  const anchorRequired = mergedAnchors.length > 0 || mergedLinks.length > 0;
  if ((anchorRequired && !resolvedAnchor) || !spanMatched) {
    return {
      grounded: false,
      surfaceKey,
      matchedAnchor: null,
      escalateFactConflict: false,
      reasonCode: 'anchor_and_span_mismatch',
      reasonKo: !resolvedAnchor
        ? `표면 "${surfaceKey}"의 알려진 앵커/링크맵과 "${selector || '(빈 앵커)'}"가 일치하지 않습니다.`
        : `표면 "${surfaceKey}" 본문에서 인용 스팬("${quote.slice(0, 36)}")이 확인되지 않습니다(단일 단어 일치 불인정).`,
    };
  }

  // C) Numeric Claim Grounding (`CC-02c` & `CC-06` Rule 74)
  let escalateFactConflict = false;
  if (finding.numericClaim) {
    const { factId, claimedValue } = finding.numericClaim;
    const matchedFact = mergedFacts.find((f) => f.factId === factId);
    const claimedNorm = normalizeSpaceLower(claimedValue || '');
    const claimedOnSurface = claimedNorm.length > 0 && combinedSurface.includes(claimedNorm);

    if (!matchedFact || !claimedOnSurface) {
      return {
        grounded: false,
        surfaceKey,
        matchedAnchor: null,
        escalateFactConflict: false,
        reasonCode: 'numeric_unanchored',
        reasonKo: !matchedFact
          ? `수치 주장 factId("${factId}")가 표면 "${surfaceKey}" 사실표에 존재하지 않습니다.`
          : `수치 주장 claimedValue("${claimedValue}")가 표면 "${surfaceKey}" 본문에 존재하지 않습니다.`,
      };
    }

    if (matchedFact.conflict) {
      escalateFactConflict = true;
    }
  }

  return {
    grounded: true,
    surfaceKey,
    matchedAnchor: resolvedAnchor || quote.slice(0, 32),
    escalateFactConflict,
  };
}
