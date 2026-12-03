import { describe, it, expect } from 'vitest';
import pptxgen from 'pptxgenjs';
import AdmZip from 'adm-zip';
import sharp from 'sharp';
import * as L from '@/domain/building/mobile-im/pptx/imlib';
import { getPptxTheme } from '@/domain/building/mobile-im/pptx/pptx-theme';
import { MobileImPptxRenderer } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { buildA02StatGrid } from '@/domain/building/mobile-im/pptx/archetypes/a02-stat-grid';
import { buildA23YieldFormula } from '@/domain/building/mobile-im/pptx/archetypes/a23-yield-formula';
import { buildA27LandUsePlan } from '@/domain/building/mobile-im/pptx/archetypes/a27-land-use-plan';
import { validateEditorialHierarchy } from '@/domain/building/mobile-im/pptx/editorial-hierarchy-validator';

const EMU = 914400;

function getSlideXml(buffer: Buffer, slideNum1Based: number): string {
  const zip = new AdmZip(buffer);
  const entry = zip.getEntry(`ppt/slides/slide${slideNum1Based}.xml`);
  return entry ? entry.getData().toString('utf-8') : '';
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

async function createSyntheticExteriorPhotoDataUri(width = 900, height = 675): Promise<string> {
  // Rich multi-channel gradient + variance so isNonPhotoGraphic() recognizes it as a real photo
  const channels = 3;
  const raw = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * channels;
      const wave = Math.sin(x * 0.07) * 38 + Math.cos(y * 0.05) * 34 + ((x * 17 + y * 31) % 43);
      raw[idx] = Math.max(0, Math.min(255, Math.round(70 + (x / width) * 110 + wave * 0.5)));
      raw[idx + 1] = Math.max(0, Math.min(255, Math.round(95 + (y / height) * 90 + wave * 0.4)));
      raw[idx + 2] = Math.max(0, Math.min(255, Math.round(130 + ((x + y) / (width + height)) * 80 - wave * 0.3)));
    }
  }
  const jpegBuf = await sharp(raw, { raw: { width, height, channels } }).jpeg({ quality: 88 }).toBuffer();
  return `data:image/jpeg;base64,${jpegBuf.toString('base64')}`;
}

describe('VIM-SOTA-20261203 — 한국 중개인 맞춤형 SOTA PPTX IM 편집 디자인 불변식', () => {
  it('[VIM-M01 / G75] 이미 합성된 doc.title에 중복 행정구역·다중 공백이 유입되어도 표지 제목에서 제거되고 고립 단위 줄바꿈(억))을 방지한다', async () => {
    const renderer = new MobileImPptxRenderer();
    const out = await renderer.render({
      buildingId: 'vim-m01-cover',
      preset: 'credeal_basic',
      grade: 'A',
      doc: {
        title: '영등포구 양평동4가 영등포구 양평동  더레드빌딩 (오피스, 250억)',
        body: {
          preset: 'credeal_basic',
          asking_price_manwon: 2_500_000,
          ssot_summary: {
            address: '서울특별시 영등포구 양평동4가 117',
            building_name: '영등포구 양평동 더레드빌딩',
            main_purpose: '업무시설',
            asking_price_manwon: 2_500_000,
            land_area_sqm: 518.7,
            total_gross_area_sqm: 2491.0,
          },
        },
      },
      building: {
        address: '서울특별시 영등포구 양평동4가 117',
        asset_type: '업무시설',
      },
    });

    const coverXml = getSlideXml(out.buffer, 1);
    const coverText = extractPlainText(coverXml);
    expect(coverText).toContain('영등포구 양평동4가 더레드빌딩');
    expect(coverText).not.toMatch(/영등포구[\s\S]{0,20}영등포구/);
    expect(coverText).not.toContain('  더레드빌딩');

    const audit = validateEditorialHierarchy(out.buffer);
    expect(audit.violations.filter((v) => v.gate === 'G75')).toEqual([]);
  });

  it('[VIM-M02 / G76] 요약 슬라이드 공실 보조줄(422㎡)과 하이라이트에 평(㎡) 병기가 누락되지 않으며 B1/F10 층수 표기가 B1F / 10F로 정규화된다', async () => {
    const theme = getPptxTheme('credeal_basic');
    const buf = await L.withThemeIsolation(theme, async () => {
      const pres = new pptxgen();
      pres.layout = 'LAYOUT_WIDE';
      buildA02StatGrid({
        pres,
        slideNum: 1,
        docno: 'VIM-M02',
        grade: 'A',
        provenance: {},
        data: {
          kicker: '요약',
          title: '요약',
          metrics: [
            { label: '매매 희망가', value: '250억 원' },
            { label: '대지면적', value: '156.9평', sub: '518.7㎡' },
            { label: '연면적', value: '753.5평', sub: '2,491.0㎡' },
            { label: '건물 규모', value: 'B1/F10', sub: '2018년 준공' },
            { label: '임대수익률 (매매가−보증금 대비)', value: '3.12%' },
            { label: '공실 현황', value: '공실 1개 호실 · 422㎡ (17.0%)' },
          ],
          keyPoints: [
            '역세권 입지 — 9호선 선유도역 도보 2분 거리 대로변 오피스',
            '임대 안정성 — 우량 법인 임차인 중심 운영 및 보증금 10억 원 승계',
            '자산 규모 — 대지면적 518.7㎡, 연면적 2,491㎡ 규모의 업무용 빌딩',
          ],
        },
      });
      return (await pres.write({ outputType: 'nodebuffer' })) as Buffer;
    });

    const xml = getSlideXml(buf, 1);
    const plain = extractPlainText(xml);
    expect(plain).toContain('B1F / 10F');
    expect(plain).not.toContain('B1/F10');
    // 422㎡ 공실 면적에도 반드시 평 단위(127.7평)가 병기되어야 함
    expect(plain).toMatch(/127\.7평\s*\(422㎡\)|422㎡\s*\((?:약\s*)?127\.7평\)/);
  });

  it('[VIM-M03] Basic IM 슬라이드 헤더는 주황색 원형 스탬프(ellipse)를 제거하고 영문 마이크로 키커 + 22pt 대제목 위계를 사용한다', async () => {
    const theme = getPptxTheme('credeal_basic');
    const buf = await L.withThemeIsolation(theme, async () => {
      const pres = new pptxgen();
      pres.layout = 'LAYOUT_WIDE';
      const s = L.light(pres);
      L.head(s, 1, '요약', '요약');
      return (await pres.write({ outputType: 'nodebuffer' })) as Buffer;
    });

    const xml = getSlideXml(buf, 1);
    // 헤더 영역(y < 1.25")에 주황색 원형 배지(prst="ellipse")가 없어야 함
    expect(xml).not.toContain('prst="ellipse"');
    const plain = extractPlainText(xml);
    expect(plain).toContain('01');
    expect(plain).toContain('EXECUTIVE SUMMARY');
    expect(plain).toContain('요약');
  });

  it('[VIM-M02 / VIM-M03 / VIM-M04 / VIM-M05] A27 토지 슬라이드는 정식 국토계획법 명칭·2행 법령표·하단 공법 밀도 바를 갖추어 우측 지적도와 하단 정렬(≤0.35")을 이루고 0.5pt 이상 선 굵기를 지킨다', async () => {
    const theme = getPptxTheme('credeal_basic');
    const buf = await L.withThemeIsolation(theme, async () => {
      const pres = new pptxgen();
      pres.layout = 'LAYOUT_WIDE';
      await buildA27LandUsePlan({
        pres,
        slideNum: 4,
        docno: 'VIM-A27',
        grade: 'A',
        provenance: {},
        data: {
          title: '토지 및 용도지역',
          ssot: {
            address: '서울특별시 영등포구 양평동4가 117',
            land_area_sqm: 518.7,
            land_category: '대',
            zoning: '준공업지역',
            bcr_pct: 51.6,
            far_pct: 398.8,
          },
          enrichment: {
            landUsePlan: {
              zoningDistrict: '도시지역, 준공업지역',
              bcrLimit: 60,
              farLimit: 400,
              regulations: ['도시지역', '준공업지역'],
            },
            landPrice: {
              officialPricePerM2: 7_480_000,
              baseYear: '2026',
            },
          },
        },
      });
      return (await pres.write({ outputType: 'nodebuffer' })) as Buffer;
    });

    const xml = getSlideXml(buf, 1);
    const plain = extractPlainText(xml);

    // 1. 정식 법령명 복원 (fact-oracle 호환) 및 2행 법령표 완비
    expect(plain).toContain('「국토의 계획 및 이용에 관한 법률」');
    expect(plain).toContain('다른 법령');
    // 2. 건폐율·용적률 법정 한도 대비 현황 표시
    expect(plain).toContain('51.6%');
    expect(plain).toContain('398.8%');

    // 3. 좌측 컬럼 실질 콘텐츠 하단(출처 캡션 제외, x < 6.0", y < 6.32")이 우측 지적도/범례 하단(≈ 6.0"~6.36")과 균형을 이뤄야 함 (≥ 5.55")
    const elementBoxes = [
      ...xml.matchAll(/<(?:p:sp|p:graphicFrame)>([\s\S]*?)<\/(?:p:sp|p:graphicFrame)>/g),
    ].map((m) => {
      const frag = m[1];
      const off = frag.match(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/);
      const ext = frag.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/);
      const txt = extractPlainText(frag);
      return off && ext
        ? {
            x: Number(off[1]) / EMU,
            y: Number(off[2]) / EMU,
            w: Number(ext[1]) / EMU,
            h: Number(ext[2]) / EMU,
            bottom: (Number(off[2]) + Number(ext[2])) / EMU,
            txt,
          }
        : null;
    }).filter(Boolean) as Array<{ x: number; y: number; w: number; h: number; bottom: number; txt: string }>;

    const leftSubstantiveBottom = Math.max(
      ...elementBoxes
        .filter((b) => b.x < 6.0 && b.y >= 1.4 && b.bottom <= 6.36 && !b.txt.startsWith('출처:'))
        .map((b) => b.bottom),
    );
    expect(leftSubstantiveBottom).toBeGreaterThanOrEqual(5.55);

    // 4. 인쇄 안전 선 굵기: 테이블 보더 중 0.5pt(6350 EMU) 미만이 없어야 함
    const borderWidths = [...xml.matchAll(/<a:ln\b[^>]*\bw="(\d+)"/g)].map((m) => Number(m[1]));
    const tooThin = borderWidths.filter((w) => w > 0 && w < 6350);
    expect(tooThin).toEqual([]);
  });

  it('[VIM-M03 / VIM-M04] 물건 개요 가격 박스는 토지 평당가와 연면적 평당가를 모두 표기하고, A23 수익률 좌측 카드는 하단 공백 없이(≥4.85") 실투자 지표를 채운다', async () => {
    const renderer = new MobileImPptxRenderer();
    const out = await renderer.render({
      buildingId: 'vim-m04-overview-yield',
      preset: 'credeal_basic',
      grade: 'A',
      doc: {
        title: '영등포구 양평동4가 더레드빌딩',
        body: {
          preset: 'credeal_basic',
          asking_price_manwon: 2_500_000,
          ssot_summary: {
            address: '서울특별시 영등포구 양평동4가 117',
            building_name: '더레드빌딩',
            main_purpose: '업무시설',
            asking_price_manwon: 2_500_000,
            total_deposit_manwon: 100_000,
            monthly_rent_total_krw: 62_500_000,
            land_area_sqm: 518.7,
            total_gross_area_sqm: 2491.0,
          },
        },
      },
      building: {
        address: '서울특별시 영등포구 양평동4가 117',
        asset_type: '업무시설',
      },
    });

    // Slide 3 = 물건 개요 (02)
    const overviewXml = getSlideXml(out.buffer, 3);
    const overviewPlain = extractPlainText(overviewXml);
    expect(overviewPlain).toContain('토지');
    expect(overviewPlain).toContain('연면적');
    expect(overviewPlain).toMatch(/3,318\s*만/); // 연면적 평당가 (250억 / 753.5평 ≈ 3,318만/평)

    // A23 좌측 카드 내부 밀도 검증
    const theme = getPptxTheme('credeal_basic');
    const a23Buf = await L.withThemeIsolation(theme, async () => {
      const pres = new pptxgen();
      pres.layout = 'LAYOUT_WIDE';
      buildA23YieldFormula({
        pres,
        slideNum: 7,
        docno: 'VIM-A23',
        grade: 'A',
        provenance: {},
        data: {
          title: '투자수익률 분석',
          askingPrice: 25_000_000_000,
          totalDeposit: 1_000_000_000,
          annualRent: 750_000_000,
          capRateAsIs: 3.13,
          landAreaSqm: 518.7,
          grossFloorAreaSqm: 2491.0,
        },
      });
      return (await pres.write({ outputType: 'nodebuffer' })) as Buffer;
    });

    const a23Xml = getSlideXml(a23Buf, 1);
    const leftInnerBottoms = [...a23Xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)]
      .map((m) => {
        const sp = m[1];
        const off = sp.match(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/);
        const ext = sp.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/);
        const txt = extractPlainText(sp).trim();
        if (!off || !ext || !txt) return null;
        const x = Number(off[1]) / EMU;
        const y = Number(off[2]) / EMU;
        const h = Number(ext[2]) / EMU;
        return { x, y, h, bottom: y + h };
      })
      .filter((b): b is { x: number; y: number; h: number; bottom: number } => Boolean(b && b.x < 6.0 && b.y > 2.5 && b.bottom <= 5.30));

    expect(Math.max(...leftInnerBottoms.map((b) => b.bottom))).toBeGreaterThanOrEqual(4.85);
  });

  it('[VIM-M06] Basic IM 표지는 유효한 외관 실물 사진이 있을 때 우측 건축 프레임에 사진을 배치하고, 사진이 없을 때 기하학 루버 그래픽으로 안전 폴백한다', async () => {
    const photoDataUri = await createSyntheticExteriorPhotoDataUri();
    const renderer = new MobileImPptxRenderer();

    const withPhoto = await renderer.render({
      buildingId: 'vim-m06-photo',
      preset: 'credeal_basic',
      grade: 'A',
      doc: {
        title: '강남구 역삼동 신한빌딩 (오피스, 120억)',
        body: {
          preset: 'credeal_basic',
          asking_price_manwon: 1_200_000,
          photos: [{ url: photoDataUri, category: 'exterior', isHero: true, caption: '외관 전경' }],
          ssot_summary: {
            address: '서울특별시 강남구 역삼동 700-1',
            building_name: '신한빌딩',
            main_purpose: '업무시설',
            asking_price_manwon: 1_200_000,
            land_area_sqm: 330.5,
            total_gross_area_sqm: 1320.0,
          },
        },
      },
      building: { address: '서울특별시 강남구 역삼동 700-1', asset_type: '업무시설' },
    });

    const coverWithPhotoXml = getSlideXml(withPhoto.buffer, 1);
    expect(coverWithPhotoXml).toContain('<p:pic>');

    const withoutPhoto = await renderer.render({
      buildingId: 'vim-m06-nophoto',
      preset: 'credeal_basic',
      grade: 'A',
      doc: {
        title: '강남구 역삼동 신한빌딩 (오피스, 120억)',
        body: {
          preset: 'credeal_basic',
          asking_price_manwon: 1_200_000,
          photos: [],
          ssot_summary: {
            address: '서울특별시 강남구 역삼동 700-1',
            building_name: '신한빌딩',
            main_purpose: '업무시설',
            asking_price_manwon: 1_200_000,
            land_area_sqm: 330.5,
            total_gross_area_sqm: 1320.0,
          },
        },
      },
      building: { address: '서울특별시 강남구 역삼동 700-1', asset_type: '업무시설' },
    });

    const coverWithoutPhotoXml = getSlideXml(withoutPhoto.buffer, 1);
    expect(coverWithoutPhotoXml).not.toContain('<p:pic>');
  });

  it('[Gap-Immunize] G75~G78 하드 게이트는 변이(중복 행정구역·고립 음절·단독 ㎡·2열 공백 불균형·0.3pt 미세선) 주입 시 각각 정확히 검출한다', async () => {
    const pres = new pptxgen();
    pres.layout = 'LAYOUT_WIDE';

    // Slide 1 (Cover mutant): duplicate region + double space + orphan '억)' line
    const sCover = pres.addSlide();
    sCover.background = { fill: '0A1620' };
    sCover.addText('INVESTMENT MEMORANDUM', { x: 0.62, y: 2.3, w: 7, h: 0.3, fontSize: 10, color: 'B8860B' });
    sCover.addText('영등포구 양평동4가 영등포구 양평동  더레드빌딩 (오피스, 250\n억)', {
      x: 0.62,
      y: 2.8,
      w: 7.2,
      h: 1.2,
      fontSize: 28,
      color: 'FFFFFF',
    });

    // Slide 2 (Summary mutant): B1/F10 + bare ㎡ in vacancy sub-line
    const sSum = pres.addSlide();
    sSum.background = { fill: 'FFFFFF' };
    sSum.addText('요약', { x: 0.62, y: 0.6, w: 6, h: 0.4, fontSize: 22, bold: true, color: '132A3A' });
    sSum.addText('핵심 투자 포인트', { x: 0.62, y: 4.0, w: 6, h: 0.3, fontSize: 12, bold: true, color: '132A3A' });
    sSum.addText('B1/F10', { x: 0.62, y: 2.0, w: 3, h: 0.4, fontSize: 20, bold: true, color: '132A3A' });
    sSum.addText('1개 호실 · 422㎡', { x: 8.5, y: 2.6, w: 3, h: 0.3, fontSize: 9, color: '132A3A' });

    // Slide 3 (Land 2-column mutant): left ends at 3.8" while right ends at 6.3" (delta = 2.5" > 0.55") + 0.3pt thin line
    const sLand = pres.addSlide();
    sLand.background = { fill: 'FFFFFF' };
    sLand.addText('토지 정보', { x: 0.62, y: 0.6, w: 6, h: 0.4, fontSize: 22, bold: true, color: '132A3A' });
    sLand.addText('토지개요', { x: 0.62, y: 1.5, w: 5.5, h: 0.3, fontSize: 12, bold: true, color: '132A3A' });
    sLand.addText('토지이용계획', { x: 0.62, y: 3.1, w: 5.5, h: 0.3, fontSize: 12, bold: true, color: '132A3A' });
    sLand.addShape('rect', {
      x: 6.68,
      y: 1.5,
      w: 6.0,
      h: 4.8,
      fill: { color: 'F3F6F7' },
      line: { color: 'CBD5E0', width: 0.3 },
    });

    const mutantBuf = (await pres.write({ outputType: 'nodebuffer' })) as Buffer;
    const report = validateEditorialHierarchy(mutantBuf);
    const gates = new Set(report.violations.map((v) => v.gate));

    expect(gates.has('G75')).toBe(true);
    expect(gates.has('G76')).toBe(true);
    expect(gates.has('G77')).toBe(true);
    expect(gates.has('G78')).toBe(true);
  });
});
