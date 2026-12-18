# Track C1 Cross-Track Patch Request -> `src/app/(broker)/broker/w/im/page.tsx`

- **Owner Track**: Track C1 (Save/View Separation & Home-List Count Parity)
- **Target File (Read-Only for C1)**: `src/app/(broker)/broker/w/im/page.tsx`
- **Requirement**: R4-03 (Separate Browsing/Scroll/Hydration from Meaning Edits & Race-Safe Saves)

## Why This Patch Is Needed

1. `useWorkspaceAutosave` in `im/page.tsx` (L905-919) currently omits `accountId`, `docKind`, `normalizeSnapshot`, and `hasUserEdit`, so switching accounts or document kinds can share baseline refs and pre-edit async hydration/enrichment can trigger dirty/PATCH.
2. `syncCurrentItemPatch` (L1015-1030) unconditionally sets `userInteractedRef.current = true` and delegates to `applyImItemPatchToList` with `isDirty: true`, even when called by async enrichment (`handleLookupAddress` L1755) or `RentRollGrid` auto-scaffolding on tab switch (when `rentRoll` is `[]` and user clicks `im-editor-tab-rentroll`).
3. `WorkspaceShell` `saveState` / `lastSavedAt` props (L4476-4503) currently fall back to `activeImSavedTimestamp` and `"saved"` when `autosave.status === "idle"`, showing `'저장됨'` even without server confirmation in the active session or when `currentItem.hasUnpublishedEdits` is true.

## Exact Patch

### 1) Import `resolveWorkspaceAutosaveBadge` (around L33)
```ts
import {
  resolveWorkspaceAutosaveBadge,
  useWorkspaceAutosave,
} from "@/lib/hooks/useWorkspaceAutosave";
```

### 2) Wire `accountId`, `docKind`, `normalizeSnapshot`, and `hasUserEdit` into `useWorkspaceAutosave` (L905-920)
```ts
  const autosave = useWorkspaceAutosave<
    ReturnType<typeof stripVolatileAutosaveFields> | undefined
  >({
    accountId: currentUserIdRef.current,
    docKind: "im",
    id: selectedId || null,
    ready: isHydrated,
    enabled:
      isHydrated &&
      !isTargetBlocked &&
      !missingTargetBuildingId &&
      Boolean(currentItem) &&
      !isProvisioningSheet &&
      !isDownloadingPdf &&
      !isDownloadingPptx,
    data: autosaveData,
    normalizeSnapshot: (d) => stripVolatileAutosaveFields(d as ImListItem | undefined),
    hasUserEdit: userInteractedRef.current,
    debounceMs: 900,
    ...
```

### 3) Allow non-dirty hydration/enrichment patches in `syncCurrentItemPatch` (L1015-1030)
```ts
  const syncCurrentItemPatch = (
    patch: Partial<ImListItem>,
    explicitTargetId?: string,
    opts?: { markDirty?: boolean }
  ) => {
    const shouldMarkDirty = opts?.markDirty ?? true;
    if (shouldMarkDirty && (!explicitTargetId || explicitTargetId === selectedIdRef.current)) {
      userInteractedRef.current = true;
    }
    setItems((prev) => {
      const targetId = explicitTargetId || currentItem?.id || selectedIdRef.current;
      const next = applyImItemPatchToList({
        prev,
        targetId,
        patch,
        ownerUserId: currentUserIdRef.current,
        markDirty: shouldMarkDirty,
      });
      persistImItems(next);
      return next;
    });
  };
```

### 4) Guard `RentRollGrid` auto-scaffold callback on tab switch (L4227-4231)
When `rentRoll` was empty and `RentRollGrid` mounts on `rentroll` tab switch, it emits `onChange(scaffold)`. Guard `onChangeRentRoll` so non-user auto-scaffold prior to user interaction updates baseline without marking dirty:
```ts
            onChangeRentRoll={(nextRows) => {
              const isPreInteractionScaffold =
                !userInteractedRef.current &&
                latestRentRollRef.current.length === 0 &&
                nextRows.every((r) => r.id.startsWith("scaffold-") && !r.depositManwon && !r.monthlyRentManwon);
              latestRentRollRef.current = nextRows;
              setRentRoll(nextRows);
              syncCurrentItemPatch(
                { rentRoll: nextRows },
                undefined,
                { markDirty: !isPreInteractionScaffold }
              );
            }}
```

### 5) Honest save badge mapping (`저장됨 · {시각}` ONLY upon server confirmation, distinct `기기에 보관 중` / `저장 실패 · 다시 시도` / `공개본과 다름`) (L4476-4503)
```ts
        saveState={(() => {
          const failedPhotosCount = photoEntries.filter(
            (p) => p.syncStatus === "failed_budget" || p.syncStatus === "failed_upload"
          ).length;
          if (
            autosave.status === "saving" ||
            autosave.status === "error" ||
            autosave.status === "conflict" ||
            autosave.status === "offline"
          ) {
            return autosave.status;
          }
          if (failedPhotosCount > 0) {
            return "error";
          }
          if (currentItem?.isDirty || autosave.dirty || isCompressingPhotos) {
            return "dirty";
          }
          if (autosave.isConfirmedSaved && autosave.status === "saved") {
            return "saved";
          }
          return "idle";
        })()}
        saveStatus={(() => {
          const badge = resolveWorkspaceAutosaveBadge({
            status: autosave.status,
            dirty: Boolean(currentItem?.isDirty || autosave.dirty || isCompressingPhotos),
            isConfirmedSaved: autosave.isConfirmedSaved,
            lastSavedAt: autosave.lastSavedAt,
            hasUnpublishedEdits: Boolean(currentItem?.hasUnpublishedEdits),
            hasLocalDraftOnly: Boolean(
              currentItem &&
                !currentItem.canonicalId &&
                !currentItem.documentId &&
                currentItem.id.startsWith("im-doc-fresh-")
            ),
          });
          return badge.label || undefined;
        })()}
        lastSavedAt={autosave.isConfirmedSaved ? autosave.lastSavedAt : null}
```
