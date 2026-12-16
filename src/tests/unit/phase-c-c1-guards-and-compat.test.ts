import { describe, expect, it } from 'vitest';
import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
import { evaluateNationalPlanningArticle84 } from '@/domain/building/mobile-im/municipal-zoning-ordinance';
import {
  POSTURE_LEGAL_ONE_LINERS,
  extractCommonSiteRiskFlags,
  hasVerifiedFullVacancy,
  resolveSafeYieldDenominators,
} from '@/domain/building/mobile-im/viewmodel/posture-v25/fact-guards';
import { resolveBasicImLayoutProfile } from '@/domain/building/mobile-im/pptx/basic-im-layout-profile';
import { buildDeckSequence } from '@/domain/building/mobile-im/pptx/deck-sequencer';
import { resolveClientLocationSignals } from '@/domain/building/mobile-im/broker-extras';
import { checkOutputInvariants, errorsOf } from '@/domain/building/mobile-im/quality/output-invariants';
import { resolveKoreanChapterLabel } from '@/domain/building/mobile-im/pptx/imlib';
import { buildA23YieldFormula } from '@/domain/building/mobile-im/pptx/archetypes/a23-yield-formula';
import { renderYieldSlide } from '@/domain/building/mobile-im/pdf/slides/yield-slide';
import { applyImDisclosurePolicyToDeck } from '@/domain/building/mobile-im/pptx/apply-disclosure-policy';
import { findSlideHygieneFindings } from '@/lib/qa/im-coevolution-l0-linter';

describe('Phase C Wave C1 — 법령 P0 교정 · 사실 가드 · 위생 패치 · 프로파일 골격', () => {
  it('C1-1 Article 84 boundary conditions (=330, >330, roadside strip 660, green mixed)', () => {
    const eq330 = evaluateNationalPlanningArticle84({
      pnu: '1168010100107360001',
      totalAreaSqm: 1000,
      zoningShares: [
        { zone: '준주거지역', areaSqm: 670, sharePct: 67 },
        { zone: '제3종일반주거지역', areaSqm: 330, sharePct: 33 },
      ],
    });
    expect(eq330?.rule).toBe('article84_weighted_under_limit');
    expect(eq330?.weightedBcrPct).toBe(56.7);
    expect(eq330?.weightedFarPct).toBe(350.5);

    const gt330 = evaluateNationalPlanningArticle84({
      pnu: '1168010100107360001',
      totalAreaSqm: 1000,
      zoningShares: [
        { zone: '준주거지역', areaSqm: 669, sharePct: 66.9 },
        { zone: '제3종일반주거지역', areaSqm: 331, sharePct: 33.1 },
      ],
    });
    expect(gt330?.rule).toBe('article84_separate_over_limit');
    expect(gt330?.weightedBcrPct).toBeUndefined();
    expect(gt330?.weightedFarPct).toBeUndefined();

    const strip660 = evaluateNationalPlanningArticle84({
      pnu: '1168010100107360001',
      totalAreaSqm: 1660,
      isRoadsideStripCommercial: true,
      zoningShares: [
        { zone: '일반상업지역', areaSqm: 1000, sharePct: 60.2 },
        { zone: '제3종일반주거지역', areaSqm: 660, sharePct: 39.8 },
      ],
    });
    expect(strip660?.rule).toBe('article84_weighted_under_limit');
    expect(strip660?.summary).toContain('660㎡ 이하');

    const greenMixed = evaluateNationalPlanningArticle84({
      pnu: '1168010100107360001',
      totalAreaSqm: 1000,
      zoningShares: [
        { zone: '일반상업지역', areaSqm: 800, sharePct: 80 },
        { zone: '자연녹지지역', areaSqm: 200, sharePct: 20 },
      ],
    });
    expect(greenMixed?.rule).toBe('article84_green_separate');
    expect(greenMixed?.weightedFarPct).toBeUndefined();
  });

  it('C1-2 hasVerifiedFullVacancy rejects empty, owner-use, integrated 0-won lease rows and accepts only confirmed full vacancy', () => {
    expect(hasVerifiedFullVacancy([])).toBe(false);
    expect(hasVerifiedFullVacancy([{ floor: '1F', lease_state: '자가사용', rent_manwon: 0, deposit_manwon: 0 }])).toBe(false);
    expect(
      hasVerifiedFullVacancy([
        { floor: '1F', tenant_name: 'OO카페', rent_manwon: 500, deposit_manwon: 5000, lease_state: '임대중' },
        { floor: 'B1', tenant_name: 'OO카페(통합)', rent_manwon: 0, deposit_manwon: 0, lease_state: '임대중' },
      ]),
    ).toBe(false);
    expect(
      hasVerifiedFullVacancy([
        { floor: '1F', tenant_name: '공실', rent_manwon: 0, deposit_manwon: 0, lease_state: '공실' },
        { floor: '2F', tenant_name: '공실', rent_manwon: 0, deposit_manwon: 0, lease_state: '공실' },
      ]),
    ).toBe(true);
  });

  it('C1-2 resolveSafeYieldDenominators blocks P<=D and hides P-D yield when deposit is unconfirmed', () => {
    const unconfirmed = resolveSafeYieldDenominators({
      askingPriceKrw: 10_000_000_000,
      depositConfirmed: false,
      annualRentKrw: 360_000_000,
    });
    expect(unconfirmed.grossYieldOnPricePct).toBe(3.6);
    expect(unconfirmed.grossYieldNetOfDepositPct).toBeNull();
    expect(unconfirmed.blockedReason).toBe('deposit_unconfirmed');

    const priceLteDep = resolveSafeYieldDenominators({
      askingPriceKrw: 500_000_000,
      depositKrw: 500_000_000,
      depositConfirmed: true,
      annualRentKrw: 36_000_000,
    });
    expect(priceLteDep.grossYieldNetOfDepositPct).toBeNull();
    expect(priceLteDep.blockedReason).toBe('price_lte_deposit');

    const valid = resolveSafeYieldDenominators({
      askingPriceKrw: 10_000_000_000,
      depositKrw: 1_000_000_000,
      depositConfirmed: true,
      annualRentKrw: 360_000_000,
    });
    expect(valid.grossYieldOnPricePct).toBe(3.6);
    expect(valid.grossYieldNetOfDepositPct).toBe(4.0);
    expect(valid.blockedReason).toBeNull();
  });

  it('C1-4 extractCommonSiteRiskFlags stays silent for clean commercial assets and flags abnormal violation/residential/mechanical parking', () => {
    expect(
      extractCommonSiteRiskFlags({
        buildingRegister: { hasViolation: false, mainPurpose: '제2종근린생활시설', selfParkingCount: 8, mechanicalParkingCount: 0 },
      }),
    ).toEqual([]);

    const abnormal = extractCommonSiteRiskFlags({
      buildingRegister: { hasViolation: true, mainPurpose: '근린생활시설·단독주택', selfParkingCount: 2, mechanicalParkingCount: 6 },
    });
    expect(abnormal.map((f) => f.key)).toEqual(['violation', 'mixed_residential', 'mechanical_parking']);
    expect(POSTURE_LEGAL_ONE_LINERS.development.numeric).toContain('조례 기준');
  });

  it('C1-6 layout profile defaults to v2.0 and preserves all 5 posture sequences in credeal_basic', () => {
    expect(resolveBasicImLayoutProfile(null)).toBe('v2.0');
    expect(resolveBasicImLayoutProfile({ broker_extras: { layout_profile: 'v2.5' } })).toBe('v2.5');

    const baseOpts = {
      preset: 'credeal_basic',
      grade: 'B' as const,
      dataAvailability: { hasRentRoll: true, hasPhotos: true, hasCadastralMap: true },
    };
    expect(buildDeckSequence({ ...baseOpts, posture: 'income' }).map((s) => s.dataKey)).toEqual([
      'cover', 'summary', 'building', 'location', 'land', 'rentRoll', 'yieldFormula', 'gallery', 'closing',
    ]);
    expect(buildDeckSequence({ ...baseOpts, posture: 'owner_occupied' }).map((s) => s.dataKey)).toEqual([
      'cover', 'summary', 'building', 'location', 'land', 'rentRoll', 'gallery', 'closing',
    ]);
    expect(buildDeckSequence({ ...baseOpts, posture: 'development' }).map((s) => s.dataKey)).toEqual([
      'cover', 'summary', 'building', 'location', 'land', 'gallery', 'closing',
    ]);
    expect(buildDeckSequence({ ...baseOpts, posture: 'trading' }).map((s) => s.dataKey)).toEqual([
      'cover', 'summary', 'building', 'location', 'land', 'gallery', 'closing',
    ]);
    expect(buildDeckSequence({ ...baseOpts, posture: 'operating' }).map((s) => s.dataKey)).toEqual([
      'cover', 'summary', 'building', 'location', 'land', 'gallery', 'closing',
    ]);
  });

  it('H-01 ~ H-07 hygiene invariants remove complement share pairs, NDA suffix repetition, chapter/title dup, and Seoul regex score forgery', async () => {
    // H-07: no regex-based '우수' grade for unverified Gangnam address
    const signals = resolveClientLocationSignals(null, '서울 강남구 역삼동 736-1');
    expect(signals.every((s) => s.grade === '확인 필요')).toBe(true);

    // H-06: resolveKoreanChapterLabel never outputs identical title text for chapter kicker
    expect(resolveKoreanChapterLabel('6', 'Rent Roll', '층별 임대차 현황')).not.toContain('층별 임대차 현황');

    // H-05: strictDuplicateSentence upgrades repeated >=15 char sentence to error
    const strictViolations = errorsOf(
      checkOutputInvariants(['● 중개인입력 · 연간 운영 가정입니다.\n● 중개인입력 · 연간 운영 가정입니다.'], {
        strictDuplicateSentence: true,
      }),
    );
    expect(strictViolations.some((v) => v.id === 'DUPLICATE_SENTENCE')).toBe(true);

    // H-01 & H-02 & H-03 on A23 PPTX and Vector PDF yield slide
    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    const sampleYieldData = {
      askingPrice: 18_500_000_000,
      askingPriceKrw: 18_500_000_000,
      totalDeposit: 900_000_000,
      depositKrw: 900_000_000,
      annualRent: 648_000_000,
      annualRentKrw: 648_000_000,
      netInvestment: 17_600_000_000,
      capRateAsIs: 3.68,
      landAreaSqm: 480,
      grossFloorAreaSqm: 1860,
      gfaSqm: 1860,
      landPriceHistory: {
        latestYear: 2026,
        latestPricePerSqm: 12_710_000,
        cagrPct: 4.3,
        history: [
          { year: '2022', pricePerSqm: 10_740_000 },
          { year: '2026', pricePerSqm: 12_710_000 },
        ],
      },
    };
    await buildA23YieldFormula({ pres, slideNum: 7, data: sampleYieldData, docno: 'IM-TEST', grade: 'B', provenance: {} });
    const buf = (await pres.write({ outputType: 'nodebuffer' })) as Buffer;
    const zip = await JSZip.loadAsync(buf);
    const slideXml = await zip.file('ppt/slides/slide1.xml')!.async('string');
    expect(slideXml).not.toContain('보증금 차감 매입가 비중');
    expect(slideXml).not.toContain('보증금 비중');

    const pdfHtml = renderYieldSlide(7, 'YIELD', '수익률', sampleYieldData, 'IM-TEST');
    expect(pdfHtml).not.toContain('보증금 차감 매입가 비중');
    expect(pdfHtml).not.toContain('보증금 비중');
    expect((pdfHtml.match(/연면적 평당 매매가/g) ?? []).length).toBeLessThanOrEqual(1);

    // H-04: blind disclosure drops repeated (세부 ... NDA 후 공개) cell suffixes
    const blindMap: Record<string, any> = {
      cover: { title: '서울시 강남구 근생 빌딩' },
      building: { left: { sub: '', rows: [['사용승인일', '2018.03.10'], ['층수', '지하 1층 / 지상 5층']] } },
      land: { buildingCoverageRatio: 48, floorAreaRatio: 198, overviewRows: [] },
    };
    applyImDisclosurePolicyToDeck(
      blindMap,
      { hideAddressDetail: true, hideTenantNames: true },
      { is_blind: true, ssot_summary: { land_area_sqm: 340, total_gross_area_sqm: 910, bcr_pct: 48, far_pct: 198 } },
      { address: '서울 강남구 역삼동 736-1', land_area_sqm: 340, total_area_sqm: 910 },
    );
    const bldgText = JSON.stringify(blindMap.building.left.rows);
    expect(bldgText).not.toContain('NDA 후 공개');
    expect(blindMap.land.blindDensityLabel).toBeTruthy();
    expect(blindMap.land.blindDensityLabel).not.toContain('NDA 후 공개');
  });

  it('C1-3 L0 slide hygiene detects COMPLEMENT_PAIR, >=3x NDA/vacant, kicker dup, and unverified 순수익률', () => {
    const dirtyFindings = findSlideHygieneFindings('UNIT-DIRTY', 'pptx', [
      '제5장 · 층별 임대차 현황 층별 임대차 현황 보증금 차감 매입가 비중 97% 보증금 비중 3% NDA 후 공개 A NDA 후 공개 B NDA 후 공개 C 전 층 공실 D 전 층 공실 E 전 층 공실 F 운영비 차감 전 순수익률 4.1%',
    ]);
    expect(dirtyFindings.some((f) => f.evidence?.includes('보증금 차감 매입가 비중'))).toBe(true);
    expect(dirtyFindings.some((f) => f.evidence?.includes('전 층 공실 × 3'))).toBe(true);
    expect(dirtyFindings.some((f) => f.evidence?.includes('NDA 후 공개 × 3'))).toBe(true);
    expect(dirtyFindings.some((f) => f.message.includes('키커와 제목 중복'))).toBe(true);
    expect(dirtyFindings.some((f) => f.message.includes('순수익률'))).toBe(true);

    const cleanFindings = findSlideHygieneFindings('UNIT-CLEAN', 'html', [
      '제5장 · 점유 현황 점유 및 인도 현황 전 층 공실 기준 승계 보증금 0원 약·구간 표기 항목은 NDA 후 공개 임대수익률 (운영비 차감 전) 3.8%',
    ]);
    expect(cleanFindings).toHaveLength(0);
  });
});
