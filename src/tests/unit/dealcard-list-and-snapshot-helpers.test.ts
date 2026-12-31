import { describe, expect, it } from "vitest";
import {
  extractCanonicalUuid,
  getDealCardAliasIds,
  isBlankStarterDealCard,
  isPublishedDirtyItem,
  isValidIsoTimestamp,
  sortDealCardsNewestFirst,
  toListTime,
} from "@/app/(broker)/broker/w/dealcards/_lib/dealcard-list-and-snapshot-helpers";
import type { BuildingListItem } from "@/app/(broker)/broker/w/dealcards/_components/dealcards-types";

describe("dealcard-list-and-snapshot-helpers (pure extraction)", () => {
  it("extracts canonical UUID from nested response candidates", () => {
    const uuid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    expect(extractCanonicalUuid({ building_id: uuid })).toBe(uuid);
    expect(extractCanonicalUuid({ id: "not-a-uuid" })).toBeNull();
  });

  it("deduplicates alias IDs and flags dirty published items", () => {
    expect(
      getDealCardAliasIds({
        id: "dc-1",
        canonicalId: "dc-1",
        buildingId: "b-2",
        legacyId: "l-3",
      } as unknown as BuildingListItem),
    ).toEqual(["dc-1", "b-2", "l-3"]);

    expect(isPublishedDirtyItem({ status: "sent", hasUnpublishedEdits: true } as unknown as BuildingListItem)).toBe(true);
    expect(isPublishedDirtyItem({ status: "draft", hasUnpublishedEdits: true } as unknown as BuildingListItem)).toBe(false);
  });

  it("parses relative Korean times and sorts newest first", () => {
    const now = Date.parse("2026-12-31T05:00:00.000Z");
    expect(isValidIsoTimestamp("2026-12-31T05:00:00.000Z")).toBe(true);
    expect(isValidIsoTimestamp("방금")).toBe(false);
    expect(toListTime("방금 전", now)).toBe(now);
    expect(toListTime("10분 전", now)).toBe(now - 600_000);
    const sorted = sortDealCardsNewestFirst([
      { id: "old", updatedAt: "2026-12-01T00:00:00.000Z" } as BuildingListItem,
      { id: "new", updatedAt: "2026-12-30T00:00:00.000Z" } as BuildingListItem,
    ]);
    expect(sorted.map((x) => x.id)).toEqual(["new", "old"]);
  });

  it("detects blank starter dealcards accurately", () => {
    expect(isBlankStarterDealCard({ id: "1", title: "새 딜카드" } as BuildingListItem)).toBe(true);
    expect(isBlankStarterDealCard({ id: "2", title: "서교동 코너", region: "마포구" } as BuildingListItem)).toBe(false);
  });
});
