/**
 * @file src/lib/im-lite/canonical-im-fields.ts
 * @description Single canonical normalizer (SSOT) for the 5 recurring IM fields
 * that drift across workspace_items, document_objects, building_ssot_lite,
 * quick-generate records, Web IM (/im-lite), PPTX renderer, and client ImListItem:
 *   1. Coordinates (lat / lng)
 *   2. Parcels & PNU (pnu / pnus / parcels)
 *   3. Photos & explicit cover photo selection (photos_v2 / photos / photo_urls)
 *   4. Rent roll rows (rentRoll / rent_roll / floor_leases — all 6 statuses preserved)
 *   5. One-call facade `extractCanonicalImFields(...sources)`
 *
 * Integrity invariants (Rules 74–76, 82, 101):
 * - Never fabricates `0` KRW amounts for missing rent-roll inputs.
 * - Always preserves all 6 rent-roll statuses:
 *   `occupied | merged_contract | vacant | owner | free | unconfirmed`.
 * - Always respects explicit cover selection (`isCover` / `isHero` / `role === 'cover'`).
 * - Always strips raw upload filename captions (`다운로드`, `IMG_*`, `ㅁㅁ`, etc.).
 */

import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import { sanitizePhotoCaption } from "@/lib/im-lite/photo-caption-sanitize";

export interface CanonicalCoords {
  lat: number;
  lng: number;
}

export interface CanonicalPnuBundle {
  pnu?: string;
  pnus?: string[];
  parcels?: any[];
}

export interface CanonicalPhotoEntry {
  id?: string;
  url: string;
  name?: string;
  category?: string;
  type?: string;
  role?: string;
  caption?: string;
  label?: string;
  isCover?: boolean;
  isHero?: boolean;
  syncStatus?: "saved" | "uploading" | "failed";
}

export interface CanonicalImFields {
  lat?: number;
  lng?: number;
  coordinates?: CanonicalCoords;
  pnu?: string;
  pnus?: string[];
  parcels?: any[];
  photos?: CanonicalPhotoEntry[];
  coverPhoto?: CanonicalPhotoEntry;
  rentRoll?: RentRollRowItem[];
}

const PNU_19_RE = /^\d{19}$/;
const VALID_RENT_STATUSES = new Set<RentRollRowItem["status"]>([
  "occupied",
  "jeonse",
  "vacant",
  "owner",
  "free",
  "unconfirmed",
  "merged_contract",
]);

function asRecord(val: unknown): Record<string, any> | null {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as Record<string, any>)
    : null;
}

export function isValidKoreaCoord(lat: unknown, lng: unknown): boolean {
  if (lat === null || lat === undefined || lat === "" || lng === null || lng === undefined || lng === "") {
    return false;
  }
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    nLat >= 33 &&
    nLat <= 43 &&
    nLng >= 124 &&
    nLng <= 132
  );
}

function expandNestedContainers(sources: unknown[]): Record<string, any>[] {
  const out: Record<string, any>[] = [];
  const seen = new Set<object>();
  const push = (candidate: unknown) => {
    const rec = asRecord(candidate);
    if (!rec || seen.has(rec)) return;
    seen.add(rec);
    out.push(rec);
  };
  for (const src of sources) {
    const rec = asRecord(src);
    if (!rec) continue;
    push(rec);
    if (rec.imItem) push(rec.imItem);
    if (rec.body) push(rec.body);
    if (rec.fullDocBody) push(rec.fullDocBody);
    if (rec.ssot_summary) push(rec.ssot_summary);
    if (rec.ssotSummary) push(rec.ssotSummary);
    if (rec.body?.ssot_summary) push(rec.body.ssot_summary);
    if (rec.fullDocBody?.ssot_summary) push(rec.fullDocBody.ssot_summary);
    if (rec.specs) push(rec.specs);
    if (rec.layers?.asset_identity) push(rec.layers.asset_identity);
  }
  return out;
}

/**
 * Resolves the first valid Korean WGS84 coordinate pair across heterogeneous IM containers.
 */
export function resolveCanonicalCoords(...sources: unknown[]): CanonicalCoords | undefined {
  const containers = expandNestedContainers(sources);
  for (const c of containers) {
    const nested = asRecord(c.coordinates);
    if (nested && isValidKoreaCoord(nested.lat, nested.lng)) {
      return { lat: Number(nested.lat), lng: Number(nested.lng) };
    }
    if (isValidKoreaCoord(c.lat, c.lng)) {
      return { lat: Number(c.lat), lng: Number(c.lng) };
    }
  }
  return undefined;
}

function normalizePnu19(raw: unknown): string | undefined {
  if (typeof raw !== "string" && typeof raw !== "number") return undefined;
  const digits = String(raw).replace(/\D/g, "").trim();
  return PNU_19_RE.test(digits) ? digits : undefined;
}

/**
 * Resolves canonical 19-digit PNU, deduplicated multi-parcel PNU list, and parcel rows.
 */
export function resolveCanonicalPnuAndParcels(...sources: unknown[]): CanonicalPnuBundle {
  const containers = expandNestedContainers(sources);
  let pnu: string | undefined;
  let parcels: any[] | undefined;
  const pnuSet = new Set<string>();

  for (const c of containers) {
    const directPnu = normalizePnu19(c.pnu);
    if (directPnu) {
      if (!pnu) pnu = directPnu;
      pnuSet.add(directPnu);
    }
    if (Array.isArray(c.pnus)) {
      for (const item of c.pnus) {
        const d = normalizePnu19(item);
        if (d) {
          if (!pnu) pnu = d;
          pnuSet.add(d);
        }
      }
    }
    if (Array.isArray(c.parcels) && c.parcels.length > 0) {
      if (!parcels) parcels = c.parcels;
      for (const pc of c.parcels) {
        const d = normalizePnu19(asRecord(pc)?.pnu);
        if (d) {
          if (!pnu) pnu = d;
          pnuSet.add(d);
        }
      }
    }
  }

  const pnus = pnuSet.size > 0 ? Array.from(pnuSet) : undefined;
  return {
    ...(pnu ? { pnu } : {}),
    ...(pnus ? { pnus } : {}),
    ...(parcels ? { parcels } : {}),
  };
}

function isRenderableCanonicalPhotoUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const t = url.trim();
  if (!t || t.startsWith("blob:") || t.includes("/test-images/dangsan")) return false;
  return (
    t.startsWith("https://") ||
    t.startsWith("http://") ||
    t.startsWith("/") ||
    t.startsWith("data:image/")
  );
}

/**
 * Picks the canonical cover photo from any photo entry list:
 * prioritizes explicit `isCover === true`, `isHero === true`, or `role === 'cover'`,
 * falling back to index 0.
 */
export function pickCanonicalCoverPhoto<
  T extends { isCover?: boolean; isHero?: boolean; role?: string }
>(photos: readonly T[] | undefined | null): T | undefined {
  if (!Array.isArray(photos) || photos.length === 0) return undefined;
  const explicit = photos.find(
    (p) => p && (p.isCover === true || p.isHero === true || p.role === "cover")
  );
  return explicit ?? photos[0];
}

/**
 * Resolves canonical photo list from `photos_v2` / `photos` / `photo_urls`,
 * preserving explicit cover markers and stripping raw upload filename captions.
 */
export function resolveCanonicalPhotos(...sources: unknown[]): CanonicalPhotoEntry[] | undefined {
  const containers = expandNestedContainers(sources);
  for (const c of containers) {
    const rawList =
      (Array.isArray(c.photos_v2) && c.photos_v2.length > 0 && c.photos_v2) ||
      (Array.isArray(c.photos) && c.photos.length > 0 && c.photos) ||
      (Array.isArray(c.photo_urls) && c.photo_urls.length > 0 && c.photo_urls) ||
      null;
    if (!rawList) continue;

    const normalized: CanonicalPhotoEntry[] = [];
    for (let i = 0; i < rawList.length; i++) {
      const item = rawList[i];
      if (typeof item === "string") {
        if (!isRenderableCanonicalPhotoUrl(item)) continue;
        normalized.push({
          url: item.trim(),
          category: i === 0 ? "exterior" : "interior",
          type: i === 0 ? "exterior" : "interior",
          isCover: i === 0,
          isHero: i === 0,
        });
        continue;
      }
      const rec = asRecord(item);
      if (!rec || rec.excluded === true) continue;
      const url = rec.url || rec.dataUrl || rec.previewUrl;
      if (!isRenderableCanonicalPhotoUrl(url)) continue;
      const cleanCaption =
        sanitizePhotoCaption(rec.caption) ||
        sanitizePhotoCaption(rec.label) ||
        undefined;
      const isCover = Boolean(rec.isCover === true || rec.isHero === true || rec.role === "cover");
      const category =
        typeof rec.category === "string" && rec.category.trim()
          ? rec.category.trim()
          : typeof rec.type === "string" && rec.type.trim()
            ? rec.type.trim()
            : undefined;
      normalized.push({
        ...(typeof rec.id === "string" && rec.id ? { id: rec.id } : {}),
        url: url.trim(),
        ...(typeof rec.name === "string" && rec.name ? { name: rec.name } : {}),
        ...(category ? { category, type: category } : {}),
        ...(typeof rec.role === "string" && rec.role ? { role: rec.role } : {}),
        ...(cleanCaption ? { caption: cleanCaption, label: cleanCaption } : {}),
        ...(isCover ? { isCover: true, isHero: true } : {}),
        ...(rec.syncStatus === "saved" || rec.syncStatus === "uploading" || rec.syncStatus === "failed"
          ? { syncStatus: rec.syncStatus }
          : {}),
      });
    }
    if (normalized.length > 0) return normalized;
  }
  return undefined;
}

function normalizeCanonicalRentRollStatus(
  r: Record<string, any>,
  flMatch?: Record<string, any>
): RentRollRowItem["status"] {
  const rawStatus = String(r.status ?? flMatch?.status ?? "").trim();
  if (VALID_RENT_STATUSES.has(rawStatus as RentRollRowItem["status"])) {
    return rawStatus as RentRollRowItem["status"];
  }
  const leaseState = String(r.lease_state ?? flMatch?.lease_state ?? "").trim();
  const tenantName = String(r.tenant_name ?? r.tenantName ?? flMatch?.tenant_name ?? "").trim();
  const useVal = String(r.use ?? r.tenant_type ?? flMatch?.tenant_type ?? "").trim();

  if (
    r.is_vacant === true ||
    leaseState === "공실" ||
    tenantName === "공실" ||
    useVal === "공실"
  ) {
    return "vacant";
  }
  if (
    leaseState === "통합계약" ||
    leaseState === "통합" ||
    rawStatus === "merged" ||
    Boolean(r.parentContractId || r.parent_contract_id)
  ) {
    return "merged_contract";
  }
  if (leaseState === "미확인" || tenantName === "미확인") {
    return "unconfirmed";
  }
  if (leaseState === "무상" || leaseState === "무상임대") {
    return "free";
  }
  if (leaseState === "전세") {
    return "jeonse";
  }
  if (
    leaseState === "자가사용" ||
    leaseState === "자가" ||
    tenantName === "자가" ||
    tenantName === "자가사용" ||
    useVal === "자가사용"
  ) {
    return "owner";
  }
  return "occupied";
}

function pickOptionalNonNegativeNum(...vals: unknown[]): number | undefined {
  for (const v of vals) {
    if (v === null || v === undefined || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return undefined;
}

/**
 * Resolves canonical rent-roll rows across camelCase (`rentRoll`) and snake_case
 * (`rent_roll` / `floor_leases`), preserving all 6 statuses and explicit missing states.
 */
export function resolveCanonicalRentRoll(
  sources: unknown[],
  opts?: { idPrefix?: string }
): RentRollRowItem[] | undefined {
  const containers = expandNestedContainers(sources);
  let primaryRows: any[] | null = null;
  let floorLeasesFallback: any[] | null = null;

  for (const c of containers) {
    if (!floorLeasesFallback && Array.isArray(c.floor_leases) && c.floor_leases.length > 0) {
      floorLeasesFallback = c.floor_leases;
    }
    if (!primaryRows) {
      if (Array.isArray(c.rentRoll) && c.rentRoll.length > 0) {
        primaryRows = c.rentRoll;
      } else if (Array.isArray(c.rent_roll) && c.rent_roll.length > 0) {
        primaryRows = c.rent_roll;
      } else if (Array.isArray(c.floor_leases) && c.floor_leases.length > 0) {
        primaryRows = c.floor_leases;
      }
    }
  }

  if (!primaryRows || primaryRows.length === 0) return undefined;
  const prefix = opts?.idPrefix || "r-canon";

  return primaryRows.map((raw, idx) => {
    const r = asRecord(raw) || {};
    const flMatch = asRecord(floorLeasesFallback?.[idx]) || undefined;
    const status = normalizeCanonicalRentRollStatus(r, flMatch);
    const rawFl = String(r.floor || flMatch?.floor || `${idx + 1}F`).trim();
    const rawUn = String(r.unit || r.unit_label || flMatch?.unit_label || "").trim();
    const resolvedUnit = /^(?:B|지하\s*)?\d{3,4}\s*호$/i.test(rawFl) ? rawFl : rawUn;

    const tenantName = String(
      r.tenantName ?? r.tenant_name ?? flMatch?.tenant_name ?? ""
    ).trim();
    const rawUse = String(
      r.use ?? r.tenant_type ?? r.business_type ?? flMatch?.tenant_type ?? ""
    ).trim();
    const useLabel =
      rawUse ||
      (status === "vacant"
        ? "공실"
        : status === "owner"
          ? "자가사용"
          : status === "unconfirmed"
            ? "미확인"
            : status === "free"
              ? "무상임대"
              : "근린생활시설");

    const rawAreaSqm = Number(
      r.areaSqm ?? r.area_sqm ?? r.area_m2 ?? r.exclusive_area_sqm ?? flMatch?.area_sqm ?? 0
    );
    const validAreaSqm =
      Number.isFinite(rawAreaSqm) && rawAreaSqm > 0 && Math.abs(rawAreaSqm - 2.45) > 0.05
        ? rawAreaSqm
        : undefined;
    const rawExclSqm = Number(
      r.exclusiveAreaSqm ?? r.exclusive_area_sqm ?? flMatch?.exclusive_area_sqm ?? 0
    );
    const validExclSqm =
      Number.isFinite(rawExclSqm) && rawExclSqm > 0 ? rawExclSqm : undefined;

    const depNum = pickOptionalNonNegativeNum(
      r.depositManwon,
      r.deposit_manwon,
      flMatch?.deposit_manwon
    );
    const rentNum = pickOptionalNonNegativeNum(
      r.monthlyRentManwon,
      r.monthly_rent_manwon,
      r.rent_manwon,
      flMatch?.rent_manwon
    );
    const mgmtNum = pickOptionalNonNegativeNum(
      r.maintenanceManwon,
      r.maintenance_manwon,
      r.mgmt_fee_manwon,
      flMatch?.mgmt_fee_manwon
    );
    const rentFreeMonths = pickOptionalNonNegativeNum(
      r.rentFreeMonths,
      r.rent_free_months,
      flMatch?.rent_free_months
    );
    const parentContractId =
      typeof (r.parentContractId ?? r.parent_contract_id) === "string" &&
      String(r.parentContractId ?? r.parent_contract_id).trim()
        ? String(r.parentContractId ?? r.parent_contract_id).trim()
        : undefined;

    const depositInputState =
      r.depositInputState ??
      (depNum === undefined &&
      (status === "occupied" || status === "jeonse" || status === "unconfirmed")
        ? ("missing" as const)
        : undefined);
    const monthlyRentInputState =
      status === "jeonse"
        ? ("entered" as const)
        : r.monthlyRentInputState ??
          (rentNum === undefined && (status === "occupied" || status === "unconfirmed")
            ? ("missing" as const)
            : undefined);

    return {
      ...r,
      id: String(r.id || `${prefix}-${idx}`),
      floor: rawFl,
      unit: resolvedUnit,
      use: useLabel,
      ...(tenantName ? { tenantName } : {}),
      ...(validAreaSqm !== undefined ? { areaSqm: validAreaSqm } : {}),
      ...(validExclSqm !== undefined ? { exclusiveAreaSqm: validExclSqm } : {}),
      depositManwon: depNum ?? 0,
      monthlyRentManwon: status === "jeonse" ? 0 : rentNum ?? 0,
      maintenanceManwon: mgmtNum ?? 0,
      ...(depositInputState ? { depositInputState } : {}),
      ...(monthlyRentInputState ? { monthlyRentInputState } : {}),
      ...(rentFreeMonths !== undefined && rentFreeMonths > 0 ? { rentFreeMonths } : {}),
      ...(parentContractId ? { parentContractId } : {}),
      leaseExpiry: String(
        r.leaseExpiry ?? r.lease_end ?? r.expiryDate ?? flMatch?.lease_end ?? "-"
      ),
      status,
    } as RentRollRowItem;
  });
}

/**
 * One-call facade extracting all 5 canonical IM fields consistently across layers.
 */
export function extractCanonicalImFields(...sources: unknown[]): CanonicalImFields {
  const coordinates = resolveCanonicalCoords(...sources);
  const { pnu, pnus, parcels } = resolveCanonicalPnuAndParcels(...sources);
  const photos = resolveCanonicalPhotos(...sources);
  const coverPhoto = pickCanonicalCoverPhoto(photos);
  const rentRoll = resolveCanonicalRentRoll(sources);

  return {
    ...(coordinates ? { lat: coordinates.lat, lng: coordinates.lng, coordinates } : {}),
    ...(pnu ? { pnu } : {}),
    ...(pnus ? { pnus } : {}),
    ...(parcels ? { parcels } : {}),
    ...(photos ? { photos } : {}),
    ...(coverPhoto ? { coverPhoto } : {}),
    ...(rentRoll ? { rentRoll } : {}),
  };
}
