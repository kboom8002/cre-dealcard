import { describe, expect, it } from 'vitest';
import {
  applyBlindAreaColumnHeader,
  buildClosingStepsViewModel,
  buildGalleryFallbackViewModel,
  buildOwnerOccupiedRentRollHeaders,
  buildYieldSharedLabels,
  classifyCompsCardTone,
  normalizeCompsHeader,
  resolveRentRollUnitCaption,
} from '@/domain/building/mobile-im/viewmodel';
import { buildSummaryComplementaryLedgerRows } from '@/domain/building/mobile-im/pptx/builders/summary-ledger-builder';
import { applyImDisclosurePolicyToDeck } from '@/domain/building/mobile-im/pptx/apply-disclosure-policy';

describe('IM v2 ViewModel SSOT', () => {
  it('buildClosingStepsViewModel generates blind, vacant, and posture-specific steps', () => {
    const blindSteps = buildClosingStepsViewModel({ posture: 'income', isBlind: true });
    expect(blindSteps).toHaveLength(3);
    expect(blindSteps[0].desc).toContain('자료번호');
    expect(blindSteps[1].desc).toContain('소재지·공부 사본');

    const devSteps = buildClosingStepsViewModel({ posture: 'development', isBlind: false });
    expect(devSteps[1].desc).toContain('신축 검토안');
    expect(devSteps[2].desc).toContain('필지 경계');

    const vacantSteps = buildClosingStepsViewModel({ posture: 'income', isBlind: false, isAllVacant: true });
    expect(vacantSteps[1].desc).toContain('인근 임대 시세');
  });

  it('buildGalleryFallbackViewModel swaps blind headline and provides 4 checklist cards', () => {
    const blindFb = buildGalleryFallbackViewModel({ isBlind: true });
    const openFb = buildGalleryFallbackViewModel({ isBlind: false });
    expect(blindFb.headline).toContain('NDA 체결 후 별도 제공');
    expect(openFb.headline).toContain('실사 단계에서 확인');
    expect(blindFb.cards).toHaveLength(4);
    expect(blindFb.cards.map((c) => c.accentKind)).toEqual(['brass', 'ink', 'ink', 'brass']);
  });

  it('buildYieldSharedLabels formats R-ONE vs public stats and vacant fallback copy', () => {
    const roneVacant = buildYieldSharedLabels({ hasRoneSeries: true, isFullyVacant: true });
    expect(roneVacant.rightBadgeText).toBe('한국부동산원 R-ONE');
    expect(roneVacant.bottomLeftTitle).toContain('공실 보유비용');
    expect(roneVacant.bottomRightTitle).toContain('신규 임대 검토 핵심');

    const publicLeased = buildYieldSharedLabels({ hasRoneSeries: false, isFullyVacant: false });
    expect(publicLeased.rightBadgeText).toBe('공시지가: 공공통계');
    expect(publicLeased.bottomLeftTitle).toContain('월간 현금흐름');
    expect(publicLeased.bottomRightTitle).toContain('보증금 승계 구조');
  });

  it('rentroll-vm headers, blind override, and unit caption behave deterministically', () => {
    expect(buildOwnerOccupiedRentRollHeaders('pyeong')).toEqual([
      '층',
      '용도 (현황)',
      '점유 주체',
      '사용면적(평)',
      '인도 조건',
    ]);
    expect(
      applyBlindAreaColumnHeader(['층', '임차인', '용도', '임대면적(㎡)', '보증금'], '연면적 구간(㎡)'),
    ).toEqual(['층', '임차인', '용도', '연면적 구간(㎡)', '보증금']);
    expect(resolveRentRollUnitCaption({ isOwnerOccupiedOnly: true, areaUnit: 'sqm' })).toBe('면적 ㎡ 기준');
    expect(resolveRentRollUnitCaption({ isOwnerOccupiedOnly: false, areaUnit: 'pyeong' })).toBe('면적 평 · 금액 만원');
  });

  it('broker-extras-vm normalizes comps header and classifies gap tones', () => {
    expect(normalizeCompsHeader('본건 대비')).toBe('사례 대비');
    expect(normalizeCompsHeader('거래일')).toBe('거래일');
    expect(classifyCompsCardTone('괴리율', '-4.2%')).toBe('negative_gap');
    expect(classifyCompsCardTone('괴리율', '+3.1%')).toBe('positive_gap');
    expect(classifyCompsCardTone('실거래 평균', '1.12억/평')).toBe('neutral');
  });
});

describe('Summary Complementary Ledger Builder', () => {
  it('builds trading ledger rows using normalized snake_case keys within 6-row cap', () => {
    const rows = buildSummaryComplementaryLedgerRows({
      posture: 'trading',
      body: {
        ssot_summary: {
          asking_price_manwon: 1850000,
          land_area_sqm: 480,
          total_gross_area_sqm: 1860,
          bcr_pct: 48.2,
          far_pct: 235,
          built_year: 2016,
          floors_above: 5,
          floors_below: 1,
        },
        floor_leases: [
          { floor: '1층', area_sqm: 220, deposit_manwon: 50000, monthly_rent_manwon: 3200, is_vacant: false },
        ],
      },
      building: { parking_spaces: 12, elevators: 1 },
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(6);
    expect(rows.find(([k]) => k === '보증금 차감 매입가')?.[1]).toBe('180억 원');
    expect(rows.some(([k]) => k === '건폐율 / 용적률')).toBe(true);
    expect(rows.some(([k]) => k === '현행 임대차')).toBe(true);

    const zeroDepRows = buildSummaryComplementaryLedgerRows({
      posture: 'trading',
      body: {
        ssot_summary: {
          asking_price_manwon: 1850000,
          land_area_sqm: 480,
          total_gross_area_sqm: 1860,
        },
        floor_leases: [],
      },
      building: {},
    });
    expect(zeroDepRows.some(([k]) => k === '보증금 차감 매입가')).toBe(false);
  });

  it('includes broker comps gap when available in non-trading posture', () => {
    const rows = buildSummaryComplementaryLedgerRows({
      posture: 'income',
      body: {
        ssot_summary: {
          asking_price_manwon: 1200000,
          land_area_sqm: 340,
          total_gross_area_sqm: 1120,
          bcr_pct: 55,
          far_pct: 198,
          built_year: 2018,
          floors_above: 4,
          floors_below: 1,
        },
      },
      building: {},
      brokerCompsSummaryCards: [{ label: '괴리율', value: '-4.2%' }],
    });
    expect(rows.some(([k, v]) => k === '인근 실거래 대비' && v.includes('-4.2%'))).toBe(true);
    expect(rows.some(([k]) => k === '토지 평당 매매가')).toBe(true);
  });
});

describe('applyImDisclosurePolicyToDeck WeakSet idempotency & no enumerable markers', () => {
  it('masks completion year, land bracket, and leaves zero _blindAntiTriangulated properties on repeated calls', () => {
    const docBody = {
      is_blind: true,
      ssot_summary: {
        completion_year: 2018,
        land_area_sqm: 340,
        total_gross_area_sqm: 912,
        bcr_pct: 55,
        far_pct: 198,
      },
    };
    const dataMap: Record<string, any> = {
      cover: {
        title: '서울시 강남구 역삼동 프라임 빌딩',
        coverSummaryItems: [{ label: '대지 · 연면적', value: '340㎡ / 912㎡' }],
      },
      summary: {
        lead: '2018년 준공, 대지 340㎡ 규모의 우량 자산입니다.',
        metrics: [
          { label: '대지면적', value: '340㎡', sub: '' },
          { label: '연면적', value: '912㎡', sub: '' },
        ],
        points: ['2018년 준공 빌딩입니다.'],
      },
      building: {
        left: {
          rows: [
            ['소재지', '서울특별시 강남구 역삼동 123-45'],
            ['대지면적', '340㎡ (102.9평)'],
            ['연면적', '912㎡ (275.9평)'],
            ['사용승인일', '2018.06.15'],
          ],
        },
      },
      land: {
        overviewRows: [
          ['대지면적', '340㎡ (102.9평)'],
          ['지목', '대'],
        ],
      },
      rentRoll: {
        tableHead: ['층', '임차인', '용도', '임대면적(㎡)', '보증금(만원)', '월임대료(만원)'],
        tableRows: [
          ['1층', '스타벅스', '카페', '180', '10,000', '800'],
          ['2층', '오피스A', '사무실', '220', '8,000', '600'],
        ],
      },
      yieldFormula: { askingPrice: 12_000_000_000, landAreaSqm: 340, gfaSqm: 912 },
      closing: { brokerContact: { company: '테스트중개' } },
    };

    const policy = { hideAddressDetail: true, hideTenantNames: true };
    applyImDisclosurePolicyToDeck(dataMap, policy, docBody, {}, {});
    applyImDisclosurePolicyToDeck(dataMap, policy, docBody, {}, {});

    const serialized = JSON.stringify(dataMap);
    expect(serialized).not.toContain('_blindAntiTriangulated');
    expect(serialized).toContain('2010년대 후반');
    expect(serialized).not.toContain('2010년대 초반');
    expect(serialized).toContain('330~350㎡');
    expect(serialized).not.toContain('스타벅스');
  });
});
