import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { maskImAddressInProse } from '@/domain/building/mobile-im/disclosure-policy';
import {
  buildDisclosureDenyTokens,
  sanitizeTextWithDisclosurePolicy,
  scanHtmlForLeaks,
  scanPdfBufferForLeaks,
  scanPptxBufferForLeaks,
} from '@/domain/building/mobile-im/export-leak-scanner';
import { buildAuthoritativeImFactSheet } from '@/domain/building/mobile-im/workspace-ai-enhancer';
import { detectStaleHighlightNumbers } from '@/app/(broker)/broker/w/im/_lib/im-math-and-copy-helpers';
import {
  resolveImTargetCandidates,
  registerSelfUrlTransitionIds,
  evaluateSearchParamsSelfTransition,
} from '@/app/(broker)/broker/w/im/_hooks/useImServerHydration';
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

  it('Hotfix: detectStaleHighlightNumbers는 복합 억+만원 금액(242억 2,680만원)과 총매매가/NOI 수익률 구분을 오탐하지 않는다', () => {
    const facts = {
      askingPriceManwon: 2_422_680, // 242억 2,680만원
      totalDepositManwon: 90_000,
      totalRentManwon: 3_500,
      calculatedYield: 1.80,
      capRatePct: 1.65,
    };

    const compoundPriceCheck = detectStaleHighlightNumbers(
      {
        headline: '신축 개발 잠재 자산',
        brief: '총매도 희망가 242억 2,680만원 기준, 총매매가 기준 연 임대수익률 1.73% 및 추정 순수익률(NOI) 1.65% 분석',
      },
      facts,
    );
    expect(compoundPriceCheck.items).toEqual([]);
    expect(compoundPriceCheck.unresolvedStale).toBe(false);

    const stalePriceCheck = detectStaleHighlightNumbers(
      {
        headline: '매각가 변동',
        brief: '희망 매매가 210억 원 기준 분석',
      },
      facts,
    );
    expect(stalePriceCheck.unresolvedStale).toBe(true);
    expect(stalePriceCheck.staleTokens).toContain('210억');
  });

  it('Hotfix: buildAuthoritativeImFactSheet는 총매매가 기준 임대수익률을 Cap Rate로 오표기하지 않고 NOI 순수익률과 분리한다', () => {
    const sheet = buildAuthoritativeImFactSheet({
      title: '양평동 빌딩',
      address: '서울특별시 영등포구 양평동4가 117',
      posture: 'income',
      askingPriceManwon: 2_500_000,
      totalDepositManwon: 53_700,
      totalRentManwon: 5_141,
      landAreaSqm: 518.7,
      gfaSqm: 2490.88,
    });
    expect(sheet.factSheetPromptBlock).toContain('총매매가 기준 연 임대수익률(운영비 차감 전) 2.47%');
    expect(sheet.factSheetPromptBlock).toContain('추정 순수익률(NOI, 운영비 5% 차감) 2.34%');
    expect(sheet.factSheetPromptBlock).not.toContain('2.47% (Cap Rate)');
    expect(sheet.numberAllowlistContext).toContain('2.34');
  });

  it('Hotfix: resolveImTargetCandidates는 documentId 및 draftDocumentId로도 대상 IM을 정확히 매칭한다', () => {
    const items: any[] = [
      {
        id: 'doc-pub-1',
        buildingId: 'bld-1',
        documentId: 'doc-pub-1',
        draftDocumentId: 'doc-draft-1',
        title: '테스트 빌딩',
      },
      {
        id: 'bld-2',
        buildingId: 'bld-2',
        documentId: 'im-lite-uuid-2',
        draftDocumentId: 'im-draft-uuid-2',
        title: '신사동 빌딩',
      },
    ];
    expect(resolveImTargetCandidates(items, 'im-lite-uuid-2').match?.buildingId).toBe('bld-2');
    expect(resolveImTargetCandidates(items, null, 'im-draft-uuid-2').match?.buildingId).toBe('bld-2');
  });

  it('Hotfix: scanPdfBufferForLeaks는 DOMMatrix 미정의 서버리스 환경에서도 PDF 텍스트를 추출해 블라인드 누출·통과를 정확히 판정한다', async () => {
    const buildMinimalPdfBuffer = (asciiText: string): Buffer => {
      const escaped = asciiText.replace(/([()\\])/g, '\\$1');
      const streamBody = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
      const objs = [
        '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
        '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
        '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
        '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
        `5 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'ascii')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
      ];
      let pdf = '%PDF-1.4\n';
      const offsets: number[] = [];
      for (const obj of objs) {
        offsets.push(Buffer.byteLength(pdf, 'ascii'));
        pdf += obj;
      }
      const xrefOffset = Buffer.byteLength(pdf, 'ascii');
      pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
      for (const off of offsets) {
        pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
      }
      pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
      return Buffer.from(pdf, 'ascii');
    };

    const g = globalThis as Record<string, unknown>;
    const prevDomMatrix = g.DOMMatrix;
    delete g.DOMMatrix;
    try {
      const cleanBuf = buildMinimalPdfBuffer('CRE DealCard Basic IM Income Asset 250');
      const openPolicy = { hideAddressDetail: false, hideTenantNames: false };
      const emptyDeny = buildDisclosureDenyTokens({ policy: openPolicy });
      const cleanRes = await scanPdfBufferForLeaks(cleanBuf, emptyDeny, openPolicy);
      expect(cleanRes.ok, JSON.stringify(cleanRes)).toBe(true);

      const blindPolicy = { hideAddressDetail: true, hideTenantNames: true };
      const leakDeny = buildDisclosureDenyTokens({
        docBody: { ssot_summary: { address: 'Yeongdeungpo-gu Dangsan-dong 11-47' } },
        extra: { tenantNameTokens: ['SECRET_TENANT_99'] },
        policy: blindPolicy,
      });
      const dirtyBuf = buildMinimalPdfBuffer('Confidential Lease: SECRET_TENANT_99');
      const dirtyRes = await scanPdfBufferForLeaks(dirtyBuf, leakDeny, blindPolicy);
      expect(dirtyRes.ok).toBe(false);
      expect(dirtyRes.errorCode).toBe('EXPORT_LEAK_DETECTED');
    } finally {
      if (prevDomMatrix !== undefined) {
        g.DOMMatrix = prevDomMatrix;
      }
    }
  });

  it('Hotfix: bld-fresh-* 신규 IM 발행 직후 router.replace 반영 전까지 missingTargetBuildingId 잠금이 걸리지 않는다', () => {
    const inFlight = new Set<string>();
    const oldFreshBid = 'bld-fresh-a4aa2e9d-ee92-483e-8aef-46d9cf9c33bd';
    const newRealBid = '77777777-8888-4999-aaaa-bbbbbbbbbbbb';

    registerSelfUrlTransitionIds(inFlight, [
      oldFreshBid,
      newRealBid,
      'doc-999',
      null,
      undefined,
    ]);

    // Case 1: searchParams still lags on bld-fresh-* while router.replace -> newRealBid is pending
    const stateBeforeReplace = evaluateSearchParamsSelfTransition({
      queryId: oldFreshBid,
      exactImId: null,
      pendingUrlId: newRealBid,
      lastAppliedId: newRealBid,
      inFlightIds: inFlight,
    });
    expect(stateBeforeReplace).toBe('in_flight');

    // Case 2: router.replace arrives with newRealBid
    const stateAfterReplace = evaluateSearchParamsSelfTransition({
      queryId: newRealBid,
      exactImId: null,
      pendingUrlId: newRealBid,
      lastAppliedId: newRealBid,
      inFlightIds: inFlight,
    });
    expect(stateAfterReplace).toBe('arrived');

    // Case 3: external navigation after transition settled
    inFlight.clear();
    const stateExternal = evaluateSearchParamsSelfTransition({
      queryId: 'some-other-id',
      exactImId: null,
      pendingUrlId: null,
      lastAppliedId: newRealBid,
      inFlightIds: inFlight,
    });
    expect(stateExternal).toBe('sync');
  });
});
