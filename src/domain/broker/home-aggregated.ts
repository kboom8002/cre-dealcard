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
  timeAgo: string;
  href: string;
  statusText?: string;
}

export interface BrokerDoorBadge {
  count: number;
  label: string;
  href: string;
  highlight?: boolean;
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

export interface AggregatedBrokerHomeData {
  profile: {
    displayName: string;
    photoUrl: string | null;
    role: string;
  };
  statutory?: BrokerHomeStatutoryStatus;
  resumeItem: BrokerHomeResumeItem | null;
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
  address?: string;
  name: string;
  area_signal: string;
  created_at?: string | null;
  updated_at?: string | null;
  status: string;
  kind?: "dealcard" | "im";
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
    lifecycleQuery = lifecycleQuery.limit(500);
  }

  const [profileRes, brokerRow, buildingsRes, activityRes, lifecycleRes, wsRes] = await Promise.all([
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
      .limit(20),
    dbClient
      .from("activity_events")
      .select("id, entity_type, event_type, entity_id, actor_id, metadata, created_at")
      .or(`actor_id.eq.${userId},broker_id.eq.${userId}`)
      .order("created_at", { ascending: false })
      .limit(100),
    safeResolveList<ActivityEventRow>(lifecycleQuery, 500).catch(() => ({
      data: [] as ActivityEventRow[],
      error: null,
    })),
    listWorkspaceItemsForOwner(dbClient, {
      ownerId: userId,
      limit: 200,
      includeArchived: true,
    }).catch(() => ({
      items: [] as WorkspaceItemRecord[],
      tableAvailable: false,
    })),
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
  const activities = (() => {
    const seen = new Set<string>();
    const combined: ActivityEventRow[] = [];
    for (const row of [...rawActivities, ...(lifecycleRes.data || [])]) {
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
  })();
  const wsItemsAll = (wsRes.items || []).filter((item) => item.ownerId === userId);
  const wsItems = wsItemsAll.filter((item) => !item.deletedAt && item.status !== "archived");
  const activeWsDealUpdatedMs = new Map<string, number>();
  for (const activeIt of wsItems) {
    if (activeIt.kind !== "dealcard") continue;
    const updMs = new Date(activeIt.updatedAt || 0).getTime();
    for (const alias of [activeIt.id, activeIt.buildingId, activeIt.legacyId].filter((x): x is string => Boolean(x))) {
      const prevMs = activeWsDealUpdatedMs.get(alias) ?? 0;
      if (updMs > prevMs) activeWsDealUpdatedMs.set(alias, updMs);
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

  for (const act of activities) {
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
      for (const alias of [bId, imMetaId, normalizeImBuildingAlias(imMetaId)].filter(Boolean)) {
        if (!restoredImIds.has(alias)) deletedImIds.add(alias);
      }
    } else if (act.event_type === "im_restored" || act.event_type === "im_upserted") {
      const normImBld = normalizeImBuildingAlias(imMetaId || bId);
      if (!deletedImIds.has(bId) && !deletedImIds.has(normImBld)) {
        restoredImIds.add(normImBld || bId);
      }
    }
  }

  // Canonical workspace_items (dealcard & im) for this owner
  const activeDealAliasSet = new Set<string>();
  const activeImAliasSet = new Set<string>();
  for (const activeIt of wsItems) {
    const rawAliases = [
      activeIt.id,
      activeIt.buildingId,
      activeIt.legacyId,
      activeIt.kind === "im" ? normalizeImBuildingAlias(activeIt.legacyId) : "",
    ].filter((x): x is string => Boolean(x));
    if (activeIt.kind === "im") {
      rawAliases.forEach((k) => activeImAliasSet.add(k));
    } else if (activeIt.kind === "dealcard") {
      rawAliases.forEach((k) => activeDealAliasSet.add(k));
    }
  }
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

  const canonicalDealMap = new Map<string, MergedBuildingRow>();
  const seenDealAliases = new Set<string>();
  const canonicalImRows: MergedBuildingRow[] = [];
  const seenImKeys = new Set<string>();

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
    if (item.kind === "dealcard" && aliases.some((a) => deletedBuildingIds.has(a))) {
      continue;
    }
    if (item.kind === "im" && aliases.some((a) => deletedImIds.has(a))) {
      continue;
    }
    const row: MergedBuildingRow = {
      id: canonicalKey,
      address: item.address || undefined,
      name: item.title || item.address || (item.kind === "im" ? "작업 중인 IM" : "작업 중인 딜카드"),
      area_signal: item.address || item.title || "서울 핵심 권역",
      created_at: item.createdAt,
      updated_at: item.updatedAt,
      status: item.status,
      kind: item.kind,
    };

    if (item.kind === "im") {
      if (!seenImKeys.has(canonicalKey)) {
        seenImKeys.add(canonicalKey);
        aliases.forEach((k) => seenImKeys.add(k));
        canonicalImRows.push(row);
      } else {
        aliases.forEach((k) => seenImKeys.add(k));
      }
    } else if (item.kind === "dealcard") {
      if (!canonicalDealMap.has(canonicalKey)) {
        canonicalDealMap.set(canonicalKey, row);
        aliases.forEach((k) => seenDealAliases.add(k));
        restoredOrActiveBuildingIds.add(canonicalKey);
      }
    }
  }

  const dbBuildings: MergedBuildingRow[] = ((buildingsRes.data || []) as DbBuildingRow[]).map(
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
  const quickOwned: MergedBuildingRow[] = allowMem
    ? listAllQuickImRecords()
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .filter((r) => Boolean(r) && (r as any).ownerId === userId && !isDealCardDeleted(r.buildingId))
        .map((r) => ({
          id: r.buildingId,
          address: r.address,
          name: r.buildingName || `${r.card4.region} ${r.card4.use}`.trim(),
          area_signal: r.card4.region,
          created_at: r.createdAt,
          updated_at: r.updatedAt,
          status: "public_signal_ready",
          kind: "dealcard",
        }))
    : [];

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

  const activeDealcards = Array.from(mergedBuildingMap.values())
    .filter((b) => {
      if (SAMPLE_SEED_LEGACY_SET.has(b.id)) return false;
      if (deletedBuildingIds.has(b.id)) return false;
      if (allowMem && isDealCardDeleted(b.id) && !restoredOrActiveBuildingIds.has(b.id)) {
        return false;
      }
      return true;
    })
    .sort(
      (a, b) =>
        new Date(b.updated_at || b.created_at || 0).getTime() -
        new Date(a.updated_at || a.created_at || 0).getTime(),
    );

  const totalBuildings = activeDealcards.length;
  const recentBuilding = activeDealcards[0] || null;

  // Compute IM count & pending inbox count accurately
  const distinctImUnits = new Set<string>();
  for (const imItem of canonicalImRows) {
    if (!deletedImIds.has(imItem.id)) {
      distinctImUnits.add(imItem.id);
    }
  }
  for (const qb of quickOwned) {
    if (!deletedImIds.has(qb.id) && !seenImKeys.has(qb.id)) {
      distinctImUnits.add(qb.id);
    }
  }
  for (const restoredId of restoredImIds) {
    if (!deletedImIds.has(restoredId) && !seenImKeys.has(restoredId)) {
      distinctImUnits.add(restoredId);
    }
  }

  let imCount =
    distinctImUnits.size > 0
      ? distinctImUnits.size
      : wsRes.tableAvailable && wsItems.length > 0
        ? 0
        : totalBuildings;

  let pendingInboxCount = 0;
  try {
    const dbBldIds = dbBuildings.map((b) => b.id);
    const [docsRes, computedPending] = await Promise.all([
      dbBldIds.length > 0
        ? safeResolveList<{ id?: string; building_id?: string; document_type?: string; status?: string }>(
            dbClient
              .from("document_objects")
              .select("id, building_id, document_type, status")
              .in("building_id", dbBldIds)
              .in("document_type", ["mobile_im", "im_lite", "im_lite_draft"])
              .neq("status", "archived"),
            30,
          )
        : Promise.resolve({ data: [], error: null }),
      getInboxPendingCount(dbClient, userId, {
        wsItems: wsItemsAll,
      }),
    ]);

    pendingInboxCount = computedPending;

    if (docsRes.data.length > 0) {
      for (const d of docsRes.data) {
        const bId = String(d.building_id || d.id || "");
        if (!bId || deletedImIds.has(bId) || deletedImIds.has(String(d.id || ""))) continue;
        if (!seenImKeys.has(bId)) {
          distinctImUnits.add(bId);
        }
      }
      if (distinctImUnits.size > 0) {
        imCount = distinctImUnits.size;
      }
    }
  } catch {
    // Non-blocking fallback
  }

  const recentImItem = canonicalImRows.sort(
    (a, b) =>
      new Date(b.updated_at || b.created_at || 0).getTime() -
      new Date(a.updated_at || a.created_at || 0).getTime(),
  )[0] || null;

  let activeEditionsCount = 0;
  let recentDraftEdition: {
    id: string;
    title: string;
    updated_at: string | null;
    created_at: string | null;
  } | null = null;
  try {
    const brokerKeys = Array.from(
      new Set([brokerSlug, userId].filter((v): v is string => Boolean(v))),
    );
    let edQuery: any = dbClient
      .from("magazine_editions")
      .select("id, status, title, edition_label, updated_at, created_at");
    if (edQuery) {
      if (brokerKeys.length > 1 && typeof edQuery.in === "function") {
        edQuery = edQuery.in("broker_id", brokerKeys);
      } else if (typeof edQuery.eq === "function") {
        edQuery = edQuery.eq("broker_id", userId);
      }
      if (typeof edQuery.limit === "function") {
        edQuery = edQuery.limit(50);
      }
      const edRes = await edQuery;
      if (Array.isArray(edRes?.data)) {
        const nonArchived = edRes.data.filter(
          (row: { status?: string | null }) => row?.status !== "archived",
        );
        activeEditionsCount = nonArchived.length;
        const draftEds = nonArchived
          .filter((row: { status?: string | null }) => row?.status === "draft")
          .sort(
            (a: { updated_at?: string | null; created_at?: string | null }, b: { updated_at?: string | null; created_at?: string | null }) =>
              new Date(b.updated_at || b.created_at || 0).getTime() -
              new Date(a.updated_at || a.created_at || 0).getTime(),
          ) as Array<{
          id?: string | null;
          title?: string | null;
          edition_label?: string | null;
          updated_at?: string | null;
          created_at?: string | null;
        }>;
        if (draftEds[0]?.id) {
          recentDraftEdition = {
            id: String(draftEds[0].id),
            title:
              String(draftEds[0].title || "").trim() ||
              String(draftEds[0].edition_label || "").trim() ||
              "작성 중인 부동산뉴스",
            updated_at: draftEds[0].updated_at ?? null,
            created_at: draftEds[0].created_at ?? null,
          };
        }
      }
    }
  } catch {
    // Non-blocking fallback
  }

  const isPublishedOrDoneStatus = (status?: string | null) =>
    status === "published" || status === "sent" || status === "archived";

  const draftCandidates: Array<{
    id: string;
    title: string;
    updated_at?: string | null;
    created_at?: string | null;
    href: string;
    isDraft: true;
  }> = [];

  for (const d of activeDealcards) {
    if (!isPublishedOrDoneStatus(d.status)) {
      draftCandidates.push({
        id: d.id,
        title: d.name || d.address || d.area_signal || "작업 중인 딜카드",
        updated_at: d.updated_at,
        created_at: d.created_at,
        href: `/broker/w/dealcards?buildingId=${encodeURIComponent(d.id)}&tab=editor`,
        isDraft: true,
      });
    }
  }
  for (const imRow of canonicalImRows) {
    if (!isPublishedOrDoneStatus(imRow.status)) {
      draftCandidates.push({
        id: imRow.id,
        title: imRow.name || imRow.address || imRow.area_signal || "작업 중인 제안서(IM)",
        updated_at: imRow.updated_at,
        created_at: imRow.created_at,
        href: `/broker/w/im?buildingId=${encodeURIComponent(imRow.id)}&tab=editor`,
        isDraft: true,
      });
    }
  }
  if (recentDraftEdition) {
    draftCandidates.push({
      id: recentDraftEdition.id,
      title: recentDraftEdition.title,
      updated_at: recentDraftEdition.updated_at,
      created_at: recentDraftEdition.created_at,
      href: `/broker/w/newsletter?editionId=${encodeURIComponent(recentDraftEdition.id)}`,
      isDraft: true,
    });
  }

  draftCandidates.sort(
    (a, b) =>
      new Date(b.updated_at || b.created_at || 0).getTime() -
      new Date(a.updated_at || a.created_at || 0).getTime(),
  );

  const latestDraftCandidate = draftCandidates[0] || null;

  const latestRecentCandidate = (() => {
    if (recentBuilding && recentImItem) {
      const dcTs = new Date(recentBuilding.updated_at || recentBuilding.created_at || 0).getTime();
      const imTs = new Date(recentImItem.updated_at || recentImItem.created_at || 0).getTime();
      return imTs > dcTs ? recentImItem : recentBuilding;
    }
    return recentBuilding || recentImItem || null;
  })();

  let resumeItem: BrokerHomeResumeItem | null = null;
  if (latestDraftCandidate) {
    resumeItem = {
      id: latestDraftCandidate.id,
      title: latestDraftCandidate.title,
      timeAgo: formatRelativeTime(
        latestDraftCandidate.updated_at || latestDraftCandidate.created_at,
      ),
      href: latestDraftCandidate.href,
      statusText: "작업 중",
    };
  } else if (latestRecentCandidate) {
    const title =
      latestRecentCandidate.name ||
      latestRecentCandidate.address ||
      latestRecentCandidate.area_signal ||
      "작업 중인 매물";
    const targetBase =
      latestRecentCandidate.kind === "im" ? "/broker/w/im" : "/broker/w/dealcards";
    const isPublishedResume =
      latestRecentCandidate.status === "published" || latestRecentCandidate.status === "sent";
    resumeItem = {
      id: latestRecentCandidate.id,
      title,
      timeAgo: formatRelativeTime(
        latestRecentCandidate.updated_at || latestRecentCandidate.created_at,
      ),
      href: `${targetBase}?buildingId=${encodeURIComponent(latestRecentCandidate.id)}`,
      statusText:
        latestRecentCandidate.status === "archived"
          ? "보관됨"
          : isPublishedResume
            ? "발행됨"
            : "작업 중",
    };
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

  const rawMagazineCount = activities.filter(
    (a) => a.entity_type === "magazine" || a.event_type === "magazine_published",
  ).length;
  const magazineCount = Math.max(activeEditionsCount, rawMagazineCount);

  const inboxBadgeCount = pendingInboxCount > 0 ? pendingInboxCount : viewsCount;
  const inboxBadgeLabel =
    pendingInboxCount > 0
      ? `상세자료 요청 ${pendingInboxCount}건`
      : viewsCount > 0
        ? `열람 ${viewsCount}명`
        : "새 소식 없음";

  const recentImTarget = recentImItem || recentBuilding;

  const doors: AggregatedBrokerHomeData["doors"] = {
    magazine: {
      id: "magazine",
      title: "부동산뉴스",
      subtitle: "일간·주간·월간 고객 소식지",
      href: "/broker/w/newsletter",
      icon: "📰",
      badge: {
        count: magazineCount,
        label: magazineCount > 0 ? `보유 ${magazineCount}건` : "0건",
        href: "/broker/w/newsletter",
        highlight: magazineCount > 0,
      },
      shortcutNumber: 1,
    },
    dealcards: {
      id: "dealcards",
      title: "딜카드",
      subtitle: "30초 만들기 · 카톡으로 보내기",
      href: "/broker/w/dealcards",
      icon: "📄",
      badge: {
        count: totalBuildings,
        label: totalBuildings > 0 ? `보유 ${totalBuildings}건` : "0건",
        href: "/broker/w/dealcards",
        highlight: totalBuildings > 0,
      },
      shortcutNumber: 2,
    },
    im: {
      id: "im",
      title: "제안서(IM)",
      subtitle: "3분 완성 · PDF·PPT로 받기",
      href: "/broker/w/im",
      icon: "📊",
      badge: {
        count: imCount,
        label: imCount > 0 ? `보유 ${imCount}건` : "0건",
        href: "/broker/w/im",
        highlight: imCount > 0,
      },
      shortcutNumber: 3,
    },
    inbox: {
      id: "inbox",
      title: "고객 소통",
      subtitle: "내 자료 본 고객 · 자료 요청",
      href: "/broker/w/inbox",
      icon: "💬",
      badge: {
        count: inboxBadgeCount,
        label: inboxBadgeLabel,
        href: pendingInboxCount > 0 ? "/broker/w/inbox?filter=todo" : "/broker/w/inbox",
        highlight: pendingInboxCount > 0 || viewsCount > 0,
      },
      shortcutNumber: 4,
    },
  };

  return {
    profile,
    statutory,
    resumeItem,
    doors,
  };
}
