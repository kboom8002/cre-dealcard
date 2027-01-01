/**
 * @file src/domain/ledger/read-quote-and-reconcile.ts
 * @description Quote-Backed Korean CRE Parser, Total/Subtotal/Register Reconciler,
 *              and Basis-Point Yield Engine (Claude §1.3/§1.8 × ChatGPT §2/§4/§10~14).
 */

import {
  factAbsent,
  factConfirmed,
  factConflict,
  factUnconfirmed,
  type CanonicalLeaseUnit,
  type CanonicalParcel,
  type CanonicalPosture,
  type Fact,
  type PrecisionDateValue,
} from './schema';

const BIG_ZERO = BigInt(0);
const BIG_ONE = BigInt(1);
const BIG_TWO = BigInt(2);
const BIG_TEN = BigInt(10);
const BIG_HUNDRED = BigInt(100);
const BIG_THOUSAND = BigInt(1000);
const WON_PER_MAN = BigInt(10000);
const WON_PER_SIPMAN = BigInt(100000);
const WON_PER_BAEKMAN = BigInt(1000000);
const WON_PER_CHEONMAN = BigInt(10000000);
const WON_PER_EOK = BigInt(100000000);
const WON_PER_JO = BigInt('1000000000000');

function bigPow10(exp: number): bigint {
  let out = BIG_ONE;
  for (let i = 0; i < exp; i++) {
    out = out * BIG_TEN;
  }
  return out;
}

function scaleDecimalToBigInt(numStr: string, unit: bigint): bigint | null {
  const parts = numStr.split('.');
  if (parts.length > 2) return null;
  const intPart = parts[0] || '0';
  const fracPart = parts[1] || '';
  if (!/^\d+$/.test(intPart) || (fracPart && !/^\d+$/.test(fracPart))) return null;
  const denom = bigPow10(fracPart.length);
  const numer = BigInt(`${intPart}${fracPart}`) * unit;
  if (numer % denom !== BIG_ZERO) return null;
  return numer / denom;
}

/**
 * Strict full-token Korean currency parser returning exact Won (`bigint`) or `null`.
 * - Rejects negative amounts (`-500만`), multi-amount ambiguous clauses (`8억 원 / 월 950만`),
 *   bad comma groupings (`12,34만`), and ambiguous bare `3천` without `만` or `원`.
 * - Properly parses compound expressions (`8억 3천5백만`, `3천500만`, `2천5백만`, `0.5만`, `3천원`, `12,800,000,000원`).
 */
export function readKoreanMoneyQuoteWon(
  rawQuote: string,
  headerUnit?: '원' | '만원',
): bigint | null {
  let s = String(rawQuote ?? '')
    .normalize('NFKC')
    .trim();
  if (!s || s.length > 64) return null;
  if (/^[+-]/.test(s) && s.startsWith('-')) return null;
  if (/[/·|;]/.test(s)) return null;

  // Strip safe leading role labels when quote includes field prefix (e.g. "매매가 128억 원", "보증금 0원")
  s = s
    .replace(
      /^(?:매매\s*희망가|매매가|매각가|보증금\s*(?:총액|합계|총)?|전세(?:보증금|금)?|계약\s*월세|월\s*임대료|월세|월|관리비)\s*[:：]?\s*(?:약\s*|대략\s*)?/u,
      '',
    )
    .trim();
  if (!s || s.startsWith('-')) return null;

  // Validate comma groups before stripping commas
  for (const part of s.match(/[\d,]+/g) ?? []) {
    if (part.includes(',') && !/^\d{1,3}(?:,\d{3})+$/.test(part)) {
      return null;
    }
  }
  const noComma = s.replace(/,/g, '');
  // Reject space-separated bare numbers like "800 900만" while allowing "8억 3천500만" or "3억 5000만"
  if (/\d\s+\d/.test(noComma) && !/억\s*\d|천\s*\d|백\s*\d|십\s*\d/.test(noComma)) {
    return null;
  }

  let compact = noComma.replace(/\s+/g, '');
  if (headerUnit && /^\d+(?:\.\d+)?$/.test(compact)) {
    compact += headerUnit;
  }

  if (/^0(?:원|만원|만|억원|억)?$/.test(compact)) {
    return BIG_ZERO;
  }

  // Pure single-unit expression: "128억", "8.35억", "3천원", "0.5만", "12800000000원"
  const singleM = /^(\d+(?:\.\d+)?)(조|억|천만|백만|십만|만|천|백|십)?(원)?$/.exec(compact);
  if (singleM && (singleM[2] || singleM[3])) {
    const unitTok = singleM[2] ?? '원';
    const hasWon = Boolean(singleM[3]);
    if ((unitTok === '천' || unitTok === '백' || unitTok === '십') && !hasWon) {
      // Ambiguous bare "3천" without 만 or 원 -> hold/null rather than guessing 3,000원 vs 3,000만원
      return null;
    }
    const factorMap: Readonly<Record<string, bigint>> = {
      조: WON_PER_JO,
      억: WON_PER_EOK,
      천만: WON_PER_CHEONMAN,
      백만: WON_PER_BAEKMAN,
      십만: WON_PER_SIPMAN,
      만: WON_PER_MAN,
      천: BIG_THOUSAND,
      백: BIG_HUNDRED,
      십: BIG_TEN,
      원: BIG_ONE,
    };
    return scaleDecimalToBigInt(singleM[1]!, factorMap[unitTok]!);
  }

  // Compound 조 / 억 / 천 / 백 / 십 / 만 expression: e.g. "1조 2,000억", "8억 3천5백만", "3천500만", "2천5백만 원"
  let rest = compact.replace(/원$/, '');
  const hadExplicitWon = compact.endsWith('원');
  let acc = BIG_ZERO;
  let consumedAny = false;

  const joM = /^(\d+)조/.exec(rest);
  if (joM) {
    acc += BigInt(joM[1]!) * WON_PER_JO;
    rest = rest.slice(joM[0].length);
    consumedAny = true;
  }

  const eokM = /^(\d+)억/.exec(rest);
  if (eokM) {
    acc += BigInt(eokM[1]!) * WON_PER_EOK;
    rest = rest.slice(eokM[0].length);
    consumedAny = true;
  }

  if (rest.length > 0) {
    // Sub-eok compound: must end in 만 (or follow 억 as 4-digit manwon "3억5000만" / "3천500만")
    const hasTrailingMan = rest.endsWith('만');
    if (hasTrailingMan) {
      rest = rest.slice(0, -1);
    } else if (!eokM && !rest.includes('천') && !rest.includes('백')) {
      return null;
    }

    // Direct 1..4 digit manwon after 억 or before 만: e.g. "8억3500(만)", "1,817만"
    if (/^\d{1,4}$/.test(rest) && (hasTrailingMan || (eokM && rest.length === 4))) {
      acc += BigInt(rest) * WON_PER_MAN;
      rest = '';
      consumedAny = true;
    } else {
      let subMan = BIG_ZERO;
      let subMatched = false;
      const cheonM = /^([1-9]\d?)천/.exec(rest);
      if (cheonM) {
        subMan += BigInt(cheonM[1]!) * BIG_THOUSAND;
        rest = rest.slice(cheonM[0].length);
        subMatched = true;
      }
      const baekM = /^([1-9])백/.exec(rest);
      if (baekM) {
        subMan += BigInt(baekM[1]!) * BIG_HUNDRED;
        rest = rest.slice(baekM[0].length);
        subMatched = true;
      }
      const sipM = /^([1-9])십/.exec(rest);
      if (sipM) {
        subMan += BigInt(sipM[1]!) * BIG_TEN;
        rest = rest.slice(sipM[0].length);
        subMatched = true;
      }
      if (rest.length > 0) {
        if (cheonM && !baekM && !sipM && /^\d{3}$/.test(rest) && (hasTrailingMan || hadExplicitWon || eokM)) {
          // e.g. "3천500만" -> 3000 + 500 = 3500만
          subMan += BigInt(rest);
          rest = '';
        } else if ((cheonM || baekM) && !sipM && /^\d{2}$/.test(rest) && hasTrailingMan) {
          subMan += BigInt(rest);
          rest = '';
        } else if (subMatched && /^\d$/.test(rest) && hasTrailingMan) {
          subMan += BigInt(rest);
          rest = '';
        } else {
          return null;
        }
      }
      if (!subMatched) return null;
      if (!hasTrailingMan && !eokM && hadExplicitWon) {
        // e.g. "3천5백원" -> Won, not Manwon!
        acc += subMan * BIG_ONE;
      } else {
        acc += subMan * WON_PER_MAN;
      }
      consumedAny = true;
    }
  }

  return consumedAny && rest.length === 0 ? acc : null;
}

export function readKoreanMoneyQuoteManwon(
  rawQuote: string,
  headerUnit?: '원' | '만원',
): number | null {
  const won = readKoreanMoneyQuoteWon(rawQuote, headerUnit);
  if (won === null) return null;
  if (won === BIG_ZERO) return 0;
  // Require exact manwon or 0.1-manwon (1,000원) precision; reject sub-1,000원 noise into manwon slot
  if (won % BIG_THOUSAND !== BIG_ZERO) return null;
  if (won < WON_PER_MAN) {
    // Sub-manwon Won amounts like "3천원" (3,000원) must NOT become 3,000만원; return null for manwon lease/price slots
    if (/원$/.test(rawQuote.trim()) && !/만/.test(rawQuote)) return null;
  }
  const scaled10 = Number((won * BIG_TEN) / WON_PER_MAN);
  return Number.isSafeInteger(scaled10) ? scaled10 / 10 : null;
}

/**
 * Constitution §3 Canonical Manwon Formatter (round-trip invariant with `readKoreanMoneyQuoteManwon`):
 * - `0` -> `'0원'`
 * - `< 10,000` (1억 미만) -> `'1,817만 원'` (NEVER `'0.xx억'`)
 * - `>= 10,000` -> `'74억 8,000만 원'`, `'6억 1,000만 원'`, `'230억 원'` (NEVER `'91.9억 원'`)
 */
export function formatManwonCanonicalKo(manwon: number): string {
  if (!Number.isFinite(manwon) || manwon < 0) return '확인 중';
  const rounded = Math.round(manwon);
  if (rounded === 0) return '0원';
  if (rounded < 10_000) {
    return `${rounded.toLocaleString('ko-KR')}만 원`;
  }
  const jo = Math.floor(rounded / 100_000_000);
  const afterJo = rounded % 100_000_000;
  const eok = Math.floor(afterJo / 10_000);
  const remMan = afterJo % 10_000;
  const parts: string[] = [];
  if (jo > 0) parts.push(`${jo.toLocaleString('ko-KR')}조`);
  if (eok > 0) parts.push(`${eok.toLocaleString('ko-KR')}억`);
  if (remMan > 0) parts.push(`${remMan.toLocaleString('ko-KR')}만`);
  return `${parts.join(' ')} 원`;
}

/**
 * Parses floor labels (`B2~B1`, `2F~3F`, `4~5층`, `지하 1층`) into non-zero sorted floor integers.
 * Rejects summary rows (`전층 합계`), ambiguous cross-zero spans (`B2~1` without `지상`/`1F`),
 * and out-of-register floors (`50F` on a 5F building).
 */
export function parseFloorSpanIntegers(
  raw: string,
  validRegisterFloors?: ReadonlySet<number>,
): number[] | null {
  const s = String(raw ?? '')
    .normalize('NFKC')
    .trim();
  if (!s || /\d\s+\d/.test(s)) return null;
  if (/합계|총계|소계|전체|전층/.test(s)) return null;

  const compact = s.replace(/\s*(?:~|–|-)\s*/g, '~').replace(/\s+/g, '');
  const parts = compact.split('~');
  if (parts.length > 2) return null;

  const parseToken = (tok: string, idx: number): number | null => {
    const m = /^(B|지하|지상)?([1-9]\d{0,2})(F|층)?$/i.exec(tok);
    if (!m) return null;
    const hasPrefix = Boolean(m[1]);
    const hasSuffix = Boolean(m[3]);
    if (!hasPrefix && !hasSuffix && !(idx === 0 && parts.length === 2)) {
      return null;
    }
    const isBasement = m[1]?.toUpperCase() === 'B' || m[1] === '지하';
    const num = Number(m[2]);
    return isBasement ? -num : num;
  };

  const lo = parseToken(parts[0]!, 0);
  if (lo === null) return null;
  if (parts.length === 1) {
    if (validRegisterFloors && !validRegisterFloors.has(lo)) return null;
    return [lo];
  }

  let hi = parseToken(parts[1]!, 1);
  if (hi === null) return null;
  // Reject ambiguous "B2~1" / "B2~1층" unless right side explicitly specifies basement ("B1") or above-ground ("지상1층" / "1F")
  if (lo < 0 && hi > 0 && !/^(?:지상|\d+F$)/i.test(parts[1]!)) {
    return null;
  }
  if (lo > hi) return null;

  const out: number[] = [];
  for (let f = lo; f <= hi; f++) {
    if (f === 0) continue;
    if (validRegisterFloors && !validRegisterFloors.has(f)) return null;
    out.push(f);
  }
  return out.length > 0 ? out : null;
}

/**
 * Preserves exact date precision (`year` | `month` | `day`) and validates real calendar dates.
 * NEVER fabricates `-01-01` from a bare year (`2019` -> `{ value: '2019', precision: 'year' }`).
 */
export function parsePrecisionApprovalDate(raw: unknown): PrecisionDateValue | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const yearOnly = /^([12]\d{3})년?$/.exec(s);
  if (yearOnly) {
    return { value: yearOnly[1]!, precision: 'year' };
  }
  const yearMonth = /^([12]\d{3})[.\-/](0?[1-9]|1[0-2])$/.exec(s);
  if (yearMonth) {
    return {
      value: `${yearMonth[1]!}-${yearMonth[2]!.padStart(2, '0')}`,
      precision: 'month',
    };
  }
  const iso = /^\d{8}$/.test(s)
    ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
    : /^([12]\d{3})[.\-/](\d{2})[.\-/](\d{2})$/.test(s)
      ? s.replace(/[./]/g, '-')
      : null;
  if (!iso) return null;
  const stamp = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== iso) {
    return null;
  }
  return { value: iso, precision: 'day' };
}

function normalizeForQuoteInclusion(text: string): string {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Quote-Backed Fact Reconciler (Claude §1.3 × ChatGPT §2):
 * 1. Explicit broker edit wins (`source: 'broker'`).
 * 2. LLM `{ value, quote }` is accepted ONLY if `quote` literally exists in `memo`;
 *    `read(quote)` is authoritative over `cited.value` (prevents `128억 -> 12.8억` LLM zero-drop).
 * 3. If `register` also exists: within `tolerancePct` -> `confirmed` (`register`); else `conflict`.
 */
export function decideNumericFactFromQuote(params: {
  memo: string;
  cited?: { value: number | null; quote: string } | null;
  read: (quote: string) => number | null;
  broker?: number | null;
  register?: number | null;
  tolerancePct?: number;
}): Fact<number> {
  const { memo, cited, read, broker, register, tolerancePct = 1 } = params;
  if (broker !== undefined && broker !== null && Number.isFinite(broker)) {
    return factConfirmed(broker, 'broker');
  }

  let memoVal: number | null = null;
  let heldCandidate: number | null = null;
  const quote = cited?.quote?.trim() || null;

  if (cited && quote) {
    const normMemo = normalizeForQuoteInclusion(memo);
    const normQuote = normalizeForQuoteInclusion(quote);
    if (!normQuote || !normMemo.includes(normQuote)) {
      heldCandidate = cited.value;
    } else {
      memoVal = read(quote);
      if (memoVal === null && cited.value !== null && Number.isFinite(cited.value)) {
        heldCandidate = cited.value;
      }
    }
  }

  if (register !== undefined && register !== null && Number.isFinite(register)) {
    if (memoVal === null) {
      return factConfirmed(register, 'register');
    }
    const denom = Math.max(1, Math.abs(register));
    const diffPct = (Math.abs(memoVal - register) / denom) * 100;
    if (diffPct <= tolerancePct) {
      return factConfirmed(register, 'register', quote);
    }
    return factConflict([register, memoVal], quote);
  }

  if (memoVal !== null) {
    return factConfirmed(memoVal, 'memo', quote);
  }
  if (heldCandidate !== null) {
    return factUnconfirmed([heldCandidate], quote, 'memo');
  }
  return factAbsent();
}

export interface ReconciledLeaseTotals {
  readonly depositManwon: Fact<number>;
  readonly monthlyRentManwon: Fact<number>;
  readonly confirmedDepositSubtotalManwon: number;
  readonly confirmedRentSubtotalManwon: number;
  readonly unallocatedDepositManwon: number;
  readonly jeonseDepositManwon: number;
  readonly hasJeonse: boolean;
  readonly hasVacancy: boolean;
  readonly hasOwnerUse: boolean;
  readonly hasUnconfirmedUnits: boolean;
  readonly floorsWithoutLeaseData: readonly number[];
  readonly isAllBuildingFloorsConfirmed: boolean;
  readonly isFullyLeasedAllFloors: boolean;
  readonly activeContractedRfAnnualLossManwon: number;
  readonly hasProposedRfOnly: boolean;
  readonly hasUnspecifiedRfRecurrence: boolean;
  readonly blockers: readonly string[];
}

export function reconcileLeaseTotals(params: {
  units: readonly CanonicalLeaseUnit[];
  declaredTotalDepositManwon: Fact<number>;
  declaredTotalRentManwon: Fact<number>;
  floorsBelow: Fact<number>;
  floorsAbove: Fact<number>;
}): ReconciledLeaseTotals {
  const {
    units,
    declaredTotalDepositManwon,
    declaredTotalRentManwon,
    floorsBelow,
    floorsAbove,
  } = params;

  const blockers: string[] = [];
  const coveredFloors = new Set<number>();
  const seenUnitIds = new Set<string>();

  let depositSubtotal = 0;
  let rentSubtotal = 0;
  let jeonseDepositManwon = 0;
  let hasJeonse = false;
  let hasVacancy = false;
  let hasOwnerUse = false;
  let hasUnconfirmedUnits = false;
  let hasMissingActiveDeposit = false;
  let hasMissingActiveRent = false;
  let rfAnnualLoss = 0;
  let contractedRfCount = 0;
  let proposedRfCount = 0;
  let hasUnspecifiedRfRecurrence = false;

  for (const u of units) {
    if (seenUnitIds.has(u.id)) {
      blockers.push(`DUPLICATE_UNIT_ID:${u.id}`);
      continue;
    }
    seenUnitIds.add(u.id);
    for (const fl of u.floors) coveredFloors.add(fl);

    if (u.rentFree && u.rentFree.months > 0) {
      if (u.rentFree.stage === 'proposed' || u.state === 'vacant') {
        proposedRfCount += 1;
      } else {
        contractedRfCount += 1;
        if (u.rentFree.recurrence === 'unspecified') {
          hasUnspecifiedRfRecurrence = true;
        }
        const mRent = u.contractRentManwon.status === 'confirmed' ? (u.contractRentManwon.value ?? 0) : 0;
        if (mRent > 0) {
          rfAnnualLoss += Math.round(mRent * Math.min(12, u.rentFree.months) * 10) / 10;
        }
      }
    }

    if (u.state === 'vacant') {
      hasVacancy = true;
      if (u.coverage === 'part' && u.contractRentManwon.status === 'confirmed' && (u.contractRentManwon.value ?? 0) > 0) {
        rentSubtotal += u.contractRentManwon.value!;
      }
      if (u.coverage === 'part' && u.depositManwon.status === 'confirmed' && (u.depositManwon.value ?? 0) > 0) {
        depositSubtotal += u.depositManwon.value!;
      }
      continue;
    }
    if (u.state === 'owner_use') {
      hasOwnerUse = true;
      continue;
    }
    if (u.state === 'unconfirmed') {
      hasUnconfirmedUnits = true;
      continue;
    }
    if (u.state === 'jeonse') {
      hasJeonse = true;
      if (u.depositManwon.status === 'confirmed' && u.depositManwon.value !== null) {
        depositSubtotal += u.depositManwon.value;
        jeonseDepositManwon += u.depositManwon.value;
      } else {
        hasMissingActiveDeposit = true;
      }
      continue;
    }
    // state === 'leased'
    if (u.depositManwon.status === 'confirmed' && u.depositManwon.value !== null) {
      depositSubtotal += u.depositManwon.value;
    } else if (u.depositManwon.status === 'conflict') {
      blockers.push(`UNIT_DEPOSIT_CONFLICT:${u.id}`);
    } else {
      hasMissingActiveDeposit = true;
    }

    if (u.contractRentManwon.status === 'confirmed' && u.contractRentManwon.value !== null) {
      rentSubtotal += u.contractRentManwon.value;
    } else if (u.contractRentManwon.status === 'conflict') {
      blockers.push(`UNIT_RENT_CONFLICT:${u.id}`);
    } else {
      hasMissingActiveRent = true;
    }
  }

  const floorsWithoutLeaseData: number[] = [];
  if (floorsBelow.status === 'confirmed' && floorsBelow.value !== null && floorsBelow.value > 0) {
    for (let b = -floorsBelow.value; b <= -1; b++) {
      if (!coveredFloors.has(b)) floorsWithoutLeaseData.push(b);
    }
  }
  if (floorsAbove.status === 'confirmed' && floorsAbove.value !== null && floorsAbove.value > 0) {
    for (let f = 1; f <= floorsAbove.value; f++) {
      if (!coveredFloors.has(f)) floorsWithoutLeaseData.push(f);
    }
  }

  const isAllBuildingFloorsConfirmed =
    units.length > 0 &&
    !hasUnconfirmedUnits &&
    floorsWithoutLeaseData.length === 0;

  const isFullyLeasedAllFloors =
    isAllBuildingFloorsConfirmed &&
    !hasVacancy &&
    !hasOwnerUse &&
    units.every((u) => (u.state === 'leased' || u.state === 'jeonse') && u.coverage === 'whole');

  const settleTotalOrSubtotal = (
    declared: Fact<number>,
    subtotal: number,
    hasMissingUnitAmount: boolean,
    fieldName: 'DEPOSIT' | 'RENT',
  ): { fact: Fact<number>; unallocated: number } => {
    if (declared.status === 'conflict') {
      blockers.push(`${fieldName}_DECLARED_CONFLICT`);
      return { fact: declared, unallocated: 0 };
    }
    const T = declared.status === 'confirmed' ? declared.value : null;
    const confirmedSource = declared.source === 'none' ? 'memo' : declared.source;
    if (units.length === 0) {
      return {
        fact: T !== null ? factConfirmed(T, confirmedSource, declared.quote) : declared,
        unallocated: 0,
      };
    }
    const isCompleteRoster = isAllBuildingFloorsConfirmed && !hasMissingUnitAmount;
    if (T !== null) {
      if (isCompleteRoster) {
        if (Math.round(T) !== Math.round(subtotal)) {
          blockers.push(`${fieldName}_TOTAL_MISMATCH:${T}!=${subtotal}`);
          return { fact: factConflict([T, subtotal], declared.quote), unallocated: 0 };
        }
        return { fact: factConfirmed(T, confirmedSource, declared.quote), unallocated: 0 };
      }
      // Partial roster (some floors unconfirmed or unit deposit omitted): T >= S means T - S is unallocated
      if (T >= subtotal) {
        return {
          fact: factConfirmed(T, confirmedSource, declared.quote),
          unallocated: Math.round((T - subtotal) * 10) / 10,
        };
      }
      blockers.push(`${fieldName}_SUBTOTAL_EXCEEDS_TOTAL:${subtotal}>${T}`);
      return { fact: factConflict([T, subtotal], declared.quote), unallocated: 0 };
    }

    // No declared total T
    if (hasMissingUnitAmount) {
      return {
        fact: subtotal > 0 ? factUnconfirmed([subtotal], null, 'memo') : factAbsent(),
        unallocated: 0,
      };
    }
    return {
      fact: factConfirmed(subtotal, 'memo'),
      unallocated: 0,
    };
  };

  const settledDep = settleTotalOrSubtotal(
    declaredTotalDepositManwon,
    depositSubtotal,
    hasMissingActiveDeposit,
    'DEPOSIT',
  );
  const settledRent = settleTotalOrSubtotal(
    declaredTotalRentManwon,
    rentSubtotal,
    hasMissingActiveRent,
    'RENT',
  );

  return {
    depositManwon: settledDep.fact,
    monthlyRentManwon: settledRent.fact,
    confirmedDepositSubtotalManwon: depositSubtotal,
    confirmedRentSubtotalManwon: rentSubtotal,
    unallocatedDepositManwon: settledDep.unallocated,
    jeonseDepositManwon,
    hasJeonse,
    hasVacancy,
    hasOwnerUse,
    hasUnconfirmedUnits,
    floorsWithoutLeaseData,
    isAllBuildingFloorsConfirmed,
    isFullyLeasedAllFloors,
    activeContractedRfAnnualLossManwon: rfAnnualLoss,
    hasProposedRfOnly: proposedRfCount > 0 && contractedRfCount === 0,
    hasUnspecifiedRfRecurrence,
    blockers,
  };
}

export interface CanonicalYieldTriplet {
  readonly annualRentManwon: number | null;
  readonly netInvestmentManwon: number | null;
  readonly grossYieldPct: number | null;
  readonly netYieldPct: number | null;
  readonly rentFreeAdjustedYieldPct: number | null;
  readonly netYieldAfterJeonseReturnPct: number | null;
  readonly netInvestmentAfterJeonseReturnManwon: number | null;
  readonly yieldPendingReason: string | null;
}

function ratioToPct2Dec(numerManwon: number, denomManwon: number): number | null {
  if (!(denomManwon > 0) || numerManwon < 0) return null;
  const n = BigInt(Math.round(numerManwon * 10));
  const d = BigInt(Math.round(denomManwon * 10));
  if (d <= BIG_ZERO) return null;
  const bp = (BIG_TWO * n * WON_PER_MAN + d) / (BIG_TWO * d);
  return Number(bp) / 100;
}

/**
 * Constitution §2 Canonical 3-Yield Engine:
 * - Never substitutes `0` when deposit is `unconfirmed` (`netYieldPct = null`, `grossYieldPct` still computable).
 * - Suppresses building-wide yield (`산출 대기`) for `development`, `owner_occupied` (including hybrid HQ+lease), or `0` monthly rent.
 */
export function computeCanonicalYieldTriplet(params: {
  posture: CanonicalPosture;
  askingPriceManwon: Fact<number>;
  leaseTotals: ReconciledLeaseTotals;
}): CanonicalYieldTriplet {
  const { posture, askingPriceManwon, leaseTotals } = params;
  if (askingPriceManwon.status !== 'confirmed' || !askingPriceManwon.value || askingPriceManwon.value <= 0) {
    return {
      annualRentManwon: null,
      netInvestmentManwon: null,
      grossYieldPct: null,
      netYieldPct: null,
      rentFreeAdjustedYieldPct: null,
      netYieldAfterJeonseReturnPct: null,
      netInvestmentAfterJeonseReturnManwon: null,
      yieldPendingReason: '매매 희망가 확인 대기',
    };
  }

  const ask = askingPriceManwon.value;
  const depKnown =
    leaseTotals.depositManwon.status === 'confirmed' && leaseTotals.depositManwon.value !== null
      ? leaseTotals.depositManwon.value
      : null;
  const netInv = depKnown !== null && ask > depKnown ? ask - depKnown : null;

  const rentKnown =
    leaseTotals.monthlyRentManwon.status === 'confirmed' && leaseTotals.monthlyRentManwon.value !== null
      ? leaseTotals.monthlyRentManwon.value
      : null;
  const annual = rentKnown !== null ? Math.round(rentKnown * 12 * 10) / 10 : null;

  if (posture === 'development') {
    return {
      annualRentManwon: annual,
      netInvestmentManwon: netInv,
      grossYieldPct: null,
      netYieldPct: null,
      rentFreeAdjustedYieldPct: null,
      netYieldAfterJeonseReturnPct: null,
      netInvestmentAfterJeonseReturnManwon: null,
      yieldPendingReason: '신축·개발 전제 매물(산출 대기)',
    };
  }

  if (posture === 'owner_occupied' || leaseTotals.hasOwnerUse) {
    return {
      annualRentManwon: annual,
      netInvestmentManwon: netInv,
      grossYieldPct: null,
      netYieldPct: null,
      rentFreeAdjustedYieldPct: null,
      netYieldAfterJeonseReturnPct: null,
      netInvestmentAfterJeonseReturnManwon: null,
      yieldPendingReason: '사옥 실사용 포함(산출 대기)',
    };
  }

  if (annual === null || annual <= 0) {
    return {
      annualRentManwon: annual,
      netInvestmentManwon: netInv,
      grossYieldPct: null,
      netYieldPct: null,
      rentFreeAdjustedYieldPct: null,
      netYieldAfterJeonseReturnPct: null,
      netInvestmentAfterJeonseReturnManwon: null,
      yieldPendingReason: annual === 0 ? '현행 임대수입 없음(산출 대기)' : '임대차 내역 확인 중(산출 대기)',
    };
  }

  const grossYieldPct = ratioToPct2Dec(annual, ask);
  const netYieldPct = netInv !== null ? ratioToPct2Dec(annual, netInv) : null;

  const rfLoss = leaseTotals.activeContractedRfAnnualLossManwon;
  const rentFreeAdjustedYieldPct =
    rfLoss > 0 &&
    !leaseTotals.hasUnspecifiedRfRecurrence &&
    netInv !== null &&
    annual >= rfLoss
      ? ratioToPct2Dec(annual - rfLoss, netInv)
      : null;

  const netInvAfterJeonse =
    netInv !== null && leaseTotals.jeonseDepositManwon > 0
      ? netInv + leaseTotals.jeonseDepositManwon
      : null;
  const netYieldAfterJeonseReturnPct =
    netInvAfterJeonse !== null ? ratioToPct2Dec(annual, netInvAfterJeonse) : null;

  return {
    annualRentManwon: annual,
    netInvestmentManwon: netInv,
    grossYieldPct,
    netYieldPct,
    rentFreeAdjustedYieldPct,
    netYieldAfterJeonseReturnPct,
    netInvestmentAfterJeonseReturnManwon: netInvAfterJeonse,
    yieldPendingReason: netYieldPct === null ? '보증금 합계 확인 중(실투자 수익률 산출 대기)' : null,
  };
}

/**
 * Reconciles multi-parcel land area by summing verified parcel areas (NEVER `Math.max`).
 */
export function reconcileParcelLandAreaSqm(
  parcels: readonly CanonicalParcel[],
  declaredLandAreaSqm: Fact<number>,
  tolerancePct = 1,
): Fact<number> {
  if (parcels.length === 0) return declaredLandAreaSqm;
  const allConfirmed = parcels.every(
    (p) => p.areaSqm.status === 'confirmed' && p.areaSqm.value !== null && p.areaSqm.value > 0,
  );
  if (!allConfirmed) return declaredLandAreaSqm;

  const sumSqm =
    Math.round(parcels.reduce((acc, p) => acc + (p.areaSqm.value ?? 0), 0) * 100) / 100;
  if (
    declaredLandAreaSqm.status === 'confirmed' &&
    declaredLandAreaSqm.value !== null &&
    declaredLandAreaSqm.value > 0
  ) {
    const diffPct =
      (Math.abs(sumSqm - declaredLandAreaSqm.value) / declaredLandAreaSqm.value) * 100;
    if (diffPct > tolerancePct) {
      return factConflict([sumSqm, declaredLandAreaSqm.value], declaredLandAreaSqm.quote);
    }
  }
  return factConfirmed(sumSqm, 'register');
}

/**
 * Canonical 2-decimal pyeong unit-price calculator (Constitution §3 + locked 2-decimal pyeong SSOT).
 * `1㎡ = 0.3025평` -> round pyeong to 2 decimals -> divide askingPriceManwon -> round to nearest Manwon.
 */
export function computeUnitPriceManwonPerPyeong(
  askingPriceManwon: number | null,
  areaSqm: number | null,
): number | null {
  if (!askingPriceManwon || askingPriceManwon <= 0 || !areaSqm || areaSqm <= 0) return null;
  const py2 = Math.round(areaSqm * 0.3025 * 100) / 100;
  if (py2 <= 0) return null;
  return Math.round(askingPriceManwon / py2);
}

/**
 * Detects physically impossible current FAR values (e.g. ordinance cap `800%` or `480%` placed into
 * current FAR when `gfaSqm / landAreaSqm * 100` is `294.78%` or `112.73%`).
 */
export function validatePhysicalFarUpperBound(params: {
  landAreaSqm: number | null;
  gfaSqm: number | null;
  bcrPct?: number | null;
  floorsAbove?: number | null;
  reportedCurrentFarPct: number | null;
}): {
  valid: boolean;
  upperBoundPct: number | null;
  reason: string | null;
} {
  const { landAreaSqm, gfaSqm, bcrPct, floorsAbove, reportedCurrentFarPct } = params;
  if (reportedCurrentFarPct === null || reportedCurrentFarPct <= 0) {
    return { valid: true, upperBoundPct: null, reason: null };
  }
  if (!landAreaSqm || landAreaSqm <= 0 || !gfaSqm || gfaSqm <= 0) {
    return { valid: true, upperBoundPct: null, reason: null };
  }
  const totalRatioBound = Math.round((gfaSqm / landAreaSqm) * 100 * 100) / 100;
  // Allow 1.5%p rounding margin on total GFA / land area
  if (reportedCurrentFarPct > totalRatioBound + 1.5) {
    return {
      valid: false,
      upperBoundPct: totalRatioBound,
      reason: `현황 용적률(${reportedCurrentFarPct}%)이 총연면적÷대지면적 상계(${totalRatioBound}%)를 초과합니다(조례 상한 혼입 의심).`,
    };
  }
  if (bcrPct && bcrPct > 0 && floorsAbove && floorsAbove > 0) {
    const footprintBound = Math.round(bcrPct * floorsAbove * 100) / 100;
    // Allow 8%p tolerance for mezzanine/attic/measurement rounding, catch 238% > 58.2*4=232.8% or 249.2% > 56.8*4=227.2%
    if (reportedCurrentFarPct > footprintBound + 3.0) {
      return {
        valid: false,
        upperBoundPct: footprintBound,
        reason: `현황 용적률(${reportedCurrentFarPct}%)이 건폐율×지상층수 상계(${footprintBound}%)를 초과합니다.`,
      };
    }
  }
  return { valid: true, upperBoundPct: totalRatioBound, reason: null };
}
