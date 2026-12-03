import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  formatCanonicalHighlightKeyPoints,
  resolveCanonicalAxiosHighlights,
} from '@/lib/im-lite/axios-highlights-normalizer';
import {
  buildSlidesHtmlExport,
  sanitizeSlidePhotoCaption,
} from '@/lib/im-lite/slides-html-builder';
import {
  buildBasicImSlides,
  buildImItemFromDealCardRecord,
  inferPhotoCategoryFromFilename,
} from '@/app/(broker)/broker/w/im/_components/im-workspace-types';
import {
  MobileImPptxRenderer,
  formatBasicCoverTitle,
} from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { resolveDualLineAddress } from '@/domain/building/mobile-im/pptx/address-display';
import { withParcelCountSuffix } from '@/domain/building/mobile-im/parcel-input';
import { mergeWorkspaceIm } from '@/lib/workspace/summary/get-summary-mergers';
import {
  softDeleteWorkspaceItem,
  upsertWorkspaceItem,
  type WorkspaceItemRecord,
} from '@/lib/workspace/workspace-repository';
import { getAggregatedBrokerHomeData } from '@/domain/broker/home-aggregated';
import type { ImSummaryItem } from '@/lib/workspace/summary/types-and-helpers';

const TINY_PNG_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0ioAAAAASUVORK5CYII=';

async function extractPptxSlideTexts(buffer: Buffer): Promise<string[]> {
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml$/)?.[1] || '0', 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml$/)?.[1] || '0', 10);
      return na - nb;
    });
  const texts: string[] = [];
  for (const sf of slideFiles) {
    const xml = await zip.files[sf].async('string');
    const plain = xml
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
    texts.push(plain);
  }
  return texts;
}

describe('이상덕 테스터 검수리뷰 v3 (2026-12-03) 및 선제 감사 결함 14종 전수 회귀 검증', () => {
  it('[V3-01] AI 핵심장점 생성 후 quick-generate(snake_case)와 구형 형제 IM 행(camelCase) 병합 시 AI 제목·본문이 증발하지 않고 100% 유지된다', () => {
    const staleCamelHighlights = [
      { headline: '월세 5,150만 임대수익', brief: '', tone: 'amber' },
      { headline: '9호선 급행 선유도역 도보 3분', brief: '', tone: 'sky' },
      { headline: '2018년 신축급 코너 건물', brief: '', tone: 'mint' },
    ];
    const aiSnakeHighlights = [
      {
        headline: '준공업권역 신축급 자산',
        brief: '영등포구 양평동4가 3필지 합산 대지 518.68㎡·연면적 2,490.91㎡ 규모 준공업지역 내 자산',
        tone: 'amber',
      },
      {
        headline: '다업종 임차인 분산 구성',
        brief: '총 보증금 68,000만원·월 임대료 5,150만원, 회계법인·치과·IT기업 등 다업종 임차 구성',
        tone: 'sky',
      },
      {
        headline: '공시지가와 수익률 확보',
        brief: '매매 희망가 250억 원, 보증금 차감 실투자금 243.2억 원 기준 연 임대수익률 2.54%',
        tone: 'mint',
      },
    ];

    // 1) Older duplicate legacy_id='im-3dd7bd9e...' row merged first
    const olderSiblingRow: WorkspaceItemRecord = {
      id: '55d95f1c-ff7f-4151-86e4-d6f14854f6e9',
      ownerId: 'ba89ab53-203d-4c24-a9fe-36c0e0864959',
      kind: 'im',
      legacyId: 'im-3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54',
      buildingId: null,
      status: 'published',
      title: '영등포구 양평동  더레드빌딩',
      address: '서울특별시 영등포구 양평동4가 117',
      priceBand: '240~260억',
      draftPayload: {
        id: 'im-3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54',
        buildingId: '3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54',
        axiosHighlights: staleCamelHighlights,
      },
      publishedSnapshot: null,
      publishedAt: null,
      revokedAt: null,
      deletedAt: null,
      version: 3,
      docHash: null,
      correctionNotice: null,
      createdAt: '2026-12-02T07:03:40.000Z',
      updatedAt: '2026-12-02T07:03:40.000Z',
    };

    // 2) Newer quick-generate row (even if only snake_case axios_highlights or mixed camel+snake exists)
    const newerQuickGenRow: WorkspaceItemRecord = {
      ...olderSiblingRow,
      id: '82173820-60bd-4086-ab65-1c8162c68de5',
      legacyId: null,
      buildingId: '3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54',
      version: 36,
      updatedAt: '2026-12-02T20:20:46.000Z',
      draftPayload: {
        buildingId: '3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54',
        axiosHighlights: staleCamelHighlights,
        axios_highlights: aiSnakeHighlights,
      },
    };

    const imList: ImSummaryItem[] = [];
    mergeWorkspaceIm(olderSiblingRow, imList, null);
    mergeWorkspaceIm(newerQuickGenRow, imList, null);

    // Deduplicated to 1 canonical IM item AND AI highlights + briefs win!
    expect(imList).toHaveLength(1);
    expect(imList[0].buildingId).toBe('3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54');
    expect(imList[0].axiosHighlights).toHaveLength(3);
    expect(imList[0].axiosHighlights?.[0].headline).toBe('준공업권역 신축급 자산');
    expect(imList[0].axiosHighlights?.[0].brief).toContain('518.68㎡');
    expect(imList[0].axiosHighlights?.[2].headline).toBe('공시지가와 수익률 확보');
  });

  it('[V3-02 & P-02~P-08] 더레드빌딩 기준 PPTX(10면) === 가로형 PDF(10면) === 에디터 슬라이드(10면) 1:1 정합화 및 Poison 패턴 0건을 보장한다', async () => {
    const theRedDocBody = {
      schemaVersion: '3.0',
      tier: 'basic',
      preset: 'credeal_basic',
      buildingName: '영등포구 양평동  더레드빌딩 좋은 선택지',
      resolved_address: '서울특별시 영등포구 양평동4가 117, 134, 125-2',
      pnu: '1156012800101170000',
      pnus: [
        '1156012800101170000',
        '1156012800101340000',
        '1156012800101250002',
      ],
      coordinates: { lat: 37.5378, lng: 126.8935 },
      investment_posture: 'core_income',
      posture: 'core_income',
      axios_highlights: [
        {
          headline: '준공업권역 신축급 자산',
          brief: '영등포구 양평동4가 3필지 합산 대지 518.68㎡·연면적 2,490.91㎡ 규모 준공업지역 자산',
          tone: 'amber',
        },
        {
          headline: '다업종 임차인 분산 구성',
          brief: '총 보증금 68,000만원·월 임대료 5,150만원, 회계법인·의원·IT오피스 분산 임차',
          tone: 'sky',
        },
        {
          headline: '공시지가와 수익률 확보',
          brief: '매매 희망가 250억 원, 보증금 차감 실투자금 243.2억 원 기준 연 수익률 2.54%',
          tone: 'mint',
        },
      ],
      ssot_summary: {
        address: '서울특별시 영등포구 양평동4가 117, 134, 125-2',
        road_address: '서울특별시 영등포구 양평로 115',
        jibun_address: '서울특별시 영등포구 양평동4가 117, 134, 125-2',
        pnu: '1156012800101170000',
        pnus: [
          '1156012800101170000',
          '1156012800101340000',
          '1156012800101250002',
        ],
        parcel_count: 3,
        building_name: '영등포구 양평동  더레드빌딩 좋은 선택지',
        asset_type: '업무시설',
        main_usage: '업무시설',
        asking_price_manwon: 2_500_000,
        monthly_rent_total_manwon: 5150,
        total_deposit_manwon: 68_000,
        land_area_sqm: 518.68,
        total_gross_area_sqm: 2490.91,
        zoning: '준공업지역',
        jimok: '대',
        completion_date: '2018-01-01',
        floors_above: 10,
        floors_below: 2,
        bcr_pct: 0,
        far_pct: 0,
        parking_count: 23,
        parking_total: 23,
        elevator_count: 0,
        vacancy_pct: 25.3,
        gross_yield_pct: 2.54,
        cap_rate_pct: 2.35,
        investment_posture: 'core_income',
        building_register_source: 'manual',
      },
      heroCard: {
        assetType: '업무시설',
        areaSignal: '영등포구 양평동4가',
        askingPriceDisplay: '250억 원',
        askingPriceBil: 250,
        grossYieldPct: 2.54,
        capRateBase: 2.35,
        landAreaM2: 518.68,
        totalGrossAreaSqm: 2490.91,
        parkingCount: 23,
        elevatorCount: 0,
        keyPoints: formatCanonicalHighlightKeyPoints([
          {
            headline: '준공업권역 신축급 자산',
            brief: '영등포구 양평동4가 3필지 합산 대지 518.68㎡·연면적 2,490.91㎡ 규모 준공업지역 자산',
            tone: 'amber',
          },
          {
            headline: '다업종 임차인 분산 구성',
            brief: '총 보증금 68,000만원·월 임대료 5,150만원, 회계법인·의원·IT오피스 분산 임차',
            tone: 'sky',
          },
          {
            headline: '공시지가와 수익률 확보',
            brief: '매매 희망가 250억 원, 보증금 차감 실투자금 243.2억 원 기준 연 수익률 2.54%',
            tone: 'mint',
          },
        ]),
      },
      enrichment: {
        locationMapImage: TINY_PNG_DATA_URI,
        cadastralMapImage: TINY_PNG_DATA_URI,
        locationPoi: {
          nearestStation: { name: '선유도역 9호선', distanceM: 133, walkMinutes: 2 },
        },
        landPriceHistory: {
          latestYear: 2025,
          latestPricePerSqm: 8_950_000,
          history: [
            { year: 2023, pricePerSqm: 8_200_000 },
            { year: 2024, pricePerSqm: 8_550_000 },
            { year: 2025, pricePerSqm: 8_950_000 },
          ],
        },
      },
      floor_leases: [
        { floor: '10F', tenant_name: '네오테크아이티', leasable_area_sqm: 220, deposit_manwon: 10000, rent_manwon: 850, lease_state: '임대중' },
        { floor: '5F', tenant_name: '정우회계법인서부', leasable_area_sqm: 220, deposit_manwon: 15000, rent_manwon: 1100, lease_state: '임대중' },
        { floor: '3F', tenant_name: '선유서울치과', leasable_area_sqm: 220, deposit_manwon: 20000, rent_manwon: 1500, lease_state: '임대중' },
        { floor: '2F', tenant_name: '공실', leasable_area_sqm: 180, deposit_manwon: 0, rent_manwon: 0, lease_state: '공실', is_vacant: true },
        { floor: '1F', tenant_name: '프랜차이즈카페', leasable_area_sqm: 160, deposit_manwon: 23000, rent_manwon: 1700, lease_state: '임대중' },
      ],
      photos_v2: [
        { url: TINY_PNG_DATA_URI, category: 'exterior', caption: 'V3 01 전면 외관', isHero: true },
        { url: TINY_PNG_DATA_URI, category: 'exterior', caption: 'V3 02 외관 대로변접면' },
        { url: TINY_PNG_DATA_URI, category: 'lobby', caption: 'V3 03 1층 승강기홀' },
        { url: TINY_PNG_DATA_URI, category: 'interior', caption: 'V3 04 기준층 사무실 내부' },
      ],
      sections: [
        {
          section_type: 'property_overview',
          title: '물건 개요',
          markdown: [
            '| 항목 | 내용 |',
            '|---|---|',
            '| 소재지 | 서울특별시 영등포구 양평동4가 117, 134, 125-2 |',
            '| 대지면적 | 518.68㎡ (156.9평) |',
            '| 연면적 | 2,490.91㎡ (753.5평) |',
            '| 용도지역 | 준공업지역 |',
            '| 건축규모 | 지하 2층 / 지상 10층 |',
            '| 건폐율 / 용적률 | 0% / 0% |',
            '| 사용승인일 | 2018-01-01 |',
            '| 주차 / 승강기 | 자주식 23대 / 승용 0대 |',
          ].join('\n'),
        },
      ],
    };

    // 1. Render PPTX
    const renderer = new MobileImPptxRenderer();
    const pptxOut = await renderer.render({
      buildingId: '3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54',
      preset: 'credeal_basic',
      posture: 'income',
      grade: 'A',
      doc: {
        title: '영등포구 양평동  더레드빌딩 좋은 선택지',
        body: theRedDocBody,
        sections: theRedDocBody.sections,
      },
      building: {
        address: '서울특별시 영등포구 양평동4가 117, 134, 125-2',
        asset_type: '업무시설',
      },
      broker: {
        display_name: '진심 파트너 이상덕',
        representative_name: '이상덕',
        company_name: '제이에스부동산중개법인 주식회사',
        phone: '010-2933-5482',
        registration_no: '11680-2025-04821',
        office_address: '서울특별시 강남구 언주로 506',
      },
    });

    // 2. Render Landscape Slides HTML (PDF source)
    const pdfHtml = buildSlidesHtmlExport({
      buildingId: '3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54',
      title: '영등포구 양평동  더레드빌딩 (오피스, 250억)',
      content: theRedDocBody,
      building: {
        address: '서울특별시 영등포구 양평동4가 117, 134, 125-2',
        asset_type: '업무시설',
      },
      brokerInfo: {
        displayName: '진심 파트너 이상덕',
        representativeName: '이상덕',
        company: '제이에스부동산중개법인 주식회사',
        phone: '010-2933-5482',
        officeAddress: '서울특별시 강남구 언주로 506',
        licenseNumber: '등록번호: 11680-2025-04821',
      },
    });

    // 3. Build Workspace Editor Slide Summary
    const editorSlides = buildBasicImSlides({
      cleanCoverTitle: '더레드빌딩',
      address: '서울특별시 영등포구 양평동4가 117, 134, 125-2',
      askingPriceManwon: 2_500_000,
      postureKoreanLabel: '임대수익',
      axiosHighlights: theRedDocBody.axios_highlights as any,
      calculatedYield: 2.54,
      gfaSqm: '2490.91',
      completionDate: '2018년',
      rentRollLength: 5,
      landAreaSqm: '518.68',
      zoning: '준공업지역',
      totalDepositManwon: 68_000,
      totalRentManwon: 5150,
      photoEntries: [
        { name: 'V3_01_전면_외관.jpg', category: 'exterior', url: TINY_PNG_DATA_URI },
        { name: 'V3_02_외관_대로변접면.jpg', category: 'exterior', url: TINY_PNG_DATA_URI },
        { name: 'V3_03_1층_승강기홀.jpg', category: 'lobby', url: TINY_PNG_DATA_URI },
        { name: 'V3_04_기준층_사무실_내부.jpg', category: 'interior', url: TINY_PNG_DATA_URI },
      ],
      handoverNote: '임대차 승계',
      brokerageName: '제이에스부동산중개법인 주식회사',
      brokerName: '이상덕',
      brokerPhone: '010-2933-5482',
    });

    const pdfSlideMatches = pdfHtml.match(/<section class="im-slide-page/g) || [];

    // 10 === 10 === 10 slide count parity!
    expect(pptxOut.slideCount).toBe(10);
    expect(pdfSlideMatches).toHaveLength(10);
    expect(editorSlides).toHaveLength(10);

    const pptxTexts = await extractPptxSlideTexts(pptxOut.buffer);
    const fullPptxText = pptxTexts.join('\n');

    // Cover title region dedup (P-02)
    expect(pptxTexts[0]).toContain('영등포구 양평동4가 더레드빌딩');
    expect(pptxTexts[0]).not.toContain('영등포구 양평동4가 영등포구');

    // Summary 3 AI highlights preserved in both PPTX & PDF (V3-02)
    expect(pptxTexts[1]).toContain('준공업권역 신축급 자산');
    expect(pptxTexts[1]).toContain('다업종 임차인 분산 구성');
    expect(pptxTexts[1]).toContain('공시지가와 수익률 확보');
    expect(pdfHtml).toContain('준공업권역 신축급 자산');
    expect(pdfHtml).toContain('다업종 임차인 분산 구성');
    expect(pdfHtml).toContain('공시지가와 수익률 확보');

    // Zero poison patterns across PPTX & PDF (P-04, P-05, P-07, P-08)
    expect(fullPptxText).not.toContain('0% / 0%');
    expect(fullPptxText).not.toContain('승용 0대');
    expect(fullPptxText).not.toContain('2018-01-01');
    expect(fullPptxText).not.toContain('117, 134, 125-2 외 2필지');
    expect(fullPptxText).not.toContain('V3 02');
    expect(fullPptxText).toContain('외관 대로변접면');

    expect(pdfHtml).not.toContain('0% / 0%');
    expect(pdfHtml).not.toContain('승용 0대');
    expect(pdfHtml).not.toContain('2018-01-01');
    expect(pdfHtml).not.toContain('117, 134, 125-2 외 2필지');
    expect(pdfHtml).not.toContain('V3 02');
    expect(pdfHtml).not.toContain('등록번호 등록번호');
    expect(pdfHtml).toContain('등록번호: 11680-2025-04821');
  }, 45_000);

  it('[V3-02 Anchor] 수동 핵심장점 "월세 5,150만 임대수익"도 PPTX 요약 슬라이드에서 탈락하거나 밀리지 않고 01번에 그대로 보존된다', async () => {
    const renderer = new MobileImPptxRenderer();
    const out = await renderer.render({
      buildingId: '3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54',
      preset: 'credeal_basic',
      posture: 'income',
      grade: 'A',
      doc: {
        title: '더레드빌딩',
        body: {
          preset: 'credeal_basic',
          axios_highlights: [
            { headline: '월세 5,150만 임대수익', brief: '', tone: 'amber' },
            { headline: '9호선 급행 선유도역 도보 3분', brief: '', tone: 'sky' },
            { headline: '2018년 신축급 코너 건물', brief: '', tone: 'mint' },
          ],
          ssot_summary: {
            address: '서울특별시 영등포구 양평동4가 117',
            building_name: '더레드빌딩',
            asset_type: '업무시설',
            asking_price_manwon: 2_500_000,
            monthly_rent_total_manwon: 5150,
            total_deposit_manwon: 68_000,
            land_area_sqm: 518.68,
            total_gross_area_sqm: 2490.91,
            zoning: '준공업지역',
            gross_yield_pct: 2.54,
          },
          sections: [],
        },
      },
    });
    const slideTexts = await extractPptxSlideTexts(out.buffer);
    expect(slideTexts[1]).toContain('월세 5,150만 임대수익');
    expect(slideTexts[1]).toContain('9호선 급행 선유도역 도보 3분');
    expect(slideTexts[1]).toContain('2018년 신축급 코너 건물');
  }, 30_000);

  it('[V3-03 & P-01 & P-09] 중복 형제 행 1회 일괄 삭제 + 150건 im_upserted 폭주 시에도 홈(/broker) 보유 건수와 목록 건수가 100% 일치한다', async () => {
    const ownerId = 'ba89ab53-203d-4c24-a9fe-36c0e0864959';
    const bldUuid = '3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54';
    const phantomBldUuid = 'b2738b89-639a-42af-afc7-58f286fb934c';

    // In-memory Supabase stub supporting workspace_items, building_ssot_lite, activity_events, profiles, broker_profiles, document_objects
    const wsTable: any[] = [
      // Duplicate dealcard sibling rows for same building (legacy + canonical)
      {
        id: 'dc-row-1',
        owner_id: ownerId,
        kind: 'dealcard',
        building_id: bldUuid,
        legacy_id: 'bld-legacy-1',
        status: 'sent',
        title: '선유도역 급행 3분 코너입지',
        address: '영등포구 양평동',
        draft_payload: {},
        version: 1,
        deleted_at: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-02T01:00:00Z',
      },
      {
        id: 'dc-row-2',
        owner_id: ownerId,
        kind: 'dealcard',
        building_id: bldUuid,
        legacy_id: null,
        status: 'draft',
        title: '선유도역 급행 3분 코너입지 (사본행)',
        address: '영등포구 양평동',
        draft_payload: {},
        version: 2,
        deleted_at: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-02T02:00:00Z',
      },
      // Active IM + duplicate im-${uuid} row + sample seed bld-01
      {
        id: '82173820-60bd-4086-ab65-1c8162c68de5',
        owner_id: ownerId,
        kind: 'im',
        building_id: bldUuid,
        legacy_id: null,
        status: 'published',
        title: '더레드빌딩',
        address: '영등포구 양평동4가 117',
        draft_payload: {},
        version: 36,
        deleted_at: null,
        created_at: '2026-12-02T00:00:00Z',
        updated_at: '2026-12-02T20:20:46Z',
      },
      {
        id: '55d95f1c-ff7f-4151-86e4-d6f14854f6e9',
        owner_id: ownerId,
        kind: 'im',
        building_id: null,
        legacy_id: `im-${bldUuid}`,
        status: 'published',
        title: '더레드빌딩 구형',
        address: '영등포구 양평동4가 117',
        draft_payload: {},
        version: 3,
        deleted_at: null,
        created_at: '2026-12-02T07:00:00Z',
        updated_at: '2026-12-02T07:03:40Z',
      },
      {
        id: 'a9375cee-073d-492b-9d51-b3e33d5a9247',
        owner_id: ownerId,
        kind: 'im',
        building_id: null,
        legacy_id: 'bld-01',
        status: 'draft',
        title: 'THE.PARK Building (더파크빌딩)',
        address: '마포구 서교동',
        draft_payload: {},
        version: 1,
        deleted_at: null,
        created_at: '2026-11-10T00:00:00Z',
        updated_at: '2026-11-10T00:00:00Z',
      },
    ];

    const activityEvents: any[] = [];
    // 150 recent im_upserted spam events that previously pushed dealcard_deleted out of .limit(100)!
    for (let i = 0; i < 150; i++) {
      activityEvents.push({
        id: `ev-spam-${i}`,
        actor_id: ownerId,
        event_type: 'im_upserted',
        entity_type: 'building',
        entity_id: bldUuid,
        metadata: { building_id: bldUuid },
        created_at: new Date(Date.UTC(2026, 11, 2, 20, 0, i)).toISOString(),
      });
    }
    // Older dealcard_deleted tombstone for phantomBldUuid beyond index 100
    activityEvents.push({
      id: 'ev-tombstone-old',
      actor_id: ownerId,
      event_type: 'dealcard_deleted',
      entity_type: 'building',
      entity_id: phantomBldUuid,
      metadata: { building_id: phantomBldUuid },
      created_at: '2026-11-24T00:00:00.000Z',
    });

    const makeMockDb = () => ({
      from(tbl: string) {
        const filters: Array<(r: any) => boolean> = [];
        let limitNum = 1000;
        let updatePatch: Record<string, any> | null = null;

        const getSource = () => {
          if (tbl === 'workspace_items') return wsTable;
          if (tbl === 'activity_events') return activityEvents;
          if (tbl === 'building_ssot_lite') {
            return [
              { id: bldUuid, owner_id: ownerId, area_signal: '영등포구 양평동', asset_type: '업무시설', status: 'public_signal_ready', updated_at: '2026-12-02T20:20:46Z' },
              { id: phantomBldUuid, owner_id: ownerId, area_signal: '마포구 동교동', asset_type: '근린생활시설', status: 'public_signal_ready', updated_at: '2026-11-23T18:54:15Z' },
            ];
          }
          if (tbl === 'profiles') {
            return [{ id: ownerId, display_name: '이상덕', company: '제이에스부동산중개법인', phone: '010-2933-5482', role: 'broker' }];
          }
          return [];
        };

        const builder: any = {
          select: () => builder,
          eq: (col: string, val: any) => {
            filters.push((r) => r?.[col] === val);
            return builder;
          },
          neq: (col: string, val: any) => {
            filters.push((r) => r?.[col] !== val);
            return builder;
          },
          is: (col: string, val: any) => {
            filters.push((r) => (val === null ? r?.[col] == null : r?.[col] === val));
            return builder;
          },
          in: (col: string, vals: any[]) => {
            filters.push((r) => vals.includes(r?.[col]));
            return builder;
          },
          or: (expr: string) => {
            const parts = expr.split(',');
            filters.push((r) =>
              parts.some((p) => {
                const m = p.match(/^([a-z_]+)\.eq\.(.+)$/i);
                if (!m) return true;
                if (m[1] === 'broker_id' && r.broker_id === undefined) return false;
                return String(r?.[m[1]] ?? '') === m[2];
              })
            );
            return builder;
          },
          order: () => builder,
          range: (from: number, to: number) => {
            limitNum = to - from + 1;
            return builder;
          },
          limit: (n: number) => {
            limitNum = n;
            return builder;
          },
          update: (patch: Record<string, any>) => {
            updatePatch = patch;
            return builder;
          },
          maybeSingle: async () => {
            const rows = getSource().filter((r) => filters.every((f) => f(r)));
            if (updatePatch && tbl === 'workspace_items') {
              rows.forEach((r) => Object.assign(r, updatePatch));
            }
            return { data: rows[0] ?? null, error: null };
          },
          single: async () => {
            const rows = getSource().filter((r) => filters.every((f) => f(r)));
            if (updatePatch && tbl === 'workspace_items') {
              rows.forEach((r) => Object.assign(r, updatePatch));
            }
            return { data: rows[0] ?? null, error: rows[0] ? null : { code: 'PGRST116', message: '0 rows' } };
          },
          then: (resolve: any) => {
            const rows = getSource().filter((r) => filters.every((f) => f(r)));
            if (updatePatch && tbl === 'workspace_items') {
              rows.forEach((r) => Object.assign(r, updatePatch));
            }
            return Promise.resolve({ data: rows.slice(0, limitNum), error: null }).then(resolve);
          },
        };
        return builder;
      },
    });

    const mockDb = makeMockDb();

    // 1) Single delete call using legacyId ('bld-legacy-1') sweeps BOTH dc-row-1 AND dc-row-2 and returns linked UUID!
    const delOut = await softDeleteWorkspaceItem(mockDb, {
      id: 'bld-legacy-1',
      userId: ownerId,
      kind: 'dealcard',
    });
    expect(delOut.deleted).toBe(true);
    expect(delOut.linkedBuildingIds).toContain(bldUuid);
    expect(wsTable.find((r) => r.id === 'dc-row-1')?.deleted_at).toBeTruthy();
    expect(wsTable.find((r) => r.id === 'dc-row-2')?.deleted_at).toBeTruthy();

    // 2) Upserting an archived row never resets deleted_at back to null!
    await upsertWorkspaceItem(mockDb, {
      id: 'dc-row-1',
      buildingId: bldUuid,
      ownerId,
      kind: 'dealcard',
      status: 'archived',
      title: '선유도역 급행 3분 코너입지',
      draftPayload: {},
    });
    expect(wsTable.find((r) => r.id === 'dc-row-1')?.deleted_at).toBeTruthy();

    // 3) Home dashboard counts match workspace list counts (0 DealCards, 1 IM — NOT 4 DealCards & 3 IMs!)
    const homeData = await getAggregatedBrokerHomeData(mockDb as any, ownerId);
    expect(homeData.doors.dealcards.badge.count).toBe(0);
    expect(homeData.doors.dealcards.badge.label).toBe('0건');
    expect(homeData.doors.im.badge.count).toBe(1);
    expect(homeData.doors.im.badge.label).toBe('보유 1건');
  });

  it('[P-02, P-04, P-05, P-07] 단위 포맷터 정결성: 표지 중복 권역 제거, 다필지 중복 표기 방지, 준공연도 가짜 월일 금지, 캡션 코드 제거', () => {
    expect(
      formatBasicCoverTitle({
        address: '서울특별시 영등포구 양평동4가 117, 134, 125-2',
        buildingName: '영등포구 양평동  더레드빌딩 좋은 선택지',
        mainPurpose: '업무시설',
        askingPriceManwon: 2_500_000,
      })
    ).toBe('영등포구 양평동4가 더레드빌딩 (오피스, 250억)');

    expect(
      withParcelCountSuffix('서울특별시 영등포구 양평동4가 117, 134, 125-2', 3)
    ).toBe('서울특별시 영등포구 양평동4가 117, 134, 125-2');

    const dualAddr = resolveDualLineAddress({
      jibunAddress: '서울특별시 영등포구 양평동4가 117, 134, 125-2',
      roadAddress: '서울특별시 영등포구 양평로 115',
      parcelCount: 3,
    });
    expect(dualAddr.singleLine).not.toContain('외 2필지');

    const dcToIm = buildImItemFromDealCardRecord({
      id: '3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54',
      title: '더레드빌딩',
      memoText: '영등포구 양평동4가 117 매매 250억 2018년 준공',
      card4: { posture: 'income', region: '영등포구 양평동', use: '오피스', priceBand: '240~260억', points: ['역세권', '우량임차', '신축급'] },
    });
    expect(dcToIm?.completionDate).toBe('2018');
    expect(dcToIm?.completionDate).not.toBe('2018-01-01');

    expect(inferPhotoCategoryFromFilename('V3_02_외관_대로변접면.jpg', 1).caption).toBe(
      '외관 대로변접면'
    );
    expect(sanitizeSlidePhotoCaption('V3 02 외관 대로변접면')).toBe('외관 대로변접면');
    expect(
      resolveCanonicalAxiosHighlights(
        [{ headline: '단문 제목', brief: '' }],
        [{ headline: 'AI 제목', brief: '풍부한 설명 본문입니다.' }]
      )?.[0].headline
    ).toBe('AI 제목');
  });
});
