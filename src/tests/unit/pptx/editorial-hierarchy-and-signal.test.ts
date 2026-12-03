/**
 * @file src/tests/unit/pptx/editorial-hierarchy-and-signal.test.ts
 * @description PPTX IM 편집 디자인 5단계 시각적 위계 · 토지 2단 법령 트리아지 · 무중복 · 4단계 시장 시그널 3-Way 정합성 검증
 */

import { describe, it, expect } from 'vitest';
import pptxgen from 'pptxgenjs';
import AdmZip from 'adm-zip';
import sharp from 'sharp';
import { IM_EDITORIAL_SCALE, splitStatValueAndSub } from '@/domain/building/mobile-im/pptx/imlib';
import { buildA02StatGrid } from '@/domain/building/mobile-im/pptx/archetypes/a02-stat-grid';
import { buildA06Diagram } from '@/domain/building/mobile-im/pptx/archetypes/a06-diagram';
import { buildA23YieldFormula } from '@/domain/building/mobile-im/pptx/archetypes/a23-yield-formula';
import {
  buildA27LandUsePlan,
  buildBasicLandSlideData,
} from '@/domain/building/mobile-im/pptx/archetypes/a27-land-use-plan';
import { buildBasicLocationRightData } from '@/domain/building/mobile-im/pptx/location-facts-builder';
import { validateEditorialHierarchyAndTautology } from '@/domain/building/mobile-im/pptx/editorial-hierarchy-validator';
import { triageLandUseRegulations } from '@/lib/external/land-use-api';
import { embedMapMarkerMeta } from '@/lib/external/map-overlay-meta';
import { buildSlidesHtmlExport } from '@/lib/im-lite/slides-html-builder';

describe('PPTX IM Editorial Hierarchy, Land Triage & 4-Stage Market Signal Suite', () => {
  it('1. splitStatValueAndSub normalizes long vacancy KPI strings so all 6 KPI cards render at uniform 20pt Bold', () => {
    const parsed = splitStatValueAndSub('공실 2개 호실 · 191평 (25.3%)', '');
    expect(parsed.mainValue).toBe('공실 25.3%');
    expect(parsed.mergedSub).toBe('2개 호실 · 191평');
    expect(IM_EDITORIAL_SCALE.L3_KPI_VALUE).toBe(20);
  });

  it('2. triageLandUseRegulations strips <법률명> noise, prioritizes actionable restrictions, and condenses urban boilerplate', () => {
    const raw =
      '가축사육제한구역<가축분뇨의 관리 및 이용에 관한 법률>, 가로구역별 최고높이 제한지역<건축법>, 대공방어협조구역(위탁고도:77-257m)<군사기지 및 군사시설 보호법>, 과밀억제권역<수도권정비계획법>, (한강)폐기물매립시설 설치제한지역<한강수계 상수원수질개선 및 주민지원 등에 관한 법률>, 중점경관관리구역(2016-11-24), 토지거래계약에관한허가구역<부동산 거래신고 등에 관한 법률>, 교육환경보호구역<교육환경 보호에 관한 법률>(저촉)';
    const triaged = triageLandUseRegulations(raw);
    expect(triaged.primaryText).toContain('토지거래계약에관한허가구역');
    expect(triaged.primaryText).toContain('교육환경보호구역(저촉)');
    expect(triaged.primaryText).toContain('가로구역별 최고높이 제한지역');
    expect(triaged.primaryText).toContain('중점경관관리구역');
    expect(triaged.primaryText).not.toContain('<');
    expect(triaged.secondaryText).toContain('도시 기본규제');
    expect(triaged.secondaryText).not.toContain('<');
  });

  it('3. Multi-parcel 더레드빌딩 deck passes G70~G74 hard gates (zero <8pt text, lossless PNG cadastral, 4-stage signals, zero tautology)', async () => {
    const pngBuf = embedMapMarkerMeta(
      await sharp({
        create: {
          width: 480,
          height: 360,
          channels: 4,
          background: { r: 244, g: 242, b: 236, alpha: 1 },
        },
      })
        .png()
        .toBuffer(),
      { v: 1, target: { x: 0.5, y: 0.5 }, imgW: 480, imgH: 360, hasPolygon: true },
    );

    const pres = new pptxgen();
    pres.layout = 'LAYOUT_WIDE';

    // Slide 1 (Summary A02)
    buildA02StatGrid({
      pres,
      slideNum: 2,
      docno: 'IM-THERED',
      grade: 'A',
      provenance: {},
      data: {
        title: '요약',
        leadSentence: '서울 영등포구 선유동2로 73 소재 근린생활시설 투자 요약입니다.',
        stats: [
          { value: '160억원', label: '매각 희망가' },
          { value: '2.54%', label: '연간 임대수익률' },
          { value: '2,499.4㎡', label: '연면적 (756.1평)' },
          { value: '518.7㎡', label: '대지면적 (156.9평)' },
          { value: 'B1/7F', label: '규모 · 준공 2021년' },
          { value: '공실 2개 호실 · 191평 (25.3%)', label: '임대 현황' },
        ],
        highlights: [
          '선유도역 도보 3분 역세권 코너 입지 — 9호선 급행 인접 및 공항대로·양평로 광역 접근성 확보',
          '2021년 신축급 우량 근생 — 승강기·자주식 주차 완비로 추가 자본적 지출 부담 최소화',
          '잔여 공실(25.3%) 임대 완료 시 수익률 상승 여력 — 우량 오피스·메디컬 임차 수요 풍부',
        ],
      },
    });

    // Slide 2 (Location A06 with 4-Stage Market Signal)
    const locRight = buildBasicLocationRightData({
      twoLineAddress: '서울특별시 영등포구 선유동2로 73 (양평동4가 117 외 2필지)',
      ssot: {
        pnu: '1156012800101170000',
        address: '서울특별시 영등포구 선유동2로 73',
      },
      externalPoi: {
        nearestStation: { name: '선유도역 9호선', distanceM: 230, walkMinutes: 3 },
        poiCounts: { restaurant: 48, cafe: 22, convenience: 9 },
        apartmentHouseholds: 2400,
      },
      brokerExtras: {
        location_grades: { transit: '우수' },
      },
    });
    await buildA06Diagram({
      pres,
      slideNum: 4,
      docno: 'IM-THERED',
      grade: 'A',
      provenance: {},
      data: {
        title: '입지 정보',
        left: { source: '© 카카오맵' },
        right: locRight,
      },
    });

    // Slide 3 (Land A27 with 3 parcels & lossless PNG)
    const threeParcels = [
      { pnu: '1156012800101170000', jibun: '117', landCategory: '대', areaM2: 310.2 },
      { pnu: '1156012800101170001', jibun: '117-1', landCategory: '대', areaM2: 128.5 },
      { pnu: '1156012800101170002', jibun: '117-2', landCategory: '대', areaM2: 80.0 },
    ];
    const landData = buildBasicLandSlideData({
      ssot: {
        pnu: '1156012800101170000',
        address: '서울특별시 영등포구 양평동4가 117 외 2필지',
        land_area_sqm: 518.7,
        zoning: '준공업지역',
        official_land_price_per_sqm: 7_210_000,
        parcels: threeParcels,
      },
      enrichment: {
        cadastralMapImage: `data:image/png;base64,${pngBuf.toString('base64')}`,
        landUsePlan: {
          zoningDistrict: '준공업지역',
          jibunAddress: '서울특별시 영등포구 양평동4가 117',
          lndcgrCodeNm: '대',
          pblntfPclnd: 7_210_000,
          stdrYear: '2025',
          stdrMt: '01',
          roadAccess: '중로각지',
          landShape: '세로장방형',
        },
      },
    });
    await buildA27LandUsePlan({
      pres,
      slideNum: 5,
      docno: 'IM-THERED',
      grade: 'A',
      provenance: {},
      data: landData,
    });

    // Slide 4 (Yield A23 with non-duplicate bottom briefing)
    buildA23YieldFormula({
      pres,
      slideNum: 7,
      docno: 'IM-THERED',
      grade: 'A',
      provenance: {},
      data: {
        annualRent: 388_800_000,
        totalDeposit: 700_000_000,
        askingPrice: 16_000_000_000,
        capRateAsIs: 2.54,
        landAreaSqm: 518.7,
        gfaSqm: 2499.4,
        vacancyPct: 25.3,
        address: '서울특별시 영등포구 양평동4가 117',
        pnu: '1156012800101170000',
      },
    });

    const pptxBuf = (await pres.write({ outputType: 'nodebuffer' })) as Buffer;
    const report = validateEditorialHierarchyAndTautology(pptxBuf);
    expect(report.violations).toEqual([]);
    expect(report.ok).toBe(true);

    // Multi-parcel breakdown folded cleanly into 구성 필지 row (no cramped 3rd 8pt table)
    const zip = new AdmZip(pptxBuf);
    const landXml = zip.getEntry('ppt/slides/slide3.xml')?.getData().toString('utf-8') || '';
    expect(landXml).toContain('3필지 합계');
    expect(landXml).toContain('구성 필지');
    expect(landXml).not.toContain('개별 필지 내역');

    // Uniform 20pt (sz="2000") across all 6 KPI cards on Summary slide
    const summaryXml = zip.getEntry('ppt/slides/slide1.xml')?.getData().toString('utf-8') || '';
    const sz2000Matches = [...summaryXml.matchAll(/sz="2000"/g)];
    expect(sz2000Matches.length).toBeGreaterThanOrEqual(6);
  });

  it('4. 3-Way HTML/PDF slides-html-builder renders 4-stage market signals and 2-tier triaged land regulations', () => {
    const html = buildSlidesHtmlExport({
      buildingId: 'bld-thered',
      title: '더레드빌딩',
      building: {
        address: '서울특별시 영등포구 선유동2로 73',
        pnu: '1156012800101170000',
      },
      brokerInfo: {
        displayName: '이상덕 대표공인중개사',
        company: '크리딜 부동산중개법인',
      },
      content: {
        pnu: '1156012800101170000',
        broker_extras: {
          location_grades: { walk: '우수', commercial: '보통' },
        },
        enrichment: {
          locationPoi: {
            nearestStation: { name: '선유도역', walkMinutes: 3, distanceM: 230 },
            poiCounts: { restaurant: 40, cafe: 18 },
          },
          landUsePlan: {
            zoningDistrict: '준공업지역',
            etcLawAreaDstrcNm:
              '가축사육제한구역<가축분뇨의 관리 및 이용에 관한 법률>, 교육환경보호구역<교육환경 보호에 관한 법률>(저촉)',
          },
        },
      },
    });

    expect(html).toContain('data-location-signals="true"');
    expect(html).toContain('역세권 · 도보');
    expect(html).toContain('권역 지가 · 시장');
    expect(html).toContain('우수 ●●●●');
    expect(html).toContain('보통 ●●○○');
    expect(html).toContain('교육환경보호구역(저촉)');
    expect(html).not.toContain('&lt;가축분뇨의 관리 및 이용에 관한 법률&gt;');
  });
});
