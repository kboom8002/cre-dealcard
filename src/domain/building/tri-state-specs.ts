/**
 * @file tri-state-specs.ts
 * @description Cycle 1 Structural Eradication (Lever ③) — Tri-State Domain Types SSOT.
 *
 * Replaces collapsed `0` / `undefined` / `'미확인'` heuristics across PPTX binders,
 * Vector PDF, Web IM (`/im-lite`), Basic IM Studio, and editor previews with explicit
 * discriminated unions so unverified or absent values can never be fabricated as
 * confirmed zeros (`승강기 없음`, `공실 20.0%`, `✓ 공적장부 확인`, `NDA 후 사진 제공`).
 *
 * Pure module: zero external side effects, zero `any[]`, zero UTC date slicing.
 */

export type TriState<T> =
  | { readonly status: 'confirmed'; readonly value: T }
  | { readonly status: 'unconfirmed' }
  | { readonly status: 'absent' };

export type ElevatorSource = 'register' | 'broker' | 'ledger_ssot';

export type ElevatorSpec =
  | { readonly status: 'confirmed'; readonly count: number; readonly source: ElevatorSource }
  | { readonly status: 'unconfirmed' };

export interface ResolveElevatorSpecInput {
  buildingRegister?: Record<string, unknown> | null;
  brokerPhysicalInputs?: Record<string, unknown> | null;
  ssotSummary?: Record<string, unknown> | null;
  heroCard?: Record<string, unknown> | null;
  building?: Record<string, unknown> | null;
  ledgerApplied?: boolean | null;
  floorsAbove?: number | null;
}

function parseFiniteNumber(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'boolean') return null;
  const cleaned = typeof value === 'string' ? value.replace(/,/g, '').trim() : value;
  if (cleaned === '') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parsePositiveInt(value: unknown): number | null {
  const n = parseFiniteNumber(value);
  return n !== null && n > 0 ? Math.round(n) : null;
}

function isExplicitZero(value: unknown): boolean {
  const n = parseFiniteNumber(value);
  return n !== null && n === 0;
}

/**
 * True only when `buildingRegister` holds genuine public-ledger building metrics
 * (never an empty `{}` stub or unverified placeholder).
 */
export function hasVerifiedBuildingRegisterData(
  br: Record<string, unknown> | null | undefined,
): boolean {
  if (!br || typeof br !== 'object') return false;
  const totalArea = parseFiniteNumber(br.totalArea ?? br.totArea ?? br.total_area_sqm) ?? 0;
  const useAprDay = String(br.useAprDay ?? br.approvalDate ?? br.use_apr_day ?? '').trim();
  const bcRat = parseFiniteNumber(br.bcRat ?? br.bcrPct ?? br.bcr_pct) ?? 0;
  return totalArea > 0 || useAprDay.length >= 6 || bcRat > 0;
}

/**
 * Resolves elevator count into a strict discriminated union:
 * - Positive count from any authoritative source → `confirmed` (`count > 0`)
 * - Explicit `0` from register (`elevatorCount` / `rideUseElvtCnt` / `rideUseLiftCnt`) → `confirmed` (`0`, `'register'`)
 * - Explicit `0` from broker physical input → `confirmed` (`0`, `'broker'`)
 * - Verified register (<6 floors) OR `ledgerApplied === true`, with absent/empty/`0` raw count → `confirmed` (`0`, `'ledger_ssot'`)
 * - Everything else (e.g. unverified fake parcel where `ssot.elevator_count` defaulted to `0`) → `unconfirmed`
 */
export function resolveElevatorSpec(input: ResolveElevatorSpecInput): ElevatorSpec {
  const br = input.buildingRegister ?? null;
  const broker = input.brokerPhysicalInputs ?? null;
  const ssot = input.ssotSummary ?? null;
  const hero = input.heroCard ?? null;
  const bldg = input.building ?? null;

  const positiveCandidates: ReadonlyArray<{ raw: unknown; source: ElevatorSource }> = [
    { raw: br?.elevatorCount, source: 'register' },
    { raw: br?.rideUseElvtCnt, source: 'register' },
    { raw: br?.rideUseLiftCnt, source: 'register' },
    { raw: broker?.elevator_count ?? broker?.elevatorCount, source: 'broker' },
    { raw: ssot?.elevator_count ?? ssot?.elevators, source: 'ledger_ssot' },
    { raw: hero?.elevatorCount, source: 'ledger_ssot' },
    { raw: bldg?.elevator_count ?? bldg?.elevators, source: 'ledger_ssot' },
  ];

  for (const cand of positiveCandidates) {
    const pos = parsePositiveInt(cand.raw);
    if (pos !== null) {
      return { status: 'confirmed', count: pos, source: cand.source };
    }
  }

  if (
    isExplicitZero(br?.elevatorCount) ||
    isExplicitZero(br?.rideUseElvtCnt) ||
    isExplicitZero(br?.rideUseLiftCnt)
  ) {
    return { status: 'confirmed', count: 0, source: 'register' };
  }

  if (isExplicitZero(broker?.elevator_count ?? broker?.elevatorCount)) {
    return { status: 'confirmed', count: 0, source: 'broker' };
  }

  const verifiedLowRiseRegister =
    hasVerifiedBuildingRegisterData(br) && (parseFiniteNumber(input.floorsAbove) ?? 0) < 6;
  const explicitRaw =
    ssot?.elevator_count ??
    ssot?.elevators ??
    hero?.elevatorCount ??
    bldg?.elevator_count ??
    bldg?.elevators ??
    broker?.elevator_count ??
    broker?.elevatorCount;
  const isEmptyOrZero =
    explicitRaw === undefined || explicitRaw === null || explicitRaw === '' || isExplicitZero(explicitRaw);

  if ((Boolean(input.ledgerApplied) || verifiedLowRiseRegister) && isEmptyOrZero) {
    return { status: 'confirmed', count: 0, source: 'ledger_ssot' };
  }

  return { status: 'unconfirmed' };
}

/**
 * Formats the canonical `[label, value]` row for parking + elevator across
 * PPTX Slide 3, PDF Page 3, Web IM, Studio, and editor previews.
 */
export function formatParkingElevatorSpecRow(opts: {
  parkingCount?: number | null;
  parkingSuffix?: string;
  elevator: ElevatorSpec;
  isBlind?: boolean;
}): [string, string] | null {
  const park = parsePositiveInt(opts.parkingCount) ?? 0;
  const suffix = opts.isBlind ? '' : opts.parkingSuffix || '';
  const elev = opts.elevator;

  const parkLabelBlind =
    park > 0
      ? park < 5
        ? '5대 미만'
        : park < 10
          ? '5대 이상'
          : `${Math.floor(park / 5) * 5}대 이상`
      : '';

  if (park > 0 && elev.status === 'confirmed' && elev.count > 0) {
    return opts.isBlind
      ? ['주차 / 승강기', `${parkLabelBlind} / ${elev.count}대`]
      : ['주차 / 승강기', `${park}대 / ${elev.count}대${suffix}`];
  }
  if (park > 0 && elev.status === 'confirmed' && elev.count === 0) {
    return opts.isBlind
      ? ['주차 / 승강기', `${parkLabelBlind} / 승강기 없음`]
      : ['주차 / 승강기', `${park}대${suffix} / 승강기 없음`];
  }
  if (park > 0) {
    return opts.isBlind
      ? ['주차', parkLabelBlind]
      : ['주차', `총 ${park}대${suffix}`];
  }
  if (elev.status === 'confirmed' && elev.count > 0) {
    return ['승강기', `${elev.count}대`];
  }
  if (elev.status === 'confirmed' && elev.count === 0) {
    return ['승강기', '없음'];
  }
  return null;
}

export type LedgerVerificationState =
  | {
      readonly status: 'verified';
      readonly hasLandUsePlan: boolean;
      readonly hasOfficialLandPrice: boolean;
      readonly hasBuildingRegister: boolean;
      readonly hasVerifiedComps: boolean;
    }
  | {
      readonly status: 'unverified';
      readonly reason: 'explicitly_unapplied' | 'conflict' | 'no_public_data';
    };

export interface ResolveLedgerVerificationInput {
  ledgerApplied?: boolean | null;
  hasUnresolvedConflict?: boolean;
  hasOnlyUnconfirmedRentRows?: boolean;
  zoning?: string | null;
  hasLandUsePlan?: boolean;
  hasOfficialLandPrice?: boolean;
  hasVerifiedComps?: boolean;
  buildingRegister?: Record<string, unknown> | null;
  hasBuildingRegister?: boolean;
}

export function resolveLedgerVerificationState(
  input: ResolveLedgerVerificationInput,
): LedgerVerificationState {
  if (input.hasUnresolvedConflict) {
    return { status: 'unverified', reason: 'conflict' };
  }
  if (input.hasOnlyUnconfirmedRentRows) {
    return { status: 'unverified', reason: 'no_public_data' };
  }
  const zoning = String(input.zoning ?? '').trim();
  const hasUnconfirmedZoning =
    !zoning || zoning === '공적장부 확인 필요' || zoning === '미확인' || zoning === '-';
  const hasBuildingRegister =
    Boolean(input.hasBuildingRegister) || hasVerifiedBuildingRegisterData(input.buildingRegister);
  const hasOfficialLandPrice = Boolean(input.hasOfficialLandPrice);
  const hasVerifiedComps = Boolean(input.hasVerifiedComps);
  const hasLandUsePlan = !hasUnconfirmedZoning && Boolean(input.hasLandUsePlan);

  const hasRealSource =
    hasBuildingRegister || hasOfficialLandPrice || hasVerifiedComps || hasLandUsePlan;
  if (!hasRealSource) {
    return { status: 'unverified', reason: 'no_public_data' };
  }
  if (
    input.ledgerApplied === false &&
    !hasBuildingRegister &&
    !hasOfficialLandPrice &&
    !hasVerifiedComps
  ) {
    return { status: 'unverified', reason: 'explicitly_unapplied' };
  }
  if (!hasBuildingRegister && hasUnconfirmedZoning) {
    return { status: 'unverified', reason: 'no_public_data' };
  }
  return {
    status: 'verified',
    hasLandUsePlan,
    hasOfficialLandPrice,
    hasBuildingRegister,
    hasVerifiedComps,
  };
}

export type PhotoInventoryState =
  | { readonly status: 'has_photos'; readonly count: number }
  | { readonly status: 'absent' };

export function resolvePhotoInventoryState(
  photos: readonly unknown[] | null | undefined,
): PhotoInventoryState {
  if (!Array.isArray(photos) || photos.length === 0) {
    return { status: 'absent' };
  }
  const count = photos.filter((p) => {
    if (typeof p === 'string') return p.trim().length > 0;
    if (p && typeof p === 'object') {
      const rec = p as Record<string, unknown>;
      if (rec.excluded === true) return false;
      const url = String(rec.url ?? rec.previewUrl ?? rec.dataUrl ?? rec.src ?? '').trim();
      return url.length > 0;
    }
    return false;
  }).length;
  return count > 0 ? { status: 'has_photos', count } : { status: 'absent' };
}

export type LeaseRowTriState = 'occupied' | 'jeonse' | 'vacant' | 'owner' | 'unconfirmed';

const NON_LEASABLE_OWNER_RE = /자가사용|자가|건물주\s*직영|비임대|기계실|설비실/;
const UNCONFIRMED_LEASE_RE = /미확인|임대\s*여부\s*미확인|임대료\s*미확인|확인\s*중|확인\s*필요/;
const JEONSE_LEASE_RE = /전세/;
const VACANT_LEASE_RE = /공실|vacant/i;

export function classifyLeaseRowTriState(
  row: Record<string, unknown> | readonly unknown[],
): LeaseRowTriState {
  if (Array.isArray(row)) {
    const head3 = row.slice(0, 3).map((c) => String(c ?? '').trim());
    const joinedAll = row.map((c) => String(c ?? '').trim()).join(' ');
    if (NON_LEASABLE_OWNER_RE.test(joinedAll)) return 'owner';
    if (head3.some((c) => UNCONFIRMED_LEASE_RE.test(c))) return 'unconfirmed';
    if (head3.some((c) => VACANT_LEASE_RE.test(c))) return 'vacant';
    if (head3.some((c) => JEONSE_LEASE_RE.test(c)) || JEONSE_LEASE_RE.test(joinedAll)) return 'jeonse';
    return 'occupied';
  }

  const rec = row as Record<string, unknown>;
  const status = String(rec.status ?? '').trim().toLowerCase();
  const leaseState = String(rec.lease_state ?? rec.leaseState ?? '').trim();
  const tenant = String(rec.tenant ?? rec.tenantName ?? rec.businessType ?? '').trim();
  const usage = String(rec.usage ?? rec.use ?? '').trim();
  const combined = `${status} ${leaseState} ${tenant} ${usage}`;

  if (status === 'owner' || status === 'owner_occupied' || NON_LEASABLE_OWNER_RE.test(combined)) {
    return 'owner';
  }
  if (status === 'unconfirmed' || UNCONFIRMED_LEASE_RE.test(leaseState) || UNCONFIRMED_LEASE_RE.test(tenant)) {
    return 'unconfirmed';
  }
  if (status === 'vacant' || VACANT_LEASE_RE.test(leaseState) || VACANT_LEASE_RE.test(tenant)) {
    return 'vacant';
  }
  if (status === 'jeonse' || JEONSE_LEASE_RE.test(leaseState) || JEONSE_LEASE_RE.test(combined)) {
    return 'jeonse';
  }
  return 'occupied';
}

export interface TriStateOccupancySummary {
  totalRows: number;
  leasableCount: number;
  confirmedCount: number;
  occupiedCount: number;
  jeonseCount: number;
  vacantCount: number;
  ownerCount: number;
  unconfirmedCount: number;
  /** `null` when `leasableCount === 0` (never fabricates 0% or 100%). */
  vacancyPct: number | null;
}

export function summarizeTriStateOccupancy(
  rows: ReadonlyArray<Record<string, unknown> | readonly unknown[]>,
): TriStateOccupancySummary {
  let occupiedCount = 0;
  let jeonseCount = 0;
  let vacantCount = 0;
  let ownerCount = 0;
  let unconfirmedCount = 0;

  for (const row of rows) {
    if (!row || (typeof row !== 'object' && !Array.isArray(row))) continue;
    const state = classifyLeaseRowTriState(row);
    if (state === 'occupied') occupiedCount += 1;
    else if (state === 'jeonse') jeonseCount += 1;
    else if (state === 'vacant') vacantCount += 1;
    else if (state === 'owner') ownerCount += 1;
    else unconfirmedCount += 1;
  }

  const leasableCount = occupiedCount + jeonseCount + vacantCount;
  const confirmedCount = leasableCount + ownerCount;
  const vacancyPct =
    leasableCount > 0 ? Math.round((vacantCount / leasableCount) * 1000) / 10 : null;

  return {
    totalRows: occupiedCount + jeonseCount + vacantCount + ownerCount + unconfirmedCount,
    leasableCount,
    confirmedCount,
    occupiedCount,
    jeonseCount,
    vacantCount,
    ownerCount,
    unconfirmedCount,
    vacancyPct,
  };
}

export type LeasedAreaState =
  | { readonly status: 'confirmed'; readonly totalSqm: number }
  | { readonly status: 'unconfirmed' };

/**
 * Sums leased area strictly from rent-roll rows. Returns `{ status: 'unconfirmed' }`
 * when no row carries a positive finite leased area — never substitutes building GFA.
 */
export function resolveLeasedAreaTotal(
  rows: ReadonlyArray<Record<string, unknown> | readonly unknown[]>,
  areaColIdx = -1,
): LeasedAreaState {
  let sum = 0;
  let hasAny = false;
  for (const row of rows) {
    if (!row) continue;
    let raw: unknown;
    if (Array.isArray(row)) {
      raw = areaColIdx >= 0 ? row[areaColIdx] : undefined;
    } else {
      const rec = row as Record<string, unknown>;
      raw =
        rec.leasedAreaSqm ??
        rec.leased_area_sqm ??
        rec.areaSqm ??
        rec.area_sqm ??
        rec.contractAreaSqm ??
        rec.exclusiveAreaSqm;
    }
    if (raw === undefined || raw === null) continue;
    const str = String(raw).trim();
    if (!str || /^[-—–]$|미확인|미입력|확인\s*중/.test(str)) continue;
    const parsed = parseFloat(str.replace(/[^0-9.]/g, ''));
    if (Number.isFinite(parsed) && parsed > 0) {
      sum += parsed;
      hasAny = true;
    }
  }
  return hasAny ? { status: 'confirmed', totalSqm: Math.round(sum * 100) / 100 } : { status: 'unconfirmed' };
}
