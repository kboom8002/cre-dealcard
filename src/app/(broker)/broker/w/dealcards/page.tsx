"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense } from "react";
import dynamic from "next/dynamic";
import { useSearchParams, useRouter } from "next/navigation";
import { Trash2, TrendingUp } from "lucide-react";
import {
  ContextualMarketTrendsDrawer,
  type ContextualTrendInsertPayload,
} from "@/components/workspace/ContextualMarketTrendsDrawer";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { WorkspaceHeaderActionsMenu } from "@/components/workspace/WorkspaceHeaderActionsMenu";
import { EditorHeaderActionButton } from "@/components/workspace/list/WorkspaceList";
import {
  useEditorPreviewSync,
  type PreviewLifecycleState,
} from "@/components/workspace/preview-sync/useEditorPreviewSync";
import {
  computeCard4Hash,
  generateAiOgHeadline,
  type Card4Data,
  type DealCardGenerationSource,
} from "@/lib/deal-card/card4-schema";
import { extractMemoRedactionChips } from "@/lib/deal-card/memo-redaction-chips";
import {
  computeDealCardFieldDiffs,
  evaluateDealCardReadiness,
  projectPublicDealCardDisplay,
  resolvePublicDealCardArea,
  resolvePublicDealCardRegion,
} from "@/lib/deal-card/readiness";
import type {
  MemoOnlyPersistenceBanner,
  SelectiveMemoApplyPrompt,
} from "@/components/broker/deal-card/PairedMemoTopCard";

import {
  type PreSendPublishError,
} from "@/components/broker/deal-card/PreSendConfirmationSheet";

const PreSendConfirmationSheet = dynamic(
  () =>
    import("@/components/broker/deal-card/PreSendConfirmationSheet").then(
      (m) => m.PreSendConfirmationSheet
    ),
  { ssr: false, loading: () => null }
);

const MemoImportModal = dynamic(
  () =>
    import("@/components/broker/deal-card/MemoImportModal").then(
      (m) => m.MemoImportModal
    ),
  { ssr: false, loading: () => null }
);
import {
  classifyDealCardOriginGroup,
  extractMemoExactAddressAndPrice,
  isDealCandidateMemo,
  parseMemoIntoCard4,
  reconcileCard4WithLinkedIm,
  resolveLinkedImTarget,
  type AccountImRecord,
  type DealCardOriginGroup,
  type LinkedImSpecSummary,
  type UnconvertedMemoItem,
} from "@/lib/deal-card/memo-pairing";
import { cleanBlindPoints, validateBlindPoints } from "@/lib/deal-card/blind-guard";
import { validateBlindPriceBand } from "@/lib/deal-card/price-band";
const ConfirmDeleteModal = dynamic(
  () =>
    import("@/components/workspace/ConfirmDeleteModal").then(
      (m) => m.ConfirmDeleteModal
    ),
  { ssr: false, loading: () => null }
);
import { useListViewMode } from "@/components/workspace/list/useListViewMode";
import { repairDealCardLine } from "@/lib/deal-card/copy-limits";
import { UndoToastProvider, useUndoToast } from "@/components/workspace/UndoConfirmToast";
import { useWorkspaceAutosave } from "@/lib/hooks/useWorkspaceAutosave";
import { copyText } from "@/lib/ux/clipboard";
import { getSiteOrigin } from "@/lib/kakao/share";
import { TERMS } from "@/lib/ux/lexicon";
import {
  LAST_ACTIVE_USER_KEY,
  extractWorkspaceResponseUserId,
  getLastActiveBrokerUserId,
  normalizeWorkspaceUserId,
  purgeWorkspaceClientStorage,
  readScopedWorkspaceJson,
  resolveBrowserBrokerUserId,
  syncActiveBrokerSessionStorage,
  writeAndVerifyScopedWorkspaceJson,
  writeScopedWorkspaceJson,
} from "@/lib/workspace/storage-namespace";
import {
  DEALCARDS_STORAGE_KEY,
  DEALCARD_PREVIEW_UNITS,
  EMPTY_CARD4,
  INITIAL_BUILDINGS,
  INITIAL_IDS,
  SAMPLE_CARD4,
  SAMPLE_MEMO_TEXT,
  UNCONVERTED_MEMO_STORAGE_KEY,
  allowInitialDemoSeed,
  computeDealCardListTier,
  hydrateItem,
  isSampleDealCardItem,
  runHybridMemoGenerationApi,
  runHybridMemoGenerationWithMeta,
  type BrokerProfileSummary,
  type BuildingListItem,
  hasCustomerVisibleCard4Diff,
  type DealCardPendingDeleteTarget,
  type ScopedUnconvertedMemoItem,
} from "./_components/dealcards-types";
import { DealCardListColumn } from "./_components/DealCardListColumn";
import { DealCardEditorColumn } from "./_components/DealCardEditorColumn";
import { DealCardPreviewColumn } from "./_components/DealCardPreviewColumn";
import {
  DealCardPreviewModeTabs,
  type DealCardPreviewViewFilter,
} from "@/components/broker/deal-card/KakaoBubblePreview";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MEMO_SAVE_CONFIRM_TIMEOUT_MS = 5000;

type PersistedMemoSyncStatus = "idle" | "saving" | "saved" | "rejected" | "uncertain";

type Ux02ScopedMemoItem = ScopedUnconvertedMemoItem & {
  clientRequestKey?: string;
  originTempId?: string;
  editSeq?: number;
  serverSyncStatus?: PersistedMemoSyncStatus;
  serverSavedAt?: string | null;
};

interface LogicalMemoDraftMeta {
  ownerKey: string;
  originTempId: string;
  clientRequestKey: string;
  editSeq: number;
  committedSeq: number;
  canonicalId?: string;
  createdAt: string;
}

interface ActiveMemoRuntimeState {
  targetKey: string;
  memoId: string;
  originTempId: string;
  ownerUserId: string | null;
  clientRequestKey: string;
  requestSeq: number;
  deviceSaved: boolean;
  serverPhase: PersistedMemoSyncStatus;
  serverSavedAt: string | null;
}

type HydratedDealCardItem = BuildingListItem & {
  version?: number;
  hasUnpublishedEdits?: boolean;
  updatedAtIso?: string;
  canonicalId?: string;
  buildingId?: string;
  legacyId?: string;
};

function extractCanonicalUuid(data: unknown, currentId?: string | null): string | null {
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

function getDealCardAliasIds(item: HydratedDealCardItem | null | undefined): string[] {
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

function isPublishedDirtyItem(item: BuildingListItem | null | undefined): boolean {
  if (!item) return false;
  const rawStatus = String(item.status || "");
  return (
    (rawStatus === "sent" || rawStatus === "published") &&
    Boolean((item as HydratedDealCardItem).hasUnpublishedEdits)
  );
}

function isValidIsoTimestamp(raw?: string | null): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{1,2}-\d{1,2}[T ]/.test(trimmed)) return false;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) && parsed > 0;
}

function hydrateDealCardItem(raw: HydratedDealCardItem): HydratedDealCardItem {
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

function toListTime(raw?: string, nowMs: number = Date.now()): number {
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

function getDealCardSortTime(item: BuildingListItem, nowMs: number = Date.now()): number {
  const iso = (item as HydratedDealCardItem).updatedAtIso;
  if (isValidIsoTimestamp(iso)) {
    return Date.parse(iso);
  }
  return toListTime(item.updatedAt, nowMs);
}

function sortDealCardsNewestFirst(list: BuildingListItem[]): BuildingListItem[] {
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

function pickNewestDealCard(list: BuildingListItem[]): BuildingListItem | null {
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

function isBlankStarterDealCard(item: BuildingListItem | null | undefined): boolean {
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

function DealCardsWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showUndoToast } = useUndoToast();

  const rawBuildingIdParam = searchParams.get("buildingId") || searchParams.get("id");
  const buildingIdParam = rawBuildingIdParam ? rawBuildingIdParam.trim() || null : null;
  const rawMemoIdParam = searchParams.get("memoId");
  const memoIdParam = rawMemoIdParam ? rawMemoIdParam.trim() || null : null;
  const isNewParam = searchParams.get("new") === "true" || searchParams.get("new") === "1";
  const isFreshParam = searchParams.get("fresh") === "1";

  const [items, setItems] = useState<BuildingListItem[]>(() =>
    allowInitialDemoSeed() ? sortDealCardsNewestFirst(INITIAL_BUILDINGS) : []
  );
  const [unconvertedMemos, setUnconvertedMemos] = useState<Ux02ScopedMemoItem[]>([]);
  const [activeMemoRuntime, setActiveMemoRuntime] = useState<ActiveMemoRuntimeState | null>(null);
  const [pendingMemoDeparture, setPendingMemoDeparture] = useState<{
    label: string;
    proceed: () => void;
  } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    () =>
      buildingIdParam ||
      (allowInitialDemoSeed() ? pickNewestDealCard(INITIAL_BUILDINGS)?.id || null : null)
  );
  const [selectedMemoOnlyId, setSelectedMemoOnlyId] = useState<string | null>(
    () => memoIdParam || null
  );
  const [syncedServerIds, setSyncedServerIds] = useState<Set<string>>(() => new Set());
  const [brokerProfile, setBrokerProfile] = useState<BrokerProfileSummary | null>(null);
  const [linkedImByBuildingId, setLinkedImByBuildingId] = useState<
    Record<string, LinkedImSpecSummary>
  >({});
  const [accountIms, setAccountIms] = useState<AccountImRecord[]>([]);
  const [lastServerSavedAtById, setLastServerSavedAtById] = useState<Record<string, string>>({});
  const [conflictRecovery, setConflictRecovery] = useState<{
    cardId: string;
    serverVersion?: number;
    localDraft: Card4Data;
  } | null>(null);
  const [saveNavError, setSaveNavError] = useState<string | null>(null);
  const [areaBasisConflictById, setAreaBasisConflictById] = useState<
    Record<string, { manualLabel: string; ledgerLabel: string }>
  >({});
  const [isHydrated, setIsHydrated] = useState(false);
  const [summaryLoadError, setSummaryLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [originGroupFilter, setOriginGroupFilter] = useState<"all" | DealCardOriginGroup>("all");
  const [postureFilter, setPostureFilter] = useState<"all" | "income" | "owner_value">("all");
  const [showOtherMemos, setShowOtherMemos] = useState(false);
  const [viewMode, setViewMode] = useListViewMode();
  const [collapsedGroups, setCollapsedGroups] = useState<Record<DealCardOriginGroup, boolean>>({
    ai_memo: false,
    unconverted_memo: false,
    manual: false,
  });

  const [isGeneratingFromMemo, setIsGeneratingFromMemo] = useState(false);
  const [justRefilledTick, setJustRefilledTick] = useState(0);
  const [memoSaveStatus, setMemoSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [isPreSendOpen, setIsPreSendOpen] = useState(false);
  const [publishError, setPublishError] = useState<PreSendPublishError | null>(null);
  const [isMemoModalOpen, setIsMemoModalOpen] = useState(false);
  const [dirtySentIds, setDirtySentIds] = useState<Set<string>>(() => new Set());
  const [pendingDeleteModal, setPendingDeleteModal] =
    useState<DealCardPendingDeleteTarget | null>(null);
  const [previewViewFilter, setPreviewViewFilter] =
    useState<DealCardPreviewViewFilter>("bubble");
  const [missingTargetDismissed, setMissingTargetDismissed] = useState(false);
  const [selectiveApplyPrompt, setSelectiveApplyPrompt] =
    useState<SelectiveMemoApplyPrompt | null>(null);
  const [justResyncedId, setJustResyncedId] = useState<string | null>(null);
  const [returnToPreSendLabel, setReturnToPreSendLabel] = useState<string | null>(null);

  useEffect(() => {
    setMissingTargetDismissed(false);
  }, [buildingIdParam, memoIdParam]);

  const memoTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const memoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasHandledNewRef = useRef(false);
  const initialFreshParamRef = useRef<boolean>(isFreshParam || isNewParam);
  const initialBuildingIdParamRef = useRef<string | null>(buildingIdParam);
  const initialMemoIdParamRef = useRef<string | null>(memoIdParam);
  const lastSyncedQueryIdRef = useRef<string | null>(null);
  const pendingRouteQueryIdRef = useRef<string | null>(null);
  const buildingIdParamRef = useRef<string | null>(buildingIdParam);
  buildingIdParamRef.current = buildingIdParam;
  const canonicalPromotionAttemptedRef = useRef<Set<string>>(new Set());
  const autosaveActionsRef = useRef<{
    cancelPending: (key?: string) => void;
    markClean: (overrideCleanData?: Card4Data) => void;
  }>({
    cancelPending: () => {},
    markClean: () => {},
  });
  const navSeqRef = useRef(0);
  const pendingImNavRef = useRef<{ cardId: string; href: string; promise: Promise<void> } | null>(
    null
  );
  const conflictRecoveryRef = useRef(conflictRecovery);
  conflictRecoveryRef.current = conflictRecovery;
  const userInteractedRef = useRef<boolean>(false);
  const userEditedIdsRef = useRef<Set<string>>(new Set());
  const serverVersionByIdRef = useRef<Map<string, number>>(new Map());
  const currentUserIdRef = useRef<string | null>(getLastActiveBrokerUserId());
  const hydratedUserIdRef = useRef<string | null>(currentUserIdRef.current);
  const itemsRef = useRef<BuildingListItem[]>(items);
  itemsRef.current = items;
  const unconvertedMemosRef = useRef<Ux02ScopedMemoItem[]>(unconvertedMemos);
  unconvertedMemosRef.current = unconvertedMemos;
  const activeMemoRuntimeRef = useRef<ActiveMemoRuntimeState | null>(activeMemoRuntime);
  activeMemoRuntimeRef.current = activeMemoRuntime;
  const logicalMemoMetaByTargetRef = useRef<Map<string, LogicalMemoDraftMeta>>(new Map());
  const promotedMemoTempToCanonicalRef = useRef<Map<string, string>>(new Map());
  const committedSeqByRequestKeyRef = useRef<Map<string, number>>(new Map());
  const latestAttemptByRequestKeyRef = useRef<Map<string, number>>(new Map());
  const memoSaveAttemptSeqRef = useRef(0);
  const memoConfirmTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const memoDraftDeviceSavedByTargetRef = useRef<Map<string, boolean>>(new Map());
  const memoUntouchedSinceSaveByTargetRef = useRef<Map<string, boolean>>(new Map());

  const clearMemoConfirmTimers = useCallback(() => {
    for (const timer of memoConfirmTimersRef.current) {
      clearTimeout(timer);
    }
    memoConfirmTimersRef.current.clear();
  }, []);

  const resetMemoRuntimeForAccountSwitch = useCallback(() => {
    clearMemoConfirmTimers();
    logicalMemoMetaByTargetRef.current.clear();
    promotedMemoTempToCanonicalRef.current.clear();
    committedSeqByRequestKeyRef.current.clear();
    latestAttemptByRequestKeyRef.current.clear();
    memoDraftDeviceSavedByTargetRef.current.clear();
    memoUntouchedSinceSaveByTargetRef.current.clear();
    activeMemoRuntimeRef.current = null;
    setActiveMemoRuntime(null);
    setPendingMemoDeparture(null);
  }, [clearMemoConfirmTimers]);

  const getOrCreateLogicalMemoMeta = useCallback(
    (
      targetKey: string,
      seedMemo: Ux02ScopedMemoItem | null | undefined,
      ownerUid: string | null
    ): LogicalMemoDraftMeta => {
      const ownerKey = normalizeWorkspaceUserId(ownerUid) || "anon";
      const existing = logicalMemoMetaByTargetRef.current.get(targetKey);
      if (existing && existing.ownerKey === ownerKey) {
        if (seedMemo?.id && UUID_RE.test(seedMemo.id) && !existing.canonicalId) {
          existing.canonicalId = seedMemo.id;
          logicalMemoMetaByTargetRef.current.set(seedMemo.id, existing);
        }
        return existing;
      }
      const originTempId =
        seedMemo?.originTempId ||
        (seedMemo?.id && !UUID_RE.test(seedMemo.id)
          ? seedMemo.id
          : `memo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
      const clientRequestKey =
        seedMemo?.clientRequestKey || `mreq:${ownerKey}:${originTempId}`;
      const canonicalId =
        seedMemo?.id && UUID_RE.test(seedMemo.id)
          ? seedMemo.id
          : promotedMemoTempToCanonicalRef.current.get(originTempId);
      const editSeq =
        typeof seedMemo?.editSeq === "number" && seedMemo.editSeq > 0
          ? seedMemo.editSeq
          : 1;
      const meta: LogicalMemoDraftMeta = {
        ownerKey,
        originTempId,
        clientRequestKey,
        editSeq,
        committedSeq: seedMemo?.serverSyncStatus === "saved" ? editSeq : 0,
        ...(canonicalId ? { canonicalId } : {}),
        createdAt: seedMemo?.createdAt || new Date().toISOString(),
      };
      logicalMemoMetaByTargetRef.current.set(targetKey, meta);
      logicalMemoMetaByTargetRef.current.set(originTempId, meta);
      if (canonicalId) {
        logicalMemoMetaByTargetRef.current.set(canonicalId, meta);
      }
      return meta;
    },
    []
  );

  const persistItems = useCallback(
    (nextItems: BuildingListItem[], explicitUserId?: string | null) => {
      const uid = normalizeWorkspaceUserId(
        explicitUserId !== undefined ? explicitUserId : currentUserIdRef.current
      );
      const stamped = uid
        ? nextItems.map((it) => (it.ownerUserId ? it : { ...it, ownerUserId: uid }))
        : nextItems;
      writeScopedWorkspaceJson(DEALCARDS_STORAGE_KEY, uid, stamped);
    },
    []
  );

  const persistUnconvertedMemos = useCallback(
    (nextMemos: Ux02ScopedMemoItem[], explicitUserId?: string | null) => {
      const uid = normalizeWorkspaceUserId(
        explicitUserId !== undefined ? explicitUserId : currentUserIdRef.current
      );
      const stamped = uid
        ? nextMemos.map((m) => (m.ownerUserId ? m : { ...m, ownerUserId: uid }))
        : nextMemos;
      writeScopedWorkspaceJson(UNCONVERTED_MEMO_STORAGE_KEY, uid, stamped);
    },
    []
  );

  const persistAndVerifyUnconvertedMemos = useCallback(
    (
      nextMemos: Ux02ScopedMemoItem[],
      explicitUserId: string | null | undefined,
      verifyTarget: { id: string; memoText: string; editSeq?: number }
    ): boolean => {
      const uid = normalizeWorkspaceUserId(
        explicitUserId !== undefined ? explicitUserId : currentUserIdRef.current
      );
      const stamped = uid
        ? nextMemos.map((m) => ({ ...m, ownerUserId: uid }))
        : nextMemos;
      const res = writeAndVerifyScopedWorkspaceJson<Ux02ScopedMemoItem[]>(
        UNCONVERTED_MEMO_STORAGE_KEY,
        uid,
        stamped,
        (readBack) =>
          Array.isArray(readBack) &&
          readBack.some(
            (entry) =>
              entry &&
              entry.id === verifyTarget.id &&
              entry.memoText === verifyTarget.memoText &&
              (verifyTarget.editSeq === undefined || entry.editSeq === verifyTarget.editSeq) &&
              (!uid || entry.ownerUserId === uid)
          )
      );
      return res.deviceSaved;
    },
    []
  );

  const mergeServerAndLocalUnconvertedMemos = useCallback(
    (
      rawServerMemos: UnconvertedMemoItem[],
      baseLocalMemos: Ux02ScopedMemoItem[],
      resolvedUid: string | null
    ): {
      mergedMemos: Ux02ScopedMemoItem[];
      promotedTempToCanonical: Map<string, string>;
    } => {
      const promotedTempToCanonical = new Map<string, string>();
      const srvMemos: Ux02ScopedMemoItem[] = rawServerMemos.map((raw) => {
        const typed = raw as Ux02ScopedMemoItem;
        const confirmedAt = typed.updatedAt || typed.createdAt || null;
        return {
          ...typed,
          ...(resolvedUid ? { ownerUserId: resolvedUid } : {}),
          serverSyncStatus: "saved",
          serverSavedAt: confirmedAt,
        };
      });
      const srvById = new Map<string, Ux02ScopedMemoItem>();
      const srvByReqKey = new Map<string, Ux02ScopedMemoItem>();
      for (const sm of srvMemos) {
        srvById.set(sm.id, sm);
        if (sm.clientRequestKey) {
          srvByReqKey.set(sm.clientRequestKey, sm);
        }
      }

      const localOnly: Ux02ScopedMemoItem[] = [];
      for (const loc of baseLocalMemos) {
        if (!loc) continue;
        if (loc.ownerUserId && resolvedUid && loc.ownerUserId !== resolvedUid) {
          continue;
        }
        const promotedViaRef =
          promotedMemoTempToCanonicalRef.current.get(loc.id) ||
          (loc.originTempId
            ? promotedMemoTempToCanonicalRef.current.get(loc.originTempId)
            : undefined);
        if (promotedViaRef && srvById.has(promotedViaRef)) {
          if (loc.id !== promotedViaRef) {
            promotedTempToCanonical.set(loc.id, promotedViaRef);
          }
          continue;
        }
        if (loc.clientRequestKey && srvByReqKey.has(loc.clientRequestKey)) {
          const matchedSrv = srvByReqKey.get(loc.clientRequestKey)!;
          if (loc.id !== matchedSrv.id) {
            promotedTempToCanonical.set(loc.id, matchedSrv.id);
            promotedMemoTempToCanonicalRef.current.set(loc.id, matchedSrv.id);
          }
          continue;
        }
        if (srvById.has(loc.id)) {
          continue;
        }
        localOnly.push(loc);
      }

      return {
        mergedMemos: [...srvMemos, ...localOnly],
        promotedTempToCanonical,
      };
    },
    []
  );

  const syncedServerIdsRef = useRef<Set<string>>(syncedServerIds);
  syncedServerIdsRef.current = syncedServerIds;

  const isServerBackedDealCardItem = useCallback((item: HydratedDealCardItem): boolean => {
    const aliases = getDealCardAliasIds(item);
    return aliases.some((aid) => UUID_RE.test(aid) || syncedServerIdsRef.current.has(aid));
  }, []);

  const markServerSynced = useCallback((id: string) => {
    if (!id) return;
    syncedServerIdsRef.current.add(id);
    setSyncedServerIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const unmarkServerSynced = useCallback((id: string) => {
    if (!id) return;
    syncedServerIdsRef.current.delete(id);
    setSyncedServerIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const selectedMemoOnly = useMemo(() => {
    if (!selectedMemoOnlyId) return null;
    return unconvertedMemos.find((m) => m.id === selectedMemoOnlyId) ?? null;
  }, [unconvertedMemos, selectedMemoOnlyId]);

  const hasBuildingTargetMatch = useMemo(() => {
    if (!buildingIdParam) return false;
    return items.some(
      (it) =>
        it.id === buildingIdParam ||
        getDealCardAliasIds(it as HydratedDealCardItem).includes(buildingIdParam)
    );
  }, [items, buildingIdParam]);

  const hasMemoTargetMatch = useMemo(() => {
    if (!memoIdParam) return false;
    return unconvertedMemos.some((m) => m.id === memoIdParam);
  }, [unconvertedMemos, memoIdParam]);

  const selectedExistsInItems = useMemo(() => {
    if (!selectedId) return false;
    return items.some(
      (it) =>
        it.id === selectedId ||
        getDealCardAliasIds(it as HydratedDealCardItem).includes(selectedId)
    );
  }, [items, selectedId]);

  const isTargetMissing = Boolean(
    isHydrated &&
      !summaryLoadError &&
      !missingTargetDismissed &&
      !selectedMemoOnly &&
      !(userInteractedRef.current && selectedExistsInItems) &&
      ((buildingIdParam && !hasBuildingTargetMatch) || (memoIdParam && !hasMemoTargetMatch))
  );

  const activeItem = useMemo(() => {
    if (selectedMemoOnly) return null;
    if (selectedId) {
      const bySelected =
        items.find((it) => it.id === selectedId) ??
        items.find((it) => getDealCardAliasIds(it as HydratedDealCardItem).includes(selectedId));
      if (bySelected) return bySelected;
    }
    if (buildingIdParam) {
      const byQuery =
        items.find((it) => it.id === buildingIdParam) ??
        items.find((it) =>
          getDealCardAliasIds(it as HydratedDealCardItem).includes(buildingIdParam)
        );
      if (byQuery) return byQuery;
      if (!missingTargetDismissed) return null;
    }
    if (memoIdParam && !missingTargetDismissed) {
      return null;
    }
    return pickNewestDealCard(items);
  }, [items, selectedId, buildingIdParam, memoIdParam, selectedMemoOnly, missingTargetDismissed]);

  const resolvedActiveId = activeItem?.id ?? null;

  const [currentCard4, setCurrentCard4] = useState<Card4Data>(
    () => activeItem?.card4 || (allowInitialDemoSeed() ? SAMPLE_CARD4 : EMPTY_CARD4)
  );
  const [syncedBuildingId, setSyncedBuildingId] = useState<string>(
    () => activeItem?.id || ""
  );
  const effectiveCard4 = selectedMemoOnly
    ? EMPTY_CARD4
    : activeItem && activeItem.id !== syncedBuildingId
    ? activeItem.card4
    : currentCard4;

  const resolvedActiveIdRef = useRef<string | null>(resolvedActiveId);
  const currentCard4Ref = useRef<Card4Data>(effectiveCard4);
  resolvedActiveIdRef.current = resolvedActiveId;
  currentCard4Ref.current = effectiveCard4;

  const shouldGuardUnsavedMemoDeparture = useCallback((): boolean => {
    const activeMemoItem = selectedMemoOnly as Ux02ScopedMemoItem | null;
    const curActiveDeal = resolvedActiveIdRef.current
      ? itemsRef.current.find((it) => it.id === resolvedActiveIdRef.current) ?? null
      : null;
    const inCaptureOrMemoOnly = Boolean(
      activeMemoItem || curActiveDeal?.awaitingMemoGeneration
    );
    if (!inCaptureOrMemoOnly) return false;

    const liveText = activeMemoItem
      ? activeMemoItem.memoText || ""
      : curActiveDeal?.memoText || "";
    if (!liveText.trim()) return false;

    const runtime = activeMemoRuntimeRef.current;
    const activeTargetKey = activeMemoItem?.id || curActiveDeal?.id || "";

    // Case 1: Save attempted and device storage could NOT be verified while server is not confirmed
    if (
      runtime &&
      (!activeTargetKey ||
        runtime.targetKey === activeTargetKey ||
        runtime.memoId === activeTargetKey ||
        runtime.originTempId === activeTargetKey) &&
      !runtime.deviceSaved &&
      runtime.serverPhase !== "saved"
    ) {
      return true;
    }

    // Case 2: User typed edits in capture/memo-only mode that are not safely stored on device
    if (activeTargetKey) {
      const untouched = memoUntouchedSinceSaveByTargetRef.current.get(activeTargetKey);
      const draftDeviceSaved = memoDraftDeviceSavedByTargetRef.current.get(activeTargetKey);
      if (untouched === false && (draftDeviceSaved === false || !activeMemoItem)) {
        return true;
      }
    }

    return false;
  }, [selectedMemoOnly]);

  const executeSelectDealCard = useCallback(
    (nextId: string, options?: { syncUrl?: boolean }) => {
      if (!nextId) return;
      userInteractedRef.current = true;
      setPendingMemoDeparture(null);
      setMissingTargetDismissed(false);
      setSelectiveApplyPrompt(null);
      setReturnToPreSendLabel(null);
      setJustResyncedId(null);
      setPublishError(null);
      setJustRefilledTick(0);
      setSelectedMemoOnlyId(null);
      setSelectedId(nextId);
      setMemoSaveStatus("idle");
      if (options?.syncUrl ?? true) {
        const nextUrl = `/broker/w/dealcards?buildingId=${encodeURIComponent(nextId)}&tab=editor`;
        if (typeof window !== "undefined" && typeof window.history?.replaceState === "function") {
          window.history.replaceState(window.history.state, "", nextUrl);
        }
        router.replace(nextUrl);
      }
    },
    [router]
  );

  const selectDealCard = useCallback(
    (nextId: string, options?: { syncUrl?: boolean }) => {
      if (!nextId) return;
      const isSwitchingTarget =
        selectedMemoOnly !== null || nextId !== resolvedActiveIdRef.current;
      if (isSwitchingTarget && shouldGuardUnsavedMemoDeparture()) {
        setPendingMemoDeparture({
          label: "다른 매물로 이동",
          proceed: () => executeSelectDealCard(nextId, options),
        });
        return;
      }
      executeSelectDealCard(nextId, options);
    },
    [executeSelectDealCard, selectedMemoOnly, shouldGuardUnsavedMemoDeparture]
  );

  const executeSelectUnconvertedMemo = useCallback(
    (memo: UnconvertedMemoItem) => {
      userInteractedRef.current = true;
      setPendingMemoDeparture(null);
      setMissingTargetDismissed(false);
      setSelectiveApplyPrompt(null);
      setReturnToPreSendLabel(null);
      setJustResyncedId(null);
      setJustRefilledTick(0);
      setSelectedMemoOnlyId(memo.id);
      setMemoSaveStatus("idle");
      const nextUrl = `/broker/w/dealcards?memoId=${encodeURIComponent(memo.id)}&tab=editor`;
      if (typeof window !== "undefined" && typeof window.history?.replaceState === "function") {
        window.history.replaceState(window.history.state, "", nextUrl);
      }
      router.replace(nextUrl);
      setTimeout(() => {
        memoTextareaRef.current?.focus();
      }, 30);
    },
    [router]
  );

  const selectUnconvertedMemo = useCallback(
    (memo: UnconvertedMemoItem) => {
      if (memo.id !== selectedMemoOnlyId && shouldGuardUnsavedMemoDeparture()) {
        setPendingMemoDeparture({
          label: "다른 메모로 이동",
          proceed: () => executeSelectUnconvertedMemo(memo),
        });
        return;
      }
      executeSelectUnconvertedMemo(memo);
    },
    [executeSelectUnconvertedMemo, selectedMemoOnlyId, shouldGuardUnsavedMemoDeparture]
  );

  useEffect(() => {
    const initialUid = currentUserIdRef.current;
    hydratedUserIdRef.current = initialUid;

    let hydratedUnsyncedMemoId: string | null = null;
    try {
      const parsedMemos = readScopedWorkspaceJson<Ux02ScopedMemoItem[]>(
        UNCONVERTED_MEMO_STORAGE_KEY,
        initialUid,
        []
      );
      if (Array.isArray(parsedMemos) && parsedMemos.length > 0) {
        const ownedMemos = parsedMemos.filter(
          (m) => !(m?.ownerUserId && initialUid && m.ownerUserId !== initialUid)
        );
        if (ownedMemos.length > 0) {
          unconvertedMemosRef.current = ownedMemos;
          setUnconvertedMemos(ownedMemos);
          const firstUnsynced = ownedMemos.find(
            (m) => m.serverSyncStatus === "rejected" || m.serverSyncStatus === "uncertain"
          );
          if (firstUnsynced) {
            hydratedUnsyncedMemoId = firstUnsynced.id;
          }
        }
      }
    } catch {
      // ignore
    }

    let hasNonSampleOwnedLocalDealCard = false;
    try {
      const parsed = readScopedWorkspaceJson<BuildingListItem[]>(
        DEALCARDS_STORAGE_KEY,
        initialUid,
        []
      );
      if (Array.isArray(parsed) && parsed.length > 0) {
        const ownedLocal = parsed.filter(
          (it) => !(it?.ownerUserId && initialUid && it.ownerUserId !== initialUid)
        );
        hasNonSampleOwnedLocalDealCard = ownedLocal.some(
          (it) => !INITIAL_IDS.has(it.id)
        );
        if (ownedLocal.length > 0 && !initialFreshParamRef.current) {
          const hydratedLocal = sortDealCardsNewestFirst(
            ownedLocal.map((it: BuildingListItem) => hydrateDealCardItem(it))
          );
          const localDirtyIds = hydratedLocal
            .filter((it) => isPublishedDirtyItem(it))
            .map((it) => it.id);
          if (localDirtyIds.length > 0) {
            setDirtySentIds((prev) => {
              const next = new Set(prev);
              for (const id of localDirtyIds) next.add(id);
              return next;
            });
          }
          itemsRef.current = hydratedLocal;
          setItems(hydratedLocal);
          const initTargetId = initialBuildingIdParamRef.current;
          const initMatch = initTargetId
            ? hydratedLocal.find((it) => it.id === initTargetId) ??
              hydratedLocal.find((it) =>
                getDealCardAliasIds(it as HydratedDealCardItem).includes(initTargetId)
              ) ??
              null
            : pickNewestDealCard(hydratedLocal);
          if (initMatch && !userInteractedRef.current && !initialMemoIdParamRef.current) {
            setSelectedId(initMatch.id);
            setCurrentCard4(initMatch.card4);
            setSyncedBuildingId(initMatch.id);
          } else if (initTargetId && !initMatch && !userInteractedRef.current) {
            setSelectedId(null);
            setCurrentCard4(EMPTY_CARD4);
            setSyncedBuildingId("");
          }
        }
      }
    } catch {
      // ignore storage error
    }

    if (
      hydratedUnsyncedMemoId &&
      !initialBuildingIdParamRef.current &&
      !initialMemoIdParamRef.current &&
      !initialFreshParamRef.current &&
      !hasNonSampleOwnedLocalDealCard
    ) {
      setSelectedMemoOnlyId(hydratedUnsyncedMemoId);
    }

    const initQueryId = initialBuildingIdParamRef.current;
    const initMemoQueryId = initialMemoIdParamRef.current;
    const queryParams = new URLSearchParams();
    if (initQueryId) queryParams.set("buildingId", initQueryId);
    if (initMemoQueryId) queryParams.set("memoId", initMemoQueryId);
    const querySuffix = queryParams.toString() ? `?${queryParams.toString()}` : "";
    Promise.all([
      resolveBrowserBrokerUserId(),
      fetch(`/api/broker/workspace/summary${querySuffix}`)
        .then(async (res) => {
          if (res.status === 401 || res.status === 403) {
            return { __unauthorized: true } as const;
          }
          if (!res.ok) {
            return { __httpError: res.status } as const;
          }
          return await res.json();
        })
        .catch(() => ({ __networkError: true } as const)),
    ])
      .then(([authUid, data]) => {
        if (data && ("__httpError" in data || "__networkError" in data)) {
          const msg = "딜카드 목록을 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.";
          setSummaryLoadError(msg);
          setIsHydrated(true);
          showUndoToast({
            message: msg,
            variant: "destructive",
          });
          return;
        }
        setSummaryLoadError(null);
        if (data && "__unauthorized" in data && data.__unauthorized) {
          purgeWorkspaceClientStorage();
          resetMemoRuntimeForAccountSwitch();
          currentUserIdRef.current = null;
          hydratedUserIdRef.current = null;
          userEditedIdsRef.current.clear();
          serverVersionByIdRef.current.clear();
          unconvertedMemosRef.current = [];
          setUnconvertedMemos([]);
          const seedItems = allowInitialDemoSeed()
            ? sortDealCardsNewestFirst(INITIAL_BUILDINGS.map((it) => hydrateDealCardItem(it)))
            : [];
          itemsRef.current = seedItems;
          setItems(seedItems);
          const newestSeed = pickNewestDealCard(seedItems);
          if (newestSeed) {
            setSelectedId(newestSeed.id);
            setCurrentCard4(newestSeed.card4);
            setSyncedBuildingId(newestSeed.id);
          } else {
            setSelectedId(null);
            setCurrentCard4(EMPTY_CARD4);
            setSyncedBuildingId("");
          }
          return;
        }

        const resolvedUid =
          extractWorkspaceResponseUserId(data) ??
          authUid ??
          currentUserIdRef.current;

        let switchedAccount = false;
        const uidChangedSinceHydration = resolvedUid !== initialUid;
        if (resolvedUid) {
          const syncRes = syncActiveBrokerSessionStorage(resolvedUid);
          switchedAccount =
            syncRes.switched ||
            Boolean(hydratedUserIdRef.current && hydratedUserIdRef.current !== resolvedUid);
          currentUserIdRef.current = resolvedUid;
          hydratedUserIdRef.current = resolvedUid;
          if (switchedAccount) {
            resetMemoRuntimeForAccountSwitch();
            userEditedIdsRef.current.clear();
            userInteractedRef.current = false;
            setSelectedMemoOnlyId(null);
          }
        }

        const scopedMemosForResolvedUser =
          switchedAccount || uidChangedSinceHydration
            ? readScopedWorkspaceJson<Ux02ScopedMemoItem[]>(
                UNCONVERTED_MEMO_STORAGE_KEY,
                resolvedUid,
                []
              ).filter(
                (m) => !(m?.ownerUserId && resolvedUid && m.ownerUserId !== resolvedUid)
              )
            : null;

        const scopedItemsForResolvedUser =
          switchedAccount || uidChangedSinceHydration
            ? readScopedWorkspaceJson<BuildingListItem[]>(
                DEALCARDS_STORAGE_KEY,
                resolvedUid,
                []
              ).filter(
                (it) => !(it?.ownerUserId && resolvedUid && it.ownerUserId !== resolvedUid)
              )
            : null;

        if (data?.brokerProfile) {
          setBrokerProfile(data.brokerProfile);
        }
        if (data?.ok && Array.isArray(data.ims)) {
          const nextImMap: Record<string, LinkedImSpecSummary> = {};
          const nextAccountIms: AccountImRecord[] = [];
          for (const rawIm of data.ims as Array<Record<string, unknown>>) {
            const rawId = typeof rawIm?.id === "string" ? rawIm.id.trim() : "";
            const rawBuildingId =
              typeof rawIm?.buildingId === "string" ? rawIm.buildingId.trim() : "";
            const hasVerifiedBld =
              typeof rawIm?.hasVerifiedBuildingId === "boolean"
                ? rawIm.hasVerifiedBuildingId
                : Boolean(rawBuildingId);
            if (rawId || rawBuildingId) {
              nextAccountIms.push({
                id: rawId || rawBuildingId,
                canonicalId:
                  typeof rawIm?.canonicalId === "string" ? rawIm.canonicalId.trim() : null,
                buildingId: rawBuildingId || null,
                hasVerifiedBuildingId: hasVerifiedBld,
                legacyId: typeof rawIm?.legacyId === "string" ? rawIm.legacyId.trim() : null,
                documentId:
                  typeof rawIm?.documentId === "string" ? rawIm.documentId.trim() : null,
                title: typeof rawIm?.title === "string" ? rawIm.title : null,
              });
            }
            const bId = String(rawIm?.buildingId || rawIm?.id || "").trim();
            if (!bId) continue;
            const summary: LinkedImSpecSummary = {
              buildingId: bId,
              ownerId: typeof rawIm.ownerId === "string" ? rawIm.ownerId : null,
              hasVerifiedBuildingId: hasVerifiedBld,
              title: typeof rawIm.title === "string" ? rawIm.title : undefined,
              gfaSqm:
                typeof rawIm.gfaSqm === "number" || typeof rawIm.gfaSqm === "string"
                  ? rawIm.gfaSqm
                  : null,
              landAreaSqm:
                typeof rawIm.landAreaSqm === "number" || typeof rawIm.landAreaSqm === "string"
                  ? rawIm.landAreaSqm
                  : null,
              askingPriceManwon:
                typeof rawIm.askingPriceManwon === "number" ? rawIm.askingPriceManwon : null,
            };
            nextImMap[bId] = summary;
            if (typeof rawIm.canonicalId === "string" && rawIm.canonicalId.trim()) {
              nextImMap[rawIm.canonicalId.trim()] = summary;
            }
          }
          setLinkedImByBuildingId(nextImMap);
          setAccountIms(nextAccountIms);
        }
        if (data?.ok && Array.isArray(data.unconvertedMemos)) {
          setUnconvertedMemos((prevLocalMemos) => {
            const baseLocalMemos =
              scopedMemosForResolvedUser !== null
                ? scopedMemosForResolvedUser
                : prevLocalMemos;
            const { mergedMemos, promotedTempToCanonical } =
              mergeServerAndLocalUnconvertedMemos(
                data.unconvertedMemos as UnconvertedMemoItem[],
                baseLocalMemos,
                resolvedUid
              );
            unconvertedMemosRef.current = mergedMemos;
            persistUnconvertedMemos(mergedMemos, resolvedUid);

            const initMemoQuery = initialMemoIdParamRef.current;
            const promotedInitQuery = initMemoQuery
              ? promotedTempToCanonical.get(initMemoQuery) || initMemoQuery
              : null;
            if (
              promotedInitQuery &&
              mergedMemos.some((m) => m.id === promotedInitQuery)
            ) {
              setSelectedMemoOnlyId(promotedInitQuery);
              if (initMemoQuery && promotedInitQuery !== initMemoQuery) {
                router.replace(
                  `/broker/w/dealcards?memoId=${encodeURIComponent(promotedInitQuery)}&tab=editor`
                );
              }
            } else {
              setSelectedMemoOnlyId((prevSel) => {
                if (!prevSel) return prevSel;
                const promotedSel = promotedTempToCanonical.get(prevSel);
                if (promotedSel && mergedMemos.some((m) => m.id === promotedSel)) {
                  router.replace(
                    `/broker/w/dealcards?memoId=${encodeURIComponent(promotedSel)}&tab=editor`
                  );
                  return promotedSel;
                }
                if (switchedAccount && !mergedMemos.some((m) => m.id === prevSel)) {
                  return null;
                }
                return prevSel;
              });
            }
            return mergedMemos;
          });
        } else if (scopedMemosForResolvedUser !== null) {
          unconvertedMemosRef.current = scopedMemosForResolvedUser;
          setUnconvertedMemos(scopedMemosForResolvedUser);
        }

        if (data?.ok && Array.isArray(data.dealcards)) {
          const serverIds = new Set<string>();
          const serverAliasToCanonical = new Map<string, string>();
          const serverDirtyIds = new Set<string>();
          const serverCleanIds = new Set<string>();
          const initialServerSavedAt: Record<string, string> = {};
          for (const rawSrv of data.dealcards as HydratedDealCardItem[]) {
            const aliasIds = getDealCardAliasIds(rawSrv);
            for (const aliasId of aliasIds) {
              serverIds.add(aliasId);
              if (rawSrv?.id) {
                serverAliasToCanonical.set(aliasId, rawSrv.id);
              }
            }
            if (rawSrv?.id) {
              const srvTs =
                (isValidIsoTimestamp(rawSrv.updatedAtIso) ? rawSrv.updatedAtIso : undefined) ??
                (isValidIsoTimestamp(rawSrv.updatedAt) ? rawSrv.updatedAt : undefined);
              if (srvTs) {
                initialServerSavedAt[rawSrv.id] = srvTs;
              }
              const srvVer =
                typeof (rawSrv as { version?: unknown }).version === "number"
                  ? (rawSrv as { version: number }).version
                  : rawSrv.card4?.card4_version;
              if (typeof srvVer === "number") {
                for (const aid of aliasIds) {
                  if (aid !== rawSrv.id) serverVersionByIdRef.current.delete(aid);
                }
                serverVersionByIdRef.current.set(rawSrv.id, srvVer);
              }
              if (aliasIds.some((aid) => userEditedIdsRef.current.has(aid))) {
                for (const aid of aliasIds) {
                  if (aid !== rawSrv.id) userEditedIdsRef.current.delete(aid);
                }
                userEditedIdsRef.current.add(rawSrv.id);
              }
              if (isPublishedDirtyItem(rawSrv)) {
                serverDirtyIds.add(rawSrv.id);
              } else if (!userEditedIdsRef.current.has(rawSrv.id)) {
                serverCleanIds.add(rawSrv.id);
              }
            }
          }
          if (serverIds.size > 0) {
            for (const id of serverIds) syncedServerIdsRef.current.add(id);
            setSyncedServerIds((prev) => {
              const next = new Set(prev);
              for (const id of serverIds) next.add(id);
              return next;
            });
          }
          if (Object.keys(initialServerSavedAt).length > 0) {
            setLastServerSavedAtById((prev) => ({ ...prev, ...initialServerSavedAt }));
          }
          if (serverDirtyIds.size > 0 || serverCleanIds.size > 0) {
            setDirtySentIds((prev) => {
              const next = new Set(prev);
              for (const id of serverCleanIds) next.delete(id);
              for (const id of serverDirtyIds) next.add(id);
              return next;
            });
          }

          setItems((prev) => {
            const activeFreshItem =
              initialFreshParamRef.current || userInteractedRef.current
                ? prev.find((p) => p.id === resolvedActiveIdRef.current)
                : undefined;
            const rawLocalBase =
              scopedItemsForResolvedUser !== null
                ? [
                    ...(activeFreshItem &&
                    !scopedItemsForResolvedUser.some((s) => s.id === activeFreshItem.id)
                      ? [activeFreshItem]
                      : []),
                    ...scopedItemsForResolvedUser.map((it) => hydrateDealCardItem(it)),
                  ]
                : prev;
            const safePrev = rawLocalBase.filter(
              (loc) => !(loc.ownerUserId && resolvedUid && loc.ownerUserId !== resolvedUid)
            );
            const localMap = new Map<string, HydratedDealCardItem>();
            for (const loc of safePrev as HydratedDealCardItem[]) {
              for (const aid of getDealCardAliasIds(loc)) {
                const existing = localMap.get(aid);
                if (
                  !existing ||
                  (UUID_RE.test(loc.id) && !UUID_RE.test(existing.id)) ||
                  (loc.card4?.card4_version || 1) > (existing.card4?.card4_version || 1)
                ) {
                  localMap.set(aid, loc);
                }
              }
            }
            const mergedServer: BuildingListItem[] = (data.dealcards as HydratedDealCardItem[])
              .filter(
                (rawSrv) =>
                  !getDealCardAliasIds(rawSrv).some((aid) =>
                    inFlightDeletedIdsRef.current.has(aid)
                  )
              )
              .map(
              (rawSrv: HydratedDealCardItem) => {
                const srvHydrated = hydrateDealCardItem(rawSrv) as HydratedDealCardItem;
                const srv: HydratedDealCardItem = resolvedUid
                  ? { ...srvHydrated, ownerUserId: resolvedUid }
                  : srvHydrated;
                const srvAliases = getDealCardAliasIds(srv);
                let local = localMap.get(srv.id);
                if (!local) {
                  for (const aid of srvAliases) {
                    const candidate = localMap.get(aid);
                    if (candidate) {
                      local = candidate;
                      break;
                    }
                  }
                }
                const rawSrvStatus = String(srv.status || "");
                const effectiveStatus =
                  rawSrvStatus === "sent" ||
                  rawSrvStatus === "published" ||
                  local?.status === "sent"
                    ? ("sent" as const)
                    : srv.status;
                if (
                  local &&
                  (userEditedIdsRef.current.has(srv.id) ||
                    (local.card4.card4_version || 1) > (srv.card4.card4_version || 1))
                ) {
                  const resolvedLegacyId =
                    srv.legacyId ??
                    local.legacyId ??
                    (local.id && local.id !== srv.id ? local.id : undefined);
                  const resolvedUpdatedAtIso =
                    (isValidIsoTimestamp(local.updatedAtIso) ? local.updatedAtIso : undefined) ??
                    (isValidIsoTimestamp(local.updatedAt) ? local.updatedAt : undefined) ??
                    (isValidIsoTimestamp(srv.updatedAtIso) ? srv.updatedAtIso : undefined) ??
                    (isValidIsoTimestamp(srv.updatedAt) ? srv.updatedAt : undefined);
                  return {
                    ...srv,
                    ...local,
                    id: srv.id,
                    ...(srv.canonicalId ? { canonicalId: srv.canonicalId } : {}),
                    ...(srv.buildingId ? { buildingId: srv.buildingId } : {}),
                    ...(resolvedLegacyId ? { legacyId: resolvedLegacyId } : {}),
                    ...(resolvedUid ? { ownerUserId: resolvedUid } : {}),
                    hasUnpublishedEdits: Boolean(
                      local.hasUnpublishedEdits ?? srv.hasUnpublishedEdits ?? (effectiveStatus === "sent")
                    ),
                    updatedAt: resolvedUpdatedAtIso ?? local.updatedAt ?? srv.updatedAt,
                    ...(resolvedUpdatedAtIso ? { updatedAtIso: resolvedUpdatedAtIso } : {}),
                    memoText: local.memoText ?? srv.memoText,
                    pairedMemoId: local.pairedMemoId ?? srv.pairedMemoId,
                    generationSource:
                      local.generationSource ??
                      srv.generationSource ??
                      classifyDealCardOriginGroup(srv),
                    status: effectiveStatus,
                  } as BuildingListItem;
                }
                const resolvedUpdatedAtIso =
                  (isValidIsoTimestamp(srv.updatedAtIso) ? srv.updatedAtIso : undefined) ??
                  (isValidIsoTimestamp(srv.updatedAt) ? srv.updatedAt : undefined) ??
                  (isValidIsoTimestamp(local?.updatedAtIso) ? local?.updatedAtIso : undefined) ??
                  (isValidIsoTimestamp(local?.updatedAt) ? local?.updatedAt : undefined);
                return {
                  ...srv,
                  hasUnpublishedEdits: Boolean(srv.hasUnpublishedEdits),
                  updatedAt: resolvedUpdatedAtIso ?? srv.updatedAt,
                  ...(resolvedUpdatedAtIso ? { updatedAtIso: resolvedUpdatedAtIso } : {}),
                  memoText: srv.memoText ?? local?.memoText,
                  pairedMemoId: srv.pairedMemoId ?? local?.pairedMemoId,
                  generationSource:
                    srv.generationSource ??
                    local?.generationSource ??
                    classifyDealCardOriginGroup(srv),
                  awaitingMemoGeneration: false,
                  status: effectiveStatus,
                } as BuildingListItem;
              }
            );

            const unsyncedLocals = safePrev.filter((loc) => {
              const locAliases = getDealCardAliasIds(loc as HydratedDealCardItem);
              if (loc.ownerUserId && resolvedUid && loc.ownerUserId !== resolvedUid) return false;
              if (locAliases.some((aid) => inFlightDeletedIdsRef.current.has(aid))) return false;
              if (locAliases.some((aid) => serverIds.has(aid))) return false;
              if (
                isServerBackedDealCardItem(loc as HydratedDealCardItem) &&
                !locAliases.some((aid) => userEditedIdsRef.current.has(aid))
              ) {
                return false;
              }
              return (
                !INITIAL_IDS.has(loc.id) ||
                userEditedIdsRef.current.has(loc.id) ||
                (userInteractedRef.current && loc.id === resolvedActiveIdRef.current) ||
                (loc.card4.card4_version || 1) > 1
              );
            });

            const finalMerged = sortDealCardsNewestFirst([...unsyncedLocals, ...mergedServer]);
            if (finalMerged.length > 0) {
              itemsRef.current = finalMerged;
              persistItems(finalMerged, resolvedUid);
              if (!initialMemoIdParamRef.current) {
                const rawPreferred = userInteractedRef.current
                  ? resolvedActiveIdRef.current
                  : initQueryId;
                const mappedPreferred = rawPreferred
                  ? serverAliasToCanonical.get(rawPreferred) ?? rawPreferred
                  : null;
                const preferredId = rawPreferred
                  ? mappedPreferred && finalMerged.some((m) => m.id === mappedPreferred)
                    ? mappedPreferred
                    : null
                  : pickNewestDealCard(finalMerged)?.id ?? null;
                const targetItem = preferredId
                  ? finalMerged.find((m) => m.id === preferredId) ?? null
                  : null;
                if (targetItem) {
                  if (!userInteractedRef.current || mappedPreferred !== rawPreferred) {
                    resolvedActiveIdRef.current = targetItem.id;
                    setSelectedId(targetItem.id);
                  }
                  if (!userEditedIdsRef.current.has(targetItem.id)) {
                    setCurrentCard4(targetItem.card4);
                    setSyncedBuildingId(targetItem.id);
                    const cleanTargetCard4 = targetItem.card4;
                    queueMicrotask(() => {
                      if (!autosaveRef.current.dirty && autosaveRef.current.status !== "saving") {
                        autosaveActionsRef.current.markClean(cleanTargetCard4);
                      }
                    });
                  }
                } else if (rawPreferred && !userInteractedRef.current) {
                  resolvedActiveIdRef.current = null;
                  setSelectedId(null);
                  setCurrentCard4(EMPTY_CARD4);
                  setSyncedBuildingId("");
                }
              }
              return finalMerged;
            }

            const emptyFallback =
              allowInitialDemoSeed() &&
              !userInteractedRef.current &&
              inFlightDeletedIdsRef.current.size === 0
                ? sortDealCardsNewestFirst(INITIAL_BUILDINGS.map((it) => hydrateDealCardItem(it)))
                : [];
            itemsRef.current = emptyFallback;
            persistItems(emptyFallback, resolvedUid);
            const newestEmpty =
              initQueryId || initMemoQueryId ? null : pickNewestDealCard(emptyFallback);
            if (newestEmpty) {
              setSelectedId(newestEmpty.id);
              setCurrentCard4(newestEmpty.card4);
              setSyncedBuildingId(newestEmpty.id);
            } else {
              resolvedActiveIdRef.current = null;
              setSelectedId(null);
              setCurrentCard4(EMPTY_CARD4);
              setSyncedBuildingId("");
            }
            return emptyFallback;
          });
        } else if (scopedItemsForResolvedUser !== null) {
          const emptyFallback = allowInitialDemoSeed()
            ? sortDealCardsNewestFirst(INITIAL_BUILDINGS.map((it) => hydrateDealCardItem(it)))
            : [];
          const hydratedScoped = scopedItemsForResolvedUser.map((it) =>
            hydrateDealCardItem(it)
          );
          const nextItems = sortDealCardsNewestFirst(
            hydratedScoped.length > 0 ? hydratedScoped : emptyFallback
          );
          itemsRef.current = nextItems;
          setItems(nextItems);
          const newestScoped =
            initQueryId || initMemoQueryId ? null : pickNewestDealCard(nextItems);
          if (newestScoped && !userInteractedRef.current) {
            setSelectedId(newestScoped.id);
            setCurrentCard4(newestScoped.card4);
            setSyncedBuildingId(newestScoped.id);
          } else if (nextItems.length === 0 && !userInteractedRef.current) {
            setSelectedId(null);
            setCurrentCard4(EMPTY_CARD4);
            setSyncedBuildingId("");
          }
        }
      })
      .catch(() => {
        // Offline or test environment fallback
      })
      .finally(() => {
        setIsHydrated(true);
      });
  }, [persistItems, persistUnconvertedMemos]);

  // 외부 URL 쿼리(?buildingId=) 변경 동기화 및 존재하지 않는 ID 정규화 (DC-01)
  useEffect(() => {
    if (selectedMemoOnly) return;
    if (!buildingIdParam) {
      if (pendingRouteQueryIdRef.current) return;
      lastSyncedQueryIdRef.current = null;
      return;
    }
    if (pendingRouteQueryIdRef.current) {
      if (buildingIdParam === pendingRouteQueryIdRef.current) {
        pendingRouteQueryIdRef.current = null;
        lastSyncedQueryIdRef.current = buildingIdParam;
        return;
      }
      if (buildingIdParam === lastSyncedQueryIdRef.current || lastSyncedQueryIdRef.current === null) {
        lastSyncedQueryIdRef.current = buildingIdParam;
        return;
      }
      pendingRouteQueryIdRef.current = null;
    }
    if (buildingIdParam === lastSyncedQueryIdRef.current) {
      return;
    }
    const matched = items.find((it) =>
      getDealCardAliasIds(it as HydratedDealCardItem).includes(buildingIdParam)
    );
    if (matched) {
      lastSyncedQueryIdRef.current = matched.id;
      setSelectedId(matched.id);
      if (matched.id !== buildingIdParam) {
        pendingRouteQueryIdRef.current = matched.id;
        router.replace(
          `/broker/w/dealcards?buildingId=${encodeURIComponent(matched.id)}&tab=editor`
        );
      }
      return;
    }
    if (isHydrated) {
      lastSyncedQueryIdRef.current = buildingIdParam;
      if (!userInteractedRef.current) {
        resolvedActiveIdRef.current = null;
        setSelectedId(null);
      }
    }
  }, [buildingIdParam, items, activeItem, isHydrated, router, selectedMemoOnly]);

  const promoteLegacyDealCardId = useCallback(
    (
      oldId: string,
      canonicalUuid: string,
      opts?: { savedSnapshot?: Card4Data; replaceUrl?: boolean }
    ): string => {
      if (!oldId || !canonicalUuid || oldId === canonicalUuid || !UUID_RE.test(canonicalUuid)) {
        return oldId || canonicalUuid;
      }
      if (
        inFlightDeletedIdsRef.current.has(oldId) ||
        inFlightDeletedIdsRef.current.has(canonicalUuid)
      ) {
        return oldId;
      }

      autosaveActionsRef.current.cancelPending(oldId);

      if (
        serverVersionByIdRef.current.has(oldId) &&
        !serverVersionByIdRef.current.has(canonicalUuid)
      ) {
        serverVersionByIdRef.current.set(canonicalUuid, serverVersionByIdRef.current.get(oldId)!);
      }
      serverVersionByIdRef.current.delete(oldId);

      if (userEditedIdsRef.current.has(oldId)) {
        userEditedIdsRef.current.delete(oldId);
        userEditedIdsRef.current.add(canonicalUuid);
      }
      canonicalPromotionAttemptedRef.current.delete(oldId);

      setSyncedServerIds((prev) => {
        const next = new Set(prev);
        next.delete(oldId);
        next.add(canonicalUuid);
        return next;
      });
      setDirtySentIds((prev) => {
        if (!prev.has(oldId)) return prev;
        const next = new Set(prev);
        next.delete(oldId);
        next.add(canonicalUuid);
        return next;
      });

      const applyPromotionToList = (prev: BuildingListItem[]): BuildingListItem[] => {
        const typedPrev = prev as HydratedDealCardItem[];
        const oldEntry = typedPrev.find((it) => it.id === oldId);
        const existingCanonical = typedPrev.find((it) => it.id === canonicalUuid);
        if (!oldEntry && !existingCanonical) return prev;
        const nextList: BuildingListItem[] = [];
        let insertedCanonical = false;
        for (const it of typedPrev) {
          if (it.id === oldId || it.id === canonicalUuid) {
            if (!insertedCanonical) {
              const source = it.id === oldId ? it : oldEntry ?? it;
              const promoted: HydratedDealCardItem = {
                ...existingCanonical,
                ...source,
                id: canonicalUuid,
                canonicalId: canonicalUuid,
                buildingId: canonicalUuid,
                legacyId: source.legacyId ?? existingCanonical?.legacyId ?? oldId,
              };
              nextList.push(promoted as BuildingListItem);
              insertedCanonical = true;
            }
          } else {
            nextList.push(it);
          }
        }
        return nextList;
      };

      const nextSyncList = applyPromotionToList(itemsRef.current);
      itemsRef.current = nextSyncList;
      persistItems(nextSyncList);
      setItems((prev) => {
        const next = applyPromotionToList(prev);
        itemsRef.current = next;
        persistItems(next);
        return next;
      });

      try {
        const activeUid = currentUserIdRef.current;
        const imParsed = readScopedWorkspaceJson<Record<string, unknown>[]>(
          "credeal-w-im-v4",
          activeUid,
          []
        );
        if (Array.isArray(imParsed) && imParsed.length > 0) {
          let changed = false;
          const nextIm = imParsed.map((it) => {
            if (it.buildingId === oldId || it.id === oldId) {
              changed = true;
              return {
                ...it,
                ...(it.id === oldId ? { id: canonicalUuid } : {}),
                buildingId: canonicalUuid,
                legacyBuildingId:
                  typeof it.legacyBuildingId === "string" && it.legacyBuildingId
                    ? it.legacyBuildingId
                    : oldId,
                isDirty: false,
              };
            }
            return it;
          });
          if (changed) {
            writeScopedWorkspaceJson("credeal-w-im-v4", activeUid, nextIm);
          }
        }
      } catch {
        // ignore storage errors
      }

      if (resolvedActiveIdRef.current === oldId) {
        resolvedActiveIdRef.current = canonicalUuid;
      }
      setSelectedId((prev) => (prev === oldId ? canonicalUuid : prev));
      setSyncedBuildingId((prev) => (prev === oldId ? canonicalUuid : prev));

      const urlQueryId =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("buildingId")
          : null;
      const shouldReplaceUrl =
        opts?.replaceUrl ??
        (buildingIdParamRef.current === oldId ||
          pendingRouteQueryIdRef.current === oldId ||
          lastSyncedQueryIdRef.current === oldId ||
          urlQueryId === oldId);
      if (shouldReplaceUrl) {
        pendingRouteQueryIdRef.current = canonicalUuid;
        router.replace(
          `/broker/w/dealcards?buildingId=${encodeURIComponent(canonicalUuid)}&tab=editor`
        );
      }

      if (opts?.savedSnapshot) {
        const savedJson = JSON.stringify(opts.savedSnapshot);
        setTimeout(() => {
          if (
            resolvedActiveIdRef.current === canonicalUuid &&
            JSON.stringify(currentCard4Ref.current) === savedJson
          ) {
            autosaveActionsRef.current.markClean();
          }
        }, 0);
      }

      return canonicalUuid;
    },
    [persistItems, router]
  );

  const performServerSave = useCallback(
    async ({
      id,
      data: payloadCard4,
      expectedVersion,
      keepalive = false,
    }: {
      id: string;
      data: Card4Data;
      expectedVersion?: number | string | null;
      keepalive?: boolean;
    }) => {
      if (!id) throw new Error("Missing buildingId");
      if (inFlightDeletedIdsRef.current.has(id)) {
        return { version: payloadCard4.card4_version ?? 1 };
      }
      const matchedItem = itemsRef.current.find((it) => it.id === id);
      if (
        matchedItem?.awaitingMemoGeneration &&
        !payloadCard4.region?.trim() &&
        !payloadCard4.use?.trim() &&
        !payloadCard4.priceBand?.trim()
      ) {
        return { version: payloadCard4.card4_version ?? 1 };
      }

      // 클라이언트 사전 검증: 단일 가격/식별자 위반 상태에서 백그라운드 자동 저장 422 폭주 방지
      if (payloadCard4.priceBand?.trim()) {
        const preBandCheck = validateBlindPriceBand(payloadCard4.priceBand);
        if (!preBandCheck.valid) {
          throw Object.assign(
            new Error(preBandCheck.reason || "블라인드 가격 구간 형식을 확인해 주세요."),
            { status: 422, code: "BLIND_PRICE_BAND_INVALID", skippedNetwork: true }
          );
        }
      }
      const preBlindCheck = validateBlindPoints(
        [
          ...(Array.isArray(payloadCard4.points) ? payloadCard4.points : []),
          payloadCard4.region || "",
          payloadCard4.use || "",
          payloadCard4.headline || "",
          payloadCard4.area || "",
        ],
        { region: payloadCard4.region, assetType: payloadCard4.use }
      );
      if (!preBlindCheck.isValid) {
        throw Object.assign(
          new Error(
            preBlindCheck.violations[0]?.reason ||
              "건물 위치가 드러날 수 있는 표현이 포함되어 있습니다."
          ),
          { status: 422, code: "BLIND_POINTS_INVALID", skippedNetwork: true }
        );
      }

      const effectiveExpectedVersion =
        typeof expectedVersion === "number"
          ? expectedVersion
          : serverVersionByIdRef.current.get(id);

      const sendSavePatch = (ver?: number) =>
        fetch("/api/broker/workspace/summary", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          ...(keepalive ? { keepalive: true } : {}),
          body: JSON.stringify({
            action: "upsert",
            buildingId: id,
            card4: payloadCard4,
            ...(typeof ver === "number" ? { expectedVersion: ver } : {}),
            ...(matchedItem?.memoText !== undefined ? { memoText: matchedItem.memoText } : {}),
            ...(matchedItem?.pairedMemoId ? { pairedMemoId: matchedItem.pairedMemoId } : {}),
            ...(matchedItem?.generationSource
              ? { generationSource: matchedItem.generationSource }
              : {}),
            ...(matchedItem?.managementName !== undefined
              ? { managementName: matchedItem.managementName }
              : {}),
            ...(matchedItem?.internalCode !== undefined
              ? { internalCode: matchedItem.internalCode }
              : {}),
            ...(matchedItem?.exactAddress !== undefined
              ? { exactAddress: matchedItem.exactAddress }
              : {}),
            ...(matchedItem?.pnu !== undefined ? { pnu: matchedItem.pnu } : {}),
          }),
        });

      let res = await sendSavePatch(effectiveExpectedVersion);
      if (res.status === 409) {
        const retryBody = await res.clone().json().catch(() => null);
        const latestVer =
          typeof retryBody?.currentVersion === "number" ? retryBody.currentVersion : undefined;
        if (latestVer !== undefined && latestVer !== effectiveExpectedVersion) {
          serverVersionByIdRef.current.set(id, latestVer);
          res = await sendSavePatch(latestVer);
        }
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        if (res.status === 409) {
          setConflictRecovery({
            cardId: id,
            serverVersion:
              typeof errBody?.currentVersion === "number" ? errBody.currentVersion : undefined,
            localDraft: payloadCard4,
          });
          throw Object.assign(
            new Error(errBody?.error || "다른 화면에서 먼저 수정되어 저장 버전이 다릅니다."),
            { status: 409, serverVersion: errBody?.currentVersion }
          );
        }
        throw new Error(errBody?.error || `Save failed (${res.status})`);
      }
      const data = await res.json().catch(() => null);
      const savedVersion =
        typeof data?.version === "number"
          ? data.version
          : typeof data?.card4?.card4_version === "number"
          ? data.card4.card4_version
          : undefined;
      const promotedUuid = !UUID_RE.test(id) ? extractCanonicalUuid(data, id) : null;
      const effectiveId = promotedUuid || id;
      if (
        inFlightDeletedIdsRef.current.has(id) ||
        inFlightDeletedIdsRef.current.has(effectiveId)
      ) {
        inFlightDeletedIdsRef.current.add(effectiveId);
        void fetch("/api/broker/workspace/summary", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "delete", buildingId: effectiveId }),
        }).catch((err) => {
          console.warn("[dealcards] 삭제 후처리 동기화 실패:", err);
        });
        return { version: savedVersion ?? payloadCard4.card4_version ?? 1 };
      }
      if (savedVersion !== undefined) {
        serverVersionByIdRef.current.set(effectiveId, savedVersion);
      }
      setConflictRecovery((prev) =>
        prev && (prev.cardId === id || prev.cardId === effectiveId) ? null : prev
      );
      setSaveNavError(null);
      const serverUpdatedAt =
        typeof data?.updatedAt === "string" && isValidIsoTimestamp(data.updatedAt)
          ? data.updatedAt
          : undefined;
      if (serverUpdatedAt) {
        setLastServerSavedAtById((prev) => ({
          ...prev,
          [effectiveId]: serverUpdatedAt,
        }));
      } else if (!data?.deduplicated) {
        const fallbackNow = new Date().toISOString();
        setLastServerSavedAtById((prev) => ({
          ...prev,
          [effectiveId]: fallbackNow,
        }));
      }
      if (
        !data?.deduplicated &&
        (savedVersion !== undefined || serverUpdatedAt !== undefined || typeof data?.hasUnpublishedEdits === "boolean")
      ) {
        setItems((prev) => {
          const next = prev.map((it) =>
            it.id === effectiveId || it.id === id
              ? ({
                  ...it,
                  ...(savedVersion !== undefined ? { version: savedVersion } : {}),
                  ...(serverUpdatedAt ? { updatedAt: serverUpdatedAt, updatedAtIso: serverUpdatedAt } : {}),
                  ...(typeof data?.hasUnpublishedEdits === "boolean"
                    ? { hasUnpublishedEdits: data.hasUnpublishedEdits }
                    : {}),
                } as BuildingListItem)
              : it
          );
          itemsRef.current = next;
          return next;
        });
      }
      if (promotedUuid) {
        promoteLegacyDealCardId(id, promotedUuid, { savedSnapshot: payloadCard4 });
      } else {
        markServerSynced(id);
      }
      try {
        const activeUid = currentUserIdRef.current;
        const imParsed = readScopedWorkspaceJson<Record<string, unknown>[]>(
          "credeal-w-im-v4",
          activeUid,
          []
        );
        if (Array.isArray(imParsed) && imParsed.length > 0) {
          const nextIm = imParsed.map((it) =>
            it.buildingId === effectiveId ||
            it.id === effectiveId ||
            it.buildingId === id ||
            it.id === id
              ? { ...it, isDirty: false }
              : it
          );
          writeScopedWorkspaceJson("credeal-w-im-v4", activeUid, nextIm);
        }
      } catch {
        // ignore storage errors
      }
      return {
        version: savedVersion ?? payloadCard4.card4_version ?? 1,
      };
    },
    [markServerSynced, promoteLegacyDealCardId]
  );

  const activeExpectedServerVersion = resolvedActiveId
    ? (serverVersionByIdRef.current.get(resolvedActiveId) ?? null)
    : null;

  const autosave = useWorkspaceAutosave<Card4Data>({
    id: selectedMemoOnly || isTargetMissing ? null : resolvedActiveId,
    ready: isHydrated && !isTargetMissing && !activeItem?.awaitingMemoGeneration,
    data: effectiveCard4,
    expectedVersion: activeExpectedServerVersion,
    debounceMs: 900,
    onSave: performServerSave,
    onConflict: () => {
      showUndoToast({
        message: "다른 곳에서 먼저 저장된 최신 내용이 있어요. 상단 동기화 또는 새로고침을 눌러 주세요.",
        variant: "destructive",
      });
    },
  });
  const autosaveRef = useRef(autosave);
  autosaveActionsRef.current = {
    cancelPending: (key?: string) =>
      (autosave as { cancelPending?: (k?: string) => void }).cancelPending?.(key),
    markClean: (overrideCleanData?: Card4Data) => autosave.markClean(overrideCleanData),
  };
  useEffect(() => {
    autosaveRef.current = autosave;
    autosaveActionsRef.current = {
      cancelPending: (key?: string) =>
        (autosave as { cancelPending?: (k?: string) => void }).cancelPending?.(key),
      markClean: (overrideCleanData?: Card4Data) => autosave.markClean(overrideCleanData),
    };
  });

  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const manualSyncBusyRef = useRef(false);
  const lastAutoSyncPullAtRef = useRef(0);
  const inFlightDeletedIdsRef = useRef<Set<string>>(new Set());

  const handleManualSync = useCallback(
    async (opts?: { silent?: boolean; skipFlush?: boolean }) => {
      if (manualSyncBusyRef.current) return;
      manualSyncBusyRef.current = true;
      if (!opts?.silent) setIsManualSyncing(true);
      try {
        if (autosaveRef.current.dirty && !opts?.skipFlush && !conflictRecoveryRef.current) {
          await autosaveRef.current.flush();
        }
        const res = await fetch("/api/broker/workspace/summary", {
          cache: "no-store",
        });
        if (res.status === 401 || res.status === 403) return;
        if (!res.ok) {
          const msg = "딜카드 목록을 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.";
          setSummaryLoadError(msg);
          if (!opts?.silent) {
            showUndoToast({
              message: msg,
              variant: "destructive",
            });
          }
          return;
        }
        const data = await res.json().catch(() => null);
        if (!data?.ok || !Array.isArray(data.dealcards)) {
          const msg = "딜카드 목록 응답을 확인하지 못했습니다. 다시 불러오기를 눌러 주세요.";
          setSummaryLoadError(msg);
          if (!opts?.silent) {
            showUndoToast({
              message: msg,
              variant: "destructive",
            });
          }
          return;
        }
        setSummaryLoadError(null);

        if (Array.isArray(data.ims)) {
          const nextImMap: Record<string, LinkedImSpecSummary> = {};
          const nextAccountIms: AccountImRecord[] = [];
          for (const rawIm of data.ims as Array<Record<string, unknown>>) {
            const rawId = typeof rawIm?.id === "string" ? rawIm.id.trim() : "";
            const rawBuildingId =
              typeof rawIm?.buildingId === "string" ? rawIm.buildingId.trim() : "";
            const hasVerifiedBld =
              typeof rawIm?.hasVerifiedBuildingId === "boolean"
                ? rawIm.hasVerifiedBuildingId
                : Boolean(rawBuildingId);
            if (rawId || rawBuildingId) {
              nextAccountIms.push({
                id: rawId || rawBuildingId,
                canonicalId:
                  typeof rawIm?.canonicalId === "string" ? rawIm.canonicalId.trim() : null,
                buildingId: rawBuildingId || null,
                hasVerifiedBuildingId: hasVerifiedBld,
                legacyId: typeof rawIm?.legacyId === "string" ? rawIm.legacyId.trim() : null,
                documentId:
                  typeof rawIm?.documentId === "string" ? rawIm.documentId.trim() : null,
                title: typeof rawIm?.title === "string" ? rawIm.title : null,
              });
            }
            const bId = String(rawIm?.buildingId || rawIm?.id || "").trim();
            if (!bId) continue;
            const summary: LinkedImSpecSummary = {
              buildingId: bId,
              ownerId: typeof rawIm.ownerId === "string" ? rawIm.ownerId : null,
              hasVerifiedBuildingId: hasVerifiedBld,
              title: typeof rawIm.title === "string" ? rawIm.title : undefined,
              gfaSqm:
                typeof rawIm.gfaSqm === "number" || typeof rawIm.gfaSqm === "string"
                  ? rawIm.gfaSqm
                  : null,
              landAreaSqm:
                typeof rawIm.landAreaSqm === "number" || typeof rawIm.landAreaSqm === "string"
                  ? rawIm.landAreaSqm
                  : null,
              askingPriceManwon:
                typeof rawIm.askingPriceManwon === "number" ? rawIm.askingPriceManwon : null,
            };
            nextImMap[bId] = summary;
            if (typeof rawIm.canonicalId === "string" && rawIm.canonicalId.trim()) {
              nextImMap[rawIm.canonicalId.trim()] = summary;
            }
          }
          setLinkedImByBuildingId(nextImMap);
          setAccountIms(nextAccountIms);
        }

        const syncResolvedUid =
          extractWorkspaceResponseUserId(data) ??
          (await resolveBrowserBrokerUserId()) ??
          currentUserIdRef.current;
        let switchedDuringSync = false;
        if (syncResolvedUid && syncResolvedUid !== currentUserIdRef.current) {
          syncActiveBrokerSessionStorage(syncResolvedUid);
          resetMemoRuntimeForAccountSwitch();
          currentUserIdRef.current = syncResolvedUid;
          hydratedUserIdRef.current = syncResolvedUid;
          userEditedIdsRef.current.clear();
          serverVersionByIdRef.current.clear();
          syncedServerIdsRef.current.clear();
          setSyncedServerIds(new Set());
          setSelectedMemoOnlyId(null);
          switchedDuringSync = true;
          const nextUserLocalItems = readScopedWorkspaceJson<BuildingListItem[]>(
            DEALCARDS_STORAGE_KEY,
            syncResolvedUid,
            []
          ).filter(
            (it) =>
              !(it?.ownerUserId && it.ownerUserId !== syncResolvedUid)
          );
          itemsRef.current = nextUserLocalItems;
        }

        const uid = currentUserIdRef.current;
        if (Array.isArray(data.unconvertedMemos)) {
          setUnconvertedMemos((prevLocalMemos) => {
            const baseLocal = switchedDuringSync
              ? readScopedWorkspaceJson<Ux02ScopedMemoItem[]>(
                  UNCONVERTED_MEMO_STORAGE_KEY,
                  uid,
                  []
                ).filter((m) => !(m?.ownerUserId && uid && m.ownerUserId !== uid))
              : prevLocalMemos;
            const { mergedMemos, promotedTempToCanonical } =
              mergeServerAndLocalUnconvertedMemos(
                data.unconvertedMemos as UnconvertedMemoItem[],
                baseLocal,
                uid
              );
            unconvertedMemosRef.current = mergedMemos;
            persistUnconvertedMemos(mergedMemos, uid);
            setSelectedMemoOnlyId((prevSel) => {
              if (!prevSel) return prevSel;
              const promotedSel = promotedTempToCanonical.get(prevSel);
              if (promotedSel && mergedMemos.some((m) => m.id === promotedSel)) {
                router.replace(
                  `/broker/w/dealcards?memoId=${encodeURIComponent(promotedSel)}&tab=editor`
                );
                return promotedSel;
              }
              if (switchedDuringSync && !mergedMemos.some((m) => m.id === prevSel)) {
                return null;
              }
              return prevSel;
            });
            return mergedMemos;
          });
        } else if (switchedDuringSync) {
          const nextUserMemos = readScopedWorkspaceJson<Ux02ScopedMemoItem[]>(
            UNCONVERTED_MEMO_STORAGE_KEY,
            uid,
            []
          ).filter((m) => !(m?.ownerUserId && uid && m.ownerUserId !== uid));
          unconvertedMemosRef.current = nextUserMemos;
          setUnconvertedMemos(nextUserMemos);
        }
        const syncServerSavedAt: Record<string, string> = {};
        const serverAliasIds = new Set<string>();
        const serverAliasToCanonical = new Map<string, string>();
        const serverList: HydratedDealCardItem[] = data.dealcards
          .map((rawSrv: HydratedDealCardItem) => {
            const hydrated = hydrateDealCardItem(rawSrv) as HydratedDealCardItem;
            const aliasIds = getDealCardAliasIds(hydrated);
            if (aliasIds.some((aid) => inFlightDeletedIdsRef.current.has(aid))) {
              return null;
            }
            for (const aid of aliasIds) {
              serverAliasIds.add(aid);
              if (hydrated?.id) {
                serverAliasToCanonical.set(aid, hydrated.id);
              }
            }
            if (hydrated?.id) {
              const srvTs =
                (isValidIsoTimestamp(hydrated.updatedAtIso) ? hydrated.updatedAtIso : undefined) ??
                (isValidIsoTimestamp(hydrated.updatedAt) ? hydrated.updatedAt : undefined);
              if (srvTs) {
                syncServerSavedAt[hydrated.id] = srvTs;
              }
              const srvVer =
                typeof (hydrated as { version?: unknown }).version === "number"
                  ? (hydrated as { version: number }).version
                  : hydrated.card4?.card4_version;
              if (typeof srvVer === "number") {
                for (const aid of aliasIds) {
                  if (aid !== hydrated.id) serverVersionByIdRef.current.delete(aid);
                }
                serverVersionByIdRef.current.set(hydrated.id, srvVer);
              }
              if (aliasIds.some((aid) => userEditedIdsRef.current.has(aid))) {
                for (const aid of aliasIds) {
                  if (aid !== hydrated.id) userEditedIdsRef.current.delete(aid);
                }
                userEditedIdsRef.current.add(hydrated.id);
              }
            }
            return uid ? { ...hydrated, ownerUserId: uid } : hydrated;
          })
          .filter((v: HydratedDealCardItem | null): v is HydratedDealCardItem => Boolean(v));
        const mergedNext: BuildingListItem[] = [];
        const localMap = new Map<string, HydratedDealCardItem>();
        for (const loc of itemsRef.current as HydratedDealCardItem[]) {
          for (const aid of getDealCardAliasIds(loc)) {
            const existing = localMap.get(aid);
            if (
              !existing ||
              (UUID_RE.test(loc.id) && !UUID_RE.test(existing.id)) ||
              (loc.card4?.card4_version || 1) > (existing.card4?.card4_version || 1)
            ) {
              localMap.set(aid, loc);
            }
          }
        }
        for (const srv of serverList) {
          const srvAliases = getDealCardAliasIds(srv);
          let loc = localMap.get(srv.id);
          if (!loc) {
            for (const aid of srvAliases) {
              const candidate = localMap.get(aid);
              if (candidate) {
                loc = candidate;
                break;
              }
            }
          }
          const keepLocal = Boolean(
            loc &&
              (loc.card4.card4_version || 1) > (srv.card4.card4_version || 1) &&
              userEditedIdsRef.current.has(srv.id)
          );
          if (keepLocal && loc) {
            const resolvedLegacyId =
              srv.legacyId ?? loc.legacyId ?? (loc.id && loc.id !== srv.id ? loc.id : undefined);
            const resolvedUpdatedAtIso =
              (isValidIsoTimestamp(loc.updatedAtIso) ? loc.updatedAtIso : undefined) ??
              (isValidIsoTimestamp(loc.updatedAt) ? loc.updatedAt : undefined) ??
              (isValidIsoTimestamp(srv.updatedAtIso) ? srv.updatedAtIso : undefined) ??
              (isValidIsoTimestamp(srv.updatedAt) ? srv.updatedAt : undefined);
            mergedNext.push({
              ...srv,
              ...loc,
              id: srv.id,
              ...(srv.canonicalId ? { canonicalId: srv.canonicalId } : {}),
              ...(srv.buildingId ? { buildingId: srv.buildingId } : {}),
              ...(resolvedLegacyId ? { legacyId: resolvedLegacyId } : {}),
              updatedAt: resolvedUpdatedAtIso ?? loc.updatedAt ?? srv.updatedAt,
              ...(resolvedUpdatedAtIso ? { updatedAtIso: resolvedUpdatedAtIso } : {}),
            } as BuildingListItem);
          } else {
            mergedNext.push(srv as BuildingListItem);
          }
        }
        for (const loc of itemsRef.current as HydratedDealCardItem[]) {
          const aliases = getDealCardAliasIds(loc);
          if (aliases.some((aid) => inFlightDeletedIdsRef.current.has(aid))) continue;
          if (aliases.some((aid) => serverAliasIds.has(aid))) continue;
          if (INITIAL_IDS.has(loc.id)) continue;
          if (
            isServerBackedDealCardItem(loc) &&
            !aliases.some((aid) => userEditedIdsRef.current.has(aid))
          ) {
            continue;
          }
          mergedNext.push(loc);
        }
        if (mergedNext.length > 0) {
          const sortedMergedNext = sortDealCardsNewestFirst(mergedNext);
          setDirtySentIds((prev) => {
            const next = new Set(prev);
            for (const item of sortedMergedNext) {
              if (isPublishedDirtyItem(item)) {
                next.add(item.id);
              } else if (!userEditedIdsRef.current.has(item.id)) {
                next.delete(item.id);
              }
            }
            return next;
          });
          itemsRef.current = sortedMergedNext;
          setItems(sortedMergedNext);
          persistItems(sortedMergedNext, uid);
          const curActiveId = resolvedActiveIdRef.current;
          const promotedActiveId = curActiveId
            ? serverAliasToCanonical.get(curActiveId) ?? curActiveId
            : null;
          if (curActiveId && promotedActiveId && promotedActiveId !== curActiveId) {
            resolvedActiveIdRef.current = promotedActiveId;
            setSelectedId(promotedActiveId);
            setSyncedBuildingId(promotedActiveId);
          }
          if (Object.keys(syncServerSavedAt).length > 0) {
            setLastServerSavedAtById((prev) => ({ ...prev, ...syncServerSavedAt }));
          }
          if ((!autosaveRef.current.dirty && autosaveRef.current.status !== "saving") || opts?.skipFlush) {
            const targetSyncedId = promotedActiveId || resolvedActiveIdRef.current;
            const matched = targetSyncedId
              ? sortedMergedNext.find((m) => m.id === targetSyncedId)
              : undefined;
            if (matched) {
              if (opts?.skipFlush) {
                userEditedIdsRef.current.delete(matched.id);
              }
              setCurrentCard4(matched.card4);
              setSyncedBuildingId(matched.id);
              autosaveActionsRef.current.markClean(matched.card4);
            }
          }
        } else if (!allowInitialDemoSeed() || userInteractedRef.current || inFlightDeletedIdsRef.current.size > 0) {
          itemsRef.current = [];
          setItems([]);
          persistItems([], uid);
          resolvedActiveIdRef.current = null;
          setSelectedId(null);
          setCurrentCard4(EMPTY_CARD4);
          setSyncedBuildingId("");
        }
      } catch {
        if (!opts?.silent) {
          showUndoToast({
            message: "네트워크 오류로 서버 동기화에 실패했습니다. 연결을 확인해 주세요.",
            variant: "destructive",
          });
        }
      } finally {
        manualSyncBusyRef.current = false;
        setIsManualSyncing(false);
      }
    },
    [
      mergeServerAndLocalUnconvertedMemos,
      persistItems,
      persistUnconvertedMemos,
      resetMemoRuntimeForAccountSwitch,
      router,
      showUndoToast,
    ]
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (/jsdom/i.test(navigator.userAgent || "")) return;
    const pullIfIdle = () => {
      if (document.visibilityState === "hidden") return;
      if (autosaveRef.current.dirty) return;
      const nowMs = Date.now();
      if (nowMs - lastAutoSyncPullAtRef.current < 2500) return;
      lastAutoSyncPullAtRef.current = nowMs;
      void handleManualSync({ silent: true });
    };
    const handleStorage = (ev: StorageEvent) => {
      if (!ev.key || !ev.key.startsWith(DEALCARDS_STORAGE_KEY)) return;
      void handleManualSync({ silent: true });
    };
    document.addEventListener("visibilitychange", pullIfIdle);
    window.addEventListener("focus", pullIfIdle);
    window.addEventListener("storage", handleStorage);
    return () => {
      document.removeEventListener("visibilitychange", pullIfIdle);
      window.removeEventListener("focus", pullIfIdle);
      window.removeEventListener("storage", handleStorage);
    };
  }, [handleManualSync]);

  useEffect(() => {
    if (!resolvedActiveId) return;
    if (syncedBuildingId !== resolvedActiveId) {
      const latest = itemsRef.current.find((it) => it.id === resolvedActiveId);
      if (latest) {
        setCurrentCard4(latest.card4);
        setSyncedBuildingId(latest.id);
      }
    }
  }, [resolvedActiveId, syncedBuildingId]);

  useEffect(() => {
    return () => {
      if (memoSaveTimerRef.current) {
        clearTimeout(memoSaveTimerRef.current);
      }
      clearMemoConfirmTimers();
    };
  }, [clearMemoConfirmTimers]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const handleBeforeUnload = (ev: BeforeUnloadEvent) => {
      if (!shouldGuardUnsavedMemoDeparture()) return;
      ev.preventDefault();
      ev.returnValue = "";
    };
    const handleAccountStorageSwitch = (ev: StorageEvent) => {
      if (ev.key !== LAST_ACTIVE_USER_KEY) return;
      const nextUid = normalizeWorkspaceUserId(ev.newValue);
      if (nextUid === normalizeWorkspaceUserId(currentUserIdRef.current)) return;
      resetMemoRuntimeForAccountSwitch();
      currentUserIdRef.current = nextUid;
      hydratedUserIdRef.current = nextUid;
      userEditedIdsRef.current.clear();
      serverVersionByIdRef.current.clear();
      const nextMemos = readScopedWorkspaceJson<Ux02ScopedMemoItem[]>(
        UNCONVERTED_MEMO_STORAGE_KEY,
        nextUid,
        []
      ).filter((m) => !(m?.ownerUserId && nextUid && m.ownerUserId !== nextUid));
      unconvertedMemosRef.current = nextMemos;
      setUnconvertedMemos(nextMemos);
      setSelectedMemoOnlyId(null);
      const nextItems = readScopedWorkspaceJson<BuildingListItem[]>(
        DEALCARDS_STORAGE_KEY,
        nextUid,
        []
      ).filter((it) => !(it?.ownerUserId && nextUid && it.ownerUserId !== nextUid));
      itemsRef.current = nextItems;
      setItems(nextItems);
    };
    const handleCaptureNavClick = (ev: MouseEvent) => {
      if (ev.defaultPrevented) return;
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
      const targetEl = ev.target instanceof Element ? ev.target : null;
      if (!targetEl) return;
      if (targetEl.closest('[data-testid="memo-unsaved-departure-guard"]')) return;

      const mobileListBtn = targetEl.closest<HTMLButtonElement>(
        '[data-testid="ws-mobile-tab-list"]'
      );
      if (mobileListBtn && shouldGuardUnsavedMemoDeparture()) {
        const runtime = activeMemoRuntimeRef.current;
        const deviceDefinitelyFailed = Boolean(runtime && !runtime.deviceSaved);
        if (deviceDefinitelyFailed) {
          ev.preventDefault();
          ev.stopPropagation();
          setPendingMemoDeparture({
            label: "목록으로 이동",
            proceed: () => {
              mobileListBtn.click();
            },
          });
          return;
        }
      }

      const anchor = targetEl.closest<HTMLAnchorElement>("a[href]");
      if (!anchor) return;
      if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const rawHref = anchor.getAttribute("href") || "";
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("javascript:")) return;
      if (!shouldGuardUnsavedMemoDeparture()) return;
      ev.preventDefault();
      ev.stopPropagation();
      setPendingMemoDeparture({
        label: "다른 화면으로 이동",
        proceed: () => {
          router.push(rawHref);
        },
      });
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("storage", handleAccountStorageSwitch);
    document.addEventListener("click", handleCaptureNavClick, true);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("storage", handleAccountStorageSwitch);
      document.removeEventListener("click", handleCaptureNavClick, true);
    };
  }, [resetMemoRuntimeForAccountSwitch, router, shouldGuardUnsavedMemoDeparture]);

  const handleCardChangeFor = useCallback(
    (
      targetId: string,
      updated: Card4Data,
      pairingOverride?: {
        memoText?: string;
        pairedMemoId?: string;
        generationSource?: DealCardGenerationSource;
        awaitingMemoGeneration?: boolean;
      }
    ): Card4Data | undefined => {
      if (!targetId) return undefined;
      const existingItem = itemsRef.current.find(
        (it) =>
          it.id === targetId ||
          (it as HydratedDealCardItem).legacyId === targetId ||
          (it as HydratedDealCardItem).canonicalId === targetId
      );
      const effectiveTargetId = existingItem?.id || targetId;
      userEditedIdsRef.current.add(effectiveTargetId);
      if (existingItem?.status === "sent") {
        setDirtySentIds((prev) => {
          if (prev.has(effectiveTargetId)) return prev;
          const next = new Set(prev);
          next.add(effectiveTargetId);
          return next;
        });
      }
      const effectiveGenSource =
        pairingOverride?.generationSource !== undefined
          ? pairingOverride.generationSource
          : existingItem?.generationSource ?? existingItem?.card4?.generationSource;
      const effectivePairedMemoId =
        pairingOverride?.pairedMemoId !== undefined
          ? pairingOverride.pairedMemoId
          : existingItem?.pairedMemoId ?? existingItem?.card4?.pairedMemoId;

      const nextVersion =
        Math.max(updated.card4_version || 1, existingItem?.card4?.card4_version || 1) + 1;
      const withMeta: Card4Data = {
        ...updated,
        generationSource: effectiveGenSource,
        ...(effectivePairedMemoId ? { pairedMemoId: effectivePairedMemoId } : {}),
        card4_version: nextVersion,
      };
      if (!effectiveGenSource) {
        delete withMeta.generationSource;
      }

      if (effectiveTargetId === resolvedActiveIdRef.current) {
        setCurrentCard4(withMeta);
        setSyncedBuildingId(effectiveTargetId);
        currentCard4Ref.current = withMeta;
      }

      const activeUid = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const applyUpdate = (list: BuildingListItem[]): BuildingListItem[] =>
        list.map((it) =>
          it.id === effectiveTargetId ||
          (it as HydratedDealCardItem).legacyId === targetId ||
          (it as HydratedDealCardItem).canonicalId === targetId
            ? ({
                ...it,
                ...(activeUid ? { ownerUserId: activeUid } : {}),
                title: `${withMeta.region} ${withMeta.use}`.trim() || "새 딜카드",
                region: withMeta.region,
                use: withMeta.use,
                priceBand: withMeta.priceBand,
                updatedAt: nowIso,
                updatedAtIso: nowIso,
                hasUnpublishedEdits: it.status === "sent",
                card4: withMeta,
                ...(pairingOverride?.memoText !== undefined
                  ? { memoText: pairingOverride.memoText }
                  : {}),
                ...(pairingOverride?.pairedMemoId !== undefined
                  ? { pairedMemoId: pairingOverride.pairedMemoId }
                  : {}),
                ...(pairingOverride?.generationSource !== undefined
                  ? { generationSource: pairingOverride.generationSource }
                  : {}),
                awaitingMemoGeneration:
                  pairingOverride?.awaitingMemoGeneration !== undefined
                    ? pairingOverride.awaitingMemoGeneration
                    : false,
              } as BuildingListItem)
            : it
        );

      const syncNext = applyUpdate(itemsRef.current);
      itemsRef.current = syncNext;
      persistItems(syncNext, activeUid);

      setItems((prev) => {
        const next = applyUpdate(prev);
        itemsRef.current = next;
        persistItems(next, activeUid);
        return next;
      });

      if (effectiveTargetId !== resolvedActiveIdRef.current) {
        void performServerSave({ id: effectiveTargetId, data: withMeta }).catch((err) => {
          console.warn("[dealcards] 백그라운드 항목 저장 실패:", err);
          setSaveNavError("변경 사항을 서버에 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
        });
      }
      return withMeta;
    },
    [persistItems, performServerSave]
  );

  const handleHeadlineOnlyChangeFor = useCallback(
    (targetId: string, headline: string) => {
      if (!targetId) return;
      const existingItem = itemsRef.current.find(
        (it) =>
          it.id === targetId ||
          (it as HydratedDealCardItem).legacyId === targetId ||
          (it as HydratedDealCardItem).canonicalId === targetId
      );
      const baseCard4 =
        targetId === resolvedActiveIdRef.current
          ? currentCard4Ref.current
          : existingItem?.card4;
      if (!baseCard4) return;
      handleCardChangeFor(targetId, {
        ...baseCard4,
        points: [...baseCard4.points] as [string, string, string],
        headline,
      });
    },
    [handleCardChangeFor]
  );

  const ensureDraftItemForActiveWorkspace = useCallback(
    (opts?: {
      awaitingMemoGeneration?: boolean;
      generationSource?: DealCardGenerationSource;
      memoText?: string;
      card4Override?: Card4Data;
    }): string => {
      if (resolvedActiveIdRef.current) {
        return resolvedActiveIdRef.current;
      }
      const activeUid = currentUserIdRef.current;
      const newId = `bld-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const baseCard4 = opts?.card4Override ?? {
        ...EMPTY_CARD4,
        ...(opts?.generationSource ? { generationSource: opts.generationSource } : {}),
      };
      const nowIso = new Date().toISOString();
      const newItem: BuildingListItem = {
        id: newId,
        ...(activeUid ? { ownerUserId: activeUid } : {}),
        title: baseCard4.headline || "새 딜카드",
        region: baseCard4.region || "",
        use: baseCard4.use || "",
        priceBand: baseCard4.priceBand || "",
        status: "draft",
        updatedAt: nowIso,
        updatedAtIso: nowIso,
        card4: baseCard4,
        ...(opts?.memoText !== undefined ? { memoText: opts.memoText } : {}),
        ...(opts?.generationSource ? { generationSource: opts.generationSource } : {}),
        awaitingMemoGeneration: opts?.awaitingMemoGeneration ?? true,
      } as HydratedDealCardItem;
      resolvedActiveIdRef.current = newId;
      userInteractedRef.current = true;
      userEditedIdsRef.current.add(newId);
      const next = itemsRef.current.some((it) => it.id === newId)
        ? itemsRef.current
        : [newItem, ...itemsRef.current];
      itemsRef.current = next;
      persistItems(next, activeUid);
      setItems(next);
      setSelectedId(newId);
      setCurrentCard4(baseCard4);
      setSyncedBuildingId(newId);
      return newId;
    },
    [persistItems]
  );

  const handleMemoTextChange = useCallback(
    (nextText: string) => {
      const activeUid = currentUserIdRef.current;
      if (selectedMemoOnly) {
        const typedSelected = selectedMemoOnly as Ux02ScopedMemoItem;
        const meta = getOrCreateLogicalMemoMeta(
          typedSelected.id,
          typedSelected,
          activeUid
        );
        meta.editSeq += 1;
        const nextSeq = meta.editSeq;
        memoUntouchedSinceSaveByTargetRef.current.set(typedSelected.id, false);
        const nowIso = new Date().toISOString();
        const nextMemos = unconvertedMemosRef.current.map((m) =>
          m.id === typedSelected.id
            ? {
                ...m,
                ...(activeUid ? { ownerUserId: activeUid } : {}),
                memoText: nextText,
                updatedAt: nowIso,
                editSeq: nextSeq,
                clientRequestKey: m.clientRequestKey || meta.clientRequestKey,
                originTempId: m.originTempId || meta.originTempId,
                serverSyncStatus:
                  m.serverSyncStatus === "saved" ? ("idle" as const) : m.serverSyncStatus,
              }
            : m
        );
        const verifiedDevice = persistAndVerifyUnconvertedMemos(nextMemos, activeUid, {
          id: typedSelected.id,
          memoText: nextText,
          editSeq: nextSeq,
        });
        memoDraftDeviceSavedByTargetRef.current.set(typedSelected.id, verifiedDevice);
        unconvertedMemosRef.current = nextMemos;
        setUnconvertedMemos(nextMemos);
        setActiveMemoRuntime((prev) => {
          if (!prev) return prev;
          if (
            prev.memoId !== typedSelected.id &&
            prev.targetKey !== typedSelected.id &&
            prev.originTempId !== typedSelected.id
          ) {
            return prev;
          }
          if (prev.serverPhase === "saved") {
            return {
              ...prev,
              deviceSaved: verifiedDevice,
              serverPhase: "idle",
            };
          }
          return {
            ...prev,
            deviceSaved: verifiedDevice,
          };
        });
        return;
      }

      const targetId =
        resolvedActiveIdRef.current ||
        ensureDraftItemForActiveWorkspace({
          awaitingMemoGeneration: true,
          generationSource: "ai_memo",
          memoText: nextText,
        });
      userEditedIdsRef.current.add(targetId);

      const targetItem = itemsRef.current.find((it) => it.id === targetId);
      const isAwaiting = Boolean(targetItem?.awaitingMemoGeneration);

      if (isAwaiting) {
        const meta = getOrCreateLogicalMemoMeta(targetId, null, activeUid);
        meta.editSeq += 1;
        memoUntouchedSinceSaveByTargetRef.current.set(targetId, false);
      }

      const nowIso = new Date().toISOString();
      const nextDealItems = itemsRef.current.map((it) =>
        it.id === targetId
          ? ({
              ...it,
              ...(activeUid ? { ownerUserId: activeUid } : {}),
              memoText: nextText,
              updatedAt: nowIso,
              updatedAtIso: nowIso,
            } as BuildingListItem)
          : it
      );
      itemsRef.current = nextDealItems;
      if (isAwaiting) {
        const uidNorm = normalizeWorkspaceUserId(activeUid);
        const stampedItems = uidNorm
          ? nextDealItems.map((it) => (it.ownerUserId ? it : { ...it, ownerUserId: uidNorm }))
          : nextDealItems;
        const verifiedDraft = writeAndVerifyScopedWorkspaceJson<BuildingListItem[]>(
          DEALCARDS_STORAGE_KEY,
          uidNorm,
          stampedItems,
          (readBack) =>
            Array.isArray(readBack) &&
            readBack.some((it) => it && it.id === targetId && it.memoText === nextText)
        );
        memoDraftDeviceSavedByTargetRef.current.set(targetId, verifiedDraft.deviceSaved);
      } else {
        persistItems(nextDealItems, activeUid);
      }
      setItems(nextDealItems);

      if (!isAwaiting) {
        setMemoSaveStatus("saving");
        if (memoSaveTimerRef.current) {
          clearTimeout(memoSaveTimerRef.current);
        }
        memoSaveTimerRef.current = setTimeout(() => {
          const latestItem = itemsRef.current.find((it) => it.id === targetId);
          void fetch("/api/broker/workspace/summary", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "update_memo_only",
              buildingId: targetId,
              memoText: nextText,
              pairedMemoId: latestItem?.pairedMemoId,
              generationSource: latestItem?.generationSource,
            }),
          })
            .then((res) => (res.ok ? res.json() : null))
            .then((json) => {
              if (json?.pairedMemoId) {
                setItems((prev) => {
                  const next = prev.map((it) =>
                    it.id === targetId ? { ...it, pairedMemoId: String(json.pairedMemoId) } : it
                  );
                  persistItems(next);
                  return next;
                });
              }
              setMemoSaveStatus("saved");
            })
            .catch(() => {
              setMemoSaveStatus("idle");
            });
        }, 700);
      }
    },
    [
      ensureDraftItemForActiveWorkspace,
      getOrCreateLogicalMemoMeta,
      persistAndVerifyUnconvertedMemos,
      persistItems,
      selectedMemoOnly,
    ]
  );

  const handleGenerateFromMemo = useCallback(
    async (explicitMemoOverride?: UnconvertedMemoItem) => {
      const targetMemoOnly = explicitMemoOverride ?? selectedMemoOnly;
      setPendingMemoDeparture(null);
      if (targetMemoOnly) {
        memoUntouchedSinceSaveByTargetRef.current.set(targetMemoOnly.id, true);
      } else if (resolvedActiveIdRef.current) {
        memoUntouchedSinceSaveByTargetRef.current.set(resolvedActiveIdRef.current, true);
      }
      setActiveMemoRuntime(null);

      if (targetMemoOnly) {
        const rawText = targetMemoOnly.memoText.trim();
        if (!rawText) return;
        setIsGeneratingFromMemo(true);
        try {
          const { card4: generatedCard4, source: genSource } = await runHybridMemoGenerationWithMeta(rawText, EMPTY_CARD4);
          const newId = `bld-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const cardWithMeta: Card4Data = {
            ...generatedCard4,
            pairedMemoId: targetMemoOnly.id,
            generationSource: "ai_memo",
            card4_version: 1,
          };
          const activeUid = currentUserIdRef.current;
          const nowIso = new Date().toISOString();
          const newDealCardItem: BuildingListItem = {
            id: newId,
            ...(activeUid ? { ownerUserId: activeUid } : {}),
            title: `${cardWithMeta.region} ${cardWithMeta.use}`.trim() || "새 딜카드",
            region: cardWithMeta.region,
            use: cardWithMeta.use,
            priceBand: cardWithMeta.priceBand,
            status: "draft",
            updatedAt: nowIso,
            updatedAtIso: nowIso,
            card4: cardWithMeta,
            memoText: rawText,
            pairedMemoId: targetMemoOnly.id,
            generationSource: "ai_memo",
            awaitingMemoGeneration: false,
          } as HydratedDealCardItem;

          userInteractedRef.current = true;
          userEditedIdsRef.current.add(newId);

          setUnconvertedMemos((prev) => {
            const remaining = prev.filter((m) => m.id !== targetMemoOnly.id);
            persistUnconvertedMemos(remaining);
            return remaining;
          });
          setItems((prev) => {
            const next = [newDealCardItem, ...prev];
            itemsRef.current = next;
            persistItems(next);
            return next;
          });
          setSelectedMemoOnlyId(null);
          setSelectedId(newId);
          setCurrentCard4(cardWithMeta);
          setSyncedBuildingId(newId);
          if (originGroupFilter === "unconverted_memo") {
            setOriginGroupFilter("all");
          }

          void fetch("/api/broker/workspace/summary", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "upsert",
              buildingId: newId,
              card4: cardWithMeta,
              memoText: rawText,
              pairedMemoId: targetMemoOnly.id,
              generationSource: "ai_memo",
            }),
          })
            .then(async (res) => {
              if (!res.ok) return;
              const json = await res.json().catch(() => null);
              const savedVersion =
                typeof json?.version === "number"
                  ? json.version
                  : typeof json?.card4?.card4_version === "number"
                  ? json.card4.card4_version
                  : undefined;
              const promotedUuid = extractCanonicalUuid(json, newId);
              const effectiveId = promotedUuid && promotedUuid !== newId ? promotedUuid : newId;
              if (savedVersion !== undefined) {
                serverVersionByIdRef.current.set(effectiveId, savedVersion);
              }
              if (promotedUuid && promotedUuid !== newId) {
                promoteLegacyDealCardId(newId, promotedUuid, {
                  savedSnapshot: cardWithMeta,
                });
              } else {
                markServerSynced(newId);
                if (resolvedActiveIdRef.current === newId) {
                  autosaveRef.current.markClean();
                }
              }
            })
            .catch((err) => {
              console.warn("[dealcards] 메모 생성 딜카드 서버 저장 실패:", err);
              showUndoToast({
                message: "딜카드는 만들었지만 서버 저장에 실패했어요. [지금 저장]을 다시 눌러 주세요.",
                variant: "warning",
              });
            });

          pendingRouteQueryIdRef.current = newId;
          router.replace(`/broker/w/dealcards?buildingId=${encodeURIComponent(newId)}&tab=editor`);
          setJustRefilledTick((prev) => prev + 1);
          setTimeout(() => {
            document
              .querySelector('[data-testid="dealcard-card4-stage"]')
              ?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
          }, 60);
          if (genSource === "fallback") {
            showUndoToast({
              message: "AI 추천이 지연되어 메모 요약으로 먼저 채웠어요. 아래 [AI로 6개 추천]으로 다시 다듬어 보세요.",
              variant: "warning",
              durationMs: 4000,
            });
          } else {
            showUndoToast({
              message: "메모에서 딜카드를 생성했어요! 아래 항목을 확인하고 다듬어 보세요.",
              variant: "success",
              durationMs: 2500,
            });
          }
        } finally {
          setIsGeneratingFromMemo(false);
        }
        return;
      }

      const targetId = resolvedActiveIdRef.current;
      if (!targetId) return;
      const targetItem = itemsRef.current.find((it) => it.id === targetId);
      const rawText = (targetItem?.memoText || "").trim();
      if (!rawText) return;

      const wasAwaiting = Boolean(targetItem?.awaitingMemoGeneration);
      const prevCard4Snapshot: Card4Data = {
        ...currentCard4Ref.current,
        points: [...currentCard4Ref.current.points] as [string, string, string],
      };
      const prevGenSource = targetItem?.generationSource;

      setIsGeneratingFromMemo(true);
      try {
        const baseForParse = EMPTY_CARD4;
        const { card4: rawGenerated, source: genSource } = await runHybridMemoGenerationWithMeta(rawText, baseForParse);
        const hasManualPriceToKeep = Boolean(
          !wasAwaiting &&
            prevCard4Snapshot.priceBand?.trim() &&
            rawGenerated.priceBand?.trim() &&
            prevCard4Snapshot.priceBand.trim() !== rawGenerated.priceBand.trim()
        );
        const hasManualAreaToKeep = Boolean(
          !wasAwaiting &&
            prevCard4Snapshot.area?.trim() &&
            rawGenerated.area?.trim() &&
            prevCard4Snapshot.area.trim() !== rawGenerated.area.trim()
        );
        const generatedCard4: Card4Data = {
          ...rawGenerated,
          ...(prevCard4Snapshot.disclosurePolicy
            ? { disclosurePolicy: prevCard4Snapshot.disclosurePolicy }
            : {}),
          ...(hasManualPriceToKeep ? { priceBand: prevCard4Snapshot.priceBand } : {}),
          ...(hasManualAreaToKeep ? { area: prevCard4Snapshot.area } : {}),
          card4_version: prevCard4Snapshot.card4_version || rawGenerated.card4_version || 1,
        };
        if (hasManualAreaToKeep && prevCard4Snapshot.area?.trim() && rawGenerated.area?.trim()) {
          setAreaBasisConflictById((prev) => ({
            ...prev,
            [targetId]: {
              manualLabel: prevCard4Snapshot.area!.trim(),
              ledgerLabel: rawGenerated.area!.trim(),
            },
          }));
        }
        if (hasManualPriceToKeep || hasManualAreaToKeep) {
          setSelectiveApplyPrompt({
            ...(hasManualPriceToKeep
              ? {
                  priceBandDiff: {
                    current: prevCard4Snapshot.priceBand,
                    parsed: rawGenerated.priceBand,
                  },
                }
              : {}),
            ...(hasManualAreaToKeep
              ? {
                  areaDiff: {
                    current: prevCard4Snapshot.area || "",
                    parsed: rawGenerated.area || "",
                  },
                }
              : {}),
            onApplyFields: ({ applyPrice, applyArea }) => {
              const latest = currentCard4Ref.current;
              handleCardChangeFor(targetId, {
                ...latest,
                ...(applyPrice && rawGenerated.priceBand ? { priceBand: rawGenerated.priceBand } : {}),
                ...(applyArea && rawGenerated.area ? { area: rawGenerated.area } : {}),
              });
              setSelectiveApplyPrompt((prev) => {
                if (!prev) return null;
                const nextPrice = applyPrice ? undefined : prev.priceBandDiff;
                const nextArea = applyArea ? undefined : prev.areaDiff;
                if (!nextPrice && !nextArea) return null;
                return { ...prev, priceBandDiff: nextPrice, areaDiff: nextArea };
              });
            },
            onDismiss: () => setSelectiveApplyPrompt(null),
          });
        } else {
          setSelectiveApplyPrompt(null);
        }

        const syncedCardPayload: Card4Data =
          handleCardChangeFor(targetId, generatedCard4, {
            memoText: rawText,
            pairedMemoId: targetItem?.pairedMemoId,
            generationSource: "ai_memo",
            awaitingMemoGeneration: false,
          }) ?? {
            ...generatedCard4,
            generationSource: "ai_memo" as const,
            ...(targetItem?.pairedMemoId ? { pairedMemoId: targetItem.pairedMemoId } : {}),
            card4_version: (prevCard4Snapshot.card4_version || 1) + 1,
          };
        autosaveRef.current.cancelPending(targetId);

        const knownExpectedVersion = serverVersionByIdRef.current.get(targetId);

        void fetch("/api/broker/workspace/summary", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "upsert",
            buildingId: targetId,
            card4: syncedCardPayload,
            ...(typeof knownExpectedVersion === "number"
              ? { expectedVersion: knownExpectedVersion }
              : {}),
            memoText: rawText,
            pairedMemoId: targetItem?.pairedMemoId,
            generationSource: "ai_memo",
          }),
        })
          .then((res) => (res.ok ? res.json() : null))
          .then((json) => {
            if (!json) {
              autosaveRef.current.markDirty(targetId);
              return;
            }
            const savedVersion =
              typeof json?.version === "number"
                ? json.version
                : typeof json?.card4?.card4_version === "number"
                ? json.card4.card4_version
                : undefined;
            const promotedUuid = !UUID_RE.test(targetId)
              ? extractCanonicalUuid(json, targetId)
              : null;
            const effectiveId = promotedUuid || targetId;
            if (savedVersion !== undefined) {
              serverVersionByIdRef.current.set(effectiveId, savedVersion);
            }
            if (promotedUuid) {
              promoteLegacyDealCardId(targetId, promotedUuid, {
                savedSnapshot: syncedCardPayload,
              });
            } else {
              markServerSynced(targetId);
              if (resolvedActiveIdRef.current === targetId) {
                autosaveRef.current.markClean();
              }
            }
            if (json?.pairedMemoId) {
              setItems((prev) => {
                const next = prev.map((it) =>
                  it.id === effectiveId ? { ...it, pairedMemoId: String(json.pairedMemoId) } : it
                );
                persistItems(next);
                return next;
              });
            }
          })
          .catch(() => {
            autosaveRef.current.markDirty(targetId);
          });

        setJustRefilledTick((prev) => prev + 1);
        setTimeout(() => {
          document
            .querySelector('[data-testid="dealcard-card4-stage"]')
            ?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
        }, 60);

        if (genSource === "fallback") {
          showUndoToast({
            message: "AI 추천이 지연되어 메모 요약으로 먼저 채웠어요. 아래 [AI로 6개 추천]으로 다시 다듬어 보세요.",
            variant: "warning",
            durationMs: 4000,
          });
        } else if (wasAwaiting) {
          showUndoToast({
            message: "메모에서 딜카드를 생성했어요! 아래 항목을 확인하고 다듬어 보세요.",
            variant: "success",
            durationMs: 2500,
          });
        } else {
          showUndoToast({
            message: "✓ 원문 지번·건물명을 가린 공개 딜카드를 아래에 다시 채웠어요",
            variant: "success",
            undoAction: () => {
              setJustRefilledTick(0);
              setSelectiveApplyPrompt(null);
              handleCardChangeFor(targetId, prevCard4Snapshot, {
                memoText: rawText,
                generationSource: prevGenSource || "ai_memo",
                awaitingMemoGeneration: false,
              });
            },
          });
        }
      } finally {
        setIsGeneratingFromMemo(false);
      }
    },
    [
      handleCardChangeFor,
      markServerSynced,
      originGroupFilter,
      persistItems,
      persistUnconvertedMemos,
      promoteLegacyDealCardId,
      router,
      selectedMemoOnly,
      showUndoToast,
    ]
  );

  const handleSaveMemoOnly = useCallback(async () => {
    const targetMemo = selectedMemoOnly as Ux02ScopedMemoItem | null;
    const sourceDraftId =
      !targetMemo && activeItem?.awaitingMemoGeneration ? activeItem.id : null;
    const rawMemoValue = targetMemo
      ? targetMemo.memoText || ""
      : activeItem?.memoText || "";
    const trimmedMemo = rawMemoValue.trim();
    if (!trimmedMemo) return;

    // 1. Lock owner, temporary/canonical ID, edit sequence, and idempotent clientRequestKey up front
    const lockedOwnerUserId = normalizeWorkspaceUserId(currentUserIdRef.current);
    const ownerScopeKey = lockedOwnerUserId || "anon";
    const targetKey = targetMemo?.id || sourceDraftId || "__capture__";
    const meta = getOrCreateLogicalMemoMeta(targetKey, targetMemo, lockedOwnerUserId);
    const requestSeq = Math.max(1, meta.editSeq);
    const clientRequestKey = meta.clientRequestKey;
    const scopedReqKey = `${ownerScopeKey}::${clientRequestKey}`;

    const curRuntime = activeMemoRuntimeRef.current;
    if (
      curRuntime &&
      curRuntime.serverPhase === "saving" &&
      curRuntime.clientRequestKey === clientRequestKey &&
      curRuntime.requestSeq === requestSeq &&
      normalizeWorkspaceUserId(curRuntime.ownerUserId) === lockedOwnerUserId
    ) {
      // Prevent duplicate transmission of the exact same in-flight revision
      return;
    }

    const attemptId = ++memoSaveAttemptSeqRef.current;
    latestAttemptByRequestKeyRef.current.set(scopedReqKey, attemptId);

    const knownCanonicalId =
      (targetMemo?.id && UUID_RE.test(targetMemo.id) ? targetMemo.id : null) ||
      (meta.canonicalId && UUID_RE.test(meta.canonicalId) ? meta.canonicalId : null) ||
      promotedMemoTempToCanonicalRef.current.get(meta.originTempId) ||
      null;
    const effectiveLocalId = knownCanonicalId || targetMemo?.id || meta.originTempId;
    const routingType = targetMemo?.routingType || "new_deal";
    const routingSummary = targetMemo?.routingSummary ?? null;
    const createdAtIso = targetMemo?.createdAt || meta.createdAt || new Date().toISOString();
    const nowIso = new Date().toISOString();

    const replaceOrPrependMemo = (
      list: Ux02ScopedMemoItem[],
      replacement: Ux02ScopedMemoItem,
      removeIds: ReadonlySet<string>
    ): Ux02ScopedMemoItem[] => {
      const next: Ux02ScopedMemoItem[] = [];
      let inserted = false;
      for (const item of list) {
        const matchesAlias =
          removeIds.has(item.id) ||
          (Boolean(item.originTempId) && removeIds.has(item.originTempId!)) ||
          (Boolean(item.clientRequestKey) && item.clientRequestKey === clientRequestKey);
        if (matchesAlias) {
          if (!inserted) {
            next.push(replacement);
            inserted = true;
          }
        } else {
          next.push(item);
        }
      }
      if (!inserted) {
        next.unshift(replacement);
      }
      return next;
    };

    const aliasSetForLocal = new Set<string>([
      effectiveLocalId,
      meta.originTempId,
      ...(knownCanonicalId ? [knownCanonicalId] : []),
    ]);

    // 2. Attempt verified device write BEFORE server response (never clear raw input on failure!)
    const savingLocalEntry: Ux02ScopedMemoItem = {
      id: effectiveLocalId,
      ...(lockedOwnerUserId ? { ownerUserId: lockedOwnerUserId } : {}),
      memoText: rawMemoValue,
      routingType,
      routingSummary,
      createdAt: createdAtIso,
      updatedAt: nowIso,
      clientRequestKey,
      originTempId: meta.originTempId,
      editSeq: requestSeq,
      serverSyncStatus: "saving",
      serverSavedAt: targetMemo?.serverSavedAt ?? null,
    };
    const candidateLocalList = replaceOrPrependMemo(
      unconvertedMemosRef.current,
      savingLocalEntry,
      aliasSetForLocal
    );
    const initialDeviceSaved = persistAndVerifyUnconvertedMemos(
      candidateLocalList,
      lockedOwnerUserId,
      {
        id: effectiveLocalId,
        memoText: rawMemoValue,
        editSeq: requestSeq,
      }
    );
    memoDraftDeviceSavedByTargetRef.current.set(targetKey, initialDeviceSaved);
    memoDraftDeviceSavedByTargetRef.current.set(effectiveLocalId, initialDeviceSaved);

    if (initialDeviceSaved) {
      memoUntouchedSinceSaveByTargetRef.current.set(targetKey, true);
      memoUntouchedSinceSaveByTargetRef.current.set(effectiveLocalId, true);
      unconvertedMemosRef.current = candidateLocalList;
      setUnconvertedMemos(candidateLocalList);
      logicalMemoMetaByTargetRef.current.set(effectiveLocalId, meta);

      if (sourceDraftId && !INITIAL_IDS.has(sourceDraftId)) {
        const remainingDeals = itemsRef.current.filter((it) => it.id !== sourceDraftId);
        itemsRef.current = remainingDeals;
        persistItems(remainingDeals, lockedOwnerUserId);
        setItems(remainingDeals);
        if (resolvedActiveIdRef.current === sourceDraftId) {
          resolvedActiveIdRef.current = null;
          setSelectedId(null);
        }
      }
      setSelectedMemoOnlyId(effectiveLocalId);
      router.replace(
        `/broker/w/dealcards?memoId=${encodeURIComponent(effectiveLocalId)}&tab=editor`
      );
    }

    const savingRuntime: ActiveMemoRuntimeState = {
      targetKey: initialDeviceSaved ? effectiveLocalId : targetKey,
      memoId: effectiveLocalId,
      originTempId: meta.originTempId,
      ownerUserId: lockedOwnerUserId,
      clientRequestKey,
      requestSeq,
      deviceSaved: initialDeviceSaved,
      serverPhase: "saving",
      serverSavedAt: null,
    };
    activeMemoRuntimeRef.current = savingRuntime;
    setActiveMemoRuntime(savingRuntime);

    // Helper to read latest live text if user continues editing while request is in flight
    const readLatestLiveText = (): string => {
      const candidates = [
        meta.canonicalId,
        knownCanonicalId,
        effectiveLocalId,
        meta.originTempId,
      ].filter((v): v is string => Boolean(v));
      for (const cid of candidates) {
        const foundMemo = unconvertedMemosRef.current.find((m) => m.id === cid);
        if (foundMemo) return foundMemo.memoText;
      }
      if (sourceDraftId) {
        const foundDraft = itemsRef.current.find((it) => it.id === sourceDraftId);
        if (foundDraft && typeof foundDraft.memoText === "string") {
          return foundDraft.memoText;
        }
      }
      return rawMemoValue;
    };

    // 3. Arm client confirmation timer so a hung response transitions to honest "uncertain" state
    let confirmTimedOut = false;
    const confirmTimer = setTimeout(() => {
      memoConfirmTimersRef.current.delete(confirmTimer);
      confirmTimedOut = true;
      if (normalizeWorkspaceUserId(currentUserIdRef.current) !== lockedOwnerUserId) {
        return;
      }
      if (latestAttemptByRequestKeyRef.current.get(scopedReqKey) !== attemptId) {
        return;
      }
      const committedSoFar = committedSeqByRequestKeyRef.current.get(scopedReqKey) ?? 0;
      if (committedSoFar >= requestSeq) {
        return;
      }

      const liveText = readLatestLiveText();
      let verifiedDeviceOnTimeout = initialDeviceSaved;
      if (initialDeviceSaved) {
        const uncertainEntry: Ux02ScopedMemoItem = {
          ...savingLocalEntry,
          memoText: liveText,
          editSeq: meta.editSeq,
          updatedAt: new Date().toISOString(),
          serverSyncStatus: "uncertain",
        };
        const uncertainList = replaceOrPrependMemo(
          unconvertedMemosRef.current,
          uncertainEntry,
          aliasSetForLocal
        );
        verifiedDeviceOnTimeout = persistAndVerifyUnconvertedMemos(
          uncertainList,
          lockedOwnerUserId,
          {
            id: effectiveLocalId,
            memoText: liveText,
            editSeq: meta.editSeq,
          }
        );
        if (verifiedDeviceOnTimeout) {
          unconvertedMemosRef.current = uncertainList;
          setUnconvertedMemos(uncertainList);
        }
      }

      const uncertainRuntime: ActiveMemoRuntimeState = {
        targetKey: verifiedDeviceOnTimeout ? effectiveLocalId : targetKey,
        memoId: effectiveLocalId,
        originTempId: meta.originTempId,
        ownerUserId: lockedOwnerUserId,
        clientRequestKey,
        requestSeq,
        deviceSaved: verifiedDeviceOnTimeout,
        serverPhase: "uncertain",
        serverSavedAt: null,
      };
      activeMemoRuntimeRef.current = uncertainRuntime;
      setActiveMemoRuntime(uncertainRuntime);
    }, MEMO_SAVE_CONFIRM_TIMEOUT_MS);
    memoConfirmTimersRef.current.add(confirmTimer);

    // 4. Execute PATCH and classify server response strictly
    let outcome: "saved" | "rejected" | "uncertain" = "uncertain";
    let confirmedCanonicalId: string | null = null;
    let confirmedSavedAtIso: string | null = null;
    let serverReturnedMemo: Record<string, unknown> | null = null;

    try {
      const res = await fetch("/api/broker/workspace/summary", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_memo_only",
          memoId: effectiveLocalId,
          tempMemoId: meta.originTempId,
          clientRequestKey,
          memoText: trimmedMemo,
          routingType,
          ...(routingSummary ? { routingSummary } : {}),
        }),
      });

      if (res.status === 408 || res.status === 504) {
        outcome = "uncertain";
      } else if (!res.ok) {
        outcome = "rejected";
      } else {
        let parsedJson: Record<string, unknown> | null = null;
        let jsonMalformed = false;
        try {
          if (typeof res.text === "function") {
            const rawBody = await res.text();
            parsedJson = JSON.parse(rawBody) as Record<string, unknown>;
          } else {
            parsedJson = (await res.json()) as Record<string, unknown>;
          }
          if (!parsedJson || typeof parsedJson !== "object" || Array.isArray(parsedJson)) {
            jsonMalformed = true;
            parsedJson = null;
          }
        } catch {
          jsonMalformed = true;
          parsedJson = null;
        }

        if (jsonMalformed || !parsedJson) {
          outcome = "uncertain";
        } else if (parsedJson.ok !== true || parsedJson.persisted !== true) {
          outcome = "rejected";
        } else {
          const memoObj =
            parsedJson.memo && typeof parsedJson.memo === "object"
              ? (parsedJson.memo as Record<string, unknown>)
              : null;
          const candidateId =
            typeof memoObj?.id === "string" ? memoObj.id.trim() : "";
          const responseOwner =
            normalizeWorkspaceUserId(
              typeof memoObj?.ownerUserId === "string" ? memoObj.ownerUserId : null
            ) ??
            normalizeWorkspaceUserId(
              typeof memoObj?.user_id === "string" ? memoObj.user_id : null
            ) ??
            normalizeWorkspaceUserId(
              typeof memoObj?.userId === "string" ? memoObj.userId : null
            ) ??
            normalizeWorkspaceUserId(
              typeof parsedJson.ownerUserId === "string"
                ? parsedJson.ownerUserId
                : null
            ) ??
            extractWorkspaceResponseUserId(parsedJson);

          const expectedOwner =
            lockedOwnerUserId ?? normalizeWorkspaceUserId(currentUserIdRef.current);
          const ownerMismatch = Boolean(
            responseOwner && expectedOwner && responseOwner !== expectedOwner
          );

          if (!candidateId || !UUID_RE.test(candidateId) || ownerMismatch) {
            outcome = "rejected";
          } else {
            outcome = "saved";
            confirmedCanonicalId = candidateId;
            serverReturnedMemo = memoObj;
            confirmedSavedAtIso =
              (typeof parsedJson.savedAt === "string" &&
              isValidIsoTimestamp(parsedJson.savedAt)
                ? parsedJson.savedAt
                : undefined) ??
              (typeof memoObj?.updatedAt === "string" &&
              isValidIsoTimestamp(memoObj.updatedAt)
                ? memoObj.updatedAt
                : undefined) ??
              (typeof memoObj?.createdAt === "string" &&
              isValidIsoTimestamp(memoObj.createdAt)
                ? memoObj.createdAt
                : undefined) ??
              new Date().toISOString();
          }
        }
      }
    } catch {
      // Network failure / aborted connection: server may or may not have persisted
      outcome = "uncertain";
    } finally {
      clearTimeout(confirmTimer);
      memoConfirmTimersRef.current.delete(confirmTimer);
    }

    // 5. Account switch & stale response generation guards (C02-4)
    if (normalizeWorkspaceUserId(currentUserIdRef.current) !== lockedOwnerUserId) {
      return;
    }

    const committedSeq = committedSeqByRequestKeyRef.current.get(scopedReqKey) ?? 0;
    const latestAttempt = latestAttemptByRequestKeyRef.current.get(scopedReqKey) ?? 0;
    if (requestSeq < committedSeq || attemptId < latestAttempt) {
      // Newer save/retry already started or succeeded — never clobber current draft or re-toast!
      if (outcome === "saved" && confirmedCanonicalId) {
        promotedMemoTempToCanonicalRef.current.set(meta.originTempId, confirmedCanonicalId);
        meta.canonicalId = confirmedCanonicalId;
      }
      return;
    }

    // 6. Apply verified outcome
    const liveTextAfterFetch = readLatestLiveText();
    const hasNewerEditsInFlight = meta.editSeq > requestSeq;

    if (outcome === "saved" && confirmedCanonicalId) {
      committedSeqByRequestKeyRef.current.set(scopedReqKey, requestSeq);
      promotedMemoTempToCanonicalRef.current.set(meta.originTempId, confirmedCanonicalId);
      meta.canonicalId = confirmedCanonicalId;
      meta.committedSeq = Math.max(meta.committedSeq, requestSeq);
      logicalMemoMetaByTargetRef.current.set(confirmedCanonicalId, meta);

      const finalMemoText = hasNewerEditsInFlight
        ? liveTextAfterFetch
        : typeof serverReturnedMemo?.memoText === "string"
        ? serverReturnedMemo.memoText
        : rawMemoValue;
      const finalSavedAt = confirmedSavedAtIso || new Date().toISOString();

      const canonicalMemoEntry: Ux02ScopedMemoItem = {
        id: confirmedCanonicalId,
        ...(lockedOwnerUserId ? { ownerUserId: lockedOwnerUserId } : {}),
        memoText: finalMemoText,
        routingType:
          typeof serverReturnedMemo?.routingType === "string" &&
          serverReturnedMemo.routingType
            ? serverReturnedMemo.routingType
            : routingType,
        routingSummary:
          serverReturnedMemo?.routingSummary !== undefined
            ? (serverReturnedMemo.routingSummary as string | null)
            : routingSummary,
        createdAt:
          typeof serverReturnedMemo?.createdAt === "string" &&
          serverReturnedMemo.createdAt
            ? serverReturnedMemo.createdAt
            : createdAtIso,
        updatedAt: hasNewerEditsInFlight ? new Date().toISOString() : finalSavedAt,
        clientRequestKey,
        originTempId: meta.originTempId,
        editSeq: meta.editSeq,
        serverSyncStatus: hasNewerEditsInFlight ? "idle" : "saved",
        serverSavedAt: finalSavedAt,
      };

      const removeTempAndOldAliases = new Set<string>([
        effectiveLocalId,
        meta.originTempId,
        confirmedCanonicalId,
      ]);
      const promotedList = replaceOrPrependMemo(
        unconvertedMemosRef.current,
        canonicalMemoEntry,
        removeTempAndOldAliases
      );
      const postDeviceVerified = persistAndVerifyUnconvertedMemos(
        promotedList,
        lockedOwnerUserId,
        {
          id: confirmedCanonicalId,
          memoText: finalMemoText,
          editSeq: meta.editSeq,
        }
      );
      unconvertedMemosRef.current = promotedList;
      setUnconvertedMemos(promotedList);
      memoDraftDeviceSavedByTargetRef.current.set(
        confirmedCanonicalId,
        postDeviceVerified || initialDeviceSaved
      );
      if (!hasNewerEditsInFlight) {
        memoUntouchedSinceSaveByTargetRef.current.set(targetKey, true);
        memoUntouchedSinceSaveByTargetRef.current.set(effectiveLocalId, true);
        memoUntouchedSinceSaveByTargetRef.current.set(confirmedCanonicalId, true);
        setPendingMemoDeparture(null);
      }

      if (sourceDraftId && !INITIAL_IDS.has(sourceDraftId)) {
        const remainingDeals = itemsRef.current.filter((it) => it.id !== sourceDraftId);
        if (remainingDeals.length !== itemsRef.current.length) {
          itemsRef.current = remainingDeals;
          persistItems(remainingDeals, lockedOwnerUserId);
          setItems(remainingDeals);
        }
        if (resolvedActiveIdRef.current === sourceDraftId) {
          resolvedActiveIdRef.current = null;
          setSelectedId(null);
        }
      }

      setSelectedMemoOnlyId(confirmedCanonicalId);
      router.replace(
        `/broker/w/dealcards?memoId=${encodeURIComponent(confirmedCanonicalId)}&tab=editor`
      );

      const savedRuntime: ActiveMemoRuntimeState = {
        targetKey: confirmedCanonicalId,
        memoId: confirmedCanonicalId,
        originTempId: meta.originTempId,
        ownerUserId: lockedOwnerUserId,
        clientRequestKey,
        requestSeq,
        deviceSaved: postDeviceVerified || initialDeviceSaved,
        serverPhase: hasNewerEditsInFlight ? "idle" : "saved",
        serverSavedAt: finalSavedAt,
      };
      activeMemoRuntimeRef.current = savedRuntime;
      setActiveMemoRuntime(savedRuntime);

      if (!confirmTimedOut || !hasNewerEditsInFlight) {
        showUndoToast({
          message:
            "메모를 '딜카드 미생성 메모' 그룹에 저장했어요. 언제든 눌러서 생성할 수 있습니다.",
          variant: "success",
        });
      }
      return;
    }

    // Server rejected OR uncertain — NEVER show success toast!
    let finalDeviceSaved = initialDeviceSaved;
    if (initialDeviceSaved) {
      const unsyncedEntry: Ux02ScopedMemoItem = {
        ...savingLocalEntry,
        memoText: liveTextAfterFetch,
        editSeq: meta.editSeq,
        updatedAt: new Date().toISOString(),
        serverSyncStatus: outcome,
        serverSavedAt: null,
      };
      const updatedLocalList = replaceOrPrependMemo(
        unconvertedMemosRef.current,
        unsyncedEntry,
        aliasSetForLocal
      );
      finalDeviceSaved = persistAndVerifyUnconvertedMemos(
        updatedLocalList,
        lockedOwnerUserId,
        {
          id: effectiveLocalId,
          memoText: liveTextAfterFetch,
          editSeq: meta.editSeq,
        }
      );
      if (finalDeviceSaved) {
        unconvertedMemosRef.current = updatedLocalList;
        setUnconvertedMemos(updatedLocalList);
        setSelectedMemoOnlyId(effectiveLocalId);
        router.replace(
          `/broker/w/dealcards?memoId=${encodeURIComponent(effectiveLocalId)}&tab=editor`
        );
      }
    }

    if (!finalDeviceSaved) {
      memoDraftDeviceSavedByTargetRef.current.set(targetKey, false);
      memoUntouchedSinceSaveByTargetRef.current.set(targetKey, false);
    }

    const failureRuntime: ActiveMemoRuntimeState = {
      targetKey: finalDeviceSaved ? effectiveLocalId : targetKey,
      memoId: effectiveLocalId,
      originTempId: meta.originTempId,
      ownerUserId: lockedOwnerUserId,
      clientRequestKey,
      requestSeq,
      deviceSaved: finalDeviceSaved,
      serverPhase: outcome,
      serverSavedAt: null,
    };
    activeMemoRuntimeRef.current = failureRuntime;
    setActiveMemoRuntime(failureRuntime);
  }, [
    activeItem,
    getOrCreateLogicalMemoMeta,
    persistAndVerifyUnconvertedMemos,
    persistItems,
    router,
    selectedMemoOnly,
    showUndoToast,
  ]);

  const handleSkipMemoManual = useCallback(() => {
    const activeUid = currentUserIdRef.current;
    if (selectedMemoOnly) {
      const newId = `bld-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const nowIso = new Date().toISOString();
      const manualItem: BuildingListItem = {
        id: newId,
        ...(activeUid ? { ownerUserId: activeUid } : {}),
        title: "새 딜카드",
        region: "",
        use: "",
        priceBand: "",
        status: "draft",
        updatedAt: nowIso,
        updatedAtIso: nowIso,
        card4: { ...EMPTY_CARD4, generationSource: "manual" },
        memoText: selectedMemoOnly.memoText,
        generationSource: "manual",
        awaitingMemoGeneration: false,
      } as HydratedDealCardItem;
      setItems((prev) => {
        const next = [manualItem, ...prev];
        persistItems(next);
        return next;
      });
      setSelectedMemoOnlyId(null);
      setSelectedId(newId);
      setCurrentCard4(manualItem.card4);
      setSyncedBuildingId(newId);
      return;
    }

    if (!resolvedActiveIdRef.current) {
      ensureDraftItemForActiveWorkspace({
        awaitingMemoGeneration: false,
        generationSource: "manual",
        card4Override: { ...EMPTY_CARD4, generationSource: "manual" },
      });
      return;
    }
    const targetId = resolvedActiveIdRef.current;
    handleCardChangeFor(
      targetId,
      { ...currentCard4Ref.current, generationSource: "manual" },
      { generationSource: "manual", awaitingMemoGeneration: false }
    );
  }, [ensureDraftItemForActiveWorkspace, handleCardChangeFor, persistItems, selectedMemoOnly]);

  const handleFlushSave = useCallback(async (): Promise<boolean> => {
    const activeId = resolvedActiveIdRef.current;
    if (!activeId) return false;
    const isAlreadyClean =
      syncedServerIds.has(activeId) &&
      !autosave.dirty &&
      (autosave.status === "idle" || autosave.status === "saved");
    if (isAlreadyClean) return true;

    const ok = await autosave.flush();
    if (!ok && !conflictRecoveryRef.current) {
      setSaveNavError("저장에 실패했습니다. 연결을 확인한 뒤 다시 저장해 주세요.");
    }
    return ok;
  }, [autosave, syncedServerIds]);

  const handleMarkSent = useCallback(async (): Promise<boolean> => {
    const activeId = resolvedActiveIdRef.current;
    if (!activeId) return false;
    setPublishError(null);
    if (autosave.dirty) {
      const flushed = await autosave.flush().catch(() => false);
      if (!flushed) {
        return false;
      }
    }
    const targetId = resolvedActiveIdRef.current || activeId;
    const expectedVersion =
      serverVersionByIdRef.current.get(targetId) ??
      serverVersionByIdRef.current.get(activeId);
    const activeCardSnapshot = currentCard4Ref.current;
    const activePubProj = projectPublicDealCardDisplay(activeCardSnapshot);
    const expectedCard4Hash = computeCard4Hash({
      ...activeCardSnapshot,
      publicArea: activePubProj.area,
      publicRegion: activePubProj.region,
    });
    try {
      const res = await fetch("/api/broker/workspace/summary", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "mark_sent",
          buildingId: targetId,
          card4: activeCardSnapshot,
          ...(typeof expectedVersion === "number" ? { expectedVersion } : {}),
          expectedCard4Hash,
        }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        const errCode =
          typeof errJson?.code === "string"
            ? errJson.code
            : res.status === 409
            ? "VERSION_CONFLICT"
            : undefined;
        const errMsg =
          errCode === "STATUTORY_DISCLOSURE_INCOMPLETE"
            ? errJson?.error ||
              "법정 중개사무소 필수 정보(상호, 소재지, 등록번호 등)를 먼저 입력해야 발행할 수 있어요. 내 중개사 프로필에서 완성해 주세요."
            : errJson?.error ||
              "딜카드를 발행하지 못했습니다. 입력 내용을 확인한 뒤 다시 시도해 주세요.";
        setPublishError({ code: errCode, message: errMsg });
        if (res.status === 409) {
          setConflictRecovery({
            cardId: targetId,
            serverVersion:
              typeof errJson?.currentVersion === "number" ? errJson.currentVersion : undefined,
            localDraft: activeCardSnapshot,
          });
        }
        showUndoToast({
          message: errMsg,
          variant: "destructive",
        });
        return false;
      }

      const data = await res.json().catch(() => null);
      const returnedVersion =
        typeof data?.version === "number"
          ? data.version
          : typeof data?.card4?.card4_version === "number"
          ? data.card4.card4_version
          : undefined;
      const promotedUuid = !UUID_RE.test(targetId)
        ? extractCanonicalUuid(data, targetId)
        : null;
      const effectiveId = promotedUuid || targetId;
      if (returnedVersion !== undefined) {
        serverVersionByIdRef.current.set(effectiveId, returnedVersion);
      }

      if (promotedUuid) {
        promoteLegacyDealCardId(targetId, promotedUuid, {
          savedSnapshot: currentCard4Ref.current,
        });
      } else {
        markServerSynced(effectiveId);
      }
      setDirtySentIds((prev) => {
        if (!prev.has(targetId) && !prev.has(effectiveId)) return prev;
        const next = new Set(prev);
        next.delete(targetId);
        next.delete(effectiveId);
        return next;
      });
      setItems((prev) => {
        const nowIso =
          typeof data?.updatedAt === "string" && isValidIsoTimestamp(data.updatedAt)
            ? data.updatedAt
            : new Date().toISOString();
        setLastServerSavedAtById((prevTs) => ({
          ...prevTs,
          [effectiveId]: nowIso,
        }));
        const baseSnap: Card4Data = {
          ...currentCard4Ref.current,
          points: [...currentCard4Ref.current.points] as [string, string, string],
        };
        const snapProj = projectPublicDealCardDisplay(baseSnap);
        const publishedHash = computeCard4Hash({
          ...baseSnap,
          publicArea: snapProj.area,
          publicRegion: snapProj.region,
        });
        const publishedSnapshotCard4: Card4Data = {
          ...baseSnap,
          card4_hash: publishedHash,
        };
        if (resolvedActiveIdRef.current === effectiveId || resolvedActiveIdRef.current === targetId) {
          setCurrentCard4(publishedSnapshotCard4);
          currentCard4Ref.current = publishedSnapshotCard4;
        }
        const latestHeadline = (publishedSnapshotCard4.headline || "").trim();
        const next = prev.map((it) =>
          it.id === effectiveId || it.id === targetId
            ? ({
                ...it,
                id: effectiveId,
                status: "sent" as const,
                updatedAt: nowIso,
                updatedAtIso: nowIso,
                hasUnpublishedEdits: false,
                card4: publishedSnapshotCard4,
                publishedCard4: publishedSnapshotCard4,
                ...(latestHeadline ? { publishedHeadline: latestHeadline } : {}),
              } as BuildingListItem)
            : it
        );
        persistItems(next);
        return next;
      });
      return true;
    } catch {
      const errMsg =
        "네트워크 오류로 발행 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";
      setPublishError({ message: errMsg });
      showUndoToast({
        message: errMsg,
        variant: "destructive",
      });
      return false;
    }
  }, [autosave, markServerSynced, persistItems, promoteLegacyDealCardId, showUndoToast]);

  const {
    activeUnitId: activeDealCardUnitId,
    focusEditorUnit: focusDealCardEditorUnit,
    notifyEditorFocus: notifyDealCardEditorFocus,
  } = useEditorPreviewSync({
    units: DEALCARD_PREVIEW_UNITS,
    onSelectTab: () => {
      if (typeof window !== "undefined" && window.innerWidth < 1280 && resolvedActiveIdRef.current) {
        router.replace(
          `/broker/w/dealcards?buildingId=${encodeURIComponent(resolvedActiveIdRef.current)}&tab=editor`
        );
      }
    },
  });

  const handleActivatePreviewUnit = useCallback(
    (unitId: string) => {
      if (unitId === "dc-unit-broker") {
        void handleFlushSave().then(() => {
          router.push("/broker/profile");
        });
        return;
      }
      const awaiting = Boolean(selectedMemoOnly || activeItem?.awaitingMemoGeneration);
      if (awaiting) {
        handleSkipMemoManual();
        setTimeout(() => {
          focusDealCardEditorUnit(unitId);
        }, 40);
        return;
      }
      focusDealCardEditorUnit(unitId);
    },
    [
      activeItem?.awaitingMemoGeneration,
      focusDealCardEditorUnit,
      handleFlushSave,
      handleSkipMemoManual,
      router,
      selectedMemoOnly,
    ]
  );

  const handleResyncSentDealCard = useCallback(async () => {
    const ok = await handleFlushSave();
    const sentOk = await handleMarkSent();
    if (!sentOk) return;
    setJustResyncedId(resolvedActiveIdRef.current);
    showUndoToast({
      message: ok
        ? "수정한 내용을 고객 링크 화면에도 바로 반영했어요"
        : "수정한 내용을 고객 링크 화면에 반영했어요",
      variant: "success",
    });
  }, [handleFlushSave, handleMarkSent, showUndoToast]);

  const handlePrivateMetaChange = useCallback(
    (patch: {
      managementName?: string;
      internalCode?: string;
      exactAddress?: string;
      pnu?: string;
    }) => {
      const targetId = resolvedActiveIdRef.current;
      if (!targetId) return;
      userEditedIdsRef.current.add(targetId);
      setItems((prev) => {
        const next = prev.map((it) =>
          it.id === targetId
            ? {
                ...it,
                ...(patch.managementName !== undefined
                  ? { managementName: patch.managementName }
                  : {}),
                ...(patch.internalCode !== undefined
                  ? { internalCode: patch.internalCode }
                  : {}),
                ...(patch.exactAddress !== undefined
                  ? { exactAddress: patch.exactAddress }
                  : {}),
                ...(patch.pnu !== undefined ? { pnu: patch.pnu } : {}),
              }
            : it
        );
        itemsRef.current = next;
        persistItems(next);
        return next;
      });
      const latestItem = itemsRef.current.find((it) => it.id === targetId);
      if (latestItem && !latestItem.awaitingMemoGeneration) {
        void performServerSave({ id: targetId, data: currentCard4Ref.current }).catch((err) => {
          console.warn("[dealcards] 주소·메타 저장 실패:", err);
          setSaveNavError("수정 내용을 서버에 저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
        });
      }
    },
    [performServerSave, persistItems]
  );

  const [isCreatingLinkedIm, setIsCreatingLinkedIm] = useState(false);
  const [imCreateError, setImCreateError] = useState<string | null>(null);

  const handleCreateLinkedIm = useCallback(async () => {
    if (isCreatingLinkedIm) return;
    const cardId = resolvedActiveIdRef.current;
    if (!cardId) return;
    setImCreateError(null);
    setIsCreatingLinkedIm(true);
    try {
      const currentItem = itemsRef.current.find(
        (it) =>
          it.id === cardId ||
          (it as HydratedDealCardItem).canonicalId === cardId ||
          (it as HydratedDealCardItem).buildingId === cardId
      ) as HydratedDealCardItem | undefined;
      const needsFlush =
        !syncedServerIds.has(cardId) ||
        autosaveRef.current.dirty ||
        autosaveRef.current.status === "saving";
      if (needsFlush) {
        const savedOk = await autosaveRef.current.flush().catch(() => false);
        if (!savedOk) {
          setImCreateError("딜카드 저장에 실패해 IM을 생성하지 못했습니다. 다시 시도해 주세요.");
          return;
        }
      }
      const activeMemoText =
        (typeof currentItem?.memoText === "string" && currentItem.memoText.trim()) ||
        (typeof memoTextareaRef.current?.value === "string" &&
          memoTextareaRef.current.value.trim()) ||
        "";
      const imAbortController = new AbortController();
      const imTimeoutId = window.setTimeout(() => imAbortController.abort(), 25_000);
      let res: Response;
      try {
        res = await fetch("/api/broker/workspace/im/from-dealcard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: imAbortController.signal,
          body: JSON.stringify({
            dealcardId: currentItem?.canonicalId || currentItem?.id || cardId,
            buildingId: currentItem?.buildingId || currentItem?.id || cardId,
            ...(currentItem?.exactAddress?.trim()
              ? { exactAddress: currentItem.exactAddress.trim() }
              : {}),
            ...(currentItem?.pnu?.trim() ? { pnu: currentItem.pnu.trim() } : {}),
            ...(activeMemoText ? { memoText: activeMemoText } : {}),
          }),
        });
      } finally {
        window.clearTimeout(imTimeoutId);
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.redirectHref) {
        setImCreateError(
          data?.error || "IM을 생성하지 못했습니다. 잠시 후 다시 시도해 주세요."
        );
        return;
      }
      router.push(String(data.redirectHref));
    } catch {
      setImCreateError("네트워크 오류로 IM을 생성하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setIsCreatingLinkedIm(false);
    }
  }, [isCreatingLinkedIm, router, syncedServerIds]);

  const handleLogDelivery = useCallback(
    async (recipientNote?: string) => {
      const targetId = resolvedActiveIdRef.current;
      if (!targetId) return;
      try {
        const res = await fetch("/api/broker/workspace/summary", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "log_dealcard_delivery",
            buildingId: targetId,
            channel: "kakao",
            ...(recipientNote ? { recipientNote } : {}),
          }),
        });
        const json = await res.json().catch(() => null);
        const entry =
          json?.deliveryLog || {
            loggedAt: new Date().toISOString(),
            channel: "kakao",
            ...(recipientNote ? { recipientNote } : {}),
          };
        setItems((prev) => {
          const next = prev.map((it) =>
            it.id === targetId
              ? {
                  ...it,
                  deliveryLogs: [entry, ...(it.deliveryLogs || [])].slice(0, 20),
                }
              : it
          );
          itemsRef.current = next;
          persistItems(next);
          return next;
        });
        showUndoToast({
          message: "전달 기록을 저장했어요",
          variant: "success",
        });
      } catch {
        showUndoToast({
          message: "전달 기록을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
          variant: "destructive",
        });
      }
    },
    [persistItems, showUndoToast]
  );

  const executeCreateNew = useCallback(() => {
    const activeUid = currentUserIdRef.current;
    const newId = `bld-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();
    const newItem: BuildingListItem = {
      id: newId,
      ...(activeUid ? { ownerUserId: activeUid } : {}),
      title: "새 딜카드",
      region: "",
      use: "",
      priceBand: "",
      status: "draft",
      updatedAt: nowIso,
      updatedAtIso: nowIso,
      card4: { ...EMPTY_CARD4, generationSource: "ai_memo" },
      memoText: "",
      generationSource: "ai_memo",
      awaitingMemoGeneration: true,
    } as HydratedDealCardItem;
    userInteractedRef.current = true;
    setPendingMemoDeparture(null);
    activeMemoRuntimeRef.current = null;
    setActiveMemoRuntime(null);
    setMissingTargetDismissed(false);
    setSelectiveApplyPrompt(null);
    setReturnToPreSendLabel(null);
    setJustResyncedId(null);
    resolvedActiveIdRef.current = newId;
    userEditedIdsRef.current.add(newId);
    setJustRefilledTick(0);
    setSelectedMemoOnlyId(null);
    setMemoSaveStatus("idle");
    autosaveActionsRef.current.cancelPending();
    autosaveActionsRef.current.markClean({ ...EMPTY_CARD4, generationSource: "ai_memo" });
    const syncCreatedList = [newItem, ...itemsRef.current];
    itemsRef.current = syncCreatedList;
    persistItems(syncCreatedList);
    setItems((prev) => {
      const next = prev.some((it) => it.id === newId) ? prev : [newItem, ...prev];
      itemsRef.current = next;
      persistItems(next);
      return next;
    });
    setSelectedId(newId);
    setCurrentCard4({ ...EMPTY_CARD4, generationSource: "ai_memo" });
    setSyncedBuildingId(newId);
    pendingRouteQueryIdRef.current = newId;
    router.replace(`/broker/w/dealcards?buildingId=${encodeURIComponent(newId)}&tab=editor`);
    setTimeout(() => {
      memoTextareaRef.current?.focus();
    }, 30);
    showUndoToast({
      message: "새 딜카드 메모창을 열었어요. 메모를 적고 [메모로 딜카드 생성하기]를 눌러 보세요.",
      variant: "success",
    });
  }, [persistItems, router, showUndoToast]);

  const handleCreateNew = useCallback(() => {
    if (shouldGuardUnsavedMemoDeparture()) {
      setPendingMemoDeparture({
        label: "새 딜카드 메모창 열기",
        proceed: () => executeCreateNew(),
      });
      return;
    }
    executeCreateNew();
  }, [executeCreateNew, shouldGuardUnsavedMemoDeparture]);

  const handleFillSample = () => {
    const targetId =
      resolvedActiveId ||
      ensureDraftItemForActiveWorkspace({
        awaitingMemoGeneration: false,
        generationSource: "ai_memo",
      });
    const prevSnapshot: Card4Data = {
      ...effectiveCard4,
      points: [...effectiveCard4.points] as [string, string, string],
    };
    const prevMemo = activeItem?.memoText || "";
    const prevAwaiting = Boolean(activeItem?.awaitingMemoGeneration);
    handleCardChangeFor(
      targetId,
      { ...SAMPLE_CARD4 },
      {
        memoText: SAMPLE_MEMO_TEXT,
        generationSource: "ai_memo",
        awaitingMemoGeneration: false,
      }
    );
    showUndoToast({
      message: "예시 메모와 딜카드 내용을 채웠어요",
      undoAction: () => {
        void handleCardChangeFor(targetId, prevSnapshot, {
          memoText: prevMemo,
          awaitingMemoGeneration: prevAwaiting,
        });
      },
    });
  };

  const handleAutoMaskActiveCard = useCallback(() => {
    const targetId = resolvedActiveIdRef.current;
    if (!targetId) return;
    const base = currentCard4Ref.current;
    const prevSnapshot: Card4Data = {
      ...base,
      points: [...base.points] as [string, string, string],
    };
    let cleanedPts = cleanBlindPoints(base.points).map((p) =>
      repairDealCardLine(p)
    ) as [string, string, string];
    const cleanedHeadline = base.headline
      ? repairDealCardLine(cleanBlindPoints([base.headline])[0] ?? "")
      : base.headline;
    let cleanedRegion = cleanBlindPoints([base.region])[0] || base.region;
    const cleanedUse = cleanBlindPoints([base.use])[0] || base.use;
    const cleanedArea = base.area ? cleanBlindPoints([base.area])[0] : base.area;
    const cleanedPriceBand = base.priceBand
      ? cleanBlindPoints([base.priceBand])[0]
      : base.priceBand;

    let recheck = validateBlindPoints(cleanedPts, {
      region: cleanedRegion,
      assetType: cleanedUse,
    });
    if (recheck.violations.some((v) => v.keyword === "조합 단서")) {
      cleanedPts = cleanedPts.map((p) =>
        repairDealCardLine(
          p
            .replace(/도보\s*\d{1,2}\s*분/g, "역세권")
            .replace(/(?:^|\s)코너(?=\s|$|[·,])/g, " 가시성 우수")
            .replace(/역세권\s*역세권/g, "역세권")
            .trim()
        )
      ) as [string, string, string];
      recheck = validateBlindPoints(cleanedPts, {
        region: cleanedRegion,
        assetType: cleanedUse,
      });
    }
    if (recheck.requiresDongToGuFallback && recheck.suggestedRegion) {
      cleanedRegion = recheck.suggestedRegion;
    }

    handleCardChangeFor(targetId, {
      ...base,
      region: cleanedRegion,
      use: cleanedUse,
      area: cleanedArea,
      priceBand: cleanedPriceBand,
      ...(cleanedHeadline !== undefined ? { headline: cleanedHeadline } : {}),
      points: cleanedPts,
    });

    showUndoToast({
      message: "위치가 드러나는 표현을 자동으로 가렸어요",
      undoAction: () => {
        void handleCardChangeFor(targetId, prevSnapshot);
      },
    });
  }, [handleCardChangeFor, showUndoToast]);

  const handleSelectMemo = useCallback(
    (memoText: string) => {
      const trimmed = memoText.trim();
      if (!trimmed) return;
      if (selectedMemoOnly) {
        handleMemoTextChange(trimmed);
        return;
      }
      const targetId =
        resolvedActiveIdRef.current ||
        ensureDraftItemForActiveWorkspace({
          awaitingMemoGeneration: false,
          generationSource: "ai_memo",
          memoText: trimmed,
        });
      const targetItem = itemsRef.current.find((it) => it.id === targetId);
      const base = currentCard4Ref.current;
      const prevSnapshot: Card4Data = {
        ...base,
        points: [...base.points] as [string, string, string],
      };
      const prevMemo = targetItem?.memoText || "";
      const prevAwaiting = Boolean(targetItem?.awaitingMemoGeneration);

      const parsedCard4 = parseMemoIntoCard4(trimmed, base);
      handleCardChangeFor(targetId, parsedCard4, {
        memoText: trimmed,
        generationSource: "ai_memo",
        awaitingMemoGeneration: false,
      });

      // 불러온 메모에 대해 비차단으로 AI + 공공데이터(지번 포함 시) 고도화 생성을 즉시 이어서 반영
      void runHybridMemoGenerationApi(trimmed, base)
        .then((hybridCard4) => {
          if (!hybridCard4 || resolvedActiveIdRef.current !== targetId) return;
          handleCardChangeFor(targetId, hybridCard4, {
            memoText: trimmed,
            generationSource: "ai_memo",
            awaitingMemoGeneration: false,
          });
        })
        .catch((err) => {
          console.warn("[dealcards] 불러온 메모 AI 고도화 실패:", err);
          showUndoToast({
            message: "메모는 불러왔지만 자동 분석에 실패했어요. 직접 다듬거나 다시 눌러 주세요.",
            variant: "warning",
          });
        });
      showUndoToast({
        message: "불러온 메모로 딜카드 항목을 채우고 원본 메모를 연결했어요",
        variant: "success",
        undoAction: () => {
          void handleCardChangeFor(targetId, prevSnapshot, {
            memoText: prevMemo,
            awaitingMemoGeneration: prevAwaiting,
          });
        },
      });
    },
    [handleCardChangeFor, handleMemoTextChange, selectedMemoOnly, showUndoToast]
  );

  useEffect(() => {
    if ((isNewParam || isFreshParam) && !hasHandledNewRef.current) {
      hasHandledNewRef.current = true;
      handleCreateNew();
    }
  }, [isNewParam, isFreshParam, handleCreateNew]);

  const handleDuplicateItem = (source: BuildingListItem, e: React.MouseEvent) => {
    e.stopPropagation();
    const activeUid = currentUserIdRef.current;
    const newId = `bld-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const {
      canonicalId: _ignoredCanonical,
      buildingId: _ignoredBuilding,
      legacyId: _ignoredLegacy,
      ...sourceRest
    } = source as HydratedDealCardItem;
    void _ignoredCanonical;
    void _ignoredBuilding;
    void _ignoredLegacy;
    const nowIso = new Date().toISOString();
    const cloned: BuildingListItem = {
      ...sourceRest,
      id: newId,
      ...(activeUid ? { ownerUserId: activeUid } : {}),
      title: `${source.title} (사본)`,
      status: "draft",
      updatedAt: nowIso,
      updatedAtIso: nowIso,
      pairedMemoId: undefined,
      awaitingMemoGeneration: false,
      card4: {
        ...source.card4,
        pairedMemoId: undefined,
        headline: source.card4.headline ? repairDealCardLine(source.card4.headline) : "",
        card4_version: 1,
      },
    } as HydratedDealCardItem;
    userInteractedRef.current = true;
    setMissingTargetDismissed(false);
    setSelectiveApplyPrompt(null);
    setReturnToPreSendLabel(null);
    setJustResyncedId(null);
    resolvedActiveIdRef.current = newId;
    setSelectedMemoOnlyId(null);
    const syncClonedList = [cloned, ...itemsRef.current];
    itemsRef.current = syncClonedList;
    persistItems(syncClonedList);
    setItems((prev) => {
      const next = prev.some((it) => it.id === newId) ? prev : [cloned, ...prev];
      itemsRef.current = next;
      persistItems(next);
      return next;
    });
    setSelectedId(newId);
    setCurrentCard4(cloned.card4);
    setSyncedBuildingId(newId);
    pendingRouteQueryIdRef.current = newId;
    router.replace(`/broker/w/dealcards?buildingId=${encodeURIComponent(newId)}&tab=editor`);
    void fetch("/api/broker/workspace/summary", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert",
        buildingId: newId,
        card4: cloned.card4,
        memoText: cloned.memoText,
        generationSource: cloned.generationSource,
      }),
    })
      .then(async (res) => {
        if (!res.ok) return;
        const json = await res.json().catch(() => null);
        const savedVersion =
          typeof json?.version === "number"
            ? json.version
            : typeof json?.card4?.card4_version === "number"
            ? json.card4.card4_version
            : undefined;
        const promotedUuid = extractCanonicalUuid(json, newId);
        const effectiveId = promotedUuid && promotedUuid !== newId ? promotedUuid : newId;
        if (savedVersion !== undefined) {
          serverVersionByIdRef.current.set(effectiveId, savedVersion);
        }
        if (promotedUuid && promotedUuid !== newId) {
          promoteLegacyDealCardId(newId, promotedUuid, { savedSnapshot: cloned.card4 });
        } else {
          markServerSynced(newId);
        }
      })
      .catch((err) => {
        console.warn("[dealcards] 복제 딜카드 서버 저장 실패:", err);
        showUndoToast({
          message: "복제본의 서버 저장에 실패했어요. 편집 화면에서 [지금 저장]을 눌러 주세요.",
          variant: "warning",
        });
      });
    router.replace(`/broker/w/dealcards?buildingId=${encodeURIComponent(newId)}&tab=editor`);
    showUndoToast({
      message: `'${source.title}' 딜카드를 복제했어요`,
      variant: "success",
    });
  };

  const executeDeleteItem = (target: BuildingListItem) => {
    const targetAliases = getDealCardAliasIds(target as HydratedDealCardItem);
    const wasServerBacked = isServerBackedDealCardItem(target as HydratedDealCardItem);
    for (const aid of targetAliases) {
      (autosave as { cancelPending?: (k?: string) => void }).cancelPending?.(aid);
      unmarkServerSynced(aid);
      userEditedIdsRef.current.delete(aid);
      inFlightDeletedIdsRef.current.add(aid);
    }

    const prevSnapshot = [...itemsRef.current];
    const deletedIndex = prevSnapshot.findIndex((it) =>
      getDealCardAliasIds(it as HydratedDealCardItem).some((aid) =>
        targetAliases.includes(aid)
      )
    );
    const restoreSingleDeletedItem = () => {
      const current = [...itemsRef.current];
      const alreadyExists = current.some((it) =>
        getDealCardAliasIds(it as HydratedDealCardItem).some((aid) =>
          targetAliases.includes(aid)
        )
      );
      if (alreadyExists) return current;
      const insertAt =
        deletedIndex >= 0 ? Math.min(deletedIndex, current.length) : 0;
      const next = [...current];
      next.splice(insertAt, 0, target);
      return next;
    };
    const remaining = prevSnapshot.filter(
      (it) =>
        !getDealCardAliasIds(it as HydratedDealCardItem).some((aid) =>
          targetAliases.includes(aid)
        )
    );
    const isUnsavedBlankStarter = isBlankStarterDealCard(target) && !wasServerBacked;
    const prevSelectedId = resolvedActiveId;
    userInteractedRef.current = true;
    itemsRef.current = remaining;
    setItems(remaining);
    persistItems(remaining);

    if (remaining.length === 0) {
      resolvedActiveIdRef.current = null;
      pendingRouteQueryIdRef.current = null;
      lastSyncedQueryIdRef.current = null;
      setSelectedMemoOnlyId(null);
      setSelectedId(null);
      setCurrentCard4({ ...EMPTY_CARD4, generationSource: "ai_memo" });
      setSyncedBuildingId("");
      setMemoSaveStatus("idle");
      router.replace("/broker/w/dealcards?tab=editor");
    } else if (targetAliases.includes(resolvedActiveId || "")) {
      const nextActive = pickNewestDealCard(remaining) ?? remaining[0];
      if (nextActive) {
        resolvedActiveIdRef.current = nextActive.id;
        pendingRouteQueryIdRef.current = nextActive.id;
        lastSyncedQueryIdRef.current = nextActive.id;
        setSelectedId(nextActive.id);
        setCurrentCard4(nextActive.card4);
        setSyncedBuildingId(nextActive.id);
        router.replace(
          `/broker/w/dealcards?buildingId=${encodeURIComponent(nextActive.id)}&tab=editor`
        );
      }
    }

    if (isUnsavedBlankStarter) {
      showUndoToast({
        message: "빈 딜카드를 목록에서 삭제했어요.",
        variant: "success",
      });
      return;
    }

    const rollbackDelete = () => {
      for (const aid of targetAliases) {
        inFlightDeletedIdsRef.current.delete(aid);
      }
      userInteractedRef.current = true;
      const restoredList = restoreSingleDeletedItem();
      itemsRef.current = restoredList;
      setItems(restoredList);
      persistItems(restoredList);
      const restoreTargetId = prevSelectedId || target.id;
      const restoreTarget = restoredList.find((it) => it.id === restoreTargetId) || target;
      resolvedActiveIdRef.current = restoreTarget.id;
      setSelectedId(restoreTarget.id);
      setCurrentCard4(restoreTarget.card4);
      setSyncedBuildingId(restoreTarget.id);
      router.replace(
        `/broker/w/dealcards?buildingId=${encodeURIComponent(restoreTarget.id)}&tab=editor`
      );
    };

    void fetch("/api/broker/workspace/summary", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "delete",
        buildingId: target.id,
      }),
    })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Delete failed (${res.status})`);
        }
        showUndoToast({
          message: `'${target.title || "새 딜카드"}' 딜카드를 삭제했어요`,
          undoAction: () => {
            for (const aid of targetAliases) {
              inFlightDeletedIdsRef.current.delete(aid);
            }
            userInteractedRef.current = true;
            const restoredList = restoreSingleDeletedItem();
            itemsRef.current = restoredList;
            setItems(restoredList);
            persistItems(restoredList);
            setSelectedMemoOnlyId(null);
            setSelectedId(target.id);
            setCurrentCard4(target.card4);
            setSyncedBuildingId(target.id);
            router.replace(
              `/broker/w/dealcards?buildingId=${encodeURIComponent(target.id)}&tab=editor`
            );
            void fetch("/api/broker/workspace/summary", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "restore",
                buildingId: target.id,
                card4: target.card4,
              }),
            })
              .then((restoreRes) => {
                if (!restoreRes.ok) {
                  throw new Error(`Restore failed (${restoreRes.status})`);
                }
                markServerSynced(target.id);
              })
              .catch(() => {
                showUndoToast({
                  message: "서버 반영에 실패했습니다. 복원 상태를 확인한 뒤 동기화해 주세요.",
                  variant: "destructive",
                });
              });
          },
        });
      })
      .catch(() => {
        rollbackDelete();
        showUndoToast({
          message: "서버 반영에 실패했습니다. 삭제를 취소하고 이전 딜카드를 복구했어요.",
          variant: "destructive",
        });
      });
  };

  const handleDeleteItem = (target: BuildingListItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (items.length === 1 && isBlankStarterDealCard(target)) {
      executeDeleteItem(target);
      return;
    }
    setPendingDeleteModal({ kind: "dealcard", target });
  };

  const executeDeleteUnconvertedMemo = (memo: UnconvertedMemoItem) => {
    const prevSnapshot = [...unconvertedMemos];
    const remaining = unconvertedMemos.filter((m) => m.id !== memo.id);
    const prevMemoOnlyId = selectedMemoOnlyId;
    setUnconvertedMemos(remaining);
    persistUnconvertedMemos(remaining);
    if (selectedMemoOnlyId === memo.id) {
      setSelectedMemoOnlyId(null);
    }

    void fetch("/api/broker/workspace/summary", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "delete_memo",
        memoId: memo.id,
      }),
    })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Delete memo failed (${res.status})`);
        }
        showUndoToast({
          message: "미생성 메모를 목록에서 숨겼어요",
          undoAction: () => {
            setUnconvertedMemos(prevSnapshot);
            persistUnconvertedMemos(prevSnapshot);
            setSelectedMemoOnlyId(memo.id);
            void fetch("/api/broker/workspace/summary", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "restore_memo",
                memoId: memo.id,
                memoText: memo.memoText,
                routingType: memo.routingType,
              }),
            })
              .then((restoreRes) => {
                if (!restoreRes.ok) {
                  throw new Error(`Restore memo failed (${restoreRes.status})`);
                }
              })
              .catch(() => {
                showUndoToast({
                  message: "서버 반영에 실패했습니다. 메모 복원을 다시 시도해 주세요.",
                  variant: "destructive",
                });
              });
          },
        });
      })
      .catch(() => {
        setUnconvertedMemos(prevSnapshot);
        persistUnconvertedMemos(prevSnapshot);
        if (prevMemoOnlyId === memo.id) {
          setSelectedMemoOnlyId(memo.id);
        }
        showUndoToast({
          message: "서버 반영에 실패했습니다. 메모 삭제를 취소했어요.",
          variant: "destructive",
        });
      });
  };

  const handleDeleteUnconvertedMemo = (memo: UnconvertedMemoItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setPendingDeleteModal({ kind: "memo", target: memo });
  };

  const toggleGroupCollapse = (group: DealCardOriginGroup) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [group]: !prev[group],
    }));
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchesDealCardPostureTab = useCallback(
    (it: BuildingListItem, filter: "all" | "income" | "owner_value") => {
      const itemPosture = it.card4.posture || "income";
      return (
        filter === "all" ||
        (filter === "income" && itemPosture === "income") ||
        (filter === "owner_value" &&
          (itemPosture === "owner_occupied" || itemPosture === "value_add"))
      );
    },
    []
  );

  const filteredDealCards = items
    .filter((it) => {
      const searchable = [
        it.title,
        it.region,
        it.use,
        it.priceBand,
        it.card4.region || "",
        it.card4.use || "",
        it.card4.priceBand || "",
        it.card4.headline || "",
        it.card4.points.join(" "),
        it.memoText || "",
      ]
        .join(" ")
        .toLowerCase();
      const matchesQuery = !normalizedQuery || searchable.includes(normalizedQuery);
      return matchesQuery && matchesDealCardPostureTab(it, postureFilter);
    })
    .slice()
    .sort((a, b) => {
      const tierOpts = {
        activeId: resolvedActiveId,
        userInteracted: userInteractedRef.current,
      };
      const tierDiff =
        computeDealCardListTier(a, tierOpts) - computeDealCardListTier(b, tierOpts);
      if (tierDiff !== 0) return tierDiff;
      const tb =
        Date.parse((b as HydratedDealCardItem).updatedAtIso || "") || toListTime(b.updatedAt);
      const ta =
        Date.parse((a as HydratedDealCardItem).updatedAtIso || "") || toListTime(a.updatedAt);
      return tb - ta;
    });

  const handleDealCardPostureFilterChange = (
    nextFilter: "all" | "income" | "owner_value"
  ) => {
    setPostureFilter(nextFilter);
  };

  const aiMemoDealCards = filteredDealCards.filter(
    (it) => classifyDealCardOriginGroup(it) === "ai_memo"
  );
  const manualDealCards = filteredDealCards.filter(
    (it) => classifyDealCardOriginGroup(it) === "manual"
  );

  const convertedMemoIds = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) {
      if (it.pairedMemoId) set.add(it.pairedMemoId);
      if (it.card4?.pairedMemoId) set.add(it.card4.pairedMemoId);
    }
    return set;
  }, [items]);

  const hiddenNonDealMemoCount = unconvertedMemos.filter(
    (m) => !convertedMemoIds.has(m.id) && !isDealCandidateMemo(m.routingType, false)
  ).length;

  const filteredUnconvertedMemos = unconvertedMemos.filter((m) => {
    if (convertedMemoIds.has(m.id)) return false;
    if (!isDealCandidateMemo(m.routingType, showOtherMemos)) return false;
    if (!normalizedQuery) return true;
    const searchable = `${m.memoText} ${m.routingSummary || ""}`.toLowerCase();
    return searchable.includes(normalizedQuery);
  });

  const totalVisibleCount =
    originGroupFilter === "ai_memo"
      ? aiMemoDealCards.length
      : originGroupFilter === "unconverted_memo"
      ? filteredUnconvertedMemos.length
      : originGroupFilter === "manual"
      ? manualDealCards.length
      : postureFilter !== "all"
      ? filteredDealCards.length
      : filteredDealCards.length + filteredUnconvertedMemos.length;

  const isBlankCard =
    !effectiveCard4.region?.trim() &&
    !effectiveCard4.use?.trim() &&
    !effectiveCard4.priceBand?.trim();

  const isSingleUntouchedStarter = false;

  const statutoryMissingLabels = useMemo(() => {
    if (!brokerProfile) return [] as string[];
    const missing: string[] = [];
    if (!brokerProfile.company?.trim() && !brokerProfile.officeName?.trim()) {
      missing.push("중개사무소 명칭");
    }
    if (!brokerProfile.officeAddress?.trim()) {
      missing.push("중개사무소 소재지");
    }
    if (!brokerProfile.phone?.trim()) {
      missing.push("연락처(전화번호)");
    }
    if (!brokerProfile.officeRegNumber?.trim() && !brokerProfile.registrationNo?.trim()) {
      missing.push("중개사무소 등록번호");
    }
    if (!brokerProfile.representativeName?.trim()) {
      missing.push("개업공인중개사(대표자) 성명");
    }
    return missing;
  }, [brokerProfile]);

  const isAwaitingMemoGeneration = Boolean(
    selectedMemoOnly || !activeItem || activeItem?.awaitingMemoGeneration
  );

  const activeMemoText = selectedMemoOnly
    ? selectedMemoOnly.memoText
    : activeItem?.memoText || "";

  const activeGenerationSource: DealCardGenerationSource = selectedMemoOnly
    ? "ai_memo"
    : classifyDealCardOriginGroup(activeItem || {});

  const isSampleCard =
    !selectedMemoOnly &&
    !isBlankCard &&
    isSampleDealCardItem(activeItem, syncedServerIds);

  const editorTargetId = resolvedActiveId || "";

  const hasAnyPreviewContent = Boolean(
    effectiveCard4.region?.trim() ||
      effectiveCard4.use?.trim() ||
      effectiveCard4.area?.trim() ||
      effectiveCard4.priceBand?.trim() ||
      effectiveCard4.headline?.trim() ||
      effectiveCard4.points.some((p) => Boolean(p?.trim()))
  );

  const isDealCardPreGeneration = Boolean(
    (isAwaitingMemoGeneration || !resolvedActiveId) && !hasAnyPreviewContent
  );

  const hasSnapshotDiffFromPublished = Boolean(
    activeItem?.status === "sent" &&
      ((activeItem as HydratedDealCardItem | null)?.hasUnpublishedEdits ||
        hasCustomerVisibleCard4Diff(
          activeItem?.publishedCard4,
          effectiveCard4,
          activeItem?.publishedHeadline,
        ))
  );

  const isSentDirty = Boolean(
    resolvedActiveId &&
      activeItem?.status === "sent" &&
      (dirtySentIds.has(resolvedActiveId) || hasSnapshotDiffFromPublished)
  );

  const dealCardPreviewLifecycle: PreviewLifecycleState = isDealCardPreGeneration
    ? "pre_generation"
    : activeItem?.status === "sent"
    ? isSentDirty
      ? "published_dirty"
      : "published_clean"
    : "live_draft";

  const handleEnsureCanonicalDealId = useCallback(async (): Promise<string | null> => {
    const currentId = resolvedActiveIdRef.current;
    if (!currentId) return null;
    if (UUID_RE.test(currentId)) return currentId;

    const item = itemsRef.current.find((it) => it.id === currentId) as
      | HydratedDealCardItem
      | undefined;
    const existingUuid =
      (item?.canonicalId && UUID_RE.test(item.canonicalId) ? item.canonicalId : null) ||
      (item?.buildingId && UUID_RE.test(item.buildingId) ? item.buildingId : null);
    if (existingUuid) {
      return promoteLegacyDealCardId(currentId, existingUuid);
    }

    if (
      syncedServerIds.has(currentId) ||
      canonicalPromotionAttemptedRef.current.has(currentId) ||
      isSampleDealCardItem(item) ||
      item?.awaitingMemoGeneration
    ) {
      return currentId;
    }

    canonicalPromotionAttemptedRef.current.add(currentId);
    if (autosave.dirty) {
      await autosave.flush().catch(() => false);
    }
    const postFlushId = resolvedActiveIdRef.current;
    if (postFlushId && UUID_RE.test(postFlushId)) {
      return postFlushId;
    }
    if (postFlushId && !syncedServerIds.has(postFlushId)) {
      try {
        await performServerSave({ id: postFlushId, data: currentCard4Ref.current });
      } catch {
        // Non-blocking fallback
      }
    }
    return resolvedActiveIdRef.current || currentId;
  }, [autosave, performServerSave, promoteLegacyDealCardId, syncedServerIds]);

  const liveCanonicalId = (() => {
    const item = activeItem as HydratedDealCardItem | null;
    if (item?.canonicalId && UUID_RE.test(item.canonicalId)) return item.canonicalId;
    if (item?.buildingId && UUID_RE.test(item.buildingId)) return item.buildingId;
    return resolvedActiveId;
  })();

  const dealCardLiveUrl =
    liveCanonicalId && activeItem?.status === "sent"
      ? `/dc/${encodeURIComponent(liveCanonicalId)}`
      : null;

  const linkedImTarget = useMemo(
    () =>
      resolveLinkedImTarget(
        activeItem as HydratedDealCardItem | null,
        accountIms
      ),
    [activeItem, accountIms]
  );

  const activeLinkedImSummary = useMemo(() => {
    if (!activeItem) return null;
    if (linkedImTarget.status === "linked" && linkedImTarget.matchedIm) {
      const m = linkedImTarget.matchedIm;
      return (
        (m.buildingId && linkedImByBuildingId[m.buildingId]) ||
        linkedImByBuildingId[m.id] ||
        (m.canonicalId && linkedImByBuildingId[m.canonicalId]) || {
          buildingId: m.buildingId || m.id,
          title: m.title ?? undefined,
        }
      );
    }
    if (accountIms.length > 0) {
      return null;
    }
    return (
      getDealCardAliasIds(activeItem as HydratedDealCardItem)
        .map((aid) => linkedImByBuildingId[aid])
        .find(Boolean) ?? null
    );
  }, [activeItem, accountIms.length, linkedImByBuildingId, linkedImTarget]);

  const handleOpenImTarget = useCallback(
    async (href: string) => {
      const targetHref =
        href.includes("/broker/w/im") && !href.includes("from=")
          ? `${href}${href.includes("?") ? "&" : "?"}from=dealcard`
          : href;
      const cardId = resolvedActiveIdRef.current;
      if (!cardId) {
        router.push(targetHref);
        return;
      }
      href = targetHref;

      if (
        pendingImNavRef.current &&
        pendingImNavRef.current.cardId === cardId &&
        pendingImNavRef.current.href === href
      ) {
        return pendingImNavRef.current.promise;
      }

      const isAlreadyClean =
        syncedServerIds.has(cardId) &&
        !autosaveRef.current.dirty &&
        autosaveRef.current.status !== "saving" &&
        autosaveRef.current.status !== "error" &&
        autosaveRef.current.status !== "offline" &&
        (autosaveRef.current.status === "idle" || autosaveRef.current.status === "saved") &&
        !conflictRecoveryRef.current;
      if (isAlreadyClean) {
        router.push(href);
        return;
      }

      const mySeq = ++navSeqRef.current;
      const baselineJson = JSON.stringify(currentCard4Ref.current);
      setSaveNavError(null);

      const navPromise = (async () => {
        const ok = await autosaveRef.current.flush().catch(() => false);
        if (!ok) {
          if (!conflictRecoveryRef.current) {
            setSaveNavError("저장에 실패해 제안서(IM)로 이동하지 못했습니다. 다시 저장해 주세요.");
          }
          return;
        }
        if (navSeqRef.current !== mySeq || resolvedActiveIdRef.current !== cardId) {
          return;
        }
        const latestJson = JSON.stringify(currentCard4Ref.current);
        if (latestJson !== baselineJson) {
          setSaveNavError("저장 중 추가 수정이 있어 이동을 멈췄습니다. 다시 저장해 주세요.");
          return;
        }
        router.push(href);
      })().finally(() => {
        if (pendingImNavRef.current?.promise === navPromise) {
          pendingImNavRef.current = null;
        }
      });

      pendingImNavRef.current = { cardId, href, promise: navPromise };
      return navPromise;
    },
    [router, syncedServerIds]
  );

  const activeItemLabel = selectedMemoOnly
    ? "미생성 매물 메모"
    : activeItem?.card4?.headline?.trim() || activeItem?.title || null;

  const activeFieldDiffs = useMemo(() => {
    if (dealCardPreviewLifecycle !== "published_dirty") return [];
    const liveSnap =
      activeItem?.publishedCard4 ??
      (activeItem?.publishedHeadline
        ? { ...effectiveCard4, headline: activeItem.publishedHeadline }
        : null);
    return computeDealCardFieldDiffs(liveSnap, effectiveCard4);
  }, [dealCardPreviewLifecycle, activeItem, effectiveCard4]);

  const activeReadiness = useMemo(
    () =>
      evaluateDealCardReadiness(effectiveCard4, {
        awaitingMemoGeneration: activeItem?.awaitingMemoGeneration,
      }),
    [effectiveCard4, activeItem?.awaitingMemoGeneration]
  );

  const handleCopyResyncedSummary = useCallback(async () => {
    if (!dealCardLiveUrl) return;
    const fullUrl = `${getSiteOrigin()}${dealCardLiveUrl}`;
    const regionStr =
      resolvePublicDealCardRegion(effectiveCard4) || effectiveCard4.region?.trim() || "";
    const areaStr = resolvePublicDealCardArea(effectiveCard4);
    const headlineStr =
      repairDealCardLine(effectiveCard4.headline) || generateAiOgHeadline(effectiveCard4);
    const specLine = [regionStr, effectiveCard4.use, areaStr, effectiveCard4.priceBand]
      .map((s) => (s || "").trim())
      .filter(Boolean)
      .join(" · ");
    const validPts = (effectiveCard4.points || [])
      .map((p) => (p || "").trim())
      .filter(Boolean)
      .slice(0, 3);
    const summaryText = [
      `[매물 핵심 요약] ${headlineStr}`,
      ...(specLine ? [specLine] : []),
      ...validPts.map((p) => `• ${p}`),
      `▶ 매물 요약 바로 보기: ${fullUrl}`,
    ].join("\n");
    const ok = await copyText(summaryText);
    showUndoToast({
      message: ok
        ? "바뀐 요약문과 링크를 복사했어요. 카톡 대화창에 붙여넣어 보내세요."
        : "복사에 실패했습니다. 다시 시도해 주세요.",
      variant: ok ? "success" : "destructive",
    });
  }, [dealCardLiveUrl, effectiveCard4, showUndoToast]);

  const listSlot = (
    <DealCardListColumn
      totalVisibleCount={totalVisibleCount}
      searchQuery={searchQuery}
      viewMode={viewMode}
      originGroupFilter={originGroupFilter}
      postureFilter={postureFilter}
      collapsedGroups={collapsedGroups}
      showOtherMemos={showOtherMemos}
      hiddenNonDealMemoCount={hiddenNonDealMemoCount}
      aiMemoDealCards={aiMemoDealCards}
      manualDealCards={manualDealCards}
      filteredDealCards={filteredDealCards}
      filteredUnconvertedMemos={filteredUnconvertedMemos}
      resolvedActiveId={resolvedActiveId}
      selectedMemoOnly={selectedMemoOnly}
      syncedServerIds={syncedServerIds}
      ownerUserId={currentUserIdRef.current}
      isSingleUntouchedStarter={isSingleUntouchedStarter}
      isHydrated={isHydrated}
      loadError={summaryLoadError}
      activeItemLabel={activeItemLabel}
      onRetryLoad={() => {
        void handleManualSync();
      }}
      onCreateNew={handleCreateNew}
      onSearchChange={setSearchQuery}
      onViewModeChange={setViewMode}
      onOriginGroupFilterChange={setOriginGroupFilter}
      onPostureFilterChange={handleDealCardPostureFilterChange}
      onToggleGroupCollapse={toggleGroupCollapse}
      onToggleShowOtherMemos={() => setShowOtherMemos((prev) => !prev)}
      onSelectDealCard={(id) => selectDealCard(id)}
      onSelectUnconvertedMemo={selectUnconvertedMemo}
      onDuplicateItem={handleDuplicateItem}
      onDeleteItem={handleDeleteItem}
      onGenerateFromMemo={(memo) => {
        void handleGenerateFromMemo(memo);
      }}
      onDeleteUnconvertedMemo={handleDeleteUnconvertedMemo}
    />
  );

  const handleCopyInlineLiveUrl = async (urlPath: string) => {
    const origin = getSiteOrigin();
    const fullUrl = urlPath.startsWith("/") ? `${origin}${urlPath}` : urlPath;
    const ok = await copyText(fullUrl);
    showUndoToast({
      message: ok
        ? "링크를 복사했어요. 카카오톡에 붙여넣어 보내세요."
        : "링크 복사에 실패했습니다. 다시 시도해 주세요.",
      variant: ok ? "success" : "destructive",
    });
  };

  const activeConflict =
    conflictRecovery &&
    resolvedActiveId &&
    (conflictRecovery.cardId === resolvedActiveId ||
      (activeItem as HydratedDealCardItem | null)?.canonicalId === conflictRecovery.cardId ||
      (activeItem as HydratedDealCardItem | null)?.legacyId === conflictRecovery.cardId)
      ? conflictRecovery
      : null;

  const activeMemoPersistenceBanner = useMemo((): MemoOnlyPersistenceBanner | null => {
    if (!isAwaitingMemoGeneration) return null;
    const typedMemo = selectedMemoOnly as Ux02ScopedMemoItem | null;
    const activeTargetKey =
      typedMemo?.id || (activeItem?.awaitingMemoGeneration ? activeItem.id : "") || "__capture__";
    const curOwner = normalizeWorkspaceUserId(currentUserIdRef.current);

    if (
      activeMemoRuntime &&
      normalizeWorkspaceUserId(activeMemoRuntime.ownerUserId) === curOwner &&
      (activeMemoRuntime.targetKey === activeTargetKey ||
        activeMemoRuntime.memoId === activeTargetKey ||
        activeMemoRuntime.originTempId === activeTargetKey ||
        (!typedMemo && !activeItem && activeMemoRuntime.targetKey === "__capture__"))
    ) {
      const meta = logicalMemoMetaByTargetRef.current.get(activeTargetKey);
      const currentSeq = meta?.editSeq ?? activeMemoRuntime.requestSeq;
      if (activeMemoRuntime.serverPhase === "saving") {
        return {
          kind: "saving",
          deviceSaved: activeMemoRuntime.deviceSaved,
          canRetry: currentSeq > activeMemoRuntime.requestSeq,
          onRetrySave: () => {
            void handleSaveMemoOnly();
          },
        };
      }
      if (activeMemoRuntime.serverPhase === "saved") {
        return {
          kind: "saved",
          deviceSaved: activeMemoRuntime.deviceSaved,
          savedAtIso: activeMemoRuntime.serverSavedAt,
        };
      }
      if (activeMemoRuntime.serverPhase === "rejected") {
        return activeMemoRuntime.deviceSaved
          ? {
              kind: "device_only_rejected",
              deviceSaved: true,
              canRetry: true,
              onRetrySave: () => {
                void handleSaveMemoOnly();
              },
            }
          : {
              kind: "both_failed",
              deviceSaved: false,
              canRetry: true,
              onRetrySave: () => {
                void handleSaveMemoOnly();
              },
            };
      }
      if (activeMemoRuntime.serverPhase === "uncertain") {
        return {
          kind: "uncertain",
          deviceSaved: activeMemoRuntime.deviceSaved,
          canRetry: true,
          onRetrySave: () => {
            void handleSaveMemoOnly();
          },
        };
      }
    }

    if (typedMemo?.serverSyncStatus === "rejected") {
      return {
        kind: "device_only_rejected",
        deviceSaved: true,
        canRetry: true,
        onRetrySave: () => {
          void handleSaveMemoOnly();
        },
      };
    }
    if (typedMemo?.serverSyncStatus === "uncertain") {
      return {
        kind: "uncertain",
        deviceSaved: true,
        canRetry: true,
        onRetrySave: () => {
          void handleSaveMemoOnly();
        },
      };
    }
    if (typedMemo?.serverSyncStatus === "saved" && typedMemo.serverSavedAt) {
      return {
        kind: "saved",
        deviceSaved: true,
        savedAtIso: typedMemo.serverSavedAt,
      };
    }

    return null;
  }, [
    activeItem,
    activeMemoRuntime,
    handleSaveMemoOnly,
    isAwaitingMemoGeneration,
    selectedMemoOnly,
  ]);

  const editorSlot = (
    <div className="space-y-3">
      {pendingMemoDeparture && (
        <div
          role="alertdialog"
          aria-labelledby="memo-departure-guard-title"
          data-testid="memo-unsaved-departure-guard"
          className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-rose-950 space-y-2.5"
        >
          <p id="memo-departure-guard-title" className="text-sm font-extrabold text-[#991B1B] break-keep">
            아직 보관되지 않은 메모가 있어요. 지금 다른 화면으로 이동하면 입력한 내용이 사라질 수 있습니다.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="memo-departure-continue-editing-btn"
              onClick={() => {
                setPendingMemoDeparture(null);
                setTimeout(() => {
                  memoTextareaRef.current?.focus();
                }, 20);
              }}
              className="min-h-[44px] px-3.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-sm font-bold text-white cursor-pointer"
            >
              계속 쓰기
            </button>
            <button
              type="button"
              data-testid="memo-departure-retry-save-btn"
              onClick={() => {
                void handleSaveMemoOnly();
              }}
              className="min-h-[44px] px-3.5 py-1.5 rounded-lg border border-rose-400 bg-white hover:bg-rose-100 text-sm font-bold text-[#991B1B] cursor-pointer"
            >
              다시 저장
            </button>
            <button
              type="button"
              data-testid="memo-departure-discard-btn"
              onClick={() => {
                const action = pendingMemoDeparture.proceed;
                const activeTargetKey =
                  selectedMemoOnly?.id || resolvedActiveIdRef.current || "";
                if (activeTargetKey) {
                  memoUntouchedSinceSaveByTargetRef.current.set(activeTargetKey, true);
                }
                activeMemoRuntimeRef.current = null;
                setActiveMemoRuntime(null);
                setPendingMemoDeparture(null);
                action();
              }}
              className="min-h-[44px] px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-sm font-semibold text-slate-700 cursor-pointer"
            >
              저장 안 하고 이동
            </button>
          </div>
        </div>
      )}
      {activeConflict && (
        <div
          role="alert"
          data-testid="dealcard-version-conflict-banner"
          className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-rose-950 space-y-2"
        >
          <p className="text-sm font-extrabold text-[#991B1B]">
            ⚠ 다른 창에서 변경됨 — 현재 편집본을 보호하기 위해 자동으로 덮어쓰지 않았습니다
            {typeof activeConflict.serverVersion === "number"
              ? ` (서버 v${activeConflict.serverVersion})`
              : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="dealcard-conflict-check-server-btn"
              onClick={() => {
                setConflictRecovery(null);
                setSaveNavError(null);
                void handleManualSync({ silent: false, skipFlush: true });
              }}
              className="min-h-[44px] px-3.5 py-1.5 rounded-lg bg-white border border-rose-300 hover:bg-rose-100 text-sm font-bold text-[#991B1B] cursor-pointer"
            >
              서버 버전 확인
            </button>
            <button
              type="button"
              data-testid="dealcard-conflict-recover-draft-btn"
              onClick={() => {
                const draftToKeep = activeConflict.localDraft;
                setConflictRecovery(null);
                setSaveNavError(null);
                if (resolvedActiveIdRef.current) {
                  setCurrentCard4(draftToKeep);
                  currentCard4Ref.current = draftToKeep;
                  if (typeof activeConflict.serverVersion === "number") {
                    serverVersionByIdRef.current.set(
                      resolvedActiveIdRef.current,
                      activeConflict.serverVersion
                    );
                  }
                }
                showUndoToast({
                  message: "작성 중이던 편집본을 그대로 남겼습니다. 확인 후 다시 저장해 주세요.",
                });
              }}
              className="min-h-[44px] px-3.5 py-1.5 rounded-lg bg-[#991B1B] hover:bg-rose-900 text-sm font-bold text-white cursor-pointer"
            >
              편집본 회수
            </button>
          </div>
        </div>
      )}
      {!activeConflict && (saveNavError || autosave.status === "error") && (
        <div
          role="alert"
          data-testid="dealcard-save-error-banner"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-amber-950 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="text-sm font-bold break-keep">
            ⚠ {saveNavError || "저장에 실패했습니다. 입력 내용은 유지되고 있습니다."}
          </span>
          <button
            type="button"
            data-testid="dealcard-retry-save-btn"
            onClick={() => {
              setSaveNavError(null);
              void handleFlushSave();
            }}
            className="min-h-[44px] px-3.5 py-1.5 rounded-lg border border-amber-400 bg-white hover:bg-amber-100 text-sm font-bold text-amber-950 cursor-pointer shrink-0"
          >
            다시 저장
          </button>
        </div>
      )}
    <DealCardEditorColumn
      selectedMemoOnly={selectedMemoOnly}
      activeItem={activeItem}
      liveCanonicalId={liveCanonicalId}
      isSampleCard={isSampleCard}
      isBlankCard={isBlankCard}
      isAwaitingMemoGeneration={isAwaitingMemoGeneration}
      hasSavedMemos={unconvertedMemos.length > 0 || totalVisibleCount > 0}
      activeMemoText={activeMemoText}
      isGeneratingFromMemo={isGeneratingFromMemo}
      justRefilledTick={justRefilledTick}
      memoSaveStatus={memoSaveStatus}
      memoPersistenceBanner={activeMemoPersistenceBanner}
      activeGenerationSource={activeGenerationSource}
      memoTextareaRef={memoTextareaRef}
      editorTargetId={editorTargetId}
      effectiveCard4={effectiveCard4}
      publishedHeadline={activeItem?.publishedHeadline ?? null}
      fieldDiffs={activeFieldDiffs}
      previewLifecycle={dealCardPreviewLifecycle}
      liveUrl={dealCardLiveUrl}
      publishError={publishError}
      isTargetMissing={isTargetMissing}
      onPickOtherFromMissing={() => {
        if (typeof window !== "undefined") {
          const mobileListTab = document.querySelector<HTMLButtonElement>(
            '[data-testid="ws-mobile-tab-list"]'
          );
          mobileListTab?.click();
          const searchEl = document.getElementById(
            "dealcard-search-input"
          ) as HTMLInputElement | null;
          searchEl?.focus?.();
        }
      }}
      onNewMemoFromMissing={handleCreateNew}
      managementName={activeItem?.managementName || ""}
      internalCode={activeItem?.internalCode || ""}
      exactAddress={activeItem?.exactAddress || ""}
      pnu={activeItem?.pnu || ""}
      onPrivateMetaChange={handlePrivateMetaChange}
      isCreatingIm={isCreatingLinkedIm}
      imCreateError={imCreateError}
      onCreateLinkedIm={() => {
        void handleCreateLinkedIm();
      }}
      selectiveApplyPrompt={selectiveApplyPrompt}
      onLogDelivery={handleLogDelivery}
      returnToPreSendLabel={returnToPreSendLabel}
      onReturnToPreSend={() => {
        setReturnToPreSendLabel(null);
        setIsPreSendOpen(true);
      }}
      onPreviewPoint={(idx) => {
        setPreviewViewFilter("detail");
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("workspace:open-preview", {
              detail: {
                focusSelector: `[data-testid="dealcard-postit-preview-item-${idx}"]`,
              },
            })
          );
        }
      }}
      onResyncPublished={() => {
        void handleResyncSentDealCard();
      }}
      onCopyLiveUrl={(url) => {
        void handleCopyInlineLiveUrl(url);
      }}
      onCreateNew={handleCreateNew}
      onFillSample={handleFillSample}
      onMemoTextChange={handleMemoTextChange}
      onGenerateFromMemo={() => {
        void handleGenerateFromMemo();
      }}
      onSaveMemoOnly={() => {
        void handleSaveMemoOnly();
      }}
      onSkipMemoManual={handleSkipMemoManual}
      onOpenMemoImportModal={() => setIsMemoModalOpen(true)}
      onCardChange={(targetId, next) => handleCardChangeFor(targetId, next)}
      onHeadlineOnlyChange={(targetId, headline) =>
        handleHeadlineOnlyChangeFor(targetId, headline)
      }
      onFocusEditorUnit={notifyDealCardEditorFocus}
      onOpenImForBuilding={(buildingId) => {
        void handleOpenImTarget(`/broker/w/im?buildingId=${encodeURIComponent(buildingId)}`);
      }}
      imTargetHref={linkedImTarget.href}
      imTargetStatus={linkedImTarget.status}
      onOpenImTarget={(href) => {
        void handleOpenImTarget(href);
      }}
      areaBasisNotice={resolvedActiveId ? areaBasisConflictById[resolvedActiveId] ?? null : null}
      onSelectAreaBasis={(basis) => {
        if (!resolvedActiveId) return;
        const notice = areaBasisConflictById[resolvedActiveId];
        if (!notice) return;
        const latest = currentCard4Ref.current;
        handleCardChangeFor(resolvedActiveId, {
          ...latest,
          area: basis === "manual" ? notice.manualLabel : notice.ledgerLabel,
          areaBasis: basis,
        });
      }}
      linkedImSummary={activeLinkedImSummary}
    />
    </div>
  );

  const hasMemoText = Boolean(
    (selectedMemoOnly?.memoText || activeItem?.memoText || "").trim().length > 0,
  );

  const previewSlot = (
    <DealCardPreviewColumn
      lifecycle={dealCardPreviewLifecycle}
      liveUrl={dealCardLiveUrl}
      isPreGeneration={isDealCardPreGeneration}
      hasMemoText={hasMemoText}
      isTargetMissing={isTargetMissing}
      effectiveCard4={effectiveCard4}
      publishedCard4={activeItem?.publishedCard4 ?? null}
      publishedHeadline={activeItem?.publishedHeadline ?? null}
      fieldDiffs={activeFieldDiffs}
      justResynced={Boolean(justResyncedId && justResyncedId === resolvedActiveId)}
      onCopyResyncedSummary={() => {
        void handleCopyResyncedSummary();
      }}
      linkedImSummary={activeLinkedImSummary}
      dealId={
        liveCanonicalId ||
        (activeItem as HydratedDealCardItem | null)?.buildingId ||
        activeItem?.id ||
        selectedId ||
        undefined
      }
      brokerProfile={brokerProfile}
      activeUnitId={activeDealCardUnitId}
      selectedMemoOnly={selectedMemoOnly}
      publishError={publishError}
      viewFilter={previewViewFilter}
      onViewFilterChange={setPreviewViewFilter}
      hideModeTabs={true}
      onInlineChangeHeadline={(nextHeadline) => {
        handleHeadlineOnlyChangeFor(editorTargetId, nextHeadline);
      }}
      onInlineChangePoint={(pointIdx, nextPoint) => {
        const nextPoints: [string, string, string] = [
          effectiveCard4.points[0] || "",
          effectiveCard4.points[1] || "",
          effectiveCard4.points[2] || "",
        ];
        nextPoints[pointIdx] = nextPoint;
        handleCardChangeFor(editorTargetId, {
          ...effectiveCard4,
          points: nextPoints,
        });
      }}
      imTargetHref={linkedImTarget.href}
      imTargetStatus={linkedImTarget.status}
      isCreatingIm={isCreatingLinkedIm}
      onCreateLinkedIm={() => {
        void handleCreateLinkedIm();
      }}
      onOpenImTarget={(href) => {
        void handleOpenImTarget(href);
      }}
      onStartInput={() => {
        if (typeof window !== "undefined" && window.innerWidth < 1280) {
          window.dispatchEvent(new CustomEvent("workspace:focus-editor"));
        }
        memoTextareaRef.current?.focus();
        if (typeof window !== "undefined") {
          window.setTimeout(() => {
            memoTextareaRef.current?.focus();
            memoTextareaRef.current?.scrollIntoView?.({
              behavior: "smooth",
              block: "center",
            });
          }, 60);
        }
      }}
      onResyncPublished={() => {
        void handleResyncSentDealCard();
      }}
      onEnsureCanonicalId={() => handleEnsureCanonicalDealId()}
      onSkipMemoManual={handleSkipMemoManual}
      onFillSample={handleFillSample}
      onActivateUnit={handleActivatePreviewUnit}
    />
  );

  const missingDealCardCoreFields: string[] = [];
  if (!effectiveCard4.region?.trim()) missingDealCardCoreFields.push("지역");
  if (!effectiveCard4.use?.trim()) missingDealCardCoreFields.push("용도");
  if (!effectiveCard4.area?.trim()) missingDealCardCoreFields.push("면적");
  if (!effectiveCard4.priceBand?.trim()) missingDealCardCoreFields.push("가격");
  const preGenerationSendLabel = hasMemoText
    ? "보내기 전에 확인하기"
    : missingDealCardCoreFields.length > 0
      ? `${missingDealCardCoreFields.join("·")} 입력 후 보낼 내용 확인`
      : "4칸 채우고 보낼 내용 확인하기";

  const primaryActionSlot = (
    <div className={isDealCardPreGeneration ? "hidden xl:block space-y-1.5" : "space-y-1.5"}>
      {!isDealCardPreGeneration && !isTargetMissing && (
        <>
          {(!activeReadiness.blindResult.isValid ||
            !activeReadiness.priceBandValid ||
            activeReadiness.priceConflicts.length > 0) && (
            <p
              data-testid="dealcard-presend-readiness-alert"
              role="status"
              className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-center text-sm font-bold text-[#991B1B]"
            >
              {!activeReadiness.blindResult.isValid
                ? `⚠ 비공개 점검 필요: ${activeReadiness.blindResult.violations[0]?.reason}`
                : !activeReadiness.priceBandValid
                ? `⚠ 가격대 점검 필요: ${activeReadiness.priceBandReason}`
                : `⚠ 호가 불일치: ${activeReadiness.priceConflicts[0]?.reason}`}
            </p>
          )}
          {(() => {
            const hiddenCount = extractMemoRedactionChips(activeMemoText).length;
            return (
              <p
                data-testid="dealcard-presend-blind-reassurance"
                className="sr-only"
              >
                {hiddenCount > 0 ? `비공개 가림 ${hiddenCount}건` : "번지·연락처·상호 비공개"}
              </p>
            );
          })()}
        </>
      )}
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        disabled={isTargetMissing}
        onClick={() => {
          if (isTargetMissing) return;
          if (selectedMemoOnly) {
            showUndoToast({
              message: "먼저 [이 메모로 딜카드 초안 만들기]를 눌러 딜카드를 생성해 주세요.",
            });
            return;
          }
          if (!resolvedActiveIdRef.current) {
            showUndoToast({
              message: "먼저 매물 메모창에 매물을 입력해 딜카드를 만들어 주세요.",
            });
            memoTextareaRef.current?.focus();
            return;
          }
          setPublishError(null);
          setIsPreSendOpen(true);
        }}
        data-testid="workspace-primary-send-btn"
        aria-disabled={isTargetMissing || isDealCardPreGeneration ? "true" : undefined}
        className={`w-full min-h-[56px] rounded-md font-bold text-base flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
          isTargetMissing || isDealCardPreGeneration
            ? "bg-[#F8FAFC] hover:bg-slate-100 text-[#64748B] border border-[#CBD5E1]"
            : "bg-[#1D4ED8] hover:bg-[#1E40AF] text-white"
        }`}
      >
        <span>
          {isTargetMissing
            ? "매물을 먼저 선택해 주세요"
            : isDealCardPreGeneration
            ? preGenerationSendLabel
            : "카톡으로 보낼 카드 확인하기"}
        </span>
      </button>
    </div>
  );

  const isActiveSavedOnServer = Boolean(
    resolvedActiveId &&
      syncedServerIds.has(resolvedActiveId) &&
      !autosave.dirty &&
      autosave.status === "saved"
  );

  const isPublishedOrSentDealCard =
    pendingDeleteModal?.kind === "dealcard" &&
    pendingDeleteModal.target.status === "sent";

  const pendingDealCardRequireMatch =
    isPublishedOrSentDealCard &&
    !isBlankStarterDealCard(pendingDeleteModal.target) &&
    !isSampleDealCardItem(pendingDeleteModal.target, syncedServerIds) &&
    pendingDeleteModal.target.title?.trim() &&
    pendingDeleteModal.target.title.trim() !== "새 딜카드"
      ? pendingDeleteModal.target.title.trim()
      : undefined;

  const [trendsDrawerOpen, setTrendsDrawerOpen] = useState(false);
  const [dcDrawerPrevMemo, setDcDrawerPrevMemo] = useState<string | null>(null);
  const [dcDrawerLastLabel, setDcDrawerLastLabel] = useState<string | null>(null);

  const handleInsertTrendToDealCard = useCallback(
    (payload: ContextualTrendInsertPayload) => {
      const prev = activeMemoText;
      setDcDrawerPrevMemo(prev);
      setDcDrawerLastLabel(payload.label);
      const nextMemo = prev.trim()
        ? `${prev.trim()}\n[시장참고] ${payload.formattedSnippet}`
        : `[시장참고] ${payload.formattedSnippet}`;
      handleMemoTextChange(nextMemo);
    },
    [activeMemoText, handleMemoTextChange]
  );

  const handleUndoTrendDealCard = useCallback(() => {
    if (dcDrawerPrevMemo === null) return;
    handleMemoTextChange(dcDrawerPrevMemo);
    setDcDrawerPrevMemo(null);
    setDcDrawerLastLabel(null);
  }, [dcDrawerPrevMemo, handleMemoTextChange]);

  const editorHeaderActions = (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        data-testid="dealcard-open-trends-drawer-btn"
        onClick={() => setTrendsDrawerOpen(true)}
        className="hidden sm:inline-flex items-center gap-1.5 min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white hover:bg-slate-50 px-3 py-1.5 text-sm font-bold text-[#334155] transition-colors cursor-pointer whitespace-nowrap shrink-0"
      >
        <TrendingUp className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>시장동향</span>
      </button>
      {!isAwaitingMemoGeneration && !selectedMemoOnly && activeItem ? (
        <WorkspaceHeaderActionsMenu
          menuTestId="dealcard-header-actions-menu"
          duplicateTestId="dealcard-header-duplicate-btn"
          deleteTestId="dealcard-header-delete-btn"
          itemTitle={activeItem.title?.trim() || "새 딜카드"}
          deleteLabel={isSingleUntouchedStarter ? "입력 비우기" : "삭제"}
          onDuplicate={(e) => handleDuplicateItem(activeItem, e)}
          onDelete={(e) => handleDeleteItem(activeItem, e)}
        />
      ) : selectedMemoOnly ? (
        <EditorHeaderActionButton
          testId="dealcard-header-delete-btn"
          label="삭제"
          title="미생성 매물 메모 삭제"
          tone="danger"
          icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
          onClick={(e) => handleDeleteUnconvertedMemo(selectedMemoOnly, e)}
        />
      ) : null}
    </div>
  );

  const activeImReconciliation = useMemo(
    () =>
      reconcileCard4WithLinkedIm(effectiveCard4, activeLinkedImSummary, {
        cardBuildingId:
          (activeItem as HydratedDealCardItem | null)?.buildingId ||
          liveCanonicalId ||
          activeItem?.id ||
          null,
        cardOwnerId:
          (activeItem as HydratedDealCardItem | null)?.ownerUserId ||
          currentUserIdRef.current ||
          null,
        imOwnerId: activeLinkedImSummary?.ownerId ?? null,
        imBuildingIdVerified:
          linkedImTarget.status === "linked"
            ? linkedImTarget.matchedIm?.hasVerifiedBuildingId !== false
            : undefined,
        imLookupFailed: Boolean(summaryLoadError),
        imTargetStatus: linkedImTarget.status,
      }),
    [
      effectiveCard4,
      activeLinkedImSummary,
      activeItem,
      liveCanonicalId,
      summaryLoadError,
      linkedImTarget,
    ]
  );

  const activePublishedSnapshotSummary = useMemo(() => {
    const hydratedActive = activeItem as HydratedDealCardItem | null;
    if (hydratedActive?.status !== "sent") {
      return { isPublished: false };
    }
    const pubCard = hydratedActive?.publishedCard4 ?? null;
    const pubArea = pubCard ? resolvePublicDealCardArea(pubCard) : "";
    return {
      isPublished: true,
      publishedAt: hydratedActive?.updatedAtIso ?? null,
      version:
        typeof pubCard?.card4_version === "number" ? pubCard.card4_version : null,
      headline: hydratedActive?.publishedHeadline ?? pubCard?.headline ?? null,
      area: pubArea || null,
      priceBand: pubCard?.priceBand ?? null,
      hasUnpublishedEdits: Boolean(
        hydratedActive?.hasUnpublishedEdits ||
          (resolvedActiveId && dirtySentIds.has(resolvedActiveId))
      ),
    };
  }, [activeItem, resolvedActiveId, dirtySentIds]);

  const activePreSendExpectedRevision = useMemo(() => {
    const pubProj = projectPublicDealCardDisplay(effectiveCard4);
    const card4Hash = computeCard4Hash({
      ...effectiveCard4,
      publicArea: pubProj.area,
      publicRegion: pubProj.region,
    });
    const knownVersion = resolvedActiveId
      ? serverVersionByIdRef.current.get(resolvedActiveId)
      : undefined;
    return {
      version: knownVersion ?? effectiveCard4.card4_version ?? null,
      card4Hash,
    };
  }, [effectiveCard4, resolvedActiveId]);

  const activeServerSavedAtRaw =
    resolvedActiveId && syncedServerIds.has(resolvedActiveId)
      ? lastServerSavedAtById[resolvedActiveId] ?? null
      : null;
  const activeSavedTimestamp =
    activeServerSavedAtRaw && Number.isFinite(new Date(activeServerSavedAtRaw).getTime())
      ? activeServerSavedAtRaw
      : null;

  return (
    <>
      <WorkspaceShell
        workspace="dealcards"
        listTitle="보유 딜카드"
        editorTitle={
          !selectedMemoOnly && activeItem && !isBlankCard ? "딜카드 고치기" : "딜카드 만들기"
        }
        previewTitle={TERMS.customerPreviewTitle}
        isEmptyCollection={
          (isHydrated && totalVisibleCount === 0 && !summaryLoadError) ||
          searchParams.get("state") === "day0-empty"
        }
        mobileStartOnList={
          !searchParams.get("tab") &&
          !buildingIdParam &&
          !memoIdParam &&
          !isNewParam &&
          searchParams.get("state") !== "day0-empty" &&
          !userInteractedRef.current &&
          !activeItem?.awaitingMemoGeneration &&
          !(isHydrated && totalVisibleCount === 0 && !summaryLoadError)
        }
        defaultRailCollapsed={searchParams.get("tab") !== "list"}
        previewTabSlot={
          !isDealCardPreGeneration && !isTargetMissing ? (
            <DealCardPreviewModeTabs
              viewFilter={previewViewFilter}
              onChange={setPreviewViewFilter}
            />
          ) : undefined
        }
        listSlot={listSlot}
        editorSlot={editorSlot}
        editorHeaderActions={editorHeaderActions}
        compactOverflowActions={
          <button
            type="button"
            data-close-overflow-menu="true"
            onClick={() => setTrendsDrawerOpen(true)}
            className="flex w-full min-h-[48px] items-center gap-2 rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 px-3 py-2 text-sm font-bold text-[#0F172A] cursor-pointer"
          >
            <TrendingUp className="h-4 w-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
            <span>시장동향 서랍 열기</span>
          </button>
        }
        previewSlot={previewSlot}
        primaryActionSlot={primaryActionSlot}
        saveState={
          activeConflict
            ? "conflict"
            : isAwaitingMemoGeneration && !activeMemoText.trim()
            ? undefined
            : autosave.status === "idle" && activeItem && syncedServerIds.has(activeItem.id)
            ? "saved"
            : autosave.status
        }
        lastSavedAt={
          isAwaitingMemoGeneration && !activeMemoText.trim()
            ? null
            : (activeSavedTimestamp ?? autosave.lastSavedAt)
        }
        onRetrySave={() => {
          void handleFlushSave();
        }}
        onManualSync={() => {
          void handleManualSync();
        }}
        isSyncing={isManualSyncing}
        selectedBuildingId={resolvedActiveId || ""}
        selectedLabel={
          selectedMemoOnly
            ? "미생성 매물 메모"
            : activeItem?.card4?.headline?.trim() &&
              activeItem.title &&
              activeItem.card4.headline.trim() !== activeItem.title
            ? `${activeItem.card4.headline.trim()} · ${activeItem.title}`
            : activeItem?.title || "새 딜카드"
        }
      />
      <PreSendConfirmationSheet
        isOpen={isPreSendOpen}
        onClose={() => {
          setIsPreSendOpen(false);
          setPublishError(null);
        }}
        card4={effectiveCard4}
        dealId={liveCanonicalId || ""}
        isPublished={activeItem?.status === "sent"}
        redactedMemoTokens={extractMemoRedactionChips(activeMemoText)
          .filter((c) => c.active)
          .map((c) => c.token)}
        managementName={activeItem?.managementName}
        internalCode={activeItem?.internalCode}
        resolveEffectiveDealId={() => resolvedActiveIdRef.current || ""}
        onEnsureCanonicalId={() => handleEnsureCanonicalDealId()}
        isSaved={isActiveSavedOnServer}
        isStaleRevision={Boolean(activeConflict)}
        imReconciliation={activeImReconciliation}
        imVerificationPending={Boolean(activeImReconciliation.verificationPending)}
        currentPublishedSnapshotSummary={activePublishedSnapshotSummary}
        expectedRevision={activePreSendExpectedRevision}
        onFlushSave={handleFlushSave}
        onSyncAreaFromIm={async (targetPyung, targetBand) => {
          const targetId = resolvedActiveIdRef.current;
          if (!targetId) return false;
          const base = currentCard4Ref.current;
          handleCardChangeFor(targetId, {
            ...base,
            area: targetBand,
            gfaPyung: targetPyung,
          });
          const saved = await handleFlushSave().catch(() => false);
          if (saved) {
            showUndoToast({
              message: `딜카드 면적 구간을 제안서(IM) 기준 '${targetBand}'으로 맞췄어요.`,
              variant: "success",
            });
          } else {
            showUndoToast({
              message: "딜카드 면적 저장에 실패했어요. 잠시 후 다시 시도해 주세요.",
              variant: "destructive",
            });
          }
          return saved;
        }}
        statutoryMissingLabels={statutoryMissingLabels}
        hasLinkedIm={linkedImTarget.status === "linked"}
        isCreatingLinkedIm={isCreatingLinkedIm}
        onCreateLinkedIm={() => {
          void handleCreateLinkedIm();
        }}
        onStatutoryCompleted={() => {
          void fetch("/api/broker/profile", { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => {
              const d = j?.data ?? j;
              if (!d) return;
              const b = d.broker ?? {};
              setBrokerProfile((prev) => ({
                ...(prev || {}),
                displayName: d.display_name || prev?.displayName,
                company: d.company || prev?.company,
                phone: d.phone || prev?.phone,
                officeAddress: b.office_address || prev?.officeAddress,
                officeRegNumber: b.office_reg_number || prev?.officeRegNumber,
                registrationNo: b.office_reg_number || prev?.registrationNo,
                representativeName: b.representative_name || prev?.representativeName,
              }));
            })
            .catch((err) => {
              console.warn("[dealcards] 법정 표시정보 저장 실패:", err);
              showUndoToast({
                message: "법정 표시정보를 서버에 저장하지 못했어요. 다시 시도해 주세요.",
                variant: "destructive",
              });
            });
          showUndoToast({
            message: "법정 표시정보를 저장했어요. 이제 바로 공개·보내기를 눌러 주세요.",
            variant: "success",
          });
        }}
        onAutoMask={handleAutoMaskActiveCard}
        onJumpToField={(unitId, fieldLabel) => {
          setReturnToPreSendLabel(fieldLabel || "입력 수정");
          focusDealCardEditorUnit(unitId);
        }}
        publishError={publishError}
        onClearPublishError={() => setPublishError(null)}
        onSendToClient={handleMarkSent}
        onCopyLink={handleMarkSent}
        onAfterCopy={() => {
          showUndoToast({
            message: "링크를 복사했어요. 카카오톡에 붙여넣어 보내세요.",
            variant: "success",
          });
        }}
      />
      <MemoImportModal
        isOpen={isMemoModalOpen}
        onClose={() => setIsMemoModalOpen(false)}
        onSelectMemo={handleSelectMemo}
        extraMemos={unconvertedMemos}
        onDeleteMemo={(memoId) => {
          const found = unconvertedMemos.find((m) => m.id === memoId);
          if (found) {
            executeDeleteUnconvertedMemo(found);
          } else {
            void fetch("/api/broker/workspace/summary", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "delete_memo", memoId }),
            }).catch((err) => {
              console.warn("[dealcards] 메모 삭제 요청 실패:", err);
              showUndoToast({
                message: "메모 삭제 요청에 실패했어요. 새로고침 후 다시 확인해 주세요.",
                variant: "warning",
              });
            });
            showUndoToast({ message: "메모함에서 메모를 삭제했어요" });
          }
        }}
      />
      <ConfirmDeleteModal
        isOpen={pendingDeleteModal !== null}
        title={
          pendingDeleteModal?.kind === "dealcard"
            ? pendingDeleteModal.target.region?.trim()
              ? `[${pendingDeleteModal.target.region.trim()}] '${pendingDeleteModal.target.title || "새 딜카드"}'을(를) 삭제할까요?`
              : `'${pendingDeleteModal.target.title || "새 딜카드"}'을(를) 삭제할까요?`
            : "이 매물 메모를 삭제할까요?"
        }
        requireMatchText={pendingDealCardRequireMatch}
        matchInputLabel="삭제를 확정하려면 위 딜카드 제목을 그대로 입력해 주세요."
        onCancel={() => setPendingDeleteModal(null)}
        onConfirm={() => {
          if (!pendingDeleteModal) return;
          if (pendingDeleteModal.kind === "dealcard") {
            executeDeleteItem(pendingDeleteModal.target);
          } else {
            executeDeleteUnconvertedMemo(pendingDeleteModal.target);
          }
          setPendingDeleteModal(null);
        }}
      />
      <ContextualMarketTrendsDrawer
        open={trendsDrawerOpen}
        onClose={() => setTrendsDrawerOpen(false)}
        contextHintText={effectiveCard4.region || activeMemoText || ""}
        workspace="dealcards"
        onInsertFact={handleInsertTrendToDealCard}
        onUndoLastInsert={dcDrawerPrevMemo !== null ? handleUndoTrendDealCard : null}
        lastInsertedLabel={dcDrawerLastLabel}
      />
    </>
  );
}

export default function DealCardsWorkspacePage() {
  return (
    <UndoToastProvider>
      <Suspense
        fallback={
          <div className="flex items-center justify-center h-screen bg-[#F5F5F7] text-[#3A3A3C] font-semibold text-lg">
            딜카드 작업공간을 불러오는 중...
          </div>
        }
      >
        <DealCardsWorkspaceInner />
      </Suspense>
    </UndoToastProvider>
  );
}
