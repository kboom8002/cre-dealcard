import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { maskImAddressToDong } from '@/domain/building/mobile-im/disclosure-policy';
import { applyImDisclosurePolicyToDeck } from '@/domain/building/mobile-im/pptx/apply-disclosure-policy';
import {
  buildAuthoritativeImFactSheet,
  buildDeterministicImPointsFallback,
} from '@/domain/building/mobile-im/workspace-ai-enhancer';
import { buildBasicImSlides } from '@/app/(broker)/broker/w/im/_components/im-workspace-types';

const readSrc = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('Cycle 1 Wave 3-B2 — T2 blind polish, cover scope, editor preview & studio parity', () => {
  it('cleans multi-parcel comma/paren artifacts when masking address to dong', () => {
    const masked = maskImAddressToDong(
      '서울특별시 마포구 동교동 998-31, 998-32 외 1필지 (동교동 998-32)',
      { hideAddressDetail: true },
    );
    expect(masked).not.toContain(', 외');
    expect(masked).not.toContain('(동교동');
    expect(masked).not.toContain('998-31');
    expect(masked).toContain('동교동');
  });

  it('bands exact parking counts inside blind summary highlights and sets blind cover scope label', () => {
    const dataMap: Record<string, unknown> = {
      cover: { title: '역삼동 근린생활시설 제안서', address: '서울 강남구 역삼동 998-1' },
      summary: {
        lead: '주차 14대 확보 근생 빌딩',
        keyPoints: ['주차 14대 확보', '주차 7대 확보'],
      },
    };
    applyImDisclosurePolicyToDeck(
      dataMap,
      { preset: 'dong_only', hideAddressDetail: true, hideExactArea: true, hideTenantNames: true },
      { ssot_summary: { address: '서울 강남구 역삼동 998-1' } },
    );
    const cover = dataMap.cover as Record<string, unknown>;
    const summary = dataMap.summary as { lead: string; keyPoints: string[] };
    expect(cover.isBlind).toBe(true);
    expect(cover.disclosureScopeLabel).toBe('동 단위 비공개');
    expect(summary.lead).toContain('주차 약 15대 내외');
    expect(summary.keyPoints[0]).toContain('주차 약 15대 내외');
    expect(summary.keyPoints[1]).toContain('주차 약 10대 내외');
  });

  it('formats jeonse deposit >= 10,000 만원 in 억 원 instead of "60,000만 원"', () => {
    const input = {
      address: '서울 강남구 역삼동',
      title: '역삼동 근린생활시설 제안서',
      posture: 'income' as const,
      askingPriceManwon: 2150000,
      landAreaSqm: 618.37,
      gfaSqm: 2146.58,
      totalDepositManwon: 105000,
      totalRentManwon: 3600,
      rentRollSummary: '3F 전세 60,000만',
    };
    const factSheet = buildAuthoritativeImFactSheet(input);
    const pts = buildDeterministicImPointsFallback(input, factSheet);
    expect(pts[2]?.title).toContain('6억 원');
    expect(pts[2]?.title).not.toContain('60,000만');
  });

  it('masks exact areas and approval date inside buildBasicImSlides when dong_only is active', () => {
    const slides = buildBasicImSlides({
      cleanCoverTitle: '동교동 근린생활시설 제안서',
      address: '서울 마포구 동교동 998-1',
      askingPriceManwon: 770000,
      postureKoreanLabel: '임대수익',
      axiosHighlights: [],
      calculatedYield: 2.83,
      gfaSqm: '426.11',
      completionDate: '2019-05-30',
      rentRollLength: 5,
      landAreaSqm: '137.20',
      zoning: '제2종일반주거지역',
      totalDepositManwon: 22000,
      totalRentManwon: 1817,
      photoEntries: [],
      handoverNote: '',
      brokerageName: '테스트중개',
      brokerName: '김중개',
      brokerPhone: '02-0000-0000',
      disclosurePolicy: {
        preset: 'dong_only',
        hideAddressDetail: true,
        hideBuildingName: true,
        hideTenantNames: true,
        hideOwnerContact: true,
        hideExactArea: true,
      },
    });
    const joined = JSON.stringify(slides);
    expect(joined).not.toContain('426.11');
    expect(joined).not.toContain('137.20');
    expect(joined).not.toContain('2019-05-30');
    expect(joined).toContain('2010년대');
  });

  it('enforces Wave 3-B2 static parity contracts across viewer, cover, scrubber, and studio', () => {
    const viewerSrc = readSrc('src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx');
    expect(viewerSrc).toContain('ledgerExplicitlyUnapplied');

    const scrubberSrc = readSrc('src/lib/im-lite/deep-blind-ssr-scrubber.ts');
    expect(scrubberSrc).toContain('복수 임차인(상호 비공개)');

    const coverSrc = readSrc('src/domain/building/mobile-im/pptx/archetypes/a01-cover.ts');
    expect(coverSrc).toContain('동 단위 비공개');

    const studioPreviewSrc = readSrc(
      'src/app/(broker)/broker/basic-im-studio/[buildingId]/components/SlidePreview.tsx',
    );
    expect(studioPreviewSrc).not.toContain('ov.stabilizedYield || ov.grossYield');
    expect(studioPreviewSrc).not.toContain('ov.capRateStabilized || ov.capRateBase');
    expect(studioPreviewSrc).toContain('산정 불가(공실 임대료 미입력)');
    expect(studioPreviewSrc).toContain('whitespace-normal break-keep leading-snug');

    const studioSvcSrc = readSrc('src/domain/building/pptx-studio/studio-service.ts');
    expect(studioSvcSrc).toContain('landPyExact2');
    expect(studioSvcSrc).toContain('minimumFractionDigits: 2');

    const studioPageSrc = readSrc(
      'src/app/(broker)/broker/basic-im-studio/[buildingId]/page.tsx',
    );
    expect(studioPageSrc).toContain('slides.filter(s => !s.hidden).length');
  });
});
