/**
 * @file src/tests/qa/cycle1-canonical-ledger-invariants.test.ts
 * @description Permanent Regression Suite for Cycle 1 White-Box Architecture & Copy Advisory
 *              (Claude 12 Invariants × ChatGPT 20 Invariants = 24 Merged Domain Invariants).
 */

import { describe, expect, it } from 'vitest';
import {
  auditImSurfaceAgainstView,
  buildImViewFromLedger,
  computeCanonicalYieldTriplet,
  computeUnitPriceManwonPerPyeong,
  decideNumericFactFromQuote,
  factAbsent,
  factConfirmed,
  formatManwonCanonicalKo,
  parseFloorSpanIntegers,
  parsePrecisionApprovalDate,
  projectLedgerToTeaserFacts,
  readKoreanMoneyQuoteManwon,
  readKoreanMoneyQuoteWon,
  rebindEditedCopyToImView,
  reconcileLeaseTotals,
  reconcileParcelLandAreaSqm,
  renderSlotBoundCopy,
  selectKoreanJosa,
  selectOptimalTeaserThreePoints,
  validateCompsSameDenominator,
  validatePhysicalFarUpperBound,
  verifyTeaserOutputAgainstFacts,
  type CanonicalLeaseUnit,
  type CanonicalPropertyLedger,
} from '@/domain/ledger';
import {
  DEFAULT_DEALCARD_PRICE_DISPLAY_MODE,
  formatPriceRange,
  parseKoreanPriceKrw,
} from '@/lib/deal-card/price-band';
import {
  extractCompactVacancyPhrase,
  extractMemoStructuredFacts,
  parseMemoIntoCard4,
  sumMemoDepositAndJeonseManwon,
} from '@/lib/deal-card/memo-pairing';
import {
  extractMemoRedactionChips,
  extractMemoTenantNames,
  stripTrailingKoreanParticle,
} from '@/lib/deal-card/memo-redaction-chips';
import { salvageDealCardMemoAuditJson } from '@/lib/deal-card/llm-memo-facts-extractor';
import {
  reconcileImMemoLlmWithRegex,
  salvageLlmImMemoJson,
} from '@/lib/im-lite/llm-im-memo-extractor';
import {
  extractRentFreeDetail,
  normalizeMemoFloorLabel,
  parseKoreanAmountToManwon,
} from '@/lib/rent-roll/memo-rent-roll-parser';
import {
  computeImLiveFactRevision,
  computeRentFreeAnnualDeductionFromRentRoll,
} from '@/domain/building/mobile-im/highlight-number-parity';
import { projectImDisplaySnapshot } from '@/domain/building/mobile-im/im-snapshot-projector';
import { evaluateEditorialCraftHardBlocks } from '@/domain/editorial';
import { STERILE_DEALCARD_SEEDS_12 } from '@/lib/qa/dealcard-ref-council';
import {
  STERILE_IM_SEEDS_15,
  buildSeedDeterministicBaseline,
} from '@/lib/qa/im-copy-ref-council';

function makeUnit(
  partial: Partial<CanonicalLeaseUnit> & { id: string; floors: readonly number[] },
): CanonicalLeaseUnit {
  return {
    id: partial.id,
    floors: partial.floors,
    coverage: partial.coverage ?? 'whole',
    state: partial.state ?? 'leased',
    useCategory: partial.useCategory ?? '카페',
    tenantName: partial.tenantName ?? null,
    depositManwon: partial.depositManwon ?? factAbsent(),
    contractRentManwon: partial.contractRentManwon ?? factAbsent(),
    currentRentManwon: partial.currentRentManwon ?? partial.contractRentManwon ?? factAbsent(),
    mgmtFeeManwon: partial.mgmtFeeManwon ?? factAbsent(),
    mgmtIncludedInRent: partial.mgmtIncludedInRent ?? null,
    rentFree: partial.rentFree ?? null,
    expiryYm: partial.expiryYm ?? factAbsent(),
    exclusivePyeong: partial.exclusivePyeong ?? factAbsent(),
  };
}

function makeEmptyLedger(
  revision: string,
  regionGu: string,
  regionDong: string | null,
): CanonicalPropertyLedger {
  return {
    revision,
    posture: 'income',
    regionGu,
    regionDong,
    buildingName: factAbsent(),
    askingPriceManwon: factAbsent(),
    parcels: [],
    declaredLandAreaSqm: factAbsent(),
    gfaSqm: factAbsent(),
    floorsBelow: factAbsent(),
    floorsAbove: factAbsent(),
    bcrPct: factAbsent(),
    farCurrentPct: factAbsent(),
    farOrdinanceCapPct: factAbsent(),
    farOrdinanceJurisdiction: null,
    zoning: factAbsent(),
    approvalDate: factAbsent(),
    remodelingYear: factAbsent(),
    remodelingScopeKo: null,
    parkingCount: factAbsent(),
    parkingMode: 'unknown',
    elevatorCount: factAbsent(),
    stationWalk: factAbsent(),
    cornerRoad: false,
    roadWidthsMeters: [],
    units: [],
    declaredTotalDepositManwon: factAbsent(),
    declaredTotalRentManwon: factAbsent(),
    constraints: [],
    unverifiedClaims: [],
  };
}

describe('Cycle 1 — 24 Merged Canonical Property Ledger, TeaserFacts & ImView Invariants', () => {
  it('INV-01 & INV-02: compound Korean money round-trip, Won vs Manwon boundary, negative & multi-amount rejection', () => {
    expect(readKoreanMoneyQuoteManwon('8.35억')).toBe(83_500);
    expect(readKoreanMoneyQuoteManwon('8억 3천500만')).toBe(83_500);
    expect(readKoreanMoneyQuoteManwon('8억 3천5백만 원')).toBe(83_500);
    expect(readKoreanMoneyQuoteManwon('3천500만')).toBe(3_500);
    expect(readKoreanMoneyQuoteManwon('2천5백만')).toBe(2_500);
    expect(parseKoreanAmountToManwon('3천500만')).toBe(3_500);
    expect(parseKoreanAmountToManwon('2천5백만')).toBe(2_500);
    expect(parseKoreanPriceKrw('8억 3천5백만')).toBe(835_000_000);
    expect(parseKoreanPriceKrw('3억5')).toBe(350_000_000);

    // 3천원 = 3,000원 (NOT 3,000만원!), bare "3천" without unit rejected, negative & multi-clause rejected
    expect(readKoreanMoneyQuoteWon('3천원')).toBe(BigInt(3000));
    expect(readKoreanMoneyQuoteManwon('3천원')).toBeNull();
    expect(parseKoreanAmountToManwon('3천원')).toBe(0);
    expect(readKoreanMoneyQuoteWon('3천')).toBeNull();
    expect(readKoreanMoneyQuoteWon('-500만')).toBeNull();
    expect(parseKoreanPriceKrw('-500만')).toBeNull();
    expect(readKoreanMoneyQuoteWon('8억 원 / 월 950만')).toBeNull();

    // Canonical formatter round-trip (Constitution §3: zero 0.xx억, zero >10억 decimal)
    for (const v of [0, 950, 1_817, 22_000, 61_000, 748_000, 2_300_000, 4_200_000]) {
      const formatted = formatManwonCanonicalKo(v);
      expect(formatted).not.toMatch(/\b0\.\d+\s*억/);
      expect(formatted).not.toMatch(/\b[1-9]\d+\.\d+\s*억/);
      expect(readKoreanMoneyQuoteManwon(formatted)).toBe(v);
    }
  });

  it('INV-03: Representative Decision #1 & #2 — unified DealCard price bands (<200억 10억 단위, >=200억 50억 단위) & single switch', () => {
    expect(DEFAULT_DEALCARD_PRICE_DISPLAY_MODE).toBe('banded');
    expect(formatPriceRange(5_600_000_000)).toBe('50억대');
    expect(formatPriceRange(6_800_000_000)).toBe('60억대');
    expect(formatPriceRange(14_500_000_000)).toBe('140억대');
    expect(formatPriceRange(23_000_000_000)).toBe('200억대');
    expect(formatPriceRange(26_500_000_000)).toBe('250억대');
    expect(formatPriceRange(29_000_000_000)).toBe('250억대');
    expect(formatPriceRange(38_000_000_000)).toBe('350억대');
    expect(formatPriceRange(23_000_000_000, { displayMode: 'exact_single' })).toBe('230억 원');
  });

  it('INV-04: Quote-backed parser overrides LLM 10x zero-drop (128억 vs 128,000만) and holds unquoted claims', () => {
    const memo = '강남구 역삼동 코너 빌딩, 매매 희망가 128억 원, 지하 1층~지상 5층';
    const fixedFromQuote = decideNumericFactFromQuote({
      memo,
      cited: { value: 128_000, quote: '매매 희망가 128억 원' }, // LLM dropped a zero (12.8억)
      read: readKoreanMoneyQuoteManwon,
    });
    expect(fixedFromQuote.status).toBe('confirmed');
    expect(fixedFromQuote.value).toBe(1_280_000);

    const hallucinatedQuote = decideNumericFactFromQuote({
      memo,
      cited: { value: 950_000, quote: '매매가 95억 급매' }, // quote not in memo
      read: readKoreanMoneyQuoteManwon,
    });
    expect(hallucinatedQuote.status).toBe('unconfirmed');
    expect(hallucinatedQuote.value).toBeNull();
  });

  it('INV-05: Zod field-level salvage preserves entities and valid facts when 0 or a single bad sub-field appears', () => {
    const salvagedT1 = salvageDealCardMemoAuditJson({
      entities: {
        tenants: ['모래빛스시', '달빛공간'],
        owners: ['김민구'],
      },
      facts: {
        posture: 'income',
        askingPriceManwon: 770_000,
        currentMonthlyRentManwon: 0, // 0 during full rent-free month must NOT fail schema
        rentFree: { months: 0, recurrence: 'first_year' },
        station: { name: 'X', minutes: -5 }, // malformed station only -> station becomes null, entities survive!
      },
    });
    expect(salvagedT1).not.toBeNull();
    expect(salvagedT1!.entities.tenants).toEqual(['모래빛스시', '달빛공간']);
    expect(salvagedT1!.entities.owners).toEqual(['김민구']);
    expect(salvagedT1!.facts.askingPriceManwon).toBe(770_000);
    expect(salvagedT1!.facts.currentMonthlyRentManwon).toBe(0);
    expect(salvagedT1!.facts.rentFree).toBeNull();
    expect(salvagedT1!.facts.station).toBeNull();

    const salvagedT2 = salvageLlmImMemoJson({
      parkingCount: 0,
      elevatorCount: 0,
      floorLeases: [
        { floor: '1F', tenant_name: '서교베이커리', deposit_manwon: null, rent_manwon: 750, lease_state: '임대중' },
        { floor: '', lease_state: 'INVALID_ENUM' },
      ],
    });
    expect(salvagedT2).not.toBeNull();
    expect(salvagedT2!.parkingCount).toBe(0);
    expect(salvagedT2!.elevatorCount).toBe(0);
    expect(salvagedT2!.floorLeases).toHaveLength(1);
    expect(salvagedT2!.floorLeases[0]!.deposit_manwon).toBeNull();
  });

  it('INV-06 & INV-07: null deposit !== 0 deposit (SEED-02 netYieldPct null) & broker edit to 0 never resurrects stale 6.1억', () => {
    const reconciled = reconcileImMemoLlmWithRegex({
      llm: salvageLlmImMemoJson({
        askingPriceManwon: 680_000,
        floorLeases: [
          { floor: '1F', tenant_name: '카페', deposit_manwon: null, rent_manwon: 750, lease_state: '임대중' },
          { floor: '2F', deposit_manwon: null, rent_manwon: null, lease_state: '공실', is_vacant: true },
          { floor: '3F', tenant_name: '디자인', deposit_manwon: null, rent_manwon: 320, lease_state: '임대중' },
        ],
      }),
      regexExtracted: {} as never,
      regexLeases: {
        rows: [],
        totalDepositManwon: 0,
        totalMonthlyRentManwon: 0,
        hasJeonse: false,
        hasRentFree: false,
      },
    });
    expect(reconciled.leases.rows[0]!.depositInputState).toBe('missing');

    const leaseTotals = reconcileLeaseTotals({
      units: [
        makeUnit({ id: 'u1', floors: [1], depositManwon: factAbsent(), contractRentManwon: factConfirmed(750, 'memo') }),
        makeUnit({ id: 'u2', floors: [2], state: 'vacant' }),
        makeUnit({ id: 'u3', floors: [3], depositManwon: factAbsent(), contractRentManwon: factConfirmed(320, 'memo') }),
      ],
      declaredTotalDepositManwon: factAbsent(),
      declaredTotalRentManwon: factAbsent(),
      floorsBelow: factConfirmed(0, 'register'),
      floorsAbove: factConfirmed(3, 'register'),
    });
    expect(leaseTotals.depositManwon.status).toBe('absent');
    expect(leaseTotals.monthlyRentManwon.value).toBe(1_070);

    const yields = computeCanonicalYieldTriplet({
      posture: 'income',
      askingPriceManwon: factConfirmed(680_000, 'memo'),
      leaseTotals,
    });
    expect(yields.grossYieldPct).toBe(1.89);
    expect(yields.netYieldPct).toBeNull();

    // Explicit 0 overwrite protection in projectImDisplaySnapshot (stale ssotSummary 12 parking / 1,550 rent must NOT resurrect!)
    const snapZero = projectImDisplaySnapshot({
      address: '서울특별시 마포구 서교동 395-12',
      financials: {
        asking_price: 680_000,
        total_deposit: 0,
        monthly_rent: 0,
      },
      physicalSpecs: {
        parking_spaces: 0,
      },
      ssotSummary: {
        totalDepositManwon: 61_000,
        totalMonthlyRentManwon: 1_550,
        parkingSpaces: 12,
      },
    });
    expect(snapZero.parkingCount).toBe(0);
    expect(snapZero.grossYieldNetOfDepositPct).toBeNull();
    expect(snapZero.grossYieldOnPricePct).toBeNull();
  });

  it('INV-08 & INV-09: SEED-10 total deposit 61,000 (not 10,000), bundled 4~5F counted once, and T vs S conflict blocker', () => {
    const seed10 = STERILE_DEALCARD_SEEDS_12.find((s) => s.seedId === 'SEED-10')!;
    expect(sumMemoDepositAndJeonseManwon(seed10.sterileBrokerMemo)).toBe(61_000);
    const facts10 = extractMemoStructuredFacts(seed10.sterileBrokerMemo);
    expect(facts10.estimatedDepositManwon).toBe(61_000);
    expect(facts10.depositSummaryLabel).toContain('6억 1,000만');

    const units10: CanonicalLeaseUnit[] = [
      makeUnit({ id: '1f', floors: [1], depositManwon: factConfirmed(10_000, 'memo'), contractRentManwon: factConfirmed(650, 'memo') }),
      makeUnit({ id: '2f', floors: [2], depositManwon: factConfirmed(5_000, 'memo'), contractRentManwon: factConfirmed(420, 'memo') }),
      makeUnit({ id: '3f', floors: [3], state: 'jeonse', depositManwon: factConfirmed(40_000, 'memo') }),
      makeUnit({ id: '4-5f', floors: [4, 5], depositManwon: factConfirmed(6_000, 'memo'), contractRentManwon: factConfirmed(480, 'memo') }),
    ];
    const totals10 = reconcileLeaseTotals({
      units: units10,
      declaredTotalDepositManwon: factAbsent(),
      declaredTotalRentManwon: factAbsent(),
      floorsBelow: factConfirmed(0, 'register'),
      floorsAbove: factConfirmed(5, 'register'),
    });
    expect(totals10.depositManwon.value).toBe(61_000);
    expect(totals10.monthlyRentManwon.value).toBe(1_550);

    const conflictTotals = reconcileLeaseTotals({
      units: units10,
      declaredTotalDepositManwon: factConfirmed(80_000, 'memo'),
      declaredTotalRentManwon: factConfirmed(1_550, 'memo'),
      floorsBelow: factConfirmed(0, 'register'),
      floorsAbove: factConfirmed(5, 'register'),
    });
    expect(conflictTotals.depositManwon.status).toBe('conflict');
    expect(conflictTotals.blockers).toContain('DEPOSIT_TOTAL_MISMATCH:80000!=61000');
  });

  it('INV-10 & INV-11: multi-parcel land area sum (never Math.max), floor span B2~B1/50F guard, and approval date precision', () => {
    const parcelSum = reconcileParcelLandAreaSqm(
      [
        { pnu: null, jibun: '논현동 271-43', roadAddress: null, areaSqm: factConfirmed(150.31, 'register'), officialPriceWonPerSqm: factAbsent(), officialPriceYear: null },
        { pnu: null, jibun: '논현동 271-44', roadAddress: null, areaSqm: factConfirmed(97.62, 'register'), officialPriceWonPerSqm: factAbsent(), officialPriceYear: null },
      ],
      factAbsent(),
    );
    expect(parcelSum.value).toBe(247.93);

    const snapMulti = projectImDisplaySnapshot({
      address: '서울특별시 강남구 논현동 271-43',
      parcels: [
        { jibun: '논현동 271-43', areaM2: 150.31 },
        { jibun: '논현동 271-44', areaM2: 97.62 },
      ],
    });
    expect(snapMulti.landArea.sqm).toBe(247.93);

    expect(normalizeMemoFloorLabel('B2~B1')).toBe('B2~B1');
    expect(normalizeMemoFloorLabel('2~3층')).toBe('2F~3F');
    expect(parseFloorSpanIntegers('B2~B1')).toEqual([-2, -1]);
    expect(parseFloorSpanIntegers('4~5층')).toEqual([4, 5]);
    expect(parseFloorSpanIntegers('전층 합계')).toBeNull();
    expect(parseFloorSpanIntegers('B2~1층')).toBeNull();
    expect(parseFloorSpanIntegers('50F', new Set([-1, 1, 2, 3, 4, 5]))).toBeNull();

    expect(parsePrecisionApprovalDate('2018')).toEqual({ value: '2018', precision: 'year' });
    expect(parsePrecisionApprovalDate('2018.07')).toEqual({ value: '2018-07', precision: 'month' });
    expect(parsePrecisionApprovalDate('20190615')).toEqual({ value: '2019-06-15', precision: 'day' });
    expect(parsePrecisionApprovalDate('20230229')).toBeNull();
  });

  it('INV-12 & INV-13: proposed vs contracted rent-free (SEED-11), decimal 1.5개월 & 12개월 RF deduction', () => {
    const seed11 = STERILE_DEALCARD_SEEDS_12.find((s) => s.seedId === 'SEED-11')!;
    const rf11 = extractRentFreeDetail(seed11.sterileBrokerMemo);
    expect(rf11?.stage).toBe('proposed');

    const proposedDeduction = computeRentFreeAnnualDeductionFromRentRoll([
      { floor: '1F', status: 'occupied', monthlyRentManwon: 950, note: '연 1개월 렌트프리 약정' },
      { floor: '2F', status: 'vacant', monthlyRentManwon: 600, note: '신규 임차 시 렌트프리 2개월 조건 협의 중' },
    ]);
    expect(proposedDeduction).toBe(950);

    const fullYearAndDecimalDeduction = computeRentFreeAnnualDeductionFromRentRoll([
      { floor: '1F', status: 'occupied', monthlyRentManwon: 1_000, note: '첫해 렌트프리 12개월 약정' },
      { floor: '2F', status: 'occupied', monthlyRentManwon: 400, note: '연 1.5개월 렌트프리' },
    ]);
    expect(fullYearAndDecimalDeduction).toBe(12_600);
  });

  it('INV-14 & INV-15: TeaserFacts structural allowlist, closest-floor vacancy attribution, and entity suffix extraction', () => {
    expect(extractCompactVacancyPhrase('1층 카페 영업 중·2층 공실')).toContain('2층 공실');
    expect(extractCompactVacancyPhrase('지상 3층 건물 2층 공실')).toContain('2층 공실');
    expect(extractCompactVacancyPhrase('4층 공실 아님, 정상 영업 중')).toBeNull();

    const cardClosest1 = parseMemoIntoCard4(
      '마포구 서교동 근생빌딩 매매가 68억, 대지 65평 연면적 175평, 1층 카페 월 750만원 영업 중·2층 공실',
    );
    expect(cardClosest1.points.join(' / ')).toContain('2층 공실');
    expect(cardClosest1.points.join(' / ')).not.toContain('1층 공실');

    const cardClosest2 = parseMemoIntoCard4(
      '마포구 서교동 근생빌딩 매매가 68억, 대지 65평 연면적 175평, 지상 3층 건물 2층 공실',
    );
    expect(cardClosest2.points.join(' / ')).toContain('2층 공실');
    expect(cardClosest2.points.join(' / ')).not.toContain('3층 공실');

    const cardNotVacant = parseMemoIntoCard4(
      '마포구 서교동 근생빌딩 매매가 68억, 대지 65평 연면적 175평, 4층 공실 아님, 전 층 임대 운영 중',
    );
    expect(cardNotVacant.points.join(' / ')).not.toContain('4층 공실');

    // Entity suffix traps (스시/냉면/공간/민구/㈜누리온텍이/한빛제과에서는요)
    expect(stripTrailingKoreanParticle('한빛제과에서는요')).toBe('한빛제과');
    const tenants = extractMemoTenantNames(
      '1층 모래빛스시가 월 500만, 2층 평양냉면은 월 400만, 3층 달빛공간에서 임차 중, 4층은 ㈜누리온텍이 사용 중',
    );
    expect(tenants).toEqual(expect.arrayContaining(['모래빛스시', '평양냉면', '달빛공간', '누리온텍']));
    const owners = extractMemoRedactionChips('건물주 김민구 대표 보유, 토지주 최다온 여사')
      .filter((c) => c.kind === 'owner')
      .map((c) => c.token);
    expect(owners).toEqual(expect.arrayContaining(['김민구', '최다온']));

    const base = makeEmptyLedger('prop-1', '마포구', '동교동');
    const ledger: CanonicalPropertyLedger = {
      ...base,
      posture: 'income',
      askingPriceManwon: factConfirmed(770_000, 'memo'),
      declaredLandAreaSqm: factConfirmed(135.54, 'register'),
      gfaSqm: factConfirmed(426.45, 'register'),
      floorsBelow: factConfirmed(1, 'register'),
      floorsAbove: factConfirmed(2, 'register'),
      units: [
        makeUnit({ id: '1f', floors: [1], tenantName: '모래빛스시', depositManwon: factConfirmed(5_000, 'memo'), contractRentManwon: factConfirmed(600, 'memo') }),
        makeUnit({ id: '2f', floors: [2], state: 'vacant' }),
      ],
    };
    const teaser = projectLedgerToTeaserFacts(ledger);
    expect(JSON.stringify(teaser)).not.toContain('모래빛스시');
    expect(teaser.fullyLeasedAllFloors).toBe(false);
    expect(teaser.mustDisclose.map((d) => d.kind)).toEqual(
      expect.arrayContaining(['vacancy', 'floor_unconfirmed']),
    );

    const badVerify = verifyTeaserOutputAgainstFacts({
      headline: '동교동 전 층 만실 근생빌딩',
      points: ['식음료 업종 성업', '코너 가시성 우수', '역세권 유동인구 확보'],
      facts: teaser,
      forbiddenEntityTokens: ['모래빛스시'],
    });
    expect(badVerify.passed).toBe(false);
    expect(badVerify.violations).toContain('FALSE_FULL_OCCUPANCY_CLAIM');

    const solved = selectOptimalTeaserThreePoints({
      candidates: [
        { id: 'c1', text: '2층 공실, 즉시 입주·임대', axis: 'vacancy', coversConstraintIds: [teaser.mustDisclose[0]!.id], score: 9 },
        { id: 'c2', text: '1층 식음료 월세 600만원대', axis: 'yield', coversConstraintIds: [], score: 8 },
        { id: 'c3', text: '지하 1층 임대 현황 확인', axis: 'check', coversConstraintIds: [teaser.mustDisclose[1]!.id], score: 7 },
      ],
      mandatoryConstraintIds: new Set(teaser.mustDisclose.map((d) => d.id)),
    });
    expect(solved.ok).toBe(true);
  });

  it('INV-16, INV-17 & INV-18: ImView {{slot|조사}} dynamic Korean postpositions, premise auto-invalidation, and revision hash coverage', () => {
    expect(selectKoreanJosa('61억 9,000만 원', '으로/로')).toBe('으로');
    expect(selectKoreanJosa('2.91%', '으로/로')).toBe('로');
    expect(selectKoreanJosa('숲길향수쇼룸', '이/가')).toBe('이');
    expect(selectKoreanJosa('모래빛스시', '이/가')).toBe('가');

    const base = makeEmptyLedger('prop-im', '마포구', '동교동');
    const fullLedger: CanonicalPropertyLedger = {
      ...base,
      posture: 'income',
      buildingName: factConfirmed('동교숲길빌딩', 'memo'),
      askingPriceManwon: factConfirmed(770_000, 'memo'),
      declaredLandAreaSqm: factConfirmed(135.54, 'register'),
      gfaSqm: factConfirmed(426.45, 'register'),
      floorsBelow: factConfirmed(0, 'register'),
      floorsAbove: factConfirmed(2, 'register'),
      units: [
        makeUnit({ id: '1f', floors: [1], tenantName: '숲길향수쇼룸', depositManwon: factConfirmed(12_000, 'memo'), contractRentManwon: factConfirmed(1_000, 'memo') }),
        makeUnit({ id: '2f', floors: [2], tenantName: '모래빛스시', depositManwon: factConfirmed(10_000, 'memo'), contractRentManwon: factConfirmed(817, 'memo') }),
      ],
    };
    const view1 = buildImViewFromLedger(fullLedger);
    expect(view1.premises.full).toBe(true);

    const tpl = {
      template: '전층 임대 중이며 {{u.1F.tenant|이/가}} 월 {{u.1F.rent|을/를}} 납부하고 실투자금은 {{net}}입니다.',
      premises: ['full'],
    };
    const rendered1 = renderSlotBoundCopy(tpl, view1);
    expect(rendered1.state).toBe('live');
    expect(rendered1.text).toBe(
      '전층 임대 중이며 숲길향수쇼룸이 월 1,000만 원을 납부하고 실투자금은 74억 8,000만 원입니다.',
    );

    expect(rebindEditedCopyToImView(rendered1.text, view1).state).toBe('live');
    expect(
      rebindEditedCopyToImView('실투자금은 99억 9,000만 원으로 예상됩니다.', view1).state,
    ).toBe('needs_source');

    const mutatedLedger: CanonicalPropertyLedger = {
      ...fullLedger,
      units: [
        makeUnit({ id: '1f', floors: [1], tenantName: '모래빛스시', depositManwon: factConfirmed(8_000, 'memo'), contractRentManwon: factConfirmed(1_000, 'memo') }),
        makeUnit({ id: '2f', floors: [2], state: 'vacant' }),
      ],
    };
    const view2 = buildImViewFromLedger(mutatedLedger);
    expect(view2.hash).not.toBe(view1.hash);
    expect(view2.premises.full).toBe(false);
    expect(renderSlotBoundCopy(tpl, view2).state).toBe('broken');

    // Vowel-ending josa re-render when 'full' premise is not required
    const josaRendered = renderSlotBoundCopy(
      { template: '1층 {{u.1F.tenant|이/가}} 영업 중입니다.', premises: [] },
      view2,
    );
    expect(josaRendered.text).toBe('1층 모래빛스시가 영업 중입니다.');

    const revA = computeImLiveFactRevision({
      askingPriceManwon: 770_000,
      totalDepositManwon: 22_000,
      totalRentManwon: 1_817,
      calculatedYield: 2.91,
      landAreaSqm: 135.54,
      unitFacts: [{ floor: '1F', unit: '101', monthlyRentManwon: 1_000, depositManwon: 12_000, tenantName: 'A카페', leaseExpiry: '2028.05' }],
    });
    const revB = computeImLiveFactRevision({
      askingPriceManwon: 770_000,
      totalDepositManwon: 22_000,
      totalRentManwon: 1_817,
      calculatedYield: 2.91,
      landAreaSqm: 145.54,
      unitFacts: [{ floor: '1F', unit: '101', monthlyRentManwon: 1_000, depositManwon: 12_000, tenantName: 'A카페', leaseExpiry: '2028.05' }],
    });
    const revC = computeImLiveFactRevision({
      askingPriceManwon: 770_000,
      totalDepositManwon: 22_000,
      totalRentManwon: 1_817,
      calculatedYield: 2.91,
      landAreaSqm: 135.54,
      unitFacts: [{ floor: '1F', unit: '101', monthlyRentManwon: 1_000, depositManwon: 12_000, tenantName: 'B의원', leaseExpiry: '2029.05' }],
    });
    expect(revA).not.toBe(revB);
    expect(revA).not.toBe(revC);

    const surfAudit = auditImSurfaceAgainstView({
      surface: 'web_im',
      extractedText: '담당 중개사 안내 / 매도인 직통 010-9988-7766 / 동까지만 비공개',
      view: view1,
      forbiddenSecrets: ['010-9988-7766'],
    });
    expect(surfAudit.passed).toBe(false);
    expect(surfAudit.violations).toEqual(
      expect.arrayContaining(['web_im:SELLER_CONTACT_LEAK', 'web_im:RETIRED_V12_BLIND_ARTIFACT']),
    );
  });

  it('INV-19..24: all 15 IM seeds pass physical FAR bounds, exact oracle math, same-denominator comps, non-cloned location prose, and Craft Gate', () => {
    expect(computeUnitPriceManwonPerPyeong(770_000, 135.54)).toBe(18_780);
    expect(computeUnitPriceManwonPerPyeong(770_000, 426.45)).toBe(5_969);
    expect(computeUnitPriceManwonPerPyeong(680_000, 214.88)).toBe(10_462);
    expect(computeUnitPriceManwonPerPyeong(680_000, 578.51)).toBe(3_886);

    const locationNarratives = new Set<string>();

    for (const seed of STERILE_IM_SEEDS_15) {
      expect(seed.disclosureMode).toBe('detailed_a2');
      const farBound = validatePhysicalFarUpperBound({
        landAreaSqm: seed.factInput.landAreaSqm ?? null,
        gfaSqm: seed.factInput.gfaSqm ?? null,
        bcrPct: seed.factInput.bcrPct ?? null,
        floorsAbove: seed.factInput.floorsAbove ?? null,
        reportedCurrentFarPct: seed.factInput.farPct ?? null,
      });
      expect(farBound.valid, `${seed.seedId} physical FAR failed: ${farBound.reason}`).toBe(true);

      const base = buildSeedDeterministicBaseline(seed);
      expect(
        base.scorecard.hardGatePassed,
        `${seed.seedId} baseline HardGate failed: ${base.scorecard.hardGateViolations.join(' | ')}`,
      ).toBe(true);

      if (base.baselineNarratives.location) {
        locationNarratives.add(base.baselineNarratives.location);
      }

      const compsText = base.baselineNarratives.compsClosing ?? '';
      const compsBasis = /연면적\s*평당가/.test(seed.supplementalContext.settled30dCompsNote)
        ? 'gfa'
        : 'land';
      const subjectBasis = compsText.startsWith('본건 연면적 평당가') ? 'gfa' : 'land';
      const sampleCount = Number(
        seed.supplementalContext.settled30dCompsNote.match(/표본\s*(\d+)\s*건/)?.[1] ?? 10,
      );
      const compsCheck = validateCompsSameDenominator({
        subjectBasis,
        compsBasis,
        sampleCount,
        narrativeText: compsText,
      });
      expect(compsCheck.ok, `${seed.seedId} comps denominator/median error: ${compsCheck.violations.join(',')}`).toBe(true);
    }

    expect(locationNarratives.size).toBe(15);

    const badCraft = evaluateEditorialCraftHardBlocks({
      kind: 'im',
      highlights: [
        {
          title: '공실 리스크 제로 핵심 빌딩',
          body: '전 층 우량 임차인이 입점해 공실 리스크 제로이며 만실 시 6% 이상의 고수익 실현이 확정됩니다.',
        },
        {
          title: '인근 실거래 대비 저평가 단가',
          body: '본건 연면적 평당가는 2,211만 원/평으로 인근 대지 평당가 중앙값 7,943만 원/평과 비교해 낮습니다.',
        },
        {
          title: '공시지가가 지지하는 토지 가치',
          body: '높은 개별공시지가가 매매가를 든든히 지지하여 원금 손실 우려가 없습니다.',
        },
      ],
    });
    expect(badCraft.passed).toBe(false);
    expect(badCraft.defects.map((d) => d.code)).toEqual(
      expect.arrayContaining([
        'CRAFT_IM_UNGROUNDED_CERTAINTY',
        'CRAFT_IM_COMPS_DENOMINATOR_MISMATCH',
        'CRAFT_IM_DOWNSIDE_OVERCLAIM',
      ]),
    );
  });
});
