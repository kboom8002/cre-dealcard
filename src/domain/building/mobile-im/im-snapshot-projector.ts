/**
 * @file im-snapshot-projector.ts
 * @description Cycle 1 Structural Eradication (Lever ② · T2) — Single Projected IM Display Snapshot SSOT.
 *
 * Computes ONE canonical, immutable display snapshot from `docBody` + disclosure mode (`detailed` | `blind`)
 * using `tri-state-specs.ts`, `disclosure-policy.ts`, and `yield-set.ts`.
 * Studio, editor slide previews, Web IM, PPTX binders, and PDF renderers consume the same
 * exact numbers, bands, dates, addresses, and tri-state honesty flags so surfaces cannot drift.
 */
import { m2ToPyeong as sqmToPyeong } from '@/domain/building/im-core/facts/area';
import {
  formatParkingElevatorSpecRow,
  resolveElevatorSpec,
  resolveLeasedAreaTotal,
  resolveLedgerVerificationState,
  resolvePhotoInventoryState,
  summarizeTriStateOccupancy,
  type ElevatorSpec,
  type LeasedAreaState,
  type LedgerVerificationState,
  type PhotoInventoryState,
  type TriStateOccupancySummary,
} from '../tri-state-specs';
import {
  extractImDisclosurePolicyFromBody,
  formatCanonicalBlindAreaBand,
  formatCanonicalBlindUnitPriceRangePerPy,
  maskImAddressToDong,
  type ImDisclosurePolicy,
} from './disclosure-policy';
import { buildYieldSetFromBody } from './yield-set';

export interface ImAreaSnapshot {
  sqm: number;
  pyeongExact2: number;
  pyeongDisplay1: number;
  display: string;
}

export interface ImUnitPriceSnapshot {
  landPerPyeongManwon: number;
  gfaPerPyeongManwon: number;
  /** Strictly `null` in blind mode so deposit-net land unit price can never be reverse-engineered. */
  netLandPerPyeongManwon: number | null;
  landDisplay: string;
  gfaDisplay: string;
}

export interface ImDisplaySnapshot {
  mode: 'detailed' | 'blind';
  disclosurePolicy: ImDisclosurePolicy;
  disclosureScopeLabel: '동 단위 비공개' | null;
  addressDisplay: string;
  askingPriceManwon: number;
  officialLandPriceLabel:
    | '개별공시지가 (가중평균)'
    | '개별공시지가 (대표 필지)'
    | '개별공시지가';
  landArea: ImAreaSnapshot;
  grossArea: ImAreaSnapshot;
  unitPrice: ImUnitPriceSnapshot;
  approvalDateDisplay: string;
  elevator: ElevatorSpec;
  parkingCount: number;
  parkingElevatorRow: [string, string] | null;
  ledgerVerification: LedgerVerificationState;
  photoInventory: PhotoInventoryState;
  occupancy: TriStateOccupancySummary;
  leasedAreaTotal: LeasedAreaState;
  /** Strictly `null` when no stabilized assumption/plan rent exists (never copies current yield). */
  stabilizedYieldPct: number | null;
  grossYieldOnPricePct: number | null;
  grossYieldNetOfDepositPct: number | null;
}

function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function num(v: unknown): number {
  const n = Number(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function formatSqmFixed2(sqm: number): string {
  if (!(sqm > 0)) return '-';
  return Number.isInteger(sqm)
    ? sqm.toLocaleString('ko-KR')
    : sqm.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatYearDecade(year: number): string {
  if (!Number.isFinite(year) || year < 1900 || year > 2100) return '';
  const decade = Math.floor(year / 10) * 10;
  const rem = year % 10;
  const half = rem <= 3 ? '초반' : rem <= 6 ? '중반' : '후반';
  return `${decade}년대 ${half}`;
}

function formatApprovalDate(rawDate: unknown, isBlind: boolean): string {
  const str = String(rawDate ?? '').trim();
  if (!str) return '-';
  const digits = str.replace(/\D/g, '');
  if (digits.length >= 4) {
    const year = Number(digits.slice(0, 4));
    if (isBlind) {
      return formatYearDecade(year) || '-';
    }
    if (digits.length >= 8) {
      return `${digits.slice(0, 4)}.${digits.slice(4, 6)}.${digits.slice(6, 8)}`;
    }
    if (digits.length >= 6) {
      return `${digits.slice(0, 4)}.${digits.slice(4, 6)}`;
    }
    return `${digits.slice(0, 4)}년`;
  }
  return str;
}

function formatManwonPerPy(manwon: number): string {
  if (!(manwon > 0)) return '-';
  const rounded = Math.round(manwon);
  const eok = Math.floor(rounded / 10_000);
  const rest = rounded % 10_000;
  if (eok > 0 && rest > 0) return `${eok}억 ${rest.toLocaleString('ko-KR')}만 원/평`;
  if (eok > 0) return `${eok}억 원/평`;
  return `${rounded.toLocaleString('ko-KR')}만 원/평`;
}

export function projectImDisplaySnapshot(
  docBody: Record<string, unknown> | null | undefined,
  modeOverride?: 'detailed' | 'blind',
): ImDisplaySnapshot {
  const body = asObj(docBody);
  const ssot = asObj(body.ssot_summary);
  const enrichment = asObj(body.enrichment);
  const br = asObj(enrichment.buildingRegister);
  const hero = asObj(body.heroCard);
  const lup = asObj(enrichment.landUsePlan);
  const brokerPhys = asObj(body.broker_physical_inputs);

  const rawPolicy = extractImDisclosurePolicyFromBody(body);
  const isBlind =
    modeOverride === 'blind'
      ? true
      : modeOverride === 'detailed'
        ? false
        : Boolean(rawPolicy.hideAddressDetail || rawPolicy.hideBuildingName);
  const mode: 'detailed' | 'blind' = isBlind ? 'blind' : 'detailed';

  const askManwon =
    num(ssot.asking_price_manwon ?? body.asking_price_manwon ?? body.askingPriceManwon) ||
    Math.round(
      num(asObj(asObj(asObj(body.basicImDocument).facts).transaction).askingPriceKrw ?? ssot.asking_price_krw) /
        10_000,
    );
  const depositManwon = num(ssot.total_deposit_manwon);

  const isMultiParcel =
    num(ssot.parcel_count) > 1 ||
    (Array.isArray(body.parcels) && body.parcels.length > 1) ||
    (Array.isArray(body.pnus) && body.pnus.length > 1) ||
    (Array.isArray(ssot.pnus) && ssot.pnus.length > 1);

  const rawLandSqm = isMultiParcel
    ? Math.max(num(ssot.land_area_sqm), num(br.platArea)) || num(hero.landAreaM2)
    : num(br.platArea || ssot.land_area_sqm || hero.landAreaM2);
  const landSqm = rawLandSqm > 0 ? Math.round(rawLandSqm * 100) / 100 : 0;
  const landPyExact2 = landSqm > 0 ? Math.round(sqmToPyeong(landSqm) * 100) / 100 : 0;
  const landPyDisplay1 = landSqm > 0 ? Number(sqmToPyeong(landSqm).toFixed(1)) : 0;

  const rawGrossSqm = num(br.totalArea || br.totArea || ssot.total_gross_area_sqm || hero.totalGrossAreaSqm);
  const grossSqm = rawGrossSqm > 0 ? Math.round(rawGrossSqm * 100) / 100 : 0;
  const grossPyExact2 = grossSqm > 0 ? Math.round(sqmToPyeong(grossSqm) * 100) / 100 : 0;
  const grossPyDisplay1 = grossSqm > 0 ? Number(sqmToPyeong(grossSqm).toFixed(1)) : 0;

  // SSOT parity: ALWAYS divide by 2-decimal rounded canonical pyeong (`landPyExact2` / `grossPyExact2`)
  const landPerPyeongManwon =
    askManwon > 0 && landPyExact2 > 0 ? Math.round(askManwon / landPyExact2) : 0;
  const gfaPerPyeongManwon =
    askManwon > 0 && grossPyExact2 > 0 ? Math.round(askManwon / grossPyExact2) : 0;
  const netLandPerPyeongManwon =
    !isBlind && askManwon > depositManwon && landPyExact2 > 0
      ? Math.round((askManwon - depositManwon) / landPyExact2)
      : null;

  const landDisplay =
    landSqm > 0
      ? isBlind
        ? formatCanonicalBlindAreaBand(landSqm)
        : `${formatSqmFixed2(landSqm)}㎡ (${landPyDisplay1}평)`
      : '-';
  const grossDisplay =
    grossSqm > 0
      ? isBlind
        ? formatCanonicalBlindAreaBand(grossSqm)
        : `${formatSqmFixed2(grossSqm)}㎡ (${grossPyDisplay1}평)`
      : '-';

  const landUnitDisplay =
    askManwon > 0 && landSqm > 0
      ? isBlind
        ? formatCanonicalBlindUnitPriceRangePerPy(askManwon, landSqm) || '-'
        : formatManwonPerPy(landPerPyeongManwon)
      : '-';
  const gfaUnitDisplay =
    askManwon > 0 && grossSqm > 0
      ? isBlind
        ? formatCanonicalBlindUnitPriceRangePerPy(askManwon, grossSqm) || '-'
        : formatManwonPerPy(gfaPerPyeongManwon)
      : '-';

  const rawAddress = String(
    ssot.road_address || ssot.address || body.resolved_address || body.address || '',
  ).trim();
  const rawJibun = String(ssot.jibun_address || lup.jibunAddress || '').trim();
  const addressDisplay = isBlind
    ? maskImAddressToDong(rawAddress || rawJibun, {
        ...rawPolicy,
        hideAddressDetail: true,
      })
    : rawAddress || rawJibun;

  const rawApproval = br.useAprDay ?? br.approvalDate ?? ssot.completion_date ?? body.completion_date;
  const approvalDateDisplay = formatApprovalDate(rawApproval, isBlind);

  const floorsAbove =
    num(br.floorsAbove ?? br.grndFlrCnt ?? ssot.floors_above ?? ssot.total_floors) || 0;
  const elevator = resolveElevatorSpec({
    buildingRegister: br,
    brokerPhysicalInputs: brokerPhys,
    ssotSummary: ssot,
    heroCard: hero,
    ledgerApplied: typeof body.ledgerApplied === 'boolean' ? body.ledgerApplied : undefined,
    floorsAbove,
  });
  const parkingCount =
    num(
      (num(br.parkingCount) > 0 ? br.parkingCount : 0) ||
        brokerPhys.parking_count ||
        ssot.parking_total ||
        ssot.parking_count ||
        br.parkingCnt,
    ) || 0;
  const parkingElevatorRow = formatParkingElevatorSpecRow({
    parkingCount,
    elevator,
    isBlind,
  });

  const rawPhotos = Array.isArray(body.photos_v2)
    ? body.photos_v2
    : Array.isArray(body.photos)
      ? body.photos
      : Array.isArray(body.photo_urls)
        ? body.photo_urls
        : [];
  const photoInventory = resolvePhotoInventoryState(rawPhotos);

  const rawLeases = body.floor_leases ?? body.rentRoll ?? body.rent_roll ?? ssot.floor_leases ?? [];
  const leaseList = Array.isArray(rawLeases)
    ? (rawLeases as ReadonlyArray<Record<string, unknown> | readonly unknown[]>)
    : [];
  const occupancy = summarizeTriStateOccupancy(leaseList);
  const leasedAreaTotal = resolveLeasedAreaTotal(leaseList);

  const ledgerVerification = resolveLedgerVerificationState({
    ledgerApplied: typeof body.ledgerApplied === 'boolean' ? body.ledgerApplied : undefined,
    hasUnresolvedConflict: Boolean(body.ledgerConflictCandidate),
    hasOnlyUnconfirmedRentRows: leaseList.length > 0 && occupancy.confirmedCount === 0,
    zoning: String(ssot.zoning || lup.zoningDistrict || lup.zoning || br.zoning || ''),
    hasLandUsePlan: Object.keys(lup).length > 0,
    hasOfficialLandPrice: num(ssot.official_land_price_per_sqm ?? body.official_land_price_per_sqm) > 0,
    buildingRegister: br,
  });

  const yieldSet = buildYieldSetFromBody(body);
  const stabilizedYieldPct =
    yieldSet.stabilized && Number.isFinite(yieldSet.stabilized.value)
      ? yieldSet.stabilized.value
      : null;

  const rawParcels = Array.isArray(body.parcels)
    ? body.parcels
    : Array.isArray(ssot.parcels)
      ? ssot.parcels
      : [];
  const allParcelsHaveAreaAndPrice =
    rawParcels.length >= 2 &&
    rawParcels.every((p) => {
      const rec = asObj(p);
      return num(rec.areaM2 ?? rec.areaSqm ?? rec.area_sqm) > 0 && num(rec.officialPricePerM2) > 0;
    });
  const officialLandPriceLabel: ImDisplaySnapshot['officialLandPriceLabel'] =
    rawParcels.length >= 2
      ? allParcelsHaveAreaAndPrice
        ? '개별공시지가 (가중평균)'
        : '개별공시지가 (대표 필지)'
      : '개별공시지가';

  return {
    mode,
    disclosurePolicy: rawPolicy,
    disclosureScopeLabel: isBlind ? '동 단위 비공개' : null,
    addressDisplay,
    askingPriceManwon: askManwon,
    officialLandPriceLabel,
    landArea: {
      sqm: landSqm,
      pyeongExact2: landPyExact2,
      pyeongDisplay1: landPyDisplay1,
      display: landDisplay,
    },
    grossArea: {
      sqm: grossSqm,
      pyeongExact2: grossPyExact2,
      pyeongDisplay1: grossPyDisplay1,
      display: grossDisplay,
    },
    unitPrice: {
      landPerPyeongManwon,
      gfaPerPyeongManwon,
      netLandPerPyeongManwon,
      landDisplay: landUnitDisplay,
      gfaDisplay: gfaUnitDisplay,
    },
    approvalDateDisplay,
    elevator,
    parkingCount,
    parkingElevatorRow,
    ledgerVerification,
    photoInventory,
    occupancy,
    leasedAreaTotal,
    stabilizedYieldPct,
    grossYieldOnPricePct: yieldSet.grossYieldOnPrice,
    grossYieldNetOfDepositPct: yieldSet.grossYieldNetOfDeposit,
  };
}
