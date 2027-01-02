"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense } from "react";
import dynamic from "next/dynamic";
import { useSearchParams, useRouter } from "next/navigation";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import {
  generateFloorScaffolding,
  hasExistingRentRollData,
  rankFloorTopDown,
  type BuildingRegisterFloorItem,
} from "@/components/workspace/RentRollGrid";
import {
  consolidateRegisterFloorsForRentRoll,
  mergeRentRollWithLedgerFloors,
} from "@/lib/rent-roll/ledger-floor-reconciler";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import { formatKoreanCurrencyReadout, normalizeFloorName } from "@/lib/rent-roll/tsv-parser";
import { formatPriceRange } from "@/lib/deal-card/price-band";
import { formatManwonKoConstitution } from "@/domain/editorial/cre-editorial-lexicon-ssot";
import { UndoToastProvider, useUndoToast } from "@/components/workspace/UndoConfirmToast";
import type { RentRollImportPayload } from "@/components/broker/rent-roll-importer";
import type { RentRollMeta } from "@/domain/building/mobile-im/rentroll-meta";
import {
  buildImQuickGenerateRequestPayload,
  resolveProvisionBuildingIds as resolveProvisionBuildingIdsPure,
  serializeRentRollRowsForRequest,
} from "./_lib/im-request-payload-builders";
import {
  formatDateYmdKst,
  formatImDisclosureScopeLabel,
  resolveImDisclosurePolicy,
  type ImDisclosurePolicy,
} from "@/domain/building/mobile-im/disclosure-policy";
import {
  EMPTY_BROKER_EXTRAS_FORM,
  brokerExtrasFormToInput,
  brokerExtrasToForm,
  parseBrokerExtras,
  type BrokerExtrasFormState,
} from "@/domain/building/mobile-im/broker-extras";
import {
  resolveWorkspaceAutosaveBadge,
  useWorkspaceAutosave,
} from "@/lib/hooks/useWorkspaceAutosave";
import { IM_POSTURE_LABELS, TERMS } from "@/lib/ux/lexicon";
import { stripInternalTestPrefix } from "@/lib/workspace/strip-internal-test-prefix";
import { copyTextFromPromise } from "@/lib/ux/clipboard";
import { useListViewMode } from "@/components/workspace/list/useListViewMode";
import {
  useEditorPreviewSync,
  type PreviewLifecycleState,
  type EditorUnitTarget,
} from "@/components/workspace/preview-sync";
import {
  extractWorkspaceResponseUserId,
  getLastActiveBrokerUserId,
  normalizeWorkspaceUserId,
  purgeWorkspaceClientStorage,
  readScopedWorkspaceJson,
  syncActiveBrokerSessionStorage,
  writeScopedWorkspaceJson,
} from "@/lib/workspace/storage-namespace";

import {
  BLANK_IM_HIGHLIGHTS,
  DEFAULT_IM_AXIOS_HIGHLIGHTS,
  IM_STORAGE_KEY,
  INITIAL_IM_LIST,
  SAMPLE_SEED_IDS,
  sortImWorkspaceItems,
  UUID_REGEX,
  applyUploadedPhotoBatchResult,
  buildAddedPhotoEntries,
  buildBasicImSlides,
  buildFallbackImHighlights,
  buildImPostitStyles,
  buildImSyncUnits,
  buildPhotosPayloadDetailed,
  buildPhotosPayloadFromEntries,
  cleanBrokerPlaceholder,
  createBlankImItem,
  getPhotoFileFingerprint,
  isHeicLikeFile,
  isRealUploadedPhotoUrl,
  isSafeInlineImageDataUrl,
  isSampleSeedImItem,
  mapRentRollImportPayloadToRows,
  normalizePostureForSelector,
  parseKrwInputToManwon,
  processAndUploadPhotoFile,
  reorderPhotoEntryList,
  resolveImCadastralImageUrl,
  sanitizePhotosForSync,
  sanitizePhotosForSyncDetailed,
  sumRentRollMetric,
  type ImAxiosHighlight,
  type ImEditorTabKey,
  type ImListItem,
  type ImPhotoEntry,
  type ImPostureFilterKey,
  type UploadedPhotoBatchItem,
} from "./_components/im-workspace-types";
import { ImListSidebar } from "./_components/ImListSidebar";
import { ImEditorPanels } from "./_components/ImEditorPanels";
import { ImPreviewPane, ImPreviewTabSwitcher } from "./_components/ImPreviewPane";
import { ImBottomActionBar } from "./_components/ImBottomActionBar";
import {
  ImEditorHeaderActions,
  buildDuplicatedImItem,
} from "./_components/ImEditorHeaderActions";
import { RotateCcw, TrendingUp } from "lucide-react";
import {
  ContextualMarketTrendsDrawer,
  type ContextualTrendInsertPayload,
} from "@/components/workspace/ContextualMarketTrendsDrawer";
import { IM_R4_STEP_PRIMARY } from "./_lib/r4-flags";

const ImSlideVisualCard = dynamic(
  () => import("./_components/ImSlideVisualCard").then((m) => m.ImSlideVisualCard),
  { ssr: false, loading: () => <div className="h-48 animate-pulse rounded-xl bg-slate-100" /> }
);
const ImWorkspaceModals = dynamic(
  () => import("./_components/ImWorkspaceModals").then((m) => m.ImWorkspaceModals),
  { ssr: false, loading: () => null }
);
import {
  useImServerHydration,
  resolveImTargetCandidates,
  registerSelfUrlTransitionIds,
  evaluateSearchParamsSelfTransition,
} from "./_hooks/useImServerHydration";
import {
  applyImItemPatchToList,
  buildImAiPointsRequestBody,
  hydrateImItemPhotosState,
  mintDuplicateImIds,
  mintUniqueFreshImIds,
  reconcileServerImListWithLocal,
  stripImPhotoDataUrlsForQuota,
  stripVolatileAutosaveFields,
  syncSavedImToLocalStorageAndDealcards,
} from "./_lib/im-page-helpers";
import {
  clearImResumeState,
  computeImLiveFactRevision,
  computeRentFreeAdjustedYieldPct,
  computeRentFreeAnnualDeductionFromRentRoll,
  detectStaleHighlightNumbers,
  readImResumeState,
  refineHighlightTextWithLiveFacts,
  writeImResumeState,
  type ImFieldSourceKey,
  type ImFieldSourceMap,
  type ImPublishedBaseline,
  type LiveImNumericFacts,
} from "./_lib/im-math-and-copy-helpers";
import {
  getRentRollRowDepositManwon,
  getRentRollRowMonthlyRentManwon,
  resolveEffectiveRentRollStatus,
  shouldEnforceRentRollYieldCompleteness,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import {
  convertDepositOnlyRowsToJeonse,
  convertIncompleteRowsToMergedContract,
  convertIncompleteRowsToUnconfirmed,
  detectLikelyIntegratedSiblingMap,
  detectLikelyJeonseRowIds,
} from "@/lib/rent-roll/convert-incomplete-to-unconfirmed";
import { StatutoryDisclosureRecoveryModal } from "@/components/broker/StatutoryDisclosureRecoveryModal";
import type { EditorialEditionId } from "@/domain/building/mobile-im/pptx/pptx-theme";
import {
  resolveDefaultLayoutProfileForNewDoc,
  resolveV25DefaultEditorialEdition,
} from "@/domain/building/mobile-im/pptx/basic-im-layout-profile";

export {
  isHeicLikeFile,
  isRealUploadedPhotoUrl,
  isSafeInlineImageDataUrl,
  sanitizePhotosForSync,
  parseKrwInputToManwon,
  stripVolatileAutosaveFields,
  mintUniqueFreshImIds,
  mintDuplicateImIds,
};

function ImWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showUndoToast } = useUndoToast();

  const rawBuildingIdParam = searchParams.get("buildingId");
  const rawIdParam = searchParams.get("id");
  const buildingIdParam = rawBuildingIdParam || rawIdParam;
  const exactImIdParam = rawBuildingIdParam && rawIdParam ? rawIdParam : null;
  const newParam = searchParams.get("new");
  const isFreshParam =
    searchParams.get("fresh") === "1" || newParam === "1" || newParam === "true";
  const currentUserIdRef = useRef<string | null>(getLastActiveBrokerUserId());
  const hydratedUserIdRef = useRef<string | null>(currentUserIdRef.current);
  // Deterministic SSR/CSR initial state: fresh draft creation runs post-mount in useImServerHydration
  // to avoid SSR/CSR UUID mismatch (#418) and keep hardcoded draft IDs out of bundle/tests.
  const initialFreshItem = null as ImListItem | null;

  const [items, setItems] = useState<ImListItem[]>(() =>
    initialFreshItem ? [initialFreshItem, ...INITIAL_IM_LIST] : INITIAL_IM_LIST
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [postureFilter, setPostureFilter] = useState<ImPostureFilterKey>("all");
  const [viewMode, setViewMode] = useListViewMode();
  const [fullscreenModalUrl, setFullscreenModalUrl] = useState<string | null>(null);
  const tabParam = searchParams.get("tab");
  const editorTabParam = searchParams.get("editorTab");
  const previewParam = searchParams.get("preview");
  const tabParamRef = useRef(tabParam);
  tabParamRef.current = tabParam;
  const editorTabParamRef = useRef(editorTabParam);
  editorTabParamRef.current = editorTabParam;
  const [activeEditorTab, setActiveEditorTab] = useState<ImEditorTabKey>(() =>
    tabParam === "rentroll-deck" || editorTabParam === "rentroll" ? "rentroll" : "specs",
  );
  const activeEditorTabRef = useRef<ImEditorTabKey>(activeEditorTab);
  activeEditorTabRef.current = activeEditorTab;
  type ImNavReason = "direct" | "next" | "review-return" | "error-jump" | "preview-return";
  const [navReason, setNavReason] = useState<ImNavReason>("direct");
  const [navSeq, setNavSeq] = useState<number>(0);
  const pendingErrorJumpRef = useRef<boolean>(false);
  const editorScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const previewReturnSnapshotRef = useRef<{
    docId: string;
    step: ImEditorTabKey;
    subTab: "actual" | "expected";
    scrollTop: number;
    scrollRatio: number;
    anchorTestId?: string | null;
    anchorOffsetTop?: number;
    focusId?: string | null;
    focusTestId?: string | null;
  } | null>(null);
  const navigateToStep = useCallback((nextTab: ImEditorTabKey, reason: ImNavReason) => {
    setNavReason(reason);
    if ((reason === "direct" || reason === "next") && nextTab !== activeEditorTabRef.current) {
      previewReturnSnapshotRef.current = null;
      setNavSeq((s) => s + 1);
    }
    setActiveEditorTab(nextTab);
  }, []);
  const [activeSlideFilter, setActiveSlideFilter] = useState<string>("all");
  const [missingTargetBuildingId, setMissingTargetBuildingId] = useState<string | null>(null);
  const [ambiguousTargetCandidates, setAmbiguousTargetCandidates] = useState<ImListItem[]>([]);
  const [awaitingExplicitSelection, setAwaitingExplicitSelection] = useState<boolean>(false);
  const [summaryLoadError, setSummaryLoadError] = useState<string | null>(null);
  const [recentDealcardForZeroIm, setRecentDealcardForZeroIm] = useState<{
    id: string;
    buildingId?: string | null;
    title: string;
    region?: string | null;
    priceBand?: string | null;
    memoText?: string | null;
    exactAddress?: string | null;
    pnu?: string | null;
  } | null>(null);
  const [isStartingFromZeroImDeal, setIsStartingFromZeroImDeal] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(() => {
    if (initialFreshItem?.id) return initialFreshItem.id;
    if (buildingIdParam && !isFreshParam) return "";
    return items[0]?.id || "";
  });
  const selectedIdRef = useRef<string>(selectedId);
  selectedIdRef.current = selectedId;
  const itemsRef = useRef<ImListItem[]>(items);
  itemsRef.current = items;
  const userInteractedRef = useRef<boolean>(false);
  const lastAppliedQueryIdRef = useRef<string | null>(null);
  const pendingUrlBuildingIdRef = useRef<string | null>(null);
  const inFlightSelfUrlIdsRef = useRef<Set<string>>(new Set());
  const initialHydrationDoneRef = useRef<boolean>(false);
  const storageQuotaNotifiedRef = useRef<boolean>(false);
  const photosClearedIdsRef = useRef<Set<string>>(new Set());
  const userEditedHighlightsByIdRef = useRef<Set<string>>(new Set());

  const [previewTab, setPreviewTab] = useState<"mobile" | "pptx">(() =>
    tabParam === "rentroll-deck" || previewParam === "pptx" ? "pptx" : "mobile",
  );
  useEffect(() => {
    if (tabParam === "rentroll-deck" || editorTabParam === "rentroll") {
      setActiveEditorTab("rentroll");
    }
    if (tabParam === "rentroll-deck" || previewParam === "pptx") {
      setPreviewTab("pptx");
    }
  }, [tabParam, editorTabParam, previewParam]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isDownloadingPptx, setIsDownloadingPptx] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [isShareLinkCopied, setIsShareLinkCopied] = useState(false);
  const [pendingDeleteIm, setPendingDeleteIm] = useState<ImListItem | null>(null);
  const [isAiPointsBusy, setIsAiPointsBusy] = useState(false);
  const [isLookingUpAddress, setIsLookingUpAddress] = useState(false);
  const [ledgerBuildingNameHint, setLedgerBuildingNameHint] = useState<string | null>(null);
  const [actionAlert, setActionAlert] = useState<string | null>(null);
  const [actionAlertCode, setActionAlertCode] = useState<string | null>(null);
  const [alertScrollNonce, setAlertScrollNonce] = useState(0);
  const bumpAlertScrollNonce = useCallback(() => {
    setAlertScrollNonce((n) => n + 1);
  }, []);
  const [statutoryModalOpen, setStatutoryModalOpen] = useState(false);
  const [statutoryMissingLabels, setStatutoryMissingLabels] = useState<string[]>([]);
  const is422RecoveringStateTuple = useState(false);
  const is422Recovering = is422RecoveringStateTuple[0];
  const setIs422Recovering = is422RecoveringStateTuple[1];
  const pendingRetryGenerateRef = useRef(false);
  const shownDealCardHandoffToastRef = useRef(false);
  const [photoEntries, setPhotoEntries] = useState<ImPhotoEntry[]>([]);
  const latestPhotoEntriesRef = useRef<ImPhotoEntry[]>([]);
  const photoFileByIdRef = useRef<Map<string, File>>(new Map());
  const prevAppliedItemIdRef = useRef<string | null>(null);
  const [photoDuplicateNotice, setPhotoDuplicateNotice] = useState<string | null>(null);
  const [deletedPhotoUndoStack, setDeletedPhotoUndoStack] = useState<
    Array<{ entry: ImPhotoEntry; index: number; targetId: string }>
  >([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pendingPhotoCompressionsRef = useRef<Set<Promise<any>>>(new Set());
  const [isCompressingPhotos, setIsCompressingPhotos] = useState(false);
  const [isDraggingPhotos, setIsDraggingPhotos] = useState(false);
  const [wonInputFocused, setWonInputFocused] = useState(false);
  const [wonDraft, setWonDraft] = useState("");
  const [isPriceCalcOpen, setIsPriceCalcOpen] = useState(false);
  const [isRentRollImportOpen, setIsRentRollImportOpen] = useState(false);
  const [rentRollSubTab, setRentRollSubTab] = useState<"actual" | "expected">("actual");
  const rentRollSubTabRef = useRef<"actual" | "expected">(rentRollSubTab);
  rentRollSubTabRef.current = rentRollSubTab;
  const [activeRentRollRowId, setActiveRentRollRowId] = useState<string | null>(null);
  const [rentRollJumpRequest, setRentRollJumpRequest] = useState<{
    rowId: string;
    field?: "deposit" | "monthlyRent";
    nonce: number;
    guideText?: string;
  } | null>(null);
  const rentRollJumpSeqRef = useRef(0);
  const [pendingLedgerFloorMerge, setPendingLedgerFloorMerge] = useState<{
    mergedRows: RentRollRowItem[];
    addedFloors: string[];
    missingFloors: string[];
    ledgerCount: number;
  } | null>(null);
  const [areaDisplayUnit, setAreaDisplayUnit] = useState<"sqm" | "pyeong">("sqm");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("credeal-rentroll-area-unit-v1");
      if (saved === "pyeong" || saved === "sqm") {
        setAreaDisplayUnit(saved);
      }
    } catch {
      // ignore storage failure
    }
  }, []);

  const handleAreaDisplayUnitChange = useCallback((nextUnit: "sqm" | "pyeong") => {
    setAreaDisplayUnit(nextUnit);
    try {
      window.localStorage.setItem("credeal-rentroll-area-unit-v1", nextUnit);
    } catch {
      // ignore storage failure
    }
  }, []);
  const [resumeNotice, setResumeNotice] = useState<string | null>(null);
  const [exportEditionScope, setExportEditionScope] = useState<"draft" | "published">("draft");
  const [postureMismatchWarning, setPostureMismatchWarning] = useState<boolean>(false);
  const [highlightRevertMap, setHighlightRevertMap] = useState<Record<number, ImAxiosHighlight[]>>({});
  const publishedBaselineByIdRef = useRef<Record<string, ImPublishedBaseline>>({});
  const skipNextResumeRestoreRef = useRef<boolean>(false);
  const initialBrokerItem = initialFreshItem || INITIAL_IM_LIST[0];
  const [isBrokerSectionOpen, setIsBrokerSectionOpen] = useState<boolean>(
    () =>
      !Boolean(
        cleanBrokerPlaceholder(initialBrokerItem?.brokerName) ||
          cleanBrokerPlaceholder(initialBrokerItem?.brokerPhone)
      )
  );
  const brokerSectionTouchedRef = useRef<boolean>(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [isImListTruncated, setIsImListTruncated] = useState(false);
  const syncGenerationRef = useRef<number>(0);

  useEffect(() => {
    latestPhotoEntriesRef.current = photoEntries;
  }, [photoEntries]);

  const waitForPendingPhotoCompressions = useCallback(async () => {
    if (pendingPhotoCompressionsRef.current.size > 0) {
      await Promise.allSettled(Array.from(pendingPhotoCompressionsRef.current));
    }
  }, []);

  const persistImItems = useCallback(
    (next: ImListItem[], explicitUserId?: string | null) => {
      if (typeof window === "undefined" || !window.localStorage) return;
      const uid = normalizeWorkspaceUserId(
        explicitUserId !== undefined ? explicitUserId : currentUserIdRef.current
      );
      const stamped = uid
        ? next.map((it) => (it.ownerUserId ? it : { ...it, ownerUserId: uid }))
        : next;
      try {
        writeScopedWorkspaceJson(IM_STORAGE_KEY, uid, stamped, {
          rethrowQuotaError: true,
        });
      } catch {
        try {
          writeScopedWorkspaceJson(
            IM_STORAGE_KEY,
            uid,
            stripImPhotoDataUrlsForQuota(stamped, selectedIdRef.current),
            { rethrowQuotaError: true }
          );
        } catch {
          try {
            writeScopedWorkspaceJson(
              IM_STORAGE_KEY,
              uid,
              stripImPhotoDataUrlsForQuota(stamped),
              { rethrowQuotaError: true }
            );
            if (!storageQuotaNotifiedRef.current) {
              storageQuotaNotifiedRef.current = true;
              setActionAlert(
                "브라우저 저장 용량이 가득 차 사진 원본은 현재 화면과 서버 저장본으로 유지하고 텍스트·임대현황을 우선 저장했어요."
              );
            }
          } catch {
            // Final safe fallback
          }
        }
      }
    },
    []
  );

  const replaceBuildingQueryUrl = useCallback(
    (targetBid: string, normalizeListTab = true, exactImId?: string) => {
      try {
        const baseSearch =
          typeof window !== "undefined"
            ? window.location.search
            : searchParams.toString();
        const nextParams = new URLSearchParams(baseSearch);
        nextParams.set("buildingId", targetBid);
        if (exactImId) {
          nextParams.set("id", exactImId);
        } else {
          nextParams.delete("id");
        }
        nextParams.delete("fresh");
        if (normalizeListTab && nextParams.get("tab") === "list") {
          nextParams.set("tab", "editor");
        }
        router?.replace?.(`/broker/w/im?${nextParams.toString()}`, {
          scroll: false,
        });
      } catch {
        // Safe no-op
      }
    },
    [router, searchParams]
  );

  const selectImItem = useCallback(
    (nextId: string, options?: { syncUrl?: boolean; listSnapshot?: ImListItem[] }) => {
      if (!nextId) return;
      userInteractedRef.current = true;
      setAwaitingExplicitSelection(false);
      setMissingTargetBuildingId(null);
      setAmbiguousTargetCandidates([]);
      const sourceList = options?.listSnapshot || itemsRef.current;
      const matched = sourceList.find((i) => i.id === nextId || i.buildingId === nextId);
      const resolvedId = matched ? matched.id : nextId;
      const urlTargetId = matched?.buildingId || resolvedId;
      const hasMultiSameBuilding = Boolean(
        matched?.buildingId &&
          sourceList.filter((i) => i.buildingId === matched.buildingId).length > 1
      );

      selectedIdRef.current = resolvedId;
      if (resolvedId !== selectedId) {
        previewReturnSnapshotRef.current = null;
        setNavReason("direct");
      }
      setSelectedId(resolvedId);

      const currentQueryId = searchParams.get("buildingId") || searchParams.get("id");
      if (currentQueryId) {
        inFlightSelfUrlIdsRef.current.add(currentQueryId);
      }
      inFlightSelfUrlIdsRef.current.add(urlTargetId);
      if (hasMultiSameBuilding && matched) {
        inFlightSelfUrlIdsRef.current.add(matched.id);
      }
      lastAppliedQueryIdRef.current = urlTargetId;
      pendingUrlBuildingIdRef.current = urlTargetId;

      if (options?.syncUrl !== false) {
        replaceBuildingQueryUrl(
          urlTargetId,
          true,
          hasMultiSameBuilding && matched ? matched.id : undefined
        );
      }
    },
    [replaceBuildingQueryUrl, searchParams]
  );

  const currentItem = useMemo(() => {
    if (missingTargetBuildingId || awaitingExplicitSelection) return undefined;
    if (ambiguousTargetCandidates.length > 1) return undefined;
    const found = items.find((i) => i.id === selectedId);
    if (found) return found;
    if (buildingIdParam && !isFreshParam) return undefined;
    if (summaryLoadError) return undefined;
    return items[0];
  }, [
    items,
    selectedId,
    missingTargetBuildingId,
    awaitingExplicitSelection,
    ambiguousTargetCandidates.length,
    buildingIdParam,
    isFreshParam,
    summaryLoadError,
  ]);

  useEffect(() => {
    const hasNonBlankIm = items.some(
      (it) =>
        Boolean(it.address?.trim()) ||
        (it.askingPriceManwon ?? 0) > 0 ||
        Boolean(it.title?.trim() && it.title.trim() !== "새 IM")
    );
    if (!isHydrated || hasNonBlankIm || buildingIdParam) {
      setRecentDealcardForZeroIm(null);
      return;
    }
    let cancelled = false;
    fetch("/api/broker/workspace/summary?kind=dealcard", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json) return;
        const rows = Array.isArray(json.dealcards)
          ? json.dealcards
          : Array.isArray(json.items)
            ? json.items.filter((x: { kind?: string }) => x?.kind === "dealcard")
            : [];
        const first = rows.find(
          (r: { id?: string; title?: string; isSample?: boolean }) =>
            r && r.id && !r.isSample && !SAMPLE_SEED_IDS.has(String(r.id))
        );
        if (first) {
          const dp = (first.draftPayload || {}) as Record<string, unknown>;
          const c4 = (dp.card4 || {}) as Record<string, unknown>;
          setRecentDealcardForZeroIm({
            id: String(first.id),
            buildingId: typeof first.buildingId === "string" ? first.buildingId : null,
            title: String(first.title || c4.headline || "최근 딜카드").trim(),
            region: typeof c4.region === "string" ? c4.region : typeof first.address === "string" ? first.address : null,
            priceBand: typeof first.priceBand === "string" ? first.priceBand : typeof c4.priceBand === "string" ? c4.priceBand : null,
            memoText: typeof dp.memoText === "string" ? dp.memoText : null,
            exactAddress: typeof dp.exactAddress === "string" ? dp.exactAddress : null,
            pnu: typeof dp.pnu === "string" ? dp.pnu : null,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isHydrated, items.length, buildingIdParam]);

  const handleStartImFromRecentDealcard = async () => {
    if (!recentDealcardForZeroIm || isStartingFromZeroImDeal) return;
    setIsStartingFromZeroImDeal(true);
    setActionAlert(null);
    try {
      const res = await fetch("/api/broker/workspace/im/from-dealcard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          dealcardId: recentDealcardForZeroIm.id,
          buildingId: recentDealcardForZeroIm.buildingId || recentDealcardForZeroIm.id,
          ...(recentDealcardForZeroIm.exactAddress ? { exactAddress: recentDealcardForZeroIm.exactAddress } : {}),
          ...(recentDealcardForZeroIm.pnu ? { pnu: recentDealcardForZeroIm.pnu } : {}),
          ...(recentDealcardForZeroIm.memoText ? { memoText: recentDealcardForZeroIm.memoText } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && data?.redirectHref) {
        const createdItemRaw = data.imItem as ImListItem | undefined;
        const targetId = String(
          createdItemRaw?.id || data.imId || data.buildingId || ""
        ).trim();
        const targetBuildingId = String(
          createdItemRaw?.buildingId || data.buildingId || targetId
        ).trim();
        if (createdItemRaw && targetId) {
          const normalizedItem: ImListItem = {
            ...createdItemRaw,
            id: targetId,
            buildingId: targetBuildingId || targetId,
          };
          const prevList = itemsRef.current.filter(
            (x) =>
              x.id !== normalizedItem.id &&
              (!normalizedItem.buildingId || x.buildingId !== normalizedItem.buildingId)
          );
          const nextList = sortImWorkspaceItems([normalizedItem, ...prevList]);
          itemsRef.current = nextList;
          setItems(nextList);
          setMissingTargetBuildingId(null);
          setAmbiguousTargetCandidates([]);
          setAwaitingExplicitSelection(false);
          setRecentDealcardForZeroIm(null);
          selectImItem(normalizedItem.id, { listSnapshot: nextList });
          applyItemToFormState(normalizedItem);
          router.replace(String(data.redirectHref), { scroll: false });
          return;
        }
        if (typeof window !== "undefined") {
          window.location.assign(String(data.redirectHref));
          return;
        }
        router.push(String(data.redirectHref));
        return;
      }
      setActionAlert(data?.error || "딜카드에서 제안서를 생성하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    } catch {
      setActionAlert("네트워크 오류로 제안서를 생성하지 못했습니다.");
    } finally {
      setIsStartingFromZeroImDeal(false);
    }
  };

  const isTargetLoading =
    !isHydrated && Boolean(buildingIdParam) && !isFreshParam && !currentItem;
  const isTargetLoadError =
    Boolean(summaryLoadError) && !currentItem && !isTargetLoading;
  const isTargetMissing =
    Boolean(missingTargetBuildingId) &&
    !summaryLoadError &&
    !isTargetLoading &&
    !currentItem;
  const isTargetAmbiguous =
    ambiguousTargetCandidates.length > 1 &&
    !summaryLoadError &&
    !isTargetLoading &&
    !currentItem;
  const isTargetBlocked =
    isTargetLoading ||
    isTargetLoadError ||
    isTargetMissing ||
    isTargetAmbiguous ||
    (awaitingExplicitSelection && !currentItem);
  const isZeroImOnboarding =
    isHydrated && items.length === 0 && !currentItem && !isTargetBlocked;

  const [imTitle, setImTitle] = useState<string>(currentItem?.title || "");
  const [selectedPptxEdition, setSelectedPptxEdition] =
    useState<EditorialEditionId>("institutional_standard");
  const [editionExplicitlyChosen, setEditionExplicitlyChosen] = useState<boolean>(false);
  const freshNewIdsRef = useRef<Set<string>>(new Set());
  const layoutProfileTouchedRef = useRef<boolean>(false);
  const [address, setAddress] = useState<string>(currentItem?.address || "");
  const [askingPriceManwon, setAskingPriceManwon] = useState<number>(
    currentItem?.askingPriceManwon ?? 0
  );
  const [rentRoll, setRentRoll] = useState<RentRollRowItem[]>(
    currentItem?.rentRoll || generateFloorScaffolding(3, 1)
  );
  const latestRentRollRef = useRef<RentRollRowItem[]>(rentRoll);
  useEffect(() => {
    latestRentRollRef.current = rentRoll;
  }, [rentRoll]);
  const [expectedRentRoll, setExpectedRentRoll] = useState<RentRollRowItem[]>(
    currentItem?.expectedRentRoll || []
  );
  const [rentRollMeta, setRentRollMeta] = useState<RentRollMeta | undefined>(
    currentItem?.rentRollMeta
  );
  const [expectedRentRollMeta, setExpectedRentRollMeta] = useState<RentRollMeta | undefined>(
    currentItem?.expectedRentRollMeta
  );
  const [investmentPosture, setInvestmentPosture] = useState<string>(
    currentItem?.investmentPosture || "core_income"
  );
  const [gfaSqm, setGfaSqm] = useState<string>(currentItem?.gfaSqm || "");
  const [completionDate, setCompletionDate] = useState<string>(
    currentItem?.completionDate || ""
  );
  const [landAreaSqm, setLandAreaSqm] = useState<string>(
    currentItem?.landAreaSqm || ""
  );
  const [zoning, setZoning] = useState<string>(currentItem?.zoning || "");
  const [handoverNote, setHandoverNote] = useState<string>(
    currentItem?.handoverNote || ""
  );
  const [bcrPct, setBcrPct] = useState<number | undefined>(currentItem?.bcrPct);
  const [farPct, setFarPct] = useState<number | undefined>(currentItem?.farPct);
  const [parkingTotal, setParkingTotal] = useState<number | undefined>(
    currentItem?.parkingTotal
  );
  const [elevatorCount, setElevatorCount] = useState<number | undefined>(
    currentItem?.elevatorCount
  );
  const [officialLandPricePerSqm, setOfficialLandPricePerSqm] = useState<
    number | undefined
  >(currentItem?.officialLandPricePerSqm);
  const [buildingRegisterFloors, setBuildingRegisterFloors] = useState<
    BuildingRegisterFloorItem[] | undefined
  >(undefined);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [parcels, setParcels] = useState<any[] | undefined>(currentItem?.parcels);
  const [photoNames, setPhotoNames] = useState<string[]>(
    currentItem?.photoNames || []
  );
  const [brokerName, setBrokerName] = useState<string>(
    currentItem?.brokerName || ""
  );
  const [brokerageName, setBrokerageName] = useState<string>(
    currentItem?.brokerageName || ""
  );
  const [brokerPhone, setBrokerPhone] = useState<string>(
    currentItem?.brokerPhone || ""
  );
  const [brokerExtrasForm, setBrokerExtrasForm] = useState<BrokerExtrasFormState>(
    currentItem?.brokerExtrasForm || {
      ...EMPTY_BROKER_EXTRAS_FORM,
      regulatoryRows: [],
      compRows: [],
    }
  );
  const [axiosHighlights, setAxiosHighlights] = useState<ImAxiosHighlight[]>(
    currentItem?.axiosHighlights ||
      (currentItem?.id === "im-1" || currentItem?.id === "im-doc-01"
        ? DEFAULT_IM_AXIOS_HIGHLIGHTS
        : BLANK_IM_HIGHLIGHTS.map((h) => ({ ...h, bullets: [...(h.bullets || [])] })))
  );
  const [reserveHighlights, setReserveHighlights] = useState<
    Array<{ title: string; body: string }>
  >([]);
  const [disclosurePolicy, setDisclosurePolicy] = useState<ImDisclosurePolicy>(() =>
    resolveImDisclosurePolicy(undefined)
  );
  const [fieldSources, setFieldSources] = useState<ImFieldSourceMap>(
    () => currentItem?.fieldSources || {}
  );
  const [isBottomSheetOpen, setIsBottomSheetOpen] = useState(false);
  const [bottomSheetBuildingId, setBottomSheetBuildingId] = useState<string>(
    currentItem?.buildingId || "bld-01"
  );
  const [isProvisioningSheet, setIsProvisioningSheet] = useState(false);
  const profileDefaultsRef = useRef({
    brokerName: "",
    brokerageName: "",
    brokerPhone: "",
  });

  const applyItemToFormState = useCallback((item: ImListItem) => {
    setImTitle(item.title || "");
    setLedgerBuildingNameHint(null);
    setAddress(item.address || "");
    setAskingPriceManwon(item.askingPriceManwon ?? 0);
    setWonInputFocused(false);
    setWonDraft(
      item.askingPriceManwon && item.askingPriceManwon > 0
        ? (item.askingPriceManwon * 10000).toLocaleString("ko-KR")
        : ""
    );
    const itemIsNonIncome = /^(?:owner_occup|development)/i.test(
      String(item.investmentPosture || ""),
    );
    const nextRentRoll =
      Array.isArray(item.rentRoll) && item.rentRoll.length > 0
        ? item.rentRoll
        : itemIsNonIncome
          ? []
          : generateFloorScaffolding(3, 1);
    latestRentRollRef.current = nextRentRoll;
    setRentRoll(nextRentRoll);
    setPendingLedgerFloorMerge(null);
    setExpectedRentRoll(item.expectedRentRoll || []);
    setRentRollMeta(item.rentRollMeta);
    setExpectedRentRollMeta(item.expectedRentRollMeta);
    setInvestmentPosture(item.investmentPosture || "core_income");
    setGfaSqm(item.gfaSqm ?? "");
    setCompletionDate(item.completionDate ?? "");
    setLandAreaSqm(item.landAreaSqm ?? "");
    setZoning(item.zoning ?? "");
    setHandoverNote(item.handoverNote ?? "");
    setBcrPct(item.bcrPct);
    setFarPct(item.farPct);
    setParkingTotal(item.parkingTotal);
    setElevatorCount(item.elevatorCount);
    setOfficialLandPricePerSqm(item.officialLandPricePerSqm);
    setBuildingRegisterFloors(undefined);
    setParcels(item.parcels);
    const hydratedPhotos = hydrateImItemPhotosState(item);
    setPhotoEntries(hydratedPhotos.entries);
    latestPhotoEntriesRef.current = hydratedPhotos.entries;
    setPhotoNames(hydratedPhotos.names);
    const resolvedBrokerName =
      cleanBrokerPlaceholder(item.brokerName) ||
      profileDefaultsRef.current.brokerName ||
      "";
    const resolvedBrokerageName =
      cleanBrokerPlaceholder(item.brokerageName) ||
      profileDefaultsRef.current.brokerageName ||
      "";
    const resolvedBrokerPhone =
      cleanBrokerPlaceholder(item.brokerPhone) ||
      profileDefaultsRef.current.brokerPhone ||
      "";
    setBrokerName(resolvedBrokerName);
    setBrokerageName(resolvedBrokerageName);
    setBrokerPhone(resolvedBrokerPhone);
    brokerSectionTouchedRef.current = false;
    setIsBrokerSectionOpen(!Boolean(resolvedBrokerName.trim() || resolvedBrokerPhone.trim()));
    setBrokerExtrasForm(() => {
      const restored = item.brokerExtrasForm
        ? {
            ...EMPTY_BROKER_EXTRAS_FORM,
            ...item.brokerExtrasForm,
          }
        : brokerExtrasToForm(item.brokerExtras as any);
      return {
        ...restored,
        closingLine:
          item.closingLine ??
          item.brokerExtras?.closingLine ??
          restored.closingLine ??
          "",
      };
    });
    const hydratedLayoutProfile =
      item.brokerExtrasForm?.layoutProfile ??
      item.brokerExtras?.layout_profile ??
      "v2.0";
    layoutProfileTouchedRef.current = Boolean(
      item.brokerExtrasForm?.layoutProfile ?? item.brokerExtras?.layout_profile
    );
    setEditionExplicitlyChosen(false);
    setSelectedPptxEdition(
      hydratedLayoutProfile === "v2.5"
        ? resolveV25DefaultEditorialEdition(item.investmentPosture)
        : "institutional_standard"
    );
    setAxiosHighlights(
      item.axiosHighlights ||
        (item.id === "im-1"
          ? DEFAULT_IM_AXIOS_HIGHLIGHTS
          : BLANK_IM_HIGHLIGHTS.map((h) => ({ ...h, bullets: [...(h.bullets || [])] })))
    );
    setDisclosurePolicy(resolveImDisclosurePolicy(undefined));
    setFieldSources(item.fieldSources || {});
    setPostureMismatchWarning(false);
    setHighlightRevertMap({});
    setReserveHighlights([]);
    if (item.publishedBaseline) {
      publishedBaselineByIdRef.current[item.id] = item.publishedBaseline;
    } else if (
      item.status === "published" &&
      !item.hasUnpublishedEdits &&
      !item.isDirty &&
      !publishedBaselineByIdRef.current[item.id]
    ) {
      const rr = item.rentRoll || [];
      const rrSummary = summarizeRentRollContracts(rr);
      const depSum = rrSummary.totalDepositManwon;
      const rentSum = rrSummary.totalMonthlyRentManwon;
      publishedBaselineByIdRef.current[item.id] = {
        title: item.title,
        address: item.address,
        askingPriceManwon: item.askingPriceManwon ?? 0,
        grossYieldPct: item.grossYieldPct ?? 0,
        totalRentManwon: rentSum,
        totalDepositManwon: depSum,
        rentRollCount: rr.length,
        photoCount: hydratedPhotos.entries.length,
        publishedAt: item.updatedAtIso || item.updatedAt,
      };
    }
    if (prevAppliedItemIdRef.current !== item.id) {
      prevAppliedItemIdRef.current = item.id;
      setPhotoDuplicateNotice(null);
      setDeletedPhotoUndoStack([]);
    }
    setBottomSheetBuildingId(item.buildingId || "bld-01");
    if (skipNextResumeRestoreRef.current) {
      skipNextResumeRestoreRef.current = false;
      setRentRollSubTab("actual");
      setActiveRentRollRowId(null);
      setResumeNotice(null);
    } else if (!tabParamRef.current && !editorTabParamRef.current) {
      const savedResume = readImResumeState(item.id);
      if (savedResume) {
        setActiveEditorTab(savedResume.editorTab);
        setRentRollSubTab(savedResume.rentRollSubTab);
        if (savedResume.activeRowId) {
          const existsInRows = nextRentRoll.some((r) => r.id === savedResume.activeRowId);
          if (existsInRows) {
            setActiveRentRollRowId(savedResume.activeRowId);
            setResumeNotice(null);
          } else {
            setActiveRentRollRowId(null);
            setResumeNotice(
              "이전에 편집하던 임대차 행이 삭제되었거나 이동하여 목록 상단으로 안내합니다."
            );
          }
        } else {
          setActiveRentRollRowId(null);
          setResumeNotice(null);
        }
      } else {
        setRentRollSubTab("actual");
        setActiveRentRollRowId(null);
        setResumeNotice(null);
      }
    }
  }, []);

  useImServerHydration({
    buildingIdParam,
    exactImIdParam,
    isFreshParam,
    initialFreshStarterItem: initialFreshItem,
    initialHydrationDoneRef,
    currentUserIdRef,
    hydratedUserIdRef,
    userInteractedRef,
    selectedIdRef,
    itemsRef,
    lastAppliedQueryIdRef,
    pendingUrlBuildingIdRef,
    brokerSectionTouchedRef,
    profileDefaultsRef,
    setItems,
    setSelectedId,
    setMissingTargetBuildingId,
    setAmbiguousTargetCandidates,
    setIsHydrated,
    setBrokerName,
    setBrokerageName,
    setBrokerPhone,
    setIsBrokerSectionOpen,
    applyItemToFormState,
    persistImItems,
    onFreshDraftCreated: (freshBldId) => {
      inFlightSelfUrlIdsRef.current.add(freshBldId);
      lastAppliedQueryIdRef.current = freshBldId;
      pendingUrlBuildingIdRef.current = freshBldId;
      replaceBuildingQueryUrl(freshBldId, false);
    },
    onLoadError: (message) => {
      setSummaryLoadError(message);
      showUndoToast({ message, variant: "destructive" });
    },
    onLoadSuccess: () => {
      setSummaryLoadError(null);
    },
    syncGenerationRef,
    setIsTruncated: setIsImListTruncated,
  });

  const actualContractSummary = useMemo(
    () => summarizeRentRollContracts(rentRoll),
    [rentRoll]
  );

  const totalRentManwon = actualContractSummary.totalMonthlyRentManwon;
  const totalDepositManwon = actualContractSummary.totalDepositManwon;
  const expectedRentManwon = useMemo(
    () => sumRentRollMetric(expectedRentRoll, "monthlyRentManwon", "rent_manwon"),
    [expectedRentRoll]
  );
  const expectedDepositManwon = useMemo(
    () => sumRentRollMetric(expectedRentRoll, "depositManwon", "deposit_manwon"),
    [expectedRentRoll]
  );

  const expectedYieldPct = useMemo(() => {
    if (
      !askingPriceManwon ||
      askingPriceManwon <= 0 ||
      !hasExistingRentRollData(expectedRentRoll)
    ) {
      return 0;
    }
    const netInv = askingPriceManwon - expectedDepositManwon;
    if (netInv <= 0 || expectedRentManwon <= 0) return 0;
    return ((expectedRentManwon * 12) / netInv) * 100;
  }, [askingPriceManwon, expectedDepositManwon, expectedRentManwon, expectedRentRoll]);

  const isActualYieldComputable =
    actualContractSummary.activeLeaseContractCount === 0
      ? Boolean(
          askingPriceManwon > 0 &&
            normalizePostureForSelector(investmentPosture) !== "owner_occupied" &&
            normalizePostureForSelector(investmentPosture) !== "development" &&
            currentItem?.grossYieldPct &&
            currentItem.grossYieldPct > 0 &&
            !currentItem.isDirty &&
            !currentItem.hasUnpublishedEdits
        )
      : actualContractSummary.isYieldComputable &&
        askingPriceManwon > 0 &&
        askingPriceManwon > totalDepositManwon;

  const actualYieldPendingReason = useMemo(() => {
    if (
      actualContractSummary.activeLeaseContractCount > 0 &&
      !actualContractSummary.isYieldComputable
    ) {
      return "임대 금액 미입력 · 수익률 계산 대기";
    }
    if (
      actualContractSummary.activeLeaseContractCount > 0 &&
      askingPriceManwon > 0 &&
      askingPriceManwon <= totalDepositManwon
    ) {
      return "매매가 ≤ 보증금 · 실투자금 분모 확인 필요";
    }
    if (!askingPriceManwon || askingPriceManwon <= 0) {
      return "희망 매매가 미입력 · 수익률 계산 대기";
    }
    return null;
  }, [actualContractSummary, askingPriceManwon, totalDepositManwon]);

  const calculatedYield = useMemo(() => {
    if (!askingPriceManwon || askingPriceManwon <= 0) return 0;
    if (
      actualContractSummary.activeLeaseContractCount > 0 &&
      !actualContractSummary.isYieldComputable
    ) {
      return 0;
    }
    const netInvestment = askingPriceManwon - totalDepositManwon;
    if (netInvestment <= 0) return 0;
    if (actualContractSummary.activeLeaseContractCount > 0) {
      return ((totalRentManwon * 12) / netInvestment) * 100;
    }
    if (rentRoll.length > 0) return 0;
    const normP = normalizePostureForSelector(investmentPosture);
    if (
      normP !== "owner_occupied" &&
      normP !== "development" &&
      currentItem?.grossYieldPct &&
      currentItem.grossYieldPct > 0 &&
      !currentItem.isDirty &&
      !currentItem.hasUnpublishedEdits
    ) {
      return currentItem.grossYieldPct;
    }
    return 0;
  }, [
    askingPriceManwon,
    totalRentManwon,
    totalDepositManwon,
    rentRoll.length,
    investmentPosture,
    currentItem,
    actualContractSummary,
  ]);

  const liveNumericFacts = useMemo<LiveImNumericFacts>(() => {
    const capRatePct =
      askingPriceManwon > 0 && totalRentManwon > 0
        ? ((totalRentManwon * 12 * 0.95) / askingPriceManwon) * 100
        : 0;
    const unitFacts = rentRoll
      .filter((r) => resolveEffectiveRentRollStatus(r) === "occupied")
      .map((r) => ({
        floor: String(r.floor || "").trim(),
        unit: String(r.unit || "").trim(),
        monthlyRentManwon: getRentRollRowMonthlyRentManwon(r),
        depositManwon: getRentRollRowDepositManwon(r),
      }));
    const rentFreeAnnualDeductionManwon = computeRentFreeAnnualDeductionFromRentRoll(
      rentRoll as unknown as ReadonlyArray<Record<string, unknown>>,
    );
    const rentFreeAdjustedYieldPct = computeRentFreeAdjustedYieldPct({
      askingPriceManwon,
      totalDepositManwon,
      totalRentManwon,
      rentFreeAnnualDeductionManwon,
    });
    const parsedGfaSqm = Number(String(gfaSqm || "").replace(/,/g, ""));
    const parsedLandSqm = Number(String(landAreaSqm || "").replace(/,/g, ""));
    const baseFacts: Omit<LiveImNumericFacts, "factRevision"> = {
      askingPriceManwon,
      totalDepositManwon,
      totalRentManwon,
      calculatedYield,
      ...(Number.isFinite(parsedGfaSqm) && parsedGfaSqm > 0 ? { gfaSqm: parsedGfaSqm } : {}),
      ...(Number.isFinite(parsedLandSqm) && parsedLandSqm > 0 ? { landAreaSqm: parsedLandSqm } : {}),
      rentFreeAnnualDeductionManwon,
      rentFreeAdjustedYieldPct,
      capRatePct,
      expectedYieldPct,
      expectedRentManwon,
      expectedDepositManwon,
      unitFacts,
      unconfirmedUnitCount: actualContractSummary.unconfirmedUnitCount,
    };
    return {
      ...baseFacts,
      factRevision: computeImLiveFactRevision(baseFacts),
    };
  }, [
    askingPriceManwon,
    totalDepositManwon,
    totalRentManwon,
    calculatedYield,
    gfaSqm,
    landAreaSqm,
    expectedYieldPct,
    expectedRentManwon,
    expectedDepositManwon,
    rentRoll,
    actualContractSummary.unconfirmedUnitCount,
  ]);

  const unresolvedStaleHighlights = useMemo(
    () =>
      axiosHighlights
        .map((hl, idx) => ({
          idx,
          hl,
          res: detectStaleHighlightNumbers(hl, liveNumericFacts),
        }))
        .filter((entry) => entry.res.unresolvedStale),
    [axiosHighlights, liveNumericFacts]
  );

  const autosaveData = useMemo(
    () => stripVolatileAutosaveFields(currentItem),
    [currentItem]
  );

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
    onSave: async ({ data: draftItem, keepalive }) => {
      if (!draftItem) return;
      const hasMeaningfulTitle = Boolean(
        draftItem.title?.trim() && draftItem.title.trim() !== "새 IM"
      );
      const hasMeaningfulHighlights = Boolean(
        draftItem.axiosHighlights?.some(
          (h) => Boolean(h?.headline?.trim() || h?.brief?.trim())
        )
      );
      const hasMeaningfulPhotos = Boolean(
        Array.isArray(draftItem.photos) && draftItem.photos.length > 0
      );
      const hasMeaningfulRentRoll = Boolean(
        Array.isArray(draftItem.rentRoll) &&
          draftItem.rentRoll.some((r) =>
            Boolean(
              r?.tenantName?.trim() ||
                (r?.depositManwon ?? 0) > 0 ||
                (r?.monthlyRentManwon ?? 0) > 0 ||
                (r?.areaSqm ?? 0) > 0
            )
          )
      );
      if (
        !draftItem.address?.trim() &&
        !((draftItem.askingPriceManwon ?? 0) > 0) &&
        !hasMeaningfulTitle &&
        !draftItem.handoverNote?.trim() &&
        !hasMeaningfulHighlights &&
        !hasMeaningfulPhotos &&
        !hasMeaningfulRentRoll &&
        draftItem.status !== "published"
      ) {
        return;
      }
      const targetBid = draftItem.buildingId || draftItem.id;
      const sanitizedDraft: ImListItem = {
        ...(draftItem as ImListItem),
        ...(Array.isArray(draftItem.photos)
          ? {
              photos: sanitizePhotosForSync(draftItem.photos),
              photoNames: sanitizePhotosForSync(draftItem.photos).map((p) => p.name),
            }
          : {}),
      };
      const imPayloadForSync =
        sanitizedDraft.hasUnpublishedEdits === true
          ? { ...sanitizedDraft, status: "draft" as const }
          : sanitizedDraft;
      const photosExplicitlyCleared =
        photosClearedIdsRef.current.has(draftItem.id) &&
        (!Array.isArray(sanitizedDraft.photos) || sanitizedDraft.photos.length === 0);
      const res = await fetch("/api/broker/workspace/summary", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        ...(keepalive ? { keepalive: true } : {}),
        body: JSON.stringify({
          action: "upsert_im",
          buildingId: targetBid,
          imId: draftItem.id,
          imItem: imPayloadForSync,
          ...(photosExplicitlyCleared ? { photosExplicitlyCleared: true } : {}),
        }),
      });
      const resJson = await res.json().catch(() => null);
      if (!res.ok) {
        const err = new Error(
          typeof resJson?.error === "string" && resJson.error.trim()
            ? resJson.error
            : "IM save failed"
        ) as Error & { status?: number; serverVersion?: number | string };
        err.status = res.status;
        if (resJson?.serverVersion !== undefined) {
          err.serverVersion = resJson.serverVersion;
        }
        throw err;
      }
      try {
        syncSavedImToLocalStorageAndDealcards({
          activeUid: currentUserIdRef.current,
          draftItem,
          targetBid,
          persistImItems,
        });
      } catch {
        // ignore storage errors
      }
      return {
        ...(resJson?.version !== undefined ? { version: resJson.version } : {}),
        savedData: draftItem,
      };
    },
  });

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

  useEffect(() => {
    const rawBid = searchParams.get("buildingId");
    const rawId = searchParams.get("id");
    const queryId = rawBid || rawId;
    const exactImId = rawBid && rawId ? rawId : null;
    if (!queryId) return;
    if (awaitingExplicitSelection || summaryLoadError) return;
    const effectiveMatchToken = exactImId || queryId;
    const transitionState = evaluateSearchParamsSelfTransition({
      queryId,
      exactImId,
      pendingUrlId: pendingUrlBuildingIdRef.current,
      lastAppliedId: lastAppliedQueryIdRef.current,
      inFlightIds: inFlightSelfUrlIdsRef.current,
    });
    if (transitionState === "arrived") {
      lastAppliedQueryIdRef.current = effectiveMatchToken;
      pendingUrlBuildingIdRef.current = null;
      inFlightSelfUrlIdsRef.current.clear();
      setMissingTargetBuildingId((prev) => (prev === null ? prev : null));
      setAmbiguousTargetCandidates((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    if (transitionState === "in_flight") {
      return;
    }
    const { match, ambiguous } = resolveImTargetCandidates(items, queryId, exactImId);
    if (match) {
      lastAppliedQueryIdRef.current = effectiveMatchToken;
      setMissingTargetBuildingId((prev) => (prev === null ? prev : null));
      setAmbiguousTargetCandidates((prev) => (prev.length === 0 ? prev : []));
      if (match.id !== selectedIdRef.current) {
        selectedIdRef.current = match.id;
        setSelectedId(match.id);
      }
    } else if (ambiguous.length > 1 && isHydrated && !isFreshParam) {
      setMissingTargetBuildingId((prev) => (prev === null ? prev : null));
      setAmbiguousTargetCandidates(ambiguous);
      selectedIdRef.current = "";
      setSelectedId("");
    } else if (isHydrated && !isFreshParam) {
      setAmbiguousTargetCandidates((prev) => (prev.length === 0 ? prev : []));
      setMissingTargetBuildingId(queryId);
      selectedIdRef.current = "";
      setSelectedId("");
    }
  }, [searchParams, items, isHydrated, isFreshParam, awaitingExplicitSelection, summaryLoadError]);

  useEffect(() => {
    if (!isHydrated || !currentItem?.id || missingTargetBuildingId) return;
    writeImResumeState(currentItem.id, {
      editorTab: activeEditorTab,
      rentRollSubTab,
      activeRowId: activeRentRollRowId,
      updatedAt: new Date().toISOString(),
    });
  }, [
    isHydrated,
    currentItem?.id,
    missingTargetBuildingId,
    activeEditorTab,
    rentRollSubTab,
    activeRentRollRowId,
  ]);

  useEffect(() => {
    previewReturnSnapshotRef.current = null;
    if (currentItem) {
      applyItemToFormState(currentItem);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentItem?.id, applyItemToFormState]);

  const handleBeforeEnterPreview = useCallback(() => {
    if (typeof document === "undefined") return;
    const scroller = editorScrollContainerRef.current;
    const scrollTop = scroller?.scrollTop ?? 0;
    const maxScroll = Math.max(1, (scroller?.scrollHeight ?? 0) - (scroller?.clientHeight ?? 0));
    const scrollRatio = Math.min(1, Math.max(0, scrollTop / maxScroll));

    let anchorTestId: string | null = null;
    let anchorOffsetTop = 0;
    if (scroller) {
      const scrollerTop = scroller.getBoundingClientRect().top;
      const candidates = Array.from(
        scroller.querySelectorAll<HTMLElement>("[data-testid]")
      );
      for (const el of candidates) {
        if (el.closest(".hidden, [hidden], [aria-hidden='true']")) continue;
        const rect = el.getBoundingClientRect();
        if (rect.height <= 0) continue;
        if (rect.bottom >= scrollerTop) {
          anchorTestId = el.getAttribute("data-testid");
          anchorOffsetTop = rect.top - scrollerTop;
          break;
        }
      }
    }

    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const inEditor = Boolean(activeEl && scroller?.contains(activeEl));
    previewReturnSnapshotRef.current = {
      docId: selectedIdRef.current,
      step: activeEditorTabRef.current,
      subTab: rentRollSubTabRef.current,
      scrollTop,
      scrollRatio,
      anchorTestId,
      anchorOffsetTop,
      focusId: inEditor ? activeEl?.id || null : null,
      focusTestId: inEditor ? activeEl?.getAttribute("data-testid") || null : null,
    };
  }, []);

  const handleReturnFromPreview = useCallback(() => {
    const snap = previewReturnSnapshotRef.current;
    previewReturnSnapshotRef.current = null;
    if (!snap) return;
    if (
      snap.docId !== selectedIdRef.current ||
      snap.step !== activeEditorTabRef.current ||
      snap.subTab !== rentRollSubTabRef.current
    ) {
      return;
    }
    setNavReason("preview-return");
    if (typeof window === "undefined") return;
    const restore = () => {
      const scroller = editorScrollContainerRef.current;
      if (scroller) {
        let restored = false;
        if (snap.anchorTestId) {
          const anchorEl = scroller.querySelector<HTMLElement>(
            `[data-testid="${snap.anchorTestId}"]`
          );
          if (anchorEl && !anchorEl.closest(".hidden, [hidden], [aria-hidden='true']")) {
            const scrollerRect = scroller.getBoundingClientRect();
            const anchorRect = anchorEl.getBoundingClientRect();
            if (anchorRect.height > 0 && scrollerRect.height > 0) {
              const delta = anchorRect.top - scrollerRect.top - (snap.anchorOffsetTop ?? 0);
              scroller.scrollTop = Math.max(0, scroller.scrollTop + delta);
              restored = true;
            }
          }
        }
        if (!restored) {
          const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
          scroller.scrollTop =
            snap.scrollTop > 0
              ? Math.min(maxScroll || snap.scrollTop, snap.scrollTop)
              : Math.round(snap.scrollRatio * maxScroll);
        }
      }
      if (typeof document !== "undefined") {
        const focusEl =
          (snap.focusId ? document.getElementById(snap.focusId) : null) ||
          (snap.focusTestId
            ? document.querySelector<HTMLElement>(`[data-testid="${snap.focusTestId}"]`)
            : null);
        if (
          focusEl &&
          focusEl.isConnected &&
          !focusEl.closest(".hidden, [hidden], [aria-hidden='true']") &&
          typeof focusEl.focus === "function"
        ) {
          focusEl.focus({ preventScroll: true });
        }
      }
    };
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(restore);
    } else {
      restore();
    }
  }, []);

  const matchesImPostureTab = useCallback(
    (item: ImListItem, tab: ImPostureFilterKey) => {
      const normP = normalizePostureForSelector(item.investmentPosture);
      return (
        tab === "all" ||
        (tab === "income" && normP === "income") ||
        (tab === "owner" && normP === "owner_occupied") ||
        (tab === "value_dev" &&
          (normP === "development" || normP === "trading" || normP === "operating"))
      );
    },
    []
  );

  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const manualSyncBusyRef = useRef(false);
  const activeSyncFlightCountRef = useRef(0);
  const lastAutoSyncPullAtRef = useRef(0);
  const lastPublishGraceUntilRef = useRef(0);
  const inFlightDeletedImIdsRef = useRef<Set<string>>(new Set());
  const autosaveRef = useRef(autosave);
  useEffect(() => {
    autosaveRef.current = autosave;
  });

  const handleManualSync = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (opts?.silent && manualSyncBusyRef.current) return;
      const reqGen = ++syncGenerationRef.current;
      activeSyncFlightCountRef.current += 1;
      manualSyncBusyRef.current = true;
      if (!opts?.silent) setIsManualSyncing(true);
      try {
        if (autosaveRef.current.dirty) {
          await autosaveRef.current.flush();
        }
        const res = await fetch("/api/broker/workspace/summary", {
          cache: "no-store",
        });
        if (reqGen !== syncGenerationRef.current) return;
        if (res.status === 401 || res.status === 403) {
          purgeWorkspaceClientStorage();
          currentUserIdRef.current = null;
          hydratedUserIdRef.current = null;
          userInteractedRef.current = false;
          setIsHydrated(true);
          return;
        }
        if (!res.ok) {
          const msg = "제안서(IM) 목록을 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.";
          setSummaryLoadError(msg);
          setIsHydrated(true);
          if (!opts?.silent) {
            showUndoToast({
              message: msg,
              variant: "destructive",
            });
          }
          return;
        }
        const data = await res.json().catch(() => null);
        if (reqGen !== syncGenerationRef.current) return;
        if (!data?.ok) {
          const msg = "제안서(IM) 목록 응답을 확인하지 못했습니다. 다시 불러오기를 눌러 주세요.";
          setSummaryLoadError(msg);
          setIsHydrated(true);
          if (!opts?.silent) {
            showUndoToast({
              message: msg,
              variant: "destructive",
            });
          }
          return;
        }
        setSummaryLoadError(null);
        setIsImListTruncated(Boolean(data.imTruncated));
        setIsHydrated(true);

        const responseUid = extractWorkspaceResponseUserId(data);
        const prevUid = currentUserIdRef.current;
        let switchedAccount = false;
        if (responseUid) {
          const syncRes = syncActiveBrokerSessionStorage(responseUid);
          switchedAccount =
            syncRes.switched || Boolean(prevUid && prevUid !== responseUid);
          currentUserIdRef.current = responseUid;
          hydratedUserIdRef.current = responseUid;
          if (switchedAccount) {
            userInteractedRef.current = false;
            inFlightDeletedImIdsRef.current.clear();
          }
        }

        const uid = currentUserIdRef.current;
        const baseLocalSource = switchedAccount
          ? readScopedWorkspaceJson<ImListItem[]>(IM_STORAGE_KEY, uid, []).filter(
              (it) => !(it?.ownerUserId && uid && it.ownerUserId !== uid)
            )
          : itemsRef.current.filter(
              (it) => !(it?.ownerUserId && uid && it.ownerUserId !== uid)
            );

        const hasServerArray = Array.isArray(data.ims) || Array.isArray(data.imList);
        const serverList = Array.isArray(data.ims)
          ? (data.ims as ImListItem[])
          : Array.isArray(data.imList)
          ? (data.imList as ImListItem[])
          : [];

        if (!hasServerArray) {
          return;
        }

        const {
          sortedNext,
          nextSelectedId,
          unchangedForSilentPull,
          selectedFingerprintSame,
          currentSelectedNext,
        } = reconcileServerImListWithLocal({
          serverList,
          baseLocal: baseLocalSource,
          uid,
          inFlightDeletedIds: inFlightDeletedImIdsRef.current,
          currentSelectedId: switchedAccount ? "" : selectedIdRef.current,
        });
        if (buildingIdParam && !isFreshParam && !awaitingExplicitSelection) {
          const { match: targetMatch, ambiguous: targetAmbiguous } = resolveImTargetCandidates(
            sortedNext,
            buildingIdParam,
            exactImIdParam
          );
          if (targetMatch) {
            setMissingTargetBuildingId(null);
            setAmbiguousTargetCandidates([]);
            selectedIdRef.current = targetMatch.id;
            setSelectedId(targetMatch.id);
            itemsRef.current = sortedNext;
            setItems(sortedNext);
            persistImItems(sortedNext, uid);
            applyItemToFormState(targetMatch);
            return;
          } else if (targetAmbiguous.length > 1) {
            setMissingTargetBuildingId(null);
            setAmbiguousTargetCandidates(targetAmbiguous);
            selectedIdRef.current = "";
            setSelectedId("");
            itemsRef.current = sortedNext;
            setItems(sortedNext);
            persistImItems(sortedNext, uid);
            return;
          } else {
            setAmbiguousTargetCandidates([]);
            setMissingTargetBuildingId(buildingIdParam);
            selectedIdRef.current = "";
            setSelectedId("");
            itemsRef.current = sortedNext;
            setItems(sortedNext);
            persistImItems(sortedNext, uid);
            return;
          }
        }
        if (nextSelectedId !== selectedIdRef.current) {
          selectedIdRef.current = nextSelectedId;
          setSelectedId(nextSelectedId);
        }
        if (opts?.silent && !switchedAccount && unchangedForSilentPull) {
          return;
        }

        itemsRef.current = sortedNext;
        setItems(sortedNext);
        persistImItems(sortedNext, uid);
        if (switchedAccount && sortedNext.length === 0) {
          applyItemToFormState(
            createBlankImItem({
              id: "",
              buildingId: "",
              ownerUserId: uid,
              brokerName: profileDefaultsRef.current.brokerName,
              brokerageName: profileDefaultsRef.current.brokerageName,
              brokerPhone: profileDefaultsRef.current.brokerPhone,
            })
          );
        } else if (
          switchedAccount &&
          currentSelectedNext
        ) {
          applyItemToFormState(currentSelectedNext);
        } else if (
          !autosaveRef.current.dirty &&
          Date.now() > lastPublishGraceUntilRef.current &&
          currentSelectedNext &&
          !currentSelectedNext.isDirty &&
          !(opts?.silent && selectedFingerprintSame)
        ) {
          applyItemToFormState(currentSelectedNext);
        }
      } catch {
        if (reqGen !== syncGenerationRef.current) return;
        const msg = "네트워크 오류로 서버 동기화에 실패했습니다. 연결을 확인해 주세요.";
        setSummaryLoadError(msg);
        setIsHydrated(true);
        if (!opts?.silent) {
          showUndoToast({
            message: msg,
            variant: "destructive",
          });
        }
      } finally {
        activeSyncFlightCountRef.current = Math.max(
          0,
          activeSyncFlightCountRef.current - 1
        );
        if (activeSyncFlightCountRef.current === 0) {
          manualSyncBusyRef.current = false;
        }
        if (reqGen === syncGenerationRef.current) {
          setIsManualSyncing(false);
        }
      }
    },
    [
      applyItemToFormState,
      awaitingExplicitSelection,
      buildingIdParam,
      exactImIdParam,
      isFreshParam,
      persistImItems,
      showUndoToast,
    ]
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (/jsdom/i.test(navigator.userAgent || "")) return;
    const pullIfIdle = () => {
      if (document.visibilityState === "hidden") return;
      if (autosaveRef.current.dirty) return;
      if (isProvisioningSheet || isDownloadingPdf || isDownloadingPptx) return;
      const nowMs = Date.now();
      if (nowMs < lastPublishGraceUntilRef.current) return;
      if (nowMs - lastAutoSyncPullAtRef.current < 60_000) return;
      lastAutoSyncPullAtRef.current = nowMs;
      void handleManualSync({ silent: true });
    };
    const handleStorage = (ev: StorageEvent) => {
      if (!ev.key || !ev.key.startsWith(IM_STORAGE_KEY)) return;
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
  }, [handleManualSync, isProvisioningSheet, isDownloadingPdf, isDownloadingPptx]);

  const filteredItems = useMemo(() => {
    return sortImWorkspaceItems(
      items.filter((item) => {
        const displayTitle = item.title || "새 IM";
        const matchQuery =
          !searchQuery ||
          displayTitle.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (item.address || "").toLowerCase().includes(searchQuery.toLowerCase());
        return matchQuery && matchesImPostureTab(item, postureFilter);
      })
    );
  }, [items, searchQuery, postureFilter, matchesImPostureTab]);

  const handleImPostureFilterChange = useCallback(
    (nextTab: ImPostureFilterKey) => {
      setPostureFilter(nextTab);
      if (nextTab === "all") return;
      const nextMatches = itemsRef.current.filter((item) => {
        const displayTitle = item.title || "새 IM";
        const matchQuery =
          !searchQuery ||
          displayTitle.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (item.address || "").toLowerCase().includes(searchQuery.toLowerCase());
        return matchQuery && matchesImPostureTab(item, nextTab);
      });
      if (
        nextMatches.length > 0 &&
        !nextMatches.some((it) => it.id === (currentItem?.id || selectedIdRef.current))
      ) {
        const preserveListTab = tabParamRef.current === "list";
        selectImItem(nextMatches[0].id, {
          listSnapshot: itemsRef.current,
          syncUrl: !preserveListTab,
        });
        applyItemToFormState(nextMatches[0]);
      }
    },
    [currentItem?.id, matchesImPostureTab, searchQuery, selectImItem, applyItemToFormState]
  );

  const priceBandStr = useMemo(
    () => formatPriceRange((askingPriceManwon || 0) * 10000),
    [askingPriceManwon]
  );

  const priceEokPart = Math.floor((askingPriceManwon || 0) / 10000);
  const priceManwonRemainder = (askingPriceManwon || 0) % 10000;
  const formattedWonDisplay = wonInputFocused
    ? wonDraft
    : askingPriceManwon > 0
    ? (askingPriceManwon * 10000).toLocaleString("ko-KR")
    : "";

  const handleWonPriceChange = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setWonDraft("");
      setAskingPriceManwon(0);
      syncCurrentItemPatch({ askingPriceManwon: 0 });
      return;
    }
    if (/[억천백만]/.test(trimmed)) {
      setWonDraft(rawText);
    } else {
      const digits = trimmed.replace(/\D/g, "");
      if (!digits) {
        setWonDraft("");
        setAskingPriceManwon(0);
        syncCurrentItemPatch({ askingPriceManwon: 0 });
        return;
      }
      const krwNum = Number(digits);
      setWonDraft(
        Number.isFinite(krwNum) && krwNum > 0 ? krwNum.toLocaleString("ko-KR") : ""
      );
    }
    const nextManwon = parseKrwInputToManwon(trimmed);
    setAskingPriceManwon(nextManwon);
    syncCurrentItemPatch({ askingPriceManwon: nextManwon });
  };

  const handleSplitPriceChange = (nextEok: number, nextMan: number) => {
    const safeEok = Number.isFinite(nextEok) && nextEok >= 0 ? Math.floor(nextEok) : 0;
    const safeMan = Number.isFinite(nextMan) && nextMan >= 0 ? Math.floor(nextMan) : 0;
    if (safeEok >= 100_000_000 && safeMan === 0) {
      const man = Math.round(safeEok / 10000);
      setAskingPriceManwon(man);
      setWonDraft((man * 10000).toLocaleString("ko-KR"));
      syncCurrentItemPatch({ askingPriceManwon: man });
      return;
    }
    if (safeEok >= 100000 && safeMan === 0) {
      setAskingPriceManwon(safeEok);
      setWonDraft((safeEok * 10000).toLocaleString("ko-KR"));
      syncCurrentItemPatch({ askingPriceManwon: safeEok });
      return;
    }
    const combinedManwon = safeEok * 10000 + safeMan;
    setAskingPriceManwon(combinedManwon);
    setWonDraft(
      combinedManwon > 0 ? (combinedManwon * 10000).toLocaleString("ko-KR") : ""
    );
    syncCurrentItemPatch({ askingPriceManwon: combinedManwon });
  };

  const handleLookupAddress = async (overrideAddress?: string) => {
    const reqAddress = (
      typeof overrideAddress === "string" ? overrideAddress : address
    ).trim();
    if (!reqAddress) {
      setActionAlert("주소를 먼저 입력해 주세요.");
      return;
    }
    const hasLotOrRoadNumber =
      /(?:산\s*)?\d{1,5}(?:-\d{1,5})?(?:\s*번지)?|(?:대로|로|길)\s*\d{1,5}(?:-\d{1,5})?/.test(
        reqAddress
      );
    if (!hasLotOrRoadNumber) {
      setActionAlertCode("ADDRESS_LOT_NUMBER_REQUIRED");
      setActionAlert(
        "다른 건물이 잘못 조회되지 않도록 번지(예: 역삼동 823-24) 또는 도로명 건물번호까지 입력한 뒤 눌러 주세요."
      );
      return;
    }
    const targetId = currentItem?.id || selectedIdRef.current;
    const originItem = currentItem;
    const originTitle = imTitle;
    const originGfa = gfaSqm;
    const originLand = landAreaSqm;
    const originZoning = zoning;
    const originCompletion = completionDate;
    const originPrice = askingPriceManwon;
    const originRentRoll = [...rentRoll];
    const originHandover = handoverNote;
    const originPhotoEntries = [...photoEntries];
    const originPhotoNames = [...photoNames];

    setIsLookingUpAddress(true);
    setActionAlert(null);
    try {
      const res = await fetch(
        `/api/buildings/lookup?address=${encodeURIComponent(reqAddress)}`
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        const isStillSelected = selectedIdRef.current === targetId;
        const nextGfa = data.grossFloorAreaSqm || data.gfaSqm || originGfa;
        const nextLand = data.landAreaSqm || originLand;
        const nextZoning = data.zoning || originZoning;
        const nextCompletion = data.completionDate || data.useAprDay || originCompletion;
        const nextPnu =
          typeof data.pnu === "string" && data.pnu.trim()
            ? data.pnu.trim()
            : originItem?.pnu;
        const nextLat =
          data.lat != null && data.lat !== "" && Number.isFinite(Number(data.lat))
            ? Number(data.lat)
            : originItem?.lat;
        const nextLng =
          data.lng != null && data.lng !== "" && Number.isFinite(Number(data.lng))
            ? Number(data.lng)
            : originItem?.lng;
        const rawFloorsAbove = Number(data.floorsAbove ?? data.grndFlrCnt);
        const rawFloorsBelow = Number(data.floorsBelow ?? data.ugrndFlrCnt);
        const nextFloorsAbove =
          Number.isFinite(rawFloorsAbove) && rawFloorsAbove > 0
            ? rawFloorsAbove
            : originItem?.floorsAbove;
        const nextFloorsBelow =
          Number.isFinite(rawFloorsBelow) && rawFloorsBelow >= 0
            ? rawFloorsBelow
            : originItem?.floorsBelow;
        const rawMainPurpose = data.mainPurpose ?? data.mainPurpsCdNm;
        const nextMainPurpose =
          typeof rawMainPurpose === "string" && rawMainPurpose.trim()
            ? rawMainPurpose.trim()
            : originItem?.mainPurpose;
        const fetchedRegisterName =
          typeof (data.registerBuildingName ?? data.buildingName ?? data.bldNm) === "string"
            ? String(data.registerBuildingName ?? data.buildingName ?? data.bldNm).trim()
            : "";
        const nextBuildingName =
          typeof (data.buildingName ?? data.bldNm) === "string"
            ? String(data.buildingName ?? data.bldNm).trim()
            : "";
        const isRawLedgerTitleOnly = data.buildingNameSource === "building_register";
        const rawBcr = Number(data.bcrPct ?? data.bcRat);
        const nextBcrPct =
          Number.isFinite(rawBcr) && rawBcr > 0 ? rawBcr : originItem?.bcrPct;
        const rawFar = Number(data.farPct ?? data.vlRat);
        const nextFarPct =
          Number.isFinite(rawFar) && rawFar > 0 ? rawFar : originItem?.farPct;
        const rawParking = Number(data.parkingSpaces ?? data.parkingTotal ?? data.totPkngCnt);
        const nextParkingTotal =
          Number.isFinite(rawParking) && rawParking >= 0
            ? rawParking
            : originItem?.parkingTotal;
        const rawElevators = Number(
          data.elevators ?? data.elevatorCount ?? data.rideUseElvtCnt
        );
        const nextElevatorCount =
          Number.isFinite(rawElevators) && rawElevators >= 0
            ? rawElevators
            : originItem?.elevatorCount;
        const rawOfficialPrice = Number(
          data.officialLandPricePerSqm ??
            data.landPricePerSqm ??
            data.officialLandPriceWonSqm
        );
        const nextOfficialLandPricePerSqm =
          Number.isFinite(rawOfficialPrice) && rawOfficialPrice > 0
            ? rawOfficialPrice
            : originItem?.officialLandPricePerSqm;
        const nextParcels =
          Array.isArray(data.parcels) && data.parcels.length > 0
            ? data.parcels
            : undefined;
        const expandedMultiAddress =
          (data.attachedLotsAutoDiscovered || /\s*외\s*\d*/.test(reqAddress)) &&
          typeof data.canonicalMultiParcelAddress === "string" &&
          data.canonicalMultiParcelAddress.trim()
            ? data.canonicalMultiParcelAddress.trim()
            : undefined;

        if (isStillSelected) {
          if (expandedMultiAddress) setAddress(expandedMultiAddress);
          if (nextGfa) setGfaSqm(String(nextGfa));
          if (nextLand) setLandAreaSqm(String(nextLand));
          if (nextZoning) setZoning(String(nextZoning));
          if (nextCompletion) setCompletionDate(String(nextCompletion));
          if (nextBcrPct !== undefined) setBcrPct(nextBcrPct);
          if (nextFarPct !== undefined) setFarPct(nextFarPct);
          if (nextParkingTotal !== undefined) setParkingTotal(nextParkingTotal);
          if (nextElevatorCount !== undefined) setElevatorCount(nextElevatorCount);
          if (nextOfficialLandPricePerSqm !== undefined) {
            setOfficialLandPricePerSqm(nextOfficialLandPricePerSqm);
          }
          if (Array.isArray(data.floors) && data.floors.length > 0) {
            setBuildingRegisterFloors(data.floors);
          }
          setParcels(nextParcels);
          setLedgerBuildingNameHint(fetchedRegisterName || null);
        }

        const isSampleOrigin =
          SAMPLE_SEED_IDS.has(originItem?.id || "") ||
          SAMPLE_SEED_IDS.has(originItem?.buildingId || "");
        const isDifferentFromSample =
          !reqAddress.includes("서교동") && !reqAddress.includes("양평동");
        const todayDot = formatDateYmdKst(new Date(), ".");
        const baseSources: ImFieldSourceMap = {
          ...(originItem?.fieldSources || {}),
          ...(nextGfa ? { gfaSqm: { kind: "ledger", fetchedAt: todayDot } } : {}),
          ...(nextLand ? { landAreaSqm: { kind: "ledger", fetchedAt: todayDot } } : {}),
          ...(nextZoning ? { zoning: { kind: "ledger", fetchedAt: todayDot } } : {}),
          ...(nextCompletion ? { completionDate: { kind: "ledger", fetchedAt: todayDot } } : {}),
        };
        if (isStillSelected) {
          setFieldSources(baseSources);
        }
        const patch: Partial<ImListItem> = {
          ...(expandedMultiAddress ? { address: expandedMultiAddress } : {}),
          gfaSqm: nextGfa ? String(nextGfa) : originGfa,
          landAreaSqm: nextLand ? String(nextLand) : originLand,
          zoning: nextZoning ? String(nextZoning) : originZoning,
          completionDate: nextCompletion ? String(nextCompletion) : originCompletion,
          fieldSources: baseSources,
          ...(nextPnu !== undefined ? { pnu: nextPnu } : {}),
          ...(nextLat !== undefined ? { lat: nextLat } : {}),
          ...(nextLng !== undefined ? { lng: nextLng } : {}),
          ...(nextFloorsAbove !== undefined ? { floorsAbove: nextFloorsAbove } : {}),
          ...(nextFloorsBelow !== undefined ? { floorsBelow: nextFloorsBelow } : {}),
          ...(nextMainPurpose !== undefined ? { mainPurpose: nextMainPurpose } : {}),
          ...(nextBcrPct !== undefined ? { bcrPct: nextBcrPct } : {}),
          ...(nextFarPct !== undefined ? { farPct: nextFarPct } : {}),
          ...(nextParkingTotal !== undefined ? { parkingTotal: nextParkingTotal } : {}),
          ...(nextElevatorCount !== undefined ? { elevatorCount: nextElevatorCount } : {}),
          ...(nextOfficialLandPricePerSqm !== undefined
            ? { officialLandPricePerSqm: nextOfficialLandPricePerSqm }
            : {}),
          parcels: nextParcels,
          ...(isDifferentFromSample ? { isSample: false } : {}),
        };

        const isBlankOrDefaultTitle =
          !originTitle.trim() ||
          originTitle === "마포구 서교동 꼬마빌딩" ||
          originTitle === "영등포구 양평동 꼬마빌딩" ||
          originTitle === "새 IM";

        if (isBlankOrDefaultTitle) {
          if (nextBuildingName && !isRawLedgerTitleOnly) {
            if (isStillSelected) setImTitle(nextBuildingName);
            patch.title = nextBuildingName;
          } else if (
            originTitle === "마포구 서교동 꼬마빌딩" ||
            originTitle === "영등포구 양평동 꼬마빌딩"
          ) {
            // Do not keep misleading sample title or blindly overwrite with outdated ledger bldNm
            if (isStillSelected) setImTitle("");
            patch.title = "";
          }
        } else if (
          isSampleOrigin &&
          isDifferentFromSample &&
          (originTitle === "마포구 서교동 꼬마빌딩" ||
            originTitle === "영등포구 양평동 꼬마빌딩")
        ) {
          const replacement = !isRawLedgerTitleOnly && nextBuildingName ? nextBuildingName : "";
          if (isStillSelected) setImTitle(replacement);
          patch.title = replacement;
        }

        const liveRentRoll = isStillSelected
          ? latestRentRollRef.current
          : itemsRef.current.find((it) => it.id === targetId)?.rentRoll || originRentRoll;
        const ledgerFloors = Array.isArray(data.floors) ? data.floors : undefined;
        const ledgerAbove = Number(data.floorsAbove) || 0;
        const ledgerBelow = Number(data.floorsBelow) || 0;
        const ledgerRows = consolidateRegisterFloorsForRentRoll(
          ledgerFloors,
          ledgerAbove,
          ledgerBelow,
        );

        if (isSampleOrigin && isDifferentFromSample) {
          if (originPrice === 950000) {
            if (isStillSelected) {
              setAskingPriceManwon(0);
              setWonDraft("");
            }
            patch.askingPriceManwon = 0;
          }
          if (liveRentRoll.some((r) => r.id === "r-b1")) {
            const freshRows =
              ledgerRows.length > 0
                ? ledgerRows
                : generateFloorScaffolding(
                    ledgerAbove || 3,
                    ledgerBelow || 1,
                    ledgerFloors,
                  );
            if (isStillSelected) {
              latestRentRollRef.current = freshRows;
              setRentRoll(freshRows);
              setPendingLedgerFloorMerge(null);
            }
            patch.rentRoll = freshRows;
          }
          if (originHandover === "잔금 시 전층 명도 조건 협의 완료") {
            if (isStillSelected) setHandoverNote("");
            patch.handoverNote = "";
          }
          if (
            originPhotoEntries.length > 0 &&
            originPhotoEntries.every((pe) => !pe.dataUrl) &&
            originPhotoNames.includes("exterior_front.jpg")
          ) {
            if (isStillSelected) {
              setPhotoNames([]);
              setPhotoEntries([]);
              latestPhotoEntriesRef.current = [];
            }
            patch.photoNames = [];
            patch.photos = [];
          }
        } else if (ledgerRows.length > 0) {
          const hasUserData = hasExistingRentRollData(liveRentRoll);
          if (!hasUserData) {
            if (isStillSelected) {
              latestRentRollRef.current = ledgerRows;
              setRentRoll(ledgerRows);
              setPendingLedgerFloorMerge(null);
            }
            patch.rentRoll = ledgerRows;
          } else {
            const mergeRes = mergeRentRollWithLedgerFloors(liveRentRoll, ledgerRows);
            if (
              isStillSelected &&
              (mergeRes.summary.addedFloors.length > 0 ||
                mergeRes.summary.unmatchedFloors.length > 0)
            ) {
              setPendingLedgerFloorMerge({
                mergedRows: mergeRes.rows,
                addedFloors: mergeRes.summary.addedFloors,
                missingFloors: mergeRes.summary.unmatchedFloors,
                ledgerCount: ledgerRows.length,
              });
            }
          }
        } else if (
          liveRentRoll.every(
            (r) => r.id.startsWith("scaffold-") && !r.depositManwon && !r.monthlyRentManwon
          ) &&
          (ledgerAbove > 0 || ledgerBelow > 0 || (Array.isArray(ledgerFloors) && ledgerFloors.length > 0))
        ) {
          const freshRows = generateFloorScaffolding(
            ledgerAbove || 3,
            ledgerBelow || 1,
            ledgerFloors
          );
          if (isStillSelected) {
            latestRentRollRef.current = freshRows;
            setRentRoll(freshRows);
            setPendingLedgerFloorMerge(null);
          }
          patch.rentRoll = freshRows;
        }
        syncCurrentItemPatch(patch, targetId);
        showUndoToast({
          message: "공적장부에서 건물 면적·용도지역 정보를 불러왔어요",
          variant: "success",
        });
      } else if (selectedIdRef.current === targetId) {
        setActionAlert(
          "공적장부 자동 조회 결과가 없어요. 아래 칸에 면적과 용도지역을 직접 적어 주세요."
        );
      }
    } catch {
      if (selectedIdRef.current === targetId) {
        setActionAlert("공적장부 조회에 연결하지 못했어요. 아래 칸에 직접 입력해 주세요.");
      }
    } finally {
      setIsLookingUpAddress(false);
    }
  };

  const handleCreateNew = () => {
    skipNextResumeRestoreRef.current = true;
    setAwaitingExplicitSelection(false);
    setMissingTargetBuildingId(null);
    setAmbiguousTargetCandidates([]);
    const freshIds = mintUniqueFreshImIds();
    freshNewIdsRef.current.add(freshIds.id);
    layoutProfileTouchedRef.current = false;
    setEditionExplicitlyChosen(false);
    const newItem = createBlankImItem({
      id: freshIds.id,
      buildingId: freshIds.buildingId,
      ownerUserId: currentUserIdRef.current,
      brokerName: profileDefaultsRef.current.brokerName,
      brokerageName: profileDefaultsRef.current.brokerageName,
      brokerPhone: profileDefaultsRef.current.brokerPhone,
    });
    clearImResumeState(newItem.id);
    const next = [newItem, ...items];
    itemsRef.current = next;
    setItems(next);
    persistImItems(next);
    setActionAlert(null);
    setActiveEditorTab("specs");
    selectImItem(newItem.id, { listSnapshot: next });
    applyItemToFormState(newItem);
    showUndoToast({
      message: "빈 IM을 새로 열었어요. 건물 주소와 희망 매매가부터 적어 보세요.",
      variant: "success",
    });
  };

  const handleUnifiedRentRollImport = (
    nextRows: RentRollRowItem[],
    sourceLabel?: string,
  ) => {
    if (nextRows.length === 0) return;
    const targetId = currentItem?.id || selectedIdRef.current;
    const prevRows = [...latestRentRollRef.current];
    latestRentRollRef.current = nextRows;
    setRentRoll(nextRows);
    setPendingLedgerFloorMerge(null);
    syncCurrentItemPatch({ rentRoll: nextRows }, targetId);
    showUndoToast({
      message: `${sourceLabel || "받은 자료"}에서 ${nextRows.length}개 호실을 반영했어요`,
      undoAction: () => {
        if (selectedIdRef.current === targetId) {
          latestRentRollRef.current = prevRows;
          setRentRoll(prevRows);
        }
        syncCurrentItemPatch({ rentRoll: prevRows }, targetId);
      },
    });
  };

  const handleApplyLedgerFloorMerge = () => {
    if (!pendingLedgerFloorMerge) return;
    const targetId = currentItem?.id || selectedIdRef.current;
    const prevRows = [...latestRentRollRef.current];
    const nextRows = pendingLedgerFloorMerge.mergedRows;
    latestRentRollRef.current = nextRows;
    setRentRoll(nextRows);
    setPendingLedgerFloorMerge(null);
    syncCurrentItemPatch({ rentRoll: nextRows }, targetId);
    showUndoToast({
      message: `공부 층 구성에 맞춰 ${nextRows.length}행으로 정리했어요`,
      undoAction: () => {
        if (selectedIdRef.current === targetId) {
          latestRentRollRef.current = prevRows;
          setRentRoll(prevRows);
        }
        syncCurrentItemPatch({ rentRoll: prevRows }, targetId);
      },
    });
  };

  const handleExcelRentRollImport = (payload: RentRollImportPayload) => {
    const finalRows = mapRentRollImportPayloadToRows(payload);
    if (finalRows.length === 0) return;
    const targetId = currentItem?.id || selectedIdRef.current;
    const prevRows = [...rentRoll];
    const prevMeta = rentRollMeta;
    const prevPrice = askingPriceManwon;
    let didUpdatePrice = false;
    latestRentRollRef.current = finalRows;
    setRentRoll(finalRows);
    setRentRollMeta(payload.meta);
    const patch: Partial<ImListItem> = {
      rentRoll: finalRows,
      rentRollMeta: payload.meta,
    };
    const incomingPrice = Number(
      payload.askingPriceManwon ??
        (payload as unknown as { askingPrice?: number }).askingPrice
    );
    if (
      Number.isFinite(incomingPrice) &&
      incomingPrice > 0 &&
      (!askingPriceManwon ||
        askingPriceManwon <= 0 ||
        String(askingPriceManwon) === "68000")
    ) {
      didUpdatePrice = true;
      setAskingPriceManwon(incomingPrice);
      setWonDraft((incomingPrice * 10000).toLocaleString("ko-KR"));
      patch.askingPriceManwon = incomingPrice;
    }
    syncCurrentItemPatch(patch, targetId);
    showUndoToast({
      message: `엑셀 임대 현황 ${finalRows.length}개 층을 반영했어요`,
      undoAction: () => {
        const undoPatch: Partial<ImListItem> = {
          rentRoll: prevRows,
          rentRollMeta: prevMeta,
          ...(didUpdatePrice ? { askingPriceManwon: prevPrice } : {}),
        };
        if (selectedIdRef.current === targetId) {
          setRentRoll(prevRows);
          setRentRollMeta(prevMeta);
          if (didUpdatePrice) {
            setAskingPriceManwon(prevPrice);
            setWonDraft(
              prevPrice > 0 ? (prevPrice * 10000).toLocaleString("ko-KR") : ""
            );
          }
        }
        syncCurrentItemPatch(undoPatch, targetId);
      },
    });
  };

  const handleExpectedExcelRentRollImport = (payload: RentRollImportPayload) => {
    const finalRows = mapRentRollImportPayloadToRows(payload);
    if (finalRows.length === 0) return;
    const targetId = currentItem?.id || selectedIdRef.current;
    const prevExpected = [...expectedRentRoll];
    const prevExpectedMeta = expectedRentRollMeta;
    setExpectedRentRoll(finalRows);
    setExpectedRentRollMeta(payload.meta);
    syncCurrentItemPatch(
      { expectedRentRoll: finalRows, expectedRentRollMeta: payload.meta },
      targetId
    );
    showUndoToast({
      message: `기대수익률 임대 현황 ${finalRows.length}개 호실을 엑셀에서 반영했어요`,
      undoAction: () => {
        if (selectedIdRef.current === targetId) {
          setExpectedRentRoll(prevExpected);
          setExpectedRentRollMeta(prevExpectedMeta);
        }
        syncCurrentItemPatch(
          { expectedRentRoll: prevExpected, expectedRentRollMeta: prevExpectedMeta },
          targetId
        );
      },
    });
  };

  const revokeBlobUrlSafe = (u?: string) => {
    if (
      u &&
      u.startsWith("blob:") &&
      typeof URL !== "undefined" &&
      typeof URL.revokeObjectURL === "function"
    ) {
      try {
        URL.revokeObjectURL(u);
      } catch {
        // ignore revoke failures
      }
    }
  };

  const applyBudgetAndUploadStatuses = (entries: ImPhotoEntry[]): {
    displayEntries: ImPhotoEntry[];
    syncedEntries: ImPhotoEntry[];
    failedCount: number;
  } => {
    const detailed = sanitizePhotosForSyncDetailed(entries);
    const failedById = new Map<string, ImPhotoEntry>();
    const failedByName = new Map<string, ImPhotoEntry>();
    for (const fe of detailed.failedEntries) {
      if (fe.id) failedById.set(fe.id, fe);
      else failedByName.set(fe.name, fe);
    }
    const syncedById = new Map<string, ImPhotoEntry>();
    for (const se of detailed.synced) {
      if (se.id) syncedById.set(se.id, se);
    }
    const displayEntries = entries.map((pe) => {
      const failedMatch = (pe.id && failedById.get(pe.id)) || failedByName.get(pe.name);
      if (failedMatch) {
        return {
          ...pe,
          syncStatus: failedMatch.syncStatus,
          syncError: failedMatch.syncError,
        };
      }
      const syncedMatch = pe.id ? syncedById.get(pe.id) : undefined;
      if (syncedMatch) {
        return {
          ...pe,
          syncStatus: syncedMatch.syncStatus,
          syncError: null,
        };
      }
      return pe;
    });
    return {
      displayEntries,
      syncedEntries: detailed.synced,
      failedCount: detailed.failedEntries.length,
    };
  };

  const handlePhotoFilesSelected = (
    files: File[],
    forcedCategory?: "exterior" | "interior"
  ) => {
    if (files.length === 0) return;
    const targetId = currentItem?.id || selectedIdRef.current;
    photosClearedIdsRef.current.delete(targetId);
    const baseEntries = latestPhotoEntriesRef.current;
    const seenFingerprints = new Set<string>(
      baseEntries
        .map((p) => p.fingerprint)
        .filter((fp): fp is string => Boolean(fp))
    );
    const uniqueFiles: File[] = [];
    const duplicateNames: string[] = [];
    for (const f of files) {
      const fp = getPhotoFileFingerprint(f);
      if (seenFingerprints.has(fp)) {
        duplicateNames.push(f.name);
        continue;
      }
      seenFingerprints.add(fp);
      uniqueFiles.push(f);
    }
    if (duplicateNames.length > 0) {
      setPhotoDuplicateNotice(
        `이미 추가된 사진입니다 (${duplicateNames.slice(0, 2).join(", ")}${
          duplicateNames.length > 2 ? ` 외 ${duplicateNames.length - 2}장` : ""
        }) · 중복 추가를 건너뛰고 기존 사진을 유지했어요.`
      );
    } else {
      setPhotoDuplicateNotice(null);
    }
    if (uniqueFiles.length === 0) return;

    const addedEntries = buildAddedPhotoEntries(uniqueFiles, baseEntries, forcedCategory);
    addedEntries.forEach((entry, idx) => {
      if (entry.id && uniqueFiles[idx]) {
        photoFileByIdRef.current.set(entry.id, uniqueFiles[idx]);
      }
    });
    const mergedEntries = [...baseEntries, ...addedEntries];
    const nextNames = mergedEntries.map((p) => p.name);
    latestPhotoEntriesRef.current = mergedEntries;
    setPhotoEntries(mergedEntries);
    setPhotoNames(nextNames);
    const syncedInitial = sanitizePhotosForSync(mergedEntries);
    syncCurrentItemPatch(
      {
        photoNames: syncedInitial.map((p) => p.name),
        photos: syncedInitial,
      },
      targetId
    );
    const buildingFolderHint = currentItem?.buildingId || targetId;
    const compressionPromise = (async () => {
      const resolvedList: UploadedPhotoBatchItem[] = [];
      const BATCH_SIZE = 3;
      for (let bStart = 0; bStart < uniqueFiles.length; bStart += BATCH_SIZE) {
        const slice = uniqueFiles.slice(bStart, bStart + BATCH_SIZE);
        const batchOut = await Promise.all(
          slice.map(async (f, localIdx) => {
            const idx = bStart + localIdx;
            const out = await processAndUploadPhotoFile(f, buildingFolderHint);
            return { id: addedEntries[idx]?.id, name: f.name, ...out };
          })
        );
        resolvedList.push(...batchOut);
      }
      return resolvedList;
    })()
      .then((resolvedList) => {
        if (selectedIdRef.current === targetId) {
          const { entries: batchNext } = applyUploadedPhotoBatchResult(
            latestPhotoEntriesRef.current,
            resolvedList
          );
          const { displayEntries, syncedEntries } = applyBudgetAndUploadStatuses(batchNext);
          latestPhotoEntriesRef.current = displayEntries;
          setPhotoEntries(displayEntries);
          setPhotoNames(displayEntries.map((p) => p.name));
          syncCurrentItemPatch(
            { photoNames: syncedEntries.map((p) => p.name), photos: syncedEntries },
            targetId
          );
        } else {
          setItems((prev) => {
            const next = prev.map((it) => {
              if (it.id !== targetId) return it;
              const existingPhotos =
                Array.isArray(it.photos) && it.photos.length > 0 ? it.photos : mergedEntries;
              const updatedPhotos = sanitizePhotosForSync(
                applyUploadedPhotoBatchResult(existingPhotos, resolvedList).entries
              );
              return {
                ...it,
                photoNames: updatedPhotos.map((p) => p.name),
                photos: updatedPhotos,
                isDirty: true,
                ...(it.status === "published" ? { hasUnpublishedEdits: true } : {}),
              };
            });
            persistImItems(next);
            return next;
          });
        }
      })
      .finally(() => {
        pendingPhotoCompressionsRef.current.delete(compressionPromise);
        setIsCompressingPhotos(pendingPhotoCompressionsRef.current.size > 0);
      });
    pendingPhotoCompressionsRef.current.add(compressionPromise);
    setIsCompressingPhotos(true);
  };

  const handleRetryPhotoAtIndex = (entry: ImPhotoEntry, idx: number) => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const baseList =
      latestPhotoEntriesRef.current.length > 0 ? latestPhotoEntriesRef.current : photoEntries;
    const targetEntry = (entry.id && baseList.find((p) => p.id === entry.id)) || baseList[idx];
    if (!targetEntry) return;

    let fileForRetry = targetEntry.id ? photoFileByIdRef.current.get(targetEntry.id) : undefined;
    if (!fileForRetry && targetEntry.dataUrl && targetEntry.dataUrl.startsWith("data:")) {
      try {
        const [header, b64] = targetEntry.dataUrl.split(",");
        const mimeMatch = header.match(/data:([^;]+)/i);
        const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
        const binary = atob(b64 || "");
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        fileForRetry = new File([bytes], targetEntry.name, { type: mime });
      } catch {
        fileForRetry = undefined;
      }
    }
    if (!fileForRetry) {
      setActionAlert("원본 파일 정보가 없어 다시 선택해 추가해 주세요.");
      return;
    }

    const markUploading = baseList.map((pe, i) =>
      (targetEntry.id && pe.id === targetEntry.id) || (!targetEntry.id && i === idx)
        ? { ...pe, syncStatus: "uploading" as const, syncError: null }
        : pe
    );
    latestPhotoEntriesRef.current = markUploading;
    setPhotoEntries(markUploading);

    const buildingFolderHint = currentItem?.buildingId || targetId;
    const retryPromise = processAndUploadPhotoFile(fileForRetry, buildingFolderHint)
      .then((out) => {
        if (selectedIdRef.current !== targetId) return;
        const resolvedItem: UploadedPhotoBatchItem = {
          id: targetEntry.id,
          name: targetEntry.name,
          ...out,
        };
        const { entries: batchNext } = applyUploadedPhotoBatchResult(
          latestPhotoEntriesRef.current,
          [resolvedItem]
        );
        const { displayEntries, syncedEntries } = applyBudgetAndUploadStatuses(batchNext);
        latestPhotoEntriesRef.current = displayEntries;
        setPhotoEntries(displayEntries);
        setPhotoNames(displayEntries.map((p) => p.name));
        syncCurrentItemPatch(
          { photoNames: syncedEntries.map((p) => p.name), photos: syncedEntries },
          targetId
        );
      })
      .finally(() => {
        pendingPhotoCompressionsRef.current.delete(retryPromise);
        setIsCompressingPhotos(pendingPhotoCompressionsRef.current.size > 0);
      });
    pendingPhotoCompressionsRef.current.add(retryPromise);
    setIsCompressingPhotos(true);
  };

  const handleUpdatePhotoMeta = (
    idx: number,
    patch: { caption?: string; category?: "exterior" | "interior" | "general" }
  ) => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const baseList =
      latestPhotoEntriesRef.current.length > 0 ? latestPhotoEntriesRef.current : photoEntries;
    const nextEntries = baseList.map((pe, i) => (i === idx ? { ...pe, ...patch } : pe));
    latestPhotoEntriesRef.current = nextEntries;
    setPhotoEntries(nextEntries);
    syncCurrentItemPatch(
      { photoNames: nextEntries.map((pe) => pe.name), photos: sanitizePhotosForSync(nextEntries) },
      targetId
    );
  };

  const handleReorderPhoto = (fromIdx: number, toIdx: number) => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const baseList =
      latestPhotoEntriesRef.current.length > 0 ? latestPhotoEntriesRef.current : photoEntries;
    const nextEntries = reorderPhotoEntryList(baseList, fromIdx, toIdx);
    if (!nextEntries) return;
    latestPhotoEntriesRef.current = nextEntries;
    setPhotoEntries(nextEntries);
    setPhotoNames(nextEntries.map((pe) => pe.name));
    syncCurrentItemPatch(
      { photoNames: nextEntries.map((pe) => pe.name), photos: sanitizePhotosForSync(nextEntries) },
      targetId
    );
  };

  const handleSelectCoverPhoto = (coverTargetIdx: number) => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const baseList =
      latestPhotoEntriesRef.current.length > 0 ? latestPhotoEntriesRef.current : photoEntries;
    if (coverTargetIdx < 0 || coverTargetIdx >= baseList.length) return;
    const marked = baseList.map((pe, i) => ({
      ...pe,
      isCover: i === coverTargetIdx,
    }));
    const reordered =
      coverTargetIdx === 0
        ? marked
        : [marked[coverTargetIdx], ...marked.filter((_, i) => i !== coverTargetIdx)];
    latestPhotoEntriesRef.current = reordered;
    setPhotoEntries(reordered);
    setPhotoNames(reordered.map((pe) => pe.name));
    syncCurrentItemPatch(
      { photoNames: reordered.map((pe) => pe.name), photos: sanitizePhotosForSync(reordered) },
      targetId
    );
  };

  const handleRemovePhotoAtIndex = (
    entry: ImPhotoEntry,
    idx: number,
    options?: { skipUndo?: boolean }
  ) => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const baseList =
      latestPhotoEntriesRef.current.length > 0 ? latestPhotoEntriesRef.current : photoEntries;
    if (baseList.length > 0) {
      const removedIdx = entry.id
        ? baseList.findIndex((pe) => pe.id === entry.id)
        : idx;
      const effectiveIdx = removedIdx >= 0 ? removedIdx : idx;
      const removedEntry = baseList[effectiveIdx];
      const nextEntries = baseList.filter((_, i) => i !== effectiveIdx);
      const nextNames = nextEntries.map((pe) => pe.name);
      if (removedEntry) {
        revokeBlobUrlSafe(removedEntry.previewUrl);
        revokeBlobUrlSafe(removedEntry.url);
        if (!options?.skipUndo) {
          setDeletedPhotoUndoStack((prev) => [
            ...prev,
            { entry: removedEntry, index: effectiveIdx, targetId },
          ]);
        }
      }
      latestPhotoEntriesRef.current = nextEntries;
      setPhotoNames(nextNames);
      setPhotoEntries(nextEntries);
      const { syncedEntries } = applyBudgetAndUploadStatuses(nextEntries);
      if (nextEntries.length === 0) {
        photosClearedIdsRef.current.add(targetId);
      }
      syncCurrentItemPatch(
        {
          photoNames: nextNames,
          photos: syncedEntries,
        },
        targetId
      );
      return;
    }

    const nextNames = photoNames.filter((_, i) => i !== idx);
    latestPhotoEntriesRef.current = [];
    setPhotoNames(nextNames);
    setPhotoEntries([]);
    if (nextNames.length === 0) {
      photosClearedIdsRef.current.add(targetId);
    }
    syncCurrentItemPatch({ photoNames: nextNames, photos: [] }, targetId);
  };

  const handleUndoDeletePhoto = () => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const lastUndo = deletedPhotoUndoStack[deletedPhotoUndoStack.length - 1];
    if (!lastUndo || lastUndo.targetId !== targetId) return;
    setDeletedPhotoUndoStack((prev) => prev.slice(0, -1));
    photosClearedIdsRef.current.delete(targetId);

    const baseList =
      latestPhotoEntriesRef.current.length > 0 ? latestPhotoEntriesRef.current : photoEntries;
    let restoredEntry = lastUndo.entry;
    if (
      restoredEntry.id &&
      restoredEntry.previewUrl?.startsWith("blob:") &&
      typeof URL !== "undefined" &&
      typeof URL.createObjectURL === "function"
    ) {
      const storedFile = photoFileByIdRef.current.get(restoredEntry.id);
      if (storedFile) {
        restoredEntry = {
          ...restoredEntry,
          previewUrl: URL.createObjectURL(storedFile),
        };
      }
    }
    const insertIdx = Math.max(0, Math.min(lastUndo.index, baseList.length));
    const nextEntries = [...baseList];
    nextEntries.splice(insertIdx, 0, restoredEntry);
    const { displayEntries, syncedEntries } = applyBudgetAndUploadStatuses(nextEntries);
    latestPhotoEntriesRef.current = displayEntries;
    setPhotoEntries(displayEntries);
    setPhotoNames(displayEntries.map((p) => p.name));
    syncCurrentItemPatch(
      {
        photoNames: displayEntries.map((p) => p.name),
        photos: syncedEntries,
      },
      targetId
    );
  };

  const buildPhotosPayloadForRequest = () =>
    buildPhotosPayloadFromEntries(
      latestPhotoEntriesRef.current.length > 0
        ? latestPhotoEntriesRef.current
        : photoEntries
    );

  const resolveProvisionBuildingIds = (originItem?: ImListItem) =>
    resolveProvisionBuildingIdsPure(originItem, {
      buildingIdParam,
      sampleSeedIds: SAMPLE_SEED_IDS,
    });

  const buildCurrentRequestPayload = (originItem?: ImListItem, cleanTitle?: string) =>
    buildImQuickGenerateRequestPayload({
      address,
      askingPriceManwon,
      cleanTitle,
      axiosHighlights,
      rentRoll,
      rentRollMeta,
      expectedRentRoll,
      expectedRentRollMeta,
      investmentPosture,
      gfaSqm,
      completionDate,
      landAreaSqm,
      zoning,
      handoverNote,
      originItem,
      bcrPct,
      farPct,
      parkingTotal,
      elevatorCount,
      officialLandPricePerSqm,
      parcels,
      closingLine: brokerExtrasForm.closingLine,
      disclosurePolicy,
      brokerName,
      brokerageName,
      brokerPhone,
    });

  const handleOpenBottomSheet = async () => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const originItem = currentItem;
    await waitForPendingPhotoCompressions();
    const existingBid = originItem?.buildingId || "";
    if (UUID_REGEX.test(existingBid)) {
      if (selectedIdRef.current === targetId) {
        setBottomSheetBuildingId(existingBid);
        setIsBottomSheetOpen(true);
      }
      return;
    }
    if (!address.trim() || !askingPriceManwon || askingPriceManwon <= 0) {
      setActionAlert("상세 편집 창을 열려면 주소와 희망 매매가를 먼저 입력해 주세요.");
      return;
    }
    const cleanSheetTitle = imTitle.trim() === "새 IM" ? "" : imTitle.trim();
    const { buildingId: resolvedBid, legacyBuildingId } =
      resolveProvisionBuildingIds(originItem);
    const reqPayload = {
      ...(resolvedBid ? { buildingId: resolvedBid } : {}),
      ...(legacyBuildingId ? { legacyBuildingId } : {}),
      ...buildCurrentRequestPayload(originItem, cleanSheetTitle),
    };
    const parsedExtras = parseBrokerExtras(brokerExtrasFormToInput(brokerExtrasForm));
    const brokerExtrasPayload = parsedExtras.ok ? parsedExtras.value : brokerExtrasForm;
    const photosPayload = buildPhotosPayloadForRequest();

    setIsProvisioningSheet(true);
    setActionAlert(null);
    try {
      const res = await fetch("/api/broker/im-lite/quick-generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...reqPayload,
          brokerExtras: brokerExtrasPayload,
          photos: photosPayload,
          publishStatus: "draft",
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.buildingId && UUID_REGEX.test(data.buildingId)) {
        const syncedServerHighlights: ImAxiosHighlight[] | null =
          Array.isArray(data?.axiosHighlights) && data.axiosHighlights.length > 0
            ? data.axiosHighlights.slice(0, 3).map((h: any, idx: number) => ({
                headline: String(h?.headline ?? "").trim(),
                brief: String(h?.brief ?? "").trim(),
                tone:
                  h?.tone === "sky" || h?.tone === "mint"
                    ? h.tone
                    : idx === 1
                      ? "sky"
                      : idx === 2
                        ? "mint"
                        : "amber",
              }))
            : null;
        syncCurrentItemPatch(
          {
            buildingId: data.buildingId,
            ...(data.documentId ? { documentId: data.documentId } : {}),
            ...(typeof data.pnu === "string" && data.pnu.trim() ? { pnu: data.pnu.trim() } : {}),
            ...(typeof data.lat === "number" && Number.isFinite(data.lat) ? { lat: data.lat } : {}),
            ...(typeof data.lng === "number" && Number.isFinite(data.lng) ? { lng: data.lng } : {}),
            ...(Array.isArray(data.parcels) && data.parcels.length > 0 ? { parcels: data.parcels } : {}),
            ...(syncedServerHighlights ? { axiosHighlights: syncedServerHighlights } : {}),
            isDirty: false,
          },
          targetId
        );
        if (selectedIdRef.current === targetId) {
          if (syncedServerHighlights) {
            setAxiosHighlights(syncedServerHighlights);
          }
          if (Array.isArray(data?.reserveHighlights) && data.reserveHighlights.length > 0) {
            setReserveHighlights(
              data.reserveHighlights
                .filter((p: any) => p && (String(p.title || "").trim() || String(p.body || "").trim()))
                .map((p: any) => ({
                  title: String(p.title || "").trim(),
                  body: String(p.body || "").trim(),
                }))
            );
          }
          setBottomSheetBuildingId(data.buildingId);
          setIsBottomSheetOpen(true);
        }
      } else if (selectedIdRef.current === targetId) {
        setActionAlert(
          res.status === 413
            ? "첨부 사진 용량이 전송 한도를 초과했습니다. 사진을 다시 선택하면 자동으로 압축·변환하여 업로드합니다."
            : data?.error || "상세 편집 창을 준비하지 못했어요. 잠시 후 다시 시도해 주세요."
        );
      }
    } catch {
      if (selectedIdRef.current === targetId) {
        setActionAlert("네트워크 연결을 확인한 뒤 다시 눌러 주세요.");
      }
    } finally {
      setIsProvisioningSheet(false);
    }
  };

  useEffect(() => {
    if (!actionAlert || alertScrollNonce === 0 || typeof window === "undefined") return;
    const scrollToAlertTop = () => {
      const scroller = editorScrollContainerRef.current;
      if (scroller) {
        if (typeof scroller.scrollTo === "function") {
          scroller.scrollTo({ top: 0, behavior: "auto" });
        }
        scroller.scrollTop = 0;
      }
      if (typeof window.scrollTo === "function") {
        window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
      }
      const banner = document.querySelector<HTMLElement>('[data-testid="im-action-alert-bar"]');
      if (banner) {
        if (typeof banner.scrollIntoView === "function") {
          banner.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        try {
          banner.focus({ preventScroll: true });
        } catch {
          // ignore focus errors in non-interactive environments
        }
      }
    };
    const rafId =
      typeof window.requestAnimationFrame === "function"
        ? window.requestAnimationFrame(scrollToAlertTop)
        : null;
    const timerId = window.setTimeout(scrollToAlertTop, 90);
    return () => {
      if (rafId !== null && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(rafId);
      }
      window.clearTimeout(timerId);
    };
  }, [actionAlert, actionAlertCode, alertScrollNonce, activeEditorTab]);

  const guardIncompleteRentRollForPublishOrExport = (actionLabel: string): boolean => {
    if (!shouldEnforceRentRollYieldCompleteness(investmentPosture)) {
      return true;
    }
    if (
      actualContractSummary.activeLeaseContractCount > 0 &&
      !actualContractSummary.isYieldComputable
    ) {
      const missingRowIdSet = new Set([
        ...actualContractSummary.missingDepositRowIds,
        ...actualContractSummary.missingRentRowIds,
      ]);
      const missingCount = missingRowIdSet.size || Math.max(
        actualContractSummary.missingRentContractCount,
        actualContractSummary.missingDepositContractCount,
      );
      const firstMissingId =
        actualContractSummary.firstUnenteredOccupiedRowId ??
        actualContractSummary.firstMissingFieldTarget?.rowId ??
        Array.from(missingRowIdSet)[0] ??
        null;
      const offendingRow = firstMissingId
        ? rentRoll.find((r) => String(r.id ?? "") === firstMissingId)
        : undefined;
      const offendingLabel = offendingRow
        ? `${offendingRow.floor || ""} ${offendingRow.unit || ""}`.trim()
        : "";
      // Do NOT auto-focus a specific rent-roll row here; MobileRentRollCards scrolls past the top alert.
      // Broker can jump straight to the first empty row via the [첫 빈칸 호실로 이동] CTA in the top alert.
      pendingErrorJumpRef.current = true;
      navigateToStep("rentroll", "error-jump");
      setActionAlertCode("IM_RENTROLL_AMOUNTS_INCOMPLETE");
      setActionAlert(
        `${offendingLabel ? `${offendingLabel} 등 ` : ""}임대료를 확인할 호실이 ${missingCount}개 남아 있어 확정 수익률이 포함된 ${actionLabel}을(를) 보류했어요. 통합계약(타 층에 금액 합산) 또는 미확인 전환으로 바로 발행할 수 있습니다.`
      );
      bumpAlertScrollNonce();
      showUndoToast({
        message: `${offendingLabel ? `${offendingLabel} 등 ` : ""}임대료 미입력 호실(${missingCount}개)을 확인해 주세요. 상단에서 원클릭으로 해결할 수 있어요.`,
        variant: "warning",
        durationMs: 5000,
      });
      return false;
    }
    if (
      actualContractSummary.activeLeaseContractCount > 0 &&
      askingPriceManwon > 0 &&
      askingPriceManwon <= totalDepositManwon
    ) {
      navigateToStep("rentroll", "error-jump");
      setActionAlertCode("IM_NET_INVESTMENT_INVALID");
      setActionAlert(
        `희망 매매가(${askingPriceManwon.toLocaleString()}만 원)가 보증금 합계(${totalDepositManwon.toLocaleString()}만 원) 이하여서 실투자금 분모를 계산할 수 없어요. 확인 후 ${actionLabel}을(를) 진행해 주세요.`
      );
      bumpAlertScrollNonce();
      return false;
    }
    return true;
  };

  const guardUnsavedPhotosForPublishOrExport = (actionLabel: string): boolean => {
    const entries =
      latestPhotoEntriesRef.current.length > 0 ? latestPhotoEntriesRef.current : photoEntries;
    const uploadingCount = entries.filter((p) => p.syncStatus === "uploading").length;
    if (uploadingCount > 0) {
      navigateToStep("media_publish", "error-jump");
      setActionAlertCode("IM_PHOTOS_UPLOADING");
      setActionAlert(
        `업로드 중인 사진이 ${uploadingCount}장 남아 있어 ${actionLabel}을(를) 잠시 보류했어요. 완료된 뒤 다시 눌러 주세요.`
      );
      bumpAlertScrollNonce();
      return false;
    }
    const payloadCheck = buildPhotosPayloadDetailed(entries);
    const failedCount = entries.filter(
      (p) => p.syncStatus === "failed_budget" || p.syncStatus === "failed_upload"
    ).length;
    const totalUnresolved = Math.max(failedCount, payloadCheck.dropped.length);
    if (totalUnresolved > 0) {
      navigateToStep("media_publish", "error-jump");
      setActionAlertCode("IM_PHOTOS_UNSAVED");
      setActionAlert(
        `미저장 사진이 ${totalUnresolved}장 있어 ${actionLabel}을(를) 보류했어요. 4단계에서 [재시도] 또는 [목록에서 제외] 후 진행해 주세요.`
      );
      bumpAlertScrollNonce();
      return false;
    }
    return true;
  };

  const guardStaleHighlightsForPublishOrExport = (actionLabel: string): boolean => {
    if (!guardUnsavedPhotosForPublishOrExport(actionLabel)) {
      return false;
    }
    if (!guardIncompleteRentRollForPublishOrExport(actionLabel)) {
      return false;
    }
    if (unresolvedStaleHighlights.length === 0) return true;
    const firstBad = unresolvedStaleHighlights[0];
    pendingErrorJumpRef.current = true;
    navigateToStep("axios_brief", "error-jump");
    setActionAlertCode("IM_STALE_HIGHLIGHT_NUMBERS");
    const displayActionLabel =
      actionLabel === "IM 발행" ? "제안서(IM) 완성·저장" : actionLabel;
    const lastCh = displayActionLabel.charCodeAt(displayActionLabel.length - 1);
    const hasBatchim = lastCh >= 0xac00 && lastCh <= 0xd7a3 && (lastCh - 0xac00) % 28 !== 0;
    const objParticle = hasBatchim ? "을" : "를";
    setActionAlert(
      `핵심 장점 카드 ${firstBad.idx + 1}번의 수치(${firstBad.res.staleTokens[0] || firstBad.res.items[0]?.targetLabel || "이전 기준"})가 최신 입력·임대현황과 다릅니다. 카드를 최신 수치로 반영하거나 '과거 기준으로 표시'로 기준을 밝힌 뒤 ${displayActionLabel}${objParticle} 진행해 주세요.`
    );
    bumpAlertScrollNonce();
    return false;
  };

  const ensureProvisionedImTarget = async (
    actionLabel: string,
    options?: { forceDraft?: boolean }
  ): Promise<{ buildingId: string; documentId?: string } | null> => {
    if (isTargetBlocked || !currentItem) {
      setActionAlert("제안서를 먼저 선택하거나 새로 만들어 주세요.");
      return null;
    }
    const targetId = currentItem?.id || selectedIdRef.current;
    const originItem = currentItem;
    await waitForPendingPhotoCompressions();
    const existingBid = originItem?.buildingId || "";
    const existingDocId = originItem?.documentId;
    const reqAddress = address.trim();
    const reqPrice = askingPriceManwon;

    if (!reqAddress || !reqPrice || reqPrice <= 0) {
      await autosave.flush();
      if (UUID_REGEX.test(existingBid)) {
        return { buildingId: existingBid, documentId: existingDocId };
      }
      navigateToStep("specs", "error-jump");
      setActionAlert(`${actionLabel} 기능을 쓰려면 주소와 희망 매매가를 먼저 입력해 주세요.`);
      return null;
    }

    // Cancel any debounced draft autosave before quick-generate persists the full authoritative state
    // so parallel upsert_im + quick-generate calls never collide and leave a red '저장 안 됨' badge (V3-05).
    (autosave as { cancelPending?: () => void }).cancelPending?.();

    const cleanProvisionTitle = imTitle.trim() === "새 IM" ? "" : imTitle.trim();
    const { buildingId: resolvedBid, legacyBuildingId: legacyBidForProvision } =
      resolveProvisionBuildingIds(originItem);
    const reqPayload = {
      buildingId: resolvedBid,
      ...(legacyBidForProvision ? { legacyBuildingId: legacyBidForProvision } : {}),
      ...buildCurrentRequestPayload(originItem, cleanProvisionTitle),
    };
    const parsedExtras = parseBrokerExtras(brokerExtrasFormToInput(brokerExtrasForm));
    const brokerExtrasPayload = parsedExtras.ok ? parsedExtras.value : brokerExtrasForm;
    const photosPayload = buildPhotosPayloadForRequest();
    const shouldPreservePublished = Boolean(
      originItem?.status === "published" &&
        (options?.forceDraft || originItem.isDirty || originItem.hasUnpublishedEdits)
    );

    setIsProvisioningSheet(true);
    setActionAlert(null);
    setActionAlertCode(null);
    try {
      const res = await fetch("/api/broker/im-lite/quick-generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...reqPayload,
          brokerExtras: brokerExtrasPayload,
          photos: photosPayload,
          publishStatus: shouldPreservePublished
            ? "draft"
            : originItem?.status === "published"
            ? "published"
            : "draft",
          ...(shouldPreservePublished ? { preservePublishedSnapshot: true } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.buildingId) {
        const targetBid: string = data.buildingId;
        const targetDocId: string | undefined =
          typeof data.documentId === "string" && data.documentId
            ? data.documentId
            : existingDocId;
        const persistedAsDraft = shouldPreservePublished || data?.publishStatus === "draft";
        const syncedServerHighlights: ImAxiosHighlight[] | null =
          Array.isArray(data?.axiosHighlights) && data.axiosHighlights.length > 0
            ? data.axiosHighlights.slice(0, 3).map((h: any, idx: number) => ({
                headline: String(h?.headline ?? "").trim(),
                brief: String(h?.brief ?? "").trim(),
                tone:
                  h?.tone === "sky" || h?.tone === "mint"
                    ? h.tone
                    : idx === 1
                      ? "sky"
                      : idx === 2
                        ? "mint"
                        : "amber",
              }))
            : null;
        const provisionPatch: Partial<ImListItem> = {
          buildingId: targetBid,
          ...(typeof data.pnu === "string" && data.pnu.trim() ? { pnu: data.pnu.trim() } : {}),
          ...(typeof data.lat === "number" && Number.isFinite(data.lat) ? { lat: data.lat } : {}),
          ...(typeof data.lng === "number" && Number.isFinite(data.lng) ? { lng: data.lng } : {}),
          ...(Array.isArray(data.parcels) && data.parcels.length > 0 ? { parcels: data.parcels } : {}),
          ...(syncedServerHighlights ? { axiosHighlights: syncedServerHighlights } : {}),
          ...(shouldPreservePublished
            ? {
                ...(targetDocId ? { draftDocumentId: targetDocId } : {}),
                hasUnpublishedEdits: true,
              }
            : {
                ...(targetDocId ? { documentId: targetDocId } : {}),
                ...(originItem?.status === "published" && !persistedAsDraft
                  ? { hasUnpublishedEdits: false }
                  : {}),
              }),
          isDirty: false,
        };
        const nextCleanItem: ImListItem | undefined = originItem
          ? {
              ...originItem,
              ...provisionPatch,
              ...(cleanProvisionTitle ? { title: cleanProvisionTitle } : {}),
            }
          : undefined;
        if (
          selectedIdRef.current === targetId &&
          originItem?.buildingId &&
          originItem.buildingId !== targetBid &&
          typeof window !== "undefined"
        ) {
          registerSelfUrlTransitionIds(inFlightSelfUrlIdsRef.current, [
            searchParams.get("buildingId"),
            searchParams.get("id"),
            originItem.buildingId,
            originItem.id,
            targetId,
            targetBid,
            targetDocId,
          ]);
          lastAppliedQueryIdRef.current = targetBid;
          pendingUrlBuildingIdRef.current = targetBid;
          setMissingTargetBuildingId((prev) => (prev === null ? prev : null));
          replaceBuildingQueryUrl(targetBid, true);
        }
        syncCurrentItemPatch(provisionPatch, targetId);
        if (selectedIdRef.current === targetId && syncedServerHighlights) {
          setAxiosHighlights(syncedServerHighlights);
        }
        lastPublishGraceUntilRef.current = Date.now() + 4000;
        autosave.markClean(stripVolatileAutosaveFields(nextCleanItem));
        return { buildingId: targetBid, documentId: targetDocId };
      }
      if (res.status === 422 && data?.code === "IM_STALE_HIGHLIGHT_NUMBERS") {
        if (selectedIdRef.current === targetId) {
          pendingErrorJumpRef.current = true;
          navigateToStep("axios_brief", "error-jump");
          setActionAlertCode("IM_STALE_HIGHLIGHT_NUMBERS");
          setActionAlert(
            data?.error ||
              "핵심 장점 카드에 최신 임대·매가와 다른 구버전 수치가 남아 있어 발행할 수 없습니다."
          );
          bumpAlertScrollNonce();
        }
        return null;
      }
      if (res.status === 422 && (data?.code === "STATUTORY_DISCLOSURE_INCOMPLETE" || data?.missingLabels)) {
        if (selectedIdRef.current === targetId) {
          const missingStr =
            Array.isArray(data?.missingLabels) && data.missingLabels.length > 0
              ? ` (누락: ${data.missingLabels.join(", ")})`
              : "";
          setActionAlertCode("STATUTORY_DISCLOSURE_INCOMPLETE");
          setStatutoryMissingLabels(
            Array.isArray(data?.missingLabels) ? (data.missingLabels as string[]) : []
          );
          setActionAlert(
            `${data?.error || "공인중개사법 표시·광고 법정 정보가 누락되어 발행할 수 없습니다."}${missingStr}`
          );
          bumpAlertScrollNonce();
        }
        return null;
      }
      if (
        res.status === 422 &&
        (data?.code === "AREA_BAND_MISMATCH" ||
          data?.code === "AREA_VERIFICATION_PENDING" ||
          data?.code === "IM_RENTROLL_AMOUNTS_INCOMPLETE")
      ) {
        if (selectedIdRef.current === targetId) {
          setActionAlertCode(data.code);
          setActionAlert(
            data?.error ||
              (data.code === "AREA_BAND_MISMATCH"
                ? "연결된 딜카드와 연면적 구간이 달라 최신 설정(블라인드 포함)이 저장되지 않았습니다. 딜카드 면적을 맞추거나 새 IM으로 작성한 뒤 다시 시도해 주세요."
                : `${actionLabel} 준비 중 입력값 확인이 필요합니다.`)
          );
          bumpAlertScrollNonce();
        }
        return null;
      }
      if (UUID_REGEX.test(existingBid)) {
        return { buildingId: existingBid, documentId: existingDocId };
      }
      if (selectedIdRef.current === targetId) {
        setActionAlertCode(null);
        setActionAlert(
          res.status === 413
            ? "첨부 사진 용량이 전송 한도를 초과했습니다. 사진을 다시 선택하면 자동으로 압축·변환하여 업로드합니다."
            : data?.error || `${actionLabel} 준비 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.`
        );
      }
      return null;
    } catch {
      if (UUID_REGEX.test(existingBid)) {
        return { buildingId: existingBid, documentId: existingDocId };
      }
      if (selectedIdRef.current === targetId) {
        setActionAlert("네트워크 연결을 확인한 뒤 다시 눌러 주세요.");
      }
      return null;
    } finally {
      setIsProvisioningSheet(false);
    }
  };

  const handleOpenStudio = async (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    if (isProvisioningSheet || isTargetBlocked || !currentItem) return;
    await waitForPendingPhotoCompressions();
    const existingBid = currentItem?.buildingId || "";
    const isPublishedDirty = Boolean(
      currentItem?.status === "published" &&
        (currentItem.isDirty || currentItem.hasUnpublishedEdits)
    );
    if (
      !(isPublishedDirty && exportEditionScope === "published") &&
      !guardUnsavedPhotosForPublishOrExport("슬라이드 편집")
    ) {
      return;
    }
    const canReuseCleanExistingTarget = Boolean(
      UUID_REGEX.test(existingBid) &&
        currentItem.documentId &&
        !currentItem.isDirty &&
        !currentItem.hasUnpublishedEdits
    );
    const target =
      canReuseCleanExistingTarget ||
      (isPublishedDirty && exportEditionScope === "published" && UUID_REGEX.test(existingBid))
        ? { buildingId: existingBid, documentId: currentItem.documentId }
        : await ensureProvisionedImTarget("슬라이드 편집", {
            forceDraft: isPublishedDirty,
          });
    if (target) {
      const studioParams = new URLSearchParams();
      if (selectedPptxEdition && selectedPptxEdition !== "institutional_standard") {
        studioParams.set("edition", selectedPptxEdition);
      }
      const lp = brokerExtrasForm.layoutProfile;
      if (lp === "v2.5" || lp === "v2.0") {
        studioParams.set("layoutProfile", lp);
      }
      const studioQs = studioParams.toString();
      router.push(
        "/broker/basic-im-studio/" + target.buildingId + (studioQs ? `?${studioQs}` : "")
      );
    }
  };

  const resolveExportTarget = async (actionLabel: string) => {
    const existingBid = currentItem?.buildingId || "";
    const isPublishedDirty = Boolean(
      currentItem?.status === "published" &&
        (currentItem.isDirty || currentItem.hasUnpublishedEdits)
    );
    if (isPublishedDirty && exportEditionScope === "published" && UUID_REGEX.test(existingBid)) {
      return { buildingId: existingBid, documentId: currentItem?.documentId };
    }
    if (
      !UUID_REGEX.test(existingBid) ||
      !currentItem?.documentId ||
      currentItem?.isDirty ||
      currentItem?.hasUnpublishedEdits
    ) {
      return ensureProvisionedImTarget(actionLabel, { forceDraft: isPublishedDirty });
    }
    return { buildingId: existingBid, documentId: currentItem?.documentId };
  };

  const resolveExportEditionStamp = () => {
    const isPublishedDirty = Boolean(
      currentItem?.status === "published" &&
        (currentItem.isDirty || currentItem.hasUnpublishedEdits)
    );
    const isLivePublished =
      currentItem?.status === "published" &&
      (!isPublishedDirty || exportEditionScope === "published");
    const isBlindExport = false;
    const scopeLabel = isPublishedDirty && exportEditionScope === "draft"
      ? `수정 초안 · ${isBlindExport ? "동까지만" : "상세"}`
      : isLivePublished
        ? isBlindExport
          ? "동까지만 · 비공개"
          : "상세 · 승인 고객용"
        : isBlindExport
          ? "수정 초안 · 동까지만"
          : "수정 초안 · 상세";
    const fileTierTag = isBlindExport ? "동까지만_비공개" : "상세_승인고객용";
    const fileTag = isLivePublished ? fileTierTag : `${fileTierTag}_초안`;
    const priceLabel =
      askingPriceManwon > 0
        ? formatKoreanCurrencyReadout(askingPriceManwon).replace(/^=\s*/, "").replace(/\s+/g, "")
        : "가격미입력";
    const kstNow = new Date(Date.now() + 9 * 3600 * 1000).toISOString();
    const stampDate = kstNow.slice(0, 10).replace(/-/g, "");
    const stampTime = kstNow.slice(11, 16).replace(":", "");
    return { scopeLabel, fileTag, priceLabel, stampDate, stampTime };
  };

  const handleDownloadPptx = async (e?: React.MouseEvent<HTMLElement>) => {
    e?.preventDefault();
    if (isProvisioningSheet || isDownloadingPptx || isTargetBlocked || !currentItem) return;
    await waitForPendingPhotoCompressions();
    const isPublishedDirty = Boolean(
      currentItem?.status === "published" &&
        (currentItem.isDirty || currentItem.hasUnpublishedEdits)
    );
    if (
      !(isPublishedDirty && exportEditionScope === "published") &&
      !guardStaleHighlightsForPublishOrExport("PPTX 내려받기")
    ) {
      return;
    }
    const target = await resolveExportTarget("PPTX 내려받기");
    if (!target?.buildingId) return;
    const stamp = resolveExportEditionStamp();

    const buildPptxUrl = (bId: string, docId?: string | null) => {
      const docQs = docId
        ? `&doc=${encodeURIComponent(docId)}&doc_id=${encodeURIComponent(docId)}`
        : "";
      const editionQs =
        (editionExplicitlyChosen ||
          (selectedPptxEdition && selectedPptxEdition !== "institutional_standard"))
          ? `&editorialEdition=${encodeURIComponent(selectedPptxEdition)}`
          : "";
      const lp = brokerExtrasForm.layoutProfile;
      const layoutQs = lp === "v2.5" || lp === "v2.0" ? `&layoutProfile=${lp}` : "";
      return `/api/public/im-lite/${encodeURIComponent(bId)}/pptx?direct=1${docQs}${editionQs}${layoutQs}`;
    };

    setIsDownloadingPptx(true);
    try {
      let res = await fetch(buildPptxUrl(target.buildingId, target.documentId), {
        cache: "no-store",
      });
      if (res.status === 404) {
        const reprovisioned = await ensureProvisionedImTarget("PPTX 내려받기", {
          forceDraft: currentItem?.status === "published",
        });
        if (reprovisioned?.buildingId) {
          res = await fetch(
            buildPptxUrl(reprovisioned.buildingId, reprovisioned.documentId),
            { cache: "no-store" }
          );
        }
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        if (
          res.status === 422 &&
          (errBody?.code === "STATUTORY_DISCLOSURE_INCOMPLETE" || errBody?.missingLabels)
        ) {
          setStatutoryModalOpen(true);
          setActionAlertCode("STATUTORY_DISCLOSURE_INCOMPLETE");
          setActionAlert(
            errBody?.error ||
              "공인중개사법 필수 표시사항을 먼저 확인해 주세요."
          );
          return;
        }
        const rawError = typeof errBody?.error === "string" ? errBody.error.trim() : "";
        const rawReason = typeof errBody?.reason === "string" ? errBody.reason.trim() : "";
        const suggestion =
          typeof errBody?.suggestion === "string" ? errBody.suggestion.trim() : "";
        const isRawCode = /^[A-Z0-9_]+$/.test(rawError);
        const friendlyMsg =
          (rawReason && suggestion ? `${rawReason} ${suggestion}` : rawReason) ||
          (rawError && !isRawCode ? rawError : "") ||
          (errBody?.code === "EXPORT_LEAK_DETECTED"
            ? "비공개 지번·상호 마스킹 확인이 필요해 발표자료(PPTX) 생성을 중단했어요. [① 기본정보]에서 주소 공개 범위를 확인한 뒤 다시 받아 주세요."
            : "PPTX 파일을 생성하지 못했습니다. 잠시 후 다시 시도해 주세요.");
        setActionAlertCode(errBody?.code || null);
        setActionAlert(friendlyMsg);
        return;
      }
      const blob = await res.blob();
      if (typeof document !== "undefined") {
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        const safeName = (imTitle || currentItem?.title || "투자설명서")
          .replace(/[\\/:*?"<>|]/g, "_")
          .trim();
        a.download = `${stamp.fileTag}_${safeName || "IM"}_${stamp.priceLabel}_${stamp.stampDate}_${stamp.stampTime}_투자설명서.pptx`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
      }
      showUndoToast({
        message: `📊 PPTX(${stamp.scopeLabel} · ${stamp.priceLabel} · ${stamp.stampDate}) 다운로드를 완료했습니다.`,
        variant: "success",
      });
    } catch {
      setActionAlert("네트워크 오류로 PPTX 다운로드에 실패했습니다.");
    } finally {
      setIsDownloadingPptx(false);
    }
  };

  const handleDownloadPdf = async (e?: React.MouseEvent<HTMLElement>) => {
    e?.preventDefault();
    if (
      isProvisioningSheet ||
      isDownloadingPdf ||
      isDownloadingPptx ||
      isTargetBlocked ||
      !currentItem
    ) {
      return;
    }
    await waitForPendingPhotoCompressions();
    const isPublishedDirty = Boolean(
      currentItem?.status === "published" &&
        (currentItem.isDirty || currentItem.hasUnpublishedEdits)
    );
    if (
      !(isPublishedDirty && exportEditionScope === "published") &&
      !guardStaleHighlightsForPublishOrExport("PDF 저장")
    ) {
      return;
    }
    const target = await resolveExportTarget("PDF 저장");
    if (!target?.buildingId) return;
    const { buildingId: targetBuildingId, documentId: targetDocId } = target;
    const stamp = resolveExportEditionStamp();

    setIsDownloadingPdf(true);
    try {
      const { exportSlidesToLandscapePdf } = await import(
        "@/lib/im-lite/slides-pdf-exporter"
      );
      const res = await exportSlidesToLandscapePdf({
        buildingId: targetBuildingId,
        docId: targetDocId,
        filename: `${stamp.fileTag}_${imTitle || currentItem?.title || "투자설명서"}_${stamp.priceLabel}_${stamp.stampDate}_${stamp.stampTime}`,
        editorialEdition:
          editionExplicitlyChosen || selectedPptxEdition !== "institutional_standard"
            ? selectedPptxEdition
            : undefined,
        layoutProfile: brokerExtrasForm.layoutProfile,
      });
      if (res.ok) {
        showUndoToast({
          message: `📄 16:9 가로형 PDF(${res.pageCount}면 · ${stamp.scopeLabel} · ${stamp.priceLabel}) 저장을 완료했습니다.`,
          variant: "success",
        });
      } else {
        showUndoToast({
          message: "PDF 내보내기에 실패했거나 팝업이 차단되었습니다.",
          variant: "destructive",
        });
      }
    } catch {
      setActionAlert("PDF 생성 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleCopyImShareLink = async () => {
    if (isProvisioningSheet || isGenerating || isTargetBlocked || !currentItem) return;
    const isAlreadyPublishedShare =
      currentItem?.status === "published" && UUID_REGEX.test(currentItem?.buildingId || "");
    if (!isAlreadyPublishedShare && !guardStaleHighlightsForPublishOrExport("IM 링크 복사")) {
      return;
    }
    setActionAlert(null);
    const result = await copyTextFromPromise(async () => {
      let targetBuildingId = currentItem?.buildingId || "";
      const isAlreadyPublishedUuid =
        currentItem?.status === "published" && UUID_REGEX.test(targetBuildingId);
      if (
        !isAlreadyPublishedUuid &&
        (!UUID_REGEX.test(targetBuildingId) ||
          currentItem?.isDirty ||
          currentItem?.hasUnpublishedEdits)
      ) {
        const target = await ensureProvisionedImTarget("IM 링크 복사");
        if (!target?.buildingId) return null;
        targetBuildingId = target.buildingId;
      }
      if (!targetBuildingId) {
        setActionAlert("공유할 매물을 찾지 못했어요. 먼저 매물 정보를 저장해 주세요.");
        return null;
      }
      const origin =
        typeof window !== "undefined" ? window.location.origin : "https://www.credeal.net";
      try {
        const res = await fetch("/api/broker/share-link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ buildingId: targetBuildingId, kind: "im" }),
        });
        const data = await res.json().catch(() => null);
        const token =
          (typeof data?.token === "string" && data.token.trim()) ||
          (typeof data?.shareToken === "string" && data.shareToken.trim()) ||
          (typeof data?.link?.token === "string" && data.link.token.trim()) ||
          "";
        const rawShortUrl =
          typeof data?.shortShareUrl === "string" ? data.shortShareUrl.trim() : "";
        const fullShortUrl = rawShortUrl
          ? /^https?:\/\//i.test(rawShortUrl)
            ? rawShortUrl
            : `${origin}${rawShortUrl.startsWith("/") ? "" : "/"}${rawShortUrl}`
          : "";
        const rawUrl = typeof data?.shareUrl === "string" ? data.shareUrl.trim() : "";
        const fullUrl = rawUrl
          ? /^https?:\/\//i.test(rawUrl)
            ? rawUrl
            : `${origin}${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`
          : "";
        const tokenizedUrl =
          fullShortUrl ||
          (fullUrl && /[?&]token=[^&#\s]+/i.test(fullUrl)
            ? fullUrl
            : token
            ? `${origin}/im-lite/${encodeURIComponent(targetBuildingId)}?token=${encodeURIComponent(token)}`
            : "");
        if (!res.ok || !tokenizedUrl) {
          setActionAlert(
            (typeof data?.error === "string" && data.error.trim()) ||
              "공유 링크를 발급하지 못했습니다. 잠시 후 다시 시도해 주세요."
          );
          return null;
        }
        return tokenizedUrl;
      } catch {
        setActionAlert(
          "네트워크 오류로 공유 링크를 발급하지 못했습니다. 잠시 후 다시 시도해 주세요."
        );
        return null;
      }
    });
    if (result.ok && result.text) {
      setIsShareLinkCopied(true);
      if (typeof window !== "undefined") {
        window.setTimeout(() => setIsShareLinkCopied(false), 2400);
      }
      const hasAllBlankHighlights = axiosHighlights.every(
        (h) => !(h.headline || "").trim() && !(h.brief || "").trim()
      );
      showUndoToast({
        message: hasAllBlankHighlights
          ? "🔗 모바일 IM 링크를 복사했어요 (핵심 장점이 비어 있어 고객 화면에서는 숨겨집니다 · 3단계에서 채울 수 있어요)"
          : "🔗 모바일 IM 링크를 복사했어요! 카톡이나 대화창에 바로 붙여넣으세요.",
        variant: hasAllBlankHighlights ? undefined : "success",
      });
    } else if (result.text && /[?&]token=[^&#\s]+/i.test(result.text)) {
      setActionAlert(`직접 복사해 주세요: ${result.text}`);
    }
  };

  const handleOpenFullscreen = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (isProvisioningSheet || isTargetBlocked || !currentItem) return;
    const existingBid = currentItem?.buildingId || "";
    const existingDocQs = currentItem?.documentId
      ? `?doc=${encodeURIComponent(currentItem.documentId)}`
      : "";
    const isPublishedDirty = Boolean(
      currentItem?.status === "published" &&
        (currentItem.isDirty || currentItem.hasUnpublishedEdits)
    );
    if (
      UUID_REGEX.test(existingBid) &&
      ((!currentItem?.isDirty && !currentItem?.hasUnpublishedEdits) ||
        (isPublishedDirty && exportEditionScope === "published"))
    ) {
      setFullscreenModalUrl(`/im-lite/${encodeURIComponent(existingBid)}${existingDocQs}`);
      return;
    }
    const target = await ensureProvisionedImTarget("전체화면 미리보기", {
      forceDraft: isPublishedDirty,
    });
    if (!target) {
      if (previewTab === "pptx") {
        setFullscreenModalUrl(
          `/im-lite/${encodeURIComponent(existingBid || "bld-01")}${existingDocQs}`
        );
      }
      return;
    }
    const docQs = target.documentId ? `?doc=${encodeURIComponent(target.documentId)}` : "";
    setFullscreenModalUrl(`/im-lite/${encodeURIComponent(target.buildingId)}${docQs}`);
  };

  const handleQuickGenerate = async () => {
    if (isTargetBlocked || !currentItem) {
      setActionAlert("제안서를 먼저 선택하거나 새로 만들어 주세요.");
      return;
    }
    const targetId = currentItem?.id || selectedIdRef.current;
    const originItem = currentItem;
    await waitForPendingPhotoCompressions();
    setActionAlert(null);
    setActionAlertCode(null);
    if (!address.trim()) {
      navigateToStep("specs", "error-jump");
      setActionAlert("건물 주소가 비어 있어요. 번지까지 입력한 뒤 다시 눌러 주세요.");
      if (typeof document !== "undefined") {
        setTimeout(() => {
          const el = document.querySelector<HTMLElement>(
            '[data-testid="im-address-input"], input[name="address"]'
          );
          el?.scrollIntoView({ behavior: "smooth", block: "center" });
          el?.focus();
        }, 120);
      }
      return;
    }
    if (!askingPriceManwon || askingPriceManwon <= 0) {
      navigateToStep("specs", "error-jump");
      setActionAlert("희망 매매가가 비어 있어요. 매매가를 입력한 뒤 다시 눌러 주세요.");
      if (typeof document !== "undefined") {
        setTimeout(() => {
          const el = document.querySelector<HTMLElement>(
            '[data-testid="im-asking-price-input"], [data-testid="im-price-eok-input"], input[aria-label*="매매가"]'
          );
          el?.scrollIntoView({ behavior: "smooth", block: "center" });
          el?.focus();
        }, 120);
      }
      return;
    }
    if (!guardStaleHighlightsForPublishOrExport("제안서(IM) 완성·저장")) {
      return;
    }

    const reqTitle = imTitle;
    const cleanReqTitle = reqTitle.trim() === "새 IM" ? "" : reqTitle.trim();
    const reqAddress = address.trim();
    const reqPrice = askingPriceManwon;
    const reqYield = Number(calculatedYield.toFixed(2));
    const reqRentRoll = [...rentRoll];
    const reqPosture = investmentPosture;
    const reqGfa = gfaSqm;
    const reqCompletion = completionDate;
    const reqLand = landAreaSqm;
    const reqZoning = zoning;
    const reqHandover = handoverNote;
    const reqBrokerName = brokerName;
    const reqBrokerageName = brokerageName;
    const reqBrokerPhone = brokerPhone;
    const reqExtrasForm = { ...brokerExtrasForm };
    const reqHighlights = axiosHighlights.map((h) => ({ ...h }));
    const latestPhotos =
      latestPhotoEntriesRef.current.length > 0
        ? [...latestPhotoEntriesRef.current]
        : [...photoEntries];

    setIsGenerating(true);
    try {
      const parsedExtras = parseBrokerExtras(brokerExtrasFormToInput(reqExtrasForm));
      const brokerExtrasPayload = parsedExtras.ok ? parsedExtras.value : reqExtrasForm;
      const photosPayload = buildPhotosPayloadForRequest();

      const { buildingId: resolvedBid, legacyBuildingId: legacyBidCandidate } =
        resolveProvisionBuildingIds(originItem);
      const res = await fetch("/api/broker/im-lite/quick-generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          buildingId: resolvedBid,
          ...(legacyBidCandidate ? { legacyBuildingId: legacyBidCandidate } : {}),
          ...buildCurrentRequestPayload(originItem, cleanReqTitle),
          brokerExtras: brokerExtrasPayload,
          photos: photosPayload,
          publishStatus: "published",
        }),
      });

      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        const resolvedTitle =
          cleanReqTitle ||
          (reqAddress.split(" ").slice(1, 3).join(" ") || "매물") + " 근생빌딩";
        const nextResolvedId =
          typeof data?.documentId === "string" && data.documentId
            ? data.documentId
            : targetId;
        const nextPublishStatus: "published" | "draft" =
          data?.publishStatus === "draft" ? "draft" : "published";
        const syncedPhotos = sanitizePhotosForSync(latestPhotos);
        const generatedAtIso = new Date().toISOString();
        const nextExpectedRentRoll = hasExistingRentRollData(expectedRentRoll)
          ? [...expectedRentRoll]
          : [];
        const nextBaseline: ImPublishedBaseline | undefined =
          nextPublishStatus === "published"
            ? {
                title: resolvedTitle,
                address: reqAddress,
                askingPriceManwon: reqPrice,
                grossYieldPct: reqYield || originItem?.grossYieldPct || 0,
                totalRentManwon,
                totalDepositManwon,
                rentRollCount: reqRentRoll.length,
                photoCount: syncedPhotos.length,
                disclosurePolicy: { ...disclosurePolicy },
                publishedAt: generatedAtIso,
              }
            : undefined;
        if (nextBaseline && (nextResolvedId || targetId)) {
          publishedBaselineByIdRef.current[nextResolvedId || targetId] = nextBaseline;
        }
        const isCurrentTarget = selectedIdRef.current === targetId;
        const nextUrlBldId =
          String(data?.buildingId || "").trim() || originItem?.buildingId;
        if (isCurrentTarget && typeof window !== "undefined" && nextUrlBldId) {
          registerSelfUrlTransitionIds(inFlightSelfUrlIdsRef.current, [
            searchParams.get("buildingId"),
            searchParams.get("id"),
            originItem?.buildingId,
            originItem?.id,
            targetId,
            nextResolvedId,
            nextUrlBldId,
          ]);
          lastAppliedQueryIdRef.current = nextUrlBldId;
          pendingUrlBuildingIdRef.current = nextUrlBldId;
          setMissingTargetBuildingId((prev) => (prev === null ? prev : null));
        }
        const syncedPublishHighlights: ImAxiosHighlight[] =
          Array.isArray(data?.axiosHighlights) && data.axiosHighlights.length > 0
            ? data.axiosHighlights.slice(0, 3).map((h: any, idx: number) => ({
                headline: String(h?.headline ?? "").trim(),
                brief: String(h?.brief ?? "").trim(),
                tone:
                  h?.tone === "sky" || h?.tone === "mint"
                    ? h.tone
                    : idx === 1
                      ? "sky"
                      : idx === 2
                        ? "mint"
                        : "amber",
              }))
            : reqHighlights;
        if (Array.isArray(data?.reserveHighlights) && data.reserveHighlights.length > 0) {
          setReserveHighlights(
            data.reserveHighlights
              .filter((p: any) => p && (String(p.title || "").trim() || String(p.body || "").trim()))
              .map((p: any) => ({
                title: String(p.title || "").trim(),
                body: String(p.body || "").trim(),
              }))
          );
        }
        setItems((prev) => {
          const nextItems = prev.map((it) =>
            it.id === targetId
              ? {
                  ...it,
                  id: nextResolvedId || it.id,
                  buildingId: data?.buildingId || it.buildingId,
                  ...(data?.documentId ? { documentId: data.documentId } : {}),
                  draftDocumentId: undefined,
                  title: resolvedTitle,
                  address: reqAddress,
                  askingPriceManwon: reqPrice,
                  grossYieldPct: reqYield || it.grossYieldPct,
                  status: nextPublishStatus,
                  versionLabel: nextPublishStatus === "published" ? "고객 공개 중" : "작성 중",
                  updatedAt: generatedAtIso,
                  updatedAtIso: generatedAtIso,
                  rentRoll: reqRentRoll,
                  expectedRentRoll: nextExpectedRentRoll,
                  ...(rentRollMeta ? { rentRollMeta } : {}),
                  ...(expectedRentRollMeta ? { expectedRentRollMeta } : {}),
                  investmentPosture: reqPosture,
                  gfaSqm: reqGfa,
                  completionDate: reqCompletion,
                  landAreaSqm: reqLand,
                  zoning: reqZoning,
                  handoverNote: reqHandover,
                  ...(typeof data?.pnu === "string" && data.pnu.trim()
                    ? { pnu: data.pnu.trim() }
                    : {}),
                  ...(typeof data?.lat === "number" && Number.isFinite(data.lat)
                    ? { lat: data.lat }
                    : {}),
                  ...(typeof data?.lng === "number" && Number.isFinite(data.lng)
                    ? { lng: data.lng }
                    : {}),
                  parcels:
                    Array.isArray(data?.parcels) && data.parcels.length > 0
                      ? data.parcels
                      : parcels ?? it.parcels,
                  photoNames: syncedPhotos.map((p) => p.name),
                  photos: syncedPhotos,
                  brokerName: reqBrokerName,
                  brokerageName: reqBrokerageName,
                  brokerPhone: reqBrokerPhone,
                  brokerExtrasForm: reqExtrasForm,
                  axiosHighlights: syncedPublishHighlights,
                  disclosurePolicy,
                  ...(nextBaseline ? { publishedBaseline: nextBaseline } : {}),
                  isDirty: false,
                  hasUnpublishedEdits: nextPublishStatus === "draft" && it.status === "published",
                  isSample: false,
                }
              : it
          );
          itemsRef.current = nextItems;
          persistImItems(nextItems);
          return nextItems;
        });
        if (
          originItem?.id &&
          originItem.buildingId &&
          !UUID_REGEX.test(originItem.buildingId) &&
          data?.buildingId &&
          originItem.buildingId !== data.buildingId
        ) {
          void fetch("/api/broker/workspace/summary", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "delete_im",
              buildingId: originItem.buildingId,
              imId: originItem.id,
            }),
          }).catch((err) => {
            console.warn("[im] 이전 임시 제안서 정리 실패:", err);
          });
        }
        if (isCurrentTarget) {
          if (Array.isArray(data?.axiosHighlights) && data.axiosHighlights.length > 0) {
            setAxiosHighlights(syncedPublishHighlights);
          }
          if (!cleanReqTitle) {
            setImTitle(resolvedTitle);
          }
          if (nextResolvedId && nextResolvedId !== targetId) {
            selectedIdRef.current = nextResolvedId;
            setSelectedId(nextResolvedId);
          }
          if (data?.buildingId) {
            setBottomSheetBuildingId(data.buildingId);
          }
          if (typeof window !== "undefined" && nextUrlBldId) {
            replaceBuildingQueryUrl(nextUrlBldId, true);
          }
          lastPublishGraceUntilRef.current = Date.now() + 4000;
          autosave.markClean();
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("workspace:open-preview"));
          }
        }
        showUndoToast({
          message: "IM과 딜카드를 만들었어요! 미리보기 화면에서 확인하거나 바로 내려받을 수 있습니다.",
          variant: "success",
        });
      } else if (selectedIdRef.current === targetId) {
        const preserveHint =
          originItem?.status === "published"
            ? " (기존 고객 공개본과 현재 작업 초안은 안전하게 보존되었습니다.)"
            : "";
        if (res.status === 422 && data?.code === "IM_STALE_HIGHLIGHT_NUMBERS") {
          pendingErrorJumpRef.current = true;
          navigateToStep("axios_brief", "error-jump");
          setActionAlertCode("IM_STALE_HIGHLIGHT_NUMBERS");
          setActionAlert(
            `${data?.error || "핵심 장점 카드에 최신 임대·매가와 다른 구버전 수치가 남아 있어 발행할 수 없습니다."}${preserveHint}`
          );
          bumpAlertScrollNonce();
        } else if (
          res.status === 422 &&
          (data?.code === "STATUTORY_DISCLOSURE_INCOMPLETE" || data?.missingLabels)
        ) {
          const missingStr =
            Array.isArray(data?.missingLabels) && data.missingLabels.length > 0
              ? ` (누락: ${data.missingLabels.join(", ")})`
              : "";
          setActionAlertCode("STATUTORY_DISCLOSURE_INCOMPLETE");
          setStatutoryMissingLabels(
            Array.isArray(data?.missingLabels) ? (data.missingLabels as string[]) : []
          );
          setActionAlert(
            `${data?.error || "공인중개사법 표시·광고 법정 정보가 누락되어 발행할 수 없습니다."}${missingStr}${preserveHint}`
          );
          bumpAlertScrollNonce();
        } else if (
          res.status === 422 &&
          (data?.code === "AREA_BAND_MISMATCH" ||
            data?.code === "AREA_VERIFICATION_PENDING" ||
            data?.code === "IM_RENTROLL_AMOUNTS_INCOMPLETE")
        ) {
          setActionAlertCode(data.code);
          setActionAlert(
            `${
              data?.error ||
              (data.code === "AREA_BAND_MISMATCH"
                ? "연결된 딜카드와 연면적 구간이 달라 발행할 수 없습니다. 딜카드 면적을 맞추거나 새 IM으로 작성해 주세요."
                : "입력 내용을 확인한 뒤 다시 발행해 주세요.")
            }${preserveHint}`
          );
          bumpAlertScrollNonce();
        } else {
          setActionAlertCode(null);
          setActionAlert(
            (res.status === 413
              ? "첨부 사진 용량이 전송 한도를 초과했습니다. 사진을 다시 선택하면 자동으로 압축·변환하여 업로드합니다."
              : data?.error ||
                "IM을 만드는 중 문제가 생겼어요. 입력 내용을 확인하고 다시 눌러 주세요.") +
              preserveHint
          );
        }
      }
    } catch {
      if (selectedIdRef.current === targetId) {
        const preserveHint =
          originItem?.status === "published"
            ? " 기존 고객 공개본과 현재 작업 초안은 그대로 보존되었습니다."
            : "";
        setActionAlert(`네트워크 연결을 확인한 뒤 다시 눌러 주세요.${preserveHint}`);
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDuplicateIm = (source: ImListItem, e: React.MouseEvent) => {
    e.stopPropagation();
    const dupIds = mintDuplicateImIds(source.buildingId);
    const sourceLabel = source.title?.trim() || "새 IM";
    const rawCloned = buildDuplicatedImItem(source, dupIds, currentUserIdRef.current);
    const cloned = { ...rawCloned, updatedAtIso: rawCloned.updatedAt };
    const next = [cloned, ...items];
    itemsRef.current = next;
    setItems(next);
    persistImItems(next);
    selectImItem(dupIds.id, { listSnapshot: next });
    applyItemToFormState(cloned);
    showUndoToast({
      message: `'${sourceLabel}' IM을 복제했어요`,
      variant: "success",
    });
  };

  const executeDeleteIm = (target: ImListItem) => {
    const targetImAliases = [target.id, target.buildingId].filter(
      (v): v is string => Boolean(v && v.trim())
    );
    for (const aid of targetImAliases) {
      inFlightDeletedImIdsRef.current.add(aid);
    }
    const prevItems = [...items];
    const prevSelectedId = selectedId;
    const remaining = sortImWorkspaceItems(items.filter((it) => it.id !== target.id));
    const fallbackFreshIds = remaining.length === 0 ? mintUniqueFreshImIds() : null;
    if (fallbackFreshIds) {
      freshNewIdsRef.current.add(fallbackFreshIds.id);
      layoutProfileTouchedRef.current = false;
    }
    const next =
      remaining.length > 0
        ? remaining
        : [
            createBlankImItem({
              id: fallbackFreshIds?.id,
              buildingId: fallbackFreshIds?.buildingId,
              ownerUserId: currentUserIdRef.current,
              brokerName: profileDefaultsRef.current.brokerName,
              brokerageName: profileDefaultsRef.current.brokerageName,
              brokerPhone: profileDefaultsRef.current.brokerPhone,
            }),
          ];
    itemsRef.current = next;
    setItems(next);
    persistImItems(next);
    if ((selectedId === target.id || remaining.length === 0) && next[0]) {
      selectImItem(next[0].id, { listSnapshot: next });
      applyItemToFormState(next[0]);
    }
    const rollbackDeleteIm = () => {
      for (const aid of targetImAliases) {
        inFlightDeletedImIdsRef.current.delete(aid);
      }
      itemsRef.current = prevItems;
      setItems(prevItems);
      persistImItems(prevItems);
      selectImItem(prevSelectedId, { listSnapshot: prevItems });
      const restored = prevItems.find((i) => i.id === prevSelectedId);
      if (restored) applyItemToFormState(restored);
    };

    void fetch("/api/broker/workspace/summary", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "delete_im",
        buildingId: target.buildingId || target.id,
        imId: target.id,
      }),
    })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Delete IM failed (${res.status})`);
        }
        showUndoToast({
          message: `'${target.title || "새 IM"}' IM을 삭제했습니다`,
          undoAction: () => {
            rollbackDeleteIm();
            void fetch("/api/broker/workspace/summary", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "restore_im",
                buildingId: target.buildingId || target.id,
                imId: target.id,
                imItem: target,
              }),
            })
              .then((restoreRes) => {
                if (!restoreRes.ok) {
                  throw new Error(`Restore IM failed (${restoreRes.status})`);
                }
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
        rollbackDeleteIm();
        showUndoToast({
          message: "서버 반영에 실패했습니다. 삭제를 취소하고 이전 IM을 복구했어요.",
          variant: "destructive",
        });
      });
  };

  const handleDeleteIm = (target: ImListItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setPendingDeleteIm(target);
  };

  const handleReclusterImAxios = async () => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const prevHighlights = axiosHighlights.map((h) => ({
      ...h,
      ...(h.bullets ? { bullets: [...h.bullets] } : {}),
    }));
    const reqAddress = address;
    const reqTitle = imTitle;
    const reqPosture = investmentPosture;
    const reqPrice = askingPriceManwon;
    const reqGfa = gfaSqm;
    const reqLand = landAreaSqm;
    const reqZoning = zoning;
    const reqCompletion = completionDate;
    const reqHandover = handoverNote;
    const reqRentRoll = [...rentRoll];
    const reqTotalRent = totalRentManwon;
    const reqTotalDep = totalDepositManwon;
    const reqYield = calculatedYield;

    const commitGeneratedHighlights = (
      nextHighlights: ImAxiosHighlight[],
      message: string
    ) => {
      if (selectedIdRef.current === targetId) {
        setAxiosHighlights(nextHighlights);
      }
      syncCurrentItemPatch({ axiosHighlights: nextHighlights }, targetId);
      showUndoToast({
        message,
        variant: "success",
        undoAction: () => {
          if (selectedIdRef.current === targetId) {
            setAxiosHighlights(prevHighlights);
          }
          syncCurrentItemPatch({ axiosHighlights: prevHighlights }, targetId);
        },
      });
    };

    setIsAiPointsBusy(true);
    setActionAlert(null);

    try {
      const res = await fetch("/api/broker/im/ai-points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          buildImAiPointsRequestBody({
            address: reqAddress,
            title: reqTitle,
            posture: reqPosture,
            askingPriceManwon: reqPrice,
            gfaSqm: reqGfa,
            landAreaSqm: reqLand,
            zoning: reqZoning,
            completionDate: reqCompletion,
            handoverNote: reqHandover,
            rentRoll: reqRentRoll,
            totalDepositManwon: reqTotalDep,
            totalRentManwon: reqTotalRent,
            calculatedYield: reqYield,
            bcrPct,
            farPct,
            parkingTotal,
            elevatorCount,
            officialLandPricePerSqm,
            parcels,
          })
        ),
      });
      const data = await res.json().catch(() => null);
      if (
        res.ok &&
        data?.ok &&
        Array.isArray(data.result?.points) &&
        data.result.points.length === 3
      ) {
        const tones: Array<"amber" | "sky" | "mint"> = ["amber", "sky", "mint"];
        const nextHighlights: ImAxiosHighlight[] = data.result.points
          .slice(0, 3)
          .map((p: { title: string; body: string }, idx: number) => ({
            headline: p.title,
            brief: p.body,
            tone: tones[idx] || "amber",
          }));
        if (Array.isArray(data.result.reservePoints) && data.result.reservePoints.length > 0) {
          setReserveHighlights(
            data.result.reservePoints
              .filter((p: any) => p && (String(p.title || "").trim() || String(p.body || "").trim()))
              .map((p: any) => ({
                title: String(p.title || "").trim(),
                body: String(p.body || "").trim(),
              }))
          );
        } else {
          setReserveHighlights([]);
        }
        commitGeneratedHighlights(nextHighlights, "AI가 장점 3가지를 작성했어요");
        return;
      }
    } catch {
      // Fallback below
    } finally {
      setIsAiPointsBusy(false);
    }

    const fallbackHighlights = buildFallbackImHighlights({
      address: reqAddress,
      askingPriceManwon: reqPrice,
      calculatedYield: reqYield,
      investmentPosture: reqPosture,
      gfaSqm: reqGfa,
      handoverNote: reqHandover,
      zoning: reqZoning,
      rentRollLength: reqRentRoll.length,
      totalRentManwon: reqTotalRent,
      totalDepositManwon: reqTotalDep,
      confirmedUnitCount: actualContractSummary.confirmedUnitCount,
      unconfirmedUnitCount: actualContractSummary.unconfirmedUnitCount,
    });
    commitGeneratedHighlights(
      fallbackHighlights,
      "매물 정보에 맞춰 장점 3가지를 채웠어요"
    );
  };

  const handleRegenerateSingleHighlight = (cardIdx: number) => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const prevCard = axiosHighlights[cardIdx];
    const generated = buildFallbackImHighlights({
      address,
      askingPriceManwon,
      calculatedYield,
      investmentPosture,
      gfaSqm,
      handoverNote,
      zoning,
      rentRollLength: rentRoll.length,
      totalRentManwon,
      totalDepositManwon,
      confirmedUnitCount: actualContractSummary.confirmedUnitCount,
      unconfirmedUnitCount: actualContractSummary.unconfirmedUnitCount,
    });
    const nextCard = generated[cardIdx];
    if (!nextCard) return;
    const nextHighlights = axiosHighlights.map((h, i) => (i === cardIdx ? nextCard : h));
    if (prevCard) {
      setHighlightRevertMap((prev) => ({
        ...prev,
        [cardIdx]: [...(prev[cardIdx] || []), { ...prevCard }],
      }));
    }
    setAxiosHighlights(nextHighlights);
    syncCurrentItemPatch({ axiosHighlights: nextHighlights }, targetId);
    showUndoToast({
      message: `핵심 장점 ${cardIdx + 1}번 카드만 매물 정보에 맞춰 다시 작성했어요`,
      variant: "success",
      undoAction: () => {
        if (!prevCard) return;
        const restored = nextHighlights.map((h, i) => (i === cardIdx ? prevCard : h));
        setAxiosHighlights(restored);
        syncCurrentItemPatch({ axiosHighlights: restored }, targetId);
      },
    });
  };

  const handleRevertSingleHighlight = (cardIdx: number) => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const stack = highlightRevertMap[cardIdx] || [];
    if (stack.length === 0) return;
    const prevCard = stack[stack.length - 1];
    const nextHighlights = axiosHighlights.map((h, i) => (i === cardIdx ? prevCard : h));
    setHighlightRevertMap((prev) => ({
      ...prev,
      [cardIdx]: stack.slice(0, -1),
    }));
    setAxiosHighlights(nextHighlights);
    syncCurrentItemPatch({ axiosHighlights: nextHighlights }, targetId);
  };

  const handleApplyHighlightFix = (cardIdx: number, nextCard: ImAxiosHighlight) => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const prevCard = axiosHighlights[cardIdx];
    const nextHighlights = axiosHighlights.map((h, i) => (i === cardIdx ? nextCard : h));
    if (prevCard) {
      setHighlightRevertMap((prev) => ({
        ...prev,
        [cardIdx]: [...(prev[cardIdx] || []), { ...prevCard }],
      }));
    }
    setAxiosHighlights(nextHighlights);
    syncCurrentItemPatch({ axiosHighlights: nextHighlights }, targetId);
    setActionAlert(null);
    setActionAlertCode(null);
    showUndoToast({
      message: nextCard.staleAcknowledgement
        ? `핵심 장점 ${cardIdx + 1}번 카드를 과거 기준(${nextCard.staleAcknowledgement.basisLabel})으로 표시했어요`
        : `핵심 장점 ${cardIdx + 1}번 카드 수치를 최신 입력에 맞춰 반영했어요`,
      variant: "success",
      undoAction: () => {
        if (!prevCard) return;
        const restored = nextHighlights.map((h, i) => (i === cardIdx ? prevCard : h));
        setAxiosHighlights(restored);
        syncCurrentItemPatch({ axiosHighlights: restored }, targetId);
      },
    });
  };

  const normalizedPosture = normalizePostureForSelector(investmentPosture);
  const postureKoreanLabel =
    IM_POSTURE_LABELS[normalizedPosture] ||
    IM_POSTURE_LABELS[investmentPosture] ||
    "임대수익용";

  const hasMeaningfulImInput = Boolean(
    address.trim() ||
      (askingPriceManwon ?? 0) > 0 ||
      (imTitle.trim() && imTitle.trim() !== "새 IM") ||
      gfaSqm.trim() ||
      landAreaSqm.trim() ||
      zoning.trim() ||
      completionDate.trim() ||
      handoverNote.trim() ||
      axiosHighlights.some((h) => h.headline.trim() || h.brief.trim()) ||
      photoEntries.length > 0 ||
      photoNames.length > 0 ||
      rentRoll.some(
        (r) =>
          (r.depositManwon || 0) > 0 ||
          (r.monthlyRentManwon || 0) > 0 ||
          (r.maintenanceManwon || 0) > 0 ||
          Boolean(r.tenantName?.trim()) ||
          (Boolean(r.leaseExpiry?.trim()) && r.leaseExpiry !== "-")
      )
  );

  const previewLifecycle: PreviewLifecycleState =
    currentItem?.status === "published"
      ? currentItem.hasUnpublishedEdits || currentItem.isDirty
        ? "published_dirty"
        : "published_clean"
      : hasMeaningfulImInput
      ? "live_draft"
      : "pre_generation";

  const isCurrentSampleIm = Boolean(currentItem && isSampleSeedImItem(currentItem));
  const generateButtonLabel = isGenerating
    ? "제안서(IM) 만드는 중…"
    : previewLifecycle === "published_dirty"
    ? "다시 올리기"
    : previewLifecycle === "published_clean"
    ? "다시 올리기"
    : isCurrentSampleIm
    ? "서교동 체험 제안서 만들어 보기"
    : "제안서(IM) 완성 · 저장";

  const imSyncUnits = buildImSyncUnits({
    askingPriceManwon,
    onOpenBrokerSection: () => {
      brokerSectionTouchedRef.current = true;
      setIsBrokerSectionOpen(true);
    },
  });

  const sync = useEditorPreviewSync({
    units: imSyncUnits,
    onSelectTab: (tab) => {
      const reason = pendingErrorJumpRef.current ? "error-jump" : "review-return";
      pendingErrorJumpRef.current = false;
      setActionAlert(null);
      navigateToStep(tab, reason);
    },
  });

  const postitStyles = buildImPostitStyles(normalizedPosture);

  const rawCoverTitle =
    (imTitle.trim() && imTitle.trim() !== "새 IM" ? imTitle.trim() : "") ||
    (currentItem?.title && currentItem.title !== "새 IM"
      ? currentItem.title.trim()
      : "");
  const cleanCoverTitle = stripInternalTestPrefix(rawCoverTitle) || rawCoverTitle;

  const basicImSlides = buildBasicImSlides({
    cleanCoverTitle,
    address,
    askingPriceManwon,
    postureKoreanLabel,
    axiosHighlights,
    calculatedYield,
    expectedYieldPct,
    expectedRentRollLength: hasExistingRentRollData(expectedRentRoll)
      ? expectedRentRoll.length
      : 0,
    compCount: (brokerExtrasForm.compRows || []).length,
    compLocations: (brokerExtrasForm.compRows || []).map((c) => String(c.location || "")),
    gfaSqm,
    completionDate,
    rentRollLength: rentRoll.length,
    landAreaSqm,
    zoning,
    totalDepositManwon,
    totalRentManwon,
    photoEntries,
    closingLine: brokerExtrasForm.closingLine,
    handoverNote,
    brokerageName,
    brokerName,
    brokerPhone,
    disclosurePolicy,
    rentRoll,
    isYieldComputable: isActualYieldComputable,
    yieldBlockReason: actualYieldPendingReason,
  });

  const activeBaseline: ImPublishedBaseline | undefined =
    currentItem?.publishedBaseline ||
    (currentItem?.id ? publishedBaselineByIdRef.current[currentItem.id] : undefined);

  const publishedFieldDiffs = useMemo(() => {
    if (
      !currentItem ||
      currentItem.status !== "published" ||
      !(currentItem.hasUnpublishedEdits || currentItem.isDirty)
    ) {
      return [];
    }
    const base = activeBaseline;
    if (!base) {
      return [
        {
          label: "편집 상태",
          liveValue: "기존 고객 공개본",
          draftValue: "수정 중인 초안 (아직 미반영)",
        },
      ];
    }
    const diffs: Array<{ label: string; liveValue: string; draftValue: string }> = [];
    const liveTitle = (base.title || "").trim();
    const draftTitleClean = (cleanCoverTitle || imTitle || "").trim();
    if (liveTitle && draftTitleClean && liveTitle !== draftTitleClean) {
      diffs.push({ label: "표지 제목", liveValue: liveTitle, draftValue: draftTitleClean });
    }
    const livePrice = base.askingPriceManwon ?? 0;
    if (livePrice !== askingPriceManwon) {
      const fmtP = (p: number) =>
        p > 0 ? formatManwonKoConstitution(p) : "미입력";
      diffs.push({
        label: "희망 매매가",
        liveValue: fmtP(livePrice),
        draftValue: fmtP(askingPriceManwon),
      });
    }
    if (typeof base.totalRentManwon === "number" && Math.abs(base.totalRentManwon - totalRentManwon) >= 1) {
      diffs.push({
        label: "월세 합계",
        liveValue: `${base.totalRentManwon.toLocaleString()}만`,
        draftValue: `${totalRentManwon.toLocaleString()}만`,
      });
    }
    if (typeof base.grossYieldPct === "number" && Math.abs(base.grossYieldPct - calculatedYield) >= 0.02) {
      diffs.push({
        label: "현행 수익률",
        liveValue: `${base.grossYieldPct.toFixed(2)}%`,
        draftValue: `${calculatedYield.toFixed(2)}%`,
      });
    }
    if (typeof base.rentRollCount === "number" && base.rentRollCount !== rentRoll.length) {
      diffs.push({
        label: "임대현황 호실",
        liveValue: `${base.rentRollCount}건`,
        draftValue: `${rentRoll.length}건`,
      });
    }
    if (typeof base.photoCount === "number" && base.photoCount !== photoEntries.length) {
      diffs.push({
        label: "첨부 사진",
        liveValue: `${base.photoCount}장`,
        draftValue: `${photoEntries.length}장`,
      });
    }
    return diffs;
  }, [
    currentItem,
    activeBaseline,
    cleanCoverTitle,
    imTitle,
    askingPriceManwon,
    totalRentManwon,
    calculatedYield,
    rentRoll.length,
    photoEntries.length,
    disclosurePolicy,
  ]);

  const rentRollSlideNo = useMemo(
    () => basicImSlides.find((s) => s.unitId === "im-unit-rentroll")?.no || "all",
    [basicImSlides],
  );
  const autoSlideContextRef = useRef<string>("");
  useEffect(() => {
    const isRentRollPptx =
      tabParam === "rentroll-deck" ||
      (activeEditorTab === "rentroll" && previewTab === "pptx");
    const ctxKey = isRentRollPptx ? `rentroll:${rentRollSlideNo}` : "other";
    if (isRentRollPptx && autoSlideContextRef.current !== ctxKey) {
      autoSlideContextRef.current = ctxKey;
      setActiveSlideFilter(rentRollSlideNo);
    } else if (!isRentRollPptx && autoSlideContextRef.current.startsWith("rentroll:")) {
      autoSlideContextRef.current = "other";
      setActiveSlideFilter("all");
    }
  }, [tabParam, activeEditorTab, previewTab, rentRollSlideNo]);

  const renderSlideVisualCard = (slide: (typeof basicImSlides)[number]) => (
    <ImSlideVisualCard
      slide={slide}
      totalSlides={basicImSlides.length}
      activeUnitId={sync.activeUnitId}
      onFocusUnit={sync.focusEditorUnit}
      onCloseFullscreenIfOpen={
        fullscreenModalUrl ? () => setFullscreenModalUrl(null) : undefined
      }
      postureKoreanLabel={postureKoreanLabel}
      axiosHighlights={axiosHighlights}
      rentRoll={rentRoll}
      photoEntries={photoEntries}
      zoning={zoning}
      gfaSqm={gfaSqm}
      landAreaSqm={landAreaSqm}
      askingPriceManwon={askingPriceManwon}
      totalDepositManwon={totalDepositManwon}
      calculatedYield={calculatedYield}
      parcels={parcels}
      totalRentManwon={totalRentManwon}
      brokerageName={brokerageName}
      address={address}
      lat={currentItem?.lat}
      lng={currentItem?.lng}
      cadastralImageUrl={resolveImCadastralImageUrl(currentItem, parcels)}
      locationGrades={brokerExtrasForm.locationGrades}
      disclosurePolicy={disclosurePolicy}
      publishedRentManwon={activeBaseline?.totalRentManwon ?? null}
      isPublishedDirty={previewLifecycle === "published_dirty"}
    />
  );

  const activeImSavedTimestampRaw =
    currentItem?.updatedAtIso || currentItem?.updatedAt || null;
  const activeImSavedTimestamp =
    activeImSavedTimestampRaw &&
    Number.isFinite(new Date(activeImSavedTimestampRaw).getTime())
      ? activeImSavedTimestampRaw
      : null;

  const parsedImGfaSqm = Number(String(gfaSqm || "").replace(/,/g, "").trim());
  const imGfaPyungForRecovery =
    Number.isFinite(parsedImGfaSqm) && parsedImGfaSqm > 0
      ? Number((parsedImGfaSqm / 3.305785).toFixed(1))
      : null;
  const parsedImLandSqm = Number(String(landAreaSqm || "").replace(/,/g, "").trim());
  const imLandPyungForRecovery =
    Number.isFinite(parsedImLandSqm) && parsedImLandSqm > 0
      ? Number((parsedImLandSqm / 3.305785).toFixed(1))
      : null;
  const targetAreaBandForRecovery =
    imGfaPyungForRecovery === null
      ? null
      : imGfaPyungForRecovery < 50
        ? "50평 미만"
        : imGfaPyungForRecovery < 100
          ? "50~100평"
          : `${Math.floor(imGfaPyungForRecovery / 100) * 100}~${
              Math.floor(imGfaPyungForRecovery / 100) * 100 + 100
            }평`;
  const missingRentRollCountForRecovery = new Set([
    ...actualContractSummary.missingDepositRowIds,
    ...actualContractSummary.missingRentRowIds,
  ]).size;
  const likelyIntegratedCountForRecovery = detectLikelyIntegratedSiblingMap(
    rentRoll,
    actualContractSummary
  ).size;
  const likelyJeonseCountForRecovery = detectLikelyJeonseRowIds(
    rentRoll,
    actualContractSummary
  ).length;

  const handleConvertDepositOnlyToJeonseAndRetry = () => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const prevRows = rentRoll.map((r) => ({ ...r }));
    const { nextRows, convertedCount } = convertDepositOnlyRowsToJeonse(
      rentRoll,
      actualContractSummary
    );
    if (convertedCount === 0) {
      navigateToStep("rentroll", "error-jump");
      return;
    }
    setRentRoll(nextRows);
    syncCurrentItemPatch({ rentRoll: nextRows }, targetId);
    setActionAlert(null);
    setActionAlertCode(null);
    pendingRetryGenerateRef.current = true;
    showUndoToast({
      message: `보증금만 입력된 ${convertedCount}개 호실을 '전세(월세 0원)'로 전환했습니다. 다시 발행을 진행합니다.`,
      variant: "success",
      durationMs: 5000,
      undoAction: () => {
        pendingRetryGenerateRef.current = false;
        if (selectedIdRef.current === targetId) {
          setRentRoll(prevRows);
        }
        syncCurrentItemPatch({ rentRoll: prevRows }, targetId);
      },
    });
  };

  const handleConvertIncompleteRentRollToMergedAndRetry = () => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const prevRows = rentRoll.map((r) => ({ ...r }));
    const { nextRows, convertedCount } = convertIncompleteRowsToMergedContract(
      rentRoll,
      actualContractSummary
    );
    if (convertedCount === 0) {
      navigateToStep("rentroll", "error-jump");
      return;
    }
    setRentRoll(nextRows);
    syncCurrentItemPatch({ rentRoll: nextRows }, targetId);
    setActionAlert(null);
    setActionAlertCode(null);
    pendingRetryGenerateRef.current = true;
    showUndoToast({
      message: `${convertedCount}개 호실을 '다른 호실 통합계약(금액 합산)'으로 연결했습니다. 다시 발행을 진행합니다.`,
      variant: "success",
      durationMs: 5000,
      undoAction: () => {
        pendingRetryGenerateRef.current = false;
        if (selectedIdRef.current === targetId) {
          setRentRoll(prevRows);
        }
        syncCurrentItemPatch({ rentRoll: prevRows }, targetId);
      },
    });
  };

  useEffect(() => {
    if (shownDealCardHandoffToastRef.current) return;
    if (searchParams.get("from") === "dealcard" && currentItem) {
      shownDealCardHandoffToastRef.current = true;
      showUndoToast({
        message: "딜카드에서 작성한 내용을 기준으로 제안서(IM) 작성을 시작합니다.",
        variant: "info",
        durationMs: 3000,
      });
    }
  }, [searchParams, currentItem]);

  const handleConvertIncompleteRentRollAndRetry = () => {
    const targetId = currentItem?.id || selectedIdRef.current;
    const prevRows = rentRoll.map((r) => ({ ...r }));
    const { nextRows, convertedCount } = convertIncompleteRowsToUnconfirmed(
      rentRoll,
      actualContractSummary
    );
    if (convertedCount === 0) {
      navigateToStep("rentroll", "error-jump");
      return;
    }
    setRentRoll(nextRows);
    syncCurrentItemPatch({ rentRoll: nextRows }, targetId);
    setActionAlert(null);
    setActionAlertCode(null);
    pendingRetryGenerateRef.current = true;
    showUndoToast({
      message: `금액이 비어 있던 ${convertedCount}개 호실을 '미확인'으로 전환했습니다. 다시 발행을 진행합니다.`,
      variant: "success",
      undoAction: () => {
        pendingRetryGenerateRef.current = false;
        if (selectedIdRef.current === targetId) {
          setRentRoll(prevRows);
        }
        syncCurrentItemPatch({ rentRoll: prevRows }, targetId);
      },
    });
  };

  useEffect(() => {
    if (!pendingRetryGenerateRef.current) return;
    pendingRetryGenerateRef.current = false;
    void handleQuickGenerate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rentRoll]);

  const handleSyncDealCardAreaAndRetry = async () => {
    const targetDealId = currentItem?.buildingId || "";
    if (!targetDealId || (!imGfaPyungForRecovery && !imLandPyungForRecovery)) {
      setActionAlert("IM 연면적 또는 대지면적(㎡)을 먼저 입력한 뒤 다시 시도해 주세요.");
      return;
    }
    setIs422Recovering(true);
    try {
      const res = await fetch(
        `/api/broker/deal-card/${encodeURIComponent(targetDealId)}/sync-area-from-im`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            ...(parsedImGfaSqm > 0 ? { targetGfaSqm: parsedImGfaSqm } : {}),
            ...(imGfaPyungForRecovery ? { targetGfaPyung: imGfaPyungForRecovery } : {}),
            ...(parsedImLandSqm > 0 ? { targetLandAreaSqm: parsedImLandSqm } : {}),
            ...(imLandPyungForRecovery ? { targetLandAreaPyung: imLandPyungForRecovery } : {}),
            source: "im_confirmed",
          }),
        }
      );
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        areaBand?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        setActionAlert(
          data?.error || "연결 딜카드 면적 동기화에 실패했습니다. 잠시 후 다시 시도해 주세요."
        );
        return;
      }
      setActionAlert(null);
      setActionAlertCode(null);
      showUndoToast({
        message: `연결 딜카드 면적 구간을 '${data.areaBand || targetAreaBandForRecovery}'으로 맞추었습니다.`,
        variant: "success",
      });
      void handleQuickGenerate();
    } catch {
      setActionAlert("네트워크 연결을 확인한 뒤 다시 시도해 주세요.");
    } finally {
      setIs422Recovering(false);
    }
  };

  const handleDetachAsNewIm = () => {
    if (!currentItem) return;
    const dupIds = mintDuplicateImIds(currentItem.buildingId);
    const rawCloned = buildDuplicatedImItem(currentItem, dupIds, currentUserIdRef.current);
    const cloned = { ...rawCloned, updatedAtIso: rawCloned.updatedAt };
    const next = [cloned, ...items];
    itemsRef.current = next;
    setItems(next);
    persistImItems(next);
    selectImItem(dupIds.id, { listSnapshot: next });
    applyItemToFormState(cloned);
    setActionAlert(null);
    setActionAlertCode(null);
    showUndoToast({
      message: "기존 딜카드 연결을 분리해 새 독립 제안서(IM)로 복제했습니다.",
      variant: "success",
    });
  };

  const handleRefreshStaleHighlightsFrom422 = async () => {
    setActionAlert(null);
    setActionAlertCode(null);
    await handleReclusterImAxios();
  };

  const [trendsDrawerOpen, setTrendsDrawerOpen] = useState(false);
  const [lastDrawerInsertLabel, setLastDrawerInsertLabel] = useState<string | null>(null);
  const [imDrawerTrendNote, setImDrawerTrendNote] = useState<string>("");
  const [trendUndoNonce, setTrendUndoNonce] = useState(0);
  const [drawerPrevSnapshot, setDrawerPrevSnapshot] = useState<{
    axiosHighlights: ImAxiosHighlight[];
    imDrawerTrendNote: string;
  } | null>(null);

  useEffect(() => {
    setImDrawerTrendNote("");
    setLastDrawerInsertLabel(null);
    setDrawerPrevSnapshot(null);
  }, [selectedId]);

  const handleUndoDrawerTrendIm = useCallback(() => {
    const snippetToStrip = imDrawerTrendNote;
    const restored = drawerPrevSnapshot
      ? drawerPrevSnapshot.axiosHighlights.map((h) => {
          const filteredBullets = snippetToStrip
            ? (h.bullets || []).filter((b) => b !== snippetToStrip)
            : [...(h.bullets || [])];
          return { ...h, bullets: filteredBullets };
        })
      : axiosHighlights.map((h) => ({
          ...h,
          bullets: snippetToStrip
            ? (h.bullets || []).filter((b) => b !== snippetToStrip)
            : [...(h.bullets || [])],
        }));
    setAxiosHighlights(restored);
    setImDrawerTrendNote("");
    setLastDrawerInsertLabel(null);
    setDrawerPrevSnapshot(null);
    setTrendUndoNonce((n) => n + 1);
    syncCurrentItemPatch({ axiosHighlights: restored });
  }, [axiosHighlights, drawerPrevSnapshot, imDrawerTrendNote, syncCurrentItemPatch]);

  const handleInsertTrendToIm = useCallback(
    (payload: ContextualTrendInsertPayload) => {
      const prevHighlights = axiosHighlights.map((h) => ({
        ...h,
        bullets: [...(h.bullets || [])],
      }));
      const prevNote = imDrawerTrendNote;
      setDrawerPrevSnapshot({
        axiosHighlights: prevHighlights,
        imDrawerTrendNote: prevNote,
      });

      const targetIdx = Math.min(2, Math.max(0, axiosHighlights.length - 1));
      const nextHighlights =
        axiosHighlights.length > 0
          ? axiosHighlights.map((h, idx) => {
              if (idx !== targetIdx) return h;
              const hasHeadline = Boolean(h.headline?.trim());
              const existingBullets = Array.isArray(h.bullets) ? h.bullets : [];
              const nextBullets = existingBullets.includes(payload.formattedSnippet)
                ? existingBullets
                : [...existingBullets, payload.formattedSnippet];
              return hasHeadline
                ? { ...h, bullets: nextBullets }
                : {
                    ...h,
                    headline: payload.headline || payload.label,
                    brief: payload.formattedSnippet,
                    bullets: nextBullets,
                  };
            })
          : [
              {
                id: `trend-${payload.topicKey}`,
                tone: "sky" as const,
                headline: payload.headline || payload.label,
                brief: payload.formattedSnippet,
                bullets: [payload.formattedSnippet],
              },
            ];

      setAxiosHighlights(nextHighlights);
      setImDrawerTrendNote(payload.formattedSnippet);
      setLastDrawerInsertLabel(payload.label);
      syncCurrentItemPatch({ axiosHighlights: nextHighlights });
      showUndoToast({
        message: `${payload.label} 근거를 핵심 장점 메모에 반영했습니다.`,
        variant: "success",
        undoLabel: "되돌리기",
        undoAction: () => {
          setAxiosHighlights(prevHighlights);
          setImDrawerTrendNote("");
          setLastDrawerInsertLabel(null);
          setDrawerPrevSnapshot(null);
          setTrendUndoNonce((n) => n + 1);
          syncCurrentItemPatch({ axiosHighlights: prevHighlights });
        },
      });
    },
    [axiosHighlights, imDrawerTrendNote, showUndoToast, syncCurrentItemPatch]
  );

  return (
    <>
      <WorkspaceShell
        workspace="im"
        allowFocusExpand
        listTitle="보유 제안서(IM)"
        mobileStartOnList={
          !searchParams.get("tab") && !buildingIdParam && !isFreshParam
        }
        defaultRailCollapsed={tabParam !== "list"}
        editorScrollResetKey={`${selectedId}:${activeEditorTab}:${navSeq}`}
        suppressEditorScrollReset={
          navReason === "error-jump" ||
          navReason === "review-return" ||
          navReason === "preview-return"
        }
        editorScrollContainerRef={editorScrollContainerRef}
        hideMobilePreviewAction={activeEditorTab !== "media_publish"}
        onBeforeEnterPreview={handleBeforeEnterPreview}
        onReturnFromPreview={handleReturnFromPreview}
        compactStepNav={
          isTargetBlocked || !currentItem
            ? undefined
            : {
                steps: [
                  {
                    key: "specs",
                    shortLabel: "주소",
                    label: "1. 주소·매가",
                    done: Boolean(address.trim() && askingPriceManwon > 0),
                  },
                  {
                    key: "rentroll",
                    shortLabel: "임대",
                    label: "2. 임대 현황(렌트롤)",
                    done: rentRoll.some((r) =>
                      Boolean(
                        r.tenantName?.trim() ||
                          getRentRollRowDepositManwon(r) > 0 ||
                          getRentRollRowMonthlyRentManwon(r) > 0
                      )
                    ),
                  },
                  {
                    key: "axios_brief",
                    shortLabel: "장점",
                    label: "3. 핵심 장점(3가지)",
                    done: axiosHighlights.some((h) =>
                      Boolean(h.headline?.trim() || h.brief?.trim())
                    ),
                  },
                  {
                    key: "media_publish",
                    shortLabel: "사진",
                    label: "4. 사진 · 완성 확인",
                    done: photoEntries.length > 0,
                  },
                ],
                activeKey: activeEditorTab,
                onSelectStep: (key) => {
                  navigateToStep(key as ImEditorTabKey, "direct");
                },
              }
        }
        compactOverflowActions={
          isTargetBlocked || !currentItem ? undefined : (
            <div className="space-y-1.5" data-testid="im-compact-overflow-actions">
              <div className="px-2 py-1 rounded-md bg-slate-50 border border-[#CBD5E1]">
                <p className="text-sm font-extrabold text-[#0F172A] break-words">
                  {cleanCoverTitle || "새 IM"}
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  data-testid="im-overflow-open-trends-drawer-btn"
                  data-close-overflow-menu="true"
                  onClick={() => setTrendsDrawerOpen(true)}
                  className="w-full min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 text-left text-sm font-bold text-[#334155] cursor-pointer"
                >
                  <TrendingUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>시장동향</span>
                </button>
                <button
                  type="button"
                  data-testid="im-overflow-duplicate-btn"
                  data-close-overflow-menu="true"
                  onClick={(e) => handleDuplicateIm(currentItem, e)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-md border border-[#64748B] bg-white hover:bg-slate-50 text-left text-sm font-bold text-[#0F172A] cursor-pointer"
                >
                  이 제안서 복제
                </button>
                <button
                  type="button"
                  data-testid="im-overflow-delete-btn"
                  data-close-overflow-menu="true"
                  onClick={(e) => handleDeleteIm(currentItem, e)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-md border border-rose-300 bg-rose-50 hover:bg-rose-100 text-left text-sm font-bold text-rose-900 cursor-pointer"
                >
                  이 제안서 삭제
                </button>
                <button
                  type="button"
                  data-testid="im-overflow-quick-generate-btn"
                  data-close-overflow-menu="true"
                  disabled={isGenerating}
                  onClick={() => void handleQuickGenerate()}
                  className="w-full min-h-[44px] px-3 py-2 rounded-md bg-[#1E40AF] hover:bg-[#1E3A8A] text-left text-sm font-bold text-white cursor-pointer disabled:opacity-50"
                >
                  {generateButtonLabel}
                </button>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="im-overflow-download-pptx-btn"
                    data-close-overflow-menu="true"
                    disabled={isProvisioningSheet || isDownloadingPptx || isDownloadingPdf}
                    onClick={handleDownloadPptx}
                    className="min-h-[44px] px-2.5 py-2 rounded-md border border-[#64748B] bg-white hover:bg-slate-50 text-sm font-bold text-[#0F172A] cursor-pointer disabled:opacity-50"
                  >
                    {isDownloadingPptx ? "PPTX 중…" : "PPTX 받기"}
                  </button>
                  <button
                    type="button"
                    data-testid="im-overflow-download-pdf-btn"
                    data-close-overflow-menu="true"
                    disabled={isProvisioningSheet || isDownloadingPptx || isDownloadingPdf}
                    onClick={handleDownloadPdf}
                    className="min-h-[44px] px-2.5 py-2 rounded-md border border-[#64748B] bg-white hover:bg-slate-50 text-sm font-bold text-[#0F172A] cursor-pointer disabled:opacity-50"
                  >
                    {isDownloadingPdf ? "PDF 중…" : "PDF 받기"}
                  </button>
                </div>
                <button
                  type="button"
                  data-testid="im-overflow-open-studio-btn"
                  data-close-overflow-menu="true"
                  disabled={isProvisioningSheet || isDownloadingPptx || isDownloadingPdf}
                  onClick={handleOpenStudio}
                  className="w-full min-h-[44px] px-3 py-2 rounded-md border border-[#64748B] bg-white hover:bg-slate-50 text-left text-sm font-bold text-[#0F172A] cursor-pointer disabled:opacity-50"
                >
                  {basicImSlides.length > 0
                    ? `${basicImSlides.length}면 슬라이드 편집 (Studio)`
                    : "슬라이드 편집 (Studio)"}
                </button>
              </div>
            </div>
          )
        }
        mobileEditorPrimaryActionSlot={
          isTargetBlocked || !IM_R4_STEP_PRIMARY
            ? undefined
            : (() => {
                const nextConfig: Record<
                  ImEditorTabKey,
                  { label: string; onClick: () => void }
                > = {
                  specs: {
                    label: "임대현황 입력하기",
                    onClick: () => navigateToStep("rentroll", "next"),
                  },
                  rentroll: {
                    label: "핵심 장점 작성하기",
                    onClick: () => navigateToStep("axios_brief", "next"),
                  },
                  axios_brief: {
                    label: "사진 넣기",
                    onClick: () => navigateToStep("media_publish", "next"),
                  },
                  media_publish: {
                    label: "제안서 확인하기",
                    onClick: () => {
                      const reviewCard = document.querySelector<HTMLElement>(
                        '[data-testid="im-step4-publish-review-card"]'
                      );
                      reviewCard?.scrollIntoView({ behavior: "smooth", block: "start" });
                      const focusTarget =
                        document.querySelector<HTMLElement>(
                          '[data-testid="im-step4-quick-generate-btn"]'
                        ) || reviewCard;
                      focusTarget?.focus({ preventScroll: true });
                    },
                  },
                };
                const cfg = nextConfig[activeEditorTab] ?? nextConfig.specs;
                return (
                  <button
                    type="button"
                    data-testid="im-mobile-step-primary-btn"
                    onClick={cfg.onClick}
                    className="w-full min-h-[56px] px-[14px] py-[10px] rounded-[10px] bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-base font-bold transition-colors cursor-pointer whitespace-nowrap truncate"
                  >
                    {cfg.label}
                  </button>
                );
              })()
        }
        editorTitle={(() => {
          if (isTargetLoading) return "제안서 찾는 중";
          if (isTargetLoadError) return "제안서 목록을 불러오지 못했습니다";
          if (isTargetMissing) return "이 제안서를 찾을 수 없습니다";
          if (isTargetAmbiguous) return "같은 매물의 제안서 선택";
          if (awaitingExplicitSelection && !currentItem) return "제안서 목록에서 선택해 주세요";
          const baseVerb =
            currentItem && (currentItem.status === "published" || hasMeaningfulImInput)
              ? "제안서(IM)"
              : "제안서(IM) 만들기";
          const titleToken =
            currentItem?.title && currentItem.title !== "새 IM"
              ? currentItem.title.trim()
              : "";
          const priceToken =
            askingPriceManwon > 0
              ? formatManwonKoConstitution(askingPriceManwon)
              : "";
          const versionToken =
            currentItem?.status === "published"
              ? currentItem.hasUnpublishedEdits || currentItem.isDirty
                ? "수정 초안"
                : "공개 중"
              : currentItem?.versionLabel || "";
          const metaParts = [titleToken, priceToken, versionToken].filter(Boolean);
          return metaParts.length > 0 ? metaParts.join(" · ") : baseVerb;
        })()}
        previewTitle={TERMS.customerPreviewTitle}
        editorHeaderActions={
          isTargetBlocked ? undefined : (
            <ImEditorHeaderActions
              currentItem={currentItem}
              onDuplicate={handleDuplicateIm}
              onDelete={handleDeleteIm}
              onOpenTrendsDrawer={() => setTrendsDrawerOpen(true)}
            />
          )
        }
        listSlot={
          <ImListSidebar
            filteredItems={filteredItems}
            selectedItemId={currentItem?.id || selectedId}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            postureFilter={postureFilter}
            onPostureFilterChange={handleImPostureFilterChange}
            onCreateNew={handleCreateNew}
            onSelectItem={(id) => selectImItem(id)}
            onDuplicateItem={handleDuplicateIm}
            onDeleteItem={handleDeleteIm}
            loadError={summaryLoadError}
            isSyncing={!isHydrated || isManualSyncing}
            isTruncated={isImListTruncated}
            onRetryLoad={() => {
              void handleManualSync();
            }}
          />
        }
        editorSlot={
          isTargetLoading ? (
            <div
              role="status"
              data-testid="im-target-loading-panel"
              className="rounded-xl border border-[#CBD5E1] bg-white p-6 space-y-2"
            >
              <h2 className="text-lg font-extrabold text-[#0F172A]">제안서 찾는 중</h2>
              <p className="text-sm font-medium text-[#475569] break-keep">
                요청한 제안서({buildingIdParam}) 정보를 서버에서 확인하고 있습니다.
              </p>
            </div>
          ) : isTargetLoadError ? (
            <div
              role="alert"
              data-testid="im-load-error-panel"
              className="rounded-xl border-2 border-red-300 bg-red-50 p-6 space-y-4"
            >
              <div className="space-y-1.5">
                <h2 className="text-lg font-extrabold text-red-900">
                  제안서(IM) 목록을 불러오지 못했습니다
                </h2>
                <p className="text-sm font-semibold text-red-900 break-keep">
                  {summaryLoadError}
                </p>
              </div>
              <button
                type="button"
                data-testid="im-load-error-retry-btn"
                onClick={() => {
                  void handleManualSync();
                }}
                className="min-h-[44px] px-4 py-2 rounded-md bg-red-700 hover:bg-red-800 text-white text-sm font-bold cursor-pointer"
              >
                다시 불러오기
              </button>
            </div>
          ) : isTargetAmbiguous ? (
            <div
              role="region"
              aria-label="제안서 선택"
              data-testid="im-ambiguous-target-panel"
              className="rounded-xl border-2 border-blue-300 bg-blue-50 p-6 space-y-4"
            >
              <div className="space-y-1.5">
                <h2 className="text-lg font-extrabold text-[#1E3A8A]">
                  같은 매물에 연결된 제안서가 {ambiguousTargetCandidates.length}건 있습니다
                </h2>
                <p className="text-sm font-semibold text-slate-700 break-keep">
                  임의로 첫 번째 항목을 열지 않았습니다. 편집할 제안서를 직접 선택해 주세요.
                </p>
              </div>
              <div className="space-y-2">
                {ambiguousTargetCandidates.map((cand) => (
                  <button
                    key={cand.id}
                    type="button"
                    data-testid={`im-ambiguous-pick-${cand.id}`}
                    onClick={() => selectImItem(cand.id)}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-lg border border-blue-300 bg-white hover:bg-blue-100 text-left flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <span className="text-sm font-bold text-[#0F172A] truncate">
                      {cand.title || "새 IM"} ({IM_POSTURE_LABELS[cand.investmentPosture || ""] || cand.investmentPosture || "수익형"})
                    </span>
                    <span className="text-sm font-mono text-[#475569] shrink-0">
                      {cand.id}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : isTargetMissing ? (
            <div
              role="alert"
              data-testid="im-missing-target-banner"
              className="rounded-xl border-2 border-amber-400 bg-amber-50 p-6 space-y-4"
            >
              <div className="space-y-1.5">
                <h2 className="text-lg font-extrabold text-[#92400E]">
                  이 제안서를 찾을 수 없습니다
                </h2>
                <p className="text-sm font-semibold text-amber-950 break-keep">
                  {missingTargetBuildingId && /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(missingTargetBuildingId)
                    ? "요청하신 제안서를 현재 목록에서 찾지 못했습니다. 다른 제안서로 자동 전환하지 않고 편집·공유를 잠금 처리했습니다."
                    : (
                      <>
                        요청한 제안서(<span className="font-mono">{missingTargetBuildingId}</span>)를 현재 목록에서 찾지 못했습니다. 다른 제안서로 자동 전환하지 않고 편집·공유를 잠금 처리했습니다.
                      </>
                    )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  data-testid="im-missing-retry-sync-btn"
                  onClick={() => {
                    void handleManualSync();
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-bold cursor-pointer"
                >
                  최신 목록 다시 불러오기
                </button>
                <button
                  type="button"
                  data-testid="im-missing-pick-list-btn"
                  onClick={() => {
                    setAwaitingExplicitSelection(true);
                    setMissingTargetBuildingId(null);
                    setAmbiguousTargetCandidates([]);
                    lastAppliedQueryIdRef.current = null;
                    pendingUrlBuildingIdRef.current = null;
                    selectedIdRef.current = "";
                    setSelectedId("");
                    const firstInteractive = document.querySelector<HTMLElement>(
                      '[data-testid="im-list-slot"] button, [data-testid="im-list-slot"] input'
                    );
                    firstInteractive?.focus();
                    router?.replace?.("/broker/w/im?tab=list", { scroll: false });
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-md border border-amber-500 bg-white hover:bg-amber-100 text-sm font-bold text-[#92400E] cursor-pointer"
                >
                  제안서 목록에서 선택
                </button>
                <button
                  type="button"
                  data-testid="im-missing-create-new-btn"
                  onClick={handleCreateNew}
                  className="min-h-[44px] px-4 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-sm font-bold text-slate-700 cursor-pointer"
                >
                  새 빈 제안서 만들기
                </button>
              </div>
            </div>
          ) : awaitingExplicitSelection && !currentItem ? (
            <div
              role="region"
              data-testid="im-awaiting-selection-panel"
              className="rounded-xl border border-[#CBD5E1] bg-white p-6 space-y-3"
            >
              <h2 className="text-lg font-extrabold text-[#0F172A]">
                제안서를 선택해 주세요
              </h2>
              <p className="text-sm font-medium text-[#475569] break-keep">
                왼쪽 목록에서 편집할 제안서를 직접 선택하거나 새 제안서를 만들어 시작할 수 있습니다.
              </p>
              <button
                type="button"
                onClick={handleCreateNew}
                className="min-h-[44px] px-4 py-2 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-bold cursor-pointer"
              >
                새 제안서 만들기
              </button>
            </div>
          ) : isHydrated && items.length === 0 && !currentItem ? (
            <div
              role="region"
              aria-label="제안서 시작"
              data-testid="im-zero-items-onboarding-panel"
              className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5 shadow-xs"
            >
              <div className="space-y-1.5">
                <h2 className="text-xl font-extrabold text-[#0F172A]">
                  아직 작성한 제안서(IM)가 없습니다
                </h2>
                <p className="text-[15px] text-slate-600 break-keep">
                  체험용 예시 매물 대신 방금 만든 내 딜카드 정보로 바로 제안서를 이어서 작성하실 수 있습니다.
                </p>
              </div>
              {actionAlert && (
                <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm font-bold text-amber-950">
                  {actionAlert}
                </div>
              )}
              {recentDealcardForZeroIm && (
                <button
                  type="button"
                  disabled={isStartingFromZeroImDeal}
                  data-testid="im-zero-start-from-recent-dealcard-btn"
                  onClick={() => void handleStartImFromRecentDealcard()}
                  className="w-full min-h-[56px] px-5 py-3 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-base font-extrabold transition cursor-pointer break-keep text-center"
                >
                  {isStartingFromZeroImDeal
                    ? "딜카드 정보로 제안서 만드는 중..."
                    : `방금 만든 매물(${[recentDealcardForZeroIm.region, recentDealcardForZeroIm.priceBand].filter(Boolean).join(" · ") || recentDealcardForZeroIm.title})로 제안서 만들기 →`}
                </button>
              )}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  data-testid="im-zero-create-blank-btn"
                  onClick={handleCreateNew}
                  className={`min-h-[48px] px-4 py-2.5 rounded-xl text-sm font-bold cursor-pointer transition ${
                    recentDealcardForZeroIm
                      ? "border border-slate-300 bg-white hover:bg-slate-50 text-slate-900"
                      : "bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-extrabold"
                  }`}
                >
                  새 빈 제안서 직접 만들기
                </button>
                <a
                  href="/broker/w/dealcards"
                  className="inline-flex min-h-[48px] items-center justify-center px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-bold text-slate-700 transition"
                >
                  딜카드 목록으로 돌아가기
                </a>
              </div>
            </div>
          ) : (
            <>
            {recentDealcardForZeroIm &&
              activeEditorTab === "specs" &&
              !address.trim() &&
              (askingPriceManwon ?? 0) <= 0 && (
                <div
                  data-testid="im-import-recent-dealcard-banner"
                  className="mb-3 rounded-xl border-2 border-[#93C5FD] bg-[#EFF6FF] p-4 space-y-2.5"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-extrabold text-[#1E3A8A]">
                      방금 만든 딜카드 매물로 바로 채우기
                    </p>
                    <p className="text-base font-extrabold text-[#0F172A] break-keep">
                      {recentDealcardForZeroIm.title}
                      {recentDealcardForZeroIm.region ? ` · ${recentDealcardForZeroIm.region}` : ""}
                      {recentDealcardForZeroIm.priceBand ? ` · ${recentDealcardForZeroIm.priceBand}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="im-import-recent-dealcard-btn"
                    disabled={isStartingFromZeroImDeal}
                    onClick={() => {
                      void handleStartImFromRecentDealcard();
                    }}
                    className="w-full sm:w-auto min-h-[52px] px-5 py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-slate-200 disabled:text-slate-800 text-white text-base font-extrabold transition cursor-pointer"
                  >
                    {isStartingFromZeroImDeal
                      ? "딜카드 정보 불러오는 중…"
                      : "이 매물로 제안서 채우기 →"}
                  </button>
                </div>
              )}
            {imDrawerTrendNote && (
              <div
                data-testid="im-drawer-trend-undo-bar"
                className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-950"
              >
                <span className="font-semibold truncate">
                  시장동향 근거 반영됨 · {imDrawerTrendNote}
                </span>
                {drawerPrevSnapshot && (
                  <button
                    type="button"
                    data-testid="im-drawer-trend-undo-btn"
                    onClick={handleUndoDrawerTrendIm}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-emerald-400 bg-white px-3 text-sm font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    <span>되돌리기</span>
                  </button>
                )}
              </div>
            )}
            <ImEditorPanels
            currentItem={currentItem}
            selectedId={selectedId}
            externalTrendUndoNonce={trendUndoNonce}
            activeEditorTab={activeEditorTab}
            onChangeEditorTab={(tab, reason = "direct") => navigateToStep(tab, reason)}
            useStreamlinedMobileChrome
            isProvisioningSheet={isProvisioningSheet}
            onOpenBottomSheet={handleOpenBottomSheet}
            isDownloadingPptx={isDownloadingPptx}
            isDownloadingPdf={isDownloadingPdf}
            onDownloadPptx={handleDownloadPptx}
            onDownloadPdf={handleDownloadPdf}
            onOpenStudio={handleOpenStudio}
            actionAlert={actionAlert}
            actionAlertCode={actionAlertCode}
            missingRentRollCount={missingRentRollCountForRecovery}
            likelyIntegratedCount={likelyIntegratedCountForRecovery}
            likelyJeonseCount={likelyJeonseCountForRecovery}
            imGfaPyung={imGfaPyungForRecovery}
            targetAreaBand={targetAreaBandForRecovery}
            is422Recovering={is422Recovering}
            onOpenStatutoryModal={() => setStatutoryModalOpen(true)}
            onConvertIncompleteToUnconfirmed={handleConvertIncompleteRentRollAndRetry}
            onConvertIncompleteToMergedContract={handleConvertIncompleteRentRollToMergedAndRetry}
            onConvertDepositOnlyToJeonse={handleConvertDepositOnlyToJeonseAndRetry}
            onJumpFirstMissingRentRoll={() => {
              const targetObj = actualContractSummary.firstMissingFieldTarget;
              const firstMissingId =
                actualContractSummary.firstUnenteredOccupiedRowId ??
                targetObj?.rowId ??
                null;
              const missingField: "deposit" | "monthlyRent" =
                targetObj?.field === "monthlyRentManwon" ? "monthlyRent" : "deposit";
              if (firstMissingId) {
                setActiveRentRollRowId(firstMissingId);
                setRentRollJumpRequest({
                  rowId: firstMissingId,
                  field: missingField,
                  nonce: ++rentRollJumpSeqRef.current,
                  guideText: "아래 표시된 호실의 보증금·월세를 수정해 주세요.",
                });
              }
              navigateToStep("rentroll", "error-jump");
            }}
            onSyncDealCardArea={() => void handleSyncDealCardAreaAndRetry()}
            onDetachAsNewIm={handleDetachAsNewIm}
            onRefreshStaleHighlights={() => void handleRefreshStaleHighlightsFrom422()}
            onAutoMaskAndRetryPptx={async () => {
              const maskLotInline = (raw: string) =>
                raw
                  .replace(/\s*\([^)]*(?:빌딩|타워|프라자|플라자|센터|오피스텔)[^)]*\)/g, "")
                  .replace(
                    /(?<![가-힣])(?:(?:THE|The)[\s.]+)?[A-Za-z가-힣0-9.·-]{2,14}\s*(?:빌딩|프라자|플라자|타워|스퀘어|센터|하우스|펠리스|팰리스|캐슬|맨션|파크|몰|회관)/gi,
                    (m) => {
                      const base = m
                        .replace(/\s*(?:빌딩|프라자|플라자|타워|스퀘어|센터|하우스|펠리스|팰리스|캐슬|맨션|파크|몰|회관)$/i, "")
                        .trim();
                      if (
                        !base ||
                        /^(?:올근생|근생|꼬마|신축|신축급|수익형|수익|상업용|업무용|업무시설|오피스|사옥형|사옥용|임대형|개발형|투자형|밸류애드|리모델링|코너|역세권|초역세권|역도보권|대로변|소형|중소형|대형|메디컬|근린생활|근린생활시설|근린상가|상가|매각|임대|공실|일부공실|전층공실|부분공실|만실|명도|단독|복합|구축|주거용|다세대|해당|본건|샘플|예시|테스트)$/.test(base) ||
                        /^[가-힣0-9]{1,10}(?:동(?:\d+가)?|구|시|군|읍|면|리|역|역세권|도보권)$/.test(base)
                      ) {
                        return m;
                      }
                      return "빌딩";
                    },
                  )
                  .replace(/\b(?:산\s*)?\d{1,4}-\d{1,4}\b/g, "")
                  .replace(/빌딩(?:\s+빌딩)+/g, "빌딩")
                  .replace(/\s{2,}/g, " ")
                  .trim();
              const nextTitle =
                maskLotInline(imTitle || "") ||
                `${address.split(/\s+/).slice(0, 3).join(" ")} 빌딩 제안서`.trim();
              const nextHighlights = axiosHighlights.map((h) => ({
                ...h,
                headline: maskLotInline(h.headline || ""),
                brief: maskLotInline(h.brief || ""),
                ...(Array.isArray(h.bullets)
                  ? { bullets: h.bullets.map((b) => maskLotInline(b)) }
                  : {}),
              }));
              const nextHandover = maskLotInline(handoverNote || "");
              const nextClosing = maskLotInline(brokerExtrasForm.closingLine || "");
              setImTitle(nextTitle);
              setAxiosHighlights(nextHighlights);
              setHandoverNote(nextHandover);
              setBrokerExtrasForm((prev) => ({ ...prev, closingLine: nextClosing }));
              const patch = {
                title: nextTitle,
                axiosHighlights: nextHighlights,
                handoverNote: nextHandover,
                closingLine: nextClosing,
              };
              syncCurrentItemPatch(patch);
              const activeItem = currentItem;
              if (activeItem) {
                try {
                  const targetBid = activeItem.buildingId || activeItem.id;
                  const res = await fetch("/api/broker/workspace/summary", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "upsert_im",
                      buildingId: targetBid,
                      imId: activeItem.id,
                      imItem: { ...activeItem, ...patch },
                    }),
                  });
                  if (!res.ok) {
                    throw new Error(`HTTP ${res.status}`);
                  }
                } catch {
                  showUndoToast({
                    message: "자동 가림 내용을 서버에 저장하지 못했어요. [저장] 후 다시 시도해 주세요.",
                    variant: "warning",
                  });
                  return;
                }
              }
              setActionAlert(null);
              setActionAlertCode(null);
              showUndoToast({
                message: "비공개 지번·건물명을 자동 가림 저장했습니다. 발표자료(PPTX)를 다시 받습니다.",
                variant: "success",
              });
              await handleDownloadPptx();
            }}
            onClearActionAlert={() => {
              setActionAlert(null);
              setActionAlertCode(null);
            }}
            onNotifyEditorFocus={sync.notifyEditorFocus}
            onCreateNew={handleCreateNew}
            normalizedPosture={normalizedPosture}
            onChangePosture={(id) => {
              const hasManualCard2 = Boolean(
                axiosHighlights[1]?.headline?.trim() || axiosHighlights[1]?.brief?.trim()
              );
              if (id !== investmentPosture && hasManualCard2) {
                setPostureMismatchWarning(true);
              }
              setInvestmentPosture(id);
              const activeId = currentItem?.id || selectedIdRef.current;
              const isFresh = Boolean(activeId && freshNewIdsRef.current.has(activeId));
              let nextProfile = brokerExtrasForm.layoutProfile ?? "v2.0";
              if (isFresh && !layoutProfileTouchedRef.current) {
                nextProfile = resolveDefaultLayoutProfileForNewDoc(id);
                const nextForm: BrokerExtrasFormState = {
                  ...brokerExtrasForm,
                  layoutProfile: nextProfile,
                };
                setBrokerExtrasForm(nextForm);
                const parsed = parseBrokerExtras(brokerExtrasFormToInput(nextForm));
                syncCurrentItemPatch({
                  investmentPosture: id,
                  brokerExtrasForm: nextForm,
                  ...(parsed.ok && parsed.value ? { brokerExtras: parsed.value } : {}),
                });
              } else {
                syncCurrentItemPatch({ investmentPosture: id });
              }
              if (!editionExplicitlyChosen) {
                setSelectedPptxEdition(
                  nextProfile === "v2.5"
                    ? resolveV25DefaultEditorialEdition(id)
                    : "institutional_standard"
                );
              }
            }}
            layoutProfile={brokerExtrasForm.layoutProfile ?? "v2.0"}
            onChangeLayoutProfile={(nextProfile) => {
              layoutProfileTouchedRef.current = true;
              const nextForm: BrokerExtrasFormState = {
                ...brokerExtrasForm,
                layoutProfile: nextProfile,
              };
              setBrokerExtrasForm(nextForm);
              const parsed = parseBrokerExtras(brokerExtrasFormToInput(nextForm));
              syncCurrentItemPatch({
                brokerExtrasForm: nextForm,
                ...(parsed.ok && parsed.value ? { brokerExtras: parsed.value } : {}),
              });
              if (!editionExplicitlyChosen) {
                setSelectedPptxEdition(
                  nextProfile === "v2.5"
                    ? resolveV25DefaultEditorialEdition(normalizedPosture)
                    : "institutional_standard"
                );
              }
            }}
            v25Fields={brokerExtrasForm.v25Fields || {}}
            onChangeV25Fields={(nextFields) => {
              const nextForm: BrokerExtrasFormState = {
                ...brokerExtrasForm,
                v25Fields: nextFields,
              };
              setBrokerExtrasForm(nextForm);
              const parsed = parseBrokerExtras(brokerExtrasFormToInput(nextForm));
              syncCurrentItemPatch({
                brokerExtrasForm: nextForm,
                ...(parsed.ok && parsed.value ? { brokerExtras: parsed.value } : {}),
              });
            }}
            targetRent={brokerExtrasForm.targetRent}
            onChangeTargetRent={(nextRent) => {
              const nextForm: BrokerExtrasFormState = {
                ...brokerExtrasForm,
                targetRent: nextRent,
              };
              setBrokerExtrasForm(nextForm);
              const parsed = parseBrokerExtras(brokerExtrasFormToInput(nextForm));
              syncCurrentItemPatch({
                brokerExtrasForm: nextForm,
                ...(parsed.ok && parsed.value ? { brokerExtras: parsed.value } : {}),
              });
            }}
            privateBrokerMemo={brokerExtrasForm.privateBrokerMemo}
            onChangePrivateBrokerMemo={(nextMemo) => {
              const nextForm: BrokerExtrasFormState = {
                ...brokerExtrasForm,
                privateBrokerMemo: nextMemo,
              };
              setBrokerExtrasForm(nextForm);
              const parsed = parseBrokerExtras(brokerExtrasFormToInput(nextForm));
              syncCurrentItemPatch({
                brokerExtrasForm: nextForm,
                ...(parsed.ok && parsed.value ? { brokerExtras: parsed.value } : {}),
              });
            }}
            imTitle={imTitle}
            onChangeTitle={(next) => {
              setImTitle(next);
              syncCurrentItemPatch({ title: next });
            }}
            ledgerBuildingNameHint={ledgerBuildingNameHint}
            address={address}
            onChangeAddress={(nextVal) => {
              const didChangeAddr = nextVal.trim() !== address.trim();
              setAddress(nextVal);
              const nextSources: ImFieldSourceMap = {
                ...fieldSources,
                address: { kind: "manual" },
              };
              setFieldSources(nextSources);
              if (didChangeAddr) {
                setParcels(undefined);
                setOfficialLandPricePerSqm(undefined);
                syncCurrentItemPatch({
                  address: nextVal,
                  pnu: undefined,
                  lat: undefined,
                  lng: undefined,
                  officialLandPricePerSqm: undefined,
                  parcels: undefined,
                  isSample: false,
                  fieldSources: nextSources,
                });
              } else {
                syncCurrentItemPatch({ address: nextVal, fieldSources: nextSources });
              }
            }}
            isLookingUpAddress={isLookingUpAddress}
            onLookupAddress={handleLookupAddress}
            pnu={currentItem?.pnu}
            buildingFloors={buildingRegisterFloors}
            parcels={parcels}
            askingPriceManwon={askingPriceManwon}
            priceBandStr={priceBandStr}
            formattedWonDisplay={formattedWonDisplay}
            onWonFocus={() => {
              setWonInputFocused(true);
              setWonDraft(
                askingPriceManwon > 0
                  ? (askingPriceManwon * 10000).toLocaleString("ko-KR")
                  : ""
              );
            }}
            onWonBlur={() => {
              setWonInputFocused(false);
              setWonDraft(
                askingPriceManwon > 0
                  ? (askingPriceManwon * 10000).toLocaleString("ko-KR")
                  : ""
              );
            }}
            onWonPriceChange={handleWonPriceChange}
            isPriceCalcOpen={isPriceCalcOpen}
            onTogglePriceCalc={() => setIsPriceCalcOpen((prev) => !prev)}
            onSetDirectAskingPriceManwon={(nextPrice) => {
              setAskingPriceManwon(nextPrice);
              setWonDraft(
                nextPrice > 0 ? (nextPrice * 10000).toLocaleString("ko-KR") : ""
              );
              const nextSources: ImFieldSourceMap = {
                ...fieldSources,
                askingPriceManwon: { kind: "manual" },
              };
              setFieldSources(nextSources);
              syncCurrentItemPatch({ askingPriceManwon: nextPrice, fieldSources: nextSources });
            }}
            priceEokPart={priceEokPart}
            priceManwonRemainder={priceManwonRemainder}
            onSplitPriceChange={handleSplitPriceChange}
            gfaSqm={gfaSqm}
            onChangeGfaSqm={(next) => {
              setGfaSqm(next);
              const nextSources: ImFieldSourceMap = { ...fieldSources, gfaSqm: { kind: "manual" } };
              setFieldSources(nextSources);
              syncCurrentItemPatch({ gfaSqm: next, fieldSources: nextSources });
            }}
            landAreaSqm={landAreaSqm}
            onChangeLandAreaSqm={(next) => {
              setLandAreaSqm(next);
              const nextSources: ImFieldSourceMap = {
                ...fieldSources,
                landAreaSqm: { kind: "manual" },
              };
              setFieldSources(nextSources);
              syncCurrentItemPatch({ landAreaSqm: next, fieldSources: nextSources });
            }}
            onSwapGfaAndLand={() => {
              const prevGfa = gfaSqm;
              const prevLand = landAreaSqm;
              setGfaSqm(prevLand);
              setLandAreaSqm(prevGfa);
              const nextSources: ImFieldSourceMap = {
                ...fieldSources,
                gfaSqm: { kind: "manual" },
                landAreaSqm: { kind: "manual" },
              };
              setFieldSources(nextSources);
              syncCurrentItemPatch({ gfaSqm: prevLand, landAreaSqm: prevGfa, fieldSources: nextSources });
            }}
            zoning={zoning}
            onChangeZoning={(next) => {
              setZoning(next);
              const nextSources: ImFieldSourceMap = { ...fieldSources, zoning: { kind: "manual" } };
              setFieldSources(nextSources);
              syncCurrentItemPatch({ zoning: next, fieldSources: nextSources });
            }}
            completionDate={completionDate}
            onChangeCompletionDate={(next) => {
              setCompletionDate(next);
              const nextSources: ImFieldSourceMap = {
                ...fieldSources,
                completionDate: { kind: "manual" },
              };
              setFieldSources(nextSources);
              syncCurrentItemPatch({ completionDate: next, fieldSources: nextSources });
            }}
            rentRoll={rentRoll}
            onChangeRentRoll={(nextRows) => {
              const isPreInteractionScaffold =
                !userInteractedRef.current &&
                latestRentRollRef.current.length === 0 &&
                nextRows.every(
                  (r) =>
                    r.id.startsWith("scaffold-") &&
                    !r.depositManwon &&
                    !r.monthlyRentManwon
                );
              latestRentRollRef.current = nextRows;
              setRentRoll(nextRows);

              let autoSyncedHighlights: ImAxiosHighlight[] | undefined;
              const curId = selectedIdRef.current;
              if (
                !isPreInteractionScaffold &&
                askingPriceManwon > 0 &&
                nextRows.length > 0 &&
                axiosHighlights.length > 0 &&
                (!curId || !userEditedHighlightsByIdRef.current.has(curId))
              ) {
                const nextSummary = summarizeRentRollContracts(nextRows);
                if (nextSummary.isYieldComputable && nextSummary.totalMonthlyRentManwon > 0) {
                  const netPrice = askingPriceManwon - nextSummary.totalDepositManwon;
                  const liveCalcYield =
                    netPrice > 0 ? ((nextSummary.totalMonthlyRentManwon * 12) / netPrice) * 100 : 0;
                  const rfDed = computeRentFreeAnnualDeductionFromRentRoll(
                    nextRows as unknown as ReadonlyArray<Record<string, unknown>>,
                  );
                  const rfYield =
                    netPrice > 0 && rfDed > 0
                      ? ((nextSummary.totalMonthlyRentManwon * 12 - rfDed) / netPrice) * 100
                      : liveCalcYield;
                  const liveFacts: LiveImNumericFacts = {
                    askingPriceManwon,
                    totalDepositManwon: nextSummary.totalDepositManwon,
                    totalRentManwon: nextSummary.totalMonthlyRentManwon,
                    calculatedYield: liveCalcYield,
                    rentFreeAnnualDeductionManwon: rfDed,
                    rentFreeAdjustedYieldPct: rfYield,
                    unconfirmedUnitCount: nextSummary.unconfirmedUnitCount,
                    unitFacts: nextRows.map((r) => ({
                      floor: r.floor || "",
                      unit: r.unit || "",
                      monthlyRentManwon: Number(r.monthlyRentManwon || 0),
                      depositManwon: Number(r.depositManwon || 0),
                    })),
                  };
                  const synced = axiosHighlights.map((hl) =>
                    hl.staleAcknowledgement ? hl : refineHighlightTextWithLiveFacts(hl, liveFacts),
                  );
                  const changed = synced.some(
                    (hl, i) =>
                      hl.headline !== axiosHighlights[i]?.headline ||
                      hl.brief !== axiosHighlights[i]?.brief,
                  );
                  if (changed) {
                    autoSyncedHighlights = synced;
                    setAxiosHighlights(synced);
                  }
                }
              }

              syncCurrentItemPatch(
                {
                  rentRoll: nextRows,
                  ...(autoSyncedHighlights ? { axiosHighlights: autoSyncedHighlights } : {}),
                },
                undefined,
                { markDirty: !isPreInteractionScaffold }
              );
            }}
            expectedRentRoll={expectedRentRoll}
            onChangeExpectedRentRoll={(nextRows) => {
              setExpectedRentRoll(nextRows);
              syncCurrentItemPatch({ expectedRentRoll: nextRows });
            }}
            onCopyActualToExpectedRentRoll={() => {
              const cloned = rentRoll.map((r) => ({
                ...r,
                status: r.status === "vacant" ? ("occupied" as const) : r.status,
              }));
              setExpectedRentRoll(cloned);
              syncCurrentItemPatch({ expectedRentRoll: cloned });
            }}
            totalDepositManwon={totalDepositManwon}
            totalRentManwon={totalRentManwon}
            calculatedYield={calculatedYield}
            isActualYieldComputable={isActualYieldComputable}
            actualYieldPendingReason={actualYieldPendingReason}
            expectedDepositManwon={expectedDepositManwon}
            expectedRentManwon={expectedRentManwon}
            expectedYieldPct={expectedYieldPct}
            isRentRollImportOpen={isRentRollImportOpen}
            onToggleRentRollImport={() => setIsRentRollImportOpen((prev) => !prev)}
            onExcelRentRollImport={handleExcelRentRollImport}
            onExpectedExcelRentRollImport={handleExpectedExcelRentRollImport}
            onUnifiedRentRollImport={handleUnifiedRentRollImport}
            pendingLedgerFloorMerge={pendingLedgerFloorMerge}
            onApplyLedgerFloorMerge={handleApplyLedgerFloorMerge}
            onDismissLedgerFloorMerge={() => setPendingLedgerFloorMerge(null)}
            areaDisplayUnit={areaDisplayUnit}
            onChangeAreaDisplayUnit={handleAreaDisplayUnitChange}
            onRequestAddressLookupFromRentRoll={() => navigateToStep("specs", "direct")}
            compRows={brokerExtrasForm.compRows || []}
            onChangeCompRows={(nextCompRows) => {
              const nextForm = { ...brokerExtrasForm, compRows: nextCompRows };
              setBrokerExtrasForm(nextForm);
              const parsed = parseBrokerExtras(brokerExtrasFormToInput(nextForm));
              syncCurrentItemPatch({
                brokerExtrasForm: nextForm,
                ...(parsed.ok && parsed.value ? { brokerExtras: parsed.value } : {}),
              });
            }}
            locationGrades={brokerExtrasForm.locationGrades}
            onChangeLocationGrades={(nextLocationGrades) => {
              const nextForm = {
                ...brokerExtrasForm,
                locationGrades: nextLocationGrades,
              };
              setBrokerExtrasForm(nextForm);
              const parsed = parseBrokerExtras(brokerExtrasFormToInput(nextForm));
              syncCurrentItemPatch({
                brokerExtrasForm: nextForm,
                ...(parsed.ok && parsed.value ? { brokerExtras: parsed.value } : {}),
              });
            }}
            axiosHighlights={axiosHighlights}
            onChangeAxiosHighlights={(next) => {
              if (selectedIdRef.current) {
                userEditedHighlightsByIdRef.current.add(selectedIdRef.current);
              }
              setAxiosHighlights(next);
              syncCurrentItemPatch({ axiosHighlights: next });
            }}
            postitStyles={postitStyles}
            isAiPointsBusy={isAiPointsBusy}
            onReclusterImAxios={handleReclusterImAxios}
            isBrokerSectionOpen={isBrokerSectionOpen}
            onToggleBrokerSection={() => setIsBrokerSectionOpen((prev) => !prev)}
            onMarkBrokerSectionTouched={() => {
              brokerSectionTouchedRef.current = true;
            }}
            handoverNote={handoverNote}
            onChangeHandoverNote={(next) => {
              setHandoverNote(next);
              syncCurrentItemPatch({ handoverNote: next });
            }}
            brokerageName={brokerageName}
            onChangeBrokerageName={(next) => {
              setBrokerageName(next);
              syncCurrentItemPatch({ brokerageName: next });
            }}
            brokerName={brokerName}
            onChangeBrokerName={(next) => {
              setBrokerName(next);
              syncCurrentItemPatch({ brokerName: next });
            }}
            brokerPhone={brokerPhone}
            onChangeBrokerPhone={(next) => {
              setBrokerPhone(next);
              syncCurrentItemPatch({ brokerPhone: next });
            }}
            photoEntries={photoEntries}
            photoNames={photoNames}
            isDraggingPhotos={isDraggingPhotos}
            onSetDraggingPhotos={setIsDraggingPhotos}
            isCompressingPhotos={isCompressingPhotos}
            onFilesSelected={handlePhotoFilesSelected}
            onUpdatePhotoMeta={handleUpdatePhotoMeta}
            onReorderPhoto={handleReorderPhoto}
            onSelectCoverPhoto={handleSelectCoverPhoto}
            onRemovePhotoAtIndex={(entry, idx) => handleRemovePhotoAtIndex(entry, idx)}
            onRetryPhotoAtIndex={handleRetryPhotoAtIndex}
            onExcludePhotoAtIndex={(entry, idx) =>
              handleRemovePhotoAtIndex(entry, idx, { skipUndo: true })
            }
            photoDuplicateNotice={photoDuplicateNotice}
            onDismissPhotoDuplicateNotice={() => setPhotoDuplicateNotice(null)}
            lastDeletedPhotoUndo={
              deletedPhotoUndoStack.length > 0 &&
              deletedPhotoUndoStack[deletedPhotoUndoStack.length - 1]?.targetId ===
                (currentItem?.id || selectedId)
                ? deletedPhotoUndoStack[deletedPhotoUndoStack.length - 1]
                : null
            }
            onUndoDeletePhoto={handleUndoDeletePhoto}
            onDismissUndoDeletePhoto={() => setDeletedPhotoUndoStack([])}
            isGenerating={isGenerating}
            isShareLinkCopied={isShareLinkCopied}
            generateButtonLabel={generateButtonLabel}
            onQuickGenerate={handleQuickGenerate}
            onCopyShareLink={handleCopyImShareLink}
            mainPurpose={currentItem?.mainPurpose}
            disclosurePolicy={disclosurePolicy}
            fieldSources={fieldSources}
            rentRollSubTab={rentRollSubTab}
            onChangeRentRollSubTab={setRentRollSubTab}
            activeRentRollRowId={activeRentRollRowId}
            onActiveRentRollRowChange={setActiveRentRollRowId}
            rentRollJumpRequest={rentRollJumpRequest}
            resumeNotice={resumeNotice}
            onDismissResumeNotice={() => setResumeNotice(null)}
            postureMismatchWarning={postureMismatchWarning}
            onDismissPostureMismatch={() => setPostureMismatchWarning(false)}
            onRegenerateSingleHighlight={handleRegenerateSingleHighlight}
            onRevertSingleHighlight={handleRevertSingleHighlight}
            canRevertHighlight={(cardIdx) =>
              Boolean(highlightRevertMap[cardIdx] && highlightRevertMap[cardIdx].length > 0)
            }
            onApplyHighlightFix={handleApplyHighlightFix}
            onFocusHighlightCard={(cardIdx) =>
              sync.focusEditorUnit(`im-unit-highlight-${cardIdx}`)
            }
            reserveHighlights={reserveHighlights}
            onSwapReserveHighlight={(reserveIdx, slotIdx) => {
              const incoming = reserveHighlights[reserveIdx];
              if (!incoming) return;
              const targetId = currentItem?.id || selectedIdRef.current;
              const prevSlot = axiosHighlights[slotIdx];
              const nextHighlights = axiosHighlights.map((h, i) =>
                i === slotIdx
                  ? {
                      ...h,
                      headline: incoming.title,
                      brief: incoming.body,
                      staleAcknowledgement: undefined,
                    }
                  : h
              );
              const nextReserves = [...reserveHighlights];
              if (prevSlot && (prevSlot.headline?.trim() || prevSlot.brief?.trim())) {
                nextReserves[reserveIdx] = {
                  title: prevSlot.headline?.trim() || "",
                  body: prevSlot.brief?.trim() || "",
                };
              } else {
                nextReserves.splice(reserveIdx, 1);
              }
              setAxiosHighlights(nextHighlights);
              setReserveHighlights(nextReserves);
              syncCurrentItemPatch({ axiosHighlights: nextHighlights }, targetId);
              showUndoToast({
                message: `핵심 장점 ${slotIdx + 1}번을 다른 추천 문구로 바꿨어요`,
                variant: "success",
                undoAction: () => {
                  setAxiosHighlights(axiosHighlights);
                  setReserveHighlights(reserveHighlights);
                  syncCurrentItemPatch({ axiosHighlights }, targetId);
                },
              });
            }}
            publishedBaseline={activeBaseline}
            fieldDiffs={publishedFieldDiffs}
            exportEditionScope={exportEditionScope}
            onChangeExportEditionScope={setExportEditionScope}
          />
          </>
          )
        }
        previewSlot={
          isTargetBlocked || isZeroImOnboarding ? (
            <div
              data-testid={
                isZeroImOnboarding ? "im-zero-onboarding-preview" : "im-missing-target-preview"
              }
              className="rounded-xl border border-[#CBD5E1] bg-white p-5 text-center space-y-2"
            >
              <p className="text-sm font-bold text-[#334155]">
                {isTargetLoading
                  ? "제안서 찾는 중..."
                  : isTargetLoadError
                  ? "제안서 목록을 불러오지 못해 미리보기를 표시할 수 없습니다."
                  : isTargetAmbiguous
                  ? "편집할 제안서를 먼저 선택하면 미리보기가 열립니다."
                  : isTargetMissing
                  ? "이 제안서를 찾을 수 없어 미리보기를 표시할 수 없습니다."
                  : isZeroImOnboarding
                  ? "왼쪽 버튼으로 딜카드를 연결하거나 새 제안서를 시작하면 고객 화면 미리보기가 열립니다."
                  : "목록에서 제안서를 선택하면 미리보기가 표시됩니다."}
              </p>
            </div>
          ) : (
            <ImPreviewPane
              currentItem={currentItem}
              previewLifecycle={previewLifecycle}
              previewTab={previewTab}
              isGenerating={isGenerating}
              isProvisioningSheet={isProvisioningSheet}
              activeUnitId={sync.activeUnitId}
              onFocusEditorUnit={sync.focusEditorUnit}
              onQuickGenerate={handleQuickGenerate}
              onOpenFullscreen={handleOpenFullscreen}
              cleanCoverTitle={cleanCoverTitle}
              address={address}
              askingPriceManwon={askingPriceManwon}
              calculatedYield={calculatedYield}
              postureKoreanLabel={postureKoreanLabel}
              photoEntries={photoEntries}
              axiosHighlights={axiosHighlights}
              postitStyles={postitStyles}
              gfaSqm={gfaSqm}
              completionDate={completionDate}
              landAreaSqm={landAreaSqm}
              zoning={zoning}
              rentRoll={rentRoll}
              expectedRentRoll={expectedRentRoll}
              totalDepositManwon={totalDepositManwon}
              totalRentManwon={totalRentManwon}
              expectedDepositManwon={expectedDepositManwon}
              expectedRentManwon={expectedRentManwon}
              expectedYieldPct={expectedYieldPct}
              compRows={brokerExtrasForm.compRows || []}
              locationGrades={brokerExtrasForm.locationGrades}
              lat={currentItem?.lat}
              lng={currentItem?.lng}
              parcels={parcels ?? currentItem?.parcels}
              cadastralImageUrl={
                disclosurePolicy.hideAddressDetail
                  ? undefined
                  : resolveImCadastralImageUrl(currentItem, parcels)
              }
              brokerageName={brokerageName}
              brokerName={brokerName}
              brokerPhone={brokerPhone}
              handoverNote={handoverNote}
              activeSlideFilter={activeSlideFilter}
              onChangeSlideFilter={setActiveSlideFilter}
              basicImSlides={basicImSlides}
              renderSlideCard={renderSlideVisualCard}
              disclosurePolicy={disclosurePolicy}
              publishedTitle={activeBaseline?.title ?? null}
              draftTitle={cleanCoverTitle || imTitle || null}
              fieldDiffs={publishedFieldDiffs}
              onInlineChangeCoverTitle={(nextTitle) => {
                setImTitle(nextTitle);
                syncCurrentItemPatch({ title: nextTitle });
              }}
              onInlineChangeHighlight={(idx, patch) => {
                const nextHighlights = axiosHighlights.map((hl, i) =>
                  i === idx
                    ? {
                        ...hl,
                        ...(patch.headline !== undefined ? { headline: patch.headline } : {}),
                        ...(patch.brief !== undefined ? { brief: patch.brief } : {}),
                      }
                    : hl,
                );
                setAxiosHighlights(nextHighlights);
                syncCurrentItemPatch({ axiosHighlights: nextHighlights });
              }}
            />
          )
        }
        previewTabSlot={
          isTargetBlocked || isZeroImOnboarding ? undefined : (
            <div className="flex w-full items-center justify-end gap-2">
              <ImPreviewTabSwitcher
                previewTab={previewTab}
                onChangePreviewTab={setPreviewTab}
                slideCount={basicImSlides.length}
              />
            </div>
          )
        }
        primaryActionSlot={
          isTargetBlocked || isZeroImOnboarding ? undefined : (
            <ImBottomActionBar
              activeEditorTab={activeEditorTab}
              previewTab={previewTab}
              isGenerating={isGenerating}
              isProvisioningSheet={isProvisioningSheet}
              isDownloadingPptx={isDownloadingPptx}
              isDownloadingPdf={isDownloadingPdf}
              isShareLinkCopied={isShareLinkCopied}
              previewLifecycle={previewLifecycle}
              generateButtonLabel={generateButtonLabel}
              fieldDiffs={publishedFieldDiffs}
              disclosurePolicy={disclosurePolicy}
              selectedEdition={selectedPptxEdition}
              onChangeEdition={(ed) => {
                setEditionExplicitlyChosen(true);
                setSelectedPptxEdition(ed);
              }}
              onQuickGenerate={handleQuickGenerate}
              onCopyShareLink={handleCopyImShareLink}
              onDownloadPptx={handleDownloadPptx}
              onDownloadPdf={handleDownloadPdf}
              onOpenStudio={handleOpenStudio}
              isBlocked={isTargetBlocked}
            />
          )
        }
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
        onRetrySave={() => {
          void autosave.flush();
        }}
        onManualSync={() => {
          void handleManualSync();
        }}
        isSyncing={isManualSyncing}
        selectedBuildingId={selectedId}
        selectedLabel={cleanCoverTitle || "새 IM"}
        onBuildingSelect={(id) => selectImItem(id)}
      />

      <ImWorkspaceModals
        bottomSheetBuildingId={bottomSheetBuildingId}
        isBottomSheetOpen={isBottomSheetOpen}
        onCloseBottomSheet={() => setIsBottomSheetOpen(false)}
        address={address}
        askingPriceManwon={askingPriceManwon}
        totalDepositManwon={totalDepositManwon}
        totalRentManwon={totalRentManwon}
        normalizedPosture={normalizedPosture}
        pendingDeleteIm={pendingDeleteIm}
        onCancelDelete={() => setPendingDeleteIm(null)}
        onConfirmDelete={executeDeleteIm}
        fullscreenModalUrl={fullscreenModalUrl}
        fullscreenTitle={cleanCoverTitle || "IM 전체화면 미리보기"}
        previewTab={previewTab}
        onChangePreviewTab={setPreviewTab}
        onCloseFullscreen={() => setFullscreenModalUrl(null)}
        onCopyShareLink={() => void handleCopyImShareLink()}
        isShareLinkCopied={isShareLinkCopied}
        basicImSlides={basicImSlides}
        renderSlideCard={renderSlideVisualCard}
      />

      <StatutoryDisclosureRecoveryModal
        isOpen={statutoryModalOpen}
        missingLabels={statutoryMissingLabels}
        onClose={() => setStatutoryModalOpen(false)}
        onCompleted={() => {
          setStatutoryModalOpen(false);
          setActionAlert(null);
          setActionAlertCode(null);
          showUndoToast({
            message: "법정 표시정보를 저장했어요. 다시 발행을 진행합니다.",
            variant: "success",
          });
          void handleQuickGenerate();
        }}
      />

      <ContextualMarketTrendsDrawer
        open={trendsDrawerOpen}
        onClose={() => setTrendsDrawerOpen(false)}
        contextHintText={address || currentItem?.title || ""}
        workspace="im"
        onInsertFact={handleInsertTrendToIm}
        onUndoLastInsert={drawerPrevSnapshot ? handleUndoDrawerTrendIm : null}
        lastInsertedLabel={lastDrawerInsertLabel}
      />
    </>
  );
}

export default function ImWorkspacePage() {
  return (
    <UndoToastProvider>
      <Suspense fallback={<div className="p-8 text-center text-[#475569]">IM 작업 공간 로딩 중...</div>}>
        <ImWorkspaceInner />
      </Suspense>
    </UndoToastProvider>
  );
}
