/**
 * @file src/tests/qa/im-6combo-posture-disclosure-matrix.test.ts
 * @description Permanent 3-Posture × 2-Disclosure = 6-Combo IM Matrix Regression Gate.
 *
 * Exercises the real sibling pipeline end-to-end with ZERO network:
 *   extractPureBuildingFacts → buildBasicImDocument → buildSsotSummaryAndPptxSections
 *   → posture-builders (owner_occupied / development / loan <1억 boundary)
 *   → deepScrubBlindImPayloadForPublic (for dong_only_blind combos)
 *   → normalizeTerminology
 */

import { describe, expect, it } from 'vitest';
import { extractPureBuildingFacts } from '@/domain/building/im-core/facts';
import { buildBasicImDocument } from '@/domain/building/im-core/basic-im-document';
import { buildSsotSummaryAndPptxSections } from '@/lib/im-lite/quick-generate/card4-and-markdown-builder';
import {
  buildDevelopmentCostProps,
  buildLoanFromIncome,
  buildOwnerOccupiedPlanProps,
} from '@/domain/building/mobile-im/pptx/binder/posture-builders';
import { deepScrubBlindImPayloadForPublic } from '@/lib/im-lite/deep-blind-ssr-scrubber';
import { resolveImDisclosurePolicy } from '@/domain/building/mobile-im/disclosure-policy';
import { normalizeTerminology } from '@/domain/building/mobile-im/terminology-normalizer';
import {
  formatManwonKoConstitution,
  SUB_EOK_FORBIDDEN_RE,
} from '@/domain/editorial/cre-editorial-lexicon-ssot';

interface FixtureSpec {
  id: 'income' | 'owner_occupied' | 'development';
  buildingId: string;
  title: string;
  address: string;
  roadAddress: string;
  dongAddress: string;
  region: string;
  askingPriceManwon: number;
  landSqm: number;
  gfaSqm: number;
  floorsAbove: number;
  floorsBelow: number;
  monthlyRentManwon: number;
  depositManwon: number;
  vacancyPct: number;
  ownerName: string;
  ownerPhone: string;
  tenantName?: string;
  floorLeases: Array<Record<string, any>>;
  forbiddenLotToken: string;
  forbiddenBuildingToken: string;
  forbiddenPhoneToken: string;
  forbiddenTenantToken?: string;
}

const FIXTURES: FixtureSpec[] = [
  {
    id: 'income',
    buildingId: '11111111-1111-4111-8111-111111111111',
    title: '더파크빌딩',
    address: '서울특별시 마포구 동교동 189-6',
    roadAddress: '서울특별시 마포구 양화로 189-6',
    dongAddress: '서울특별시 마포구 동교동',
    region: '마포·홍대',
    askingPriceManwon: 770_000,
    landSqm: 137.2,
    gfaSqm: 426.11,
    floorsAbove: 4,
    floorsBelow: 2,
    monthlyRentManwon: 609,
    depositManwon: 20_000,
    vacancyPct: 0,
    ownerName: '김대표',
    ownerPhone: '010-9876-5432',
    tenantName: '스타벅스',
    floorLeases: [
      { floor: '1F', tenant: '스타벅스', depositManwon: 5000, monthlyRentManwon: 300, status: 'leased' },
      { floor: '2F', tenant: '일반사무실', depositManwon: 3000, monthlyRentManwon: 309, rentFreeMonths: 1, status: 'leased' },
      { floor: '3F', tenant: '주거임차인', depositManwon: 12000, monthlyRentManwon: 0, isJeonse: true, status: 'leased' },
    ],
    forbiddenLotToken: '189-6',
    forbiddenBuildingToken: '더파크빌딩',
    forbiddenPhoneToken: '010-9876-5432',
    forbiddenTenantToken: '스타벅스',
  },
  {
    id: 'owner_occupied',
    buildingId: '22222222-2222-4222-8222-222222222222',
    title: '하이테크타워',
    address: '서울특별시 강서구 마곡동 798-3',
    roadAddress: '서울특별시 강서구 마곡중앙로 798-3',
    dongAddress: '서울특별시 강서구 마곡동',
    region: '마곡·강서',
    askingPriceManwon: 1_200_000,
    landSqm: 495.87,
    gfaSqm: 1_719.01,
    floorsAbove: 6,
    floorsBelow: 1,
    monthlyRentManwon: 0,
    depositManwon: 0,
    vacancyPct: 0,
    ownerName: '박회장',
    ownerPhone: '010-1234-5678',
    floorLeases: [
      { floor: '1F', tenant: '미확인', depositManwon: 0, monthlyRentManwon: 0, status: 'unconfirmed' },
      { floor: '2F', tenant: '미확인', depositManwon: 0, monthlyRentManwon: 0, status: 'unconfirmed' },
      { floor: '3F', tenant: '미확인', depositManwon: 0, monthlyRentManwon: 0, status: 'unconfirmed' },
    ],
    forbiddenLotToken: '798-3',
    forbiddenBuildingToken: '하이테크타워',
    forbiddenPhoneToken: '010-1234-5678',
  },
  {
    id: 'development',
    buildingId: '33333333-3333-4333-8333-333333333333',
    title: '방이구옥빌딩',
    address: '서울특별시 송파구 방이동 45-8',
    roadAddress: '서울특별시 송파구 오금로 45-8',
    dongAddress: '서울특별시 송파구 방이동',
    region: '송파·잠실',
    askingPriceManwon: 280_000,
    landSqm: 181.82,
    gfaSqm: 132.23,
    floorsAbove: 2,
    floorsBelow: 0,
    monthlyRentManwon: 0,
    depositManwon: 0,
    vacancyPct: 100,
    ownerName: '이대표',
    ownerPhone: '010-5555-6666',
    floorLeases: [
      { floor: '1F', tenant: '공실', depositManwon: 0, monthlyRentManwon: 0, status: 'vacant', isVacant: true },
    ],
    forbiddenLotToken: '45-8',
    forbiddenBuildingToken: '방이구옥빌딩',
    forbiddenPhoneToken: '010-5555-6666',
  },
];

const DISCLOSURE_MODES = ['detailed', 'dong_only_blind'] as const;

describe('IM 3-Posture × 2-Disclosure (6-Combo) Constitutional Regression Matrix', () => {
  it('formatManwonKoConstitution obeys Constitution §3 across sub-1억, multi-억, and 1조+ boundaries', () => {
    expect(formatManwonKoConstitution(5_200)).toBe('5,200만 원');
    expect(formatManwonKoConstitution(9_999)).toBe('9,999만 원');
    expect(formatManwonKoConstitution(10_000)).toBe('1억 원');
    expect(formatManwonKoConstitution(12_350)).toBe('1억 2,350만 원');
    expect(formatManwonKoConstitution(100_000_000)).toBe('1조 원');
    expect(formatManwonKoConstitution(105_000_000)).toBe('1조 500억 원');
    expect(formatManwonKoConstitution(0)).toBe('');
    expect(formatManwonKoConstitution(null)).toBe('');
    expect(formatManwonKoConstitution(5_200)).not.toMatch(SUB_EOK_FORBIDDEN_RE);
  });

  it('terminology-normalizer does NOT rewrite natural "임대차 승계" into robotic hardcoded phrase', () => {
    const res = normalizeTerminology('현 임대차 승계 조건을 검토합니다.');
    expect(res.text).not.toContain('기존 임대차계약 포괄 승계');
    expect(res.text).toContain('임대차 승계');
  });

  it('loan builder avoids 0.xx억 when annual interest / equity / sublease deposit < 1억', () => {
    const loan = buildLoanFromIncome('', [], {
      asking_price_manwon: 15_000, // 1억 5,000만
      monthly_rent_manwon: 50,
      loan_scenario: { ltv_pct: 40, interest_pct: 4.5, term_years: 5 },
    });
    const text = JSON.stringify(loan);
    expect(text).not.toMatch(SUB_EOK_FORBIDDEN_RE);
    expect(text).toContain('6,000만 원'); // loan = 40% of 1.5억
    expect(text).toContain('9,000만 원'); // equity = 60% of 1.5억
  });

  for (const fx of FIXTURES) {
    for (const mode of DISCLOSURE_MODES) {
      it(`combo [${fx.id} × ${mode}] satisfies Constitution §1, §2, §3, §5`, () => {
        const policy = resolveImDisclosurePolicy(
          mode === 'dong_only_blind'
            ? {
                hideAddressDetail: true,
                hideBuildingName: true,
                hideOwnerContact: true,
                hideTenantNames: true,
              }
            : {
                hideAddressDetail: false,
                hideBuildingName: false,
                hideOwnerContact: false,
                hideTenantNames: false,
              },
        );

        const rawBody: Record<string, any> = {
          title: fx.title,
          address: fx.address,
          buildingName: fx.title,
          asking_price_manwon: fx.askingPriceManwon,
          land_area_sqm: fx.landSqm,
          total_gross_area_sqm: fx.gfaSqm,
          monthly_rent_manwon: fx.monthlyRentManwon,
          total_deposit_manwon: fx.depositManwon,
          vacancy_pct: fx.vacancyPct,
          investment_posture: fx.id,
          floor_leases: fx.floorLeases,
          sellerContact: {
            name: fx.ownerName,
            phone: fx.ownerPhone,
          },
          occupancySpec:
            fx.id === 'owner_occupied'
              ? { hasSublease: true, subleaseDepositManwon: 5_000, subleaseRentManwon: 200 }
              : undefined,
          developmentSpec:
            fx.id === 'development'
              ? { targetScalePyung: 15, constructionCostPerPyung: 500 } // <1억 공사비 경계
              : undefined,
        };

        const facts = extractPureBuildingFacts(rawBody);
        const basicDoc = buildBasicImDocument(facts, { releaseTier: 'fact_om' });

        const ssotBuilt = buildSsotSummaryAndPptxSections({
          body: rawBody,
          cleanAddress: fx.address,
          resolvedRoadAddress: fx.roadAddress,
          resolvedJibunAddress: fx.address,
          resolvedPnu: '1144012100101890006',
          resolvedAllPnus: ['1144012100101890006'],
          resolvedTitle: fx.title,
          canonicalUse: fx.id === 'owner_occupied' ? '업무시설' : '근린생활시설',
          derivedRegion: fx.region,
          priceNum: fx.askingPriceManwon,
          exactEokDisplay: formatManwonKoConstitution(fx.askingPriceManwon),
          effectiveMonthlyRentManwon: fx.monthlyRentManwon,
          effectiveDepositManwon: fx.depositManwon,
          totalMaintManwon: 0,
          effectiveLandSqm: fx.landSqm,
          effectiveGfaSqm: fx.gfaSqm,
          resolvedSizeSignal: fx.id === 'owner_occupied' ? '약 500평대' : '약 100평대',
          effectiveZoning: '제2종일반주거지역',
          resolvedLandCategory: '대',
          effectiveCompletionDate: '2018-05-01',
          effectiveFloorsAbove: fx.floorsAbove,
          effectiveFloorsBelow: fx.floorsBelow,
          rawBcrPct: 55,
          bcrPct: 55,
          rawFarPct: 195,
          farPct: 195,
          parkingSpaces: 0,
          elevators: 0,
          rawMainPurposeInput: fx.id === 'owner_occupied' ? '업무시설' : '근린생활시설',
          effectiveOfficialLandPriceWonSqm: 10_000_000,
          resolvedParcels: [],
          vacancyPct: fx.vacancyPct,
          capRatePct: 0,
          grossYieldPct:
            fx.monthlyRentManwon > 0
              ? Number((((fx.monthlyRentManwon * 12) / (fx.askingPriceManwon - fx.depositManwon)) * 100).toFixed(2))
              : 0,
          handoverNote: fx.id === 'owner_occupied' ? '잔금 시 전층 명도' : '',
          closingLine: '실사 확인 후 조건 협의 가능합니다.',
          legacyPosture: fx.id,
          facts,
          mappedFloorLeases: fx.floorLeases.map((fl) => ({
            ...fl,
            unit_label: fl.floor,
            tenant_name: fl.tenant,
            area_pyeong: 30,
            deposit_manwon: fl.depositManwon ?? 0,
            rent_manwon: fl.monthlyRentManwon ?? 0,
            lease_end: '미확인',
            lease_state: fl.status ?? 'unconfirmed',
          })),
          defaultPoints: [
            `${fx.region} 입지 자산`,
            fx.id === 'owner_occupied' ? '잔금 시 전층 명도 검토' : '임대 현황 실사 확인 필요',
            '공적장부 기준 검토 대상',
          ],
          liveLocationPoi: null,
          defaultComps: [],
          liveDbComps: [],
        });

        const postureProps =
          fx.id === 'owner_occupied'
            ? buildOwnerOccupiedPlanProps(rawBody, { area_signal: fx.dongAddress })
            : fx.id === 'development'
              ? buildDevelopmentCostProps(rawBody, { area_signal: fx.dongAddress })
              : buildLoanFromIncome('', [], {
                  ...rawBody,
                  loan_scenario: { ltv_pct: 50, interest_pct: 4.5, term_years: 5 },
                });

        const combinedPayload: Record<string, any> = {
          ...rawBody,
          ssot_summary: ssotBuilt.ssotSummary,
          basicDoc,
          postureProps,
          disclosure_policy: policy,
          address: mode === 'dong_only_blind' ? fx.dongAddress : fx.address,
        };

        const finalPayload =
          mode === 'dong_only_blind'
            ? deepScrubBlindImPayloadForPublic(combinedPayload, fx.buildingId, policy, [rawBody])
            : combinedPayload;

        const serialized = JSON.stringify(finalPayload);

        // 1) Constitution §3: Zero `0.xx억`
        expect(serialized).not.toMatch(SUB_EOK_FORBIDDEN_RE);

        // 2) Constitution §2: Zero forbidden `Cap Rate (` / `총임대...순영업(NOI)` / `자본환원율`
        expect(serialized).not.toMatch(/Cap Rate\s*\(/i);
        expect(serialized).not.toMatch(/총임대[^\n"]{0,20}순영업\(NOI\)/);
        expect(serialized).not.toContain('기존 임대차계약 포괄 승계');

        // 3) Owner-occupied all-unconfirmed honesty (Constitution §5)
        if (fx.id === 'owner_occupied') {
          expect(serialized).not.toContain('(만실)');
          expect(serialized).not.toContain('전층 만실');
          expect(serialized).not.toContain('-6.75%');
          expect(serialized).not.toContain('간판 설치권) 확보');
          expect(serialized).not.toContain('승강기 설비 완비');
          expect(serialized).not.toContain('명도 일정 및 조건 협의 확약');
        }

        // 4) Constitution §1: Zero blind-token leaks across all 3 dong_only_blind combos
        if (mode === 'dong_only_blind') {
          expect(serialized).not.toContain(fx.forbiddenLotToken);
          expect(serialized).not.toContain(fx.forbiddenBuildingToken);
          expect(serialized).not.toContain(fx.forbiddenPhoneToken);
          if (fx.forbiddenTenantToken) {
            expect(serialized).not.toContain(fx.forbiddenTenantToken);
          }
        }
      });
    }
  }
});
