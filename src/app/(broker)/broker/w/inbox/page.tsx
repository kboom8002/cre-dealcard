"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Archive, Pencil, Trash2, TrendingUp } from "lucide-react";
import { ContextualMarketTrendsDrawer } from "@/components/workspace/ContextualMarketTrendsDrawer";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { EditorHeaderActionButton } from "@/components/workspace/list/WorkspaceList";
import {
  useEditorPreviewSync,
  type EditorUnitTarget,
} from "@/components/workspace/preview-sync/useEditorPreviewSync";
import { useListViewMode } from "@/components/workspace/list/useListViewMode";
import dynamic from "next/dynamic";
import { UndoToastProvider, useUndoToast } from "@/components/workspace/UndoConfirmToast";
import { ConfirmDeleteModal } from "@/components/workspace/ConfirmDeleteModal";

const ContactBulkImportModal = dynamic(
  () =>
    import("@/components/workspace/inbox/ContactBulkImportModal").then(
      (m) => m.ContactBulkImportModal,
    ),
  { ssr: false },
);
import {
  extractWorkspaceResponseUserId,
  normalizeWorkspaceUserId,
  purgeWorkspaceClientStorage,
  syncActiveBrokerSessionStorage,
  writeScopedWorkspaceJson,
} from "@/lib/workspace/storage-namespace";
import { copyText } from "@/lib/ux/clipboard";
import {
  ALIMTALK_EARLY_ACCESS_NOTICE,
  INBOX_LEGACY_STORAGE_KEYS,
  INBOX_STORAGE_KEY_PREFIX,
  type BrokerInventoryDeal,
  type InboxClientRole,
  type InboxDispatchHistoryItem,
  type InboxEditorTabType,
  type InboxEmailDeliveryStatus,
  type InboxFilterType,
  type InboxThreadItem,
  type InboxTransactionalBasis,
  type InboxWorkspacePageProps,
  type KakaoOutreachPresetKind,
  type RecipientEvent,
  buildKakaoOutreachPreset,
  buildKakaoPresetDraftBody,
  buildRecommendedDealOutreach,
  groupAnonymousInboxThreads,
  isAnonymousViewerThread,
  isInboxTodoPendingThread,
  isPriorityHotThread,
  matchesInboxThreadFilter,
  normalizeServerThread,
  parseBudgetManwonValue,
  parseFilterParam,
  parsePreferredRegionsList,
  pickDefaultInboxThreadId,
  rankMatchingInventoryDeals,
  sanitizeClientPhone,
  summarizeBuildingInboxScope,
} from "./_components/inbox-types";
import { InboxListColumn } from "./_components/InboxListColumn";
import {
  buildBrokerActionQueue,
  sortThreadsByActionQueue,
  type BrokerActionQueueItem,
} from "@/domain/inbox/action-queue";
import {
  InboxEditorColumn,
  evaluatePendingGateEligibility,
} from "./_components/InboxEditorColumn";
import type { InboxAlimtalkTemplateId } from "./_components/InboxPreviewColumn";
import {
  InboxEditClientModal,
  InboxNewClientModal,
  type InboxClientFormValues,
} from "./_components/InboxClientModals";

export type {
  InboxFilterType,
  InboxEditorTabType,
  InboxClientRole,
  InboxEmailDeliveryStatus,
  InboxDispatchHistoryItem,
  RecipientEvent,
  InboxThreadItem,
  BrokerInventoryDeal,
  InboxWorkspacePageProps,
};
export { normalizeServerThread };

function buildCustomClientIdentityKey(item: {
  id: string;
  clientName: string;
  clientPhone: string;
  clientEmail?: string;
}): string {
  const nameLower = item.clientName.trim().toLowerCase();
  const phoneDigits = item.clientPhone.replace(/\D/g, "");
  const emailNorm = (item.clientEmail || "").trim().toLowerCase();
  const rowId = item.id.replace(/^(?:custom[-_]|cli-)/, "") || item.id;
  return phoneDigits
    ? `${nameLower}::p:${phoneDigits}`
    : emailNorm
      ? `${nameLower}::e:${emailNorm}`
      : `${nameLower}::id:${rowId}`;
}

const INITIAL_CLIENT_FORM: InboxClientFormValues = {
  name: "",
  phone: "",
  email: "",
  company: "",
  basis: "",
  grade: "VIP",
  role: "buyer",
  buildingTitle: "",
  budget: "",
  region: "",
  freeMemo: "",
  newsletterOptIn: false,
};

function matchesThreadQueryAlias(t: InboxThreadItem, target: string): boolean {
  const clean = target.trim();
  if (!clean) return false;
  if (t.id === clean) return true;
  if (t.crmClientId && t.crmClientId === clean) return true;
  const strippedTarget = clean.replace(/^(?:custom[-_]|cli-|srv-|sub_)/, "");
  const strippedId = t.id.replace(/^(?:custom[-_]|cli-|srv-|sub_)/, "");
  if (strippedTarget && strippedId === strippedTarget) return true;
  if (strippedTarget && t.crmClientId && t.crmClientId === strippedTarget) return true;
  if (clean === `custom_${strippedId}` || clean === `cli-${strippedId}`) return true;
  return false;
}

function filterThreadsByEditionContext(
  list: ReadonlyArray<InboxThreadItem>,
  editionCtx: { id?: string; label?: string } | null
): InboxThreadItem[] {
  if (!editionCtx || (!editionCtx.id && !editionCtx.label)) {
    return [...list];
  }
  const edId = (editionCtx.id || "").trim().toLowerCase();
  const edLbl = (editionCtx.label || "").trim().toLowerCase();
  return list.filter((t) =>
    t.events.some((ev) => {
      const isMagEvent =
        ev.sourceEventType === "magazine_view" ||
        ev.sourceEventType === "magazine_section_view" ||
        ev.sourceEventType === "magazine_to_im_click" ||
        Boolean(ev.editionId);
      if (!isMagEvent && !edId) return false;
      if (edId) {
        const evEdId = (ev.editionId || "").trim().toLowerCase();
        if (evEdId) return evEdId === edId;
        return isMagEvent && (ev.description || "").toLowerCase().includes(edId);
      }
      return (
        Boolean(edLbl) &&
        isMagEvent &&
        (ev.description || "").toLowerCase().includes(edLbl)
      );
    })
  );
}

function buildInboxQueryParams(state: {
  filter?: InboxFilterType | null;
  buildingId?: string;
  buildingLabel?: string;
  intent?: "inquiries" | "reactions" | "";
  preserveIntentParam?: boolean;
  edition?: { id?: string; label?: string } | null;
  threadId?: string;
  searchQuery?: string;
  hotOnly?: boolean;
  includeArchived?: boolean;
}): URLSearchParams {
  const params = new URLSearchParams();
  if (state.filter) {
    params.set("filter", state.filter === "views" ? "viewing" : state.filter);
  }
  const cleanBld = (state.buildingId || "").trim();
  if (cleanBld) {
    params.set("buildingId", cleanBld);
    if (state.buildingLabel?.trim()) {
      params.set("buildingLabel", state.buildingLabel.trim());
    }
    if (state.intent === "inquiries" || (state.preserveIntentParam && state.intent)) {
      params.set("intent", state.intent);
    }
  }
  const cleanEdId = (state.edition?.id || "").trim();
  const cleanEdLbl = (state.edition?.label || "").trim();
  if (cleanEdId) params.set("editionId", cleanEdId);
  if (cleanEdLbl) params.set("editionLabel", cleanEdLbl);
  const cleanThread = (state.threadId || "").trim();
  if (cleanThread) params.set("thread", cleanThread);
  const cleanQ = (state.searchQuery || "").trim();
  if (cleanQ) params.set("q", cleanQ);
  if (state.hotOnly) params.set("hot", "1");
  if (state.includeArchived) params.set("includeArchived", "1");
  return params;
}

interface PendingAiCandidate {
  headline: string;
  brief: string;
  baseHeadline: string;
  baseBrief: string;
  requestId: number;
}

interface FailedNotePayload {
  note: string;
  callbackAt: string;
  callbackAction: "call" | "tour" | "send_material" | "";
  idempotencyKey: string;
}

interface ThreadDraft {
  callNote: string;
  callbackAt: string;
  callbackAction: "call" | "tour" | "send_material" | "";
  kakaoHeadline: string;
  kakaoBrief: string;
  outboundEmail: string;
  outboundBasis: "" | InboxTransactionalBasis;
  outboundAssetKind: "im" | "dealcard" | "magazine";
  kakaoPresetKind: KakaoOutreachPresetKind;
  copiedBundlePreview: string | null;
  copyBundleFailed: boolean;
  lastBundleShareUrl: string;
  lastIssuedUrl: string;
  pendingAiCandidate: PendingAiCandidate | null;
  aiReplyHistory: string[];
  noteSaveFailure: string | null;
  aiReplyError: string | null;
  inlineError: string | null;
  lastFailedNotePayload: FailedNotePayload | null;
}

function buildDefaultThreadDraft(thread: InboxThreadItem): ThreadDraft {
  const safeClientGreetingName =
    !thread.clientName?.trim() ||
    /^(?:익명\s*열람객|미확인\s*열람객|열람객)$/i.test(thread.clientName.trim())
      ? "고객"
      : thread.clientName.trim();
  return {
    callNote: "",
    callbackAt: "",
    callbackAction: "",
    kakaoHeadline: `[${thread.buildingTitle}] 상세 자료 안내`,
    kakaoBrief: `${safeClientGreetingName}님, 관심 가져주신 [${thread.buildingTitle}] 자료와 임대 현황을 보내드립니다. 살펴보시면서 궁금하신 점은 편하게 말씀해 주세요.`,
    outboundEmail: thread.clientEmail || "",
    outboundBasis: thread.transactionalBasis || "",
    outboundAssetKind: !thread.buildingId
      ? "magazine"
      : thread.hasIm === false
      ? "dealcard"
      : "im",
    kakaoPresetKind: "intro",
    copiedBundlePreview: null,
    copyBundleFailed: false,
    lastBundleShareUrl: "",
    lastIssuedUrl: "",
    pendingAiCandidate: null,
    aiReplyHistory: [],
    noteSaveFailure: null,
    aiReplyError: null,
    inlineError: null,
    lastFailedNotePayload: null,
  };
}

function InboxWorkspaceInner({ initialThreads = [] }: InboxWorkspacePageProps) {
  const router = useRouter();
  const pathname = usePathname() || "/broker/w/inbox";
  const searchParams = useSearchParams();
  const { showUndoToast } = useUndoToast();

  const [threads, setThreads] = useState<InboxThreadItem[]>(() =>
    groupAnonymousInboxThreads(initialThreads.map(normalizeServerThread))
  );
  const [inventory, setInventory] = useState<BrokerInventoryDeal[]>([]);
  const initUrlFilter = parseFilterParam(searchParams.get("filter"));
  const urlBuildingId = searchParams.get("buildingId")?.trim() || "";
  const urlBuildingLabel = searchParams.get("buildingLabel")?.trim() || "";
  const rawUrlIntent = searchParams.get("intent")?.trim().toLowerCase() || "";
  const urlIntent: "inquiries" | "reactions" =
    rawUrlIntent === "inquiries" ? "inquiries" : "reactions";
  const urlEditionId = searchParams.get("editionId")?.trim() || "";
  const urlEditionLabel = searchParams.get("editionLabel")?.trim() || "";
  const initUrlThreadParam =
    searchParams.get("thread") ||
    searchParams.get("threadId") ||
    searchParams.get("id") ||
    searchParams.get("clientId") ||
    "";
  const initUrlQuery = searchParams.get("q")?.trim() || "";
  const initUrlHot = searchParams.get("hot") === "1";

  const [activeFilter, setActiveFilter] = useState<InboxFilterType>(() => {
    if (initUrlFilter) return initUrlFilter;
    if (urlEditionId || urlEditionLabel) return "newsletter";
    const initGrouped = groupAnonymousInboxThreads(
      initialThreads.map(normalizeServerThread)
    );
    if (
      initGrouped.length > 0 &&
      !initGrouped.some((t) => matchesInboxThreadFilter(t, "registered", ""))
    ) {
      return "all";
    }
    return "registered";
  });
  const [hotOnly, setHotOnly] = useState<boolean>(() => initUrlHot);
  const [buildingFilterId, setBuildingFilterId] = useState<string>(() => urlBuildingId);
  const [buildingIntent, setBuildingIntent] = useState<"inquiries" | "reactions">(
    () => urlIntent
  );
  const [buildingScopeViewMode, setBuildingScopeViewMode] = useState<
    "inquiries" | "anonymous" | "all"
  >(() => (urlBuildingId && urlIntent === "inquiries" ? "inquiries" : "all"));
  const [editionFilter, setEditionFilter] = useState<{
    id: string;
    label: string;
  } | null>(() =>
    urlEditionId || urlEditionLabel
      ? { id: urlEditionId, label: urlEditionLabel }
      : null
  );
  const activeEditionContext = editionFilter;
  const [newClientDialogTitle, setNewClientDialogTitle] = useState<string>("신규 고객 등록");
  const [isAnonConversionModal, setIsAnonConversionModal] = useState<boolean>(false);
  const [includeArchived, setIncludeArchived] = useState<boolean>(
    () => searchParams.get("includeArchived") === "1"
  );
  const [searchQuery, setSearchQuery] = useState<string>(() => initUrlQuery);
  const [awaitingExplicitSelection, setAwaitingExplicitSelection] = useState<boolean>(
    () =>
      initUrlFilter === "all" &&
      !initUrlThreadParam &&
      !urlBuildingId &&
      !urlEditionId &&
      !urlEditionLabel
  );
  const [permissionBlockedByThreadId, setPermissionBlockedByThreadId] = useState<
    Record<string, boolean>
  >({});
  const [pinnedApprovedThreadId, setPinnedApprovedThreadId] = useState<string>("");
  const [selectedId, setSelectedId] = useState<string>(() => {
    if (
      initUrlFilter === "all" &&
      !initUrlThreadParam &&
      !urlBuildingId &&
      !urlEditionId &&
      !urlEditionLabel
    ) {
      return "";
    }
    const initGrouped = groupAnonymousInboxThreads(
      initialThreads.map(normalizeServerThread)
    );
    if (initUrlThreadParam) {
      const pool = urlBuildingId
        ? initGrouped.filter(
            (t) => Boolean(t.buildingId) && t.buildingId.trim() === urlBuildingId
          )
        : initGrouped;
      const matched = pool.find((t) => matchesThreadQueryAlias(t, initUrlThreadParam));
      if (matched) return matched.id;
    }
    if (urlBuildingId) {
      const summary = summarizeBuildingInboxScope(initGrouped, {
        buildingId: urlBuildingId,
        includeArchived: searchParams.get("includeArchived") === "1",
      });
      const pool =
        urlIntent === "inquiries" ? summary.inquiryThreads : summary.scopedThreads;
      return pickDefaultInboxThreadId(pool);
    }
    if (urlEditionId || urlEditionLabel) {
      const edBase = initGrouped.filter(
        (t) =>
          !t.isArchived &&
          matchesInboxThreadFilter(t, initUrlFilter ?? "newsletter", initUrlQuery) &&
          (!initUrlHot || isPriorityHotThread(t))
      );
      const edReaders = filterThreadsByEditionContext(edBase, {
        id: urlEditionId,
        label: urlEditionLabel,
      });
      return pickDefaultInboxThreadId(edReaders);
    }
    if (initUrlFilter || initUrlQuery || initUrlHot) {
      const pool = initGrouped.filter(
        (t) =>
          !t.isArchived &&
          matchesInboxThreadFilter(t, initUrlFilter ?? "all", initUrlQuery) &&
          (!initUrlHot || isPriorityHotThread(t))
      );
      return pickDefaultInboxThreadId(pool);
    }
    return pickDefaultInboxThreadId(initGrouped);
  });
  const [mobileStayOnList, setMobileStayOnList] = useState<boolean>(true);
  const [callNote, setCallNote] = useState("");
  const [callbackAt, setCallbackAt] = useState("");
  const [callbackAction, setCallbackAction] = useState<"call" | "tour" | "send_material" | "">("");
  const [kakaoHeadline, setKakaoHeadline] = useState("");
  const [kakaoBrief, setKakaoBrief] = useState("");
  const [inlineActionError, setInlineActionError] = useState<string | null>(null);
  const [globalInlineError, setGlobalInlineError] = useState<string | null>(null);
  const [noteSaveFailure, setNoteSaveFailure] = useState<string | null>(null);
  const [aiReplyError, setAiReplyError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState<boolean>(
    () => initialThreads.length === 0
  );
  const [aiLoadingThreadIds, setAiLoadingThreadIds] = useState<Record<string, boolean>>({});
  const [aiReplyHistory, setAiReplyHistory] = useState<string[]>([]);
  const [pendingAiCandidate, setPendingAiCandidate] = useState<PendingAiCandidate | null>(null);

  // Column 3 sheets & inline governance states
  const [confirmLockOpen, setConfirmLockOpen] = useState(false);
  const [lockEntireBuilding, setLockEntireBuilding] = useState(false);
  const [correctionNoticeOpen, setCorrectionNoticeOpen] = useState(false);
  const [correctionNoticeText, setCorrectionNoticeText] = useState("");

  // Modals: Bulk Import, New Client, Edit Client, Confirm Delete
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [trendsDrawerOpen, setTrendsDrawerOpen] = useState(false);
  const [showNewClientModal, setShowNewClientModal] = useState(false);
  const [newClientForm, setNewClientForm] =
    useState<InboxClientFormValues>(INITIAL_CLIENT_FORM);
  const [editingClientOpen, setEditingClientOpen] = useState(false);
  const [editClientForm, setEditClientForm] = useState<
    Omit<InboxClientFormValues, "newsletterOptIn">
  >(() => {
    const { newsletterOptIn, ...rest } = INITIAL_CLIENT_FORM;
    void newsletterOptIn;
    return rest;
  });
  const [pendingDeleteClient, setPendingDeleteClient] =
    useState<InboxThreadItem | null>(null);

  // Outbound channel tier & message delivery controls
  const [subscriptionTier, setSubscriptionTier] = useState<"free" | "pro" | "premium">(
    "free"
  );
  const [outboundEmail, setOutboundEmail] = useState("");
  const [outboundBasis, setOutboundBasis] = useState<"" | InboxTransactionalBasis>("");
  const [outboundAssetKind, setOutboundAssetKind] = useState<
    "im" | "dealcard" | "magazine"
  >("im");
  const [alimtalkTemplateId, setAlimtalkTemplateId] =
    useState<InboxAlimtalkTemplateId>("TPL_INBOX_IM_APPROVED");
  const [showAlimtalkUpgradeSheet, setShowAlimtalkUpgradeSheet] = useState(false);
  const [kakaoPresetKind, setKakaoPresetKind] =
    useState<KakaoOutreachPresetKind>("intro");
  const [copiedBundlePreview, setCopiedBundlePreview] = useState<string | null>(null);
  const [copyBundleFailed, setCopyBundleFailed] = useState<boolean>(false);
  const [lastBundleShareUrl, setLastBundleShareUrl] = useState<string>("");
  const [lastIssuedUrl, setLastIssuedUrl] = useState<{ threadId: string; url: string } | null>(null);

  const [currentBrokerId, setCurrentBrokerId] = useState<string>("");
  const activeBrokerUidRef = useRef<string>("");
  const listFetchSeqRef = useRef<number>(0);
  const [clientOffset, setClientOffset] = useState<number>(0);
  const [hasMoreClients, setHasMoreClients] = useState<boolean>(false);
  const [totalClientsCount, setTotalClientsCount] = useState<number | null>(null);
  const [loadingMoreClients, setLoadingMoreClients] = useState<boolean>(false);
  const [busyByThreadId, setBusyByThreadId] = useState<Record<string, string>>({});
  const busyLockByThreadRef = useRef<Record<string, boolean>>({});
  const anonConversionSourceRef = useRef<{
    threadId: string;
    buildingId: string;
    buildingTitle?: string;
    hasIm?: boolean;
  } | null>(null);
  const threadDraftsRef = useRef<Record<string, ThreadDraft>>({});
  const aiReplySeqRef = useRef<number>(0);
  const latestAiReqByThreadRef = useRef<Record<string, number>>({});
  const lastSyncedQueryKeyRef = useRef<string | null>(null);
  const lastPushedQueryKeyRef = useRef<string | null>(null);
  const lastSyncedFilterParamRef = useRef<string | null>(searchParams.get("filter"));
  const lastObservedUrlSearchRef = useRef<string>(searchParams.toString());
  const lastAppliedUrlSearchRef = useRef<string>(searchParams.toString());
  const userExplicitFilterRef = useRef<InboxFilterType | null>(initUrlFilter);
  const awaitingExplicitSelectionRef = useRef<boolean>(awaitingExplicitSelection);
  const pendingUrlThreadTargetRef = useRef<string>(
    selectedId ? "" : initUrlThreadParam
  );
  const buildingFilterIdRef = useRef<string>(buildingFilterId);
  const buildingIntentRef = useRef<"inquiries" | "reactions">(buildingIntent);
  const editionFilterRef = useRef<{ id: string; label: string } | null>(editionFilter);
  useEffect(() => {
    awaitingExplicitSelectionRef.current = awaitingExplicitSelection;
    buildingFilterIdRef.current = buildingFilterId;
    buildingIntentRef.current = buildingIntent;
    editionFilterRef.current = editionFilter;
  }, [awaitingExplicitSelection, buildingFilterId, buildingIntent, editionFilter]);

  const commitInboxUrl = useCallback(
    (nextParams: URLSearchParams) => {
      const qs = nextParams.toString();
      const rawFilterVal = nextParams.get("filter");
      const rawTargetVal =
        nextParams.get("thread") ||
        nextParams.get("buildingId") ||
        "";
      const rawIntentVal = nextParams.get("intent")?.trim().toLowerCase() || "";
      lastAppliedUrlSearchRef.current = qs;
      lastSyncedFilterParamRef.current = rawFilterVal;
      lastPushedQueryKeyRef.current = `${rawTargetVal}::${rawIntentVal}::${rawFilterVal || ""}`;
      const targetHref = qs ? `${pathname}?${qs}` : pathname;
      try {
        router?.replace?.(targetHref, { scroll: false });
      } catch {
        // ignore router errors in isolated test harnesses
      }
    },
    [pathname, router]
  );

  const purgeInboxLocalStorage = useCallback(() => {
    try {
      purgeWorkspaceClientStorage();
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith("credeal-w-inbox-")) {
          keysToRemove.push(k);
        }
      }
      for (const k of [...INBOX_LEGACY_STORAGE_KEYS, ...keysToRemove]) {
        window.localStorage.removeItem(k);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const persistThreads = useCallback(
    (next: InboxThreadItem[], brokerIdOverride?: string) => {
      const uid = normalizeWorkspaceUserId(brokerIdOverride ?? currentBrokerId);
      if (!uid) return;
      writeScopedWorkspaceJson(INBOX_STORAGE_KEY_PREFIX, uid, next);
    },
    [currentBrokerId]
  );

  // Explicit thread selection helper — updates selection, locks query sync ref, and updates URL (INBOX-01 / PT-201 / W05 / UX-11)
  const selectThread = (nextId: string, nextFilterOverride?: InboxFilterType) => {
    if (!nextId) return;
    pendingUrlThreadTargetRef.current = "";
    awaitingExplicitSelectionRef.current = false;
    setAwaitingExplicitSelection(false);
    if (nextFilterOverride) {
      userExplicitFilterRef.current = nextFilterOverride;
    }

    const effectiveFilter = nextFilterOverride ?? parseFilterParam(searchParams.get("filter"));
    const preserveIntent = Boolean(searchParams.get("intent"));
    const nextParams = buildInboxQueryParams({
      filter: effectiveFilter,
      buildingId: buildingFilterId,
      buildingLabel: urlBuildingLabel,
      intent: buildingIntent,
      preserveIntentParam: preserveIntent,
      edition: editionFilter,
      threadId: nextId,
      searchQuery,
      hotOnly,
      includeArchived,
    });

    setSelectedId(nextId);
    setMobileStayOnList(false);
    commitInboxUrl(nextParams);
  };

  const getScopedPoolForSelection = useCallback(
    (
      list: InboxThreadItem[],
      filterVal: InboxFilterType,
      queryVal: string,
      hotVal: boolean,
      editionOverride?: { id?: string; label?: string } | null,
      buildingIdOverride?: string
    ): InboxThreadItem[] => {
      const effectiveBldId =
        buildingIdOverride !== undefined ? buildingIdOverride : buildingFilterId;
      if (effectiveBldId) {
        const summary = summarizeBuildingInboxScope(list, {
          buildingId: effectiveBldId,
          includeArchived,
        });
        const scopedBase =
          buildingScopeViewMode === "inquiries"
            ? summary.inquiryThreads
            : buildingScopeViewMode === "anonymous"
            ? summary.anonymousThreads
            : summary.scopedThreads;
        return queryVal.trim()
          ? scopedBase.filter((t) => matchesInboxThreadFilter(t, "all", queryVal))
          : scopedBase;
      }
      const base = list.filter(
        (t) =>
          !t.isArchived &&
          matchesInboxThreadFilter(t, filterVal, queryVal) &&
          (!hotVal || isPriorityHotThread(t))
      );
      const effectiveEd =
        editionOverride !== undefined ? editionOverride : editionFilter;
      if (effectiveEd && (effectiveEd.id || effectiveEd.label)) {
        return filterThreadsByEditionContext(base, effectiveEd);
      }
      return base;
    },
    [buildingFilterId, buildingScopeViewMode, includeArchived, editionFilter]
  );

  const handleSearchChange = (nextQuery: string) => {
    pendingUrlThreadTargetRef.current = "";
    setSearchQuery(nextQuery);
    const nextFiltered = getScopedPoolForSelection(threads, activeFilter, nextQuery, hotOnly);
    let nextSelected = selectedId;
    if (awaitingExplicitSelectionRef.current) {
      nextSelected = "";
    } else if (!nextFiltered.some((t) => t.id === selectedId)) {
      nextSelected = nextFiltered[0]?.id || "";
      setSelectedId(nextSelected);
    }
    const nextParams = buildInboxQueryParams({
      filter: userExplicitFilterRef.current ?? parseFilterParam(searchParams.get("filter")),
      buildingId: buildingFilterId,
      buildingLabel: urlBuildingLabel,
      intent: buildingIntent,
      preserveIntentParam: Boolean(searchParams.get("intent")),
      edition: editionFilter,
      threadId: searchParams.get("thread") ? nextSelected : "",
      searchQuery: nextQuery,
      hotOnly,
      includeArchived,
    });
    commitInboxUrl(nextParams);
  };

  const handleFilterChange = (nextFilter: InboxFilterType) => {
    pendingUrlThreadTargetRef.current = "";
    userExplicitFilterRef.current = nextFilter;
    awaitingExplicitSelectionRef.current = false;
    setAwaitingExplicitSelection(false);
    buildingFilterIdRef.current = "";
    setBuildingFilterId("");
    setBuildingScopeViewMode("all");
    const nextEdition = nextFilter === "newsletter" ? editionFilter : null;
    if (nextFilter !== "newsletter") {
      editionFilterRef.current = null;
      setEditionFilter(null);
    }
    setActiveFilter(nextFilter);
    const nextFiltered = getScopedPoolForSelection(
      threads,
      nextFilter,
      searchQuery,
      hotOnly,
      nextEdition,
      ""
    );
    const nextSelected = nextFiltered.some((t) => t.id === selectedId)
      ? selectedId
      : nextFiltered[0]?.id || "";
    if (nextSelected !== selectedId) {
      setSelectedId(nextSelected);
    }
    const nextParams = buildInboxQueryParams({
      filter: nextFilter,
      edition: nextEdition,
      searchQuery,
      hotOnly,
      includeArchived,
    });
    commitInboxUrl(nextParams);
  };

  const handleToggleHotOnly = () => {
    pendingUrlThreadTargetRef.current = "";
    setHotOnly((prev) => {
      const nextHot = !prev;
      const nextFiltered = getScopedPoolForSelection(
        threads,
        activeFilter,
        searchQuery,
        nextHot
      );
      let nextSelected = selectedId;
      if (awaitingExplicitSelectionRef.current) {
        nextSelected = "";
      } else if (!nextFiltered.some((t) => t.id === selectedId)) {
        nextSelected = nextFiltered[0]?.id || "";
        setSelectedId(nextSelected);
      }
      const nextParams = buildInboxQueryParams({
        filter: userExplicitFilterRef.current ?? parseFilterParam(searchParams.get("filter")),
        buildingId: buildingFilterId,
        buildingLabel: urlBuildingLabel,
        intent: buildingIntent,
        preserveIntentParam: Boolean(searchParams.get("intent")),
        edition: editionFilter,
        threadId: searchParams.get("thread") ? nextSelected : "",
        searchQuery,
        hotOnly: nextHot,
        includeArchived,
      });
      commitInboxUrl(nextParams);
      return nextHot;
    });
  };

  const persistThreadsRef = useRef(persistThreads);
  const searchParamsRef = useRef(searchParams);
  const initialThreadsLenRef = useRef(initialThreads.length);
  useEffect(() => {
    persistThreadsRef.current = persistThreads;
    searchParamsRef.current = searchParams;
    initialThreadsLenRef.current = initialThreads.length;
  }, [persistThreads, searchParams, initialThreads.length]);

  const refreshInboxFromServer = useCallback(
    async (opts?: {
      switchToAllOnImport?: boolean;
      offset?: number;
      append?: boolean;
      includeArchivedOverride?: boolean;
    }) => {
      const reqSeq = ++listFetchSeqRef.current;
      try {
        const reqOffset = typeof opts?.offset === "number" && opts.offset > 0 ? Math.trunc(opts.offset) : 0;
        const incArchived =
          typeof opts?.includeArchivedOverride === "boolean"
            ? opts.includeArchivedOverride
            : includeArchived;
        const res = await fetch(
          `/api/broker/inbox?workspace=1&clientOffset=${reqOffset}&clientPageSize=50${
            incArchived ? "&includeArchived=1" : ""
          }`
        );
        if (reqSeq !== listFetchSeqRef.current) {
          return;
        }
        if (res.status === 401 || res.status === 403) {
          setLoadError(null);
          purgeInboxLocalStorage();
          activeBrokerUidRef.current = "";
          threadDraftsRef.current = {};
          setPendingDeleteClient(null);
          setEditingClientOpen(false);
          setCurrentBrokerId("");
          setThreads([]);
          setSelectedId("");
          setHasMoreClients(false);
          return;
        }
        if (!res.ok) {
          setLoadError("고객 소통 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
          return;
        }
        const data = await res.json().catch(() => null);
        if (reqSeq !== listFetchSeqRef.current) {
          return;
        }
        if (!data) {
          setLoadError("고객 소통 응답을 처리하지 못했습니다. 다시 시도해 주세요.");
          return;
        }
        setLoadError(null);

        if (data.pagination && typeof data.pagination === "object") {
          setHasMoreClients(Boolean(data.pagination.hasMoreClients));
          setClientOffset(reqOffset);
          if (typeof data.pagination.totalClients === "number") {
            setTotalClientsCount(data.pagination.totalClients);
          }
        } else if (!opts?.append) {
          setHasMoreClients(false);
          setClientOffset(0);
        }

        const resolvedUid =
          extractWorkspaceResponseUserId(data) ||
          (typeof data.viewerBrokerId === "string" && data.viewerBrokerId.trim()) ||
          "";
        const accountSwitched = Boolean(
          activeBrokerUidRef.current &&
            resolvedUid &&
            activeBrokerUidRef.current !== resolvedUid
        );
        if (resolvedUid) {
          syncActiveBrokerSessionStorage(resolvedUid);
          activeBrokerUidRef.current = resolvedUid;
          setCurrentBrokerId(resolvedUid);
        }
        if (accountSwitched) {
          threadDraftsRef.current = {};
          setPendingDeleteClient(null);
          setEditingClientOpen(false);
          setInlineActionError(null);
          setGlobalInlineError(null);
        }

        if (
          data.subscription?.tier === "pro" ||
          data.subscription?.tier === "premium" ||
          data.subscription?.tier === "free"
        ) {
          setSubscriptionTier(data.subscription.tier);
        } else if (data.subscription?.isPaid) {
          setSubscriptionTier("pro");
        }

        if (Array.isArray(data.inventory) && data.inventory.length > 0) {
          setInventory(data.inventory);
        }

        if (Array.isArray(data.threads)) {
          const serverThreads = data.threads.map(normalizeServerThread);
          const initLen = initialThreadsLenRef.current;
          setThreads((prev) => {
            if (serverThreads.length === 0) {
              if (!accountSwitched && (opts?.append || (prev.length > 0 && initLen > 0))) {
                return prev;
              }
              if (resolvedUid) {
                persistThreadsRef.current([], resolvedUid);
              }
              return [];
            }

            const baseList =
              !accountSwitched && (opts?.append || (initLen > 0 && !opts?.switchToAllOnImport))
                ? [...prev, ...serverThreads]
                : serverThreads;
            const byId = new Map<string, InboxThreadItem>();
            const seenCustomClientKeys = new Set<string>();
            for (const item of baseList) {
              if (!item?.id || byId.has(item.id)) continue;
              if (item.id.startsWith("custom_")) {
                const customKey = buildCustomClientIdentityKey(item);
                if (seenCustomClientKeys.has(customKey)) continue;
                seenCustomClientKeys.add(customKey);
              }
              byId.set(item.id, item);
            }
            const merged = Array.from(byId.values());
            const grouped = groupAnonymousInboxThreads(merged);
            if (resolvedUid) {
              persistThreadsRef.current(grouped, resolvedUid);
            }

            if (!opts?.append && (initLen === 0 || opts?.switchToAllOnImport) && grouped.length > 0) {
              const hasPriorityItems = grouped.some((t) =>
                matchesInboxThreadFilter(t, "registered", "")
              );
              const queryFilter = parseFilterParam(
                searchParamsRef.current.get("filter")
              );
              const effectiveExplicitFilter =
                userExplicitFilterRef.current ?? queryFilter;
              const activeBldId = buildingFilterIdRef.current;
              const activeIntent = buildingIntentRef.current;
              const activeEd = editionFilterRef.current;

              if (opts?.switchToAllOnImport) {
                userExplicitFilterRef.current = "all";
                setActiveFilter("all");
              } else if (!effectiveExplicitFilter && activeEd) {
                setActiveFilter("newsletter");
              } else if (!effectiveExplicitFilter && !hasPriorityItems) {
                setActiveFilter("all");
              } else if (!effectiveExplicitFilter && hasPriorityItems) {
                setActiveFilter("registered");
              }
              setSelectedId((curr) => {
                if (awaitingExplicitSelectionRef.current && !opts?.switchToAllOnImport) {
                  return "";
                }
                const deferredTarget = pendingUrlThreadTargetRef.current;
                if (deferredTarget) {
                  const urlPool = activeBldId
                    ? grouped.filter(
                        (t) => Boolean(t.buildingId) && t.buildingId.trim() === activeBldId
                      )
                    : grouped;
                  const urlMatch = urlPool.find((t) =>
                    matchesThreadQueryAlias(t, deferredTarget)
                  );
                  if (urlMatch) {
                    return urlMatch.id;
                  }
                }
                if (activeBldId) {
                  const summary = summarizeBuildingInboxScope(grouped, {
                    buildingId: activeBldId,
                    includeArchived: incArchived,
                  });
                  const scopedPool =
                    activeIntent === "inquiries"
                      ? summary.inquiryThreads
                      : summary.scopedThreads;
                  if (curr && scopedPool.some((t) => t.id === curr)) {
                    return curr;
                  }
                  return pickDefaultInboxThreadId(scopedPool);
                }
                if (activeEd && (activeEd.id || activeEd.label)) {
                  const edPool = filterThreadsByEditionContext(
                    grouped.filter(
                      (t) =>
                        !t.isArchived &&
                        matchesInboxThreadFilter(
                          t,
                          effectiveExplicitFilter ?? "newsletter",
                          ""
                        )
                    ),
                    activeEd
                  );
                  if (curr && edPool.some((t) => t.id === curr)) {
                    return curr;
                  }
                  return pickDefaultInboxThreadId(edPool);
                }
                if (curr && grouped.some((t) => t.id === curr)) {
                  const curThread = grouped.find((t) => t.id === curr);
                  if (
                    !effectiveExplicitFilter ||
                    (curThread &&
                      matchesInboxThreadFilter(curThread, effectiveExplicitFilter, ""))
                  ) {
                    return curr;
                  }
                }
                if (effectiveExplicitFilter) {
                  const queryMatch = grouped.find((t) =>
                    matchesInboxThreadFilter(t, effectiveExplicitFilter, "")
                  );
                  return queryMatch ? queryMatch.id : "";
                }
                return pickDefaultInboxThreadId(grouped);
              });
            }

            return grouped;
          });
        }
      } catch {
        if (reqSeq === listFetchSeqRef.current) {
          setLoadError("서버에 연결할 수 없어 고객 소통을 불러오지 못했습니다. 다시 시도해 주세요.");
        }
      } finally {
        if (reqSeq === listFetchSeqRef.current) {
          setInitialLoading(false);
        }
      }
    },
    [purgeInboxLocalStorage, includeArchived]
  );

  // Unified "고객·열람 전체 보기" handler shared by InboxListColumn & InboxEditorColumn (UX-11 C11-1, C11-2)
  const handleShowAllScope = useCallback(() => {
    const wasArchived = includeArchived;
    pendingUrlThreadTargetRef.current = "";
    userExplicitFilterRef.current = "all";
    awaitingExplicitSelectionRef.current = true;
    buildingFilterIdRef.current = "";
    editionFilterRef.current = null;

    setAwaitingExplicitSelection(true);
    setSelectedId("");
    setBuildingFilterId("");
    setBuildingIntent("reactions");
    setBuildingScopeViewMode("all");
    setEditionFilter(null);
    setSearchQuery("");
    setHotOnly(false);
    if (wasArchived) {
      setIncludeArchived(false);
    }
    setActiveFilter("all");

    const nextParams = buildInboxQueryParams({
      filter: "all",
    });
    commitInboxUrl(nextParams);

    if (wasArchived) {
      void refreshInboxFromServer({ includeArchivedOverride: false });
    }
  }, [commitInboxUrl, includeArchived, refreshInboxFromServer]);

  // "전체 구독 고객 보기" — clears ONLY edition restriction while preserving newsletter subscriber scope (UX-11 C11-3)
  const handleShowAllSubscribers = useCallback(() => {
    pendingUrlThreadTargetRef.current = "";
    userExplicitFilterRef.current = "newsletter";
    awaitingExplicitSelectionRef.current = true;
    editionFilterRef.current = null;

    setAwaitingExplicitSelection(true);
    setSelectedId("");
    setEditionFilter(null);
    setActiveFilter("newsletter");

    const nextParams = buildInboxQueryParams({
      filter: "newsletter",
      buildingId: buildingFilterId,
      buildingLabel: urlBuildingLabel,
      intent: buildingIntent,
      preserveIntentParam: Boolean(searchParams.get("intent")),
      edition: null,
      searchQuery,
      hotOnly,
      includeArchived,
    });
    commitInboxUrl(nextParams);
  }, [
    buildingFilterId,
    buildingIntent,
    commitInboxUrl,
    hotOnly,
    includeArchived,
    searchParams,
    searchQuery,
    urlBuildingLabel,
  ]);

  const handleClearBuildingContext = handleShowAllScope;
  const handleClearEditionContext = handleShowAllScope;

  const handleToggleIncludeArchived = useCallback(() => {
    setIncludeArchived((prev) => {
      const next = !prev;
      const nextParams = buildInboxQueryParams({
        filter: userExplicitFilterRef.current ?? parseFilterParam(searchParams.get("filter")),
        buildingId: buildingFilterId,
        buildingLabel: urlBuildingLabel,
        intent: buildingIntent,
        preserveIntentParam: Boolean(searchParams.get("intent")),
        edition: editionFilter,
        threadId: searchParams.get("thread") ? selectedId : "",
        searchQuery,
        hotOnly,
        includeArchived: next,
      });
      commitInboxUrl(nextParams);
      void refreshInboxFromServer({ includeArchivedOverride: next });
      return next;
    });
  }, [
    buildingFilterId,
    buildingIntent,
    commitInboxUrl,
    editionFilter,
    hotOnly,
    refreshInboxFromServer,
    searchParams,
    searchQuery,
    selectedId,
    urlBuildingLabel,
  ]);

  const handleLoadMoreClients = async () => {
    if (loadingMoreClients || !hasMoreClients) return;
    setLoadingMoreClients(true);
    try {
      await refreshInboxFromServer({
        offset: clientOffset + 50,
        append: true,
      });
    } finally {
      setLoadingMoreClients(false);
    }
  };

  // Clear legacy unscoped storage keys and fetch real server threads once on mount
  useEffect(() => {
    try {
      for (const legacyKey of INBOX_LEGACY_STORAGE_KEYS) {
        window.localStorage.removeItem(legacyKey);
      }
    } catch {
      // ignore
    }
    queueMicrotask(() => {
      void refreshInboxFromServer();
    });
  }, [refreshInboxFromServer]);

  // Save & restore Column 1 list scroll position per broker/filter across returns (R4-20)
  useEffect(() => {
    if (typeof document === "undefined" || typeof window === "undefined") return;
    const listCol = document.querySelector<HTMLElement>('[data-testid="workspace-col-list"]');
    if (!listCol) return;
    const scrollKey = `credeal-inbox-list-scroll-v1:${currentBrokerId || "anon"}:${activeFilter}`;
    if (!initialLoading && threads.length > 0) {
      try {
        const savedTop = Number(window.sessionStorage.getItem(scrollKey) || "0");
        if (Number.isFinite(savedTop) && savedTop > 0) {
          listCol.scrollTop = savedTop;
        }
      } catch {
        // ignore storage errors
      }
    }
    const onScroll = () => {
      try {
        window.sessionStorage.setItem(scrollKey, String(listCol.scrollTop));
      } catch {
        // ignore storage errors
      }
    };
    listCol.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      listCol.removeEventListener("scroll", onScroll);
    };
  }, [activeFilter, currentBrokerId, initialLoading, threads.length]);

  // Close client registration / edit modals on Escape key (IB-26)
  useEffect(() => {
    if (!showNewClientModal && !editingClientOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowNewClientModal(false);
        setEditingClientOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showNewClientModal, editingClientOpen]);

  // Unified external URL & browser Back/Forward (popstate) synchronizer (UX-11 C11-1, C11-2)
  const applyExternalUrlParams = useCallback(
    (params: URLSearchParams) => {
      const rawFilter = params.get("filter");
      const parsedFilter = parseFilterParam(rawFilter);
      const bIdParam = params.get("buildingId")?.trim() || "";
      const rawIntentParam = params.get("intent")?.trim().toLowerCase() || "";
      const nextIntent: "inquiries" | "reactions" =
        rawIntentParam === "inquiries" ? "inquiries" : "reactions";
      const edIdParam = params.get("editionId")?.trim() || "";
      const edLblParam = params.get("editionLabel")?.trim() || "";
      const nextEd =
        edIdParam || edLblParam ? { id: edIdParam, label: edLblParam } : null;
      const qParam = params.get("q")?.trim() || "";
      const hotParam = params.get("hot") === "1";
      const archParam = params.get("includeArchived") === "1";
      const threadParam =
        params.get("thread") ||
        params.get("threadId") ||
        params.get("id") ||
        params.get("clientId") ||
        "";

      let resolvedFilter: InboxFilterType;
      if (parsedFilter) {
        resolvedFilter = parsedFilter;
        userExplicitFilterRef.current = parsedFilter;
      } else if (nextEd) {
        resolvedFilter = "newsletter";
        userExplicitFilterRef.current = null;
      } else {
        userExplicitFilterRef.current = null;
        resolvedFilter =
          threads.length > 0 &&
          !threads.some((t) => matchesInboxThreadFilter(t, "registered", ""))
            ? "all"
            : "registered";
      }

      lastSyncedFilterParamRef.current = rawFilter;
      buildingFilterIdRef.current = bIdParam;
      buildingIntentRef.current = nextIntent;
      editionFilterRef.current = nextEd;

      setBuildingFilterId(bIdParam);
      setBuildingIntent(nextIntent);
      setBuildingScopeViewMode(
        bIdParam && nextIntent === "inquiries" ? "inquiries" : "all"
      );
      setEditionFilter(nextEd);
      setSearchQuery(qParam);
      setHotOnly(hotParam);
      setIncludeArchived(archParam);

      if (threadParam) {
        const pool = bIdParam
          ? threads.filter(
              (t) => Boolean(t.buildingId) && t.buildingId.trim() === bIdParam
            )
          : threads;
        const match = pool.find((t) => matchesThreadQueryAlias(t, threadParam));
        if (match) {
          pendingUrlThreadTargetRef.current = "";
          awaitingExplicitSelectionRef.current = false;
          setAwaitingExplicitSelection(false);
          if (!matchesInboxThreadFilter(match, resolvedFilter, "")) {
            resolvedFilter = "all";
            userExplicitFilterRef.current = "all";
          }
          setActiveFilter(resolvedFilter);
          setSelectedId(match.id);
          setMobileStayOnList(false);
          return;
        }
        pendingUrlThreadTargetRef.current = threadParam;
      } else {
        pendingUrlThreadTargetRef.current = "";
      }

      setActiveFilter(resolvedFilter);

      const isCleanShowAllEntry =
        parsedFilter === "all" && !threadParam && !bIdParam && !nextEd;
      if (isCleanShowAllEntry) {
        awaitingExplicitSelectionRef.current = true;
        setAwaitingExplicitSelection(true);
        setSelectedId("");
        return;
      }

      awaitingExplicitSelectionRef.current = false;
      setAwaitingExplicitSelection(false);

      if (bIdParam) {
        const summary = summarizeBuildingInboxScope(threads, {
          buildingId: bIdParam,
          includeArchived: archParam,
        });
        const scopedPool =
          nextIntent === "inquiries"
            ? summary.inquiryThreads
            : summary.scopedThreads;
        setSelectedId(pickDefaultInboxThreadId(scopedPool));
        return;
      }

      if (nextEd) {
        const edPool = filterThreadsByEditionContext(
          threads.filter(
            (t) =>
              !t.isArchived &&
              matchesInboxThreadFilter(t, resolvedFilter, qParam) &&
              (!hotParam || isPriorityHotThread(t))
          ),
          nextEd
        );
        setSelectedId(pickDefaultInboxThreadId(edPool));
        return;
      }

      const pool = threads.filter(
        (t) =>
          (!archParam ? !t.isArchived : t.isArchived === true) &&
          matchesInboxThreadFilter(t, archParam ? "all" : resolvedFilter, qParam) &&
          (!hotParam || isPriorityHotThread(t))
      );
      setSelectedId(pickDefaultInboxThreadId(pool));
    },
    [threads]
  );

  // Sync external URL query param changes ONCE per URL change without reverting UI commits
  useEffect(() => {
    const currentSearchStr = searchParams.toString();
    if (currentSearchStr === lastObservedUrlSearchRef.current) {
      return;
    }
    lastObservedUrlSearchRef.current = currentSearchStr;
    if (currentSearchStr === lastAppliedUrlSearchRef.current) {
      return;
    }
    lastAppliedUrlSearchRef.current = currentSearchStr;
    applyExternalUrlParams(new URLSearchParams(currentSearchStr));
  }, [searchParams, applyExternalUrlParams]);

  // Resolve deferred ?thread= target once async server threads arrive on initial load
  useEffect(() => {
    const deferredTarget = pendingUrlThreadTargetRef.current;
    if (!deferredTarget || threads.length === 0) return;
    const pool = buildingFilterId
      ? threads.filter(
          (t) => Boolean(t.buildingId) && t.buildingId.trim() === buildingFilterId
        )
      : threads;
    const match = pool.find((t) => matchesThreadQueryAlias(t, deferredTarget));
    if (!match) return;
    pendingUrlThreadTargetRef.current = "";
    awaitingExplicitSelectionRef.current = false;
    setAwaitingExplicitSelection(false);
    if (!matchesInboxThreadFilter(match, activeFilter, "")) {
      userExplicitFilterRef.current = "all";
      setActiveFilter("all");
    }
    setSelectedId(match.id);
    setMobileStayOnList(false);
  }, [threads, buildingFilterId, activeFilter]);

  // Listen to browser Back/Forward (popstate) so history entries stay 100% synced even outside Next router mock
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPopState = () => {
      const locSearch = (window.location?.search || "").replace(/^\?/, "");
      if (locSearch === lastAppliedUrlSearchRef.current) return;
      lastAppliedUrlSearchRef.current = locSearch;
      lastObservedUrlSearchRef.current = locSearch;
      applyExternalUrlParams(new URLSearchParams(locSearch));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [applyExternalUrlParams]);

  const pendingThreads = useMemo(
    () => threads.filter((t) => isInboxTodoPendingThread(t)),
    [threads]
  );
  const pendingCount = pendingThreads.length;
  const [viewMode, setViewMode] = useListViewMode();

  const actionQueue = useMemo(
    () => buildBrokerActionQueue({ threads }).filter((item) => !item.isAnonymous),
    [threads],
  );
  const actionQueueByThreadId = useMemo(() => {
    const map = new Map<string, BrokerActionQueueItem>();
    for (const item of actionQueue) {
      map.set(item.threadId, item);
    }
    return map;
  }, [actionQueue]);

  const { filteredThreads, activeBuildingContext, editionFallbackToSubscribers } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (includeArchived) {
      const archivedRows = threads.filter(
        (t) =>
          t.isArchived === true &&
          matchesInboxThreadFilter(t, "all", searchQuery)
      );
      return {
        filteredThreads: archivedRows,
        activeBuildingContext: null,
        editionFallbackToSubscribers: false,
      };
    }

    if (buildingFilterId) {
      const summary = summarizeBuildingInboxScope(threads, {
        buildingId: buildingFilterId,
        includeArchived,
      });
      const scopedBase =
        buildingScopeViewMode === "inquiries"
          ? summary.inquiryThreads
          : buildingScopeViewMode === "anonymous"
          ? summary.anonymousThreads
          : summary.scopedThreads;
      const narrowed = q
        ? scopedBase.filter((t) => matchesInboxThreadFilter(t, "all", searchQuery))
        : scopedBase;
      const fallbackLabel =
        summary.scopedThreads[0]?.buildingTitle ||
        inventory.find((d) => d.buildingId === buildingFilterId)?.title ||
        searchParams.get("buildingLabel")?.trim() ||
        "선택 매물";
      return {
        filteredThreads: narrowed,
        activeBuildingContext: {
          id: buildingFilterId,
          label: fallbackLabel,
          count:
            buildingScopeViewMode === "inquiries"
              ? summary.inquiryCount
              : summary.scopedThreads.length,
          intent: buildingIntent,
          viewMode: buildingScopeViewMode,
          inquiryCount: summary.inquiryCount,
          anonymousViewCount: summary.anonymousViewCount,
          registeredClientCount: summary.registeredClientCount,
          reachableContactCount: summary.reachableContactCount,
          isLoading: initialLoading || loadingMoreClients,
          isPartial: hasMoreClients,
        },
        editionFallbackToSubscribers: false,
      };
    }

    const base = threads.filter(
      (t) =>
        !t.isArchived &&
        (t.id === pinnedApprovedThreadId ||
          matchesInboxThreadFilter(t, activeFilter, searchQuery)) &&
        (!hotOnly || isPriorityHotThread(t) || t.id === pinnedApprovedThreadId)
    );

    if (activeEditionContext && (activeEditionContext.id || activeEditionContext.label)) {
      const verifiedReaders = filterThreadsByEditionContext(base, activeEditionContext);
      return {
        filteredThreads: verifiedReaders,
        activeBuildingContext: null,
        editionFallbackToSubscribers: false,
      };
    }

    if (activeFilter === "action_queue") {
      const queuedBase = sortThreadsByActionQueue(
        base.filter((t) => actionQueueByThreadId.has(t.id)),
        actionQueue,
      );
      return {
        filteredThreads: queuedBase,
        activeBuildingContext: null,
        editionFallbackToSubscribers: false,
      };
    }

    const sortedBase =
      activeFilter === "registered" || activeFilter === "all"
        ? sortThreadsByActionQueue(base, actionQueue)
        : base;

    return {
      filteredThreads: sortedBase,
      activeBuildingContext: null,
      editionFallbackToSubscribers: false,
    };
  }, [
    threads,
    activeFilter,
    searchQuery,
    hotOnly,
    buildingFilterId,
    buildingScopeViewMode,
    buildingIntent,
    initialLoading,
    loadingMoreClients,
    hasMoreClients,
    activeEditionContext,
    includeArchived,
    inventory,
    searchParams,
    actionQueue,
    actionQueueByThreadId,
  ]);

  const activeThread = useMemo(() => {
    if (threads.length === 0 || filteredThreads.length === 0) return null;
    if (awaitingExplicitSelection && !selectedId) return null;
    if (selectedId) {
      const inFiltered = filteredThreads.find((t) => t.id === selectedId);
      if (inFiltered) return inFiltered;
      if (!buildingFilterId && !activeEditionContext && !includeArchived) {
        const inAll = threads.find((t) => t.id === selectedId);
        if (inAll) return inAll;
      }
    }
    return filteredThreads[0] || null;
  }, [
    threads,
    filteredThreads,
    selectedId,
    awaitingExplicitSelection,
    buildingFilterId,
    activeEditionContext,
    includeArchived,
  ]);

  const inboxPreviewUnits = useMemo<Record<string, EditorUnitTarget<InboxEditorTabType>>>(
    () => ({
      "ib-unit-client": {
        unitId: "ib-unit-client",
        label: "고객 요약 정보",
        tab: "todo",
        editorSelector: '[data-testid="inbox-editor-client-header"]',
        focusSelector: '[data-testid="inbox-editor-client-header"]',
        onCustomActivate: () => {
          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent("workspace:focus-editor", {
                detail: { unitId: "ib-unit-client", label: "고객 요약 정보" },
              })
            );
          }
          if (typeof document === "undefined") return;
          const el = document.querySelector<HTMLElement>(
            '[data-testid="inbox-editor-client-header"]'
          );
          if (el) {
            if (typeof el.scrollIntoView === "function") {
              el.scrollIntoView({ behavior: "smooth", block: "center" });
            }
            el.focus?.({ preventScroll: true });
          }
        },
      },
      "ib-unit-todo": {
        unitId: "ib-unit-todo",
        label: "자료 발송",
        tab: "todo",
        editorSelector: '[data-testid="inbox-outbound-channel-bar"]',
        focusSelector: '[data-testid="inbox-outbound-channel-bar"]',
      },
      "ib-unit-message": {
        unitId: "ib-unit-message",
        label: "안내 메시지",
        tab: "message",
        editorSelector: '[data-testid="inbox-tab-panel-message"]',
        focusSelector: "#inbox-kakao-headline-input",
      },
      "ib-unit-history": {
        unitId: "ib-unit-history",
        label: "열람 및 상담 기록",
        tab: "history",
        editorSelector: '[data-testid="inbox-tab-panel-history"]',
        focusSelector: "#inbox-call-note-input",
        onCustomActivate: () => {
          if (typeof document === "undefined") return;
          const el = document.querySelector<HTMLElement>("#inbox-call-note-input");
          if (el && typeof el.scrollIntoView === "function") {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
          }
          el?.focus?.({ preventScroll: true });
        },
      },
    }),
    []
  );

  const {
    activeUnitId: activeInboxUnitId,
    focusEditorUnit: focusInboxEditorUnit,
  } = useEditorPreviewSync<InboxEditorTabType>({
    units: inboxPreviewUnits,
    onSelectTab: () => {
      setMobileStayOnList(false);
    },
  });

  const activeThreadSnapshotRef = useRef(activeThread);
  const callNoteRef = useRef(callNote);
  const kakaoHeadlineRef = useRef(kakaoHeadline);
  const kakaoBriefRef = useRef(kakaoBrief);
  useEffect(() => {
    activeThreadSnapshotRef.current = activeThread;
    callNoteRef.current = callNote;
    kakaoHeadlineRef.current = kakaoHeadline;
    kakaoBriefRef.current = kakaoBrief;
  });
  const activeThreadId = activeThread?.id ?? "";
  const activeAiReplyLoading = Boolean(activeThreadId && aiLoadingThreadIds[activeThreadId]);
  const busyAction = activeThreadId
    ? busyByThreadId[activeThreadId] ?? busyByThreadId["__global__"] ?? null
    : busyByThreadId["__global__"] ?? null;
  const effectiveInlineError = inlineActionError ?? globalInlineError;

  const patchThreadDraft = useCallback(
    (
      targetThreadId: string,
      fallbackThread: InboxThreadItem | null | undefined,
      patch: Partial<ThreadDraft>
    ) => {
      if (!targetThreadId) return;
      const existing =
        threadDraftsRef.current[targetThreadId] ??
        (fallbackThread ? buildDefaultThreadDraft(fallbackThread) : undefined);
      if (!existing) return;
      const nextDraft: ThreadDraft = { ...existing, ...patch };
      threadDraftsRef.current[targetThreadId] = nextDraft;

      if (activeThreadSnapshotRef.current?.id === targetThreadId) {
        if ("callNote" in patch) {
          callNoteRef.current = nextDraft.callNote;
          setCallNote(nextDraft.callNote);
        }
        if ("callbackAt" in patch) setCallbackAt(nextDraft.callbackAt);
        if ("callbackAction" in patch) setCallbackAction(nextDraft.callbackAction);
        if ("kakaoHeadline" in patch) {
          kakaoHeadlineRef.current = nextDraft.kakaoHeadline;
          setKakaoHeadline(nextDraft.kakaoHeadline);
        }
        if ("kakaoBrief" in patch) {
          kakaoBriefRef.current = nextDraft.kakaoBrief;
          setKakaoBrief(nextDraft.kakaoBrief);
        }
        if ("outboundEmail" in patch) setOutboundEmail(nextDraft.outboundEmail);
        if ("outboundBasis" in patch) setOutboundBasis(nextDraft.outboundBasis);
        if ("outboundAssetKind" in patch) setOutboundAssetKind(nextDraft.outboundAssetKind);
        if ("kakaoPresetKind" in patch) setKakaoPresetKind(nextDraft.kakaoPresetKind);
        if ("copiedBundlePreview" in patch) setCopiedBundlePreview(nextDraft.copiedBundlePreview);
        if ("copyBundleFailed" in patch) setCopyBundleFailed(nextDraft.copyBundleFailed);
        if ("lastBundleShareUrl" in patch) setLastBundleShareUrl(nextDraft.lastBundleShareUrl);
        if ("lastIssuedUrl" in patch) {
          setLastIssuedUrl(
            nextDraft.lastIssuedUrl
              ? { threadId: targetThreadId, url: nextDraft.lastIssuedUrl }
              : null
          );
        }
        if ("pendingAiCandidate" in patch) setPendingAiCandidate(nextDraft.pendingAiCandidate);
        if ("aiReplyHistory" in patch) setAiReplyHistory(nextDraft.aiReplyHistory);
        if ("noteSaveFailure" in patch) setNoteSaveFailure(nextDraft.noteSaveFailure);
        if ("aiReplyError" in patch) setAiReplyError(nextDraft.aiReplyError);
        if ("inlineError" in patch) setInlineActionError(nextDraft.inlineError);
      }
    },
    []
  );

  const patchActiveDraft = useCallback(
    (patch: Partial<ThreadDraft>) => {
      const current = activeThreadSnapshotRef.current;
      if (!current) return;
      patchThreadDraft(current.id, current, patch);
    },
    [patchThreadDraft]
  );

  const handleCallNoteDraftChange = useCallback(
    (next: string) => {
      callNoteRef.current = next;
      setCallNote(next);
      patchActiveDraft({ callNote: next });
    },
    [patchActiveDraft]
  );

  const handleCallbackAtDraftChange = useCallback(
    (next: string) => {
      setCallbackAt(next);
      patchActiveDraft({ callbackAt: next });
    },
    [patchActiveDraft]
  );

  const handleCallbackActionDraftChange = useCallback(
    (next: "call" | "tour" | "send_material" | "") => {
      setCallbackAction(next);
      patchActiveDraft({ callbackAction: next });
    },
    [patchActiveDraft]
  );

  const handleKakaoHeadlineDraftChange = useCallback(
    (next: string) => {
      kakaoHeadlineRef.current = next;
      setKakaoHeadline(next);
      patchActiveDraft({ kakaoHeadline: next });
    },
    [patchActiveDraft]
  );

  const handleKakaoBriefDraftChange = useCallback(
    (next: string) => {
      kakaoBriefRef.current = next;
      setKakaoBrief(next);
      patchActiveDraft({ kakaoBrief: next });
    },
    [patchActiveDraft]
  );

  const handleOutboundEmailDraftChange = useCallback(
    (next: string) => {
      setOutboundEmail(next);
      patchActiveDraft({ outboundEmail: next });
    },
    [patchActiveDraft]
  );

  const handleOutboundBasisDraftChange = useCallback(
    (next: "" | InboxTransactionalBasis) => {
      setOutboundBasis(next);
      patchActiveDraft({ outboundBasis: next });
    },
    [patchActiveDraft]
  );

  const handleOutboundAssetKindDraftChange = useCallback(
    (next: "im" | "dealcard" | "magazine") => {
      setOutboundAssetKind(next);
      patchActiveDraft({ outboundAssetKind: next });
    },
    [patchActiveDraft]
  );

  // Restore per-thread unsaved drafts when switching threads (INBOX-11 / W12)
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const current = activeThreadSnapshotRef.current;
      setConfirmLockOpen(false);
      setLockEntireBuilding(false);
      setCorrectionNoticeOpen(false);
      setCorrectionNoticeText("");
      setEditingClientOpen(false);
      setShowAlimtalkUpgradeSheet(false);
      if (!current) {
        setCallNote("");
        setCallbackAt("");
        setCallbackAction("");
        setOutboundEmail("");
        setOutboundBasis("");
        setCopiedBundlePreview(null);
        setCopyBundleFailed(false);
        setLastBundleShareUrl("");
        setLastIssuedUrl(null);
        setPendingAiCandidate(null);
        setAiReplyHistory([]);
        setNoteSaveFailure(null);
        setAiReplyError(null);
        setInlineActionError(null);
        return;
      }
      const saved =
        threadDraftsRef.current[current.id] ?? buildDefaultThreadDraft(current);
      threadDraftsRef.current[current.id] = saved;
      callNoteRef.current = saved.callNote;
      kakaoHeadlineRef.current = saved.kakaoHeadline;
      kakaoBriefRef.current = saved.kakaoBrief;
      setCallNote(saved.callNote);
      setCallbackAt(saved.callbackAt);
      setCallbackAction(saved.callbackAction);
      setOutboundEmail(saved.outboundEmail);
      setOutboundBasis(saved.outboundBasis);
      setOutboundAssetKind(saved.outboundAssetKind);
      setKakaoPresetKind(saved.kakaoPresetKind);
      setKakaoHeadline(saved.kakaoHeadline);
      setKakaoBrief(saved.kakaoBrief);
      setCopiedBundlePreview(saved.copiedBundlePreview);
      setCopyBundleFailed(saved.copyBundleFailed);
      setLastBundleShareUrl(saved.lastBundleShareUrl);
      setLastIssuedUrl(
        saved.lastIssuedUrl ? { threadId: current.id, url: saved.lastIssuedUrl } : null
      );
      setPendingAiCandidate(saved.pendingAiCandidate);
      setAiReplyHistory(saved.aiReplyHistory);
      setNoteSaveFailure(saved.noteSaveFailure);
      setAiReplyError(saved.aiReplyError);
      setInlineActionError(saved.inlineError);
    });
    return () => {
      cancelled = true;
    };
  }, [activeThreadId]);

  // Shared honest mutation helper — isolated per targetThread.id so A never blocks or overwrites B (W12)
  const postJsonHonest = async (
    actionKey: string,
    url: string,
    payload: Record<string, unknown>,
    fallbackError: string,
    targetThread?: InboxThreadItem | null
  ): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> => {
    const lockKey = targetThread?.id || "__global__";
    if (busyLockByThreadRef.current[lockKey]) {
      return { ok: false, error: "이전 요청을 처리 중입니다." };
    }
    busyLockByThreadRef.current[lockKey] = true;
    setBusyByThreadId((prev) => ({ ...prev, [lockKey]: actionKey }));
    if (targetThread?.id) {
      patchThreadDraft(targetThread.id, targetThread, { inlineError: null });
    } else {
      setGlobalInlineError(null);
    }
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.ok === false) {
        const errMsg =
          typeof json?.error === "string" && json.error.trim()
            ? json.error.trim()
            : typeof json?.error?.message === "string" && json.error.message.trim()
            ? json.error.message.trim()
            : `${fallbackError} (HTTP ${res.status})`;
        if (targetThread?.id) {
          patchThreadDraft(targetThread.id, targetThread, { inlineError: errMsg });
        } else {
          setGlobalInlineError(errMsg);
        }
        showUndoToast({ message: errMsg, variant: "destructive" });
        return { ok: false, error: errMsg };
      }
      return {
        ok: true,
        data: json && typeof json === "object" ? (json as Record<string, unknown>) : {},
      };
    } catch {
      if (targetThread?.id) {
        patchThreadDraft(targetThread.id, targetThread, { inlineError: fallbackError });
      } else {
        setGlobalInlineError(fallbackError);
      }
      showUndoToast({ message: fallbackError, variant: "destructive" });
      return { ok: false, error: fallbackError };
    } finally {
      delete busyLockByThreadRef.current[lockKey];
      setBusyByThreadId((prev) => {
        const next = { ...prev };
        delete next[lockKey];
        return next;
      });
    }
  };

  const handleCopyClientEmail = async (email: string) => {
    const clean = email.trim();
    if (!clean) return;
    const copied = await copyText(clean);
    showUndoToast({
      message: copied
        ? `이메일 주소(${clean})가 클립보드에 복사되었습니다.`
        : "이메일 주소 복사에 실패했습니다. 다시 시도해 주세요.",
      variant: copied ? "success" : "destructive",
    });
  };

  const handleCopyActiveShareLink = async () => {
    const sharePath =
      activeThread?.shareUrl ||
      (lastIssuedUrl?.threadId === activeThread?.id ? lastIssuedUrl?.url : "") ||
      "";
    if (
      !activeThread ||
      isAnonymousViewerThread(activeThread) ||
      !sharePath ||
      activeThread.status === "revoked"
    ) {
      return;
    }
    const origin =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "https://credeal.net";
    const fullUrl = sharePath.startsWith("/") ? `${origin}${sharePath}` : sharePath;
    const copied = await copyText(fullUrl);
    const msg = copied
      ? `${activeThread.clientName}님 전용 링크가 클립보드에 복사되었습니다.`
      : "링크 복사에 실패했습니다. 다시 시도해 주세요.";
    showUndoToast({ message: msg, variant: copied ? "success" : "destructive" });
  };

  const handleApproveAndSendIm = async (targetThread: InboxThreadItem) => {
    const eligibility = evaluatePendingGateEligibility(targetThread, {
      inventory,
      buildingContextId: buildingFilterId || null,
      permissionBlocked: Boolean(permissionBlockedByThreadId[targetThread.id]),
      allowRejectedReapprove: targetThread.gateStatus === "rejected",
    });
    if (!eligibility.canApprove) {
      if (eligibility.blockMessage) {
        patchThreadDraft(targetThread.id, targetThread, {
          inlineError: eligibility.blockMessage,
        });
        showUndoToast({ message: eligibility.blockMessage, variant: "destructive" });
      }
      return;
    }

    let apiRes = await postJsonHonest(
      `approve:${targetThread.id}`,
      "/api/broker/inbox/actions",
      {
        action: "approve_gate",
        threadId: targetThread.id,
        buildingId: targetThread.buildingId,
        shareToken: targetThread.shareToken,
      },
      "IM 열람 승인 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      targetThread
    );

    if (!apiRes.ok && apiRes.error.includes("만료된 열람 요청")) {
      const resetRes = await postJsonHonest(
        `reset:${targetThread.id}`,
        "/api/broker/inbox/actions",
        {
          action: "reset_gate",
          threadId: targetThread.id,
          buildingId: targetThread.buildingId,
        },
        "만료된 열람 요청 초기화에 실패했습니다. 잠시 후 다시 시도해 주세요.",
        targetThread
      );
      if (!resetRes.ok) return;

      apiRes = await postJsonHonest(
        `approve:${targetThread.id}`,
        "/api/broker/inbox/actions",
        {
          action: "approve_gate",
          threadId: targetThread.id,
          buildingId: targetThread.buildingId,
          shareToken: targetThread.shareToken,
        },
        "IM 열람 승인 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.",
        targetThread
      );
    }

    if (!apiRes.ok) {
      if (
        apiRes.error.includes("권한") ||
        apiRes.error.includes("다른 중개인") ||
        apiRes.error.includes("HTTP 403")
      ) {
        setPermissionBlockedByThreadId((prev) => ({
          ...prev,
          [targetThread.id]: true,
        }));
      }
      if (apiRes.error.includes("연결된 매물이 없습니다")) {
        setSelectedId(targetThread.id);
      }
      return;
    }

    const json = apiRes.data;
    const issuedToken =
      typeof json.shareToken === "string" && json.shareToken
        ? json.shareToken
        : targetThread.shareToken;
    const shareUrl =
      typeof json.shareUrl === "string" && json.shareUrl
        ? json.shareUrl
        : targetThread.shareUrl ||
          (targetThread.buildingId
            ? targetThread.hasIm === false
              ? issuedToken
                ? `/dc/${encodeURIComponent(targetThread.buildingId)}?token=${encodeURIComponent(issuedToken)}`
                : `/dc/${encodeURIComponent(targetThread.buildingId)}`
              : issuedToken
              ? `/im-lite/${encodeURIComponent(targetThread.buildingId)}?token=${encodeURIComponent(issuedToken)}`
              : ""
            : "");

    const fullUrl =
      typeof window !== "undefined" && shareUrl.startsWith("/")
        ? `${window.location.origin}${shareUrl}`
        : shareUrl;
    const copied = fullUrl ? await copyText(fullUrl) : false;

    if (shareUrl) {
      patchThreadDraft(targetThread.id, targetThread, {
        lastIssuedUrl: shareUrl,
        lastBundleShareUrl: shareUrl,
      });
    }
    try {
      if (typeof window !== "undefined") {
        for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
          const k = window.sessionStorage.key(i);
          if (k && k.startsWith("credeal:home-summary:v1:")) {
            window.sessionStorage.removeItem(k);
          }
        }
      }
    } catch {
      // ignore storage errors
    }

    const nowIso = new Date().toISOString();
    const approvalEvent: RecipientEvent = {
      id: `ev-approve-${Date.now()}`,
      eventType: "gate_request",
      description: "IM 열람 요청을 승인하고 전용 링크를 발급했습니다 (전달 미확인).",
      timestamp: "방금",
    };
    const approvalDispatchEntry: InboxDispatchHistoryItem = {
      id: `disp-approve-${Date.now()}`,
      eventType: "gate_request_approved",
      channel: "link",
      title: "IM 승인 · 전용 링크 발급",
      status: "approved_issued",
      createdAt: nowIso,
      ...(shareUrl ? { shareUrl } : {}),
    };

    setThreads((prev) => {
      const next = prev.map((t) =>
        t.id === targetThread.id
          ? {
              ...t,
              status: (t.openCount >= 3 ? "high_interest" : "active") as InboxThreadItem["status"],
              gateStatus: "approved" as const,
              isRead: true,
              shareToken: issuedToken,
              shareUrl,
              lastActivityAt: nowIso,
              detail: "IM 열람 요청이 승인되었습니다.",
              latestEvent: "IM 열람 요청을 승인하고 전용 링크를 발급했습니다 (전달 미확인).",
              events: [approvalEvent, ...t.events],
              dispatchHistory: [approvalDispatchEntry, ...(t.dispatchHistory || [])],
            }
          : t
      );
      persistThreads(next);
      return next;
    });

    setPinnedApprovedThreadId(targetThread.id);
    setSelectedId(targetThread.id);

    const msg = copied
      ? "✓ 승인 완료! 고객 전용 열람 링크가 발급·복사되었습니다 (전달 미확인)."
      : "✓ 승인 완료! 고객 전용 열람 링크가 발급되었습니다 (직접 전달 필요).";
    showUndoToast({ message: msg, variant: "success", durationMs: 3000 });
  };

  const handleRejectRequest = async (targetThread: InboxThreadItem) => {
    if (isAnonymousViewerThread(targetThread) || targetThread.id.startsWith("view_")) {
      return;
    }
    const apiRes = await postJsonHonest(
      `reject:${targetThread.id}`,
      "/api/broker/inbox/actions",
      {
        action: "reject_gate",
        threadId: targetThread.id,
        buildingId: targetThread.buildingId,
      },
      "IM 열람 거절 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      targetThread
    );
    if (!apiRes.ok) return;

    const rejectEvent: RecipientEvent = {
      id: `ev-reject-${Date.now()}`,
      eventType: "gate_request",
      description: "IM 열람 요청을 거절했습니다.",
      timestamp: "방금",
    };

    setThreads((prev) => {
      const next = prev.map((t) =>
        t.id === targetThread.id
          ? {
              ...t,
              status: "active" as const,
              gateStatus: "rejected" as const,
              detail: "IM 열람 요청을 거절했습니다.",
              latestEvent: "IM 열람 요청을 거절했습니다.",
              events: [rejectEvent, ...(t.events || [])],
            }
          : t
      );
      persistThreads(next);
      return next;
    });

    const msg = `${targetThread.clientName}님의 IM 열람 요청을 거절했습니다.`;
    showUndoToast({ message: msg, variant: "success" });
  };

  const handleKakaoPresetChange = (nextKind: KakaoOutreachPresetKind) => {
    setKakaoPresetKind(nextKind);
    patchActiveDraft({ kakaoPresetKind: nextKind });
    if (!activeThread) return;
    const nextDraft = buildKakaoPresetDraftBody(nextKind, {
      clientName: activeThread.clientName,
      buildingTitle: activeThread.buildingTitle,
    });
    handleKakaoBriefDraftChange(nextDraft);
    if (!copiedBundlePreview) return;
    const effectiveUrl = lastBundleShareUrl || activeThread.shareUrl || "";
    if (!effectiveUrl) return;
    const nextPreview = buildKakaoOutreachPreset(nextKind, {
      clientName: activeThread.clientName,
      buildingTitle: activeThread.buildingTitle,
      shareUrl: effectiveUrl,
      headline: kakaoHeadline,
      brief: nextDraft.trim(),
    });
    setCopiedBundlePreview(nextPreview);
    patchActiveDraft({ copiedBundlePreview: nextPreview });
  };

  const handleConvertAnonToClient = (target: InboxThreadItem) => {
    const rawBuilding = (target.buildingTitle || "").trim();
    const isMeaningfulBuilding =
      Boolean(rawBuilding) &&
      rawBuilding !== "관심 매물 미지정" &&
      rawBuilding !== "관심 매물" &&
      !rawBuilding.includes("뉴스레터") &&
      !rawBuilding.includes("부동산뉴스");
    anonConversionSourceRef.current = {
      threadId: target.id,
      buildingId: (target.buildingId || "").trim(),
      buildingTitle: isMeaningfulBuilding ? rawBuilding : "",
      hasIm: target.hasIm,
    };
    setNewClientForm({
      ...INITIAL_CLIENT_FORM,
      role: "buyer",
      grade: "일반",
      buildingTitle: isMeaningfulBuilding ? rawBuilding : "",
      freeMemo: "",
    });
    setIsAnonConversionModal(true);
    setNewClientDialogTitle("익명 열람자를 정식 고객으로 등록");
    setShowNewClientModal(true);
  };

  const confirmCopyBundleOnServer = async (params: {
    threadId: string;
    buildingId: string;
    assetKind: "im" | "dealcard" | "magazine";
    shareToken: string;
    shareUrl: string;
    copied: boolean;
  }) => {
    if (!params.copied) return;
    try {
      await fetch("/api/broker/inbox/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm_copy_bundle",
          copied: true,
          threadId: params.threadId,
          clientId: params.threadId,
          buildingId: params.buildingId,
          assetKind: params.assetKind,
          shareToken: params.shareToken,
          shareUrl: params.shareUrl,
        }),
      });
    } catch {
      // non-blocking audit confirm
    }
  };

  const handlePrepareCopyBundle = async () => {
    if (!activeThread || isAnonymousViewerThread(activeThread)) return;
    const targetThread = activeThread;
    const targetThreadId = targetThread.id;
    const snapshotHeadline = kakaoHeadline;
    const snapshotBrief = kakaoBrief.trim();
    const snapshotPresetKind = kakaoPresetKind;
    const resolvedAssetKind: "im" | "dealcard" | "magazine" =
      (outboundAssetKind === "im" || outboundAssetKind === "dealcard") &&
      !targetThread.buildingId.trim()
        ? "magazine"
        : outboundAssetKind;

    const apiRes = await postJsonHonest(
      `copy-bundle:${targetThreadId}`,
      "/api/broker/inbox/actions",
      {
        action: "prepare_copy_bundle",
        threadId: targetThreadId,
        clientId: targetThreadId,
        buildingId: targetThread.buildingId,
        buildingTitle: targetThread.buildingTitle,
        clientName: targetThread.clientName,
        assetKind: resolvedAssetKind,
        headline: snapshotHeadline,
        brief: snapshotBrief,
        shareUrl: targetThread.shareUrl,
      },
      "안내 문구 준비에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      targetThread
    );
    if (!apiRes.ok) return;

    const messageText = String(apiRes.data.messageText || "");
    const nextShareUrl =
      typeof apiRes.data.shareUrl === "string" ? apiRes.data.shareUrl : "";
    const nextShareToken =
      typeof apiRes.data.shareToken === "string" ? apiRes.data.shareToken : "";

    const effectiveUrl = nextShareUrl || targetThread.shareUrl || "";
    const effectiveToken = nextShareToken || targetThread.shareToken || "";

    const finalMessageText =
      snapshotPresetKind === "intro" && messageText
        ? messageText
        : effectiveUrl
          ? buildKakaoOutreachPreset(snapshotPresetKind, {
              clientName: targetThread.clientName,
              buildingTitle: targetThread.buildingTitle,
              shareUrl: effectiveUrl,
              headline: snapshotHeadline,
              brief: snapshotBrief,
            })
          : messageText;

    const copied = finalMessageText ? await copyText(finalMessageText) : false;
    patchThreadDraft(targetThreadId, targetThread, {
      ...(finalMessageText ? { copiedBundlePreview: finalMessageText } : {}),
      copyBundleFailed: !copied,
      ...(effectiveUrl ? { lastBundleShareUrl: effectiveUrl } : {}),
      ...(nextShareUrl ? { lastIssuedUrl: nextShareUrl } : {}),
    });

    if (copied) {
      await confirmCopyBundleOnServer({
        threadId: targetThreadId,
        buildingId: targetThread.buildingId,
        assetKind: resolvedAssetKind,
        shareToken: effectiveToken,
        shareUrl: effectiveUrl,
        copied: true,
      });
    }

    const dispatchEntry: InboxDispatchHistoryItem = {
      id: `disp-copy-${Date.now()}`,
      eventType: copied ? "inbox_outbound_copied" : "inbox_outbound_prepared",
      channel: resolvedAssetKind === "magazine" ? "newsletter" : "kakao_copy",
      title: snapshotHeadline.trim() || targetThread.buildingTitle,
      status: copied ? "copied" : "copy_failed",
      createdAt: new Date().toISOString(),
    };

    setThreads((prev) => {
      const next = prev.map((t) =>
        t.id === targetThreadId
          ? {
              ...t,
              ...(nextShareUrl
                ? {
                    shareUrl: nextShareUrl,
                    shareToken: nextShareToken || t.shareToken,
                  }
                : {}),
              dispatchHistory: [dispatchEntry, ...(t.dispatchHistory || [])],
            }
          : t
      );
      persistThreads(next);
      return next;
    });

    if (copied) {
      showUndoToast({
        message: "안내 문구와 추적 링크를 복사했습니다.",
        variant: "success",
      });
    } else {
      showUndoToast({
        message: "문구는 준비되었으나 클립보드 복사에 실패했습니다. 아래에서 다시 복사해 주세요.",
        variant: "warning",
      });
    }
  };

  const handleRetryCopyBundle = async () => {
    if (!activeThread || isAnonymousViewerThread(activeThread) || !copiedBundlePreview) return;
    const targetThread = activeThread;
    const targetThreadId = targetThread.id;
    const previewSnapshot = copiedBundlePreview;
    const snapshotHeadline = kakaoHeadline;
    const resolvedAssetKind: "im" | "dealcard" | "magazine" =
      (outboundAssetKind === "im" || outboundAssetKind === "dealcard") &&
      !targetThread.buildingId.trim()
        ? "magazine"
        : outboundAssetKind;
    const snapshotLastUrl = lastBundleShareUrl || targetThread.shareUrl || "";

    const copied = await copyText(previewSnapshot);
    if (!copied) {
      showUndoToast({
        message: "클립보드 복사에 다시 실패했습니다. 본문을 직접 선택해 복사해 주세요.",
        variant: "destructive",
      });
      return;
    }
    patchThreadDraft(targetThreadId, targetThread, { copyBundleFailed: false });
    await confirmCopyBundleOnServer({
      threadId: targetThreadId,
      buildingId: targetThread.buildingId,
      assetKind: resolvedAssetKind,
      shareToken: targetThread.shareToken,
      shareUrl: snapshotLastUrl,
      copied: true,
    });
    const retryEntry: InboxDispatchHistoryItem = {
      id: `disp-copy-retry-${Date.now()}`,
      eventType: "inbox_outbound_copied",
      channel: resolvedAssetKind === "magazine" ? "newsletter" : "kakao_copy",
      title: snapshotHeadline.trim() || targetThread.buildingTitle,
      status: "copied",
      createdAt: new Date().toISOString(),
    };
    setThreads((prev) => {
      const next = prev.map((t) =>
        t.id === targetThreadId
          ? {
              ...t,
              dispatchHistory: [retryEntry, ...(t.dispatchHistory || [])],
            }
          : t
      );
      persistThreads(next);
      return next;
    });
    showUndoToast({
      message: "안내 문구와 추적 링크를 복사했습니다.",
      variant: "success",
    });
  };

  const handleSendInboxEmail = async () => {
    if (!activeThread || isAnonymousViewerThread(activeThread)) return;
    const targetThread = activeThread;
    const targetThreadId = targetThread.id;
    const targetEmail = outboundEmail.trim() || (targetThread.clientEmail || "").trim();
    const resolvedBasis = outboundBasis || targetThread.transactionalBasis || "";
    const snapshotHeadline = kakaoHeadline;
    const snapshotBrief = kakaoBrief.trim();
    const resolvedAssetKind: "im" | "dealcard" | "magazine" =
      (outboundAssetKind === "im" || outboundAssetKind === "dealcard") &&
      !targetThread.buildingId.trim()
        ? "magazine"
        : outboundAssetKind;

    const apiRes = await postJsonHonest(
      `email:${targetThreadId}`,
      "/api/broker/inbox/actions",
      {
        action: "send_inbox_email",
        threadId: targetThreadId,
        clientId: targetThreadId,
        buildingId: targetThread.buildingId,
        buildingTitle: targetThread.buildingTitle,
        clientName: targetThread.clientName,
        clientEmail: targetEmail,
        assetKind: resolvedAssetKind,
        headline: snapshotHeadline,
        brief: snapshotBrief,
        shareUrl: targetThread.shareUrl,
        ...(resolvedBasis ? { transactionalBasis: resolvedBasis } : {}),
      },
      "이메일 발송에 실패했습니다. 이메일 주소를 확인해 주세요.",
      targetThread
    );
    if (!apiRes.ok) return;

    const nextShareUrl =
      typeof apiRes.data.shareUrl === "string" ? apiRes.data.shareUrl : "";
    const nextShareToken =
      typeof apiRes.data.shareToken === "string" ? apiRes.data.shareToken : "";

    const isSimulated = Boolean(apiRes.data.simulated);
    const nowIso = new Date().toISOString();
    const dispatchEntry: InboxDispatchHistoryItem = {
      id: `disp-email-${Date.now()}`,
      eventType: "inbox_email_sent",
      channel: "email",
      title: snapshotHeadline.trim() || targetThread.buildingTitle,
      status: isSimulated ? "simulated" : "sent",
      createdAt: nowIso,
      ...(!isSimulated ? { acceptedAt: nowIso } : {}),
    };

    setThreads((prev) => {
      const next = prev.map((t) =>
        t.id === targetThreadId
          ? {
              ...t,
              clientEmail: targetEmail,
              transactionalBasis:
                (resolvedBasis as InboxThreadItem["transactionalBasis"]) ||
                t.transactionalBasis ||
                null,
              hasTransactionalBasis: Boolean(
                resolvedBasis || t.hasTransactionalBasis
              ),
              ...(nextShareUrl
                ? {
                    shareUrl: nextShareUrl,
                    shareToken: nextShareToken || t.shareToken,
                  }
                : {}),
              dispatchHistory: [dispatchEntry, ...(t.dispatchHistory || [])],
            }
          : t
      );
      persistThreads(next);
      return next;
    });
    if (nextShareUrl) {
      patchThreadDraft(targetThreadId, targetThread, {
        lastIssuedUrl: nextShareUrl,
        lastBundleShareUrl: nextShareUrl,
      });
    }

    const msg = isSimulated
      ? `${targetEmail}로 이메일 발송 시뮬레이션이 기록되었습니다 (실제 이메일은 발송되지 않음).`
      : `${targetEmail}로 매물 자료 이메일을 발송했습니다.`;
    showUndoToast({ message: msg, variant: isSimulated ? "warning" : "success" });
  };

  const handleSendInboxAlimtalk = async () => {
    if (!activeThread || isAnonymousViewerThread(activeThread)) return;
    if (subscriptionTier === "free") {
      setShowAlimtalkUpgradeSheet(true);
      showUndoToast({ message: ALIMTALK_EARLY_ACCESS_NOTICE, variant: "info" });
      return;
    }
    const targetThread = activeThread;
    const targetThreadId = targetThread.id;
    if (busyLockByThreadRef.current[targetThreadId]) return;
    busyLockByThreadRef.current[targetThreadId] = true;
    setBusyByThreadId((prev) => ({ ...prev, [targetThreadId]: `alimtalk:${targetThreadId}` }));
    patchThreadDraft(targetThreadId, targetThread, { inlineError: null });

    try {
      const resolvedBasis = outboundBasis || targetThread.transactionalBasis || "";
      const resolvedAssetKind: "im" | "dealcard" | "magazine" =
        (outboundAssetKind === "im" || outboundAssetKind === "dealcard") &&
        !targetThread.buildingId.trim()
          ? "magazine"
          : outboundAssetKind;

      const res = await fetch("/api/broker/inbox/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_inbox_alimtalk",
          threadId: targetThreadId,
          clientId: targetThreadId,
          buildingId: targetThread.buildingId,
          buildingTitle: targetThread.buildingTitle,
          clientName: targetThread.clientName,
          clientPhone: targetThread.clientPhone,
          transactionalBasis: resolvedBasis,
          templateId: alimtalkTemplateId,
          assetKind: resolvedAssetKind,
          headline: kakaoHeadline,
          brief: kakaoBrief.trim(),
          shareUrl: targetThread.shareUrl,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.ok === false) {
        if (json?.code === "PLAN_UPGRADE_REQUIRED") {
          setSubscriptionTier("free");
          if (activeThreadSnapshotRef.current?.id === targetThreadId) {
            setShowAlimtalkUpgradeSheet(true);
          }
          return;
        }
        const errMsg =
          typeof json?.error === "string" && json.error.trim()
            ? json.error.trim()
            : "카카오 알림톡 발송 조건을 확인해 주세요.";
        patchThreadDraft(targetThreadId, targetThread, { inlineError: errMsg });
        showUndoToast({ message: errMsg, variant: "destructive" });
        return;
      }

      if (json?.earlyAccess || json?.dispatched === false) {
        if (activeThreadSnapshotRef.current?.id === targetThreadId) {
          setShowAlimtalkUpgradeSheet(true);
        }
        showUndoToast({ message: ALIMTALK_EARLY_ACCESS_NOTICE, variant: "info" });
        return;
      }

      const nextShareUrl = typeof json?.shareUrl === "string" ? json.shareUrl : "";
      const nextShareToken =
        typeof json?.shareToken === "string" ? json.shareToken : "";

      setThreads((prev) => {
        const next = prev.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                transactionalBasis:
                  (resolvedBasis as InboxThreadItem["transactionalBasis"]) ||
                  t.transactionalBasis ||
                  null,
                hasTransactionalBasis: Boolean(
                  resolvedBasis || t.hasTransactionalBasis
                ),
                ...(nextShareUrl
                  ? {
                      shareUrl: nextShareUrl,
                      shareToken: nextShareToken || t.shareToken,
                    }
                  : {}),
              }
            : t
        );
        persistThreads(next);
        return next;
      });
      if (nextShareUrl) {
        patchThreadDraft(targetThreadId, targetThread, {
          lastIssuedUrl: nextShareUrl,
          lastBundleShareUrl: nextShareUrl,
        });
      }

      const okMsg = json?.simulated
        ? "카카오 정보성 알림톡 발송 요청을 기록했습니다(현재 발송 기능 점검 중)."
        : "카카오 정보성 알림톡을 발송했습니다.";
      showUndoToast({ message: okMsg, variant: "success" });
    } catch {
      const errMsg = "카카오 알림톡 발송 중 오류가 발생했습니다.";
      patchThreadDraft(targetThreadId, targetThread, { inlineError: errMsg });
      showUndoToast({ message: errMsg, variant: "destructive" });
    } finally {
      delete busyLockByThreadRef.current[targetThreadId];
      setBusyByThreadId((prev) => {
        const next = { ...prev };
        delete next[targetThreadId];
        return next;
      });
    }
  };

  // Per-thread link lock by default (scope: "thread"), or building-level when explicitly checked
  const handleConfirmLockLink = async () => {
    if (!activeThread || isAnonymousViewerThread(activeThread)) return;
    const targetThread = activeThread;
    const effectiveScope: "thread" | "building" =
      lockEntireBuilding && Boolean(targetThread.buildingId.trim())
        ? "building"
        : "thread";
    const isGateLikeThread = !/^(custom_|sub_|cli-|view_)/.test(targetThread.id);

    setConfirmLockOpen(false);
    setLockEntireBuilding(false);

    const apiRes = await postJsonHonest(
      `lock:${targetThread.id}`,
      "/api/broker/share-links/revoke",
      {
        scope: effectiveScope,
        token: targetThread.shareToken || "",
        buildingId: targetThread.buildingId,
        gateRequestId: isGateLikeThread ? targetThread.id : undefined,
        threadId: targetThread.id,
        reason:
          effectiveScope === "building"
            ? "building_locked_by_broker"
            : "broker_locked",
      },
      "열람 링크 잠금 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      targetThread
    );
    if (!apiRes.ok) return;

    const lockNow = Date.now();
    const lockDescription =
      effectiveScope === "building"
        ? "이 건물 전체 열람 링크를 잠갔습니다."
        : "보낸 열람 링크를 잠갔습니다.";

    setThreads((prev) => {
      const next = prev.map((t) => {
        const shouldLock =
          effectiveScope === "building" && Boolean(targetThread.buildingId.trim())
            ? t.buildingId === targetThread.buildingId || t.id === targetThread.id
            : t.id === targetThread.id;
        if (!shouldLock) return t;
        const lockEvent: RecipientEvent = {
          id: `ev-lock-${lockNow}-${t.id}`,
          eventType: "share",
          description: lockDescription,
          timestamp: "방금",
        };
        return {
          ...t,
          status: "revoked" as const,
          latestEvent:
            effectiveScope === "building"
              ? "이 건물 전체 열람 링크를 잠갔습니다."
              : "보낸 링크를 잠갔습니다.",
          events: [lockEvent, ...(t.events || [])],
        };
      });
      persistThreads(next);
      return next;
    });

    const msg =
      effectiveScope === "building"
        ? `[${targetThread.buildingTitle}] 전체 열람 링크를 잠갔습니다.`
        : `${targetThread.clientName}님에게 보낸 열람 링크를 잠갔습니다.`;
    showUndoToast({ message: msg, variant: "success" });
  };

  const handleUnlockLink = async () => {
    if (!activeThread || isAnonymousViewerThread(activeThread)) return;
    const targetThread = activeThread;

    const apiRes = await postJsonHonest(
      `unlock:${targetThread.id}`,
      "/api/broker/inbox/actions",
      {
        action: "restore_link",
        threadId: targetThread.id,
        buildingId: targetThread.buildingId,
        shareToken: targetThread.shareToken,
      },
      "열람 링크 잠금 해제에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      targetThread
    );
    if (!apiRes.ok) return;

    const unlockEvent: RecipientEvent = {
      id: `ev-unlock-${Date.now()}`,
      eventType: "share",
      description: "잠근 열람 링크를 다시 열었습니다.",
      timestamp: "방금",
    };

    setThreads((prev) => {
      const next = prev.map((t) =>
        t.id === targetThread.id
          ? {
              ...t,
              status: (t.openCount >= 3 ? "high_interest" : "active") as InboxThreadItem["status"],
              latestEvent: "잠근 열람 링크를 다시 열었습니다.",
              events: [unlockEvent, ...(t.events || [])],
            }
          : t
      );
      persistThreads(next);
      return next;
    });

    const msg = `${targetThread.clientName}님의 전용 링크를 다시 열었습니다.`;
    showUndoToast({ message: msg, variant: "success" });
  };

  const handleToggleNewsletter = async () => {
    if (!activeThread || isAnonymousViewerThread(activeThread)) return;
    const targetThread = activeThread;
    const nextSubscribed = !Boolean(targetThread.newsletterSubscribed);

    const apiRes = await postJsonHonest(
      `newsletter:${targetThread.id}`,
      "/api/broker/inbox/actions",
      {
        action: "toggle_newsletter",
        threadId: targetThread.id,
        clientId: targetThread.id,
        clientName: targetThread.clientName,
        clientPhone: targetThread.clientPhone,
        clientEmail: targetThread.clientEmail || undefined,
        buildingId: targetThread.buildingId,
        subscribed: nextSubscribed,
      },
      "뉴스레터 수신 설정 변경에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      targetThread
    );
    if (!apiRes.ok) return;

    const json = apiRes.data;
    const optInPending =
      nextSubscribed &&
      (json.optInPending === true || json.newsletterSubscribed === false);
    const effectiveSubscribed = nextSubscribed
      ? Boolean(json.newsletterSubscribed) && !optInPending
      : false;

    setThreads((prev) => {
      const next = prev.map((t) => {
        if (t.id !== targetThread.id) return t;
        const badgeLabel = optInPending
          ? "(수신 확인 대기)"
          : effectiveSubscribed
            ? "(수신 동의 완료)"
            : "(수신 거부)";
        const replaceSubLabel = (txt?: string) =>
          typeof txt === "string" && t.id.startsWith("sub_")
            ? txt.replace(
                /\((?:수신 동의 완료|수신 확인 대기|수신 거부|미구독)\)/g,
                badgeLabel
              )
            : txt;
        return {
          ...t,
          newsletterSubscribed: effectiveSubscribed,
          cleanMessage: replaceSubLabel(t.cleanMessage),
          latestEvent: replaceSubLabel(t.latestEvent) || t.latestEvent,
        };
      });
      persistThreads(next);
      return next;
    });

    const msg = optInPending
      ? "수신동의 확인 요청을 발송했습니다 (고객 확인 후 활성화됩니다)"
      : effectiveSubscribed
        ? `${targetThread.clientName}님의 뉴스레터 수신 동의가 켜졌습니다.`
        : `${targetThread.clientName}님의 뉴스레터 수신이 해제되었습니다.`;
    showUndoToast({ message: msg, variant: "success" });
  };

  const handlePublishCorrectionNotice = async (thread?: InboxThreadItem) => {
    const targetThread = thread ?? activeThread;
    if (!targetThread || isAnonymousViewerThread(targetThread)) return;
    const msgText =
      correctionNoticeText.trim() ||
      `${targetThread.buildingTitle} 매물 제원 및 임대 현황이 최신 기준으로 업데이트되었습니다.`;

    const apiRes = await postJsonHonest(
      `corr:${targetThread.id}`,
      "/api/broker/inbox/actions",
      {
        action: "correction_notice",
        threadId: targetThread.id,
        buildingId: targetThread.buildingId,
        message: msgText,
      },
      "수치 정정 안내 게시에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      targetThread
    );
    if (!apiRes.ok) return;

    const newEvent: RecipientEvent = {
      id: `ev-corr-${Date.now()}`,
      eventType: "share",
      description: `⚠️ 매물 정정 안내 게시: ${msgText}`,
      timestamp: "방금",
    };

    setThreads((prev) => {
      const next = prev.map((t) =>
        (Boolean(targetThread.buildingId) && t.buildingId === targetThread.buildingId) ||
        t.id === targetThread.id
          ? {
              ...t,
              hasCorrectionNotice: true,
              correctionMessage: msgText,
              latestEvent: `정정 안내 게시: ${msgText}`,
              events: [newEvent, ...t.events],
            }
          : t
      );
      persistThreads(next);
      return next;
    });

    setCorrectionNoticeOpen(false);
    const toastMsg = `⚠️ 매물 정보가 정정되었습니다: ${msgText}`;
    showUndoToast({ message: toastMsg, variant: "success" });
  };

  const handleClearCorrectionNotice = async (thread?: InboxThreadItem) => {
    const targetThread = thread ?? activeThread;
    if (!targetThread || isAnonymousViewerThread(targetThread)) return;

    const apiRes = await postJsonHonest(
      `corr-clear:${targetThread.id}`,
      "/api/broker/inbox/actions",
      {
        action: "clear_correction_notice",
        threadId: targetThread.id,
        buildingId: targetThread.buildingId,
      },
      "수치 정정 안내 해제에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      targetThread
    );
    if (!apiRes.ok) return;

    const newEvent: RecipientEvent = {
      id: `ev-corr-clear-${Date.now()}`,
      eventType: "share",
      description: "수치 정정 안내 배너를 내렸습니다.",
      timestamp: "방금",
    };

    setThreads((prev) => {
      const next = prev.map((t) =>
        (Boolean(targetThread.buildingId) && t.buildingId === targetThread.buildingId) ||
        t.id === targetThread.id
          ? {
              ...t,
              hasCorrectionNotice: false,
              correctionMessage: undefined,
              latestEvent: "수치 정정 안내 배너를 내렸습니다.",
              events: [newEvent, ...t.events],
            }
          : t
      );
      persistThreads(next);
      return next;
    });

    const toastMsg = "수치 정정 안내 배너를 내렸습니다.";
    showUndoToast({ message: toastMsg, variant: "success" });
  };

  const submitCallNoteForThread = async (params: {
    targetThread: InboxThreadItem;
    submittedNote: string;
    submittedCallbackAt: string;
    submittedCallbackAction: "call" | "tour" | "send_material" | "";
    idempotencyKey: string;
  }) => {
    const {
      targetThread,
      submittedNote,
      submittedCallbackAt,
      submittedCallbackAction,
      idempotencyKey,
    } = params;
    const targetThreadId = targetThread.id;
    const isAnonTarget =
      isAnonymousViewerThread(targetThread) || targetThreadId.startsWith("view_");
    const hasConfirmedCallback = Boolean(submittedCallbackAt) && !isAnonTarget;

    patchThreadDraft(targetThreadId, targetThread, { noteSaveFailure: null });

    const apiRes = await postJsonHonest(
      `note:${targetThreadId}`,
      "/api/broker/inbox/actions",
      {
        action: "log_call",
        threadId: targetThreadId,
        buildingId: targetThread.buildingId,
        clientName: targetThread.clientName,
        buildingTitle: targetThread.buildingTitle,
        idempotencyKey,
        client_request_id: idempotencyKey,
        note: submittedNote,
        ...(hasConfirmedCallback
          ? {
              callbackAt: submittedCallbackAt,
              callbackAction: submittedCallbackAction,
              callbackConfirmed: true,
              callbackStatus: "scheduled",
            }
          : {}),
      },
      "통화 및 상담 기록 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      targetThread
    );
    if (!apiRes.ok) {
      patchThreadDraft(targetThreadId, targetThread, {
        noteSaveFailure: apiRes.error,
        lastFailedNotePayload: {
          note: submittedNote,
          callbackAt: submittedCallbackAt,
          callbackAction: submittedCallbackAction,
          idempotencyKey,
        },
      });
      return;
    }

    const newEvent: RecipientEvent = {
      id: `ev-note-${Date.now()}`,
      eventType: "dwell",
      description: `통화 기록: ${submittedNote}`,
      timestamp: "방금",
    };

    const serverCallback =
      apiRes.data.nextCallback && typeof apiRes.data.nextCallback === "object"
        ? (apiRes.data.nextCallback as InboxThreadItem["nextCallback"])
        : null;

    const nextCallbackObj = hasConfirmedCallback
      ? serverCallback || {
          at: submittedCallbackAt,
          action: submittedCallbackAction,
          confirmed: true,
          status: "scheduled" as const,
        }
      : undefined;

    setThreads((prev) => {
      const next = prev.map((t) =>
        t.id === targetThreadId
          ? {
              ...t,
              memo: submittedNote,
              latestEvent: `통화 기록: ${submittedNote}`,
              ...(nextCallbackObj ? { nextCallback: nextCallbackObj } : {}),
              events: [newEvent, ...t.events],
            }
          : t
      );
      persistThreads(next);
      return next;
    });

    const latestDraft = threadDraftsRef.current[targetThreadId];
    const currentText =
      activeThreadSnapshotRef.current?.id === targetThreadId
        ? callNoteRef.current.trim()
        : (latestDraft?.callNote || "").trim();

    if (currentText === submittedNote) {
      patchThreadDraft(targetThreadId, targetThread, {
        callNote: "",
        callbackAt: "",
        callbackAction: "",
        noteSaveFailure: null,
        lastFailedNotePayload: null,
      });
    } else {
      patchThreadDraft(targetThreadId, targetThread, {
        noteSaveFailure: null,
        lastFailedNotePayload: null,
      });
    }

    showUndoToast({
      message: hasConfirmedCallback
        ? "통화 기록과 다음 연락 약속(확정)을 저장했습니다."
        : "통화 및 상담 기록을 저장했습니다.",
      variant: "success",
    });
  };

  const handleAddCallNote = async () => {
    if (!activeThread || !callNote.trim()) return;
    const targetThread = activeThread;
    const submittedNote = callNote.trim();
    const submittedCallbackAt = callbackAt.trim();
    const submittedCallbackAction = callbackAction;
    const prevFailed = threadDraftsRef.current[targetThread.id]?.lastFailedNotePayload;
    const idempotencyKey =
      prevFailed && prevFailed.note === submittedNote
        ? prevFailed.idempotencyKey
        : `cn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    await submitCallNoteForThread({
      targetThread,
      submittedNote,
      submittedCallbackAt,
      submittedCallbackAction,
      idempotencyKey,
    });
  };

  const handleRetryCallNote = async () => {
    if (!activeThread) return;
    const targetThread = activeThread;
    const savedDraft = threadDraftsRef.current[targetThread.id];
    const failed = savedDraft?.lastFailedNotePayload;
    const noteText = (callNoteRef.current || failed?.note || "").trim();
    if (!noteText) return;
    await submitCallNoteForThread({
      targetThread,
      submittedNote: noteText,
      submittedCallbackAt: failed?.callbackAt ?? callbackAt.trim(),
      submittedCallbackAction: failed?.callbackAction ?? callbackAction,
      idempotencyKey:
        failed?.idempotencyKey ||
        `cn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    });
  };

  const handleUpdateCallbackStatus = async (
    nextStatus: "completed" | "snoozed" | "cancelled",
    snoozeAt?: string
  ) => {
    if (!activeThread?.nextCallback) return;
    const targetThread = activeThread;
    const nextAt =
      nextStatus === "snoozed" && snoozeAt
        ? snoozeAt
        : targetThread.nextCallback?.at || "";
    const resolvedStatus: "scheduled" | "completed" | "snoozed" | "cancelled" =
      nextStatus === "snoozed" ? "scheduled" : nextStatus;

    const apiRes = await postJsonHonest(
      `callback:${targetThread.id}`,
      "/api/broker/inbox/actions",
      {
        action: "update_callback_status",
        threadId: targetThread.id,
        buildingId: targetThread.buildingId,
        callbackStatus: resolvedStatus,
        callbackAt: nextAt,
        callbackAction: targetThread.nextCallback?.action || "",
      },
      "연락 약속 상태 변경에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      targetThread
    );
    if (!apiRes.ok) return;

    setThreads((prev) => {
      const next = prev.map((t) =>
        t.id === targetThread.id
          ? {
              ...t,
              nextCallback: t.nextCallback
                ? {
                    ...t.nextCallback,
                    at: nextAt,
                    status: resolvedStatus,
                  }
                : null,
            }
          : t
      );
      persistThreads(next);
      return next;
    });

    showUndoToast({
      message:
        nextStatus === "completed"
          ? "연락 약속을 완료 처리했습니다."
          : nextStatus === "snoozed"
          ? "연락 약속을 내일로 미뤘습니다."
          : "연락 약속을 취소했습니다.",
      variant: "success",
    });
  };

  const handleRetryArchiveOnly = async (anonThread: InboxThreadItem) => {
    const retryInfo = anonThread.pendingArchiveRetry;
    const archiveTargetBuildingId =
      retryInfo?.buildingId || anonThread.buildingId || "";
    let archiveOk = false;
    try {
      let archiveRes = await fetch("/api/broker/inbox/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "archive_thread",
          threadId: anonThread.id,
          ...(archiveTargetBuildingId ? { buildingId: archiveTargetBuildingId } : {}),
        }),
      });
      const isNonUuidBld =
        Boolean(archiveTargetBuildingId) &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          archiveTargetBuildingId
        );
      if (!archiveRes.ok && isNonUuidBld) {
        archiveRes = await fetch("/api/broker/inbox/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "archive_thread",
            threadId: anonThread.id,
          }),
        });
      }
      archiveOk = archiveRes.ok;
    } catch {
      archiveOk = false;
    }

    if (!archiveOk) {
      showUndoToast({
        message: "원래 기록 보관에 다시 실패했습니다. 잠시 후 다시 시도해 주세요.",
        variant: "destructive",
      });
      return;
    }

    anonConversionSourceRef.current = null;
    setThreads((prev) => {
      const next = prev.filter((t) => t.id !== anonThread.id);
      persistThreads(next);
      return next;
    });
    if (retryInfo?.linkedClientId) {
      selectThread(retryInfo.linkedClientId);
    }
    showUndoToast({
      message: "원래 익명 기록을 보관 정리했습니다.",
      variant: "success",
    });
  };

  const handleLinkExistingClient = async (existingThread: InboxThreadItem) => {
    const conversionSource = anonConversionSourceRef.current;
    const trimmedTitle = newClientForm.buildingTitle.trim();
    const matchedInventory = trimmedTitle
      ? inventory.find((d) => d.title === trimmedTitle || d.buildingId === trimmedTitle)
      : undefined;
    const resolvedBuildingId =
      matchedInventory?.buildingId ||
      conversionSource?.buildingId?.trim() ||
      existingThread.buildingId ||
      "";
    const resolvedBuildingTitle =
      trimmedTitle ||
      matchedInventory?.title ||
      existingThread.buildingTitle ||
      "관심 매물 미지정";
    const cleanPhone =
      sanitizeClientPhone(newClientForm.phone) || existingThread.clientPhone;
    const cleanEmail =
      newClientForm.email.trim() || existingThread.clientEmail || "";
    const resolvedBasis =
      newClientForm.basis || existingThread.transactionalBasis || "";

    const preservedNotes = [
      existingThread.freeMemo?.trim() || "",
      newClientForm.freeMemo.trim(),
      conversionSource?.buildingTitle
        ? `연결된 매물 반응: ${conversionSource.buildingTitle}`
        : "",
    ]
      .filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx)
      .join("\n");

    const apiRes = await postJsonHonest(
      `link_existing:${existingThread.id}`,
      "/api/broker/inbox/actions",
      {
        action: "update_client",
        clientId: existingThread.crmClientId || existingThread.id,
        threadId: existingThread.id,
        clientName: existingThread.clientName,
        clientPhone: cleanPhone,
        clientEmail: cleanEmail,
        clientCompany:
          (newClientForm.company || "").trim() || existingThread.clientCompany || "",
        transactionalBasis: resolvedBasis || undefined,
        clientGrade: existingThread.clientGrade,
        isVip: existingThread.isVip,
        clientRole: existingThread.clientRole || newClientForm.role,
        budget: newClientForm.budget.trim() || existingThread.budget,
        preferredRegion:
          newClientForm.region.trim() || existingThread.preferredRegion,
        freeMemo: preservedNotes,
        buildingId: resolvedBuildingId,
        buildingTitle: resolvedBuildingTitle,
        newsletterSubscribed: Boolean(existingThread.newsletterSubscribed),
      },
      "기존 고객 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      existingThread
    );
    if (!apiRes.ok) return;

    let archiveOk = true;
    if (conversionSource?.threadId) {
      const archiveTargetBuildingId =
        resolvedBuildingId || conversionSource.buildingId;
      try {
        const archiveRes = await fetch("/api/broker/inbox/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "archive_thread",
            threadId: conversionSource.threadId,
            ...(archiveTargetBuildingId ? { buildingId: archiveTargetBuildingId } : {}),
          }),
        });
        archiveOk = archiveRes.ok;
      } catch {
        archiveOk = false;
      }
    }

    setThreads((prev) => {
      const next = prev
        .filter((t) => {
          if (conversionSource?.threadId && archiveOk && t.id === conversionSource.threadId) {
            return false;
          }
          return true;
        })
        .map((t) => {
          if (conversionSource?.threadId && !archiveOk && t.id === conversionSource.threadId) {
            return {
              ...t,
              pendingArchiveRetry: {
                linkedClientId: existingThread.id,
                linkedClientName: existingThread.clientName,
                buildingId: resolvedBuildingId || conversionSource.buildingId || "",
              },
            };
          }
          if (t.id === existingThread.id) {
            return {
              ...t,
              clientPhone: cleanPhone,
              clientEmail: cleanEmail,
              transactionalBasis:
                (resolvedBasis as InboxThreadItem["transactionalBasis"]) ||
                t.transactionalBasis ||
                null,
              hasTransactionalBasis: Boolean(resolvedBasis || t.hasTransactionalBasis),
              freeMemo: preservedNotes,
              buildingId: resolvedBuildingId || t.buildingId,
              buildingTitle: existingThread.buildingTitle || resolvedBuildingTitle,
            };
          }
          return t;
        });
      persistThreads(next);
      return next;
    });

    if (archiveOk) {
      anonConversionSourceRef.current = null;
    }
    setNewClientForm(INITIAL_CLIENT_FORM);
    setIsAnonConversionModal(false);
    setShowNewClientModal(false);
    setNewClientDialogTitle("신규 고객 등록");
    selectThread(existingThread.id);
    showUndoToast({
      message: archiveOk
        ? `기존 고객 '${existingThread.clientName}'에 매물 이력을 연결했습니다.`
        : `기존 고객 '${existingThread.clientName}'에 연결되었으나 원래 기록 정리에 실패했습니다.`,
      variant: archiveOk ? "success" : "warning",
    });
  };

  // Create Custom Client with structured CRM fields
  const handleCreateCustomClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientForm.name.trim()) return;

    const conversionSource = anonConversionSourceRef.current;
    if (conversionSource && !newClientForm.basis) {
      showUndoToast({
        message: "익명 열람 기록을 고객으로 등록하려면 확인된 문의·상담 근거를 선택해 주세요.",
        variant: "destructive",
      });
      return;
    }

    let canonicalId = `custom_${Date.now()}`;
    const cleanPhone = sanitizeClientPhone(newClientForm.phone);
    const clientCompany = (newClientForm.company || "").trim();
    const trimmedTitle = newClientForm.buildingTitle.trim();
    const matchedInventory = trimmedTitle
      ? inventory.find((d) => d.title === trimmedTitle || d.buildingId === trimmedTitle)
      : undefined;
    const sourceBuildingId = conversionSource?.buildingId?.trim() || "";
    const resolvedBuildingId = matchedInventory?.buildingId || sourceBuildingId || "";
    const resolvedBuildingTitle =
      trimmedTitle || matchedInventory?.title || "관심 매물 미지정";
    const isVip = newClientForm.grade === "VIP";
    const preferredRegions = parsePreferredRegionsList(newClientForm.region);
    const budgetManwon = parseBudgetManwonValue(newClientForm.budget);
    const freeMemo = newClientForm.freeMemo.trim();

    const apiRes = await postJsonHonest(
      "upsert_client",
      "/api/broker/inbox/actions",
      {
        action: "upsert_client",
        clientId: canonicalId,
        clientName: newClientForm.name.trim(),
        clientCompany,
        company: clientCompany,
        clientPhone: cleanPhone,
        clientEmail: newClientForm.email.trim(),
        transactionalBasis: newClientForm.basis || undefined,
        clientGrade: newClientForm.grade,
        isVip,
        clientRole: newClientForm.role,
        budget: newClientForm.budget.trim(),
        budgetManwon,
        preferredRegion: newClientForm.region.trim(),
        preferredRegions,
        freeMemo,
        buildingId: resolvedBuildingId,
        buildingTitle: resolvedBuildingTitle,
        newsletterOptIn: newClientForm.newsletterOptIn,
        newsletterSubscribed: newClientForm.newsletterOptIn,
      },
      "고객 등록 저장에 실패했습니다. 잠시 후 다시 시도해 주세요."
    );
    if (!apiRes.ok) return;

    const json = apiRes.data;
    if (typeof json.clientId === "string" && json.clientId) {
      canonicalId = json.clientId;
    }
    const jsonClient =
      json.client && typeof json.client === "object"
        ? (json.client as Record<string, unknown>)
        : null;
    const optInPending = Boolean(json.optInPending);
    const resolvedNewsletterSubscribed = optInPending
      ? false
      : Boolean(jsonClient?.newsletterSubscribed);

    let archiveOk = true;
    const archiveTargetBuildingId = resolvedBuildingId || conversionSource?.buildingId || "";
    if (conversionSource?.threadId) {
      archiveOk = false;
      try {
        let archiveRes = await fetch("/api/broker/inbox/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "archive_thread",
            threadId: conversionSource.threadId,
            buildingId: archiveTargetBuildingId,
          }),
        });
        const isNonUuidBld =
          Boolean(archiveTargetBuildingId) &&
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            archiveTargetBuildingId
          );
        if (!archiveRes.ok && isNonUuidBld) {
          archiveRes = await fetch("/api/broker/inbox/actions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "archive_thread",
              threadId: conversionSource.threadId,
            }),
          });
        }
        archiveOk = archiveRes.ok;
      } catch {
        archiveOk = false;
      }
      if (archiveOk) {
        anonConversionSourceRef.current = null;
      }
    }

    const resolvedInvItem = resolvedBuildingId
      ? inventory.find((item) => item.buildingId === resolvedBuildingId)
      : undefined;
    const resolvedHasIm = resolvedInvItem?.hasIm ?? conversionSource?.hasIm ?? true;
    const resolvedHasDealCard = resolvedInvItem?.hasDealCard;

    const nowIso = new Date().toISOString();
    const created: InboxThreadItem = {
      id: canonicalId,
      clientName: newClientForm.name.trim(),
      clientCompany,
      clientPhone: cleanPhone,
      clientEmail: newClientForm.email.trim(),
      transactionalBasis: newClientForm.basis || null,
      hasTransactionalBasis: Boolean(newClientForm.basis),
      clientGrade: newClientForm.grade,
      isVip,
      clientRole: newClientForm.role,
      preferredRegions,
      budgetManwon,
      freeMemo,
      emailDeliveryStatus: "ok",
      dispatchHistory: [],
      buildingTitle: resolvedBuildingTitle,
      buildingId: resolvedBuildingId,
      latestEvent: "직접 등록한 고객입니다.",
      cleanMessage: "직접 등록한 고객입니다.",
      updatedAt: nowIso,
      lastActivityAt: nowIso,
      openCount: 0,
      dwellSeconds: 0,
      isRead: true,
      status: "active",
      shareToken: "",
      shareUrl:
        resolvedBuildingId && resolvedHasIm === false
          ? `/dc/${encodeURIComponent(resolvedBuildingId)}`
          : "",
      ...(resolvedInvItem?.hasIm !== undefined
        ? { hasIm: resolvedHasIm }
        : conversionSource?.hasIm !== undefined
        ? { hasIm: conversionSource.hasIm }
        : {}),
      ...(resolvedHasDealCard !== undefined ? { hasDealCard: resolvedHasDealCard } : {}),
      budget: newClientForm.budget.trim(),
      preferredRegion: newClientForm.region.trim(),
      focusedSections: [],
      newsletterSubscribed: resolvedNewsletterSubscribed,
      events: [
        {
          id: `ev-${canonicalId}`,
          eventType: "share",
          description: "고객 직접 등록 완료",
          timestamp: "방금",
        },
      ],
    };

    setThreads((prev) => {
      const customKey = buildCustomClientIdentityKey(created);
      const withoutDup = prev
        .filter((t) => {
          if (t.id === created.id) return false;
          if (conversionSource?.threadId && archiveOk && t.id === conversionSource.threadId) {
            return false;
          }
          if (t.id.startsWith("custom_")) {
            const existingKey = buildCustomClientIdentityKey(t);
            if (existingKey === customKey) return false;
          }
          return true;
        })
        .map((t) => {
          if (conversionSource?.threadId && !archiveOk && t.id === conversionSource.threadId) {
            return {
              ...t,
              pendingArchiveRetry: {
                linkedClientId: canonicalId,
                linkedClientName: created.clientName,
                buildingId: archiveTargetBuildingId,
              },
            };
          }
          return t;
        });
      const next = [created, ...withoutDup];
      persistThreads(next);
      return next;
    });

    setSearchQuery("");
    const shouldSwitchAll = !matchesInboxThreadFilter(created, activeFilter, "");
    if (shouldSwitchAll) {
      setActiveFilter("all");
    }
    selectThread(
      conversionSource?.threadId && !archiveOk ? conversionSource.threadId : canonicalId,
      shouldSwitchAll ? "all" : undefined
    );

    const registrationToast =
      conversionSource?.threadId && !archiveOk
        ? "고객 등록됨 · 원래 기록 정리 필요 — [원래 기록 정리만 다시 시도]를 눌러 주세요."
        : newClientForm.newsletterOptIn && optInPending
        ? "고객 이메일로 수신동의 확인 안내를 발송했습니다 (확인 완료 후 발송 가능)"
        : `${created.clientName} 고객이 등록되었습니다.`;
    setNewClientForm(INITIAL_CLIENT_FORM);
    setIsAnonConversionModal(false);
    setShowNewClientModal(false);
    setNewClientDialogTitle("신규 고객 등록");
    showUndoToast({
      message: registrationToast,
      variant: conversionSource?.threadId && !archiveOk ? "warning" : "success",
    });
  };

  const openEditCustomClientModal = (target: InboxThreadItem) => {
    if (target.id.startsWith("view_")) return;
    setEditClientForm({
      name: target.clientName,
      phone: target.clientPhone,
      email: target.clientEmail || "",
      company: target.clientCompany || "",
      basis: target.transactionalBasis || "",
      grade: target.clientGrade,
      role: target.clientRole || "buyer",
      budget: target.budget || "",
      region:
        target.preferredRegion ||
        (target.preferredRegions || []).join(", "),
      buildingTitle:
        target.buildingTitle === "관심 매물 미지정" ||
        target.buildingTitle === "뉴스레터 구독 고객" ||
        target.buildingTitle === "관심 매물 상담"
          ? ""
          : target.buildingTitle || "",
      freeMemo: target.freeMemo || "",
    });
    setEditingClientOpen(true);
  };

  const handleOpenEditCustomClient = () => {
    if (!activeThread) return;
    openEditCustomClientModal(activeThread);
  };

  const handleUpdateCustomClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !activeThread ||
      activeThread.id.startsWith("view_") ||
      !editClientForm.name.trim()
    ) {
      return;
    }
    const targetThread = activeThread;
    const cleanPhone = sanitizeClientPhone(editClientForm.phone);
    const clientCompany = (editClientForm.company || "").trim();
    const trimmedTitle = editClientForm.buildingTitle.trim();
    const matchedInventory = trimmedTitle
      ? inventory.find((d) => d.title === trimmedTitle || d.buildingId === trimmedTitle)
      : undefined;
    const resolvedBuildingId =
      matchedInventory?.buildingId ??
      (trimmedTitle === targetThread.buildingTitle ? targetThread.buildingId : "");
    const resolvedBuildingTitle =
      trimmedTitle ||
      matchedInventory?.title ||
      (targetThread.id.startsWith("sub_")
        ? targetThread.buildingTitle || "뉴스레터 구독 고객"
        : "관심 매물 미지정");
    const isVip = editClientForm.grade === "VIP";
    const preferredRegions = parsePreferredRegionsList(editClientForm.region);
    const budgetManwon = parseBudgetManwonValue(editClientForm.budget);
    const freeMemo = editClientForm.freeMemo.trim();
    const isDirectCrm =
      targetThread.id.startsWith("custom_") ||
      targetThread.id.startsWith("cli-") ||
      Boolean(targetThread.crmClientId);

    const formSnapshot = { ...editClientForm };
    const apiRes = await postJsonHonest(
      `update_client:${targetThread.id}`,
      "/api/broker/inbox/actions",
      {
        action: isDirectCrm ? "update_client" : "upsert_client",
        clientId: targetThread.crmClientId
          ? targetThread.crmClientId
          : isDirectCrm
          ? targetThread.id
          : "",
        threadId: targetThread.id,
        clientName: formSnapshot.name.trim(),
        clientCompany,
        company: clientCompany,
        clientPhone: cleanPhone,
        clientEmail: formSnapshot.email.trim(),
        transactionalBasis: formSnapshot.basis || undefined,
        clientGrade: formSnapshot.grade,
        isVip,
        clientRole: formSnapshot.role,
        budget: formSnapshot.budget.trim(),
        budgetManwon,
        preferredRegion: formSnapshot.region.trim(),
        preferredRegions,
        freeMemo,
        buildingId: resolvedBuildingId,
        buildingTitle: resolvedBuildingTitle,
        newsletterSubscribed: Boolean(targetThread.newsletterSubscribed),
      },
      "고객 정보 수정에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      targetThread
    );
    if (!apiRes.ok) return;

    const returnedClientId =
      typeof apiRes.data.clientId === "string" && apiRes.data.clientId
        ? apiRes.data.clientId.replace(/^(?:custom[-_]|cli-)/, "")
        : "";
    const resolvedInvItem = resolvedBuildingId
      ? inventory.find((item) => item.buildingId === resolvedBuildingId)
      : undefined;
    const resolvedHasIm = resolvedInvItem?.hasIm ?? targetThread.hasIm ?? true;
    const resolvedHasDealCard = resolvedInvItem?.hasDealCard ?? targetThread.hasDealCard;

    setThreads((prev) => {
      const next = prev.map((t) =>
        t.id === targetThread.id
          ? {
              ...t,
              ...(t.crmClientId || returnedClientId
                ? { crmClientId: t.crmClientId || returnedClientId }
                : {}),
              clientName: formSnapshot.name.trim(),
              clientCompany,
              clientPhone: cleanPhone,
              clientEmail: formSnapshot.email.trim(),
              transactionalBasis: formSnapshot.basis || null,
              hasTransactionalBasis: Boolean(formSnapshot.basis),
              clientGrade: formSnapshot.grade,
              isVip,
              clientRole: formSnapshot.role,
              budget: formSnapshot.budget.trim(),
              budgetManwon,
              preferredRegion: formSnapshot.region.trim(),
              preferredRegions,
              freeMemo,
              buildingId: resolvedBuildingId,
              buildingTitle: resolvedBuildingTitle,
              shareUrl:
                resolvedBuildingId && resolvedBuildingId === t.buildingId && t.shareUrl
                  ? t.shareUrl
                  : resolvedBuildingId
                  ? resolvedHasIm === false
                    ? `/dc/${encodeURIComponent(resolvedBuildingId)}`
                    : t.shareToken
                    ? `/im-lite/${encodeURIComponent(resolvedBuildingId)}?token=${encodeURIComponent(t.shareToken)}`
                    : ""
                  : "",
              ...(resolvedHasIm !== undefined ? { hasIm: resolvedHasIm } : {}),
              ...(resolvedHasDealCard !== undefined ? { hasDealCard: resolvedHasDealCard } : {}),
            }
          : t
      );
      persistThreads(next);
      return next;
    });
    patchThreadDraft(targetThread.id, targetThread, {
      outboundEmail: formSnapshot.email.trim(),
      outboundBasis: formSnapshot.basis,
    });
    setEditingClientOpen(false);
    showUndoToast({
      message: `${formSnapshot.name.trim()} 고객 정보를 수정했습니다.`,
      variant: "success",
    });
  };

  // Delete custom client after ConfirmDeleteModal confirmation + Undo restore
  const handleConfirmDeleteCustomClient = async () => {
    const target = pendingDeleteClient;
    setPendingDeleteClient(null);
    if (!target || !target.id.startsWith("custom_")) return;
    const deletedSnapshot = { ...target };

    const apiRes = await postJsonHonest(
      `delete_client:${deletedSnapshot.id}`,
      "/api/broker/inbox/actions",
      {
        action: "delete_client",
        clientId: deletedSnapshot.id,
        threadId: deletedSnapshot.id,
      },
      "고객 삭제 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      deletedSnapshot
    );
    if (!apiRes.ok) return;

    const remaining = threads.filter((t) => t.id !== deletedSnapshot.id);
    setThreads(remaining);
    persistThreads(remaining);
    setSelectedId(remaining[0]?.id || "");

    showUndoToast({
      message: `${deletedSnapshot.clientName} 고객을 목록에서 삭제했습니다.`,
      variant: "success",
      undoLabel: "되돌리기",
      undoAction: async () => {
        const restoreRes = await postJsonHonest(
          `restore_client:${deletedSnapshot.id}`,
          "/api/broker/inbox/actions",
          {
            action: "upsert_client",
            clientId: deletedSnapshot.id,
            clientName: deletedSnapshot.clientName,
            clientCompany: deletedSnapshot.clientCompany || "",
            company: deletedSnapshot.clientCompany || "",
            clientPhone: deletedSnapshot.clientPhone,
            clientEmail: deletedSnapshot.clientEmail,
            clientGrade: deletedSnapshot.clientGrade,
            isVip: deletedSnapshot.isVip,
            clientRole: deletedSnapshot.clientRole,
            budget: deletedSnapshot.budget,
            budgetManwon: deletedSnapshot.budgetManwon,
            preferredRegion: deletedSnapshot.preferredRegion,
            preferredRegions: deletedSnapshot.preferredRegions,
            freeMemo: deletedSnapshot.freeMemo,
            buildingId: deletedSnapshot.buildingId,
            buildingTitle: deletedSnapshot.buildingTitle,
            newsletterSubscribed: Boolean(deletedSnapshot.newsletterSubscribed),
          },
          "고객 복구에 실패했습니다. 잠시 후 다시 시도해 주세요."
        );
        if (!restoreRes.ok) return;
        setThreads((prev) => {
          if (prev.some((t) => t.id === deletedSnapshot.id)) return prev;
          const next = [deletedSnapshot, ...prev];
          persistThreads(next);
          return next;
        });
        selectThread(deletedSnapshot.id);
      },
    });
  };

  const handleUnarchiveThread = async (targetThread: InboxThreadItem) => {
    const apiRes = await postJsonHonest(
      `unarchive:${targetThread.id}`,
      "/api/broker/inbox/actions",
      {
        action: "unarchive_thread",
        threadId: targetThread.id,
        buildingId: targetThread.buildingId,
      },
      "보관 해제 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      targetThread
    );
    if (!apiRes.ok) return;

    setThreads((prev) => {
      const exists = prev.some((t) => t.id === targetThread.id);
      const next = exists
        ? prev.map((t) =>
            t.id === targetThread.id ? { ...t, isArchived: false } : t
          )
        : [{ ...targetThread, isArchived: false }, ...prev];
      persistThreads(next);
      return next;
    });
    showUndoToast({ message: "목록으로 복원했습니다.", variant: "success" });
  };

  const handleArchiveThread = async (targetThread: InboxThreadItem) => {
    const apiRes = await postJsonHonest(
      `archive:${targetThread.id}`,
      "/api/broker/inbox/actions",
      {
        action: "archive_thread",
        threadId: targetThread.id,
        buildingId: targetThread.buildingId,
      },
      "보관 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      targetThread
    );
    if (!apiRes.ok) return;

    const archivedSnapshot = { ...targetThread };
    const remaining = threads.filter((t) => t.id !== targetThread.id);
    setThreads(remaining);
    persistThreads(remaining);
    const nextVisible = getScopedPoolForSelection(remaining, activeFilter, searchQuery, hotOnly);
    setSelectedId(nextVisible[0]?.id || "");
    showUndoToast({
      message: "목록에서 보관(숨김) 처리했습니다.",
      variant: "success",
      undoLabel: "되돌리기",
      undoAction: async () => {
        await handleUnarchiveThread(archivedSnapshot);
        selectThread(archivedSnapshot.id);
      },
    });
  };

  const handleGenerateAiReply = async (targetThread: InboxThreadItem) => {
    const targetThreadId = targetThread.id;
    const reqId = ++aiReplySeqRef.current;
    latestAiReqByThreadRef.current[targetThreadId] = reqId;
    const targetDraft =
      threadDraftsRef.current[targetThreadId] ?? buildDefaultThreadDraft(targetThread);
    const isInitiallyActive = activeThreadSnapshotRef.current?.id === targetThreadId;
    const baseHeadline = isInitiallyActive ? kakaoHeadlineRef.current : targetDraft.kakaoHeadline;
    const baseBrief = isInitiallyActive ? kakaoBriefRef.current : targetDraft.kakaoBrief;
    const threadDraftHistory = targetDraft.aiReplyHistory;
    const targetAssetKind = isInitiallyActive
      ? outboundAssetKind
      : targetDraft.outboundAssetKind;
    const targetCallNote = isInitiallyActive
      ? callNoteRef.current.trim()
      : targetDraft.callNote.trim();

    setAiLoadingThreadIds((prev) => ({ ...prev, [targetThreadId]: true }));
    patchThreadDraft(targetThreadId, targetThread, { aiReplyError: null, inlineError: null });
    try {
      const lastEventText = targetThread.events?.[0]?.description || "";
      const res = await fetch("/api/broker/inbox/ai-reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientName: targetThread.clientName,
          clientRole: targetThread.clientRole,
          buildingTitle: targetThread.buildingTitle,
          assetKind: targetAssetKind,
          openCount: targetThread.openCount ?? 0,
          lastEventText,
          callNote: targetCallNote || undefined,
          hasIm: targetThread.hasIm,
          avoidReplies: threadDraftHistory,
          attemptSeed: threadDraftHistory.length,
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok: true; result?: { headline?: string; brief?: string } }
        | { ok: false; error?: string }
        | null;

      if (latestAiReqByThreadRef.current[targetThreadId] !== reqId) {
        return;
      }

      if (!res.ok || !json || !json.ok || !json.result?.headline || !json.result?.brief) {
        const errMsg = (json && !json.ok && json.error) || "AI 맞춤 답장을 작성하지 못했습니다.";
        patchThreadDraft(targetThreadId, targetThread, { aiReplyError: errMsg });
        showUndoToast({ message: errMsg, variant: "destructive" });
        return;
      }

      const nextHeadline = json.result.headline;
      const nextBrief = json.result.brief;
      const nextHistory = Array.from(
        new Set([...threadDraftHistory, `${nextHeadline}\n${nextBrief}`])
      ).slice(-5);
      const isSameActiveThread =
        activeThreadSnapshotRef.current?.id === targetThreadId;
      const latestTargetDraft =
        threadDraftsRef.current[targetThreadId] ?? targetDraft;
      const currentHeadlineForTarget = isSameActiveThread
        ? kakaoHeadlineRef.current
        : latestTargetDraft.kakaoHeadline;
      const currentBriefForTarget = isSameActiveThread
        ? kakaoBriefRef.current
        : latestTargetDraft.kakaoBrief;
      const brokerEditedSinceRequest =
        currentHeadlineForTarget !== baseHeadline ||
        currentBriefForTarget !== baseBrief;

      if (!isSameActiveThread || brokerEditedSinceRequest) {
        const candidate: PendingAiCandidate = {
          headline: nextHeadline,
          brief: nextBrief,
          baseHeadline,
          baseBrief,
          requestId: reqId,
        };
        patchThreadDraft(targetThreadId, targetThread, {
          pendingAiCandidate: candidate,
          aiReplyHistory: nextHistory,
          aiReplyError: null,
        });
        showUndoToast({
          message: !isSameActiveThread
            ? `${targetThread.clientName} AI 추천 도착 · 해당 고객으로 돌아가서 비교 후 적용하세요.`
            : "AI 추천 도착 · 비교 후 적용해 주세요.",
          variant: "info",
        });
        return;
      }

      patchThreadDraft(targetThreadId, targetThread, {
        kakaoHeadline: nextHeadline,
        kakaoBrief: nextBrief,
        pendingAiCandidate: null,
        aiReplyHistory: nextHistory,
        aiReplyError: null,
      });
      showUndoToast({
        message: "AI가 고객 맞춤 답장을 작성했습니다.",
        variant: "success",
        undoLabel: "되돌리기",
        undoAction: () => {
          patchThreadDraft(targetThreadId, targetThread, {
            kakaoHeadline: baseHeadline,
            kakaoBrief: baseBrief,
          });
        },
      });
    } catch {
      if (latestAiReqByThreadRef.current[targetThreadId] === reqId) {
        const errMsg = "AI 맞춤 답장 요청 중 오류가 발생했습니다.";
        patchThreadDraft(targetThreadId, targetThread, { aiReplyError: errMsg });
        showUndoToast({ message: errMsg, variant: "destructive" });
      }
    } finally {
      setAiLoadingThreadIds((prev) => {
        const next = { ...prev };
        delete next[targetThreadId];
        return next;
      });
    }
  };

  const handleApplyAiCandidate = () => {
    if (!pendingAiCandidate) return;
    handleKakaoHeadlineDraftChange(pendingAiCandidate.headline);
    handleKakaoBriefDraftChange(pendingAiCandidate.brief);
    setPendingAiCandidate(null);
    patchActiveDraft({ pendingAiCandidate: null });
    showUndoToast({
      message: "AI 추천 문구를 적용했습니다.",
      variant: "success",
    });
  };

  const handleDismissAiCandidate = () => {
    setPendingAiCandidate(null);
    patchActiveDraft({ pendingAiCandidate: null });
  };

  const recommendedDeals = useMemo(
    () => (activeThread ? rankMatchingInventoryDeals(activeThread, inventory, 3) : []),
    [activeThread, inventory]
  );

  const handleApplyRecommendedDeal = useCallback(
    (deal: BrokerInventoryDeal) => {
      const origin =
        typeof window !== "undefined" &&
        window.location?.origin &&
        window.location.origin !== "null"
          ? window.location.origin
          : "";
      const draft = buildRecommendedDealOutreach(
        deal,
        activeThread?.clientName,
        origin
      );
      handleKakaoHeadlineDraftChange(draft.headline);
      handleKakaoBriefDraftChange(draft.brief);
      showUndoToast({
        message: `[${deal.title}] 추천 문구와 링크를 안내 칸에 채웠습니다.`,
        variant: "success",
      });
    },
    [activeThread?.clientName, handleKakaoBriefDraftChange, handleKakaoHeadlineDraftChange, showUndoToast]
  );

  const editorHeaderActions = activeThread ? (
    activeThread.id.startsWith("custom_") ? (
      <>
        <EditorHeaderActionButton
          testId="inbox-header-edit-btn"
          label="수정"
          title={`${activeThread.clientName} 정보 수정`}
          icon={<Pencil className="h-4 w-4" aria-hidden="true" />}
          disabled={Boolean(busyAction)}
          onClick={() => openEditCustomClientModal(activeThread)}
        />
        <EditorHeaderActionButton
          testId="inbox-header-delete-btn"
          label="삭제"
          title={`${activeThread.clientName} 삭제`}
          tone="danger"
          icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
          disabled={Boolean(busyAction)}
          onClick={() => setPendingDeleteClient(activeThread)}
        />
      </>
    ) : !activeThread.id.startsWith("cli-") && !activeThread.id.startsWith("sub_") ? (
      activeThread.isArchived ? (
        <EditorHeaderActionButton
          testId="inbox-header-unarchive-btn"
          label="보관 해제"
          title={`${activeThread.clientName} 보관 해제`}
          icon={<Archive className="h-4 w-4" aria-hidden="true" />}
          disabled={Boolean(busyAction)}
          onClick={() => void handleUnarchiveThread(activeThread)}
        />
      ) : (
        <EditorHeaderActionButton
          testId="inbox-header-archive-btn"
          label="목록에서 보관"
          title={`${activeThread.clientName} 목록에서 보관`}
          icon={<Archive className="h-4 w-4" aria-hidden="true" />}
          disabled={Boolean(busyAction)}
          onClick={() => void handleArchiveThread(activeThread)}
        />
      )
    ) : undefined
  ) : undefined;

  return (
    <>
      {loadError && (
        <div
          role="alert"
          data-testid="inbox-load-error-banner"
          className="mx-auto my-2 flex max-w-6xl flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950"
        >
          <span className="font-semibold">{loadError}</span>
          <button
            type="button"
            data-testid="inbox-load-retry-btn"
            onClick={() => void refreshInboxFromServer()}
            className="min-h-[44px] rounded-lg border border-amber-400 bg-white px-3 py-1 text-sm font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
          >
            다시 시도
          </button>
        </div>
      )}
      <WorkspaceShell
        workspace="inbox"
        listTitle="고객 목록"
        editorTitle="고객 응대"
        previewTitle="고객 정보 · 상담 기록"
        editorHeaderActions={
          <>
            <button
              type="button"
              data-testid="inbox-open-trends-drawer-btn"
              onClick={() => setTrendsDrawerOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-sm font-bold text-[#0F172A] hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <TrendingUp className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
              <span>시장동향</span>
            </button>
            {editorHeaderActions}
          </>
        }
        compactOverflowActions={
          <button
            type="button"
            data-testid="inbox-overflow-trends-drawer-btn"
            data-close-overflow-menu="true"
            onClick={() => setTrendsDrawerOpen(true)}
            className="flex w-full min-h-[44px] items-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm font-bold text-[#0F172A] hover:bg-slate-50 cursor-pointer"
          >
            <TrendingUp className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
            <span>시장동향 서랍 열기</span>
          </button>
        }
        listSlot={
          <InboxListColumn
            threads={threads}
            filteredThreads={filteredThreads}
            pendingCount={pendingCount}
            firstPendingThread={pendingThreads[0]}
            activeThread={activeThread}
            activeFilter={activeFilter}
            searchQuery={searchQuery}
            viewMode={viewMode}
            busyAction={busyAction}
            hotOnly={hotOnly}
            onToggleHotOnly={handleToggleHotOnly}
            onFilterChange={handleFilterChange}
            onSearchChange={handleSearchChange}
            onViewModeChange={setViewMode}
            onSelectThread={(id) => selectThread(id)}
            onOpenNewClientModal={() => {
              anonConversionSourceRef.current = null;
              setIsAnonConversionModal(false);
              setNewClientForm(INITIAL_CLIENT_FORM);
              setNewClientDialogTitle("신규 고객 등록");
              setShowNewClientModal(true);
            }}
            onOpenBulkImportModal={() => setBulkImportOpen(true)}
            hasMoreClients={hasMoreClients}
            loadingMoreClients={loadingMoreClients}
            totalClientsCount={totalClientsCount}
            onLoadMoreClients={handleLoadMoreClients}
            loadError={loadError}
            initialLoading={initialLoading}
            onRetryLoad={() => {
              void refreshInboxFromServer();
            }}
            editionContext={
              activeEditionContext
                ? {
                    ...activeEditionContext,
                    fallbackToSubscribers: editionFallbackToSubscribers,
                  }
                : null
            }
            onClearEditionContext={handleClearEditionContext}
            onShowAllSubscribers={handleShowAllSubscribers}
            onShowAllScope={handleShowAllScope}
            buildingContext={activeBuildingContext}
            onClearBuildingContext={handleClearBuildingContext}
            onViewBuildingAnonymous={() => setBuildingScopeViewMode("anonymous")}
            onViewBuildingInquiries={() => setBuildingScopeViewMode("inquiries")}
            includeArchived={includeArchived}
            onToggleIncludeArchived={handleToggleIncludeArchived}
            actionQueue={actionQueue}
            actionQueueByThreadId={actionQueueByThreadId}
          />
        }
        editorSlot={
          <InboxEditorColumn
            activeThread={activeThread}
            allThreads={threads}
            hasAnyThreads={threads.length > 0}
            isLoading={initialLoading}
            onCreateClient={() => setShowNewClientModal(true)}
            buildingContext={activeBuildingContext}
            editionContext={activeEditionContext}
            hasActiveScopeRestriction={Boolean(
              buildingFilterId ||
                activeEditionContext ||
                activeFilter !== "all" ||
                searchQuery.trim() ||
                hotOnly ||
                includeArchived
            )}
            inventory={inventory}
            permissionBlocked={
              activeThread ? Boolean(permissionBlockedByThreadId[activeThread.id]) : false
            }
            onClearFilterContext={handleShowAllScope}
            onViewBuildingAnonymous={() => setBuildingScopeViewMode("anonymous")}
            onShowAllSubscribers={handleShowAllSubscribers}
            inlineActionError={effectiveInlineError}
            aiReplyError={aiReplyError}
            busyAction={busyAction}
            lastIssuedUrl={
              lastIssuedUrl?.threadId === activeThread?.id ? lastIssuedUrl?.url || "" : ""
            }
            kakaoHeadline={kakaoHeadline}
            kakaoBrief={kakaoBrief}
            callNote={callNote}
            outboundAssetKind={outboundAssetKind}
            outboundEmail={outboundEmail}
            outboundBasis={outboundBasis}
            alimtalkTemplateId={alimtalkTemplateId}
            kakaoPresetKind={kakaoPresetKind}
            copiedBundlePreview={copiedBundlePreview}
            copyBundleFailed={copyBundleFailed}
            pendingAiCandidate={pendingAiCandidate}
            showAlimtalkUpgradeSheet={showAlimtalkUpgradeSheet}
            onKakaoHeadlineChange={handleKakaoHeadlineDraftChange}
            onKakaoBriefChange={handleKakaoBriefDraftChange}
            onCallNoteChange={handleCallNoteDraftChange}
            onSaveCallNote={handleAddCallNote}
            onApproveAndSendIm={handleApproveAndSendIm}
            onRejectRequest={handleRejectRequest}
            onSendMaterial={() => {
              void handlePrepareCopyBundle();
            }}
            onArchiveThread={handleArchiveThread}
            onUnarchiveThread={handleUnarchiveThread}
            onRetryArchiveOnly={handleRetryArchiveOnly}
            onCopyActiveShareLink={handleCopyActiveShareLink}
            onPrepareCopyBundle={handlePrepareCopyBundle}
            onRetryCopyBundle={handleRetryCopyBundle}
            onApplyAiCandidate={handleApplyAiCandidate}
            onDismissAiCandidate={handleDismissAiCandidate}
            onOutboundAssetKindChange={handleOutboundAssetKindDraftChange}
            onOutboundEmailChange={handleOutboundEmailDraftChange}
            onOutboundBasisChange={handleOutboundBasisDraftChange}
            onAlimtalkTemplateChange={setAlimtalkTemplateId}
            onKakaoPresetChange={handleKakaoPresetChange}
            onSendInboxEmail={handleSendInboxEmail}
            onSendInboxAlimtalk={handleSendInboxAlimtalk}
            onCloseAlimtalkUpgradeSheet={() => setShowAlimtalkUpgradeSheet(false)}
            onConfirmLockLink={handleConfirmLockLink}
            onUnlockLink={handleUnlockLink}
            confirmLockOpen={confirmLockOpen}
            lockEntireBuilding={lockEntireBuilding}
            correctionNoticeOpen={correctionNoticeOpen}
            correctionNoticeText={correctionNoticeText}
            onOpenConfirmLock={() => setConfirmLockOpen(true)}
            onCancelConfirmLock={() => {
              setConfirmLockOpen(false);
              setLockEntireBuilding(false);
            }}
            onLockEntireBuildingChange={setLockEntireBuilding}
            onOpenCorrectionNotice={() => setCorrectionNoticeOpen(true)}
            onCancelCorrectionNotice={() => setCorrectionNoticeOpen(false)}
            onCorrectionNoticeTextChange={setCorrectionNoticeText}
            onPublishCorrectionNotice={() => handlePublishCorrectionNotice()}
            onClearCorrectionNotice={() => handleClearCorrectionNotice()}
            onCopyClientEmail={handleCopyClientEmail}
            onGenerateAiReply={handleGenerateAiReply}
            onConvertAnonToClient={handleConvertAnonToClient}
            recommendedDeals={recommendedDeals}
            onApplyRecommendedDeal={handleApplyRecommendedDeal}
            aiReplyLoading={activeAiReplyLoading}
            aiReplyCount={aiReplyHistory.length}
            actionQueueItem={
              activeThread ? actionQueueByThreadId.get(activeThread.id) ?? null : null
            }
            onOpenEditCustomClient={handleOpenEditCustomClient}
            embedTimeline={true}
            noteSaveFailure={noteSaveFailure}
            callbackAt={callbackAt}
            callbackAction={callbackAction}
            onCallbackAtChange={handleCallbackAtDraftChange}
            onCallbackActionChange={handleCallbackActionDraftChange}
            onRetryCallNote={handleRetryCallNote}
            onUpdateCallbackStatus={handleUpdateCallbackStatus}
            onToggleNewsletter={handleToggleNewsletter}
            onRequestDeleteCustomClient={() => {
              if (activeThread && activeThread.id.startsWith("custom_")) {
                setPendingDeleteClient(activeThread);
              }
            }}
          />
        }
        hidePreviewColumn={true}
        previewSlot={null}
        primaryActionSlot={null}
        selectedBuildingId={selectedId || activeThread?.id || null}
        selectedLabel={activeThread?.clientName}
        navBadges={{ inbox: pendingCount }}
        previewDrawerLabel="고객 정보 · 상담 기록"
        mobileTabLabels={{ editor: "자료·메시지", preview: "기록·고객정보" }}
        mobileStartOnList={mobileStayOnList}
      />

      <ContactBulkImportModal
        open={bulkImportOpen}
        onOpenChange={setBulkImportOpen}
        onImported={async (res) => {
          await refreshInboxFromServer({ switchToAllOnImport: true });
          showUndoToast({
            message: `명단 ${res.importedCount + res.updatedCount}건을 고객 소통에 등록했습니다.`,
            variant: "success",
          });
        }}
      />

      <ConfirmDeleteModal
        isOpen={Boolean(pendingDeleteClient)}
        title={
          pendingDeleteClient &&
          (pendingDeleteClient.isVip === true || pendingDeleteClient.clientGrade === "VIP")
            ? `VIP 고객 '${pendingDeleteClient.clientName}' 항목을 삭제할까요?`
            : `'${pendingDeleteClient?.clientName || "고객"}' 항목을 삭제할까요?`
        }
        description={
          pendingDeleteClient &&
          (pendingDeleteClient.isVip === true || pendingDeleteClient.clientGrade === "VIP")
            ? "중요 VIP 고객의 연락처·메모·발송 이력이 목록에서 삭제됩니다. (직후 하단 되돌리기 알림으로 복구 가능)"
            : "삭제한 직후 화면 하단의 [되돌리기] 버튼으로 바로 복구할 수 있습니다."
        }
        confirmLabel="고객 삭제"
        cancelLabel="취소"
        requireMatchText={
          pendingDeleteClient &&
          (pendingDeleteClient.isVip === true || pendingDeleteClient.clientGrade === "VIP")
            ? pendingDeleteClient.clientName
            : undefined
        }
        matchInputLabel="VIP 고객을 삭제하려면 아래 고객 성함을 그대로 입력해 주세요."
        onCancel={() => setPendingDeleteClient(null)}
        onConfirm={handleConfirmDeleteCustomClient}
      />

      <InboxEditClientModal
        open={editingClientOpen && Boolean(activeThread)}
        values={editClientForm}
        busyAction={busyAction}
        onChange={(patch) =>
          setEditClientForm((prev) => ({ ...prev, ...patch }))
        }
        onClose={() => setEditingClientOpen(false)}
        onSubmit={handleUpdateCustomClient}
      />

      <InboxNewClientModal
        open={showNewClientModal}
        values={newClientForm}
        inventory={inventory}
        existingThreads={threads}
        busyAction={busyAction}
        dialogTitle={newClientDialogTitle}
        isAnonConversion={isAnonConversionModal}
        onLinkExistingClient={handleLinkExistingClient}
        onSwitchToBulkImport={() => setBulkImportOpen(true)}
        onChange={(patch) =>
          setNewClientForm((prev) => ({ ...prev, ...patch }))
        }
        onClose={() => {
          anonConversionSourceRef.current = null;
          setIsAnonConversionModal(false);
          setShowNewClientModal(false);
          setNewClientDialogTitle("신규 고객 등록");
        }}
        onSubmit={handleCreateCustomClient}
      />

      <ContextualMarketTrendsDrawer
        open={trendsDrawerOpen}
        onClose={() => setTrendsDrawerOpen(false)}
        workspace="inbox"
        contextHintText={activeThread?.preferredRegion || ""}
        onInsertFact={(payload) => {
          void copyText(payload.formattedSnippet);
          showUndoToast({
            message: `[${payload.regionLabel} · ${payload.label}] 시황 문구를 복사했습니다.`,
            variant: "success",
          });
        }}
      />
    </>
  );
}

export default function InboxWorkspacePage(props: InboxWorkspacePageProps = {}) {
  return (
    <UndoToastProvider>
      <Suspense
        fallback={
          <div className="p-8 text-center text-base text-slate-500">
            고객 소통을 불러오는 중...
          </div>
        }
      >
        <InboxWorkspaceInner {...props} />
      </Suspense>
    </UndoToastProvider>
  );
}
