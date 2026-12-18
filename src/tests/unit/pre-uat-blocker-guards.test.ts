import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { maskImAddressInProse } from '@/domain/building/mobile-im/disclosure-policy';
import {
  buildDisclosureDenyTokens,
  sanitizeTextWithDisclosurePolicy,
  scanHtmlForLeaks,
  scanPptxBufferForLeaks,
} from '@/domain/building/mobile-im/export-leak-scanner';
import { setOfflineEnrichment } from '@/domain/building/mobile-im/pptx/basic-im-enrichment';
import { buildEditionRibbonAndCoverSummary } from '@/domain/building/mobile-im/pptx/builders/cover-ribbon-builder';
import { MobileImPptxRenderer } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import {
  buildSyntheticMobileImInput,
  IM_V2_COLD_HOLDOUT_SEEDS,
} from '@/lib/qa/im-v2-cold-holdout-seeds';

describe('Pre-UAT Blocker Guards', () => {
  it('Blocker #1: 일반 CRE 수량·용어 표현(상가 270곳, 자가 82㎡, 세대·건·호·호가)은 비공개 지번 오탐/훼손을 일으키지 않는다', () => {
    const policy = { hideAddressDetail: true, hideTenantNames: true };
    const deny = buildDisclosureDenyTokens({
      docBody: {
        disclosure_policy: policy,
        ssot_summary: {
          address: '서울특별시 영등포구 당산동1가 72-1',
        },
      },
      policy,
    });

    const benignCopy =
      '반경 500m 주변 상가 270곳 · 배후 아파트 4,407세대 · 임대차 2건 · 자가 82㎡ · 평당 단가 5,000만 · 희망 호가 120억 · 임대 3실 · 주차 12대';
    const scan = scanHtmlForLeaks(`<p>${benignCopy}</p>`, deny, policy);
    expect(scan.ok).toBe(true);
    expect(scan.hits).toEqual([]);

    const maskedProse = maskImAddressInProse(benignCopy, policy);
    expect(maskedProse).toBe(benignCopy);
  });

  it('Blocker #1: 실제 법정동·종로N가·도로명 상세 번지는 여전히 100% 탐지 및 마스킹된다', () => {
    const policy = { hideAddressDetail: true, hideTenantNames: true };
    const deny = buildDisclosureDenyTokens({
      docBody: { disclosure_policy: policy },
      policy,
    });

    const leakySamples = [
      '소재지: 서울 영등포구 당산동1가 72-1 소재 빌딩',
      '주소는 서울 강남구 역삼동 832-7 입니다.',
      '서울 종로구 종로3가 12-3',
      '서울 서초구 서운로6길 15 전면',
    ];

    for (const sample of leakySamples) {
      const scan = scanHtmlForLeaks(`<p>${sample}</p>`, deny, policy);
      expect(scan.ok, `should block leak: ${sample}`).toBe(false);
      expect(
        scan.hits.some(
          (h) => h.category === 'detailLotPattern' || h.category === 'addressDetail',
        ),
      ).toBe(true);

      const masked = maskImAddressInProse(sample, policy);
      expect(masked, `should mask address: ${sample}`).not.toContain(
        sample.match(/\d+(?:-\d+)?$|\d+-\d+/)?.[0] || '__NO_MATCH__',
      );
    }
  });

  it('Blocker #2: w/im handleOpenStudio는 layoutProfile을 전달하고 executeDeleteIm은 마지막 삭제 시 새 ID를 등록한다', () => {
    const wImSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/w/im/page.tsx'),
      'utf8',
    );
    expect(wImSrc).toMatch(
      /const handleOpenStudio[\s\S]{0,2000}studioParams\.set\("layoutProfile",\s*lp\)/,
    );
    expect(wImSrc).toMatch(
      /const executeDeleteIm[\s\S]{0,600}if \(fallbackFreshIds\) \{\s*freshNewIdsRef\.current\.add\(fallbackFreshIds\.id\);\s*layoutProfileTouchedRef\.current = false;/,
    );
  });

  it('REH-05-V2: 법정동 없이 도로명 주소만 입력된 블라인드 매물도 도로명(영신로) 노출·오탐 없이 PPTX 반출을 통과한다', async () => {
    const policy = { hideAddressDetail: true, hideTenantNames: true };
    const roadOnlyAddr = '서울특별시 영등포구 영신로 259';
    const deny = buildDisclosureDenyTokens({
      docBody: {
        disclosure_policy: policy,
        ssot_summary: { address: roadOnlyAddr },
      },
      building: { address: roadOnlyAddr, road_address: roadOnlyAddr },
      policy,
    });

    expect(deny.addressDetailTokens).toContain('영신로');

    const proseSanitized = sanitizeTextWithDisclosurePolicy(
      '영신로(대로변·중로한면) 접면',
      'prose',
      policy,
      deny,
    );
    expect(proseSanitized).toBe('인접 도로(대로변·중로한면) 접면');
    expect(proseSanitized).not.toContain('영신로');

    const addrSanitized = sanitizeTextWithDisclosurePolicy(
      roadOnlyAddr,
      'address',
      policy,
      deny,
    );
    expect(addrSanitized).not.toContain('영신로');
    expect(addrSanitized).not.toContain('259');

    const seed = IM_V2_COLD_HOLDOUT_SEEDS.find((s) => s.caseId === 'IM-LIVE-07')
      ?? IM_V2_COLD_HOLDOUT_SEEDS[0];
    const prevOffline = process.env.OFFLINE_RENDER;
    process.env.OFFLINE_RENDER = '1';
    setOfflineEnrichment(null);
    try {
      const input = buildSyntheticMobileImInput(seed);
      input.disclosurePolicy = policy;
      input.building = {
        ...input.building,
        address: roadOnlyAddr,
        road_address: roadOnlyAddr,
        lot_address: '',
      };
      input.doc.body = {
        ...(input.doc.body ?? {}),
        disclosure_policy: policy,
        ssot_summary: {
          ...((input.doc.body as Record<string, any>)?.ssot_summary ?? {}),
          address: roadOnlyAddr,
          road_address: roadOnlyAddr,
          lot_address: '',
          dong: '',
        },
        heroCard: {
          ...((input.doc.body as Record<string, any>)?.heroCard ?? {}),
          address: roadOnlyAddr,
        },
      };
      const renderer = new MobileImPptxRenderer();
      const prepared = await renderer.prepareDeck(input);
      expect(prepared.sequence.length).toBeGreaterThanOrEqual(7);
      const rendered = await renderer.render(input);
      expect(rendered.slideCount).toBe(prepared.sequence.length);
      const fullDeny = buildDisclosureDenyTokens({
        docBody: input.doc.body,
        building: input.building,
        title: input.doc.title,
        broker: input.broker,
        policy,
      });
      const pptxScan = await scanPptxBufferForLeaks(rendered.buffer, fullDeny, policy);
      expect(pptxScan.hits, JSON.stringify(pptxScan.hits)).toEqual([]);
      expect(pptxScan.ok).toBe(true);
    } finally {
      setOfflineEnrichment(null);
      if (prevOffline === undefined) delete process.env.OFFLINE_RENDER;
      else process.env.OFFLINE_RENDER = prevOffline;
    }
  }, 30_000);

  it('Blocker #3: buildEditionRibbonAndCoverSummary는 v2.5 평당 매매가 지표가 있어도 표지 대지·연면적 항목에 원/평 단가를 오매칭하지 않는다', () => {
    const res = buildEditionRibbonAndCoverSummary({
      posture: 'owner_occupied',
      isV25: true,
      buildingPriceValue: '230억 원',
      fallbackLandSqm: 596,
      fallbackGfaSqm: 2104.89,
      metrics: [
        { label: '매매 희망가', value: '230억 원' },
        { label: '대지 평당 매매가', value: '12,757만 원/평' },
        { label: '연면적 평당 매매가', value: '약 3,612만 원/평' },
        { label: '연 임대료 절감액', value: '약 7.5억 원/년' },
      ],
    });
    const areaItem = res.coverSummaryItems?.find((it) => it.label === '대지 · 연면적');
    expect(areaItem).toBeDefined();
    expect(areaItem?.value).toBe('596㎡ / 2,104.9㎡');
    expect(areaItem?.value).not.toContain('원/평');
  });
});
