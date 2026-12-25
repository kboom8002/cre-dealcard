import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { GET as getCadastralMapRoute } from '@/app/api/public/map/cadastral/route';
import { maskImAddressInProse } from '@/domain/building/mobile-im/disclosure-policy';
import {
  buildDisclosureDenyTokens,
  sanitizeTextWithDisclosurePolicy,
  scanHtmlForLeaks,
  scanPdfBufferForLeaks,
  scanPptxBufferForLeaks,
} from '@/domain/building/mobile-im/export-leak-scanner';
import { applyImDisclosurePolicyToDeck } from '@/domain/building/mobile-im/pptx/apply-disclosure-policy';
import {
  fetchParcelPolygonByBox,
  isVWorldMaintenanceActive,
  isVWorldMaintenanceHtml,
  resetVWorldMaintenanceStateForTest,
} from '@/lib/external/vworld-wms-cadastral';
import { shouldEnforceRentRollYieldCompleteness } from '@/lib/rent-roll/summarize-contracts';
import {
  buildAuthoritativeImFactSheet,
  stripLotNumberForPublicCopy,
} from '@/domain/building/mobile-im/workspace-ai-enhancer';
import { detectStaleHighlightNumbers } from '@/app/(broker)/broker/w/im/_lib/im-math-and-copy-helpers';
import {
  resolveImTargetCandidates,
  registerSelfUrlTransitionIds,
  evaluateSearchParamsSelfTransition,
} from '@/app/(broker)/broker/w/im/_hooks/useImServerHydration';
import { setOfflineEnrichment } from '@/domain/building/mobile-im/pptx/basic-im-enrichment';
import { formatPoiLegendLabel } from '@/domain/building/mobile-im/pptx/archetypes/a06-diagram';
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
    expect(sheet.factSheetPromptBlock).toContain(
      '실투자 수익률(대표 지표, 보증금 차감 실투자금 기준) 2.52%',
    );
    expect(sheet.factSheetPromptBlock).toContain(
      '총수익률(산식 표 전용, 매매 희망가 기준) 2.47%',
    );
    expect(sheet.factSheetPromptBlock).not.toContain('2.47% (Cap Rate)');
    expect(sheet.numberAllowlistContext).toContain('2.52');
    expect(sheet.numberAllowlistContext).toContain('2.47');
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

  it('[F6 · P1] 동+도로명 혼재 블라인드 매물에서 도로명 단독 표현(영신로)과 통합계약 비고(로뎀나무내과 통합계약)가 완전 마스킹된다', () => {
    const policy = { hideAddressDetail: true, hideTenantNames: true };
    const docBody = {
      disclosure_policy: policy,
      ssot_summary: {
        address: '서울특별시 영등포구 당산동5가 11-47',
        road_address: '서울특별시 영등포구 영신로 259',
      },
      floor_leases: [
        {
          floor: '1층',
          tenant_name: '상호 비공개',
          use: '병원/의원',
          contract_group: '로뎀나무내과 통합계약',
          note: '로뎀나무내과 통합계약',
        },
      ],
    };
    const deny = buildDisclosureDenyTokens({
      docBody,
      building: {
        address: '서울특별시 영등포구 당산동5가 11-47',
        road_address: '서울특별시 영등포구 영신로 259',
      },
      policy,
    });
    expect(deny.addressDetailTokens).toContain('영신로');
    expect(deny.tenantNameTokens).toContain('로뎀나무내과');

    const dataMap: Record<string, unknown> = {
      location: {
        title: '입지 정보',
        locationCallout: '영등포 영신로 입지 우수',
        rows: [['접면도로', '영신로(대로변) 접면']],
      },
      rentRoll: {
        tableHead: ['층', '임차인', '용도', '임대면적', '전용면적', '보증금', '월임대료', '관리비', '월합계', '만기일', '비고'],
        tableRows: [['1층', '로뎀나무내과', '병원/의원', '120', '100', '5,000', '350', '-', '350', '2027-12', '로뎀나무내과 통합계약']],
        commonNote: '로뎀나무내과 통합계약',
      },
    };
    applyImDisclosurePolicyToDeck(dataMap, policy, docBody);
    const loc = dataMap.location as Record<string, any>;
    const rr = dataMap.rentRoll as Record<string, any>;
    expect(loc.locationCallout).not.toContain('영신로');
    expect(loc.rows[0][1]).not.toContain('영신로');
    expect(rr.commonNote).not.toContain('로뎀나무내과');
    expect(rr.tableRows[0][10]).not.toContain('로뎀나무내과');

    const html = `<div>${loc.locationCallout} | ${loc.rows[0][1]} | ${rr.commonNote}</div>`;
    const scan = scanHtmlForLeaks(html, deny, policy);
    expect(scan.ok, JSON.stringify(scan.hits)).toBe(true);
  });

  it('[F6 · P1] Studio는 hideAddressDetail/hideTenantNames로 블라인드 배지를 판정하고 w/im은 422 AREA_BAND_MISMATCH 시 기존 매물로 폴백하지 않는다', () => {
    const studioSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/basic-im-studio/[buildingId]/page.tsx'),
      'utf8',
    );
    expect(studioSrc).toContain('extractImDisclosurePolicyFromBody');
    expect(studioSrc).toContain('resolvedDisclosure?.hideAddressDetail');
    expect(studioSrc).toContain('resolvedDisclosure?.hideTenantNames');

    const wImSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/w/im/page.tsx'),
      'utf8',
    );
    const ensureStart = wImSrc.indexOf('const ensureProvisionedImTarget = async');
    const ensureEnd = wImSrc.indexOf('const handleOpenStudio = async');
    expect(ensureStart).toBeGreaterThan(-1);
    expect(ensureEnd).toBeGreaterThan(ensureStart);
    const block = wImSrc.slice(ensureStart, ensureEnd);
    const mismatchIdx = block.indexOf('data?.code === "AREA_BAND_MISMATCH"');
    const existingBidIdx = block.indexOf('if (UUID_REGEX.test(existingBid))', mismatchIdx);
    expect(mismatchIdx).toBeGreaterThan(-1);
    expect(existingBidIdx).toBeGreaterThan(mismatchIdx);
  });

  it('[F4 · P1] ThemeContext는 onThemeChangeRef로 콜백 참조를 고정하고 Studio v2.5 토글은 단일 직렬 큐와 URL 동기화를 사용한다', () => {
    const themeCtxSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/contexts/ThemeContext.tsx'),
      'utf8',
    );
    expect(themeCtxSrc).toContain('const onThemeChangeRef = useRef(onThemeChange)');
    expect(themeCtxSrc).toContain('onThemeChangeRef.current?.');

    const studioSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/basic-im-studio/[buildingId]/page.tsx'),
      'utf8',
    );
    expect(studioSrc).toContain('persistProjectPatch');
    expect(studioSrc).toMatch(/const handleToggleLayoutProfile[\s\S]{0,900}onPersistProjectPatch\(\{ layoutProfile: next \}\)/);
    expect(studioSrc).toContain("nextUrl.searchParams.set('layoutProfile', lp)");
    expect(studioSrc).toContain('waitForPendingThemePatches');
  });

  it('[F2/F5 · P1] V-World HTML 점검 응답 감지 시 60초 쿨다운이 작동하고 /api/public/map/cadastral은 404 대신 204를 반환한다', async () => {
    resetVWorldMaintenanceStateForTest();
    expect(isVWorldMaintenanceActive()).toBe(false);
    expect(
      isVWorldMaintenanceHtml(
        'text/html; charset=utf-8',
        '<!DOCTYPE HTML><html><title>브이월드</title><body>브이월드 서비스 중단안내</body></html>',
      ),
    ).toBe(true);

    const prevKey = process.env.VWORLD_API_KEY;
    process.env.VWORLD_API_KEY = 'dummy-vworld-key-for-test';
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        '<!DOCTYPE HTML><html><title>브이월드</title><body>브이월드 서비스 중단안내</body></html>',
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
      ),
    );
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const boxRes = await fetchParcelPolygonByBox(37.53767, 126.89472, 'dummy-vworld-key-for-test');
      expect(boxRes).toBeNull();
      expect(isVWorldMaintenanceActive()).toBe(true);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      const req = new NextRequest(
        'http://localhost/api/public/map/cadastral?pnu=1156012800101170000&lat=37.53767&lng=126.89472',
        { headers: { referer: 'http://localhost/broker/w/im' } },
      );
      const apiRes = await getCadastralMapRoute(req);
      expect(apiRes.status).toBe(204);
      expect(apiRes.headers.get('X-Cadastral-Status')).toBe('vworld-maintenance');
      expect(apiRes.headers.get('Cache-Control')).toBe('no-store');
    } finally {
      vi.unstubAllGlobals();
      resetVWorldMaintenanceStateForTest();
      if (prevKey === undefined) delete process.env.VWORLD_API_KEY;
      else process.env.VWORLD_API_KEY = prevKey;
    }
  });

  it('[F1/P2] shouldEnforceRentRollYieldCompleteness는 비임대 포스처에서 미입력 렌트롤 발행을 허용한다', () => {
    expect(shouldEnforceRentRollYieldCompleteness('owner_occupied')).toBe(false);
    expect(shouldEnforceRentRollYieldCompleteness('owner_occupier')).toBe(false);
    expect(shouldEnforceRentRollYieldCompleteness('development')).toBe(false);
    expect(shouldEnforceRentRollYieldCompleteness('operating')).toBe(false);
    expect(shouldEnforceRentRollYieldCompleteness('trading')).toBe(false);
    expect(shouldEnforceRentRollYieldCompleteness('income')).toBe(true);
    expect(shouldEnforceRentRollYieldCompleteness('value_add')).toBe(true);
    expect(shouldEnforceRentRollYieldCompleteness('')).toBe(true);
    expect(shouldEnforceRentRollYieldCompleteness(undefined)).toBe(true);
  });

  it('[F2/P2] buildEditionRibbonAndCoverSummary는 괄호 평수 소수 둘째자리를 정리해 표지 고아 괄호 줄바꿈을 방지한다', () => {
    const res = buildEditionRibbonAndCoverSummary({
      posture: 'operating',
      isV25: true,
      buildingPriceValue: '85억 원',
      metrics: [
        { label: '매매 희망가', value: '85억 원' },
        { label: '대지', value: '102.5㎡ (31.01평)' },
        { label: '연면적', value: '231.4㎡ (70.00평)' },
      ],
    });
    const areaItem = res.coverSummaryItems?.find((it) => it.label === '대지 · 연면적');
    expect(areaItem?.value).toBe('102.5㎡(31평) / 231.4㎡(70평)');
  });

  it('Hotfix: stripLotNumberForPublicCopy 및 buildAuthoritativeImFactSheet는 상세 지번(395-12)을 제거하고 면적·도보 등 정상 수치는 보존한다', () => {
    expect(
      stripLotNumberForPublicCopy('서울특별시 마포구 서교동 395-12 소재 · 도보 6분 · 대지면적 435㎡'),
    ).toBe('서울특별시 마포구 서교동 소재 · 도보 6분 · 대지면적 435㎡');

    const sheet = buildAuthoritativeImFactSheet({
      address: '서울특별시 마포구 서교동 395-12',
      gfaSqm: 1714.8,
      landAreaSqm: 435,
      askingPriceManwon: 950000,
    });
    expect(sheet.factSheetPromptBlock).not.toContain('395-12');
    expect(sheet.numberAllowlistContext).not.toContain('395-12');
    expect(sheet.factSheetPromptBlock).toContain('1,714.8');
    expect(sheet.factSheetPromptBlock).toContain('435');
  });

  it('Hotfix: A06 formatPoiLegendLabel은 거리 접미사를 보존하고 export-leak-scanner는 0/소수점 거리를 지번으로 오탐하지 않는다', () => {
    const fitted = formatPoiLegendLabel(
      '홍대입구역(2호선·경의중앙선·공항철도) 북동 0.6km',
      2.54,
      8.8,
      8.0,
    );
    expect(fitted.text).toContain('0.6km');
    expect(fitted.text).not.toMatch(/0\.$/);

    const policy = { hideAddressDetail: true, hideTenantNames: true };
    const emptyDeny = buildDisclosureDenyTokens({ policy });
    for (const safeText of [
      '<p>홍대입구역 북동 0.6km</p>',
      '<p>홍익대학교 홍문관 동 0.7km</p>',
      '<p>홍대입구역(2호선·경의·공항) 북동 0.</p>',
    ]) {
      const scan = scanHtmlForLeaks(safeText, emptyDeny, policy);
      expect(scan.ok, `false positive on ${safeText}: ${JSON.stringify(scan.hits)}`).toBe(true);
    }

    for (const leakyText of [
      '<p>서울특별시 마포구 서교동 395-12</p>',
      '<p>대구 북동 12-3</p>',
      '<p>마포구 와우산로 37</p>',
    ]) {
      const scan = scanHtmlForLeaks(leakyText, emptyDeny, policy);
      expect(scan.ok, `should catch lot leak on ${leakyText}`).toBe(false);
      expect(scan.hits.some((h) => h.category === 'detailLotPattern')).toBe(true);
    }
  });
});
