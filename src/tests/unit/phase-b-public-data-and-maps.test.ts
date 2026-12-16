import { describe, expect, it, vi } from 'vitest';
import {
  evaluateNationalPlanningArticle84,
  lookupMunicipalZoningOrdinance,
} from '@/domain/building/mobile-im/municipal-zoning-ordinance';
import {
  buildNorthArrowSvg,
  buildScaleBarSvg,
  chooseNiceScaleBarM,
  poiMarkerFill,
} from '@/domain/building/mobile-im/pptx/utils/location-map-overlay';
import { fetchLandPriceHistory } from '@/lib/external/land-price-api';
import { renderLandSlide } from '@/domain/building/mobile-im/pdf/slides/land-slide';
import { renderLocationSlide } from '@/domain/building/mobile-im/pdf/slides/location-slide';
import { buildBasicLandSlideData } from '@/domain/building/mobile-im/pptx/archetypes/a27-land-use-plan';

describe('Phase B — 지자체 조례 DB · 국토계획법 제84조 · 공시지가 폴백 · 지도/지적도 패리티', () => {
  it('lookupMunicipalZoningOrdinance resolves Seoul/Busan/Seongnam ordinances without "법정" and returns null for fictional jurisdictions', () => {
    const seoul = lookupMunicipalZoningOrdinance({
      pnu: '1168010100107360001',
      zoningDistrict: '일반상업지역',
    });
    expect(seoul).not.toBeNull();
    expect(seoul?.bcrPct).toBe(60);
    expect(seoul?.farPct).toBe(800);
    expect(seoul?.ordinanceTitle).toBe('서울시 도시계획조례');
    expect(seoul?.referenceLabel).toContain('조례 기준');
    expect(seoul?.referenceLabel).not.toContain('법정');

    const busan = lookupMunicipalZoningOrdinance({
      address: '부산광역시 해운대구 우동 123-4',
      zoningDistrict: '일반상업지역',
    });
    expect(busan?.bcrPct).toBe(70);
    expect(busan?.farPct).toBe(1000);

    const seongnam = lookupMunicipalZoningOrdinance({
      pnu: '4113510900100010001',
      zoningDistrict: '제3종일반주거지역',
    });
    expect(seongnam?.bcrPct).toBe(50);
    expect(seongnam?.farPct).toBe(280);

    const fictional = lookupMunicipalZoningOrdinance({
      address: '샘플특별시 한빛구 미래밸리로 12',
      zoningDistrict: '일반상업지역',
    });
    expect(fictional).toBeNull();
  });

  it('evaluateNationalPlanningArticle84 detects <=330㎡ dominant rule vs >330㎡ ordinance weighted average', () => {
    const dom330 = evaluateNationalPlanningArticle84({
      pnu: '1168010100107360001',
      totalAreaSqm: 1000,
      zoningShares: [
        { zone: '제3종일반주거지역', areaSqm: 750, totalAreaSqm: 1000, sharePct: 75 },
        { zone: '제2종일반주거지역', areaSqm: 250, totalAreaSqm: 1000, sharePct: 25 },
      ],
    });
    expect(dom330?.rule).toBe('article84_dominant_330');
    expect(dom330?.summary).toContain('제84조(330㎡ 이하)');
    expect(dom330?.summary).not.toContain('법정');

    const weighted = evaluateNationalPlanningArticle84({
      pnu: '1168010100107360001',
      totalAreaSqm: 1200,
      zoningShares: [
        { zone: '준주거지역', areaSqm: 720, totalAreaSqm: 1200, sharePct: 60 },
        { zone: '제2종일반주거지역', areaSqm: 480, totalAreaSqm: 1200, sharePct: 40 },
      ],
    });
    expect(weighted?.rule).toBe('article84_weighted');
    expect(weighted?.weightedBcrPct).toBe(60);
    expect(weighted?.weightedFarPct).toBe(320);
    expect(weighted?.summary).toContain('조례 가중평균 참고 60% / 320%');
    expect(weighted?.summary).not.toContain('법정');
  });

  it('map vector overlays (North arrow, Scale bar, 4-hue POI markers) use zero <text> tags (Rule 66)', () => {
    expect(poiMarkerFill('station')).toBe('#1D4ED8');
    expect(poiMarkerFill('road')).toBe('#475569');
    expect(poiMarkerFill('landmark', 'park_major')).toBe('#15803D');
    expect(poiMarkerFill('landmark', 'corporate_hq')).toBe('#132A3A');

    const scaleChoice = chooseNiceScaleBarM(0.8, 110);
    expect(scaleChoice.meters).toBe(100);
    expect(scaleChoice.label).toBe('100m');

    const northSvg = buildNorthArrowSvg(1120, 840).toString('utf8');
    expect(northSvg).toContain('<svg');
    expect(northSvg).not.toMatch(/<text\b/i);

    const scaleSvg = buildScaleBarSvg(1120, 840, 0.8)?.toString('utf8') || '';
    expect(scaleSvg).toContain('<svg');
    expect(scaleSvg).not.toMatch(/<text\b/i);
  });

  it('fetchLandPriceHistory falls back to data.go.kr when VWORLD_API_KEY is unset and labels source', async () => {
    const prevVw = process.env.VWORLD_API_KEY;
    const prevDg = process.env.DATA_GO_KR_API_KEY;
    delete process.env.VWORLD_API_KEY;
    process.env.DATA_GO_KR_API_KEY = 'dummy-dg-key';
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          indvdLandPrices: {
            field: [
              { stdrYear: '2022', pblntfPclnd: '10000000' },
              { stdrYear: '2026', pblntfPclnd: '12155062' },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    try {
      const res = await fetchLandPriceHistory('1168010100107360001', 5);
      expect(res).not.toBeNull();
      expect(res?.source).toBe('data_go_kr_official');
      expect(res?.history).toHaveLength(2);
      expect(res?.cagrPct).toBeCloseTo(5.0, 1);
    } finally {
      spy.mockRestore();
      if (prevVw !== undefined) process.env.VWORLD_API_KEY = prevVw;
      if (prevDg !== undefined) process.env.DATA_GO_KR_API_KEY = prevDg;
      else delete process.env.DATA_GO_KR_API_KEY;
    }
  });

  it('renderLandSlide matches PPTX parity (triaged otherLaws, ordinance note, nativeLotBadge, zoningShares callout, sitePhysicalSummary)', () => {
    const landData = buildBasicLandSlideData({
      enrichment: {
        cadastralMapImage: 'data:image/png;base64,iVBORw0KGgo=',
        landUsePlan: {
          zoningDistrict: '제3종일반주거지역',
          jibunAddress: '서울특별시 강남구 역삼동 736-1',
          lndcgrCodeNm: '대',
          roadAccess: '광대로한면',
          landShape: '사다리형',
          landArea: 500,
        },
        landUseRegulations: {
          pnu: '1168010100107360001',
          nationalLaw: '도시지역, 제3종일반주거지역, 도로(접함)',
          otherLaws:
            '가로구역별 최고높이 제한지역<건축법>, 과밀억제권역<수도권정비계획법>, 가축사육제한구역<가축분뇨의 관리 및 이용에 관한 법률>',
          article9_4: null,
          nationalItems: [],
          otherItems: [
            { code: 'UDX200', name: '가로구역별 최고높이 제한지역', conflict: '포함', law: '건축법', formatted: '가로구역별 최고높이 제한지역<건축법>' },
            { code: 'UBA100', name: '과밀억제권역', conflict: '포함', law: '수도권정비계획법', formatted: '과밀억제권역<수도권정비계획법>' },
          ],
          source: 'vworld_api',
        },
      },
      ssot: { pnu: '1168010100107360001', land_area_sqm: 500, bcr_pct: 48.2, far_pct: 235 },
    });

    const html = renderLandSlide(5, 'LAND & ZONING', '토지 정보', landData, 'IM-TEST01');
    expect(html).toContain('가로구역별 최고높이 제한지역');
    expect(html).not.toContain('<건축법>');
    expect(html).toContain('cad-lot-pill');
    expect(html).toContain('736-1 · 대');
    expect(html).toContain('cad-site-phys');
    expect(html).toContain('광대로한면 · 사다리형');
    expect(html).toContain('조례 기준 50% / 250%');
    expect(html).not.toContain('법정 50%');
  });

  it('renderLocationSlide positions target badge from overlayMeta, uses 4-hue POI legend, and avoids duplicate source note', () => {
    const html = renderLocationSlide(
      4,
      'LOCATION',
      '입지 정보',
      {
        resolvedMapDataUri: 'data:image/jpeg;base64,/9j/4AAQ',
        resolvedOverlayMeta: {
          target: { x: 0.5, y: 0.52 },
          targetTopY: 0.44,
          walkCircle: { minutes: 5, radiusM: 400 },
          pois: [
            { index: 1, poi: { kind: 'station', poiClass: 'station', label: '역삼역(2호선) 도보 3분' } },
            { index: 2, poi: { kind: 'landmark', poiClass: 'park_major', label: '선정릉공원 도보 8분' } },
          ],
        },
        left: { source: '※ 출처: 카카오맵 · 국토교통부 통계' },
        right: { sub: '입지 분석', rows: [['소재지', '서울시 강남구 역삼동']], locationGrades: [] },
      },
      'IM-TEST02',
    );
    expect(html).toContain('left:50.0%;top:43.0%;');
    expect(html).toContain('#1D4ED8');
    expect(html).toContain('#15803D');
    const sourceCount = html.split('※ 출처: 카카오맵 · 국토교통부 통계').length - 1;
    expect(sourceCount).toBe(1);
  });
});
