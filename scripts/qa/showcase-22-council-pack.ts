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
  buildShowcase22AppPrompt,
  buildShowcase22EvidenceMarkdown,
  buildShowcase22GroundingCatalog,
  fictionalizeShowcaseTextForEgress,
  FRONTIER_PROVIDERS,
  SHOWCASE_FRONTIER_ROLE_MAP,
  type Showcase22CaseGrounding,
} from '../../src/lib/qa/frontier-council';
import {
  IM_SHOWCASE_8,
  NEWSLETTER_SHOWCASE_6,
} from '../../src/lib/qa/output-showcase-scenarios';
import { renderPreparedDeckToVectorHtml } from '../../src/domain/building/mobile-im/pdf/basic-im-vector-html';
import { composeContactSheetPng } from './council-pack/contact-sheet';
import { runFinalPackEgressAudit } from './council-pack/egress';

interface ShowcasePackCliArgs {
  skipCapture: boolean;
  injectTestNeedle: string | null;
}

function parseArgs(argv: string[]): ShowcasePackCliArgs {
  let skipCapture = false;
  let injectTestNeedle: string | null = null;
  for (const a of argv) {
    if (a === '--skip-capture') skipCapture = true;
    else if (a.startsWith('--inject-test-needle=')) {
      injectTestNeedle = a.slice('--inject-test-needle='.length);
    }
  }
  return { skipCapture, injectTestNeedle };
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

function buildNewsletterCardHtml(entry: Showcase22CaseGrounding): string {
  const nl = NEWSLETTER_SHOWCASE_6.find((n) => n.id === entry.caseId)!;
  const isXlarge = nl.defaultFontScale === 'xlarge';
  const baseFs = isXlarge ? 20 : 15.5;
  const smallFs = isXlarge ? 17.5 : 13.5;
  const titleFs = isXlarge ? 24 : 21;

  const getSlot = (suffix: string) =>
    entry.copySlots.find((s) => s.slotId === `${entry.caseId}:${suffix}`)?.fictionalText ?? '';

  const headline = getSlot('headline');
  const briefing = getSlot('briefing');
  const dealsSlot = getSlot('deals');
  const issueSlots = entry.copySlots.filter((s) => s.slotId.includes(':issue'));

  const monthlyChartsHtml =
    nl.editionType === 'monthly'
      ? `<div style="display:flex;flex-direction:column;gap:10px;margin-bottom:12px;">
          <div style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:14px;padding:12px 14px;">
            <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:8px;">
              <div style="font-size:${smallFs}px;font-weight:800;color:#0F172A;">① 권역 통건물 실거래 추이 (6개월)</div>
              <div style="display:inline-flex;align-self:flex-start;background:#F1F5F9;border-radius:8px;padding:4px 9px;font-size:${smallFs - 1}px;font-weight:800;color:#0F766E;">전월 대비 +14.0% · 실거래 회복</div>
            </div>
            <svg viewBox="0 0 320 74" width="100%" height="74">
              <rect x="18" y="34" width="34" height="28" rx="4" fill="#94A3B8"/>
              <rect x="74" y="28" width="34" height="34" rx="4" fill="#64748B"/>
              <rect x="130" y="31" width="34" height="31" rx="4" fill="#64748B"/>
              <rect x="186" y="22" width="34" height="40" rx="4" fill="#334155"/>
              <rect x="242" y="14" width="34" height="48" rx="4" fill="#0F766E"/>
              <line x1="8" y1="62" x2="312" y2="62" stroke="#CBD5E1" stroke-width="1.5"/>
            </svg>
          </div>
          <div style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:14px;padding:12px 14px;">
            <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:6px;">
              <div style="font-size:${smallFs}px;font-weight:800;color:#0F172A;">${
                nl.monthlyPair === 'molit_band'
                  ? '② 금액대별 빌딩 거래 비중 (80~150억대 52%)'
                  : '② 상업대출 금리 vs 권역 임대수익률 비교'
              }</div>
              <div style="font-size:${smallFs - 1.5}px;color:#475569;font-weight:700;">출처: 국토교통부 실거래가 · 한국은행 기준</div>
            </div>
          </div>
        </div>`
      : '';

  const briefingBullets = briefing
    .split('\n')
    .map((l) => l.replace(/^[•·\-*]\s*/, '').trim())
    .filter(Boolean);

  return `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"/>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Malgun Gothic', 'Pretendard', sans-serif; word-break: keep-all; }
    body { width: 390px; background: #FAF9F5; color: #0F172A; padding: 14px; font-size: ${baseFs}px; line-height: 1.55; }
  </style></head><body>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="background:#0F172A;color:#FDE047;font-size:12px;font-weight:900;padding:4px 9px;border-radius:999px;">${escHtml(entry.caseId)} · ${escHtml(nl.editionType.toUpperCase())}</span>
      <span style="font-size:12px;font-weight:800;color:#475569;background:#E2E8F0;padding:3px 8px;border-radius:999px;">${isXlarge ? '아주 크게 21px' : '표준 15px'}</span>
    </div>
    <h1 style="font-size:${titleFs}px;font-weight:900;line-height:1.28;color:#0F172A;margin-bottom:12px;">${escHtml(headline)}</h1>
    ${monthlyChartsHtml}
    <div style="background:#FFFFFF;border:1px solid #CBD5E1;border-top:3px solid #0F172A;border-radius:14px;padding:12px 14px;margin-bottom:12px;">
      <ul style="padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:${baseFs}px;font-weight:600;color:#1E293B;">
        ${briefingBullets.map((b) => `<li>${escHtml(b)}</li>`).join('')}
      </ul>
    </div>
    <div style="display:flex;flex-direction:column;gap:9px;margin-bottom:12px;">
      ${issueSlots
        .slice(0, 2)
        .map((iss) => {
          const [t, b] = iss.fictionalText.split(' — ');
          return `<div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;padding:11px 13px;">
            <div style="font-size:${smallFs - 1}px;font-weight:800;color:#0369A1;margin-bottom:4px;">${escHtml(iss.slotLabel)}</div>
            <div style="font-size:${baseFs}px;font-weight:800;color:#0F172A;margin-bottom:5px;line-height:1.35;">${escHtml(t || iss.fictionalText)}</div>
            <div style="font-size:${smallFs}px;color:#334155;line-height:1.5;">${escHtml(b || '')}</div>
          </div>`;
        })
        .join('')}
    </div>
    ${
      nl.dealRefs.length > 0
        ? `<div style="background:#FEF3C7;border:1px solid #F59E0B;border-radius:12px;padding:10px 12px;font-size:${smallFs}px;">
            <div style="font-weight:900;color:#78350F;margin-bottom:4px;">블라인드 추천 매물 (${nl.dealRefs.length}건)</div>
            <div style="color:#1E293B;font-weight:700;line-height:1.45;">${escHtml(dealsSlot)}</div>
          </div>`
        : `<div style="border:1px dashed #CBD5E1;border-radius:10px;padding:8px 10px;font-size:${smallFs - 1}px;color:#64748B;text-align:center;">추천 매물 0건 — 매물 박스 자동 숨김 확인</div>`
    }
  </body></html>`;
}

function buildDealCardHtml(entry: Showcase22CaseGrounding): string {
  const quadRaw = entry.copySlots.find((s) => s.slotId === `${entry.caseId}:quad`)?.fictionalText ?? '';
  const [region = '-', use = '-', area = '-', price = '-'] = quadRaw.split('|').map((x) => x.trim());
  const headline = entry.copySlots.find((s) => s.slotId === `${entry.caseId}:headline`)?.fictionalText ?? '';
  const pt1 = entry.copySlots.find((s) => s.slotId === `${entry.caseId}:point1`)?.fictionalText ?? '';
  const pt2 = entry.copySlots.find((s) => s.slotId === `${entry.caseId}:point2`)?.fictionalText ?? '';
  const pt3 = entry.copySlots.find((s) => s.slotId === `${entry.caseId}:point3`)?.fictionalText ?? '';

  return `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"/>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Malgun Gothic', 'Pretendard', sans-serif; word-break: keep-all; }
    body { width: 390px; background: #F1F5F9; color: #0F172A; padding: 14px; }
  </style></head><body>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span style="background:#1E3A8A;color:#FFFFFF;font-size:12px;font-weight:900;padding:4px 10px;border-radius:999px;">${escHtml(entry.caseId)}</span>
      <span style="font-size:12px;font-weight:800;color:#334155;">${escHtml(entry.cadenceOrPosture)}</span>
    </div>
    <div style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:18px;padding:16px;box-shadow:0 4px 12px rgba(15,23,42,0.06);">
      <div style="font-size:12px;font-weight:800;color:#0284C7;margin-bottom:6px;">CREDEAL BLIND DEAL BRIEF</div>
      <h1 style="font-size:20px;font-weight:900;line-height:1.32;color:#0F172A;margin-bottom:12px;">${escHtml(headline)}</h1>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px;">
        <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:8px 10px;">
          <div style="font-size:11.5px;color:#64748B;font-weight:700;">권역</div>
          <div style="font-size:14.5px;font-weight:800;color:#0F172A;">${escHtml(region)}</div>
        </div>
        <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:8px 10px;">
          <div style="font-size:11.5px;color:#64748B;font-weight:700;">주용도</div>
          <div style="font-size:14.5px;font-weight:800;color:#0F172A;">${escHtml(use)}</div>
        </div>
        <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:8px 10px;">
          <div style="font-size:11.5px;color:#64748B;font-weight:700;">규모 (개략 밴딩)</div>
          <div style="font-size:14.5px;font-weight:800;color:#0F172A;">${escHtml(area)}</div>
        </div>
        <div style="background:#EFF6FF;border:1px solid #BFDBFE;border-radius:10px;padding:8px 10px;">
          <div style="font-size:11.5px;color:#1D4ED8;font-weight:700;">희망가 구간</div>
          <div style="font-size:15px;font-weight:900;color:#1E3A8A;">${escHtml(price)}</div>
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">
        <div style="background:#FEF9C3;border:1px solid #FDE047;border-radius:10px;padding:9px 12px;font-size:14.5px;font-weight:800;color:#1E293B;">① ${escHtml(pt1)}</div>
        <div style="background:#E0F2FE;border:1px solid #7DD3FC;border-radius:10px;padding:9px 12px;font-size:14.5px;font-weight:800;color:#1E293B;">② ${escHtml(pt2)}</div>
        <div style="background:#DCFCE7;border:1px solid #86EFAC;border-radius:10px;padding:9px 12px;font-size:14.5px;font-weight:800;color:#1E293B;">③ ${escHtml(pt3)}</div>
      </div>
      <div style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:10px;padding:10px 12px;font-size:13px;color:#334155;font-weight:600;line-height:1.45;margin-bottom:14px;">
        🔒 매도인 기밀 보호를 위해 상세 면적·층별 임대차·건축 제원은 상세 자료(IM) 요청 시 공개됩니다.
      </div>
      <div style="display:grid;grid-template-columns:1fr 1.2fr;gap:8px;">
        <div style="height:44px;border-radius:10px;border:1px solid #CBD5E1;background:#FFFFFF;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800;color:#0F172A;">전화 문의</div>
        <div style="height:44px;border-radius:10px;background:#0F172A;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800;color:#FFFFFF;">상세 자료(IM) 요청</div>
      </div>
    </div>
  </body></html>`;
}

async function buildImSplitHtml(entry: Showcase22CaseGrounding): Promise<string> {
  const im = IM_SHOWCASE_8.find((x) => x.id === entry.caseId)!;
  const safeTitle = fictionalizeShowcaseTextForEgress(im.deliverableTitle || im.title);
  const safeAddr = fictionalizeShowcaseTextForEgress(im.address || '');
  const askWon = im.askingPriceManwon * 10_000;
  const landPy = im.landAreaSqm ? Math.round(im.landAreaSqm / 3.3058) : 120;
  const gfaPy = im.gfaSqm ? Math.round(im.gfaSqm / 3.3058) : 360;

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
    sequence: [
      { dataKey: 'cover', archetype: 'A01', kicker: 'COVER', title: '표지' },
      { dataKey: 'location', archetype: 'A06', kicker: 'LOCATION', title: '입지 정보' },
      { dataKey: 'yieldFormula', archetype: 'A23', kicker: 'YIELD', title: '수익률' },
    ],
    dataMap: {
      cover: {
        title: safeTitle,
        address: safeAddr,
        companyName: '표준 파트너스 공인중개사사무소',
        representativeName: '김도윤',
        documentDate: '2026. 10',
        officeAddress: '서울특별시 영등포구 여의금융로 일대',
        coverSummaryItems: [
          { label: '매매 희망가', value: im.askingPriceManwon > 0 ? `${(im.askingPriceManwon / 10000).toLocaleString('ko-KR')}억원` : '가격 협의' },
          { label: '대지 / 연면적', value: `${landPy}평 / ${gfaPy}평` },
          { label: '투자 유형', value: im.postureLabel },
        ],
      },
      location: {
        right: {
          sub: '입지 및 접근성 분석 (표 셀 패딩 · 하단 시그널 박스 중앙 정렬)',
          rows: [
            ['소재 권역', safeAddr],
            ['용도지역', im.zoning || '일반상업지역'],
            ['인수·명도', fictionalizeShowcaseTextForEgress(im.handoverNote).slice(0, 46)],
          ],
          locationGrades: [
            { label: '역세권 접근성', grade: '우수', basis: '도보 역세권 핵심 동선' },
            { label: '상권 활성도', grade: '양호', basis: '배후 직장인·상업 수요 견조' },
            { label: '가시성·접면', grade: '우수', basis: '전면 도로 코너 가시성 확보' },
            { label: '지가 안정성', grade: '양호', basis: '최근 5개년 연속 지가 상승' },
          ],
        },
      },
      yieldFormula: {
        askingPrice: askWon > 0 ? askWon : 7_700_000_000,
        totalDeposit: 300_000_000,
        annualRent: 310_000_000,
        capRateAsIs: 4.19,
        capRateStabilized: 4.65,
        landAreaSqm: im.landAreaSqm || 396,
        grossFloorAreaSqm: im.gfaSqm || 1190,
        stabilizedAssumption: fictionalizeShowcaseTextForEgress(
          im.brokerExtras?.post_acquisition_plan || '임대차 승계 및 공실 정상화 기준',
        ).slice(0, 56),
        regionalLandPriceRates: {
          regionName: '대상 권역',
          points: [
            { year: 2021, ratePct: 3.4 },
            { year: 2022, ratePct: 2.6 },
            { year: 2023, ratePct: 1.5 },
            { year: 2024, ratePct: 2.8 },
            { year: 2025, ratePct: 3.9 },
          ],
        },
      },
    },
  };

  const fullVectorHtml = await renderPreparedDeckToVectorHtml(syntheticDeck, {
    embedFonts: false,
  });
  // Extract <style> and the 3 <section class="im-slide-page..."> blocks to display Cover + Yield side-by-side!
  const styleMatch = fullVectorHtml.match(/<style>([\s\S]*?)<\/style>/);
  const sections = fullVectorHtml.match(/<section class="im-slide-page[\s\S]*?<\/section>/g) ?? [];
  const coverSec = sections[0] ?? '';
  const detailSec = sections[2] ?? sections[1] ?? '';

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
      <span class="case-pill">${escHtml(entry.caseId)} · ${escHtml(im.postureLabel)}</span>
      <span style="font-size:13.5px;font-weight:700;color:#CBD5E1;">좌: A01 표지(소재지 다음줄 분리) · 우: A23 수익률/R-ONE 차트(막대-수치 12px 간격)</span>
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
}): Promise<{ nlWritten: boolean; dcWritten: boolean; imWritten: boolean }> {
  const { browser, catalog, workDir, packDir } = params;
  const shotsDir = path.join(workDir, 'shots');
  fs.mkdirSync(shotsDir, { recursive: true });

  const nlCells: Array<{ pngPath: string }> = [];
  const dcCells: Array<{ pngPath: string }> = [];
  const imCells: Array<{ pngPath: string }> = [];

  const page = await browser.newPage();
  try {
    // 1) Newsletters (390×900)
    await page.setViewportSize({ width: 390, height: 900 });
    for (const entry of catalog.filter((c) => c.category === 'newsletter')) {
      const html = buildNewsletterCardHtml(entry);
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

    // 3) IMs (1320×420 split pair)
    await page.setViewportSize({ width: 1320, height: 420 });
    for (const entry of catalog.filter((c) => c.category === 'im')) {
      const html = await buildImSplitHtml(entry);
      await page.setContent(html, { waitUntil: 'domcontentloaded' });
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
      cellHeight: 880,
    }),
    composeContactSheetPng({
      cells: dcCells,
      outFile: path.join(packDir, 'contact-sheet-dealcard-8.png'),
      columns: 4,
      cellWidth: 390,
      cellHeight: 760,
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

function buildQuickStartGuideMd(packDir: string, inboxDir: string, packId: string): string {
  return [
    `# 🚀 쇼룸 22종 × 3대 프론티어 앱 통합 감사 실행 가이드 (${packId})`,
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
    `# 1) 3대 앱 합의 리포트 & 에이전트 자동 패치 큐 컴파일`,
    `npm run qa:showcase:council-ingest`,
    '',
    `# 2) (선택) 웹 쇼룸(/qa-showcase?cohort=ai-council-1&view=summary) 3인 비교 보드에도 동기화`,
    `npm run qa:showcase:council-ingest -- --sync-cohort=ai-council-1`,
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
  const buildStamp = `cre-showcase-v3.1-${shortSha}`;

  const catalog = buildShowcase22GroundingCatalog();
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
