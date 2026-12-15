import { describe, it, expect } from 'vitest';
import AdmZip from 'adm-zip';
import sharp from 'sharp';
import { MobileImPptxRenderer } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import * as PptxThemeModule from '@/domain/building/mobile-im/pptx/pptx-theme';
import {
  validateEditorialHierarchy,
  contrastRatioHex,
} from '@/domain/building/mobile-im/pptx/editorial-hierarchy-validator';
import { studioService } from '@/domain/building/pptx-studio/studio-service';

const EXPECTED_SIX_EDITIONS = [
  'institutional_standard',
  'swiss_minimal_modern',
  'heritage_comfort',
  'editorial_monograph',
  'sovereign_dark_prestige',
  'deal_sheet_compact',
] as const;

const EMU = 914400;

function readAllSlideXmls(buffer: Buffer): string[] {
  const zip = new AdmZip(buffer);
  return zip
    .getEntries()
    .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.entryName))
    .sort((a, b) => {
      const na = Number(a.entryName.match(/slide(\d+)\.xml/)?.[1] || 0);
      const nb = Number(b.entryName.match(/slide(\d+)\.xml/)?.[1] || 0);
      return na - nb;
    })
    .map((e) => e.getData().toString('utf-8'));
}

function extractPlainText(xml: string): string {
  return [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
    .map((m) =>
      m[1]
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'"),
    )
    .join(' ');
}

async function makeSyntheticPhoto(seed = 1): Promise<string> {
  const width = 800;
  const height = 600;
  const channels = 3;
  const raw = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * channels;
      const wave = Math.sin((x + seed * 19) * 0.06) * 40 + Math.cos((y + seed * 13) * 0.05) * 35;
      raw[idx] = Math.max(0, Math.min(255, Math.round(75 + (x / width) * 100 + wave * 0.4)));
      raw[idx + 1] = Math.max(0, Math.min(255, Math.round(95 + (y / height) * 90 + wave * 0.4)));
      raw[idx + 2] = Math.max(0, Math.min(255, Math.round(125 + ((x + y) / (width + height)) * 75 - wave * 0.3)));
    }
  }
  const buf = await sharp(raw, { raw: { width, height, channels } }).jpeg({ quality: 86 }).toBuffer();
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

async function buildCanonicalFixtureBody(photoUri: string, overrides?: Record<string, any>) {
  return {
    preset: 'credeal_basic',
    title: '서초구 서초동 프라임빌딩',
    asking_price_manwon: 1_850_000, // 185억
    axios_highlights: [
      '교대역 도보 3분 더블역세권 코너 가시성 확보',
      '우량 법인 사옥 및 메디컬 임차인 전 층 장기 임대 중',
      '승계 보증금 반영 실투자금 173억 원 · 안정적 월 현금흐름',
    ],
    broker_extras: {
      investment_points: [
        '교대역 도보 3분 더블역세권 코너 가시성 확보',
        '우량 법인 사옥 및 메디컬 임차인 전 층 장기 임대 중',
        '승계 보증금 반영 실투자금 173억 원 · 안정적 월 현금흐름',
      ],
    },
    photos_v2: [
      { url: photoUri, category: 'exterior', caption: '정면 대로변 외관' },
      { url: photoUri, category: 'interior', caption: '기준층 업무 홀' },
    ],
    floor_leases: [
      { floor: '5F', tenant_name: '(주)알파파트너스', use: '업무시설', area_sqm: 280, deposit_manwon: 30000, rent_manwon: 1650 },
      { floor: '4F', tenant_name: '서초바른의원', use: '의원', area_sqm: 280, deposit_manwon: 30000, rent_manwon: 1700 },
      { floor: '3F', tenant_name: '세무법인정율', use: '업무시설', area_sqm: 280, deposit_manwon: 25000, rent_manwon: 1550 },
      { floor: '2F', tenant_name: '스튜디오결', use: '근린생활시설', area_sqm: 260, deposit_manwon: 15000, rent_manwon: 1200 },
      { floor: '1F', tenant_name: '블루보틀서초', use: '휴게음식점', area_sqm: 220, deposit_manwon: 20000, rent_manwon: 2100 },
    ],
    ssot_summary: {
      address: '서울특별시 서초구 서초대로 298',
      jibun_address: '서울특별시 서초구 서초동 1678-4',
      building_name: '서초 프라임빌딩',
      main_purpose: '업무시설 · 근린생활시설',
      asking_price_manwon: 1_850_000,
      deposit_total_krw: 1_200_000_000,
      monthly_rent_total_krw: 82_000_000,
      land_area_sqm: 462.8,
      total_gross_area_sqm: 1586.8,
      completion_year: '2019',
      zoning: '제3종일반주거지역',
      vacancy_pct: 0,
    },
    enrichment: {
      buildingRegister: {
        platArea: 462.8,
        totalArea: 1586.8,
        archArea: 268.4,
        bcRat: 57.99,
        vlRat: 298.42,
        grndFlrCnt: 5,
        ugrndFlrCnt: 1,
        mainPurpsCdNm: '업무시설',
        strctCdNm: '철근콘크리트구조',
        useAprDay: '20190815',
        totPkngCnt: 14,
        rideUseElvtCnt: 1,
      },
      landUsePlan: {
        jibunAddress: '서울특별시 서초구 서초동 1678-4',
        lndcgrCodeNm: '대',
        landArea: 462.8,
        pblntfPclnd: 18500000,
        stdrYear: 2025,
        stdrMt: 1,
        zoning: '제3종일반주거지역',
        nationalLawItems: ['도시지역', '제3종일반주거지역', '대공방어협조구역'],
        otherLawItems: ['가축사육제한구역', '상대보호구역'],
      },
      landPriceHistory: {
        latestYear: 2025,
        latestPricePerSqm: 18500000,
        cagrPct: 4.8,
        history: [
          { year: '2021', pricePerSqm: 15300000 },
          { year: '2022', pricePerSqm: 16400000 },
          { year: '2023', pricePerSqm: 16900000 },
          { year: '2024', pricePerSqm: 17600000 },
          { year: '2025', pricePerSqm: 18500000 },
        ],
      },
    },
    ...(overrides || {}),
  };
}

function extractDeckLayoutFingerprint(buffer: Buffer): string {
  const xmls = readAllSlideXmls(buffer);
  const summaryXml = xmls[1] || '';
  const overviewXml = xmls[2] || '';

  const slideBgHex =
    summaryXml.match(/<p:bg>[\s\S]*?<a:srgbClr val="([0-9A-Fa-f]{6})"/)?.[1]?.toUpperCase() || 'FFFFFF';

  // Left-most content shape X in inches on summary slide
  const xCoordsIn = [...summaryXml.matchAll(/<a:off x="(\d+)" y="(\d+)"\/>/g)]
    .map((m) => ({ x: Number(m[1]) / EMU, y: Number(m[2]) / EMU }))
    .filter((pt) => pt.y > 0.3 && pt.y < 6.8 && pt.x > 0.2 && pt.x < 4.0)
    .map((pt) => Number(pt.x.toFixed(2)));
  const minMarginX = xCoordsIn.length > 0 ? Math.min(...xCoordsIn) : 0.62;

  const roundRectCount = [...summaryXml.matchAll(/prst="roundRect"/g)].length;
  const overviewRectFillCount = [...overviewXml.matchAll(/<p:sp>[\s\S]*?<a:solidFill>/g)].length;

  const titleFonts = [...summaryXml.matchAll(/typeface="([^"]+)"/g)].map((m) => m[1]);
  const hasBatang = titleFonts.some((f) => f.includes('바탕') || f.toLowerCase().includes('batang'));

  const fontSizes = [...overviewXml.matchAll(/\bsz="(\d+)"/g)].map((m) => Number(m[1]) / 100);
  const minOverviewPt = fontSizes.length > 0 ? Math.min(...fontSizes) : 0;

  return JSON.stringify({
    slideBgHex,
    minMarginX,
    roundRectCount,
    overviewRectFillCount,
    hasBatang,
    minOverviewPt: Number(minOverviewPt.toFixed(1)),
  });
}

describe('VMP-SOTA-20261204 — 6종 SOTA 지면 편집 디자인+레이아웃 프리셋 불변식', () => {
  it('[VMP-M01 & VMP-M02] 기준본 1종 + 신규 5종(총 6종) 에디션이 모두 레지스트리에 존재하고, 동일 매물에서 6종의 OOXML 레이아웃 지문이 모두 서로 다르며 핵심 수치·수기 포인트는 100% 일치한다', async () => {
    const exportedIds = (PptxThemeModule as any).EDITORIAL_EDITION_IDS as readonly string[] | undefined;
    expect(exportedIds).toBeDefined();
    expect(exportedIds).toEqual(EXPECTED_SIX_EDITIONS);

    const photoUri = await makeSyntheticPhoto(1);
    const renderer = new MobileImPptxRenderer();
    const fingerprints = new Set<string>();

    for (const editionId of EXPECTED_SIX_EDITIONS) {
      const body = await buildCanonicalFixtureBody(photoUri, {
        _studioThemeOverrides: {
          editorialEdition: editionId,
          visualPreset: 'credeal_basic',
        },
      });

      const out = await renderer.render({
        buildingId: `vmp-m01-${editionId}`,
        preset: 'credeal_basic',
        grade: 'A',
        doc: { title: body.title, body },
        building: { address: body.ssot_summary.address, asset_type: '업무시설' },
      });

      expect(out.slideCount).toBeGreaterThanOrEqual(8);
      const fp = extractDeckLayoutFingerprint(out.buffer);
      fingerprints.add(fp);

      const fullDeckText = readAllSlideXmls(out.buffer).map(extractPlainText).join(' ');
      // SSOT 숫자·수기 포인트 불변성 (VMP-M02)
      expect(fullDeckText).toContain('185');
      expect(fullDeckText).toContain('교대역 도보 3분 더블역세권');
      expect(fullDeckText).toContain('우량 법인 사옥 및 메디컬 임차인');
      expect(fullDeckText).toContain('「국토의 계획 및 이용에 관한 법률」');
    }

    expect(fingerprints.size).toBe(6);
  }, 60_000);

  it('[VMP-M03 & VMP-M04] heritage_comfort 에디션은 한지 미색(#FAF7F0), 바탕 명조 타이틀, 본문/표 ≥11.0pt·캡션 ≥9.5pt·명도대비 ≥7.0:1(AAA)을 충족하며, 6종 어디에도 연령 지칭어(Rule 1)가 노출되지 않는다', async () => {
    const photoUri = await makeSyntheticPhoto(2);
    const renderer = new MobileImPptxRenderer();

    for (const editionId of EXPECTED_SIX_EDITIONS) {
      const body = await buildCanonicalFixtureBody(photoUri, {
        _studioThemeOverrides: { editorialEdition: editionId },
      });
      const out = await renderer.render({
        buildingId: `vmp-m03-${editionId}`,
        preset: 'credeal_basic',
        grade: 'A',
        doc: { title: body.title, body },
        building: { address: body.ssot_summary.address, asset_type: '업무시설' },
      });

      const xmls = readAllSlideXmls(out.buffer);
      const allText = xmls.map(extractPlainText).join(' ');
      // Rule 1 암묵적 페르소나 절대 격리
      expect(allText).not.toMatch(/70대|60대|고령|시니어|노년|어르신/);

      const report = validateEditorialHierarchy(
        out.buffer,
        editionId === 'heritage_comfort'
          ? { minAbsoluteFontPt: 9.5, minKvTableFontPt: 11.0 }
          : undefined,
      );
      expect(report.violations).toEqual([]);

      if (editionId === 'heritage_comfort') {
        const s2Xml = xmls[1] || '';
        const bgHex = s2Xml.match(/<p:bg>[\s\S]*?<a:srgbClr val="([0-9A-Fa-f]{6})"/)?.[1]?.toUpperCase();
        expect(bgHex).toBe('FAF7F0');
        expect(s2Xml).toMatch(/typeface="Gowun Batang"/);
        expect(allText).toMatch(/제1장/);
        expect(contrastRatioHex('18202C', 'FAF7F0')).toBeGreaterThanOrEqual(7.0);
      }

      if (editionId === 'sovereign_dark_prestige') {
        const s2Xml = xmls[1] || '';
        const bgHex = s2Xml.match(/<p:bg>[\s\S]*?<a:srgbClr val="([0-9A-Fa-f]{6})"/)?.[1]?.toUpperCase();
        expect(bgHex).toBe('0B1120');
      }
    }
  }, 60_000);

  it('[VMP-M05] 슬라이드별 세부 구도(layoutVariant: A04_WIDE_SPEC, A24_TABLE_FOCUS, A02_EXECUTIVE) 선택 시 실제 아키타입 도형/표 좌표가 변화한다', async () => {
    const photoUri = await makeSyntheticPhoto(3);
    const renderer = new MobileImPptxRenderer();

    const baseBody = await buildCanonicalFixtureBody(photoUri);
    const baseOut = await renderer.render({
      buildingId: 'vmp-m05-base',
      preset: 'credeal_basic',
      grade: 'A',
      doc: { title: baseBody.title, body: baseBody },
      building: { address: baseBody.ssot_summary.address, asset_type: '업무시설' },
    });

    const variantBody = await buildCanonicalFixtureBody(photoUri, {
      _studioSlideTitles: {
        highlights: { layoutType: 'A02_EXECUTIVE' },
        overview: { layoutType: 'A04_WIDE_SPEC' },
        rentroll: { layoutType: 'A24_TABLE_FOCUS' },
      },
    });
    const variantOut = await renderer.render({
      buildingId: 'vmp-m05-variant',
      preset: 'credeal_basic',
      grade: 'A',
      doc: { title: variantBody.title, body: variantBody },
      building: { address: variantBody.ssot_summary.address, asset_type: '업무시설' },
    });

    const baseXmls = readAllSlideXmls(baseOut.buffer);
    const varXmls = readAllSlideXmls(variantOut.buffer);

    // 01 요약(slide2), 02 개요(slide3), 05 렌트롤(slide6) 각각의 XML 레이아웃이 기본형과 달라져야 함
    expect(varXmls[1]).not.toBe(baseXmls[1]);
    expect(varXmls[2]).not.toBe(baseXmls[2]);
    expect(varXmls[5]).not.toBe(baseXmls[5]);
  }, 45_000);

  it('[VMP-M06] Studio updateProjectTheme으로 editorialEdition 저장 시 프로젝트 상태에 영속화된다', async () => {
    const photoUri = await makeSyntheticPhoto(4);
    const body = await buildCanonicalFixtureBody(photoUri);
    const created = await studioService.createBasicImProject(
      'vmp-studio-deal-1',
      body.title,
      body,
    );
    const updated = await studioService.updateProjectTheme(created.id, {
      editorialEdition: 'heritage_comfort',
      visualPreset: 'credeal_basic',
    } as any);

    expect((updated as any).editorialEdition).toBe('heritage_comfort');
    const fetched = await studioService.getProject(created.id);
    expect((fetched as any).editorialEdition).toBe('heritage_comfort');

    // Re-hydrating a Studio project from _studioThemeOverrides preserves the selected edition
    const rehydrated = await studioService.createBasicImProject(
      'vmp-studio-deal-rehydrate',
      body.title,
      {
        ...body,
        _studioThemeOverrides: { editorialEdition: 'sovereign_dark_prestige' },
      },
    );
    expect(rehydrated.editorialEdition).toBe('sovereign_dark_prestige');
  });

  it('[Gap-Immunize] 변이(Mutant) 주입 시 Rule 1 연령대 노출(G79) 및 heritage_comfort 저가독 미세 폰트(G70)를 즉시 검출한다', async () => {
    const photoUri = await makeSyntheticPhoto(5);
    const renderer = new MobileImPptxRenderer();
    const body = await buildCanonicalFixtureBody(photoUri, {
      _studioThemeOverrides: { editorialEdition: 'heritage_comfort' },
    });
    const cleanOut = await renderer.render({
      buildingId: 'vmp-mutant-check',
      preset: 'credeal_basic',
      grade: 'A',
      doc: { title: body.title, body },
      building: { address: body.ssot_summary.address, asset_type: '업무시설' },
    });

    // 1) Mutant A: Inject forbidden age/persona token into slide2.xml in-memory
    const zipPersona = new AdmZip(cleanOut.buffer);
    const s2Entry = zipPersona.getEntry('ppt/slides/slide2.xml')!;
    const origS2Xml = s2Entry.getData().toString('utf-8');
    zipPersona.updateFile(
      'ppt/slides/slide2.xml',
      Buffer.from(origS2Xml.replace('핵심 투자 포인트', '70대 시니어 핵심 투자 포인트'), 'utf-8'),
    );
    const personaReport = validateEditorialHierarchy(zipPersona.toBuffer(), {
      minAbsoluteFontPt: 9.5,
      minKvTableFontPt: 11.0,
    });
    expect(personaReport.ok).toBe(false);
    expect(personaReport.violations.some((v) => v.gate === 'G79')).toBe(true);

    // 2) Mutant B: Shrink a body text run on heritage_comfort down to 8.5pt (sz="850") in-memory
    const zipTinyFont = new AdmZip(cleanOut.buffer);
    zipTinyFont.updateFile(
      'ppt/slides/slide2.xml',
      Buffer.from(origS2Xml.replace(/\bsz="11\d\d"/, 'sz="850"'), 'utf-8'),
    );
    const fontReport = validateEditorialHierarchy(zipTinyFont.toBuffer(), {
      minAbsoluteFontPt: 9.5,
      minKvTableFontPt: 11.0,
    });
    expect(fontReport.ok).toBe(false);
    expect(fontReport.violations.some((v) => v.gate === 'G70')).toBe(true);
  }, 45_000);
});
