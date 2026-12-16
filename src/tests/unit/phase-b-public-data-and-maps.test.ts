import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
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
import { embedMapMarkerMeta, readMapMarkerMeta } from '@/lib/external/map-overlay-meta';
import {
  fetchCadastralMapImage,
  stylizeDistrictPlanLayer,
  stylizeUrbanRoadLayer,
} from '@/lib/external/vworld-wms-cadastral';
import { renderLandSlide } from '@/domain/building/mobile-im/pdf/slides/land-slide';
import { renderLocationSlide } from '@/domain/building/mobile-im/pdf/slides/location-slide';
import {
  buildA27LandUsePlan,
  buildBasicLandSlideData,
} from '@/domain/building/mobile-im/pptx/archetypes/a27-land-use-plan';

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

  it('evaluateNationalPlanningArticle84 applies weighted average when smallest zone <= 330㎡ (660㎡ strip commercial) and separate rules when exceeded or green zone mixed', () => {
    const under330 = evaluateNationalPlanningArticle84({
      pnu: '1168010100107360001',
      totalAreaSqm: 1000,
      zoningShares: [
        { zone: '준주거지역', areaSqm: 670, totalAreaSqm: 1000, sharePct: 67 },
        { zone: '제2종일반주거지역', areaSqm: 330, totalAreaSqm: 1000, sharePct: 33 },
      ],
    });
    expect(under330?.rule).toBe('article84_weighted_under_limit');
    expect(under330?.weightedBcrPct).toBe(60);
    expect(under330?.weightedFarPct).toBe(334);
    expect(under330?.summary).toContain('330㎡ 이하');
    expect(under330?.summary).toContain('조례 가중평균 참고 60% / 334%');
    expect(under330?.summary).not.toContain('법정');

    const over330 = evaluateNationalPlanningArticle84({
      pnu: '1168010100107360001',
      totalAreaSqm: 1200,
      zoningShares: [
        { zone: '준주거지역', areaSqm: 720, totalAreaSqm: 1200, sharePct: 60 },
        { zone: '제2종일반주거지역', areaSqm: 480, totalAreaSqm: 1200, sharePct: 40 },
      ],
    });
    expect(over330?.rule).toBe('article84_separate_over_limit');
    expect(over330?.weightedBcrPct).toBeUndefined();
    expect(over330?.weightedFarPct).toBeUndefined();
    expect(over330?.summary).toContain('330㎡ 초과');
    expect(over330?.summary).not.toContain('법정');

    const strip660 = evaluateNationalPlanningArticle84({
      pnu: '1168010100107360001',
      totalAreaSqm: 1660,
      isRoadsideStripCommercial: true,
      zoningShares: [
        { zone: '일반상업지역', areaSqm: 1000, totalAreaSqm: 1660, sharePct: 60.2 },
        { zone: '제3종일반주거지역', areaSqm: 660, totalAreaSqm: 1660, sharePct: 39.8 },
      ],
    });
    expect(strip660?.rule).toBe('article84_weighted_under_limit');
    expect(strip660?.summary).toContain('660㎡ 이하');
    expect(strip660?.weightedFarPct).toBeGreaterThan(250);

    const greenMixed = evaluateNationalPlanningArticle84({
      pnu: '1168010100107360001',
      totalAreaSqm: 1000,
      zoningShares: [
        { zone: '제2종일반주거지역', areaSqm: 750, totalAreaSqm: 1000, sharePct: 75 },
        { zone: '자연녹지지역', areaSqm: 250, totalAreaSqm: 1000, sharePct: 25 },
      ],
    });
    expect(greenMixed?.rule).toBe('article84_green_separate');
    expect(greenMixed?.weightedFarPct).toBeUndefined();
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

  it('stylizeUrbanRoadLayer and stylizeDistrictPlanLayer handle transparent vs filled WMS overlays cleanly', async () => {
    const emptyPng = await sharp({
      create: { width: 80, height: 60, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer();

    expect((await stylizeUrbanRoadLayer(sharp, emptyPng)).hasData).toBe(false);
    expect((await stylizeDistrictPlanLayer(sharp, emptyPng)).hasData).toBe(false);

    // Urban road: white interior + red dashed/solid border pixels
    const roadRaw = Buffer.alloc(80 * 60 * 4);
    for (let y = 20; y < 40; y++) {
      for (let x = 0; x < 80; x++) {
        const p = (y * 80 + x) * 4;
        const isEdge = y === 20 || y === 39;
        roadRaw[p] = 240;
        roadRaw[p + 1] = isEdge ? 80 : 240;
        roadRaw[p + 2] = isEdge ? 80 : 240;
        roadRaw[p + 3] = 160;
      }
    }
    const roadPng = await sharp(roadRaw, { raw: { width: 80, height: 60, channels: 4 } })
      .png()
      .toBuffer();
    const styledRoad = await stylizeUrbanRoadLayer(sharp, roadPng);
    expect(styledRoad.hasData).toBe(true);
    expect(styledRoad.buffer).not.toBeNull();
    const roadPx = await sharp(styledRoad.buffer!).ensureAlpha().raw().toBuffer();
    // Red border transformed to #D94242 family, interior boosted white tint
    const edgeIdx = (20 * 80 + 40) * 4;
    expect(roadPx[edgeIdx]).toBe(217);
    expect(roadPx[edgeIdx + 1]).toBe(56);
    const midIdx = (30 * 80 + 40) * 4;
    expect(roadPx[midIdx]).toBe(255);
    expect(roadPx[midIdx + 3]).toBeGreaterThan(100);

    // District plan: partial blue slab inside 80x60 frame (leaves frame edge untouched, highlights true boundary + subtle hatch)
    const distRaw = Buffer.alloc(80 * 60 * 4);
    for (let y = 15; y < 45; y++) {
      for (let x = 15; x < 65; x++) {
        const p = (y * 80 + x) * 4;
        distRaw[p] = 96;
        distRaw[p + 1] = 160;
        distRaw[p + 2] = 255;
        distRaw[p + 3] = 176;
      }
    }
    const distPng = await sharp(distRaw, { raw: { width: 80, height: 60, channels: 4 } })
      .png()
      .toBuffer();
    const styledDist = await stylizeDistrictPlanLayer(sharp, distPng);
    expect(styledDist.hasData).toBe(true);
    expect(styledDist.buffer).not.toBeNull();
    const distPx = await sharp(styledDist.buffer!).ensureAlpha().raw().toBuffer();
    // Boundary at (40, 15) should be cobalt blue #1D4ED8
    const bIdx = (15 * 80 + 40) * 4;
    expect(distPx[bIdx]).toBe(29);
    expect(distPx[bIdx + 1]).toBe(78);
    expect(distPx[bIdx + 2]).toBe(216);
    expect(distPx[bIdx + 3]).toBe(225);
    // Interior pixels should be subtle (alpha <= 80) so zoning colors stay readable
    let highAlphaCount = 0;
    for (let y = 20; y < 40; y++) {
      for (let x = 20; x < 60; x++) {
        if (distPx[(y * 80 + x) * 4 + 3] > 80) highAlphaCount++;
      }
    }
    expect(highAlphaCount).toBe(0);
  });

  it('fetchCadastralMapImage fetches uq111..114 + upisuq151 + upisuq161, embeds layer flags in PNG meta, and falls back gracefully', async () => {
    const prevKey = process.env.VWORLD_API_KEY;
    process.env.VWORLD_API_KEY = 'dummy-vworld-key';
    const makePng = async (r: number, g: number, b: number, a: number) =>
      sharp({ create: { width: 120, height: 90, channels: 4, background: { r, g, b, alpha: a } } })
        .png()
        .toBuffer();

    const cadPng = await makePng(60, 60, 60, 0.7);
    const zonePng = await makePng(240, 150, 200, 0.7);
    const roadPng = await makePng(240, 240, 240, 0.65);
    const distPng = await makePng(96, 160, 255, 0.7);

    const requestedLayers: string[] = [];
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('req/data')) {
        return new Response(
          JSON.stringify({ response: { status: 'NOT_FOUND', result: { featureCollection: { features: [] } } } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('req/wms')) {
        const u = new URL(url);
        const layers = u.searchParams.get('LAYERS') || '';
        const styles = u.searchParams.get('STYLES') ?? '';
        requestedLayers.push(`${layers}|${styles}`);
        if (layers === 'lp_pa_cbnd_bonbun,lp_pa_cbnd_bubun') {
          return new Response(cadPng, { status: 200, headers: { 'Content-Type': 'image/png' } });
        }
        if (layers === 'lt_c_uq111,lt_c_uq112,lt_c_uq113,lt_c_uq114') {
          return new Response(zonePng, { status: 200, headers: { 'Content-Type': 'image/png' } });
        }
        if (layers === 'lt_c_upisuq151') {
          return new Response(roadPng, { status: 200, headers: { 'Content-Type': 'image/png' } });
        }
        if (layers === 'lt_c_upisuq161') {
          return new Response(distPng, { status: 200, headers: { 'Content-Type': 'image/png' } });
        }
      }
      return new Response('err', { status: 500 });
    });

    try {
      const res = await fetchCadastralMapImage(37.5007, 127.0365, 120, 90, 150, '1168010100107360001');
      expect(res).not.toBeNull();
      expect(requestedLayers).toContain('lt_c_uq111,lt_c_uq112,lt_c_uq113,lt_c_uq114|,,,');
      expect(requestedLayers).toContain('lt_c_upisuq151|');
      expect(requestedLayers).toContain('lt_c_upisuq161|');
      expect(res?.hasZoningLayer).toBe(true);
      expect(res?.hasUrbanRoadLayer).toBe(true);
      expect(res?.hasDistrictPlanLayer).toBe(true);
      const meta = readMapMarkerMeta(res!.buffer);
      expect(meta?.hasZoningLayer).toBe(true);
      expect(meta?.hasUrbanRoadLayer).toBe(true);
      expect(meta?.hasDistrictPlanLayer).toBe(true);

      // Negative / graceful fallback: optional road & district layers return XML error
      spy.mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes('req/wms')) {
          const layers = new URL(url).searchParams.get('LAYERS') || '';
          if (layers === 'lp_pa_cbnd_bonbun,lp_pa_cbnd_bubun') {
            return new Response(cadPng, { status: 200, headers: { 'Content-Type': 'image/png' } });
          }
          if (layers.includes('lt_c_uq111')) {
            return new Response(zonePng, { status: 200, headers: { 'Content-Type': 'image/png' } });
          }
          return new Response('<ServiceExceptionReport/>', { status: 200, headers: { 'Content-Type': 'application/xml' } });
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
      const fbRes = await fetchCadastralMapImage(37.5007, 127.0365, 120, 90, 150, '1168010100107360001');
      expect(fbRes).not.toBeNull();
      expect(fbRes?.hasZoningLayer).toBe(true);
      expect(fbRes?.hasUrbanRoadLayer).toBe(false);
      expect(fbRes?.hasDistrictPlanLayer).toBe(false);
    } finally {
      spy.mockRestore();
      if (prevKey !== undefined) process.env.VWORLD_API_KEY = prevKey;
      else delete process.env.VWORLD_API_KEY;
    }
  });

  it('PPTX A27 and PDF renderLandSlide conditionally render 도시계획도로 and 지구단위계획 legends only when mapMeta flags are true', async () => {
    const rawPng = await sharp({
      create: { width: 200, height: 150, channels: 4, background: { r: 248, g: 245, b: 235, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const withOverlaysPng = embedMapMarkerMeta(rawPng, {
      v: 1,
      target: { x: 0.5, y: 0.5 },
      imgW: 200,
      imgH: 150,
      hasPolygon: true,
      hasZoningLayer: true,
      hasUrbanRoadLayer: true,
      hasDistrictPlanLayer: true,
    });
    const legacyPng = embedMapMarkerMeta(rawPng, {
      v: 1,
      target: { x: 0.5, y: 0.5 },
      imgW: 200,
      imgH: 150,
      hasPolygon: true,
      hasZoningLayer: true,
    });

    const baseEnrich = {
      landUsePlan: { zoningDistrict: '일반상업지역', jibunAddress: '서울특별시 강남구 역삼동 736-1', landArea: 500 },
    };
    const withData = buildBasicLandSlideData({
      enrichment: { ...baseEnrich, cadastralMapImage: `data:image/png;base64,${withOverlaysPng.toString('base64')}` },
      ssot: { pnu: '1168010100107360001', land_area_sqm: 500 },
    });
    const legacyData = buildBasicLandSlideData({
      enrichment: { ...baseEnrich, cadastralMapImage: `data:image/png;base64,${legacyPng.toString('base64')}` },
      ssot: { pnu: '1168010100107360001', land_area_sqm: 500 },
    });

    expect(withData.zoningLegend.map((l: { label: string }) => l.label)).toEqual([
      '일반상업지역',
      '본건 필지 경계',
      '도시계획도로',
      '지구단위계획',
    ]);
    expect(legacyData.zoningLegend.map((l: { label: string }) => l.label)).toEqual([
      '일반상업지역',
      '본건 필지 경계',
    ]);

    const pdfWith = renderLandSlide(5, 'LAND & ZONING', '토지 정보', withData, 'IM-TEST03');
    expect(pdfWith).toContain('도시계획도로');
    expect(pdfWith).toContain('지구단위계획');

    const pdfLegacy = renderLandSlide(5, 'LAND & ZONING', '토지 정보', legacyData, 'IM-TEST03');
    expect(pdfLegacy).not.toContain('도시계획도로');
    expect(pdfLegacy).not.toContain('지구단위계획');

    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    await buildA27LandUsePlan({ pres, slideNum: 5, data: withData, docno: 'IM-TEST03' });
    const pptxBuf = (await pres.write({ outputType: 'nodebuffer' })) as Buffer;
    const zip = await JSZip.loadAsync(pptxBuf);
    const slideXml = await zip.file('ppt/slides/slide1.xml')!.async('string');
    expect(slideXml).toContain('도시계획도로');
    expect(slideXml).toContain('지구단위계획');
  });
});
