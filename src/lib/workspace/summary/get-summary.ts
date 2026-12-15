import { m2ToPyeong } from "@/domain/building/im-core/facts/area";
import { assertBuildingOwner } from "@/lib/authz/assert-owner";
import { isRealProductionRuntime } from "@/lib/env";
import {
  computeCard4Hash,
  generateAiOgHeadline,
  normalizeCard4PointCandidates,
  resolveCard4AreaLabel,
  type Card4Data,
  type DealCardGenerationSource,
  type DealCardPosture,
} from "@/lib/deal-card/card4-schema";
import { normalizeDealCardCopy, repairDealCardLine, repairDealCardPoints } from "@/lib/deal-card/copy-limits";
import { classifyDealCardOriginGroup, type UnconvertedMemoItem } from "@/lib/deal-card/memo-pairing";
import {
  getQuickImRecord,
  isDealCardDeleted,
  isDealCardSent,
  isUuid,
  listAllQuickImRecords,
  updateQuickImCard4,
} from "@/lib/im-lite/quick-generate-store";
import {
  listWorkspaceItemsForOwner,
  type WorkspaceItemRecord,
} from "@/lib/workspace/workspace-repository";
import {
  cleanBrokerField,
  formatBlindPriceBandFromManwon,
  formatRelativeTime,
  getUserMap,
  getUserSet,
  getWorkspaceMemoMemory,
  isWorkspaceMemoryEnabled,
  normalizeSummaryPhotoList,
  synthesizeBlindSafeImPoints,
  type BrokerProfileMeta,
  type ImSummaryItem,
} from "./types-and-helpers";
import {
  mapDocumentRowToImSummary,
  mergeQuickRecordIntoLists,
  mergeWorkspaceDealCard,
  mergeWorkspaceIm,
} from "./get-summary-mergers";
import {
  CANONICAL_IM_FETCH_LIMITS,
  selectCanonicalImRepresentatives,
} from "@/domain/im/canonical-im-collection";

export interface GetSummaryContext {
  supabase: any;
  userId: string;
  role: string;
  targetId: string | null;
  targetMemoId?: string | null;
  brokerProfile: BrokerProfileMeta | null;
}

const SUMMARY_ACTIVITY_TYPES = [
  "dealcard_upserted",
  "dealcard_deleted",
  "dealcard_restored",
  "dealcard_sent",
  "dealcard_delivery_logged",
  "dealcard_memo_paired",
  "unconverted_memo_saved",
  "unconverted_memo_deleted",
  "unconverted_memo_restored",
  "unconverted_memo_converted",
  "memo_saved",
  "im_upserted",
  "im_deleted",
  "im_restored",
];

function safeRunQuery<T>(q: any, fallback: T): Promise<T> {
  if (!q || typeof q.then !== "function") return Promise.resolve(fallback);
  return Promise.resolve(q).catch(() => fallback);
}

export async function handleGetWorkspaceSummary(ctx: GetSummaryContext) {
  const { supabase, userId, role, targetId, targetMemoId, brokerProfile } = ctx;
  const isAdmin = role === "admin";
  const allowMemStore = isWorkspaceMemoryEnabled();

  // Parallel phase 1: workspace_items + buildings + owner-scoped activity_events + broker_memos
  let bldQuery: any =
    supabase && typeof supabase.from === "function"
      ? supabase
          .from("building_ssot_lite")
          .select(
            "id, owner_id, area_signal, asset_type, price_band, fit_summary, status, updated_at, layers, input_type, raw_input"
          )
      : null;
  if (bldQuery && typeof bldQuery.neq === "function") bldQuery = bldQuery.neq("status", "archived");
  if (bldQuery && typeof bldQuery.order === "function") bldQuery = bldQuery.order("updated_at", { ascending: false });
  if (bldQuery && typeof bldQuery.limit === "function") {
    bldQuery = bldQuery.limit(CANONICAL_IM_FETCH_LIMITS.buildings + 1);
  }
  if (bldQuery && !isAdmin && typeof bldQuery.eq === "function") bldQuery = bldQuery.eq("owner_id", userId);

  const LIFECYCLE_TOMBSTONE_TYPES = [
    "dealcard_deleted",
    "dealcard_restored",
    "dealcard_sent",
    "im_deleted",
    "im_restored",
    "unconverted_memo_deleted",
    "unconverted_memo_restored",
  ];

  let actQuery: any =
    supabase && typeof supabase.from === "function"
      ? supabase
          .from("activity_events")
          .select("id, event_type, entity_id, metadata, created_at")
          .eq("actor_id", userId)
      : null;
  if (actQuery && typeof actQuery.in === "function") actQuery = actQuery.in("event_type", SUMMARY_ACTIVITY_TYPES);
  if (actQuery && typeof actQuery.order === "function") actQuery = actQuery.order("created_at", { ascending: false });
  if (actQuery && typeof actQuery.limit === "function") actQuery = actQuery.limit(200);

  let lifecycleActQuery: any =
    supabase && typeof supabase.from === "function"
      ? supabase
          .from("activity_events")
          .select("id, event_type, entity_id, metadata, created_at")
          .eq("actor_id", userId)
      : null;
  if (lifecycleActQuery && typeof lifecycleActQuery.in === "function") {
    lifecycleActQuery = lifecycleActQuery.in("event_type", LIFECYCLE_TOMBSTONE_TYPES);
  }
  if (lifecycleActQuery && typeof lifecycleActQuery.order === "function") {
    lifecycleActQuery = lifecycleActQuery.order("created_at", { ascending: false });
  }
  if (lifecycleActQuery && typeof lifecycleActQuery.limit === "function") {
    lifecycleActQuery = lifecycleActQuery.limit(500);
  }

  let memoQuery: any =
    supabase && typeof supabase.from === "function"
      ? supabase
          .from("broker_memos")
          .select(
            "id, memo_text, routing_type, routing_summary, status, converted_to, tags, is_pinned, created_at, updated_at"
          )
          .eq("user_id", userId)
      : null;
  if (memoQuery && typeof memoQuery.neq === "function") memoQuery = memoQuery.neq("status", "archived");
  if (memoQuery && typeof memoQuery.order === "function") memoQuery = memoQuery.order("created_at", { ascending: false });
  if (memoQuery && typeof memoQuery.limit === "function") memoQuery = memoQuery.limit(60);

  const [wsResRaw, bldRes, actRes, lifecycleActRes, memoRes] = await Promise.all([
    listWorkspaceItemsForOwner(supabase, {
      ownerId: userId,
      isAdmin,
      limit: CANONICAL_IM_FETCH_LIMITS.workspaceItems + 1,
      includeArchived: true,
    }).catch(() => ({
      items: [] as WorkspaceItemRecord[],
      tableAvailable: false,
    })),
    safeRunQuery<{ data: any[] | null }>(bldQuery, { data: [] }),
    safeRunQuery<{ data: any[] | null }>(actQuery, { data: [] }),
    safeRunQuery<{ data: any[] | null }>(lifecycleActQuery, { data: [] }),
    safeRunQuery<{ data: any[] | null }>(memoQuery, { data: [] }),
  ]);
  const wsTruncated = wsResRaw.items.length > CANONICAL_IM_FETCH_LIMITS.workspaceItems;
  const wsRes = {
    ...wsResRaw,
    items: wsTruncated
      ? wsResRaw.items.slice(0, CANONICAL_IM_FETCH_LIMITS.workspaceItems)
      : wsResRaw.items,
  };

  const mergedActivityEvents = (() => {
    const seenIds = new Set<string>();
    const combined: any[] = [];
    for (const row of [...(actRes?.data || []), ...(lifecycleActRes?.data || [])]) {
      if (!row || typeof row !== "object") continue;
      const rowKey = row.id
        ? String(row.id)
        : `${row.event_type || ""}:${row.entity_id || ""}:${row.created_at || ""}:${
            row.metadata?.building_id || row.metadata?.im_id || row.metadata?.memo_id || ""
          }`;
      if (seenIds.has(rowKey)) continue;
      seenIds.add(rowKey);
      combined.push(row);
    }
    combined.sort(
      (a, b) =>
        new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    );
    return combined;
  })();

  const rawBuildingsUnsorted = [...(bldRes?.data || [])];
  rawBuildingsUnsorted.sort((a: any, b: any) => {
    const tDiff =
      new Date(b?.updated_at || b?.created_at || 0).getTime() -
      new Date(a?.updated_at || a?.created_at || 0).getTime();
    if (Number.isFinite(tDiff) && tDiff !== 0) return tDiff;
    return String(b?.id || "").localeCompare(String(a?.id || ""));
  });
  const buildingsTruncated = rawBuildingsUnsorted.length > CANONICAL_IM_FETCH_LIMITS.buildings;
  const buildings = buildingsTruncated
    ? rawBuildingsUnsorted.slice(0, CANONICAL_IM_FETCH_LIMITS.buildings)
    : rawBuildingsUnsorted;
  if (targetId && isUuid(targetId) && !buildings.some((b) => b.id === targetId)) {
    const check = await assertBuildingOwner(supabase, targetId, userId, {
      allowAdmin: true,
      role,
    });
    if (check.ok) {
      const { data: singleBld } = await safeRunQuery<{ data: any }>(
        supabase
          .from("building_ssot_lite")
          .select(
            "id, owner_id, area_signal, asset_type, price_band, fit_summary, status, updated_at, layers, input_type, raw_input"
          )
          .eq("id", targetId)
          .maybeSingle(),
        { data: null }
      );
      if (singleBld) buildings.unshift(singleBld);
    }
  }

  const buildingIds = Array.from(
    new Set([
      ...buildings.map((b) => b.id),
      ...wsRes.items
        .filter((it) => !it.deletedAt && it.status !== "archived")
        .map((it) => (typeof it.buildingId === "string" ? it.buildingId.trim() : ""))
        .filter((id) => Boolean(id) && isUuid(id)),
    ])
  );
  // Split blind_teaser vs IM queries so 500 recent DealCard teasers never push older IMs past the 500-row cap (R2-G10-03).
  const docSelectCols =
    "id, building_id, document_type, title, status, updated_at, created_at, card4:body->card4, dealPoints:body->dealPoints, card4Headline:body->card4Headline, card4Points:body->card4Points, ssot_summary:body->ssot_summary, version_no:body->version_no, rent_roll:body->rent_roll, floor_leases:body->floor_leases, axios_highlights:body->axios_highlights, handover_note:body->handover_note, broker_contact:body->broker_contact, investment_posture:body->investment_posture, photos_v2:body->photos_v2, photos:body->photos, parcels:body->parcels, pnus:body->pnus";

  let teaserDocQuery: any =
    buildingIds.length > 0 && supabase && typeof supabase.from === "function"
      ? supabase.from("document_objects").select(docSelectCols).in("building_id", buildingIds)
      : null;
  if (teaserDocQuery && typeof teaserDocQuery.in === "function") {
    teaserDocQuery = teaserDocQuery.in("document_type", ["blind_teaser"]);
  }
  if (teaserDocQuery && typeof teaserDocQuery.neq === "function") {
    teaserDocQuery = teaserDocQuery.neq("status", "archived");
  }
  if (teaserDocQuery && typeof teaserDocQuery.order === "function") {
    teaserDocQuery = teaserDocQuery.order("updated_at", { ascending: false });
  }
  if (teaserDocQuery && typeof teaserDocQuery.limit === "function") {
    teaserDocQuery = teaserDocQuery.limit(CANONICAL_IM_FETCH_LIMITS.buildings + 1);
  }

  let imDocQuery: any =
    buildingIds.length > 0 && supabase && typeof supabase.from === "function"
      ? supabase.from("document_objects").select(docSelectCols).in("building_id", buildingIds)
      : null;
  if (imDocQuery && typeof imDocQuery.in === "function") {
    imDocQuery = imDocQuery.in("document_type", ["mobile_im", "im_lite", "im_lite_draft"]);
  }
  if (imDocQuery && typeof imDocQuery.neq === "function") {
    imDocQuery = imDocQuery.neq("status", "archived");
  }
  if (imDocQuery && typeof imDocQuery.order === "function") {
    imDocQuery = imDocQuery.order("updated_at", { ascending: false });
  }
  if (imDocQuery && typeof imDocQuery.limit === "function") {
    imDocQuery = imDocQuery.limit(CANONICAL_IM_FETCH_LIMITS.documents + 1);
  }

  const [teaserDocsRes, imDocsRes] = await Promise.all([
    safeRunQuery<{ data: any[] | null; error?: unknown }>(teaserDocQuery, { data: [] }),
    safeRunQuery<{ data: any[] | null; error?: unknown }>(imDocQuery, { data: [] }),
  ]);

  const sortDocsDeterministically = (rows: any[]) =>
    [...rows].sort((a: any, b: any) => {
      const tDiff =
        new Date(b?.updated_at || b?.created_at || 0).getTime() -
        new Date(a?.updated_at || a?.created_at || 0).getTime();
      if (Number.isFinite(tDiff) && tDiff !== 0) return tDiff;
      return String(b?.id || "").localeCompare(String(a?.id || ""));
    });

  const rawTeaserDocs = sortDocsDeterministically(
    ((teaserDocsRes?.data || []) as any[]).filter(
      (d) => !d?.document_type || d.document_type === "blind_teaser"
    )
  ).slice(0, CANONICAL_IM_FETCH_LIMITS.buildings);

  const rawImDocsAll = sortDocsDeterministically(
    ((imDocsRes?.data || []) as any[]).filter(
      (d) =>
        !d?.document_type ||
        d.document_type === "mobile_im" ||
        d.document_type === "im_lite" ||
        d.document_type === "im_lite_draft"
    )
  );
  const docsTruncated = rawImDocsAll.length > CANONICAL_IM_FETCH_LIMITS.documents;
  const rawImDocs = docsTruncated
    ? rawImDocsAll.slice(0, CANONICAL_IM_FETCH_LIMITS.documents)
    : rawImDocsAll;

  const docMapById = new Map<string, any>();
  for (const d of [...rawImDocs, ...rawTeaserDocs]) {
    if (d?.id) {
      docMapById.set(String(d.id), d);
    }
  }
  const docs = docMapById.size > 0 ? Array.from(docMapById.values()) : [...rawImDocs, ...rawTeaserDocs];
  const imQueryOk =
    !(bldRes as { error?: unknown })?.error &&
    !imDocsRes?.error &&
    wsRes.tableAvailable !== false;
  const dealsQueryOk =
    !(bldRes as { error?: unknown })?.error || wsRes.tableAvailable !== false;

  // Map legacy buildings -> dealcards
  const dealcards: Array<Record<string, any>> = buildings.map((b) => {
    const teaserDoc = docs.find((d) => d.building_id === b.id && d.document_type === "blind_teaser");
    const imDocForBld = docs.find(
      (d) =>
        d.building_id === b.id &&
        (d.document_type === "mobile_im" ||
          d.document_type === "im_lite" ||
          d.document_type === "im_lite_draft")
    );
    const layersObj = (b.layers as Record<string, any>) || {};
    const gfaSqmRaw = Number(layersObj.building_register?.gross_floor_area_sqm || 0);
    const landSqmRaw = Number(layersObj.building_register?.land_area_sqm || 0);
    const rawImPosture = String(
      imDocForBld?.investment_posture ||
        imDocForBld?.ssot_summary?.investment_posture ||
        imDocForBld?.body?.investment_posture ||
        layersObj.deal_terms?.investment_posture ||
        ""
    ).trim();
    const mappedImPosture: DealCardPosture | undefined =
      rawImPosture === "owner_occupied" || rawImPosture === "owner_occupier"
        ? "owner_occupied"
        : ["value_add", "development", "redevelopment", "reconstruction"].includes(rawImPosture)
        ? "value_add"
        : rawImPosture
        ? "income"
        : undefined;

    const bodyCard4 = (teaserDoc?.card4 ?? teaserDoc?.body?.card4) as Partial<Card4Data> | undefined;
    const posture: DealCardPosture = bodyCard4?.posture || mappedImPosture || "income";
    const region = bodyCard4?.region || b.area_signal || "서울시 핵심 권역";
    const use = bodyCard4?.use || b.asset_type || "근린생활시설";
    const imAskingManwon = Number(
      imDocForBld?.ssot_summary?.asking_price_manwon ??
        imDocForBld?.body?.ssot_summary?.asking_price_manwon ??
        layersObj.deal_terms?.asking_price_manwon ??
        0
    );
    const priceBand =
      bodyCard4?.priceBand ||
      b.price_band ||
      formatBlindPriceBandFromManwon(imAskingManwon) ||
      "가격 협의";
    const teaserCard4Points = teaserDoc?.card4Points ?? teaserDoc?.body?.card4Points;
    const teaserDealPoints = teaserDoc?.dealPoints ?? teaserDoc?.body?.dealPoints;
    const rawPoints: string[] = Array.isArray(bodyCard4?.points)
      ? bodyCard4!.points
      : Array.isArray(teaserCard4Points) && teaserCard4Points.length > 0
      ? teaserCard4Points
      : Array.isArray(teaserDealPoints)
      ? teaserDealPoints
      : synthesizeBlindSafeImPoints({ imDoc: imDocForBld, layersObj, fitSummary: b.fit_summary, region, use, posture });
    const repairedPoints = repairDealCardPoints(rawPoints);
    const points: [string, string, string] = [
      repairedPoints[0] || repairDealCardLine(`${region} 핵심 입지`),
      repairedPoints[1] || repairDealCardLine(`${use} 추천 매물`),
      repairedPoints[2] || "안정적 임대수익 기대",
    ];
    const hash = bodyCard4?.card4_hash || computeCard4Hash({ region, use, priceBand, points });
    const gfaPyung = bodyCard4?.gfaPyung || (gfaSqmRaw > 0 ? Math.round(m2ToPyeong(gfaSqmRaw)) : undefined);
    const landAreaPyung = bodyCard4?.landAreaPyung || (landSqmRaw > 0 ? Math.round(m2ToPyeong(landSqmRaw)) : undefined);
    const area = resolveCard4AreaLabel({ ...bodyCard4, posture, gfaPyung, landAreaPyung }, { gfaPyung, landAreaPyung });
    const headline =
      repairDealCardLine(bodyCard4?.headline) ||
      repairDealCardLine(typeof (teaserDoc?.card4Headline ?? teaserDoc?.body?.card4Headline) === "string"
        ? (teaserDoc?.card4Headline ?? teaserDoc?.body?.card4Headline)
        : "") ||
      generateAiOgHeadline({ posture, points });

    const hydratedCandidates = normalizeCard4PointCandidates(bodyCard4?.pointCandidates);

    const card4: Card4Data = {
      headline,
      posture,
      region,
      use,
      area,
      gfaPyung,
      landAreaPyung,
      priceBand,
      points,
      ...(hydratedCandidates && hydratedCandidates.length > 0
        ? { pointCandidates: hydratedCandidates }
        : {}),
      ...(bodyCard4?.pointTones ? { pointTones: bodyCard4.pointTones } : {}),
      ...(bodyCard4?.pointBriefs ? { pointBriefs: bodyCard4.pointBriefs } : {}),
      provenance: bodyCard4?.provenance || { points: ["public", "broker", "ai"] },
      ...(bodyCard4?.pairedMemoId ? { pairedMemoId: bodyCard4.pairedMemoId } : {}),
      ...(bodyCard4?.generationSource ? { generationSource: bodyCard4.generationSource } : {}),
      card4_version: bodyCard4?.card4_version || 1,
      card4_hash: hash,
    };

    const rawInputMemo =
      typeof (b as any).raw_input === "string" && (b as any).raw_input.trim().length > 0
        ? String((b as any).raw_input)
        : undefined;
    const inputTypeStr = typeof (b as any).input_type === "string" ? String((b as any).input_type) : undefined;
    const inferredOrigin = classifyDealCardOriginGroup({
      card4,
      generationSource: bodyCard4?.generationSource,
      inputType: inputTypeStr,
      pairedMemoId: bodyCard4?.pairedMemoId,
    });

    return {
      id: b.id,
      title: `${region} ${use}`.trim(),
      region,
      use,
      priceBand,
      status: b.status === "published" || teaserDoc?.status === "published" ? "sent" : "draft",
      updatedAt: formatRelativeTime(b.updated_at),
      updatedAtIso: typeof b.updated_at === "string" ? b.updated_at : undefined,
      hasUnpublishedEdits: false,
      card4: { ...card4, generationSource: card4.generationSource || inferredOrigin },
      ...(rawInputMemo ? { memoText: rawInputMemo } : {}),
      ...(bodyCard4?.pairedMemoId ? { pairedMemoId: bodyCard4.pairedMemoId } : {}),
      generationSource: (card4.generationSource || inferredOrigin) as DealCardGenerationSource,
    };
  });

  // Collect real photos per building & map legacy IM documents
  const realPhotosByBuildingId = new Map<string, any[]>();
  for (const d of docs) {
    if (!d.building_id || realPhotosByBuildingId.has(d.building_id)) continue;
    const norm = normalizeSummaryPhotoList(d.photos_v2 ?? d.photos ?? d.body?.photos_v2 ?? d.body?.photos);
    if (norm) realPhotosByBuildingId.set(d.building_id, norm);
  }

  const sortedImCandidateDocs = [...docs]
    .filter((d) => ["mobile_im", "im_lite", "im_lite_draft"].includes(d.document_type))
    .sort((a, b) => {
      const aPub = a.status === "published" || a.status === "broker_reviewed" ? 1 : 0;
      const bPub = b.status === "published" || b.status === "broker_reviewed" ? 1 : 0;
      if (aPub !== bPub) return bPub - aPub;
      return new Date(b.updated_at || b.created_at || 0).getTime() - new Date(a.updated_at || a.created_at || 0).getTime();
    });

  const seenImBuildingIds = new Set<string>();
  const imList: ImSummaryItem[] = sortedImCandidateDocs
    .filter((d) => {
      if (!d.building_id) return true;
      if (seenImBuildingIds.has(d.building_id)) return false;
      seenImBuildingIds.add(d.building_id);
      return true;
    })
    .map((d) => mapDocumentRowToImSummary(d, buildings, realPhotosByBuildingId));

  // Parse activity events (user-scoped) + pre-register tombstones from archived/soft-deleted workspace_items
  const deletedBuildingIds = new Set<string>();
  const restoredOrActiveBuildingIds = new Set<string>();
  const sentBuildingIds = new Set<string>();
  const deliveryLogsByBuilding = new Map<
    string,
    Array<{ loggedAt: string; channel?: string; recipientNote?: string }>
  >();
  const customUpsertedByBuilding = new Map<string, any>();
  const privateMemoPairingByBuilding = new Map<string, any>();
  const actUnconvertedMemos = new Map<string, UnconvertedMemoItem>();
  const actDeletedMemoIds = new Set<string>();
  const actRestoredMemoIds = new Set<string>();
  const actConvertedMemoToBuilding = new Map<string, string>();
  const deletedImIds = new Set<string>();
  const restoredOrActiveImIds = new Set<string>();
  const customImUpsertedByKey = new Map<string, { item: Record<string, any>; updatedAt: string }>();

  const activeWsDealAliases = new Set<string>();
  const activeWsDealUpdatedMs = new Map<string, number>();
  const activeWsImAliases = new Set<string>();
  const activeWsImUpdatedMs = new Map<string, number>();
  for (const wsIt of wsRes.items) {
    if (wsIt.status === "archived" || wsIt.deletedAt) continue;
    const payloadObj = (wsIt.draftPayload || {}) as Record<string, any>;
    const innerIm = (
      payloadObj.imItem && typeof payloadObj.imItem === "object"
        ? payloadObj.imItem
        : payloadObj
    ) as Record<string, any>;
    const innerImId = typeof innerIm.id === "string" ? innerIm.id.trim() : "";
    const aliases = [
      wsIt.id,
      wsIt.buildingId,
      wsIt.legacyId,
      wsIt.kind === "im" ? innerImId : "",
    ].filter((v): v is string => Boolean(v));
    const updMs = new Date(wsIt.updatedAt || 0).getTime();
    if (wsIt.kind === "dealcard") {
      for (const a of aliases) {
        activeWsDealAliases.add(a);
        const prevMs = activeWsDealUpdatedMs.get(a) ?? 0;
        if (updMs > prevMs) activeWsDealUpdatedMs.set(a, updMs);
      }
    } else if (wsIt.kind === "im") {
      for (const a of aliases) {
        activeWsImAliases.add(a);
        const prevMs = activeWsImUpdatedMs.get(a) ?? 0;
        if (updMs > prevMs) activeWsImUpdatedMs.set(a, updMs);
      }
    }
  }
  for (const wsIt of wsRes.items) {
    if (wsIt.status !== "archived" && !wsIt.deletedAt) continue;
    const aliases = [wsIt.id, wsIt.buildingId, wsIt.legacyId].filter((v): v is string => Boolean(v));
    if (wsIt.kind === "dealcard") {
      for (const a of aliases) {
        if (!activeWsDealAliases.has(a)) deletedBuildingIds.add(a);
      }
    } else if (wsIt.kind === "im") {
      for (const a of aliases) {
        if (!activeWsImAliases.has(a)) deletedImIds.add(a);
        const imPrefixMatch = String(a).match(
          /^im-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
        );
        if (imPrefixMatch?.[1] && !activeWsImAliases.has(imPrefixMatch[1])) {
          deletedImIds.add(imPrefixMatch[1]);
        }
      }
    }
  }

  for (const act of mergedActivityEvents) {
    const meta = (act.metadata as Record<string, any>) || {};
    const bId = String(meta.building_id || act.entity_id || "").trim();
    const metaCanonicalId = typeof meta.canonical_id === "string" ? meta.canonical_id.trim() : "";
    const metaLegacyId = typeof meta.legacy_id === "string" ? meta.legacy_id.trim() : "";
    const imKey = String(meta.im_id || meta.building_id || act.entity_id || "").trim();
    const memoIdKey = String(meta.memo_id || act.id || "").trim();

    if (act.event_type === "unconverted_memo_deleted" && memoIdKey) {
      if (!actRestoredMemoIds.has(memoIdKey)) actDeletedMemoIds.add(memoIdKey);
      continue;
    }
    if (act.event_type === "unconverted_memo_converted" && memoIdKey) {
      if (bId && !actConvertedMemoToBuilding.has(memoIdKey)) actConvertedMemoToBuilding.set(memoIdKey, bId);
      continue;
    }
    if (
      (act.event_type === "unconverted_memo_saved" ||
        act.event_type === "unconverted_memo_restored" ||
        act.event_type === "memo_saved") &&
      memoIdKey
    ) {
      const rawTxt = String(meta.memo_text || meta.memoText || "").trim();
      if (rawTxt && !actDeletedMemoIds.has(memoIdKey)) {
        actRestoredMemoIds.add(memoIdKey);
        if (!actUnconvertedMemos.has(memoIdKey)) {
          actUnconvertedMemos.set(memoIdKey, {
            id: memoIdKey,
            memoText: rawTxt,
            routingType: String(meta.routing_type || meta.routingType || "new_deal"),
            routingSummary: meta.routing_summary || meta.routingSummary || null,
            createdAt: act.created_at,
            updatedAt: act.created_at,
          });
        }
      }
      continue;
    }
    if (act.event_type === "dealcard_memo_paired" && bId && bId !== userId) {
      if (!privateMemoPairingByBuilding.has(bId)) {
        privateMemoPairingByBuilding.set(bId, {
          memoText: typeof meta.private_memo_text === "string" ? meta.private_memo_text : undefined,
          pairedMemoId: typeof meta.paired_memo_id === "string" ? meta.paired_memo_id : undefined,
          generationSource:
            meta.generation_source === "ai_memo" || meta.generation_source === "manual"
              ? meta.generation_source
              : undefined,
        });
      }
      if (typeof meta.paired_memo_id === "string" && meta.paired_memo_id) {
        actConvertedMemoToBuilding.set(meta.paired_memo_id, bId);
      }
      continue;
    }
    if (act.event_type === "im_deleted" && imKey) {
      const actMs = new Date(act.created_at || 0).getTime();
      const strippedImKey = imKey.replace(/^im-/i, "");
      if (!restoredOrActiveImIds.has(imKey) && !restoredOrActiveImIds.has(strippedImKey)) {
        const metaImId = typeof meta.im_id === "string" ? meta.im_id.trim() : "";
        const targetAliases =
          metaImId && metaImId !== bId
            ? [
                imKey,
                ...(strippedImKey && strippedImKey !== imKey ? [strippedImKey] : []),
                ...(bId && bId !== userId && !activeWsImAliases.has(bId) ? [bId] : []),
              ]
            : [
                imKey,
                ...(strippedImKey && strippedImKey !== imKey ? [strippedImKey] : []),
                ...(bId && bId !== userId ? [bId] : []),
              ];
        for (const alias of targetAliases) {
          const activeWsMs = activeWsImUpdatedMs.get(alias);
          if (typeof activeWsMs === "number" && actMs > 0 && activeWsMs > actMs + 2000) {
            continue;
          }
          deletedImIds.add(alias);
        }
      }
      continue;
    }
    if ((act.event_type === "im_restored" || act.event_type === "im_upserted") && imKey) {
      if (!deletedImIds.has(imKey)) {
        restoredOrActiveImIds.add(imKey);
        if (bId && bId !== userId) restoredOrActiveImIds.add(bId);
        if (meta.im_item && typeof meta.im_item === "object" && !customImUpsertedByKey.has(imKey)) {
          customImUpsertedByKey.set(imKey, {
            item: {
              ...(meta.im_item as Record<string, any>),
              hasUnpublishedEdits: Boolean(
                meta.hasUnpublishedEdits ?? (meta.im_item as Record<string, any>).hasUnpublishedEdits
              ),
            },
            updatedAt: act.created_at,
          });
        }
      }
      continue;
    }
    const dcAliases = Array.from(
      new Set([bId, metaCanonicalId, metaLegacyId].filter((v) => Boolean(v) && v !== userId))
    );
    if (dcAliases.length === 0) continue;

    if (act.event_type === "dealcard_deleted") {
      const actMs = new Date(act.created_at || 0).getTime();
      for (const alias of dcAliases) {
        const activeWsMs = activeWsDealUpdatedMs.get(alias);
        if (typeof activeWsMs === "number" && actMs > 0 && activeWsMs > actMs + 2000) {
          continue;
        }
        if (!restoredOrActiveBuildingIds.has(alias)) deletedBuildingIds.add(alias);
      }
    } else if (act.event_type === "dealcard_restored" || act.event_type === "dealcard_upserted") {
      if (!dcAliases.some((alias) => deletedBuildingIds.has(alias))) {
        for (const alias of dcAliases) {
          restoredOrActiveBuildingIds.add(alias);
        }
        if (typeof meta.paired_memo_id === "string" && meta.paired_memo_id && bId && bId !== userId) {
          actConvertedMemoToBuilding.set(meta.paired_memo_id, bId);
        }
        if (meta.card4 && bId && bId !== userId && !customUpsertedByBuilding.has(bId)) {
          customUpsertedByBuilding.set(bId, {
            card4: meta.card4 as Card4Data,
            updatedAt: act.created_at,
            status: meta.status === "sent" ? "sent" : undefined,
            hasUnpublishedEdits: Boolean(meta.has_unpublished_edits ?? meta.hasUnpublishedEdits),
            memoText: typeof meta.private_memo_text === "string" ? meta.private_memo_text : undefined,
            pairedMemoId: typeof meta.paired_memo_id === "string" ? meta.paired_memo_id : undefined,
            generationSource:
              meta.generation_source === "ai_memo" || meta.generation_source === "manual"
                ? meta.generation_source
                : undefined,
            ...(metaCanonicalId ? { canonicalId: metaCanonicalId } : {}),
            ...(metaLegacyId ? { legacyId: metaLegacyId } : {}),
          });
          if (allowMemStore && !isUuid(bId)) {
            updateQuickImCard4(bId, meta.card4 as Card4Data, {
              ownerId: userId,
              brokerProfile: brokerProfile || undefined,
            });
          }
        }
      }
    } else if (act.event_type === "dealcard_sent") {
      for (const alias of dcAliases) {
        sentBuildingIds.add(alias);
      }
    } else if (act.event_type === "dealcard_delivery_logged") {
      const loggedAt =
        typeof meta.logged_at === "string" && meta.logged_at
          ? meta.logged_at
          : String(act.created_at || "");
      if (loggedAt) {
        const entry = {
          loggedAt,
          ...(typeof meta.channel === "string" && meta.channel ? { channel: meta.channel } : {}),
          ...(typeof meta.recipient_note === "string" && meta.recipient_note
            ? { recipientNote: meta.recipient_note }
            : {}),
        };
        for (const alias of dcAliases) {
          const prevLogs = deliveryLogsByBuilding.get(alias) || [];
          if (!prevLogs.some((l) => l.loggedAt === loggedAt)) {
            deliveryLogsByBuilding.set(alias, [...prevLogs, entry].slice(0, 20));
          }
        }
      }
    }
  }

  // Merge broker_memos + Vitest memory state
  const memoMem = getWorkspaceMemoMemory();
  const memUnconverted = getUserMap(memoMem.unconvertedByUser, userId);
  const memDeletedMemos = getUserSet(memoMem.deletedMemoIdsByUser, userId);
  const memConvertedMap = getUserMap(memoMem.convertedMemoToBuildingByUser, userId);
  const memPairingByBuilding = getUserMap(memoMem.pairingByUserBuilding, userId);

  const pairedMemoRowByBuilding = new Map<string, { id: string; memoText: string; routingType?: string }>();
  const unconvertedMemoMap = new Map<
    string,
    UnconvertedMemoItem & { clientRequestKey?: string; ownerUserId?: string }
  >();
  const promotedTempMemoIds = new Set<string>();
  const requestKeyByCanonicalMemoId = new Map<string, string>();
  for (const act of mergedActivityEvents) {
    if (act.event_type !== "unconverted_memo_saved") continue;
    const meta = (act.metadata as Record<string, unknown>) || {};
    const mId = String(meta.memo_id || act.entity_id || "").trim();
    const tempId = typeof meta.temp_memo_id === "string" ? meta.temp_memo_id.trim() : "";
    const reqKey =
      typeof meta.client_request_key === "string" ? meta.client_request_key.trim() : "";
    if (mId && isUuid(mId)) {
      if (tempId && tempId !== mId) promotedTempMemoIds.add(tempId);
      if (reqKey && !requestKeyByCanonicalMemoId.has(mId)) {
        requestKeyByCanonicalMemoId.set(mId, reqKey);
      }
    }
  }

  for (const m of (memoRes?.data || []) as any[]) {
    if (!m?.id || typeof m.memo_text !== "string") continue;
    if (m.user_id !== undefined && m.user_id !== null && String(m.user_id) !== userId) continue;
    const mId = String(m.id);
    if (actDeletedMemoIds.has(mId) || memDeletedMemos.has(mId)) continue;
    const pairedTag = Array.isArray(m.tags)
      ? m.tags.find((t: unknown) => typeof t === "string" && t.startsWith("paired:"))
      : undefined;
    const linkedBuildingId =
      (typeof m.converted_to === "string" && m.converted_to.trim()) ||
      (typeof pairedTag === "string" ? pairedTag.slice("paired:".length).trim() : "") ||
      actConvertedMemoToBuilding.get(mId) ||
      memConvertedMap.get(mId) ||
      "";
    if (linkedBuildingId) {
      if (!pairedMemoRowByBuilding.has(linkedBuildingId)) {
        pairedMemoRowByBuilding.set(linkedBuildingId, {
          id: mId,
          memoText: m.memo_text,
          routingType: m.routing_type || "new_deal",
        });
      }
    } else if (m.status !== "converted") {
      const reqKey = requestKeyByCanonicalMemoId.get(mId);
      unconvertedMemoMap.set(mId, {
        id: mId,
        ownerUserId: userId,
        memoText: m.memo_text,
        routingType: String(m.routing_type || "new_deal"),
        routingSummary: m.routing_summary || null,
        createdAt: m.created_at || new Date().toISOString(),
        updatedAt: m.updated_at || null,
        isPinned: Boolean(m.is_pinned),
        ...(reqKey ? { clientRequestKey: reqKey } : {}),
      });
    }
  }

  for (const [mId, item] of actUnconvertedMemos.entries()) {
    if (promotedTempMemoIds.has(mId)) continue;
    if (actDeletedMemoIds.has(mId) || memDeletedMemos.has(mId)) continue;
    if (actConvertedMemoToBuilding.has(mId) || memConvertedMap.has(mId)) continue;
    if (!unconvertedMemoMap.has(mId)) {
      const reqKey = requestKeyByCanonicalMemoId.get(mId);
      unconvertedMemoMap.set(mId, {
        ...item,
        ownerUserId: userId,
        ...(reqKey ? { clientRequestKey: reqKey } : {}),
      });
    }
  }
  for (const [mId, item] of memUnconverted.entries()) {
    if (promotedTempMemoIds.has(mId)) continue;
    if (actDeletedMemoIds.has(mId) || memDeletedMemos.has(mId)) continue;
    if (actConvertedMemoToBuilding.has(mId) || memConvertedMap.has(mId)) continue;
    const prev = unconvertedMemoMap.get(mId);
    const memWithReq = item as UnconvertedMemoItem & {
      clientRequestKey?: string;
      ownerUserId?: string;
    };
    const reqKey =
      memWithReq.clientRequestKey || prev?.clientRequestKey || requestKeyByCanonicalMemoId.get(mId);
    unconvertedMemoMap.set(mId, {
      ...item,
      ownerUserId: userId,
      ...(reqKey ? { clientRequestKey: reqKey } : {}),
    });
  }
  const unconvertedMemos = Array.from(unconvertedMemoMap.values()).sort((a, b) => {
    const pinDiff = (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });

  // Merge Vitest QuickImStore ONLY when allowed and STRICTLY owned by userId (zero cross-user leakage)
  if (allowMemStore) {
    const ownedQuick = listAllQuickImRecords()
      .filter((rec) => rec.ownerId === userId || (isAdmin && rec.ownerId))
      .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
    const quickTarget = targetId ? getQuickImRecord(targetId) : null;
    if (
      quickTarget &&
      (quickTarget.ownerId === userId || isAdmin) &&
      !ownedQuick.some((r) => r.buildingId === quickTarget.buildingId)
    ) {
      ownedQuick.unshift(quickTarget);
    }
    for (const qRec of [...ownedQuick].reverse()) {
      mergeQuickRecordIntoLists(qRec, userId, dealcards, imList, sentBuildingIds, brokerProfile);
    }
  }

  // Merge activity custom DealCards (skip orphaned historical UUIDs whose building & workspace row are both gone)
  const liveUuidSet = new Set<string>(buildingIds.filter((id) => isUuid(id)));
  for (const wsItem of wsRes.items) {
    if (wsItem.status === "archived" || wsItem.deletedAt) continue;
    if (wsItem.id && isUuid(wsItem.id)) liveUuidSet.add(wsItem.id);
    if (wsItem.buildingId && isUuid(wsItem.buildingId)) liveUuidSet.add(wsItem.buildingId);
  }
  for (const [bId, customEntry] of customUpsertedByBuilding.entries()) {
    if (wsRes.tableAvailable && isUuid(bId) && !liveUuidSet.has(bId)) {
      continue;
    }
    const idx = dealcards.findIndex((dc) => dc.id === bId || dc.canonicalId === bId);
    const prevDc = idx >= 0 ? dealcards[idx] : undefined;
    const isSent = sentBuildingIds.has(bId) || (allowMemStore && isDealCardSent(bId)) || customEntry.status === "sent";
    const c4 = normalizeDealCardCopy(customEntry.card4, { fillHeadline: true });
    const resolvedGenSrc = classifyDealCardOriginGroup({
      card4: c4,
      generationSource: customEntry.generationSource || prevDc?.generationSource,
      pairedMemoId: customEntry.pairedMemoId || prevDc?.pairedMemoId,
    });
    const itemObj: Record<string, any> = {
      id: bId,
      title: `${c4.region || "새"} ${c4.use || "딜카드"}`.trim(),
      region: c4.region,
      use: c4.use,
      priceBand: c4.priceBand,
      status: isSent ? "sent" : "draft",
      updatedAt: formatRelativeTime(customEntry.updatedAt),
      updatedAtIso:
        typeof customEntry.updatedAt === "string" ? customEntry.updatedAt : prevDc?.updatedAtIso,
      hasUnpublishedEdits: Boolean(customEntry.hasUnpublishedEdits),
      card4: { ...c4, generationSource: c4.generationSource || resolvedGenSrc },
      ...(customEntry.memoText !== undefined ? { memoText: customEntry.memoText } : prevDc?.memoText ? { memoText: prevDc.memoText } : {}),
      ...(customEntry.pairedMemoId || prevDc?.pairedMemoId ? { pairedMemoId: customEntry.pairedMemoId || prevDc?.pairedMemoId } : {}),
      generationSource: resolvedGenSrc,
    };
    if (idx >= 0) dealcards[idx] = itemObj;
    else dealcards.unshift(itemObj);
  }

  // Authoritative canonical workspace_items overlay for DealCards
  for (const wsItem of [...wsRes.items].reverse()) {
    if (wsItem.status === "archived" || wsItem.deletedAt) continue;
    if (wsItem.kind === "dealcard") {
      try {
        mergeWorkspaceDealCard(wsItem, dealcards);
        if (!wsItem.buildingId && wsItem.legacyId && !isUuid(wsItem.id)) {
          const merged = dealcards.find((dc) => dc.canonicalId === wsItem.id);
          if (merged) merged.id = wsItem.legacyId;
        }
      } catch (err) {
        console.warn("[workspace/summary] skipping malformed dealcard item:", wsItem.id, err);
      }
    }
  }

  const finalDealcards = dealcards
    .filter((dc) => {
      if (
        deletedBuildingIds.has(dc.id) ||
        (dc.canonicalId && deletedBuildingIds.has(dc.canonicalId)) ||
        (dc.legacyId && deletedBuildingIds.has(dc.legacyId))
      ) {
        return false;
      }
      if (allowMemStore && isDealCardDeleted(dc.id) && !restoredOrActiveBuildingIds.has(dc.id)) return false;
      return true;
    })
    .map((dc) => {
      const memPair = memPairingByBuilding.get(dc.id);
      const actPair = privateMemoPairingByBuilding.get(dc.id);
      const rowPair = pairedMemoRowByBuilding.get(dc.id);
      const resolvedMemoText = memPair?.memoText ?? actPair?.memoText ?? dc.memoText ?? rowPair?.memoText;
      const resolvedPairedMemoId =
        memPair?.pairedMemoId || actPair?.pairedMemoId || dc.pairedMemoId || dc.card4?.pairedMemoId || rowPair?.id;
      const resolvedGen = classifyDealCardOriginGroup({
        card4: dc.card4,
        generationSource: memPair?.generationSource || actPair?.generationSource || dc.generationSource,
        pairedMemoId: resolvedPairedMemoId,
      });
      const dcAliases = [dc.id, dc.canonicalId, dc.buildingId, dc.legacyId].filter(
        (v): v is string => Boolean(v)
      );
      const actDeliveryLogs = dcAliases.flatMap((aid) => deliveryLogsByBuilding.get(aid) || []);
      const existingDeliveryLogs = Array.isArray(dc.deliveryLogs) ? dc.deliveryLogs : [];
      const mergedDeliveryLogs = [...existingDeliveryLogs];
      for (const l of actDeliveryLogs) {
        if (!mergedDeliveryLogs.some((e) => e.loggedAt === l.loggedAt)) {
          mergedDeliveryLogs.push(l);
        }
      }
      const effectiveStatus =
        dc.status === "sent" || sentBuildingIds.has(dc.id) || (allowMemStore && isDealCardSent(dc.id))
          ? ("sent" as const)
          : ("draft" as const);
      const resolvedPublishedCard4 =
        dc.publishedCard4 ??
        (effectiveStatus === "sent" && !dc.hasUnpublishedEdits ? dc.card4 : undefined);
      return {
        ...dc,
        status: effectiveStatus,
        ...(resolvedPublishedCard4 ? { publishedCard4: resolvedPublishedCard4 } : {}),
        ...(mergedDeliveryLogs.length > 0 ? { deliveryLogs: mergedDeliveryLogs } : {}),
        card4: {
          ...dc.card4,
          ...(resolvedPairedMemoId ? { pairedMemoId: resolvedPairedMemoId } : {}),
          generationSource: resolvedGen,
        },
        ...(resolvedMemoText !== undefined ? { memoText: resolvedMemoText } : {}),
        ...(resolvedPairedMemoId ? { pairedMemoId: resolvedPairedMemoId } : {}),
        generationSource: resolvedGen,
      };
    });

  // Merge custom IM activity overrides
  for (const [, customImEntry] of [...customImUpsertedByKey.entries()].reverse()) {
    const it = customImEntry.item;
    if (!it || (!it.id && !it.buildingId)) continue;
    const idx = imList.findIndex((im) => (it.id && im.id === it.id) || (it.buildingId && im.buildingId === it.buildingId));
    const prevPhotos = idx >= 0 ? imList[idx].photos : undefined;
    const itPhotos = normalizeSummaryPhotoList(it.photos) || prevPhotos;
    const mergedIm: ImSummaryItem = {
      ...(idx >= 0 ? imList[idx] : ({} as any)),
      ...it,
      ...(itPhotos ? { photos: itPhotos } : {}),
      id: String(it.id || (idx >= 0 ? imList[idx].id : it.buildingId)),
      buildingId: String(it.buildingId || (idx >= 0 ? imList[idx].buildingId : it.id)),
      brokerName: cleanBrokerField(it.brokerName, brokerProfile?.displayName),
      brokerageName: cleanBrokerField(it.brokerageName, brokerProfile?.company),
      brokerPhone: cleanBrokerField(it.brokerPhone, brokerProfile?.phone),
      updatedAt: formatRelativeTime(customImEntry.updatedAt),
      updatedAtIso:
        typeof customImEntry.updatedAt === "string"
          ? customImEntry.updatedAt
          : idx >= 0
          ? imList[idx].updatedAtIso
          : undefined,
      hasUnpublishedEdits: Boolean(
        it.hasUnpublishedEdits ?? (idx >= 0 ? imList[idx].hasUnpublishedEdits : false)
      ),
    };
    if (idx >= 0) imList.splice(idx, 1);
    imList.unshift(mergedIm);
  }

  // Authoritative canonical workspace_items overlay for IMs (overrides older activity_events snapshots
  // while preserving distinct sibling workspace IM documents sharing one buildingId — C05-2)
  for (const wsItem of [...wsRes.items].reverse()) {
    if (wsItem.status === "archived" || wsItem.deletedAt) continue;
    if (wsItem.kind === "im") {
      try {
        const payloadObj = (wsItem.draftPayload || {}) as Record<string, any>;
        const innerIm = (
          payloadObj.imItem && typeof payloadObj.imItem === "object"
            ? payloadObj.imItem
            : payloadObj
        ) as Record<string, any>;
        const targetImDocId = String(innerIm.id || wsItem.legacyId || wsItem.id).trim();
        const shieldedSiblings: ImSummaryItem[] = [];
        for (let i = imList.length - 1; i >= 0; i--) {
          const existing = imList[i];
          if (
            existing.canonicalId &&
            existing.canonicalId !== wsItem.id &&
            existing.id !== targetImDocId
          ) {
            shieldedSiblings.unshift(existing);
            imList.splice(i, 1);
          }
        }
        mergeWorkspaceIm(wsItem, imList, brokerProfile);
        if (shieldedSiblings.length > 0) {
          imList.push(...shieldedSiblings);
        }
      } catch (err) {
        console.warn("[workspace/summary] skipping malformed im item:", wsItem.id, err);
      }
    }
  }

  const taggedImCandidates = imList.map((im) => ({
    ...im,
    source: (im.canonicalId ? "workspace_item" : "document_object") as
      | "workspace_item"
      | "document_object",
  }));
  const canonicalImReps = selectCanonicalImRepresentatives(taggedImCandidates, deletedImIds, {
    activeOwnerId: isAdmin ? null : userId,
  });
  const finalImList: ImSummaryItem[] = canonicalImReps.map(({ source: _src, ...rest }) => {
    void _src;
    return rest as ImSummaryItem;
  });
  const imTruncated = Boolean(buildingsTruncated || wsTruncated || docsTruncated);

  // Never allow demo seeds in real production
  const cleanDealcards = isRealProductionRuntime()
    ? finalDealcards.filter((dc: Record<string, any>) => !/^bld-0[1-3]$/.test(String(dc.id)))
    : finalDealcards;

  let missingTarget:
    | { kind: "dealcard" | "memo"; id: string; reason: "deleted_or_archived" | "converted" | "not_found" }
    | undefined;
  const trimmedTargetId = targetId?.trim() || "";
  const trimmedMemoId = targetMemoId?.trim() || "";
  if (trimmedTargetId) {
    const matchedDc = cleanDealcards.some(
      (dc: Record<string, any>) =>
        dc.id === trimmedTargetId ||
        dc.canonicalId === trimmedTargetId ||
        dc.buildingId === trimmedTargetId ||
        dc.legacyId === trimmedTargetId
    );
    if (!matchedDc) {
      const archivedMatch = wsRes.items.some(
        (wsIt) =>
          wsIt.kind === "dealcard" &&
          (wsIt.status === "archived" || Boolean(wsIt.deletedAt)) &&
          [wsIt.id, wsIt.buildingId, wsIt.legacyId].includes(trimmedTargetId)
      );
      missingTarget = {
        kind: "dealcard",
        id: trimmedTargetId,
        reason:
          deletedBuildingIds.has(trimmedTargetId) || archivedMatch
            ? "deleted_or_archived"
            : "not_found",
      };
    }
  } else if (trimmedMemoId) {
    const matchedMemo = unconvertedMemos.some((m) => m.id === trimmedMemoId);
    if (!matchedMemo) {
      missingTarget = {
        kind: "memo",
        id: trimmedMemoId,
        reason:
          actDeletedMemoIds.has(trimmedMemoId) || memDeletedMemos.has(trimmedMemoId)
            ? "deleted_or_archived"
            : actConvertedMemoToBuilding.has(trimmedMemoId) || memConvertedMap.has(trimmedMemoId)
            ? "converted"
            : "not_found",
      };
    }
  }

  return {
    ok: true,
    dealcards: cleanDealcards,
    unconvertedMemos,
    imList: finalImList,
    ims: finalImList,
    imTruncated,
    imQueryOk,
    health: {
      dealsOk: dealsQueryOk,
      imOk: imQueryOk,
    },
    brokerProfile,
    ...(missingTarget ? { missingTarget } : {}),
  };
}
