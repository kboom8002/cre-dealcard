/**
 * @vitest-environment jsdom
 *
 * 261204 Tester Audit Immunity Probes (gap-immunize)
 * Locks all UX, PPTX precision, and Single-SSOT Vector PDF guarantees into deterministic tests.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { renderHook, act } from '@testing-library/react';
import { splitHighlightHierarchy } from '@/domain/building/mobile-im/pptx/archetypes/a02-stat-grid';
import { buildWalkCircleSvg } from '@/domain/building/mobile-im/pptx/utils/location-map-overlay';
import { computeLocationFourGrades, buildBasicLocationRightData } from '@/domain/building/mobile-im/pptx/location-facts-builder';
import { MobileImPptxRenderer } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { renderPreparedDeckToVectorHtml } from '@/domain/building/mobile-im/pdf/basic-im-vector-html';
import { useWorkspaceAutosave, MAX_KEEPALIVE_BYTES } from '@/lib/hooks/useWorkspaceAutosave';
import {
  normalizePublicImPhotoUrl,
  isUnoptimizedPublicImPhoto,
} from '@/app/(public)/im-lite/[buildingId]/components/photo-gallery';
import { verifyR1V21ExtendedProbes } from '@/lib/qa/broker-ux-ppgt-loop';
import { synthesizeSelfEvolvingLoopReport } from '@/lib/qa/self-evolving-loop';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function buildTheRedFixtureBody() {
  return {
    preset: 'credeal_basic',
    rent_roll_meta: { area_input_unit: 'pyeong' },
    ssot_summary: {
      address: '서울특별시 영등포구 양평동4가 117, 134, 125-2',
      road_address: '서울특별시 영등포구 양평로 116-1',
      jibun_address: '서울특별시 영등포구 양평동4가 117, 134, 125-2',
      pnu: '1156012800101170000',
      pnus: ['1156012800101170000', '1156012800101340000', '1156012800101250002'],
      parcel_count: 3,
      building_name: '더레드빌딩 오피스빌딩',
      asset_type: '업무시설',
      main_usage: '업무시설',
      asking_price_manwon: 2_500_000,
      monthly_rent_total_manwon: 5150,
      monthly_rent_total_krw: 51_500_000,
      total_deposit_manwon: 68_000,
      land_area_sqm: 518.7,
      total_gross_area_sqm: 2490.88,
      zoning: '준공업지역',
      jimok: '대',
      bcr_pct: 58.4,
      far_pct: 398.8,
      parking_count: 23,
      elevator_count: 1,
      official_land_price_per_sqm: 10_300_000,
      vacancy_pct: 25.3,
      gross_yield_pct: 2.54,
      investment_posture: 'income',
    },
    parcels: [
      { pnu: '1156012800101170000', jibun: '117', landCategory: '대', areaM2: 253.9, officialPricePerM2: 10_300_000, shareRatio: 1 },
      { pnu: '1156012800101340000', jibun: '134', landCategory: '대', areaM2: 241.7, officialPricePerM2: 10_300_000, shareRatio: 1 },
      { pnu: '1156012800101250002', jibun: '125-2', landCategory: '대', areaM2: 23.1, officialPricePerM2: 10_300_000, shareRatio: 1 },
    ],
    axios_highlights: [
      {
        headline: '양평동 준공업권역 입지',
        brief: '서울 영등포구 양평동4가 3필지 합산 대지 518.7㎡ 입지 · 준공업지역',
        tone: 'amber',
      },
      {
        headline: '다층 분산 임차인 구성',
        brief: '총 보증금 68,000만원 · 월 임대료 5,150만원 · 공실 2개 호실 · 네오테크아이티·정우회계법인서부 입점',
        tone: 'sky',
      },
      {
        headline: '보증금 반영 수익 구조',
        brief: '매도 희망가 250억 원, 보증금 차감 실투자금 243.2억 원, 보증금 차감 연 수익률 2.54%',
        tone: 'mint',
      },
    ],
    floor_leases: [
      { floor: '10F', unit_label: '1001호', tenant_name: '네오테크아이티', use: '클라우드솔루션', leasable_area_sqm: 191.74, exclusive_area_sqm: 149.42, deposit_manwon: 6000, rent_manwon: 480, mgmt_fee_manwon: 95, lease_state: '임대중' },
      { floor: '9F', unit_label: '901호', tenant_name: '한강바이오랩', use: '바이오연구법인', leasable_area_sqm: 209.92, exclusive_area_sqm: 163.64, deposit_manwon: 6000, rent_manwon: 510, mgmt_fee_manwon: 105, lease_state: '임대중' },
      { floor: '8F', unit_label: '801호', tenant_name: '공실', use: '-', leasable_area_sqm: 209.92, exclusive_area_sqm: 163.64, deposit_manwon: 0, rent_manwon: 0, lease_state: '공실', is_vacant: true },
      { floor: '7F', unit_label: '701호', tenant_name: '로지스허브코리아', use: '물류IT플랫폼', leasable_area_sqm: 209.92, exclusive_area_sqm: 163.64, deposit_manwon: 6000, rent_manwon: 500, mgmt_fee_manwon: 105, lease_state: '임대중' },
      { floor: '6F', unit_label: '601호', tenant_name: '선유국제특허', use: '특허법률사무소', leasable_area_sqm: 209.92, exclusive_area_sqm: 163.64, deposit_manwon: 6000, rent_manwon: 490, mgmt_fee_manwon: 105, lease_state: '임대중' },
      { floor: '5F', unit_label: '501호', tenant_name: '스튜디오선유', use: '콘텐츠프로덕션', leasable_area_sqm: 209.92, exclusive_area_sqm: 163.64, deposit_manwon: 6000, rent_manwon: 480, mgmt_fee_manwon: 105, lease_state: '임대중' },
      { floor: '4F', unit_label: '401호', tenant_name: '서남종합기술', use: '건축엔지니어링', leasable_area_sqm: 209.92, exclusive_area_sqm: 163.64, deposit_manwon: 6000, rent_manwon: 480, mgmt_fee_manwon: 105, lease_state: '임대중' },
      { floor: '3F', unit_label: '301호', tenant_name: '정우회계법인서부', use: '세무회계컨설팅', leasable_area_sqm: 209.92, exclusive_area_sqm: 163.64, deposit_manwon: 6000, rent_manwon: 480, mgmt_fee_manwon: 105, lease_state: '임대중' },
      { floor: '2F', unit_label: '201호', tenant_name: '선유서울치과', use: '치과의원', leasable_area_sqm: 209.92, exclusive_area_sqm: 163.64, deposit_manwon: 6000, rent_manwon: 480, mgmt_fee_manwon: 105, lease_state: '임대중' },
      { floor: '1F', unit_label: '101호', tenant_name: '직영모빌리티쇼룸', use: '완성차전시장', leasable_area_sqm: 198.35, exclusive_area_sqm: 158.68, deposit_manwon: 20000, rent_manwon: 1250, mgmt_fee_manwon: 150, lease_state: '임대중' },
      { floor: 'B1', unit_label: 'B101호', tenant_name: '공실', use: '-', leasable_area_sqm: 421.45, exclusive_area_sqm: 323.97, deposit_manwon: 0, rent_manwon: 0, lease_state: '공실', is_vacant: true },
    ],
    expected_rent_roll: [
      { floor: '10F', tenantName: '네오테크아이티', sector: '클라우드솔루션', areaSqm: 191.74, exclusiveAreaSqm: 149.42, depositManwon: 6500, monthlyRentManwon: 510 },
      { floor: '9F', tenantName: '한강바이오랩', sector: '바이오연구법인', areaSqm: 209.92, exclusiveAreaSqm: 163.64, depositManwon: 6500, monthlyRentManwon: 540 },
      { floor: '8F', tenantName: '페이브릿지코리아', sector: '핀테크오피스', areaSqm: 209.92, exclusiveAreaSqm: 163.64, depositManwon: 7000, monthlyRentManwon: 540 },
      { floor: '7F', tenantName: '로지스허브코리아', sector: '물류IT플랫폼', areaSqm: 209.92, exclusiveAreaSqm: 163.64, depositManwon: 6500, monthlyRentManwon: 530 },
      { floor: '6F', tenantName: '선유국제특허', sector: '특허법률사무소', areaSqm: 209.92, exclusiveAreaSqm: 163.64, depositManwon: 6500, monthlyRentManwon: 530 },
      { floor: '5F', tenantName: '스튜디오선유', sector: '콘텐츠프로덕션', areaSqm: 209.92, exclusiveAreaSqm: 163.64, depositManwon: 6500, monthlyRentManwon: 520 },
      { floor: '4F', tenantName: '서남종합기술', sector: '건축엔지니어링', areaSqm: 209.92, exclusiveAreaSqm: 163.64, depositManwon: 6500, monthlyRentManwon: 520 },
      { floor: '3F', tenantName: '정우회계법인서부', sector: '세무회계컨설팅', areaSqm: 209.92, exclusiveAreaSqm: 163.64, depositManwon: 6000, monthlyRentManwon: 510 },
      { floor: '2F', tenantName: '선유서울치과', sector: '치과의원', areaSqm: 209.92, exclusiveAreaSqm: 163.64, depositManwon: 6000, monthlyRentManwon: 520 },
      { floor: '1F', tenantName: '직영모빌리티쇼룸', sector: '완성차전시장', areaSqm: 198.35, exclusiveAreaSqm: 158.68, depositManwon: 20000, monthlyRentManwon: 1300 },
      { floor: 'B1', tenantName: '더그린골프존', sector: '스크린골프·라운지', areaSqm: 421.45, exclusiveAreaSqm: 323.97, depositManwon: 10000, monthlyRentManwon: 780 },
    ],
    photos_v2: [
      { url: TINY_PNG, category: 'exterior', caption: '외관 대로변접면', isHero: true },
      { url: TINY_PNG, category: 'exterior', caption: '외관 10층코너전면' },
      { url: TINY_PNG, category: 'interior', caption: '내부 기준층오피스' },
      { url: TINY_PNG, category: 'lobby', caption: '내부 승강기홀' },
    ],
    enrichment: {
      cadastralMapImage: TINY_PNG,
      locationPoi: {
        nearestStation: { name: '선유도역 9호선', distanceM: 133, walkMinutes: 2 },
        poiCounts: { restaurant: 263, cafe: 83, convenience: 22 },
      },
      landUsePlan: {
        zoningDistrict: '준공업지역',
        nationalLaw: '도시지역, 준공업지역, 지구단위계획구역',
        otherLaws: '토지거래계약에관한허가구역 · 교육환경보호구역(저촉) · 가로구역별 최고높이 제한지역 · 중점경관관리구역',
      },
    },
    sections: [
      {
        section_type: 'property_overview',
        title: '물건 개요',
        markdown: '| 항목 | 내용 |\n|---|---|\n| 소재지 | 서울특별시 영등포구 양평동4가 117, 134, 125-2 |',
      },
    ],
  };
}

describe('261204 Tester Audit Immunity Probes (gap-immunize)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('PPTX-02: splitHighlightHierarchy preserves thousands-separator commas without em-dash split', () => {
    const samples = [
      '다층 분산 임차인 구성 — 총 보증금 68,000만원, 월 임대료 5,150만원, 연면적 2,490.88㎡',
      '수익 구조 — 매입가 250억 원 (보증금 68,000만원 차감, 실투자금 243.2억 원)',
      '임대 현황 — 월세 1,250만원 · 관리비 980만원 합계 6,130만원',
    ];
    for (const s of samples) {
      const { head, tail } = splitHighlightHierarchy(s);
      const combined = `${head}${tail}`;
      expect(combined).not.toMatch(/\d\s*—\s*\d{3}/);
      expect(combined).toContain('만원');
    }
    expect(splitHighlightHierarchy(samples[0]).head + splitHighlightHierarchy(samples[0]).tail).toContain('68,000');
  });

  it('PPTX-03 (Rule 66): location-map-overlay buildWalkCircleSvg emits ZERO <text tags', () => {
    const overlaySrc = fs.readFileSync(
      path.join(REPO_ROOT, 'src/domain/building/mobile-im/pptx/utils/location-map-overlay.ts'),
      'utf8'
    );
    const codeOnly = overlaySrc.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(codeOnly).not.toMatch(/<text\b/i);
    const svg = buildWalkCircleSvg(1120, 840, 560, 420, 180, 3).toString('utf8');
    expect(svg).toContain('<circle');
    expect(svg).toContain('<path');
    expect(svg).not.toMatch(/<text\b/i);
  });

  it('PPTX-04: counts only walkable <=1km stations for 역세권 and matches 368 commercial POIs', () => {
    const stations = [
      { baseName: '선유도역', lines: ['9호선'], walkMinutes: 2, distanceM: 133, displayName: '선유도역(9호선)', formattedLabel: '', formattedName: '', lat: 0, lng: 0, reason: '' },
      { baseName: '당산역', lines: ['2호선'], walkMinutes: 10, distanceM: 767, displayName: '당산역(2호선)', formattedLabel: '', formattedName: '', lat: 0, lng: 0, reason: '' },
      { baseName: '양평역', lines: ['5호선'], walkMinutes: 16, distanceM: 1280, displayName: '양평역(5호선)', formattedLabel: '', formattedName: '', lat: 0, lng: 0, reason: '' },
      { baseName: '영등포구청역', lines: ['2호선'], walkMinutes: 18, distanceM: 1450, displayName: '영등포구청역', formattedLabel: '', formattedName: '', lat: 0, lng: 0, reason: '' },
      { baseName: '합정역', lines: ['2호선'], walkMinutes: 20, distanceM: 1600, displayName: '합정역', formattedLabel: '', formattedName: '', lat: 0, lng: 0, reason: '' },
      { baseName: '선유도2역', lines: ['경전철'], walkMinutes: 22, distanceM: 1750, displayName: '선유도2역', formattedLabel: '', formattedName: '', lat: 0, lng: 0, reason: '' },
    ];
    const grades = computeLocationFourGrades({
      mergedStations: stations as any,
      roadSummaryShort: '양평로',
      foodCount: 263,
      cafeCount: 83,
      convCount: 22,
      address: '서울특별시 영등포구 양평동4가 117',
    });
    const roadGrade = grades.find((g) => g.key === 'transit');
    expect(roadGrade?.basis).toContain('2개 역세권');
    expect(roadGrade?.basis).not.toContain('6개 역세권');

    const locRight = buildBasicLocationRightData({
      ssot: { address: '서울특별시 영등포구 양평동4가 117' },
      externalPoi: {
        poiCounts: { restaurant: 263, cafe: 83, convenience: 22 },
      },
    });
    const marketRow = locRight.rows.find(([k]) => k === '배후·상권')?.[1] || '';
    expect(marketRow).toContain('편의점 22');
    expect(marketRow).toContain('368곳');
  });

  it('PPTX-01 & PDF-01~08: Single-SSOT prepareDeck + Vector HTML parity on TheRed Building', async () => {
    const body = buildTheRedFixtureBody();
    const renderer = new MobileImPptxRenderer();
    const deck = await renderer.prepareDeck({
      buildingId: '3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54',
      preset: 'credeal_basic',
      posture: 'income',
      grade: 'A',
      doc: {
        title: '더레드빌딩 오피스빌딩',
        body,
        sections: body.sections,
      },
      building: {
        address: '서울특별시 영등포구 양평동4가 117, 134, 125-2',
        asset_type: '업무시설',
      },
      broker: {
        display_name: '진심 파트너 이상덕',
        representative_name: '차상혁',
        company_name: '제이에스부동산중개법인 주식회사',
        phone: '010-2933-5482',
        email: 'yaky99@nate.com',
        registration_no: '11680-2025-04821',
        office_address: '서울시 서초구 강남대로 85길 5 대유빌딩 3층',
      },
    });

    // Slide 7 expectedRentRoll MUST convert raw sqm into pyeong when unit is pyeong!
    const expRows: any[][] = deck.dataMap['expectedRentRoll']?.tableRows || [];
    expect(expRows.length).toBe(11);
    const totalExpectedPyeong = expRows.reduce(
      (s, r) => s + parseFloat(String(r?.[3] ?? '0').replace(/,/g, '')),
      0
    );
    expect(totalExpectedPyeong).toBeGreaterThan(745);
    expect(totalExpectedPyeong).toBeLessThan(765);

    const html = await renderPreparedDeckToVectorHtml(deck, { embedFonts: false });
    const slides = html.match(/<section class="im-slide-page/g) || [];
    expect(slides.length).toBeGreaterThanOrEqual(11);

    // Pro-forma totals strictly match expected rent roll (88,000 / 6,800), NOT AS-IS 68,000
    expect(html).toContain('88,000');
    expect(html).toContain('6,800');
    // Cover hero photo & yield chart & closing steps & broker email present
    expect(html).toContain('cover-media');
    expect(html).toContain('3.38%');
    expect(html).toContain('<svg viewBox=');
    expect(html).toContain('관심 표명');
    expect(html).toContain('yaky99@nate.com');
    // Zero poison strings
    expect(html).not.toContain('토지이음 공적장부 기준 확인');
    expect(html).not.toContain('68 — 000');
  });

  it('UX-03 & UX-05: useWorkspaceAutosave omits keepalive above MAX_KEEPALIVE_BYTES & supports markClean(cleanSnapshot)', async () => {
    const saveCalls: Array<{ keepalive?: boolean }> = [];
    const hugeRow = { id: 'x', padding: 'A'.repeat(60_000) };

    const { result } = renderHook(
      ({ data }) =>
        useWorkspaceAutosave({
          id: 'item-1',
          ready: true,
          enabled: true,
          data,
          debounceMs: 500,
          keepaliveOnUnload: true,
          onSave: async (payload) => {
            saveCalls.push({ keepalive: payload.keepalive });
            return { version: 2, savedData: payload.data };
          },
        }),
      { initialProps: { data: { text: 'init', blob: hugeRow } } }
    );

    const { rerender } = renderHook(
      ({ data }) =>
        useWorkspaceAutosave({
          id: 'item-2',
          ready: true,
          enabled: true,
          data,
          debounceMs: 500,
          keepaliveOnUnload: true,
          onSave: async (payload) => {
            saveCalls.push({ keepalive: payload.keepalive });
            return { version: 2, savedData: payload.data };
          },
        }),
      { initialProps: { data: { text: 'init', blob: hugeRow } } }
    );

    // Mutate >56KB payload and trigger visibilitychange=hidden
    const nextHuge = { text: 'edited', blob: hugeRow };
    expect(Buffer.byteLength(JSON.stringify(nextHuge), 'utf8')).toBeGreaterThan(MAX_KEEPALIVE_BYTES);
    rerender({ data: nextHuge });

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(saveCalls.length).toBeGreaterThan(0);
    expect(saveCalls.every((c) => c.keepalive !== true)).toBe(true);

    // Verify markClean(override) keeps status clean immediately
    act(() => {
      result.current.markClean({ text: 'clean-target', blob: hugeRow });
    });
    expect(result.current.status).toBe('saved');
  });

  it('UX-01: QA Kit HTML files (docs/ & credeal/ssot/qa-kits/) stay byte-identical and include hash/TOC sync', () => {
    const pairs = [
      ['docs/01-stage1-planner-qa-kit-v2.html', 'credeal/ssot/qa-kits/01-stage1-planner-qa-kit-v2.html'],
      ['docs/03-stage2-general-brokers-mission-kit-v2.html', 'credeal/ssot/qa-kits/03-stage2-general-brokers-mission-kit-v2.html'],
    ];
    for (const [a, b] of pairs) {
      const ca = fs.readFileSync(path.join(REPO_ROOT, a), 'utf8');
      const cb = fs.readFileSync(path.join(REPO_ROOT, b), 'utf8');
      expect(ca).toBe(cb);
      expect(ca).toContain('scroll-margin-top');
      expect(ca).toContain('IntersectionObserver');
      expect(ca).toContain('hashchange');
    }
  });

  it('ERR-53FE Immunity: normalizePublicImPhotoUrl & isUnoptimizedPublicImPhoto guard loopback/external hosts', () => {
    expect(normalizePublicImPhotoUrl('http://localhost:3000/vibe-bg/cc_01.png')).toBe('/vibe-bg/cc_01.png');
    expect(normalizePublicImPhotoUrl('http://127.0.0.1:3132/test-images/a.jpg')).toBe('/test-images/a.jpg');
    expect(isUnoptimizedPublicImPhoto('http://localhost:3000/vibe-bg/cc_01.png')).toBe(true);
    expect(isUnoptimizedPublicImPhoto('https://thirdparty-cdn.example.com/photo.jpg')).toBe(true);
    expect(isUnoptimizedPublicImPhoto('https://proj.supabase.co/storage/v1/object/public/photos/1.jpg')).toBe(false);
  });

  it('Co-Evolution Loop v2.1: verifies 6 extended R1 sensors & ingests operational bursts/runtime errors under Small-N lock', () => {
    const ext = verifyR1V21ExtendedProbes();
    expect(ext.passed).toBe(true);
    expect(ext.totalRules).toBe(6);
    expect(ext.zeroLlmGuaranteed).toBe(true);

    // 1) Single-actor (n=1) 10x im_upserted burst + 1x ERR-53FE: observed transparently, NOT promoted to weight/agenda
    const burstEvents = Array.from({ length: 10 }, (_, i) => ({
      event_type: 'im_upserted',
      entity_id: '3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54',
      actor_id: 'actor-sangdeok',
      created_at: new Date(Date.UTC(2026, 11, 4, 8, i * 2, 0)).toISOString(),
      metadata: {},
    }));
    const n1Report = synthesizeSelfEvolvingLoopReport({
      cohort: 'all',
      events: [
        ...burstEvents,
        {
          event_type: 'client_error_reported',
          actor_id: 'actor-1',
          created_at: '2026-12-04T02:44:46.000Z',
          metadata: {
            client_error_ref: 'ERR-53FE',
            boundary: 'public-im-lite',
            path: '/im-lite/7411aa94-cf5d-42c9-8166-88fe9f4560a8',
          },
        },
      ],
    });
    expect(n1Report.safetyGuards.passed).toBe(true);
    expect(n1Report.operationalFriction.autosaveBurstCount).toBe(1);
    expect(n1Report.operationalFriction.uniqueErrorRefs).toContain('ERR-53FE');
    expect(n1Report.operationalFriction.promotedOperationalAgendas).toBe(0);

    // 2) Multi-session (n=2 >= minSpatialCoLocationSessions) ERR-53FE: promotes EVO-OPS-ERR53FE guarded Tier 0 PR draft!
    const n2Report = synthesizeSelfEvolvingLoopReport({
      cohort: 'all',
      events: [
        {
          event_type: 'client_error_reported',
          actor_id: 'actor-1',
          created_at: '2026-12-04T02:44:46.000Z',
          metadata: { client_error_ref: 'ERR-53FE', boundary: 'public-im-lite', path: '/im-lite/a' },
        },
        {
          event_type: 'client_error_reported',
          actor_id: 'actor-2',
          created_at: '2026-12-04T03:10:00.000Z',
          metadata: { client_error_ref: 'ERR-53FE', boundary: 'public-im-lite', path: '/im-lite/b' },
        },
      ],
    });
    expect(n2Report.operationalFriction.promotedOperationalAgendas).toBe(1);
    expect(n2Report.readyForBuildQueue.some((a) => a.agendaId === 'EVO-OPS-ERR53FE')).toBe(true);
  });
});
