import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyStudioSlideOverrides,
} from '@/domain/building/mobile-im/pptx/studio-overrides-applier';
import { buildBasicImSlideDefaults } from '@/domain/building/pptx-studio/studio-service';
import {
  buildDisclosureDenyTokens,
  buildExportLeakBlockedPayload,
  isGenericAssetOrRegionBuildingLabel,
} from '@/domain/building/mobile-im/export-leak-scanner';
import { extractMemoExactAddressAndPrice } from '@/lib/deal-card/memo-pairing';
import { parseFloorLeasesFromMemo } from '@/lib/rent-roll/memo-rent-roll-parser';
import { stripTrailingKoreanParticle } from '@/lib/deal-card/memo-redaction-chips';
import {
  isUnconfirmedLeaseRow,
  summarizeLeaseOccupancy,
} from '@/domain/building/mobile-im/lease-vacancy';
import { applyImDisclosurePolicyToDeck } from '@/domain/building/mobile-im/pptx/apply-disclosure-policy';
import { renderRentRollSlide } from '@/domain/building/mobile-im/pdf/slides/rentroll-slide';
import { renderPreparedDeckToVectorHtml } from '@/domain/building/mobile-im/pdf/basic-im-vector-html';
import { buildSummaryAutoMetrics } from '@/domain/building/mobile-im/pptx/builders/summary-metrics-builder';

const readSrc = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('Cycle 1 Wave 6 — Claude T2 R2 14-Finding Closure (IMP-036..038)', () => {
  it('T2-01: applyStudioSlideOverrides never parses "(월 3,140만 원)" as annualRent (×12 unit integrity)', () => {
    const dataMap: Record<string, any> = {
      yieldFormula: {
        askingPrice: 16_800_000_000,
        totalDeposit: 930_000_000,
        annualRent: 376_800_000,
        capRateAsIs: 2.37,
        yieldSet: {
          grossYieldNetOfDeposit: 2.37,
          stabilized: null,
        },
      },
    };
    applyStudioSlideOverrides([], dataMap, {
      _studioSlideOverrides: {
        yield: {
          annualRent: '3.77억 원/년 (월 3,140만 원)',
          askingPrice: '168억 원',
          totalDeposit: '0.93억 원 (93,000만 원)',
          stabilizedAssumption: '공실 해소 및 주변 시세 재계약 가정 시 기대 수익률',
          yieldNotes: '연 수익률 (보증금 제외) = 연 임대료 ÷ (매매 희망가 − 총 보증금)',
        },
      },
    });

    // Must stay ~3.77억 원 (376,800,000), NEVER collapse to 31,400,000 (0.19%)
    expect(dataMap.yieldFormula.annualRent).toBeGreaterThanOrEqual(370_000_000);
    expect(dataMap.yieldFormula.annualRent).not.toBe(31_400_000);
    // Unedited default Studio stabilizedAssumption must NOT leak onto PDF/PPTX
    expect(dataMap.yieldFormula.stabilizedAssumption).toBeUndefined();
  });

  it('T2-02: buildBasicImSlideDefaults keeps 실투자 수익률 nominal and exposes rentFreeEffectiveYield separately', () => {
    const defaults = buildBasicImSlideDefaults('논현동 임대형 빌딩 제안서', {
      ssot_summary: {
        asking_price_manwon: 1_680_000, // 168억
        total_deposit_manwon: 93_000, // 9.3억 -> net 158.7억
        monthly_rent_total_krw: 31_400_000, // 3,140만 -> annual 3.768억 -> 2.37%
      },
      floor_leases: [
        { floor: '1F', tenant_name: '카페모모랑', use: '카페', deposit_manwon: 10_000, rent_manwon: 1_100, status: 'occupied' },
        { floor: '2F', tenant_name: '서울바른치과', use: '치과', deposit_manwon: 10_000, rent_manwon: 640, rent_free_months: 2, status: 'occupied' },
        { floor: '6F', tenant_name: '유앤정법무법인', use: '법무', deposit_manwon: 10_000, rent_manwon: 800, rent_free_months: 1, status: 'occupied' },
        { floor: '3F', tenant_name: '넥스트루프', use: '임대 중', deposit_manwon: 50_000, rent_manwon: 0, status: 'jeonse' },
        { floor: '4F', tenant_name: '기타', use: '사무실', deposit_manwon: 13_000, rent_manwon: 600, status: 'occupied' },
      ],
    });

    expect(defaults.yield.capRateBase).toBe('2.37%');
    expect(defaults.yield.rentFreeEffectiveYield).toBe('2.24%');
    expect(defaults.yield.stabilizedAssumption).toBe('');
    expect(defaults.yield.annualRent).toContain('3억 7,680만 원');
    expect(defaults.yield.annualRent).toContain('월 3,140만 원');
  });

  it('T2-03 & T2-10: memo parser separates area/particle from tenant brand and blind deck scrubs all brands', () => {
    expect(stripTrailingKoreanParticle('넥스트루프에게')).toBe('넥스트루프');

    const parsed = parseFloorLeasesFromMemo(
      '1층 64평 카페모모랑 보증금 1억 월세 800만\n2층 81평 서울바른치과 보증금 1억 월세 700만\n3층 81평 넥스트루프에게 전세 5억\n5층 81평 공실',
    );
    const f3 = parsed.rows.find((r) => r.floor === '3F');
    const f5 = parsed.rows.find((r) => r.floor === '5F');
    expect(f3).toBeDefined();
    expect(f3?.tenantName).toBe('넥스트루프');
    expect(f3?.status).toBe('jeonse');
    expect(f3?.areaPyeong).toBe(81);
    expect(f3?.areaSqm).toBeCloseTo(267.77, 1);
    expect(f3?.use).not.toContain('넥스트루프');
    expect(f5?.status).toBe('vacant');
    expect(f5?.areaPyeong).toBe(81);

    // Blind disclosure policy scrubs prefixed/particle-attached legacy tenant names too
    const dataMap: Record<string, any> = {
      cover: { title: '논현동 임대형 빌딩 제안서', address: '서울 강남구 논현동 271-43' },
      summary: {
        keyPoints: [
          '약 50~100평 카페모모랑·약 50~100평 서울바른치과·약 50~100평 넥스트루프에게·약 50~100평 유앤정법무법인 업종이 임대차 명부에 기재돼 있습니다.',
        ],
      },
    };
    applyImDisclosurePolicyToDeck(
      dataMap,
      { hideAddressDetail: true, hideTenantNames: true, hideBuildingName: true },
      {
        ssot_summary: { address: '서울 강남구 논현동 271-43' },
        floor_leases: [
          { floor: '1F', tenant_name: '64평 카페모모랑', use: '카페' },
          { floor: '2F', tenant_name: '81평 서울바른치과', use: '치과' },
          { floor: '3F', tenant_name: '81평 넥스트루프에게', use: '임대 중' },
          { floor: '6F', tenant_name: '81평 유앤정법무법인', use: '법무·사무실' },
        ],
      },
    );
    const blindPoint = String(dataMap.summary.keyPoints[0]);
    expect(blindPoint).not.toContain('카페모모랑');
    expect(blindPoint).not.toContain('서울바른치과');
    expect(blindPoint).not.toContain('넥스트루프');
    expect(blindPoint).not.toContain('유앤정법무법인');

    // Web IM viewer also scrubs blind highlights
    const viewerSrc = readSrc('src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx');
    expect(viewerSrc).toContain('collapseRepeatedBlindTenantPlaceholders');
    expect(viewerSrc).toContain('isGenericAssetOrRegionBuildingLabel(explicitProperName)');
  });

  it('T2-05 & T2-12: generic proposal titles are not flagged as proprietary building names; real memo building names are captured', () => {
    expect(isGenericAssetOrRegionBuildingLabel('논현동 임대형 빌딩 제안서')).toBe(true);
    expect(isGenericAssetOrRegionBuildingLabel('역삼동 수익형 꼬마빌딩 투자설명서')).toBe(true);
    expect(isGenericAssetOrRegionBuildingLabel('세림스퀘어빌딩')).toBe(false);

    const memoRes = extractMemoExactAddressAndPrice(
      '강남구 논현동 두 필지(271-43, 271-44), 세림스퀘어빌딩, 대지 합 132.7평, 3종일반주거, 매매가 168억',
    );
    expect(memoRes.buildingName).toBe('세림스퀘어빌딩');

    const deny = buildDisclosureDenyTokens({
      docBody: {
        floor_leases: [{ floor: '3F', tenant_name: '81평 넥스트루프에게', use: '임대 중' }],
      },
      policy: { hideAddressDetail: true, hideTenantNames: true, hideBuildingName: true },
    });
    expect(deny.tenantNameTokens).toContain('넥스트루프');

    // Category-diversified 422 payload keeps tenantName alongside buildingName hits
    const payload = buildExportLeakBlockedPayload({
      ok: false,
      format: 'pdf',
      scannedUnits: 9,
      hits: [
        ...Array.from({ length: 12 }, (_, i) => ({
          category: 'buildingName' as const,
          token: '세림스퀘어빌딩',
          location: `pdf:page${i + 1}`,
        })),
        { category: 'tenantName', token: '넥스트루프', location: 'pdf:page5' },
      ],
    });
    expect(payload.locations.some((l) => l.category === 'tenantName')).toBe(true);
  });

  it('T2-06: extracts parenthesized multi-lots, shorthand 3종일반주거, and prevents "0㎡ (0평)"', () => {
    const res = extractMemoExactAddressAndPrice(
      '강남구 논현동 두 필지(271-43, 271-44), 대지 합 132.7평, 3종일반주거, 매매가 168억',
    );
    expect(res.extraParcelLots).toEqual(expect.arrayContaining(['271-43', '271-44']));
    expect(res.zoning).toBe('제3종일반주거지역');
    expect(res.landAreaSqm).toBeCloseTo(438.68, 0);

    const cardBuilderSrc = readSrc('src/lib/im-lite/quick-generate/card4-and-markdown-builder.ts');
    expect(cardBuilderSrc).toContain("effectiveLandSqm > 0 ? `${effectiveLandSqm.toLocaleString()}㎡ (${cleanLandPyDisplay}평)` : '확인 중'");
    const qgStoreSrc = readSrc('src/lib/im-lite/quick-generate-store.ts');
    expect(qgStoreSrc).toContain("params.landAreaSqm > 0 ? `${params.landAreaSqm.toLocaleString()}㎡ (${facts.land.landAreaPyeong}평)` : '확인 중'");
  });

  it('T2-09: preserves one-time rent-free end-date without fabricating recurring "연 N개월"', () => {
    const parsed = parseFloorLeasesFromMemo(
      '2층 보증금 1억 월세 640만\n6층 보증금 1억 월세 800만\n2F 렌트프리 2개월(올해 2월 말까지), 6F 1개월(1월 말까지)',
    );
    const f2 = parsed.rows.find((r) => r.floor === '2F');
    const f6 = parsed.rows.find((r) => r.floor === '6F');
    expect(f2?.rentFreeMonths).toBe(2);
    expect(f2?.note).toContain('2월 말까지');
    expect(f2?.note).toContain('일회성');
    expect(f2?.note).not.toContain('연 2개월');
    expect(f6?.rentFreeMonths).toBe(1);
    expect(f6?.note).toContain('1월 말까지');
    expect(f6?.note).not.toContain('연 1개월');

    const enhancerSrc = readSrc('src/domain/building/mobile-im/workspace-ai-enhancer.ts');
    expect(enhancerSrc).toContain('첫해 일회성');
  });

  it('T2-11: unifies confirmed unit count (6/7) and single-denominator vacancy rate (16.7%)', () => {
    const leases = [
      { floor: '1F', status: 'occupied', deposit_manwon: 10000, rent_manwon: 800 },
      { floor: '2F', status: 'occupied', deposit_manwon: 8000, rent_manwon: 600 },
      { floor: '3F', status: 'jeonse', deposit_manwon: 50000, rent_manwon: 0 },
      { floor: '4F', status: 'occupied', deposit_manwon: 6000, rent_manwon: 500 },
      { floor: '5F', status: 'vacant', deposit_manwon: 0, rent_manwon: 0 },
      { floor: '6F', status: 'occupied', deposit_manwon: 8000, rent_manwon: 700 },
      { floor: 'B1', status: 'unconfirmed', lease_state: '미확인', deposit_manwon: 0, rent_manwon: 0 },
    ];
    expect(isUnconfirmedLeaseRow(leases[6])).toBe(true);
    const occ = summarizeLeaseOccupancy(leases);
    expect(occ.total).toBe(6);
    expect(occ.unconfirmed).toBe(1);
    expect(occ.vacant).toBe(1);
    expect(occ.vacancyPct).toBe(16.7);

    const summaryRes = buildSummaryAutoMetrics({
      posture: 'income',
      body: { ssot_summary: { asking_price_manwon: 1_680_000, vacancy_pct: 14.3 }, floor_leases: leases },
      building: {},
    });
    const vacCard = summaryRes.metrics.find((m) => m.label === '공실 현황');
    expect(vacCard?.value).toBe('16.7%');
    expect(vacCard?.sub).toContain('확인된 6개 호실 기준');

    const html = renderRentRollSlide(
      6,
      'RENT ROLL',
      '층별 임대차 현황',
      {
        areaInputUnit: 'sqm',
        tableHead: ['층', '임차인', '용도', '임대면적', '전용면적', '보증금', '월임대료', '관리비', '월합계', '비고'],
        tableRows: [
          ['6F', 'A사', '사무실', '100', '-', '8,000', '700', '-', '700', '-'],
          ['5F', '공실', '공실', '100', '-', '-', '-', '-', '-', '공실'],
          ['4F', 'B사', '사무실', '100', '-', '6,000', '500', '-', '500', '-'],
          ['3F', 'C사', '전세', '100', '-', '50,000', '0', '-', '0', '전세'],
          ['2F', 'D사', '치과', '100', '-', '8,000', '600', '-', '600', '-'],
          ['1F', 'E사', '카페', '100', '-', '10,000', '800', '-', '800', '-'],
          ['B1', '미확인', '미확인', '-', '-', '-', '-', '-', '-', '미확인'],
        ],
      },
      'DOC-TEST',
    );
    expect(html).toContain('확인 6/7호실 (미확인 1호실 제외)');
    expect(html).not.toContain('7개 호실 (5/6 확인)');
  });

  it('T2-04, T2-07, T2-08, T2-13, T2-14: Studio parity, no double-mask, ledger gating, honest rent roll & slide numbering', async () => {
    const previewSrc = readSrc(
      'src/app/(broker)/broker/basic-im-studio/[buildingId]/components/SlidePreview.tsx',
    );
    const editorSrc = readSrc(
      'src/app/(broker)/broker/basic-im-studio/[buildingId]/components/SlideEditor.tsx',
    );
    const slideCardSrc = readSrc(
      'src/app/(broker)/broker/w/im/_components/ImSlideVisualCard.tsx',
    );

    // T2-08: no destructive digit-to-비공개 double masking
    expect(previewSrc).not.toContain("replace(/\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*(?:평|㎡)/g, '비공개')");
    // T2-04: ImSlideVisualCard hides exact GFA in blind mode
    expect(slideCardSrc).toContain('resolvedDisclosure.hideAddressDetail');
    expect(slideCardSrc).toContain('formatCanonicalBlindAreaBand(numericGfaSqm)');
    // T2-07: 공부확인 & V-World gated by hasVerifiedLedger
    expect(previewSrc).toContain('hasVerifiedLedger');
    expect(previewSrc).toContain('공적장부 확인 전');
    // T2-13: no fabricated '즉시 입주', unconfirmed handled in editor & preview
    expect(previewSrc).not.toContain('공실 (즉시 입주)');
    expect(previewSrc).toContain("isJeonse\n            ? '전세'");
    expect(editorSrc).toContain("isUnconfirmed\n                        ? '미확인'");
    // T2-14: no internal R-ONE dev note on Studio slide canvas
    expect(previewSrc).not.toContain('PPTX 다운로드 시 권역 R-ONE 통계 반영');
    expect(previewSrc).toContain('권역 지가변동률 자료 준비 중');
    expect(editorSrc).toContain('PPTX/PDF 다운로드 시 자동 연동됩니다.');

    // T2-14: PDF vector HTML slide numbering counts Cover=01, Summary=02, Overview=03
    const html = await renderPreparedDeckToVectorHtml(
      {
        editorialEdition: 'institutional_standard',
        theme: { bg: 'FFFFFF', tint: 'F8FAFC', ink: '0F172A', ink2: '1E293B', body: '334155', mute: '64748B', line: 'CBD5E1', accent: 'B8860B', accentD: '784E00', accentT: 'F9EED2' } as any,
        sequence: [
          { archetype: 'A01', kicker: 'COVER', title: '표지', dataKey: 'cover' },
          { archetype: 'A02', kicker: 'SUMMARY', title: '요약', dataKey: 'summary' },
          { archetype: 'A04', kicker: 'PROPERTY OVERVIEW', title: '물건 개요', dataKey: 'building' },
        ],
        dataMap: {
          cover: { title: '논현동 임대형 빌딩 제안서' },
          summary: { metrics: [], keyPoints: ['요약 포인트'] },
          building: { left: { rows: [['대지면적', '438.68㎡']] } },
        },
        docno: 'CREDEAL-TEST',
        input: { doc: { title: '논현동 임대형 빌딩 제안서', body: {} } } as any,
      } as any,
      { embedFonts: false },
    );
    expect(html).toContain('data-slide-num="2"');
    expect(html).toContain('data-slide-num="3"');
    expect(html).not.toContain('data-slide-num="1"');
  });
});
