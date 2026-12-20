import { stripInternalTestPrefix } from "@/lib/workspace/strip-internal-test-prefix";

export { stripInternalTestPrefix };

export const GENERIC_ENTITY_PLACEHOLDER_TITLES: ReadonlySet<string> = new Set([
  "매물",
  "매물 im",
  "새 im",
  "제안서",
  "제안서(im)",
  "새 제안서",
  "새 제안서(im)",
  "새 딜카드",
  "관심 매물",
  "관심 매물 미지정",
]);

/**
 * Returns true when a title is empty (after stripping internal QA prefixes)
 * or matches a generic system placeholder label such as "매물" / "매물 IM".
 */
export function isGenericEntityPlaceholderTitle(raw?: string | null): boolean {
  const cleaned = stripInternalTestPrefix(raw).trim();
  if (!cleaned) return true;
  const normalized = cleaned.replace(/\s+/g, " ").toLowerCase();
  return GENERIC_ENTITY_PLACEHOLDER_TITLES.has(normalized);
}

/**
 * Single source of truth for displaying DealCard/IM entity titles across
 * broker workspaces. Generic placeholder titles fall back to address/areaSignal
 * without deleting or mutating underlying records.
 */
export function resolveWorkspaceEntityDisplayTitle(params: {
  title?: string | null;
  address?: string | null;
  areaSignal?: string | null;
  fallback: string;
}): string {
  const cleanedTitle = stripInternalTestPrefix(params.title).trim();
  const cleanedAddress = stripInternalTestPrefix(params.address).trim();
  const cleanedArea = stripInternalTestPrefix(params.areaSignal).trim();
  if (cleanedTitle && !isGenericEntityPlaceholderTitle(cleanedTitle)) {
    return cleanedTitle;
  }
  return cleanedAddress || cleanedArea || params.fallback;
}
