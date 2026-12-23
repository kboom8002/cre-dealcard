import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/supabase/service";
import {
  listAllQuickImRecords,
  isDealCardDeleted,
} from "@/lib/im-lite/quick-generate-store";
import { allowDealPublicMemoryFallback } from "@/lib/im-lite/im-public-guard";
import {
  listWorkspaceItemsForOwner,
  type WorkspaceItemRecord,
} from "@/lib/workspace/workspace-repository";
import { computeBrokerInboxPendingCount } from "@/lib/inbox/inbox-pending-count";
import { computeBrokerStatutoryCompleteness } from "@/lib/legal/broker-statutory-disclosure";
import {
  CANONICAL_IM_FETCH_LIMITS,
  WORKSPACE_SUMMARY_ACTIVITY_TYPES,
  buildImAliasSet,
  isSampleImSeedId,
  normalizeCanonicalImAlias,
  selectCanonicalImRepresentatives,
  stripImPrefixFromUuid,
  type CanonicalImCandidate,
} from "@/domain/im/canonical-im-collection";
import {
  selectTodayScheduledCallbacksKst,
  type CallbackActivityRow,
} from "@/domain/inbox/callback-schedule";
import { countActiveDealcardsAndMemos } from "@/lib/broker/dealcard-count";
import {
  resolveWorkspaceEntityDisplayTitle,
  stripInternalTestPrefix,
} from "@/lib/workspace/entity-display";

export function resolveHomeImDisplayTitle(imRep: {
  name?: string | null;
  address?: string | null;
  area_signal?: string | null;
}): string {
  return resolveWorkspaceEntityDisplayTitle({
    title: imRep.name,
    address: imRep.address,
    areaSignal: imRep.area_signal,
    fallback: "작업 중인 제안서(IM)",
  });
}

/**
 * P2-1: 홈 활동 목록의 뉴스레터 호수 라벨(`W51-2026`, `2026-12-19`, `2026-12`)을
 * 사람이 바로 읽을 수 있는 한국어 주기 태그로 변환한다.
 */
export function formatReadableEditionTag(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  const weekMatch = /^W(\d{1,2})-(\d{4})$/i.exec(trimmed);
  if (weekMatch) {
    return "주간호";
  }
  const dayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dayMatch) {
    const month = Number(dayMatch[2]);
    const day = Number(dayMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${month}월 ${day}일 일간호`;
    }
  }
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (monthMatch) {
    const month = Number(monthMatch[2]);
    if (month >= 1 && month <= 12) {
      return `${month}월 월간호`;
    }
  }
  return trimmed;
}

export interface BrokerHomeStatutoryStatus {
  isComplete: boolean;
  filledCount: number;
  totalCount: number;
  missingLabels: string[];
  initialValues: {
    displayName: string;
    company: string;
    representativeName: string;
    officeRegNumber: string;
    officeAddress: string;
    phone: string;
  };
}

export interface BrokerHomeResumeItem {
  id: string;
  title: string;
  editionLabel?: string | null;
  disambiguator?: string | null;
  timeAgo: string;
  href: string;
  statusText?: string;
  hasConfirmedDelivery?: boolean;
  kind?: "dealcard" | "im" | "magazine";
}

export interface BrokerHomeScheduledCallback {
  id: string;
  threadId: string;
  clientName: string;
  buildingTitle: string;
  callbackAt: string;
  callbackLabel: string;
  actionLabel: string;
  note: string;
}

export interface BrokerHomePendingRequestPreview {
  count: number;
  clientName?: string;
  buildingTitle?: string;
  timeAgo?: string;
}

export interface BrokerHomeHealthStatus {
  dealsOk: boolean;
  imOk?: boolean;
  magazineOk: boolean;
  inboxOk: boolean;
  fetchedAt: string;
}

export interface BrokerDoorBadge {
  count: number;
  label: string;
  href: string;
  highlight?: boolean;
  isError?: boolean;
}

export interface BrokerDoorConfig {
  id: "dealcards" | "im" | "magazine" | "inbox";
  title: string;
  subtitle: string;
  href: string;
  icon: string;
  badge: BrokerDoorBadge;
  shortcutNumber: number;
}

export interface BrokerHomeTrendHighlight {
  headline: string;
  periodLabel: string;
  regionLabel: string;
  href: string;
  synthetic?: boolean;
}

export interface AggregatedBrokerHomeData {
  userId?: string;
  profile: {
    displayName: string;
    photoUrl: string | null;
    role: string;
  };
  statutory?: BrokerHomeStatutoryStatus;
  resumeItem: BrokerHomeResumeItem | null;
  recentActivities?: BrokerHomeResumeItem[];
  pendingRequestPreview?: BrokerHomePendingRequestPreview | null;
  scheduledCallbacks?: BrokerHomeScheduledCallback[];
  health?: BrokerHomeHealthStatus;
  imTruncated?: boolean;
  trendHighlight?: BrokerHomeTrendHighlight | null;
  doors: {
    dealcards: BrokerDoorConfig;
    im: BrokerDoorConfig;
    magazine: BrokerDoorConfig;
    inbox: BrokerDoorConfig;
  };
}

interface ActivityEventRow {
  id?: string;
  entity_type?: string | null;
  event_type?: string | null;
  entity_id?: string | null;
  actor_id?: string | null;
  metadata?: Record<string, unknown> | null;
  created_at?: string | null;
}

interface DbBuildingRow {
  id?: string | null;
  owner_id?: string | null;
  area_signal?: string | null;
  asset_type?: string | null;
  price_band?: string | null;
  fit_summary?: string | null;
  status?: string | null;
  updated_at?: string | null;
  layers?: Record<string, unknown> | null;
}

interface MergedBuildingRow {
  id: string;
  canonicalId?: string;
  buildingId?: string | null;
  legacyId?: string | null;
  aliases?: string[];
  ownerId?: string;
  address?: string;
  name: string;
  area_signal: string;
  created_at?: string | null;
  updated_at?: string | null;
  content_updated_at?: string | null;
  status: string;
  hasUnpublishedEdits?: boolean;
  isSample?: boolean;
  kind?: "dealcard" | "im";
}

interface HomeImCandidateRow extends CanonicalImCandidate {
  id: string;
  buildingId: string;
  name: string;
  address?: string;
  area_signal: string;
  contentUpdatedAt?: string | null;
  hasUnpublishedEdits?: boolean;
}

type LooseQuery = {
  then?: unknown;
  limit?: (n: number) => unknown;
  data?: unknown;
  error?: unknown;
};

async function safeResolveList<T = Record<string, unknown>>(
  rawQuery: unknown,
  limitHint = 200,
): Promise<{ data: T[]; error: unknown }> {
  if (!rawQuery || typeof rawQuery !== "object") {
    return { data: [], error: null };
  }
  let q = rawQuery as LooseQuery;
  if (typeof q.then !== "function" && typeof q.limit === "function") {
    try {
      q = q.limit(limitHint) as LooseQuery;
    } catch {
      return { data: [], error: null };
    }
  }
  if (q && typeof q.then === "function") {
    try {
      const res = (await (q as unknown as Promise<{ data?: T[] | null; error?: unknown }>)) ?? {};
      return {
        data: Array.isArray(res.data) ? res.data : [],
        error: res.error ?? null,
      };
    } catch (err) {
      return { data: [], error: err };
    }
  }
  if (Array.isArray(q.data)) {
    return { data: q.data as T[], error: q.error ?? null };
  }
  return { data: [], error: null };
}

/**
 * Formats a relative time string (Korean)
 */
function formatRelativeTime(dateString: string | null | undefined): string {
  if (!dateString) return "방금";
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffDay > 30) return `${Math.floor(diffDay / 30)}달 전`;
  if (diffDay > 0) return diffDay === 1 ? "어제" : `${diffDay}일 전`;
  if (diffHour > 0) return `${diffHour}시간 전`;
  if (diffMin > 0) return `${diffMin}분 전`;
  return "방금";
}

/**
 * Computes pending inbox count matching `/api/broker/inbox/pending-count` (`WorkspaceShell`)
 * and `/broker/w/inbox` (`IM 승인 대기 N건`) via single canonical SSOT `computeBrokerInboxPendingCount`.
 */
export async function getInboxPendingCount(
  supabase: SupabaseClient,
  userId: string,
  preloaded?: {
    wsItems?: WorkspaceItemRecord[];
    dbBuildingsRaw?: DbBuildingRow[];
    activities?: ActivityEventRow[];
    throwOnQueryError?: boolean;
  },
): Promise<number> {
  return computeBrokerInboxPendingCount(supabase, userId, preloaded);
}

async function fetchBrokerStatutorySummaryRow(
  dbClient: SupabaseClient,
  userId: string,
): Promise<Record<string, unknown>> {
  try {
    const q1 = dbClient
      .from("broker_profiles")
      .select("slug, office_reg_number, office_address, representative_name")
      .eq("user_id", userId);
    const r1 =
      q1 && typeof (q1 as unknown as { maybeSingle?: () => unknown }).maybeSingle === "function"
        ? await (q1 as unknown as { maybeSingle: () => Promise<{ data?: unknown; error?: { code?: string } | null }> }).maybeSingle()
        : await (q1 as unknown as Promise<{ data?: unknown; error?: { code?: string } | null }>);
    if (r1?.error && (r1.error.code === "42703" || r1.error.code === "PGRST204")) {
      const q2 = dbClient
        .from("broker_profiles")
        .select("office_reg_number, office_address, representative_name")
        .eq("user_id", userId);
      const r2 =
        q2 && typeof (q2 as unknown as { maybeSingle?: () => unknown }).maybeSingle === "function"
          ? await (q2 as unknown as { maybeSingle: () => Promise<{ data?: unknown; error?: { code?: string } | null }> }).maybeSingle()
          : await (q2 as unknown as Promise<{ data?: unknown; error?: { code?: string } | null }>);
      if (r2?.error && (r2.error.code === "42703" || r2.error.code === "PGRST204")) {
        const q3 = dbClient
          .from("broker_profiles")
          .select("office_reg_number")
          .eq("user_id", userId);
        const r3 =
          q3 && typeof (q3 as unknown as { maybeSingle?: () => unknown }).maybeSingle === "function"
            ? await (q3 as unknown as { maybeSingle: () => Promise<{ data?: unknown }> }).maybeSingle()
            : await (q3 as unknown as Promise<{ data?: unknown }>);
        if (r3?.data && typeof r3.data === "object") {
          return r3.data as Record<string, unknown>;
        }
        return {};
      }
      if (r2?.data && typeof r2.data === "object") {
        return r2.data as Record<string, unknown>;
      }
      return {};
    }
    if (r1?.data && typeof r1.data === "object") {
      return r1.data as Record<string, unknown>;
    }
  } catch {
    // Non-blocking fallback when schema/mock omits broker_profiles columns
  }
  return {};
}

/**
 * WP-P2-08 & WP-7.5A: Aggregated Broker Home Data Fetcher
 */
export async function getAggregatedBrokerHomeData(
  supabase: SupabaseClient,
  userId: string,
): Promise<AggregatedBrokerHomeData> {
  let dbClient: SupabaseClient = supabase;
  if (Boolean((supabase as unknown as { auth?: unknown })?.auth)) {
    try {
      dbClient = createServiceClient();
    } catch {
      dbClient = supabase;
    }
  }

  const HOME_LIFECYCLE_TOMBSTONE_TYPES = [
    "dealcard_deleted",
    "deal_deleted",
    "dealcard_restored",
    "im_deleted",
    "im_restored",
  ];
  const SAMPLE_SEED_LEGACY_SET = new Set([
    "bld-01",
    "bld-02",
    "bld-03",
    "im-doc-01",
    "im-doc-02",
    "im-doc-03",
  ]);
  const normalizeImBuildingAlias = (raw?: string | null): string => {
    const s = String(raw || "").trim();
    const m = s.match(/^im-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
    return m ? m[1] : s;
  };

  let lifecycleQuery: any = dbClient
    .from("activity_events")
    .select("id, entity_type, event_type, entity_id, actor_id, metadata, created_at")
    .or(`actor_id.eq.${userId},broker_id.eq.${userId}`);
  if (lifecycleQuery && typeof lifecycleQuery.in === "function") {
    lifecycleQuery = lifecycleQuery.in("event_type", HOME_LIFECYCLE_TOMBSTONE_TYPES);
  }
  if (lifecycleQuery && typeof lifecycleQuery.order === "function") {
    lifecycleQuery = lifecycleQuery.order("created_at", { ascending: false });
  }
  if (lifecycleQuery && typeof lifecycleQuery.limit === "function") {
    lifecycleQuery = lifecycleQuery.limit(CANONICAL_IM_FETCH_LIMITS.lifecycleEvents);
  }

  let wsActivityQuery: any = dbClient
    .from("activity_events")
    .select("id, entity_type, event_type, entity_id, actor_id, metadata, created_at");
  if (wsActivityQuery && typeof wsActivityQuery.eq === "function") {
    wsActivityQuery = wsActivityQuery.eq("actor_id", userId);
  }
  if (wsActivityQuery && typeof wsActivityQuery.in === "function") {
    wsActivityQuery = wsActivityQuery.in("event_type", [...WORKSPACE_SUMMARY_ACTIVITY_TYPES]);
  }
  if (wsActivityQuery && typeof wsActivityQuery.order === "function") {
    wsActivityQuery = wsActivityQuery.order("created_at", { ascending: false });
  }
  if (wsActivityQuery && typeof wsActivityQuery.limit === "function") {
    wsActivityQuery = wsActivityQuery.limit(CANONICAL_IM_FETCH_LIMITS.summaryActivityEvents);
  }

  let cbQuery: any = dbClient
    .from("activity_events")
    .select("id, entity_type, event_type, entity_id, actor_id, metadata, created_at");
  const canQueryCallbacks =
    cbQuery && typeof cbQuery.in === "function" && typeof cbQuery.or === "function";
  if (canQueryCallbacks) {
    cbQuery = cbQuery
      .or(`actor_id.eq.${userId},broker_id.eq.${userId}`)
      .in("event_type", ["call_note_recorded", "callback_status_updated"])
      .order("created_at", { ascending: false })
      .limit(200);
  }

  const [profileRes, brokerRow, buildingsRes, activityRes, lifecycleRes, wsActivityRes, wsRes, cbResEarly] = await Promise.all([
    dbClient
      .from("profiles")
      .select("display_name, photo_url, role, company, phone")
      .eq("id", userId)
      .maybeSingle(),
    fetchBrokerStatutorySummaryRow(dbClient, userId),
    dbClient
      .from("building_ssot_lite")
      .select("id, owner_id, area_signal, asset_type, price_band, fit_summary, status, updated_at, layers")
      .neq("status", "archived")
      .eq("owner_id", userId)
      .order("updated_at", { ascending: false })
      .limit(CANONICAL_IM_FETCH_LIMITS.buildings + 1),
    dbClient
      .from("activity_events")
      .select("id, entity_type, event_type, entity_id, actor_id, metadata, created_at")
      .or(`actor_id.eq.${userId},broker_id.eq.${userId}`)
      .order("created_at", { ascending: false })
      .limit(200),
    safeResolveList<ActivityEventRow>(
      lifecycleQuery,
      CANONICAL_IM_FETCH_LIMITS.lifecycleEvents,
    ).catch(() => ({
      data: [] as ActivityEventRow[],
      error: null,
    })),
    safeResolveList<ActivityEventRow>(
      wsActivityQuery,
      CANONICAL_IM_FETCH_LIMITS.summaryActivityEvents,
    ).catch(() => ({
      data: [] as ActivityEventRow[],
      error: null,
    })),
    listWorkspaceItemsForOwner(dbClient, {
      ownerId: userId,
      limit: CANONICAL_IM_FETCH_LIMITS.workspaceItems + 1,
      includeArchived: true,
      excludePublishedSnapshot: true,
    }).catch(() => ({
      items: [] as WorkspaceItemRecord[],
      tableAvailable: false,
    })),
    canQueryCallbacks
      ? Promise.resolve(cbQuery).catch(() => ({ data: [] as CallbackActivityRow[], error: null }))
      : Promise.resolve({ data: [] as CallbackActivityRow[], error: null }),
  ]);

  const profileData = (profileRes?.data ?? {}) as Record<string, unknown>;
  const profile = {
    displayName: (typeof profileData.display_name === "string" && profileData.display_name) || "중개사",
    photoUrl: (typeof profileData.photo_url === "string" && profileData.photo_url) || null,
    role: (typeof profileData.role === "string" && profileData.role) || "broker",
  };

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const brokerSlug =
    typeof brokerRow.slug === "string" && brokerRow.slug.trim()
      ? brokerRow.slug.trim()
      : null;

  const initialDisplayName =
    typeof profileData.display_name === "string" ? profileData.display_name : "";
  const initialCompany =
    typeof profileData.company === "string" ? profileData.company : "";
  const initialPhone =
    typeof profileData.phone === "string" ? profileData.phone : "";
  const initialRepName =
    typeof brokerRow.representative_name === "string" ? brokerRow.representative_name : "";
  const initialOfficeRegNumber =
    typeof brokerRow.office_reg_number === "string" ? brokerRow.office_reg_number : "";
  const initialOfficeAddress =
    typeof brokerRow.office_address === "string" ? brokerRow.office_address : "";

  const completeness = computeBrokerStatutoryCompleteness({
    company: initialCompany || null,
    office_address: initialOfficeAddress || null,
    phone: initialPhone || null,
    office_reg_number: initialOfficeRegNumber || null,
    representative_name: initialRepName || null,
    display_name: initialDisplayName || null,
  });

  const statutory: BrokerHomeStatutoryStatus = {
    isComplete: completeness.isComplete,
    filledCount: completeness.filledCount,
    totalCount: completeness.totalCount,
    missingLabels: completeness.missingLabels,
    initialValues: {
      displayName: initialDisplayName,
      company: initialCompany,
      representativeName: initialRepName,
      officeRegNumber: initialOfficeRegNumber,
      officeAddress: initialOfficeAddress,
      phone: initialPhone,
    },
  };

  const allowMem = allowDealPublicMemoryFallback();
  const rawActivities = (activityRes.data || []) as ActivityEventRow[];
  const dedupeAndSortActivities = (rows: ActivityEventRow[]): ActivityEventRow[] => {
    const seen = new Set<string>();
    const combined: ActivityEventRow[] = [];
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const metaObj = (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<string, unknown>;
      const key = row.id
        ? String(row.id)
        : `${row.event_type || ""}:${row.entity_id || ""}:${row.created_at || ""}:${metaObj.building_id || metaObj.im_id || ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(row);
    }
    combined.sort(
      (a, b) =>
        new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
    );
    return combined;
  };
  const activities = dedupeAndSortActivities([
    ...rawActivities,
    ...(wsActivityRes.data || []),
    ...(lifecycleRes.data || []),
  ]);
  const workspaceActivities = dedupeAndSortActivities([
    ...(wsActivityRes.data || []),
    ...(lifecycleRes.data || []),
  ]);
  const rawWsItemsOwner = (wsRes.items || []).filter((item) => item.ownerId === userId);
  const wsTruncated = rawWsItemsOwner.length > CANONICAL_IM_FETCH_LIMITS.workspaceItems;
  const wsItemsAll = wsTruncated
    ? rawWsItemsOwner.slice(0, CANONICAL_IM_FETCH_LIMITS.workspaceItems)
    : rawWsItemsOwner;
  const wsItems = wsItemsAll.filter((item) => !item.deletedAt && item.status !== "archived");

  const activeDealAliasSet = new Set<string>();
  const activeImAliasSet = new Set<string>();
  const activeWsDealUpdatedMs = new Map<string, number>();
  const activeWsImUpdatedMs = new Map<string, number>();

  for (const activeIt of wsItems) {
    const payloadObj = (activeIt.draftPayload || {}) as Record<string, unknown>;
    const innerIm = (
      payloadObj.imItem && typeof payloadObj.imItem === "object"
        ? payloadObj.imItem
        : payloadObj
    ) as Record<string, unknown>;
    const innerImId = typeof innerIm.id === "string" ? innerIm.id.trim() : "";
    const updMs = new Date(activeIt.updatedAt || 0).getTime();
    const rawAliases = [
      activeIt.id,
      activeIt.buildingId,
      activeIt.legacyId,
      activeIt.kind === "im" ? normalizeImBuildingAlias(activeIt.legacyId) : "",
      activeIt.kind === "im" ? innerImId : "",
    ].filter((x): x is string => Boolean(x));

    if (activeIt.kind === "dealcard") {
      for (const alias of rawAliases) {
        activeDealAliasSet.add(alias);
        const prevMs = activeWsDealUpdatedMs.get(alias) ?? 0;
        if (updMs > prevMs) activeWsDealUpdatedMs.set(alias, updMs);
      }
    } else if (activeIt.kind === "im") {
      for (const alias of rawAliases) {
        activeImAliasSet.add(alias);
        const prevMs = activeWsImUpdatedMs.get(alias) ?? 0;
        if (updMs > prevMs) activeWsImUpdatedMs.set(alias, updMs);
      }
    }
  }

  const deletedBuildingIds = new Set<string>();
  const restoredOrActiveBuildingIds = new Set<string>();
  const customUpsertedBuildings = new Map<
    string,
    MergedBuildingRow & { aliases: string[] }
  >();
  const deletedImIds = new Set<string>();
  const restoredImIds = new Set<string>();
  const customImActivityMap = new Map<string, HomeImCandidateRow>();

  for (const item of wsItemsAll) {
    if (item.deletedAt || item.status === "archived") {
      const aliases = [
        item.id,
        item.buildingId,
        item.legacyId,
        item.kind === "im" ? normalizeImBuildingAlias(item.legacyId) : "",
      ].filter((x): x is string => Boolean(x));
      if (item.kind === "im") {
        aliases.forEach((k) => {
          if (!activeImAliasSet.has(k)) deletedImIds.add(k);
        });
      } else if (item.kind === "dealcard") {
        aliases.forEach((k) => {
          if (!activeDealAliasSet.has(k)) deletedBuildingIds.add(k);
        });
      }
    }
  }

  for (const act of workspaceActivities) {
    const meta = (
      act.metadata && typeof act.metadata === "object" ? act.metadata : {}
    ) as Record<string, unknown>;
    const bId = String(meta.building_id || act.entity_id || "").trim();
    const canonicalMetaId = typeof meta.canonical_id === "string" ? meta.canonical_id.trim() : "";
    const legacyMetaId = typeof meta.legacy_id === "string" ? meta.legacy_id.trim() : "";
    const imMetaId = typeof meta.im_id === "string" ? meta.im_id.trim() : "";
    if (!bId || bId === userId) continue;

    const dcAliases = Array.from(
      new Set([bId, canonicalMetaId, legacyMetaId].filter((v) => Boolean(v) && v !== userId)),
    );

    if (act.event_type === "dealcard_deleted" || act.event_type === "deal_deleted") {
      const actMs = new Date(act.created_at || 0).getTime();
      for (const alias of dcAliases) {
        const activeWsMs = activeWsDealUpdatedMs.get(alias);
        if (typeof activeWsMs === "number" && actMs > 0 && activeWsMs > actMs + 2000) {
          continue;
        }
        if (!restoredOrActiveBuildingIds.has(alias)) deletedBuildingIds.add(alias);
      }
    } else if (
      act.event_type === "dealcard_restored" ||
      act.event_type === "dealcard_upserted"
    ) {
      if (!dcAliases.some((alias) => deletedBuildingIds.has(alias))) {
        for (const alias of dcAliases) {
          restoredOrActiveBuildingIds.add(alias);
        }
        if (meta.card4 && typeof meta.card4 === "object" && !customUpsertedBuildings.has(bId)) {
          const c4 = meta.card4 as Record<string, unknown>;
          customUpsertedBuildings.set(bId, {
            id: bId,
            aliases: dcAliases,
            name: `${c4.region || "새"} ${c4.use || "딜카드"}`.trim(),
            area_signal: String(c4.region || "서울 핵심 권역"),
            updated_at: act.created_at ?? null,
            status: meta.status === "sent" ? "published" : "draft",
            kind: "dealcard",
          });
        }
      }
    } else if (act.event_type === "im_deleted") {
      const actMs = new Date(act.created_at || 0).getTime();
      const targetImAliases = imMetaId && imMetaId !== bId
        ? [imMetaId, normalizeImBuildingAlias(imMetaId), ...(activeImAliasSet.has(bId) ? [] : [bId])]
        : [bId, imMetaId, normalizeImBuildingAlias(imMetaId)];
      for (const alias of targetImAliases.filter(Boolean)) {
        const activeWsMs = activeWsImUpdatedMs.get(alias);
        if (typeof activeWsMs === "number" && actMs > 0 && activeWsMs > actMs + 2000) {
          continue;
        }
        if (!restoredImIds.has(alias)) deletedImIds.add(alias);
      }
    } else if (act.event_type === "im_restored" || act.event_type === "im_upserted") {
      const hasValidPayload = Boolean(meta.im_item && typeof meta.im_item === "object");
      if (!hasValidPayload) continue;
      const imItemObj = meta.im_item as Record<string, unknown>;
      const actImKey = String(imMetaId || imItemObj.id || bId).trim();
      const normImBld = normalizeImBuildingAlias(actImKey || bId);
      if (!deletedImIds.has(actImKey) && !deletedImIds.has(bId) && !deletedImIds.has(normImBld)) {
        restoredImIds.add(actImKey || normImBld || bId);
        if (bId) restoredImIds.add(bId);
        if (actImKey && !customImActivityMap.has(actImKey)) {
          const actBldId = String(imItemObj.buildingId || bId || actImKey).trim();
          const actTitle = String(imItemObj.title || imItemObj.address || "작업 중인 IM").trim();
          const actAddr = typeof imItemObj.address === "string" ? imItemObj.address.trim() : "";
          const rawActOwnerId =
            typeof imItemObj.ownerId === "string" && imItemObj.ownerId.trim()
              ? imItemObj.ownerId.trim()
              : undefined;
          const rawActOwnerUserId =
            typeof imItemObj.ownerUserId === "string" && imItemObj.ownerUserId.trim()
              ? imItemObj.ownerUserId.trim()
              : undefined;
          customImActivityMap.set(actImKey, {
            id: actImKey,
            buildingId: actBldId,
            documentId:
              typeof imItemObj.documentId === "string" ? imItemObj.documentId.trim() : null,
            name: actTitle,
            address: actAddr || undefined,
            area_signal: actAddr || actTitle || "서울 핵심 권역",
            status: typeof imItemObj.status === "string" ? imItemObj.status : "draft",
            updatedAt: act.created_at ?? null,
            createdAt: act.created_at ?? null,
            ownerId: rawActOwnerId || (rawActOwnerUserId ? undefined : userId),
            ...(rawActOwnerUserId ? { ownerUserId: rawActOwnerUserId } : {}),
            ...(imItemObj.isSample ? { isSample: true } : {}),
            source: "activity_event",
          });
        }
      }
    }
  }

  const canonicalDealMap = new Map<string, MergedBuildingRow>();
  const seenDealAliases = new Set<string>();
  const wsImCandidates: HomeImCandidateRow[] = [];

  for (const item of wsItems) {
    if (
      (item.legacyId && SAMPLE_SEED_LEGACY_SET.has(item.legacyId)) ||
      SAMPLE_SEED_LEGACY_SET.has(item.id) ||
      (item.buildingId && SAMPLE_SEED_LEGACY_SET.has(item.buildingId))
    ) {
      continue;
    }
    const normalizedImLegacyBld =
      item.kind === "im" ? normalizeImBuildingAlias(item.legacyId) : "";
    const aliases = [
      item.id,
      item.buildingId,
      item.legacyId,
      normalizedImLegacyBld,
    ].filter((x): x is string => Boolean(x));

    const canonicalKey =
      item.buildingId ||
      (normalizedImLegacyBld && normalizedImLegacyBld !== item.legacyId
        ? normalizedImLegacyBld
        : "") ||
      item.legacyId ||
      item.id;

    if (item.kind === "dealcard") {
      if (aliases.some((a) => deletedBuildingIds.has(a))) {
        continue;
      }
      const payload = (item.draftPayload || {}) as Record<string, unknown>;
      const contentUpdatedAt =
        typeof payload.contentUpdatedAt === "string" && payload.contentUpdatedAt.trim()
          ? payload.contentUpdatedAt.trim()
          : item.updatedAt;
      const row: MergedBuildingRow = {
        id: canonicalKey,
        canonicalId: item.id,
        buildingId: item.buildingId,
        legacyId: item.legacyId,
        aliases,
        ownerId: item.ownerId,
        address: item.address || undefined,
        name: item.title || item.address || "작업 중인 딜카드",
        area_signal: item.address || item.title || "서울 핵심 권역",
        created_at: item.createdAt,
        updated_at: item.updatedAt,
        content_updated_at: contentUpdatedAt,
        status: item.status,
        hasUnpublishedEdits: Boolean(payload.hasUnpublishedEdits),
        kind: item.kind,
      };
      if (!canonicalDealMap.has(canonicalKey)) {
        canonicalDealMap.set(canonicalKey, row);
        aliases.forEach((k) => seenDealAliases.add(k));
        restoredOrActiveBuildingIds.add(canonicalKey);
      }
    } else if (item.kind === "im") {
      const payload = (item.draftPayload || {}) as Record<string, unknown>;
      const imObj = (
        payload.imItem && typeof payload.imItem === "object" ? payload.imItem : payload
      ) as Record<string, unknown>;
      const inferredBldUuid =
        normalizedImLegacyBld ||
        stripImPrefixFromUuid(typeof imObj.id === "string" ? imObj.id : "") ||
        stripImPrefixFromUuid(typeof imObj.buildingId === "string" ? imObj.buildingId : "");
      const rawVerifiedBld = String(
        item.buildingId || imObj.buildingId || inferredBldUuid || "",
      ).trim();
      const preferredDocId = String(imObj.id || item.legacyId || item.id).trim();
      const preferredBldId = rawVerifiedBld || String(item.legacyId || item.id).trim();
      const docDocumentId =
        typeof imObj.documentId === "string" && imObj.documentId.trim()
          ? imObj.documentId.trim()
          : null;
      const ownImAliases = buildImAliasSet([item.id, preferredDocId, docDocumentId]);
      let isOwnImDeleted = false;
      for (const a of ownImAliases) {
        if (deletedImIds.has(a)) {
          isOwnImDeleted = true;
          break;
        }
      }
      if (isOwnImDeleted) continue;

      const resolvedName = String(
        imObj.title || item.title || imObj.address || item.address || "작업 중인 IM",
      ).trim();
      const resolvedAddr = String(imObj.address || item.address || "").trim();
      const contentUpdatedAt =
        typeof payload.contentUpdatedAt === "string" && payload.contentUpdatedAt.trim()
          ? payload.contentUpdatedAt.trim()
          : typeof imObj.contentUpdatedAt === "string" && imObj.contentUpdatedAt.trim()
          ? imObj.contentUpdatedAt.trim()
          : item.updatedAt;
      const rawWsOwnerId =
        typeof imObj.ownerId === "string" && imObj.ownerId.trim()
          ? imObj.ownerId.trim()
          : undefined;
      const rawWsOwnerUserId =
        typeof imObj.ownerUserId === "string" && imObj.ownerUserId.trim()
          ? imObj.ownerUserId.trim()
          : undefined;
      wsImCandidates.push({
        id: preferredDocId,
        canonicalId: item.id,
        legacyId: item.legacyId,
        documentId: docDocumentId,
        buildingId: preferredBldId,
        name: resolvedName,
        address: resolvedAddr || undefined,
        area_signal: resolvedAddr || resolvedName || "서울 핵심 권역",
        status: item.status === "published" || item.status === "sent" ? "published" : "draft",
        updatedAt: item.updatedAt,
        contentUpdatedAt,
        hasUnpublishedEdits: Boolean(payload.hasUnpublishedEdits ?? imObj.hasUnpublishedEdits),
        createdAt: item.createdAt,
        ownerId: rawWsOwnerId || (rawWsOwnerUserId ? undefined : userId),
        ...(rawWsOwnerUserId ? { ownerUserId: rawWsOwnerUserId } : {}),
        ...(imObj.isSample ? { isSample: true } : {}),
        source: "workspace_item",
      });
    }
  }

  const rawDbBuildingsRows = (buildingsRes.data || []) as DbBuildingRow[];
  const buildingsTruncated = rawDbBuildingsRows.length > CANONICAL_IM_FETCH_LIMITS.buildings;
  const boundedDbBuildingsRows = buildingsTruncated
    ? rawDbBuildingsRows.slice(0, CANONICAL_IM_FETCH_LIMITS.buildings)
    : rawDbBuildingsRows;

  const dbBuildings: MergedBuildingRow[] = boundedDbBuildingsRows.map(
    (b) => {
      const layers = (
        b.layers && typeof b.layers === "object" ? b.layers : {}
      ) as Record<string, unknown>;
      const assetIdentity = (
        layers.asset_identity && typeof layers.asset_identity === "object"
          ? layers.asset_identity
          : {}
      ) as Record<string, unknown>;
      const region = String(b.area_signal || assetIdentity.address || "서울 핵심 권역").trim();
      const use = String(b.asset_type || "근린생활시설").trim();
      return {
        id: String(b.id),
        ownerId: b.owner_id ?? undefined,
        address: String(assetIdentity.address || region),
        name: String(assetIdentity.building_name || `${region} ${use}`.trim()),
        area_signal: region,
        created_at: b.updated_at ?? null,
        updated_at: b.updated_at ?? null,
        status: b.status || "draft",
        kind: "dealcard",
      };
    },
  );

  // Gate in-memory quick records strictly behind allowDealPublicMemoryFallback() AND ownerId === userId
  const quickOwnedRaw = allowMem
    ? listAllQuickImRecords()
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .filter((r) => Boolean(r) && (r as any).ownerId === userId && !isDealCardDeleted(r.buildingId))
    : [];
  const quickOwned: MergedBuildingRow[] = quickOwnedRaw.map((r) => ({
    id: r.buildingId,
    ownerId: (r as { ownerId?: string }).ownerId ?? userId,
    address: r.address,
    name: r.buildingName || `${r.card4.region} ${r.card4.use}`.trim(),
    area_signal: r.card4.region,
    created_at: r.createdAt,
    updated_at: r.updatedAt,
    status: "public_signal_ready",
    kind: "dealcard",
  }));
  const quickOwnedImCandidates: HomeImCandidateRow[] = quickOwnedRaw
    .filter((r) => Boolean(r.documentId || r.buildingId))
    .map((r) => ({
      id: String(r.documentId || r.buildingId),
      documentId: r.documentId || null,
      buildingId: r.buildingId,
      name: r.buildingName || `${r.card4.region} ${r.card4.use}`.trim(),
      address: r.address || undefined,
      area_signal: r.card4.region || r.address || "서울 핵심 권역",
      status: "published",
      updatedAt: r.updatedAt,
      createdAt: r.createdAt,
      ownerId: userId,
      source: "quick_memory",
    }));

  const liveUuidSet = new Set<string>(
    dbBuildings.map((b) => b.id).filter((id) => UUID_RE.test(id)),
  );
  for (const wsItem of wsItems) {
    if (wsItem.id && UUID_RE.test(wsItem.id)) liveUuidSet.add(wsItem.id);
    if (wsItem.buildingId && UUID_RE.test(wsItem.buildingId)) liveUuidSet.add(wsItem.buildingId);
  }

  const mergedBuildingMap = new Map<string, MergedBuildingRow>();
  for (const [bId, wsDeal] of canonicalDealMap.entries()) {
    mergedBuildingMap.set(bId, wsDeal);
  }
  for (const [bId, customBld] of customUpsertedBuildings.entries()) {
    if (wsRes.tableAvailable && UUID_RE.test(bId) && !liveUuidSet.has(bId)) {
      continue;
    }
    if (customBld.aliases.some((alias) => deletedBuildingIds.has(alias) || seenDealAliases.has(alias))) {
      continue;
    }
    if (!mergedBuildingMap.has(bId)) {
      mergedBuildingMap.set(bId, customBld);
    }
  }
  for (const qb of quickOwned) {
    if (!mergedBuildingMap.has(qb.id) && !seenDealAliases.has(qb.id)) {
      mergedBuildingMap.set(qb.id, qb);
    }
  }
  for (const dbB of dbBuildings) {
    if (!mergedBuildingMap.has(dbB.id) && !seenDealAliases.has(dbB.id)) {
      mergedBuildingMap.set(dbB.id, dbB);
    }
  }

  const combinedDeletedCardIds = new Set(deletedBuildingIds);
  if (allowMem) {
    for (const b of mergedBuildingMap.values()) {
      if (isDealCardDeleted(b.id) && !restoredOrActiveBuildingIds.has(b.id)) {
        combinedDeletedCardIds.add(b.id);
      }
    }
  }
  const dealcardCounts = countActiveDealcardsAndMemos(
    Array.from(mergedBuildingMap.values()),
    [],
    {
      ownerId: userId,
      deletedCardIds: combinedDeletedCardIds,
      restoredCardIds: restoredOrActiveBuildingIds,
    },
  );
  const activeDealcards = [...dealcardCounts.cards].sort((a, b) => {
    const tDiff =
      new Date(b.content_updated_at || b.updated_at || b.created_at || 0).getTime() -
      new Date(a.content_updated_at || a.updated_at || a.created_at || 0).getTime();
    if (Number.isFinite(tDiff) && tDiff !== 0) return tDiff;
    return String(a.id || "").localeCompare(String(b.id || ""));
  });

  const totalBuildings = dealcardCounts.cardIds.length;

  const dealsQueryOk = !buildingsRes?.error || wsRes.tableAvailable !== false;
  let imQueryOk = !buildingsRes?.error && wsRes.tableAvailable !== false;
  let inboxQueryOk = !activityRes?.error;
  let magazineQueryOk = false;

  // Start magazine_editions queries in parallel with Wave 2 (docsRes & inboxResult) to cut sequential DB RTTs
  const brokerKeysForMag = Array.from(
    new Set([brokerSlug, userId].filter((v): v is string => Boolean(v))),
  );
  let preEdQuery: any = null;
  let preCountQuery: any = null;
  try {
    preEdQuery = dbClient
      .from("magazine_editions")
      .select("id, status, title, edition_label, updated_at, created_at");
    preCountQuery = dbClient
      .from("magazine_editions")
      .select("id", { count: "exact", head: true });
    if (preEdQuery) {
      if (brokerKeysForMag.length > 1 && typeof preEdQuery.in === "function") {
        preEdQuery = preEdQuery.in("broker_id", brokerKeysForMag);
        if (preCountQuery && typeof preCountQuery.in === "function") {
          preCountQuery = preCountQuery.in("broker_id", brokerKeysForMag);
        }
      } else if (typeof preEdQuery.eq === "function") {
        preEdQuery = preEdQuery.eq("broker_id", userId);
        if (preCountQuery && typeof preCountQuery.eq === "function") {
          preCountQuery = preCountQuery.eq("broker_id", userId);
        }
      }
      if (typeof preEdQuery.neq === "function") {
        preEdQuery = preEdQuery.neq("status", "archived");
      }
      if (preCountQuery && typeof preCountQuery.neq === "function") {
        preCountQuery = preCountQuery.neq("status", "archived");
      }
      if (typeof preEdQuery.order === "function") {
        preEdQuery = preEdQuery.order("updated_at", { ascending: false });
      }
      if (typeof preEdQuery.limit === "function") {
        preEdQuery = preEdQuery.limit(50);
      }
    }
  } catch {
    preEdQuery = null;
    preCountQuery = null;
  }
  const magazineParallelPromise = preEdQuery
    ? Promise.all([
        Promise.resolve(preEdQuery).catch(() => ({ error: new Error("mag_query_failed"), data: null })),
        preCountQuery && typeof preCountQuery.neq === "function"
          ? Promise.resolve(preCountQuery).catch(() => null)
          : Promise.resolve(null),
      ])
    : Promise.resolve([null, null] as const);

  let pendingInboxCount = 0;
  let docsTruncated = false;
  const docImCandidates: HomeImCandidateRow[] = [];

  try {
    const ownerBldIds = Array.from(
      new Set([
        ...dbBuildings.map((b) => b.id),
        ...wsItems
          .map((it) => (typeof it.buildingId === "string" ? it.buildingId.trim() : ""))
          .filter((id) => Boolean(id) && UUID_RE.test(id)),
      ]),
    );
    let docObjQuery: unknown = null;
    if (ownerBldIds.length > 0) {
      let q: any = dbClient
        .from("document_objects")
        .select("id, building_id, document_type, title, status, updated_at, created_at")
        .in("building_id", ownerBldIds)
        .in("document_type", ["mobile_im", "im_lite", "im_lite_draft"])
        .neq("status", "archived");
      if (q && typeof q.order === "function") {
        q = q.order("created_at", { ascending: false });
      }
      docObjQuery = q;
    }

    const [docsRes, inboxResult] = await Promise.all([
      docObjQuery
        ? safeResolveList<{
            id?: string;
            building_id?: string;
            document_type?: string;
            title?: string | null;
            status?: string;
            updated_at?: string | null;
            created_at?: string | null;
          }>(docObjQuery, CANONICAL_IM_FETCH_LIMITS.documents + 1)
        : Promise.resolve({ data: [], error: null }),
      getInboxPendingCount(dbClient, userId, {
        wsItems: wsItemsAll,
        throwOnQueryError: true,
      })
        .then((count) => ({ ok: true as const, count }))
        .catch(() => ({ ok: false as const, count: 0 })),
    ]);

    if (inboxResult.ok) {
      pendingInboxCount = inboxResult.count;
    } else {
      inboxQueryOk = false;
    }
    if (docsRes.error) {
      imQueryOk = false;
    }

    if (docsRes.data.length > CANONICAL_IM_FETCH_LIMITS.documents) {
      docsTruncated = true;
    }
    const sortedDocsData = [...docsRes.data].sort((a, b) => {
      const tDiff =
        new Date(b.updated_at || b.created_at || 0).getTime() -
        new Date(a.updated_at || a.created_at || 0).getTime();
      if (Number.isFinite(tDiff) && tDiff !== 0) return tDiff;
      return String(b.id || "").localeCompare(String(a.id || ""));
    });
    const boundedDocs = docsTruncated
      ? sortedDocsData.slice(0, CANONICAL_IM_FETCH_LIMITS.documents)
      : sortedDocsData;
    const dbBuildingById = new Map(dbBuildings.map((b) => [b.id, b]));

    for (const d of boundedDocs) {
      const bId = String(d.building_id || d.id || "").trim();
      const docId = String(d.id || bId).trim();
      if (!bId && !docId) continue;
      const bldMeta = dbBuildingById.get(bId);
      const isPub = d.status === "published" || d.status === "broker_reviewed";
      docImCandidates.push({
        id: docId,
        documentId: docId,
        buildingId: bId || docId,
        name:
          (typeof d.title === "string" && d.title.trim()) ||
          bldMeta?.name ||
          "작업 중인 IM",
        address: bldMeta?.address,
        area_signal: bldMeta?.area_signal || "서울 핵심 권역",
        status: isPub ? "published" : "draft",
        updatedAt: d.updated_at ?? d.created_at ?? bldMeta?.updated_at ?? null,
        createdAt: d.created_at ?? bldMeta?.created_at ?? null,
        ownerId: userId,
        source: "document_object",
      });
    }
  } catch {
    imQueryOk = false;
    inboxQueryOk = false;
  }

  const wsCoveredImAliases = buildImAliasSet(
    wsImCandidates.flatMap((w) => [w.id, w.canonicalId, w.legacyId, w.documentId, w.buildingId]),
  );
  const isCoveredByWsIm = (c: HomeImCandidateRow): boolean => {
    const candAliases = buildImAliasSet([c.id, c.legacyId, c.documentId, c.buildingId]);
    for (const a of candAliases) {
      if (wsCoveredImAliases.has(a)) return true;
    }
    return false;
  };
  const publishedDocUpdatedByAlias = new Map<string, number>();
  for (const d of docImCandidates) {
    if (d.status !== "published") continue;
    const docTs = new Date(d.updatedAt || d.createdAt || 0).getTime() || 0;
    for (const a of buildImAliasSet([d.id, d.documentId, d.buildingId])) {
      const prev = publishedDocUpdatedByAlias.get(a) ?? -1;
      if (docTs > prev) publishedDocUpdatedByAlias.set(a, docTs);
    }
  }
  const promotedWsImCandidates: HomeImCandidateRow[] = wsImCandidates.map((w) => {
    if (w.status !== "draft") return w;
    let matchedDocTs = -1;
    for (const a of buildImAliasSet([w.id, w.canonicalId, w.legacyId, w.documentId, w.buildingId])) {
      const ts = publishedDocUpdatedByAlias.get(a);
      if (typeof ts === "number" && ts > matchedDocTs) matchedDocTs = ts;
    }
    if (matchedDocTs < 0) return w;
    const wsTs = new Date(w.contentUpdatedAt || w.updatedAt || w.createdAt || 0).getTime() || 0;
    if (wsTs > matchedDocTs + 5000) return w;
    return { ...w, status: "published", hasUnpublishedEdits: false };
  });
  const allImCandidates: HomeImCandidateRow[] = [
    ...promotedWsImCandidates,
    ...Array.from(customImActivityMap.values()).filter((c) => !isCoveredByWsIm(c)),
    ...quickOwnedImCandidates.filter((c) => !isCoveredByWsIm(c)),
    ...docImCandidates.filter((c) => !isCoveredByWsIm(c)),
  ];
  const canonicalImRepresentatives = selectCanonicalImRepresentatives(
    allImCandidates,
    deletedImIds,
    { activeOwnerId: userId },
  );
  const imCount = canonicalImRepresentatives.length;
  const imTruncated = Boolean(buildingsTruncated || wsTruncated || docsTruncated);

  const imRepCountByBuilding = new Map<string, number>();
  for (const rep of canonicalImRepresentatives) {
    const bKey = normalizeCanonicalImAlias(rep.buildingId) || rep.buildingId;
    if (bKey) {
      imRepCountByBuilding.set(bKey, (imRepCountByBuilding.get(bKey) || 0) + 1);
    }
  }

  const buildHomeImHref = (rep: HomeImCandidateRow, opts: { isDraft: boolean }): string => {
    const bKey = normalizeCanonicalImAlias(rep.buildingId) || rep.buildingId || rep.id;
    const hasSharedBuilding = (imRepCountByBuilding.get(bKey) || 0) > 1;
    const needsExactDocId =
      hasSharedBuilding || Boolean(rep.canonicalId && rep.id && rep.id !== rep.buildingId);
    const params = new URLSearchParams();
    params.set("buildingId", rep.buildingId || rep.id);
    if (needsExactDocId && rep.id) {
      params.set("id", rep.id);
    }
    if (opts.isDraft) {
      params.set("tab", "editor");
    }
    return `/broker/w/im?${params.toString()}`;
  };

  let activeEditionsCount = 0;
  let recentDraftEditions: Array<{
    id: string;
    title: string;
    editionLabel: string | null;
    updated_at: string | null;
    created_at: string | null;
  }> = [];
  let recentPublishedEditions: Array<{
    id: string;
    title: string;
    editionLabel: string | null;
    updated_at: string | null;
    created_at: string | null;
  }> = [];
  try {
    if (preEdQuery) {
      const [edRes, countRes] = await magazineParallelPromise;
      if (!edRes?.error) {
        magazineQueryOk = true;
        const edRows = Array.isArray(edRes?.data) ? edRes.data : [];
        const nonArchived = edRows.filter(
          (row: { status?: string | null }) => row?.status !== "archived",
        );
        const exactCount =
          countRes &&
          !countRes.error &&
          typeof countRes.count === "number" &&
          Number.isFinite(countRes.count)
            ? countRes.count
            : null;
        activeEditionsCount =
          exactCount !== null ? Math.max(exactCount, nonArchived.length) : nonArchived.length;
        const sortByRecency = (
          a: { updated_at?: string | null; created_at?: string | null },
          b: { updated_at?: string | null; created_at?: string | null },
        ) =>
          new Date(b.updated_at || b.created_at || 0).getTime() -
          new Date(a.updated_at || a.created_at || 0).getTime();

        const draftEds = nonArchived
          .filter((row: { status?: string | null }) => row?.status === "draft")
          .sort(sortByRecency) as Array<{
          id?: string | null;
          title?: string | null;
          edition_label?: string | null;
          updated_at?: string | null;
          created_at?: string | null;
        }>;
        recentDraftEditions = draftEds
          .filter((row) => Boolean(row?.id))
          .slice(0, 4)
          .map((row) => ({
            id: String(row.id),
            title:
              String(row.title || "").trim() ||
              String(row.edition_label || "").trim() ||
              "작성 중인 부동산뉴스",
            editionLabel: String(row.edition_label || "").trim() || null,
            updated_at: row.updated_at ?? null,
            created_at: row.created_at ?? null,
          }));

        const pubEds = nonArchived
          .filter((row: { status?: string | null }) => row?.status === "published")
          .sort(sortByRecency) as Array<{
          id?: string | null;
          title?: string | null;
          edition_label?: string | null;
          updated_at?: string | null;
          created_at?: string | null;
        }>;
        recentPublishedEditions = pubEds
          .filter((row) => Boolean(row?.id))
          .slice(0, 4)
          .map((row) => ({
            id: String(row.id),
            title:
              String(row.title || "").trim() ||
              String(row.edition_label || "").trim() ||
              "공개한 부동산뉴스",
            editionLabel: String(row.edition_label || "").trim() || null,
            updated_at: row.updated_at ?? null,
            created_at: row.created_at ?? null,
          }));
      }
    }
  } catch {
    magazineQueryOk = false;
  }

  const confirmedDealcardDeliveryIds = new Set<string>();
  for (const act of workspaceActivities) {
    if (act.event_type === "dealcard_delivery_logged") {
      const meta = (act.metadata && typeof act.metadata === "object" ? act.metadata : {}) as Record<string, unknown>;
      const bId = String(meta.building_id || act.entity_id || "").trim();
      if (bId) confirmedDealcardDeliveryIds.add(bId);
    }
  }

  const isPublishedOrDoneStatus = (status?: string | null) =>
    status === "published" || status === "sent" || status === "archived";

  const draftCandidates: Array<{
    id: string;
    title: string;
    editionLabel?: string | null;
    updated_at?: string | null;
    created_at?: string | null;
    href: string;
    kind: "dealcard" | "im" | "magazine";
    isDraft: true;
  }> = [];

  for (const d of activeDealcards) {
    if (!isPublishedOrDoneStatus(d.status) || d.hasUnpublishedEdits) {
      draftCandidates.push({
        id: d.id,
        title: stripInternalTestPrefix(d.name || d.address || d.area_signal) || "작업 중인 딜카드",
        editionLabel: d.address || null,
        updated_at: d.content_updated_at || d.updated_at,
        created_at: d.created_at,
        href: `/broker/w/dealcards?buildingId=${encodeURIComponent(d.id)}&tab=editor`,
        kind: "dealcard",
        isDraft: true,
      });
    }
  }
  for (const imRep of canonicalImRepresentatives) {
    if (!isPublishedOrDoneStatus(imRep.status) || imRep.hasUnpublishedEdits) {
      draftCandidates.push({
        id: imRep.id,
        title: resolveHomeImDisplayTitle(imRep),
        editionLabel: imRep.address || null,
        updated_at: imRep.contentUpdatedAt || imRep.updatedAt,
        created_at: imRep.createdAt,
        href: buildHomeImHref(imRep, { isDraft: true }),
        kind: "im",
        isDraft: true,
      });
    }
  }
  for (const draftEd of recentDraftEditions) {
    draftCandidates.push({
      id: draftEd.id,
      title: draftEd.title,
      editionLabel: draftEd.editionLabel,
      updated_at: draftEd.updated_at,
      created_at: draftEd.created_at,
      href: `/broker/w/newsletter?editionId=${encodeURIComponent(draftEd.id)}`,
      kind: "magazine",
      isDraft: true,
    });
  }

  const compareResumeCandidates = (
    a: { kind: string; id: string; updated_at?: string | null; created_at?: string | null },
    b: { kind: string; id: string; updated_at?: string | null; created_at?: string | null },
  ) => {
    const tDiff =
      new Date(b.updated_at || b.created_at || 0).getTime() -
      new Date(a.updated_at || a.created_at || 0).getTime();
    if (Number.isFinite(tDiff) && tDiff !== 0) return tDiff;
    const kindDiff = String(a.kind).localeCompare(String(b.kind));
    if (kindDiff !== 0) return kindDiff;
    return String(a.id).localeCompare(String(b.id));
  };

  draftCandidates.sort(compareResumeCandidates);

  const latestDraftCandidate = draftCandidates[0] || null;

  const recentPublishedCandidates: Array<{
    id: string;
    title: string;
    editionLabel?: string | null;
    updated_at?: string | null;
    created_at?: string | null;
    href: string;
    statusText: string;
    hasConfirmedDelivery: boolean;
    kind: "dealcard" | "im" | "magazine";
  }> = [];
  for (const bld of activeDealcards.slice(0, 6)) {
    const isPub =
      bld.status === "published" || bld.status === "sent" || bld.status === "public_signal_ready";
    recentPublishedCandidates.push({
      id: bld.id,
      title: stripInternalTestPrefix(bld.name || bld.address || bld.area_signal) || "작업 중인 매물",
      editionLabel: bld.address || null,
      updated_at: bld.content_updated_at || bld.updated_at,
      created_at: bld.created_at,
      href: isPub
        ? `/broker/w/dealcards?buildingId=${encodeURIComponent(bld.id)}`
        : `/broker/w/dealcards?buildingId=${encodeURIComponent(bld.id)}&tab=editor`,
      statusText: bld.status === "archived" ? "보관됨" : isPub ? "고객 공개 중" : "작업 중",
      hasConfirmedDelivery: confirmedDealcardDeliveryIds.has(bld.id),
      kind: "dealcard",
    });
  }
  for (const imRep of canonicalImRepresentatives.slice(0, 6)) {
    const isPub = imRep.status === "published" || imRep.status === "sent";
    recentPublishedCandidates.push({
      id: imRep.id,
      title: resolveHomeImDisplayTitle(imRep),
      editionLabel: imRep.address || null,
      updated_at: imRep.contentUpdatedAt || imRep.updatedAt,
      created_at: imRep.createdAt,
      href: buildHomeImHref(imRep, { isDraft: !isPub }),
      statusText: imRep.status === "archived" ? "보관됨" : isPub ? "고객 공개 중" : "작업 중",
      hasConfirmedDelivery: false,
      kind: "im",
    });
  }
  for (const pubEd of recentPublishedEditions) {
    recentPublishedCandidates.push({
      id: pubEd.id,
      title: pubEd.title,
      editionLabel: pubEd.editionLabel,
      updated_at: pubEd.updated_at,
      created_at: pubEd.created_at,
      href: `/broker/w/newsletter?editionId=${encodeURIComponent(pubEd.id)}`,
      statusText: "공개됨",
      hasConfirmedDelivery: false,
      kind: "magazine",
    });
  }
  recentPublishedCandidates.sort(compareResumeCandidates);

  const latestRecentCandidate = recentPublishedCandidates[0] || null;

  let resumeItem: BrokerHomeResumeItem | null = null;
  if (latestDraftCandidate) {
    resumeItem = {
      id: latestDraftCandidate.id,
      title: latestDraftCandidate.title,
      editionLabel: latestDraftCandidate.editionLabel ?? null,
      timeAgo: formatRelativeTime(
        latestDraftCandidate.updated_at || latestDraftCandidate.created_at,
      ),
      href: latestDraftCandidate.href,
      statusText: "작업 중",
      kind: latestDraftCandidate.kind,
    };
  } else if (latestRecentCandidate) {
    resumeItem = {
      id: latestRecentCandidate.id,
      title: latestRecentCandidate.title,
      editionLabel: latestRecentCandidate.editionLabel ?? null,
      timeAgo: formatRelativeTime(
        latestRecentCandidate.updated_at || latestRecentCandidate.created_at,
      ),
      href: latestRecentCandidate.href,
      statusText: latestRecentCandidate.statusText,
      hasConfirmedDelivery: latestRecentCandidate.hasConfirmedDelivery,
      kind: latestRecentCandidate.kind,
    };
  }

  const combinedRecentEntries: Array<{
    item: BrokerHomeResumeItem;
    ts: number;
  }> = [];
  for (const dc of draftCandidates) {
    combinedRecentEntries.push({
      item: {
        id: dc.id,
        title: dc.title,
        editionLabel: dc.editionLabel ?? null,
        timeAgo: formatRelativeTime(dc.updated_at || dc.created_at),
        href: dc.href,
        statusText: "작업 중",
        kind: dc.kind,
      },
      ts: new Date(dc.updated_at || dc.created_at || 0).getTime() || 0,
    });
  }
  for (const pc of recentPublishedCandidates) {
    combinedRecentEntries.push({
      item: {
        id: pc.id,
        title: pc.title,
        editionLabel: pc.editionLabel ?? null,
        timeAgo: formatRelativeTime(pc.updated_at || pc.created_at),
        href: pc.href,
        statusText: pc.statusText,
        hasConfirmedDelivery: pc.hasConfirmedDelivery,
        kind: pc.kind,
      },
      ts: new Date(pc.updated_at || pc.created_at || 0).getTime() || 0,
    });
  }
  combinedRecentEntries.sort((a, b) => {
    if (b.ts !== a.ts) return b.ts - a.ts;
    const kindDiff = String(a.item.kind || "").localeCompare(String(b.item.kind || ""));
    if (kindDiff !== 0) return kindDiff;
    return String(a.item.id).localeCompare(String(b.item.id));
  });

  const seenActivityKeys = new Set<string>();
  const seenActivityHrefs = new Set<string>();
  const recentActivities: BrokerHomeResumeItem[] = [];
  for (const entry of combinedRecentEntries) {
    const key = `${entry.item.kind}:${entry.item.id}`;
    if (seenActivityKeys.has(key) || seenActivityHrefs.has(entry.item.href)) {
      continue;
    }
    seenActivityKeys.add(key);
    seenActivityHrefs.add(entry.item.href);
    recentActivities.push(entry.item);
    if (recentActivities.length >= 6) break;
  }

  // R2-G09-03: Attach explicit disambiguator when items share identical kind+title (or editionLabel on newsletters).
  const kindTitleCounts = new Map<string, number>();
  for (const act of recentActivities) {
    const kt = `${act.kind || "dealcard"}:${act.title.trim()}`;
    kindTitleCounts.set(kt, (kindTitleCounts.get(kt) || 0) + 1);
  }
  const duplicateSeqByKt = new Map<string, number>();
  for (const act of recentActivities) {
    const kt = `${act.kind || "dealcard"}:${act.title.trim()}`;
    const isDuplicateTitle = (kindTitleCounts.get(kt) || 0) > 1;
    const cleanEdition = (act.editionLabel || "").trim();
    if (act.kind === "magazine" && cleanEdition && cleanEdition !== act.title.trim()) {
      act.disambiguator = formatReadableEditionTag(cleanEdition);
    } else if (isDuplicateTitle) {
      const seq = (duplicateSeqByKt.get(kt) || 0) + 1;
      duplicateSeqByKt.set(kt, seq);
      const readableTag =
        cleanEdition && cleanEdition !== act.title.trim()
          ? formatReadableEditionTag(cleanEdition)
          : act.timeAgo || act.statusText || `${seq}번 항목`;
      act.disambiguator = readableTag;
    } else if (resumeItem && resumeItem.id === act.id && resumeItem.kind === act.kind && cleanEdition && cleanEdition !== act.title.trim()) {
      act.disambiguator = formatReadableEditionTag(cleanEdition);
    }
  }
  if (resumeItem && !resumeItem.disambiguator) {
    const matched = recentActivities.find(
      (a) => a.id === resumeItem?.id && a.kind === resumeItem?.kind,
    );
    if (matched?.disambiguator) {
      resumeItem.disambiguator = matched.disambiguator;
    } else if (
      resumeItem.kind === "magazine" &&
      resumeItem.editionLabel &&
      resumeItem.editionLabel.trim() !== resumeItem.title.trim()
    ) {
      resumeItem.disambiguator = formatReadableEditionTag(resumeItem.editionLabel.trim());
    }
  }

  const viewsCount = activities.filter(
    (a) =>
      a.event_type === "view" ||
      a.event_type === "open" ||
      a.event_type === "mobile_im_view" ||
      a.event_type === "im_lite_view" ||
      a.event_type === "deal_card_view" ||
      a.event_type === "blind_teaser_view" ||
      a.event_type === "magazine_view",
  ).length;

  // UX-10 (HOME-06): Distinct edition count only — never inflate magazine count with view/activity rows.
  const distinctEditionFallbackIds = new Set<string>();
  for (const a of activities) {
    if (a.event_type === "magazine_published" && a.entity_id) {
      distinctEditionFallbackIds.add(String(a.entity_id));
    }
  }
  const magazineCount = magazineQueryOk
    ? activeEditionsCount
    : distinctEditionFallbackIds.size;

  // UX-19 (HOME-08 & COMMON-07): Extract latest pending gate request preview & confirmed scheduled callbacks due today.
  let pendingRequestPreview: BrokerHomePendingRequestPreview | null = null;
  if (pendingInboxCount > 0) {
    const latestGateAct = activities.find(
      (a) => a.event_type === "gate_request_created",
    );
    const gateMeta = (
      latestGateAct?.metadata && typeof latestGateAct.metadata === "object"
        ? latestGateAct.metadata
        : {}
    ) as Record<string, unknown>;
    const bldMatch = activeDealcards.find(
      (b) => b.id === String(gateMeta.building_id || latestGateAct?.entity_id || ""),
    );
    pendingRequestPreview = {
      count: pendingInboxCount,
      clientName:
        typeof gateMeta.requester_name === "string" && gateMeta.requester_name.trim()
          ? gateMeta.requester_name.trim()
          : undefined,
      buildingTitle:
        (typeof gateMeta.building_title === "string" && gateMeta.building_title.trim()
          ? gateMeta.building_title.trim()
          : undefined) || bldMatch?.name,
      timeAgo: latestGateAct?.created_at
        ? formatRelativeTime(latestGateAct.created_at)
        : undefined,
    };
  }

  // Dedicated callback activities were fetched in Wave 1 Promise.all to avoid an extra sequential DB RTT
  const dedicatedCallbackRows: CallbackActivityRow[] =
    !cbResEarly?.error && Array.isArray(cbResEarly?.data)
      ? (cbResEarly.data as CallbackActivityRow[])
      : [];

  const seenActIds = new Set<string>();
  const combinedCallbackActs: CallbackActivityRow[] = [];
  for (const row of [...dedicatedCallbackRows, ...(activities as CallbackActivityRow[])]) {
    if (!row) continue;
    const rid = String(row.id || "");
    if (rid && seenActIds.has(rid)) continue;
    if (rid) seenActIds.add(rid);
    combinedCallbackActs.push(row);
  }

  const scheduledCallbacks: BrokerHomeScheduledCallback[] = selectTodayScheduledCallbacksKst(
    combinedCallbackActs,
  ).map((cb) => {
    const bldMatch = activeDealcards.find((b) => b.id === cb.buildingId);
    return {
      id: cb.id,
      threadId: cb.threadId,
      clientName: cb.clientName,
      buildingTitle:
        cb.buildingTitle !== "상담 매물"
          ? cb.buildingTitle
          : bldMatch?.name || "상담 매물",
      callbackAt: cb.callbackAt,
      callbackLabel: cb.callbackLabel,
      actionLabel: cb.actionLabel,
      note: cb.note,
    };
  });

  const inboxBadgeCount = pendingInboxCount > 0 ? pendingInboxCount : viewsCount;
  const inboxBadgeLabel = !inboxQueryOk
    ? "확인 불가"
    : pendingInboxCount > 0
      ? `상세자료 요청 ${pendingInboxCount}건`
      : viewsCount > 0
        ? `열람 ${viewsCount}회`
        : "새 소식 없음";

  const doors: AggregatedBrokerHomeData["doors"] = {
    magazine: {
      id: "magazine",
      title: "부동산뉴스",
      subtitle: "매일·매주·매달 고객에게 보낼 뉴스를 써요",
      href: "/broker/w/newsletter?tab=list",
      icon: "📰",
      badge: {
        count: magazineQueryOk ? magazineCount : 0,
        label: !magazineQueryOk
          ? "확인 불가"
          : magazineCount > 0
            ? `보유 ${magazineCount}건`
            : "0건",
        href: "/broker/w/newsletter?tab=list",
        highlight: magazineQueryOk && magazineCount > 0,
        isError: !magazineQueryOk,
      },
      shortcutNumber: 1,
    },
    dealcards: {
      id: "dealcards",
      title: "딜카드",
      subtitle: "매물을 적고, 주소를 가린 카드로 보내요",
      href: "/broker/w/dealcards",
      icon: "📄",
      badge: {
        count: dealsQueryOk ? totalBuildings : 0,
        label: !dealsQueryOk
          ? "확인 불가"
          : totalBuildings > 0
            ? `보유 ${totalBuildings}건`
            : "0건",
        href: "/broker/w/dealcards",
        highlight: dealsQueryOk && totalBuildings > 0,
        isError: !dealsQueryOk,
      },
      shortcutNumber: 2,
    },
    im: {
      id: "im",
      title: "제안서(IM)",
      subtitle: "임대료와 수익률을 담은 제안서를 만들어요",
      href: "/broker/w/im",
      icon: "📊",
      badge: {
        count: imQueryOk ? imCount : 0,
        label: !imQueryOk
          ? "확인 불가"
          : imCount > 0
            ? imTruncated
              ? `보유 ${imCount}건+`
              : `보유 ${imCount}건`
            : "0건",
        href: "/broker/w/im",
        highlight: imQueryOk && imCount > 0,
        isError: !imQueryOk,
      },
      shortcutNumber: 3,
    },
    inbox: {
      id: "inbox",
      title: "고객 소통",
      subtitle: "누가 자료를 봤는지, 요청이 왔는지 확인해요",
      href: "/broker/w/inbox",
      icon: "💬",
      badge: {
        count: inboxQueryOk ? inboxBadgeCount : 0,
        label: inboxBadgeLabel,
        href: pendingInboxCount > 0 ? "/broker/w/inbox?filter=todo" : "/broker/w/inbox",
        highlight: inboxQueryOk && (pendingInboxCount > 0 || viewsCount > 0),
        isError: !inboxQueryOk,
      },
      shortcutNumber: 4,
    },
  };

  return {
    userId,
    profile,
    statutory,
    resumeItem,
    recentActivities,
    pendingRequestPreview,
    scheduledCallbacks,
    imTruncated,
    trendHighlight: {
      headline: "강남·서초 10월 거래액과 최고가 제외 흐름을 바로 확인하세요",
      periodLabel: "10월 기준",
      regionLabel: "강남·서초",
      href: "/broker/w/trends",
      synthetic: true,
    },
    health: {
      dealsOk: dealsQueryOk,
      imOk: imQueryOk,
      magazineOk: magazineQueryOk,
      inboxOk: inboxQueryOk,
      fetchedAt: new Date().toISOString(),
    },
    doors,
  };
}
