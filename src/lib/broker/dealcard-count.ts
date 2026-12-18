/**
 * Pure SSOT for active DealCard & Unconverted Memo counting and ID-set parity.
 *
 * Pipeline (deterministic):
 *   1. Ownership filter (`ownerId` / `accountId`)
 *   2. Verified alias normalization (ONLY canonicalId / buildingId / legacyId / id — NEVER title/address)
 *   3. Latest deleted / archived exclusion (respecting restore overrides & timestamps)
 *   4. Sample exclusion (`isSample` / `bld-01..03`)
 *   5. Separate active cards (`cards`, `cardIds`) and unconverted memos (`memos`, `memoIds`)
 */

const SAMPLE_DEALCARD_SEED_IDS = new Set(["bld-01", "bld-02", "bld-03"]);

const NON_DEAL_MEMO_ROUTING_TYPES = new Set(["buyer_condition", "schedule_event"]);

export interface DealCardCountableItem {
  id: string;
  canonicalId?: string | null;
  buildingId?: string | null;
  legacyId?: string | null;
  aliases?: readonly string[];
  ownerId?: string | null;
  owner_id?: string | null;
  ownerUserId?: string | null;
  status?: string | null;
  deletedAt?: string | null;
  deleted_at?: string | null;
  isDeleted?: boolean;
  isSample?: boolean;
  title?: string | null;
  region?: string | null;
  address?: string | null;
  pairedMemoId?: string | null;
  updatedAt?: string | null;
  updatedAtIso?: string | null;
  updated_at?: string | null;
  createdAt?: string | null;
  created_at?: string | null;
  card4?: {
    region?: string | null;
    card4_version?: number | null;
    pairedMemoId?: string | null;
  } | null;
}

export interface DealCardCountableMemo {
  id: string;
  ownerId?: string | null;
  owner_id?: string | null;
  ownerUserId?: string | null;
  user_id?: string | null;
  status?: string | null;
  convertedTo?: string | null;
  converted_to?: string | null;
  tags?: readonly unknown[];
  deletedAt?: string | null;
  deleted_at?: string | null;
  isDeleted?: boolean;
  routingType?: string | null;
  routing_type?: string | null;
  updatedAt?: string | null;
  updated_at?: string | null;
  createdAt?: string | null;
  created_at?: string | null;
}

export interface DealCardCountContext {
  accountId?: string | null;
  ownerId?: string | null;
  isAdmin?: boolean;
  deletedCardIds?: ReadonlySet<string> | readonly string[];
  restoredCardIds?: ReadonlySet<string> | readonly string[];
  deletedMemoIds?: ReadonlySet<string> | readonly string[];
  restoredMemoIds?: ReadonlySet<string> | readonly string[];
  convertedMemoIds?: ReadonlySet<string> | readonly string[];
  convertedMemoMap?: ReadonlyMap<string, string> | Record<string, string>;
  syncedServerIds?: ReadonlySet<string>;
  latestDeletedAtMs?: ReadonlyMap<string, number>;
  latestActiveAtMs?: ReadonlyMap<string, number>;
  onlyDealCandidateMemos?: boolean;
  showOtherMemos?: boolean;
}

export interface DealCardAndMemoCountResult<
  TCard extends DealCardCountableItem = DealCardCountableItem,
  TMemo extends DealCardCountableMemo = DealCardCountableMemo,
> {
  cardIds: string[];
  memoIds: string[];
  cards: TCard[];
  memos: TMemo[];
  total: number;
}

function toSet(input?: ReadonlySet<string> | readonly string[]): Set<string> {
  if (!input) return new Set();
  return input instanceof Set ? new Set(input) : new Set(input);
}

function getItemTimestampMs(item: {
  updatedAtIso?: string | null;
  updated_at?: string | null;
  updatedAt?: string | null;
  createdAt?: string | null;
  created_at?: string | null;
}): number {
  const raw =
    item.updatedAtIso ||
    item.updated_at ||
    item.updatedAt ||
    item.createdAt ||
    item.created_at ||
    "";
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function extractVerifiedCardAliases(item: DealCardCountableItem): string[] {
  const out: string[] = [];
  const candidates = [
    item.id,
    item.canonicalId,
    item.buildingId,
    item.legacyId,
    ...(Array.isArray(item.aliases) ? item.aliases : []),
  ];
  for (const raw of candidates) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (trimmed && !out.includes(trimmed)) {
      out.push(trimmed);
    }
  }
  return out;
}

function isSampleCountItem(
  item: DealCardCountableItem,
  syncedServerIds?: ReadonlySet<string>
): boolean {
  if (item.isSample === true) return true;
  if (item.isSample === false) return false;

  const id = String(item.id || "").trim();
  const legacyId = String(item.legacyId || "").trim();
  const buildingId = String(item.buildingId || "").trim();

  const matchesSeedId =
    SAMPLE_DEALCARD_SEED_IDS.has(id) ||
    SAMPLE_DEALCARD_SEED_IDS.has(legacyId) ||
    SAMPLE_DEALCARD_SEED_IDS.has(buildingId);
  if (!matchesSeedId) return false;

  if (syncedServerIds && (syncedServerIds.has(id) || syncedServerIds.has(legacyId))) {
    return false;
  }
  if (item.status === "sent" || item.status === "published") return false;
  if ((item.card4?.card4_version ?? 1) > 1) return false;

  if (item.card4) {
    const regionText = `${item.card4.region || item.region || ""} ${item.title || ""} ${item.address || ""}`;
    return regionText.includes("서교동") || regionText.includes("양평동");
  }
  return true;
}

function isRecordDeleted(
  aliases: readonly string[],
  deletedSet: ReadonlySet<string>,
  restoredSet: ReadonlySet<string>,
  latestDeletedAtMs?: ReadonlyMap<string, number>,
  latestActiveAtMs?: ReadonlyMap<string, number>
): boolean {
  let deleted = false;
  let restored = false;
  let maxDelMs = 0;
  let maxActMs = 0;

  for (const alias of aliases) {
    if (deletedSet.has(alias)) {
      deleted = true;
      const dMs = latestDeletedAtMs?.get(alias) ?? 0;
      if (dMs > maxDelMs) maxDelMs = dMs;
    }
    if (restoredSet.has(alias)) {
      restored = true;
      const aMs = latestActiveAtMs?.get(alias) ?? 0;
      if (aMs > maxActMs) maxActMs = aMs;
    }
  }

  if (!deleted) return false;
  if (restored) {
    if (maxDelMs > 0 && maxActMs > 0) {
      return maxDelMs > maxActMs;
    }
    return false;
  }
  return true;
}

export function countActiveDealcardsAndMemos<
  TCard extends DealCardCountableItem = DealCardCountableItem,
  TMemo extends DealCardCountableMemo = DealCardCountableMemo,
>(
  items: readonly TCard[],
  memos: readonly TMemo[] = [],
  ctx: DealCardCountContext = {}
): DealCardAndMemoCountResult<TCard, TMemo> {
  const targetOwner = (ctx.ownerId ?? ctx.accountId ?? "").trim() || null;
  const isAdmin = ctx.isAdmin === true;
  const deletedCardIds = toSet(ctx.deletedCardIds);
  const restoredCardIds = toSet(ctx.restoredCardIds);
  const deletedMemoIds = toSet(ctx.deletedMemoIds);
  const restoredMemoIds = toSet(ctx.restoredMemoIds);
  const convertedMemoIds = toSet(ctx.convertedMemoIds);

  if (ctx.convertedMemoMap) {
    if (ctx.convertedMemoMap instanceof Map) {
      for (const memoId of ctx.convertedMemoMap.keys()) {
        if (memoId) convertedMemoIds.add(memoId);
      }
    } else {
      for (const memoId of Object.keys(ctx.convertedMemoMap)) {
        if (memoId) convertedMemoIds.add(memoId);
      }
    }
  }

  // Step 1 & 2: Ownership filter + verified alias deduplication (never merge by title/address!)
  const aliasToGroupIdx = new Map<string, number>();
  const dedupedCardGroups: Array<{ item: TCard; aliases: string[]; tsMs: number }> = [];

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== "object") continue;
    const itemOwner = String(
      rawItem.ownerUserId ?? rawItem.ownerId ?? rawItem.owner_id ?? ""
    ).trim();
    if (targetOwner && !isAdmin && itemOwner && itemOwner !== targetOwner) {
      continue;
    }

    const aliases = extractVerifiedCardAliases(rawItem);
    if (aliases.length === 0) continue;

    let matchedGroupIdx = -1;
    for (const alias of aliases) {
      const existingIdx = aliasToGroupIdx.get(alias);
      if (existingIdx !== undefined) {
        matchedGroupIdx = existingIdx;
        break;
      }
    }

    const tsMs = getItemTimestampMs(rawItem);
    if (matchedGroupIdx < 0) {
      const nextIdx = dedupedCardGroups.length;
      dedupedCardGroups.push({ item: rawItem, aliases, tsMs });
      for (const alias of aliases) {
        aliasToGroupIdx.set(alias, nextIdx);
      }
    } else {
      const existing = dedupedCardGroups[matchedGroupIdx];
      const mergedAliases = Array.from(new Set([...existing.aliases, ...aliases]));
      for (const alias of mergedAliases) {
        aliasToGroupIdx.set(alias, matchedGroupIdx);
      }
      const existingArchivedOrDeleted =
        existing.item.status === "archived" ||
        Boolean(existing.item.deletedAt || existing.item.deleted_at || existing.item.isDeleted);
      const nextArchivedOrDeleted =
        rawItem.status === "archived" ||
        Boolean(rawItem.deletedAt || rawItem.deleted_at || rawItem.isDeleted);

      if (tsMs > existing.tsMs || (tsMs === existing.tsMs && !existingArchivedOrDeleted && nextArchivedOrDeleted)) {
        existing.item = rawItem;
        existing.tsMs = tsMs;
      }
      existing.aliases = mergedAliases;
    }
  }

  // Step 3 & 4: Latest deleted/archived exclusion + sample exclusion
  const activeCards: TCard[] = [];
  const activeCardIds: string[] = [];
  const seenCardIds = new Set<string>();

  for (const group of dedupedCardGroups) {
    const { item, aliases } = group;
    if (
      item.status === "archived" ||
      Boolean(item.deletedAt || item.deleted_at || item.isDeleted)
    ) {
      continue;
    }
    if (
      isRecordDeleted(
        aliases,
        deletedCardIds,
        restoredCardIds,
        ctx.latestDeletedAtMs,
        ctx.latestActiveAtMs
      )
    ) {
      continue;
    }
    if (isSampleCountItem(item, ctx.syncedServerIds)) {
      continue;
    }

    const canonicalId = String(item.id || aliases[0] || "").trim();
    if (!canonicalId || seenCardIds.has(canonicalId)) continue;
    seenCardIds.add(canonicalId);

    activeCards.push(item);
    activeCardIds.push(canonicalId);

    if (item.pairedMemoId) convertedMemoIds.add(String(item.pairedMemoId).trim());
    if (item.card4?.pairedMemoId) convertedMemoIds.add(String(item.card4.pairedMemoId).trim());
  }

  // Step 5: Unconverted memos separation (ownership, dedup, deleted/archived, converted exclusion)
  const memoById = new Map<string, { memo: TMemo; tsMs: number }>();
  for (const rawMemo of memos) {
    if (!rawMemo || typeof rawMemo !== "object") continue;
    const mId = String(rawMemo.id || "").trim();
    if (!mId) continue;

    const memoOwner = String(
      rawMemo.ownerUserId ?? rawMemo.ownerId ?? rawMemo.owner_id ?? rawMemo.user_id ?? ""
    ).trim();
    if (targetOwner && !isAdmin && memoOwner && memoOwner !== targetOwner) {
      continue;
    }

    const tsMs = getItemTimestampMs(rawMemo);
    const prev = memoById.get(mId);
    if (!prev || tsMs >= prev.tsMs) {
      memoById.set(mId, { memo: rawMemo, tsMs });
    }
  }

  const activeMemos: TMemo[] = [];
  const activeMemoIds: string[] = [];

  for (const [mId, entry] of memoById.entries()) {
    const memo = entry.memo;
    if (
      memo.status === "archived" ||
      memo.status === "deleted" ||
      memo.status === "converted" ||
      Boolean(memo.deletedAt || memo.deleted_at || memo.isDeleted)
    ) {
      continue;
    }
    if (isRecordDeleted([mId], deletedMemoIds, restoredMemoIds)) {
      continue;
    }
    const hasPairedTag =
      Array.isArray(memo.tags) &&
      memo.tags.some((t) => typeof t === "string" && t.startsWith("paired:"));
    if (
      Boolean(memo.convertedTo || memo.converted_to) ||
      hasPairedTag ||
      convertedMemoIds.has(mId)
    ) {
      continue;
    }
    if (ctx.onlyDealCandidateMemos) {
      const routing = String(memo.routingType ?? memo.routing_type ?? "new_deal");
      if (!ctx.showOtherMemos && NON_DEAL_MEMO_ROUTING_TYPES.has(routing)) {
        continue;
      }
    }

    activeMemos.push(memo);
    activeMemoIds.push(mId);
  }

  return {
    cardIds: activeCardIds,
    memoIds: activeMemoIds,
    cards: activeCards,
    memos: activeMemos,
    total: activeCardIds.length + activeMemoIds.length,
  };
}

export function diffDealCardIdSets(
  expectedIds: readonly string[],
  actualIds: readonly string[]
): {
  isExactMatch: boolean;
  expectedOnly: string[];
  actualOnly: string[];
} {
  const expectedSet = new Set(expectedIds);
  const actualSet = new Set(actualIds);
  const expectedOnly = Array.from(expectedSet).filter((id) => !actualSet.has(id));
  const actualOnly = Array.from(actualSet).filter((id) => !expectedSet.has(id));
  return {
    isExactMatch: expectedOnly.length === 0 && actualOnly.length === 0,
    expectedOnly,
    actualOnly,
  };
}
