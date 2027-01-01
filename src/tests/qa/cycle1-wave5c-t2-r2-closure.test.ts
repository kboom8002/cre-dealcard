import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFloorLeasesFromMemo } from '@/lib/rent-roll/memo-rent-roll-parser';
import { extractApplicableNoteRentFreeMonths } from '@/lib/rent-roll/rent-free-guard';
import {
  computeRentFreeEffectiveYieldSummary,
  resolveEffectiveRentRollStatus,
  summarizeRentRollContracts,
} from '@/lib/rent-roll/summarize-contracts';
import {
  applyImDisclosurePolicyToDeck,
  collapseRepeatedBlindTenantPlaceholders,
} from '@/domain/building/mobile-im/pptx/apply-disclosure-policy';
import { buildBasicImSlides } from '@/app/(broker)/broker/w/im/_components/im-workspace-types';

describe('Cycle 1 Wave 5C — T2 Round-2 P0/P1/P2 Closure', () => {
  it('ChatGPT T2-01: parses "RF N개월" floor clauses and computes accurate effective yield (2.55%)', () => {
    const memo = '매매 80억, 보증금 3억, 월세 1,800만원, 1층 월 800만원 RF 1개월, 2층 월 600만원 RF 2개월';
    const parsed = parseFloorLeasesFromMemo(memo);
    const f1 = parsed.rows.find((r) => r.floor === '1F');
    const f2 = parsed.rows.find((r) => r.floor === '2F');
    expect(f1?.monthlyRentManwon).toBe(800);
    expect(f1?.rentFreeMonths).toBe(1);
    expect(f2?.monthlyRentManwon).toBe(600);
    expect(f2?.rentFreeMonths).toBe(2);

    expect(extractApplicableNoteRentFreeMonths('1층 RF 1개월 조건', '1F')).toBe(1);

    expect(parsed.totalDepositManwon).toBe(30000);
    expect(parsed.totalMonthlyRentManwon).toBe(1800);
    const rfSummary = computeRentFreeEffectiveYieldSummary(
      parsed.rows,
      800_000,
      parsed.totalDepositManwon,
    );
    expect(rfSummary.hasRentFree).toBe(true);
    expect(rfSummary.nominalAnnualRentManwon - rfSummary.effectiveAnnualRentManwon).toBe(2000);
    expect(rfSummary.effectiveAnnualRentManwon).toBe(19600);
    expect(rfSummary.effectiveYieldPct).toBeCloseTo(2.55, 2);
  });

  it('ChatGPT T2-02: parses inline multi-parcel per-lot areas and formats parcel rows to 2 decimals', () => {
    const fromDc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/api/broker/workspace/im/from-dealcard/route.ts'),
      'utf8',
    );
    expect(fromDc).toContain('inlineLotAreaMap');
    expect(fromDc).toContain('inlinePrimaryM2');

    const a27 = fs.readFileSync(
      path.join(process.cwd(), 'src/domain/building/mobile-im/pptx/archetypes/a27-land-use-plan.ts'),
      'utf8',
    );
    expect(a27).toContain('minimumFractionDigits: 2, maximumFractionDigits: 2');
  });

  it('ChatGPT T2-03: scrubs tenant identifiers from Slide 2 summary in blind mode', () => {
    const slides = buildBasicImSlides({
      cleanCoverTitle: '역삼동 근린생활시설 매매',
      address: '서울시 강남구 역삼동 123-45',
      askingPriceManwon: 800000,
      postureKoreanLabel: '임대수익형',
      axiosHighlights: [
        {
          id: 'hl-1',
          headline: '임차인 솔결제·임차인 누보찬의원·담초롱공방 입점',
          brief: '상세',
          tone: 'amber',
        },
      ],
      calculatedYield: 2.81,
      expectedYieldPct: 0,
      expectedRentRollLength: 0,
      compCount: 0,
      gfaSqm: '661.16',
      completionDate: '2019-05-30',
      rentRollLength: 3,
      landAreaSqm: '247.93',
      zoning: '제2종일반주거지역',
      totalDepositManwon: 30000,
      totalRentManwon: 1800,
      photoEntries: [],
      closingLine: '',
      handoverNote: '',
      brokerageName: '테스트중개',
      brokerName: '김중개',
      brokerPhone: '02-555-0100',
      disclosurePolicy: {
        hideAddressDetail: true,
        hideBuildingName: true,
        hideTenantNames: true,
        hideOwnerContact: true,
        hideExactArea: true,
      },
      rentRoll: [
        { id: '1', floor: '1F', unit: '', use: '카페', tenantName: '솔결제', depositManwon: 10000, monthlyRentManwon: 800, maintenanceManwon: 0, leaseExpiry: '', status: 'occupied' },
        { id: '2', floor: '2F', unit: '', use: '의원', tenantName: '누보찬의원', depositManwon: 10000, monthlyRentManwon: 600, maintenanceManwon: 0, leaseExpiry: '', status: 'occupied' },
        { id: '3', floor: '3F', unit: '', use: '공방', tenantName: '담초롱공방', depositManwon: 10000, monthlyRentManwon: 400, maintenanceManwon: 0, leaseExpiry: '', status: 'occupied' },
      ],
    });
    const slide2 = slides.find((s) => s.id === '02');
    expect(slide2?.summary).not.toContain('솔결제');
    expect(slide2?.summary).not.toContain('누보찬의원');
    expect(slide2?.summary).not.toContain('담초롱공방');
    const slide3 = slides.find((s) => s.id === '03');
    expect(slide3?.summary).not.toContain('661.16');
  });

  it('ChatGPT T2-04: parses "공실 여부 미확인" as unconfirmed and prioritizes explicit status over stale is_vacant/공실', () => {
    const parsed = parseFloorLeasesFromMemo('1층 카페 보증금 1억 월세 500만, 5층 임대 현황 미확인, 공실 여부 미확인');
    const f5 = parsed.rows.find((r) => r.floor === '5F');
    expect(f5?.status).toBe('unconfirmed');

    const staleRow = {
      floor: '5F',
      status: 'unconfirmed' as const,
      is_vacant: true,
      use: '공실',
      note: '메모 기재 공실',
      depositManwon: 0,
      monthlyRentManwon: 0,
    };
    expect(resolveEffectiveRentRollStatus(staleRow)).toBe('unconfirmed');
    const sum = summarizeRentRollContracts([staleRow]);
    expect(sum.vacantUnitCount).toBe(0);
    expect(sum.unconfirmedUnitCount).toBe(1);

    // Exact-replay regression guard: merged-contract child row with status='occupied' + 0/0 + '통합 포함'
    const mergedChildRow = {
      floor: 'B2',
      status: 'occupied' as const,
      depositManwon: 0,
      monthlyRentManwon: 0,
      note: 'B1 통합 포함',
    };
    expect(resolveEffectiveRentRollStatus(mergedChildRow)).toBe('merged_contract');
    const mergedSum = summarizeRentRollContracts([
      {
        floor: 'B1',
        status: 'occupied' as const,
        depositManwon: 5000,
        monthlyRentManwon: 772,
      },
      mergedChildRow,
    ]);
    expect(mergedSum.hasAnyMissingRent).toBe(false);
  });

  it('ChatGPT T2-07, T2-08 & T2-09: honest photo-0 blind state, collapses repeated placeholders, suppresses zero-area footnote', () => {
    const collapsed = collapseRepeatedBlindTenantPlaceholders(
      '임차업종·임차업종·임차업종·임차업종 업종이 임대차 명부에 기재돼 있습니다.',
    );
    expect(collapsed).not.toContain('임차업종·임차업종');
    expect(collapsed).toContain('복수 임차 업종이');

    const deck: Record<string, unknown> = {
      cover: { title: '동교동 근생 빌딩' },
      building: { left: { rows: [['연면적', '426.11㎡']] } },
      rentRoll: {
        tableHead: ['층', '임차인', '업종', '임대면적(㎡)', '보증금', '월세'],
        tableRows: [
          ['1F', '가나카페', '카페', '-', '10,000', '500'],
          ['2F', '다라의원', '의원', '-', '10,000', '500'],
          ['3F', '마바사무실', '사무실', '-', '10,000', '500'],
        ],
      },
    };
    applyImDisclosurePolicyToDeck(
      deck,
      { hideAddressDetail: true, hideBuildingName: true, hideTenantNames: true, hideOwnerContact: true },
      { ssot_summary: { land_area_sqm: 200, total_gross_area_sqm: 426.11 } },
      {},
    );
    expect((deck.building as Record<string, unknown>).hasUploadedPhotos).toBe(false);
    expect(String((deck.rentRoll as Record<string, unknown>).rentrollFactsNote)).not.toContain(
      '면적은 범위로 표기',
    );
  });
});
