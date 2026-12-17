import { describe, expect, it } from 'vitest';
import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
import { parseV25PostureMemoFlags } from '@/domain/building/mobile-im/pptx/binder/broker-memo-facts';
import { buildHqCostCompareVm } from '@/domain/building/mobile-im/viewmodel/posture-v25/hq-cost-compare-vm';
import { buildDevLandParcelVm } from '@/domain/building/mobile-im/viewmodel/posture-v25/dev-land-parcel-vm';
import { buildTradingValueAddVm } from '@/domain/building/mobile-im/viewmodel/posture-v25/trading-valueadd-vm';
import { buildHotelOpsVm } from '@/domain/building/mobile-im/viewmodel/posture-v25/hotel-ops-vm';
import { buildA29DevParcel } from '@/domain/building/mobile-im/pptx/archetypes/a29-dev-parcel';
import { renderDevParcelSlide } from '@/domain/building/mobile-im/pdf/slides/dev-parcel-slide';
import { buildA26BrokerExtras } from '@/domain/building/mobile-im/pptx/archetypes/a26-broker-extras';
import { renderBrokerExtrasSlide } from '@/domain/building/mobile-im/pdf/slides/closing-and-extras-slides';
import { buildA30HotelOps } from '@/domain/building/mobile-im/pptx/archetypes/a30-hotel-ops';
import { renderHotelOpsSlide } from '@/domain/building/mobile-im/pdf/slides/hotel-ops-slide';
import { buildDeckSequence } from '@/domain/building/mobile-im/pptx/deck-sequencer';
import { MobileImPptxRenderer, resolveDeckVisualAssetsForPdf } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { renderPreparedDeckToVectorHtml } from '@/domain/building/mobile-im/pdf/basic-im-vector-html';
import { setOfflineEnrichment } from '@/domain/building/mobile-im/pptx/basic-im-enrichment';
import {
  buildSyntheticMobileImInput,
  IM_V2_COLD_HOLDOUT_SEEDS,
} from '@/lib/qa/im-v2-cold-holdout-seeds';
import { lintImV2Case } from '@/lib/qa/im-coevolution-l0-linter';
import {
  buildRenderInput,
  hasSnapshot,
  installOfflineGuard,
  loadExpectedFacts,
  loadSnapshot,
} from '../../../scripts/golden-snapshot/lib';

describe('Phase C Wave C2b — 개발(A29)·밸류업(A26)·운영(A30) v2.5 심화 및 E2E 호환 검증', () => {
  it('C2b-1 parseV25PostureMemoFlags extracts confirmed keywords and rejects speculative phrasing', () => {
    const confirmed = parseV25PostureMemoFlags(
      '임차인 전원 명도합의 완료 및 서면 확인. 관광호텔 허가 보유. 위탁 운영 계약 유지. 가설계 완료 도면 첨부. 일괄 매각 확정 조건.',
    );
    expect(confirmed.handoverAgreementConfirmed).toBe(true);
    expect(confirmed.lodgingLicenseType).toBe('관광숙박업');
    expect(confirmed.operatingStructure).toBe('위탁');
    expect(confirmed.prelimDesignAttached).toBe(true);
    expect(confirmed.bulkSaleConfirmed).toBe(true);

    const speculative = parseV25PostureMemoFlags(
      '잔금 시 명도 합의 가능. 관광호텔 용도변경 검토. 위탁 운영 예정. 가설계 가능 여부 협의중. 일괄 매각 희망.',
    );
    expect(speculative.handoverAgreementConfirmed).toBe(false);
    expect(speculative.lodgingLicenseType).toBeNull();
    expect(speculative.operatingStructure).toBeNull();
    expect(speculative.prelimDesignAttached).toBe(false);
    expect(speculative.bulkSaleConfirmed).toBe(false);
  });

  it('C2b-2 dev-land-parcel-vm + A29 blocks GFA without planned FAR, notes road share, flags parcel mismatch, and matches PPTX/PDF', async () => {
    const unconfirmed = buildDevLandParcelVm({
      landAreaSqm: 640,
      roadShareSqm: 40,
      roadShareIncludedInPrice: false,
      askingPriceKrw: 22_000_000_000,
      pnu: '1168010100107360001',
      zoningShares: [
        { zone: '준주거지역', areaSqm: 400, sharePct: 62.5 },
        { zone: '제2종일반주거지역', areaSqm: 240, sharePct: 37.5 },
      ],
      parcels: [
        { jibun: '101-1', jimok: '대', areaSqm: 380, zoning: '준주거지역' },
        { jibun: '101-2', jimok: '대', areaSqm: 200, zoning: '제2종일반주거지역' },
      ],
    });
    expect(unconfirmed.mode).toBe('verification');
    expect(unconfirmed.kpis[2].value).toContain('미입력');
    expect(unconfirmed.kpis[3].sub).toContain('도로지분 제외');
    expect(unconfirmed.parcelSumMismatchNote).toContain('차이');
    expect(unconfirmed.article84Summary).toContain('330㎡');

    const greenMixed = buildDevLandParcelVm({
      landAreaSqm: 1000,
      askingPriceKrw: 10_000_000_000,
      zoningShares: [
        { zone: '자연녹지지역', areaSqm: 200, sharePct: 20 },
        { zone: '제2종일반주거지역', areaSqm: 800, sharePct: 80 },
      ],
      plannedFarPct: 180,
      prelimDesignAttached: true,
    });
    expect(greenMixed.mode).toBe('numeric');
    expect(greenMixed.kpis[1].value).toContain('녹지');

    const unregWeighted = buildDevLandParcelVm({
      landAreaSqm: 640,
      askingPriceKrw: 22_000_000_000,
      address: '샘플시 서원구 한솔대로 일대',
      zoningShares: [
        { zone: '준주거지역', areaSqm: 384, sharePct: 60 },
        { zone: '제2종일반주거지역', areaSqm: 256, sharePct: 40 },
      ],
    });
    expect(unregWeighted.kpis[1].value).toBe('가중평균 적용 검토');
    expect(unregWeighted.kpis[1].sub).toContain('330㎡ 이하');

    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    await buildA29DevParcel({ pres, slideNum: 6, data: { vm: unconfirmed }, docno: 'IM-C2B', grade: 'B', provenance: {} });
    const zip = await JSZip.loadAsync((await pres.write({ outputType: 'nodebuffer' })) as Buffer);
    const slideXml = await zip.file('ppt/slides/slide1.xml')!.async('string');
    const html = renderDevParcelSlide(6, 'DEVELOPMENT SCALE', '개발 규모·필지 및 명도 검토', { vm: unconfirmed }, 'IM-C2B');
    expect(slideXml).toContain('도로지분 제외');
    expect(html).toContain('도로지분 제외');
    expect(slideXml).toContain('검토 용적률·가설계 미입력');
    expect(html).toContain('검토 용적률·가설계 미입력');
  });

  it('C2b-3 trading-valueadd-vm + A26 value_add filters canceled/duplicate comps, separates 실거래 vs 호가, and absorbs standalone comps', async () => {
    const seqTrading = buildDeckSequence({
      posture: 'trading',
      grade: 'B',
      preset: 'credeal_basic',
      layoutProfile: 'v2.5',
      dataAvailability: { hasLandUsePlan: true, hasBuildingRegister: true, hasBrokerComps: true, hasRentRoll: true },
    });
    expect(seqTrading.some((s) => s.dataKey === 'tradingValueAdd' && s.archetype === 'A26')).toBe(true);
    expect(seqTrading.some((s) => s.dataKey === 'brokerComps')).toBe(false);

    const vmSingle = buildTradingValueAddVm({
      askingPriceKrw: 18_500_000_000,
      landAreaSqm: 480,
      currentFarPct: 190,
      ordinanceFarPct: 250,
      comparables: [
        { address: '인근 1번지', dealDate: '2026-08', priceManwon: 1_500_000, landAreaSqm: 330.5785, kind: 'actual' },
        { address: '인근 1번지', dealDate: '2026-08', priceManwon: 1_500_000, landAreaSqm: 330.5785, kind: 'actual' }, // duplicate
        { address: '취소 2번지', dealDate: '2026-07', priceManwon: 1_900_000, landAreaSqm: 330, is_canceled: true, kind: 'actual' },
        { address: '해제 3번지', dealDate: '2026-06', priceManwon: 1_700_000, landAreaSqm: 330, cdealType: '계약해제', kind: 'asking' },
      ],
    });
    expect(vmSingle.actualSales.length).toBe(1);
    expect(vmSingle.askingListings.length).toBe(0);
    expect(vmSingle.singleCompBadge).toContain('단일 사례');
    expect(vmSingle.rentComparison).toBeNull();

    const vmSnakeCase = buildTradingValueAddVm({
      askingPriceKrw: 26_500_000_000,
      landAreaSqm: 560,
      comparables: [
        { kind: 'transaction', location: '가람대로 동측', land_area_pyeong: 158, price_eok: 258, land_price_per_pyeong_manwon: 16329, note: '2026.08 실거래', source: 'broker' },
        { kind: 'transaction', location: '가람비즈니스 서측', land_area_pyeong: 165, price_eok: 274, land_price_per_pyeong_manwon: 16606, note: '2026.07 실거래', source: 'broker' },
        { kind: 'transaction', location: '가람금융타운 남측', land_area_pyeong: 152, price_eok: 244, land_price_per_pyeong_manwon: 16053, note: '2026.06 실거래', source: 'broker' },
        { kind: 'listing', location: '가상가람역 북측', land_area_pyeong: 174, price_eok: 279, land_price_per_pyeong_manwon: 16034, note: '2026.10 호가', source: 'broker_listing' },
        { kind: 'listing', location: '가상센트럴역 3출구', land_area_pyeong: 180, price_eok: 295, land_price_per_pyeong_manwon: 16389, note: '2026.11 호가', source: 'broker_listing' },
      ],
    });
    expect(vmSnakeCase.actualSales.length).toBe(3);
    expect(vmSnakeCase.askingListings.length).toBe(2);
    expect(vmSnakeCase.actualSales[0].dateText).toBe('2026.08');

    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    const data = { mode: 'value_add', title: '가격 근거 및 가치개선 실사', v25TradingValueAdd: vmSingle };
    await buildA26BrokerExtras({ pres, slideNum: 6, data, docno: 'IM-C2B', grade: 'B', provenance: {} });
    const zip = await JSZip.loadAsync((await pres.write({ outputType: 'nodebuffer' })) as Buffer);
    const slideXml = await zip.file('ppt/slides/slide1.xml')!.async('string');
    const html = renderBrokerExtrasSlide(6, 'VALUE-ADD & COMPS', '가격 근거 및 가치개선 실사', data, 'IM-C2B');
    expect(slideXml).toContain('단일 사례');
    expect(html).toContain('단일 사례');
    expect(slideXml).not.toContain('취소 2번지');
    expect(html).not.toContain('해제 3번지');
  });

  it('C2b-4 hotel-ops-vm + A30 handles zero rooms/sales/revenue without NaN and suppresses unverified GOP', async () => {
    const zeroVm = buildHotelOpsVm({
      askingPriceKrw: 14_800_000_000,
      totalRooms: 0,
      soldRooms: 0,
      annualRevenueKrw: 0,
      annualGopKrw: 500_000_000,
      gopDefinitionConfirmed: false,
    });
    expect(zeroVm.mode).toBe('verification');
    expect(zeroVm.verificationRequests.length).toBe(4);
    expect(JSON.stringify(zeroVm)).not.toMatch(/NaN|Infinity/);
    expect(zeroVm.gopNotice).toContain('분리 검토');

    const numericVm = buildHotelOpsVm({
      askingPriceKrw: 14_800_000_000,
      totalRooms: 48,
      occPct: 82,
      adrKrw: 135_000,
      annualRevenueKrw: 1_900_000_000,
      annualGopKrw: 620_000_000,
      gopMarginPct: 32.6,
      gopDefinitionConfirmed: true,
      licenseType: '관광숙박업',
      operatingStructure: '직영',
    });
    expect(numericVm.mode).toBe('numeric');
    expect(numericVm.gopNotice).toContain('마진 32.6%');

    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    await buildA30HotelOps({ pres, slideNum: 6, data: { vm: zeroVm }, docno: 'IM-C2B', grade: 'B', provenance: {} });
    const zip = await JSZip.loadAsync((await pres.write({ outputType: 'nodebuffer' })) as Buffer);
    const slideXml = await zip.file('ppt/slides/slide1.xml')!.async('string');
    const html = renderHotelOpsSlide(6, 'OPERATING PERFORMANCE', '운영 실적 및 운영 구조', { vm: zeroVm }, 'IM-C2B');
    expect(slideXml).toContain('운영 실적 미제출');
    expect(html).toContain('운영 실적 미제출');
  });

  it('C2b E2E: IM-LIVE-02..07 rendered under layoutProfile=v2.5 pass L0 P0=0 with zero generic HTML fallbacks', async () => {
    const prevOffline = process.env.OFFLINE_RENDER;
    process.env.OFFLINE_RENDER = '1';
    const renderer = new MobileImPptxRenderer();
    const targetCaseIds = ['IM-LIVE-02', 'IM-LIVE-03', 'IM-LIVE-04', 'IM-LIVE-05', 'IM-LIVE-06', 'IM-LIVE-07'];

    try {
      for (const cid of targetCaseIds) {
        const seed = IM_V2_COLD_HOLDOUT_SEEDS.find((s) => s.caseId === cid);
        expect(seed).toBeDefined();
        setOfflineEnrichment(seed!.offlineEnrichment ?? null);
        const input = buildSyntheticMobileImInput(seed!, { layoutProfile: 'v2.5' });
        input.doc = {
          ...input.doc,
          body: {
            ...input.doc.body,
            broker_extras: {
              ...(input.doc.body?.broker_extras ?? {}),
              layout_profile: 'v2.5',
            },
          },
        };
        const pptxOut = await renderer.render(input);
        const deck = await renderer.prepareDeck(input);
        await resolveDeckVisualAssetsForPdf(deck);
        const htmlText = await renderPreparedDeckToVectorHtml(deck, { embedFonts: true });

        if (cid === 'IM-LIVE-02') {
          expect(htmlText).toContain('지상 업무공간');
          expect(htmlText).toContain('전 층 매도인 자가사용 중');
          expect(htmlText).not.toContain('또는 임차 점유 중');
        } else if (cid === 'IM-LIVE-03') {
          expect(htmlText).toContain('가중평균 적용 검토');
          expect(htmlText).toContain('지상(용적률 산입)');
          expect(htmlText).toContain('지하 등 미산입');
          expect(htmlText).toContain('약 780평');
          expect(htmlText).not.toContain('최소 구획 기준면적 초과');
          expect(htmlText).not.toContain('도로지분 포함 매매가 기준');
        } else if (cid === 'IM-LIVE-04') {
          expect(htmlText).toContain('추정 영업총이익');
          expect(htmlText).toContain('7.95억 원');
          expect(htmlText).toContain('시설·계약 현황');
          expect(htmlText).toContain('가동률 82.0%, ADR 135,000원, RevPAR 110,700원');
          expect(htmlText).toContain('공중위생관리법 제3조의2');
          expect(htmlText).not.toContain('이며, 위탁운영계약은 잔여 3년이며,');
          expect(htmlText).not.toContain('자산 규모 — 대지 118.0평');
          expect(htmlText).not.toContain('협의 해지 조건 실사 확인) 조건');
        } else if (cid === 'IM-LIVE-05') {
          expect(htmlText).toContain('인근 거래 사례 (중개인 제공 · 미검증)');
          expect(htmlText).toContain('1억 6,329만/평');
          expect(htmlText).toContain('공실 임대 전환');
          expect(htmlText).toContain('815㎡');
          expect(htmlText).toContain('33.4%');
          expect(htmlText).toContain('402.7%');
          expect(htmlText).toContain('미검증 거래 3건 대비');
          expect(htmlText).toContain('가치개선 여지');
          expect(htmlText).toContain('계약 8개 호실 · 공실 2구간');
          expect(htmlText).not.toContain('1,015㎡');
          expect(htmlText).not.toContain('38.4%');
          expect(htmlText).not.toContain('호실 기준 20.0%');
          expect(htmlText).not.toContain('연식 확인');
        } else if (cid === 'IM-LIVE-06') {
          expect(htmlText).toContain('공실 현황 및 활용 검토');
          expect(htmlText).toContain('공실 유지관리 내역');
          expect(htmlText).toContain('출처: 가상 토지정보 예시');
          expect(htmlText).not.toContain('출처: 토지이음(eum.go.kr) · V-World 공적장부');
          expect(htmlText).not.toContain('호실 기준 100.0%');
          expect(htmlText).not.toContain('생성하지 않습니다');
          const pptxZip = await JSZip.loadAsync(pptxOut.buffer);
          const pptxXmls = await Promise.all(
            Object.keys(pptxZip.files)
              .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
              .map((f) => pptxZip.file(f)!.async('string')),
          );
          const pptxJoinedXml = pptxXmls.join('\n');
          expect(pptxJoinedXml).toContain('출처: 가상 토지정보 예시');
          expect(pptxJoinedXml).not.toContain('호실 기준 100.0%');
        } else if (cid === 'IM-LIVE-07') {
          expect(htmlText).toContain('NDA 체결 후 제공합니다(합계는 본 장에서 공개)');
          expect(htmlText).toContain('3호선 역 도보 5분 이내 접근성과');
          expect(htmlText).not.toContain('3호선 역세권 도보 5분 이내 접근성과');
          expect(htmlText).not.toContain(') (중개인 제공 항목 제외)');
          expect(htmlText).not.toContain('56.4%');
          expect(htmlText).not.toContain('근린생활시설 56.4%');
          expect(htmlText).not.toContain('102.9평');
          expect(htmlText).not.toContain('276.2평');
        }
        expect(htmlText).not.toMatch(/class="(?:gen-blocks|gen-prose)"/);
        const l0 = await lintImV2Case({
          caseId: seed!.caseId,
          variantKey: `${seed!.caseId}__v25`,
          posture: seed!.posture,
          editorialEdition: seed!.editorialEdition,
          pptxBuffer: pptxOut.buffer,
          htmlText,
          expectedFacts: seed!.expectedFacts,
          blindRawBuildingName: seed!.blindRawBuildingName,
        });
        expect(
          l0.p0Count,
          `${cid} v2.5 L0 P0 findings: ${l0.findings.filter((f) => f.severity === 'P0').map((f) => f.message).join(' | ')}`,
        ).toBe(0);
      }
    } finally {
      setOfflineEnrichment(null);
      if (prevOffline === undefined) delete process.env.OFFLINE_RENDER;
      else process.env.OFFLINE_RENDER = prevOffline;
    }
  }, 120_000);

  it('C2b v2.5 Golden Snapshots: non-income 4 core snapshots preserve asking price and render v2.5 archetypes without HTML fallback', async () => {
    const names = ['owner-seocho-r3', 'development-jamwon-r3', 'trading-sinsa-r3', 'operating-hotel-r2'];
    const guard = await installOfflineGuard();
    const prevOffline = process.env.OFFLINE_RENDER;
    process.env.OFFLINE_RENDER = '1';
    const renderer = new MobileImPptxRenderer();

    try {
      for (const name of names) {
        if (!hasSnapshot(name)) continue;
        const snap = loadSnapshot(name);
        setOfflineEnrichment(snap.liveEnrichment ?? null);
        const input = (await buildRenderInput(snap)) as any;
        input.doc.body = {
          ...input.doc.body,
          broker_extras: {
            ...(input.doc.body?.broker_extras ?? {}),
            layout_profile: 'v2.5',
          },
        };
        const pptxOut = await renderer.render(input);
        const deck = await renderer.prepareDeck(input);
        await resolveDeckVisualAssetsForPdf(deck);
        const htmlText = await renderPreparedDeckToVectorHtml(deck, { embedFonts: true });

        const sectionMatches = htmlText.match(/<section\b[^>]*class="im-slide-page/g) ?? [];
        expect(pptxOut.slideCount).toBe(sectionMatches.length);
        expect(htmlText).not.toMatch(/class="(?:gen-blocks|gen-prose)"/);

        if (name === 'owner-seocho-r3') {
          expect(deck.sequence.some((s) => s.archetype === 'A28' && s.dataKey === 'hqOccupancy')).toBe(true);
        } else if (name === 'development-jamwon-r3') {
          expect(deck.sequence.some((s) => s.archetype === 'A29' && s.dataKey === 'devParcel')).toBe(true);
        } else if (name === 'trading-sinsa-r3') {
          expect(deck.sequence.some((s) => s.archetype === 'A26' && s.dataKey === 'tradingValueAdd')).toBe(true);
        } else if (name === 'operating-hotel-r2') {
          expect(deck.sequence.some((s) => s.archetype === 'A30' && s.dataKey === 'hotelOps')).toBe(true);
        }

        const expectedFacts = loadExpectedFacts(name);
        const askEok = expectedFacts?.facts?.find((f: any) => f.key === '매매가' || f.label?.includes('매매가'))?.mustContain?.[0];
        if (askEok) {
          expect(htmlText).toContain(String(askEok));
        }
      }
    } finally {
      guard && setOfflineEnrichment(null);
      if (prevOffline === undefined) delete process.env.OFFLINE_RENDER;
      else process.env.OFFLINE_RENDER = prevOffline;
    }
  }, 120_000);

  it('C2b-5 R13 posture refinements: HQ 1,000sqm break-even, Dev Art.84 dominant zone & road width, Hotel 실적, Trading 3-comp avg', () => {
    const cmp = buildHqCostCompareVm({
      askingPriceKrw: 16_000_000_000,
      usableAreaSqm: 1240,
      officeOnlyAreaSqm: 1000,
      areaScopeNote: '지상 업무공간 기준 · 지하 주차·기계실 제외',
      benchmarkRentPerPyManwon: 12,
      benchmarkSource: '인근 시세 참고',
      benchmarkAsOf: '2026.12',
    });
    expect(cmp).not.toBeNull();
    expect(cmp?.leaseCard.annualRentLabel).toBe('연 5.40억 원');
    expect(cmp?.leaseCard.basisLine).toContain('연 4.36억 원');
    expect(cmp?.ownershipCard.annualCostLabel).toBe('연간 보유비용: 금융·세무 조건 확정 후 산정');
    expect(cmp?.ownershipCard.askingPriceLabel).toContain('참고 임차료율 연 3.38%');
    expect(cmp?.ownershipCard.askingPriceLabel).not.toContain('환산 임차비율');
    expect(cmp?.ownershipCard.diffLine).toContain('차액을 비교합니다');
    expect(JSON.stringify(cmp)).toContain('1,000㎡');
    expect(JSON.stringify(cmp)).toContain('3.38%');

    const devVm = buildDevLandParcelVm({
      landAreaSqm: 640,
      askingPriceKrw: 21_500_000_000,
      address: '신도시 청람동 10-1',
      zoningDistrict: '제3종일반주거지역',
      zoningShares: [
        { zone: '제3종일반주거지역', areaSqm: 384, sharePct: 60 },
        { zone: '제2종일반주거지역(7층)', areaSqm: 256, sharePct: 40 },
      ],
      parcels: [
        { jibun: '10-1', jimok: '대', areaSqm: 240, zoning: '제3종일반주거지역' },
        { jibun: '10-2', jimok: '대', areaSqm: 240, zoning: '제3종일반주거지역/제2종' },
        { jibun: '10-3', jimok: '대', areaSqm: 160, zoning: '제2종일반주거지역(7층)' },
      ],
      bulkSaleConfirmed: true,
      existingOccupancyNote: '기존 건물 임차 중',
      evictionResponsibility: '매도인 잔금 전 명도 조건(세부 합의서 실사 확인)',
      roadWidthMeters: 25,
      roadConditionText: '25m 대로변 및 6m 이면도로 코너',
      plannedFarPct: 320,
      targetTotalScalePyeong: 780,
    });
    expect(devVm.kpis[1].sub).toContain('최소 용도지역 부분');
    expect(devVm.kpis[2].sub).toContain('약 780평');
    expect(devVm.article84Summary).toContain('제3종일반주거지역');
    expect(devVm.parcelTotalRow?.countLabel).toBe('합계 (3필지)');
    expect(devVm.checklistRows.find((r) => r.label.includes('접면도로'))?.value).toContain('25m 대로변');
    expect(JSON.stringify(devVm)).not.toContain('((');
    const sunChecklist = devVm.checklistRows.find((r) => r.label.includes('일조사선'))?.value ?? '';
    expect(sunChecklist).toContain('건축법 제61조');
    expect(sunChecklist).toContain('건축법 제54조');

    const seed05 = IM_V2_COLD_HOLDOUT_SEEDS.find((s) => s.caseId === 'IM-LIVE-05')!;
    const seed08 = IM_V2_COLD_HOLDOUT_SEEDS.find((s) => s.caseId === 'IM-LIVE-08')!;
    const names05 = new Set(
      (seed05.buildBody().floor_leases ?? [])
        .filter((r: any) => r.lease_state === '임대중')
        .map((r: any) => String(r.tenant_name ?? '').trim()),
    );
    const names08 = new Set(
      (seed08.buildBody().floor_leases ?? [])
        .filter((r: any) => r.lease_state === '임대중')
        .map((r: any) => String(r.tenant_name ?? '').trim()),
    );
    const tenantOverlap = [...names05].filter((n) => names08.has(n));
    expect(tenantOverlap).toEqual([]);

    const hotelVm = buildHotelOpsVm({
      askingPriceKrw: 14_800_000_000,
      totalRooms: 48,
      occPct: 82,
      adrKrw: 135_000,
      annualRevenueKrw: 1_940_000_000,
      annualGopKrw: 795_000_000,
      gopMarginPct: 41,
      gopDefinitionConfirmed: true,
      opsSource: '운영사 제공 최근 12개월 실적(미검증)',
      opsPeriod: '2025.11~2026.10',
    });
    expect(hotelVm.kpis[3].label).toContain('RevPAR');
    expect(hotelVm.kpis[3].sourceAndPeriod).toContain('실적 기준');
    expect(hotelVm.kpis[3].sourceAndPeriod).not.toContain('결산 환산');
    expect(hotelVm.facilityRows.some((r) => r.value.includes('공중위생관리법 제3조의2'))).toBe(true);
    expect(hotelVm.gopNotice).toMatch(/마진 41\.0% 적용 추정 영업총이익/);

    const tradingVm = buildTradingValueAddVm({
      askingPriceKrw: 24_000_000_000,
      landAreaSqm: 485.95,
      builtYear: 1996,
      seismicConfirmed: true,
      comparables: [
        { address: '사례 A', dealDate: '2026.07', builtYear: 2018, farPct: 240, landAreaSqm: 420, landUnitPriceManwon: 15000 },
        { address: '사례 B', dealDate: '2026.05', builtYear: 2016, farPct: 235, landAreaSqm: 500, landUnitPriceManwon: 16200 },
        { address: '사례 C', dealDate: '2026.03', builtYear: 2019, farPct: 250, landAreaSqm: 460, landUnitPriceManwon: 15600 },
        { address: '호가 D', kind: 'asking', dealDate: '2026.11', landAreaSqm: 480, landUnitPriceManwon: 18000 },
      ],
    });
    expect(tradingVm.valueAddRows.find((r) => r.label.includes('내진'))?.value).toContain('원문 대조 예정');
    expect(tradingVm.actualSalesAvgLabel).toBe('거래 3건 평균 1억 5,600만/평');
    expect(tradingVm.askingListingsHeading).toContain('평균 산정 제외');
  });
});
