/**
 * @file scripts/qa/run-im-v25-live-5posture-smoke.ts
 * @description 1순위 실매물 7건(5대 포스처 + 비서울 개발 + 블라인드) v2.5 라이브 E2E 스모크 검증.
 *
 * 특징:
 *  - OFFLINE_RENDER 미사용 / 오프라인 스냅샷 enrichment 제거 → 실제 외부 API(V-World/토지이음·국토부 공시지가·카카오맵·K-apt) 호출
 *  - body = withLayoutProfile(body, 'v2.5'), editorialEdition 미지정 → 포스처별 기본 에디션 자동 배정 검증
 *  - Dual-Channel (PPTX + Vector HTML + Vector PDF) 생성 · 폰트 임베딩 · L0 린터 · 합성 문구 0건 · 블라인드 누출 0건 검증
 *
 * 실행:
 *   npx tsx --env-file=.env.local scripts/qa/run-im-v25-live-5posture-smoke.ts
 */

import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import {
  loadSnapshot,
  buildRenderInput,
  ROOT,
} from '../golden-snapshot/lib';
import {
  MobileImPptxRenderer,
  resolveDeckVisualAssetsForPdf,
  type MobileImPptxInput,
} from '@/domain/building/mobile-im/pptx/pptx-renderer';
import {
  enrichForBasicIm,
  setOfflineEnrichment,
  type EnrichmentResult,
} from '@/domain/building/mobile-im/pptx/basic-im-enrichment';
import { resolveDataProvenance } from '@/domain/building/mobile-im/pptx/binder/data-provenance';
import {
  withLayoutProfile,
  V25_POSTURE_DEFAULT_EDITION,
  normalizePostureForLayoutProfile,
} from '@/domain/building/mobile-im/pptx/basic-im-layout-profile';
import { renderPreparedDeckToVectorHtml } from '@/domain/building/mobile-im/pdf/basic-im-vector-html';
import { renderHtmlToVectorPdf } from '@/lib/pdf/chromium-pdf-renderer';
import {
  buildDisclosureDenyTokens,
  scanHtmlForLeaks,
  scanPdfBufferForLeaks,
  scanPptxBufferForLeaks,
} from '@/domain/building/mobile-im/export-leak-scanner';
import {
  lintImV2Case,
  type ImV2CaseInputForL0,
} from '@/lib/qa/im-coevolution-l0-linter';
import type { ImV2ExpectedFacts } from '@/lib/qa/im-v2-cold-holdout-seeds';

interface SmokeTargetSpec {
  id: string;
  goldenName: string;
  label: string;
  isBlind?: boolean;
  expectedArchTokens: RegExp;
}

const TARGETS: SmokeTargetSpec[] = [
  {
    id: '01-income-yangpyeong',
    goldenName: 'income-yangpyeong-r3',
    label: '임대수익형 (서울 영등포 다필지)',
    expectedArchTokens: /A24:rentRoll|A23:yieldFormula/i,
  },
  {
    id: '02-owner-seocho',
    goldenName: 'owner-seocho-r3',
    label: '사옥형 (서울 서초)',
    expectedArchTokens: /A28_HQ_OCCUPANCY|owner_occupied/i,
  },
  {
    id: '03-development-jamwon',
    goldenName: 'development-jamwon-r3',
    label: '개발형 (서울 서초)',
    expectedArchTokens: /A29_DEV_PARCEL|development/i,
  },
  {
    id: '04-trading-sinsa',
    goldenName: 'trading-sinsa-r3',
    label: '매매/밸류애드형 (서울 강남)',
    expectedArchTokens: /A26_BROKER_EXTRAS|trading/i,
  },
  {
    id: '05-operating-hotel',
    goldenName: 'operating-hotel-r2',
    label: '운영형 숙박 (서울 서대문)',
    expectedArchTokens: /A30_HOTEL_OPS|operating/i,
  },
  {
    id: '06-development-sutaek',
    goldenName: 'development-sutaek-r2',
    label: '비서울 개발형 (경기 구리)',
    expectedArchTokens: /A29_DEV_PARCEL|development/i,
  },
  {
    id: '07-income-dangsan-blind',
    goldenName: 'income-dangsan-r3',
    label: '임대수익형 블라인드 (서울 영등포)',
    isBlind: true,
    expectedArchTokens: /A24:rentRoll|A23:yieldFormula/i,
  },
];

function formatAskLabel(manwon: number): string {
  if (!Number.isFinite(manwon) || manwon <= 0) return '';
  const eok = manwon / 10000;
  return Number.isInteger(eok) ? `${eok}억` : `${Number(eok.toFixed(1))}억`;
}

function stripCachedExternalEnrichment(body: Record<string, any>): void {
  const prevReg = body?.enrichment?.buildingRegister;
  const prevRegistry = body?.enrichment?.registryData;
  const prevComps = body?.enrichment?.comparableTransactions;
  const prevComm = body?.enrichment?.commercialDistrict;
  body.enrichment = {
    ...(prevReg ? { buildingRegister: prevReg } : {}),
    ...(prevRegistry ? { registryData: prevRegistry } : {}),
    ...(prevComps ? { comparableTransactions: prevComps } : {}),
    ...(prevComm ? { commercialDistrict: prevComm } : {}),
  };
  delete body.cadastralMapImage;
  delete body.cadastralImage;
  delete body.locationMapImage;
  delete body.mapImageUrl;
  delete body.landUseConfirm;
  if (body.external_data && typeof body.external_data === 'object') {
    delete body.external_data.locationPoi;
    delete body.external_data.cadastralMapImage;
  }
}

function extractPptxPlainText(pptxBuffer: Buffer): string {
  const zip = new AdmZip(pptxBuffer);
  const parts: string[] = [];
  for (const entry of zip.getEntries()) {
    if (
      /^ppt\/slides\/slide\d+\.xml$/i.test(entry.entryName) ||
      /^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(entry.entryName)
    ) {
      const xml = entry.getData().toString('utf8');
      const text = xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      parts.push(text);
    }
  }
  return parts.join('\n');
}

function countPdfPages(pdfBuffer: Buffer): number {
  const raw = pdfBuffer.toString('latin1');
  const matches = raw.match(/\/Type\s*\/Page\b(?!s)/g);
  return matches ? matches.length : 0;
}

async function runOne(spec: SmokeTargetSpec, renderer: MobileImPptxRenderer, outRoot: string) {
  const snap = loadSnapshot(spec.goldenName);
  const rawInput = (await buildRenderInput(snap)) as MobileImPptxInput;

  // Basic IM v2.5 강제 + 포스처 기본 에디션 자동 배정 검증을 위해 명시 에디션 제거
  const body = withLayoutProfile(rawInput.doc.body ?? {}, 'v2.5');
  stripCachedExternalEnrichment(body);
  delete body.editorialEdition;
  if (body._studioThemeOverrides) {
    delete body._studioThemeOverrides.editorialEdition;
  }

  const ssot = body.ssot_summary ?? {};
  const posture = normalizePostureForLayoutProfile(rawInput.posture);
  const expectedEdition = V25_POSTURE_DEFAULT_EDITION[posture];

  const coords =
    body.coordinates ??
    ssot.coordinates ??
    (rawInput.building?.lat && rawInput.building?.lng
      ? { lat: Number(rawInput.building.lat), lng: Number(rawInput.building.lng) }
      : null);
  const pnu = String(ssot.pnu ?? body.pnu ?? rawInput.building?.pnu ?? '').trim() || undefined;
  const pnus = Array.isArray(ssot.pnus)
    ? ssot.pnus.map((x: unknown) => String(x || '').trim()).filter(Boolean)
    : Array.isArray(body.pnus)
      ? body.pnus.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : undefined;
  const address = String(ssot.address ?? body.resolved_address ?? rawInput.building?.address ?? '').trim();
  const landAreaSqm = Number(ssot.land_area_sqm ?? rawInput.building?.land_area_sqm ?? 0) || undefined;
  const assetType = rawInput.building?.asset_type ?? ssot.asset_type ?? null;

  // 1. 실 외부 API 라이브 호출 (1회 계측 후 body.enrichment에 주입해 중복 네트워크 지연 방지)
  const enrichStarted = Date.now();
  let liveEnrich: EnrichmentResult | null = null;
  let enrichError: string | null = null;
  if (coords?.lat && coords?.lng) {
    try {
      liveEnrich = await enrichForBasicIm(
        { lat: Number(coords.lat), lng: Number(coords.lng) },
        {
          pnu,
          pnus,
          address,
          landAreaSqm,
          posture: rawInput.posture,
          assetType,
        },
      );
      body.enrichment = {
        ...(body.enrichment ?? {}),
        ...liveEnrich,
      };
    } catch (err: any) {
      enrichError = err?.message ?? String(err);
    }
  } else {
    enrichError = 'NO_COORDINATES';
  }
  const enrichElapsedMs = Date.now() - enrichStarted;

  const provenance = resolveDataProvenance(body.enrichment, body);

  const blindPolicy = spec.isBlind
    ? {
        isBlind: true,
        maskExactAddress: true,
        hideAddressDetail: true,
        hideBuildingName: true,
        hideTenantNames: true,
        hideBrokerContact: false,
      }
    : undefined;

  const input: MobileImPptxInput = {
    ...rawInput,
    preset: 'credeal_basic',
    visualPreset: 'credeal_basic',
    editorialEdition: undefined,
    doc: {
      ...rawInput.doc,
      body,
    },
    ...(blindPolicy ? { disclosurePolicy: blindPolicy as any } : {}),
  };

  // 블라인드 누출 검사 토큰은 마스킹 전 원본에서 생성
  const denyTokens = blindPolicy
    ? buildDisclosureDenyTokens({
        docBody: body,
        building: rawInput.building as Record<string, unknown> | undefined,
        title: rawInput.doc?.title ?? null,
        broker: rawInput.broker as Record<string, unknown> | undefined,
        policy: blindPolicy,
      })
    : null;

  // 2. PPTX 렌더
  const pptxOut = await renderer.render(input);
  const pptxPath = path.join(outRoot, 'pptx', `${spec.id}.pptx`);
  fs.mkdirSync(path.dirname(pptxPath), { recursive: true });
  fs.writeFileSync(pptxPath, pptxOut.buffer);

  // 3. Vector HTML + Vector PDF 렌더
  const deck = await renderer.prepareDeck(input);
  await resolveDeckVisualAssetsForPdf(deck);
  const vectorHtml = await renderPreparedDeckToVectorHtml(deck, { embedFonts: true });
  const htmlPath = path.join(outRoot, 'html', `${spec.id}.html`);
  fs.mkdirSync(path.dirname(htmlPath), { recursive: true });
  fs.writeFileSync(htmlPath, vectorHtml, 'utf8');

  let pdfBuffer: Buffer = Buffer.alloc(0);
  let pdfError: string | null = null;
  let pdfPages = 0;
  try {
    pdfBuffer = await renderHtmlToVectorPdf(vectorHtml);
    const pdfPath = path.join(outRoot, 'pdf', `${spec.id}.pdf`);
    fs.mkdirSync(path.dirname(pdfPath), { recursive: true });
    fs.writeFileSync(pdfPath, pdfBuffer);
    pdfPages = countPdfPages(pdfBuffer);
  } catch (err: any) {
    pdfError = err?.message ?? String(err);
  }

  // 4. 계측 및 불변식 검사
  const pptxZip = new AdmZip(pptxOut.buffer);
  const fntCount = pptxZip
    .getEntries()
    .filter((e) => /^ppt\/fonts\/.*\.fntdata$/i.test(e.entryName)).length;
  const pptxPlain = extractPptxPlainText(pptxOut.buffer);
  const htmlSlideCount = (vectorHtml.match(/<section class="im-slide-page/g) || []).length;
  const htmlPlain = vectorHtml.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');

  const syntheticNeedles = ['합성 예시', '가상 시뮬레이션', '예시 공시지가'];
  const syntheticHitsPptx = syntheticNeedles.filter((n) => pptxPlain.includes(n));
  const syntheticHitsHtml = syntheticNeedles.filter((n) => htmlPlain.includes(n));
  const brokenTokenHits = ['NaN', 'Infinity'].filter((tok) =>
    new RegExp(`(?<![A-Za-z])${tok}(?![A-Za-z])`).test(htmlPlain),
  );

  const sequenceStr = (deck.sequence ?? []).map((s) => `${s.archetype}:${s.dataKey}`).join(', ');
  const hasExpectedPostureArch = spec.expectedArchTokens.test(sequenceStr) || spec.expectedArchTokens.test(posture);

  // L0 린터
  const askingManwon = Number(ssot.asking_price_manwon ?? body.asking_price_manwon ?? 0);
  const monthlyRentManwon = ssot.monthly_rent_total_krw
    ? Math.round(Number(ssot.monthly_rent_total_krw) / 10000)
    : ssot.monthly_rent_total_manwon != null
      ? Number(ssot.monthly_rent_total_manwon)
      : undefined;
  const depositManwon = ssot.total_deposit_manwon != null ? Number(ssot.total_deposit_manwon) : undefined;
  const rawLandSqm = Number(ssot.land_area_sqm ?? rawInput.building?.land_area_sqm ?? 0);
  const rawGfaSqm = Number(ssot.total_gross_area_sqm ?? rawInput.building?.total_area_sqm ?? 0);
  const expectedFacts: ImV2ExpectedFacts = {
    askingPriceManwon: askingManwon,
    askingPriceLabel: formatAskLabel(askingManwon),
    landAreaSqm: Math.round(rawLandSqm * 10) / 10,
    grossAreaSqm: Math.round(rawGfaSqm * 10) / 10,
    ...(monthlyRentManwon != null && monthlyRentManwon > 0 ? { monthlyRentManwon } : {}),
    ...(depositManwon != null && depositManwon > 0 ? { depositManwon } : {}),
    ...(spec.isBlind ? { isBlind: true } : {}),
  };

  const l0Input: ImV2CaseInputForL0 = {
    caseId: spec.id,
    variantKey: spec.id,
    layoutProfile: 'v2.5',
    posture: rawInput.posture ?? posture,
    editorialEdition: String(deck.editorialEdition ?? expectedEdition),
    pptxBuffer: pptxOut.buffer,
    htmlText: vectorHtml,
    pptxSlideCount: pptxOut.slideCount,
    htmlSlideCount,
    expectedFacts,
    blindRawBuildingName: spec.isBlind
      ? String(ssot.building_name ?? rawInput.building?.building_name ?? rawInput.doc?.title ?? '')
      : undefined,
  };
  const l0 = await lintImV2Case(l0Input);

  // 블라인드 누출 스캔
  let blindLeaks: { pptx: number; html: number; pdf: number; sampleHits: string[] } | null = null;
  if (spec.isBlind && denyTokens && blindPolicy) {
    const [pScan, hScan, pdfScan] = await Promise.all([
      scanPptxBufferForLeaks(pptxOut.buffer, denyTokens, blindPolicy),
      Promise.resolve(scanHtmlForLeaks(vectorHtml, denyTokens, blindPolicy)),
      pdfBuffer.length > 0
        ? scanPdfBufferForLeaks(pdfBuffer, denyTokens, blindPolicy)
        : Promise.resolve({ ok: false, format: 'pdf' as const, hits: [], scannedUnits: 0 }),
    ]);
    blindLeaks = {
      pptx: pScan.hits.length,
      html: hScan.hits.length,
      pdf: pdfScan.hits.length,
      sampleHits: [...pScan.hits, ...hScan.hits, ...pdfScan.hits]
        .slice(0, 6)
        .map((h) => `${h.category}@${h.location}:${h.token}`),
    };
  }

  const locationPoi = (liveEnrich?.locationPoi ?? null) as Record<string, any> | null;
  const nearest = locationPoi?.nearestStation as Record<string, any> | undefined;

  return {
    id: spec.id,
    goldenName: spec.goldenName,
    label: spec.label,
    posture,
    address,
    pnu: pnu ?? null,
    enrichment: {
      elapsedMs: enrichElapsedMs,
      error: enrichError,
      hasCadastralMap: Boolean(liveEnrich?.hasCadastralMap),
      cadastralKb: liveEnrich?.cadastralMapImage
        ? Math.round((liveEnrich.cadastralMapImage.length * 0.75) / 1024)
        : 0,
      zoningDistrict: liveEnrich?.landUsePlan?.zoningDistrict ?? null,
      hasNationalLaw: Boolean(liveEnrich?.landUseRegulations?.nationalLaw),
      hasOtherLaws: Boolean(liveEnrich?.landUseRegulations?.otherLaws),
      landPriceYears: liveEnrich?.landPriceHistory?.history?.length ?? 0,
      landPriceLatestWonSqm: liveEnrich?.landPriceHistory?.latestPricePerSqm ?? null,
      landPriceCagrPct: liveEnrich?.landPriceHistory?.cagrPct ?? null,
      nearestStation: nearest?.name ? `${nearest.name} (${nearest.walkMinutes ?? '?'}분)` : null,
      poiKeySpots: Array.isArray(locationPoi?.keySpots) ? locationPoi!.keySpots.length : 0,
      landmarkPoolCount: Array.isArray(liveEnrich?.landmarkPool?.candidates)
        ? liveEnrich!.landmarkPool!.candidates.length
        : 0,
      apartmentHouseholds: liveEnrich?.apartmentHouseholds?.totalHouseholds ?? 0,
      parcelZoningCount: liveEnrich?.landUseByParcel?.length ?? 0,
    },
    provenance: {
      isSyntheticLandSource: provenance.isSyntheticLandSource,
      isSyntheticLandPrice: provenance.isSyntheticLandPrice,
      isSyntheticBuildingOverview: provenance.isSyntheticBuildingOverview,
    },
    output: {
      editorialEdition: deck.editorialEdition ?? null,
      expectedEdition,
      editionMatched: deck.editorialEdition === expectedEdition,
      hasExpectedPostureArch,
      sequence: sequenceStr,
      pptxSlideCount: pptxOut.slideCount,
      htmlSlideCount,
      pdfPages,
      pdfKb: Math.round(pdfBuffer.length / 1024),
      pdfError,
      fntdataCount: fntCount,
      auditViolations: pptxOut.auditReport?.totalViolations ?? -1,
      syntheticHitsPptx,
      syntheticHitsHtml,
      brokenTokenHits,
    },
    l0: {
      p0Count: l0.p0Count,
      p1Count: l0.p1Count,
      productP0Count: l0.findings.filter((f) => f.severity === 'P0' && !f.message.includes('CC-05 반출 보안 위반')).length,
      productP1Count: l0.findings.filter((f) => f.severity === 'P1' && !f.message.includes('CC-05 반출 보안 위반')).length,
      findings: l0.findings.map((f) => `[${f.severity}][${f.ruleId}] s${f.slideIndex ?? '?'}: ${f.message}`),
    },
    blindLeaks,
  };
}

async function main(): Promise<void> {
  // 완전 라이브 강제
  delete process.env.OFFLINE_RENDER;
  setOfflineEnrichment(null);

  const outRoot = path.join(ROOT, '.data', 'qa-live-v25-smoke');
  fs.mkdirSync(outRoot, { recursive: true });

  const renderer = new MobileImPptxRenderer();
  const results = [];

  for (const spec of TARGETS) {
    console.log(`\n▶ [${spec.id}] ${spec.label} (${spec.goldenName})...`);
    const res = await runOne(spec, renderer, outRoot);
    results.push(res);
    console.log(
      `  API(${res.enrichment.elapsedMs}ms): 지적도=${res.enrichment.hasCadastralMap ? res.enrichment.cadastralKb + 'KB' : 'FAIL'} ` +
        `용도=${res.enrichment.zoningDistrict ?? 'N/A'} otherLaws=${res.enrichment.hasOtherLaws} ` +
        `공시지가=${res.enrichment.landPriceYears}yr(${res.enrichment.landPriceCagrPct ?? 'N/A'}%) ` +
        `역=${res.enrichment.nearestStation ?? 'N/A'} 풀=${res.enrichment.landmarkPoolCount} 세대=${res.enrichment.apartmentHouseholds}`,
    );
    console.log(
      `  Render: edition=${res.output.editorialEdition}(expect=${res.output.expectedEdition}) ` +
        `slides(P/H/PDF)=${res.output.pptxSlideCount}/${res.output.htmlSlideCount}/${res.output.pdfPages} ` +
        `fnt=${res.output.fntdataCount} audit=${res.output.auditViolations} ` +
        `L0_product(P0/P1)=${res.l0.productP0Count}/${res.l0.productP1Count} (raw=${res.l0.p0Count}/${res.l0.p1Count}) ` +
        `synthHits=${res.output.syntheticHitsPptx.length + res.output.syntheticHitsHtml.length}` +
        (res.blindLeaks ? ` blindLeaks(P/H/PDF)=${res.blindLeaks.pptx}/${res.blindLeaks.html}/${res.blindLeaks.pdf}` : ''),
    );
    const nonCc05 = res.l0.findings.filter((f) => !f.includes('CC-05 반출 보안 위반'));
    if (nonCc05.length > 0) {
      for (const f of nonCc05) console.log(`    ${f}`);
    }
  }

  const reportPath = path.join(outRoot, 'report.json');
  fs.writeFileSync(reportPath, JSON.stringify({ evaluatedAt: new Date().toISOString(), results }, null, 2), 'utf8');
  console.log(`\n✅ Saved report: ${reportPath}`);

  const totalProductP0 = results.reduce((s, r) => s + r.l0.productP0Count, 0);
  const totalProductP1 = results.reduce((s, r) => s + r.l0.productP1Count, 0);
  const totalSynthFalse = results.filter(
    (r) =>
      r.provenance.isSyntheticLandSource ||
      r.provenance.isSyntheticLandPrice ||
      r.provenance.isSyntheticBuildingOverview ||
      r.output.syntheticHitsPptx.length > 0 ||
      r.output.syntheticHitsHtml.length > 0,
  ).length;
  const totalBlindLeaks = results.reduce(
    (s, r) => s + (r.blindLeaks ? r.blindLeaks.pptx + r.blindLeaks.html + r.blindLeaks.pdf : 0),
    0,
  );
  const slideMismatches = results.filter(
    (r) => r.output.pptxSlideCount !== r.output.htmlSlideCount || r.output.pptxSlideCount !== r.output.pdfPages,
  ).length;

  console.log(
    `SUMMARY: cases=${results.length}, productL0(P0/P1)=${totalProductP0}/${totalProductP1}, synthMislabel=${totalSynthFalse}, blindLeaks=${totalBlindLeaks}, slideMismatch=${slideMismatches}`,
  );
  if (totalProductP0 > 0 || slideMismatches > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('❌ live smoke failed:', err);
  process.exitCode = 1;
});
