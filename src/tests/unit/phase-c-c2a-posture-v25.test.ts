import { describe, expect, it } from 'vitest';
import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
import { buildDeckSequence } from '@/domain/building/mobile-im/pptx/deck-sequencer';
import { resolveBasicImLayoutProfile } from '@/domain/building/mobile-im/pptx/basic-im-layout-profile';
import { normalizeV25FloorTableRows } from '@/domain/building/mobile-im/viewmodel/posture-v25/layout-spec';
import { buildIncomeRentrollPanelVm } from '@/domain/building/mobile-im/viewmodel/posture-v25/income-rentroll-panel-vm';
import { buildVacancySplitVm } from '@/domain/building/mobile-im/viewmodel/posture-v25/vacancy-split-vm';
import {
  buildHqOccupancyVm,
  classifyHqHandoverBucket,
} from '@/domain/building/mobile-im/viewmodel/posture-v25/hq-occupancy-vm';
import { buildHqCostCompareVm } from '@/domain/building/mobile-im/viewmodel/posture-v25/hq-cost-compare-vm';
import { buildA28HqOccupancy } from '@/domain/building/mobile-im/pptx/archetypes/a28-hq-occupancy';
import { renderHqOccupancySlide } from '@/domain/building/mobile-im/pdf/slides/hq-occupancy-slide';
import { buildA23YieldFormula } from '@/domain/building/mobile-im/pptx/archetypes/a23-yield-formula';
import { renderYieldSlide } from '@/domain/building/mobile-im/pdf/slides/yield-slide';
import { buildA24RentrollStacking } from '@/domain/building/mobile-im/pptx/archetypes/a24-rentroll-stacking';
import { renderRentRollSlide } from '@/domain/building/mobile-im/pdf/slides/rentroll-slide';
import { formatPyeong } from '@/lib/utils/area-conversion';
import {
  buildSummaryHighlights,
  extractLeaseFacts,
  extractSummaryFacts,
} from '@/domain/building/mobile-im/pptx/summary-highlights';
import { MobileImPptxRenderer, resolveDeckVisualAssetsForPdf } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { renderPreparedDeckToVectorHtml } from '@/domain/building/mobile-im/pdf/basic-im-vector-html';
import { setOfflineEnrichment } from '@/domain/building/mobile-im/pptx/basic-im-enrichment';
import { buildSyntheticMobileImInput, IM_V2_COLD_HOLDOUT_SEEDS } from '@/lib/qa/im-v2-cold-holdout-seeds';

describe('Phase C Wave C2a — v2.0 동결 · v2.5 공실/임대패널/사옥(A28)/자가vs임차 비교', () => {
  it('I-1 / I-2: preserves v2.0 5-posture sequences and keeps income v2.5 at 9 slides', () => {
    expect(resolveBasicImLayoutProfile(undefined)).toBe('v2.0');

    const baseDa = { hasLandUsePlan: true, hasBuildingRegister: true, hasRentRoll: true, hasPhotos: true };
    const postures = ['income', 'owner_occupied', 'development', 'trading', 'operating'] as const;

    for (const p of postures) {
      const seqDefault = buildDeckSequence({ posture: p, grade: 'B', preset: 'credeal_basic', dataAvailability: baseDa });
      const seqV20 = buildDeckSequence({ posture: p, grade: 'B', preset: 'credeal_basic', layoutProfile: 'v2.0', dataAvailability: baseDa });
      expect(seqDefault.map((s) => `${s.dataKey}:${s.archetype}`)).toEqual(seqV20.map((s) => `${s.dataKey}:${s.archetype}`));
    }

    const incV20 = buildDeckSequence({ posture: 'income', grade: 'B', preset: 'credeal_basic', layoutProfile: 'v2.0', dataAvailability: baseDa });
    const incV25 = buildDeckSequence({ posture: 'income', grade: 'B', preset: 'credeal_basic', layoutProfile: 'v2.5', dataAvailability: baseDa });
    expect(incV25.length).toBe(9);
    expect(incV25.map((s) => `${s.dataKey}:${s.archetype}`)).toEqual(incV20.map((s) => `${s.dataKey}:${s.archetype}`));

    const hqV25NoCmp = buildDeckSequence({
      posture: 'owner_occupied',
      grade: 'B',
      preset: 'credeal_basic',
      layoutProfile: 'v2.5',
      dataAvailability: { ...baseDa, hasHqBenchmarkRent: false },
    });
    expect(hqV25NoCmp.some((s) => s.dataKey === 'hqOccupancy' && s.archetype === 'A28')).toBe(true);
    expect(hqV25NoCmp.some((s) => s.dataKey === 'hqCostCompare')).toBe(false);

    const hqV25WithCmp = buildDeckSequence({
      posture: 'owner_occupied',
      grade: 'B',
      preset: 'credeal_basic',
      layoutProfile: 'v2.5',
      dataAvailability: { ...baseDa, hasHqBenchmarkRent: true },
    });
    expect(hqV25WithCmp.some((s) => s.dataKey === 'hqCostCompare' && s.archetype === 'A23')).toBe(true);
  });

  it('C2a-1 layout-spec collapses >6 typical floors into <=6 rows', () => {
    const raw = [
      { floor: 'B1', use: '기계·주차', status: 'vacated', areaSqm: 120 },
      { floor: '1F', use: '근린생활', status: 'occupied_negotiating', areaSqm: 150 },
      { floor: '2F', use: '업무시설', status: 'written_agreement', areaSqm: 140 },
      { floor: '3F', use: '업무시설', status: 'written_agreement', areaSqm: 140 },
      { floor: '4F', use: '업무시설', status: 'written_agreement', areaSqm: 140 },
      { floor: '5F', use: '업무시설', status: 'written_agreement', areaSqm: 140 },
      { floor: '6F', use: '업무시설', status: 'written_agreement', areaSqm: 140 },
      { floor: '7F', use: '임원실', status: 'unverified', areaSqm: 110 },
    ];
    const normalized = normalizeV25FloorTableRows(raw, 6);
    expect(normalized.length).toBeLessThanOrEqual(6);
    const mergedRow = normalized.find((r) => r.floor.includes('~'));
    expect(mergedRow).toBeDefined();
    expect(mergedRow?.areaSqm).toBeGreaterThan(280);
  });

  it('C2a-2 income-rentroll-panel-vm enforces maturity boundaries, year-only dates, >=80% switch, merged dedupe, zero WALE, and blind masking', async () => {
    // 1) Partial missing maturity + year-only maturity + merged contract dedupe + no WALE
    const mixedVm = buildIncomeRentrollPanelVm({
      floorLeases: [
        { floor: '1F', tenant_name: '스타벅스', use: '카페', monthly_rent_manwon: 1800, lease_start: '2021-03-01', contract_end: '2027' },
        { floor: '2F', tenant_name: '스타벅스', use: '카페', lease_state: 'merged_contract', note: '1F 통합 포함', monthly_rent_manwon: 0, deposit_manwon: 0 },
        { floor: '3F', tenant_name: '청람의원', use: '병원', monthly_rent_manwon: 1500, contract_end: '2028-09-30', rent_free_months: 1 },
        { floor: '4F', tenant_name: '한빛세무', use: '사무실', monthly_rent_manwon: 900 },
      ],
      nowYear: 2026,
    });
    expect(mixedVm).not.toBeNull();
    expect(mixedVm?.activeContractCount).toBe(3); // 2F merged contract excluded from double count
    expect(mixedVm?.chartMode).toBe('maturity_bars');
    const sumPct = mixedVm!.bars.reduce((s, b) => s + b.pct, 0);
    expect(Math.abs(sumPct - 100)).toBeLessThanOrEqual(0.2);
    expect(mixedVm?.bars.some((b) => b.label === '만기 미확인')).toBe(true);
    expect(mixedVm?.tenureLine).toContain('2021년');
    expect(mixedVm?.recentActivityLine).toContain('무상');
    expect(JSON.stringify(mixedVm)).not.toMatch(/WALE/i);

    // 2) >= 80% maturity concentration auto-switches to sector_bars
    const concentratedVm = buildIncomeRentrollPanelVm({
      floorLeases: [
        { floor: '1F', tenant_name: '대형마트', use: '판매', monthly_rent_manwon: 4200, contract_end: '2027-05-01' },
        { floor: '2F', tenant_name: '의원', use: '의료', monthly_rent_manwon: 800, contract_end: '2028-05-01' },
      ],
    });
    expect(concentratedVm?.chartMode).toBe('sector_bars');

    // 3) Blind masking hides tenant names and cuts out 2-unit breakdown/shares
    const blindPanel = buildIncomeRentrollPanelVm({
      floorLeases: [
        { floor: '1F', tenant_name: '시크릿컴퍼니', use: '카페', monthly_rent_manwon: 1200, contract_end: '2027' },
        { floor: '2F', tenant_name: '비공개테넌트', use: '사무실', monthly_rent_manwon: 800, contract_end: '2028' },
      ],
      isBlind: true,
    });
    expect(blindPanel?.mode).toBe('verification');
    expect(blindPanel?.bars.length).toBe(0);
    expect(JSON.stringify(blindPanel)).not.toContain('시크릿컴퍼니');
    expect(JSON.stringify(blindPanel)).not.toContain('비공개테넌트');
    expect(JSON.stringify(blindPanel)).not.toContain('%');

    // 4) Dual-channel PPTX & PDF parity for rentroll panel
    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    const data = {
      tableHead: ['층', '임차인', '용도', '임대면적(㎡)', '보증금', '월임대료'],
      tableRows: [
        ['1F', '스타벅스', '카페', '140.00', '30,000', '1,800'],
        ['3F', '청람의원', '병원', '140.00', '25,000', '1,500'],
      ],
      v25IncomePanel: mixedVm,
    };
    await buildA24RentrollStacking({ pres, slideNum: 6, data, docno: 'IM-C2A', grade: 'B', provenance: {} });
    const pptxBuf = (await pres.write({ outputType: 'nodebuffer' })) as Buffer;
    const zip = await JSZip.loadAsync(pptxBuf);
    const slideXml = await zip.file('ppt/slides/slide1.xml')!.async('string');
    const html = renderRentRollSlide(6, 'RENT ROLL', '층별 임대차 현황', data, 'IM-C2A');
    expect(slideXml).toContain('임차 안정성 요약');
    expect(html).toContain('임차 안정성 요약');
    expect(slideXml).toContain(mixedVm!.concentrationHeadline.slice(0, 12));
    expect(html).toContain(mixedVm!.concentrationHeadline.slice(0, 12));
  });

  it('C2a-3 vacancy-split-vm rejects non-vacant decks and renders verified full vacancy without invented totals', async () => {
    expect(buildVacancySplitVm({ floorLeases: [], askingPriceKrw: 9_500_000_000 })).toBeNull();
    expect(
      buildVacancySplitVm({
        floorLeases: [{ floor: '1F', tenant_name: '자가사용', lease_state: '자가사용' }],
        askingPriceKrw: 9_500_000_000,
      }),
    ).toBeNull();
    expect(
      buildVacancySplitVm({
        floorLeases: [{ floor: '1F', tenant_name: '무상점유', monthly_rent_manwon: 0 }],
        askingPriceKrw: 9_500_000_000,
      }),
    ).toBeNull();

    const verifSplit = buildVacancySplitVm({
      floorLeases: [
        { floor: '1F', lease_state: '공실', area_sqm: 300 },
        { floor: '2F', lease_state: '공실', area_sqm: 300 },
      ],
      askingPriceKrw: 9_500_000_000,
      grossFloorAreaSqm: 600,
      parkingSummary: '자주식 10대',
      elevatorCount: 1,
    });
    expect(verifSplit).not.toBeNull();
    expect(verifSplit?.leftCard.mode).toBe('verification');
    expect(verifSplit?.rightCard.mode).toBe('verification');
    expect(JSON.stringify(verifSplit)).not.toContain('예상 매각가');
    expect(JSON.stringify(verifSplit)).not.toContain('6개월');

    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    await buildA23YieldFormula({
      pres,
      slideNum: 7,
      data: { v25VacancySplit: verifSplit, askingPrice: 9_500_000_000 },
      docno: 'IM-C2A',
      grade: 'B',
      provenance: {},
    });
    const zip = await JSZip.loadAsync((await pres.write({ outputType: 'nodebuffer' })) as Buffer);
    const slideXml = await zip.file('ppt/slides/slide1.xml')!.async('string');
    const html = renderYieldSlide(7, 'YIELD', '공실 현황', { v25VacancySplit: verifSplit }, 'IM-C2A');
    expect(slideXml).toContain(verifSplit!.bannerHeadline);
    expect(html).toContain(verifSplit!.bannerHeadline);
    expect(slideXml).toContain('사옥·통임대 적합성 확인');
    expect(html).toContain('사옥·통임대 적합성 확인');
  });

  it('C2a-4 hq-occupancy-vm classifies 4 buckets separately, hides exclusive ratio when only GFA exists, and matches PPTX/PDF A28', async () => {
    expect(classifyHqHandoverBucket({ floor: '1F', lease_state: '공실' }).bucket).toBe('vacated');
    expect(classifyHqHandoverBucket({ floor: '2F', note: '잔금시 명도 서면 합의 완료' }).bucket).toBe('written_agreement');
    expect(classifyHqHandoverBucket({ floor: '3F', tenant_name: '자가사용', lease_state: '자가사용' }).bucket).toBe('occupied_negotiating');
    expect(classifyHqHandoverBucket({ floor: '4F' }).bucket).toBe('unverified');

    const hqVm = buildHqOccupancyVm({
      floorLeases: [
        { floor: '1F', area_sqm: 100, lease_state: '공실', use: '근린생활' },
        { floor: '2F', area_sqm: 100, note: '서면 합의 완료', use: '사무실' },
        { floor: '3F', area_sqm: 200, lease_state: '자가사용', use: '사무실' },
        { floor: '4F', area_sqm: 150, use: '창고' },
      ],
      grossFloorAreaSqm: 550,
      exclusiveAreaSqm: null, // 바닥/연면적만 있고 전용면적 없음 -> 전용률·인원 비표시
      buildingRegister: {
        mainPurpose: '업무시설',
        selfParkingCount: 6,
        mechanicalParkingCount: 8,
        elevatorCount: 1,
        hasViolation: true,
      },
    });
    // 즉시 사용 가능 면적은 1F(100) + 2F(100) = 200㎡만 합산 (3F, 4F 미포함)
    expect(hqVm.immediateUsableLabel).toContain('200');
    expect(hqVm.immediateUsableLabel).not.toContain('550');
    expect(hqVm.immediateUsableSub).not.toMatch(/전용률\s*\d+%/);
    expect(JSON.stringify(hqVm)).not.toMatch(/수용\s*인원\s*\d+/);
    expect(hqVm.taxAndRiskFlags.some((f) => f.includes('위반건축물'))).toBe(true);

    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    await buildA28HqOccupancy({ pres, slideNum: 6, data: { vm: hqVm }, docno: 'IM-C2A', grade: 'B', provenance: {} });
    const zip = await JSZip.loadAsync((await pres.write({ outputType: 'nodebuffer' })) as Buffer);
    const slideXml = await zip.file('ppt/slides/slide1.xml')!.async('string');
    const html = renderHqOccupancySlide(6, 'HQ OCCUPANCY', '점유·인도 및 공간 활용', { vm: hqVm }, 'IM-C2A');
    expect(slideXml).toContain(hqVm.bannerHeadline);
    expect(html).toContain(hqVm.bannerHeadline);
    expect(slideXml).toContain(hqVm.immediateUsableLabel);
    expect(html).toContain(hqVm.immediateUsableLabel);
  });

  it('C2a-5 hq-cost-compare-vm hides comparison without benchmark rent and omits 10-year NPV', async () => {
    expect(buildHqCostCompareVm({ askingPriceKrw: 16_000_000_000, usableAreaSqm: 1650 })).toBeNull();

    const cmpVerif = buildHqCostCompareVm({
      askingPriceKrw: 16_000_000_000,
      usableAreaSqm: 330.5785, // 100평
      benchmarkRentPerPyManwon: 12,
      benchmarkSource: '인근 A급 오피스 호가',
      benchmarkAsOf: '2026.12',
    });
    expect(cmpVerif).not.toBeNull();
    expect(cmpVerif?.leaseCard.annualRentLabel).toBe('연 1.44억 원');
    expect(cmpVerif?.ownershipCard.mode).toBe('verification');
    expect(JSON.stringify(cmpVerif)).not.toMatch(/NPV|IRR|10년/i);

    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    await buildA23YieldFormula({
      pres,
      slideNum: 7,
      data: { v25HqCostCompare: cmpVerif, title: '사옥 매입·임차 비용 비교' },
      docno: 'IM-C2A',
      grade: 'B',
      provenance: {},
    });
    const zip = await JSZip.loadAsync((await pres.write({ outputType: 'nodebuffer' })) as Buffer);
    const slideXml = await zip.file('ppt/slides/slide1.xml')!.async('string');
    const html = renderYieldSlide(7, 'HQ COST COMPARE', '사옥 매입·임차 비용 비교', { v25HqCostCompare: cmpVerif }, 'IM-C2A');
    expect(slideXml).toContain('연 1.44억 원');
    expect(html).toContain('연 1.44억 원');
    expect(cmpVerif?.checklistItems.length).toBe(4);
    expect(slideXml).toContain('취득세 · 세무 조건');
    expect(html).toContain('취득세 · 세무 조건');
  });

  it('C2a-6 R13 rounding, IM-LIVE-08 near-term share, and IM-LIVE-06 vacancy elapsed months', () => {
    expect(formatPyeong(980, 1)).toBe('296.5');
    expect(formatPyeong(500, 1)).toBe('151.3');

    const seed08 = IM_V2_COLD_HOLDOUT_SEEDS.find((s) => s.caseId === 'IM-LIVE-08')!;
    const input08 = buildSyntheticMobileImInput(seed08, { layoutProfile: 'v2.5' });
    const leaseFacts08 = extractLeaseFacts(input08.doc.body?.floor_leases, input08.doc.body?.ssot_summary);
    expect(leaseFacts08?.expiryRangeLabel).toBe('2027~2029년 분산');
    expect(leaseFacts08?.nearTermSentence).toContain('2027.01 만기 2건(월 540만 원·전체의 9.2%)');
    const sumFacts08 = extractSummaryFacts({
      posture: seed08.posture,
      body: { ...input08.doc.body, layoutProfile: 'v2.5' },
      building: seed08.buildingMeta,
      enrichment: seed08.offlineEnrichment as any,
    });
    const sumHi08 = buildSummaryHighlights(sumFacts08);
    expect(sumHi08.points.some((p) => p.includes('임차 구성') && p.includes('최대 임차인 월임대료 비중') && p.includes('상위 2개사 합계'))).toBe(true);
    expect(sumHi08.points.join('\n')).not.toContain('충격을 완화합니다');

    const vacVm = buildVacancySplitVm({
      floorLeases: [
        { floor: '1층', lease_state: '공실', area_sqm: 220 },
        { floor: '2층', lease_state: '공실', area_sqm: 220 },
      ],
      askingPriceKrw: 10_800_000_000,
      grossFloorAreaSqm: 1280,
      asOfDate: '2026-12-01',
      brokerExtras: {
        vacancy_reason: '기존 사옥 임차인 계약 만료 퇴거',
        vacancy_since: '2026.06',
      },
    });
    expect(vacVm).not.toBeNull();
    expect(vacVm?.bannerDetail).toContain('퇴거');
    expect(vacVm?.leftCard.heroValue).toBe('관리비·공과금 고지서 실사 확인');
    expect(vacVm?.leftCard.rows.some((r) => r.value.includes('퇴거 정산'))).toBe(true);
    expect(vacVm?.rightCard.heroValue).toBe('잔금일 인도 협의 (입주일 실사 확정)');
    expect(vacVm?.rightCard.rows.some((r) => r.value.includes('허가 또는 신고 대상'))).toBe(true);
  });

  it('C2a-7 IM-LIVE-08 final rent-roll page renders A24 panel in both PPTX XML and Vector HTML across institutional_standard & heritage_comfort', async () => {
    const prevOffline = process.env.OFFLINE_RENDER;
    process.env.OFFLINE_RENDER = '1';
    const seed08 = IM_V2_COLD_HOLDOUT_SEEDS.find((s) => s.caseId === 'IM-LIVE-08')!;
    const renderer = new MobileImPptxRenderer();

    try {
      setOfflineEnrichment(seed08.offlineEnrichment ?? null);
      for (const edition of ['institutional_standard', 'heritage_comfort'] as const) {
        const input = buildSyntheticMobileImInput(seed08, { layoutProfile: 'v2.5' });
        input.doc = {
          ...input.doc,
          body: {
            ...input.doc.body,
            editorialEdition: edition,
            broker_extras: {
              ...(input.doc.body?.broker_extras ?? {}),
              layout_profile: 'v2.5',
            },
          },
        };
        const pptxOut = await renderer.render(input);
        const zip = await JSZip.loadAsync(pptxOut.buffer);
        const slideFiles = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
        const slideXmls = await Promise.all(slideFiles.map((f) => zip.file(f)!.async('string')));
        const a24Slides = slideXmls.filter((xml) => xml.includes('임차 안정성 요약') && xml.includes('29.5%'));
        expect(a24Slides.length).toBeGreaterThanOrEqual(1);

        const deck = await renderer.prepareDeck(input);
        await resolveDeckVisualAssetsForPdf(deck);
        const htmlText = await renderPreparedDeckToVectorHtml(deck, { embedFonts: true });
        expect(htmlText).toContain('임차 안정성 요약');
        expect(htmlText).toContain('29.5%');
      }
    } finally {
      setOfflineEnrichment(null);
      if (prevOffline === undefined) delete process.env.OFFLINE_RENDER;
      else process.env.OFFLINE_RENDER = prevOffline;
    }
  }, 60_000);
});
