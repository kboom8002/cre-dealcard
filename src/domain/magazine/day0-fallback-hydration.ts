/**
 * src/domain/magazine/day0-fallback-hydration.ts
 *
 * Pure, client-safe helper deciding when a Day-0 blank broker's in-memory
 * `curated_static_fallback` unitIssues may be silently upgraded to verified
 * live issues on background mount (without violating W03 draft safety).
 */

import { inferAssetLicenseKind } from "./license-kind";

export interface FallbackHydrationInput {
  currentIssues: readonly Record<string, unknown>[];
  incomingLiveCandidates: readonly Record<string, unknown>[];
  userEditedIssues: boolean;
}

export function isCuratedStaticFallbackIssue(issue: Record<string, unknown>): boolean {
  return inferAssetLicenseKind(issue) === "curated_static_fallback";
}

export function filterNonFallbackIssues<T extends Record<string, unknown>>(
  issues: readonly T[],
): T[] {
  return issues.filter((it) => !isCuratedStaticFallbackIssue(it));
}

/**
 * Returns `true` ONLY when:
 * 1. The broker has NOT edited issues yet (`!userEditedIssues`), AND
 * 2. `currentIssues` is empty OR every entry is `curated_static_fallback`, AND
 * 3. `incomingLiveCandidates` contains at least 1 non-fallback live article.
 */
export function shouldAutoHydrateFallbackIssues(input: FallbackHydrationInput): boolean {
  if (input.userEditedIssues) return false;
  const allFallbackOrEmpty =
    input.currentIssues.length === 0 ||
    input.currentIssues.every((it) => isCuratedStaticFallbackIssue(it));
  if (!allFallbackOrEmpty) return false;
  return input.incomingLiveCandidates.some((it) => !isCuratedStaticFallbackIssue(it));
}
