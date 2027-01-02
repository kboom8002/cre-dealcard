/**
 * @module public-projection/deal-card
 * @description P0-SEC (SEC-5) — explicit allowlisted public DTO for /dc/[id].
 *
 * The public deal-card page used to compute full attrs (buildAttrsFromSsotLite: address,
 * rawInput, rentRoll, floorLeases, pnu, ...) and hand them to the client component
 * PostureWidget, which serialised everything into the RSC payload.
 *
 * `toPublicDealCard()` is now the ONLY thing the page renders from. It:
 *   1. derives banded/teaser values server-side,
 *   2. copies only the fields the public UI actually reads into a fresh object,
 *   3. masks any exact address / tenant-name needle that slipped into free text,
 *   4. validates the result with a `.strict()` zod schema (unknown keys → throw).
 *
 * Never add raw_input, raw_address, exact jibun, PNU, tenant names, unit rents or
 * rent-roll rows to this schema.
 */
import { z } from 'zod';
import { buildAttrsFromSsotLite } from '@/lib/ssot-adapter';
import { projectToTeaser } from '@/domain/deal/teaser/teaser-projector';
import { parseLegacyBand } from '@/lib/deal-card/price-band';
import { buildDeal3TierSpecs } from '@/lib/deal-card/field-strength-tags';
import { sanitizeStatutoryField } from '@/lib/legal/broker-statutory-disclosure';
import {
  bandExactAreaTokensInPublicPoint,
  bandExistingAreaLabel,
  formatPublicBlindAreaBand,
  resolvePublicDealCardArea,
  resolvePublicDealCardRegion,
} from '@/lib/deal-card/readiness';

// ── Schema ──────────────────────────────────────────────────────────────────

const TileSchema = z.object({
  emoji: z.string(),
  label: z.string(),
  value: z.string(),
}).strict();

const SpecRowSchema = z.object({
  label: z.string(),
  value: z.string(),
}).strict();

const SliderAxisSchema = z.object({
  label: z.string(),
  min: z.number(),
  max: z.number(),
  step: z.number(),
  unit: z.string(),
}).strict();

/** Minimal numeric inputs for the posture calculators (PostureWidget + sub-widgets). */
export const PublicPostureWidgetInputSchema = z.object({
  posture: z.string(),
  assetType: z.string(),
  /** Asking price in 억원, rounded to 0.1억 (calculator default only). */
  askingPriceEok: z.number().nullable(),
  /** Aggregate annual rent in 억원, rounded to 0.1억 (never per-unit). */
  annualRentEok: z.number().nullable(),
  totalFloorAreaPyung: z.number().nullable(),
  landAreaPyung: z.number().nullable(),
  roomCount: z.number().nullable(),
  averageDailyRateManwon: z.number().nullable(),
  occupancyRatePct: z.number().nullable(),
  gopMarginPct: z.number().nullable(),
  pricePerPyung: z.number().nullable(),
  comparableAvgPricePerPyung: z.number().nullable(),
  sliderAxis2: SliderAxisSchema.nullable(),
}).strict();

export type PublicPostureWidgetInput = z.infer<typeof PublicPostureWidgetInputSchema>;

export const PublicDealCardSchema = z.object({
  id: z.string(),
  teaserConfigId: z.string(),
  hasMinimalData: z.boolean(),
  og: z.object({
    title: z.string(),
    description: z.string(),
  }).strict(),
  hero: z.object({
    archetype: z.string().nullable(),
    regionLabel: z.string(),
    title: z.string(),
    hookCopy: z.string(),
    posture: z.string(),
    postureLabel: z.string(),
    postureHeroTiles: z.array(TileSchema),
    bandedPrice: z.string(),
    bandedCapRate: z.string(),
    bandedArea: z.string(),
    bandedLandArea: z.string().nullable().optional(),
    vacancyLabel: z.string().nullable(),
    urgencyTag: z.enum(['urgent', 'reviewing', 'flexible']).nullable(),
  }).strict(),
  dealPoints: z.array(z.string()),
  pointProvenance: z.array(z.enum(['public', 'broker', 'ai'])),
  /** Tier-3 중대 거래 조건 1줄 안내 (있을 때만 정적 안내문 1줄을 치환 노출) */
  dealNote: z.string().nullable().optional(),
  threeTierSpecs: z.object({
    commonSpecs: z.array(SpecRowSchema),
    buildingSpecs: z.array(SpecRowSchema),
    purposeSpecs: z.array(SpecRowSchema),
  }).strict(),
  postureWidget: PublicPostureWidgetInputSchema,
  broker: z.object({
    displayName: z.string(),
    phone: z.string().nullable(),
    slug: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    specialty: z.string().nullable(),
    officeName: z.string().nullable(),
    officeAddress: z.string().nullable(),
    officeRegNumber: z.string().nullable(),
    representativeName: z.string().nullable(),
    responseGuaranteeHours: z.number().nullable(),
    closedDeals: z.number().nullable(),
    isLicensed: z.boolean(),
  }).strict(),
  cta: z.object({
    requireNda: z.boolean(),
    hasImDoc: z.boolean(),
    isPptxApproved: z.boolean(),
    pptxDownloadUrl: z.string(),
  }).strict(),
  policy: z.object({
    candidateCount: z.number(),
    kThreshold: z.number(),
    passed: z.boolean(),
  }).strict(),
}).strict();

export type PublicDealCard = z.infer<typeof PublicDealCardSchema>;

// ── Input ───────────────────────────────────────────────────────────────────

export interface PublicDealCardBrokerInput {
  display_name?: string | null;
  displayName?: string | null;
  phone?: string | null;
  slug?: string | null;
  avatar_url?: string | null;
  specialty?: string | null;
  company?: string | null;
  office_name?: string | null;
  officeName?: string | null;
  office_address?: string | null;
  officeAddress?: string | null;
  office_reg_number?: string | null;
  registration_no?: string | null;
  officeRegNumber?: string | null;
  registrationNo?: string | null;
  representative_name?: string | null;
  representativeName?: string | null;
  response_guarantee_hours?: number | null;
  closed_deals?: number | null;
  is_licensed?: boolean | null;
}

export interface ToPublicDealCardInput {
  id: string;
  /** readWithMigration().data — may be `{}` when the building is not found. */
  building: Record<string, any> | null | undefined;
  signalCard: {
    title?: string | null;
    area_signal?: string | null;
    asset_type?: string | null;
    price_band?: string | null;
    body?: unknown;
  } | null | undefined;
  teaserDoc: { body?: unknown } | null | undefined;
  brokerProfile: PublicDealCardBrokerInput | null | undefined;
  hasImDoc: boolean;
  isPptxApproved: boolean;
  pptxDownloadUrl: string;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const positiveOrNull = (v: unknown): number | null => {
  const n = numOrNull(v);
  return n !== null && n > 0 ? n : null;
};
const round1 = (n: number): number => Math.round(n * 10) / 10;
const asRecord = (v: unknown): Record<string, any> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {};

/**
 * Collects exact-location / tenant-identity strings from the raw building row so that any
 * accidental copy inside free text (AI teaser copy, hook copy, deal points) can be masked.
 */
export function collectSensitiveNeedles(
  building: Record<string, any> | null | undefined,
  explicitPublicRegion?: string,
): string[] {
  if (!building) return [];
  const attrs = asRecord(building.attrs);
  const layers = asRecord(building.layers ?? attrs.layers);
  const location = asRecord(layers.location);
  const assetIdentity = asRecord(layers.asset_identity);
  const needles = new Set<string>();

  const publicArea = str(explicitPublicRegion || building.area_signal || attrs.areaSignal || '').trim();
  const publicAsset = str(building.asset_type || building.main_usage || attrs.assetType || '').trim();
  const genericCombo = `${publicArea} ${publicAsset}`.trim();
  const isSafePublicRegionLabel = (candidate: string): boolean => {
    if (!candidate) return false;
    if (/\d{1,5}-\d{1,5}|\d{1,5}번지/.test(candidate)) return false;
    return (
      candidate === publicArea ||
      candidate === publicAsset ||
      candidate === genericCombo ||
      candidate === `${genericCombo} 매각`
    );
  };

  const addAddress = (v: unknown) => {
    if (typeof v !== 'string') return;
    const t = v.trim();
    if (t.length >= 6 && !isSafePublicRegionLabel(t)) needles.add(t);
    // Exact jibun / building-number tokens such as "117-3번지", "117-3", "12번지"
    for (const m of t.matchAll(/\d{1,5}-\d{1,5}(?:번지)?|\d{1,5}번지/g)) needles.add(m[0]);
    // Road-name + building-number patterns (e.g. "테헤란로 152", "도산대로45길 18")
    for (const m of t.matchAll(/[가-힣0-9]+(?:대로|로|길)\s*(?:\d+(?:번)?길\s*)?\d+(?:-\d+)?/g)) needles.add(m[0].trim());
    // Dong + parcel number patterns (e.g. "역삼동 823", "역삼동 147-8")
    for (const m of t.matchAll(/[가-힣0-9]+(?:동|읍|면|가|리)\s+\d+(?:-\d+)?/g)) needles.add(m[0].trim());
    // Proper building names embedded in the address (e.g. "호산당빌딩", "OO타워")
    for (const m of t.matchAll(/[^\s,()]{2,}(?:빌딩|타워|센터|플라자|프라자|오피스텔|스퀘어|펠리스|팰리스|캐슬|빌라|맨션|하우스)/g)) needles.add(m[0]);
  };
  addAddress(building.raw_address);
  addAddress(building.address);
  addAddress(building.road_address);
  addAddress(building.jibun_address);
  addAddress(building.exactAddress);
  addAddress(building.exact_address);
  addAddress(attrs.address);
  addAddress(attrs.rawAddress);
  addAddress(attrs.raw_address);
  addAddress(attrs.roadAddress);
  addAddress(attrs.jibunAddress);
  addAddress(attrs.exactAddress);
  addAddress(attrs.exact_address);
  if (typeof building.pnu === 'string' && building.pnu.trim().length >= 10) needles.add(building.pnu.trim());
  if (typeof attrs.pnu === 'string' && attrs.pnu.trim().length >= 10) needles.add(attrs.pnu.trim());
  addAddress(location.raw_address);
  addAddress(location.exact_address);
  addAddress(location.address);
  addAddress(location.road_address);
  addAddress(location.jibun_address);
  addAddress(assetIdentity.address);
  addAddress(assetIdentity.raw_address);
  addAddress(assetIdentity.road_address);
  addAddress(assetIdentity.jibun_address);

  const addName = (v: unknown) => {
    if (typeof v !== 'string') return;
    const t = v.trim();
    if (
      t.length >= 3 &&
      t !== publicArea &&
      t !== publicAsset &&
      t !== genericCombo &&
      t !== `${genericCombo} 매각`
    ) {
      needles.add(t);
    }
  };
  const register = asRecord(layers.building_register);
  addName(building.building_name);
  addName(attrs.buildingName);
  addName(attrs.building_name);
  addName(register.building_name);
  addName(register.bld_nm);

  const addTenant = addName;
  const leaseSummary = asRecord(building.lease_summary ?? attrs.leaseSummary ?? attrs.lease_summary);
  const tenantLists: unknown[] = [leaseSummary.tenants, layers.rent_roll, attrs.rentRoll, attrs.floorLeases];
  for (const list of tenantLists) {
    if (!Array.isArray(list)) continue;
    for (const row of list) {
      const r = asRecord(row);
      addTenant(r.tenant_name);
      addTenant(r.tenantName);
      addTenant(r.name);
      addTenant(r.임차인);
      addTenant(r.상호);
    }
  }
  // Longest first so overlapping needles are fully masked.
  return Array.from(needles).sort((a, b) => b.length - a.length);
}

export function maskNeedles(text: string, needles: readonly string[]): string {
  let out = text;
  for (const n of needles) {
    if (n && out.includes(n)) out = out.split(n).join('●●●');
  }
  return out;
}

// ── Projection ──────────────────────────────────────────────────────────────

/**
 * Builds the public deal-card DTO. Pure (no I/O); throws if the result would contain
 * keys outside the allowlist.
 */
export function toPublicDealCard(input: ToPublicDealCardInput): PublicDealCard {
  const { id, building, signalCard, teaserDoc, brokerProfile } = input;

  // NOTE: readWithMigration returns `{}` for unknown ids, so this `||` fallback only applies
  // to null/undefined — identical to the previous page behaviour.
  const safeBuilding: Record<string, any> = building || {
    id,
    area_signal: signalCard?.area_signal || '비공개 권역',
    asset_type: signalCard?.asset_type || '근린생활시설',
    price_band: signalCard?.price_band || '가격 협의',
  };

  const body = asRecord(signalCard?.body);
  const imBody = asRecord(teaserDoc?.body);
  const layersCard4 = asRecord(asRecord(safeBuilding.layers).card4);
  const bodyCard4 = asRecord(imBody.card4);
  const card4 =
    Number(layersCard4.card4_version || 0) >= Number(bodyCard4.card4_version || 0) &&
    Object.keys(layersCard4).length > 0
      ? { ...bodyCard4, ...layersCard4 }
      : { ...layersCard4, ...bodyCard4 };

  // Server-only intermediate values — NEVER returned.
  const rawAttrs = buildAttrsFromSsotLite(safeBuilding);
  const card4Disclosure =
    card4.disclosurePolicy && typeof card4.disclosurePolicy === 'object'
      ? (card4.disclosurePolicy as { regionLevel?: 'dong' | 'gu'; areaMode?: 'exact' | 'band' | 'hidden' })
      : undefined;
  const rawAreaSignal =
    rawAttrs.areaSignal ||
    signalCard?.area_signal ||
    safeBuilding.area_signal ||
    strOrNull(card4.region) ||
    strOrNull(imBody.region_display);
  const projectedAttrsAreaSignal =
    card4Disclosure?.regionLevel === 'gu' && typeof rawAreaSignal === 'string'
      ? resolvePublicDealCardRegion({
          region: rawAreaSignal,
          disclosurePolicy: card4Disclosure,
        }) || rawAreaSignal
      : rawAreaSignal;
  const card4Posture = strOrNull(card4.posture);
  const mappedInvestmentPosture =
    card4Posture === 'value_add'
      ? 'development'
      : card4Posture || strOrNull(imBody.investmentPosture) || strOrNull(rawAttrs.investmentPosture);
  const attrs: Record<string, unknown> = {
    ...rawAttrs,
    ...(mappedInvestmentPosture ? { investmentPosture: mappedInvestmentPosture } : {}),
    areaSignal: projectedAttrsAreaSignal,
    priceBand:
      rawAttrs.priceBand ||
      signalCard?.price_band ||
      safeBuilding.price_band ||
      strOrNull(card4.priceBand) ||
      strOrNull(imBody.price_band),
    assetType:
      rawAttrs.assetType ||
      signalCard?.asset_type ||
      safeBuilding.asset_type ||
      strOrNull(card4.use),
  };
  const teaserView = projectToTeaser(attrs);

  const needles = collectSensitiveNeedles(building ?? null, str(card4.region));
  const clean = (s: string) => maskNeedles(s, needles);
  const baseRegionLabelForCopy = clean(str(card4.region) || str(teaserView.region) || str(safeBuilding.area_signal));
  const resolvedRegionLabelForCopy = card4Disclosure?.regionLevel
    ? resolvePublicDealCardRegion({
        region: baseRegionLabelForCopy,
        disclosurePolicy: card4Disclosure,
      }) || baseRegionLabelForCopy
    : baseRegionLabelForCopy;

  const hasMinimalData = !!(
    attrs.areaSignal ||
    attrs.priceBand ||
    attrs.assetType ||
    teaserDoc ||
    card4.region ||
    card4.priceBand
  );

  // ── OG (mirrors previous generateMetadata, with card4 SSoT priority) ──
  const card4Headline =
    resolvedRegionLabelForCopy || card4.use || card4.priceBand
      ? `${str(resolvedRegionLabelForCopy || '서울시')} ${str(card4.use || safeBuilding.asset_type || '근린생활시설')} ${str(card4.priceBand || safeBuilding.price_band || '')}`.trim()
      : '';
  const ogTitle = str(card4.headline)
    || str(imBody.card4Headline)
    || str(imBody.kakaoOgTitle)
    || str(imBody.ogTitle)
    || str(signalCard?.title)
    || card4Headline
    || `${resolvedRegionLabelForCopy || '상업용 부동산'} ${safeBuilding.asset_type || '매물'} 매각`;
  const rawArea = resolvedRegionLabelForCopy || '서울 주요';
  const areaFormatted = rawArea.endsWith('권역') ? rawArea : rawArea.endsWith('권') ? `${rawArea}역` : `${rawArea} 권역`;
  const card4PointsList = Array.isArray(card4.points)
    ? card4.points.filter((p: unknown): p is string => typeof p === 'string' && p.length > 0)
    : [];
  const imCard4PointsList = Array.isArray(imBody.card4Points)
    ? imBody.card4Points.filter((p: unknown): p is string => typeof p === 'string' && p.length > 0)
    : [];
  const shouldBandAreaPoints = card4Disclosure?.areaMode !== 'exact';
  const fallbackPointAreaKind: '연면적' | '토지' =
    str(card4.posture || body.investmentPosture || imBody.investmentPosture).toLowerCase() === 'value_add'
      ? '토지'
      : '연면적';
  const resolvedCard4Points = (card4PointsList.length > 0 ? card4PointsList : imCard4PointsList).map(
    (p: string) =>
      shouldBandAreaPoints ? bandExactAreaTokensInPublicPoint(p, fallbackPointAreaKind) : p,
  );
  const resolvedDealNote = (() => {
    const rawNote = (
      str((card4 as Record<string, unknown>).dealNote) ||
      str(asRecord(body.card4).dealNote)
    ).trim();
    if (!rawNote) return null;
    const cleanedNote = clean(rawNote).slice(0, 40).trim();
    return cleanedNote || null;
  })();
  const ogPointsWithNote =
    resolvedDealNote &&
    !resolvedCard4Points.some((p) =>
      p.replace(/\s+/g, '').includes(resolvedDealNote.replace(/^참고:\s*/, '').replace(/\s+/g, '')),
    )
      ? [...resolvedCard4Points, resolvedDealNote]
      : resolvedCard4Points;
  const ogDescription = (ogPointsWithNote.length > 0 ? ogPointsWithNote.join(' · ') : '')
    || str(imBody.kakaoOgDescription)
    || str(imBody.ogDescription)
    || str(body.shortSummary)
    || `${areaFormatted} 블라인드 매각 딜카드`;

  // ── Hero ──
  const dealTitle =
    str(card4.headline) ||
    str(imBody.card4Headline) ||
    str(imBody.title) ||
    str(body.title) ||
    str(signalCard?.title) ||
    card4Headline ||
    '';
  const rawHookCopy = str(imBody.hookCopy) || str(body.hookCopy) || teaserView.hookCopy
    || `${resolvedRegionLabelForCopy || '비공개 권역'} ${str(card4.use) || safeBuilding.asset_type || '빌딩'} 매각`;
  const hideExactAreaInPublic =
    card4Disclosure?.areaMode === 'hidden' || card4Disclosure?.areaMode === 'band';
  const hookCopy =
    hideExactAreaInPublic && /\d+(?:\.\d+)?\s*평(?!\s*(?:이상|미만|대))/.test(rawHookCopy)
      ? `${resolvedRegionLabelForCopy || '비공개 권역'} ${str(card4.use) || safeBuilding.asset_type || '빌딩'} 매각`
      : rawHookCopy;
  const posture = mappedInvestmentPosture || teaserView.posture || 'income';
  const postureLabel = teaserView.postureLabel || '임대수익형';
  const urgencyRaw = teaserView.urgencyTag || body.urgencyTag;
  const urgencyTag = urgencyRaw === 'urgent' || urgencyRaw === 'reviewing' || urgencyRaw === 'flexible' ? urgencyRaw : null;

  const rawDealPoints = card4PointsList.length > 0
    ? card4PointsList
    : imCard4PointsList.length > 0
    ? imCard4PointsList
    : Array.isArray(imBody.dealPoints) && imBody.dealPoints.length > 0
    ? imBody.dealPoints
    : Array.isArray(imBody.key_points)
    ? imBody.key_points
    : [];
  const dealPoints = rawDealPoints
    .filter((p: unknown): p is string => typeof p === 'string' && p.length > 0)
    .map(clean)
    .map((p: string) =>
      shouldBandAreaPoints ? bandExactAreaTokensInPublicPoint(p, fallbackPointAreaKind) : p,
    );
  const rawProvPoints = Array.isArray(asRecord(card4.provenance).points)
    ? (asRecord(card4.provenance).points as unknown[])
    : [];
  const pointProvenance: Array<'public' | 'broker' | 'ai'> = dealPoints.map((_, idx) => {
    const pv = rawProvPoints[idx];
    if (pv === 'public' || pv === 'broker' || pv === 'ai') return pv;
    return 'broker';
  });

  // ── Posture widget inputs (minimal, derived numbers only) ──
  const parsedBand = parseLegacyBand(
    str(card4.priceBand) ||
      str(signalCard?.price_band) ||
      str(safeBuilding.price_band) ||
      str(teaserView.bandedPrice),
  );
  const bandedMidKrw =
    parsedBand.minKrw > 0 && parsedBand.maxKrw > 0
      ? (parsedBand.minKrw + parsedBand.maxKrw) / 2
      : parsedBand.maxKrw > 0
      ? parsedBand.maxKrw
      : parsedBand.minKrw > 0
      ? parsedBand.minKrw
      : null;
  const monthlyRentKrw = positiveOrNull(attrs.monthlyRentKrw);
  const spec = asRecord(attrs.hospitalitySpec);
  const slider = teaserView.sliderAxis2;

  const postureWidget: PublicPostureWidgetInput = {
    posture,
    assetType: str(attrs.assetType) || str(attrs.asset_type),
    askingPriceEok: bandedMidKrw !== null ? positiveOrNull(round1(bandedMidKrw / 100_000_000)) : null,
    annualRentEok: monthlyRentKrw !== null ? positiveOrNull(round1((monthlyRentKrw * 12) / 100_000_000)) : null,
    totalFloorAreaPyung: hideExactAreaInPublic ? null : positiveOrNull(attrs.totalFloorAreaPyung),
    landAreaPyung: hideExactAreaInPublic ? null : positiveOrNull(attrs.landAreaPyung),
    roomCount: positiveOrNull(spec.totalRoomCount ?? attrs.roomCount),
    averageDailyRateManwon: positiveOrNull(spec.averageDailyRate),
    occupancyRatePct: positiveOrNull(spec.occupancyRate),
    gopMarginPct: positiveOrNull(spec.gopMargin),
    pricePerPyung: hideExactAreaInPublic ? null : positiveOrNull(attrs.pricePerPyung),
    comparableAvgPricePerPyung: hideExactAreaInPublic ? null : positiveOrNull(attrs.comparableAvgPricePerPyung),
    sliderAxis2: slider
      ? { label: str(slider.label), min: Number(slider.min), max: Number(slider.max), step: Number(slider.step), unit: str(slider.unit) }
      : null,
  };

  const disclosure = asRecord(safeBuilding.disclosure);
  const pickBrokerStatutory = (
    kind: 'name' | 'regNo' | 'officeName' | 'address' | 'phone',
    ...candidates: Array<string | null | undefined>
  ): string | null => {
    for (const candidate of candidates) {
      const sanitized = sanitizeStatutoryField(candidate, kind);
      if (sanitized) return sanitized;
    }
    return null;
  };

  const sanitizedDisplayName = pickBrokerStatutory(
    'name',
    brokerProfile?.display_name,
    brokerProfile?.displayName,
  );
  const sanitizedOfficeName = pickBrokerStatutory(
    'officeName',
    brokerProfile?.company,
    brokerProfile?.office_name,
    brokerProfile?.officeName,
  );
  const sanitizedOfficeAddress = pickBrokerStatutory(
    'address',
    brokerProfile?.office_address,
    brokerProfile?.officeAddress,
  );
  const sanitizedOfficeRegNumber = pickBrokerStatutory(
    'regNo',
    brokerProfile?.office_reg_number,
    brokerProfile?.registration_no,
    brokerProfile?.officeRegNumber,
    brokerProfile?.registrationNo,
  );
  const sanitizedRepresentativeName = pickBrokerStatutory(
    'name',
    brokerProfile?.representative_name,
    brokerProfile?.representativeName,
  );
  const sanitizedPhone = pickBrokerStatutory('phone', brokerProfile?.phone);

  const normalizedCard4Posture: 'income' | 'owner_occupied' | 'value_add' =
    posture === 'owner_occupied' || posture === 'owner_occupier'
      ? 'owner_occupied'
      : posture === 'development' || posture === 'value_add'
        ? 'value_add'
        : 'income';

  const resolvedBandedPrice = str(card4.priceBand) || str(teaserView.bandedPrice) || '가격 협의';
  const rawLandSqm = positiveOrNull(safeBuilding.land_area_sqm ?? attrs.landAreaSqm ?? attrs.land_area_sqm);
  const rawLandPyung =
    positiveOrNull(attrs.landAreaPyung) ??
    (rawLandSqm !== null ? Math.round(rawLandSqm * 0.3025) : null);
  const rawGfaSqm = positiveOrNull(
    safeBuilding.total_area_sqm ?? attrs.totalFloorAreaSqm ?? attrs.total_area_sqm,
  );
  const rawGfaPyung =
    positiveOrNull(attrs.totalFloorAreaPyung) ??
    (rawGfaSqm !== null ? Math.round(rawGfaSqm * 0.3025) : null);

  const landAreaDisplay =
    rawLandPyung !== null && rawLandPyung > 0
      ? rawLandSqm !== null && rawLandSqm > 0
        ? `약 ${Math.round(rawLandSqm).toLocaleString()}㎡ (${Math.round(rawLandPyung).toLocaleString()}평)`
        : `약 ${Math.round(rawLandPyung).toLocaleString()}평`
      : null;
  const gfaAreaDisplay =
    rawGfaPyung !== null && rawGfaPyung > 0
      ? rawGfaSqm !== null && rawGfaSqm > 0
        ? `약 ${Math.round(rawGfaSqm).toLocaleString()}㎡ (${Math.round(rawGfaPyung).toLocaleString()}평)`
        : `약 ${Math.round(rawGfaPyung).toLocaleString()}평`
      : null;

  const rawZoning = clean(
    str(safeBuilding.zoning) || str(attrs.zoning) || str(imBody.zoning) || '',
  ).trim();
  const rawCompletion = str(
    safeBuilding.completion_date ?? attrs.completionDate ?? attrs.completion_date ?? '',
  ).trim();
  const completionYearMatch = rawCompletion.match(/(19\d{2}|20\d{2})/);
  const completionDisplay = completionYearMatch ? `${completionYearMatch[1]}년` : null;

  const grndFloors = positiveOrNull(
    safeBuilding.ground_floors ?? attrs.groundFloors ?? attrs.grnd_flr_cnt,
  );
  const bsmtFloors = positiveOrNull(
    safeBuilding.basement_floors ?? attrs.basementFloors ?? attrs.ugrnd_flr_cnt,
  );
  const isVerifiedBuilding = Boolean(safeBuilding.is_verified);
  const missingSpecFallback = isVerifiedBuilding ? '상세 제안서 확인' : '공부·세부자료 확인 중';

  const floorsDisplay =
    grndFloors !== null
      ? bsmtFloors !== null && bsmtFloors > 0
        ? `지하 ${Math.round(bsmtFloors)}층 / 지상 ${Math.round(grndFloors)}층`
        : `지상 ${Math.round(grndFloors)}층`
      : strOrNull(attrs.floorsDisplay ?? attrs.floorScale) || missingSpecFallback;

  const parkingCnt = positiveOrNull(safeBuilding.parking_count ?? attrs.parkingCount);
  const parkingDisplay = parkingCnt !== null ? `${Math.round(parkingCnt)}대` : missingSpecFallback;

  const landUnitManwon =
    bandedMidKrw !== null && rawLandPyung !== null && rawLandPyung > 0
      ? Math.round(bandedMidKrw / 10_000 / rawLandPyung)
      : positiveOrNull(attrs.pricePerPyung);
  const landUnitDisplay =
    landUnitManwon !== null && landUnitManwon > 0
      ? `약 ${Math.round(landUnitManwon).toLocaleString()}만 원/평`
      : missingSpecFallback;

  const monthlyManwon =
    monthlyRentKrw !== null && monthlyRentKrw > 0 ? Math.round(monthlyRentKrw / 10_000) : null;
  const depositKrw = positiveOrNull(attrs.depositKrw ?? attrs.totalDepositKrw);
  const depositManwon =
    depositKrw !== null && depositKrw > 0 ? Math.round(depositKrw / 10_000) : null;

  const rawCapBand = str(teaserView.bandedCapRate);
  const computedYieldDisplay = (() => {
    if (rawCapBand && rawCapBand !== '수익률 미정') return rawCapBand;
    if (monthlyManwon !== null && bandedMidKrw !== null && bandedMidKrw > 0) {
      const pct = ((monthlyManwon * 10_000 * 12) / bandedMidKrw) * 100;
      if (pct > 0.5 && pct < 25) {
        const low = Math.floor(pct * 2) / 2;
        return `약 ${low.toFixed(1)}~${(low + 0.5).toFixed(1)}%대`;
      }
    }
    return missingSpecFallback;
  })();

  const rawThreeTier = buildDeal3TierSpecs({
    posture: normalizedCard4Posture,
    priceDisplay: clean(resolvedBandedPrice),
    landAreaDisplay: landAreaDisplay ?? missingSpecFallback,
    zoningDisplay: rawZoning || missingSpecFallback,
    gfaDisplay: gfaAreaDisplay ?? (clean(str(card4.area)) || missingSpecFallback),
    floorsDisplay: clean(floorsDisplay),
    completionDateDisplay: completionDisplay ?? missingSpecFallback,
    depositDisplay:
      depositManwon !== null ? `${depositManwon.toLocaleString()}만` : isVerifiedBuilding ? '상세 확인' : '확인 중',
    monthlyRentDisplay:
      monthlyManwon !== null ? `${monthlyManwon.toLocaleString()}만` : isVerifiedBuilding ? '상세 확인' : '확인 중',
    yieldDisplay: clean(computedYieldDisplay),
    usableAreaDisplay: gfaAreaDisplay ?? '전 층 실사용 협의',
    parkingDisplay,
    evictionDisplay: '입주 일정 협의 가능',
    landUnitPriceDisplay: landUnitDisplay,
    farPlanDisplay: rawZoning ? `${rawZoning} 기준 신축 검토` : missingSpecFallback,
    roadWidthDisplay: missingSpecFallback,
  });

  const sanitizeSpecList = (list: Array<{ label: string; value: string }>) =>
    list.map((item) => ({ label: clean(item.label), value: clean(item.value) }));

  // True-Blind 공개 딜카드 면적 대역 포맷터 (readiness.ts SSOT 단일 함수 재사용)
  const resolvedHeroArea = (() => {
    if (card4Disclosure?.areaMode === 'hidden') {
      return '별도 문의';
    }
    if (card4Disclosure?.areaMode === 'exact' || card4Disclosure?.areaMode === 'band') {
      const projected = resolvePublicDealCardArea({
        ...card4,
        posture: normalizedCard4Posture,
        gfaPyung: numOrNull(card4.gfaPyung) ?? rawGfaPyung ?? undefined,
        landAreaPyung: numOrNull(card4.landAreaPyung) ?? rawLandPyung ?? undefined,
        disclosurePolicy: card4Disclosure,
      });
      if (projected) return projected;
    }
    const c4Area = clean(str(card4.area));
    if (normalizedCard4Posture === 'value_add' && (!c4Area || (/연면적/.test(c4Area) && rawLandPyung))) {
      const landBanded = formatPublicBlindAreaBand(rawLandPyung, '토지');
      if (landBanded) return landBanded;
    }
    if (c4Area) return bandExistingAreaLabel(c4Area, normalizedCard4Posture);
    const gfaBanded = formatPublicBlindAreaBand(rawGfaPyung, '연면적');
    const landBanded = formatPublicBlindAreaBand(rawLandPyung, '토지');
    if (normalizedCard4Posture === 'value_add' && landBanded) return landBanded;
    if (gfaBanded) return gfaBanded;
    if (landBanded) return landBanded;
    const teaserArea = clean(str(teaserView.bandedArea));
    if (teaserArea && teaserArea !== '면적 미정') return bandExistingAreaLabel(teaserArea, normalizedCard4Posture);
    return teaserArea || '면적 상세확인';
  })();

  const baseRegionLabel = clean(str(card4.region) || str(teaserView.region));
  const resolvedRegionLabel = card4Disclosure?.regionLevel
    ? resolvePublicDealCardRegion({
        region: baseRegionLabel,
        disclosurePolicy: card4Disclosure,
      }) || baseRegionLabel
    : baseRegionLabel;

  const dto: PublicDealCard = {
    id,
    teaserConfigId: str(safeBuilding.id) || id,
    hasMinimalData,
    og: { title: clean(ogTitle), description: clean(ogDescription) },
    hero: {
      archetype: strOrNull(teaserView.archetypeResult?.primaryArchetype),
      regionLabel: resolvedRegionLabel,
      title: clean(dealTitle),
      hookCopy: clean(hookCopy),
      posture,
      postureLabel,
      postureHeroTiles: (teaserView.postureHeroTiles || []).map((t) => {
        const label = str(t.label);
        let tileValue = str(t.value);
        if (label === '매각가') {
          tileValue = resolvedBandedPrice || str(card4.priceBand) || tileValue;
        } else if (/권역|지역|위치/.test(label)) {
          tileValue = resolvedRegionLabel || tileValue;
        } else if (/면적|대지|토지|규모|연면적/.test(label)) {
          if (card4Disclosure?.areaMode === 'hidden') {
            tileValue = '별도 문의';
          } else if (card4Disclosure?.areaMode === 'band') {
            tileValue = resolvedHeroArea || tileValue;
          }
        } else if (/평당|평단가/.test(label)) {
          if (card4Disclosure?.areaMode === 'hidden') {
            tileValue = '별도 문의';
          } else if (card4Disclosure?.areaMode === 'band') {
            tileValue = '상세 확인';
          }
        }
        return {
          emoji: str(t.emoji),
          label,
          value: clean(tileValue),
        };
      }),
      bandedPrice: resolvedBandedPrice,
      bandedCapRate: str(teaserView.bandedCapRate),
      bandedArea: resolvedHeroArea,
      bandedLandArea:
        card4Disclosure?.areaMode === 'hidden' || /^(?:토지|대지)/.test(resolvedHeroArea)
          ? null
          : strOrNull((card4 as Record<string, unknown>).landAreaBand) ??
            (rawLandPyung
              ? (formatPublicBlindAreaBand(rawLandPyung, '토지') || '').replace(/^토지/, '대지') || null
              : null),
      vacancyLabel: strOrNull(teaserView.vacancyLabel),
      urgencyTag,
    },
    dealPoints,
    pointProvenance,
    dealNote: resolvedDealNote,
    // Tier 2 True-Blind 공개 딜카드 계약: 층수·사용승인·용적률·전면도로폭·정밀 면적/임대료는 공개 티저 DTO에서 제외(IM 전용)
    threeTierSpecs: {
      commonSpecs: [],
      buildingSpecs: [],
      purposeSpecs: [],
    },
    postureWidget,
    broker: {
      displayName: sanitizedDisplayName || '담당 중개사',
      phone: sanitizedPhone,
      slug: strOrNull(brokerProfile?.slug),
      avatarUrl: strOrNull(brokerProfile?.avatar_url),
      specialty: strOrNull(brokerProfile?.specialty),
      officeName: sanitizedOfficeName,
      officeAddress: sanitizedOfficeAddress,
      officeRegNumber: sanitizedOfficeRegNumber,
      representativeName: sanitizedRepresentativeName,
      responseGuaranteeHours: numOrNull(brokerProfile?.response_guarantee_hours),
      closedDeals: numOrNull(brokerProfile?.closed_deals),
      isLicensed: Boolean(brokerProfile?.is_licensed || sanitizedOfficeRegNumber),
    },
    cta: {
      requireNda: disclosure.requireNda === true,
      hasImDoc: input.hasImDoc,
      isPptxApproved: input.isPptxApproved,
      pptxDownloadUrl: input.pptxDownloadUrl,
    },
    policy: {
      candidateCount: teaserView.reidentResult?.candidateCount || 0,
      kThreshold: teaserView.reidentResult?.kThreshold || 20,
      passed: teaserView.reidentResult?.passed ?? true,
    },
  };

  return PublicDealCardSchema.parse(dto);
}
