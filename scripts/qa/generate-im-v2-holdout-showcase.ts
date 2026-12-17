/**
 * @file scripts/qa/generate-im-v2-holdout-showcase.ts
 * @description Stage 1 IM v2 Cold Holdout 8종 × Dual-Channel (.pptx + Vector .html) 오프라인 생성기 (`npm run qa:im-v2:generate`).
 *
 * 특징:
 *  - 기본 오프라인 결정론 모드 (`--live-llm` 옵션 전달 시에만 LLM 보조 문구 테스트 허용; 기본 키 불필요).
 *  - `MobileImPptxRenderer` + `canonicalizePptxZipTimestamps` (`.fntdata` 네이티브 폰트 임베딩) + `renderPreparedDeckToVectorHtml` (`.woff2`) 단일 SSOT 실행.
 *  - `.data/qa-im-v2/im-v2-dataset.json`에 전수 산출물·텍스트·폰트·SHA-256 메타데이터 저장.
 */

import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import AdmZip from 'adm-zip';
import sharp from 'sharp';
import * as dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import { MobileImPptxRenderer, resolveDeckVisualAssetsForPdf } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { renderPreparedDeckToVectorHtml } from '@/domain/building/mobile-im/pdf/basic-im-vector-html';
import { setOfflineEnrichment } from '@/domain/building/mobile-im/pptx/basic-im-enrichment';
import { withLayoutProfile } from '@/domain/building/mobile-im/pptx/basic-im-layout-profile';
import type { EditorialEditionId } from '@/domain/building/mobile-im/pptx/pptx-theme';
import { auditImCopyLexicon, sanitizeImCopyLexicon } from '@/domain/building/mobile-im/im-copy-lexicon-ssot';
import { buildSummaryHighlights, extractSummaryFacts } from '@/domain/building/mobile-im/pptx/summary-highlights';
import { buildNarrativeUserPrompt } from '@/domain/building/mobile-im/narrative-prompt';
import {
  ALL_EDITORIAL_EDITIONS,
  buildSyntheticMobileImInput,
  IM_V2_COLD_HOLDOUT_SEEDS,
  type ImV2ExpectedFacts,
  type ImV2HoldoutCaseSpec,
} from '@/lib/qa/im-v2-cold-holdout-seeds';
import { installOfflineGuard, extractSlideTexts, resetOfflineGuardLog } from '../golden-snapshot/lib';

export interface ImV2GeneratedCaseRecord {
  caseId: string;
  variantKey: string;
  posture: string;
  layoutProfile?: 'v2.0' | 'v2.5';
  editorialEdition: EditorialEditionId;
  titleKo: string;
  notes: string;
  pptxPath: string;
  htmlPath: string;
  pptxSha256: string;
  pptxSizeBytes: number;
  pptxSlideCount: number;
  htmlSlideCount: number;
  htmlSha256?: string;
  slideDataKeys?: string[];
  embeddedFontFamilies: string[];
  pptxSlideTexts: string[];
  htmlSlideTexts: string[];
  htmlHasFallbackSlide: boolean;
  htmlEmbeddedFonts: string[];
  warnings: string[];
  expectedFacts: ImV2ExpectedFacts;
  channelCopySamples?: {
    summaryLead: string;
    summaryPoints: string[];
    narrativePromptExcerpt: string;
    studioThreeTones: Record<'conservative' | 'balanced' | 'aggressive', string>;
  };
}

export interface ImV2ShowcaseDataset {
  schemaVersion: 'cre-im-v2-dataset/1.0';
  layoutProfile?: 'v2.0' | 'v2.5';
  generatedAt: string;
  mode: 'offline-deterministic' | 'live-llm';
  cases: ImV2GeneratedCaseRecord[];
  editionVariants: ImV2GeneratedCaseRecord[];
}

async function createSyntheticArchPhotos(): Promise<{ exteriorDataUri: string; interiorDataUri: string }> {
  // Rule 63: Sharp SVG MUST NOT contain CJK or text elements — geometric architectural panels only
  const extSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1E3A5F"/><stop offset="100%" stop-color="#64748B"/>
      </linearGradient>
    </defs>
    <rect width="1200" height="800" fill="url(#sky)"/>
    <rect x="260" y="110" width="680" height="630" fill="#E2E8F0" stroke="#1E293B" stroke-width="6"/>
    <rect x="300" y="150" width="600" height="85" fill="#1E3A5F"/>
    <rect x="300" y="255" width="600" height="85" fill="#1E3A5F"/>
    <rect x="300" y="360" width="600" height="85" fill="#1E3A5F"/>
    <rect x="300" y="465" width="600" height="85" fill="#1E3A5F"/>
    <rect x="300" y="575" width="600" height="145" fill="#334155"/>
    <rect x="520" y="615" width="160" height="105" fill="#B8860B"/>
    <rect x="0" y="740" width="1200" height="60" fill="#0F172A"/>
  </svg>`;
  const intSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
    <rect width="1200" height="800" fill="#F8FAFC"/>
    <rect x="60" y="60" width="1080" height="500" fill="#E2E8F0"/>
    <rect x="120" y="110" width="960" height="360" fill="#CBD5E1"/>
    <rect x="0" y="560" width="1200" height="240" fill="#CBD5E1"/>
    <rect x="220" y="440" width="760" height="80" fill="#132A3A"/>
    <rect x="260" y="455" width="680" height="12" fill="#B8860B"/>
  </svg>`;

  const [extBuf, intBuf] = await Promise.all([
    sharp(Buffer.from(extSvg)).png().toBuffer(),
    sharp(Buffer.from(intSvg)).png().toBuffer(),
  ]);
  return {
    exteriorDataUri: `data:image/png;base64,${extBuf.toString('base64')}`,
    interiorDataUri: `data:image/png;base64,${intBuf.toString('base64')}`,
  };
}

function extractHtmlSlidesInfo(html: string): {
  slideTexts: string[];
  hasFallbackSlide: boolean;
  embeddedFonts: string[];
} {
  const sections = html.match(/<section\b[^>]*class="im-slide-page[\s\S]*?<\/section>/g) ?? [];
  const slideTexts = sections.map((sec) =>
    sec
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  const hasFallbackSlide = /class="(?:gen-blocks|gen-prose)"/.test(html);
  const embeddedFonts: string[] = [];
  for (const m of html.matchAll(/@font-face\{font-family:'([^']+)'/g)) {
    if (m[1] && !embeddedFonts.includes(m[1])) embeddedFonts.push(m[1]);
  }
  return { slideTexts, hasFallbackSlide, embeddedFonts };
}

function extractEmbeddedPptxFontFamilies(buf: Buffer): string[] {
  const zip = new AdmZip(buf);
  const presXml = zip.readAsText('ppt/presentation.xml');
  const out: string[] = [];
  for (const m of presXml.matchAll(/<p:font\s+typeface="([^"]+)"/g)) {
    if (m[1] && !out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

function buildDeterministicThreeToneSamples(seed: ImV2HoldoutCaseSpec): Record<'conservative' | 'balanced' | 'aggressive', string> {
  const b = seed.buildingMeta;
  const body = seed.buildBody();
  const leases = Array.isArray(body?.floor_leases) ? body.floor_leases : [];
  const activeLeases = leases.filter((l: any) => l && !l.is_vacant && String(l.lease_state ?? '') !== '공실');
  const depManwon = activeLeases.reduce((s: number, l: any) => s + Number(l.deposit_manwon ?? 0), 0);
  const rentManwon = activeLeases.reduce((s: number, l: any) => s + Number(l.rent_manwon ?? 0), 0);
  const netBuyManwon = Math.max(1, Number(b.asking_price_manwon) - depManwon);
  const yieldPct = rentManwon > 0 ? ((rentManwon * 12) / netBuyManwon) * 100 : 0;
  const eok = Math.round(b.asking_price_manwon / 10000).toLocaleString('ko-KR');
  const netBuyEok = (netBuyManwon / 10000).toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  const depEok = (depManwon / 10000).toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  const annEok = ((rentManwon * 12) / 10000).toFixed(2);
  const rentFmt = rentManwon.toLocaleString('ko-KR');
  const landFmt = b.land_area_sqm.toLocaleString('ko-KR');
  const gfaFmt = b.total_area_sqm.toLocaleString('ko-KR');
  const st = (seed.offlineEnrichment as any)?.locationPoi?.nearestStation ?? (seed.offlineEnrichment as any)?.externalPoi?.nearestStation;
  const stLabel = st?.name ? `${st.name}${st.line ? `(${st.line})` : ''} 도보 ${st.walkMinutes}분` : '역세권 도보권';
  return {
    conservative: sanitizeImCopyLexicon(
      `${b.address} 소재 ${b.asset_type} 자산으로, 토지이용계획확인서상 ${b.zoning}이며 건축물대장 기준 대지 ${landFmt}㎡ · 연면적 ${gfaFmt}㎡입니다.`,
    ),
    balanced: sanitizeImCopyLexicon(
      `${b.address}에 위치한 ${b.asset_type} 자산(매매 희망가 ${eok}억 원)으로, 보증금 승계 후 실투입액 ${netBuyEok}억 원 기준 현행 임대수익률은 ${yieldPct.toFixed(2)}%(연 임대료 ${annEok}억 원 · 운영비 차감 전)입니다.`,
    ),
    aggressive: sanitizeImCopyLexicon(
      `${stLabel} 거리·${b.zoning} 자산으로, ${activeLeases.length}개 호실(보증금 ${depEok}억 원·월 ${rentFmt}만 원) 현행 계약을 승계하며 갱신 시 주변 시세 기준 차임 협의를 검토할 수 있습니다(환산보증금 초과 시 차임 증액 5% 상한은 비적용이나, 계약갱신요구권(최초 계약일부터 10년)·대항력은 적용되므로 별도 법률 검토 필요).`,
    ),
  };
}

async function renderOneVariant(
  renderer: MobileImPptxRenderer,
  seed: ImV2HoldoutCaseSpec,
  variantKey: string,
  edition: EditorialEditionId,
  pptxOutDir: string,
  htmlOutDir: string,
  photos: { exteriorDataUri: string; interiorDataUri: string },
  includeCopySamples: boolean,
  layoutProfile: 'v2.0' | 'v2.5',
): Promise<ImV2GeneratedCaseRecord> {
  resetOfflineGuardLog();
  setOfflineEnrichment(seed.offlineEnrichment ?? null);
  const input = buildSyntheticMobileImInput(seed, {
    editionOverride: edition,
    syntheticPhotosDataUris: photos,
    layoutProfile,
  });

  const deck = await renderer.prepareDeck(input);
  const pptxOut = await renderer.renderPreparedDeck(deck);
  await resolveDeckVisualAssetsForPdf(deck);
  const html = await renderPreparedDeckToVectorHtml(deck, { embedFonts: true });
  const slideDataKeys = deck.sequence.map((s) => s.dataKey);

  const pptxPath = path.join(pptxOutDir, `${variantKey}.pptx`);
  const htmlPath = path.join(htmlOutDir, `${variantKey}.html`);
  fs.writeFileSync(pptxPath, pptxOut.buffer);
  fs.writeFileSync(htmlPath, html, 'utf8');

  const pptxSha256 = crypto.createHash('sha256').update(pptxOut.buffer).digest('hex');
  const htmlSha256 = crypto.createHash('sha256').update(html, 'utf8').digest('hex');
  const pptxSlideTexts = extractSlideTexts(pptxOut.buffer);
  const htmlInfo = extractHtmlSlidesInfo(html);
  const embeddedFontFamilies = extractEmbeddedPptxFontFamilies(pptxOut.buffer);

  let channelCopySamples: ImV2GeneratedCaseRecord['channelCopySamples'];
  if (includeCopySamples) {
    const body = seed.buildBody();
    const facts = extractSummaryFacts({
      posture: seed.posture,
      body: withLayoutProfile(body, layoutProfile),
      building: seed.buildingMeta,
      enrichment: seed.offlineEnrichment as any,
    });
    const sh = buildSummaryHighlights(facts);
    const navPrompt = buildNarrativeUserPrompt(
      'investment_thesis',
      seed.buildingMeta as any,
      (seed.offlineEnrichment ?? null) as any,
      { floor_leases: body.floor_leases ?? [] } as any,
    );
    const threeTones = buildDeterministicThreeToneSamples(seed);
    channelCopySamples = {
      summaryLead: sh.lead,
      summaryPoints: sh.points,
      narrativePromptExcerpt: navPrompt.slice(0, 600),
      studioThreeTones: threeTones,
    };
    for (const [tone, txt] of Object.entries(threeTones)) {
      const lex = auditImCopyLexicon(txt);
      if (!lex.ok) {
        throw new Error(`[generate] ${variantKey} (${tone}) copy lexicon violation: ${JSON.stringify(lex.hits)}`);
      }
    }
  }

  return {
    caseId: seed.caseId,
    variantKey,
    posture: seed.posture,
    layoutProfile,
    editorialEdition: edition,
    titleKo: seed.titleKo,
    notes: seed.notes,
    pptxPath: path.relative(process.cwd(), pptxPath).replace(/\\/g, '/'),
    htmlPath: path.relative(process.cwd(), htmlPath).replace(/\\/g, '/'),
    pptxSha256,
    htmlSha256,
    pptxSizeBytes: pptxOut.fileSizeBytes,
    pptxSlideCount: pptxOut.slideCount,
    htmlSlideCount: htmlInfo.slideTexts.length,
    slideDataKeys,
    embeddedFontFamilies,
    pptxSlideTexts,
    htmlSlideTexts: htmlInfo.slideTexts,
    htmlHasFallbackSlide: htmlInfo.hasFallbackSlide,
    htmlEmbeddedFonts: htmlInfo.embeddedFonts,
    warnings: pptxOut.warnings,
    expectedFacts: seed.expectedFacts,
    ...(channelCopySamples ? { channelCopySamples } : {}),
  };
}

async function main(): Promise<void> {
  const isLiveLlm = process.argv.includes('--live-llm');
  const isV25 = process.argv.includes('--v25') || process.argv.includes('--profile=v2.5');
  const layoutProfile: 'v2.0' | 'v2.5' = isV25 ? 'v2.5' : 'v2.0';
  const rootDir = process.cwd();
  const baseDir = path.join(rootDir, '.data', isV25 ? 'qa-im-v25' : 'qa-im-v2');
  const pptxDir = path.join(baseDir, 'pptx');
  const htmlDir = path.join(baseDir, 'html');
  const editionsPptxDir = path.join(baseDir, 'editions', 'pptx');
  const editionsHtmlDir = path.join(baseDir, 'editions', 'html');

  for (const d of [pptxDir, htmlDir, editionsPptxDir, editionsHtmlDir]) {
    fs.mkdirSync(d, { recursive: true });
  }

  const startedAt = Date.now();
  await installOfflineGuard();
  const photos = await createSyntheticArchPhotos();
  const renderer = new MobileImPptxRenderer();

  const cases: ImV2GeneratedCaseRecord[] = [];
  const editionVariants: ImV2GeneratedCaseRecord[] = [];

  for (const seed of IM_V2_COLD_HOLDOUT_SEEDS) {
    console.log(`[IM-${isV25 ? 'V25' : 'V2'} Generate] ${seed.caseId} (${seed.posture} / ${seed.editorialEdition})...`);
    const rec = await renderOneVariant(
      renderer,
      seed,
      seed.caseId,
      seed.editorialEdition,
      pptxDir,
      htmlDir,
      photos,
      seed.caseId === 'IM-LIVE-01',
      layoutProfile,
    );
    cases.push(rec);
    console.log(
      `  -> PPTX=${rec.pptxSlideCount}p (${(rec.pptxSizeBytes / 1024).toFixed(0)}KB, fonts=${rec.embeddedFontFamilies.join('+')}) | HTML=${rec.htmlSlideCount}p`,
    );

    if (seed.showcaseAllSixEditions) {
      for (const ed of ALL_EDITORIAL_EDITIONS) {
        const vKey = `${seed.caseId}__${ed}`;
        const vRec = await renderOneVariant(renderer, seed, vKey, ed, editionsPptxDir, editionsHtmlDir, photos, false, layoutProfile);
        editionVariants.push(vRec);
      }
      console.log(`  -> 6 Editorial Edition variants rendered for ${seed.caseId}`);
    }
  }

  const dataset: ImV2ShowcaseDataset = {
    schemaVersion: 'cre-im-v2-dataset/1.0',
    layoutProfile,
    generatedAt: new Date().toISOString(),
    mode: isLiveLlm ? 'live-llm' : 'offline-deterministic',
    cases,
    editionVariants,
  };

  const outJson = path.join(baseDir, 'im-v2-dataset.json');
  fs.writeFileSync(outJson, JSON.stringify(dataset, null, 2), 'utf8');
  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`\n✅ Saved ${outJson} (${cases.length} cases + ${editionVariants.length} edition variants, elapsed=${elapsedSec}s)`);
}

main().catch((err) => {
  console.error('❌ generate-im-v2-holdout-showcase failed:', err);
  process.exit(1);
});
