/**
 * @file scripts/qa/showcase-22-council-pack.ts
 * @description 22-Deliverable Showroom × 3-Frontier App Multimodal Audit Pack Builder
 *   (`npm run qa:showcase:council-pack`).
 *
 * Emits under `.data/qa-council/showcase-22-pack/`:
 *   1. `contact-sheet-newsletter-6.png` (3×2 mobile 390px grid, incl. NL-M1/M2 charts & NL-M2 21px xlarge)
 *   2. `contact-sheet-dealcard-8.png`   (4×2 mobile 390px True-Blind DealCard + Kakao OG preview grid)
 *   3. `contact-sheet-im-8.png`         (2×4 16:9 Cover + Yield/Land Vector Slide split grid)
 *   4. `showcase-22-evidence-bundle.md` (Full 22-case slot catalog + CC-03 Sample-K/L/M/P blind controls)
 *   5. `prompt-claude.md`, `prompt-chatgpt.md`, `prompt-gemini.md`
 *   6. `HOW_TO_RUN_3_APPS.md`, `showcase-22-grounding.json`, `pack-manifest.json`
 *
 * Passes mandatory `runFinalPackEgressAudit` (`CC-05` Zero-PII / Zero Real-Property Needle Leak).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { execSync } from 'node:child_process';
import * as dotenv from 'dotenv';
import { chromium, type Browser } from '@playwright/test';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import {
  buildGen2Showcase22GroundingCatalog,
  buildShowcase22AppPrompt,
  buildShowcase22EvidenceMarkdown,
  buildShowcase22GroundingCatalog,
  CANONICAL_V3_SHOWCASE_DEALCARD_COPY,
  fictionalizeShowcaseTextForEgress,
  FRONTIER_PROVIDERS,
  runGen2ColdHoldoutPipeline,
  SHOWCASE_FRONTIER_ROLE_MAP,
  type Gen2ColdShowcaseBundle,
  type Showcase22CaseGrounding,
} from '../../src/lib/qa/frontier-council';
import {
  DEALCARD_SHOWCASE_8,
  IM_SHOWCASE_8,
  NEWSLETTER_SHOWCASE_6,
} from '../../src/lib/qa/output-showcase-scenarios';
import { formatPriceRange } from '../../src/lib/deal-card/price-band';
import { parseTsvRentRoll } from '../../src/lib/rent-roll/tsv-parser';
import { getRegionalLandPriceRateSeries } from '../../src/lib/external/rone-api';
import { renderPreparedDeckToVectorHtml } from '../../src/domain/building/mobile-im/pdf/basic-im-vector-html';
import { composeContactSheetPng } from './council-pack/contact-sheet';
import { runFinalPackEgressAudit } from './council-pack/egress';

type ShowcaseGeneration = 'gen1' | 'gen2';

interface ShowcasePackCliArgs {
  skipCapture: boolean;
  injectTestNeedle: string | null;
  generation: ShowcaseGeneration;
}

function parseArgs(argv: string[]): ShowcasePackCliArgs {
  let skipCapture = false;
  let injectTestNeedle: string | null = null;
  let generation: ShowcaseGeneration = 'gen1';
  for (const a of argv) {
    if (a === '--skip-capture') skipCapture = true;
    else if (a === '--gen2' || a === '--gen=2' || a === '--gen=gen2') generation = 'gen2';
    else if (a === '--gen1' || a === '--gen=1' || a === '--gen=gen1') generation = 'gen1';
    else if (a.startsWith('--inject-test-needle=')) {
      injectTestNeedle = a.slice('--inject-test-needle='.length);
    }
  }
  return { skipCapture, injectTestNeedle, generation };
}

function escHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveGitShortSha(): string {
  try {
    return execSync('git rev-parse --short=8 HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'local-v3.1';
  }
}

function buildNewsletterCardHtml(
  entry: Showcase22CaseGrounding,
  gen2Bundle?: Gen2ColdShowcaseBundle,
): string {
  const gen2Nl = gen2Bundle
    ? gen2Bundle.newsletters[entry.caseId as keyof Gen2ColdShowcaseBundle['newsletters']]
    : undefined;
  const nl = gen2Nl ? undefined : NEWSLETTER_SHOWCASE_6.find((n) => n.id === entry.caseId)!;
  const editionType = gen2Nl ? gen2Nl.rawInput.editionType : nl!.editionType;
  const defaultFontScale = gen2Nl ? gen2Nl.rawInput.defaultFontScale : nl!.defaultFontScale;
  const isXlarge = defaultFontScale === 'xlarge';
  const baseFs = isXlarge ? 21 : 15;
  const smallFs = isXlarge ? 18 : 13;
  const titleFs = isXlarge ? 22.5 : 19.5;
  const badgeFs = isXlarge ? 14 : 12;
  const captionFs = isXlarge ? 15.5 : 11.5;

  const getSlot = (suffix: string) =>
    entry.copySlots.find((s) => s.slotId === `${entry.caseId}:${suffix}`)?.fictionalText ?? '';

  const headline = getSlot('headline');
  const briefing = getSlot('briefing');

  const monthlyRegion = gen2Nl ? gen2Nl.rawInput.monthlyRegion : nl!.monthlyRegion;
  const monthlyPair = gen2Nl ? gen2Nl.rawInput.monthlyPair : nl!.monthlyPair;
  const isYbd = monthlyRegion === 'ybd';

  const gen2C1 = gen2Nl?.hydratedMonthlyCharts?.[0];
  const gen2C2 = gen2Nl?.hydratedMonthlyCharts?.[1];

  const txSeries = gen2C1
    ? gen2C1.series.map((pt) => ({ m: pt.label, c: pt.primaryValue }))
    : isYbd
      ? [
          { m: '5월', c: 6 },
          { m: '6월', c: 7 },
          { m: '7월', c: 6 },
          { m: '8월', c: 8 },
          { m: '9월', c: 8 },
          { m: '10월', c: 9 },
        ]
      : [
          { m: '5월', c: 11 },
          { m: '6월', c: 13 },
          { m: '7월', c: 12 },
          { m: '8월', c: 14 },
          { m: '9월', c: 14 },
          { m: '10월', c: 16 },
        ];
  const maxTx = Math.max(1, ...txSeries.map((d) => d.c));
  const totalTx = txSeries.reduce((s, d) => s + d.c, 0);
  const prevTx = txSeries.length >= 2 ? txSeries[txSeries.length - 2].c : txSeries[0]?.c ?? 1;
  const lastTx = txSeries[txSeries.length - 1]?.c ?? 0;
  const momPctNum = ((lastTx - prevTx) / Math.max(1, prevTx)) * 100;
  const momPctText = `${momPctNum >= 0 ? '+' : ''}${momPctNum.toFixed(1)}%`;

  const momDeltaCnt = lastTx - prevTx;
  const momDeltaCntText = `${momDeltaCnt >= 0 ? '+' : ''}${momDeltaCnt}건`;
  const chart1Badge = gen2C1
    ? `전월 대비 ${momDeltaCntText}(${momPctText}) · 6개월 누적 ${totalTx}건`
    : isYbd
      ? '전월 대비 +12.5% · 6개월 누적 44건'
      : '전월 대비 +14.3% · 6개월 누적 80건';
  const chart1RegionLabel = gen2Nl
    ? monthlyRegion === 'ybd'
      ? '영등포·여의도'
      : '종로·중구'
    : isYbd
      ? '영등포·여의도'
      : '강남·서초';
  const svgH = isXlarge ? 110 : 88;
  const svgBaseY = isXlarge ? 78 : 66;
  const svgLabelY = isXlarge ? 101 : 81;
  const svgFs = isXlarge ? 15 : 11;

  const chart1BarsSvg = txSeries
    .map((pt, idx) => {
      const slotW = 324 / Math.max(1, txSeries.length);
      const x = 8 + idx * slotW + 8;
      const barW = 34;
      const barH = Math.max(16, Math.round((pt.c / maxTx) * 44));
      const y = svgBaseY - barH;
      const isLast = idx === txSeries.length - 1;
      const fill = isLast ? '#0F766E' : idx >= 3 ? '#334155' : '#94A3B8';
      return `<g>
        <text x="${x + barW / 2}" y="${y - 5}" text-anchor="middle" font-size="${svgFs}" font-weight="800" fill="${isLast ? '#0F766E' : '#334155'}">${pt.c}건</text>
        <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="4" fill="${fill}"/>
        <text x="${x + barW / 2}" y="${svgLabelY}" text-anchor="middle" font-size="${svgFs}" font-weight="${isLast ? '800' : '600'}" fill="#475569">${pt.m}</text>
      </g>`;
    })
    .join('');

  const bandBarsData =
    gen2C2 && gen2C2.chartType === 'molit_price_band_mix'
      ? (() => {
          const maxBandPct = Math.max(0, ...gen2C2.series.map((s) => s.primaryValue));
          return gen2C2.series.map((s) => ({
            lbl: s.label,
            pct: s.primaryValue,
            rawCnt: s.secondaryValue ?? 0,
            cnt: s.displaySecondary ?? `${s.secondaryValue ?? 0}건`,
            hi: s.primaryValue === maxBandPct,
          }));
        })()
      : [
          { lbl: '50억 미만', pct: 18, rawCnt: 8, cnt: '8건', hi: false },
          { lbl: '50~80억 미만', pct: 20, rawCnt: 9, cnt: '9건', hi: false },
          { lbl: '80~150억 미만', pct: 52, rawCnt: 23, cnt: '23건', hi: true },
          { lbl: '150억 이상', pct: 9, rawCnt: 4, cnt: '4건', hi: false },
        ];
  const bandDenominator = gen2C2 ? Math.max(1, totalTx) : 44;
  const topBandObj = bandBarsData.find((b) => b.hi) ?? bandBarsData[0];

  const latestLoanPct =
    gen2C2 && gen2C2.chartType === 'bok_loan_rate_cap_spread'
      ? (gen2C2.series[gen2C2.series.length - 1]?.primaryValue ?? 4.55)
      : 4.55;
  const refYieldPct =
    gen2C2 && gen2C2.chartType === 'bok_loan_rate_cap_spread'
      ? (gen2C2.referenceLine?.value ?? 4.1)
      : 3.65;
  const loanBarWidthPct = Math.min(100, Math.round((latestLoanPct / 6) * 100));
  const yieldBarWidthPct = Math.min(100, Math.round((refYieldPct / 6) * 100));

  const chart2BodyHtml =
    monthlyPair === 'molit_band'
      ? `<div style="display:flex;flex-direction:column;gap:7px;margin-top:5px;">
          ${bandBarsData
            .map(
              (b) => `<div style="display:grid;grid-template-columns:${isXlarge ? '124px' : '92px'} 1fr ${isXlarge ? '96px' : '70px'};align-items:center;gap:8px;font-size:${isXlarge ? 16 : 12}px;">
                <span style="font-weight:700;color:#334155;white-space:nowrap;">${b.lbl}</span>
                <div style="height:${isXlarge ? 15 : 12}px;background:#E2E8F0;border-radius:999px;overflow:hidden;">
                  <div style="width:${((b.rawCnt / bandDenominator) * 100).toFixed(2)}%;height:100%;background:${b.hi ? '#4F46E5' : '#94A3B8'};border-radius:999px;"></div>
                </div>
                <span style="text-align:right;font-weight:800;color:${b.hi ? '#312E81' : '#334155'};font-variant-numeric:tabular-nums;">${b.pct}%(${b.cnt})</span>
              </div>`,
            )
            .join('')}
          <div style="font-size:${captionFs}px;color:#475569;font-weight:600;line-height:1.45;margin-top:3px;">집계: 2026.05~10 ${chart1RegionLabel} 총 ${bandDenominator}건${gen2C2 ? '' : '(반올림)'} · 출처: 국토교통부 실거래가</div>
        </div>`
      : `<div style="display:flex;flex-direction:column;gap:8px;margin-top:4px;">
          <div style="display:grid;grid-template-columns:126px 1fr 82px;align-items:center;gap:8px;font-size:${smallFs - 1}px;">
            <span style="font-weight:700;color:#334155;white-space:nowrap;">${gen2C2 ? '기업 신규 대출금리' : '기업 신규 대출금리'}</span>
            <div style="height:13px;background:#E2E8F0;border-radius:999px;overflow:hidden;">
              <div style="width:${loanBarWidthPct}%;height:100%;background:#0284C7;border-radius:999px;"></div>
            </div>
            <span style="text-align:right;font-weight:900;color:#0C4A6E;white-space:nowrap;">연 ${latestLoanPct.toFixed(2)}%</span>
          </div>
          <div style="display:grid;grid-template-columns:126px 1fr 82px;align-items:center;gap:8px;font-size:${smallFs - 1}px;">
            <span style="font-weight:700;color:#334155;white-space:nowrap;">${gen2C2 ? '도심 오피스 소득수익률' : '권역 기대 임대수익률'}</span>
            <div style="height:13px;background:#E2E8F0;border-radius:999px;overflow:hidden;">
              <div style="width:${yieldBarWidthPct}%;height:100%;background:#0F766E;border-radius:999px;"></div>
            </div>
            <span style="text-align:right;font-weight:900;color:#115E59;white-space:nowrap;">${gen2C2 ? '연환산' : '연'} ${refYieldPct.toFixed(2)}%</span>
          </div>
          <div style="font-size:${captionFs}px;color:#475569;font-weight:600;line-height:1.45;margin-top:2px;">${
            gen2C2
              ? '출처: 한국은행 ECOS 기업대출(신규, 2026.10) · 한국부동산원 도심 오피스 소득수익률(2026년 3분기 분기치×4 연환산)'
              : '출처: 한국은행 ECOS 예금은행 기업대출금리(신규취급액, 2026.10) · 강남·서초 매물 표본 28건 평균'
          }</div>
        </div>`;

  const monthlyChartsHtml =
    editionType === 'monthly'
      ? `<div style="display:flex;flex-direction:column;gap:10px;margin-bottom:12px;">
          <div style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:14px;padding:13px 14px 16px;">
            <div style="display:flex;flex-direction:column;gap:5px;margin-bottom:6px;">
              <div style="font-size:${smallFs}px;font-weight:800;color:#0F172A;">통계 01 · ${chart1RegionLabel} 통건물 월별 실거래 건수 (6개월)</div>
              <div style="display:inline-flex;align-self:flex-start;background:#F1F5F9;border-radius:8px;padding:3px 9px;font-size:${isXlarge ? 15.5 : 11.5}px;font-weight:800;color:#0F766E;">${chart1Badge}</div>
            </div>
            <svg viewBox="0 0 340 ${svgH}" width="100%" height="${svgH}">
              <line x1="8" y1="${svgBaseY}" x2="332" y2="${svgBaseY}" stroke="#CBD5E1" stroke-width="1.5"/>
              ${chart1BarsSvg}
            </svg>
            <div style="font-size:${captionFs}px;color:#475569;font-weight:600;line-height:1.45;margin-top:3px;">출처: 국토교통부 실거래가 공개시스템 (신고기한 30일 반영 집계)</div>
          </div>
          <div style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:14px;padding:13px 14px 18px;">
            <div style="font-size:${smallFs}px;font-weight:800;color:#0F172A;margin-bottom:4px;">${
              monthlyPair === 'molit_band'
                ? `통계 02 · 금액대별 빌딩 거래 비중 (${topBandObj ? `${topBandObj.lbl} ${topBandObj.pct}%` : '80~150억 미만 52%'})`
                : `통계 02 · ${gen2C2 ? '기업 신규 대출금리 vs 도심 오피스 수익률' : '한국은행 대출금리 vs 기대 임대수익률 비교'}`
            }</div>
            ${chart2BodyHtml}
          </div>
        </div>`
      : '';

  const briefingBullets = briefing
    .split('\n')
    .map((l) => l.replace(/^[•·\-*]\s*/, '').trim())
    .filter(Boolean);

  const dealSectionLabel = gen2Nl
    ? fictionalizeShowcaseTextForEgress(gen2Nl.dealSectionHeader)
    : nl!.id === 'NL-M2'
      ? '추천 매물 · 영등포·마포'
      : nl!.id === 'NL-W1'
        ? '추천 블라인드 매물 · 서울·수도권'
        : '추천 블라인드 매물';

  const renderedDeals: Array<{
    region: string;
    use: string;
    band: string;
    headline: string;
    point1: string;
  }> = gen2Nl
    ? gen2Nl.linkedDeals.map((d) => ({
        region: fictionalizeShowcaseTextForEgress(d.region),
        use: isXlarge ? d.use.replace('근린생활시설', '근생') : d.use,
        band: d.priceBand,
        headline: fictionalizeShowcaseTextForEgress(d.headline),
        point1: fictionalizeShowcaseTextForEgress(d.points[0]),
      }))
    : nl!.dealRefs
        .map((refId) => {
          const spec = CANONICAL_V3_SHOWCASE_DEALCARD_COPY[refId];
          const dc = DEALCARD_SHOWCASE_8.find((d) => d.id === refId);
          if (!spec || !dc) return null;
          const band =
            dc.askingPriceManwon > 0 ? formatPriceRange(dc.askingPriceManwon * 10_000) : '가격 협의';
          return {
            region: fictionalizeShowcaseTextForEgress(spec.region),
            use: isXlarge ? spec.use.replace('근린생활시설', '근생') : spec.use,
            band,
            headline: fictionalizeShowcaseTextForEgress(spec.headline),
            point1: fictionalizeShowcaseTextForEgress(spec.points[0]),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

  const dealCardsHtml =
    renderedDeals.length > 0
      ? `<div style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:14px;padding:11px 12px;margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:8px;">
            <span style="font-size:${smallFs}px;font-weight:900;color:#0F172A;white-space:nowrap;">${dealSectionLabel}</span>
            ${
              renderedDeals.length >= 2
                ? `<span style="flex-shrink:0;font-size:${badgeFs}px;font-weight:800;color:#1E3A8A;background:#DBEAFE;padding:2px 9px;border-radius:999px;">추천 ${renderedDeals.length}건</span>`
                : ''
            }
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${renderedDeals
              .map((d, idx) => {
                const cardIndexPrefix =
                  renderedDeals.length >= 2 ? `${idx + 1}/${renderedDeals.length} · ` : '';
                return `<div style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:10px;padding:10px 12px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;font-size:${isXlarge ? 15.5 : 12}px;">
                    <span style="font-weight:800;color:#334155;white-space:nowrap;">${escHtml(cardIndexPrefix)}${escHtml(d.region)} · ${escHtml(d.use)}</span>
                    <span style="font-weight:900;color:#1D4ED8;flex-shrink:0;">${escHtml(d.band)}</span>
                  </div>
                  <div style="font-size:${isXlarge ? 17.5 : 14.5}px;letter-spacing:-0.02em;font-weight:800;color:#0F172A;margin-bottom:4px;line-height:1.34;">${escHtml(d.headline)}</div>
                  <div style="font-size:${isXlarge ? 16.5 : 12.5}px;color:#475569;margin-bottom:8px;line-height:1.42;">${escHtml(d.point1)}</div>
                  <div style="display:flex;justify-content:flex-end;">
                    <span style="display:inline-flex;align-items:center;justify-content:center;min-height:${isXlarge ? 44 : 30}px;background:#0F172A;color:#FFFFFF;font-size:${isXlarge ? 16 : 12}px;font-weight:800;padding:${isXlarge ? '8px 14px' : '5px 11px'};border-radius:8px;">상세 자료 보기 →</span>
                  </div>
                </div>`;
              })
              .join('')}
          </div>
        </div>`
      : '';

  const issueItems = gen2Nl ? gen2Nl.issues : nl!.unitIssues;

  return `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"/>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Malgun Gothic', 'Pretendard', sans-serif; word-break: keep-all; }
    body { width: 390px; min-height: 1520px; background: #FAF9F5; color: #0F172A; padding: ${isXlarge ? '16px' : '14px'}; font-size: ${baseFs}px; line-height: 1.55; }
  </style></head><body>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="background:#0F172A;color:#FDE047;font-size:${badgeFs}px;font-weight:900;padding:4px 10px;border-radius:999px;">${escHtml(entry.caseId)} · ${escHtml(editionType.toUpperCase())}</span>
      <span style="font-size:${badgeFs}px;font-weight:800;color:${isXlarge ? '#FFFFFF' : '#475569'};background:${isXlarge ? '#1D4ED8' : '#E2E8F0'};padding:3px 9px;border-radius:999px;">${isXlarge ? '검수 인화지 · 21px' : '검수 인화지 · 15px'}</span>
    </div>
    <h1 style="font-size:${titleFs}px;font-weight:900;line-height:1.35;letter-spacing:${isXlarge ? '-0.03em' : '-0.02em'};white-space:nowrap;color:#0F172A;margin-bottom:12px;">${escHtml(headline)}</h1>
    ${monthlyChartsHtml}
    <div style="background:#FFFFFF;border:1px solid #CBD5E1;border-top:3px solid #0F172A;border-radius:14px;padding:12px 14px;margin-bottom:12px;">
      <ul style="padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:${baseFs}px;font-weight:600;color:#1E293B;">
        ${briefingBullets
          .map((b) => {
            const safeHtml = escHtml(b).replace(
              /(\d+(?:\.\d+)?%(?:p|대)?)/g,
              '<span style="white-space:nowrap;">$1</span>',
            );
            return `<li>${safeHtml}</li>`;
          })
          .join('')}
      </ul>
      ${
        issueItems.length >= 5 && renderedDeals.length > 0
          ? `<div style="margin-top:8px;padding-top:7px;border-top:1px dashed #CBD5E1;display:flex;justify-content:flex-end;"><span style="font-size:11.5px;font-weight:800;color:#1E3A8A;background:#EFF6FF;padding:2px 9px;border-radius:999px;">하단 추천 매물 ${renderedDeals.length}건 바로가기 ↓</span></div>`
          : ''
      }
    </div>
    <div style="display:flex;flex-direction:column;gap:9px;margin-bottom:12px;">
      ${issueItems
        .map((iss) => {
          const safeTitle = fictionalizeShowcaseTextForEgress(iss.title);
          const safeBrief = fictionalizeShowcaseTextForEgress(iss.brief);
          return `<div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;padding:11px 13px;">
            <div style="display:inline-block;background:#E0F2FE;color:#075985;font-size:${isXlarge ? 15 : 11.5}px;font-weight:800;padding:2px 9px;border-radius:999px;margin-bottom:6px;">${escHtml(iss.topic)}</div>
            <div style="font-size:${baseFs}px;font-weight:800;color:#0F172A;margin-bottom:5px;line-height:1.36;">${escHtml(safeTitle)}</div>
            <div style="font-size:${smallFs}px;color:#334155;line-height:1.52;">${escHtml(safeBrief)}</div>
          </div>`;
        })
        .join('')}
    </div>
    ${dealCardsHtml}
    <div style="border-top:1px solid #CBD5E1;padding-top:10px;font-size:${isXlarge ? 16.5 : 12}px;color:#475569;line-height:1.55;">
      <div style="font-weight:800;color:#0F172A;">표준 파트너스 공인중개사사무소 · 대표 공인중개사 김도윤 · 서울 영등포구 여의금융로 일대</div>
      <div>등록 제○○○○○호 · <span style="white-space:nowrap;">대표전화 ○○-○○○○-○○○○</span></div>
      <div>(광고) 시황 브리핑 · 문의 <span style="text-decoration:underline;font-weight:800;color:#0F172A;">[직통 상담]</span> · 신규 <span style="text-decoration:underline;font-weight:800;color:#0F172A;">[구독 신청]</span> · 원치 않으시면 <span style="text-decoration:underline;font-weight:800;color:#0F172A;">[수신거부]</span>를 눌러 주세요.</div>
    </div>
  </body></html>`;
}

function buildDealCardHtml(entry: Showcase22CaseGrounding): string {
  const quadRaw = entry.copySlots.find((s) => s.slotId === `${entry.caseId}:quad`)?.fictionalText ?? '';
  const [region = '-', use = '-', area = '-', price = '-'] = quadRaw.split('|').map((x) => x.trim());
  const headline = entry.copySlots.find((s) => s.slotId === `${entry.caseId}:headline`)?.fictionalText ?? '';
  const pt1 = entry.copySlots.find((s) => s.slotId === `${entry.caseId}:point1`)?.fictionalText ?? '';
  const pt2 = entry.copySlots.find((s) => s.slotId === `${entry.caseId}:point2`)?.fictionalText ?? '';
  const pt3 = entry.copySlots.find((s) => s.slotId === `${entry.caseId}:point3`)?.fictionalText ?? '';
  const blindNoticeRaw =
    entry.copySlots.find((s) => s.slotId === `${entry.caseId}:blindNotice`)?.fictionalText ?? '';
  const blindNoticeLead =
    blindNoticeRaw.split('|')[0]?.trim() ||
    '매도인 요청에 따라 상세 면적과 호실별 계약 조건, 건물 정보는 상세 자료 요청 시 안내해 드립니다.';

  const useTileLabel = /지역$/.test(use) ? '용도지역' : '주용도';
  const areaFontSize = area.length >= 11 ? '13.5px' : '14.5px';
  const priceFontSize = price.length >= 10 ? '13.5px' : '15px';

  return `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"/>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Malgun Gothic', 'Pretendard', sans-serif; word-break: keep-all; }
    body { width: 390px; min-height: 760px; background: #F3F2EE; color: #0F172A; padding: 14px; }
  </style></head><body>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="background:#1E3A8A;color:#FFFFFF;font-size:12px;font-weight:900;padding:4px 10px;border-radius:999px;">${escHtml(entry.caseId)}</span>
      <span style="font-size:12px;font-weight:800;color:#334155;">1:1 비공개 요약본 · 검색 비노출</span>
    </div>
    <div style="background:#0F172A;border:1px solid #334155;border-top:4px solid #FBBF24;border-radius:16px;padding:15px;color:#FFFFFF;margin-bottom:12px;">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:11px;font-variant-numeric:tabular-nums;">
        <div style="background:#1E293B;border:1px solid #334155;border-radius:10px;padding:8px 12px;">
          <div style="font-size:11px;color:#94A3B8;font-weight:700;">권역</div>
          <div style="font-size:14.5px;font-weight:800;color:#F8FAFC;">${escHtml(region)}</div>
        </div>
        <div style="background:#1E293B;border:1px solid #334155;border-radius:10px;padding:8px 12px;">
          <div style="font-size:11px;color:#94A3B8;font-weight:700;">${useTileLabel}</div>
          <div style="font-size:14.5px;font-weight:800;color:#38BDF8;">${escHtml(use)}</div>
        </div>
        <div style="background:#1E293B;border:1px solid #334155;border-radius:10px;padding:8px 12px;">
          <div style="font-size:11px;color:#94A3B8;font-weight:700;">규모 (면적 범위)</div>
          <div style="font-size:${areaFontSize};font-weight:800;color:#E2E8F0;">${escHtml(area)}</div>
        </div>
        <div style="background:#1E293B;border:1px solid rgba(251,191,36,0.4);border-radius:10px;padding:8px 12px;">
          <div style="font-size:11px;color:#FDE68A;font-weight:700;">희망가 구간</div>
          <div style="font-size:${priceFontSize};font-weight:900;color:#FBBF24;">${escHtml(price)}</div>
        </div>
      </div>
      <h1 style="font-size:18px;font-weight:900;line-height:1.32;letter-spacing:-0.02em;text-wrap:balance;color:#FFFFFF;text-align:center;">${escHtml(headline)}</h1>
    </div>
    <div style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:16px;padding:13px;margin-bottom:11px;">
      <div style="font-size:13.5px;font-weight:900;color:#0F172A;margin-bottom:8px;">핵심 투자 포인트</div>
      <div style="display:flex;flex-direction:column;gap:7px;">
        <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-left:4px solid #0F172A;border-radius:10px;padding:9px 11px;font-size:14px;letter-spacing:-0.01em;font-weight:800;color:#0F172A;">01 · ${escHtml(pt1)}</div>
        <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-left:4px solid #0369A1;border-radius:10px;padding:9px 11px;font-size:14px;letter-spacing:-0.01em;font-weight:800;color:#0F172A;">02 · ${escHtml(pt2)}</div>
        <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-left:4px solid #047857;border-radius:10px;padding:9px 11px;font-size:14px;letter-spacing:-0.01em;font-weight:800;color:#0F172A;">03 · ${escHtml(pt3)}</div>
      </div>
    </div>
    <div style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:12px;padding:10px 12px;font-size:13px;color:#334155;font-weight:600;line-height:1.5;margin-bottom:10px;">
      🔒 ${escHtml(blindNoticeLead)}
    </div>
    <div style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:12px;padding:10px 12px;font-size:12px;color:#475569;line-height:1.5;margin-bottom:10px;">
      <div><strong style="color:#0F172A;">표준 파트너스 공인중개사사무소</strong> · 대표 공인중개사 김도윤</div>
      <div>서울 영등포구 여의금융로 일대 · 등록 제○○○○○호 · 대표전화 ○○-○○○○-○○○○</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1.2fr;gap:8px;">
      <div style="height:44px;border-radius:10px;border:1px solid #CBD5E1;background:#FFFFFF;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800;color:#0F172A;">전화 문의</div>
      <div style="height:44px;border-radius:10px;background:#0F172A;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800;color:#FFFFFF;">상세 자료 요청</div>
    </div>
  </body></html>`;
}

function computeImRealFinancials(im: (typeof IM_SHOWCASE_8)[number]) {
  const askWon = im.askingPriceManwon * 10_000;
  let totalDepositWon = 0;
  let annualRentWon = 0;
  let occupiedUnits = 0;
  let totalUnits = 0;

  if (im.rawTsv) {
    const parsed = parseTsvRentRoll(im.rawTsv);
    totalUnits = parsed.rows.length;
    totalDepositWon = (parsed.totalDepositManwon || 0) * 10_000;
    annualRentWon = (parsed.totalMonthlyRentManwon || 0) * 10_000 * 12;
    for (const r of parsed.rows) {
      if (r.status !== 'vacant') occupiedUnits += 1;
    }
    // IM-02 includes mechanical parking fixed monthly income (198만원/월 = 연 2,376만원)
    if (im.id === 'IM-02') {
      annualRentWon += 1_980_000 * 12;
    }
  } else if (Array.isArray(im.directRentRoll)) {
    totalUnits = im.directRentRoll.length;
    for (const r of im.directRentRoll) {
      totalDepositWon += (r.depositManwon || 0) * 10_000;
      annualRentWon += (r.monthlyRentManwon || 0) * 10_000 * 12;
      if (r.status !== 'vacant') occupiedUnits += 1;
    }
  }

  const netInvestWon = Math.max(1, askWon - totalDepositWon);
  const capRateAsIs =
    askWon > 0 && annualRentWon > 0
      ? Math.round((annualRentWon / netInvestWon) * 10000) / 100
      : 0;

  // IM-02 has explicit 201호 expected rent (보증금 5,000만 / 월 290만)
  let expDepositWon = 0;
  let expAnnualRentWon = 0;
  let capRateStabilized = 0;
  if (im.id === 'IM-02') {
    expDepositWon = totalDepositWon + 50_000_000;
    expAnnualRentWon = annualRentWon + 2_900_000 * 12;
    capRateStabilized =
      Math.round((expAnnualRentWon / Math.max(1, askWon - expDepositWon)) * 10000) / 100;
  }

  return {
    askWon,
    totalDepositWon,
    annualRentWon,
    capRateAsIs,
    expDepositWon,
    expAnnualRentWon,
    capRateStabilized,
    occupiedUnits,
    totalUnits,
  };
}

async function buildImSplitHtml(
  entry: Showcase22CaseGrounding,
  gen2Bundle?: Gen2ColdShowcaseBundle,
): Promise<string> {
  const gen2Im = gen2Bundle
    ? gen2Bundle.ims[entry.caseId as keyof Gen2ColdShowcaseBundle['ims']]
    : undefined;
  const im = gen2Im ? undefined : IM_SHOWCASE_8.find((x) => x.id === entry.caseId)!;

  const posture = gen2Im ? gen2Im.rawInput.posture : im!.posture;
  const postureLabel = gen2Im ? gen2Im.postureLabel : im!.postureLabel;
  const askingPriceManwon = gen2Im ? gen2Im.rawInput.imAskingPriceManwon : im!.askingPriceManwon;
  const rawAddress = gen2Im ? gen2Im.rawInput.address : im!.address || '';
  const zoning = gen2Im ? gen2Im.rawInput.zoning : im!.zoning || '일반상업지역';
  const parkingLabel = gen2Im ? gen2Im.rawInput.parkingLabel : '자주식 14대';
  const photos = gen2Im ? gen2Im.rawInput.photos : im!.photos;

  const safeTitle = fictionalizeShowcaseTextForEgress(
    gen2Im ? gen2Im.rawInput.imDeliverableTitle : im!.deliverableTitle || im!.title,
  );
  const safeAddr = fictionalizeShowcaseTextForEgress(rawAddress);
  const landPy = gen2Im
    ? gen2Im.landPy
    : im!.landAreaSqm
      ? Math.round(im!.landAreaSqm / 3.3058)
      : 120;
  const gfaPy = gen2Im
    ? gen2Im.gfaPy
    : im!.gfaSqm
      ? Math.round(im!.gfaSqm / 3.3058)
      : 360;
  const fin = gen2Im
    ? {
        askWon: gen2Im.askWon,
        totalDepositWon: gen2Im.totalDepositWon,
        annualRentWon: gen2Im.annualRentWon,
        capRateAsIs: gen2Im.capRateAsIs,
        expDepositWon: gen2Im.expDepositWon,
        expAnnualRentWon: gen2Im.expAnnualRentWon,
        capRateStabilized: gen2Im.capRateStabilized,
      }
    : computeImRealFinancials(im!);

  // Rule 26~30 Posture Isolation: never display income yield slide for 100% vacant (IM-03), owner-occupier (IM-04), or development (IM-05)
  const usePostureSummarySlide = gen2Im
    ? gen2Im.usePostureSummarySlide
    : posture === 'owner_occupier' || posture === 'development' || fin.annualRentWon <= 0;

  const rawRone = getRegionalLandPriceRateSeries({ address: rawAddress });
  const safeRone = rawRone
    ? {
        ...rawRone,
        regionName: fictionalizeShowcaseTextForEgress(rawRone.regionName || '대상 권역'),
      }
    : undefined;

  const landPerPyMan = gen2Im
    ? gen2Im.landPerPyMan
    : landPy > 0 && fin.askWon > 0
      ? Math.round(fin.askWon / 10_000 / landPy)
      : 0;
  const gfaPerPyMan = gen2Im
    ? gen2Im.gfaPerPyMan
    : gfaPy > 0 && fin.askWon > 0
      ? Math.round(fin.askWon / 10_000 / gfaPy)
      : 0;

  const aboveGfaPy = gen2Im?.aboveGfaPy;
  const gfaSubWithAbove =
    aboveGfaPy && aboveGfaPy < gfaPy
      ? `연면적당 ${gfaPerPyMan.toLocaleString('ko-KR')}만/평 (지하 포함 · 지상 약 ${aboveGfaPy.toLocaleString('ko-KR')}평)`
      : `연면적당 ${gfaPerPyMan.toLocaleString('ko-KR')}만/평`;
  const devShortLeaseSub = gen2Im
    ? `단기임대 보증금 ${Math.round(gen2Im.analysis.leasableDepositManwon).toLocaleString('ko-KR')}만·월 ${Math.round(gen2Im.analysis.leasableMonthlyRentManwon).toLocaleString('ko-KR')}만 매도인 명도 조건(특약 확인)`
    : '단기임대 합계 보 5,000만·월 440만 조건 협의 완료';

  const postureSummaryMetrics =
    posture === 'owner_occupier'
      ? [
          { label: '매매 희망가', value: `${(askingPriceManwon / 10000).toLocaleString('ko-KR')}억원`, sub: '전층 사옥 인도 조건' },
          { label: '연면적 / 평당가', value: `${gfaPy.toLocaleString('ko-KR')}평`, sub: gfaSubWithAbove },
          { label: '대지면적 / 용도지역', value: `${landPy.toLocaleString('ko-KR')}평`, sub: zoning || '제3종일반주거지역' },
          { label: '주차 / 인도 조건', value: parkingLabel, sub: '잔금일 전층 명도 (임대수익률 해당 없음)' },
        ]
      : posture === 'development'
        ? [
            { label: '매매 희망가', value: `${(askingPriceManwon / 10000).toLocaleString('ko-KR')}억원`, sub: '신축 개발부지 기준' },
            { label: '대지면적 / 토지단가', value: `${landPy.toLocaleString('ko-KR')}평`, sub: `대지 평당 ${landPerPyMan.toLocaleString('ko-KR')}만 원/평` },
            { label: '용도지역', value: zoning || '일반상업지역', sub: '서울시 조례 건폐율 60% · 용적률 800%' },
            { label: '명도 · 현 임대차', value: gen2Im ? '6개월 내 명도 조건' : '잔금 후 6개월 내', sub: devShortLeaseSub },
          ]
        : [
            { label: '매매 희망가', value: `${(askingPriceManwon / 10000).toLocaleString('ko-KR')}억원`, sub: '전층 명도 완료 상태' },
            {
              label: '현행 보증금 / 월세',
              value: '0원 / 0원',
              sub: '현행 임대수익률 0.00% (전층 공실)',
            },
            {
              label: '연면적 / 단가',
              value: `${gfaPy.toLocaleString('ko-KR')}평 (대지 ${landPy.toLocaleString('ko-KR')}평)`,
              sub: `연면적당 ${gfaPerPyMan.toLocaleString('ko-KR')}만/평 · 대지당 ${landPerPyMan.toLocaleString('ko-KR')}만/평`,
            },
            { label: '인수 후 활용', value: '리모델링 · 사옥', sub: '명도 부담 없이 신규 임차·용도 확인 후 사옥' },
          ];

  const postureKeyPoints = gen2Im
    ? posture === 'owner_occupier'
      ? [
          '전층 단독 사옥 활용: 잔금일 전층 공실 인도 약정 조건으로 본사 이전 및 인테리어 일정을 계획할 수 있습니다.',
          `건물 제원 및 주차: 대지 ${landPy.toLocaleString('ko-KR')}평 · 연면적 ${gfaPy.toLocaleString('ko-KR')}평${aboveGfaPy ? `(지하 포함 · 지상 용적률 산정 약 ${aboveGfaPy.toLocaleString('ko-KR')}평)` : ''}, ${parkingLabel}를 확보했습니다.`,
          `입지 및 교통 접근성: ${fictionalizeShowcaseTextForEgress(gen2Im.rawInput.locationNote)}에 인접해 임직원 출퇴근 및 내방객 동선이 편리합니다.`,
        ]
      : posture === 'development'
        ? [
            `상업지역 정방형 코너 대지: ${zoning} 대지 ${landPy.toLocaleString('ko-KR')}평(대지 평당 ${landPerPyMan.toLocaleString('ko-KR')}만 원), 전면 가시성이 우수합니다.`,
            '용도지역 조례 한도: 서울시 도시계획 조례 기준 일반상업지역 건폐율 60% · 용적률 800% 상한이 적용되는 지역이며, 실제 신축 가능 면적은 필지별 인허가 검토로 확정합니다.',
            `배후 상권 및 명도 특약: ${fictionalizeShowcaseTextForEgress(gen2Im.rawInput.locationNote)} 각지 필지이며, 잔금 일부 유보 및 지연 위약금 특약으로 명도 이행을 관리합니다.`,
          ]
        : [
            '전층 명도 완료(점유율 0%): 현행 보증금 0원 · 월 임대료 0원(매매가 대비 현행 임대수익률 0.00%) 상태로 인도됩니다.',
            `건물 제원 및 매입 단가: ${zoning} 대지 ${landPy.toLocaleString('ko-KR')}평(대지 평당 ${landPerPyMan.toLocaleString('ko-KR')}만원) · 연면적 ${gfaPy.toLocaleString('ko-KR')}평(연면적 평당 ${gfaPerPyMan.toLocaleString('ko-KR')}만원)`,
            '리모델링 및 사옥 활용: 기존 임차인 퇴거 협의 부담 없이 리모델링 인허가·공사를 계획하거나 용도 확인 후 사옥으로 활용할 수 있습니다.',
          ]
    : posture === 'owner_occupier'
      ? [
          '전층 단독 사옥 활용: 잔금일 전층 공실 인도 약정 조건으로 본사 이전 및 인테리어 일정을 계획할 수 있습니다.',
          `건물 제원 및 주차: 대지 ${landPy}평 · 연면적 ${gfaPy}평(평당 ${gfaPerPyMan.toLocaleString('ko-KR')}만 원), 자주식 주차 14대를 확보했습니다.`,
          '입지 및 교통 접근성: 더블역세권 업무 권역에 인접해 임직원 출퇴근 및 내방객 방문 동선이 편리합니다.',
        ]
      : posture === 'development'
        ? [
            `상업지역 정방형 코너 대지: ${zoning} 대지 ${landPy}평(대지 평당 ${landPerPyMan.toLocaleString('ko-KR')}만 원), 전면 가시성이 우수합니다.`,
            '용도지역 조례 한도: 서울시 도시계획 조례 기준 일반상업지역 건폐율 60% · 용적률 800% 상한 권역이며, 실제 신축 가능 면적은 필지별 인허가 검토로 확정합니다.',
            '배후 상권 및 활용성: 역세권·대학가 유동인구가 풍부한 코너 필지로 신축 후 상가·업무 복합 임대에 적합합니다.',
          ]
        : [
            '전층 명도 완료(점유율 0%): 현행 보증금 0원 · 월 임대료 0원(현행 임대수익률 0.00%) 상태로 인도됩니다.',
            `건물 제원 및 매입 단가: 대지 ${landPy}평 · 연면적 ${gfaPy}평 (${zoning}, 연면적 평당 ${gfaPerPyMan.toLocaleString('ko-KR')}만원)`,
            '리모델링 및 업종 재구성: 기존 임차인 명도 협의 부담 없이 매수 후 즉시 내외관 수선 및 신규 임차 구성이 가능합니다.',
          ];

  const stabilizedAssumptionText = gen2Im
    ? fictionalizeShowcaseTextForEgress(gen2Im.postAcquisitionPlan)
    : im!.id === 'IM-07'
      ? '확인된 4개 층 기준(보증금 1.5억·월세 총 1,190만원, 실투자금 93.5억원)이며 미기재 3·4층은 점유 미확인으로 산정 제외'
      : fictionalizeShowcaseTextForEgress(im!.brokerExtras?.post_acquisition_plan || im!.handoverNote);

  const extraNonSeoulCards = gen2Im
    ? gen2Im.occupancySummaryValue
      ? {
          occupancySummaryLabel: gen2Im.occupancySummaryLabel,
          occupancySummaryValue: fictionalizeShowcaseTextForEgress(gen2Im.occupancySummaryValue),
          facilitySummaryLabel: gen2Im.facilitySummaryLabel,
          facilitySummaryValue: fictionalizeShowcaseTextForEgress(gen2Im.facilitySummaryValue || ''),
        }
      : {}
    : im!.id === 'IM-02'
      ? {
          occupancySummaryLabel: '임대 호실 · 공실 현황',
          occupancySummaryValue: '임대 대상 16실 중 15실 · 201호 공실',
          facilitySummaryLabel: '주차 · 부대수익 구성',
          facilitySummaryValue: '주차 28대 · 주차수입 월 198만 원',
        }
      : im!.id === 'IM-08'
        ? {
            occupancySummaryLabel: '층별 임대 · 업종 구성',
            occupancySummaryValue: '1~3층 전층 임대 (카페·병의원)',
            facilitySummaryLabel: '용도지역 · 편의 시설',
            facilitySummaryValue: '일반상업 · 주차 6대·승강기 1대',
          }
        : {};

  const syntheticDeck: any = {
    editorialEdition: 'institutional_standard',
    isBasicPreset: true,
    docno: entry.caseId,
    theme: {
      bg: 'FFFFFF',
      tint: 'F8FAFC',
      ink: '0F172A',
      ink2: '1E293B',
      body: '334155',
      mute: '64748B',
      line: 'CBD5E1',
      accent: 'B8860B',
      accentT: 'F9EED2',
    },
    input: {
      buildingId: 'f1111111-1111-4111-8111-111111111101',
      doc: { title: safeTitle },
    },
    sequence: usePostureSummarySlide
      ? [
          { dataKey: 'cover', archetype: 'A01', kicker: 'COVER', title: '표지' },
          {
            dataKey: 'summary',
            archetype: 'A02',
            kicker:
              posture === 'owner_occupier'
                ? 'OWNER-OCCUPIER OVERVIEW'
                : posture === 'development'
                  ? 'DEVELOPMENT LAND OVERVIEW'
                  : 'VACANT VALUE-ADD OVERVIEW',
            title:
              posture === 'owner_occupier'
                ? '사옥 인수 및 공간 개요'
                : posture === 'development'
                  ? '신축부지 토지 · 개발 개요'
                  : '전층 명도 · 리모델링 개요',
          },
        ]
      : [
          { dataKey: 'cover', archetype: 'A01', kicker: 'COVER', title: '표지' },
          {
            dataKey: 'yieldFormula',
            archetype: 'A23',
            kicker: safeRone ? 'YIELD & VALUATION' : 'YIELD & CASHFLOW',
            title: safeRone ? '수익률 및 권역 지가' : '수익률 및 현금흐름 구조',
          },
        ],
    dataMap: {
      cover: {
        title: safeTitle,
        address: safeAddr,
        coverImageUrl: photos[0]?.url || '',
        coverPhotoCaption: photos[0]?.caption ? fictionalizeShowcaseTextForEgress(photos[0].caption) : '',
        companyName: '표준 파트너스 공인중개사사무소',
        representativeName: '김도윤',
        documentDate: '2026. 12',
        officeAddress: '서울특별시 영등포구 여의금융로 일대',
        coverSummaryItems: [
          {
            label: '매매 희망가',
            value:
              askingPriceManwon > 0
                ? `${(askingPriceManwon / 10000).toLocaleString('ko-KR')}억원`
                : '가격 협의',
          },
          { label: '대지 / 연면적', value: `${landPy.toLocaleString('ko-KR')}평 / ${gfaPy.toLocaleString('ko-KR')}평` },
          { label: '물건 유형', value: postureLabel },
        ],
      },
      summary: {
        leadSentence: fictionalizeShowcaseTextForEgress(gen2Im ? gen2Im.handoverLead : im!.handoverNote),
        metrics: postureSummaryMetrics,
        keyPoints: postureKeyPoints,
        brokerProvenanceNote:
          '※ 건축물대장·토지대장 공적장부 및 매도인 확인 인수 조건 기준 (세부 실사 자료는 요청 시 별도 제공)',
      },
      yieldFormula: {
        askingPrice: fin.askWon,
        totalDeposit: fin.totalDepositWon,
        annualRent: fin.annualRentWon,
        capRateAsIs: fin.capRateAsIs,
        institutionalYieldMode: Boolean(gen2Im && askingPriceManwon >= 10_000_000),
        hasUnconfirmedFloors: Boolean(
          gen2Im && gen2Im.analysis.unconfirmedSynthesizedRows.length > 0,
        ),
        confirmedFloorCount: gen2Im?.analysis.occupiedLeasableRows.length ?? 4,
        ...(fin.capRateStabilized > 0
          ? {
              capRateStabilized: fin.capRateStabilized,
              yieldSet: {
                grossYieldNetOfDeposit: fin.capRateAsIs,
                stabilized: {
                  value: fin.capRateStabilized,
                  annualRentKrw: fin.expAnnualRentWon,
                  depositKrw: fin.expDepositWon,
                },
              },
            }
          : {}),
        landAreaSqm: gen2Im ? gen2Im.rawInput.landAreaSqm : im!.landAreaSqm || 396,
        grossFloorAreaSqm: gen2Im ? gen2Im.rawInput.gfaSqm : im!.gfaSqm || 1190,
        stabilizedAssumption: stabilizedAssumptionText,
        regionalLandPriceRates: safeRone,
        ...extraNonSeoulCards,
      },
    },
  };

  const fullVectorHtml = await renderPreparedDeckToVectorHtml(syntheticDeck, {
    embedFonts: false,
  });
  const styleMatch = fullVectorHtml.match(/<style>([\s\S]*?)<\/style>/);
  const sections = fullVectorHtml.match(/<section class="im-slide-page[\s\S]*?<\/section>/g) ?? [];
  const coverSec = sections[0] ?? '';
  const detailSec = sections[1] ?? '';
  const rightSlideCaption = usePostureSummarySlide
    ? '우: 인수·개발 핵심 제원 개요 (사옥·개발·전층명도 맞춤 지표)'
    : safeRone
      ? '우: A23 실측 렌트롤 수익률 · 권역별 한국부동산원 지가 추이'
      : '우: A23 실측 렌트롤 수익률 · 연간 임대수입 현금흐름 구조 (비서울 지가통계 미연동 고지)';

  return `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"/>
  <style>
    ${styleMatch?.[1] ?? ''}
    body { width: 1320px; background: #0F172A; padding: 14px; margin: 0; }
    .case-banner { display: flex; justify-content: space-between; align-items: center; color: #F8FAFC; margin-bottom: 10px; padding: 0 4px; }
    .case-pill { background: #F59E0B; color: #0F172A; font-weight: 900; font-size: 15px; padding: 4px 12px; border-radius: 999px; }
    .pair-wrap { display: grid; grid-template-columns: 640px 640px; gap: 12px; }
    .slide-scale-box { width: 640px; height: 360px; overflow: hidden; border-radius: 8px; border: 1px solid #334155; position: relative; }
    .slide-scale-box > .im-slide-page { transform: scale(0.5); transform-origin: top left; margin: 0 !important; }
  </style></head><body>
    <div class="case-banner">
      <span class="case-pill">${escHtml(entry.caseId)} · ${escHtml(postureLabel)}</span>
      <span style="font-size:13.5px;font-weight:700;color:#CBD5E1;">좌: A01 표지 · ${escHtml(rightSlideCaption)}</span>
    </div>
    <div class="pair-wrap">
      <div class="slide-scale-box">${coverSec}</div>
      <div class="slide-scale-box">${detailSec}</div>
    </div>
  </body></html>`;
}

async function renderShowcaseContactSheets(params: {
  browser: Browser;
  catalog: readonly Showcase22CaseGrounding[];
  workDir: string;
  packDir: string;
  gen2Bundle?: Gen2ColdShowcaseBundle;
}): Promise<{ nlWritten: boolean; dcWritten: boolean; imWritten: boolean }> {
  const { browser, catalog, workDir, packDir, gen2Bundle } = params;
  const shotsDir = path.join(workDir, 'shots');
  fs.mkdirSync(shotsDir, { recursive: true });

  const nlCells: Array<{ pngPath: string }> = [];
  const dcCells: Array<{ pngPath: string }> = [];
  const imCells: Array<{ pngPath: string }> = [];

  const page = await browser.newPage();
  try {
    // 1) Newsletters (exact 390px 1:1 width preserved so xlarge 21px vs standard 15px scale is never compressed!)
    await page.setViewportSize({ width: 390, height: 1520 });
    for (const entry of catalog.filter((c) => c.category === 'newsletter')) {
      const html = buildNewsletterCardHtml(entry, gen2Bundle);
      await page.setContent(html, { waitUntil: 'domcontentloaded' });
      const pngPath = path.join(shotsDir, `${entry.caseId}.png`);
      await page.screenshot({ path: pngPath, fullPage: true });
      nlCells.push({ pngPath });
    }

    // 2) DealCards (390×780)
    await page.setViewportSize({ width: 390, height: 780 });
    for (const entry of catalog.filter((c) => c.category === 'dealcard')) {
      const html = buildDealCardHtml(entry);
      await page.setContent(html, { waitUntil: 'domcontentloaded' });
      const pngPath = path.join(shotsDir, `${entry.caseId}.png`);
      await page.screenshot({ path: pngPath, fullPage: true });
      dcCells.push({ pngPath });
    }

    // 3) IMs (1320×420 split pair — wait for cover image load up to 4s)
    await page.setViewportSize({ width: 1320, height: 420 });
    for (const entry of catalog.filter((c) => c.category === 'im')) {
      const html = await buildImSplitHtml(entry, gen2Bundle);
      await page.setContent(html, { waitUntil: 'load', timeout: 6000 }).catch(() => {});
      const pngPath = path.join(shotsDir, `${entry.caseId}.png`);
      await page.screenshot({ path: pngPath, fullPage: true });
      imCells.push({ pngPath });
    }
  } finally {
    await page.close();
  }

  const [nlSheet, dcSheet, imSheet] = await Promise.all([
    composeContactSheetPng({
      cells: nlCells,
      outFile: path.join(packDir, 'contact-sheet-newsletter-6.png'),
      columns: 3,
      cellWidth: 390,
      cellHeight: 1560,
    }),
    composeContactSheetPng({
      cells: dcCells,
      outFile: path.join(packDir, 'contact-sheet-dealcard-8.png'),
      columns: 4,
      cellWidth: 390,
      cellHeight: 780,
    }),
    composeContactSheetPng({
      cells: imCells,
      outFile: path.join(packDir, 'contact-sheet-im-8.png'),
      columns: 2,
      cellWidth: 960,
      cellHeight: 310,
    }),
  ]);

  return {
    nlWritten: nlSheet.written,
    dcWritten: dcSheet.written,
    imWritten: imSheet.written,
  };
}

function buildQuickStartGuideMd(
  packDir: string,
  inboxDir: string,
  packId: string,
  generation: ShowcaseGeneration,
): string {
  const defaultCohort = generation === 'gen2' ? 'ai-council-gen2-1' : 'ai-council-1';
  const genBadge =
    generation === 'gen2'
      ? 'Gen-2 Cold-Start Holdout (수동 오버라이드 0% · 실전 생성 엔진 직출)'
      : 'Gen-1 Canonical Showcase';
  return [
    `# 🚀 쇼룸 22종 × 3대 프론티어 앱 통합 감사 실행 가이드 (${packId} · ${genBadge})`,
    '',
    `## 1단계: 각 앱에 공통 첨부할 파일 4개 (\`${packDir}\`)`,
    `아래 4개 파일을 **Claude 앱 · ChatGPT 앱 · Gemini 웹앱** 채팅창에 똑같이 드래그해서 첨부하세요.`,
    `1. \`contact-sheet-newsletter-6.png\` (뉴스레터 6종 시각 밀착 인화지)`,
    `2. \`contact-sheet-dealcard-8.png\` (딜카드 8종 시각 밀착 인화지)`,
    `3. \`contact-sheet-im-8.png\` (16:9 IM 8종 표지·차트 시각 밀착 인화지)`,
    `4. \`showcase-22-evidence-bundle.md\` (22종 전체 원문 카피·글자수·블라인드 대조군)`,
    '',
    `## 2단계: 앱별 전용 프롬프트 복사·붙여넣기`,
    `| 실행 환경 | 배정 페르소나 | 붙여넣을 프롬프트 파일 | 응답 저장 위치 (\`${inboxDir}\`) |`,
    `|:---|:---|:---|:---|`,
    ...FRONTIER_PROVIDERS.map((p) => {
      const r = SHOWCASE_FRONTIER_ROLE_MAP[p];
      return `| **${r.appDisplayName}** | \`${r.triadReviewerId}\` (${r.personaTitleKo.split('(')[0].trim()}) | \`prompt-${p}.md\` | \`${p}.md\` (또는 \`${p}.json\`) |`;
    }),
    '',
    `## 3단계: 3사 응답 집계 및 공진화 루프 가동`,
    `3개 앱의 응답(전체 텍스트 그대로 복사해도 \`\`\`json\`\`\` 블록을 자동 추출합니다)을 위 저장 위치에 저장한 뒤 터미널에서 실행하세요:`,
    '',
    '```powershell',
    `# 1) 3대 앱 합의 리포트 & 에이전트 자동 패치 큐 컴파일 (pack-manifest.json 세대 자동 감지)`,
    `npm run qa:showcase:council-ingest`,
    '',
    `# 2) (선택) 웹 쇼룸(/qa-showcase?cohort=${defaultCohort}&view=summary) 3인 비교 보드에도 동기화`,
    `npm run qa:showcase:council-ingest -- --sync-cohort=${defaultCohort}`,
    '```',
    '',
    `집계가 끝나면 \`.data/qa-council/SHOWCASE_22_COUNCIL_REPORT.md\`가 생성되며, 채팅창에 **"집계된 쇼룸 위원회 리포트 기준으로 P0/P1 자동 패치해줘"**라고 지시하시면 즉시 코드·카피·지면 수선 루프가 실행됩니다.`,
  ].join('\n');
}

async function main(): Promise<void> {
  const rootDir = process.cwd();
  const args = parseArgs(process.argv.slice(2));
  const baseCouncilDir = path.join(rootDir, '.data', 'qa-council');
  const packDir = path.join(baseCouncilDir, 'showcase-22-pack');
  const inboxDir = path.join(baseCouncilDir, 'showcase-22-inbox');
  const workDir = path.join(baseCouncilDir, 'showcase-22-work');

  fs.mkdirSync(packDir, { recursive: true });
  fs.mkdirSync(inboxDir, { recursive: true });
  fs.mkdirSync(workDir, { recursive: true });

  const now = new Date();
  const compactIso = now.toISOString().replace(/[-:.TZ]/g, '');
  const packId = `pack-${compactIso.slice(0, 8)}-t${compactIso.slice(8, 14)}`;
  const shortSha = resolveGitShortSha();
  const isGen2 = args.generation === 'gen2';
  const buildStamp = isGen2 ? `cre-showcase-gen2-${shortSha}` : `cre-showcase-v3.1-${shortSha}`;

  const gen2Bundle = isGen2 ? runGen2ColdHoldoutPipeline() : undefined;
  const catalog = isGen2
    ? buildGen2Showcase22GroundingCatalog(gen2Bundle)
    : buildShowcase22GroundingCatalog();
  if (args.injectTestNeedle) {
    catalog[0] = {
      ...catalog[0],
      fictionalConcatText: `${catalog[0].fictionalConcatText}\n${args.injectTestNeedle}`,
      copySlots: [
        ...catalog[0].copySlots,
        {
          slotId: 'TEST:poison',
          slotLabel: 'POISON',
          charCount: args.injectTestNeedle.length,
          canonicalText: args.injectTestNeedle,
          fictionalText: args.injectTestNeedle,
        },
      ],
    };
  }

  let sheets = { nlWritten: false, dcWritten: false, imWritten: false };
  if (!args.skipCapture) {
    const browser = await chromium.launch({ headless: true });
    try {
      sheets = await renderShowcaseContactSheets({
        browser,
        catalog,
        workDir,
        packDir,
        gen2Bundle,
      });
    } finally {
      await browser.close();
    }
  }

  const evidenceMd = buildShowcase22EvidenceMarkdown({
    packId,
    buildStamp,
    generatedAtIso: now.toISOString(),
    catalog,
  });

  // Grounding JSON written into packDir contains ONLY fictionalText (never canonicalText) so CC-05 egress stays 100% clean
  const egressSafeGrounding = catalog.map((c) => ({
    caseId: c.caseId,
    category: c.category,
    fictionalTitle: c.fictionalTitle,
    cadenceOrPosture: c.cadenceOrPosture,
    edgeFocus: c.edgeFocus,
    rubricAxes: c.rubricAxes,
    copySlots: c.copySlots.map((s) => ({
      slotId: s.slotId,
      slotLabel: s.slotLabel,
      charCount: s.charCount,
      text: s.fictionalText,
    })),
    oracleCheckpoints: c.oracleCheckpoints,
  }));

  const manifestObj = {
    schemaVersion: 'cre-showcase-pack/1.0',
    generation: args.generation,
    packId,
    buildStamp,
    generatedAtIso: now.toISOString(),
    captureMode: args.skipCapture ? 'skip_capture' : 'headless_chromium',
    deliverableCount: catalog.length,
    contactSheets: sheets,
  };

  const filesToWrite: Array<{ where: string; absPath: string; text: string }> = [
    {
      where: 'evidence-bundle.md',
      absPath: path.join(packDir, 'showcase-22-evidence-bundle.md'),
      text: evidenceMd,
    },
    {
      where: 'showcase-22-grounding.json',
      absPath: path.join(packDir, 'showcase-22-grounding.json'),
      text: JSON.stringify(egressSafeGrounding, null, 2),
    },
    {
      where: 'pack-manifest.json',
      absPath: path.join(packDir, 'pack-manifest.json'),
      text: JSON.stringify(manifestObj, null, 2),
    },
    {
      where: 'HOW_TO_RUN_3_APPS.md',
      absPath: path.join(packDir, 'HOW_TO_RUN_3_APPS.md'),
      text: buildQuickStartGuideMd(
        '.data/qa-council/showcase-22-pack',
        '.data/qa-council/showcase-22-inbox',
        packId,
        args.generation,
      ),
    },
  ];

  for (const prov of FRONTIER_PROVIDERS) {
    const promptText = buildShowcase22AppPrompt(prov, {
      packId,
      buildStamp,
      catalog,
    });
    filesToWrite.push({
      where: `prompt-${prov}.md`,
      absPath: path.join(packDir, `prompt-${prov}.md`),
      text: promptText,
    });
  }

  for (const f of filesToWrite) {
    fs.writeFileSync(f.absPath, f.text, 'utf8');
  }

  const egressRes = runFinalPackEgressAudit({
    rootDir,
    packDir,
    writtenFiles: filesToWrite,
  });

  if (!egressRes.passed) {
    // Also remove showcase-22-evidence-bundle.md on failure
    try {
      fs.rmSync(path.join(packDir, 'showcase-22-evidence-bundle.md'), { force: true });
    } catch {
      // ignore
    }
    console.error(
      `❌ [showcase-22-council-pack] CC-05 Egress Gate BLOCKED (${egressRes.hits.length} hits). See ${path.join(packDir, 'EGRESS_AUDIT.md')}`,
    );
    process.exitCode = 1;
    return;
  }

  console.log(`✅ [showcase-22-council-pack] Pack=${packId} (${buildStamp})`);
  console.log(`   - Deliverables:      22 (NL 6 + DC 8 + IM 8)`);
  console.log(
    `   - Contact Sheets:    NL=${sheets.nlWritten}, DC=${sheets.dcWritten}, IM=${sheets.imWritten}`,
  );
  console.log(`   - CC-05 Egress Gate: PASS (0 PII / 0 Golden Needle leaks)`);
  console.log(`   - Pack Directory:    ${packDir}`);
  console.log(`   - Reply Inbox:       ${inboxDir}`);
}

main().catch((err) => {
  console.error('❌ [showcase-22-council-pack] Failed:', err);
  process.exitCode = 1;
});
