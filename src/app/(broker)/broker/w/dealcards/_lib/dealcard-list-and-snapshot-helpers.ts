/**
 * @file src/app/(broker)/broker/w/dealcards/_lib/dealcard-list-and-snapshot-helpers.ts
 * @description Behavior-preserving pure helpers extracted from `dealcards/page.tsx` (Cycle 2 T6 ②).
 * Handles canonical UUID extraction, alias resolution, hydration, sorting, and blank-starter detection.
 */

import { extractMemoExactAddressAndPrice } from "@/lib/deal-card/memo-pairing";
import {
  INITIAL_IDS,
  hydrateItem,
  type BuildingListItem,
} from "../_components/dealcards-types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type HydratedDealCardItem = BuildingListItem & {
  version?: number;
  hasUnpublishedEdits?: boolean;
  updatedAtIso?: string;
  canonicalId?: string;
  buildingId?: string;
  legacyId?: string;
};

export function extractCanonicalUuid(data: unknown, currentId?: string | null): string | null {
  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  const candidates = [obj.canonicalBuildingId, obj.buildingId, obj.building_id, obj.id];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && UUID_RE.test(candidate.trim())) {
      const normalized = candidate.trim();
      if (!currentId || normalized !== currentId) {
        return normalized;
      }
      return normalized;
    }
  }
  return null;
}

export function getDealCardAliasIds(item: HydratedDealCardItem | null | undefined): string[] {
  if (!item) return [];
  const aliases: string[] = [];
  for (const candidate of [item.id, item.canonicalId, item.buildingId, item.legacyId]) {
    if (typeof candidate === "string") {
      const trimmed = candidate.trim();
      if (trimmed && !aliases.includes(trimmed)) {
        aliases.push(trimmed);
      }
    }
  }
  return aliases;
}

export function isPublishedDirtyItem(item: BuildingListItem | null | undefined): boolean {
  if (!item) return false;
  const rawStatus = String(item.status || "");
  return (
    (rawStatus === "sent" || rawStatus === "published") &&
    Boolean((item as HydratedDealCardItem).hasUnpublishedEdits)
  );
}

export function isValidIsoTimestamp(raw?: string | null): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{1,2}-\d{1,2}[T ]/.test(trimmed)) return false;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) && parsed > 0;
}

export function hydrateDealCardItem(raw: HydratedDealCardItem): HydratedDealCardItem {
  const base = (raw?.card4 ? hydrateItem(raw) : raw) as HydratedDealCardItem;
  const isCleanSent =
    (base.status === "sent" || String(base.status || "") === "published") &&
    !base.hasUnpublishedEdits;
  const ensuredPublishedHeadline =
    base.publishedHeadline?.trim() ||
    (isCleanSent && base.card4?.headline?.trim() ? base.card4.headline.trim() : undefined);
  const ensuredPublishedCard4 =
    base.publishedCard4 ?? (isCleanSent && base.card4 ? base.card4 : undefined);
  const withPub =
    (ensuredPublishedHeadline && ensuredPublishedHeadline !== base.publishedHeadline) ||
    (ensuredPublishedCard4 && !base.publishedCard4)
      ? {
          ...base,
          ...(ensuredPublishedHeadline ? { publishedHeadline: ensuredPublishedHeadline } : {}),
          ...(ensuredPublishedCard4 ? { publishedCard4: ensuredPublishedCard4 } : {}),
        }
      : base;
  const derivedExactAddr =
    !withPub.exactAddress && typeof withPub.memoText === "string" && withPub.memoText.trim()
      ? extractMemoExactAddressAndPrice(withPub.memoText).exactAddress
      : undefined;
  const withExactAddr =
    derivedExactAddr ? { ...withPub, exactAddress: derivedExactAddr } : withPub;
  const iso = isValidIsoTimestamp(withExactAddr.updatedAtIso)
    ? withExactAddr.updatedAtIso
    : isValidIsoTimestamp(withExactAddr.updatedAt)
    ? withExactAddr.updatedAt
    : undefined;
  if (!iso) return withExactAddr;
  if (withExactAddr.updatedAt === iso && withExactAddr.updatedAtIso === iso) {
    return withExactAddr;
  }
  return {
    ...withExactAddr,
    updatedAt: iso,
    updatedAtIso: iso,
  };
}

export function toListTime(raw?: string, nowMs: number = Date.now()): number {
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  const trimmed = raw.trim();
  if (trimmed === "방금" || trimmed === "방금 전") return nowMs;
  if (trimmed === "어제") return nowMs - 86_400_000;
  const match = trimmed.match(/^(\d+)\s*(초|분|시간|일|주|개월|달|년)\s*전$/);
  if (match) {
    const n = Number(match[1]);
    const unit = match[2];
    const mult =
      unit === "초"
        ? 1_000
        : unit === "분"
        ? 60_000
        : unit === "시간"
        ? 3_600_000
        : unit === "일"
        ? 86_400_000
        : unit === "주"
        ? 7 * 86_400_000
        : unit === "개월" || unit === "달"
        ? 30 * 86_400_000
        : 365 * 86_400_000;
    return nowMs - n * mult;
  }
  return 0;
}

export function getDealCardSortTime(item: BuildingListItem, nowMs: number = Date.now()): number {
  const iso = (item as HydratedDealCardItem).updatedAtIso;
  if (isValidIsoTimestamp(iso)) {
    return Date.parse(iso);
  }
  return toListTime(item.updatedAt, nowMs);
}

export function sortDealCardsNewestFirst(list: BuildingListItem[]): BuildingListItem[] {
  if (list.length <= 1) return list.slice();
  const nowMs = Date.now();
  return list
    .map((item, index) => ({ item, index, time: getDealCardSortTime(item, nowMs) }))
    .sort((a, b) => {
      if (b.time !== a.time) return b.time - a.time;
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}

export function isBlankStarterDealCard(item: BuildingListItem | null | undefined): boolean {
  if (!item) return false;
  const hasTitle = Boolean(item.title?.trim() && item.title.trim() !== "새 딜카드");
  const hasTopFields = Boolean(
    item.region?.trim() ||
      item.use?.trim() ||
      item.priceBand?.trim() ||
      item.memoText?.trim()
  );
  const c4 = item.card4;
  const hasCard4Fields = Boolean(
    c4?.region?.trim() ||
      c4?.use?.trim() ||
      c4?.area?.trim() ||
      c4?.priceBand?.trim() ||
      c4?.headline?.trim() ||
      c4?.points?.some((p) => Boolean(p?.trim()))
  );
  return !hasTitle && !hasTopFields && !hasCard4Fields;
}

export function pickNewestDealCard(list: BuildingListItem[]): BuildingListItem | null {
  if (list.length === 0) return null;
  const populated = list.filter(
    (it) =>
      !isBlankStarterDealCard(it) &&
      !it.awaitingMemoGeneration &&
      !(INITIAL_IDS.has(it.id) && (it.card4?.card4_version || 1) <= 1 && it.status !== "sent")
  );
  if (populated.length > 0) {
    return sortDealCardsNewestFirst(populated)[0] ?? null;
  }
  return sortDealCardsNewestFirst(list)[0] ?? null;
}
