import { describe, expect, it } from 'vitest';
import { parseFloorLeasesFromMemo } from '@/lib/rent-roll/memo-rent-roll-parser';
import {
  buildAuthoritativeImFactSheet,
  buildDeterministicImPointsFallback,
} from '@/domain/building/mobile-im/workspace-ai-enhancer';
import { resolveBrokerCopyAndDefaultPoints } from '@/lib/im-lite/quick-generate/card4-and-markdown-builder';
import { applyImDisclosurePolicyToDeck } from '@/domain/building/mobile-im/pptx/apply-disclosure-policy';

describe('Cycle 1 Wave 2 — T2 P0 B1 lease parsing, multi-floor rent-free, and blind rent-roll guards', () => {
  it('parses B1 bare-amount leases, standalone 지하 jeonse, particle-stripped tenants, and follow-up rent-free notes', () => {
    const b1Parsed = parseFloorLeasesFromMemo('B1 보증금 5천/월 380');
    const b1 = b1Parsed.rows.find((r) => r.floor === 'B1');
    expect(b1).toBeDefined();
    expect(b1?.status).toBe('occupied');
    expect(b1?.depositManwon).toBe(5000);
    expect(b1?.monthlyRentManwon).toBe(380);

    const jeonseParsed = parseFloorLeasesFromMemo('지하는 소리울합주실에서 전세 8천만원');
    const jb1 = jeonseParsed.rows.find((r) => r.floor === 'B1');
    expect(jb1).toBeDefined();
    expect(jb1?.status).toBe('jeonse');
    expect(jb1?.tenantName).toBe('소리울합주실');
    expect(jb1?.depositManwon).toBe(8000);
    expect(jb1?.monthlyRentManwon).toBe(0);

    const multiMemo = [
      '1F 모닝브루커피가 보증금 1억 월 500만',
      '2F 서연치과는 보증금 1억 월 920만',
      '5F 한빛회계법인과 보증금 1억 월 800만',
      '4F 블루핀피트니스에서 보증금 1억 월 700만',
      '2F 렌트프리 3개월, 5F 1개월',
    ].join('\n');
    const parsed = parseFloorLeasesFromMemo(multiMemo);
    expect(parsed.rows.find((r) => r.floor === '1F')?.tenantName).toBe('모닝브루커피');
    expect(parsed.rows.find((r) => r.floor === '1F')?.use).toBe('카페');
    expect(parsed.rows.find((r) => r.floor === '2F')?.tenantName).toBe('서연치과');
    expect(parsed.rows.find((r) => r.floor === '2F')?.use).toBe('치과');
    expect(parsed.rows.find((r) => r.floor === '2F')?.rentFreeMonths).toBe(3);
    expect(parsed.rows.find((r) => r.floor === '5F')?.tenantName).toBe('한빛회계법인');
    expect(parsed.rows.find((r) => r.floor === '5F')?.rentFreeMonths).toBe(1);
    expect(parsed.rows.find((r) => r.floor === '4F')?.tenantName).toBe('블루핀피트니스');
  });

  it('lists distinct multi-floor rent-free terms instead of collapsing to "연 1개월"', () => {
    const input = {
      address: '서울 마포구 동교동',
      title: '동교동 근린생활시설 제안서',
      posture: 'income' as const,
      askingPriceManwon: 770000,
      landAreaSqm: 137.2,
      gfaSqm: 426.11,
      totalDepositManwon: 22000,
      totalRentManwon: 1817,
      rentFreeAnnualDeductionManwon: 1939,
      rentRollSummary:
        '1F 카페 보 10,000만/월 815만 렌트프리 연 2개월 | 2F 의원 보 5,000만/월 309만 렌트프리 연 1개월 | 3F 사무실 보 7,000만/월 693만',
    };
    const factSheet = buildAuthoritativeImFactSheet(input);
    const pts = buildDeterministicImPointsFallback(input, factSheet);
    const yieldBody = pts[1]?.body || '';
    expect(yieldBody).toContain('1F 연 2개월');
    expect(yieldBody).toContain('2F 연 1개월');
    expect(yieldBody).toContain('2.66%');
    expect(yieldBody).not.toMatch(/\s연 1개월 렌트프리 반영 시/);
  });

  it('aggregates annual rent-free deduction across all rent-free rows in card4-and-markdown-builder', () => {
    const res = resolveBrokerCopyAndDefaultPoints({
      body: {},
      posture: 'core_income',
      brokerExtras: undefined,
      derivedRegion: '마포구 동교동',
      totalMonthlyRentManwon: 1817,
      effectiveMonthlyRentManwon: 1817,
      effectiveDepositManwon: 22000,
      effectiveLandSqm: 137.2,
      effectiveGfaSqm: 426.11,
      priceNum: 770000,
      safeRentRoll: [
        {
          floor: '1F',
          tenantName: '카페',
          depositManwon: 10000,
          monthlyRentManwon: 815,
          rentFreeMonths: 2,
        },
        {
          floor: '2F',
          tenantName: '의원',
          depositManwon: 5000,
          monthlyRentManwon: 309,
          rentFreeMonths: 1,
        },
        {
          floor: '3F',
          tenantName: '사무실',
          depositManwon: 7000,
          monthlyRentManwon: 693,
        },
      ],
    });
    expect(res.defaultPoints[1]).toContain('1층 연 2개월');
    expect(res.defaultPoints[1]).toContain('2층 연 1개월');
    expect(res.defaultPoints[1]).toContain('1,939만 원 차감');
    expect(res.defaultPoints[1]).toContain('2.66%');
  });

  it('never substitutes building GFA for missing rent-roll leased areas and never masks "미확인" as "임차업종"', () => {
    const dataMap: Record<string, unknown> = {
      rentRoll: {
        tableHead: ['층', '임차인', '업종', '임대면적(㎡)', '보증금(만원)', '월임대료(만원)', '관리비(만원)', '월합계(만원)', '비고'],
        tableRows: [
          ['1F', '모닝브루커피', '카페', '-', '10,000', '500', '50', '550', '-'],
          ['2F', '서연치과', '치과', '-', '10,000', '920', '0', '920', '-'],
          ['3F', '한빛회계법인', '사무실', '-', '10,000', '800', '0', '800', '-'],
          ['6F', '미확인', '미확인', '-', '미확인', '미확인', '미확인', '미확인', '-'],
          ['B1', '미확인', '미확인', '-', '미확인', '미확인', '미확인', '미확인', '-'],
        ],
      },
    };
    const docBody = {
      ssot_summary: {
        address: '서울 마포구 동교동 998-1',
        gross_floor_area_sqm: 426.11,
      },
      rent_roll: [
        { floor: '1F', tenant: '모닝브루커피', use: '카페' },
        { floor: '6F', tenant: '미확인', use: '미확인' },
        { floor: 'B1', tenant: '미확인', use: '미확인' },
      ],
    };

    applyImDisclosurePolicyToDeck(
      dataMap,
      { preset: 'dong_only', hideAddressDetail: true, hideTenantNames: true, hideExactArea: true },
      docBody,
    );

    const rr = dataMap.rentRoll as {
      blindTotalAreaLabel?: string;
      tableRows: unknown[][];
    };
    // Building GFA 426.11㎡ must NOT leak as "약 330~495" leased area total when all row areas are '-'
    expect(rr.blindTotalAreaLabel).toBeUndefined();

    // Numeric columns containing "미확인" must stay "미확인", never replaced with "임차업종"
    const row6F = rr.tableRows[3];
    const rowB1 = rr.tableRows[4];
    expect(row6F[4]).toBe('미확인');
    expect(row6F[5]).toBe('미확인');
    expect(row6F[6]).toBe('미확인');
    expect(row6F[7]).toBe('미확인');
    expect(rowB1[4]).toBe('미확인');
    expect(rowB1[5]).toBe('미확인');
    expect(rowB1[6]).toBe('미확인');
    expect(rowB1[7]).toBe('미확인');
  });
});
