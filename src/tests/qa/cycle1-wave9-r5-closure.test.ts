import { describe, expect, it } from 'vitest';
import {
  findNarrowOrExactAreaLeakages,
  validateBlindPoints,
} from '@/lib/deal-card/blind-guard';
import {
  projectPublicDealCardDisplay,
  reconcileDealCardHeadlineWithUse,
} from '@/lib/deal-card/readiness';
import { extractMemoRedactionChips } from '@/lib/deal-card/memo-redaction-chips';
import { mergePrivateEntities } from '@/lib/deal-card/private-entity-extractor';
import { ensureMemoLeaseConstraintsInPoints } from '@/lib/deal-card/memo-pairing';
import { getFieldStrengthTagsForPosture } from '@/lib/deal-card/field-strength-tags';
import {
  isSummaryRentRollRow,
  reconcileImMemoLlmWithRegex,
} from '@/lib/im-lite/llm-im-memo-extractor';
import { deepScrubBlindImPayloadForPublic } from '@/lib/im-lite/deep-blind-ssr-scrubber';
import {
  bracketYearDecadeLabel,
  collapseRepeatedBlindTenantPlaceholders,
} from '@/domain/building/mobile-im/disclosure-policy';
import { projectImDisplaySnapshot } from '@/domain/building/mobile-im/im-snapshot-projector';
import { buildVacancyCompact } from '@/domain/building/mobile-im/pptx/binder/archetype-builders';
import { computeRentRollColumnWidths } from '@/domain/building/mobile-im/pptx/archetypes/a24-rentroll-stacking';
import { parseFloorLeasesFromMemo } from '@/lib/rent-roll/memo-rent-roll-parser';

describe('Cycle 1 Wave 9 (IMP-049..052) — R5 P0/P1 Closure', () => {
  it('IMP-049: guards 2010년대 against parcel masking, bands/blocks 98평 headline, fixes 모래빛제과/공실로/모노그라운드', () => {
    // Claude T1-04: "성수동 2010년대 준공 사옥" must NOT trigger parcel masking
    const decadeBlind = validateBlindPoints(['성수동 2010년대 준공 사옥']);
    expect(decadeBlind.isValid).toBe(true);

    // Claude T1-01 P0: standalone exact "98평" flagged by leakage scanner & banded by public projection
    const hits = findNarrowOrExactAreaLeakages('연남동 98평 개발부지', {
      area: '토지 50~100평',
      areaMode: 'band',
      landAreaPyung: 98.2,
    });
    expect(hits.some((h) => h.includes('98평'))).toBe(true);

    const projected = projectPublicDealCardDisplay({
      posture: 'value_add',
      region: '마포구 연남동',
      use: '신축부지',
      landAreaPyung: 98.2,
      headline: '연남동 98평 근생 신축부지',
      points: ['지층 전세 1억대', '철거 예정', '3층 공실'],
    });
    expect(projected.headline).not.toContain('98평');
    expect(projected.headline).not.toContain('개발부지 신축부지');
    expect(projected.headline).toContain('신축부지');
    expect(reconcileDealCardHeadlineWithUse('연남동 근생 신축부지', '신축부지')).toBe('연남동 신축부지');

    // ChatGPT T1-03 & Claude T1-02: 모래빛제과는 -> 모래빛제과, 공실로 ignored, 브랜드사옥 모노그라운드 captured
    const memo = '1층 모래빛제과는 월 300만, 4~5층 공실로 부분 공실, 브랜드사옥 모노그라운드 매각';
    const chips = extractMemoRedactionChips(memo);
    const merged = mergePrivateEntities(memo);
    expect(chips.some((c) => c.token === '모래빛제과')).toBe(true);
    expect(chips.some((c) => c.token === '모래빛제')).toBe(false);
    expect(chips.some((c) => c.token === '공실로')).toBe(false);
    expect(merged.tenants).not.toContain('공실로');
    expect(chips.some((c) => c.kind === 'building' && c.token === '모노그라운드')).toBe(true);
    expect(merged.buildingNames).toContain('모노그라운드');

    // ChatGPT T1-01/02 & Claude T1-06/09: rent-free kept, no spurious 4층 일부 공실, no dev_evict when 명도 협의 필요
    const pts = ensureMemoLeaseConstraintsInPoints(
      '계약 월세 1,817만원, 2층 렌트프리 2개월, 현재 실수납 990만원, 3층 전세 1억, 4층 공실로 부분 공실',
      ['1·2층 월세와 3층 전세 임대 구성', '4층 일부 공실, 신규 임대 여력', '4층 추가 임대 시 수익 개선 여력'],
      { posture: 'income' },
    );
    expect(pts.join(' ')).toContain('렌트프리');
    expect(pts.join(' ')).not.toContain('4층 일부 공실');

    const devPts = ensureMemoLeaseConstraintsInPoints(
      '지층 전세 1억 8천, 1층 렌트프리 1개월, 3층 공실',
      ['신축부지', '3층 공실, 신규 임대 여력', '배후 상권'],
      { posture: 'value_add' },
    );
    expect(devPts.join(' ')).not.toContain('신규 임대 여력');

    const devTags = getFieldStrengthTagsForPosture('value_add', '명도 협의 필요');
    expect(devTags.some((t) => t.id === 'dev_evict')).toBe(false);
  });

  it('IMP-050: strips 전층 합계 rows, enforces deterministic 128억 over 10x-wrong LLM 12.8억, parses mgmt fee', () => {
    expect(isSummaryRentRollRow({ floor: '전층 합계', unit: '건물 전체' })).toBe(true);
    expect(isSummaryRentRollRow({ floor: '1F', unit: '' })).toBe(false);

    const parsedMemo = parseFloorLeasesFromMemo(
      '1층 카페 보증금 7,000만 월세 1,000만 관리비 70만, 2층 사무실 보증금 5,000만 월세 817만 관리비 54만',
    );
    expect(parsedMemo.rows[0]?.maintenanceManwon).toBe(70);
    expect(parsedMemo.rows[1]?.maintenanceManwon).toBe(54);

    const reconciled = reconcileImMemoLlmWithRegex({
      llm: {
        parcels: [],
        totalLandAreaSqm: 200,
        totalGfaSqm: 500,
        askingPriceManwon: 128_000, // 10x-wrong LLM drop-zero (12.8억 instead of 128억)
        floorsAbove: 4,
        floorsBelow: 0,
        parkingCount: 3,
        elevatorCount: 1,
        completionYear: 2019,
        zoning: '제2종일반주거지역',
        buildingName: null,
        floorLeases: [
          {
            floor: '1F',
            tenant_type: '카페',
            deposit_manwon: 7000,
            rent_manwon: 1000,
            mgmt_fee_manwon: 70,
            lease_state: '임대중',
            is_vacant: false,
          },
          {
            floor: '전층 합계',
            tenant_type: '임대 합계',
            deposit_manwon: 7000,
            rent_manwon: 1000,
            mgmt_fee_manwon: 0,
            lease_state: '임대중',
            is_vacant: false,
          },
        ],
      },
      regexExtracted: { askingPriceManwon: 1_280_000 },
      regexLeases: parsedMemo,
    });
    expect(reconciled.askingPriceManwon).toBe(1_280_000);
    expect(reconciled.leases.rows.some((r) => r.floor === '전층 합계')).toBe(false);
    expect(reconciled.leases.totalMonthlyRentManwon).toBe(1817);
    expect(reconciled.leases.rows.find((r) => r.floor === '1F')?.maintenanceManwon).toBe(70);
  });

  it('IMP-051: deepScrubBlindImPayloadForPublic strips exact specs from SSR payload and attaches blindSnapshot', () => {
    const raw = {
      address: '서울특별시 마포구 서교동 371-8',
      landArea: 512.37,
      totalArea: 1684.92,
      parkingCount: 12,
      approvalDate: '2014-05-10',
      parcels: [
        { jibun: '서교동 371-8', areaM2: 301.12 },
        { jibun: '서교동 371-9', areaM2: 211.25 },
      ],
      ssot_summary: {
        address: '서울특별시 마포구 서교동 371-8',
        asking_price_manwon: 1_420_000,
        land_area_sqm: 512.37,
        total_gross_area_sqm: 1684.92,
        parking_count: 12,
        completion_date: '2014-05-10',
      },
      sections: [
        {
          section_type: 'building',
          markdown: '| 사용승인일 | 2014 |\n| 주차 | 총 12대 |',
        },
      ],
      enrichment: {
        buildingRegister: { platArea: 512.37, totalArea: 1684.92, useAprDay: '20140510' },
      },
    };
    const scrubbed = deepScrubBlindImPayloadForPublic(raw, 'bld-test-1', {
      hideAddressDetail: true,
      hideTenantNames: true,
      hideBuildingName: true,
      hideOwnerContact: true,
    }) as Record<string, any>;
    const serialized = JSON.stringify(scrubbed);
    expect(serialized).not.toContain('512.37');
    expect(serialized).not.toContain('1684.92');
    expect(serialized).not.toContain('301.12');
    expect(serialized).not.toContain('211.25');
    expect(serialized).not.toContain('총 12대');
    expect(serialized).not.toContain('"2014"');
    expect(scrubbed.blindSnapshot).toBeTruthy();
    expect(scrubbed.blindSnapshot.approvalDateDisplay).toBe('2010년대 중반');
    expect(scrubbed.blindSnapshot.parkingElevatorRow?.[1]).toContain('10대 이상');

    // PublicImDocument camelCase shape (ssotSummary + basicImDocument.facts + enrichment.buildingRegister)
    const publicDocShape = {
      pnu: '1144012000103710008',
      ssotSummary: {
        address: '서울특별시 마포구 서교동 371-8',
        asking_price_manwon: 1_420_000,
        land_area_m2: 512.37,
        total_gross_area_m2: 1684.92,
      },
      basicImDocument: {
        facts: {
          land: { landAreaSqm: 512.37, zoning: '제2종일반주거지역' },
          building: { totalGrossAreaSqm: 1684.92, parkingSpaces: 12, completionDate: '2014-05-10' },
          transaction: { askingPriceKrw: 14_200_000_000 },
        },
      },
      enrichment: {
        buildingRegister: { platArea: 512.37, totalArea: 1684.92, useAprDay: '20140510', parkingCount: 12 },
        landUsePlan: { zoningDistrict: '제2종일반주거지역' },
      },
    };
    const scrubbedPublic = deepScrubBlindImPayloadForPublic(publicDocShape, 'bld-test-2', {
      hideAddressDetail: true,
      hideTenantNames: true,
      hideBuildingName: true,
      hideOwnerContact: true,
    }) as Record<string, any>;
    const pubJson = JSON.stringify(scrubbedPublic);
    for (const forbiddenKey of [
      '"parkingSpaces"',
      '"completionDate"',
      '"landAreaSqm"',
      '"totalGrossAreaSqm"',
      '"land_area_m2"',
      '"total_gross_area_m2"',
      '"buildingRegister"',
      '"landUsePlan"',
    ]) {
      expect(pubJson).not.toContain(forbiddenKey);
    }
    expect(pubJson).not.toContain('1144012000103710008');
    expect(scrubbedPublic.blindSnapshot.landDisplay).not.toBe('-');
    expect(scrubbedPublic.blindSnapshot.grossDisplay).not.toBe('-');
    expect(scrubbedPublic.blindSnapshot.landUnitDisplay).not.toBe('-');
    expect(scrubbedPublic.blindSnapshot.gfaUnitDisplay).not.toBe('-');
    expect(scrubbedPublic.blindSnapshot.approvalDateDisplay).toBe('2010년대 중반');
    expect(scrubbedPublic.blindSnapshot.parkingElevatorRow?.[1]).toContain('10대 이상');
    expect(scrubbedPublic.blindSnapshot.hasBuildingRegister).toBe(true);
    expect(scrubbedPublic.blindSnapshot.hasValidPnu).toBe(true);
  });

  it('IMP-052: unifies decade labels, excludes unconfirmed from vacancy%, collapses blind tenants, guards currency widths', () => {
    // Claude T2-06: 2014 -> 2010년대 중반 across both helper & snapshot projector
    expect(bracketYearDecadeLabel(2014)).toBe('2010년대 중반');
    const snap = projectImDisplaySnapshot(
      { ssot_summary: { completion_date: '2014-06-01' } },
      'blind',
    );
    expect(snap.approvalDateDisplay).toBe('2010년대 중반');

    // ChatGPT T2-05: 4F unconfirmed 96.11㎡ excluded from vacant rows & denominator
    const vacCompact = buildVacancyCompact([
      { floor: '1F', area_sqm: 100, status: 'occupied' },
      { floor: '2F', area_sqm: 100, status: 'occupied' },
      { floor: '3F', area_sqm: 50, status: 'vacant', is_vacant: true },
      { floor: '4F', area_sqm: 96.11, status: 'unconfirmed', lease_state: '미확인' },
    ]);
    expect(vacCompact).toContain('20.0%');
    expect(vacCompact).toContain('미확인 1호실 제외');

    // Claude T2-05: repeated blind tenant placeholders collapse cleanly
    expect(
      collapseRepeatedBlindTenantPlaceholders('임차업종·임차업종·임차업종·임차업종·임차업종이 층을 나눠 사용'),
    ).toBe('복수 임차인이 층을 나눠 사용');

    // ChatGPT T2-09: currency total column gets bold margin so "29,000" / "2,817" never wrap
    const widths = computeRentRollColumnWidths(
      ['층', '임차인', '보증금', '월임대료', '월합계', '비고'],
      [['합계', '4개 호실', '29,000', '2,817', '2,817', '-']],
      9.0,
      8.5,
      8.0,
    );
    expect(widths[2]).toBeGreaterThanOrEqual(0.72);
    expect(widths[3]).toBeGreaterThanOrEqual(0.72);
    expect(widths[4]).toBeGreaterThanOrEqual(0.72);
  });
});
