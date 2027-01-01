/**
 * @file src/domain/ledger/teaser-projector.ts
 * @description Cycle 1 T1 DealCard Allowlist-Only `TeaserFacts` Projector &
 *              Mandatory Constraint Coverage Solver (Claude §1.5 × ChatGPT §B.6/B.8).
 *
 * Architectural Guarantee:
 * - `TeaserFacts` has ZERO slots for raw broker memo, tenant names, building names,
 *   lot/road numbers, seller contact, or exact currency/area numbers.
 * - Numeric quantities exist ONLY as branded `Band` strings minted by canonical banders.
 */

import { formatPriceRange } from '@/lib/deal-card/price-band';
import {
  formatAreaBandFromPyung,
  formatAreaBandSqmSuffix,
} from '@/lib/deal-card/format-area-band';
import {
  reconcileLeaseTotals,
  reconcileParcelLandAreaSqm,
} from './read-quote-and-reconcile';
import type {
  AllowedTeaserUseWord,
  CanonicalPosture,
  CanonicalPropertyLedger,
  HandoverStatus,
} from './schema';

declare const BAND_BRAND: unique symbol;
export type Band = string & { readonly [BAND_BRAND]: true };

function mintBand(s: string): Band {
  return s as Band;
}

export function toTeaserPriceBand(askingPriceManwon: number | null): Band | null {
  if (askingPriceManwon === null || !(askingPriceManwon > 0)) return null;
  const formatted = formatPriceRange(askingPriceManwon * 10_000, 'standard');
  return formatted && formatted !== '가격 협의' ? mintBand(formatted) : null;
}

export function toTeaserAreaBand(
  areaSqm: number | null,
  prefix: '토지' | '연면적',
): Band | null {
  if (areaSqm === null || !(areaSqm > 0)) return null;
  // Exact 1㎡ = 121/400평 (0.3025) without pre-rounding across band edges
  const exactPy = areaSqm * 0.3025;
  const bandPyLabel = formatAreaBandFromPyung(exactPy);
  const sqmSuffix = formatAreaBandSqmSuffix(bandPyLabel);
  const withSqm = sqmSuffix ? `${bandPyLabel}(${sqmSuffix})` : bandPyLabel;
  return mintBand(`${prefix} ${withSqm}`);
}

export function toTeaserRentBand(monthlyRentManwon: number | null): Band | null {
  if (monthlyRentManwon === null || !(monthlyRentManwon > 0)) return null;
  if (monthlyRentManwon >= 10_000) {
    const eok = Math.floor(monthlyRentManwon / 10_000);
    return mintBand(`${eok.toLocaleString('ko-KR')}억원대`);
  }
  if (monthlyRentManwon >= 1_000) {
    const step = 100;
    const floored = Math.floor(monthlyRentManwon / step) * step;
    return mintBand(`${floored.toLocaleString('ko-KR')}만원대`);
  }
  const step = 100;
  const floored = Math.max(100, Math.floor(monthlyRentManwon / step) * step);
  return mintBand(`${floored.toLocaleString('ko-KR')}만원대`);
}

export function toTeaserDepositBand(depositManwon: number | null): Band | null {
  if (depositManwon === null || depositManwon < 0) return null;
  if (depositManwon === 0) return null;
  if (depositManwon < 10_000) return mintBand('1억 미만');
  const eok = Math.floor(depositManwon / 10_000);
  return mintBand(`${eok.toLocaleString('ko-KR')}억대`);
}

export function toTeaserParkingBand(
  count: number | null,
  mode: 'self' | 'mechanical' | 'mixed' | 'unknown' = 'unknown',
): Band | null {
  if (count === null || !Number.isSafeInteger(count) || count < 5) return null;
  const lower = count < 10 ? 5 : count < 20 ? 10 : Math.floor(count / 10) * 10;
  const prefix =
    mode === 'self'
      ? '자주식 주차'
      : mode === 'mixed'
        ? '자주식·기계식 주차'
        : '주차';
  return mintBand(`${prefix} ${lower}대 이상`);
}

export function toTeaserDecadeBand(year: number | null): Band | null {
  if (year === null || !Number.isInteger(year) || year < 1950 || year > 2035) return null;
  return mintBand(`${Math.floor(year / 10) * 10}년대`);
}

export type TeaserDisclosure =
  | {
      readonly id: string;
      readonly kind: 'vacancy';
      readonly floorsLabel: string;
      readonly partial: boolean;
    }
  | {
      readonly id: string;
      readonly kind: 'jeonse';
      readonly floorsLabel: string;
    }
  | {
      readonly id: string;
      readonly kind: 'rent_free';
      readonly stage: 'contracted' | 'proposed';
      readonly recurrence: 'annual' | 'first_year' | 'one_time' | 'unspecified';
      readonly months: number;
    }
  | {
      readonly id: string;
      readonly kind: 'handover';
      readonly scopeLabel: string;
      readonly status: HandoverStatus;
      readonly by: 'seller' | 'buyer' | 'unstated';
      readonly months: number | null;
    }
  | {
      readonly id: string;
      readonly kind: 'demolition';
      readonly status: 'planned' | 'unconfirmed';
    }
  | {
      readonly id: string;
      readonly kind: 'use_restriction';
      readonly labelKo: string;
    }
  | {
      readonly id: string;
      readonly kind: 'floor_unconfirmed';
      readonly floorsLabel: string;
    };

export interface TeaserFacts {
  readonly posture: CanonicalPosture;
  readonly geographyLevel: 'dong' | 'gu';
  readonly regionLabel: string;
  readonly priceBand: Band | null;
  readonly landBand: Band | null;
  readonly gfaBand: Band | null;
  readonly rentBand: Band | null;
  readonly depositBand: Band | null;
  readonly parkingBand: Band | null;
  readonly approvalDecadeBand: Band | null;
  readonly remodelDecadeBand: Band | null;
  readonly remodelScopeKo: string | null;
  readonly station: {
    readonly names: readonly string[];
    readonly minutes: number | null;
  } | null;
  readonly cornerRoad: boolean;
  readonly hasElevator: boolean;
  readonly zoning: string | null;
  readonly uses: readonly AllowedTeaserUseWord[];
  readonly fullyLeasedAllFloors: boolean;
  readonly mustDisclose: readonly TeaserDisclosure[];
}

function formatFloorIntKo(fl: number): string {
  return fl < 0 ? `지하 ${Math.abs(fl)}층` : `${fl}층`;
}

function formatFloorSetKo(floors: readonly number[]): string {
  if (floors.length === 0) return '일부 층';
  const sorted = [...new Set(floors)].sort((a, b) => a - b);
  if (sorted.length >= 2 && sorted[0]! > 0 && sorted[sorted.length - 1]! - sorted[0]! === sorted.length - 1) {
    return `${sorted[0]}~${sorted[sorted.length - 1]}층`;
  }
  return sorted.map(formatFloorIntKo).join('·');
}

export function projectLedgerToTeaserFacts(
  ledger: CanonicalPropertyLedger,
  opts?: { geographyLevel?: 'dong' | 'gu' },
): TeaserFacts {
  const geoLevel: 'dong' | 'gu' =
    opts?.geographyLevel ?? (ledger.regionDong ? 'dong' : 'gu');
  const regionLabel =
    geoLevel === 'dong' && ledger.regionDong
      ? `${ledger.regionGu} ${ledger.regionDong}`.trim()
      : ledger.regionGu.trim();

  const landFact = reconcileParcelLandAreaSqm(ledger.parcels, ledger.declaredLandAreaSqm);
  const leaseTotals = reconcileLeaseTotals({
    units: ledger.units,
    declaredTotalDepositManwon: ledger.declaredTotalDepositManwon,
    declaredTotalRentManwon: ledger.declaredTotalRentManwon,
    floorsBelow: ledger.floorsBelow,
    floorsAbove: ledger.floorsAbove,
  });

  const approvalYear =
    ledger.approvalDate.status === 'confirmed' && ledger.approvalDate.value
      ? Number(ledger.approvalDate.value.value.slice(0, 4))
      : null;

  const usesSet = new Set<AllowedTeaserUseWord>();
  for (const u of ledger.units) {
    if (u.useCategory && (u.state === 'leased' || u.state === 'jeonse')) {
      usesSet.add(u.useCategory);
    }
  }

  const mustDisclose: TeaserDisclosure[] = [];
  const vacantUnits = ledger.units.filter((u) => u.state === 'vacant');
  for (const vu of vacantUnits) {
    const flLabel = formatFloorSetKo(vu.floors);
    mustDisclose.push({
      id: `vacancy:${flLabel}:${vu.coverage}`,
      kind: 'vacancy',
      floorsLabel: flLabel,
      partial: vu.coverage === 'part',
    });
  }

  const jeonseUnits = ledger.units.filter((u) => u.state === 'jeonse');
  if (jeonseUnits.length > 0) {
    const flLabel = formatFloorSetKo(jeonseUnits.flatMap((u) => u.floors));
    mustDisclose.push({
      id: `jeonse:${flLabel}`,
      kind: 'jeonse',
      floorsLabel: flLabel,
    });
  }

  for (const u of ledger.units) {
    if (u.rentFree && u.rentFree.months > 0) {
      const stage = u.state === 'vacant' ? 'proposed' : u.rentFree.stage;
      mustDisclose.push({
        id: `rf:${u.id}:${stage}:${u.rentFree.recurrence}:${u.rentFree.months}`,
        kind: 'rent_free',
        stage,
        recurrence: u.rentFree.recurrence,
        months: u.rentFree.months,
      });
    }
  }

  for (const c of ledger.constraints) {
    if (c.kind === 'handover') {
      const scopeLabel = c.floors === 'all' ? '전층' : formatFloorSetKo(c.floors);
      mustDisclose.push({
        id: `handover:${scopeLabel}:${c.status}:${c.by}`,
        kind: 'handover',
        scopeLabel,
        status: c.status,
        by: c.by,
        months: c.months,
      });
    } else if (c.kind === 'demolition') {
      mustDisclose.push({
        id: `demolition:${c.status}`,
        kind: 'demolition',
        status: c.status,
      });
    } else if (c.kind === 'use_restriction') {
      mustDisclose.push({
        id: `use_restriction:${c.code}`,
        kind: 'use_restriction',
        labelKo: c.labelKo,
      });
    }
  }

  if (leaseTotals.floorsWithoutLeaseData.length > 0) {
    const flLabel = formatFloorSetKo(leaseTotals.floorsWithoutLeaseData);
    mustDisclose.push({
      id: `floor_unconfirmed:${flLabel}`,
      kind: 'floor_unconfirmed',
      floorsLabel: flLabel,
    });
  }

  // Station names are permitted ONLY on dong-level cards when verified
  const station =
    geoLevel === 'dong' &&
    ledger.stationWalk.status === 'confirmed' &&
    ledger.stationWalk.value &&
    ledger.stationWalk.value.stationNames.length > 0
      ? {
          names: ledger.stationWalk.value.stationNames,
          minutes: ledger.stationWalk.value.walkConfirmed
            ? ledger.stationWalk.value.minutes
            : null,
        }
      : null;

  // Development sites suppress temporary existing-building monthly rent on teaser cards (SEED-05 invariant)
  const effectiveRentManwon =
    ledger.posture === 'development'
      ? null
      : leaseTotals.monthlyRentManwon.status === 'confirmed'
        ? leaseTotals.monthlyRentManwon.value
        : leaseTotals.confirmedRentSubtotalManwon > 0
          ? leaseTotals.confirmedRentSubtotalManwon
          : null;

  const effectiveDepManwon =
    ledger.posture === 'development' && effectiveRentManwon === null && !leaseTotals.hasJeonse
      ? null
      : leaseTotals.depositManwon.status === 'confirmed'
        ? leaseTotals.depositManwon.value
        : null;

  return {
    posture: ledger.posture,
    geographyLevel: geoLevel,
    regionLabel,
    priceBand:
      ledger.askingPriceManwon.status === 'confirmed'
        ? toTeaserPriceBand(ledger.askingPriceManwon.value)
        : null,
    landBand:
      landFact.status === 'confirmed' ? toTeaserAreaBand(landFact.value, '토지') : null,
    gfaBand:
      ledger.gfaSqm.status === 'confirmed'
        ? toTeaserAreaBand(ledger.gfaSqm.value, '연면적')
        : null,
    rentBand: toTeaserRentBand(effectiveRentManwon),
    depositBand: toTeaserDepositBand(effectiveDepManwon),
    parkingBand:
      ledger.parkingCount.status === 'confirmed'
        ? toTeaserParkingBand(ledger.parkingCount.value, ledger.parkingMode)
        : null,
    approvalDecadeBand: toTeaserDecadeBand(approvalYear),
    remodelDecadeBand:
      ledger.remodelingYear.status === 'confirmed'
        ? toTeaserDecadeBand(ledger.remodelingYear.value)
        : null,
    remodelScopeKo: ledger.remodelingScopeKo,
    station,
    cornerRoad: ledger.cornerRoad,
    hasElevator:
      ledger.elevatorCount.status === 'confirmed' &&
      (ledger.elevatorCount.value ?? 0) > 0,
    zoning: ledger.zoning.status === 'confirmed' ? ledger.zoning.value : null,
    uses: [...usesSet],
    fullyLeasedAllFloors: leaseTotals.isFullyLeasedAllFloors,
    mustDisclose,
  };
}

export interface TeaserCandidateChoice {
  readonly id: string;
  readonly text: string;
  readonly axis: string;
  readonly coversConstraintIds: readonly string[];
  readonly score: number;
}

/**
 * Deterministic 3-line combinatorial solver (ChatGPT §B.6 `selectThree` + Claude §1.5 `mustDisclose`):
 * Picks the highest-scoring non-duplicate 3-line combination that covers 100% of mandatory constraints.
 */
export function selectOptimalTeaserThreePoints(params: {
  candidates: readonly TeaserCandidateChoice[];
  mandatoryConstraintIds: ReadonlySet<string>;
  alreadyCoveredInHeadline?: ReadonlySet<string>;
  maxChars?: number;
}):
  | { ok: true; points: [string, string, string] }
  | { ok: false; missingConstraintIds: string[] } {
  const maxChars = params.maxChars ?? 22;
  const headlineCovered = params.alreadyCoveredInHeadline ?? new Set<string>();
  const remainingMandatory = new Set(
    [...params.mandatoryConstraintIds].filter((id) => !headlineCovered.has(id)),
  );

  const pool = params.candidates
    .filter(
      (c) =>
        Boolean(c.text.trim()) &&
        Array.from(c.text.normalize('NFC')).length <= maxChars &&
        Number.isFinite(c.score),
    )
    .slice(0, 32);

  let best: [TeaserCandidateChoice, TeaserCandidateChoice, TeaserCandidateChoice] | null = null;
  let bestScore = -Infinity;

  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      for (let k = j + 1; k < pool.length; k++) {
        const group: [TeaserCandidateChoice, TeaserCandidateChoice, TeaserCandidateChoice] = [
          pool[i]!,
          pool[j]!,
          pool[k]!,
        ];
        if (new Set(group.map((g) => g.text.trim())).size !== 3) continue;
        const covered = new Set(group.flatMap((g) => g.coversConstraintIds));
        if (![...remainingMandatory].every((id) => covered.has(id))) continue;
        const uniqueAxes = new Set(group.map((g) => g.axis)).size;
        const totalScore =
          uniqueAxes * 10 + group.reduce((acc, g) => acc + g.score, 0);
        if (totalScore > bestScore) {
          bestScore = totalScore;
          best = group;
        }
      }
    }
  }

  if (!best) {
    const allPossible = new Set([
      ...headlineCovered,
      ...pool.flatMap((c) => c.coversConstraintIds),
    ]);
    const missing = [...params.mandatoryConstraintIds].filter((id) => !allPossible.has(id));
    return {
      ok: false,
      missingConstraintIds: missing.length > 0 ? missing : [...remainingMandatory],
    };
  }

  return {
    ok: true,
    points: [best[0].text, best[1].text, best[2].text],
  };
}

/**
 * Verifies a final DealCard headline + 3 points against `TeaserFacts` invariants:
 * - No false "전층 만실/임대" when any floor is unconfirmed or vacant
 * - No tense escalation (`명도 예정/협의` -> `명도 완료/즉시 입주`)
 * - No station/dong leak on `gu`-level blind cards
 * - Every `vacancy`, `jeonse`, `rent_free`, `handover`, and `use_restriction` in `mustDisclose` is disclosed
 */
export function verifyTeaserOutputAgainstFacts(params: {
  headline: string;
  points: readonly [string, string, string];
  facts: TeaserFacts;
  forbiddenEntityTokens?: readonly string[];
}): { passed: boolean; violations: string[] } {
  const { headline, points, facts, forbiddenEntityTokens = [] } = params;
  const violations: string[] = [];
  const allText = [headline, ...points].join(' / ');
  const compactAll = allText.toLowerCase().replace(/\s+/g, '');

  for (const tok of forbiddenEntityTokens) {
    const clean = tok.trim().toLowerCase().replace(/\s+/g, '');
    if (clean.length >= 2 && compactAll.includes(clean)) {
      violations.push(`FORBIDDEN_ENTITY_LEAK:${tok}`);
    }
  }

  if (facts.geographyLevel === 'gu' && /[가-힣0-9]{2,8}역(?!세권)/.test(allText)) {
    violations.push('GU_BLIND_STATION_NAME_LEAK');
  }

  if (!facts.fullyLeasedAllFloors && /전\s*층\s*(?:만실|임대)/.test(allText)) {
    violations.push('FALSE_FULL_OCCUPANCY_CLAIM');
  }

  for (const d of facts.mustDisclose) {
    if (d.kind === 'vacancy') {
      if (!/공실|비어\s*있/.test(allText)) {
        violations.push(`MISSING_DISCLOSURE:${d.id}`);
      }
      if (!d.partial && /일부\s*공실/.test(allText) && facts.mustDisclose.filter((x) => x.kind === 'vacancy').length === 1) {
        // Allow "일부 공실" only when floor is omitted on building-wide summary; flag if exact floor is mislabeled
        if (allText.includes(`${d.floorsLabel} 일부 공실`)) {
          violations.push(`WHOLE_FLOOR_VACANCY_MISLABELED_PARTIAL:${d.floorsLabel}`);
        }
      }
    } else if (d.kind === 'jeonse') {
      if (!/전세/.test(allText)) {
        violations.push(`MISSING_DISCLOSURE:${d.id}`);
      }
    } else if (d.kind === 'rent_free') {
      if (!/렌트\s*프리/.test(allText)) {
        violations.push(`MISSING_DISCLOSURE:${d.id}`);
      }
      if (d.stage === 'proposed' && !/협의|신규|공실/.test(allText)) {
        violations.push(`PROPOSED_RF_PRESENTED_AS_CONTRACTED:${d.id}`);
      }
    } else if (d.kind === 'handover') {
      if (!/명도|인도|입주/.test(allText)) {
        violations.push(`MISSING_DISCLOSURE:${d.id}`);
      }
      if (
        (d.status === 'at_closing' || d.status === 'planned' || d.status === 'negotiable' || d.status === 'unagreed') &&
        /명도\s*완료|즉시\s*입주/.test(allText)
      ) {
        violations.push(`HANDOVER_TENSE_ESCALATION:${d.status}->완료`);
      }
    } else if (d.kind === 'use_restriction') {
      if (!/연구|의무\s*비율|입주\s*(?:제한|자격|업종)/.test(allText)) {
        violations.push(`MISSING_DISCLOSURE:${d.id}`);
      }
    }
  }

  return {
    passed: violations.length === 0,
    violations,
  };
}
