/**
 * Server-side data fetcher for /im-lite/[buildingId] page.
 *
 * Directly queries Supabase instead of calling the API route,
 * avoiding self-fetch deadlocks in Vercel serverless.
 */
import { createServiceClient } from "@/lib/supabase/service";
import { readBuilding } from "@/domain/building/im-core/read-building";
import { getDemoMobileIM } from "@/lib/demo/mobile-im-demo-data";
import { computeDataQualityBadge } from "@/domain/building/mobile-im/data-quality-badge";
import { resolveEnrichment } from "@/domain/building/im-core/resolve-enrichment";
import { buildBasicLocationRightData } from "@/domain/building/mobile-im/pptx/location-facts-builder";
import { stripLegacyNameMask } from "@/domain/building/mobile-im/guardrails";
import { getTierAllowedSections, TIER_CONFIG, type ReleaseTier } from "@/domain/building/im-core/release-tier";
import type { MobileIMDocument } from "@/lib/demo/mobile-im-demo-data";
import { buildKakaoStaticMapUrl } from "@/lib/external/kakao-static-map";
import { normalizeSectionMarkdown } from "@/lib/utils/markdown-normalizer";
import { isOwnerOrAdmin, type Viewer } from "@/domain/public-projection/access";
import { isBuildingStatusPublic, isImDocStatusPublic } from "@/domain/public-projection/visibility";
import {
  getInboxState,
  getQuickImRecord,
  isDraftImUpsertEvent,
  isUuid,
  resolveOrSynthesizeQuickImRecord,
  synthesizeQuickRecordFromImItem,
  type StoredQuickImRecord,
} from "@/lib/im-lite/quick-generate-store";
import { verifyShareLinkToken, isBuildingShareLinkRevoked } from "@/lib/security/share-link-tokens";
import {
  allowDealPublicMemoryFallback,
  filterHiddenImSections,
  isAllowedPublicDemoIm,
  isDemoSeedDisabledForProd,
  normalizeHiddenSectionSet,
  resolveWorkspaceImGuard,
  type PublicImDenyReason,
  type WorkspaceImGuardResult,
} from "@/lib/im-lite/im-public-guard";
import { isMissingRelationOrColumnError } from "@/lib/workspace/workspace-repository";
import { formatManwonKoConstitution } from "@/domain/editorial/cre-editorial-lexicon-ssot";
import { sanitizePhotoCaption } from "@/lib/im-lite/photo-caption-sanitize";
import {
  DEFAULT_IM_DISCLOSURE_POLICY,
  extractExplicitImDisclosurePolicyFromBody,
  extractImDisclosurePolicyFromBody,
} from "@/domain/building/mobile-im/disclosure-policy";
import { deepScrubBlindImPayloadForPublic } from "@/lib/im-lite/deep-blind-ssr-scrubber";

function isValidPhotoUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const t = url.trim();
  if (!t || t.startsWith("blob:") || t.includes("/test-images/dangsan")) return false;
  return (
    t.startsWith("http://") ||
    t.startsWith("https://") ||
    t.startsWith("/") ||
    t.startsWith("data:")
  );
}

function formatAxiosHighlights(rawHighlights: unknown): string[] {
  if (!Array.isArray(rawHighlights)) return [];
  return rawHighlights
    .map((h: any) =>
      typeof h === "string"
        ? h.trim()
        : [h?.headline, h?.brief].filter(Boolean).join(" — ").trim()
    )
    .filter((s) => s.length > 0);
}

function isValidKoreanCoord(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 33.0 && lat <= 43.0 && lng >= 124.0 && lng <= 132.0;
}

// ─── Geocode: 주소 → 좌표 변환 (SSR ≤ 1.5s 데드라인 + 1시간 메모리 캐시) ────────
const MAX_GEOCODE_CACHE_ENTRIES = 200;
const GEOCODE_CACHE_TTL_MS = 60 * 60 * 1000; // 1시간
const SSR_GEOCODE_DEADLINE_MS = 1400; // 전체 지오코딩 최대 1.4초 (≤ 1.5s 보장)

const geocodeMemoryCache = new Map<
  string,
  { coords: { lat: number; lng: number }; expiresAt: number }
>();

export function clearGeocodeCacheForTests(): void {
  geocodeMemoryCache.clear();
}

function getCachedGeocode(normalizedAddress: string): { lat: number; lng: number } | null {
  const entry = geocodeMemoryCache.get(normalizedAddress);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    geocodeMemoryCache.delete(normalizedAddress);
    return null;
  }
  // Refresh LRU order
  geocodeMemoryCache.delete(normalizedAddress);
  geocodeMemoryCache.set(normalizedAddress, entry);
  return { ...entry.coords };
}

function setCachedGeocode(normalizedAddress: string, coords: { lat: number; lng: number }): void {
  if (geocodeMemoryCache.has(normalizedAddress)) {
    geocodeMemoryCache.delete(normalizedAddress);
  } else if (geocodeMemoryCache.size >= MAX_GEOCODE_CACHE_ENTRIES) {
    const oldestKey = geocodeMemoryCache.keys().next().value;
    if (oldestKey !== undefined) {
      geocodeMemoryCache.delete(oldestKey);
    }
  }
  geocodeMemoryCache.set(normalizedAddress, {
    coords: { lat: coords.lat, lng: coords.lng },
    expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS,
  });
}

async function fetchJsonWithinBudget(
  url: string,
  headers: Record<string, string>,
  maxStepMs: number,
  deadlineAt: number
): Promise<any | null> {
  const remainingMs = deadlineAt - Date.now();
  if (remainingMs < 120) return null;
  const timeoutMs = Math.max(100, Math.min(maxStepMs, remainingMs));

  let timer: ReturnType<typeof setTimeout> | undefined;
  const hardTimeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs + 25);
    if (typeof (timer as any)?.unref === "function") {
      (timer as any).unref();
    }
  });

  try {
    return await Promise.race([
      (async () => {
        const res = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res || !res.ok) return null;
        return await res.json();
      })(),
      hardTimeoutPromise,
    ]);
  } catch (err) {
    console.warn("[fetch-im-data]", err);
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function geocodeAddress(address: string): Promise<{ lat: number; lng: number } | null> {
  const normalizedAddress = typeof address === "string" ? address.trim().replace(/\s+/g, " ") : "";
  if (!normalizedAddress) return null;

  const cached = getCachedGeocode(normalizedAddress);
  if (cached) return cached;

  const deadlineAt = Date.now() + SSR_GEOCODE_DEADLINE_MS;
  const KAKAO_KEY = process.env.KAKAO_REST_API_KEY;

  if (KAKAO_KEY) {
    const kakaoHeaders = { Authorization: `KakaoAK ${KAKAO_KEY}` };
    const data = await fetchJsonWithinBudget(
      `https://dapi.kakao.com/v2/local/search/address.json?query=${encodeURIComponent(normalizedAddress)}`,
      kakaoHeaders,
      1000,
      deadlineAt
    );
    if (data?.documents?.[0]) {
      const lat = parseFloat(data.documents[0].y);
      const lng = parseFloat(data.documents[0].x);
      if (isValidKoreanCoord(lat, lng)) {
        const coords = { lat, lng };
        setCachedGeocode(normalizedAddress, coords);
        return coords;
      }
    }

    // 주소 검색 실패 시 잔여 예산 내에서만 키워드 검색 fallback (최대 800ms)
    if (deadlineAt - Date.now() >= 150) {
      const data2 = await fetchJsonWithinBudget(
        `https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(normalizedAddress)}`,
        kakaoHeaders,
        800,
        deadlineAt
      );
      if (data2?.documents?.[0]) {
        const lat = parseFloat(data2.documents[0].y);
        const lng = parseFloat(data2.documents[0].x);
        if (isValidKoreanCoord(lat, lng)) {
          const coords = { lat, lng };
          setCachedGeocode(normalizedAddress, coords);
          return coords;
        }
      }
    }
  } else if (deadlineAt - Date.now() >= 400) {
    // KAKAO_REST_API_KEY 미설정 환경에 한해 500ms 상한으로만 경량 폴백 (8초 블로킹 제거)
    const data = await fetchJsonWithinBudget(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(normalizedAddress)}&format=json&limit=1&countrycodes=kr`,
      { "User-Agent": "credeal.net/1.0" },
      500,
      deadlineAt
    );
    if (data?.[0]?.lat && data?.[0]?.lon) {
      const lat = parseFloat(data[0].lat);
      const lng = parseFloat(data[0].lon);
      if (isValidKoreanCoord(lat, lng)) {
        const coords = { lat, lng };
        setCachedGeocode(normalizedAddress, coords);
        return coords;
      }
    }
  }

  return null;
}

const BROKER_PLACEHOLDER_SET = new Set([
  "",
  "-",
  "—",
  "담당 공인중개사",
  "담당 중개인",
  "담당 중개법인 (확인 중)",
  "담당 중개법인",
  "전담 중개법인",
  "전담 중개사무소",
  "김대표",
  "미등록",
  "11680-2024-00123",
  "11680-2024-00001",
  "02-555-1234",
  "02-1234-5678",
]);

function cleanImBrokerPlaceholder(val?: string | null): string {
  if (!val || typeof val !== "string") return "";
  const cleaned = val.replace(/\s*\(확인\s*중\)/g, "").trim();
  return BROKER_PLACEHOLDER_SET.has(cleaned) ? "" : cleaned;
}

function buildBrokerObject(profile: any) {
  if (!profile) {
    return {
      userId: "system",
      displayName: "담당 중개인",
      representativeName: "",
      representative_name: null as string | null,
      company: "",
      phone: "",
      registrationNo: "",
      officeAddress: "",
      tagline: "",
      photoUrl: "/default-avatar.png",
      slug: "cre-dealcard-default",
      vibeTemplateId: "default",
      specialtyRegions: [] as string[],
      specialtyAssets: [] as string[],
      bio: null as string | null,
      vibeVector: null as Record<string, number> | null,
      vibeVti: null as string | null,
      vibeComplement: null as Record<string, number> | null,
      vibeValence: null as number | null,
      vibeTrust: null as number | null,
      vibeAnalyzedAt: null as string | null,
      logoCompanyUrl: null as string | null,
      logoPartnerUrl: null as string | null,
      latestMagazine: null as { date: string; headline: string; url: string; marketTemp?: string } | null,
    };
  }
  const representativeName = cleanImBrokerPlaceholder(
    profile.representative_name ?? profile.representativeName
  );
  return {
    userId: profile.id || profile.user_id || "system",
    displayName:
      cleanImBrokerPlaceholder(profile.display_name) ||
      cleanImBrokerPlaceholder(profile.name) ||
      "담당 중개인",
    representativeName,
    representative_name: representativeName || null,
    company: cleanImBrokerPlaceholder(profile.company), // 실제 DB 값만 (가공 상호 폴백 금지 — Rule 34)
    phone: cleanImBrokerPlaceholder(profile.phone),
    registrationNo:
      cleanImBrokerPlaceholder(profile.office_reg_number) ||
      cleanImBrokerPlaceholder(profile.license_number) ||
      cleanImBrokerPlaceholder(profile.registrationNo),
    officeAddress: cleanImBrokerPlaceholder(profile.office_address),
    tagline: profile.tagline || "",
    photoUrl: profile.photo_url || "/default-avatar.png",
    slug: profile.slug || "cre-dealcard-default",
    vibeTemplateId: profile.vibe_template_id || "default",
    specialtyRegions: (profile.specialty_regions as string[]) ?? [],
    specialtyAssets: (profile.specialty_assets as string[]) ?? [],
    bio: (profile.bio as string) ?? null,
    vibeVector: (profile.vibe_vector as Record<string, number>) ?? null,
    vibeVti: (profile.vibe_vti as string) ?? null,
    vibeComplement: (profile.vibe_complement as Record<string, number>) ?? null,
    vibeValence: (profile.vibe_valence as number) ?? null,
    vibeTrust: (profile.vibe_trust as number) ?? null,
    vibeAnalyzedAt: (profile.vibe_analyzed_at as string) ?? null,
    logoCompanyUrl: (profile.logo_company_url as string) ?? null,
    logoPartnerUrl: (profile.logo_partner_url as string) ?? null,
    contactEmail: (profile.contact_email as string) ?? null,
    latestMagazine: null as { date: string; headline: string; url: string; marketTemp?: string } | null,
  };
}

/**
 * owner_id로 프로필을 조회. profiles + broker_profiles를 병합하여 slug/vibe를 확보.
 */
async function fetchBrokerProfile(supabase: any, ownerId: string) {
  // 두 테이블을 동시에 조회 (office_reg_number 미마이그레이션 환경도 안전 폴백)
  const [{ data: profile }, brokerProfileRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, display_name, company, phone, tagline, photo_url")
      .eq("id", ownerId)
      .single(),
    supabase
      .from("broker_profiles")
      .select("user_id, name, slug, representative_name, office_reg_number, license_number, office_address, vibe_template_id, avatar_url, photo_url, specialty_regions, specialty_assets, bio, vibe_vector, vibe_vti, vibe_complement, vibe_valence, vibe_trust, vibe_analyzed_at, logo_company_url, logo_partner_url, contact_email")
      .eq("user_id", ownerId)
      .single(),
  ]);
  let brokerProfile = brokerProfileRes?.data;
  if (!brokerProfile && brokerProfileRes?.error) {
    const fallbackRes = await supabase
      .from("broker_profiles")
      .select("user_id, name, slug, vibe_template_id, avatar_url, photo_url, specialty_regions, specialty_assets, bio, vibe_vector, vibe_vti, vibe_complement, vibe_valence, vibe_trust, vibe_analyzed_at, logo_company_url, logo_partner_url, contact_email")
      .eq("user_id", ownerId)
      .single();
    brokerProfile = fallbackRes?.data;
  }

  if (!profile && !brokerProfile) return null;

  // broker_profiles가 없으면 profiles 정보로 자동 생성 (비블로킹)
  let slug = brokerProfile?.slug || null;
  if (!brokerProfile && profile) {
    const baseName = (profile.display_name || ownerId.substring(0, 8)) as string;
    const slugBase = baseName.toLowerCase().replace(/[^a-z0-9\uAC00-\uD7A3]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    slug = `${slugBase}-${ownerId.substring(0, 6)}`;
    
    // broker_profiles 자동 생성 (비블로킹, read-only mock 방어)
    const bpTable = supabase.from("broker_profiles") as any;
    if (typeof bpTable?.upsert === "function") {
      void Promise.resolve(
        bpTable.upsert(
          {
            user_id: ownerId,
            name: profile.display_name || "중개인",
            slug,
            photo_url: profile.photo_url || null,
          },
          { onConflict: "user_id" },
        ),
      ).catch((e: any) => console.error("[fetch-im-data] broker_profiles upsert failed:", e));
    }
  } else if (brokerProfile && !slug) {
    // broker_profiles는 있지만 slug가 없는 경우
    const baseName = (profile?.display_name || brokerProfile?.name || ownerId.substring(0, 8)) as string;
    const slugBase = baseName.toLowerCase().replace(/[^a-z0-9\uAC00-\uD7A3]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    slug = `${slugBase}-${ownerId.substring(0, 6)}`;

    const bpTable = supabase.from("broker_profiles") as any;
    if (typeof bpTable?.update === "function") {
      void Promise.resolve(
        bpTable.update({ slug }).eq("user_id", ownerId),
      ).catch((e: any) => console.error("[fetch-im-data] broker_profiles slug update failed:", e));
    }
  }

  // profiles + broker_profiles 병합 (phone, company, tagline은 profiles에서)
  return {
    id: ownerId,
    display_name: profile?.display_name || brokerProfile?.name || "담당 중개인",
    representative_name: brokerProfile?.representative_name ?? null,
    company: profile?.company || "",
    phone: profile?.phone || "",
    office_reg_number: brokerProfile?.office_reg_number ?? null,
    license_number: brokerProfile?.license_number ?? null,
    office_address: brokerProfile?.office_address ?? null,
    tagline: profile?.tagline || "",
    photo_url: profile?.photo_url || brokerProfile?.avatar_url || brokerProfile?.photo_url || "/default-avatar.png",
    slug: slug || "cre-dealcard-default",
    vibe_template_id: brokerProfile?.vibe_template_id || "default",
    // Vibe & professional data
    specialty_regions: brokerProfile?.specialty_regions ?? null,
    specialty_assets: brokerProfile?.specialty_assets ?? null,
    bio: brokerProfile?.bio ?? null,
    vibe_vector: brokerProfile?.vibe_vector ?? null,
    vibe_vti: brokerProfile?.vibe_vti ?? null,
    vibe_complement: brokerProfile?.vibe_complement ?? null,
    vibe_valence: brokerProfile?.vibe_valence ?? null,
    vibe_trust: brokerProfile?.vibe_trust ?? null,
    vibe_analyzed_at: brokerProfile?.vibe_analyzed_at ?? null,
    // Logo URLs
    logo_company_url: brokerProfile?.logo_company_url ?? null,
    logo_partner_url: brokerProfile?.logo_partner_url ?? null,
    // Contact email
    contact_email: await (async () => {
      const emailVal = (brokerProfile as any)?.contact_email;
      if (emailVal) return emailVal;
      if (!ownerId) return null;
      try {
        const { data: { user } } = await supabase.auth.admin.getUserById(ownerId);
        return user?.email ?? null;
      } catch (err) {
        console.error("[fetch-im-data] Failed to fetch auth email fallback:", err);
        return null;
      }
    })(),
  };
}

/**
 * 브로커의 최신 매거진을 조회하여 broker 객체에 주입합니다.
 */
async function injectLatestMagazine(supabase: any, brokerObj: ReturnType<typeof buildBrokerObject>) {
  if (brokerObj.slug === "cre-dealcard-default") return;
  try {
    const { data: latestMag } = await supabase
      .from("magazine_issues")
      .select("issue_date, content")
      .eq("broker_id", brokerObj.slug)
      .order("issue_date", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestMag) {
      brokerObj.latestMagazine = {
        date: latestMag.issue_date,
        headline: (latestMag.content as any)?.headline || '주간 시장 리포트',
        url: `/magazine/${brokerObj.slug}/${latestMag.issue_date}`,
        marketTemp: (latestMag.content as any)?.market_temp ?? undefined,
      };
    }
  } catch {
    // non-blocking
  }
}

/**
 * 브로커의 딜카드 통계를 조회하여 broker 객체에 주입합니다.
 */
async function injectBrokerStats(supabase: any, brokerObj: ReturnType<typeof buildBrokerObject>) {
  if (brokerObj.slug === "cre-dealcard-default") return;
  try {
    const [{ count: totalCount }, { count: activeCount }] = await Promise.all([
      supabase
        .from("workspace_items")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", brokerObj.userId)
        .eq("kind", "dealcard")
        .is("deleted_at", null),
      supabase
        .from("workspace_items")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", brokerObj.userId)
        .eq("kind", "dealcard")
        .is("deleted_at", null)
        .in("status", ["published", "sent"]),
    ]);
    (brokerObj as any).dealCount = totalCount ?? 0;
    (brokerObj as any).activeCount = activeCount ?? 0;
  } catch {
    // non-blocking — default to 0
  }
}

function buildCadastralMapApiUrl(opts: {
  pnu?: unknown;
  pnus?: unknown;
  parcels?: unknown;
  lat?: unknown;
  lng?: unknown;
}): string | undefined {
  const directPnu = typeof opts.pnu === "string" ? opts.pnu.replace(/\D/g, "") : "";
  const parcelFirstPnu =
    Array.isArray(opts.parcels) && typeof opts.parcels[0]?.pnu === "string"
      ? String(opts.parcels[0].pnu).replace(/\D/g, "")
      : "";
  const pnuList: string[] = [];
  if (Array.isArray(opts.pnus)) {
    for (const p of opts.pnus) {
      const d = typeof p === "string" ? p.replace(/\D/g, "") : "";
      if (/^\d{19}$/.test(d) && !pnuList.includes(d)) pnuList.push(d);
    }
  }
  if (Array.isArray(opts.parcels)) {
    for (const pc of opts.parcels) {
      const d = typeof pc?.pnu === "string" ? String(pc.pnu).replace(/\D/g, "") : "";
      if (/^\d{19}$/.test(d) && !pnuList.includes(d)) pnuList.push(d);
    }
  }
  const primaryPnu = /^\d{19}$/.test(directPnu)
    ? directPnu
    : /^\d{19}$/.test(parcelFirstPnu)
    ? parcelFirstPnu
    : pnuList[0] || "";
  if (!/^\d{19}$/.test(primaryPnu)) return undefined;

  const qs = new URLSearchParams({ pnu: primaryPnu });
  const extraPnus = pnuList.filter((d) => d !== primaryPnu).slice(0, 9);
  if (extraPnus.length > 0) {
    qs.set("pnus", [primaryPnu, ...extraPnus].join(","));
  }
  const latNum = Number(opts.lat);
  const lngNum = Number(opts.lng);
  if (isValidKoreanCoord(latNum, lngNum)) {
    qs.set("lat", String(latNum));
    qs.set("lng", String(lngNum));
  }
  return `/api/public/map/cadastral?${qs.toString()}`;
}

function hydrateQuickRecordToMobileIM(
  buildingIdOrRec: string | StoredQuickImRecord,
  recOrGovernance?: StoredQuickImRecord | DbGovernanceOverlay,
  maybeGovernance?: DbGovernanceOverlay,
  isOwner = false
): MobileIMDocument {
  const quickRec =
    typeof buildingIdOrRec === "string"
      ? (recOrGovernance as StoredQuickImRecord)
      : buildingIdOrRec;
  const targetBuildingId =
    typeof buildingIdOrRec === "string" ? buildingIdOrRec : quickRec.buildingId;
  const dbGovernance =
    typeof buildingIdOrRec === "string"
      ? maybeGovernance
      : (recOrGovernance as DbGovernanceOverlay | undefined);

  const bDoc = quickRec.basicImDoc;
  const facts = bDoc.facts;
  const brokerObj = buildBrokerObject(null);
  if (quickRec.ownerId) {
    brokerObj.userId = quickRec.ownerId;
  }
  if (facts.brokerOffice) {
    const cleanCo = cleanImBrokerPlaceholder(facts.brokerOffice.name);
    const cleanRep = cleanImBrokerPlaceholder(facts.brokerOffice.representative);
    const cleanExplicitRep = cleanImBrokerPlaceholder(
      (facts.brokerOffice as any).representativeName ??
        (facts.brokerOffice as any).representative_name
    );
    const cleanPh = cleanImBrokerPlaceholder(facts.brokerOffice.phone);
    const cleanReg = cleanImBrokerPlaceholder(facts.brokerOffice.registrationNo);
    const cleanAddr = cleanImBrokerPlaceholder((facts.brokerOffice as any).address);
    if (cleanCo) brokerObj.company = cleanCo;
    if (cleanRep) brokerObj.displayName = cleanRep;
    if (cleanExplicitRep || cleanRep) {
      const resolvedFactsRep = cleanExplicitRep || cleanRep;
      brokerObj.representativeName = resolvedFactsRep;
      brokerObj.representative_name = resolvedFactsRep;
    }
    if (cleanPh) brokerObj.phone = cleanPh;
    if (cleanReg) brokerObj.registrationNo = cleanReg;
    if (cleanAddr) brokerObj.officeAddress = cleanAddr;
  }
  if (quickRec.brokerProfile) {
    const qpName = cleanImBrokerPlaceholder(quickRec.brokerProfile.displayName);
    const qpRep = cleanImBrokerPlaceholder(
      (quickRec.brokerProfile as any).representativeName ??
        (quickRec.brokerProfile as any).representative_name
    );
    const qpCo = cleanImBrokerPlaceholder(quickRec.brokerProfile.company);
    const qpPh = cleanImBrokerPlaceholder(quickRec.brokerProfile.phone);
    const qpReg = cleanImBrokerPlaceholder(
      (quickRec.brokerProfile as any).registrationNo ||
        (quickRec.brokerProfile as any).office_reg_number ||
        (quickRec.brokerProfile as any).license_number
    );
    const qpAddr = cleanImBrokerPlaceholder(
      (quickRec.brokerProfile as any).officeAddress ??
        (quickRec.brokerProfile as any).office_address
    );
    if (qpName) brokerObj.displayName = qpName;
    if (qpRep) {
      brokerObj.representativeName = qpRep;
      brokerObj.representative_name = qpRep;
    }
    if (qpCo) brokerObj.company = qpCo;
    if (qpPh) brokerObj.phone = qpPh;
    if (qpReg) brokerObj.registrationNo = qpReg;
    if (qpAddr) brokerObj.officeAddress = qpAddr;
    if (quickRec.brokerProfile.tagline) brokerObj.tagline = quickRec.brokerProfile.tagline;
    if (quickRec.brokerProfile.photoUrl) brokerObj.photoUrl = quickRec.brokerProfile.photoUrl;
    if (quickRec.brokerProfile.slug) brokerObj.slug = quickRec.brokerProfile.slug;
    if (Array.isArray(quickRec.brokerProfile.specialtyRegions)) {
      brokerObj.specialtyRegions = quickRec.brokerProfile.specialtyRegions;
    }
    if (Array.isArray(quickRec.brokerProfile.specialtyAssets)) {
      brokerObj.specialtyAssets = quickRec.brokerProfile.specialtyAssets;
    }
    if (quickRec.brokerProfile.bio) brokerObj.bio = quickRec.brokerProfile.bio;
  }

  const rawPhotosList =
    Array.isArray(quickRec.fullDocBody?.photos_v2) && quickRec.fullDocBody.photos_v2.length > 0
      ? quickRec.fullDocBody.photos_v2
      : Array.isArray(quickRec.fullDocBody?.photos) && quickRec.fullDocBody.photos.length > 0
      ? quickRec.fullDocBody.photos
      : facts.photos || [];
  const filteredPhotos = rawPhotosList
    .filter((p: any) => p && isValidPhotoUrl(p.url))
    .map((p: any, i: number) => {
      const cleanLabel = sanitizePhotoCaption(p.caption) || sanitizePhotoCaption(p.label);
      return {
        url: p.url,
        type: i === 0 ? ("exterior" as const) : ("interior" as const),
        label: cleanLabel || (i === 0 ? "건물 외관" : `건물 사진 ${i + 1}`),
      };
    });

  const resolvedCoords =
    quickRec.coordinates ||
    quickRec.fullDocBody?.coordinates ||
    quickRec.fullDocBody?.ssot_summary?.coordinates ||
    undefined;

  const doc: MobileIMDocument = {
    buildingId: targetBuildingId,
    blindName: quickRec.buildingName || `${quickRec.card4.region} ${quickRec.card4.use}`,
    fullName: quickRec.buildingName || facts.title,
    areaSignal: quickRec.card4.region,
    assetType: quickRec.card4.use,
    priceBand: quickRec.card4.priceBand,
    sizeSignal: `연면적 ${facts.building.totalGrossAreaSqm.toLocaleString()}㎡ (${facts.building.totalGrossAreaPyeong}평)`,
    completenessScore: 85,
    broker: brokerObj,
    sellerContact: (() => {
      const pol = extractImDisclosurePolicyFromBody(quickRec.fullDocBody as Record<string, unknown> | null);
      if (pol.hideOwnerContact) return null;
      const sc = (quickRec.fullDocBody as Record<string, unknown> | null)?.sellerContact as
        | { label?: unknown; phone?: unknown }
        | undefined;
      if (sc && typeof sc.phone === "string" && sc.phone.trim()) {
        return {
          label: typeof sc.label === "string" && sc.label.trim() ? sc.label.trim() : "소유주",
          phone: sc.phone.trim(),
        };
      }
      return null;
    })(),
    sections: (bDoc.sections || []).map((s) => ({
      id: s.id,
      sectionId: s.id || s.sectionType,
      sectionType: s.sectionType,
      archetype: s.archetype,
      order: s.order,
      title: s.title,
      subtitle: s.subtitle,
      data: s.data,
      icon: "📄",
      content: s.narrative || "",
      dataSource: "SSoT 데이터",
      aiRole: "auto" as const,
      locked: false,
    })) as any,
    generatedAt: quickRec.updatedAt || quickRec.createdAt,
    status: "published",
    disclaimer:
      "본 자료는 매도인 및 제3자(AI 분석 포함)로부터 제공받은 정보에 기반하여 작성되었으며, 참고용으로만 제공됩니다. 크리딜 및 중개법인은 자료의 정확성, 완전성을 보장하지 않으며 법적 책임을 지지 않습니다. 거래 전 반드시 직접 검증하시기 바랍니다.",
    fullImUpgradeCta: {
      enabled: true,
      label: "상세 투자설명서(IM) 요청",
      description: "렌트롤, 캐시플로우, 도면 등이 포함된 30페이지 분량의 Full IM은 중개인 승인 후 열람 가능합니다.",
    },
    protectedFieldsRemoved: (() => {
      const pol = extractImDisclosurePolicyFromBody(quickRec.fullDocBody as Record<string, unknown> | null);
      return [
        ...(pol.hideAddressDetail ? ["상세 지번"] : []),
        ...(pol.hideOwnerContact ? ["소유주 연락처"] : []),
        "비공개 메모",
      ];
    })(),
    photos: filteredPhotos,
    coordinates: resolvedCoords,
    dataQualityBadge: computeDataQualityBadge({
      hasAddress: Boolean(quickRec.address),
      hasPublicData: true,
      hasMonthlyRent: facts.rent.monthlyRentTotalKrw > 0,
      hasVacancy: true,
      hasPhotos: filteredPhotos.length > 0,
      hasAskingPrice: facts.transaction.askingPriceKrw > 0,
      hasLandArea: facts.land.landAreaSqm > 0,
      hasTotalGrossArea: facts.building.totalGrossAreaSqm > 0,
    }),
    heroCard: {
      assetType: quickRec.card4.use,
      areaSignal: quickRec.card4.region,
      askingPriceDisplay: quickRec.card4.priceBand,
      capRateBase: facts.valuation.capRatePct,
      noiBaseBil: Number((facts.valuation.netAnnualOperatingIncomeKrw / 1_0000_0000).toFixed(2)),
      keyPoints: [...quickRec.card4.points],
      keyInvestmentPoint: quickRec.card4.points[0],
      keyRisk: "계약 전 법률·세무·물리적 실사를 통한 리스크 확인 권장",
      equityRequiredBil: facts.transaction.estimatedEquityKrw
        ? Number((facts.transaction.estimatedEquityKrw / 1_0000_0000).toFixed(2))
        : null,
      leveragedYieldPct: facts.valuation.cashOnCashPct ?? null,
      readinessScore: 85,
      dcf10YearNpvBil: null,
      posture: quickRec.posture as any,
      landAreaM2: facts.land.landAreaSqm,
      totalGrossAreaM2: facts.building.totalGrossAreaSqm,
      zoning: facts.land.zoning,
      landPricePerPyeong: facts.transaction.pricePerPyeongLandWon,
      farHeadroom: null,
      devProfitMarginPct: null,
      gopMarginPct: null,
      adr: null,
      occPct: facts.rent.occupancyRatePct,
      revpar: null,
      ownVsLeaseSavingsBil: null,
      breakevenYears: null,
      pricePerPyeong: facts.transaction.pricePerPyeongGfaWon,
      marketDiscountPct: null,
      targetHprPct: null,
    },
    tier: "basic",
    releaseTier: "fact_om",
  };

  (doc as any).basicImDocument = quickRec.basicImDoc;
  (doc as any).schemaVersion = "3.0";
  (doc as any).card4 = quickRec.card4;
  (doc as any).rentRoll = quickRec.rentRoll;
  (doc as any).floor_leases = quickRec.fullDocBody?.floor_leases || quickRec.rentRoll;
  (doc as any).ssotSummary = quickRec.fullDocBody?.ssot_summary;
  if (quickRec.fullDocBody?.broker_physical_inputs) {
    (doc as any).broker_physical_inputs = quickRec.fullDocBody.broker_physical_inputs;
  }
  if (typeof quickRec.fullDocBody?.ledgerApplied === "boolean") {
    (doc as any).ledgerApplied = quickRec.fullDocBody.ledgerApplied;
  }
  if (quickRec.fullDocBody?.ledgerConflictCandidate) {
    (doc as any).ledgerConflictCandidate = quickRec.fullDocBody.ledgerConflictCandidate;
  }
  (doc as any).disclosurePolicy = extractImDisclosurePolicyFromBody(
    (quickRec.fullDocBody as Record<string, unknown> | null) ?? (quickRec as unknown as Record<string, unknown>),
  );
  if (quickRec.address) (doc as any).rawAddress = quickRec.address;
  if (quickRec.buildingName) (doc as any).buildingName = quickRec.buildingName;
  const resolvedQuickParcels =
    quickRec.parcels ||
    quickRec.specs?.parcels ||
    quickRec.fullDocBody?.parcels ||
    quickRec.fullDocBody?.ssot_summary?.parcels;
  if (Array.isArray(resolvedQuickParcels) && resolvedQuickParcels.length > 0) {
    (doc as any).parcels = resolvedQuickParcels;
  }
  (doc as any).pnu =
    quickRec.pnu ||
    quickRec.fullDocBody?.pnu ||
    quickRec.fullDocBody?.ssot_summary?.pnu ||
    undefined;
  const resolvedQuickExpectedRentRoll =
    (quickRec as any).expected_rent_roll ??
    (quickRec as any).expectedRentRoll ??
    quickRec.fullDocBody?.expected_rent_roll ??
    quickRec.fullDocBody?.expectedRentRoll;
  if (Array.isArray(resolvedQuickExpectedRentRoll) && resolvedQuickExpectedRentRoll.length > 0) {
    (doc as any).expected_rent_roll = resolvedQuickExpectedRentRoll;
    (doc as any).expectedRentRoll = resolvedQuickExpectedRentRoll;
  }
  const resolvedQuickExpectedRentRollMeta =
    (quickRec as any).expectedRentRollMeta ??
    (quickRec as any).expected_rent_roll_meta ??
    quickRec.fullDocBody?.expected_rent_roll_meta ??
    quickRec.fullDocBody?.expectedRentRollMeta;
  if (resolvedQuickExpectedRentRollMeta) {
    (doc as any).expectedRentRollMeta = resolvedQuickExpectedRentRollMeta;
    (doc as any).expected_rent_roll_meta = resolvedQuickExpectedRentRollMeta;
  }
  const quickCadastralMapImage =
    quickRec.fullDocBody?.enrichment?.cadastralMapImage ||
    buildCadastralMapApiUrl({
      pnu: (doc as any).pnu,
      pnus: (quickRec as any).pnus ?? quickRec.fullDocBody?.pnus ?? quickRec.fullDocBody?.ssot_summary?.pnus,
      parcels: (doc as any).parcels,
      lat: resolvedCoords?.lat,
      lng: resolvedCoords?.lng,
    });
  if (quickCadastralMapImage) {
    (doc as any).enrichment = {
      ...((doc as any).enrichment || quickRec.fullDocBody?.enrichment || {}),
      cadastralMapImage: quickCadastralMapImage,
    };
    (doc as any).cadastralMapImage = quickCadastralMapImage;
  } else if (quickRec.fullDocBody?.enrichment && !(doc as any).enrichment) {
    (doc as any).enrichment = quickRec.fullDocBody.enrichment;
  }
  return attachInboxGovernanceOverlay(doc, targetBuildingId, quickRec, dbGovernance, isOwner);
}

interface DbGovernanceOverlay {
  revoked?: boolean;
  revokedAt?: string | null;
  revokeDecisionAt?: string | null;
  correctionNotice?: { message: string; updatedAt: string } | null;
  correctionDecisionAt?: string | null;
}

function attachInboxGovernanceOverlay(
  doc: MobileIMDocument,
  buildingId: string,
  sourceMeta?: Record<string, any>,
  dbGovernance?: DbGovernanceOverlay,
  isOwner = false
): MobileIMDocument {
  const memoryFallbackAllowed = allowDealPublicMemoryFallback();
  const inboxState = memoryFallbackAllowed ? getInboxState() : null;
  const revokedInfo = inboxState?.revokedBuildings[buildingId];
  const localRevoked = memoryFallbackAllowed
    ? Boolean(revokedInfo?.revoked) || isBuildingShareLinkRevoked(buildingId)
    : false;
  const localRevokeTime = revokedInfo?.revokedAt ? new Date(revokedInfo.revokedAt).getTime() : 0;
  const dbRevokeTime = dbGovernance?.revokeDecisionAt
    ? new Date(dbGovernance.revokeDecisionAt).getTime()
    : 0;

  let isRevoked: boolean;
  if (dbGovernance?.revoked !== undefined && dbRevokeTime >= localRevokeTime) {
    isRevoked = dbGovernance.revoked;
  } else {
    isRevoked =
      localRevoked ||
      Boolean(sourceMeta?.isRevoked) ||
      Boolean(sourceMeta?.is_revoked);
  }

  const localNotice = inboxState?.correctionNotices[buildingId] || null;
  const localNoticeTime = localNotice?.updatedAt ? new Date(localNotice.updatedAt).getTime() : 0;
  const dbNoticeTime = dbGovernance?.correctionDecisionAt
    ? new Date(dbGovernance.correctionDecisionAt).getTime()
    : 0;

  let correctionNotice: { message: string; updatedAt: string } | null;
  if (dbGovernance?.correctionNotice !== undefined && dbNoticeTime >= localNoticeTime) {
    correctionNotice = dbGovernance.correctionNotice;
  } else {
    correctionNotice =
      localNotice ||
      sourceMeta?.correctionNotice ||
      sourceMeta?.correction_notice ||
      null;
  }

  (doc as any).isRevoked = isRevoked;
  (doc as any).revokedAt = isRevoked
    ? dbGovernance?.revokedAt || revokedInfo?.revokedAt || sourceMeta?.revoked_at || null
    : null;
  (doc as any).correctionNotice = correctionNotice;
  (doc as any).isOwner = Boolean(isOwner);
  const resolvedDocPolicy =
    extractExplicitImDisclosurePolicyFromBody(doc as unknown as Record<string, unknown>) ??
    extractExplicitImDisclosurePolicyFromBody(sourceMeta as Record<string, unknown> | null) ??
    extractExplicitImDisclosurePolicyFromBody(
      (sourceMeta as { fullDocBody?: Record<string, unknown> } | undefined)?.fullDocBody ?? null,
    ) ??
    { ...DEFAULT_IM_DISCLOSURE_POLICY };
  (doc as any).disclosurePolicy = resolvedDocPolicy;
  if (resolvedDocPolicy.hideOwnerContact) {
    doc.sellerContact = null;
  }

  // Wave 1 (Slide 6 parity): Hydrate `pptx_sections.location.right.locationGrades` via the
  // exact same `buildBasicLocationRightData` builder + `locationPoi` key used by PPTX/PDF Slide 03
  // so Web IM and PPTX always display 100% identical 4-axis location grades.
  try {
    const enrichObj = (
      (doc as any).enrichment ||
      sourceMeta?.enrichment ||
      sourceMeta?.fullDocBody?.enrichment ||
      {}
    ) as Record<string, any>;
    const ssotObj = (
      (doc as any).ssotSummary ||
      sourceMeta?.ssot_summary ||
      sourceMeta?.fullDocBody?.ssot_summary ||
      {}
    ) as Record<string, any>;
    const basicFacts = (
      (doc as any).basicImDocument?.facts ||
      sourceMeta?.basicImDoc?.facts ||
      sourceMeta?.basicImDocument?.facts ||
      {}
    ) as Record<string, any>;
    const externalPoiObj =
      enrichObj.locationPoi ??
      enrichObj.externalPoi ??
      enrichObj.poi ??
      sourceMeta?.enrichment?.locationPoi ??
      sourceMeta?.fullDocBody?.enrichment?.locationPoi ??
      sourceMeta?.externalPoi ??
      (doc as any).external_data?.locationPoi ??
      {};
    const hasRichPoiData = Boolean(
      externalPoiObj?.nearestStation ||
        externalPoiObj?.poiCounts ||
        (Array.isArray(externalPoiObj?.keySpots) && externalPoiObj.keySpots.length > 0) ||
        (Array.isArray(externalPoiObj?.candidateSpots) && externalPoiObj.candidateSpots.length > 0),
    );
    const existingGrades = (doc as any).pptx_sections?.location?.right?.locationGrades;
    if (!Array.isArray(existingGrades) || existingGrades.length !== 4 || hasRichPoiData) {
      const hasPoiQueried = Boolean(
        hasRichPoiData ||
          (Array.isArray(enrichObj.landmarkPool?.candidates) && enrichObj.landmarkPool.candidates.length > 0)
      );
      const secTexts = Array.isArray((doc as any).sections)
        ? (doc as any).sections
            .filter((s: any) => s && (s.sectionId === "01_overview" || s.sectionId === "04_location"))
            .map((s: any) => `${s.content || ""} ${s.summary || ""}`)
            .join(" ")
        : "";
      const hlTexts = Array.isArray((doc as any).heroCard?.highlights)
        ? (doc as any).heroCard.highlights
            .map((h: any) => `${h?.headline || ""} ${h?.brief || ""} ${typeof h === "string" ? h : ""}`)
            .join(" ")
        : "";
      const fallbackTransportText = [
        (doc as any).transportNote,
        ssotObj.transport_note,
        ssotObj.transportNote,
        (doc as any).broker_extras?.location_note,
        sourceMeta?.broker_extras?.location_note,
        ssotObj.nearest_station,
        ssotObj.subway,
        ssotObj.transport,
        secTexts,
        hlTexts,
      ]
        .filter(Boolean)
        .join(" ");
      const baseAddr = String(
        ssotObj.address || ssotObj.raw_address || (doc as any).address || "",
      ).trim();
      const roadAddr = String(
        (doc as any).roadAddress ||
          (doc as any).road_address ||
          basicFacts.roadAddress ||
          ssotObj.road_address ||
          ssotObj.roadAddress ||
          enrichObj.roadAddress ||
          enrichObj.geocoding?.roadAddress ||
          enrichObj.geocoding?.road_address ||
          "",
      ).trim();
      const canonicalAddr =
        roadAddr && baseAddr && !baseAddr.includes(roadAddr)
          ? `${baseAddr} (${roadAddr})`
          : baseAddr || roadAddr;
      let resolvedRoadCondition =
        ssotObj.road_condition ||
        ssotObj.road_side ||
        basicFacts.land?.roadConditions ||
        enrichObj.landUsePlan?.roadAccess ||
        enrichObj.landUsePlan?.roadSide ||
        enrichObj.landCharacteristics?.roadSide ||
        enrichObj.landUse?.roadAccess ||
        enrichObj.landUse?.roadSide ||
        sourceMeta?.enrichment?.landUsePlan?.roadAccess ||
        sourceMeta?.enrichment?.landUsePlan?.roadSide ||
        sourceMeta?.enrichment?.landCharacteristics?.roadSide ||
        undefined;
      if (!(doc as any).landUseConfirm) {
        const inheritedConfirm =
          sourceMeta?.landUseConfirm || sourceMeta?.fullDocBody?.landUseConfirm;
        if (inheritedConfirm) {
          (doc as any).landUseConfirm = inheritedConfirm;
        }
      }
      const resolvedLandUsePlan =
        enrichObj.landUsePlan ??
        enrichObj.landUse ??
        sourceMeta?.enrichment?.landUsePlan ??
        sourceMeta?.fullDocBody?.enrichment?.landUsePlan ??
        sourceMeta?.enrichment?.landUse ??
        ((doc as any).zoning || ssotObj.zoning
          ? {
              zoningDistrict: String((doc as any).zoning || ssotObj.zoning),
              ...(resolvedRoadCondition ? { roadAccess: String(resolvedRoadCondition) } : {}),
            }
          : resolvedRoadCondition
            ? { roadAccess: String(resolvedRoadCondition) }
            : null);
      const builtLoc = buildBasicLocationRightData({
        twoLineAddress: canonicalAddr || undefined,
        ssot: {
          ...ssotObj,
          ...(canonicalAddr ? { address: canonicalAddr } : {}),
          ...(resolvedRoadCondition ? { road_condition: resolvedRoadCondition } : {}),
        },
        building: {
          address: canonicalAddr || baseAddr,
          road_address: roadAddr || undefined,
          ...(resolvedRoadCondition ? { road_condition: resolvedRoadCondition } : {}),
          pnu: (doc as any).pnu || ssotObj.pnu,
        },
        externalPoi: externalPoiObj,
        landmarkPool: enrichObj.landmarkPool ?? null,
        landUsePlan: resolvedLandUsePlan,
        buildingRegister: enrichObj.buildingRegister ?? null,
        locationFacts: enrichObj.locationFacts ?? null,
        landPriceHistory: enrichObj.landPriceHistory ?? ssotObj.landPriceHistory ?? null,
        apartmentHouseholds: enrichObj.apartmentHouseholds ?? null,
        brokerExtras: (doc as any).broker_extras ?? sourceMeta?.broker_extras ?? null,
        hasPoiQueried,
        fallbackTransportText,
      });
      if (Array.isArray(builtLoc.locationGrades) && builtLoc.locationGrades.length === 4) {
        const hasAnyResolved = builtLoc.locationGrades.some((g) => g.grade && g.grade !== "확인 필요");
        if (hasAnyResolved) {
          const prevPptx = ((doc as any).pptx_sections || {}) as Record<string, any>;
          const prevLoc = (prevPptx.location || {}) as Record<string, any>;
          const prevRight = (prevLoc.right || {}) as Record<string, any>;
          (doc as any).pptx_sections = {
            ...prevPptx,
            location: {
              ...prevLoc,
              right: {
                ...prevRight,
                locationGrades: builtLoc.locationGrades,
              },
            },
          };
        }
      }
    }
  } catch {
    // Non-blocking fallback to existing manual/default location signal resolution
  }

  return doc;
}


/**
 * Fetch IM Lite data for a building. Returns null if not found.
 *
 * P0-SEC: `viewer` identifies the requester. Non-owners (anonymous or other users):
 *  - get `null` for soft-deleted (archived) buildings;
 *  - may open `?doc=<docId>` only when that document's status is public
 *    (published | broker_reviewed | shared_external). Otherwise the docId is ignored and the
 *    regular public default (latest published/broker_reviewed IM, then SSoT fallback) is used,
 *    so previously shared links degrade gracefully instead of exposing drafts.
 * Owners (building_ssot_lite.owner_id or document.owner_id) and admins keep full preview.
 */
export async function fetchIMData(
  buildingId: string,
  docId?: string,
  viewer?: Viewer | null,
  tokenOrOptions?:
    | string
    | {
        token?: string | null;
        enforceShareToken?: boolean;
        onDeny?: (reason: PublicImDenyReason) => void;
      }
): Promise<MobileIMDocument | null> {
  return fetchIMDataImpl(buildingId, docId, viewer, tokenOrOptions);
}

async function fetchIMDataImpl(
  buildingId: string,
  docId?: string,
  viewer?: Viewer | null,
  tokenOrOptions?:
    | string
    | {
        token?: string | null;
        enforceShareToken?: boolean;
        onDeny?: (reason: PublicImDenyReason) => void;
      }
): Promise<MobileIMDocument | null> {
  const opts = typeof tokenOrOptions === "object" && tokenOrOptions !== null ? tokenOrOptions : undefined;
  // P0-SEC (IB-05): Verify share link token when ?token= is passed
  const explicitToken =
    typeof tokenOrOptions === "string"
      ? tokenOrOptions
      : opts?.token ||
        (viewer as any)?.token ||
        (viewer as any)?.shareToken ||
        (docId && (docId.startsWith("slk.") || docId.startsWith("tok-")) ? docId : undefined);
  const enforceShareToken = Boolean(opts?.enforceShareToken);
  const onDeny = opts?.onDeny;

  if (isDemoSeedDisabledForProd(buildingId)) {
    onDeny?.("not_found");
    return null;
  }

  if (explicitToken) {
    const tokenVerification = await verifyShareLinkToken({
      token: explicitToken,
      buildingId,
    });
    if (!tokenVerification.valid) {
      onDeny?.("revoked");
      return null;
    }
    if (docId === explicitToken) {
      docId = undefined;
    }
  }
  let supabase: any = null;
  try {
    supabase = createServiceClient();
  } catch {
    supabase = null;
  }

  const wsGuard: WorkspaceImGuardResult | null = supabase
    ? await resolveWorkspaceImGuard(supabase, buildingId)
    : null;
  let governanceUnavailable = Boolean(
    (wsGuard as { governanceUnavailable?: boolean } | null)?.governanceUnavailable
  );
  if (wsGuard?.isDeleted) {
    onDeny?.("not_found");
    return null;
  }
  if (wsGuard?.itemRevoked && !isOwnerOrAdmin(viewer, wsGuard.ownerId)) {
    onDeny?.("revoked");
    return null;
  }
  if (wsGuard?.isDraft && !wsGuard.snapshot && !isOwnerOrAdmin(viewer, wsGuard.ownerId)) {
    onDeny?.("not_found");
    return null;
  }

  const memoryFallbackAllowed = allowDealPublicMemoryFallback();

  // P0-META-IM-PERSIST-03 & Axis B-2: Check activity_events for latest IM upsert/delete AND serverless governance (link_revoked, correction_notice)
  let latestOwnerImUpsert: {
    imItem: Record<string, any>;
    brokerProfile?: Record<string, any>;
    actorId?: string | null;
  } | null = null;
  let latestPublishedImUpsert: {
    imItem: Record<string, any>;
    brokerProfile?: Record<string, any>;
    actorId?: string | null;
  } | null = null;
  const dbGovernance: DbGovernanceOverlay = {};
  if (supabase) {
    try {
      const safePostgrestToken = /^[A-Za-z0-9_.:-]+$/.test(buildingId);

      // 1) Low-frequency governance events + 2) IM lifecycle events queried concurrently
      //    with defensive PostgREST pushdown (Rule 26 & mock-chain safe).
      let govQuery: any = supabase
        .from("activity_events")
        .select("event_type, entity_id, metadata, created_at")
        .in("event_type", [
          "link_revoked",
          "link_restored",
          "correction_notice_published",
          "correction_notice_cleared",
        ]);
      let govFilteredSql = false;
      if (isUuid(buildingId) && typeof govQuery.or === "function") {
        govQuery = govQuery.or(`entity_id.eq.${buildingId},metadata->>building_id.eq.${buildingId}`);
        govFilteredSql = true;
      } else if (safePostgrestToken && typeof govQuery.or === "function") {
        govQuery = govQuery.or(`metadata->>building_id.eq.${buildingId}`);
        govFilteredSql = true;
      } else if (typeof govQuery.contains === "function") {
        govQuery = govQuery.contains("metadata", { building_id: buildingId });
        govFilteredSql = true;
      }

      let imQuery: any = supabase
        .from("activity_events")
        .select("actor_id, event_type, entity_id, metadata, created_at")
        .in("event_type", [
          "im_upserted",
          "im_deleted",
          "im_restored",
        ]);
      let imFilteredSql = false;
      if (isUuid(buildingId) && typeof imQuery.or === "function") {
        imQuery = imQuery.or(
          `entity_id.eq.${buildingId},metadata->>building_id.eq.${buildingId},metadata->>im_id.eq.${buildingId},metadata->im_item->>id.eq.${buildingId},metadata->im_item->>buildingId.eq.${buildingId}`
        );
        imFilteredSql = true;
      } else if (safePostgrestToken && typeof imQuery.or === "function") {
        imQuery = imQuery.or(
          `metadata->>building_id.eq.${buildingId},metadata->>im_id.eq.${buildingId},metadata->im_item->>id.eq.${buildingId},metadata->im_item->>buildingId.eq.${buildingId}`
        );
        imFilteredSql = true;
      } else if (typeof imQuery.contains === "function") {
        imQuery = imQuery.contains("metadata", { building_id: buildingId });
        imFilteredSql = true;
      }

      const [govRes, imRes] = await Promise.all([
        govQuery.order("created_at", { ascending: false }).limit(govFilteredSql ? 20 : 200),
        imQuery.order("created_at", { ascending: false }).limit(imFilteredSql ? 20 : 200),
      ]);
      const govEvents = govRes?.data ?? null;
      const govErr = govRes?.error ?? null;
      const imEvents = imRes?.data ?? null;

      if (govErr && !isMissingRelationOrColumnError(govErr)) {
        governanceUnavailable = true;
      }

      if (Array.isArray(govEvents)) {
        let decidedRevoke = false;
        let decidedCorrection = false;
        for (const ev of govEvents) {
          const meta = (ev.metadata && typeof ev.metadata === "object" ? ev.metadata : {}) as Record<string, any>;
          const evBId = String(meta.building_id || ev.entity_id || "");
          if (evBId !== buildingId) continue;

          if (!decidedRevoke && (ev.event_type === "link_revoked" || ev.event_type === "link_restored")) {
            decidedRevoke = true;
            dbGovernance.revoked = ev.event_type === "link_revoked";
            dbGovernance.revokedAt = ev.event_type === "link_revoked" ? ev.created_at || null : null;
            dbGovernance.revokeDecisionAt = ev.created_at || new Date().toISOString();
          }

          if (
            !decidedCorrection &&
            (ev.event_type === "correction_notice_published" || ev.event_type === "correction_notice_cleared")
          ) {
            decidedCorrection = true;
            dbGovernance.correctionDecisionAt = ev.created_at || new Date().toISOString();
            dbGovernance.correctionNotice =
              ev.event_type === "correction_notice_published" && meta.message
                ? {
                    message: String(meta.message),
                    updatedAt: String(ev.created_at || new Date().toISOString()),
                  }
                : null;
          }
          if (decidedRevoke && decidedCorrection) break;
        }
      }

      const hasActiveCanonicalWorkspaceItem = Boolean(
        wsGuard?.item &&
          !wsGuard.isDeleted &&
          !(wsGuard as { blocked?: boolean }).blocked &&
          !wsGuard.item.deletedAt &&
          wsGuard.item.status !== "archived"
      );

      if (Array.isArray(imEvents)) {
        let decidedDeleted = false;
        let decidedRestored = false;
        let decidedOwnerIm = false;
        let decidedPubIm = false;

        for (const ev of imEvents) {
          const meta = (ev.metadata && typeof ev.metadata === "object" ? ev.metadata : {}) as Record<string, any>;
          const evBId = String(meta.building_id || ev.entity_id || "");
          const evImId = String(meta.im_id || meta.im_item?.id || "");
          const evItemBid = String(meta.im_item?.buildingId || "");
          if (evBId !== buildingId && evImId !== buildingId && evItemBid !== buildingId) continue;

          if (ev.event_type === "im_deleted") {
            if (!hasActiveCanonicalWorkspaceItem && !decidedRestored && !latestOwnerImUpsert) {
              decidedDeleted = true;
            }
            decidedOwnerIm = true;
            decidedPubIm = true;
            break;
          } else if (ev.event_type === "im_restored") {
            decidedRestored = true;
          } else if (ev.event_type === "im_upserted" && meta.im_item) {
            if (!decidedOwnerIm) {
              latestOwnerImUpsert = {
                imItem: meta.im_item as Record<string, any>,
                brokerProfile: meta.broker_profile as Record<string, any> | undefined,
                actorId: ev.actor_id ? String(ev.actor_id) : null,
              };
              decidedOwnerIm = true;
            }
            if (!decidedPubIm && !isDraftImUpsertEvent(meta)) {
              latestPublishedImUpsert = {
                imItem: meta.im_item as Record<string, any>,
                brokerProfile: meta.broker_profile as Record<string, any> | undefined,
                actorId: ev.actor_id ? String(ev.actor_id) : null,
              };
              decidedPubIm = true;
            }
            if (decidedOwnerIm && decidedPubIm) break;
          }
        }
        if (decidedDeleted && !hasActiveCanonicalWorkspaceItem) {
          onDeny?.("not_found");
          return null;
        }
      }
    } catch (govThrown) {
      const isPartialMockTypeErr =
        govThrown instanceof TypeError &&
        /is not a function|Cannot read properties of undefined/i.test(govThrown.message);
      if (!isPartialMockTypeErr && !isMissingRelationOrColumnError(govThrown)) {
        governanceUnavailable = true;
      }
    }
  }

  // IM P1-1: Fail closed for non-owner anonymous SSR viewers when governance lookup fails
  if (governanceUnavailable && !viewer?.isAdmin && !viewer?.userId) {
    onDeny?.("not_found");
    return null;
  }

  const pickEffectiveImUpsert = (privileged: boolean) =>
    privileged ? latestOwnerImUpsert || latestPublishedImUpsert : latestPublishedImUpsert;

  const hydrateWorkspaceSnapshot = (
    wsSnapObj: Record<string, any>,
    wsPriv: boolean,
    ssotEnrich?: Record<string, any> | null
  ): MobileIMDocument | null => {
    const hasMobileDoc =
      Array.isArray(wsSnapObj.sections) &&
      wsSnapObj.sections.length > 0 &&
      Boolean(wsSnapObj.blindName);
    if (hasMobileDoc) {
      const mobileSnapDoc: Record<string, any> = {
        ...(wsSnapObj as MobileIMDocument),
        buildingId: wsSnapObj.buildingId || buildingId,
      };
      const snapExp = wsSnapObj.expected_rent_roll ?? wsSnapObj.expectedRentRoll;
      if (Array.isArray(snapExp) && snapExp.length > 0) {
        mobileSnapDoc.expected_rent_roll = snapExp;
        mobileSnapDoc.expectedRentRoll = snapExp;
      }
      const snapExpMeta = wsSnapObj.expected_rent_roll_meta ?? wsSnapObj.expectedRentRollMeta;
      if (snapExpMeta) {
        mobileSnapDoc.expected_rent_roll_meta = snapExpMeta;
        mobileSnapDoc.expectedRentRollMeta = snapExpMeta;
      }
      if (!mobileSnapDoc.enrichment?.cadastralMapImage) {
        const snapCadastral = buildCadastralMapApiUrl({
          pnu: mobileSnapDoc.pnu ?? mobileSnapDoc.ssot_summary?.pnu,
          pnus: mobileSnapDoc.pnus ?? mobileSnapDoc.ssot_summary?.pnus,
          parcels: mobileSnapDoc.parcels ?? mobileSnapDoc.ssot_summary?.parcels,
          lat: mobileSnapDoc.coordinates?.lat ?? mobileSnapDoc.lat,
          lng: mobileSnapDoc.coordinates?.lng ?? mobileSnapDoc.lng,
        });
        if (snapCadastral) {
          mobileSnapDoc.enrichment = {
            ...(mobileSnapDoc.enrichment || {}),
            cadastralMapImage: snapCadastral,
          };
          mobileSnapDoc.cadastralMapImage = snapCadastral;
        }
      }
      return attachInboxGovernanceOverlay(
        mobileSnapDoc as MobileIMDocument,
        buildingId,
        wsSnapObj,
        dbGovernance,
        wsPriv
      );
    }
    if (wsSnapObj.basicImDoc && wsSnapObj.fullDocBody) {
      return hydrateQuickRecordToMobileIM(
        buildingId,
        wsSnapObj as StoredQuickImRecord,
        dbGovernance,
        wsPriv
      );
    }
    const rawWsItemSource = (
      wsSnapObj.imItem && typeof wsSnapObj.imItem === "object" ? wsSnapObj.imItem : wsSnapObj
    ) as Record<string, any>;
    const ssotLayers = (ssotEnrich?.layers && typeof ssotEnrich.layers === "object"
      ? ssotEnrich.layers
      : {}) as Record<string, any>;
    const wsItemSource: Record<string, any> = ssotEnrich
      ? {
          address:
            ssotEnrich.raw_address ||
            ssotLayers.location?.address ||
            ssotLayers.location?.raw_address ||
            undefined,
          askingPriceManwon: Number(ssotLayers.lease_summary?.asking_price_manwon) || undefined,
          gfaSqm: Number(ssotLayers.physical?.total_floor_area_sqm) || undefined,
          landAreaSqm: Number(ssotLayers.physical?.land_area_sqm) || undefined,
          zoning: ssotLayers.physical?.zoning || undefined,
          coordinates: ssotLayers.coordinates || undefined,
          pnu: ssotLayers.location?.pnu || ssotLayers.location?.canonical_pnu || undefined,
          ...rawWsItemSource,
        }
      : rawWsItemSource;
    if (
      wsItemSource.basicImDocument ||
      wsItemSource.basicImDoc ||
      wsItemSource.fullDocBody ||
      wsItemSource.ssot_summary ||
      wsItemSource.buildingName ||
      wsItemSource.title ||
      wsItemSource.address
    ) {
      const synthWs = synthesizeQuickRecordFromImItem(
        buildingId,
        wsItemSource,
        wsSnapObj.brokerProfile || wsItemSource.brokerProfile
      );
      const wsExp =
        wsItemSource.expected_rent_roll ??
        wsItemSource.expectedRentRoll ??
        wsItemSource.fullDocBody?.expected_rent_roll;
      if (Array.isArray(wsExp) && wsExp.length > 0) {
        (synthWs as any).expectedRentRoll = wsExp;
        (synthWs.fullDocBody as any).expected_rent_roll = wsExp;
      }
      const wsExpMeta =
        wsItemSource.expected_rent_roll_meta ??
        wsItemSource.expectedRentRollMeta ??
        wsItemSource.fullDocBody?.expected_rent_roll_meta;
      if (wsExpMeta) {
        (synthWs as any).expectedRentRollMeta = wsExpMeta;
        (synthWs.fullDocBody as any).expected_rent_roll_meta = wsExpMeta;
      }
      return hydrateQuickRecordToMobileIM(buildingId, synthWs, dbGovernance, wsPriv);
    }
    return null;
  };

  const resolveUncheckedIMData = async (): Promise<MobileIMDocument | null> => {
  // Check canonical workspace_items snapshot (or owner-only draft) when available
  const wsSnap =
    wsGuard?.snapshot ||
    (wsGuard?.item?.draftPayload && isOwnerOrAdmin(viewer, wsGuard.ownerId)
      ? wsGuard.item.draftPayload
      : null);
  const wsPrivileged = Boolean(
    isOwnerOrAdmin(viewer, wsGuard?.ownerId, latestOwnerImUpsert?.actorId)
  );
  // Short-circuit immediately ONLY when !isUuid(buildingId) or !supabase;
  // for UUID buildings with Supabase, let document_objects + building_ssot_lite enrich wsSnap first!
  if (wsSnap && typeof wsSnap === "object" && (!isUuid(buildingId) || !supabase)) {
    const directHydrated = hydrateWorkspaceSnapshot(wsSnap, wsPrivileged);
    if (directHydrated) return directHydrated;
  }

  // 0. Quick-Generate Store lookup (short-circuit before document_objects only when !isUuid(buildingId))
  const rawMemQuickRec = memoryFallbackAllowed
    ? (docId ? getQuickImRecord(docId) : undefined) || getQuickImRecord(buildingId)
    : undefined;
  const memQuickRec =
    rawMemQuickRec &&
    !wsPrivileged &&
    ((rawMemQuickRec as any).status === "draft" || (rawMemQuickRec as any).hasUnpublishedEdits === true)
      ? undefined
      : rawMemQuickRec;
  const earlyUpsert = pickEffectiveImUpsert(wsPrivileged);
  const earlyQuickRec =
    earlyUpsert?.imItem && (memQuickRec || !isUuid(buildingId))
      ? synthesizeQuickRecordFromImItem(
          buildingId,
          earlyUpsert.imItem,
          earlyUpsert.brokerProfile
        )
      : memQuickRec ||
        (memoryFallbackAllowed && !isUuid(buildingId)
          ? await resolveOrSynthesizeQuickImRecord(buildingId, supabase, docId, {
              publishedOnly: !wsPrivileged,
            })
          : null);
  if (!isUuid(buildingId) && earlyQuickRec) {
    const quickOwnerId =
      (earlyQuickRec as any)?.ownerId ||
      (earlyUpsert?.brokerProfile as any)?.userId ||
      wsGuard?.ownerId ||
      null;
    return hydrateQuickRecordToMobileIM(
      buildingId,
      earlyQuickRec,
      dbGovernance,
      isOwnerOrAdmin(viewer, quickOwnerId)
    );
  }

  // 1. Demo data
  const demo = isAllowedPublicDemoIm(buildingId) ? getDemoMobileIM(buildingId) : null;
  if (demo) {
    return attachInboxGovernanceOverlay(
      demo,
      buildingId,
      undefined,
      dbGovernance,
      isOwnerOrAdmin(viewer, null)
    );
  }

  if (!supabase) {
    if (earlyQuickRec) {
      return hydrateQuickRecordToMobileIM(
        buildingId,
        earlyQuickRec,
        dbGovernance,
        isOwnerOrAdmin(viewer, (earlyQuickRec as any)?.ownerId || null)
      );
    }
    return null;
  }

  // Non-UUID custom IM IDs: synthesize via QuickImRecord so full sections are hydrated
  if (!isUuid(buildingId)) {
    const nonUuidUpsert = pickEffectiveImUpsert(wsPrivileged);
    const quickRec = nonUuidUpsert?.imItem
      ? synthesizeQuickRecordFromImItem(
          buildingId,
          nonUuidUpsert.imItem,
          nonUuidUpsert.brokerProfile
        )
      : memoryFallbackAllowed
      ? await resolveOrSynthesizeQuickImRecord(buildingId, supabase, docId, {
          publishedOnly: !wsPrivileged,
        })
      : null;
    if (quickRec) {
      const quickOwnerId =
        (quickRec as any)?.ownerId ||
        (nonUuidUpsert?.brokerProfile as any)?.userId ||
        wsGuard?.ownerId ||
        null;
      return hydrateQuickRecordToMobileIM(
        buildingId,
        quickRec,
        dbGovernance,
        isOwnerOrAdmin(viewer, quickOwnerId)
      );
    }
  }

  // P0-SEC: building visibility + owner (read directly from the SSoT source table).
  const { data: buildingAccess } = await supabase
    .from("building_ssot_lite")
    .select("owner_id, status")
    .eq("id", buildingId)
    .maybeSingle();
  const buildingOwnerId: string | null = buildingAccess?.owner_id ?? wsGuard?.ownerId ?? null;
  if (buildingAccess && buildingAccess.status === "deleted") {
    return null;
  }
  if (
    buildingAccess &&
    buildingAccess.status === "archived" &&
    !isOwnerOrAdmin(viewer, buildingOwnerId)
  ) {
    return null;
  }
  if (
    !wsGuard?.snapshot &&
    buildingAccess &&
    !isBuildingStatusPublic(buildingAccess.status) &&
    !isOwnerOrAdmin(viewer, buildingOwnerId)
  ) {
    return null;
  }

  // 2. Document from document_objects (generated IM)
  let document: any = null;
  let docError: any = null;

  if (docId) {
    const res = await supabase
      .from("document_objects")
      .select("body, owner_id, created_at, status, updated_at")
      .eq("id", docId)
      .eq("building_id", buildingId)
      .single();
    document = res.data;
    docError = res.error;

    // P0-SEC: non-public states (draft / generating / generated / pending_approval /
    // revision_needed / archived / ...) are owner/admin-only previews.
    if (document && !isImDocStatusPublic(document.status) && !isOwnerOrAdmin(viewer, buildingOwnerId, document.owner_id)) {
      document = null;
      docError = null;
      docId = undefined; // fall through to the public default lookup below
    }
  }

  if (!docId) {
    // If no docId is specified, fetch the latest published/reviewed IM document for this building
    // Allow draft status for building owner or admin
    const allowedStatuses = isOwnerOrAdmin(viewer, buildingOwnerId)
      ? ["published", "broker_reviewed", "draft"]
      : ["published", "broker_reviewed"];
    const res = await supabase
      .from("document_objects")
      .select("body, owner_id, created_at, status, updated_at")
      .eq("building_id", buildingId)
      .in("document_type", ["mobile_im", "im_lite", "im_lite_draft", "blind_teaser"])
      .in("status", allowedStatuses)
      .order("updated_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    document = res.data;
    if (
      document &&
      document.status &&
      !isImDocStatusPublic(document.status) &&
      !isOwnerOrAdmin(viewer, buildingOwnerId, document.owner_id)
    ) {
      document = null;
    }
  }

  const rawDocSections = document?.body?.sections || document?.body?.basicImDocument?.sections;

  if (Array.isArray(rawDocSections) && rawDocSections.length > 0) {
    const brokerProfile = await fetchBrokerProfile(supabase, document.owner_id);

    const ssotSummary = document.body.ssot_summary || {};
    const brokerObj = buildBrokerObject(brokerProfile);
    await Promise.all([
      injectLatestMagazine(supabase, brokerObj),
      injectBrokerStats(supabase, brokerObj),
    ]);
    const defaultBlindName = `${ssotSummary.area_signal || "핵심 상권"} ${ssotSummary.asset_type || "상업용 자산"}`;
    
    const enriched = resolveEnrichment(document.body);

    // Poison coordinate / PNU guard (Dangsan 11-47 leak)
    const rawAddrForGuard = String(
      enriched.meta.address ||
      ssotSummary.address ||
      document.body.ssot_summary?.address ||
      document.body.resolved_address ||
      document.body.address ||
      ssotSummary.raw_address ||
      ""
    ).trim();
    const coordLatGuard = Number(document.body.coordinates?.lat ?? ssotSummary.coordinates?.lat ?? 0) || null;
    const coordLngGuard = Number(document.body.coordinates?.lng ?? ssotSummary.coordinates?.lng ?? 0) || null;
    const resolvedPnuGuard = String(ssotSummary.pnu || document.body.pnu || "").trim() || null;
    const isDangsanAddr = /당산|양평/.test(rawAddrForGuard);
    const isExactDangsan1147Addr = /(당산동5가\s*11-47|영신로\s*259)/.test(rawAddrForGuard);
    const isDangsanCoord =
      coordLatGuard != null &&
      coordLngGuard != null &&
      Math.abs(coordLatGuard - 37.5342) < 0.0005 &&
      Math.abs(coordLngGuard - 126.9022) < 0.0005;
    const isDrifted4DecSeedCoord =
      coordLatGuard != null &&
      coordLngGuard != null &&
      ((isExactDangsan1147Addr &&
        Math.abs(coordLatGuard - 37.5342) < 0.00005 &&
        Math.abs(coordLngGuard - 126.9022) < 0.00005) ||
        (/서초동\s*1364-28/.test(rawAddrForGuard) &&
          Math.abs(coordLatGuard - 37.4836) < 0.0005 &&
          Math.abs(coordLngGuard - 127.0357) < 0.0005) ||
        (/보정동\s*1208-4/.test(rawAddrForGuard) &&
          Math.abs(coordLatGuard - 37.3228) < 0.0005 &&
          Math.abs(coordLngGuard - 127.1107) < 0.0005));
    const isDangsanPnu = resolvedPnuGuard === "1156011500100110047";
    if (
      rawAddrForGuard &&
      ((!isDangsanAddr && (isDangsanCoord || isDangsanPnu)) || isDrifted4DecSeedCoord)
    ) {
      if (document.body.coordinates) delete document.body.coordinates;
      if (document.body.ssot_summary?.coordinates) delete document.body.ssot_summary.coordinates;
      if (ssotSummary.coordinates) delete ssotSummary.coordinates;
      if (!isDangsanAddr) {
        if (document.body.pnu === "1156011500100110047") delete document.body.pnu;
        if (document.body.ssot_summary?.pnu === "1156011500100110047") delete document.body.ssot_summary.pnu;
        if (ssotSummary.pnu === "1156011500100110047") delete ssotSummary.pnu;
      }
      if (document.body.enrichment?.cadastralMapImage) delete document.body.enrichment.cadastralMapImage;
      if ((enriched as any)?.cadastralMapImage) delete (enriched as any).cadastralMapImage;
    }

    // Resolve coordinates & Kakao Map URL
    const finalCoordinates = document.body.coordinates || await (async () => {
      const addr = enriched.meta.address
        || ssotSummary.address
        || document.body.ssot_summary?.address
        || ssotSummary.raw_address;
      if (addr) return geocodeAddress(String(addr));
      return undefined;
    })();

    const rawPhotos = (
      (Array.isArray(document.body.photos_v2) && document.body.photos_v2.length > 0
        ? document.body.photos_v2
        : document.body.photos)
      ?? (document.body.photo_urls || []).map((url: string, i: number) => ({
        url,
        type: i === 0 ? 'exterior' as const : 'interior' as const,
        label: i === 0 ? '건물 외관' : `건물 사진 ${i + 1}`,
        caption: undefined as string | undefined,
      }))
    ).filter((p: any) => p?.url && p.excluded !== true // 중개인 'IM 제외' 지정 자산 제거 (PPTX resolvePhotos와 동일)
        && isValidPhotoUrl(p.url))
      .map((p: any, i: number) => {
        const cleanCap = sanitizePhotoCaption(p.caption) || sanitizePhotoCaption(p.label);
        return {
          ...p,
          label: cleanCap || (i === 0 ? '건물 외관' : `건물 사진 ${i + 1}`),
          caption: cleanCap || undefined,
        };
      });

    const resolvedDocPnu = String(
      document.body.pnu ||
        ssotSummary.pnu ||
        (Array.isArray(document.body.parcels) ? document.body.parcels[0]?.pnu : "") ||
        (Array.isArray(ssotSummary.parcels) ? ssotSummary.parcels[0]?.pnu : "") ||
        ""
    ).trim();
    const resolvedCadastralMapImage =
      document.body.enrichment?.cadastralMapImage ||
      (enriched as any)?.cadastralMapImage ||
      buildCadastralMapApiUrl({
        pnu: resolvedDocPnu,
        pnus: document.body.pnus || ssotSummary.pnus,
        parcels: document.body.parcels || ssotSummary.parcels,
        lat: finalCoordinates?.lat,
        lng: finalCoordinates?.lng,
      });

    if (finalCoordinates) {
      const kakaoMapUrl = buildKakaoStaticMapUrl({
        lat: finalCoordinates.lat,
        lng: finalCoordinates.lng,
        width: 768,
        height: 432,
        level: 3,
        marker: true
      });
      
      const locationMapImage = document.body.enrichment?.locationMapImage;
      
      rawPhotos.unshift({
        url: locationMapImage || kakaoMapUrl,
        type: 'map',
        label: locationMapImage ? '위치 지도 (상권/역세권)' : '위치 지도',
        order: -1,
        kakaoMapUrl: locationMapImage ? kakaoMapUrl : undefined,
      });
    }

    // 지적도는 사진 갤러리 후순위(또는 토지현황 섹션용)로 추가
    if (resolvedCadastralMapImage) {
      rawPhotos.push({
        url: resolvedCadastralMapImage,
        type: 'cadastral',
        label: '지적도',
        order: 999
      });
    }

    const hiddenSectionSet = normalizeHiddenSectionSet(document.body as Record<string, unknown>);
    const mappedSections = filterHiddenImSections(
      rawDocSections.map((s: any) => {
          if ("content" in s) {
            if (s.locked) {
              return { ...s, content: "", boundaryNote: undefined, provenance: [] };
            }
            return { ...s, content: stripLegacyNameMask(s.content) };
          }
          let icon = "📄";
          if (s.section_type === "overview" || s.section_type === "property_overview") icon = "🏢";
          if (s.section_type === "location" || s.section_type === "location_access") icon = "📍";
          if (s.section_type === "tenant" || s.section_type === "lease_status") icon = "📋";
          if (s.section_type === "financial" || s.section_type === "income_analysis") icon = "💰";
          if (s.section_type === "risk" || s.section_type === "risk_check") icon = "⚠️";
          if (s.section_type === "buyer_fit" || s.section_type === "investment_thesis") icon = "🎯";
          if (s.section_type === "next_steps") icon = "🚀";
          // 비소득형 포스처 전용 섹션
          if (s.section_type === "occupancy_fit") icon = "🏠";
          if (s.section_type === "cost_comparison") icon = "📊";
          if (s.section_type === "site_analysis") icon = "🗺️";
          if (s.section_type === "development_feasibility") icon = "🏗️";
          if (s.section_type === "operation_overview") icon = "⚙️";
          if (s.section_type === "gop_analysis") icon = "📈";
          if (s.section_type === "market_position") icon = "🏷️";
          if (s.section_type === "comparable_analysis") icon = "📐";

          const isSectionLocked = (() => {
            if (s.locked != null) return Boolean(s.locked);
            const tier = (document.body.releaseTier || document.body.release_tier || document.tier) as ReleaseTier | undefined;
            if (tier) {
              const allowed = TIER_CONFIG[tier as ReleaseTier] ?? TIER_CONFIG.pro;
              if (s.section_type === 'income_analysis' && !allowed.allowFinancials) return true;
              if (s.section_type === 'stabilized_scenario' && !allowed.allowScenario) return true;
              if (s.section_type === 'value_add_plan' && !allowed.allowValueAdd) return true;
              if (s.section_type === 'market_rent_gap' && !allowed.allowRentGap) return true;
            }
            if (s.min_tier === 'premium' && document.body.tier === 'basic') return true;
            if (s.min_tier === 'grade_a' && (document.body.dataGrade === 'B' || document.body.dataGrade === 'C')) return true;
            return false;
          })();

          const lockedReason = isSectionLocked
            ? (s.lockedReason || (s.min_tier === 'grade_a' ? 'A등급 데이터 필요' : '상세 열람 권한 필요 (Full IM 요청)'))
            : undefined;

          return {
            ...(s.id ? { id: s.id } : {}),
            ...(s.sectionType ? { sectionType: s.sectionType } : {}),
            ...(s.data ? { data: s.data } : {}),
            sectionId: s.section_type || s.id || s.sectionType || `section_${s.section_order ?? s.order}`,
            title: s.title || "섹션",
            icon,
            content: isSectionLocked ? "" : stripLegacyNameMask(s.markdown || s.narrative || ""),
            dataSource: s.confidence === "inferred" ? "AI 분석" : "SSoT 데이터",
            aiRole: s.confidence === "inferred" ? "ai_generated" : "auto",
            confidence: s.confidence,
            locked: isSectionLocked,
            lockedReason,
            boundaryNote: isSectionLocked ? undefined : s.boundary_note,
            provenance: isSectionLocked ? [] : (s.provenance || []),
          };
        }) as Array<Record<string, unknown>>,
      hiddenSectionSet,
    );

    const mappedResult: MobileIMDocument = {
      buildingId,
      blindName: document.body.heroTitle || defaultBlindName,
      fullName: defaultBlindName,
      areaSignal: ssotSummary.area_signal || "",
      assetType: ssotSummary.asset_type || "",
      priceBand: ssotSummary.price_band || "",
      sizeSignal: ssotSummary.size_signal || "",
      completenessScore: document.body.readiness_score ?? 0,
      broker: brokerObj,
      sellerContact: (() => {
        const pol = extractImDisclosurePolicyFromBody(document.body as Record<string, unknown> | null);
        if (pol.hideOwnerContact) return null;
        const sc = (document.body as Record<string, unknown> | null)?.sellerContact as
          | { label?: unknown; phone?: unknown }
          | undefined;
        if (sc && typeof sc.phone === "string" && sc.phone.trim()) {
          return {
            label: typeof sc.label === "string" && sc.label.trim() ? sc.label.trim() : "소유주",
            phone: sc.phone.trim(),
          };
        }
        return null;
      })(),
      ogTitle: document.body.ogTitle || null,
      ogDescription: document.body.ogDescription || null,
      heroSubtitle: document.body.heroSubtitle || null,
      estimatedMonthlyMgmtFeeManwon:
        Number(
          document.body.estimatedMonthlyMgmtFeeManwon ??
            document.body.estimated_monthly_mgmt_fee_manwon ??
            ssotSummary.estimated_monthly_mgmt_fee_manwon ??
            0,
        ) || undefined,
      handoverNote:
        String(
          document.body.handoverNote ??
            document.body.handover_note ??
            ssotSummary.handover_note ??
            "",
        ).trim() || undefined,
      publicLedgerStatus: document.body.publicLedgerStatus || undefined,
      enrichment: document.body.enrichment || enriched || null,
      sections: mappedSections as unknown as MobileIMDocument["sections"],
      generatedAt: document.body.generated_at || document.created_at || new Date().toISOString(),
      status: document.status || "draft",
      approvedAt: document.status === 'broker_reviewed' ? (document.updated_at || document.created_at) : undefined,
      disclaimer: "본 자료는 매도인 및 제3자(AI 분석 포함)로부터 제공받은 정보에 기반하여 작성되었으며, 참고용으로만 제공됩니다. 크리딜 및 중개법인은 자료의 정확성, 완전성을 보장하지 않으며 법적 책임을 지지 않습니다. 거래 전 반드시 직접 검증하시기 바랍니다.",
      fullImUpgradeCta: {
        enabled: true,
        label: "상세 투자설명서(IM) 요청",
        description: "렌트롤, 캐시플로우, 도면 등이 포함된 30페이지 분량의 Full IM은 중개인 승인 후 열람 가능합니다.",
      },
      protectedFieldsRemoved: (() => {
        const pol = extractImDisclosurePolicyFromBody(document.body as Record<string, unknown> | null);
        return [
          ...(pol.hideAddressDetail ? ["상세 지번"] : []),
          ...(pol.hideOwnerContact ? ["소유주 연락처"] : []),
          "비공개 메모",
        ];
      })(),
      photos: rawPhotos,
      hiddenSections: Array.from(hiddenSectionSet),
        coordinates: finalCoordinates,
        dataQualityBadge: computeDataQualityBadge({
          hasAddress: !!(enriched.meta.address || ssotSummary.address || ssotSummary.raw_address),
          hasPublicData: !!(enriched.meta.hasPublicData || enriched.meta.enrichedAt),
          hasMonthlyRent: !!ssotSummary.monthly_rent_total_krw || !!ssotSummary.monthly_rent_total,
          hasVacancy: !!ssotSummary.vacancy_signal || !!ssotSummary.vacancy_pct,
          hasPhotos: ((Array.isArray(document.body.photos_v2) && document.body.photos_v2.length > 0 ? document.body.photos_v2 : document.body.photos) ?? (document.body.photo_urls || [])).length > 0,
          hasAskingPrice: !!(document.body.heroCard?.askingPriceBil || ssotSummary.asking_price_manwon),
          hasLoanAmount: !!(document.body.financials?.loanAmountBil || ssotSummary.loan_amount_manwon),
          hasFloorLeases: !!(document.body.heroCard?.waleTotalYears),
          hasLandArea: !!((ssotSummary.land_area_sqm ?? ssotSummary.land_area_m2) || enriched.landUsePlan),
          hasTotalGrossArea: !!((ssotSummary.total_gross_area_sqm ?? ssotSummary.total_gross_area_m2) || enriched.buildingRegister),
        }, (ssotSummary.investment_posture || document.body.identity?.investmentPosture || 'income') as any),
        // [C1] Hero Card — 기존 IM의 heroCard 보강 또는 SSoT에서 동적 합성
        heroCard: (() => {
          const s = ssotSummary;
          const existing = document.body.heroCard;
          const askDisplay = existing?.askingPriceDisplay || s.price_band || (s.asking_price_manwon ? formatManwonKoConstitution(s.asking_price_manwon) : '');
          const rawBodyAxios =
            Array.isArray(document.body.axios_highlights) && document.body.axios_highlights.length > 0
              ? document.body.axios_highlights
              : Array.isArray(document.body.axiosHighlights) && document.body.axiosHighlights.length > 0
                ? document.body.axiosHighlights
                : null;
          const formattedBodyAxios = rawBodyAxios ? formatAxiosHighlights(rawBodyAxios) : [];
          if (existing) {
            // D39: existing.keyPoints에 마크다운 표(|)나 거대 블록이 유출되었는지 필터링
            let cleanedExistingPoints =
              formattedBodyAxios.length > 0 ? formattedBodyAxios : existing.keyPoints;
            if (Array.isArray(cleanedExistingPoints) && cleanedExistingPoints.length > 0) {
              cleanedExistingPoints = cleanedExistingPoints
                .filter((p: string) => typeof p === 'string' && !p.startsWith('|') && !p.startsWith('>') && !p.includes('종합 가치 제안'))
                .map((p: string) => p.replace(/\*\*/g, '').trim())
                .filter((p: string) => p.length > 5 && !/확인\s*필요|확인\s*중|공적장부|검증\s*필요|추후\s*(?:확인|안내)/.test(p));
              if (cleanedExistingPoints.length === 0) cleanedExistingPoints = undefined;
            }
            return {
              ...existing,
              askingPriceDisplay: askDisplay,
              ...(cleanedExistingPoints
                ? {
                    keyPoints: cleanedExistingPoints,
                    keyInvestmentPoint: cleanedExistingPoints[0],
                  }
                : {}),
            };
          }
          const sections = rawDocSections;
          const investSection = sections.find((sec: any) => sec.section_type === 'investment_thesis' || sec.section_type === 'buyer_fit');
          const riskSection = sections.find((sec: any) => sec.section_type === 'risk_check');
          const finSection = sections.find((sec: any) => sec.section_type === 'income_analysis');

          // Extract clean bullet points for heroCard
          const extractPoints = (md: string | undefined): string[] => {
            if (!md) return [];
            const normalized = normalizeSectionMarkdown(md);
            const lines = normalized.split('\n').map(l => l.trim()).filter(Boolean);
            const bullets = lines
              .filter(l => !l.startsWith('|') && !l.startsWith('>') && !l.startsWith('#') && !/^\*\*[^*]+\*\*[:：]?$/.test(l) && (
                l.startsWith('-') || l.startsWith('*') || l.startsWith('•') || l.startsWith('·') ||
                l.match(/^\d[.)]\s/) || l.startsWith('**') ||
                l.match(/^[\u{1F300}-\u{1FAFF}]/u)
              ))
              .map(p => p.replace(/^[-*•·0-9.):\s]+/, '').replace(/\*\*/g, '').replace(/^[\u{1F300}-\u{1FAFF}]\s*/u, '').trim())
              .filter(p => p.length > 8 && !p.startsWith('|') && !p.startsWith('>') && !p.includes('종합 가치 제안'));
            return bullets.slice(0, 3);
          };

          const keyPoints = extractPoints(investSection?.markdown);
          const firstMeaningful = (md: string | undefined) => {
            if (!md) return '';
            const normalized = normalizeSectionMarkdown(md);
            const lines = normalized.split('\n').map(l => l.trim()).filter(l => l.length > 10 && !l.startsWith('#') && !l.startsWith('|'));
            const first = lines[0]?.replace(/^[#*\-\s>•·\d.]+/, '').trim() || '';
            if (first.length > 180) {
              const sentenceEnd = first.search(/[.?!](?:\s|$)/);
              if (sentenceEnd > 20 && sentenceEnd < 200) {
                return first.slice(0, sentenceEnd + 1);
              }
              return first.slice(0, 160) + '...';
            }
            return first;
          };

          return {
            assetType: s.asset_type || '상업용 자산',
            areaSignal: s.area_signal || '',
            askingPriceDisplay: s.price_band || (s.asking_price_manwon ? formatManwonKoConstitution(s.asking_price_manwon) : ''),
            capRateBase: null,
            noiBaseBil: null,
            keyPoints: keyPoints.length > 0 ? keyPoints : undefined,
            keyInvestmentPoint: keyPoints[0] || firstMeaningful(investSection?.markdown) || s.fit_summary || '해당 권역 핵심 입지 및 우량 자산 가치 보유 물건',
            keyRisk: firstMeaningful(riskSection?.markdown) || s.caution_summary || '계약 전 법률·세무·물리적 실사를 통한 리스크 확인 권장',
            equityRequiredBil: null,
            leveragedYieldPct: null,
            readinessScore: document.body.readiness_score ?? 0,
            dcf10YearNpvBil: null,
            posture: s.investment_posture || document.body.identity?.investmentPosture || 'income',
            landArea: (s.land_area_sqm ?? s.land_area_m2) ?? enriched.landUsePlan?.landArea ?? null,
            totalArea: (s.total_gross_area_sqm ?? s.total_gross_area_m2) ?? enriched.buildingRegister?.totalArea ?? null,
            zoningDistrict: s.zoning ?? enriched.landUsePlan?.zoningDistrict ?? null,
            landPricePerPyeong: s.land_price_per_pyeong ?? null,
            farHeadroom: s.far_headroom ?? null,
            devProfitMarginPct: s.dev_profit_margin_pct ?? null,
            gopMarginPct: s.gop_margin_pct ?? null,
            adr: s.adr ?? null,
            occPct: s.occ_pct ?? null,
            revpar: s.revpar ?? null,
            ownVsLeaseSavingsBil: s.own_vs_lease_savings_bil ?? null,
            breakevenYears: s.breakeven_years ?? null,
            pricePerPyeong: s.price_per_pyeong ?? null,
            marketDiscountPct: s.market_discount_pct ?? null,
            targetHprPct: s.target_hpr_pct ?? null,
          };
        })(),
        // [C2] DCF 10년 민감도
        dcf10Year: (() => {
          const effectiveTier = (
            document.body.releaseTier ||
            document.body.release_tier ||
            document.body.tier ||
            document.tier ||
            'fact_om'
          ) as ReleaseTier;
          const allowed = TIER_CONFIG[effectiveTier] ?? TIER_CONFIG.fact_om;
          return allowed.allowScenario ? (document.body.dcf10Year ?? undefined) : undefined;
        })(),
        // [C4] 레버리지 자금 구조
        financials: (() => {
          const effectiveTier = (
            document.body.releaseTier ||
            document.body.release_tier ||
            document.body.tier ||
            document.tier ||
            'fact_om'
          ) as ReleaseTier;
          const allowed = TIER_CONFIG[effectiveTier] ?? TIER_CONFIG.fact_om;
          if (!allowed.allowFinancials || !document.body.financials) return undefined;
          return {
            equityRequiredBil: document.body.financials.equityRequired ?? null,
            totalDepositBil: document.body.financials.totalDepositBil ?? null,
            loanAmountBil: document.body.financials.loanAmountBil ?? null,
            leveragedYieldPct: document.body.financials.leveragedYield ?? null,
            waccPct: document.body.financials.wacc ? parseFloat((document.body.financials.wacc * 100).toFixed(1)) : null,
          };
        })(),
        tier: document.body.tier || 'basic',
        releaseTier: document.body.releaseTier || document.body.release_tier || 'fact_om',
      };

    if (document.body?.basicImDocument?.facts) {
      (mappedResult as any).basicImDocument = document.body.basicImDocument;
      (mappedResult as any).schemaVersion = '3.0';
    } else if (document.body?.basicImDocument || document.body?.schemaVersion === '3.0') {
      (mappedResult as any).basicImDocument = synthesizeQuickRecordFromImItem(
        buildingId,
        document.body
      ).basicImDoc;
      (mappedResult as any).schemaVersion = '3.0';
    }
    (mappedResult as any).ssotSummary = ssotSummary;
    const resolvedDbParcels =
      document.body?.parcels || ssotSummary?.parcels;
    if (Array.isArray(resolvedDbParcels) && resolvedDbParcels.length > 0) {
      (mappedResult as any).parcels = resolvedDbParcels;
    }
    if (document.body?.card4) {
      (mappedResult as any).card4 = document.body.card4;
    }
    const resolvedRentRoll =
      document.body?.rent_roll ||
      document.body?.rentRoll ||
      document.body?.floor_leases;
    if (resolvedRentRoll) {
      (mappedResult as any).rentRoll = resolvedRentRoll;
      (mappedResult as any).floor_leases = document.body?.floor_leases || resolvedRentRoll;
    }
    const resolvedDocExpectedRentRoll =
      document.body?.expected_rent_roll ??
      document.body?.expectedRentRoll ??
      ssotSummary?.expected_rent_roll;
    if (Array.isArray(resolvedDocExpectedRentRoll) && resolvedDocExpectedRentRoll.length > 0) {
      (mappedResult as any).expected_rent_roll = resolvedDocExpectedRentRoll;
      (mappedResult as any).expectedRentRoll = resolvedDocExpectedRentRoll;
    }
    const resolvedDocExpectedRentRollMeta =
      document.body?.expected_rent_roll_meta ??
      document.body?.expectedRentRollMeta;
    if (resolvedDocExpectedRentRollMeta) {
      (mappedResult as any).expected_rent_roll_meta = resolvedDocExpectedRentRollMeta;
      (mappedResult as any).expectedRentRollMeta = resolvedDocExpectedRentRollMeta;
    }
    if (document.body?.broker_contact) {
      const bc = document.body.broker_contact;
      const prevBroker = (mappedResult.broker || {}) as any;
      const cleanName =
        cleanImBrokerPlaceholder(bc.brokerName) ||
        cleanImBrokerPlaceholder(prevBroker.displayName) ||
        cleanImBrokerPlaceholder(prevBroker.name);
      const cleanRep =
        cleanImBrokerPlaceholder(prevBroker.representativeName ?? prevBroker.representative_name) ||
        cleanImBrokerPlaceholder(bc.representativeName ?? bc.representative_name ?? bc.representative);
      const cleanCo =
        cleanImBrokerPlaceholder(bc.brokerageName) ||
        cleanImBrokerPlaceholder(prevBroker.company) ||
        cleanImBrokerPlaceholder(prevBroker.office);
      const cleanPhone =
        cleanImBrokerPlaceholder(bc.brokerPhone) ||
        cleanImBrokerPlaceholder(prevBroker.phone);
      const cleanReg =
        cleanImBrokerPlaceholder(bc.registrationNo || bc.officeRegNumber) ||
        cleanImBrokerPlaceholder(prevBroker.registrationNo);
      mappedResult.broker = {
        ...prevBroker,
        displayName: cleanName || '담당 공인중개사',
        ...(cleanRep ? { representativeName: cleanRep, representative_name: cleanRep } : {}),
        company: cleanCo || '',
        name: cleanName || '담당 공인중개사',
        office: cleanCo || '',
        phone: cleanPhone || '',
        ...(cleanReg ? { registrationNo: cleanReg } : {}),
      } as any;
    }
    (mappedResult as any).ssotSummary = ssotSummary;
    if (document.body?.broker_physical_inputs) {
      (mappedResult as any).broker_physical_inputs = document.body.broker_physical_inputs;
    }
    if (typeof document.body?.ledgerApplied === "boolean") {
      (mappedResult as any).ledgerApplied = document.body.ledgerApplied;
    }
    if (document.body?.ledgerConflictCandidate) {
      (mappedResult as any).ledgerConflictCandidate = document.body.ledgerConflictCandidate;
    }
    const baseEnrichment = document.body.enrichment || enriched || null;
    (mappedResult as any).enrichment = resolvedCadastralMapImage
      ? { ...(baseEnrichment || {}), cadastralMapImage: resolvedCadastralMapImage }
      : baseEnrichment;
    if (document.body.landUseConfirm) {
      (mappedResult as any).landUseConfirm = document.body.landUseConfirm;
    }
    (mappedResult as any).updatedAt =
      document.updated_at || document.body.updated_at || document.created_at || mappedResult.generatedAt;
    if (resolvedCadastralMapImage) {
      (mappedResult as any).cadastralMapImage = resolvedCadastralMapImage;
    }

    const isDocPrivileged = isOwnerOrAdmin(viewer, buildingOwnerId, document?.owner_id);
    const resolvedOverlayUpsert = pickEffectiveImUpsert(isDocPrivileged);
    const wsOverlayItem =
      !resolvedOverlayUpsert?.imItem && wsSnap && typeof wsSnap === "object"
        ? {
            imItem: (wsSnap.imItem && typeof wsSnap.imItem === "object"
              ? wsSnap.imItem
              : wsSnap) as Record<string, any>,
            brokerProfile: (wsSnap.brokerProfile ||
              (wsSnap.imItem as any)?.brokerProfile) as Record<string, any> | undefined,
          }
        : resolvedOverlayUpsert;

    if (wsOverlayItem?.imItem) {
      const it = wsOverlayItem.imItem;
      const overlayPolicy =
        extractExplicitImDisclosurePolicyFromBody(it as Record<string, unknown>) ??
        extractExplicitImDisclosurePolicyFromBody(wsSnap as Record<string, unknown> | null);
      if (overlayPolicy) {
        (mappedResult as any).disclosurePolicy = overlayPolicy;
        if (overlayPolicy.hideOwnerContact) {
          mappedResult.sellerContact = null;
        }
      }
      if (it.address) (mappedResult as any).rawAddress = String(it.address);
      if (it.buildingName) (mappedResult as any).buildingName = String(it.buildingName);
      if (it.title) {
        mappedResult.blindName = String(it.title);
        mappedResult.fullName = String(it.title);
      }
      const itRentRoll =
        (Array.isArray(it.rentRoll) && it.rentRoll.length > 0 && it.rentRoll) ||
        (Array.isArray(it.rent_roll) && it.rent_roll.length > 0 && it.rent_roll) ||
        (Array.isArray(it.floor_leases) && it.floor_leases.length > 0 && it.floor_leases) ||
        null;
      if (itRentRoll) {
        (mappedResult as any).rentRoll = itRentRoll;
        (mappedResult as any).floor_leases =
          Array.isArray(it.floor_leases) && it.floor_leases.length > 0 ? it.floor_leases : itRentRoll;
      }
      const itExpectedRentRoll =
        (Array.isArray(it.expectedRentRoll) && it.expectedRentRoll.length > 0 && it.expectedRentRoll) ||
        (Array.isArray(it.expected_rent_roll) && it.expected_rent_roll.length > 0 && it.expected_rent_roll) ||
        null;
      if (itExpectedRentRoll) {
        (mappedResult as any).expected_rent_roll = itExpectedRentRoll;
        (mappedResult as any).expectedRentRoll = itExpectedRentRoll;
      }
      const itExpectedRentRollMeta =
        it.expectedRentRollMeta ?? it.expected_rent_roll_meta;
      if (itExpectedRentRollMeta) {
        (mappedResult as any).expectedRentRollMeta = itExpectedRentRollMeta;
        (mappedResult as any).expected_rent_roll_meta = itExpectedRentRollMeta;
      }
      const resolvedLat = Number(it.coordinates?.lat ?? it.lat) || undefined;
      const resolvedLng = Number(it.coordinates?.lng ?? it.lng) || undefined;
      const resolvedOfficialLandPrice =
        Number(it.officialLandPricePerSqm ?? it.officialLandPriceWonSqm) || undefined;

      const nextSsot = {
        ...((mappedResult as any).ssotSummary || {}),
        ...(it.address ? { address: it.address } : {}),
        ...(it.pnu ? { pnu: it.pnu } : {}),
        ...(resolvedLat && resolvedLng
          ? { coordinates: { lat: resolvedLat, lng: resolvedLng } }
          : {}),
        ...(it.investmentPosture || it.posture
          ? { investment_posture: it.investmentPosture || it.posture }
          : {}),
        ...(Number(it.askingPriceManwon) > 0 ? { asking_price_manwon: Number(it.askingPriceManwon) } : {}),
        ...(Number(it.gfaSqm) > 0
          ? { total_gross_area_sqm: Number(it.gfaSqm), total_gross_area_m2: Number(it.gfaSqm) }
          : {}),
        ...(Number(it.landAreaSqm) > 0
          ? { land_area_sqm: Number(it.landAreaSqm), land_area_m2: Number(it.landAreaSqm) }
          : {}),
        ...(it.zoning ? { zoning: it.zoning } : {}),
        ...(it.completionDate ? { completion_date: it.completionDate } : {}),
        ...(Number(it.floorsAbove) > 0 ? { floors_above: Number(it.floorsAbove) } : {}),
        ...(it.floorsBelow !== undefined && Number.isFinite(Number(it.floorsBelow))
          ? { floors_below: Number(it.floorsBelow) }
          : {}),
        ...(Number(it.bcrPct) > 0 ? { bcr_pct: Number(it.bcrPct) } : {}),
        ...(Number(it.farPct) > 0 ? { far_pct: Number(it.farPct) } : {}),
        ...(Number(it.parkingTotal) > 0 ? { parking_count: Number(it.parkingTotal) } : {}),
        ...(it.elevatorCount !== undefined && Number.isFinite(Number(it.elevatorCount))
          ? { elevator_count: Number(it.elevatorCount) }
          : {}),
        ...(resolvedOfficialLandPrice
          ? { official_land_price_per_sqm: resolvedOfficialLandPrice }
          : {}),
        ...(Array.isArray(it.parcels) && it.parcels.length > 0 ? { parcels: it.parcels } : {}),
        ...(it.handoverNote !== undefined ? { handover_note: it.handoverNote } : {}),
      };
      (mappedResult as any).ssotSummary = nextSsot;

      if (it.pnu) {
        (mappedResult as any).pnu = it.pnu;
      }
      if (resolvedLat && resolvedLng) {
        mappedResult.coordinates = { lat: resolvedLat, lng: resolvedLng };
      }
      if (Array.isArray(it.parcels) && it.parcels.length > 0) {
        (mappedResult as any).parcels = it.parcels;
      }
      const existingCadastral = String(
        (mappedResult as any).enrichment?.cadastralMapImage || (mappedResult as any).cadastralMapImage || ""
      );
      if (!existingCadastral || existingCadastral.startsWith("/api/public/map/cadastral")) {
        const overlayCadastralUrl = buildCadastralMapApiUrl({
          pnu: (mappedResult as any).pnu ?? nextSsot.pnu,
          pnus: it.pnus ?? nextSsot.pnus,
          parcels: (mappedResult as any).parcels ?? nextSsot.parcels,
          lat: mappedResult.coordinates?.lat ?? resolvedLat,
          lng: mappedResult.coordinates?.lng ?? resolvedLng,
        });
        if (overlayCadastralUrl) {
          (mappedResult as any).enrichment = {
            ...((mappedResult as any).enrichment || {}),
            cadastralMapImage: overlayCadastralUrl,
          };
          (mappedResult as any).cadastralMapImage = overlayCadastralUrl;
        }
      }
      const itPhotos =
        Array.isArray(it.photos_v2) && it.photos_v2.length > 0
          ? it.photos_v2
          : Array.isArray(it.photos) && it.photos.length > 0
          ? it.photos
          : null;
      if (itPhotos) {
        const validItPhotos = itPhotos
          .map((p: any, i: number) => {
            const url = typeof p === "string" ? p : p?.dataUrl || p?.url || p?.previewUrl;
            if (!isValidPhotoUrl(url)) return null;
            const cleanCap =
              sanitizePhotoCaption(p?.caption) ||
              sanitizePhotoCaption(p?.label) ||
              sanitizePhotoCaption(p?.name);
            return {
              url,
              type: p?.type || p?.category || (i === 0 ? ("exterior" as const) : ("interior" as const)),
              label: cleanCap || (i === 0 ? "건물 외관" : `건물 사진 ${i + 1}`),
              caption: cleanCap || undefined,
            };
          })
          .filter(Boolean);
        if (validItPhotos.length > 0) {
          mappedResult.photos = validItPhotos as any;
          (mappedResult as any).photos_v2 = validItPhotos;
        }
      }

      const bp = wsOverlayItem.brokerProfile || {};
      const brokerName =
        cleanImBrokerPlaceholder(it.brokerName) ||
        cleanImBrokerPlaceholder(bp.displayName || bp.display_name || bp.name);
      const brokerRepName =
        cleanImBrokerPlaceholder(it.representativeName || it.representative_name) ||
        cleanImBrokerPlaceholder(bp.representativeName || bp.representative_name);
      const brokerageName =
        cleanImBrokerPlaceholder(it.brokerageName) ||
        cleanImBrokerPlaceholder(bp.company || bp.office);
      const brokerPhone =
        cleanImBrokerPlaceholder(it.brokerPhone) ||
        cleanImBrokerPlaceholder(bp.phone);
      const brokerRegNo =
        cleanImBrokerPlaceholder(it.registrationNo || it.officeRegNumber) ||
        cleanImBrokerPlaceholder(bp.registrationNo || bp.office_reg_number || bp.license_number);
      const closingLine = it.closingLine || bp.tagline;
      if (brokerName || brokerRepName || brokerageName || brokerPhone || brokerRegNo || closingLine) {
        const prevBroker = (mappedResult.broker || {}) as any;
        const resolvedRepName =
          cleanImBrokerPlaceholder(prevBroker.representativeName ?? prevBroker.representative_name) ||
          brokerRepName;
        mappedResult.broker = {
          ...prevBroker,
          ...(brokerName ? { displayName: brokerName, name: brokerName } : {}),
          ...(resolvedRepName
            ? { representativeName: resolvedRepName, representative_name: resolvedRepName }
            : {}),
          ...(brokerageName ? { company: brokerageName, office: brokerageName } : {}),
          ...(brokerPhone ? { phone: brokerPhone } : {}),
          ...(brokerRegNo ? { registrationNo: brokerRegNo } : {}),
          ...(closingLine ? { tagline: closingLine } : {}),
        };
      }

      if (mappedResult.heroCard) {
        if (it.investmentPosture || it.posture) {
          (mappedResult.heroCard as any).posture = it.investmentPosture || it.posture;
        }
        const rawOverlayAxios =
          Array.isArray(it.axiosHighlights) && it.axiosHighlights.length > 0
            ? it.axiosHighlights
            : Array.isArray(it.axios_highlights) && it.axios_highlights.length > 0
              ? it.axios_highlights
              : null;
        if (rawOverlayAxios) {
          const cleanPts = formatAxiosHighlights(rawOverlayAxios);
          if (cleanPts.length > 0) {
            mappedResult.heroCard.keyPoints = cleanPts;
            mappedResult.heroCard.keyInvestmentPoint = cleanPts[0];
          }
        }
      }

      const cleanNonZeroItemOverrides = Object.fromEntries(
        Object.entries(it).filter(([, v]) => {
          if (v === undefined || v === null || v === "") return false;
          if (typeof v === "number" && v === 0) return false;
          if (Array.isArray(v) && v.length === 0) return false;
          return true;
        })
      );
      const mergedItForSynth = {
        address: nextSsot.address,
        title: mappedResult.blindName,
        askingPriceManwon: nextSsot.asking_price_manwon,
        gfaSqm: nextSsot.total_gross_area_sqm ?? nextSsot.total_gross_area_m2,
        landAreaSqm: nextSsot.land_area_sqm ?? nextSsot.land_area_m2,
        zoning: nextSsot.zoning,
        completionDate: nextSsot.completion_date,
        floorsAbove: nextSsot.floors_above,
        floorsBelow: nextSsot.floors_below,
        bcrPct: nextSsot.bcr_pct,
        farPct: nextSsot.far_pct,
        parkingTotal: nextSsot.parking_count,
        elevatorCount: nextSsot.elevator_count,
        officialLandPriceWonSqm: nextSsot.official_land_price_per_sqm,
        pnu: (mappedResult as any).pnu,
        coordinates: mappedResult.coordinates,
        rentRoll: (mappedResult as any).rentRoll,
        photos: mappedResult.photos,
        ssot_summary: nextSsot,
        basicImDocument: document.body?.basicImDocument,
        ...cleanNonZeroItemOverrides,
      };
      (mappedResult as any).basicImDocument = synthesizeQuickRecordFromImItem(
        buildingId,
        mergedItForSynth,
        wsOverlayItem.brokerProfile
      ).basicImDoc;
      const overlayMgmtFee = Number(
        (it as any).estimatedMonthlyMgmtFeeManwon ??
          (it as any).estimated_monthly_mgmt_fee_manwon ??
          nextSsot.estimated_monthly_mgmt_fee_manwon ??
          0,
      );
      if (overlayMgmtFee > 0 && !(mappedResult as any).estimatedMonthlyMgmtFeeManwon) {
        (mappedResult as any).estimatedMonthlyMgmtFeeManwon = overlayMgmtFee;
      }
      const overlayHandover = String(
        (it as any).handoverNote ?? (it as any).handover_note ?? nextSsot.handover_note ?? "",
      ).trim();
      if (overlayHandover && !(mappedResult as any).handoverNote) {
        (mappedResult as any).handoverNote = overlayHandover;
      }
    }

    return attachInboxGovernanceOverlay(
      mappedResult,
      buildingId,
      document.body,
      dbGovernance,
      isDocPrivileged
    );
  }

  const isFallbackPrivileged = isOwnerOrAdmin(viewer, buildingOwnerId, wsGuard?.ownerId);

  // 2b. If canonical workspace_items snapshot exists (and document_objects had no published row),
  //     enrich wsSnap from building_ssot_lite before synthesizing!
  if (wsSnap && typeof wsSnap === "object") {
    let ssotEnrichRow: Record<string, any> | null = null;
    try {
      const bRes = await readBuilding(buildingId);
      const cand = (bRes?.data ?? bRes ?? null) as Record<string, any> | null;
      if (cand && typeof cand === "object" && Object.keys(cand).length > 0) {
        ssotEnrichRow = cand;
      }
    } catch {
      ssotEnrichRow = null;
    }
    const hydratedWs = hydrateWorkspaceSnapshot(wsSnap, isFallbackPrivileged, ssotEnrichRow);
    if (hydratedWs) return hydratedWs;
  }

  // 3. Fallback: If broker saved/published via IM Workspace (activity_events im_upserted) or in-memory quick store, synthesize directly before bare SSoT stub
  const fallbackUpsert = pickEffectiveImUpsert(isFallbackPrivileged);
  if (fallbackUpsert?.imItem) {
    const synthRec = synthesizeQuickRecordFromImItem(
      buildingId,
      fallbackUpsert.imItem,
      fallbackUpsert.brokerProfile
    );
    const fbExp =
      fallbackUpsert.imItem.expected_rent_roll ??
      fallbackUpsert.imItem.expectedRentRoll ??
      fallbackUpsert.imItem.fullDocBody?.expected_rent_roll;
    if (Array.isArray(fbExp) && fbExp.length > 0) {
      (synthRec as any).expectedRentRoll = fbExp;
      (synthRec.fullDocBody as any).expected_rent_roll = fbExp;
    }
    const fbExpMeta =
      fallbackUpsert.imItem.expected_rent_roll_meta ??
      fallbackUpsert.imItem.expectedRentRollMeta ??
      fallbackUpsert.imItem.fullDocBody?.expected_rent_roll_meta;
    if (fbExpMeta) {
      (synthRec as any).expectedRentRollMeta = fbExpMeta;
      (synthRec.fullDocBody as any).expected_rent_roll_meta = fbExpMeta;
    }
    return hydrateQuickRecordToMobileIM(
      buildingId,
      synthRec,
      dbGovernance,
      isFallbackPrivileged
    );
  }
  if (earlyQuickRec) {
    return hydrateQuickRecordToMobileIM(
      buildingId,
      earlyQuickRec,
      dbGovernance,
      isFallbackPrivileged
    );
  }

  const result = await readBuilding(buildingId);
  const ssot = (result?.data ?? result ?? {}) as Record<string, any>;

  if (!ssot || Object.keys(ssot).length === 0 || (ssot.completeness_score ?? 0) < 30) {
    const quickRec = memoryFallbackAllowed
      ? await resolveOrSynthesizeQuickImRecord(buildingId, supabase, docId, {
          publishedOnly: !isFallbackPrivileged,
        })
      : null;
    if (quickRec) {
      return hydrateQuickRecordToMobileIM(
        buildingId,
        quickRec,
        dbGovernance,
        isFallbackPrivileged
      );
    }
    return null;
  }

  const score = ssot.completeness_score ?? 0;

  const brokerProfile = await fetchBrokerProfile(supabase, ssot.owner_id);

  const sections = [
    {
      sectionId: "01_overview",
      title: "물건 개요",
      icon: "🏢",
      content: `| 항목 | 내용 |\n|---|---|\n| 매물명 | ${ssot.area_signal} ${ssot.asset_type} |\n| 매매희망가 | **${ssot.price_band}** |\n| 규모 | ${ssot.size_signal} |`,
      dataSource: "SSoT - asset_identity",
      aiRole: "auto" as const,
      locked: false,
    },
    {
      sectionId: "02_location",
      title: "입지·상권 분석",
      icon: "📍",
      content: "AI 입지 분석이 완료되지 않았습니다.",
      dataSource: "AI Location Agent",
      aiRole: "ai_generated" as const,
      locked: true,
      lockedReason: "공공데이터 연동 대기 중",
    },
    {
      sectionId: "03_lease",
      title: "임대 현황",
      icon: "👥",
      content: ssot.lease_summary || ssot.vacancy_signal
        ? `| 항목 | 내용 |\n|---|---|\n| 공실 | ${ssot.vacancy_signal || "확인 필요"} |\n\n${ssot.lease_summary || "세부 임대차 정보는 중개인에게 문의하세요."}`
        : "임대 현황 데이터가 부족합니다.",
      dataSource: "SSoT - rent_roll",
      aiRole: "auto" as const,
      locked: !ssot.lease_summary && !ssot.vacancy_signal,
      lockedReason: "렌트롤 데이터 필요",
    },
    {
      sectionId: "04_finance",
      title: "수익 분석",
      icon: "💰",
      content: "금융/수익 분석 모델링 중입니다.",
      dataSource: "AI Financial Engine",
      aiRole: "ai_generated" as const,
      locked: true,
      lockedReason: "Cash Flow 데이터 필요",
    },
    {
      sectionId: "05_risk",
      title: "확인 필요 사항",
      icon: "⚠️",
      content: ssot.caution_summary || "리스크 엔진 데이터 수집 중입니다.",
      dataSource: "AI Risk Engine",
      aiRole: "ai_generated" as const,
      locked: !ssot.caution_summary,
      lockedReason: "리스크 스캔 대기 중",
    },
    {
      sectionId: "06_thesis",
      title: "투자 포인트",
      icon: "🎯",
      content: ssot.fit_summary || "매수자 적합성 분석 중입니다.",
      dataSource: "AI Matching Engine",
      aiRole: "ai_generated" as const,
      locked: false,
    },
    {
      sectionId: "07_next",
      title: "다음 단계",
      icon: "🚀",
      content: "관심 있으신 경우 아래 '중개인에게 문의하기' 버튼을 눌러 상세 자료(IM) 및 미팅을 요청해 주세요.",
      dataSource: "Static",
      aiRole: "static" as const,
      locked: false,
    },
  ];

  const layers = (ssot.layers as Record<string, any>) || {};

  const brokerObj2 = buildBrokerObject(brokerProfile);
  await Promise.all([
    injectLatestMagazine(supabase, brokerObj2),
    injectBrokerStats(supabase, brokerObj2),
  ]);

  return attachInboxGovernanceOverlay({
    buildingId: ssot.id,
    blindName: `${ssot.area_signal} ${ssot.asset_type}`,
    fullName: `${ssot.area_signal} ${ssot.asset_type}`,
    areaSignal: ssot.area_signal,
    assetType: ssot.asset_type,
    priceBand: ssot.price_band,
    sizeSignal: ssot.size_signal,
    completenessScore: score,
    broker: brokerObj2,
    sections,
    generatedAt: new Date().toISOString(),
    status: ssot.status || "draft",
    disclaimer: "본 자료는 매도인 및 제3자(AI 분석 포함)로부터 제공받은 정보에 기반하여 작성되었으며, 참고용으로만 제공됩니다. 크리딜 및 중개법인은 자료의 정확성, 완전성을 보장하지 않으며 법적 책임을 지지 않습니다. 거래 전 반드시 직접 검증하시기 바랍니다.",
    fullImUpgradeCta: {
      enabled: true,
      label: "상세 투자설명서(IM) 요청",
      description: "렌트롤, 캐시플로우, 도면 등이 포함된 30페이지 분량의 Full IM은 중개인 승인 후 열람 가능합니다.",
    },
    protectedFieldsRemoved: ssot.disclosure?.guard_checked
      ? ["소유주 연락처", "비공개 메모"]
      : ["소유주 연락처", "비공개 메모"],
    photos: (Array.isArray(layers.photos) && layers.photos.length > 0
      ? layers.photos
          .filter((p: any) => p && typeof p.url === "string")
          .map((p: any) => ({ url: p.url, type: p.type || "exterior", label: p.label || "건물 사진" }))
      : Array.isArray(ssot.photo_urls) && ssot.photo_urls.length > 0
      ? (ssot.photo_urls ?? []).map((url: string, i: number) => ({
          url,
          type: i === 0 ? "exterior" : "interior",
          label: i === 0 ? "건물 외관" : `건물 사진 ${i + 1}`,
        }))
      : []).filter((p: any) => p?.url && isValidPhotoUrl(p.url)),
    coordinates: layers.coordinates || undefined,
    dataQualityBadge: computeDataQualityBadge({
      hasAddress: !!(ssot.layers as any)?.asset_identity?.address || !!(ssot.layers as any)?.asset_identity?.raw_address,
      hasPublicData: !!(ssot.layers as any)?.public_data,
      hasMonthlyRent: !!(ssot.layers as any)?.rent_roll?.monthly_rent_total_krw || !!(ssot.layers as any)?.rent_roll?.monthly_rent_total,
      hasVacancy: !!ssot.vacancy_signal,
      hasPhotos: (Array.isArray(layers.photos) && layers.photos.length > 0) || (Array.isArray(ssot.photo_urls) && ssot.photo_urls.length > 0),
    }),
  }, buildingId, undefined, dbGovernance, isOwnerOrAdmin(viewer, buildingOwnerId || ssot.owner_id));
  };

  const resolvedDoc = await resolveUncheckedIMData();
  if (!resolvedDoc) {
    onDeny?.("not_found");
    return null;
  }

  const isDemo = Boolean(isAllowedPublicDemoIm(buildingId) && !wsGuard?.item);
  const resolvedOwner =
    wsGuard?.ownerId ||
    (resolvedDoc as any)?.ownerId ||
    (resolvedDoc as any)?.broker?.userId ||
    null;
  const privileged =
    Boolean((resolvedDoc as any).isOwner) || isOwnerOrAdmin(viewer, resolvedOwner);

  if (governanceUnavailable && !privileged) {
    onDeny?.("not_found");
    return null;
  }

  if (!privileged && dbGovernance.revoked === undefined && wsGuard?.dbShareRevoked) {
    (resolvedDoc as any).isRevoked = true;
  }

  if (enforceShareToken && (resolvedDoc as any).isRevoked && !privileged) {
    onDeny?.("revoked");
    return null;
  }

  if (enforceShareToken && !privileged && !isDemo && !explicitToken) {
    onDeny?.("token_required");
    return null;
  }

  if (!(resolvedDoc as any).isRevoked) {
    try {
      const enrichObj = ((resolvedDoc as any).enrichment || {}) as Record<string, any>;
      const ssotObj = ((resolvedDoc as any).ssotSummary || {}) as Record<string, any>;
      const basicFacts = ((resolvedDoc as any).basicImDocument?.facts || {}) as Record<string, any>;
      const pnuForLookup = String(
        (resolvedDoc as any).pnu || ssotObj.pnu || enrichObj.pnu || basicFacts.land?.pnu || "",
      ).trim();
      const existingRoad =
        ssotObj.road_condition ||
        ssotObj.road_side ||
        basicFacts.land?.roadConditions ||
        enrichObj.landUsePlan?.roadAccess ||
        enrichObj.landUsePlan?.roadSide ||
        enrichObj.landCharacteristics?.roadSide ||
        enrichObj.landUse?.roadAccess ||
        enrichObj.landUse?.roadSide ||
        undefined;
      const needPlan = !existingRoad && /^\d{19}$/.test(pnuForLookup);
      const needRegs = !(resolvedDoc as any).landUseConfirm && /^\d{19}$/.test(pnuForLookup);
      if (needPlan || needRegs) {
        const { fetchLandUsePlan, fetchLandUseRegulations } = await import("@/lib/external/land-use-api");
        const withTimeout = <T,>(p: Promise<T>, ms = 4000): Promise<T> =>
          Promise.race([
            p,
            new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
          ]);
        const [planRes, regsRes] = await Promise.allSettled([
          needPlan ? withTimeout(fetchLandUsePlan(pnuForLookup)) : Promise.resolve(null),
          needRegs ? withTimeout(fetchLandUseRegulations(pnuForLookup)) : Promise.resolve(null),
        ]);
        let nextRoad = existingRoad ? String(existingRoad) : "";
        let nextLandUsePlan = enrichObj.landUsePlan || null;
        if (planRes.status === "fulfilled" && planRes.value && typeof planRes.value === "object") {
          const pv = planRes.value as Record<string, any>;
          if (pv.roadAccess) nextRoad = String(pv.roadAccess);
          nextLandUsePlan = { ...(enrichObj.landUsePlan || {}), ...pv };
          (resolvedDoc as any).enrichment = { ...enrichObj, landUsePlan: nextLandUsePlan };
        }
        if (regsRes.status === "fulfilled" && regsRes.value && typeof regsRes.value === "object") {
          (resolvedDoc as any).landUseConfirm = regsRes.value;
        }
        if (nextRoad && nextRoad !== existingRoad) {
          const externalPoiObj = enrichObj.locationPoi ?? enrichObj.externalPoi ?? enrichObj.poi ?? {};
          const baseAddr = String(ssotObj.address || ssotObj.raw_address || (resolvedDoc as any).address || "").trim();
          const roadAddr = String((resolvedDoc as any).roadAddress || ssotObj.road_address || basicFacts.roadAddress || "").trim();
          const canonicalAddr =
            roadAddr && baseAddr && !baseAddr.includes(roadAddr) ? `${baseAddr} (${roadAddr})` : baseAddr || roadAddr;
          const builtLoc = buildBasicLocationRightData({
            twoLineAddress: canonicalAddr || undefined,
            ssot: { ...ssotObj, ...(canonicalAddr ? { address: canonicalAddr } : {}), road_condition: nextRoad },
            building: { address: canonicalAddr || baseAddr, road_address: roadAddr || undefined, road_condition: nextRoad, pnu: pnuForLookup },
            externalPoi: externalPoiObj,
            landmarkPool: enrichObj.landmarkPool ?? null,
            landUsePlan: nextLandUsePlan,
            buildingRegister: enrichObj.buildingRegister ?? null,
            locationFacts: enrichObj.locationFacts ?? null,
            landPriceHistory: enrichObj.landPriceHistory ?? ssotObj.landPriceHistory ?? null,
            apartmentHouseholds: enrichObj.apartmentHouseholds ?? null,
            brokerExtras: (resolvedDoc as any).broker_extras ?? null,
          });
          if (Array.isArray(builtLoc.locationGrades) && builtLoc.locationGrades.length === 4) {
            const prevPptx = ((resolvedDoc as any).pptx_sections || {}) as Record<string, any>;
            const prevLoc = (prevPptx.location || {}) as Record<string, any>;
            const prevRight = (prevLoc.right || {}) as Record<string, any>;
            (resolvedDoc as any).pptx_sections = {
              ...prevPptx,
              location: { ...prevLoc, right: { ...prevRight, locationGrades: builtLoc.locationGrades } },
            };
          }
        }
      }
    } catch {
      // Non-blocking fallback
    }
  }

  // Option A-2: 항상 소유주 연락처·비공개 메모·테스트 카나리를 제거하고,
  // 동까지만 비공개/건물명 비공개/임차상호 비공개 토글이 켜진 항목만 선택적으로 추가 마스킹한다.
  const dp = extractImDisclosurePolicyFromBody(resolvedDoc as Record<string, any>);
  deepScrubBlindImPayloadForPublic(resolvedDoc, buildingId, dp, [wsGuard]);

  return resolvedDoc;
}
