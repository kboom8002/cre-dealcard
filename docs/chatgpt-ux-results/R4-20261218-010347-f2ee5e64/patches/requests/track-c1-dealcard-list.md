# Track C1 Cross-Track Patch Request -> `DealCardListColumn.tsx` (and `dealcards/page.tsx`)

- **Owner Track**: Track C1 (Save/View Separation & Home-List Count Parity)
- **Target File (Read-Only for C1)**: `src/app/(broker)/broker/w/dealcards/_components/DealCardListColumn.tsx` (plus caller `src/app/(broker)/broker/w/dealcards/page.tsx`)
- **Requirement**: R4-07 (Home & DealCard List Exact ID-Set Parity, T01–T02)

## Why This Patch Is Needed

1. `src/domain/broker/home-aggregated.ts` now computes `totalBuildings` via the pure SSOT `countActiveDealcardsAndMemos(items, memos, ctx)` in `src/lib/broker/dealcard-count.ts`.
2. `DealCardListColumn.tsx` (L477-498) currently computes `visibleCardCount` and `visibleMemoCount` directly from `simpleListDealCards.length` and `filteredUnconvertedMemos.length` without running `countActiveDealcardsAndMemos`, so duplicate IDs, sample items (`bld-01`), archived/deleted items, or cross-account items could cause a denominator mismatch vs Home.

## Exact Patch for `src/app/(broker)/broker/w/dealcards/_components/DealCardListColumn.tsx`

### 1) Import `countActiveDealcardsAndMemos` (around L31)
```ts
import { countActiveDealcardsAndMemos } from "@/lib/broker/dealcard-count";
```

### 2) Add optional `ownerUserId?: string | null` prop to `DealCardListColumnProps` (around L66)
```ts
  ownerUserId?: string | null;
```

### 3) Compute `visibleCardCount`, `visibleMemoCount`, and `totalCombinedCount` via `countActiveDealcardsAndMemos` (replacing L477-490)
```ts
  const rawVisibleMemos =
    viewMode === "simple"
      ? includeMemosInSimpleList
        ? filteredUnconvertedMemos
        : []
      : originGroupFilter === "all" || originGroupFilter === "unconverted_memo"
      ? filteredUnconvertedMemos
      : [];

  const canonicalCounts = countActiveDealcardsAndMemos(
    simpleListDealCards,
    rawVisibleMemos,
    {
      ownerId: ownerUserId ?? null,
      syncedServerIds,
    }
  );
  const visibleCardCount = canonicalCounts.cardIds.length;
  const visibleMemoCount = canonicalCounts.memoIds.length;
  const isListFiltered = Boolean(
    searchQuery.trim() || originGroupFilter !== "all" || postureFilter !== "all"
  );
  const totalCombinedCount = canonicalCounts.total;
```

## Exact Patch for `src/app/(broker)/broker/w/dealcards/page.tsx`

### 1) Import `countActiveDealcardsAndMemos` and compute unfiltered SSOT parity counts (around L4591-4608)
```ts
  const unfilteredSsotCounts = useMemo(
    () =>
      countActiveDealcardsAndMemos(items, unconvertedMemos, {
        ownerId: currentUserIdRef.current,
        syncedServerIds,
        onlyDealCandidateMemos: true,
        showOtherMemos,
      }),
    [items, unconvertedMemos, syncedServerIds, showOtherMemos]
  );
```
And pass `ownerUserId={currentUserIdRef.current}` to `<DealCardListColumn ... />` (L4865) so both unfiltered list counts and Home `doors.dealcards.badge.count` (`home-aggregated.ts`) use the identical `countActiveDealcardsAndMemos` pipeline with zero ID-set difference.
