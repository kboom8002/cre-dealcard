import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { NextRequest } from 'next/server';
import {
  DEFAULT_IM_DISCLOSURE_POLICY,
  STRICT_BLIND_IM_DISCLOSURE_POLICY,
  IM_DISCLOSURE_POLICY_IMPL_VERSION,
  extractImDisclosurePolicyFromBody,
  maskImAddressInProse,
  maskImAddressToDong,
  maskImTenantDisplay,
  resolveImDisclosurePolicy,
  type ImDisclosurePolicy,
} from '@/domain/building/mobile-im/disclosure-policy';
import { applyImDisclosurePolicyToDeck } from '@/domain/building/mobile-im/pptx/apply-disclosure-policy';
import {
  MobileImPptxRenderer,
  computeApprovedRenderCacheKey,
  type MobileImPptxInput,
} from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { renderPreparedDeckToVectorHtml } from '@/domain/building/mobile-im/pdf/basic-im-vector-html';
import { buildSlidesHtmlExport } from '@/lib/im-lite/slides-html-builder';
import {
  buildDisclosureDenyTokens,
  scanHtmlForLeaks,
  scanPdfBufferForLeaks,
  scanPptxBufferForLeaks,
} from '@/domain/building/mobile-im/export-leak-scanner';

const F04_ADDRESSES = [
  '가상시 예시구 가상동 123-45',
  '가상시 예시구 가상동 123-45 가상빌딩',
  '가상시 예시구 가상동 123-45 (가상빌딩)',
  '가상시 예시구 가상동 123-45, 123-46',
  '가상시 예시구 예시로 123 가상빌딩',
  '가상시 예시구 가상동 123-45 외 2필지',
] as const;

const F04_DENY_MARKERS = [
  'TEST-PRIVATE-LOT-123-45',
  'TEST-PRIVATE-SHOP-Q',
  '010-0000-0000',
  'TEST-PRIVATE-MEMO',
] as const;

/**
 * Builds a minimal standards-compliant PDF buffer with real xref byte offsets
 * so pdf-parse extracts text streams and metadata deterministically offline.
 */
function buildMinimalPdfBuffer(textLines: string[], titleMeta = 'CREDEAL IM'): Buffer {
  const escapedText = textLines
    .map((line) => line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'))
    .map((line, i) => `(${line}) Tj ${i < textLines.length - 1 ? '0 -18 Td ' : ''}`)
    .join('');
  const streamBody = textLines.length > 0 ? `BT /F1 12 Tf 40 720 Td ${escapedText}ET` : '';
  const safeTitle = titleMeta.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'latin1')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    `6 0 obj\n<< /Title (${safeTitle}) >>\nendobj\n`,
  ];

  let out = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += obj;
  }
  const xrefOffset = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n`;
  out += '0000000000 65535 f \n';
  for (let i = 1; i <= objs.length; i++) {
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

function buildF04PptxInput(opts: {
  revision: 'published' | 'draft';
  monthlyRent301: number;
  disclosurePolicy?: Partial<ImDisclosurePolicy> | Record<string, unknown> | null;
  docId?: string;
  revisionKey?: string;
  grantScope?: string;
  approvedAt?: string;
}): MobileImPptxInput {
  const totalRent = 380 + 290 + opts.monthlyRent301;
  const leases = [
    {
      floor: '1F',
      unit_label: '101호',
      tenant_type: '카페',
      tenant_name: 'TEST-PRIVATE-SHOP-Q',
      area_sqm: 120,
      deposit_manwon: 5000,
      rent_manwon: 380,
      lease_state: '임대중',
      is_vacant: false,
    },
    {
      floor: '2F',
      unit_label: '201호',
      tenant_type: '의원',
      tenant_name: 'TEST-PRIVATE-SHOP-Q',
      area_sqm: 120,
      deposit_manwon: 4000,
      rent_manwon: 290,
      lease_state: '임대중',
      is_vacant: false,
    },
    {
      floor: '3F',
      unit_label: '301호',
      tenant_type: '오피스',
      tenant_name: 'TEST-PRIVATE-SHOP-Q',
      area_sqm: 120,
      deposit_manwon: 4000,
      rent_manwon: opts.monthlyRent301,
      lease_state: '임대중',
      is_vacant: false,
    },
  ];

  return {
    buildingId: `bld-f04-${opts.revision}`,
    docId: opts.docId ?? `doc-f04-${opts.revision}`,
    revisionKey: opts.revisionKey ?? `rev-${opts.revision}-${totalRent}`,
    grantScope: opts.grantScope ?? 'public_share_token',
    preset: 'credeal_basic',
    posture: 'income',
    grade: 'A',
    ...(opts.disclosurePolicy !== undefined
      ? { disclosurePolicy: opts.disclosurePolicy as any }
      : {}),
    doc: {
      title: '가상시 예시구 가상동 123-45 가상빌딩',
      body: {
        ...(opts.approvedAt ? { approved_at: opts.approvedAt } : {}),
        ...(opts.disclosurePolicy !== undefined
          ? { disclosurePolicy: opts.disclosurePolicy }
          : {}),
        coordinates: { lat: 37.5569, lng: 126.9239 },
        floor_leases: leases,
        rent_roll: leases,
        owner_phone: '010-0000-0000',
        private_memo: 'TEST-PRIVATE-MEMO · 소유주 010-0000-0000',
        axios_highlights: [
          {
            headline: '가상시 예시구 가상동 123-45 TEST-PRIVATE-LOT-123-45 초역세권',
            brief: '전면 12m 2차로 접면, 1층 TEST-PRIVATE-SHOP-Q 운영',
            tone: 'amber',
          },
          {
            headline: `월 임대수익 ${totalRent}만 원 · 매매가 77억 구간`,
            brief: '가상빌딩 단독 입지, TEST-PRIVATE-MEMO 참고',
            tone: 'sky',
          },
          {
            headline: '가상시 예시구 예시로 123 가상빌딩',
            brief: '소유주 직통 010-0000-0000',
            tone: 'mint',
          },
        ],
        photos_v2: [
          {
            url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
            category: 'exterior',
            caption: '가상시 예시구 가상동 123-45 가상빌딩 외관.jpg',
            isHero: true,
          },
        ],
        broker_extras: {
          location_note: '가상시 예시구 예시로 123 가상빌딩 대로변 · 전면 12m 2차로',
          closing_line: '문의 시 TEST-PRIVATE-MEMO 및 010-0000-0000 제외',
        },
        ssot_summary: {
          building_name: '가상빌딩',
          address: '가상시 예시구 가상동 123-45 TEST-PRIVATE-LOT-123-45',
          road_address: '가상시 예시구 예시로 123 가상빌딩',
          jibun_address: '가상시 예시구 가상동 123-45 외 2필지',
          private_memo: 'TEST-PRIVATE-MEMO',
          owner_phone: '010-0000-0000',
          asking_price_manwon: 770_000,
          asking_price_krw: 7_700_000_000,
          monthly_rent_manwon: totalRent,
          monthly_rent_total_manwon: totalRent,
          monthly_rent_total_krw: totalRent * 10_000,
          deposit_manwon: 13_000,
          total_deposit_manwon: 13_000,
          deposit_total_krw: 130_000_000,
          land_area_sqm: 340,
          total_gross_area_sqm: 1088.4,
          completion_year: 2019,
          zoning: '제2종일반주거지역',
          floors_above: 3,
          floors_below: 0,
          parking_count: 6,
          elevator_count: 1,
          bcr_pct: 58.2,
          far_pct: 198.5,
          main_purpose: '근린생활시설',
        },
      },
      sections: [],
    },
    broker: {
      display_name: '김시험',
      representative_name: '김시험',
      company_name: '가상중개법인',
      phone: '02-000-0000',
      registration_no: '11440-2026-00001',
      office_address: '서울특별시 마포구 양화로 100',
    },
  };
}

describe('R2-G04: Full-Pipeline Disclosure Projection, Versioned Cache & Pre-Export Leak Scanner', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('R2-G04-01 (F04 함수): masks all 6 address variants with 0 detail numbers/buildings/roads, preserves unit protections, and defaults fail-closed', () => {
    const snapshots = [...F04_ADDRESSES];
    const outputs = F04_ADDRESSES.map((addr) =>
      maskImAddressToDong(addr, STRICT_BLIND_IM_DISCLOSURE_POLICY),
    );

    expect(outputs).toEqual([
      '가상시 예시구 가상동',
      '가상시 예시구 가상동',
      '가상시 예시구 가상동',
      '가상시 예시구 가상동',
      '가상시 예시구',
      '가상시 예시구 가상동',
    ]);
    for (const out of outputs) {
      expect(/123(?:-45|-46)?/.test(out)).toBe(false);
      expect(out).not.toContain('가상빌딩');
      expect(out).not.toContain('예시로');
      expect(out).not.toContain('외 2필지');
      expect(out).toContain('가상시');
      expect(out).toContain('예시구');
    }
    // Original inputs untouched
    expect([...F04_ADDRESSES]).toEqual(snapshots);

    // Unit protections preserved in both maskImAddressToDong and maskImAddressInProse
    const unitSafe = '전면 12m, 2차로, 매매가 77억';
    expect(maskImAddressToDong(unitSafe, STRICT_BLIND_IM_DISCLOSURE_POLICY)).toBe(unitSafe);
    const proseMixed =
      '전면 12m 2차로 접면, 매매가 77억, 가상시 예시구 가상동 123-45 외 2필지 및 예시로 123 소재';
    const maskedProse = maskImAddressInProse(proseMixed, STRICT_BLIND_IM_DISCLOSURE_POLICY);
    expect(maskedProse).toContain('전면 12m');
    expect(maskedProse).toContain('2차로');
    expect(maskedProse).toContain('매매가 77억');
    expect(maskedProse).not.toContain('123-45');
    expect(maskedProse).not.toContain('예시로 123');

    // Option A-2: default full property disclosure when policy missing/invalid; explicit hide wins on conflict
    expect(resolveImDisclosurePolicy(undefined)).toEqual({
      hideAddressDetail: false,
      hideTenantNames: false,
      hideBuildingName: false,
    });
    expect(resolveImDisclosurePolicy(null)).toEqual({
      hideAddressDetail: false,
      hideTenantNames: false,
      hideBuildingName: false,
    });
    expect(resolveImDisclosurePolicy({ hideAddressDetail: 'false' as any })).toEqual({
      hideAddressDetail: false,
      hideTenantNames: false,
      hideBuildingName: false,
    });
    expect(
      resolveImDisclosurePolicy({ hideAddressDetail: false, hide_address_detail: true } as any),
    ).toEqual({
      hideAddressDetail: true,
      hideTenantNames: false,
      hideBuildingName: true,
    });
    expect(
      extractImDisclosurePolicyFromBody({
        disclosurePolicy: { hideAddressDetail: false, hideTenantNames: false },
        ssot_summary: { disclosure_policy: { hideAddressDetail: true } },
      }),
    ).toEqual({
      hideAddressDetail: true,
      hideTenantNames: false,
      hideBuildingName: true,
    });
    expect(extractImDisclosurePolicyFromBody({})).toEqual(DEFAULT_IM_DISCLOSURE_POLICY);

    // Tenant fallback to '임대중' when sector unknown & hidden
    expect(
      maskImTenantDisplay({ tenantName: 'TEST-PRIVATE-SHOP-Q', use: '' }, STRICT_BLIND_IM_DISCLOSURE_POLICY),
    ).toBe('임대중');
    expect(
      maskImTenantDisplay(
        { tenantName: 'TEST-PRIVATE-SHOP-Q', use: 'TEST-PRIVATE-SHOP-Q' },
        STRICT_BLIND_IM_DISCLOSURE_POLICY,
      ),
    ).toBe('임대중');
  });

  it('R2-G04-02 (F04 내용): strips distributed private markers/building names across title, prose, table, captions, memos while keeping verified broker office & amounts', () => {
    const input = buildF04PptxInput({
      revision: 'published',
      monthlyRent301: 270,
      disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });
    const deny = buildDisclosureDenyTokens({
      docBody: input.doc.body,
      title: input.doc.title,
      broker: input.broker,
      policy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });

    const dataMap: Record<string, any> = {
      cover: {
        title: input.doc.title,
        address: input.doc.body.ssot_summary.address,
        coverPhotoCaption: input.doc.body.photos_v2[0].caption,
        brokerPhone: input.broker!.phone,
        officeAddress: input.broker!.office_address,
      },
      summary: {
        leadSentence: '가상시 예시구 가상동 123-45 가상빌딩 · 월세 940만 · TEST-PRIVATE-MEMO',
        keyPoints: input.doc.body.axios_highlights.map((h: any) => `${h.headline} — ${h.brief}`),
        metrics: [
          { label: '소재지', value: '가상시 예시구 예시로 123 가상빌딩' },
          { label: '매매 희망가', value: '77억 원' },
        ],
      },
      land: {
        address: input.doc.body.ssot_summary.address,
        jibunAddress: input.doc.body.ssot_summary.jibun_address,
        overviewRows: [
          ['소재지', '가상시 예시구 가상동 123-45 외 2필지'],
          ['지목', '대'],
        ],
        parcelRows: [
          { jibun: '가상동 123-45', jimok: '대', areaText: '200㎡', priceText: '1,000만' },
          { jibun: '가상동 123-46', jimok: '대', areaText: '140㎡', priceText: '1,000만' },
        ],
      },
      rentRoll: {
        tableRows: [
          ['1F', 'TEST-PRIVATE-SHOP-Q', '카페', '120', '5,000', '380'],
          ['합계', '1개 호실', '-', '120', '5,000', '940'],
        ],
      },
      gallery: {
        photos: input.doc.body.photos_v2,
      },
      closing: {
        closingLine: input.doc.body.broker_extras.closing_line,
        brokerContact: {
          name: input.broker!.display_name,
          phone: input.broker!.phone,
          officeAddress: input.broker!.office_address,
          company: input.broker!.company_name,
        },
      },
    };

    applyImDisclosurePolicyToDeck(
      dataMap,
      STRICT_BLIND_IM_DISCLOSURE_POLICY,
      input.doc.body,
      undefined,
      input.broker,
    );

    const serialized = JSON.stringify(dataMap);
    for (const marker of [...F04_DENY_MARKERS, '123-45', '123-46', '가상빌딩', '예시로']) {
      expect(serialized).not.toContain(marker);
    }
    // Preserved legitimate broker info & deal figures
    expect(serialized).toContain('서울특별시 마포구 양화로 100');
    expect(serialized).toContain('02-000-0000');
    expect(serialized).toContain('940');
    expect(serialized).toContain('전면 12m');
    expect(serialized).toContain('2차로');
    expect(serialized).toContain('77억');

    // Also verify buildSlidesHtmlExport
    const slidesHtml = buildSlidesHtmlExport({
      buildingId: 'bld-f04-html',
      title: input.doc.title!,
      content: input.doc.body,
      building: { address: input.doc.body.ssot_summary.address },
      brokerInfo: {
        displayName: '김시험',
        company: '가상중개법인',
        phone: '02-000-0000',
        officeAddress: '서울특별시 마포구 양화로 100',
        licenseNumber: '11440-2026-00001',
      },
    });
    const htmlScan = scanHtmlForLeaks(slidesHtml, deny, STRICT_BLIND_IM_DISCLOSURE_POLICY);
    expect(htmlScan.hits).toEqual([]);
    expect(htmlScan.ok).toBe(true);
    expect(slidesHtml).toContain('서울특별시 마포구 양화로 100');
    expect(slidesHtml).toContain('02-000-0000');
  });

  it('R2-G04-03 & R2-G04-04 (F04 PPTX & Vector PDF HTML): renders real published (940) and draft (950) PPTX/HTML with 0 leaks across all XML/HTML entries', async () => {
    const pubInput = buildF04PptxInput({
      revision: 'published',
      monthlyRent301: 270,
      disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });
    const draftInput = buildF04PptxInput({
      revision: 'draft',
      monthlyRent301: 280,
      disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });

    const renderer = new MobileImPptxRenderer();
    const [pubPptx, draftPptx, pubDeck, draftDeck] = await Promise.all([
      renderer.render(pubInput),
      renderer.render(draftInput),
      renderer.prepareDeck(pubInput),
      renderer.prepareDeck(draftInput),
    ]);

    const pubPptxHash = createHash('sha256').update(pubPptx.buffer).digest('hex');
    const draftPptxHash = createHash('sha256').update(draftPptx.buffer).digest('hex');
    expect(pubPptxHash).not.toBe(draftPptxHash);

    const pubDeny = buildDisclosureDenyTokens({
      docBody: pubInput.doc.body,
      title: pubInput.doc.title,
      broker: pubInput.broker,
      policy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });
    const draftDeny = buildDisclosureDenyTokens({
      docBody: draftInput.doc.body,
      title: draftInput.doc.title,
      broker: draftInput.broker,
      policy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });

    const [pubPptxScan, draftPptxScan] = await Promise.all([
      scanPptxBufferForLeaks(pubPptx.buffer, pubDeny, STRICT_BLIND_IM_DISCLOSURE_POLICY),
      scanPptxBufferForLeaks(draftPptx.buffer, draftDeny, STRICT_BLIND_IM_DISCLOSURE_POLICY),
    ]);
    expect(pubPptxScan.ok).toBe(true);
    expect(pubPptxScan.hits).toEqual([]);
    expect(draftPptxScan.ok).toBe(true);
    expect(draftPptxScan.hits).toEqual([]);

    // Verify 940 vs 950 parity in PPTX slide text runs (<a:t>)
    const extractRunsText = async (buf: Buffer) => {
      const zip = await JSZip.loadAsync(buf);
      const slideNames = Object.keys(zip.files)
        .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
        .sort();
      const texts = await Promise.all(
        slideNames.map(async (n) => {
          const xml = await zip.files[n].async('string');
          return Array.from(xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g))
            .map((m) => m[1])
            .join(' ');
        }),
      );
      return texts.join('\n');
    };
    const pubAllSlides = await extractRunsText(pubPptx.buffer);
    const draftAllSlides = await extractRunsText(draftPptx.buffer);
    expect(pubAllSlides).toContain('940');
    expect(pubAllSlides).not.toContain('950');
    expect(draftAllSlides).toContain('950');
    expect(draftAllSlides).not.toContain('940');

    // Vector PDF HTML for both revisions
    const [pubHtml, draftHtml] = await Promise.all([
      renderPreparedDeckToVectorHtml(pubDeck, { embedFonts: false }),
      renderPreparedDeckToVectorHtml(draftDeck, { embedFonts: false }),
    ]);
    expect(createHash('sha256').update(pubHtml).digest('hex')).not.toBe(
      createHash('sha256').update(draftHtml).digest('hex'),
    );
    expect(pubHtml).toContain('940');
    expect(draftHtml).toContain('950');

    const pubHtmlScan = scanHtmlForLeaks(pubHtml, pubDeny, STRICT_BLIND_IM_DISCLOSURE_POLICY);
    const draftHtmlScan = scanHtmlForLeaks(draftHtml, draftDeny, STRICT_BLIND_IM_DISCLOSURE_POLICY);
    expect(pubHtmlScan.ok).toBe(true);
    expect(draftHtmlScan.ok).toBe(true);

    // Clean PDF buffer passes scanPdfBufferForLeaks
    const cleanPdf = buildMinimalPdfBuffer(
      ['CREDEAL Basic IM', 'Region: Gasang-si Yesi-gu Gasang-dong', 'Monthly Rent: 940'],
      'Gasang-dong Commercial Building',
    );
    const cleanPdfScan = await scanPdfBufferForLeaks(
      cleanPdf,
      pubDeny,
      STRICT_BLIND_IM_DISCLOSURE_POLICY,
    );
    expect(cleanPdfScan.ok).toBe(true);
    expect(cleanPdfScan.hits).toEqual([]);
  }, 45_000);

  it('R2-G04-05 (F04 캐시): versioned cache key isolates docId, revisionKey, disclosurePolicy, policyImplVersion, and grantScope', async () => {
    const baseInput = buildF04PptxInput({
      revision: 'published',
      monthlyRent301: 270,
      approvedAt: '2026-12-15T10:00:00.000Z',
      disclosurePolicy: { hideAddressDetail: false, hideTenantNames: false },
      docId: 'doc-1',
      revisionKey: 'rev-1',
      grantScope: 'public_share_token',
    });

    const keyPermissive = computeApprovedRenderCacheKey(baseInput);
    const keyTightened = computeApprovedRenderCacheKey({
      ...baseInput,
      disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
    });
    const keyOtherDoc = computeApprovedRenderCacheKey({
      ...baseInput,
      docId: 'doc-2',
    });
    const keyOtherRev = computeApprovedRenderCacheKey({
      ...baseInput,
      revisionKey: 'rev-2',
    });
    const keyOtherScope = computeApprovedRenderCacheKey({
      ...baseInput,
      grantScope: 'pro_grant:g-99',
    });

    expect(keyPermissive).toBeTruthy();
    expect(
      new Set([keyPermissive, keyTightened, keyOtherDoc, keyOtherRev, keyOtherScope]).size,
    ).toBe(5);
    expect(IM_DISCLOSURE_POLICY_IMPL_VERSION).toBeTruthy();

    // Tightening disclosure policy on approved document never serves old cached unmasked PPTX
    const renderer = new MobileImPptxRenderer();
    const openOut = await renderer.render(baseInput);
    const closedOut = await renderer.render({
      ...baseInput,
      disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
      doc: {
        ...baseInput.doc,
        body: {
          ...baseInput.doc.body,
          disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
        },
      },
    });
    expect(createHash('sha256').update(openOut.buffer).digest('hex')).not.toBe(
      createHash('sha256').update(closedOut.buffer).digest('hex'),
    );
    const closedDeny = buildDisclosureDenyTokens({
      docBody: baseInput.doc.body,
      title: baseInput.doc.title,
      broker: baseInput.broker,
      policy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });
    const closedScan = await scanPptxBufferForLeaks(
      closedOut.buffer,
      closedDeny,
      STRICT_BLIND_IM_DISCLOSURE_POLICY,
    );
    expect(closedScan.ok).toBe(true);
  }, 45_000);

  it('R2-G04-06 (F04 검사 실패 & 우회 차단): catches split <a:t> runs, alt-text/docProps leaks, PDF text/metadata leaks, and fails closed on empty/corrupt artifacts', async () => {
    const sampleInput = buildF04PptxInput({
      revision: 'published',
      monthlyRent301: 270,
      disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });
    const deny = buildDisclosureDenyTokens({
      docBody: sampleInput.doc.body,
      title: sampleInput.doc.title,
      broker: sampleInput.broker,
      policy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });

    // 1. Split XML <a:t> runs inside same paragraph: <a:t>123</a:t><a:t>-45</a:t>
    const splitRunZip = new JSZip();
    splitRunZip.file(
      'ppt/slides/slide1.xml',
      '<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>가상시 예시구 가상동 </a:t></a:r><a:r><a:t>123</a:t></a:r><a:r><a:t>-45</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
    );
    const splitRunBuf = await splitRunZip.generateAsync({ type: 'nodebuffer' });
    const splitScan = await scanPptxBufferForLeaks(splitRunBuf, deny, STRICT_BLIND_IM_DISCLOSURE_POLICY);
    expect(splitScan.ok).toBe(false);
    expect(splitScan.errorCode).toBe('EXPORT_LEAK_DETECTED');

    // 2. Alt-text & docProps leak
    const altTextZip = new JSZip();
    altTextZip.file(
      'ppt/slides/slide1.xml',
      '<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:pic><p:nvPicPr><p:cNvPr id="2" name="img1" descr="가상빌딩 외관"/></p:nvPicPr></p:pic></p:spTree></p:cSld></p:sld>',
    );
    altTextZip.file(
      'docProps/core.xml',
      '<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>TEST-PRIVATE-MEMO</dc:title></cp:coreProperties>',
    );
    const altBuf = await altTextZip.generateAsync({ type: 'nodebuffer' });
    const altScan = await scanPptxBufferForLeaks(altBuf, deny, STRICT_BLIND_IM_DISCLOSURE_POLICY);
    expect(altScan.ok).toBe(false);
    expect(altScan.hits.some((h) => h.category === 'buildingName')).toBe(true);
    expect(altScan.hits.some((h) => h.category === 'privateMemo' || h.category === 'testPrivateCanary')).toBe(true);

    // 3. Empty / corrupted PPTX fails closed
    const emptyPptxScan = await scanPptxBufferForLeaks(
      Buffer.alloc(0),
      deny,
      STRICT_BLIND_IM_DISCLOSURE_POLICY,
    );
    expect(emptyPptxScan.ok).toBe(false);
    const corruptPptxScan = await scanPptxBufferForLeaks(
      Buffer.from('not-a-valid-zip'),
      deny,
      STRICT_BLIND_IM_DISCLOSURE_POLICY,
    );
    expect(corruptPptxScan.ok).toBe(false);

    // 4. HTML split-span leak & empty HTML fail closed
    const splitHtml =
      '<html><body><p><span>123</span><span>-45</span> <span>TEST-PRIVATE-SHOP-Q</span></p></body></html>';
    const splitHtmlScan = scanHtmlForLeaks(splitHtml, deny, STRICT_BLIND_IM_DISCLOSURE_POLICY);
    expect(splitHtmlScan.ok).toBe(false);
    expect(scanHtmlForLeaks('', deny, STRICT_BLIND_IM_DISCLOSURE_POLICY).ok).toBe(false);

    // 5. PDF empty, non-PDF, scanned (no text), body leak, and metadata leak all fail closed
    expect((await scanPdfBufferForLeaks(Buffer.alloc(0), deny, STRICT_BLIND_IM_DISCLOSURE_POLICY)).ok).toBe(
      false,
    );
    expect(
      (await scanPdfBufferForLeaks(Buffer.from('<html>not pdf</html>'), deny, STRICT_BLIND_IM_DISCLOSURE_POLICY)).ok,
    ).toBe(false);
    const blankPdf = buildMinimalPdfBuffer([]);
    expect((await scanPdfBufferForLeaks(blankPdf, deny, STRICT_BLIND_IM_DISCLOSURE_POLICY)).ok).toBe(
      false,
    );
    const leakedBodyPdf = buildMinimalPdfBuffer([
      'CREDEAL IM',
      'Private Lot: TEST-PRIVATE-LOT-123-45',
    ]);
    const leakedBodyPdfScan = await scanPdfBufferForLeaks(
      leakedBodyPdf,
      deny,
      STRICT_BLIND_IM_DISCLOSURE_POLICY,
    );
    expect(leakedBodyPdfScan.ok).toBe(false);
    expect(leakedBodyPdfScan.errorCode).toBe('EXPORT_LEAK_DETECTED');

    const leakedMetaPdf = buildMinimalPdfBuffer(
      ['CREDEAL IM Clean Body'],
      'TEST-PRIVATE-MEMO Title',
    );
    const leakedMetaPdfScan = await scanPdfBufferForLeaks(
      leakedMetaPdf,
      deny,
      STRICT_BLIND_IM_DISCLOSURE_POLICY,
    );
    expect(leakedMetaPdfScan.ok).toBe(false);
  });

  it('R2-G04-06b (Routes): all 6 export/download routes wire fail-closed pre-export leak scanning (422 on leak, 200 when clean)', async () => {
    const buildZipWithXml = async (xmlText: string) => {
      const z = new JSZip();
      z.file('[Content_Types].xml', '<Types/>');
      z.file('ppt/slides/slide1.xml', `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${xmlText}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`);
      return await z.generateAsync({ type: 'nodebuffer' });
    };

    const leakedPptxBuf = await buildZipWithXml('가상시 예시구 가상동 TEST-PRIVATE-LOT-123-45');
    const cleanPptxBuf = await buildZipWithXml('가상시 예시구 가상동');
    const cleanPdfBuf = buildMinimalPdfBuffer(['CREDEAL IM Clean Body', 'Gwangjin District']);
    const blankPdfBuf = buildMinimalPdfBuffer([]);

    const denyTokens = buildDisclosureDenyTokens({
      docBody: {
        address: '가상시 예시구 가상동 123-45',
        buildingName: '가상빌딩',
        owner_phone: '010-0000-0000',
        private_memo: 'TEST-PRIVATE-MEMO',
        rentRoll: [{ floor: '1층', tenant: 'TEST-PRIVATE-SHOP-Q' }],
      },
      title: '가상빌딩 투자설명서',
      policy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });

    const buildingId = '11111111-1111-4111-8111-111111111111';
    const docId = '22222222-2222-4222-8222-222222222222';
    const grantId = '33333333-3333-4333-8333-333333333333';

    // 1. /api/public/im-lite/[buildingId]/pptx
    {
      vi.resetModules();
      const uploadMock = vi.fn().mockResolvedValue({ error: null });
      let renderBuf = leakedPptxBuf;
      vi.doMock('@/lib/im-lite/resolve-im-pptx-input', () => ({
        resolveImLiteRenderRequest: vi.fn().mockResolvedValue({
          ok: true,
          startedAt: Date.now(),
          effectiveTier: 'basic',
          quickRec: null,
          buildingName: '가상시 예시구 가상동',
          disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
          disclosureDenyTokens: denyTokens,
          pptxInput: {
            buildingId,
            docId,
            revisionKey: 'rev-1',
            grantScope: 'public_im_lite:owner',
            disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
            doc: { title: '가상시 예시구 가상동', body: {}, sections: [] },
          },
          supabase: {
            storage: {
              from: () => ({
                upload: uploadMock,
                createSignedUrl: vi.fn().mockResolvedValue({ data: { signedUrl: 'https://example.test/signed.pptx' } }),
              }),
            },
          },
        }),
      }));
      vi.doMock('@/domain/building/mobile-im/pptx/pptx-renderer', () => ({
        MobileImPptxRenderer: class {
          async render() {
            return {
              buffer: renderBuf,
              slideCount: 1,
              fileSizeBytes: renderBuf.byteLength,
              warnings: [],
              auditReport: { totalViolations: 0, layoutViolations: [], standardViolations: [] },
            };
          }
        },
        resolveDeckVisualAssetsForPdf: vi.fn(),
      }));
      vi.doMock('@/lib/observability/funnel-slo', () => ({ recordFunnelEvent: vi.fn() }));
      vi.doMock('@/lib/logger', () => ({ createModuleLogger: () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn() }) }));

      const { GET } = await import('@/app/api/public/im-lite/[buildingId]/pptx/route');
      const leakedRes = await GET(new NextRequest(`http://localhost/api/public/im-lite/${buildingId}/pptx`), {
        params: Promise.resolve({ buildingId }),
      });
      expect(leakedRes.status).toBe(422);
      const leakedJson = await leakedRes.json();
      expect(leakedJson.code).toBe('EXPORT_LEAK_DETECTED');
      expect(uploadMock).not.toHaveBeenCalled();

      renderBuf = cleanPptxBuf;
      const cleanRes = await GET(new NextRequest(`http://localhost/api/public/im-lite/${buildingId}/pptx?direct=1`), {
        params: Promise.resolve({ buildingId }),
      });
      expect(cleanRes.status).toBe(200);
    }

    // 2. /api/public/im-lite/[buildingId]/pdf
    {
      vi.resetModules();
      let mockHtml = '<html><body>가상시 예시구 가상동 TEST-PRIVATE-LOT-123-45</body></html>';
      let mockPdf = cleanPdfBuf;
      const renderHtmlToPdfMock = vi.fn().mockImplementation(async () => mockPdf);
      vi.doMock('@/lib/im-lite/resolve-im-pptx-input', () => ({
        resolveImLiteRenderRequest: vi.fn().mockResolvedValue({
          ok: true,
          startedAt: Date.now(),
          effectiveTier: 'basic',
          buildingName: '가상시 예시구 가상동',
          disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
          disclosureDenyTokens: denyTokens,
          pptxInput: {
            buildingId,
            docId,
            revisionKey: 'rev-1',
            disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
            doc: { title: '가상시 예시구 가상동', body: {}, sections: [] },
          },
        }),
      }));
      vi.doMock('@/domain/building/mobile-im/pptx/pptx-renderer', () => ({
        MobileImPptxRenderer: class {
          async prepareDeck() {
            return { slides: [], input: {} };
          }
        },
        resolveDeckVisualAssetsForPdf: vi.fn().mockResolvedValue(undefined),
      }));
      vi.doMock('@/domain/building/mobile-im/pdf/basic-im-vector-html', () => ({
        renderPreparedDeckToVectorHtml: vi.fn().mockImplementation(async () => mockHtml),
      }));
      vi.doMock('@/lib/pdf/chromium-pdf-renderer', () => ({
        renderHtmlToVectorPdf: renderHtmlToPdfMock,
      }));
      vi.doMock('@/lib/observability/funnel-slo', () => ({ recordFunnelEvent: vi.fn() }));
      vi.doMock('@/lib/logger', () => ({ createModuleLogger: () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn() }) }));

      const { GET } = await import('@/app/api/public/im-lite/[buildingId]/pdf/route');
      const leakedHtmlRes = await GET(new NextRequest(`http://localhost/api/public/im-lite/${buildingId}/pdf`), {
        params: Promise.resolve({ buildingId }),
      });
      expect(leakedHtmlRes.status).toBe(422);
      expect(renderHtmlToPdfMock).not.toHaveBeenCalled();

      mockHtml = '<html><body><section class="im-slide-page">가상시 예시구 가상동</section></body></html>';
      mockPdf = blankPdfBuf;
      const blankPdfRes = await GET(new NextRequest(`http://localhost/api/public/im-lite/${buildingId}/pdf`), {
        params: Promise.resolve({ buildingId }),
      });
      expect(blankPdfRes.status).toBe(422);
      const blankJson = await blankPdfRes.json();
      expect(blankJson.code).toBe('EMPTY_OR_UNREADABLE_ARTIFACT');

      mockPdf = cleanPdfBuf;
      const cleanPdfRes = await GET(new NextRequest(`http://localhost/api/public/im-lite/${buildingId}/pdf`), {
        params: Promise.resolve({ buildingId }),
      });
      expect(cleanPdfRes.status).toBe(200);
      expect(cleanPdfRes.headers.get('Content-Type')).toContain('application/pdf');
    }

    // 3. /api/public/im-lite/[buildingId]/export
    {
      vi.resetModules();
      let slidesHtml = '<html><body>가상시 예시구 가상동 TEST-PRIVATE-LOT-123-45</body></html>';
      const fakeSupabase: any = {
        from: (table: string) => {
          const q: any = {
            select: () => q,
            eq: () => q,
            in: () => q,
            not: () => q,
            or: () => q,
            order: () => q,
            limit: () => q,
            then: (resolve: any, reject: any) =>
              Promise.resolve({ data: [], error: null }).then(resolve, reject),
            maybeSingle: () => {
              if (table === 'building_ssot_lite') {
                return Promise.resolve({
                  data: { owner_id: 'owner-1', area_signal: '가상시 예시구 가상동', asset_type: '근린상가', price_band: '70억대' },
                  error: null,
                });
              }
              if (table === 'document_objects') {
                return Promise.resolve({
                  data: {
                    id: docId,
                    title: '가상시 예시구 가상동 123-45 가상빌딩 투자설명서',
                    owner_id: 'owner-1',
                    document_type: 'mobile_im',
                    status: 'published',
                    created_at: '2026-12-15T00:00:00Z',
                    body: {
                      disclosure_policy: { hideAddressDetail: true, hideTenantNames: true },
                      address: '가상시 예시구 가상동 123-45',
                      buildingName: '가상빌딩',
                      owner_phone: '010-0000-0000',
                      private_memo: 'TEST-PRIVATE-MEMO',
                      sections: [
                        { id: 'overview', title: '개요', content_md: '소재지: 가상시 예시구 가상동 123-45 가상빌딩, 임차인: TEST-PRIVATE-SHOP-Q' },
                      ],
                    },
                  },
                  error: null,
                });
              }
              return Promise.resolve({ data: null, error: null });
            },
          };
          return q;
        },
      };
      vi.doMock('@/lib/supabase/service', () => ({ createServiceClient: () => fakeSupabase }));
      vi.doMock('@/lib/rate-limiter', () => ({ checkRateLimit: vi.fn().mockResolvedValue(true) }));
      vi.doMock('@/lib/server-viewer', () => ({ getServerViewer: vi.fn().mockResolvedValue({ userId: 'owner-1', isAdmin: false }) }));
      vi.doMock('@/lib/site-url', () => ({ getCanonicalSiteUrl: () => 'https://example.test' }));
      vi.doMock('@/domain/public-projection/access', () => ({ isOwnerOrAdmin: () => true }));
      vi.doMock('@/lib/im-lite/quick-generate-store', () => ({
        getInboxState: () => ({ revokedBuildings: {} }),
        isUuid: (v: string) => /^[0-9a-f-]{36}$/i.test(v),
        resolveOrSynthesizeQuickImRecord: vi.fn().mockResolvedValue(null),
      }));
      vi.doMock('@/lib/security/share-link-tokens', () => ({
        isBuildingShareLinkRevoked: () => false,
        issueShareLinkToken: vi.fn().mockResolvedValue(null),
        verifyShareLinkToken: vi.fn().mockResolvedValue({ ok: false }),
      }));
      vi.doMock('@/lib/im-lite/im-public-guard', () => ({
        allowDealPublicMemoryFallback: () => true,
        buildGovernanceUnavailableResponse: () => new Response('gov', { status: 503 }),
        buildLinkRevokedResponse: () => new Response('revoked', { status: 403 }),
        buildShareTokenRequiredResponse: () => new Response('token', { status: 403 }),
        isAllowedPublicDemoIm: () => false,
        isDemoSeedDisabledForProd: () => false,
        isPreCutoverSchemaError: () => true,
        resolveWorkspaceImGuard: vi.fn().mockResolvedValue({ status: 'ok', item: { isPublished: true }, ownerId: 'owner-1' }),
      }));
      vi.doMock('@/lib/im-lite/resolve-im-pptx-input', () => ({
        resolveImLiteRenderRequest: vi.fn().mockResolvedValue({
          ok: true,
          disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
          disclosureDenyTokens: denyTokens,
          pptxInput: { buildingId, doc: { title: '가상시 예시구 가상동', body: {}, sections: [] } },
        }),
      }));
      vi.doMock('@/domain/building/mobile-im/pptx/pptx-renderer', () => ({
        MobileImPptxRenderer: class {
          async prepareDeck() {
            return { slides: [], input: {} };
          }
        },
        resolveDeckVisualAssetsForPdf: vi.fn().mockResolvedValue(undefined),
      }));
      vi.doMock('@/domain/building/mobile-im/pdf/basic-im-vector-html', () => ({
        renderPreparedDeckToVectorHtml: vi.fn().mockImplementation(async () => slidesHtml),
      }));

      const { GET } = await import('@/app/api/public/im-lite/[buildingId]/export/route');
      const leakedExportRes = await GET(
        new NextRequest(`http://localhost/api/public/im-lite/${buildingId}/export?format=slides`),
        { params: Promise.resolve({ buildingId }) },
      );
      expect(leakedExportRes.status).toBe(422);

      slidesHtml = '<html><body>가상시 예시구 가상동</body></html>';
      const cleanHtmlRes = await GET(
        new NextRequest(`http://localhost/api/public/im-lite/${buildingId}/export`),
        { params: Promise.resolve({ buildingId }) },
      );
      expect(cleanHtmlRes.status).toBe(200);
      const htmlText = await cleanHtmlRes.text();
      expect(htmlText).toContain('가상시 예시구 가상동');
      for (const denyMarker of F04_DENY_MARKERS) {
        expect(htmlText).not.toContain(denyMarker);
      }
      expect(htmlText).not.toContain('가상빌딩');
    }

    // 4. /api/broker/basic-im-studio/[id]/download
    {
      vi.resetModules();
      let renderBuf = leakedPptxBuf;
      vi.doMock('@/lib/auth-guard', () => ({ requireBroker: vi.fn() }));
      vi.doMock('@/lib/authz/studio-owner', () => ({ assertStudioDealOwner: vi.fn().mockResolvedValue(null) }));
      vi.doMock('@/domain/building/pptx-studio/studio-service', () => ({
        studioService: {
          getProject: vi.fn().mockResolvedValue({
            id: 'studio-1',
            dealId: buildingId,
            title: '가상시 예시구 가상동 123-45 가상빌딩',
            slides: [{ dataKey: 'cover', title: '표지', slideOverrides: {} }],
            buildingContext: {
              disclosure_policy: { hideAddressDetail: true, hideTenantNames: true },
              address: '가상시 예시구 가상동 123-45',
              buildingName: '가상빌딩',
              owner_phone: '010-0000-0000',
              private_memo: 'TEST-PRIVATE-MEMO',
              rentRoll: [{ floor: '1층', tenant: 'TEST-PRIVATE-SHOP-Q' }],
            },
          }),
          findProjectByDealId: vi.fn(),
        },
        buildBasicImSlideDefaults: () => ({}),
      }));
      vi.doMock('@/lib/supabase/service', () => ({
        createServiceClient: () => ({
          from: () => ({
            select: () => ({
              eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }),
              or: () => ({ in: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }) }),
            }),
          }),
        }),
      }));
      vi.doMock('@/domain/broker/broker-contact', () => ({
        fetchBrokerContact: vi.fn().mockResolvedValue(null),
        toPptxBrokerInput: vi.fn().mockReturnValue(null),
      }));
      vi.doMock('@/domain/building/mobile-im/pptx/pptx-renderer', () => ({
        MobileImPptxRenderer: class {
          async render() {
            return {
              buffer: renderBuf,
              slideCount: 1,
              fileSizeBytes: renderBuf.byteLength,
              warnings: [],
              auditReport: { totalViolations: 0, layoutViolations: [], standardViolations: [] },
            };
          }
        },
      }));

      const { GET } = await import('@/app/api/broker/basic-im-studio/[id]/download/route');
      const leakedStudioRes = await GET(
        new NextRequest('http://localhost/api/broker/basic-im-studio/studio-1/download', {
          headers: { 'x-test-bypass': '1' },
        }),
        { params: Promise.resolve({ id: 'studio-1' }) },
      );
      expect(leakedStudioRes.status).toBe(422);

      renderBuf = cleanPptxBuf;
      const cleanStudioRes = await GET(
        new NextRequest('http://localhost/api/broker/basic-im-studio/studio-1/download', {
          headers: { 'x-test-bypass': '1' },
        }),
        { params: Promise.resolve({ id: 'studio-1' }) },
      );
      expect(cleanStudioRes.status).toBe(200);
    }

    // 5. /api/public/im-pro/[grantId]/pptx
    {
      vi.resetModules();
      let renderBuf = leakedPptxBuf;
      const proUploadMock = vi.fn().mockResolvedValue({ error: null });
      const fakeGrant = {
        id: grantId,
        building_id: buildingId,
        document_id: docId,
        status: 'active',
        is_revoked: false,
        nda_signed_at: '2026-12-15T00:00:00Z',
        pdf_export_allowed: true,
        max_downloads: 5,
        download_count: 0,
        requester_name: '김매수',
        requester_phone: '010-1234-5678',
      };
      const fakeProDoc = {
        id: docId,
        title: '가상시 예시구 가상동 123-45 가상빌딩',
        owner_id: 'owner-1',
        created_at: '2026-12-15T00:00:00Z',
        updated_at: '2026-12-15T00:00:00Z',
        body: {
          disclosure_policy: { hideAddressDetail: true, hideTenantNames: true },
          address: '가상시 예시구 가상동 123-45',
          buildingName: '가상빌딩',
          owner_phone: '010-0000-0000',
          private_memo: 'TEST-PRIVATE-MEMO',
          rentRoll: [{ floor: '1층', tenant: 'TEST-PRIVATE-SHOP-Q' }],
          sections: [],
        },
      };
      vi.doMock('@/lib/rate-limiter', () => ({ checkRateLimit: vi.fn().mockResolvedValue(true) }));
      vi.doMock('@/lib/logger', () => ({ createModuleLogger: () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn() }) }));
      vi.doMock('@/domain/gate/im-pro-grant-service', () => ({
        resolveProGrantByAnyId: vi.fn().mockResolvedValue({ grant: fakeGrant }),
        verifyProGrantViewerAccess: vi.fn().mockResolvedValue({ ok: true }),
        consumeProGrantDownload: vi.fn().mockResolvedValue({ ok: true, limit: 5, used: 1 }),
      }));
      vi.doMock('@/app/api/public/im-pro/_lib/im-pro-doc-guard', () => ({
        resolvePublishedImProDocument: vi.fn().mockResolvedValue({ ok: true, doc: fakeProDoc }),
      }));
      vi.doMock('@/domain/broker/broker-contact', () => ({
        fetchBrokerContact: vi.fn().mockResolvedValue(null),
        toPptxBrokerInput: vi.fn().mockReturnValue(null),
      }));
      vi.doMock('@/domain/building/mobile-im/pptx/pptx-renderer', () => ({
        MobileImPptxRenderer: class {
          async render() {
            return {
              buffer: renderBuf,
              slideCount: 1,
              fileSizeBytes: renderBuf.byteLength,
              warnings: [],
              auditReport: { totalViolations: 0, layoutViolations: [], standardViolations: [] },
            };
          }
        },
      }));
      vi.doMock('@/lib/supabase/service', () => ({
        createServiceClient: () => ({
          storage: { from: () => ({ upload: proUploadMock }) },
          from: () => {
            const q: any = {
              select: () => q,
              eq: () => q,
              in: () => q,
              maybeSingle: () => Promise.resolve({ data: null, error: null, count: 0 }),
              insert: () => Promise.resolve({ error: null }),
            };
            return q;
          },
        }),
      }));

      const { GET } = await import('@/app/api/public/im-pro/[grantId]/pptx/route');
      const leakedProRes = await GET(new NextRequest(`http://localhost/api/public/im-pro/${grantId}/pptx`), {
        params: Promise.resolve({ grantId }),
      });
      expect(leakedProRes.status).toBe(422);
      expect(proUploadMock).not.toHaveBeenCalled();

      renderBuf = cleanPptxBuf;
      const cleanProRes = await GET(new NextRequest(`http://localhost/api/public/im-pro/${grantId}/pptx`), {
        params: Promise.resolve({ grantId }),
      });
      expect(cleanProRes.status).toBe(200);
    }

    // 6. /api/public/im-pro/[grantId]/export
    {
      vi.resetModules();
      let leakViaScanner = false;
      const fakeGrant = {
        id: grantId,
        building_id: buildingId,
        document_id: docId,
        status: 'active',
        is_revoked: false,
        nda_signed_at: '2026-12-15T00:00:00Z',
        pdf_export_allowed: true,
        max_downloads: 5,
        download_count: 0,
        requester_name: '김매수',
        requester_phone: '010-1234-5678',
      };
      const fakeProDoc = {
        id: docId,
        title: '가상시 예시구 가상동 123-45 가상빌딩',
        owner_id: 'owner-1',
        created_at: '2026-12-15T00:00:00Z',
        body: {
          disclosure_policy: { hideAddressDetail: true, hideTenantNames: true },
          address: '가상시 예시구 가상동 123-45',
          buildingName: '가상빌딩',
          owner_phone: '010-0000-0000',
          private_memo: 'TEST-PRIVATE-MEMO',
          rentRoll: [{ floor: '1층', tenant_name: 'TEST-PRIVATE-SHOP-Q', tenantName: 'TEST-PRIVATE-SHOP-Q' }],
          sections: [
            { title: '요약', markdown: '가상시 예시구 가상동 123-45 가상빌딩 / TEST-PRIVATE-LOT-123-45' },
          ],
        },
      };
      vi.doMock('@/lib/rate-limiter', () => ({ checkRateLimit: vi.fn().mockResolvedValue(true) }));
      vi.doMock('@/domain/gate/im-pro-grant-service', () => ({
        resolveProGrantByAnyId: vi.fn().mockResolvedValue({ grant: fakeGrant }),
        verifyProGrantViewerAccess: vi.fn().mockResolvedValue({ ok: true }),
        consumeProGrantDownload: vi.fn().mockResolvedValue({ ok: true, limit: 5, used: 1 }),
      }));
      vi.doMock('@/app/api/public/im-pro/_lib/im-pro-doc-guard', () => ({
        resolvePublishedImProDocument: vi.fn().mockResolvedValue({ ok: true, doc: fakeProDoc }),
      }));
      vi.doMock('@/lib/supabase/service', () => ({
        createServiceClient: () => ({
          from: () => {
            const q: any = {
              select: () => q,
              eq: () => q,
              in: () => q,
              maybeSingle: () => Promise.resolve({ data: null, error: null, count: 0 }),
              insert: () => Promise.resolve({ error: null }),
            };
            return q;
          },
        }),
      }));
      vi.doMock('@/domain/building/mobile-im/export-leak-scanner', async () => {
        const actual = await vi.importActual<typeof import('@/domain/building/mobile-im/export-leak-scanner')>(
          '@/domain/building/mobile-im/export-leak-scanner',
        );
        return {
          ...actual,
          scanHtmlForLeaks: (...args: Parameters<typeof actual.scanHtmlForLeaks>) =>
            leakViaScanner
              ? {
                  ok: false,
                  errorCode: 'EXPORT_LEAK_DETECTED',
                  hits: [{ category: 'custom_deny', token: 'TEST-PRIVATE-MEMO', location: 'html' }],
                }
              : actual.scanHtmlForLeaks(...args),
        };
      });

      const { GET } = await import('@/app/api/public/im-pro/[grantId]/export/route');
      const cleanProExportRes = await GET(new NextRequest(`http://localhost/api/public/im-pro/${grantId}/export`), {
        params: Promise.resolve({ grantId }),
      });
      expect(cleanProExportRes.status).toBe(200);
      const proHtml = await cleanProExportRes.text();
      expect(proHtml).toContain('가상시 예시구 가상동');
      expect(proHtml).toContain('임대중');
      for (const denyMarker of F04_DENY_MARKERS) {
        expect(proHtml).not.toContain(denyMarker);
      }
      expect(proHtml).not.toContain('가상빌딩');

      leakViaScanner = true;
      const blockedProExportRes = await GET(new NextRequest(`http://localhost/api/public/im-pro/${grantId}/export`), {
        params: Promise.resolve({ grantId }),
      });
      expect(blockedProExportRes.status).toBe(422);
    }
  });
});
