// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { synthesizeQuickRecordFromImItem } from '@/lib/im-lite/quick-generate-store';
import { parseFloorLeasesFromMemo } from '@/lib/rent-roll/memo-rent-roll-parser';
import { formatPublicBlindAreaBand } from '@/lib/deal-card/readiness';
import { formatPrefixedAreaBandFromPyung } from '@/lib/deal-card/format-area-band';
import { isPyungInBand, parseDealCardAreaSpec } from '@/lib/deal-card/area-band-reconcile';
import {
  scrubBodyForBlindPptxExport,
  scrubBuildingForBlindPptxExport,
} from '@/lib/im-lite/blind-pptx-scrubber';
import { getFieldStrengthTagsForPosture } from '@/lib/deal-card/field-strength-tags';
import { buildBasicImDocument } from '@/domain/building/im-core/basic-im-document';
import { extractPureBuildingFacts } from '@/domain/building/im-core/facts';

const readSrc = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('Wave 8 Round 4 L9 Closure Regressions (P02 · P04 · P08)', () => {
  it('P08-F01: /im-lite fetch-im-data strips lot/PNU/coords even for privileged broker preview in blind mode', () => {
    const src = readSrc('src/app/(public)/im-lite/[buildingId]/fetch-im-data.ts');
    const scrubberSrc = readSrc('src/lib/im-lite/deep-blind-ssr-scrubber.ts');
    expect(src).toContain('deepScrubBlindImPayloadForPublic');
    expect(src).toContain('deepScrubBlindImPayloadForPublic(resolvedDoc, buildingId, dp);');
    expect(src).not.toMatch(/if\s*\(!privileged\)\s*\{\s*const dp/);
    expect(scrubberSrc).toContain('/api/public/map/cadastral?buildingId=');
    expect(scrubberSrc).toContain('Math.round(node * 1000) / 1000');

    // basic-im-document omits pnu when address is dong-masked and deduplicates cover subtitle
    const facts = extractPureBuildingFacts({
      buildingId: '00000000-0000-0000-0000-000000000008',
      title: '서울 강남구 신사동 사옥용 제안서',
      address: '서울 강남구 신사동',
      pnu: '1168010700105410012',
      asking_price_manwon: 1350000,
    });
    const doc = buildBasicImDocument(facts);
    const cover = doc.sections.find((s) => s.id === '01_cover');
    const land = doc.sections.find((s) => s.id === '05_land');
    expect(cover?.data.pnu).toBeUndefined();
    expect(land?.data.pnu).toBeUndefined();
    expect(cover?.subtitle).toBe('투자 검토 보고서');
  });

  it('P02-F02 / P04-F10 / P04-F11: synthesizeQuickRecordFromImItem preserves unconfirmed, jeonse, vacant, and rentFreeMonths', () => {
    const rec = synthesizeQuickRecordFromImItem({
      id: 'im-test-wave8',
      buildingId: '00000000-0000-0000-0000-000000000002',
      title: '양평동4가 근생 제안서',
      address: '서울특별시 영등포구 양평동4가',
      askingPriceManwon: 1120000,
      gfaSqm: '1400',
      landAreaSqm: '522.31',
      investmentPosture: 'core_income',
      rentRoll: [
        { floor: 'B1', depositManwon: 0, monthlyRentManwon: 0, status: 'unconfirmed' },
        { floor: '1F', depositManwon: 0, monthlyRentManwon: 0, status: 'vacant' },
        {
          floor: '4~5F',
          depositManwon: 70000,
          monthlyRentManwon: 0,
          monthlyRentInputState: 'entered',
          depositInputState: 'entered',
          use: '전세',
          status: 'jeonse',
        },
        {
          floor: '2F',
          depositManwon: 5000,
          monthlyRentManwon: 350,
          depositInputState: 'entered',
          monthlyRentInputState: 'entered',
          rentFreeMonths: 1,
          status: 'occupied',
        },
      ],
    } as any);

    expect(rec.rentRoll.find((r) => r.floor === 'B1')?.status).toBe('unconfirmed');
    expect(rec.rentRoll.find((r) => r.floor === 'B1')?.use).toBe('확인 중');
    expect(rec.rentRoll.find((r) => r.floor === '1F')?.status).toBe('vacant');
    expect(rec.rentRoll.find((r) => r.floor === '4~5F')?.status).toBe('jeonse');
    expect(rec.rentRoll.find((r) => r.floor === '2F')?.rentFreeMonths).toBe(1);
  });

  it('P02-F02 / P04-F10: memo rent-roll parser matches vacant with intermediate words and handover-ready owner floors', () => {
    const vacantParsed = parseFloorLeasesFromMemo(
      '1층 스타벅스 입점문의중 공실 / 2층 보증금 5,000만 월세 350만',
    );
    const f1 = vacantParsed.rows.find((r) => r.floor === '1F');
    expect(f1?.status).toBe('vacant');
    expect(f1?.unit).toBe('1F 공실');
    expect(f1?.note).not.toContain('스타벅스');

    const ownerParsed = parseFloorLeasesFromMemo(
      '1~4층 매수자 사옥 즉시 입주 가능(명도협의 완료) / 5~7층 보증금 3억 월세 2,400만(연 1개월 렌트프리)',
    );
    const f14 = ownerParsed.rows.find((r) => r.floor === '1F~4F');
    expect(f14?.status).toBe('owner');
    expect(f14?.use).toContain('입주 가능');
    const f57 = ownerParsed.rows.find((r) => r.floor === '5F~7F');
    expect(f57?.rentFreeMonths).toBe(1);
  });

  it('P02-F03 / P02-F04: formatPublicBlindAreaBand uses 10-pyeong steps (158평 -> 약 150평대) and Land band stays compatible', () => {
    expect(formatPublicBlindAreaBand(158, '토지')).toBe('토지 약 150평대');
    const landBand = formatPrefixedAreaBandFromPyung(158, 'land');
    expect(landBand).toBe('대지 100~200평');
    const parsed = parseDealCardAreaSpec(landBand);
    expect(parsed.kind).toBe('band');
    if (parsed.kind === 'band') {
      expect(parsed.areaKind).toBe('land');
      expect(isPyungInBand(158, parsed)).toBe(true);
    }
  });

  it('P04-F16: blind PPTX scrubber removes multi-parcel lot numbers, PNUs, and proprietary building names', () => {
    const policy = {
      hideAddressDetail: true,
      hideTenantNames: true,
      hideExactPrice: false,
      hideExactRent: false,
      hideExactYield: false,
    } as any;
    const scrubbedBody = scrubBodyForBlindPptxExport(
      {
        title: '성수동2가 제일빌딩 제안서',
        address: '서울특별시 성동구 성수동2가 289-10',
        pnu: '1120011500102890010',
        buildingName: '제일빌딩',
        parcels: [
          { jibun: '성수동2가 289-10', pnu: '1120011500102890010', areaM2: 824.9 },
          { jibun: '성수동2가 289-11', areaM2: 304.13 },
        ],
        axiosHighlights: [
          { id: 'hl-1', headline: '성수동2가 289-10 외 1필지(289-11) 코너', brief: '제일빌딩 사옥 적합' },
        ],
      },
      policy,
    );
    const json = JSON.stringify(scrubbedBody);
    expect(json).not.toContain('289-10');
    expect(json).not.toContain('289-11');
    expect(json).not.toContain('1120011500102890010');
    expect(json).not.toContain('제일빌딩');
    expect(scrubbedBody.parcels[0].jibun).toBe('필지 1');
    expect(scrubbedBody.parcels[1].jibun).toBe('필지 2');

    const scrubbedBld = scrubBuildingForBlindPptxExport(
      { address: '서울특별시 성동구 성수동2가 289-10', name: '제일빌딩', pnu: '1120011500102890010' },
      policy,
    );
    expect(scrubbedBld?.name).toBeUndefined();
    expect(scrubbedBld?.pnu).toBeUndefined();
    expect(scrubbedBld?.address).not.toContain('289-10');
  });

  it('P02-F07 / P04-F01 / P04-F03 / P08-F02 / P04-F20: UI/UX closure source contracts hold', () => {
    const tags = getFieldStrengthTagsForPosture('income', '1층 스타벅스 입점문의중 공실');
    expect(tags.some((t) => t.id === 'inc_full')).toBe(false);
    expect(tags.some((t) => t.id === 'inc_1f_retail')).toBe(false);

    const modalSrc = readSrc('src/components/broker/StatutoryDisclosureRecoveryModal.tsx');
    expect(modalSrc).toContain('brokerSub.representative_name');
    expect(modalSrc).toContain('저장하고 카드 확인으로 돌아가기');

    const dcSrc = readSrc('src/app/(broker)/broker/w/dealcards/page.tsx');
    expect(dcSrc).toContain('!isAwaitingMemoGeneration && !selectedMemoOnly && activeItem');

    const slotSrc = readSrc(
      'src/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewSlot.tsx',
    );
    expect(slotSrc).toContain('primaryActionTone="outline"');
    expect(slotSrc).toContain('brokerRepresentativeName');

    const fromDcSrc = readSrc('src/app/api/broker/workspace/im/from-dealcard/route.ts');
    expect(fromDcSrc).toContain('hasRegisterConflict');
    expect(fromDcSrc).toContain('ledgerConflictCandidate');
    expect(fromDcSrc).toContain('memoStatesCombinedLand');
    expect(fromDcSrc).toContain('memoTransportNote');

    const imPanelsSrc = readSrc('src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx');
    expect(imPanelsSrc).toContain('건물 사진 넣고 완성하기');
    expect(imPanelsSrc).not.toContain('건물 사진 첨부 · 발행');
  });
});
