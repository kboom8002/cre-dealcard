import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache, Suspense } from "react";
import { LazyQaFeedbackPinWidget } from '@/components/workspace/LazyQaFeedbackPinWidget';
import { createServiceClient } from "@/lib/supabase/service";
import { readBuilding } from '@/domain/building/im-core/read-building';
import { TeaserEventTracker } from '@/components/teaser/TeaserEventTracker';
import {
  toPublicDealCard,
  type PublicDealCardBrokerInput,
} from '@/domain/public-projection/deal-card';
import { evaluateDealCardPublicVisibility, PUBLIC_IM_DOC_STATUSES, PUBLIC_WORKSPACE_ITEM_STATUSES } from '@/domain/public-projection/visibility';
import { isOwnerOrAdmin } from '@/domain/public-projection/access';
import { getServerViewer } from '@/lib/server-viewer';
import { getCanonicalSiteUrl } from '@/lib/site-url';
import { getWorkspaceItemByAnyId } from '@/lib/workspace/workspace-repository';
import { computeCard4Hash, type Card4Data } from '@/lib/deal-card/card4-schema';
import {
  projectPublicDealCardDisplay,
  splitSemanticAreaRangeLabel,
} from '@/lib/deal-card/readiness';
import { shouldStripExactAreaFromPublicCard4 } from '@/lib/deal-card/public-snapshot';
import {
  getInboxState,
  getQuickImRecord,
  isDealCardDeleted,
  isUuid,
  resolveOrSynthesizeQuickImRecord,
  updateQuickImCard4,
  type StoredQuickImRecord,
} from '@/lib/im-lite/quick-generate-store';
import {
  isBuildingShareLinkRevoked,
  verifyShareLinkToken,
} from '@/lib/security/share-link-tokens';
import {
  allowDealPublicMemoryFallback,
  resolvePublicDealWorkspaceGuard,
} from '@/lib/og/deal-public-guard';
import { getDemoMobileIM } from '@/lib/demo/mobile-im-demo-data';

// v3 Goldilocks components
import { CTALadder } from '@/components/teaser/CTALadder';
import { TrustLine } from '@/components/teaser/TrustLine';
import { ReaderFontScaleToggle } from '@/components/ui/ReaderFontScaleToggle';
import { InAppBrowserBanner } from '@/components/public/InAppBrowserBanner';

import { m2ToPyeong } from '@/domain/building/im-core/facts/area';
import { healCorruptedRegionLabel } from '@/domain/building/dealcard-publication/banding-engine';
import { DEAL_CARD_HEADLINE_MAX, repairDealCardLine } from '@/lib/deal-card/copy-limits';
import { DealCardLineText } from '@/components/broker/deal-card/DealCardLineText';

interface PageProps { 
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}

const BROKER_PROFILE_SELECT_FULL =
  "user_id, slug, card_name, photo_url, deal_specialty, license_number, office_reg_number, office_address, representative_name, response_time_hours, total_deal_count_self";
const BROKER_PROFILE_SELECT_CORE =
  "user_id, slug, photo_url, deal_specialty, license_number, office_reg_number, response_time_hours, total_deal_count_self";
const BROKER_PROFILE_SELECT_MIN =
  "user_id, slug, license_number, office_reg_number";

function isSchemaColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  return /does not exist|schema cache/i.test(String(err.message || ""));
}

type SignalCardView = {
  id?: string;
  title?: string | null;
  area_signal?: string | null;
  asset_type?: string | null;
  price_band?: string | null;
  deal_points?: unknown;
  body?: unknown;
  status?: string | null;
  visibility?: string | null;
};

type TeaserDocView = {
  status?: string | null;
  body?: Record<string, unknown> | null;
};

interface LegacyDealCardActivityEvent {
  actor_id?: string | null;
  entity_id?: string | null;
  event_type?: string | null;
  metadata?: {
    building_id?: string;
    status?: string;
    card4?: Card4Data;
    broker_profile?: Record<string, unknown>;
  } | null;
  created_at?: string | null;
}

interface ActivityEventQueryLike
  extends PromiseLike<{ data?: LegacyDealCardActivityEvent[] | null }> {
  in?: (col: string, vals: string[]) => ActivityEventQueryLike;
  contains?: (col: string, val: Record<string, unknown>) => ActivityEventQueryLike;
  order?: (col: string, opts: { ascending: boolean }) => ActivityEventQueryLike;
  limit?: (n: number) => ActivityEventQueryLike;
}

function strOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function numOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const PUBLIC_IM_WORKSPACE_STATUS_SET = new Set<string>([
  ...PUBLIC_WORKSPACE_ITEM_STATUSES,
  "active",
]);
const PUBLIC_IM_DOC_TYPE_LIST = ["im_lite", "mobile_im", "im_pro"];

function isPublishedImDocRow(row: Record<string, unknown> | null | undefined): boolean {
  if (!row) return false;
  const docType = String(row.document_type || "");
  if (docType === "im_lite_draft") return false;
  if (docType && !PUBLIC_IM_DOC_TYPE_LIST.includes(docType)) return false;
  const status = String(row.status || "");
  if (!PUBLIC_IM_DOC_STATUSES.includes(status)) return false;
  if (row.visibility === "internal_only") return false;
  const body =
    row.body && typeof row.body === "object" ? (row.body as Record<string, unknown>) : null;
  if (body?.is_revoked === true) return false;
  return true;
}

async function hasPublishedWorkspaceIm(
  supabase: ReturnType<typeof createServiceClient>,
  candidateIds: string[]
): Promise<boolean> {
  const uniqueIds = Array.from(
    new Set(candidateIds.map((c) => String(c || "").trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) return false;
  const matches = await Promise.all(
    uniqueIds.map(async (cid) => {
      try {
        const imItem = await getWorkspaceItemByAnyId(supabase, cid, "im");
        return Boolean(
          imItem &&
            !imItem.deletedAt &&
            !imItem.revokedAt &&
            PUBLIC_IM_WORKSPACE_STATUS_SET.has(imItem.status)
        );
      } catch {
        // Pre-cutover or transient lookup fallback
        return false;
      }
    })
  );
  return matches.some(Boolean);
}

async function hasPublishedImExistence(
  supabase: ReturnType<typeof createServiceClient>,
  candidateIds: string[]
): Promise<boolean> {
  if (await hasPublishedWorkspaceIm(supabase, candidateIds)) {
    return true;
  }
  const uuidIds = Array.from(
    new Set(candidateIds.map((c) => String(c || "").trim()).filter((c) => isUuid(c)))
  );
  if (uuidIds.length === 0) return false;

  const baseQuery = supabase
    .from("document_objects")
    .select("id, status, body, document_type, visibility");

  if (uuidIds.length > 1 && baseQuery && typeof (baseQuery as { in?: unknown }).in === "function") {
    try {
      let batched: unknown = baseQuery
        .in("building_id", uuidIds)
        .in("document_type", PUBLIC_IM_DOC_TYPE_LIST)
        .in("status", [...PUBLIC_IM_DOC_STATUSES]);
      if (batched && typeof (batched as { order?: unknown }).order === "function") {
        batched = (batched as { order: (col: string, opts: { ascending: boolean }) => unknown }).order(
          "created_at",
          { ascending: false }
        );
      }
      if (batched && typeof (batched as { limit?: unknown }).limit === "function") {
        batched = (batched as { limit: (n: number) => unknown }).limit(5);
      }
      if (batched && typeof (batched as { then?: unknown }).then === "function") {
        const res = (await (batched as PromiseLike<{ data?: unknown }>)) ?? {};
        const rows = Array.isArray(res.data)
          ? (res.data as Array<Record<string, unknown>>)
          : res.data
          ? [res.data as Record<string, unknown>]
          : [];
        return rows.some((row) => isPublishedImDocRow(row));
      }
      if (batched && typeof (batched as { maybeSingle?: unknown }).maybeSingle === "function") {
        const res = await (batched as { maybeSingle: () => Promise<{ data?: unknown }> }).maybeSingle();
        const rows = Array.isArray(res?.data)
          ? (res.data as Array<Record<string, unknown>>)
          : res?.data
          ? [res.data as Record<string, unknown>]
          : [];
        return rows.some((row) => isPublishedImDocRow(row));
      }
    } catch {
      // Fallback to individual lookups if batched chain fails
    }
  }

  const singleMatches = await Promise.all(
    uuidIds.map(async (cid) => {
      try {
        const res = await supabase
          .from("document_objects")
          .select("id, status, body, document_type, visibility")
          .eq("building_id", cid)
          .in("document_type", PUBLIC_IM_DOC_TYPE_LIST)
          .in("status", [...PUBLIC_IM_DOC_STATUSES])
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        return isPublishedImDocRow(res?.data as Record<string, unknown> | null);
      } catch {
        return false;
      }
    })
  );
  return singleMatches.some(Boolean);
}

function normalizeSnapshotBrokerProfile(raw: Record<string, unknown>): PublicDealCardBrokerInput {
  const rawReg =
    raw.office_reg_number ??
    raw.officeRegNumber ??
    raw.registrationNo ??
    raw.registration_no ??
    null;
  const cleanReg =
    typeof rawReg === "string" && rawReg.trim() && rawReg.trim() !== "-" && !/미입력|미등록/.test(rawReg)
      ? rawReg.trim()
      : null;
  const resolvedSpecialty =
    strOrNull(raw.specialty) ||
    strOrNull(raw.company) ||
    strOrNull(raw.office_name) ||
    (cleanReg ? "검증 공인중개사" : null);
  return {
    display_name:
      strOrNull(raw.display_name) ||
      strOrNull(raw.displayName) ||
      strOrNull(raw.card_name) ||
      strOrNull(raw.representative_name) ||
      strOrNull(raw.representativeName) ||
      "담당 중개사",
    phone: strOrNull(raw.phone),
    slug: strOrNull(raw.slug),
    avatar_url: strOrNull(raw.avatar_url) || strOrNull(raw.photoUrl) || strOrNull(raw.photo_url),
    ...(resolvedSpecialty ? { specialty: resolvedSpecialty } : {}),
    company: strOrNull(raw.company),
    office_name: strOrNull(raw.office_name) || strOrNull(raw.officeName),
    office_address: strOrNull(raw.office_address) || strOrNull(raw.officeAddress),
    office_reg_number:
      strOrNull(raw.office_reg_number) ||
      strOrNull(raw.officeRegNumber) ||
      strOrNull(raw.registrationNo) ||
      strOrNull(raw.registration_no) ||
      cleanReg,
    representative_name: strOrNull(raw.representative_name) || strOrNull(raw.representativeName),
    response_guarantee_hours: numOrNull(raw.response_guarantee_hours),
    closed_deals: numOrNull(raw.closed_deals),
    is_licensed: Boolean(raw.is_licensed === true || raw.license_number || cleanReg),
  };
}

async function fetchPublicBrokerProfile(
  supabase: ReturnType<typeof createServiceClient>,
  ownerId: string
): Promise<PublicDealCardBrokerInput | null> {
  if (!ownerId || !supabase || typeof supabase.from !== "function") return null;

  const queryBrokerProfileRow = async () => {
    const full = await supabase
      .from("broker_profiles")
      .select(BROKER_PROFILE_SELECT_FULL)
      .eq("user_id", ownerId)
      .maybeSingle();
    if (!full?.error || !isSchemaColumnError(full.error)) return full;

    const core = await supabase
      .from("broker_profiles")
      .select(BROKER_PROFILE_SELECT_CORE)
      .eq("user_id", ownerId)
      .maybeSingle();
    if (!core?.error || !isSchemaColumnError(core.error)) return core;

    return await supabase
      .from("broker_profiles")
      .select(BROKER_PROFILE_SELECT_MIN)
      .eq("user_id", ownerId)
      .maybeSingle();
  };

  const queryBaseProfileRow = async () => {
    const full = await supabase
      .from("profiles")
      .select("display_name, phone, company, tagline, photo_url, role")
      .eq("id", ownerId)
      .maybeSingle();
    if (!full?.error || !isSchemaColumnError(full.error)) return full;
    return await supabase
      .from("profiles")
      .select("display_name, phone, company, role")
      .eq("id", ownerId)
      .maybeSingle();
  };

  const [bProfileRes, baseProfileRes] = await Promise.all([
    queryBrokerProfileRow(),
    queryBaseProfileRow(),
  ]);

  const bProfile = (bProfileRes?.data as Record<string, unknown> | null) ?? null;
  const baseProfile = (baseProfileRes?.data as Record<string, unknown> | null) ?? null;
  if (!bProfile && !baseProfile) return null;

  const avatarUrl = strOrNull(bProfile?.photo_url) || strOrNull(baseProfile?.photo_url);
  const displayName =
    strOrNull(baseProfile?.display_name) ||
    strOrNull(bProfile?.card_name) ||
    strOrNull(bProfile?.representative_name) ||
    "담당 중개사";
  const phone = strOrNull(baseProfile?.phone);
  const company = strOrNull(baseProfile?.company);
  const rawSpec = bProfile?.deal_specialty;
  const specStr = Array.isArray(rawSpec)
    ? rawSpec.map((item) => strOrNull(item)).filter(Boolean).join(", ")
    : typeof rawSpec === "string"
    ? rawSpec
    : undefined;
  const rawReg = bProfile?.office_reg_number ?? bProfile?.license_number ?? null;
  const cleanReg =
    typeof rawReg === "string" && rawReg.trim() && rawReg.trim() !== "-" && !/미입력|미등록/.test(rawReg)
      ? rawReg.trim()
      : null;
  const specialty =
    company ||
    specStr ||
    (baseProfile?.tagline ? String(baseProfile.tagline) : null) ||
    "검증 공인중개사";

  return {
    display_name: displayName,
    phone,
    specialty,
    company,
    office_address: strOrNull(bProfile?.office_address),
    office_reg_number: strOrNull(bProfile?.office_reg_number),
    representative_name: strOrNull(bProfile?.representative_name) ?? null,
    avatar_url: avatarUrl,
    is_licensed: Boolean(bProfile?.license_number || cleanReg),
    response_guarantee_hours: numOrNull(bProfile?.response_time_hours),
    closed_deals: numOrNull(bProfile?.total_deal_count_self),
    slug: strOrNull(bProfile?.slug),
  };
}

function extractCorrectionNotice(
  raw: unknown
): { message: string; updatedAt?: string } | null {
  if (typeof raw === "string") {
    const t = raw.trim();
    return t ? { message: t } : null;
  }
  if (raw && typeof raw === "object") {
    const rec = raw as Record<string, unknown>;
    const msg = strOrNull(rec.message ?? rec.text);
    if (!msg) return null;
    const updatedAt = strOrNull(rec.updatedAt ?? rec.updated_at);
    return updatedAt ? { message: msg, updatedAt } : { message: msg };
  }
  return null;
}

function buildDealCardDataFromQuickRecord(
  quickRec: StoredQuickImRecord,
  extra?: {
    workspaceItemStatus?: string | null;
    blockedReason?: string;
    buildingStatus?: string | null;
    draftOnly?: boolean;
    correctionNotice?: { message: string; updatedAt?: string } | null;
    liveDbProfile?: PublicDealCardBrokerInput | null;
  }
) {
  const live = extra?.liveDbProfile ?? null;
  const liveDisplayName =
    live?.display_name && live.display_name !== "담당 중개사"
      ? strOrNull(live.display_name)
      : null;
  const liveSpecialty =
    live?.specialty && live.specialty !== "검증 공인중개사"
      ? strOrNull(live.specialty)
      : null;
  const healedRegion = healCorruptedRegionLabel(quickRec.card4.region, [
    quickRec.address,
    quickRec.buildingName,
    quickRec.card4.headline,
  ]);
  const healedCard4Base =
    healedRegion === quickRec.card4.region
      ? quickRec.card4
      : { ...quickRec.card4, region: healedRegion };
  const quickProj = projectPublicDealCardDisplay(healedCard4Base);
  const hideQuickRawArea = shouldStripExactAreaFromPublicCard4(healedCard4Base);
  const healedCard4 = {
    ...healedCard4Base,
    region: quickProj.region || healedRegion,
    area: quickProj.area,
    ...(hideQuickRawArea ? { gfaPyung: undefined, landAreaPyung: undefined } : {}),
  };
  return {
    building: {
      id: quickRec.buildingId,
      address: quickRec.address,
      building_name: quickRec.buildingName,
      area_signal: healedCard4.region,
      asset_type: healedCard4.use,
      main_usage: healedCard4.use,
      price_band: healedCard4.priceBand,
      asking_price_krw: (quickRec.askingPriceManwon || 0) * 10_000,
      ...(hideQuickRawArea
        ? {}
        : {
            gross_floor_area_sqm: quickRec.specs?.gfaSqm,
            land_area_sqm: quickRec.specs?.landAreaSqm,
            total_floor_area_pyung: quickRec.specs?.gfaSqm
              ? Math.round(m2ToPyeong(quickRec.specs.gfaSqm))
              : undefined,
            land_area_pyung: quickRec.specs?.landAreaSqm
              ? Math.round(m2ToPyeong(quickRec.specs.landAreaSqm))
              : undefined,
          }),
      zoning: quickRec.specs?.zoning,
    } as Record<string, unknown>,
    signalCard: {
      id: quickRec.buildingId,
      title: `${healedCard4.region} ${healedCard4.use} ${healedCard4.priceBand}`.trim(),
      area_signal: healedCard4.region,
      asset_type: healedCard4.use,
      price_band: healedCard4.priceBand,
      deal_points: healedCard4.points,
      body: { shortSummary: healedCard4.points.join(" · ") },
      status: extra?.draftOnly ? "draft" : "published",
      visibility: "public",
    } as SignalCardView,
    teaserDoc: {
      status: extra?.draftOnly ? "draft" : "published",
      body: {
        card4: healedCard4,
        kakaoOgTitle: healedCard4.headline || undefined,
        title: healedCard4.headline || `${healedRegion} ${healedCard4.use}`,
        dealPoints: healedCard4.points,
        price_band: healedCard4.priceBand,
        region_display: healedRegion,
        key_points: healedCard4.points,
      },
    } as TeaserDocView,
    brokerProfile: (quickRec.brokerProfile || quickRec.basicImDoc?.facts?.brokerOffice || live
      ? (() => {
          const bp = (quickRec.brokerProfile ?? {}) as Record<string, unknown>;
          const bo = (quickRec.basicImDoc?.facts?.brokerOffice ?? {}) as Record<string, unknown>;
          const bpPhone = strOrNull(bp.phone);
          const boPhone = strOrNull(bo.phone);
          return {
            display_name:
              liveDisplayName ||
              strOrNull(bp.displayName) ||
              strOrNull(bp.display_name) ||
              strOrNull(bo.representative) ||
              "담당 중개사",
            phone:
              strOrNull(live?.phone) ||
              (bpPhone && bpPhone !== "-" ? bpPhone : null) ||
              (boPhone && boPhone !== "-" ? boPhone : null),
            specialty:
              liveSpecialty ||
              strOrNull(live?.company) ||
              strOrNull(bp.company) ||
              strOrNull(bo.name) ||
              "검증 공인중개사",
            company:
              strOrNull(live?.company) ||
              strOrNull(bp.company) ||
              strOrNull(bp.officeName) ||
              strOrNull(bo.name),
            office_address:
              strOrNull(live?.office_address) ||
              strOrNull(bp.officeAddress) ||
              strOrNull(bp.office_address) ||
              strOrNull(bo.address) ||
              strOrNull(bo.officeAddress),
            office_reg_number:
              strOrNull(live?.office_reg_number) ||
              strOrNull(bp.registrationNo) ||
              strOrNull(bp.office_reg_number) ||
              strOrNull(bo.registrationNo),
            representative_name:
              strOrNull(live?.representative_name) ||
              strOrNull(bp.representativeName) ||
              strOrNull(bp.representative_name) ||
              strOrNull(bo.representative) ||
              null,
            avatar_url: strOrNull(live?.avatar_url) || strOrNull(bp.photoUrl),
            is_licensed: Boolean(
              live?.is_licensed || bp.registrationNo || bp.office_reg_number || bo.registrationNo
            ),
            response_guarantee_hours: live?.response_guarantee_hours ?? null,
            closed_deals: live?.closed_deals ?? null,
            slug: strOrNull(live?.slug) || strOrNull(bp.slug),
          };
        })()
      : null) as PublicDealCardBrokerInput | null,
    hasImDoc: Boolean(
      quickRec.basicImDoc &&
        typeof quickRec.basicImDoc === "object" &&
        "facts" in quickRec.basicImDoc &&
        quickRec.basicImDoc.facts
    ),
    isPptxApproved: Boolean(
      quickRec.basicImDoc &&
        typeof quickRec.basicImDoc === "object" &&
        "facts" in quickRec.basicImDoc &&
        quickRec.basicImDoc.facts
    ),
    pptxDownloadUrl: `/api/public/im-lite/${quickRec.buildingId}/pptx`,
    ownerId: quickRec.ownerId ?? null,
    buildingStatus: (extra?.buildingStatus ?? "public_signal_ready") as string | null,
    workspaceItemStatus: (extra?.workspaceItemStatus ?? null) as string | null,
    blockedReason: extra?.blockedReason as string | undefined,
    correctionNotice: extra?.correctionNotice ?? null,
  };
}

async function buildDealCardDataFromQuickRecordWithLiveProfile(
  supabase: ReturnType<typeof createServiceClient>,
  quickRec: StoredQuickImRecord,
  extra?: Omit<NonNullable<Parameters<typeof buildDealCardDataFromQuickRecord>[1]>, "liveDbProfile">,
  fallbackOwnerId?: string | null
) {
  const effectiveOwnerId = quickRec.ownerId || fallbackOwnerId || null;
  const liveDbProfile = effectiveOwnerId
    ? await fetchPublicBrokerProfile(supabase, effectiveOwnerId)
    : null;
  return buildDealCardDataFromQuickRecord(quickRec, {
    ...extra,
    liveDbProfile,
  });
}

function synthesizeReadOnlyQuickRecord(
  rawId: string,
  matched: LegacyDealCardActivityEvent
): StoredQuickImRecord {
  const card4 = matched.metadata!.card4!;
  return {
    buildingId: rawId,
    documentId: rawId,
    ownerId: matched.actor_id ?? undefined,
    buildingName: String(card4.headline || ""),
    address: String(card4.region || ""),
    askingPriceManwon: 0,
    posture: String(card4.posture || "income"),
    card4,
    brokerProfile: matched.metadata?.broker_profile as StoredQuickImRecord["brokerProfile"],
    rentRoll: [],
    fullDocBody: { ssot_summary: card4 },
    basicImDoc: {} as unknown as StoredQuickImRecord["basicImDoc"],
    createdAt: String(matched.created_at || new Date().toISOString()),
    updatedAt: String(matched.created_at || new Date().toISOString()),
  };
}

// ── 데이터 조회 ──
/**
 * WP-7.3C P1-1: legacy activity_events fallback must never present an unpublished
 * draft as published. A legacy card is public only when the latest lifecycle
 * transition is an explicit `dealcard_sent` (written by the gated publish paths);
 * `dealcard_upserted` (draft save) / `dealcard_restored` (restore → draft) alone
 * yield an owner-only draft preview.
 */
const DEALCARD_LIFECYCLE_EVENT_TYPES = new Set([
  "dealcard_upserted",
  "dealcard_sent",
  "dealcard_restored",
  "dealcard_deleted",
]);

function isVerifiedLifecycleActivityEvent(
  ev: LegacyDealCardActivityEvent | null | undefined
): boolean {
  if (!ev) return false;
  const evType = String(ev.event_type || "");
  if (DEALCARD_LIFECYCLE_EVENT_TYPES.has(evType)) {
    return Boolean(ev.actor_id);
  }
  return true;
}

function resolveLegacyEventPublication(matchingActs: LegacyDealCardActivityEvent[]): {
  matched: LegacyDealCardActivityEvent | null;
  isExplicitlySent: boolean;
} {
  const verifiedActs = matchingActs.filter(isVerifiedLifecycleActivityEvent);
  const latestWithCard4 =
    verifiedActs.find(
      (a) =>
        (a?.event_type === "dealcard_upserted" ||
          a?.event_type === "dealcard_sent" ||
          a?.event_type === "dealcard_restored") &&
        Boolean(a?.metadata?.card4)
    ) ?? null;
  const latestTransition = verifiedActs.find((a) =>
    ["dealcard_sent", "dealcard_restored", "dealcard_deleted"].includes(String(a?.event_type || ""))
  );
  const isExplicitlySent =
    latestTransition?.event_type === "dealcard_sent" ||
    (latestTransition?.event_type !== "dealcard_deleted" &&
      latestTransition?.event_type !== "dealcard_restored" &&
      ["sent", "published"].includes(String(latestWithCard4?.metadata?.status || "")));
  const matched =
    isExplicitlySent &&
    latestTransition?.event_type === "dealcard_sent" &&
    Boolean(latestTransition?.metadata?.card4)
      ? latestTransition
      : latestWithCard4;
  return { matched, isExplicitlySent };
}

function legacyEventExtra(
  isExplicitlySent: boolean,
  guard: { workspaceItemStatus: string | null; reason?: string }
): { workspaceItemStatus?: string | null; blockedReason?: string; buildingStatus?: string | null; draftOnly?: boolean } {
  if (isExplicitlySent) {
    return { workspaceItemStatus: guard.workspaceItemStatus, blockedReason: guard.reason };
  }
  return {
    workspaceItemStatus: "draft",
    blockedReason: guard.reason ?? "not_published",
    buildingStatus: "draft",
    draftOnly: true,
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function buildRedirectQueryString(
  sParams: { [key: string]: string | string[] | undefined }
): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(sParams)) {
    if (typeof v === "string") {
      qs.append(k, v);
    } else if (Array.isArray(v)) {
      for (const item of v) {
        if (typeof item === "string") qs.append(k, item);
      }
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : "";
}

// P0-SEC: React cache() — generateMetadata 와 page 가 같은 요청에서 한 번만 조회한다
// (readWithMigration 의 lazy-write 부수효과 중복 방지).
const getDealCardData = cache(async (id: string) => {
  const emptyData = {
    building: {} as Record<string, unknown>,
    signalCard: null as SignalCardView | null,
    teaserDoc: null as TeaserDocView | null,
    brokerProfile: null as PublicDealCardBrokerInput | null,
    hasImDoc: false,
    isPptxApproved: false,
    pptxDownloadUrl: `/api/public/im-lite/${id}/pptx`,
    ownerId: null as string | null,
    buildingStatus: "archived" as string | null,
    workspaceItemStatus: null as string | null,
    blockedReason: undefined as string | undefined,
    correctionNotice: null as { message: string; updatedAt?: string } | null,
    canonicalBuildingId: null as string | null,
  };

  const memoryFallbackAllowed = allowDealPublicMemoryFallback();
  if (
    memoryFallbackAllowed &&
    (isDealCardDeleted(id) ||
      Boolean(getInboxState().revokedBuildings[id]?.revoked) ||
      isBuildingShareLinkRevoked(id))
  ) {
    return { ...emptyData, buildingStatus: "archived", workspaceItemStatus: "revoked", blockedReason: "revoked" };
  }

  const supabase = createServiceClient();
  const guard = await resolvePublicDealWorkspaceGuard({ id, supabase });
  let canonicalBuildingId: string | null =
    guard.item?.buildingId && UUID_RE.test(guard.item.buildingId)
      ? guard.item.buildingId
      : null;
  if (!canonicalBuildingId && id.startsWith("bld-") && !guard.blocked && !guard.item) {
    try {
      const wsAny = await getWorkspaceItemByAnyId(supabase, id);
      if (
        wsAny &&
        !wsAny.deletedAt &&
        wsAny.status !== "archived" &&
        wsAny.buildingId &&
        UUID_RE.test(wsAny.buildingId)
      ) {
        canonicalBuildingId = wsAny.buildingId;
      }
    } catch {
      // Non-blocking fallback
    }
  }
  if (
    guard.blocked &&
    (guard.reason === "demo_disabled_prod" || guard.reason === "deleted" || guard.reason === "lookup_failed")
  ) {
    // WP-7.3C P1-1: lookup_failed = unexpected workspace_items DB error → fail closed (404).
    return {
      ...emptyData,
      buildingStatus: "archived",
      workspaceItemStatus: "archived",
      blockedReason: guard.reason,
    };
  }
  if (guard.blocked && guard.reason === "revoked") {
    return {
      ...emptyData,
      ownerId: guard.ownerId,
      buildingStatus: "archived",
      workspaceItemStatus: "revoked",
      blockedReason: "revoked",
      canonicalBuildingId,
    };
  }

  // Prefer canonical workspace_items projection when available (published_snapshot for public;
  // draftPayloadForOwnerOnly strictly hidden behind !isPublicDealCard for owner preview only).
  const activeSnapshot = guard.projection?.snapshot || (guard.reason === "not_published" ? guard.draftPayloadForOwnerOnly : null);
  if (guard.item && activeSnapshot) {
    const snap = activeSnapshot as Record<string, unknown>;
    const rawSnapCard4 =
      snap.card4 && typeof snap.card4 === "object"
        ? (snap.card4 as Record<string, unknown>)
        : null;
    const snapHeadline =
      strOrNull(rawSnapCard4?.headline) || strOrNull(snap.headline) || guard.item.title;
    const rawSnapRegion =
      strOrNull(rawSnapCard4?.region) ||
      strOrNull(snap.region) ||
      strOrNull(snap.area_signal) ||
      guard.item.address ||
      "";
    const snapRegion = healCorruptedRegionLabel(rawSnapRegion, [
      guard.item.address,
      guard.item.title,
      snapHeadline,
      strOrNull(snap.address),
      strOrNull(snap.raw_address),
      strOrNull(snap.road_address),
      strOrNull(snap.jibun_address),
    ]);
    const snapUse =
      strOrNull(rawSnapCard4?.use) || strOrNull(snap.use) || strOrNull(snap.asset_type) || "";
    const snapPriceBand =
      strOrNull(rawSnapCard4?.priceBand) ||
      strOrNull(snap.priceBand) ||
      strOrNull(snap.price_band) ||
      guard.item.priceBand ||
      "";
    const allowDemoSeed =
      memoryFallbackAllowed ||
      process.env.ALLOW_DEMO_SEEDS_IN_PROD === "1" ||
      process.env.ENABLE_DEMO_SEED === "true";
    const demoSnapFallback = allowDemoSeed
      ? getDemoMobileIM(guard.item.buildingId || id) ?? getDemoMobileIM(id)
      : null;
    const rawSnapArea =
      strOrNull(rawSnapCard4?.area) || strOrNull(snap.area) || strOrNull(snap.size_signal) || "";
    const snapArea =
      rawSnapArea && rawSnapArea !== "면적 미정"
        ? rawSnapArea
        : demoSnapFallback?.sizeSignal || rawSnapArea;
    const snapPoints = Array.isArray(rawSnapCard4?.points)
      ? rawSnapCard4.points
      : Array.isArray(snap.points)
      ? snap.points
      : [];
    const snapPosture = strOrNull(rawSnapCard4?.posture) || strOrNull(snap.posture) || "income";
    const normalizedSnapPoints: [string, string, string] = [
      typeof snapPoints[0] === "string" ? snapPoints[0] : "",
      typeof snapPoints[1] === "string" ? snapPoints[1] : "",
      typeof snapPoints[2] === "string" ? snapPoints[2] : "",
    ];
    const baseSnapCard4: Partial<Card4Data> = rawSnapCard4
      ? {
          ...(rawSnapCard4 as Partial<Card4Data>),
          headline: snapHeadline,
          region: snapRegion,
          use: snapUse,
          priceBand: snapPriceBand,
          area: snapArea,
          points: normalizedSnapPoints,
          posture: snapPosture as Card4Data["posture"],
        }
      : {
          headline: snapHeadline,
          region: snapRegion,
          use: snapUse,
          priceBand: snapPriceBand,
          area: snapArea,
          points: normalizedSnapPoints,
          posture: snapPosture as Card4Data["posture"],
        };
    const snapProjected = projectPublicDealCardDisplay(baseSnapCard4);
    const snapAreaMode = baseSnapCard4.disclosurePolicy?.areaMode;
    const hideSnapRawArea = snapAreaMode === "hidden" || snapAreaMode === "band";
    const resolvedSnapRegion = snapProjected.region || snapRegion;
    const resolvedSnapArea = snapProjected.area;
    const resolvedSnapPriceBand = snapProjected.priceBand || snapPriceBand;
    const resolvedSnapHeadline = snapProjected.headline || snapHeadline;
    const resolvedSnapPoints = snapProjected.points;
    const snapCard4: Record<string, unknown> = {
      ...baseSnapCard4,
      headline: resolvedSnapHeadline,
      region: resolvedSnapRegion,
      priceBand: resolvedSnapPriceBand,
      area: resolvedSnapArea,
      points: resolvedSnapPoints,
    };
    if (hideSnapRawArea) {
      delete snapCard4.gfaPyung;
      delete snapCard4.landAreaPyung;
    }
    const isPublishedProjection = Boolean(guard.projection?.snapshot);
    const rawSnapshotProfile = snap.brokerProfile || snap.broker_profile || null;
    let resolvedBrokerProfile: PublicDealCardBrokerInput | null =
      rawSnapshotProfile && typeof rawSnapshotProfile === "object"
        ? normalizeSnapshotBrokerProfile(rawSnapshotProfile as Record<string, unknown>)
        : null;
    const [dbProfile, hasImDoc] = await Promise.all([
      guard.ownerId ? fetchPublicBrokerProfile(supabase, guard.ownerId) : Promise.resolve(null),
      hasPublishedImExistence(supabase, [
        guard.item.buildingId || "",
        guard.item.legacyId || "",
        id,
      ]),
    ]);
    if (dbProfile) {
      const liveDisplayName =
        dbProfile.display_name && dbProfile.display_name !== "담당 중개사"
          ? dbProfile.display_name
          : null;
      const liveSpecialty =
        dbProfile.specialty && dbProfile.specialty !== "검증 공인중개사"
          ? dbProfile.specialty
          : null;
      resolvedBrokerProfile = resolvedBrokerProfile
        ? {
            ...resolvedBrokerProfile,
            ...dbProfile,
            display_name:
              liveDisplayName ||
              resolvedBrokerProfile.display_name ||
              dbProfile.display_name,
            representative_name:
              dbProfile.representative_name ||
              resolvedBrokerProfile.representative_name ||
              resolvedBrokerProfile.representativeName ||
              null,
            office_address:
              dbProfile.office_address ||
              resolvedBrokerProfile.office_address ||
              resolvedBrokerProfile.officeAddress ||
              null,
            office_reg_number:
              dbProfile.office_reg_number ||
              resolvedBrokerProfile.office_reg_number ||
              resolvedBrokerProfile.officeRegNumber ||
              null,
            company:
              dbProfile.company ||
              resolvedBrokerProfile.company ||
              null,
            specialty:
              liveSpecialty ||
              resolvedBrokerProfile.specialty ||
              dbProfile.specialty ||
              null,
            phone:
              dbProfile.phone ||
              resolvedBrokerProfile.phone ||
              null,
            avatar_url:
              dbProfile.avatar_url ||
              resolvedBrokerProfile.avatar_url ||
              null,
            slug:
              dbProfile.slug ||
              resolvedBrokerProfile.slug ||
              null,
            response_guarantee_hours:
              dbProfile.response_guarantee_hours ??
              resolvedBrokerProfile.response_guarantee_hours ??
              null,
            closed_deals:
              dbProfile.closed_deals ??
              resolvedBrokerProfile.closed_deals ??
              null,
            is_licensed: Boolean(
              dbProfile.is_licensed || resolvedBrokerProfile.is_licensed
            ),
          }
        : dbProfile;
    }
    if (demoSnapFallback?.broker) {
      const demoRepName =
        demoSnapFallback.broker.representativeName === "홍길동"
          ? "김도윤"
          : demoSnapFallback.broker.representativeName;
      resolvedBrokerProfile = {
        ...(resolvedBrokerProfile ?? {}),
        display_name:
          resolvedBrokerProfile?.display_name && resolvedBrokerProfile.display_name !== "홍길동"
            ? resolvedBrokerProfile.display_name
            : demoRepName || demoSnapFallback.broker.displayName,
        company: resolvedBrokerProfile?.company || demoSnapFallback.broker.company,
        representative_name:
          resolvedBrokerProfile?.representative_name ||
          resolvedBrokerProfile?.representativeName ||
          demoRepName ||
          null,
        office_reg_number:
          resolvedBrokerProfile?.office_reg_number ||
          resolvedBrokerProfile?.officeRegNumber ||
          demoSnapFallback.broker.officeRegNumber ||
          null,
        office_address:
          resolvedBrokerProfile?.office_address ||
          resolvedBrokerProfile?.officeAddress ||
          demoSnapFallback.broker.officeAddress ||
          null,
        phone: resolvedBrokerProfile?.phone || demoSnapFallback.broker.phone || null,
        slug: resolvedBrokerProfile?.slug || demoSnapFallback.broker.slug || null,
        is_licensed: true,
      };
    }
    const demoGfaMatch = demoSnapFallback?.sizeSignal?.match(/([\d,]+(?:\.\d+)?)\s*㎡/);
    const demoGfaSqm = demoGfaMatch ? Number(demoGfaMatch[1].replace(/,/g, "")) : undefined;
    return {
      building: {
        id: guard.item.buildingId || guard.item.id,
        area_signal: resolvedSnapRegion,
        asset_type: snapUse,
        price_band: resolvedSnapPriceBand,
        size_signal: resolvedSnapArea,
        ...(!hideSnapRawArea && demoGfaSqm && demoGfaSqm > 0 ? { total_area_sqm: demoGfaSqm } : {}),
        investment_posture: snapPosture,
        is_verified: Boolean(snap.is_verified),
      } as Record<string, unknown>,
      signalCard: {
        id: guard.item.id,
        title: resolvedSnapHeadline,
        area_signal: resolvedSnapRegion,
        asset_type: snapUse,
        price_band: resolvedSnapPriceBand,
        deal_points: resolvedSnapPoints,
        status: isPublishedProjection ? "published" : "draft",
        visibility: "public_blind",
      } as SignalCardView,
      teaserDoc: {
        status: isPublishedProjection ? "published" : "draft",
        body: {
          card4: snapCard4,
          ogTitle: resolvedSnapHeadline,
        },
      } as TeaserDocView,
      brokerProfile: resolvedBrokerProfile,
      hasImDoc: hasImDoc || Boolean(demoSnapFallback),
      isPptxApproved: Boolean(snap.isPptxApproved),
      pptxDownloadUrl: `/api/public/im-lite/${guard.item.buildingId || guard.item.legacyId || id}/pptx`,
      ownerId: guard.ownerId,
      buildingStatus: isPublishedProjection ? "public_signal_ready" : "draft",
      workspaceItemStatus: guard.workspaceItemStatus,
      blockedReason: guard.reason,
      correctionNotice: extractCorrectionNotice(guard.item.correctionNotice),
      canonicalBuildingId,
    };
  }

  const quickRec = memoryFallbackAllowed ? getQuickImRecord(id) : undefined;
  if (quickRec?.isRevoked) {
    return { ...emptyData, buildingStatus: "archived", workspaceItemStatus: "revoked", blockedReason: "revoked" };
  }
  if (quickRec && quickRec.ownerId) {
    return await buildDealCardDataFromQuickRecordWithLiveProfile(
      supabase,
      quickRec,
      {
        workspaceItemStatus: guard.workspaceItemStatus,
        blockedReason: guard.reason,
      },
      guard.ownerId
    );
  }

  if (!isUuid(id)) {
    try {
      let actQuery = supabase
        .from("activity_events")
        .select("actor_id, entity_id, event_type, metadata, created_at") as unknown as ActivityEventQueryLike;
      if (typeof actQuery.in === "function") {
        actQuery = actQuery.in("event_type", [
          "dealcard_upserted",
          "dealcard_sent",
          "dealcard_restored",
          "dealcard_deleted",
          "link_revoked",
          "link_restored",
        ]);
      }
      if (typeof actQuery.contains === "function") {
        actQuery = actQuery.contains("metadata", { building_id: id });
      }
      if (typeof actQuery.order === "function") {
        actQuery = actQuery.order("created_at", { ascending: false });
      }
      if (typeof actQuery.limit === "function") {
        actQuery = actQuery.limit(50);
      }
      const { data: acts } = await actQuery;
      const matchingActs = (acts || []).filter(
        (a) =>
          String(a?.metadata?.building_id || a?.entity_id || "").trim() === id &&
          isVerifiedLifecycleActivityEvent(a)
      );
      const latestLifecycle = matchingActs.find((a) =>
        ["dealcard_upserted", "dealcard_sent", "dealcard_restored", "dealcard_deleted"].includes(
          String(a?.event_type || "")
        )
      );
      const latestRevoke = matchingActs.find((a) =>
        ["link_revoked", "link_restored"].includes(String(a?.event_type || ""))
      );
      if (
        latestLifecycle?.event_type === "dealcard_deleted" ||
        latestRevoke?.event_type === "link_revoked"
      ) {
        return { ...emptyData, buildingStatus: "archived" };
      }

      const { matched, isExplicitlySent } = resolveLegacyEventPublication(matchingActs);
      if (matched && matched.metadata?.card4) {
        const legacyExtra = legacyEventExtra(isExplicitlySent, guard);
        // Only hydrate the memory store with explicitly sent cards (a hydrated draft
        // would otherwise be re-served as published by the quickRec branch above).
        if (memoryFallbackAllowed && isExplicitlySent) {
          const hydrated = updateQuickImCard4(id, matched.metadata.card4, {
            ownerId: matched.actor_id ?? undefined,
            brokerProfile: matched.metadata.broker_profile as StoredQuickImRecord["brokerProfile"],
          });
          if (hydrated) {
            return await buildDealCardDataFromQuickRecordWithLiveProfile(
              supabase,
              hydrated,
              legacyExtra,
              guard.ownerId
            );
          }
        }
        return await buildDealCardDataFromQuickRecordWithLiveProfile(
          supabase,
          synthesizeReadOnlyQuickRecord(String(id), matched),
          legacyExtra,
          guard.ownerId
        );
      }

      if (memoryFallbackAllowed) {
        const synthesizedNonUuid = await resolveOrSynthesizeQuickImRecord(id, supabase);
        if (synthesizedNonUuid) {
          return await buildDealCardDataFromQuickRecordWithLiveProfile(
            supabase,
            synthesizedNonUuid,
            {
              workspaceItemStatus: guard.workspaceItemStatus,
              blockedReason: guard.reason,
            },
            guard.ownerId
          );
        }
      }
    } catch {
      // ignore if activity_events unavailable
    }

    if (quickRec) {
      return await buildDealCardDataFromQuickRecordWithLiveProfile(
        supabase,
        quickRec,
        undefined,
        guard.ownerId
      );
    }

    const rawIdStr = String(id);
    if (rawIdStr.startsWith("bld-") || rawIdStr.startsWith("quick-")) {
      return { ...emptyData, buildingStatus: "archived" };
    }
  }

  let targetBuildingId = id;
  let [buildingRes, ssotMetaRes, signalCardRes, teaserDocRes, imDocRes] = await Promise.all([
    readBuilding(targetBuildingId, { client: supabase }),
    // P0-SEC: owner_id / status 는 SSoT 원천(building_ssot_lite)에서 직접 조회 (assets 에는 없음)
    supabase
      .from("building_ssot_lite")
      .select("owner_id, status")
      .eq("id", targetBuildingId)
      .maybeSingle(),
    supabase
      .from("building_signal_cards")
      .select("id, title, area_signal, asset_type, price_band, deal_points, body, status, visibility")
      .eq("building_id", targetBuildingId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("document_objects")
      .select("body, status")
      .eq("building_id", targetBuildingId)
      .eq("document_type", "blind_teaser")
      .neq("status", "archived")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // IM 문서 존재 여부 및 공식 승인 상태 확인 (published IM만 허용 — im_lite_draft/미발행 초안 제외)
    supabase
      .from("document_objects")
      .select("id, status, body, document_type, visibility")
      .eq("building_id", targetBuildingId)
      .in("document_type", PUBLIC_IM_DOC_TYPE_LIST)
      .in("status", [...PUBLIC_IM_DOC_STATUSES])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  // If id is a document_objects.id rather than a building_ssot_lite.id, resolve its building_id
  if (!ssotMetaRes.data && !buildingRes) {
    const { data: docLookup } = await supabase
      .from("document_objects")
      .select("building_id")
      .eq("id", id)
      .maybeSingle();

    if (docLookup?.building_id && isUuid(docLookup.building_id)) {
      targetBuildingId = docLookup.building_id;
      [buildingRes, ssotMetaRes, signalCardRes, teaserDocRes, imDocRes] = await Promise.all([
        readBuilding(targetBuildingId, { client: supabase }),
        supabase
          .from("building_ssot_lite")
          .select("owner_id, status")
          .eq("id", targetBuildingId)
          .maybeSingle(),
        supabase
          .from("building_signal_cards")
          .select("id, title, area_signal, asset_type, price_band, deal_points, body, status, visibility")
          .eq("building_id", targetBuildingId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("document_objects")
          .select("body, status")
          .eq("building_id", targetBuildingId)
          .eq("document_type", "blind_teaser")
          .neq("status", "archived")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("document_objects")
          .select("id, status, body, document_type, visibility")
          .eq("building_id", targetBuildingId)
          .in("document_type", PUBLIC_IM_DOC_TYPE_LIST)
          .in("status", [...PUBLIC_IM_DOC_STATUSES])
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
    } else if (quickRec) {
      return await buildDealCardDataFromQuickRecordWithLiveProfile(
        supabase,
        quickRec,
        {
          workspaceItemStatus: guard.workspaceItemStatus,
          blockedReason: guard.reason,
        },
        guard.ownerId
      );
    } else {
      const synthesized = memoryFallbackAllowed
        ? await resolveOrSynthesizeQuickImRecord(id, supabase)
        : null;
      if (synthesized) {
        return await buildDealCardDataFromQuickRecordWithLiveProfile(
          supabase,
          synthesized,
          {
            workspaceItemStatus: guard.workspaceItemStatus,
            blockedReason: guard.reason,
          },
          guard.ownerId
        );
      }
      try {
        let actQuery = supabase
          .from("activity_events")
          .select("actor_id, entity_id, event_type, metadata, created_at") as unknown as ActivityEventQueryLike;
        if (typeof actQuery.in === "function") {
          actQuery = actQuery.in("event_type", [
            "dealcard_upserted",
            "dealcard_sent",
            "dealcard_restored",
            "dealcard_deleted",
            "link_revoked",
            "link_restored",
          ]);
        }
        if (typeof actQuery.contains === "function") {
          actQuery = actQuery.contains("metadata", { building_id: id });
        }
        if (typeof actQuery.order === "function") {
          actQuery = actQuery.order("created_at", { ascending: false });
        }
        if (typeof actQuery.limit === "function") {
          actQuery = actQuery.limit(50);
        }
        const { data: acts } = await actQuery;
        const matchingActs = (acts || []).filter(
          (a) =>
            String(a?.metadata?.building_id || a?.entity_id || "").trim() === id &&
            isVerifiedLifecycleActivityEvent(a)
        );
        const latestLifecycle = matchingActs.find((a) =>
          ["dealcard_upserted", "dealcard_sent", "dealcard_restored", "dealcard_deleted"].includes(
            String(a?.event_type || "")
          )
        );
        const latestRevoke = matchingActs.find((a) =>
          ["link_revoked", "link_restored"].includes(String(a?.event_type || ""))
        );
        if (
          latestLifecycle?.event_type === "dealcard_deleted" ||
          latestRevoke?.event_type === "link_revoked"
        ) {
          return { ...emptyData, buildingStatus: "archived", workspaceItemStatus: "revoked", blockedReason: "revoked" };
        }
        const { matched, isExplicitlySent } = resolveLegacyEventPublication(matchingActs);
        if (matched && matched.metadata?.card4) {
          const legacyExtra = legacyEventExtra(isExplicitlySent, guard);
          if (memoryFallbackAllowed && isExplicitlySent) {
            const hydrated = updateQuickImCard4(id, matched.metadata.card4, {
              ownerId: matched.actor_id ?? undefined,
              brokerProfile: matched.metadata.broker_profile as StoredQuickImRecord["brokerProfile"],
            });
            if (hydrated) {
              return await buildDealCardDataFromQuickRecordWithLiveProfile(
                supabase,
                hydrated,
                legacyExtra,
                guard.ownerId
              );
            }
          }
          return await buildDealCardDataFromQuickRecordWithLiveProfile(
            supabase,
            synthesizeReadOnlyQuickRecord(String(id), matched),
            legacyExtra,
            guard.ownerId
          );
        }
      } catch {
        // ignore if activity_events unavailable
      }
    }
  }

  const ownerId: string | null = ssotMetaRes.data?.owner_id ?? null;
  const isTeaserRevoked = Boolean(
    (teaserDocRes.data?.body as Record<string, unknown> | undefined)?.is_revoked === true
  );
  const buildingStatus: string | null = isTeaserRevoked
    ? "archived"
    : (ssotMetaRes.data?.status ?? null);

  const imDocRow = imDocRes.data as Record<string, unknown> | null;
  const imDocBody = (imDocRow?.body as Record<string, unknown> | undefined) ?? {};
  const imApprovalStage =
    imDocRow?.approval_stage ?? imDocBody.approval_stage;
  const imPptxHash =
    imDocRow?.pptx_file_hash ?? imDocBody.pptx_file_hash;
  const imPptxDownloadUrl =
    (typeof imDocRow?.pptx_download_url === "string" ? imDocRow.pptx_download_url : undefined) ??
    (typeof imDocBody.pptx_download_url === "string" ? imDocBody.pptx_download_url : undefined);
  const hasPublishedImDoc = isPublishedImDocRow(imDocRow);
  const [brokerProfile, hasWorkspaceIm] = await Promise.all([
    ownerId ? fetchPublicBrokerProfile(supabase, ownerId) : Promise.resolve(null),
    hasPublishedImDoc
      ? Promise.resolve(true)
      : hasPublishedWorkspaceIm(supabase, [targetBuildingId, id]),
  ]);
  const hasImDoc = hasPublishedImDoc || hasWorkspaceIm;
  const isPptxApproved =
    hasPublishedImDoc &&
    (imApprovalStage === 'S70_FILE_APPROVAL' ||
      (imDocRes.data?.status === 'published' && !!imPptxHash));
  const pptxDownloadUrl = imPptxDownloadUrl || `/api/public/im-lite/${id}/pptx`;

  const rawBuildingObj = ((buildingRes as { data?: unknown } | null)?.data ?? buildingRes ?? {}) as Record<string, unknown>;
  const allowDemoSeed =
    memoryFallbackAllowed ||
    process.env.ALLOW_DEMO_SEEDS_IN_PROD === '1' ||
    process.env.ENABLE_DEMO_SEED === 'true';
  const demoImFallback = allowDemoSeed ? getDemoMobileIM(targetBuildingId) ?? getDemoMobileIM(id) : null;
  const demoFallbackGfaMatch = demoImFallback?.sizeSignal?.match(/([\d,]+(?:\.\d+)?)\s*㎡/);
  const demoFallbackGfaSqm = demoFallbackGfaMatch
    ? Number(demoFallbackGfaMatch[1].replace(/,/g, ''))
    : undefined;
  const syncedBuildingObj: Record<string, unknown> = demoImFallback
    ? {
        ...rawBuildingObj,
        ...(!rawBuildingObj.size_signal && demoImFallback.sizeSignal
          ? { size_signal: demoImFallback.sizeSignal }
          : {}),
        ...(!rawBuildingObj.total_area_sqm && demoFallbackGfaSqm && demoFallbackGfaSqm > 0
          ? { total_area_sqm: demoFallbackGfaSqm }
          : {}),
        ...(!rawBuildingObj.area_signal && demoImFallback.areaSignal
          ? { area_signal: demoImFallback.areaSignal }
          : {}),
        ...(!rawBuildingObj.asset_type && demoImFallback.assetType
          ? { asset_type: demoImFallback.assetType }
          : {}),
        ...(!rawBuildingObj.price_band && demoImFallback.priceBand
          ? { price_band: demoImFallback.priceBand }
          : {}),
      }
    : rawBuildingObj;

  const syncedBrokerProfile: PublicDealCardBrokerInput | null =
    demoImFallback?.broker && (brokerProfile || demoImFallback.broker)
      ? {
          ...(brokerProfile ?? {}),
          display_name: brokerProfile?.display_name || demoImFallback.broker.displayName,
          company: brokerProfile?.company || demoImFallback.broker.company,
          representative_name:
            brokerProfile?.representative_name || demoImFallback.broker.representativeName || null,
          office_reg_number:
            brokerProfile?.office_reg_number || demoImFallback.broker.officeRegNumber || null,
          office_address:
            brokerProfile?.office_address || demoImFallback.broker.officeAddress || null,
          phone: brokerProfile?.phone || demoImFallback.broker.phone || null,
          slug: brokerProfile?.slug || demoImFallback.broker.slug || null,
          is_licensed: true,
        }
      : brokerProfile;

  return {
    building: syncedBuildingObj,
    signalCard: (signalCardRes.data as SignalCardView | null) ?? null,
    teaserDoc: (teaserDocRes.data as TeaserDocView | null) ?? null,
    brokerProfile: syncedBrokerProfile,
    hasImDoc: hasImDoc || Boolean(demoImFallback),
    isPptxApproved,
    pptxDownloadUrl,
    ownerId,
    buildingStatus: buildingStatus || (demoImFallback ? "public_signal_ready" : null),
    workspaceItemStatus: guard.workspaceItemStatus,
    blockedReason: guard.reason,
    correctionNotice: extractCorrectionNotice(guard.item?.correctionNotice),
    canonicalBuildingId,
  };
});

type DealCardData = Awaited<ReturnType<typeof getDealCardData>>;

function PostureMeta(props: { input: DealCardData extends never ? never : unknown }) {
  void props.input;
  return null;
}

function asRec(val: unknown): Record<string, unknown> {
  return val && typeof val === "object" && !Array.isArray(val) ? (val as Record<string, unknown>) : {};
}

function collectRegionFallbackSources(data: DealCardData): string[] {
  const b = asRec(data.building);
  const attrs = asRec(b.attrs);
  const layers = asRec(b.layers);
  const loc = asRec(layers.location);
  const assetId = asRec(layers.asset_identity);
  const tBody = asRec(data.teaserDoc?.body);
  const tCard4 = asRec(tBody.card4);
  const lCard4 = asRec(layers.card4);
  const sBody = asRec(data.signalCard?.body);
  return [
    b.raw_address,
    b.raw_input,
    b.address,
    b.road_address,
    b.jibun_address,
    b.title,
    b.building_name,
    attrs.rawAddress,
    attrs.raw_address,
    attrs.address,
    attrs.roadAddress,
    attrs.jibunAddress,
    attrs.buildingName,
    loc.raw_address,
    loc.exact_address,
    loc.address,
    loc.road_address,
    loc.jibun_address,
    assetId.raw_address,
    assetId.address,
    assetId.road_address,
    assetId.jibun_address,
    data.signalCard?.title,
    sBody.title,
    tBody.title,
    tBody.ogTitle,
    tBody.kakaoOgTitle,
    tBody.card4Headline,
    tCard4.headline,
    lCard4.headline,
  ].filter((v): v is string => typeof v === "string" && v.trim().length > 0);
}

/** Server-only → public DTO. Only this crosses into JSX / client components. */
function projectPublic(id: string, data: DealCardData) {
  const sources = collectRegionFallbackSources(data);
  const rawBuilding = data.building as Record<string, unknown> | null | undefined;
  const rawAttrs =
    rawBuilding?.attrs && typeof rawBuilding.attrs === "object"
      ? (rawBuilding.attrs as Record<string, unknown>)
      : null;
  const rawLayers =
    rawBuilding?.layers && typeof rawBuilding.layers === "object"
      ? (rawBuilding.layers as Record<string, unknown>)
      : null;
  const rawLayerCard4 =
    rawLayers?.card4 && typeof rawLayers.card4 === "object"
      ? (rawLayers.card4 as Record<string, unknown>)
      : null;

  const healedBuilding = rawBuilding
    ? {
        ...rawBuilding,
        ...(typeof rawBuilding.area_signal === "string"
          ? { area_signal: healCorruptedRegionLabel(rawBuilding.area_signal, sources) }
          : {}),
        ...(rawAttrs
          ? {
              attrs: {
                ...rawAttrs,
                ...(typeof rawAttrs.areaSignal === "string"
                  ? { areaSignal: healCorruptedRegionLabel(rawAttrs.areaSignal, sources) }
                  : {}),
              },
            }
          : {}),
        ...(rawLayers
          ? {
              layers: {
                ...rawLayers,
                ...(rawLayerCard4
                  ? {
                      card4: {
                        ...rawLayerCard4,
                        ...(typeof rawLayerCard4.region === "string"
                          ? { region: healCorruptedRegionLabel(rawLayerCard4.region, sources) }
                          : {}),
                      },
                    }
                  : {}),
              },
            }
          : {}),
      }
    : data.building;

  const healedSignalCard = data.signalCard
    ? {
        ...data.signalCard,
        ...(typeof data.signalCard.area_signal === "string"
          ? { area_signal: healCorruptedRegionLabel(data.signalCard.area_signal, sources) }
          : {}),
      }
    : data.signalCard;

  const tBody =
    data.teaserDoc?.body && typeof data.teaserDoc.body === "object"
      ? (data.teaserDoc.body as Record<string, unknown>)
      : null;
  const tCard4 =
    tBody?.card4 && typeof tBody.card4 === "object"
      ? (tBody.card4 as Record<string, unknown>)
      : null;
  const healedTeaserDoc =
    data.teaserDoc && tBody
      ? {
          ...data.teaserDoc,
          body: {
            ...tBody,
            ...(typeof tBody.region_display === "string"
              ? { region_display: healCorruptedRegionLabel(tBody.region_display, sources) }
              : {}),
            ...(tCard4
              ? {
                  card4: {
                    ...tCard4,
                    ...(typeof tCard4.region === "string"
                      ? { region: healCorruptedRegionLabel(tCard4.region, sources) }
                      : {}),
                  },
                }
              : {}),
          },
        }
      : data.teaserDoc;

  return toPublicDealCard({
    id,
    building: healedBuilding,
    signalCard: healedSignalCard,
    teaserDoc: healedTeaserDoc,
    brokerProfile: data.brokerProfile,
    hasImDoc: data.hasImDoc,
    isPptxApproved: data.isPptxApproved,
    pptxDownloadUrl: data.pptxDownloadUrl,
  });
}

function isPublicDealCard(data: DealCardData): boolean {
  if (data.blockedReason === "demo_disabled_prod" || data.blockedReason === "deleted" || data.blockedReason === "revoked") {
    return false;
  }
  return evaluateDealCardPublicVisibility({
    buildingStatus: data.buildingStatus,
    signalCardVisibility: data.signalCard?.visibility,
    signalCardStatus: data.signalCard?.status,
    teaserDocStatus: data.teaserDoc?.status,
    workspaceItemStatus: data.workspaceItemStatus,
  }).isPublic;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const data = await getDealCardData(id);

  // P0-SEC: 비공개(archived / internal_only) 딜카드는 크롤러에 어떤 내용도 노출하지 않는다.
  if (!isPublicDealCard(data)) {
    return {
      title: { absolute: "비공개 매물 안내 | 크리딜" },
      description: "담당 중개사가 비공개로 전환한 매물 안내입니다.",
      robots: { index: false, follow: false },
    };
  }

  const { og } = projectPublic(id, data);
  const ogTitle = og.title;
  const ogDescription = og.description || "상업용 부동산 비공개 매각 티저 — 담당 중개사 직통 문의";

  const siteUrl = getCanonicalSiteUrl();
  const teaserCard4 = (data.teaserDoc?.body as Record<string, unknown> | undefined)?.card4 as
    | Partial<Card4Data>
    | undefined;
  const projectedForHash = teaserCard4 ? projectPublicDealCardDisplay(teaserCard4) : null;
  const card4Hash = teaserCard4?.disclosurePolicy
    ? computeCard4Hash({
        ...(teaserCard4 as Card4Data),
        publicArea: projectedForHash?.area ?? '',
        publicRegion: projectedForHash?.region ?? '',
      })
    : typeof teaserCard4?.card4_hash === "string"
    ? teaserCard4.card4_hash
    : undefined;
  const absoluteOgImage = `${siteUrl}/api/og/deal/${id}/kakao-v2${card4Hash ? `?v=sz4-${encodeURIComponent(card4Hash)}` : '?v=sz4'}`;

  return {
    title: { absolute: `${ogTitle} | 크리딜 (CREDEAL)` },
    description: ogDescription,
    openGraph: {
      title: ogTitle,
      description: ogDescription,
      type: "article",
      images: [
        {
          url: absoluteOgImage,
          width: 1200,
          height: 630,
          alt: ogTitle,
        }
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description: ogDescription,
      images: [absoluteOgImage],
    },
  };
}

export const revalidate = 3600;

export default async function DealCardShortPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const sParams = searchParams ? await searchParams : {};
  const isPreviewMode = sParams.preview === "1" || sParams.preview === "true";
  const shareToken = typeof sParams.token === "string" ? sParams.token.trim() : "";
  const data = await getDealCardData(id);

  // Deleted / archived / prod-disabled demo seeds are blocked for everyone.
  if (
    data.blockedReason === "demo_disabled_prod" ||
    data.blockedReason === "deleted" ||
    data.workspaceItemStatus === "archived"
  ) {
    notFound();
  }

  const canonicalBuildingId =
    "canonicalBuildingId" in data && typeof data.canonicalBuildingId === "string"
      ? data.canonicalBuildingId
      : null;
  if (
    id.startsWith("bld-") &&
    canonicalBuildingId &&
    UUID_RE.test(canonicalBuildingId) &&
    canonicalBuildingId !== id
  ) {
    redirect(`/dc/${canonicalBuildingId}${buildRedirectQueryString(sParams)}`);
  }

  // Verify optional ?token= when provided.
  if (shareToken) {
    const tokenCheck = await verifyShareLinkToken({ token: shareToken, buildingId: id });
    if (!tokenCheck.valid) {
      const viewer = await getServerViewer();
      if (!isOwnerOrAdmin(viewer, data.ownerId)) notFound();
    }
  }

  // P0-SEC: 비공개 상태(building archived / signal card internal_only·archived / revoked / draft)는 공개 404.
  // 소유 중개사(또는 admin)는 인증 쿠키로 확인되어 계속 볼 수 있다 (revoked/draft preview).
  if (
    data.workspaceItemStatus === "revoked" ||
    data.blockedReason === "revoked" ||
    !isPublicDealCard(data)
  ) {
    const viewer = await getServerViewer();
    if (!isOwnerOrAdmin(viewer, data.ownerId)) notFound();
  }

  const card = projectPublic(id, data);
  const { hero, broker, cta, og, pointProvenance } = card;
  const useDisplay = card.postureWidget.assetType || "상업용 매물";
  const rawBandedArea = (hero.bandedArea || "").trim();
  const hasPublicArea =
    Boolean(rawBandedArea) &&
    rawBandedArea !== "—" &&
    rawBandedArea !== "면적 미정" &&
    rawBandedArea !== "면적 상세확인" &&
    !/^(?:연면적|토지면적|대지면적|토지|대지)?\s*0\s*평$/.test(rawBandedArea);
  const isHiddenInquiryArea = rawBandedArea === "별도 문의";
  const isLandArea =
    /^(?:토지면적|토지|대지면적|대지)(?=\s|$|[0-9약])/.test(rawBandedArea) ||
    (!/^연면적(?=\s|$|[0-9약])/.test(rawBandedArea) &&
      !isHiddenInquiryArea &&
      (hero.posture === "development" || hero.posture === "value_add"));
  const areaFieldLabel = isHiddenInquiryArea
    ? "면적"
    : isLandArea
    ? /^대지/.test(rawBandedArea)
      ? "대지"
      : "토지"
    : "연면적";
  const areaDisplayRaw = hasPublicArea
    ? rawBandedArea.replace(/^(?:연면적|토지면적|대지면적|토지|대지)\s*/, "").trim()
    : "";
  const areaRangeMatch = areaDisplayRaw.match(/^(\d[\d,]*)\s*평\s*이상\s*(\d[\d,]*)\s*평\s*미만$/);
  const areaDisplay = (
    areaRangeMatch
      ? `${areaRangeMatch[1]}~${areaRangeMatch[2]}평`
      : areaDisplayRaw
  ).replace(/^약\s+(\d[\d,]*평대)$/, "$1");
  const areaDisplayParts = splitSemanticAreaRangeLabel(areaDisplay);
  const rawBandedLandArea = (hero.bandedLandArea || "").trim();
  const secondaryLandBandDisplay = (() => {
    if (!rawBandedLandArea || isLandArea || isHiddenInquiryArea) return "";
    const stripped = rawBandedLandArea.replace(/^(?:토지면적|토지|대지면적|대지)\s*/, "").trim();
    const m = stripped.match(/^(\d[\d,]*)\s*평\s*이상\s*(\d[\d,]*)\s*평\s*미만$/);
    return m ? `대지 ${m[1]}~${m[2]}평` : `대지 ${stripped}`;
  })();
  const resolvedHeroTitle =
    repairDealCardLine(og.title || hero.title, { max: DEAL_CARD_HEADLINE_MAX }) ||
    og.title ||
    hero.title;
  const isDuplicateRegionUseTitle =
    Boolean(resolvedHeroTitle) &&
    resolvedHeroTitle.replace(/\s+/g, "") ===
      `${hero.regionLabel || ""}${useDisplay}`.replace(/\s+/g, "");

  // 데이터 최소성 검사
  if (!card.hasMinimalData && !isPreviewMode) {
    return (
      <main className="min-h-screen bg-[#F3F2EE] text-slate-900 flex items-center justify-center p-4">
        <div className="max-w-[392px] w-full bg-white border border-slate-300 rounded-2xl p-6 text-center space-y-4 shadow-sm">
          <h1 className="text-lg font-bold text-slate-950">매물 안내 준비 중</h1>
          <p className="text-base text-slate-700 break-keep">
            담당 중개사가 매물 정보를 정리하고 있습니다. 잠시 후 다시 확인해 주세요.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#F3F2EE] text-slate-900 pb-2">
      <TeaserEventTracker teaserConfigId={card.teaserConfigId} />
      <PostureMeta input={card.postureWidget} />

      <div className="max-w-[420px] mx-auto px-3.5 pt-1.5 pb-1 space-y-1.5">
        {data.correctionNotice?.message ? (
          <section
            role="status"
            data-testid="public-dealcard-correction-notice"
            className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-3 shadow-sm space-y-1"
          >
            <p className="text-[max(15px,0.875rem)] font-extrabold text-amber-900">
              📢 담당 개업공인중개사 정정 안내
            </p>
            <p className="text-base font-medium text-slate-900 break-keep leading-relaxed">
              {data.correctionNotice.message}
            </p>
          </section>
        ) : null}

        {/* 상단 글자 크기 조절 바 (60~70대 매수인 배려) */}
        <div
          data-testid="public-dealcard-top-bar"
          className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1"
        >
          <span
            data-testid="public-dealcard-top-bar-label"
            className="text-[1rem] font-bold text-slate-800 tracking-tight whitespace-nowrap shrink-0"
          >
            매물 핵심 요약
          </span>
          <ReaderFontScaleToggle variant="light" />
        </div>

        {/* 상단 프레스티지 다크 히어로: 4항목 요약 (지역 · 용도 · 면적 · 가격) + 한 줄 제목 */}
        <section
          data-testid="public-dealcard-4fact-header"
          data-theme-lock="dark"
          className="overflow-hidden rounded-2xl bg-[#0F172A] border border-slate-700 shadow-sm text-white break-keep [overflow-wrap:anywhere] tabular-nums"
        >
          <div aria-hidden="true" className="h-1 w-full bg-[#FBBF24]" />
          <div className="px-3.5 py-1.5 space-y-1">
            <div className="flex items-center justify-between gap-2 pb-0.5 border-b border-slate-700/80">
              <span className="text-[0.9375rem] font-extrabold text-[#FDE68A] leading-tight">
                {hero.postureLabel || "블라인드 매물"}
              </span>
            </div>
            <div className="grid grid-cols-2 border-b border-slate-700/80 text-left tabular-nums">
              <div className="min-w-0 py-1 pr-2.5 border-b border-r border-slate-700/80 break-keep">
                <span className="block text-[0.9375rem] font-semibold text-slate-300 leading-tight">지역</span>
                <span className="block text-[1.0625rem] font-extrabold text-[#F8FAFC] mt-0.5 leading-tight">
                  {hero.regionLabel || "—"}
                </span>
              </div>
              <div className="min-w-0 py-1 pl-2.5 border-b border-slate-700/80 break-keep">
                <span className="block text-[0.9375rem] font-semibold text-slate-300 leading-tight">용도</span>
                <span className="block text-[1.0625rem] font-extrabold text-[#F8FAFC] mt-0.5 leading-tight">
                  {useDisplay}
                </span>
              </div>
              {hasPublicArea ? (
                <div
                  data-testid="public-dealcard-area-cell"
                  className="min-w-0 py-1.5 pr-2.5 border-r border-slate-700/80 break-keep tabular-nums"
                >
                  <span className="block text-[0.9375rem] font-semibold text-slate-300 leading-tight">
                    {areaFieldLabel}
                  </span>
                  <span
                    data-testid="public-dealcard-area-value"
                    className="block text-[1.0625rem] font-extrabold text-[#E2E8F0] mt-0.5 leading-tight break-keep [overflow-wrap:normal] tabular-nums"
                  >
                    {areaDisplayParts.secondaryLine ? (
                      <>
                        <span className="block">{areaDisplayParts.primaryLine}</span>{" "}
                        <span className="block">{areaDisplayParts.secondaryLine}</span>
                      </>
                    ) : (
                      areaDisplay
                    )}
                  </span>
                  {secondaryLandBandDisplay ? (
                    <span
                      data-testid="public-dealcard-land-area-value"
                      className="block text-[0.875rem] font-bold text-slate-300 mt-0.5 leading-tight tabular-nums"
                    >
                      {secondaryLandBandDisplay}
                    </span>
                  ) : null}
                </div>
              ) : null}
              <div
                data-testid="public-dealcard-price-cell"
                className={
                  hasPublicArea
                    ? "min-w-0 py-1.5 pl-2.5 break-keep tabular-nums"
                    : "col-span-2 min-w-0 py-1.5 break-keep tabular-nums"
                }
              >
                <span className="block text-[0.9375rem] font-semibold text-amber-200/90 leading-tight">매매 희망가</span>
                <span
                  data-testid="public-dealcard-price-value"
                  className="block text-[1.375rem] sm:text-[1.5rem] font-black text-[#FBBF24] mt-0.5 leading-tight break-keep [overflow-wrap:normal] whitespace-nowrap tabular-nums tracking-tight"
                >
                  {hero.bandedPrice || "—"}
                </span>
              </div>
            </div>
            {/* 한 줄 제목: 지역+용도와 완전히 동일할 때는 화면 중복을 숨기고(sr-only) 고유 카피일 때만 노출 */}
            <DealCardLineText
              as="h1"
              testId="public-dealcard-title"
              text={resolvedHeroTitle}
              preRepaired
              className={
                isDuplicateRegionUseTitle
                  ? "sr-only"
                  : "pt-0.5 text-base font-extrabold text-white text-center leading-tight tabular-nums"
              }
            />
          </div>
        </section>

        {/* ① 장점 3줄 (중첩 박스 제거 · 단일 카드 내 헤어라인 리스트) */}
        {(() => {
          const dp = card.dealPoints.slice(0, 3);
          const indexLabels = ["01", "02", "03"] as const;
          return dp.length > 0 ? (
            <div
              data-testid="public-dealcard-points"
              className="rounded-2xl bg-white border border-slate-300 px-3.5 py-1.5 shadow-xs tabular-nums"
            >
              <div className="flex items-center justify-between border-b border-slate-200 pb-0.5">
                <p className="text-[15px] font-extrabold text-[#0F172A] tracking-tight leading-tight">
                  핵심 투자 포인트
                </p>
              </div>
              <ul className="divide-y divide-slate-200/80">
                {dp.map((pt: string, i: number) => {
                  const indexLabel = indexLabels[i % indexLabels.length];
                  const provKey = pointProvenance[i] ?? "broker";
                  // 하드 절단(slice) 금지: 어절 경계 교정 (copy-limits SSOT)
                  const cleanTitle = repairDealCardLine(pt) || "—";
                  const isPendingVerification = /예정|미확인|확인\s*필요/.test(cleanTitle);
                  const isSubjectivePoint = /항아리|상권|유망|호재|만실\s*시|가능|추천|예상|가시성/.test(cleanTitle);
                  const isEstimatedYield = /(?:만실\s*시|예상|가능)/.test(cleanTitle) && /%|수익률/.test(cleanTitle);
                  const isLedgerFact = /(?:연면적|대지|토지|층|준공|용도지역|건폐율|용적률|주차|승강기|평|㎡|근린생활|업무시설|상가|제\d종)/.test(cleanTitle);
                  const rowStatusNote = isPendingVerification
                    ? null
                    : isEstimatedYield
                      ? "추정 · 중개사 계산"
                      : provKey === "public" && isLedgerFact && !isSubjectivePoint
                        ? "공적장부 확인"
                        : null;
                  return (
                    <li
                      key={i}
                      data-testid={`public-dealcard-postit-${i}`}
                      className="py-1 first:pt-1 last:pb-0.5 text-slate-900 flex items-baseline justify-between gap-2"
                    >
                      <div className="flex items-baseline gap-2.5 min-w-0 flex-1">
                        <span className="text-[0.875rem] font-extrabold text-[#64748B] tracking-tight shrink-0 tabular-nums leading-snug">
                          {indexLabel}
                        </span>
                        <DealCardLineText
                          testId={`public-dealcard-postit-text-${i}`}
                          text={cleanTitle}
                          preRepaired
                          highlightFinancialTokens
                          className="text-base font-bold text-[#0F172A] leading-snug tabular-nums"
                        />
                      </div>
                      {rowStatusNote && (
                        <span className="text-[14px] font-semibold text-slate-600 shrink-0 leading-snug">
                          {rowStatusNote}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div
                data-testid="public-dealcard-blind-spec-notice"
                className="mt-1 pt-1 border-t border-slate-200/80 text-[#0F172A] break-keep"
              >
                <p className="flex items-center gap-1.5 text-[14px] font-semibold text-slate-600 leading-snug">
                  <svg aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-slate-500" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z" clipRule="evenodd" />
                  </svg>
                  <span>
                    상세 면적·임대 현황은 <strong className="font-extrabold text-[#0F172A]">제안서 요청 시</strong> 안내해 드립니다.
                  </span>
                </p>
              </div>
            </div>
          ) : (
            <section
              data-testid="public-dealcard-blind-spec-notice"
              className="rounded-xl bg-white border border-slate-300 px-3 py-1 shadow-xs text-[#0F172A] break-keep"
            >
              <p className="flex items-center gap-1.5 text-[14px] font-semibold text-slate-700 leading-snug">
                <span>
                  상세 면적·임대 현황은 <strong className="font-extrabold text-[#0F172A]">제안서 요청 시</strong> 안내해 드립니다.
                </span>
              </p>
            </section>
          );
        })()}

        {/* ② 담당 중개사 프로필 & 전화하기 단추 (TrustLine) */}
        <TrustLine
          compact
          brokerName={broker.displayName}
          brokerPhone={broker.phone ?? undefined}
          brokerSlug={broker.slug ?? undefined}
          brokerAvatarUrl={broker.avatarUrl ?? undefined}
          specialty={broker.specialty ?? undefined}
          officeName={broker.officeName ?? undefined}
          officeAddress={broker.officeAddress ?? undefined}
          officeRegNumber={broker.officeRegNumber ?? undefined}
          representativeName={broker.representativeName ?? undefined}
          responseGuaranteeHours={broker.responseGuaranteeHours ?? undefined}
          closedDeals={broker.closedDeals ?? undefined}
          isLicensed={broker.isLicensed}
        />

        <InAppBrowserBanner compactCollapsible />

        {/* ③ 전화하기 & IM 요청하기 단추 (CTALadder) */}
        <CTALadder
          buildingId={id}
          teaserConfigId={card.teaserConfigId}
          brokerPhone={broker.phone ?? undefined}
          requireNda={cta.requireNda}
          hasImDoc={cta.hasImDoc}
          isPptxApproved={cta.isPptxApproved}
          pptxDownloadUrl={cta.pptxDownloadUrl}
        />
      </div>
      {sParams.qa === "1" && !isPreviewMode && (
        <Suspense fallback={null}>
          <LazyQaFeedbackPinWidget workspace="public-dealcard" requireExplicitQueryParam />
        </Suspense>
      )}
    </main>
  );
}


