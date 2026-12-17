import { describe, it, expect } from 'vitest';
import AdmZip from 'adm-zip';
import { MobileImPptxRenderer, resolveDeckVisualAssetsForPdf } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { renderPreparedDeckToVectorHtml } from '@/domain/building/mobile-im/pdf/basic-im-vector-html';
import { setOfflineEnrichment } from '@/domain/building/mobile-im/pptx/basic-im-enrichment';
import {
  buildSyntheticMobileImInput,
  IM_V2_COLD_HOLDOUT_SEEDS,
} from '@/lib/qa/im-v2-cold-holdout-seeds';
import {
  lintImV2Case,
  type ImV2CaseInputForL0,
} from '@/lib/qa/im-coevolution-l0-linter';

async function buildCleanSampleL0Input(): Promise<ImV2CaseInputForL0> {
  const prevOffline = process.env.OFFLINE_RENDER;
  process.env.OFFLINE_RENDER = '1';
  const seed = IM_V2_COLD_HOLDOUT_SEEDS[0];
  setOfflineEnrichment(seed.offlineEnrichment ?? null);
  try {
    const input = buildSyntheticMobileImInput(seed);
    const renderer = new MobileImPptxRenderer();
    const pptxOut = await renderer.render(input);
    const deck = await renderer.prepareDeck(input);
    await resolveDeckVisualAssetsForPdf(deck);
    const htmlText = await renderPreparedDeckToVectorHtml(deck, { embedFonts: true });
    return {
      caseId: seed.caseId,
      variantKey: seed.caseId,
      posture: seed.posture,
      editorialEdition: seed.editorialEdition,
      pptxBuffer: pptxOut.buffer,
      htmlText,
      expectedFacts: seed.expectedFacts,
    };
  } finally {
    setOfflineEnrichment(null);
    if (prevOffline === undefined) delete process.env.OFFLINE_RENDER;
    else process.env.OFFLINE_RENDER = prevOffline;
  }
}

describe('IM Co-Evolution v2 Layer 0 Linter + Mutants', () => {
  it('passes clean synthetic dual-channel IM deck with P0=0', async () => {
    const clean = await buildCleanSampleL0Input();
    const report = await lintImV2Case(clean);
    expect(report.p0Count).toBe(0);
    expect(report.metrics.fntdataCount).toBeGreaterThanOrEqual(2);
    expect(report.metrics.embeddedFontFamilies).toContain('Pretendard');
  });

  it('catches Mutant A (missing .fntdata & embeddedFontLst) as L0-IM-01 P0', async () => {
    const clean = await buildCleanSampleL0Input();
    const zip = new AdmZip(clean.pptxBuffer);
    for (const entry of zip.getEntries()) {
      if (entry.entryName.startsWith('ppt/fonts/')) {
        zip.deleteFile(entry.entryName);
      }
    }
    const presXml = zip.readAsText('ppt/presentation.xml').replace(/<p:embeddedFontLst>[\s\S]*?<\/p:embeddedFontLst>/, '');
    zip.updateFile('ppt/presentation.xml', Buffer.from(presXml, 'utf8'));

    const report = await lintImV2Case({ ...clean, pptxBuffer: zip.toBuffer() });
    expect(report.findings.some((f) => f.ruleId === 'L0-IM-01' && f.severity === 'P0')).toBe(true);
  });

  it('catches Mutant B (banned persona & guarantee lexicon phrase) as L0-IM-03 P0', async () => {
    const clean = await buildCleanSampleL0Input();
    const mutatedHtml = clean.htmlText.replaceAll('투자설명서', '60대 자산가 수익 보장 투자설명서');
    const report = await lintImV2Case({ ...clean, htmlText: mutatedHtml });
    expect(report.findings.some((f) => f.ruleId === 'L0-IM-03' && f.severity === 'P0')).toBe(true);
  });

  it('catches Mutant C (HTML generic fallback & slide count mismatch) as L0-IM-05 P0', async () => {
    const clean = await buildCleanSampleL0Input();
    const mutatedHtml = clean.htmlText
      .replace('</body>', '<div class="gen-blocks">fallback</div></body>')
      .replace(/<\/section>\s*<\/body>/, '</body>');
    const report = await lintImV2Case({
      ...clean,
      htmlText: mutatedHtml,
      htmlSlideCount: (clean.htmlSlideCount ?? 9) + 1,
    });
    expect(report.findings.some((f) => f.ruleId === 'L0-IM-05' && f.severity === 'P0')).toBe(true);
  });

  it('catches Mutant D (real golden property needle & PII egress leak) as L0-IM-07 P0', async () => {
    const clean = await buildCleanSampleL0Input();
    const mutatedHtml = clean.htmlText.replaceAll('투자설명서', '웰빙프라자 010-1234-5678 투자설명서');
    const report = await lintImV2Case({ ...clean, htmlText: mutatedHtml });
    expect(report.findings.some((f) => f.ruleId === 'L0-IM-07' && f.severity === 'P0')).toBe(true);
  });

  it('catches Mutant E (0만원 annual rent mismatch & 즉시 명도 on leased asset) as L0-IM-04 P0', async () => {
    const clean = await buildCleanSampleL0Input();
    const mutatedHtml = clean.htmlText.replaceAll('투자설명서', '투자설명서 연간 임대수입 0만원 전 층 즉시 명도');
    const report = await lintImV2Case({ ...clean, htmlText: mutatedHtml });
    expect(
      report.findings.filter((f) => f.ruleId === 'L0-IM-04' && f.severity === 'P0').length
    ).toBeGreaterThanOrEqual(2);
  });

  it('catches Mutant F (전면m, 등록번호 중복, 공실으로) as L0-IM-03 P0', async () => {
    const clean = await buildCleanSampleL0Input();
    const mutatedHtml = clean.htmlText.replaceAll('투자설명서', '투자설명서 전면m 도로 등록번호 등록번호 [비공개] 공실으로');
    const report = await lintImV2Case({ ...clean, htmlText: mutatedHtml });
    expect(
      report.findings.filter((f) => f.ruleId === 'L0-IM-03' && f.severity === 'P0').length
    ).toBeGreaterThanOrEqual(3);
  });

  it('catches Mutant G (real Seoul district fallback 용산구) as L0-IM-07 P0', async () => {
    const clean = await buildCleanSampleL0Input();
    const mutatedHtml = clean.htmlText.replaceAll('투자설명서', '투자설명서 용산구 지가 연 +3.98%');
    const report = await lintImV2Case({ ...clean, htmlText: mutatedHtml });
    expect(report.findings.some((f) => f.ruleId === 'L0-IM-07' && f.severity === 'P0')).toBe(true);
  });

  it('catches Mutant H (spaced Hangul tracking & cross-slide walking-minute mismatch) as P0', async () => {
    const clean = await buildCleanSampleL0Input();
    const mutatedHtml = clean.htmlText.replaceAll(
      '투자설명서',
      '투 자 심 의 자 료 가상중앙역(2호선) 도보 4분 가상중앙역 도보 5분',
    );
    const report = await lintImV2Case({ ...clean, htmlText: mutatedHtml });
    expect(report.findings.some((f) => f.ruleId === 'L0-IM-03' && f.severity === 'P0')).toBe(true);
    expect(report.findings.some((f) => f.ruleId === 'L0-IM-04' && f.severity === 'P0')).toBe(true);
  });

  it('catches Mutant I (blind 2-unit tenant share leak & Inter+Hangul font run) as P0', async () => {
    const clean = await buildCleanSampleL0Input();
    const mutatedHtml = clean.htmlText.replaceAll(
      '투자설명서',
      '투자설명서 합계 2개 호실 상위 1개 임차 비중 56.4% 업종별 임대료 구성 근린생활시설 56.4% (1건)',
    );
    const zip = new AdmZip(clean.pptxBuffer);
    const s1Xml = zip.readAsText('ppt/slides/slide1.xml').replace(
      /<\/p:spTree>/,
      `<p:sp><p:txBody><a:p><a:r><a:rPr lang="ko-KR"><a:latin typeface="Inter"/><a:ea typeface="Inter"/></a:rPr><a:t>한글혼입텍스트</a:t></a:r></a:p></p:txBody></p:sp></p:spTree>`,
    );
    zip.updateFile('ppt/slides/slide1.xml', Buffer.from(s1Xml, 'utf8'));

    const report = await lintImV2Case({
      ...clean,
      pptxBuffer: zip.toBuffer(),
      htmlText: mutatedHtml,
      expectedFacts: { ...clean.expectedFacts, isBlind: true },
    });
    expect(report.findings.some((f) => f.ruleId === 'L0-IM-07' && f.severity === 'P0')).toBe(true);
    expect(report.findings.some((f) => f.ruleId === 'L0-IM-01' && f.severity === 'P0')).toBe(true);
  });

  it('catches Mutant J (blind precise pyeong 102.9평 leak without bracket range) as P0', async () => {
    const clean = await buildCleanSampleL0Input();
    const mutatedHtml = clean.htmlText.replaceAll(
      '투자설명서',
      '투자설명서 대지 약 100~106평 (330~350㎡)(102.9평)',
    );
    const report = await lintImV2Case({
      ...clean,
      htmlText: mutatedHtml,
      expectedFacts: { ...clean.expectedFacts, landAreaSqm: 340, isBlind: true },
    });
    expect(report.findings.some((f) => f.ruleId === 'L0-IM-07' && f.severity === 'P0' && f.message.includes('102.9평'))).toBe(true);
  });

  it('catches H-10 synthetic holdout citing live eum/V-World source without 조회 전 on v2.5, while allowing v2.0 or 조회 전', async () => {
    const clean = await buildCleanSampleL0Input();
    const pollutedHtml = clean.htmlText.replaceAll(
      '투자설명서',
      '투자설명서 출처: 토지이음(eum.go.kr) · V-World 공적장부',
    );
    const v25Flagged = await lintImV2Case({
      ...clean,
      layoutProfile: 'v2.5',
      htmlText: pollutedHtml,
    });
    expect(v25Flagged.findings.some((f) => f.ruleId === 'L0-IM-04' && f.message.includes('H-10'))).toBe(true);

    const v20Allowed = await lintImV2Case({
      ...clean,
      layoutProfile: 'v2.0',
      htmlText: pollutedHtml,
    });
    expect(v20Allowed.findings.some((f) => f.message.includes('H-10'))).toBe(false);
  });
});
