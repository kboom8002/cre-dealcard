/**
 * @file src/domain/ledger/schema.ts
 * @description Cycle 1 Canonical Property Ledger Schema (Claude × ChatGPT 2/2 White-Box Consensus).
 *
 * Core Invariants:
 * 1. Every numeric/factual field carries `{ value, status, source, quote, candidates }`.
 *    `unconfirmed`, `absent`, and `conflict` NEVER collapse to `0`.
 * 2. Floors are integers (`B2 = -2`, `B1 = -1`, `1F = 1`; `0` never exists).
 *    Multi-floor bundled contracts (`4~5층 480만`) are ONE `CanonicalLeaseUnit` with `floors: [4, 5]`.
 * 3. Rent-free distinguishes `stage: 'contracted' | 'proposed'` and `recurrence` (`annual` | `first_year` | `one_time` | `unspecified`).
 * 4. Handover, demolition, and industrial/zoning use restrictions are typed constraints with explicit scope, status, and burden party.
 */

import { z } from 'zod';

export type FactStatus = 'confirmed' | 'unconfirmed' | 'conflict' | 'absent';
export type FactSource = 'broker' | 'register' | 'memo' | 'none';

export interface Fact<T> {
  readonly value: T | null;
  readonly status: FactStatus;
  readonly source: FactSource;
  readonly quote: string | null;
  readonly candidates: readonly T[];
}

export function factConfirmed<T>(
  value: T,
  source: Exclude<FactSource, 'none'> = 'memo',
  quote: string | null = null,
): Fact<T> {
  return {
    value,
    status: 'confirmed',
    source,
    quote,
    candidates: [value],
  };
}

export function factUnconfirmed<T>(
  candidates: readonly T[] = [],
  quote: string | null = null,
  source: FactSource = 'memo',
): Fact<T> {
  return {
    value: null,
    status: 'unconfirmed',
    source,
    quote,
    candidates: [...candidates],
  };
}

export function factConflict<T>(
  candidates: readonly T[],
  quote: string | null = null,
): Fact<T> {
  return {
    value: null,
    status: 'conflict',
    source: 'none',
    quote,
    candidates: [...candidates],
  };
}

export function factAbsent<T>(): Fact<T> {
  return {
    value: null,
    status: 'absent',
    source: 'none',
    quote: null,
    candidates: [],
  };
}

export const CanonicalPostureSchema = z.enum(['income', 'owner_occupied', 'development']);
export type CanonicalPosture = z.infer<typeof CanonicalPostureSchema>;

export function normalizeCanonicalPosture(raw?: string | null): CanonicalPosture {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (s === 'owner_occupied' || s === 'owner_occupier' || s === 'self_use') {
    return 'owner_occupied';
  }
  if (s === 'development' || s === 'value_add' || s === 'redevelopment') {
    return 'development';
  }
  return 'income';
}

export const FloorIntegerSchema = z
  .number()
  .int()
  .min(-20)
  .max(150)
  .refine((n) => n !== 0, { message: '0층은 존재하지 않습니다.' });

export const AllowedTeaserUseWordSchema = z.enum([
  '카페',
  '베이커리',
  '식당',
  '소매점',
  '편의점',
  '약국',
  '의원',
  '치과',
  '피부과',
  '성형외과',
  '내과',
  '병원',
  '검진센터',
  '은행',
  '금융기관',
  '사무실',
  '세무·법무사무소',
  '학원',
  '쇼룸',
  '스튜디오',
  '운동시설',
  '예식장',
  '숙박시설',
  '고시원',
  '연구소',
  '근린생활시설',
  '업무시설',
]);
export type AllowedTeaserUseWord = z.infer<typeof AllowedTeaserUseWordSchema>;

export const CanonicalRentFreeSchema = z.object({
  months: z.number().positive().max(36),
  recurrence: z.enum(['annual', 'first_year', 'one_time', 'unspecified']),
  stage: z.enum(['contracted', 'proposed']),
  endDateText: z.string().trim().max(40).nullable(),
});
export type CanonicalRentFree = z.infer<typeof CanonicalRentFreeSchema>;

export type LeaseOccupancyState =
  | 'leased'
  | 'jeonse'
  | 'vacant'
  | 'owner_use'
  | 'unconfirmed';

export interface CanonicalLeaseUnit {
  readonly id: string;
  readonly floors: readonly number[];
  readonly coverage: 'whole' | 'part';
  readonly state: LeaseOccupancyState;
  readonly useCategory: AllowedTeaserUseWord | null;
  readonly tenantName: string | null;
  readonly depositManwon: Fact<number>;
  readonly contractRentManwon: Fact<number>;
  readonly currentRentManwon: Fact<number>;
  readonly mgmtFeeManwon: Fact<number>;
  readonly mgmtIncludedInRent: boolean | null;
  readonly rentFree: CanonicalRentFree | null;
  readonly expiryYm: Fact<string>;
  readonly exclusivePyeong: Fact<number>;
}

export type HandoverStatus =
  | 'done'
  | 'at_closing'
  | 'planned'
  | 'negotiable'
  | 'unagreed';

export type CanonicalConstraint =
  | {
      readonly kind: 'handover';
      readonly floors: 'all' | readonly number[];
      readonly status: HandoverStatus;
      readonly by: 'seller' | 'buyer' | 'unstated';
      readonly months: number | null;
    }
  | {
      readonly kind: 'demolition';
      readonly status: 'planned' | 'unconfirmed';
      readonly by: 'seller' | 'buyer' | 'unstated';
    }
  | {
      readonly kind: 'use_restriction';
      readonly code: 'research_ratio' | 'industrial_zone' | 'district_plan';
      readonly labelKo: string;
    }
  | {
      readonly kind: 'no_court_settlement';
    }
  | {
      readonly kind: 'lease_succession';
      readonly floors: readonly number[];
      readonly untilYear: number | null;
    };

export interface CanonicalParcel {
  readonly pnu: string | null;
  readonly jibun: string;
  readonly roadAddress: string | null;
  readonly areaSqm: Fact<number>;
  readonly officialPriceWonPerSqm: Fact<number>;
  readonly officialPriceYear: number | null;
}

export interface PrecisionDateValue {
  readonly value: string;
  readonly precision: 'year' | 'month' | 'day';
}

export interface CanonicalPropertyLedger {
  readonly revision: string;
  readonly posture: CanonicalPosture;
  readonly regionGu: string;
  readonly regionDong: string | null;
  readonly buildingName: Fact<string>;
  readonly askingPriceManwon: Fact<number>;
  readonly parcels: readonly CanonicalParcel[];
  readonly declaredLandAreaSqm: Fact<number>;
  readonly gfaSqm: Fact<number>;
  readonly floorsBelow: Fact<number>;
  readonly floorsAbove: Fact<number>;
  readonly bcrPct: Fact<number>;
  readonly farCurrentPct: Fact<number>;
  readonly farOrdinanceCapPct: Fact<number>;
  readonly farOrdinanceJurisdiction: string | null;
  readonly zoning: Fact<string>;
  readonly approvalDate: Fact<PrecisionDateValue>;
  readonly remodelingYear: Fact<number>;
  readonly remodelingScopeKo: string | null;
  readonly parkingCount: Fact<number>;
  readonly parkingMode: 'self' | 'mechanical' | 'mixed' | 'unknown';
  readonly elevatorCount: Fact<number>;
  readonly stationWalk: Fact<{
    readonly stationNames: readonly string[];
    readonly minutes: number | null;
    readonly walkConfirmed: boolean;
  }>;
  readonly cornerRoad: boolean;
  readonly roadWidthsMeters: readonly number[];
  readonly units: readonly CanonicalLeaseUnit[];
  readonly declaredTotalDepositManwon: Fact<number>;
  readonly declaredTotalRentManwon: Fact<number>;
  readonly constraints: readonly CanonicalConstraint[];
  readonly unverifiedClaims: readonly string[];
}
